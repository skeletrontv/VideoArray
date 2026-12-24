/* Live files test: live sources as files in the Library. They're listed in a folder of their own (not drafts), with a
 * picture each; dragged onto cells, alone or as the whole folder; sorted into your folders, starred, tagged, renamed
 * and deleted (undo brings one back) in the Library view, where Details plays the picked one; and picked in the cell's
 * and Fill's lists. Opens the app in headless Chromium; needs no clips.
 *
 * node tools/livefiles-test.js (npm test runs it)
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
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  let asked = 0;
  page.on('dialog', (dialog) => {
    asked++;
    dialog.accept();
  });
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);

  // ── the Library's list, in the Scenes view ──
  const none = await page.evaluate(() => Media.folderList().length);
  await page.evaluate(() => {
    const make = (look, id, more) => ({
      ...Generators.defaults(),
      ...GEN_LOOK_BASE,
      ...GEN_LOOKS[look][1],
      id,
      name: id,
      seed: 7,
      ...more,
    });
    Project.data.generators = Generators.normalise([
      make('mission', 'one'),
      make('circuit', 'two'),
      make('nodes', 'three'),
      make('nodes', 'draft', { draft: true }),
    ]);
    Object.assign(Project.data, { cols: 2, rows: 2 });
    Project.resizeCells();
    Project.changed('all');
    UI.setView('scenes');
  });
  check(none === 0, 'without live sources there is no folder of them');
  const folder = page.locator('#library-list .folder', { hasText: 'Live sources' });
  await folder.click();
  const rows = page.locator('#library-list .clip[data-live]');
  check(
    (await rows.locator('.name').allTextContents()).join() === 'one,two,three',
    'the Library has a Live sources folder with the sent ones, not the drafts'
  );
  await page.waitForFunction(
    () => document.querySelectorAll('#library-list [data-live] img').length === 3,
    null,
    { timeout: 90000 }
  );
  const pictures = await page.evaluate(async () => {
    const lit = [];
    for (const img of document.querySelectorAll('#library-list [data-live] img')) {
      await img.decode();
      const canvas = new OffscreenCanvas(96, 54);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, 96, 54);
      lit.push(data.filter((value, i) => i % 4 < 3 && value > 60).length);
    }
    return lit;
  });
  check(
    pictures.every((lit) => lit > 20),
    `each row has a picture of it (${pictures.join(', ')} lit)`
  );
  await page.waitForTimeout(500);
  check(await page.evaluate(() => !LiveThumbs.timer), 'nothing goes on once they are made');

  // ── onto cells ──
  const cell = (n) => page.locator(`.cell-box[data-index="${n}"]`);
  const sources = () => page.evaluate(() => Project.data.cells.map((c) => UI.sourceValue(c.source)));
  await rows.nth(1).dragTo(cell(0));
  check((await sources())[0] === 'gen:two', 'a row dropped on a cell plays there');
  await page.evaluate(() => (Preview.select(1), Preview.select(2, true)));
  await rows.nth(2).dragTo(cell(2));
  check((await sources()).join() === 'gen:two,gen:three,gen:three,', 'on a selected cell: all the selected');
  await folder.dragTo(cell(3));
  const played = await page.evaluate(() => {
    const cell = Project.data.cells[3];
    const at = (t) =>
      Schedule.at(cell, t)
        .layers.map((layer) => layer.clip.live)
        .join();
    const L = Generators.LENGTH;
    return [cell.source.id === Generators.FOLDER, at(1), at(L + 1), at(2 * L + 1)].join();
  });
  check(played === 'true,one,two,three', `the whole folder plays one after another (${played})`);
  const added = await page.evaluate(() => {
    UI.addLive();
    const n = Media.playlistFor(Project.data.cells[3].source).length;
    const cycle = Schedule.cycleLength(Project.data.cells[3]);
    Project.undo();
    return [n, cycle / Generators.LENGTH, Media.playlistFor(Project.data.cells[3].source).length].join();
  });
  check(added === '4,4,3', `one made later joins it, and undo takes it out (${added})`);

  const lists = await page.evaluate(() => {
    const values = (node) => [...node.querySelectorAll('option')].map((option) => option.value);
    const cell = values($('#cell-source'));
    const fill = Fill.folder(Generators.FOLDER);
    Fill.apply({ folder: Generators.FOLDER, each: 'clip', start: 'synced' });
    const filled = Project.data.cells.map((c) => UI.sourceValue(c.source)).join();
    Project.undo();
    return {
      cell: ['gen:one', 'gen:two', 'gen:three', `folder:${Generators.FOLDER}`].every(
        (value) => cell.filter((other) => other === value).length === 1
      ),
      fill: fill.ids.length === 3 && filled === 'gen:one,gen:two,gen:three,gen:one',
      missing: Bundle.missing().length === 0,
    };
  });
  check(lists.cell, "the cell's Source lists the folder and each of them once");
  check(lists.fill, 'Fill deals them out, one a cell');
  check(lists.missing, 'the project counts nothing as missing');

  // ── favourites ──
  await rows.nth(0).locator('.star').click();
  check(
    await page.evaluate(
      () =>
        Media.favourites()
          .map((clip) => clip.id)
          .join() === 'one'
    ),
    '☆ puts one among the favourites'
  );

  // ── the Library view ──
  await page.evaluate(() => UI.setView('library'));
  await page.getByRole('button', { name: '+ New folder' }).click();
  const all = page.locator('.br-all tbody tr');
  await page.locator('.br-filters button', { hasText: 'Live' }).click();
  check((await all.count()) === 3, 'All files can show only the live ones');
  await all.filter({ hasText: 'one' }).click();
  await all.filter({ hasText: 'two' }).click({ modifiers: ['Control'] });
  await all.filter({ hasText: 'two' }).dragTo(page.locator('.br-bin').first());
  const inBin = () => page.evaluate(() => Project.data.bins[0].clipIds.join());
  check((await inBin()) === 'one,two', 'several go into a folder at once');

  // the folders on the far right, the open one's files left of them; the app's own folders under yours
  const panes = await page.evaluate(() =>
    ['.br-player', '.br-all', '.br-in-bin', '.br-tree'].map((name) => $(name).getBoundingClientRect().left)
  );
  check(
    panes.every((left, i) => !i || left > panes[i - 1]),
    'left to right: Details, All files, the open folder, the folders'
  );
  await page.evaluate(() => {
    const clip = {
      id: 'Loops/round.mp4',
      name: 'round.mp4',
      folderId: 'Loops',
      status: 'ready',
      duration: 2,
    };
    Media.clips.set(clip.id, { ...clip, width: 320, height: 180, codec: 'avc', thumb: 'data:,' });
    Media.folders.set('Loops', { id: 'Loops', name: 'Loops', clipIds: [clip.id] });
    UI.refreshBrowser();
  });
  const names = () => page.locator('.br-bin .name').allTextContents();
  check((await names()).join() === 'New folder,Loops,Live sources', "the app's folders are under yours");
  const inside = page.locator('.br-in-bin tbody tr');
  await page.locator('.br-bin', { hasText: 'Loops' }).click();
  check((await inside.allTextContents()).join().includes('round.mp4'), 'Loops opens');
  const app = page.locator('.br-bin', { hasText: 'Live sources' });
  await app.click();
  check((await inside.count()) === 3, 'Live sources opens');
  const before = await page.evaluate(() => JSON.stringify(Project.data));
  await all.filter({ hasText: 'one' }).dragTo(app);
  await all.filter({ hasText: 'one' }).dragTo(page.locator('.br-in-bin'));
  await inside.nth(0).dragTo(inside.nth(2));
  check((await page.evaluate(() => JSON.stringify(Project.data))) === before, 'nothing can be dropped in it');
  const fromApp = await page.evaluate(() => {
    const cells = JSON.stringify(Project.data.cells);
    Preview.select(0);
    UI.useBinInCells();
    const source = Project.data.cells[0].source;
    Project.undo();
    return source.kind === 'folder' && Media.sourceExists(source) && JSON.stringify(Project.data.cells) === cells;
  });
  check(fromApp, 'Use in selected cells plays it');
  await inside.filter({ hasText: 'three' }).dragTo(page.locator('.br-bin').first());
  check((await inBin()) === 'one,two,three', 'its files can be dragged into yours');
  await page.locator('.br-bin').first().click();
  await inside.filter({ hasText: 'three' }).locator('.br-x').click();
  check((await inBin()) === 'one,two', 'and ✕ there only takes one out');
  await all.filter({ hasText: 'three' }).dragTo(page.locator('.br-in-bin'));
  check((await inBin()) === 'one,two,three', "dropped on the open folder's files, it goes in too");
  await page.evaluate(() => UI.takeOutOfBin(['three']));
  await page.evaluate(() => (Media.clips.delete('Loops/round.mp4'), Media.folders.delete('Loops')));
  await page.locator('.br-filters button', { hasText: 'Unused' }).click();
  check((await all.count()) === 0, 'Unused leaves out those in cells');
  await page.locator('.br-filters button', { hasText: 'Live' }).click();

  await all.filter({ hasText: 'one' }).click();
  const moving = await page.evaluate(async () => {
    const canvas = UI.browserUi.live;
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    for (let n = 0; n < 200 && !UI.livePlayer.shown; n++) await wait(100);
    const picture = () => canvas.toDataURL();
    const first = picture();
    await wait(1500);
    const second = picture();
    canvas.click();
    await wait(1000);
    const held = picture();
    await wait(1000);
    const out = { moves: first !== second, holds: held === picture(), sleeps: !UI.livePlayer.looping };
    canvas.click();
    return out;
  });
  check(moving.moves, 'Details plays the picked one');
  check(moving.holds && moving.sleeps, 'a click holds it, and nothing runs then');
  await page.locator('.br-details input').fill('Harbour');
  await page.locator('.br-details input').press('Enter');
  const renamed = await page.evaluate(() => [
    Generators.find(Project.data, 'one').name,
    Media.sourceName({ kind: 'gen', id: 'one' }),
  ]);
  check(renamed.join() === 'Harbour,≋ Harbour', 'its name changes in Details');

  await all.filter({ hasText: 'two' }).locator('.br-x').click();
  const gone = await page.evaluate(() => ({
    left: Generators.sent()
      .map((gen) => gen.id)
      .join(),
    bin: Project.data.bins[0].clipIds.join(),
  }));
  check(
    asked === 1 && gone.left === 'one,three' && gone.bin === 'one',
    '✕ deletes one, asking when cells play it'
  );
  const back = await page.evaluate(() => {
    Project.undo();
    return `${Generators.sent().length} ${Project.data.bins[0].clipIds.join()}`;
  });
  check(back === '3 one,two', 'one undo brings it back, in its folder too');
  await all.filter({ hasText: 'three' }).click();
  await page.locator('.br-details button', { hasText: 'Edit' }).click();
  const edit = await page.evaluate(() => [UI.view, UI.liveGen().id].join());
  check(edit === 'sources,three', 'Edit opens it in the Live view');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => !UI.livePlayer.looping), 'Details stops when the view is left');

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  if (failures.length) {
    console.log(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
})();
