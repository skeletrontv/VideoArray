/* Tiled desktop test: its windows never lie over each other or leave the desktop, whatever the shape, size and settings; the
 * next one opens at every turn without a jump; the same at every asking and at half size; the hits push it, and
 * nothing does without a sound; the scan windows, on their own and over a wall; Auto plays what it did before there was one; how long a full 4 × 4 grid takes. No clips.
 *
 * node tools/tiles-test.js (npm test runs it)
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
  await page.evaluate(async () => {
    await GenScreens.loadFonts();
    window.recipe = (more = {}) =>
      Generators.normalise([
        {
          ...Generators.defaults(),
          ...GEN_LOOK_BASE,
          ...GEN_LOOKS.desktop[1],
          scans: false,
          seed: 77,
          id: 'test',
          ...more,
        },
      ])[0];
    /* → { boxes, W, H, data } of one drawing. change(state): what it hears */
    window.draw = (gen, time, w, h, { scale = 1, change, test = true } = {}) => {
      const out = {};
      const sizes = GenTiles.sizes;
      const desktop = GenTiles.desktop;
      GenTiles.sizes = function (...all) {
        const boxes = sizes.apply(this, all);
        (out.shares = out.shares || []).push(boxes);
        return (out.boxes = boxes);
      };
      GenTiles.desktop = function (b, ...rest) {
        desktop.call(this, b, ...rest);
        Object.assign(out, { W: b.w, H: b.h, data: b.data.slice(0, b.w * b.h).join('') });
      };
      const canvas = new OffscreenCanvas(Math.ceil(w * scale), Math.ceil(h * scale));
      const ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);
      const state = Generators.state(gen, Project.data, time, { t: time, test });
      if (change) change(state);
      GenScreens.last = '';
      GenScreens.paint(ctx, { x: 0, y: 0, w, h }, gen, state);
      Object.assign(GenTiles, { sizes, desktop });
      return out;
    };
  });

  const laid = await page.evaluate(() => {
    const wrong = [];
    let most = 0;
    const shapes = [[1920, 1080], [480, 270], [640, 480], [160, 420], [1080, 1920], [90, 60], [2400, 300]]; // prettier-ignore
    for (const [w, h] of shapes)
      for (const more of [{}, { density: 1, zoom: 0, amount: 1 }, { density: 0, zoom: 1, title: 'A' }])
        for (let seed = 0; seed < 5; seed++) {
          const time = 1.1 + seed * 2.13;
          const { boxes, W, H } = draw(recipe({ ...more, seed }), time, w, h);
          most = Math.max(most, boxes.length);
          const where = `${w}x${h} ${JSON.stringify(more)} ${seed}`;
          boxes.forEach((a, i) => {
            if (a.x < 0 || a.y < 0 || a.x + a.w > W || a.y + a.h > H || a.w < 1 || a.h < 1)
              wrong.push(`${where}: ${a.kind} outside`);
            for (const c of boxes.slice(i + 1))
              if (a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h)
                wrong.push(`${where}: ${a.kind} over ${c.kind}`);
          });
        }
    return { wrong, most };
  });
  check(!laid.wrong.length, 'no window over another or off the desktop', laid.wrong.slice(0, 5));
  check(laid.most === 18, 'every kind of window comes', laid.most);

  const moves = await page.evaluate(() => {
    const quiet = (state) => {
      for (const band of ['bass', 'mid', 'high']) state.hits[band] = [0, 9];
    };
    const at = (flow) =>
      draw(recipe({ amount: 1 }), 2, 1920, 1080, {
        change: (state) => {
          quiet(state);
          state.flow = flow;
        },
      }).boxes;
    const area = (boxes) => boxes.map((box) => box.w * box.h);
    let jump = 0;
    let before = at(80);
    for (let flow = 80.02; flow < 96; flow += 0.02) {
      const now = at(flow);
      now.forEach((box, i) => (jump = Math.max(jump, Math.abs(box.w - before[i].w), Math.abs(box.h - before[i].h)))); // prettier-ignore
      before = now;
    }
    // the biggest at the end of each turn
    const biggest = [83.9, 87.9, 91.9, 95.9].map((flow) => {
      const all = area(at(flow));
      return all.indexOf(Math.max(...all));
    });
    return { jump, different: new Set(biggest).size };
  });
  check(moves.jump < 30, 'windows open without a jump', moves);
  check(moves.different === 4, 'a different one is the biggest every turn', moves);

  const same = await page.evaluate(() => {
    const gen = recipe();
    const first = draw(gen, 3.3, 1920, 1080);
    draw(gen, 9, 640, 480);
    const hit = (since) => (state) => (state.hits.bass = [4, since]);
    const pushed = [0, 9].map((since) => JSON.stringify(draw(gen, 3.3, 1920, 1080, { change: hit(since) }).boxes)); // prettier-ignore
    return {
      again: draw(gen, 3.3, 1920, 1080).data === first.data,
      half: draw(gen, 3.3, 1920, 1080, { scale: 0.5 }).data === first.data,
      moves: draw(gen, 3.4, 1920, 1080).data !== first.data,
      pushed: pushed[0] !== pushed[1],
      title: draw(recipe({ title: 'Mine' }), 3.3, 1920, 1080).data !== first.data,
    };
  });
  for (const [what, ok] of Object.entries(same)) check(ok, `${what}: as it should be`);

  const silent = await page.evaluate(() => {
    const state = Generators.state(recipe(), Project.data, 4.2, { t: 4.2 });
    return { silent: state.silent, pulse: state.uPulse };
  });
  check(silent.silent && silent.pulse === 0, 'nothing pulses without a sound', silent);

  const scans = await page.evaluate(() => {
    const out = { kinds: new Set(), wrong: [], apart: 0, together: 0, jump: 0 };
    for (let seed = 0; seed < 6; seed++)
      for (const [w, h] of [[1280, 960], [480, 360], [90, 60]]) // prettier-ignore
        for (const box of draw(recipe({ scans: true, seed }), 2.2 + seed * 3, w, h).boxes)
          out.kinds.add(box.kind);
    // four screens in a row, with gaps
    const S = [0, 1, 2, 3].map((i) => ({ x: i * 1.45, y: 0, w: 1.333, h: 1 }));
    const wide = 5.683;
    const over = (gen, time, more) => {
      let made;
      GenWeave.over(S, { x: 0, y: 0, w: wide, h: 1 }, wide, () => (made = draw(gen, time, 2274, 400, more)));
      return made;
    };
    const gen = recipe({ scans: true });
    const at = (flow) => over(gen, 2, { change: (state) => (state.flow = flow) });
    let before;
    for (let flow = 60; flow < 78; flow += 0.05) {
      const { shares, W } = at(flow);
      if (shares.length !== 4) out.wrong.push(`${shares.length} shares`);
      shares.forEach((boxes, r) => {
        const [from, to] = [S[r].x, S[r].x + 1.333].map((v) => (v / wide) * W);
        for (const box of boxes)
          if (box.x < from - 1 || box.x + box.w > to + 1) out.wrong.push(`${box.kind} over a gap at ${flow}`);
        if (before)
          boxes.forEach((box, i) => {
            const was = before[r][i];
            out.jump = Math.max(out.jump, Math.abs(box.w - was.w), Math.abs(box.h - was.h));
          });
      });
      before = shares;
      // the land the biggest on all four
      const big = shares.map((boxes) => boxes.reduce((a, box) => (box.w * box.h > a.w * a.h ? box : a)).kind);
      if (big.every((kind) => kind === 'terrain')) out.together++;
      else out.apart++;
    }
    const one = over(gen, 7.7).data;
    at(3);
    out.same = over(gen, 7.7).data === one && over(gen, 7.7, { scale: 0.5 }).data === one;
    out.off = over(recipe(), 7.7).shares.length === 1;
    out.kinds = [...out.kinds].filter((kind) => kind in GenTiles.SCANS).length;
    out.wrong = out.wrong.slice(0, 5);
    return out;
  });
  check(scans.kinds === 4, 'every scan window comes', scans);
  check(!scans.wrong.length, 'over a wall no window lies over a gap', scans.wrong);
  check(scans.jump < 30, 'there they open without a jump too', scans.jump);
  check(scans.together > 20 && scans.apart > 100, 'one land over all the screens now and then', scans);
  check(scans.same, 'the same at every asking and at half size, over a wall', scans.same);
  check(scans.off, 'without scans it is one desktop, as before');

  const auto = await page.evaluate(() => {
    const gen = recipe({ desk: 'auto' });
    const seen = new Set();
    for (let turn = 0; turn < 200; turn++) {
      const [a] = Generators.picks(gen, 77, turn);
      if (a !== Math.floor(seededRandom(77 + turn * 7919 + 1)() * 7)) return 'changed';
      seen.add(Object.keys(GEN_DESKS)[a]);
    }
    return [...seen].sort().join();
  });
  check(auto === 'cad,code,console,hud,mission,nodes,popups', 'Auto plays the seven it had', auto);

  const cost = await page.evaluate(() => {
    const ms = (w, h, cells) => {
      const gens = Array.from({ length: cells }, (_, i) => recipe({ seed: i }));
      gens.forEach((gen) => draw(gen, 1, w, h));
      const from = performance.now();
      for (let n = 0; n < 10; n++) gens.forEach((gen) => draw(gen, 2 + n / 30, w, h));
      return Math.round((performance.now() - from) / 10);
    };
    return { 'one, 1920 x 1080': ms(1920, 1080, 1), '16 of 480 x 270': ms(480, 270, 16) };
  });
  console.log('    ms a frame here (no graphics card):', JSON.stringify(cost));

  check(!errors.length, 'no errors', errors);
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
