/* Diagnostics (js/diagnostics.js, js/panels/diagnostics.js: the button in the top bar and its window) and the gallery's kept pictures.
 *
 *   node tools/diagnostics-test.js
 *
 * Checks: the button's figures, the window moved and closed; it shows the graphics card and the speed; what Export writes, and that nothing of the user's is in it;
 * a lost context, an error and a crashed page are noted and outlast a restart; the Live gallery shows its kept
 * pictures after a restart without making a shader for them, and draws them again when the app's version changed; no
 * animation frames while nothing moves.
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
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  const open = async (expected = false) => {
    const page = await context.newPage();
    page.on('pageerror', (error) => expected || errors.push(error.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof UI !== 'undefined' && UI.diagUi && Project.data);
    return page;
  };
  const gallery = async (page) => {
    await page.evaluate(() => {
      UI.liveStage.group = 'interface';
      UI.liveStage.running = false;
      UI.setView('sources');
    });
    await page.waitForFunction(
      () => [...UI.liveStage.cards.values()].every((card) => card.group !== 'interface' || card.drawn),
      null,
      { timeout: 60000 }
    );
    return page.evaluate(() => {
      const shots = [...UI.liveStage.cards.values()].filter((card) => card.group === 'interface');
      return {
        pictures: shots.map((card) => card.canvas.toDataURL()),
        shaders: GenShapes.programs.size,
        kept: shots.filter((card) => card.kept).length,
      };
    });
  };

  // ── the gallery's ready-made pictures ──
  let page = await open();
  const ready = await page.evaluate(async () => {
    UI.setView('sources');
    const cards = [...UI.liveStage.cards];
    const images = cards.map(([, card]) => card.node.querySelector('img'));
    await Promise.all(images.filter(Boolean).map((image) => image.decode().catch(() => {})));
    return {
      looks: cards.length,
      old: Object.keys(GEN_LOOKS).filter((key) => LOOK_PICTURES[key] !== UI.lookMark(key)),
      shown: images.filter((image) => image && image.naturalWidth === UI.CARD.width).length,
      shaders: GenShapes.programs.size,
    };
  });
  check(
    !ready.old.length && ready.shown === ready.looks,
    `every look has its ready-made picture (${ready.shown} of ${ready.looks}; run npm run looks for: ${ready.old.join(', ') || 'none'})`
  );
  check(!ready.shaders, 'and the gallery makes no shader');
  await page.evaluate(() => localStorage.clear());
  await page.close();

  // ── without them (looks that have changed since), it draws them itself, and keeps those ──
  await context.route('**/js/lookpictures.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: 'const LOOK_PICTURES = {};' })
  );
  page = await open();
  const first = await gallery(page);
  check(first.shaders > 0 && !first.kept, 'a first visit draws looks without one');
  await page.waitForFunction(async () => (await LookStore.all()).length >= 9);

  // ── its button and window ──
  const seen = (name) => page.locator(name).isVisible();
  const moves = [];
  await page.hover('#diagnostic');
  moves.push(await seen('#diagnostic-tip'), /Quality/.test(await page.innerText('#diagnostic-tip')));
  await page.click('#diagnostic');
  moves.push(!(await seen('#diagnostic-tip')), await seen('#diagnostics-window'));
  check(
    moves.every(Boolean),
    `pointing at Diagnostic shows the figures, a click the window (${moves.join()})`
  );
  const place = () => page.locator('#diagnostics-window').boundingBox();
  const drag = async (dx, dy) => {
    const { x, y } = await place();
    await page.mouse.move(x + 60, y + 15);
    await page.mouse.down();
    await page.mouse.move(x + 60 + dx, y + 15 + dy, { steps: 4 });
    await page.mouse.up();
  };
  const at = await place();
  await drag(400, 200);
  const there = await place();
  await page.click('#view-tabs button >> nth=4');
  const stays = await place();
  await page.keyboard.press('Escape'); // (not in it: it's another thing's)
  const open1 = await seen('#diagnostics-window');
  await page.focus('#diagnostics-window button:text-is("Copy")');
  await page.keyboard.press('Escape');
  const shut = !(await seen('#diagnostics-window'));
  await page.click('#diagnostic');
  const back = await place();
  await drag(3000, 3000);
  const corner = await place();
  check(
    there.x === at.x + 400 && there.y === at.y + 200 && stays.x === there.x && stays.y === there.y,
    'it is dragged by its head, and stays there in another view'
  );
  check(open1 && shut && back.x === there.x && back.y === there.y, 'Escape in it closes it, and it opens where it was'); // prettier-ignore
  check(corner.x + corner.width <= 1400.5 && corner.y + corner.height <= 900.5, 'it stays on the page');
  await drag(-3000, -200);

  // ── the figures ──
  await page.evaluate(() => {
    UI.setView('sources');
    UI.startLive('voxels');
    Object.assign(UI.liveGen(), { name: 'Secret name', title: 'SECRET TITLE', at: '45.1234, -73.4321' });
    Project.changed('generators');
    UI.liveStage.running = true;
    UI.wakeLive();
  });
  await page.waitForFunction(
    () => Diagnostics.speed('live') && /app/.test(UI.diagUi.frame.textContent),
    null,
    { timeout: 60000 }
  );
  const panel = await page.evaluate(() =>
    Object.fromEntries(Object.entries(UI.diagUi).map(([key, node]) => [key, node.textContent]))
  );
  check(/Software/.test(panel.card), `it says there is no graphics card here: ${panel.card}`);
  check(/app [\d.]+/.test(panel.frame), `it shows a frame's time: ${panel.frame}`);
  check(/ready/.test(panel.shaders), `and the shaders: ${panel.shaders}`);
  check(panel.trouble === 'None', 'and no trouble yet');

  // the graphics card's own time: software WebGL has no timer, so a stand-in answers 4 ms a frame, a frame late
  await page.evaluate(() => {
    const { gl } = Generators;
    const real = gl.getExtension.bind(gl);
    const asked = [];
    const timer = {
      TIME_ELAPSED_EXT: 1,
      QUERY_RESULT_AVAILABLE_EXT: 2,
      QUERY_RESULT_EXT: 3,
      GPU_DISJOINT_EXT: gl.DITHER,
      createQueryEXT: () => ({}),
      beginQueryEXT: (_, query) => asked.push(query),
      endQueryEXT: () => {},
      deleteQueryEXT: () => {},
      getQueryObjectEXT: (query, what) => (what === 2 ? query !== asked.at(-1) : 4e6),
    };
    gl.disable(gl.DITHER);
    gl.getExtension = (name) => (name === 'EXT_disjoint_timer_query' ? timer : real(name));
  });
  await page.waitForFunction(() => /card 4\.0 ms/.test(UI.diagUi.frame.textContent), null, {
    timeout: 20000,
  });
  const timed = await page.evaluate(() => Diagnostics.looks.get('forms voxels'));
  check(
    timed.timed > 0 && timed.card / timed.timed === 4,
    "the graphics card's time is taken where Chrome gives it"
  );

  const report = await page.evaluate(async () => JSON.stringify(await Diagnostics.report()));
  const said = JSON.parse(report);
  check(
    /^v\d{4}/.test(said.version) &&
      said.graphics.renderer &&
      said.shaders[0].ms > 0 &&
      said.speed.live.fps > 0,
    'the report has the version, the graphics card, the shaders and the speed'
  );
  check(
    Object.keys(said.looks).some((look) => look === 'forms voxels'),
    `and each look: ${Object.keys(said.looks)}`
  );
  check(!/secret|45\.12|-73\.43/i.test(report), 'and none of the names, titles or places in the project');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#diagnostics button:text-is("Export")'),
  ]);
  check(/^videoarray-diagnostics-.*\.json$/.test(download.suggestedFilename()), 'Export saves it as a file');

  // ── nothing runs while nothing moves ──
  await page.evaluate(() => {
    UI.liveStage.running = false;
  });
  await page.waitForTimeout(4000); // (the scroll bands' noise stands still by then)
  const frames = await page.evaluate(async () => {
    let count = 0;
    const ask = window.requestAnimationFrame;
    window.requestAnimationFrame = (fn) => ask((now) => (count++, fn(now)));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    window.requestAnimationFrame = ask;
    return count;
  });
  check(frames <= 6, `held still, the open panel asks for next to no frames (${frames})`);

  // ── trouble ──
  await page.evaluate(() => {
    Generators.gl.getExtension('WEBGL_lose_context').loseContext();
    const wrong = new TypeError('could not read Holiday.mp4');
    window.dispatchEvent(new ErrorEvent('error', { error: wrong, message: wrong.message }));
  });
  await page.waitForFunction(() => Diagnostics.events.length >= 2);
  const events = await page.evaluate(() => Diagnostics.events);
  check(
    events.some((one) => one.kind === 'graphics card lost' && one.look === 'forms voxels'),
    'a lost graphics card is noted with what was open'
  );
  check(
    events.some((one) => one.kind === 'error' && one.error === 'TypeError') &&
      !JSON.stringify(events).includes('Holiday'),
    'an error is noted, without its words (they may name a file)'
  );
  await page.waitForFunction(() => /card lost/.test(UI.diagUi.trouble.textContent));
  check(true, 'the panel tells');
  // a tab that crashed can't say it closed: its mark is still there
  await page.evaluate(() => {
    window.addEventListener('pagehide', () => sessionStorage.setItem(Diagnostics.OPEN, 'maps relief'));
  });
  await page.reload();
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.diagUi && Project.data);
  const after = await page.evaluate(() =>
    Diagnostics.events.map(({ kind, look }) => `${kind} ${look || ''}`)
  );
  check(
    after.some((one) => one.startsWith('graphics card lost')) &&
      after.includes('page crashed or was killed maps relief'),
    'it all outlasts a restart, and a crash of the page is noted'
  );
  await page.close();

  // ── the gallery again ──
  page = await open();
  const again = await gallery(page);
  const same = again.pictures.every((picture, i) => picture === first.pictures[i]);
  check(
    again.kept === first.pictures.length && again.shaders <= 1,
    `the next visit makes no shader but the open one's (${again.shaders})`
  );
  check(same, 'and shows the same pictures');
  const crashes = await page.evaluate(
    () => Diagnostics.events.filter((one) => /crash/.test(one.kind)).length
  );
  check(crashes === 1, 'a page closed as usual is no crash');
  await page.evaluate(async () => {
    const records = await LookStore.all();
    for (const record of records) await LookStore.put({ ...record, mark: `v2020 ${record.mark}` });
  });
  await page.close();
  page = await open();
  const newer = await gallery(page);
  check(!newer.kept && newer.shaders > 0, 'another version of the app draws them again');

  check(!errors.length, `no errors ${errors.join('; ')}`);
  await browser.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
