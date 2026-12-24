/* countdown-test.js: the countdown's time checks (countdown.checks) and an evening of it through midnight, no clips.
 *
 *   node tools/countdown-test.js
 *
 * A check every whole ten minutes left, ten seconds long, readable and with one flash a second, whether the digits show just
 * then or not; as before everywhere else, and everywhere with it off. A paused preview wakes for it and clears it away. From
 * before a check to after midnight in a Show and in a Clip, on a clock of the test's own; a render has it too. The panel
 * keeps every setting, most of them under More.
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (name, ok, more = '') => {
  if (!ok) failed++;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${name}${ok || more === '' ? '' : ` (${typeof more === 'string' ? more : JSON.stringify(more)})`}`
  );
};

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (error) => check('no errors on the page', false, String(error)));
  await page.goto(`file://${path.join(__dirname, '..', 'index.html')}`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveUi && Project.data);

  await page.evaluate(() => {
    Preview.setSetting('quality', '100');
    const P = Project.data;
    P.background = '#404040';
    Object.assign(P.countdown, { on: true, checks: true, seed: 11, fireworks: 5 });
    Project.changed('countdown');
    window.midnight = Countdown.nextMidnight(Date.now(), '00:00');
    window.at = (left, c = P.countdown) => Countdown.state(c, midnight - left);
    // the finished picture with `left` ms to go, small, as a timeline (and so a render) has it → its context
    window.picture = (left, c = P.countdown) => {
      const project = { ...P, countdown: { ...c, clock: 'timeline' } };
      const layout = Layout.compute(project);
      const canvas = new OffscreenCanvas(480, 270);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.setTransform(0.25, 0, 0, 0.25, 0, 0);
      ctx.fillStyle = '#404040';
      ctx.fillRect(0, 0, 1920, 1080);
      Countdown.anchor = { at: c.at, ms: midnight };
      Countdown.draw(ctx, project, layout, c.lead - left / 1000);
      return ctx;
    };
    // what a cell has: its brightest pixel, and whether it's as it was
    window.look = (ctx, index) => {
      const { x, y, w, h } = Layout.compute(P).rects[index];
      const { data } = ctx.getImageData(x / 4 + 1, y / 4 + 1, w / 4 - 2, h / 4 - 2);
      let most = 0;
      let same = true;
      for (let i = 0; i < data.length; i += 4) {
        most = Math.max(most, data[i]);
        if (data[i] !== 64) same = false;
      }
      return { most, same };
    };
  });

  /* ── when ── */
  const when = await page.evaluate(() => {
    const runs = [];
    let was = null;
    for (let left = 6 * 3600000 + 5000; left > 0; left -= 50) {
      const one = Countdown.check(Project.data.countdown, at(left));
      if (one && !was) runs.push({ n: one.n, left, steps: 0 });
      if (one) runs.at(-1).steps++;
      was = one;
    }
    return runs;
  });
  check('six hours have 36 checks, each on a whole ten minutes', when.length === 36 && when.every(({ n, left }) => left === n * 600000), when.slice(0, 3)); // prettier-ignore
  check('each ten seconds long, the last ten minutes before midnight', when.every((one) => one.steps === 200) && when.at(-1).n === 1, when.at(-1)); // prettier-ignore

  const others = await page.evaluate(() => {
    const c = Project.data.countdown;
    const off = { ...c, checks: false };
    let apart = 0;
    let checks = 0;
    for (let left = 1500000; left > -20000; left -= 37) {
      const s = at(left);
      if (Countdown.check(c, s)) checks++;
      else if (Countdown.key(c, s) !== Countdown.key(off, s)) apart++;
    }
    return { apart, checks, byDefault: Countdown.defaults().checks };
  });
  check('between checks all is as without them', others.apart === 0 && others.checks > 400, others);
  check('off unless asked for', others.byDefault === false);

  /* ── what it looks like ── */
  const shown = await page.evaluate(() => {
    const c = Project.data.countdown;
    const cells = (left, of) => [0, 1, 2, 3, 4].map((i) => look(picture(left, of), i));
    const out = {
      before: cells(1200000 + 500),
      lit: cells(1200000 - 2300),
      dark: cells(1200000 - 2900),
      after: cells(1200000 - 10050),
      bare: cells(1200000 - 2300, { ...c, backdrop: 0 }),
      texts: Countdown.texts(c, at(1200000 - 2300)),
      flashes: 0,
      most: 0,
    };
    // how often the first screen lights up, at 30 frames a second, between the glitches at its ends
    let was = true; // (the first is on already)
    const starts = [];
    for (let t = 300; t < 9700; t += 1000 / 30) {
      const lit = look(picture(1200000 - t), 0).most > 200;
      if (lit && !was) starts.push(t);
      was = lit;
    }
    out.flashes = starts.length;
    out.most = Math.max(...starts.map((t) => starts.filter((u) => u >= t && u < t + 990).length));
    return out;
  });
  const lit = (list) => list.slice(0, 4).every((one) => one.most > 200) && list[4].same;
  check('the digits, hidden before a check, are on 1–4 in it', shown.before.every((one) => one.same) && lit(shown.lit), shown); // prettier-ignore
  check('it says the time left', shown.texts.join(':') === '00:19:57:70', shown.texts);
  check(
    'they are gone after it',
    shown.after.every((one) => one.same),
    shown.after
  );
  check('they flash once a second, the backdrop staying', shown.flashes === 9 && shown.most === 1 && shown.dark.slice(0, 4).every((one) => one.most < 64), shown); // prettier-ignore
  check('readable with no backdrop set', lit(shown.bare), shown.bare);

  const always = await page.evaluate(() => {
    const c = { ...Project.data.countdown, appear: false };
    return [605000, 597700, 597100, 589900].map((left) => look(picture(left, c), 0).most > 200);
  });
  check('digits that are always on flash too', String(always) === 'true,true,false,true', always);

  /* ── a paused preview ── */
  const paused = await page.evaluate(async () => {
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const go = (left) => {
      Countdown.offset = midnight - left - Date.now();
      Preview.dirty = true;
    };
    const lights = () => {
      const { width, height } = Preview.canvas;
      const small = new OffscreenCanvas(480, 270).getContext('2d');
      small.drawImage(Preview.canvas, 0, 0, width, height, 0, 0, 480, 270);
      return look(small, 0).most;
    };
    Clock.pause();
    go(1200000 + 5000);
    await wait(3000);
    const asleep = !Preview.looping;
    const before = lights();
    await wait(2500);
    const during = [];
    for (let i = 0; i < 12; i++) {
      during.push(lights());
      await wait(100);
    }
    go(1200000 - 9000);
    await wait(2500);
    return { asleep, before, during: Math.max(...during), after: lights(), resting: !Preview.looping };
  });
  check('a paused preview sleeps till a check', paused.asleep && paused.before < 80, paused);
  check('wakes for it, and is clear and asleep again after', paused.during > 200 && paused.after < 80 && paused.resting, paused); // prettier-ignore

  /* ── through midnight ── */
  for (const playback of ['show', 'clip']) {
    const evening = await page.evaluate((mode) => {
      const P = Project.data;
      const now = Date.now;
      Countdown.offset = 0;
      Object.assign(P, { playback: mode, exportDuration: 30 });
      Project.changed('playback');
      const seen = {};
      const real = Preview.draw;
      Preview.draw = () => {}; // (its own loop holds still meanwhile)
      let clock = midnight - 615000;
      Date.now = () => clock;
      let error = '';
      try {
        const small = new OffscreenCanvas(480, 270).getContext('2d', { willReadFrequently: true });
        const step = (ms) => {
          clock += ms;
          Clock.time = mode === 'show' ? Clock.time + ms / 1000 : (Clock.time + ms / 1000) % 30;
          real.call(Preview);
          const left = midnight - clock;
          const s = Countdown.state(P.countdown, clock);
          const party = NewYear.phase(P.countdown, s.since);
          const part = party ? party.name : s.since >= 0 ? 'year' : Countdown.check(P.countdown, s) ? 'check' : left > 600000 ? 'before' : left > 10000 ? 'build-up' : 'last'; // prettier-ignore
          small.drawImage(Preview.canvas, 0, 0, 480, 270);
          const { most } = look(small, 0);
          const one = (seen[part] ||= { frames: 0, bright: 0 });
          one.frames++;
          if (most > 200) one.bright++;
        };
        while (clock < midnight - 588000) step(100);
        while (clock < midnight - 12000) step(2711);
        while (clock < midnight + 25000) step(100);
      } catch (problem) {
        error = String(problem.stack);
      } finally {
        Date.now = now;
        Preview.draw = real;
      }
      return { error, seen };
    }, playback);
    const {
      before,
      check: checks,
      'build-up': build,
      last,
      out,
      strobe,
      fireworks,
      fade,
      year,
    } = evening.seen;
    const share = (part) => (part ? part.bright / part.frames : -1);
    check(
      `${playback}: a check, the glitching, the last ten seconds, midnight, the year`,
      !evening.error &&
        share(before) === 0 &&
        share(checks) > 0.6 &&
        share(build) > 0.2 &&
        share(build) < 0.8 &&
        share(last) > 0.9 &&
        !!out &&
        share(strobe) > 0.2 &&
        share(fireworks) > 0.9 &&
        !!fade &&
        share(year) > 0.9,
      evening
    );
  }

  /* ── the panel ── */
  await page.evaluate(() => {
    UI.setView('overlays');
    Object.assign(Project.data.countdown, { on: false, checks: false });
    Project.changed('countdown', { apart: true });
  });
  await page.waitForTimeout(600);
  const more = page.locator('#overlays .fold[data-key="countdown-more"]');
  const fold = page.locator('#overlays .fold[data-key="countdown"]');
  const folded = await more.locator('.fold-body').isVisible();
  await more.locator('.fold-head').click();
  const open = await more.locator('.fold-body').isVisible();
  const missing = await page.evaluate(() => {
    const ui = UI.countdownUi;
    const box = document.querySelector('#overlays .fold[data-key="countdown"]');
    return Object.entries(ui).filter(([, node]) => node instanceof Node && !box.contains(node)).map(([key]) => key);
  }); // prettier-ignore
  check('More is folded until opened, and nothing is gone', !folded && open && !missing.length, { folded, open, missing }); // prettier-ignore
  await fold.getByText('Time check every 10 min').click();
  const ticked = await page.evaluate(() => Project.data.countdown.checks);
  await page.evaluate(() => ((Project.data.countdown.checks = false), Project.changed('countdown')));
  await fold.getByRole('button', { name: 'Demo: check' }).click();
  await page.waitForTimeout(3500);
  const demo = await page.evaluate(() => {
    const { on, checks } = Project.data.countdown;
    const running = !!Countdown.check(Project.data.countdown, Countdown.liveState(Project.data));
    return { on, checks, running, says: UI.countdownUi.status.textContent };
  });
  check('the toggle and Demo: check', ticked && demo.on && demo.checks && demo.running && demo.says.includes('· check'), demo); // prettier-ignore
  await fold.getByRole('button', { name: 'Live clock' }).click();
  check('Live clock puts the clock back', (await page.evaluate(() => Countdown.offset)) === 0);

  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
