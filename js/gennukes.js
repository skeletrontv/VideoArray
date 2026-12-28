/* gennukes.js: nukes in WAR on an endless scroll: bombers let one go as they pass over land, and where it lands there's a crater
 * instead of what was there.
 *
 * Defines: GenNukes
 *
 * Each bomber has turns of the same length (`turn`: by gen.nukes and how many bombers there are) and drops at most one in
 * each: `drop` looks at some moments of the turn and takes the one over an enemy base or a town if it passes any, best while
 * it's in the picture; none where all is water. That needs nothing but the land and the camera, so it's the same wherever
 * the playhead starts. A drop is a place on the land; everything drawn is a function of the seconds since it hit.
 * What stands in a crater is gone (`gone`) until the land is back, after gen.crater seconds.
 */
'use strict';

const GenNukes = {
  TRIES: 7, //     moments looked at in a turn
  FALL: 1.8, //    seconds one falls
  CLOUD: 7.5, //   seconds the cloud is there
  HEALS: 2.5, //   seconds the land takes to come back
  R: 0.037, //      a crater, in parts of the land's side

  on: (gen) => gen.war && gen.nukes > 0,
  bombers: (f) => (f.plan.bombers ||= f.world.units.filter((unit) => unit.type === 'bomber' && unit.side >= 0)), // prettier-ignore
  /* (many bombers take longer turns: the land isn't all craters) */
  turn: (f) => GenShow.mix(26, 6, f.gen.nukes) * Math.max(1, GenNukes.bombers(f).length / 5),

  /* what `unit` drops in its nth turn → { unit, x, y, from: [x, y], out: when it's let go, hit: when it's down, r } or null */
  drop(f, unit, n) {
    const { land, map, short, seed } = f;
    const kept = (f.plan.drops ||= new Map());
    const name = `${unit.id},${n}`;
    if (kept.has(name)) return kept.get(name);
    if (kept.size > 5000) kept.clear();
    const hash = (salt) => GenField.hash(seed * 64 + unit.n, n, salt);
    const long = this.turn(f);
    const r = this.R * (0.8 + 0.5 * hash(400));
    const dry = (x, y) => {
      if (land.real && Math.min(x, y, 1 - x, 1 - y) < r) return false;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        if (GenMaps.wet(land, x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9)) return false;
      }
      return !GenMaps.wet(land, x, y);
    };
    let best = null;
    for (let k = 0; k < this.TRIES; k++) {
      const out = (n + hash(401) * 0.1 + (0.9 * (k + hash(410 + k))) / this.TRIES) * long;
      const hit = out + this.FALL;
      const from = unit.at(out);
      const [x, y] = unit.at(out + this.FALL * 0.6); // (it keeps some of the bomber's way)
      if (!dry(x, y)) continue;
      const near = (other) => {
        const [u, v] = other.at(hit);
        return Math.hypot(GenField.gap(land, u, x), GenField.gap(land, v, y)) / r;
      };
      const stands = f.world.units.filter(({ kind }) => kind === 'base' || kind === 'town');
      if (stands.some((other) => other.side === unit.side && near(other) < 1.4)) continue; // its own
      const least = Math.min(9, ...stands.filter(({ side }) => side !== unit.side).map(near));
      const inner = this.copies(f, f.look(hit), x, y, -short * 0.12).some((p) => p.inside);
      const cost = (inner ? 0 : 4) + (least < 0.8 ? 0 : 1 + least / 9);
      if (!best || cost < best.cost) best = { unit, x, y, from, out, hit, r, cost, own: hash(402) };
    }
    kept.set(name, best);
    return best;
  },

  /* everything falling, burning or a crater at `T`, the oldest first */
  at(f, T = f.T) {
    if (!this.on(f.gen)) return [];
    const long = this.turn(f);
    const stay = Math.max(f.gen.crater, this.CLOUD);
    const out = [];
    for (const unit of this.bombers(f))
      for (let n = Math.floor((T - stay - this.FALL) / long); n <= Math.floor(T / long); n++) {
        const drop = this.drop(f, unit, n);
        if (drop && drop.out <= T && drop.hit + stay > T) out.push(drop);
      }
    return out.sort((a, b) => a.hit - b.hit);
  },

  /* does `unit` let one go between these times? (then no missile gets it first) */
  busy(f, unit, from, to) {
    if (!this.on(f.gen) || unit.type !== 'bomber') return false;
    const long = this.turn(f);
    for (let n = Math.floor(from / long); n <= Math.floor(to / long); n++) {
      const drop = this.drop(f, unit, n);
      if (drop && drop.out >= from && drop.out <= to) return true;
    }
    return false;
  },

  /* is what stood there in a crater at `T`? */
  gone(f, { kind, at }, T = f.T, drops = this.at(f, T)) {
    if (kind === 'air' || kind === 'boat' || !drops.length) return false;
    const [x, y] = at(T);
    return drops.some(
      (one) =>
        T >= one.hit &&
        T < one.hit + f.gen.crater - this.HEALS / 2 &&
        Math.hypot(GenField.gap(f.land, one.x, x), GenField.gap(f.land, one.y, y)) < one.r * 1.15
    );
  },

  /* the copies of a place in the picture, or up to `beyond` pixels outside it → [{ x, y, i, j, inside }] */
  copies(f, look, x, y, beyond) {
    const { map, land } = f;
    const laps = land.real || !f.flat ? [0] : [-1, 0, 1];
    const [li, lj] = land.real ? [0, 0] : [Math.round(look.raw.x - x), Math.round(look.raw.y - y)];
    const out = [];
    for (const di of laps)
      for (const dj of laps) {
        const at = GenField.put(f, look, x, y, li + di, lj + dj);
        if (f.flat ? at.x < map.x - beyond || at.x > map.x + map.w + beyond || at.y < map.y - beyond || at.y > map.y + map.h + beyond : !at.inside) continue; // prettier-ignore
        out.push({ ...at, i: li + di, j: lj + dj });
      }
    return out;
  },

  /* ── drawing ── */

  /* a ring round it on the ground, `k` of its size, uneven by `rough`, `deep` below the land (0–1)
     → [[x, y], …]; null: some of it is behind the camera, or with `whole` out of the picture */
  ring(f, one, copy, k, rough = 0, deep = 0, points = 44, whole = false) {
    const look = f.look(f.T);
    // (a rough one's places on the land never change)
    const kept = (one.rings ||= new Map());
    let places = rough && kept.get(k);
    if (!places) {
      const waves = rough ? [2, 3, 5, 8].map((m) => [m, rough / m ** 0.5, GenField.hash(Math.floor(one.own * 1e6), m, 420 + Math.floor(k * 4)) * 6.28]) : []; // prettier-ignore
      places = Array.from({ length: points }, (_, i) => {
        const a = (i / points) * 2 * Math.PI;
        const r = waves.reduce(
          (size, [m, high, from]) => size * (1 + high * Math.cos(m * a + from)),
          one.r * k
        );
        const [x, y] = [one.x + r * Math.cos(a), one.y + r * Math.sin(a)];
        return [x, y, f.flat ? 0 : GenWar.ground(f.land, [x, y])];
      });
      if (rough) kept.set(k, places);
    }
    const out = [];
    for (const [x, y, high] of places) {
      const p = GenField.put(f, look, x, y, copy.i, copy.j, high - deep * 0.12);
      if (p.ahead === false || (whole && !p.inside)) return null;
      out.push([p.x, p.y]);
    }
    return out;
  },
  path(ctx, points) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  },
  /* its size on the picture */
  wide: (ring) => (Math.max(...ring.map(([x]) => x)) - Math.min(...ring.map(([x]) => x))) / 2,

  /* the craters, on the land: its lines end at the rim, and the hole has lines of its own */
  craters(f, drops) {
    const { pen, T, gen } = f;
    const { ctx } = pen;
    ctx.lineJoin = 'round';
    for (const one of drops) {
      const age = T - one.hit;
      if (age < 0 || age > gen.crater) continue;
      const there = Math.min(1, age / 0.25, (gen.crater - age) / this.HEALS);
      const hot = Math.max(0, 1 - age / 9) ** 1.5;
      const colour = GenField.colour(f, one.unit);
      const hash = (n, salt) => GenField.hash(Math.floor(one.own * 1e6), n, salt);
      for (const copy of this.copies(f, f.look(T), one.x, one.y, f.pen.t * 8)) {
        const skirt = this.ring(f, one, copy, 1.16, 0.05);
        // (over the edge of a block of slices)
        if (gen.map === 'slices' && !this.ring(f, one, copy, 1.16, 0, 0, 8, true)) continue;
        const rim = this.ring(f, one, copy, 1, 0.045);
        if (!skirt || !rim) continue;
        const inner = [[0.8, 0.5], [0.6, 0.8], [0.38, 1], [0.13, 0.85]].map(([k, deep]) => this.ring(f, one, copy, k, 0.05, deep)); // prettier-ignore
        const draw = (line, k) => {
          this.path(ctx, rim);
          pen.stroke(0.17 * k, line);
          for (const ring of inner) {
            if (!ring) continue;
            this.path(ctx, ring);
            pen.stroke(0.07 * k, line);
          }
          ctx.beginPath();
          const [cx, cy] = [copy.x, copy.y];
          rim.forEach(([x, y], i) => {
            // down into the hole, as on a map
            const k1 = i % 2 ? 0.13 : 0.2;
            ctx.moveTo(x, y);
            ctx.lineTo(x + (cx - x) * k1, y + (cy - y) * k1);
            // thrown out
            if (hash(i, 430) < 0.35) return;
            const [from, to] = [0.24 + 0.15 * hash(i, 431), 0.45 + 0.75 * hash(i, 432) ** 2];
            ctx.moveTo(x + (x - cx) * from, y + (y - cy) * from);
            ctx.lineTo(x + (x - cx) * to, y + (y - cy) * to);
          });
          pen.stroke(0.055 * k, line);
        };
        pen.dim(there, () => {
          this.path(ctx, skirt);
          ctx.fillStyle = pen.paper;
          ctx.fill();
          pen.dim(0.62, () => draw(pen.ink, 1));
          if (hot > 0.02) pen.dim(hot, () => draw(colour, 1.5));
        });
      }
    }
  },

  /* what falls and burns, over everything on the land */
  paint(f, drops) {
    const { T } = f;
    for (const one of drops) {
      const age = T - one.hit;
      if (age > this.CLOUD) continue;
      for (const copy of this.copies(f, f.look(T), one.x, one.y, f.short * 0.4)) {
        const ring = this.ring(f, one, copy, 1);
        if (!ring) continue;
        if (age < 0) this.falling(f, one, copy, ring);
        else this.blast(f, one, copy, this.wide(ring), age);
      }
    }
  },

  /* the bomb, getting smaller as it goes down, and where it will hit */
  falling(f, one, copy, ring) {
    const { pen, T, size } = f;
    const { ctx, t } = pen;
    const colour = GenField.colour(f, one.unit);
    const k = (T - one.out) / this.FALL;
    const [x0, y0] = one.from;
    const a = GenField.put(f, f.look(T), x0, y0, copy.i, copy.j);
    const [x, y] = [GenShow.mix(a.x, copy.x, k), GenShow.mix(a.y, copy.y, k)];
    const turn = f.flat ? Math.atan2(copy.y - a.y, copy.x - a.x) : Math.PI / 2;
    this.path(ctx, ring);
    ctx.setLineDash([t * 0.4, t * 0.3]);
    pen.dim(0.35 + 0.6 * k, () => pen.stroke(0.1, colour));
    ctx.setLineDash([]);
    const r = this.wide(ring);
    ctx.beginPath();
    for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.moveTo(copy.x + u * r * 1.35, copy.y + v * r * 1.35);
      ctx.lineTo(copy.x + u * r * GenShow.mix(1.1, 0.35, k), copy.y + v * r * GenShow.mix(1.1, 0.35, k));
    } // prettier-ignore
    pen.stroke(0.08, colour);
    const s = t * GenShow.mix(1.15, 0.5, k);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.75, s * 0.3, 0, 0, 2 * Math.PI);
    ctx.rect(-s * 1.05, -s * 0.34, s * 0.32, s * 0.68);
    ctx.fillStyle = pen.ink;
    ctx.fill();
    ctx.restore();
    if (size === 'full') GenField.label(pen, `IMPACT ${(one.hit - T).toFixed(1)}`, copy.x + r * 1.1, copy.y - r * 1.1 - t * 0.7, 0.7, colour); // prettier-ignore
  },

  /* a flash the size of the crater, two waves over the land, and a cloud standing on it: `u` pixels is the crater's radius */
  blast(f, one, copy, u, age) {
    const { pen, size } = f;
    const { ctx, t } = pen;
    const colour = GenField.colour(f, one.unit);
    for (const [late, far, wide] of [[0, 5, 0.26], [0.35, 3.6, 0.12]]) {
      const g = (age - late) / 2.6;
      if (g <= 0 || g >= 1) continue;
      const ring = this.ring(f, one, copy, 1 + far * GenShow.out(g), 0, 0, 64);
      if (!ring) continue;
      this.path(ctx, ring);
      pen.dim((1 - g) ** 1.3, () => pen.stroke(wide, late ? pen.ink : colour));
    } // prettier-ignore
    this.cloud(f, one, copy, u, age, colour);
    if (age < 0.7) {
      ctx.beginPath();
      ctx.arc(
        copy.x,
        copy.y,
        Math.min(u, f.short * 0.09) * (0.5 + 0.9 * GenShow.out(Math.min(1, age / 0.3))),
        0,
        2 * Math.PI
      );
      ctx.fillStyle = pen.ink;
      pen.dim(Math.min(1, (0.7 - age) / 0.45), () => ctx.fill());
    }
    if (size === 'full' && age > 0.5 && age < 4.5)
      GenField.label(pen, `${10 + Math.floor(one.own * 9) * 5} MT`, copy.x + u * 1.35, copy.y + t * 0.3, 0.8, colour); // prettier-ignore
  },

  /* the mushroom cloud: rings of a body turned round its middle, seen from a little above, rolling outwards at the top */
  cloud(f, one, { x, y }, u, age, colour) {
    const { pen } = f;
    const { ctx } = pen;
    const up = GenShow.out(clamp(age / 2.8, 0, 1));
    const thin = clamp((this.CLOUD - age) / 2.6, 0, 1);
    const TILT = 0.3;
    const cap = u * (0.5 + 0.85 * up + 0.05 * age);
    const top = u * (0.3 + 2.5 * up + 0.06 * age); // the cap's middle
    const lumps = (a, n) => 1 + 0.05 * Math.sin(a * 7 + n * 2.1 + age) + 0.035 * Math.sin(a * 11 - n * 1.3 - age * 0.7); // prettier-ignore
    /* a ring of the body: from angle a to b (0 to π is the front) */
    const trace = (r, h, n, a, b) => {
      for (let i = 0; i <= 28; i++) {
        const at = a + ((b - a) * i) / 28;
        const wide = r * lumps(at, n);
        ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(at) * wide, y - h + Math.sin(at) * wide * TILT);
      }
    };
    const solid = (draw) => {
      ctx.beginPath();
      draw();
      ctx.fillStyle = pen.paper;
      ctx.fill();
    };
    const stalk = (k) => u * (0.24 + 0.3 * (1 - k) ** 4 + 0.16 * k ** 5) * (0.6 + 0.4 * up);
    pen.dim(thin, () => {
      // the dust round its foot
      const foot = u * (0.6 + 0.75 * up);
      solid(() => trace(foot, 0, 3, 0, 2 * Math.PI));
      ctx.beginPath();
      trace(foot, 0, 3, 0, 2 * Math.PI);
      trace(foot * 0.8, u * 0.1, 5, 0, 2 * Math.PI);
      pen.dim(0.7, () => pen.stroke(0.07, colour));
      // the stalk
      const steps = 14;
      solid(() => {
        for (let i = 0; i <= steps; i++) ctx.lineTo(x - stalk(i / steps), y - (top * i) / steps);
        for (let i = steps; i >= 0; i--) ctx.lineTo(x + stalk(i / steps), y - (top * i) / steps);
      });
      ctx.beginPath();
      for (const side of [-1, 1])
        for (let i = 0; i <= steps; i++)
          ctx[i ? 'lineTo' : 'moveTo'](x + side * stalk(i / steps), y - (top * i) / steps);
      for (let i = 0; i < 9; i++) {
        const k = (i + mod(age * 0.9, 1)) / 9;
        trace(stalk(k), top * k, i, 0, Math.PI);
      }
      pen.stroke(0.075, colour);
      // a collar under the cap, then the cap
      const body = (at) => [cap * Math.sin(at), top + cap * 0.62 * Math.cos(at)];
      ctx.beginPath();
      trace(cap * 0.62, top - cap * 0.62, 8, 0, 2 * Math.PI);
      pen.dim(0.8, () => pen.stroke(0.07, colour));
      const edge = () => {
        for (let i = 0; i <= 60; i++) {
          const a = (i / 60) * 2 * Math.PI;
          const wide = cap * lumps(a, 1);
          ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * wide, y - top + Math.sin(a) * wide * 0.66);
        }
        ctx.closePath();
      };
      solid(edge);
      ctx.save();
      ctx.beginPath();
      edge();
      ctx.clip();
      ctx.beginPath();
      const rings = 8;
      for (let i = 0; i < rings; i++) {
        const at = ((i + mod(age * 0.7, 1)) / rings) * 2.3;
        const [r, h] = body(at);
        trace(r, h, i, at < 0.75 ? 0 : -0.1, at < 0.75 ? 2 * Math.PI : Math.PI + 0.1);
      }
      pen.stroke(0.075, colour);
      ctx.restore();
      ctx.beginPath();
      edge();
      pen.stroke(0.15, colour);
    });
  },
};
