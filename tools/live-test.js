/* Live sources test: a generator played by a cell (a source of kind 'gen') opens no deck or decoder, draws the
 * same picture every time for the same moment, draws the same picture in the render as a direct draw, moves
 * with time and the beats, and in loop mode starts on what the end leads into. Cells playing one recipe differ
 * (recipe.vary) and stay deterministic; a recipe in one of your folders plays through swaps like a clip, drawn
 * the same in the preview (no deck) and the render (no reader). Opens the app in headless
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
  const draw = (time, loop = false, index = 0) =>
    page.evaluate(
      ({ time, loop, index }) => {
        const project = JSON.parse(JSON.stringify(Project.data));
        project.loop = { on: loop, blend: 1 };
        const layout = Layout.compute(project);
        const canvas = new OffscreenCanvas(project.width, project.height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const pictures = (i) => {
          const state = Schedule.at(project.cells[i], time, project);
          return state
            ? state.layers.map((layer) => Generators.picture(layer, project, project.cells[i]))
            : [];
        };
        Compositor.cells(ctx, project, layout, pictures, true, time);
        const r = layout.rects[index];
        const data = ctx.getImageData(r.x, r.y, r.w, r.h).data;
        let hash = 0;
        let lit = 0;
        for (let i = 0; i < data.length; i += 4) {
          hash = (hash * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) >>> 0;
          if (data[i] > 20) lit++;
        }
        return { hash, lit: lit / (data.length / 4) };
      },
      { time, loop, index }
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

  // per cell: two cells playing the same recipe differ ('own', the default), and are alike with 'Same'
  await page.evaluate(() => {
    Project.data.cells[1].source = { ...Project.data.cells[0].source };
    Project.changed('cells');
  });
  const one = await draw(2.37, false, 0);
  const two = await draw(2.37, false, 1);
  const twoAgain = await draw(2.37, false, 1);
  check(
    one.hash !== two.hash && two.hash === twoAgain.hash,
    'cells playing one live source differ, each the same every time'
  );
  await page.evaluate(() => {
    Project.data.generators[0].vary = 'off';
    Project.changed('generators');
  });
  const sameA = await draw(2.37, false, 0);
  const sameB = await draw(2.37, false, 1);
  check(sameA.hash === sameB.hash, "with Cells: Same they're alike");
  await page.evaluate(() => {
    Project.data.generators[0].vary = 'offset';
    Project.changed('generators');
  });
  const offA = await draw(2.37, false, 0);
  const offB = await draw(2.37, false, 1);
  check(offA.hash !== offB.hash, 'with Cells: Offset they differ');

  // in a folder: a bin holding the recipe, swapping in cell 3, plays it as a clip layer
  const folder = await page.evaluate(() => {
    const gen = Project.data.generators[0];
    gen.hits = 'off'; // a blackout hit would leave nothing lit to check
    Project.data.bins.push({ id: 'bin-live', name: 'Mixed', colour: 'none', parent: '', clipIds: [gen.id] });
    Project.changed('bins');
    const cell = Project.data.cells[2];
    cell.source = { kind: 'bin', id: 'bin-live' };
    cell.swaps = 'on';
    Project.changed('cells');
    const state = Schedule.at(cell, 3.1, Project.data);
    const layer = state && state.layers[0];
    return {
      playlist: Media.playlistFor(cell.source).map((clip) => clip.live || clip.id),
      live: !!(layer && layer.clip.live === gen.id),
      now: layer ? layer.now : null,
      listed: UI.browserClips().some((clip) => clip.live === gen.id),
    };
  });
  check(folder.playlist.length === 1 && folder.live, 'a folder holding a live source plays it as a clip');
  check(folder.now === 3.1, 'its layers carry the composition time (for the sound)');
  check(folder.listed, "the Library's file list shows live sources, to drag into folders");
  const fromBin = await draw(3.1, false, 2);
  check(fromBin.lit > 0.005, `a live source from a folder draws (${(fromBin.lit * 100).toFixed(1)}% lit)`);
  const renderedBin = await page.evaluate(async () => {
    const project = Project.data;
    const frame = Math.round(3.1 * project.fps);
    let result = null;
    const output = {
      async start(p, canvas) {
        this.canvas = canvas;
      },
      async add() {
        const r = Layout.compute(project).rects[2];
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
  const directBin = await draw(renderedBin.time, false, 2);
  check(renderedBin.hash === directBin.hash, "the render draws a folder's live source as a direct draw does");
  const preview = await page.evaluate(async () => {
    Clock.seek ? Clock.seek(3.1) : (Clock.time = 3.1);
    Preview.dirty = true;
    await new Promise((resolve) => setTimeout(resolve, 400));
    const player = Preview.players[2];
    const pictures = player.pictures();
    return {
      pictures: Array.isArray(pictures) ? pictures.length : pictures,
      decks: player.decks.filter((deck) => deck.fileId).length,
    };
  });
  check(
    preview.pictures >= 1 && preview.decks === 0,
    `the preview draws it with no deck open (${JSON.stringify(preview)})`
  );

  // saved reactions missing or null get their defaults (opening an input refreshes them all)
  const reactions = await page.evaluate(() => {
    const project = Project.normalise({ audio: { react: { pulse: null, flash: { amount: 0.4 } } } });
    return (
      Object.keys(REACT_TARGETS).every(
        (name) => project.audio.react[name] && project.audio.react[name].input
      ) && project.audio.react.flash.amount === 0.4
    );
  });
  check(reactions, 'saved reactions that are missing or null get their defaults');

  // a deleted generator: the cell keeps its source and draws black
  const gone = await page.evaluate(() => {
    UI.liveId = Project.data.generators[0].id;
    UI.removeLive();
    return Project.data.cells[0].source && Project.data.cells[0].source.kind;
  });
  const binAfter = await page.evaluate(() => Media.bin('bin-live').clipIds.length);
  check(binAfter === 0, 'deleting a live source takes it out of folders');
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
