/* scrollhints.js: no scroll bars; instead, where a pane can scroll further, a band of animated pixel noise
 * along that edge, the pane's full width (or height, for sideways scrolling).
 *
 * Defines: ScrollHints
 *
 * One canvas over the whole window (pointer-events: none) draws every band, so the panes' own markup stays as it
 * is. The panes that can scroll are SCROLLERS: every rule in videoarray.css that sets overflow to auto or scroll
 * (a page from file:// can't read its own style sheet's rules, so they're listed here; `npm test` checks the list
 * against the page). The elements are looked up and measured again every SCAN_MS, and on any scroll or resize
 * (measuring reads the layout, so not every frame; less often while nobody touches anything). A band is drawn only where the pane is on top at that edge
 * (elementFromPoint), so a popover over a pane hides its bands. The noise changes RATE times a second for a
 * few seconds after the last pointer move, key or scroll, then stands still; only the
 * bands are cleared and drawn again, and nothing is drawn while no pane has more to show or in full screen.
 */
'use strict';

const ScrollHints = {
  BAND: 12, // px deep
  PIXEL: 3, // px a noise block
  RATE: 12, // noise frames a second
  SCAN_MS: 500,
  SCROLLERS:
    '#sequencer, #left, #right, .panel, .shortcut-box, .loop-list, .loop-side, .br-tree, .br-scroll, .br-details, .live-cards, .launch-list, .place-box textarea, .place-list',
  STICKY: 'thead th, .seq-ruler', // what sticks to the top of a pane while it scrolls
  SIDE: '.seq-side', // a strip down the right of a pane (the Sequencer's zoom buttons): bands stop short of it
  canvas: null,
  panes: [],
  bands: [], // the bands drawn last: { pane, edge: 'top' | 'bottom' | 'left' | 'right' } (for the test)
  colour: '#3dff74',
  lastDraw: 0,
  ACTIVE_FOR: 3000, // ms the noise moves after the pointer, a key, a scroll or a new band; then it stands still
  IDLE_SCAN_MS: 2000, // between looks at the panes while nothing happens
  activeUntil: 0,
  asked: false, // an animation frame is asked for
  changed: true,
  /* measure and draw again on the next animation frame (setting it asks for one) */
  get dirty() {
    return this.changed;
  },
  set dirty(value) {
    this.changed = !!value;
    if (value) this.ask();
  },

  init() {
    this.canvas = el('canvas', { id: 'scroll-hints', 'aria-hidden': 'true' });
    document.body.append(this.canvas);
    this.scan();
    const rescan = () => {
      setTimeout(rescan, performance.now() < this.activeUntil ? this.SCAN_MS : this.IDLE_SCAN_MS);
      if (!document.hidden) this.scan();
    };
    rescan();
    const wake = () => {
      this.stir();
      this.dirty = true;
    };
    window.addEventListener('scroll', wake, true); // capture: scroll events don't bubble
    window.addEventListener('resize', wake);
    for (const name of ['pointermove', 'pointerdown', 'keydown'])
      window.addEventListener(name, () => this.stir(), { capture: true, passive: true });
    Bus.on('theme', () => this.readColour());
    this.readColour();
  },

  /* somebody is here: the noise moves for ACTIVE_FOR more */
  stir() {
    const asleep = performance.now() >= this.activeUntil;
    this.activeUntil = performance.now() + this.ACTIVE_FOR;
    if (asleep) this.dirty = true; // the panes may have changed since the last look
  },

  /* one animation frame, however many ask */
  ask() {
    if (this.asked || !this.canvas) return;
    this.asked = true;
    requestAnimationFrame((now) => {
      this.asked = false;
      this.frame(now);
      // the next noise frame: a timer, so nothing runs in between
      if (!this.bands.length || now >= this.activeUntil || this.timer) return;
      this.timer = setTimeout(() => {
        this.timer = null;
        this.ask();
      }, 1000 / this.RATE);
    });
  },

  readColour() {
    this.recolour = true;
    this.colour = getComputedStyle(document.body).getPropertyValue('--fg').trim() || this.colour;
    this.dirty = true;
  },

  scan() {
    this.panes = [...document.querySelectorAll(this.SCROLLERS)];
    this.dirty = true;
  },

  /* which edges of `pane` have more beyond them */
  edges(pane) {
    const style = getComputedStyle(pane);
    const out = [];
    if (/auto|scroll/.test(style.overflowY) && pane.scrollHeight > pane.clientHeight + 1) {
      if (pane.scrollTop > 1) out.push('top');
      if (pane.scrollTop + pane.clientHeight < pane.scrollHeight - 1) out.push('bottom');
    }
    if (/auto|scroll/.test(style.overflowX) && pane.scrollWidth > pane.clientWidth + 1) {
      if (pane.scrollLeft > 1) out.push('left');
      if (pane.scrollLeft + pane.clientWidth < pane.scrollWidth - 1) out.push('right');
    }
    return out;
  },

  /* the bands to draw now, each with the rectangle it covers */
  measure() {
    const bands = [];
    const deep = this.BAND;
    for (const pane of this.panes) {
      if (!pane.isConnected) continue;
      const rect = pane.getBoundingClientRect();
      if (rect.width < 8 || rect.height < 8) continue;
      const box = {
        left: Math.max(0, rect.left),
        top: Math.max(0, rect.top),
        right: Math.min(innerWidth, rect.left + pane.clientLeft + pane.clientWidth),
        bottom: Math.min(innerHeight, rect.top + pane.clientTop + pane.clientHeight),
      };
      // headers that stick to the top of this pane (a table's head, the Sequencer's ruler): the top band goes
      // under them
      for (const head of pane.querySelectorAll(this.STICKY)) {
        if (head.closest(this.SCROLLERS) !== pane) continue; // it sticks in a pane inside this one
        const r = head.getBoundingClientRect();
        if (r.height && r.top <= box.top + 2) box.top = Math.min(box.bottom, Math.max(box.top, r.bottom));
      }
      for (const side of pane.querySelectorAll(this.SIDE)) {
        const r = side.getBoundingClientRect();
        if (r.width && r.left > box.left) box.right = Math.min(box.right, r.left);
      }
      if (box.right - box.left < 8 || box.bottom - box.top < 8) continue;
      for (const edge of this.edges(pane)) {
        const r =
          edge === 'top'
            ? { x: box.left, y: box.top, w: box.right - box.left, h: deep }
            : edge === 'bottom'
              ? { x: box.left, y: box.bottom - deep, w: box.right - box.left, h: deep }
              : edge === 'left'
                ? { x: box.left, y: box.top, w: deep, h: box.bottom - box.top }
                : { x: box.right - deep, y: box.top, w: deep, h: box.bottom - box.top };
        // only where the pane is what shows there (not under a popover or another pane)
        const probe = document.elementFromPoint(r.x + r.w / 2, r.y + r.h / 2);
        if (!probe || !pane.contains(probe)) continue;
        bands.push({ pane, edge, ...r });
      }
    }
    return bands;
  },

  frame(now) {
    const canvas = this.canvas;
    const drawn = this.bands;
    if (this.dirty) {
      // full screen shows the preview alone: no panes to hint at; between two views they're on the move
      this.bands = document.fullscreenElement || ViewMotion.moving ? [] : this.measure();
      this.dirty = false;
      if (!this.bands.length && !drawn.length) return; // nothing then, nothing now
      const place = (list) => list.map((b) => `${b.edge},${b.x},${b.y},${b.w},${b.h}`).join('|');
      if (place(this.bands) !== place(drawn)) this.activeUntil = Math.max(this.activeUntil, now + 1000);
      else if (now >= this.activeUntil && !this.recolour) return; // as they were, and nobody is moving them
      this.recolour = false;
    } else if (!drawn.length) return;
    this.lastDraw = now;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(innerWidth * ratio);
    const height = Math.round(innerHeight * ratio);
    const ctx = canvas.getContext('2d');
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    } else {
      // only where bands were: the rest of the window's canvas stays untouched
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      for (const band of drawn) ctx.clearRect(band.x - 1, band.y - 1, band.w + 2, band.h + 2);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.colour;
    const px = this.PIXEL;
    for (const band of this.bands) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(band.x, band.y, band.w, band.h);
      ctx.clip();
      const across = band.edge === 'top' || band.edge === 'bottom';
      const long = across ? band.w : band.h;
      for (let depth = 0; depth < this.BAND; depth += px) {
        // dense at the edge, thinning out inward
        const near = 1 - depth / this.BAND;
        for (let along = 0; along < long; along += px) {
          const roll = Math.random(); // the look of the interface only, never the picture
          if (roll > near * 0.85) continue;
          ctx.globalAlpha = 0.25 + 0.6 * near * Math.random();
          const offset = band.edge === 'top' || band.edge === 'left' ? depth : this.BAND - px - depth;
          if (across) ctx.fillRect(band.x + along, band.y + offset, px, px);
          else ctx.fillRect(band.x + offset, band.y + along, px, px);
        }
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  },
};
