/* Live view test: the pixel, vector, screen and biology sources (genart.js, genscreens.js, genbio.js), and the angels (genangels.js), all compile, draw, repeat exactly, move
 * with time and answer hits, at cell and wall shapes, with mirrors and the monitor; and the Live view
 * (panels/liveview.js) previews a draft that nothing else sees until it's sent: to the source lists, to cells, over
 * the wall, into a folder; edits to a sent one stay a copy until they're sent too. The gallery fills, the preview
 * stops with the view and when it's held, and it reacts only to what is heard: a playing track, a BPM, a device. No shader has the loops that crashed Direct3D's compiler (genshapes.js), a
 * lost graphics card comes back, and a shader it was lost to is left out. Opens the app in headless Chromium; needs no clips.
 *
 * node tools/liveview-test.js (npm test runs it)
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
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' || /^Live source \w+:/.test(message.text())) errors.push(message.text());
  });
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);

  // ── the sources ──
  const keys = await page.evaluate(() => {
    // a picture of a recipe → { hash, lit (share of pixels that aren't its background) }
    window.shot = (gen, time, w = 480, h = 270) => {
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      Generators.paint(ctx, { x: 0, y: 0, w, h }, gen, Project.data, time, { t: time, test: true });
      const { data } = ctx.getImageData(0, 0, w, h);
      const back = [1, 3, 5].map((i) => parseInt(gen.back.slice(i, i + 2), 16));
      let hash = 0;
      let lit = 0;
      for (let i = 0; i < data.length; i += 4) {
        hash = (Math.imul(hash, 31) + (data[i] | (data[i + 1] << 8) | (data[i + 2] << 16))) | 0;
        if (back.some((value, c) => Math.abs(data[i + c] - value) > 24)) lit++;
      }
      return { hash, lit: lit / (w * h) };
    };
    window.recipe = (look, more = {}) =>
      Generators.normalise([
        { ...Generators.defaults(), ...GEN_LOOK_BASE, ...GEN_LOOKS[look][1], seed: 77, id: 'test', ...more },
      ])[0];
    return Object.entries(GEN_LOOKS)
      .filter(([, [, look]]) =>
        ['dots', 'vectors', 'screens', 'bio', 'angels', 'statues', 'crucifix', 'stills'].includes(look.style)
      )
      .map(([key]) => key);
  });
  check(
    keys.length >= 38,
    `there are ${keys.length} ready-made pixel, vector, screen, biology, angel, statue, crucifix and picture sources`
  );
  const wrong = await page.evaluate(async (keys) => {
    const wrong = [];
    for (const key of keys) {
      const gen = recipe(key);
      await Generators.settle({
        ...Project.data,
        generators: [gen],
        cells: [{ source: { kind: 'gen', id: 'test' } }],
      });
      const at = gen.style === 'stills' ? 2.9 : 2.3; // (Picture slices are black now and then: one that isn't)
      const first = shot(gen, at);
      const later = shot(gen, 5.9);
      const again = shot(gen, at);
      const other = shot({ ...gen, seed: 78 }, at);
      const tall = shot(gen, at, 160, 420);
      if (!(first.lit > 0.005)) wrong.push(`${key} is empty (${first.lit})`);
      if (!(tall.lit > 0.005)) wrong.push(`${key} is empty on a tall screen`);
      if (first.hash !== again.hash) wrong.push(`${key} doesn't repeat`);
      if (first.hash === later.hash) wrong.push(`${key} doesn't move`);
      if (first.hash === other.hash) wrong.push(`${key} ignores its seed`);
    }
    return wrong;
  }, keys);
  check(
    !wrong.length,
    `each draws, fits a tall screen, moves, repeats and has its own seed ${wrong.join('; ')}`
  );

  const extras = await page.evaluate(() => {
    const differs = (look, a, b) => shot(recipe(look, a), 2.3).hash !== shot(recipe(look, b), 2.3).hash;
    return {
      mirror: differs('weave', { mirror: 'off' }, { mirror: 'four' }),
      monitor: differs('mission', { crt: 0 }, { crt: 0.8 }),
      title: differs('mission', { title: '' }, { title: 'Hello' }),
      size: differs('console', { zoom: 0.2 }, { zoom: 0.8 }),
      groups: Object.keys(GEN_STYLES).every(
        (style) => Object.values(GEN_GROUPS).filter(([, list]) => list.includes(style)).length === 1
      ),
      looks: Object.values(GEN_LOOKS).every(([, look]) => GEN_STYLES[look.style || 'ascii']),
    };
  });
  for (const [name, ok] of Object.entries(extras)) check(ok, `${name}: as it should be`);

  // ── the view ──
  await page.evaluate(() => {
    UI.setView('sources');
    document.querySelector('[data-look="mission"]').click();
  });
  const draft = await page.evaluate(() => {
    const [gen] = Project.data.generators;
    return {
      made: Project.data.generators.length === 1 && gen.draft === true && gen.desk === 'mission',
      hidden: !document.querySelector(`#cell-source option[value="gen:${gen.id}"]`),
      panel: document.querySelector('section[data-key="live"]').parentNode.id === 'right',
      covered: !document.querySelector('#preview-area').offsetParent,
    };
  });
  check(draft.made, 'a gallery picture starts a draft');
  check(draft.hidden, "a draft isn't in the source lists");
  check(draft.panel && draft.covered, 'the settings stand alone on the right, the grid is off screen');
  const lit = () =>
    page.evaluate(() => {
      const { canvas } = UI.liveViewUi;
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let hash = 0;
      let lit = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] + data[i + 1] + data[i + 2] > 90) lit++;
        hash = (Math.imul(hash, 31) + data[i + 1]) | 0;
      }
      return { lit, hash };
    });
  await page.waitForFunction(
    () => [...UI.liveStage.cards.values()].every((c) => c.group !== UI.liveStage.group || c.drawn),
    null,
    { timeout: 60000 }
  );
  check(true, 'every picture of the open gallery group arrives');
  await page.evaluate(() => {
    window.cardDraws = 0;
    const draw = UI.drawLiveCard;
    UI.drawLiveCard = function (...args) {
      window.cardDraws++;
      return draw.apply(this, args);
    };
  });
  await page.hover('.live-card:not([hidden])');
  await page.waitForTimeout(600);
  const hovered = await page.evaluate(() => window.cardDraws);
  check(hovered === 0, `a gallery picture stays still under the pointer (${hovered} draws)`);
  const one = await lit();
  await page.waitForTimeout(700);
  const two = await lit();
  check(one.lit > 1000 && one.hash !== two.hash, 'the big preview draws and runs with the transport paused');
  await page.evaluate(() => (UI.liveStage.running = false));
  await page.waitForTimeout(700);
  const asleep = await page.evaluate(async () => {
    const real = UI.liveTick;
    let ticks = 0;
    UI.liveTick = function (now) {
      ticks++;
      return real.call(this, now);
    };
    await new Promise((done) => setTimeout(done, 600));
    UI.liveTick = real;
    UI.liveStage.running = true;
    UI.wakeLive();
    return ticks;
  });
  check(asleep === 0, `held still, it stops drawing (${asleep} frames)`);

  // 1x1 | 2x2 | Wall: off while the middle shows the composition; 2x2 is four cells, whatever the grid
  const views = await page.evaluate(() => {
    const { view, middle, groupPick } = UI.liveViewUi;
    const off = () => [...view.children].map((button) => +button.disabled).join('');
    const paint = Generators.paint;
    const rects = [];
    const words = [...middle.children, ...view.children].map((button) => button.textContent).join();
    middle.querySelector('[data-value="composition"]').click();
    const composition = off();
    const group = groupPick.disabled;
    middle.querySelector('[data-value="live"]').click();
    const live = off();
    view.querySelector('[data-value="cells"]').click();
    Generators.paint = (ctx, rect) => rects.push([rect.x, rect.y, rect.w, rect.h].join());
    UI.drawLive();
    Generators.paint = paint;
    view.querySelector('[data-value="one"]').click();
    const { width, height } = Project.data;
    const [w, h] = [width / 2, height / 2];
    const four = [
      [0, 0],
      [w, 0],
      [0, h],
      [w, h],
    ]
      .map(([x, y]) => [x, y, w, h].join())
      .join(' ');
    return { words, composition, group, live, four: rects.join(' ') === four };
  });
  check(
    views.words === 'Preview,Composition,1x1,2x2,Wall' &&
      views.composition === '111' &&
      !views.group &&
      views.live === '001' &&
      views.four,
    `the preview's buttons: off with the composition, Wall only with one, 2x2 four cells (${JSON.stringify(views)})`
  );

  // another click replaces the untouched draft; after an edit it starts a second one
  const drafts = await page.evaluate(() => {
    document.querySelector('[data-look="nodes"]').click();
    const first = Project.data.generators.length;
    UI.liveUi.name.value = 'My screen';
    UI.liveUi.name.dispatchEvent(new Event('change'));
    document.querySelector('[data-look="code"]').click();
    return [first, Project.data.generators.length, Project.data.generators.map((gen) => gen.name).join()];
  });
  check(drafts[0] === 1 && drafts[1] === 2, `browsing the gallery leaves no pile of drafts (${drafts})`);

  const sent = await page.evaluate(() => {
    Preview.selected = new Set([1, 2]);
    const id = UI.sendLive('cells');
    const { cells } = Project.data;
    return {
      listed: !!document.querySelector(`#cell-source option[value="gen:${id}"]`),
      cells: [0, 1, 2].map((i) => !!cells[i].source && cells[i].source.id === id).join(),
      draft: 'draft' in Generators.find(Project.data, id),
    };
  });
  check(sent.listed && !sent.draft, 'sent, it is in the source lists');
  check(sent.cells === 'false,true,true', 'and plays in the picked cells');

  const edit = await page.evaluate(() => {
    const id = UI.liveId;
    const crt = () => Generators.find(Project.data, id).crt;
    const before = crt();
    UI.liveUi.crt.value = UI.liveUi.crt.max;
    UI.liveUi.crt.dispatchEvent(new Event('input'));
    UI.liveUi.crt.dispatchEvent(new Event('change'));
    const kept = crt() === before;
    const copies = Project.data.generators.filter((gen) => gen.draft === id).length;
    const says = UI.liveViewUi.send.textContent;
    UI.sendLive('list');
    return {
      kept,
      copies,
      says,
      after: crt() !== before,
      left: Project.data.generators.some((gen) => gen.draft === id),
      same: UI.liveId === id,
    };
  });
  check(edit.kept && edit.copies === 1, 'an edit to a sent one leaves the scenes as they were');
  check(
    /Update/.test(edit.says) && edit.after && !edit.left && edit.same,
    'until Update puts it into the same source'
  );

  const undone = await page.evaluate(() => {
    const before = JSON.stringify(Project.data.generators);
    UI.copyLive();
    UI.sendLive('all');
    const all = Project.data.cells.every((cell) => cell.source.id === UI.liveId);
    Project.undo();
    Project.undo();
    return { all, back: JSON.stringify(Project.data.generators) === before };
  });
  check(undone.all, 'Every cell fills the grid');
  check(undone.back, 'one undo each takes back the sending and the making');

  const wall = await page.evaluate(() => {
    const project = Project.data;
    project.wall = Object.assign(Wall.defaults(), Wall.plan('cross', project.cells.length));
    Project.changed('wall');
    UI.startLive('circuit');
    const id = UI.sendLive('wall');
    const members = project.wall.screens.map((screen) => project.cells[screen.cell]);
    const lead = members.reduce((a, b) => (project.cells.indexOf(a) < project.cells.indexOf(b) ? a : b));
    return new Set(members.map((cell) => cell.matrix)).size === 1 && !!lead.matrix && lead.source.id === id;
  });
  check(wall, 'Whole wall joins the screens into one matrix group playing it');

  const folder = await page.evaluate(() => {
    Project.data.bins.push({ id: 'bin-x', name: 'X', parent: '', clipIds: [] });
    Project.changed('bins');
    UI.startLive('trails');
    const options = [...UI.liveViewUi.where.options].map((option) => option.value);
    const id = UI.sendLive('bin:bin-x');
    return options.includes('bin:bin-x') && Media.bin('bin-x').clipIds.join() === id;
  });
  check(folder, 'a folder takes it');

  const renderer = await page.evaluate(async () => {
    const project = JSON.parse(JSON.stringify(Project.data));
    project.generators = [recipe('mission'), recipe('circuit', { id: 'two' })];
    project.cells.forEach((cell, i) => {
      cell.matrix = '';
      cell.source = { kind: 'gen', id: i % 2 ? 'two' : 'test' };
    });
    await Generators.settle(project);
    const pixels = (live) => {
      const canvas = new OffscreenCanvas(project.width, project.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const { rects } = Layout.compute(project);
      Cameras.live = live;
      Generators.newFrame();
      for (const i of [0, 1]) Generators.drawCell(ctx, rects[i], project.cells[i], i, project, 3.3);
      Cameras.live = false;
      return ctx.getImageData(0, 0, project.width, project.height).data;
    };
    const [a, b] = [pixels(true), pixels(false)];
    return a.every((value, i) => value === b[i]) && a.some((value) => value > 120);
  });
  check(renderer, 'the preview and the render draw the same pixels');

  const reopened = await page.evaluate(() => {
    const copy = Project.normalise(JSON.parse(JSON.stringify(Project.data)));
    return JSON.stringify(copy.generators) === JSON.stringify(Project.data.generators);
  });
  check(reopened, 'saving and opening keeps the recipes and drafts');

  const left = await page.evaluate(() => {
    UI.setView('scenes');
    const section = document.querySelector('section[data-key="live"]');
    return (
      !!section.closest('.group') && !section.hidden && !!document.querySelector('#preview-area').offsetParent
    );
  });
  check(left, 'back in Scenes the section is in its group and the grid shows');

  // ── the graphics card ──
  const loops = await page.evaluate(() => {
    // the body of each loop: no ways out but break, no picture compared with the pixels next to it
    const wrong = [];
    const patterns = Object.keys(GEN_PATTERNS).flatMap((_, i) => [`asciiOver:${i}`, `asciiUnder:${i}`]);
    const pairs = ['asciiField:0,1', 'asciiField:24,-1'];
    for (const name of [...patterns, ...pairs, 'asciiPixels', ...Object.keys(GenShapes.CODE)]) {
      const code = GenShapes.source(name).replace(/\/\/.*|\/\*[^]*?\*\//g, '');
      for (const { index } of code.matchAll(/\bfor\s*\(/g)) {
        let i = index;
        for (let deep = 0; i < code.length; i++) {
          if ('({'.includes(code[i])) deep++;
          if (')}'.includes(code[i]) && !--deep && code[i] === '}') break;
          if (code[i] === ';' && !deep) break;
        }
        const way = /\b(return|continue|texture2D)\b/.exec(code.slice(index, i));
        if (way) wrong.push(`${name}: ${way[0]}`);
      }
    }
    return wrong;
  });
  check(!loops.length, `loops in the shaders only leave with break ${loops.join('; ')}`);

  const card = await page.evaluate(async () => {
    const wait = async (test) => {
      for (let i = 0; i < 100 && !test(); i++) await new Promise((resolve) => setTimeout(resolve, 100));
      return test();
    };
    const lose = () => Generators.gl.getExtension('WEBGL_lose_context').loseContext();
    const { note, again } = UI.liveViewUi;
    const kept = OffscreenCanvas.prototype.getContext;
    const out = {};
    Preview.setSetting('quality', 'auto');
    UI.setView('sources');
    UI.startLive('lava');
    await wait(() => Generators.gl && GenShapes.programs.get('blobs')?.ready);
    // lost, and refused once before it comes back
    let refuse = 1;
    OffscreenCanvas.prototype.getContext = function (type, ...rest) {
      return type === 'webgl' && refuse-- > 0 ? null : kept.call(this, type, ...rest);
    };
    lose();
    out.says = await wait(() => !note.hidden && /Waiting/.test(note.textContent));
    out.eased = Preview.power >= 2;
    out.back = await wait(() => Generators.gl && GenShapes.programs.get('blobs')?.ready && note.hidden);
    // lost while one shader is being made: that one is left out, until asked again
    const made = GenShapes.programs.get('blobs');
    made.ready = made.done = false;
    const making = GenShapes.making;
    GenShapes.making = () => 1;
    lose();
    await wait(() => !Generators.gl);
    GenShapes.making = making;
    out.skipped = Object.keys(GenShapes.skipped).join() === 'blobs';
    out.left = await wait(() => Generators.gl && /left out/.test(note.textContent) && !again.hidden);
    again.click();
    out.again = await wait(() => GenShapes.programs.get('blobs')?.ready && note.hidden);
    // refused for longer than it is asked for often: it still comes back by itself, nobody pressing anything
    const { RETRY, LATER } = Generators;
    Object.assign(Generators, { RETRY: [20, 20, 20, 20, 20], LATER: 1500 });
    refuse = Infinity;
    lose();
    out.gaveUp = await wait(() => Generators.failed);
    refuse = 0;
    out.byItself = await wait(() => !!Generators.gl && !Generators.failed && note.hidden);
    Object.assign(Generators, { RETRY, LATER });
    // no WebGL at all
    refuse = Infinity;
    Object.assign(Generators, { gl: null, lostAt: -Infinity, tries: 0, retryAt: 0 });
    UI.wakeLive();
    out.none = await wait(
      () => Generators.failed && /Restart Chrome/.test(note.textContent) && !again.hidden
    );
    refuse = 0;
    again.click();
    out.returned = await wait(() => !!Generators.gl && note.hidden);
    OffscreenCanvas.prototype.getContext = kept;
    return out;
  });
  const failed = Object.keys(card).filter((key) => !card[key]);
  check(!failed.length, `a lost or refused graphics card is said, and comes back ${failed.join(', ')}`);

  // ── the live preview reacts only to what is heard ──
  await page.evaluate(() => {
    UI.setView('sources');
    document.querySelector('[data-look="mission"]').click();
    document.querySelector('.toggles [data-value="live"]').click();
    const gen = UI.liveGen();
    Object.assign(gen, {
      ...Generators.defaults(),
      id: gen.id,
      draft: true,
      style: 'ascii',
      hits: 'often',
      glitch: 1,
    });
    Project.changed('generators');
    // what each frame of the preview is drawn from, for `ms` → how much of it was a reaction
    const real = Generators.state;
    window.seen = [];
    Generators.state = function (one, project, now, look) {
      const u = real.call(this, one, project, now, look);
      if (look && look.strict) window.seen.push({ now, u });
      return u;
    };
    window.listen = async (ms) => {
      await new Promise((done) => setTimeout(done, 600)); // (what went before has died away)
      window.seen = [];
      const bars = new Set();
      const counts = new Set();
      const until = performance.now() + ms;
      while (performance.now() < until) {
        await new Promise(requestAnimationFrame);
        bars.add(UI.soundUi.shown.bass);
        counts.add(UI.beatShown);
      }
      const most = (key) => Math.max(...window.seen.map(({ u }) => u[key]));
      const loud = [
        'uBass',
        'uMid',
        'uHigh',
        'uPulse',
        'uGlitch',
        'uBeat',
        'uWhite',
        'uInvert',
        'uThresh',
        'uCorrupt',
      ];
      return {
        frames: window.seen.length,
        ran: window.seen.at(-1).now - window.seen[0].now,
        reacts: Math.max(...loud.map(most)),
        pulse: most('uPulse'),
        bars: bars.size,
        counts: counts.size,
      };
    };
  });
  const calm = (one) => one.frames > 3 && one.ran > 0.5 && one.reacts === 0 && one.bars === 1;
  const say = (one) => JSON.stringify(one);
  const none = await page.evaluate(() => listen(1500));
  check(calm(none), `nothing to hear: it moves and nothing reacts ${say(none)}`);
  await page.evaluate(() => UI.loadTest('tech'));
  await page.evaluate(() => Clock.seek(6));
  const paused = await page.evaluate(() => listen(1500));
  check(calm(paused) && paused.counts === 1, `nor to a track that is paused ${say(paused)}`);
  await page.evaluate(() => Clock.play());
  const plays = await page.evaluate(() => listen(1500));
  check(plays.pulse > 0.3 && plays.bars > 3, `it reacts while the track plays ${say(plays)}`);
  await page.evaluate(() => Clock.pause());
  const again = await page.evaluate(() => listen(1500));
  check(calm(again), `and no more once it is paused ${say(again)}`);
  await page.evaluate(() => UI.setInput('bpm', true));
  const bpm = await page.evaluate(() => listen(2000));
  check(
    bpm.pulse > 0.3 && bpm.bars > 3 && bpm.counts > 2,
    `a BPM goes on with the transport paused, the bars and the count with it ${say(bpm)}`
  );
  const late = await page.evaluate(async () => {
    UI.liveStage.time = 1500;
    return listen(1500);
  });
  check(late.pulse > 0.3, `however long the preview has been running ${say(late)}`);
  const taps = await page.evaluate(async () => {
    UI.setInput('bpm', false);
    for (let i = 0; i < 4; i++) {
      Sound.tap();
      if (i < 3) await new Promise((done) => setTimeout(done, 500));
    }
    const now = Sound.time();
    const beat = Sound.lastBeat(Project.data, now + 0.02);
    return beat ? now - beat.time : null;
  });
  check(taps !== null && Math.abs(taps) < 0.1, `Tap lands on the beat you see (${taps} s off)`);
  await page.evaluate(() => UI.setSound(false));
  const off = await page.evaluate(() => listen(1500));
  check(calm(off), `with the sound Off nothing reacts ${say(off)}`);

  // a device: silent at first, then a kick every half second, then silent again
  await page.evaluate(async () => {
    const ctx = Sound.context();
    const out = ctx.createMediaStreamDestination();
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.frequency.value = 60;
    gain.gain.value = 0;
    tone.connect(gain).connect(out);
    tone.start();
    window.kick = () => {
      gain.gain.setValueAtTime(0.8, ctx.currentTime);
      gain.gain.setTargetAtTime(0, ctx.currentTime + 0.03, 0.04);
    };
    navigator.mediaDevices.getUserMedia = async () => out.stream;
    Clock.seek(40); // (away from the preview's own time)
    await UI.openInput('');
  });
  const hush = await page.evaluate(() => listen(1500));
  check(calm(hush), `an open device with nothing to hear: nothing reacts ${say(hush)}`);
  const heard = await page.evaluate(async () => {
    const timer = setInterval(kick, 500);
    const got = await listen(2500);
    clearInterval(timer);
    return got;
  });
  check(heard.pulse > 0.3 && heard.bars > 3, `it reacts to a device with the transport paused ${say(heard)}`);
  await page.waitForTimeout(1500);
  const stopped = await page.evaluate(() => listen(1500));
  check(stopped.pulse < 0.01, `and stops when the device goes quiet ${say(stopped)}`);
  // Gain: after one loud bang, music a tenth as loud barely moves the bars; +20 dB fills them, and nothing else changes it
  const gained = await page.evaluate(async () => {
    const { tops } = Sound.live;
    for (const band of ['bass', 'mid', 'high', 'level']) tops[band] = Math.max(tops[band], 0.0001) * 10;
    const top = async () => {
      const timer = setInterval(kick, 500);
      await new Promise((done) => setTimeout(done, 800)); // (the bars fall back first)
      let most = 0;
      const until = performance.now() + 1500;
      while (performance.now() < until) {
        most = Math.max(most, Sound.live.values.bass);
        await new Promise(requestAnimationFrame);
      }
      clearInterval(timer);
      return most;
    };
    const { gain, gainRow, kinds } = UI.soundUi;
    const before = await top();
    gain.value = 20;
    gain.dispatchEvent(new Event('input'));
    const after = await top();
    const shown =
      !gainRow.hidden && kinds.device.rest.contains(gainRow) && gain.readout.textContent === '+20';
    await UI.openInput(''); // (again: it is kept for this input)
    const kept = Sound.gain();
    UI.refreshInputPop();
    const slider = gain.value;
    const { name } = Sound.live;
    const same = Sound.gainName(`Default - ${name}`) === Sound.gainName(name);
    Sound.setGain(0);
    return { before, after, shown, kept, slider, same };
  });
  check(
    gained.before < 0.25 && gained.after > 0.7,
    `Gain lifts a quiet device's bars (${gained.before.toFixed(2)} → ${gained.after.toFixed(2)} at +20 dB)`
  );
  check(
    gained.shown && gained.kept === 20 && gained.slider === '20' && gained.same,
    `its slider is under Device, and the input keeps it ${JSON.stringify(gained)}`
  );
  const jumped = await page.evaluate(async () => {
    kick();
    await new Promise((done) => setTimeout(done, 1200));
    Clock.seek(0); // (before all the beats it has heard)
    Clock.play();
    const got = await listen(800);
    Clock.pause();
    Sound.closeInput();
    return got;
  });
  check(jumped.pulse < 0.05, `a jump in time brings no beat back ${say(jumped)}`);

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  if (failures.length) {
    console.log(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
})();
