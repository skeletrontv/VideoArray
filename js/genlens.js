/* genlens.js: camera transitions made of parts that combine: how the view moves (CAM_MOVES), how the picture breaks up on
 * the way (CAM_BREAKS) and from which side (CAM_FROM), what scans over it (CAM_SCANS, genscan.js), what the focus does
 * (CAM_FOCUS) and what the light does (CAM_LIGHT), with a shake as it lands: all centred on the spot the zoom is for.
 *
 * Defines: CAM_MOVES, CAM_BREAKS, CAM_FROM, CAM_FOCUS, CAM_LIGHT, CAM_MIXES, CAM_SHOTS, LENS_DEFAULTS, GenLens
 *
 * The zoom-in map (genseek.js) is the first to use it. A transition is a shot { move, breaks, from, focus, light, shake, scan }:
 * the recipe's own, or with `gen.camMix` another one each time (`pick`): of the ready-made ones, or of any parts.
 * `times` says how long its stages take, in beats: `move` the view goes there, `sharpen` the picture gathers again, `soft`
 * the focus settles. `at` works out all levels from the time since it began and nothing else, never from the beats of a
 * track; `place` moves the camera, `picture` draws the source through it. What `picture` needs of a source is a function
 * that draws it sharp, so another source can go through it too.
 *
 * Break-ups are pictures of few, big pixels, laid over the sharp one through a pattern whose share of points says how
 * broken up each strip (ring, tile) of the picture is: so any break-up goes with any direction (`strips`, `cover`).
 * Everything random is hashed from the recipe, the zoom's number and the time in slots of 1/RATE s. Sizes come from the
 * cell's output pixels, so the preview matches the render. Between transitions a picture is drawn straight, at no cost.
 */
'use strict';

/* New ones go at the end: 'any' picks by number. */
const CAM_MOVES = {
  zoom: 'Zoom',
  snap: 'Snap',
  over: 'Overshoot',
  steps: 'Punches',
  whip: 'Whip pan',
  cut: 'Cut',
  triple: 'Triple zoom',
};

const CAM_BREAKS = {
  none: 'None',
  grain: 'Film grain',
  pixels: 'Big pixels',
  static: 'TV static',
  smear: 'Smear',
};
const CAM_FROM = {
  all: 'Everywhere at once',
  down: 'Top to bottom',
  up: 'Bottom to top',
  right: 'Left to right',
  left: 'Right to left',
  out: 'Middle outwards',
  in: 'Edges inwards',
  tiles: 'In tiles',
};
const CAM_FOCUS = {
  none: 'Stays sharp',
  slip: 'Slips after',
  pull: 'Pulls into focus',
  hunt: 'Hunts',
  each: 'At every move',
};

const CAM_LIGHT = { none: 'None', iris: 'Aperture closes', shutter: 'Shutter', leak: 'Light leak' };
const CAM_MIXES = { same: 'Same', ready: 'Mixed', any: 'Any' };
/* The ready-made ones: [name, move, breaks, from, focus, light, shake, scan] */
const CAM_SHOTS = {
  triple: ['Triple zoom', 'triple', 'none', 'all', 'each', 'none', 0, 'none'],
  triplegrain: ['Triple grain', 'triple', 'grain', 'all', 'none', 'none', 0.2, 'none'],
  triplelock: ['Triple lock', 'triple', 'none', 'all', 'each', 'none', 0, 'cross'],
  aperture: ['Aperture', 'cut', 'none', 'all', 'none', 'iris', 0, 'none'],
  aperturepull: ['Aperture pull', 'zoom', 'none', 'all', 'pull', 'iris', 0, 'none'],
  across: ['Scan across', 'cut', 'none', 'right', 'none', 'none', 0, 'line'],
  scandown: ['Scan down', 'cut', 'none', 'down', 'slip', 'none', 0, 'line'],
  box: ['Box scan', 'cut', 'none', 'out', 'none', 'none', 0, 'line'],
  radar: ['Radar sweep', 'cut', 'none', 'all', 'none', 'none', 0, 'radar'],
  rows: ['Interlace', 'cut', 'none', 'right', 'none', 'none', 0, 'rows'],
  band: ['Scanner pass', 'zoom', 'none', 'down', 'pull', 'none', 0, 'band'],
  cross: ['Crosshair', 'zoom', 'none', 'all', 'slip', 'none', 0, 'cross'],
  scangrain: ['Grain scan', 'snap', 'grain', 'right', 'none', 'none', 0, 'line'],
  scanpixels: ['Pixel scan', 'cut', 'pixels', 'down', 'none', 'none', 0, 'line'],
  crash: ['Crash zoom', 'zoom', 'grain', 'all', 'slip', 'iris', 0.2, 'none'],
  fall: ['Grain fall', 'snap', 'grain', 'down', 'pull', 'none', 0, 'none'],
  wipe: ['Pixel wipe', 'snap', 'pixels', 'right', 'slip', 'none', 0, 'none'],
  mosaic: ['Mosaic cut', 'cut', 'pixels', 'all', 'pull', 'none', 0, 'none'],
  whip: ['Whip pan', 'whip', 'smear', 'right', 'slip', 'none', 0.4, 'none'],
  shutter: ['Shutter', 'cut', 'none', 'down', 'slip', 'shutter', 0.3, 'none'],
  punch: ['Punch in', 'steps', 'pixels', 'tiles', 'none', 'none', 0.8, 'none'],
  signal: ['Signal loss', 'cut', 'static', 'all', 'hunt', 'none', 0.3, 'none'],
  rise: ['Static rise', 'zoom', 'static', 'up', 'pull', 'none', 0, 'none'],
  leak: ['Light leak', 'zoom', 'grain', 'left', 'pull', 'leak', 0, 'none'],
  pull: ['Focus pull', 'zoom', 'none', 'all', 'pull', 'none', 0, 'none'],
  hunt: ['Focus hunt', 'over', 'none', 'all', 'hunt', 'none', 0, 'none'],
  tiles: ['Tile drop', 'snap', 'grain', 'tiles', 'slip', 'none', 0.5, 'none'],
  streak: ['Streak down', 'zoom', 'smear', 'down', 'slip', 'none', 0, 'none'],
};
const LENS_DEFAULTS = {
  camMix: 'ready', //    CAM_MIXES: each zoom the one below, another ready-made one, or any parts
  camMove: 'zoom', //    CAM_MOVES
  camBreak: 'grain', //  CAM_BREAKS
  camFrom: 'all', //     CAM_FROM
  camFocus: 'slip', //   CAM_FOCUS
  camLight: 'iris', //   CAM_LIGHT
  camScan: 'none', //    CAM_SCANS
  camShake: 0.2, //      0–1
  camSpeed: 0.6, //      0–1: how short it is (GenLens.times)
  camGrain: 0.6, //      0–1: how coarse and scattered the break-up is
  camBlur: 0.6, //       0–1: how far out of focus it goes
  camView: 'on', //      'on' | 'off': the camera's settings along the top
};
Object.assign(GEN_LOOK_BASE, LENS_DEFAULTS);

const GenLens = {
  RATE: 24, //   pictures of grain a second
  BLADES: 7, //  of the iris
  TILE: 256, //  the side of a pattern of grain
  PARTS: 6, //   the grains are in so many lots, each thrown its own way
  STOPS: ['1.4', '2', '2.8', '4', '5.6', '8', '11', '16', '22'],
  LONGER: { triple: 2.6, iris: 1.7, scan: 1.6 }, // how much longer than the others these take

  smooth(k) {
    const p = clamp(k, 0, 1);
    return p * p * p * (p * (p * 6 - 15) + 10);
  },

  /* a recipe's settings, tidied (Generators.normalise) */
  normalise(gen, pick) {
    for (const [key, list] of [
      ['camMix', CAM_MIXES],
      ['camMove', CAM_MOVES],
      ['camBreak', CAM_BREAKS],
      ['camFrom', CAM_FROM],
      ['camFocus', CAM_FOCUS],
      ['camLight', CAM_LIGHT],
      ['camScan', CAM_SCANS],
    ])
      gen[key] = pick(gen[key], list, LENS_DEFAULTS[key]);
    gen.camView = gen.camView === 'off' ? 'off' : 'on';
    for (const key of ['camShake', 'camSpeed', 'camGrain', 'camBlur'])
      gen[key] = clamp(Number(gen[key]) || 0, 0, 1);
  },

  /* a ready-made one as a recipe's settings */
  settingsOf(name) {
    const [, camMove, camBreak, camFrom, camFocus, camLight, camShake, camScan] = CAM_SHOTS[name];
    return { camMove, camBreak, camFrom, camFocus, camLight, camShake, camScan };
  },
  /* the ready-made one a recipe's settings are, or '' */
  nameOf(gen) {
    const same = (name) => Object.entries(this.settingsOf(name)).every(([key, value]) => gen[key] === value);
    return Object.keys(CAM_SHOTS).find(same) || '';
  },

  /* transition number i of a recipe → { name, move, breaks, from, focus, light, shake, scan } */
  pick(gen, seed, i) {
    let own = gen;
    let name = '';
    if (gen.camMix === 'ready') {
      // (all of them before any comes again)
      const names = Object.keys(CAM_SHOTS);
      // (steps with no divisor in common with how many there are)
      const common = (a, b) => (b ? common(b, a % b) : a);
      const steps = names.map((_, k) => k).filter((k) => k > 2 && common(k, names.length) === 1);
      const step = steps[Math.floor(GenShow.hash(seed, 0, 251) * steps.length)];
      name = names[mod(Math.floor(GenShow.hash(seed, 0, 252) * names.length) + i * step, names.length)];
      own = this.settingsOf(name);
    } else if (gen.camMix === 'any') {
      const one = (list, salt) => {
        const keys = Object.keys(list);
        return keys[Math.floor(GenShow.hash(seed, i, salt) * keys.length)];
      };
      own = {
        camMove: one(CAM_MOVES, 253),
        camBreak: one(CAM_BREAKS, 254),
        camFrom: one(CAM_FROM, 255),
        camFocus: one(CAM_FOCUS, 256),
        camLight: one(CAM_LIGHT, 257),
        // (one in three has a scan)
        camScan: GenShow.hash(seed, i, 259) < 0.35 ? one(CAM_SCANS, 260) : 'none',
        camShake: gen.camShake,
      };
      // (something has to happen to the picture)
      if (own.camBreak === 'none' && own.camFocus === 'none' && own.camScan === 'none')
        own.camBreak = 'grain';
    }
    return {
      name,
      move: own.camMove,
      breaks: gen.camGrain > 0 ? own.camBreak : 'none',
      from: own.camFrom,
      focus: gen.camBlur > 0 ? own.camFocus : 'none',
      light: own.camLight,
      shake: own.camShake,
      scan: own.camScan || 'none',
    };
  },

  /* how long each stage of a shot takes, in beats, the move no longer than `most` */
  times(gen, shot, most = 9) {
    const each = 0.3 * 5 ** (1 - (gen.camSpeed ?? LENS_DEFAULTS.camSpeed));
    const { LONGER } = this;
    const longer = Math.max(
      shot.move === 'triple' ? LONGER.triple : 1,
      shot.light === 'iris' ? LONGER.iris : 1,
      shot.scan !== 'none' ? LONGER.scan : 1
    );
    const move = Math.min(most, each * longer);
    const own = Math.min(move, each);
    // (a triple zoom has had its focus on the way)
    return { move, sharpen: own * (shot.move === 'triple' ? 0.6 : 1.1 * Math.min(longer, 1.6)), soft: own };
  },

  /* ── the camera's way ── */

  /* `k` (0–1) of the way through the move → [how much of the zoom is done, how much of the way across] */
  way(move, k) {
    if (k <= 0) return [0, 0];
    if (k >= 1) return [1, 1];
    if (move === 'cut') return k < 0.5 ? [0, 0] : [1, 1];
    if (move === 'snap') return [1 - (1 - k) ** 4, 1 - (1 - k) ** 4];
    if (move === 'over') {
      const p = 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2; // (a tenth too far, then back)
      return [p, p];
    }
    if (move === 'steps') {
      const p = Math.min(1, (Math.floor(k * 3) + GenShow.out(((k * 3) % 1) * 2.2)) / 3);
      return [p, p];
    }
    if (move === 'triple') {
      const [i, go] = this.burst(k);
      const p = (i + go ** 3 * (4 - 3 * go)) / 3; // (each eases in, and stops short)
      return [p, p];
    }
    // (first across, and only then in: what it goes to is in the middle all the way)
    if (move === 'whip') return [this.smooth((k - 0.4) / 0.6), this.smooth(k / 0.4)];
    return [this.smooth(k), this.smooth(k)];
  },

  /* a triple zoom `k` of the way: which of its three it is, and how far that is (1: the pause after it) */
  burst(k) {
    const i = Math.min(2, Math.floor(k * 3));
    return [i, clamp((k * 3 - i) / 0.74, 0, 1)];
  },

  /* the shake as it lands, `b` beats after it began → [x, y], in views */
  shaken({ shake }, b, { move }, way) {
    const since = b - move * 0.6;
    if (!(shake > 0) || since <= 0 || since > 2.5) return [0, 0];
    const far = 0.035 * shake * Math.exp(-since / 0.22) * Math.sin(since * 2 * Math.PI * 3.5);
    return [Math.cos(way) * far, Math.sin(way) * far];
  },

  /* ── how much of each ── */

  /* All levels `b` beats into a transition → { shot, b, times, grain (how broken up), rush (how fast it goes), iris (1: shut),
     light, soft, scan (how far over the picture) }, 0–1 each. */
  at(b, times, shot, gen) {
    const out = { shot, b, times, grain: 0, rush: 0, iris: 0, light: 0, soft: 0, scan: 0 };
    const { move, sharpen, soft } = times;
    const clear = move + sharpen;
    const end = clear + soft;
    if (b <= 0 || b >= end) return out;
    const ease = (k) => this.smooth(k);
    if (shot.breaks !== 'none') out.grain = Math.min(this.cover(b, 0, times, shot)[0], this.cover(b, 1, times, shot)[1]); // prettier-ignore
    const k = clamp(b / move, 0, 1);
    const go = shot.move === 'triple' ? this.burst(k)[1] : k;
    out.rush = 16 * (go * (1 - go)) ** 2;
    // (shut before the view is half way, open again on where it got to)
    if (shot.light === 'iris') out.iris = ease(b / (move * 0.42)) * (1 - ease((b - move * 0.7) / (clear - move * 0.7))); // prettier-ignore
    if (shot.scan !== 'none') {
      // over a broken up picture it goes as that gathers
      const [from, to] =
        shot.breaks !== 'none' ? [move * 0.75, clear - sharpen * 0.1] : [0, move + sharpen * 0.6];
      const p = shot.scan === 'cross' ? b / clear : (b - from) / (to - from);
      if (p > 0 && p < 1) out.scan = p * p * (3 - 2 * p);
    }
    if (shot.light === 'shutter' || shot.light === 'leak') out.light = clamp(b / (shot.light === 'leak' ? clear : move), 0, 1); // prettier-ignore
    const slip = (x) => (x > 0 && x < 1 ? Math.sin(Math.PI * x ** 0.75) ** 2 : 0); // (sooner out of focus than back in it)
    const x = (b - clear) / soft;
    if (shot.focus === 'slip') out.soft = slip(x);
    if (shot.focus === 'each' && k < 1) out.soft = Math.sin(Math.PI * go) ** 2;
    if (shot.focus === 'pull')
      out.soft =
        ease(b / (move * 0.8)) * (1 - ease((b - move - sharpen * 0.5) / (sharpen * 0.5 + soft * 0.8)));
    if (shot.focus === 'hunt') {
      const first = ease(b / (move * 0.8)) * (1 - ease((b - move) / sharpen));
      out.soft = Math.max(first, 0.8 * slip(x / 0.55), 0.35 * slip((x - 0.55) / 0.45));
    }
    return out;
  },

  /* How far a strip that comes `late` (0: first, 1: last) has [broken up, come together again]: the same side first both
     times, so it goes over the picture like a wipe. */
  cover(b, late, { move, sharpen }, { from, move: how }) {
    const wipes = from !== 'all';
    if (how === 'triple') {
      // (once in each of its three)
      if (b >= move) return [0, 0];
      const p = ((b / move) * 3) % 1;
      const later = wipes ? late * 0.25 : 0;
      return [this.smooth((p - later) / 0.2), 1 - clamp((p - 0.45 - later) / 0.3, 0, 1)];
    }
    const rise = move * (wipes ? 0.25 : 0.35);
    const begin = wipes ? late * move * 0.45 : 0;
    const back = move * 0.75 + (wipes ? late * sharpen * 0.65 : 0);
    const fall = move * 0.25 + sharpen * (wipes ? 0.35 : 1);
    return [this.smooth((b - begin) / rise), 1 - clamp((b - back) / fall, 0, 1)];
  },

  /* the strips, rings or tiles a break-up goes over a picture in → [{ late, path(ctx) }, …] */
  strips(from, w, h, seed, [cx, cy]) {
    if (from === 'all') return [{ late: 0, path: (ctx) => ctx.rect(0, 0, w, h) }];
    const list = [];
    if (from === 'tiles') {
      const [across, down] = [Math.max(3, Math.round((w / h) * 6)), 6];
      for (let i = 0; i < across * down; i++) {
        const [x0, x1] = [i % across, (i % across) + 1].map((v) => Math.round((v * w) / across));
        const [y0, y1] = [0, 1].map((v) => Math.round(((Math.floor(i / across) + v) * h) / down));
        list.push({ late: GenShow.hash(seed, i, 258), path: (ctx) => ctx.rect(x0, y0, x1 - x0, y1 - y0) });
      }
      return list;
    }
    const N = 24;
    for (let i = 0; i < N; i++) {
      const late = i / (N - 1);
      if (from === 'out' || from === 'in') {
        const r = this.furthest(w, h, [cx, cy]) / N;
        const k = from === 'out' ? i : N - 1 - i;
        list.push({
          late,
          path: (ctx) => {
            ctx.arc(cx * w, cy * h, r * (k + 1), 0, 2 * Math.PI);
            if (k) ctx.arc(cx * w, cy * h, r * k, 0, 2 * Math.PI, true);
          },
        });
        continue;
      }
      const flat = from === 'left' || from === 'right';
      const k = from === 'left' || from === 'up' ? N - 1 - i : i;
      const [a, b] = [k, k + 1].map((v) => Math.round((v * (flat ? w : h)) / N));
      list.push({ late, path: (ctx) => (flat ? ctx.rect(a, 0, b - a, h) : ctx.rect(0, a, w, b - a)) });
    }
    return list;
  },

  /* from the spot to the furthest corner of a picture */
  furthest: (w, h, [cx, cy]) => Math.hypot(Math.max(cx, 1 - cx) * w, Math.max(cy, 1 - cy) * h),

  /* how wide the blur is, in output pixels */
  reach: (box, soft, gen) => Math.min(box.w, box.h) * 0.028 * soft * gen.camBlur,

  /* ── the picture ── */

  /* A map in `box` through the lens, `one` being GenShow.shot's answer; `draw(ctx, box, state, gen)` draws it sharp. */
  picture(pen, box, one, draw) {
    const { ctx } = pen;
    const { gen, its, state } = one;
    const { lens } = one.m;
    const sharp = (to = ctx, at = box, more = {}) => draw(to, at, { ...its, ...more }, gen);
    if (!['grain', 'rush', 'iris', 'light', 'soft', 'scan'].some((key) => lens[key] > 0)) return sharp();
    const seed = one.seed + one.m.n * 97;
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    if (lens.soft < 1 / 3) sharp();
    if (lens.soft > 0) this.blur(pen, box, gen, lens.soft, sharp);
    if (lens.grain > 0) this.broken(pen, box, gen, lens, seed, state.uTime, sharp);
    if (lens.scan > 0) GenScan.paint(pen, box, one, sharp);
    if (lens.light > 0) this[lens.shot.light](pen, box, lens);
    if (lens.iris > 0) this.iris(pen, box, lens);
    ctx.restore();
  },

  canvases: {},
  /* a kept canvas's context, emptied, at this size */
  sheet(name, w, h) {
    const ctx = (this.canvases[name] ||= new OffscreenCanvas(1, 1).getContext('2d'));
    const { canvas } = ctx;
    Compositor.use(canvas);
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);
    return ctx;
  },

  /* Patterns of grain, made once, see-through but for their grains: `parts` have each point in one of PARTS lots,
     `levels[k]` has k of LEVELS of the points, each level all of the one before */
  LEVELS: 10,
  tiles: null,
  patterns() {
    if (this.tiles) return this.tiles;
    const { TILE, PARTS, LEVELS } = this;
    const make = (salt, count, has) => {
      const random = seededRandom(salt);
      const points = Array.from({ length: TILE * TILE }, () => random());
      return Array.from({ length: count }, (_, k) => {
        const canvas = new OffscreenCanvas(TILE, TILE);
        const ctx = canvas.getContext('2d');
        const image = ctx.createImageData(TILE, TILE);
        points.forEach((v, i) => (image.data[i * 4 + 3] = has(v, k) ? 255 : 0));
        ctx.putImageData(image, 0, 0);
        return ctx.createPattern(canvas, 'repeat');
      });
    };
    this.tiles = {
      parts: make(9101, PARTS, (v, k) => Math.floor(v * PARTS) === k),
      levels: make(9102, LEVELS + 1, (v, k) => v * LEVELS < k),
    };
    return this.tiles;
  },

  /* a pattern over all of `to`, w × h, laid somewhere else in each slot; in `colour`, or see-through but for its points */
  lay(to, w, h, pattern, [across, down], colour) {
    const [x, y] = [across, down].map((v) => Math.floor(v * this.TILE));
    to.translate(-x, -y);
    to.fillStyle = pattern;
    to.fillRect(x, y, w, h);
    to.translate(x, y);
    if (!colour) return;
    to.globalCompositeOperation = 'source-in';
    to.fillStyle = colour;
    to.fillRect(0, 0, w, h);
    to.globalCompositeOperation = 'source-over';
  },

  /* The broken up picture over the sharp one, as far as each strip of it is. */
  broken(pen, box, gen, lens, seed, time, sharp) {
    const { ctx } = pen;
    const { shot, b, times, grain } = lens;
    const short = Math.min(box.w, box.h);
    const size = Math.ceil(grain * 4) / 4; // (it sharpens in steps)
    const big = { grain: 0.013, pixels: 0.06, static: 0.009, smear: 0.007 }[shot.breaks];
    const block = Math.max(1, Math.round(short / 700), Math.round(short * big * gen.camGrain * size));
    const [w, h] = [Math.max(1, Math.round(box.w / block)), Math.max(1, Math.round(box.h / block))];
    const slot = Math.floor(time * this.RATE);
    const hash = (salt) => GenShow.hash(seed, slot, salt);
    // (drawn finer than its points, or lines close together would run into one bright patch)
    const finer = Math.min(shot.breaks === 'pixels' ? 8 : 3, block);
    const [fw, fh] = [w * finer, h * finer];
    const fine = this.sheet('fine', fw, fh);
    fine.setTransform(fw / box.w, 0, 0, fh / box.h, 0, 0);
    sharp(fine, { x: 0, y: 0, w: box.w, h: box.h }, { block: Math.round(block / finer) });
    const whole = this.sheet('whole', w, h);
    whole.imageSmoothingEnabled = true;
    whole.imageSmoothingQuality = 'medium';
    whole.drawImage(fine.canvas, 0, 0, w, h);
    const out = this.sheet('out', w, h);
    out.imageSmoothingEnabled = false;
    this[shot.breaks]({ pen, gen, lens, whole, out, w, h, hash, seed, slot, unit: short / block });
    // point by point the sharp picture shows through
    const { levels } = this.patterns();
    const mask = this.sheet('lot', w, h);
    const [x, y] = [hash(337), hash(338)].map((v) => Math.floor(v * this.TILE));
    let all = true;
    for (const { late, path } of this.strips(shot.from, w, h, seed, lens.centre)) {
      const [up, down] = this.cover(b, late, times, shot);
      const level = Math.ceil(Math.min(1, Math.min(up, down) * 1.6) * this.LEVELS);
      if (level < this.LEVELS) all = false;
      if (!level) continue;
      mask.save();
      mask.beginPath();
      path(mask);
      mask.clip();
      mask.translate(-x, -y);
      mask.fillStyle = levels[level];
      mask.fillRect(x, y, w, h);
      mask.restore();
    }
    if (!all) {
      out.globalAlpha = 1;
      out.globalCompositeOperation = 'destination-in';
      out.drawImage(mask.canvas, 0, 0);
    }
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(out.canvas, box.x, box.y, box.w, box.h);
    ctx.imageSmoothingEnabled = smooth;
  },

  /* specks lit by nothing and points lost: `many` of LEVELS each */
  dust({ pen, gen, out, w, h, hash }, many, alpha) {
    const { levels } = this.patterns();
    for (const [salt, colour, share, count] of [
      [331, gen.back, 0.75, many + 1],
      [333, pen.ink, 0.5, many],
      [335, pen.accent, 0.75, Math.min(1, many)],
    ]) {
      if (!count) continue;
      const dust = this.sheet('lot', w, h);
      this.lay(dust, w, h, levels[count], [hash(salt), hash(salt + 1)], colour);
      out.globalAlpha = share * alpha;
      out.drawImage(dust.canvas, 0, 0);
    }
    out.globalAlpha = 1;
  },

  /* film grain: its points in lots, thrown apart, outward while it rushes in */
  grain(all) {
    const { gen, lens, whole, out, w, h, hash, unit } = all;
    const { grain, rush } = lens;
    const { parts } = this.patterns();
    const far = unit * 0.032 * gen.camGrain * grain ** 1.5;
    for (let k = 0; k < this.PARTS; k++) {
      const lot = this.sheet('lot', w, h);
      this.lay(lot, w, h, parts[k], [hash(301), hash(302)]);
      lot.globalCompositeOperation = 'source-in';
      lot.imageSmoothingEnabled = false;
      const way = hash(310 + k) * 2 * Math.PI;
      const thrown = far * Math.sqrt(hash(320 + k));
      const grown = 1 + (rush * 0.3 * k) / this.PARTS;
      const [dx, dy] = [Math.cos(way) * thrown, Math.sin(way) * thrown].map(Math.round);
      lot.drawImage(whole.canvas, dx - (w * (grown - 1)) / 2, dy - (h * (grown - 1)) / 2, w * grown, h * grown); // prettier-ignore
      out.drawImage(lot.canvas, 0, 0);
    }
    this.dust(all, Math.round(this.LEVELS * 0.32 * grain), Math.min(1, grain * 1.5));
  },

  /* big, clean pixels (lines thin out in them, so a little brighter) */
  pixels({ whole, out, w, h, gen }) {
    out.fillStyle = gen.back;
    out.fillRect(0, 0, w, h);
    out.drawImage(whole.canvas, 0, 0);
    out.globalCompositeOperation = 'lighter';
    out.globalAlpha = 0.7;
    out.drawImage(whole.canvas, 0, 0);
    out.globalAlpha = 1;
    out.globalCompositeOperation = 'source-over';
  },

  /* a set that lost its signal: rows torn sideways, and snow */
  static(all) {
    const { lens, whole, out, w, h, hash, seed, slot } = all;
    let y = 0;
    for (let i = 0; y < h; i++) {
      const high = 1 + Math.floor(GenShow.hash(seed + slot, i, 341) * 9);
      const torn = GenShow.hash(seed + slot, i, 342);
      const shift = Math.round((torn - 0.5) * w * (torn > 0.85 || torn < 0.15 ? 0.5 : 0.08) * lens.grain);
      for (const x of [shift, shift - Math.sign(shift || 1) * w]) out.drawImage(whole.canvas, 0, y, w, high, x, y, w, high); // prettier-ignore
      y += high;
    }
    this.dust(all, Math.round(this.LEVELS * 0.55 * lens.grain), 1);
    // a brighter bar rolls through
    const roll = ((hash(343) * 0.1 + lens.b * 1.7) % 1) * h * 1.3 - h * 0.15;
    out.globalCompositeOperation = 'source-atop';
    out.globalAlpha = 0.16 * lens.grain;
    out.fillStyle = all.pen.ink;
    out.fillRect(0, roll, w, h * 0.12);
    out.globalAlpha = 1;
    out.globalCompositeOperation = 'source-over';
  },

  /* drawn out into streaks along the way it wipes (or across) */
  smear({ gen, lens, whole, out, w, h }) {
    const tall = ['up', 'down'].includes(lens.shot.from);
    const few = Math.max(2, Math.round((tall ? h : w) / (1 + 60 * gen.camGrain * lens.grain)));
    const thin = this.sheet('lot', tall ? w : few, tall ? few : h);
    thin.imageSmoothingEnabled = true;
    thin.imageSmoothingQuality = 'medium';
    thin.drawImage(whole.canvas, 0, 0, thin.canvas.width, thin.canvas.height);
    out.fillStyle = gen.back;
    out.fillRect(0, 0, w, h);
    out.imageSmoothingEnabled = true;
    for (const way of ['source-over', 'lighter']) {
      out.globalCompositeOperation = way;
      out.drawImage(thin.canvas, 0, 0, w, h);
    }
    out.globalCompositeOperation = 'source-over';
  },

  /* the corners of the iris's opening round a point */
  opening(x, y, r, turn = 0) {
    return Array.from({ length: this.BLADES }, (_, i) => {
      const a = turn + (i / this.BLADES) * 2 * Math.PI;
      return [x + Math.cos(a) * r, y + Math.sin(a) * r];
    });
  },

  /* Out of focus: each point spread over the shape of the iris, a little too bright, as wide open. Two rounds of a few
     copies each make as smooth a one as 64 would, at a quarter of the size. */
  blur(pen, box, gen, soft, sharp) {
    const { ctx } = pen;
    const FEWER = 4;
    const [w, h] = [box.w, box.h].map((long) => Math.max(1, Math.round(long / FEWER)));
    const half = this.sheet('whole', w * 2, h * 2);
    half.setTransform((w * 2) / box.w, 0, 0, (h * 2) / box.h, 0, 0);
    sharp(half, { x: 0, y: 0, w: box.w, h: box.h });
    const r = this.reach(box, soft, gen) / FEWER;
    let from = half.canvas;
    for (const [name, share, turn] of [
      ['lot', 0.6, 0.2],
      ['out', 0.4, 0.2 + Math.PI / this.BLADES],
    ]) {
      const to = this.sheet(name, w, h);
      to.imageSmoothingEnabled = true;
      to.globalCompositeOperation = 'lighter';
      const spots = [...this.opening(0, 0, r * share, turn), [0, 0]];
      to.globalAlpha = 1.08 / spots.length;
      for (const [x, y] of spots) to.drawImage(from, x, y, w, h);
      from = to.canvas;
    }
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = true;
    // (a little bigger, as a lens does when its focus moves: the spread falls short at the edges)
    const more = r * FEWER;
    pen.dim(Math.min(1, soft * 3), () =>
      ctx.drawImage(from, box.x - more, box.y - more, box.w + more * 2, box.h + more * 2)
    );
    ctx.imageSmoothingEnabled = smooth;
  },

  /* how much is seen of the marks on the land: they go with the picture when it breaks up, blurs or is covered */
  marks({ grain, soft, light, iris, scan, shot }) {
    if (shot.light === 'shutter' && light > 0 && light < 1) return 0;
    if (scan > 0 && GenScan.reveals(shot)) return 0;
    return 1 - clamp(Math.max(grain * 2, soft * 1.5, iris * 3), 0, 1);
  },

  /* places out of focus: discs the shape of the iris, over the land's marks, which go while it lasts */
  discs(pen, box, gen, { soft, grain, iris }, points) {
    const r = this.reach(box, soft, gen) * 1.5;
    const alpha = soft * (1 - grain) * (1 - clamp(iris * 3, 0, 1));
    if (r < 1 || alpha <= 0) return;
    for (const { x, y } of points) {
      pen.shape(this.opening(x, y, r, 0.2), 0.34 * alpha, pen.accent);
      pen.shape(this.opening(x, y, r * 0.86, 0.2), 0.16 * alpha, pen.accent);
    }
  },

  /* ── the light ── */

  /* the iris's blades over the picture, open to shut round the spot */
  iris(pen, box, { iris: closed, centre }) {
    const { ctx, t } = pen;
    const [x, y] = [box.x + box.w * centre[0], box.y + box.h * centre[1]];
    const corner = this.furthest(box.w, box.h, centre);
    const r = Math.max(0.01, corner * 1.15 * (1 - closed));
    const points = this.opening(x, y, r, 0.35 + closed * 0.9);
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
    ctx.fillStyle = pen.paper;
    ctx.fill('evenodd');
    // each blade's edge goes on past the opening
    ctx.beginPath();
    points.forEach(([px, py], i) => {
      const [qx, qy] = points[(i + 1) % points.length];
      const long = (corner * 2) / Math.hypot(qx - px, qy - py);
      ctx.moveTo(px, py);
      ctx.lineTo(px + (qx - px) * long, py + (qy - py) * long);
    });
    pen.dim(0.55, () => pen.stroke(Math.max(0.05, 1 / t), pen.ink));
  },

  /* A focal-plane shutter: one curtain goes over the picture, the next opens it again, the way the break-up goes. */
  shutter(pen, box, { light, shot }) {
    const { ctx, t } = pen;
    const flat = ['left', 'right'].includes(shot.from);
    const back = ['left', 'up'].includes(shot.from);
    const long = flat ? box.w : box.h;
    // what is covered: from the second curtain's edge to the first's
    let [a, b] = [this.smooth((light - 0.45) / 0.55), this.smooth(light / 0.55)].map((k) => k * long);
    if (back) [a, b] = [long - b, long - a];
    if (b - a < 0.5) return;
    ctx.fillStyle = pen.paper;
    if (flat) ctx.fillRect(box.x + a, box.y, b - a, box.h);
    else ctx.fillRect(box.x, box.y + a, box.w, b - a);
    ctx.beginPath();
    for (const edge of [a, b]) {
      if (edge < 1 || edge > long - 1) continue;
      ctx.moveTo(flat ? box.x + edge : box.x, flat ? box.y : box.y + edge);
      ctx.lineTo(flat ? box.x + edge : box.x + box.w, flat ? box.y + box.h : box.y + edge);
    }
    pen.dim(0.6, () => pen.stroke(Math.max(0.05, 1 / t), pen.ink));
  },

  /* light that got into the camera: a glow that comes from one side and goes over the film */
  leak(pen, box, { light, shot }) {
    const { ctx } = pen;
    const way = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }[shot.from] ?? 0.5;
    const far = Math.hypot(box.w, box.h) / 2;
    const at = GenShow.mix(-1.2, 0.9, GenShow.out(light)) * far;
    const [x, y] = [box.x + box.w / 2 + Math.cos(way) * at, box.y + box.h / 2 + Math.sin(way) * at];
    const glow = ctx.createRadialGradient(x, y, 0, x, y, far * 1.1);
    const alpha = 0.5 * Math.sin(Math.PI * light) ** 1.5;
    for (const [stop, share] of [
      [0, 1],
      [0.35, 0.55],
      [1, 0],
    ])
      glow.addColorStop(
        stop,
        pen.accent.replace('rgb(', 'rgba(').replace(')', `,${(alpha * share).toFixed(3)})`)
      );
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = glow;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.globalCompositeOperation = 'source-over';
  },

  /* ── the settings ── */

  /* what the camera is set to → [text, …] */
  settings({ lens, magnified, at }, when) {
    const { grain, rush, iris, soft } = lens;
    const stop = this.STOPS[clamp(Math.round(4 + 4 * iris - 4 * soft), 0, this.STOPS.length - 1)];
    const shutter = rush > 0.5 ? 15 : rush > 0.1 ? 60 : 250;
    const film = [400, 800, 1600, 3200][Math.min(3, Math.round(grain * 3))];
    const held = at >= when.lock && at < when.leave && grain < 0.05 && soft < 0.05;
    return [
      `${Math.round(24 * magnified)}MM`,
      `F/${stop}`,
      `1/${shutter}`,
      `ISO ${film}`,
      held ? 'AF LOCK' : 'AF',
    ];
  },
};
