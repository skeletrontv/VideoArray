/* gentraffic.js: what moves in the wireframe city (GenCity): its roads and train lines drawing themselves, then cars and
 * trains running along them. And the streets of a town where the map has none.
 *
 * Defines: GenTraffic
 *
 * GenTraffic.routes(city) joins the pieces of the land's lines inside the model into long ones, once (kept with the
 * model): [{ points: [x, y, z] each STEP apart, long, near (how close to the middle it comes), own (0–1) }] for the
 * main roads, the small streets and the train lines. Where a car is follows from the beats gone by and its number
 * alone, so a render matches the preview. Everything is drawn in a few strokes, whatever the traffic.
 */
'use strict';

const GenTraffic = {
  STEP: 0.03, //  between a route's points, in the model's units
  LANE: 0.0075, // from the middle of the road
  PACE: 0.045, //  a car goes so far in a beat
  CARS: 320, //    at most

  routes(city) {
    if (city.routes) return city.routes;
    if (!city.lines) return (city.routes = [[], [], []]);
    const { lists, x0, y0, scale } = city.lines;
    return (city.routes = lists.map((list, kind) => {
      const runs = list.flatMap((line) => this.inside(line, x0, y0, scale));
      return this.joined(runs)
        .map((run) => this.spaced(run, city))
        .filter(({ long }) => long > (kind === 1 ? 0.06 : 0.1))
        .sort((a, b) => a.near - b.near);
    }));
  },

  /* the parts of a line in the disc → lists of [x, y] */
  inside(line, x0, y0, scale) {
    const out = [];
    let run = null;
    let before = null;
    for (let i = 0; i < line.length; i += 2) {
      const p = [(line[i] - x0) * scale, (line[i + 1] - y0) * scale];
      const far = Math.hypot(...p);
      if (before) {
        const [a, b] = this.cut(before, p);
        if (a !== null) {
          const at = (k) => [before[0] + (p[0] - before[0]) * k, before[1] + (p[1] - before[1]) * k];
          if (!run) out.push((run = [at(a)]));
          run.push(at(b));
          if (b < 1) run = null;
        }
      }
      if (far >= 1) run = null;
      before = p;
    }
    return out;
  },
  /* where a → b is inside the unit circle: [from, to] (0–1), or nulls */
  cut([ax, ay], [bx, by]) {
    const [dx, dy] = [bx - ax, by - ay];
    const long = dx * dx + dy * dy;
    if (long < 1e-12) return [null, null];
    const half = (ax * dx + ay * dy) / long;
    const rest = half * half - (ax * ax + ay * ay - 1) / long;
    if (rest <= 0) return [null, null];
    const [from, to] = [Math.max(0, -half - Math.sqrt(rest)), Math.min(1, -half + Math.sqrt(rest))];
    return from < to ? [from, to] : [null, null];
  },

  /* runs that go on into each other, as one */
  joined(runs) {
    const key = ([x, y]) => `${Math.round(x * 400)},${Math.round(y * 400)}`;
    const ends = new Map();
    for (const run of runs)
      for (const end of [run[0], run[run.length - 1]]) {
        if (!ends.has(key(end))) ends.set(key(end), []);
        ends.get(key(end)).push(run);
      }
    const used = new Set();
    const way = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
    const out = [];
    for (const first of [...runs].sort((a, b) => b.length - a.length)) {
      if (used.has(first)) continue;
      used.add(first);
      let line = [...first];
      for (const _ of [0, 1]) {
        for (let more = true; more; ) {
          more = false;
          const end = line[line.length - 1];
          const going = way(line[line.length - 2], end);
          let [best, least] = [null, 0.8]; // (a turn sharper than this is another road)
          for (const run of ends.get(key(end)) || []) {
            if (used.has(run)) continue;
            const next = key(run[0]) === key(end) ? run : [...run].reverse();
            const turn = Math.abs(Math.sin((way(next[0], next[1]) - going) / 2)) * 2;
            if (turn < least) [best, least] = [[run, next], turn];
          }
          if (!best) break;
          used.add(best[0]);
          line.push(...best[1].slice(1));
          more = true;
        }
        line = line.reverse();
      }
      out.push(line);
    }
    return out;
  },

  /* a run as points the same distance apart, on the ground, from the end nearest the middle */
  spaced(run, city) {
    const at = [0];
    for (let i = 1; i < run.length; i++)
      at.push(at[i - 1] + Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1]));
    const long = at[at.length - 1];
    const count = Math.max(1, Math.round(long / this.STEP));
    const points = [];
    for (let n = 0, i = 0; n <= count; n++) {
      const d = (long * n) / count;
      while (i < at.length - 2 && at[i + 1] < d) i++;
      const k = clamp((d - at[i]) / (at[i + 1] - at[i] || 1), 0, 1);
      const x = run[i][0] + (run[i + 1][0] - run[i][0]) * k;
      const y = run[i][1] + (run[i + 1][1] - run[i][1]) * k;
      points.push([x, y, city.ground(x, y) + 0.002]);
    }
    const far = (p) => Math.hypot(p[0], p[1]);
    if (far(points[count]) < far(points[0])) points.reverse();
    const own = Math.abs(Math.sin(points[0][0] * 971.3 + points[0][1] * 557.1)) % 1;
    return { points, long, near: Math.min(...points.map(far)), own };
  },

  /* `d` along a route → [x, y, z], `aside` to its right */
  along({ points, long }, d, aside = 0) {
    const last = points.length - 1;
    const u = clamp((d / long) * last, 0, last);
    const i = Math.min(last - 1, Math.floor(u));
    const k = u - i;
    const [a, b] = [points[i], points[i + 1]];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const side = aside / (Math.hypot(dx, dy) || 1);
    return [a[0] + dx * k + dy * side, a[1] + dy * k - dx * side, a[2] + (b[2] - a[2]) * k];
  },

  /* ── drawing ── */

  /* `s`: { grown: how far the main roads, small streets and train lines have drawn themselves (0–1 each), flow (beats),
     traffic (0–1), rolling (0–1: how much of it is out), small } */
  paint(pen, city, eye, s) {
    const { ctx } = pen;
    const routes = this.routes(city);
    const path = (points) =>
      points.forEach((p, i) => {
        const [x, y] = eye(p[0], p[1], p[2]);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
    // the lines, each from its end nearest the middle; the inner ones first
    [
      [1, 0.07, 0.6],
      [0, 0.13, 0.85],
      [2, 0.22, 0.9],
    ].forEach(([kind, wide, alpha]) => {
      const grown = s.grown[kind];
      if (grown <= 0) return;
      const heads = [];
      ctx.beginPath();
      for (const { points, near } of routes[kind]) {
        const share = clamp(grown * 1.7 - near * 0.7, 0, 1);
        const count = Math.ceil(share * (points.length - 1));
        if (count < 1) continue;
        path(points.slice(0, count + 1));
        if (share < 1 && kind !== 1) heads.push(eye(...points[count]));
      }
      pen.dim(alpha, () => pen.stroke(wide, kind === 2 ? pen.accent : pen.ink));
      for (const [x, y] of heads) pen.dot(x, y, pen.t * 0.13, pen.accent);
    });
    if (s.traffic > 0 && s.rolling > 0) this.run(pen, routes, eye, s);
  },

  run(pen, routes, eye, s) {
    const { ctx } = pen;
    let left = Math.round(this.CARS * (s.small ? 0.25 : 1));
    const gap = (0.55 - 0.45 * s.traffic) * (s.small ? 2 : 1);
    // each way in one stroke: those going out from the middle, those coming in
    ctx.lineCap = 'round';
    for (const way of [1, -1]) {
      ctx.beginPath();
      for (const kind of [0, 1])
        for (const route of routes[kind]) {
          if (route.long < 0.12 || left <= 0) continue;
          const count = Math.floor(route.long / (gap * (kind ? 1.7 : 0.8)) + route.own);
          for (let i = 0; i < count && left > 0; i++) {
            const own = (Math.sin((i + 1) * 78.233 + route.own * 437.5 + way) * 0.5 + 0.5) * 0.8;
            if (own > s.rolling) continue;
            const speed = this.PACE * (kind ? 0.6 : 1) * (0.85 + 0.3 * route.own);
            const d = mod(
              ((i + own) / count) * route.long + s.flow * GenLoop.pace(speed, route.long),
              route.long
            );
            const at = way > 0 ? d : route.long - d;
            const tail = clamp(at - way * 0.028, 0, route.long);
            const [a, b] = [at, tail].map((v) => eye(...this.along(route, v, way * this.LANE)));
            ctx.moveTo(a[0], a[1]);
            ctx.lineTo(b[0], b[1]);
            left--;
          }
        }
      pen.stroke(s.small ? 0.2 : 0.26, way > 0 ? pen.accent : pen.ink);
    }
    ctx.lineCap = 'butt';
    // trains: carriages one behind the other
    ctx.beginPath();
    for (const train of this.trains(routes, s.flow, s.rolling))
      for (const [from, to] of train.carriages) {
        const [a, b] = [from, to].map((v) => eye(...this.along(train.route, v, train.aside)));
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
    pen.stroke(s.small ? 0.5 : 0.55, pen.paper);
    pen.stroke(s.small ? 0.34 : 0.4, pen.accent);
  },

  /* where the trains are → [{ route, number, head (along it), aside, carriages: [[from, to]] }] */
  trains(routes, flow, rolling = 1) {
    const out = [];
    const [count, each, gap] = [6, 0.036, 0.007];
    const length = count * (each + gap);
    for (const [k, route] of routes[2].entries()) {
      if (route.long < 0.4 || out.length > 7) continue;
      for (const way of [1, -1]) {
        if (rolling < (way > 0 ? 0.1 : 0.5)) continue;
        // (it comes in at one end, and is gone past the other before the next)
        const lap = route.long + length + 0.25;
        const d = mod(route.own * 3 + (way > 0 ? 0 : 0.6) + flow * GenLoop.pace(this.PACE * 1.5, lap), lap);
        const carriages = [];
        for (let i = 0; i < count; i++) {
          const [to, from] = [d - i * (each + gap), d - i * (each + gap) - each].map((v) =>
            clamp(v, 0, route.long)
          );
          if (to - from > 0.002) carriages.push(way > 0 ? [from, to] : [route.long - from, route.long - to]);
        }
        if (!carriages.length) continue;
        const head = clamp(way > 0 ? d : route.long - d, 0, route.long);
        out.push({ route, number: 100 + k * 20 + (way > 0 ? 1 : 2), head, aside: way * 0.008, carriages });
      }
    }
    return out;
  },

  /* ── a town where the map has none ── */

  /* Streets in a bent grid, every fourth a main road, and a train line: lists like land.lines. They stop at the water
     and where it's too steep. */
  town(city, { x0, y0, km, random, water }) {
    const { R, ground } = city;
    const turned = random() * Math.PI;
    const [c, s] = [Math.cos(turned), Math.sin(turned)];
    const bend = [random() * 6.28, 0.05 + 0.08 * random(), random() * 6.28, 0.05 + 0.08 * random()];
    const each = 0.1 / R; // 100 m
    const at = (u, v) => {
      const p = u + bend[1] * Math.sin(v * 2.2 + bend[0]);
      const q = v + bend[3] * Math.sin(u * 2.2 + bend[2]);
      return [c * p - s * q, s * p + c * q];
    };
    const lists = [[], [], []];
    const lay = (kind, place) => {
      let line = [];
      let before = null;
      const end = () => {
        if (line.length > 6) lists[kind].push(Float64Array.from(line));
        line = [];
      };
      for (let k = -24; k <= 24; k++) {
        const [x, y] = place((k / 24) * 1.15);
        const z = Math.hypot(x, y) < 1 ? ground(x, y) : 0;
        const steep = before !== null && Math.abs(z - before) / (1.15 / 24) > 0.75;
        before = z;
        if (Math.hypot(x, y) > 1.08 || water(x, y) || (steep && kind < 2)) end();
        else line.push(x0 + (x * R) / km, y0 + (y * R) / km);
      }
      end();
    };
    const many = Math.ceil(1.05 / each);
    for (let n = -many; n <= many; n++) {
      const kind = mod(n, 4) === 0 ? 0 : 1;
      lay(kind, (k) => at(k, n * each));
      lay(kind, (k) => at(n * each * 1.3, k));
    }
    const [off, sway] = [each * (0.5 + Math.floor(random() * 2)), 0.25 + 0.2 * random()];
    lay(2, (k) => at(k, off + sway * Math.sin(k * 1.6)));
    lay(2, (k) => at(-off - sway * Math.sin(k * 1.3 + 1), k));
    return lists;
  },
};
