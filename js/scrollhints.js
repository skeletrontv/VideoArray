/* scrollhints.js: no scroll bars; instead, where a pane can scroll further, a band of animated pixel noise
 * along that edge, the pane's full width (or height, for sideways scrolling).
 *
 * Defines: ScrollHints
 *
 * The panes that can scroll are SCROLLERS: every rule in videoarray.css that sets overflow to auto or scroll
 * (a page from file:// can't read its own style sheet's rules, so they're listed here; `npm test` checks the list
 * against the page). Each band is a small div over the page (#scroll-hints, pointer-events: none), so the panes'
 * own markup stays as it is. It stands just over the pop-up its pane is in, or under all pop-ups (`level`), so the
 * page's own stacking says what covers it. What sticks to the top of a pane (STICKY) isn't covered: the band goes
 * under it.
 *
 * Where the bands go is measured every SCAN_MS (less often while nobody touches anything) and in the next animation
 * frame after a scroll, a click, a key or a resize. What the noise shows is another matter: it changes at the ticks
 * of a clock of its own, RATE a second whatever else happens, and only then, so scrolling can't hurry it. A tick
 * moves the bands' ready-made picture (`sheet`) along, nothing more; there are none while no pane has more to show,
 * in full screen or while the window is hidden.
 */
'use strict';

const ScrollHints = {
  BAND: 12, // px deep
  PIXEL: 3, // px a noise block
  RATE: 12, // noise pictures a second
  SCAN_MS: 500,
  IDLE_SCAN_MS: 2000, // between looks at the panes while nothing happens
  ACTIVE_FOR: 3000, // ms after the pointer, a key or a scroll that count as somebody being here
  SCROLLERS:
    '#sequencer, #left, #right, .panel, .shortcut-box, .loop-list, .loop-side, .br-tree, .br-scroll, .br-details, .live-cards, .live-list, .launch-list, .place-box textarea, .place-list',
  STICKY: 'thead th, .seq-ruler, #side-tabs, .group-head, .sound-pop h2', // what sticks to the top of a pane
  SIDE: '.seq-side', // a strip down the right of a pane (the Sequencer's zoom buttons): bands stop short of it
  LEVEL: 7, // the bands' z-index over the page itself (the pop-ups are at 10 and up)
  LONG: 400, // blocks in a strip of noise
  STRIPS: 6, // strips in a sheet
  layer: null,
  panes: [],
  bands: [], // the bands on screen: { pane, edge: 'top' | 'bottom' | 'left' | 'right', x, y, w, h, z, seed }
  nodes: [], // their divs, in the same order (and spare ones, hidden)
  place: '', // where the bands were put last, as text
  tick: -1, // the noise on screen
  timer: null,
  activeUntil: 0,
  asked: false, // an animation frame is asked for
  changed: true,
  /* measure again on the next animation frame (setting it asks for one) */
  get dirty() {
    return this.changed;
  },
  set dirty(value) {
    this.changed = !!value;
    if (value) this.ask();
  },

  init() {
    this.layer = el('div', { id: 'scroll-hints', 'aria-hidden': 'true' });
    document.body.append(this.layer);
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
    // (a click or a key can fold a section, open a pop-up…)
    for (const name of ['click', 'keyup']) window.addEventListener(name, wake, true);
    for (const name of ['pointermove', 'pointerdown', 'keydown'])
      window.addEventListener(name, () => this.stir(), { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => this.run());
    Bus.on('theme', () => this.readColour());
    this.readColour();
  },

  /* somebody is here: look at the panes more often for ACTIVE_FOR */
  stir() {
    const asleep = performance.now() >= this.activeUntil;
    this.activeUntil = performance.now() + this.ACTIVE_FOR;
    if (asleep) this.dirty = true; // the panes may have changed since the last look
  },

  /* one animation frame, however many ask */
  ask() {
    if (this.asked || !this.layer) return;
    this.asked = true;
    requestAnimationFrame(() => {
      this.asked = false;
      if (this.dirty) this.put();
    });
  },

  scan() {
    this.panes = [...document.querySelectorAll(this.SCROLLERS)];
    this.dirty = true;
  },

  /* ── the noise ── */

  readColour() {
    const style = getComputedStyle(document.body);
    const read = (name, or) => style.getPropertyValue(name).trim() || or;
    const [fg, ink] = [read('--fg', '#3dff74'), read('--ink', '#000')];
    for (const edge of ['top', 'bottom', 'left', 'right'])
      this.layer.style.setProperty(`--noise-${edge}`, `url(${this.sheet(edge, fg, ink)})`);
  },

  /* STRIPS strips of noise for one edge, a pixel a block: dense at the edge, thinning out inward, over a shade of
     the background, so it shows on a light bar or button too */
  sheet(edge, fg, ink) {
    const deep = this.BAND / this.PIXEL;
    const across = edge === 'top' || edge === 'bottom';
    const far = edge === 'bottom' || edge === 'right';
    const [long, wide] = [this.LONG, deep * this.STRIPS];
    const canvas = el('canvas', across ? { width: long, height: wide } : { width: wide, height: long });
    const ctx = canvas.getContext('2d');
    for (let row = 0; row < wide; row++) {
      const depth = far ? deep - 1 - (row % deep) : row % deep;
      const near = 1 - depth / deep;
      for (let along = 0; along < long; along++) {
        const [x, y] = across ? [along, row] : [row, along];
        ctx.globalAlpha = 0.8 * near;
        ctx.fillStyle = ink;
        ctx.fillRect(x, y, 1, 1);
        // the look of the interface only, never the picture
        if (Math.random() > near * 0.85) continue;
        ctx.globalAlpha = 0.25 + 0.6 * near * Math.random();
        ctx.fillStyle = fg;
        ctx.fillRect(x, y, 1, 1);
      }
    }
    return canvas.toDataURL();
  },

  now() {
    return Math.floor((performance.now() * this.RATE) / 1000);
  },

  /* the clock: shows the noise of the tick we're in and asks for the next, while there's a band to see */
  run() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.bands.length || document.hidden) return;
    if (this.now() !== this.tick) {
      this.tick = this.now();
      this.bands.forEach((band, i) => this.shift(band, i));
    }
    this.timer = setTimeout(() => this.run(), ((this.tick + 1) * 1000) / this.RATE - performance.now() + 1);
  },

  /* a band's noise at this tick: a place on the sheet */
  shift({ edge, seed }, i) {
    const pick = (n, salt) => Math.floor(seededRandom(this.tick * 997 + seed * 7 + salt)() * n);
    const along = -pick(this.LONG, 1) * this.PIXEL;
    const strip = -((this.tick + pick(2, 2)) % this.STRIPS) * this.BAND;
    const across = edge === 'top' || edge === 'bottom';
    this.nodes[i].style.backgroundPosition = across ? `${along}px ${strip}px` : `${strip}px ${along}px`;
  },

  /* ── where the bands go ── */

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

  /* the part of `pane` its contents scroll in: inside its border, under what sticks to its top */
  box(pane) {
    const rect = pane.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return null;
    const left = rect.left + pane.clientLeft;
    const top = rect.top + pane.clientTop;
    const box = { left, top, right: left + pane.clientWidth, bottom: top + pane.clientHeight };
    // (in the page's order: a group's head being pushed out has the next one right under it)
    for (const head of pane.querySelectorAll(this.STICKY)) {
      if (head.closest(this.SCROLLERS) !== pane) continue; // it sticks in a pane inside this one
      const r = head.getBoundingClientRect();
      if (r.height && r.top <= box.top + 2) box.top = Math.min(box.bottom, Math.max(box.top, r.bottom));
    }
    for (const side of pane.querySelectorAll(this.SIDE)) {
      const r = side.getBoundingClientRect();
      if (r.width && r.left > box.left) box.right = Math.min(box.right, r.left);
    }
    return box;
  },

  /* the bands' z-index: over the pop-up `pane` is in, under every other one */
  level(pane) {
    let level = this.LEVEL;
    for (let node = pane; node && node !== document.body; node = node.parentElement) {
      const z = parseInt(getComputedStyle(node).zIndex, 10);
      if (z >= level) level = z + 1;
    }
    return level;
  },

  /* the bands to show now, each with the rectangle it covers */
  measure() {
    const bands = [];
    const deep = this.BAND;
    for (const [at, pane] of this.panes.entries()) {
      if (!pane.isConnected || pane.closest('[inert]')) continue; // (under the launch window)
      const edges = this.edges(pane);
      if (!edges.length || getComputedStyle(pane).pointerEvents === 'none') continue; // (dimmed by a render)
      const own = this.box(pane);
      if (!own) continue;
      // as much of it as the window, and the panes it scrolls in, show
      const seen = { ...own };
      const cut = ({ left, top, right, bottom }) => {
        seen.left = Math.max(seen.left, left);
        seen.top = Math.max(seen.top, top);
        seen.right = Math.min(seen.right, right);
        seen.bottom = Math.min(seen.bottom, bottom);
      };
      cut({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });
      for (let outer = pane; (outer = outer.parentElement && outer.parentElement.closest(this.SCROLLERS)); )
        cut(this.box(outer) || seen);
      const w = seen.right - seen.left;
      const h = seen.bottom - seen.top;
      if (w < 8 || h < 8) continue;
      const z = this.level(pane);
      for (const edge of edges) {
        if (Math.abs(seen[edge] - own[edge]) > 2) continue; // that edge itself is out of sight
        const x = edge === 'right' ? seen.right - deep : seen.left;
        const y = edge === 'bottom' ? seen.bottom - deep : seen.top;
        const across = edge === 'top' || edge === 'bottom';
        const seed = at * 2 + (edge === 'top' || edge === 'left'); // its own noise, whatever other bands there are
        bands.push({ pane, edge, x, y, w: across ? w : deep, h: across ? deep : h, z, seed });
      }
    }
    return bands;
  },

  /* measures, and moves the bands where they belong; their noise stays what it is until the next tick */
  put() {
    this.dirty = false;
    // full screen shows the preview alone: no panes to hint at; between two views they're on the move
    this.bands = document.fullscreenElement || ViewMotion.moving ? [] : this.measure();
    const place = this.bands.map((b) => [b.edge, b.x, b.y, b.w, b.h, b.z, b.seed].join()).join('|');
    if (place === this.place) return;
    this.place = place;
    this.bands.forEach((band, i) => {
      if (!this.nodes[i]) this.layer.append((this.nodes[i] = el('div')));
      const node = this.nodes[i];
      node.hidden = false;
      node.className = band.edge;
      Object.assign(node.style, {
        left: `${band.x}px`,
        top: `${band.y}px`,
        width: `${band.w}px`,
        height: `${band.h}px`,
        zIndex: band.z,
      });
      this.shift(band, i);
    });
    for (const node of this.nodes.slice(this.bands.length)) node.hidden = true;
    if (!this.timer || !this.bands.length) this.run();
  },
};
