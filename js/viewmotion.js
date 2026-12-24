/* viewmotion.js: the quick transition between two views (panels/views.js). On trial: five to choose from.
 *
 * Defines: ViewMotion
 *
 * The view changes at once (UI.setView lays everything out, and every click and key counts from then on); what moves is
 * only how it's shown: compositor animations (transform and opacity) from where things were to where they now are. No
 * layout, no canvas resize and no script per frame, so playback goes on beside it. Switching again on the way starts
 * from wherever things have got to.
 *
 * - The edge panels: the sections that are new, or have moved, come in one of the STYLES. What stays put stays still.
 * - The bottom: the Sequencer's lanes and the Live view's gallery or strip grow up from the bottom edge, and sink back into it,
 *   and the transport rides on them. The picture shrinks or grows from its old place to its new one. It has no other
 *   effect, whatever the style. What sinks is no longer part of the view: it's kept on screen (`.leaving`), out of
 *   reach of the pointer, until it's gone.
 *
 * `switch(change)` runs `change` (the new view's layout) between measuring before and after. The style is this
 * browser's (Chrome.state.motion); `slow` stretches everything ×SLOW, to look at it. Nothing moves at start-up, in full
 * screen, in a hidden window, or where the system asks for less motion.
 */
'use strict';

const ViewMotion = {
  /* key: [name, ms for the panels, ms for the bottom bar and the picture] */
  STYLES: {
    slide: ['Slide', 150, 150], //       in from the window's edges
    scan: ['Scan', 180, 180], //         a lit line runs down and leaves the new panel behind it
    cascade: ['Cascade', 190, 170], //   section after section drops into place
    static: ['Static', 140, 140], //     out of noise, in four steps
    shutters: ['Shutters', 130, 130], // slats that close up
  },
  EASE: 'cubic-bezier(0.2, 0.75, 0.25, 1)', // off at once, then settling
  SLOW: 8,
  SLAT: 40, //    px: a slat of Shutters
  LEAD: 0.45, //  Shutters, Cascade: the share of the time between the first piece's start and the last's
  GRAINS: [1, 0.55, 0.28, 0.1], // Static: how much of the panel the noise covers, step by step
  slow: false,
  running: [], //  the animations under way
  extras: [], //   nodes made for them
  moving: false,

  /* the style in use, or 'off' */
  get style() {
    const { motion } = Chrome.state;
    return motion === 'off' || this.STYLES[motion] ? motion : 'slide';
  },

  /* Change the view with `change()`, and show the way from one to the other. */
  switch(change) {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.style === 'off' || still || document.hidden || document.fullscreenElement) {
      this.stop();
      change();
      return;
    }
    const before = this.look();
    if (before.ruler) before.rulerShot = this.copy($('#ruler-canvas'));
    this.stop();
    change();
    // the preview fits its new place now rather than after this frame's layout; it's the same work, once
    Preview.resize();
    if (UI.liveShown()) UI.fitLive();
    const after = this.look();
    const [, panels, bottom] = this.STYLES[this.style];
    this.moving = true;
    document.body.classList.add('view-moving');
    this.bottom(before, after, bottom);
    for (const side of ['left', 'right']) this.panel(side, before[side], after[side], panels);
    const run = this.running;
    Promise.all(run.map((animation) => animation.finished)).then(
      () => run === this.running && this.stop(),
      () => {} // (stopped on the way)
    );
  },

  /* Everything where it belongs, at once. */
  stop() {
    const { running, extras } = this;
    this.running = [];
    this.extras = [];
    for (const animation of running) animation.cancel();
    for (const node of extras) node.remove();
    for (const id of ['#sequencer', '#live-view', '#live-strip']) {
      $(id).classList.remove('leaving');
      $(id).style.cssText = '';
    }
    document.body.classList.remove('view-moving');
    if (this.moving) ScrollHints.dirty = true; // (it waits for things to stand still)
    this.moving = false;
  },

  /* One animation; `from` and `to` as in Element.animate. */
  play(node, from, to, duration, { delay = 0, easing = this.EASE } = {}) {
    const rate = this.slow ? this.SLOW : 1;
    const options = { duration: duration * rate, delay: delay * rate, easing, fill: 'both' };
    this.running.push(node.animate([from, to], options));
  },

  /* a node of the transition's own, over the page at `rect` */
  extra(className, rect, parent = document.body) {
    const node = el(`div.${className}`, { 'aria-hidden': 'true' });
    this.put(node, rect);
    parent.append(node);
    this.extras.push(node);
    return node;
  },

  put(node, { left, top, width, height }) {
    Object.assign(node.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
    });
  },

  /* ── where things are (as seen: on the way, where they have got to) ── */

  look() {
    const seen = (node) => {
      const rect = node.getBoundingClientRect();
      return rect.width && rect.height ? rect : null;
    };
    const sources = document.body.dataset.view === 'sources';
    const live = sources && !document.body.classList.contains('live-composition');
    const ruler = $('#ruler');
    return {
      transport: seen($('#transport')),
      ruler: ruler.parentNode === $('#transport') ? seen(ruler) : null,
      lanes: seen($('#sequencer')),
      gallery: sources ? seen($('.live-bar')) : null, // (the tall one: its top edge)
      view: sources ? seen($('#live-view')) : null,
      strip: sources ? seen($('#live-strip')) : null, // (the slim one)
      picture: seen(live ? $('#live-canvas') : $('#preview-stack')),
      left: this.pieces($('#left')),
      right: this.pieces($('#right')),
    };
  },

  /* (the ruler is drawn afresh for its new place) */
  copy(canvas) {
    const shot = el('canvas', { width: canvas.width, height: canvas.height });
    if (canvas.width && canvas.height) shot.getContext('2d').drawImage(canvas, 0, 0);
    return shot;
  },

  /* what a panel shows: { rect, pieces: section or group → its top } */
  pieces(panel) {
    const pieces = new Map();
    for (const node of panel.children) if (!node.hidden) pieces.set(node, node.offsetTop);
    return { rect: panel.getBoundingClientRect(), pieces };
  },

  /* ── the bottom edge, and the picture over it ── */

  bottom(before, after, ms) {
    const floor = innerHeight;
    const rise = (node, by) =>
      by && this.play(node, { transform: `translateY(${by}px)` }, { transform: 'none' }, ms);
    const sink = (node, by) =>
      this.play(node, { transform: 'none' }, { transform: `translateY(${by}px)` }, ms);
    const { lanes, gallery, transport } = after;

    // what the panels and the bars leave bare on the way
    const top = after.left.rect.top;
    if (!!lanes !== !!before.lanes)
      this.extra('view-floor', { left: 0, top, width: innerWidth, height: floor - top });

    if (lanes) rise($('#sequencer'), (before.lanes ? before.lanes.top : floor) - lanes.top);
    else if (before.lanes) {
      this.leave($('#sequencer'), before.lanes);
      sink($('#sequencer'), floor - before.lanes.top);
    }

    // the transport's own ruler goes on under it till the lanes, or the window's edge, have covered it
    if (transport) {
      const from = before.transport ? before.transport.top : transport.top + (lanes ? floor - lanes.top : 0);
      const by = from - transport.top;
      rise($('#transport'), by);
      if (before.ruler && !after.ruler && !after.strip && by) this.rulerBelow(before, transport, by, ms);
      this.strip(before, after, ms);
    }

    if (gallery) {
      const from = before.gallery ? before.gallery.top : after.view.bottom;
      for (const node of [$('.live-bar'), $('.live-gallery')]) rise(node, from - gallery.top);
    } else if (before.gallery && transport) {
      this.leave($('#live-view'), before.view);
      for (const node of [$('.live-bar'), $('.live-gallery')]) sink(node, floor - before.gallery.top);
    }

    if (before.picture && after.picture) {
      const [a, b] = [before.picture, after.picture];
      const node = UI.liveShown() ? $('#live-canvas') : $('#preview-stack');
      const by = [a.left - b.left, a.top - b.top, a.width / b.width, a.height / b.height];
      const same = Math.abs(by[0]) < 1 && Math.abs(by[1]) < 1 && Math.abs(by[2] - 1) < 0.002;
      if (!same) {
        const transform = `translate(${by[0]}px, ${by[1]}px) scale(${by[2]}, ${by[3]})`;
        this.play(node, { transform }, { transform: 'none' }, ms);
      }
    }
  },

  /* the slim Live bar takes the ruler's place under the transport's buttons: up over it, and down off it again */
  strip(before, after, ms) {
    const node = $('#live-strip');
    const { transport } = after;
    if (after.strip && !before.strip) {
      const { left, top, width, height } = after.strip;
      if (before.rulerShot) {
        const place = { left: left - transport.left, top: top - transport.top - 1, width, height };
        const old = this.extra('view-old-ruler', place, $('#transport'));
        this.put(before.rulerShot, { left: 0, top: 0, width, height });
        old.append(before.rulerShot);
      }
      this.play(node, { transform: `translateY(${height + 12}px)` }, { transform: 'none' }, ms);
    } else if (before.strip && !after.strip) {
      const { left, top, width, height } = before.strip;
      const old = before.transport;
      this.leave(node, { left: left - old.left, top: top - old.top - 1, width, height });
      const to = `translateY(${after.lanes ? 0 : height + 12}px)`; // (the lanes come up over it)
      this.play(node, { transform: 'none' }, { transform: to }, ms);
    }
  },

  /* A bar that isn't in the view any more, held where it was (`.leaving`) while it sinks. */
  leave(node, rect) {
    node.classList.add('leaving');
    this.put(node, rect);
  },

  /* the ruler as it was, under the transport's buttons */
  rulerBelow({ ruler, transport: old, rulerShot }, transport, by, ms) {
    const rect = {
      left: old.left,
      width: old.width,
      top: transport.bottom - 1,
      height: old.bottom - ruler.top + 1,
    };
    const node = this.extra('view-ruler', rect);
    if (rulerShot) {
      this.put(rulerShot, { left: ruler.left - old.left, top: 0, width: ruler.width, height: ruler.height });
      node.append(rulerShot);
    }
    this.play(node, { transform: `translateY(${by}px)` }, { transform: 'none' }, ms);
  },

  /* ── the edge panels ── */

  panel(side, before, after, ms) {
    const { rect } = after;
    const fresh = [...after.pieces]
      .filter(([node, top]) => before.pieces.get(node) !== top)
      .map(([node]) => node);
    if (!fresh.length) return;
    // a group's sections come one by one; only what's in view moves
    const nodes = fresh
      .flatMap((node) =>
        node.matches('.group') ? [...node.querySelectorAll('.group-head, section')] : [node]
      )
      .map((node) => [node, node.getBoundingClientRect()])
      .filter(([, box]) => box.height && box.bottom > rect.top && box.top < rect.bottom);
    if (!nodes.length) return;
    const top = Math.max(rect.top, nodes[0][1].top);
    const edge = side === 'left' ? 1 : 0; // (the panel's own border stays)
    const area = { left: rect.left + 1 - edge, top, width: rect.width - 1, height: rect.bottom - top };
    this[this.style]({ side, area, nodes: nodes.map(([node]) => node) }, ms);
  },

  slide({ side, area, nodes }, ms) {
    const by = (side === 'left' ? -1 : 1) * area.width;
    for (const node of nodes)
      this.play(node, { transform: `translateX(${by}px)` }, { transform: 'none' }, ms);
  },

  cascade({ nodes }, ms) {
    const gap = nodes.length > 1 ? Math.min(30, (ms * this.LEAD) / (nodes.length - 1)) : 0;
    nodes.forEach((node, i) =>
      this.play(
        node,
        { transform: 'translateY(-14px)', opacity: 0 },
        { transform: 'none', opacity: 1 },
        ms - gap * (nodes.length - 1),
        { delay: gap * i }
      )
    );
  },

  scan({ area }, ms) {
    const frame = this.extra('view-cover', area);
    const curtain = this.extra('view-curtain', { ...area, left: 0, top: 0 }, frame);
    const to = `translateY(${area.height}px)`;
    this.play(curtain, { transform: 'none' }, { transform: to }, ms, {
      easing: 'cubic-bezier(0.3, 0.2, 0.6, 1)',
    });
  },

  shutters({ area }, ms) {
    const frame = this.extra('view-cover', area);
    const count = Math.ceil(area.height / this.SLAT);
    for (let i = 0; i < count; i++) {
      const slat = { left: 0, top: i * this.SLAT, width: area.width, height: this.SLAT + 0.5 };
      const delay = (ms * this.LEAD * i) / Math.max(1, count - 1);
      const [open, shut] = [{ transform: 'scaleY(1)' }, { transform: 'scaleY(0)' }];
      this.play(this.extra('view-slat', slat, frame), open, shut, ms * (1 - this.LEAD), {
        delay,
        easing: 'ease-in',
      });
    }
  },

  static({ area }, ms) {
    const frame = this.extra('view-cover', area);
    const step = ms / this.GRAINS.length;
    this.noise().forEach((image, i) => {
      const node = this.extra('view-noise', { ...area, left: 0, top: 0 }, frame);
      node.style.backgroundImage = image;
      node.style.backgroundPosition = `${-3 * (newSeed() % 100)}px ${-3 * (newSeed() % 100)}px`;
      // on for its step, then off
      this.play(node, { opacity: 1 }, { opacity: 0 }, step * (i + 1), { easing: 'steps(1, end)' });
    });
  },

  /* Static's four tiles of noise, the panel's own dim colours, made once a theme → CSS images */
  noise() {
    const { theme } = document.documentElement.dataset;
    if (this.noiseTheme === theme) return this.tiles;
    this.noiseTheme = theme;
    const probe = el('i');
    document.body.append(probe);
    const colours = ['--panel', '--panel', '--panel', '--raised', '--raised', '--line', '--line-strong'].map(
      (name) => {
        probe.style.color = `var(${name})`;
        return getComputedStyle(probe).color;
      }
    );
    probe.remove();
    this.tiles = this.GRAINS.map((share) => {
      const canvas = el('canvas', { width: 100, height: 100 });
      const ctx = canvas.getContext('2d');
      for (let y = 0; y < 100; y++)
        for (let x = 0; x < 100; x++) {
          if (Math.random() >= share) continue; // (the look of the interface only, never the picture)
          ctx.fillStyle = colours[Math.floor(Math.random() * colours.length)];
          ctx.fillRect(x, y, 1, 1);
        }
      return `url(${canvas.toDataURL()})`;
    });
    return this.tiles;
  },

  /* The trial's choice, at the right end of the tabs. */
  build() {
    const options = [...Object.entries(this.STYLES).map(([key, [name, ms]]) => [key, `${name} · ${ms} ms`])];
    const select = UI.select([...options, ['off', 'Off']], (value) => {
      Chrome.state.motion = value;
      Chrome.save();
      select.blur(); // (the number keys go on switching views)
    });
    select.id = 'view-motion';
    select.title = 'The transition between views (on trial)';
    select.value = this.style;
    const slow = UI.button('Slow', () => {
      this.slow = !this.slow;
      slow.classList.toggle('on', this.slow);
    });
    slow.title = `Slow the transition down ×${this.SLOW}, to look at it`;
    $('#views').append(el('div', { id: 'view-trial' }, el('span', {}, 'Transition'), select, slow));
  },
};
