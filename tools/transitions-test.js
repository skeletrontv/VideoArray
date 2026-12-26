/* Transitions test: a side that Transitions.sides says isn't looked at decides nothing; Compositor.drawTransition leaves it
 * undrawn, once the clip coming in has been drawn; pixel sort in a preview that plays never waits for the graphics card and
 * draws what it draws otherwise, a frame late, while a render and a paused preview read this very frame. What a transition costs is what its group says: a
 * Very light one never needs both pictures and paints little; those that draw straight into the cell draw what they'd draw
 * from copies; each begins with the old picture and ends with the new. No clips.
 *
 * node tools/transitions-test.js (npm test runs it)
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

  const got = await page.evaluate(async () => {
    const rect = { x: 0, y: 0, w: 320, h: 180 };
    const picture = (paint) => {
      const canvas = new OffscreenCanvas(rect.w, rect.h);
      paint(canvas.getContext('2d'));
      return canvas;
    };
    const stripes = (hue) =>
      picture((c) => {
        const random = seededRandom(hue + 1);
        c.fillRect(0, 0, 320, 180); // (solid, as the cells' own are)
        for (let i = 0; i < 400; i++) {
          c.fillStyle = `hsl(${hue + random() * 60} 80% ${random() * 90}%)`;
          c.fillRect(random() * 320, random() * 180, 40, 12);
        }
      });
    const [from, to, wrong] = [stripes(0), stripes(180), picture((c) => ((c.fillStyle = '#f0f'), c.fillRect(0, 0, 320, 180)))]; // prettier-ignore
    const out = new OffscreenCanvas(rect.w, rect.h).getContext('2d', { willReadFrequently: true });
    const draw = (name, a, b, amount, project = null) => {
      out.clearRect(0, 0, 320, 180);
      Transitions.draw(out, name, a, b, 1, rect, amount, seededRandom(5), 'one', project);
      return [...new Uint32Array(out.getImageData(0, 0, 320, 180).data.buffer)].join();
    };
    const cut = structuredClone(Project.data);
    cut.swaps.pixelsort = { ...cut.swaps.pixelsort, change: 'cut' };
    const [bad, spared] = [[], {}];
    for (const name of Object.keys(TRANSITIONS))
      for (const project of name === 'pixelsort' ? [null, cut] : [null])
        for (let n = 0; n <= 40; n++) {
          const [old, fresh] = Transitions.sides(name, n / 40, project);
          if (old && fresh) continue;
          spared[name] = (spared[name] || 0) + 1;
          if (draw(name, from, to, n / 40, project) !== draw(name, old ? from : wrong, fresh ? to : wrong, n / 40, project)) bad.push([name, n / 40]); // prettier-ignore
        }

    // what a cell's transition draws
    const painted = [];
    const layer = (id, canvas) => ({
      ...{ id, width: 320, height: 180, alpha: 1, blend: 'crossfade' },
      paint: (c, ...at) => (painted.push(id), c.drawImage(canvas, ...at)),
    });
    const cell = Project.data.cells[0];
    const went = (alpha) => {
      painted.length = 0;
      const incoming = { ...layer('new', to), alpha, blend: 'pixelsort' };
      Compositor.drawTransition(
        out,
        [layer('old', from), incoming],
        1,
        rect,
        cell,
        0,
        Project.data,
        0,
        'none'
      );
      return painted.join();
    };
    Compositor.isReady.clear();
    const sides = [0.1, 0.2, 0.5, 0.8].map(went);

    // pixel sort: a frame late while it plays
    const still = draw('pixelsort', from, to, 0.3);
    const buffer = Transitions.buffers.sort.ctx;
    let reads = 0;
    buffer.getImageData = function (...args) {
      reads++;
      return OffscreenCanvasRenderingContext2D.prototype.getImageData.apply(this, args);
    };
    const { live } = Cameras;
    const { playing } = Clock;
    const rounds = async (is, plays) => {
      reads = 0;
      const seen = [];
      for (let n = 0; n < 12; n++) {
        [Cameras.live, Clock.playing] = [is, plays];
        const one = draw('pixelsort', from, to, 0.3);
        [Cameras.live, Clock.playing] = [live, playing];
        seen.push(one === still);
        await new Promise((done) => setTimeout(done, 30));
      }
      return { reads, last: seen.at(-1), seen };
    };
    const late = await rounds(true, true);
    const paused = await rounds(true, false);
    const render = await rounds(false, true);
    delete buffer.getImageData;

    // what each asks for: pictures needed, and what it paints, in cells' areas (a clipped picture counts whole)
    const pens = OffscreenCanvasRenderingContext2D.prototype;
    const { drawImage, fillRect, getImageData } = pens;
    let area = 0;
    let calls = 0;
    let readBack = 0;
    const cost = {};
    const straight = (name, canvas) =>
      Transitions.STRAIGHT.has(name)
        ? (x, y) => out.drawImage(canvas, 0, 0, 320, 180, x, y, 320, 180)
        : canvas;
    pens.drawImage = function (...args) {
      calls++;
      area += Math.min(1, Math.abs(args.at(-1) * args.at(-2)) / (320 * 180));
      return drawImage.apply(this, args);
    };
    pens.fillRect = function (...args) {
      calls++;
      area += Math.min(1, Math.abs(args[2] * args[3]) / (320 * 180));
      return fillRect.apply(this, args);
    };
    pens.getImageData = function (...args) {
      readBack++;
      return getImageData.apply(this, args);
    };
    for (const name of Object.keys(TRANSITIONS)) {
      const one = (cost[name] = {
        group: TRANSITIONS[name][1],
        sides: 0,
        area: 0,
        calls: 0,
        reads: 0,
        ms: 0,
      });
      for (const id of ['one', 'two', 'three'])
        for (let n = 1; n < 40; n++) {
          one.sides = Math.max(one.sides, Transitions.sides(name, n / 40).filter(Boolean).length);
          [area, calls, readBack] = [0, 0, 0];
          const began = performance.now();
          Transitions.draw(out, name, straight(name, from), straight(name, to), 1, rect, n / 40, seededRandom(n), id); // prettier-ignore
          one.ms += (performance.now() - began) / 117;
          one.area = Math.max(one.area, area);
          one.calls = Math.max(one.calls, calls);
          one.reads = Math.max(one.reads, readBack);
        }
    }
    Object.assign(pens, { drawImage, fillRect, getImageData });

    // straight into the cell or from copies; the first and the last moment
    const pixels = () => out.getImageData(0, 0, 320, 180).data;
    const apart = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
    const straights = {};
    const ends = {};
    const compose = (name, alpha) => {
      out.clearRect(0, 0, 320, 180);
      const incoming = { ...layer('new', to), alpha, blend: name };
      Compositor.drawTransition(
        out,
        [layer('old', from), incoming],
        1,
        rect,
        cell,
        0,
        Project.data,
        7,
        'none'
      );
      return pixels();
    };
    const [oldOne, newOne] = [from, to].map((one) => (out.drawImage(one, 0, 0), pixels()));
    const own = new Set(Transitions.STRAIGHT);
    for (const name of Object.keys(TRANSITIONS)) {
      if (own.has(name))
        for (const alpha of [0.15, 0.4, 0.6, 0.85]) {
          const one = compose(name, alpha);
          Transitions.STRAIGHT.clear();
          const other = compose(name, alpha);
          own.forEach((each) => Transitions.STRAIGHT.add(each));
          straights[name] = Math.max(straights[name] || 0, apart(one, other));
        }
      ends[name] = [apart(compose(name, 0.002), oldOne), apart(compose(name, 0.998), newOne)];
    }
    const mixed = apart(oldOne, newOne);

    // the picker: a group for each cost
    const groups = [...UI.swapsUi.addBlend.querySelectorAll('optgroup')].map((group) => group.label);
    const { blends } = Project.data.swaps;
    UI.swapsUi.addBlend.value = 'group:Very light';
    UI.swapsUi.addBlend.dispatchEvent(new Event('change'));
    const added = [...Project.data.swaps.blends];
    const heads = [...document.querySelectorAll('.cost-head')].filter((n) => !n.parentNode.hidden).map((n) => n.textContent); // prettier-ignore
    Project.data.swaps.blends = blends;
    Project.changed('swaps');
    return {
      bad,
      spared,
      sides,
      late,
      paused,
      render,
      there: !!PixelReader.gl,
      cost,
      straights,
      ends,
      mixed,
      groups,
      added,
      heads,
    };
  });

  check(!got.bad.length, 'a side a transition says it does not look at decides nothing', got.bad);
  check(['pixelsort', 'pixelate', 'static', 'power', 'storm', 'channel', 'waves'].every((name) => got.spared[name]), 'seven of them spare one', got.spared); // prettier-ignore
  check(got.sides.join(' ') === 'old,new old old,new new', 'the clip coming in is drawn once early, then only the sides that show', got.sides); // prettier-ignore
  check(got.there, 'pictures can be read without waiting here');
  check(
    got.late.reads === 0 && got.late.last,
    'playing, pixel sort waits for nothing and draws the same',
    got.late
  );
  check(
    got.paused.reads === 12 && got.paused.seen.every(Boolean),
    'paused, it reads this very frame',
    got.paused
  );
  check(got.render.reads === 12 && got.render.seen.every(Boolean), 'a render too', got.render);
  if (process.argv.includes('--costs')) console.table(got.cost); // (the times are this machine's, without waiting for a graphics card)
  const costs = Object.entries(got.cost);
  const wrong = (group, bad) => costs.filter(([, one]) => one.group === group && bad(one));
  const lights = costs.filter(([, one]) => one.group === 'Very light');
  check(lights.length >= 14 && !wrong('Very light', (one) => one.sides > 1 || one.reads || one.area > 5.5 || one.calls > 160).length, 'the very light ones look at one picture at a time, read nothing back and paint little', wrong('Very light', (one) => one.sides > 1 || one.reads || one.area > 5.5 || one.calls > 160)); // prettier-ignore
  check(!wrong('Light', (one) => one.reads || one.area > 8 || one.calls > 60).length, 'the light ones read nothing back', wrong('Light', (one) => one.reads || one.area > 8 || one.calls > 60)); // prettier-ignore
  check(
    costs.every(([, one]) => ['Very light', 'Light', 'Medium', 'Heavy'].includes(one.group)),
    'each has a cost'
  );
  check(Object.keys(got.straights).length === 7 && Object.values(got.straights).every((d) => d < 0.01), 'drawn straight into the cell or from copies, the same', got.straights); // prettier-ignore
  const jumps = Object.entries(got.ends).filter(([name, [a, b]]) => name !== 'pixelsort' && Math.max(a, b) > got.mixed * 0.2); // prettier-ignore
  check(!jumps.length, 'each begins with the old picture and ends with the new', [got.mixed, jumps]);
  check(got.groups.join() === 'Blends,Very light,Light,Medium,Heavy' && lights.every(([name]) => got.added.includes(name)) && got.heads.includes('Very light') && !got.heads.includes('Heavy'), 'they are listed by cost, and a whole group goes in at once', [got.groups, got.heads]); // prettier-ignore
  check(!errors.length, 'no errors', errors);
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
