/* decks.js: what plays the clips of the preview's cells.
 *
 * Defines: VideoDeck, FrameDeck, CellPlayer
 *
 * A deck plays one stretch of a clip. There are two kinds with the same interface:
 *   VideoDeck: a <video> element, decoded by the graphics card. It plays by itself; the deck nudges its speed to
 *     stay with the clock and jumps when it drifts far (after a seek, or when a slow disk falls behind).
 *   FrameDeck: our own decoder on the processor (WebCodecs through Mediabunny), for proxies and other small
 *     clips with Decode: Processor (the default). It always shows the exact frame for the clock's time.
 * A cell keeps up to four decks (the clip on screen, one blending in, a transition clip, the next one loading)
 * so it switches clips without a gap, and lets go of the ones it no longer needs (CellPlayer).
 */
'use strict';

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
