/* genseek.js: the Maps style's zoom-in map (gen.play 'seek'): a wide stretch of land seen from high up; small callouts come
 * up on it, a target finder goes from one to the next, locks on to one, and the view zooms in on it, where the ground
 * itself is called out; then back out, on the way to the next.
 *
 * Defines: SEEK_DEFAULTS, GenSeek
 *
 * A cycle is eight steps of `gen.pace` beats (`when` says when each part of it is), at an even tempo (Generators.evenFlow):
 * nothing here goes by the beats themselves, so nothing pulses, with a track or without. Invented land is made twice as
 * wide for it (GenMaps.vast), or the widest view would be no wider than the other maps'.
 * The zooms are quick, and as quick however long the cycle is; how they go there and what that does to the picture is GenLens.
 * The target comes to the middle of the picture before the view goes in, and stays there till it is out again
 * (`moment`). With `gen.scout` a cycle begins with a round over the land (`round`) and all the rest comes `SCOUT` steps later;
 * with `gen.rounds` the view turns, seen from straight above all the while. A cycle ends looking at where the next begins.
 * The order the targets come in (`tour`)
 * is settled once for a land, so any moment can be drawn first and a render matches the preview.
 */
'use strict';

const SEEK_DEFAULTS = {
  closer: 0.5, // 0–1: how close it gets (GenSeek.times)
  scout: 0, //    0–1: how far the wide view goes round over the land before a target is looked for (0: it doesn't)
  rounds: 0, //   0–1: how much of a whole turn the view makes round the target while it is there
};
Object.assign(GEN_LOOK_BASE, SEEK_DEFAULTS);

const GenSeek = {
  /* when, in steps of the cycle: the callouts come, the lock, in */
  STEPS: { call: 0.35, lock: 2, zoom: 2.6 },
  SCOUT: 1.8, // steps the round over the land takes, before all of those
  steps(gen) {
    const { call, lock, zoom } = this.STEPS;
    const begin = gen.scout > 0 ? this.SCOUT : 0;
    return { begin, call: call + begin, lock: lock + begin, zoom: zoom + begin };
  },
  /* All of it, in steps: `lean` the target comes to the middle before the view goes in, `there` the zoom is over, `clear` the
     picture sharp, `read` its callouts come, `leave` it goes out, `home` it's far off again; and how long the stages of the
     two shots (in and out) take, in beats (GenLens.times). */
  when(gen, [first, second]) {
    const { pace } = gen;
    const steps = this.steps(gen);
    const { zoom } = steps;
    const into = GenLens.times(gen, first, 0.75 * pace);
    const back = GenLens.times(gen, second, 0.75 * pace);
    // (the way out settles sooner)
    back.sharpen *= 0.75;
    back.soft *= 0.5;
    const there = zoom + into.move / pace;
    const clear = there + into.sharpen / pace;
    const leave = 7.95 - (back.move + back.sharpen + back.soft) / pace;
    return {
      ...steps,
      lean: zoom - Math.min(0.6, 1.2 / pace),
      there,
      clear,
      read: clear + (into.soft * 0.6) / pace,
      leave,
      home: leave + back.move / pace,
      into,
      back,
    };
  },
  SETTLE: 1.1, //  steps the wide view takes from the last target to where it has the next in it too
  DRIFT: 0.012, // how far the wide view drifts in a step, in views
  CREEP: 0.14, //  how much closer it still gets while it is there
  AWAY: 0.27, //   how far from the middle of the wide view a target may be, in views

  on: (gen) => gen.play === 'seek',
  /* the closest view: 3–12 × as close as the widest, or on a typed place 7–1.8 km across, so it gets to its streets */
  nearest(gen, land, wide, aspect) {
    const closer = clamp(gen.closer ?? SEEK_DEFAULTS.closer, 0, 1);
    if (!land.city) return wide / (3 * 4 ** closer);
    return Math.min(wide / 2, (7 * (1.8 / 7) ** closer) / land.km / Math.max(...aspect));
  },
  /* how much of the finer streets round a target a view shows, 0–1: they come in as they fill it */
  fine({ span, land }, w, h) {
    const wide = (span * w) / Math.min(w, h);
    return GenShow.smooth((3.2 - (wide * land.km) / CityMap.BOX) / 1.6);
  },

  /* a land's targets in the order they come: each a fair way from the last, all of them before any comes again */
  tour(land, seed) {
    land.seeks ||= new Map();
    let list = land.seeks.get(seed);
    if (list) return list;
    const hash = (n, salt) => GenShow.hash(seed, n, salt);
    // (on a real land those with room round them to be in the middle of a close view, if there are a few)
    const roomy = land.peaks.filter(({ x, y }) => Math.min(x, 1 - x) > 0.18 && Math.min(y, 1 - y) > 0.12);
    const left = [
      ...(land.picks
        ? land.picks
        : !land.real
          ? land.peaks
          : roomy.length > 5
            ? roomy
            : GenShow.within(land)
      ).slice(0, 60),
    ];
    list = left.length
      ? left.splice(Math.floor(hash(0, 241) * left.length), 1)
      : [{ x: 0.5, y: 0.5, name: '' }];
    while (left.length) {
      const last = list[list.length - 1];
      const cost = (peak, i) =>
        Math.abs(GenMaps.apart(peak, last, land) - 0.22) + 0.12 * hash(list.length * 64 + i, 242);
      let best = 0;
      left.forEach((peak, i) => {
        if (cost(peak, i) < cost(left[best], best)) best = i;
      });
      list.push(left.splice(best, 1)[0]);
    }
    if (land.seeks.size > 40) land.seeks.clear();
    land.seeks.set(seed, list);
    return list;
  },
  target(land, seed, n) {
    if (land.listed) return PlaceLists.turn(land, GenLoop.wrap(n));
    const list = this.tour(land, seed);
    return list[mod(GenLoop.wrap(n), list.length)];
  },

  /* the middle of cycle n's wide view, from its target: it has the last target in it too, or as near as may be */
  middle(land, seed, n, wide, aspect) {
    const [here, last] = [this.target(land, seed, n), this.target(land, seed, n - 1)];
    return ['x', 'y'].map((axis, i) => {
      const most = this.AWAY * wide * aspect[i];
      return clamp(GenMaps.wrap(last[axis] - here[axis], land) / 2, -most, most);
    });
  },

  /* The round over the land `k` (0–1) of the way through it, from the middle of the last view `from` and back to it → [x, y]
     from there: a loop, narrower where a real land would end */
  round(land, amount, k, way, from, wide, aspect) {
    const r = amount * wide;
    const angle = 2 * Math.PI * GenShow.smooth(k) * (Math.cos(way * 7) < 0 ? -1 : 1);
    return ['x', 'y'].map((axis, i) => {
      const [middle, at] = i
        ? [Math.sin(way), Math.sin(way + angle)]
        : [Math.cos(way), Math.cos(way + angle)];
      let fits = 1;
      if (land.real) {
        const half = Math.min(0.5, (wide * aspect[i]) / 2);
        const [less, more] = [Math.max(0, from[axis] - half), Math.max(0, 1 - half - from[axis])];
        fits = Math.min(1, more / Math.max(1e-6, r * (1 - middle)), less / Math.max(1e-6, r * (1 + middle)));
      }
      return (at - middle) * r * fits;
    });
  },

  /* GenShow.moment's answer, and `at` (steps into the cycle) and `near` (0: wide, 1: there) */
  moment(land, seed, flow, pace, wide, close, square, aspect = [1, 1], gen = {}) {
    const whole = Math.max(0, flow) / pace;
    const n = Math.floor(whole / 8);
    const at = whole - n * 8;
    const shots = [0, 1].map((k) => GenLens.pick(gen, seed, n * 2 + k));
    const when = this.when({ ...gen, pace }, shots);
    const { begin, lock, lean, zoom, there, leave, home, into, back } = when;
    const spot = this.target(land, seed, n);
    const last = this.target(land, seed, n - 1);
    const out = at > leave; // on the way out
    const shot = shots[out ? 1 : 0];
    const k = out ? (at - leave) / (home - leave) : (at - zoom) / (there - zoom);
    // (a cut with a scan is there as soon as the scan starts to uncover it)
    const shown = shot.move === 'cut' && GenScan.reveals(shot) && k > 0;
    const [done, across] = shown ? [1, 1] : GenLens.way(shot.move, k);
    let near = out ? 1 - done : done;
    if (near < 0) near *= 0.35; // (past the wide view only a little)
    const nearest = this.nearest(gen, land, wide, aspect);
    const closest = nearest * (1 - this.CREEP * GenShow.smooth((at - zoom) / (leave - zoom)));
    const axes = ['x', 'y'];
    // the widest view with a place in the very middle: a real land ends, so near its edge that is less than all of it
    const around = (one) => {
      if (!land.real) return wide;
      const most = Math.min(...axes.map((axis, i) => (2 * Math.min(one[axis], 1 - one[axis])) / aspect[i]));
      return clamp(most, nearest * 1.3, wide);
    };
    const between = (a, b, part) => a * (b / a) ** part;
    // Far off: from the last target to where both are in sight, drifting; then the next one into the middle before the
    // view goes in, and there it stays, all the way in and out again. (A whip pan does it as the zoom's first part.)
    const settled = GenShow.smooth((at - begin) / this.SETTLE);
    const whip = !out && shot.move === 'whip';
    const middled = out ? 1 : whip ? across : GenShow.smooth((at - lean) / (zoom - lean));
    const way = GenShow.hash(seed, n, 243) * 2 * Math.PI;
    const drift = Math.max(0, at - begin) * this.DRIFT * wide * settled;
    const middle = this.middle(land, seed, n, wide, aspect);
    const round =
      at < begin ? this.round(land, gen.scout, at / begin, way, last, around(last), aspect) : [0, 0];
    const off = axes.map(
      (axis, i) =>
        round[i] +
        GenShow.mix(GenMaps.wrap(last[axis] - spot[axis], land), middle[i], settled) +
        (i ? Math.sin(way) : Math.cos(way)) * drift
    );
    const far = between(around(last), wide, settled);
    // the view with the target `gone` (0–1) of the way to the middle, `nearer` (0–1) of the way in
    const look = (gone, nearer, [kx, ky] = [0, 0]) => {
      const span = between(between(far, around(spot), gone), closest, nearer);
      const cam = {
        x: spot.x + off[0] * (1 - gone) + kx * span,
        y: spot.y + off[1] * (1 - gone) + ky * span,
        span,
      };
      if (land.real)
        axes.forEach((axis, i) => {
          const r = Math.min(0.5, (span * aspect[i]) / 2);
          cam[axis] = clamp(cam[axis], r, 1 - r);
        });
      return cam;
    };
    // the turn: while it's there, and what is left to a whole one on the way out
    const turned = clamp(gen.rounds || 0, 0, 1) * 2 * Math.PI;
    const over = Math.round(turned / (2 * Math.PI)) * 2 * Math.PI;
    let spin = turned * GenShow.smooth((at - there) / (leave - there));
    if (out) spin = GenShow.mix(over, turned, clamp(near, 0, 1));
    const side = Math.sin(way * 5) < 0 ? -1 : 1; // (which way round)
    spin *= side;
    if (Math.abs(Math.abs(spin) - 2 * Math.PI) < 1e-9) spin = 0;
    const moved = (at - (out ? leave : zoom)) * pace;
    const { x, y, span } = look(middled, near, GenLens.shaken(shot, moved, out ? back : into, way + 1));
    const lens = GenLens.at(moved, out ? back : into, shot);
    // where the target is in the picture (0–1 each way), and the view as the transition found it
    lens.centre = [x, y].map((v, i) => 0.5 + GenMaps.wrap(spot[axes[i]] - v, land) / span / aspect[i]);
    lens.old = { ...(out ? look(1, 1) : look(whip ? 0 : 1, 0)), spin: 0 };
    if (out) lens.old.spin = turned * side;
    const step = at < lock ? 'SCAN' : at < zoom ? 'LOCK' : at < there ? 'ZOOM' : at < leave ? 'HOLD' : 'BACK';
    return {
      n,
      index: 0,
      step,
      p: at / 8,
      b: at * pace,
      pace,
      spot: { x: spot.x, y: spot.y, name: spot.name || '', column: 0, row: 0, turn: 0 },
      side: square * span,
      sector: { x: 0, y: 0 },
      wide,
      cam: { x, y, span, spin, pick: spot },
      block: 0,
      magnified: wide / span,
      since: 99,
      at,
      near,
      closest,
      lens,
      when,
    };
  },

  /* ── what is called out ── */

  /* Cycle n's callouts in the wide view, in the order the finder goes to them, the target last → [place, …]: named places
     the view has in it as the lock comes, clear of each other (kept with the land). */
  called(land, seed, n, count, { wide, aspect }) {
    const key = [GenLoop.cycles, seed, n, count, wide.toFixed(4), aspect.map((a) => a.toFixed(3))].join();
    land.called ||= new Map();
    let list = land.called.get(key);
    if (list) return list;
    const spot = this.target(land, seed, n);
    const [mx, my] = this.middle(land, seed, n, wide, aspect);
    list = [spot];
    const from = (a, b) => [GenMaps.wrap(a.x - b.x, land) / wide, GenMaps.wrap(a.y - b.y, land) / wide];
    const hash = (peak) => GenShow.hash(seed + n * 31, Math.round(peak.x * 4096), 244);
    const all = land.peaks.filter((peak) => peak !== spot).sort((a, b) => hash(a) - hash(b));
    const middle = { x: spot.x + mx, y: spot.y + my };
    for (const peak of all) {
      if (list.length >= count) break;
      const [x, y] = from(peak, middle);
      if (Math.abs(x) > aspect[0] / 2 - 0.16 || Math.abs(y) > aspect[1] / 2 - 0.13) continue;
      if (list.some((one) => { const [dx, dy] = from(peak, one); return Math.abs(dx) < 0.34 && Math.abs(dy) < 0.15; })) continue; // prettier-ignore
      list.push(peak);
    }
    list.push(list.shift());
    if (land.called.size > 60) land.called.clear();
    land.called.set(key, list);
    return list;
  },

  /* What the ground round a target is, seen from there → [{ x, y, word, value }]: its lowest and steepest places, other
     tops, then heights in between, clear of each other and of the target's own callout (kept with the land). */
  ground(land, seed, n, count, { closest, aspect, turns }) {
    // (a view that turns keeps only what stays in it all the way round)
    if (turns) aspect = aspect.map(() => 1);
    const key = [GenLoop.cycles, seed, n, count, closest.toFixed(5), aspect.map((a) => a.toFixed(3))].join();
    land.ground ||= new Map();
    let list = land.ground.get(key);
    if (list) return list;
    const spot = this.target(land, seed, n);
    const metres = (h) => Math.max(0, GenMaps.metres(land, h));
    if (land.city) {
      list = this.town(land, spot, count, closest, aspect, (i) => GenShow.hash(seed + n * 31, i, 246));
      land.ground.set(key, list);
      return list;
    }
    const points = [];
    const [across, down] = [26, 16];
    const e = closest / 40;
    for (let j = 0; j < down; j++)
      for (let i = 0; i < across; i++) {
        const dx = ((i + 0.5) / across - 0.5) * 0.84 * aspect[0];
        const dy = ((j + 0.5) / down - 0.5) * 0.8 * aspect[1];
        const [x, y] = [spot.x + dx * closest, spot.y + dy * closest];
        if (land.real && Math.min(x, y, 1 - x, 1 - y) < 0) continue;
        const h = GenMaps.height(land, x, y);
        const rise = (ex, ey) =>
          metres(GenMaps.height(land, x + ex, y + ey)) - metres(GenMaps.height(land, x - ex, y - ey));
        const grade = Math.hypot(rise(e, 0), rise(0, e)) / (2 * e * GenMaps.km(land) * 10);
        let top = true;
        for (let k = 0; k < 8 && top; k++) {
          const [cx, cy] = [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)];
          top = GenMaps.height(land, x + cx * closest * 0.07, y + cy * closest * 0.07) < h;
        }
        points.push({ x, y, dx, dy, h, top, grade, wet: GenMaps.wet(land, x, y, h) });
      }
    list = [];
    const add = (point, word, value) => {
      if (!point || list.length >= count) return;
      // (the target's own is to the right of it)
      if (Math.abs(point.dy) < 0.15 && point.dx > -0.2 && point.dx < 0.5) return;
      if (list.some((o) => Math.abs(o.dx - point.dx) < 0.36 && Math.abs(o.dy - point.dy) < 0.14)) return;
      list.push({ ...point, word, value });
    };
    const dry = points.filter(({ wet }) => !wet);
    const height = ({ h }) => `${metres(h)} M`;
    const by = (score) => [...dry].sort((a, b) => score(b) - score(a));
    const wet = points.filter((point) => point.wet);
    add(wet[Math.floor(wet.length / 2)], 'WATER', '');
    const steep = by((o) => o.grade)[0];
    if (steep) add(steep, 'STEEP', `${Math.round(steep.grade)}%`);
    const low = by((o) => -o.h)[0];
    if (low) add(low, 'LOW', height(low));
    for (const top of by((o) => o.h)
      .filter((o) => o.top)
      .slice(0, 4)) {
      // (a top with a name is where its mark is)
      const named = GenCalls.named(land, top, closest * 0.09);
      if (named === spot) continue;
      const [dx, dy] = named
        ? ['x', 'y'].map((axis) => GenMaps.wrap(named[axis] - spot[axis], land) / closest)
        : [top.dx, top.dy];
      if (named) add({ ...named, dx, dy, marked: true }, named.name, height(named));
      else add(top, 'TOP', height(top));
    }
    for (let k = 0; k < 60 && dry.length; k++) {
      const point = dry[Math.floor(GenShow.hash(seed + n * 31, k, 245) * dry.length)];
      add(point, '', height(point));
    }
    if (land.ground.size > 60) land.ground.clear();
    land.ground.set(key, list);
    return list;
  },

  /* …and round a target in a town: other places on the map, then its streets by name */
  town(land, spot, count, closest, aspect, hash) {
    const list = [];
    const add = (one, word, marked) => {
      const [dx, dy] = ['x', 'y'].map((axis) => (one[axis] - spot[axis]) / closest);
      if (list.length >= count || !word) return;
      if (Math.abs(dx) > aspect[0] * 0.42 || Math.abs(dy) > aspect[1] * 0.4) return;
      if (Math.abs(dy) < 0.15 && dx > -0.2 && dx < 0.6) return;
      if (list.some((o) => Math.abs(o.dx - dx) < 0.5 && Math.abs(o.dy - dy) < 0.1)) return;
      list.push({ x: one.x, y: one.y, dx, dy, word, value: '', marked });
    };
    for (const peak of land.peaks) if (peak !== spot) add(peak, peak.name.slice(0, 26), true);
    const [wide, high] = [closest * aspect[0] * 0.8, closest * aspect[1] * 0.76];
    for (const sign of CityMap.signs(land, spot, wide, high, hash)) add(sign, sign.name.slice(0, 30));
    return list;
  },

  /* ── drawing ── */

  paint(pen, view, map, s, size, between) {
    const { ctx, t } = pen;
    const { gen, land, seed, n, at, pace, lens } = s;
    const { call, lock, zoom, read, leave } = s.when;
    if (land.city && at > read && Cameras.live) CityMap.soon(land, this.target(land, seed, n + 1));
    const full = size === 'full';
    const beats = (from) => (at - from) * pace; // since a part of the cycle began
    // the land steps back a little, so what's on it stands out
    ctx.fillStyle = pen.paper;
    pen.dim(0.42 * (1 - Math.max(lens.grain, lens.soft) * 0.8), () =>
      ctx.fillRect(map.x, map.y, map.w, map.h)
    );
    const place = (one) => GenMaps.place({ ...view, map: 'contour' }, map, one);
    const words = gen.callShow.split('+');
    const count = !gen.marks ? 1 : { full: gen.callCount, some: Math.min(4, gen.callCount), little: 2 }[size];
    const list = this.called(land, seed, n, count, s.views);
    const r = t * { full: 0.36, some: 0.32, little: 0.45 }[size];
    // every place with a name: a small mark
    // (in a small cell only the highest while it's far off, and those called out)
    const most = full ? 99 : size === 'some' ? 24 : 0;
    const seen = [];
    pen.dim(GenLens.marks(lens), () =>
      land.peaks.forEach((peak, i) => {
        if (i >= most && s.near < 0.6 && !list.includes(peak)) return;
        const { x, y, inside } = place(peak);
        if (!inside) return;
        seen.push({ x, y });
        GenMaps.mark(pen, { x, y }, peak, peak === list[list.length - 1] ? r * 1.35 : r);
      })
    );
    if (lens.soft > 0) GenLens.discs(pen, map, gen, lens, seen);
    between();

    const each = (lock - call) / list.length;
    const comes = (i) => call + each * i;
    const target = list[list.length - 1];
    if (beats(zoom) < 0.3 && gen.marks && size !== 'little')
      list.forEach((peak, i) => {
        const age = beats(comes(i));
        if (age < 0) return;
        const gone = peak === target ? -1 : beats(lock + 0.12 * (i + 1)); // the others leave one by one
        if (gone >= 0.7) return;
        const alpha =
          Math.min(1, age / 0.5) *
          (gone > 0 ? 1 - gone / 0.7 : 1) *
          (1 - clamp(beats(zoom) / 0.3, 0, 1)) *
          GenLens.marks(lens);
        const own = peak === target && at >= lock;
        pen.dim(alpha, () =>
          this.callout(pen, map, place(peak), this.lines(land, peak, words, own, full), own, age)
        );
      });
    this.finder(pen, map, s, list, comes, place, size);

    // there: the target's own callout, and the ground's
    if (gen.marks && size !== 'little' && at >= read && beats(leave) < 0.3) {
      const away = clamp(beats(leave) / 0.3, 0, 1);
      pen.dim(1 - away, () =>
        this.callout(pen, map, place(target), this.lines(land, target, words, true, full), true, beats(read))
      );
    }
    if (gen.marks && size !== 'little') {
      const closest = this.nearest(gen, land, s.wide, s.views.aspect) * (1 - this.CREEP);
      const spots = this.ground(land, seed, n, count - 1, {
        closest,
        aspect: s.views.aspect,
        turns: gen.rounds > 0,
      });
      const wait = Math.min(0.22, 1 / Math.max(1, spots.length));
      spots.forEach((one, i) => {
        const age = beats(read + 0.1 + wait * i);
        const gone = beats(leave - 0.1);
        if (age < 0 || gone >= 0.4) return;
        const { x, y, inside } = place(one);
        if (!inside) return;
        pen.dim(Math.min(1, age / 0.5) * (gone > 0 ? 1 - gone / 0.4 : 1), () => {
          if (!one.marked) pen.crosses([[x, y]], t * 0.24);
          const text = [one.word, one.value].filter(Boolean).join(' ');
          this.small(pen, map, text, x, y, age, one.dx < 0.3);
        });
      });
    }
    if (full && gen.lettering === 'full') this.readout(pen, map, s, view);
  },

  /* a word or two beside a point */
  small(pen, map, text, x, y, age, right) {
    const { t } = pen;
    const k = 0.78;
    const shown = GenCalls.settling(text, clamp(age / 0.9, 0, 1), text.length, 0, pen.state.uTime, false);
    const w = pen.width(text, k);
    pen.knock(shown, right ? x + t * 0.5 : x - t * 0.5 - w, y - t * 0.34, k);
  },

  /* what a place's callout says → [text, …], the name first */
  lines(land, peak, words, own, full) {
    const site = GenCalls.site(land, peak, { number: land.peaks.indexOf(peak) });
    const km = (v) => (mod(v, 1) * GenMaps.km(land)).toFixed(2).padStart(5, '0');
    const where = land.real ? site.place : [`E ${km(peak.x)}`, `N ${km(peak.y)}`];
    const out = [];
    if (words.includes('name')) out.push(site.name.slice(0, land.city ? 32 : GenCalls.LONGEST).trim());
    if (words.includes('height')) out.push(site.height);
    if (words.includes('place') && own && full) out.push(where.join('  '));
    return out;
  },

  /* a short line out of a point, up or down to one side, and what it says there; the target's name on a block */
  callout(pen, map, { x, y, inside }, lines, own, age) {
    if (!inside || !lines.length) return;
    const { t } = pen;
    const k = own ? 1 : 0.84;
    const each = t * k * 0.98;
    const wide = Math.max(...lines.map((line) => pen.width(line, k))) + t * 0.5;
    const right = own || x + t * 1.6 + wide < map.x + map.w - t;
    const reach = t * (own ? 2.1 : 1.15);
    const up = y - reach - each > map.y + t;
    const [bx, by] = [x + (right ? reach : -reach), y + (up ? -reach : reach) * 0.8];
    const out = GenShow.out(age / 0.5);
    const { ctx } = pen;
    ctx.beginPath();
    ctx.moveTo(x + (bx - x) * 0.3, y + (by - y) * 0.3);
    ctx.lineTo(x + (bx - x) * (0.3 + 0.7 * out), y + (by - y) * (0.3 + 0.7 * out));
    pen.outlined(0.065);
    const left = right ? bx : bx - wide;
    const top = by - each * 0.5;
    lines.forEach((line, i) => {
      const shown = GenCalls.settling(
        line,
        clamp((age - 0.2) / 0.9, 0, 1),
        i + line.length,
        0,
        pen.state.uTime,
        i === 0
      );
      const w = pen.width(line, k) + t * 0.4;
      if (own && i === 0) {
        pen.bars([[left, top, w, each]], pen.accent);
        pen.text(shown, left + t * 0.2, top, k, pen.paper);
      } else {
        pen.back(left, top + i * each, w, each);
        pen.text(shown, left + t * 0.2, top + i * each, k, i ? pen.ink : pen.accent);
      }
    });
  },

  /* The finder: brackets that go from one callout to the next with lines to the edges, lock on the target and open to the
     part of the land the zoom ends on, which then grows with the map until it is the picture; and back again. */
  finder(pen, map, s, list, comes, place, size) {
    const { ctx, t } = pen;
    const { at } = s;
    const { lock, zoom, there, leave, home } = s.when;
    if (at < comes(0) - 0.25) return;
    const target = place(list[list.length - 1]);
    const inner = s.closest / s.cam.span; // of the picture: what will fill it
    if (at < zoom) {
      let i = list.findLastIndex((_, k) => at >= comes(k) - 0.25);
      i = Math.max(0, i);
      const go = GenShow.smooth((at - comes(i) + 0.25) / 0.25);
      const [a, b] = [place(list[Math.max(0, i - 1)]), place(list[i])];
      const [x, y] = [GenShow.mix(a.x, b.x, go), GenShow.mix(a.y, b.y, go)];
      const seen = i ? 1 : go;
      const open = GenShow.smooth((at - lock) / (zoom - lock));
      const [w, h] = [map.w, map.h].map((long) => GenShow.mix(t * 1.9, long * inner, open));
      pen.dim(seen * 0.55, () => {
        ctx.beginPath();
        for (const [x0, y0, x1, y1] of [
          [map.x, y, x - w / 2, y],
          [x + w / 2, y, map.x + map.w, y],
          [x, map.y, x, y - h / 2],
          [x, y + h / 2, x, map.y + map.h],
        ]) {
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
        }
        pen.stroke(0.045, pen.accent);
      });
      pen.dim(seen, () => this.brackets(pen, x, y, w, h, size));
      return;
    }
    if (at >= there && at < leave) return;
    const [w, h] = [map.w * inner, map.h * inner];
    const gone = at >= leave ? clamp((at - home) * s.pace * 2, 0, 1) : 0;
    const edge = clamp((1 - inner) / 0.12, 0, 1); // (gone as it meets the edges)
    const shown = GenLens.marks({ ...s.lens, grain: 0, soft: 0 }); // (not over a shut aperture)
    pen.dim(edge * (1 - gone) * shown, () => this.brackets(pen, target.x, target.y, w, h, size));
  },
  brackets(pen, x, y, w, h, size) {
    const r = Math.max(pen.t * 0.42, Math.min(w, h) * 0.12);
    pen.cornerPath(x - w / 2, y - h / 2, w, h, Math.min(r, pen.t * 1.6));
    pen.stroke(0.27, pen.paper);
    pen.stroke(size === 'little' ? 0.14 : 0.11, pen.accent);
  },

  /* along the foot: where the view is, how close, and a scale */
  readout(pen, map, s, view) {
    const { t } = pen;
    const { land, raw } = s;
    const k = 0.72;
    const y = map.y + map.h - t * 1.7;
    const km = (v) => (mod(v, 1) * GenMaps.km(land)).toFixed(2).padStart(5, '0');
    const place = land.real ? Places.coordinates(land, raw.x, raw.y) : [`E ${km(raw.x)}`, `N ${km(raw.y)}`];
    pen.knock([s.title, ...place, `X${s.magnified.toFixed(1)}`].join('   '), map.x + t, y, k);
    // (a round number of kilometres, about a sixth of the picture)
    const across = view.span * GenMaps.km(land) * (map.w / Math.min(map.w, map.h));
    const long = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].findLast((one) => one < across / 5) || 0.1;
    const w = (long / across) * map.w;
    const right = map.x + map.w - t;
    const text = long < 1 ? `${long * 1000} M` : `${long} KM`;
    pen.knock(text, right - w - t * 0.4 - pen.width(text, k), y, k);
    if (s.gen.camView === 'on')
      pen.knock(GenLens.settings(s, s.when).join('   '), map.x + t, map.y + t * 0.8, k);
    const { ctx } = pen;
    ctx.beginPath();
    ctx.moveTo(right - w, y + t * 0.12);
    ctx.lineTo(right - w, y + t * 0.55);
    ctx.lineTo(right, y + t * 0.55);
    ctx.lineTo(right, y + t * 0.12);
    pen.outlined(0.075);
  },
};
