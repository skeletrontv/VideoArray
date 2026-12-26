/* Transitions test: a side that Transitions.sides says isn't looked at decides nothing; Compositor.drawTransition leaves it
 * undrawn, once the clip coming in has been drawn; pixel sort in a preview that plays never waits for the graphics card and
 * draws what it draws otherwise, a frame late, while a render and a paused preview read this very frame. No clips.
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
    return { bad, spared, sides, late, paused, render, there: !!PixelReader.gl };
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
  check(!errors.length, 'no errors', errors);
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
