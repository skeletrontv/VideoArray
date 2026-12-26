/* gencity.js: a piece of a map as a wireframe model seen from the side: its ground, its streets, and buildings along
 * them. A journey (GenJourney) ends by circling one.
 *
 * Defines: GenCity
 *
 * GenCity.of(land, spot, seed) works a model out once and keeps it with the land: a disc of `R` km round the spot, in
 * units of R (x east, y north, z up). The streets are the land's own (land.lines), as are the water and the heights;
 * the buildings are made up, as many and as tall as the land's counts say (land.built, land.tall), side by side along
 * the streets and never on one. Where nobody lives it is the ground alone, a bigger piece of it.
 *
 * It is drawn back to front, each thing filled with the background before its lines, so what is behind stays hidden.
 * `view` = { turn, tilt (how steeply it's looked down on: π/2 from straight above), size (output pixels a unit) }.
 */
'use strict';

const GenCity = {
  MOST: 640, //  buildings
  KEPT: 14, //   models kept a land: those shown, and the next of each
  GROUND: 26, // squares of ground each way
  REAL: 0.62, // km round a spot where the buildings are the real ones
  EACH: 6, //    metres round each street kept clear

  /* `town`: where the land has no streets, invent some (GenTraffic.town) */
  of(land, spot, seed, town = false) {
    town = town && !land.lines;
    land.cities ||= new Map();
    const key = `${spot.x.toFixed(4)},${spot.y.toFixed(4)},${seed},${town}`;
    let city = land.cities.get(key);
    if (city) land.cities.delete(key); // (to the end: the first goes first)
    city ||= this.make(land, spot, seed, town);
    if (land.cities.size >= this.KEPT) land.cities.delete(land.cities.keys().next().value);
    land.cities.set(key, city);
    return city;
  },

  make(land, { x: x0, y: y0 }, seed, town) {
    const km = GenMaps.km(land);
    const random = seededRandom((seed * 131 + Math.round(x0 * 9973) * 17 + Math.round(y0 * 9973)) >>> 0);
    const S = Places.SQUARES;
    const square = (list, x, y) =>
      list ? list[clamp(Math.floor(y * S), 0, S - 1) * S + clamp(Math.floor(x * S), 0, S - 1)] : 0;
    const per = (S / km) ** 2;
    // buildings a km² round there
    let dense = 0;
    for (let k = 0; k < 9; k++)
      dense += (square(land.built, x0 + ((k % 3) - 1) / S, y0 + (Math.floor(k / 3) - 1) / S) * per) / 9;
    if (town) dense = 1300;
    // the real buildings, where they are known one by one
    const real = land.blocksIn;
    const known = !!real && Math.max(Math.abs(x0 - real.x), Math.abs(y0 - real.y)) < real.half - 0.3 / km;
    const lived = known || (dense > 60 && !!(land.lines || town));
    const R = known
      ? this.REAL
      : lived
        ? clamp(Math.sqrt(520 / (Math.PI * dense)), 0.33, 0.9)
        : clamp(km * 0.07, 0.9, 5);
    const on = (x, y) => [x0 + (x * R) / km, y0 + (y * R) / km]; // a place in the model → on the land

    // the ground: its heights, made steeper where it's gentle
    const G = this.GROUND;
    const metres = [];
    for (let j = 0; j <= G; j++)
      for (let i = 0; i <= G; i++) {
        const [x, y] = on((i / G) * 2 - 1, (j / G) * 2 - 1);
        metres.push(Math.max(land.sea ? 0 : -1e4, GenMaps.metres(land, GenMaps.height(land, x, y))));
      }
    const low = Math.min(...metres);
    const relief = Math.max(...metres) - low;
    const steeper = clamp((lived ? 0.16 : 0.5) / Math.max(1e-6, relief / 1000 / R), 1, lived ? 1.6 : 3.5);
    const unit = steeper / 1000 / R;
    const mean = metres.reduce((sum, v) => sum + v, 0) / metres.length;
    const heights = metres.map((v) => (v - mean) * unit); // (the middle of them level with the rim)
    const ground = (x, y) => {
      const gx = clamp(((x + 1) / 2) * G, 0, G - 0.001);
      const gy = clamp(((y + 1) / 2) * G, 0, G - 0.001);
      const [i, j] = [Math.floor(gx), Math.floor(gy)];
      const [a, b] = [gx - i, gy - j];
      const k = j * (G + 1) + i;
      return (
        (heights[k] * (1 - a) + heights[k + 1] * a) * (1 - b) +
        (heights[k + G + 1] * (1 - a) + heights[k + G + 2] * a) * b
      );
    };
    const water = (x, y) => GenMaps.wet(land, ...on(x, y));
    const city = {
      R,
      lived,
      ground,
      heights,
      relief,
      squares: [],
      ways: [[], [], []],
      buildings: [],
      tallest: [],
      known,
      heart: town ? random() : 0,
    };
    for (let j = 0; j < G; j++)
      for (let i = 0; i < G; i++) {
        const [x, y] = [((i + 0.5) / G) * 2 - 1, ((j + 0.5) / G) * 2 - 1];
        if (Math.hypot(x, y) < 1) city.squares.push({ i, j, x, y, wet: water(x, y) });
      }
    const lines = land.lines || (town ? GenTraffic.town(city, { x0, y0, km, random, water }) : null);
    if (lines) {
      this.ways(city, lines, x0, y0, km / R);
      city.lines = { lists: lines, x0, y0, scale: km / R }; // (GenTraffic.routes)
    }
    if (known) this.stand(city, land.blocks, x0, y0, km);
    else if (lived) this.build(city, { random, square, on, dense, water, land });
    // (towers no higher than half the disc is wide)
    const highest = Math.max(0.01, ...city.buildings.map(({ high }) => high));
    if (highest > 0.5) for (const one of city.buildings) one.high *= 0.5 / highest;
    city.tallest = [...city.buildings].sort((a, b) => b.metres - a.metres).slice(0, 12);
    return city;
  },

  /* the real buildings (land.blocks) inside the disc: the biggest of them */
  stand(city, blocks, x0, y0, km) {
    const { R } = city;
    const m = 1 / 1000 / R;
    const near = [];
    for (const one of blocks) {
      const [x, y] = [((one.x - x0) * km) / R, ((one.y - y0) * km) / R];
      if (Math.hypot(x, y) < 0.97) near.push([one.area * one.metres, x, y, one]);
    }
    near.sort((a, b) => b[0] - a[0]);
    for (const [, x, y, one] of near.slice(0, this.MOST)) {
      // which way it stands: along its longest side
      let [ux, uy, longest] = [1, 0, 0];
      one.outline.forEach(([ax, ay], i) => {
        const [bx, by] = one.outline[(i + 1) % one.outline.length];
        const long = Math.hypot(bx - ax, by - ay);
        if (long > longest) [ux, uy, longest] = [(bx - ax) / long, (by - ay) / long, long];
      });
      let [wide, deep] = [0, 0];
      for (const [px, py] of one.outline) {
        wide = Math.max(wide, Math.abs(px * ux + py * uy));
        deep = Math.max(deep, Math.abs(py * ux - px * uy));
      }
      const { metres, name, guessed, outline } = one;
      city.buildings.push({
        x,
        y,
        ux,
        uy,
        wide: wide * m,
        deep: deep * m,
        z: city.ground(x, y),
        metres,
        high: metres * m * (1.3 + 5 / metres),
        far: Math.hypot(x, y),
        own: 0,
        steps: 0,
        outline: outline.map(([px, py]) => [x + px * m, y + py * m]),
        name,
        guessed,
      });
    }
  },

  /* the streets inside the disc, in short pieces that follow the ground */
  ways(city, lists, x0, y0, scale) {
    const each = 0.09;
    lists.forEach((list, kind) => {
      for (const line of list)
        for (let i = 0; i + 3 < line.length; i += 2) {
          let [ax, ay] = [(line[i] - x0) * scale, (line[i + 1] - y0) * scale];
          let [bx, by] = [(line[i + 2] - x0) * scale, (line[i + 3] - y0) * scale];
          // the part of it in the disc
          const [dx, dy] = [bx - ax, by - ay];
          const long = dx * dx + dy * dy;
          if (long < 1e-9) continue;
          const half = (ax * dx + ay * dy) / long;
          const rest = half * half - (ax * ax + ay * ay - 1) / long;
          if (rest <= 0) continue;
          const [from, to] = [Math.max(0, -half - Math.sqrt(rest)), Math.min(1, -half + Math.sqrt(rest))];
          if (from >= to) continue;
          [ax, ay, bx, by] = [ax + dx * from, ay + dy * from, ax + dx * to, ay + dy * to];
          const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / each));
          const piece = [];
          for (let p = 0; p <= parts; p++) {
            const [x, y] = [ax + ((bx - ax) * p) / parts, ay + ((by - ay) * p) / parts];
            piece.push([x, y, city.ground(x, y)]);
          }
          city.ways[kind].push(piece);
        }
    });
  },

  build(city, { random, square, on, dense, water, land }) {
    const { R } = city;
    const m = 1 / 1000 / R; // a metre
    // what's taken: 300 × 300 points
    const N = 300;
    const taken = new Uint8Array(N * N);
    const mark = (x, y, r) => {
      const at = (v) => Math.round(((v + 1) / 2) * N);
      const reach = Math.max(0, Math.round((r / 2) * N));
      for (let j = at(y) - reach; j <= at(y) + reach; j++)
        for (let i = at(x) - reach; i <= at(x) + reach; i++)
          if (i >= 0 && j >= 0 && i < N && j < N) taken[j * N + i] = 1;
    };
    const free = (x, y) => {
      const [i, j] = [x, y].map((v) => Math.round(((v + 1) / 2) * N));
      return i >= 0 && j >= 0 && i < N && j < N && !taken[j * N + i];
    };
    const streets = [...city.ways[0], ...city.ways[1]];
    for (const line of streets)
      for (let i = 0; i + 1 < line.length; i++) {
        const [a, b] = [line[i], line[i + 1]];
        const parts = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * N * 0.6) || 1;
        for (let p = 0; p <= parts; p++)
          mark(a[0] + ((b[0] - a[0]) * p) / parts, a[1] + ((b[1] - a[1]) * p) / parts, this.EACH * m);
      }
    const wanted = Math.min(this.MOST, Math.PI * R * R * dense * 1.1);
    // the fewer there are for the streets, the wider each stands
    const put = (x, y, ux, uy, wide, deep) => {
      if (city.buildings.length >= this.MOST || Math.hypot(x, y) > 0.97) return false;
      const spots = [];
      for (const a of [-1, -0.33, 0.33, 1])
        for (const b of [-1, 0, 1]) {
          const px = x + ux * a * wide - uy * b * deep;
          const py = y + uy * a * wide + ux * b * deep;
          if (!free(px, py)) return false;
          spots.push([px, py]);
        }
      if (water(x, y)) return false;
      for (const [px, py] of spots) mark(px, py, 2.5 * m);
      // (an invented town's towers stand round its middle)
      const most = city.heart
        ? 14 + (60 + 110 * city.heart) * Math.exp(-((Math.hypot(x, y) / 0.38) ** 2))
        : square(land.tall, ...on(x, y)) || 12;
      const metres = Math.max(
        5,
        (5 + Math.max(0, most - 5) * random() ** (most > 40 ? 2.2 : 1.2)) * (0.9 + 0.2 * random())
      );
      // tall ones stand on a wider foot
      city.buildings.push({
        x,
        y,
        ux,
        uy,
        wide,
        deep,
        z: city.ground(x, y),
        metres,
        high: metres * m * (1.4 + 9 / metres), // (low ones a little taller than they are)
        far: Math.hypot(x, y),
        own: random(),
        steps: metres > 60 && random() < 0.55 ? 0.55 + 0.25 * random() : 0, // (a narrower top)
      });
      return true;
    };
    const order = streets.map((line) => [random(), line]).sort((a, b) => a[0] - b[0]);
    for (let round = 0; round < 2; round++)
      for (const [, line] of order) {
        const [a, b] = [line[0], line[line.length - 1]];
        const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (long < 14 * m) continue;
        const [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
        for (const side of [-1, 1])
          for (let along = 6 * m; along < long; ) {
            if (city.buildings.length > wanted) return;
            const wide = (5.5 + 11 * random() ** 2) * m;
            const deep = (4.5 + 5.5 * random()) * m;
            const off = (this.EACH + 2.5 + round * 19) * m + deep;
            const x = a[0] + ux * (along + wide) - uy * off * side;
            const y = a[1] + uy * (along + wide) + ux * off * side;
            // (where one doesn't fit, a little further on another may)
            along += put(x, y, ux, uy, wide, deep) ? wide * 2 + (3 + 5 * random()) * m : 7 * m;
          }
      }
  },

  /* ── drawing ── */

  /* → a function: a place in the model → [x, y, how far away] in the picture */
  eye({ turn, tilt, size }, box) {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const [ct, st] = [Math.cos(tilt), Math.sin(tilt)];
    const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
    const D = 3.4;
    return (x, y, z) => {
      const rx = c * x - s * y;
      const ry = s * x + c * y;
      const far = ry * ct - z * st;
      const k = (size * D) / (D + far);
      return [cx + rx * k, cy - (z * ct + ry * st) * k, far];
    };
  },

  /* `s`: { rise (0–1.6: how far out buildings have come up), open (the same of the ground, else as `rise`), ways
     (GenTraffic.paint's settings: the roads draw themselves and carry traffic; none: plain ones), lines (contour lines
     for the ground, not a net), lift (× their height), rings (how far out each radar
     ring is), look (buildings lit up: a Map of building → 0–1), colours (8, low to high), small, fewer (a middling cell) } */
  paint(pen, box, city, view, s) {
    const { ctx, t } = pen;
    const eye = this.eye(view, box);
    const { turn } = view;
    const [c, sn] = [Math.cos(turn), Math.sin(turn)];
    const away = ({ x, y }) => sn * x + c * y; // (the camera is at the low end)
    this.ground(pen, city, eye, away, s);
    // fewer in a small cell (the real ones: the biggest)
    const share = s.small ? 1 / 3 : s.fewer ? 1 / 2 : 1;
    const shown =
      share === 1
        ? city.buildings
        : city.known
          ? city.buildings.slice(0, Math.ceil(city.buildings.length * share))
          : city.buildings.filter((one, i) => i % (1 / share) === 0 || city.tallest.includes(one));
    const list = shown.map((one) => [away(one), one]).sort((a, b) => b[0] - a[0]);
    const line = Math.max(1, t * 0.055);
    ctx.lineJoin = 'round';
    for (const [, one] of list) {
      const up = GenShow.out((s.rise * 1.6 - one.far) * 2.6) * s.lift;
      if (up <= 0) continue;
      const high = one.high * up;
      const lit = s.look.get(one) || 0;
      const passing = s.rings.some((r) => Math.abs(one.far - r) < 0.035);
      const share = clamp(one.metres / Math.max(40, city.tallest[0].metres), 0, 1);
      const colour = lit || passing ? pen.accent : s.colours[Math.min(7, Math.floor(share ** 1.3 * 8))];
      this.box(pen, eye, one, one.z, one.z + high * (one.steps || 1), 1, colour, line, lit, s);
      if (one.steps)
        this.box(pen, eye, one, one.z + high * one.steps, one.z + high, 0.6, colour, line, lit, s);
    }
    ctx.lineJoin = 'miter';
  },

  box(pen, eye, one, foot, top, wide, colour, line, lit, s) {
    const { ctx } = pen;
    // (a hundred of these a frame: loops, not lists of lists)
    let { outline } = one;
    if (!outline) {
      const [w, d] = [one.wide * wide, one.deep * wide];
      const [ax, ay, bx, by] = [one.ux * w, one.uy * w, -one.uy * d, one.ux * d];
      const { x, y } = one;
      outline = [[x + ax + bx, y + ay + by], [x - ax + bx, y - ay + by], [x - ax - bx, y - ay - by], [x + ax - bx, y + ay - by]]; // prettier-ignore
    }
    const count = outline.length;
    const low = [];
    const high = [];
    for (let i = 0; i < count; i++) {
      low.push(eye(outline[i][0], outline[i][1], foot));
      high.push(eye(outline[i][0], outline[i][1], top));
    }
    ctx.beginPath();
    const sides = []; // the first corner of each side that looks this way
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const [a, b, b2] = [low[i], low[j], high[j]];
      if ((b[0] - a[0]) * (b2[1] - a[1]) - (b[1] - a[1]) * (b2[0] - a[0]) >= 0) continue;
      sides.push(i);
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineTo(b2[0], b2[1]);
      ctx.lineTo(high[i][0], high[i][1]);
      ctx.closePath();
    }
    for (let i = 0; i < count; i++)
      if (i) ctx.lineTo(high[i][0], high[i][1]);
      else ctx.moveTo(high[0][0], high[0][1]);
    ctx.closePath();
    ctx.fillStyle = pen.paper;
    ctx.fill();
    if (lit) {
      ctx.fillStyle = colour;
      pen.dim(lit * 0.6, () => ctx.fill());
    }
    // floors
    const tall = Math.abs(high[0][1] - low[0][1]);
    const floors = s.small ? 0 : Math.min(count > 6 || s.fewer ? 6 : 14, Math.floor(tall / (pen.t * 0.42)));
    for (let k = 1; k < floors; k++)
      for (const i of sides) {
        const j = (i + 1) % count;
        const at = k / floors;
        ctx.moveTo(low[i][0] + (high[i][0] - low[i][0]) * at, low[i][1] + (high[i][1] - low[i][1]) * at);
        ctx.lineTo(low[j][0] + (high[j][0] - low[j][0]) * at, low[j][1] + (high[j][1] - low[j][1]) * at);
      }
    ctx.strokeStyle = colour;
    ctx.lineWidth = line * (lit ? 1.8 : 1);
    ctx.stroke();
  },

  ground(pen, city, eye, away, s) {
    const { ctx, t } = pen;
    const G = this.GROUND;
    const at = (i, j) => eye((i / G) * 2 - 1, (j / G) * 2 - 1, city.heights[j * (G + 1) + i]);
    const open = (s.open ?? s.rise) * 1.6; // how far out it has been drawn
    const hilly = !s.lines && city.relief / 1000 / city.R > 0.05;
    const grid = [];
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) grid.push(at(i, j));
    const squares = city.squares.filter(({ x, y }) => Math.hypot(x, y) < open);
    if (hilly) squares.sort((a, b) => away(b) - away(a));
    const outline = ({ i, j }) => {
      const k = j * (G + 1) + i;
      [grid[k], grid[k + 1], grid[k + G + 2], grid[k + G + 1]].forEach(([x, y], n) =>
        n ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
      );
      ctx.closePath();
    };
    const faint = GenShow.mixed(pen.paper, pen.ink, city.lived ? 0.16 : 0.75);
    const line = Math.max(1, t * 0.05);
    if (hilly)
      for (const one of squares) {
        ctx.beginPath();
        outline(one);
        ctx.fillStyle = pen.paper;
        ctx.fill();
        const far = Math.hypot(one.x, one.y);
        ctx.strokeStyle = s.rings.some((r) => Math.abs(far - r) < 0.05) ? pen.accent : faint;
        ctx.lineWidth = line;
        if (!one.wet) ctx.stroke();
      }
    else if (s.lines) this.contours(pen, city, eye, open, s);
    else {
      ctx.beginPath();
      for (const one of squares) if (!one.wet) outline(one);
      ctx.strokeStyle = faint;
      ctx.lineWidth = line;
      ctx.stroke();
    }
    // water: short level lines
    ctx.beginPath();
    for (const { i, j, wet } of squares) {
      if (!wet) continue;
      const k = j * (G + 1) + i;
      const [a, b] = [grid[k], grid[k + 1]];
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(a[0] + (b[0] - a[0]) * 0.5, a[1] + (b[1] - a[1]) * 0.5);
    }
    pen.dim(0.55, () => pen.stroke(0.07));
    if (s.ways) {
      GenTraffic.paint(pen, city, eye, s.ways);
      return;
    }
    // streets: small, main, metro
    [
      [1, 0.07, 0.45],
      [0, 0.13, 0.85],
      [2, 0.24, 1],
    ].forEach(([kind, wide, alpha]) => {
      ctx.beginPath();
      for (const piece of city.ways[kind]) {
        if (Math.hypot(piece[0][0], piece[0][1]) > open) continue;
        piece.forEach((p, i) => {
          const [x, y] = eye(...p);
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        });
      }
      pen.dim(alpha, () => pen.stroke(wide, kind === 2 ? pen.accent : pen.ink));
    });
  },

  /* the ground as the map it came out of: lines of the same height, every fifth a strong one */
  contours(pen, city, eye, open, s) {
    const lines = this.lines(city);
    const { ctx } = pen;
    for (const strong of [false, true]) {
      ctx.beginPath();
      for (const [ax, ay, bx, by, z, level] of lines) {
        if ((level % 5 === 0) !== strong || Math.hypot(ax, ay) > open) continue;
        const [a, b] = [eye(ax, ay, z), eye(bx, by, z)];
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      pen.dim(strong ? 0.75 : 0.4, () => pen.stroke(strong ? 0.09 : 0.055, s.colours[strong ? 5 : 3]));
    }
  },
  lines(city) {
    return (city.contours ||= this.trace(city));
  },
  /* → [x0, y0, x1, y1, z, its number] each */
  trace({ heights: rough, squares }) {
    const G = this.GROUND;
    // (smoothed a little: heights in whole metres make jagged lines)
    const heights = rough.map((v, k) => {
      const [i, j] = [k % (G + 1), Math.floor(k / (G + 1))];
      let [sum, count] = [0, 0];
      for (let b = Math.max(0, j - 1); b <= Math.min(G, j + 1); b++)
        for (let a = Math.max(0, i - 1); a <= Math.min(G, i + 1); a++, count++) sum += rough[b * (G + 1) + a];
      return sum / count;
    });
    const [low, high] = [Math.min(...heights), Math.max(...heights)];
    const step = Math.max(0.004, (high - low) / 16);
    const at = (v) => (v / G) * 2 - 1;
    const out = [];
    for (const { i, j, wet } of squares) {
      if (wet) continue;
      const k = j * (G + 1) + i;
      const corners = [
        [i, j, heights[k]],
        [i + 1, j, heights[k + 1]],
        [i + 1, j + 1, heights[k + G + 2]],
        [i, j + 1, heights[k + G + 1]],
      ];
      const all = corners.map((c) => c[2]);
      const last = Math.floor((Math.max(...all) - low) / step);
      for (let level = Math.ceil((Math.min(...all) - low) / step); level <= last; level++) {
        const z = low + level * step;
        const cuts = [];
        corners.forEach(([x0, y0, a], n) => {
          const [x1, y1, b] = corners[(n + 1) % 4];
          if (a < z === b < z) return;
          const q = (z - a) / (b - a);
          cuts.push(at(x0 + (x1 - x0) * q), at(y0 + (y1 - y0) * q));
        });
        for (let n = 0; n + 3 < cuts.length; n += 4) out.push([...cuts.slice(n, n + 4), z, level]);
      }
    }
    return out;
  },

  /* a circle on the ground `r` out → points of the picture */
  ring: (city, eye, r, count = 72, lift = 0) =>
    Array.from({ length: count + 1 }, (_, i) => {
      const a = (i / count) * 2 * Math.PI;
      const [x, y] = [Math.sin(a) * r, Math.cos(a) * r];
      return eye(x, y, (r <= 1 ? city.ground(x, y) : 0) + lift);
    }),
};
