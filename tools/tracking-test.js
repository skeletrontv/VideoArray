/* Checks tracking (tracking.js, trackworker.js, gestures.js) on a fake capture card carrying four pictures in a 2×2
 * grid: a face near, one far away, a hand sign, and nothing. Part of `npm test`.
 *
 *   node tools/tracking-test.js
 *
 * It needs MediaPipe's files (27 MB) and two of its test photos: downloaded once into test-output/tracking/files
 * (the library from npm). Without them, and no way to get them, it says so and checks nothing.
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'test-output', 'tracking');
const files = path.join(dir, 'files');
let failed = 0;
const check = (ok, name) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed++;
};

const MODELS = [
  'face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  'face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
  'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  'pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
];
const PHOTOS = ['portrait.jpg', 'victory.jpg'];

function fetchFiles() {
  fs.mkdirSync(files, { recursive: true });
  if (!fs.existsSync(path.join(files, 'package'))) {
    const pack = ['pack', '@mediapipe/tasks-vision@0.10.14', '--silent', '--pack-destination', files];
    const name = execFileSync('npm', pack, { encoding: 'utf8' }).trim();
    execFileSync('tar', ['xzf', path.join(files, name), '-C', files]);
  }
  const from = 'https://storage.googleapis.com/';
  for (const url of [
    ...MODELS.map((model) => `${from}mediapipe-models/${model}`),
    ...PHOTOS.map((photo) => `${from}mediapipe-assets/${photo}`),
  ]) {
    const file = path.join(files, path.basename(url));
    if (!fs.existsSync(file)) execFileSync('curl', ['-sfL', '-m', '120', '-o', file, url]);
  }
}

/* 1920 × 1080: ↖ a face filling a quarter of its picture's height, ↗ one a tenth of it, ↙ a V sign, ↘ grey */
function makeFeed() {
  const file = path.join(dir, 'grid.mjpeg');
  const place = (i, height) =>
    `[${i}]scale=-2:${height},pad=960:540:(ow-iw)/2:(oh-ih)/2:gray,setsar=1[p${i}]`;
  const filter = `${place(0, 540)};${place(1, 180)};${place(2, 540)};[p0][p1]hstack[t];[p2][3]hstack[u];[t][u]vstack`;
  const photo = (name) => ['-i', path.join(files, name)];
  const empty = ['-f', 'lavfi', '-i', 'color=gray:s=960x540:d=1:r=1'];
  const inputs = [...photo('portrait.jpg'), ...photo('portrait.jpg'), ...photo('victory.jpg'), ...empty];
  const still = path.join(dir, 'grid.png');
  const quiet = ['-loglevel', 'error', '-y'];
  execFileSync('ffmpeg', [...quiet, ...inputs, '-filter_complex', filter, '-frames:v', '1', still]);
  const loop = ['-loop', '1', '-framerate', '30', '-t', '1', '-i', still];
  execFileSync('ffmpeg', [...quiet, ...loop, '-c:v', 'mjpeg', '-q:v', '3', '-pix_fmt', 'yuvj420p', file]);
  return file;
}

(async () => {
  try {
    fetchFiles();
  } catch (error) {
    console.log(`skipped: the tracking files couldn't be downloaded (${error.message.split('\n')[0]})`);
    return;
  }
  const browser = await chromium.launch({
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      `--use-file-for-fake-video-capture=${makeFeed()}`,
    ],
  });
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  const asked = [];
  let offline = true; // at first
  await context.route(/^https:/, (route) => {
    const url = route.request().url();
    asked.push(url);
    if (offline) return route.abort();
    const file = url.includes('tasks-vision')
      ? path.join(files, 'package', url.split('@0.10.14/')[1])
      : path.join(files, path.basename(url));
    return route.fulfill({ body: fs.readFileSync(file), headers: { 'access-control-allow-origin': '*' } });
  });
  const errors = [];
  const load = async () => {
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('file://' + path.join(root, 'index.html') + '#continue');
    await page.evaluate(() => {
      window.wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      window.until = async (test, ms = 30000) => {
        const end = performance.now() + ms;
        while (!test() && performance.now() < end) await wait(30);
        return !!test();
      };
      window.seen = (i) =>
        Tracking.seen.get(Project.data.cameras[i].id) || { faces: [], signs: [], times: [] };
    });
    return page;
  };
  let page = await load();

  const off = await page.evaluate(async () => {
    UI.setView('cameras');
    UI.addCameraInput();
    const [input] = Project.data.inputs;
    Cameras.split(input, '2x2');
    await until(() => (Cameras.feeds.get(input.id) || {}).state === 'live');
    UI.dealCameras();
    await wait(500);
    return [Tracking.state, !!Tracking.worker, Project.data.cameras.some((camera) => camera.track)].join();
  });
  check(off === 'off,false,false' && !asked.length, `off by default, nothing loaded (${off})`);

  // without internet the first time: it says so; and tried again it loads
  await page.click('#cameras .toggles button[data-value="on"] >> nth=1');
  const without = await page.evaluate(async () => {
    await until(() => Tracking.state === 'error');
    await wait(100);
    return UI.camerasUi.tracking.textContent;
  });
  check(/internet/.test(without), `without internet it says so (${without})`);
  offline = false;
  await page.click('#cameras .toggles button[data-value="off"] >> nth=1');
  await page.waitForTimeout(400);
  await page.click('#cameras .toggles button[data-value="on"] >> nth=1');
  const one = await page.evaluate(async () => {
    const out = { ready: await until(() => Tracking.state === 'ready') };
    out.found = await until(() => seen(0).faces.length === 1);
    await wait(600);
    out.box = seen(0).faces[0];
    out.cameras = Tracking.seen.size;
    return out;
  });
  const middle = one.box && [one.box.x + one.box.w / 2, one.box.y + one.box.h / 2];
  check(one.ready && one.found && one.cameras === 1, 'on, it loads and looks at that camera only');
  check(
    middle && Math.abs(middle[0] - 0.5) < 0.1 && middle[1] > 0.1 && middle[1] < 0.5 && one.box.h < 0.6,
    `the box is on the face (${JSON.stringify(one.box)})`
  );

  // all four, taking turns
  const four = await page.evaluate(async () => {
    for (const camera of Project.data.cameras) camera.track = true;
    Project.changed('cameras');
    await until(() => seen(1).faces.length && seen(2).signs.length && seen(3).at);
    const id = seen(0).faces[0].id;
    await wait(3000);
    const now = performance.now();
    return {
      faces: [0, 1, 2, 3].map((i) => seen(i).faces.length).join(),
      far: seen(1).faces[0],
      signs: [0, 1, 2, 3]
        .map((i) =>
          seen(i)
            .signs.map(({ sign }) => sign)
            .join('+')
        )
        .join(),
      looks: [0, 1, 2, 3].map((i) => seen(i).times.filter((time) => now - time < 2000).length),
      same: seen(0).faces[0].id === id,
      took: [0, 1, 2, 3].map((i) => Math.round(seen(i).took)),
    };
  });
  check(four.faces === '1,1,0,0', `faces near and far, and none where there are none (${four.faces})`);
  check(four.far && four.far.h < 0.2, `the far one is small (${JSON.stringify(four.far)})`);
  const [folded, , sign, none] = four.signs.split(',');
  check(sign === 'PEACE' && !none, `the hand sign is read (${four.signs})`);
  check(!/PRAYER/.test(folded), 'folded arms are no prayer');
  check(
    Math.min(...four.looks) >= 1 && Math.max(...four.looks) <= Math.min(...four.looks) + 2,
    `the four take turns (${four.looks} looks in 2 s; ${four.took} ms)`
  );
  check(four.same, 'a face keeps its number');

  // what is drawn, in cells and mirrored
  const drawn = await page.evaluate(async () => {
    const [camera] = Project.data.cameras;
    const kept = Tracking.seen.get(camera.id);
    const paint = (mirror, track = true) => {
      kept.signs = []; // (a label reaches past the box)
      const c = new OffscreenCanvas(960, 540);
      const ctx = c.getContext('2d');
      const seenBefore = Tracking.seen.get(camera.id).faces;
      Tracking.paint(
        ctx,
        { ...camera, mirror, track },
        { width: 960, height: 540 },
        0,
        0,
        960,
        540,
        0,
        0,
        960,
        540
      );
      const { data } = ctx.getImageData(0, 0, 960, 540);
      let [least, most] = [960, -1];
      for (let i = 0; i < data.length; i += 4)
        if (data[i] > 200 && data[i + 3] > 200) {
          const x = (i / 4) % 960;
          least = Math.min(least, x);
          most = Math.max(most, x);
        }
      return { least, most, box: seenBefore[0].drawn };
    };
    const plain = paint(false);
    const mirrored = paint(true);
    const near = (a, b) => Math.abs(a - b) < 6;
    return {
      plain: near(plain.least, plain.box.x * 960) && near(plain.most, (plain.box.x + plain.box.w) * 960),
      mirrored:
        near(mirrored.least, (1 - plain.box.x - plain.box.w) * 960) &&
        near(mirrored.most, (1 - plain.box.x) * 960),
      off: paint(false, false).most,
    };
  });
  check(
    drawn.plain && drawn.mirrored && drawn.off === -1,
    `marks sit on the face (${JSON.stringify(drawn)})`
  );
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(dir, 'cameras.png') });

  // clips of faces: one a visit, framed on the face, without the marks
  const clips = await page.evaluate(async () => {
    const p = Project.data;
    const out = { none: CameraMemory.recorders.size };
    FaceClips.set({ length: 2 });
    p.cameras[0].keep = p.cameras[1].keep = p.cameras[3].keep = true;
    Project.changed('cameras');
    await until(() => CameraMemory.recorders.size === 2);
    await wait(500);
    out.recorded = CameraMemory.recorders.size; // (none for the empty picture)
    // two people walk in: as if just seen for the first time
    FaceClips.visits.clear();
    out.saved = await until(() => FaceClips.ids().length === 2, 20000);
    await until(() => FaceClips.ids().every((id) => Media.clip(id).status === 'ready'));
    await wait(1500);
    out.count = FaceClips.ids().length;
    out.names = FaceClips.ids().join('|');
    out.sizes = FaceClips.ids().map((id) => {
      const { width, height, duration } = Media.clip(id);
      return [width, height, Math.round(duration * 10) / 10].join('x');
    });
    out.files = [];
    // (CAM 1's first, whichever was made first)
    const cam = (id) => id.slice(id.indexOf('CAM'));
    for (const id of [...FaceClips.ids()].sort((a, b) => cam(a).localeCompare(cam(b)))) {
      const bytes = new Uint8Array(await Media.clip(id).file.arrayBuffer());
      out.files.push(btoa(bytes.reduce((text, byte) => text + String.fromCharCode(byte), '')));
    }
    // played like any folder
    const kept = p.cells[0].source;
    Preview.selected = new Set([0]);
    UI.playFaceClips();
    out.plays = Schedule.at(p.cells[0], 0).layers[0].clip.id;
    p.cells[0].source = kept;
    // the oldest go
    FaceClips.set({ most: 1 });
    FaceClips.committedAt = -Infinity;
    FaceClips.visits.clear();
    p.cameras[1].keep = false;
    Project.changed('cameras');
    const before = FaceClips.ids();
    await until(() => FaceClips.ids().length === 1 && !before.includes(FaceClips.ids()[0]), 20000);
    out.most = [FaceClips.ids().length, before.includes(FaceClips.ids()[0])].join();
    for (const camera of p.cameras) camera.keep = false;
    Project.changed('cameras');
    await wait(300);
    out.after = CameraMemory.recorders.size;
    return out;
  });
  /* the clips as pictures: the face is in the middle, and no white marks are on them */
  const looks = clips.files.map((file, i) => {
    const mp4 = path.join(dir, `face-${i}.mp4`);
    fs.writeFileSync(mp4, Buffer.from(file, 'base64'));
    const args = ['-loglevel', 'error', '-y', '-ss', '1', '-i', mp4, '-frames:v', '1'];
    execFileSync('ffmpeg', [...args, path.join(dir, `face-${i}.png`)]);
    const raw = execFileSync('ffmpeg', [...args, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    const at = (x, y) => [...raw.subarray((y * 640 + x) * 3, (y * 640 + x) * 3 + 3)];
    return at(320, i ? 170 : 95); // (the near one is at the top of its picture: its frame stops there)
  });
  check(clips.none === 0 && clips.recorded === 2, 'recorded only where a face is');
  check(clips.saved && clips.count === 2, `one clip a visit (${clips.names})`);
  check(
    clips.sizes.every((size) => /^640x360x(1\.[5-9]|2|2\.1)$/.test(size)),
    `short clips (${clips.sizes})`
  );
  check(
    looks.length === 2 && looks.every(([r, g, b]) => r > g + 15 && g > b),
    `the frame is on the face (${looks.join(' | ')})`
  );
  check(/^Face clips\//.test(clips.plays), 'a cell plays the folder');
  check(clips.most === '1,false', `the oldest go (${clips.most})`);
  check(clips.after === 0, 'off again, nothing is recorded');

  // marks of a late camera are those of its picture, between two looks
  const marks = await page.evaluate(() => {
    const face = (x) => [{ id: 1, x, y: 0.1, w: 0.1, h: 0.2 }];
    const past = [0, 1000].map((at) => ({ at: at + 1, faces: face(at / 2000), signs: [] }));
    const x = (at) =>
      Tracking.marksAt({ past }, at)
        .faces.map(({ drawn }) => drawn.x.toFixed(2))
        .join();
    return [x(0.5), x(501), x(1500), x(9000)].join('|');
  });
  check(marks === '|0.25|0.50|', `marks between looks (${marks})`);

  // giving way, and resting
  const eased = await page.evaluate(async () => {
    const out = {};
    Clock.play();
    const { judge } = Tracking;
    Tracking.judge = () => false; // (only what's asked for here)
    const took = () =>
      [0, 1, 2, 3].reduce(
        (sum, i) => sum + seen(i).times.filter((t) => performance.now() - t < 2000).length,
        0
      );
    await wait(2500);
    out.before = took();
    out.first = judge.call(Tracking, true, false);
    out.second = judge.call(Tracking, true, false);
    out.ease = Tracking.ease;
    out.third = judge.call(Tracking, true, false); // nothing left to give: Quality Auto's turn
    await wait(3500);
    out.after = took();
    out.says = Tracking.status(Project.data.cameras[0]);
    for (let i = 0; i < Tracking.patience; i++) judge.call(Tracking, false, true);
    out.back = Tracking.ease;
    Clock.pause();
    Tracking.judge = judge;
    // off screen: no looks; then the thread goes
    Tracking.REST_AFTER = 400;
    let looks = 0;
    const { look } = Tracking;
    Tracking.look = function (...args) {
      looks++;
      return look.apply(this, args);
    };
    UI.setView('library');
    document.body.classList.add('loop-editing'); // (the loop finder's editor covers the preview)
    await wait(150);
    looks = 0;
    await wait(200);
    out.hidden = looks;
    out.rested = await until(() => Tracking.state === 'off' && !Tracking.worker, 3000);
    document.body.classList.remove('loop-editing');
    UI.setView('cameras');
    out.again = await until(() => seen(0).faces.length === 1);
    for (const camera of Project.data.cameras) camera.track = false;
    Project.changed('cameras');
    await wait(300);
    out.offAgain = [Tracking.shown.length, Tracking.seen.size].join();
    for (const camera of Project.data.cameras) camera.track = true;
    Project.changed('cameras');
    Project.save && Project.save();
    return out;
  });
  check(
    eased.first && eased.second && eased.ease === 2 && !eased.third && eased.after < eased.before / 2,
    `it gives way before the picture does (${JSON.stringify(eased)})`
  );
  check(eased.back === 1, 'and takes a step back up later');
  check(eased.hidden === 0 && eased.rested && eased.again, 'off screen it rests, and starts again');
  check(eased.offAgain === '0,0', 'switched off, nothing is looked at');

  // opened again without internet: everything is kept
  await page.waitForTimeout(700);
  await page.close();
  offline = true;
  asked.length = 0;
  page = await load();
  const again = await page.evaluate(async () => {
    await Cameras.start(Project.data.inputs[0].id); // (cameras are off when the app opens)
    return until(() => Project.data.cameras.length && seen(0).faces.length);
  });
  check(again && !asked.length, 'opened again it works without internet');
  const still = await page.evaluate(async () => {
    const out = [await until(() => FaceClips.ids().length === 1, 5000)];
    FaceClips.clear();
    await wait(300);
    return [...out, FaceClips.ids().length, (await GeneratedStore.all()).length].join();
  });
  check(still === 'true,0,0', `the clips are still there, and Delete all removes them (${still})`);
  check(!errors.length, `no page errors ${errors.join('; ')}`);
  await browser.close();

  console.log(failed ? `\n${failed} failed` : '\nall tracking checks passed');
  process.exit(failed ? 1 : 0);
})();
