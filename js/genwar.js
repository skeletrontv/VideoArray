/* genwar.js: WAR on an endless scroll: aircraft, boats and bases of one colour send missiles at those of the others.
 *
 * Defines: GenWar
 *
 * Each hit of gen.fire (beats, or a band's) sets off a salvo, some missiles from hashes of the hit's number: who fires, at
 * whom, how it curves, whether it misses. `salvo` works one out, once: from what was in the picture then. What a missile hits
 * is out for gen.wreck beats, neither firing nor fired at, so a missile counts (`flies`) only if neither end had been hit
 * by then. That asks for the salvos before it as they were first worked out, not whether those counted, so the answer needs
 * a few seconds of hits, not all of them, and is the same wherever the playhead starts.
 */
'use strict';

const GenWar = {
  LONGEST: 3.6, // seconds a missile flies at most
  AFTER: 0.9, //   seconds its end shows
  MOST: 160, //    hits looked back at

  /* the missiles the hit numbered `index` sets off at `T` → [{ a, b, from, to, bend, miss }] */
  salvo(f, index, T) {
    const { salvos } = f.plan;
    if (salvos.has(index)) return salvos.get(index);
    if (salvos.size > 2000) salvos.clear();
    const { gen, short, edge, map, seed } = f;
    const hash = (n, salt) => GenField.hash(seed * 4096 + n, index, salt);
    const wanted = 0.5 + 3.5 * gen.missiles;
    const count = Math.floor(wanted) + (hash(0, 300) < wanted % 1 ? 1 : 0);
    const out = [];
    const inner = ({ x, y }) =>
      Math.min(x - map.x, map.x + map.w - x, y - map.y, map.y + map.h - y) > edge + short * 0.02;
    const seen =
      gen.missiles > 0 ? GenField.seen(f, T).filter((one) => one.unit.side >= 0 && inner(one)) : [];
    for (let n = 0; n < count && seen.length > 1; n++) {
      const a = seen[Math.floor(hash(n, 301) * seen.length)];
      const far = (one) => Math.hypot(one.x - a.x, one.y - a.y) / short;
      const foes = seen
        .filter((one) => one.unit.side !== a.unit.side && far(one) > 0.16 && far(one) < 0.95)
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

  /* what flies now, and what is out: → { flying, down: id → seconds since it was hit } */
  at(f) {
    const { T, rate, gen } = f;
    const out = gen.wreck / rate;
    const back = 2 * (this.LONGEST + out) + 1;
    const hits = f.shots(this.MOST, back);
    const all = hits.flatMap(({ index, since }) => this.salvo(f, index, T - since));
    const hitAt = new Map(); // id → when
    for (const one of all) if (!one.miss) hitAt.set(one.b.id, [...(hitAt.get(one.b.id) || []), one.to]);
    const isOut = (id, when) =>
      out > 0 && (hitAt.get(id) || []).some((hit) => hit < when && when < hit + out);
    const flying = [];
    const down = new Map();
    for (const one of all) {
      if (T < one.from || T > one.to + Math.max(out, this.AFTER)) continue;
      if (isOut(one.a.id, one.from) || isOut(one.b.id, one.from)) continue;
      if (T < one.to + this.AFTER) flying.push(one);
      const since = T - one.to;
      if (!one.miss && since >= 0 && since < out) down.set(one.b.id, Math.min(since, down.get(one.b.id) ?? since)); // prettier-ignore
    }
    return { flying, down };
  },

  paint(f, flying) {
    const { pen, T } = f;
    const { ctx, t } = pen;
    for (const one of flying) {
      const [a, b] = [GenField.where(f, one.a, T), GenField.where(f, one.b, T)];
      if (!f.flat && !(a.ahead !== false && b.ahead !== false)) continue;
      const colour = GenField.colour(f, one.a.unit);
      const [mx, my] = [(a.x + b.x) / 2 - (b.y - a.y) * one.bend, (a.y + b.y) / 2 + (b.x - a.x) * one.bend];
      const at = (q) => {
        const [u, v, w] = [(1 - q) ** 2, 2 * q * (1 - q), q * q];
        return [u * a.x + v * mx + w * b.x, u * a.y + v * my + w * b.y];
      };
      const end = one.miss ? 0.82 : 1;
      const k = (T - one.from) / (one.to - one.from);
      const reached = Math.min(k, 1) * end;
      const after = clamp((T - one.to) / this.AFTER, 0, 1);
      const tail = after * end;
      if (k < 1) {
        // where it's going
        ctx.beginPath();
        for (let i = 0; i <= 16; i++) ctx.lineTo(...at(GenShow.mix(reached, 1, i / 16)));
        ctx.setLineDash([t * 0.07, t * 0.32]);
        pen.dim(0.55, () => pen.stroke(0.05, colour));
        ctx.setLineDash([]);
      }
      const PARTS = 16;
      for (let i = 0; i < PARTS && tail < reached; i++) {
        ctx.beginPath();
        ctx.moveTo(...at(GenShow.mix(tail, reached, i / PARTS)));
        ctx.lineTo(...at(GenShow.mix(tail, reached, (i + 1) / PARTS)));
        pen.dim(0.15 + (0.85 * i) / (PARTS - 1), () => pen.stroke(0.043 + (0.093 * i) / (PARTS - 1), colour));
      }
      const [x, y] = at(reached);
      if (k < 1) {
        const [u, v] = at(reached - 0.01);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.atan2(y - v, x - u));
        ctx.beginPath();
        for (const [p, q] of [[0.46, 0], [-0.25, 0.21], [-0.25, -0.21]]) ctx.lineTo(p * t, q * t); // prettier-ignore
        ctx.closePath();
        ctx.fillStyle = pen.ink;
        ctx.fill();
        ctx.restore();
      } else this.burst(f, one, x, y, after, one.miss ? pen.ink : colour);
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

  /* how strong each colour is now (0–1): what it has in the picture, less what is out, against the strongest */
  strengths(f) {
    const { sides } = f.gen;
    const count = sides.map(() => 0);
    for (const { unit, id } of f.shown) if (unit.side >= 0 && !f.down.has(id)) count[unit.side]++;
    const most = Math.max(4, ...count);
    return count.map((n) => n / most);
  },
};
