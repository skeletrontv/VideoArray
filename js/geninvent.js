/* geninvent.js: invented places for the Maps style that have what a real one has: rivers, a shore, towns, roads,
 * streets, a metro, buildings, names and coordinates, all worked out from a seed.
 *
 * Defines: GEN_COUNTRIES, GenInvent
 *
 * GenInvent.make(kind, seed, world) → a land made with Places.make, so everything that reads a real place reads these
 * too (land.real: it ends at its edges, and its water is a shore, not a height). Its coordinates are somewhere on the
 * coasts of the invented world `world` (GenGlobe.invented). About 0.3 s of work, once a seed (GenMaps.land keeps it).
 * Reordering its random() calls changes saved maps.
 */
'use strict';

const GEN_COUNTRIES = { harbour: 'Harbour city', delta: 'River delta', highland: 'Mountain towns' };

const GenInvent = {
  /* km across, how far the city's streets reach (km), its tallest building (m), how many towns besides */
  KINDS: {
    harbour: { km: 13, reach: 3.1, tall: 210, towns: 4 },
    delta: { km: 16, reach: 2.8, tall: 130, towns: 6 },
    highland: { km: 15, reach: 1.7, tall: 45, towns: 6 },
  },

  /* smooth noise, 0–1 */
  noise(random, cells) {
    const N = cells + 2;
    const grid = Float32Array.from({ length: N * N }, random);
    return (x, y) => {
      const gx = clamp(x, 0, 1) * cells;
      const gy = clamp(y, 0, 1) * cells;
      const i = Math.floor(gx);
      const j = Math.floor(gy);
      const a = gx - i;
      const b = gy - j;
      const u = a * a * (3 - 2 * a);
      const v = b * b * (3 - 2 * b);
      const k = j * N + i;
      const low = grid[k] + (grid[k + 1] - grid[k]) * u;
      const high = grid[k + N] + (grid[k + N + 1] - grid[k + N]) * u;
      return low + (high - low) * v;
    };
  },

  namer(random) {
    const first = 'HAL VOR TES KOR SKE IR GRE AR MOE NUB BRA DUN FEN OS THU VAL RIM STO KAR LOM'.split(' ');
    const last = 'DEN RA DAL VIK MER GARD NES HOLM BEK EN ER UN'.split(' ');
    const used = new Set();
    const one = (list) => list[Math.floor(random() * list.length)];
    return (after = '') => {
      let name;
      do name = one(first) + one(last);
      while (used.has(name));
      used.add(name);
      return name + after;
    };
  },

  make(kind, seed, world) {
    const plan = this.KINDS[kind];
    const { km } = plan;
    const random = seededRandom(seed * 17 + Object.keys(this.KINDS).indexOf(kind) * 211 + 9);
    const metres = this.ground(kind, random);
    const N = Places.SIDE;
    const at = (x, y) => {
      const gx = clamp(x * N - 0.5, 0, N - 1.001);
      const gy = clamp(y * N - 0.5, 0, N - 1.001);
      const i = Math.floor(gx);
      const j = Math.floor(gy);
      const k = j * N + i;
      const [a, b] = [gx - i, gy - j];
      return (
        (metres[k] * (1 - a) + metres[k + 1] * a) * (1 - b) +
        (metres[k + N] * (1 - a) + metres[k + N + 1] * a) * b
      );
    };
    const wet = new Uint8Array(N * N * 4);
    for (let j = 0; j < N * 2; j++)
      for (let i = 0; i < N * 2; i++)
        wet[j * N * 2 + i] = at((i + 0.5) / N / 2, (j + 0.5) / N / 2) < 0 ? 1 : 0;

    const word = this.namer(random);
    const towns = this.towns(plan, at, random);
    const roads = this.roads(towns, at, km);
    const { major, minor, areas } = this.streets(plan, towns, at, random);
    const { metro, stations } = this.metro(plan, towns[0], at, random);

    const title = word();
    const spot = GenGlobe.invented(world).home(seed);
    const dry = metres.map((v) => Math.max(0, v));
    const land = Places.make({ id: kind, ...spot, km, title, metres: dry, wet });
    const lines = [[...roads, ...major], minor, metro];
    land.lines = lines;
    land.ways = Places.ways(lines);
    land.streets = Places.lengths(lines.slice(0, 2), km);
    this.buildings(land, plan, towns, random);

    const people = (size) => Math.round((3000 + 420000 * size ** 2) / 100) * 100;
    const names = towns.map(({ x, y, size }, i) => ['town', i ? word() : title, x, y, people(size)]);
    for (const { x, y } of areas) names.push(['area', word(), x, y, 0]);
    for (const { x, y } of stations) names.push(['station', word(), x, y, 0]);
    for (const { x, y } of this.summits(at)) names.push(['peak', word(), x, y, 0]);
    Places.name(land, names);
    land.invented = true;
    return land;
  },

  /* metres above the water, below 0 in it */
  ground(kind, random) {
    const N = Places.SIDE;
    const layers = (first, count) =>
      Array.from({ length: count }, (_, i) => [this.noise(random, first << i), 0.5 ** (i + 1)]);
    const sum = (list, x, y) => {
      let total = 0;
      for (const [noise, share] of list) total += share * noise(x, y);
      return total;
    };
    const broad = layers(3, 6);
    const warp = layers(3, 3);
    const other = layers(4, 3);
    const folds = this.noise(random, 4);
    // a river's place across the map for each y, and a second one's
    const waves = Array.from({ length: 4 }, () => [random() * 6.28, 0.6 + random() * 0.8]);
    const bend = (y, a, b) =>
      0.055 * waves[a][1] * Math.sin(y * 9 + waves[a][0]) +
      0.022 * waves[b][1] * Math.sin(y * 23 + waves[b][0]);
    const middle = 0.36 + 0.28 * random();
    const side = random() < 0.5 ? -1 : 1;
    const river = (y) => middle + bend(y, 0, 1);
    // the second joins the first at `meet`, or leaves it there on its way to the sea
    const meet = kind === 'delta' ? 0.62 : 0.5 + 0.12 * random();
    const second = (y) => {
      const off = kind === 'delta' ? Math.max(0, meet - y) : Math.max(0, y - meet);
      return river(y) + side * (off * 0.75 + bend(y, 2, 3) * Math.min(1, off * 8));
    };
    const slant = (y) => (river(y + 0.004) - river(y - 0.004)) / 0.008;
    const slant2 = (y) => (second(y + 0.004) - second(y - 0.004)) / 0.008;
    const out = new Float32Array(N * N);
    for (let j = 0; j < N; j++) {
      const y0 = (j + 0.5) / N;
      const r = river(y0);
      const lean = Math.hypot(1, slant(y0));
      const r2 = second(y0);
      const lean2 = Math.hypot(1, slant2(y0));
      for (let i = 0; i < N; i++) {
        const x0 = (i + 0.5) / N;
        const wx = sum(warp, x0, y0) - 0.44;
        const wy = sum(other, x0, y0) - 0.44;
        const low = sum(broad, x0 + 0.2 * wx, y0 + 0.2 * wy); // ~0.5
        const ridge = 1 - Math.abs(folds(x0 + 0.25 * wx, y0 + 0.25 * wy) * 2 - 1);
        let v;
        let wide;
        let steep;
        if (kind === 'harbour') {
          const inland = y0 - 0.27 - 0.42 * wx - 0.16 * Math.sin(x0 * 5 + waves[2][0]);
          v = inland * 260 + Math.max(0, inland - 0.12) * 900 * ridge * low + (low - 0.5) * 70;
          wide = 0.011 + 0.03 * Math.max(0, 0.5 - y0);
          steep = 900;
        } else if (kind === 'delta') {
          const inland = y0 - 0.2 - 0.3 * wx;
          v = inland * 60 + (low - 0.42) * 130 + Math.max(0, inland - 0.5) * 500 * ridge * low;
          wide = 0.014 + 0.026 * Math.max(0, 0.6 - y0);
          steep = 500;
        } else {
          v = 130 + 1900 * ridge ** 1.6 * low + 420 * (low - 0.5);
          wide = 0.006 + 0.05 * Math.exp(-(((y0 - 0.3) / 0.13) ** 2)); // a long lake in the valley
          steep = 1900;
        }
        // rivers lie in valleys: the ground climbs away from them
        const d = Math.min(
          Math.abs(x0 - r) / lean - wide,
          (kind === 'delta' ? y0 < meet : y0 > meet) ? Math.abs(x0 - r2) / lean2 - wide * 0.6 : 1
        );
        const bank = d * steep * (0.5 + low);
        out[j * N + i] = Math.min(v, d < 0 ? Math.max(-8, d * 900) - 0.2 : bank + d * d * 9000 + 1.2);
      }
    }
    return out;
  },

  /* where towns stand: level ground near water, apart from each other; the city first */
  towns(plan, at, random) {
    const tries = [];
    for (let k = 0; k < 700; k++) {
      const [x, y] = [0.07 + 0.86 * random(), 0.07 + 0.86 * random()];
      const h = at(x, y);
      if (h <= 1) continue;
      let water = 0;
      let slope = 0;
      for (let a = 0; a < 8; a++) {
        const [dx, dy] = [Math.cos((a * Math.PI) / 4), Math.sin((a * Math.PI) / 4)];
        if (at(x + dx * 0.05, y + dy * 0.05) < 0) water++;
        slope += Math.abs(at(x + dx * 0.02, y + dy * 0.02) - h);
      }
      const near = Math.min(water, 3) * 0.35 - (water > 4 ? 1 : 0);
      tries.push({ x, y, score: near - slope / 90 - h / 700, middle: Math.hypot(x - 0.5, y - 0.45) });
    }
    if (!tries.length) tries.push({ x: 0.5, y: 0.5, score: 0, middle: 0 });
    const list = [];
    const best = (of) => tries.reduce((a, b) => (of(b) > of(a) ? b : a));
    const city = best((one) => one.score - one.middle * 3);
    list.push({ x: city.x, y: city.y, size: 1, reach: plan.reach / plan.km });
    while (list.length <= plan.towns) {
      const far = (one) => Math.min(...list.map((o) => Math.hypot(o.x - one.x, o.y - one.y) - o.reach));
      const next = best((one) => one.score + Math.min(far(one), 0.2) * 7);
      if (far(next) < 0.07) break;
      const size = 0.12 + 0.3 * random();
      list.push({ x: next.x, y: next.y, size, reach: (0.45 + 1.7 * size) / plan.km });
    }
    return list;
  },

  /* roads between them, and off the map: the way that costs least, over ground as level as it can find */
  roads(towns, at, km) {
    const N = 80;
    const heights = Float32Array.from({ length: N * N }, (_, k) =>
      at(((k % N) + 0.5) / N, (Math.floor(k / N) + 0.5) / N)
    );
    const used = new Uint8Array(N * N);
    const place = ({ x, y }) => clamp(Math.floor(y * N), 0, N - 1) * N + clamp(Math.floor(x * N), 0, N - 1);
    const steps = [-1, 0, 1].flatMap((b) => [-1, 0, 1].map((a) => [a, b])).filter(([a, b]) => a || b);
    const route = (from, done) => {
      const cost = new Float32Array(N * N).fill(Infinity);
      const back = new Int32Array(N * N).fill(-1);
      const heap = [[0, from]];
      cost[from] = 0;
      const push = (one) => {
        let i = heap.push(one) - 1;
        for (let up; i && heap[(up = (i - 1) >> 1)][0] > heap[i][0]; i = up)
          [heap[i], heap[up]] = [heap[up], heap[i]];
      };
      const pop = () => {
        const [top] = heap;
        const last = heap.pop();
        if (!heap.length) return top;
        heap[0] = last;
        for (let i = 0; ; ) {
          let least = i;
          for (const down of [i * 2 + 1, i * 2 + 2])
            if (down < heap.length && heap[down][0] < heap[least][0]) least = down;
          if (least === i) return top;
          [heap[i], heap[least]] = [heap[least], heap[i]];
          i = least;
        }
      };
      while (heap.length) {
        const [so, k] = pop();
        if (so > cost[k]) continue;
        if (done(k)) {
          const path = [];
          for (let at2 = k; at2 >= 0; at2 = back[at2]) {
            path.push(at2);
            used[at2] = 1;
          }
          return path;
        }
        const [i, j] = [k % N, Math.floor(k / N)];
        for (const [a, b] of steps) {
          if (i + a < 0 || j + b < 0 || i + a >= N || j + b >= N) continue;
          const next = (j + b) * N + i + a;
          const climb = Math.abs(heights[next] - heights[k]) / ((km * 1000) / N);
          const water = heights[next] < 0 ? 7 : 0; // (a bridge)
          const by = so + Math.hypot(a, b) * (used[next] ? 0.35 : 1) * (1 + climb * 14 + water);
          if (by >= cost[next]) continue;
          cost[next] = by;
          back[next] = k;
          push([by, next]);
        }
      }
      return [];
    };
    const paths = [];
    towns.slice(1).forEach((town, i) => {
      const nearest = towns
        .slice(0, i + 1)
        .reduce((a, b) =>
          Math.hypot(b.x - town.x, b.y - town.y) < Math.hypot(a.x - town.x, a.y - town.y) ? b : a
        );
      const to = place(nearest);
      paths.push(route(place(town), (k) => k === to));
    });
    const edges = [(k) => k % N === 0, (k) => k % N === N - 1, (k) => k >= N * (N - 1)];
    for (const edge of edges) paths.push(route(place(towns[0]), edge));
    return paths
      .filter((path) => path.length > 1)
      .map((path) => {
        let line = path.map((k) => [((k % N) + 0.5) / N, (Math.floor(k / N) + 0.5) / N]);
        for (let twice = 0; twice < 3; twice++)
          line = [
            line[0],
            ...line.slice(1).flatMap(([x, y], i) => {
              const [px, py] = line[i];
              return [
                [px * 0.75 + x * 0.25, py * 0.75 + y * 0.25],
                [px * 0.25 + x * 0.75, py * 0.25 + y * 0.75],
              ];
            }),
            line[line.length - 1],
          ];
        return Float32Array.from(line.flat());
      });
  },

  /* a town's grid of streets: a city is several, each laid out its own way */
  streets(plan, towns, at, random) {
    const { km } = plan;
    const districts = [];
    for (const town of towns) {
      const count = town.size === 1 ? 6 : 1;
      const base = random() * Math.PI;
      for (let i = 0; i < count; i++) {
        const way = random() * 2 * Math.PI;
        const off = i ? town.reach * (0.45 + 0.4 * random()) : 0;
        districts.push({
          town,
          x: town.x + Math.cos(way) * off,
          y: town.y + Math.sin(way) * off,
          angle: base + (i ? (random() - 0.5) * 1.3 : 0),
          block: [(0.085 + 0.03 * random()) / km, (0.15 + 0.07 * random()) / km],
          edge: [random() * 6.28, random() * 6.28],
        });
      }
    }
    const lies = (d, x, y) => {
      const { town, edge } = d;
      const [dx, dy] = [x - town.x, y - town.y];
      const way = Math.atan2(dy, dx);
      const reach =
        town.reach * (0.82 + 0.13 * Math.sin(way * 3 + edge[0]) + 0.09 * Math.sin(way * 5 + edge[1]));
      if (Math.hypot(dx, dy) > reach || Math.min(x, y, 1 - x, 1 - y) < 0) return false;
      const own = Math.hypot(x - d.x, y - d.y);
      for (const o of districts)
        if (o.town === town && o !== d && Math.hypot(x - o.x, y - o.y) < own) return false;
      const h = at(x, y);
      return h > 1 && Math.abs(at(x + 0.004, y) - h) + Math.abs(at(x, y + 0.004) - h) < 0.0011 * km * 1000;
    };
    const major = [];
    const minor = [];
    const step = 0.03 / km;
    for (const d of districts) {
      const [c, s] = [Math.cos(d.angle), Math.sin(d.angle)];
      const reach = d.town.reach * 1.9;
      for (const turned of [0, 1]) {
        const apart = d.block[turned];
        const [ux, uy, vx, vy] = turned ? [-s, c, c, s] : [c, s, -s, c];
        for (let n = -Math.ceil(reach / apart); n * apart < reach; n++) {
          const to = n % (turned ? 4 : 6) === 0 ? major : minor;
          let run = [];
          for (let a = -reach; a <= reach + step; a += step) {
            const x = d.x + ux * a + vx * n * apart;
            const y = d.y + uy * a + vy * n * apart;
            if (a <= reach && lies(d, x, y)) run.push(x, y);
            else {
              if (run.length > 5) to.push(Float32Array.from([run[0], run[1], ...run.slice(-2)]));
              run = [];
            }
          }
        }
      }
    }
    const areas = districts.filter(({ town }) => town.size === 1).filter(({ x, y }) => at(x, y) > 0);
    return { major, minor, areas };
  },

  /* two or three lines across the city, a station every 0.8 km */
  metro(plan, city, at, random) {
    if (plan.reach < 2) return { metro: [], stations: [] };
    const metro = [];
    const stations = [];
    const turn = random() * Math.PI;
    const count = 2 + (random() < 0.6 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const way = turn + (i * Math.PI) / count;
      const curve = (random() - 0.5) * 0.9;
      const line = [];
      const long = city.reach * 0.92;
      for (let k = -24; k <= 24; k++) {
        const a = (k / 24) * long;
        const off = curve * long * ((k / 24) ** 2 - 0.02);
        const x = city.x + Math.cos(way) * a - Math.sin(way) * off;
        const y = city.y + Math.sin(way) * a + Math.cos(way) * off;
        if (Math.min(x, y, 1 - x, 1 - y) < 0.01) continue;
        line.push(x, y);
        const every = Math.max(2, Math.round((0.8 / plan.km / long) * 24));
        const apart = stations.every((o) => Math.hypot(o.x - x, o.y - y) > 0.35 / plan.km);
        if (k % every === 0 && apart && at(x, y) > 0) stations.push({ x, y });
      }
      if (line.length > 3) metro.push(Float32Array.from(line));
    }
    return { metro, stations };
  },

  /* how many stand in each square, and how tall they get */
  buildings(land, plan, towns, random) {
    const S = Places.SQUARES;
    land.built = new Uint16Array(S * S);
    land.tall = new Uint8Array(S * S);
    for (let k = 0; k < S * S; k++) {
      const [x, y] = [((k % S) + 0.5) / S, (Math.floor(k / S) + 0.5) / S];
      const luck = random();
      if (!land.streets[k]) continue;
      for (const town of towns) {
        const d = Math.hypot(x - town.x, y - town.y) / town.reach;
        if (d > 1.1) continue;
        land.built[k] = Math.round(land.streets[k] * (70 - 30 * d));
        const most = 9 + (plan.tall - 9) * town.size * Math.exp(-((d / 0.3) ** 2)) * (0.45 + 0.55 * luck);
        land.tall[k] = Math.round(Math.max(most, 8 + 34 * luck ** 5));
      }
    }
  },

  summits(at) {
    const N = 48;
    const found = [];
    const h = (i, j) => at((i + 0.5) / N, (j + 0.5) / N);
    for (let j = 2; j < N - 2; j++)
      for (let i = 2; i < N - 2; i++) {
        const v = h(i, j);
        if (v < 60) continue;
        let top = true;
        for (let b = -2; b <= 2 && top; b++)
          for (let a = -2; a <= 2; a++) if (h(i + a, j + b) > v) top = false;
        if (top) found.push({ x: (i + 0.5) / N, y: (j + 0.5) / N, v });
      }
    return found.sort((a, b) => b.v - a.v).slice(0, 9);
  },
};
