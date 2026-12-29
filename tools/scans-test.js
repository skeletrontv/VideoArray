/* Scan field, Index and Carapace test: their shaders work, they draw at every size and shape, the same at every asking and moving on
 * with time; the numbers and the camera never jump back; the hits strike, and nothing does without a sound; a picture
 * without its shader isn't kept. No clips.
 *
 * node tools/scans-test.js (npm test runs it)
 */
const { chromium } = require('playwright');
const path = require('path');

let failed = 0;
const check = (ok, what, more) => {
  console.log(`${ok ? 'ok ' : 'NOT OK'} ${what}`);
  if (!ok) {
    failed++;
    if (more !== undefined) console.log('      ', JSON.stringify(more).slice(0, 1200));
  }
};

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '#continue');
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);
  await page.evaluate(async () => {
    await GenScreens.loadFonts();
    while (!Generators.setup() || !Generators.warmUp(Generators.gl))
      await new Promise((r) => setTimeout(r, 50));
    window.recipe = (look, more = {}) =>
      Generators.normalise([
        { ...Generators.defaults(), ...GEN_LOOK_BASE, ...GEN_LOOKS[look][1], seed: 77, id: 'test', ...more },
      ])[0];
    /* → the picture's bytes. change(state): what it hears */
    window.draw = (gen, time, w, h, { change, test = true } = {}) => {
      const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
      const state = Generators.state(gen, Project.data, time, { t: time, test });
      if (change) change(state);
      GenScreens.last = '';
      GenScreens.paint(ctx, { x: 0, y: 0, w, h }, gen, state);
      return ctx.getImageData(0, 0, w, h).data;
    };
    window.apart = (a, b) => {
      let sum = 0;
      for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]);
      return sum / (a.length / 2);
    };
    window.quiet = (state) => {
      for (const band of ['bass', 'mid', 'high']) state.hits[band] = [0, 9];
      Object.assign(state, { uBass: 0, uMid: 0, uHigh: 0, uPulse: 0, uGlitch: 0 });
    };
  });

  for (const look of ['scanfield', 'scanred', 'index', 'carapace']) {
    const seen = await page.evaluate((look) => {
      const gen = recipe(look);
      const light = (data) => data.reduce((sum, v, i) => sum + (i % 4 < 3 ? v : 0), 0) / data.length;
      const dark = [];
      for (const [w, h] of [
        [960, 540],
        [480, 270],
        [640, 480],
        [160, 420],
        [90, 60],
        [1200, 200],
      ])
        // prettier-ignore
        for (const time of [1, 5.2, 9.7, 13.4]) {
          const v = light(draw(gen, time, w, h));
          if (v < 1.5) dark.push([w, h, time, v]);
        }
      const first = draw(gen, 3.3, 640, 360);
      draw(gen, 11, 640, 360);
      return {
        dark,
        again: apart(first, draw(gen, 3.3, 640, 360)),
        moves: apart(first, draw(gen, 3.8, 640, 360)),
      };
    }, look);
    check(!seen.dark.length, `${look}: something to see at every size`, seen.dark);
    check(seen.again === 0 && seen.moves > 0.2, `${look}: the same when asked again, and it moves`, seen);
  }

  const steady = await page.evaluate(() => {
    const pen = (flow, uTime) => {
      const gen = recipe('index');
      const state = { ...Generators.state(gen, Project.data, 2, { t: 2 }), flow, uTime };
      return [new DeskPen(new OffscreenCanvas(9, 9).getContext('2d'), gen, state, 1920, 1080), state];
    };
    let [back, most, camera] = [0, 0, 0];
    let row = null;
    let at = null;
    for (let i = 0; i < 4000; i++) {
      const [d, state] = pen(60 + i * 0.01, 70 + i * 0.005);
      const now = GenScans.rolled(d, state);
      const eye = GenScans.camera(d, state);
      if (row !== null) {
        if (now < row - 1e-6) back++;
        most = Math.max(most, now - row);
        camera = Math.max(camera, ...Object.keys(eye).map((key) => Math.abs(eye[key] - at[key])));
      }
      [row, at] = [now, eye];
    }
    const [d, state] = pen(70, 80);
    return { back, most, camera, limbs: GenScans.limbs(d, state).limbs.uA.length / 4 };
  });
  check(!steady.back && steady.most < 1.2, 'the numbers only go on, without a jump', steady);
  check(steady.camera < 0.01, 'neither does the camera', steady);
  check(steady.limbs === 32, 'as many limbs as the shader holds', steady);

  for (const look of ['scanfield', 'index', 'carapace']) {
    const heard = await page.evaluate((look) => {
      const gen = recipe(look, { amount: 1 });
      const with_ = (silent) =>
        draw(gen, 3.3, 640, 360, {
          change: (state) => {
            quiet(state);
            state.silent = silent;
            state.hits.bass = [4, 0.12];
          },
        });
      const without = (silent) =>
        draw(gen, 3.3, 640, 360, {
          change: (state) => {
            quiet(state);
            state.silent = silent;
          },
        });
      return { heard: apart(with_(false), without(false)), silent: apart(with_(true), without(true)) };
    }, look);
    check(heard.heard > 0.05 && heard.silent === 0, `${look}: a bass hit strikes, only when it is heard`, heard); // prettier-ignore
  }

  const late = await page.evaluate(() => {
    const { program } = GenShapes;
    GenShapes.program = (gl, name, wait) => (name.startsWith('scan') ? null : program.call(GenShapes, gl, name, wait)); // prettier-ignore
    const missing = Generators.missing;
    draw(recipe('carapace'), 2, 320, 180);
    draw(recipe('scanfield'), 2, 320, 180);
    GenShapes.program = program;
    return { kept: GenScreens.last !== '', counted: Generators.missing > missing };
  });
  check(!late.kept && late.counted, "a picture whose shader isn't there yet isn't kept", late);

  const gl = await page.evaluate(() => ({
    error: Generators.gl.getError(),
    depth: Generators.gl.isEnabled(Generators.gl.DEPTH_TEST) || Generators.gl.isEnabled(Generators.gl.BLEND),
    others: (() => {
      // (a shape drawn after them is as it was before)
      const gen = recipe('lava');
      const paint = () => {
        const ctx = new OffscreenCanvas(320, 180).getContext('2d', { willReadFrequently: true });
        Generators.drawn = '';
        Generators.paint(ctx, { x: 0, y: 0, w: 320, h: 180 }, gen, Project.data, 2, { t: 2 });
        return ctx.getImageData(0, 0, 320, 180).data;
      };
      const before = paint();
      for (const look of ['scanfield', 'carapace', 'index']) draw(recipe(look), 2, 320, 180);
      return apart(before, paint());
    })(),
  }));
  check(!gl.error && !gl.depth && gl.others === 0, 'the card is left as it was found', gl);

  check(!errors.length, 'no errors', errors);
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
