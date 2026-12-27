/* secondscreen-test.js: what goes out (js/program.js) on other monitors (js/secondscreen.js), from the Render view. No clips.
 *
 *   node tools/secondscreen-test.js
 *
 * Chrome with three monitors, from a file address. Source: each kind shows what it says and renders the same. Screens: the
 * monitors are listed after a click, a window opens on the one clicked, a key makes it full screen and later ones are the
 * app's; two at once; drawn once while the preview shows the same, sharp, never the 4:3 or Wall view, also while covered
 * here and with the app minimised; the sequence stays out while a scene is edited, without a blink on the way; it sleeps
 * when nothing moves; closed, all is as before; without the permission there is one window.
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (name, ok, more = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (${JSON.stringify(more)})`}`);
};

(async () => {
  const browser = await chromium.launch({
    channel: 'chromium', // (the headless shell knows no second monitor)
    args: ['--enable-unsafe-swiftshader', '--screen-info={0,0 1600x900}{1600,0 1920x1080}{3520,0 1280x720}'],
  });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.stack));
  const cdp = await context.newCDPSession(page);
  const { targetInfo } = await cdp.send('Target.getTargetInfo');
  const allow = (permissions) =>
    cdp.send('Browser.grantPermissions', { permissions, browserContextId: targetInfo.browserContextId });
  await allow(['windowManagement']);
  const address = `file://${path.join(__dirname, '..', 'index.html')}`;
  await page.goto(`${address}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveUi && Project.data);
  const wait = (ms) => page.waitForTimeout(ms);

  await page.evaluate(() => {
    Preview.setSetting('quality', '100');
    const P = Project.data;
    const look = Object.values(GEN_LOOKS)[0][1];
    P.generators = Generators.normalise([
      { ...Generators.defaults(), ...GEN_LOOK_BASE, ...look, id: 'one', name: 'one', seed: 7 },
      { ...Generators.defaults(), ...GEN_LOOK_BASE, ...look, id: 'two', name: 'two', seed: 90 },
    ]);
    Object.assign(P, { width: 1920, height: 1080, cols: 2, rows: 2, fps: 30, exportDuration: 30 });
    P.look.vignette = 0.4;
    P.wall = Object.assign(Wall.defaults(), Wall.plan('column', 4)); // (cell 4 feeds none of its screens)
    P.cells = Array.from({ length: 4 }, () => ({ ...newCell(), source: { kind: 'gen', id: 'one' } }));
    Schedule.mediaChanged();
    Project.changed('cells');
    // how far two canvases are apart, 0–255 a value, on 96 × 54 points
    window.apart = (a, b) => {
      const read = (from) => {
        const ctx = new OffscreenCanvas(96, 54).getContext('2d', { willReadFrequently: true });
        ctx.drawImage(from, 0, 0, 96, 54);
        return ctx.getImageData(0, 0, 96, 54).data;
      };
      const [one, two] = [read(a), read(b)];
      return one.reduce((sum, value, i) => sum + Math.abs(value - two[i]), 0) / one.length;
    };
    window.out = (n = 0) => [...SecondScreen.outputs.values()][n].canvas;
    window.copy = (from) => {
      const to = new OffscreenCanvas(from.width, from.height);
      to.getContext('2d').drawImage(from, 0, 0);
      return to;
    };
    window.lit = (canvas) => apart(canvas, new OffscreenCanvas(9, 9));
  });
  await wait(1500);

  /* ── opened ── */
  const before = await page.evaluate(() => Preview.canvas.width);
  const monitor = (name) => page.locator('#screens button.screen', { hasText: name });
  const source = (name) => page.locator('#program .toggles button', { hasText: name });
  await page.evaluate(() => UI.setView('render'));
  await wait(400);
  check(
    'no monitor is listed until asked for',
    (await page.locator('#screens button.screen:visible').count()) === 0
  );
  await page.click('#screens button:has-text("Find")');
  await page.waitForFunction(() => SecondScreen.details);
  const listed = await page.locator('#screens button.screen').allTextContents();
  check(
    'then all three are, with their sizes',
    listed.length === 3 &&
      /this one/.test(listed[0]) &&
      /1920 × 1080/.test(listed[1]) &&
      /1280/.test(listed[2]),
    listed
  );
  const opening = context.waitForEvent('page');
  await monitor('Monitor 2').click();
  const output = await opening;
  await page.waitForFunction(() => SecondScreen.on && out().width > 300);
  await wait(800);
  const place = await page.evaluate(() => ({ x: SecondScreen.win.screenX, w: SecondScreen.win.innerWidth }));
  check('it opens on the other monitor, filling it', place.x === 1600 && place.w === 1920, place);
  await output.keyboard.press('Enter');
  await wait(1200);
  const full = await page.evaluate(() => ({
    full: !!SecondScreen.win.document.fullscreenElement,
    controls: !!document.fullscreenElement,
    width: out().width,
    preview: Preview.canvas.getBoundingClientRect().width,
    apart: apart(out(), Preview.canvas),
    lit: lit(out()),
  }));
  check('the next key makes it full screen, the controls stay', full.full && !full.controls, full);
  check('its picture is drawn for its size', full.width >= 1850, full);
  check('it shows the composition', full.apart === 0 && full.lit > 1, full);
  check('the preview here is as big as before', Math.abs(full.preview - before) <= 2, [full, before]);

  await output.keyboard.press('Space');
  await wait(500);
  check('keys pressed there are the app’s', await page.evaluate(() => Clock.playing));

  /* ── what it shows ── */
  const moving = () =>
    page.evaluate(async () => {
      const count = Preview.lastDraw;
      const from = out();
      const then = new OffscreenCanvas(from.width, from.height);
      then.getContext('2d').drawImage(from, 0, 0);
      const time = Clock.time;
      await new Promise((resolve) => {
        const poll = new MessageChannel(); // (timers are slow in a minimised window)
        const end = performance.now() + 2500;
        poll.port1.onmessage = () => (performance.now() > end ? resolve() : poll.port2.postMessage(0));
        poll.port2.postMessage(0);
      });
      return { drew: Preview.lastDraw > count, went: Clock.time - time, apart: apart(then, from) };
    });
  await page.evaluate(() => UI.setView('sources'));
  await page.evaluate(() => UI.showMiddle('live'));
  await wait(600);
  const covered = await moving();
  check('it plays on under the Live view', covered.drew && covered.apart > 0.05, covered);
  await page.evaluate(() => {
    UI.showMiddle('composition');
    UI.setView('scenes');
  });

  // (Chrome without a real desktop hides no window: the app is told it's hidden, and its frames stop, as they would)
  const hide = (hidden) =>
    page.evaluate((on) => {
      window.frames0 ||= window.requestAnimationFrame;
      window.requestAnimationFrame = on ? () => 0 : window.frames0;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => on });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  const minimised = await moving();
  check('and with the app minimised', minimised.went > 0.4 && minimised.apart > 0.05, minimised);
  await hide(false);
  const back = await moving();
  check('and once it’s back', back.drew && back.went > 0.4, back);

  await page.evaluate(() => Clock.pause());
  const views = {};
  for (const view of ['monitors', 'wall', 'signal']) {
    await page.evaluate((name) => Preview.setSetting('view', name), view);
    await wait(700);
    views[view] = await page.evaluate(() => {
      const now = out();
      window.signal ||= (() => {
        const copy = new OffscreenCanvas(now.width, now.height);
        copy.getContext('2d').drawImage(now, 0, 0);
        return copy;
      })();
      return { there: apart(now, signal), here: apart(Preview.canvas, signal) };
    });
  }
  check(
    '4:3 and Wall view stay on this screen',
    Object.values(views).every((view) => view.there < 0.5) &&
      views.monitors.here > 1 &&
      views.wall.here > 1 &&
      views.signal.here < 0.5,
    views
  );
  await wait(6000);
  check('paused, it sleeps', await page.evaluate(() => !Preview.looping));

  /* ── what goes out ── */
  await page.evaluate(() => UI.setView('render'));
  await source('Live').click();
  await wait(1500);
  const live = await page.evaluate(() => ({
    cells: Preview.shown.cells.length,
    over: Preview.shown.look.vignette,
    apart: apart(out(), Preview.canvas),
    lit: lit(out()),
    feed: !!SecondScreen.feed,
  }));
  check('Live: one source fills it, nothing over it', live.cells === 1 && !live.over && live.lit > 1, live);
  check('the preview shows the same, drawn once', live.apart < 0.5 && !live.feed, live);
  const other = await page.evaluate(async () => {
    const was = copy(out());
    const which = UI.programUi.which;
    which.value = 'two';
    which.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return { apart: apart(was, out()), id: Program.picked().id };
  });
  check('another source can be picked', other.id === 'two' && other.apart > 0.5, other);
  const file = await page.evaluate(async () => {
    const project = Program.project();
    let [canvas, picture] = [];
    const output = {
      start: (_, made) => void (canvas = made),
      add: () => void (picture = copy(canvas)),
      finish: () => '',
      abort: () => {},
    };
    Clock.seek(0);
    await new Promise((resolve) => setTimeout(resolve, 900));
    await Exporter.render(project, output, () => {}, {
      first: 0,
      last: 1,
      total: Exporter.whole(project).total,
    });
    return { apart: apart(picture, out()), lit: lit(picture), name: project.renderName };
  });
  check(
    'a file of it is the same picture',
    file.apart < 3 && file.lit > 1 && /live-two/.test(file.name),
    file
  );

  // two scenes, and a sequence of the first
  await page.evaluate(() => {
    const P = Project.data;
    P.look.vignette = 0;
    const scene = (id, gen) => {
      P.cells = Array.from({ length: 4 }, () => ({
        ...newCell(),
        source: { kind: 'gen', id: gen },
        synced: true,
        seed: 3,
      }));
      return { id, name: id, data: Scenes.snapshot(P) };
    };
    P.scenes = [scene('first', 'one'), scene('second', 'two')];
    P.openScene = 'second';
    P.timeline.bars = [
      { id: 'bar', kind: 'scene', scene: 'first', claim: 'all', layer: 0, start: 0, length: 20 },
    ];
    Schedule.mediaChanged();
    Project.changed('all');
  });
  await source('Sequencer').click();
  await wait(1200);
  const sequence = await page.evaluate(() => {
    window.first = copy(out());
    return {
      from: Program.picked().from,
      on: Scenes.on(Program.project()),
      lit: lit(first),
      item: Preview.shown.sceneItem,
    };
  });
  check(
    'Sequencer: the sequence is out',
    sequence.from === 'sequence' && sequence.on && sequence.lit > 1,
    sequence
  );
  // every picture the monitor is given on the way to Scenes and back
  await page.evaluate(() => {
    window.seen = [];
    const show = SecondScreen.show;
    SecondScreen.show = function (stage) {
      show.call(this, stage);
      seen.push(apart(out(), first));
    };
    UI.setView('scenes');
  });
  await wait(1500);
  await page.evaluate(() => {
    Project.data.look.hue = 90;
    Project.changed('look');
  });
  await wait(800);
  const parted = await page.evaluate(() => ({
    from: Program.picked().from,
    feed: !!SecondScreen.feed,
    out: apart(out(), first),
    here: apart(Preview.canvas, first),
    worst: Math.max(...seen),
    wide: out().width,
  }));
  check(
    'it stays out while a scene is edited',
    parted.from === 'sequence' && parted.feed && parted.out < 0.5,
    parted
  );
  check('which only shows here, and the monitor stays sharp', parted.here > 1 && parted.wide >= 1850, parted);
  await page.evaluate(() => UI.setView('render'));
  await wait(1500);
  const met = await page.evaluate(() => ({
    feed: !!SecondScreen.feed,
    on: Project.data.timeline.on,
    worst: Math.max(...seen),
    count: seen.length,
    here: apart(Preview.canvas, first),
  }));
  check('back in Render it is drawn once again', !met.feed && met.on && met.here < 1, met);
  check('nothing blinked on the way', met.worst < 0.5 && met.count > 0, met);
  // the same while it plays: never dark
  const dark = await page.evaluate(async () => {
    const rest = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    let least = Infinity;
    const show = SecondScreen.show;
    SecondScreen.show = function (stage) {
      show.call(this, stage);
      least = Math.min(least, lit(out()));
    };
    Clock.play();
    await rest(1200);
    for (const view of ['scenes', 'render', 'sources', 'render']) {
      UI.setView(view);
      await rest(900);
    }
    Clock.pause();
    SecondScreen.show = show;
    Clock.seek(0);
    return { least, usual: lit(first) };
  });
  check('nor while it plays', dark.least > dark.usual / 3, dark);
  await source('Scenes').click();
  await wait(1200);
  const scene = await page.evaluate(() => ({ on: Project.data.timeline.on, out: apart(out(), first) }));
  check('Scenes: the open scene is out', !scene.on && scene.out > 1, scene);
  const saved = await page.evaluate(async () => {
    const which = UI.programUi.which;
    which.value = 'first';
    which.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return {
      out: apart(out(), first),
      open: Project.data.openScene,
      source: Project.data.cells[0].source.id,
    };
  });
  check(
    'or a saved one, without opening it',
    saved.out < 0.5 && saved.open === 'second' && saved.source === 'two',
    saved
  );
  const older = await page.evaluate(() => {
    const old = JSON.parse(JSON.stringify(Project.data));
    delete old.program;
    const one = Project.normalise(JSON.parse(JSON.stringify(old))).program.from;
    old.timeline.on = true;
    return [one, Project.normalise(old).program.from];
  });
  check('older projects send out what they rendered', older.join() === 'scene,sequence', older);
  await page.evaluate(() => {
    Project.data.program.live = 'gone';
    Project.data.program.from = 'camera';
    Project.changed('export');
  });
  check(
    'a kind with nothing in it falls back to Scenes',
    await page.evaluate(() => Program.picked().from === 'scene')
  );

  /* ── two monitors, and closed ── */
  const third = context.waitForEvent('page');
  await monitor('Monitor 3').click();
  await third;
  await wait(1200);
  const both = await page.evaluate(() => ({
    n: SecondScreen.outputs.size,
    apart: apart(out(0), out(1)),
    lit: lit(out(1)),
    x: [...SecondScreen.outputs.values()][1].win.screenX,
  }));
  check(
    'two monitors at once show the same',
    both.n === 2 && !both.apart && both.lit > 1 && both.x === 3520,
    both
  );
  await monitor('Monitor 3').click();
  await monitor('Monitor 2').click();
  await wait(800);
  const after = await page.evaluate(() => ({ on: SecondScreen.on, width: Preview.canvas.width }));
  check('clicked again they close, the preview is as before', !after.on && after.width === before, [
    after,
    before,
  ]);

  // without the permission, and closed from its own title bar
  await allow([]);
  await page.evaluate(() => {
    SecondScreen.details = null;
    window.getScreenDetails = () => Promise.reject(new Error('no'));
    return SecondScreen.find();
  });
  const again = context.waitForEvent('page');
  await monitor('Window').click();
  const small = await again;
  await page.waitForFunction(() => SecondScreen.on);
  await wait(500);
  check(
    'without the permission there is a window to drag',
    await page.evaluate(() => SecondScreen.win.screenX < 1600)
  );
  await small.close();
  await wait(500);
  const shut = await page.evaluate(() => ({ on: SecondScreen.on, width: Preview.canvas.width }));
  check('closing the window itself ends it', !shut.on && shut.width === before, [shut, before]);
  check('no errors', !errors.length, errors);

  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
