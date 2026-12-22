/* preview.js: live playback of the composition in the page.
 *
 * Defines: Clock, VideoDeck, FrameDeck, CellPlayer, Preview
 *
 * One master clock (Clock) drives every cell. Each frame, Preview asks the schedule what each cell shows
 * (Schedule.at: one clip, or two while one blends into the next), and the cell's CellPlayer keeps a deck playing
 * each of those clips. A deck is one of two kinds with the same interface:
 *   VideoDeck: a <video> element, decoded by the graphics card. It plays by itself; the deck nudges its speed to
 *     stay with the clock and jumps when it drifts far (after a seek, or when a slow disk falls behind).
 *   FrameDeck: our own decoder on the processor (WebCodecs through Mediabunny), for proxies and other small
 *     clips with Decode: Processor (the default). It always shows the exact frame for the clock's time.
 * A cell keeps up to four decks (the clip on screen, one blending in, a transition clip, the next one loading)
 * so it switches clips without a gap, and lets go of the ones it no longer needs.
 *
 * Preview draws the frame through the same Compositor as the export, at screen resolution (not the full output
 * size) and only as often as needed; the grid overlay above the canvas handles clicking, selecting and dropping
 * clips onto cells. Preview.settings (decode, frame-rate cap, size, quality) are this computer's, kept in the
 * browser.
 * The frame loop sleeps (Preview.awake) while nothing moves: paused, it draws once per change and then stops, and
 * a decoder that gets its picture, an edit or a seek wakes it (setting Preview.dirty). Nothing is drawn or decoded
 * while the preview is hidden or covered (the Library, the wall and loop editors); a cell whose picture is the
 * one already on the canvas isn't drawn again; clips nobody has watched for REST_AFTER ms are closed, their last
 * picture staying up.
 * While a render runs the players are closed (the export needs the decoders) and the canvas shows the render's
 * frames instead (showRender).
 */
'use strict';

/* ── Clock: the composition's time, in seconds ── */
const Clock = {
  time: 0,
  lap: 0, // how many times the preview has looped (live random bars roll afresh each lap)
  playing: false,
  lastTick: 0,

  tick(now) {
    if (this.playing) {
      const step = Math.min(0.25, (now - this.lastTick) / 1000); // a stalled tab doesn't jump ahead
      this.time += step;
      const length = Project.data.exportDuration;
      if (length > 0 && this.time >= length) {
        this.time %= length; // the preview loops the export range
        this.lap++;
      }
    }
    this.lastTick = now;
  },

  play() {
    this.playing = true;
    this.lastTick = performance.now();
    Bus.emit('clock');
  },

  pause() {
    this.playing = false;
    Bus.emit('clock');
  },

  toggle() {
    this.playing ? this.pause() : this.play();
  },

  seek(time) {
    this.time = Math.max(0, time);
    Bus.emit('clock');
  },
};

/* ── VideoDeck: one stretch of a clip in a <video> element ──
   Chrome decodes these with the graphics card's video decoder. The element plays by itself; `follow` nudges its
   speed for small drift and jumps for big drift. */
class VideoDeck {
  constructor(holder) {
    this.kind = 'gpu';
    this.key = null; //    the schedule key it plays
    this.fileId = null; // the file it has open
    this.source = null; // the File behind it (see opened)
    this.clip = null; //   the clip or proxy whose blob URL it reads
    this.idleSince = 0;
    this.video = el('video', { muted: true, playsInline: true, preload: 'auto' });
    this.video.muted = true;
    this.sought = null; // paused: the time last jumped to, so a frame that never lands exactly isn't chased
    // paused, the frame loop sleeps until a deck has something new to show
    for (const name of ['loadeddata', 'canplay', 'seeked', 'error'])
      this.video.addEventListener(name, () => Preview.arrived());
    holder.append(this.video);
  }

  /* wake a paused preview when the next frame is presented (a jump's picture can come after its event) */
  watch() {
    if (this.watching || !this.video.requestVideoFrameCallback) return;
    this.watching = true;
    this.video.requestVideoFrameCallback(() => {
      this.watching = false;
      Preview.arrived();
    });
  }

  /* what it shows, to tell one picture from the next: unknown for a <video> */
  get picture() {
    return null;
  }

  /* whether the deck has `file` open: the same clip, and the same file behind it (a clip taken out of the library
     and added again has a new one, and the old one's blob URL is revoked) */
  opened(file) {
    return this.fileId === file.id && this.source === file.file;
  }

  /* whether the clip or proxy it plays was let go of (Library.release): its blob URL is about to be revoked */
  released() {
    return !!this.clip && !!this.clip.released;
  }

  open(file, time) {
    if (!this.opened(file)) {
      this.fileId = file.id;
      this.source = file.file;
      this.clip = file;
      this.video.src = Library.clipUrl(file);
    }
    this.video.currentTime = time;
    this.sought = null;
    this.watch();
  }

  /* Keep in step with the layer: nudge the speed for small drift, jump for big drift. */
  follow(layer, playing) {
    const video = this.video;
    // a clip with in/out points loops between them: the schedule's time jumps back, and the drift check follows
    const native = layer.loop && !layer.clip.trimmed;
    video.loop = native;
    const duration = layer.clip.duration;
    let drift = video.currentTime - layer.time;
    if (native && duration > 0) {
      // the clip wraps round, so 0.1 s past the end is the same as 0.1 s in
      if (drift > duration / 2) drift -= duration;
      if (drift < -duration / 2) drift += duration;
    }
    const tolerance = 0.5 * Math.max(1, layer.speed);
    if (playing && !layer.frozen) {
      if (Math.abs(drift) > tolerance && !video.seeking) {
        video.currentTime = layer.time + 0.05 * layer.speed;
      } else {
        const correction = Math.abs(drift) > 0.03 ? clamp(1 - drift, 0.9, 1.1) : 1;
        video.playbackRate = clamp(layer.speed * correction, 0.0625, 16);
      }
      if (video.paused) video.play().catch(() => {});
      this.sought = null;
    } else {
      if (!video.paused) video.pause();
      if (Math.abs(drift) > 0.02 && !video.seeking && this.sought !== layer.time) {
        this.sought = layer.time;
        video.currentTime = layer.time;
        this.watch();
      }
    }
  }

  /* stop on the frame it shows */
  hold() {
    if (!this.video.paused) this.video.pause();
  }

  get paused() {
    return this.video.paused;
  }

  /* has a picture for where it is (mid-seek it has none) */
  get ready() {
    return !!this.fileId && this.video.readyState >= 2 && !this.video.seeking;
  }

  get width() {
    return this.video.videoWidth;
  }

  get height() {
    return this.video.videoHeight;
  }

  paint(ctx, sx, sy, sw, sh, dx, dy, dw, dh) {
    ctx.drawImage(this.video, sx, sy, sw, sh, dx, dy, dw, dh);
  }

  /* { totalVideoFrames, droppedVideoFrames } so far */
  quality() {
    return this.video.getVideoPlaybackQuality();
  }

  /* let go of the file, so the decoder behind it is freed */
  close() {
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    this.key = this.fileId = this.source = this.clip = null;
  }

  dispose() {
    this.close();
    this.video.remove();
  }
}

/* ── FrameDeck: one stretch of a clip decoded on the processor ──
   WebCodecs in software mode, for proxies and other small files when the Preview's Decode setting is Processor.
   Small videos cost the graphics card's video decoder nearly as much per frame as big ones, while the processor
   decodes a 240p frame in a fraction of a millisecond, so many cells run lighter this way.

   It shows exactly the frame of `layer.time` (no drift to correct), keeps a few frames decoded ahead while playing,
   and starts the next lap of a looping clip before the end, so a loop has no gap. Times are counted in laps
   (`u` = lap × loop length + time), so they keep going forward across a loop. */
class FrameDeck {
  static AHEAD = 3; //       frames decoded ahead of the one on screen while playing
  static MAX_HEIGHT = 480; // bigger files stay on the graphics card (a 720p frame is 9 × the work of a 240p one)
  static FAR = 2.5; //       seconds (× speed) ahead of what's decoded that make it start again from the new time;
  //                         short of that it decodes on to catch up (a restart decodes from the keyframe before,
  //                         which in a clip with few keyframes may be further back than where it is)
  static LINGER = 10000; //  ms an unused file stays open (reopening a long clip re-reads its index)
  static EPS = 0.0001; //    a frame is due when its time is this close (as in the export)
  static inputs = new Map(); // file id → { input, sink (a promise), users, idleSince }

  /* can this file be decoded here? */
  static suits(file) {
    return !file.cpuFailed && file.height > 0 && file.height <= FrameDeck.MAX_HEIGHT;
  }

  /* files are opened once, whatever number of cells play them; each deck reads with its own decoder */
  static acquire(file) {
    let entry = FrameDeck.inputs.get(file.id);
    if (!entry) {
      const input = new Mediabunny.Input({
        source: new Mediabunny.BlobSource(file.file),
        formats: Mediabunny.ALL_FORMATS,
      });
      const sink = input.getPrimaryVideoTrack().then((track) => {
        if (!track) throw new Error('no video track');
        return new Mediabunny.VideoSampleSink(track, { hardwareAcceleration: 'prefer-software' });
      });
      sink.catch(() => {}); // reported by the deck that reads it
      entry = { input, sink, users: 0, idleSince: 0 };
      FrameDeck.inputs.set(file.id, entry);
    }
    entry.users++;
    entry.idleSince = 0;
    return entry;
  }

  static letGo(fileId) {
    const entry = FrameDeck.inputs.get(fileId);
    if (entry && --entry.users <= 0) entry.idleSince = performance.now();
  }

  /* close files nobody has played for a while (Preview.measure calls this once a second) */
  static sweep(now) {
    for (const [id, entry] of FrameDeck.inputs) {
      if (entry.users > 0 || now - entry.idleSince < FrameDeck.LINGER) continue;
      FrameDeck.inputs.delete(id);
      entry.input.dispose();
    }
  }

  constructor() {
    this.kind = 'cpu';
    this.key = null;
    this.fileId = null;
    this.idleSince = 0;
    this.paused = true;
    this.frames = []; //  decoded frames in order, [{ sample, u }]; frames[0] is the one on screen
    this.gen = 0; //      bumped on every restart: an older pump stops
    this.u = 0; //        where the layer is, in laps
    this.lap = 0;
    this.loopFrom = null; // with a looping layer: the loop's start and end, in file time
    this.loopTo = Infinity;
    this.decoded = 0; //  counters for the frame-rate readout
    this.late = 0;
  }

  /* whether the deck has `file` open (the decoders read the File itself, which stays readable after a removal) */
  opened(file) {
    return this.fileId === file.id;
  }

  /* Show `file` (the clip or its proxy) from `time`: open the file (shared with other decks) and start
     decoding there. */
  open(file, time) {
    if (!this.opened(file)) {
      this.closeFile();
      this.fileId = file.id;
      this.file = file;
      this.entry = FrameDeck.acquire(file);
    }
    // a new stretch: no loop until follow() says so (a reused deck mustn't wrap at its last layer's loop end)
    this.loopFrom = null;
    this.loopTo = Infinity;
    this.restart(time);
  }

  /* drop what's decoded and decode from `time` on */
  restart(time) {
    this.gen++;
    this.wakeUp();
    this.clear();
    this.lap = 0;
    this.u = time;
    this.startU = time;
    this.ended = false;
    this.pump(this.gen, time);
  }

  clear() {
    for (const frame of this.frames) frame.sample.close();
    this.frames = [];
  }

  get span() {
    return this.loopFrom === null ? 0 : this.loopTo - this.loopFrom;
  }

  /* Keep up with the schedule: note where the layer is (counting laps of a looping clip, so time only moves
     forward), start again after a jump, show the latest frame due and wake the decoding pump. */
  follow(layer, playing) {
    const clip = layer.clip;
    if (layer.loop) {
      this.loopFrom = clip.inPoint || 0;
      this.loopTo = this.loopFrom + clip.duration;
    } else {
      this.loopFrom = null;
      this.loopTo = Infinity;
    }
    this.paused = !(playing && !layer.frozen);
    const span = this.span;
    let lap = this.lap;
    if (span > 0) {
      // the schedule wraps a looping clip's time: count laps, so time keeps going forward
      const near = lap * span + layer.time;
      if (near < this.u - span / 2) lap++;
      else if (near > this.u + span / 2) lap--;
    }
    const u = lap * span + layer.time;
    const first = this.frames[0];
    const last = this.frames[this.frames.length - 1];
    const far = FrameDeck.FAR * Math.max(1, layer.speed || 1);
    if (first ? u < first.u - FrameDeck.EPS || u > last.u + far : Math.abs(u - this.startU) > far) {
      this.restart(layer.time); // a jump: a seek, or the layer moved on while this deck was idle
      return;
    }
    this.lap = lap;
    this.u = u;
    this.advance();
    this.wakeUp();
  }

  /* bring the frame of `u` to the front, closing the ones before it */
  advance() {
    let index = 0;
    while (index + 1 < this.frames.length && this.frames[index + 1].u <= this.u + FrameDeck.EPS) index++;
    for (const frame of this.frames.splice(0, index)) frame.sample.close();
    if (this.paused || !this.frames.length) return;
    // late: the next frame is due but not decoded yet (counted per draw, for the readout)
    const shown = this.frames[0];
    const step = shown.sample.duration || 1 / 30;
    if (this.frames.length === 1 && !this.ended && this.u - shown.u > step * 1.5) this.late++;
  }

  hold() {
    this.paused = true;
  }

  /* the frame it shows: the same object means the same picture */
  get picture() {
    return this.frames.length ? this.frames[0].sample : null;
  }

  get ready() {
    return !!this.frames.length && this.frames[0].u <= this.u + FrameDeck.EPS;
  }

  get width() {
    return this.frames.length ? this.frames[0].sample.displayWidth : 0;
  }

  get height() {
    return this.frames.length ? this.frames[0].sample.displayHeight : 0;
  }

  paint(ctx, sx, sy, sw, sh, dx, dy, dw, dh) {
    this.frames[0].sample.draw(ctx, sx, sy, sw, sh, dx, dy, dw, dh);
  }

  quality() {
    return { totalVideoFrames: this.decoded, droppedVideoFrames: this.late };
  }

  /* the frame it shows is the one for its time, not one on the way there after a jump */
  get caughtUp() {
    if (!this.ready) return false;
    const { sample, u } = this.frames[0];
    return this.ended || this.frames.length > 1 || this.u - u < (sample.duration || 0);
  }

  /* tell a paused preview about the picture it was after, once */
  announce() {
    if (!this.caughtUp || this.announced === this.picture) return;
    this.announced = this.picture;
    Preview.arrived();
  }

  sleep() {
    return new Promise((resolve) => (this.wake = resolve));
  }

  wakeUp() {
    const wake = this.wake;
    this.wake = null;
    if (wake) wake();
  }

  /* Decode ahead of `u`, as long as this generation is current. A restart counts laps from 0 again. */
  async pump(gen, from) {
    const file = this.file;
    let iterator = null;
    let lap = 0;
    const stop = () => {
      if (iterator) iterator.return().catch(() => {});
      iterator = null;
    };
    try {
      const sink = await this.entry.sink;
      const start = file.start || 0;
      let at = from;
      while (gen === this.gen) {
        let ahead = 0;
        for (const frame of this.frames) if (frame.u > this.u + FrameDeck.EPS) ahead++;
        if (this.ended || (this.frames.length && ahead >= (this.paused ? 1 : FrameDeck.AHEAD))) {
          await this.sleep(); // follow() or a restart wakes it
          continue;
        }
        if (!iterator) iterator = sink.samples(start + at);
        const { value: sample, done } = await iterator.next();
        if (gen !== this.gen) {
          if (sample) sample.close();
          break;
        }
        const span = this.span;
        const time = sample ? sample.timestamp - start : Infinity;
        if (done || (span > 0 && time >= this.loopTo - FrameDeck.EPS && this.frames.length)) {
          if (sample) sample.close();
          stop();
          if (span > 0) {
            // the next lap starts at the loop's start
            lap++;
            at = this.loopFrom;
          } else {
            this.ended = true; // the last frame stays on screen
            this.announce();
          }
          continue;
        }
        this.frames.push({ sample, u: lap * span + time });
        this.decoded++;
        // catching up: frames already behind the layer's time are passed over at once (only the latest is kept)
        while (this.frames.length > 1 && this.frames[1].u <= this.u + FrameDeck.EPS)
          this.frames.shift().sample.close();
        this.announce();
      }
    } catch (error) {
      if (gen !== this.gen) return;
      // no software decoder for this file (or it's broken): it goes back to a <video> element
      console.warn(`Processor decoding failed for ${file.name}; using the graphics card`, error);
      file.cpuFailed = true;
      Preview.dirty = true;
    } finally {
      stop();
    }
  }

  closeFile() {
    this.gen++;
    this.wakeUp();
    this.clear();
    if (this.fileId) FrameDeck.letGo(this.fileId);
    this.fileId = this.file = this.entry = null;
  }

  close() {
    this.closeFile();
    this.key = null;
    this.paused = true;
  }

  dispose() {
    this.close();
  }
}

/* ── CellPlayer: the decks of one cell ──
   Each deck holds one stretch of a clip (a schedule `key`): a <video> element (VideoDeck) or, with Decode set to
   Processor, a FrameDeck for proxies and small files. Each frame, update() takes the cell's state from the schedule
   (the layers it shows now, and the clips coming up) and makes sure a deck plays each layer, opens a coming clip
   shortly before it starts, and pauses or lets go of the rest. pictures() then hands the compositor what the decks
   show. */
class CellPlayer {
  static MAX_DECKS = 4; // the clip on screen, one blending in, a transition clip, the next one loading
  /* How early a coming clip is opened (seconds): a proxy seeks in a blink, a full-size clip may need longer. Until
     then it holds no decoder. */
  static LEAD_PROXY = 1;
  static LEAD_FULL = 2.5;
  /* A deck nothing has used for this long lets go of its file (and its decoder) */
  static IDLE = 1;

  constructor(holder) {
    this.holder = holder;
    this.decks = [];
    this.layers = []; // [{ deck, layer }] for the current frame
    this.cameras = []; // the ids of the cameras among them, and of those about to come in (Cameras.tend)
    this.held = null; // the bottom picture, kept on screen while its replacement loads
    this.busy = new Set(); // the decks the last frame used
    this.rested = false; // its decks were closed while nothing moved: the canvas keeps its last picture
    this.drawn = null; // the one decoded frame it drew last, when that was all it showed (see pictures)
  }

  /* which kind of deck plays `file` */
  static kindFor(file) {
    return Preview.settings.decode === 'cpu' && FrameDeck.suits(file) ? 'cpu' : 'gpu';
  }

  /* A new deck of `kind` ('cpu' or 'gpu'). */
  makeDeck(kind) {
    const deck = kind === 'cpu' ? new FrameDeck() : new VideoDeck(this.holder);
    this.decks.push(deck);
    return deck;
  }

  drop(deck) {
    deck.dispose();
    this.decks.splice(this.decks.indexOf(deck), 1);
    if (this.held === deck) this.held = null;
  }

  /* A deck of `kind` that isn't needed this frame and isn't the held picture, made on demand; null if all are busy
     (then the clip waits a frame or two, and what's on screen stays). */
  freeDeck(busy, kind) {
    const spare = (deck) => !busy.has(deck) && deck !== this.held;
    const free = this.decks.find((deck) => spare(deck) && deck.kind === kind);
    if (free) return free;
    if (this.decks.length < CellPlayer.MAX_DECKS) return this.makeDeck(kind);
    const other = this.decks.find(spare); // every slot is of the other kind: trade one in
    if (!other) return null;
    this.drop(other);
    return this.makeDeck(kind);
  }

  /* The deck plays `key` from `file`, starting at `time`. */
  load(deck, key, file, time) {
    deck.key = key;
    deck.idleSince = 0;
    deck.open(file, time);
  }

  /* The deck playing `key`, (re)opened when the file to play changes (a proxy arrives, or the proxy setting
     changes): the cell keeps its last picture until the new file has a frame. Null if none is free. */
  deckFor(key, clip, time, busy) {
    const file = Media.forPreview(clip); // a proxy when there is one
    const kind = CellPlayer.kindFor(file);
    let deck = this.decks.find((candidate) => candidate.key === key);
    if (deck && deck.kind !== kind) {
      // the other kind of deck takes over (the Decode setting changed, or a proxy arrived); this one stays on
      // screen as the held picture until the new one has a frame
      deck.key = null;
      deck = null;
    }
    if (!deck) {
      deck = this.freeDeck(busy, kind);
      if (deck) this.load(deck, key, file, time);
    } else if (!deck.opened(file)) {
      this.load(deck, key, file, time);
    }
    return deck;
  }

  /* One frame: `state` is Schedule.at's { layers, upcoming } for this cell (null for an empty cell). */
  update(state, playing, project, cell) {
    const busy = (this.busy = new Set()); // decks in use this frame
    this.layers = [];
    this.project = project;
    this.cell = cell;
    this.cameras = [];
    if (!state) {
      // an empty cell (or one whose clips were removed): its decks pause, then let go of their files
      this.held = null;
      this.rested = false;
      this.release(busy);
      return;
    }

    for (const layer of state.layers) {
      if (layer.clip.live) {
        this.layers.push({ deck: null, layer }); // a live source or a camera draws itself (Generators.picture)
        if (layer.clip.camera) this.cameras.push(layer.clip.id);
        continue;
      }
      const deck = this.deckFor(layer.key, layer.clip, layer.time, busy);
      if (!deck) continue;
      busy.add(deck);
      deck.follow(layer, playing);
      this.layers.push({ deck, layer });
    }
    const bottom = this.layers[0];
    if (bottom && !bottom.deck) this.held = null;
    else if (bottom && bottom.deck.ready) this.held = bottom.deck;
    if (this.held) {
      // only a stand-in picture while the new clip loads: it stops on its frame rather than decode on
      if (!busy.has(this.held)) this.held.hold();
      busy.add(this.held);
    }

    // load what's coming next, paused on its first frame, shortly before it's needed
    for (const next of state.upcoming) {
      if (next.clip.camera && !(next.in > Cameras.LEAD)) this.cameras.push(next.clip.id);
      if (next.clip.live) continue;
      const lead = Media.forPreview(next.clip).isProxy ? CellPlayer.LEAD_PROXY : CellPlayer.LEAD_FULL;
      if (next.in !== undefined && next.in > lead) continue;
      const deck = this.deckFor(next.key, next.clip, next.time, busy);
      if (!deck || busy.has(deck)) continue;
      deck.hold();
      busy.add(deck);
    }
    this.release(busy);
  }

  /* decks not used this frame pause; ones unused for IDLE seconds let go of their file */
  release(busy) {
    const now = performance.now();
    for (const deck of this.decks) {
      if (busy.has(deck)) {
        deck.idleSince = 0;
        continue;
      }
      deck.hold();
      if (!deck.fileId) continue;
      if (!deck.idleSince) deck.idleSince = now;
      else if (now - deck.idleSince > CellPlayer.IDLE * 1000) deck.close();
    }
  }

  /* Close every deck; the canvas keeps the cell's last picture until a deck has one again. */
  rest() {
    if (this.showsCamera) return; // still moving: its layers are drawn again with each camera frame
    if (this.decks.some((deck) => deck.fileId)) this.rested = true;
    this.closeAll();
  }

  /* a camera is among what it shows */
  get showsCamera() {
    return this.layers.some(({ layer }) => layer.clip.camera);
  }

  /* → layers for Compositor.cells, or 'keep' (see there). `reuse`: nothing about the cell changed since the last
     draw, so 'keep' too when it still shows the very frame it drew then (a clip slower than the preview, or
     standing still). */
  pictures(reuse = false) {
    const out = this.layersShown();
    if (out === 'keep') return out;
    const bottom = this.layers[0];
    let only = null;
    if (out.length === 1 && bottom) {
      if (bottom.deck) only = bottom.deck.ready ? bottom.deck.picture : null;
      else if (bottom.layer.clip.camera) only = Cameras.shows(bottom.layer.clip.id);
    }
    if (reuse && only && only === this.drawn) return 'keep';
    this.drawn = only;
    return out;
  }

  layersShown() {
    const paintFrom = (deck) => (ctx, sx, sy, sw, sh, dx, dy, dw, dh) =>
      deck.paint(ctx, sx, sy, sw, sh, dx, dy, dw, dh);
    const out = [];
    const bottom = this.layers[0];
    const live = (layer) => Generators.picture(layer, this.project, this.cell);
    if (bottom && !bottom.deck) {
      // a live source underneath: always ready
      out.push({ ...live(bottom.layer), alpha: 1, blend: undefined, overlay: undefined, id: undefined });
    } else {
      const base = bottom && bottom.deck.ready ? bottom.deck : this.held;
      if (!base) return this.rested && bottom ? 'keep' : out;
      this.rested = false;
      // mid-seek a deck has no picture: leave the cell's last frame on the canvas
      if (!base.ready) return 'keep';
      const shown = bottom && bottom.deck.ready ? bottom.layer : {};
      const wall = !!shown.wall; // a wall clip (Compositor.wallSplit)
      const transition = !!shown.transition; // a transition clip playing alone (swaps.clipEffects)
      out.push({
        width: base.width,
        height: base.height,
        paint: paintFrom(base),
        alpha: 1,
        wall,
        transition,
      });
    }
    for (const { deck, layer } of this.layers.slice(1)) {
      if (!deck) {
        out.push(live(layer));
        continue;
      }
      if (!deck.ready) continue; // not loaded yet: the clip underneath carries on alone
      out.push({
        width: deck.width,
        height: deck.height,
        paint: paintFrom(deck),
        alpha: layer.alpha,
        blend: layer.blend,
        overlay: layer.overlay,
        id: layer.key,
        wall: !!layer.wall,
        transition: !!layer.transition,
      });
    }
    return out;
  }

  /* every layer it shows has its picture: nothing seeking or loading */
  get settled() {
    return this.layers.every(({ deck }) => !deck || deck.ready);
  }

  /* let go of every file (the export needs the decoders) */
  closeAll() {
    for (const deck of this.decks) deck.close();
    this.held = null;
    this.layers = [];
  }

  dispose() {
    for (const deck of this.decks) deck.dispose();
    this.decks = [];
    this.held = null;
  }

  /* close the decks still on a clip or proxy that was let go of (Library.release): the next frame opens the
     clip again if it's still there (added again, or its new proxy) */
  dropReleased() {
    let dropped = false;
    for (const deck of this.decks) {
      if (!deck.released || !deck.released()) continue;
      if (this.held === deck) this.held = null;
      deck.close();
      dropped = true;
    }
    return dropped;
  }
}

/* ── Preview: canvas, grid overlay and the frame loop ── */
const Preview = {
  canvas: null,
  ctx: null,
  overlay: null,
  holder: null,
  players: [],
  layout: null,
  scale: 1,
  selected: new Set([0]),
  suspended: false,
  frames: 0, //       animation frames seen (UI refreshes every few)
  looping: false, //  an animation frame is asked for
  lastDraw: 0,
  movedAt: 0, //      when the cells were last drawn (a countdown ticking over them doesn't count)
  source: null, //    the cells' picture as drawn last, before the Look, the Frame and the countdown
  lastFrameNo: -1,
  MARGIN: 16, // px around the picture (none in full screen)
  PAUSED_RATE: 15, // draws a second while paused and something still moves (seeking cells, live input)
  SETTLE_FOR: 5000, // ms a paused preview looks for missing pictures at that rate; then decks wake it (arrived)
  EARLY: 4, //        ms a draw may come early, so 30 a second on a 60 Hz screen isn't rounded down to 20
  UNUSED_AFTER: 10000, // ms after which canvases no effect draws into any more are emptied
  REST_AFTER: 30000, // ms after which the clips of a preview that stands still (or is covered) are closed
  settled: false, // every cell had its picture at the last draw (see due)
  RENDER_VIEW_RATE: 30, // most frames a second shown while a render runs (see showRender)
  stats: null, //     { fps, target, clipFps, dropped, playing, open, cpu } over the last second (see measure)

  /* Settings for this computer (not the project): kept in this browser. */
  SETTINGS_KEY: 'videoarray.preview',
  SETTINGS_VERSION: 3, // 2: Processor became the default Decode; 3: Auto the default Quality
  settings: null,
  SETTING_DEFAULTS: {
    decode: 'cpu', // 'cpu': proxies decoded on the processor | 'gpu': <video> elements (the graphics card's decoder)
    fpsCap: 30, //   most frames a second the preview draws (0: the composition's frame rate)
    size: 1, //      1: the canvas at screen resolution | 0.5: half (the picture is scaled up)
    // 'auto': High, made lighter step by step while this computer can't keep up (see adapt)
    // 'high': as the render draws | 'low': for live shows on slow computers (see Compositor.quality): at most
    // half size, quicker scaling, glitches worked out on fewer pixels, the frame-rate cap kept with Mosh on
    quality: 'auto',
    // 'standard' | 'combined': on trial, the filters, trails, VHS, scanlines, grain and vignette in one pass on the
    // graphics card (combined.js); the render always draws them the standard way
    effects: 'standard',
    // 'signal': the picture as rendered | 'monitors': each cell as a 4:3 monitor shows it | 'wall': each cell on
    // its screen in the photo of the wall (Wall.drawView)
    view: 'signal',
  },

  /* This computer's Preview settings (localStorage), with the defaults for anything not saved. */
  loadSettings() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(this.SETTINGS_KEY)) || {};
    } catch {}
    const d = this.SETTING_DEFAULTS;
    // the same for 'high' before version 3: it was the default
    const quality = saved.quality === 'low' || (saved.quality === 'high' && saved.version >= 3);
    // settings saved before version 2 carry the old default ('gpu') whenever something else was changed
    const chosen = saved.decode === 'cpu' || (saved.decode === 'gpu' && saved.version >= 2);
    this.settings = {
      decode: chosen ? saved.decode : d.decode,
      fpsCap: [0, 12, 15, 20, 24, 25, 30, 50, 60].includes(saved.fpsCap) ? saved.fpsCap : d.fpsCap,
      size: saved.size === 0.5 ? 0.5 : d.size,
      quality: quality ? saved.quality : d.quality,
      effects: saved.effects === 'combined' ? 'combined' : d.effects,
      view: ['monitors', 'wall'].includes(saved.view) ? saved.view : d.view,
    };
  },

  /* Change one Preview setting, save it, and redraw. */
  setSetting(name, value) {
    this.settings[name] = value;
    try {
      localStorage.setItem(
        this.SETTINGS_KEY,
        JSON.stringify({ ...this.settings, version: this.SETTINGS_VERSION })
      );
    } catch {}
    if (name === 'quality') this.power = 0;
    if (name === 'size' || name === 'quality') this.resize();
    this.bide();
    this.dirty = true;
    this.lastFrameNo = -1;
    Bus.emit('preview-settings');
  },

  /* Frames a second the preview draws while playing: the composition's, or the cap if that's lower. Not with Mosh
     on: it builds each frame from the last ones (trails, freezes, rewinds), so it needs every frame to look as the
     render will; at Quality Low the cap counts anyway (trails fade a little faster than in the render). */
  rate() {
    if (this.comparing) return 1000; // every animation frame (see compareEffects)
    const project = this.shown || Project.data;
    const cap = this.settings.fpsCap;
    const capped = cap > 0 && (!Mosh.on(project) || this.low());
    const most = this.power >= 3 ? this.SLOW_FPS : Infinity;
    return Math.min(project.fps, capped ? cap : Infinity, most);
  },

  /* Quality Low (for live shows on slow computers), chosen or reached by Auto */
  low() {
    return this.settings.quality === 'low' || this.power >= 2;
  },

  /* the Size setting, at most half at Quality Low */
  size() {
    const { size } = this.settings;
    if (this.low()) return Math.min(size, 0.5);
    return this.power === 1 ? Math.max(Math.min(size, 0.5), size * 0.75) : size;
  },

  /* ── Quality Auto ── */

  power: 0, // how many of these steps it has taken; each keeps the ones before
  POWER_STEPS: ['', '¾ size', 'Low', 'Low, 20 fps', 'Low, 20 fps, no textures or Mosh'],
  SLOW_FPS: 20,
  LATE: 0.8, //          fewer than this share of the frames it should draw is falling behind
  LATE_FOR: 2, //        seconds of that before a step
  SETTLING: 2000, //     ms after a start, a jump or a step in which nothing is judged
  judgeFrom: 0,
  late: 0,
  easy: 0,
  patience: 30, //       seconds of ease before a step is taken back: doubled each time that was too soon,
  EASY_MOST: 240, //     up to this many
  triedAt: -Infinity, // when a step was last taken back
  refresh: 0, //         animation frames a second the screen gives when nothing holds them up, as far as seen

  /* start judging afresh, a little later: clips are opening, the canvas has just changed */
  bide() {
    this.judgeFrom = performance.now() + this.SETTLING;
    this.late = this.easy = 0;
  },

  /* Once a second while playing (from measure): `fps` drawn of `target`, `loops` animation frames a second.
     Falling behind for LATE_FOR seconds takes the next step that changes anything; `patience` seconds with every
     frame drawn and the screen's own rate kept up (so there's time to spare) takes one back. The render, and the
     project, never change. */
  adapt(now, fps, target, loops) {
    this.refresh = Math.max(loops, this.refresh * 0.995); // (falls slowly: the window may move to another screen)
    if (this.settings.quality !== 'auto' || this.comparing || now < this.judgeFrom) return;
    this.late = fps < target * this.LATE ? this.late + 1 : 0;
    const spare = fps >= target * 0.95 && loops >= this.refresh * 0.9;
    this.easy = spare ? this.easy + 1 : Math.max(0, this.easy - 3); // (a hiccup only sets it back a little)
    if (this.late >= this.LATE_FOR) {
      const next = this.powerStep(1);
      if (next === this.power) return;
      // taken back too soon: wait longer before trying again
      if (now - this.triedAt < 15000) this.patience = Math.min(this.EASY_MOST, this.patience * 2);
      this.setPower(next);
    } else if (this.power && this.easy >= this.patience) {
      this.triedAt = now;
      this.setPower(this.powerStep(-1));
    }
  },

  /* the next step up or down that makes a difference with these settings and this picture */
  powerStep(by) {
    const kept = this.power;
    const project = this.shown || Project.data;
    const { look, mosh, audio } = project;
    const pushed =
      Sound.reacting(project) && ['glitch', 'grain'].some((name) => audio.react[name]?.amount > 0);
    const heavy = look.grain > 0 || look.dust > 0 || look.scanlines > 0 || look.vhs > 0 || mosh.on || pushed;
    const effect = () => [this.size(), this.low(), this.rate(), this.power >= 4 && heavy].join();
    const before = effect();
    let found = by < 0 ? 0 : kept;
    for (let step = kept + by; step >= 0 && step < this.POWER_STEPS.length; step += by) {
      this.power = step;
      if (effect() === before) continue;
      found = step;
      break;
    }
    this.power = kept;
    return found;
  },

  setPower(step) {
    this.power = step;
    this.resize();
    this.bide();
    this.lastFrameNo = -1;
    this.dirty = true;
    Bus.emit('preview-settings');
  },

  /* Something changed: draw on the next animation frame. Setting it wakes the frame loop. */
  get dirty() {
    return this.changed;
  },
  set dirty(value) {
    this.changed = !!value;
    if (value) this.wake();
  },
  changed: true,

  /* a deck has a new picture: a paused preview shows it (a playing one draws anyway) */
  arrived() {
    if (!Clock.playing) this.dirty = true;
  },

  /* A camera has a new frame. Playing, the next draw shows it; paused, only the cells with cameras are drawn again,
     at most rate() times a second. */
  cameraFrame() {
    if (Clock.playing || this.suspended) return;
    this.fresh = true;
    this.wake();
  },
  fresh: false,

  /* The preview can't be seen: its area is hidden (the Library view), or an editor covers it. */
  covered() {
    const { classList } = document.body;
    return this.areaHidden || classList.contains('wall-editing') || classList.contains('loop-editing');
  },

  /* Find the preview canvas and its parts, follow the events that change the picture, and start drawing. */
  init() {
    this.loadSettings();
    this.canvas = $('#preview-canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    // cells are drawn here first (a cell whose video is seeking keeps its last picture), then onto the visible
    // canvas with the Look and the Frame on top; with nothing to draw on top, straight there (useBase)
    this.mosh = Mosh.state();
    this.base = document.createElement('canvas');
    this.baseCtx = this.base.getContext('2d', { alpha: false });
    this.overlay = $('#preview-overlay');
    // the video elements sit in a tiny on-screen box: Chrome may stop decoding videos it thinks are hidden
    this.holder = $('#video-holder');

    new ResizeObserver(() => this.resize()).observe($('#preview-area'));
    Bus.on('project', () => this.rebuild());
    Bus.on('media', () => {
      this.dropReleased();
      this.drawOverlayLabels();
      this.dirty = true;
    });
    Bus.on('proxymaker', () => this.dropReleased());
    Bus.on('clock', () => this.bide());
    for (const name of ['clock', 'images', 'thumb', 'wall', 'sound', 'cameras'])
      Bus.on(name, () => (this.dirty = true));
    if (document.fonts) document.fonts.addEventListener('loadingdone', () => (this.dirty = true));
    // a hidden or minimised window draws nothing, so its videos needn't decode either (they resume on return)
    document.addEventListener('visibilitychange', () => {
      this.bide();
      if (!document.hidden) return;
      for (const player of this.players) for (const deck of player.decks) deck.hold();
    });
    this.rebuild();
    this.wake();
  },

  /* After any change to the project: a player per cell and the layout; the canvas and the grid overlay only when
     the grid, the output size or the background changed (most edits, like a slider being dragged, leave them). */
  rebuild() {
    const project = Project.data;
    this.dirty = true;
    this.layout = Layout.compute(project);
    this.relayout = true; // draw() picks the scene again
    const { width, height, background } = project;
    const shape = JSON.stringify([width, height, background, project.cells.length, this.layout]);
    const reshaped = shape !== this.shape;
    this.shape = shape;
    if (reshaped) {
      this.clearAll = true; // repaint around the cells too
      document.body.style.setProperty('--out-aspect', `${width} / ${height}`); // the Sequencer's preview
    }
    const count = project.cells.length;
    while (this.players.length < count) this.players.push(new CellPlayer(this.holder));
    while (this.players.length > count) this.players.pop().dispose();
    for (const index of [...this.selected])
      if (index >= count || !this.layout.rects[index]) this.selected.delete(index);
    if (!this.selected.size) this.selected.add(0);
    if (reshaped) this.resize(true);
    else this.drawOverlayLabels();
  },

  /* Fit the canvas to the preview area, at screen resolution (× the Size setting), never above the output size.
     Full screen fills the screen; otherwise a margin is left round it. `reshaped`: the grid changed. */
  resize(reshaped = false) {
    const project = Project.data;
    const area = $('#preview-area');
    const ratio = window.devicePixelRatio || 1;
    this.reshaped ||= reshaped;
    this.areaHidden = area.clientWidth < 40 || area.clientHeight < 40;
    if (this.areaHidden) return; // (the Library view): keep the last size
    this.dirty = true;
    const margin = document.fullscreenElement === area ? 0 : this.MARGIN;
    const fit = Math.min(
      (area.clientWidth - margin) / project.width,
      (area.clientHeight - margin) / project.height
    );
    const cssW = Math.max(1, Math.floor(project.width * fit));
    const cssH = Math.max(1, Math.floor(project.height * fit));
    const scale = Math.min(1, fit * ratio) * this.size();
    if (!this.reshaped && scale === this.scale && fit === this.cssScale) return; // back as it was
    // the same grid at another size: cells still seeking keep their pictures, scaled, instead of going black
    const kept =
      this.reshaped || !this.source || !this.drawLayout || this.source.width < 2
        ? null
        : this.pictureCopy(this.source);
    this.reshaped = false;
    this.scale = scale;
    if (!kept) this.clearAll = true;
    this.canvas.width = Math.max(1, Math.round(project.width * this.scale));
    this.canvas.height = Math.max(1, Math.round(project.height * this.scale));
    if (this.basing) this.sizeBase();
    if (kept) {
      const ctx = this.basing ? this.baseCtx : this.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(kept, 0, 0, this.canvas.width, this.canvas.height);
      kept.width = kept.height = 1;
      this.paintGaps(ctx);
      this.source = ctx.canvas;
    }
    for (const node of [this.canvas, this.overlay]) {
      node.style.width = `${cssW}px`;
      node.style.height = `${cssH}px`;
    }
    this.cssScale = fit;
    this.buildOverlay();
    // a render running: show its frame again (resizing cleared the canvas), but don't wake the players
    if (this.suspended) this.renderShown = 0;
    else this.draw();
  },

  /* the background round the cells, up to their very edges */
  paintGaps(ctx) {
    const { width, height } = ctx.canvas;
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    for (const rect of this.onPixels(this.drawLayout).rects)
      if (rect) ctx.rect(...[rect.x, rect.y, rect.w, rect.h].map((v) => Math.round(v * this.scale)));
    ctx.fillStyle = this.shown.background || '#000';
    ctx.fill('evenodd');
  },

  pictureCopy(canvas) {
    const copy = new OffscreenCanvas(canvas.width, canvas.height);
    copy.getContext('2d', { alpha: false }).drawImage(canvas, 0, 0);
    return copy;
  },

  /* ── the frame loop: runs while something moves, sleeps otherwise ── */

  wake() {
    if (this.looping) return;
    this.looping = true;
    requestAnimationFrame((now) => this.loop(now));
  },

  loop(now) {
    this.looping = false;
    this.looped = (this.looped || 0) + 1;
    if (this.suspended) {
      this.showRender(now);
      this.wake();
      return;
    }
    Clock.tick(now);
    Sound.updateLive(Clock.time);
    Sound.sync(Clock.playing, Clock.time, Project.data);
    if (this.due(now)) {
      const changed = this.dirty;
      const quiet = !changed && !Clock.playing && this.settled && !Sound.liveOn();
      const still = quiet && !this.fresh; // only the countdown ticked
      const feed = quiet && this.fresh; // only cameras have moved
      if (changed) this.changedAt = now;
      this.lastDraw = now;
      this.dirty = this.fresh = false;
      this.draw({ still, feed, reuse: Clock.playing && !changed });
      this.drawn = (this.drawn || 0) + 1;
    }
    const covered = this.covered();
    if (covered && !this.wasCovered)
      for (const player of this.players) for (const deck of player.decks) deck.hold();
    if (covered !== this.wasCovered) Cameras.tend();
    this.wasCovered = covered;
    this.measure(now);
    const awake = this.awake(now);
    if (this.frames++ % 6 === 0 || !awake) Bus.emit('tick');
    if (awake) this.wake();
    else this.sleep(now);
  },

  /* Does the next animation frame have anything to do? */
  awake(now) {
    if (Clock.playing || Sound.live) return true;
    if (this.covered()) return false;
    return this.dirty || this.fresh || this.settling(now) || this.ticking();
  },

  /* paused, with cells still waiting for their pictures */
  settling(now) {
    return !this.settled && now - (this.changedAt || 0) < this.SETTLE_FOR;
  },

  /* a live countdown runs with the computer's clock, played or not, once it has something to show */
  ticking() {
    return Countdown.runs(Project.data) && Countdown.quiet(Project.data) <= 0;
  },

  /* Nothing moves: no animation frames until something wakes the loop. A timer goes on once a second for as long
     as there are clips to let go of, and one waits for a countdown that hasn't come in yet. */
  sleep(now) {
    clearTimeout(this.napTimer);
    this.napTimer = null;
    const quiet = Countdown.runs(Project.data) && !this.covered() ? Countdown.quiet(Project.data) : 0;
    const tidying = now - this.movedAt < this.REST_AFTER + FrameDeck.LINGER + 2000;
    if (!tidying && !quiet) return;
    this.napTimer = setTimeout(
      () => {
        if (this.looping || this.suspended) return;
        const time = performance.now();
        if (tidying) this.measure(time);
        if (this.awake(time)) this.wake();
        else this.sleep(time);
      },
      tidying ? 1050 : clamp(quiet, 50, 60000)
    );
  },

  /* Draw only when there's something new: playing, once per frame of the composition's frame rate, or of the
     Preview frame-rate cap if that's lower (the clips change no faster, and a 144 Hz screen would otherwise draw
     everything 144 times a second); paused, when something changed, PAUSED_RATE times a second while cells are
     still seeking or live input plays, when a camera has a new frame, and when a live countdown shows something new; else never. */
  due(now) {
    if (this.covered()) return false;
    if (Clock.playing) {
      const frameNo = Math.floor(Clock.time * this.rate() + 1e-6);
      if (frameNo === this.lastFrameNo) return false;
      this.lastFrameNo = frameNo;
      return true;
    }
    this.lastFrameNo = -1;
    if (this.dirty) return true;
    const since = now - this.lastDraw + this.EARLY;
    if (this.fresh && since >= 1000 / this.rate()) return true;
    if ((this.settling(now) || Sound.liveOn()) && since >= 1000 / this.PAUSED_RATE) return true;
    return (
      this.ticking() &&
      since >= 1000 / this.rate() &&
      Countdown.changed(this.shown || Project.data, Clock.time)
    );
  },

  /* Once a second: how many frames the preview drew, how fast the playing clips delivered theirs, and how many
     of those the video decoders dropped (late). Shown in the transport bar. */
  measure(now) {
    if (!this.statsSince || now - this.statsSince > 3000) {
      this.statsSince = now; // the first time, or after sleeping
      this.drawn = this.looped = 0;
      return;
    }
    const seconds = (now - this.statsSince) / 1000;
    if (seconds < 1) return;
    this.tidy(now);
    let frames = 0;
    let dropped = 0;
    let playing = 0;
    let open = 0;
    let cpu = 0;
    const last = this.deckCounts || new WeakMap();
    const next = new WeakMap();
    for (const player of this.players) {
      for (const deck of player.decks) {
        if (!deck.fileId) continue;
        open++;
        if (deck.kind === 'cpu') cpu++;
        const { totalVideoFrames, droppedVideoFrames } = deck.quality();
        next.set(deck, { totalVideoFrames, droppedVideoFrames });
        const before = last.get(deck);
        if (deck.paused || !before) continue;
        playing++;
        frames += Math.max(0, totalVideoFrames - before.totalVideoFrames);
        dropped += Math.max(0, droppedVideoFrames - before.droppedVideoFrames);
      }
    }
    this.deckCounts = next;
    this.stats = {
      fps: this.drawn / seconds,
      target: this.rate(),
      capped: this.rate() < Project.data.fps,
      clipFps: playing ? frames / playing / seconds : 0,
      dropped: frames ? dropped / frames : 0,
      playing,
      open,
      cpu,
      live: Clock.playing && !this.covered(),
    };
    if (this.stats.live && !document.hidden) {
      const { fps, target } = this.stats;
      // tracking gives way before the picture does
      const giving = now >= this.judgeFrom && Tracking.judge(fps < target * this.LATE, fps >= target * 0.95);
      if (!giving) this.adapt(now, fps, target, this.looped / seconds);
    }
    this.statsSince = now;
    this.drawn = this.looped = 0;
    Bus.emit('stats');
  },

  /* Which way of drawing the effects is faster here: play the project from where it stands, drawing on every
     animation frame, `seconds` at a time, standard and combined in turn, twice. `report(done)` gets 0–1.
     → { standard, combined: { fps } (frames a second, at most the screen's), why: '' or the reason combined.js
     didn't draw this project } or null
     (stopped: the preview was covered or a render began). */
  async compareEffects(report = () => {}, seconds = 3) {
    if (this.comparing || this.suspended || this.covered()) return null;
    const kept = this.settings.effects;
    const { time, playing } = Clock;
    const totals = { standard: { draws: 0, s: 0 }, combined: { draws: 0, s: 0 } };
    const next = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const draw = this.draw;
    let counting = null;
    this.comparing = true;
    this.draw = (options) => {
      draw.call(this, options);
      if (counting) counting.draws++;
    };
    let joined = 0;
    let why = '';
    try {
      const order = ['standard', 'combined', 'combined', 'standard'];
      for (let i = 0; i < order.length; i++) {
        this.settings.effects = order[i];
        Clock.seek(time);
        if (!Clock.playing) Clock.play();
        const start = performance.now();
        let from = 0;
        const drawn = Combined.drawn;
        for (let now = start; now - start < 1000 + seconds * 1000; now = performance.now()) {
          if (this.suspended || this.covered() || document.hidden || !Clock.playing) return null;
          if (!from && now - start > 1000) {
            from = now; // the first second: clips open and jump into place
            counting = totals[order[i]];
          }
          await next();
          report((i + Math.min(1, (now - start) / (1000 + seconds * 1000))) / order.length);
        }
        counting.s += (performance.now() - from) / 1000;
        counting = null;
        joined += Combined.drawn - drawn;
        if (order[i] === 'combined') why = Combined.why;
      }
    } finally {
      this.draw = draw;
      this.comparing = false;
      this.settings.effects = kept;
      this.lastFrameNo = -1;
      if (!this.suspended) {
        if (!playing) Clock.pause();
        Clock.seek(time);
      }
    }
    const result = ({ draws, s }) => ({ fps: draws / s });
    return {
      standard: result(totals.standard),
      combined: result(totals.combined),
      why: joined ? '' : why,
    };
  },

  /* Let go of what nothing uses: decks no layer plays, files no deck has open, and every clip once the cells
     haven't moved for REST_AFTER. */
  tidy(now) {
    const rest = now - this.movedAt > this.REST_AFTER;
    for (const player of this.players) {
      if (rest) player.rest();
      else if (!Clock.playing) player.release(player.busy); // (playing, each frame does)
    }
    FrameDeck.sweep(now);
    // (what the last draw used stays, however long ago that was)
    Compositor.releaseUnused(Math.min(now - this.UNUSED_AFTER, this.movedAt), this.source);
    Mosh.release(this.mosh, this.UNUSED_AFTER);
    Combined.release(this.UNUSED_AFTER);
  },

  /* Draw one preview frame: each cell's pictures into the base canvas (a seeking cell keeps its last
     picture), then the base onto the screen with mosh, logos, the Look and the Frame (Compositor.finish).
     `still`: the cells are as they were, only the countdown over them changed; `feed`: only cameras have new
     frames; `reuse`: cells still showing the
     frame they drew last aren't drawn again (see CellPlayer.pictures). */
  draw(options = {}) {
    Compositor.quality = this.low() ? 'low' : 'high'; // only while this frame draws: the render always draws 'high'
    Compositor.light = this.power >= 4;
    Compositor.combined = this.settings.effects === 'combined' ? Combined : null; // (never in the render)
    Cameras.live = true; // (their feeds: nor these)
    Countdown.live = true; // the countdown reads the computer's clock here, never in the render
    try {
      this.drawFrame(options);
    } finally {
      Compositor.quality = 'high';
      Compositor.combined = null;
      Compositor.light = false;
      Countdown.live = false;
      Cameras.live = false;
    }
  },

  drawFrame({ still = false, feed = false, reuse = false }) {
    // with the timeline on, the scene playing now (its own grid and cells); otherwise the project
    const project = Scenes.at(Project.data, Clock.time, Clock.lap);
    if (project !== this.shown || this.relayout) {
      // another scene's grid: repaint around the cells too (after an undo the project is a new object, but with
      // the same grid the cells keep their pictures while their clips load)
      const shape = project === Project.data ? this.shape : null;
      if (project !== this.shown && !(shape && shape === this.shownShape)) this.clearAll = true;
      this.shownShape = shape;
      this.relayout = false;
      this.shown = project;
      this.drawLayout = project === Project.data ? this.layout : Layout.compute(project);
      while (this.players.length < project.cells.length) this.players.push(new CellPlayer(this.holder));
      this.overlay.classList.toggle('timeline', project !== Project.data);
      still = feed = reuse = false;
    }
    const layout = this.drawLayout;
    if (feed && !this.clearAll && this.source && !Matrix.wallMode(project)) this.drawFeeds(project, layout);
    else if (!still || this.clearAll || !this.source)
      this.drawCells(project, layout, reuse && !this.clearAll);
    else if (this.settings.view === 'signal') {
      this.finish(project, layout, Countdown.rects(project, layout));
      return;
    }
    this.finish(project, layout);
  },

  /* The cells into the base canvas → this.source, the picture to finish from. */
  drawCells(project, layout, reuse) {
    const cells = project.cells;
    this.movedAt = performance.now();
    const resting = Matrix.resting(project, layout); // video matrix members show their group's lead
    const fed =
      this.settings.view === 'wall' && project === Project.data ? Wall.fedCells(project, layout) : null;
    if (reuse && Matrix.wallMode(project)) reuse = false; // wall clips are painted over the members' pictures
    let settled = true;
    for (let i = 0; i < this.players.length; i++) {
      const shown = i < cells.length && layout.rects[i] && !resting.has(i) && !(fed && !fed.has(i));
      const player = this.players[i];
      player.update(
        shown ? Schedule.at(cells[i], Clock.time, project) : null,
        Clock.playing,
        project,
        cells[i]
      );
      if (!player.settled) settled = false;
    }
    this.settled = settled;
    this.paintPictures(project, layout, (i) => this.players[i].pictures(reuse));
    Cameras.tend();
  },

  /* Paused, with new camera frames: the cells showing cameras drawn again as they stand, the others kept. (Not a
     move of the cells for REST_AFTER: the clips of the others can still close.) */
  drawFeeds(project, layout) {
    this.paintPictures(project, layout, (i) =>
      this.players[i].showsCamera ? this.players[i].pictures(true) : 'keep'
    );
  },

  /* `pictures(i)`: cell i's layers, or 'keep' → this.source */
  paintPictures(project, layout, pictures) {
    this.useBase(this.settings.view !== 'signal' || !Compositor.bare(project, layout, Clock.time));
    const base = this.basing ? this.baseCtx : this.ctx;
    base.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    base.imageSmoothingQuality = Compositor.smoothing();
    this.source = Compositor.cells(base, project, this.onPixels(layout), pictures, this.clearAll, Clock.time);
    this.clearAll = false;
  },

  basing: true, // the cells are drawn into the base first (see useBase)
  sizeBase() {
    this.base.width = this.canvas.width;
    this.base.height = this.canvas.height;
  },

  /* Draw the cells into the base (`on`), or straight onto the screen: with nothing over them the base would only
     be copied there whole, every frame. The one that takes over starts with the other's pictures, for the cells
     whose videos are seeking; the base's memory goes while it isn't used. */
  useBase(on) {
    if (on === this.basing) return;
    this.basing = on;
    if (on) this.sizeBase();
    const [from, to] = on ? [this.canvas, this.baseCtx] : [this.base, this.ctx];
    to.setTransform(1, 0, 0, 1, 0, 0);
    to.globalAlpha = 1;
    to.globalCompositeOperation = 'source-over';
    to.filter = 'none';
    to.drawImage(from, 0, 0);
    Compositor.unfiltered.set(to.canvas, [...(Compositor.unfiltered.get(from) || [])]);
    this.source = to.canvas;
    if (!on) this.base.width = this.base.height = 1;
  },

  /* `layout` with its cells' edges on whole canvas pixels (each at most half a pixel off), so neighbours share no
     pixel: a cell drawn again beside one that isn't would otherwise blend into its edge, a little more each time. */
  onPixels(layout) {
    if (this.snapped && this.snapped.of === layout && this.snapped.scale === this.scale)
      return this.snapped.layout;
    const s = this.scale;
    const at = (value) => Math.round(value * s) / s;
    const rects = layout.rects.map((rect) => {
      if (!rect) return rect;
      const x = at(rect.x);
      const y = at(rect.y);
      return { x, y, w: at(rect.x + rect.w) - x, h: at(rect.y + rect.h) - y };
    });
    this.snapped = { of: layout, scale: s, layout: { ...layout, rects } };
    return this.snapped.layout;
  },

  /* this.source onto the screen with everything that goes over the cells; `only`: just these rectangles of it
     (output pixels), the rest of the canvas stays as it is. */
  finish(project, layout, only = null) {
    if (!this.basing) {
      this.mosh.time = null; // (Mosh is off: its next frame starts afresh, and its pictures can go)
      return; // the cells are on the screen already, and nothing goes over them
    }
    const ctx = this.ctx;
    ctx.save();
    if (only) {
      const s = this.scale;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.beginPath();
      for (const { x, y, w, h } of only) {
        const left = Math.floor(x * s);
        const top = Math.floor(y * s);
        ctx.rect(left, top, Math.ceil((x + w) * s) - left, Math.ceil((y + h) * s) - top);
      }
      ctx.clip();
    }
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.imageSmoothingQuality = Compositor.smoothing();
    Compositor.finish(ctx, this.source, this.scale, project, layout, Clock.time, this.mosh);
    ctx.restore();
    if (!only) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      this.drawView(ctx, layout, this.scale);
    }
  },

  /* The preview's view of the finished picture (the render is always the signal): 4:3 monitors or the wall. */
  drawView(ctx, layout, scale) {
    const view = this.settings.view;
    if (view === 'monitors') this.squeezeToMonitors(ctx, layout, scale);
    else if (view === 'wall') Wall.drawView(ctx, Project.data.wall, layout.grid, scale);
  },

  /* Monitor view (preview only: the render is always the signal). A 4:3 monitor fed a 16:9 signal squeezes the
     whole picture into its 4:3 screen, so each grid cell (each monitor, spans included) is squeezed the same way,
     centred, with black either side: cells in 16:9→4:3 mode look right, any others look squashed, as they will on
     the monitors. The frame and its text are squeezed too, as they will be. `scale`: canvas pixels per output
     pixel. */
  squeezeToMonitors(ctx, layout, scale) {
    const canvas = ctx.canvas;
    const copy = (this.monitorCopy ||= document.createElement('canvas'));
    if (copy.width !== canvas.width || copy.height !== canvas.height) {
      copy.width = canvas.width;
      copy.height = canvas.height;
    }
    const copyCtx = Compositor.use(copy).getContext('2d', { alpha: false });
    copyCtx.drawImage(canvas, 0, 0);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.imageSmoothingQuality = Compositor.smoothing();
    ctx.fillStyle = '#000';
    for (const rect of layout.grid) {
      const x = Math.round(rect.x * scale);
      const y = Math.round(rect.y * scale);
      const w = Math.round((rect.x + rect.w) * scale) - x;
      const h = Math.round((rect.y + rect.h) * scale) - y;
      // the biggest 4:3 screen that fits the cell
      const screenW = Math.min(w, (h * 4) / 3);
      const screenH = Math.min(h, (w * 3) / 4);
      ctx.fillRect(x, y, w, h);
      ctx.drawImage(copy, x, y, w, h, x + (w - screenW) / 2, y + (h - screenH) / 2, screenW, screenH);
    }
    ctx.restore();
  },

  /* see CellPlayer.dropReleased */
  dropReleased() {
    let dropped = false;
    for (const player of this.players) dropped = player.dropReleased() || dropped;
    if (dropped) this.dirty = true;
  },

  /* Stop playing and drawing, and let go of every file (the export needs the decoders). */
  suspend() {
    Clock.pause();
    Sound.stopPlayback();
    this.suspended = true;
    this.useBase(true); // the render's frames go on the screen: keep the cells' pictures for afterwards
    for (const player of this.players) player.closeAll();
    Cameras.tend(); // (they pause too)
    FrameDeck.sweep(Infinity); // and their files: nothing sweeps them until resume
    this.wake(); // to show the render's frames
  },

  resume() {
    this.suspended = false;
    this.dirty = true; // back to the live picture straight away
  },

  /* While a render runs: show the frame it drew last (Exporter.view) instead of the live preview, at most
     RENDER_VIEW_RATE times a second (it's a copy of the full-size frame, scaled down). */
  showRender(now) {
    const view = Exporter.view;
    if (!view || view.count === this.renderShown) return;
    if (this.renderShown && now - this.renderShownAt < 1000 / this.RENDER_VIEW_RATE) return;
    this.renderShown = view.count;
    this.renderShownAt = now;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(view.canvas, 0, 0, this.canvas.width, this.canvas.height);
    if (view.layout) this.drawView(ctx, view.layout, this.canvas.width / view.canvas.width);
  },

  /* ── the grid overlay: selection and drop targets ── */

  /* One box per cell (a span's lead gets the block). Click selects; a clip or folder from the library dropped on
     a box is assigned (Bus 'assign'); a box dragged onto another swaps the two cells (Bus 'swapcells'). */
  buildOverlay() {
    this.overlay.textContent = '';
    const LIBRARY = 'application/x-videoarray'; // a library row: { kind, id }
    const CELL = 'application/x-videoarray-cell'; // a cell box: its index
    this.layout.rects.forEach((rect, index) => {
      if (!rect) return; // inside a span: the span's box covers it
      const s = this.cssScale;
      const node = el('div.cell-box', {
        dataset: { index },
        draggable: true,
        style: `left:${rect.x * s}px;top:${rect.y * s}px;width:${rect.w * s}px;height:${rect.h * s}px`,
        onclick: (event) => this.select(index, event.shiftKey || event.ctrlKey || event.metaKey),
        ondragstart: (event) => {
          if (Exporter.running) return event.preventDefault();
          this.draggedCell = index; // dragover can't read the data, only its type
          event.dataTransfer.setData(CELL, String(index));
          event.dataTransfer.effectAllowed = 'move';
        },
        ondragend: () => (this.draggedCell = null),
        ondragover: (event) => {
          const types = event.dataTransfer.types;
          const swapping = types.includes(CELL);
          if (!types.includes(LIBRARY) && !(swapping && this.draggedCell !== index)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = swapping ? 'move' : 'copy';
          node.classList.add('drop');
          node.classList.toggle('swap', swapping);
        },
        ondragleave: () => node.classList.remove('drop', 'swap'),
        ondrop: (event) => {
          node.classList.remove('drop', 'swap');
          const cell = event.dataTransfer.getData(CELL);
          const data = event.dataTransfer.getData(LIBRARY);
          if (!cell && !data) return;
          event.preventDefault();
          event.stopPropagation();
          if (cell) {
            if (Number(cell) !== index) Bus.emit('swapcells', { from: Number(cell), to: index });
            return;
          }
          Bus.emit('assign', {
            cells: this.selected.has(index) ? [...this.selected] : [index],
            source: JSON.parse(data),
          });
        },
      });
      node.append(el('span.cell-label'));
      this.overlay.append(node);
    });
    this.drawOverlayLabels();
  },

  /* The label over each cell: its number and what it plays; marked when selected, empty or "not loaded". */
  drawOverlayLabels() {
    const cells = Project.data.cells;
    for (const node of this.overlay.children) {
      const index = Number(node.dataset.index);
      const cell = cells[index];
      node.classList.toggle('selected', this.selected.has(index));
      const missing = cell.source && !Media.sourceExists(cell.source);
      node.classList.toggle('missing', !!missing);
      node.classList.toggle('empty', !cell.source);
      const label = node.firstChild;
      // a video matrix member other than its lead shows the lead's picture, not its own source
      // (in wall clips mode every member plays its own until the lead plays a wall clip)
      const group =
        cell.matrix && !Matrix.wallMode(Project.data) && Matrix.groupOf(Project.data, this.layout, index);
      const what =
        group && group.lead !== index
          ? ` · cell ${group.lead + 1}'s picture`
          : cell.source
            ? ' · ' + Media.sourceName(cell.source)
            : '';
      label.textContent = `${index + 1}${cell.matrix ? ` ▦${cell.matrix}` : ''}${what}${
        missing && !(group && group.lead !== index) ? ' (not loaded)' : ''
      }`;
    }
  },

  select(index, add) {
    if (add) {
      if (this.selected.has(index) && this.selected.size > 1) this.selected.delete(index);
      else this.selected.add(index);
    } else {
      this.selected = new Set([index]);
    }
    this.drawOverlayLabels();
    Bus.emit('selection');
  },

  selectAll() {
    this.selected = new Set(
      Project.data.cells.map((_, index) => index).filter((index) => this.layout.rects[index])
    );
    this.drawOverlayLabels();
    Bus.emit('selection');
  },
};
