/* Bulge test: look.bulge / cell.bulge (bulge.js) bend the cells they should and no others, in the preview as in the
 * render, from its first frame; without it nothing changes; a picture drawn again isn't bent twice (a live countdown over
 * still cells); a span with bezels bends one monitor at a time; a Screens live source isn't bent by its own monitor
 * too; a scene keeps its setting. Prints what it costs a frame. Opens the app in headless Chromium; needs no clips.
 *
 * node tools/bulge-test.js (npm test runs it)
 */
const { chromium } = require('playwright');
const path = require('path');

const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' || /^Bulge/.test(message.text())) errors.push(message.text());
  });
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '#continue');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.lookUi && Project.data);
  await page.evaluate(async () => {
    Preview.setSetting('quality', '100');
    UI.setView('scenes');
    const project = Project.data;
    Object.assign(project, { cols: 2, rows: 2, width: 1280, height: 720 });
    Project.resizeCells();
    project.generators = Generators.normalise([
      {
        ...Generators.defaults(),
        ...GEN_LOOK_BASE,
        ...GEN_LOOKS.mosaic[1],
        id: 'g',
        seed: 5,
        back: '#808080',
      },
    ]);
    for (const cell of project.cells) cell.source = { kind: 'gen', id: 'g' };
    Project.changed('all');
    await Generators.settle(project);
    // one frame as the render draws it → its pixels
    window.frame = (project, time = 1.5) => {
      const layout = Layout.compute(project);
      const [base, out] = [0, 1].map(() =>
        new OffscreenCanvas(project.width, project.height).getContext('2d')
      );
      const cells = Compositor.cells(base, project, layout, () => [], true, time);
      Compositor.finish(out, cells, 1, project, layout, time);
      return out;
    };
    window.pixels = (ctx, x = 0, y = 0, w = ctx.canvas.width, h = ctx.canvas.height) =>
      ctx.getImageData(x, y, w, h).data;
    window.same = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
    window.part = (ctx, cell) => pixels(ctx, (cell % 2) * 640, cell > 1 ? 360 : 0, 640, 360);
    window.copy = (change) => {
      const project = JSON.parse(JSON.stringify(Project.data));
      change(project);
      return project;
    };
  });

  // the render's first frame, with nothing warmed up
  const rendered = await page.evaluate(async () => {
    const project = copy((p) => {
      p.look.bulge = true;
      p.exportDuration = 1;
    });
    let first = null;
    const output = {
      async start(_, canvas) {
        this.ctx = canvas.getContext('2d');
      },
      async add() {
        first ||= pixels(this.ctx);
      },
      async finish() {},
      async abort() {},
    };
    await Exporter.render(project, output, () => {}, { first: 0, last: 1, total: 30 });
    const here = pixels(frame(project, 0));
    return { same: !!first && same(first, here), corner: first && first[0] + first[1] + first[2] };
  });
  check(rendered.same && rendered.corner === 0, "the render's first frame is bent, as a direct draw is");

  const drawn = await page.evaluate(() => {
    const flat = frame(Project.data);
    const all = frame(copy((p) => (p.look.bulge = true)));
    const one = frame(copy((p) => (p.cells[1].bulge = 'on')));
    const but = frame(copy((p) => ((p.look.bulge = true), (p.cells[2].bulge = 'off'))));
    const none = frame(copy((p) => ((p.look.bulge = true), (p.look.bulgeAmount = 0))));
    const changed = (ctx) =>
      [0, 1, 2, 3].map((cell) => (same(part(ctx, cell), part(flat, cell)) ? '-' : 'b')).join('');
    return [all, one, but, none].map(changed).join(' ');
  });
  check(drawn === 'bbbb -b-- bb-b ----', `every cell, one, all but one, none at 0 % (${drawn})`);

  const coarse = await page.evaluate(() => {
    Object.assign(Generators, { shapes: 0, lastShapes: 1 });
    for (let i = 0; i < 9; i++) frame(Project.data, 2 + i / 7);
    Generators.newFrame();
    return Generators.lastShapes;
  });
  check(coarse === 1, `what a render drew doesn't make the preview's next frame coarse (${coarse})`);

  const preview = await page.evaluate(async () => {
    Project.data.look.bulge = true;
    Project.data.cells[3].bulge = 'off';
    Project.changed('look');
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    await wait(400);
    const { canvas, ctx, scale } = Preview;
    // a cell's corner is black when bent
    const corner = (cell) => {
      const rect = Preview.layout.rects[cell];
      const [r, g, b] = pixels(ctx, Math.round(rect.x * scale) + 2, Math.round(rect.y * scale) + 2, 1, 1);
      return r + g + b;
    };
    const corners = [0, 1, 2, 3].map((cell) => corner(cell) > 60);
    const before = pixels(ctx).slice();
    Preview.dirty = true;
    await wait(300);
    return { corners: corners.join(), steady: same(before, pixels(ctx)), size: canvas.width };
  });
  check(
    preview.corners === 'false,false,false,true',
    `the preview bends the same cells (${preview.corners})`
  );
  check(preview.steady, 'drawn again, the preview shows the same picture');

  const count = await page.evaluate(() => {
    // over still cells only the countdown's screens are finished again: the rest must stay, bent once
    const { ctx } = Preview;
    Project.data.countdown.on = true;
    Preview.draw();
    const before = pixels(ctx).slice();
    Preview.draw({ still: true });
    const all = pixels(ctx);
    const top = Math.round(Preview.layout.rects[2].y * Preview.scale) + 4;
    const corner = pixels(ctx, 2, top, 1, 1);
    let off = 0;
    for (let i = 0; i < all.length; i++) if (Math.abs(all[i] - before[i]) > 90) off++;
    Project.data.countdown.on = false;
    return { off: off / all.length, corner: corner[0] + corner[1] + corner[2] };
  });
  check(
    count.off < 0.1 && count.corner === 0,
    `a live countdown over still cells bends once (${count.off.toFixed(3)})`
  );

  const spans = await page.evaluate(() => {
    const at = (project) => Bulge.screens(project, Layout.compute(project)).length;
    const span = (bezel) =>
      copy((p) => {
        Object.assign(p, { spans: [{ col: 0, row: 0, cols: 2, rows: 1 }], spanBezel: bezel, gap: 20 });
        p.look.bulge = true;
        for (const cell of p.cells) cell.bulge = 'auto';
      });
    return [at(span(false)), at(span(true))].join();
  });
  check(spans === '3,4', `a span is one screen, with bezels one for each monitor (${spans})`);

  const once = await page.evaluate(async () => {
    const screen = (crt) =>
      copy((p) => {
        p.look.bulge = true;
        for (const cell of p.cells) cell.bulge = 'auto';
        Object.assign(p.generators[0], GEN_LOOK_BASE, GEN_LOOKS.nodes[1], { crt, back: '#808080' });
      });
    await Generators.settle(screen(0.5));
    // where the glass ends, along the top edge's row 6: the same with the source's own monitor on or off
    const edge = (project) => {
      const row = pixels(frame(project), 0, 14, 320, 1);
      let x = 0;
      while (x < 320 && row[x * 4] + row[x * 4 + 1] + row[x * 4 + 2] < 30) x++;
      return x;
    };
    return [edge(screen(0)), edge(screen(0.9))];
  });
  check(Math.abs(once[0] - once[1]) <= 2 && once[0] > 0, `a Screens source is bent once (${once})`);

  const kept = await page.evaluate(() => {
    const scene = { data: Scenes.snapshot(Project.data) };
    const own = Scenes.ownCell({ ...newCell() }, scene);
    const old = JSON.parse(JSON.stringify(Project.data));
    delete old.look.bulge;
    delete old.look.bulgeAmount;
    for (const cell of old.cells) delete cell.bulge;
    const opened = Project.normalise(old);
    return (
      own.bulge === 'on' && opened.look.bulge === false && opened.cells.every((cell) => cell.bulge === 'auto')
    );
  });
  check(kept, 'a scene keeps it, and older projects open without it');

  const cost = await page.evaluate(() => {
    const project = copy((p) => (p.look.bulge = true));
    const layout = Layout.compute(project);
    const out = frame(project);
    pixels(out);
    const start = performance.now();
    for (let i = 0; i < 20; i++) Bulge.draw(out, project, layout);
    pixels(out, 0, 0, 1, 1);
    return (performance.now() - start) / 20;
  });
  console.log(`     ${cost.toFixed(1)} ms a 1280 × 720 frame here (no graphics card)`);

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  if (failures.length) {
    console.log(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
})();
