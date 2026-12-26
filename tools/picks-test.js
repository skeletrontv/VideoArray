/* Lists test: several rows picked at once (picks.js). In every list Ctrl + click picks one more row and Shift + click a
 * run, a plain click goes back to one, and a button (or Delete) on one of the picked rows does all of them, in one undo
 * step; on a row that isn't picked, just that one. The Live view's list keeps to half its panel and scrolls, with its
 * buttons and Update in Scenes in view, also in a small window. Opens the app in headless Chromium; needs no clips.
 *
 * node tools/picks-test.js (npm test runs it)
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
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error.stack)));
  const asked = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.message());
    dialog.accept();
  });
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);

  const ctrl = { modifiers: ['Control'] };
  const shift = { modifiers: ['Shift'] };
  const rows = (list) => page.locator(`${list} [data-pick]`);
  const picked = (list) =>
    page.evaluate(
      (list) =>
        [...document.querySelectorAll(`${list} [data-pick]`)]
          .map((node, n) => (node.classList.contains('picked') ? n : -1))
          .filter((n) => n >= 0)
          .join(),
      list
    );
  const undo = () => page.evaluate(() => Project.undo());
  const project = (read) => page.evaluate(`((data) => ${read})(Project.data)`);

  // ── the Live view ──
  await page.evaluate(() => {
    const gens = Array.from({ length: 24 }, (_, n) => ({
      ...Generators.defaults(),
      id: `g${n}`,
      name: `Source ${n}`,
    }));
    Project.data.generators = Generators.normalise(gens);
    Project.changed('bins', { apart: true });
    UI.setView('sources');
    for (const n of [2, 4, 5]) {
      UI.liveId = `g${n}`;
      UI.liveEditable().seed = 5;
    }
    UI.liveId = 'g0';
    Project.changed('generators', { apart: true });
  });
  await page.waitForTimeout(400);
  const live = rows('.live-list');
  const shape = () =>
    page.evaluate(() => {
      const box = (node) => node.getBoundingClientRect();
      const ui = UI.liveViewUi;
      const buttons = [ui.make, ui.copy, ui.remove, ui.send, ui.asNew, ui.undo].filter((b) => b.offsetParent);
      const [panel, list] = [box(document.querySelector('#left')), box(ui.list)];
      return {
        share: list.height / panel.height,
        scrolls: ui.list.scrollHeight > ui.list.clientHeight + 5,
        seen: buttons.every((b) => box(b).top >= list.bottom && box(b).bottom <= panel.bottom),
        count: buttons.length,
      };
    });
  await live.nth(2).click();
  for (const [width, height] of [
    [1366, 768],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    const got = await shape();
    check(
      got.share <= 0.505 && got.share > 0.4 && got.scrolls && got.seen && got.count === 6,
      `${width}×${height}: the list is half the panel and scrolls, its buttons stay in view ${JSON.stringify(got)}`
    );
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.evaluate(() => {
    UI.liveViewUi.where.value = 'cells';
    UI.refreshLiveView();
  });
  check((await shape()).seen, 'also with the little grid of cells open');
  await page.evaluate(() => {
    UI.liveViewUi.where.value = 'list';
    UI.refreshLiveView();
  });
  await live.nth(5).click(shift);
  check((await picked('.live-list')) === '2,3,4,5', 'Shift + click picks a run');
  await live.nth(3).click(ctrl);
  await live.nth(7).click(ctrl);
  check((await picked('.live-list')) === '2,4,5,7', 'Ctrl + click takes one out and adds one');
  check((await page.evaluate(() => UI.liveId)) === 'g2', 'the one shown stays');
  const send = await page.evaluate(() => UI.liveViewUi.send.textContent);
  check(send === 'Update 3 in Scenes', `the button says what it does: ${send}`);
  const drafts = `data.generators.filter((gen) => gen.draft).length`;
  await page.evaluate(() => UI.liveViewUi.send.click());
  check(
    (await project(drafts)) === 0 &&
      (await project(`data.generators.filter((g) => g.seed === 5).length`)) === 3,
    'Update in Scenes updates every picked one'
  );
  await undo();
  check((await project(drafts)) === 3, 'and one undo takes it all back');
  await live.nth(2).click();
  await live.nth(4).click(ctrl);
  await page.evaluate(() => UI.liveViewUi.undo.click());
  check((await project(drafts)) === 1, 'Undo the changes does the picked ones');
  await undo();
  await live.nth(10).click();
  await live.nth(12).click(shift);
  await page.evaluate(() => UI.liveViewUi.copy.click());
  check(
    (await project('data.generators.length')) === 30 && (await picked('.live-list')) === '24,25,26',
    'Duplicate copies all three, and picks the copies'
  );
  await page.evaluate(() => UI.sendLive('all'));
  check(
    (await project('new Set(data.cells.map((cell) => cell.source.id)).size')) === 3,
    'sent into every cell, they are dealt out in turn'
  );
  await undo();
  await undo();
  check((await project('data.generators.length')) === 27, 'two undos take that back');
  await live.nth(20).click();
  await live.nth(22).click(shift);
  await page.evaluate(() => UI.liveViewUi.remove.click());
  check((await project('data.generators.length')) === 24, '✕ deletes the picked ones');
  await undo();
  await live.nth(20).click();
  await live.nth(23).click(shift);
  await page.keyboard.press('Delete');
  check((await project('data.generators.length')) === 23, 'and so does Delete');
  await undo();
  check((await project('data.generators.length')) === 27, 'one undo brings them back');
  await live.nth(1).click();
  await page.keyboard.press('Delete');
  check((await project('data.generators.length')) === 27, 'with one picked, Delete leaves the list alone');

  // ── scenes ──
  await page.evaluate(() => {
    UI.setView('scenes');
    for (let n = 0; n < 5; n++) UI.newScene();
  });
  const scenes = rows('#scenes');
  const open = () => project('data.scenes.findIndex((scene) => scene.id === data.openScene)');
  await scenes.nth(0).locator('input').click();
  check((await open()) === 0, 'a click opens a scene');
  await scenes.nth(2).locator('input').click(shift);
  check(
    (await picked('#scenes')) === '0,1,2' && (await open()) === 0,
    'Shift + click picks, and opens nothing'
  );
  await scenes.nth(1).getByText('⧉').click();
  check(
    (await project('data.scenes.map((s) => s.name).join()')) ===
      'Scene 1,Scene 1 copy,Scene 2,Scene 2 copy,Scene 3,Scene 3 copy,Scene 4,Scene 5',
    '⧉ copies each, after itself'
  );
  await undo();
  asked.length = 0;
  await scenes.nth(3).locator('input').click(ctrl);
  await scenes.nth(0).locator('input').click(ctrl);
  await scenes.nth(3).locator('button', { hasText: '×' }).click();
  check(
    (await project('data.scenes.map((s) => s.name).join()')) === 'Scene 1,Scene 5' &&
      asked.length === 1 &&
      /3 scenes/.test(asked[0]),
    `× deletes the picked ones, asking once (${asked})`
  );
  await undo();
  check((await project('data.scenes.length')) === 5, 'one undo brings them back');
  await scenes.nth(0).locator('input').click();
  await scenes.nth(1).locator('input').click(ctrl);
  await scenes.nth(4).locator('button', { hasText: '×' }).click();
  check((await project('data.scenes.length')) === 4, '× on another row deletes just that one');

  // ── presets ──
  await page.evaluate(() => {
    Presets.add('Look', ['look']);
    Project.data.look.grain = 0.5;
    Presets.add('Mosh', ['mosh']);
    Presets.add('Frame', ['frame']);
    document.querySelector('section[data-key="presets"]').classList.remove('collapsed');
  });
  const presets = rows('#presets');
  await presets.nth(0).locator('input').click();
  await presets.nth(1).locator('input').click(ctrl);
  const steps = await page.evaluate(() => Project.history.past.length);
  await presets.nth(0).getByText('Apply').click();
  check((await page.evaluate(() => Project.history.past.length)) - steps <= 1, 'Apply is one undo step');
  await presets.nth(1).locator('button', { hasText: '×' }).click();
  check(
    (await page.evaluate(() => Presets.list.map((p) => p.name).join())) === 'Frame',
    '× deletes both presets'
  );

  // ── the library: folders and files, logos ──
  await page.evaluate(async () => {
    const file = (name, type) =>
      new File([type ? '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' : 'x'], name, {
        type,
      });
    const entry = (name, type) => ({ path: name, file: file(name.split('/').pop(), type) });
    Library.add(
      ['A/1.mp4', 'A/2.mp4', 'A/3.mp4', 'B/4.mp4'].map((name) => entry(name)),
      { asFolders: true }
    );
    Images.add(['L/a.svg', 'L/b.svg', 'L/c.svg'].map((name) => entry(name, 'image/svg+xml')));
  });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const [a] = Project.data.bins;
    UI.openFolders.add(`bin:${a.id}`);
    UI.openImageFolders.add(Images.folderList()[0].id);
    UI.refreshLibrary();
    UI.refreshImages();
  });
  const files = page.locator('#library-list .clip[data-clip]');
  check((await files.count()) === 3, 'three files in the open folder');
  await files.nth(0).click();
  await files.nth(1).click(ctrl);
  await files.nth(1).hover();
  await files.nth(1).locator('button.remove').click();
  check(
    (await page.evaluate(() => [...Media.clips.values()].map((c) => c.name).join())) === '3.mp4,4.mp4',
    '✕ removes both files'
  );
  const folders = page.locator('#library-list .folder[data-bin]');
  const before = await folders.count();
  await folders.nth(0).click(ctrl);
  await folders.nth(1).click(ctrl);
  await folders.nth(1).hover();
  await folders.nth(1).locator('button.remove').click();
  check(
    before === 2 && (await folders.count()) === 0 && (await page.evaluate(() => Media.clips.size)) === 0,
    '✕ removes both folders and what is in them'
  );
  await page.evaluate(() => UI.setView('library'));
  const images = page.locator('#image-list .image-row');
  await images.nth(0).click();
  await images.nth(1).click(shift);
  await images.nth(1).hover();
  await images.nth(1).locator('button.remove').click();
  check((await page.evaluate(() => Images.images.size)) === 1, '✕ removes both logos');

  // ── your folders in the browser ──
  await page.evaluate(() => {
    for (let n = 0; n < 4; n++) UI.newBin('');
    document.activeElement.blur();
  });
  const bins = rows('.br-tree');
  await bins.nth(0).click();
  await bins.nth(2).click(shift);
  await page.locator('.br-swatch[title]').nth(2).click();
  check(
    (await project("data.bins.filter((bin) => bin.colour !== 'none').length")) === 3,
    'a colour goes on every picked folder'
  );
  await bins.nth(1).dragTo(bins.nth(3));
  check(
    (await project('data.bins.filter((bin) => bin.parent === data.bins[3].id).length')) === 3,
    'dragged onto another, they all go inside'
  );
  await undo();
  await bins.nth(0).click();
  await bins.nth(1).click(ctrl);
  await bins.nth(1).locator('.br-x').click();
  check((await project('data.bins.length')) === 2, '✕ deletes both folders');
  await undo();
  check((await project('data.bins.length')) === 4, 'one undo brings them back');

  // ── the wall ──
  await page.evaluate(() => {
    Project.data.wall = Object.assign(Wall.defaults(), Wall.plan('cross', Project.data.cells.length));
    Project.changed('wall', { apart: true });
    UI.setView('wall');
  });
  const screens = rows('.wall-screens');
  const all = await screens.count();
  await screens.nth(0).locator('input').click();
  await screens.nth(2).locator('input').click(shift);
  await screens.nth(1).locator('select').nth(1).selectOption('90');
  check(
    (await project('data.wall.screens.filter((s) => s.rotate === 90).length')) === 3,
    'Turn turns every picked screen'
  );
  await screens.nth(1).locator('button', { hasText: '×' }).click();
  check((await screens.count()) === all - 3, '× takes them out');
  await undo();
  await page.evaluate(async () => {
    for (const name of ['a', 'b', 'c']) await Wall.saveSetup(Project.data.wall, name);
  });
  const walls = page.locator('#wall .wall-setup');
  await walls.nth(0).locator('img').click();
  await walls.nth(1).locator('img').click(ctrl);
  await walls.nth(0).locator('button', { hasText: '×' }).click();
  await page.waitForFunction(() => Wall.setups.length === 1, null, { timeout: 5000 }).catch(() => {});
  check((await walls.count()) === 1, '× deletes both saved walls');

  check(!errors.length, `no errors ${errors.join('\n')}`);
  await browser.close();
  if (failures.length) {
    console.log(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log('\nAll list checks passed');
})();
