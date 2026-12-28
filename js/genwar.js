/* genwar.js: WAR on an endless scroll: aircraft, boats and bases of one colour send missiles at those of the others.
 *
 * Defines: GenWar
 *
 * Each hit of gen.fire (beats, or a band's) sets off a salvo, some missiles from hashes of the hit's number: who fires, at
 * whom, how it curves, whether it misses. `salvo` works one out, once: from what was in the picture then. What a missile hits
 * is out for gen.wreck beats, neither firing nor fired at, so a missile counts (`flies`) only if neither end had been hit
 * by then. That asks for the salvos before it as they were first worked out, not whether those counted, so the answer needs
 * a few seconds of hits, not all of them, and is the same wherever the playhead starts.
 *
 * A missile flies over the land, not the picture (`place`): its trail is where it has been, stays there while everything
 * moves on, and each part of it fades over gen.contrail seconds.
 */
'use strict';

const GenWar = {
  LONGEST: 3.6, // seconds a missile flies at most
  AFTER: 0.9, //   seconds its end shows
  STEP: 0.125, //  seconds between the points of a trail
  AGES: 24, //     steps a trail fades in
  MOST: 160, //    hits looked back at

  /* the missiles the hit numbered `index` sets off at `T` → [{ a, b, from, to, bend, miss }] */
  salvo(f, index, T) {
    const { salvos } = f.plan;
    if (salvos.has(index)) return salvos.get(index);
    if (salvos.size > 2000) salvos.clear();
    const { gen, short, map, seed } = f;
    const hash = (n, salt) => GenField.hash(seed * 4096 + n, index, salt);
    const wanted = 0.5 + 3.5 * gen.missiles;
    const count = Math.floor(wanted) + (hash(0, 300) < wanted % 1 ? 1 : 0);
    const out = [];
    const inner = ({ x, y }) =>
      Math.min(x - map.x, map.x + map.w - x, y - map.y, map.y + map.h - y) > short * 0.02;
    const craters = GenNukes.at(f, T);
    const safe = this.LONGEST + 0.3 + gen.wreck / f.rate; // (until a bomber hit now would be back)
    const seen =
      gen.missiles > 0
        ? GenField.seen(f, T).filter(
            (one) => one.unit.side >= 0 && inner(one) && !GenNukes.gone(f, one.unit, T, craters)
          )
        : [];
    for (let n = 0; n < count && seen.length > 1; n++) {
      const a = seen[Math.floor(hash(n, 301) * seen.length)];
      const far = (one) => Math.hypot(one.x - a.x, one.y - a.y) / short;
      const foes = seen
        .filter((one) => one.unit.side !== a.unit.side && far(one) > 0.16 && far(one) < 0.95)
        .filter((one) => !gen.wreck || !GenNukes.busy(f, one.unit, T, T + safe))
        .sort((p, q) => far(p) - far(q));
      if (!foes.length) continue;
      const b = foes[Math.floor(hash(n, 302) ** 2 * foes.length)]; // the nearer the likelier
      const from = T + n * 0.07;
      out.push({
        a,
        b,
        from,
        to: from + Math.min(this.LONGEST, 0.7 + far(b) / 0.39),
        bend: (hash(n, 303) < 0.5 ? -1 : 1) * (0.32 + 0.32 * hash(n, 304)),
        miss: hash(n, 305) < 0.22,
      });
    }
    salvos.set(index, out);
    return out;
  },

  /* what flies now or still has a trail, and what is out: → { flying, down: id → seconds since it was hit } */
  at(f) {
    const { T, rate, gen } = f;
    const out = gen.wreck / rate;
    const stays = Math.max(out, gen.contrail, this.AFTER); // after one ends
    const back = 2 * this.LONGEST + stays + out + 1;
    const hits = f.shots(this.MOST, back);
    const all = hits.flatMap(({ index, since }) => this.salvo(f, index, T - since));
    const hitAt = new Map(); // id → when
    for (const one of all) if (!one.miss) hitAt.set(one.b.id, [...(hitAt.get(one.b.id) || []), one.to]);
    const isOut = (id, when) =>
      out > 0 && (hitAt.get(id) || []).some((hit) => hit < when && when < hit + out);
    const flying = [];
    const down = new Map();
    for (const one of all) {
      if (T < one.from || T > one.to + stays) continue;
      if (isOut(one.a.id, one.from) || isOut(one.b.id, one.from)) continue;
      if (T < one.to + Math.max(gen.contrail, this.AFTER)) flying.push(one);
      const since = T - one.to;
      if (!one.miss && since >= 0 && since < out) down.set(one.b.id, Math.min(since, down.get(one.b.id) ?? since)); // prettier-ignore
    }
    return { flying, down };
  },

  /* Where one is on the land at a time of its flight → [x, y, height, how far along its curve]. It starts from the place it
     was fired at and steers for its target, wherever that is by then. A function of the time alone, so the places it has
     been stay where they were: that's its trail. */
  place(f, one, when) {
    const { land } = f;
    one.start ||= one.a.unit.at(one.from);
    const q = ((when - one.from) / (one.to - one.from)) * (one.miss ? 0.82 : 1);
    return [...this.curve(f, one, when, q), GenShow.mix(this.ground(land, one.start), this.ground(land, one.b.unit.at(when)), q), q]; // prettier-ignore
  },
  ground: (land, [x, y]) => Math.max(land.sea, GenMaps.height(land, x, y)),
  /* `q` (0–1) of the way from where it was fired to where its target is at `when` (both in the copy of the land its own side is in) */
  curve(f, one, when, q) {
    const { a, b, bend, start } = one;
    const [x, y] = b.unit.at(when);
    const [ex, ey] = [x + b.i - a.i, y + b.j - a.j];
    const [dx, dy] = [ex - start[0], ey - start[1]];
    const [mx, my] = [start[0] + dx / 2 + dy * bend, start[1] + dy / 2 - dx * bend];
    const [u, v, w] = [(1 - q) ** 2, 2 * q * (1 - q), q * q];
    return [u * start[0] + v * mx + w * ex, u * start[1] + v * my + w * ey];
  },

  paint(f, flying) {
    const { pen, T, gen } = f;
    const { ctx, t } = pen;
    const look = f.look(T);
    const put = (one, [x, y, h]) => GenField.put(f, look, x, y, one.a.i, one.a.j, h);
    const shows = (p) => f.flat || p.inside;
    /* the trails: pieces of the same colour and about the same age in one stroke */
    const pieces = new Map(); // colour → a list for each age
    for (const one of flying) {
      const colour = GenField.colour(f, one.a.unit);
      if (!pieces.has(colour))
        pieces.set(
          colour,
          Array.from({ length: this.AGES }, () => [])
        );
      const ages = pieces.get(colour);
      const been = (one.been ||= []); // (where it was every STEP s: never changes)
      const end = Math.min(T, one.to);
      const first = Math.max(0, Math.floor((T - gen.contrail - one.from) / this.STEP));
      let last = null;
      for (let n = first; ; n++) {
        const when = Math.min(end, one.from + n * this.STEP);
        const at = put(one, when < end ? (been[n] ||= this.place(f, one, when)) : this.place(f, one, end));
        const age = (T - when) / gen.contrail;
        if (last && age < 1 && shows(at) && shows(last)) ages[Math.floor(age * this.AGES)].push([last, at]);
        last = at;
        if (when >= end) break;
      }
    }
    for (const [colour, ages] of pieces)
      ages.forEach((list, i) => {
        if (!list.length) return;
        ctx.beginPath();
        for (const [p, q] of list) {
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
        }
        const fresh = 1 - i / this.AGES;
        pen.dim(fresh, () => pen.stroke(0.043 + 0.093 * fresh, colour));
      });
    for (const one of flying) {
      const colour = GenField.colour(f, one.a.unit);
      const now = this.place(f, one, Math.min(T, one.to));
      const { x, y, ...rest } = put(one, now);
      if (!shows(rest)) continue;
      if (T >= one.to) {
        const g = (T - one.to) / this.AFTER;
        if (g < 1) this.burst(f, one, x, y, g, one.miss ? pen.ink : colour);
        continue;
      }
      // where it's going: to its target as that is now
      const [, , h, q] = now;
      const high = this.ground(f.land, one.b.unit.at(T));
      ctx.beginPath();
      for (let i = 0; i <= 16; i++) {
        const k = GenShow.mix(q, 1, i / 16);
        const p = put(one, [...this.curve(f, one, T, k), GenShow.mix(h, high, i / 16)]);
        if (!shows(p)) break;
        ctx.lineTo(p.x, p.y);
      }
      ctx.setLineDash([t * 0.07, t * 0.32]);
      pen.dim(0.55, () => pen.stroke(0.05, colour));
      ctx.setLineDash([]);
      // the missile, pointing the way it flies over the land
      const next = put(one, this.place(f, one, T + 0.02));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(next.y - y, next.x - x));
      ctx.beginPath();
      for (const [p, r] of [[0.46, 0], [-0.25, 0.21], [-0.25, -0.21]]) ctx.lineTo(p * t, r * t); // prettier-ignore
      ctx.closePath();
      ctx.fillStyle = pen.ink;
      ctx.fill();
      ctx.restore();
    }
  },

  /* rings and sparks where one ends, `g` (0–1) of the way through */
  burst(f, one, x, y, g, colour) {
    const { pen, size } = f;
    const { ctx, t } = pen;
    for (const k of [1, 0.6]) {
      ctx.beginPath();
      ctx.arc(x, y, t * (0.28 + GenShow.out(g) * 1.6) * k, 0, 2 * Math.PI);
      pen.stroke(0.11 * (1 - g) + 0.02, colour);
    }
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = i * 0.628 + one.from;
      const [from, to] = [t * (0.5 + g * 1.07), t * (0.5 + g * 1.07 + 0.64 * (1 - g))];
      ctx.moveTo(x + Math.cos(a) * from, y + Math.sin(a) * from);
      ctx.lineTo(x + Math.cos(a) * to, y + Math.sin(a) * to);
    }
    pen.dim(1 - g, () => pen.stroke(0.071, colour));
    if (g < 0.88 && size === 'full')
      GenField.label(pen, one.miss ? 'MISS' : 'HIT', x + t * 0.8, y - t * 1.15, 0.7, colour);
  },
};
