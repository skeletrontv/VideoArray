/* Smoke test: opens the app in headless Chromium, adds generated clips, fills a 3×3 grid, plays the preview,
 * renders 4 seconds and checks the MP4 (size and frame count).
 *
 * Needs Playwright (with Chromium) and ffmpeg / ffprobe on the PATH.
 * Writes to test-output/ (git-ignored): clips/, preview.png, render.mp4.
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'test-output');
const clips = path.join(out, 'clips');

function ffmpeg(...args) {
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
}

/* Nine 1280×720 MP4s (2–4 s) with their name and time burned in, and three 1080p MOVs at 25 fps. */
function makeClips() {
  if (fs.existsSync(path.join(clips, 'Set B', 'bars3.mov'))) return;
  fs.mkdirSync(path.join(clips, 'Set A'), { recursive: true });
  fs.mkdirSync(path.join(clips, 'Set B'), { recursive: true });
  for (let i = 1; i <= 9; i++) {
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=1280x720:rate=30:duration=${2 + (i % 3)}`,
      '-vf',
      `drawtext=text='A${i} %{pts\\:hms}':fontsize=90:fontcolor=white:box=1:boxcolor=black@0.6:x=(w-tw)/2:y=(h-th)/2`,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      path.join(clips, 'Set A', `clip${i}.mp4`)
    );
  }
  for (let i = 1; i <= 3; i++) {
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'smptebars=size=1920x1080:rate=25:duration=3',
      '-vf',
      `drawtext=text='B${i} %{pts\\:hms}':fontsize=120:fontcolor=yellow:x=(w-tw)/2:y=(h-th)/2`,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      path.join(clips, 'Set B', `bars${i}.mov`)
    );
  }
}

const failures = [];
const check = (ok, message) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
};

(async () => {
  makeClips();
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.addInitScript(() => {
    localStorage.clear();
    delete window.showSaveFilePicker; // headless: render in memory and download
  });
  await page.goto('file://' + path.join(root, 'index.html'));

  // add a folder (Set A) and loose files (Set B)
  await page.locator('#library-actions input[webkitdirectory]').setInputFiles(path.join(clips, 'Set A'));
  await page
    .locator('#library-actions input[type=file]:not([webkitdirectory])')
    .setInputFiles(fs.readdirSync(path.join(clips, 'Set B')).map((name) => path.join(clips, 'Set B', name)));
  await page.waitForFunction(() => Library.counts().waiting === 0, null, { timeout: 30000 });
  check((await page.evaluate(() => Library.counts().ready)) === 12, 'all 12 clips read');

  // one clip per cell, with the last cell playing the MOV folder
  await page.click('text=One clip per cell');
  await page.locator('.cell-box').nth(8).click();
  await page.selectOption('#cell-source', 'folder:Loose files');

  await page.click('#play');
  await page.waitForTimeout(2500);
  const playing = await page.evaluate(
    () => Preview.players.filter((p) => p.shown && p.shown.readyState >= 2).length
  );
  check(playing === 9, `preview shows all 9 cells (${playing})`);
  await page.screenshot({ path: path.join(out, 'preview.png') });
  await page.click('#play');

  // render 4 s
  await page.fill('#export input[type=number]', '4');
  await page.locator('#export input[type=number]').dispatchEvent('change');
  const download = page.waitForEvent('download', { timeout: 180000 });
  await page.click('text=Render MP4…');
  const file = path.join(out, 'render.mp4');
  await (await download).saveAs(file);
  console.log('     ' + (await page.textContent('#export .note')));
  await browser.close();

  const probe = execFileSync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=width,height,nb_frames',
    '-of',
    'csv=p=0',
    file,
  ])
    .toString()
    .trim();
  check(probe === '1920,1080,120', `render is 1920×1080, 120 frames (${probe})`);
  check(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);

  console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
