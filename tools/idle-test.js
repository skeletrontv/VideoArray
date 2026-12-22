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
  await page.goto('file://' + path.join(root, 'index.html'));
  await page.evaluate(() => {
    localStorage.clear();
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
      for (let i = 0; i < 100 && (Preview.dirty || Preview.looping || !Preview.settled); i++)
        await T.wait(50);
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
    paused.rest.draws === 0 && paused.rest.loops === 0,
    `paused, nothing runs (${JSON.stringify(paused.rest)})`
  );
  check(
    paused.edit.draws >= 5 && paused.edit.draws <= 8 && paused.edit.resets === 0 && paused.edit.grid === 1,
    `an edit draws once and keeps the canvas; a new grid resets it (${JSON.stringify(paused.edit)})`
  );
  check(paused.edit.apart > 50 && paused.edit.right === 0, 'and the edit shows');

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
    for (const seconds of [50, 20.3, 9.95, 4.1, 0.3]) {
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
    UI.setView('library');
    Clock.play(); // Space works there too
    await T.wait(300);
    const library = await T.count(700);
    const running = Preview.players.flatMap((p) => p.decks).filter((d) => d.fileId && !d.paused).length;
    Clock.pause();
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
    return { fed, all, library, running, back, editor };
  });
  check(hidden.fed === '04' && hidden.all === 9, `Wall view plays only the cells on screens (${hidden.fed})`);
  check(
    hidden.library.draws === 0 && hidden.running === 0 && hidden.editor.draws === 0 && hidden.back > 20,
    `hidden or covered, nothing is drawn or decoded, and it comes back (${JSON.stringify(hidden)})`
  );

  check(!errors.length, `no page errors (${errors.join(' | ')})`);
  await browser.close();
  console.log(failures.length ? `\n${failures.length} failed` : '\nall idle checks passed');
  process.exit(failures.length ? 1 : 0);
})();
