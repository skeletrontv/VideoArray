/* Scenes test: a saved scene is a snapshot, and the sequence only ever plays saved scenes. Replays mason's steps
 * (a green scene over a black & white one, removing the base bar, recolouring in the Scenes view) and the other
 * ways a scene could change without being saved. Opens the app in headless Chromium; needs no clips.
 *
 * node tools/scenes-test.js (npm test runs it before the smoke test)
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
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const dialogs = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    dialog.accept();
  });
  await page.goto('file://' + path.join(root, 'index.html'));
  await page.evaluate(() => localStorage.clear()); // a fresh project
  await page.reload();
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.scenesUi && Project.data);
  await page.evaluate(() => UI.setView('scenes'));

  /* What the sequence draws at `time` (as the Sequencer and the render play it, whichever view is open): the
     scene's name, its grid, and each cell's filter and source. */
  const at = (time) =>
    page.evaluate((time) => {
      const timeline = Project.data.timeline;
      const on = timeline.on;
      timeline.on = true;
      const made = Scenes.at(Project.data, time);
      timeline.on = on;
      return {
        name: made.sceneName,
        grid: `${made.cols}×${made.rows}`,
        filters: [...new Set(made.cells.map((cell) => Effects.filterFor(cell, made)))].join(','),
        cellFilters: made.cells.map((cell) => Effects.filterFor(cell, made)).join(','),
        sources: made.cells.map((cell) => (cell.source ? cell.source.id.split('-')[0] : '-')).join(','),
      };
    }, time);
  const scenes = () =>
    page.evaluate(() =>
      Project.data.scenes
        .map(
          (s) => `${s.name}:${s.data.cols}×${s.data.rows}:${s.data.look.filter}:${s.data.cells[0].source?.id}`
        )
        .join(' ')
    );
  const show = (n) => `${n.name} ${n.grid} ${n.filters} [${n.sources}]`;

  // 1. a black & white 3×3 scene "Mono", then a green 2×2 scene "Green", made the way mason makes them: the
  //    second one is set up in the working setup while Mono is open
  await page.evaluate(() => {
    const p = Project.data;
    const fill = (cols, rows, name, filter) => {
      p.cols = cols;
      p.rows = rows;
      Project.resizeCells(p);
      p.cells.forEach((cell, i) => (cell.source = { kind: 'clip', id: `${name}-${i}.mp4` }));
      p.look.filter = filter;
      Project.changed('look');
    };
    fill(3, 3, 'mono', 'bw');
    UI.newScene();
    p.scenes.at(-1).name = 'Mono';
    fill(2, 2, 'green', 'green');
    window.monoDirty = Scenes.dirty(p);
    UI.newScene();
    p.scenes.at(-1).name = 'Green';
    Project.changed('scenes');
  });
  check(
    (await scenes()) === 'Mono:3×3:bw:mono-0.mp4 Green:2×2:green:green-0.mp4',
    `edits made while Mono is open stay out of Mono until saved (${await scenes()})`
  );
  check(await page.evaluate(() => window.monoDirty), 'Mono shows unsaved changes while they are made');

  // 2. the sequence: Mono on the base layer, Green over it on layer 2, both 0–4 s
  await page.evaluate(() => {
    const p = Project.data;
    const [mono, green] = p.scenes;
    UI.setView('sequencer');
    p.timeline.bars = [];
    UI.addSceneBar(mono.id, 0, 0);
    UI.selectedBar().length = 4;
    UI.addSceneBar(green.id, 1, 0);
    UI.selectedBar().length = 4;
    p.timeline.on = true;
    Project.changed('scenes');
  });
  let now = await at(1);
  check(
    now.grid === '2×2' && now.filters === 'green' && now.sources === 'green,green,green,green',
    `Green on layer 2 over Mono shows Green's own grid and green look (${show(now)})`
  );

  // 3. remove the base bar (Delete in the Sequencer removes the selected bar): Green still shows as saved
  await page.evaluate(() => {
    const p = Project.data;
    UI.seq.selected = p.timeline.bars.find((bar) => bar.layer === 0).id;
    Preview.selected = new Set([0, 1]);
    UI.emptySelectedCells();
  });
  now = await at(1);
  const bars = await page.evaluate(() => Project.data.timeline.bars.map((b) => b.layer).join());
  check(bars === '1', `Delete in the Sequencer removes the selected bar (layers left: ${bars})`);
  check(
    now.grid === '2×2' && now.filters === 'green' && now.sources === 'green,green,green,green',
    `with the base bar gone, Green still shows exactly as saved (${show(now)})`
  );
  check(
    (await scenes()) === 'Mono:3×3:bw:mono-0.mp4 Green:2×2:green:green-0.mp4',
    `Delete in the Sequencer emptied no scene's cells (${await scenes()})`
  );
  // where nothing plays, an empty grid, never the working setup
  await page.evaluate(() => {
    const bar = Project.data.timeline.bars[0];
    bar.start = 2;
    bar.length = 2;
    Project.changed('scenes');
  });
  now = await at(1);
  check(
    now.name === 'gap' && /^[-,]+$/.test(now.sources),
    `a gap in the sequence shows nothing (${show(now)})`
  );
  const gapBefore = JSON.stringify(now);
  await page.evaluate(() => {
    Project.data.cells[0].source = { kind: 'clip', id: 'working-0.mp4' };
    Project.data.look.filter = 'red';
    Project.changed('look');
  });
  check(JSON.stringify(await at(1)) === gapBefore, 'editing the working setup does not show in a gap');
  await page.evaluate(() => {
    const bar = Project.data.timeline.bars[0];
    bar.start = 0;
    bar.length = 4;
    Project.changed('scenes');
  });

  // 4. back in Scenes, open Green and make it cyan: the sequence keeps green until Save, then plays cyan
  await page.evaluate(() => {
    UI.setView('scenes');
    const green = Project.data.scenes[1];
    if (Project.data.openScene === green.id) UI.openScene(green, { force: true });
    else UI.openScene(green);
    Project.data.look.filter = 'cyan';
    Project.changed('look');
  });
  const asked = dialogs.length;
  now = await at(1);
  check(
    now.filters === 'green' && (await scenes()).includes('Green:2×2:green'),
    `recolouring the open scene to cyan leaves the saved scene and the sequence green (${show(now)})`
  );
  const ui = await page.evaluate(() => ({
    dirty: Scenes.dirty(Project.data),
    marked: !!document.querySelector('.scene-row.open.dirty'),
    save: !UI.scenesUi.save.disabled,
  }));
  check(
    ui.dirty && ui.marked && ui.save,
    `the open scene is marked unsaved and Save is on (${JSON.stringify(ui)})`
  );
  await page.evaluate(() => UI.saveScene());
  now = await at(1);
  check(
    now.filters === 'cyan' && (await scenes()).includes('Green:2×2:cyan'),
    `Save puts cyan into the scene and the sequence (${show(now)})`
  );
  check(
    await page.evaluate(() => !Scenes.dirty(Project.data) && UI.scenesUi.save.disabled),
    'after Save nothing is unsaved'
  );
  check((await scenes()).startsWith('Mono:3×3:bw:mono-0.mp4'), 'saving Green leaves Mono alone');

  // 5. Revert: an unsaved edit goes back to the scene as saved
  const reverted = await page.evaluate(() => {
    Project.data.look.filter = 'red';
    Project.data.cells[0].source = null;
    Project.changed('look');
    UI.revertScene();
    return `${Project.data.look.filter} ${Project.data.cells[0].source?.id} ${Scenes.dirty(Project.data)}`;
  });
  check(reverted === 'cyan green-0.mp4 false', `Revert goes back to the saved scene (${reverted})`);

  // 6. opening another scene over unsaved edits asks first; the edits never reach either scene
  await page.evaluate(() => {
    Project.data.look.filter = 'amber';
    Project.changed('look');
    UI.openScene(Project.data.scenes[0]);
  });
  check(
    dialogs.length === asked + 1 && /unsaved/.test(dialogs.at(-1) || ''),
    'opening another scene asks first'
  );
  check(
    (await scenes()) === 'Mono:3×3:bw:mono-0.mp4 Green:2×2:cyan:green-0.mp4',
    `unsaved edits left behind reach no scene (${await scenes()})`
  );

  // 7. no shared objects: changing what the sequence drew, the working setup or one scene changes no other
  const shared = await page.evaluate(() => {
    const p = Project.data;
    const [mono, green] = p.scenes;
    const before = JSON.stringify(p.scenes);
    const drawn = Scenes.at(p, 1);
    drawn.cells[0].source = null;
    drawn.look.filter = 'invert';
    p.cells[0].source = null; // the working setup is Mono, opened
    p.look.filter = 'invert';
    const objects = (data) => [
      data,
      data.cells,
      ...data.cells,
      data.look,
      data.frame,
      data.swaps,
      data.logos,
      data.mosh,
    ];
    const seen = new Set(objects(p));
    const overlap = [mono.data, green.data].some((data) => objects(data).some((o) => o && seen.has(o)));
    const cross = objects(mono.data).some((o) => o && objects(green.data).includes(o));
    Project.changed('look');
    return { untouched: JSON.stringify(p.scenes) === before, overlap, cross };
  });
  check(
    shared.untouched && !shared.overlap && !shared.cross,
    `scenes share no objects with the working setup, each other or the drawn copy (${JSON.stringify(shared)})`
  );
  now = await at(1);
  check(now.filters === 'cyan', `the sequence still plays the saved Green (${show(now)})`);

  // 8. a scene with matrix groups on a higher layer covers only its groups, and those cells keep its own look
  const groups = await page.evaluate(() => {
    const p = Project.data;
    const mono = p.scenes[0];
    const grouped = JSON.parse(JSON.stringify(mono));
    Object.assign(grouped, { id: 'grouped', name: 'Grouped' });
    grouped.data.look.filter = 'magenta';
    grouped.data.cells.forEach((cell, i) => {
      cell.matrix = i < 2 ? 'A' : '';
      cell.source = { kind: 'clip', id: `grouped-${i}.mp4` };
    });
    p.scenes.push(grouped);
    UI.setView('sequencer');
    p.timeline.bars = [];
    UI.addSceneBar(mono.id, 0, 0);
    UI.selectedBar().length = 4;
    UI.addSceneBar('grouped', 1, 0);
    UI.selectedBar().length = 4;
    Project.changed('scenes');
    return UI.selectedBar().claim;
  });
  now = await at(1);
  check(groups === 'groups', `a scene with matrix groups covers its groups by default (${groups})`);
  check(
    now.grid === '3×3' &&
      now.sources === 'grouped,grouped,mono,mono,mono,mono,mono,mono,mono' &&
      now.cellFilters === 'magenta,magenta,bw,bw,bw,bw,bw,bw,bw',
    `its cells keep its magenta look over Mono's black & white (${now.cellFilters})`
  );

  // 9. the whole thing survives a reload: what was saved is what plays
  const before = JSON.stringify(await at(1));
  await page.evaluate(() => Project.save());
  await page.waitForTimeout(300); // let the browser keep localStorage before the page goes
  await page.reload();
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.scenesUi && Project.data);
  const after = JSON.stringify(await at(1));
  check(after === before, `after a reload the sequence plays the same scenes (${before} / ${after})`);

  check(!errors.length, `no page errors (${errors.join(' | ')})`);
  await browser.close();
  console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
