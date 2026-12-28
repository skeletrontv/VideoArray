/* gentargets.js: windows at the four corners of an endless scroll that pick out what's on the land: brackets close on it, a
 * line runs from it to the corner, and the window tears or fades in there with a model of it and its numbers.
 *
 * Defines: GenTargets
 *
 * When they come: `timing` plays up to four rows of windows one after the other from the start of the clock, all from
 * hashes. How often (gen.windows) is how much of the time each row has one up: low, one row and now and then a second;
 * high, all four. How long each stays is between gen.stayFrom and gen.stayTo.
 * What they show: `aim` picks, once per window, something that stays in the picture and clear of the corners, and that no
 * window up at the same time shows. Those that share a moment pick in the order of `turn`, not of time: that way it takes
 * a few windows before and after to know one, never all since the start, and it's the same wherever the playhead starts.
 */
'use strict';

const GenTargets = {
  LINE: 0.45, //   seconds until the line is there…
  SETTLE: 0.65, // …and until the window has settled
  LEAVE: 0.4,
  TURNS: 6, //     bits: windows pick in an order that comes round every 64

  /* how many are up on average, and so how much of the time each of the rows has one */
  rows(windows) {
    const up = windows > 0 ? 0.35 + 3.45 * windows : 0;
    return [0, 1, 2, 3].map((k) => clamp(up - k, 0, 0.94)).filter((share) => share > 0.02);
  },

  timings: new Map(),
  /* the windows until then, at least → [{ n, row, corner, from, to }], by when they come */
  timing(f, until = f.T + 1) {
    const { windows, stayFrom, stayTo } = f.gen;
    const name = [f.seed, windows, stayFrom, stayTo].join();
    let plan = this.timings.get(name);
    if (!plan) {
      if (this.timings.size > 64) this.timings.clear();
      const rows = this.rows(windows).map((share, k) => ({ share, next: GenField.hash(f.seed, k, 200) * 2 }));
      plan = { rows, list: [] };
      this.timings.set(name, plan);
    }
    const { rows, list } = plan;
    while (rows.length) {
      const row = rows.reduce((a, b) => (b.next < a.next ? b : a));
      if (row.next > until) break;
      const n = list.length;
      const hash = (salt) => GenField.hash(f.seed, n, salt);
      const from = row.next;
      const long = stayFrom + (stayTo - stayFrom) * hash(201);
      // a corner that's free, not the one this row had last
      const taken = list.slice(-12).filter((one) => one.to + this.LEAVE > from);
      let free = [0, 1, 2, 3].filter((corner) => taken.every((one) => one.corner !== corner));
      if (free.length > 1) free = free.filter((corner) => corner !== row.corner);
      row.corner = free[Math.floor(hash(202) * free.length)];
      list.push({ n, row: rows.indexOf(row), corner: row.corner, from, to: from + long });
      const mean = (stayFrom + stayTo) / 2;
      row.next = from + long + this.LEAVE + 0.15 + ((mean * (1 - row.share)) / row.share) * (0.4 + 1.2 * hash(203)); // prettier-ignore
    }
    return list;
  },

  /* the four corners' boxes: top left, top right, bottom right, bottom left */
  boxes(f) {
    if (f.boxes) return f.boxes;
    const { map, size } = f;
    const { t } = f.pen;
    const [w, h] = [Math.min(t * 14.3, map.w * 0.3), Math.min(t * 9, map.h * 0.31)];
    const in_ = t * (size === 'full' ? 1.4 : 0.4);
    const [left, right] = [map.x + in_, map.x + map.w - in_ - w];
    const [high, low] = [map.y + in_, map.y + map.h - in_ - h];
    f.boxes = [[left, high], [right, high], [right, low], [left, low]].map(([x, y]) => ({ x, y, w, h })); // prettier-ignore
    return f.boxes;
  },

  /* n's place in the order: its lowest bits back to front, so neighbours are far apart */
  turn(n) {
    let out = 0;
    for (let k = 0; k < this.TURNS; k++) out = out * 2 + ((n >> k) & 1);
    return out;
  },

  /* What window `one` shows → { target, to: until when } or null: nothing there to show. */
  aim(f, one) {
    const { aims } = f.plan;
    if (aims.has(one.n)) return aims.get(one.n);
    if (aims.size > 5000) aims.clear();
    const { map, gen, short } = f;
    const { t } = f.pen;
    const boxes = this.boxes(f);
    // what those up at the same time, whose turn is before this one's, have picked
    const list = this.timing(f, one.to + 1);
    const reach = 2 ** this.TURNS;
    const before = [];
    for (let i = Math.max(0, one.n - reach + 1); i < Math.min(list.length, one.n + reach); i++) {
      const other = list[i];
      if (other.to + 1 <= one.from || other.from >= one.to + 1) continue;
      if (this.turn(i) >= this.turn(one.n)) continue;
      const got = this.aim(f, other);
      if (got) before.push(got.target);
    }
    const pad = t * 1.1;
    const clear = ({ x, y, inside }) =>
      inside &&
      Math.min(x - map.x, map.x + map.w - x, y - map.y, map.y + map.h - y) > t * 1.6 &&
      boxes.every((b) => x < b.x - pad || x > b.x + b.w + pad || y < b.y - pad || y > b.y + b.h + pad);
    const kinds = { all: ['site', 'town', 'base', 'boat', 'air'], sites: ['site', 'town'], units: ['base', 'boat', 'air'] }[gen.targets]; // prettier-ignore
    const box = boxes[one.corner];
    const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
    const steps = 10;
    let best = null;
    const craters = GenNukes.at(f, one.from + 0.2);
    for (const target of GenField.seen(f, one.from + 0.2)) {
      const { unit, id } = target;
      if (!kinds.includes(unit.kind) || before.some((other) => other.id === id)) continue;
      if (GenNukes.gone(f, unit, one.from + 0.2, craters)) continue;
      let stays = 0;
      let middle = target;
      for (let k = 0; k <= steps; k++) {
        const at = GenField.where(f, target, one.from + ((one.to - one.from) * k) / steps);
        if (!clear(at)) break;
        if (k <= steps / 2) middle = at;
        stays = k / steps;
      }
      const to = one.from + (one.to - one.from) * stays;
      if (to - one.from < Math.min(2, gen.stayFrom)) continue;
      // near its corner, on its own side; which kind, by chance
      const across = middle.x < map.x + map.w / 2 !== cx < map.x + map.w / 2;
      const kind = kinds.indexOf(unit.kind);
      const cost =
        Math.hypot(middle.x - cx, middle.y - cy) / short +
        (across ? 0.6 : 0) +
        (1 - stays) * 0.7 +
        GenField.hash(f.seed, one.n, 210 + kind) * 0.8 +
        GenField.hash(one.n, unit.n, 220 + kind) * 0.2 +
        (gen.war && unit.side < 0 && gen.targets === 'all' ? 0.6 : 0) +
        before.filter((other) => other.unit.type === unit.type).length * 0.4 +
        before.filter((other) => other.unit.side >= 0 && other.unit.side === unit.side).length * 0.3;
      if (!best || cost < best.cost) best = { cost, target: { unit, i: target.i, j: target.j, id }, to };
    }
    aims.set(one.n, best);
    return best;
  },

  /* those up now → [{ n, corner, box, target, from, to }] */
  up(f) {
    if (!f.gen.windows) return [];
    const list = this.timing(f);
    const out = [];
    for (let i = list.length - 1; i >= 0 && i > list.length - 2 ** this.TURNS; i--) {
      const one = list[i];
      if (one.from > f.T || one.to + this.LEAVE < f.T) continue;
      const got = this.aim(f, one);
      if (!got || got.to + this.LEAVE < f.T) continue;
      out.push({ ...one, to: got.to, target: got.target, box: this.boxes(f)[one.corner] });
    }
    return out.reverse();
  },

  /* ── drawing ── */

  paint(f, windows) {
    for (const one of windows) this.mark(f, one);
    for (const one of windows) this.window(f, one);
  },

  /* the brackets and the line */
  mark(f, one) {
    const { pen, T, map, size } = f;
    const { ctx, t } = pen;
    const { box } = one;
    const { unit } = one.target;
    const colour = GenField.colour(f, unit);
    const [age, gone] = [T - one.from, T - one.to];
    const smooth = (k) => GenShow.ease(clamp(k, 0, 1));
    const at = GenField.where(f, one.target, T);
    if (!f.flat && !at.inside) return;
    const r = t * GenShow.mix(3.2, unit.kind === 'town' ? 1.7 : 1.2, smooth(age / 0.35)) * (size === 'full' ? 1 : 0.85); // prettier-ignore
    pen.dim(gone > 0 ? 1 - gone / this.LEAVE : 1, () => {
      pen.cornerPath(at.x - r, at.y - r, r * 2, r * 2, r * 0.45);
      pen.stroke(0.29, pen.paper);
      pen.stroke(0.12, colour);
      const out = smooth((age - 0.2) / (this.LINE - 0.1));
      if (out <= 0) return;
      const left = box.x < map.x + map.w / 2;
      const top = box.y < map.y + map.h / 2;
      const [near, far] = left ? [box.x + box.w, box.x] : [box.x, box.x + box.w];
      const beside = left ? at.x - r > near + t : at.x + r < near - t;
      let line;
      if (beside) {
        // level out of the window's side, then down or up to it
        const y = top ? box.y + box.h - t * 0.9 : box.y + t * 0.9;
        const side = at.x + (left ? -r : r);
        const run = Math.min(Math.abs(y - at.y), Math.abs(near - side) * 0.7);
        const bend = near + (left ? 1 : -1) * Math.max(t * 0.8, (Math.abs(near - side) - run) * 0.75);
        line = [[side, at.y], [bend, y], [near, y]]; // prettier-ignore
      } else {
        const x = clamp(at.x, Math.min(near, far) + t * 0.5, Math.max(near, far) - t * 0.5);
        const under = at.y > box.y + box.h / 2;
        line = [[at.x, at.y + (under ? -r : r)], [x, under ? box.y + box.h : box.y]]; // prettier-ignore
      }
      const long = line.slice(1).map(([x, y], i) => Math.hypot(x - line[i][0], y - line[i][1]));
      let rest = long.reduce((sum, v) => sum + v, 0) * out;
      ctx.beginPath();
      ctx.moveTo(...line[0]);
      long.forEach((v, i) => {
        if (rest <= 0) return;
        const k = Math.min(1, rest / (v || 1));
        ctx.lineTo(GenShow.mix(line[i][0], line[i + 1][0], k), GenShow.mix(line[i][1], line[i + 1][1], k));
        rest -= v;
      });
      pen.stroke(0.29, pen.paper);
      pen.stroke(0.085, colour);
      const [x, y] = line[line.length - 1];
      if (out === 1) pen.bars([[x - t * 0.18, y - t * 0.18, t * 0.36, t * 0.36]], colour);
    });
  },

  /* the window: put down in torn strips, or faded, until it has settled, and taken away the same */
  window(f, one) {
    const { pen, T, gen } = f;
    const { box } = one;
    const { unit } = one.target;
    const [age, gone] = [T - one.from - this.LINE, T - one.to];
    if (age <= 0) return;
    const come = age / this.SETTLE;
    const rough = Math.max(0, 1 - come, gone > 0 ? gone / this.LEAVE : 0);
    if (rough >= 1) return;
    const colour = GenField.colour(f, unit);
    const mess = gen.arrive === 'fade' ? 0 : clamp(0.55 * (1 - come / 1.4), 0, 1);
    if (!rough) return this.face(f, pen, one, box, colour, mess);
    if (gen.arrive === 'fade') return pen.dim(1 - rough, () => this.face(f, pen, one, box, colour, mess));
    // drawn aside, then laid down strip by strip
    const { ctx, t } = pen;
    const scale = Math.hypot(ctx.getTransform().a, ctx.getTransform().b);
    const [w, h] = [box.w + 4, box.h + 4];
    const [pw, ph] = [Math.ceil(w * scale), Math.ceil(h * scale)];
    const aside = GenShow.canvas('torn', pw, ph);
    aside.setTransform(1, 0, 0, 1, 0, 0);
    aside.clearRect(0, 0, pw, ph);
    aside.setTransform(scale, 0, 0, scale, (2 - box.x) * scale, (2 - box.y) * scale);
    aside.globalAlpha = 1;
    const own = new ShowPen(aside, pen.ink, pen.paper, t, f.state);
    this.face(f, own, one, box, colour, mess);
    const tick = Math.floor(T * 18);
    const each = Math.max(1, t * 0.32);
    const fades = gen.arrive === 'both';
    for (let y = 0, n = 0; y < h; n++) {
      const hash = (salt) => GenField.hash(one.n * 64 + n, tick, salt);
      const tall = Math.min(h - y, each * (1 + Math.floor(hash(231) * 4)));
      if (hash(232) > rough * 0.85) {
        const aslant = hash(233) < rough * 0.8 ? (hash(234) - 0.5) * box.w * 0.42 * rough : 0;
        const [x0, y0] = [box.x - 2 + aslant, box.y - 2 + y];
        pen.dim(fades ? clamp(1.15 - rough * 0.8, 0, 1) : 1, () =>
          ctx.drawImage(aside.canvas, 0, y * scale, pw, tall * scale, x0, y0, w, tall)
        );
        if (hash(235) < rough * 0.14)
          pen.dim(0.75, () =>
            pen.bars([[box.x + hash(236) * w * 0.7, y0, w * 0.35 * hash(237), tall * 0.6]], colour)
          );
      }
      y += tall;
    }
  },

  /* three facts about it → [[what, value], …] */
  facts(f, target) {
    const { land } = f;
    const { unit } = target;
    const [x, y] = unit.at(f.T);
    const metres = `${Math.max(0, GenMaps.metres(land, GenMaps.height(land, x, y)))} M`;
    if (unit.kind === 'air' || unit.kind === 'boat') {
      const [a, b] = [unit.at(f.T), unit.at(f.T + 0.05)];
      const way = Math.round(mod((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI, 360)) % 360;
      const heading = ['HDG', String(way).padStart(3, '0')];
      if (unit.kind === 'air') return [['ALT', `${unit.high} FT`], ['SPD', `${unit.fast} KT`], heading]; // prettier-ignore
      const tons = { destroyer: 9200, patrol: 290, carrier: 98000 }[unit.type];
      return [tons ? ['TONS', String(tons)] : ['DEPTH', '120 M'], ['SPD', `${unit.fast} KN`], heading];
    }
    if (unit.kind === 'town') return [['POP', `${4 + unit.n * 3},${200 + unit.n * 37}`], ['ALT', metres], ['ROADS', String(2 + (unit.n % 3))]]; // prettier-ignore
    if (unit.kind === 'site') return [['ALT', metres], ['RISE', `${Math.round(parseInt(metres, 10) * 0.62)} M`], ['GRADE', `${20 + unit.n * 2}%`]]; // prettier-ignore
    const own = { radar: ['RANGE', '240 KM'], silo: ['READY', `${2 + (unit.n % 5)}/6`], airbase: ['RUNWAY', '09/27'], depot: ['FUEL', `${40 + ((unit.n * 13) % 60)}%`] }[unit.type]; // prettier-ignore
    return [own, ['ALT', metres], ['STATUS', 'ON']];
  },

  /* what a place on the land is called here */
  position(f, x, y) {
    const { land } = f;
    if (land.real) return Places.coordinates(land, x, y);
    const km = (v) => (mod(v, 1) * GenMaps.KM).toFixed(2).padStart(5, '0');
    return [`E ${km(x)}`, `N ${km(y)}`];
  },

  face(f, pen, one, box, colour, mess) {
    const { ctx, t } = pen;
    const { x, y, w, h } = box;
    const { target } = one;
    const { unit } = target;
    const lost = f.down.get(target.id) !== undefined;
    const wide = w > t * 11; // (room for its numbers)
    const was = pen.mess;
    pen.mess = lost ? 0.5 : mess;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    pen.back(x, y, w, h);
    const [cx, cy] = [x + w * (wide ? 0.36 : 0.5), y + h * (wide ? 0.5 : 0.56)];
    const size = Math.min(w * (wide ? 0.27 : 0.36), h * 0.5);
    if (!lost || GenField.lit(f.T, 7)) {
      if (unit.kind === 'site')
        GenCraft.ridges(pen, f.land, unit.at(f.T), cx, cy, size, f.T * 0.25 + unit.n, colour); // prettier-ignore
      else GenCraft.model(pen, unit, cx, cy, size, f.T, colour);
    }
    const k = wide ? 1.05 : 0.95;
    const named = pen.width(unit.name, k) + t * 0.72;
    pen.bars([[x, y, named, t * k * 1.06]], colour);
    pen.text(unit.name, x + t * 0.36, y + t * k * 0.05, k, pen.paper);
    if (wide) {
      const place = !!unit.peak && !['peak', undefined].includes(unit.peak.kind);
      const kind = lost ? 'SIGNAL LOST' : place ? 'PLACE' : GEN_CRAFT[unit.type];
      if (named + pen.width(kind, 0.85) + t < w) pen.text(kind, x + named + t * 0.43, y + t * 0.11, 0.85, colour); // prettier-ignore
      this.facts(f, target).forEach(([what, value], i) => {
        const top = y + t * (2 + i * 1.71);
        pen.dim(0.75, () => pen.text(what, x + w * 0.7, top, 0.68, colour));
        pen.text(value, x + w * 0.7, top + t * 0.64, 0.95, colour);
      });
      pen.text(this.position(f, ...unit.at(f.T)).join('  '), x + t * 0.43, y + h - t * 0.96, 0.75, colour);
    }
    ctx.restore();
    pen.mess = was;
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    pen.dim(0.85, () => pen.stroke(0.057, colour));
  },
};
