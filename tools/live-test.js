/* Live sources test: a generator played by a cell (a source of kind 'gen') opens no deck or decoder, draws the
 * same picture every time for the same moment, draws the same picture in the render as a direct draw, moves
 * with time and the beats, and in loop mode starts on what the end leads into. Cells playing one recipe differ
 * (recipe.vary) and stay deterministic; a recipe in one of your folders plays through swaps like a clip, drawn
 * the same in the preview (no deck) and the render (no reader). Every line and 3D shape compiles, draws, moves and
 * repeats; the finishes and palettes show; the preview sleeps when paused on one. Maps (genmaps.js): each map and land
 * draws, moves and repeats, black and white stay so, the lettering reads the land the shader draws, and the render
 * waits for its typeface; the maps' survey (genshow.js) draws at every step and size, never jumps, and turns with its
 * lettering. Real places (places.js) open, read true and stop at their edges, one typed in is downloaded once (a fake
 * server), and the sound triggers follow the hits. The journey (genjourney.js): invented countries are whole, each step
 * draws at every size and repeats, transitions show and end, and the camera never jumps.
 * The worker's land is the page's; the stacked maps skip only what can't be seen; the WebGL
 * canvas shrinks again. How maps move, their sequences and panels (mapmotion.js, mappanels.js). Opens the app in headless
 * Chromium; needs no clips.
 *
 * node tools/live-test.js (npm test runs it)
 */
const { chromium } = require('playwright');
const path = require('path');

const root = path.join(__dirname, '..');
const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' || /Live sources need WebGL/.test(message.text()))
      errors.push(message.text());
  });
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveUi && Project.data);
  await page.evaluate(() => UI.setView('scenes'));

  // make one in the panel and put it in cell 1
  const setup = await page.evaluate(() => {
    UI.addLive();
    const gen = Project.data.generators[0];
    gen.pattern = 'collage';
    gen.pattern2 = 'stretch';
    gen.hits = 'chaos';
    gen.seed = 11; // (at random, a blackout hit fell on a moment checked now and then)
    Project.data.cells.forEach((cell, i) => (cell.seed = i + 1));
    Preview.selected = new Set([0]);
    UI.useLive();
    const cell = Project.data.cells[0];
    return {
      source: `${cell.source.kind}:${cell.source.id === gen.id}`,
      state: Schedule.at(cell, 1.5, Project.data),
      option: !!document.querySelector(`#cell-source option[value="gen:${gen.id}"]`),
      panel: UI.liveUi.pick.value === gen.id && !UI.liveUi.settings.hidden,
    };
  });
  check(setup.source === 'gen:true', 'Use in selected cells sets the cell to the live source');
  check(setup.state === null, 'the schedule gives a live cell no clip layers (no deck, no decoder)');
  check(setup.option, "the cell's source picker lists the live source");
  check(setup.panel, 'the Live sources panel shows it');

  await page.evaluate(() => Generators.settle(Project.data)); // as a render does

  // draw the cells straight into a full-size canvas, and hash cell 1's pixels
  const draw = (time, loop = false, index = 0) =>
    page.evaluate(
      ({ time, loop, index }) => {
        const project = JSON.parse(JSON.stringify(Project.data));
        project.loop = { on: loop, blend: 1 };
        const layout = Layout.compute(project);
        const canvas = new OffscreenCanvas(project.width, project.height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const pictures = (i) => {
          const state = Schedule.at(project.cells[i], time, project);
          return state
            ? state.layers.map((layer) => Generators.picture(layer, project, project.cells[i]))
            : [];
        };
        Compositor.cells(ctx, project, layout, pictures, true, time);
        const r = layout.rects[index];
        const data = ctx.getImageData(r.x, r.y, r.w, r.h).data;
        let hash = 0;
        let lit = 0;
        for (let i = 0; i < data.length; i += 4) {
          hash = (hash * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) >>> 0;
          if (data[i] > 20) lit++;
        }
        return { hash, lit: lit / (data.length / 4) };
      },
      { time, loop, index }
    );

  const a = await draw(2.37);
  const b = await draw(2.37);
  const later = await draw(5.12);
  check(a.lit > 0.005, `the cell draws characters (${(a.lit * 100).toFixed(1)}% of its pixels lit)`);
  check(a.hash === b.hash, 'the same moment draws the same picture');
  check(a.hash !== later.hash, 'a later moment draws a different picture');

  // the render: Exporter.render one frame into an output that keeps one cell's pixels
  const renderCell = (time, index) =>
    page.evaluate(
      async ({ time, index }) => {
        const project = Project.data;
        const frame = Math.round(time * project.fps);
        let result = null;
        const output = {
          async start(p, canvas) {
            this.canvas = canvas;
          },
          async add() {
            const layout = Layout.compute(project);
            const r = layout.rects[index];
            const data = this.canvas.getContext('2d').getImageData(r.x, r.y, r.w, r.h).data;
            let hash = 0;
            for (let i = 0; i < data.length; i += 4)
              hash = (hash * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) >>> 0;
            result = hash;
          },
          async finish() {
            return 'test';
          },
          abort() {},
        };
        await Exporter.render(project, output, () => {}, { first: frame, last: frame + 1, total: frame + 1 });
        return { hash: result, time: frame / project.fps };
      },
      { time, index }
    );
  const rendered = await renderCell(2.4, 0);
  const direct = await draw(rendered.time);
  check(rendered.hash === direct.hash, 'the render draws the same picture as a direct draw of that moment');

  // loop mode: time 0 shows where the end leads (the state at the loop's length)
  const length = await page.evaluate(() => Project.data.exportDuration);
  const start = await draw(0, true);
  const end = await draw(length, true);
  check(start.hash === end.hash, 'in loop mode the first frame matches what the end leads into');

  // per cell: two cells playing the same recipe differ ('own', the default), and are alike with 'Same'
  await page.evaluate(() => {
    Project.data.cells[1].source = { ...Project.data.cells[0].source };
    Project.changed('cells');
  });
  const one = await draw(2.37, false, 0);
  const two = await draw(2.37, false, 1);
  const twoAgain = await draw(2.37, false, 1);
  check(
    one.hash !== two.hash && two.hash === twoAgain.hash,
    'cells playing one live source differ, each the same every time'
  );
  await page.evaluate(() => {
    Project.data.generators[0].vary = 'off';
    Project.changed('generators');
  });
  const sameA = await draw(2.37, false, 0);
  const sameB = await draw(2.37, false, 1);
  check(sameA.hash === sameB.hash, "with Cells: Same they're alike");
  await page.evaluate(() => {
    Project.data.generators[0].vary = 'offset';
    Project.changed('generators');
  });
  const offA = await draw(2.37, false, 0);
  const offB = await draw(2.37, false, 1);
  check(offA.hash !== offB.hash, 'with Cells: Offset they differ');

  // in a folder: a bin holding the recipe, swapping in cell 3, plays it as a clip layer
  const folder = await page.evaluate(() => {
    const gen = Project.data.generators[0];
    gen.hits = 'off'; // a blackout hit would leave nothing lit to check
    Project.data.bins.push({ id: 'bin-live', name: 'Mixed', colour: 'none', parent: '', clipIds: [gen.id] });
    Project.changed('bins');
    const cell = Project.data.cells[2];
    cell.source = { kind: 'bin', id: 'bin-live' };
    cell.swaps = 'on';
    Project.changed('cells');
    const state = Schedule.at(cell, 3.1, Project.data);
    const layer = state && state.layers[0];
    return {
      playlist: Media.playlistFor(cell.source).map((clip) => clip.live || clip.id),
      live: !!(layer && layer.clip.live === gen.id),
      now: layer ? layer.now : null,
      listed: UI.browserClips().some((clip) => clip.live === gen.id),
    };
  });
  check(folder.playlist.length === 1 && folder.live, 'a folder holding a live source plays it as a clip');
  check(folder.now === 3.1, 'its layers carry the composition time (for the sound)');
  check(folder.listed, "the Library's file list shows live sources, to drag into folders");
  const fromBin = await draw(3.1, false, 2);
  check(fromBin.lit > 0.005, `a live source from a folder draws (${(fromBin.lit * 100).toFixed(1)}% lit)`);
  const renderedBin = await renderCell(3.1, 2);
  const directBin = await draw(renderedBin.time, false, 2);
  check(renderedBin.hash === directBin.hash, "the render draws a folder's live source as a direct draw does");
  const preview = await page.evaluate(async () => {
    Clock.seek ? Clock.seek(3.1) : (Clock.time = 3.1);
    Preview.dirty = true;
    await new Promise((resolve) => setTimeout(resolve, 400));
    const player = Preview.players[2];
    const pictures = player.pictures();
    return {
      pictures: Array.isArray(pictures) ? pictures.length : pictures,
      decks: player.decks.filter((deck) => deck.fileId).length,
    };
  });
  check(
    preview.pictures >= 1 && preview.decks === 0,
    `the preview draws it with no deck open (${JSON.stringify(preview)})`
  );

  // saved reactions missing or null get their defaults (opening an input refreshes them all)
  const reactions = await page.evaluate(() => {
    const project = Project.normalise({ audio: { react: { pulse: null, flash: { amount: 0.4 } } } });
    return (
      Object.keys(REACT_TARGETS).every(
        (name) => project.audio.react[name] && project.audio.react[name].input
      ) && project.audio.react.flash.amount === 0.4
    );
  });
  check(reactions, 'saved reactions that are missing or null get their defaults');

  // lines and 3D (genshapes.js): each shape on its own, small
  const shapes = await page.evaluate(() => {
    const canvas = new OffscreenCanvas(240, 135);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const rect = { x: 0, y: 0, w: 240, h: 135 };
    const draw = (settings, t) => {
      const gen = Object.assign(Generators.defaults(), { seed: 7, hits: 'off', glitch: 0 }, settings);
      Generators.drawn = ''; // really draw, don't show the last one again
      Generators.paint(ctx, rect, gen, Project.data, t, { t, cell: null });
      const { data } = ctx.getImageData(0, 0, 240, 135);
      let hash = 0;
      let lit = 0;
      let colour = 0;
      for (let i = 0; i < data.length; i += 4) {
        hash = (hash * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) >>> 0;
        if (Math.max(data[i], data[i + 1], data[i + 2]) > 60) lit++;
        colour = Math.max(colour, Math.abs(data[i] - data[i + 2]));
      }
      return { hash, colour, lit: lit / (data.length / 4) };
    };
    const all = [
      ...Object.keys(GEN_LINEWORK).map((line) => ({ style: 'lines', line })),
      ...Object.keys(GEN_FORMS).map((form) => ({ style: 'forms', form })),
    ];
    const wrong = { empty: [], changes: [], still: [] };
    for (const settings of all) {
      const name = settings.line || settings.form;
      const one = draw(settings, 2.37);
      if (one.lit < 0.01) wrong.empty.push(name);
      if (draw(settings, 2.37).hash !== one.hash) wrong.changes.push(name);
      if (draw(settings, 4.9).hash === one.hash) wrong.still.push(name);
    }
    const blobs = { style: 'forms', form: 'blobs' };
    const finishes = Object.keys(GEN_FINISHES).map((finish) => draw({ ...blobs, finish }, 2.37));
    const palettes = Object.keys(GEN_PALETTES).map((palette) => draw({ ...blobs, palette }, 2.37));
    const ascii = [draw({ pattern: 'plasma' }, 2.37), draw({ pattern: 'plasma', palette: 'fire' }, 2.37)];
    const fresh = Generators.normalise([
      { id: 'old', name: 'Old', pattern: 'rain', colour: '#00ff00' },
      { id: 'odd', style: 'x', line: 'x', form: 'x', palette: 'x', back: 'red', density: 9 },
    ]);
    return {
      wrong,
      count: all.length,
      finishes:
        finishes.every((one) => one.lit > 0.01) && new Set(finishes.map((one) => one.hash)).size === 3,
      palettes: new Set(palettes.map((one) => one.hash)).size === palettes.length,
      ascii: ascii[0].colour < 10 && ascii[1].colour > 60,
      old: fresh[0].style === 'ascii' && fresh[0].palette === 'one' && fresh[0].back === '#000000',
      odd: fresh[1].style === 'ascii' && fresh[1].back === '#000000' && fresh[1].density === 1,
    };
  });
  const names = (list) => (list.length ? ` (not ${list.join(', ')})` : '');
  check(
    !shapes.wrong.empty.length,
    `all ${shapes.count} line and 3D shapes draw${names(shapes.wrong.empty)}`
  );
  check(!shapes.wrong.changes.length, `each the same every time${names(shapes.wrong.changes)}`);
  check(!shapes.wrong.still.length, `and each moves${names(shapes.wrong.still)}`);
  check(shapes.finishes, 'Plain, Pixels and ASCII each draw a shape their own way');
  check(shapes.palettes, 'every palette colours it differently');
  check(shapes.ascii, 'palettes colour the ASCII patterns too');
  check(
    shapes.old && shapes.odd,
    'recipes from before stay ASCII in their one colour; wrong values get defaults'
  );

  // in cells: the render, the loop point, and a paused preview that goes to sleep
  await page.evaluate(() => {
    const gen = Project.data.generators[0];
    Object.assign(gen, {
      style: 'forms',
      form: 'auto',
      finish: 'plain',
      palette: 'neon',
      drift: 0.3,
      vary: 'own',
    });
    Project.data.loop.on = false;
    Project.changed('generators');
  });
  const shapeRender = await renderCell(2.4, 0);
  const shapeDirect = await draw(shapeRender.time);
  check(
    shapeDirect.lit > 0.005 && shapeRender.hash === shapeDirect.hash,
    'the render draws a 3D shape the same'
  );
  const shapeStart = await draw(0, true);
  const shapeEnd = await draw(length, true);
  check(shapeStart.hash === shapeEnd.hash, 'its loop meets too');
  await page.waitForTimeout(2500); // (past the looks after WebGL starts)
  const asleep = await page.evaluate(async () => {
    let frames = 0;
    const real = Preview.draw;
    Preview.draw = function (...args) {
      frames++;
      return real.apply(this, args);
    };
    await new Promise((resolve) => setTimeout(resolve, 1000));
    Preview.draw = real;
    return { frames, shown: Generators.lastShapes };
  });
  check(
    asleep.frames === 0,
    `paused on 3D shapes the preview draws nothing (${asleep.frames} frames in 1 s)`
  );

  // maps (genmaps.js)
  const maps = await page.evaluate(async () => {
    await GenMaps.loadFont();
    const canvas = new OffscreenCanvas(960, 540);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const draw = (settings, t, w = 960, h = 540) => {
      const gen = Object.assign(Generators.defaults(), { seed: 7, style: 'maps' }, GEN_LOOK_BASE, settings);
      Generators.drawn = '';
      Generators.paint(ctx, { x: 0, y: 0, w, h }, gen, Project.data, t, { t, cell: null });
      const { data } = ctx.getImageData(0, 0, w, h);
      let hash = 0;
      let lit = 0;
      let grey = 0;
      for (let i = 0; i < data.length; i += 4) {
        hash = (hash * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) >>> 0;
        if (data[i] > 60) lit++;
        if (data[i] !== 0 && data[i] !== 244) grey++;
      }
      return { hash, lit: (lit * 4) / data.length, grey: (grey * 4) / data.length };
    };
    const wrong = { empty: [], changes: [], still: [] };
    const all = Object.keys(GEN_MAPS).flatMap((map) => Object.keys(GEN_LANDS).map((land) => ({ map, land })));
    for (const settings of all) {
      const name = `${settings.map} ${settings.land}`;
      const one = draw(settings, 2.37);
      if (one.lit < 0.02 || one.lit > 0.9) wrong.empty.push(name);
      if (draw(settings, 2.37).hash !== one.hash) wrong.changes.push(name);
      if (draw(settings, 4.9).hash === one.hash) wrong.still.push(name);
    }
    // the same land made again; another seed's differs
    const height = (seed) => GenMaps.make('islands', seed).h;
    const [a, b, c] = [height(3), height(3), height(4)];
    const letters = Object.keys(GEN_LETTERING).map(
      (lettering) => draw({ map: 'contour', lettering }, 2.37).hash
    );
    // where the lettering says the shore is, the picture has it: the relief's sea is empty paper, but for its lines
    const gen = Object.assign(Generators.defaults(), GEN_LOOK_BASE, { seed: 7, style: 'maps' });
    Object.assign(gen, { map: 'relief', land: 'coast', lettering: 'off' });
    // (at a moment with open sea in view: near a shore the water is drawn too, as lines)
    draw({ map: 'relief', land: 'coast', lettering: 'off' }, 5.1);
    const box = { x: 0, y: 0, w: 960, h: 540 };
    const view = GenMaps.view(
      gen,
      Generators.state(gen, Project.data, 5.1, { t: 5.1, cell: null }),
      960,
      540
    );
    const { data } = ctx.getImageData(0, 0, 960, 540);
    const count = { sea: [0, 0], land: [0, 0] };
    for (let y = 2; y < 540; y += 3)
      for (let x = 2; x < 960; x += 3) {
        const spot = GenMaps.under(view, box, x, y);
        const h = GenMaps.height(view.land, spot.x, spot.y);
        if (Math.abs(h - view.land.sea) < 0.03) continue;
        const side = count[h < view.land.sea ? 'sea' : 'land'];
        side[0]++;
        if (data[(y * 960 + x) * 4] > 60) side[1]++;
      }
    const there = GenMaps.under(view, box, 200, 100);
    const back = GenMaps.place(view, box, there);
    const old = Generators.normalise([
      { id: 'x', style: 'maps', map: 'x', land: 'x', lettering: 'x', zoom: 7 },
    ])[0];
    return {
      wrong,
      count: all.length,
      land: a.every((v, i) => v === b[i]) && a.some((v, i) => v !== c[i]),
      letters: new Set(letters).size === 3,
      grey: draw({ map: 'relief', lettering: 'off' }, 2.37).grey,
      sea: count.sea[1] / count.sea[0],
      dry: count.land[1] / count.land[0],
      place: Math.hypot(back.x - 200, back.y - 100) < 0.01,
      small: draw({ map: 'contour' }, 2.37, 160, 90).lit > 0.02,
      odd: `${old.map} ${old.land} ${old.lettering} ${old.zoom}` === 'contour mountains full 1',
    };
  });
  check(!maps.wrong.empty.length, `all ${maps.count} maps draw${names(maps.wrong.empty)}`);
  check(!maps.wrong.changes.length, `each the same every time${names(maps.wrong.changes)}`);
  check(!maps.wrong.still.length, `and each moves${names(maps.wrong.still)}`);
  check(maps.land, 'a seed always makes the same land, another seed another');
  check(maps.letters && maps.small, 'the lettering is full, on the map or off, and small cells draw');
  check(maps.grey === 0, `the relief is two colours only (${(maps.grey * 100).toFixed(2)}% others)`);
  check(
    maps.place && maps.sea < 0.25 && maps.dry > 0.35,
    `the lettering reads the land that's drawn (lit: sea ${maps.sea.toFixed(2)}, land ${maps.dry.toFixed(2)})`
  );
  check(maps.odd, 'wrong map settings get defaults');

  // the maps' survey (genshow.js)
  const show = await page.evaluate(() => {
    const canvas = new OffscreenCanvas(960, 540);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const make = (settings) =>
      Object.assign(Generators.defaults(), { seed: 7, style: 'maps' }, GEN_LOOK_BASE, settings);
    const draw = (gen, t, w = 960, h = 540, cell = null) => {
      ctx.clearRect(0, 0, 960, 540);
      Generators.drawn = '';
      Generators.paint(ctx, { x: 0, y: 0, w, h }, gen, Project.data, t, { t, cell });
      const { data } = ctx.getImageData(0, 0, w, h);
      let hash = 0;
      let lit = 0;
      for (let i = 0; i < data.length; i += 4) {
        hash = (hash * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) >>> 0;
        if (Math.max(data[i], data[i + 1]) > 60) lit++;
      }
      return { hash, lit: (lit * 4) / data.length };
    };
    const wrong = { empty: [], changes: [], still: [] };
    let count = 0;
    // a step is 4 beats of the 120 BPM grid: 2 s
    const each = (name, gen, times, w, h, cell) => {
      let last = 0;
      for (const t of times) {
        count++;
        const one = draw(gen, t, w, h, cell);
        if (one.lit < 0.01 || one.lit > 0.97) wrong.empty.push(`${name} ${t}`);
        if (draw(gen, t, w, h, cell).hash !== one.hash) wrong.changes.push(`${name} ${t}`);
        if (one.hash === last) wrong.still.push(`${name} ${t}`);
        last = one.hash;
      }
    };
    const steps = [1.1, 3.1, 5.1, 7.1, 9.1, 11.1, 13.1, 15.1];
    for (const key of ['survey', 'vfd', 'tape', 'volcano', 'island', 'coast'])
      each(key, make(GEN_LOOKS[key][1]), steps);
    for (const land of ['islands', 'volcano'])
      each(`sites ${land}`, make({ ...GEN_LOOKS.sites[1], land }), steps);
    for (const [w, h] of [
      [480, 270],
      [160, 90],
      [304, 540],
    ])
      // prettier-ignore
      each(`${w} x ${h}`, make(GEN_LOOKS.vfd[1]), [3.1, 9.1], w, h);
    for (let cell = 0; cell < 6; cell++)
      each(`data ${cell}`, make({ play: 'survey', screen: 'data' }), [9.1], 480, 270, cell);

    // the camera never jumps, not even from one survey to the next
    const land = GenMaps.make('islands', 3);
    let jump = 0;
    let before = null;
    let closest = 0;
    for (let i = 0; i < 32 * 3 * 50; i++) {
      const { cam, magnified, spot } = GenShow.moment(land, 9, i / 50, 4, 1, 0.2, 1 / 6);
      if (before) {
        const moved = Math.hypot(GenMaps.wrap(cam.x - before.x), GenMaps.wrap(cam.y - before.y));
        jump = Math.max(jump, moved / cam.span, Math.abs(cam.spin - before.spin));
      }
      closest = Math.max(closest, magnified);
      before = cam;
      if (!spot) break;
    }
    // turned, places on the land and in the picture still answer to each other, and the shore is where it's drawn
    const gen = make({ map: 'relief', land: 'coast', lettering: 'off' });
    const box = { x: 0, y: 0, w: 960, h: 540 };
    const state = {
      ...Generators.state(gen, Project.data, 2.37, { t: 2.37, cell: null }),
      cam: { x: 0.3, y: 0.6, span: 0.5, spin: 0.8 },
      closer: 1,
      block: 1,
      high: 540,
    };
    Generators.drawn = '';
    Generators.paintPicture(ctx, box, gen, state);
    const view = GenMaps.view(gen, state, 960, 540);
    const { data } = ctx.getImageData(0, 0, 960, 540);
    const count2 = { sea: [0, 0], land: [0, 0] };
    for (let y = 2; y < 540; y += 3)
      for (let x = 2; x < 960; x += 3) {
        const spot = GenMaps.under(view, box, x, y);
        const h = GenMaps.height(view.land, spot.x, spot.y);
        if (Math.abs(h - view.land.sea) < 0.03) continue;
        const side = count2[h < view.land.sea ? 'sea' : 'land'];
        side[0]++;
        if (data[(y * 960 + x) * 4] > 60) side[1]++;
      }
    const back = GenMaps.place(view, box, GenMaps.under(view, box, 200, 100));
    const callouts = (() => {
      // a hunt: as many callouts as asked, all but one leave, and the camera ends on that one
      const out = { most: 0, over: 0, ends: 0, inside: true, jump: 0 };
      const map = { x: 0, y: 0, w: 1300, h: 800 };
      const pen = new ShowPen(ctx, '#ffffff', '#000000', 28, { uTime: 0 });
      const own = make({ calls: 'hunt', callCount: 5 });
      for (let n = 1; n <= 6; n++)
        for (const p of [0.1, 0.52, 0.69, 0.9]) {
          const m = GenShow.moment(land, 9, (n * 8 + 1 + p) * 4, 4, 1, 0.2, 1 / 6, [1.625, 1]);
          const s = { ...m, land, seed: 9, flow: 0, gen: own, state: {}, slices: false };
          const { list, left } = GenCalls.up(pen, map, s, 'full');
          if (p === 0.52) {
            out.most += left;
            const view = { land, map: '', ...m.cam };
            const boxes = list.map(({ site }) => {
              const at = GenMaps.place(view, map, site);
              if (!at.inside) out.inside = false;
              return GenCalls.box(pen, map, at.x, at.y, site, own.callShow, 'full');
            });
            boxes.forEach((a, i) =>
              boxes.slice(i + 1).forEach((b) => {
                if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) out.over++;
              })
            );
          }
          if (p === 0.9) {
            const stays = list.filter(({ age, gone }) => age >= 0 && gone < 0);
            const near = GenShow.moment(land, 9, (n * 8 + 3) * 4, 4, 1, 0.2, 1 / 6, [1.625, 1]).cam;
            const { site } = stays[0];
            const far = Math.hypot(GenMaps.wrap(near.x - site.x), GenMaps.wrap(near.y - site.y));
            if (stays.length === 1 && far < 0.001) out.ends++;
          }
        }
      // on hits, half a second apart: the camera goes there and never jumps
      let last = null;
      for (let time = 12; time < 24; time += 0.01) {
        const calls = Array.from({ length: 14 }, (_, k) => {
          const index = Math.floor(time * 2) - k;
          return { index, since: time - index / 2, flow: index };
        });
        const { cam } = GenCalls.moment(land, 9, calls, 5, 4, 1, 0.2, 1 / 6, [1.625, 1]);
        if (last) {
          const moved = Math.hypot(GenMaps.wrap(cam.x - last.x), GenMaps.wrap(cam.y - last.y));
          out.jump = Math.max(
            out.jump,
            moved / Math.max(cam.span, last.span),
            Math.abs(cam.spin - last.spin)
          );
        }
        last = cam;
      }
      return out;
    })();
    const old = Generators.normalise([
      { id: 'x', style: 'maps', pace: 3, display: 'x', focus: 9, callCount: 40 },
    ])[0];
    return {
      wrong,
      count,
      jump,
      closest,
      place: Math.hypot(back.x - 200, back.y - 100) < 0.01,
      sea: count2.sea[1] / count2.sea[0],
      dry: count2.land[1] / count2.land[0],
      callouts,
      odd:
        `${old.play} ${old.pace} ${old.display} ${old.screen} ${old.focus} ${old.calls} ${old.callCount}` ===
        'drift 4 mix both 1 off 9',
    };
  });
  check(!show.wrong.empty.length, `all ${show.count} moments of the survey draw${names(show.wrong.empty)}`);
  check(!show.wrong.changes.length, `each the same every time${names(show.wrong.changes)}`);
  check(!show.wrong.still.length, `and each moves${names(show.wrong.still)}`);
  check(
    show.jump < 0.2 && show.closest > 4.5,
    `its camera never jumps (at most ${show.jump.toFixed(3)} a 50th of a beat)`
  );
  check(
    show.place && show.sea < 0.25 && show.dry > 0.35,
    `turned round, its lettering reads the land that's drawn (lit: sea ${show.sea.toFixed(2)}, land ${show.dry.toFixed(2)})`
  );
  check(
    show.callouts.most === 30 && show.callouts.ends === 6 && show.callouts.inside && !show.callouts.over,
    `callouts narrow down: five up, none over another, then one, where the camera goes (${JSON.stringify(show.callouts)})`
  );
  check(
    show.callouts.jump < 0.3,
    `on hits its camera never jumps (at most ${show.callouts.jump.toFixed(3)})`
  );
  check(show.odd, 'older map recipes keep drifting, wrong survey settings get defaults');

  // real places (places.js), packed with the app, and what the sound sets off
  const real = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(960, 540);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const make = (settings) =>
      Object.assign(
        Generators.defaults(),
        GEN_LOOK_BASE,
        { seed: 7, style: 'maps', play: 'survey' },
        settings
      );
    const draw = (gen, t) => {
      ctx.clearRect(0, 0, 960, 540);
      Generators.drawn = '';
      Generators.paint(ctx, { x: 0, y: 0, w: 960, h: 540 }, gen, Project.data, t, { t, cell: null });
      const { data } = ctx.getImageData(0, 0, 960, 540);
      let hash = 0;
      let lit = 0;
      for (let i = 0; i < data.length; i += 4) {
        hash = (hash * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) >>> 0;
        if (data[i] > 60) lit++;
      }
      return { hash, lit: (lit * 4) / data.length };
    };
    const wrong = [];
    for (const [id, [, , lat, lon, km]] of Object.entries(PLACES)) {
      await Places.load(id).catch(() => {});
      const land = Places.lands.get(id);
      const finite = land && land.h.every((v) => v >= 0 && v <= 1);
      const named =
        land && land.peaks.length > 1 && land.peaks.every(({ x, y }) => x > 0 && x < 1 && y > 0 && y < 1);
      if (!finite || !named || land.lat !== lat || land.lon !== lon || land.km !== km) wrong.push(id);
    }
    // Mount Royal: its height, the river beside it, downtown's streets and buildings, and none of that in the river
    await Places.load('mountroyal');
    const land = Places.lands.get('mountroyal');
    const at = (lat, lon) => {
      const degrees = land.km / 111.32;
      const round = Math.cos((land.lat * Math.PI) / 180);
      return [((lon - land.lon) * round) / degrees + 0.5, (lat - land.lat) / degrees + 0.5];
    };
    const summit = Number(GenMaps.reading(land, ...at(45.5086, -73.5897)));
    const river = GenMaps.reading(land, ...at(45.5165, -73.543));
    const town = Places.counts(land, ...at(45.503, -73.571), 0.1);
    const wet = Places.counts(land, ...at(45.5165, -73.543), 0.02);
    const [north, west] = Places.coordinates(land, ...at(45.5086, -73.5897));

    const streets = [true, false].map((on) => draw(make({ land: 'mountroyal', streets: on }), 1.1).hash);
    // it stops at its edges
    let out = 0;
    const [w, h] = [1.6, 1];
    for (let i = 0; i < 32 * 4 * 10; i++) {
      const { cam } = GenShow.moment(land, 9, i / 10, 4, 0.6, 0.12, 1 / 6, [w, h]);
      if (
        Math.abs(cam.x - 0.5) + (cam.span * w) / 2 > 0.5001 ||
        Math.abs(cam.y - 0.5) + (cam.span * h) / 2 > 0.5001
      )
        out++;
    }
    // each trigger does something, the same each time, and nothing when it's off
    const heard = { ...Project.data.audio };
    Object.assign(Project.data.audio, { on: true, input: 'bpm', bpm: 120 }); // (with no sound most stay still)
    const plain = draw(make({ land: 'mountroyal' }), 2.6).hash;
    const idle = [];
    for (const key of Object.keys(GEN_TRIGGERS)) {
      const calls = key.startsWith('onCall') ? 'stream' : 'off';
      // (the buildings are a journey's: at its ninth step)
      const own = { land: 'mountroyal', calls, ...(key === 'onCity' ? { play: 'journey', pace: 1 } : {}) };
      const when = key === 'onCity' ? 4.1 : 2.6;
      const gen = make({ ...own, [key]: 'beat' });
      const one = draw(gen, when).hash;
      const still = calls === 'off' && key !== 'onCity' ? plain : draw(make(own), when).hash;
      if (one === still || draw(gen, when).hash !== one) idle.push(key);
    }
    Object.assign(Project.data.audio, heard);
    // a track: thumps on the seconds, ticks between them
    const rate = 44100;
    const buffer = new AudioBuffer({ length: rate * 8, sampleRate: rate, numberOfChannels: 1 });
    const sound = buffer.getChannelData(0);
    for (let s = 1; s < 8; s++)
      for (let i = 0; i < rate * 0.12; i++) {
        const fade = Math.exp(-i / (rate * 0.03));
        sound[s * rate + i] += 0.8 * fade * Math.sin((2 * Math.PI * 60 * i) / rate);
        if (s < 7) sound[(s + 0.5) * rate + i] += 0.4 * fade * Math.sin((2 * Math.PI * 7000 * i) / rate);
      }
    await Sound.setTrack(buffer, 'thumps', new File([], 'thumps.wav'));
    const hit = (source, t) => (Sound.lastHit(Project.data, t, source) || { time: -1 }).time;
    const hits = [hit('bass', 3.4), hit('high', 3.4), hit('high', 3.8), hit('bass', 3.8)];
    Sound.clear();
    return {
      wrong,
      count: Object.keys(PLACES).length,
      summit,
      river,
      town,
      wet: wet.built,
      where: `${north} ${west}`,
      streets: streets[0] !== streets[1],
      out,
      idle,
      hits,
      silent: Sound.lastHit(Project.data, 1.3, 'high', { index: 2, time: 1 }),
    };
  });
  check(!real.wrong.length, `all ${real.count} real places open, with heights and names${names(real.wrong)}`);
  check(
    Math.abs(real.summit - 232) < 5 && real.river === 'WATER' && real.where === '45.5086 N 73.5897 W',
    `Mount Royal is where and as high as it is (${real.summit} m, the river beside it: ${real.river})`
  );
  check(
    real.town.built > 300 && real.town.streets > 8 && real.town.tall > 100 && real.wet < real.town.built / 5,
    `its buildings and streets are counted (${Math.round(real.town.built)} and ${real.town.streets.toFixed(0)} km a km², up to ${real.town.tall} m)`
  );
  check(real.streets, 'Streets shows and hides them');
  check(!real.out, `the survey stays inside a real place (${real.out} moments outside)`);
  check(!real.idle.length, `every sound trigger moves something, the same each time${names(real.idle)}`);
  check(
    [3, 2.5, 3.5, 3].every((t, i) => Math.abs(real.hits[i] - t) < 0.06),
    `they follow the track's bass and high hits (${real.hits.map((t) => t.toFixed(2)).join(', ')})`
  );

  // the journey (genjourney.js): invented countries, the globe, the wireframe city, tours and transitions
  const trip = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(960, 540);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const make = (settings) =>
      Object.assign(
        Generators.defaults(),
        GEN_LOOK_BASE,
        { seed: 7, style: 'maps', play: 'journey', pace: 1, land: 'harbour' },
        settings
      );
    const draw = (gen, t, w = 960, h = 540) => {
      ctx.clearRect(0, 0, 960, 540);
      Generators.drawn = '';
      Generators.paint(ctx, { x: 0, y: 0, w, h }, gen, Project.data, t, { t, cell: null });
      const { data } = ctx.getImageData(0, 0, w, h);
      let hash = 0;
      let lit = 0;
      for (let i = 0; i < data.length; i += 4) {
        hash = (hash * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) >>> 0;
        if (data[i] > 60) lit++;
      }
      return { hash, lit: (lit * 4) / data.length };
    };
    // every country has a shore, roads, towns with buildings and names, inside its edges, the same each time
    const poor = [];
    for (const kind of Object.keys(GEN_COUNTRIES))
      for (const seed of [1, 7, 60]) {
        const land = GenInvent.make(kind, seed, 7);
        const again = GenInvent.make(kind, seed, 7);
        const named = land.peaks.every(({ x, y }) => x > 0 && x < 1 && y > 0 && y < 1);
        const towns = land.peaks.filter((one) => one.kind === 'town').length;
        const built = land.built.reduce((a, b) => a + b, 0);
        const same = land.h.every((v, i) => v === again.h[i]) && again.name === land.name;
        const dry = land.dry > 20 && land.dry < 99;
        const roads = land.lines[0].length > 4 && land.lines[1].length > 20;
        if (!named || towns < 3 || built < 800 || !same || !dry || !roads)
          poor.push(
            `${kind} ${seed}: ${[named, towns, built, same, land.dry, land.lines.map((l) => l.length)]}`
          );
      }
    // buildings stand apart from the streets and in the disc
    const land = GenMaps.land(make());
    const wrong = { empty: [], changes: [], still: [], cuts: [] };
    let built = 0;
    let out = 0;
    for (let n = 0; n < 4; n++) {
      const { spot } = GenJourney.moment(land, 7, n * 10 + 5, 1, 0.6, 0.12, 1 / 6, [1.6, 1]);
      const { buildings } = GenCity.of(land, spot, 7);
      built += buildings.length;
      out += buildings.filter(({ far }) => far > 1).length;
    }
    for (const [w, h] of [
      [960, 540],
      [480, 270],
      [240, 135],
    ])
      // prettier-ignore
      for (let step = 0; step < 10; step++) {
        const gen = make({ radar: '2', calls: 'hunt' });
        const t = (step + 0.6) / 2;
        const one = draw(gen, t, w, h);
        const name = `${GenJourney.STEPS[step]} ${w}`;
        if (one.lit < 0.004) wrong.empty.push(name);
        if (draw(gen, t, w, h).hash !== one.hash) wrong.changes.push(name);
        if (draw(gen, t + 0.05, w, h).hash === one.hash) wrong.still.push(name);
      }
    // a transition mixes the two while it lasts, and is gone after it
    for (const change of Object.keys(GEN_CHANGES).slice(1)) {
      const during = [draw(make({ change }), 1.62).hash, draw(make(), 1.62).hash];
      const after = [draw(make({ change }), 1.9).hash, draw(make(), 1.9).hash];
      if (during[0] === during[1] || after[0] !== after[1]) wrong.cuts.push(change);
    }
    // the map's camera moves without a jump; the city starts from where the map was
    let jump = 0;
    let last = null;
    for (let i = 0; i < 2000; i++) {
      const m = GenJourney.moment(land, 7, i / 50, 1, 0.6, 0.12, 1 / 6, [1.6, 1]);
      if (last && m.stage === 'map' && last.stage === 'map' && m.n === last.n)
        jump = Math.max(
          jump,
          Math.hypot(m.cam.x - last.cam.x, m.cam.y - last.cam.y) / Math.max(m.cam.span, last.cam.span)
        );
      last = m;
    }
    const tour = make({ land: 'tour' });
    const ids = Array.from({ length: 5 }, (_, n) => GenTour.at(tour, n).land);
    const odd = Generators.normalise([{ id: 'a', change: 'x', radar: 3, land: 'nowhere' }])[0];
    const kept = Generators.normalise([
      { id: 'a', change: 'iris', radar: '4', land: 'worlds', play: 'journey' },
    ])[0];
    const earth = GenGlobe.earth();
    return {
      poor,
      wrong,
      built,
      out,
      jump,
      tour: new Set(ids).size === 5 && ids.every((id) => id in PLACES),
      odd: `${odd.change} ${odd.radar} ${odd.land} | ${kept.change} ${kept.radar} ${kept.land} ${kept.play}`,
      globe: [
        [50, -97],
        [40, -40],
        [-25, 134],
        [0, -150],
        [48, 2],
      ].map(([lat, lon]) => earth.land(lat, lon)),
    };
  });
  check(!trip.poor.length, `invented countries have a shore, roads, towns and buildings${names(trip.poor)}`);
  check(trip.built > 1200 && !trip.out, `the wireframe cities are built up (${trip.built} in four)`);
  check(!trip.wrong.empty.length, `every step of the journey draws, at every size${names(trip.wrong.empty)}`);
  check(!trip.wrong.changes.length, `each the same every time${names(trip.wrong.changes)}`);
  check(!trip.wrong.still.length, `and each moves${names(trip.wrong.still)}`);
  check(
    !trip.wrong.cuts.length,
    `transitions show, and are over when they should be${names(trip.wrong.cuts)}`
  );
  check(trip.jump < 0.3, `over the map its camera never jumps (at most ${trip.jump.toFixed(3)})`);
  check(trip.tour, 'a tour goes to five different places');
  check(
    trip.odd === 'cut off mountains | iris 4 worlds journey',
    `its settings are kept, wrong ones get defaults (${trip.odd})`
  );
  check(
    trip.globe.join() === 'true,false,true,false,true',
    `the globe's land is where it is on Earth (${trip.globe.join()})`
  );

  // the wireframe city, the endless scroll, and sources linked to each other (genwire, gentraffic, genscroll, genlink)
  const more = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(960, 540);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const make = (settings) =>
      Object.assign(Generators.defaults(), GEN_LOOK_BASE, { seed: 7, style: 'maps', pace: 1 }, settings);
    const draw = (gen, t, w = 960, h = 540, project = Project.data) => {
      ctx.clearRect(0, 0, 960, 540);
      Generators.drawn = '';
      Generators.paint(ctx, { x: 0, y: 0, w, h }, gen, project, t, { t, cell: null });
      const { data } = ctx.getImageData(0, 0, w, h);
      let hash = 0;
      let lit = 0;
      for (let i = 0; i < data.length; i += 4) {
        hash = (hash * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) >>> 0;
        if (data[i] > 60) lit++;
      }
      return { hash, lit: (lit * 4) / data.length };
    };
    const wrong = { empty: [], changes: [], still: [], same: [] };
    const every = (gen, t, name, w, h) => {
      const one = draw(gen, t, w, h);
      if (one.lit < 0.003) wrong.empty.push(name);
      if (draw(gen, t, w, h).hash !== one.hash) wrong.changes.push(name);
      if (draw(gen, t + 0.06, w, h).hash === one.hash) wrong.still.push(name);
    };
    const city = (settings) => make({ play: 'city', land: 'mountains', traffic: 0.7, ground: 'lines', ...settings }); // prettier-ignore
    for (const [w, h] of [
      [960, 540],
      [240, 135],
    ])
      // prettier-ignore
      for (let step = 0; step < 8; step++) {
        every(city(), (step + 0.5) / 2, `${GenWire.STEPS[step]} ${w}`, w, h);
        every(city({ start: 'city' }), (step + 0.5) / 2, `${GenWire.STEPS[step]} from nothing ${w}`, w, h);
      }
    for (const settings of [{ traffic: 0 }, { marks: false }, { ground: 'net' }])
      if (draw(city(settings), 2.75).hash === draw(city(), 2.75).hash) wrong.same.push(Object.keys(settings)[0]); // prettier-ignore
    const land = GenMaps.land(city());
    const spots = [0, 1, 2].map((n) => GenWire.moment(land, 7, n * 8, 1, 0.6, 0.12, 1 / 6, [1.7, 1]).spot);
    const towns = spots.map((spot) => GenCity.of(land, spot, 7, true));
    // downtown Montreal's own buildings
    const real = make({ play: 'city', land: 'downtownmontreal' });
    await Places.ready([real]);
    const montreal = GenMaps.land(real);
    const middle = GenCity.of(montreal, { x: 0.5, y: 0.5 }, 7, true);

    // the scroll: as fast all the way, and inside a real place
    let uneven = 0;
    let out = 0;
    for (const scroll of Object.keys(GEN_WAYS)) {
      every(make({ play: 'scroll', scroll }), 3, `scroll ${scroll}`);
      every(make({ play: 'scroll', scroll, map: 'flight' }), 3, `fly ${scroll}`);
      const gen = make({ play: 'scroll', scroll });
      const at = (flow, of) => GenScroll.moment(of, 7, flow, 1, 0.6, 0.12, 1 / 6, [1.7, 1], gen).cam;
      const speed = GenScroll.speed(gen, 0.6);
      for (let i = 0; i < 4000; i++) {
        const [a, b] = [at(i / 10, land), at((i + 1) / 10, land)];
        uneven = Math.max(uneven, Math.abs(Math.hypot(b.x - a.x, b.y - a.y) / speed / 0.1 - 1));
        const { x, y, span } = at(i / 10, montreal);
        const reach = [(span * 1.7) / 2, span / 2];
        if (Math.min(x - reach[0], 1 - x - reach[0], y - reach[1], 1 - y - reach[1]) < -1e-6) out++;
      }
    }
    // …whatever the beats do (no sound at all, a steady BPM, hits at uneven times, a live input), and no beat shows on the map; the
    // survey's widest view, which its camera is measured in, stays the same through a beat too
    const jerks = {};
    const screen = { w: 960, h: 540 };
    const audio = { ...Project.data.audio };
    const sounds = {
      beats: Sound.beats,
      grid: Sound.grid,
      liveBeats: Sound.liveBeats,
      lastBeat: Sound.lastBeat,
      countAt: Sound.countAt,
    };
    const times = Array.from({ length: 40 }, (_, i) => i * 0.7 + 0.25 * Math.sin(i * 5));
    Object.assign(Project.data.audio, { on: true, input: 'bpm', bpm: 55, downbeat: null });
    const kinds = {
      off: {},
      bpm: {},
      hits: { beats: () => times, grid: () => null },
      live: {
        liveBeats: () => true,
        countAt: () => null,
        lastBeat: (_, t) => ({ index: Sound.beatBefore(times, t), time: times[Sound.beatBefore(times, t)] }),
      },
    };
    for (const [kind, sound] of Object.entries(kinds)) {
      Object.assign(Sound, sounds, sound);
      Project.data.audio.on = kind !== 'off';
      const worst = { step: 0, pulse: 0, wide: 0 };
      const strip = make({ ...GEN_LOOKS.strip[1], land: 'mountains' });
      const survey = make({ play: 'survey' });
      let before = null;
      for (let i = 0; i < 300; i++) {
        const t = 3 + i / 30;
        const state = Generators.state(strip, Project.data, t, { t, cell: null });
        const { cam } = GenShow.shot(strip, state, state.flow, screen, 'full');
        const wide = GenShow.views(
          survey,
          Generators.state(survey, Project.data, t, { t, cell: null }),
          screen
        ).wide;
        if (before) {
          const step = Math.hypot(cam.x - before.cam.x, cam.y - before.cam.y);
          if (before.step) worst.step = Math.max(worst.step, Math.abs(step / before.step - 1));
          worst.wide = Math.max(worst.wide, Math.abs(wide / before.wide - 1));
          before.step = step;
        }
        worst.pulse = Math.max(worst.pulse, state.uLift, state.punch, state.sweep + 1);
        before = { cam, wide, step: before && before.step };
      }
      jerks[kind] = Math.max(...Object.values(worst));
    }
    Object.assign(Sound, sounds);
    Project.data.audio = audio;
    // with nothing to listen to, nothing pulses in any ready-made look, and a map on the beat and a camera going closer move evenly
    const quiet = { pulse: [], jumps: 0, zoom: 0, bpm: 0 };
    Project.data.audio.on = false;
    for (const [key, [, look]] of Object.entries(GEN_LOOKS)) {
      const gen = make({ ...look, glitch: 1, hits: 'chaos' });
      let most = 0;
      for (let i = 0; i < 45; i++) {
        const t = 3 + i / 30;
        const s = Generators.state(gen, Project.data, t, { t, cell: null });
        const shaken = Object.keys(s.hits || {}).filter((k) => k in GEN_TRIGGERS && !GEN_UNHEARD.includes(k));
        const own = gen.style === 'maps' ? s.uGlitch + s.uInvert + s.uThresh + s.uBlack + s.uWhite : 0;
        const maps = gen.style === 'maps' ? s.uLift + s.punch + s.sweep + 1 : 0;
        most = Math.max(most, s.uPulse + (s.uSwell || 0) + (s.uStir || 0) + own + maps + shaken.length);
      }
      if (most) quiet.pulse.push(key);
    }
    const flows = make({ snap: 1, jolt: 1 });
    const flowsOn = GenMaps.land(flows);
    const steps = Array.from({ length: 300 }, (_, i) => {
      const t = 3 + i / 60;
      const at = MapMotion.path(
        flows,
        Generators.state(flows, Project.data, t, { t, cell: null }),
        flowsOn,
        0.4
      );
      return [at.x, at.y];
    }).map(([x, y], i, all) => (i ? Math.hypot(x - all[i - 1][0], y - all[i - 1][1]) : 0));
    for (let i = 2; i < steps.length; i++)
      quiet.jumps = Math.max(quiet.jumps, Math.abs(steps[i] / steps[i - 1] - 1));
    const closer = (i) => GenShow.closer(i / 120, { even: true });
    for (let i = 1; i <= 120; i++) quiet.zoom = Math.max(quiet.zoom, closer(i) - closer(i - 1));
    Object.assign(Project.data.audio, { on: true, input: 'bpm', bpm: 120 });
    quiet.bpm = Generators.state(flows, Project.data, 3.01, { t: 3.01, cell: null }).uPulse;
    Object.assign(Project.data.audio, { ...audio });
    // what's tracked comes in at one side, crosses with the land, and goes at the other
    const gen = { ...make({ play: 'scroll', map: 'contour' }), flying: false };
    const box = { x: 0, y: 0, w: 960, h: 540 };
    const seen = new Map();
    for (let i = 0; i < 900; i++) {
      const { cam } = GenScroll.moment(land, 7, 64 + i / 10, 1, 0.5, 0.12, 1 / 6, [16 / 9, 1], gen);
      const { step, ...view } = { land, map: 'contour', ...cam, step: 0 };
      for (const one of GenScroll.tracked(land, gen, { cam }, view, box)) {
        const list = seen.get(one.peak) || [[]];
        const last = list[list.length - 1];
        // (the land comes round again: another crossing)
        if (last.length && last[last.length - 1][0] < i - 1) list.push([[i, one.px, one.py]]);
        else last.push([i, one.px, one.py]);
        seen.set(one.peak, list);
      }
    }
    const crossings = [...seen.values()]
      .flat()
      .filter((list) => list[0][0] > 0 && list[list.length - 1][0] < 899);
    const crossed = crossings.filter(
      (list) =>
        list[0][1] > 860 &&
        list[list.length - 1][1] < 100 &&
        list.every(([, x, y], k) => !k || (x < list[k - 1][1] && Math.abs(y - list[k - 1][2]) < 0.01))
    ).length;

    // links: the same land and the same spot; round in a circle is refused, and does no harm
    const leader = { ...make({ play: 'survey', land: 'harbour', pace: 2 }), id: 'one', vary: 'own' };
    const map = { ...make({ play: 'survey', map: 'relief', seed: 90, link: 'one' }), id: 'two' };
    const wire = { ...make({ play: 'city', seed: 91, link: 'two', pace: 4 }), id: 'three' };
    const project = { ...Project.data, generators: [leader, map, wire], cells: [{ seed: 5, source: { kind: 'gen', id: 'one' } }] }; // prettier-ignore
    const spotOf = (one, t, look = { t, cell: null }) => {
      const linked = GenLink.follow(one, project, t, look);
      const state = linked.state || Generators.state(linked.gen, project, t, look);
      const shot = GenShow.shot(linked.gen, state, state.flow, { w: 960, h: 540 }, 'full');
      return { land: shot.land, n: shot.m.n, whole: shot.m.whole, x: shot.m.spot.x, y: shot.m.spot.y };
    };
    let apart = 0;
    for (let t = 0; t < 60; t += 1.7) {
      const [a, b, c] = [spotOf(leader, t, { t, cell: 5 }), spotOf(map, t), spotOf(wire, t)];
      if (a.land !== b.land || a.land !== c.land || a.x !== b.x || a.y !== b.y) apart++;
      // (the wireframe goes on to a place once it's picked)
      const before = GenLink.follow(leader, project, t, { t, cell: 5 }).gen.sites(c.n);
      if (c.x !== before.x || c.y !== before.y || a.n - c.n > 1 || c.n > a.n) apart++;
    }
    const round = GenLink.allowed(leader, wire, project);
    leader.link = 'three';
    draw(wire, 3, 960, 540, project);
    const kept = Generators.normalise([{ ...wire, scroll: 'x', scrollSpeed: 5, start: 'y', marks: false }])[0]; // prettier-ignore
    return {
      wrong,
      towns: towns.map(({ buildings }) => buildings.length),
      trains: towns.map((one) => GenTraffic.routes(one)[2].length),
      blocks: montreal.blocks.length,
      middle: [middle.known, middle.buildings.length, middle.tallest[0].metres],
      far: middle.buildings.filter(({ far }) => far > 1).length,
      uneven,
      jerks,
      quiet,
      out,
      crossings: [crossed, crossings.length],
      apart,
      round,
      kept: `${kept.link} ${kept.scroll} ${kept.scrollSpeed} ${kept.start} ${kept.marks} ${kept.traffic}`,
    };
  });
  check(!more.wrong.empty.length, `the wireframe city and the scroll draw at every step${names(more.wrong.empty)}`); // prettier-ignore
  check(!more.wrong.changes.length, `each the same every time${names(more.wrong.changes)}`);
  check(!more.wrong.still.length, `and each moves${names(more.wrong.still)}`);
  check(!more.wrong.same.length, `traffic, callouts and the ground can be switched${names(more.wrong.same)}`);
  check(
    Math.min(...more.towns) > 80 && Math.min(...more.trains) > 0,
    `a land without towns gets one, with train lines (${more.towns.join(', ')} buildings)`
  );
  check(
    more.blocks > 9000 && more.middle[0] && more.middle[1] > 300 && more.middle[2] > 150 && !more.far,
    `downtown Montreal stands in its real buildings (${more.middle[1]} in the middle, the highest ${more.middle[2]} m)`
  );
  check(more.uneven < 0.001, `the scroll keeps its pace (${more.uneven.toFixed(4)} off)`);
  for (const [kind, off] of Object.entries(more.jerks))
    check(off < 0.001, `no beat shows in how a map goes by (${kind}: ${off.toFixed(4)} off)`);
  check(
    !more.quiet.pulse.length,
    `with no sound and no BPM nothing pulses (${more.quiet.pulse.join(', ') || 'in any look'})`
  );
  check(
    more.quiet.jumps < 0.2,
    `a map on the beat then flows on evenly (${more.quiet.jumps.toFixed(3)} at most)`
  );
  check(
    more.quiet.zoom < 0.03,
    `and the survey's camera goes closer in one move (${more.quiet.zoom.toFixed(3)})`
  );
  check(more.quiet.bpm > 0.8, 'with a BPM it is back on the beat');
  check(!more.out, `and stays inside a real place (${more.out} moments outside)`);
  check(
    more.crossings[0] === more.crossings[1] && more.crossings[1] > 3,
    `what it tracks crosses the picture from side to side (${more.crossings.join(' of ')})`
  );
  check(!more.apart, `linked sources show the same place and spot (${more.apart} moments apart)`);
  check(!more.round, "a link that goes round in a circle isn't offered");
  check(more.kept === 'two right 1 map false 0', `their settings are kept (${more.kept})`);

  // anywhere else: the heights are downloaded once, then kept, and saved with the clips
  let asked = [];
  const tile = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(256, 256);
    for (let i = 0; i < 65536; i++) {
      const metres = 300 + 200 * Math.sin((i % 256) / 20) * Math.sin(Math.floor(i / 256) / 20) + 32768;
      image.data.set([metres >> 8, metres & 255, (metres % 1) * 256, 255], i * 4);
    }
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.route('https://s3.amazonaws.com/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(tile, 'base64'),
    });
  });
  const typed = () =>
    page.evaluate(async () => {
      Object.assign(Project.data.generators[0], GEN_LOOK_BASE, GEN_LOOKS.survey[1], {
        land: 'anywhere',
        at: '46.8139, -71.2080',
        km: 20,
      });
      Project.changed('generators');
      Places.lands.clear();
      await Generators.settle(Project.data);
      const land = GenMaps.land(Project.data.generators[0]);
      await new Promise((resolve) => setTimeout(resolve, 200));
      const { files } = await Bundle.contents();
      return {
        range: land && [land.base, land.base + land.top].map(Math.round),
        peaks: land && land.peaks.length,
        kept: files.filter(({ kind }) => kind === 'place').map(({ blob }) => blob.size),
        note: UI.liveUi.placeNote.textContent,
      };
    });
  const first = await typed();
  const tiles = asked.length;
  asked = [];
  const again = await typed();
  check(
    first.range &&
      Math.abs(first.range[0] - 100) < 8 &&
      Math.abs(first.range[1] - 500) < 8 &&
      first.peaks > 3,
    `a place typed in gets its heights (${first.range} m from ${tiles} tiles)`
  );
  check(
    !asked.length &&
      again.peaks === first.peaks &&
      again.kept[0] === 512 * 512 * 4 &&
      /offline/.test(again.note),
    `once: then they're kept, and saved with the clips (${asked.length} more tiles, ${again.kept} bytes)`
  );
  await page.unroute('https://s3.amazonaws.com/**');
  // how maps move (mapmotion.js) and their panels (mappanels.js), on the steady 120 BPM grid
  const moves = await page.evaluate(() => {
    const canvas = new OffscreenCanvas(960, 540);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const recipe = (settings) => {
      const base = Object.assign(Generators.defaults(), GEN_LOOK_BASE, {
        seed: 42,
        style: 'maps',
        vary: 'off',
      });
      return Generators.normalise([Object.assign(base, settings)])[0];
    };
    const box = { x: 0, y: 0, w: 960, h: 540 };
    const draw = (gen, t) => {
      Generators.drawn = '';
      Generators.paint(ctx, box, gen, Project.data, t, { t });
      const { data } = ctx.getImageData(0, 0, 960, 540);
      let hash = 0;
      for (let i = 0; i < data.length; i += 4) hash = (hash * 31 + data[i]) >>> 0;
      return hash;
    };
    const still = { snap: 1, jolt: 0, lift: 0, glide: 0, scan: 0, lettering: 'off' };
    const out = { beat: [], quiet: [], shots: [], jumps: [], cuts: [] };
    for (const map of Object.keys(GEN_MAPS)) {
      // only the beat moves it: the same between two beats, another picture after the next
      const gen = recipe({ map, land: 'mountains', ...still, step: 1, turn: 1 });
      const [a, b, c] = [4.2, 4.45, 4.7].map((t) => draw(gen, t));
      if (a !== b || b === c) out.beat.push(map);
      const none = recipe({ map, land: 'mountains', ...still, step: 0, turn: 0 });
      if (draw(none, 4.2) !== draw(none, 9.33)) out.quiet.push(map);
    }
    for (const [name, [, shots]] of Object.entries(MAP_SEQUENCES)) {
      const gen = recipe({ sequence: name });
      const length = shots.reduce((sum, shot) => sum + shot.beats, 0) / 2;
      const seen = new Set();
      for (let t = 0.1; t < length; t += 0.5) {
        const now = MapMotion.shot(gen, Project.data, t, { t }).shot;
        const before = MapMotion.shot(gen, Project.data, Math.max(0, t - 0.2), { t }).shot;
        if (now.index !== before.index && Math.floor(t * 2) % 4) out.cuts.push(name);
        seen.add(now.index);
      }
      if (seen.size !== shots.length) out.shots.push(name);
      const first = draw(gen, 5.3);
      draw(gen, 11.9);
      if (draw(gen, 5.3) !== first) out.jumps.push(name);
    }
    // panels: at a side they stay, apart from each other and inside; the others go somewhere else
    const places = (settings, t) => {
      const gen = recipe({ layout: 'panels', ...settings });
      const state = Generators.state(gen, Project.data, t, { t });
      const plan = GenMaps.layout(gen, 'contour', box);
      return MapPanels.place(gen, state, GenMaps.view(gen, state, 960, 540), plan, box, 'SOMEWHERE');
    };
    const keys = Object.keys(MAP_PANELS);
    const all = (place) => Object.fromEntries(keys.map((key) => [key, place]));
    const spots = (list) => list.map((panel) => `${Math.round(panel.x)},${Math.round(panel.y)}`).join(' ');
    const fixed = Object.fromEntries(keys.map((key, i) => [key, ['tl', 'tl', 'br', 'br', 'top', 'left'][i]]));
    const apart = (list) =>
      list.every(
        (a, i) =>
          a.x >= 0 &&
          a.y >= 0 &&
          a.x + a.w <= 960 &&
          a.y + a.h <= 540 &&
          list.every(
            (b, j) => i === j || a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h
          )
      );
    out.fixed = new Set([1.4, 3.4, 7.9].map((t) => spots(places(fixed, t)))).size === 1;
    out.apart = [fixed, all('tr'), all('roam'), all('clear')].every((one) => apart(places(one, 3.45)));
    out.moving = ['roam', 'clear', 'cursor'].filter(
      (place) => new Set([1.4, 3.4, 5.4, 7.4].map((t) => spots(places({ placeSound: place }, t)))).size < 3
    );
    // a fly-over's summits are where its net is drawn
    // (a fine net: between two rows of a coarse one there is nothing to see)
    const flight = recipe({ map: 'flight', lettering: 'off', density: 1 });
    out.off = [];
    let summits = 0;
    for (const t of [3.4, 8.9, 14.4]) {
      draw(flight, t);
      const view = GenMaps.view(flight, Generators.state(flight, Project.data, t, { t }), 960, 540);
      for (const peak of view.land.peaks) {
        const at = GenMaps.place(view, box, peak);
        if (!at.inside || at.x < 9 || at.y < 9 || at.x > 950 || at.y > 530) continue;
        summits++;
        const { data } = ctx.getImageData(at.x - 8, at.y - 8, 16, 16);
        if (!data.some((v, i) => i % 4 === 0 && v > 60)) out.off.push(peak.name);
      }
    }
    out.summits = summits;
    // with a typed BPM the cuts are on its 1s, wherever the first beat is
    const audio = { ...Project.data.audio, on: true, input: 'bpm', bpm: 133, downbeat: 1.03, count: 8 };
    const timed = { ...Project.data, audio };
    const tempo = recipe({ sequence: 'enhance' });
    let last = null;
    out.timed = 0;
    for (let t = 3; t < 20; t += 0.02) {
      const { index } = MapMotion.shot(tempo, timed, t, { t }).shot;
      if (last !== null && index !== last) out.timed += Sound.countAt(timed, t).position % 4 ? -99 : 1;
      last = index;
    }
    const odd = recipe({ aim: 'x', placeTitle: 'x', sequence: 'x', on: 3, jolt: 9, shots: 7, layout: 0 });
    out.odd = `${odd.aim} ${odd.placeTitle} ${odd.sequence} ${odd.on} ${odd.jolt} ${odd.shots} ${odd.layout}`;
    return out;
  });
  check(!moves.beat.length, `a map can move only on the beat${names(moves.beat)}`);
  check(!moves.quiet.length, `and with its movement at 0 it stays${names(moves.quiet)}`);
  check(
    !moves.shots.length && !moves.cuts.length,
    `sequences play every shot, cut on the 1${names([...moves.shots, ...moves.cuts])}`
  );
  check(moves.timed > 6, `at a typed BPM too (${moves.timed} cuts)`);
  check(!moves.jumps.length, `a sequence is the same wherever it's entered${names(moves.jumps)}`);
  check(moves.fixed && moves.apart, 'panels at a side stay there, clear of each other and inside the cell');
  check(!moves.moving.length, `panels that move do${names(moves.moving)}`);
  check(
    moves.summits > 2 && !moves.off.length,
    `a fly-over's ${moves.summits} summits sit on its land${names(moves.off)}`
  );
  check(moves.odd === 'free tl off 1 1 1 frame', `wrong movement settings get defaults (${moves.odd})`);
  const light = await page.evaluate(async () => {
    const out = { differ: [], skipped: [] };
    for (const land of Object.keys(GEN_LANDS).filter((one) => !(one in GEN_COUNTRIES))) {
      const asked = { land, seed: 77001 };
      if (GenMaps.ready(asked)) out.differ.push('no worker');
      for (let i = 0; i < 100 && !GenMaps.ready(asked); i++)
        await new Promise((done) => setTimeout(done, 50));
      const its = GenMaps.land(asked);
      const own = GenMaps.make(land, 77001);
      const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      if (!its.flatPixels || !same(its.h, own.h) || its.name !== own.name || its.steep !== own.steep)
        out.differ.push(land);
      if (its.tallPixels && !same(its.tallPixels, GenMaps.pixels(own, true))) out.differ.push(`${land} tall`);
    }
    out.worker = !!GenMaps.worker;
    // the same picture with nothing ruled out: everywhere as high as can be
    const cx = new OffscreenCanvas(480, 270).getContext('2d', { willReadFrequently: true });
    const gen = Object.assign(Generators.defaults(), { seed: 77001, vary: 'off' }, GEN_LOOK_BASE, {
      style: 'maps',
      hits: 'off',
      lettering: 'off',
    });
    const picture = (its) => {
      Generators.drawn = '';
      Generators.paint(cx, { x: 0, y: 0, w: 480, h: 270 }, its, Project.data, 3.1, {});
      return cx.getImageData(0, 0, 480, 270).data;
    };
    const { highest, highestAhead } = GenMaps;
    for (const map of ['slices', 'flight'])
      for (const land of Object.keys(GEN_LANDS)) {
        const its = { ...gen, map, land };
        const quick = picture(its);
        GenMaps.lands.clear();
        GenMaps.highest = (h) => new Float32Array(h.length).fill(1);
        GenMaps.highestAhead = () => 1;
        const slow = picture(its);
        Object.assign(GenMaps, { highest, highestAhead });
        GenMaps.lands.clear();
        if (!quick.some((v, i) => i % 4 < 3 && v > 60) || quick.some((v, i) => Math.abs(v - slow[i]) > 8))
          out.skipped.push(`${map} ${land}`);
      }
    // one big picture, then many small ones
    const { canvas } = Generators.gl;
    Generators.fit(canvas, 1920, 1080);
    for (let i = 0; i < Generators.FIT * 2; i++) Generators.fit(canvas, 200, 100);
    out.canvas = `${canvas.width} × ${canvas.height}`;
    Generators.drawn = '';
    return out;
  });
  check(
    !light.differ.length && !light.worker,
    `a worker makes the same land, then ends${names(light.differ)}`
  );
  check(!light.skipped.length, `slices and fly-overs skip only what can't be seen${names(light.skipped)}`);
  check(light.canvas === '200 × 100', `the canvas pictures are copied from shrinks again (${light.canvas})`);
  await page.evaluate(() => {
    Object.assign(Project.data.generators[0], GEN_LOOK_BASE, GEN_LOOKS.survey[1]);
    Project.data.loop.on = false;
    Project.changed('generators');
  });
  const mapRender = await renderCell(2.4, 0);
  const mapDirect = await draw(mapRender.time);
  check(mapDirect.lit > 0.02 && mapRender.hash === mapDirect.hash, 'the render draws a map the same');
  const mapStart = await draw(0, true);
  const mapEnd = await draw(length, true);
  check(mapStart.hash === mapEnd.hash, 'and its loop meets');
  await page.waitForTimeout(600);
  const mapAsleep = await page.evaluate(async () => {
    const real = Preview.draw;
    let frames = 0;
    Preview.draw = function (...args) {
      frames++;
      return real.apply(this, args);
    };
    await new Promise((resolve) => setTimeout(resolve, 800));
    Preview.draw = real;
    return frames;
  });
  check(mapAsleep === 0, `paused on a map the preview draws nothing (${mapAsleep} frames)`);

  // a ready-made look, from the panel
  const look = await page.evaluate(() => {
    UI.liveId = Project.data.generators[0].id;
    UI.applyLiveLook('topo');
    const gen = UI.liveGen();
    const shown = (node) => !node.hidden;
    return (
      gen.style === 'lines' &&
      gen.palette === 'neon' &&
      UI.liveUi.line.value === 'topo' &&
      UI.liveUi.styled.every(([styles, node]) => shown(node) === styles.includes('lines')) &&
      !shown(UI.liveUi.colourRow)
    );
  });
  check(look, "a ready-made look sets the recipe, and the panel shows that style's controls");

  // a deleted generator: the cell keeps its source and draws black
  const gone = await page.evaluate(() => {
    UI.liveId = Project.data.generators[0].id;
    UI.removeLive();
    return Project.data.cells[0].source && Project.data.cells[0].source.kind;
  });
  const binAfter = await page.evaluate(() => Media.bin('bin-live').clipIds.length);
  check(binAfter === 0, 'deleting a live source takes it out of folders');
  const black = await draw(2.37);
  check(gone === 'gen' && black.lit === 0, 'deleting a live source leaves its cells black, source kept');

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  if (failures.length) {
    console.log(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
})();
