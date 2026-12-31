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
    window.shot = (gen, time, w = 240, h = 135, look = {}, afresh = true) => {
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (afresh) Generators.drawn = '';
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
    const kinds = Object.keys(GEN_ANGELS).map((angel) => ({ angel }));
    for (const weave of ['plait', 'plumage', 'body', 'threads']) kinds.push({ angel: 'iris', weave });
    for (const kind of kinds) {
      const angel = Object.values(kind).join(' ');
      const ways = Object.keys(GEN_ANGEL_INKS).map((ink) => ({ ink }));
      for (const way of [...ways, { finish: 'pixels' }, { finish: 'ascii' }]) {
        const gen = recipe({ ...kind, ...way });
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
        if (shot(recipe(kind), 7.3, w, h).lit < 0.02) wrong.push(`${angel} is empty at ${w} × ${h}`);
    }
    return wrong;
  });
  check(!wrong.length, `it draws in every ink, finish and shape ${wrong.join('; ')}`);

  // the Feather iris over a wall
  const woven = await page.evaluate(() => {
    const wrong = [];
    const whole = { x: 0, y: 0, w: 1, h: 1 };
    const over = (wall, draw) => GenWeave.over(wall.screens, whole, wall.aspect, draw);
    const cross = Wall.plan('cross', 9);
    for (const wall of [cross, Wall.plan('grid', 12, { cols: 4, rows: 3 }), Wall.plan('row', 9)])
      for (const weave of ['plait', 'plumage', 'body', 'threads'])
        for (let seed = 1; seed <= 12; seed++)
          over(wall, () => {
            const name = `${weave} ${seed} on ${wall.screens.length}`;
            const plan = GenWeave.grow(recipe({ angel: 'iris', weave }), wall.aspect, seed);
            const { screens, eyes, ropes } = plan;
            const on = eyes.map((E) =>
              screens.findIndex((s) => E.x > s.x && E.x < s.x + s.w && E.y > s.y && E.y < s.y + s.h)
            );
            if (on.includes(-1)) wrong.push(`${name}: an eye behind a bezel`);
            if (plan.count >= GenWeave.MOST && wall === cross) wrong.push(`${name}: too many pieces`);
            if (weave !== 'body') {
              const sizes = eyes.map((E) => E.s);
              if (Math.max(...sizes) < 1.3 * Math.min(...sizes)) wrong.push(`${name}: eyes all alike`);
              const joined = new Set([0]);
              for (const { a, b } of ropes) if (joined.has(a) && typeof b === 'number') joined.add(b);
              if (joined.size < eyes.length) wrong.push(`${name}: an eye nothing leads to`);
            }
            // no rope over an eye it only passes
            const at = new Float32Array(plan.rows * GenWeave.POINTS * 4);
            GenWeave.ways(plan, { t: seed, tense: 0, twist: ropes.map(() => seed * 0.7) }, at);
            if (weave !== 'body')
              for (const { a, b, first, strands } of ropes)
                for (let i = first * GenWeave.POINTS; i < (first + strands) * GenWeave.POINTS; i++)
                  if (
                    eyes.some(
                      (E, e) =>
                        e !== a &&
                        e !== b &&
                        Math.hypot(at[i * 4] - E.x, (at[i * 4 + 1] - E.y) * 1.4) < E.s * 0.6
                    )
                  ) {
                    wrong.push(`${name}: a rope over an eye`);
                    i = Infinity;
                  }
            // from the back to the front, every piece once
            GenWeave.order(
              plan,
              ropes.map(() => 0.3)
            );
            const pieces = new Set();
            for (let i = 0; i < plan.count; i++) {
              pieces.add(plan.sorted[i * 2]);
              if (i && plan.sorted[i * 2 + 1] < plan.sorted[i * 2 - 1] - 2e-5)
                wrong.push(`${name}: out of order`);
            }
            if (pieces.size !== plan.count) wrong.push(`${name}: pieces lost`);
          });
    // a matrix group's cells show their own monitor's part of one picture; another seed grows another
    const project = JSON.parse(JSON.stringify(Project.data));
    project.wall = cross;
    project.generators = [recipe({ angel: 'iris', weave: 'threads', ink: 'smooth' })];
    project.cells.forEach((cell) => Object.assign(cell, { source: null, matrix: '' }));
    for (const { cell } of cross.screens) project.cells[cell].matrix = 'A';
    const lead = Math.min(...cross.screens.map((s) => s.cell));
    project.cells[lead].source = { kind: 'gen', id: 'test' };
    let told = null;
    const real = Generators.drawCell;
    Generators.drawCell = function (...args) {
      told = GenWeave.wall && GenWeave.wall.screens.length;
      return real.apply(this, args);
    };
    const canvas = new OffscreenCanvas(960, 540);
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.scale(960 / project.width, 540 / project.height);
    Compositor.cells(ctx, project, Layout.compute(project), () => [], true, 2);
    Generators.drawCell = real;
    if (told !== 7) wrong.push(`the group's picture isn't told its screens (${told})`);
    if (GenWeave.wall) wrong.push('the wall is still set afterwards');
    const looks = [1, 2].map((seed) => shot(recipe({ angel: 'iris', weave: 'plait', seed }), 3).hash);
    if (looks[0] === looks[1]) wrong.push('another seed looks the same');
    // each setting shows at once (nothing of it is missing from what says that a picture is still the same)
    const base = { angel: 'iris', weave: 'plait', ink: 'engraved' };
    for (const [key, value] of Object.entries({
      weave: 'body',
      seed: 3,
      zoom: 0.9,
      amount: 0.1,
      density: 0.9,
      width: 0.7,
      grain: 0.9,
    })) {
      const [a, b] = [{}, { [key]: value }].map(
        (more) => shot(recipe({ ...base, ...more }), 3, 240, 135, {}, false).hash
      );
      if (a === b) wrong.push(`${key} doesn't show`);
    }
    return wrong;
  });
  check(!woven.length, `woven, it fits any wall ${woven.slice(0, 6).join('; ')}`);

  // over a group's screens nothing is worked out for the gaps, and the screens show the same to the pixel
  const gaps = await page.evaluate(async () => {
    const wrong = [];
    const project = JSON.parse(JSON.stringify(Project.data));
    project.wall = Wall.plan('tvs', 9, Wall.PLANS.tvs[2]);
    project.cells.forEach((cell) => Object.assign(cell, { source: null, matrix: '' }));
    for (const { cell } of project.wall.screens) project.cells[cell].matrix = 'A';
    const lead = Math.min(...project.wall.screens.map((s) => s.cell));
    project.cells[lead].source = { kind: 'gen', id: 'test' };
    const canvas = new OffscreenCanvas(960, 540);
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    ctx.scale(960 / project.width, 540 / project.height);
    const draw = (gen) => {
      project.generators = [gen];
      Generators.newFrame();
      Generators.drawn = '';
      Compositor.cells(ctx, project, Layout.compute(project), () => [], true, 2.3);
      return [ctx.getImageData(0, 0, 960, 540).data, Generators.work.pixels];
    };
    const real = Generators.parts;
    const ways = {
      threads: recipe({ angel: 'iris', weave: 'threads', ink: 'smooth' }),
      body: recipe({ angel: 'iris', weave: 'body', ink: 'dither' }),
      engraved: recipe({ angel: 'iris', weave: 'plumage', ink: 'engraved' }),
      throne: recipe({ angel: 'throne' }),
      statue: recipe(
        {},
        'marble' in GEN_LOOKS
          ? 'marble'
          : Object.keys(GEN_LOOKS).find((k) => GEN_LOOKS[k][1].style === 'statues')
      ),
      map: recipe(
        { land: 'mountains' },
        Object.keys(GEN_LOOKS).find((k) => GEN_LOOKS[k][1].style === 'maps')
      ),
      circuit: recipe(
        {},
        Object.keys(GEN_LOOKS).find((k) => GEN_LOOKS[k][1].style === 'vectors')
      ),
    };
    project.generators = Object.values(ways);
    await Generators.settle(project);
    for (const [name, gen] of Object.entries(ways)) {
      draw(gen);
      const [some, few] = draw(gen);
      Generators.parts = () => null;
      const [all, many] = draw(gen);
      Generators.parts = real;
      if (some.some((v, i) => v !== all[i])) wrong.push(`${name}: another picture`);
      if (!all.some((v, i) => i % 4 < 3 && v > 60)) wrong.push(`${name}: nothing to see`);
      if (!(few < 0.4 * many)) wrong.push(`${name}: ${few} of ${many} pixels`);
      // (one of another size next, then the group's again: the stencil goes along)
      if (shot(gen, 2).hash !== shot(gen, 2).hash) wrong.push(`${name}: not the same alone afterwards`);
      if (draw(gen)[0].some((v, i) => v !== all[i])) wrong.push(`${name}: another picture after one alone`);
    }
    if (Generators.seen) wrong.push('what shows is still set afterwards');
    return wrong;
  });
  check(!gaps.length, `nothing is drawn for a wall's gaps, the screens are the same ${gaps.join('; ')}`);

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

  // the Throne's other strikes: nothing jumps on the way, the outer wheel first, all as before in the end; no two alike
  const strikes = await page.evaluate(() => {
    const wrong = [];
    const seen = new Set();
    const u = { uOwn: 3, silent: false };
    const flat = (strike, ages, kinds = ages.map(() => strike), more = {}) =>
      GenAngels.THRONE({ ...recipe({ stagger: 0.1 }), strike }, u, {
        ...{ ages, kinds, notch: null, strong: 1, tense: 0, t: 5, own: 3, ...more },
      });
    const list = ({ turns, rings, more, puff, opened }) => [turns, rings, more, puff, opened].flat(3);
    // (a turn round its axis more or less is the same)
    const near = (d) => Math.min(Math.abs(d), Math.abs(Math.abs(d) - 2 * Math.PI));
    const apart = (a, b) => Math.max(...a.map((value, i) => near(value - b[i])));
    const rest = list(flat('burst', []));
    for (const strike of Object.keys(GenAngels.STRIKES)) {
      if (!GEN_STRIKES[strike]) wrong.push(`${strike} has no name`);
      const at = (s) => list(flat(strike, [s]));
      if (apart(at(0), rest) > 1e-6) wrong.push(`${strike} jumps as it is hit`);
      if (apart(at(9), rest) > 0.01) wrong.push(`${strike} doesn't come back to rest`);
      let worst = 0;
      for (let s = 0; s < 3; s += 0.001) worst = Math.max(worst, apart(at(s + 0.001), at(s)));
      if (worst > 0.12) wrong.push(`${strike} jumps by ${worst.toFixed(2)}`);
      const wheel = (all, k) => [all.turns[k], all.rings[k]].flat();
      const still = flat(strike, []);
      const first = [0, 1, 2].map((k) => {
        for (let i = 1; i < 60; i++)
          if (apart(wheel(flat(strike, [i / 100]), k), wheel(still, k)) > 0.02) return i;
      });
      if (!(first[0] < 4 && first[1] >= first[0] + 9 && first[2] >= first[1] + 9))
        wrong.push(`${strike}'s wheels go at ${first}`);
      // a new hit in the middle of another strike takes over from where that has it
      for (const before of Object.keys(GenAngels.STRIKES)) {
        const old = list(flat('mix', [0.4], [before]));
        const now = list(flat('mix', [0.0001, 0.4001], [strike, before]));
        const eyes = (i) => i >= 27 + 12; // (they open at once)
        if (
          apart(
            old.filter((_, i) => !eyes(i)),
            now.filter((_, i) => !eyes(i))
          ) > 0.1
        )
          wrong.push(`${strike} after ${before} jumps`);
      }
      seen.add(JSON.stringify([0.05, 0.2, 0.35].map(at)));
      const { lit } = shot(recipe({ strike }), 4.2);
      if (lit < 0.03) wrong.push(`${strike} is empty`);
    }
    if (seen.size !== Object.keys(GEN_STRIKES).length - 1) wrong.push('two are alike');
    const mix = recipe({ strike: 'mix' });
    const all = Array.from({ length: 800 }, (_, i) => GenAngels.strikeOf(mix, i));
    if (all.some((one, i) => !one || one === all[i - 1])) wrong.push('the mix repeats one');
    if (new Set(all.slice(0, 8)).size !== 8) wrong.push('the mix leaves some out');
    if (recipe({ strike: 'x' }).strike !== 'burst') wrong.push('an odd strike is no Burst');
    return wrong;
  });
  check(
    !strikes.length,
    `every strike runs from rest to rest without a jump ${strikes.slice(0, 6).join('; ')}`
  );

  // how the wheels stand between strikes: other angles after each, reached without a jump, and never all alike or on edge
  const rests = await page.evaluate(() => {
    const wrong = [];
    const every = Object.keys(GenAngels.STRIKES);
    const near = (d) => Math.min(Math.abs(d), Math.abs(Math.abs(d) - 2 * Math.PI));
    const hits = Array.from({ length: 40 }, (_, i) => 1 + i * 0.5 + 0.2 * Math.sin(i * 5));
    const at = (t, rest) => {
      const settled = hits
        .map((time, index) => ({ index, since: t - time }))
        .filter(({ since }) => since >= 0)
        .reverse()
        .slice(0, 6);
      const latest = settled.slice(0, 3);
      return GenAngels.THRONE(
        { ...recipe({ stagger: 0.1 }), rest },
        { uOwn: 3 },
        {
          ages: latest.map(({ since }) => since),
          kinds: latest.map(({ index }) => every[index % every.length]),
          settled,
          notch: null,
          strong: 1,
          tense: 0,
          t,
          own: 3,
        }
      ).turns.flat();
    };
    for (const rest of ['fixed', 'own', 'strike']) {
      let worst = 0;
      let when = '';
      let before = at(0, rest);
      for (let t = 0.0005; t < 18; t += 0.0005) {
        const now = at(t, rest);
        now.forEach((value, i) => {
          if (near(value - before[i]) > worst) [worst, when] = [near(value - before[i]), `${t.toFixed(3)} s`];
        });
        before = now;
      }
      if (worst > 0.1) wrong.push(`${rest} jumps by ${worst.toFixed(2)} at ${when}`);
    }
    // (a wheel's axis: how far from the viewer's, and from the others')
    const axis = ([x, y]) => [Math.cos(x) * Math.sin(y), -Math.sin(x), Math.cos(x) * Math.cos(y)];
    const seen = new Set();
    for (let n = -1; n < 300; n++) {
      const all = GenAngels.pose(3, n).map(axis);
      const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
      if (all.some((one) => one[2] < 0.3 || one[2] > 0.85)) wrong.push(`pose ${n} is on edge or flat`);
      if (Math.max(dot(all[0], all[1]), dot(all[1], all[2]), dot(all[0], all[2])) > 0.8)
        wrong.push(`pose ${n} lies in a plane`);
      seen.add(
        all
          .flat()
          .map((value) => value.toFixed(1))
          .join()
      );
    }
    if (seen.size < 280) wrong.push(`only ${seen.size} poses`);
    const drawn = ['fixed', 'own', 'strike'].map((rest) => shot(recipe({ rest }), 7.3).hash);
    if (new Set(drawn).size !== 3) wrong.push('two settings look alike');
    if (recipe({ rest: 'x' }).rest !== 'fixed') wrong.push('an odd one is not the old way');
    return wrong;
  });
  check(!rests.length, `the wheels settle at new angles without a jump ${rests.slice(0, 5).join('; ')}`);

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
    for (const angel of [...Object.keys(GEN_ANGELS), 'woven'])
      for (const key of Object.keys(GEN_ANGEL_SOUND)) {
        const kind = angel === 'woven' ? { angel: 'iris', weave: 'threads' } : { angel };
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
              } = Generators.state(recipe({ ...kind, ...off, [key]: listens }), Project.data, 7.3);
              return JSON.stringify([made, uTense, uJump, uJumped, uStare]);
            });
          const [quiet, hit] = both(band);
          if (quiet === hit) wrong.push(`${band} does nothing to ${angel}'s ${key}`);
          const [x, y] = both('off');
          if (x !== y) wrong.push(`${angel}'s ${key} hears ${band} when off`);
        }
        const gen = recipe({ ...kind, ...off, [key]: 'high' });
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
