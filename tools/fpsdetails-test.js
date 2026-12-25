/* What pointing at the play bar's FPS box shows (js/panels/fpsdetails.js), over sixteen live cells. No clips.
 *
 *   node tools/fpsdetails-test.js
 *
 * Checks: nothing is made or timed until the pointer is there; the rows; staggered cells are sixteen pictures and synced
 * ones one; what the limit is; the Live view's own figures.
 */
'use strict';

const path = require('path');
const { chromium } = require('playwright');

const url = `file://${path.resolve(__dirname, '..', 'index.html')}#continue`;
let failed = 0;
const check = (ok, text) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
  if (!ok) failed++;
};

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.gauges && Project.data);

  await page.evaluate(() => {
    const look = GEN_LOOKS.strands[1];
    Project.data.generators = Generators.normalise([
      { ...Generators.defaults(), ...GEN_LOOK_BASE, ...look, id: 'g', name: 'g', vary: 'offset' },
    ]);
    Object.assign(Project.data, { cols: 4, rows: 4, playback: 'show' });
    Project.data.cells = Array.from({ length: 16 }, () => ({
      ...newCell(),
      source: { kind: 'gen', id: 'g' },
    }));
    Schedule.mediaChanged();
    Project.changed('bins');
    UI.setView('scenes');
    Preview.setSetting('quality', '25');
    Preview.setSetting('fpsCap', 12);
    Clock.play();
  });
  const tip = page.locator('#fps .gauge-tip');
  const rows = async (having) => {
    await page.waitForFunction((text) => $('#fps .gauge-tip').textContent.includes(text), having, {
      timeout: 15000,
    });
    return tip.evaluate((node) =>
      Object.fromEntries(
        [...node.querySelectorAll('.gauge-row')].map((row) => [...row.children].map((n) => n.textContent))
      )
    );
  };
  await page.waitForFunction(
    () => /\d/.test($('#fps b').textContent) && Generators.lastWork.count === 16,
    null,
    {
      timeout: 15000,
    }
  );
  check(!(await tip.textContent()), 'the FPS details are not made while nobody looks');
  await page.hover('#fps');
  const staggered = await rows('16 pictures');
  check(
    /of 12 a second/.test(staggered.Drawn) &&
      staggered.Limit === '12, set in this box' &&
      /every [\d.]+ ms/.test(staggered.Frame) &&
      /of 83\.3 ms/.test(staggered.App) &&
      staggered.Quality === '25%' &&
      !staggered.Clips,
    `pointed at, it tells how the frames come and what is drawn (${JSON.stringify(staggered)})`
  );
  const box = await tip.boundingBox();
  check(box && box.x > 0 && box.y > 0 && box.x + box.width < 1400, 'and all of it is in the window');
  await page.evaluate(() => {
    for (const cell of Project.data.cells) cell.synced = true;
    Project.changed('cells');
  });
  await page.waitForFunction(() => Generators.lastWork.count < 16);
  const synced = await rows('2 pictures a');
  // (this small, the cells' whole pixels come in two shapes, a picture each)
  check(/^[12] pictures? a frame/.test(synced.Live), `synced cells are one picture (${synced.Live})`);
  const limits = await page.evaluate(() => {
    const out = [];
    for (const cap of [Project.data.fps, 0]) {
      Preview.setSetting('fpsCap', cap);
      out.push(UI.fpsLimit('grid'));
    }
    Preview.setSetting('quality', 'auto');
    Preview.setPower(3);
    out.push(UI.fpsLimit('grid'));
    Preview.setPower(0);
    return out.join('; ');
  });
  check(
    limits === '30, the composition + this box; 30, the composition; 20, Quality Auto',
    `it says what the limit is (${limits})`
  );
  await page.evaluate(() => {
    Clock.pause();
    UI.setView('sources');
    UI.showMiddle('live');
    UI.startLive('strands');
    UI.liveStage.running = true;
    UI.wakeLive();
  });
  await page.waitForTimeout(3500);
  const live = await page.evaluate(() => [UI.pace(), $('#fps b').textContent]);
  check(
    live[0] && live[0].where === 'live' && /\d/.test(live[1]),
    `the Live view has its own (${JSON.stringify(live)})`
  );
  await page.mouse.move(300, 300);
  check(
    await page.evaluate(() => !Diagnostics.watchers.has('fps')),
    'the graphics card is no longer timed once the pointer has left'
  );

  check(!errors.length, `no errors ${errors.join('; ')}`);
  await browser.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
