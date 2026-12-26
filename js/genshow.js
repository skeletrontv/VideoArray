/* genshow.js: the Maps style's animated survey: camera moves in steps on the beats, focus pulls from big pixels to
 * sharp, a grid that picks an area, and that area's data on displays like a hi-fi's and a tape recorder's.
 *
 * Defines: GEN_PLAYS, GEN_DISPLAYS, GEN_SCREENS, GEN_TRIGGERS, GEN_UNHEARD, GEN_SOURCES, GenShow, ShowPen
 *
 * A cycle is eight steps (STEPS) of `gen.pace` beats each: find a sector, lay a grid over it and pick a square, zoom
 * in, focus, read it, turn round it, track along it, and back out. `GenShow.at(gen, state, land, …)` is the whole of
 * it at a moment, a function of the recipe and `state.flow` (beats, with the part of the beat gone by: see
 * Generators.state), so a render matches the preview and any moment can be drawn first. What is random (which peak,
 * which square, which way round) is hashed from the seed and the cycle's number.
 *
 * GenMaps.paint hands over to `GenShow.paint` when gen.play is 'survey'. The map is drawn by the same shaders
 * (GenMaps.view takes the camera from `state.cam`); big pixels are the same map worked out smaller and scaled up
 * (Generators.paintPicture's `state.block`), so a focus pull costs less than a sharp picture. Everything goes into one
 * scratch canvas, gets its glow, and is copied into the cell. Displays are functions on SET (name → draw(pen, box, s)):
 * each shows its unlit segments faintly, like the real thing, and the numbers of the area under the cursor.
 */
'use strict';

const GEN_PLAYS = {
  drift: 'On the beat',
  survey: 'Survey',
  scroll: 'Endless scroll',
  seek: 'Zoom in on targets',
  journey: 'Journey',
  city: 'City rises',
};
const GEN_DISPLAYS = { vfd: 'Hi-fi', deck: 'Tape', mix: 'Mix' };
const GEN_SCREENS = { both: 'Both', data: 'Data', mix: 'Mix' };

/* what the sound can set off, and what in the sound does it (Sound.lastHit) */
const GEN_TRIGGERS = {
  onZoom: 'Zoom in',
  onMove: 'Move',
  onTurn: 'Turn',
  onPixels: 'Pixelate',
  onStrobe: 'Strobe',
  onPick: 'Pick square',
  onData: 'Open data',
  onPing: 'Radar ping',
  onCity: 'Buildings',
  // (the callouts': GenCalls)
  onCall: 'Next one',
  onCallFlicker: 'Flicker',
  onCallDigits: 'Scramble',
  onCallSize: 'Grow',
};
/* …those that still go on with nothing to listen to, on 120 beats a minute: they pick what is shown. The others shake it. */
const GEN_UNHEARD = ['onPick', 'onData', 'onPing', 'onCall'];
const GEN_SOURCES = { off: 'Off', beat: 'Beats', bass: 'Bass hits', mid: 'Mid hits', high: 'High hits' };

const GenShow = {
  STEPS: ['FIND', 'GRID', 'ZOOM', 'FOCUS', 'READ', 'TURN', 'TRACK', 'BACK'],
  GRID: 6, //     squares down the map
  CLOSE: 5, //    how much closer it gets
  TALLEST: { height: 0.52, reels: 0.56, needles: 0.42, compass: 0.5, counter: 0.3 }, // of their width
  GHOST: 0.13, // how bright an unlit segment is

  /* a colour `k` of the way from a (#hex) to b (rgb(…)) */
  mixed(a, b, k) {
    const read = (css) =>
      css[0] === '#' ? GenShapes.rgb(css).map((v) => v * 255) : css.match(/[\d.]+/g).map(Number);
    const [from, to] = [read(a), read(b)];
    return `rgb(${from.map((v, i) => Math.round(v + (to[i] - v) * k))})`;
  },

  hash(seed, n, salt) {
    return seededRandom((seed * 131 + n * 7919 + salt * 104729) >>> 0)();
  },
  ease: (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2),
  out: (p) => 1 - (1 - clamp(p, 0, 1)) ** 3,
  /* 0–1, starting and stopping without a jerk */
  smooth(k) {
    const p = clamp(k, 0, 1);
    return p * p * p * (p * (p * 6 - 15) + 10);
  },
  /* how far in the camera is, `k` (0–1) of the way through zooming in: four jumps on the beats, each settling; one even
     move where there is nothing to listen to (gen.even: Generators.silent) */
  closer(k, gen) {
    if (k >= 1) return 1;
    if (gen.even) return this.ease(k);
    return (Math.floor(k * 4) + this.out(((k * 4) % 1) * 1.6)) / 4;
  },
  mix: (a, b, k) => a + (b - a) * k,

  /* ── the sequence ── */

  /* what cycle `n` looks at: the summit (or the crater), the square of the grid it is in, which way it turns */
  target(land, seed, n, close, side, reach, among = null, gen = {}) {
    const peaks = among || (land.real ? this.within(land) : land.peaks);
    n = GenLoop.wrap(n);
    const hash = (salt) => this.hash(seed, n, salt);
    const spots = land.crater && !among ? [land.rim, land.crater, ...peaks] : peaks;
    // never the last one again
    const pick = (k) => Math.floor(this.hash(seed, k, 1) * spots.length);
    let i = pick(n);
    if (i === pick(GenLoop.wrap(n - 1)))
      i = (i + 1 + Math.floor(hash(2) * (spots.length - 1))) % spots.length;
    // (a list goes in its order; too near a real land's edge there's no going close)
    const next = land.listed && PlaceLists.turn(land, n);
    const listed = next && Math.min(next.x, next.y, 1 - next.x, 1 - next.y) > 0.08 ? next : null;
    const spot = (gen.sites && gen.sites(n)) || listed || spots[i] || { x: 0.5, y: 0.5 }; // (GenLink's, when linked)
    const turn = (hash(5) < 0.5 ? -1 : 1) * [0.5, 0.75, 1, 1.5][Math.floor(hash(6) * 4)] * (Math.PI / 2);
    const trackFirst = hash(11) < 0.4;
    // which square of the grid it falls in; a real place ends, so there the grid stays inside it
    const square = (at, wanted, edge) => {
      if (!land.real) return wanted;
      return Math.round((at - clamp(at - (wanted + 0.5) * side, edge, 1 - edge)) / side - 0.5);
    };
    return {
      x: spot.x,
      y: spot.y,
      name: spot.name || '',
      column: square(spot.x, Math.floor(hash(3) * 6) - 3, reach[0]),
      row: square(spot.y, Math.floor(hash(4) * 4) - 2, reach[1]),
      turn,
      trackFirst,
      ...this.along(land, spot, close, trackFirst ? 0 : turn, [
        (0.7 + 0.5 * hash(8)) * (hash(7) < 0.5 ? -1 : 1),
        0.5 + 0.5 * hash(10),
      ]),
    };
  },

  /* a real place's names it can get close to without leaving it */
  within(land) {
    land.within ||= land.peaks.filter(({ x, y }) => Math.min(x, y, 1 - x, 1 - y) > 0.08);
    return land.within;
  },

  /* Where to track to, along the picture's sides as they lie by then: where the ground is highest, never out over
     the open sea. → { along, up }: the two legs as [east, north], in close views */
  along(land, spot, close, angle, [far, high]) {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const ways = [1, -1].flatMap((a) =>
      [1, -1].map((b) => ({ along: [c * a * far, s * a * far], up: [-s * b * high, c * b * high] }))
    );
    const ends = ({ along, up }) => {
      const x = spot.x + (along[0] + up[0]) * close;
      const y = spot.y + (along[1] + up[1]) * close;
      if (!land.real) return GenMaps.height(land, x, y);
      const out = Math.max(0, close / 2 - Math.min(x, y, 1 - x, 1 - y));
      return GenMaps.height(land, x, y) - (GenMaps.wet(land, x, y) ? 1 : 0) - out * 50;
    };
    return ways.reduce((a, b) => (ends(b) > ends(a) ? b : a));
  },

  /* The survey at `flow` beats → { n (cycle), step (its name), p (0–1 through it), b (beats into it), spot, wide /
     close (spans), cell (a square's side on the land), cam: { x, y, span, spin }, block (0–1: how big the pixels) }. */
  moment(land, seed, flow, pace, wide, close, square, aspect = [1, 1], gen = {}) {
    const whole = Math.max(0, flow) / pace;
    const n = Math.floor(whole / 8);
    const index = Math.floor(whole) % 8;
    const p = whole % 1;
    const reach = aspect.map((a) => Math.min(0.5, (wide * a) / 2));
    const spot = this.target(land, seed, n, close, square * wide, reach, null, gen);
    const last = this.target(land, seed, n - 1, close, square * wide, reach, null, gen);
    const at = (i) => clamp(whole - n * 8 - i, 0, 1); // how much of step i is done
    const side = square * wide;
    const { ease, out } = this;
    // the sector: its middle is where the grid puts the target in its square
    const sector = { x: -(spot.column + 0.5) * side, y: -(spot.row + 0.5) * side };
    const from = { x: GenMaps.wrap(last.x - spot.x, land), y: GenMaps.wrap(last.y - spot.y, land) };
    // like a plotter: along first, then up or down (all from the target, so nothing jumps where the land repeats)
    const find = at(0);
    let x = this.mix(from.x, sector.x, ease(clamp(find * 1.8, 0, 1)));
    let y = this.mix(from.y, sector.y, ease(clamp(find * 1.8 - 0.8, 0, 1)));
    const zoom = this.closer(at(2), gen);
    const home = (gen.even ? ease : out)(clamp(at(2) * 1.7, 0, 1));
    x *= 1 - home;
    y *= 1 - home;
    const [turning, tracking] = spot.trackFirst ? [at(6), at(5)] : [at(5), at(6)];
    const back = at(7);
    let spin = spot.turn * ease(turning);
    const along = ease(clamp(tracking * 2, 0, 1)) * (1 - ease(back));
    const up = ease(clamp(tracking * 2 - 1, 0, 1)) * (1 - ease(back));
    x += (spot.along[0] * along + spot.up[0] * up) * close;
    y += (spot.along[1] * along + spot.up[1] * up) * close;
    spin *= 1 - ease(back);
    const near = zoom * (1 - ease(back));
    const span = wide * (close / wide) ** near * (1 - 0.1 * at(4) * (1 - back));
    if (land.real) {
      // not past its edges
      const [rx, ry] = aspect.map((a) => Math.min(0.5, (span * a) / 2));
      x = clamp(spot.x + x, rx, 1 - rx) - spot.x;
      y = clamp(spot.y + y, ry, 1 - ry) - spot.y;
    }
    // big pixels: more with each jump in, fewer with each beat of the focus, a moment of them on the way out
    const sharper = Math.floor(at(3) * 8) / 8;
    let block = index === 2 ? Math.floor(at(2) * 4 + 1) / 4 : index === 3 ? 1 - sharper : 0;
    if (gen.even && (index === 2 || index === 3)) block = index === 2 ? p : 1 - p;
    if (index === 7) block = Math.max(0, 0.7 - Math.floor(p * 10) / 6);
    let step = this.STEPS[index];
    if (spot.trackFirst && index === 5) step = 'TRACK';
    if (spot.trackFirst && index === 6) step = 'TURN';
    return {
      n,
      index,
      step,
      p,
      b: p * pace,
      pace,
      spot,
      side,
      sector,
      wide,
      cam: { x: spot.x + x, y: spot.y + y, span, spin },
      block,
      magnified: wide / span,
    };
  },

  /* what works out the camera for a recipe's movement: each has a `moment` */
  mover: (gen) =>
    ({ journey: GenJourney, city: GenWire, scroll: GenScroll, seek: GenSeek })[gen.play] || GenShow,

  /* the camera as the sound pushes it: closer for a moment, or off to one side or round until the next hit */
  pushed(cam, gen, state, land, aspect, slices) {
    const { onZoom, onMove, onTurn } = state.hits;
    const { punch } = gen;
    const own = state.uOwn;
    const swing = ([index, since], salt) => {
      const to = (n) => this.hash(own, n, salt) - 0.5;
      return this.mix(to(index - 1), to(index), this.out(since / 0.4)) * punch;
    };
    if (onZoom) cam.span *= 1 - 0.45 * punch * Math.exp(-onZoom[1] / 0.22);
    if (onMove) {
      cam.x += swing(onMove, 91) * cam.span * 0.8;
      cam.y += swing(onMove, 92) * cam.span * 0.6;
    }
    if (onTurn) cam.spin += swing(onTurn, 93) * 1.6;
    if (!land.real) return;
    const [rx, ry] = aspect.map((a) => Math.min(0.5, (cam.span * a) / 2));
    if (slices) return;
    cam.x = clamp(cam.x, rx, 1 - rx);
    cam.y = clamp(cam.y, ry, 1 - ry);
  },

  /* where the sound's own square is on the map (0–1 each way), and how far it has come from the last one */
  picked([index, since], own) {
    const at = (n) => [0.2 + 0.6 * this.hash(own, n, 94), 0.22 + 0.5 * this.hash(own, n, 95)];
    return { at: at(index), last: at(index - 1), k: this.out(since / 0.15) };
  },

  /* The area whose numbers show in half beat `half`: the grid's squares one after the other, then the target. */
  area(land, seed, half, pace, wide, close, square, aspect, gen) {
    const m = this.mover(gen).moment(land, seed, half / 2, pace, wide, close, square, aspect, gen);
    if (m.stage && m.stage !== 'map') return { x: m.spot.x, y: m.spot.y, side: m.side };
    if (['FIND', 'TRACK', 'SCROLL'].includes(m.step)) return { x: m.cam.x, y: m.cam.y, side: m.side };
    const { x, y } = m.spot;
    if (m.step !== 'GRID' || m.p >= 0.7) return { x, y, side: m.side };
    const column = Math.floor(this.hash(seed, half, 21) * 8) - 4 - m.spot.column;
    const row = Math.floor(this.hash(seed, half, 22) * 6) - 3 - m.spot.row;
    return { x: x + column * m.side, y: y + row * m.side, side: m.side, column, row };
  },

  /* What `scene` will need of the land at a moment, made as far as it goes before `over()` → is it all there? (Ahead) */
  getReady(gen, state, rect, over) {
    const { map, size } = this.layout(gen, state, rect);
    const shot = this.shot(gen, state, state.flow, map || { w: 16, h: 9 }, size);
    const { land, seed, m, frame } = shot;
    gen = shot.gen;
    if (over()) return false;
    if (gen.play === 'city' || m.stage === 'city') {
      const model = GenCity.of(land, m.spot, seed, gen.play === 'city');
      if (over()) return false;
      if (gen.play === 'city' || gen.traffic > 0) GenTraffic.routes(model);
      if (over()) return false;
      if (gen.ground === 'lines') GenCity.lines(model);
      if (over()) return false;
    }
    if (land.city && GenSeek.on(gen)) CityMap.begin(land, GenSeek.target(land, seed, m.n));
    if (gen.lettering === 'off') return true;
    const { wide, close, square, aspect } = frame;
    for (const k of [0, 1]) {
      const half = Math.floor(state.flow * 2) + k;
      this.measure(land, this.area(land, seed, half, gen.pace, wide, close, square, aspect, gen));
      if (over()) return false;
    }
    return true;
  },

  /* the numbers of a square of the land (kept with it) */
  measure(land, { x, y, side }) {
    const key = [x, y, side].map((v) => Math.round(v * 2000)).join();
    if (!land.areasRead) land.areasRead = new Map();
    let out = land.areasRead.get(key);
    if (out) return out;
    const N = 20;
    const heights = [];
    const bands = new Array(16).fill(0);
    const ways = new Array(12).fill(0);
    let slope = 0;
    let wet = 0;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const px = x + ((i + 0.5) / N - 0.5) * side;
        const py = y + ((j + 0.5) / N - 0.5) * side;
        const h = GenMaps.height(land, px, py);
        const e = side / N;
        const gx = (GenMaps.height(land, px + e, py) - h) / e;
        const gy = (GenMaps.height(land, px, py + e) - h) / e;
        heights.push(h);
        slope += Math.hypot(gx, gy);
        if (GenMaps.wet(land, px, py, h)) wet++;
        ways[Math.floor((Math.atan2(gy, gx) / (2 * Math.PI) + 1) * 12) % 12] += Math.hypot(gx, gy);
      }
    const middle = GenMaps.height(land, x, y);
    const low = Math.min(middle, ...heights);
    const high = Math.max(middle, ...heights);
    for (const h of heights) bands[Math.min(15, Math.floor(((h - low) / (high - low || 1)) * 16))]++;
    const scaled = (list) => {
      const most = Math.max(...list, 1e-6);
      return list.map((v) => v / most);
    };
    const line = (dx, dy) =>
      Array.from({ length: 64 }, (_, i) => {
        const at = ((i + 0.5) / 64 - 0.5) * side * 2;
        return clamp((GenMaps.height(land, x + at * dx, y + at * dy) - low) / (high - low || 1), 0, 1);
      });
    out = {
      height: Math.max(0, GenMaps.metres(land, middle)),
      low: Math.max(0, GenMaps.metres(land, low)),
      high: Math.max(0, GenMaps.metres(land, high)),
      slope: clamp(slope / heights.length / 6, 0, 1),
      relief: clamp((high - low) * 1.6, 0, 1),
      wet: wet / heights.length,
      bands: scaled(bands),
      ways: scaled(ways),
      east: line(1, 0),
      north: line(0, 1),
    };
    if (land.real) Object.assign(out, Places.counts(land, x, y, side));
    // a flat piece of town says more by its buildings than by its heights
    out.town = land.built && out.built > 1 && out.high - out.low < 25 ? 1 : 0;
    if (out.town) out.bands = scaled(Places.across(land, x, y, side, 16));
    if (land.areasRead.size > 200) land.areasRead.clear();
    land.areasRead.set(key, out);
    return out;
  },
  between(a, b, k) {
    const out = {};
    for (const key of Object.keys(b))
      out[key] = Array.isArray(b[key])
        ? b[key].map((v, i) => this.mix(a[key][i], v, k))
        : this.mix(a[key], b[key], k);
    return out;
  },

  /* ── the picture ── */

  scratch: null,
  small: null,
  canvas(which, w, h) {
    let ctx = this[which];
    if (!ctx) {
      const canvas = new OffscreenCanvas(w, h);
      ctx = this[which] = canvas.getContext('2d');
    }
    if (ctx.canvas.width < w || ctx.canvas.height < h) {
      ctx.canvas.width = Math.max(ctx.canvas.width, w);
      ctx.canvas.height = Math.max(ctx.canvas.height, h);
    }
    return ctx;
  },

  /* A cell: `draw(ctx, box, state)` draws the map into a box of ctx (Generators.paintPicture). */
  paint(ctx, rect, gen, state, draw) {
    if (gen.lettering !== 'off' || GenField.on(gen) || (gen.finish === 'ascii' && gen.chars === 'map'))
      GenMaps.loadFont();
    const m = ctx.getTransform();
    const scale = Math.hypot(m.a, m.b);
    const w = clamp(Math.ceil(rect.w * scale), 1, 4096);
    const h = clamp(Math.ceil(rect.h * scale), 1, 4096);
    const own = this.canvas('scratch', w, h);
    own.setTransform(1, 0, 0, 1, 0, 0);
    own.globalAlpha = 1;
    own.globalCompositeOperation = 'source-over';
    own.fillStyle = gen.back;
    own.fillRect(0, 0, w, h);
    own.setTransform(w / rect.w, 0, 0, h / rect.h, 0, 0);
    own.save();
    this.scene(own, { x: 0, y: 0, w: rect.w, h: rect.h }, gen, state, draw);
    own.restore();
    if (gen.glow > 0 && !Compositor.light && !GenMaps.bright(gen.back)) this.glow(own, w, h, gen.glow);
    ctx.drawImage(own.canvas, 0, 0, w, h, rect.x, rect.y, rect.w, rect.h);
  },

  /* light spilling from what's bright: the picture an eighth the size, laid over itself */
  glow(ctx, w, h, amount) {
    const sw = Math.max(1, Math.round(w / 4));
    const sh = Math.max(1, Math.round(h / 4));
    const small = this.canvas('small', sw, sh);
    small.globalCompositeOperation = 'copy';
    small.imageSmoothingQuality = 'medium';
    small.drawImage(ctx.canvas, 0, 0, w, h, 0, 0, sw, sh);
    const hw = Math.max(1, sw >> 1);
    const hh = Math.max(1, sh >> 1);
    small.globalCompositeOperation = 'source-over';
    small.drawImage(small.canvas, 0, 0, sw, sh, 0, 0, hw, hh);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = amount * 0.7;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(small.canvas, 0, 0, hw, hh, 0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  },

  /* a map's widest view (`wide`) and closest, a square of the grid as a share of it, and the picture's shape */
  views(gen, state, box) {
    const { span } = GenMaps.view({ ...gen, play: 'drift' }, state, box.w, box.h);
    const slices = Object.keys(GEN_MAPS)[state.uPattern] === 'slices';
    const short = Math.min(box.w, box.h);
    return {
      wide: span,
      close: span / (slices ? 2.4 : this.CLOSE),
      square: slices ? 0.25 : 1 / this.GRID,
      aspect: slices ? [1, 1] : [box.w / short, box.h / short],
      slices,
    };
  },

  /* What the recipe shows at `flow` beats → { gen, state, land, seed, m (the moment), frame, its (the state its map is
     drawn with), cam, block }. */
  shot(gen, state, flow, box, size) {
    const kind = Object.keys(GEN_MAPS)[state.uPattern];
    if (gen.play === 'scroll') gen = { ...gen, flying: kind === 'flight' };
    // (a city rises out of a map seen from straight above)
    // (…and a zoom-in map is one)
    if (['city', 'seek'].includes(gen.play) && ['slices', 'flight'].includes(kind))
      state = { ...state, uPattern: Object.keys(GEN_MAPS).indexOf('contour') };
    const land = GenMaps.land(gen);
    const seed = state.uOwn;
    const frame = this.views(gen, state, box);
    const { wide, close, square, aspect, slices } = frame;
    const m = GenCalls.leads(gen, state) // hits run the survey
      ? GenCalls.moment(land, seed, state.calls, gen.callCount, gen.pace, wide, close, square, aspect, gen)
      : this.mover(gen).moment(land, seed, flow, gen.pace, wide, close, square, aspect, gen);
    const cam = { ...m.cam };
    // knocked a little by the beats when it is close
    const kick =
      (gen.play === 'seek' ? 0 : state.uPulse) * 0.012 * cam.span * gen.strobe * (m.magnified - 1) * 0.3;
    cam.x += kick * (this.hash(seed, state.uSeed, 31) - 0.5);
    cam.y += kick * (this.hash(seed, state.uSeed, 32) - 0.5);
    this.pushed(cam, gen, state, land, aspect, slices);
    // how big its pixels are, in output pixels, whole ones
    const biggest = Math.min(box.w, box.h) * 0.055 * gen.focus;
    const hit = state.hits.onPixels;
    // (in steps, like the survey's own)
    const rough = hit ? gen.punch * Math.max(0, 1 - Math.floor(hit[1] / 0.07) / 8) : 0;
    const coarse = Math.max(m.block, rough);
    const block = coarse > 0 && biggest >= 2 ? Math.max(1, Math.round(biggest * coarse ** 1.5)) : 1;
    // (a fly-over's net lies on the land, so it needs the way come; over a real place it goes on over its mirror image)
    const low = kind === 'flight' ? { low: !!cam.low, far: [cam.x, cam.y] } : null;
    const lap = low && land.real ? 2 : 1;
    const its = {
      ...state,
      small: size === 'full' ? 0 : 1,
      cam: { x: mod(cam.x, lap), y: mod(cam.y, lap), span: cam.span, spin: cam.spin, pick: cam.pick, ...low },
      closer: m.magnified,
      smooth: GenSeek.on(gen),
      high: Math.min(box.w, box.h),
      block,
    };
    return { gen, state, land, seed, m, frame, its, cam, block };
  },

  /* What was there before, while one picture takes over from another (gen.change): { shot, k (0–1), n, moved (to
     somewhere else, not only another kind of map) }, or null. */
  before(gen, state, now, box, size) {
    if (gen.change === 'cut') return null;
    const long = GenChange.length(gen);
    const { m } = now;
    const { flow } = state;
    // a journey's next stage, or the next place of a tour
    let into = 99;
    let from = gen;
    let n = 0;
    if (gen.earlier) {
      // linked to another (GenLink)
      if (gen.since >= long || state.flow - gen.since < 1) return null;
      const old = gen.earlier();
      if (!GenMaps.land(old.gen)) return null;
      const shot = this.shot(old.gen, old.state, old.state.flow, box, size);
      return { shot, k: gen.since / long, n: m.n, moved: true };
    }
    if (gen.play === 'journey') {
      const start = Object.keys(GenJourney.STAGES).map(Number).findLast((step) => step <= m.j); // prettier-ignore
      into = (m.whole - start) * gen.pace;
      n = m.n * 10 + start;
    } else if (gen.play === 'city') {
      // (from its map to its model it changes by itself)
      n = m.n;
      into = m.whole * gen.pace;
    } else if (gen.tour) ({ n, into } = GenTour.moved(gen.tour, flow));
    if (n > 0 && into < long && flow - into > 0.01) {
      if (gen.tour) from = GenTour.at(gen.tour, GenTour.cycle(gen, flow - into - 0.01).n);
      if (GenMaps.land(from))
        return {
          shot: this.shot(from, state, flow - into - 0.001, box, size),
          k: into / long,
          n,
          moved: true,
        };
    }
    // the kind of map changed by itself
    if ((m.stage || 'map') !== 'map' || state.was === undefined || state.was === state.uPattern) return null;
    if (state.turned >= long) return null;
    const old = this.shot(gen, { ...state, uPattern: state.was }, flow, box, size);
    return { shot: old, k: state.turned / long, n: state.turns };
  },

  scene(ctx, rect, gen, state, draw) {
    const plan = this.layout(gen, state, rect);
    const { size, t } = plan;
    const box = plan.map || { w: 16, h: 9 };
    const shot = this.shot(gen, state, state.flow, box, size);
    const { land, seed, m, its, cam, block } = shot;
    const { wide, close, square, aspect, slices } = shot.frame;
    gen = shot.gen;
    const { flow, uTime } = state;
    const led = GenCalls.leads(gen, state);
    const stage = m.stage || 'map';
    const stops = GenShapes.stops(gen);
    const css = (at) => `rgb(${stops.slice(at * 3, at * 3 + 3).map((v) => Math.round(v * 255))})`;
    const pen = new ShowPen(ctx, css(0), gen.back, Math.max(t, 1), state);
    pen.accent = css(3);
    pen.strobing = gen.strobe;
    let arriving = false; // (no lettering yet for what isn't there)
    if (plan.map) {
      const show = (one) => (at) =>
        one.m.lens
          ? GenLens.picture(pen, at, one, draw)
          : GenJourney.picture(pen, at, { ...one.m, stage: one.m.stage || 'map' }, one, draw);
      const old = this.before(gen, state, shot, box, size);
      arriving = !!old && old.moved && old.k < 0.55;
      if (old) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(plan.map.x, plan.map.y, plan.map.w, plan.map.h);
        ctx.clip();
        GenChange.paint(
          pen,
          plan.map,
          GenChange.kind(gen, seed, old.n),
          old.k,
          old.n,
          show(old.shot),
          show(shot)
        );
        ctx.restore();
      } else show(shot)(plan.map);
      if (state.uBlack || state.uWhite > 0.5) return;
    }
    const field = GenField.on(gen);
    if ((gen.lettering === 'off' && !field) || GenMaps.font !== 'ready') return;

    const half = Math.floor(flow * 2);
    let where = [half - 1, half].map((k) =>
      this.area(land, seed, Math.max(0, k), gen.pace, wide, close, square, aspect, gen)
    );
    let fresh = this.out((flow * 2 - half) * 1.8);
    if (led) {
      where = [m.spot, m.spot].map(({ x, y }) => ({ x, y, side: m.side }));
      fresh = 1;
    }
    const pick = state.hits.onPick && !slices ? this.picked(state.hits.onPick, seed) : null;
    if (pick) {
      // the displays read the sound's square
      const view = GenMaps.view(gen, its, box.w, box.h);
      const frame = { x: 0, y: 0, w: box.w, h: box.h };
      const side = cam.span * 0.2;
      const snap = (v) => (Math.round((v / side) * 6) / 6) * side; // (moving by small steps, so it's measured less)
      where = [pick.last, pick.at].map(([px, py]) => {
        const spot = GenMaps.under(view, frame, px * box.w, py * box.h);
        return { x: snap(spot.x), y: snap(spot.y), side };
      });
      fresh = pick.k;
    }
    // the callouts; while a hunt is on, the displays read each as it comes
    const looks = (at) =>
      this.mover(gen).moment(land, seed, Math.max(0, at), gen.pace, wide, close, square, aspect, gen).cam;
    looks.box = { x: 0, y: 0, w: box.w, h: box.h };
    const calling = { ...m, land, seed, flow, gen, state, slices };
    const calls =
      stage === 'map' && gen.play !== 'seek'
        ? GenCalls.up(pen, box, calling, size, looks)
        : { list: [], left: 0 };
    if (gen.play === 'scroll' && !field) {
      const seen = GenMaps.view(gen, its, box.w, box.h);
      calls.tracked = gen.marks ? GenScroll.tracked(land, gen, { cam }, seen, looks.box) : [];
      calls.list = GenScroll.calls(calls.tracked, land, looks.box, size === 'little' ? 2 : gen.callCount);
    }
    if (calls.left > 1 && !pick) {
      const come = calls.list.filter(({ age, gone }) => age >= 0 && gone < 0).slice(-2);
      where = come.map(({ site }) => ({ x: site.x, y: site.y, side: m.side }));
      fresh = this.out(come[1].age / 0.6);
    }
    const [before, now] = where.map((area) => this.measure(land, area));
    const s = {
      ...m,
      gen,
      state,
      land,
      flow,
      seed,
      block,
      slices,
      cam: its.cam,
      raw: cam,
      its,
      views: shot.frame,
      area: where[1],
      data: this.between(before, now, fresh),
      pick,
      calls,
      title: (gen.title || land.name).toUpperCase(),
      tag: `TOPO/${String((seed % 99) + 1).padStart(2, '0')}`,
      blink: uTime % 1.1 < 0.55,
      // beats since the displays last came on: a new survey, the square picked, or read
      since:
        m.since !== undefined
          ? m.since
          : m.step === 'GRID' && m.p >= 0.7
            ? (m.p - 0.7) * gen.pace
            : ['FIND', 'READ'].includes(m.step)
              ? m.b
              : 99,
    };
    if (plan.map && !arriving) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(plan.map.x, plan.map.y, plan.map.w, plan.map.h);
      ctx.clip();
      if (stage === 'map') this.onMap(pen, GenMaps.view(gen, its, box.w, box.h), plan.map, s, size);
      else GenJourney.over(pen, plan.map, m, s, size);
      ctx.restore();
    }
    this.around(pen, plan, s);
  },

  /* Where things go: `map` (null: only data), `racks` ([box, display name] each), `head`, `foot`. */
  layout(gen, state, rect) {
    const { x, y, w, h } = rect;
    const short = Math.min(w, h);
    const size = short >= 480 ? 'full' : short >= 200 ? 'some' : 'little';
    const t = Math.round(
      size === 'full' ? clamp(short * 0.026, 15, 60) : Math.max(size === 'some' ? 15 : 10, short * 0.062)
    );
    const plan = { size, t, map: rect, racks: [] };
    const cycle = Math.floor(state.flow / gen.pace / 8);
    const deck = gen.display === 'mix' ? this.hash(state.uOwn, cycle, 41) < 0.5 : gen.display === 'deck';
    const onlyData = gen.screen === 'data' || (gen.screen === 'mix' && state.role < 0.5);
    if (gen.lettering !== 'full' || GenField.on(gen) || GenSeek.on(gen)) return plan;
    const gap = Math.round(t * 0.6);
    const stack = (box, names) => {
      const total = names.reduce((sum, [, share]) => sum + share, 0);
      const room = box.h - gap * (names.length - 1);
      let top = box.y;
      for (const [name, share] of names) {
        const tall = Math.round((room * share) / total);
        plan.racks.push([{ x: box.x, y: top, w: box.w, h: tall }, name]);
        top += tall + gap;
      }
    };
    const vfd = [
      ['height', 2.1],
      ['bands', 3.2],
      ['levels', 2.2],
      ['compass', 3],
    ];
    const tape = [
      ['reels', 3.1],
      ['counter', 1.3],
      ['needles', 2.5],
      ['wave', 1.9],
      ['levels', 1.9],
    ];
    if (onlyData) {
      plan.map = null;
      const inner = { x: x + gap, y: y + gap, w: w - gap * 2, h: h - gap * 2 };
      const all = deck
        ? ['reels', 'needles', 'wave', 'levels', 'counter', 'matrix']
        : ['height', 'bands', 'compass', 'levels', 'matrix', 'wave'];
      const from = Math.floor(this.hash(Math.floor(state.role * 1e6), 0, 42) * all.length);
      const name = (i) => all[(from + i) % all.length];
      if (size === 'little') plan.racks.push([inner, name(0)]);
      else if (size === 'some') {
        stack(inner, [
          [name(0), 2],
          [name(cycle % 2 ? 1 : 2), 1.3],
        ]);
      } else {
        const columns = w > h * 1.25 ? 3 : w > h * 0.7 ? 2 : 1;
        const cw = (inner.w - gap * (columns - 1)) / columns;
        const each = columns === 1 ? 4 : 2;
        for (let c = 0; c < columns; c++) {
          const names = Array.from({ length: each }, (_, r) => [
            all[(c * each + r) % 6],
            (c + r) % 2 ? 1 : 1.35,
          ]);
          stack({ x: inner.x + c * (cw + gap), y: inner.y, w: cw, h: inner.h }, names);
        }
      }
      return plan;
    }
    if (size === 'little') return plan;
    if (size === 'some') {
      // one display at a time, along the foot
      const names = deck ? ['reels', 'wave', 'needles', 'levels'] : ['bands', 'height', 'levels', 'wave'];
      const tall = Math.round(h * 0.34);
      const name = names[Math.floor(state.flow / gen.pace / 2) % 4];
      plan.map = { x, y, w, h: h - tall };
      plan.racks.push([{ x: x + gap, y: y + h - tall + gap, w: w - gap * 2, h: tall - gap * 2 }, name]);
      return plan;
    }
    plan.head = { x: x + gap, y: y + gap, w: w - gap * 2, h: Math.round(t * 1.9) };
    plan.foot = { ...plan.head, y: y + h - gap - Math.round(t * 1.9) };
    const top = plan.head.y + plan.head.h + gap;
    const tall = plan.foot.y - gap - top;
    if (w > h * 1.25) {
      const side = Math.round(clamp(w * 0.27, t * 13, w * 0.42));
      plan.map = { x: x + gap, y: top, w: w - side - gap * 3, h: tall };
      stack({ x: x + w - gap - side, y: top, w: side, h: tall }, deck ? tape : vfd);
    } else {
      const low = Math.round(tall * 0.36);
      plan.map = { x: x + gap, y: top, w: w - gap * 2, h: tall - low - gap };
      const cw = Math.round((w - gap * 3) / 2);
      const base = plan.map.y + plan.map.h + gap;
      const list = deck ? tape : vfd;
      stack({ x: x + gap, y: base, w: cw, h: low }, list.slice(0, 2));
      stack({ x: x + gap * 2 + cw, y: base, w: cw, h: low }, list.slice(2, 4));
    }
    return plan;
  },

  /* ── on the map ── */

  /* rings going out from the target over the map, the names they pass over blipping */
  radar(pen, map, s, over, size) {
    const { gen, state, land, raw, spot } = s;
    if (!GenRadar.on(gen, state)) return;
    const out = GenRadar.out(gen, state);
    const short = Math.min(map.w, map.h);
    const [ox, oy] = [raw.x - spot.x, raw.y - spot.y]; // where the camera is from it
    const half = s.slices ? raw.span / 2 : (Math.hypot(map.w, map.h) / short / 2) * raw.span;
    const reach = half + Math.hypot(ox, oy);
    const inside = (x, y) => !s.slices || Math.max(Math.abs(x - ox), Math.abs(y - oy)) < raw.span / 2;
    GenRadar.rings(pen, out, (k) =>
      Array.from({ length: 73 }, (_, i) => {
        const a = (i * Math.PI) / 36;
        const [x, y] = [Math.cos(a) * reach * k, Math.sin(a) * reach * k];
        return inside(x, y) ? over(x, y) : null;
      })
    );
    const marks = [];
    const most = { full: 26, some: 10, little: 5 }[size];
    for (const peak of land.peaks) {
      if (marks.length >= most) break;
      let [x, y] = [peak.x - spot.x, peak.y - spot.y];
      if (!land.real) [x, y] = [ox + GenMaps.wrap(x - ox, land), oy + GenMaps.wrap(y - oy, land)];
      if (!inside(x, y)) continue;
      const [px, py] = over(x, y);
      if (px < map.x || py < map.y || px > map.x + map.w || py > map.y + map.h) continue;
      marks.push([px, py, Math.hypot(x, y) / reach]);
    }
    GenRadar.marks(pen, out, marks, pen.t * (size === 'full' ? 0.2 : 0.16));
  },

  onMap(pen, view, map, s, size) {
    const { t } = pen;
    const full = size === 'full';
    // a place so far (on the land) from the target → on the picture; on slices, on a sheet of glass over the block
    const turn = s.slices ? view.turn : -view.spin;
    const [c, sn] = [Math.cos(turn), Math.sin(turn)];
    const short = Math.min(map.w, map.h);
    const over = (dx, dy, up = s.slices ? 1.05 : 0) => {
      if (view.map === 'flight') {
        const at = GenMaps.place(view, map, { x: s.spot.x + dx, y: s.spot.y + dy });
        // (what's behind the camera is nowhere: a canvas leaves out lines to NaN)
        return at.ahead ? [at.x, at.y] : [NaN, NaN];
      }
      const qx = (s.spot.x + dx - s.raw.x) / view.span;
      const qy = (s.spot.y + dy - s.raw.y) / view.span;
      let x = c * qx - sn * qy;
      let y = sn * qx + c * qy;
      if (s.slices) {
        x *= view.fit;
        y = view.fit * (y * 0.52 + up * view.rise * 0.854 - 0.17);
      }
      return [map.x + map.w / 2 + x * short, map.y + map.h / 2 - y * short];
    };
    const square = (column, row, inset = 0, up) => {
      const near = (inset - 0.5) * s.side;
      const [x, y] = [column * s.side, row * s.side];
      return [
        over(x + near, y + near, up),
        over(x - near, y + near, up),
        over(x - near, y - near, up),
        over(x + near, y - near, up),
      ];
    };
    if (GenField.on(s.gen) || GenSeek.on(s.gen)) {
      // what's on the land and round it instead of the displays; the sound still sets off its squares and rings
      const own = GenField.on(s.gen) ? GenField : GenSeek;
      const between = () => {
        this.struck(pen, map, s, over, size);
        this.radar(pen, map, s, over, size);
      };
      return own.paint(pen, view, map, s, size, between);
    }
    if (full && s.magnified < 1.05 && s.step !== 'SCROLL') this.sweepLine(pen, map, s);
    if (full && !s.slices && view.map !== 'flight' && Math.abs(s.cam.spin) < 0.001) this.rulers(pen, map, s);
    if (s.step === 'GRID' || (s.step === 'ZOOM' && s.p < 0.6)) this.grid(pen, map, s, over, square, size);
    if (s.index >= 2 || (s.step === 'GRID' && s.p > 0.7)) this.chosen(pen, map, s, over, square, size);
    if (s.step === 'READ' && size !== 'little') this.mosaic(pen, s, over, square);
    if (s.step === 'TURN' && size !== 'little') this.dial(pen, map, s);
    const scroll = s.step === 'SCROLL';
    const called = scroll ? s.gen.marks : s.gen.calls !== 'off';
    if (size !== 'little' && !called) this.names(pen, view, map, s, full ? 7 : 2);
    if (s.step === 'READ' && full) this.windows(pen, map, s, over);
    if ((s.step === 'TRACK' || s.step === 'FIND') && size !== 'little' && !s.slices) {
      const [x, y] = [map.x + map.w / 2, map.y + map.h / 2];
      pen.dashes(map.x, y, map.x + map.w, y);
      pen.dashes(x, map.y, x, map.y + map.h);
      pen.crosshair(x, y, t * 1.7);
      const text = `${Math.round(s.data.height)} M`;
      pen.knock(text, x + t * 2, y + t * 0.7);
    }
    this.struck(pen, map, s, over, size);
    this.radar(pen, map, s, over, size);
    if (scroll) {
      const own = s.calls.tracked.map((one) => ({ ...one, px: one.px + map.x, py: one.py + map.y }));
      GenScroll.locks(pen, map, own, size);
    }
    if (called) GenCalls.paint(pen, map, s, s.calls.list, over, size);
    this.caption(pen, map, s, size);
  },

  /* what the sound sets off on the map: squares strobing in a run, a square picked and read, windows of data */
  struck(pen, map, s, over, size) {
    const { t } = pen;
    const { onStrobe, onData } = s.state.hits;
    const { punch } = s.gen;
    if (onStrobe && punch) {
      const [index, since] = onStrobe;
      const side = s.magnified > 2.2 ? s.side / 5 : s.side;
      const short = Math.min(map.w, map.h);
      const middle = [s.raw.x - s.spot.x, s.raw.y - s.spot.y].map((v) => Math.round(v / side));
      const reach = [map.w, map.h].map((long) => ((long / short) * s.cam.span) / side / 2);
      const run = 3 + Math.round(5 * punch);
      let from = [this.hash(s.seed, index, 96) * 2 - 1, this.hash(s.seed, index, 97) * 2 - 1];
      from = from.map((v, i) => middle[i] + Math.round(v * reach[i] * 0.8));
      for (let k = 0; k < run; k++) {
        const age = since - k * 0.035;
        // one after the other, each a step from the last
        if (k)
          from[this.hash(s.seed, index * 16 + k, 98) < 0.6 ? 0 : 1] +=
            this.hash(s.seed, index, 99) < 0.5 ? -1 : 1;
        if (age < 0 || age > 0.22 || Math.floor(age / 0.045) % 2) continue;
        const near = (a, b) => over((from[0] + a) * side, (from[1] + b) * side);
        const corners = [near(-0.46, -0.46), near(0.46, -0.46), near(0.46, 0.46), near(-0.46, 0.46)];
        pen.shape(corners, 0.35 + 0.5 * punch, k % 4 === 3 ? pen.accent : pen.ink);
      }
    }
    if (s.pick) {
      const { at, last, k } = s.pick;
      const [x, y] = [0, 1].map((i) => this.mix(last[i], at[i], k));
      const px = map.x + x * map.w;
      const py = map.y + y * map.h;
      const r = Math.min(map.w, map.h) * 0.1;
      const since = s.state.hits.onPick[1];
      pen.corners(px - r, py - r, r * 2, r * 2, r * 0.6);
      if (since < 0.3 && Math.floor(since / 0.05) % 2 === 0)
        pen.dim(0.6, () => pen.fill(px - r, py - r, r * 2, r * 2, pen.accent));
      if (size !== 'little') {
        const water = GenMaps.wet(s.land, s.area.x, s.area.y);
        const text = water ? 'WATER' : `${Math.round(s.data.height)} M`;
        pen.tag(text, px - r, py + r + t * 0.3, t * 0.25);
      }
      if (size === 'full') {
        pen.dashes(map.x, py, px - r, py);
        pen.dashes(px, map.y, px, py - r);
      }
    }
    if (onData && size === 'full' && s.step !== 'READ') {
      const [index, since] = onData;
      const slots = this.slots(pen, map);
      const keys = this.WINDOWS;
      const slot = slots[Math.floor(this.hash(s.seed, index, 100) * 4)];
      const one = keys[index % 4];
      const length = 0.35 + 0.9 * punch;
      if (since < length && (since > 0.25 || Math.floor(since / 0.045) % 2 === 0))
        this.window(pen, s, one, slot, map.x + map.w / 2, map.y + map.h / 2, since * 4);
    }
  },

  WINDOWS: [
    ['PROFILE W-E', 'east'],
    ['ASPECT', 'ways'],
    ['PROFILE S-N', 'north'],
    ['HEIGHTS', 'bands'],
  ],
  /* the four corners windows open in */
  slots(pen, map) {
    const { t } = pen;
    const w = Math.min(t * 12, map.w * 0.27);
    const h = t * 6.2;
    const [left, right] = [map.x + t * 3, map.x + map.w - w - t];
    const [high, low] = [map.y + t * 2.4, map.y + map.h - h - t * 1.2];
    return [[left, high], [right, high], [right, low], [left, low]].map(([x, y]) => ({ x, y, w, h })); // prettier-ignore
  },

  /* a bright line crossing the map as it searches */
  sweepLine(pen, map, s) {
    const x = map.x + ((s.flow / 4) % 1) * map.w;
    pen.fill(x, map.y, Math.max(1, pen.t * 0.12), map.h);
    const one = pen.t * 0.7;
    for (let i = 1; i <= 6; i++) pen.dim(0.2 - i * 0.03, () => pen.fill(x - i * one, map.y, one, map.h));
  },

  /* tape measures along the top and the left, running with the camera */
  rulers(pen, map, s) {
    const { t } = pen;
    const short = Math.min(map.w, map.h);
    const KM = GenMaps.km(s.land);
    const km = short / (s.cam.span * KM);
    const each = [0.1, 0.2, 0.5, 1, 2, 5, 10].find((one) => one * km > t * 0.7) || 10;
    const deep = t * 1.25;
    pen.back(map.x, map.y, map.w, deep);
    pen.back(map.x, map.y, deep * 1.7, map.h);
    const run = (from, length, at) => {
      const middle = from * KM;
      const reach = length / 2 / km;
      for (let k = Math.ceil((middle - reach) / each); k * each < middle + reach; k++) {
        const major = ((k % 5) + 5) % 5 === 0;
        const value = (((k * each) % KM) + KM) % KM;
        at((k * each - middle) * km + length / 2, major, value.toFixed(each < 1 ? 1 : 0));
      }
    };
    const marks = [];
    const words = [];
    run(s.raw.x, map.w, (d, major, name) => {
      marks.push([map.x + d, map.y + deep * (major ? 0.35 : 0.7), t * 0.09, deep * (major ? 0.65 : 0.3)]);
      if (major) words.push([name, map.x + d + t * 0.2, map.y + t * 0.05]);
    });
    run(s.raw.y, map.h, (d, major, name) => {
      const y = map.y + map.h - d;
      marks.push([map.x + deep * (major ? 1.1 : 1.4), y, deep * (major ? 0.6 : 0.3), t * 0.09]);
      if (major) words.push([name, map.x + t * 0.15, y - t * 0.7]);
    });
    pen.bars(marks);
    for (const [name, x, y] of words)
      if (x > map.x + deep * 1.7 || y > map.y + deep) pen.text(name, x, y, 0.75);
    pen.back(map.x, map.y, deep * 1.7, deep);
    if (s.blink) pen.fill(map.x + t * 0.4, map.y + t * 0.35, t * 0.6, t * 0.6);
  },

  /* lines drawn across the sector, squares lit one after the other, then the one that's picked */
  grid(pen, map, s, over, square, size) {
    const { t } = pen;
    const { column, row } = s.spot;
    const rows = s.slices ? 4 : this.GRID;
    const wide = s.slices ? 4 : Math.min(16, Math.ceil((map.w / Math.min(map.w, map.h)) * this.GRID) + 1);
    const columns = wide + (wide % 2);
    const zooming = s.step === 'ZOOM';
    const drawn = zooming ? 1 : clamp(s.p * 4, 0, 1);
    if (zooming && !pen.flash(1 - s.p / 0.6, 0.7)) return;
    const from = { x: -columns / 2 - column - 0.5, y: -rows / 2 - row - 0.5 };
    const { ctx } = pen;
    ctx.beginPath();
    for (let i = 0; i <= columns; i++) {
      const k = clamp(drawn * 2 - i / columns, 0, 1);
      if (!k) continue;
      ctx.moveTo(...over((from.x + i) * s.side, from.y * s.side));
      ctx.lineTo(...over((from.x + i) * s.side, (from.y + rows * k) * s.side));
    }
    for (let j = 0; j <= rows; j++) {
      const k = clamp(drawn * 2 - j / rows, 0, 1);
      if (!k) continue;
      ctx.moveTo(...over(from.x * s.side, (from.y + j) * s.side));
      ctx.lineTo(...over((from.x + columns * k) * s.side, (from.y + j) * s.side));
    }
    pen.outlined(0.07);
    if (zooming || drawn < 1) return;
    // letters and numbers along two sides, the row and column looked at turned over
    const now = s.p < 0.7 && s.gen.calls !== 'hunt' ? s.area : { column: 0, row: 0 };
    if (size === 'full')
      for (let i = 0; i < Math.max(columns, rows); i++) {
        if (i < columns) {
          const [x, y] = over((from.x + i + 0.5) * s.side, (from.y + rows) * s.side);
          const name = String.fromCharCode(65 + i);
          const top = s.slices ? y - t * 1.4 : Math.max(y + t * 0.3, map.y + t * 1.5);
          if (Math.round(from.x + i + 0.5) === now.column) pen.tag(name, x - t * 0.5, top, t * 0.3);
          else pen.knock(name, x - t * 0.2, top);
        }
        if (i < rows) {
          const [x, y] = over(from.x * s.side, (from.y + i + 0.5) * s.side);
          const left = s.slices ? x - t * 1.6 : Math.max(x + t * 0.3, map.x + t * 2.5);
          if (Math.round(from.y + i + 0.5) === now.row) pen.tag(String(rows - i), left, y - t * 0.5, t * 0.3);
          else pen.knock(String(rows - i), left + t * 0.3, y - t * 0.5);
        }
      }
    if (s.p >= 0.7 || s.gen.calls === 'hunt') return; // (a hunt has its callouts)
    // the ones before it fade; each has its height
    const half = Math.floor(s.flow * 2);
    for (let k = 5; k >= 0; k--) {
      const at = Math.floor((half - k) / 2 / s.pace) % 8;
      if (at !== 1) continue;
      const area = {
        column: Math.floor(this.hash(s.seed, half - k, 21) * 8) - 4 - column,
        row: Math.floor(this.hash(s.seed, half - k, 22) * 6) - 3 - row,
      };
      if (s.slices && (area.column < from.x || area.column > from.x + columns)) continue;
      const corners = square(area.column, area.row, 0.06);
      const age = s.flow * 2 - (half - k);
      if (age < 1 && pen.flash(age / 2)) pen.shape(corners, 0.85);
      else pen.shape(corners, 0.3 / (1 + age * 0.5));
      if (size !== 'full') continue;
      const read = GenMaps.reading(s.land, s.spot.x + area.column * s.side, s.spot.y + area.row * s.side);
      const [x, y] = over(area.column * s.side, area.row * s.side);
      pen.knock(read, x - t * 0.8, y - t * 0.5);
    }
  },

  /* the picked square: brackets closing on it, then its frame, for as long as it is in view */
  chosen(pen, map, s, over, square, size) {
    const { t, ctx } = pen;
    const locking = s.step === 'GRID';
    const age = locking ? (s.p - 0.7) * s.pace : 9;
    const closing = locking ? 1 - this.out(age / 0.8) : 0;
    if (locking && pen.flash(age, 1.2)) pen.shape(square(0, 0), 0.55);
    const corners = square(0, 0, -closing * 1.6);
    ctx.beginPath();
    corners.forEach(([x, y], i) => {
      const [ax, ay] = corners[(i + 3) % 4];
      const [bx, by] = corners[(i + 1) % 4];
      const k = 0.24;
      ctx.moveTo(x + (ax - x) * k, y + (ay - y) * k);
      ctx.lineTo(x, y);
      ctx.lineTo(x + (bx - x) * k, y + (by - y) * k);
    });
    pen.stroke(0.5, pen.paper);
    pen.stroke(0.24, pen.accent);
    if (s.slices) {
      // down to the ground
      const h = GenMaps.height(s.land, s.spot.x, s.spot.y);
      const top = over(0, 0);
      const foot = over(0, 0, h);
      pen.line(top[0], top[1], foot[0], foot[1], 0.1);
      pen.fill(foot[0] - t * 0.3, foot[1] - t * 0.3, t * 0.6, t * 0.6);
    }
    if (!locking || size === 'little' || !pen.flash(age - 0.4)) return;
    const [x, y] = corners[2];
    const name = `${String.fromCharCode(65 + this.columnOf(map, s))}${s.slices ? 2 - s.spot.row : 3 - s.spot.row}`;
    pen.tag(`${name} LOCK`, x + t * 0.5, y, t * 0.3, 1.2);
  },
  columnOf(map, s) {
    const wide = s.slices ? 4 : Math.min(16, Math.ceil((map.w / Math.min(map.w, map.h)) * this.GRID) + 1);
    return clamp((wide + (wide % 2)) / 2 + s.spot.column, 0, 25);
  },

  /* the square cut into small ones that light with their heights, a few at a time */
  mosaic(pen, s, over) {
    const N = 6;
    const k = s.p * 2.2;
    if (k > 1.6) return;
    const { low, high } = s.data;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const when = this.hash(s.seed + s.n, j * N + i, 51);
        const age = k - when;
        if (age < 0 || age > 0.55 || !pen.flash(age * s.pace * 0.45, 0.4)) continue;
        const at = (a, b) => over(((i + a) / N - 0.5) * s.side, ((j + b) / N - 0.5) * s.side);
        const h = GenMaps.height(
          s.land,
          s.spot.x + ((i + 0.5) / N - 0.5) * s.side,
          s.spot.y + ((j + 0.5) / N - 0.5) * s.side
        );
        const share = clamp((GenMaps.metres(s.land, h) - low) / (high - low || 1), 0, 1);
        const corners = [at(0.08, 0.08), at(0.92, 0.08), at(0.92, 0.92), at(0.08, 0.92)];
        pen.shape(corners, 0.15 + 0.6 * share, share > 0.75 ? pen.accent : pen.ink);
      }
  },

  /* a ring of degrees turning with the picture */
  dial(pen, map, s) {
    const { ctx, t } = pen;
    const [x, y] = [map.x + map.w / 2, map.y + map.h / 2];
    const r = Math.min(map.w, map.h) * 0.4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    for (let i = 0; i < 72; i++) {
      const a = (i * Math.PI) / 36 + s.cam.spin;
      const long = i % 18 === 0 ? 1.4 : i % 6 === 0 ? 0.9 : 0.45;
      ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      ctx.lineTo(x + Math.cos(a) * (r - long * t), y + Math.sin(a) * (r - long * t));
    }
    pen.outlined(0.09);
    ['N', 'E', 'S', 'W'].forEach((name, i) => {
      const a = (i * Math.PI) / 2 - Math.PI / 2 + s.cam.spin;
      pen.tag(name, x + Math.cos(a) * (r + t) - t * 0.5, y + Math.sin(a) * (r + t) - t * 0.5, t * 0.3);
    });
    pen.triangle(x, y - r + t * 2, t * 0.5);
    pen.crosshair(x, y, t * 1.4);
  },

  /* summits, one after the other */
  names(pen, view, map, s, most) {
    if (s.step === 'GRID' || s.step === 'ZOOM' || s.block > 4) return;
    const { t } = pen;
    const taken = [];
    // (where it's going comes first)
    const first = s.land.real && s.index > 2 ? s.land.peaks.filter((peak) => peak.name === s.spot.name) : [];
    for (const peak of [...first, ...s.land.peaks]) {
      if (first.length && peak === first[0] && taken.length) continue;
      if (taken.length >= most) break;
      const at = GenMaps.place(view, map, peak);
      const text = GenMaps.called(peak);
      const box = { x: at.x + t * 0.7, y: at.y - t * 0.55, w: pen.width(text) + t * 0.4, h: t };
      if (!at.inside || at.x < map.x + t * 3 || box.x + box.w > map.x + map.w - t) continue;
      if (at.y < map.y + t * 2 || at.y > map.y + map.h - t * 3) continue;
      const clear = (o) =>
        box.x > o.x + o.w || o.x > box.x + box.w || box.y > o.y + o.h || o.y > box.y + box.h;
      const [mx, my] = [map.x + map.w / 2, map.y + map.h / 2];
      const crossing = s.step === 'FIND' || s.step === 'TRACK' || s.step === 'TURN';
      if (crossing && !clear({ x: mx - t * 2, y: my - t * 2, w: t * 6, h: t * 4 })) continue;
      if (!taken.every(clear)) continue;
      taken.push(box);
      const age = s.index === 0 || s.step === 'READ' ? s.b - taken.length * 0.35 : 9;
      if (!pen.flash(age, 0.6)) continue;
      GenMaps.mark(pen, at, peak, t * 0.4);
      pen.tag(text, box.x, box.y, t * 0.2);
    }
  },

  /* little windows of numbers opening round the square, and closing again */
  windows(pen, map, s, over) {
    const [mx, my] = over(0, 0);
    const slots = this.slots(pen, map);
    const first = Math.floor(this.hash(s.seed, s.n, 61) * 4);
    slots.forEach((_, i) => {
      const k = (first + i) % 4;
      const opened = s.b - 0.4 - (i * s.pace) / 6;
      const closes = s.pace - 0.15 - s.b - (3 - i) * 0.12;
      if (closes < 0 || !pen.flash(opened, 0.5)) return;
      this.window(pen, s, this.WINDOWS[k], slots[k], mx, my, opened);
    });
  },
  /* one, `opened` beats ago, with a line to what it's about */
  window(pen, s, [title, key], { x, y, w, h }, mx, my, opened) {
    const { t } = pen;
    const k = this.out(opened / 0.5);
    const [cx, cy] = [x < mx ? x + w : x, y + h / 2];
    pen.line(mx, my, mx + (cx - mx) * k, my + (cy - my) * k, 0.08);
    const tall = h * k;
    const top = y + (h - tall) / 2;
    pen.back(x, top, w, tall);
    pen.box(x, top, w, tall, 0.1);
    if (k < 0.95) return;
    pen.fill(x, y, w, t * 1.15);
    pen.text(
      key === 'bands' && s.data.town > 0.5 ? 'BUILDINGS W-E' : title,
      x + t * 0.3,
      y + t * 0.08,
      1,
      pen.paper
    );
    const values = s.data[key];
    const grow = this.out((opened - 0.4) / 0.8);
    const room = { x: x + t * 0.4, y: y + t * 1.5, w: w - t * 0.8, h: h - t * 1.9 };
    const step = room.w / values.length;
    pen.bars(
      values.map((v, j) => {
        const high = Math.max(t * 0.06, v * room.h * grow);
        return [room.x + j * step, room.y + room.h - high, step * (values.length > 20 ? 0.6 : 0.75), high];
      })
    );
  },

  /* the big words in the corner: what it is doing, how close it is, how sharp */
  caption(pen, map, s, size) {
    const { t } = pen;
    const full = size === 'full';
    const scroll = s.step === 'SCROLL';
    const x = map.x + (full ? t * 3 : t * 0.4);
    const k = full ? 3.2 : size === 'some' ? 2 : 1.4;
    const y = map.y + map.h - t * (k + (full ? 0.8 : 0.3));
    let text = '';
    if (s.step === 'ZOOM') text = `X${s.magnified.toFixed(1)}`;
    if (s.step === 'FOCUS') text = s.block > 1 ? `${String(s.block).padStart(2, '0')} PX` : 'SHARP';
    if (s.step === 'TURN') text = this.degrees(s);
    if (s.step === 'GRID' && s.p < 0.7) text = 'SCAN';
    if (s.step === 'GRID' && s.calls.left)
      text = `${String(s.calls.left).padStart(2, '0')} SITE${s.calls.left > 1 ? 'S' : ''}`;
    if (scroll && s.gen.marks) text = `${String(s.calls.tracked.length).padStart(2, '0')} LOCK`;
    if (s.step === 'BACK') text = `X${s.magnified.toFixed(1)}`;
    if (!text) return;
    if (s.step === 'FOCUS' && s.block <= 1 && !pen.flash(s.b - s.pace * 0.75, 0.8)) return;
    pen.back(x - t * 0.3, y, pen.width(text, k) + t * 0.6, t * k);
    pen.text(text, x, y, k, pen.accent);
    if (s.step !== 'FOCUS' || size === 'little') return;
    // a ladder that fills as it sharpens
    const w = t * (full ? 9 : 5);
    pen.back(x - t * 0.3, y - t * 1.1, w + t * 0.6, t * 1.1);
    pen.ladder({ x, y: y - t * 0.85, w, h: t * 0.6 }, 8, 1 - s.block ** 0.7 / 14, 0.8);
  },
  degrees(s) {
    return `${String(Math.round((((s.cam.spin * 180) / Math.PI) % 360) + 360) % 360).padStart(3, '0')} DEG`;
  },

  /* ── round the map ── */

  around(pen, plan, s) {
    const { t } = pen;
    if (plan.head) {
      const { x, y, w, h } = plan.head;
      const mid = y + (h - t) / 2;
      const from = x + pen.tag(s.tag, x, mid - t * 0.15, t * 0.4, 1.25) + t * 0.8;
      const title = s.index > 2 && s.land.real && s.spot.name ? `${s.title} / ${s.spot.name}` : s.title;
      pen.text(title, from, mid - t * 0.3, 1.5);
      const km = (v) => ((v - Math.floor(v)) * GenMaps.KM).toFixed(2).padStart(5, '0');
      const place = s.land.real
        ? Places.coordinates(s.land, s.raw.x, s.raw.y)
        : [`E ${km(s.raw.x)}`, `N ${km(s.raw.y)}`];
      const facts = [...place, `X${s.magnified.toFixed(1)}`, this.degrees(s)];
      let right = x + w;
      for (const fact of facts.reverse()) {
        right -= pen.width(fact) + t * 1.2;
        if (right < from + pen.width(title, 1.5) + t) break;
        pen.text(fact, right + t * 1.2, mid);
      }
    }
    if (plan.foot) this.foot(pen, plan.foot, s);
    plan.racks.forEach(([box, name], i) => {
      const { ctx } = pen;
      ctx.save();
      ctx.beginPath();
      ctx.rect(box.x, box.y, box.w, box.h);
      ctx.clip();
      // switched on one after the other when there is something new to show
      const on = s.since > 90 || pen.flash(s.since - i * 0.22, 0.5);
      const inner = plan.size === 'little' ? box : this.frame(pen, box);
      pen.lit = on;
      // (some keep their shape: in the middle of a taller box)
      const tall = Math.min(inner.h, inner.w * (this.TALLEST[name] || 9));
      const fitted = { ...inner, y: inner.y + (inner.h - tall) / 2, h: tall };
      this.SET[name].call(this, pen, fitted, s, plan);
      pen.lit = true;
      ctx.restore();
    });
    if (!plan.map && plan.size === 'little') return;
    if (plan.map && plan.head) pen.box(plan.map.x, plan.map.y, plan.map.w, plan.map.h, 0.07);
  },
  frame(pen, box) {
    const { t } = pen;
    pen.dim(0.45, () => pen.box(box.x, box.y, box.w, box.h, 0.07));
    const pad = Math.min(t * 0.6, box.h * 0.08);
    return { x: box.x + pad, y: box.y + pad, w: box.w - pad * 2, h: box.h - pad * 2 };
  },

  /* the steps as a display's words, the one it's on lit; and a tape deck's buttons */
  foot(pen, box, s) {
    const { t } = pen;
    const y = box.y + (box.h - t) / 2;
    let x = box.x;
    const k = 1.15;
    const names = s.steps || this.STEPS;
    const need = names.reduce((sum, name) => sum + pen.width(name, k) + t * 1.1, 0);
    const room = box.w - t * 9;
    const word = s.word || s.step;
    const shown = need < room ? names : [word];
    for (const name of shown) {
      if (name === word) pen.tag(name, x - t * 0.0, y - t * 0.1, t * 0.35, k);
      else pen.dim(0.32, () => pen.text(name, x + t * 0.35, y, k));
      x += pen.width(name, k) + t * 1.1;
    }
    const right = box.x + box.w;
    const running = ['TRACK', 'FIND', 'BACK'].includes(s.step);
    if (s.blink) pen.dot(right - t * 4.1, y + t * 0.5, t * 0.36, pen.accent);
    pen.text('REC', right - t * 3.4, y);
    pen.symbol('play', right - t * 6, y, t * 0.9, !running);
    pen.symbol('wind', right - t * 7.8, y, t * 0.9, running);
    pen.symbol('stop', right - t * 1.5, y, t * 0.9, false);
  },

  /* ── the displays: draw(pen, box, s) ── */

  SET: {
    /* the height under the cursor in big segments */
    height(pen, box, s, plan) {
      const { t } = pen;
      const label = plan.size === 'little' ? 0 : t * 1.1;
      // where people live it goes round: the height, the buildings, the tallest of them
      const facts = [['ELEVATION', 'M', s.data.height]];
      if (s.land.built && s.data.built > 1) facts.push(['BUILDINGS', '/KM2', s.data.built]);
      if (s.land.built && s.data.tall > 9) facts.push(['TALLEST', 'M', s.data.tall]);
      const still = s.step === 'GRID' || s.step === 'FIND';
      const [name, unit, value] = facts[still ? 0 : Math.floor(s.flow / 2) % facts.length];
      if (label) {
        pen.text(name, box.x, box.y);
        pen.textRight(unit, box.x + box.w, box.y);
      }
      const h = Math.min(box.h - label * 1.3, (box.w / 4) * 1.75);
      const w = h * 0.52;
      const left = box.x + box.w - w * 4.35;
      pen.segments(
        String(Math.min(9999, Math.round(value))).padStart(4, ' '),
        left,
        box.y + label * 1.2,
        w,
        h
      );
      if (left - box.x < t * 4 || !label || name !== 'ELEVATION') return;
      const low = box.y + label * 1.2;
      pen.text(`MAX ${Math.round(s.data.high)}`, box.x, low + h * 0.12, 0.85);
      pen.text(`MIN ${Math.round(s.data.low)}`, box.x, low + h * 0.12 + t, 0.85);
    },

    /* how much of the area is at each height, as a spectrum analyser */
    bands(pen, box, s, plan) {
      const { t, state } = pen;
      const label = plan.size === 'full' ? t * 1.2 : 0;
      const foot = plan.size === 'full' ? t * 1.05 : 0;
      if (label) {
        const town = s.data.town > 0.5;
        pen.text(town ? 'BUILDINGS W-E' : 'HEIGHT SPECTRUM', box.x, box.y);
        pen.textRight(town ? `${Math.round(s.data.built)}/KM2` : '%', box.x + box.w, box.y);
      }
      const columns = 16;
      const rows = plan.size === 'little' ? 7 : 14;
      const room = { x: box.x, y: box.y + label, w: box.w, h: box.h - label - foot };
      const [cw, rh] = [room.w / columns, room.h / rows];
      const ghost = [];
      const lit = [];
      const hot = [];
      for (let i = 0; i < columns; i++) {
        const band = i < 5 ? state.uBass : i < 11 ? state.uMid : state.uHigh;
        const jump = 0.72 + 0.28 * state.uPulse * this.hash(state.uSeed, i, 71) + 0.25 * band;
        const wobble = 0.06 * Math.sin(state.uTime * 7 + i * 1.7);
        const level = pen.lit ? clamp(s.data.bands[i] * jump + wobble, 0, 1) * rows : 0;
        const cap = Math.min(rows - 1, Math.ceil(s.data.bands[i] * rows * 1.05));
        for (let j = 0; j < rows; j++) {
          const one = [room.x + i * cw, room.y + (rows - 1 - j) * rh, cw * 0.8, rh * 0.62];
          if (j < level || (pen.lit && j === cap)) (j >= rows * 0.75 || j === cap ? hot : lit).push(one);
          else ghost.push(one);
        }
      }
      pen.dim(this.GHOST, () => pen.bars(ghost));
      pen.bars(lit);
      pen.bars(hot, pen.accent);
      if (!foot) return;
      for (let i = 0; i < 4; i++) {
        const metres =
          s.data.town > 0.5
            ? Math.round((s.area.side * s.land.km * i * 1000) / 3)
            : Math.round(this.mix(s.data.low, s.data.high, i / 3));
        const x = this.mix(room.x, room.x + room.w - t * 1.6, i / 3);
        pen.text(String(metres), x, room.y + room.h + t * 0.05, 0.85);
      }
    },

    /* level meters: how steep, how rough, how wet */
    levels(pen, box, s, plan) {
      const { t, state } = pen;
      const city = s.land.built && s.data.built + s.data.streets > 8;
      const rows = city
        ? [
            ['ROADS', s.data.streets / 22, state.uMid],
            ['BUILT', Math.sqrt(s.data.built / 3500), state.uBass],
            ['WATER', s.data.wet, state.uHigh],
          ]
        : [
            ['SLOPE', s.data.slope, state.uMid],
            ['RELIEF', s.data.relief, state.uBass],
            s.land.sea || s.land.real
              ? ['WATER', s.data.wet, state.uHigh]
              : ['ROUGH', s.data.slope * s.data.relief * 1.6, state.uHigh],
          ];
      const scale = plan.size === 'full' && box.h > t * 5 ? t : 0;
      const label = plan.size === 'little' ? 0 : pen.width('RELIEF ');
      const each = (box.h - scale) / rows.length;
      const long = box.w - label;
      rows.forEach(([name, value, band], i) => {
        const y = box.y + i * each;
        if (label) pen.text(name, box.x, y + (each * 0.8 - t) / 2);
        const level = clamp(value * (0.85 + 0.2 * state.uPulse) + 0.12 * band, 0.02, 1);
        const count = Math.max(10, Math.round(long / (t * 0.55)));
        pen.ladder({ x: box.x + label, y: y + each * 0.06, w: long, h: each * 0.68 }, count, level, 0.78);
      });
      if (!scale) return;
      ['-40', '-20', '-10', '-5', '0', '+5'].forEach((name, i) =>
        pen.text(name, box.x + label + (long - t * 1.2) * (i / 5), box.y + box.h - t * 0.9, 0.85)
      );
    },

    /* which way it looks, and which way the ground falls */
    compass(pen, box, s) {
      const { ctx, t } = pen;
      const r = Math.min(box.w / 2, box.h) * 0.48;
      const [x, y] = [box.x + r + t * 0.2, box.y + box.h / 2];
      const wedge = (i, from, to) => {
        const a = (i * Math.PI) / 6 + s.cam.spin;
        ctx.moveTo(x + Math.cos(a + 0.05) * from, y - Math.sin(-a - 0.05) * from);
        ctx.arc(x, y, to, a + 0.05, a + Math.PI / 6 - 0.05);
        ctx.arc(x, y, from, a + Math.PI / 6 - 0.05, a + 0.05, true);
        ctx.closePath();
      };
      const rings = 6;
      const [ghost, lit] = [new Path2D(), new Path2D()];
      ctx.save();
      for (const [path, want] of [
        [ghost, false],
        [lit, true],
      ]) {
        ctx.beginPath();
        for (let i = 0; i < 12; i++)
          for (let j = 0; j < rings; j++) {
            const on = pen.lit && s.data.ways[(12 - i) % 12] * rings > j;
            if (on === want)
              wedge(i, r * (0.24 + (0.74 * j) / rings), r * (0.24 + (0.74 * (j + 0.7)) / rings));
          }
        ctx.fillStyle = pen.ink;
        if (path === ghost) pen.dim(this.GHOST, () => ctx.fill());
        else ctx.fill();
      }
      ctx.restore();
      const left = x + r + t;
      const wide = box.x + box.w - left;
      if (wide < t * 3) return;
      pen.text('HEADING', left, box.y);
      const h = Math.min(box.h * 0.42, (wide / 3) * 1.6);
      const degrees = Math.round((((s.cam.spin * 180) / Math.PI) % 360) + 360) % 360;
      pen.segments(String(degrees).padStart(3, '0'), left, box.y + t * 1.3, h * 0.52, h);
      if (box.h < h + t * 4) return;
      const low = box.y + t * 1.6 + h;
      pen.text(`ZOOM X${s.magnified.toFixed(1)}`, left, low);
      pen.ladder({ x: left, y: low + t * 1.1, w: wide, h: t * 0.7 }, 12, s.magnified / this.CLOSE, 0.8);
      if (low + t * 3.4 < box.y + box.h) {
        pen.text(s.block > 1 ? `FOCUS ${s.block} PX` : 'FOCUS OK', left, low + t * 2.1);
      }
    },

    /* two reels, tape between them, turning as the survey runs */
    reels(pen, box, s, plan) {
      const { ctx, t } = pen;
      const r = Math.min(box.w * 0.235, box.h * 0.46);
      const y = box.y + r + box.h * 0.02;
      const done = ((s.flow / s.pace) % 8) / 8; // the tape goes from one reel to the other in a cycle
      const speed = { ZOOM: 2.4, TRACK: 3, BACK: -5, FIND: 3 }[s.step] || 1;
      const centres = [box.x + box.w * 0.25, box.x + box.w * 0.75];
      centres.forEach((x, i) => {
        const full = r * (0.44 + 0.46 * Math.sqrt(i ? done : 1 - done));
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 2 * Math.PI);
        pen.stroke(0.12);
        ctx.beginPath();
        for (let k = r * 0.4; k < full; k += Math.max(2, t * 0.22)) {
          ctx.moveTo(x + k, y);
          ctx.arc(x, y, k, 0, 2 * Math.PI);
        }
        pen.dim(0.5, () => pen.stroke(0.07));
        const a = -((s.state.uTime * (i ? 1.1 : 0.9) + s.b * speed * 0.4) % (2 * Math.PI));
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const b = a + (k * 2 * Math.PI) / 3;
          ctx.moveTo(x + Math.cos(b) * r * 0.36, y + Math.sin(b) * r * 0.36);
          ctx.arc(x, y, r * 0.36, b, b + 1.35);
          ctx.arc(x, y, r * 0.16, b + 1.35, b, true);
          ctx.closePath();
        }
        ctx.fillStyle = pen.ink;
        ctx.fill();
        for (let k = 0; k < 3; k++) {
          const b = a + (k * 2 * Math.PI) / 3 + 1.7;
          pen.dot(x + Math.cos(b) * r * 0.95, y + Math.sin(b) * r * 0.95, Math.max(1, r * 0.035));
        }
      });
      const low = box.y + box.h - t * 0.35;
      const heads = box.x + box.w / 2;
      ctx.beginPath();
      ctx.moveTo(centres[0] - r * 0.7, y + r * 0.72);
      ctx.lineTo(heads - t * 2.4, low);
      ctx.lineTo(heads + t * 2.4, low);
      ctx.lineTo(centres[1] + r * 0.7, y + r * 0.72);
      pen.stroke(0.1);
      if (plan.size === 'little') return;
      pen.back(heads - t * 1.7, low - t * 1.3, t * 3.4, t * 1.6);
      pen.box(heads - t * 1.7, low - t * 1.3, t * 3.4, t * 1.6, 0.1);
      if (s.blink) pen.dot(heads, low - t * 0.5, t * 0.35, pen.accent);
    },

    /* the tape counter: beats gone by in this survey */
    counter(pen, box, s) {
      const { t } = pen;
      const beats = s.flow % 10000;
      const text = `${String(Math.floor(beats)).padStart(4, '0')}.${Math.floor((beats % 1) * 10)}`;
      const h = Math.min(box.h * 0.92, box.w * 0.24);
      const w = h * 0.52;
      const y = box.y + (box.h - h) / 2;
      pen.segments(text, box.x + box.w - w * 5.7, y, w, h);
      if (box.w - w * 5.7 > t * 4) {
        pen.text('TAPE', box.x, y);
        pen.text('COUNT', box.x, y + t);
      }
    },

    /* two needles: steepness, and the beat */
    needles(pen, box, s) {
      const { ctx, t, state } = pen;
      const wide = box.w > box.h * 1.3 ? 2 : 1;
      const w = box.w / wide;
      const beat = clamp(0.25 + 0.5 * state.uPulse + 0.4 * state.uBass, 0, 1.05);
      [
        ['SLOPE', clamp(s.data.slope * 1.3 + 0.05 * Math.sin(state.uTime * 9), 0, 1.05)],
        ['PULSE', beat],
      ]
        .slice(0, wide)
        .forEach(([name, value], i) => {
          const x = box.x + w * (i + 0.5);
          const r = Math.min(w * 0.56, box.h * 0.95);
          const y = box.y + box.h * 0.06 + r;
          const angle = (k) => -Math.PI / 2 + (k - 0.5) * 1.5;
          ctx.beginPath();
          for (let k = 0; k <= 20; k++) {
            const a = angle(k / 20);
            const long = k % 5 ? 0.06 : 0.12;
            ctx.moveTo(x + Math.cos(a) * r * 0.86, y + Math.sin(a) * r * 0.86);
            ctx.lineTo(x + Math.cos(a) * r * (0.86 + long), y + Math.sin(a) * r * (0.86 + long));
          }
          ctx.moveTo(x + Math.cos(angle(0)) * r * 0.86, y + Math.sin(angle(0)) * r * 0.86);
          ctx.arc(x, y, r * 0.86, angle(0), angle(0.75));
          pen.stroke(0.09);
          ctx.beginPath();
          ctx.arc(x, y, r * 0.86, angle(0.75), angle(1));
          pen.stroke(0.4, pen.accent);
          const a = angle(pen.lit ? value : 0);
          const foot = Math.min(r * 0.35, box.y + box.h - y);
          const start = foot < 0 ? -foot : 0;
          pen.line(
            x + Math.cos(a) * start * 1.1,
            y + Math.sin(a) * start * 1.1,
            x + Math.cos(a) * r * 0.92,
            y + Math.sin(a) * r * 0.92,
            0.16
          );
          pen.text(name, x - pen.width(name) / 2, box.y + box.h - t * 1.05);
          if (value > 0.9) pen.dot(x + w * 0.36, box.y + box.h - t * 0.6, t * 0.35, pen.accent);
        });
    },

    /* the ground along the line as a recording's waveform, played through */
    wave(pen, box, s, plan) {
      const { t, state } = pen;
      const label = plan.size === 'full' ? t * 1.15 : 0;
      if (label) {
        pen.text('SECTION', box.x, box.y);
        pen.textRight(`${Math.round(s.data.low)}-${Math.round(s.data.high)} M`, box.x + box.w, box.y);
      }
      const mid = box.y + label + (box.h - label) / 2;
      const tall = (box.h - label) / 2;
      const count = Math.max(24, Math.min(128, Math.round(box.w / Math.max(3, t * 0.28))));
      const play = (s.flow / 4) % 1;
      const [done, rest] = [[], []];
      for (let i = 0; i < count; i++) {
        const at = (i / count) * 63;
        const j = Math.floor(at);
        const v = this.mix(s.data.east[j], s.data.east[Math.min(63, j + 1)], at - j);
        const grain = 0.55 + 0.45 * this.hash(s.seed, i, 81);
        const near = Math.exp(-(((i / count - play) * 14) ** 2)) * (0.25 * state.uPulse + 0.2 * state.uBass);
        const high = Math.max(t * 0.05, clamp(v * grain + near, 0, 1) * tall * 0.96) * (pen.lit ? 1 : 0.05);
        (i / count < play ? done : rest).push([
          box.x + (i / count) * box.w,
          mid - high,
          (box.w / count) * 0.6,
          high * 2,
        ]);
      }
      pen.dim(0.42, () => pen.bars(rest));
      pen.bars(done);
      pen.bars([[box.x + play * box.w, box.y + label, Math.max(1, t * 0.12), box.h - label]], pen.accent);
    },

    /* the area as a dot matrix */
    matrix(pen, box, s, plan) {
      const { t, state } = pen;
      const label = plan.size === 'full' ? t * 1.15 : 0;
      if (label) {
        pen.text('SECTOR', box.x, box.y);
        pen.textRight(s.word || s.step, box.x + box.w, box.y);
      }
      const rows = plan.size === 'little' ? 9 : 14;
      const pitch = (box.h - label) / rows;
      const columns = Math.floor(box.w / pitch);
      const [ghost, lit, hot] = [[], [], []];
      const { low, high } = s.data;
      const scan = Math.floor(((s.flow / 2) % 1) * columns);
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < columns; i++) {
          const x = s.area.x + ((i + 0.5 - columns / 2) / rows) * s.side * 1.6;
          const y = s.area.y - ((j + 0.5 - rows / 2) / rows) * s.side * 1.6;
          const metres = GenMaps.metres(s.land, GenMaps.height(s.land, x, y));
          const v = (metres - low) / (high - low || 1);
          const dot = [box.x + i * pitch, box.y + label + j * pitch, pitch * 0.72, pitch * 0.72];
          const wave = Math.abs((v - (s.flow % 1)) * 8) < 0.5 && state.uPulse < 0.9;
          if (pen.lit && (i === scan || v > 0.82)) hot.push(dot);
          else if (pen.lit && (Math.floor(v * 6) % 2 === 1 || wave)) lit.push(dot);
          else ghost.push(dot);
        }
      pen.dim(this.GHOST, () => pen.bars(ghost));
      pen.bars(lit);
      pen.bars(hot, pen.accent);
    },
  },
};

/* MapPen with what the displays need: a second colour, faint unlit segments, strobing. */
class ShowPen extends MapPen {
  constructor(...all) {
    super(...all);
    this.accent = this.ink;
    this.strobing = 0.6;
    this.lit = true;
  }

  /* Is something that came on `age` beats ago lit? It flickers for its first `beats` (Strobe says how long). */
  flash(age, beats = 0.75) {
    if (age < 0) return false;
    if (age >= beats * this.strobing * 1.6) return true;
    return Math.floor(age * 8) % 2 === 0;
  }

  dim(alpha, draw) {
    const { ctx } = this;
    const was = ctx.globalAlpha;
    ctx.globalAlpha = was * alpha;
    draw();
    ctx.globalAlpha = was;
  }

  /* [x, y, w, h] each, filled in one go */
  bars(list, colour = this.ink) {
    const { ctx } = this;
    ctx.fillStyle = colour;
    ctx.beginPath();
    for (const [x, y, w, h] of list) ctx.rect(x, y, w, h);
    ctx.fill();
  }

  shape(corners, alpha, colour = this.ink) {
    const { ctx } = this;
    ctx.beginPath();
    corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = colour;
    this.dim(alpha, () => ctx.fill());
  }

  /* a row of `count` segments lit up to `level` (0–1); past `hot` in the second colour */
  ladder(box, count, level, hot = 1) {
    const each = box.w / count;
    const [ghost, lit, over] = [[], [], []];
    for (let i = 0; i < count; i++) {
      const one = [box.x + i * each, box.y, each * 0.68, box.h];
      if (!this.lit || i >= level * count) ghost.push(one);
      else (i >= hot * count ? over : lit).push(one);
    }
    this.dim(GenShow.GHOST, () => this.bars(ghost));
    this.bars(lit);
    this.bars(over, this.accent);
  }

  /* seven-segment characters (0–9, space, '.'), leaning, w wide and h high each */
  segments(text, x, y, w, h) {
    const { ctx } = this;
    const on = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];
    const k = h * 0.12; // how thick
    const g = h * 0.018; // the gap where two meet
    const flat = (cy) => [
      [k * 0.5 + g, cy],
      [k + g, cy - k / 2],
      [w - k - g, cy - k / 2],
      [w - k * 0.5 - g, cy],
      [w - k - g, cy + k / 2],
      [k + g, cy + k / 2],
    ];
    const tall = (cx, from, to) => [
      [cx, from + g],
      [cx + k / 2, from + k / 2 + g],
      [cx + k / 2, to - k / 2 - g],
      [cx, to - g],
      [cx - k / 2, to - k / 2 - g],
      [cx - k / 2, from + k / 2 + g],
    ];
    const [top, mid, low] = [k / 2, h / 2, h - k / 2];
    const [left, right] = [k / 2, w - k / 2];
    const seven = [
      flat(top),
      tall(right, top, mid),
      tall(right, mid, low),
      flat(low),
      tall(left, mid, low),
      tall(left, top, mid),
      flat(mid),
    ];
    for (const lit of [false, true]) {
      ctx.beginPath();
      let cx = x;
      for (const c of text) {
        const point = c === '.';
        const mask = this.lit && c >= '0' && c <= '9' ? on[Number(c)] : 0;
        const list = point ? [] : seven.filter((_, i) => !!((mask >> i) & 1) === lit);
        for (const segment of list) {
          segment.forEach(([px, py], i) => {
            const sx = cx + px + (h - py) * 0.09;
            if (i) ctx.lineTo(sx, y + py);
            else ctx.moveTo(sx, y + py);
          });
          ctx.closePath();
        }
        if (point && lit === this.lit) ctx.rect(cx - w * 0.02, y + h - k, k, k);
        cx += point ? w * 0.3 : w * 1.12;
      }
      ctx.fillStyle = this.ink;
      if (lit) ctx.fill();
      else this.dim(GenShow.GHOST, () => ctx.fill());
    }
  }

  /* a tape deck's buttons */
  symbol(name, x, y, size, on) {
    const { ctx } = this;
    ctx.beginPath();
    const arrow = (left) => {
      ctx.moveTo(left, y);
      ctx.lineTo(left + size * (name === 'wind' ? 0.6 : 0.85), y + size / 2);
      ctx.lineTo(left, y + size);
      ctx.closePath();
    };
    if (name === 'stop') ctx.rect(x, y + size * 0.05, size * 0.9, size * 0.9);
    else arrow(x);
    if (name === 'wind') arrow(x + size * 0.6);
    ctx.fillStyle = this.ink;
    this.dim(on ? 1 : 0.3, () => ctx.fill());
  }
}
