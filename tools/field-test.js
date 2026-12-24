/* field-test.js: the endless scroll's Targeting look (genfield, gentargets, genwar, gengreebles, panels/field.js): what's on the
 * map, corner windows, WAR and the greeble frame. No clips.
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
  await page.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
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
      GenGreebles.plans.clear();
      delete GenMaps.land(make()).field;
    };
    const out = { repeat: [], same: [], old: [] };
    const war = { war: true, fire: 'beat', missiles: 1, windows: 0.9 };

    // the same picture whichever way the playhead comes to it, with nothing kept
    for (const [name, gen] of Object.entries({
      mono: make({ windows: 0.9 }),
      war: make(war),
      fly: make({ ...war, map: 'flight' }),
    })) {
      for (let t = 26; t < 31; t += 0.5) draw(gen, t);
      const played = draw(gen, 31.2);
      forget();
      if (draw(gen, 31.2) !== played) out.repeat.push(name);
    }

    // every setting shows
    const plain = make({ windows: 0.9 });
    const first = draw(plain, 24);
    const settings = { planes: 30, boats: 0, bases: 0, towns: 2, roads: false, windows: 0, targets: 'sites', greebles: false, greebleSize: 0.8, greebleSeed: 2, war: true }; // prettier-ignore
    for (const [key, value] of Object.entries(settings))
      if (draw(make({ windows: 0.9, [key]: value }), 24) === first) out.same.push(key);
    // …and none of them in what older recipes draw
    const older = draw(make({ hud: 'displays' }), 24);
    for (const [key, value] of Object.entries({ ...settings, sides: null }))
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
    for (let t = 20; t < 60; t += 1.7) {
      draw(make({ windows: 1 }), t);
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

    // the frame: every piece inside the band, and none of them on another
    out.frames = [];
    for (const [w, h] of [[1920, 1080], [480, 270], [270, 480], [160, 90]]) // prettier-ignore
      for (const size of [0, 0.3, 1])
        for (const seed of [1, 2, 3]) {
          const edge = GenGreebles.thick({ greebles: true, greebleSize: size }, Math.min(w, h));
          const plan = GenGreebles.plan(w, h, edge, seed);
          const all = [plan.wave, plan.codes, plan.bars, ...plan.parts];
          const inBand = ({ x, y, w: a, h: b }) => x >= 0 && y >= 0 && x + a <= w + 0.01 && y + b <= h + 0.01 && (x + a <= edge + 0.01 || x >= w - edge - 0.01 || y + b <= edge + 0.01 || y >= h - edge - 0.01); // prettier-ignore
          const meet = (p, q) => p.x + 0.01 < q.x + q.w && q.x + 0.01 < p.x + p.w && p.y + 0.01 < q.y + q.h && q.y + 0.01 < p.y + p.h; // prettier-ignore
          if (!all.every(inBand) || all.some((p, i) => all.slice(i + 1).some((q) => meet(p, q)))) out.frames.push([w, h, size, seed].join()); // prettier-ignore
        }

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
    out.ms = [ms(make({ hud: 'displays' })), ms(make({})), ms(make(war))].map(Math.round);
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
  check(got.added, 'a higher count only adds to what was there');
  check(!got.aground && !got.sunk, `boats on water, bases on land (${got.aground}, ${got.sunk})`);
  check(
    got.roads > 8 && got.wetRoad < 0.03,
    `roads join them, on land (${got.roads}, ${got.wetRoad.toFixed(3)})`
  );
  check(
    !got.frames.length,
    `the frame's pieces fit in it without overlapping (${got.frames.join(' ') || 'all'})`
  );
  check(got.real > 20, `a real place has them too (${got.real})`);
  check(got.sides, 'the colours belong to one recipe, and are mended');
  console.log(`  a frame at 960 × 540: displays ${got.ms[0]} ms, targeting ${got.ms[1]}, war ${got.ms[2]}`);

  // the panel
  await page.keyboard.press('8');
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
  const seed = (await gen()).greebleSeed;
  await fold('greebles').locator('.die').click();
  const set = await gen();
  check(set.war && set.sides.length === 4 && set.sides[1].boats === 12 && set.sides[0].boats === 4, 'the panel: war, a colour more, its counts'); // prettier-ignore
  check(set.stayFrom === 9 && set.stayTo === 9, 'the shortest stay moves the longest along');
  check(set.greebleSeed !== seed && set.seed === (await gen()).seed, 'the die rolls the frame alone');
  await page.evaluate(() => Project.undo());
  check(
    (await gen()).greebleSeed === seed && (await gen()).sides.length === 4,
    'undo takes back the roll alone'
  );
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
