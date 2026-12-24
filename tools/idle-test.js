/* Idle test: what the app does while nothing needs doing. Paused, the preview draws once per change and then its
 * loops sleep; hidden or covered, nothing is drawn or decoded; a countdown redraws only its screens, and only when
 * they change; cells that still show the same frame aren't drawn again, and the picture is the one a full draw
 * gives; what nothing uses is let go of.
 *
 * node tools/idle-test.js (npm test runs it). Needs Playwright (with Chromium) and ffmpeg.
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'test-output', 'idle', 'Clips');
const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

/* six small clips, two at 12 fps (slower than the preview draws) */
function makeClips() {
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 6; i++) {
    const file = path.join(dir, `clip${i}.mp4`);
    if (fs.existsSync(file)) continue;
    const source = `testsrc2=s=320x180:r=${i < 2 ? 12 : 30}:d=8,hue=h=${i * 60}`;
    const args = ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', source];
    execFileSync('ffmpeg', [...args, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '15', file]);
  }
}

(async () => {
  makeClips();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.evaluate(() => {
    localStorage.clear();
    Preview.setSetting('quality', '100'); // (Auto would change the canvas's size on a slow computer)
    Project.data.proxies.make = false;
  });
  await page.locator('#library-actions input[webkitdirectory]').setInputFiles(dir);
  await page.waitForFunction(() => Library.counts().waiting === 0 && Media.clips.size === 6);
  await page.evaluate(() => {
    const project = Project.data;
    project.cols = project.rows = 3;
    Project.resizeCells(project);
    Fill.onePerCell('Clips');
    UI.setView('scenes');
    Project.changed('grid');

    // counts of what the preview does, and pictures to compare
    window.T = { draws: 0, cells: 0, loops: 0 };
    const count = (object, name, key) => {
      const fn = object[name].bind(object);
      object[name] = (...args) => {
        T[key]++;
        return fn(...args);
      };
    };
    count(Preview, 'draw', 'draws');
    count(Preview, 'drawCells', 'cells');
    count(Preview, 'loop', 'loops');
    const small = new OffscreenCanvas(480, 270).getContext('2d', { willReadFrequently: true });
    T.picture = (canvas = Preview.canvas) => {
      small.drawImage(canvas, 0, 0, 480, 270);
      return small.getImageData(0, 0, 480, 270).data;
    };
    // the biggest difference between two pictures (0–255), and how bright one is on average
    T.apart = (a, b) => a.reduce((most, value, i) => Math.max(most, Math.abs(value - b[i])), 0);
    T.bright = (a) => a.reduce((sum, value) => sum + value, 0) / a.length;
    T.wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    T.settled = async () => {
      const catching = () =>
        Preview.players.some((player) => player.layers.some(({ deck }) => deck && deck.caughtUp === false));
      const busy = () => Preview.dirty || Preview.looping || !Preview.settled || catching();
      for (let i = 0; i < 200 && busy(); i++) await T.wait(50);
      await T.wait(150);
    };
    T.count = async (ms) => {
      const from = { ...T };
      await T.wait(ms);
      return { draws: T.draws - from.draws, cells: T.cells - from.cells, loops: T.loops - from.loops };
    };
  });

  /* ── paused ── */
  const paused = await page.evaluate(async () => {
    Clock.seek(2);
    await T.settled();
    const rest = await T.count(1500);
    // decoders catching up after a small jump don't show the frames on the way
    const at = T.draws;
    Clock.seek(3.9);
    await T.settled();
    rest.jump = T.draws - at;
    // dragging a slider: one draw a change, the canvas as it is
    let resets = 0;
    const own = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width');
    Object.defineProperty(Preview.canvas, 'width', {
      configurable: true,
      get: () => own.get.call(Preview.canvas),
      set: (value) => (resets++, own.set.call(Preview.canvas, value)),
    });
    const before = T.picture();
    const from = T.draws;
    for (let i = 1; i <= 5; i++) {
      Project.data.cells[0].brightness = 1 + i / 5;
      Project.changed('cells');
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }
    await T.settled();
    const edit = { draws: T.draws - from, resets, apart: T.apart(before, T.picture()) };
    const shown = T.picture();
    Preview.draw();
    edit.right = T.apart(shown, T.picture());
    Project.data.gap = 40;
    Project.changed('grid');
    edit.grid = resets;
    delete Preview.canvas.width;
    Project.data.gap = 0;
    Project.data.cells[0].brightness = 1;
    Project.changed('grid');
    return { rest, edit };
  });
  check(
    paused.rest.draws === 0 && paused.rest.loops === 0 && paused.rest.jump <= 12,
    `paused, nothing runs (${JSON.stringify(paused.rest)})`
  );
  check(
    paused.edit.draws >= 5 && paused.edit.draws <= 8 && paused.edit.resets === 0 && paused.edit.grid === 1,
    `an edit draws once and keeps the canvas; a new grid resets it (${JSON.stringify(paused.edit)})`
  );
  check(paused.edit.apart > 50 && paused.edit.right === 0, 'and the edit shows');

  // undo hands the preview a new project: a cell whose clip is still loading keeps its picture, never black
  const undone = await page.evaluate(async () => {
    const [a, b] = Project.data.cells;
    [a.source, b.source] = [b.source, a.source];
    Project.changed('cells', { apart: true });
    await T.settled();
    const usual = T.bright(T.picture());
    let darkest = 255;
    Project.undo();
    Clock.seek(6.3);
    for (let i = 0; i < 20; i++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      darkest = Math.min(darkest, T.bright(T.picture()));
    }
    await T.settled();
    return { usual: Math.round(usual), darkest: Math.round(darkest) };
  });
  check(undone.darkest > undone.usual * 0.9, `undo never flashes black (${JSON.stringify(undone)})`);

  // with nothing over the cells they're drawn straight onto the screen; an effect brings the base back, with the
  // pictures of cells that are still seeking
  const direct = await page.evaluate(async () => {
    const seeking = () => {
      for (const player of Preview.players) player.pictures = () => 'keep';
    };
    const found = () => {
      for (const player of Preview.players) delete player.pictures;
    };
    const { look, frame } = Project.data;
    await T.settled();
    const plain = T.picture();
    const out = { basing: Preview.basing, base: Preview.base.width };
    seeking();
    frame.rec = true;
    Preview.draw();
    out.over = Preview.basing && Preview.base.width === Preview.canvas.width;
    out.kept = T.apart(plain, T.picture(Preview.base));
    frame.rec = false;
    Preview.draw();
    out.back = !Preview.basing && T.apart(plain, T.picture());
    look.filter = 'invert';
    Preview.draw();
    out.filtered = T.apart(
      plain.map((v, i) => (i % 4 === 3 ? v : 255 - v)),
      T.picture()
    );
    look.filter = 'none';
    Preview.draw();
    out.again = T.apart(plain, T.picture());
    found();
    return out;
  });
  check(
    !direct.basing &&
      direct.base === 1 &&
      direct.over &&
      direct.kept === 0 &&
      direct.back === 0 &&
      direct.filtered <= 2 &&
      direct.again === 0,
    `a plain grid is drawn straight onto the screen; effects come and go over kept pictures (${JSON.stringify(direct)})`
  );

  // every way to a paused picture ends on the right frame: both decoders, after seeks and after resting
  for (const decode of ['cpu', 'gpu']) {
    const seek = await page.evaluate(async (decode) => {
      Preview.setSetting('decode', decode);
      const out = [];
      for (const time of [5.2, 1.1, 3.7]) {
        Clock.seek(time);
        await T.settled();
        const shown = T.picture();
        await T.wait(400);
        Preview.draw();
        out.push(T.apart(shown, T.picture()));
      }
      const kinds = new Set(
        Preview.players.flatMap((p) => p.decks.filter((d) => d.fileId).map((d) => d.kind))
      );
      // rested: the clips close, the picture stays, an edit elsewhere keeps it, a seek opens them again
      const wait = Preview.REST_AFTER;
      Preview.REST_AFTER = 300;
      const before = T.picture();
      await T.wait(2500);
      const open = Preview.players.flatMap((p) => p.decks).filter((d) => d.fileId).length;
      Project.changed('export');
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const flash = T.apart(before, T.picture());
      Preview.REST_AFTER = wait;
      await T.settled();
      const back = T.apart(before, T.picture());
      return { out, kinds: [...kinds].join(), open, flash, back };
    }, decode);
    check(
      seek.kinds === decode && seek.out.every((apart) => apart <= 2),
      `paused, a seek shows its frame and stays there (${JSON.stringify(seek)})`
    );
    check(
      seek.open === 0 && seek.flash <= 2 && seek.back <= 2,
      `${decode}: clips nobody watches close, their picture stays through an edit and they come back`
    );
  }
  await page.evaluate(() => Preview.setSetting('decode', 'cpu'));

  /* ── the countdown ── */
  const countdown = await page.evaluate(async () => {
    const c = Project.data.countdown;
    const start = Date.now();
    let now = null; // a clock to hold still
    const real = Date.now.bind(Date);
    Date.now = () => (now === null ? real() : now);
    const leave = (seconds) =>
      (Countdown.offset = Countdown.nextMidnight(Date.now(), c.at) - seconds * 1000 - Date.now());
    Object.assign(c, { on: true, clock: 'live', appear: true, buildup: 10, glitches: 0.4 });
    leave(3600);
    Project.changed('countdown');
    await T.settled();
    const hidden = await T.count(1000);
    const quiet = Countdown.quiet(Project.data);
    // an hour's digits, always shown: only the countdown is drawn, 30 times a second, in its cells
    c.appear = false;
    Project.changed('countdown');
    await T.wait(500);
    const shown = await T.count(1500);
    // the picture is what drawing everything gives, at moments across the last minute
    let apart = 0;
    // and through what follows midnight (newyear.js: on every screen, then those let go of again)
    for (const seconds of [50, 20.3, 9.95, 4.1, 0.3, -1, -5, -15, -66, -71, -71.9, -75]) {
      leave(seconds);
      now = real();
      Preview.draw();
      now += 170;
      Preview.draw({ still: true });
      const still = T.picture();
      Preview.draw();
      apart = Math.max(apart, T.apart(still, T.picture()));
      now = null;
    }
    // it wakes by itself when the build-up starts
    c.appear = true;
    c.buildup = 1;
    leave(61.5);
    Project.changed('countdown');
    await T.wait(700);
    const asleep = !Preview.looping;
    await T.wait(1500);
    const woke = Preview.looping;
    c.on = false;
    Countdown.offset = 0;
    Project.changed('countdown');
    Date.now = real;
    return { hidden, quiet: Math.round(quiet / 60000), shown, apart, asleep, woke };
  });
  check(
    countdown.hidden.draws === 0 && countdown.hidden.loops === 0 && countdown.quiet === 50,
    `a countdown with nothing to show yet draws nothing (${JSON.stringify(countdown.hidden)})`
  );
  check(
    countdown.shown.draws >= 15 && countdown.shown.cells === 0,
    `one that shows draws only itself (${JSON.stringify(countdown.shown)})`
  );
  check(countdown.apart === 0, `and looks as when everything is drawn (off by ${countdown.apart})`);
  check(countdown.asleep && countdown.woke, 'it wakes the preview when its build-up starts');

  /* ── playing: cells showing the frame they drew last aren't drawn again ── */
  const playing = await page.evaluate(async () => {
    Clock.seek(0);
    Project.data.cells[2].brightness = 1.4; // one with a colour filter
    Project.data.cells[4].fit = 'contain';
    Project.changed('cells');
    Clock.play();
    await T.wait(700);
    let kept = 0;
    let drawn = 0;
    let apart = 0;
    let frames = 0;
    const cells = Preview.drawCells.bind(Preview);
    await new Promise((resolve) => {
      Preview.drawCells = (project, layout, reuse) => {
        for (const player of Preview.players) {
          const pictures = Object.getPrototypeOf(player).pictures.bind(player);
          player.pictures = (r) => {
            const out = pictures(r);
            out === 'keep' ? kept++ : drawn++;
            return out;
          };
        }
        cells(project, layout, reuse);
        const shown = T.picture(Preview.source);
        for (const player of Preview.players) delete player.pictures;
        cells(project, layout, false);
        apart = Math.max(apart, T.apart(shown, T.picture(Preview.source)));
        if (++frames === 30) resolve();
      };
    });
    delete Preview.drawCells;
    Preview.drawCells = cells;
    Clock.pause();
    return { kept, drawn, apart };
  });
  check(
    playing.kept > 0 && playing.drawn > 0 && playing.apart === 0,
    `a cell is drawn again only when its clip has a new frame, with the same picture (${JSON.stringify(playing)})`
  );

  /* ── hidden or covered ── */
  const hidden = await page.evaluate(async () => {
    const wall = Project.data.wall;
    wall.screens = [0, 4].map((cell, i) => ({
      id: `s${i}`,
      label: String(i + 1),
      cell,
      x: 0.1 + i * 0.4,
      y: 0.3,
      w: 0.3,
      h: 0.3,
      rotate: 0,
    }));
    Project.changed('wall');
    Preview.setSetting('view', 'wall');
    Clock.play();
    await T.wait(400);
    const fed = Preview.players.map((p, i) => (p.layers.length ? i : '')).join('');
    Preview.setSetting('view', 'signal');
    await T.wait(300);
    const all = Preview.players.filter((p) => p.layers.length).length;
    UI.setView('library'); // the composition plays on over the file browser
    Clock.play();
    await T.wait(300);
    const over = (await T.count(700)).draws;
    document.body.classList.add('loop-editing'); // the loop finder's editor covers it
    await T.wait(300);
    const library = await T.count(700);
    const running = Preview.players.flatMap((p) => p.decks).filter((d) => d.fileId && !d.paused).length;
    Clock.pause();
    document.body.classList.remove('loop-editing');
    UI.setView('scenes');
    await T.settled();
    const back = T.bright(T.picture());
    document.body.classList.add('wall-editing');
    Clock.play();
    await T.wait(200);
    const editor = await T.count(500);
    Clock.pause();
    document.body.classList.remove('wall-editing');
    Preview.dirty = true;
    await T.settled();
    return { fed, all, over, library, running, back, editor };
  });
  check(hidden.fed === '04' && hidden.all === 9, `Wall view plays only the cells on screens (${hidden.fed})`);
  check(
    hidden.over > 5 &&
      hidden.library.draws === 0 &&
      hidden.running === 0 &&
      hidden.editor.draws === 0 &&
      hidden.back > 20,
    `hidden or covered, nothing is drawn or decoded, and it comes back (${JSON.stringify(hidden)})`
  );

  /* ── memory: what nothing uses is let go of ── */
  const memory = await page.evaluate(async () => {
    const project = Project.data;
    const wait = Preview.UNUSED_AFTER;
    Preview.UNUSED_AFTER = 300;
    const megabytes = () => {
      const { cur, prev, cells } = Preview.mosh;
      const rings = cells.flatMap((cell) => (cell ? [...cell.ring, cell.hold] : []));
      const canvases = [
        ...Compositor.used.keys(),
        ...[cur, prev, ...rings].map((kept) => kept && kept.canvas),
      ];
      return canvases.reduce((sum, c) => sum + (c ? (c.width * c.height * 4) / 1e6 : 0), 0);
    };
    const effects = (on) => {
      Object.assign(project.swaps, { on, pool: 'library', every: 0.5, transition: 0.3 });
      project.swaps.blends = ['glitch', 'pixelsort', 'waves'];
      Object.assign(project.mosh, { on, trails: 0.5, chance: 0.6, events: ['stutter', 'freeze', 'rewind'] });
      project.look.filter = on ? 'hard' : 'none';
      Project.changed('swaps');
    };
    effects(true);
    Clock.seek(0);
    Clock.play();
    await T.wait(1800);
    const on = megabytes();
    Clock.pause();
    // paused with them on, everything the picture was drawn from stays
    await T.settled();
    const before = T.picture();
    await T.wait(1500);
    Preview.draw();
    const same = T.apart(before, T.picture());
    effects(false);
    project.cells[2].brightness = 1;
    Project.changed('cells');
    await T.wait(2600);
    const off = megabytes();
    // and they come back as they were
    effects(true);
    Clock.play();
    await T.wait(600);
    const again = megabytes();
    Clock.pause();
    effects(false);
    Preview.UNUSED_AFTER = wait;
    return { on, off, same, again };
  });
  check(
    memory.on > 5 && memory.off < 0.1 && memory.again > 1 && memory.same === 0,
    `effects' canvases go when the effects are off (${JSON.stringify(memory)})`
  );

  const sound = await page.evaluate(async () => {
    // a 3 s, 440 Hz WAV
    const rate = 22050;
    const frames = rate * 3;
    const view = new DataView(new ArrayBuffer(44 + frames * 2));
    const text = (at, value) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF');
    view.setUint32(4, 36 + frames * 2, true);
    text(8, 'WAVEfmt ');
    [16, 1].forEach((v, i) => (i ? view.setUint16(20, v, true) : view.setUint32(16, v, true)));
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, frames * 2, true);
    for (let i = 0; i < frames; i++)
      view.setInt16(44 + i * 2, 12000 * Math.sin((i / rate) * 2 * Math.PI * 440), true);
    Sound.REST_AFTER = 200;
    await Sound.loadFile(new File([view.buffer], 'tone.wav'));
    const project = Project.data;
    const first = Array.from(Sound.slice(project, 1, 0.01).getChannelData(0));
    await T.wait(500);
    const kept = !!Sound.buffer;
    project.audio.on = false;
    Project.changed('audio');
    await T.wait(600);
    const off = { buffer: !!Sound.buffer, loaded: Sound.loaded, length: Math.round(Sound.duration) };
    project.audio.on = true;
    Project.changed('audio');
    for (let i = 0; i < 40 && !Sound.buffer; i++) await T.wait(50);
    const second = Array.from(Sound.slice(project, 1, 0.01).getChannelData(0));
    // Play in preview off: not needed either, but a render decodes it again
    project.audio.monitor = false;
    Project.changed('audio');
    await T.wait(600);
    const muted = {
      buffer: !!Sound.buffer,
      active: Sound.active(project),
      text: UI.trackText(project.audio),
    };
    Sound.rendering = true;
    await Sound.decode();
    const rendered = !!Sound.buffer;
    Sound.rendering = false;
    Sound.clear();
    project.audio.on = false;
    project.audio.monitor = true;
    Project.changed('audio');
    return { kept, off, same: String(first) === String(second), muted, rendered };
  });
  check(
    sound.kept && !sound.off.buffer && sound.off.loaded && sound.off.length === 3 && sound.same,
    `a track nothing plays is let go of and decoded again the same (${JSON.stringify(sound)})`
  );
  check(!sound.muted.buffer && sound.muted.active && sound.rendered, 'and a render gets it back');

  const loops = await page.evaluate(async () => {
    UI.setView('library');
    const id = [...Media.clips.keys()][3];
    UI.openLoops(id);
    for (let i = 0; i < 200 && !(LoopFinder.analysis && UI.loopPick); i++) await T.wait(50);
    const { analysis } = LoopFinder;
    const from = Array.from(analysis.matrix);
    const map = () => T.picture(UI.loopEdit.map);
    UI.drawLoopMap();
    const before = map();
    UI.setView('scenes');
    const gone = analysis.matrix === null;
    UI.drawLoopMap();
    const without = T.apart(before, map());
    const score = LoopFinder.candidate(analysis, UI.loopPick.a, UI.loopPick.b).score;
    UI.setView('library');
    for (let i = 0; i < 100 && !analysis.matrix; i++) await T.wait(50);
    const back = analysis.matrix && from.every((value, i) => value === analysis.matrix[i]);
    return { gone, back, without, same: Math.abs(score - UI.loopPick.score) < 1e-6 };
  });
  check(
    loops.gone && loops.back && loops.without === 0 && loops.same,
    `the loop finder's table goes with the Library view and comes back the same (${JSON.stringify(loops)})`
  );

  /* ── a big library: only the rows in view are in the page ── */
  const rows = await page.evaluate(async () => {
    UI.setView('library');
    const [clip] = Media.clips.values();
    for (let i = 0; i < 1500; i++) {
      const name = `many${String(i).padStart(4, '0')}.mp4`;
      Media.clips.set(`Many/${name}`, { ...clip, id: `Many/${name}`, name, folderId: 'Many' });
    }
    UI.refreshBrowser();
    const body = UI.browserUi.rows;
    const pane = body.closest('.br-scroll');
    const names = () =>
      [...body.querySelectorAll('tr:not(.br-blank)')].map((row) => row.cells[0].textContent);
    const top = names();
    const height = pane.scrollHeight;
    // every row turns up while scrolling, in order, where it belongs
    const order = UI.browserLists.all.map((id) => Media.label(Media.clip(id)));
    const seen = new Set();
    let misplaced = 0;
    for (let y = 0; y < height; y += pane.clientHeight * 0.8) {
      pane.scrollTop = y;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const head = UI.browserUi.head.querySelector('th').getBoundingClientRect().bottom;
      const box = pane.getBoundingClientRect();
      const at = document.elementFromPoint(box.x + 60, (head + box.bottom) / 2).closest('tr');
      if (!at || at.classList.contains('br-blank')) misplaced++;
      names().forEach((name) => seen.add(name));
    }
    const all = order.every((name) => seen.has(name));
    // the keys walk past the rows in the page
    UI.browserPick(UI.browserLists.all[0], UI.browserLists.all, {});
    UI.browserPick(UI.browserLists.all[1200], UI.browserLists.all, { shiftKey: true });
    const run = UI.browser.sel.length;
    UI.browserStep(1, false);
    const row = body.querySelector('tr.on');
    const box = pane.getBoundingClientRect();
    const inView =
      !!row &&
      row.getBoundingClientRect().top >= box.top &&
      row.getBoundingClientRect().bottom <= box.bottom + 1;
    const start = performance.now();
    UI.refreshBrowser();
    pane.getBoundingClientRect();
    const ms = performance.now() - start;
    for (const id of [...Media.clips.keys()]) if (id.startsWith('Many/')) Media.clips.delete(id);
    UI.browser.sel = [];
    UI.refreshBrowser();
    UI.setView('scenes');
    return {
      inPage: top.length,
      all,
      misplaced,
      run,
      inView,
      picked: UI.browser.sel.length,
      ms: Math.round(ms),
    };
  });
  check(
    rows.inPage < 200 && rows.all && rows.misplaced === 0 && rows.run === 1201 && rows.inView,
    `1,506 files: only the rows in view are built (${JSON.stringify(rows)})`
  );

  /* ── proxies: a limit on the disk they take ── */
  const proxies = await page.evaluate(async () => {
    const clip = Media.clip([...Media.clips.keys()][0]);
    const old = (n, days, key = `Gone/${n}.mp4|9|9|240`) => ({
      key,
      id: key.split('|').slice(0, 3).join('|'),
      height: 240,
      size: 3e8,
      blob: new Blob(['x']),
      made: Date.now() - days * 86400000,
      name: `${n}.mp4`,
    });
    const mine = `${ProxyMaker.identity(clip)}|240`;
    for (const record of [old(1, 90), old(2, 80), old(3, 70), old(4, 60), old('mine', 99, mine)])
      await ProxyStore.put(record);
    ProxyMaker.touch('Gone/1.mp4|9|9|240'); // the oldest, but used today
    await ProxyMaker.measure();
    const none = await ProxyMaker.prune(); // 1.5 GB: under the 10 GB it starts with
    const all = { ...ProxyMaker.stored };
    // keeping one counts along without reading them all, and replaces the clip's other sizes
    let reads = 0;
    const whole = ProxyStore.all.bind(ProxyStore);
    ProxyStore.all = () => (reads++, whole());
    await ProxyMaker.keep({ ...old('mine', 0, `${ProxyMaker.identity(clip)}|360`), size: 1e8 });
    const counted = { ...ProxyMaker.stored };
    const readAll = reads;
    ProxyStore.all = whole;
    await ProxyMaker.measure();
    const right = JSON.stringify(counted) === JSON.stringify(ProxyMaker.stored);
    const went = await ProxyMaker.setLimit(1);
    const left = (await ProxyStore.all())
      .map((r) => r.name.replace('.mp4', ''))
      .sort()
      .join();
    const limit = ProxyMaker.limit;
    await ProxyStore.remove((await ProxyStore.all()).map((r) => r.key));
    return { none, all, readAll, right, went, left, limit };
  });
  check(
    proxies.none === 0 && proxies.all.count === 5 && proxies.readAll === 0 && proxies.right,
    `stored proxies are counted along as they're made (${JSON.stringify(proxies)})`
  );
  check(
    proxies.went === 2 && proxies.left === '1,4,mine' && proxies.limit === 1,
    'over the limit, the ones used longest ago go, never those of clips in the library'
  );

  // an edit redoes only what it changed: the ruler, the scene list and the batch list stay
  const edits = await page.evaluate(() => {
    const p = Project.data;
    const { scenes, batch } = p;
    const data = Object.fromEntries(SCENE_KEYS.map((key) => [key, structuredClone(p[key])]));
    p.scenes = ['A', 'B'].map((name) => ({ id: name, name, data: structuredClone(data) }));
    p.batch = { sources: ['working', 'A', 'gone'], copies: 3, fourThree: 'both' };
    Project.changed('all');
    const list = UI.scenesUi.list;
    const [row, ticks] = [list.firstChild, UI.batchUi.list.firstChild];
    const { drawRuler } = UI;
    let rulers = 0;
    UI.drawRuler = () => rulers++;
    p.look.grain = 0.2;
    Project.changed('look');
    const same = list.firstChild === row && UI.batchUi.list.firstChild === ticks && !rulers;
    p.exportDuration += 1;
    Project.changed('export');
    UI.drawRuler = drawRuler;
    p.scenes[0].name = 'C';
    Project.changed('scenes', { apart: true });
    const renamed = list.querySelector('input').value;
    Project.undo(); // the rows must work on the project as it is now, not the one before
    const fresh = list.firstChild !== row && list.querySelector('input').value === 'A';
    list.querySelectorAll('button')[0].click();
    const copied = Project.data.scenes.length;
    const count = Batch.count(Project.data) === Batch.variations(Project.data).length;
    const n = Batch.count(Project.data);
    Object.assign(Project.data, { scenes, batch });
    Project.changed('all');
    return { same, rulers, renamed, fresh, copied, count, n };
  });
  check(
    edits.same && edits.rulers === 1 && edits.renamed === 'C' && edits.fresh && edits.copied === 3,
    `an edit redoes only what it changed (${JSON.stringify(edits)})`
  );
  check(edits.count && edits.n === 12, `batch renders are counted without making them (${edits.n})`);

  // a frame that fails doesn't stop playback, and edits are saved once for a run of them
  const steady = await page.evaluate(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const { finish } = Compositor;
    UI.setView('scenes');
    Clock.play();
    await wait(300);
    let failed = 0;
    Compositor.finish = function (ctx) {
      failed++;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 1, 1);
      ctx.clip();
      throw new Error('a frame failed on purpose');
    };
    Project.data.look.grain = 0.3; // (something over the cells, so finish is needed)
    Project.changed('look');
    await wait(500);
    Compositor.finish = finish;
    const before = Preview.lastDraw;
    await wait(400);
    const on = Preview.lastDraw > before + 200;
    Clock.pause();
    Preview.ctx.setTransform(1, 0, 0, 1, 0, 0);
    Preview.ctx.fillStyle = '#f00';
    Preview.ctx.fillRect(0, 0, 50, 50);
    const unclipped = Preview.ctx.getImageData(40, 40, 1, 1).data[0] === 255;
    Preview.dirty = true;

    const { write } = Saved;
    let writes = 0;
    let full = false;
    Saved.write = (key, value) => (
      key === Project.KEY && writes++, full ? false : write.call(Saved, key, value)
    );
    for (let i = 0; i < 20; i++) {
      Project.data.look.grain = i / 40;
      Project.changed('look');
    }
    const atOnce = writes;
    await wait(400);
    const once = writes;
    const kept = Saved.read(Project.KEY).look.grain === 19 / 40;
    full = true;
    Project.changed('look');
    await wait(400);
    const says = $('#project-status').textContent;
    full = false;
    Project.changed('look');
    await wait(400);
    Saved.write = write;
    return { failed, on, unclipped, atOnce, once, kept, says, after: $('#project-status').textContent };
  });
  const purpose = errors.filter((error) => /on purpose/.test(error)).length;
  check(
    steady.failed > 3 && steady.on && steady.unclipped && purpose === 1,
    `a frame that fails doesn't stop the show (${steady.failed} failed, reported ${purpose}×)`
  );
  check(steady.atOnce === 0 && steady.once === 1 && steady.kept, 'twenty quick edits are saved once');
  check(/storage is full/.test(steady.says) && !steady.after, `it says when it can't save (${steady.says})`);
  errors.splice(0, errors.length, ...errors.filter((error) => !/on purpose/.test(error)));

  check(!errors.length, `no page errors (${errors.join(' | ')})`);
  await browser.close();
  console.log(failures.length ? `\n${failures.length} failed` : '\nall idle checks passed');
  process.exit(failures.length ? 1 : 0);
})();
