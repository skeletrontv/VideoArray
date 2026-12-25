/* Angels test: the angels (genangels.js) draw in every ink, finish and shape of cell, the same each time; on a strike its
 * wheels go out one after another, the outer first, and snap back tight, Reach's limbs lash in; bass, mid, high and beats each reach only the
 * setting that listens to them, and show; with nothing to listen to nothing strikes or jumps; odd recipes get defaults; the
 * preview draws what the render does. Opens the app in headless Chromium; needs no clips.
 *
 * node tools/angels-test.js (npm test runs it)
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
        { ...Generators.defaults(), ...GEN_LOOK_BASE, style: 'angels', seed: 77, id: 'test', ...more },
      ])[0];
    window.shot = (gen, time, w = 240, h = 135, look = {}) => {
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      Generators.drawn = '';
      Generators.paint(ctx, { x: 0, y: 0, w, h }, gen, Project.data, time, { t: time, ...look });
      const { data } = ctx.getImageData(0, 0, w, h);
      let hash = 0;
      let lit = 0;
      for (let i = 0; i < data.length; i += 4) {
        hash = (Math.imul(hash, 31) + (data[i] | (data[i + 1] << 8) | (data[i + 2] << 16))) | 0;
        if (data[i] > 60) lit++;
      }
      return { hash, lit: lit / (w * h) };
    };
    await Generators.settle({ ...Project.data, generators: [recipe({})] });
  });

  const wrong = await page.evaluate(() => {
    const wrong = [];
    const seen = new Set();
    for (const angel of Object.keys(GEN_ANGELS)) {
      const ways = Object.keys(GEN_ANGEL_INKS).map((ink) => ({ ink }));
      for (const way of [...ways, { finish: 'pixels' }, { finish: 'ascii' }]) {
        const gen = recipe({ angel, ...way });
        const name = `${angel} ${Object.values(way)}`;
        const one = shot(gen, 7.3);
        if (one.lit < 0.04) wrong.push(`${name} is empty`);
        if (shot(gen, 7.3).hash !== one.hash) wrong.push(`${name} doesn't repeat`);
        if (seen.has(one.hash)) wrong.push(`${name} looks like another`);
        seen.add(one.hash);
      }
      for (const [w, h] of [
        [100, 300],
        [600, 120],
        [60, 34],
      ])
        if (shot(recipe({ angel }), 7.3, w, h).lit < 0.02) wrong.push(`${angel} is empty at ${w} × ${h}`);
    }
    return wrong;
  });
  check(!wrong.length, `it draws in every ink, finish and shape ${wrong.join('; ')}`);

  // with the test beat: bass on every other beat, so a strike at 4 s
  const strike = await page.evaluate(() => {
    const gen = recipe({ stagger: 0.1 });
    const sizes = [];
    for (let i = 0; i < 90; i++) {
      const time = 4.0001 + i / 100;
      const { angel } = Generators.state(gen, Project.data, time, { t: time, test: true });
      sizes.push(angel.rings.map(([r], k) => r / GenAngels.WHEELS[k].r));
    }
    const wheel = (k) => sizes.map((all) => all[k]);
    const past = (k) => wheel(k).findIndex((r) => r > 1.4); // hundredths of a second till it's far out
    return {
      past: [0, 1, 2].map(past),
      most: [0, 1, 2].map((k) => Math.max(...wheel(k))),
      least: [0, 1, 2].map((k) => Math.min(...wheel(k).slice(past(k)))),
    };
  });
  const [a, b, c] = strike.past;
  check(
    a >= 0 && a < 6 && Math.abs(b - a - 10) <= 1 && Math.abs(c - b - 10) <= 2,
    `the wheels strike one after another: ${strike.past.map((at) => `${at * 10} ms`).join(', ')}`
  );
  check(
    strike.most.every((r) => r > 1.5) && strike.least.every((r) => r < 0.92),
    `out to ${strike.most.map((r) => r.toFixed(2)).join(', ')}, back in to ${strike.least.map((r) => r.toFixed(2)).join(', ')} of their size`
  );

  const reach = await page.evaluate(() => {
    const gen = recipe({ angel: 'reach', stagger: 0.1 });
    const at = (time) => Generators.state(gen, Project.data, time).angel;
    const { on, input, bpm } = Project.data.audio;
    Object.assign(Project.data.audio, { on: true, input: 'bpm', bpm: 60 });
    const from = Sound.lastHit(Project.data, 9.5, 'bass', Generators.beatAt(Project.data, 9.5)).time + 0.0001;
    const rest = at(from);
    const long = Array.from({ length: 90 }, (_, i) => at(from + i / 100).tips.map(([length]) => length));
    const first = rest.tips.map((tip, i) => long.findIndex((all) => all[i] > tip[0] * 1.15)); // hundredths of a second
    const most = rest.tips.map((tip, i) => Math.max(...long.map((all) => all[i])) / tip[0]);
    const least = Math.min(
      ...rest.tips.map((tip, i) => Math.min(...long.slice(30).map((all) => all[i])) / tip[0])
    );
    const opened = Math.max(...Array.from({ length: 30 }, (_, i) => at(from + i / 100).opened));
    Object.assign(Project.data.audio, { on, input, bpm });
    return { first, most, least, rest: rest.opened, opened };
  });
  check(
    Math.min(...reach.most) > 1.2 &&
      reach.least < 0.95 &&
      Math.min(...reach.first) >= 0 &&
      Math.max(...reach.first) - Math.min(...reach.first) >= 4,
    `Reach's limbs lash in one after another (${reach.first.map((i) => i * 10).join(', ')} ms) and recoil (${reach.least.toFixed(2)})`
  );
  check(
    reach.rest < 0.6 && reach.opened > 1,
    `and its eye is torn open (${reach.rest.toFixed(2)} → ${reach.opened.toFixed(2)})`
  );

  const heard = await page.evaluate(() => {
    const real = [Sound.values, Sound.lastHit];
    const audio = { ...Project.data.audio };
    Object.assign(Project.data.audio, { on: true, bpm: 120 });
    const wrong = [];
    const blind = [];
    let loud = null; // the band that just hit
    Sound.values = () => ({ bass: 0, mid: 0, high: 0, ...(loud ? { [loud]: 1 } : {}) });
    Sound.lastHit = (project, now, source) => {
      const hit = source === loud;
      const time = now >= 7 ? (hit ? 7.27 : -9) : -9;
      return { index: hit ? 5 : 4, time };
    };
    const off = Object.fromEntries(Object.keys(GEN_ANGEL_SOUND).map((key) => [key, 'off']));
    for (const angel of Object.keys(GEN_ANGELS))
      for (const key of Object.keys(GEN_ANGEL_SOUND)) {
        for (const band of ['bass', 'mid', 'high', 'beat']) {
          const both = (listens) =>
            [null, band].map((one) => {
              loud = one;
              const {
                angel: made,
                uTense,
                uJump,
                uJumped,
                uStare,
              } = Generators.state(recipe({ angel, ...off, [key]: listens }), Project.data, 7.3);
              return JSON.stringify([made, uTense, uJump, uJumped, uStare]);
            });
          const [quiet, hit] = both(band);
          if (quiet === hit) wrong.push(`${band} does nothing to ${angel}'s ${key}`);
          const [x, y] = both('off');
          if (x !== y) wrong.push(`${angel}'s ${key} hears ${band} when off`);
        }
        const gen = recipe({ angel, ...off, [key]: 'high' });
        const [quiet, hit] = [null, 'high'].map((one) => {
          loud = one;
          return shot(gen, 7.3, 960, 540).hash;
        });
        if (quiet === hit) blind.push(`${angel}'s ${key}`);
      }
    [Sound.values, Sound.lastHit] = real;
    Object.assign(Project.data.audio, audio);
    return { wrong, blind };
  });
  check(!heard.wrong.length, `each setting hears its band only ${heard.wrong.slice(0, 5).join('; ')}`);
  check(!heard.blind.length, `and it shows ${heard.blind.join(', ')}`);

  const alone = await page.evaluate(() => {
    const audio = { ...Project.data.audio };
    Object.assign(Project.data.audio, { on: true, input: 'bpm', bpm: 120 });
    let most = 0;
    for (let time = 4; time < 6; time += 0.02)
      most = Math.max(most, Generators.state(recipe({}), Project.data, time).angel.rings[0][0]);
    Object.assign(Project.data.audio, audio);
    return most / GenAngels.WHEELS[0].r;
  });
  check(alone > 1.5, `it strikes to a BPM alone, too (${alone.toFixed(2)})`);

  const quiet = await page.evaluate(() => {
    let worst = 0;
    // (phases come round: a whole turn or two is no jump)
    const apart = (d) => Math.min(...[0, 2, 4].map((turns) => Math.abs(Math.abs(d) - turns * Math.PI)));
    for (const which of Object.keys(GEN_ANGELS)) {
      let before = null;
      for (let time = 0; time < 30; time += 0.02) {
        const { angel, uStare } = Generators.state(recipe({ angel: which }), Project.data, time);
        const all = Object.values(angel).flatMap((value) => [value].flat(2));
        if (before) worst = Math.max(worst, ...all.map((value, i) => apart(value - before[i])));
        if (uStare < 9) worst = 9;
        before = all;
      }
    }
    return worst;
  });
  check(quiet < 0.035, `with nothing to listen to nothing strikes or jumps (${quiet.toFixed(4)})`);

  const rest = await page.evaluate(() => {
    const [odd, old] = Generators.normalise([
      { id: 'a', style: 'angels', angel: 'x', ink: 'x', strikeOn: 'x', grain: 'x', stagger: 9 },
      { id: 'b', name: 'Old', pattern: 'rain' },
    ]);
    const project = JSON.parse(JSON.stringify(Project.data));
    project.generators = [recipe({}), recipe({ ink: 'engraved', id: 'two' })];
    project.cells.forEach((cell, i) => (cell.source = { kind: 'gen', id: i % 2 ? 'two' : 'test' }));
    const pixels = (live) => {
      const canvas = new OffscreenCanvas(project.width, project.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const { rects } = Layout.compute(project);
      Cameras.live = live;
      Object.assign(Generators, { shapes: 0, lastShapes: 1 });
      for (const i of [0, 1]) Generators.drawCell(ctx, rects[i], project.cells[i], i, project, 6.3);
      Cameras.live = false;
      return ctx.getImageData(0, 0, project.width, project.height).data;
    };
    const [a, b] = [pixels(true), pixels(false)];
    return {
      odd:
        odd.angel === 'throne' &&
        odd.ink === 'dither' &&
        odd.strikeOn === 'off' &&
        odd.grain === 0 &&
        odd.stagger === 0.3,
      old: old.style === 'ascii',
      same: a.every((value, i) => value === b[i]) && a.some((value) => value > 100),
    };
  });
  check(rest.odd && rest.old, 'odd recipes get defaults, older ones stay what they were');
  check(rest.same, 'the preview and the render draw the same pixels');

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  await browser.close();
  if (failures.length) {
    console.log(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log('\nangels fine');
})();
