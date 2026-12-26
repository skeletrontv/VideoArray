/* midnightgrid-test.js: your own words in the Code grid (genscreens.js), and the code grid that takes over every screen at
 * midnight (midnightgrid.js), no clips.
 *
 *   node tools/midnightgrid-test.js
 *
 * Without words, or at 0, the Code grid draws what it always drew; at 100 it types nothing but them. Off, midnight is as it was.
 * On: every screen from a second before to half a second after, then black for as long as it's set, and only then the new year,
 * with and without its sequence, from the same picture whatever was drawn before; the Demo's clock comes to it, and the panel sets it.
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (name, ok, more = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || more === '' ? '' : ` (${JSON.stringify(more)})`}`);
};

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (error) => check('no errors on the page', false, String(error)));
  await page.goto(`file://${path.join(__dirname, '..', 'index.html')}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveUi && Project.data);

  /* ── the words ── */
  const words = await page.evaluate(async () => {
    await GenScreens.loadFonts();
    const code = {
      ...Generators.defaults(),
      ...GEN_LOOK_BASE,
      ...GEN_LOOKS.code[1],
      id: 'code',
      name: 'Mine',
    };
    Project.data.generators = Generators.normalise([code]);
    Project.changed('generators');
    const said = [];
    const write = DeskPen.prototype.text;
    DeskPen.prototype.text = function (text, ...more) {
      said.push(text);
      return write.call(this, text, ...more);
    };
    const draw = (more, time) => {
      const canvas = new OffscreenCanvas(960, 540);
      const x = canvas.getContext('2d', { willReadFrequently: true });
      const gen = Generators.normalise([{ ...code, ...more }])[0];
      said.length = 0;
      Generators.paint(x, { x: 0, y: 0, w: 960, h: 540 }, gen, Project.data, time, { cell: null });
      return { data: x.getImageData(0, 0, 960, 540).data.join(), said: said.join(' ') };
    };
    const older = (time) => {
      const { words: a, wordShare: b, ...rest } = code;
      return draw(rest, time).data;
    };
    const times = [0.4, 3.3, 9.1];
    const mine = 'ALPHA, B2 ,, two words';
    const only = times.map((time) => draw({ words: mine, wordShare: 1 }, time).said).join(' ');
    const some = times.map((time) => draw({ words: mine, wordShare: 0.4 }, time).said).join(' ');
    const none = times.map((time) => draw({}, time).said).join(' ');
    DeskPen.prototype.text = write;
    // (lines are cut at a panel's edge: what is left of a word counts)
    const parts = new Set(
      ['ALPHA', 'B2', 'two', 'words'].flatMap((w) => [...w].map((_, i) => w.slice(0, i + 1)))
    );
    return {
      same: times.every((time) => {
        const was = older(time);
        return (
          was === draw({ words: mine, wordShare: 0 }, time).data &&
          was === draw({ words: ' , ', wordShare: 1 }, time).data
        );
      }),
      strange: only.split(/\s+/).filter((one) => one && !parts.has(one)),
      many: only.length,
      some: [/ALPHA/.test(some), /two words/.test(some), /\d{3}/.test(some)],
      none: /ALPHA/.test(none),
      kept: Generators.normalise([{ ...code, words: 'a, b', wordShare: 7 }])[0],
    };
  });
  check('no words, or a frequency of 0: the Code grid as it always was', words.same && !words.none);
  check('at 100 it types nothing but the words', words.many > 200 && !words.strange.length, words.strange.slice(0, 8)); // prettier-ignore
  check('between, the words among its code and numbers', words.some.every(Boolean), words.some);
  check('kept with the recipe, within bounds', words.kept.words === 'a, b' && words.kept.wordShare === 1);

  /* ── the panel ── */
  const panel = await page.evaluate(() => {
    const P = Project.data;
    UI.liveId = 'code';
    UI.refreshSettings();
    const { words: field, wordShare, wordsRow, wordShareRow } = UI.liveUi;
    const off = wordShare.disabled;
    field.value = ' SALUT, 2027 ';
    field.dispatchEvent(new Event('change'));
    wordShare.value = 60;
    wordShare.dispatchEvent(new Event('input'));
    const gen = P.generators.find((one) => one.id === 'code');
    const shown = !wordsRow.hidden && !wordShareRow.hidden && !wordShare.disabled;
    gen.desk = 'cad';
    Project.changed('generators');
    const hidden = wordsRow.hidden && wordShareRow.hidden;
    gen.desk = 'code';
    Project.changed('generators');
    const ui = UI.newYearUi;
    const before = ui.gridRow.hidden;
    ui.grid.checked = true;
    ui.grid.dispatchEvent(new Event('change'));
    ui.gridSource.value = 'code';
    ui.gridSource.dispatchEvent(new Event('change'));
    ui.gridBlack.value = '0.8';
    ui.gridBlack.dispatchEvent(new Event('change'));
    const c = P.countdown;
    return { off, words: gen.words, share: gen.wordShare, shown, hidden, before, rows: [ui.gridRow.hidden, ui.outRow.hidden], c: [c.grid, c.gridSource, c.gridBlack], uses: MidnightGrid.recipe(P).id }; // prettier-ignore
  });
  check('Live: Words and Frequency set them, only for a Code grid', panel.off && panel.words === 'SALUT, 2027' && panel.share === 0.6 && panel.shown && panel.hidden, panel); // prettier-ignore
  check('Midnight: the code grid, whose, and how long black', panel.before && !panel.rows[0] && panel.rows[1] && panel.c.join() === 'true,code,0.8' && panel.uses === 'code', panel); // prettier-ignore

  /* ── midnight ── */
  const night = await page.evaluate(() => {
    const P = Project.data;
    const midnight = Countdown.nextMidnight(Date.now(), '00:00');
    const scene = Countdown.nightScene;
    const tested = {};
    const small = new OffscreenCanvas(960, 540).getContext('2d', { willReadFrequently: true });
    const picture = (t, more) => {
      const project = { ...P, countdown: { ...P.countdown, on: true, clock: 'timeline', seed: 5, buildup: 60, ...more } }; // prettier-ignore
      Countdown.anchor = { at: '00:00', ms: midnight };
      small.setTransform(0.5, 0, 0, 0.5, 0, 0);
      small.globalAlpha = 1;
      small.fillStyle = '#406080';
      small.fillRect(0, 0, 1920, 1080);
      const layout = Layout.compute(project);
      Countdown.draw(small, project, layout, project.countdown.lead + t / 1000);
      return layout.rects.map(({ x, y, w, h }) => {
        const { data } = small.getImageData(x / 2, y / 2, w / 2, h / 2);
        let [plain, black] = [0, 0];
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] === 64 && data[i + 1] === 96 && data[i + 2] === 128) plain++;
          if (data[i] + data[i + 1] + data[i + 2] < 12) black++;
        }
        return { plain: plain / (data.length / 4), black: black / (data.length / 4), data };
      });
    };
    const on = { grid: true, gridBlack: 0.8, party: false };
    const every = (cells, test) => cells.every(test);
    tested.before = every(picture(-1010, on).slice(4), ({ plain }) => plain === 1);
    tested.taken = [-500, 0, 400].map((t) => every(picture(t, on), ({ plain, black }) => plain < 0.02 && black < 0.99)); // prettier-ignore
    tested.black = [810, 1200, 1590].map((t) => every(picture(t, on), ({ black }) => black === 1));
    tested.after = every(picture(1600 + 400, on).slice(4), ({ plain }) => plain === 1);
    // the same moment, whatever was drawn before it
    const one = picture(-300, on).map(({ data }) => data.join());
    picture(300, on);
    MidnightGrid.views = [];
    tested.same = picture(-300, on).every(({ data }, i) => data.join() === one[i]);
    const c = { ...P.countdown, ...on };
    const at = (t, more) => Countdown.state({ ...c, ...more }, midnight + t);
    tested.since = [at(-1000).grid, at(-1001).grid, at(1599).since, at(1600).since, at(1600).grid];
    tested.party = [1599, 1600].map((t) => (NewYear.phase({ ...c, party: true }, at(t, { party: true }).since) || {}).name); // prettier-ignore
    tested.off = [-500, 0, 700].map((t) => at(t, { grid: false })).map((s) => [s.since, s.left, s.grid]);
    const parts = NewYear.parts({ ...c, grid: false, partyOut: 2 }).out;
    tested.out = parts;
    // its scene waits as well
    const own = { ...P, scenes: [{ id: 'night', name: 'Night', data: {} }], countdown: { ...c, on: true, clock: 'timeline', scene: 'night' } }; // prettier-ignore
    tested.scene = [1500, 1700].map((t) => !!scene.call(Countdown, own, c.lead + t / 1000));
    return tested;
  });
  check('until then the screens show what they did', night.before);
  check('from half a second before midnight to half a second after, all of them are the code grid', night.taken.every(Boolean), night.taken); // prettier-ignore
  check('then black, as long as it is set', night.black.every(Boolean), night.black);
  check('then what comes after midnight', night.after && night.since.join() === '-1000,,-1,0,', night.since);
  check('the same picture at the same moment, whatever came before', night.same);
  check('the strobe starts from its black, the scene waits for it too', night.party.join() === ',strobe' && night.scene.join() === 'false,true', night); // prettier-ignore
  check('off: midnight as it was', JSON.stringify(night.off) === '[[-1,500,null],[0,0,null],[700,0,null]]' && night.out === 2000, night.off); // prettier-ignore

  /* ── the Demo, in the preview, paused ── */
  await page.evaluate(() => {
    Object.assign(Project.data.countdown, { on: true, clock: 'live', buildup: 60, party: false });
    Project.changed('countdown');
    window.keys = [];
    const draw = Countdown.draw;
    Countdown.draw = function (...all) {
      draw.apply(this, all);
      if (this.live) keys.push(this.drawnKey.replace(/[\d.#].*/, ''));
    };
    UI.demoCountdown(3);
  });
  await page.waitForTimeout(6500);
  const demo = await page.evaluate(() => [...new Set(keys)].join(' '));
  check('a Demo jump plays it, also paused', /grid gridblack turn/.test(demo), demo);

  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
