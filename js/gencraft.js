/* gencraft.js: what stands and moves on an endless scroll, drawn two ways: a symbol from above for the map, and a small
 * wireframe model that turns in a corner window.
 *
 * Defines: GEN_CRAFT, GenCraft
 *
 * A model is a list of faces ([x, y, z] corners, about 1 out from the middle), painted from the back to the front: each
 * is filled with the paper's colour and outlined, so what's behind is hidden. A face's `over` brings it forward where
 * its middle alone would sort it wrong (a deck over its hull). All of it is invented: names, numbers and shapes.
 */
'use strict';

/* type → what it's called */
const GEN_CRAFT = {
  jet: 'FIGHTER',
  bomber: 'BOMBER',
  heli: 'HELICOPTER',
  drone: 'DRONE',
  destroyer: 'DESTROYER',
  patrol: 'PATROL BOAT',
  sub: 'SUBMARINE',
  carrier: 'CARRIER',
  radar: 'RADAR SITE',
  silo: 'MISSILE SILO',
  airbase: 'AIR BASE',
  depot: 'FUEL DEPOT',
  town: 'TOWN',
  site: 'SUMMIT',
};

const GenCraft = {
  /* ── pieces of models ── */

  box(x, y, z, a, b, c) {
    const v = [0, 1].flatMap((up) => [
      [x, y, z + up * c],
      [x + a, y, z + up * c],
      [x + a, y + b, z + up * c],
      [x, y + b, z + up * c],
    ]);
    return [
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ].map((face) => face.map((i) => v[i]));
  },
  /* a body along x: [x, half its width, half its height, how high] each */
  loft(sections, n = 8) {
    const rings = sections.map(([x, ry, rz = ry, z = 0]) =>
      Array.from({ length: n }, (_, k) => {
        const a = ((k + 0.5) / n) * 2 * Math.PI;
        return [x, Math.cos(a) * ry, z + Math.sin(a) * rz];
      })
    );
    return rings.slice(1).flatMap((ring, i) =>
      ring.map((_, k) => {
        const next = (k + 1) % n;
        return [rings[i][k], rings[i][next], ring[next], ring[k]];
      })
    );
  },
  drum(x, y, z, r, h, n = 14, top = r) {
    const ring = (radius, up) =>
      Array.from({ length: n }, (_, k) => {
        const a = (k / n) * 2 * Math.PI;
        return [x + Math.cos(a) * radius, y + Math.sin(a) * radius, up];
      });
    const [a, b] = [ring(r, z), ring(top, z + h)];
    return [...a.map((_, k) => [a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]]), b];
  },
  dome(x, y, z, r) {
    return [0, 1, 2, 3].flatMap((j) => {
      const [a, b] = [(j * Math.PI) / 8, ((j + 1) * Math.PI) / 8];
      const high = r * (Math.sin(b) - Math.sin(a));
      const top = Math.max(0.001, r * Math.cos(b));
      return this.drum(x, y, z + r * Math.sin(a), r * Math.cos(a), high, 12, top).slice(0, 12);
    });
  },
  hull(long, wide, low, high) {
    const outline = (k, z) =>
      [
        [-long, -wide * 0.8 * k],
        [-long * 0.4, -wide * k],
        [long * 0.35, -wide * k],
        [long * (k < 1 ? 0.86 : 1), 0],
        [long * 0.35, wide * k],
        [-long * 0.4, wide * k],
        [-long, wide * 0.8 * k],
      ].map(([x, y]) => [x, y, z]);
    const [a, b] = [outline(0.7, low), outline(1, high)];
    return [...a.map((_, k) => [a[k], a[(k + 1) % 7], b[(k + 1) % 7], b[k]]), b];
  },
  both: (faces) => [...faces, ...faces.map((face) => face.map(([x, y, z]) => [x, -y, z]))],
  over: (k, faces) => faces.map((face) => Object.assign(face, { over: k })),

  /* type → its faces; `t`: seconds, for what turns, `n`: which one it is */
  MODELS: {
    jet() {
      const wings = [
        [[0.25, 0.1, 0], [-0.45, 0.72, 0], [-0.62, 0.72, 0], [-0.5, 0.1, 0]], // prettier-ignore
        [[-0.6, 0.1, 0], [-0.88, 0.38, 0], [-0.98, 0.38, 0], [-0.92, 0.08, 0]], // prettier-ignore
        [[-0.5, 0.1, 0.06], [-0.82, 0.2, 0.38], [-0.95, 0.2, 0.38], [-0.88, 0.1, 0.06]], // prettier-ignore
      ];
      return [
        ...this.loft([[-1, 0.07], [-0.6, 0.12], [0.1, 0.13, 0.12], [0.45, 0.09, 0.1], [1.05, 0.005]]), // prettier-ignore
        ...this.loft([[0.12, 0.05, 0.03, 0.1], [0.3, 0.07, 0.08, 0.12], [0.55, 0.01, 0.01, 0.08]], 6), // prettier-ignore
        ...this.both(wings),
      ];
    },
    bomber() {
      const half = [[0.75, 0], [-0.25, 1.05], [-0.42, 1.05], [-0.12, 0.55], [-0.35, 0.3], [-0.15, 0.14], [-0.4, 0]]; // prettier-ignore
      const other = half
        .slice(1, -1)
        .reverse()
        .map(([x, y]) => [x, -y]);
      const body = [[-0.2, 0.1, 0.04, 0.03], [0.1, 0.14, 0.13, 0.03], [0.45, 0.1, 0.07, 0.03], [0.68, 0.01, 0.01, 0]]; // prettier-ignore
      return [[...half, ...other].map(([x, y]) => [x, y, 0]), ...this.over(1, this.loft(body))];
    },
    heli(t) {
      const blades = [0, 1, 2, 3].map((k) => {
        const a = t * 3 + (k * Math.PI) / 2;
        const end = (turn) => [Math.cos(a + turn), Math.sin(a + turn), 0.34];
        return [[0, 0, 0.34], end(0), end(0.06)];
      });
      return [
        ...this.loft([[-0.35, 0.1, 0.1, 0.05], [-0.1, 0.2, 0.22], [0.3, 0.2, 0.2, -0.02], [0.55, 0.05, 0.06, -0.08]]), // prettier-ignore
        ...this.loft([[-1.05, 0.03, 0.03, 0.1], [-0.35, 0.08, 0.08, 0.06]], 6), // prettier-ignore
        [[-1, 0, 0.1], [-1.15, 0, 0.4], [-1.25, 0, 0.4], [-1.1, 0, 0.1]], // prettier-ignore
        ...this.box(-0.04, -0.04, 0.2, 0.08, 0.08, 0.13),
        ...blades,
      ];
    },
    drone() {
      const wings = [
        [[0.12, 0.04, 0.03], [0.04, 1.15, 0.06], [-0.06, 1.15, 0.06], [-0.12, 0.04, 0.03]], // prettier-ignore
        [[-0.7, 0.03, 0], [-0.85, 0.3, 0.25], [-0.95, 0.3, 0.25], [-0.88, 0.03, 0]], // prettier-ignore
      ];
      const body = [[-0.9, 0.04], [-0.3, 0.06], [0.4, 0.07], [0.62, 0.1, 0.11, 0.03], [0.8, 0.02]]; // prettier-ignore
      return [...this.loft(body), ...this.both(wings)];
    },
    destroyer() {
      return [
        ...this.hull(1.1, 0.17, -0.12, 0.03),
        ...this.box(-0.15, -0.12, 0.03, 0.45, 0.24, 0.16),
        ...this.box(0, -0.08, 0.19, 0.2, 0.16, 0.12),
        ...this.box(-0.62, -0.1, 0.03, 0.28, 0.2, 0.12),
        ...this.drum(0.62, 0, 0.03, 0.07, 0.07, 8),
        ...this.box(0.62, -0.015, 0.07, 0.24, 0.03, 0.03),
        ...this.box(0.08, -0.015, 0.31, 0.03, 0.03, 0.3),
        ...this.box(-0.45, -0.05, 0.15, 0.1, 0.1, 0.12),
      ];
    },
    patrol() {
      return [
        ...this.hull(0.9, 0.22, -0.14, 0.05),
        ...this.box(-0.25, -0.14, 0.05, 0.5, 0.28, 0.2),
        ...this.box(-0.1, -0.1, 0.25, 0.25, 0.2, 0.12),
        ...this.box(0, -0.012, 0.37, 0.025, 0.025, 0.3),
        ...this.drum(0.5, 0, 0.05, 0.06, 0.08, 8),
      ];
    },
    carrier() {
      const flat = (points, z) => points.map(([x, y]) => [x, y, z]);
      const deck = [[-1.15, -0.3], [0.2, -0.3], [0.45, -0.18], [1.15, -0.14], [1.15, 0.14], [0.1, 0.26], [-1.15, 0.26]]; // prettier-ignore
      const runway = [[-1, 0.05], [1.05, -0.03], [1.05, 0], [-1, 0.08]]; // prettier-ignore
      const planes = [-0.7, -0.45, -0.2].map((x) => [[x + 0.12, 0.17], [x, 0.24], [x, 0.1]]); // prettier-ignore
      const island = [
        ...this.box(-0.1, -0.29, 0.02, 0.3, 0.1, 0.2),
        ...this.box(0, -0.26, 0.22, 0.08, 0.05, 0.2),
      ];
      return [
        ...this.hull(1.15, 0.2, -0.14, -0.02),
        ...this.over(3, [flat(deck, 0.02)]),
        ...this.over(4, [flat(runway, 0.021), ...planes.map((one) => flat(one, 0.03))]),
        ...this.over(5, island),
      ];
    },
    sub() {
      const fins = [
        [[-0.95, -0.3, 0], [-0.95, 0.3, 0], [-1.08, 0.3, 0], [-1.08, -0.3, 0]], // prettier-ignore
        [[-0.9, 0, 0], [-1, 0, 0.32], [-1.1, 0, 0.32], [-1.08, 0, 0]], // prettier-ignore
      ];
      const body = [[-1.1, 0.02], [-0.8, 0.1], [-0.4, 0.17], [0.6, 0.17], [0.95, 0.1], [1.08, 0.02]]; // prettier-ignore
      return [...this.loft(body, 10), ...this.box(0.15, -0.04, 0.12, 0.3, 0.08, 0.24), ...fins];
    },
    town(_, n) {
      const random = seededRandom(n * 97 + 11);
      const out = [];
      for (let k = 0; k < 36; k++) {
        const [i, j] = [k % 6, Math.floor(k / 6)];
        const [empty, a, b, up] = [random(), random(), random(), random()];
        if (empty < 0.2) continue;
        const most = Math.max(0.08, 0.75 - Math.hypot(i - 2.5, j - 2.5) * 0.22);
        out.push(...this.box(-0.95 + i * 0.33, -0.95 + j * 0.33, 0, 0.12 + 0.13 * a, 0.12 + 0.13 * b, 0.06 + up * most)); // prettier-ignore
      }
      return out;
    },
    radar(t) {
      const [c, s] = [Math.cos(t * 1.6), Math.sin(t * 1.6)];
      const dish = [[-0.32, -0.08], [0.32, -0.08], [0.26, 0.16], [-0.26, 0.16]].map(([u, v]) => [-0.75 - s * u, -0.2 + c * u, 0.72 + v]); // prettier-ignore
      return [
        ...this.box(-0.95, -0.5, 0, 0.5, 0.9, 0.2),
        ...this.drum(0.35, 0, 0, 0.5, 0.18),
        ...this.dome(0.35, 0, 0.18, 0.5),
        ...this.box(-0.8, -0.25, 0.2, 0.1, 0.1, 0.5),
        dish,
        ...this.box(-0.2, 0.55, 0, 0.3, 0.25, 0.14),
      ];
    },
    silo() {
      return [
        ...this.over(-3, [[[-1, -0.8, 0], [1, -0.8, 0], [1, 0.8, 0], [-1, 0.8, 0]]]), // prettier-ignore
        ...this.drum(0, 0, 0, 0.45, 0.1, 16),
        ...this.drum(0, 0, 0.1, 0.13, 0.75, 10),
        ...this.drum(0, 0, 0.85, 0.13, 0.25, 10, 0.005),
        ...this.box(-0.92, 0.35, 0, 0.35, 0.3, 0.2),
        ...this.box(0.55, -0.7, 0, 0.3, 0.35, 0.16),
        ...this.box(0.6, 0.4, 0, 0.25, 0.25, 0.24),
      ];
    },
    airbase() {
      const runway = [
        [[-1.1, -0.55, 0], [1.1, -0.1, 0], [1.1, 0.12, 0], [-1.1, -0.33, 0]], // prettier-ignore
        [[-1, -0.44, 0.005], [1, 0, 0.005], [1, 0.015, 0.005], [-1, -0.425, 0.005]], // prettier-ignore
      ];
      const hangar = (x) => {
        const arch = (y) =>
          Array.from({ length: 7 }, (_, k) => {
            const a = (k / 6) * Math.PI;
            return [x + Math.cos(a) * 0.15, y, Math.sin(a) * 0.18];
          });
        const [a, b] = [arch(0.35), arch(0.75)];
        return [...a.slice(0, -1).map((_, k) => [a[k], a[k + 1], b[k + 1], b[k]]), a, b];
      };
      return [
        ...runway,
        ...[-0.75, -0.35, 0.05].flatMap(hangar),
        ...this.box(0.55, 0.4, 0, 0.12, 0.12, 0.45),
        ...this.box(0.51, 0.36, 0.45, 0.2, 0.2, 0.12),
      ];
    },
    depot() {
      return [0, 1, 2, 3, 4, 5].flatMap((k) =>
        this.drum(-0.6 + (k % 3) * 0.6, k < 3 ? -0.35 : 0.35, 0, 0.24, 0.3, 12)
      );
    },
  },
  HOW_BIG: { town: 0.72, silo: 0.8, radar: 0.82, airbase: 0.8, depot: 0.85 },

  /* A model turning round (cx, cy), about `size` out each way. */
  model(pen, { type, kind, n }, cx, cy, size, t, colour) {
    const { ctx } = pen;
    const stands = kind === 'base' || kind === 'town';
    const big = size * (this.HOW_BIG[type] || 0.86);
    const y0 = cy + (stands ? size * 0.14 : 0);
    const [c, s] = [Math.cos(t * 0.45 + n * 1.7), Math.sin(t * 0.45 + n * 1.7)];
    const pitch = kind === 'air' ? 0.62 : 0.5;
    const [cp, sp] = [Math.cos(pitch), Math.sin(pitch)];
    const faces = this.MODELS[type].call(this, t, n).map((face) => {
      let deep = 0;
      const points = face.map(([x, y, z]) => {
        const back = s * x + c * y;
        deep += back * cp - z * sp;
        return [cx + (c * x - s * y) * big, y0 - (back * sp + z * cp) * big];
      });
      return [deep / face.length - (face.over || 0), points];
    });
    faces.sort((a, b) => b[0] - a[0]);
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, pen.t * 0.057);
    ctx.strokeStyle = colour;
    ctx.fillStyle = pen.paper;
    for (const [, points] of faces) {
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  },

  /* A summit: the land round it as rows of its heights, one behind the other, turning. */
  ridges(pen, land, [x, y], cx, cy, size, turn, colour) {
    const { ctx } = pen;
    const [ROWS, ALONG, ROUND] = [20, 40, 0.085];
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const rows = [];
    let [low, high] = [1, 0];
    for (let j = 0; j < ROWS; j++) {
      const v = 1 - (j / (ROWS - 1)) * 2;
      rows.push(
        Array.from({ length: ALONG + 1 }, (_, i) => {
          const u = (i / ALONG - 0.5) * 2;
          const h = Math.max(land.sea, GenMaps.height(land, x + (c * u - s * v) * ROUND, y + (s * u + c * v) * ROUND)); // prettier-ignore
          [low, high] = [Math.min(low, h), Math.max(high, h)];
          return [u, v, h];
        })
      );
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - size * 1.05, cy - size * 1.2, size * 2.1, size * 1.86);
    ctx.clip();
    ctx.lineWidth = Math.max(1, pen.t * 0.054);
    ctx.strokeStyle = colour;
    ctx.fillStyle = pen.paper;
    for (const row of rows) {
      const line = row.map(([u, v, h]) => [
        cx + u * size,
        cy - v * size * 0.42 - ((h - low) / (high - low + 0.05) - 0.35) * size * 0.62,
      ]);
      ctx.beginPath();
      line.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.stroke();
      // (what's behind it is hidden below its line)
      ctx.lineTo(cx + size, cy + size * 0.9);
      ctx.lineTo(cx - size, cy + size * 0.9);
      ctx.fill();
      ctx.beginPath();
      line.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.stroke();
    }
    ctx.restore();
  },

  /* ── from above ── */

  /* half an outline each, the way it goes along x */
  OUTLINES: {
    jet: [[1, 0], [0.25, 0.16], [-0.35, 0.8], [-0.55, 0.8], [-0.4, 0.18], [-0.7, 0.18], [-0.95, 0.45], [-1.05, 0.45], [-0.95, 0]], // prettier-ignore
    bomber: [[0.7, 0], [-0.35, 1.15], [-0.55, 1.1], [-0.25, 0.5], [-0.5, 0.28], [-0.25, 0.12], [-0.5, 0]], // prettier-ignore
    drone: [[0.8, 0], [0.7, 0.1], [0.15, 0.1], [0.05, 1.2], [-0.12, 1.2], [-0.12, 0.08], [-0.7, 0.06], [-0.85, 0.4], [-0.98, 0.4], [-0.92, 0]], // prettier-ignore
    heli: [[0.6, 0], [0.45, 0.2], [-0.1, 0.22], [-0.3, 0.07], [-1, 0.05], [-1, 0.2], [-1.12, 0.2], [-1.12, 0]], // prettier-ignore
    destroyer: [[1.25, 0], [0.6, 0.22], [-1, 0.22], [-1.1, 0]], // prettier-ignore
    patrol: [[0.95, 0], [0.4, 0.26], [-0.7, 0.26], [-0.75, 0]], // prettier-ignore
    sub: [[1.1, 0], [0.9, 0.13], [-0.7, 0.13], [-1.1, 0.02], [-1.1, 0]], // prettier-ignore
    carrier: [[1.4, 0], [1.35, 0.2], [0.3, 0.24], [0.1, 0.42], [-1.35, 0.42], [-1.4, 0]], // prettier-ignore
  },
  /* what's cut out of them */
  HOLES: { sub: [-0.05, -0.06, 0.4, 0.12], destroyer: [-0.35, -0.1, 0.6, 0.2], patrol: [-0.35, -0.1, 0.6, 0.2], carrier: [-0.1, -0.36, 0.5, 0.15] }, // prettier-ignore

  /* A symbol at (x, y), `r` big; `angle`: where it goes on the picture. */
  symbol(pen, { type, kind, n }, x, y, angle, r, t, colour) {
    const { ctx, paper } = pen;
    const line = (width, style) => {
      ctx.lineWidth = Math.max(1, width * r);
      ctx.strokeStyle = style;
      ctx.stroke();
    };
    ctx.save();
    ctx.translate(x, y);
    const half = this.OUTLINES[type];
    if (half) {
      ctx.rotate(angle);
      if (kind === 'boat') {
        ctx.beginPath();
        for (const side of [-1, 1]) {
          ctx.moveTo(-r * 1.2, side * r * 0.2);
          ctx.lineTo(-r * 2.6, side * r * 0.75);
        }
        pen.dim(0.55, () => line(0.08, colour));
      }
      ctx.beginPath();
      half.forEach(([a, b], i) => (i ? ctx.lineTo(a * r, b * r) : ctx.moveTo(a * r, b * r)));
      for (let i = half.length - 1; i >= 0; i--) ctx.lineTo(half[i][0] * r, -half[i][1] * r);
      ctx.closePath();
      line(0.36, paper);
      ctx.fillStyle = colour;
      ctx.fill();
      const hole = this.HOLES[type];
      if (hole) {
        ctx.fillStyle = paper;
        ctx.fillRect(...hole.map((v) => v * r));
      }
      if (type === 'heli') {
        ctx.beginPath();
        for (const k of [0, 1]) {
          const a = t * 19 + (k * Math.PI) / 2;
          ctx.moveTo(r * (0.1 - Math.cos(a) * 0.95), -Math.sin(a) * r * 0.95);
          ctx.lineTo(r * (0.1 + Math.cos(a) * 0.95), Math.sin(a) * r * 0.95);
        }
        line(0.13, colour);
      }
    } else if (kind === 'town') {
      const random = seededRandom(n * 131 + 7);
      const blocks = Array.from({ length: 26 }, () => {
        const [a, far, size] = [random() * 2 * Math.PI, Math.sqrt(random()) * r * 2.1, r * (0.3 + random() * 0.46)]; // prettier-ignore
        const snap = (v) => Math.round(v / r / 0.7) * r * 0.7;
        return [snap(Math.cos(a) * far), snap(Math.sin(a) * far), size, size];
      });
      const edge = r * 0.12;
      pen.bars(blocks.map(([a, b, w, h]) => [a - edge, b - edge, w + edge * 2, h + edge * 2]), paper); // prettier-ignore
      pen.bars(blocks, colour);
    } else if (kind === 'base') {
      const q = r * 1.26;
      ctx.beginPath();
      for (const [a, b] of [[0, -q], [q, 0], [0, q], [-q, 0]]) ctx.lineTo(a, b); // prettier-ignore
      ctx.closePath();
      line(0.46, paper);
      ctx.fillStyle = paper;
      ctx.fill();
      line(0.15, colour);
      this.badge(pen, type, r * 0.5, colour);
    } else {
      ctx.beginPath();
      for (const [a, b] of [[0, -0.5], [0.5, 0.4], [-0.5, 0.4]]) ctx.lineTo(a * r, b * r); // prettier-ignore
      ctx.closePath();
      line(0.33, paper);
      ctx.fillStyle = colour;
      ctx.fill();
    }
    ctx.restore();
  },
  /* what's in a base's diamond, `e` big */
  badge(pen, type, e, colour) {
    const { ctx } = pen;
    ctx.fillStyle = colour;
    ctx.beginPath();
    if (type === 'radar') {
      for (const k of [0.35, 0.75]) {
        const radius = e * (1.5 * k + 0.35);
        ctx.moveTo(Math.cos(-2.4) * radius, e * 0.6 + Math.sin(-2.4) * radius);
        ctx.arc(0, e * 0.6, radius, -2.4, -0.75);
      }
      ctx.lineWidth = Math.max(1, e * 0.3);
      ctx.strokeStyle = colour;
      ctx.stroke();
      ctx.fillRect(-e * 0.2, 0, e * 0.4, e * 0.95);
    } else if (type === 'silo') {
      for (const [a, b] of [[0, -1.2], [0.45, -0.4], [0.45, 1], [-0.45, 1], [-0.45, -0.4]]) ctx.lineTo(a * e, b * e); // prettier-ignore
      ctx.fill();
    } else if (type === 'airbase') {
      ctx.rotate(-0.6);
      ctx.fillRect(-e * 1.2, -e * 0.35, e * 2.4, e * 0.7);
      ctx.fillRect(-e * 0.35, -e * 0.9, e * 0.6, e * 1.8);
    } else {
      ctx.fillRect(-e * 0.8, -e * 0.7, e * 0.65, e * 1.4);
      ctx.fillRect(e * 0.15, -e * 0.7, e * 0.65, e * 1.4);
    }
  },
};
