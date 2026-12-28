/* field-test.js: the endless scroll's Targeting look (genfield, gentargets, genwar, panels/field.js): what's on the
 * map, corner windows and WAR. No clips.
 *
 * Run: node tools/field-test.js
 */
'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

(async () => {
  let failed = 0;
  const check = (ok, what) => {
    console.log(`${ok ? '✓' : '✗'} ${what}`);
    if (!ok) failed++;
  };
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1400 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href + '#continue');
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);

  const got = await page.evaluate(async () => {
    const W = 960;
    const H = 540;
    const make = (settings) =>
      Generators.normalise([{ ...Generators.defaults(), ...GEN_LOOK_BASE, ...GEN_LOOKS.strip[1], seed: 5, vary: 'same', ...settings }])[0]; // prettier-ignore
    await Generators.settle({ ...Project.data, generators: [make({ id: 'x' })], cells: [{ source: { kind: 'gen', id: 'x' } }] }); // prettier-ignore
    const canvas = new OffscreenCanvas(W, H);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    // → the picture's hash, and what it was drawn from
    let frame = null;
    const { frame: before } = GenField;
    GenField.frame = function (...all) {
      return (frame = before.apply(this, all));
    };
    const draw = (gen, t, w = W, h = H) => {
      ctx.clearRect(0, 0, W, H);
      Generators.drawn = '';
      frame = null;
      Generators.paint(ctx, { x: 0, y: 0, w, h }, gen, Project.data, t, { t, cell: null });
      const { data } = ctx.getImageData(0, 0, w, h);
      let hash = 0;
      for (let i = 0; i < data.length; i += 4)
        hash = (hash * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) >>> 0;
      return hash;
    };
    const forget = () => {
      GenTargets.timings.clear();
      delete GenMaps.land(make()).field;
    };
    const out = { repeat: [], same: [], old: [] };
    const war = { war: true, fire: 'beat', missiles: 1, windows: 0.9 };

    // the same picture whichever way the playhead comes to it, with nothing kept
    for (const [name, gen] of Object.entries({
      mono: make({ windows: 0.9 }),
      war: make(war),
      fly: make({ ...war, map: 'flight', nukes: 1 }),
      nukes: make({ ...war, nukes: 1 }),
    })) {
      for (let t = 26; t < 31; t += 0.5) draw(gen, t);
      const played = draw(gen, 31.2);
      forget();
      if (draw(gen, 31.2) !== played) out.repeat.push(name);
    }

    // every setting shows
    const plain = make({ windows: 0.9 });
    const first = draw(plain, 24);
    const settings = { planes: 30, boats: 0, bases: 0, towns: 2, roads: false, windows: 0, targets: 'sites', war: true }; // prettier-ignore
    for (const [key, value] of Object.entries(settings))
      if (draw(make({ windows: 0.9, [key]: value }), 24) === first) out.same.push(key);
    if (draw(make({ ...war, contrail: 1 }), 24) === draw(make({ ...war, contrail: 6 }), 24))
      out.same.push('contrail');
    if (draw(make({ ...war, nukes: 1 }), 40) === draw(make(war), 40)) out.same.push('nukes');
    if (draw(make({ ...war, nukes: 1, crater: 10 }), 40) === draw(make({ ...war, nukes: 1, crater: 60 }), 40)) out.same.push('crater'); // prettier-ignore
    // …and none of them in what older recipes draw
    const older = draw(make({ hud: 'displays' }), 24);
    for (const [key, value] of Object.entries({
      ...settings,
      sides: null,
      contrail: 1,
      nukes: 1,
      crater: 20,
    }))
      if (draw(make({ hud: 'displays', [key]: value }), 24) !== older) out.old.push(key);
    out.default = Generators.normalise([{ id: 'a', style: 'maps', play: 'scroll' }])[0].hud;

    // windows: how many are up, how long they stay, and that what they show is in the picture
    out.windows = {};
    for (const windows of [0, 0.1, 0.35, 1]) {
      const gen = make({ windows, stayFrom: 2, stayTo: 6 });
      draw(gen, 10);
      const f = frame;
      const zero = f.T - 10;
      const list = [];
      for (let t = 10; t < 310; t += 0.5) {
        f.T = zero + t;
        list.push(windows ? GenTargets.timing(f).filter((one) => one.from <= f.T && one.to > f.T) : []);
      }
      const all = [...new Set(list.flat())];
      const stays = all.map((one) => one.to - one.from);
      out.windows[windows] = {
        mean: list.reduce((sum, { length }) => sum + length, 0) / list.length,
        most: Math.max(...list.map(({ length }) => length)),
        clash: list.some((up) => new Set(up.map((one) => one.corner)).size < up.length),
        shortest: Math.min(...stays),
        longest: Math.max(...stays),
      };
    }
    let lost = 0;
    let twice = 0;
    let shown = 0;
    for (let t = 20; t < 70; t += 1.1) {
      draw(make(t < 40 ? { windows: 1 } : { windows: 1, stayFrom: 1, stayTo: 12, seed: 8 }), t);
      const up = GenTargets.up(frame);
      const boxes = GenTargets.boxes(frame);
      for (const one of up) {
        shown++;
        if (one.to < frame.T) continue; // (on its way out)
        const at = GenField.where(frame, one.target, frame.T);
        if (!at.inside || boxes.some((b) => at.x > b.x && at.x < b.x + b.w && at.y > b.y && at.y < b.y + b.h)) lost++; // prettier-ignore
      }
      if (new Set(up.map(({ target }) => target.id)).size < up.length) twice++;
    }
    Object.assign(out, { lost, twice, shown });

    // war: never at their own colour; what is hit is out, then back
    let own = 0;
    let missiles = 0;
    let wasDown = 0;
    let late = 0;
    for (const sides of [3, 5]) {
      const colours = GenField.COLOURS.slice(0, sides).map((colour) => ({ colour, planes: 6, boats: 4, bases: 4 })); // prettier-ignore
      for (let t = 20; t < 40; t += 1.3) {
        draw(make({ ...war, sides: colours }), t);
        const { flying, down } = GenWar.at(frame);
        missiles += flying.length;
        own += flying.filter(({ a, b }) => a.unit.side === b.unit.side || a.unit.side < 0).length;
        wasDown += down.size;
        late += [...down.values()].filter((since) => since > 8 / frame.rate).length;
      }
    }
    draw(make({ ...war, wreck: 0 }), 30);
    Object.assign(out, { own, missiles, wasDown, late, stay: GenWar.at(frame).down.size });

    // nukes: on land, never on their own, from a bomber that's there; what stood below is gone, then back
    const nukes = { count: 0, wet: 0, own: 0, lost: 0, hit: 0, back: 0, shot: 0, off: 0 };
    const bombed = make({ ...war, nukes: 1, crater: 10 });
    draw(make(war), 24);
    nukes.off = GenNukes.at(frame).length;
    const drops = new Set();
    for (let t = 20; t < 140; t += 2.5) {
      draw(bombed, t);
      const f = frame;
      const all = GenNukes.at(f);
      for (const { b, to, miss } of GenWar.at(f).flying)
        if (!miss && GenNukes.busy(f, b.unit, to, to + 8 / f.rate)) nukes.shot++;
      for (const one of all) {
        if (drops.has(one)) continue;
        drops.add(one);
        nukes.count++;
        if (GenMaps.wet(f.land, one.x, one.y)) nukes.wet++;
        if (Math.hypot(...one.unit.at(one.out).map((v, i) => v - one.from[i])) > 1e-9) nukes.lost++;
        for (const unit of f.world.units.filter(({ kind }) => kind === 'base' || kind === 'town')) {
          if (!GenNukes.gone(f, unit, one.hit + 1, [one])) continue;
          if (unit.side === one.unit.side) nukes.own++;
          nukes.hit++;
          if (GenNukes.gone(f, unit, one.hit - 0.1, [one]) || GenNukes.gone(f, unit, one.hit + 10, [one])) nukes.back++; // prettier-ignore
        }
      }
    }
    out.nukes = nukes;

    // a missile's trail: fixed to the land, ending at its target; every part gone after gen.trail seconds
    out.trail = { most: 0, off: 0, moved: 0, count: 0, stays: [] };
    for (const contrail of [0.5, 10]) {
      const gen = make({ ...war, windows: 0, contrail });
      draw(gen, 30);
      const f = frame;
      const { flying } = GenWar.at(f);
      out.trail.stays.push(Math.max(...flying.map((one) => f.T - one.to)));
      const flown = flying.filter((one) => f.T > one.from + 0.5 && one.been);
      const was = flown.map((one) => JSON.stringify(one.been.filter(Boolean).slice(0, 3)));
      const here = GenField.put(f, f.look(f.T), 0.5, 0.5, 0, 0);
      const spots = flown.map((one) => GenField.put(f, f.look(f.T), ...GenWar.place(f, one, one.from + 0.3).slice(0, 2), one.a.i, one.a.j)); // prettier-ignore
      draw(gen, 30.4);
      const later = GenField.put(frame, frame.look(frame.T), 0.5, 0.5, 0, 0);
      flown.forEach((one, i) => {
        out.trail.count++;
        if (JSON.stringify(one.been.filter(Boolean).slice(0, 3)) !== was[i]) out.trail.moved++;
        const at = GenField.put(frame, frame.look(frame.T), ...GenWar.place(frame, one, one.from + 0.3).slice(0, 2), one.a.i, one.a.j); // prettier-ignore
        const far = Math.hypot(
          at.x - spots[i].x - (later.x - here.x),
          at.y - spots[i].y - (later.y - here.y)
        );
        out.trail.most = Math.max(out.trail.most, far);
        if (one.miss) return;
        const [x, y] = GenWar.place(frame, one, one.to);
        const [u, v] = one.b.unit.at(one.to);
        if (Math.hypot(x - u - one.b.i + one.a.i, y - v - one.b.j + one.a.j) > 1e-6) out.trail.off++;
      });
    }

    // counts: more only adds to what was there; boats on water, bases and roads on land
    const land = GenMaps.land(make());
    const few = GenField.world(land, make({ planes: 4, boats: 4 })).units.map((unit) => unit.at(9).join());
    const many = new Set(GenField.world(land, make({ planes: 20, boats: 9 })).units.map((unit) => unit.at(9).join())); // prettier-ignore
    out.added = few.every((one) => many.has(one));
    const world = GenField.world(land, make({ boats: 20, bases: 20 }));
    const wet = ([x, y]) => GenMaps.wet(land, x, y);
    out.aground = world.units.filter(({ kind, at }) => kind === 'boat' && [0, 7, 19, 33].some((T) => !wet(at(T)))).length; // prettier-ignore
    out.sunk = world.units.filter(({ kind, at }) => kind === 'base' && wet(at(0))).length;
    out.roads = world.roads.length;
    const points = world.roads.flatMap((road) => road.points);
    out.wetRoad = points.filter(wet).length / points.length;

    // small and upright cells, real places, other maps
    for (const [name, gen, w, h] of [
      ['small', make(war), 240, 135],
      ['upright', make(war), 304, 540],
      ['slices', make({ ...war, map: 'slices' }), W, H],
      ['down', make({ ...war, scroll: 'down' }), W, H],
      ['mountains', make({ ...war, land: 'mountains' }), W, H],
    ])
      if (draw(gen, 24, w, h) === draw(gen, 25, w, h) || !frame) out.same.push(name);
    const real = make({ ...war, land: 'montreal' });
    await Places.ready([real]);
    draw(real, 24);
    out.real = frame.world.units.length;
    GenField.frame = before;

    const ms = (gen) => {
      const from = performance.now();
      for (let i = 0; i < 10; i++) draw(gen, 40 + i / 30);
      return (performance.now() - from) / 10;
    };
    out.ms = [ms(make({ hud: 'displays' })), ms(make({})), ms(make(war)), ms(make({ ...war, nukes: 1 }))].map(
      Math.round
    );
    // sides never shared, and mended
    const [a, b] = Generators.normalise([{ id: 'a' }, { id: 'b' }]);
    out.sides = a.sides !== b.sides && a.sides[0] !== b.sides[0] && Generators.normalise([{ id: 'a', sides: [{ colour: 'x', planes: 500 }, null, {}] }])[0].sides.map((side) => side.planes).join() === '99,5'; // prettier-ignore
    return out;
  });
  const { windows } = got;
  check(!got.repeat.length, `the same picture after a jump as while playing (${got.repeat.join() || 'all'})`);
  check(!got.same.length, `every setting and shape of cell shows (${got.same.join() || 'all'})`);
  check(
    got.default === 'displays' && !got.old.length,
    `older endless scrolls draw as before (${got.old.join() || 'all'})`
  );
  const means = Object.values(windows).map(({ mean }) => mean.toFixed(1));
  check(windows[0].mean === 0 && windows[0.1].mean > 0.3 && windows[0.1].mean < 1.1 && windows[0.1].most <= 2, `a low frequency: one window, two at most (${means.join(', ')})`); // prettier-ignore
  check(
    windows[1].mean > 2.8 && windows[1].most === 4,
    `the highest: nearly always all four (${windows[1].mean.toFixed(1)})`
  );
  check(
    Object.values(windows).every(({ clash }) => !clash),
    'never two windows in one corner'
  );
  check(
    [0.1, 0.35, 1].every((k) => windows[k].shortest >= 2 && windows[k].longest <= 6),
    'each stays as long as set'
  );
  check(got.shown > 40 && !got.lost && !got.twice, `what they point at is in the picture, clear of them, each its own (${got.shown}, ${got.lost}, ${got.twice})`); // prettier-ignore
  check(got.missiles > 40 && !got.own, `missiles only between colours (${got.missiles})`);
  check(
    got.wasDown > 5 && !got.late && !got.stay,
    `what is hit is out for as long as set (${got.wasDown}, ${got.late}, ${got.stay})`
  );
  const { nukes } = got;
  check(!nukes.off && nukes.count > 10 && !nukes.wet && !nukes.lost && !nukes.shot, `bombers drop nukes on land, none unless asked (${JSON.stringify(nukes)})`); // prettier-ignore
  check(nukes.hit > 2 && !nukes.own && !nukes.back, `what stands in a crater is gone, then back; never their own (${nukes.hit})`); // prettier-ignore
  const { trail } = got;
  check(
    trail.count > 5 && !trail.moved && trail.most < 0.01 && !trail.off,
    `a missile's trail stays on the land, and it meets its target (${trail.count}, ${trail.most.toFixed(4)} px, ${trail.off})`
  );
  check(trail.stays[0] < 0.9 && trail.stays[1] > 3 && trail.stays[1] < 10, `trails last as long as set (${trail.stays.map((s) => s.toFixed(1)).join(', ')})`); // prettier-ignore
  check(got.added, 'a higher count only adds to what was there');
  check(!got.aground && !got.sunk, `boats on water, bases on land (${got.aground}, ${got.sunk})`);
  check(
    got.roads > 8 && got.wetRoad < 0.03,
    `roads join them, on land (${got.roads}, ${got.wetRoad.toFixed(3)})`
  );
  check(got.real > 20, `a real place has them too (${got.real})`);
  check(got.sides, 'the colours belong to one recipe, and are mended');
  console.log(
    `  a frame at 960 × 540: displays ${got.ms[0]} ms, targeting ${got.ms[1]}, war ${got.ms[2]}, nukes ${got.ms[3]}`
  );

  // the panel
  await page.keyboard.press('3');
  await page.evaluate(() => {
    UI.addLive();
    UI.applyLiveLook('strip');
  });
  const gen = () => page.evaluate(() => structuredClone(UI.liveGen()));
  const fold = (key) => page.locator(`[data-key="live-${key}"]`);
  await fold('war').getByRole('button', { name: 'On', exact: true }).click();
  await fold('war').getByRole('button', { name: '+ Add a colour' }).click();
  await fold('war').locator('.side-row input[type=number]').nth(4).fill('12');
  await page.keyboard.press('Tab');
  await fold('windows').locator('input[type=number]').first().fill('9');
  await page.keyboard.press('Tab');
  const set = await gen();
  check(set.war && set.sides.length === 4 && set.sides[1].boats === 12 && set.sides[0].boats === 4, 'the panel: war, a colour more, its counts'); // prettier-ignore
  check(set.stayFrom === 9 && set.stayTo === 9, 'the shortest stay moves the longest along');
  await page.waitForTimeout(900); // (edits closer together are one step)
  await fold('windows').locator('input[type=number]').last().fill('20');
  await page.keyboard.press('Tab');
  await page.evaluate(() => Project.undo());
  const back = await gen();
  check(back.stayTo === 9 && back.sides.length === 4, 'undo takes back one change and keeps the colours');
  await fold('war').locator('.take-out').nth(0).click();
  check(
    (await gen()).sides.length === 3 && (await fold('war').locator('.side-row').count()) === 4,
    'a colour taken out'
  );
  const seen = (text) => page.locator('#right .row-label:visible', { hasText: text }).count();
  check(!(await seen(/^Lettering$/)) && !(await seen(/^Step beats$/)) && !(await seen(/^Displays$/)) && !(await seen(/^Title$/)) && (await seen(/^Strobe$/)) === 1, "the displays' rows are hidden"); // prettier-ignore
  check(!errors.length, `no errors (${errors.join(' | ') || 'none'})`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
