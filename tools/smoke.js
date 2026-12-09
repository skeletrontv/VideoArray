/* Smoke test: opens the app in headless Chromium, adds generated clips, fills a 3×3 grid, plays the preview,
 * renders 4 seconds and checks the MP4 (size and frame count).
 *
 * Needs Playwright (with Chromium) and ffmpeg / ffprobe on the PATH.
 * Writes to test-output/ (git-ignored): clips/, preview.png, render.mp4, swaps.png, swaps.mp4, loop.mp4.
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
    () => Preview.players.filter((p) => p.held && p.held.readyState >= 2).length
  );
  check(playing === 9, `preview shows all 9 cells (${playing})`);
  await page.screenshot({ path: path.join(out, 'preview.png') });
  await page.click('#play');

  const render = async (seconds, name) => {
    await page.locator('#export input[type=number]').first().fill(String(seconds));
    await page.locator('#export input[type=number]').first().dispatchEvent('change');
    const download = page.waitForEvent('download', { timeout: 300000 });
    await page.click('text=Render MP4…');
    const file = path.join(out, name);
    await (await download).saveAs(file);
    console.log('     ' + (await page.locator('#export .note').last().textContent()));
    return execFileSync('ffprobe', [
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
  };

  let probe = await render(4, 'render.mp4');
  check(probe === '1920,1080,120', `render is 1920×1080, 120 frames (${probe})`);

  // random swaps: every blend mode, varied speed, clips from the whole library
  await page.check('text=Random swaps in every cell');
  await page.evaluate(() => {
    Object.assign(Project.data.swaps, {
      pool: 'library',
      every: 1.5,
      transition: 0.8,
      speedMin: 0.5,
      speedMax: 2,
      blends: Object.keys(BLEND_MODES),
      seed: 12345,
    });
    Project.changed('swaps');
  });
  const swapCheck = await page.evaluate(() => {
    const problems = [];
    let blending = 0;
    const run = () => {
      const lines = [];
      for (let frame = 0; frame < 30 * 30; frame++) {
        for (const cell of Project.data.cells) {
          const state = Schedule.at(cell, frame / 30);
          if (state.layers.length === 2) blending++;
          for (const layer of state.layers) {
            if (layer.time < 0 || layer.time > layer.clip.duration + 1e-6)
              problems.push(`time ${layer.time}`);
            if (layer.alpha < 0 || layer.alpha > 1) problems.push(`alpha ${layer.alpha}`);
          }
          lines.push(
            state.layers
              .map((l) => `${l.key}:${l.clip.id}:${l.time.toFixed(4)}:${l.alpha.toFixed(4)}`)
              .join('|')
          );
        }
      }
      return lines.join('\n');
    };
    const first = run();
    Schedule.mediaChanged(); // rebuild every timeline from its seed
    return { problems: problems.slice(0, 3), blending, same: first === run() };
  });
  check(!swapCheck.problems.length, `swap times and blend amounts in range ${swapCheck.problems.join(' ')}`);
  check(swapCheck.blending > 0, `swaps blend (${swapCheck.blending} cell-frames mid-blend)`);
  check(swapCheck.same, 'the same seed gives the same swaps');
  await page.click('#play');
  await page.waitForTimeout(2500);
  await page.click('#play');
  await page.screenshot({ path: path.join(out, 'swaps.png') });
  probe = await render(3, 'swaps.mp4');
  check(probe === '1920,1080,90', `swap render is 1920×1080, 90 frames (${probe})`);

  // seamless loop: at frame 0 every cell must show exactly what it would show just after the end
  const loopCheck = async () =>
    page.evaluate(() => {
      const project = Project.data;
      project.loop.on = true;
      Project.changed('export');
      const duration = project.exportDuration;
      const describe = (layer) =>
        `${layer.key} ${layer.clip.id} ${layer.time.toFixed(4)} ${layer.alpha.toFixed(4)}`;
      const problems = [];
      project.cells.forEach((cell, index) => {
        const start = Schedule.at(cell, 0);
        const after = Schedule.at(cell, duration); // past the loop blend, so no blend applied
        const tail = start.layers.slice(0, after.layers.length).map(describe).join(' + ');
        const expected = after.layers.map(describe).join(' + ');
        const head = start.layers.slice(after.layers.length);
        if (head.length && tail !== expected) problems.push(`cell ${index + 1}: ${tail} ≠ ${expected}`);
        if (head.some((layer) => layer.alpha !== 0))
          problems.push(`cell ${index + 1}: the start shows at frame 0`);
      });
      return problems;
    });
  let loopProblems = await loopCheck();
  check(
    !loopProblems.length,
    `loop point continues the swaps seamlessly ${loopProblems.slice(0, 2).join('; ')}`
  );
  await page.uncheck('text=Random swaps in every cell');
  loopProblems = await loopCheck();
  check(
    !loopProblems.length,
    `loop point continues the plain cells seamlessly ${loopProblems.slice(0, 2).join('; ')}`
  );
  probe = await render(3, 'loop.mp4');
  check(probe === '1920,1080,90', `loop render is 1920×1080, 90 frames (${probe})`);
  await browser.close();

  check(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);

  console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
