/* Live sources test: a generator played by a cell (a source of kind 'gen') opens no deck or decoder, draws the
 * same picture every time for the same moment, draws the same picture in the render as a direct draw, moves
 * with time and the beats, and in loop mode starts on what the end leads into. Opens the app in headless
 * Chromium; needs no clips.
 *
 * node tools/live-test.js (npm test runs it)
 */
const { chromium } = require('playwright');
const path = require('path');

const root = path.join(__dirname, '..');
const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' || /Live sources need WebGL/.test(message.text()))
      errors.push(message.text());
  });
  await page.goto('file://' + path.join(root, 'index.html'));
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveUi && Project.data);
  await page.evaluate(() => UI.setView('scenes'));

  // make one in the panel and put it in cell 1
  const setup = await page.evaluate(() => {
    UI.addLive();
    const gen = Project.data.generators[0];
    gen.pattern = 'collage';
    gen.pattern2 = 'stretch';
    gen.hits = 'chaos';
    Preview.selected = new Set([0]);
    UI.useLive();
    const cell = Project.data.cells[0];
    return {
      source: `${cell.source.kind}:${cell.source.id === gen.id}`,
      state: Schedule.at(cell, 1.5, Project.data),
      option: !!document.querySelector(`#cell-source option[value="gen:${gen.id}"]`),
      panel: UI.liveUi.pick.value === gen.id && !UI.liveUi.settings.hidden,
    };
  });
  check(setup.source === 'gen:true', 'Use in selected cells sets the cell to the live source');
  check(setup.state === null, 'the schedule gives a live cell no clip layers (no deck, no decoder)');
  check(setup.option, "the cell's source picker lists the live source");
  check(setup.panel, 'the Live sources panel shows it');

  // draw the cells straight into a full-size canvas, and hash cell 1's pixels
  const draw = (time, loop = false) =>
    page.evaluate(
      ({ time, loop }) => {
        const project = JSON.parse(JSON.stringify(Project.data));
        project.loop = { on: loop, blend: 1 };
        const layout = Layout.compute(project);
        const canvas = new OffscreenCanvas(project.width, project.height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        Compositor.cells(ctx, project, layout, () => [], true, time);
        const r = layout.rects[0];
        const data = ctx.getImageData(r.x, r.y, r.w, r.h).data;
        let hash = 0;
        let lit = 0;
        for (let i = 0; i < data.length; i += 4) {
          hash = (hash * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) >>> 0;
          if (data[i] > 20) lit++;
        }
        return { hash, lit: lit / (data.length / 4) };
      },
      { time, loop }
    );

  const a = await draw(2.37);
  const b = await draw(2.37);
  const later = await draw(5.12);
  check(a.lit > 0.005, `the cell draws characters (${(a.lit * 100).toFixed(1)}% of its pixels lit)`);
  check(a.hash === b.hash, 'the same moment draws the same picture');
  check(a.hash !== later.hash, 'a later moment draws a different picture');

  // the render: Exporter.render one frame into an output that keeps cell 1's pixels
  const rendered = await page.evaluate(async () => {
    const project = Project.data;
    const frame = Math.round(2.4 * project.fps);
    let result = null;
    const output = {
      async start(p, canvas) {
        this.canvas = canvas;
      },
      async add() {
        const layout = Layout.compute(project);
        const r = layout.rects[0];
        const data = this.canvas.getContext('2d').getImageData(r.x, r.y, r.w, r.h).data;
        let hash = 0;
        for (let i = 0; i < data.length; i += 4)
          hash = (hash * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) >>> 0;
        result = hash;
      },
      async finish() {
        return 'test';
      },
      abort() {},
    };
    await Exporter.render(project, output, () => {}, { first: frame, last: frame + 1, total: frame + 1 });
    return { hash: result, time: frame / project.fps };
  });
  const direct = await draw(rendered.time);
  check(rendered.hash === direct.hash, 'the render draws the same picture as a direct draw of that moment');

  // loop mode: time 0 shows where the end leads (the state at the loop's length)
  const length = await page.evaluate(() => Project.data.exportDuration);
  const start = await draw(0, true);
  const end = await draw(length, true);
  check(start.hash === end.hash, 'in loop mode the first frame matches what the end leads into');

  // a deleted generator: the cell keeps its source and draws black
  const gone = await page.evaluate(() => {
    UI.liveId = Project.data.generators[0].id;
    UI.removeLive();
    return Project.data.cells[0].source && Project.data.cells[0].source.kind;
  });
  const black = await draw(2.37);
  check(gone === 'gen' && black.lit === 0, 'deleting a live source leaves its cells black, source kept');

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  if (failures.length) {
    console.log(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
})();
