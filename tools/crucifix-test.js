/* Crucifix test: on a cross of screens each shows its own part whatever the gaps, elsewhere it's one whole figure; every design
 * and finish draws, the same each time; what hears which band; nothing moves with the sound when there is none; the wall
 * plans' gaps; the other styles draw as before after one; the panels show the right controls. No clips.
 *
 * node tools/crucifix-test.js (npm test runs it)
 */
const { chromium } = require('playwright');
const path = require('path');

let failed = 0;
const check = (ok, what, more) => {
  console.log(`${ok ? 'ok ' : 'NOT OK'} ${what}`);
  if (!ok) {
    failed++;
    if (more !== undefined) console.log('      ', JSON.stringify(more).slice(0, 1200));
  }
};

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error' || /^Live source|^No crucifix|GL_INVALID/.test(text)) errors.push(text);
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '#continue');
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);

  const early = await page.evaluate(async () => {
    window.recipe = (more, look = 'crucifixxray') =>
      Generators.normalise([
        { ...Generators.defaults(), ...GEN_LOOK_BASE, ...GEN_LOOKS[look][1], seed: 77, id: 'test', ...more },
      ])[0];
    window.shot = (gen, time, w = 192, h = 108) => {
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      Generators.drawn = '';
      Generators.paint(ctx, { x: 0, y: 0, w, h }, gen, Project.data, time, { t: time });
      const { data } = ctx.getImageData(0, 0, w, h);
      let hash = 0;
      const lit = (x0, y0, x1, y1) => {
        let count = 0;
        for (let y = Math.round(y0); y < Math.round(y1); y++)
          for (let x = Math.round(x0); x < Math.round(x1); x++)
            if (Math.max(...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 3)) > 70) count++;
        return count / ((x1 - x0) * (y1 - y0));
      };
      for (let i = 0; i < data.length; i += 4)
        hash = (Math.imul(hash, 31) + (data[i] | (data[i + 1] << 8) | (data[i + 2] << 16))) | 0;
      return { hash, lit };
    };
    window.over = (wall, draw) => {
      let out;
      GenWeave.over(wall.screens, { x: 0, y: 0, w: 1, h: 1 }, wall.aspect, () => (out = draw()));
      return out;
    };
    Generators.setup();
    const before = Generators.missing;
    const empty = shot(recipe({}), 1).lit(0, 0, 192, 108);
    const waits = Generators.missing > before;
    await Generators.settle({ ...Project.data, generators: [recipe({})] });
    return { empty, waits, there: GenCrucifix.has() };
  });
  check(early.waits && !early.empty && early.there, 'the background shows while the figure loads', early);

  /* the parts */
  const parts = await page.evaluate(() => {
    const wrong = [];
    const plans = [
      ['tvs', {}, 7],
      ['cross', {}, 7],
      ['cross', { portrait: true, gapX: 20, gapY: 0 }, 7],
      ['cross', { fourThree: true, gapX: 200, gapY: 300 }, 7],
      ['tee', {}, 5],
      ['plus', {}, 0],
      ['row', {}, 0],
      ['column', {}, 0],
      ['grid', { cols: 3, rows: 5 }, 0],
    ];
    for (const [name, options, count] of plans) {
      const wall = Wall.plan(name, 15, { ...(Wall.PLANS[name][2] || {}), ...options });
      const { alone, pieces } = over(wall, () => GenCrucifix.parts(1000 * wall.aspect, 1000));
      const says = `${name} ${JSON.stringify(options)}`;
      if (pieces.length !== (count || 1) || alone !== !count) wrong.push(`${says}: ${pieces.length} pieces`);
      if (!count) continue;
      const shows = (part, nth = 0) => {
        const piece = pieces.filter((one) => one.part === part).at(nth);
        const [x, y, across, down] = piece.show;
        const [w, h] = [piece.w / piece.unit, piece.h / piece.unit];
        return ([fx, fy]) => fx > x && fx < x + w * across && fy < y && fy > y - h * down;
      };
      // hands to the fingertips, the head with its chin, the feet
      if (![[-0.72, 1.55], [-0.96, 1.55]].every(shows('left'))) wrong.push(`${says}: the left hand`); // prettier-ignore
      if (![[0.72, 1.55], [0.96, 1.55]].every(shows('right'))) wrong.push(`${says}: the right hand`); // prettier-ignore
      if (![[-0.16, 1.74], [-0.13, 1.45]].every(shows('head'))) wrong.push(`${says}: the head`); // prettier-ignore
      if (![[0.02, 0.157], [0.03, 0.03]].every(shows('below', -1))) wrong.push(`${says}: the feet`); // prettier-ignore
    }
    return wrong;
  });
  check(!parts.length, 'on a cross the head, hands and feet are each on a screen, whatever the gaps', parts);

  /* drawing */
  const drawn = await page.evaluate(async () => {
    const wrong = [];
    const wall = Wall.plan('tvs', 7, Wall.PLANS.tvs[2]);
    const [w, h] = [Math.round(480 * wall.aspect), 480];
    for (const crucifix of Object.keys(GEN_CRUCIFIXES))
      for (const finish of Object.keys(GEN_FINISHES)) {
        const gen = recipe({ finish, rows: 40 }, `crucifix${crucifix}`);
        const name = `${crucifix} ${finish}`;
        await Generators.settle({ ...Project.data, generators: [gen] });
        const alone = shot(gen, 7.3, 480, 270);
        if (alone.lit(0, 0, 480, 270) < (finish === 'ascii' ? 0.002 : 0.015))
          wrong.push(`${name}: empty by itself`);
        if (alone.hash !== shot(gen, 7.3, 480, 270).hash) wrong.push(`${name}: another one the second time`);
        if (alone.hash === shot(gen, 9.1, 480, 270).hash) wrong.push(`${name}: stands still`);
        const cross = over(wall, () => shot(gen, 7.3, w, h));
        if (cross.hash !== over(wall, () => shot(gen, 7.3, w, h)).hash) wrong.push(`${name}: another cross`);
        wall.screens.forEach((s, i) => {
          if (cross.lit(s.x * w + 1, s.y * h + 1, (s.x + s.w) * w - 1, (s.y + s.h) * h - 1) < 0.01)
            wrong.push(`${name}: nothing on screen ${i + 1}`);
        });
        // (the first gap down the middle)
        const [a, b] = [wall.screens[0], wall.screens[2]];
        if (cross.lit(a.x * w, (a.y + a.h) * h + 8, (a.x + a.w) * w, b.y * h - 8))
          wrong.push(`${name}: draws behind the bezels`);
      }
    return { wrong, error: Generators.gl.getError(), missing: Generators.missing };
  });
  check(
    !drawn.wrong.length && !drawn.error,
    'every design draws in every finish, on every screen of a cross',
    drawn
  );

  /* what hears what */
  const heard = await page.evaluate(() => {
    const wrong = [];
    const real = { recent: Generators.recent, silent: Generators.silent };
    const off = Object.fromEntries(Object.keys(GEN_CRUCIFIX_SOUND).map((key) => [key, 'off']));
    let hit = null; // the band that has just been hit
    Generators.silent = () => false;
    Generators.recent = (project, now, source) => [{ index: 5, since: source === hit ? 0.05 : 9, flow: 0 }];
    const says = (gen) => {
      const { uHalo, uWound, uJerk } = Generators.state(gen, Project.data, 7.3);
      return [uHalo, uWound, uJerk].map((v) => v.toFixed(2)).join();
    };
    for (const key of Object.keys(GEN_CRUCIFIX_SOUND))
      for (const band of ['bass', 'mid', 'high']) {
        const [on, not] = [recipe({ ...off, [key]: band }), recipe(off)];
        hit = null;
        const quiet = says(on);
        hit = band;
        if (says(on) === quiet) wrong.push(`${band} does nothing to ${key}`);
        if (says(not) !== '0.00,0.00,0.00') wrong.push(`${key} hears ${band} when off`);
      }
    Generators.silent = () => true;
    if (says(recipe({})) !== '0.00,0.00,0.00') wrong.push('it moves with nothing to hear');
    Object.assign(Generators, real);
    return wrong;
  });
  check(
    !heard.length,
    'light, blood and jerks each listen to their own band, and to nothing when silent',
    heard
  );

  /* after one the other styles draw as they did */
  const others = await page.evaluate(() => {
    const looks = ['ridges', 'voxels', 'noise', 'throne'].map((key) => recipe({ seed: 5 }, key));
    const first = looks.map((gen) => shot(gen, 3.1).hash);
    return looks.filter((gen, i) => {
      shot(recipe({}), 4);
      return shot(gen, 3.1).hash !== first[i];
    }).length;
  });
  check(!others, 'other styles draw the same after it', others);

  const mended = await page.evaluate(() => {
    const [a, b] = Generators.normalise([
      { id: 'a', style: 'crucifix', crucifix: 'x', haloOn: 'x' },
      { id: 'b', style: 'ascii' },
    ]);
    return [a.crucifix, a.haloOn, b.crucifix].join();
  });
  check(mended === 'xray,off,xray', 'recipes that make no sense are mended', mended);

  /* the panels */
  const panel = await page.evaluate(() => {
    UI.setView('sources');
    UI.startLive('crucifixmoon');
    const shown = (name) => !!UI.liveUi[name].offsetParent;
    return ['crucifix', 'density', 'finish', 'mirror', 'statue'].map(shown).join() + UI.liveUi.crucifix.value;
  });
  check(panel === 'true,true,true,false,falsemoon', 'the panel shows its settings', panel);

  const laid = await page.evaluate(() => {
    UI.setView('wall');
    const { plan, planTurn, gapX, gapY } = UI.wallUi;
    plan.value = 'tvs';
    plan.dispatchEvent(new Event('change'));
    const set = [planTurn.value, gapX.value, gapY.value].join();
    UI.layOutWall();
    const gaps = () => {
      const { screens, aspect } = Project.data.wall;
      const [a, b, c] = screens; // (the top one, then the row from the left)
      return [
        ((a.w * aspect) / a.h).toFixed(3),
        ((c.x - b.x) / b.w).toFixed(3),
        ((b.y - a.y) / a.h).toFixed(3),
        screens.length,
      ].join();
    };
    const tvs = gaps();
    gapX.value = 10;
    gapY.value = 0;
    UI.layOutWall();
    const own = gaps();
    plan.value = 'cross';
    plan.dispatchEvent(new Event('change'));
    return { set, tvs, own, back: [gapX.value, gapY.value].join() };
  });
  check(
    laid.set === '43,45,98' &&
      laid.tvs === '1.333,1.450,1.980,7' &&
      laid.own === '1.333,1.100,1.000,7' &&
      laid.back === '4,7',
    'Lay out puts the screens as far apart as Gaps says',
    laid
  );

  check(!errors.length, 'no errors', errors);
  await browser.close();
  if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
  }
  console.log('\ncrucifix fine');
})();
