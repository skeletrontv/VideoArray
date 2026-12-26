/* masks.js: the Sequencer's mask bars: black over the layers below, opening onto them screen by screen.
 *
 * Defines: MASK_ORDERS, MASK_WAYS, MASK_STEPS, MASK_LOOKS, Masks
 *
 * A mask is a bar of the sequence (kind 'mask', never on the base layer) with settings of its own (bar.mask, Masks.defaults).
 * The layers above it aren't covered by it. Two modes:
 *   reveal  from all black to all open over the bar (`closes`: the other way), one step after another: in an order
 *           (MASK_ORDERS) that runs a way (MASK_WAYS). A step comes on its share of the bar, or on a hit
 *           (MASK_STEPS). However few hits there are, the last quarter of the bar opens what's left, so its end is always
 *           whole. With nothing to hear at all it goes evenly. The gradient is one ramp over the whole wall.
 *   flash   `cells` screens open at a time, others with every change: every `every` seconds or `each` hits. Changes stay
 *           SAFE a second or fewer while `safe` is on (the photosensitivity limit). The bar's last moment opens all.
 * How one screen opens or closes is a MASK_LOOKS name over `over` seconds: a fade, a cut, or a transition painter
 * (transitions.js) between black and the picture.
 *
 * Which screen is where comes from the wall (places): rows, columns and the middle are the wall's, so the cross goes up by its
 * rows; without a wall, the grid's. Cells no screen shows go with the last step.
 *
 * Everything is a function of the time, the sequence's seed, the bar's `salt`, the pass and the sound's hits, never of the
 * frame before, so a render matches the preview. Compositor.finishOver draws it: over the cells, the Look, the borders and
 * the scene changes, under the countdown, so midnight is never covered. The countdown's own midnight scene plays without the
 * sequence, so without its masks.
 */
'use strict';

const MASK_ORDERS = { one: 'One by one', rows: 'Row by row', random: 'Random', ramp: 'Gradient' };
const MASK_WAYS = {
  up: ['Bottom to top', [0, -1]],
  down: ['Top to bottom', [0, 1]],
  right: ['Left to right', [1, 0]],
  left: ['Right to left', [-1, 0]],
  falling: ['Diagonal, down', [1, 1]],
  rising: ['Diagonal, up', [1, -1]],
  out: ['From the centre', null],
};
/* what a step waits for ('even': its share of the bar, or in flashes a number of seconds) */
const MASK_STEPS = { even: 'Evenly', beat: 'Beats', bass: 'Bass hits', mid: 'Mid hits', high: 'High hits' };
const MASK_LOOKS = {
  blend: ['Fade', 'Plain'],
  cut: ['Cut', 'Plain'],
  mix: ['Mix', 'Plain'],
  ...TRANSITIONS,
};

const Masks = {
  SAFE: 3, //      changes a second at most in flashes
  LATE: 0.75, //   from this share of the bar on, steps that no hit came for go by themselves
  BACK: 24, //     changes gone back at most to see how far a screen has got
  ERA: 64, //      flashes are picked forward from every 64th
  /* looks that only take the picture before apart till the cut: from black that would be a wait, so just their second half */
  HALF: new Set(['squash', 'lines', 'shutter', 'skip', 'dropout', 'punch', 'tear', 'hold']),
  MIX: ['glitch', 'storm', 'pixelate', 'waves', 'channel', 'noise', 'dither', 'vhs'],

  defaults() {
    return {
      mode: 'reveal', // 'reveal' | 'flash'
      closes: false, //  reveal: from open to black instead
      order: 'one', //   a MASK_ORDERS name
      way: 'up', //      a MASK_WAYS name
      by: 1, //          screens a step (one by one, random)
      soft: 0.35, //     0–1: how wide the gradient is
      steps: 8, //       gradient: how many hits it takes
      on: 'even', //     a MASK_STEPS name
      each: 1, //        …every so many hits
      cells: 3, //       flash: screens open at a time
      every: 1, //       …seconds from change to change
      safe: true, //     …SAFE changes a second at most
      look: 'blend', //  a MASK_LOOKS name
      over: 0.4, //      seconds a screen takes to open
      salt: 0, //        the bar's own roll
    };
  },
  normalise(saved) {
    const fallback = this.defaults();
    const out = { ...fallback, ...(saved && typeof saved === 'object' ? saved : {}) };
    const number = (key, low, high, whole = true) => {
      const value = Number.isFinite(out[key]) ? clamp(out[key], low, high) : fallback[key];
      out[key] = whole ? Math.round(value) : value;
    };
    if (out.mode !== 'flash') out.mode = 'reveal';
    if (!Object.hasOwn(MASK_ORDERS, out.order)) out.order = fallback.order;
    if (!Object.hasOwn(MASK_WAYS, out.way)) out.way = fallback.way;
    if (!Object.hasOwn(MASK_STEPS, out.on)) out.on = fallback.on;
    if (!Object.hasOwn(MASK_LOOKS, out.look)) out.look = fallback.look;
    out.closes = !!out.closes;
    out.safe = out.safe !== false;
    number('by', 1, 64);
    number('soft', 0, 1, false);
    number('steps', 1, 64);
    number('each', 1, 64);
    number('cells', 1, 64);
    number('every', 0.05, 600, false);
    number('over', 0, 10, false);
    if (!Number.isFinite(out.salt)) out.salt = 0;
    return out;
  },

  /* ── where the screens are ── */

  placed: new WeakMap(), // layout → { project, places }

  /* The cells with a picture, as they hang → [{ cell, x, y (the middle, in wall heights), col, row, out (steps from the
     middle), turn, w, h (the picture's size there, before it's turned) }]; `off`: the cells no screen of the wall shows. */
  places(project, layout) {
    const kept = this.placed.get(layout);
    if (kept && kept.project === project) return kept;
    const { wall } = project;
    const all = layout.rects.flatMap((rect, cell) => (rect ? [cell] : []));
    let list = [];
    for (const { cell, x, y, w, h, rotate } of Wall.fed(wall, project.cells.length)) {
      if (!layout.rects[cell] || list.some((place) => place.cell === cell)) continue;
      const turned = rotate === 90 || rotate === 270;
      const [bw, bh] = [w * wall.aspect, h];
      list.push({
        cell,
        x: (x + w / 2) * wall.aspect,
        y: y + h / 2,
        w: turned ? bh : bw,
        h: turned ? bw : bh,
        bw,
        bh,
        turn: ((rotate || 0) * Math.PI) / 180,
      });
    }
    if (!list.length)
      list = all.map((cell) => {
        const { x, y, w, h } = layout.rects[cell];
        const by = 1 / project.height;
        const [bw, bh] = [w * by, h * by];
        return { cell, x: (x + w / 2) * by, y: (y + h / 2) * by, w: bw, h: bh, bw, bh, turn: 0 };
      });

    // columns and rows: a new one where the next middle is over half a screen further on
    const band = (at, size, name) => {
      let n = -1;
      let last = -Infinity;
      for (const place of [...list].sort((a, b) => a[at] - b[at])) {
        if (place[at] - last > place[size] / 2) {
          n++;
          last = place[at];
        }
        place[name] = n;
      }
    };
    band('x', 'bw', 'col');
    band('y', 'bh', 'row');
    // the middle is where most neighbours meet: the crossing of a cross, the middle of a grid or a row
    const beside = (a, b) => Math.abs(a.col - b.col) + Math.abs(a.row - b.row) === 1;
    const count = list.map((a) => list.filter((b) => beside(a, b)).length);
    const most = Math.max(0, ...count);
    const hub = list.filter((_, i) => count[i] === most);
    const mean = (key) => hub.reduce((sum, place) => sum + place[key], 0) / (hub.length || 1);
    const [col, row] = [mean('col'), mean('row')];
    for (const place of list)
      place.out = Math.round(Math.hypot(place.col - col, place.row - row) * 100) / 100;

    const on = new Set(list.map((place) => place.cell));
    const made = {
      project,
      list,
      off: all.filter((cell) => !on.has(cell)),
      middle: [mean('x'), mean('y')],
      ramps: {},
    };
    this.placed.set(layout, made);
    return made;
  },

  /* ── what opens when ── */

  hash(project, m, i, k, salt) {
    return Countdown.hash((project.timeline.seed ^ Math.imul(m.salt + 1, 0x9e3779b1)) >>> 0, i, k, salt);
  },

  /* a reveal's steps → [[cells], …] */
  steps(project, places, m, pass) {
    const { list, off } = places;
    const chunks = (cells) => {
      const out = [];
      for (let i = 0; i < cells.length; i += m.by) out.push(cells.slice(i, i + m.by));
      return out;
    };
    let steps;
    if (m.order === 'random')
      steps = chunks(
        Borders.shuffled(
          list.map((place) => place.cell),
          (i) => this.hash(project, m, list[i].cell, pass, 91)
        )
      );
    else {
      const [, toward] = MASK_WAYS[m.way];
      const rank = (place) => (toward ? place.col * toward[0] + place.row * toward[1] : place.out);
      const inOrder = [...list].sort((a, b) => rank(a) - rank(b) || a.row - b.row || a.col - b.col);
      if (m.order === 'rows') {
        steps = [];
        inOrder.forEach((place, i) => {
          if (!i || rank(place) !== rank(inOrder[i - 1])) steps.push([]);
          steps.at(-1).push(place.cell);
        });
      } else steps = chunks(inOrder.map((place) => place.cell));
    }
    if (!steps.length) steps.push([]);
    steps.at(-1).push(...off);
    return steps;
  },

  /* When each of `count` steps of a reveal comes, in seconds from its start: those up to `t`, and perhaps later ones. (Evenly:
     as long before the first as from one to the next and after the last.) */
  moments(project, m, count, start, length, t) {
    const over = this.over(m, length);
    const shares = Array.from({ length: count }, (_, k) => ((length - over) * (k + 1)) / (count + 1));
    if (m.on === 'even' || !Sound.reacting(project)) return shares;
    const hits = Sound.hitsBetween(project, m.on, start, start + t);
    return shares.map((share, k) => {
      const late = (length - over) * this.LATE + share * (1 - this.LATE); // the latest it may come
      const hit = hits[k * m.each];
      return hit === undefined ? late : Math.min(late, Math.max(0, hit - start));
    });
  },
  over: (m, length) => (m.look === 'cut' ? 0 : Math.min(m.over, length / 2)),

  /* The flashes' changes up to `t` seconds from the start → { count, at(k) }. There is one as it starts. */
  changes(project, m, start, t) {
    const least = m.safe ? 1 / this.SAFE : 0.02;
    if (m.on === 'even' || !Sound.reacting(project)) {
      const every = Math.max(least, m.every);
      return { count: Math.floor(t / every + 1e-6) + 1, at: (k) => k * every };
    }
    const times = [0];
    Sound.hitsBetween(project, m.on, start, start + t).forEach((hit, i) => {
      if (i % m.each === 0 && hit - start - times.at(-1) >= least - 1e-6) times.push(hit - start);
    });
    return { count: times.length, at: (k) => times[k] };
  },

  picked: new Map(), // a run of flashes → its sets of cells
  /* the cells open after change `k`: others than before it as far as there are enough */
  open(project, m, cells, pass, k) {
    const era = Math.floor(k / this.ERA);
    const key = [project.timeline.seed, m.salt, m.cells, pass, era, cells.join()].join('|');
    let sets = this.picked.get(key);
    if (!sets) {
      if (this.picked.size > 60) this.picked.clear();
      this.picked.set(key, (sets = []));
    }
    while (sets.length <= k - era * this.ERA) {
      const n = era * this.ERA + sets.length;
      const before = sets.at(-1) || new Set();
      const order = Borders.shuffled(
        cells,
        (i) => (before.has(cells[i]) ? 1 : 0) + this.hash(project, m, cells[i], n, 92 + (pass % 9973))
      );
      sets.push(new Set(order.slice(0, m.cells)));
    }
    return sets[k - era * this.ERA];
  },

  /* A mask at `t` seconds from its start → { ramp: how far the gradient is, 0–1 } or { cells: Map of cell →
     { open: 0–1, n (which change it's at) } }. */
  state(project, layout, { m, start, length, pass, t }) {
    const over = this.over(m, length);
    const gone = (since) => (since < 0 ? 0 : over > 0 ? Math.min(1, since / over) : 1);
    const places = this.places(project, layout);
    const cells = new Map();
    if (m.mode === 'flash') {
      const list = places.list.map((place) => place.cell);
      const { count, at } = this.changes(project, m, start, t);
      // from a change so far back that nothing before it matters (as the mask comes, all is open)
      const first = Math.max(0, count - this.BACK);
      for (const cell of [...list, ...places.off]) {
        const lit = (k) => list.includes(cell) && this.open(project, m, list, pass, k).has(cell);
        let open = first ? (lit(first - 1) ? 1 : 0) : 1;
        let n = first;
        for (let k = first; k < count; k++) {
          const target = lit(k) ? 1 : 0;
          if (target !== open && (!k || lit(k - 1) !== lit(k))) n = k;
          const moved = gone((k + 1 < count ? at(k + 1) : t) - at(k));
          open = target ? Math.min(1, open + moved) : Math.max(0, open - moved);
        }
        open = Math.max(open, t >= length - over ? gone(t - (length - over)) : 0); // (it leaves all open)
        cells.set(cell, { open, n });
      }
      return { cells };
    }
    if (m.order === 'ramp') {
      if (m.on === 'even' || !Sound.reacting(project)) return { ramp: clamp(t / length, 0, 1) };
      const moments = this.moments(project, m, m.steps, start, length, t);
      const ease = (k) => k * k * (3 - 2 * k);
      return { ramp: moments.reduce((sum, at) => sum + ease(t < at ? 0 : gone(t - at)), 0) / m.steps };
    }
    const steps = this.steps(project, places, m, pass);
    const moments = this.moments(project, m, steps.length, start, length, t);
    steps.forEach((step, n) => {
      const part = t < moments[n] ? 0 : gone(t - moments[n]);
      for (const cell of step) cells.set(cell, { open: m.closes ? 1 - part : part, n });
    });
    return { cells };
  },

  /* ── drawing ── */

  /* The masks playing, lowest layer first → [{ bar, m, start, length, pass, t, clear (cells it doesn't cover) }]. A mask cut in
     two (B in the Sequencer) keeps what it was: `rollIn` seconds of it gone by, `whole` seconds long. */
  playing(project, time) {
    if (project.sceneItem === undefined || !Scenes.on(project)) return [];
    const { total, cycle, t } = Scenes.passAt(project, time);
    const out = [];
    for (const bar of Scenes.bars(project)) {
      if (bar.kind !== 'mask' || t < bar.start - 1e-9 || t >= bar.start + bar.length - 1e-9) continue;
      const above = (project.claimed || []).filter((claim) => claim.layer > bar.layer);
      if (above.some((claim) => !claim.cells)) continue; // (a scene over all of it)
      const start = bar.start - (bar.rollIn || 0);
      out.push({
        bar,
        m: bar.mask,
        start: cycle * total + start,
        length: bar.whole || bar.length,
        pass: Scenes.pass(project, cycle, Scenes.lap),
        t: Math.max(0, t - start),
        clear: new Set(above.flatMap((claim) => claim.cells)),
      });
    }
    return out.sort((a, b) => a.bar.layer - b.bar.layer);
  },
  any(project, time) {
    return this.playing(project, time).length > 0;
  },

  /* over the finished picture (Compositor.finishOver) */
  draw(ctx, project, layout, time) {
    const masks = this.playing(project, time);
    if (!masks.length) return;
    const scale = Math.abs(ctx.getTransform().a) || 1;
    const at = (value) => Math.round(value * scale) / scale; // whole pixels: no light along the edges
    const frameNo = Math.floor(time * project.fps + 1e-6);
    const filters = Compositor.filtersOver(project, layout);
    ctx.save();
    for (const mask of masks) {
      const { m, clear } = mask;
      const { cells, ramp } = this.state(project, layout, mask);
      const places = this.places(project, layout);
      layout.rects.forEach((rect, cell) => {
        if (!rect || clear.has(cell)) return;
        const [x, y] = [at(rect.x), at(rect.y)];
        const box = { x, y, w: at(rect.x + rect.w) - x, h: at(rect.y + rect.h) - y };
        // (what goes on after this turns a cell inside out: then this is black)
        const ink = filters.get(cell) === 'invert' ? '#fff' : '#000';
        const random = () => seededRandom((this.hash(project, m, cell, frameNo, 95) * 4294967296) >>> 0 || 1);
        if (ramp !== undefined) {
          const place = places.list.find((one) => one.cell === cell);
          if (place) this.ramp(ctx, project, places, place, box, ramp, m, ink, scale, random);
          else if (ramp >= 1 === m.closes) this.fill(ctx, box, ink, 1);
          return;
        }
        const { open, n } = cells.get(cell) || { open: 1, n: 0 };
        if (open >= 1) return;
        if (open <= 0) return this.fill(ctx, box, ink, 1);
        if (m.look === 'blend') return this.fill(ctx, box, ink, 1 - Transitions.smooth(0, 1, open));
        const name = this.lookOf(project, m, cell, n);
        const picture = Compositor.copyOf(ctx, box, 3);
        const dark = Compositor.scratch(4, box, scale);
        this.fill(dark.getContext('2d'), { x: 0, y: 0, w: dark.width, h: dark.height }, ink, 1);
        const id = `mask${m.salt}.${cell}.${n}`;
        const amount = this.HALF.has(name) ? 0.5 + open / 2 : open;
        Transitions.draw(ctx, name, dark, picture, scale, box, amount, random(), id, project);
      });
    }
    ctx.restore();
  },
  lookOf(project, m, cell, n) {
    if (m.look !== 'mix') return m.look;
    return this.MIX[Math.floor(this.hash(project, m, cell, n, 94) * this.MIX.length)];
  },
  fill(ctx, { x, y, w, h }, ink, alpha) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ink;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1;
  },

  /* a screen's corners on the wall */
  corners({ x, y, bw, bh }) {
    return [-1, 1].flatMap((i) => [-1, 1].map((k) => [x + (i * bw) / 2, y + (k * bh) / 2]));
  },
  /* how the gradient runs over the wall: place(u, v) → 0 (opens first) to 1 (last) */
  along(places, way) {
    if (places.ramps[way]) return places.ramps[way];
    const [, toward] = MASK_WAYS[way];
    const [cx, cy] = places.middle;
    const raw = toward ? (u, v) => u * toward[0] + v * toward[1] : (u, v) => Math.hypot(u - cx, v - cy);
    const all = places.list.flatMap((place) => this.corners(place)).map(([u, v]) => raw(u, v));
    const low = toward ? Math.min(...all) : 0;
    const size = Math.max(...all) - low || 1;
    return (places.ramps[way] = { toward, low, size, place: (u, v) => (raw(u, v) - low) / size });
  },

  /* The gradient over one screen: `ramp` 0 (none open) to 1. */
  ramp(ctx, project, places, place, rect, ramp, m, ink, scale, random) {
    const run = this.along(places, m.way);
    const soft = m.look === 'cut' ? 0.0005 : Math.max(0.004, m.soft);
    const front = ramp * (1 + soft); // open behind front − soft, dark past front
    const ends = this.corners(place).map(([u, v]) => run.place(u, v));
    const near = run.toward ? Math.min(...ends) : this.nearest(places, place, run);
    const far = Math.max(...ends);
    if (front - soft >= far || front <= near) {
      const open = front > near !== m.closes;
      if (!open) this.fill(ctx, rect, ink, 1);
      return;
    }
    if (m.look === 'dither') this.dots(ctx, place, rect, run, front, soft, m.closes, ink);
    else {
      // in the wall's own measure, so the ramp goes on from screen to screen
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.w, rect.h);
      ctx.clip();
      ctx.translate(rect.x + rect.w / 2, rect.y + rect.h / 2);
      ctx.scale(rect.w / place.w, rect.h / place.h);
      ctx.rotate(-place.turn);
      ctx.translate(-place.x, -place.y);
      const [from, to] = [front - soft, front].map((at) => run.low + at * run.size);
      let paint;
      if (run.toward) {
        const [dx, dy] = run.toward;
        const by = dx * dx + dy * dy;
        paint = ctx.createLinearGradient((dx * from) / by, (dy * from) / by, (dx * to) / by, (dy * to) / by);
      } else {
        const [cx, cy] = places.middle;
        paint = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1e-6, to));
      }
      const start = run.toward ? 0 : clamp(from / Math.max(1e-6, to), -50, 1);
      const rgb = ink === '#fff' ? '255,255,255' : '0,0,0';
      for (let i = 0; i <= 8; i++) {
        const dark = Transitions.smooth(0, 1, m.closes ? 1 - i / 8 : i / 8);
        const stop = start + ((1 - start) * i) / 8;
        if (stop >= 0) paint.addColorStop(Math.min(1, stop), `rgba(${rgb},${dark})`);
        else if (start + ((1 - start) * (i + 1)) / 8 > 0) {
          const k = i / 8 + (0 - stop) / (1 - start);
          paint.addColorStop(0, `rgba(${rgb},${Transitions.smooth(0, 1, m.closes ? 1 - k : k)})`);
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = paint;
      ctx.fillRect(place.x - place.bw, place.y - place.bh, place.bw * 2, place.bh * 2);
      ctx.restore();
    }
    if (['blend', 'cut', 'dither'].includes(m.look)) return;
    // the front breaks the screen up as it passes
    const part = clamp((front - near) / (far - near + soft), 0, 1);
    const picture = Compositor.copyOf(ctx, rect, 3);
    const id = `mask${m.salt}.${place.cell}`;
    const name = this.lookOf(project, m, place.cell, 0);
    Transitions.draw(ctx, name, picture, picture, scale, rect, part, random(), id, project);
  },
  /* the nearest a screen comes to the middle, along the gradient */
  nearest({ middle: [cx, cy] }, { x, y, bw, bh }, run) {
    return run.place(clamp(cx, x - bw / 2, x + bw / 2), clamp(cy, y - bh / 2, y + bh / 2));
  },

  /* …in dots instead of shades (as Transitions' dither draws them) */
  dots(ctx, place, rect, run, front, soft, closes, ink) {
    const dot = Transitions.dot(rect);
    const cols = Math.ceil(rect.w / dot);
    const rows = Math.ceil(rect.h / dot);
    const { canvas, ctx: c } = Transitions.buffer('maskdots', cols, rows, true);
    const image = c.createImageData(cols, rows);
    const px = new Uint32Array(image.data.buffer);
    const paint = ink === '#fff' ? 0xffffffff : 0xff000000;
    const [cos, sin] = [Math.cos(place.turn), Math.sin(place.turn)];
    for (let r = 0; r < rows; r++)
      for (let q = 0; q < cols; q++) {
        const px0 = (((q + 0.5) * dot) / rect.w - 0.5) * place.w;
        const py0 = (((r + 0.5) * dot) / rect.h - 0.5) * place.h;
        const at = run.place(place.x + px0 * cos - py0 * sin, place.y + px0 * sin + py0 * cos);
        const open = (front - at) / soft;
        if (open > Transitions.bayer(q, r) === closes) px[r * cols + q] = paint;
      }
    c.putImageData(image, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvas, rect.x, rect.y, cols * dot, rows * dot);
    ctx.restore();
  },
};
