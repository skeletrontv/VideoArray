/* genscroll.js: the Maps style's endless scroll (gen.play 'scroll'): the land goes by left, right, up or down at a steady
 * pace, and what stands out on it is locked on to as it comes into view, called out, and let go at the other side.
 *
 * Defines: GEN_WAYS, GenScroll
 *
 * An invented land repeats, so it goes on for ever; it is crossed at a slant (SLANT, the picture turned to match), so
 * it takes many laps before the same stretch comes by at the same height. A real place ends: from above, the camera
 * goes to and fro in it, further along each time; a fly-over goes on over its mirror image.
 * Nothing is remembered from frame to frame: which places are tracked is settled once for a land (none near enough
 * another to get in its way: `picked`), and how long one has been in view follows from where it is in the picture.
 */
'use strict';

const GEN_WAYS = { right: '→', left: '←', up: '↑', down: '↓' };

const GenScroll = {
  SLANT: Math.atan((Math.sqrt(5) - 1) / 2),
  APART: [0.4, 0.15], // two tracked ones: at least so far apart, one way or the other, in short sides of the picture

  /* land widths a beat */
  speed: (gen, wide) => wide * (0.02 + 0.4 * gen.scrollSpeed ** 2),

  /* GenShow.moment's answer; the camera's place goes on past 1 */
  moment(land, seed, flow, pace, wide, close, square, aspect = [1, 1], gen = {}) {
    const across = gen.scroll === 'left' || gen.scroll === 'right';
    const flight = gen.flying;
    const ends = land.real && !flight;
    const long = aspect[across ? 0 : 1];
    const span = ends ? Math.min(wide, 0.5 / long) : wide;
    const gone = flow * this.speed(gen, span) * (gen.scroll === 'left' || gen.scroll === 'down' ? -1 : 1);
    const start = [GenShow.hash(seed, 0, 151), GenShow.hash(seed, 0, 152)];
    let spin = 0;
    let [x, y] = start;
    let way = across ? [1, 0] : [0, 1]; // on the land
    if (ends) {
      const reach = aspect.map((a) => Math.min(0.5, (span * a) / 2));
      const along = reach[across ? 0 : 1];
      const other = reach[across ? 1 : 0];
      const leg = 1 - 2 * along;
      const u = gone / leg + start[0];
      // rounded where it turns
      const smooth = [-2, -1, 0, 1, 2].reduce((sum, k) => sum + GenMaps.fold(u + k * 0.02), 0) / 5;
      const turn = Math.floor(u + 0.5);
      const row = (k) => other + (1 - 2 * other) * mod(start[1] + k * 0.618, 1);
      const moved = GenShow.ease(clamp((u + 0.5 - turn - 0.35) / 0.3, 0, 1));
      const place = [along + leg * smooth, GenShow.mix(row(turn - 1), row(turn), moved)];
      [x, y] = across ? place : [place[1], place[0]];
    } else {
      spin = land.real ? 0 : this.SLANT;
      const [c, s] = [Math.cos(spin), Math.sin(spin)];
      way = across ? [c, s] : [-s, c];
      if (land.real) {
        // (over its middle, to begin with)
        x = 0.5;
        y = across ? 0.25 : 0.1;
      }
      x += way[0] * gone;
      y += way[1] * gone;
    }
    const spot = { x, y, name: '', column: 0, row: 0, turn: 0 };
    return {
      n: 0,
      index: 0,
      step: 'SCROLL',
      p: 0,
      b: 99,
      pace,
      spot,
      side: square * span,
      sector: { x: 0, y: 0 },
      wide: span,
      cam: { x, y, span, spin, low: true },
      block: 0,
      magnified: 1,
      steps: ['SCROLL', 'LOCK', 'TRACK', 'LOG'],
      word: ['SCROLL', 'LOCK', 'TRACK', 'LOG'][Math.floor(Math.max(0, flow) / pace) % 4],
      since: 99,
    };
  },

  /* what stands out on a land: its named places, then small rises between them (kept with it) */
  features(land) {
    if (land.features) return land.features;
    const out = land.peaks.slice(0, 60);
    const N = 9;
    for (let k = 0; k < N * N; k++) {
      const hash = (salt) => GenShow.hash(77, k, salt);
      let [x, y] = [((k % N) + hash(153)) / N, (Math.floor(k / N) + hash(154)) / N];
      // up the slope to the nearest top
      for (let i = 0; i < 14; i++) {
        let best = [GenMaps.height(land, x, y), x, y];
        for (let a = 0; a < 8; a++) {
          const [px, py] = [x + Math.cos((a * Math.PI) / 4) * 0.006, y + Math.sin((a * Math.PI) / 4) * 0.006];
          const h = GenMaps.height(land, px, py);
          if (h > best[0]) best = [h, px, py];
        }
        if (best[1] === x && best[2] === y) break;
        [, x, y] = best;
      }
      if (land.real && Math.min(x, y, 1 - x, 1 - y) < 0.01) continue;
      out.push({ x, y, h: GenMaps.height(land, x, y), name: '' });
    }
    return (land.features = out);
  },

  /* the places on a land worth tracking, the most important first, none of them in another's way */
  picked(land, gen, m) {
    const { span, spin } = m.cam;
    land.tracks ||= new Map();
    const near = gen.flying ? 0.45 : 1; // (seen low, they spread out as they come)
    const key = [span.toFixed(3), spin.toFixed(2), near].join();
    let out = land.tracks.get(key);
    if (out) return out;
    out = [];
    const [c, s] = [Math.cos(spin), Math.sin(spin)];
    const lap = !land.real;
    for (const peak of this.features(land)) {
      const clear = out.every((other) => {
        const dx = lap ? GenMaps.wrap(peak.x - other.x, land) : peak.x - other.x;
        const dy = lap ? GenMaps.wrap(peak.y - other.y, land) : peak.y - other.y;
        return (
          Math.abs(c * dx + s * dy) > this.APART[0] * near * span ||
          Math.abs(c * dy - s * dx) > this.APART[1] * near * span
        );
      });
      if (clear) out.push(peak);
    }
    if (land.tracks.size > 20) land.tracks.clear();
    land.tracks.set(key, out);
    return out;
  },

  /* Those in the picture → [{ peak, x, y (from the camera, on the land), px, py (in the box), left (beats since it came in
     at one side, or until it goes at the other: the fewer) }], the one nearest the middle first. */
  tracked(land, gen, m, view, box) {
    const across = gen.scroll === 'left' || gen.scroll === 'right';
    const { cam } = m;
    const speed = this.speed(gen, cam.span);
    const short = Math.min(box.w, box.h);
    const [c, s] = [Math.cos(cam.spin), Math.sin(cam.spin)];
    const out = [];
    const flat = view.map !== 'slices' && !gen.flying;
    const add = (peak, x, y) => {
      let at;
      if (flat) {
        const [qx, qy] = [(c * x + s * y) / cam.span, (c * y - s * x) / cam.span];
        at = { x: box.x + box.w / 2 + qx * short, y: box.y + box.h / 2 - qy * short };
        at.inside = at.x > box.x && at.x < box.x + box.w && at.y > box.y && at.y < box.y + box.h;
      } else at = GenMaps.place(view, box, { ...peak, x: cam.x + x, y: cam.y + y });
      if (!at.inside) return;
      // how far it is from where it comes in or goes out, on the land
      let edge;
      if (gen.flying) {
        const z = y * c - x * s;
        edge = across
          ? (box.w / 2 / short - Math.abs((at.x - box.x - box.w / 2) / short)) * z * view.fov
          : Math.min(view.reach * 0.92 - z, z - view.reach * 0.15);
      } else {
        const long = (across ? box.w : box.h) / short;
        edge = (long / 2 - 0.05 - Math.abs(across ? c * x + s * y : c * y - s * x) / cam.span) * cam.span;
      }
      const middle = Math.hypot(at.x - box.x - box.w / 2, at.y - box.y - box.h / 2);
      out.push({ peak, x, y, px: at.x, py: at.y, left: edge / speed, middle });
    };
    for (const peak of this.picked(land, gen, m)) {
      const [x, y] = [peak.x - cam.x, peak.y - cam.y].map((v) =>
        !land.real ? GenMaps.wrap(v, land) : gen.flying ? 2 * GenMaps.wrap(v / 2) : v
      );
      add(peak, x, y);
      if (land.real || !flat) continue;
      // (a wide view, turned, reaches the next copy of the land)
      const [x1, y1] = [x - Math.sign(x), y - Math.sign(y)];
      add(peak, x1, y);
      add(peak, x, y1);
      add(peak, x1, y1);
    }
    return out.filter(({ left }) => left > 0).sort((a, b) => a.middle - b.middle);
  },

  /* the place nearest the middle of the picture at `flow` (for what's linked to it: GenLink) */
  nearest(land, seed, flow, gen, { wide, close, square, aspect }) {
    const { cam } = this.moment(land, seed, flow, gen.pace, wide, close, square, aspect, gen);
    const far = (peak) => Math.hypot(GenMaps.wrap(peak.x - cam.x, land), GenMaps.wrap(peak.y - cam.y, land));
    const list = land.real ? GenShow.within(land) : land.peaks;
    return list.reduce((a, b) => (far(b) < far(a) ? b : a), list[0]);
  },

  /* …as callouts (GenCalls.paint) */
  calls(list, land, box, count) {
    return list.slice(0, count).map(({ peak, px, py, left }) => ({
      site: Object.assign(
        GenCalls.site(land, peak, {
          right: px < box.x + box.w * 0.62,
          up: py > box.y + box.h * 0.3,
          number: this.features(land).indexOf(peak),
        }),
        { at: [px, py] }
      ),
      age: left * 1.4,
      gone: -1,
    }));
  },

  /* brackets that close on each; the middle one in the other colour, with lines to the edges */
  locks(pen, map, list, size) {
    const { t, ctx } = pen;
    const most = { full: 9, some: 4, little: 2 }[size];
    list.slice(0, most).forEach(({ px, py, left }, i) => {
      if (!pen.flash(left, 0.7)) return;
      const r = t * (i ? 0.75 : 1.15) * (1 + 2.6 * (1 - GenShow.out(left / 1.4)));
      if (!i && size !== 'little') {
        pen.dashes(map.x, py, px - r, py);
        pen.dashes(px, map.y, px, py - r);
      }
      ctx.beginPath();
      for (const [a, b] of [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ]) {
        // prettier-ignore
        ctx.moveTo(px + a * r, py + b * r * 0.45);
        ctx.lineTo(px + a * r, py + b * r);
        ctx.lineTo(px + a * r * 0.45, py + b * r);
      }
      pen.stroke(0.3, pen.paper);
      pen.stroke(0.14, i ? pen.ink : pen.accent);
    });
  },
};
