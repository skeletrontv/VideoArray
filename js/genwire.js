/* genwire.js: the wireframe city as a live source of its own (gen.play 'city'): a town rising out of its map, its roads
 * and train lines drawing themselves, then its buildings, then its traffic, circled until the next one.
 *
 * Defines: GEN_STARTS, GEN_GROUNDS, GenWire
 *
 * A cycle is eight STEPS of `gen.pace` beats. `moment` gives what GenShow.moment does (with `stage` 'map' while it is
 * still the map from above, then 'city'), so GenShow.scene draws it, its displays and its transitions; `city` gives
 * GenJourney.picture and onCity the model and how much of it is there. With gen.start 'city' there is no map: the ground
 * draws itself instead. Linked to a map (gen.led, GenLink), a cycle begins when that map picks a place, and it keeps
 * circling it until the next.
 */
'use strict';

const GEN_STARTS = { map: 'Its map', city: 'Nothing' };
const GEN_GROUNDS = { lines: 'Contours', net: 'Net' };

const GenWire = {
  STEPS: ['MAP', 'ROADS', 'LINES', 'BUILD', 'TRAFFIC', 'ORBIT', 'DATA', 'CIRCLE'],
  STAGES: { 0: 'map', 1: 'city' },

  /* the places it may pick: where people live; on a land without towns, gentle ground */
  among(land) {
    if (land.lines) return GenJourney.among(land);
    if (land.gentle) return land.gentle;
    const found = [];
    const S = 40;
    const each = 0.25 / GenMaps.km(land); // 250 m
    for (let j = 0; j < S; j++)
      for (let i = 0; i < S; i++) {
        const [x, y] = [(i + 0.5) / S, (j + 0.5) / S];
        if (land.real && Math.min(x, y, 1 - x, 1 - y) < 0.08) continue;
        const h = GenMaps.height(land, x, y);
        if (GenMaps.wet(land, x, y, h)) continue;
        const up = (a, b) => Math.abs(GenMaps.metres(land, GenMaps.height(land, x + a, y + b)) - GenMaps.metres(land, h)); // prettier-ignore
        found.push({ x, y, h, name: '', steep: up(each, 0) + up(-each, 0) + up(0, each) + up(0, -each) });
      }
    found.sort((a, b) => a.steep - b.steep);
    const out = [];
    for (const one of found) {
      if (out.length >= 9) break;
      if (out.every((other) => GenMaps.apart(one, other, land) > 0.12)) out.push(one);
    }
    return (land.gentle = out.length > 2 ? out : land.peaks);
  },

  /* GenShow.moment's answer (and `stage`, `whole`; `j` as a journey's step: 3 map, 7 build, 8 circle, 9 data) */
  moment(land, seed, flow, pace, wide, close, square, aspect = [1, 1], gen = {}) {
    const { ease } = GenShow;
    let whole = Math.max(0, flow) / pace;
    let n = Math.floor(whole / 8);
    whole -= n * 8;
    if (gen.led) {
      n = gen.led.n;
      whole = Math.max(0, gen.led.into + flow - gen.led.flow) / pace;
    }
    const at = Math.min(7, Math.floor(whole));
    const q = whole % 1;
    const side = square * wide;
    const reach = aspect.map((a) => Math.min(0.5, (wide * a) / 2));
    const spot = GenShow.target(land, seed, n, close, side, reach, this.among(land), gen);
    const map = gen.start !== 'city';
    const stage = at === 0 && map ? 'map' : 'city';
    // down over it, until the model's disc fills the picture
    const { R } = GenCity.of(land, spot, seed, true);
    const near = Math.min(wide * 0.8, Math.max((2.5 * R) / GenMaps.km(land), wide * 0.04));
    const down = stage === 'map' ? ease(clamp(q * 1.25, 0, 1)) : 1;
    const span = wide * (near / wide) ** down;
    let [x, y] = [0, 0];
    if (land.real) {
      // (not past the edges of a real place until it is close)
      const [rx, ry] = aspect.map((a) => Math.min(0.5, (span * a) / 2));
      x = (clamp(spot.x, rx, 1 - rx) - spot.x) * (1 - down);
      y = (clamp(spot.y, ry, 1 - ry) - spot.y) * (1 - down);
    }
    const reading = at === 6;
    const [index, step] = reading ? [4, 'READ'] : stage === 'map' ? [2, 'ZOOM'] : [4, this.STEPS[at]];
    return {
      n,
      index,
      step,
      p: q,
      b: q * pace,
      pace,
      spot,
      side,
      sector: { x: 0, y: 0 },
      wide,
      cam: { x: spot.x + x, y: spot.y + y, span, spin: 0 },
      block: stage === 'map' ? Math.max(0, 0.6 - Math.floor(q * 12) / 5) : 0,
      magnified: wide / span,
      stage,
      j: stage === 'map' ? 3 : reading ? 9 : at < 4 ? 7 : 8,
      q,
      whole,
      steps: this.STEPS,
      word: this.STEPS[at],
      since: [0, 4, 6].includes(at) ? q * pace : 99,
    };
  },

  /* the model at a moment: GenJourney.city's answer, and `open`, `grown`, `rolling` (GenCity.paint, GenTraffic.paint),
     `under`: how much of the map still shows below it */
  city(m, land, gen, box, seed) {
    const { ease, mix } = GenShow;
    const model = GenCity.of(land, m.spot, seed, true);
    const { whole } = m;
    const map = gen.start !== 'city';
    const short = Math.min(box.w, box.h);
    const tip = ease(clamp((whole - (map ? 1.2 : 0.2)) / 1.6, 0, 1));
    const from = (short * model.R) / GenMaps.km(land) / m.cam.span;
    const wide = Math.min(short * 0.6, box.w * 0.34);
    const round = Math.max(0, whole - 1.8);
    const to = (start, long) => clamp((whole - start) / long, 0, 1);
    // (the buildings go down again before the next place, unless a map says when that is)
    const down = gen.led ? 1 : 1 - ease(clamp((whole - 7.55) / 0.4, 0, 1));
    return {
      model,
      after: whole - 3.2, // the callouts come one beat's step after this
      view: {
        turn: (Math.sign(m.spot.turn) || 1) * (0.55 * tip + 0.6 * round),
        tilt: mix(Math.PI / 2, 0.5 + 0.12 * Math.sin(round * 0.9), tip),
        size: mix(from, wide * (1 + 0.16 * Math.sin(round * 0.8)), tip),
      },
      open: map ? 1 : to(0, 0.8),
      grown: [ease(to(map ? 1 : 0.5, 1)), to(1.4, 1.1), ease(to(2, 0.9))],
      rise: ease(to(2.9, 1.1)) * down,
      rolling: to(2.6, 1.8),
      under: map ? 1 - to(1, 0.45) : 0,
    };
  },
};
