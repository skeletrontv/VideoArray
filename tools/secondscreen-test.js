/* secondscreen-test.js: the composition by itself on a second monitor (js/secondscreen.js), no clips.
 *
 *   node tools/secondscreen-test.js
 *
 * Chrome with two monitors, from a file address: nothing in the app shows that it's there, and its key does nothing
 * until the address asks for it; the window opens on the other monitor, the next key makes it full screen and later
 * ones are the app's; it shows the finished picture sharp, never the 4:3 or Wall view, while covered here and with
 * the app minimised; it sleeps when nothing moves; closed, all is as before.
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (name, ok, more = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (${JSON.stringify(more)})`}`);
};

(async () => {
  const browser = await chromium.launch({
    channel: 'chromium', // (the headless shell knows no second monitor)
    args: ['--enable-unsafe-swiftshader', '--screen-info={0,0 1600x900}{1600,0 1920x1080}'],
  });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const cdp = await context.newCDPSession(page);
  const { targetInfo } = await cdp.send('Target.getTargetInfo');
  const allow = (permissions) =>
    cdp.send('Browser.grantPermissions', { permissions, browserContextId: targetInfo.browserContextId });
  await allow(['windowManagement']);
  const address = `file://${path.join(__dirname, '..', 'index.html')}`;
  await page.goto(`${address}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveUi && Project.data);
  const wait = (ms) => page.waitForTimeout(ms);

  await page.evaluate(() => {
    Preview.setSetting('quality', '100');
    const P = Project.data;
    const look = Object.values(GEN_LOOKS)[0][1];
    P.generators = Generators.normalise([
      { ...Generators.defaults(), ...GEN_LOOK_BASE, ...look, id: 'one', name: 'one', seed: 7 },
    ]);
    Object.assign(P, { width: 1920, height: 1080, cols: 2, rows: 2, fps: 30, exportDuration: 30 });
    P.look.vignette = 0.4;
    P.wall = Object.assign(Wall.defaults(), Wall.plan('column', 4)); // (cell 4 feeds none of its screens)
    P.cells = Array.from({ length: 4 }, () => ({ ...newCell(), source: { kind: 'gen', id: 'one' } }));
    Schedule.mediaChanged();
    Project.changed('cells');
    // how far two canvases are apart, 0–255 a value, on 96 × 54 points
    window.apart = (a, b) => {
      const read = (from) => {
        const ctx = new OffscreenCanvas(96, 54).getContext('2d', { willReadFrequently: true });
        ctx.drawImage(from, 0, 0, 96, 54);
        return ctx.getImageData(0, 0, 96, 54).data;
      };
      const [one, two] = [read(a), read(b)];
      return one.reduce((sum, value, i) => sum + Math.abs(value - two[i]), 0) / one.length;
    };
    window.lit = (canvas) => apart(canvas, new OffscreenCanvas(9, 9));
  });
  await wait(1500);

  /* ── hidden ── */
  await page.keyboard.press('Alt+o');
  await wait(300);
  const hidden = await page.evaluate(() => ({
    on: SecondScreen.on,
    named: /second.?(screen|monitor)/i.test(
      document.body.innerHTML.replace(/<script[^>]*>[^]*?<\/script>/g, '') +
        JSON.stringify(UI.SECTION_INFO) +
        JSON.stringify(UI.SHORTCUTS)
    ),
  }));
  check('without the address its key does nothing', !hidden.on && context.pages().length === 1);
  check('nothing in the app mentions it', !hidden.named);

  /* ── opened ── */
  const before = await page.evaluate(() => Preview.canvas.width);
  await page.evaluate(() => (location.hash = '#second-screen'));
  const opening = context.waitForEvent('page');
  await page.keyboard.press('Alt+o');
  const output = await opening;
  await page.waitForFunction(() => SecondScreen.on && SecondScreen.canvas.width > 1);
  await wait(800);
  const place = await page.evaluate(() => ({ x: SecondScreen.win.screenX, w: SecondScreen.win.innerWidth }));
  check('it opens on the other monitor, filling it', place.x === 1600 && place.w === 1920, place);
  await output.keyboard.press('Alt+o');
  await wait(1200);
  const full = await page.evaluate(() => ({
    full: !!SecondScreen.win.document.fullscreenElement,
    controls: !!document.fullscreenElement,
    width: SecondScreen.canvas.width,
    preview: Preview.canvas.getBoundingClientRect().width,
    apart: apart(SecondScreen.canvas, Preview.canvas),
    lit: lit(SecondScreen.canvas),
  }));
  check('the next key makes it full screen, the controls stay', full.full && !full.controls, full);
  check('its picture is drawn for its size', full.width >= 1850, full);
  check('it shows the composition', full.apart === 0 && full.lit > 1, full);
  check('the preview here is as big as before', Math.abs(full.preview - before) <= 2, [full, before]);

  await output.keyboard.press('Space');
  await wait(500);
  check('keys pressed there are the app’s', await page.evaluate(() => Clock.playing));

  /* ── what it shows ── */
  const moving = () =>
    page.evaluate(async () => {
      const count = Preview.lastDraw;
      const from = SecondScreen.canvas;
      const then = new OffscreenCanvas(from.width, from.height);
      then.getContext('2d').drawImage(from, 0, 0);
      const time = Clock.time;
      await new Promise((resolve) => {
        const poll = new MessageChannel(); // (timers are slow in a minimised window)
        const end = performance.now() + 2500;
        poll.port1.onmessage = () => (performance.now() > end ? resolve() : poll.port2.postMessage(0));
        poll.port2.postMessage(0);
      });
      return { drew: Preview.lastDraw > count, went: Clock.time - time, apart: apart(then, from) };
    });
  await page.evaluate(() => UI.setView('sources'));
  await page.evaluate(() => UI.showMiddle('live'));
  await wait(600);
  const covered = await moving();
  check('it plays on under the Live view', covered.drew && covered.apart > 0.05, covered);
  await page.evaluate(() => {
    UI.showMiddle('composition');
    UI.setView('scenes');
  });

  // (Chrome without a real desktop hides no window: the app is told it's hidden, and its frames stop, as they would)
  const hide = (hidden) =>
    page.evaluate((on) => {
      window.frames0 ||= window.requestAnimationFrame;
      window.requestAnimationFrame = on ? () => 0 : window.frames0;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => on });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  const minimised = await moving();
  check('and with the app minimised', minimised.went > 0.4 && minimised.apart > 0.05, minimised);
  await hide(false);
  const back = await moving();
  check('and once it’s back', back.drew && back.went > 0.4, back);

  await page.evaluate(() => Clock.pause());
  const views = {};
  for (const view of ['monitors', 'wall', 'signal']) {
    await page.evaluate((name) => Preview.setSetting('view', name), view);
    await wait(700);
    views[view] = await page.evaluate(() => {
      const now = SecondScreen.canvas;
      window.signal ||= (() => {
        const copy = new OffscreenCanvas(now.width, now.height);
        copy.getContext('2d').drawImage(now, 0, 0);
        return copy;
      })();
      return { there: apart(now, signal), here: apart(Preview.canvas, signal) };
    });
  }
  check(
    '4:3 and Wall view stay on this screen',
    Object.values(views).every((view) => view.there < 0.5) &&
      views.monitors.here > 1 &&
      views.wall.here > 1 &&
      views.signal.here < 0.5,
    views
  );
  await wait(6000);
  check('paused, it sleeps', await page.evaluate(() => !Preview.looping));

  /* ── closed ── */
  await output.keyboard.press('Alt+o').catch(() => {}); // (the window goes before the key comes up)
  await wait(800);
  const after = await page.evaluate(() => ({ on: SecondScreen.on, width: Preview.canvas.width }));
  check('closed with the same key, the preview is as before', !after.on && after.width === before, [
    after,
    before,
    context.pages().length,
  ]);

  // closed from its own title bar, and without the permission
  await allow([]);
  const again = context.waitForEvent('page');
  await page.keyboard.press('Alt+o');
  const small = await again;
  await page.waitForFunction(() => SecondScreen.on);
  await wait(500);
  check('without the permission it opens here', await page.evaluate(() => SecondScreen.win.screenX < 1600));
  await small.close();
  await wait(500);
  const shut = await page.evaluate(() => ({ on: SecondScreen.on, width: Preview.canvas.width }));
  check('closing the window itself ends it', !shut.on && shut.width === before, [shut, before]);
  check('no errors', !errors.length, errors);

  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
