/* Checks a camera's delay (cameradelay.js) with Chrome's fake camera showing a picture that gets brighter through 8 s:
 * a copy of the camera shows what the live one showed some seconds ago. Needs ffmpeg. Part of `npm test`.
 *
 *   node tools/delay-test.js
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'test-output', 'delay');
let failed = 0;
const check = (ok, name) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed++;
};

/* 8 s from dark to light, its right half always the reverse */
function makeFeed() {
  const file = path.join(dir, 'ramp.y4m');
  fs.mkdirSync(dir, { recursive: true });
  const lum = "geq=lum='if(lt(X,W/2),30+N*0.8,222-N*0.8)':cb=128:cr=128";
  const input = `color=black:s=640x360:r=30:d=8,format=yuv420p,${lum}`;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', input, file]);
  return file;
}

(async () => {
  const browser = await chromium.launch({
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      `--use-file-for-fake-video-capture=${makeFeed()}`,
    ],
  });
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  const out = await page.evaluate(async () => {
    window.wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    window.until = async (test, ms = 8000) => {
      const end = performance.now() + ms;
      while (!test() && performance.now() < end) await wait(20);
      return !!test();
    };
    Preview.setSetting('quality', '100');
    const out = {};
    UI.setView('cameras');
    UI.addCameraInput();
    const p = Project.data;
    p.swaps.on = false;
    const [input] = p.inputs;
    await until(() => (Cameras.feeds.get(input.id) || {}).state === 'live');
    const [live] = p.cameras;
    const late = Cameras.copy(live);
    out.made = [p.cameras.length, late.name, Cameras.copied(live)].join();
    p.cells.forEach((cell, i) => (cell.source = i < 2 ? { kind: 'camera', id: p.cameras[i].id } : null));
    Project.changed('cells');
    await wait(400);
    out.idle = CameraMemory.recorders.size;

    // the light of a cell at its left and right
    const light = (index, x) => {
      const { x: left, y: top, w, h } = Preview.drawLayout.rects[index];
      const place = [(left + w * x) * Preview.scale, (top + h * 0.6) * Preview.scale].map(Math.floor);
      return Preview.ctx.getImageData(...place, 1, 1).data[1];
    };
    const log = [];
    // one line per drawn picture: when, the live cell, the late cell (left, right)
    const { draw } = Preview;
    Preview.draw = function (options) {
      draw.call(this, options);
      log.push([performance.now(), light(0, 0.2), light(1, 0.2), light(1, 0.8)]);
    };
    /* how late the late cell is, from the last `ms` of the log: the lag at which it fits the live one best */
    window.lag = async (ms, x = 2) => {
      log.length = 0;
      await wait(ms);
      let best = [Infinity, 0];
      for (let lag = 0; lag < ms - 1500; lag += 25) {
        let sum = 0;
        let n = 0;
        let k = 0;
        for (const line of log) {
          const at = line[0] - lag;
          if (at < log[0][0]) continue;
          while (k < log.length - 1 && log[k + 1][0] <= at) k++;
          sum += Math.min(60, Math.abs(log[k][1] - line[x]));
          n++;
        }
        if (n > 10 && sum / n < best[0]) best = [sum / n, lag / 1000];
      }
      return { off: Math.round(best[0] * 10) / 10, lag: best[1] };
    };
    late.delay = 3;
    Project.changed('cameras');
    out.recorded = await until(() => CameraMemory.recorders.size === 1 && CameraMemory.source(late));
    await wait(1200);
    const held = [light(1, 0.2), (await wait(700), light(1, 0.2))];
    out.held = Math.abs(held[0] - held[1]);
    out.says = CameraMemory.status(late);
    await wait(2500);
    out.three = await lag(7000);
    out.quiet = CameraMemory.status(late);

    // trimmed inward and mirrored: at once, without starting over
    const [recorder] = CameraMemory.recorders.values();
    late.mirror = true;
    late.trim.left = 0.1;
    Project.changed('cameras');
    await wait(200);
    out.kept = [...CameraMemory.recorders.values()][0] === recorder;
    out.mirrored = await lag(7000, 3);
    late.mirror = false;

    // shorter: jumps ahead; longer: holds, then late again
    late.delay = 1;
    Project.changed('cameras');
    await wait(600);
    out.one = await lag(5000);
    late.delay = 2;
    Project.changed('cameras');
    await wait(1800);
    out.two = await lag(6000);

    // what it holds on to
    out.seconds = (recorder.chunks.at(-1).at - recorder.chunks[0].at) / 1000;
    const reader = CameraMemory.readers.get(late.id);
    out.waiting = reader.waiting.length;
    out.size = Math.round(recorder.chunks.reduce((sum, { chunk }) => sum + chunk.byteLength, 0) / 1000);

    // off the screen it goes on for a while, then everything is let go and the video rests
    CameraMemory.LINGER = 1500;
    p.cells.forEach((cell) => (cell.source = null));
    Project.changed('cells');
    UI.setView('scenes');
    await wait(700);
    const { video } = Cameras.feeds.get(input.id);
    out.lingers = [CameraMemory.recorders.size, video.paused].join();
    await wait(1700);
    out.gone = [CameraMemory.recorders.size, CameraMemory.readers.size, video.paused].join();
    CameraMemory.LINGER = 60000;

    // split, and one again: the copy goes with its camera
    Cameras.split(input, '2x2');
    out.split = p.cameras.map(({ part }) => part).join();
    Cameras.split(input, 'whole');
    out.whole = p.cameras.map(({ part, delay }) => `${part} ${delay}`).join();
    const back = Project.normalise(JSON.parse(JSON.stringify(p)));
    out.saved = JSON.stringify(back.cameras) === JSON.stringify(p.cameras);
    // where the browser can't record: live, and it says so
    const can = VideoEncoder.isConfigSupported;
    VideoEncoder.isConfigSupported = async () => ({ supported: false });
    p.cells.forEach((cell, i) => (cell.source = i < 2 ? { kind: 'camera', id: p.cameras[i].id } : null));
    Project.changed('cells');
    UI.setView('cameras');
    await wait(800);
    out.cannot = CameraMemory.status(p.cameras[1]);
    out.live = await lag(3000);
    VideoEncoder.isConfigSupported = can;
    Cameras.stop(input.id);
    out.off = [CameraMemory.recorders.size, CameraMemory.readers.size].join();
    return out;
  });
  const near = ({ off, lag }, seconds) => off < 6 && Math.abs(lag - seconds) < 0.2;
  const text = JSON.stringify;
  check(
    out.made === '2,CAM 2,true' && out.idle === 0,
    `a copy; nothing recorded without a delay (${out.made})`
  );
  check(out.recorded && out.held < 3 && /Holding/.test(out.says), `it holds a picture first (${out.says})`);
  check(near(out.three, 3) && !out.quiet, `then it's 3 s late (${text(out.three)})`);
  check(
    out.kept && near(out.mirrored, 3),
    `trimmed and mirrored without starting over (${text(out.mirrored)})`
  );
  check(near(out.one, 1) && near(out.two, 2), `shorter and longer (${text(out.one)}, ${text(out.two)})`);
  check(
    out.seconds < 5 && out.waiting <= 10 && out.size < 5000,
    `it keeps only what it needs (${out.seconds.toFixed(1)} s, ${out.size} kB, ${out.waiting} pictures)`
  );
  check(out.lingers === '1,false' && out.gone === '0,0,true', `off the screen (${out.lingers}; ${out.gone})`);
  check(out.split === '0,0,1,2,3' && out.whole === 'whole 0,whole 2' && out.saved, `split (${out.split})`);
  check(/live/.test(out.cannot) && near(out.live, 0), `live where it can't be delayed (${out.cannot})`);
  check(out.off === '0,0', 'switched off, nothing is kept');
  check(!errors.length, `no page errors ${errors.join('; ')}`);
  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall delay checks passed');
  process.exit(failed ? 1 : 0);
})();
