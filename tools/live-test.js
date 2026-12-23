/* Live sources test: a generator played by a cell (a source of kind 'gen') opens no deck or decoder, draws the
 * same picture every time for the same moment, draws the same picture in the render as a direct draw, moves
 * with time and the beats, and in loop mode starts on what the end leads into. Cells playing one recipe differ
 * (recipe.vary) and stay deterministic; a recipe in one of your folders plays through swaps like a clip, drawn
 * the same in the preview (no deck) and the render (no reader). Every line and 3D shape compiles, draws, moves and
 * repeats; the finishes and palettes show; the preview sleeps when paused on one. Maps (genmaps.js): each map and land
 * draws, moves and repeats, black and white stay so, the lettering reads the land the shader draws, and the render
 * waits for its typeface; the maps' survey (genshow.js) draws at every step and size, never jumps, and turns with its
 * lettering. Opens the app in headless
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
  await page.goto('file://' + path.join(root, 'index.html'));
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
    draw({ map: 'relief', land: 'coast', lettering: 'off' }, 2.37);
    const box = { x: 0, y: 0, w: 960, h: 540 };
    const view = GenMaps.view(
      gen,
      Generators.state(gen, Project.data, 2.37, { t: 2.37, cell: null }),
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
    for (const [w, h] of [[480, 270], [160, 90], [304, 540]]) // prettier-ignore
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
    const old = Generators.normalise([{ id: 'x', style: 'maps', pace: 3, display: 'x', focus: 9 }])[0];
    return {
      wrong,
      count,
      jump,
      closest,
      place: Math.hypot(back.x - 200, back.y - 100) < 0.01,
      sea: count2.sea[1] / count2.sea[0],
      dry: count2.land[1] / count2.land[0],
      odd: `${old.play} ${old.pace} ${old.display} ${old.screen} ${old.focus}` === 'drift 4 mix both 1',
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
  check(show.odd, 'older map recipes keep drifting, wrong survey settings get defaults');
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
