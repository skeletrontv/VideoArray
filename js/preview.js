/* preview.js: live playback of the composition in the page.
 *
 * Defines: Clock, Preview
 *
 * One master clock (Clock) drives every cell. Each frame, Preview asks the schedule what each cell shows
 * (Schedule.at: one clip, or two while one blends into the next), and the cell's CellPlayer keeps a deck playing
 * each of those clips (decks.js).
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
 * With a second screen open (secondscreen.js) the picture is drawn big enough for it, also while covered here.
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
      // (in a Show nothing starts again: the time just counts up)
      if (length > 0 && this.time >= length && !showing(Project.data)) {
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
  time: 0, //         the composition time it drew last (see nextFrame)
  source: null, //    the cells' picture as drawn last, before the Look, the Frame and the countdown
  lastFrameNo: -1,
  MARGIN: 16, // px around the picture (none in full screen)
  PAUSED_RATE: 15, // draws a second while paused and something still comes in (seeking cells)
  SETTLE_FOR: 5000, // ms a paused preview looks for missing pictures at that rate; then decks wake it (arrived)
  EARLY: 4, //        ms a draw may come early, so 30 a second on a 60 Hz screen isn't rounded down to 20
  UNUSED_AFTER: 10000, // ms after which canvases no effect draws into any more are emptied
  REST_AFTER: 30000, // ms after which the clips of a preview that stands still (or is covered) are closed
  settled: false, // every cell had its picture at the last draw (see due)
  RENDER_VIEW_RATE: 30, // most frames a second shown while a render runs (see showRender)
  stats: null, //     { fps, target, clipFps, dropped, playing, open, cpu } over the last second (see measure)

  /* Settings for this computer (not the project): kept in this browser. */
  SETTINGS_KEY: 'videoarray.preview',
  SETTINGS_VERSION: 4, // 2: Processor became the default Decode; 3: Auto the default Quality; 4: Quality in per cent
  settings: null,
  SETTING_DEFAULTS: {
    decode: 'cpu', // 'cpu': proxies decoded on the processor | 'gpu': <video> elements (the graphics card's decoder)
    fpsCap: 30, //   most frames a second the preview draws (0: the composition's frame rate)
    // 'auto': 100%, made lighter step by step while this computer can't keep up (see adapt), or how big the preview
    // is drawn, in per cent of its size on screen: '100' and '75' draw everything as the render does; '50' and '25'
    // are for live shows on slow computers (Compositor.quality 'low'): quicker scaling, glitches worked out on fewer
    // pixels, the frame-rate cap kept with Mosh on
    quality: 'auto',
    // 'standard' | 'combined': on trial, the filters, trails, VHS, scanlines, grain and vignette in one pass on the
    // graphics card (combined.js); the render always draws them the standard way
    effects: 'standard',
    // 'signal': the picture as rendered | 'monitors': each cell as a 4:3 monitor shows it | 'wall': each cell on
    // its screen in the photo of the wall (Wall.drawView)
    view: 'signal',
  },

  QUALITIES: ['auto', '100', '75', '50', '25'],
  CAPS: [60, 50, 30, 25, 24, 20, 15, 12], // the frame-rate caps to choose from (and 0: none)

  /* This computer's Preview settings (localStorage), with the defaults for anything not saved. */
  loadSettings() {
    const saved = Saved.read(this.SETTINGS_KEY, {});
    const d = this.SETTING_DEFAULTS;
    // before version 4 it was 'high' (before 3 only as the default) or 'low', with Size (1 or 0.5) beside it
    let { quality } = saved;
    if (quality === 'high' && saved.version >= 3) quality = saved.size === 0.5 ? '50' : '100';
    if (quality === 'low') quality = '50';
    // settings saved before version 2 carry the old default ('gpu') whenever something else was changed
    const chosen = saved.decode === 'cpu' || (saved.decode === 'gpu' && saved.version >= 2);
    this.settings = {
      decode: chosen ? saved.decode : d.decode,
      fpsCap: [0, ...this.CAPS].includes(saved.fpsCap) ? saved.fpsCap : d.fpsCap,
      quality: this.QUALITIES.includes(quality) ? quality : d.quality,
      effects: saved.effects === 'combined' ? 'combined' : d.effects,
      view: ['monitors', 'wall'].includes(saved.view) ? saved.view : d.view,
    };
  },

  /* Change one Preview setting, save it, and redraw. */
  setSetting(name, value) {
    this.settings[name] = value;
    Saved.write(this.SETTINGS_KEY, { ...this.settings, version: this.SETTINGS_VERSION });
    if (name === 'quality') {
      this.power = 0;
      this.resize();
    }
    this.bide();
    this.dirty = true;
    this.lastFrameNo = -1;
    Bus.emit('preview-settings');
  },

  /* Frames a second the preview draws while playing: the composition's, or the cap if that's lower. Not with Mosh
     on: it builds each frame from the last ones (trails, freezes, rewinds), so it needs every frame to look as the
     render will; at 50% and under the cap counts anyway (trails fade a little faster than in the render). */
  rate() {
    if (this.comparing) return 1000; // every animation frame (see compareEffects)
    const project = this.shown || Project.data;
    const cap = this.settings.fpsCap;
    const capped = cap > 0 && (!Mosh.on(project) || this.low());
    const most = this.power >= 3 ? this.SLOW_FPS : Infinity;
    return Math.min(project.fps, capped ? cap : Infinity, most);
  },

  /* the lighter way of drawing: Quality 50% and under, chosen or reached by Auto */
  low() {
    return this.size() <= 0.5;
  },

  /* how big the preview is drawn, of its size on screen */
  size() {
    const { quality } = this.settings;
    return quality === 'auto' ? [1, 0.75, 0.5][Math.min(this.power, 2)] : Number(quality) / 100;
  },

  /* ── Quality Auto ── */

  power: 0, // how many of these steps it has taken; each keeps the ones before
  POWER_STEPS: ['', '75%', '50%', '50%, 20 fps', '50%, 20 fps, no textures or Mosh'],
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
     frame drawn and the screen's own rate (up to 60) kept up (so there's time to spare) takes one back. The render, and the
     project, never change. */
  adapt(now, fps, target, loops) {
    this.refresh = Math.max(loops, this.refresh * 0.995); // (falls slowly: the window may move to another screen)
    if (this.settings.quality !== 'auto' || this.comparing || now < this.judgeFrom) return;
    this.late = fps < target * this.LATE ? this.late + 1 : 0;
    // (on a 144 Hz screen every draw over 7 ms misses a refresh, which says nothing: 60 a second is enough)
    const spare = fps >= target * 0.95 && loops >= Math.min(60, this.refresh) * 0.9;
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

  /* The graphics card gave up (Generators.lose): Auto goes straight to 50%. */
  strained() {
    if (this.settings.quality === 'auto' && this.power < 2) this.setPower(2);
    this.easy = 0;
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
    if (step !== this.power) Diagnostics.note('quality auto', { step, look: Diagnostics.shown || '' });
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

  /* what it shows: what goes out in the Render view, else the project as it's edited */
  subject() {
    return UI.view === 'render' ? Program.project() : Project.data;
  },

  /* nobody sees anything: it's covered, and nothing is out on another monitor */
  unwatched() {
    return !SecondScreen.on && this.covered();
  },

  /* every cell's player, those of the other monitors included */
  allPlayers() {
    return SecondScreen.feed ? [...this.players, ...SecondScreen.feed.players] : this.players;
  },

  /* The preview can't be seen: its area is hidden (the Live view's own preview), or an editor covers it. */
  covered() {
    if (SecondScreen.mirrors) return false; // (it shows there)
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
      this.moveLoop();
      if (!document.hidden || SecondScreen.on) return;
      for (const player of this.allPlayers()) for (const deck of player.decks) deck.hold();
    });
    this.rebuild();
    this.wake();
  },

  /* After any change to the project: a player per cell and the layout; the canvas and the grid overlay only when
     the grid, the output size or the background changed (most edits, like a slider being dragged, leave them). */
  rebuild() {
    SecondScreen.sync(); // (first: what's out keeps the players it has)
    const project = Project.data;
    this.dirty = true;
    this.layout = Layout.compute(project);
    this.relayout = true; // draw() picks the scene again
    const { width, height } = project;
    const shape = this.shapeOf(project, this.layout);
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

  /* what makes the cells' pictures start afresh when it changes: the grid, the output, and which scene it is */
  shapeOf({ width, height, background, cells, sceneItem, sceneName, programName }, layout) {
    return JSON.stringify([
      width,
      height,
      background,
      cells.length,
      layout,
      sceneItem,
      sceneName,
      programName,
    ]);
  },

  /* Fit the canvas to the preview area, at screen resolution (× the Size setting), never above the output size.
     Full screen fills the screen; otherwise a margin is left round it. `reshaped`: the grid changed. */
  resize(reshaped = false) {
    SecondScreen.sync();
    const project = Project.data;
    const area = $('#preview-area');
    const ratio = window.devicePixelRatio || 1;
    this.reshaped ||= reshaped;
    this.areaHidden = area.clientWidth < 40 || area.clientHeight < 40;
    if (this.areaHidden && !SecondScreen.mirrors) {
      this.dirty = true;
      return; // (the live preview is there): keep the last size
    }
    const margin = document.fullscreenElement === area ? 0 : this.MARGIN;
    const fit = this.areaHidden
      ? this.cssScale || 1
      : Math.min((area.clientWidth - margin) / project.width, (area.clientHeight - margin) / project.height);
    const cssW = Math.max(1, Math.floor(project.width * fit));
    const cssH = Math.max(1, Math.floor(project.height * fit));
    const there = SecondScreen.mirrors ? SecondScreen.scale(project) : 0;
    const scale = Math.min(1, Math.max(fit * ratio, there)) * this.size();
    this.wake(); // (back in view, there may be something to draw)
    if (!this.reshaped && scale === this.scale && fit === this.cssScale) return; // back as it was
    this.dirty = true;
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
    else if (!this.covered()) {
      // (else `dirty` has it drawn once it shows: a draw wakes the clips)
      this.draw();
      this.changedAt = performance.now();
      this.dirty = false; // (drawn: not again on the next animation frame)
    }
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
    // with this window minimised, the second screen's frames keep the show going (its times count from another start)
    const from = document.hidden && SecondScreen.on ? SecondScreen.win : window;
    const id = from.requestAnimationFrame((now) => this.loop(from === window ? now : performance.now()));
    this.asked = { from, id };
  },

  /* the window whose frames drive the loop may have changed: ask again there */
  moveLoop() {
    if (!this.looping || !this.asked) return;
    this.asked.from.cancelAnimationFrame(this.asked.id);
    this.looping = false;
    this.wake();
  },

  /* One animation frame. If something in it fails, playback goes on: that frame is lost, not the show. */
  loop(now) {
    this.looping = false;
    this.looped = (this.looped || 0) + 1;
    try {
      this.step(now);
    } catch (error) {
      this.stumbled(error, now);
      if (Clock.playing || Sound.live || this.suspended) this.wake(); // (paused, the next change tries again)
    }
  },

  /* A frame failed half way: undo the clips and transforms it left on the canvases, and report the error where it
     shows in the console (the same one at most every few seconds). */
  stumbled(error, now) {
    for (const ctx of [this.ctx, this.baseCtx]) for (let i = 0; i < 16; i++) ctx.restore();
    const text = errorText(error);
    if (this.stumble && this.stumble.text === text && now - this.stumble.at < 5000) return;
    this.stumble = { text, at: now };
    setTimeout(() => {
      throw error;
    });
  },

  step(now) {
    if (this.suspended) {
      this.showRender(now);
      this.wake();
      return;
    }
    Clock.tick(now);
    Sound.updateLive(Sound.time());
    Sound.sync(Clock.playing, Clock.time, Project.data);
    if (this.due(now)) {
      const changed = this.dirty;
      const quiet = !changed && !Clock.playing && this.settled && !Sound.liveOn();
      const still = quiet && !this.fresh; // only the countdown ticked
      const feed = quiet && this.fresh; // only cameras have moved
      if (changed) this.changedAt = now;
      this.lastDraw = now;
      this.dirty = this.fresh = false;
      const began = performance.now();
      const at = Clock.playing ? this.moment : Clock;
      const options = { still, feed, reuse: Clock.playing && !changed, at };
      SecondScreen.sync();
      Diagnostics.timed('grid', null, () => {
        if (!this.covered()) this.draw(options);
        SecondScreen.draw(options);
      });
      Diagnostics.frame('grid', null, now, performance.now() - began);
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
    if (this.unwatched()) return false;
    return this.dirty || this.fresh || this.settling(now) || this.ticking();
  },

  /* paused, with cells still waiting for their pictures */
  settling(now) {
    const settled = this.settled && (!SecondScreen.feed || SecondScreen.feed.settled);
    return !settled && now - (this.changedAt || 0) < this.SETTLE_FOR;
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
    const quiet = Countdown.runs(Project.data) && !this.unwatched() ? Countdown.quiet(Project.data) : 0;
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
      clamp(quiet || 1050, 50, tidying ? 1050 : 60000)
    );
  },

  /* Draw only when there's something new: playing, once per frame of the composition's frame rate, or of the
     Preview frame-rate cap if that's lower (the clips change no faster, and a 144 Hz screen would otherwise draw
     everything 144 times a second); paused, when something changed, PAUSED_RATE times a second while cells are
     still seeking, as often as while playing with a live input on (at less, what reacts to it looked choppy), when a
     camera has a new frame, and when a live countdown shows something new; else never. */
  due(now) {
    if (this.unwatched()) return false;
    if (Clock.playing) return this.nextFrame(now);
    this.lastFrameNo = -1;
    if (this.dirty) return true;
    const since = now - this.lastDraw + this.EARLY;
    if (this.fresh && since >= 1000 / this.rate()) return true;
    if (Sound.liveOn() && since >= 1000 / this.rate()) return true;
    if (this.settling(now) && since >= 1000 / this.PAUSED_RATE) return true;
    return (
      this.ticking() &&
      since >= 1000 / this.rate() &&
      Countdown.changed(this.shown || Project.data, Clock.time)
    );
  },

  /* Playing: is it time for another frame of rate()? If so, `moment` is that frame's own time, as the render has it.
     Frames come evenly: where the screen gives a whole number of animation frames to each (30 a second at 60 or
     120 Hz) and those fall right on the change from one frame to the next, a tenth of a millisecond more or less
     decides which side they're on, and frames would last one and three refreshes in turn instead of two. So the
     count leans (at most half a frame) until the first refresh of each frame is half a refresh past its start. */
  nextFrame(now) {
    const rate = this.rate();
    const since = now - this.askedAt;
    this.askedAt = now;
    if (since > 3) this.refreshMs = Math.min(since, this.refreshMs * 1.01); // (longer ones are late)
    if (rate !== this.leanRate) {
      this.leanRate = rate;
      this.lean = 0;
    }
    const length = showing(Project.data) ? 0 : Project.data.exportDuration * rate; // in frames
    let at = Clock.time * rate + this.lean;
    let lap = Clock.lap;
    if (length > 0 && (at < 0 || at >= length)) {
      lap += Math.floor(at / length);
      at = mod(at, length);
    }
    const frameNo = Math.max(0, Math.floor(at + 1e-6));
    if (frameNo === this.lastFrameNo || frameNo === this.lastFrameNo - 1) return false; // (it leaned back)
    this.lastFrameNo = frameNo;
    const refresh = (this.refreshMs / 1000) * rate; // in frames
    if (refresh <= 1.05) {
      this.lean += 0.05 * (Math.min(1, refresh) / 2 - (at - frameNo));
      if (Math.abs(this.lean) > 0.5) this.lean -= Math.sign(this.lean);
    }
    this.moment = { time: frameNo / rate, lap };
    return true;
  },
  lean: 0, //         frames
  leanRate: 0,
  askedAt: 0,
  refreshMs: 1000, // the time between two animation frames when nothing holds them up
  moment: null,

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
    for (const player of this.allPlayers()) {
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
      live: Clock.playing && !this.unwatched(),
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
    const { feed } = SecondScreen;
    if (feed) {
      if (!Clock.playing) for (const player of feed.players) player.release(player.busy);
      Mosh.release(feed.mosh, this.UNUSED_AFTER);
    }
    Combined.release(this.UNUSED_AFTER);
    Bulge.release(this.shown || Project.data);
    CameraFx.release();
  },

  /* Draw one preview frame: each cell's pictures into the base canvas (a seeking cell keeps its last
     picture), then the base onto the screen with mosh, logos, the Look and the Frame (Compositor.finish).
     `at`: the moment to draw, { time, lap } (the clock's; playing, nextFrame's);
     `still`: the cells are as they were, only the countdown over them changed; `feed`: only cameras have new
     frames; `reuse`: cells still showing the
     frame they drew last aren't drawn again (see CellPlayer.pictures). */
  draw(options = {}) {
    Compositor.quality = this.low() ? 'low' : 'high'; // only while this frame draws: the render always draws 'high'
    Compositor.light = this.power >= 4;
    Compositor.combined = this.settings.effects === 'combined' ? Combined : null; // (never in the render)
    Cameras.live = true; // (their feeds: nor these)
    Generators.newFrame();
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

  drawFrame({ still = false, feed = false, reuse = false, at = Clock }) {
    const subject = this.subject();
    if (Clock.playing) Scenes.prepare(subject, at.time);
    // with the timeline on, the scene playing now (its own grid and cells); otherwise the project
    this.time = at.time;
    const project = Scenes.at(subject, at.time, at.lap);
    if (project !== this.shown || this.relayout) {
      // another scene's grid: repaint around the cells too (after an undo the project is a new object, but with
      // the same grid the cells keep their pictures while their clips load)
      this.drawLayout = project === Project.data ? this.layout : Layout.compute(project);
      const shape = this.shapeOf(project, this.drawLayout);
      if (project !== this.shown && shape !== this.shownShape) this.clearAll = true;
      this.shownShape = shape;
      this.relayout = false;
      this.shown = project;
      while (this.players.length < project.cells.length) this.players.push(new CellPlayer(this.holder));
      this.overlay.classList.toggle('timeline', project !== Project.data);
      still = feed = reuse = false;
    }
    const layout = this.drawLayout;
    // (one look ahead at a time: what's out on the other monitors comes first)
    if (Clock.playing && (this !== Preview || !SecondScreen.feed)) Ahead.getReady(subject, at, this.scale);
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
      this.settings.view === 'wall' && project === Project.data && !SecondScreen.mirrors
        ? Wall.fedCells(project, layout)
        : null;
    if (reuse && Matrix.wallMode(project)) reuse = false; // wall clips are painted over the members' pictures
    const shows = (i) => i < cells.length && layout.rects[i] && !resting.has(i) && !(fed && !fed.has(i));
    Schedule.inFrame(() =>
      this.players.forEach((player, i) => {
        const state = shows(i) ? Schedule.at(cells[i], this.time, project) : null;
        player.update(state, Clock.playing, project, cells[i]);
      })
    );
    this.settled = this.players.every((player) => player.settled);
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
    this.useBase(this.settings.view !== 'signal' || !Compositor.bare(project, layout, this.time));
    const base = this.basing ? this.baseCtx : this.ctx;
    base.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    base.imageSmoothingQuality = Compositor.smoothing();
    this.source = Compositor.cells(base, project, this.onPixels(layout), pictures, this.clearAll, this.time);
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
      this.present();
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
    Compositor.finish(ctx, this.source, this.scale, project, layout, this.time, this.mosh);
    ctx.restore();
    this.present();
    if (!only) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      this.drawView(ctx, layout, this.scale);
    }
  },

  /* the finished picture, before the 4:3 or Wall view: on to the other monitors */
  present() {
    if (SecondScreen.mirrors) SecondScreen.show(this);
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
    const copy = Compositor.wholeCopy(ctx.canvas);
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
    for (const player of this.allPlayers()) dropped = player.dropReleased() || dropped;
    if (dropped) this.dirty = true;
  },

  /* Stop playing and drawing, and let go of every file (the export needs the decoders). */
  suspend() {
    Clock.pause();
    Sound.stopPlayback();
    this.suspended = true;
    this.useBase(true); // the render's frames go on the screen: keep the cells' pictures for afterwards
    for (const player of this.allPlayers()) player.closeAll();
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

  /* The label over each cell: its number and what it plays; marked when selected, empty or "not loaded", and
     saying so when its camera is off. */
  drawOverlayLabels() {
    const cells = Project.data.cells;
    for (const node of this.overlay.children) {
      const index = Number(node.dataset.index);
      const cell = cells[index];
      node.classList.toggle('selected', this.selected.has(index));
      const missing = cell.source && !Media.sourceExists(cell.source);
      node.classList.toggle('missing', !!missing);
      node.classList.toggle('empty', !cell.source);
      const camera =
        cell.source && cell.source.kind === 'camera' && Cameras.find(Project.data, cell.source.id);
      const off = camera && !Cameras.isOn(camera.input);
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
        group && group.lead !== index ? '' : missing ? ' (not loaded)' : off ? ' (off)' : ''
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
