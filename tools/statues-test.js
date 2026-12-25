/* Statues test: every statue draws in every kind of part, stone, finish, level of detail and shape of cell, the same each
 * time; Detail changes the work and not the look; what hears which band; nothing moves with the sound when there is none;
 * recipes that make no sense are mended; the other styles draw as before after one; the panel shows the right controls.
 * No clips.
 *
 * node tools/statues-test.js (npm test runs it)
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
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error' || /^Live source|^No statue|GL_INVALID/.test(text)) errors.push(text);
  });
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '#continue');
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);

  /* the scans */
  const early = await page.evaluate(async () => {
    window.recipe = (more) =>
      Generators.normalise([
        {
          ...Generators.defaults(),
          ...GEN_LOOK_BASE,
          ...GEN_LOOKS.marymarble[1],
          seed: 77,
          id: 'test',
          ...more,
        },
      ])[0];
    window.shot = (gen, time, w = 192, h = 108, look = {}) => {
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      Generators.drawn = '';
      Generators.paint(ctx, { x: 0, y: 0, w, h }, gen, Project.data, time, { t: time, ...look });
      const { data } = ctx.getImageData(0, 0, w, h);
      let hash = 0;
      let lit = 0;
      for (let i = 0; i < data.length; i += 4) {
        hash = (Math.imul(hash, 31) + (data[i] | (data[i + 1] << 8) | (data[i + 2] << 16))) | 0;
        if (data[i] > 60 || data[i + 1] > 60) lit++;
      }
      return { hash, data, lit: lit / (w * h) };
    };
    window.apart = (a, b) =>
      a.data.reduce((sum, value, i) => sum + Math.abs(value - b.data[i]), 0) / a.data.length;
    Generators.setup();
    const before = Generators.missing;
    const empty = shot(recipe({}), 1).lit;
    const waits = Generators.missing > before;
    const all = Object.keys(GEN_STATUES).map((statue) => recipe({ statue }));
    await Generators.settle({ ...Project.data, generators: all });
    const scans = Object.keys(STATUES).map((id) => {
      const scan = Statues.scans.get(id);
      const wrong = scan.levels.filter((level, i) => {
        const { points, index, scale, from } = Statues.mesh(id, i);
        const whole = new Uint16Array(points);
        const signed = new Int16Array(points);
        let top = 0;
        let unit = true;
        for (let k = 0; k < level.points; k++) {
          top = Math.max(top, (whole[k * 8 + 1] / 65535) * scale + from[1]);
          const n = Math.hypot(signed[k * 8 + 4], signed[k * 8 + 5], signed[k * 8 + 6]) / 32767;
          if (Math.abs(n - 1) > 0.01) unit = false;
        }
        const inside = index.every((point) => point < level.points);
        return !inside || !unit || Math.abs(top - 2) > 0.06;
      });
      return { id, levels: scan.levels.length, wrong };
    });
    return { empty, waits, scans };
  });
  check(early.waits && early.empty === 0, 'the background shows while a statue loads', early);
  check(
    early.scans.every((scan) => scan.levels === 5 && !scan.wrong.length),
    'every scan has five sound levels, 2 high',
    early.scans
  );

  /* pictures */
  const wrong = await page.evaluate(() => {
    const wrong = [];
    const seen = new Set();
    const ways = [
      ...Object.keys(GEN_STATUE_PARTS).map((partA) => ({ partA, partB: 'none' })),
      ...Object.keys(GEN_STATUE_STONES).map((stone) => ({ stone, partB: 'chars' })),
      { finish: 'pixels' },
      { finish: 'ascii' },
      { worn: false, partB: 'lines' },
      { floats: 'tumble', worn: false, partB: 'lines' },
    ];
    for (const statue of Object.keys(GEN_STATUES))
      for (const way of statue === 'mary' || statue === 'satan' ? ways : ways.slice(1, 4)) {
        const gen = recipe({ statue, wander: 'stay', ...way });
        const name = `${statue} ${Object.values(way)}`;
        const one = shot(gen, 7.3);
        if (one.lit < (way.finish === 'ascii' ? 0.01 : 0.02)) wrong.push(`${name} is empty`);
        if (shot(gen, 7.3).hash !== one.hash) wrong.push(`${name} doesn't repeat`);
        if (seen.has(one.hash)) wrong.push(`${name} looks like another`);
        seen.add(one.hash);
      }
    for (const [w, h] of [
      [60, 34],
      [90, 200],
      [300, 60],
      [1, 1],
    ])
      if (shot(recipe({}), 7.3, w, h).lit < 0.02 && w > 1) wrong.push(`empty at ${w} × ${h}`);
    return wrong;
  });
  check(!wrong.length, 'every statue draws in every part, stone and finish, the same each time', wrong);

  /* detail */
  const detail = await page.evaluate(() => {
    const at = (level) => shot(recipe({ detail: level }), 7.3, 320, 180);
    const full = at('full');
    const levels = ['low', 'medium', 'high'].map((level) => apart(at(level), full));
    const gen = recipe({});
    const sizes = [60, 200, 540, 1080, 2160].map((h) => GenStatues.level(gen, h, false));
    const power = Preview.power;
    const eased = [0, 1, 2, 5].map((step) => {
      Preview.power = step;
      return [GenStatues.level(gen, 1080, true), GenStatues.level(gen, 1080, false)];
    });
    Preview.power = 3;
    const set = GenStatues.level(recipe({ detail: 'high' }), 1080, true);
    Preview.power = power;
    return {
      levels,
      sizes,
      eased,
      set,
      other: apart(at('high'), shot(recipe({ detail: 'high' }), 9, 320, 180)),
    };
  });
  check(
    Math.max(...detail.levels) < 6 && Math.max(...detail.levels) < detail.other,
    'levels of detail look alike',
    detail
  );
  check(String(detail.sizes) === '0,1,2,3,4', 'Auto goes by the size', detail.sizes);
  check(
    String(detail.eased.map(([live]) => live)) === '3,2,1,0' &&
      detail.eased.every(([, render]) => render === 3),
    'and lower as Quality Auto steps down, but not in a render',
    detail.eased
  );
  check(detail.set === 3, 'a level that is set stays', detail.set);

  /* movement: no jumps while it turns, whatever part comes or goes */
  const jumps = await page.evaluate(() => {
    const jumps = [];
    for (const statue of Object.keys(GEN_STATUES)) {
      let last = null;
      for (let time = 0; time < 30; time += 0.05) {
        const { figures } = Generators.state(recipe({ statue }), Project.data, time, { t: time }).statue;
        figures.forEach((figure, i) => {
          const old = last && last[i];
          if (!old) return;
          const turned = Math.abs(((figure.angle - old.angle + 9.42478) % 6.28319) - 3.14159);
          if (turned > 0.06) jumps.push(`${statue} turns ${turned} at ${time}`);
          figure.parts.forEach((part, k) => {
            const off = part.middle - part.half > 2.1 || part.middle + part.half < -0.1;
            if (!off && Math.abs(part.middle - old.parts[k].middle) > 0.05)
              jumps.push(`${statue} part ${k} jumps at ${time}`);
          });
        });
        last = figures;
      }
    }
    return jumps;
  });
  check(!jumps.length, 'turning evenly, parts gone before they start over', jumps.slice(0, 5));

  const spins = await page.evaluate(() =>
    [0, 6, 15].map((spin) => {
      const at = (time) =>
        Generators.state(recipe({ spin, speed: 2 }), Project.data, time, { t: time }).statue.figures[0].angle;
      return (((at(3) - at(2)) / 6.28319) * 60 + 60) % 60;
    })
  );
  check(
    spins.every((spin, i) => Math.abs(spin - [0, 6, 15][i]) < 0.01),
    'Rotation is turns a minute, whatever Speed says',
    spins
  );

  /* what hears what */
  const heard = await page.evaluate(() => {
    const wrong = [];
    const real = { last: Sound.lastHit, recent: Generators.recent, silent: Generators.silent };
    const off = Object.fromEntries(Object.keys(GEN_STATUE_SOUND).map((key) => [key, 'off']));
    let hit = null; // the band that has just been hit
    Generators.silent = () => false;
    Sound.lastHit = (project, now, source) => ({
      index: source === hit ? 5 : 4,
      time: now - (source === hit ? 0.1 : 3),
    });
    Generators.recent = (project, now, source) => [{ index: 5, since: source === hit ? 0.02 : 3, flow: 0 }];
    const says = (gen) => {
      const { figures, burst, flare, open } = Generators.state(gen, Project.data, 7.3).statue;
      return JSON.stringify([figures, open.toFixed(2), burst.toFixed(2), flare.toFixed(2)]);
    };
    for (const key of Object.keys(GEN_STATUE_SOUND))
      for (const band of ['bass', 'mid', 'high']) {
        const [on, not] = [recipe({ ...off, [key]: band }), recipe(off)];
        hit = null;
        const [quiet, still] = [says(on), says(not)];
        hit = band;
        if (says(on) === quiet) wrong.push(`${band} does nothing to ${key}`);
        if (says(not) !== still) wrong.push(`${key} hears ${band} when off`);
      }
    Generators.silent = () => true;
    hit = 'bass';
    const { burst, flare } = Generators.state(recipe({}), Project.data, 7.3).statue;
    if (burst || flare) wrong.push('it bursts with nothing to hear');
    Sound.lastHit = real.last;
    Generators.recent = real.recent;
    Generators.silent = real.silent;
    return wrong;
  });
  check(!heard.length, 'each movement listens to its own band, and to nothing when off or silent', heard);

  /* after a statue the other styles draw as they did */
  const others = await page.evaluate(async () => {
    const wrong = [];
    const looks = ['ridges', 'voxels', 'noise', 'throne'].map(
      (key) =>
        Generators.normalise([
          { ...Generators.defaults(), ...GEN_LOOK_BASE, ...GEN_LOOKS[key][1], seed: 5, id: key },
        ])[0]
    );
    const first = looks.map((gen) => shot(gen, 3.1).hash);
    looks.forEach((gen, i) => {
      shot(recipe({ statue: 'satan' }), 4);
      if (shot(gen, 3.1).hash !== first[i]) wrong.push(gen.id);
    });
    return wrong;
  });
  check(!others.length, 'other styles draw the same after a statue', others);

  const odd = await page.evaluate(() => {
    const [mended, older] = Generators.normalise([
      {
        id: 'a',
        style: 'statues',
        statue: 'x',
        partA: 'x',
        wander: 'x',
        stone: 'x',
        detail: 'x',
        burstOn: 'x',
      },
      { id: 'b', style: 'ascii' },
    ]);
    return { mended, older };
  });
  const { mended } = odd;
  check(
    [mended.statue, mended.partA, mended.wander, mended.stone, mended.detail, mended.burstOn].join() ===
      'mary,blocks,up,marble,auto,off' && odd.older.statue === 'mary',
    'recipes that make no sense are mended',
    odd
  );

  /* the panel */
  const panel = await page.evaluate(() => {
    UI.setView('sources');
    UI.startLive('satan');
    const shown = (name) => !!UI.liveUi[name].offsetParent;
    const all = ['statue', 'detail', 'partA', 'partB', 'stone', 'wander'].filter((name) => !shown(name));
    const values = [UI.liveUi.statue.value, UI.liveUi.partA.value, UI.liveUi.detail.value];
    const chars = shown('chars');
    UI.liveUi.partB.value = 'chars';
    UI.liveUi.partB.dispatchEvent(new Event('change'));
    return { all, values, chars, after: shown('chars'), angel: shown('angel') };
  });
  check(
    !panel.all.length &&
      String(panel.values) === 'satan,blocks,auto' &&
      !panel.chars &&
      panel.after &&
      !panel.angel,
    'the panel shows its settings, and Characters when a part is made of them',
    panel
  );

  check(!errors.length, 'no errors', errors);
  await browser.close();
  if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
  }
  console.log('\nstatues fine');
})();
