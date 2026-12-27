/* secondscreen.js: the program (program.js) by itself, full screen on other monitors, while the controls stay on this one.
 *
 * Defines: SecondScreen
 *
 * The Render view's Screens section (panels/screens.js) lists the monitors and opens and closes them. Each is a window
 * holding one canvas, and all of them show the same picture (`show`).
 *
 * Where the preview shows the program too, nothing is decoded or drawn a second time (`mirrors`): Preview draws the cells
 * once, big enough for the largest screen (Preview.resize asks `scale`), and the finished picture is copied over before
 * the preview's 4:3 or Wall view goes on top. Where it shows something else (a scene being edited while the sequence is
 * out), the screens have a `feed` of their own: a second Preview with its own players and canvases, drawn right after the
 * first. As the two part or meet, the one that goes on takes the other's clips and pictures over (`trade`), so nothing
 * on the screens blinks. Quality counts for both.
 *
 * Chrome asks whether the page may see the monitors (Window Management), and for a page opened from a folder it never
 * remembers the answer: `details` keeps what it gave, so it asks once each time the app is opened. A window can only be
 * made full screen by a key or a click of its own, so the first one in it does that; later keys go to the app (they'd do
 * nothing otherwise). While a render runs the screens keep their last picture.
 */
'use strict';

const SecondScreen = {
  details: null, // Chrome's ScreenDetails: the monitors, kept up to date by itself
  refused: false, // Chrome or the user said no
  outputs: new Map(), // a monitor's id → { win, canvas, ctx }
  feed: null,
  mirrored: false, // as of the last sync
  HOLD: 1500, // ms a new pick may take to have its pictures before it shows without them
  pickedAt: -Infinity,

  init() {
    // without this page they would only stand still
    window.addEventListener('pagehide', () => {
      for (const { win } of this.outputs.values()) win.close();
    });
  },

  /* is anything out? */
  get on() {
    return this.outputs.size > 0;
  },
  /* the screens show what the preview draws */
  get mirrors() {
    return this.on && Program.project() === Preview.subject();
  },
  /* the window whose frames drive the show while the app is minimised */
  get win() {
    const [first] = this.outputs.values();
    return first ? first.win : null;
  },

  /* ── the monitors ── */

  /* Ask Chrome for the monitors (needs a click) → are there any to list? */
  async find() {
    if (!this.details && window.getScreenDetails) {
      this.details = await window.getScreenDetails().catch(() => null);
      this.refused = !this.details;
      if (this.details)
        for (const name of ['screenschange', 'currentscreenchange'])
          this.details.addEventListener(name, () => Bus.emit('screens'));
    }
    Bus.emit('screens');
    return !!this.details;
  },

  /* → [{ id, name, label, size, here, place }], the main one first, then from left to right; one without a place of its own
     where Chrome tells nothing */
  monitors() {
    if (!this.details)
      return [{ id: 'window', name: 'Window', size: '', here: false, place: 'width=960,height=540' }];
    const { screens, currentScreen } = this.details;
    return [...screens]
      .sort((a, b) => b.isPrimary - a.isPrimary || a.left - b.left || a.top - b.top)
      .map((one, index) => ({
        id: `${one.left},${one.top}`,
        name: `Monitor ${index + 1}`,
        label: one.label || '',
        size: [one.width, one.height].map((side) => Math.round(side * one.devicePixelRatio)).join(' × '),
        here: one === currentScreen,
        place: `left=${one.availLeft},top=${one.availTop},width=${one.availWidth},height=${one.availHeight}`,
      }));
  },

  /* Open the window on a monitor of the list. Straight from a key press or a click. */
  open({ id, name, place }) {
    if (this.outputs.has(id) || Exporter.running) return;
    const win = window.open('', `videoarray-screen-${id.replace(/\W/g, '_')}`, `popup,${place}`);
    if (!win) throw new Error('Chrome blocked the window for the monitor');
    const doc = win.document;
    doc.title = `VideoArray, ${name}: any key for full screen`;
    doc.body.style.cssText = 'margin:0;background:#000;overflow:hidden;cursor:none';
    const canvas = doc.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100vw;height:100vh;object-fit:contain';
    doc.body.replaceChildren(canvas);
    const output = { win, canvas, ctx: canvas.getContext('2d', { alpha: false }) };
    win.addEventListener('pointerdown', () => this.fill(win));
    win.addEventListener('keydown', (event) => this.key(event, win));
    win.addEventListener('resize', () => this.outputs.get(id) === output && Preview.resize());
    win.addEventListener('pagehide', () => this.outputs.get(id) === output && this.gone(id));
    doc.addEventListener('fullscreenchange', () => Bus.emit('screens'));
    this.outputs.set(id, output);
    // the monitor mustn't go to sleep during a show (Chrome lets go of this with the window)
    win.navigator.wakeLock?.request('screen').catch(() => {});
    this.changed();
  },

  isFull(id) {
    const output = this.outputs.get(id);
    return !!output && !!output.win.document.fullscreenElement;
  },

  /* A key pressed in one: full screen first, then the app's (not those with Ctrl: they open Chrome's dialogs, which
     need a press in the app's own window). Esc is Chrome's: it leaves full screen. */
  key(event, win) {
    if (event.key === 'Escape') return;
    if (!win.document.fullscreenElement) return this.fill(win);
    if (event.ctrlKey || event.metaKey) return;
    if (!document.body.dispatchEvent(new KeyboardEvent('keydown', event))) event.preventDefault();
  },

  fill(win) {
    const doc = win.document;
    if (!doc.fullscreenElement) doc.documentElement.requestFullscreen().catch(() => {}); // (Alt alone isn't a press)
  },

  close(id) {
    const output = this.outputs.get(id);
    if (!output) return;
    this.gone(id);
    output.win.close();
  },

  gone(id) {
    this.outputs.delete(id);
    this.changed();
  },

  /* one came or went: the preview's size, and what it draws while it's covered, depend on it */
  changed() {
    this.sync();
    Preview.moveLoop();
    Preview.bide();
    Preview.resize();
    Preview.lastFrameNo = -1;
    Preview.dirty = true;
    Cameras.tend();
    Bus.emit('screens');
  },

  /* ── the picture ── */

  /* the user picked something else to go out */
  repicked() {
    this.pickedAt = performance.now();
  },

  /* The preview went on to show something else than the program, or came back to it. */
  sync() {
    const { mirrors } = this;
    if (!this.on && this.feed) this.dropFeed();
    if (mirrors === this.mirrored) return;
    const before = this.mirrored;
    this.mirrored = mirrors;
    if (before && this.on) this.trade(Preview, (this.feed ||= this.makeFeed()));
    else if (mirrors && this.feed) {
      this.trade(this.feed, Preview);
      this.dropFeed();
    }
    Preview.resize();
  },

  makeFeed() {
    const canvas = (width = 1) => Object.assign(document.createElement('canvas'), { width, height: 1 });
    const feed = Object.create(Preview);
    const [screen, base] = [canvas(), canvas()];
    return Object.assign(feed, {
      settings: Object.assign(Object.create(Preview.settings), { view: 'signal' }),
      canvas: screen,
      ctx: screen.getContext('2d', { alpha: false }),
      base,
      baseCtx: base.getContext('2d', { alpha: false }),
      overlay: document.createElement('div'), // (never on the page)
      mosh: Mosh.state(),
      players: [],
      shown: null,
      shownShape: null,
      drawLayout: null,
      relayout: false,
      snapped: null,
      source: null,
      basing: true,
      clearAll: true,
      settled: false,
      scale: 0,
      subject: () => Program.project(),
      present: () => this.show(feed),
    });
  },
  dropFeed() {
    for (const player of this.feed.players) player.dispose();
    for (const canvas of [this.feed.canvas, this.feed.base]) canvas.width = canvas.height = 1;
    Mosh.release(this.feed.mosh, 0);
    this.feed = null;
  },

  /* `to` goes on with what `from` was showing: its clips where they are, its pictures, Mosh's past */
  trade(from, to) {
    for (const player of to.players) player.dispose();
    Object.assign(to, {
      players: from.players,
      mosh: from.mosh,
      shown: from.shown,
      shownShape: from.shownShape,
      drawLayout: from.drawLayout,
      settled: from.settled,
      snapped: null,
      clearAll: !from.source,
    });
    if (to === this.feed) {
      to.scale = from.scale;
      to.canvas.width = from.canvas.width;
      to.canvas.height = from.canvas.height;
    }
    if (from.source) {
      to.basing = true;
      to.sizeBase();
      const ctx = to.baseCtx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.filter = 'none';
      ctx.drawImage(from.source, 0, 0, to.base.width, to.base.height);
      Compositor.unfiltered.set(to.base, [...(Compositor.unfiltered.get(from.source) || [])]);
      to.source = to.base;
    }
    const nothing = { shown: null, shownShape: null, source: null, clearAll: true };
    Object.assign(from, { players: [], mosh: Mosh.state(), ...nothing });
  },

  /* A frame for the screens, right after the preview's (from Preview.step): nothing to do where it drew theirs. */
  draw(options) {
    if (!this.on || this.mirrored) return;
    const feed = (this.feed ||= this.makeFeed());
    const { width, height } = Project.data;
    const scale = Math.min(1, this.scale(Project.data)) * Preview.size();
    const [w, h] = [width, height].map((side) => Math.max(1, Math.round(side * scale)));
    if (feed.canvas.width !== w || feed.canvas.height !== h) {
      const kept = feed.source && feed.source.width > 1 ? feed.pictureCopy(feed.source) : null;
      feed.scale = scale;
      feed.snapped = null;
      feed.canvas.width = w;
      feed.canvas.height = h;
      if (feed.basing) feed.sizeBase();
      const ctx = feed.basing ? feed.baseCtx : feed.ctx;
      if (kept) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(kept, 0, 0, w, h);
        feed.source = ctx.canvas;
      }
      feed.clearAll = !kept;
      options = { at: options.at };
    }
    feed.draw(options);
  },

  /* canvas pixels per output pixel that fill the largest screen (0: none is out) */
  scale(project) {
    let most = 0;
    for (const { win } of this.outputs.values()) {
      const { innerWidth, innerHeight, devicePixelRatio } = win;
      const fit = Math.min(innerWidth / project.width, innerHeight / project.height);
      most = Math.max(most, fit * devicePixelRatio);
    }
    return most;
  },

  /* the finished picture, just drawn by `stage` (Preview or the feed) */
  show(stage) {
    // (just picked, and its clips are still opening: what was there stays a moment longer)
    if (!stage.settled && performance.now() - this.pickedAt < this.HOLD) return;
    const from = stage.canvas;
    for (const { canvas, ctx } of this.outputs.values()) {
      if (canvas.width !== from.width || canvas.height !== from.height) {
        canvas.width = from.width;
        canvas.height = from.height;
      }
      ctx.drawImage(from, 0, 0);
    }
  },
};
