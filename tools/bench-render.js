/* Render benchmark: times Exporter.render on a busy 4×4 grid (swaps every 0.7 s, 0.5–2× speeds, blends) of
 * 1080p clips with 240p proxies, in headless Chromium. Not part of `npm test`.
 *
 *   node tools/bench-render.js [seconds=6] [runs=2] [output=null|mp4|hash] [proxies=cells|never] [swaps=busy|off]
 *
 * `null` output measures reading and drawing alone; `mp4` adds Chrome's H.264 encoder; `hash` prints a hash of
 * each frame (every seed is fixed, so two builds should print the same). Prints frames per second and the
 * milliseconds a frame spends reading (decoding) and drawing. PROFILE=file.cpuprofile saves a CPU profile of the
 * last run. Writes its clips to test-output/bench/ (git-ignored).
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'test-output', 'bench', 'Bench');
const [seconds = '6', runs = '2', kind = 'null', proxies = 'cells', swaps = 'busy'] = process.argv.slice(2);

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
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  page.on('pageerror', (error) => console.log('page error:', error.message));
  await page.addInitScript(() => localStorage.clear());
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.evaluate(() => {
    Project.data.proxies.make = false;
    Project.changed('proxies');
  });
  await page.locator('#library-actions input[webkitdirectory]').setInputFiles(dir);
  await page.waitForFunction(() => Library.counts().waiting === 0, null, { timeout: 60000 });
  await page.evaluate(
    ({ seconds, proxies, swaps }) => {
      const p = Project.data;
      p.cols = p.rows = 4;
      Project.resizeCells(p);
      Fill.onePerCell('Bench');
      p.proxies.render = proxies;
      p.exportDuration = seconds;
      Object.assign(p.swaps, {
        on: swaps === 'busy',
        pool: 'library',
        every: 0.7,
        transition: 0.3,
        speedMin: 0.5,
        speedMax: 2,
        blends: Object.keys(BLEND_MODES),
        seed: 777,
      });
      // every seed fixed, so runs (and builds) draw the same frames
      let seed = 1;
      const fix = (object) => {
        if (!object || typeof object !== 'object') return;
        for (const key of Object.keys(object)) {
          if (key === 'seed') object.seed = 1000 + seed++;
          else fix(object[key]);
        }
      };
      fix(p);
      Project.changed('swaps');
    },
    { seconds: Number(seconds), proxies, swaps }
  );
  const cdp = process.env.PROFILE ? await page.context().newCDPSession(page) : null;
  if (cdp) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  }
  for (let run = 0; run < Number(runs); run++) {
    if (cdp && run === Number(runs) - 1) await cdp.send('Profiler.start');
    const result = await page.evaluate(async (kind) => {
      Preview.suspend && Preview.suspend();
      const project = JSON.parse(JSON.stringify(Project.data));
      let output;
      const hashes = [];
      let canvas = null;
      if (kind === 'hash')
        output = {
          start(p, c) {
            canvas = c;
          },
          add() {
            const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
            let h = 0;
            for (let i = 0; i < data.length; i += 7) h = (h * 31 + data[i]) | 0;
            hashes.push(h);
          },
          finish: () => 'hashes',
          abort() {},
        };
      else if (kind === 'mp4') output = new Mp4Output('bench.mp4', new Mediabunny.BufferTarget(), null);
      else
        output = {
          start() {},
          add() {},
          finish: () => 'nothing',
          abort() {},
        };
      const t = { read: 0, draw: 0 };
      if (!Exporter._wrapped) {
        Exporter._wrapped = true;
        const read = Exporter.readCells.bind(Exporter);
        Exporter.readCells = async (...a) => {
          const s = performance.now();
          const r = await read(...a);
          window.__t.read += performance.now() - s;
          return r;
        };
        for (const name of ['cells', 'finish']) {
          const f = Compositor[name].bind(Compositor);
          Compositor[name] = (...a) => {
            const s = performance.now();
            const r = f(...a);
            window.__t.draw += performance.now() - s;
            return r;
          };
        }
      }
      window.__t = t;
      const started = performance.now();
      const done = await Exporter.render(project, output, () => {});
      const ms = performance.now() - started;
      return { hashes, t, frames: done.frames, ms, swaps: project.swaps.on, cells: project.cells.length };
    }, kind);
    if (kind === 'hash') console.log('hashes', result.hashes.join(','));
    console.log(
      `run ${run + 1}: ${result.frames} frames, ${(result.ms / 1000).toFixed(2)} s, ` +
        `${((result.frames * 1000) / result.ms).toFixed(1)} fps (${kind}, proxies ${proxies}, ${result.cells} cells) read ${(result.t.read / result.frames).toFixed(1)} ms/frame, draw ${(result.t.draw / result.frames).toFixed(1)} ms/frame`
    );
  }
  if (cdp) {
    const { profile } = await cdp.send('Profiler.stop');
    fs.writeFileSync(process.env.PROFILE, JSON.stringify(profile));
  }
  await browser.close();
})();
