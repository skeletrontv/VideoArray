/* Checks live cameras (cameras.js, the Cameras view) with Chrome's fake devices: one opened once for many cells, a 2×2
 * feed split into four, trims and mirror, what is drawn while paused, devices matched again, and black in renders.
 * Needs ffmpeg for the 2×2 feed. Part of `npm test`.
 *
 *   node tools/cameras-test.js
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'test-output', 'cameras');
let failed = 0;
const check = (ok, name) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed++;
};

/* four quarters, red green / blue yellow, each with a grey strip down its left quarter, and a white box moving
   through the red one */
function makeFeed() {
  const file = path.join(dir, 'grid.y4m');
  fs.mkdirSync(dir, { recursive: true });
  const [W, H] = [640, 360];
  const quarters = [
    ['0xd02020', 0, 0],
    ['0x20b020', W / 2, 0],
    ['0x2030d0', 0, H / 2],
    ['0xd0c020', W / 2, H / 2],
  ];
  const boxes = quarters.flatMap(([colour, x, y]) => [
    `drawbox=x=${x}:y=${y}:w=${W / 2}:h=${H / 2}:color=${colour}:t=fill`,
    `drawbox=x=${x}:y=${y}:w=${W / 8}:h=${H / 2}:color=0x808080:t=fill`,
  ]);
  const input = `color=black:s=${W}x${H}:r=30:d=1`;
  const move = `[a][b]overlay=x='100+n*4':y=20`;
  const filter = `[0]${boxes.join(',')}[a];color=white:s=20x20:r=30:d=1[b];${move},format=yuv420p`;
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    input,
    '-filter_complex',
    filter,
    file,
  ]);
  return file;
}

const open = async (args, before) => {
  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', ...args],
  });
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  const errors = [];
  await context.addInitScript(() => {
    window.media = []; // what was asked for
    const { mediaDevices } = navigator;
    for (const name of ['getUserMedia', 'getDisplayMedia']) {
      const ask = mediaDevices[name].bind(mediaDevices);
      mediaDevices[name] = (wanted) => {
        media.push(['video', 'audio'].filter((kind) => wanted[kind]).join());
        return ask(wanted);
      };
    }
  });
  if (before) await context.addInitScript(before);
  const load = async (hash = '#continue') => {
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    await page.goto('file://' + path.join(root, 'index.html') + hash);
    await page.evaluate(() => {
      window.wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      window.until = async (test, ms = 8000) => {
        const end = performance.now() + ms;
        while (!test() && performance.now() < end) await wait(30);
        return !!test();
      };
      // a cell's colour at a place in it (0–1 each way), as one of the feed's
      window.at = (index, x = 0.6, y = 0.7) => {
        const { x: left, y: top, w, h } = Preview.drawLayout.rects[index];
        const place = [(left + w * x) * Preview.scale, (top + h * y) * Preview.scale].map(Math.floor);
        const [r, g, b] = Preview.ctx.getImageData(...place, 1, 1).data;
        if (Math.max(r, g, b) < 30) return 'black';
        if (Math.max(r, g, b) - Math.min(r, g, b) < 30) return 'grey';
        return r > 150 && g > 150
          ? 'yellow'
          : r > 150
            ? 'red'
            : g > 120
              ? 'green'
              : b > 150
                ? 'blue'
                : 'other';
      };
      Preview.setSetting('quality', '100');
    });
    return page;
  };
  return { browser, load, errors };
};

/* In the page: cameras as Chrome gives them to a page opened from a folder. The list stays blank whatever is allowed,
   and an opened camera has an id that lasts (the fake permission used here shows the list, and changes the ids with
   every page: the names stand in for them). */
const asFromFolder = () => {
  const { mediaDevices } = navigator;
  const list = mediaDevices.enumerateDevices.bind(mediaDevices);
  const get = mediaDevices.getUserMedia.bind(mediaDevices);
  window.asked = [];
  window.picks = 'fake_device_0'; // the one the user picks in Chrome's question
  mediaDevices.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: '', label: '' }];
  mediaDevices.getUserMedia = async (wanted) => {
    const { deviceId } = wanted.video;
    asked.push(deviceId ? 'id' : 'any');
    const label = deviceId ? deviceId.exact : picks;
    const real = (await list()).find((device) => device.kind === 'videoinput' && device.label === label);
    const exact = real ? real.deviceId : 'none'; // (Chrome's own error)
    const stream = await get({ ...wanted, video: { ...wanted.video, deviceId: { exact } } });
    const [track] = stream.getVideoTracks();
    const settings = track.getSettings.bind(track);
    track.getSettings = () => ({ ...settings(), deviceId: label });
    return stream;
  };
};

(async () => {
  /* ── a 2×2 feed ── */
  const feed = makeFeed();
  const grid = await open([
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-video-capture=${feed}`,
  ]);
  let page = await grid.load();
  await page.keyboard.press('4');
  await page.click('#cameras button.icon:not(.take-out)');
  const first = await page.evaluate(async () => {
    const out = { view: UI.view, live: await until(() => /^Live/.test(UI.camerasUi.status.textContent)) };
    let opened = 0;
    const { mediaDevices } = navigator;
    const get = mediaDevices.getUserMedia.bind(mediaDevices);
    mediaDevices.getUserMedia = (wanted) => (opened++, get(wanted));
    // one camera in every cell: one device, one video
    for (const cell of Project.data.cells) cell.source = { kind: 'camera', id: Project.data.cameras[0].id };
    Project.changed('cells');
    await wait(400);
    out.videos = document.querySelectorAll('#video-holder video').length;
    out.opened = opened;
    out.whole = [at(0, 0.3, 0.3), at(0, 0.8, 0.3), at(0, 0.3, 0.8), at(5, 0.8, 0.8)].join();
    return out;
  });
  check(first.view === 'cameras' && first.live, 'key 4, then +: the one camera there is starts by itself');
  check(
    first.videos === 1 && first.opened === 0 && first.whole === 'red,green,blue,yellow',
    `one device and one video feed all 16 cells (${JSON.stringify(first)})`
  );

  await page.click('#cameras .toggles button[data-value="2x2"]');
  const split = await page.evaluate(async () => {
    await until(() => Cameras.feeds.size && [...Cameras.feeds.values()][0].state === 'live');
    const { cameras, inputs } = Project.data;
    const out = { names: cameras.map((camera) => camera.name).join(), size: inputs[0].size };
    out.kept = Project.data.cells[3].source.id === cameras[0].id;
    UI.dealCameras();
    await wait(400);
    out.dealt = [0, 1, 2, 3, 4].map((i) => at(i)).join();
    out.edges = [0, 1, 2, 3].map((i) => at(i, 0.1)).join();
    out.fills = [at(0, 0.98, 0.98), at(1, 0.98, 0.02), at(2, 0.98, 0.98)].join();
    UI.cameraId = cameras[1].id;
    cameras[1].mirror = true; // the strip goes to the right
    cameras[2].trim.left = 0.3; // and off this one
    Project.changed('cameras');
    await wait(300);
    out.mirror = [at(1, 0.1), at(1, 0.9)].join();
    out.trim = at(2, 0.05);
    out.ratio = Cameras.picture({ clip: { live: cameras[2].id } }, Project.data).width;
    out.tiles = UI.camerasUi.tiles.children.length;
    // back to one, and undone
    Cameras.split(inputs[0], 'whole');
    out.one = [Project.data.cameras.length, Media.sourceExists(Project.data.cells[1].source)].join();
    Project.undo();
    out.undone = [Project.data.cameras.length, Project.data.cameras[2].trim.left].join();
    await wait(300);
    out.again = [0, 1, 2, 3].map((i) => at(i)).join();
    return out;
  });
  check(
    split.names === 'CAM 1,CAM 2,CAM 3,CAM 4' && split.kept && split.size === 1080,
    'split into four cameras'
  );
  check(
    split.dealt === 'red,green,blue,yellow,red' && split.edges === 'grey,grey,grey,grey',
    `each cell shows its own quarter, no more and no less (${split.dealt}; ${split.edges}; ${split.fills})`
  );
  check(split.fills === 'red,green,blue', 'up to its edges');
  check(
    split.mirror === 'green,grey' && split.trim === 'blue',
    `mirror and trim (${split.mirror}; ${split.trim})`
  );
  check(split.ratio === 1920 && split.tiles === 4, 'outside the preview a camera is a black picture');
  check(
    split.one === '1,false' && split.undone === '4,0.3' && split.again === 'red,green,blue,yellow',
    `one again, and undo (${split.one}; ${split.undone}; ${split.again})`
  );

  // cameras do what clips do: 4:3, filters, folders, spans, matrix groups, scenes
  const asClips = await page.evaluate(async () => {
    const p = Project.data;
    const out = {};
    const [one, two] = p.cameras;
    p.cameras.forEach((camera) => Object.assign(camera, { mirror: false }));
    p.swaps.on = false;
    p.look.filter = 'bw';
    Project.changed('look');
    await wait(200);
    out.filter = at(0);
    p.look.filter = 'none';
    p.bins.push({ id: 'b', name: 'Mix', parent: '', path: '', clipIds: [two.id, one.id] });
    p.cells[0].source = { kind: 'bin', id: 'b' };
    Project.changed('bins');
    await wait(200);
    out.bin = [at(0), Media.sourceName(p.cells[1].source)].join();
    out.picker = [...document.querySelectorAll('#cell-source option')].filter((o) =>
      /^camera:/.test(o.value)
    ).length;
    p.wall.screens = [0, 1].map((cell) => ({
      id: `s${cell}`,
      label: '',
      cell,
      x: cell * 0.5,
      y: 0,
      w: 0.5,
      h: 0.5,
      rotate: 0,
    }));
    p.cells[0].source = { kind: 'camera', id: one.id };
    p.cells[0].matrix = p.cells[1].matrix = 'A';
    Project.changed('cells');
    await wait(200);
    out.matrix = [at(0, 0.1), at(0, 0.8), at(1, 0.1), at(1, 0.8)].join();
    p.cells[0].matrix = p.cells[1].matrix = '';
    Project.changed('cells');
    // the project as it's saved and read again
    const back = Project.normalise(JSON.parse(JSON.stringify(p)));
    out.saved = JSON.stringify([back.inputs, back.cameras]) === JSON.stringify([p.inputs, p.cameras]);
    out.missing = Bundle.missing(p).length;
    return out;
  });
  check(asClips.filter === 'grey', 'the colour filter colours them');
  check(
    asClips.bin === 'green,◉ CAM 2' && asClips.picker === 4,
    `in folders and the source picker (${asClips.bin})`
  );
  check(asClips.matrix === 'grey,red,red,red', `one spread over a matrix group (${asClips.matrix})`);
  check(asClips.saved && asClips.missing === 0, 'saved with the project');

  // paused: live, only the cells with cameras drawn, and nothing at all once none shows
  const paused = await page.evaluate(async () => {
    const p = Project.data;
    const out = {};
    const [input] = p.inputs;
    const feed = () => Cameras.feeds.get(input.id);
    UI.setView('scenes');
    p.cells.forEach((cell, i) => (cell.source = i === 0 ? { kind: 'camera', id: p.cameras[0].id } : null));
    Project.changed('cells');
    await wait(500);
    const count = { draws: 0, cells: 0, loops: 0 };
    const { drawFrame, loop } = Preview;
    const { cells } = Compositor;
    Preview.drawFrame = function (options) {
      count.draws++;
      return drawFrame.call(this, options);
    };
    Preview.loop = function (now) {
      count.loops++;
      return loop.call(this, now);
    };
    Compositor.cells = function (ctx, project, layout, layersFor, ...rest) {
      const counted = (i) => {
        const layers = layersFor(i);
        if (layers !== 'keep' && layers && layers.length) count.cells++;
        return layers;
      };
      return cells.call(this, ctx, project, layout, counted, ...rest);
    };
    const over = async (ms) => {
      Object.assign(count, { draws: 0, cells: 0, loops: 0 });
      await wait(ms);
      return { ...count };
    };
    const picture = () => Preview.canvas.toDataURL().length;
    const before = Preview.ctx.getImageData(0, 0, Preview.canvas.width / 4, Preview.canvas.height / 4).data;
    out.live = await over(1000);
    const after = Preview.ctx.getImageData(0, 0, Preview.canvas.width / 4, Preview.canvas.height / 4).data;
    out.moved = before.some((value, i) => Math.abs(value - after[i]) > 60) && picture() > 0;
    // hidden behind the loop finder: nothing drawn, the video paused, the device still open
    UI.setView('library');
    document.body.classList.add('loop-editing');
    await wait(300);
    out.library = await over(600);
    out.rests = feed().video.paused && feed().track.readyState === 'live';
    document.body.classList.remove('loop-editing');
    UI.setView('scenes');
    out.back = await until(() => !feed().video.paused);
    // in no cell
    p.cells[0].source = null;
    Project.changed('cells');
    await wait(400);
    out.none = [feed().video.paused, (await over(600)).draws].join();
    // playing: 30 a second at most, the cell drawn only for new frames
    p.cells[0].source = { kind: 'camera', id: p.cameras[0].id };
    Project.changed('cells');
    Clock.play();
    await wait(400);
    out.playing = await over(1000);
    Clock.pause();
    Object.assign(Preview, { drawFrame, loop });
    Compositor.cells = cells;
    return out;
  });
  check(
    paused.moved &&
      paused.live.draws >= 10 &&
      paused.live.draws <= 32 &&
      paused.live.cells <= paused.live.draws,
    `paused, a camera stays live and only its cell is drawn (${JSON.stringify(paused.live)})`
  );
  check(
    paused.library.draws === 0 && paused.library.loops === 0 && paused.rests && paused.back,
    `covered, nothing is drawn and its video rests (${JSON.stringify(paused.library)})`
  );
  check(paused.none === 'true,0', `so too when no cell shows it (${paused.none})`);
  check(
    paused.playing.draws <= 32 && paused.playing.cells <= paused.playing.draws + 1,
    `playing, its cell is drawn once a frame (${JSON.stringify(paused.playing)})`
  );

  // a render shows black, and the feed comes back after it
  const render = await page.evaluate(async () => {
    const p = Project.data;
    const seen = [];
    const output = {
      start() {},
      async add() {
        const ctx = this.canvas.getContext('2d');
        seen.push(
          [...ctx.getImageData(this.canvas.width / 8, this.canvas.height / 8, 1, 1).data].slice(0, 3).join()
        );
      },
      async finish() {
        return '';
      },
      async abort() {},
    };
    output.start = function (project, canvas) {
      this.canvas = canvas;
    };
    p.exportDuration = 0.2;
    await Exporter.render(p, output, () => {});
    const out = { seen: [...new Set(seen)].join('|'), frames: seen.length };
    await wait(600);
    out.back = at(0);
    return out;
  });
  check(render.frames > 0 && render.seen === '0,0,0', `renders show black (${JSON.stringify(render)})`);
  check(render.back === 'red', 'and the preview shows the camera again afterwards');

  // the page opened again: every camera is off, and nothing asks for one until it's switched on
  await page.evaluate(() => Project.save && Project.save());
  await page.waitForTimeout(700);
  await page.close();
  page = await grid.load('');
  await page.waitForFunction(() => UI.launching() && Library.restored);
  await page.waitForTimeout(500);
  const launch = await page.evaluate(() => [media.length, Cameras.feeds.size].join());
  await page.keyboard.press('Enter'); // Continue
  await page.waitForFunction(() => !UI.launching());
  check(launch === '0,0', `the launch window asks for no camera or microphone (${launch})`);
  const again = await page.evaluate(async () => {
    await wait(500);
    const label = () => Preview.overlay.children[0].textContent;
    const { id } = Project.data.inputs[0];
    const feed = () => document.querySelector('#cameras .toggles button[data-value="on"]');
    const out = { before: [media.length, Cameras.feeds.size, at(0), label()].join() };
    UI.setView('cameras');
    // another project (this one, opened again), an undo, a device plugged in
    Project.data.look.filter = 'bw';
    Project.changed('look', { apart: true });
    Project.undo();
    navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
    await wait(500);
    out.after = [media.length, Cameras.feeds.size, UI.camerasUi.status.textContent].join();
    feed().click();
    await until(() => (Cameras.feeds.get(id) || {}).state === 'live');
    await wait(300);
    out.on = [media.join('+'), at(0), label()].join();
    const { track } = Cameras.feeds.get(id);
    Cameras.stop(id);
    await wait(100);
    out.off = [track.readyState, Cameras.feeds.size, Cameras.isOn(id), at(0)].join();
    Cameras.removeInput(Project.data.inputs[0]);
    out.removed = [Project.data.cameras.length, Media.sourceExists(Project.data.cells[0].source)].join();
    return out;
  });
  check(
    again.before === '0,0,black,1 · ◉ CAM 1 (off)',
    `opened again, no camera or microphone is asked for (${again.before})`
  );
  check(again.after === '0,0,Off', `nor in the Cameras view, by an undo or a new device (${again.after})`);
  check(again.on === 'video,red,1 · ◉ CAM 1', `switched on, it asks and shows (${again.on})`);
  check(again.off === 'ended,0,false,black', `Off lets go of the device (${again.off})`);
  check(again.removed === '0,false', 'an input deleted takes its cameras along');
  check(!grid.errors.length, `no page errors ${grid.errors.join('; ')}`);
  await grid.browser.close();

  /* ── two devices ── */
  const two = await open(['--use-fake-device-for-media-stream=device-count=2']);
  page = await two.load();
  const devices = await page.evaluate(async () => {
    UI.setView('cameras');
    const out = {};
    UI.addCameraInput();
    const [a] = Project.data.inputs;
    const state = (id) => (Cameras.feeds.get(id) || {}).state;
    await until(() => state(a.id) === 'choose');
    out.asks = [state(a.id), UI.camerasUi.device.options.length].join();
    await Cameras.use(a.id, Cameras.devices[1].deviceId);
    out.used = [state(a.id), Cameras.kept[a.id].label].join();
    // its own settings: moving a value sets its mode to manual, kept for next time
    out.controls = Cameras.pictureControls(a.id)
      .map((one) => one.name)
      .join();
    await Cameras.setPicture(a.id, 'focusDistance', 80);
    out.focus = Cameras.feeds.get(a.id).track.getSettings().focusDistance;
    await Cameras.start(a.id);
    out.kept = Cameras.feeds.get(a.id).track.getSettings().focusDistance;
    // Chrome changed the ids: found by name
    Cameras.close(a.id);
    Cameras.keep(a.id, { deviceId: 'an old id' });
    await Cameras.start(a.id);
    out.byName = [state(a.id), Cameras.feeds.get(a.id).deviceId === Cameras.devices[1].deviceId].join();
    // two of the same name: it asks rather than guess
    const real = Cameras.devices;
    Cameras.devices = real.map((device) => ({ ...device, label: 'Twin' }));
    Cameras.kept[a.id] = { deviceId: 'an old id', label: 'Twin' };
    Cameras.close(a.id);
    out.twins = Cameras.match(a.id);
    // unplugged
    Cameras.devices = real;
    await Cameras.use(a.id, real[0].deviceId);
    Cameras.feeds.get(a.id).track.dispatchEvent(new Event('ended'));
    out.lost = state(a.id);
    navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
    out.replugged = await until(() => state(a.id) === 'live');
    // started twice at once: one stream is left
    await Promise.all([Cameras.start(a.id), Cameras.start(a.id)]);
    out.once = [Cameras.feeds.size, document.querySelectorAll('#video-holder video').length].join();
    return out;
  });
  check(devices.asks === 'choose,3', `with two devices it asks which (${devices.asks})`);
  check(devices.used === 'live,fake_device_1', `the picked one starts (${devices.used})`);
  check(
    /focusDistance/.test(devices.controls) && devices.focus === 80 && devices.kept === 80,
    `exposure and focus are set, and kept (${devices.controls}; ${devices.focus}, ${devices.kept})`
  );
  check(
    devices.byName === 'live,true' && devices.twins === null,
    'found by name, and never guessed between two'
  );
  check(devices.lost === 'lost' && devices.replugged, 'unplugged and back, it starts again');
  check(devices.once === '1,1', 'started twice, it is open once');
  check(!two.errors.length, `no page errors ${two.errors.join('; ')}`);
  await two.browser.close();

  /* ── opened from a folder ── */
  const folder = await open(['--use-fake-device-for-media-stream=device-count=2'], asFromFolder);
  page = await folder.load();
  const blank = await page.evaluate(async () => {
    UI.setView('cameras');
    const out = {};
    const { device, status } = UI.camerasUi;
    const options = () => [...device.options].map((option) => option.textContent).join();
    UI.addCameraInput();
    const [a] = Project.data.inputs;
    const feed = (input) => Cameras.feeds.get(input.id) || {};
    out.live = await until(() => feed(a).state === 'live');
    out.first = [asked.join(), options(), device.selectedOptions[0].textContent].join(' | ');
    // another size without asking again
    a.size = 1080;
    await Cameras.resize(a.id);
    out.size = [asked.length, status.textContent].join(' | ');
    // the other one, picked in Chrome's question
    picks = 'fake_device_1';
    device.value = 'ask';
    device.dispatchEvent(new Event('change'));
    await until(() => feed(a).state === 'live' && feed(a).track.label === 'fake_device_1');
    out.other = [asked.join(), options()].join(' | ');
    // a second input asks too, rather than taking the one that's known
    picks = 'fake_device_0';
    UI.addCameraInput();
    const b = Project.data.inputs[1];
    await until(() => feed(b).state === 'live');
    out.second = [asked.join(), feed(b).track.label, options()].join(' | ');
    Cameras.removeInput(b);
    // its id is known no more, or it's unplugged
    const kept = { ...Cameras.kept[a.id] };
    Cameras.keep(a.id, { deviceId: 'gone' });
    await Cameras.start(a.id);
    out.gone = [feed(a).state, status.textContent].join(' | ');
    Cameras.keep(a.id, kept);
    await Cameras.start(a.id);
    Project.save();
    return out;
  });
  check(
    blank.live && blank.first === 'any | fake_device_0,Ask Chrome… | fake_device_0',
    `opened from a folder, the camera allowed starts (${blank.first})`
  );
  check(/^1 \| Live · 1920×1080/.test(blank.size), `its size changes without asking again (${blank.size})`);
  check(/^any,any \| .*fake_device_1/.test(blank.other), `Ask Chrome picks another (${blank.other})`);
  check(/^any,any,any \| fake_device_0/.test(blank.second), `a second input asks (${blank.second})`);
  check(/^lost \| fake_device_1 wasn't found/.test(blank.gone), `one not found says so (${blank.gone})`);
  await page.close();
  page = await folder.load();
  const reopened = await page.evaluate(async () => {
    const [{ id }] = Project.data.inputs;
    await wait(500);
    const before = asked.length;
    await Cameras.start(id);
    await until(() => (Cameras.feeds.get(id) || {}).state === 'live');
    const feed = Cameras.feeds.get(id);
    return [before, feed.state, asked.join(), feed.track && feed.track.label].join();
  });
  check(
    reopened === '0,live,id,fake_device_1',
    `opened again, it asks once switched on, for the same camera (${reopened})`
  );
  check(!folder.errors.length, `no page errors ${folder.errors.join('; ')}`);
  await folder.browser.close();

  console.log(failed ? `\n${failed} failed` : '\nall cameras checks passed');
  process.exit(failed ? 1 : 0);
})();
