/* clipshow-test.js: Clip and Show (Project.data.playback) and what live sources do at the loop point (GenLoop), no clips.
 *
 *   node tools/clipshow-test.js
 *
 * A Show: the time counts on past the length, a track and its beats play over and over, swaps go on (and keep little)
 * after ten hours, live sources are as lively then as at the start, a still is of the Show, a render of the Clip. A Clip:
 * what fits ends where it began, a transition starts from what follows the end, older projects do as they did. The bar
 * stays on one line.
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (name, ok, more = '') => {
  if (!ok) failed++;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${name}${ok || more === '' ? '' : ` (${typeof more === 'string' ? more : JSON.stringify(more)})`}`
  );
};

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (error) => check('no errors on the page', false, String(error)));
  await page.goto(`file://${path.join(__dirname, '..', 'index.html')}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveUi && Project.data);
  await page.evaluate(() => {
    // a recipe, a project with it in its first cell, and that cell's picture
    window.recipe = (look, more = {}) =>
      Generators.normalise([
        { ...Generators.defaults(), ...GEN_LOOK_BASE, ...look, id: 'g', seed: 300, vary: 'offset', ...more },
      ])[0];
    window.project = (gen, more = {}) => {
      const project = JSON.parse(JSON.stringify(Project.data));
      Object.assign(project, { generators: [gen], exportDuration: 30, loop: { on: true, blend: 1 } }, more);
      Object.assign(project.cells[0], { source: { kind: 'gen', id: gen.id }, seed: 5 });
      return project;
    };
    const canvas = new OffscreenCanvas(240, 135);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    window.picture = (project, time) => {
      Generators.drawCell(ctx, { x: 0, y: 0, w: 240, h: 135 }, project.cells[0], 0, project, time);
      return ctx.getImageData(0, 0, 240, 135).data;
    };
    window.apart = (a, b) => {
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
      return sum / a.length;
    };
    // how much changes from one frame to the next (the middle of a few)
    window.moving = (project, time) => {
      const all = [0, 1, 2, 3, 4].map((k) =>
        apart(picture(project, time + k / 30), picture(project, time + (k + 1) / 30))
      );
      return all.sort((a, b) => a - b)[2];
    };
  });

  /* ── the time ── */
  const time = await page.evaluate(() => {
    const run = (from, seconds) => {
      Clock.time = from;
      Clock.playing = true;
      Clock.lastTick = 0;
      for (let now = 100; now <= seconds * 1000 + 1; now += 100) Clock.tick(now);
      Clock.playing = false;
      return Clock.time;
    };
    const out = { start: Project.data.playback, clip: run(29, 2) };
    $('#playback').click();
    out.show = run(29, 2);
    out.mode = Project.data.playback;
    out.length = UI.lengthLabel.textContent;
    out.end = UI.frameTime(Infinity) === Clock.time;
    Clock.time = 36125;
    out.window = UI.rulerWindow();
    out.marked = (UI.markRange('in'), Project.data.range.on);
    return out;
  });
  check('a project opens as a Clip', time.start === 'clip', time);
  check('a Clip starts again at its end', Math.abs(time.clip - 1) < 0.01, time.clip);
  check('a Show counts on', time.mode === 'show' && Math.abs(time.show - 31) < 0.01, time);
  check(
    'its ruler has the minute it is in',
    time.window.start === 36120 && time.window.length === 60,
    time.window
  );
  check('I marks no range in it, End stays', !time.marked && time.end);
  const back = await page.evaluate(async () => {
    const said = UI.lengthLabel.textContent;
    $('#playback').click();
    const time = Clock.time;
    Project.undo();
    const undone = Project.data.playback;
    Project.data.playback = 'clip';
    return { said, time, undone, saved: Project.normalise({ ...Project.data, playback: 'show' }).playback };
  });
  check('back in a Clip the time is one of its own', Math.abs(back.time - (36125 % 30)) < 0.01, back.time);
  check('the choice is saved and can be undone', back.undone === 'show' && back.saved === 'show', back);

  /* ── the sound ── */
  const sound = await page.evaluate(async () => {
    const out = {};
    const show = { ...Project.data, playback: 'show' };
    const beatsAt = (project, time) => {
      Clock.time = time;
      return Sound.lastBeat(project, time);
    };
    show.audio = { ...show.audio, on: true, input: 'bpm', bpm: 120, beatSource: 'grid', downbeat: 0 };
    out.grid = beatsAt(show, 36000.1);
    out.count = Sound.countAt(show, 36001.1).position;
    out.cost = (() => {
      const from = performance.now();
      for (let i = 0; i < 2000; i++) Sound.values(show, 36000 + i / 30);
      return performance.now() - from;
    })();
    await TestTracks.load(Object.keys(TEST_TRACKS)[0]);
    const track = { ...Project.data, playback: 'show' };
    const long = Sound.analysis.duration;
    Object.assign(out, { long });
    const near = (a, b) => Math.abs(a - b) < 0.011;
    const at = (time) => Sound.values(track, time);
    const once = beatsAt(track, 5.03);
    const later = beatsAt(track, 5.03 + long * 40);
    out.beats = near(5.03 - once.time, 5.03 + long * 40 - later.time);
    out.counts = Sound.countAt(track, 5.03).position === Sound.countAt(track, 5.03 + long * 40).position;
    out.values = near(at(7.005).bass, at(7.005 + long * 40).bass) && at(7.005 + long * 40).level > 0;
    out.clip = Sound.values({ ...track, playback: 'clip' }, long + 7).level === 0;
    track.playback = 'show';
    const hits = Sound.lastHit(track, 9 + long * 40, 'bass');
    out.hits = !!hits && 9 + long * 40 - hits.time < 4;
    Sound.unload ? Sound.unload() : (Sound.analysis = null);
    Project.data.audio.on = false;
    Clock.time = 0;
    return out;
  });
  check(
    'beats after ten hours',
    sound.grid && Math.abs(sound.grid.time - 36000) < 0.01 && sound.count === 2,
    sound
  );
  check('and they cost nothing', sound.cost < 200, sound.cost);
  check(
    'a track plays over and over, its beats and count too',
    sound.beats && sound.counts && sound.values && sound.hits,
    sound
  );
  check('in a Clip it plays once, as before', sound.clip);

  /* ── swaps ── */
  const swaps = await page.evaluate(() => {
    const ids = [3, 5, 8, 13].map((duration, i) => {
      const id = `fake/${i}.mp4`;
      Media.clips.set(id, {
        id,
        name: id,
        status: 'ready',
        duration,
        fps: 30,
        width: 64,
        height: 36,
        folderId: 'fake',
        order: i,
      });
      return id;
    });
    Schedule.mediaChanged();
    const clip = JSON.parse(JSON.stringify(Project.data));
    Object.assign(clip.swaps, {
      on: true,
      pool: 'library',
      every: 0.7,
      jitter: 0.5,
      transition: 0.2,
      when: 'random',
      together: true,
    });
    clip.cells.forEach((cell, i) => (cell.source = { kind: 'clip', id: ids[i % 4] }));
    const show = { ...clip, playback: 'show' };
    const say = (project, time, i = 0) =>
      JSON.stringify(
        Schedule.at(project.cells[i], time, project).layers.map(({ key, clip, time }) => [key, clip.id, time])
      );
    const out = { same: true, together: true, most: 0 };
    for (let t = 0; t < 300; t += 7.3) out.same &&= say(clip, t) === say(show, t);
    for (let t = 300; t < 36000; t += 3) Schedule.at(show.cells[0], t, show);
    for (const line of Schedule.swapCache.values()) out.most = Math.max(out.most, line.segments.length);
    const from = performance.now();
    // (another cell begins only now, the others cut with it)
    for (let t = 36000; t < 36060; t += 1.1) {
      const [a, b] = [0, 5].map((i) => Schedule.lastSwap(show.cells[i], t, show).time);
      out.together &&= Math.abs(a - b) < 1e-6 && t - a < 3;
    }
    out.join = performance.now() - from;
    // a setting changed after ten hours starts from there
    const other = { ...show, swaps: { ...show.swaps, every: 0.8 } };
    const then = performance.now();
    for (const cell of other.cells) Schedule.at(cell, 36060, other);
    out.edit = performance.now() - then;
    out.back = say(show, 12) === say(clip, 12);
    for (const id of ids) Media.clips.delete(id);
    Schedule.mediaChanged();
    return out;
  });
  check('swaps are those of the Clip to begin with', swaps.same);
  check('after ten hours only the latest are kept', swaps.most < 1000, swaps.most);
  check('All cells at once still cut together', swaps.together);
  check('a change after ten hours is quick', swaps.edit < 150, swaps.edit);
  check('and going back to the start shows the same again', swaps.back);

  /* ── live sources in a long show ── */
  const tired = await page.evaluate(async () => {
    const out = [];
    const looks = [
      ...['static', 'blocks', 'vhs', 'smear', 'tear', 'interlace', 'stretch', 'noise'].map((pattern) => ({ style: 'ascii', pattern, pattern2: 'none' })), // prettier-ignore
      { style: 'lines', line: 'topo' },
      { style: 'forms', form: 'blobs' },
      { style: 'dots', dots: 'barcode' },
      { style: 'vectors', vector: 'rings' },
      { style: 'maps', map: 'contour', play: 'scroll' },
      { style: 'maps', map: 'contour', play: 'survey' },
    ];
    for (const look of looks) {
      const show = project(recipe(look), { playback: 'show' });
      await Generators.settle(show);
      const fresh = Math.max(moving(show, 10), moving(show, 21));
      const late = Math.max(moving(show, 36000), moving(show, 36011));
      if (late < fresh * 0.4) out.push([Object.values(look).join(' '), fresh, late]);
    }
    return out;
  });
  check('live sources are as lively after ten hours', !tired.length, tired);
  const fold = await page.evaluate(() => {
    const show = project(recipe({ style: 'lines', line: 'topo' }), { playback: 'show' });
    // (the first time its own time goes back: somewhere in the second hour)
    let worst = 0;
    const usual = moving(show, 100);
    const own = show.cells[0];
    const first = 7200 * (1 - 0.25 * seededRandom(Number(own.seed) * 3 + 77)()) - (own.offset || 0);
    for (let k = -3; k < 95; k += 3)
      worst = Math.max(worst, apart(picture(show, first + k / 30), picture(show, first + (k + 1) / 30)));
    return [worst, usual];
  });
  check('and go back to their start without a jump', fold[0] < fold[1] * 3 + 1, fold);

  /* ── the loop point ── */
  const seams = await page.evaluate(async () => {
    const out = { fit: [], over: [], ways: {} };
    const fits = [
      { style: 'ascii', pattern: 'plasma', pattern2: 'none' },
      { style: 'ascii', pattern: 'waves', pattern2: 'noise' },
      { style: 'lines', line: 'terrain' },
      { style: 'lines', line: 'moire' },
      { style: 'forms', form: 'twist' },
      { style: 'forms', form: 'city' },
      { style: 'dots', dots: 'halftone' },
      { style: 'vectors', vector: 'network' },
      { style: 'maps', map: 'contour', play: 'survey' },
      { style: 'maps', map: 'slices', play: 'survey' },
      { style: 'maps', map: 'contour', play: 'seek' },
    ];
    for (const look of fits) {
      const clip = project(recipe(look));
      await Generators.settle(clip);
      const name = Object.values(look).join(' ');
      out.ways[name] = GenLoop.way(clip.generators[0], clip);
      const seam = apart(picture(clip, 30 - 1 / 30), picture(clip, 0));
      const usual = Math.max(moving(clip, 0), moving(clip, 15), moving(clip, 29.8));
      // (what a cut does)
      const cut = project(recipe(look, { atLoop: 'cut' }));
      const jump = apart(picture(cut, 30 - 1 / 30), picture(cut, 0));
      if (seam > usual * 2 + 0.6) out.fit.push([name, seam, usual, jump]);
    }
    for (const effect of ['crossfade', 'glitch', 'screen']) {
      const look = { style: 'maps', map: 'contour', play: 'scroll' };
      const clip = project(recipe(look, { loopEffect: effect }));
      const plain = project(recipe(look), { loop: { on: false, blend: 1 } });
      await Generators.settle(clip);
      out.ways.scroll = GenLoop.way(clip.generators[0], clip);
      const start = [
        apart(picture(clip, 0), picture(plain, 30)),
        apart(picture(plain, 0), picture(plain, 30)),
      ];
      const after = apart(picture(clip, 1.01), picture(plain, 1.01));
      if (start[0] > start[1] * 0.4 || after > 0.01) out.over.push([effect, start, after]);
    }
    const clip = project(recipe({ style: 'ascii', pattern: 'plasma', pattern2: 'none' }), {
      loop: { on: false, blend: 1 },
    });
    const loop = project(recipe({ style: 'ascii', pattern: 'plasma', pattern2: 'none' }, { atLoop: 'cut' }));
    out.off =
      apart(picture(clip, 0), picture(loop, 0)) === 0 && apart(picture(clip, 29), picture(loop, 29)) === 0;
    return out;
  });
  check('what fits ends where it began', !seams.fit.length, seams.fit);
  check('Auto: these fit, an endless scroll has a transition', Object.entries(seams.ways).every(([name, way]) => way === (name === 'scroll' ? 'transition' : 'fit')), seams.ways); // prettier-ignore
  check('a transition starts from what follows the end', !seams.over.length, seams.over);
  check('with Seamless loop off it cuts', seams.off);
  const older = await page.evaluate(() => {
    const gen = { ...Generators.defaults(), id: 'x', name: 'x' };
    delete gen.atLoop;
    delete gen.loopEffect;
    const open = (on) => {
      const data = JSON.parse(JSON.stringify(Project.data));
      delete data.playback;
      const made = Project.normalise({ ...data, generators: [{ ...gen }], loop: { on, blend: 1 } });
      return [made.playback, made.generators[0].atLoop, made.generators[0].loopEffect].join();
    };
    return [open(true), open(false)];
  });
  check('an older project that looped crossfades as it did', older[0] === 'clip,transition,crossfade', older);
  check('one that did not has Auto', older[1].startsWith('clip,auto'), older);

  /* ── a still, a render ── */
  const still = await page.evaluate(async () => {
    const gen = recipe({ style: 'vectors', vector: 'rings' });
    Project.data.generators = [gen];
    Project.data.cells.forEach((cell) => (cell.source = { kind: 'gen', id: 'g' }));
    Project.data.playback = 'show';
    Project.changed('cells');
    const seen = [];
    const { choose } = StillOutput;
    StillOutput.choose = async () => ({
      start: async () => {},
      add: async (frame) =>
        seen.push(['still', frame, showing(Project.data), Exporter.view && Exporter.view.time]),
      finish: async () => 'x',
      abort: async () => {},
    });
    Clock.time = 4000.5;
    await Exporter.saveStill();
    StillOutput.choose = choose;
    const say = [seen.length, seen[0] && seen[0][2], Exporter.asShown, showing(Project.data)];
    Exporter.running = true;
    const rendering = [showing(Project.data), looping({ ...Project.data, loop: { on: true } })];
    Exporter.running = false;
    return { say, rendering, message: UI.exportUi.message.textContent };
  });
  check('Save still in a Show is of the Show', still.say.join() === '1,true,false,true', still);
  check('a render is of the Clip, and loops', still.rendering.join() === 'false,true', still);

  /* ── the sequence, and the bar ── */
  const sequence = await page.evaluate(async () => {
    const data = Project.data;
    data.scenes = [1, 2].map((id) => ({ id, name: `S${id}`, data: Object.fromEntries(SCENE_KEYS.map((key) => [key, JSON.parse(JSON.stringify(data[key]))])) })); // prettier-ignore
    data.timeline.bars = [1, 2].map((id, i) => ({
      id: `b${id}`,
      kind: 'scene',
      layer: 0,
      scene: id,
      start: i * 5,
      length: 5,
      claim: 'all',
    }));
    data.timeline.on = true;
    Project.changed('scenes');
    Clock.seek(3607);
    const out = { on: Scenes.on(data), total: Scenes.total(data), name: Scenes.at(data, 3607).sceneName };
    out.window = UI.rulerWindow();
    out.at = UI.onRuler(Clock.time);
    out.from = UI.fromRuler(2);
    out.change = !!Scenes.transitionAt(data, 3605.05);
    UI.setView('sequencer');
    out.lanes = [UI.sequenceLength(), UI.seqPass()];
    UI.setView('scenes');
    data.timeline.on = false;
    data.timeline.bars = [];
    Project.changed('scenes');
    return out;
  });
  check(
    'a sequence repeats in a Show',
    sequence.on && sequence.total === 10 && sequence.name === 'S2' && sequence.change,
    sequence
  );
  check('and the ruler has one pass of it', sequence.window.start === 0 && sequence.window.length === 10 && Math.abs(sequence.at - 7) < 0.01 && sequence.from === 3602, sequence); // prettier-ignore
  check(
    'the Sequencer has room past its end',
    sequence.lanes[0] === 30 && sequence.lanes[1] === 360,
    sequence
  );
  const wrong = [];
  for (const mode of ['clip', 'show'])
    for (const width of [1920, 1600, 1536, 1440, 1366, 1280, 1200, 1100, 1000]) {
      await page.setViewportSize({ width, height: 800 });
      const row = await page.evaluate(async (mode) => {
        UI.setPlayback(mode);
        Clock.seek(mode === 'show' ? 40000 : 3);
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const row = $('.transport-row');
        const right = Math.max(...[...row.children].filter((one) => one.offsetWidth).map((one) => one.getBoundingClientRect().right)); // prettier-ignore
        return [row.offsetHeight, right - row.getBoundingClientRect().right];
      }, mode);
      if (row[0] > 34 || row[1] > 0.5) wrong.push([mode, width, ...row]);
    }
  check('the play bar stays on one line', !wrong.length, wrong);

  await browser.close();
  console.log(failed ? `${failed} failed` : 'Clip and Show: all passed');
  process.exit(failed ? 1 : 0);
})();
