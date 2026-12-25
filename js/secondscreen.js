/* secondscreen.js: the composition by itself, full screen on a second monitor, while the controls stay on the first.
 *
 * Defines: SecondScreen
 *
 * Not shown in the app yet: Alt+O opens and closes it, and only while the page's address ends in #second-screen
 * (it can be typed on without reloading). Nothing in the app mentions it, the shortcuts sheet included.
 *
 * The output is a window of its own holding one canvas. Nothing is decoded or drawn a second time: each frame,
 * Preview draws the cells once, big enough for the larger of the two (Preview.resize asks `scale`), and `show`
 * copies the finished picture over, before the preview's 4:3 or Wall view goes on top. Quality counts for both.
 *
 * Chrome asks whether the page may see the monitors (Window Management), and for a page opened from a folder it never
 * remembers the answer: `screens` keeps what it gave, so it asks once each time the app is opened. Without that, or
 * with one monitor, the window opens where Chrome puts it and can be dragged over. A window can only be made full screen by a key or a
 * click of its own, so the first one in it does that; later keys go to the app (they'd do nothing otherwise).
 */
'use strict';

const SecondScreen = {
  ADDRESS: '#second-screen',
  win: null,
  canvas: null,
  ctx: null,
  opening: false,
  screens: null, // Chrome's ScreenDetails: the monitors, kept up to date by itself

  init() {
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.code !== 'KeyO' || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
          return;
        if (location.hash !== this.ADDRESS || event.repeat) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        this.on ? this.close() : this.open();
      },
      true
    );
    // without this page it would only stand still
    window.addEventListener('pagehide', () => this.on && this.win.close());
  },

  get on() {
    return !!this.win && !this.win.closed;
  },

  /* Open the window on another monitor than this one's, if there is one. Needs a key press or a click. */
  async open() {
    if (this.on || this.opening || Exporter.running) return;
    this.opening = true;
    const place = await this.place();
    this.opening = false;
    const win = window.open('', 'videoarray-second-screen', `popup,${place}`);
    if (!win) throw new Error('Chrome blocked the second screen’s window');
    const doc = win.document;
    doc.title = 'VideoArray: any key for full screen';
    doc.body.style.cssText = 'margin:0;background:#000;overflow:hidden;cursor:none';
    this.canvas = doc.createElement('canvas');
    this.canvas.style.cssText = 'display:block;width:100vw;height:100vh;object-fit:contain';
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    doc.body.replaceChildren(this.canvas);
    win.addEventListener('pointerdown', () => this.fill());
    win.addEventListener('keydown', (event) => this.key(event));
    win.addEventListener('resize', () => this.on && Preview.resize());
    win.addEventListener('pagehide', () => this.win === win && this.gone());
    this.win = win;
    // the monitor mustn't go to sleep during a show (Chrome lets go of this with the window)
    win.navigator.wakeLock?.request('screen').catch(() => {});
    this.changed();
  },

  /* where the window goes, as window.open wants it */
  async place() {
    let there = null;
    if (window.getScreenDetails && screen.isExtended) {
      const details = (this.screens ||= await window.getScreenDetails().catch(() => null)); // (null: not allowed)
      if (details) there = details.screens.find((one) => one !== details.currentScreen);
    }
    if (!there) return 'width=960,height=540';
    return `left=${there.availLeft},top=${there.availTop},width=${there.availWidth},height=${there.availHeight}`;
  },

  /* A key pressed in it: full screen first, then the app's (not those with Ctrl: they open Chrome's dialogs, which
     need a press in the app's own window). Esc is Chrome's: it leaves full screen. */
  key(event) {
    if (event.key === 'Escape') return;
    if (!this.win.document.fullscreenElement) return this.fill();
    if (event.ctrlKey || event.metaKey) return;
    if (!document.body.dispatchEvent(new KeyboardEvent('keydown', event))) event.preventDefault();
  },

  fill() {
    const doc = this.win.document;
    if (!doc.fullscreenElement) doc.documentElement.requestFullscreen().catch(() => {}); // (Alt alone isn't a press)
  },

  close() {
    if (!this.on) return;
    const { win } = this;
    this.gone();
    win.close();
  },

  gone() {
    this.win = this.canvas = this.ctx = null;
    this.changed();
  },

  /* it came or went: the preview's size, and what it draws while it's covered, depend on it */
  changed() {
    Preview.moveLoop();
    Preview.bide();
    Preview.resize();
    Preview.lastFrameNo = -1;
    Preview.dirty = true;
    Cameras.tend();
  },

  /* canvas pixels per output pixel that fill its window (0: closed) */
  scale(project) {
    if (!this.on) return 0;
    const { innerWidth, innerHeight, devicePixelRatio } = this.win;
    return Math.min(innerWidth / project.width, innerHeight / project.height) * devicePixelRatio;
  },

  /* the finished picture, just drawn on `from` */
  show(from) {
    if (!this.on) return;
    const { canvas, ctx } = this;
    if (canvas.width !== from.width || canvas.height !== from.height) {
      canvas.width = from.width;
      canvas.height = from.height;
    }
    ctx.drawImage(from, 0, 0);
  },
};
