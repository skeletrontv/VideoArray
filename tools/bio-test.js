/* Biology test: every specimen (genbio.js) draws in every microscope and finish, the same each time; a colony doubles,
 * never jumps (dividing, or where its last cell becomes the first of the next), and neither do dishes; bass, mid, high and
 * beats each change the picture through the setting that listens to them, and through nothing when it's off; odd recipes get
 * defaults; the preview draws what the render does. Opens the app in headless Chromium; needs no clips.
 *
 * node tools/bio-test.js (npm test runs it)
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
    if (message.type() === 'error' || /^Live source/.test(message.text())) errors.push(message.text());
  });
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '#continue');
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);
  await page.evaluate(async () => {
    window.recipe = (more) =>
      Generators.normalise([
        {
          ...Generators.defaults(),
          ...GEN_LOOK_BASE,
          style: 'bio',
          palette: 'neon',
          seed: 77,
          id: 'test',
          ...more,
        },
      ])[0];
    window.shot = (gen, time, w = 240, h = 135) => {
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      Generators.drawn = '';
      Generators.paint(ctx, { x: 0, y: 0, w, h }, gen, Project.data, time, { t: time });
      const { data } = ctx.getImageData(0, 0, w, h);
      const levels = new Set();
      let hash = 0;
      for (let i = 0; i < data.length; i += 4) {
        const value = data[i] | (data[i + 1] << 8) | (data[i + 2] << 16);
        hash = (Math.imul(hash, 31) + value) | 0;
        levels.add(value);
      }
      return { hash, levels: levels.size };
    };
    await Generators.settle({ ...Project.data, generators: [recipe({})] });
  });

  const drawn = await page.evaluate(() => {
    const wrong = [];
    for (const bio of Object.keys(GEN_BIO)) {
      const seen = new Set();
      for (const scope of Object.keys(GEN_SCOPES)) {
        const gen = recipe({ bio, scope, readout: 'off' });
        const one = shot(gen, 7.3);
        if (one.levels < 12) wrong.push(`${bio} ${scope} is empty`);
        if (shot(gen, 7.3).hash !== one.hash) wrong.push(`${bio} ${scope} doesn't repeat`);
        seen.add(one.hash);
      }
      for (const finish of ['pixels', 'ascii']) seen.add(shot(recipe({ bio, finish }), 7.3).hash);
      if (seen.size < 6) wrong.push(`${bio}: looks alike in two of them`);
      for (const [w, h] of [
        [100, 300],
        [600, 120],
      ])
        if (shot(recipe({ bio }), 7.3, w, h).levels < 5) wrong.push(`${bio} is empty at ${w} × ${h}`);
    }
    return {
      wrong,
      listed: Object.values(GEN_BIO_GROUPS).flat().sort().join() === Object.keys(GEN_BIO).sort().join(),
    };
  });
  check(
    !drawn.wrong.length,
    `every specimen draws in every microscope, finish and shape ${drawn.wrong.join('; ')}`
  );
  check(drawn.listed, 'the panel lists them all');

  const colony = await page.evaluate(() => {
    const { frames } = GenBio.colony(5, 6, 0.65);
    const at = (g) => frames[Math.round(g * GenBio.FRAMES)].length;
    // the worst overlap at the end: how far inside each other two middles' cells are
    const cells = frames[frames.length - 1];
    let close = Infinity;
    cells.forEach((a, i) =>
      cells.slice(i + 1).forEach((b) => (close = Math.min(close, Math.hypot(a.x - b.x, a.y - b.y))))
    );
    return { start: at(0), end: at(6), close };
  });
  check(
    colony.start === 1 && colony.end >= 48 && colony.end <= 80,
    `one cell becomes ${colony.end} in 6 generations`
  );
  check(colony.close > 0.6, `and they push each other apart (${colony.close.toFixed(2)})`);

  const jumps = await page.evaluate(() => {
    const out = {};
    for (const bio of Object.keys(GenBio.BODIES)) {
      const gen = recipe({ bio, grow: 'off', swell: 'off', stir: 'off', flash: 'off', hits: 'off' });
      const half = [16 / 18, 0.5];
      let worst = 0;
      let before = null;
      for (let time = 0; time < 40; time += 0.02) {
        const all = GenBio.BODIES[bio](gen, Generators.state(gen, Project.data, time), half);
        const bodies = all.filter((b) => b.lit > 0.05 && Math.abs(b.x) < half[0] && Math.abs(b.y) < half[1]);
        // how far each is from the nearest of a moment ago (one half of a cell that just divided counts as near)
        if (before)
          for (const b of bodies) {
            if (bio === 'petri' && b.r < 0.01) continue; // (new colonies start as dots)
            const far = Math.min(...before.map((a) => Math.hypot(a.x - b.x, a.y - b.y) - a.h - a.r));
            worst = Math.max(worst, far);
          }
        before = all;
      }
      out[bio] = worst;
    }
    return out;
  });
  const far = Object.entries(jumps).filter(([bio, by]) => by > 0.02);
  check(!far.length, `nothing jumps, through whole cycles ${far.map((one) => one.join(' ')).join('; ')}`);

  const heard = await page.evaluate(() => {
    const real = [Sound.values, Sound.lastHit];
    const audio = { ...Project.data.audio };
    Object.assign(Project.data.audio, { on: true, input: 'bpm', bpm: 120 }); // (with nothing to listen to they'd stay still)
    const wrong = [];
    let loud = null; // the band that just hit
    Sound.values = () => ({ bass: 0, mid: 0, high: 0, ...(loud ? { [loud]: 1 } : {}) });
    Sound.lastHit = (project, now, source) => ({
      index: source === loud ? 5 : 4,
      time: source === loud ? now - 0.03 : now - 9,
    });
    const off = { grow: 'off', swell: 'off', stir: 'off', flash: 'off', hits: 'off', readout: 'off' };
    for (const bio of Object.keys(GEN_BIO))
      for (const key of Object.keys(GEN_BIO_SOUND)) {
        for (const band of ['bass', 'mid', 'high']) {
          const steps = (listens) => {
            const gen = recipe({ ...off, bio, [key]: listens });
            return [null, band].map((one) => {
              loud = one;
              const { uSwell, uStir, uFlash, uFlashed, steps } = Generators.state(gen, Project.data, 7.3);
              return JSON.stringify([uSwell, uStir, uFlash, uFlashed, steps]);
            });
          };
          const [quiet, hit] = steps(band);
          if (quiet === hit) wrong.push(`${bio}: ${band} does nothing to ${key}`);
          const [a, b] = steps('off');
          if (a !== b) wrong.push(`${bio}: ${key} hears ${band} when off`);
        }
      }
    // …and in the picture
    const blind = [];
    for (const bio of Object.keys(GEN_BIO))
      for (const key of ['swell', 'stir', 'flash']) {
        const gen = recipe({ ...off, bio, [key]: 'high' });
        loud = null;
        const quiet = shot(gen, 7.3).hash;
        loud = 'high';
        if (shot(gen, 7.3).hash === quiet) blind.push(`${bio} ${key}`);
      }
    [Sound.values, Sound.lastHit] = real;
    Object.assign(Project.data.audio, audio);
    return { wrong, blind };
  });
  check(!heard.wrong.length, `each setting hears its band only ${heard.wrong.slice(0, 5).join('; ')}`);
  check(!heard.blind.length, `and it shows ${heard.blind.join(', ')}`);

  const rest = await page.evaluate(() => {
    const [odd, old] = Generators.normalise([
      { id: 'a', style: 'bio', bio: 'x', scope: 'x', grow: 'x', readout: 'x' },
      { id: 'b', name: 'Old', pattern: 'rain' },
    ]);
    const project = JSON.parse(JSON.stringify(Project.data));
    project.generators = [recipe({ bio: 'bacteria', readout: 'full' }), recipe({ bio: 'mould', id: 'two' })];
    project.cells.forEach((cell, i) => (cell.source = { kind: 'gen', id: i % 2 ? 'two' : 'test' }));
    const pixels = (live) => {
      const canvas = new OffscreenCanvas(project.width, project.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const { rects } = Layout.compute(project);
      Cameras.live = live;
      Object.assign(Generators, { shapes: 0, lastShapes: 2 }); // (as if only these two were ever drawn)
      for (const i of [0, 1]) Generators.drawCell(ctx, rects[i], project.cells[i], i, project, 6.3);
      Cameras.live = false;
      return ctx.getImageData(0, 0, project.width, project.height).data;
    };
    const [a, b] = [pixels(true), pixels(false)];
    return {
      odd: odd.bio === 'bacteria' && odd.scope === 'glow' && odd.grow === 'off' && odd.readout === 'scale',
      old: old.style === 'ascii',
      readouts: shot(recipe({ readout: 'off' }), 7.3).hash !== shot(recipe({ readout: 'scale' }), 7.3).hash,
      auto:
        new Set([1, 9, 17, 25, 33].map((t) => Generators.state(recipe({ bio: 'auto' }), project, t).uPattern))
          .size > 1,
      same: a.every((value, i) => value === b[i]) && a.some((value) => value > 100),
    };
  });
  check(rest.odd && rest.old, 'odd recipes get defaults, older ones stay what they were');
  check(rest.readouts, 'the scale bar shows');
  check(rest.auto, 'Auto changes between them');
  check(rest.same, 'the preview and the render draw the same pixels');

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  await browser.close();
  if (failures.length) {
    console.log(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
})();
