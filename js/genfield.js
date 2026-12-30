/* genfield.js: an endless scroll with things on it (gen.hud 'targets'): towns and the roads between them, military
 * installations, boats and aircraft, in one colour, or in WAR in several that fire at each other (GenWar). Corner
 * windows pick some of them out (GenTargets).
 *
 * Defines: GEN_HUDS, GEN_AIMS, GEN_ARRIVALS, GEN_WRECKS, FIELD_DEFAULTS, GenField
 *
 * Where anything is follows from the land and the time alone: `spots` ranks places on a land once, so a higher count only
 * adds to what was there; aircraft fly straight, boats go in circles. The time is `clock`: seconds at the scroll's own even
 * pace (state.flow over state.hud().rate), never the beats', so nothing here jumps with the sound.
 * `look(T)` is the camera at any such time: windows and missiles ask where something will be, or was.
 */
'use strict';

const GEN_HUDS = { displays: 'Displays', targets: 'Targeting' };
const GEN_AIMS = { all: 'Everything', sites: 'Summits and towns', units: 'Vehicles and bases' };
const GEN_ARRIVALS = { both: 'Glitch and fade', glitch: 'Glitch', fade: 'Fade' };
const GEN_WRECKS = { 4: 'Back in 4 beats', 8: 'Back in 8 beats', 16: 'Back in 16 beats', 0: 'Stay' };

const FIELD_DEFAULTS = {
  hud: 'displays', // round an endless scroll: a GEN_HUDS name
  planes: 10, //      how many on the land (0–99)
  boats: 9,
  bases: 9,
  towns: 9, //        0–20
  roads: true,
  windows: 0.35, //   0–1: how often corner windows come up, so how many are up at a time
  stayFrom: 3, //     seconds a window stays: from, to
  stayTo: 7,
  targets: 'all', //  what they pick: a GEN_AIMS name
  arrive: 'both', //  how they come: a GEN_ARRIVALS name
  war: false,
  fire: 'bass', //    what sets missiles off: a GEN_SOURCES name
  missiles: 0.6, //   0–1: how many
  contrail: 3, //     seconds a missile's trail takes to fade (0.5–10)
  nukes: 0, //        0–1: how often bombers drop one (0: never)
  crater: 45, //      seconds the land takes to come back (10–180)
  wreck: 8, //        beats until what was hit is back (0: it isn't put out): a GEN_WRECKS name
};
Object.assign(GEN_LOOK_BASE, FIELD_DEFAULTS);

const GenField = {
  MOST: 99, //  of each kind, of each colour
  TOWNS: 20,
  SIDES: 8, //  colours at war
  /* red, green, blue, then the ones Add a colour gives */
  COLOURS: ['#ff4336', '#3dff6e', '#4a8dff', '#ffd23d', '#ff5cf0', '#3df5ff', '#ff9a3d', '#f4f4f4'],

  on: (gen) => gen.play === 'scroll' && gen.hud === 'targets',
  sides() {
    return this.COLOURS.slice(0, 3).map((colour) => ({ colour, planes: 5, boats: 4, bases: 4 }));
  },

  normalise(out, pick) {
    const whole = (value, most, fallback) =>
      Number.isFinite(Number(value)) ? clamp(Math.round(Number(value)), 0, most) : fallback;
    out.hud = pick(out.hud, GEN_HUDS, 'displays');
    for (const key of ['planes', 'boats', 'bases'])
      out[key] = whole(out[key], this.MOST, FIELD_DEFAULTS[key]);
    out.towns = whole(out.towns, this.TOWNS, FIELD_DEFAULTS.towns);
    out.roads = out.roads !== false;
    out.targets = pick(out.targets, GEN_AIMS, 'all');
    out.arrive = pick(out.arrive, GEN_ARRIVALS, 'both');
    out.war = out.war === true;
    out.fire = pick(out.fire, GEN_SOURCES, 'bass');
    out.wreck = Number(pick(String(out.wreck), GEN_WRECKS, '8'));
    for (const key of ['windows', 'missiles', 'nukes']) out[key] = clamp(Number(out[key]) || 0, 0, 1);
    out.contrail = clamp(Number(out.contrail) || FIELD_DEFAULTS.contrail, 0.5, 10);
    out.crater = clamp(Number(out.crater) || FIELD_DEFAULTS.crater, 10, 180);
    out.stayFrom = clamp(Number(out.stayFrom) || 3, 1, 60);
    out.stayTo = clamp(Number(out.stayTo) || 7, out.stayFrom, 60);
    // (made anew: never the same list in two recipes)
    const sides = Array.isArray(out.sides) ? out.sides.filter(Boolean).slice(0, this.SIDES) : [];
    out.sides = (sides.length > 1 ? sides : this.sides()).map((side, i) => ({
      colour: /^#[0-9a-f]{6}$/i.test(side.colour) ? side.colour : this.COLOURS[i],
      planes: whole(side.planes, this.MOST, 5),
      boats: whole(side.boats, this.MOST, 4),
      bases: whole(side.bases, this.MOST, 4),
    }));
  },

  /* a number 0–1 for these whole numbers */
  hash(a, b = 0, c = 0) {
    let v = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
    v = Math.imul(v ^ (v >>> 15) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f), 0x2c1b3c6d);
    v = Math.imul(v ^ (v >>> 13), 0x297a2d39);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
  },

  /* ── what's on a land (kept with it) ── */

  of: (land) => (land.field ||= { spots: {}, routes: new Map(), units: new Map(), plans: new Map() }),
  gap: (land, a, b) => (land.real ? a - b : GenMaps.wrap(a - b, land)),

  /* The best `count` places for a kind ('town', 'base', 'boat', 'air'), the best first: each as far as it can be from
     those before it, so any number of them is spread out. Fewer where there's no room (no sea, no boats). */
  spots(land, kind, count) {
    const kept = this.of(land).spots;
    const list = (kept[kind] ||= Object.assign([], { tried: 0 }));
    const salt = { town: 1, base: 2, boat: 3, air: 4 }[kind];
    const towns = kind === 'base' ? this.spots(land, 'town', this.TOWNS) : [];
    const round = [0, 1, 2, 3, 4, 5].map((k) => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)]);
    const water = kind === 'boat';
    const far = water ? 0.032 : 0.014; // (its circle, or its yard, all on water or all on land)
    const fits = (x, y) => {
      if (land.real && Math.min(x, y, 1 - x, 1 - y) < 0.03) return false;
      if (kind === 'air') return true;
      return (
        GenMaps.wet(land, x, y) === water &&
        round.every(([a, b]) => GenMaps.wet(land, x + a * far, y + b * far) === water)
      );
    };
    while (list.length < count && list.tried < count * 2 + 40) {
      const turn = list.tried++;
      let best = null;
      for (let k = 0; k < 14; k++) {
        const [x, y] = [this.hash(turn, k, salt * 10), this.hash(turn, k, salt * 10 + 1)];
        if (!fits(x, y)) continue;
        let near = 0.5;
        for (const other of list) near = Math.min(near, Math.hypot(this.gap(land, other.x, x), this.gap(land, other.y, y))); // prettier-ignore
        for (const other of towns) near = Math.min(near, 1.6 * Math.hypot(this.gap(land, other.x, x), this.gap(land, other.y, y))); // prettier-ignore
        if (near < 0.018) continue;
        if (kind === 'town' || kind === 'base') {
          // flat ground first
          const at = round.map(([a, b]) => GenMaps.height(land, x + a * 0.02, y + b * 0.02));
          near /= 1 + (Math.max(...at) - Math.min(...at)) * (kind === 'town' ? 9 : 4);
        }
        if (!best || near > best.near) best = { x, y, near };
      }
      if (best) list.push(best);
    }
    return list.slice(0, count);
  },

  /* A road from one place to another over the easiest ground, never over water → its points, the first inside the land and
     the rest carrying on from it past its edges; null: there's no way. */
  route(land, a, b) {
    const { routes } = this.of(land);
    const name = [a.x, a.y, b.x, b.y].join();
    if (routes.has(name)) return routes.get(name);
    const N = 96;
    const at = (v) => Math.floor(v * N);
    const [sx, sy] = [at(a.x), at(a.y)];
    const [ex, ey] = [sx + Math.round(this.gap(land, b.x, a.x) * N), sy + Math.round(this.gap(land, b.y, a.y) * N)]; // prettier-ignore
    // the piece of land it may use
    const room = 14;
    const [x0, y0] = [Math.min(sx, ex) - room, Math.min(sy, ey) - room];
    const [w, h] = [Math.abs(ex - sx) + 2 * room + 1, Math.abs(ey - sy) + 2 * room + 1];
    const ground = new Float32Array(w * h).fill(-1); // (looked up as it's reached; 2: water)
    const height = (i) => {
      if (ground[i] < 0) {
        const [x, y] = [((i % w) + x0 + 0.5) / N, (Math.floor(i / w) + y0 + 0.5) / N];
        const up = GenMaps.height(land, x, y);
        ground[i] = GenMaps.wet(land, x, y, up) ? 2 : up;
      }
      return ground[i];
    };
    const cost = new Float32Array(w * h).fill(Infinity);
    const from = new Int32Array(w * h).fill(-1);
    const [start, end] = [(sy - y0) * w + sx - x0, (ey - y0) * w + ex - x0];
    cost[start] = 0;
    // (a heap, the cheapest first)
    const heap = [[0, start]];
    const push = (one) => {
      let i = heap.push(one) - 1;
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (heap[up][0] <= one[0]) break;
        heap[i] = heap[up];
        i = up;
      }
      heap[i] = one;
    };
    const pop = () => {
      const top = heap[0];
      const one = heap.pop();
      if (heap.length) {
        let i = 0;
        for (;;) {
          let next = 2 * i + 1;
          if (next >= heap.length) break;
          if (next + 1 < heap.length && heap[next + 1][0] < heap[next][0]) next++;
          if (heap[next][0] >= one[0]) break;
          heap[i] = heap[next];
          i = next;
        }
        heap[i] = one;
      }
      return top;
    };
    const steps = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]; // prettier-ignore
    const done = new Uint8Array(w * h);
    while (heap.length) {
      const [, i] = pop();
      if (i === end) break;
      if (done[i]) continue;
      done[i] = 1;
      const [x, y] = [i % w, Math.floor(i / w)];
      for (const [dx, dy] of steps) {
        const [u, v] = [x + dx, y + dy];
        if (u < 0 || v < 0 || u >= w || v >= h) continue;
        const next = v * w + u;
        if (done[next] || (next !== end && height(next) === 2)) continue;
        const paid = cost[i] + Math.hypot(dx, dy) * (1 + Math.abs(height(next) - height(i)) * 90);
        if (paid >= cost[next]) continue;
        cost[next] = paid;
        from[next] = i;
        push([paid + Math.hypot(u + x0 - ex, v + y0 - ey), next]);
      }
    }
    let road = null;
    if (from[end] >= 0) {
      road = [];
      for (let i = end; i >= 0; i = from[i])
        road.unshift([((i % w) + x0 + 0.5) / N, (Math.floor(i / w) + y0 + 0.5) / N]);
      // corners rounded, and its ends in the middle of what it joins
      road[0] = [a.x, a.y];
      road[road.length - 1] = [a.x + this.gap(land, b.x, a.x), a.y + this.gap(land, b.y, a.y)];
      for (let turn = 0; turn < 2; turn++) {
        const cut = [road[0]];
        for (let i = 0; i < road.length - 1; i++) {
          const [p, q] = [road[i], road[i + 1]];
          for (const k of [0.25, 0.75]) cut.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]);
        }
        road = [...cut, road[road.length - 1]];
      }
    }
    routes.set(name, road);
    return road;
  },

  /* each town joined to the nearest one before it, bases to their nearest town → [{ points, major }] */
  roads(land, towns, bases) {
    const nearest = (one, list) => {
      const far = (other) => Math.hypot(this.gap(land, other.x, one.x), this.gap(land, other.y, one.y));
      return list.reduce((a, b) => (far(b) < far(a) ? b : a));
    };
    const joined = [
      ...towns.slice(1).map((town, i) => [nearest(town, towns.slice(0, i + 1)), town, true]),
      ...(towns.length ? bases.slice(0, 24).map((base) => [nearest(base, towns), base, false]) : []),
    ];
    return joined.map(([a, b, major]) => ({ points: this.route(land, a, b), major })).filter((road) => road.points); // prettier-ignore
  },

  AIR: ['jet', 'bomber', 'heli', 'jet', 'drone'],
  SEA: ['destroyer', 'patrol', 'sub', 'destroyer', 'carrier'],
  LAND: ['radar', 'silo', 'airbase', 'silo', 'radar', 'depot'],
  CALLED: {
    jet: 'VIPER', bomber: 'ATLAS', heli: 'ROOK', drone: 'WASP', destroyer: 'DDG', patrol: 'PTL', sub: 'SSN',
    carrier: 'CV', radar: 'RDR', silo: 'SILO', airbase: 'AFB', depot: 'DPT',
  }, // prettier-ignore
  PLACES: ['HARROW', 'STENMOUTH', 'OLDEN', 'KESTREL', 'BRAY', 'MARDEN', 'TOLLAN', 'VESTRY', 'LOWICK', 'ANSER', 'CAUL', 'PERRIN', 'DUNMORE', 'ISKER', 'FALLOW', 'WEXTER', 'NORRIS', 'TARN', 'ELDER', 'SOLWAY'], // prettier-ignore

  /* Everything on a land for this recipe → { units: [{ id, kind, type, name, n, side, at(T) → [x, y] }], roads } */
  world(land, gen) {
    const { planes, boats, bases, towns, roads, war, sides } = gen;
    const name = JSON.stringify([towns, roads, war ? sides.map((side) => [side.planes, side.boats, side.bases]) : [planes, boats, bases]]); // prettier-ignore
    const { units: kept } = this.of(land);
    if (kept.has(name)) return kept.get(name);
    const units = [];
    /* `count` of a kind; at war the colours take turns, so the same places change hands when it breaks out */
    const field = (kind, key, make) => {
      const turns = war ? sides.map((side) => side[key]) : [gen[key]];
      const spots = this.spots(land, kind, Math.max(...turns) * turns.length);
      spots.forEach((spot, i) => {
        const side = i % turns.length;
        if (Math.floor(i / turns.length) >= turns[side]) return;
        units.push({ kind, n: i, side: war ? side : -1, ...make(spot, i) });
      });
    };
    const called = (type, number) => `${this.CALLED[type]}-${number}`;
    const own = !land.real; // (a real place, or an invented one with towns, has its own towns and roads)
    const here = own ? this.spots(land, 'town', towns) : [];
    here.forEach(
      (spot, i) =>
      units.push({ id: `t${i}`, kind: 'town', type: 'town', name: this.PLACES[i], n: i, side: -1, at: () => [spot.x, spot.y] }) // prettier-ignore
    );
    const yards = [];
    field('base', 'bases', (spot, i) => {
      const type = this.LAND[i % 6];
      yards.push(spot);
      return { id: `b${i}`, type, name: called(type, 11 + ((i * 7) % 89)), at: () => [spot.x, spot.y] };
    });
    field('boat', 'boats', (spot, i) => {
      const type = this.SEA[i % 5];
      const [r, from] = [0.012 + 0.014 * this.hash(i, 31), this.hash(i, 32) * 2 * Math.PI];
      const speed = (this.hash(i, 33) < 0.5 ? -1 : 1) * (0.12 + 0.1 * this.hash(i, 34));
      const at = (T) => [spot.x + r * Math.cos(from + speed * T), spot.y + r * Math.sin(from + speed * T)];
      return { id: `s${i}`, type, name: called(type, 20 + i * 13), fast: 14 + Math.round(this.hash(i, 35) * 18), at }; // prettier-ignore
    });
    field('air', 'planes', (spot, i) => {
      const type = this.AIR[i % 5];
      const way = this.hash(i, 41) * 2 * Math.PI;
      const speed = { jet: 0.05, bomber: 0.034, heli: 0.017, drone: 0.02 }[type];
      const [dx, dy] = [Math.cos(way) * speed, Math.sin(way) * speed];
      // (over a real place it turns back at the edge)
      const over = land.real ? GenMaps.fold : (v) => v;
      return {
        id: `a${i}`,
        type,
        name: `${this.CALLED[type]} ${i + 1}`,
        fast: { jet: 540, bomber: 430, heli: 140, drone: 110 }[type] + Math.round(this.hash(i, 44) * 40),
        high: { jet: 310, bomber: 380, heli: 18, drone: 120 }[type] * 100 + Math.round(this.hash(i, 45) * 20) * 100, // prettier-ignore
        at: (T) => [over(spot.x + dx * T), over(spot.y + dy * T)],
      };
    });
    land.peaks.slice(0, 24).forEach(
      (peak, i) =>
      units.push({ id: `p${i}`, kind: 'site', type: 'site', name: peak.name, n: i, side: -1, peak, at: () => [peak.x, peak.y] }) // prettier-ignore
    );
    const out = { units, roads: own && roads ? this.roads(land, here, yards) : [] };
    if (kept.size > 12) kept.clear(); // (a dragged count)
    kept.set(name, out);
    return out;
  },

  /* ── where that is on the picture ── */

  /* What drawing one picture needs: `f`. Times are `clock` seconds. */
  frame(pen, view, map, s, size) {
    const { gen, land, state, its, views, seed } = s;
    const { rate, shots } = state.hud();
    const looks = new Map();
    const flat = view.map !== 'slices' && view.map !== 'flight';
    const f = { pen, gen, land, state, map, size, seed, flat, rate, shots, T: s.flow / rate };
    f.short = Math.min(map.w, map.h);
    /* the camera at a time: this moment's with what the sound does to it, the others without */
    f.look = (T) => {
      if (T === f.T) return { view, raw: s.raw };
      if (!looks.has(T)) {
        const { wide, close, square, aspect } = views;
        const { cam } = GenScroll.moment(land, seed, T * rate, gen.pace, wide, close, square, aspect, gen);
        const lap = view.map === 'flight' && land.real ? 2 : 1;
        const moved = { ...cam, x: mod(cam.x, lap), y: mod(cam.y, lap), far: [cam.x, cam.y] };
        looks.set(T, {
          view: flat ? { ...view, ...cam } : GenMaps.view(gen, { ...its, cam: moved }, map.w, map.h),
          raw: cam,
        });
      }
      return looks.get(T);
    };
    f.world = this.world(land, gen);
    // (everything that decides where things are, for what is worked out ahead)
    f.key = JSON.stringify([
      seed, rate, map.w, map.h, view.map, view.span, gen.scroll, gen.scrollSpeed, gen.zoom, gen.planes, gen.boats,
      gen.bases, gen.towns, gen.war, gen.sides, gen.targets, gen.windows, gen.stayFrom, gen.stayTo,
      gen.fire, gen.missiles, gen.wreck, gen.nukes, gen.crater,
    ]); // prettier-ignore
    const { plans } = this.of(land);
    if (!plans.has(f.key)) {
      if (plans.size > 40) plans.clear(); // (a dragged slider; many cells)
      plans.set(f.key, { aims: new Map(), salvos: new Map() });
    }
    f.plan = plans.get(f.key);
    return f;
  },

  /* a place on the land, in its copy (i, j) laps on → { x, y, inside }; `high`: at that height, not on the ground */
  put(f, look, x, y, i, j, high) {
    const { map, short } = f;
    if (!f.flat) {
      const { land } = f;
      return GenMaps.place(look.view, map, {
        x,
        y,
        h: high ?? Math.max(land.sea, GenMaps.height(land, x, y)),
      });
    }
    const { cam = look.raw } = look;
    const [c, s] = [Math.cos(cam.spin), Math.sin(cam.spin)];
    const [dx, dy] = [x + i - cam.x, y + j - cam.y];
    const px = map.x + map.w / 2 + ((c * dx + s * dy) / cam.span) * short;
    const py = map.y + map.h / 2 - ((c * dy - s * dx) / cam.span) * short;
    return { x: px, y: py, inside: px > map.x && px < map.x + map.w && py > map.y && py < map.y + map.h };
  },
  where(f, { unit, i, j }, T) {
    const [x, y] = unit.at(T);
    return this.put(f, f.look(T), x, y, i, j);
  },
  /* where it's heading on the picture, whatever the picture does */
  heading(f, { unit, i, j }) {
    const look = f.look(f.T);
    const [a, b] = [unit.at(f.T), unit.at(f.T + 0.05)];
    const [p, q] = [this.put(f, look, a[0], a[1], i, j), this.put(f, look, b[0], b[1], i, j)];
    return Math.atan2(q.y - p.y, q.x - p.x);
  },

  /* Everything in the picture at `T`, up to `beyond` pixels outside it → [{ unit, i, j, id, x, y }]. The land repeats, so a
     thing can be there twice: (i, j) says which copy, and `id` names that one. */
  seen(f, T, beyond = 0) {
    const look = f.look(T);
    const { map, land } = f;
    const out = [];
    const laps = land.real || !f.flat ? [0] : [-1, 0, 1];
    for (const unit of f.world.units) {
      const [x, y] = unit.at(T);
      const [li, lj] = land.real ? [0, 0] : [Math.round(look.raw.x - x), Math.round(look.raw.y - y)];
      for (const di of laps)
        for (const dj of laps) {
          const [i, j] = [li + di, lj + dj];
          const at = this.put(f, look, x, y, i, j);
          if (!f.flat && !at.inside) continue;
          if (at.x < map.x - beyond || at.x > map.x + map.w + beyond) continue;
          if (at.y < map.y - beyond || at.y > map.y + map.h + beyond) continue;
          out.push({ unit, i, j, id: `${unit.id},${i},${j}`, x: at.x, y: at.y });
        }
    }
    return out;
  },

  colour: (f, unit) => (unit.side < 0 ? f.pen.ink : f.gen.sides[unit.side].colour),
  lit: (T, rate = 9) => Math.floor(T * rate) % 2 === 0,

  /* ── drawing ── */

  ORDER: { site: 0, town: 1, base: 2, boat: 3, air: 4 },

  /* `between` draws what goes over the map and under the windows */
  paint(pen, view, map, s, size, between) {
    const { ctx, t } = pen;
    const f = this.frame(pen, view, map, s, size);
    const { gen, T } = f;
    // the land steps back a little, so what's on it stands out
    ctx.fillStyle = pen.paper;
    const lit = 0.3 * gen.landPulse + 0.15 * (f.state.surge || 0); // (less so where the land itself pulses)
    pen.dim((gen.war ? 0.66 : 0.5) - lit, () => ctx.fillRect(map.x, map.y, map.w, map.h));
    if (f.flat) this.paintRoads(f);
    const nukes = GenNukes.at(f);
    GenNukes.craters(f, nukes);
    const windows = GenTargets.up(f);
    const picked = new Set(windows.map(({ target }) => target.id));
    const war = gen.war ? GenWar.at(f) : { flying: [], down: new Map() };
    f.down = war.down;
    const r = t * (size === 'little' ? 0.85 : 0.66);
    const seen = this.seen(f, T, t * 3).sort((a, b) => this.ORDER[a.unit.kind] - this.ORDER[b.unit.kind]);
    const names = size === 'full';
    for (const one of seen) {
      const { unit, x, y } = one;
      if (GenNukes.gone(f, unit, T, nukes)) {
        war.down.set(one.id, 0); // (its window has lost it too)
        continue;
      }
      const colour = this.colour(f, unit);
      const angle = ['air', 'boat'].includes(unit.kind) ? this.heading(f, one) : 0;
      const back = war.down.get(one.id); // seconds since it was hit
      if (back !== undefined) {
        this.wreck(f, one, r, back, colour);
        continue;
      }
      if (unit.kind === 'air') {
        const [c, n] = [Math.cos(angle), Math.sin(angle)];
        const long = t * ({ jet: 4.6, bomber: 3.6 }[unit.type] || 2);
        ctx.beginPath();
        ctx.moveTo(x - c * t, y - n * t);
        ctx.lineTo(x - c * long, y - n * long);
        ctx.setLineDash([t * 0.1, t * 0.25]);
        pen.dim(0.7, () => pen.stroke(0.07, colour));
        ctx.setLineDash([]);
      }
      GenCraft.symbol(pen, unit, x, y, angle, r, T, colour);
      if (!names || picked.has(one.id) || unit.kind === 'site') continue;
      if (unit.kind === 'town') pen.knock(unit.name, x + t * 1.6, y - t * 0.36, 0.8);
      else this.label(pen, unit.name, x + t, y + t * 0.36, 0.62, colour);
    }
    if (gen.war) GenWar.paint(f, war.flying);
    GenNukes.paint(f, nukes);
    between();
    GenTargets.paint(f, windows);
  },

  label(pen, text, x, y, k, colour) {
    const { t } = pen;
    pen.back(x - t * 0.07, y, pen.width(text, k) + t * 0.14, t * k);
    pen.text(text, x, y, k, colour);
  },

  /* what was hit: gone but for a cross and a broken outline, flickering as it comes back */
  wreck(f, { unit, x, y }, r, since, colour) {
    const { pen, gen, rate, T } = f;
    const { ctx } = pen;
    const left = gen.wreck / rate - since;
    if (left < 0.5 && this.lit(T, 14)) return GenCraft.symbol(pen, unit, x, y, 0, r, T, colour);
    ctx.beginPath();
    for (const k of [-1, 1]) {
      ctx.moveTo(x - r * 0.55, y - r * 0.55 * k);
      ctx.lineTo(x + r * 0.55, y + r * 0.55 * k);
    }
    pen.dim(0.6, () => pen.stroke(0.09, colour));
    ctx.beginPath();
    ctx.arc(x, y, r * 1.1, 0, 2 * Math.PI);
    ctx.setLineDash([r * 0.3, r * 0.4]);
    pen.dim(0.4, () => pen.stroke(0.06, colour));
    ctx.setLineDash([]);
  },

  paintRoads(f) {
    const { pen, land } = f;
    const { ctx } = pen;
    const look = f.look(f.T);
    const lines = f.world.roads.map((road) => {
      const [x, y] = road.points[0];
      const [li, lj] = land.real ? [0, 0] : [Math.round(look.raw.x - x), Math.round(look.raw.y - y)];
      const out = [];
      for (const i of [-1, 0, 1])
        for (const j of [-1, 0, 1]) {
          const points = road.points.map(([u, v]) => this.put(f, look, u, v, li + i, lj + j));
          if (points.some((p) => p.inside)) out.push(points);
        }
      return { ...road, out };
    });
    const draw = (major) => {
      ctx.beginPath();
      for (const road of lines)
        if (road.major === major)
          for (const points of road.out)
            points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    };
    ctx.lineJoin = 'round';
    const small = f.size === 'full' ? 1 : 0.8;
    draw(false);
    pen.stroke(0.38 * small, pen.paper);
    ctx.setLineDash([pen.t * 0.32, pen.t * 0.21]);
    pen.stroke(0.085 * small);
    ctx.setLineDash([]);
    draw(true);
    pen.stroke(0.52 * small, pen.paper);
    pen.stroke(0.25 * small);
    pen.stroke(0.12 * small, pen.paper);
  },
};
