/* Checks Quality: Auto (Preview.adapt): the preview gets lighter step by step while it can't keep up, takes the steps
 * back once it can, and never touches the render or the project. The load is made up (a wait in each draw that grows
 * with the canvas). Also that frames come evenly, whatever the screen's rate, and that playing doesn't lay out the
 * page. No clips needed. Part of `npm test`.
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
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');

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
    // a fast screen: draws of 8 ms miss a refresh each, and that's no reason to stay down
    Preview.refresh = 144;
    out.fast = second(1, 114, 31);
    Preview.setPower(3);
    Preview.refresh = 60;
    // that was too soon: down again, and longer to wait
    second(0.6, 25, 2);
    out.again = [Preview.power, Preview.patience, second(1, 60, 40), second(1, 60, 25)];
    // nothing heavy in the picture: the last step would change nothing
    Object.assign(p.look, { grain: 0, vhs: 0 });
    p.mosh.on = false;
    Project.changed('look');
    Preview.setPower(3);
    out.useless = second(0.5, 20, 6);
    // a fixed quality never step
    Preview.setSetting('quality', '100');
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
    `falling behind takes a step at a time: size, 50%, frame rate, effects (${down.join(', ')})`
  );
  check(steps.light === 0, 'the last step draws without the heavy effects');
  check(
    steps.after.join() === 'false,high,true',
    'only inside the draw: the render and the project stay as they are'
  );
  check(steps.busy === 4 && steps.back === '4,3', 'a step is taken back only with time to spare');
  check(steps.fast < 3, `on a 144 Hz screen too (${steps.fast})`);
  check(steps.again.join() === '4,60,4,3', `and later when that was too soon (${steps.again})`);
  check(steps.useless === 3, 'a step that would change nothing is skipped');
  check(steps.high.join() === '0,0,1', '100% never steps');

  // when frames are drawn: animation frames as a screen gives them, 0.15 ms early or late, from any moment on
  const paces = await page.evaluate(() => {
    const random = seededRandom(5);
    const kept = { time: Clock.time, rate: Preview.rate };
    const out = {};
    Clock.playing = true;
    for (const [hz, rate] of [
      [60, 30],
      [59.94, 30],
      [60, 60],
      [120, 30],
      [144, 24],
      [144, 30],
      [75, 24],
    ]) {
      Preview.rate = () => rate;
      let uneven = 0;
      let frames = 0;
      let repeats = 0;
      for (let phase = 0; phase < 10; phase++) {
        Object.assign(Preview, { lastFrameNo: -1, lean: 0, refreshMs: 1000 });
        Clock.time = 1 + phase / 10 / rate;
        let [before, drawn, last] = [0, null, null];
        for (let i = 1; i < 4 * hz; i++) {
          const now = (i * 1000) / hz + (random() - 0.5) * 0.3;
          Clock.time += (now - before) / 1000;
          before = now;
          if (!Preview.nextFrame(now)) continue;
          const { time } = Preview.moment;
          if (drawn !== null) {
            frames++;
            const took = i - drawn;
            if (took < Math.floor(hz / rate + 0.01) || took > Math.ceil(hz / rate - 0.01)) uneven++;
            if (time <= last || Math.abs(time - Clock.time) > 1.5 / rate + 1e-3) repeats++;
          }
          [drawn, last] = [i, time];
        }
      }
      out[`${rate} at ${hz} Hz`] = [Math.round((uneven / frames) * 1000) / 10, repeats];
    }
    // round the end of the Clip: on from the last frame to the first, a lap further
    Preview.rate = () => 30;
    Object.assign(Preview, { lastFrameNo: -1, lean: 0 });
    const { exportDuration } = Project.data;
    const seen = [];
    Clock.lap = 0;
    Clock.time = exportDuration - 0.2;
    for (let i = 1; i < 24; i++) {
      Clock.time += 1 / 60;
      if (Clock.time >= exportDuration) (Clock.time -= exportDuration), Clock.lap++;
      if (Preview.nextFrame(1e6 + (i * 1000) / 60))
        seen.push(Math.round((Preview.moment.time + Preview.moment.lap * exportDuration) * 30));
    }
    out.round =
      seen.every((frame, i) => !i || frame === seen[i - 1] + 1) && seen.at(-1) >= exportDuration * 30;
    Preview.rate = kept.rate;
    Object.assign(Preview, { lastFrameNo: -1, lean: 0, refreshMs: 1000 });
    Object.assign(Clock, { playing: false, lap: 0 });
    Clock.seek(kept.time);
    return out;
  });
  const { round, ...rates } = paces;
  check(
    Object.values(rates).every(([uneven, repeats]) => uneven < 1 && !repeats),
    `frames come evenly, each a frame of the composition (% uneven, repeats: ${JSON.stringify(rates)})`
  );
  check(round, 'and in order round the end of the Clip');

  // playing moves the time and the playheads without laying out the page
  const layouts = [];
  for (const view of ['scenes', 'sequencer']) {
    await page.evaluate((name) => {
      UI.setView(name);
      Clock.play();
    }, view);
    await page.waitForTimeout(700);
    await browser.startTracing(page, { categories: ['devtools.timeline'] });
    await page.waitForTimeout(1500);
    const { traceEvents } = JSON.parse((await browser.stopTracing()).toString());
    const all = traceEvents.filter(({ name, args }) => name === 'Layout' && args.beginData);
    layouts.push(all.filter(({ args }) => !args.beginData.partialLayout).length, all.length);
  }
  await page.evaluate(() => {
    Clock.pause();
    UI.setView('scenes');
  });
  check(
    layouts[0] < 12 && layouts[2] < 12 && layouts[1] > 12,
    `playing doesn't lay out the page (whole, all: ${layouts})`
  );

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
    await wait(8000);
    $('#fps').dispatchEvent(new PointerEvent('pointerenter')); // (its details are only made then)
    await wait(1100);
    const eased = { power: Preview.power, fps: Preview.stats.fps, label: $('#fps b').textContent };
    const readout = $('#fps .gauge-tip').textContent.match(/Drawn.*Late.*Auto −\d/);
    $('#fps').dispatchEvent(new PointerEvent('pointerleave'));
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
      load({ quality: 'high', size: 0.5, version: 3 }),
      load({ quality: '25', version: 4 }),
    ].join();
  });
  check(saved === 'auto,100,50,50,25', `older settings: ${saved}`);

  // the boxes on the play bar and the panel are one setting
  const boxes = await page.evaluate(() => {
    const pick = (select, value) => {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const { quality, fps } = UI.gauges;
    Preview.setSetting('quality', '100');
    const full = Preview.canvas.width;
    const out = [];
    for (const share of ['75', '50', '25']) {
      pick(quality.select, share);
      const right = Math.abs(Preview.canvas.width / full - share / 100) < 0.01;
      out.push(`${quality.value.textContent} ${right} ${Preview.low()} ${$('#preview-quality').value}`);
    }
    pick($('#preview-quality'), 'auto');
    pick($('#preview-rate'), '24');
    out.push(`${quality.value.textContent} ${quality.select.value} ${fps.select.value}`);
    pick(fps.select, '15');
    out.push(`${Preview.rate()} ${$('#preview-rate').value}`);
    pick(fps.select, '30');
    UI.toggleQuality();
    out.push(Preview.settings.quality);
    UI.toggleQuality();
    out.push(Preview.settings.quality);
    return out.join();
  });
  check(
    boxes === '75% true false 75,50% true true 50,25% true true 25,Auto auto 24,15 15,50,auto',
    `Quality and FPS on the play bar set what the panel sets, and Q goes to 50% and back (${boxes})`
  );
  check(!errors.length, `no page errors ${errors.join('; ')}`);

  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall power checks passed');
  process.exit(failed ? 1 : 0);
})();
