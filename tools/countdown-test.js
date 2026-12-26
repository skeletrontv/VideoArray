/* countdown-test.js: the countdown's time checks (countdown.checks) and an evening of it through midnight, no clips.
 *
 *   node tools/countdown-test.js
 *
 * A check every whole ten minutes left, ten seconds long, readable and with one flash a second, whether the digits show just
 * then or not; as before everywhere else, and everywhere with it off. A paused preview wakes for it and clears it away. From
 * before a check to after midnight in a Show and in a Clip, on a clock of the test's own; a render has it too. The panel
 * keeps every setting, most of them under More. The digits' colours and see-through, by themselves and following the sound:
 * readable when it matters, and by default as they were. Over a row of three screens, with a scene of its own from midnight.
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
  await page.goto(`file://${path.join(__dirname, '..', 'index.html')}#continue`);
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

  const last = await page.evaluate(() => {
    const own = { ...Project.data.countdown, checksFor: 60 };
    const checks = [120, 70, 60, 50, 10].map((min) => !!Countdown.check(own, at(min * 60000 - 2000)));
    const next = [125, 61, 55].map((min) => Math.round(Countdown.nextCheck(own, at(min * 60000)) / 60000));
    return { checks, next };
  });
  check(
    'checks in the last hour only: from an hour left on, and it sleeps till then',
    String(last.checks) === 'false,false,true,true,true' && String(last.next) === '65,1,5',
    last
  );

  /* ── colours, see-through, the sound ── */
  const colours = await page.evaluate(() => {
    const P = Project.data;
    const skin = (left, own = {}, react = {}, value = 0) => {
      const project = {
        ...P,
        countdown: { ...P.countdown, ...own },
        audio: { ...P.audio, react: { ...P.audio.react } },
      };
      for (const [name, amount] of Object.entries(react))
        project.audio.react[name] = { amount, input: 'bass' };
      const { reacting, values } = Sound;
      if (Object.keys(react).length) {
        Sound.reacting = () => true;
        Sound.values = () => ({ bass: value, beat: 0, mid: 0, high: 0, level: 0 });
      }
      try {
        return Countdown.skin(project, at(left, project.countdown), 1);
      } finally {
        Object.assign(Sound, { reacting, values });
      }
    };
    const flat = ({ paints }) => paints.map((list) => list.join('>'));
    const bright = (hex) => { const [r, g, b] = Countdown.rgb(hex); return (r * 0.3 + g * 0.59 + b * 0.11) / 255; }; // prettier-ignore
    const palettes = Object.keys(GEN_PALETTES).filter((name) => GEN_PALETTES[name].length > 1);
    const clear = { countClear: 1 };
    const quiet = (left, own) => skin(left, own, clear, 0).solid;
    return {
      usual: skin(4e6),
      two: flat(skin(4e6, { colours: 'two', colour: '#ffffff', colour2: '#ff0000' })),
      blend: skin(4e6, { colours: 'fire', across: 'blend' }).paints.map((list) => list.length),
      time: [4e6, 300000, 1].map(
        (left) => skin(left, { colours: 'two', colour2: '#ff8080', across: 'midnight' }).paints[2][0]
      ),
      darkest: Math.min(...palettes.flatMap((name) => Countdown.stops({ colours: name }).map(bright))),
      hit: [0, 0.5, 1].map(
        (value) => skin(4e6, { colour2: '#ff8080' }, { countColour: 1 }, value).paints[0][0]
      ),
      set: skin(4e6, { clear: 0.5 }).solid,
      early: [0, 1].map((value) => skin(4e6, {}, clear, value).solid),
      late: [599000, 300000, 5000, -20000].map((left) => quiet(left)),
      check: quiet(1200000 - 2000),
      checkClear: skin(1200000 - 2000, { clear: 0.9 }).solid,
      silent: skin(4e6, {}, {}).solid,
    };
  });
  check('one colour, solid, unless asked for', colours.usual.solid === 1 && colours.usual.paints.every((list) => String(list) === '#ffffff'), colours.usual); // prettier-ignore
  check('two colours go across the screens, or down the digits', colours.two[0] === '#ffffff' && colours.two[3] === '#ff1212' && new Set(colours.two).size === 4 && String(colours.blend) === '4,4,4,4', colours); // prettier-ignore
  check('or from the first to the last by midnight', colours.time[0] === '#ffffff' && colours.time[1] === '#ffc0c0' && colours.time[2] === '#ff8080', colours.time); // prettier-ignore
  check('no palette is too dark to read', colours.darkest > 0.34, colours.darkest);
  check('the sound turns the colour', String(colours.hit) === '#ffffff,#ffc0c0,#ff8080', colours.hit);
  check('see-through as set, and faded where the sound is quiet', colours.set === 0.5 && colours.early[0] === 0.15 && colours.early[1] === 1, colours); // prettier-ignore
  check('but readable in checks, the last ten minutes and after', [...colours.late, colours.check, colours.checkClear].every((solid) => solid >= 0.7), colours); // prettier-ignore

  const drawn = await page.evaluate(() => {
    const c = { ...Project.data.countdown, appear: false };
    const most = (own) => look(picture(4e6, { ...c, ...own }), 0).most;
    const { data } = picture(4e6, { ...c, colours: 'two', colour2: '#ff0000', across: 'blend' }).getImageData(0, 0, 120, 67); // prettier-ignore
    const green = (from, to) => {
      let most = 0;
      for (let y = from; y < to; y++) for (let x = 0; x < 120; x++) if (data[(y * 120 + x) * 4] > 240) most = Math.max(most, data[(y * 120 + x) * 4 + 1]); // prettier-ignore
      return most;
    };
    return { solid: most({}), half: most({ clear: 0.5 }), top: green(8, 20), bottom: green(50, 60) };
  });
  check('drawn so', drawn.solid === 255 && drawn.half > 100 && drawn.half < 215 && drawn.top > drawn.bottom + 60, drawn); // prettier-ignore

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

  /* ── three screens in a row, and a scene of its own from midnight ── */
  const row = await page.evaluate(() => {
    const P = Project.data;
    const kept = JSON.stringify({
      wall: P.wall,
      countdown: P.countdown,
      scenes: P.scenes,
      background: P.background,
    });
    P.wall = { ...P.wall, ...Wall.plan('tvs', 16, Wall.PLANS.tvs[2]) };
    P.background = '#0000ff';
    P.scenes = [{ id: 'night', name: 'Night', data: Scenes.snapshot(P) }];
    P.background = '#404040';
    const c = Object.assign(P.countdown, { on: true, over: 'row', party: false, checks: false, appear: false, glitches: 0, scene: 'night', clock: 'timeline', lead: 30, hold: 1, year: '' }); // prettier-ignore
    Project.changed('all');
    const texts = (left) => Countdown.texts(c, at(left)).join('|');
    const name = (time) => Scenes.at(P, time).sceneName || '';
    const dark = (left) => Countdown.cells(P).map((i) => !look(picture(left), i).same);
    const out = {
      cells: Countdown.cells(P),
      before: [texts(3 * 3600000 + 25 * 60000 + 7000), texts(1), texts(59500)],
      after: texts(-5000),
      scenes: [name(29.9), name(30), name(89), name(91)],
      blue: Scenes.at(P, 40).background,
      screens: [dark(20000), dark(-5000)],
      pulse: [0, 400, 1000].map((ms) => Countdown.pulse(P, at(-20000 - ms), 0)),
      middle: Array.from({ length: 500 }, (_, k) => Countdown.glitchAt({ ...c, glitches: 1 }, at(-3000 - k * 40), 1)).filter(Boolean).length,
      sides: Array.from({ length: 500 }, (_, k) => Countdown.glitchAt({ ...c, glitches: 1 }, at(-3000 - k * 40), 0)).filter(Boolean).length,
      odd: Countdown.texts({ ...c, year: 'HNY' }, at(-1)).join('|'),
      gone: (P.scenes = [], Project.changed('scenes'), name(40)),
    }; // prettier-ignore
    Object.assign(P, JSON.parse(kept));
    Project.changed('all');
    return out;
  });
  check('a row of three has hours, minutes and seconds', row.cells.join() === '1,2,3' && row.before.join() === '03|25|07,00|00|01,00|01|00' && row.screens[0].every(Boolean), row); // prettier-ignore
  check('from midnight the year is on the outer two, and the middle one is left alone', row.after === `${String(new Date().getFullYear() + 1).slice(0, 2)}||${String(new Date().getFullYear() + 1).slice(2)}` && row.screens[1].join() === 'true,false,true' && !row.middle && row.sides > 0, row); // prettier-ignore
  check('it pulses', row.pulse[0] > 0.9 && row.pulse[1] < 0.5 && row.pulse[2] > 0.9, row.pulse);
  check("the midnight scene plays while the year is up, and only then; a deleted one doesn't", row.scenes.join() === ',Night,Night,' && row.blue === '#0000ff' && row.gone === '', row); // prettier-ignore

  /* ── after the year's time: it comes back now and then ── */
  const back = await page.evaluate(() => {
    const kept = JSON.stringify(Project.data.countdown);
    const kept2 = JSON.stringify(Project.data.scenes);
    const P = Project.data;
    P.scenes = [{ id: 'night', name: 'Night', data: Scenes.snapshot(P) }];
    const c = Object.assign(P.countdown, { on: true, over: 'row', party: false, checks: true, checksFor: 0, appear: true, scene: 'night', clock: 'timeline', lead: 0, hold: 3, again: 3, glitches: 0, seed: 7 }); // prettier-ignore
    Project.changed('all');
    const s = (seconds) => Countdown.state(c, Countdown.clockAt(P, seconds));
    const shows = (seconds) => Countdown.visible(c, s(seconds), 0);
    const visits = [];
    let blank = true;
    let night = true;
    for (let t = 181; t < 8 * 3600; t++) {
      const now = s(t);
      if (now.rest === 0 && s(t - 1).rest !== 0) visits.push(t);
      if (now.rest > 0 && (shows(t) || Countdown.key(c, now) || Countdown.check(c, now))) blank = false;
      if (Scenes.at(P, t).sceneName === 'Night') night = false;
    }
    const gaps = visits.slice(1).map((t, i) => t - visits[i]);
    const first = visits[0];
    c.border = 'gothic';
    P.gothic.on = false;
    Project.changed('all');
    const drawn = Scenes.at(P, 100);
    const lit = Borders.now(drawn, Layout.compute(drawn), 100);
    const forced = [Borders.choice(drawn), lit && lit.kind, lit && lit.screen(0).light, Borders.choice(P), Borders.choice(Scenes.at(P, 181))]; // prettier-ignore
    c.border = '';
    const flickers = (from, to) => Array.from({ length: 100 }, (_, i) => shows(from + ((to - from) * i) / 100)).filter(Boolean).length; // prettier-ignore
    const out = {
      up: [shows(100), Scenes.at(P, 179).sceneName, Scenes.at(P, 181).sceneName || ''],
      count: visits.length,
      gaps: [Math.min(...gaps), Math.max(...gaps), first - 180],
      visit: [flickers(first - 5, first - 1), flickers(first, first + 1.2), flickers(first + 3, first + 17)],
      blank,
      night,
      forced,
      morning: s(8 * 3600 + 1).since,
      never: Countdown.state({ ...c, again: 0 }, Countdown.clockAt(P, 200)).since,
    };
    Object.assign(P.countdown, JSON.parse(kept));
    P.scenes = JSON.parse(kept2);
    Project.changed('all');
    return out;
  });
  check('after Shown for the scenes come back', back.up.join() === 'true,Night,' && back.night, back);
  check('its border is there all the while, and only then', back.forced.join() === 'gothic,gothic,1,,', back.forced); // prettier-ignore
  check('…and the year now and then, till the morning', back.count > 150 && back.gaps[0] > 60 && back.gaps[1] < 300 && back.gaps[2] > 40 && back.blank && back.morning === -1 && back.never === -1, back); // prettier-ignore
  check('…flickering in, then steady', back.visit[0] === 0 && back.visit[1] > 5 && back.visit[1] < 95 && back.visit[2] === 100, back.visit); // prettier-ignore

  /* ── the panel ── */
  await page.evaluate(() => {
    UI.setView('overlays');
    UI.setOverlays('data');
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
    const { followMeta, ...ui } = UI.countdownUi;
    const box = document.querySelector('#overlays .fold[data-key="countdown"]');
    return Object.entries(ui).filter(([, node]) => node instanceof Node && !box.contains(node)).map(([key]) => key);
  }); // prettier-ignore
  check('More is folded until opened, and nothing is gone', !folded && open && !missing.length, { folded, open, missing }); // prettier-ignore
  const music = page.locator('#overlays .fold[data-key="countdown-music"]');
  await music.locator('.fold-head').first().click();
  await music.locator('select').first().selectOption('bass');
  const follows = await page.evaluate(() => {
    const { countColour, countClear } = Project.data.audio.react;
    const ui = UI.countdownUi;
    const seen = { on: { ...countColour }, off: countClear.amount, second: !ui.colour2.hidden, note: !ui.followNote.hidden, input: UI.audioUi.react.countColour.input.value }; // prettier-ignore
    const drawer = Project.normalise(JSON.parse(JSON.stringify(Project.data))).audio.react.countColour;
    return { ...seen, kept: drawer.amount };
  });
  check('the panel sets the same reaction as Audio, and says when there is nothing to follow', follows.on.amount === 1 && follows.on.input === 'bass' && follows.input === 'bass' && follows.off === 0 && follows.second && follows.note && follows.kept === 1, follows); // prettier-ignore
  await music.locator('select').first().selectOption('off');
  check('Off ends it', (await page.evaluate(() => Project.data.audio.react.countColour.amount)) === 0);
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
