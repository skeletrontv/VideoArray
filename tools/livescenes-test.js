/* Live scene changes test (genscenes.js): with Scene changes on Your Transitions, each kind of live source finds its own
 * changes; the mix begins on the last frame before one, ends on the plain picture, lasts no longer than half the way to
 * the next, and is the same wherever it is entered from. The old picture is drawn once. The render draws what the
 * preview does and a loop meets; a live input's beats, folders, the colour filter's Transitions part and the panel. Left
 * alone (Its own) nothing of it runs. No clips needed.
 *
 *   node tools/livescenes-test.js
 */
const { chromium } = require('playwright');
const path = require('path');

const root = path.join(__dirname, '..');
let failed = 0;
const check = (ok, name) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed++;
};
const names = (list) => (list.length ? `: ${list.join(', ')}` : '');

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveUi && Project.data);

  await page.evaluate(async () => {
    document.body.classList.add('loop-editing'); // (nothing else draws)
    const project = Project.data;
    project.swaps.blends = ['crossfade'];
    project.swaps.transition = 0.8;
    project.audio.on = false;
    window.make = (more) =>
      Generators.normalise([{ ...Generators.defaults(), ...GEN_LOOK_BASE, id: 'g1', seed: 7, vary: 'off', scenes: 'project', ...more }])[0]; // prettier-ignore
    project.generators = [make({ style: 'maps' }), make({ style: 'screens', id: 'g2' })];
    Generators.setup();
    await Generators.settle(project); // (the typefaces)
    const ctx = new OffscreenCanvas(256, 144).getContext('2d', { willReadFrequently: true });
    window.shoot = (gen, now, cell = null, plain = false) => {
      ctx.setTransform(0.4, 0, 0, 0.4, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      const one = plain ? GenScenes.plain(gen) : gen;
      Generators.paint(ctx, { x: 0, y: 0, w: 640, h: 360 }, one, project, now, { t: now, cell });
      return ctx.getImageData(0, 0, 256, 144).data;
    };
    /* how far apart two pictures are: 0–255, the mean */
    window.apart = (a, b) => {
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
      return sum / a.length;
    };
    /* the changes in `seconds` from 0, looked for at each frame */
    window.found = (gen, seconds, cell = null) => {
      const list = [];
      for (let f = 0; f < seconds * project.fps; f++) {
        const now = f / project.fps;
        const one = GenScenes.last(gen, project, now, { t: now, cell });
        if (one && (!list.length || list.at(-1).time < one.time - 1e-6)) list.push(one);
      }
      return list;
    };
  });

  // [name, recipe, the seconds it changes at: 120 beats a minute]
  const recipes = [
    ['ASCII, Auto', { style: 'ascii', pattern: 'auto', every: 4 }, [2, 4, 6, 8]],
    ['ASCII, layer B', { style: 'ascii', pattern: 'rain', pattern2: 'auto', mix: 1, every: 4 }, [2, 4, 6, 8]],
    ['pixels', { style: 'dots', dots: 'auto', every: 4 }, [2, 4, 6, 8]],
    ['barcode', { style: 'dots', dots: 'barcode' }, [0.5, 2.5, 4.5, 6.5, 8.5]],
    ['vectors', { style: 'vectors', vector: 'auto', every: 8 }, [4, 8]],
    ['shape tiles', { style: 'vectors', vector: 'tiles' }, [2.5, 6.5]],
    ['lines', { style: 'lines', line: 'auto', every: 4 }, [2, 4, 6, 8]],
    ['3D', { style: 'forms', form: 'auto', every: 8 }, [4, 8]],
    ['biology', { style: 'bio', bio: 'auto', every: 8 }, [4, 8]],
    ['a screen', { style: 'screens', desk: 'mission', every: 4 }, [2, 4, 6, 8]],
    ['a land', { style: 'screens', desk: 'field', terrain: '8' }, [4, 8]],
    ['windows', { style: 'screens', desk: 'popups', every: 8 }, [4, 8]],
    ['maps, Auto', { style: 'maps', map: 'auto', every: 4 }, [2, 4, 6, 8]],
    ['a sequence', { style: 'maps', sequence: 'enhance' }, [2, 4, 6, 8]],
    ['a tour', { style: 'maps', land: 'worlds', play: 'scroll', pace: 1 }, [8]],
    ['a survey', { style: 'maps', play: 'survey', pace: 2 }, [2, 8]],
    ['a journey', { style: 'maps', play: 'journey', pace: 1 }, [1.5, 3.5, 5, 6.5, 8.5]],
    ['a wireframe', { style: 'maps', play: 'city', pace: 2 }, [1, 8, 9]],
  ];
  const wrong = { times: [], begin: [], end: [], mid: [], jump: [], twice: [], small: [] };
  for (const [name, recipe, want] of recipes) {
    const got = await page.evaluate(
      ({ recipe, want }) => {
        const project = Project.data;
        const gen = make(recipe);
        const list = found(gen, 9.4);
        const out = { times: list.map(({ time }) => Math.round(time * 100) / 100) };
        const { time, gap } = list.find((one) => one.time === want[0]) || list[0];
        const before = Math.ceil(time * project.fps - 1) / project.fps;
        const long = Math.min(0.8, gap / 2);
        // counting what is drawn
        const real = Generators.paintNow;
        let drawn = 0;
        Generators.paintNow = function (...all) {
          drawn++;
          return real.apply(this, all);
        };
        // (a map's lettering can be a shade off until all its kinds have been drawn once)
        for (const now of [before, time, 9.3]) shoot(gen, now, null, true);
        const old = shoot(gen, before, null, true);
        const fresh = shoot(gen, time, null, true);
        out.change = apart(old, fresh);
        out.begin = apart(shoot(gen, time), old);
        GenScenes.forget();
        drawn = 0;
        const mid = time + long / 2;
        const first = shoot(gen, mid);
        for (let i = 1; i < 4; i++) shoot(gen, mid + i / 60);
        out.drawn = drawn; // (4 frames and the one before)
        Generators.paintNow = real;
        const plain = shoot(gen, mid, null, true);
        // halfway through a crossfade: between the two
        let off = 0;
        for (let i = 0; i < plain.length; i++) off += Math.abs(first[i] - (plain[i] + old[i]) / 2);
        out.off = off / plain.length;
        out.end = apart(shoot(gen, time + long + 0.001), shoot(gen, time + long + 0.001, null, true));
        // from elsewhere, with nothing kept
        shoot(gen, 9.3);
        GenScenes.forget();
        out.again = apart(shoot(gen, mid), first);
        return out;
      },
      { recipe, want }
    );
    if (got.times.join() !== want.join()) wrong.times.push(`${name} (${got.times.join(' ')})`);
    if (got.begin > 0.5) wrong.begin.push(`${name} (${got.begin.toFixed(2)})`);
    if (got.end > 0) wrong.end.push(name);
    if (got.off > 1.5) wrong.mid.push(`${name} (${got.off.toFixed(2)})`);
    if (got.again > 0) wrong.jump.push(name);
    if (got.drawn !== 5) wrong.twice.push(`${name} (${got.drawn})`);
    if (got.change < 1 && !/survey|wireframe/.test(name))
      wrong.small.push(`${name} (${got.change.toFixed(2)})`);
  }
  check(!wrong.times.length, `${recipes.length} kinds find their own changes${names(wrong.times)}`);
  check(!wrong.small.length, `and the picture is another one there${names(wrong.small)}`);
  check(!wrong.begin.length, `each begins on the frame before the change${names(wrong.begin)}`);
  check(!wrong.mid.length, `is a mix of both halfway${names(wrong.mid)}`);
  check(!wrong.end.length, `and ends on the plain picture${names(wrong.end)}`);
  check(!wrong.jump.length, `it is the same jumped into${names(wrong.jump)}`);
  check(!wrong.twice.length, `the old picture is drawn once for all of it${names(wrong.twice)}`);

  const more = await page.evaluate(() => {
    const project = Project.data;
    const out = {};
    // every effect draws, and draws the same again
    const gen = make({ style: 'lines', line: 'auto', every: 4, back: '#102030' });
    out.effects = [...Object.keys(BLEND_MODES), ...Object.keys(TRANSITIONS)].filter((effect) => {
      project.swaps.blends = [effect];
      const [a, b] = [shoot(gen, 2.3), shoot(gen, 2.3)];
      const plain = shoot(gen, 2.3, null, true);
      return !(apart(a, plain) > 0.2) || apart(a, b) > 0;
    });
    // faded in as a layer, the mix keeps the layer's alpha
    const ctx = new OffscreenCanvas(64, 36).getContext('2d', { willReadFrequently: true });
    project.swaps.blends = ['static'];
    ctx.globalAlpha = 0;
    Generators.paint(ctx, { x: 0, y: 0, w: 64, h: 36 }, gen, project, 2.4, { t: 2.4 });
    out.alpha = ctx.getImageData(9, 9, 1, 1).data[3];
    // no longer than half the way to the next change
    project.swaps.transition = 30;
    const at = (now, one = gen) => GenScenes.at(one, project, now, { t: now, cell: null });
    out.capped = !!at(2.99) && !at(3.01);
    project.swaps.transition = 0.8;
    // several picked: not always the same one, and always the same for a change
    project.swaps.blends = ['static', 'vhs', 'glitch', 'waves', 'pixelate'];
    const picks = [2, 4, 6, 8, 10, 12, 14, 16].map((time) => (at(time + 0.1) || {}).effect);
    out.picks = new Set(picks.filter(Boolean)).size;
    out.steady = (at(2.1) || {}).effect === (at(2.7) || {}).effect;
    // nothing to mix with
    project.swaps.blends = [];
    out.none = at(2.3);
    project.swaps.blends = ['clip'];
    out.clip = at(2.3).effect;
    project.swaps.blends = ['vhs'];
    // left alone, or on Cut
    out.own = at(2.3, make({ style: 'lines', line: 'auto', every: 4, scenes: 'own' }));
    const journey = { style: 'maps', play: 'journey', pace: 1, change: 'blocks' };
    const own = make({ ...journey, scenes: 'own' });
    const cut = make({ ...journey, scenes: 'cut' });
    out.cut = apart(shoot(cut, 1.6), shoot(own, 1.6)) > 0.5 && !apart(shoot(cut, 1.6), shoot(own, 1.6, null, true)); // prettier-ignore
    out.fixed = found(make({ style: 'lines', line: 'ridges' }), 9).length;
    out.odd = make({ scenes: 'nonsense' }).scenes + Generators.defaults().scenes;
    // a wireframe linked to a map changes when the map picks a place, and a map that follows a tour goes with it
    const lead = { ...make({ style: 'maps', play: 'survey', pace: 1, land: 'worlds' }), id: 'lead' };
    const wire = {
      ...make({ style: 'maps', play: 'city', start: 'city', pace: 1, link: 'lead' }),
      id: 'wire',
    };
    const map = { ...make({ style: 'maps', play: 'scroll', link: 'lead' }), id: 'map' };
    project.generators = [lead, wire, map];
    out.linked = found(wire, 9).map(({ time }) => time.toFixed(2)).join(); // prettier-ignore
    out.follows = found(map, 9).map(({ time }) => time.toFixed(2)).join(); // prettier-ignore
    // cells at other moments change at other times
    const own2 = make({ style: 'dots', dots: 'auto', every: 8, vary: 'own' });
    const starts = [1, 2, 3, 4, 5].map((cell) => found(own2, 4.4, cell).map(({ time }) => time).join()); // prettier-ignore
    out.cells = new Set(starts).size;
    return out;
  });
  check(!more.effects.length, `every blend and transition draws, the same each time${names(more.effects)}`);
  check(more.alpha === 0, 'it keeps the alpha of the layer it is in');
  check(more.capped, 'a long one ends halfway to the next change');
  check(more.picks > 2 && more.steady, `the effects are picked at random, one a change (${more.picks} of 5)`);
  check(
    more.none === null && more.clip === 'crossfade',
    'no effects: a cut; only transition clips: a crossfade'
  );
  check(more.own === null && more.fixed === 0, 'nothing on Its own, nor for one that never changes');
  check(more.cut, "Cut leaves out a map's own transition");
  check(more.odd === 'ownown', 'a wrong setting gets the default');
  check(more.linked === '0.85,4.85,8.85', `a linked wireframe changes with its map (${more.linked})`);
  check(more.follows === '4.00,8.00', `a map that follows a tour too (${more.follows})`);
  check(more.cells > 2, `cells of their own change at their own times (${more.cells} of 5)`);

  // a BPM, a track of uneven beats and a live input
  const beats = await page.evaluate(() => {
    const project = Project.data;
    const out = {};
    const gen = make({ style: 'maps', sequence: 'enhance' });
    Object.assign(project.audio, { on: true, input: 'bpm', bpm: 100 });
    out.bpm = found(gen, 8).map(({ time }) => time.toFixed(2)).join(); // prettier-ignore
    project.audio.on = false;
    const real = { liveBeats: Sound.liveBeats, live: Sound.live, liveOn: Sound.liveOn };
    const live = {
      beats: [],
      count: 0,
      one: 1,
      over: {},
      recent: { beat: [], bass: [], mid: [], high: [] },
      hits: {},
    };
    for (const band of ['bass', 'mid', 'high']) {
      live.hits[band] = { count: 0, clock: 0 };
      live.over[band] = { armed: true, at: -1 };
    }
    live.values = { level: 0, bass: 0, mid: 0, high: 0 };
    Sound.live = live;
    Sound.liveOn = () => true;
    Sound.liveBeats = () => true;
    const beat = (clock) => {
      live.count++;
      live.beats.push({ clock });
      live.recent.beat.push({ index: live.count, clock, flow: live.count });
    };
    for (const clock of [0.4, 1.1, 1.6, 2.2, 2.7, 3.4, 3.9, 4.5, 5.2]) beat(clock);
    const auto = make({ style: 'lines', line: 'auto', every: 4 });
    const last = GenScenes.last(auto, project, 5.4, { t: 5.4, cell: null });
    out.live = last && last.time; // (the 8th beat)
    project.swaps.blends = ['crossfade'];
    const now = 4.5;
    live.beats.pop();
    live.recent.beat.pop();
    live.count--;
    const mixed = shoot(auto, now);
    const fresh = shoot(auto, now, null, true);
    out.differs = apart(mixed, fresh);
    out.past = GenScenes.past;
    Object.assign(Sound, real);
    return out;
  });
  check(beats.bpm === '2.40,4.80,7.20', `with a BPM they land on its beats (${beats.bpm})`);
  check(beats.live === 4.5, `a live input's beats bring them (${beats.live})`);
  check(beats.differs > 1 && beats.past === null, 'and the picture before is the one from before that beat');

  // the whole way: a cell, the render, the loop, a folder, the colour filter
  const cells = await page.evaluate(async () => {
    const project = Project.data;
    Object.assign(project, { cols: 2, rows: 1, width: 640, height: 180, exportDuration: 6 });
    Project.resizeCells(project);
    project.swaps.blends = ['vhs'];
    const gen = make({ style: 'lines', line: 'auto', every: 4, colour: '#ff2020', palette: 'one' });
    project.generators = [gen];
    project.bins = [{ id: 'b1', name: 'Live', clipIds: ['g1'], parent: '' }];
    project.cells[0].source = { kind: 'gen', id: 'g1' };
    project.cells[1].source = { kind: 'bin', id: 'b1' };
    Project.changed('cells');
    const draw = (time, change = () => {}) => {
      const p = structuredClone(project);
      change(p);
      const layout = Layout.compute(p);
      const context = () => new OffscreenCanvas(p.width, p.height).getContext('2d', { alpha: false, willReadFrequently: true }); // prettier-ignore
      const [base, out] = [context(), context()];
      base.imageSmoothingQuality = Compositor.smoothing(); // (as the preview and the render have it)
      const layers = (i) => {
        const state = Schedule.at(p.cells[i], time, p);
        return state ? state.layers.map((layer) => Generators.picture(layer, p, p.cells[i])) : [];
      };
      const drawn = Compositor.cells(base, p, layout, layers, true, time);
      Compositor.finish(out, drawn, 1, p, layout, time, Mosh.state());
      return layout.rects.map((r) => out.getImageData(r.x, r.y, r.w, r.h).data);
    };
    const own = (p) => (p.generators[0].scenes = 'own');
    const out = {};
    const [mixed, plain] = [draw(2.3), draw(2.3, own)];
    out.shows = mixed.map((data, i) => apart(data, plain[i]));
    // the render's frame
    const frame = Math.round(2.3 * project.fps);
    let rendered;
    const output = {
      async start(p, canvas) {
        this.canvas = canvas;
      },
      async add() {
        const layout = Layout.compute(project);
        const c = this.canvas.getContext('2d');
        rendered = layout.rects.map((r) => c.getImageData(r.x, r.y, r.w, r.h).data);
      },
      finish: async () => 'test',
      abort() {},
    };
    await Exporter.render(project, output, () => {}, { first: frame, last: frame + 1, total: frame + 1 });
    out.render = draw(frame / project.fps).map((data, i) => apart(data, rendered[i]));
    // the loop's end falls into a change (6 s)
    const loop = (p) => (p.loop = { on: true, blend: 1 });
    out.loop = apart(draw(0, loop)[0], draw(6, loop)[0]);
    out.inLoop = apart(draw(6, loop)[0], draw(6, (p) => (loop(p), own(p)))[0]);
    // black & white on the clips only, or on the transitions only
    const grey = (data) => {
      let most = 0;
      for (let i = 0; i < data.length; i += 4) most = Math.max(most, Math.abs(data[i] - data[i + 1]));
      return most < 8;
    };
    const bw = (on) => (p) => Object.assign(p.look, { filter: 'bw', filterOn: on });
    out.filter = [draw(2.3, bw('clips')), draw(2.3, bw('transitions')), draw(3.5, bw('clips')), draw(3.5, bw('transitions'))].map((two) => two.map(grey).join()).join(' '); // prettier-ignore
    return out;
  });
  check(
    cells.shows.every((far) => far > 1),
    'it shows in a cell, and in a folder a cell plays'
  );
  check(
    cells.render.every((far) => far === 0),
    `the render draws the same (${cells.render.join(' ')})`
  );
  check(cells.loop === 0 && cells.inLoop > 0.5, 'a loop that ends in one meets');
  check(
    cells.filter === 'false,false true,true true,true false,false',
    `the colour filter takes it for a transition (${cells.filter})`
  );

  // the panel
  const panel = await page.evaluate(() => {
    const ui = UI.liveUi;
    const gen = Project.data.generators[0];
    UI.setView('scenes');
    const set = (more) => {
      Object.assign(gen, more);
      Project.changed('generators');
    };
    const options = () => [...ui.scenes.options].map((option) => option.textContent).join('/');
    const out = {};
    set({ scenes: 'own' });
    out.lines = options();
    out.quiet = ui.scenesNote.hidden && ui.scenesButtons.hidden;
    Project.data.swaps.on = false;
    Project.changed('swaps');
    const dim = () => UI.swapsUi.blendList.classList.contains('dimmed');
    out.dimmed = dim();
    ui.scenes.value = 'project';
    ui.scenes.dispatchEvent(new Event('change'));
    out.set = gen.scenes;
    out.lit = !dim();
    out.note = ui.scenesNote.textContent;
    set({ line: 'ridges' });
    out.never = ui.scenesNote.textContent;
    set({ style: 'maps' });
    out.maps = options();
    out.beside = ui.scenesRows.nextSibling === ui.changeRow && ui.changeRow.hidden;
    set({ scenes: 'own' });
    out.back = !ui.changeRow.hidden;
    set({ style: 'lines', scenes: 'project' });
    out.lines2 = options() === out.lines && ui.changes.nextSibling === ui.scenesRows;
    UI.setView('sources');
    ui.toTransitions.click();
    out.opened = UI.view === 'scenes' && UI.swapsUi.blendList.offsetHeight > 0;
    UI.applyLiveLook('topo');
    out.kept = UI.liveGen().scenes;
    return out;
  });
  check(panel.lines === 'Cut/Your Transitions' && panel.quiet, `the panel has it (${panel.lines})`);
  check(panel.maps === 'Its own/Cut/Your Transitions' && panel.beside && panel.back && panel.lines2, `for maps beside their own (${panel.maps})`); // prettier-ignore
  check(
    panel.set === 'project' && panel.dimmed && panel.lit,
    'the effects are lit once a live source uses them'
  );
  check(/One of 1 effect from Transitions/.test(panel.note), `it says what plays (${panel.note})`);
  check(/never changes scene/.test(panel.never), `or that nothing will (${panel.never})`);
  check(panel.opened, 'Open Transitions goes to them');
  check(panel.kept === 'project', 'a ready-made look keeps the setting');

  check(!errors.length, `no page errors${names(errors)}`);
  await browser.close();
  if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
})();
