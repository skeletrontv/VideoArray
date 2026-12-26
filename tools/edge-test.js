/* edge-test.js: the Wall edge (edge.js), and swaps on a live input's beats (Schedule.heard), no clips.
 *
 *   node tools/edge-test.js
 *
 * Off, nothing is drawn; on, light goes only on the wall's screens, round the shape they make or round each, in its colour or a
 * palette's, over live sources; hits light it up, the flicker never stutters more than three times a second, the same moment
 * is always the same picture, and a scene keeps its own. Without a wall it runs round the cells. With a live input, cells
 * swapping every few beats swap on the beats heard and hold still without any; with a BPM nothing changes.
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (name, ok, more = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || more === '' ? '' : ` (${JSON.stringify(more)})`}`);
};

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (error) => check('no errors on the page', false, String(error)));
  await page.goto(`file://${path.join(__dirname, '..', 'index.html')}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.edgeUi && Project.data);

  const drawn = await page.evaluate(() => {
    const P = Project.data;
    P.background = '#000000';
    P.cells.forEach((cell) => (cell.source = null));
    P.wall = Object.assign(
      Wall.defaults(),
      Wall.plan('tvs', P.cells.length, { fourThree: true, gapX: 45, gapY: 98 })
    );
    Project.changed('all');
    const picture = (time, project = P) => {
      const canvas = new OffscreenCanvas(480, 270);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillRect(0, 0, 480, 270);
      ctx.setTransform(0.25, 0, 0, 0.25, 0, 0);
      WallEdge.draw(ctx, project, Layout.compute(project), time);
      return ctx.getImageData(0, 0, 480, 270).data;
    };
    // the light in each cell, and per channel over all of it
    const light = (data) => {
      const { rects } = Layout.compute(P);
      const cells = rects.map(() => 0);
      const rgb = [0, 0, 0];
      for (let y = 0; y < 270; y++)
        for (let x = 0; x < 480; x++) {
          const at = (y * 480 + x) * 4;
          for (let k = 0; k < 3; k++) rgb[k] += data[at + k];
          const i = rects.findIndex(
            (r) => x * 4 >= r.x && x * 4 < r.x + r.w && y * 4 >= r.y && y * 4 < r.y + r.h
          );
          if (i >= 0) cells[i] += data[at] + data[at + 1] + data[at + 2];
        }
      return { cells, rgb };
    };
    const set = (more) => Object.assign(P.look, { edge: 1, edgeStyle: 'steady', edgeOn: 'off' }, more);
    const same = (a, b) => a.every((v, i) => v === b[i]);
    const out = {};
    P.look.edge = 0;
    out.off = light(picture(1)).rgb;
    out.bareOff = !WallEdge.on(P);
    set({});
    out.shape = light(picture(1));
    out.bare = Compositor.bare(P, Layout.compute(P), 1);
    set({ edgeLine: 'each' });
    out.each = light(picture(1));
    set({ edgeLine: 'shape', edgeColours: 'ice' });
    out.ice = light(picture(1)).rgb;
    set({ edgeColours: 'one', edgeCopies: 0 });
    out.single = light(picture(1)).rgb[0];
    set({ edgeCopies: 4 });
    Object.assign(P.audio, { on: true, input: 'bpm', bpm: 120 });
    Project.changed('audio');
    set({ edgeOn: 'beat' });
    out.hit = light(picture(2.01)).rgb[0];
    out.between = light(picture(2.45)).rgb[0];
    out.styles = Object.keys(WallEdge.STYLES).map((edgeStyle) => {
      set({ edgeStyle });
      const one = picture(3.13);
      picture(7.7);
      return [edgeStyle, same(one, picture(3.13)), light(one).rgb[0] > 0];
    });
    // the chases: lights that move, also with nothing to hear, and another one each visit
    set({ edgeStyle: 'chases', edgeCopies: 4 });
    const visit = (nth, time) => {
      const canvas = new OffscreenCanvas(480, 270);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.setTransform(0.25, 0, 0, 0.25, 0, 0);
      WallEdge.draw(ctx, P, Layout.compute(P), time, () => 1, nth);
      return ctx.getImageData(0, 0, 480, 270).data;
    };
    const four = [0, 1, 2, 3].map((n) => visit(n, 4.3));
    out.mixed = four.every((one, i) => four.slice(i + 1).every((other) => !same(one, other)));
    out.again = same(visit(4, 4.3), four[0]);
    P.audio.on = false;
    Project.changed('audio');
    out.moves = WallEdge.CHASES.map((edgeStyle) => {
      set({ edgeStyle });
      return !same(picture(3), picture(3.3)) && light(picture(3)).rgb[0] > 0;
    });
    P.audio.on = true;
    Project.changed('audio');
    // the flicker: how many times it starts to dip in each second of a minute
    let most = 0;
    let dips = 0;
    for (let s = 0; s < 60; s++) {
      let count = 0;
      for (let i = 0; i < 120; i++)
        if (WallEdge.flicker(9, s + i / 120) < 1 && WallEdge.flicker(9, s + (i - 1) / 120) === 1) count++;
      most = Math.max(most, count);
      dips += count;
    }
    Object.assign(out, { most, dips });
    P.wall = Wall.defaults();
    Project.changed('all');
    set({ edgeStyle: 'steady', edgeOn: 'off' });
    out.cells = light(picture(1)).cells;
    return out;
  });
  check(
    'off, nothing is drawn',
    drawn.off.every((v) => v === 0)
  );
  check(
    'on, all seven screens have some of it and the other cells none',
    drawn.shape.cells.every((v, i) => (i < 7 ? v > 0 : v < 200)),
    drawn.shape.cells
  );
  check('and the preview knows it has something to draw', !drawn.bare && drawn.bareOff);
  check('red, as it comes', drawn.shape.rgb[0] > drawn.shape.rgb[1] * 1.5, drawn.shape.rgb);
  check(
    'round each: every screen the same',
    Math.max(...drawn.each.cells.slice(0, 7)) < 1.1 * Math.min(...drawn.each.cells.slice(0, 7)),
    drawn.each.cells
  );
  check('a palette', drawn.ice[2] > drawn.ice[0] * 1.5, drawn.ice);
  check('Infinity: more lines', drawn.shape.rgb[0] > drawn.single * 1.5);
  check('a hit lights it up', drawn.hit > drawn.between * 1.5, [drawn.hit, drawn.between]);
  check(
    'every style draws, the same at the same moment',
    drawn.styles.every(([, same, lit]) => same && lit),
    drawn.styles
  );
  check('Chase lines, mix: another one each visit', drawn.mixed && drawn.again);
  check('the chases run on in silence', drawn.moves.every(Boolean), drawn.moves);
  check('the flicker stutters now and then, at most 3 times a second', drawn.most <= 3 && drawn.dips > 20, [
    drawn.most,
    drawn.dips,
  ]);
  check(
    'without a wall: round the cells, not in the middle ones',
    drawn.cells[0] > 0 && drawn.cells[5] < drawn.cells[0] / 2
  );

  // the panel, and a scene of its own
  const panel = await page.evaluate(() => {
    const P = Project.data;
    const scene = (id, edge) => {
      P.look.edge = edge;
      return { id, name: id, data: Scenes.snapshot(P) };
    };
    P.scenes = [scene('lit', 0.7), scene('dark', 0)];
    P.openScene = null;
    Project.changed('all');
    const shut = UI.edgeUi.fold.hidden;
    UI.openScene(P.scenes[0]);
    const lit = [!UI.edgeUi.fold.hidden, P.look.edge];
    UI.edgeUi.edgeCopies.value = '9';
    UI.edgeUi.edgeCopies.dispatchEvent(new Event('change'));
    return { shut, lit, copies: P.look.edgeCopies, kept: P.scenes.map((s) => s.data.look.edgeCopies) };
  });
  check('its settings show when it is on, and a scene brings its own', panel.shut && panel.lit.join() === 'true,0.7', panel); // prettier-ignore
  check('an edit goes to the open scene alone', panel.copies === 9 && panel.kept.join() === '9,4', panel);

  // swaps on a live input's beats
  const heard = await page.evaluate(() => {
    const P = Project.data;
    P.generators = Generators.normalise(
      ['topo', 'ridges', 'lava'].map((look, i) => ({
        ...Generators.defaults(),
        ...GEN_LOOK_BASE,
        ...GEN_LOOKS[look][1],
        id: `g${i}`,
        name: look,
      }))
    );
    P.bins = [{ id: 'mix', name: 'Mix', colour: 'none', parent: '', path: '', clipIds: ['g0', 'g1', 'g2'] }];
    P.cells[0].source = { kind: 'bin', id: 'mix' };
    Object.assign(P.swaps, { on: true, when: 'beats', everyBeats: 4, jitter: 0, transition: 0.4 });
    P.playback = 'show';
    Project.changed('all');
    const keys = (from, to) => {
      const list = [];
      for (let t = from; t < to; t += 0.05) {
        const { layers } = Schedule.at(P.cells[0], t, P);
        const key = layers.at(-1).key;
        if (!list.length || list.at(-1)[1] !== key) list.push([+t.toFixed(2), key]);
      }
      return list;
    };
    const typed = keys(0, 12);
    // a live input, beating every 0.8 s till 20 s and then no more
    const { liveOn, live } = Sound;
    const beats = (time) => Math.min(25, Math.floor(time / 0.8));
    let now = 0;
    Sound.liveOn = () => true;
    Sound.live = {
      ...live,
      get beats() {
        return [{ clock: beats(now) * 0.8 }];
      },
      get count() {
        return beats(now);
      },
    };
    const swaps = [];
    for (now = 1; now < 40; now += 0.05) {
      const { layers } = Schedule.at(P.cells[0], now, P);
      if (!swaps.length || swaps.at(-1)[1] !== layers.at(-1).key) swaps.push([now, layers.at(-1).key]);
    }
    Object.assign(Sound, { liveOn, live });
    return { typed, swaps: swaps.slice(1).map(([t]) => t), after: keys(0, 12) };
  });
  const gaps = heard.swaps.slice(1).map((t, i) => t - heard.swaps[i]);
  check(
    'a live input: a swap every four beats heard (3.2 s)',
    gaps.length >= 4 && gaps.every((gap) => Math.abs(gap - 3.2) < 0.3),
    heard.swaps
  );
  check('and none once the beats stop', Math.max(...heard.swaps) < 20.6, heard.swaps);
  check(
    'with a BPM as ever: every 2 s',
    heard.typed.length >= 5 && JSON.stringify(heard.typed) === JSON.stringify(heard.after),
    heard.typed
  );

  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
