/* masks-test.js: the Sequencer's mask bars (masks.js), no clips.
 *
 *   node tools/masks-test.js
 *
 * A reveal goes from all black to all open in its order, by the wall's rows and columns; on hits a step each, and whole at its
 * end however few there are; closing is the same backwards. Flashes keep as many screens open as asked, others each time, and
 * never change more than three times a second. The same moment is the same whatever was asked before, and in a render. A
 * mask covers the layers below it, never those above, nor the countdown; cut in two it plays on. The panel sets it all, and
 * the project keeps it.
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (ok, name, more = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || more === '' ? '' : ` (${JSON.stringify(more)})`}`);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (error) => check(false, 'no errors on the page', String(error)));
  await page.goto(`file://${path.join(__dirname, '..', 'index.html')}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.scenesUi && Project.data);

  await page.evaluate(() => {
    /* a sequence of one scene, 20 s, under a mask with these settings; `plan`: the wall */
    window.make = (mask, { plan = null, bpm = 0, length = 20, more = {}, scene = {} } = {}) => {
      const project = Project.normalise({
        ...Project.defaults(),
        width: 960,
        height: 540,
        cols: 4,
        rows: 4,
        cells: Array.from({ length: 16 }, () => newCell()),
        exportDuration: 20,
        ...more,
      });
      if (plan) project.wall = Wall.normalise(Wall.plan(plan, 16, Wall.PLANS[plan][2]));
      if (bpm) Object.assign(project.audio, { on: true, input: 'bpm', bpm });
      project.composition = Scenes.composition(project);
      const data = Scenes.snapshot(project);
      for (const [key, value] of Object.entries(scene)) Object.assign(data[key], value);
      project.scenes = [{ id: 's', name: 'S', data }];
      project.timeline = {
        ...Project.timelineDefaults(),
        on: true,
        seed: 7,
        transition: 'cut',
        bars: [
          { id: 'a', kind: 'scene', scene: 's', layer: 0, start: 0, length: 20, claim: 'all' },
          { id: 'm', kind: 'mask', layer: 1, start: 0, length, mask: { ...Masks.defaults(), ...mask } },
        ],
      };
      return Project.normalise(project);
    };
    /* how open each cell is at `time` (or how far the gradient is) */
    window.open = (project, time) => {
      const shown = Scenes.at(project, time);
      const layout = Layout.compute(shown);
      const [mask] = Masks.playing(shown, time);
      if (!mask) return layout.rects.map(() => 1);
      const { cells, ramp } = Masks.state(shown, layout, mask);
      return ramp === undefined ? layout.rects.map((_, cell) => cells.get(cell).open) : ramp;
    };
    window.whole = (list) => list.flatMap((v, i) => (v === 1 ? [i] : []));
    /* the finished picture at `time` over cells that are each a bright colour */
    window.picture = (project, time) => {
      const shown = Scenes.at(project, time);
      const layout = Layout.compute(shown);
      const canvas = () => new OffscreenCanvas(shown.width, shown.height).getContext('2d', { willReadFrequently: true }); // prettier-ignore
      const [cells, out] = [canvas(), canvas()];
      layout.rects.forEach((r, i) => {
        cells.fillStyle = `hsl(${i * 22}, 90%, 60%)`;
        cells.fillRect(r.x, r.y, r.w, r.h);
      });
      Compositor.finish(out, cells.canvas, 1, shown, layout, time, null);
      const read = (r) => out.getImageData(Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)).data; // prettier-ignore
      return layout.rects.map(read);
    };
    window.brightest = (data) => {
      let most = 0;
      for (let i = 0; i < data.length; i += 4) most = Math.max(most, data[i], data[i + 1], data[i + 2]);
      return most;
    };
    window.apart = (a, b) => {
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
      return sum / a.length;
    };
  });

  /* ── reveals ── */
  const orders = await page.evaluate(() => {
    const steps = (mask, plan) => {
      const project = Scenes.at(make(mask, { plan }), 1);
      const places = Masks.places(project, Layout.compute(project));
      return Masks.steps(project, { ...places, off: [] }, project.timeline.bars[1].mask, 0);
    };
    return {
      cross: steps({ order: 'rows', way: 'up' }, 'tvs'),
      arms: steps({ order: 'rows', way: 'right' }, 'tvs'),
      rings: steps({ order: 'rows', way: 'out' }, 'tvs'),
      four: steps({ order: 'one', way: 'right' }, 'row4'),
      middle: steps({ order: 'rows', way: 'out' }, 'row4'),
      grid: steps({ order: 'one', way: 'down' }).flat(),
      centre: steps({ order: 'rows', way: 'out' }),
      falling: steps({ order: 'rows', way: 'falling' }).map((s) => s.length),
      random: steps({ order: 'random', by: 3 }),
      again: steps({ order: 'random', by: 3 }),
      rolled: steps({ order: 'random', by: 3, salt: 1 }),
    };
  });
  check(same(orders.cross, [[6], [5], [4], [1, 2, 3], [0]]), 'the cross goes up by its rows, the arms together', orders.cross); // prettier-ignore
  check(same(orders.arms, [[1], [0, 2, 4, 5, 6], [3]]), 'and across by its columns', orders.arms);
  check(same(orders.rings, [[2], [0, 1, 3, 4], [5], [6]]), 'its centre is the crossing', orders.rings);
  check(same(orders.four, [[0], [1], [2], [3]]), 'four in a row, left to right', orders.four);
  check(
    same(orders.middle, [
      [1, 2],
      [0, 3],
    ]),
    'and from the middle',
    orders.middle
  );
  check(same(orders.grid, [...Array(16).keys()]), 'a grid without a wall goes by its cells', orders.grid);
  check(same(orders.centre[0], [5, 6, 9, 10]) && orders.centre.at(-1).length === 4, 'and has its middle', orders.centre); // prettier-ignore
  check(same(orders.falling, [1, 2, 3, 4, 3, 2, 1]), 'diagonals', orders.falling);
  check(
    same(orders.random, orders.again) &&
      !same(orders.random, orders.rolled) &&
      new Set(orders.random.flat()).size === 16,
    'random: every screen once, the same each time, another with the die',
    orders.random
  );

  const reveal = await page.evaluate(() => {
    const out = {};
    const run = (project, to = 20, step = 0.1) =>
      Array.from({ length: Math.round(to / step) }, (_, i) => open(project, i * step));
    const one = make({ order: 'one' });
    const counts = run(one).map((s) => whole(s).length);
    out.start = open(one, 0);
    out.steady = counts.every((n, i) => !i || (n >= counts[i - 1] && n - counts[i - 1] <= 1));
    out.end = [open(one, 19.999).every((v) => v > 0.98), Masks.playing(Scenes.at(one, 20.5), 20.5).length];
    const back = make({ order: 'one', closes: true });
    out.closes = run(one, 20, 0.7).every((s, i) => open(back, i * 0.7).every((v, c) => Math.abs(v + s[c] - 1) < 1e-9)); // prettier-ignore
    // on the beat: 60 BPM, a screen a second, from the first
    const beat = make({ order: 'one', on: 'beat', look: 'cut' }, { bpm: 60, length: 20 });
    out.beat = [0, 0.9, 1, 5.5, 15].map((t) => whole(open(beat, t)).length);
    const third = make({ order: 'one', on: 'beat', each: 3, look: 'cut' }, { bpm: 60 });
    out.third = [0, 2.9, 3, 6.1].map((t) => whole(open(third, t)).length);
    // too few: what's left comes by itself in the last quarter
    const few = make({ order: 'one', on: 'beat', look: 'cut' }, { bpm: 6 });
    out.few = [14.9, 19.99].map((t) => whole(open(few, t)).length);
    const quiet = make({ order: 'one', on: 'bass', look: 'cut' });
    out.quiet = [5.1, 10.1, 19.99].map((t) => whole(open(quiet, t)).length);
    const ramp = make({ order: 'ramp' });
    out.ramp = [0, 5, 10, 19.999].map((t) => open(ramp, t));
    const steps = make({ order: 'ramp', on: 'beat', steps: 4 }, { bpm: 30 });
    out.rampSteps = [0.5, 1.9, 2.5, 6.5].map((t) => open(steps, t));
    return out;
  });
  check(
    reveal.start.every((v) => v === 0),
    'a reveal starts all black',
    reveal.start
  );
  check(reveal.steady, 'one screen at a time, and none goes back');
  check(reveal.end[0] && !reveal.end[1] === false, 'all open as it ends', reveal.end);
  check(reveal.closes, 'closing is the same turned round');
  check(same(reveal.beat, [1, 1, 2, 6, 16]), 'on the beat, a screen a beat', reveal.beat);
  check(same(reveal.third, [1, 1, 2, 3]), 'or every third', reveal.third);
  check(reveal.few[0] === 2 && reveal.few[1] === 16, 'too few beats: whole at the end all the same', reveal.few); // prettier-ignore
  check(same(reveal.quiet, [4, 8, 16]), 'nothing to hear: evenly', reveal.quiet);
  check(same(reveal.ramp.map((v) => Math.round(v * 100)), [0, 25, 50, 100]), 'the gradient goes over the bar', reveal.ramp); // prettier-ignore
  check(same(reveal.rampSteps, [0.25, 0.25, 0.5, 1]), 'or a step a hit', reveal.rampSteps);

  /* ── flashes ── */
  const flash = await page.evaluate(() => {
    const out = {};
    const sets = (project, to, step = 0.02) =>
      Array.from({ length: Math.round(to / step) }, (_, i) => whole(open(project, i * step)).join());
    const changes = (list) => list.filter((s, i) => i && s !== list[i - 1]).length;
    const timed = make({ mode: 'flash', look: 'cut', cells: 3, every: 1 });
    const seen = sets(timed, 19);
    out.three = seen.every((s) => s.split(',').length === 3);
    out.changes = changes(seen);
    out.others = [...new Set(seen)].every((s, i, all) => !i || !s.split(',').some((c) => all[i - 1].split(',').includes(c))); // prettier-ignore
    const cross = make({ mode: 'flash', look: 'cut', cells: 2, every: 1 }, { plan: 'tvs' });
    out.wall = sets(cross, 19).every((s) => s.split(',').every((c) => Number(c) < 7));
    // 300 BPM, halves: ten hits a second
    const fast = (safe) => make({ mode: 'flash', look: 'cut', on: 'high', safe }, { bpm: 300 });
    const rate = (project) => {
      const at = sets(project, 19).flatMap((s, i, all) => (i && s !== all[i - 1] ? [i * 0.02] : []));
      return Math.max(...at.map((t) => at.filter((o) => o >= t && o < t + 0.98).length));
    };
    out.fast = [rate(fast(true)), rate(fast(false))];
    const beat = make({ mode: 'flash', look: 'cut', on: 'beat', each: 2 }, { bpm: 60 });
    out.beat = [1.98, 2.02].map((t) => whole(open(beat, t)).join());
    // fades that are cut short don't jump
    const soft = make({ mode: 'flash', over: 1.5, every: 0.5 });
    const levels = Array.from({ length: 900 }, (_, i) => open(soft, i * 0.02));
    out.jump = Math.max(
      ...levels.flatMap((s, i) => (i ? s.map((v, c) => Math.abs(v - levels[i - 1][c])) : []))
    );
    out.leaves = open(soft, 19.9999).every((v) => v > 0.98);
    const times = [3.1, 17.2, 0.4, 11.7];
    const project = make({ mode: 'flash', on: 'bass' }, { bpm: 97 });
    const once = times.map((t) => open(project, t).join());
    Masks.picked.clear();
    out.same = [...times].reverse().every((t) => open(project, t).join() === once[times.indexOf(t)]);
    return out;
  });
  check(flash.three && flash.changes === 18, 'flashes: three open, others every second', flash);
  check(flash.others, 'none of them twice running');
  check(flash.wall, 'only screens on the wall are picked');
  check(flash.fast[0] <= 3 && flash.fast[1] > 6, 'at most three changes a second, unless told', flash.fast);
  check(flash.beat[0] !== flash.beat[1], 'on every second beat', flash.beat);
  check(flash.jump < 0.03, 'fades cut short go on from where they were', flash.jump);
  check(flash.leaves, 'it leaves all open');
  check(flash.same, 'the same at the same moment, whatever came before');

  /* a live input: its own hits, also after the clip starts over */
  const live = await page.evaluate(() => {
    const kept = { liveOn: Sound.liveOn, live: Sound.live };
    const project = make({ order: 'one', on: 'bass', look: 'cut' }, { more: {} });
    project.audio.on = true;
    const times = { beat: [], bass: [1, 2.5, 4, 4.4].map((clock) => ({ clock })), mid: [], high: [] };
    Sound.live = {
      beats: [],
      times,
      recent: { bass: [] },
      hits: { bass: { count: 4, clock: 4.4 } },
      values: {},
    };
    Sound.liveOn = () => true;
    const out = { opened: [0.5, 1.1, 3, 5].map((t) => whole(open(project, t)).length) };
    out.end = whole(open(project, 19.99)).length;
    Object.assign(Sound, kept);
    return out;
  });
  check(same(live.opened, [0, 1, 2, 4]) && live.end === 16, 'a live input’s hits open screens', live);

  /* ── the picture ── */
  const drawn = await page.evaluate(() => {
    const out = { looks: {}, ramps: {} };
    const bare = make({}, { length: 20 });
    bare.timeline.bars.pop();
    const plain = picture(bare, 5);
    const at = picture(make({ order: 'one', look: 'cut' }), 9);
    const lit = whole(open(make({ order: 'one', look: 'cut' }), 9));
    out.one = at.every((data, i) => (lit.includes(i) ? apart(data, plain[i]) === 0 : brightest(data) === 0));
    // (the cells are plain colours: moved about or closer they look the same, so those of HALF need only be lit)
    for (const look of Object.keys(MASK_LOOKS)) {
      const project = make({ order: 'one', look, over: 1 }); // the first opens for a second
      const { length } = Masks.playing(Scenes.at(project, 0), 0)[0];
      const first = (length - (look === 'cut' ? 0 : 1)) / 17;
      const shots = [first - 0.05, first + 0.45, first + 1.01].map((t) => picture(project, t)[12]);
      out.looks[look] = [brightest(shots[0]), (Masks.HALF.has(look) || apart(shots[1], plain[12]) > 1) && brightest(shots[1]) > 0, apart(shots[2], plain[12])]; // prettier-ignore
    }
    for (const way of Object.keys(MASK_WAYS))
      for (const look of ['blend', 'dither', 'glitch', 'cut']) {
        const project = make({ order: 'ramp', way, look }, { plan: 'tvs' });
        const light = (t) => picture(project, t).slice(0, 7).map((d, i) => 1 - apart(d, plain[i]) / apart(plain[i], new Uint8ClampedArray(d.length).fill(0).map((_, k) => (k % 4 === 3 ? 255 : 0)))); // prettier-ignore
        out.ramps[`${way} ${look}`] = [0, 10, 19.99].map((t) =>
          light(t).map((v) => Math.round(v * 100) / 100)
        );
      }
    // where one screen ends the next goes on: the light at the edges of two side by side
    const edge = picture(make({ order: 'ramp', way: 'right', soft: 1 }), 10);
    const w = edge[0].length / 4 / Math.round(540 / 4);
    const white = (data, plainOne, x) => data[(20 * w + x) * 4] / plainOne[(20 * w + x) * 4];
    out.edge = [white(edge[1], plain[1], w - 1), white(edge[2], plain[2], 0)];
    // colours that turn all of a cell inside out: closed is black all the same
    const inside = make(
      { order: 'one', look: 'cut' },
      { scene: { look: { filter: 'invert', filterOn: 'all' } } }
    );
    out.invert = brightest(picture(inside, 1)[0]);
    return out;
  });
  check(drawn.one, 'closed screens are black, open ones just as without the mask');
  for (const [look, [before, during, after]] of Object.entries(drawn.looks))
    check(before === 0 && (during || look === 'cut') && after < 1, `${look}: from black to the picture`, [before, during, after]); // prettier-ignore
  for (const [name, [start, , end]] of Object.entries(drawn.ramps))
    check(start.every((v) => v < 0.01) && end.every((v) => v > 0.97), `gradient, ${name}: from black to all`, [start, end]); // prettier-ignore
  const up = drawn.ramps['up blend'][1];
  check(up[6] > 0.99 && up[0] < 0.01 && Math.abs(up[1] - up[3]) < 0.02, 'one ramp up the cross', up);
  check(drawn.ramps['out blend'][1][2] === 1 && drawn.ramps['out blend'][1][6] < 0.6, 'and out from its crossing', drawn.ramps['out blend'][1]); // prettier-ignore
  check(Math.abs(drawn.edge[0] - drawn.edge[1]) < 0.03, 'it goes on from screen to screen', drawn.edge);
  check(drawn.invert === 0, 'black under inverted colours too', drawn.invert);

  const layers = await page.evaluate(() => {
    const out = {};
    const with_ = (change) => {
      const project = make({ order: 'one', look: 'cut' });
      change(project);
      return Project.normalise(project);
    };
    const count = (project, t = 2) => picture(project, t).filter((d) => brightest(d) > 0).length;
    out.alone = count(with_(() => {}));
    const over = (layer, more) => (p) => p.timeline.bars.push({ id: 'o', kind: 'scene', scene: 's', layer, start: 0, length: 20, claim: 'all', ...more }); // prettier-ignore
    out.above = count(with_(over(2)));
    out.below = count(with_((p) => ((p.timeline.bars[1].layer = 2), over(1)(p))));
    out.groups = count(
      with_((p) => {
        const data = JSON.parse(JSON.stringify(p.scenes[0].data));
        for (const i of [0, 1, 5]) data.cells[i].matrix = 'A';
        p.scenes.push({ id: 'g', name: 'G', data });
        over(2, { scene: 'g', claim: 'groups' })(p);
      })
    );
    // the countdown is over it, in the last hour and past midnight
    const count1 = with_((p) => Object.assign(p.countdown, { on: true, clock: 'timeline', lead: 5, appear: false, grid: false })); // prettier-ignore
    out.countdown = picture(count1, 1).slice(0, 4).map(brightest);
    out.year = picture(count1, 8).slice(0, 4).map(brightest);
    // the borders are under it
    const edged = with_((p) => ((p.wall = Wall.normalise(Wall.plan('tvs', 16, Wall.PLANS.tvs[2]))), (p.scenes[0].data.look.edge = 1), (p.borders.comes = false))); // prettier-ignore
    out.border = [brightest(picture(edged, 1)[0]), brightest(picture(edged, 19.99)[0])];
    // cut in two: each half goes on with its part
    const cut = with_((p) => {
      const bar = p.timeline.bars[1];
      p.timeline.bars.push({ ...bar, id: 'n', start: 8, length: 12, rollIn: 8, whole: 20 });
      Object.assign(bar, { length: 8, whole: 20 });
    });
    const plain = with_(() => {});
    out.cut = [2, 7.9, 8.1, 19].every((t) => open(cut, t).join() === open(plain, t).join());
    return out;
  });
  check(layers.alone === 1 && layers.above === 16, 'a scene on a higher layer isn’t covered', layers);
  check(layers.below === layers.alone, 'one below the mask is', layers);
  check(layers.groups === layers.alone + 3, 'nor are the cells its groups take', layers.groups);
  check(
    layers.countdown.every((v) => v > 100),
    'the countdown is seen on closed screens',
    layers.countdown
  );
  check(
    layers.year.every((v) => v > 60),
    'and so is midnight',
    layers.year
  );
  check(layers.border[0] === 0 && layers.border[1] > 0, 'borders go with the picture', layers.border);
  check(layers.cut, 'cut in two it plays on');

  /* ── the preview and a render ── */
  for (const mask of [
    { order: 'random', by: 2, look: 'glitch', on: 'beat', over: 0.8 },
    { mode: 'flash', look: 'mix', every: 0.6, over: 0.5 },
    { order: 'ramp', way: 'rising', look: 'dither' },
  ]) {
    const far = await page.evaluate(async (mask) => {
      const project = make(mask, { bpm: 110, plan: 'tvs' });
      Object.assign(project, { fps: 25, exportDuration: 20 });
      project.generators = Generators.normalise([{ ...Generators.defaults(), ...GEN_LOOK_BASE, style: 'lines', line: 'rings', id: 'g', name: 'g', seed: 5 }]); // prettier-ignore
      for (const cell of project.scenes[0].data.cells) cell.source = { kind: 'gen', id: 'g' };
      Project.data = project;
      Schedule.mediaChanged();
      Project.changed('scenes');
      Preview.setSetting('quality', '100');
      await Generators.settle(project);
      const out = [];
      for (const frame of [31, 97, 260]) {
        let render = null;
        const output = {
          start() {},
          add: async () => {
            render = new OffscreenCanvas(960, 540);
            render.getContext('2d').drawImage(Exporter.view.canvas, 0, 0);
          },
          finish: async () => '',
          abort() {},
        };
        await Exporter.render(project, output, () => {}, { first: frame, last: frame + 1, total: 500 });
        // the preview's own way, on a canvas of its size
        const { scale, canvas, ctx } = Preview;
        const shown = Scenes.at(project, frame / 25);
        Preview.draw({ at: { time: frame / 25, lap: 0 } });
        const small = (from) => {
          const c = new OffscreenCanvas(480, 270).getContext('2d');
          c.imageSmoothingQuality = 'high';
          c.drawImage(from, 0, 0, 480, 270);
          return c.getImageData(0, 0, 480, 270).data;
        };
        const data = small(render);
        out.push([
          apart(small(canvas), data),
          brightest(data),
          Masks.playing(shown, frame / 25).length,
          scale,
        ]);
      }
      return out;
    }, mask);
    check(far.every(([far, light, masks]) => far < 4 && light > 60 && masks === 1), `preview and render agree: ${mask.look} ${mask.order || mask.mode}`, far); // prettier-ignore
  }

  /* ── the panel ── */
  await page.evaluate(() => {
    UI.setView('scenes');
    const P = Project.data;
    P.timeline.bars = P.timeline.bars.filter((bar) => bar.kind === 'scene');
    Project.changed('scenes');
    UI.setView('sequencer');
  });
  await page.waitForTimeout(400);
  await page.click('#sequence button:has-text("+ Mask")');
  const bar = () => page.evaluate(() => UI.selectedBar());
  check((await bar()).kind === 'mask' && (await bar()).layer > 0, '+ Mask puts one on a higher layer');
  const row = (label) => page.locator('#bar .row', { has: page.locator(`.row-label:text-is("${label}")`) });
  await row('Order').locator('select').selectOption('ramp');
  await row('Direction').locator('select').selectOption('out');
  await row('Steps on').locator('select').selectOption('bass');
  await row('Look').locator('select').selectOption('dither');
  check((await row('Softness').count()) === 1 && (await row('Takes').count()) === 1, 'the gradient has its own rows'); // prettier-ignore
  await row('Goes').locator('button:has-text("Closes")').click();
  let mask = (await bar()).mask;
  check(mask.order === 'ramp' && mask.way === 'out' && mask.on === 'bass' && mask.look === 'dither' && mask.closes === true, 'the panel sets a reveal', mask); // prettier-ignore
  await row('Mask').locator('button:has-text("Flashes")').click();
  await row('Open').locator('input').fill('2');
  await row('Open').locator('button').click(); // (the die)
  await row('Changes on').locator('select').selectOption('even');
  await row('Every').locator('input').fill('0.5');
  await row('Every').locator('input').blur();
  mask = (await bar()).mask;
  check(mask.mode === 'flash' && mask.cells === 2 && mask.every === 0.5, 'and flashes', mask);
  const text = await page.locator('.seq-bar.mask').first().textContent();
  check(/flashes · 2 at a time · every 0.5 s/.test(text), 'the bar says what it does', text);
  await page.evaluate(() => (Clock.seek(5), (UI.selectedBar().start = 0), Project.changed('scenes')));
  await page.evaluate(() => UI.bladeBar());
  const halves = await page.evaluate(() => Project.data.timeline.bars.filter((b) => b.kind === 'mask'));
  check(halves.length === 2 && halves[1].rollIn === 5 && halves[0].whole === halves[1].whole, 'B cuts it in two', halves); // prettier-ignore
  await row('Length').locator('input').fill('4');
  await row('Length').locator('input').blur();
  check(!('whole' in (await bar())), 'a new length makes it a whole one', await bar());
  const kept = await page.evaluate(() => {
    const again = Project.normalise(JSON.parse(JSON.stringify(Project.data)));
    const odd = Project.normalise({ ...Project.defaults(), timeline: { bars: [{ kind: 'mask', length: 5, start: 0, layer: 0, mask: { way: 'x', on: 3, cells: 'a' } }] } }).timeline.bars[0]; // prettier-ignore
    return [JSON.stringify(again.timeline) === JSON.stringify(Project.data.timeline), odd.layer, odd.mask.way, odd.mask.cells]; // prettier-ignore
  });
  check(same(kept, [true, 1, 'up', 3]), 'the project keeps it, and mends what it doesn’t know', kept);

  await browser.close();
  console.log(failed ? `${failed} failed` : 'all good');
  process.exit(failed ? 1 : 0);
})();
