/* Save with clips test: a project with clips in nested folders, a folder of your own marked as wall clips, a
 * transition folder, a logo, a track, a wall photo, a preset and a made proxy is saved to one zip, which opens in
 * a second, empty browser: the project must be the same, everything loaded, and still there after a reload. Also:
 * the zip is a valid one (Python reads it), saving over the zip being played from, a cancelled save, a cut-off
 * zip, what a plain .json says is missing, and that the proxy of a clip made in the app lasts past a restart.
 *
 * node tools/bundle-test.js (npm test runs it). Needs Playwright (with Chromium), ffmpeg and Python 3.
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'test-output', 'bundle');
const show = path.join(dir, 'Show');
const zipFile = path.join(dir, 'show.zip');
const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

function makeMedia() {
  const make = (file, input, ...rest) => {
    const to = path.join(show, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (!fs.existsSync(to))
      execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', input, ...rest, to]);
  };
  const h264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'];
  make('day 1/red.mp4', 'color=c=red:s=640x480:r=30:d=2', ...h264);
  make('day 1/über & blue.mp4', 'testsrc2=s=320x180:r=30:d=2', ...h264);
  make('cuts/flash.mp4', 'color=c=white:s=320x180:r=30:d=1', ...h264);
  make('logo.png', 'color=c=green:s=64x64:d=1', '-frames:v', '1');
  make('../track.wav', 'sine=f=440:d=4');
}

/* The app on localhost: only there can a test's stand-in file handles (the page's own storage) be used. */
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

/* A new browser profile with the app open. `dialogs`: its save and open dialogs give a file in the page's own
   storage; without, there are none (downloads and the classic picker). */
async function openApp(profile, errors, address, dialogs) {
  const context = await chromium.launchPersistentContext(profile, {
    viewport: { width: 1500, height: 900 },
    acceptDownloads: true,
    env: { ...process.env, LC_ALL: 'C.UTF-8' }, // so Chromium opens the ü in a file's name
  });
  await context.addInitScript((dialogs) => {
    // the project, but for its id: each time one is opened it gets one of its own
    window.projectText = () => JSON.stringify({ ...Project.data, id: '' });
    const file = async () =>
      (await navigator.storage.getDirectory()).getFileHandle('show.zip', { create: true });
    window.showSaveFilePicker = dialogs ? file : undefined;
    window.showOpenFilePicker = dialogs ? async () => [await file()] : undefined;
  }, dialogs);
  const page = context.pages()[0] || (await context.newPage());
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('dialog', (dialog) => {
    page.said = dialog.message();
    dialog.accept();
  });
  await page.goto(address);
  await page.waitForFunction(() => typeof UI !== 'undefined' && Project.data);
  await page.evaluate(() => UI.setView('library'));
  return { context, page };
}
const settled = (page, clips) =>
  page.waitForFunction(
    (clips) =>
      Library.counts().waiting === 0 && Library.counts().ready === clips && Images.counts().ready === 1,
    clips,
    { timeout: 12000 }
  );
const status = (page) => page.locator('#project-status').textContent();
const saved = (page) =>
  page.waitForFunction(() => !UI.choosingSave && !Bundle.saving, null, { timeout: 60000 });
const button = async (page, name) => {
  await page.click('#file');
  await page.locator('#project-actions').getByRole('menuitem', { name }).click();
};

(async () => {
  fs.rmSync(zipFile, { force: true });
  makeMedia();
  const profiles = fs.mkdtempSync(path.join(os.tmpdir(), 'videoarray-bundle-'));
  const errors = [];
  const server = await serve();
  const fromFile = 'file://' + path.join(root, 'index.html') + '#continue';
  const local = `http://127.0.0.1:${server.address().port}/index.html#continue`;
  const { context: one, page } = await openApp(path.join(profiles, 'one'), errors, fromFile, false);

  await page.locator('#library-actions input[webkitdirectory]').setInputFiles(show);
  // a clip made in the app, whose name the other computer uses too
  const redFile = path.join(show, 'day 1/red.mp4');
  const red64 = fs.readFileSync(redFile).toString('base64');
  await page.evaluate((base64) => {
    const file = new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'x-001.mp4');
    Library.add([{ file, path: 'Generated/x-001.mp4' }]);
  }, red64);
  await settled(page, 4);
  await page.waitForFunction(() => ProxyMaker.stored.count === 2 && !ProxyMaker.busy, null, {
    timeout: 60000,
  });
  await page.locator('input[type=file][accept^="audio"]').setInputFiles(path.join(dir, 'track.wav'));
  await page.waitForFunction(() => Sound.buffer);
  await page.evaluate(async () => {
    const project = Project.data;
    const bin = { id: 'mine', name: 'Mine', colour: 'none', parent: '', path: '', clipIds: [], wall: true };
    bin.clipIds.push('Show/day 1/über & blue.mp4');
    project.bins.push(bin);
    project.cells[0].source = { kind: 'clip', id: 'Show/day 1/red.mp4' };
    project.cells[1].source = { kind: 'folder', id: 'Show/day 1' };
    project.cells[2].source = { kind: 'bin', id: 'mine' };
    project.cells[3].source = { kind: 'image', id: 'Show/logo.png' };
    project.swaps.transitionFolder = 'Show/cuts';
    project.audio.on = false; // stays off when the track comes back
    project.clipMarks['Show/day 1/red.mp4'] = { in: 0.5, out: 1.5, fav: true };
    const photo = new OffscreenCanvas(80, 60);
    photo.getContext('2d').fillRect(0, 0, 80, 60);
    await Wall.addPhoto(project.wall, new File([await photo.convertToBlob()], 'wall.png'));
    Project.changed('all');
    Presets.add('Mine', ['look']);
    await Wall.saveSetup(project.wall, 'Rack');
  });
  const before = await page.evaluate(() => projectText());

  // the zip, downloaded
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Save with clips')]);
  await download.saveAs(zipFile);
  await saved(page);
  check((await status(page)) === 'Saved with 4 clips', `says what was saved (${await status(page)})`);
  const bytes = fs.readFileSync(zipFile).toString('base64');
  const python =
    'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip()); print("\\n".join(z.namelist()))';
  const listing = execFileSync('python3', ['-I', '-c', python, zipFile], {
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  }).toString();
  check(listing.startsWith('None\n'), 'another zip program reads it, every checksum right');
  check(
    [
      'project.json',
      'media/Show/day 1/über & blue.mp4',
      'media/Show/logo.png',
      'proxies/1.mp4',
      'soundtrack/track.wav',
    ].every((name) => listing.includes(name)),
    'the zip holds the project, clips, pictures, proxies and the track'
  );

  await one.close();

  // an empty profile without Chrome's picker
  const { context: classic, page: third } = await openApp(
    path.join(profiles, 'classic'),
    errors,
    fromFile,
    false
  );
  await third.locator('#project input[type=file]').setInputFiles(zipFile);
  await settled(third, 4);
  check((await third.evaluate(() => projectText())) === before, 'opens from a file:// page');
  // (the clips can be there a moment before it says it's done)
  await third
    .waitForFunction(() => !/^Opening/.test(document.querySelector('#project-status').textContent), null, {
      timeout: 12000,
    })
    .catch(() => {});
  const note = await status(third);
  check(/open it again next time/.test(note), `says when the zip can't be remembered (${note})`);
  await third.evaluate(() => Project.replace(Project.defaults()));
  await third.evaluate((base64) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'dropped.zip'));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }));
  }, bytes);
  await third.waitForFunction((before) => projectText() === before, before, {
    timeout: 12000,
  });
  check(true, 'a zip dropped on the page opens');
  const added = await third.evaluate(
    async ({ json, base64 }) => {
      Library.remove([...Media.clips.keys()]);
      const data = new DataTransfer();
      data.items.add(new File([json], 'show.json'));
      data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'loose.mp4'));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }));
      while (!Media.clip('Loose files/loose.mp4')) await new Promise((next) => setTimeout(next, 50));
      return $('#project-status').textContent;
    },
    { json: before, base64: red64 }
  );
  check(
    /^Opened\. Now add: /.test(added),
    `a .json dropped with a clip opens, and the clip is added (${added})`
  );
  await third.waitForFunction(() => !Library.counts().waiting);
  await button(third, 'Save with clips');
  const warned = await status(third);
  check(
    /^Not loaded: Show\/cuts, Show\/day 1\. /.test(warned),
    `saving warns first about what isn't loaded (${warned})`
  );
  const [partly] = await Promise.all([
    third.waitForEvent('download', { timeout: 10000 }),
    button(third, 'Save with clips'),
  ]);
  await saved(third);
  const without = await status(third);
  check(/Left out: .*Show/.test(without), `and saves without it at a second click (${without})`);
  await partly.delete();
  await classic.close();

  // another computer: an empty profile, the zip copied there
  const { context: two, page: other } = await openApp(path.join(profiles, 'two'), errors, local, true);
  const put = (data) =>
    other.evaluate(async (data) => {
      const writable = await (await showSaveFilePicker()).createWritable();
      await writable.write(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
      await writable.close();
    }, data);
  await put(bytes.slice(0, Math.floor(bytes.length / 8) * 4));
  const untouched = await other.evaluate(() => projectText());
  await button(other, 'Open');
  for (let i = 0; i < 100 && !other.said; i++) await other.waitForTimeout(50);
  check(
    /isn't complete/.test(other.said) && (await other.evaluate(() => projectText())) === untouched,
    'a cut-off zip is refused and the open project left alone'
  );
  await put(bytes);
  await button(other, 'Open');
  await settled(other, 4);
  await other.waitForFunction(() => Sound.buffer && $('#project-status').textContent === 'Opened');
  check((await other.evaluate(() => projectText())) === before, 'the project opens exactly as it was saved');
  const state = () =>
    other.evaluate(async () => {
      const project = Project.data;
      return {
        folder: Media.playlistFor(project.cells[1].source).length,
        bin: Media.playlistFor(project.cells[2].source).length,
        wall: Media.isWall(Media.clip('Show/day 1/über & blue.mp4')),
        logo: Images.listFor(project.cells[3].source).length,
        cuts: Media.playlistFor({ kind: 'folder', id: project.swaps.transitionFolder }).length,
        photo: !!(await Wall.loadPhoto(project.wall.photo)),
        presets: Presets.list.length,
        walls: Wall.setups.length,
        proxies: Media.proxies.size,
        made: ProxyMaker.made,
        audioOn: project.audio.on,
      };
    });
  const expected = JSON.stringify({
    folder: 2,
    bin: 1,
    wall: true,
    logo: 1,
    cuts: 1,
    photo: true,
    presets: 1,
    walls: 1,
    proxies: 2,
    made: 0,
    audioOn: false,
  });
  await other.waitForFunction(() => Media.proxies.size === 2, null, { timeout: 10000 }).catch(() => {});
  let now = JSON.stringify(await state());
  check(now === expected, `everything is there, the proxy not made again (${now})`);
  const red = () =>
    other.evaluate(async () => {
      const video = document.createElement('video');
      video.muted = true;
      video.src = URL.createObjectURL(Media.clip('Show/day 1/red.mp4').file);
      await new Promise((resolve, reject) => {
        video.onerror = () => reject(new Error('unreadable'));
        video.onseeked = resolve;
        video.onloadedmetadata = () => (video.currentTime = 1);
      });
      const ctx = new OffscreenCanvas(1, 1).getContext('2d');
      ctx.drawImage(video, 0, 0, 1, 1);
      const [r, g] = ctx.getImageData(0, 0, 1, 1).data;
      return r > 200 && g < 40;
    });
  check(await red(), 'a clip plays (and seeks) from inside the zip');

  // saving over the zip the clips are played from
  await button(other, 'Save with clips');
  await saved(other);
  await settled(other, 4);
  check(
    (await status(other)) === 'Saved with 4 clips' && (await red()),
    `clips still play after saving over the open zip (${await status(other)})`
  );
  await other.evaluate(() => {
    const add = ZipWriter.prototype.add;
    ZipWriter.prototype.add = function (...args) {
      Bundle.saving.cancelled = true;
      return add.apply(this, args);
    };
    UI.restoreAdd = () => (ZipWriter.prototype.add = add);
  });
  await button(other, 'Save with clips');
  await saved(other);
  await other.evaluate(() => UI.restoreAdd());
  check(
    (await status(other)) === 'Save cancelled' && (await red()),
    'a cancelled save leaves the zip as it was'
  );

  // this computer's own clip of that name must not take the place of the zip's
  await other.evaluate(() =>
    GeneratedStore.put({ key: 'Generated/x-001.mp4', blob: new Blob(['another clip']), recipe: {} })
  );
  await other.reload();
  await other.waitForFunction(() => typeof UI !== 'undefined' && Project.data);
  await settled(other, 4);
  await other.waitForFunction(() => Sound.buffer && Media.proxies.size === 2);
  now = JSON.stringify(await state());
  check(now === expected, `the zip is remembered: all back after a reload (${now})`);
  check(
    (await other.evaluate(() => Media.clip('Generated/x-001.mp4').file.size)) === fs.statSync(redFile).size,
    "a clip made here doesn't replace the zip's of the same name"
  );
  await other.evaluate(
    () => Library.remove([...Media.clips.keys()]) + Images.remove([...Images.images.keys()])
  );
  await other.waitForFunction(async () => !(await FolderStore.all()).length, null, { timeout: 5000 });
  check(true, 'removing all its files forgets the zip');

  // the project alone: says which folders to add, until they're there
  const json = path.join(dir, 'project.json');
  fs.writeFileSync(json, before);
  await other.evaluate(() => (window.showOpenFilePicker = undefined));
  await other.locator('#project input[type=file]').setInputFiles(json);
  await other.waitForFunction(() => /^Opened/.test($('#project-status').textContent));
  check(
    (await status(other)) === 'Opened. Now add: Show',
    `a .json names the missing folder (${await status(other)})`
  );
  await other.locator('#library-actions input[webkitdirectory]').setInputFiles(show);
  await settled(other, 3);
  await other.waitForFunction(() => $('#project-status').textContent === 'Opened');
  check(true, 'and the line goes once the folder is added');
  const gone = await other.evaluate(() => {
    Library.remove(['Show/day 1/red.mp4']);
    return Bundle.missing().join();
  });
  check(gone === 'red.mp4', `one clip missing from a loaded folder is named itself (${gone})`);

  // a clip made in the app keeps its date, so its proxy is found again at the next start, not made again
  const madeId = await other.evaluate(
    (base64) =>
      Generator.keep(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'made.mp4'), {}),
    red64
  );
  const proxied = () =>
    other
      .waitForFunction((id) => Media.clip(id) && Media.proxyFor(Media.clip(id)) && !ProxyMaker.busy, madeId, {
        timeout: 15000,
      })
      .then(() =>
        other.evaluate(
          async (id) => ({
            date: Media.clip(id).file.lastModified,
            stored: (await ProxyStore.all()).length,
            made: ProxyMaker.made,
          }),
          madeId
        )
      );
  const madeFirst = await proxied();
  await other.reload();
  await other.waitForFunction(() => typeof UI !== 'undefined' && Project.data);
  const madeNext = await proxied();
  check(
    madeNext.date === madeFirst.date && madeNext.stored === madeFirst.stored && madeNext.made === 0,
    `the proxy of a clip made in the app is found again after a restart (${JSON.stringify([madeFirst, madeNext])})`
  );

  // past 4 GB: the sizes and places need the zip64 fields (one piece repeated by reference: no disk needed)
  const big = await other.evaluate(async () => {
    const piece = new Blob([new Uint8Array(64 * 1024 * 1024)]);
    const zeros = new Uint8Array(8 * 1024 * 1024);
    const huge = new Blob(Array(65).fill(piece)); // 4.06 GB
    huge.slice = (from, to) => ({
      arrayBuffer: async () => zeros.slice(0, Math.min(to, huge.size) - from).buffer,
    });
    const zip = new ZipWriter();
    await zip.add('huge.bin', huge);
    delete huge.slice;
    await zip.add('after.txt', new Blob(['after']));
    const blob = await zip.finish();
    const entries = await ZipReader.list(blob);
    const after = await ZipReader.file(blob, entries.get('after.txt'), 'after.txt');
    return { size: entries.get('huge.bin').size === huge.size, text: await after.text() };
  });
  check(big.size && big.text === 'after', 'a zip past 4 GB lists and reads back');

  check(!errors.length, `no page errors${errors.length ? ': ' + errors.join('; ') : ''}`);
  await two.close();
  server.close();
  fs.rmSync(profiles, { recursive: true, force: true });
  if (failures.length) {
    console.error(`\n${failures.length} failed`);
    process.exit(1);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
