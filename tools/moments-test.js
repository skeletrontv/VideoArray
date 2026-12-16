/* Lively moments test: a 12 s clip that sits still and quiet except for 6–9 s (a moving test pattern and a loud
 * tone). The app must score that stretch highest, start most swapped clips just before or in it (still leaving
 * Every + the blend before the clip's end), keep the other In point choices as they were, and remember the
 * scores (IndexedDB) after a reload.
 *
 * node tools/moments-test.js (npm test runs it). Needs Playwright (with Chromium) and ffmpeg.
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'test-output', 'moments');
const clip = path.join(dir, 'lively.mp4');
const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

function makeClip() {
  if (fs.existsSync(clip)) return;
  fs.mkdirSync(dir, { recursive: true });
  const still = 'color=c=0x406080:s=320x180:r=30:d=6,drawbox=x=40:y=40:w=100:h=60:color=yellow:t=fill';
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    still,
    '-f',
    'lavfi',
    '-i',
    "testsrc2=s=320x180:r=30:d=3,drawbox=x='mod(t*400,320)':y=60:w=60:h=60:color=white:t=fill",
    '-f',
    'lavfi',
    '-i',
    still.replace('d=6', 'd=3'),
    '-f',
    'lavfi',
    '-i',
    "sine=f=440:d=12,volume='if(between(t,6,9),0.9,0.01)':eval=frame",
    '-filter_complex',
    '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]',
    '-map',
    '[v]',
    '-map',
    '3:a',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-g',
    '30',
    '-c:a',
    'aac',
    '-shortest',
    clip,
  ]);
}

(async () => {
  makeClip();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('file://' + path.join(root, 'index.html'));
  await page.evaluate(() => {
    localStorage.clear();
    indexedDB.deleteDatabase('videoarray-moments');
  });
  await page.reload();
  await page.waitForFunction(
    () => typeof UI !== 'undefined' && Project.data && typeof Moments !== 'undefined'
  );
  const add = async () => {
    await page.evaluate(() => {
      Project.data.proxies.make = false;
      Project.changed('proxies');
    });
    await page.locator('#library-actions input[type=file]:not([webkitdirectory])').setInputFiles(clip);
    await page.waitForFunction(() => Library.counts().waiting === 0 && Library.counts().ready === 1, null, {
      timeout: 30000,
    });
  };
  await add();

  // the swap timeline with Random point, before Lively moment is chosen (to compare after)
  const timeline = (inPoint) =>
    page.evaluate((inPoint) => {
      const clip = [...Media.clips.values()][0];
      const project = JSON.parse(JSON.stringify(Project.data));
      Object.assign(project.swaps, {
        on: true,
        when: 'random',
        every: 2,
        jitter: 0,
        transition: 0.5,
        inPoint,
      });
      project.swaps.seed = 1234;
      const cell = { ...project.cells[0], source: { kind: 'clip', id: clip.id }, seed: 99 };
      const line = Schedule.timeline(cell, 600, project);
      return line.segments.map((s) => ({ in: s.inPoint, speed: s.speed, start: s.start, blend: s.blend }));
    }, inPoint);
  const randomBefore = await timeline('random');
  const startBefore = await timeline('start');
  check(
    !(await page.evaluate(() => Moments.queue.length || Moments.busy)),
    'nothing is read while no setting asks for lively moments'
  );

  // choose Lively moment in the Transitions section: the clip is read in the background
  await page.evaluate(() => {
    Project.data.swaps.inPoint = 'lively';
    Project.changed('swaps');
  });
  await page.waitForFunction(() => Moments.has([...Media.clips.values()][0]), null, { timeout: 60000 });
  const scores = await page.evaluate(() => {
    const record = Moments.scores.get([...Media.clips.values()][0].id);
    return { step: record.step, values: [...record.values] };
  });
  const mean = (from, to) => {
    const part = scores.values.slice(Math.round(from / scores.step), Math.round(to / scores.step));
    return part.reduce((a, b) => a + b, 0) / Math.max(1, part.length);
  };
  const lively = mean(6.25, 8.75);
  const quiet = (mean(0.5, 5.5) + mean(9.5, 11.5)) / 2;
  check(scores.values.length >= 44, `a score every quarter second (${scores.values.length} for 12 s)`);
  check(
    lively > 120 && lively > quiet * 4,
    `the moving, loud stretch scores highest (${lively.toFixed(0)} vs ${quiet.toFixed(0)})`
  );

  // picks: a uniform spread of u lands mostly where the action is, never past maxIn
  const picks = await page.evaluate(() => {
    const clip = [...Media.clips.values()][0];
    const maxIn = clip.duration - 2.5;
    const out = [];
    for (let i = 0; i < 1000; i++) out.push(Moments.inPoint(clip, (i + 0.5) / 1000, maxIn, 2));
    return { out, maxIn };
  });
  const near = picks.out.filter((t) => t >= 4.5 && t <= 9).length / picks.out.length;
  check(
    near > 0.6,
    `most lively in points start just before or in the action (${Math.round(near * 100)}%, uniform: 38%)`
  );
  check(
    Math.max(...picks.out) <= picks.maxIn + 1e-9 && Math.min(...picks.out) >= 0,
    'in points stay in [0, maxIn]'
  );
  check(
    picks.out.some((t) => t < 4) && picks.out.some((t) => t > 9),
    'quiet starts still come up now and then'
  );
  const sorted = picks.out.every((t, i) => !i || t >= picks.out[i - 1] - 1e-9);
  check(sorted, 'a larger random number never gives an earlier in point (the mapping is monotonic)');

  // the schedule: same random sequence (speeds, times, blends), lively in points, room left for Every + blend
  const livelyLine = await timeline('lively');
  const sameRolls = livelyLine.every(
    (s, i) =>
      randomBefore[i] &&
      s.speed === randomBefore[i].speed &&
      s.start === randomBefore[i].start &&
      s.blend === randomBefore[i].blend
  );
  check(
    sameRolls && livelyLine.length === randomBefore.length,
    'Lively moment keeps the random sequence of Random point'
  );
  const duration = await page.evaluate(() => [...Media.clips.values()][0].duration);
  check(
    livelyLine.every((s) => s.in <= duration - (2 + 0.5) * s.speed + 1e-6),
    'every lively in point leaves Every + the blend of the clip'
  );
  const inAction = livelyLine.filter((s) => s.in >= 4.5 && s.in <= 9).length / livelyLine.length;
  check(
    inAction > 0.5,
    `swaps start near the action (${Math.round(inAction * 100)}% of ${livelyLine.length})`
  );
  check(
    JSON.stringify(await timeline('random')) === JSON.stringify(randomBefore) &&
      JSON.stringify(await timeline('start')) === JSON.stringify(startBefore),
    'Random point and Clip start are unchanged'
  );
  check(
    randomBefore.every((s) => s.in <= duration - (2 + 0.5) * s.speed + 1e-6),
    'Random point still leaves Every + the blend of the clip'
  );

  // a render waits for scores: settle resolves at once when everything is read
  const settled = await page.evaluate(async () => {
    const started = performance.now();
    await Moments.settle(Project.data, () => {});
    return performance.now() - started;
  });
  check(settled < 500, `a render doesn't wait when every clip is read (${settled.toFixed(0)} ms)`);

  // during a render nothing new comes into use, except what the render itself waits for before it starts
  const during = await page.evaluate(async () => {
    const clip = [...Media.clips.values()][0];
    Moments.scores.clear();
    Exporter.running = true;
    const before = Moments.version;
    Schedule.timeline({ ...Project.data.cells[0], source: { kind: 'clip', id: clip.id } }, 10, Project.data);
    await new Promise((resolve) => setTimeout(resolve, 1500)); // the queue doesn't run while rendering
    const heldBack = !Moments.has(clip) && Moments.version === before;
    const messages = [];
    await Moments.settle(Project.data, (detail) => messages.push(detail.message));
    Exporter.running = false;
    return { heldBack, ready: Moments.has(clip), bumped: Moments.version > before };
  });
  check(during.heldBack, 'no scores come into use while a render runs');
  check(during.ready && during.bumped, 'a render waits for the scores it needs before it starts');

  // remembered: after a reload the same scores come back from IndexedDB without reading the clip again
  await page.reload();
  await page.waitForFunction(
    () => typeof UI !== 'undefined' && Project.data && typeof Moments !== 'undefined'
  );
  const analysed = await page.evaluate(() => {
    window.analysed = 0;
    const original = Moments.analyse.bind(Moments);
    Moments.analyse = (clip) => {
      window.analysed++;
      return original(clip);
    };
  });
  await add();
  await page.waitForFunction(() => Moments.has([...Media.clips.values()][0]), null, { timeout: 30000 });
  const again = await page.evaluate(() => ({
    values: [...Moments.scores.get([...Media.clips.values()][0].id).values],
    analysed: window.analysed,
  }));
  check(
    again.analysed === 0 && JSON.stringify(again.values) === JSON.stringify(scores.values),
    'scores are remembered after a reload (not read again)'
  );
  check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);

  await browser.close();
  if (failures.length) {
    console.log(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log('\nall moments checks passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
