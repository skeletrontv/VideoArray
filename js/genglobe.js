/* genglobe.js: the globe a journey starts from (GenJourney): the Earth, or an invented world, as a wireframe that
 * turns, finds a place and closes in on it.
 *
 * Defines: GenGlobe
 *
 * A world is { lines (coasts, as points on a ball of radius 1: x, y, z each), dots (spread over the land), home(seed)
 * (somewhere on a coast: { lat, lon }) }. The Earth's coasts are COASTLINE; an invented world's are where noise on the
 * ball crosses the sea's level, from its seed. Its dots are worked out when first drawn. Everything is drawn in 2D
 * with the survey's pen, from where the camera is: `view` = { lat, lon (what it looks at), r (the ball's radius) }.
 */
'use strict';

const GenGlobe = {
  KEPT: 4, // invented worlds kept
  worlds: new Map(),
  own: null, // the Earth

  /* a point on the ball: x to 0° 90° E, y north, z to 0° 0° */
  ball(lat, lon) {
    const [a, b] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180];
    return [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)];
  },

  world: (land, seed) => (land.real && !land.invented ? GenGlobe.earth() : GenGlobe.invented(seed)),

  /* where on it a land is */
  home(land, seed) {
    if (land.real) return { lat: land.lat, lon: land.lon };
    return this.invented(seed).home(seed);
  },

  earth() {
    if (this.own) return this.own;
    const flat = Places.numbers(Uint8Array.from(atob(COASTLINE), (c) => c.charCodeAt(0)));
    const lines = [];
    const rings = [];
    let at = 1;
    let [x, y] = [0, 0];
    for (let n = flat[0]; n > 0; n--) {
      const count = flat[at++];
      const ring = new Float32Array(count * 2);
      let run = [];
      for (let i = 0; i < count; i++) {
        ring[i * 2] = (x += flat[at++]) * 0.05;
        ring[i * 2 + 1] = (y += flat[at++]) * 0.05;
        // (where the map was cut open isn't a coast)
        const seam = (k) => Math.abs(ring[k * 2]) > 179.9 || ring[k * 2 + 1] < -89;
        if (i && seam(i) && seam(i - 1)) {
          if (run.length > 3) lines.push(Float32Array.from(run));
          run = [];
        }
        run.push(...this.ball(ring[i * 2 + 1], ring[i * 2]));
      }
      if (run.length > 3) lines.push(Float32Array.from(run));
      rings.push(ring);
    }
    // on land if a line west from there crosses the coasts an odd number of times
    const land = (lat, lon) => {
      let odd = false;
      for (const ring of rings)
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const [ay, by] = [ring[i + 1], ring[j + 1]];
          if (ay > lat !== by > lat && lon > ring[i] + ((ring[j] - ring[i]) * (lat - ay)) / (by - ay))
            odd = !odd;
        }
      return odd;
    };
    return (this.own = { lines, land, dots: null });
  },

  invented(seed) {
    const key = Math.floor(seed) % 100000;
    let world = this.worlds.get(key);
    if (world) return world;
    const random = seededRandom(key * 29 + 3);
    const grid = Float32Array.from({ length: 4096 }, random);
    const lattice = (x, y, z) => grid[((x & 15) << 8) | ((y & 15) << 4) | (z & 15)];
    const noise = (x, y, z) => {
      const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
      const ease = (t) => t * t * (3 - 2 * t);
      const [u, v, w] = [ease(x - i), ease(y - j), ease(z - k)];
      const row = (b, c) => lattice(i, b, c) * (1 - u) + lattice(i + 1, b, c) * u;
      const face = (c) => row(j, c) * (1 - v) + row(j + 1, c) * v;
      return face(k) * (1 - w) + face(k + 1) * w;
    };
    const height = ([x, y, z]) => {
      let sum = 0;
      for (let o = 0, f = 1.9, share = 0.5; o < 5; o++, f *= 2.05, share *= 0.55)
        sum += share * noise(x * f + 5 + o * 3, y * f + 5, z * f + 5);
      return sum;
    };
    // its heights each 2°, and the level that leaves a third of it dry
    const [W, H] = [180, 90];
    const points = [];
    const h = new Float32Array((W + 1) * (H + 1));
    for (let j = 0; j <= H; j++)
      for (let i = 0; i <= W; i++) {
        const point = this.ball(j * 2 - 90, i * 2 - 180);
        points.push(point);
        h[j * (W + 1) + i] = height(point);
      }
    const level = Float32Array.from(h).sort()[Math.floor(h.length * 0.64)];
    // the coast, square by square
    const lines = [];
    const shores = [];
    const cut = (a, b) => {
      const k = (level - h[a]) / (h[b] - h[a]);
      const p = points[a].map((v, c) => v + (points[b][c] - v) * k);
      const long = Math.hypot(...p);
      return p.map((v) => v / long);
    };
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const a = j * (W + 1) + i;
        const corners = [a, a + 1, a + W + 2, a + W + 1];
        const ends = [];
        for (let e = 0; e < 4; e++) {
          const [p, q] = [corners[e], corners[(e + 1) % 4]];
          if (h[p] > level !== h[q] > level) ends.push(cut(p, q));
        }
        for (let e = 0; e + 1 < ends.length; e += 2) {
          lines.push(Float32Array.from([...ends[e], ...ends[e + 1]]));
          const lat = j * 2 - 89;
          if (Math.abs(lat) > 12 && Math.abs(lat) < 58) shores.push({ lat, lon: i * 2 - 179 });
        }
      }
    world = {
      lines,
      land: (lat, lon) => height(this.ball(lat, lon)) > level,
      dots: null,
      home: (n) => shores[Math.floor(seededRandom(n * 37 + 11)() * shores.length)] || { lat: 20, lon: 10 },
    };
    this.worlds.set(key, world);
    if (this.worlds.size > this.KEPT) this.worlds.delete(this.worlds.keys().next().value);
    return world;
  },

  /* a dot every 3° or so of the land */
  dots(world) {
    if (world.dots) return world.dots;
    const out = [];
    for (let lat = -57; lat <= 81; lat += 3) {
      const count = Math.max(3, Math.round(120 * Math.cos((lat * Math.PI) / 180)));
      for (let i = 0; i < count; i++) {
        const lon = ((i + 0.5) / count) * 360 - 180;
        if (world.land(lat, lon)) out.push(...this.ball(lat, lon));
      }
    }
    return (world.dots = Float32Array.from(out));
  },

  /* the lines of latitude and longitude, `every` degrees (kept) */
  grids: {},
  grid(every) {
    if (this.grids[every]) return this.grids[every];
    const rings = [];
    const steps = Array.from({ length: 73 }, (_, i) => i * 5);
    for (let lat = every - 90; lat < 90; lat += every)
      rings.push(steps.flatMap((lon) => this.ball(lat, lon)));
    for (let lon = 0; lon < 180; lon += every) rings.push(steps.flatMap((a) => this.ball(a - 90, lon)));
    return (this.grids[every] = rings);
  },

  /* ── drawing ── */

  /* → a function: a point on the ball → [x, y, how near (below 0: on the far side)] in `box` */
  eye(view, box) {
    const [sa, ca] = [Math.sin((view.lat * Math.PI) / 180), Math.cos((view.lat * Math.PI) / 180)];
    const [so, co] = [Math.sin((view.lon * Math.PI) / 180), Math.cos((view.lon * Math.PI) / 180)];
    const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
    return (x, y, z) => {
      const east = co * x - so * z;
      const deep = so * x + co * z;
      return [cx + east * view.r, cy - (ca * y - sa * deep) * view.r, sa * y + ca * deep];
    };
  },

  paint(pen, box, world, view, small) {
    const { ctx, t } = pen;
    const eye = this.eye(view, box);
    const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
    const { r } = view;
    const near = Math.hypot(box.w, box.h) / 2 / r; // what's further than this from the middle is outside the box
    const path = (line, far) => {
      let last = null;
      for (let i = 0; i < line.length; i += 3) {
        const p = eye(line[i], line[i + 1], line[i + 2]);
        const seen = far ? p[2] < 0 : p[2] >= 0;
        if (last && seen) {
          ctx.moveTo(last[0], last[1]);
          ctx.lineTo(p[0], p[1]);
        }
        last = seen ? p : null;
      }
    };
    // the grid: every 15° (finer as it comes closer), the far side showing through
    const every = r > box.h * 2 ? 5 : 15;
    const rings = this.grid(every);
    const draw = (lines, far, width, alpha, colour) => {
      ctx.beginPath();
      for (const line of lines) path(line, far);
      pen.dim(alpha, () => pen.stroke(width, colour));
    };
    if (near > 0.9 && !small) {
      draw(rings, true, 0.05, 0.13);
      draw(world.lines, true, 0.06, 0.2);
    }
    draw(rings, false, 0.05, small ? 0.25 : 0.32);
    if (!small) {
      const dots = this.dots(world);
      const size = Math.max(1, Math.min(t * 0.16, r * 0.008));
      const list = [];
      for (let i = 0; i < dots.length; i += 3) {
        const p = eye(dots[i], dots[i + 1], dots[i + 2]);
        if (p[2] > 0) list.push([p[0] - size / 2, p[1] - size / 2, size, size]);
      }
      pen.dim(0.6, () => pen.bars(list));
    }
    draw(world.lines, false, 0.13, 1);
    if (near < 1) return;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 2 * Math.PI);
    pen.stroke(0.1);
  },

  /* a circle on the ball, `far` degrees round a place, as points of the picture (null where it's behind) */
  circle(eye, { lat, lon }, far, count = 40) {
    const [x, y, z] = this.ball(lat, lon);
    const east = [Math.cos((lon * Math.PI) / 180), 0, -Math.sin((lon * Math.PI) / 180)];
    const north = [y * east[2], z * east[0] - x * east[2], -y * east[0]];
    const [c, s] = [Math.cos((far * Math.PI) / 180), Math.sin((far * Math.PI) / 180)];
    return Array.from({ length: count + 1 }, (_, i) => {
      const a = (i / count) * 2 * Math.PI;
      const [u, v] = [Math.cos(a) * s, Math.sin(a) * s];
      const p = eye(
        x * c + east[0] * u + north[0] * v,
        y * c + north[1] * v,
        z * c + east[2] * u + north[2] * v
      );
      return p[2] >= 0 ? p : null;
    });
  },
};
