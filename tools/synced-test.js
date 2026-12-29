/* synced-test.js: live sources filled with Start: Synced (cell.synced, GenCopies), no clips.
 *
 *   node tools/synced-test.js
 *
 * Every cell shows one and the same picture, whatever the recipe's Cells says, on cells and in folders, at the loop point,
 * hours into a Show and through swaps; it is drawn once a frame and copied, in spans too; a cell's own colours go over it; 4:3 mode
 * stretches a recipe drawn for 4:3; the project keeps it; Staggered and older projects are as before; a render shows the same.
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (name, ok, more = '') => {
  if (!ok) failed++;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${name}${ok || more === '' ? '' : ` (${typeof more === 'string' ? more : JSON.stringify(more)})`}`
  );
};

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (error) => check('no errors on the page', false, String(error)));
  await page.goto(`file://${path.join(__dirname, '..', 'index.html')}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveUi && Project.data);

  await page.evaluate(() => {
    const ready = (name) => Object.values(GEN_LOOKS).find((look) => look[0] === name)[1];
    // the project with these recipes ([id, settings]…) in its Live sources folder
    window.use = (recipes, more = {}) => {
      const P = Project.data;
      P.generators = Generators.normalise(
        recipes.map(([id, look], k) => ({
          ...Generators.defaults(),
          ...GEN_LOOK_BASE,
          ...(typeof look === 'string' ? ready(look) : look),
          id,
          name: id,
          seed: 300 + k,
          vary: 'own',
        }))
      );
      Object.assign(
        P,
        { playback: 'show', exportDuration: 30, loop: { on: true, blend: 1 }, spans: [] },
        more
      );
      Object.assign(P, {
        width: 960,
        height: 540,
        cols: 4,
        rows: 4,
        swaps: { ...Project.swapDefaults(), ...more.swaps },
      });
      P.cells = Array.from({ length: 16 }, () => newCell());
      Schedule.mediaChanged();
      Project.changed('bins');
    };
    // the cells as a render draws them at `time` → { ctx, layout, drawn (how often a recipe was drawn) }
    window.frame = (time, project = Project.data, scale = 1) => {
      const canvas = new OffscreenCanvas(project.width * scale, project.height * scale);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      const layout = Layout.compute(project);
      const paint = Generators.paint;
      let drawn = 0;
      Generators.paint = function (...all) {
        drawn++;
        return paint.apply(this, all);
      };
      const layers = (index) => {
        const cell = project.cells[index];
        const state = Schedule.at(cell, time, project);
        return state
          ? state.layers.map((layer) => Generators.picture(layer, project, cell))
          : Generators.isSource(cell.source) && [];
      };
      try {
        Compositor.cells(ctx, project, layout, layers, true, time);
      } finally {
        Generators.paint = paint;
      }
      return { ctx, layout, drawn };
    };
    window.cellOf = ({ ctx, layout }, index) => {
      const { x, y, w, h } = layout.rects[index];
      return ctx.getImageData(Math.round(x), Math.round(y), Math.round(w), Math.round(h)).data;
    };
    window.apart = (a, b) => {
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
      return sum / a.length;
    };
    // how far the cells are from the first (the worst), and whether there is a picture at all
    window.spread = (time) => {
      const one = frame(time);
      const first = cellOf(one, 0);
      const all = [...Array(16).keys()].map((i) => apart(first, cellOf(one, i)));
      const flat = new Uint8ClampedArray(first.length).fill(0).map((_, i) => first[i % 4]);
      return {
        most: Math.max(...all),
        least: Math.min(...all.slice(1)),
        drawn: one.drawn,
        seen: apart(first, flat),
      };
    };
  });

  /* ── one picture ── */
  const looks = await page.evaluate(async () => {
    const out = {};
    await Statues.ready(['mary']); // (else it's still loading)
    for (const [name, look] of Object.entries({
      map: 'Endless map',
      ascii: { style: 'ascii', pattern: 'tear' },
      lines: { style: 'lines', line: 'auto' },
      screens: { style: 'screens' },
      bio: { style: 'bio' },
      angels: { style: 'angels' },
      statues: { style: 'statues', palette: 'two' },
    })) {
      use([['a', look]]);
      Fill.apply({ folder: Generators.FOLDER, each: 'clip', start: 'staggered' });
      const own = spread(7.3);
      Fill.apply({ folder: Generators.FOLDER, each: 'clip', start: 'synced' });
      const cells = spread(7.3);
      const late = spread(36000.3);
      Fill.apply({ folder: Generators.FOLDER, each: 'folder', start: 'synced' });
      out[name] = { own, cells, late, folder: spread(7.3) };
    }
    return out;
  });
  for (const [name, { own, cells, late, folder }] of Object.entries(looks)) {
    check(`${name}: staggered cells differ`, own.least > 0.2 && own.drawn >= 16, own);
    check(`${name}: synced cells are one picture`, cells.most === 0 && cells.seen > 0.2, cells);
    check(`${name}: drawn once`, cells.drawn === 1 && folder.drawn === 1, [cells.drawn, folder.drawn]);
    check(`${name}: ten hours into a Show`, late.most === 0 && late.seen > 0.2, late);
    check(`${name}: in a folder`, folder.most === 0 && folder.seen > 0.2, folder);
  }

  const loop = await page.evaluate(() => {
    const loops = { playback: 'clip', loop: { on: true, blend: 1 } };
    use([['a', 'Endless map']], loops);
    Fill.apply({ folder: Generators.FOLDER, each: 'clip', start: 'synced' });
    return [0, 0.3, 0.7, 29.9].map((time) => spread(time).most);
  });
  check(
    'one picture through the transition at the loop',
    loop.every((most) => most === 0),
    loop
  );

  const swaps = await page.evaluate(() => {
    const own = {
      on: true,
      when: 'random',
      every: 1,
      transition: 0.6,
      blends: ['glitch', 'crossfade', 'noise'],
    };
    use([['a', 'Endless map'], ['b', { style: 'lines' }], ['c', { style: 'screens' }]], { swaps: own }); // prettier-ignore
    Fill.apply({ folder: Generators.FOLDER, each: 'folder', start: 'synced', order: 'shuffle' });
    const cell = Project.data.cells[3];
    const seen = new Set();
    let mixed = 0;
    let most = 0;
    for (let time = 0.1; time < 12; time += 0.37) {
      const { layers } = Schedule.at(cell, time, Project.data);
      layers.forEach((layer) => seen.add(layer.clip.id));
      mixed += layers.length > 1;
      most = Math.max(most, spread(time).most);
    }
    return { most, mixed, seen: seen.size };
  });
  // (a glitch's lines fall between pixels a hair differently from place to place)
  check('one picture through swaps', swaps.most < 1 && swaps.mixed > 2 && swaps.seen === 3, swaps);

  /* ── sizes, colours ── */
  const shapes = await page.evaluate(() => {
    use([['a', 'Endless map']], { spans: [] });
    Fill.apply({ folder: Generators.FOLDER, each: 'folder', start: 'synced' });
    const P = Project.data;
    P.cells[5].fourThree = 'on';
    P.cells[6].filter = Object.keys(FILTERS).find((name) => FILTERS[name][2]); // (one with a tint)
    const one = frame(5);
    const plain = cellOf(one, 0);
    const { w, h } = one.layout.rects[0];
    const done = new OffscreenCanvas(P.width, P.height).getContext('2d');
    Compositor.finish(done, one.ctx.canvas, 1, P, one.layout, 5, null);
    const finished = { ctx: done, layout: one.layout };
    const coloured = [6, 7].map((i) => apart(cellOf(finished, i), cellOf(finished, 0)));
    const other = apart(cellOf(one, 5), plain);
    // …and a picture twice the size beside it
    const layout = Layout.compute(P);
    const compute = Layout.compute;
    Layout.compute = () => {
      const rects = [...layout.rects];
      rects[0] = { x: 0, y: 0, w: w * 2, h: h * 2 };
      rects[1] = rects[4] = rects[5] = null;
      return { ...layout, rects };
    };
    const span = frame(5);
    Layout.compute = compute;
    const small = new OffscreenCanvas(w, h).getContext('2d');
    small.imageSmoothingQuality = 'high';
    small.drawImage(span.ctx.canvas, 0, 0, w * 2, h * 2, 0, 0, w, h);
    const scaled = apart(cellOf(span, 2), small.getImageData(0, 0, w, h).data);
    return { coloured, other, drawn: one.drawn, spanDrawn: span.drawn, scaled };
  });
  check('a 4:3 cell has a picture of its own', shapes.other > 10, shapes);

  // 4:3 mode: the recipe as a cell three quarters as wide has it, stretched across; on a cell, in a folder, synced or not
  const fourThree = await page.evaluate(() => {
    const P = Project.data;
    const out = {};
    for (const [name, look] of Object.entries({
      lines: { style: 'lines' },
      screens: { style: 'screens' },
      map: 'Endless map',
      statues: { style: 'statues' },
    }))
      for (const each of ['clip', 'folder'])
        for (const start of ['synced', 'staggered']) {
          use([['a', look]]);
          Fill.apply({ folder: Generators.FOLDER, each, start });
          const cell = P.cells[5];
          const wide = cellOf(frame(5), 5);
          cell.fourThree = 'on';
          const one = frame(5);
          const { w, h } = one.layout.rects[5];
          const narrow = new OffscreenCanvas(w * 0.75, h).getContext('2d');
          const at = { t: 5 + (cell.offset || 0), cell: start === 'synced' ? null : cell.seed };
          Generators.paint(narrow, { x: 0, y: 0, w: w * 0.75, h }, P.generators[0], P, 5, at);
          const across = new OffscreenCanvas(w, h).getContext('2d');
          across.drawImage(narrow.canvas, 0, 0, w, h);
          const should = across.getImageData(0, 0, w, h).data;
          const was = apart(cellOf(one, 5), wide);
          // the project's setting does the same as the cell's; Fit: stretch as well
          cell.fourThree = 'auto';
          P.fourThree = true;
          const all = apart(cellOf(frame(5), 5), should);
          cell.fit = 'stretch';
          const fit = apart(cellOf(frame(5), 5), should);
          P.fourThree = false;
          out[`${name}, ${each}, ${start}`] = { off: apart(cellOf(one, 5), should), all, fit, was };
        }
    return out;
  });
  for (const [name, { off, all, fit, was }] of Object.entries(fourThree))
    check(`4:3 mode (${name})`, Math.max(off, all, fit) < 1.5 && was > 3 * off && was > 0.3, { off, all, fit, was }); // prettier-ignore

  // a matrix group's picture is made in the wall's shape with 4:3 mode on, 4/3 as wide with it off
  const group = await page.evaluate(() => {
    const out = [];
    for (const each of ['clip', 'folder']) {
      use([['a', 'Endless map']]);
      Fill.apply({ folder: Generators.FOLDER, each, start: 'staggered' });
      const P = Project.data;
      const wall = P.wall;
      P.wall = { ...wall, ...Wall.plan('row4', 16, { fourThree: true, gapX: 8, gapY: 8 }) };
      for (let i = 0; i < 4; i++) P.cells[i].matrix = 'A';
      const before = frame(5);
      P.fourThree = true;
      const after = frame(5);
      const count = Matrix.groups(P, after.layout).length;
      // an older project's groups: as with 4:3 mode on, whatever it says
      Object.assign(P, { fourThree: false, groupsFit: true });
      const older = frame(5);
      P.groupsFit = false;
      out.push([
        count,
        apart(cellOf(before, 1), cellOf(after, 1)),
        apart(cellOf(older, 1), cellOf(after, 1)),
      ]);
      Object.assign(P, { fourThree: false, wall });
    }
    return out;
  });
  check(
    'a matrix group follows 4:3 mode, but not in an older project',
    group.every(([count, differs, older]) => count === 1 && differs > 0.3 && older === 0),
    group
  );
  check('a cell keeps its own colour filter', shapes.coloured[0] > 0.2 && shapes.coloured[1] === 0, shapes);
  check('a span shares it too', shapes.drawn === 2 && shapes.spanDrawn === 1 && shapes.scaled < 6, shapes);

  /* ── Cells: Same, as before but drawn once ── */
  const same = await page.evaluate(() => {
    use([['a', 'Endless map']]);
    Fill.apply({ folder: Generators.FOLDER, each: 'clip', start: 'staggered' });
    const P = Project.data;
    P.generators[0].vary = 'off';
    for (const cell of P.cells) cell.offset = 0;
    const one = frame(9);
    const { begin } = GenCopies;
    GenCopies.begin = () => {};
    const before = frame(9);
    GenCopies.begin = begin;
    const far = [...Array(16).keys()].map((i) => apart(cellOf(one, i), cellOf(before, i)));
    return { drawn: one.drawn, before: before.drawn, far: Math.max(...far) };
  });
  check(
    'Cells: Same is drawn once, and looks as it did',
    same.drawn === 1 && same.before === 16 && same.far < 0.5,
    same
  );

  /* ── the project ── */
  const kept = await page.evaluate(() => {
    use([['a', 'Endless map']]);
    const old = Project.normalise(JSON.parse(JSON.stringify({ ...Project.data, cells: Project.data.cells.map(({ synced, ...cell }) => cell) }))); // prettier-ignore
    Fill.apply({ folder: Generators.FOLDER, start: 'synced' });
    const again = Project.normalise(JSON.parse(JSON.stringify(Project.data)));
    again.cols = 5;
    Project.resizeCells(again);
    const synced = again.cells.length === 20 && again.cells.every((cell) => cell.synced);
    Fill.apply({ folder: Generators.FOLDER, start: 'staggered' });
    const staggered = Project.data.cells.some((cell) => cell.synced);
    Project.undo();
    return { old: old.cells.some((cell) => cell.synced), synced, staggered, undone: Project.data.cells.every((cell) => cell.synced) }; // prettier-ignore
  });
  check('an older project is not synced', !kept.old, kept);
  check('the project keeps it, as the grid grows too', kept.synced, kept);
  check('Staggered ends it, Undo brings it back', !kept.staggered && kept.undone, kept);

  /* ── the preview and a render ── */
  const both = await page.evaluate(async () => {
    use([['a', 'Endless map']], { playback: 'clip', exportDuration: 1, loop: { on: false, blend: 0 } });
    Fill.apply({ folder: Generators.FOLDER, each: 'clip', start: 'synced' });
    const P = Project.data;
    const output = { start() {}, add() {}, finish: () => '', abort() {} };
    let render = null;
    output.start = (project, canvas) => (output.canvas = canvas);
    output.add = (number) => {
      if (number !== 20) return;
      const copy = new OffscreenCanvas(P.width, P.height).getContext('2d');
      copy.drawImage(output.canvas, 0, 0);
      render = copy;
    };
    await Exporter.render(P, output, () => {}, Exporter.whole(P));
    const mine = frame(20 / P.fps);
    const layout = Layout.compute(P);
    const far = [...Array(16).keys()].map((i) => apart(cellOf({ ctx: render, layout }, 0), cellOf({ ctx: render, layout }, i))); // prettier-ignore
    return { far: Math.max(...far), same: apart(cellOf({ ctx: render, layout }, 0), cellOf(mine, 0)) };
  });
  check('a render shows one picture, the preview’s', both.far === 0 && both.same < 1, both);

  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
