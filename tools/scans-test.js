/* Scan field, Index, Carapace and Mission control test: their shaders work, they draw at every size and shape, the same at every asking and moving on
 * with time; the numbers and the camera never jump back; the Scan field's lands change on the beat it says and its windows
 * open one after the other, clear of one another; the hits strike, and nothing does without a sound; a picture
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

  /* Mission control: each band moves the picture, and nothing does with nothing to hear */
  const mission = await page.evaluate(() => {
    const gen = recipe('mission');
    const at = (change) => draw(gen, 9.3, 640, 480, { change });
    const still = at(quiet);
    const out = {
      silent: apart(
        at((s) => (quiet(s), (s.silent = true), (s.hits.bass = [0, 0]))),
        at((s) => (quiet(s), (s.silent = true)))
      ),
    };
    for (const band of ['bass', 'mid', 'high'])
      out[band] = apart(
        still,
        at((s) => (quiet(s), (s.hits[band] = [4, 0.03])))
      );
    return out;
  });
  check(mission.silent < 0.02, 'Mission control: nothing strikes without a sound', mission);
  check(
    mission.bass > 0.6 && mission.mid > 0.3 && mission.high > 0.3,
    'Mission control: the bass, the mids and the highs each show',
    mission
  );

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
    let was = null;
    for (let i = 0; i < 4000; i++) {
      const [d, state] = pen(60 + i * 0.01, 70 + i * 0.005);
      const now = GenScans.rolled(d, state);
      const eye = GenScans.camera(d, state);
      const land = GenScans.land(d, state).n;
      if (row !== null) {
        if (now < row - 1e-6) back++;
        most = Math.max(most, now - row);
        if (land === was)
          camera = Math.max(camera, ...Object.keys(eye).map((key) => Math.abs(eye[key] - at[key])));
      }
      [row, at, was] = [now, eye, land];
    }
    const [d, state] = pen(70, 80);
    return { back, most, camera, limbs: GenScans.limbs(d, state).limbs.uA.length / 4 };
  });
  check(!steady.back && steady.most < 1.2, 'the numbers only go on, without a jump', steady);
  check(steady.camera < 0.01, 'neither does the camera, but for another land', steady);
  check(steady.limbs === 32, 'as many limbs as the shader holds', steady);

  /* ── Scan field: its lands and its windows ── */
  const lands = await page.evaluate(() => {
    const out = {};
    for (const terrain of ['4', '8', '16', 'mixed', 'off']) {
      const gen = recipe('scanfield', { terrain });
      const lengths = new Set();
      const kinds = new Set();
      let [same, wrong, began, was] = [0, 0, 0, null];
      for (let beat = 64; beat < 64 + 480; beat++) {
        const state = { ...Generators.state(gen, Project.data, 2, { t: 2 }), flow: beat + 0.25 };
        const d = new DeskPen(new OffscreenCanvas(9, 9).getContext('2d'), gen, state, 1920, 1080);
        const land = GenScans.land(d, state);
        kinds.add(land.kind);
        if (was && land.n !== was.n) {
          if (land.kind === was.kind) same++;
          if (Math.abs(land.ago - 0.25) > 1e-6 || Math.abs(was.left - 0.75) > 1e-6) wrong++;
          if (beat % 4) wrong++;
          if (began) lengths.add(beat - began);
          began = beat;
        }
        was = land;
      }
      out[terrain] = { lengths: [...lengths].sort((a, b) => a - b).join(), kinds: kinds.size, same, wrong };
    }
    return out;
  });
  const long = { 4: '4', 8: '8', 16: '16', mixed: '4,8,16', off: '' };
  check(
    Object.entries(lands).every(
      ([key, one]) =>
        one.lengths === long[key] && !one.same && !one.wrong && one.kinds === (key === 'off' ? 1 : 7)
    ),
    'another land every 4, 8 or 16 beats, never the same kind twice running',
    lands
  );

  /* ── New layouts, and a land that pulses ── */
  const panes = await page.evaluate(() => {
    const out = {};
    for (const [w, h] of [[1920, 1080], [1440, 1080], [3840, 720], [500, 900], [400, 300]]) // prettier-ignore
      for (const desk of GEN_PANED) {
        const gen = recipe(desk, { panes: '4' });
        const one = (out[`${desk} ${w}`] = { seen: 0, over: 0, out: 0, same: 0, jump: 0 });
        const seen = new Set();
        const at = (flow) => {
          let found = null;
          const from = desk === 'index' ? GenScans : GenScreens;
          const name = desk === 'index' ? 'indexed' : 'panes';
          const was = from[name];
          from[name] = function (...all) {
            const made = was.apply(this, all);
            found = found || (desk === 'index' ? made.plates : Object.values(made).filter(Array.isArray));
            return made;
          };
          draw(gen, 9, w, h, { change: (s) => (s.flow = flow) });
          from[name] = was;
          return found;
        };
        let before = '';
        for (let n = 0; n < 7; n++) {
          const rects = at(64 + n * 4 + 3.2).filter(([, , pw, ph]) => pw > 1 && ph > 1);
          const key = JSON.stringify(rects);
          if (key === before) one.same++;
          seen.add((before = key));
          rects.forEach((a, i) => {
            if (a[0] < -1 || a[1] < -1 || a[0] + a[2] > w + 1 || a[1] + a[3] > h + 1) one.out++;
            for (const b of rects.slice(i + 1))
              if (a[0] < b[0] + b[2] - 1 && b[0] < a[0] + a[2] - 1 && a[1] < b[1] + b[3] - 1 && b[1] < a[1] + a[3] - 1) one.over++; // prettier-ignore
          });
        }
        one.seen = seen.size;
      }
    return out;
  });
  for (const [name, one] of Object.entries(panes)) {
    const [desk, w] = name.split(' ');
    const small = w === '400' || w === '500'; // (small or upright: fewer layouts, or one)
    check(!one.over && !one.out, `${name}: every pane in the picture, none over another`, one);
    check(small || (one.seen >= 3 && !one.same), `${name}: sets itself out anew, another way each time`, one);
  }
  const terrain = await page.evaluate(() => {
    const paint = (more, change) => {
      const gen = recipe('strip', { hud: 'displays', lettering: 'off', glow: 0, ...more });
      const state = Generators.state(gen, Project.data, 9.3, { t: 9.3, test: true });
      const cam = JSON.stringify(state.cam);
      if (change) change(state);
      const ctx = new OffscreenCanvas(480, 270).getContext('2d', { willReadFrequently: true });
      Generators.paintPicture(ctx, { x: 0, y: 0, w: 480, h: 270 }, gen, state);
      return [ctx.getImageData(0, 0, 480, 270).data, cam, state];
    };
    const [off] = paint({ landPulse: 0 });
    const [on, cam, state] = paint({ landPulse: 0.6 });
    const [late] = paint({ landPulse: 0.6 }, (s) => Object.assign(s, { waves: [-1, -1], surge: 0 }));
    const gen = recipe('strip', { landPulse: 1 });
    const silent = Generators.state(gen, Project.data, 9.3, { t: 9.3 });
    return {
      lit: apart(off, on),
      rest: apart(off, late),
      camera: cam === paint({ landPulse: 0 })[1],
      waves: state.waves,
      silent: silent.silent && !silent.waves && !silent.surge,
    };
  });
  check(terrain.lit > 1 && terrain.rest === 0, 'a hit lights the land, and nothing is left of it after', terrain); // prettier-ignore
  check(terrain.camera && terrain.silent, 'the map does not move with it, nor pulse with nothing to hear', terrain); // prettier-ignore

  const windows = await page.evaluate(() => {
    const places = new Set();
    const sizes = new Set();
    let [over, out, few, all] = [0, 0, 99, 0];
    for (const [w, h] of [[1920, 1080], [1440, 1080], [480, 270], [500, 900]]) // prettier-ignore
      for (let turn = 0; turn < 60; turn++) {
        const gen = recipe('scanfield');
        const state = { ...Generators.state(gen, Project.data, 2, { t: 2 }), flow: 64 + turn * 4 };
        const d = new DeskPen(new OffscreenCanvas(9, 9).getContext('2d'), gen, state, w, h);
        const laid = GenScans.layout(d, d.small ? 1 : 4);
        few = Math.min(few, laid.length);
        all++;
        laid.forEach((a, i) => {
          if (a.x < 0 || a.y < 0 || a.x + a.w > w || a.y + a.h > h) out++;
          for (const b of laid.slice(i + 1))
            if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) over++;
          places.add(`${Math.round((a.x / w) * 10)},${Math.round((a.y / h) * 10)}`);
          sizes.add(`${Math.round((a.w / h) * 10)},${Math.round((a.h / h) * 10)}`);
        });
      }
    // opening: how many are up, by the time in a turn (2 s here)
    const gen = recipe('scanfield');
    const { window } = GenScans;
    const up = [0.05, 0.4, 0.8, 1.2, 1.98].map((into) => {
      let count = 0;
      GenScans.window = () => count++;
      let time = 0;
      for (let turn = 0; turn < 8; turn++) draw(gen, (time = turn * 2 + into), 960, 540);
      GenScans.window = window;
      return count;
    });
    return { over, out, few, all, places: places.size, sizes: sizes.size, up };
  });
  check(
    !windows.over && !windows.out && windows.few >= 1 && windows.places > 40 && windows.sizes > 25,
    'windows at other places and sizes each time, none over another or past the edge',
    windows
  );
  const { up } = windows;
  check(up[0] < up[1] && up[1] < up[2] && up[2] <= up[3] && up[4] < up[3], 'they open and go one after the other', up); // prettier-ignore

  const row = await page.evaluate(() => {
    const screens = [0, 1, 2, 3].map((i) => ({ x: i * 1.5, y: 0, w: 1.4, h: 1 }));
    const gen = recipe('scanfield');
    let [off, few] = [0, 99];
    const on = new Set();
    GenWeave.over(screens, { x: 0, y: 0, w: 5.9, h: 1 }, 5.9, () => {
      for (let turn = 0; turn < 40; turn++) {
        const state = { ...Generators.state(gen, Project.data, 2, { t: 2 }), flow: 64 + turn * 4 };
        const d = new DeskPen(new OffscreenCanvas(9, 9).getContext('2d'), gen, state, 2360, 400);
        const places = GenScans.screens(d);
        const laid = GenScans.layout(d, 7, places[turn % 4]);
        few = Math.min(few, laid.length);
        for (const a of laid) {
          const i = places.findIndex(
            (s) => a.x >= s.x && a.x + a.w <= s.x + s.w && a.y >= 0 && a.y + a.h <= s.h
          );
          if (i < 0 || i === turn % 4) off++;
          on.add(i);
        }
      }
    });
    return { off, few, on: on.size };
  });
  check(!row.off && row.few >= 3 && row.on === 4, "on a row of screens each window is on one of them, none on the sight's", row); // prettier-ignore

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
