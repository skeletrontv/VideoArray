/* Formatting test (formatting.js): new clips of any picked file, on black, made 16:9, or both. A GIF on green
 * with a red box that has a green patch inside, the same as a video, a transparent GIF and a wide one: the
 * background must go black, the subject keep its colour and place, the patch stay unless holes are cleared, and
 * the timing be the file's. Then the way the user does it: files imported, picked in All files, Make pressed.
 *
 * node tools/formatting-test.js (npm test runs it). Needs Playwright (with Chromium) and ffmpeg.
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'test-output', 'formatting');
const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

/* 200 × 300, 1 s at 10 fps: a red box at (60, 100) 80 × 120 with a 20 × 20 patch of the background in it */
const scene = (background) =>
  `color=c=${background}:s=200x300:r=10:d=1,format=rgba,` +
  'drawbox=x=60:y=100:w=80:h=120:color=0xd02020:t=fill:replace=1,' +
  `drawbox=x=90:y=150:w=20:h=20:color=${background}:t=fill:replace=1`;
function makeFiles() {
  fs.mkdirSync(dir, { recursive: true });
  const make = (name, filter, ...options) =>
    execFileSync('ffmpeg', [
      ...['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', filter],
      ...options,
      path.join(dir, name),
    ]);
  const palette = ',split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse';
  make('green.gif', scene('0x20c040') + palette);
  make('clear.gif', scene('0x000000@0') + palette);
  // the green one with 25 px of transparency at each side
  make('bars.gif', scene('0x20c040') + ',pad=250:300:25:0:color=0x00000000' + palette);
  make('wide.gif', 'color=c=white:s=400x100:r=10:d=1,drawbox=x=150:y=25:w=100:h=50:color=blue:t=fill');
  make(
    'green.mp4',
    scene('0x20c040') + ',scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '18'
  );
}

(async () => {
  makeFiles();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.evaluate(() => {
    window.fileFrom = (name, base64) =>
      new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name);
  });
  /* Make a clip and read it back: its size, length and the pixels at `points` halfway through */
  const run = (name, settings, points) =>
    page.evaluate(
      async ([name, base64, settings, points]) => {
        const made = await Formatter.make({ name, file: fileFrom(name, base64) }, settings);
        const open = await Formatter.open({ name: made.name, file: made });
        const canvas = new OffscreenCanvas(open.width, open.height);
        const ctx = canvas.getContext('2d');
        const frame = await open.at(open.duration / 2);
        frame.draw(ctx);
        frame.close();
        const pixels = points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3));
        const result = { size: `${open.width}x${open.height}`, duration: open.duration, pixels };
        open.close();
        return result;
      },
      [name, fs.readFileSync(path.join(dir, name)).toString('base64'), settings, points]
    );
  const near = (pixel, colour) => pixel.every((value, c) => Math.abs(value - colour[c]) <= 14);
  const BLACK = [0, 0, 0];
  const RED = [208, 32, 32];
  const GREEN = [32, 192, 64];
  const usual = { black: true, tolerance: 4, holes: false, wide: true, height: 0 };
  // the picture is 200 wide in a 534 × 300 frame: it starts at x 167
  const points = [
    [5, 150], //   the black added at the side
    [180, 20], //  the background
    [240, 120], // the box
    [266, 160], // the patch in it
  ];
  for (const name of ['green.gif', 'green.mp4']) {
    const kept = await run(name, usual, points);
    const holes = await run(name, { ...usual, holes: true }, points);
    const [side, back, box, patch] = kept.pixels;
    check(
      kept.size === '534x300' && Math.abs(kept.duration - 1) < 0.02,
      `${name}: 16:9 at its own height, its own length (${kept.size}, ${kept.duration} s)`
    );
    check(
      near(side, BLACK) && near(back, BLACK) && near(box, RED) && near(patch, GREEN),
      `${name}: the background is black, the subject whole (${JSON.stringify(kept.pixels)})`
    );
    check(
      near(holes.pixels[3], BLACK) && near(holes.pixels[2], RED),
      `${name}: Clear holes takes the patch inside too (${JSON.stringify(holes.pixels)})`
    );
  }
  const widened = await run('green.mp4', { ...usual, black: false }, points);
  check(
    widened.size === '534x300' && near(widened.pixels[0], BLACK) && near(widened.pixels[1], GREEN),
    `Make 16:9 alone adds black at the sides and keeps the background (${JSON.stringify(widened)})`
  );
  const shaped = await run('green.gif', { ...usual, wide: false }, [
    [10, 20],
    [73, 120],
  ]);
  check(
    shaped.size === '200x300' && near(shaped.pixels[0], BLACK) && near(shaped.pixels[1], RED),
    `Black background alone keeps the file's own shape (${JSON.stringify(shaped)})`
  );
  const clear = await run('clear.gif', usual, points);
  check(
    near(clear.pixels[1], BLACK) && near(clear.pixels[2], RED) && near(clear.pixels[3], BLACK),
    `a transparent GIF is laid over black (${JSON.stringify(clear.pixels)})`
  );
  const bars = await run('bars.gif', usual, [
    [150, 150], // a transparent bar
    [175, 20], //  the background beside it
    [240, 120],
    [266, 160],
  ]);
  check(
    near(bars.pixels[0], BLACK) &&
      near(bars.pixels[1], BLACK) &&
      near(bars.pixels[2], RED) &&
      near(bars.pixels[3], GREEN),
    `transparent bars at the sides don't hide the background (${JSON.stringify(bars.pixels)})`
  );
  const wide = await run('wide.gif', { ...usual, height: 720 }, [
    [640, 20],
    [100, 360],
    [640, 360],
  ]);
  check(
    wide.size === '1280x720' &&
      near(wide.pixels[0], BLACK) &&
      near(wide.pixels[1], BLACK) &&
      near(wide.pixels[2], [0, 0, 255]),
    `a picture wider than 16:9 gets black above and below, at the size chosen (${wide.size} ${JSON.stringify(wide.pixels)})`
  );

  // a soft edge: half subject, half white background must come out as half the subject on black, not light
  const rim = await page.evaluate(() => {
    const [width, height] = [9, 5];
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let y = 0; y < height; y++)
      for (let x = 4; x < width; x++) {
        const value = x === 4 ? 175 : 95; // 175: halfway between 95 and 255
        data.set([value, value, value, 255], (y * width + x) * 4);
      }
    Formatter.clear({ data, width, height }, [255, 255, 255], { tolerance: 4, holes: false });
    return [3, 4, 5, 8].map((x) => data[(2 * width + x) * 4]);
  });
  check(
    rim[0] === 0 && Math.abs(rim[1] - 47.5) < 3 && rim[2] === 95 && rim[3] === 95,
    `no light rim is left round the subject (${rim})`
  );

  // the panel: a GIF and a video imported, both picked in All files, previewed, made, in the Formatted folder
  await page.evaluate(() => UI.setView('library'));
  await page.setInputFiles('#library-actions input[accept]', [
    path.join(dir, 'green.gif'),
    path.join(dir, 'green.mp4'),
  ]);
  await page.waitForFunction(() => {
    const ready = (item) => item && item.status === 'ready';
    return ready([...Images.images.values()][0]) && ready([...Media.clips.values()][0]);
  });
  const row = (name) => page.locator('.br-all tbody tr', { hasText: name });
  await row('green.gif').click();
  const drawn = () => page.waitForFunction(() => UI.formatUi.open && !UI.formatUi.painting);
  await drawn();
  const previewed = await page.evaluate(() => {
    const { canvas } = UI.formatUi;
    const at = (x, y) => [...canvas.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3);
    const [w, h] = [canvas.width, canvas.height];
    return { back: at((w * 0.36) | 0, (h * 0.1) | 0), box: at((w * 0.45) | 0, (h * 0.4) | 0) };
  });
  check(
    near(previewed.back, BLACK) &&
      near(previewed.box, RED) &&
      (await page.locator('.br-screen img').isVisible()),
    `an imported GIF picked in All files is shown and previewed (${JSON.stringify(previewed)})`
  );
  await row('green.mp4').click({ modifiers: ['Control'] });
  await drawn();
  await page.click('#formatting button:has-text("Make 2 clips")');
  await page.waitForFunction(() => !UI.formatUi.run && /made/.test(UI.formatUi.status.textContent));
  const made = await page.evaluate(async () => {
    const ids = ['Formatted/green-black-16x9-001.mp4', 'Formatted/green-black-16x9-002.mp4'];
    for (let i = 0; i < 100 && !ids.every((id) => (Media.clip(id) || {}).status === 'ready'); i++)
      await new Promise((resolve) => setTimeout(resolve, 50));
    const sizes = ids.map((id) => Media.clip(id) && `${Media.clip(id).width}x${Media.clip(id).height}`);
    const kept = (await GeneratedStore.all()).length;
    // an image can be picked, but folders and the wall play clips only
    const image = [...Images.images.keys()][0];
    UI.newBin('');
    UI.addToBin(UI.browser.bin, [image, ids[0]]);
    UI.wallTag([image], true);
    const filed = Media.bin(UI.browser.bin).clipIds.join();
    const wall = Object.keys(Project.data.wallClips).length;
    Library.remove(ids);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const left = (await GeneratedStore.all()).length;
    return { status: UI.formatUi.status.textContent, sizes: sizes.join(), kept, filed, wall, left };
  });
  check(
    made.sizes === '534x300,534x300' && made.kept === 2 && made.left === 0,
    `both picked files become clips in Formatted, kept until removed (${JSON.stringify(made)})`
  );
  check(
    made.filed === 'Formatted/green-black-16x9-001.mp4' && made.wall === 0,
    `images stay out of your folders and off the wall (${made.filed})`
  );

  check(!errors.length, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})();
