/* eventname-test.js: the event's name over three screens in a row (eventname.js), no clips.
 *
 *   node tools/eventname-test.js [folder for pictures]
 *
 * A word a screen, on the middle three of a cross; the first line only briefly, breaking up into the second, all of it gone when its
 * time is over; nothing outside those screens; it comes as often as it says and with its scene, never cut off by a loop; the
 * countdown's checks, last ten minutes, midnight and year keep their screens; the same moment is the same whatever was drawn
 * before; with `apart` the first line comes with its scene alone; Show now is the preview's alone. The panel sets it all.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (ok, name, more = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || more === '' ? '' : ` (${JSON.stringify(more)})`}`);
};

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (error) => check(false, 'no errors on the page', String(error)));
  await page.goto(`file://${path.join(__dirname, '..', 'index.html')}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.eventNameUi && Project.data);

  await page.evaluate(() => {
    window.make = (name = {}, more = {}) => {
      const project = Project.normalise({ ...Project.defaults(), cols: 3, rows: 3, ...more });
      project.wall = Wall.normalise(Wall.plan('tvs', 9, Wall.PLANS.tvs[2]));
      Object.assign(project.eventName, {
        on: true,
        first: 'Red Roof Church',
        name: 'Nights of Worship',
        brief: 2,
        stay: 5,
        every: 60,
        seed: 5,
        ...name,
      });
      return project;
    };
    window.at = (project, time) => {
      const now = EventName.now(project, time);
      return now && Math.round(now.at * 1000) / 1000;
    };
    // the picture over grey, and which cells changed
    window.shot = (project, time) => {
      const canvas = new OffscreenCanvas(960, 540);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, 960, 540);
      const scale = 960 / project.width;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      const layout = Layout.compute(project);
      EventName.draw(ctx, project, layout, time);
      const cells = layout.rects.map((r) => {
        const d = ctx.getImageData(
          Math.ceil(r.x * scale) + 1,
          Math.ceil(r.y * scale) + 1,
          Math.floor(r.w * scale) - 2,
          Math.floor(r.h * scale) - 2
        ).data;
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) sum = (Math.imul(sum, 31) + d[i] + d[i + 1] * 7) | 0;
        let other = false;
        for (let i = 0; i < d.length && !other; i += 4) other = d[i] !== 128;
        return other ? sum : null;
      });
      return { cells, canvas };
    };
  });

  const words = await page.evaluate(() => ({
    three: EventName.words('Nights OF  Worship'),
    two: EventName.words('Café bar'),
    one: EventName.words('hello'),
    five: EventName.words('the red roof church tonight'),
    split: EventName.words('red roof | | church'),
  }));
  check(words.three.join() === 'NIGHTS,OF,WORSHIP', 'a word a screen', words.three);
  check(words.two.join() === 'CAFE,,BAR' && words.one.join() === ',HELLO,', 'two or one: evenly', words);
  check(words.five.every(Boolean) && Math.max(...words.five.map((w) => w.length)) <= 14, 'more are shared out', words.five); // prettier-ignore
  check(words.split.join() === 'RED ROOF,,CHURCH', '| says what goes where', words.split);

  const shown = await page.evaluate(() => {
    const p = make();
    const row = EventName.cells(p);
    const layout = Layout.compute(p);
    const screens = p.wall.screens.filter((s) => row.includes(s.cell));
    const stages = [0, 1, 2].map((i) =>
      Array.from({ length: 141 }, (_, k) => EventName.screenAt(EventName.lines(p.eventName), k * 0.05, i))
    );
    const pictures = [6, 9, 100].map((t) => shot(p, t).cells);
    shot(p, 7.2);
    const again = shot(p, 6).cells;
    const broken = [5.2, 7.2, 11.7].map((t) => shot(p, t).cells);
    return {
      row,
      level: Math.max(...screens.map((s) => s.y)) - Math.min(...screens.map((s) => s.y)) < 1e-6,
      cells: layout.rects.length,
      pictures,
      again,
      broken,
      jumps: stages.map((all) =>
        all.every((s, k) => !k || s.gone !== null || all[k - 1].gone !== null || s.to === all[k - 1].to)
      ),
      ends: stages.map((all) => [all[0].from, all[30].to, all[100].to, all[140].to]),
    };
  });
  const only = (cells) => cells.every((v, i) => (v !== null) === shown.row.includes(i));
  check(shown.level && new Set(shown.row).size === 3, 'on three screens side by side', shown.row);
  check(only(shown.pictures[0]) && only(shown.pictures[1]), 'the words are on those three only');
  check(
    shown.row.every((i) => shown.pictures[0][i] !== shown.pictures[1][i]),
    'the second line is another'
  );
  check(
    shown.pictures[2].every((v) => v === null),
    'nothing between two visits'
  );
  check(String(shown.again) === String(shown.pictures[0]), 'the same moment is the same after another');
  check(shown.broken.every((c) => c.every((v, i) => v === null || shown.row.includes(i))), 'a glitch stays in its screen'); // prettier-ignore
  check(shown.jumps.every(Boolean), 'no line changes but by a glitch');
  check(
    shown.ends.every((e) => e.join() === '-1,0,1,-1'),
    'first, second, gone',
    shown.ends
  );

  const when = await page.evaluate(() => {
    const p = make();
    const starts = (project, to) => {
      const out = [];
      let was = null;
      for (let t = 0; t < to; t += 0.1) {
        const now = at(project, t);
        if (now !== null && (was === null || now < was)) out.push(Math.round((t - now) * 10) / 10);
        was = now;
      }
      return out;
    };
    const scenes = make({ every: 50, scene: 'b', after: 4 });
    const data = Scenes.dataOf ? JSON.parse(JSON.stringify(Project.data)) : {};
    scenes.scenes = ['a', 'b'].map((id) => ({ id, name: id, data: { ...data, scenes: undefined } }));
    scenes.timeline.on = true;
    scenes.playback = 'show';
    scenes.timeline.bars = [
      { id: '1', kind: 'scene', scene: 'a', layer: 0, start: 0, length: 40, claim: 'all' },
      { id: '2', kind: 'scene', scene: 'b', layer: 0, start: 40, length: 30, claim: 'all' },
    ];
    // what each visit is made of
    const said = starts(scenes, 220).map((t) => [
      t,
      EventName.now(scenes, t + 0.6)
        .lines.map((l) => l.words[0])
        .join(),
    ]);
    scenes.eventName.apart = false;
    const both = EventName.now(scenes, 5.6).lines.length;
    const loop = make({ every: 20 }, { playback: 'clip', exportDuration: 30 });
    loop.loop.on = true;
    const alone = starts(make({ every: 0 }), 100);
    return {
      regular: starts(p, 200),
      scenes: said.map(([t]) => t),
      said,
      both,
      loop: starts(loop, 60),
      alone,
      off: at(make({ on: false }), 6),
      empty: at(make({ first: '', name: ' ' }), 6),
    };
  });
  check(when.regular.join() === '5,65,125,185', 'as often as it says', when.regular);
  check(
    [44, 114, 184].every((t) => when.scenes.includes(t)),
    'each time its scene comes',
    when.scenes
  );
  check(
    when.scenes.every((t, i) => !i || t - when.scenes[i - 1] >= 7),
    'never two at once',
    when.scenes
  );
  check(
    when.said.some(([, w]) => w === 'NIGHTS') &&
      when.said.every(([t, w]) => w === ([44, 114, 184].includes(t) ? 'RED,NIGHTS' : 'NIGHTS')) &&
      when.both === 2,
    'the first line comes with its scene alone, unless it may always',
    when
  );
  check(
    when.loop.every((t) => (t % 30) + 7 <= 30),
    'a loop cuts none off',
    when.loop
  );
  check(!when.alone.length && when.off === null && when.empty === null, 'none when there is nothing to show');

  const count = await page.evaluate(() => {
    const p = make({ every: 10 });
    Object.assign(p.countdown, { on: true, clock: 'timeline', over: 'row', checks: true, appear: true, buildup: 60, hold: 1, again: 3, lead: 3600 }); // prettier-ignore
    const bad = [];
    let early = 0;
    let after = 0;
    for (let t = 0; t < 3600 + 900; t += 0.25) {
      if (at(p, t) === null) continue;
      const s = Countdown.state(p.countdown, Countdown.clockAt(p, t));
      if (Countdown.check(p.countdown, s) || (s.since < 0 && s.left <= 600000)) bad.push(t);
      if (s.since >= 0 && !(s.rest > 0)) bad.push(t);
      if (s.since < 0) early++;
      else after++;
    }
    // digits wait under the name
    let digits = 0;
    const was = Countdown.screen;
    const layout = Layout.compute(p);
    const ctx = new OffscreenCanvas(192, 108).getContext('2d');
    Countdown.screen = () => digits++;
    p.countdown.appear = false;
    p.countdown.glitches = 0;
    Countdown.draw(ctx, p, layout, 17);
    const under = digits;
    Countdown.draw(ctx, p, layout, 13);
    Countdown.screen = was;
    return { bad: bad.slice(0, 5), early, after, under, usual: digits };
  });
  check(!count.bad.length, 'the countdown keeps its screens when it matters', count.bad);
  check(count.early > 100 && count.after > 100, 'before and after that the name comes', count);
  check(count.under === 0 && count.usual === 3, 'digits wait while the name is up', count);

  const asked = await page.evaluate(() => {
    const p = make({ every: 0 });
    EventName.asked = 30;
    const render = at(p, 33);
    Countdown.live = true;
    const preview = at(p, 33);
    const gone = at(p, 38);
    Countdown.live = false;
    return { render, preview, gone, left: EventName.asked };
  });
  check(asked.render === null && asked.preview === 3 && asked.gone === null && asked.left === null, 'Show now: the preview alone', asked); // prettier-ignore

  const panel = await page.evaluate(() => {
    const ui = UI.eventNameUi;
    const put = (node, value) => {
      node.value = value;
      node.dispatchEvent(new Event('change', { bubbles: true }));
      node.dispatchEvent(new Event('input', { bubbles: true }));
    };
    put(ui.first, 'Red Roof Church');
    put(ui.name, 'Nights of Worship');
    put(ui.every, '90');
    ui.on.click();
    const e = Project.data.eventName;
    const kept = Project.normalise(JSON.parse(JSON.stringify(Project.data))).eventName;
    const layout = Layout.compute(Project.data);
    const { bare } = [Compositor].map((c) => ({ bare: c.bare(Project.data, layout, 0) }))[0];
    return { e: { ...e }, kept, bare, meta: ui.meta.textContent };
  });
  check(
    panel.e.on && panel.e.every === 90 && panel.e.name === 'Nights of Worship',
    'the panel sets it',
    panel.e
  );
  check(JSON.stringify(panel.kept) === JSON.stringify(panel.e), 'it is kept');
  check(!panel.bare && panel.meta === 'on', 'the preview knows there is something over the cells');

  const folder = process.argv[2];
  if (folder) {
    fs.mkdirSync(folder, { recursive: true });
    for (const t of [5.3, 6, 7.2, 9]) {
      const data = await page.evaluate(async (time) => {
        const { canvas } = shot(make({ colour: '#ff1a1a' }), time);
        const blob = await canvas.convertToBlob();
        return [...new Uint8Array(await blob.arrayBuffer())];
      }, t);
      fs.writeFileSync(path.join(folder, `name-${t}.png`), Buffer.from(data));
    }
  }
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
