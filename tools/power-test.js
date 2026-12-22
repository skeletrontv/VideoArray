/* Checks Quality: Auto (Preview.adapt): the preview gets lighter step by step while it can't keep up, takes the steps
 * back once it can, and never touches the render or the project. The load is made up (a wait in each draw that grows
 * with the canvas). No clips needed. Part of `npm test`.
 *
 *   node tools/power-test.js
 */
const { chromium } = require('playwright');
const path = require('path');

const root = path.join(__dirname, '..');
let failed = 0;
const check = (ok, name) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed++;
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('file://' + path.join(root, 'index.html'));

  // the decisions, one second at a time
  const steps = await page.evaluate(() => {
    const p = Project.data;
    const out = { fresh: Preview.settings.quality };
    let now = performance.now() + 1e6;
    const second = (share, loops = 60, times = 1) => {
      for (let i = 0; i < times; i++) {
        now += 1000;
        Preview.judgeFrom = 0; // (settling is checked below)
        Preview.adapt(now, Preview.rate() * share, Preview.rate(), loops);
      }
      return Preview.power;
    };
    Object.assign(p.look, { grain: 0.5, vhs: 0.5 });
    Project.changed('look');
    const full = Preview.canvas.width;
    out.fine = second(1, 60, 5);
    out.blip = [second(0.5), second(1)].join();
    const read = () => [Preview.power, Preview.canvas.width / full, Preview.low(), Preview.rate()];
    out.down = [];
    for (let i = 0; i < 5; i++) {
      second(0.6, 25, 2);
      out.down.push(read());
    }
    const before = JSON.stringify(p);
    Compositor.light = false;
    // the heavy effects are left out of a draw, not of what a render draws with
    const seen = [];
    p.frame.rec = true; // (or there'd be nothing to draw over the cells at all)
    const finish = Compositor.finishOver;
    Compositor.finishOver = (ctx, source, scale, project) => seen.push(project.look.vhs);
    Preview.draw();
    Compositor.finishOver = finish;
    out.light = seen[0];
    p.frame.rec = false;
    out.after = [Compositor.light, Compositor.quality, JSON.stringify(p) === before];
    // no way back while the screen's rate isn't kept up; then one step at a time
    out.busy = second(1, 40, 40);
    second(1, 60, 20);
    second(0.9, 60); // a hiccup on the way
    out.back = [Preview.power, second(1, 60, 13)].join();
    // that was too soon: down again, and longer to wait
    second(0.6, 25, 2);
    out.again = [Preview.power, Preview.patience, second(1, 60, 40), second(1, 60, 25)];
    // nothing heavy in the picture: the last step would change nothing
    Object.assign(p.look, { grain: 0, vhs: 0 });
    p.mosh.on = false;
    Project.changed('look');
    Preview.setPower(3);
    out.useless = second(0.5, 20, 6);
    // High and Low never step
    Preview.setSetting('quality', 'high');
    out.high = [Preview.power, second(0.3, 20, 6), Preview.canvas.width / full];
    Preview.setSetting('quality', 'auto');
    return out;
  });
  check(steps.fresh === 'auto', 'Auto is the default');
  check(steps.fine === 0 && steps.blip === '0,0', 'keeping up, or one slow second, changes nothing');
  const down = steps.down.map(
    ([power, width, low, rate]) => `${power}:${width.toFixed(2)}${low ? ' low' : ''} ${rate}`
  );
  check(
    down.join(', ') === '1:0.75 30, 2:0.50 low 30, 3:0.50 low 20, 4:0.50 low 20, 4:0.50 low 20',
    `falling behind takes a step at a time: size, Low, frame rate, effects (${down.join(', ')})`
  );
  check(steps.light === 0, 'the last step draws without the heavy effects');
  check(
    steps.after.join() === 'false,high,true',
    'only inside the draw: the render and the project stay as they are'
  );
  check(steps.busy === 4 && steps.back === '4,3', 'a step is taken back only with time to spare');
  check(steps.again.join() === '4,60,4,3', `and later when that was too soon (${steps.again})`);
  check(steps.useless === 3, 'a step that would change nothing is skipped');
  check(steps.high.join() === '0,0,1', 'High never steps');

  // for real: draws made slow, with the constants shortened
  const real = await page.evaluate(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    Object.assign(Preview, { SETTLING: 200, patience: 3, power: 0, refresh: 0 });
    Preview.resize();
    const full = Preview.canvas.width;
    let load = 90;
    const draw = Preview.draw;
    Preview.draw = function (options) {
      const until = performance.now() + load * (Preview.canvas.width / full) ** 2;
      draw.call(this, options);
      while (performance.now() < until);
    };
    await wait(1500);
    const paused = Preview.power;
    Clock.play();
    await wait(9000);
    const eased = { power: Preview.power, fps: Preview.stats.fps, label: UI.fpsLabel?.textContent };
    const readout = document.body.innerText.match(/\d+ fps · auto −\d/);
    load = 0;
    let back = Preview.power;
    for (let i = 0; i < 90 && Preview.power; i++) await wait(500);
    back = Preview.power;
    Clock.pause();
    Preview.draw = draw;
    return { paused, eased, readout: readout && readout[0], back };
  });
  check(
    real.paused === 0 && real.eased.power >= 1 && real.eased.fps > 15 && real.readout && real.back === 0,
    `on a slow computer it steps down until it keeps up, says so, and comes back (${JSON.stringify(real)})`
  );

  // the saved setting: "high" from before Auto was only the default
  const saved = await page.evaluate(() => {
    const load = (settings) => {
      localStorage.setItem(Preview.SETTINGS_KEY, JSON.stringify(settings));
      Preview.loadSettings();
      return Preview.settings.quality;
    };
    return [
      load({ quality: 'high', version: 2 }),
      load({ quality: 'high', version: 3 }),
      load({ quality: 'low', version: 2 }),
    ].join();
  });
  check(saved === 'auto,high,low', `older settings: ${saved}`);
  check(!errors.length, `no page errors ${errors.join('; ')}`);

  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall power checks passed');
  process.exit(failed ? 1 : 0);
})();
