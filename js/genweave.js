/* genweave.js: the Feather iris grown over a whole wall (the Angels style; `gen.weave`): eyes of different sizes on some of
 * the monitors, never all of them, and feathers that weave from one to the next across the bezels.
 *   plait   rings of broad feathers round each eye, thick plaits of thinner ones between them
 *   plumage feathers over everything, small eyes among the big ones
 *   body    one huge eye, its limbs with eyes in them reaching down every arm
 *   threads ropes of thin strands, over and under, with black around them
 *
 * Defines: GEN_WEAVES, GEN_WEAVE_DEFAULTS, GenWeave (and adds its looks to GEN_LOOKS, its shaders to GenShapes)
 *
 * It grows over the screens of the wall its picture is for: Compositor.drawMatrix and the Live view say which those are
 * (`over`). A cell by itself is a small wall of its own. Everything here is in units: a screen is 9 high.
 *
 * How it's drawn: unlike the other live sources these are pieces, up to MOST of them, each a strip of STEPS parts (a
 * feather, a bit of a shaft, its shadow, an eye). `plan` works out once, from the recipe and the wall, which there are and
 * keeps them in a texture. Each frame only sends where the ropes run (`ways`: a row of POINTS each) and how the rings
 * stand; the vertex shader puts the pieces along them. They're drawn one over the other from the back, so every frame says
 * in which order (`order`), which changes only while the ropes twist. The picture that makes (light and tone) is then
 * inked by the shape `woven` like any other angel, so every ink, finish and palette works.
 *
 * All of it is a function of the recipe, the wall, the time and the latest hits' ages, like the other angels.
 */
'use strict';

const GEN_WEAVES = {
  one: 'One eye',
  plait: 'Plait',
  plumage: 'Plumage',
  body: 'One body',
  threads: 'Threads',
};
const GEN_WEAVE_DEFAULTS = { weave: 'one' };
Object.assign(GEN_LOOK_BASE, GEN_WEAVE_DEFAULTS);

Object.assign(
  GEN_LOOKS,
  Object.fromEntries(
    [
      ['plait', 'Feather iris, plaited', '#ff3420', '#ff5a40', '#040000'],
      ['plumage', 'Feather iris, plumage', '#ff3420', '#ff5a40', '#040000'],
      ['body', 'Feather iris, one body', '#ff3420', '#ff5a40', '#040000'],
      ['threads', 'Feather iris, threads', '#d8d8d2', '#f4f4ee', '#030303'],
    ].map(([weave, label, colour, colour2, back]) => [
      `iris${weave}`,
      [
        label,
        { style: 'angels', angel: 'iris', weave, ink: 'smooth', palette: 'two', colour, colour2, back },
      ],
    ])
  )
);

const GenWeave = {
  STEPS: 8, //    parts of a strip
  POINTS: 128, // along a rope
  MOST: 60000, // pieces
  MOST_EYES: 16, // (the shader's list)
  RINGS: 6, //    round one eye, at most
  WIDE: 768, //   the pieces' texture: 256 a row

  on: (gen) => gen.style === 'angels' && gen.angel === 'iris' && !!gen.weave && gen.weave !== 'one',
  normalise(out, pick) {
    out.weave = pick(out.weave, GEN_WEAVES, 'one');
  },

  /* What each is made of (lengths in units):
     rings, ringEyes  round every eye, and how thickly small eyes sit in them;  fat, long: those feathers
     strands, w, spread, pitch  a rope's: how many, how broad each, how far they swing out, how long one twist is
     fold, long2, wide2, dense, shaft  the feathers on a strand: how far they stand out, their length and width, how many; the shaft's width
     eyes  small ones in a rope, every 10 units;  coat  loose plumage under it all: how far apart;  bare: how much of the wall has no eye */
  KINDS: {
    plait: {
      rings: 4, ringEyes: 0, fat: 1, long: 1, strands: 5, w: 0.72, spread: 2.6, pitch: 15, fold: 0.8, long2: 2.2, wide2: 0.75,
      dense: 0.6, shaft: 0.34, curl: 2.4, stray: 3, shadow: 3, coat: 1.5, coatGain: 0.13, eyes: 0.5, gain: 0.85, dive: 7, bare: 0.3, extra: 2,
    }, // prettier-ignore
    plumage: {
      rings: 4, ringEyes: 1, fat: 1, long: 1, strands: 2, w: 1.2, spread: 0.9, pitch: 12, fold: 0.45, long2: 1.4, wide2: 1.4,
      dense: 0.65, shaft: 0.12, curl: 2.6, stray: 6, shadow: 2.3, coat: 1.25, coatGain: 0.55, eyes: 0.8, gain: 0.8, dive: 7, bare: 0, extra: 1,
    }, // prettier-ignore
    body: {
      rings: 4, ringEyes: 0, fat: 1, long: 1, strands: 1, w: 1.5, spread: 0, pitch: 7, fold: 0.36, long2: 1.4, wide2: 1.5,
      dense: 0.62, shaft: 0.14, curl: 1.5, stray: 7, shadow: 2.3, coat: 1.7, coatGain: 0.22, eyes: 1.5, eyeSize: 1.5, gain: 0.85, dive: 9, bare: 1, extra: 0,
    }, // prettier-ignore
    threads: {
      rings: 2, ringEyes: 0, fat: 0.55, long: 1.15, strands: 7, w: 0.42, spread: 4.2, pitch: 17, fold: 1, long2: 2.2, wide2: 0.5,
      dense: 0.55, shaft: 0.5, curl: 3, stray: 4, shadow: 3.2, coat: 0, eyes: 0, gain: 1, dive: 7, bare: 0.2, extra: 2,
    }, // prettier-ignore
  },

  /* ── the wall ── */

  wall: null, // while a picture for a wall is drawn (over): { aspect, screens: [x, y, w, h] each, in shares of the picture, key }
  /* draw a picture for these screens: `box` what the whole picture covers of the wall, `aspect` its width ÷ height */
  over(screens, box, aspect, draw) {
    const list = screens.map((s) => [(s.x - box.x) / box.w, (s.y - box.y) / box.h, s.w / box.w, s.h / box.h]);
    this.with({ aspect, screens: list, key: JSON.stringify([aspect, list]) }, draw);
  },
  with(wall, draw) {
    const before = this.wall;
    this.wall = wall;
    try {
      return draw();
    } finally {
      this.wall = before;
    }
  },

  /* the wall in units, for a picture `aspect` wide → { W, H, screens: [{ x, y, w, h, cx, cy, next: neighbours }], alone } */
  ground(gen, aspect) {
    const { wall } = this;
    let [W, H, screens] = [0, 0, null];
    if (wall) {
      const tall = wall.screens.reduce((sum, s) => sum + s[3], 0) / wall.screens.length;
      H = 9 / tall;
      W = H * wall.aspect;
      screens = wall.screens.map(([x, y, w, h]) => ({ x: x * W, y: y * H, w: w * W, h: h * H }));
    } else if (gen.weave === 'body') {
      H = 15;
      W = H * aspect;
      screens = [{ x: 0, y: 0, w: W, h: H }];
    } else {
      // by itself: as if it were two rows of screens
      H = 18;
      W = H * aspect;
      const cols = clamp(Math.round(W / 16), 1, 6);
      screens = Array.from({ length: cols * 2 }, (_, i) => ({
        x: ((i % cols) * W) / cols,
        y: i < cols ? 0 : 9,
        w: W / cols,
        h: 9,
      }));
    }
    for (const s of screens) Object.assign(s, { cx: s.x + s.w / 2, cy: s.y + s.h / 2, next: [] });
    const apart = (a, b) =>
      Math.hypot(
        Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w),
        Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h)
      );
    const beside = (a, b) =>
      Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.3 * Math.min(a.w, b.w) ||
      Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.3 * Math.min(a.h, b.h);
    const join = (a, b) => (a.next.push(b), b.next.push(a));
    screens.forEach((a, i) => {
      for (const b of screens.slice(i + 1)) if (apart(a, b) < 3 && beside(a, b)) join(a, b);
    });
    // what stands apart is joined to the nearest
    for (;;) {
      const reached = new Set([screens[0]]);
      for (const s of reached) for (const t of s.next) reached.add(t);
      const rest = screens.filter((s) => !reached.has(s));
      if (!rest.length) break;
      let best = null;
      for (const a of reached)
        for (const b of rest) if (!best || apart(a, b) < best.d) best = { a, b, d: apart(a, b) };
      join(best.a, best.b);
    }
    return { W, H, screens, alone: !wall };
  },

  /* the screens on the way from one to another, both left out */
  between(a, b) {
    const from = new Map([[a, null]]);
    for (const [s] of from) {
      if (s === b) break;
      for (const t of s.next) if (!from.has(t)) from.set(t, s);
    }
    const way = [];
    for (let s = from.get(b); s && s !== a; s = from.get(s)) way.unshift(s);
    return way;
  },

  /* ── what there is: worked out once ── */

  hash(a, b = 0) {
    const x = Math.sin(a * 12.9898 + b * 78.233 + 4.1) * 43758.5453;
    return x - Math.floor(x);
  },

  /* Where the eyes are and which are joined: → { eyes: [{ x, y, s (half its width), rest, late }],
     ropes: [{ a, b: eyes, or b a point { x, y }, via: points, strands, w }] } */
  arrange(kind, ground, seed, size) {
    const random = seededRandom((seed * 2654435761) >>> 0);
    const { screens } = ground;
    const [mx, my] = [ground.W / 2, ground.H / 2];
    // the heart of it: the screen with most others round it, the nearest to the middle
    const heart = [...screens].sort(
      (a, b) =>
        b.next.length - a.next.length || Math.hypot(a.cx - mx, a.cy - my) - Math.hypot(b.cx - mx, b.cy - my)
    )[0];
    const eyes = [];
    const at = []; // each eye's screen
    const ropes = [];
    const put = (s, share, x, y) => {
      const big = Math.min(s.w * 0.262, s.h * 0.466) * share * size;
      const room = [Math.max(0, s.w * 0.42 - big * 1.35), Math.max(0, s.h * 0.4 - big * 0.8)];
      eyes.push({ x: s.cx + x * room[0], y: s.cy + y * room[1], s: big, rest: 0.62 });
      at.push(s);
    };
    const either = () => random() * 2 - 1;
    const point = (s, x, y) => ({ x: s.cx + x * s.w, y: s.cy + y * s.h });
    if (kind === this.KINDS.body) {
      put(heart, 1.5, 0, 0);
      const others = screens.filter((s) => s !== heart);
      const limbs = Math.max(1, Math.round((others.length > 8 ? 2 : 3) * clamp(12 / others.length, 0.5, 1)));
      for (const s of others) {
        const way = this.between(heart, s);
        for (let i = 0; i < limbs; i++) {
          // side by side across the way they come, their ends in different places
          const off = limbs > 1 ? (i / (limbs - 1) - 0.5) * 0.7 + 0.08 * either() : 0.2 * either();
          const last = way[way.length - 1] || heart;
          const down = Math.abs(s.cy - last.cy) > Math.abs(s.cx - last.cx);
          const far = 0.12 + 0.34 * random();
          const end = down
            ? point(s, off, Math.sign(s.cy - last.cy) * far)
            : point(s, Math.sign(s.cx - last.cx) * far, off);
          const via = way.map((v) => (down ? point(v, off, 0) : point(v, 0, off)));
          ropes.push({ a: 0, b: end, via, strands: 1, w: 1 });
        }
      }
      if (!others.length)
        for (let i = 0; i < 9; i++) {
          const angle = ((i + 0.6 * random()) / 9) * 2 * Math.PI;
          const b = point(heart, 0.52 * Math.cos(angle), 0.55 * Math.sin(angle));
          ropes.push({ a: 0, b, via: [], strands: 1, w: 0.8 });
        }
      return { eyes, ropes, heart };
    }

    const rest = screens
      .filter((s) => s !== heart)
      .map((s) => [random(), s])
      .sort((a, b) => a[0] - b[0])
      .map(([, s]) => s);
    const least = screens.length > 1 ? 1 : 0;
    const bare = Math.min(
      rest.length - least,
      Math.round(kind.bare * screens.length * (0.7 + 0.6 * random()))
    );
    put(heart, screens.length > 1 ? 0.8 + 0.25 * random() : 0.8, 0.3 * either(), 0.3 * either());
    // big and small ones in turn, so no two side by side are much alike
    const odd = rest.length < 3 ? 1 : 0; // (next to the big one a small one first, where there are only two)
    rest.slice(0, Math.min(this.MOST_EYES - 3, rest.length - Math.max(0, bare))).forEach((s, i) => {
      put(s, (i + odd) % 2 ? 0.36 + 0.24 * random() : 0.62 + 0.28 * random(), either(), either());
    });
    // a screen or two gets a second, small one, well away from the first
    for (let i = 0; i < kind.extra && eyes.length < this.MOST_EYES; i++) {
      const j = 1 + Math.floor(random() * (eyes.length - 1));
      const [E, s] = [eyes[j], at[j]];
      if (!E || E.s > 2.9 * size || at.indexOf(s) !== at.lastIndexOf(s)) continue;
      E.x = s.cx + s.w * 0.24 * (E.x < s.cx ? -1 : 1);
      put(s, 0.3, 0, 0);
      const small = eyes[eyes.length - 1];
      small.x = 2 * s.cx - E.x;
      small.y = s.cy - s.h * 0.2 * (E.y < s.cy ? -1 : 1);
    }

    // each joined to the nearest one that already is, over the screens between
    const via = (i, j) => this.between(at[i], at[j]).map((s) => point(s, 0, 0));
    const joined = [0];
    while (joined.length < eyes.length) {
      let best = null;
      for (const i of joined)
        eyes.forEach((E, j) => {
          if (joined.includes(j)) return;
          const far = Math.hypot(E.x - eyes[i].x, E.y - eyes[i].y);
          if (!best || far < best.far) best = { i, j, far };
        });
      joined.push(best.j);
      ropes.push({ a: best.i, b: best.j, via: via(best.i, best.j), strands: kind.strands, w: 1 });
    }
    // a second way round between some
    for (let k = 0; k < Math.min(2, eyes.length - 2); k++) {
      const i = Math.floor(random() * eyes.length);
      const j = (i + 1 + Math.floor(random() * (eyes.length - 1))) % eyes.length;
      if (ropes.some((r) => (r.a === i && r.b === j) || (r.a === j && r.b === i))) continue;
      ropes.push({ a: i, b: j, via: via(i, j), strands: Math.max(1, Math.round(kind.strands * 0.5)), w: 1 });
    }
    // and out over the screens nothing reaches
    const reached = new Set(at);
    for (const r of ropes)
      if (typeof r.b === 'number') for (const s of this.between(at[r.a], at[r.b])) reached.add(s);
    for (const s of screens) {
      if (reached.has(s)) continue;
      const near = at.map((t, i) => [this.between(t, s).length, i]).sort((a, b) => a[0] - b[0])[0][1];
      const way = this.between(at[near], s);
      const last = way[way.length - 1] || at[near];
      // (in at one side, and most of the way across)
      const [dx, dy] = [s.cx - last.cx, s.cy - last.cy];
      const across = Math.abs(dx) / s.w > Math.abs(dy) / s.h;
      const far = 0.2 + 0.2 * random();
      const b = across
        ? point(s, Math.sign(dx) * far, 0.25 * either())
        : point(s, 0.35 * either(), Math.sign(dy) * far);
      ropes.push({
        a: near,
        b,
        via: way.map((v) => point(v, 0, 0)),
        strands: kind.strands,
        w: 1,
      });
    }
    return { eyes, ropes, heart };
  },

  plans: new Map(), // key → plan, the last used last
  /* → { W, H, eyes, ropes: [{ …, pts, turns, phase, z0, first: its first row }], rows, count, data: the pieces (three
     points of four numbers each, see VERTEX), depth: what `order` needs of each, long: … } */
  KEPT: 5000, // ms
  plan(gl, gen, aspect, seed) {
    const settings = [gen.weave, seed, gen.zoom, gen.amount, gen.density, gen.width];
    const key = JSON.stringify([settings, this.wall ? this.wall.key : aspect.toFixed(2)]);
    const now = performance.now();
    let plan = this.plans.get(key);
    if (plan) this.plans.delete(key);
    if (!plan || (plan.gl !== gl && !plan.data)) plan = this.grow(gen, aspect, seed);
    plan.used = now;
    this.plans.set(key, plan);
    // (a grid of cells each with its own needs them all, every frame)
    for (const [oldest, old] of this.plans) {
      if (this.plans.size <= 8 || (now - old.used < this.KEPT && this.plans.size <= 100)) break;
      this.plans.delete(oldest);
      if (old.texture && !old.gl.isContextLost()) old.gl.deleteTexture(old.texture);
    }
    return plan;
  },

  grow(gen, aspect, seed) {
    const kind = this.KINDS[gen.weave];
    const { hash } = this;
    const size = 0.55 + gen.zoom; // (1 as it comes)
    const long = 0.7 + 0.5 * gen.amount;
    const fat = 0.6 + 1.6 * gen.width;
    const thick = 0.55 + 0.9 * gen.density;
    const ground = this.ground(gen, aspect);
    const { eyes, ropes, heart } = this.arrange(kind, ground, seed, size);
    const own = (seed % 997) + 3;
    for (const E of eyes) E.far = Math.hypot(E.x - heart.cx, E.y - heart.cy);
    const plan = { ...ground, kind, own, eyes, ropes, size, w: kind.w * size, rows: 0, count: 0 };
    let room = 4096;
    let data = new Float32Array(room * 12);
    let depth = new Float32Array(room * 4); // z, and for what is on a rope how far it moves with the twist, its angle there, which rope
    const add = (z, swing, angle, rope, ...values) => {
      if (plan.count >= this.MOST) return;
      if (plan.count === room) {
        room *= 2;
        const [d, e] = [new Float32Array(room * 12), new Float32Array(room * 4)];
        d.set(data);
        e.set(depth);
        [data, depth] = [d, e];
      }
      data.set(values, plan.count * 12);
      depth.set([z, swing, angle, rope], plan.count * 4);
      plan.count++;
    };
    const flat = (z, ...values) => add(z, 0, 0, -1, ...values);

    // loose plumage under it all, only where there are screens
    if (kind.coat) {
      const step = kind.coat;
      for (const [k, s] of ground.screens.entries())
        for (let y = s.y - 1; y < s.y + s.h + 1; y += step * 0.72)
          for (let x = s.x - 1; x < s.x + s.w + 1; x += step) {
            const id = Math.round(x * 31 + y * 977) + k * 7;
            const [px, py] = [x + (hash(id, 1) - 0.5) * step, y + (hash(id, 2) - 0.5) * step];
            const near = Math.min(...eyes.map((E) => Math.hypot(px - E.x, (py - E.y) * 1.15) - E.s * 1.2));
            if (near < 0) continue;
            const gain = kind.coatGain * (0.35 + 0.75 * hash(id, 5)) * (0.75 + 0.5 * (0.5 + 0.5 * Math.sin(x * 0.35 + y * 0.5 + (id % 3)))); // prettier-ignore
            const length = step * (1.9 + 0.8 * hash(id, 3)) * long;
            flat(-3 + Math.min(60, near) * 0.03 + 0.004 * hash(id, 6), 6, px, py, mod(id, 5000), length, step * 0.62 * fat, gain, (hash(id, 4) - 0.5) * 0.6, 0, 0, 0, 0); // prettier-ignore
          }
    }
    // the eyes and their rings, the outer ones over the inner
    eyes.forEach((E, n) => {
      flat(-0.01, 3, n, 0, 0, E.s * 2.6, 0.96);
      flat(0, 4, n, 0, 900 + n, E.s, 1.12);
      E.rings = Math.min(this.RINGS, kind.rings + (E.s > 4 ? 1 : 0));
      for (let r = 0; r < E.rings; r++) {
        const many = Math.round((22 + 7 * r) * Math.min(1.3, 0.75 + E.s * 0.09) * (0.5 + 0.5 * thick));
        const width = E.s * (0.36 + 0.05 * r) * kind.fat * fat * Math.min(1.3, 1 / (0.5 + 0.5 * thick));
        for (let i = 0; i < many; i++) {
          const id = i + 100 * r + 1000 * (n + 1);
          const angle = ((i + 0.3 * hash(id, 3)) / many) * 2 * Math.PI + hash(n, r) * 6;
          const gain = (0.42 + 0.1 * r) * (0.55 + 0.6 * hash(id, 73));
          flat(0.1 + r * 0.1 + 0.0001 * ((i * 7) % many), 5, n, r, id, angle, width, gain, 0.85 + 0.35 * hash(id, 72)); // prettier-ignore
        }
        const small = r
          ? Math.round(kind.ringEyes * thick * (3 + 2.2 * r) * Math.min(1.2, 0.5 + E.s * 0.13))
          : 0;
        for (let i = 0; i < small; i++) {
          const id = 2000 + n * 200 + r * 30 + i;
          const angle = ((i + 0.5 * hash(id, 1)) / small) * 2 * Math.PI;
          const half = E.s * (0.13 + 0.035 * r) * (0.7 + 0.6 * hash(id, 2));
          flat(0.148 + r * 0.1, 7, n, r, id, angle, half * 1.5, 0.9);
          flat(0.15 + r * 0.1, 8, n, r, id, angle, half, 1.05);
        }
      }
    });
    // the ropes: every strand a row of points, its shaft with a shadow, feathers down both sides, eyes
    ropes.forEach((rope, n) => {
      const own1 = hash(n, own);
      // (a thick one can't go round a small eye)
      const least = Math.min(eyes[rope.a].s, typeof rope.b === 'number' ? eyes[rope.b].s : 9) / size;
      rope.w *= clamp(least / (1.4 + 0.5 * kind.w), 0.5, 1);
      rope.seed = own + n * 3.3;
      rope.from = eyes[rope.a].far * 0.6;
      if (kind !== this.KINDS.body) rope.via = this.beside(plan, rope);
      rope.first = plan.rows;
      rope.strands = Math.min(rope.strands, Math.max(1, 220 - plan.rows)); // (a texture's worth)
      plan.rows += rope.strands;
      rope.middle = new Float32Array(this.POINTS * 2);
      const length = this.smooth(this.route(plan, rope, n, 0, 0), rope.middle);
      if (kind !== this.KINDS.body)
        this.detour(plan, rope, 0.8 * kind.spread * plan.w * rope.w + 0.3 * plan.w);
      rope.turns = length / kind.pitch;
      rope.phase = own1 * 6;
      const z0 = 1.2 + 0.5 * (n % 3);
      const ends = typeof rope.b !== 'number';
      for (let k = 0; k < rope.strands; k++) {
        const w = plan.w * rope.w;
        const row = rope.first + k;
        const id = (n * 10 + k + 1) % 130;
        const turn = (k / rope.strands) * 2 * Math.PI;
        const taper = (u) =>
          Math.min(1, u * 8 + 0.25) * (ends ? 1 - u * 0.6 : Math.min(1, (1 - u) * 8 + 0.25));
        // (z at u: over and under as the strand goes round, and up from under the feathers at both ends)
        const lay = (u, plus, ...values) => {
          const e = Math.min(1, Math.min(u, 1 - u) * kind.dive);
          const z = 0.02 + (z0 - 0.02) * e + 0.9 * e * Math.sin(u * 9 + n * 2.4) + plus;
          add(z, 0.75 * e, 2 * (u * rope.turns * 2 * Math.PI + turn) + 1, n, ...values);
        };
        const late = (u) => (u * length + rope.from) * 0.02;
        const parts = Math.ceil(length / (w * 0.5));
        const half = w * 0.5 * kind.shaft;
        for (let i = 0; i < parts; i++) {
          const [u0, u1] = [i / parts, Math.min(1, (i + 1.15) / parts)];
          const u = (u0 + u1) / 2;
          lay(u, -0.16, 2, row, u, 0, 3.6 / parts, w * 0.5 * taper(u) * kind.shadow, 0.62, 0, late(u), z0);
          lay(
            u,
            0.03,
            1,
            row,
            u0,
            id,
            u1,
            half * taper(u0),
            kind.gain,
            half * taper(u1),
            late(u),
            z0,
            length / w
          );
        }
        const many = Math.round((length / w) * 3.2 * kind.dense * thick);
        for (let i = 0; i < many; i++)
          for (const side of [-1, 1]) {
            const u = (i + (side > 0 ? 0.5 : 0)) / many;
            const who = id * 37 + i * 2 + (side > 0 ? 1 : 0);
            const t = taper(u);
            const reach = (w * (1.25 + 0.5 * hash(who, 1)) * kind.long2 * long * Math.max(0.35, t)) / length;
            const gain = kind.gain * (0.45 + 0.6 * hash(who, 2)) * (side > 0 ? 1.1 : 0.75);
            lay(u, -0.0006 * i, 0, row, u, who, reach, w * 0.36 * kind.wide2 * fat * Math.max(0.4, t), gain, side * w * t, late(u), z0, id); // prettier-ignore
          }
        const set = k ? 0 : Math.round((kind.eyes * length) / 10);
        for (let i = 0; i < set; i++) {
          const who = 4000 + id * 20 + i;
          const u = (i + 0.5 + 0.4 * (hash(who, 1) - 0.5)) / set;
          if (u < 0.06 || u > 0.94) continue;
          const half1 = w * 0.34 * (0.75 + 0.5 * hash(who, 2)) * taper(u) * (kind.eyeSize || 1);
          lay(u, 0.05, 9, row, u, who, half1 * 1.6, 0.95, 0, 0, late(u));
          lay(u, 0.06, 10, row, u, who, half1, 1.1, 0, 0, late(u));
        }
      }
    });
    plan.data = data;
    plan.depth = depth;
    plan.sorted = new Float32Array(plan.count * 2);
    return plan;
  },

  /* ── each frame ── */

  /* A rope's way over the screens between, kept beside the eyes it passes: never over one, and always the same side of it */
  beside(plan, { a, b, via }) {
    const { eyes, kind, size, w } = plan;
    const ends = [eyes[a], typeof b === 'number' ? eyes[b] : b];
    const wide = kind.spread * kind.w * size * 0.8 + w;
    return via.map((v, i) => {
      const [from, to] = [via[i - 1] || ends[0], via[i + 1] || ends[1]];
      const l = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      const [nx, ny] = [-(to.y - from.y) / l, (to.x - from.x) / l];
      let { x, y } = v;
      for (const E of eyes) {
        if (ends.includes(E)) continue;
        const [dx, dy] = [x - E.x, y - E.y];
        const room = E.s * (1.05 * Math.abs(nx) + 0.85 * Math.abs(ny)) + wide;
        const off = dx * nx + dy * ny;
        if (Math.hypot(dx, dy) > room * 1.3 || Math.abs(off) > room) continue;
        const go = (off < 0 ? -room : room) - off;
        x += nx * go;
        y += ny * go;
      }
      return { x, y, firm: x !== v.x || y !== v.y };
    });
  },

  /* The points a rope goes by: out of A's feathers in a curl, across, and round B into its own. It writhes, less when `tense` */
  route(plan, { a, b, via, seed }, lane, t, tense) {
    const { kind, eyes, w } = plan;
    const { hash } = this;
    const A = eyes[a];
    const B = typeof b === 'number' ? eyes[b] : { ...b, s: 0 };
    const pts = [];
    const curl = (E, to, way, l) => {
      const towards = Math.atan2(to.y - E.y, to.x - E.x);
      return [0, 1, 2, 3, 4, 5].map((i) => {
        const k = i / 5;
        const angle = towards + way * (0.4 * Math.PI + (1 - k) * kind.curl);
        const r = Math.max(E.s * (1.2 + 0.95 * k + l * 0.5), E.s + w * (0.7 + 1.2 * k));
        return [E.x + Math.cos(angle) * r * 1.08, E.y + Math.sin(angle) * r * 0.86];
      });
    };
    pts.push(...curl(A, via[0] || B, lane % 2 ? 1 : -1, hash(seed, lane + 9)));
    via.forEach((v, i) =>
      pts.push(
        v.firm
          ? [v.x, v.y]
          : [
              v.x + (hash(seed + i, lane + 3) - 0.5) * kind.stray,
              v.y + (hash(seed + i, lane + 4) - 0.5) * kind.stray * 0.8,
            ]
      )
    );
    if (B.s)
      pts.push(...curl(B, via[via.length - 1] || A, hash(seed, lane) > 0.5 ? 1 : -1, hash(seed, lane + 19)).reverse()); // prettier-ignore
    else pts.push([B.x, B.y]);
    const calm = 1 - 0.75 * Math.min(1, tense);
    pts.forEach((p, i) => {
      const loose = calm * Math.min(1, Math.min(i, pts.length - 1 - i) / 3 + (B.s ? 0 : i / pts.length / 2));
      p[0] += loose * 0.55 * Math.sin(t * 0.8 + i * 1.3 + seed + lane * 2);
      p[1] += loose * 0.5 * Math.cos(t * 0.7 + i * 1.7 + seed * 2 + lane);
    });
    return pts;
  },

  /* a smooth way through points into `out` (POINTS of them, evenly spaced) → its length */
  smooth(pts, out) {
    const n = pts.length;
    const S = 8 * n;
    const raw = (this.raw ||= new Float64Array(3 * 8 * 64));
    for (let i = 0; i <= S; i++) {
      const f = (i / S) * (n - 1);
      const j = Math.min(n - 2, Math.floor(f));
      const k = f - j;
      const [a, b, c, d] = [pts[Math.max(0, j - 1)], pts[j], pts[j + 1], pts[Math.min(n - 1, j + 2)]];
      for (let v = 0; v < 2; v++)
        raw[i * 3 + v] =
          0.5 *
          (2 * b[v] +
            (c[v] - a[v]) * k +
            (2 * a[v] - 5 * b[v] + 4 * c[v] - d[v]) * k * k +
            (3 * b[v] - a[v] - 3 * c[v] + d[v]) * k * k * k);
      raw[i * 3 + 2] = i
        ? raw[i * 3 - 1] + Math.hypot(raw[i * 3] - raw[i * 3 - 3], raw[i * 3 + 1] - raw[i * 3 - 2])
        : 0;
    }
    const length = raw[S * 3 + 2];
    let j = 0;
    for (let i = 0; i < this.POINTS; i++) {
      const d = (length * i) / (this.POINTS - 1);
      while (j < S - 1 && raw[j * 3 + 5] < d) j++;
      const k = (d - raw[j * 3 + 2]) / (raw[j * 3 + 5] - raw[j * 3 + 2] || 1);
      out[i * 2] = raw[j * 3] + (raw[j * 3 + 3] - raw[j * 3]) * k;
      out[i * 2 + 1] = raw[j * 3 + 1] + (raw[j * 3 + 4] - raw[j * 3 + 1]) * k;
    }
    return length;
  },

  /* A rope's middle led round the eyes it isn't tied to, on the side of each it had at rest (`rope.sides`, noted the first
     time), so it never jumps over one while it writhes */
  detour(plan, rope, wide) {
    const { POINTS } = this;
    const mid = rope.middle;
    const sides = (rope.sides ||= []);
    plan.eyes.forEach((E, e) => {
      if (e === rope.a || e === rope.b) return;
      const R = E.s * 1.25 + wide;
      const far = (i) => {
        const [x, y] = [mid[i * 2] - E.x, (mid[i * 2 + 1] - E.y) * 1.25];
        return Math.sqrt(x * x + y * y);
      };
      // exactly where it comes in or goes out between two points (whole ones would make it twitch) → [there, the angle]
      const edge = (i) => {
        const [d0, d1] = [far(i), far(i + 1)];
        const k = clamp((R - d0) / (d1 - d0 || 1), 0, 1);
        const at = (v) => mid[i * 2 + v] + (mid[i * 2 + 2 + v] - mid[i * 2 + v]) * k;
        return [i + k, Math.atan2((at(1) - E.y) * 1.25, at(0) - E.x)];
      };
      let i = 0;
      while (i < POINTS && far(i) < R) i++; // (one that begins there is only pressed out: ways)
      for (; i < POINTS; i++) {
        if (far(i) >= R) continue;
        const from = i;
        while (i < POINTS && far(i) < R) i++;
        if (i >= POINTS) break;
        const [[f0, a0], [f1, a1]] = [edge(from - 1), edge(i - 1)];
        const near = mod(a1 - a0 + Math.PI, 2 * Math.PI) - Math.PI;
        const side = (sides[e] ||= Math.sign(near) || 1);
        const turn = Math.sign(near) === side || Math.abs(near) < 1.2 ? near : near + side * 2 * Math.PI;
        for (let j = from; j < i; j++) {
          const at = a0 + (turn * (j - f0)) / (f1 - f0 || 1);
          mid[j * 2] = E.x + Math.cos(at) * R;
          mid[j * 2 + 1] = E.y + (Math.sin(at) * R) / 1.25;
        }
      }
    });
  },

  /* every strand's points now, and which way is across there, into rows of `out` */
  ways(plan, { t, tense, twist }, out) {
    const { POINTS } = this;
    const { kind, eyes, w } = plan;
    const line = (this.line ||= new Float64Array(POINTS * 2));
    const across = (this.across ||= new Float64Array(POINTS * 3));
    plan.ropes.forEach((rope, n) => {
      this.smooth(this.route(plan, rope, n, t, tense), rope.middle);
      const mid = rope.middle;
      const loose = kind.spread * plan.size * kind.w * rope.w * (rope.strands > 1 ? 1 : 0);
      const spread = loose * (1 - 0.35 * Math.min(1, tense));
      if (kind !== this.KINDS.body) this.detour(plan, rope, 0.8 * loose + 0.3 * w);
      // across the rope at each point, and how far a strand may go out there: the same for all its strands
      for (let i = 0; i < POINTS; i++) {
        const u = i / (POINTS - 1);
        const [p, q] = [Math.max(0, i - 1) * 2, Math.min(POINTS - 1, i + 1) * 2];
        const [dx, dy] = [mid[q] - mid[p], mid[q + 1] - mid[p + 1]];
        const l = Math.sqrt(dx * dx + dy * dy) || 1;
        const end = Math.min(1, Math.min(u, 1 - u) * 9);
        across[i * 3] = dy / l;
        across[i * 3 + 1] = dx / l;
        across[i * 3 + 2] = spread * (0.35 + 0.65 * end);
      }
      for (let k = 0; k < rope.strands; k++) {
        const phase = (k / rope.strands) * 2 * Math.PI + rope.phase + twist[n];
        for (let i = 0; i < POINTS; i++) {
          const u = i / (POINTS - 1);
          const d = Math.sin(u * rope.turns * 2 * Math.PI + phase) * across[i * 3 + 2];
          let x = mid[i * 2] - across[i * 3] * d;
          let y = mid[i * 2 + 1] + across[i * 3 + 1] * d;
          // kept off the eyes
          for (let e = 0; e < eyes.length; e++) {
            const E = eyes[e];
            const R = E.s * (e === rope.a || e === rope.b ? 1.12 : 1.25) + w * 0.35;
            const O = R * 1.8;
            const ex = x - E.x;
            const ey = (y - E.y) * 1.25;
            if (ex > O || ex < -O || ey > O || ey < -O) continue;
            const far = Math.sqrt(ex * ex + ey * ey) || 0.01;
            if (far >= O) continue;
            // (all that comes near is pressed together outside it, not laid along its edge)
            const out1 = (R + (far * (O - R)) / O) / far;
            x = E.x + ex * out1;
            y = E.y + (ey * out1) / 1.25;
          }
          line[i * 2] = x;
          line[i * 2 + 1] = y;
        }
        // (the corners that makes, smoothed)
        for (let round = 0; round < 4; round++)
          for (let v = 0; v < 2; v++) {
            let before = line[v];
            for (let i = 2 + v; i < POINTS * 2 - 2; i += 2) {
              const here = line[i];
              line[i] = 0.25 * before + 0.5 * here + 0.25 * line[i + 2];
              before = here;
            }
          }
        let o = (rope.first + k) * POINTS * 4;
        for (let i = 0; i < POINTS; i++, o += 4) {
          const [p, q] = [Math.max(0, i - 1) * 2, Math.min(POINTS - 1, i + 1) * 2];
          const [dx, dy] = [line[q] - line[p], line[q + 1] - line[p + 1]];
          const l = Math.sqrt(dx * dx + dy * dy) || 1;
          out[o] = line[i * 2];
          out[o + 1] = line[i * 2 + 1];
          out[o + 2] = -dy / l;
          out[o + 3] = dx / l;
        }
      }
    });
  },

  /* The pieces from the back to the front, each with its depth, into plan.sorted. Only the ropes' twist moves them, and only
     those on a rope: the others are sorted once and those that move go in between. */
  order(plan, twist) {
    const key = twist.join();
    if (plan.twisted === key) return false;
    plan.twisted = key;
    const { zs, keys, movers, still, base, sine, cosine, ropes } = this.stand(plan);
    const { sorted } = plan;
    const turned = twist.map((by, n) => 2 * (by + plan.ropes[n].phase));
    const [sin, cos] = [turned.map(Math.sin), turned.map(Math.cos)];
    for (let k = 0; k < movers.length; k++) {
      const i = movers[k];
      const rope = ropes[k];
      const z = base[k] + sine[k] * cos[rope] + cosine[k] * sin[rope];
      zs[i] = z;
      keys[i] = this.deep(z);
    }
    const moved = this.sort(movers, keys);
    // (at the same depth the first of them stays the first)
    for (let a = 0, b = 0, o = 0; a < moved.length || b < still.length; o += 2) {
      const [m, q] = [moved[a], still[b]];
      const i = b >= still.length || (a < moved.length && (keys[m] < keys[q] || (keys[m] === keys[q] && m < q))) ? m : q; // prettier-ignore
      if (i === m) a++;
      else b++;
      sorted[o] = i;
      sorted[o + 1] = zs[i];
    }
    return true;
  },
  deep: (z) => Math.max(0, (z + 4) * 1e5) & 0xfffff, // (20 bits; z is -3 … 6; a hundred-thousandth apart counts)

  /* what `order` keeps with a plan */
  stand(plan) {
    if (!plan.stand) {
      const { count, depth } = plan;
      const [zs, keys] = [new Float32Array(count), new Uint32Array(count)];
      const all = Uint32Array.from({ length: count }, (_, i) => i);
      const movers = all.filter((i) => depth[i * 4 + 1]);
      const stills = all.filter((i) => !depth[i * 4 + 1]);
      for (const i of stills) {
        zs[i] = depth[i * 4];
        keys[i] = this.deep(depth[i * 4]);
      }
      const each = (made) => Float64Array.from(movers, (i) => made(depth[i * 4 + 1], depth[i * 4 + 2]));
      plan.stand = {
        zs,
        keys,
        movers,
        still: this.sort(stills, keys).slice(),
        base: Float32Array.from(movers, (i) => depth[i * 4]),
        // the sine of an angle and a twist, from those of each
        sine: each((swing, angle) => swing * Math.sin(angle)),
        cosine: each((swing, angle) => swing * Math.cos(angle)),
        ropes: Uint16Array.from(movers, (i) => depth[i * 4 + 3]),
      };
      plan.depth = null;
    }
    return plan.stand;
  },

  /* pieces in the order of their keys (20 bits) → a list that holds till the next call */
  sort(pieces, keys) {
    const { length } = pieces;
    if (!this.from || this.from.length < length)
      Object.assign(this, { from: new Uint32Array(this.MOST), to: new Uint32Array(this.MOST) });
    let { from, to } = this;
    const bins = (this.bins ||= new Uint32Array(1025));
    from.set(pieces);
    for (const shift of [0, 10]) {
      bins.fill(0);
      for (let k = 0; k < length; k++) bins[((keys[from[k]] >>> shift) & 1023) + 1]++;
      for (let i = 0; i < 1024; i++) bins[i + 1] += bins[i];
      for (let k = 0; k < length; k++) to[bins[(keys[from[k]] >>> shift) & 1023]++] = from[k];
      [from, to] = [to, from];
    }
    return from.subarray(0, length);
  },

  /* What GenAngels.state keeps for it: all that decides the picture besides the recipe */
  state(gen, u, { ages, notch, strong, tense }) {
    const hit = Math.min(1, strong * 1.5);
    return {
      made: [gen.weave, gen.seed, gen.stagger], // (the rest of the recipe's is in `u`)
      ages: [0, 1, 2].map((i) => (ages[i] === undefined ? 99 : Math.min(99, ages[i]))),
      notch,
      hit,
      push: Math.min(1.3, strong),
      tense,
      wall: this.wall ? this.wall.key : '',
      puff: 1,
      opened: 0,
      woken: 0,
      near: 1,
    };
  },

  /* how many screens high the picture is: ink goes by a screen's size */
  high(rect) {
    if (!this.wall) return 1;
    const tall = this.wall.screens.reduce((sum, s) => sum + s[3], 0) / this.wall.screens.length;
    // (`rect` may be wider or higher than the wall, which then is the middle of it)
    const height = Math.min(rect.h, rect.w / this.wall.aspect);
    return Math.max(1, Math.min(rect.w, rect.h) / (height * tall));
  },

  card: null, // what is on the graphics card: { gl, … }

  /* Draw the pieces for a w × h picture into a texture (`card.picture`), for the shape `woven` to ink; with `parts`
     (Generators.parts) only what falls on those: one draw, the stencil keeps the rest out */
  render(gl, gen, state, w, h, parts = null) {
    const { p, u } = GenShapes.program(gl, 'wovenMesh', true);
    const { ages, notch, hit, push, tense } = state.angel;
    const card = this.setup(gl, w, h);
    // (on a wall what the Live view showed of it, whatever Cells says: there is only one)
    const plan = this.plan(gl, gen, w / h, this.wall ? gen.seed : Math.round(state.uOwn) + gen.seed * 997);
    const t = state.uTime;
    const { STEPS, POINTS, RINGS } = this;
    const silent = !!state.silent;
    const opened = (late, up = 0.06, down = 0.5) => hit * GenAngels.opened(ages, late, up, down);
    const wave = 0.012 * (gen.stagger / 0.09); // seconds a unit away from the heart

    // the ropes, then the rings: a row each eye
    const rows = plan.rows + plan.eyes.length;
    if (!card.live || card.live.length < rows * POINTS * 4)
      card.live = new Float32Array((rows + 8) * POINTS * 4);
    const pulled = opened(0.05);
    const twist = plan.ropes.map((_, n) => GenAngels.notch(notch, 0.05 * n) * 0.9);
    this.ways(plan, { t, tense: Math.min(1, pulled + 0.25 * tense), twist }, card.live);
    const eyes = new Float32Array(this.MOST_EYES * 4);
    plan.eyes.forEach((E, n) => {
      const late = E.far * wave;
      eyes.set([E.x, E.y, E.s, late], n * 4);
      const open = opened(late);
      const lids =
        E.rest +
        0.06 * Math.sin(t * 0.7 + n) +
        0.2 * tense +
        (silent ? 0.12 * Math.sin(t * 0.31 + n * 2) : 0);
      let o = (plan.rows + n) * POINTS * 4;
      const put = (...values) => {
        card.live.set(values, o);
        o += 4;
      };
      put(clamp(lids + open * (1.12 - lids), 0, 1.15), 0.6 - 0.42 * open, 1 + 0.08 * open * push, 0);
      const way = n % 2 ? 1 : -1;
      for (let r = 0; r < E.rings; r++) {
        const wide = opened(late + r * 0.28 * gen.stagger);
        const breath = silent ? 0.12 * Math.sin(t * 0.4 + n) : 0;
        const out = clamp(
          0.2 + 0.8 * wide * push + 0.12 * tense + breath + 0.05 * Math.sin(t * 0.9 + r + n),
          0,
          1.1
        );
        const long = E.s * (0.92 + 0.17 * r) * plan.kind.long * (0.7 + 0.5 * gen.amount);
        const root = E.s * (0.62 + 0.46 * r ** 1.1 + 0.42 * out) + long * 0.92;
        const turn = way * (r % 2 ? -1 : 1) * (t * 0.03 + GenAngels.notch(notch, r * 0.03) * 0.13);
        put(
          root,
          turn % (20 * Math.PI) /* the small eyes turn 1.4 times as far */,
          way * (0.12 + 0.62 * (1 - out)),
          wide
        );
        put(long, way, 0.3 * Math.max(tense, opened(late)), 0);
      }
    });

    const flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (plan.gl !== gl) {
      plan.gl = gl;
      plan.twisted = null;
      plan.texture = Generators.texture(gl, gl.NEAREST);
      const high = Math.ceil((plan.count * 3) / this.WIDE);
      const data = new Float32Array(this.WIDE * high * 4);
      data.set(plan.data.subarray(0, plan.count * 12));
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.WIDE, high, 0, gl.RGBA, gl.FLOAT, data);
      plan.high = high;
      plan.data = null; // (it's all on the card now)
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, plan.texture);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, card.ways);
    if (card.rows < rows) {
      card.rows = rows + 8;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, POINTS, card.rows, 0, gl.RGBA, gl.FLOAT, null);
    }
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      POINTS,
      rows,
      gl.RGBA,
      gl.FLOAT,
      card.live.subarray(0, rows * POINTS * 4)
    );
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);

    gl.bindFramebuffer(gl.FRAMEBUFFER, card.fbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(p);
    Generators.set(gl, u, state);
    // the wall fills the picture, or stands in the middle of it
    const unit = Math.min(w / plan.W, h / plan.H);
    gl.uniform4f(u.uView, (unit * 2) / w, (unit * 2) / h, plan.W / 2, plan.H / 2);
    gl.uniform4fv(u.uEyes, eyes);
    gl.uniform3fv(u.uAges, ages);
    gl.uniform3f(u.uRows, plan.rows, card.rows, plan.high);
    Generators.set(gl, u, {
      uTime: t,
      uHit: hit,
      uWave: wave,
      uPulled: pulled,
      uFold: plan.kind.fold + (0.75 - plan.kind.fold) * pulled,
    });
    gl.uniform1i(u.uWays, 0);
    gl.uniform1i(u.uPieces, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, card.strip);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, card.pieces);
    if (this.order(plan, twist) || card.shown !== plan)
      gl.bufferData(gl.ARRAY_BUFFER, plan.sorted, gl.DYNAMIC_DRAW);
    card.shown = plan;
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    card.many.vertexAttribDivisorANGLE(1, 1);
    if (parts) this.keepTo(gl, card, parts);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    card.many.drawArraysInstancedANGLE(gl.TRIANGLE_STRIP, 0, STEPS * 2 + 2, plan.count);
    // as the other shapes expect it
    gl.disable(gl.BLEND);
    gl.disable(gl.STENCIL_TEST);
    card.many.vertexAttribDivisorANGLE(1, 0);
    Generators.wholePicture(gl);
  },

  EDGE: 4, // pixels more round each part: the ink looks at its neighbours
  /* nothing drawn from here on but in these parts of the picture */
  keepTo(gl, card, parts) {
    const [w, h] = card.size;
    card.stencil ||= gl.createRenderbuffer();
    if (card.kept !== `${w}x${h}`) {
      card.kept = `${w}x${h}`;
      gl.bindRenderbuffer(gl.RENDERBUFFER, card.stencil);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_STENCIL, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, card.stencil);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    }
    gl.clearStencil(0);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.clearStencil(1);
    gl.enable(gl.SCISSOR_TEST);
    for (const [x, y, wide, high] of parts) {
      gl.scissor(x - this.EDGE, y - this.EDGE, wide + 2 * this.EDGE, high + 2 * this.EDGE);
      gl.clear(gl.STENCIL_BUFFER_BIT);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, 1, 1);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  },

  /* the buffers and textures, made once for each context, the picture big enough */
  setup(gl, w, h) {
    if (!this.card || this.card.gl !== gl) {
      gl.getExtension('OES_texture_float');
      const strip = [];
      for (let i = 0; i <= this.STEPS; i++) strip.push(-1, i / this.STEPS, 1, i / this.STEPS);
      const buffer = (values) => {
        const made = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, made);
        if (values) gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
        return made;
      };
      this.card = {
        gl,
        many: gl.getExtension('ANGLE_instanced_arrays'),
        strip: buffer(strip),
        pieces: buffer(null),
        ways: Generators.texture(gl, gl.NEAREST),
        picture: Generators.texture(gl, gl.LINEAR),
        fbo: gl.createFramebuffer(),
        rows: 0,
        size: [0, 0],
        shown: null,
      };
    }
    const { card } = this;
    if (card.size[0] !== w || card.size[1] !== h) {
      card.size = [w, h];
      gl.bindTexture(gl.TEXTURE_2D, card.picture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, card.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, card.picture, 0);
      // (a stencil of the old size would spoil it: keepTo makes one as big when it's next needed)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, null);
      card.kept = '';
    }
    return card;
  },

  /* the shape's own: the picture `render` made */
  bind(gl, u, gen, w, h) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.card.picture);
    gl.uniform1i(u.uWoven, 0);
    Generators.set(gl, u, { uHigh1: this.high({ w, h }) });
  },

  /* A piece is three points of four numbers. The first begins with what it is and where:
       0 a feather on a rope: row, u, who | its length (of the rope's), width, gain, side × how far out | late, z0, the rope's id
       1 a bit of shaft: row, u, who | to u, half its width, gain, …there | late, z0, the rope's length in widths
       2 its shadow: row, u | length, half its width, gain
       3, 4 an eye's pit and the eye: which, –, who | half its width, gain
       5 a feather in a ring: eye, ring, who | angle, width, gain, length
       6 loose plumage: x, y, who | length, width, gain, bend
       7, 8 a small eye's pit and the eye in a ring: eye, ring, who | angle, half its width, gain
       9, 10 the same on a rope: row, u, who | half its width, gain, –, – | late */
  VERTEX: `
precision highp float;
attribute vec2 a, aPiece; // across (-1, 1), along (0..1) | which piece, its depth
uniform sampler2D uWays, uPieces;
uniform vec4 uView, uEyes[16];
uniform vec3 uAges, uRows;
uniform float uTime, uOwn, uHit, uWave, uPulled, uFold;
varying vec2 vUv;
varying vec4 vWhat, vEye; // who, gain, kind (0 feather, 1 shaft, 2 shadow, 3 pit, 4 eye), tone | how open, where it looks, pupil
const float PI = 3.14159265;
${GEN_HASH}
float noise(vec2 p){ vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y); }
//EYES
vec4 piece(float n){ float x = aPiece.x * 3. + n; return texture2DLod(uPieces, vec2((mod(x, 768.) + .5) / 768., (floor(x / 768.) + .5) / uRows.z), 0.); }
vec4 live(float x, float row){ return texture2DLod(uWays, vec2((x + .5) / 128., (row + .5) / uRows.y), 0.); }
// a rope at u: the place, and across
vec4 way(float row, float u){ float x = clamp(u, 0., 1.) * 127., i = min(floor(x), 126.); return mix(live(i, row), live(i + 1., row), x - i); }
vec2 beside(vec4 at, float d){ return at.xy + normalize(at.zw + 1e-6) * d; }
float opened(float late, float down){
  float most = 0.;
  for (int i = 0; i < 3; i++) {
    float s = (i == 0 ? uAges.x : i == 1 ? uAges.y : uAges.z) - late;
    if (s > 0.) most = max(most, min(1., s / .06) * exp(-max(0., s - .06) / down));
  }
  return most * uHit;
}
// what runs along the ropes after a hit
float passing(float late){ float s = uAges.x - .05 - late; return 1. + 1.1 * uHit * (s > 0. ? exp(-s * 7.) * min(1., s / .04) : 0.); }
// is p nearer to eye n than to any other, for their sizes?
float mine(vec4 E, float n, vec2 p){
  float d = length((p - E.xy) * vec2(1., 1.1)) / E.z, least = 9.;
  for (int i = 0; i < 16; i++) {
    vec4 F = uEyes[i];
    if (F.z > 0. && abs(float(i) - n) > .5) least = min(least, length((p - F.xy) * vec2(1., 1.1)) / F.z / max(d, 1e-3));
  }
  return ease((least - 1.) / .18);
}
vec4 eyeAt(float n){
  vec4 E = vec4(0.);
  for (int i = 0; i < 16; i++) if (abs(float(i) - n) < .5) E = uEyes[i];
  return E;
}
vec2 out_(float angle, float r){ return vec2(cos(angle) * 1.06, sin(angle) * .94) * r; }
void ribbon(vec2 p, vec2 q, float width){ vec2 d = q - p; d /= max(length(d), 1e-5); vUv = vec2(a.x, a.y); gl_Position.xy = p + vec2(-d.y, d.x) * a.x * .5 * width; }
// a small eye at p, its corners along \`angle\`: turned the right way up
void small(vec2 p, float half_, float angle, float who, float wide, bool lid){
  if (cos(angle) < 0.) angle += PI;
  vec2 x = vec2(cos(angle), sin(angle)), g = gaze(who, uTime).xy;
  vUv = vec2(a.x, a.y * 2. - 1.) * 1.4;
  gl_Position.xy = p + (x * vUv.x + vec2(-x.y, x.x) * vUv.y) * half_;
  vEye = lid ? vec4(min(blink(who, uTime), .52 + .58 * wide), dot(g, x), dot(g, vec2(-x.y, x.x)), .56 - .3 * wide) : vec4(0.);
}
void main(){
  vec4 A = piece(0.), B = piece(1.), C = piece(2.);
  float kind = A.x, k = a.y, z = aPiece.y, t = uTime;
  vEye = vec4(0.);
  vUv = vec2(0.);
  vWhat = vec4(A.w, B.z, 0., .2);
  gl_Position = vec4(0., 0., 0., 1.);
  float lit = .45 + .55 * clamp((z - C.y) * .6 + .6, 0., 1.);
  if (kind < .5) {
    float fold = uFold + .05 * sin(t * 2.1 - A.z * 9. + C.z) + .03 * sin(t * 57. + A.w) * max(uTense, uPulled);
    ribbon(beside(way(A.y, A.z + k * B.x), B.w * (.05 + fold * upto(k, .85))),
      beside(way(A.y, A.z + (k + .03) * B.x), B.w * (.05 + fold * upto(k + .03, .85))), B.y);
    vWhat = vec4(A.w, B.z * lit * passing(C.x), 0., .12 + .25 * hash(vec2(A.w, 3.)));
  } else if (kind < 1.5) {
    float u = mix(A.z, B.x, k);
    gl_Position.xy = beside(way(A.y, u), a.x * mix(B.y, B.w, k));
    vUv = vec2(a.x, u * C.z);
    vWhat = vec4(A.w, B.z * lit * passing(C.x), 1., .35);
  } else if (kind < 2.5) {
    gl_Position.xy = beside(way(A.y, A.z + (k - .5) * B.x), a.x * B.y) + vec2(.12, .2);
    vUv = vec2(a.x, k);
    vWhat = vec4(0., B.z * sin(PI * k), 2., 0.);
  } else if (kind < 4.5) {
    vec4 E = eyeAt(A.y), now = live(0., uRows.x + A.y);
    vec2 g = gaze(A.w, t).xy * .7;
    vUv = vec2(a.x, k * 2. - 1.) * 1.4;
    gl_Position.xy = E.xy + vUv * B.x * now.z;
    vEye = vec4(now.x, g, now.y);
    vWhat = vec4(A.w, B.y, kind, .85);
  } else if (kind < 5.5) {
    vec4 E = eyeAt(A.y), R = live(1. + 2. * A.z, uRows.x + A.y), S = live(2. + 2. * A.z, uRows.x + A.y);
    float angle = B.x + R.y, L = S.x * B.w, lean = R.z + .02 * sin(t * 57. + A.w) * S.z;
    vec2 p0 = out_(angle, R.x), p1 = out_(angle + R.z, R.x - L);
    float own = min(min(mine(E, A.y, E.xy + p0), mine(E, A.y, E.xy + p1)), mine(E, A.y, E.xy + .5 * (p0 + p1)));
    float k2 = k + .03;
    ribbon(E.xy + out_(angle + lean * k + .12 * S.y * k * k, R.x - L * k), E.xy + out_(angle + lean * k2 + .12 * S.y * k2 * k2, R.x - L * k2), B.y * own);
    vWhat = vec4(A.w, B.z * (.9 - .25 * sin(angle + .7)) * (1. + .35 * R.w) * mix(.06, 1., ease(k / .45)), 0., .12 + .2 * hash(vec2(A.w, 8.)));
  } else if (kind < 6.5) {
    vec2 at = A.yz, pull = vec2(0.);
    float near = 1e3, late = 0.;
    for (int i = 0; i < 16; i++) {
      vec4 E = uEyes[i];
      if (E.z > 0.) {
        vec2 e = (at - E.xy) * vec2(1., 1.15);
        float d = length(e) + 1e-3, side = mod(float(i), 2.) > .5 ? 1. : -1.;
        float angle = atan(e.y, e.x) + PI + side * (.5 + .5 * min(1., d / (E.z * 4.)) - .45 * opened(E.w + d * uWave, .5));
        pull += vec2(cos(angle), sin(angle)) * exp(-d / (E.z * 1.5 + 1.2)) * (1. + E.z * .2);
        if (d - E.z * 1.2 < near) { near = d - E.z * 1.2; late = E.w + d * uWave; }
      }
    }
    float wide = opened(late, .5), angle = atan(pull.y, pull.x) + .12 * sin(t * .9 + at.x * .4 + at.y * .3);
    float bend = B.w + (hash(vec2(A.w, 9.)) - .5) * .25 * wide, k2 = k + .03;
    ribbon(at + vec2(cos(angle + bend * k), sin(angle + bend * k)) * B.x * k, at + vec2(cos(angle + bend * k2), sin(angle + bend * k2)) * B.x * k2, B.y);
    vWhat = vec4(A.w, B.z * (1. + .8 * wide) * mix(.1, 1., ease(k / .45)), 0., .12 + .2 * hash(vec2(A.w, 8.)));
  } else if (kind < 8.5) {
    vec4 E = eyeAt(A.y), R = live(1. + 2. * A.z, uRows.x + A.y), S = live(2. + 2. * A.z, uRows.x + A.y);
    float angle = B.x + R.y * 1.4;
    vec2 p = E.xy + out_(angle, R.x - S.x * .8);
    small(p, B.y * mine(E, A.y, p), angle + .5 * PI, A.w, R.w, kind > 7.5);
    vWhat = vec4(A.w, B.z, kind > 7.5 ? 4. : 3., .85);
  } else {
    vec4 at = way(A.y, A.z);
    small(at.xy, B.x, atan(at.w, at.z) - .5 * PI, A.w, opened(.05 + C.x, .5), kind > 9.5);
    vWhat = vec4(A.w, B.y, kind > 9.5 ? 4. : 3., .85);
  }
  gl_Position.xy = (gl_Position.xy - uView.zw) * uView.xy * vec2(1., -1.);
}`,

  FRAGMENT: `
varying vec2 vUv;
varying vec4 vWhat, vEye;
void main(){
  float kind = vWhat.z, a = 0., light = 0., tone = vWhat.w;
  if (kind < .5) {
    vec2 f = vec2(vUv.x * .5, vUv.y);
    float k = vane(f, vWhat.x), px = fwidth(f.x) * .8 + 1e-5;
    a = clamp((k - abs(f.x)) / px + .5, 0., 1.);
    light = plume(vec2(clamp(f.x, -k * .99, k * .99), f.y), vWhat.x) * vWhat.y * 1.25;
  } else if (kind < 1.5) {
    float x = vUv.x, ring = fract(vUv.y * 5. + .16 * x * x);
    a = clamp((1. - abs(x)) / (fwidth(x) + 1e-5) + .5, 0., 1.);
    light = (.12 + .9 * max(0., sqrt(max(0., 1. - x * x)) * .7 - x * .45)) * smoothstep(0., .25, ring) * (1. - .6 * ring) * vWhat.y;
  } else if (kind < 2.5) a = vWhat.y * smoothstep(1., .25, abs(vUv.x));
  else if (kind < 3.5) a = vWhat.y * smoothstep(1.3, .5, length(vUv * vec2(1., 1.25)));
  else {
    if (!seen(vUv, vEye.x)) discard;
    float big = step(899., vWhat.x) * step(vWhat.x, 999.);
    a = 1.;
    light = eye(vUv, vEye.x, vEye.yz, vEye.w, 0., vWhat.x + uOwn, big) * vWhat.y * mix(1.12, .62, big * smoothstep(.35, 1.05, length(vUv * vec2(1., 1.2))));
  }
  gl_FragColor = vec4(clamp(light, 0., 1.), tone, 0., 1.) * a;
}`,
};

GenShapes.VERTEX.wovenMesh = {
  source: GenWeave.VERTEX.replace('//EYES', () => GenShapes.EYES),
  at: ['a', 'aPiece'],
};
GenShapes.WITH.woven = 'wovenMesh';
Object.assign(GenShapes.CODE, {
  wovenMesh: `#extension GL_OES_standard_derivatives : enable${GenShapes.HEAD}${GenShapes.EYES}${GenWeave.FRAGMENT}`,
  woven: [
    'EYES',
    'INK',
    `
uniform sampler2D uWoven;
uniform float uHigh1; // how many screens high the picture is
vec3 shape(vec2 q, float t){
  vec2 at = q * min(uDim.x, uDim.y) / uDim + .5, half_ = .25 * uCell / uDim;
  vec2 c = LOOK(uWoven, at).rg;
  if (uField > 0.) c = .25 * (LOOK(uWoven, at + half_).rg + LOOK(uWoven, at - half_).rg + LOOK(uWoven, at + half_ * vec2(1., -1.)).rg + LOOK(uWoven, at + half_ * vec2(-1., 1.)).rg);
  float v = upto(clamp(c.r * 1.42 - .05, 0., 1.), uInk < .5 ? 1.25 : 1.12);
  if (uField > 0.) v = min(1., v * 1.5);
  return vec3(1., clamp(c.g + .2 * v, 0., 1.), inkedAt(v, q * uHigh1, uPx * uHigh1));
}`,
  ],
});
