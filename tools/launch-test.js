/* Launch window test: what could lose work. The first time there's nothing to continue; Continue is one press of
 * Enter, also after a reload in the middle of a show; the X and Create start a new project and keep the last one in
 * Recent, whole and with its picture; a recent project opens as it was left when its zip has moved, or when Chrome
 * may not read it; an older save of the project that's here doesn't take its place in Recent; a browser with no
 * room asks first. Also: no shortcut or click reaches the app behind it, File › Recent… comes back without
 * losing anything, #continue skips it, and it fits its window in the three themes. No clips.
 *
 * node tools/launch-test.js (npm test runs it). Needs Playwright (with Chromium).
 */
const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');

const root = path.join(__dirname, '..');
const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

/* on localhost, where the page's own storage can stand in for files on disk (as tools/bundle-test.js) */
function serve() {
  const types = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
  const server = http.createServer((request, response) => {
    const file = path.join(root, path.normalize(decodeURIComponent(request.url.split('?')[0])));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': types[file.split('.').pop()] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

(async () => {
  const server = await serve();
  const address = `http://127.0.0.1:${server.address().port}/index.html`;
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => {
    window.showOpenFilePicker = async () => [
      await (await navigator.storage.getDirectory()).getFileHandle(window.picks || 'show.zip'),
    ];
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  let said = '';
  let answer = true;
  page.on('dialog', (dialog) => {
    said = dialog.message();
    answer ? dialog.accept() : dialog.dismiss();
  });
  const ready = () =>
    page.waitForFunction(() => typeof UI !== 'undefined' && UI.launch && UI.launching() && Library.restored);
  const closed = () => page.waitForFunction(() => !UI.launching() && !UI.launchBusy);
  const reload = async () => {
    await page.reload();
    await ready();
  };
  // the project, as text, without the id an opened file gets
  const text = () => page.evaluate(() => JSON.stringify({ ...Project.data, id: '' }));
  const names = () => page.locator('.launch-list .launch-name').allTextContents();
  const listed = (count) =>
    page.waitForFunction((count) => document.querySelectorAll('.launch-list button').length === count, count);
  const window_ = page.locator('.launch-window');
  const recent = (name) => window_.getByRole('option', { name });
  const focused = () => page.evaluate(() => document.activeElement.textContent || document.activeElement.id);
  // something to lose: a live source in every cell, drawn
  const work = async (rows) => {
    await page.evaluate((rows) => {
      const gen = { ...Generators.defaults(), ...GEN_LOOK_BASE, ...GEN_LOOKS.ridges[1], id: 'one' };
      Project.data.generators = Generators.normalise([gen]);
      Project.data.rows = rows;
      Project.resizeCells();
      for (const cell of Project.data.cells) cell.source = { kind: 'gen', id: 'one' };
      Project.changed('generators');
    }, rows);
    await page.waitForFunction(() => Recents.picture());
  };

  // ── the first time ──
  await page.goto(address);
  await ready();
  check(
    !(await window_.getByRole('button', { name: 'Continue' }).isVisible()) &&
      (await focused()) === 'launch-name' &&
      /listed here/.test(await page.locator('.launch-list').textContent()),
    'the first time there is nothing to continue, and the cursor is in the name'
  );
  const version = await page.locator('.brand-version').textContent();
  check(
    (await page.locator('.launch-art small').textContent()) === version &&
      (await page.locator('.launch-art a').getAttribute('href')) === 'https://skeletron.tv',
    `it says the version (${version}) and links to Skeletron.tv`
  );
  await page.keyboard.type('Midnight 1');
  await page.keyboard.press('Enter');
  await closed();
  check(
    await page.evaluate(() => Project.data.name === 'Midnight 1' && UI.view === 'scenes'),
    'a name and Enter start a project of that name; its digits switch no views'
  );
  await work(2);
  const midnight = await text();

  // ── a reload in the middle of a show ──
  await page.evaluate(() => Clock.play());
  await reload();
  check((await focused()) === 'Continue', 'after a reload Continue has the focus');
  const behind = await page.evaluate(() => ({ playing: Clock.playing, view: UI.view }));
  await page.keyboard.press('Space');
  await page.keyboard.press('3');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  await page.mouse.click(60, 160);
  await page.waitForTimeout(150);
  check(
    (await page.evaluate(() => UI.launching() && !Clock.playing && UI.view)) === behind.view &&
      (await text()) === midnight,
    'keys and clicks reach nothing behind the window'
  );
  await page.keyboard.press('Enter');
  await closed();
  check(
    (await text()) === midnight,
    'Enter, also after a click beside the window, goes on with the project as it was'
  );
  await page.keyboard.press('Space');
  check(await page.evaluate(() => Clock.playing), 'and Space plays at once');

  // ── X ──
  await reload();
  await page.click('.launch-x');
  await closed();
  check(
    await page.evaluate(() => Recents.untouched() && Project.data.name === 'VideoArrayProject'),
    'the X starts VideoArrayProject'
  );
  await reload();
  await listed(1);
  check(
    (await names())[0] === 'Midnight 1' &&
      (await page.evaluate(async () => (await Recents.list())[0].thumb.length > 1000)) &&
      !(await window_.getByRole('button', { name: 'Continue' }).isVisible()),
    'and the last project is in Recent, with its picture'
  );
  await page.click('.launch-x');
  await closed();
  await reload();
  await listed(1);
  check(true, 'empty projects don’t pile up there');
  await recent('Midnight 1').dblclick();
  await closed();
  check((await text()) === midnight, 'a double-click opens it exactly as it was');
  await page.waitForTimeout(400);

  // ── Create, with and without a name ──
  await reload();
  await window_.getByRole('button', { name: 'Create' }).click();
  await closed();
  await work(3);
  await reload();
  await window_.getByRole('button', { name: 'Create' }).click();
  await closed();
  check(
    (await page.evaluate(() => Project.data.name)) === 'VideoArrayProject 2',
    'without a name the next one is VideoArrayProject 2'
  );
  await reload();
  await listed(2);
  check(
    String(await names()) === 'VideoArrayProject,Midnight 1',
    `both are in Recent, the latest first (${await names()})`
  );
  await recent('VideoArrayProject').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await closed();
  check((await text()) === midnight, 'the arrows and Enter open one too');

  // ── from the File menu ──
  const menu = async () => {
    await page.click('#file');
    await page.getByRole('menuitem', { name: 'Recent' }).click();
    await ready();
  };
  await menu();
  check(
    (await names()).length <= 1 && !(await names()).includes('Midnight 1'),
    'the project here isn’t in the list'
  );
  await page.click('.launch-x');
  await closed();
  await menu();
  await page.keyboard.press('Escape');
  await closed();
  check((await text()) === midnight, 'opened from the File menu, the X and Escape only close it');

  // ── a zip that moves, or that Chrome may not read ──
  await page.evaluate(async () => {
    const seconds = 1;
    const canvas = new OffscreenCanvas(320, 180);
    const out = new Mediabunny.Output({
      format: new Mediabunny.Mp4OutputFormat(),
      target: new Mediabunny.BufferTarget(),
    });
    const codec = await Mediabunny.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1', 'vp8']);
    const source = new Mediabunny.CanvasSource(canvas, { codec, bitrate: 2e5 });
    out.addVideoTrack(source, { frameRate: 10 });
    await out.start();
    const ctx = canvas.getContext('2d');
    for (let i = 0; i < 10 * seconds; i++) {
      ctx.fillStyle = `hsl(${i * 30} 90% 50%)`;
      ctx.fillRect(0, 0, 320, 180);
      await source.add(i / 10, 0.1);
    }
    await out.finalize();
    Library.add([{ file: new File([out.target.buffer], 'a.mp4'), path: 'Show/a.mp4' }]);
    for (const cell of Project.data.cells) cell.source = { kind: 'clip', id: 'Show/a.mp4' };
    Project.changed('cells');
    const disk = await navigator.storage.getDirectory();
    const handle = await disk.getFileHandle('show.zip', { create: true });
    await Bundle.save(await handle.createWritable());
    await Recents.attach(await handle.getFile(), handle);
    Library.remove(['Show/a.mp4']);
  });
  const zipped = await text();
  await reload();
  await window_.getByRole('button', { name: 'Create' }).click();
  await closed();
  await reload();
  await recent('Midnight 1').dblclick();
  await closed();
  await page.waitForFunction(() => Media.clip('Show/a.mp4'));
  check((await text()) === zipped, 'a project saved with its clips opens from Recent, and brings them back');

  const without = async (how, wanted) => {
    await page.evaluate(async () => {
      await Recents.startNew();
      Project.save();
      Library.remove(['Show/a.mp4']);
      await FolderStore.remove(['bundle:show.zip']);
    });
    await reload();
    await page.evaluate(how);
    await recent('Midnight 1').dblclick();
    await closed();
    const line = await page.locator('#project-status').textContent();
    const reconnect = await page.evaluate(() =>
      Library.waitingFolders.some((one) => one.name === 'show.zip')
    );
    check(
      (await text()) === zipped && wanted.test(line) && reconnect,
      `${line}: the project opens all the same`
    );
  };
  await without(() => {
    window.asked = FileSystemHandle.prototype.requestPermission;
    FileSystemHandle.prototype.requestPermission = async () => 'denied';
  }, /wasn't allowed to read show\.zip/);
  await without(async () => {
    const disk = await navigator.storage.getDirectory();
    const old = await disk.getFileHandle('show.zip');
    const copy = await (await disk.getFileHandle('moved.zip', { create: true })).createWritable();
    await copy.write(await old.getFile());
    await copy.close();
    await disk.removeEntry('show.zip');
  }, /show\.zip isn't where it was/);

  // ── an older save of the project that's here ──
  await page.evaluate(() => {
    Project.data.name = 'Midnight, later';
    Project.data.gap = 7;
    Project.changed('grid');
    window.picks = 'moved.zip';
  });
  const later = await text();
  await menu();
  await window_.getByRole('button', { name: 'Open a save…' }).click();
  await closed();
  check((await text()) === zipped, 'Open a save… opens it, and the window goes');
  await menu();
  await recent('Midnight, later').dblclick();
  await closed();
  check((await text()) === later, 'and the later state it replaced is in Recent, untouched');

  // ── a file that's no project ──
  await page.evaluate(async () => {
    const disk = await navigator.storage.getDirectory();
    const bad = await (await disk.getFileHandle('bad.json', { create: true })).createWritable();
    await bad.write('{"cells"');
    await bad.close();
    window.picks = 'bad.json';
  });
  await menu();
  said = '';
  await window_.getByRole('button', { name: 'Open a save…' }).click();
  for (let i = 0; i < 60 && !said; i++) await page.waitForTimeout(50);
  check(
    /Couldn't open bad\.json/.test(said) &&
      (await page.evaluate(() => UI.launching())) &&
      (await text()) === later,
    'a broken file is refused; the window and the project stay'
  );
  await page.keyboard.press('Escape');
  await closed();

  // ── no room to keep it ──
  await reload();
  await page.evaluate(() => {
    RecentStore.put = async () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
  });
  answer = false;
  said = '';
  await page.click('.launch-x');
  await page.waitForFunction(() => !UI.launchBusy);
  check(
    /no room to keep "Midnight, later"/.test(said) &&
      (await page.evaluate(() => UI.launching())) &&
      (await text()) === later,
    'when the browser can’t keep it, the X asks first, and Cancel leaves everything as it was'
  );
  answer = true;

  // ── how it sits ──
  for (const [theme, width, height] of [
    ['white', 1920, 1080],
    ['green', 1440, 900],
    ['red', 1000, 620],
  ]) {
    await page.setViewportSize({ width, height });
    const fits = await page.evaluate((theme) => {
      Chrome.setTheme(theme);
      const box = document.querySelector('.launch-window').getBoundingClientRect();
      const inside = (node) => {
        const r = node.getBoundingClientRect();
        return (
          !r.width ||
          (r.left >= box.left && r.right <= box.right && r.bottom <= box.bottom && r.top >= box.top)
        );
      };
      const parts = [
        ...document.querySelectorAll('.launch-window :is(fieldset, .launch-row, .launch-row *)'),
      ];
      const middle =
        Math.abs(box.left + box.right - innerWidth) < 2 && Math.abs(box.top + box.bottom - innerHeight) < 2;
      return middle && box.top >= 0 && box.bottom <= innerHeight && parts.every(inside);
    }, theme);
    check(fits, `in the middle, all of it in sight, at ${width} × ${height} in ${theme}`);
  }

  await page.goto('about:blank');
  await page.goto(`${address}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && Library.restored);
  check(
    (await page.evaluate(() => !UI.launching())) && (await text()) === later,
    '#continue opens without the window'
  );

  check(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  server.close();
  console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
