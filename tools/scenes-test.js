/* Scenes test: each scene is its own copy, changed only by editing it while it is open in Scenes, and the
 * sequence only ever plays scenes (never the setup being edited). Replays mason's steps (a green scene over a
 * black & white one, removing the base bar, recolouring in the Scenes view) and the other ways a scene could
 * change by accident. Also the wall laid out as a cross of 7 and a Wall outline card drawn round it. Opens the app in headless Chromium; needs no clips.
 *
 * node tools/scenes-test.js (npm test runs it before the smoke test)
 */
const { chromium } = require('playwright');
const path = require('path');

const root = path.join(__dirname, '..');
const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const dialogs = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    dialog.accept();
  });
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.evaluate(() => localStorage.clear()); // a fresh project
  await page.reload();
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.scenesUi && Project.data);
  await page.evaluate(() => UI.setView('scenes'));

  /* What the sequence draws at `time` (as the Sequencer and the render play it, whichever view is open): the
     scene's name, its grid, and each cell's filter and source. */
  const at = (time) =>
    page.evaluate((time) => {
      const timeline = Project.data.timeline;
      const on = timeline.on;
      timeline.on = true;
      const made = Scenes.at(Project.data, time);
      timeline.on = on;
      return {
        name: made.sceneName,
        grid: `${made.cols}×${made.rows}`,
        filters: [...new Set(made.cells.map((cell) => Effects.filterFor(cell, made)))].join(','),
        cellFilters: made.cells.map((cell) => Effects.filterFor(cell, made)).join(','),
        sources: made.cells.map((cell) => (cell.source ? cell.source.id.split('-')[0] : '-')).join(','),
      };
    }, time);
  const scenes = () =>
    page.evaluate(() =>
      Project.data.scenes
        .map(
          (s) => `${s.name}:${s.data.cols}×${s.data.rows}:${s.data.look.filter}:${s.data.cells[0].source?.id}`
        )
        .join(' ')
    );
  const show = (n) => `${n.name} ${n.grid} ${n.filters} [${n.sources}]`;

  // 1. a black & white 3×3 scene "Mono", then a green 2×2 scene "Green" (on a grid of its own): + New scene twice (a copy, open), then
  //    the copy is made green; the edits go into Green only
  await page.evaluate(() => {
    const p = Project.data;
    const fill = (cols, rows, name, filter) => {
      p.cols = cols;
      p.rows = rows;
      Project.resizeCells(p);
      p.cells.forEach((cell, i) => (cell.source = { kind: 'clip', id: `${name}-${i}.mp4` }));
      p.look.filter = filter;
      Project.changed('look');
    };
    fill(3, 3, 'mono', 'bw');
    UI.newScene();
    p.scenes.at(-1).name = 'Mono';
    UI.newScene();
    p.scenes.at(-1).name = 'Green';
    UI.setOwnGrid(true);
    fill(2, 2, 'green', 'green');
  });
  check(
    (await scenes()) === 'Mono:3×3:bw:mono-0.mp4 Green:2×2:green:green-0.mp4',
    `edits go into the open scene (Green) and leave Mono alone (${await scenes()})`
  );

  // 2. the sequence: Mono on the base layer, Green over it on layer 2, both 0–4 s
  await page.evaluate(() => {
    const p = Project.data;
    const [mono, green] = p.scenes;
    UI.setView('sequencer');
    p.timeline.bars = [];
    UI.addSceneBar(mono.id, 0, 0);
    UI.selectedBar().length = 4;
    UI.addSceneBar(green.id, 1, 0);
    UI.selectedBar().length = 4;
    p.timeline.on = true;
    Project.changed('scenes');
  });
  let now = await at(1);
  check(
    now.grid === '2×2' && now.filters === 'green' && now.sources === 'green,green,green,green',
    `Green on layer 2 over Mono shows Green's own grid and green look (${show(now)})`
  );

  // 3. remove the base bar (Delete in the Sequencer removes the selected bar): Green still shows as saved
  await page.evaluate(() => {
    const p = Project.data;
    UI.seq.selected = p.timeline.bars.find((bar) => bar.layer === 0).id;
    Preview.selected = new Set([0, 1]);
    UI.emptySelectedCells();
  });
  now = await at(1);
  const bars = await page.evaluate(() => Project.data.timeline.bars.map((b) => b.layer).join());
  check(bars === '1', `Delete in the Sequencer removes the selected bar (layers left: ${bars})`);
  check(
    now.grid === '2×2' && now.filters === 'green' && now.sources === 'green,green,green,green',
    `with the base bar gone, Green still shows exactly as saved (${show(now)})`
  );
  check(
    (await scenes()) === 'Mono:3×3:bw:mono-0.mp4 Green:2×2:green:green-0.mp4',
    `Delete in the Sequencer emptied no scene's cells (${await scenes()})`
  );
  // where nothing plays, an empty grid, never the working setup (edited here with no scene open)
  await page.evaluate(() => {
    Project.data.openScene = null;
    const bar = Project.data.timeline.bars[0];
    bar.start = 2;
    bar.length = 2;
    Project.changed('scenes');
  });
  now = await at(1);
  check(
    now.name === 'gap' && /^[-,]+$/.test(now.sources),
    `a gap in the sequence shows nothing (${show(now)})`
  );
  const gapBefore = JSON.stringify(now);
  await page.evaluate(() => {
    Project.data.cells[0].source = { kind: 'clip', id: 'working-0.mp4' };
    Project.data.look.filter = 'red';
    Project.changed('look');
  });
  check(JSON.stringify(await at(1)) === gapBefore, 'editing the working setup does not show in a gap');
  await page.evaluate(() => {
    const bar = Project.data.timeline.bars[0];
    bar.start = 0;
    bar.length = 4;
    Project.changed('scenes');
  });

  // 4. back in Scenes, open Green and make it cyan: that is an edit of Green, so the sequence plays cyan; Mono
  //    and the scene bars stay as they were
  await page.evaluate(() => {
    UI.setView('scenes');
    UI.openScene(Project.data.scenes[1]);
    Project.data.look.filter = 'cyan';
    Project.changed('look');
  });
  now = await at(1);
  check(
    now.filters === 'cyan' && (await scenes()) === 'Mono:3×3:bw:mono-0.mp4 Green:2×2:cyan:green-0.mp4',
    `recolouring the open Green to cyan changes Green (and its bar) and nothing else (${show(now)})`
  );
  // opening Mono copies it in; Green keeps cyan, and edits now go into Mono only
  await page.evaluate(() => {
    UI.openScene(Project.data.scenes[0]);
    Project.data.look.filter = 'sepia';
    Project.changed('look');
    Project.data.look.filter = 'bw';
    Project.changed('look');
  });
  check(
    (await scenes()) === 'Mono:3×3:bw:mono-0.mp4 Green:2×2:cyan:green-0.mp4',
    `opening another scene leaves the one before as it was (${await scenes()})`
  );

  // 7. no shared objects: changing what the sequence drew, the working setup or one scene changes no other
  const shared = await page.evaluate(() => {
    const p = Project.data;
    const [mono, green] = p.scenes;
    const before = JSON.stringify(p.scenes);
    const drawn = Scenes.at(p, 1);
    drawn.cells[0].source = null;
    drawn.look.filter = 'invert';
    const objects = (data) => [
      data,
      data.cells,
      ...data.cells,
      data.look,
      data.frame,
      data.swaps,
      data.logos,
      data.mosh,
    ];
    const seen = new Set(objects(p));
    const overlap = [mono.data, green.data].some((data) => objects(data).some((o) => o && seen.has(o)));
    const cross = objects(mono.data).some((o) => o && objects(green.data).includes(o));
    return { untouched: JSON.stringify(p.scenes) === before, overlap, cross };
  });
  check(
    shared.untouched && !shared.overlap && !shared.cross,
    `scenes share no objects with the working setup, each other or the drawn copy (${JSON.stringify(shared)})`
  );
  now = await at(1);
  check(now.filters === 'cyan', `the sequence still plays Green as it was (${show(now)})`);

  // 8. a scene with matrix groups on a higher layer covers only its groups, and those cells keep its own look
  const groups = await page.evaluate(() => {
    const p = Project.data;
    const mono = p.scenes[0];
    const grouped = JSON.parse(JSON.stringify(mono));
    Object.assign(grouped, { id: 'grouped', name: 'Grouped' });
    grouped.data.look.filter = 'magenta';
    grouped.data.cells.forEach((cell, i) => {
      cell.matrix = i < 2 ? 'A' : '';
      cell.source = { kind: 'clip', id: `grouped-${i}.mp4` };
    });
    p.scenes.push(grouped);
    UI.setView('sequencer');
    p.timeline.bars = [];
    UI.addSceneBar(mono.id, 0, 0);
    UI.selectedBar().length = 4;
    UI.addSceneBar('grouped', 1, 0);
    UI.selectedBar().length = 4;
    Project.changed('scenes');
    return UI.selectedBar().claim;
  });
  now = await at(1);
  check(groups === 'groups', `a scene with matrix groups covers its groups by default (${groups})`);
  check(
    now.grid === '3×3' &&
      now.sources === 'grouped,grouped,mono,mono,mono,mono,mono,mono,mono' &&
      now.cellFilters === 'magenta,magenta,bw,bw,bw,bw,bw,bw,bw',
    `its cells keep its magenta look over Mono's black & white (${now.cellFilters})`
  );

  // 9. the whole thing survives a reload: what was saved is what plays
  const before = JSON.stringify(await at(1));
  await page.evaluate(() => Project.save());
  await page.waitForTimeout(300); // let the browser keep localStorage before the page goes
  await page.reload();
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.scenesUi && Project.data);
  const after = JSON.stringify(await at(1));
  check(after === before, `after a reload the sequence plays the same scenes (${before} / ${after})`);

  // 10. the wall laid out as a cross of 7 (no photo) and a Wall outline card drawn round it: one line round the
  // whole shape, just inside the glass, nothing where two screens meet
  const cross = await page.evaluate(() => {
    const wall = Wall.plan('cross', 9);
    const cells = Array.from({ length: 9 }, () => ({ matrix: '' }));
    const outline = Wall.outline(wall, Wall.outlineScreens(wall, cells));
    const { w, h } = Generator.size({ kind: 'outline', outline });
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    OutlineCard.draw(ctx, w, h, 0.25, { kind: 'outline', style: 'pulse', colour: '#00ff00', outline });
    const green = (u, v) => ctx.getImageData(Math.round(u * w), Math.round(v * h), 1, 1).data[1];
    const box = (s) => {
      const x0 = Math.min(...wall.screens.map((t) => t.x));
      const y0 = Math.min(...wall.screens.map((t) => t.y));
      const W = Math.max(...wall.screens.map((t) => t.x + t.w)) - x0;
      const H = Math.max(...wall.screens.map((t) => t.y + t.h)) - y0;
      return { u: (s.x - x0) / W, v: (s.y - y0) / H, w: s.w / W, h: s.h / H };
    };
    const [left, middle, below] = [1, 2, 4].map((i) => box(wall.screens[i]));
    return {
      cells: wall.screens.map((s) => s.cell).join(),
      corners: outline.loops.map((loop) => loop.length).join(),
      shape: Math.abs(w / h - outline.aspect) < 0.01,
      edge: green(left.u + left.w * 0.03, left.v + left.h / 2), // just inside the left arm's outer edge
      shared: green(middle.u + middle.w / 2, below.v), // where the middle screen meets the one below
      inside: green(middle.u + middle.w / 2, middle.v + middle.h / 2),
      // Infinity recedes towards the centre screen (the 3rd), and a flowing one ends where it starts
      hub:
        Math.abs(outline.centres[0][0] - (middle.u + middle.w / 2)) < 1e-6 &&
        Math.abs(outline.centres[0][1] - (middle.v + middle.h / 2)) < 1e-6,
      // Inset: every side of the cross moves in by the same distance; a big inset uses the shape up
      even: (() => {
        const [base] = OutlineCard.paths(outline, w, h, 0);
        const [inner] = OutlineCard.inset([base], 30, 30);
        let worst = 0;
        base.points.forEach(([ax, ay], i) => {
          const [bx, by] = base.points[(i + 1) % base.points.length];
          const [cx, cy] = inner.points[i];
          // distance from the inset corner's side to the original side, along the side's normal
          const d = Math.abs(ax === bx ? cx - ax : cy - ay);
          worst = Math.max(worst, Math.abs(d - 30));
        });
        return worst < 1e-6 && OutlineCard.inset([base], h, h) === null;
      })(),
      seam: (() => {
        const recipe = {
          steps: 'inset',
          offsetX: 3,
          chasers: 3,
          stagger: 100,
          seed: 5,
          style: 'chase',
          colour: '#00ff00',
          outline,
          copies: 8,
          gap: 20,
          fade: 20,
          flow: true,
        };
        const [a, b] = [0, 1].map((t) => {
          const c = new OffscreenCanvas(w, h);
          OutlineCard.draw(c.getContext('2d'), w, h, t, recipe);
          return c.getContext('2d').getImageData(0, 0, w, h).data;
        });
        let most = 0;
        for (let i = 0; i < a.length; i += 4) most = Math.max(most, Math.abs(a[i + 1] - b[i + 1]));
        return most;
      })(),
    };
  });
  check(
    cross.cells === '0,1,2,3,4,5,6',
    `the cross plan feeds its 7 screens from cells 1-7 (${cross.cells})`
  );
  check(
    cross.hub && cross.seam <= 2,
    `Infinity copies recede to the centre screen and a flowing loop is seamless (off by ${cross.seam})`
  );
  check(
    cross.even,
    `Inset steps keep the lines an even distance from the edge and stop when the shape runs out`
  );
  check(cross.corners === '12' && cross.shape, `its outline is one 12-corner loop, the card in its shape`);
  check(
    cross.edge > 120 && cross.shared < 30 && cross.inside < 30,
    `the outline card lights the outer glass edges only (edge ${cross.edge}, shared ${cross.shared}, inside ${cross.inside})`
  );

  // 11. wall clips: once a clip is tagged 'wall', a matrix group is one picture only while its lead plays one;
  // no other cell picks a wall clip, every cell plays its own, and Compositor.wallSplit spreads the lead's wall
  // layers (a wall clip coming in at 30% → spread at 30% over the others' own pictures)
  const walls = await page.evaluate(() => {
    const p = Project.data;
    p.timeline.on = false;
    p.cols = 3;
    p.rows = 3;
    Project.resizeCells(p);
    p.wall = Object.assign(Wall.defaults(), Wall.plan('cross', 9));
    const ids = ['a', 'b', 'c', 'w'].map((n) => `Fake/${n}.mp4`);
    for (const id of ids)
      Media.clips.set(id, {
        id,
        name: id,
        folderId: 'Fake',
        duration: 3,
        status: 'ready',
        width: 1280,
        height: 720,
      });
    p.bins.push({ id: 'binfake', name: 'Fake', colour: 'none', parent: '', clipIds: ids });
    p.wallClips['Fake/w.mp4'] = true;
    Object.assign(p.swaps, {
      on: true,
      every: 1.2,
      jitter: 0.3,
      when: 'random',
      transition: 0.4,
      blends: ['crossfade'],
    });
    p.cells.forEach((c, i) => {
      c.source = { kind: 'bin', id: 'binfake' };
      c.matrix = i < 7 ? 'A' : '';
    });
    Schedule.mediaChanged(); // (no Project.changed: the preview mustn't try to play the made-up clips)
    let lead = 0;
    let others = 0;
    for (let t = 0; t < 60; t += 0.1) {
      p.cells.forEach((c, i) => {
        const state = Schedule.at(c, t, p);
        const wall = state && state.layers.some((layer) => layer.wall);
        if (wall && i === 0) lead++;
        if (wall && i > 0) others++;
      });
    }
    const pic = (wall, alpha = 1) => ({ width: 16, height: 9, paint() {}, alpha, blend: 'crossfade', wall });
    const split = Compositor.wallSplit([pic(false), pic(true, 0.3)], 'test');
    const fourThree = Wall.plan('cross', 9, { fourThree: true });
    const s0 = fourThree.screens[0];
    const result = {
      mode: Matrix.wallMode(p),
      resting: Matrix.resting(p, Layout.compute(p)).size,
      lead,
      others,
      split: `${split.own.length}/${split.spread.length}/${split.spread[0].alpha}`,
      shape: Math.round(((s0.w * fourThree.aspect) / s0.h) * 1000) / 1000,
    };
    for (const id of ids) Media.clips.delete(id);
    p.cells.forEach((c) => (c.source = null));
    p.bins = p.bins.filter((bin) => bin.id !== 'binfake');
    p.wallClips = {};
    Schedule.mediaChanged();
    return result;
  });
  check(
    walls.mode && walls.resting === 0 && walls.lead > 0 && walls.others === 0,
    `with a wall clip, only the group's lead plays it and every cell plays its own (lead ${walls.lead}, others ${walls.others}, resting ${walls.resting})`
  );
  check(
    walls.split === '1/1/0.3',
    `a wall clip coming in spreads over the group at its own alpha (${walls.split})`
  );
  check(walls.shape === 1.333, `Lay out with 4:3 monitors makes 4:3 screens (${walls.shape})`);

  // 12. transition clips with effects (swaps.clipEffects): the clip comes in over the outgoing clip with one of
  // the other effects, plays alone, then the next clip comes in over it; off, the timeline is as it was
  const tclips = await page.evaluate(() => {
    const p = Project.data;
    const ids = ['a', 'b', 'c'].map((n) => `Fake/${n}.mp4`);
    const clip = (id, duration) =>
      Media.clips.set(id, {
        id,
        name: id,
        folderId: id.split('/')[0],
        duration,
        status: 'ready',
        width: 1280,
        height: 720,
      });
    for (const id of ids) clip(id, 5);
    clip('FakeT/t.mp4', 2);
    Media.folders.set('FakeT', { id: 'FakeT', name: 'FakeT', clipIds: ['FakeT/t.mp4'] });
    p.bins.push({ id: 'binfake', name: 'Fake', colour: 'none', parent: '', clipIds: ids });
    p.cells.forEach((c) => (c.source = { kind: 'bin', id: 'binfake' }));
    Object.assign(p.swaps, {
      on: true,
      every: 3,
      jitter: 0.2,
      when: 'random',
      transition: 0.5,
      blends: ['crossfade', 'channel', 'clip'],
      transitionFolder: 'FakeT',
      clipEffects: false,
    });
    Schedule.mediaChanged();
    const cell = p.cells[0];
    const run = () => {
      const seen = [];
      for (let t = 0; t < 120; t += 0.05) {
        const state = Schedule.at(cell, t, p);
        seen.push(
          state.layers
            .map((l) => `${l.key}${l.overlay ? '^' : ''}:${l.blend}:${Math.round(l.alpha * 10)}`)
            .join(' ')
        );
      }
      return seen;
    };
    const keys = (seen) =>
      seen.map((line) =>
        line
          .split(' ')
          .map((l) => l.split(':')[0].replace('^', ''))
          .join(' ')
      );
    const off = run();
    p.swaps.clipEffects = true;
    const on = run();
    // a transition clip as the top layer coming in (not an overlay), then alone, then under the next clip
    const clipIn = on.some((line) => /^s\d+:\S+ t\d+:(crossfade|channel):[1-9]$/.test(line));
    const alone = on.some((line) => /^t\d+:crossfade:10$/.test(line));
    const under = on.some((line) => /^t\d+:crossfade:10 s\d+:(crossfade|channel):[1-9]$/.test(line));
    // outside the transition clips, the same clips at the same moments as with the setting off
    let same = true;
    const [ko, kn] = [keys(off), keys(on)];
    for (let i = 0; i < ko.length; i++)
      if (!/t/.test(ko[i]) && !/t/.test(kn[i]) && ko[i] !== kn[i]) same = false;
    delete p.swaps.clipEffects;
    p.swaps.transitionFolder = '';
    p.swaps.blends = ['crossfade'];
    p.swaps.on = false;
    for (const id of [...ids, 'FakeT/t.mp4']) Media.clips.delete(id);
    Media.folders.delete('FakeT');
    p.cells.forEach((c) => (c.source = null));
    p.bins = p.bins.filter((bin) => bin.id !== 'binfake');
    Schedule.mediaChanged();
    return { clipIn, alone, under, same, overlays: off.some((line) => line.includes('^')) };
  });
  check(
    tclips.overlays && tclips.clipIn && tclips.alone && tclips.under && tclips.same,
    `transition clips come in and go out with the other effects, the rest of the timeline unchanged (${JSON.stringify(tclips)})`
  );

  // the New Year countdown: the time across screens 1–4, the year at midnight, flashes only near midnight
  // and the same every time, and the Overlays view on key 5
  const countdown = await page.evaluate(() => {
    const c = Object.assign(Countdown.defaults(), { at: '00:00', seed: 42, buildup: 10, hold: 10 });
    const midnight = new Date(2026, 11, 31, 0, 0, 0, 0).getTime() + Countdown.DAY; // 1 January 2027
    const at = (ms) => Countdown.state(c, midnight + ms);
    const texts = (ms) => Countdown.texts(c, at(ms)).join(':');
    const flashes = (from, to) => {
      let n = 0;
      for (let ms = from; ms < to; ms += Countdown.SLOT) n += Countdown.glitchAt(c, at(ms), 0) ? 1 : 0;
      return n;
    };
    const left = texts(-3661230);
    const tick = Countdown.glitchAt(c, at(-4950));
    const project = Project.normalise(JSON.parse(JSON.stringify(Project.data)));
    project.countdown.lead = 5;
    Countdown.live = false;
    const clock = Countdown.clockAt(project, 5) - Countdown.nextMidnight(Date.now(), project.countdown.at);
    return {
      before: texts(-1230),
      tick: tick && TRANSITIONS[tick.name] && tick.amount > 0 && tick.amount < 1,
      after: texts(500),
      back: texts(10 * 60000 + 1000).slice(0, 5),
      left,
      quiet: flashes(-30 * 60000, -20 * 60000),
      early: flashes(-9 * 60000, -8 * 60000),
      late: flashes(-60000, 0),
      same: flashes(-60000, 0) === flashes(-60000, 0),
      clock,
      cells: Countdown.cells(project).join(),
      views: Object.keys(UI.VIEWS.scenes.tabs)[2],
      // appearing: never before the build-up, about half the time halfway, nearly always at the end, the year always
      shown: [-11 * 60000, -5 * 60000, -10000, 500].map((from) => {
        let n = 0;
        for (let k = 0; k < 200; k++) n += Countdown.visible(c, at(from + k * Countdown.STRETCH), 0) ? 1 : 0;
        return n / 200;
      }),
      wide: JSON.stringify(Countdown.fourThree({ x: 0, y: 0, w: 1920, h: 1080 })),
      year: Countdown.newYear(new Date(2026, 11, 21).getTime()),
    };
  });
  check(
    countdown.before === '00:00:01:23' &&
      countdown.tick &&
      countdown.after === '2:0:2:7' &&
      countdown.back === '23:49' &&
      countdown.left === '01:01:01:23' &&
      countdown.quiet === 0 &&
      countdown.early < countdown.late &&
      countdown.same &&
      Math.abs(countdown.clock) < 1 &&
      countdown.cells === '0,1,2,3' &&
      countdown.views === 'overlays' &&
      countdown.shown[0] === 0 &&
      countdown.shown[1] > 0.3 &&
      countdown.shown[1] < 0.7 &&
      countdown.shown[2] > 0.9 &&
      countdown.shown[3] === 1 &&
      countdown.wide === '{"x":240,"y":0,"w":1440,"h":1080}' &&
      countdown.year === '2027',
    `the countdown shows the time left on screens 1–4, the year at midnight, and glitches more and more near midnight (${JSON.stringify(countdown)})`
  );

  // midnight (newyear.js): to black, the year strobing in static no faster than set, fireworks behind it, the clips
  // back; the same picture for the same moment whatever was drawn before, on every screen or only 1–4
  const party = await page.evaluate(() => {
    const project = Project.normalise(JSON.parse(JSON.stringify(Project.data)));
    const c = Object.assign(project.countdown, NewYear.defaults(), { on: true, clock: 'timeline', lead: 0 });
    Object.assign(c, { seed: 42, hold: 0.5, year: '2027', appear: true });
    const layout = Layout.compute(project);
    const base = new OffscreenCanvas(480, 270);
    const b = base.getContext('2d');
    b.fillStyle = '#336699';
    b.fillRect(0, 0, 480, 270);
    const canvas = new OffscreenCanvas(480, 270);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const k = 480 / project.width;
    // → what's on screens 1–4 (`year`) and the others: their brightest pixel, and a hash of it all
    const draw = (time) => {
      ctx.setTransform(k, 0, 0, k, 0, 0);
      Compositor.finish(ctx, base, k, project, layout, time, Mosh.state());
      const read = (rect) =>
        ctx.getImageData(rect.x * k + 1, rect.y * k + 1, rect.w * k - 2, rect.h * k - 2).data;
      const top = (rects) =>
        Math.max(...rects.map((rect) => read(rect).reduce((a, v, i) => (i % 4 < 3 && v > a ? v : a), 0)));
      const all = ctx.getImageData(0, 0, 480, 270).data;
      let hash = 0;
      for (let i = 0; i < all.length; i++) hash = (hash * 31 + all[i]) | 0;
      return {
        year: top(layout.rects.slice(0, 4)),
        others: top(layout.rects.slice(4).filter(Boolean)),
        hash,
      };
    };
    const names = [0.5, 2.5, 30, 71, 73].map((t) => (NewYear.phase(c, t * 1000) || { name: 'over' }).name);
    const times = [0.7, 2.1, 14, 40, 66, 71];
    const first = times.map((t) => draw(t).hash);
    const again = [...times]
      .reverse()
      .map((t) => draw(t).hash)
      .reverse();
    let flashes = 0; // turned on in any one second of the strobe, at most
    for (let from = 0; from <= 7000; from += 50) {
      let n = 0;
      for (let t = from; t < from + 1000; t += 5) if (NewYear.lit(c, t + 5) && !NewYear.lit(c, t)) n++;
      flashes = Math.max(flashes, n);
    }
    const [lit, dark, sky, after] = [draw(2.1), draw(2.2), draw(66), draw(80)];
    c.partyAll = false;
    const apart = draw(2.2);
    c.sparks = 'x';
    const odd = NewYear.colours(c).length;
    c.party = false;
    const off = [
      NewYear.length(c),
      NewYear.phase(c, 500),
      Countdown.state(c, Countdown.anchor.ms + 40000).since,
    ];
    return {
      names: names.join(),
      same: first.join() === again.join() && new Set(first).size === times.length,
      flashes,
      lit: lit.year > 200 && lit.others === 0,
      dark: dark.year === 0 && dark.others === 0,
      sky: sky.year > 200 && sky.others > 100,
      after: after.others === 153,
      apart: apart.year === 0 && apart.others === 153,
      odd,
      off: off.join(),
    };
  });
  check(
    party.names === 'out,strobe,fireworks,fade,over' &&
      party.same &&
      party.flashes === 3 &&
      party.lit &&
      party.dark &&
      party.sky &&
      party.after &&
      party.apart &&
      party.odd === 8 &&
      party.off === '0,,-1',
    `midnight: to black, the year strobing 3 times a second, fireworks, then the clips again (${JSON.stringify(party)})`
  );

  // the Overlays tab: the countdown's fold is open at first and its head says on / off; a browser that was last in
  // the view under its old name (Live) comes back to it, and folding is remembered
  const overlays = await page.evaluate(() => {
    const was = [UI.view, Chrome.state];
    UI.setView('overlays');
    UI.setOverlays('data');
    const fold = document.querySelector('#overlays .fold[data-key="countdown"]');
    const controls = UI.countdownUi;
    const out = { open: controls.on.offsetParent !== null };
    controls.on.click();
    out.on = [Project.data.countdown.on, controls.meta.textContent].join();
    controls.on.click();
    out.off = [Project.data.countdown.on, controls.meta.textContent].join();
    fold.querySelector('.fold-head').click();
    out.folded = controls.on.offsetParent === null && Chrome.state.collapsed.includes('countdown');
    fold.querySelector('.fold-head').click();
    out.back = controls.on.offsetParent !== null && !Chrome.state.collapsed.includes('countdown');
    const saved = localStorage.getItem(Chrome.KEY);
    localStorage.setItem(Chrome.KEY, JSON.stringify({ view: 'live' }));
    Chrome.load();
    out.renamed = Chrome.state.view;
    localStorage.setItem(Chrome.KEY, saved);
    Chrome.state = was[1];
    UI.setView(was[0]);
    return out;
  });
  check(
    overlays.open &&
      overlays.on === 'true,on' &&
      overlays.off === 'false,off' &&
      overlays.folded &&
      overlays.back &&
      overlays.renamed === 'overlays',
    `Scenes' Overlays tab lists the countdown, and stands in for the old Live view (${JSON.stringify(overlays)})`
  );

  /* The wall clips are worked out once per project copy: the sequence draws from its scene copy while the panels
     read the working setup, and taking turns must not work them out again (it bumped the swap timelines' cache
     key, so every cell's timeline was made again from 0 on each frame and the preview crawled). */
  const wallCache = await page.evaluate(() => {
    Project.data.wallClips = { 'Clips/a.mp4': true };
    Project.changed('bins', { apart: true });
    const timeline = Project.data.timeline;
    const on = timeline.on;
    timeline.on = true;
    const copy = Scenes.at(Project.data, 0.5);
    timeline.on = on;
    const first = [Media.wallIds(Project.data), Media.wallIds(copy)];
    for (let i = 0; i < 50; i++) Media.wallIds(i % 2 ? copy : Project.data);
    const again = [Media.wallIds(Project.data), Media.wallIds(copy)];
    const result = {
      copied: copy !== Project.data && copy.wallClips !== Project.data.wallClips,
      kept: first[0] === again[0] && first[1] === again[1],
      sameKey: first[0].key === first[1].key,
    };
    Project.data.wallClips = {};
    Project.changed('bins', { apart: true });
    return result;
  });
  check(
    wallCache.copied && wallCache.kept && wallCache.sameKey,
    `wall clips are worked out once per project copy, with one cache key for the same clips (${JSON.stringify(wallCache)})`
  );

  /* A project saved before a reaction was added opens with that reaction at its default (mason's older project
     lacked one, the Audio panel threw while the app started, and the proxy maker never started). */
  const oldAudio = await page.evaluate(() => {
    const saved = JSON.parse(JSON.stringify(Project.data));
    delete saved.audio.react.invert;
    saved.audio.react.pulse = { amount: 0.4, input: 'bass' };
    const opened = Project.normalise(saved);
    return {
      filled: JSON.stringify(opened.audio.react.invert),
      kept: JSON.stringify(opened.audio.react.pulse),
      apart: opened.audio.react !== Project.audioDefaults().react,
    };
  });
  check(
    oldAudio.filled === '{"amount":0,"input":"beat"}' &&
      oldAudio.kept === '{"amount":0.4,"input":"bass"}' &&
      oldAudio.apart,
    `an older project gets the reactions added since, keeping its own (${JSON.stringify(oldAudio)})`
  );

  /* The ruler looks as it does in Scenes in every view that has it, coming from the Sequencer (which leaves the
     sequence playing) or from any other. */
  const rulers = await page.evaluate(async () => {
    const p = Project.data;
    UI.setView('sequencer');
    if (!Scenes.bars(p).length) UI.addSceneBar(p.scenes[0].id, 0, 0);
    p.range = { ...p.range, on: false };
    Project.changed('scenes');
    // (a moment for the ruler to be drawn at its new size)
    const picture = async (from, to) => {
      UI.setView(from);
      UI.setView(to);
      await new Promise((resolve) => setTimeout(resolve, 60));
      const { width, height } = $('#ruler').getBoundingClientRect();
      return `${width}×${height} ${UI.rulerCanvas.toDataURL()}`;
    };
    const scenes = await picture('library', 'scenes');
    const same = [];
    const wrong = [];
    const views = Object.keys(UI.VIEWS).filter((key) => {
      UI.setView(key);
      return key !== 'sequencer' && $('#ruler').getBoundingClientRect().height > 0;
    });
    for (const from of Object.keys(UI.VIEWS))
      for (const to of views)
        if (from !== to) ((await picture(from, to)) === scenes ? same : wrong).push(`${from} → ${to}`);
    UI.setView('sequencer');
    UI.setView('cameras');
    return { same: same.length, wrong, views, playing: Scenes.on(Project.data) };
  });
  check(
    rulers.views.length >= 3 && rulers.playing && !rulers.wrong.length,
    `the ruler is the same in ${rulers.views.join(', ')} (${rulers.same} ways there; wrong: ${rulers.wrong.join(', ') || 'none'})`
  );

  check(!errors.length, `no page errors (${errors.join(' | ')})`);
  // one grid for all scenes: what Composition sets is what every scene plays and opens on, but for one with its own;
  // cells that don't fit come back when it grows again, and a project from before this goes by its open scene
  const grids = await page.evaluate(() => {
    const id = (s) => ({ kind: 'clip', id: s });
    const made = Project.normalise({ ...Project.defaults(), cols: 4, rows: 4 });
    made.cells.forEach((cell, i) => (cell.source = id(`a${i}`)));
    const other = JSON.parse(JSON.stringify(made));
    other.cells.forEach((cell, i) => (cell.source = id(`b${i}`)));
    made.scenes = [
      { id: 'a', name: 'A', data: Scenes.snapshot(made) },
      { id: 'b', name: 'B', data: Scenes.snapshot(other) },
      {
        id: 'c',
        name: 'C',
        data: { ...Scenes.snapshot(other), ownGrid: true, cols: 2, rows: 1, cells: other.cells.slice(0, 2) },
      },
    ];
    made.openScene = 'a';
    made.timeline.bars = ['a', 'b', 'c'].map((scene, i) => ({ id: scene, kind: 'scene', layer: 0, scene, start: i * 10, length: 10, claim: 'all' })); // prettier-ignore
    Project.replace(JSON.parse(JSON.stringify(made)));
    const p = () => Project.data;
    const plays = () => {
      p().timeline.on = true;
      Scenes.stamp++;
      const out = [5, 15, 25].map((t) => {
        const now = Scenes.at(p(), t);
        return `${now.cols}×${now.rows}:${now.cells.length}:${now.cells.at(-1).source?.id}`;
      });
      p().timeline.on = false;
      return out.join(' ');
    };
    const out = { before: plays() };
    UI.setGrid(3, 3);
    out.small = plays();
    UI.openScene(p().scenes[1]);
    out.opened = `${p().cols}×${p().rows}:${p().cells.length}`;
    p().look.grain = 0.5;
    Project.changed('look');
    UI.openScene(p().scenes[2]);
    out.own = `${p().cols}×${p().rows}`;
    UI.setGrid(1, 1);
    UI.openScene(p().scenes[0]);
    out.back = plays();
    UI.setGrid(4, 4);
    out.again = plays();
    UI.openScene(p().scenes[2]);
    UI.setOwnGrid(false);
    out.shared = `${p().cols}×${p().rows}`;
    // the same from an older file: every scene 4×4 but the open one
    const older = JSON.parse(JSON.stringify(made));
    delete older.composition;
    Object.assign(older, { cols: 3, rows: 3, cells: older.cells.slice(0, 9), openScene: 'a' });
    Project.replace(JSON.parse(JSON.stringify(older)));
    out.older = plays();
    delete older.composition;
    Object.assign(older, { openScene: null });
    Project.replace(JSON.parse(JSON.stringify(older)));
    out.loose = plays();
    return out;
  });
  check(
    grids.before === '4×4:16:a15 4×4:16:b15 2×1:2:b1' &&
      grids.small === '3×3:9:a8 3×3:9:b8 2×1:2:b1' &&
      grids.opened === '3×3:9' &&
      grids.own === '2×1' &&
      grids.back === '3×3:9:a8 3×3:9:b8 1×1:1:b0' &&
      grids.again === '4×4:16:a15 4×4:16:b15 1×1:1:b0' &&
      grids.shared === '4×4' &&
      grids.older === '3×3:9:a8 3×3:9:b8 2×1:2:b1' &&
      grids.loose === '4×4:16:a15 4×4:16:b15 2×1:2:b1',
    `the grid set in Composition is every scene's, but one with its own (${JSON.stringify(grids)})`
  );

  // a random bar that takes the whole picture with scenes: each in its turn, as often as it says, with the Change
  const whole = await page.evaluate(() => {
    const p = () => Project.data;
    const data = (id, n) => ({
      ...Scenes.snapshot(p()),
      cols: 2,
      rows: 2,
      ownGrid: false,
      cells: Array.from({ length: 4 }, () => ({ ...newCell(), source: { kind: 'clip', id } })),
      look: { ...p().look, grain: n },
    });
    UI.setGrid(2, 2);
    p().scenes = ['base', 'x', 'y', 'z'].map((id, n) => ({ id, name: `T: ${id}`, data: data(id, n / 10) }));
    p().openScene = null;
    const rule = { ...Scenes.ruleDefaults(), takes: 'scenes', scenes: ['x', 'y', 'z'], every: [20, 30], last: [10, 10], chance: 100 }; // prettier-ignore
    const bar = { id: 'r', kind: 'random', layer: 1, start: 0, length: 300, rule };
    Object.assign(p().timeline, { on: true, layers: 2, seed: 5, transition: 'glitch', length: 1 });
    p().timeline.bars = [{ id: 'b', kind: 'scene', scene: 'base', layer: 0, start: 0, length: 300, claim: 'all' }, bar]; // prettier-ignore
    p().playback = 'show';
    Project.changed('all');
    const events = Scenes.events(p(), p().timeline.bars[1], 0, 4);
    const at = (t) => Scenes.at(p(), t);
    const middle = events.map((e) => at(e.start + 5));
    const change = (t) => (Scenes.transitionAt(at(t), t) || { amount: -1 }).amount;
    const out = {
      count: events.length,
      gaps: events.slice(1).map((e, i) => e.start - events[i].end),
      right: middle.every((d, i) => d.cells.every((c) => c.source.id === events[i].scene) && d.sceneName.endsWith(events[i].scene)), // prettier-ignore
      looks: middle.every((d, i) => d.look.grain === { x: 0.1, y: 0.2, z: 0.3 }[events[i].scene]),
      turns: events.every((e, i) => i < 3 || e.scene === events[i - 3].scene) && new Set(events.slice(0, 3).map((e) => e.scene)).size === 3, // prettier-ignore
      between: at(events[0].end + 5).cells[0].source.id,
      changes: [change(events[1].start), change(events[1].end), change(events[1].start + 5)],
      second: JSON.stringify(Scenes.events(p(), p().timeline.bars[1], 1, 4).map((e) => e.start)) !== JSON.stringify(events.map((e) => e.start)), // prettier-ignore
      cells: JSON.stringify(Scenes.events(p(), p().timeline.bars[1], 0, 16)) === JSON.stringify(events),
    };
    const second = JSON.parse(JSON.stringify(bar));
    Object.assign(second, { id: 'r2', layer: 2 });
    second.rule.salt = 3;
    p().timeline.bars.push(second);
    Project.changed('scenes');
    const both = [1, 2].flatMap((n) => Scenes.events(p(), p().timeline.bars[n], 0, 4)).sort((a, b) => a.start - b.start); // prettier-ignore
    out.apart = both.length > events.length + 3 && both.every((e, i) => !i || e.start - both[i - 1].end >= Scenes.APART - 1e-6); // prettier-ignore
    p().timeline.bars.pop();
    Project.changed('scenes');
    UI.setView('sequencer');
    UI.seq.selected = 'r';
    UI.refreshSequencer();
    out.panel = [...document.querySelectorAll('#bar .row')].map((row) => row.textContent.trim()).join('|');
    out.bar = document.querySelector('.seq-bar.random b').textContent;
    p().scenes = p().scenes.filter((scene) => scene.id !== 'y');
    Project.changed('scenes');
    out.deleted = Scenes.events(p(), p().timeline.bars[1], 0, 4).every((e) => e.scene !== 'y');
    p().timeline.bars[1].rule.scenes = [];
    Project.changed('scenes');
    out.none = Scenes.playing(p(), events[0].start + 1, 0).over.length;
    return out;
  });
  check(
    whole.count > 5 && whole.gaps.every((gap) => gap >= 20 && gap <= 30) && whole.right && whole.looks && whole.turns && whole.between === 'base' && whole.second && whole.cells, // prettier-ignore
    `takeovers by scenes: the whole picture, each scene in its turn, as often as set (${JSON.stringify(whole)})`
  );
  check(
    whole.changes[0] === 0.5 && whole.changes[1] === 0.5 && whole.changes[2] === -1,
    'they come and go with the Change'
  );
  check(whole.apart, 'two bars of them never cover each other');
  check(
    whole.panel.includes('T: x') && whole.panel.includes('Every') && !whole.panel.includes('Source') && whole.bar === 'Takeover: T' && whole.deleted && whole.none === 0, // prettier-ignore
    'their panel, a deleted scene, and none ticked'
  );

  await browser.close();
  console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
