/* Preview benchmark: plays a busy 4×4 grid with heavy effects (glitch transitions every 0.7 s, B&W hard filter,
 * VHS, grain, scanlines, Mosh trails) in headless Chromium and times Preview.draw, at Quality High and Low.
 * Not part of `npm test`.
 *
 *   node tools/bench-preview.js [seconds=8] [width=1920] [height=1080]
 *
 * Prints, per quality, the preview canvas size, frames drawn a second and the milliseconds a draw takes. The
 * container has no graphics card (a software canvas), so this shows the work saved, not a laptop's numbers.
 * Uses the clips of tools/bench-render.js (test-output/bench/, git-ignored), making them if needed.
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'test-output', 'bench', 'Bench');
const [seconds = '8', width = '1920', height = '1080'] = process.argv.slice(2);

function makeClips() {
  fs.mkdirSync(path.join(dir, 'proxies'), { recursive: true });
  for (let i = 0; i < 16; i++) {
    const name = `c${String(i).padStart(2, '0')}.mp4`;
    if (fs.existsSync(path.join(dir, 'proxies', name))) continue;
    const source = ['-f', 'lavfi', '-i', `testsrc2=size=1920x1080:rate=30:duration=10,hue=h=${i * 22}`];
    const x264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-g', '60', '-pix_fmt', 'yuv420p'];
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...source, ...x264, path.join(dir, name)]);
    execFileSync('ffmpeg', [
      ...['-loglevel', 'error', '-y', ...source, '-vf', 'scale=-2:240,setsar=1', ...x264],
      path.join(dir, 'proxies', name),
    ]);
  }
}

(async () => {
  makeClips();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) } });
  page.on('pageerror', (error) => console.log('page error:', error.message));
  await page.addInitScript(() => localStorage.clear());
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.evaluate(() => {
    Project.data.proxies.make = false;
    Project.changed('proxies');
  });
  await page.locator('#library-actions input[webkitdirectory]').setInputFiles(dir);
  await page.waitForFunction(() => Library.counts().waiting === 0, null, { timeout: 60000 });
  await page.evaluate(() => {
    const p = Project.data;
    p.cols = p.rows = 4;
    Project.resizeCells(p);
    Fill.onePerCell('Bench');
    Object.assign(p.swaps, {
      on: true,
      pool: 'library',
      every: 0.7,
      transition: 0.4,
      blends: ['glitch', 'pixelsort', 'noise', 'waves', 'pixelate', 'vhs'].filter(
        (name) => TRANSITIONS[name]
      ),
      seed: 777,
    });
    Object.assign(p.look, { filter: 'hard', vhs: 0.5, grain: 0.5, scanlines: 0.3 });
    Object.assign(p.mosh, { on: true, trails: 0.5 });
    Project.changed('swaps');
    // a preview area as big as the window (as in full screen)
    const area = $('#preview-area');
    Object.assign(area.style, { position: 'fixed', inset: '0', zIndex: 50 });
    Preview.resize();
    const draw = Preview.draw.bind(Preview);
    window.__t = { ms: 0, draws: 0 };
    Preview.draw = () => {
      const s = performance.now();
      draw();
      window.__t.ms += performance.now() - s;
      window.__t.draws++;
    };
  });
  for (const quality of ['100', '50']) {
    const result = await page.evaluate(
      async ({ quality, seconds }) => {
        if (Preview.SETTING_DEFAULTS.quality) Preview.setSetting('quality', quality);
        else if (quality === '50') return null;
        Clock.seek(0);
        Clock.play();
        await new Promise((resolve) => setTimeout(resolve, 1500)); // decks open and settle
        window.__t.ms = 0;
        window.__t.draws = 0;
        const started = performance.now();
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        const elapsed = (performance.now() - started) / 1000;
        Clock.pause();
        const { ms, draws } = window.__t;
        return {
          size: `${Preview.canvas.width}×${Preview.canvas.height}`,
          fps: draws / elapsed,
          ms: ms / draws,
          target: Preview.rate(),
        };
      },
      { quality, seconds: Number(seconds) }
    );
    if (!result) continue;
    console.log(
      `${quality}: canvas ${result.size}, ${result.fps.toFixed(1)} of ${result.target} fps drawn, ` +
        `${result.ms.toFixed(1)} ms a draw`
    );
  }
  await browser.close();
})();
