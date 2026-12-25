/* Checks what cameras do with their picture (camerafx.js, facetricks.js): filters and effects, zooming in on faces, a face on
 * each screen, glasses, hand signs, and what the sound does. Chrome's fake camera; faces and signs are made up here, so it
 * needs no tracking files. Part of `npm test`.
 *
 *   node tools/cameratricks-test.js
 */
const { chromium } = require('playwright');
const path = require('path');

const root = path.join(__dirname, '..');
let failed = 0;
const check = (ok, name) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed++;
};

(async () => {
  const browser = await chromium.launch({
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (/Camera effect/.test(message.text())) errors.push(message.text());
  });
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');

  await page.evaluate(async () => {
    window.wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    window.until = async (test, ms = 10000) => {
      const end = performance.now() + ms;
      while (!test() && performance.now() < end) await wait(20);
      return !!test();
    };
    const p = Project.data;
    p.cols = p.rows = 2;
    Project.changed('grid');
    UI.setView('cameras');
    UI.addCameraInput();
    await until(() => (Cameras.feeds.get(p.inputs[0].id) || {}).state === 'live');
    window.cam = () => Project.data.cameras[0];
    window.set = (values) => {
      Object.assign(cam(), values);
      Project.changed('cameras');
    };
    // tracking, without its thread: what it sees is put there by hand
    Object.assign(Tracking, { state: 'ready', look() {}, stop() {} });
    window.show = (...faces) => {
      const old = Tracking.seen.get(cam().id) || { times: [], past: [], signs: [], bodies: 0, hands: 0 };
      const now = performance.now();
      const seen = faces.map(([id, x, y, h]) => {
        const box = { x, y, w: h * 0.45, h };
        const eyes = { lx: x + box.w * 0.29, ly: y + h * 0.42, rx: x + box.w * 0.71, ry: y + h * 0.42 };
        const face = { ...box, ...eyes };
        const speed = Object.fromEntries(Object.keys(face).map((key) => [key, 0]));
        return { id, praying: false, ...face, drawn: { ...face }, speed };
      });
      Tracking.seen.set(cam().id, { ...old, at: now, since: now, faces: seen });
    };
    /* the camera's picture as cell `index` has it (-1: whole), its pixels */
    window.picture = (change = {}, index = -1) => {
      const camera = { ...cam(), ...change };
      const { width, height, draw } = Cameras.view(
        camera,
        Cameras.source(camera, Cameras.feedOf(camera)),
        index
      );
      const c = new OffscreenCanvas(480, 270);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      draw(ctx, 0, 0, width, height, 0, 0, 480, 270);
      return ctx.getImageData(0, 0, 480, 270).data;
    };
    window.differs = (a, b) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 4)
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n++;
      return n / (a.length / 4);
    };
  });

  const plain = await page.evaluate(async () => {
    const same = differs(picture(), picture());
    await wait(300);
    return [!CameraFx.gl, same < 0.02, JSON.stringify(Cameras.looks({ effect: 'nonsense', faceSize: 9 }))];
  });
  check(plain[0] && plain[1], 'a camera with nothing on goes nowhere near the graphics card');
  check(/"effect":"none".*"faceSize":0.9/.test(plain[2]), 'settings that can’t be are put right');

  const effects = await page.evaluate(() => {
    const out = [];
    const base = picture();
    for (const effect of Object.keys(CAMERA_EFFECTS))
      for (const filter of Object.keys(CAMERA_FILTERS)) {
        if (effect === 'none' && filter === 'none') continue;
        const change = differs(base, picture({ effect, filter }));
        if (change < 0.01) out.push(`${effect} ${filter} ${change}`);
      }
    return out;
  });
  check(!effects.length, `every effect with every filter draws (${effects})`);

  // a face a screen
  const each = await page.evaluate(async () => {
    const out = {};
    Preview.selected = new Set();
    UI.dealFaces();
    out.dealt = [cam().focus, cam().track, cam().marks, Project.data.cells[3].source.id === cam().id].join();
    const four = [
      [11, 0.1, 0.2, 0.2],
      [12, 0.4, 0.3, 0.2],
      [13, 0.7, 0.2, 0.2],
    ];
    const cells = () => {
      const { cells: kept } = FaceFocus.of(cam().id);
      return [0, 1, 2, 3].map((i) => (kept.get(i) || {}).face).join();
    };
    const hold = async (list, ms) => {
      const end = performance.now() + ms;
      while (performance.now() < end) {
        show(...list);
        await wait(40);
      }
    };
    await hold(four, 2500);
    out.first = cells();
    const { view } = FaceFocus.of(cam().id).cells.get(1);
    const middle = [view.x + view.w / 2, view.y + view.h / 2];
    out.close = Math.abs(middle[0] - 0.445) < 0.04 && Math.abs(0.2 / view.h - cam().faceSize) < 0.08;
    await hold([four[0], four[2]], 400);
    out.left = cells(); // 12 went: its place goes to 13, the last
    await hold(four, 400);
    out.back = cells();
    FaceFocus.toggle(cam(), 11);
    await hold(four, 400);
    out.out = cells();
    FaceFocus.toggle(cam(), 11);
    Bus.emit('assign', { cells: [2], source: { kind: 'camera', id: cam().id, face: 11 } });
    await hold(four, 400);
    out.pin = FaceFocus.of(cam().id).cells.get(2).face;
    out.clean =
      JSON.stringify(Project.data.cells[2].source) === JSON.stringify({ kind: 'camera', id: cam().id });
    out.tiles = document.querySelectorAll('.camera-face').length;
    await hold([], 3500);
    out.gone = Math.round(FaceFocus.of(cam().id).cells.get(0).view.h * 100);
    return out;
  });
  check(each.dealt === 'each,true,false,true', `One face per screen sets it all up (${each.dealt})`);
  check(each.first === '11,12,13,11', `each cell has a face of its own, then again (${each.first})`);
  check(each.close, 'the frame is on the face, as big as asked for');
  check(each.left.startsWith('11,13'), `one leaves: the others stay (${each.left})`);
  check(each.back.startsWith('11,13,12'), `and back, it goes last (${each.back})`);
  check(!each.out.includes('11'), `a face left out isn't shown (${each.out})`);
  check(each.pin === 11 && each.clean, 'a face dragged onto a cell is there, and not in the project');
  check(each.tiles === 3, 'the panel shows them');
  check(each.gone >= 97, `nobody there: the whole picture (${each.gone}%)`);

  // the sound: nothing while it's quiet, or paused
  const sound = await page.evaluate(async () => {
    const out = {};
    set({ onFace: 'beat', onGlitch: 'beat' });
    const faces = [
      [11, 0.1, 0.2, 0.2],
      [12, 0.4, 0.3, 0.2],
    ];
    const turns = async (ms) => {
      const kept = FaceFocus.of(cam().id);
      const from = kept.turn;
      const end = performance.now() + ms;
      let torn = 0;
      while (performance.now() < end) {
        show(...faces);
        torn = Math.max(torn, (CameraFx.state(cam()) || {}).glitch || 0);
        await wait(25);
      }
      return [kept.turn - from, torn];
    };
    Clock.play();
    out.quiet = await turns(1200);
    Object.assign(Project.data.audio, { on: true, input: 'bpm', bpm: 120 });
    Project.changed('audio');
    out.bpm = await turns(2600);
    Clock.pause();
    await wait(500);
    out.paused = await turns(1200);
    Object.assign(Project.data.audio, { input: 'none' });
    set({ onFace: 'off', onGlitch: 'off', focus: 'off' });
    return out;
  });
  check(!sound.quiet[0] && !sound.quiet[1], 'nothing to hear: nothing happens');
  check(
    sound.bpm[0] >= 3 && sound.bpm[0] <= 7 && sound.bpm[1] > 0.4,
    `on a BPM it goes with the beats (${sound.bpm})`
  );
  check(!sound.paused[0] && !sound.paused[1], `paused, a BPM is no sound (${sound.paused})`);

  // glasses, either way round
  const worn = await page.evaluate(() => {
    show([11, 0.2, 0.2, 0.5]);
    /* where the picture changes by what's put on: [from, to] across, and the middle */
    const across = (change) => {
      const without = picture({ ...change, wear: 'none', signs: false });
      const withIt = picture(change);
      let [least, most] = [480, -1];
      for (let i = 0; i < without.length; i += 4)
        if (Math.abs(without[i] - withIt[i]) + Math.abs(without[i + 2] - withIt[i + 2]) > 60) {
          least = Math.min(least, (i / 4) % 480);
          most = Math.max(most, (i / 4) % 480);
        }
      return [least / 480, most / 480];
    };
    const out = {};
    // the feed moves on between the two pictures, so it stands still here
    const feed = Cameras.feedOf(cam());
    const still = new OffscreenCanvas(1280, 720);
    still.getContext('2d').fillStyle = '#446';
    still.getContext('2d').fillRect(0, 0, 1280, 720);
    const { source } = Cameras;
    Cameras.source = () => ({
      image: still,
      width: 1280,
      height: 720,
      area: { x: 0, y: 0, w: 1, h: 1 },
      whose: 'still',
      key: 'still',
    });
    out.on = across({ wear: 'black' });
    out.mirrored = across({ wear: 'black', mirror: true });
    const sign = (name, ago = 600) => {
      FaceTricks.signs.clear();
      const one = { id: 3, sign: name, owner: 11, x: 0.6, y: 0.5, w: 0.08, h: 0.2 };
      const now = performance.now();
      FaceTricks.saw({ ...cam(), signs: true }, [one], now - ago);
      FaceTricks.saw({ ...cam(), signs: true }, [one], now);
      const [from, to] = across({ signs: true });
      return to > from;
    };
    out.signs = Object.keys(SIGN_TRICKS).filter(
      (name) => !['MIDDLE FINGER', 'FIST', 'DEVIL HORNS'].includes(name) && !sign(name)
    );
    out.none = sign('OPEN PALM');
    sign('DEVIL HORNS');
    out.glitch = FaceTricks.strength({ ...cam(), signs: true }, performance.now()).glitch;
    sign('FIST');
    out.punch = FaceTricks.strength({ ...cam(), signs: true }, performance.now()).punch;
    out.off = FaceTricks.tricks(cam(), performance.now()).length;
    Cameras.source = source;
    return out;
  });
  const near = (a, b) => Math.abs(a - b) < 0.02;
  const [from, to] = worn.on;
  check(from > 0.12 && from < 0.24 && to > 0.38 && to < 0.52, `the glasses are on the face (${worn.on})`);
  check(
    near(worn.mirrored[0], 1 - to) && near(worn.mirrored[1], 1 - from),
    `mirrored too (${worn.mirrored})`
  );
  check(!worn.signs.length && !worn.none, `each sign shows something, others nothing (${worn.signs})`);
  check(worn.glitch > 0.4 && worn.punch > 0.9 && !worn.off, 'horns tear, a fist pushes in, off is off');

  // the panel, and undoing it all with Tracking
  const panel = await page.evaluate(async () => {
    const pick = (select, value) => {
      select.value = value;
      select.dispatchEvent(new Event('change'));
    };
    pick(UI.cameraLookUi.effect, 'topo');
    pick(UI.cameraFacesUi.wear, 'gold');
    const on = [cam().effect, cam().wear, cam().track].join();
    const kept = structuredClone(Project.data);
    Cameras.normalise(kept);
    const same = kept.cameras[0].effect === 'topo' && kept.cameras[0].wear === 'gold';
    UI.camerasUi.track.querySelector('[data-value="off"]').click();
    return [on, same, cam().wear, cam().effect].join('|');
  });
  check(panel === 'topo,gold,true|true|none|topo', `the panel sets them, and they're kept (${panel})`);

  const let_go = await page.evaluate(async () => {
    set({ effect: 'none' });
    CameraFx.UNUSED_AFTER = 100;
    await wait(200);
    CameraFx.release();
    return !CameraFx.gl;
  });
  check(let_go, 'unused, it lets go of the graphics card');
  check(!errors.length, `no errors ${errors.join('; ')}`);
  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall camera tricks checks passed');
  process.exit(failed ? 1 : 0);
})();
