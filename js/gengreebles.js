/* gengreebles.js: a frame of small machinery round an endless scroll (gen.greebles): graphs, rulers, codes, barcodes and
 * dots packed into a band, with the waveform, three bars, a time code and the coordinates built in.
 *
 * Defines: GenGreebles
 *
 * `plan` cuts the band up from gen.greebleSeed alone (Re-roll gives it a new one), for one size and thickness: first the
 * places for the waveform, the bars and the codes, then the rest into smaller and smaller boxes, each with a kind of `PARTS`.
 * What never changes is drawn once (`still`) and copied; the rest (LIVE) is drawn every frame, from the clock, the sound and
 * the land under the middle of the picture. Reordering the `random()` calls changes saved frames.
 */
'use strict';

const GenGreebles = {
  /* how thick the band is, in the cell's pixels */
  thick: (gen, short) => (gen.greebles ? Math.round(short * (0.03 + 0.15 * gen.greebleSize)) : 0),

  WORDS: ['SCAN', 'LINK 4', 'DEPTH', 'TRACK', 'SEQ 08', 'GRID', 'SYNC', 'RELAY', 'AUX 2', 'NAV'],
  /* kind → how often */
  PARTS: [['code', 0.22], ['ruler', 0.13], ['dots', 0.14], ['barcode', 0.12], ['graph', 0.14], ['meters', 0.15], ['crosses', 0.1]], // prettier-ignore
  LIVE: ['code', 'dots', 'graph', 'meters'],

  /* ── what goes where ── */

  plan(w, h, edge, seed) {
    const random = seededRandom(seed * 7919 + 101);
    const between = (a, b) => a + (b - a) * random();
    const short = Math.min(w, h);
    const u = clamp(short * 0.0139, 4, 60); // the text's height: 15 at 1080
    // the three things every frame has
    const left = random() < 0.5;
    const foot = random() < 0.75;
    const inner = [w - 2 * edge, h - 2 * edge];
    const long = Math.round(inner[0] * between(0.32, 0.5));
    const wave = { x: Math.round(edge + between(0.06, 0.94) * (inner[0] - long)), y: foot ? h - edge : 0, w: long, h: edge }; // prettier-ignore
    const narrow = edge < u * 5.4; // (the codes turned to run along the side)
    const tall = Math.round(Math.min(inner[1] * 0.4, clamp(edge * 2.1, short * 0.14, short * 0.31)));
    const said = Math.round(Math.min(inner[1] * 0.4, narrow ? u * 17 : Math.min(edge * 0.29, u * 3.1) + u * 4.4)); // prettier-ignore
    const top = Math.round(edge + between(0.15, 0.75) * (inner[1] - tall - said));
    const x = left ? 0 : w - edge;
    const plan = { w, h, edge, u, narrow, left, wave, codes: { x, y: top, w: edge, h: said }, bars: { x, y: top + said, w: edge, h: tall }, parts: [], lines: [] }; // prettier-ignore

    // what's left of each side
    const boxes = [0, w - edge].flatMap((a) => [0, h - edge].map((b) => ({ x: a, y: b, w: edge, h: edge })));
    const rest = (from, to, cut, box) => {
      const pieces = cut ? [[from, cut[0]], [cut[1], to]] : [[from, to]]; // prettier-ignore
      for (const [a, b] of pieces) if (b - a > u * 0.5) boxes.push(box(a, b - a));
    };
    const over = [wave.x, wave.x + wave.w];
    const down = [top, top + said + tall];
    rest(edge, w - edge, foot ? null : over, (a, l) => ({ x: a, y: 0, w: l, h: edge }));
    rest(edge, w - edge, foot ? over : null, (a, l) => ({ x: a, y: h - edge, w: l, h: edge }));
    rest(edge, h - edge, left ? down : null, (a, l) => ({ x: 0, y: a, w: edge, h: l }));
    rest(edge, h - edge, left ? null : down, (a, l) => ({ x: w - edge, y: a, w: edge, h: l }));

    const small = edge < u * 4.7 ? u * 2.7 : u * 3.5;
    const cut = (box) => {
      const across = box.w > box.h;
      const [l, s] = across ? [box.w, box.h] : [box.h, box.w];
      if (l < small * 2 || (l < edge * 2 + u * 6 && l < s * 4 && random() < 0.45)) return this.part(plan, box, random); // prettier-ignore
      const at = Math.round(l * (l > s * 5 ? between(0.2, 0.8) : between(0.32, 0.68)));
      if (across) {
        cut({ ...box, w: at });
        cut({ ...box, x: box.x + at, w: box.w - at });
      } else {
        cut({ ...box, h: at });
        cut({ ...box, y: box.y + at, h: box.h - at });
      }
    };
    boxes.forEach(cut);
    return plan;
  },
  part(plan, box, random) {
    const { u, edge } = plan;
    const pad = Math.min(u * 0.47, edge * 0.12);
    const inner = { x: box.x + pad, y: box.y + pad, w: box.w - pad * 2, h: box.h - pad * 2 };
    let at = random();
    const kind = (this.PARTS.find(([, share]) => (at -= share) < 0) || this.PARTS[0])[0];
    const one = {
      ...inner,
      kind,
      seed: Math.floor(random() * 1e6),
      alpha: [0.45, 0.7, 1][Math.floor(random() * 3)],
    };
    const line = random() < 0.3;
    if (Math.min(inner.w, inner.h) < u * 0.5) return;
    plan.parts.push(one);
    if (line) plan.lines.push([box.x + box.w - 1, box.y + pad, Math.max(1, u * 0.09), box.h - pad * 2]);
  },

  /* ── drawing ── */

  plans: new Map(), // → { plan, canvas }
  paint(f, windows) {
    const { pen, map, edge, gen, state } = f;
    const { ctx } = pen;
    if (edge < 3) return;
    const own = gen.vary === 'own' ? state.uOwn : 0; // (cells that differ have frames that do)
    const seed = (gen.greebleSeed + own * 7907) >>> 0;
    const m = ctx.getTransform();
    const scale = Math.hypot(m.a, m.b);
    const [w, h] = [map.w, map.h];
    const [pw, ph] = [Math.ceil(w * scale), Math.ceil(h * scale)];
    const name = [w, h, edge, seed, scale.toFixed(4), pen.ink, pen.paper].join();
    let kept = this.plans.get(name);
    if (!kept) {
      if (this.plans.size > 40) this.plans.delete(this.plans.keys().next().value);
      kept = { plan: this.plan(w, h, edge, seed), canvas: new OffscreenCanvas(1, 1) };
      this.plans.set(name, kept);
    }
    const { plan, canvas } = kept;
    if (canvas.width !== pw || canvas.height !== ph) {
      // (the first time, or it was let go)
      [canvas.width, canvas.height] = [pw, ph];
      const still = new ShowPen(canvas.getContext('2d'), pen.ink, pen.paper, pen.t, { uGlitch: 0, uCorrupt: 0, uSeed: 1, uTime: 0 }); // prettier-ignore
      still.ctx.setTransform(scale, 0, 0, scale, 0, 0);
      this.still(still, plan);
    }
    Compositor.use(canvas);
    ctx.save();
    ctx.translate(map.x, map.y);
    const strips = [[0, 0, w, edge], [0, h - edge, w, edge], [0, edge, edge, h - 2 * edge], [w - edge, edge, edge, h - 2 * edge]]; // prettier-ignore
    pen.bars(strips, pen.paper);
    for (const [x, y, a, b] of strips) ctx.drawImage(canvas, x * scale, y * scale, a * scale, b * scale, x, y, a, b); // prettier-ignore
    const levels = this.levels(f);
    for (const part of plan.parts)
      if (this.LIVE.includes(part.kind)) this[part.kind](pen, plan, part, f, levels);
    this.wave(f, plan, windows, levels);
    this.bars(f, plan, levels);
    this.codes(f, plan);
    // its inner edge
    const thin = Math.max(1, plan.u * 0.11);
    ctx.beginPath();
    ctx.rect(edge, edge, w - 2 * edge, h - 2 * edge);
    ctx.lineWidth = thin;
    ctx.strokeStyle = pen.ink;
    ctx.stroke();
    const k = plan.u * 0.42;
    pen.bars([edge, w - edge].flatMap((x) => [edge, h - edge].map((y) => [x - k, y - k, k * 2, k * 2])));
    ctx.restore();
  },
  still(pen, plan) {
    const { ctx } = pen;
    ctx.fillStyle = pen.paper;
    ctx.fillRect(0, 0, plan.w, plan.h);
    pen.dim(0.5, () => pen.bars(plan.lines));
    for (const part of plan.parts) if (!this.LIVE.includes(part.kind)) this[part.kind](pen, plan, part);
  },

  /* bass, mid and high now, 0–1; with no sound at all, a plain pattern on the clock */
  levels({ state, T }) {
    const heard = [state.uBass, state.uMid, state.uHigh];
    if (heard.some((v) => v > 0.001)) return heard;
    return [state.uPulse, 0.35 + 0.25 * Math.sin(T * 1.7), 0.8 * Math.exp(-mod(T * 2, 1) * 3)];
  },
  hash: (part, a, b = 0) => GenField.hash(part.seed, a, b),

  /* text `size` high, if that can be read at all */
  say(pen, text, x, y, size, colour = pen.ink) {
    if (size >= 7) pen.text(text, x, y, size / pen.t, colour);
  },
  wide: (text, size) => text.length * 0.4 * size,

  /* ── parts: what stays as it is ── */

  ruler(pen, { u }, part) {
    const { x, y, w, h, alpha } = part;
    const across = w > h;
    const step = u * 0.4;
    const deep = Math.min(across ? h : w, u * 2.3);
    const list = [];
    for (let i = 0; i * step < (across ? w : h) - 1; i++) {
      const l = deep * (i % 10 ? (i % 5 ? 0.3 : 0.5) : 0.9);
      list.push(across ? [x + i * step, y, u * 0.11, l] : [x, y + i * step, l, u * 0.11]);
    }
    pen.dim(alpha, () => pen.bars(list));
    if (across && h > u * 3.1)
      for (let i = 0; i * step < w - u * 1.6; i += 10)
        pen.dim(0.7, () => this.say(pen, String(i * 4), x + i * step, y + deep, u * 0.87));
  },
  barcode(pen, { u }, part) {
    const { x, y, w, h, alpha } = part;
    const across = w > h;
    const list = [];
    for (let at = 0, i = 0; at < (across ? w : h) - u * 0.13; i++) {
      const l = Math.min(
        u * [0.13, 0.13, 0.27, 0.47][Math.floor(this.hash(part, i) * 4)],
        (across ? w : h) - at
      );
      list.push(across ? [x + at, y, l, h] : [x, y + at, w, l]);
      at += l + u * [0.13, 0.2, 0.4][Math.floor(this.hash(part, i, 1) * 3)];
    }
    pen.dim(alpha, () => pen.bars(list));
  },
  crosses(pen, { u }, part) {
    const step = u * 1.33;
    const [columns, rows] = [Math.floor(part.w / step), Math.floor(part.h / step)];
    const [r, thin] = [u * 0.3, u * 0.11];
    const list = [];
    for (let i = 0; i < columns; i++)
      for (let j = 0; j < rows; j++) {
        const [x, y] = [part.x + (i + 0.5) * step, part.y + (j + 0.5) * step];
        list.push([x - r, y - thin / 2, r * 2, thin], [x - thin / 2, y - r, thin, r - thin / 2], [x - thin / 2, y + thin / 2, thin, r - thin / 2]); // prettier-ignore
      }
    pen.dim(0.6, () => pen.bars(list));
  },

  /* ── parts: what moves ── */

  /* rows of code, a few of them new now and then */
  code(pen, { u }, part, { T }) {
    const { x, y, w, h } = part;
    const letters = Math.floor(w / (u * 0.4));
    const rows = Math.max(1, Math.floor(h / (u * 0.92)));
    if (letters < 2) return this.dots(pen, { u }, part, { T });
    const lit = Math.floor(T * 1.5 + this.hash(part, 0, 9)) % (rows + 3);
    for (let j = 0; j < rows; j++) {
      const turn = Math.floor(T * (0.25 + this.hash(part, j, 1)) + this.hash(part, j, 2));
      let text = '';
      for (let i = 0; text.length < letters; i++) {
        const four = Math.floor(this.hash(part, turn * 64 + j, 10 + i) * 65536).toString(16).toUpperCase().padStart(4, '0'); // prettier-ignore
        text += `${this.hash(part, j, 40 + i) < 0.35 ? four.slice(2) : four} `;
      }
      pen.dim(j === lit ? 1 : part.alpha * 0.65, () =>
        this.say(pen, text.slice(0, letters), x, y + j * u * 0.92, u)
      );
    }
  },
  /* a field of dots with waves going through it */
  dots(pen, { u }, part, { T }) {
    const step = u * 0.53;
    const [columns, rows] = [Math.floor(part.w / step), Math.floor(part.h / step)];
    const [a, b] = [0.15 + 0.35 * this.hash(part, 1), this.hash(part, 2) * 9];
    const [off, on] = [[], []];
    for (let i = 0; i < columns; i++)
      for (let j = 0; j < rows; j++) {
        const v = Math.sin(i * a * 0.9 + b + T * 0.9) + Math.cos(j * a * 1.4 + i * 0.1 - T * 0.6);
        (v > 0.35 ? on : off).push([part.x + i * step, part.y + j * step, step * 0.62, step * 0.62]);
      }
    pen.dim(0.13, () => pen.bars(off));
    pen.dim(part.alpha, () => pen.bars(on));
  },
  /* a line running along */
  graph(pen, { u }, part, { T }) {
    const { ctx } = pen;
    const { x, y, w, h } = part;
    const step = u * 0.36;
    const along = T * (4 + 5 * this.hash(part, 3));
    const from = Math.floor(along);
    const at = (n) => {
      const slow = Math.floor(n / 7);
      const k = GenShow.ease(n / 7 - slow);
      return 0.12 + 0.55 * GenShow.mix(this.hash(part, slow, 5), this.hash(part, slow + 1, 5), k) + 0.25 * this.hash(part, n, 6); // prettier-ignore
    };
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.beginPath();
    for (let i = 0; (i - 1) * step < w + step; i++) ctx.lineTo(x + (i - (along - from)) * step, y + h * (1 - at(from + i))); // prettier-ignore
    pen.stroke((u * 0.11) / pen.t);
    ctx.restore();
    pen.dim(0.5, () => pen.bars([[x, y + h - u * 0.1, w, u * 0.1]]));
  },
  /* a word over bars that follow the sound */
  meters(pen, { u }, part, { T }, levels) {
    const { x, y, w, h } = part;
    const size = Math.min(u * 1.33, h);
    const word = this.WORDS[Math.floor(this.hash(part, 4) * this.WORDS.length)];
    const wide = this.wide(word, size) + size * 0.6;
    if (wide > w || size < 7) return this.dots(pen, { u }, part, { T });
    pen.bars([[x, y, wide, size]]);
    this.say(pen, word, x + size * 0.3, y, size, pen.paper);
    const beside = h < size * 1.8;
    const box = beside ? { x: x + wide + u * 0.5, y, w: w - wide - u * 0.5, h } : { x, y: y + size + u * 0.5, w, h: h - size - u * 0.5 }; // prettier-ignore
    if (box.w < u * 2) return;
    const step = u * 0.87;
    const [off, on] = [[], []];
    for (let j = 0; j < Math.min(6, Math.floor(box.h / step)); j++) {
      const slow = 0.5 + 0.5 * Math.sin(T * (0.3 + this.hash(part, j, 7)) + 6 * this.hash(part, j, 8));
      const k = clamp(0.1 + 0.4 * slow + 0.5 * levels[Math.floor(this.hash(part, j, 9) * 3)], 0, 1);
      off.push([box.x, box.y + j * step, box.w, step * 0.55]);
      on.push([box.x, box.y + j * step, box.w * k, step * 0.55]);
    }
    pen.dim(0.16, () => pen.bars(off));
    pen.bars(on);
  },

  /* ── what every frame has ── */

  inset(box, pad) {
    return { x: box.x + pad, y: box.y + pad, w: box.w - pad * 2, h: box.h - pad * 2 };
  },

  /* the land's heights straight across the picture, swelling with the sound; what a window has picked shows in its place */
  wave(f, plan, windows, levels) {
    const { pen, land, map, T } = f;
    const { u, edge } = plan;
    const box = this.inset(plan.wave, Math.max(2, edge * 0.12));
    const pitch = Math.max(2, clamp(edge * 0.085, u * 0.3, u * 0.7));
    const count = Math.floor(box.w / pitch);
    const { cam = f.look(T).raw } = f.look(T);
    const [c, s] = [Math.cos(cam.spin || 0), Math.sin(cam.spin || 0)];
    const span = (cam.span * map.w) / f.short;
    const marks = windows.map((one) => [GenField.where(f, one.target, T).x / map.w, GenField.colour(f, one.target.unit)]); // prettier-ignore
    const lists = new Map();
    for (let i = 0; i < count; i++) {
      const at = (i + 0.5) / count;
      const along = (at - 0.5) * span;
      const up = Math.max(land.sea, GenMaps.height(land, cam.x + c * along, cam.y + s * along));
      const high = clamp((up - land.sea) / (1 - land.sea), 0, 1);
      const band = levels[at < 0.33 ? 0 : at < 0.67 ? 1 : 2];
      const shake = GenField.hash(i, Math.floor(T * 15), 400);
      const k = clamp(0.04 + high * (0.75 + 0.6 * band) + 0.35 * band * shake * (0.3 + high) + 0.05 * shake, 0.03, 1); // prettier-ignore
      const mark = marks.find(([x]) => Math.abs(x - at) < 0.018);
      const colour = mark ? mark[1] : pen.ink;
      const name = `${mark ? 1 : 0}${colour}`;
      if (!lists.has(name)) lists.set(name, { colour, bright: !!mark, list: [] });
      lists.get(name).list.push([box.x + i * pitch + pitch * 0.2, box.y + (box.h / 2) * (1 - k), pitch * 0.6, box.h * k]); // prettier-ignore
    }
    for (const { colour, bright, list } of lists.values())
      pen.dim(bright ? 1 : 0.8, () => pen.bars(list, colour));
  },

  /* bars of ten: bass, mid and high; at war one for each colour, as strong as it is */
  bars(f, plan, levels) {
    const { pen, gen } = f;
    const list = gen.war ? GenWar.strengths(f).map((k, i) => [k, gen.sides[i].colour]) : levels.map((k) => [k, pen.ink]); // prettier-ignore
    const box = this.inset(plan.bars, Math.max(2, plan.edge * 0.12));
    const gap = box.w * (list.length > 4 ? 0.03 : 0.07);
    const wide = (box.w - gap * (list.length - 1)) / list.length;
    const step = box.h / 10;
    list.forEach(([k, colour], i) => {
      const lit = Math.round(clamp(k, 0, 1) * 10);
      const one = (n) => [box.x + i * (wide + gap), box.y + (9 - n) * step, wide, step * 0.76];
      const all = Array.from({ length: 10 }, (_, n) => one(n));
      pen.dim(0.16, () => pen.bars(all.slice(lit), colour));
      pen.bars(all.slice(0, lit), colour);
    });
  },

  timecode({ now, fps }) {
    const frames = Math.floor(Math.max(0, now) * fps + 1e-4);
    const seconds = Math.floor(frames / fps);
    const two = (v) => String(Math.floor(v)).padStart(2, '0');
    return `${two((seconds / 60) % 100)}:${two(seconds % 60)}:${two(frames - seconds * fps)}`;
  },
  codes(f, plan) {
    const { pen } = f;
    const { ctx } = pen;
    const { u, narrow } = plan;
    const box = plan.codes;
    const { raw } = f.look(f.T);
    const time = this.timecode(f);
    const place = GenTargets.position(f, raw.x, raw.y);
    if (!narrow) {
      const size = Math.min(box.w * 0.29, u * 3.1);
      const small = Math.min(size * 0.72, u * 1.7, (box.w * 0.94) / (0.4 * Math.max(...place.map((one) => one.length)))); // prettier-ignore
      const middle = (text, high) => box.x + (box.w - this.wide(text, high)) / 2;
      this.say(pen, time, middle(time, size), box.y + u * 0.2, size);
      place.forEach((one, i) =>
        this.say(pen, one, middle(one, small), box.y + size + u * (0.4 + i * 1.6), small)
      );
      return;
    }
    // along the side
    const both = place.join(' ');
    const lines = box.w > u * 2.3 ? [time, both] : [`${time} ${both}`];
    const size = Math.min((box.w * 0.92) / lines.length, u * 1.9, (box.h * 0.94) / this.wide(both, 1));
    ctx.save();
    ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
    ctx.rotate(plan.left ? -Math.PI / 2 : Math.PI / 2);
    lines.forEach((text, i) => {
      const own = Math.min(size, (box.h * 0.96) / this.wide(text, 1));
      this.say(pen, text, -this.wide(text, own) / 2, (i - lines.length / 2) * size * 0.98 + (size - own) / 2, own); // prettier-ignore
    });
    ctx.restore();
  },
};
