/* genlens.js: the camera the zoom-in map is seen through (genseek.js): each zoom breaks the picture up into film grain,
 * which gathers again smaller and smaller until it is sharp; then the focus slips for a moment. With the camera on, an iris
 * closes down over the zoom, a split-image rangefinder comes together as the focus lands, places out of focus are discs the
 * shape of the iris, and a line of settings says what the camera does.
 *
 * Defines: LENS_DEFAULTS, GEN_REFOCUS, GenLens
 *
 * `at` says how much of each there is at a moment of the cycle: a function of the time since the zoom began and nothing else,
 * never of the beats of a track. The grain's pattern is hashed from the recipe and the picture's time in slots of 1/RATE s.
 * All sizes come from the cell's output pixels, so the preview matches the render. A sharp picture is drawn as it is on
 * every other map: none of this costs anything between the zooms.
 */
'use strict';

const GEN_REFOCUS = { blur: 'Blur', blue: 'Blue', both: 'Both', none: 'None' };
const LENS_DEFAULTS = {
  grain: 0.6, //        0–1: how coarse and how scattered the picture gets in a zoom
  refocus: 'blur', //   GEN_REFOCUS: the moment after the picture is sharp again
  lens: 'on', //        'on' | 'off': the iris, the rangefinder and the settings
};
Object.assign(GEN_LOOK_BASE, LENS_DEFAULTS);

const GenLens = {
  RATE: 24, //   pictures of grain a second
  BLADES: 7, //  of the iris
  TILE: 256, //  the side of a pattern of grain
  PARTS: 6, //   the grains are in so many lots, each thrown its own way
  STOPS: ['1.4', '2', '2.8', '4', '5.6', '8', '11'],
  BLUE: '#2a62ff',

  /* how much of each, `b` beats after a zoom began that takes `move` and is sharp again after `sharpen` more
     → { grain, rush (how fast it goes), iris (how far closed), soft, cool, split }, 0–1 each */
  at(b, { move, sharpen, soft = 0 }, gen, most = 1) {
    const none = { grain: 0, rush: 0, iris: 0, soft: 0, cool: 0, split: 0 };
    const clear = move + sharpen;
    if (b <= 0 || b >= clear + soft) return none;
    const ease = (k) => GenSeek.smooth(k);
    const up = ease(b / (move * 0.35));
    const out = { ...none };
    if (gen.grain > 0) out.grain = most * up * clamp((clear - b) / (sharpen + move * 0.25), 0, 1);
    const k = clamp(b / move, 0, 1);
    out.rush = most * 16 * (k * (1 - k)) ** 2;
    if (gen.lens === 'on') out.iris = most * ease(b / (move * 0.5)) * (1 - ease((b - move * 0.7) / (clear - move * 0.7))); // prettier-ignore
    if (soft > 0 && b > clear) {
      const slip = Math.sin(Math.PI * ((b - clear) / soft) ** 0.75) ** 2; // (sooner out of focus than back in it)
      if (['blur', 'both'].includes(gen.refocus)) out.soft = slip;
      if (['blue', 'both'].includes(gen.refocus)) out.cool = slip;
    }
    if (gen.lens === 'on' && soft > 0) {
      const from = move * 0.85;
      out.split = ease((b - from) / 0.25) * (1 - ease((b - clear - soft + 0.3) / 0.3));
    }
    return out;
  },

  /* how wide the blur is, in output pixels */
  reach: (box, soft) => Math.min(box.w, box.h) * 0.017 * soft,

  /* ── the picture ── */

  /* The map in `box` through the lens; `draw(ctx, box, state, gen)` draws it sharp. */
  picture(pen, box, shot, draw) {
    const { ctx } = pen;
    const { gen, its } = shot;
    const { grain, rush, iris, soft, cool, split } = shot.m.lens;
    const level = Math.ceil(Math.min(1, grain * 1.6) * this.LEVELS); // how much of it is grain
    const sharp = (to = box, state = its) => draw(ctx, to, state, gen);
    if (!(level || rush || iris || soft || cool || split)) return sharp();
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    if (level < this.LEVELS) sharp();
    if (level) this.grains(pen, box, shot, draw, grain, rush, level);
    if (soft > 0) this.blur(pen, box, shot, draw, soft);
    if (split > 0) this.rangefinder(pen, box, shot, sharp, split);
    if (cool > 0) {
      ctx.globalCompositeOperation = 'color';
      ctx.fillStyle = this.BLUE;
      pen.dim(cool * 0.9, () => ctx.fillRect(box.x, box.y, box.w, box.h));
      ctx.globalCompositeOperation = 'source-over';
    }
    if (iris > 0) this.iris(pen, box, iris);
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

  /* The picture as grains: drawn with few, big pixels, its points in lots thrown apart (outward while it rushes in), some
     of them lost and some lit by nothing. */
  grains(pen, box, shot, draw, grain, rush, level) {
    const { ctx } = pen;
    const { gen, its, state, seed } = shot;
    const short = Math.min(box.w, box.h);
    const size = Math.ceil(grain * 4) / 4; // (it sharpens in steps)
    const block = Math.max(1, Math.round(short / 700), Math.round(short * 0.013 * gen.grain * size));
    const [w, h] = [Math.max(1, Math.round(box.w / block)), Math.max(1, Math.round(box.h / block))];
    const slot = Math.floor(state.uTime * this.RATE);
    const hash = (salt) => GenShow.hash(seed, slot, salt);
    const { parts, levels } = this.patterns();
    // a pattern laid somewhere else in each slot
    const lay = (to, pattern, salt, colour) => {
      const [x, y] = [hash(salt), hash(salt + 1)].map((v) => Math.floor(v * this.TILE));
      to.translate(-x, -y);
      to.fillStyle = pattern;
      to.fillRect(x, y, w, h);
      to.translate(x, y);
      if (!colour) return;
      to.globalCompositeOperation = 'source-in';
      to.fillStyle = colour;
      to.fillRect(0, 0, w, h);
      to.globalCompositeOperation = 'source-over';
    };
    // (drawn finer than its grains, or lines close together would run into one bright patch)
    const finer = Math.min(3, block);
    const [fw, fh] = [w * finer, h * finer];
    const fine = this.sheet('fine', fw, fh);
    fine.setTransform(fw / box.w, 0, 0, fh / box.h, 0, 0);
    draw(fine, { x: 0, y: 0, w: box.w, h: box.h }, { ...its, block: Math.round(block / finer) }, gen);
    const whole = this.sheet('whole', w, h);
    whole.imageSmoothingEnabled = true;
    whole.imageSmoothingQuality = 'medium';
    whole.drawImage(fine.canvas, 0, 0, w, h);
    const out = this.sheet('out', w, h);
    out.imageSmoothingEnabled = false;
    const far = (short / block) * 0.032 * gen.grain * grain ** 1.5;
    for (let k = 0; k < this.PARTS; k++) {
      const lot = this.sheet('lot', w, h);
      lay(lot, parts[k], 301);
      lot.globalCompositeOperation = 'source-in';
      lot.imageSmoothingEnabled = false;
      const way = hash(310 + k) * 2 * Math.PI;
      const thrown = far * Math.sqrt(hash(320 + k));
      const grown = 1 + (rush * 0.3 * k) / this.PARTS;
      const [dx, dy] = [Math.cos(way) * thrown, Math.sin(way) * thrown].map(Math.round);
      lot.drawImage(whole.canvas, dx - (w * (grown - 1)) / 2, dy - (h * (grown - 1)) / 2, w * grown, h * grown); // prettier-ignore
      out.drawImage(lot.canvas, 0, 0);
    }
    // static
    const lit = Math.round(this.LEVELS * 0.32 * grain);
    for (const [salt, colour, alpha, many] of [
      [331, gen.back, 0.75, lit + 1],
      [333, pen.ink, 0.5, lit],
      [335, pen.accent, 0.75, Math.min(1, lit)],
    ]) {
      if (!many) continue;
      const dust = this.sheet('lot', w, h);
      lay(dust, levels[many], salt, colour);
      out.globalAlpha = alpha * Math.min(1, grain * 1.5);
      out.drawImage(dust.canvas, 0, 0);
    }
    out.globalAlpha = 1;
    if (level < this.LEVELS) {
      // point by point the sharp picture shows through
      out.globalCompositeOperation = 'destination-in';
      lay(out, levels[level], 337);
    }
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(out.canvas, box.x, box.y, box.w, box.h);
    ctx.imageSmoothingEnabled = smooth;
  },

  /* the corners of the iris's opening round a point */
  opening(x, y, r, turn = 0) {
    return Array.from({ length: this.BLADES }, (_, i) => {
      const a = turn + (i / this.BLADES) * 2 * Math.PI;
      return [x + Math.cos(a) * r, y + Math.sin(a) * r];
    });
  },

  /* Out of focus: each point spread over the shape of the iris. Two rounds of a few copies each make as smooth a one as
     64 would, at a quarter of the size. */
  blur(pen, box, shot, draw, soft) {
    const { ctx } = pen;
    const { gen, its } = shot;
    const FEWER = 4;
    const [w, h] = [box.w, box.h].map((long) => Math.max(1, Math.round(long / FEWER)));
    const half = this.sheet('whole', w * 2, h * 2);
    half.setTransform((w * 2) / box.w, 0, 0, (h * 2) / box.h, 0, 0);
    draw(half, { x: 0, y: 0, w: box.w, h: box.h }, its, gen);
    const r = this.reach(box, soft) / FEWER;
    let from = half.canvas;
    for (const [name, share, turn] of [
      ['lot', 0.6, 0.2],
      ['out', 0.4, 0.2 + Math.PI / this.BLADES],
    ]) {
      const to = this.sheet(name, w, h);
      to.imageSmoothingEnabled = true;
      to.globalCompositeOperation = 'lighter';
      const spots = [...this.opening(0, 0, r * share, turn), [0, 0]];
      to.globalAlpha = (name === 'lot' ? 1.25 : 1.1) / spots.length; // (wide open it is a little brighter)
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

  /* places out of focus: discs the shape of the iris, over the land's marks, which go while it lasts */
  discs(pen, box, { soft, cool }, points) {
    const r = this.reach(box, soft) * 1.5;
    if (r < 1) return;
    const colour = cool > 0.2 ? '#9db8ff' : pen.accent;
    for (const { x, y } of points) {
      pen.shape(this.opening(x, y, r, 0.2), 0.34 * soft, colour);
      pen.shape(this.opening(x, y, r * 0.86, 0.2), 0.16 * soft, colour);
    }
  },

  /* The circle in the middle of a film camera's screen: its two halves show the picture apart, together once in focus. */
  rangefinder(pen, box, shot, sharp, split) {
    const { ctx, t } = pen;
    const { grain, soft } = shot.m.lens;
    const short = Math.min(box.w, box.h);
    const [x, y, r] = [box.x + box.w / 2, box.y + box.h / 2, short * 0.15];
    const apart = short * 0.045 * Math.max(soft, grain);
    if (soft > 0)
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, r, side < 0 ? Math.PI : 0, side < 0 ? 2 * Math.PI : Math.PI);
        ctx.clip();
        ctx.translate(side * apart, 0);
        sharp();
        ctx.restore();
      }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.moveTo(x - r, y);
    ctx.lineTo(x + r, y);
    pen.dim(split * 0.8, () => pen.stroke(Math.max(0.06, 1 / t), pen.accent));
  },

  /* the iris's blades over the picture, `closed` 0–1 */
  iris(pen, box, closed) {
    const { ctx, t } = pen;
    const [x, y] = [box.x + box.w / 2, box.y + box.h / 2];
    const corner = Math.hypot(box.w, box.h) / 2;
    const r = GenShow.mix(corner * 1.25, Math.min(box.w, box.h) * 0.5, closed);
    const points = this.opening(x, y, r, 0.35 + closed * 0.9);
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
    ctx.fillStyle = pen.paper;
    pen.dim(0.9, () => ctx.fill('evenodd'));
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

  /* ── the settings ── */

  /* what the camera is set to → [text, …] */
  settings({ lens, magnified, at }, when) {
    const { grain, rush, iris, soft } = lens;
    const stop = this.STOPS[clamp(Math.round(4 + 2 * iris - 4 * soft), 0, this.STOPS.length - 1)];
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
