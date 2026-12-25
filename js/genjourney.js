/* genjourney.js: the Maps style's journey, from a turning globe down to a wireframe city; the tours that go from place
 * to place; and the transitions between one picture of a map and the next.
 *
 * Defines: GEN_TOURS, GEN_CHANGES, GenChange, GenTour, GenJourney
 *
 * A journey (gen.play 'journey') is ten steps (STEPS) of gen.pace beats each: a globe turns, aims at a region and
 * dives at it; the map there is scanned, several sites come up and one is picked; closer, out of big pixels; then
 * that piece of the map tips over into a wireframe model (GenCity) whose buildings come up, and the camera circles it.
 * GenShow draws the map part and all the displays: GenJourney.moment gives it what GenShow.moment does (its steps
 * named as the survey's), with `stage` ('globe' | 'map' | 'city'), `j` (which of the ten) and `title` added. All of it
 * is a function of the recipe and `state.flow`, the camera never jumping within a stage.
 *
 * gen.change: how one picture takes over from another (GEN_CHANGES): between a journey's stages, when a tour moves on,
 * and when the map's kind changes by itself (Map: Auto). GenChange.paint draws both sides, each a function
 * (box) → draws it; 'cut' is as it was before there was a choice.
 *
 * gen.land 'tour' or 'worlds' (GEN_TOURS): each cycle is somewhere else. GenTour.at gives the recipe as it is then.
 */
'use strict';

const GEN_TOURS = { tour: 'Real places', worlds: 'Invented places' };
const GEN_CHANGES = {
  cut: 'Cut',
  mix: 'Mix',
  pixels: 'Pixels',
  scan: 'Scan line',
  blocks: 'Squares',
  iris: 'Radar circle',
  slats: 'Strips',
  static: 'Torn signal',
};

const GenChange = {
  BEATS: 1.5, // one takes this long, or half a step

  length: (gen) => Math.min(GenChange.BEATS, gen.pace / 2),

  /* which one the `n`th is */
  kind(gen, seed, n) {
    if (gen.change !== 'mix') return gen.change;
    const list = Object.keys(GEN_CHANGES).slice(2);
    const pick = (k) => Math.floor(GenShow.hash(seed, k, 131) * list.length);
    let i = pick(n);
    if (i === pick(n - 1)) i = (i + 1) % list.length; // never the same twice running
    return list[i];
  },

  /* `k`: 0 (all `from`) to 1 (all `to`) */
  paint(pen, box, kind, k, salt, from, to) {
    if (kind === 'cut' || k >= 1) return to(box);
    const { ctx, t } = pen;
    const { x, y, w, h } = box;
    if (kind === 'pixels') {
      const coarse = k < 0.5 ? k * 2 : 2 - k * 2;
      (k < 0.5 ? from : to)(box);
      this.coarsen(ctx, box, Math.min(w, h) * 0.13 * (Math.ceil(coarse * 7) / 7) ** 2);
      return;
    }
    const hash = (n, s) => GenShow.hash(salt, n, s);
    from(box);
    ctx.save();
    ctx.beginPath();
    const edge = []; // what shines where the two meet
    if (kind === 'scan') {
      const down = hash(0, 132) < 0.5;
      const at = (down ? h : w) * k;
      if (down) ctx.rect(x, y, w, at);
      else ctx.rect(x, y, at, h);
      edge.push(down ? [x, y + at, w, t * 0.25] : [x + at, y, t * 0.25, h]);
    } else if (kind === 'iris') {
      ctx.arc(x + w / 2, y + h / 2, (Math.hypot(w, h) / 2) * GenShow.ease(k), 0, 2 * Math.PI);
    } else if (kind === 'blocks') {
      const side = Math.min(w, h) / 7;
      const [columns, rows] = [Math.ceil(w / side), Math.ceil(h / side)];
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < columns; i++) {
          const when = 0.15 + 0.75 * (0.55 * hash(j * columns + i, 133) + 0.45 * (i / columns));
          if (k < when - 0.08) continue;
          const one = [x + i * side, y + j * side, side, side];
          if (k > when) ctx.rect(...one);
          else edge.push(one);
        }
    } else if (kind === 'slats') {
      const count = 9;
      for (let j = 0; j < count; j++) {
        const own = GenShow.ease(clamp(k * 1.7 - (0.7 * j) / count, 0, 1));
        const left = j % 2 ? x + w * (1 - own) : x;
        const top = y + (j * h) / count;
        ctx.rect(left, top, w * own, h / count + 0.5);
        if (own > 0 && own < 1) edge.push([j % 2 ? left : x + w * own, top, t * 0.2, h / count]);
      }
    } else {
      // rows that give way one by one, noise where they are about to
      const count = Math.max(12, Math.min(48, Math.round(h / t)));
      for (let j = 0; j < count; j++) {
        const when = 0.1 + 0.8 * hash(j >> 1, 134);
        const top = y + (j * h) / count;
        if (k > when) ctx.rect(x, top, w, h / count + 0.5);
        if (Math.abs(k - when) > 0.1) continue;
        const frame = Math.floor(k * 14);
        for (let n = 0; n < 5; n++) {
          const long = w * 0.16 * hash(j * 5 + n + frame * 977, 135);
          edge.push([x + (w - long) * hash(j * 5 + n + frame * 977, 136), top, long, (h / count) * 0.7]);
        }
      }
    }
    ctx.clip();
    to(box);
    ctx.restore();
    if (kind === 'iris') {
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, (Math.hypot(w, h) / 2) * GenShow.ease(k), 0, 2 * Math.PI);
      pen.stroke(0.3, pen.accent);
    }
    pen.dim(kind === 'blocks' ? 0.55 : 0.9, () => pen.bars(edge, pen.accent));
  },

  tiny: null,
  /* what's drawn in `box` again as squares of `size` (output pixels) */
  coarsen(ctx, { x, y, w, h }, size) {
    if (size < 2) return;
    const m = ctx.getTransform();
    const [sx, sy, sw, sh] = [m.e + x * m.a, m.f + y * m.d, w * m.a, h * m.d];
    const [cw, ch] = [w, h].map((long) => Math.max(1, Math.round(long / size)));
    if (!this.tiny) this.tiny = new OffscreenCanvas(cw, ch).getContext('2d');
    const own = this.tiny;
    if (own.canvas.width < cw || own.canvas.height < ch) {
      own.canvas.width = Math.max(own.canvas.width, cw);
      own.canvas.height = Math.max(own.canvas.height, ch);
    }
    // (halved once on the way, so thin lines don't fall between the squares)
    own.globalCompositeOperation = 'copy';
    own.imageSmoothingEnabled = true;
    own.imageSmoothingQuality = 'medium';
    own.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, cw, ch);
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(own.canvas, 0, 0, cw, ch, x, y, w, h);
    ctx.imageSmoothingEnabled = smooth;
  },
};

const GenTour = {
  STOPS: 5, // places in a tour of real ones
  DRIFT: 32, // beats a drifting map stays in one

  is: (land) => Object.hasOwn(GEN_TOURS, land),
  /* does it go from land to land? (A list of places that needs several maps does too: PlaceLists.) */
  on: (gen) => GenTour.is(gen.land) || !!PlaceLists.route(gen),

  /* the real places a tour goes to: cities and country in turn */
  places(seed) {
    // (one added later: left out, so the tours people have go where they went)
    const cities = Object.keys(PLACES).filter((id) => PLACES[id][4] <= 10 && id !== 'downtownmontreal');
    const wild = Object.keys(PLACES).filter(
      (id) => !cities.includes(id) && !['montreal', 'toronto', 'downtownmontreal'].includes(id)
    );
    const random = seededRandom(seed * 41 + 23);
    const take = (list) => list.splice(Math.floor(random() * list.length), 1)[0];
    return Array.from({ length: this.STOPS }, (_, i) => take(i % 2 ? wild : cities));
  },

  /* every recipe a tour turns into (Places.ready) */
  all(gen) {
    if (gen.land === 'city') return PlaceLists.maps(gen);
    if (gen.land !== 'tour') return [gen];
    return this.places(gen.seed).map((land) => ({ ...gen, land }));
  },

  prepared: '', // the tour whose places are being worked out
  /* The invented places of a tour the preview has begun to play, one at a time now rather than as each is reached (a
     third of a second each). */
  prepare(gen) {
    const key = `${gen.seed}`;
    if (this.prepared === key) return;
    this.prepared = key;
    for (let n = 0; n < 4; n++)
      setTimeout(
        () => this.prepared === key && !Exporter.running && GenMaps.land(this.stop(gen, n)),
        300 + n * 500
      );
  },

  /* how long it stays in one place */
  beats: (gen) =>
    ({ journey: 10, survey: 8, city: 8, scroll: 16, seek: 8 })[gen.play] * gen.pace || GenTour.DRIFT,

  /* which cycle it is at `flow` beats, and how many beats into it */
  cycle(gen, flow) {
    const beats = this.beats(gen);
    const n = Math.floor(Math.max(0, flow) / beats);
    return { n, into: flow - n * beats };
  },

  /* the stretch of cycles round cycle n that a list spends on one map → { map, start, count } (a place a cycle, or with
     movements that go to none, a map a cycle) */
  run({ runs, total }, gen, n) {
    if (runs.length < 2) return { map: runs[0].map, start: 0, count: Infinity };
    if (!this.stepped(gen)) return { map: runs[mod(n, runs.length)].map, start: n, count: 1 };
    const turn = mod(n, total);
    const { map, from, count } = runs.findLast((one) => one.from <= turn);
    return { map, start: n - turn + from, count };
  },
  stepped: (gen) => ['seek', 'survey', 'city', 'journey'].includes(gen.play),
  /* …when it last went somewhere else: the cycle that did, how many beats ago, and beats from one to the next */
  moved(gen, flow) {
    const beats = this.beats(gen);
    const { n, into } = this.cycle(gen, flow);
    const route = PlaceLists.route(gen);
    if (!route) return { n, into, every: beats };
    // (in a loop that ends where it began the list may be cut short)
    const own = GenLoop.wrap(n);
    const { start, count } = this.run(route, gen, own);
    const gone = Math.min(n, own - start);
    return { n: n - gone, into: into + gone * beats, every: count * beats };
  },
  /* the recipe of the land after cycle n's */
  next(gen, n) {
    const route = PlaceLists.route(gen);
    if (!route) return this.stop(gen, n + 1);
    const { start, count } = this.run(route, gen, GenLoop.wrap(n));
    return this.stop(gen, count < Infinity ? GenLoop.wrap(start + count) : n);
  },

  /* the recipe as it is in cycle n */
  at(gen, n) {
    if (!this.on(gen)) return gen;
    const out = this.stop(gen, GenLoop.wrap(n));
    out.tour = gen;
    return out;
  },
  stop(gen, n) {
    const route = PlaceLists.route(gen);
    if (route) {
      const { map } = this.run(route, gen, n);
      return { ...gen, ...route.maps[map], of: route.total, roam: false };
    }
    if (gen.land === 'tour') {
      const list = this.places(gen.seed);
      return { ...gen, land: list[((n % list.length) + list.length) % list.length], title: '' };
    }
    const kinds = Object.keys(GEN_COUNTRIES);
    const i = ((n % 4) + 4) % 4; // (four of them, so they are worked out once)
    const from = Math.floor(GenShow.hash(gen.seed, 0, 137) * kinds.length);
    return {
      ...gen,
      land: kinds[(from + i) % kinds.length],
      seed: gen.seed + i * 101,
      world: gen.seed,
      title: '',
    };
  },
};

const GenJourney = {
  STEPS: ['ORBIT', 'AIM', 'DIVE', 'SCAN', 'SITES', 'PICK', 'CLOSER', 'BUILD', 'CIRCLE', 'DATA'],
  STAGES: { 0: 'globe', 3: 'map', 7: 'city' }, // the steps they begin at

  /* the places it may pick: where people live, if anyone does */
  among(land) {
    if (land.among) return land.among;
    const S = Places.SQUARES;
    const all = land.real ? GenShow.within(land) : land.peaks;
    const count = ({ x, y }) => (land.built ? land.built[Math.floor(y * S) * S + Math.floor(x * S)] : 0);
    const most = Math.max(0, ...all.map(count));
    const lived = all.filter((one) => most > 3 && count(one) > most * 0.25);
    // (the third of them with the taller buildings, but not fewer than five)
    const tall = ({ x, y }) => (land.tall ? land.tall[Math.floor(y * S) * S + Math.floor(x * S)] : 0);
    lived.sort((a, b) => tall(b) - tall(a)).splice(Math.max(5, Math.round(lived.length / 3)));
    return (land.among = lived.length > 2 ? lived : all);
  },

  /* GenShow.moment's answer (and `stage`, `j`, `q`: how far through step j) */
  moment(land, seed, flow, pace, wide, close, square, aspect = [1, 1], gen = {}) {
    const { ease, out, mix } = GenShow;
    const whole = Math.max(0, flow) / pace;
    const n = Math.floor(whole / 10);
    const j = Math.floor(whole) % 10;
    const q = whole % 1;
    const side = square * wide;
    const reach = aspect.map((a) => Math.min(0.5, (wide * a) / 2));
    const spot = GenShow.target(land, seed, n, close, side, reach, this.among(land), gen);
    const sector = { x: -(spot.column + 0.5) * side, y: -(spot.row + 0.5) * side };
    const at = (i) => clamp(whole - n * 10 - i, 0, 1);
    const stage = j < 3 ? 'globe' : j < 7 ? 'map' : 'city';
    // over the map, sideways to the sector; then closer in four jumps
    const closing = Math.min(1, at(6) * 2);
    const zoom = GenShow.closer(closing, gen);
    const home = (gen.even ? ease : out)(clamp(closing * 1.7, 0, 1));
    const span = wide * (close / wide) ** zoom;
    let x = (sector.x - spot.turn * side * 1.1 * (1 - ease(at(3)))) * (1 - home);
    let y = (sector.y - side * 0.5 * (1 - ease(at(3)))) * (1 - home);
    if (land.real) {
      const [rx, ry] = aspect.map((a) => Math.min(0.5, (span * a) / 2));
      // (it comes to rest over the target itself, even near an edge: the model is round it)
      const edge = (v, r) => clamp(v, Math.min(r, 0.5), 1 - Math.min(r, 0.5));
      x = mix(edge(spot.x + x, rx) - spot.x, 0, home);
      y = mix(edge(spot.y + y, ry) - spot.y, 0, home);
    }
    // the survey's step that looks like this one
    let [index, step, p, b, long] = [0, 'FIND', q, q * pace, pace];
    let block = 0;
    if (j === 3) block = Math.max(0, 0.8 - Math.floor(q * 10) / 6);
    if (j === 4 || j === 5) {
      [index, step, long] = [1, 'GRID', pace * 2];
      p = (j - 4 + q) / 2;
      b = p * long;
    } else if (j === 6) {
      [index, step, p] = q < 0.5 ? [2, 'ZOOM', q * 2] : [3, 'FOCUS', q * 2 - 1];
      b = p * pace;
      const sharp = clamp(p * 1.3, 0, 1);
      block = q < 0.5 ? Math.floor(closing * 4 + 1) / 4 : 1 - Math.floor(sharp * 8) / 8;
      if (gen.even) block = q < 0.5 ? p : 1 - sharp;
    } else if (j === 9) [index, step] = [4, 'READ'];
    else if (j > 6) [index, step] = [4, this.STEPS[j]];
    else if (j < 3) [index, step] = [0, this.STEPS[j]];
    return {
      n,
      index,
      step,
      p,
      b,
      pace: long,
      spot,
      side,
      sector,
      wide,
      cam: { x: spot.x + x, y: spot.y + y, span, spin: 0 },
      block,
      magnified: wide / span,
      stage,
      j,
      q,
      whole: whole - n * 10,
      steps: this.STEPS,
      word: this.STEPS[j],
      since: [0, 3, 7, 9].includes(j) ? q * pace : 99,
    };
  },

  /* ── the globe ── */

  globe(m, land, gen, box) {
    const { ease, out, mix, hash } = GenShow;
    const world = GenGlobe.world(land, gen.world ?? gen.seed);
    const home = GenGlobe.home(land, gen.world ?? gen.seed);
    const seed = gen.seed + m.n;
    // it slows down as it comes round to the place
    const turned = clamp(m.whole / 1.75, 0, 1);
    const way = hash(seed, 1, 138) < 0.5 ? -1 : 1;
    const lon = home.lon - way * (200 + 60 * hash(seed, 2, 138)) * (1 - turned) ** 2;
    const lat = mix(home.lat > 0 ? 18 : -18, home.lat, ease(turned));
    const dive = clamp(m.whole - 2, 0, 1);
    const r =
      Math.min(box.w, box.h) * 0.4 * (1 + 0.12 * ease(clamp(m.whole - 1, 0, 1))) * 11 ** ease(dive * 0.94);
    return {
      world,
      home,
      view: { lat, lon, r },
      dive,
      landed: out((m.whole - 1.75) * 4),
      late: m.whole - 1.75,
    };
  },

  /* ── the city ── */

  /* from straight above, as the map was, to the side; then round it */
  city(m, land, gen, box, seed) {
    if (gen.play === 'city') return GenWire.city(m, land, gen, box, seed);
    const { ease, mix } = GenShow;
    const model = GenCity.of(land, m.spot, seed);
    const after = m.whole - 7;
    const short = Math.min(box.w, box.h);
    const tip = ease(clamp(after / 0.85, 0, 1));
    const from = (short * model.R) / GenMaps.km(land) / m.cam.span;
    const wide = Math.min(short * 0.6, box.w * 0.34);
    return {
      model,
      after,
      view: {
        turn: Math.sign(m.spot.turn) * (0.55 * tip + 1.25 * Math.max(0, after - 0.4)),
        tilt: mix(Math.PI / 2, 0.52 + 0.1 * Math.sin(after * 1.9), tip),
        size: mix(from, wide * (1 + 0.16 * Math.sin(after * 1.3)), tip),
      },
      rise: clamp((after - 0.12) / 0.8, 0, 1),
      grown: [1, 1, 1],
      rolling: clamp((after - 0.8) / 0.8, 0, 1),
    };
  },

  /* ── the picture, without its lettering ── */

  /* `s`: { gen, state, land, seed, its (the state the map is drawn with) } and `m`; `draw(ctx, box, its, gen)` */
  picture(pen, box, m, s, draw) {
    const { ctx } = pen;
    const { gen, state, land, seed } = s;
    if (m.stage === 'map') return draw(ctx, box, s.its, gen);
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.fillStyle = gen.back;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    const short = Math.min(box.w, box.h);
    const small = short < 200;
    const { onZoom, onTurn, onPixels, onCity } = state.hits;
    const { punch } = gen;
    const closer = onZoom ? 1 + 0.35 * punch * Math.exp(-onZoom[1] / 0.22) : 1;
    let swing = 0;
    if (onTurn) {
      const to = (n) => (GenShow.hash(state.uOwn, n, 93) - 0.5) * punch;
      swing = GenShow.mix(to(onTurn[0] - 1), to(onTurn[0]), GenShow.out(onTurn[1] / 0.4));
    }
    let coarse = 0;
    if (m.stage === 'globe') {
      const { world, view, dive } = this.globe(m, land, gen, box);
      view.r *= closer;
      view.lon += swing * 50;
      GenGlobe.paint(pen, box, world, view, small);
      coarse = Math.ceil(clamp(dive * 1.5 - 0.45, 0, 1) * 6) / 6;
    } else {
      const { model, view, rise, open, grown, rolling, under } = this.city(m, land, gen, box, seed);
      if (under > 0) {
        // still over its map, which fades as the model draws itself
        draw(ctx, box, s.its, gen);
        ctx.fillStyle = gen.back;
        pen.dim(1 - under, () => ctx.fillRect(box.x, box.y, box.w, box.h));
      }
      view.size *= closer;
      view.turn += swing * 1.4;
      const look = new Map();
      this.struck(model, m, s, look);
      const kick = onCity ? 1 + 1.1 * punch * Math.exp(-onCity[1] / 0.16) : 1;
      GenCity.paint(pen, box, model, view, {
        rise,
        open,
        lines: gen.ground === 'lines',
        ways: (gen.play === 'city' || gen.traffic > 0) && {
          grown,
          rolling,
          traffic: gen.traffic,
          flow: state.flow,
          small,
        },
        lift: kick * (1 + 0.12 * state.uBass),
        rings: GenRadar.out(gen, state).filter((k) => k < 1),
        look,
        colours: Array.from({ length: 8 }, (_, i) => GenMaps.colourAt(gen, i / 7)),
        small,
        fewer: gen.traffic > 0 && short < 400,
      });
    }
    ctx.restore();
    if (onPixels) coarse = Math.max(coarse, punch * Math.max(0, 1 - Math.floor(onPixels[1] / 0.07) / 8));
    if (coarse > 0 && gen.focus > 0) GenChange.coarsen(ctx, box, short * 0.055 * gen.focus * coarse ** 1.5);
  },

  /* the buildings that are lit: a few flickering as they are looked at, those the sound picks, the one that's read */
  struck(model, m, { gen, state, seed }, look) {
    const { buildings, tallest } = model;
    if (!buildings.length) return;
    const { hash } = GenShow;
    const { onStrobe, onPick } = state.hits;
    if (onStrobe) {
      const [index, since] = onStrobe;
      const run = 4 + Math.round(14 * gen.punch);
      for (let k = 0; k < run; k++) {
        const age = since - k * 0.02;
        if (age < 0 || age > 0.2 || Math.floor(age / 0.045) % 2) continue;
        look.set(buildings[Math.floor(hash(seed, index * 32 + k, 139) * buildings.length)], 0.8);
      }
    }
    if (onPick) look.set(tallest[onPick[0] % tallest.length], Math.max(0.35, 1 - onPick[1] * 2));
    if (m.j === 9)
      look.set(
        this.read(model, seed, m.n),
        m.q * gen.pace > 0.6 * gen.strobe || Math.floor(m.q * gen.pace * 8) % 2 ? 0.7 : 0
      );
  },
  /* the building that is read: a tall one */
  read: ({ tallest }, seed, n) =>
    tallest[Math.floor(GenShow.hash(seed, n, 140) * Math.min(5, tallest.length))],

  /* ── what's written over it ── */

  over(pen, box, m, s, size) {
    if (m.stage === 'globe') this.onGlobe(pen, box, m, s, size);
    else this.onCity(pen, box, m, s, size);
  },

  /* one or two short lines beside a place, as the callouts are */
  label(pen, map, x, y, site, size, age, hot) {
    if (size === 'little' || !pen.flash(age, 0.7)) return;
    const { ctx } = pen;
    const box = GenCalls.box(pen, map, x, y, site, 'name+height+place', size);
    const each = box.t * 1.08;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(box.x + box.w / 2 > x ? box.x : box.x + box.w, box.y + each / 2);
    pen.outlined(0.07);
    box.lines.forEach((line, j) => {
      let left = box.x;
      for (const [text, name] of line) {
        const w = pen.width(text, box.k) + box.t * GenCalls.PAD * 2;
        if (name) pen.bars([[left, box.y + j * each, w, each]], hot ? pen.accent : pen.ink);
        else pen.back(left, box.y + j * each, w, each);
        pen.text(
          text,
          left + box.t * GenCalls.PAD,
          box.y + j * each + box.t * 0.06,
          box.k,
          name ? pen.paper : pen.ink
        );
        left += w;
      }
    });
  },

  degrees: (lat, lon) => [
    `${Math.abs(lat).toFixed(2)} ${lat < 0 ? 'S' : 'N'}`,
    `${Math.abs(lon).toFixed(2)} ${lon < 0 ? 'W' : 'E'}`,
  ],

  onGlobe(pen, box, m, s, size) {
    const { ctx, t } = pen;
    const { gen, state, land } = s;
    const { hash } = GenShow;
    const { world, view, home, dive, late } = this.globe(m, land, gen, box);
    const eye = GenGlobe.eye(view, box);
    const full = size === 'full';
    // places it passes over, one after the other
    const sites = [];
    const each = Math.max(0.5, gen.pace / 6);
    const beats = m.whole * gen.pace;
    if (m.j < 2 && gen.marks) {
      const dots = GenGlobe.dots(world);
      const count = dots.length / 3;
      const now = Math.floor(beats / each);
      for (let k = Math.max(0, now - (full ? 6 : 2)); k <= now; k++) {
        if (late > 0 && k * each > 1.75 * gen.pace) continue;
        // (of a few tries, the one nearest the middle of what it sees then)
        let best = null;
        for (let i = 0; i < 6; i++) {
          const at = Math.floor(hash(gen.seed + m.n * 7, k * 8 + i, 141) * count) * 3;
          const p = [dots[at], dots[at + 1], dots[at + 2]];
          const seen = eye(...p);
          if (seen[2] > 0.25 && (!best || i < best.i)) best = { i, p, seen };
        }
        if (!best) continue;
        const [x, y] = best.seen;
        const [px, py, pz] = best.p;
        const lat = (Math.asin(py) * 180) / Math.PI;
        const lon = (Math.atan2(px, pz) * 180) / Math.PI;
        sites.push([x, y, 0]);
        const site = {
          name: `SITE ${String(Math.floor(hash(gen.seed, k, 142) * 1000)).padStart(3, '0')}`,
          height: `${Math.round(hash(gen.seed, k, 143) * 900)} M`,
          place: this.degrees(lat, lon),
          right: x > box.x + box.w / 2,
          up: y < box.y + box.h / 2,
          single: k % 2,
        };
        this.label(pen, box, x, y, site, size, beats - k * each);
      }
    }
    const [hx, hy, near] = eye(...GenGlobe.ball(home.lat, home.lon));
    const out = GenRadar.out(gen, state);
    if (GenRadar.on(gen, state) && near > 0) {
      GenRadar.rings(pen, out, (k) => GenGlobe.circle(eye, home, k * 34));
      GenRadar.marks(pen, out, [[hx, hy, 0], ...sites.map(([x, y]) => [x, y, Math.min(1, Math.hypot(x - hx, y - hy) / view.r / 0.56)])], t * 0.2); // prettier-ignore
    }
    if (late <= 0) {
      if (size !== 'little') this.caption(pen, box, 'SEARCH', size);
      return;
    }
    // locked on: lines across, brackets closing on the region
    const age = late * gen.pace;
    const wide = Math.min(box.w, box.h) * 0.1 * 5 ** (dive * 0.9);
    const r = wide * (1 + 2.4 * (1 - GenShow.out(age / 0.9)));
    if (size !== 'little') {
      pen.dashes(box.x, hy, hx - r, hy);
      pen.dashes(hx + r, hy, box.x + box.w, hy);
      pen.dashes(hx, box.y, hx, hy - r);
      pen.dashes(hx, hy + r, hx, box.y + box.h);
    }
    ctx.beginPath();
    for (const [a, b] of [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ]) {
      // prettier-ignore
      ctx.moveTo(hx + a * r, hy + b * r * 0.5);
      ctx.lineTo(hx + a * r, hy + b * r);
      ctx.lineTo(hx + a * r * 0.5, hy + b * r);
    }
    pen.stroke(0.24, pen.accent);
    if (pen.flash(age, 1) && dive < 0.5 && age < 1.6)
      pen.dim(0.35, () => pen.bars([[hx - r, hy - r, r * 2, r * 2]], pen.accent));
    const site = {
      name: s.title,
      height: 'TARGET',
      place: this.degrees(home.lat, home.lon),
      right: true,
      up: false,
    };
    if (dive < 0.6) this.label(pen, box, hx + r, hy + r * 0.6, site, size, age - 0.4, true);
    this.caption(
      pen,
      box,
      dive > 0 ? `X${(view.r / Math.min(box.w, box.h) / 0.45).toFixed(1)}` : 'LOCK',
      size
    );
  },

  onCity(pen, box, m, s, size) {
    const { ctx, t } = pen;
    const { gen, state, land, seed } = s;
    const full = size === 'full';
    const { model, view, after, rolling, rise } = this.city(m, land, gen, box, seed);
    const sunk = rise < 1 && after > 1; // (going down again)
    const eye = GenCity.eye(view, box);
    const line = (points) => {
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    };
    // the edge of the disc, with degrees
    line(GenCity.ring(model, eye, 1.03));
    pen.stroke(0.1);
    ctx.beginPath();
    for (let i = 0; i < 72 && size !== 'little'; i++) {
      const a = (i * Math.PI) / 36;
      const far = i % 18 === 0 ? 1.14 : i % 6 === 0 ? 1.1 : 1.065;
      const [p, q] = [1.03, far].map((k) => eye(Math.sin(a) * k, Math.cos(a) * k, 0));
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(q[0], q[1]);
    }
    pen.stroke(0.08);
    if (full)
      ['N', 'E', 'S', 'W'].forEach((name, i) => {
        const [x, y] = eye(Math.sin((i * Math.PI) / 2) * 1.22, Math.cos((i * Math.PI) / 2) * 1.22, 0);
        pen.text(name, x - t * 0.2, y - t * 0.5, 1.1, i ? pen.ink : pen.accent);
      });
    const out = GenRadar.out(gen, state);
    if (GenRadar.on(gen, state)) GenRadar.rings(pen, out, (k) => GenCity.ring(model, eye, k));
    // callouts on the tallest buildings, or on summits
    const marks = model.buildings.length
      ? model.tallest.slice(0, full ? 5 : 2).map((one, i) => ({
          at: [one.x, one.y, one.z + one.high],
          height: `${one.guessed ? '~' : ''}${Math.round(one.metres)} M`,
          name: (one.name || `BLDG ${String(((seed + i * 37) % 90) + 10)}`).toUpperCase(),
        }))
      : this.peaks(model, land, m.spot).map(({ x, y, peak }) => ({
          at: [x, y, model.ground(x, y)],
          height: `${peak.metres} M`,
          name: peak.name || 'SUMMIT',
        }));
    const beats = (after - 1) * gen.pace;
    const reading = m.j === 9;
    marks.forEach(({ at, height, name }, i) => {
      const age = beats - i * Math.max(0.5, gen.pace / 5);
      if (age < 0 || reading || !gen.marks || sunk) return;
      const [x, y] = eye(...at);
      const [px, py] = [at[0], at[1]].map((v) => (v * model.R) / GenMaps.km(land)); // prettier-ignore
      const place = land.real ? Places.coordinates(land, m.spot.x + px, m.spot.y + py) : ['', ''];
      const site = {
        name,
        height,
        place,
        right: x > box.x + box.w / 2,
        up: true,
        single: i % 2 || !land.real,
      };
      pen.dot(x, y, t * 0.16, pen.accent);
      this.label(pen, box, x, y - t * 0.2, site, size, age);
    });
    if (gen.traffic > 0 && rolling > 0.5 && !reading && gen.marks && full)
      this.trains(pen, box, model, eye, state);
    if (reading && model.buildings.length) {
      const one = this.read(model, seed, m.n);
      // a level that runs up it
      const k = (m.q * gen.pace) % 1;
      const level = one.z + one.high * k;
      const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1], [1, 1]].map(([a, b]) => eye(one.x + one.ux * a * one.wide * 1.5 - one.uy * b * one.deep * 1.5, one.y + one.uy * a * one.wide * 1.5 + one.ux * b * one.deep * 1.5, level)); // prettier-ignore
      line(corners);
      pen.stroke(0.16, pen.accent);
      const [x, y] = eye(one.x, one.y, one.z + one.high);
      const site = {
        name: (one.name || s.spot.name || s.title).toUpperCase(),
        height: `${Math.round(one.metres)} M`,
        place: ['', ''],
        single: true,
      };
      site.right = x > box.x + box.w / 2;
      site.up = true;
      if (full) GenShow.windows(pen, box, s, () => [x, y]);
      else this.label(pen, box, x, y, site, size, m.q * gen.pace, true);
    } else if (reading && full) GenShow.windows(pen, box, s, () => eye(0, 0, model.ground(0, 0)));
    const turned = ((((view.turn * 180) / Math.PI) % 360) + 360) % 360;
    if (!reading || size !== 'full')
      this.caption(
        pen,
        box,
        m.j === 7 ? m.word : `${String(Math.round(turned) % 360).padStart(3, '0')} DEG`,
        size
      );
  },

  /* trains followed by a callout */
  trains(pen, box, model, eye, state) {
    const list = GenTraffic.trains(GenTraffic.routes(model), state.flow).slice(0, 2);
    for (const { route, number, head, aside } of list) {
      const [x, y] = eye(...GenTraffic.along(route, head, aside));
      const end = Math.min(head, route.long - head) / GenTraffic.PACE / 1.5; // beats from either end
      const site = { name: `TRAIN ${number}`, height: '54 KM/H', place: ['', ''], single: true };
      site.right = x < box.x + box.w * 0.7;
      site.up = false;
      if (end > 0) this.label(pen, box, x, y, site, 'full', end);
    }
  },

  /* summits inside the model */
  peaks(model, land, spot) {
    const scale = GenMaps.km(land) / model.R;
    const list = [];
    for (const peak of [
      ...(spot.name ? [] : [{ ...spot, metres: GenMaps.metres(land, GenMaps.height(land, spot.x, spot.y)) }]),
      ...land.peaks,
    ]) {
      // prettier-ignore
      const x = GenMaps.wrap(peak.x - spot.x, land) * scale;
      const y = GenMaps.wrap(peak.y - spot.y, land) * scale;
      if (Math.hypot(x, y) < 0.9) list.push({ x, y, peak });
    }
    return list.slice(0, 5);
  },

  /* the big word in the corner */
  caption(pen, map, text, size) {
    const { t } = pen;
    const full = size === 'full';
    const k = full ? 3.2 : size === 'some' ? 2 : 1.4;
    const x = map.x + t * (full ? 1 : 0.4);
    const y = map.y + map.h - t * (k + (full ? 0.8 : 0.3));
    pen.back(x - t * 0.3, y, pen.width(text, k) + t * 0.6, t * k);
    pen.text(text, x, y, k, pen.accent);
  },
};
