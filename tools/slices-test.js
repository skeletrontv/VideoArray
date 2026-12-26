/* Picture slices test: every setting draws, the same after a jump as played through; the slices, windows and outline each listen to
 * their own band; with nothing to hear nothing flashes; no part of a screen flashes more than three times a second, measured on
 * the pixels; one about to come on is made ready before, a little a frame; on walls each screen its own picture or one across all; a folder of the image library, an empty one, one that isn't
 * there; the panel. No clips: the pictures are drawn here.
 *
 * node tools/slices-test.js (npm test runs it)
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
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error' || /^Live source|^No picture|GL_INVALID/.test(text)) errors.push(text);
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '#continue');
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);

  const drawn = await page.evaluate(async () => {
    window.recipe = (more, look = 'stills') =>
      Generators.normalise([
        { ...Generators.defaults(), ...GEN_LOOK_BASE, ...GEN_LOOKS[look][1], seed: 77, id: 'test', ...more },
      ])[0];
    // a project of its own, so the preview's isn't touched
    window.withBeat = (bpm, more = {}) => {
      const project = structuredClone(Project.data);
      Object.assign(project.audio, { on: !!bpm, input: bpm ? 'bpm' : 'none', bpm: bpm || 0 });
      return Object.assign(project, more);
    };
    window.canvas = new OffscreenCanvas(8, 8);
    window.shot = (gen, project, time, w = 192, h = 108) => {
      if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      Generators.drawn = '';
      Generators.paint(ctx, { x: 0, y: 0, w, h }, gen, project, time, { t: time });
      const { data } = ctx.getImageData(0, 0, w, h);
      let hash = 0;
      for (let i = 0; i < data.length; i += 4)
        hash = (Math.imul(hash, 31) + (data[i] | (data[i + 1] << 8) | (data[i + 2] << 16))) | 0;
      const lit = (x0 = 0, y0 = 0, x1 = w, y1 = h) => {
        let count = 0;
        for (let y = Math.round(y0); y < Math.round(y1); y++)
          for (let x = Math.round(x0); x < Math.round(x1); x++) if (data[(y * w + x) * 4] > 70) count++;
        return count / ((x1 - x0) * (y1 - y0));
      };
      return { hash, lit, data };
    };
    window.over = (wall, draw) => {
      let out;
      GenWeave.over(wall.screens, { x: 0, y: 0, w: 1, h: 1 }, wall.aspect, () => (out = draw()));
      return out;
    };
    Generators.setup();
    const wrong = [];
    const project = withBeat(120);
    const settings = [{}, { pictureOrder: 'shuffle' }, { closeUp: false }, { outlines: 'always' }, { outlines: 'off' }, { fillTone: 'white' }, { fillTone: 'black' }, { flashLimit: false }, { whiteFlash: true, flashLimit: false }, { blackFor: '5' }, { cutWidth: 0 }, { cutWidth: 1 }, { cutPlace: 0 }, { cutPlace: 1 }, { filmGrain: 0, clumps: 0 }, { filmGrain: 1, clumps: 1 }, { every: 2 }, { every: 1 }]; // prettier-ignore
    await Generators.settle({ ...project, generators: [recipe({})] });
    for (const more of settings) {
      const gen = recipe(more);
      const says = JSON.stringify(more);
      const shots = Array.from({ length: 60 }, (_, i) => shot(gen, project, 4 + i / 15));
      if (new Set(shots.map(({ hash }) => hash)).size < 25) wrong.push(`${says}: stands still`);
      const lit = shots.map((one) => one.lit());
      if (Math.max(...lit) < 0.05) wrong.push(`${says}: next to nothing`);
      if (lit.filter((v) => v === 0).length < 2) wrong.push(`${says}: never black`);
    }
    return { wrong, error: Generators.gl.getError() };
  });
  check(!drawn.wrong.length && !drawn.error, 'every setting draws, with black between', drawn);

  const same = await page.evaluate(() => {
    const wrong = [];
    for (const fps of [25, 30, 60]) {
      const project = withBeat(133, { fps });
      const gen = recipe({ every: 2 });
      const times = Array.from({ length: fps * 6 }, (_, i) => 58 + i / fps); // (over the place where the flash limit starts again)
      GenSlices.runs = [];
      const played = times.map((time) => shot(gen, project, time).hash);
      for (const i of [5, 100, 40, 149, 3, 148, 90]) {
        GenSlices.runs = [];
        if (shot(gen, project, times[i]).hash !== played[i])
          wrong.push(`${fps} fps, frame ${i}, after a jump`);
      }
      GenSlices.prepared.clear(); // (a render on another day)
      if (shot(gen, project, times[77]).hash !== played[77]) wrong.push(`${fps} fps, prepared again`);
      const [a, b] = [1, 2].map((cell) => Generators.state(gen, project, 58.1, { t: 58.1, cell }).slices);
      if (JSON.stringify(a) === JSON.stringify(b)) wrong.push('two cells alike');
    }
    return wrong;
  });
  check(!same.length, 'a jump and a render give what playing through gives', same);

  /* the flash limit, on the pixels */
  const flashes = await page.evaluate(async () => {
    const [w, h] = [96, 72];
    const linear = Float32Array.from({ length: 256 }, (_, v) => Math.pow(v / 255, 2.2));
    // how often a part of the picture rises by a tenth of white or more, and falls again, within a second at most
    const most = (gen, project, from, seconds) => {
      const parts = Array.from({ length: 24 }, () => ({ low: 1, up: false, rises: [], worst: 0 }));
      for (let n = 0; n < seconds * 30; n++) {
        const { data } = shot(gen, project, from + (n + 0.5) / 30, w, h);
        parts.forEach((part, p) => {
          const [px, py] = [(p % 6) * 16, Math.floor(p / 6) * 18];
          let sum = 0;
          for (let y = py; y < py + 18; y++)
            for (let x = px; x < px + 16; x++) sum += linear[data[(y * w + x) * 4]];
          const light = sum / (16 * 18);
          if (!n) part.low = light;
          if (part.up) {
            part.low = Math.max(part.low, light);
            if (part.low - light >= 0.1) [part.up, part.low] = [false, light];
          } else if (light - part.low >= 0.1) {
            [part.up, part.low] = [true, light];
            part.rises.push(n);
            part.worst = Math.max(part.worst, part.rises.filter((at) => n - at < 30).length);
          } else part.low = Math.min(part.low, light);
        });
      }
      return Math.max(...parts.map(({ worst }) => worst));
    };
    const hard = { every: 1, cutOn: 'beat', fillOn: 'beat', lineOn: 'high', whiteFlash: true, cutWidth: 1, cutHold: 0, cutSwap: 0.5, cutDrop: 0.5, dull: 1, outlines: 'always' }; // prettier-ignore
    const out = {};
    out.usual = most(recipe({}), withBeat(128), 35, 15);
    for (const seed of [77, 5, 901])
      out[`hard ${seed}`] = most(recipe({ ...hard, seed }), withBeat(174), 35, 12);
    out.white = most(recipe({ ...hard, fillTone: 'white', filmGrain: 0, clumps: 0 }), withBeat(200), 0, 15);
    out.off = most(recipe({ ...hard, flashLimit: false }), withBeat(174), 35, 6);
    return out;
  });
  check(
    flashes.off > 3 && Object.keys(flashes).every((key) => key === 'off' || flashes[key] <= 3),
    `at most three flashes a second on any part of the picture (${JSON.stringify(flashes)})`,
    flashes
  );

  /* what hears what */
  const heard = await page.evaluate(() => {
    const wrong = [];
    const project = withBeat(120);
    const real = GenSlices.hit;
    const off = { cutOn: 'off', fillOn: 'off', lineOn: 'off', cutHold: 1, cutSwap: 0, cutDrop: 0, cutSlide: 0, closeUp: false, flashLimit: false }; // prettier-ignore
    let hit = null;
    GenSlices.hit = (_, time, source) => (source === hit && time >= 4.6 ? { index: 9, time: 4.6 } : null);
    const says = (gen, time) => {
      GenSlices.listened.clear();
      return JSON.stringify(Generators.state(gen, project, time).slices.map(({ values }) => values.slice(4)));
    };
    for (const key of Object.keys(GEN_SLICE_SOUND))
      for (const band of ['bass', 'mid', 'high']) {
        const [on, not] = [recipe({ ...off, [key]: band }), recipe(off)];
        const time = 4.6 + (key === 'lineOn' ? 0.01 : 0.03);
        hit = null;
        const [quiet, silent] = [says(on, time), says(not, time)];
        hit = band;
        if (says(on, time) === quiet) wrong.push(`${band} does nothing to ${key}`);
        if (says(not, time) !== silent) wrong.push(`${key} hears ${band} when off`);
      }
    GenSlices.hit = real;
    GenSlices.listened.clear();
    // nothing to hear: no hits, nothing brighter from one moment to the next
    const still = withBeat(0);
    const levels = Array.from(
      { length: 200 },
      (_, i) => Generators.state(recipe({}), still, 4 + i / 30).slices[0].values
    );
    if (levels.some((values) => values[5] || values[6] || values[7])) wrong.push('flashes in silence');
    if (new Set(levels.map((values) => values[4]).filter(Boolean)).size !== 1)
      wrong.push('pulses in silence');
    return wrong;
  });
  check(
    !heard.length,
    'slices, windows and outline each listen to their own band, to nothing in silence',
    heard
  );

  /* walls */
  const walls = await page.evaluate(() => {
    const wrong = [];
    const project = withBeat(120);
    for (const [name, count] of [
      ['tvs', 7],
      ['row4', 4],
    ]) {
      const wall = Wall.plan(name, count, Wall.PLANS[name][2]);
      const [w, h] = wall.aspect > 1 ? [960, Math.round(960 / wall.aspect)] : [Math.round(720 * wall.aspect), 720]; // prettier-ignore
      for (const acrossWall of Object.keys(GEN_SLICE_WALLS)) {
        const gen = recipe({ acrossWall, flashLimit: false, cutDrop: 0 });
        const state = (time) => over(wall, () => Generators.state(gen, project, time));
        const units = [4.2, 6.2].map((time) => new Set(state(time).slices.map(({ picture }) => picture)).size); // prettier-ignore
        // (there are three to go round)
        const wanted = { turns: [3, 1], each: [3, 3], one: [1, 1] }[acrossWall];
        if (units.some((n, i) => n !== wanted[i])) wrong.push(`${name} ${acrossWall}: ${units} pictures`);
        const shots = Array.from({ length: 12 }, (_, i) => over(wall, () => shot(gen, project, 4.1 + i / 3, w, h))); // prettier-ignore
        if (shots[3].hash !== over(wall, () => shot(gen, project, 5.1, w, h)).hash)
          wrong.push(`${name} ${acrossWall}: another one the second time`);
        const box = (s) => [s.x * w, s.y * h, (s.x + s.w) * w, (s.y + s.h) * h];
        wall.screens.forEach((s, i) => {
          if (!shots.some(({ lit }) => lit(...box(s)) > 0.02)) wrong.push(`${name} ${acrossWall}: nothing on screen ${i + 1}`); // prettier-ignore
        });
        const inside = wall.screens.reduce((sum, s) => sum + shots[0].lit(...box(s)) * s.w * s.h, 0);
        if (shots[0].lit() > inside + 0.01) wrong.push(`${name} ${acrossWall}: draws behind the bezels`);
      }
    }
    return wrong;
  });
  check(!walls.length, 'on the cross and the row: one each, one across, or in turn', walls);

  /* a video matrix group playing it from a folder (a clip's layer) shows what it shows as the cells' own source: to every edge */
  const played = await page.evaluate(async () => {
    const wrong = [];
    const project = withBeat(120, { fourThree: false, playback: 'show' });
    const crucifix = { ...recipe({}), ...GEN_LOOK_BASE, style: 'crucifix', crucifix: 'engraved' };
    Object.assign(project.wall, Wall.plan('tvs', 7, Wall.PLANS.tvs[2]));
    project.wall.screens.forEach((screen, i) => (screen.cell = i));
    const [w, h] = [480, 270];
    const small = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    const draw = (layersFor, time) => {
      const scale = w / project.width;
      small.setTransform(scale, 0, 0, scale, 0, 0);
      Compositor.cells(small, project, Layout.compute(project), layersFor, true, time);
      return small.getImageData(0, 0, w, h).data.slice();
    };
    for (const gen of [
      recipe({ acrossWall: 'one', flashLimit: false, outlines: 'always' }),
      recipe({ acrossWall: 'each', flashLimit: false, outlines: 'always' }),
      crucifix,
    ]) {
      project.generators = [gen];
      await Generators.settle(project);
      for (const fit of ['cover', 'contain', 'stretch'])
        for (const time of [4.2, 5.3]) {
          project.cells.forEach((cell, i) => {
            Object.assign(cell, {
              fit,
              offset: 0,
              filter: 'none',
              matrix: i < 7 ? 'A' : '',
              source: i < 7 ? { kind: 'gen', id: gen.id } : null,
            });
          });
          const own = draw(() => [], time);
          project.cells.forEach((cell) => (cell.source = { kind: 'bin', id: 'any' }));
          const layer = { clip: Generators.clipFor(project, gen.id), time, now: time, alpha: 1 };
          const drawn = draw(
            (index) => (index < 7 ? [Generators.picture(layer, project, project.cells[index])] : null),
            time
          );
          let off = 0;
          for (let i = 0; i < own.length; i += 4) if (Math.abs(own[i] - drawn[i]) > 8) off++;
          if (off || !own.some((v, i) => i % 4 === 0 && v > 70))
            wrong.push(`${gen.style} ${gen.acrossWall} ${fit} ${time}: ${off} pixels differ`);
        }
    }
    return wrong;
  });
  check(!played.length, 'over a cross from a folder: every screen filled, as when it is their own source', played); // prettier-ignore

  /* a source that is about to come on: its flash limit's run is there before it is */
  const ready = await page.evaluate(() => {
    const project = withBeat(128, { exportDuration: 60, playback: 'clip' });
    project.generators = [1, 2].map((n) => ({
      ...recipe({ every: 2, id: `s${n}` }),
      seed: n * 40,
      vary: 'own',
    }));
    Object.assign(project.wall, Wall.plan('row4', 4, {}));
    project.cells.forEach((cell, i) => {
      cell.source = i < 5 ? { kind: 'gen', id: i < 4 ? 's1' : 's2' } : null;
      cell.matrix = i < 4 ? 'A' : '';
    });
    project.wall.screens.forEach((screen, i) => (screen.cell = i));
    const layout = Layout.compute(project);
    const small = new OffscreenCanvas(480, 270).getContext('2d');
    let steps = 0;
    const kept = [];
    const { step, limited } = GenSlices;
    const { SHARE } = Ahead;
    GenSlices.step = function (...args) {
      steps++;
      return step.apply(this, args);
    };
    GenSlices.limited = function (...args) {
      const frame = limited.apply(this, args);
      kept.push(frame.units.map(({ share }) => share).join());
      return frame;
    };
    const draw = (time) => {
      steps = kept.length = 0;
      small.setTransform(0.25, 0, 0, 0.25, 0, 0);
      Compositor.cells(small, project, layout, () => [], true, time);
      return { steps, shares: kept.join('|') };
    };
    const { live } = Cameras;
    const out = {};
    try {
      GenSlices.runs = [];
      // (at a moment when the limit has something to do)
      let time = 34;
      while (time < 39.5 && !/0\./.test(draw(time).shares)) time += 1 / 30;
      const end = time;
      GenSlices.runs = [];
      out.cold = draw(end);
      out.dimmed = /0\./.test(out.cold.shares) ? end : 0;
      GenSlices.runs = [];
      GenSlices.jobs.clear();
      Ahead.reached = -1;
      Cameras.live = true;
      let longest = 0;
      for (time = end - Ahead.LEAD + 0.5; time < end; time += 1 / 30) {
        const from = performance.now();
        Ahead.getReady(project, { time }, 0.25);
        longest = Math.max(longest, performance.now() - from);
      }
      out.jobs = GenSlices.jobs.size;
      out.longest = longest;
      // (a slow computer may need more frames than these: the rest of them, without a look ahead)
      Ahead.SHARE = 1000;
      Ahead.getReady(project, { time: end - 0.05 }, 0.25);
      out.warm = draw(end);
      out.planning = Ahead.planning;
    } finally {
      Cameras.live = live;
      Object.assign(GenSlices, { step, limited });
      Ahead.SHARE = SHARE;
      GenSlices.jobs.clear();
      GenSlices.runs = [];
    }
    return out;
  });
  check(
    ready.jobs === 2 && !ready.planning && ready.cold.steps > 600 && ready.warm.steps < 20 && ready.warm.shares === ready.cold.shares && ready.dimmed > 0, // prettier-ignore
    'one about to come on is made ready a little a frame, and is the same',
    ready
  );

  /* a folder */
  const folder = await page.evaluate(async () => {
    const wrong = [];
    const make = async (w, h, paint, name, type = 'image/png') => {
      const own = new OffscreenCanvas(w, h);
      const ctx = own.getContext('2d');
      paint(ctx, w, h);
      return { file: new File([await own.convertToBlob({ type })], name, { type }), path: `Church/${name}` };
    };
    // an upright one under a bright sky, a dark one, one that is all one grey, a line drawing
    const sky = (ctx, w, h) => {
      ctx.fillStyle = '#ddd';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#333';
      ctx.fillRect(w * 0.3, h * 0.2, w * 0.4, h);
    };
    const dark = (ctx, w, h) => {
      ctx.fillStyle = '#050505';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#eee';
      for (let i = 0; i < 4; i++) ctx.fillRect(w * (0.15 + i * 0.2), h * 0.4, w * 0.06, h * 0.25);
    };
    const flat = (ctx, w, h) => {
      ctx.fillStyle = '#777';
      ctx.fillRect(0, 0, w, h);
    };
    const lines = (ctx, w, h) => {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.lineWidth = 6;
      for (let i = 0; i < 4; i++) ctx.strokeRect(w * (0.1 + i * 0.2), h * 0.2, w * 0.1, h * 0.3);
    };
    const entries = [
      await make(400, 900, sky, '1 sky.png'),
      await make(1200, 700, dark, '2 dark.jpg', 'image/jpeg'),
      await make(640, 360, flat, '3 flat.png'),
      await make(900, 700, lines, '4 lines.png'),
      { file: new File(['no picture'], '5 broken.png'), path: 'Church/5 broken.png' },
    ];
    Images.add(entries);
    Images.add([{ file: new File(['no picture'], 'broken.png'), path: 'Nothing/broken.png' }]);
    const gen = recipe({ pictures: 'Church', every: 1, closeUp: false, cutDrop: 0, flashLimit: false });
    const project = withBeat(120, { generators: [gen] });
    await Generators.settle(project);
    while ([...Images.images.values()].some(({ status }) => status === 'loading'))
      await new Promise((resolve) => setTimeout(resolve, 20));
    const list = GenSlices.list(gen).map(({ key }) => key);
    if (list.length !== 4) wrong.push(`plays ${list}`);
    const lit = [0, 1, 2, 3].map((n) =>
      Math.max(...Array.from({ length: 9 }, (_, i) => shot(gen, project, 4 + n / 2 + i / 30).lit()))
    );
    if (lit[0] < 0.1 || lit[1] < 0.01) wrong.push(`next to nothing: ${lit}`);
    const { windows, sides } = GenSlices.prepared.get('Church/2 dark.jpg');
    if (windows !== 4) wrong.push(`${windows} windows of 4`);
    if (GenSlices.prepared.get('Church/4 lines.png').windows < 4) wrong.push('no windows in the drawing');
    if (Math.max(...sides) > GenSlices.FILL) wrong.push('the dark one has bright sides');
    if (GenSlices.prepared.get('Church/1 sky.png').sides[0] < GenSlices.FILL) wrong.push('the sky ends');
    const says = ['Church', 'Nothing', 'Gone/away'].map((id) => GenSlices.problem(recipe({ pictures: id })));
    if (says[0] || !/^No pictures in "Nothing"/.test(says[1]) || !/"away" isn't loaded/.test(says[2]))
      wrong.push(says);
    for (const id of ['Nothing', 'Gone/away'])
      if (shot(recipe({ pictures: id }), project, 4.2).lit())
        wrong.push(`${id}: something shows in a render`);
    const missing = Bundle.missing({ ...project, generators: [recipe({ pictures: 'Gone/away' })] });
    if (missing.join() !== 'Gone') wrong.push(`missing: ${missing}`);
    return wrong;
  });
  check(!folder.length, 'plays the folder it is given, and says so when there is nothing in it', folder);

  /* after one the other styles draw as they did; a recipe that makes no sense */
  const others = await page.evaluate(() => {
    const project = withBeat(120);
    const looks = ['ridges', 'voxels', 'noise', 'throne', 'topo'].filter((key) => GEN_LOOKS[key]);
    const gens = looks.map((key) => recipe({ seed: 5 }, key));
    const first = gens.map((gen) => shot(gen, project, 3.1).hash);
    const wrong = looks.filter((_, i) => {
      shot(recipe({}), project, 4.1);
      return shot(gens[i], project, 3.1).hash !== first[i];
    });
    const [odd] = Generators.normalise([{ id: 'a', style: 'stills', cutOn: 'x', cutWidth: 9, pictures: 5 }]);
    return [...wrong, odd.cutOn, odd.cutWidth, odd.pictures, odd.blackFor].join();
  });
  check(others === 'off,1,,mix', 'other styles draw the same after it, a broken recipe is mended', others);

  /* in the app: a worker prepares the pictures; the panel */
  const app = await page.evaluate(async () => {
    GenSlices.prepared.clear();
    UI.setView('sources');
    UI.startLive('stills');
    const gen = UI.liveEditable();
    gen.pictures = 'Church';
    Project.changed('generators');
    for (let tries = 0; tries < 200 && !GenSlices.prepared.size; tries++)
      await new Promise((resolve) => setTimeout(resolve, 50));
    const controls = UI.liveUi;
    const shown = (name) => !!controls[name].offsetParent;
    const fields = ['pictures', 'colour', 'density', 'finish', 'mirror', 'amount', 'speed', 'hits', 'palette'].map(shown).join(); // prettier-ignore
    const sliders = Object.keys(controls.slices).every((key) => controls.slices[key].node.offsetParent);
    const none = GEN_SLICE_KEYS.filter((key) => !controls.slices[key] && key !== 'pictures');
    controls.slices.cutWidth.node.value = 80;
    controls.slices.cutWidth.node.dispatchEvent(new Event('input'));
    const now = UI.liveGen();
    return { prepared: GenSlices.prepared.size > 0, noWorker: GenSlices.noWorker, fields, sliders, none, picked: controls.pictures.value, width: now.cutWidth }; // prettier-ignore
  });
  check(
    app.prepared && !app.noWorker && app.fields === 'true,true,false,false,false,false,false,false,false' && app.sliders && !app.none.length && app.picked === 'Church' && app.width === 0.8, // prettier-ignore
    'a worker prepares the pictures, the panel has every setting and no others',
    app
  );

  check(!errors.length, 'no errors', errors);
  await browser.close();
  if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
  }
  console.log('\npicture slices fine');
})();
