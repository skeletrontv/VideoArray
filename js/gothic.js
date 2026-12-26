/* gothic.js: the Gothic edge, an overlay that grows round the edges of the screens: columns, pointed arches and candles
 * in coarse one-bit stone, with ribs, claws and thorns reaching in from them, and flat red signs on top (stretched
 * lettering, bar codes, stars, boxes, small print). The middle stays clear, so whatever plays shows through.
 *
 * Defines: GOTHIC_DOTS, GOTHIC_FONT, GOTHIC_SMALL, Gothic
 *
 * Settings: Project.data.gothic (Gothic.defaults), a SCENE_KEYS key: each scene has its own. Compositor.finishOver
 * draws it over the cells, the Look and the logos, under the timeline's scene changes and the countdown.
 *
 * `round` 'each' frames every screen by itself. 'whole' goes round all of them together: a screen has stone only on the sides
 * where no other screen lies (however wide the gaps), and claws in the corners of the shape they make, as in the middle of a
 * cross. The screens are the wall's, in their real shape (a 4:3 monitor squeezes its 16:9 cell), else the cells.
 *
 * How a screen's picture is made, in dots (GOTHIC_DOTS a side, a whole number of output pixels each):
 *   half()   once per shape and seed: one half of the stone, drawn from its left edge: `light` (how lit each dot is) and
 *            `glow` (what the candles add) of the masonry and of two layers of limbs, with `needs`: how far the limbs must
 *            have grown (0–1) for that dot to be there. The other half is a mirror image, so all is symmetrical.
 *   compose() every frame that changes: what has grown so far, lit, against a 4 × 4 threshold pattern: stone colour or black.
 *   signs()  the red on top: placed by a hash of the seed, the screen and the number of the arrangement.
 * All of it is a function of the project, the time and the latest hits' ages, so a render matches the preview.
 *
 * What the sound does (GEN_SOURCES each): growOn: the limbs lunge in and draw back; lightOn: light runs up the stone;
 * signsOn: the signs tear, and change on a hit. With nothing to hear they creep and change by themselves.
 */
'use strict';

/* dots down a screen, about: the nearest size that is a whole number of output pixels */
const GOTHIC_DOTS = { fine: 270, medium: 180, coarse: 120 };

/* the lettering: strokes on a grid 4 wide and 6 high (y down), drawn stretched so uprights are heavy and level strokes thin */
const GOTHIC_FONT = {
  A: [[0, 6, 0, 2, 2, 0, 4, 2, 4, 6], [0, 3.6, 4, 3.6]], // prettier-ignore
  B: [[0, 0, 0, 6, 3, 6, 4, 5, 4, 3.8, 3, 3, 0, 3], [0, 0, 3, 0, 3.7, 0.8, 3.7, 2.2, 3, 3]], // prettier-ignore
  C: [[4, 1.4, 4, 0.8, 3, 0, 1, 0, 0, 1, 0, 5, 1, 6, 3, 6, 4, 5.2, 4, 4.6]], // prettier-ignore
  D: [[0, 0, 0, 6, 2.8, 6, 4, 4.8, 4, 1.2, 2.8, 0, 0, 0]], // prettier-ignore
  E: [[4, 0, 0, 0, 0, 6, 4, 6], [0, 3, 3, 3]], // prettier-ignore
  F: [[4, 0, 0, 0, 0, 6], [0, 3, 3, 3]], // prettier-ignore
  G: [[4, 1.4, 4, 0.8, 3, 0, 1, 0, 0, 1, 0, 5, 1, 6, 4, 6, 4, 3.3, 2.2, 3.3]], // prettier-ignore
  H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]], // prettier-ignore
  I: [[1, 0, 1, 6]], // prettier-ignore
  J: [[4, 0, 4, 5, 3, 6, 1, 6, 0, 5, 0, 4]], // prettier-ignore
  K: [[0, 0, 0, 6], [4, 0, 4, 1.6, 2.4, 3, 0, 3], [2.4, 3, 4, 4.4, 4, 6]], // prettier-ignore
  L: [[0, 0, 0, 6, 4, 6]], // prettier-ignore
  M: [[0, 6, 0, 0, 2.5, 3.4, 5, 0, 5, 6]], // prettier-ignore
  N: [[0, 6, 0, 0, 4, 6, 4, 0]], // prettier-ignore
  O: [[1, 0, 3, 0, 4, 1, 4, 5, 3, 6, 1, 6, 0, 5, 0, 1, 1, 0]], // prettier-ignore
  P: [[0, 6, 0, 0, 3, 0, 4, 1, 4, 2.6, 3, 3.6, 0, 3.6]], // prettier-ignore
  Q: [[1, 0, 3, 0, 4, 1, 4, 5, 3, 6, 1, 6, 0, 5, 0, 1, 1, 0], [2.4, 4.2, 4.6, 6.8]], // prettier-ignore
  R: [[0, 6, 0, 0, 3, 0, 4, 1, 4, 2.4, 3, 3.3, 0, 3.3], [2.4, 3.3, 4, 4.6, 4, 6]], // prettier-ignore
  S: [[4, 1.2, 3.2, 0, 0.8, 0, 0, 0.9, 0, 2.2, 4, 3.8, 4, 5.1, 3.2, 6, 0.8, 6, 0, 4.8]], // prettier-ignore
  T: [[-0.3, 0, 4.3, 0], [2, 0, 2, 6]], // prettier-ignore
  U: [[0, 0, 0, 5, 1, 6, 3, 6, 4, 5, 4, 0]], // prettier-ignore
  V: [[0, 0, 0, 3.4, 2, 6, 4, 3.4, 4, 0]], // prettier-ignore
  W: [[0, 0, 0, 6, 2.5, 3, 5, 6, 5, 0]], // prettier-ignore
  X: [[0, 0, 0, 1.4, 4, 4.6, 4, 6], [4, 0, 4, 1.4, 0, 4.6, 0, 6]], // prettier-ignore
  Y: [[0, 0, 0, 2, 2, 3.4, 4, 2, 4, 0], [2, 3.4, 2, 6]], // prettier-ignore
  Z: [[0, 0, 4, 0, 4, 1, 0, 5, 0, 6, 4, 6]], // prettier-ignore
  0: [[1, 0, 3, 0, 4, 1, 4, 5, 3, 6, 1, 6, 0, 5, 0, 1, 1, 0], [0.4, 5, 3.6, 1]], // prettier-ignore
  1: [[0.4, 1, 2, 0, 2, 6]], // prettier-ignore
  2: [[0, 1.4, 0, 0.8, 1, 0, 3, 0, 4, 1, 4, 2.4, 0, 5, 0, 6, 4, 6]], // prettier-ignore
  3: [[0, 0, 4, 0, 4, 1, 2, 2.6, 4, 3.6, 4, 5, 3, 6, 1, 6, 0, 5]], // prettier-ignore
  4: [[3, 6, 3, 0, 0, 4, 4.4, 4]], // prettier-ignore
  5: [[4, 0, 0, 0, 0, 2.6, 3, 2.6, 4, 3.6, 4, 5, 3, 6, 0, 6]], // prettier-ignore
  6: [[4, 0, 1, 0, 0, 1, 0, 5, 1, 6, 3, 6, 4, 5, 4, 3.8, 3, 2.9, 0, 2.9]], // prettier-ignore
  7: [[0, 0, 4, 0, 4, 1, 1.6, 4, 1.6, 6]], // prettier-ignore
  8: [[1, 0, 3, 0, 4, 1, 4, 2, 0, 4, 0, 5, 1, 6, 3, 6, 4, 5, 4, 4, 0, 2, 0, 1, 1, 0]], // prettier-ignore
  9: [[4, 3.1, 1, 3.1, 0, 2.2, 0, 1, 1, 0, 3, 0, 4, 1, 4, 5, 3, 6, 0, 6]], // prettier-ignore
  '-': [[0, 3, 3, 3]], // prettier-ignore
  '.': [[0, 5.6, 0, 6]], // prettier-ignore
  '!': [[1, 0, 1, 4], [1, 5.6, 1, 6]], // prettier-ignore
};
/* the small print: 3 × 5 dots a character, a row a digit (4 left, 2 middle, 1 right) */
const GOTHIC_SMALL = {
  0: '75557',
  1: '26227',
  2: '71747',
  3: '71717',
  4: '55711',
  5: '74717',
  6: '74757',
  7: '71122',
  8: '75757',
  9: '75717', // prettier-ignore
  A: '25755',
  B: '65656',
  C: '34443',
  D: '65556',
  E: '74647',
  F: '74644',
  G: '34553',
  H: '55755',
  I: '72227',
  J: '11152',
  K: '55655',
  L: '44447',
  M: '57755', // prettier-ignore
  N: '65555',
  O: '25552',
  P: '65644',
  Q: '25563',
  R: '65655',
  S: '34216',
  T: '72222',
  U: '55557',
  V: '55552',
  W: '55775',
  X: '55255',
  Y: '55222',
  Z: '71247', // prettier-ignore
  '.': '00002',
  '/': '11244',
  '+': '02720',
  '-': '00700',
  ':': '02020',
  '*': '52725', // prettier-ignore
};

const Gothic = {
  SLOT: 5, //      seconds an arrangement of signs stays, at least
  REST: 0.55, //   how far the limbs have grown while nothing pushes them
  CLEAR: [0.5, 0.3], // nothing of the stone comes nearer the middle: half axes of an oval, of half the width and of the height
  KEPT: 64, //     halves kept (~0.15 MB each)
  BAYER: [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) * 16),
  halves: new Map(),
  sprites: new Map(),
  canvases: [], //  per screen: { canvas, key }

  defaults() {
    return {
      on: false,
      round: 'each', // 'each' screen by itself | 'whole': round all of them together
      reach: 0.6, //    0–1: how far the limbs reach in
      signs: 0.6, //    0–1: how many red signs
      text: false, //   lettering and small print among the signs
      words: 'VIGIL, OSSUARY, NOCTURNE, RELIC, VESPERS', // the lettering, separated by commas
      stone: '#7d8a9c',
      ink: '#ee3524',
      growOn: 'bass',
      lightOn: 'mid',
      signsOn: 'high',
      strength: 0.7, // 0–1: how much the sound does
      dots: 'medium',
      shade: 0.7, //    0–1: how black it is round the stone
      seed: newSeed(),
    };
  },
  normalise(saved) {
    const out = Object.assign(this.defaults(), saved && typeof saved === 'object' ? saved : {});
    const fallback = this.defaults();
    if (!GOTHIC_DOTS[out.dots]) out.dots = fallback.dots;
    out.round = out.round === 'whole' ? 'whole' : 'each';
    for (const key of ['growOn', 'lightOn', 'signsOn']) if (!GEN_SOURCES[out[key]]) out[key] = 'off';
    for (const key of ['reach', 'signs', 'strength', 'shade'])
      out[key] = Number.isFinite(out[key]) ? clamp(out[key], 0, 1) : fallback[key];
    for (const key of ['stone', 'ink']) if (!/^#[0-9a-f]{6}$/i.test(out[key])) out[key] = fallback[key];
    out.text = out.text === true;
    out.words = String(out.words ?? '').slice(0, 200);
    return out;
  },

  on: (project) => !!(project.gothic && project.gothic.on),

  /* ── the screens ── */

  /* → [{ index (cell), rect (output pixels), rotate, aspect (as it looks), cx, cy, w, h (where it hangs), open: which
     sides have another screen beyond them and which corners are the shape's own }] */
  screens(project, layout) {
    const fed = Wall.fed(project.wall, project.cells.length).filter(
      (s) => layout.rects[s.cell] && s.w > 0 && s.h > 0
    );
    const { aspect } = project.wall;
    const list = fed.length
      ? fed.map((s) => ({
          index: s.cell,
          rect: layout.rects[s.cell],
          rotate: s.rotate,
          aspect: (s.w * aspect) / s.h,
          cx: (s.x + s.w / 2) * aspect,
          cy: s.y + s.h / 2,
          w: s.w * aspect,
          h: s.h,
        }))
      : layout.rects.flatMap((rect, index) => {
          if (!rect) return [];
          const squeezed = Compositor.fourThreeOn(project.cells[index], project); // a 4:3 monitor's cell
          const shape = squeezed ? ((rect.w / rect.h) * 3) / 4 : rect.w / rect.h;
          const { x, y, w, h } = rect;
          return [{ index, rect, rotate: 0, aspect: shape, cx: x + w / 2, cy: y + h / 2, w, h }];
        });
    list.sort((a, b) => a.index - b.index);
    // the nearest screen straight across each side
    const beyond = (s, dx, dy) => {
      let best = null;
      for (const o of list) {
        const along = (o.cx - s.cx) * dx + (o.cy - s.cy) * dy;
        const aside = dx ? Math.abs(o.cy - s.cy) / Math.min(s.h, o.h) : Math.abs(o.cx - s.cx) / Math.min(s.w, o.w); // prettier-ignore
        if (o !== s && along > 0 && aside < 0.5 && (!best || along < best.along)) best = { o, along };
      }
      return best && best.o;
    };
    const whole = project.gothic.round === 'whole';
    for (const s of list) {
      const side = whole ? (dx, dy) => beyond(s, dx, dy) : () => null;
      const [t, r, b, l] = [side(0, -1), side(1, 0), side(0, 1), side(-1, 0)];
      const corner = (across, down, dx, dy) =>
        !!(across && down && !beyond(across, 0, dy) && !beyond(down, dx, 0));
      s.sides = { t: !t, r: !r, b: !b, l: !l };
      s.corners = {
        tl: corner(l, t, -1, -1),
        tr: corner(r, t, 1, -1),
        bl: corner(l, b, -1, 1),
        br: corner(r, b, 1, 1),
      };
    }
    return list;
  },

  /* how many dots: about GOTHIC_DOTS down, each a whole number of output pixels, about square on the screen */
  size(screen, dots) {
    const { rect, rotate, aspect } = screen;
    const sideways = rotate === 90 || rotate === 270;
    const [w, h] = sideways ? [rect.h, rect.w] : [rect.w, rect.h];
    const down = Math.max(1, Math.round(h / GOTHIC_DOTS[dots]));
    const rows = Math.max(24, Math.round(h / down));
    const across = Math.max(1, Math.round(w / (rows * aspect)));
    return { cols: clamp(Math.round(w / across), 24, 960), rows };
  },

  /* ── the sound ── */

  /* the latest hits, the newest first → [{ index, since }] */
  hits(project, now, source, count, back) {
    if (source === 'off' || !Sound.reacting(project)) return [];
    const kept = Sound.liveHits(project, source);
    if (kept)
      return kept
        .slice(-count)
        .reverse()
        .map(({ index, clock }) => ({ index, since: Math.max(0, now - clock) }))
        .filter(({ since }) => since <= back);
    const list = [];
    for (let time = now; list.length < count && time >= 0;) {
      const hit = Sound.lastHit(project, time, source);
      if (!hit || now - hit.time > back) break;
      list.push({ index: hit.index, since: now - hit.time });
      time = hit.time - 0.001;
    }
    return list;
  },

  /* everything that moves, at composition time `time` */
  state(project, time) {
    const g = project.gothic;
    // (paused, a live input is still heard, on the clock it's heard by)
    const now = Sound.liveOn() && !Clock.playing ? Sound.time() : time;
    // what goes on by itself: whole turns in a seamless loop, so its end meets its start
    const length = looping(project) ? project.exportDuration : 0;
    if (length) time = mod(time, length);
    const turns = (rate) => Math.max(1, Math.round(rate * length)); // in the loop
    const turn = (rate) => (length ? turns(rate) / length : rate) * time;
    const flicker = Math.floor(turn(9) + 1e-6);
    const wave = (rate) => Math.sin(turn(rate) * Math.PI * 2);
    const strength = g.strength;

    let push = 0; // out in a moment, back slowly
    for (const { since } of this.hits(project, now, g.growOn, 4, 3))
      push = Math.max(push, Math.min(1, since / 0.05) * Math.exp(-Math.max(0, since - 0.05) / 0.42));
    const light = this.hits(project, now, g.lightOn, 3, 1.4).map(({ since }) => since);
    const [tear, before] = this.hits(project, now, g.signsOn, 2, 60);

    const slots = length ? Math.max(1, Math.round(length / this.SLOT)) : 0;
    const at = length ? (time / length) * slots : time / this.SLOT;
    let arrangement = Math.floor(at + 1e-6);
    let shown = (at - arrangement) * (length ? length / slots : this.SLOT);
    if (length) arrangement = mod(arrangement, slots);
    if (!arrangement) shown = 9; // (the first is there from the start)
    if (tear) {
      // new ones on the first hit once their time is up
      const slot = ({ since }) => Math.floor((now - since) / this.SLOT + 1e-6);
      arrangement = slot(tear);
      shown = before && slot(before) === arrangement ? 9 : tear.since;
    }
    return {
      grown: clamp(this.REST + 0.05 * wave(0.11) + 0.03 * wave(0.29) + push * strength * 0.55, 0, 1),
      flicker: [flicker, length ? (flicker + 1) % turns(9) : flicker + 1],
      flame: clamp(turn(9) - flicker, 0, 1),
      light,
      strength,
      arrangement,
      shown,
      torn: tear && tear.since < 0.12 && strength > 0 ? 1 + Math.floor(tear.since / 0.04) : 0,
      hit: tear ? tear.index : 0,
      lap: turn(0.07) % 1,
      crawl: Math.floor(turn(3)),
    };
  },

  /* ── the stone ── */

  hash(...ints) {
    let h = 0x9e3779b9;
    for (const n of ints) {
      h = Math.imul(h ^ (n | 0), 0x85ebca6b);
      h ^= h >>> 13;
      h = Math.imul(h, 0xc2b2ae35);
      h ^= h >>> 16;
    }
    return (h >>> 0) / 4294967296;
  },

  /* One half, `cols` × `rows` dots from its outer edge to the middle. `form`: { side, top, bottom: is there stone; topCorner,
     bottomCorner: a corner of the whole shape }. In measures of the screen's height: x from the edge, y from the top.
     → { cols, rows, stone: { light, glow }, back / front: { light, glow, needs }, flame: where the candle burns or null } */
  half(cols, rows, middle, form, reach, seed) {
    const key = [cols, rows, middle.toFixed(4), Object.values(form).map(Number).join(''), reach, seed].join();
    let made = this.halves.get(key);
    this.halves.delete(key);
    if (!made) made = this.build(cols, rows, middle, form, reach, seed);
    this.halves.set(key, made);
    if (this.halves.size > this.KEPT) this.halves.delete(this.halves.keys().next().value);
    return made;
  },

  build(cols, rows, middle, form, reach, seed) {
    const random = seededRandom(seed);
    const count = cols * rows;
    const layer = () => ({
      light: new Uint8Array(count), // 0: none here; 1: black; up to 255
      glow: new Uint8Array(count),
      needs: new Uint8Array(count).fill(255),
    });
    const [stone, back, front] = [layer(), layer(), layer()];
    const dx = middle / cols;
    const dy = 1 / rows;
    // lit from the doorway above; the candles' glow comes from below and inside
    const set = (to, i, nx, ny, tone = 1) => {
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const key = Math.max(0, nx * 0.5 - ny * 0.45 + nz * 0.74);
      const warm = Math.max(0, nx * 0.55 + ny * 0.6 + nz * 0.58);
      to.light[i] = clamp(Math.round(((0.06 + 0.98 * key * key) * tone - 0.17) * 1.5 * 255), 1, 255); // (deep blacks)
      to.glow[i] = clamp(Math.round(warm * warm * tone * 255), 0, 255);
    };
    const each = (x0, y0, x1, y1, paint) => {
      const [c0, c1] = [Math.max(0, Math.floor(x0 / dx)), Math.min(cols - 1, Math.ceil(x1 / dx))];
      const [r0, r1] = [Math.max(0, Math.floor(y0 / dy)), Math.min(rows - 1, Math.ceil(y1 / dy))];
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) paint((c + 0.5) * dx, (r + 0.5) * dy, r * cols + c);
    };
    /* something turned on a lathe: `radius(y)` round the upright at x */
    const lathe = (x, y0, y1, radius, tone = 1) =>
      each(x - 0.12, y0, x + 0.12, y1, (px, py, i) => {
        const w = radius(py);
        const n = (px - x) / w;
        if (Math.abs(n) > 1) return;
        const slope = clamp((radius(py + dy) - radius(py - dy)) / (2 * dy), -1.5, 1.5);
        const lean = slope / Math.hypot(1, slope);
        set(stone, i, n * 0.97, -lean * 0.9, Math.abs(n) > 0.86 ? 0.35 * tone : tone);
      });
    /* a level moulding from x0 to x1 */
    const ledge = (y, w, x0, x1, tone = 1) =>
      each(x0, y - w, x1, y + w, (px, py, i) => set(stone, i, 0, (py - y) / w, tone));

    const { side, top, bottom, topCorner, bottomCorner } = form;
    const SPRING = 0.43; // where the arch springs from the columns
    const INNER = 0.135; //  the inside of the columns
    const FLOOR = 0.925;
    const size = 0.72 + 0.45 * reach;

    // the arch: up from the column, over, and to a point, as a line of places
    const arch = [];
    if (side && top) {
      const peak = 0.035;
      const [a, b, c, d] = [
        [INNER, SPRING],
        [INNER + 0.01, 0.17],
        [middle * 0.72, 0.17],
        [middle, peak],
      ];
      for (let i = 0; i <= 90; i++) {
        const t = i / 90;
        const s = 1 - t;
        arch.push([0, 1].map((k) => s * s * s * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t * t * t * d[k])); // prettier-ignore
      }
      const near = (x, y) => {
        let [best, at] = [Infinity, 0];
        for (let i = 0; i < arch.length; i++) {
          const d2 = (arch[i][0] - x) ** 2 + (arch[i][1] - y) ** 2;
          if (d2 < best) [best, at] = [d2, i];
        }
        const [p, q] = [arch[Math.max(0, at - 1)], arch[Math.min(arch.length - 1, at + 1)]];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const n = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l]; // out of the doorway
        return { d: (x - arch[at][0]) * n[0] + (y - arch[at][1]) * n[1], n, at };
      };
      // the wall over it: a round window with four lobes, and the mouldings of the arch
      const eye = [0.125, 0.125];
      const R = 0.084;
      const skull = this.hash(seed, 5) < 0.6;
      const MOULDS = [[0.009, 0.009], [0.028, 0.008], [0.045, 0.006]]; // prettier-ignore
      each(0, 0, middle, SPRING, (x, y, i) => {
        const { d, n, at } = near(x, y);
        if (d < 0) return;
        for (const [k, [off, w]] of MOULDS.entries()) {
          const m = (d - off) / w;
          if (Math.abs(m) > 1.05) continue;
          const bead = k === 1 && Math.floor(at / 3) % 2 ? 0.45 : 1; // the middle one is a row of beads
          return set(stone, i, clamp(-m, -1, 1) * -n[0], clamp(-m, -1, 1) * -n[1], bead);
        }
        if (d < 0.05) return (stone.light[i] = 1);
        const [ex, ey] = [x - eye[0], y - eye[1]];
        const r = Math.hypot(ex, ey);
        const ring = (r - R) / 0.011;
        if (Math.abs(ring) < 1) return set(stone, i, (ex / r) * ring, (ey / r) * ring);
        if (r < R && skull) {
          const [u, v] = [Math.abs(ex) / R, ey / R];
          const brow = Math.hypot(u / 0.72, (v + 0.2) / 0.62);
          const jaw = Math.max(u / 0.42, Math.abs(v - 0.42) / 0.42);
          if (Math.min(brow, jaw) > 1) return (stone.light[i] = 1);
          const socket = Math.hypot((u - 0.32) / 0.23, (v + 0.02) / 0.21) < 1;
          const nose = v > 0.16 && v < 0.4 && u < (v - 0.12) * 0.45;
          const teeth = v > 0.5 && (Math.abs(v - 0.62) < 0.05 || mod(u + 0.07, 0.16) < 0.055);
          if (socket || nose || teeth) return (stone.light[i] = 1);
          return set(stone, i, (ex / R) * 0.7, clamp((v + 0.2) * 0.8, -0.8, 0.5), 1.3);
        }
        if (r < R) {
          // four lobes cut through, their edges lit
          const lobe = Math.min(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => Math.hypot(ex - a * 0.034, ey - b * 0.034))); // prettier-ignore
          if (lobe < 0.026) return (stone.light[i] = 1);
          return set(stone, i, 0, 0, lobe < 0.034 ? 1.4 : 0.9);
        }
        // courses of stone, darker towards the edge
        const row = Math.floor(y / 0.042);
        const across = x / 0.09 + (row % 2) / 2;
        const joint = mod(y, 0.042) < dy * 1.1 || mod(across, 1) * 0.09 < dx * 1.1;
        const tone = 0.4 + 0.3 * this.hash(seed, row, Math.floor(across));
        set(stone, i, 0, 0, joint ? 0.05 : tone);
      });
    }

    if (side) {
      const from = top ? SPRING - 0.012 : 0;
      const to = bottom ? FLOOR : 1;
      // shafts, bound with rings; the big one is fluted
      each(0, from, INNER, to, (x, y, i) => (stone.light[i] = 1));
      const shafts = [[0.004, 0.02], [0.052, 0.031], [0.098, 0.012], [0.121, 0.009]]; // prettier-ignore
      for (const [x, w] of shafts) {
        const flutes = w > 0.03;
        each(x - w, from, x + w, to, (px, py, i) => {
          const n = (px - x) / w;
          if (Math.abs(n) > 1) return;
          const cut = flutes ? 0.72 + 0.34 * Math.cos(Math.asin(n) * 7) : 1;
          set(stone, i, n * 0.98, 0, Math.abs(n) > 0.88 ? 0.3 : cut);
        });
      }
      const rings = top || bottom ? [0.68] : [0.2, 0.5, 0.8];
      for (const y of rings)
        for (const [off, w] of [[-0.02, 0.006], [0, 0.011], [0.02, 0.006]]) ledge(y + off, w, 0, INNER + 0.012 * (w > 0.01)); // prettier-ignore
      if (top) {
        // the capital: leaves that curl out, under a slab
        const h = 0.07;
        each(0, SPRING, INNER + 0.03, SPRING + h, (x, y, i) => {
          const t = (y - SPRING) / h;
          if (x > INNER + 0.028 * (1 - t) ** 2) return;
          const leaf = Math.sin((x / 0.027 + (t > 0.5 ? 0.5 : 0)) * Math.PI * 2);
          set(stone, i, leaf * 0.75, mod(t * 2, 1) * 0.9 - 0.4, mod(t * 2, 1) > 0.9 ? 0.15 : 1);
        });
        ledge(SPRING, 0.011, 0, INNER + 0.034);
        ledge(SPRING + 0.022, 0.006, 0, INNER + 0.026);
        ledge(SPRING + h + 0.004, 0.007, 0, INNER + 0.006);
      }
      if (bottom) {
        ledge(FLOOR - 0.075, 0.008, 0, INNER + 0.006);
        ledge(FLOOR - 0.052, 0.014, 0, INNER + 0.016);
        ledge(FLOOR - 0.024, 0.016, 0, INNER + 0.028);
      }
    }
    // a level edge without a column at its end: a cornice with a row of small arches hanging from it (or standing on it)
    const lace = (down) => {
      const Y = (y) => (down ? y : 1 - y);
      const step = middle / Math.max(3, Math.round(middle / 0.115));
      const x0 = side ? INNER * 0.6 : 0;
      each(x0, down ? 0 : 0.86, middle, down ? 0.14 : 1, (x, py, i) => {
        const y = Y(py);
        if (y < 0.05) return;
        const u = (mod(x, step) / step - 0.5) * 2; // −1…1 across one arch
        const open = 0.062 + 0.045 * Math.pow(Math.abs(u), 1.5); // its line: highest in the middle
        const rim = (y - open) / 0.011;
        const post = Math.abs(u) > 0.8 && y < 0.132 - (1 - Math.abs(u)) * 0.12;
        if (Math.abs(rim) < 1) set(stone, i, -Math.sign(u) * rim * 0.5, (down ? 1 : -1) * rim * 0.8);
        else if (post) set(stone, i, clamp((1 - Math.abs(u)) * -5 * Math.sign(u) + 0.4, -0.9, 0.9), 0);
        else if (y < open) stone.light[i] = 1;
      });
      for (const [y, w] of [[0.008, 0.009], [0.027, 0.009], [0.045, 0.006]]) ledge(Y(y), w, x0, middle); // prettier-ignore
    };
    if (top && !side) lace(true);
    if (bottom && !side) lace(false);
    if (bottom && side) {
      // two steps, and the sill
      ledge(FLOOR + 0.012, 0.011, 0, middle);
      each(0, FLOOR + 0.023, middle, 1, (x, y, i) => {
        const low = y > FLOOR + 0.05;
        const joint = mod(x / 0.11 + (low ? 0.5 : 0), 1) * 0.11 < dx * 1.1 || Math.abs(y - FLOOR - 0.05) < dy;
        const tone = 0.3 + 0.35 * this.hash(seed, low ? 91 : 92, Math.floor(x / 0.11 + (low ? 0.5 : 0)));
        set(stone, i, 0, 0, joint ? 0.05 : tone);
      });
    }

    // candlesticks on the sill, a tall one and a short one
    const flames = [];
    if (bottom && side) {
      const bump = (y, at, w, r) => r * Math.exp(-(((y - at) / w) ** 2));
      for (const [x, h] of [
        [0.215, 0.27],
        [0.285, 0.18],
      ]) {
        const y0 = FLOOR - h;
        lathe(x, y0 + 0.012, FLOOR, (y) => {
          const t = FLOOR - y;
          if (y < y0 + h * 0.3) return 0.0125; // the candle
          return 0.0055 + bump(t, 0, 0.014, 0.034) + bump(t, h * 0.24, 0.012, 0.013) + bump(t, h * 0.42, 0.009, 0.01) + bump(t, h * 0.68, 0.007, 0.024); // prettier-ignore
        });
        flames.push([x, y0]);
      }
    }

    // the corner of the whole shape: ribs of a vault fanning out from it
    const fan = (atTop) => {
      const R = 0.17;
      const Y = (y) => (atTop ? y : 1 - y);
      each(0, atTop ? 0 : 1 - R, R, atTop ? R : 1, (x, py, i) => {
        const y = Y(py);
        const r = Math.hypot(x, y);
        const a = (Math.atan2(y, x) / (Math.PI / 2)) * 5;
        const edge = R * (0.8 + 0.2 * Math.cos(a * Math.PI * 2)); // scalloped: a point at each rib
        if (r > edge) return;
        const n = (mod(a + 0.5, 1) - 0.5) * 2;
        const ring = Math.min(...[0.05, 0.1].map((k) => Math.abs(r - k))) < 0.006;
        const [nx, ny] = [-y / (r || 1), x / (r || 1)];
        const k = clamp(n * 2.2, -1, 1);
        if (ring || edge - r < 0.012) set(stone, i, x / (r || 1) / 2, ((atTop ? 1 : -1) * y) / (r || 1) / 2);
        else set(stone, i, nx * k, ny * k * (atTop ? 1 : -1), Math.abs(n) < 0.45 ? 1 : 0.16);
      });
    };
    if (topCorner) fan(true);
    if (bottomCorner) fan(false);

    /* ── what grows ── */

    const [clearX, clearY] = [middle * this.CLEAR[0], this.CLEAR[1]];
    const clear = ([x, y], w) => ((x - middle) / (clearX + w)) ** 2 + ((y - 0.5) / (clearY + w)) ** 2 >= 1;
    /* A limb: a curve from `at` by way of `bend` to `tip` (both from `at`), kept out of the clear middle by making it shorter.
       width(s) for s 0–1 along it; `from`: how far all must have grown before it starts; `sharp`: it thins to a point as it
       grows, else its end is round; `mark(s, n)`: a tone of its own. → its places */
    const limb = (to, at, bend, tip, width, { from = 0.05, sharp = true, mark } = {}) => {
      let scale = 1;
      let points;
      for (;;) {
        points = [];
        for (let i = 0; i <= 48; i++) {
          const t = i / 48;
          const [p, q] = [2 * t * (1 - t) * scale, t * t * scale];
          points.push([at[0] + bend[0] * p + tip[0] * q, at[1] + bend[1] * p + tip[1] * q]);
        }
        if (scale < 0.15 || points.every((point, i) => clear(point, width(i / 48)))) break;
        scale *= 0.92;
      }
      if (scale < 0.15) return null;
      const most = Math.max(...points.map((_, i) => width(i / 48)));
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      each(
        Math.min(...xs) - most,
        Math.min(...ys) - most,
        Math.max(...xs) + most,
        Math.max(...ys) + most,
        (x, y, i) => {
          // prettier-ignore
          let [best, k] = [Infinity, 0];
          for (let j = 0; j < 48; j++) {
            const [a, b] = [points[j], points[j + 1]];
            const [ux, uy] = [b[0] - a[0], b[1] - a[1]];
            const f = clamp(((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy || 1), 0, 1);
            const d2 = (x - a[0] - ux * f) ** 2 + (y - a[1] - uy * f) ** 2;
            if (d2 < best) [best, k] = [d2, j + f];
          }
          const s = k / 48;
          const w = Math.max(width(s), dy * 0.55);
          const d = Math.sqrt(best);
          if (d > w) return;
          const j = Math.min(47, Math.floor(k));
          const [ux, uy] = [points[j + 1][0] - points[j][0], points[j + 1][1] - points[j][1]];
          const l = Math.hypot(ux, uy) || 1;
          const turn = Math.sign((x - points[j][0]) * uy - (y - points[j][1]) * ux) || 1;
          const n = d / w;
          // when this dot comes: a thorn is a smaller one of itself, a bone gets longer behind a round end
          const grown = sharp
            ? s / Math.max(0.02, 1 - Math.pow(Math.min(0.98, d / most), 1.4))
            : s + n * n * 0.08;
          const needs = clamp(Math.round((from + (0.98 - from) * grown) * 254), 0, 254);
          if (grown > 1.02) return;
          const tone = n > 0.74 && w > dy * 2 ? 0.14 : mark ? mark(s, n * turn) : 1;
          set(to, i, (uy / l) * turn * n, (-ux / l) * turn * n, tone);
          to.needs[i] = needs;
        }
      );
      return points;
    };
    const between = (a, b) => a + (b - a) * random();
    /* a thorn with smaller ones on it */
    const thorn = (to, at, angle, length, w, from) => {
      const bow = between(-0.5, 0.5);
      const way = (a, l) => [Math.cos(a) * l, Math.sin(a) * l];
      const points = limb(to, at, way(angle + bow, length * 0.55), way(angle, length), (s) => w * Math.pow(1 - s, 0.8), { from, mark: (s) => (mod(s * 11, 1) < 0.24 ? 0.5 : 1) }); // prettier-ignore
      if (!points) return;
      for (let i = 0; i < 3; i++) {
        const s = 0.22 + i * 0.22;
        const p = points[Math.round(s * 48)];
        const lean = (i % 2 ? 1 : -1) * between(0.7, 1.2);
        const small = length * between(0.18, 0.3) * (1 - s * 0.6);
        limb(to, p, way(angle + lean * 0.6, small / 2), way(angle + lean, small), (t) => w * 0.55 * (1 - s) * (1 - t), { from: from + (0.98 - from) * s }); // prettier-ignore
      }
    };
    /* a finger: three bones with knuckles, and a hooked nail */
    const finger = (to, at, angle, length, w, hook) => {
      const joints = [0.3, 0.56, 0.76];
      const width = (s) =>
        w * (s > 0.76 ? Math.pow((1 - s) / 0.24, 0.75) * 0.95 : 0.62 - 0.12 * s + joints.reduce((sum, j) => sum + 0.42 * Math.exp(-(((s - j) / 0.045) ** 2)), 0)); // prettier-ignore
      const bend = [Math.cos(angle - hook) * length * 0.62, Math.sin(angle - hook) * length * 0.62];
      const tip = [Math.cos(angle + hook * 0.5) * length, Math.sin(angle + hook * 0.5) * length];
      limb(to, at, bend, tip, width, { from: 0.02, sharp: false, mark: (s) => (joints.some((j) => Math.abs(s - j) < 0.012) ? 0.12 : s > 0.76 ? 1.25 : 1) }); // prettier-ignore
    };

    const kind = Math.floor(random() * 3); // what the sides grow most of: ribs, claws, thorns
    if (side) {
      const y0 = top ? SPRING + 0.09 : 0.03;
      const y1 = bottom ? 0.66 : 0.97;
      const tall = y1 - y0;
      // thorns out of the shafts, behind the rest
      const many = Math.round((kind === 2 ? 11 : 7) * (tall / 0.6 + 0.35));
      for (let i = 0; i < many; i++)
        thorn(i % 3 ? back : front, [between(0.07, INNER), y0 + (tall * (i + random())) / many], between(-0.75, 0.75), between(0.12, kind === 2 ? 0.36 : 0.24) * size, between(0.011, 0.018), between(0.02, 0.3)); // prettier-ignore
      if (kind !== 1) {
        // ribs: out from a backbone that runs down the shafts, round and back in
        const ribs = Math.max(3, Math.round(tall / 0.098));
        for (let i = 0; i < ribs; i++) {
          const y = y0 + (tall * (i + 0.5)) / ribs;
          const long = (0.35 - 0.08 * Math.abs((i + 0.5) / ribs - 0.4)) * size * (kind ? 0.72 : 1);
          limb(front, [0.075, y], [long * 1.25, -0.075], [long * 0.93, 0.065], (s) => 0.0165 * (1 - 0.35 * s) * (1 + 0.35 * Math.exp(-(((s - 1) / 0.07) ** 2))), { from: 0.03 + 0.05 * random(), sharp: false, mark: (s) => (mod(s * 23, 1) < 0.12 ? 0.55 : 1.1) }); // prettier-ignore
          each(0.045, y - 0.03, 0.105, y + 0.03, (x, py, k) => {
            const [u, v] = [(x - 0.075) / 0.027, (py - y) / 0.024];
            if (u * u + v * v > 1) return;
            set(front, k, u * 0.9, v * 0.9, Math.abs(v) < 0.12 && Math.abs(u) < 0.45 ? 0.1 : 1.1);
            front.needs[k] = 0;
          });
        }
      } else {
        for (const y of tall > 0.6 ? [0.24, 0.5, 0.76] : [y0 + tall * 0.42])
          for (let f = 0; f < 4; f++)
            finger(front, [0.07 + 0.006 * f, y + (f - 1.5) * 0.05], (f - 1.5) * 0.3 + 0.1, [0.36, 0.44, 0.42, 0.33][f] * size, 0.027, f < 2 ? 0.55 : -0.5); // prettier-ignore
      }
    }
    if (top) {
      // thorns hanging from the arch or the cornice, longest at the middle, and one long bone at the very middle
      const roots = side ? arch.filter((_, i) => i >= 16 && i % 9 === 7) : Array.from({ length: 6 }, (_, i) => [((i + 0.5) * middle) / 6, 0.05]); // prettier-ignore
      for (const [x, y] of roots)
        thorn(back, [x, y - 0.012], Math.PI / 2 + between(-0.5, 0.35), between(0.07, 0.15) * size, 0.009, between(0, 0.25)); // prettier-ignore
      if (side || !topCorner)
        for (const [off, long] of [[0, 0.26], [0.045, 0.2], [0.09, 0.14]])
          limb(front, [middle - off, side ? 0.03 : 0.04], [-off * 1.3, long * 0.55 * size], [-off * 0.7, long * size], (s) => 0.021 * Math.pow(1 - s, 0.7) * (1 + 0.3 * Math.cos(s * 40)), { from: 0.03 }); // prettier-ignore
    }
    if (bottom)
      for (let i = 0; i < 7; i++) {
        const x = side ? 0.34 + ((middle - 0.34) * (i + 0.5)) / 7 : ((i + 0.5) * middle) / 7;
        thorn(i % 2 ? back : front, [x, side ? FLOOR + 0.01 : 0.955], -Math.PI / 2 + between(-0.4, 0.4), between(0.07, 0.17) * size, 0.01, between(0, 0.25)); // prettier-ignore
      }
    // claws out of the shape's own corners
    for (const [there, y, way] of [
      [topCorner, 0, 1],
      [bottomCorner, 1, -1],
    ]) {
      if (!there) continue;
      for (let f = 0; f < 4; f++)
        finger(front, [0.03 + 0.025 * f, y + way * (0.105 - 0.025 * f)], way * (0.98 - f * 0.28 + 0.15), [0.32, 0.43, 0.43, 0.32][f] * size, 0.027, way * (f < 2 ? 0.5 : -0.5)); // prettier-ignore
      for (let i = 0; i < 5; i++)
        thorn(back, i % 2 ? [between(0.1, 0.17), y] : [0, y + way * between(0.1, 0.17)], way * between(0.3, 1.2), between(0.1, 0.24) * size, 0.011, between(0, 0.3)); // prettier-ignore
    }

    // how near the stone each dot is: the black round it thins out from there (0–255)
    const near = new Uint8Array(count);
    const span = Math.round(rows * 0.075);
    const edge = new Float32Array(count);
    for (let i = 0; i < count; i++) edge[i] = stone.light[i] ? 0 : 1e3;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (c) edge[i] = Math.min(edge[i], edge[i - 1] + 1);
        if (r) edge[i] = Math.min(edge[i], edge[i - cols] + 1);
      }
    for (let r = rows - 1; r >= 0; r--)
      for (let c = cols - 1; c >= 0; c--) {
        const i = r * cols + c;
        if (c < cols - 1) edge[i] = Math.min(edge[i], edge[i + 1] + 1);
        if (r < rows - 1) edge[i] = Math.min(edge[i], edge[i + cols] + 1);
        near[i] = edge[i] < span ? Math.round(255 * (1 - edge[i] / span)) : 0;
      }
    // the dots there is ever anything on, row by row: where each is in its row, where a row starts, and all that compose()
    // reads of one side by side: its threshold, `near`, the stone's light and glow, both limbs' needs, light and glow
    const dots = new Uint32Array(count).map((_, i) => i).filter((i) => stone.light[i] || near[i] || back.needs[i] < 255 || front.needs[i] < 255); // prettier-ignore
    const places = new Uint16Array(dots.length);
    const starts = new Uint32Array(rows + 1);
    const looks = new Uint8Array(dots.length * 10);
    dots.forEach((i, k) => {
      const [r, c] = [Math.floor(i / cols), i % cols];
      places[k] = c;
      starts[r + 1] = k + 1;
      const limb = (layer) => [layer.needs[i], layer.light[i], layer.glow[i]];
      looks.set([this.BAYER[(r & 3) * 4 + (c & 3)], near[i], stone.light[i], stone.glow[i], ...limb(back), ...limb(front)], k * 10); // prettier-ignore
    });
    for (let r = 0; r < rows; r++) starts[r + 1] = Math.max(starts[r], starts[r + 1]); // (a row of none)
    return { cols, rows, middle, places, starts, looks, flames };
  },

  /* ── a frame ── */

  rgba(hex) {
    const n = parseInt(hex.slice(1), 16);
    return (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
  },

  /* the two halves as they are now into `out` (one 32-bit pixel a dot) */
  compose(out, cols, rows, halves, state, g) {
    const ink = this.rgba(g.stone);
    const BLACK = 0xff000000;
    const grown = Math.round(state.grown * 254);
    const lift = new Float32Array(rows); // the light running up the stone
    for (let r = 0; r < rows; r++) {
      const y = r / rows;
      let v = 0.1 + 0.16 * y * y; // the candles themselves
      for (const since of state.light) {
        const at = 1.1 - since * 1.9;
        v += state.strength * 1.1 * Math.exp(-(((y - at) / 0.17) ** 2)) * Math.exp(-since * 0.6);
      }
      lift[r] = v;
    }
    const { shade } = g;
    const inks = new Uint32Array([BLACK, ink]);
    halves.forEach((half, mirrored) => {
      const { places, starts, looks } = half;
      const across = mirrored ? -1 : 1;
      for (let r = 0, k = 0, j = 0; r < rows; r++) {
        const first = r * cols + (mirrored ? cols - 1 : 0);
        const lit = lift[r];
        for (const end = starts[r + 1]; k < end; k++, j += 10) {
          const dot = looks[j];
          // the nearest layer that has come this far: a limb in front, one behind, the stone
          const l = looks[j + 7] <= grown ? j + 7 : looks[j + 4] <= grown ? j + 4 : j + 1;
          const light = looks[l + 1];
          if (light) {
            // an end that has just come is black round its edge
            const needs = l > j + 1 ? looks[l] : 0;
            const fresh = needs > 8 && needs > grown - 5;
            // (looked up, not chosen: half the dots are lit, and guessing which is what took the time)
            out[first + across * places[k]] = inks[+(light + looks[l + 2] * lit > dot) & +!fresh];
          } else if (looks[j + 1] * shade > dot) out[first + across * places[k]] = BLACK;
        }
      }
    });
  },

  flames(ctx, cols, rows, halves, state, g, index) {
    ctx.fillStyle = g.stone;
    halves.forEach((half, mirrored) =>
      half.flames.forEach(([x, y], k) => {
        const n = this.hash(g.seed, index, k, state.flicker[0]);
        const next = this.hash(g.seed, index, k, state.flicker[1]);
        const sway = (n + (next - n) * state.flame - 0.5) * 2;
        const h = (0.058 + 0.016 * sway) * rows;
        const cx = (x * half.cols) / half.middle;
        for (let r = 0; r < h; r++) {
          const t = r / h; // 0 at the wick
          const w = 0.0125 * rows * Math.pow(Math.sin(Math.PI * Math.pow(1 - t, 0.62) * 0.98 + 0.05), 0.9);
          const across = (half.cols / half.middle / rows) * w; // dots needn't be square
          if (!(across > 0.3)) continue;
          const at = cx + sway * t * t * 0.02 * rows;
          const x0 = Math.round(at - across);
          const wide = Math.max(1, Math.round(at + across) - x0);
          ctx.fillRect(mirrored ? cols - x0 - wide : x0, Math.round(y * rows - r + 1), wide, 1);
        }
      })
    );
  },

  /* ── the red signs ── */

  sprite(key, w, h, draw) {
    let canvas = this.sprites.get(key);
    if (canvas) return canvas;
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = ctx.strokeStyle = '#fff';
    draw(ctx, w, h);
    // one bit: a dot is there or it isn't
    const image = ctx.getImageData(0, 0, w, h);
    const px = new Uint32Array(image.data.buffer);
    const ink = this.rgba(key.slice(0, 7));
    for (let i = 0; i < px.length; i++) px[i] = px[i] >>> 24 > 110 ? ink : 0;
    ctx.putImageData(image, 0, 0);
    if (this.sprites.size > 160) this.sprites.clear();
    this.sprites.set(key, canvas);
    return canvas;
  },

  /* a word, stretched to w × h, its uprights heavy and its ends spiked */
  word(ink, text, w, h) {
    return this.sprite(`${ink} word ${text} ${Math.round(w)} ${Math.round(h)}`, w, h, (ctx, W, H) => {
      const letters = [...text].map((letter) => GOTHIC_FONT[letter] || []);
      const wide = letters.map((lines) => (lines.length ? Math.max(...lines.flatMap((l) => l.filter((_, i) => !(i % 2)))) : 2)); // prettier-ignore
      const GAP = 1.75;
      const total = wide.reduce((sum, v) => sum + v + GAP, 0) - GAP + 2.2;
      const [sx, sy] = [W / total, H / 8.2];
      const pen = Math.min(1.15, (H / 8.2 / sx) * 3.2); // no heavier than its counters can take
      let x = 1.1;
      letters.forEach((lines, n) => {
        for (const line of lines) {
          ctx.save();
          ctx.translate(x * sx, 1.1 * sy);
          ctx.beginPath();
          for (let i = 0; i < line.length; i += 2) {
            const [px, py] = [line[i] * sx, line[i + 1] * sy];
            if (i) ctx.lineTo(px, py);
            else ctx.moveTo(px, py);
          }
          ctx.restore();
          ctx.save();
          ctx.scale(pen * sx, 0.62 * sy); // (the pen alone is stretched)
          ctx.lineWidth = 1;
          ctx.lineJoin = 'bevel';
          ctx.stroke();
          ctx.restore();
          // a spike at each loose end, along the way it was going
          for (const [i, j] of [
            [0, 2],
            [line.length - 2, line.length - 4],
          ]) {
            // prettier-ignore
            const [ex, ey] = [(x + line[i]) * sx, (1.1 + line[i + 1]) * sy];
            const up = Math.sign(line[i + 1] - line[j + 1]);
            if (!up || line[i] !== line[j]) continue;
            ctx.beginPath();
            ctx.moveTo(ex - pen * 0.95 * sx, ey);
            ctx.lineTo(ex + pen * 0.95 * sx, ey);
            ctx.lineTo(ex + pen * 0.5 * sx * (i ? 1 : -1), ey + up * 1.1 * sy);
            ctx.fill();
          }
        }
        x += wide[n] + GAP;
      });
    });
  },

  small(ink, text) {
    return this.sprite(`${ink} small ${text}`, text.length * 4 - 1, 5, (ctx) =>
      [...text].forEach((letter, n) =>
        [...(GOTHIC_SMALL[letter] || '00000')].forEach((bits, r) => {
          for (let c = 0; c < 3; c++) if ((+bits >> (2 - c)) & 1) ctx.fillRect(n * 4 + c, r, 1, 1);
        })
      )
    );
  },

  /* a star of `n` spikes, every other one shorter; or, 'thorn', a ring of them round a slit */
  star(ink, n, w, h, kind) {
    return this.sprite(`${ink} star ${kind} ${n} ${Math.round(w)} ${Math.round(h)}`, w, h, (ctx, W, H) => {
      ctx.translate(W / 2, H / 2);
      ctx.scale(W / 2, H / 2);
      ctx.beginPath();
      for (let i = 0; i < n * 2; i++) {
        const a = (i / n) * Math.PI - Math.PI / 2;
        const long = i % 4 ? 0.62 : 1;
        const r = i % 2 ? (kind === 'thorn' ? 0.4 : 0.13) : long;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      if (kind === 'thorn') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        ctx.ellipse(0, 0, 0.29, 0.29, 0, 0, 7);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.beginPath();
        ctx.moveTo(0, -0.34);
        ctx.lineTo(0.09, 0);
        ctx.lineTo(0, 0.34);
        ctx.lineTo(-0.09, 0);
        ctx.fill();
      }
    });
  },

  LABELS: ['N.07', 'XXVII', 'VII/VII', '+ + +', 'ANNO', 'OSS.', 'A-9', '00:00', 'LUX', 'FERRO', 'S.XII', '* * *', 'REQ.', 'III', 'NOX/LUX', 'FIG.4'], // prettier-ignore

  /* One screen's signs over its stone. Each keeps to a place at the edges; which, what and when come from hashes of
     the seed, the screen and the arrangement. */
  drawSigns(ctx, cols, rows, screen, state, g) {
    if (!(g.signs > 0)) return;
    const { ink, seed } = g;
    const { index, aspect } = screen;
    const n = state.arrangement;
    const h = (...ints) => this.hash(seed, index, n, ...ints);
    const X = cols / aspect; // dots a screen's height across
    const Y = rows;
    const words = (g.text ? g.words : '')
      .toUpperCase()
      .split(',')
      .map((word) => word.trim().slice(0, 14))
      .filter(Boolean);
    // a picture at its place, torn into strips while a hit lasts; turned: written upwards
    const lay = (canvas, x, y, salt, turned = false, cut = false) => {
      const torn = h(80, salt, state.hit) < 0.3 ? state.torn : 0; // (some at each hit, never all)
      const [w, tall] = [canvas.width, canvas.height];
      const place = (sy, sh, off) => {
        if (!turned) ctx.drawImage(canvas, 0, sy, w, sh, Math.round(x) + off, Math.round(y) + sy, w, sh);
        else {
          ctx.save();
          ctx.translate(Math.round(x) + sy, Math.round(y) + w + off);
          ctx.rotate(-Math.PI / 2);
          ctx.drawImage(canvas, 0, sy, w, sh, 0, 0, w, sh);
          ctx.restore();
        }
      };
      if (!torn && !cut) return place(0, tall, 0);
      const strips = cut && !torn ? 3 : 5;
      for (let i = 0; i < strips; i++) {
        const [a, b] = [i, i + 1].map((k) => Math.round((k * tall) / strips));
        if (b <= a) continue;
        const far = torn
          ? (this.hash(seed, salt, i, state.hit, torn) - 0.5) * 0.16 * X * (0.3 + g.strength)
          : 0;
        place(a, b - a, Math.round(far + (cut ? [0, 0.045, -0.03][i % 3] * X : 0)));
      }
    };
    const items = [];
    const put = (order, draw) => items.push([order, draw]);

    // the lettering: along the top or the bottom edge, or up a side
    if (words.length) {
      const word = words[Math.floor(this.hash(seed, n, index, 1) * words.length)];
      const other = words[Math.floor(this.hash(seed, n, index, 2) * words.length)];
      const low = h(3) < 0.62;
      const wide = (0.62 + 0.3 * h(4)) * cols;
      const tall = (0.1 + 0.05 * h(5)) * Y;
      put(
        0,
        () =>
        lay(this.word(ink, word, wide, tall), h(6) < 0.5 ? 0.035 * X : cols - 0.035 * X - wide, low ? Y * 0.955 - tall : Y * 0.045, 1, false, h(7) < 0.3) // prettier-ignore
      );
      // (turned: its length runs up the screen)
      const long = (0.42 + 0.2 * h(8)) * Y;
      const thick = (0.075 + 0.03 * h(9)) * X;
      const right = h(10) < 0.5;
      put(0.45, () => lay(this.word(ink, other, long, thick), right ? cols - 0.03 * X - thick : 0.03 * X, low ? Y * 0.1 : Y * 0.9 - long, 2, true)); // prettier-ignore
    }
    // thin boxes, with a corner filled and a label
    for (let i = 0; i < 2; i++)
      put(0.12 + i * 0.5, () => {
        const [w, t] = [Math.round((0.12 + 0.16 * h(20, i)) * X), Math.round((0.1 + 0.16 * h(21, i)) * Y)];
        const x = Math.round((h(22, i) < 0.5 ? 0.04 : aspect - 0.04) * X - (h(22, i) < 0.5 ? 0 : w));
        const y = Math.round((0.06 + 0.7 * h(23, i)) * Y);
        ctx.fillStyle = ink;
        ctx.fillRect(x, y, w, 1);
        ctx.fillRect(x, y + t, w, 1);
        ctx.fillRect(x, y, 1, t);
        ctx.fillRect(x + w, y, 1, t + 1);
        const k = Math.max(2, Math.round(0.016 * Y));
        ctx.fillRect(x + w - k, y, k, k);
        if (!g.text) return;
        const label = this.small(ink, this.LABELS[Math.floor(h(24, i) * this.LABELS.length)]);
        ctx.drawImage(label, clamp(x, 1, cols - label.width - 1), y + t + 3);
      });
    // stars and rings of thorns
    for (let i = 0; i < 3; i++)
      put([0.06, 0.4, 0.8][i], () => {
        const big = (i ? 0.09 : 0.17) + 0.05 * h(30, i);
        const [w, t] = [big * X, big * Y];
        const right = h(31) < 0.5 === !(i % 2);
        const x = right ? cols - (0.05 + 0.1 * h(32, i)) * X - w : (0.05 + 0.1 * h(32, i)) * X;
        const y = (i === 0 ? (h(3) < 0.62 ? 0.05 : 0.95 - big) : 0.2 + 0.5 * h(33, i)) * Y;
        const kind = h(34, i) < 0.4 ? 'thorn' : 'star';
        lay(this.star(ink, kind === 'thorn' ? 12 : h(35, i) < 0.5 ? 4 : 8, w, t, kind), x, y, 30 + i);
      });
    // a bar code that crawls, and a block of dots
    put(0.25, () => {
      const [w, t] = [Math.round((0.2 + 0.16 * h(40)) * X), Math.round((0.035 + 0.03 * h(41)) * Y)];
      const x = Math.round(h(42) < 0.5 ? 0.04 * X : cols - 0.04 * X - w);
      const y = Math.round((h(3) < 0.62 ? 0.8 - 0.05 * h(43) : 0.2 + 0.04 * h(43)) * Y);
      ctx.fillStyle = ink;
      const bar = (c) => c < w && this.hash(seed, index, n, Math.floor((c + state.crawl) / 2), 44) < 0.52;
      for (let c = 0, from = -1; c <= w; c++) {
        if (bar(c)) {
          if (from < 0) from = c;
        } else if (from >= 0) {
          ctx.fillRect(x + from, y, c - from, t);
          from = -1;
        }
      }
    });
    put(0.6, () => {
      const [w, t] = [Math.round(0.16 * X), Math.round(0.12 * Y)];
      const right = h(50) < 0.5;
      const x = right ? cols - w : 0;
      const y = Math.round((0.12 + 0.6 * h(51)) * Y);
      const block = this.sprite(`${ink} dots ${w} ${t} ${right}`, w, t, (dots) => {
        for (let r = 0; r < t; r++)
          for (let c = 0; c < w; c++)
            if (this.BAYER[(r & 3) * 4 + (c & 3)] / 256 < (right ? c / w : 1 - c / w) * 0.95) dots.fillRect(c, r, 1, 1); // prettier-ignore
      });
      ctx.drawImage(block, x, y);
    });
    // small print along the edges
    for (let i = 0; g.text && i < 5; i++)
      put(0.05 + i * 0.19, () => {
        const label = this.small(ink, this.LABELS[Math.floor(h(60, i) * this.LABELS.length)]);
        const along = h(61, i);
        const [x, y] = [
          [0.03 + along * 0.8, 0.018],
          [0.03 + along * 0.8, 0.965],
          [0.02, 0.1 + along * 0.8],
          [0.88, 0.1 + along * 0.8],
        ][i % 4];
        ctx.drawImage(label, clamp(Math.round(x * cols), 2, cols - label.width - 2), Math.round(clamp(y * Y, 2, Y - 7))); // prettier-ignore
      });
    items.sort((a, b) => a[0] - b[0]);
    const many = Math.max(1, Math.round(items.length * g.signs));
    items.slice(0, many).forEach(([, draw], i) => {
      if (state.shown < 0.4 * h(70, i)) return; // they come one after another
      draw();
    });
  },

  /* a thin red line round the outside, with a thorn star running along it: round each screen, or round them all */
  drawLine(ctx, cols, rows, screen, hub, state, g) {
    if (!(g.signs > 0)) return;
    const { t, r, b, l } = screen.sides;
    const X = cols / screen.aspect;
    const [mx, my] = [Math.round(0.018 * X), Math.round(0.018 * rows)];
    const [x0, x1] = [l ? mx : 0, r ? cols - 1 - mx : cols - 1];
    const [y0, y1] = [t ? my : 0, b ? rows - 1 - my : rows - 1];
    ctx.fillStyle = g.ink;
    if (t) ctx.fillRect(x0, y0, x1 - x0 + 1, 1);
    if (b) ctx.fillRect(x0, y1, x1 - x0 + 1, 1);
    if (l) ctx.fillRect(x0, y0, 1, y1 - y0 + 1);
    if (r) ctx.fillRect(x1, y0, 1, y1 - y0 + 1);
    // where the ray at this angle from the hub leaves this screen, on a side that is an outer one
    const a = state.lap * Math.PI * 2 - Math.PI / 2;
    const [ux, uy] = [Math.cos(a), Math.sin(a)];
    const at = (x, y) => [
      ((x - screen.cx) / screen.w + 0.5) * cols,
      ((y - screen.cy) / screen.h + 0.5) * rows,
    ];
    const [left, right] = [screen.cx - screen.w / 2, screen.cx + screen.w / 2];
    const [above, below] = [screen.cy - screen.h / 2, screen.cy + screen.h / 2];
    const hit = [];
    if (l || r) {
      const x = ux > 0 ? right : left;
      const y = hub[1] + ((x - hub[0]) / ux) * uy;
      if ((ux > 0 ? r : l) && (x - hub[0]) / ux > 0 && y >= above && y <= below) hit.push(at(x, y));
    }
    if (t || b) {
      const y = uy > 0 ? below : above;
      const x = hub[0] + ((y - hub[1]) / uy) * ux;
      if ((uy > 0 ? b : t) && (y - hub[1]) / uy > 0 && x >= left && x <= right) hit.push(at(x, y));
    }
    for (const [x, y] of hit) {
      const star = this.star(g.ink, 8, 0.1 * X, 0.1 * rows, 'star');
      ctx.drawImage(star, Math.round(clamp(x, x0, x1) - star.width / 2), Math.round(clamp(y, y0, y1) - star.height / 2)); // prettier-ignore
    }
  },

  /* a screen's picture now → its canvas */
  picture(g, screen, hub, state) {
    const { cols, rows } = this.size(screen, g.dots);
    const { t, r, b, l } = screen.sides;
    const { corners } = screen;
    const kept = (this.canvases[screen.index] ||= { canvas: new OffscreenCanvas(1, 1), key: '' });
    Compositor.use(kept.canvas);
    const key = JSON.stringify([cols, rows, screen.aspect, screen.sides, corners, hub, state, g]);
    if (kept.key === key && kept.canvas.width === cols) return kept.canvas;
    kept.key = key;
    sizeCanvas(kept.canvas, cols, rows);
    const wide = Math.ceil(cols / 2);
    const middle = (screen.aspect * wide) / cols;
    const half = (side, topCorner, bottomCorner) => {
      const form = { side, top: t, bottom: b, topCorner, bottomCorner };
      const seed = Math.floor(this.hash(g.seed, screen.index, 7) * 1e9);
      const made = this.half(wide, rows, middle, form, g.reach, seed);
      return made;
    };
    const halves = [half(l, corners.tl, corners.bl), half(r, corners.tr, corners.br)];
    const ctx = kept.canvas.getContext('2d', { willReadFrequently: true });
    const image = new ImageData(cols, rows);
    this.compose(new Uint32Array(image.data.buffer), cols, rows, halves, state, g);
    ctx.putImageData(image, 0, 0);
    this.flames(ctx, cols, rows, halves, state, g, screen.index);
    this.drawSigns(ctx, cols, rows, screen, state, g);
    this.drawLine(ctx, cols, rows, screen, hub, state, g);
    return kept.canvas;
  },

  /* `light` (cell → 0–1): how much of it each screen shows (Borders) */
  draw(ctx, project, layout, time, light = () => 1) {
    if (!this.on(project)) return;
    const g = project.gothic;
    const screens = this.screens(project, layout);
    if (!screens.length) return;
    const state = this.state(project, time);
    const hub = Wall.hub(screens.map(({ cx, cy, w, h }) => ({ x: cx - w / 2, y: cy - h / 2, w, h })));
    const scale = Math.abs(ctx.getTransform().a) || 1;
    ctx.save();
    for (const screen of screens) {
      const alpha = light(screen.index);
      if (!(alpha > 0)) continue;
      const from = g.round === 'whole' ? [hub.x + hub.w / 2, hub.y + hub.h / 2] : [screen.cx, screen.cy];
      const canvas = this.picture(g, screen, from, state);
      const crop = { sx: 0, sy: 0, sw: canvas.width, sh: canvas.height };
      // sharp dots where each is a whole number of pixels, evened out where it isn't (a smaller preview)
      const dot = (screen.rect.h * scale) / (screen.rotate % 180 ? canvas.width : canvas.height);
      ctx.imageSmoothingEnabled = Math.abs(dot - Math.round(dot)) > 0.01 || dot < 1;
      Matrix.drawMember(ctx, canvas, crop, screen.rect, screen.rotate, alpha);
    }
    ctx.restore();
  },
};
