/* gentilescans.js: the Tiled desktop's scan windows (gen.scans): the Scan field's lands and the Index's specimen, in the desktop's
 * own dots.
 *
 * Defines: nothing (adds SCANS, relief, tear and four WINDOWS to GenTiles)
 *
 *   FLYOVER   a flight over the land, its crests in the accent; the bass sends a ring out over it
 *   SURVEY    the same land from above: contour lines where the scan has been, noise where it hasn't
 *   SPECIMEN  cells under a microscope; every four beats lit another way
 *   SIGNAL    bars, mirrored code and scan noise; the highs tear it
 *
 * The lands are those of GenScans.LANDS, in its order and at its times (GenScans.land, so gen.terrain): `RELIEFS` says the same as
 * their shaders, a little simpler. `relief` works a land out once per seed, SIDE points each way, and mirrors it at its edges, so a dot costs
 * one look. Over a wall every FLYOVER window looks out on one land (`u.view`), whichever screen it's on.
 */
'use strict';

{
  const spot = (x, y) => {
    let n = Math.imul(x + 4096, 374761393) ^ Math.imul(y + 4096, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const noise = (x, y) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [f, g] = [x - i, y - j];
    const [u, v] = [f * f * (3 - 2 * f), g * g * (3 - 2 * g)];
    const top = spot(i, j) + (spot(i + 1, j) - spot(i, j)) * u;
    const low = spot(i, j + 1) + (spot(i + 1, j + 1) - spot(i, j + 1)) * u;
    return top + (low - top) * v;
  };
  const smooth = (a, b, x) => {
    const k = clamp((x - a) / (b - a), 0, 1);
    return k * k * (3 - 2 * k);
  };
  /* f(x, y of each of the nine squares round a point, their numbers) */
  const around = (x, y, f) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    for (let n = 0; n < 9; n++) f(i + (n % 3) - 1, j + Math.floor(n / 3) - 1);
  };

  /* height at a place (`relief` brings each land to 0–1) */
  const RELIEFS = [
    // cables
    (x, y) => {
      const wx = x + 0.9 * noise(x * 0.6 + 3.1, y * 0.6);
      const wy = y + 0.9 * noise(x * 0.6 + 19.7, y * 0.6);
      const cable = (k, by, wide) => {
        const [p, q] = [wx * k + by, wy * k + by];
        return Math.sqrt(Math.max(0, 1 - Math.abs(noise(p, q) + 0.5 * noise(p * 2.1 + 7.3, q * 2.1) - 0.75) / wide)); // prettier-ignore
      };
      return 0.5 * noise(x * 0.5 + 71, y * 0.5) + cable(0.42, 0, 0.13) * 0.55 + cable(0.85, 31, 0.1) * 0.26;
    },
    // terraces
    (x, y) => {
      const wx = x + 0.5 * noise(x * 1.1 + 3.1, y * 1.1);
      const wy = y + 0.5 * noise(x * 1.1 + 19.7, y * 1.1);
      const h = (noise(wx * 0.42 + 3, wy * 0.42) + 0.45 * noise(wx * 1.05 + 9, wy * 1.05)) * 6.5;
      return (Math.floor(h) + smooth(0, 0.25, h % 1)) * 0.2;
    },
    // ridges
    (x, y) => {
      const ridge = (k, by) => (1 - Math.abs(2 * noise(x * k + by, y * k) - 1)) ** 2;
      const [a, b] = [ridge(0.52, 5), ridge(1.15, 31)];
      return a * 1.2 + (0.25 + a) * b * 0.45 * (1 + 0.5 * ridge(2.6, 57));
    },
    // craters
    (x, y) => {
      let sum = 0.4 + 0.35 * noise(x * 0.5 + 71, y * 0.5);
      for (const [k, by, tall] of [
        [0.46, 3, 2],
        [1.25, 40, 0.7],
      ]) {
        const [p, q] = [x * k + by, y * k + by];
        around(p, q, (i, j) => {
          const r = 0.16 + 0.4 * spot(i, j) ** 2;
          const d =
            Math.hypot(i + 0.25 + 0.5 * spot(i + 77, j) - p, j + 0.25 + 0.5 * spot(i, j + 77) - q) / r;
          sum += (0.34 * Math.exp(-(((d - 1) * 4.2) ** 2)) - 0.5 * (1 - smooth(0.45, 1, d))) * r * tall;
        });
      }
      return sum;
    },
    // dunes
    (x, y) => {
      const q =
        y * 0.62 + x * 0.22 + 1.5 * noise(x * 0.32 + 7, y * 0.26) + 0.22 * noise(x * 1.3 + 40, y * 1.3);
      const f = q - Math.floor(q);
      return smooth(0, 0.74, f) * (1 - smooth(0.74, 1, f)) * (0.35 + 0.8 * noise(x * 0.4 + 17, y * 0.4));
    },
    // blocks
    (x, y) => {
      const [p, q] = [(x * 0.92 + y * 0.39) * 0.9, (y * 0.92 - x * 0.39) * 0.9];
      const k = spot(Math.floor(p) + 9, Math.floor(q)) > 0.45 ? 2 : 1;
      const [i, j] = [Math.floor(p * k), Math.floor(q * k)];
      const [f, g] = [p * k - i, q * k - j];
      const side = Math.min(f, 1 - f, g, 1 - g) / k;
      return side < 0.07 ? 0 : 0.1 + 1.7 * spot(i + 37 * k, j) ** 2.2;
    },
    // spines
    (x, y) => {
      let high = 0;
      around(x * 1.15, y * 1.15, (i, j) => {
        const d = Math.hypot(i + 0.15 + 0.7 * spot(i + 3, j) - x * 1.15, j + 0.15 + 0.7 * spot(i, j + 8) - y * 1.15); // prettier-ignore
        const tall = 0.25 + 1.5 * spot(i + 17, j) ** 2;
        high = Math.max(high, tall * Math.max(0, 1 - d / (0.34 + 0.2 * tall)) ** 2);
      });
      return high + 0.16 * noise(x * 1.4 + 5, y * 1.4);
    },
  ];
  const SIDE = 192;
  const FINE = 14; // points to a unit of the land

  Object.assign(GenTiles, {
    SCANS: { terrain: 'FLYOVER', relief: 'SURVEY', specimen: 'SPECIMEN', signal: 'SIGNAL' },
    reliefs: new Map(), // "kind|place" → heights

    /* → height(x, z) of one of the lands, at a place of its own */
    relief(kind, place) {
      const key = `${kind}|${place}`;
      let made = this.reliefs.get(key);
      this.reliefs.delete(key);
      if (!made) {
        made = new Float32Array(SIDE * SIDE);
        const by = place * 13;
        for (let n = 0; n < made.length; n++)
          made[n] = RELIEFS[kind]((n % SIDE) / FINE + by, Math.floor(n / SIDE) / FINE + by);
        // from 0 to 1, whichever land it is
        const [low, high] = made.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [9, -9]);
        for (let n = 0; n < made.length; n++) made[n] = (made[n] - low) / (high - low);
      }
      this.reliefs.set(key, made); // (the last used last)
      if (this.reliefs.size > 16) this.reliefs.delete(this.reliefs.keys().next().value);
      const lap = (SIDE - 1) * 2;
      return (x, z) => {
        x = (((x * FINE) % lap) + lap) % lap;
        z = (((z * FINE) % lap) + lap) % lap;
        if (x > SIDE - 1) x = lap - x;
        if (z > SIDE - 1) z = lap - z;
        const [i, j] = [Math.min(x | 0, SIDE - 2), Math.min(z | 0, SIDE - 2)];
        const [f, g, at] = [x - i, z - j, j * SIDE + i];
        const top = made[at] + (made[at + 1] - made[at]) * f;
        const low = made[at + SIDE] + (made[at + SIDE + 1] - made[at + SIDE]) * f;
        return top + (low - top) * g;
      };
    },
    /* rows of a box pushed aside: by, 0–1; another way each 1/12 s */
    tear(b, x, y, w, h, by, u) {
      if (by < 0.02 || w < 8) return;
      const slot = Math.floor(u.t * 12);
      for (let j = 0, n = 0; j < h; n++) {
        const high = 1 + Math.floor(u.hash(slot * 61 + n, 31) ** 2 * 11);
        const shift = u.hash(slot * 61 + n, 32) < by ? Math.round((u.hash(slot * 61 + n, 33) - 0.5) * by * w) : 0; // prettier-ignore
        for (let row = y + j; shift && row < Math.min(y + j + high, y + h, b.y1); row++) {
          const old = b.data.slice(row * b.w + x, row * b.w + x + w);
          for (let i = 0; i < w; i++) b.data[row * b.w + x + i] = old[(i + shift + w) % w];
        }
        j += high;
      }
    },
  });

  Object.assign(GenTiles.WINDOWS, {
    terrain(b, x, y, w, h, u) {
      const { kind, place, from: start, name, torn, fast } = u.land;
      const height = this.relief(kind, place);
      const { BAYER } = TileBits;
      const { mid = x + w / 2, far: common = h * 1.4 } = u.view || {};
      const far = Math.min(common, h * 2.2);
      const top = h * 0.24; //  the horizon
      const eye = 2.1;
      const tall = 1.5;
      const cx = start[0] + 0.8 * Math.sin(u.t * 0.05);
      const cz = start[1] + u.t * 0.35 * fast;
      const near = (eye * far) / (h - top); // where flat ground meets the lower edge
      const ring = near * (0.6 + u.ages[0] * 7);
      const lit = Math.exp(-u.ages[0] * 1.8);
      const hot = b.hot(1);
      // scan lines, fixed to the land, from the nearest back: each hides what is lower behind it
      const gap = near * 0.075;
      const free = new Int16Array(w).fill(h);
      for (let n = Math.ceil((cz + near * 0.45) / gap); n * gap < cz + near * 7; n++) {
        const z = n * gap - cz;
        const fog = clamp(1.25 - z / (near * 6), 0, 1);
        const on = Math.abs(z - ring) < near * 0.3 ? lit : 0;
        let last = 0;
        for (let i = 0; i < w; i++) {
          const v = height(cx + ((x + i - mid) / far) * z, n * gap);
          const row = Math.max(0, Math.round(top + ((eye - v * tall) * far) / z));
          const from = i ? last : row;
          last = row;
          if (row >= free[i]) continue;
          // the line, joined up where it is steep
          const light = (0.1 + 1.5 * v * v) * fog + on;
          const c = v > 0.72 || on > 0.4 ? hot : 1;
          const end = Math.min(free[i], Math.max(row + 1, Math.min(from, row + 12)));
          for (let j = Math.max(row, b.y0 - y); j < end && y + j < b.y1; j++)
            if (light > BAYER[((y + j) & 3) * 4 + ((x + i) & 3)]) b.data[(y + j) * b.w + x + i] = c;
          free[i] = row;
        }
      }
      this.tear(b, x, y, w, h, torn, u);
      if (w < 74 || h < 34) return;
      b.strip(name, x + 3, y + 3, 0, 1);
      if (h > 60) b.strip(`Z ${(cz * 41).toFixed(1).padStart(6, '0')}`, x + 3, y + h - 13, 1, 0);
    },

    relief(b, x, y, w, h, u) {
      const { kind, place, torn } = u.land;
      const height = this.relief(kind, place);
      const k = 5.5 / Math.max(60, Math.min(w, h)); // land a dot
      // (to and fro over the middle of the land: its mirrored edges would show from above)
      const cx = 2.4 + 2.2 * Math.sin(u.t * 0.031 + 6.28 * u.hash(place, 36));
      const cz = 3 + 3 * Math.sin(u.t * 0.023 + 6.28 * u.hash(place, 37));
      const part = (u.flow / 4) % 1;
      const line = Math.round(part * (h + 6)) - 3;
      const slot = Math.floor(u.t * 10);
      b.shade(x, y, w, h, (i, j) => {
        if (j > line) {
          const v = spot(i + slot * 91, j + slot * 37);
          return (j - line < 14 ? 0.55 : 0.22) * v * (spot(j >> 2, slot) > 0.35 ? 1.6 : 0.6);
        }
        const v = height(cx + i * k, cz + j * k);
        const level = (v * 7) % 1;
        return level < 0.2 ? 1 : 0.32 * v * v;
      });
      b.fill(x, y + line, w, 2, b.hot(1));
      this.tear(b, x, y, w, h, torn, u);
      // what the scan has found: a place on the land each, boxed once the line has passed
      if (w < 60 || h < 40) return;
      for (let n = 0; n < 3; n++) {
        const at = Math.floor(u.flow / 4) * 3 + n;
        const [px, py] = [x + 8 + u.hash(at, 38) * (w - 44), y + 6 + u.hash(at, 39) * (h - 28)].map(
          Math.round
        );
        if (py - y > line) continue;
        b.box(px, py, 11, 11, b.hot(1));
        b.strip(String(100 + Math.floor(u.hash(at, 40) * 899)), px + 13, py + 1, 0, 1);
      }
    },

    specimen(b, x, y, w, h, u) {
      // worked out at every few dots and drawn out between them
      const by = Math.max(2, Math.ceil(Math.sqrt((w * h) / 5000)));
      const [cols, rows] = [Math.ceil(w / by) + 2, Math.ceil(h / by) + 2];
      const turn = Math.floor(u.flow / 4);
      const k = (3.2 + 2.4 * u.hash(turn, 41)) / Math.max(80, Math.min(w, h));
      const [ox, oy] = [u.hash(turn, 42) * 60 + u.t * 0.06, u.hash(turn, 43) * 60];
      const walls = new Float32Array(cols * rows);
      const owns = new Float32Array(cols * rows);
      for (let n = 0; n < walls.length; n++) {
        const [p, q] = [(n % cols) * by * k + ox, Math.floor(n / cols) * by * k + oy];
        let [first, second, own] = [9, 9, 0];
        around(p, q, (i, j) => {
          const a = 6.283 * spot(i, j + 50) + u.t * 0.3;
          const d = Math.hypot(i + 0.5 + 0.4 * Math.sin(a) - p, j + 0.5 + 0.4 * Math.cos(a * 0.9) - q);
          if (d < first) [second, first, own] = [first, d, spot(i + 5, j)];
          else second = Math.min(second, d);
        });
        walls[n] = second - first;
        owns[n] = own;
      }
      const stage = ((turn % 3) + 3) % 3; // as it is; only its walls; in the accent
      const thick = 0.13 + 0.12 * u.mid;
      const light = (i, j) => {
        const [p, q] = [i / by, j / by];
        const [c, r] = [p | 0, q | 0];
        const [f, g, at] = [p - c, q - r, r * cols + c];
        const top = walls[at] + (walls[at + 1] - walls[at]) * f;
        const wall = top + (walls[at + cols] + (walls[at + cols + 1] - walls[at + cols]) * f - top) * g;
        if (stage === 1) return Math.abs(wall - thick) < 0.035 ? 1 : 0.05;
        if (wall < thick) return 0.95 - 2.2 * wall;
        return 0.08 + (0.4 * owns[at] + 0.25 * u.pulse) * clamp((wall - thick) * 2.5, 0, 1);
      };
      b.shade(x, y, w, h, light, stage === 2 ? b.hot(1) : 1);
      const since = (u.flow % 4) / 4;
      this.tear(b, x, y, w, h, clamp(1 - since * 9, 0, 1) * 0.7, u);
      if (w < 70 || h < 34) return;
      b.strip(`PLATE ${String((((turn * 7) % 90) + 90) % 90).padStart(2, '0')}`, x + 3, y + 3, 0, 1);
      if (h < 56) return;
      b.fill(x + w - 32, y + h - 6, 27, 2, 1);
      b.strip('2 um', x + w - 32, y + h - 18, 1, 0);
    },

    signal(b, x, y, w, h, u) {
      // bars along the top that run on, a step a half beat
      const bars = Math.round(h * 0.3);
      const run = Math.floor(u.flow * 2) * 3;
      for (let i = 0; i < w; i++)
        if (spot((i + run) >> 1, 7) < 0.3 + 0.35 * spot((i + run) >> 4, 8)) b.fill(x + i, y, 1, bars, 1);
      // code, mirrored: written as it is, then every row turned round
      const lines = GenScreens.CODE;
      const from = Math.floor(u.flow * 2) + Math.floor(u.hash(0, 44) * lines.length);
      const top = y + bars + 3;
      const text = Math.max(0, Math.round(h * 0.42));
      b.clip(x, top, w, text);
      for (let i = 0; i * 11 < text; i++) {
        const line = lines[(from + i) % lines.length] || 'scan scan scan';
        b.text(line.trimStart().repeat(3), x + 2, top + i * 11, i % 4 === 2 ? b.hot(1) : 1);
      }
      for (let j = b.y0; j < b.y1; j++) b.data.subarray(j * b.w + b.x0, j * b.w + b.x1).reverse();
      b.clip(x, y, w, h);
      // and the noise under it, thicker with the highs
      const low = top + text + 2;
      const slot = Math.floor(u.t * 12);
      b.shade(x, low, w, y + h - low, (i, j) => {
        const band = 0.25 + 0.75 * spot(j >> 1, slot >> 2);
        return spot(i + slot * 53, j) * band * (0.75 + 0.6 * u.high);
      });
      const row = low + Math.floor(((u.flow / 2) % 1) * (y + h - low));
      b.fill(x, row, w, 2, b.hot(1));
      this.tear(b, x, y, w, h, Math.exp(-u.ages[2] * 7) * 0.6, u);
    },
  });
}
