/* Gothic edge test: the middle of every screen stays clear, whatever the shape and however hard the sound pushes; which sides
 * have stone round each screen and round a whole cross; the same picture every time; the bass makes it reach in, silence doesn't;
 * a seamless loop meets itself; it's the preview's and the render's; off, nothing is drawn; scenes keep their own; the panel
 * sets it. No clips.
 *
 * node tools/gothic-test.js (npm test runs it)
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
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '#continue');
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);

  await page.evaluate(() => {
    /* a project with a wall plan (or none), its edge on */
    window.make = (plan, more = {}, options = {}) => {
      const project = Project.normalise({ ...Project.defaults(), ...options });
      if (plan) project.wall = Wall.normalise(Wall.plan(plan, 16, Wall.PLANS[plan][2] || {}));
      Object.assign(project.gothic, { on: true, seed: 5 }, more);
      return project;
    };
    /* → { hash, at(cell, x, y): is a dot there; drawn(cell, x0, y0, x1, y1): how much of that part is covered } */
    window.shot = (project, time) => {
      const layout = Layout.compute(project);
      const canvas = new OffscreenCanvas(project.width, project.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      Gothic.draw(ctx, project, layout, time);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const px = new Uint32Array(data.buffer);
      let hash = 0;
      for (let i = 0; i < px.length; i++) hash = (Math.imul(hash, 31) + px[i]) | 0;
      const drawn = (cell, x0, y0, x1, y1, red = true) => {
        const r = layout.rects[cell];
        let [count, all] = [0, 0];
        for (let y = Math.floor(r.y + y0 * r.h); y < Math.floor(r.y + y1 * r.h); y++)
          for (let x = Math.floor(r.x + x0 * r.w); x < Math.floor(r.x + x1 * r.w); x++, all++) {
            const v = px[y * canvas.width + x];
            if (v >>> 24 && (red || (v & 255) < 200)) count++;
          }
        return count / all;
      };
      return { hash, drawn };
    };
  });

  const clear = await page.evaluate(() => {
    const wrong = [];
    for (const plan of ['tvs', 'cross', 'grid', null])
      for (const round of ['each', 'whole'])
        for (const seed of [1, 2, 3]) {
          const project = make(plan, { round, seed, reach: 1, strength: 1 });
          Object.assign(project.audio, { on: true, input: 'bpm', bpm: 120 });
          const picture = shot(project, 2.05); // (a bass hit just now: as far in as they go)
          const cells = plan ? project.wall.screens.map((s) => s.cell) : project.cells.map((_, i) => i);
          for (const cell of cells) {
            const covered = picture.drawn(cell, 0.35, 0.36, 0.65, 0.64, false);
            if (covered) wrong.push([plan, round, seed, cell, covered]);
          }
        }
    return wrong;
  });
  check(!clear.length, 'the stone keeps clear of the middle of every screen', clear);

  const sides = await page.evaluate(() => {
    const each = shot(make('tvs', { signs: 0 }), 1);
    const whole = shot(make('tvs', { signs: 0, round: 'whole' }), 1);
    const strips = { t: [0.3, 0, 0.7, 0.03], b: [0.3, 0.97, 0.7, 1], l: [0, 0.35, 0.03, 0.65], r: [0.97, 0.35, 1, 0.65] }; // prettier-ignore
    const says = (picture, cell) => Object.keys(strips).filter((side) => picture.drawn(cell, ...strips[side]) > 0.8).join(''); // prettier-ignore
    const project = make('tvs');
    return {
      each: [0, 1, 2, 3, 4, 5, 6].map((cell) => says(each, cell)),
      whole: [0, 1, 2, 3, 4, 5, 6].map((cell) => says(whole, cell)),
      other: whole.drawn(9, 0, 0, 1, 1), // a cell no screen shows
      corners: whole.drawn(2, 0, 0, 0.1, 0.1),
      aspects: Gothic.screens(project, Layout.compute(project)).map((s) => +s.aspect.toFixed(3)),
      grid: (() => {
        const all = shot(make(null, { signs: 0, round: 'whole' }), 1);
        return [0, 3, 5, 15].map((cell) => says(all, cell));
      })(),
    };
  });
  check(sides.each.every((s) => s === 'tblr'), 'Each: stone on all four sides of every screen', sides.each); // prettier-ignore
  check(
    sides.whole.join() === 'tlr,tbl,,tbr,lr,lr,blr' && !sides.other && sides.corners > 0.4,
    'All: only round the outside of the cross, claws in its corners',
    sides
  );
  check(sides.aspects.every((a) => a === 1.333), 'drawn in the shape of the TVs, not of their cells', sides.aspects); // prettier-ignore
  check(sides.grid.join() === 'tl,tr,,br', 'without a wall: round the grid', sides.grid);

  const time = await page.evaluate(() => {
    const quiet = make('tvs', { round: 'whole' });
    const loud = make('tvs', { round: 'whole' });
    Object.assign(loud.audio, { on: true, input: 'bpm', bpm: 60 });
    const out = {};
    const [a, b] = [shot(quiet, 3.2).hash, shot(quiet, 5.9).hash];
    Gothic.halves.clear();
    Gothic.canvases = [];
    out.same = shot(quiet, 3.2).hash === a && a !== b;
    // how far they reach: the stone in a band beside the middle
    const reach = (project, t) => {
      project.gothic.signs = 0;
      const picture = shot(project, t);
      return [4, 5].reduce((sum, cell) => sum + picture.drawn(cell, 0.17, 0.1, 0.35, 0.9), 0);
    };
    out.hit = [reach(loud, 2.06), reach(loud, 3.9)];
    out.quiet = [reach(quiet, 2.06), reach(quiet, 3.9)];
    // the end of a loop is its start
    const loop = make('tvs', {}, { exportDuration: 7, loop: { on: true, blend: 1 } });
    out.loop = shot(loop, 0).hash === shot(loop, 7).hash && shot(loop, 0).hash !== shot(loop, 3).hash;
    // lettering and small print only when asked for
    const asked = [];
    const { word, small } = Gothic;
    Gothic.word = (...args) => (asked.push('word'), word.apply(Gothic, args));
    Gothic.small = (...args) => (asked.push('small'), small.apply(Gothic, args));
    shot(make('tvs', { signs: 1 }), 3);
    out.plain = asked.length;
    shot(make('tvs', { signs: 1, text: true }), 3);
    out.lettered = ['word', 'small'].every((kind) => asked.includes(kind));
    Object.assign(Gothic, { word, small });
    // turned monitors
    const turned = make('column');
    for (const screen of turned.wall.screens) screen.rotate = 90;
    out.turned = shot(turned, 1).drawn(0, 0, 0, 0.05, 1) > 0.5;
    return out;
  });
  check(time.same, 'the same time gives the same picture, another time another', time);
  check(time.hit[0] > time.hit[1] * 1.08, 'a bass hit makes them lunge in, and they draw back', time.hit);
  check(Math.abs(time.quiet[0] - time.quiet[1]) < 0.06, 'with nothing to hear they only creep', time.quiet);
  check(time.loop, "a seamless loop's end is its start", time);
  check(time.plain === 0 && time.lettered, 'no text unless Text is on', time);
  check(time.turned, 'a monitor on its side is drawn too');

  const drawn = await page.evaluate(async () => {
    const out = {};
    const project = make('tvs');
    project.borders.comes = false;
    const layout = Layout.compute(project);
    const finished = (time) => {
      const canvas = new OffscreenCanvas(project.width, project.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const cells = new OffscreenCanvas(project.width, project.height);
      Compositor.cells(cells.getContext('2d'), project, layout, () => null, true, time);
      Compositor.finish(ctx, cells, 1, project, layout, time);
      return ctx.getImageData(0, 0, 480, 270).data.some((v, i) => i % 4 < 3 && v > 90);
    };
    out.on = finished(1);
    out.bare = Compositor.bare(project, layout, 1);
    project.gothic.on = false;
    out.off = finished(1);
    out.bareOff = Compositor.bare(project, layout, 1);
    // bad values from a file
    const odd = Gothic.normalise({ on: true, dots: 'x', reach: 'far', stone: 'red', growOn: 'x', words: 7 });
    out.odd = [odd.dots, odd.reach, odd.stone, odd.growOn, odd.words].join();
    return out;
  });
  check(drawn.on && !drawn.off && !drawn.bare && drawn.bareOff, 'part of the finished picture, only when on', drawn); // prettier-ignore
  check(drawn.odd === 'medium,0.6,#7d8a9c,off,7', 'odd settings in a file are put right', drawn.odd);

  const scenes = await page.evaluate(() => {
    const P = Project.data;
    P.gothic.on = true;
    P.scenes = [{ id: 'a', name: 'A', data: Scenes.snapshot(P) }];
    P.gothic.on = false;
    P.scenes.push({ id: 'b', name: 'B', data: Scenes.snapshot(P) });
    P.scenes.push({ id: 'c', name: 'older', data: Scenes.snapshot(P) });
    delete P.scenes[2].data.gothic;
    P.timeline.bars = ['a', 'b', 'c'].map((scene, i) => ({ id: scene, layer: 0, kind: 'scene', scene, start: i * 5, length: 5, claim: 'all' })); // prettier-ignore
    P.timeline.on = true;
    Project.changed('all');
    const played = [1, 6, 11].map((t) => Scenes.at(P, t).gothic.on);
    UI.openScene(P.scenes[0]);
    const open = [P.gothic.on];
    UI.openScene(P.scenes[2]);
    open.push(P.gothic.on);
    return { played, open };
  });
  check(scenes.played.join() === 'true,false,false', 'each scene plays with its own', scenes);
  check(scenes.open.join() === 'true,false', "an older scene doesn't take over the last one's", scenes);

  const panel = await page.evaluate(() => {
    const ui = UI.gothicUi;
    Object.assign(UI.bordersUi.kind, { value: 'gothic' }).dispatchEvent(new Event('change'));
    const hidden = ui.wordsRow.hidden;
    ui.text.click();
    ui.words.value = 'ash, bone';
    ui.words.dispatchEvent(new Event('change'));
    const g = Project.data.gothic;
    return {
      on: g.on,
      words: g.words,
      text: hidden && g.text && !ui.wordsRow.hidden,
      shown: !ui.fold.hidden,
    };
  });
  check(panel.on && panel.text && panel.words === 'ash, bone' && panel.shown, 'the panel sets it', panel);
  check(!errors.length, 'no errors', errors);
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
