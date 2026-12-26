/* genscan.js: the scans of a camera transition (genlens.js): what goes over the picture while it changes: a line, a hand
 * going round, strips from both sides, a copier's band, a crosshair.
 *
 * Defines: CAM_SCANS, GenScan
 *
 * `GenScan.paint` draws the one of `lens.shot.scan`, `lens.scan` (0–1) of the way. A line, a hand and strips uncover the
 * new view as they go: the picture under them is the new one, and `old` draws the one before over the part they have not
 * been to yet. Over a broken up picture they only go along with it as it gathers.
 */
'use strict';

/* New ones go at the end: 'any' picks by number. Each but 'none' is a function below. */
const CAM_SCANS = {
  none: 'None',
  line: 'Line',
  radar: 'Radar sweep',
  rows: 'Interlaced',
  band: 'Scanner band',
  cross: 'Crosshair',
};

const GenScan = {
  reveals: (shot) => ['line', 'radar', 'rows'].includes(shot.scan) && shot.breaks === 'none',

  /* `sharp(ctx, box, more)` draws the picture, with `more` over its state */
  paint(pen, box, one, sharp) {
    const { ctx } = pen;
    const { lens, wide } = one.m;
    const old = (path) => {
      if (!this.reveals(lens.shot)) return;
      const { x, y, span, spin } = lens.old;
      ctx.save();
      ctx.beginPath();
      path();
      ctx.clip('evenodd');
      sharp(ctx, box, {
        cam: { ...one.its.cam, x: mod(x, 1), y: mod(y, 1), span, spin },
        closer: wide / span,
      });
      ctx.restore();
    };
    const from = { all: 'down', tiles: 'right' }[lens.shot.from] || lens.shot.from;
    this[lens.shot.scan]({ pen, box, lens, from, p: lens.scan, old, sharp });
  },

  /* a line's weight: `own` text heights, and a pixel at least */
  stroke: (pen, own) => pen.stroke(Math.max(own, 1 / pen.t), pen.accent),

  /* a bright line right over a box, `at` (0–1) of the way `from` says, with a glow and fainter lines behind it */
  beam(pen, box, from, at, tail = 0.16) {
    const { ctx } = pen;
    const flat = from === 'left' || from === 'right';
    const back = from === 'left' || from === 'up';
    const [start, long] = flat ? [box.x, box.w] : [box.y, box.h];
    const place = (v) => start + (back ? 1 - v : v) * long;
    const rgba = (alpha) => pen.accent.replace('rgb(', 'rgba(').replace(')', `,${alpha})`);
    const [a, b] = [place(at), place(at - tail)];
    const glow = flat ? ctx.createLinearGradient(a, 0, b, 0) : ctx.createLinearGradient(0, a, 0, b);
    glow.addColorStop(0, rgba(0.5));
    glow.addColorStop(0.3, rgba(0.16));
    glow.addColorStop(1, rgba(0));
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.fillStyle = glow;
    if (flat) ctx.fillRect(Math.min(a, b), box.y, Math.abs(a - b), box.h);
    else ctx.fillRect(box.x, Math.min(a, b), box.w, Math.abs(a - b));
    for (let i = 0; i < 7; i++) {
      const v = place(at - (tail * i ** 1.4) / 15);
      ctx.beginPath();
      ctx.moveTo(flat ? v : box.x, flat ? box.y : v);
      ctx.lineTo(flat ? v : box.x + box.w, flat ? box.y + box.h : v);
      pen.dim(i ? 0.5 * (1 - i / 7) : 1, () => this.stroke(pen, i ? 0.05 : 0.16));
    }
    ctx.restore();
  },

  line(all) {
    const { pen, box, from, p, old } = all;
    if (from === 'out' || from === 'in') return this.frame(all);
    const at = p * 1.16; // (its tail goes over too)
    const k = Math.min(1, at);
    const { x, y, w, h } = box;
    const left = {
      right: [x + k * w, y, w - k * w, h],
      left: [x, y, w - k * w, h],
      down: [x, y + k * h, w, h - k * h],
      up: [x, y, w, h - k * h],
    }[from];
    old(() => pen.ctx.rect(...left));
    this.beam(pen, box, from, at);
  },

  /* a line all round: a frame that grows from the spot, or shrinks to it */
  frame({ pen, box, lens, from, p, old }) {
    const { ctx } = pen;
    const [cx, cy] = lens.centre;
    const grows = from === 'out';
    const k = grows ? p : 1 - p;
    const rect = (v) => {
      const [w, h] = [Math.max(cx, 1 - cx) * box.w * v, Math.max(cy, 1 - cy) * box.h * v];
      return [box.x + cx * box.w - w, box.y + cy * box.h - h, w * 2, h * 2];
    };
    old(() => {
      if (grows) ctx.rect(box.x, box.y, box.w, box.h);
      ctx.rect(...rect(k));
    });
    for (let i = 0; i < 8; i++) {
      const v = k + (grows ? -1 : 1) * 0.012 * i ** 1.5;
      if (v <= 0) break;
      ctx.beginPath();
      ctx.rect(...rect(v));
      pen.dim(i ? 0.5 * (1 - i / 8) : 1, () => this.stroke(pen, i ? 0.05 : 0.16));
    }
  },

  /* a hand that goes round the spot once, from the top */
  radar({ pen, box, lens, p, old }) {
    const { ctx } = pen;
    const [x, y] = [box.x + lens.centre[0] * box.w, box.y + lens.centre[1] * box.h];
    const far = GenLens.furthest(box.w, box.h, lens.centre) * 1.05;
    const top = -Math.PI / 2;
    const at = top + p * 2 * Math.PI;
    old(() => {
      ctx.moveTo(x, y);
      ctx.arc(x, y, far, at, top + 2 * Math.PI);
      ctx.closePath();
    });
    const N = 14;
    ctx.fillStyle = pen.accent;
    for (let i = 0; i < N; i++) {
      const [a, b] = [at - (0.7 * (i + 1)) / N, at - (0.7 * i) / N];
      if (b <= top) break;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, far, Math.max(top, a), b);
      pen.dim(0.34 * (1 - i / N) ** 1.6, () => ctx.fill());
    }
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(at) * far, y + Math.sin(at) * far);
    this.stroke(pen, 0.16);
    ctx.beginPath();
    for (const r of [0.2, 0.42]) {
      ctx.moveTo(x + far * r, y);
      ctx.arc(x, y, far * r, 0, 2 * Math.PI);
    }
    pen.dim(0.35 * Math.min(1, 6 * (1 - p)), () => this.stroke(pen, 0.05));
  },

  /* strips, every other one from the other side */
  rows({ pen, box, from, p, old }) {
    const flat = from !== 'up' && from !== 'down';
    const N = 12;
    const strips = Array.from({ length: N }, (_, i) => {
      const k = clamp(p * 1.35 - 0.35 * (i / (N - 1)), 0, 1);
      const one = flat
        ? { x: box.x, y: box.y + (i * box.h) / N, w: box.w, h: box.h / N }
        : { x: box.x + (i * box.w) / N, y: box.y, w: box.w / N, h: box.h };
      return { ...one, k, way: flat ? (i % 2 ? 'left' : 'right') : i % 2 ? 'up' : 'down' };
    });
    old(() => {
      for (const { x, y, w, h, k, way } of strips)
        if (flat) pen.ctx.rect(way === 'right' ? x + k * w : x, y, w * (1 - k), h);
        else pen.ctx.rect(x, way === 'down' ? y + k * h : y, w, h * (1 - k));
    });
    for (const one of strips) if (one.k > 0 && one.k < 1) this.beam(pen, one, one.way, one.k, 0.1);
  },

  /* a copier's band of light, there and back, the picture under it closer and brighter */
  band({ pen, box, p, from, sharp }) {
    const { ctx } = pen;
    const way = { out: 'down', in: 'up' }[from] || from;
    const flat = way === 'left' || way === 'right';
    const wide = 0.17;
    let at = p < 0.5 ? p * 2 : 2 - p * 2;
    if (way === 'left' || way === 'up') at = 1 - at;
    at = at * (1 + wide) - wide; // (it comes in from outside)
    const [x, y, w, h] = flat
      ? [box.x + at * box.w, box.y, wide * box.w, box.h]
      : [box.x, box.y + at * box.h, box.w, wide * box.h];
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(1.18, 1.18);
    ctx.translate(-x - w / 2, -y - h / 2);
    sharp();
    ctx.globalCompositeOperation = 'lighter';
    sharp();
    ctx.restore();
    ctx.fillStyle = pen.accent;
    pen.dim(0.13, () => ctx.fillRect(x, y, w, h));
    ctx.beginPath();
    for (const k of [0, 1]) {
      ctx.moveTo(flat ? x + k * w : x, flat ? y : y + k * h);
      ctx.lineTo(flat ? x + k * w : x + w, flat ? y + h : y + k * h);
    }
    this.stroke(pen, 0.12);
  },

  /* lines from all four sides that meet at the spot, and a box that closes in on it */
  cross({ pen, box, lens }) {
    const { ctx, t } = pen;
    const { centre, b, times } = lens;
    const [x, y] = [box.x + centre[0] * box.w, box.y + centre[1] * box.h];
    const come = GenShow.out(b / (times.move * 0.8));
    const gone = clamp((b - times.move) / times.sharpen, 0, 1);
    for (let i = 0; i < 6; i++) {
      const k = clamp(come - i * 0.045 * (1 - come), 0, 1);
      ctx.beginPath();
      for (const side of [box.x, box.x + box.w]) {
        ctx.moveTo(GenShow.mix(side, x, k), box.y);
        ctx.lineTo(GenShow.mix(side, x, k), box.y + box.h);
      }
      for (const side of [box.y, box.y + box.h]) {
        ctx.moveTo(box.x, GenShow.mix(side, y, k));
        ctx.lineTo(box.x + box.w, GenShow.mix(side, y, k));
      }
      pen.dim((i ? 0.4 * (1 - i / 6) : 0.9) * (1 - gone), () => this.stroke(pen, i ? 0.05 : 0.09));
    }
    const r = GenShow.mix(Math.min(box.w, box.h) * 0.42, t * 1.2, come);
    ctx.beginPath();
    ctx.rect(x - r, y - r, r * 2, r * 2);
    pen.dim(come * (1 - gone), () => this.stroke(pen, 0.12));
  },
};
