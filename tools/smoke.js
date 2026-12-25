/* Smoke test: opens the app in headless Chromium, adds generated clips, fills a 3×3 grid, plays the preview,
 * renders 4 seconds and checks the MP4 (size and frame count).
 *
 * Needs Playwright (with Chromium) and ffmpeg / ffprobe on the PATH.
 * Writes to test-output/ (git-ignored): clips/, preview.png, render.mp4, loop-finder.mp4, swaps.png, swaps.mp4, loop.mp4, look.mp4, logos.mp4, span.mp4, transitions.mp4,
 * png/, helper/. Also makes proxies in the app (in Chrome, and through the helper for a ProRes clip).
 */
const { chromium } = require('playwright');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'test-output');
const clips = path.join(out, 'clips');

function ffmpeg(...args) {
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
}

/* Nine 1280×720 MP4s (2–4 s) with their name and time burned in, and three 1080p MOVs at 25 fps. */
function makeClips() {
  if (!fs.existsSync(path.join(clips, 'Transitions', 'sweep.mp4'))) {
    // transition clips: TV snow, and a white bar sweeping across black
    fs.mkdirSync(path.join(clips, 'Transitions'), { recursive: true });
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'color=black:s=640x360:r=30:d=1.5',
      '-vf',
      'noise=alls=100:allf=t,eq=contrast=2',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      path.join(clips, 'Transitions', 'static.mp4')
    );
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'color=black:s=640x360:r=30:d=1.2',
      '-vf',
      "drawbox=x='mod(t*900,640)':y=0:w=80:h=360:color=white@0.9:t=fill",
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      path.join(clips, 'Transitions', 'sweep.mp4')
    );
  }
  if (!fs.existsSync(path.join(clips, 'Logos', 'ring.svg'))) {
    // logos: a PNG with transparency and an SVG
    fs.mkdirSync(path.join(clips, 'Logos'), { recursive: true });
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'color=black@0.0:s=600x200,format=rgba',
      '-vf',
      "drawtext=text='ACME':fontsize=150:fontcolor=white:x=(w-tw)/2:y=(h-th)/2:borderw=6:bordercolor=red",
      '-frames:v',
      '1',
      path.join(clips, 'Logos', 'acme.png')
    );
    fs.writeFileSync(
      path.join(clips, 'Logos', 'ring.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><circle cx="100" cy="100" r="80" fill="none" stroke="#33ccff" stroke-width="24"/><rect x="85" y="40" width="30" height="120" fill="#ffcc00"/></svg>'
    );
  }
  if (!fs.existsSync(path.join(clips, 'Audio', 'clicks120.wav'))) {
    // a 120 BPM bass click track, 8 s
    fs.mkdirSync(path.join(clips, 'Audio'), { recursive: true });
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'aevalsrc=0.8*sin(2*PI*70*t)*exp(-mod(t\\,0.5)*25):s=44100:d=8',
      path.join(clips, 'Audio', 'clicks120.wav')
    );
  }
  if (!fs.existsSync(path.join(clips, 'Unplayable', 'prores.mov'))) {
    // a clip Chrome can't decode
    fs.mkdirSync(path.join(clips, 'Unplayable'), { recursive: true });
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=25:duration=1',
      '-c:v',
      'prores_ks',
      '-profile:v',
      '3',
      path.join(clips, 'Unplayable', 'prores.mov')
    );
  }
  if (!fs.existsSync(path.join(clips, 'Proxied', 'proxies', 'b.mp4'))) {
    // a folder with proxies: a playable clip and a ProRes clip, each with a 240p copy in "proxies"
    fs.mkdirSync(path.join(clips, 'Proxied', 'proxies'), { recursive: true });
    const source = ['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25:duration=2'];
    ffmpeg(...source, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(clips, 'Proxied', 'a.mp4'));
    ffmpeg(...source, '-c:v', 'prores_ks', path.join(clips, 'Proxied', 'b.mov'));
    for (const name of ['a', 'b'])
      ffmpeg(
        ...source,
        '-vf',
        'scale=-2:240,setsar=1',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        path.join(clips, 'Proxied', 'proxies', `${name}.mp4`)
      );
  }
  if (!fs.existsSync(path.join(clips, 'Fast', 'fast50.mov'))) {
    // clips above 30 fps: their proxies are made at half the rate (in the browser, and by the helper)
    fs.mkdirSync(path.join(clips, 'Fast'), { recursive: true });
    ffmpeg(
      ...['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=60:duration=2'],
      ...['-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(clips, 'Fast', 'fast60.mp4')]
    );
    ffmpeg(
      ...['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=50:duration=1'],
      ...['-c:v', 'prores_ks', path.join(clips, 'Fast', 'fast50.mov')]
    );
  }
  if (!fs.existsSync(path.join(clips, 'Matrix', 'gradient.mp4'))) {
    // red grows left to right, green top to bottom: where a pixel came from in the clip shows in its colour
    fs.mkdirSync(path.join(clips, 'Matrix'), { recursive: true });
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'color=black:s=1280x720:r=30:d=2',
      '-vf',
      "format=gbrp,geq=r='X*255/W':g='Y*255/H':b=0",
      '-c:v',
      'libx264',
      '-crf',
      '8',
      '-pix_fmt',
      'yuv420p',
      path.join(clips, 'Matrix', 'gradient.mp4')
    );
  }
  if (fs.existsSync(path.join(clips, 'Set B', 'bars3.mov'))) return;
  fs.mkdirSync(path.join(clips, 'Set A'), { recursive: true });
  fs.mkdirSync(path.join(clips, 'Set B'), { recursive: true });
  for (let i = 1; i <= 9; i++) {
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=1280x720:rate=30:duration=${2 + (i % 3)}`,
      '-vf',
      `drawtext=text='A${i} %{pts\\:hms}':fontsize=90:fontcolor=white:box=1:boxcolor=black@0.6:x=(w-tw)/2:y=(h-th)/2`,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      path.join(clips, 'Set A', `clip${i}.mp4`)
    );
  }
  for (let i = 1; i <= 3; i++) {
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'smptebars=size=1920x1080:rate=25:duration=3',
      '-vf',
      `drawtext=text='B${i} %{pts\\:hms}':fontsize=120:fontcolor=yellow:x=(w-tw)/2:y=(h-th)/2`,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      path.join(clips, 'Set B', `bars${i}.mov`)
    );
  }
}

/* A noisy clip for the loop finder: a colour pattern that repeats every 2 s and a box that swings every 3 s,
   under heavy grain and a colour fringe, so the picture repeats exactly every 6 s (180 frames) and only there. */
function makeLoopClip() {
  const file = path.join(clips, 'Loop', 'noisy.mp4');
  if (fs.existsSync(file)) return file;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  ffmpeg(
    '-f',
    'lavfi',
    '-i',
    'color=black:s=320x180:r=30:d=10',
    '-f',
    'lavfi',
    '-i',
    'color=white:s=36x36:r=30:d=10',
    '-filter_complex',
    "[0]geq=r='128+90*sin(X/12+2*PI*T/2)*cos(Y/16-2*PI*T/2)':g='128+90*sin(Y/9+2*PI*T/2+X/45)':" +
      "b='128+80*cos((X+Y)/20-2*PI*T/2)'[bg];[bg][1]overlay=x='142+110*sin(2*PI*t/3)':y=72," +
      'noise=alls=45:allf=t+u,rgbashift=rh=2:bh=-2',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-g',
    '30',
    file
  );
  return file;
}

/* A noisy clip that repeats every 2 s (60 frames) while the view pans slowly (4 px right and 2 px down per lap
   of 320 × 180), so its loops only line up with drift. */
function makeDriftClip() {
  const file = path.join(clips, 'Drift', 'panning.mp4');
  if (fs.existsSync(file)) return file;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  ffmpeg(
    '-f',
    'lavfi',
    '-i',
    'color=black:s=360x200:r=30:d=6',
    '-vf',
    "geq=r='128+90*sin(X/12+2*PI*T/2)*cos(Y/16-2*PI*T/2)':g='128+90*sin(Y/9+2*PI*T/2+X/45)':" +
      "b='128+80*cos((X+Y)/20-2*PI*T/2)',crop=320:180:'10+2*t':'5+t',noise=alls=45:allf=t+u",
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-g',
    '30',
    file
  );
  return file;
}

/* A long noisy recording for the loop finder's two passes (2.5 min, more than it compares frame by frame): smooth
   colours that never repeat, except a 6 s stretch that comes twice, 20.43 s apart (out of step with the
   keyframes), so the one seamless loop runs from 1:00.0 to 1:20.43 (613 frames), or a little later. */
function makeLongLoopClip() {
  const file = path.join(clips, 'LongLoop', 'recording.mp4');
  if (fs.existsSync(file)) return file;
  const dir = path.join(clips, 'LongLoop', 'parts');
  fs.mkdirSync(dir, { recursive: true });
  const part = (name, offset, seconds) =>
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      `color=black:s=160x90:r=30:d=${seconds}`,
      '-vf',
      `geq=r='128+80*sin(X/6+(T+${offset})*1.414)*cos(Y/7-(T+${offset})*0.618)':` +
        `g='128+80*sin(Y/4+(T+${offset})*0.906+X/20)':b='128+70*cos((X+Y)/10-(T+${offset})*0.785)'`,
      '-c:v',
      'libx264',
      '-crf',
      '14',
      '-pix_fmt',
      'yuv420p',
      path.join(dir, name)
    );
  part('a.mp4', 0, 60);
  part('x.mp4', 1000, 6);
  part('b.mp4', 2000, 14.43);
  part('c.mp4', 3000, 63.57);
  const list = path.join(dir, 'list.txt');
  fs.writeFileSync(list, ['a', 'x', 'b', 'x', 'c'].map((name) => `file '${name}.mp4'`).join('\n'));
  ffmpeg(
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    list,
    '-vf',
    'noise=alls=40:allf=t+u,rgbashift=rh=2:bh=-2',
    '-c:v',
    'libx264',
    '-g',
    '30',
    '-pix_fmt',
    'yuv420p',
    file
  );
  fs.rmSync(dir, { recursive: true });
  return file;
}

const failures = [];
// a page that starts afresh, at Quality High: Auto would change the canvas's size on a slow computer
const keepHigh = () => {
  localStorage.clear();
  localStorage.setItem('videoarray.preview', JSON.stringify({ quality: 'high', version: 3 }));
};
const check = (ok, message) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
};

/* Distribution's one clip per cell: Each cell Clip, Start Synced (a pick fills the grid at once, so Synced is
   set without a pick and Clip is the one pick: one fill, one undo step). */
async function fillOnePerCell(page) {
  await page.evaluate(() => {
    Chrome.state.fill.start = 'synced';
    $('#fill-start').show('synced');
  });
  await page.click('#fill-each [data-value=clip]');
}

(async () => {
  makeClips();
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.addInitScript(() => {
    localStorage.clear();
    localStorage.setItem('videoarray.preview', JSON.stringify({ quality: 'high', version: 3 })); // (Auto would change the canvas's size on a slow computer)
    delete window.showSaveFilePicker; // headless: render in memory and download
    delete window.showDirectoryPicker; // batch renders download too
  });
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.evaluate(() => UI.setGrid(3, 3)); // the tests count on a 3×3 grid (the app starts at 4×4)
  // the views (Library, Wall, Scenes, Sequencer, Render) each show some sections: the views are tested on their
  // own near the end; until then every section shows, so the tests can reach them all
  const showAll = (on = page) =>
    on.evaluate(() => {
      for (const node of document.querySelectorAll('#left > section, #right > section, #right > .group'))
        node.hidden = false;
    });
  await showAll();
  // proxies made in the app are tested on their own page (below); here the full-size clips play
  await page.evaluate(() => {
    Project.data.proxies.make = false;
    Project.changed('proxies');
  });

  // add a folder (Set A) and loose files (Set B)
  await page.locator('#library-actions input[webkitdirectory]').setInputFiles(path.join(clips, 'Set A'));
  await page
    .locator('#library-actions input[type=file]:not([webkitdirectory])')
    .setInputFiles(fs.readdirSync(path.join(clips, 'Set B')).map((name) => path.join(clips, 'Set B', name)));
  await page.waitForFunction(() => Library.counts().waiting === 0, null, { timeout: 30000 });
  check((await page.evaluate(() => Library.counts().ready)) === 12, 'all 12 clips read');
  // an added folder is one of your own folders too (the Library view), marked with its path; loose files aren't
  const firstBins = await page.evaluate(() => {
    const bins = Project.data.bins.map(
      (bin) => `${bin.name}|${bin.path}|${bin.parent}|${bin.clipIds.length}`
    );
    Project.data.bins = []; // the tests below start with none
    Project.changed('bins');
    return bins.join();
  });
  check(firstBins === 'Set A|Set A||9', `an added folder becomes your own folder too (${firstBins})`);

  // terminal look: themes, collapsible sections and [i] popovers (kept in localStorage, not in the project)
  await page.click('#themes button[data-theme=green]');
  await page.click('section[data-key=fill] h2');
  await page.hover('section[data-key=swaps] h2 button.info');
  const look = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    collapsed: document.querySelector('section[data-key=fill]').classList.contains('collapsed'),
    tip: !$('#tip').hidden && $('#tip').textContent.length > 20,
    saved: JSON.parse(localStorage.getItem('videoarray.ui')),
  }));
  check(
    look.theme === 'green' &&
      look.collapsed &&
      look.tip &&
      look.saved.theme === 'green' &&
      look.saved.collapsed.includes('fill'),
    'themes, collapsing and info popovers work and are remembered'
  );
  await page.click('section[data-key=fill] h2');
  await page.mouse.move(0, 0);
  // the sections' names, and a line too long for its box scrolls (the proxy being made)
  const names = await page.evaluate(() => {
    const title = (key) => document.querySelector(`section[data-key=${key}] h2`).textContent.trim();
    const box = el('div', { style: 'width: 100px' });
    document.body.append(box);
    const line = UI.marquee();
    box.append(line);
    line.show('A_very_long_clip_name_that_cannot_fit_in_a_hundred_pixels.mov');
    const long =
      line.classList.contains('scrolling') && parseFloat(line.style.getPropertyValue('--marquee-shift'));
    line.show('short.mov');
    const short = line.classList.contains('scrolling');
    box.remove();
    return { fill: title('fill'), swaps: title('swaps'), long, short };
  });
  check(
    names.fill.startsWith('Fill') && names.swaps.startsWith('Transitions'),
    `the Fill and Swaps sections are called Fill and Transitions (${names.fill}, ${names.swaps})`
  );
  check(
    names.long > 0 && !names.short,
    `a name too long for its box scrolls, a short one doesn't (${names.long}px)`
  );

  // one clip per cell, with the last cell playing the MOV folder
  await fillOnePerCell(page);
  // the cell's source picker lists every clip, grouped by folder, and names the cell's own
  await page.locator('.cell-box').nth(0).click();
  const picker = await page.evaluate(() => ({
    clips: document.querySelectorAll('#cell-source optgroup option[value^="clip:"]').length,
    shown: $('#cell-source').selectedOptions[0].textContent,
  }));
  check(
    picker.clips === 12 && !/not loaded/.test(picker.shown),
    `the cell source picker lists all 12 clips and shows the cell's (${picker.clips}, ${picker.shown})`
  );
  await page.locator('.cell-box').nth(8).click();
  await page.selectOption('#cell-source', 'folder:Loose files');

  await page.click('#play');
  await page.waitForTimeout(2500);
  const playing = await page.evaluate(() => Preview.players.filter((p) => p.held && p.held.ready).length);
  check(playing === 9, `preview shows all 9 cells (${playing})`);
  await page.screenshot({ path: path.join(out, 'preview.png') });
  // the preview draws no faster than the composition's frame rate, and says how fast it goes
  const rate = await page.evaluate(() => ({
    stats: Preview.stats,
    label: $('#fps b').textContent,
    fps: Project.data.fps,
  }));
  check(
    rate.stats && rate.stats.fps > 5 && rate.stats.fps <= rate.fps + 2 && /^\d+$/.test(rate.label),
    `the transport shows the frame rate, at most the composition's ${rate.fps} (${rate.label})`
  );
  // Preview settings: a 60 fps composition previews at the 30 fps cap (but every frame with Mosh on, which
  // builds each frame from the last); Half size halves the canvas. Decode is Processor by default, also for
  // settings saved before it was (their 'gpu' was the old default); playing with it is tested with proxies
  const settings = await page.evaluate(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const byDefault = Preview.settings.decode;
    const key = 'videoarray.preview';
    const before = localStorage.getItem(key);
    const decodeFrom = (saved) => {
      localStorage.setItem(key, JSON.stringify(saved));
      Preview.loadSettings();
      return Preview.settings.decode;
    };
    const fromOld = decodeFrom({ decode: 'gpu', fpsCap: 30, size: 1 });
    const chosen = decodeFrom({ decode: 'gpu', fpsCap: 30, size: 1, version: Preview.SETTINGS_VERSION });
    if (before === null) localStorage.removeItem(key);
    else localStorage.setItem(key, before);
    Preview.loadSettings();
    const project = Project.data;
    project.fps = 60;
    await wait(2200);
    const capped = { fps: Preview.stats.fps, target: Preview.stats.target };
    project.mosh.on = true;
    project.mosh.trails = 0.5;
    const withMosh = Preview.rate();
    project.mosh.on = false;
    project.fps = 30;
    const width = Preview.canvas.width;
    Preview.setSetting('quality', '50');
    const half = Preview.canvas.width / width;
    const saved = JSON.parse(localStorage.getItem('videoarray.preview')).quality;
    Preview.setSetting('quality', '100');
    return { byDefault, fromOld, chosen, capped, withMosh, half, saved };
  });
  check(
    settings.byDefault === 'cpu' && settings.fromOld === 'cpu' && settings.chosen === 'gpu',
    `Decode is Processor by default and for settings saved before that, and a later Graphics card is kept ` +
      `(${settings.byDefault} · ${settings.fromOld} · ${settings.chosen})`
  );
  check(
    settings.capped.target === 30 && settings.capped.fps <= 32 && settings.withMosh === 60,
    `a 60 fps composition previews at the 30 fps cap, and at 60 with Mosh on (${settings.capped.fps.toFixed(
      1
    )} fps drawn)`
  );
  check(
    Math.abs(settings.half - 0.5) < 0.01 && settings.saved === '50',
    `Quality 50% draws the preview at half resolution (and the setting is kept)`
  );
  await page.click('#play');

  // the ruler: ticks drawn, a click moves the playhead to that time (on a whole frame), → steps one frame
  const ruler = await page.locator('#ruler').boundingBox();
  await page.mouse.click(ruler.x + ruler.width / 2, ruler.y + ruler.height / 2);
  const seeked = await page.evaluate(() => Clock.time);
  await page.keyboard.press('ArrowRight');
  const rulerCheck = await page.evaluate((seeked) => {
    const { fps, exportDuration } = Project.data;
    const canvas = $('#ruler-canvas');
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let lit = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 150) lit++;
    return {
      half:
        Math.abs(seeked - exportDuration / 2) < 1 / fps &&
        Number.isInteger(Math.round(seeked * fps * 1e6) / 1e6),
      stepped: Math.round((Clock.time - seeked) * fps),
      readout: $('#time').textContent === Effects.timecode(Math.round(Clock.time * fps), fps),
      lit,
    };
  }, seeked);
  check(
    rulerCheck.half && rulerCheck.stepped === 1 && rulerCheck.readout && rulerCheck.lit > 500,
    `the ruler draws its ticks, a click seeks there and → steps a frame (${rulerCheck.lit} lit pixels)`
  );

  // full screen: the button (and F) show the preview alone, as big as the screen allows
  await page.click('#fullscreen');
  await page.waitForFunction(() => document.fullscreenElement, null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(200);
  const full = await page.evaluate(() => ({
    element: document.fullscreenElement && document.fullscreenElement.id,
    fits:
      Math.abs($('#preview-canvas').clientWidth - innerWidth) <= 1 ||
      Math.abs($('#preview-canvas').clientHeight - innerHeight) <= 1,
    overlay: getComputedStyle($('#preview-overlay')).display,
  }));
  await page.keyboard.press('f');
  await page.waitForFunction(() => !document.fullscreenElement, null, { timeout: 5000 }).catch(() => {});
  const left = await page.evaluate(() => !document.fullscreenElement);
  check(
    full.element === 'preview-area' && full.fits && full.overlay === 'none' && left,
    `full screen shows the preview alone and fills the screen, F leaves (${JSON.stringify(full)})`
  );

  // `during` runs while the render runs
  const render = async (seconds, name, during) => {
    await page.locator('#export input[type=number]').first().fill(String(seconds));
    await page.locator('#export input[type=number]').first().dispatchEvent('change');
    const download = page.waitForEvent('download', { timeout: 300000 });
    await page.click('text=Render MP4…');
    if (during) await during();
    const file = path.join(out, name);
    await (await download).saveAs(file);
    console.log('     ' + (await page.locator('#export-message').textContent()));
    return execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=width,height,nb_frames',
      '-of',
      'csv=p=0',
      file,
    ])
      .toString()
      .trim();
  };

  // the render screen: the side panels dim, REC pulses, Stop replaces Play, the preview and the ruler follow the
  // frames being rendered, and Space doesn't start the preview
  let renderScreen = null;
  let probe = await render(4, 'render.mp4', async () => {
    await page.waitForFunction(() => Exporter.view && Exporter.view.frame >= 10, null, { timeout: 120000 });
    await page.evaluate(() => document.activeElement.blur()); // Space on the Render button would press it
    await page.keyboard.press('Space');
    await page.waitForTimeout(600); // the panels' fade
    renderScreen = await page.evaluate(() => ({
      dimmed: ['#left', '#right'].every((id) => Number(getComputedStyle($(id)).opacity) < 0.5),
      rec: getComputedStyle($('#rec')).animationName,
      stop: !$('#stop-render').hidden && $('#play').hidden,
      shown: Preview.renderShown > 0,
      fill: $('#ruler-fill').getBoundingClientRect().width > 0,
      status: $('#transport-status').textContent,
      playing: Clock.playing,
    }));
  });
  check(probe === '1920,1080,120', `render is 1920×1080, 120 frames (${probe})`);
  const afterRender = await page.evaluate(() => ({
    rec: getComputedStyle($('#rec')).animationName,
    play: !$('#play').hidden && $('#stop-render').hidden,
    exporting: document.body.classList.contains('exporting'),
  }));
  check(
    renderScreen.dimmed &&
      renderScreen.rec === 'rec-pulse' &&
      renderScreen.stop &&
      renderScreen.shown &&
      renderScreen.fill &&
      /frame \d+ \/ 120/.test(renderScreen.status) &&
      !renderScreen.playing &&
      afterRender.rec === 'none' &&
      afterRender.play &&
      !afterRender.exporting,
    `while rendering the panels dim, REC pulses and the preview shows the render; it all goes back after ` +
      `(${renderScreen.status})`
  );

  // random swaps: every blend mode, varied speed, clips from the whole library
  await page.click('#swaps button:text-is("Random transition")'); // on
  await page.evaluate(() => {
    Object.assign(Project.data.swaps, {
      pool: 'library',
      every: 1.5,
      transition: 0.8,
      speedMin: 0.5,
      speedMax: 2,
      blends: Object.keys(BLEND_MODES),
      seed: 12345,
    });
    Project.changed('swaps');
  });
  const swapCheck = await page.evaluate(() => {
    const problems = [];
    let blending = 0;
    const run = () => {
      const lines = [];
      for (let frame = 0; frame < 30 * 30; frame++) {
        for (const cell of Project.data.cells) {
          const state = Schedule.at(cell, frame / 30);
          if (state.layers.length === 2) blending++;
          for (const layer of state.layers) {
            if (layer.time < 0 || layer.time > layer.clip.duration + 1e-6)
              problems.push(`time ${layer.time}`);
            if (layer.alpha < 0 || layer.alpha > 1) problems.push(`alpha ${layer.alpha}`);
          }
          lines.push(
            state.layers
              .map((l) => `${l.key}:${l.clip.id}:${l.time.toFixed(4)}:${l.alpha.toFixed(4)}`)
              .join('|')
          );
        }
      }
      return lines.join('\n');
    };
    const first = run();
    Schedule.mediaChanged(); // rebuild every timeline from its seed
    return { problems: problems.slice(0, 3), blending, same: first === run() };
  });
  check(!swapCheck.problems.length, `swap times and blend amounts in range ${swapCheck.problems.join(' ')}`);
  check(swapCheck.blending > 0, `swaps blend (${swapCheck.blending} cell-frames mid-blend)`);
  check(swapCheck.same, 'the same seed gives the same swaps');
  await page.click('#play');
  await page.waitForTimeout(2500);
  await page.click('#play');
  await page.screenshot({ path: path.join(out, 'swaps.png') });
  probe = await render(3, 'swaps.mp4');
  check(probe === '1920,1080,90', `swap render is 1920×1080, 90 frames (${probe})`);

  // seamless loop: at frame 0 every cell must show exactly what it would show just after the end
  const loopCheck = async () =>
    page.evaluate(() => {
      const project = Project.data;
      project.loop.on = true;
      Project.changed('export');
      const duration = project.exportDuration;
      const describe = (layer) =>
        `${layer.key} ${layer.clip.id} ${layer.time.toFixed(4)} ${layer.alpha.toFixed(4)}`;
      const problems = [];
      project.cells.forEach((cell, index) => {
        const start = Schedule.at(cell, 0);
        const after = Schedule.at(cell, duration); // past the loop blend, so no blend applied
        const tail = start.layers.slice(0, after.layers.length).map(describe).join(' + ');
        const expected = after.layers.map(describe).join(' + ');
        const head = start.layers.slice(after.layers.length);
        if (head.length && tail !== expected) problems.push(`cell ${index + 1}: ${tail} ≠ ${expected}`);
        if (head.some((layer) => layer.alpha !== 0))
          problems.push(`cell ${index + 1}: the start shows at frame 0`);
      });
      return problems;
    });
  let loopProblems = await loopCheck();
  check(
    !loopProblems.length,
    `loop point continues the swaps seamlessly ${loopProblems.slice(0, 2).join('; ')}`
  );
  await page.click('#swaps button:text-is("Random transition")'); // off
  loopProblems = await loopCheck();
  check(
    !loopProblems.length,
    `loop point continues the plain cells seamlessly ${loopProblems.slice(0, 2).join('; ')}`
  );
  probe = await render(3, 'loop.mp4');
  check(probe === '1920,1080,90', `loop render is 1920×1080, 90 frames (${probe})`);

  // Look and Frame: the overlays are a pure function of the picture, the settings and the frame number
  const lookCheck = await page.evaluate(() => {
    const project = Project.data;
    const layout = Layout.compute(project);
    const base = new OffscreenCanvas(project.width, project.height);
    const b = base.getContext('2d');
    const gradient = b.createLinearGradient(0, 0, project.width, project.height);
    gradient.addColorStop(0, '#204060');
    gradient.addColorStop(1, '#e0c080');
    b.fillStyle = gradient;
    b.fillRect(0, 0, project.width, project.height);
    const pixels = (time) => {
      const canvas = new OffscreenCanvas(project.width, project.height);
      const ctx = canvas.getContext('2d');
      Compositor.finish(ctx, base, 1, project, layout, time);
      return ctx.getImageData(0, 0, project.width, project.height).data;
    };
    const same = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
    const plain = same(pixels(1.3), b.getImageData(0, 0, project.width, project.height).data);
    Object.assign(project.look, { grain: 0.5, dust: 0.6, scanlines: 0.4, vhs: 0.6, filter: 'sepia' });
    Object.assign(project.frame, {
      vignette: 0.6,
      border: 'corners',
      label: true,
      rec: true,
      timecode: true,
    });
    project.cells[2].filter = 'red';
    Project.changed('look');
    const first = pixels(1.3);
    return {
      plain,
      repeatable: same(first, pixels(1.3)),
      changes: !same(first, pixels(1.4)),
      timecode: Effects.timecode(30 * 83 + 12, 30),
    };
  });
  check(lookCheck.plain, 'with no Look or Frame the picture passes through unchanged');
  check(
    lookCheck.repeatable && lookCheck.changes,
    'grain, dust and VHS are the same for the same frame, and move'
  );
  check(lookCheck.timecode === '00:01:23:12', `timecode counts frames (${lookCheck.timecode})`);
  // Edge moves the border (and the text) in by a share of the width across and of the height down, or out to
  // the edge; 0 is where they always were (5% of the height in)
  const edgeCheck = await page.evaluate(() => {
    const at = (edge) => {
      const canvas = new OffscreenCanvas(640, 360);
      const ctx = canvas.getContext('2d');
      const project = structuredClone(Project.data);
      Object.assign(project.frame, { border: 'line', colour: '#ffffff', vignette: 0, edge });
      Object.assign(project.frame, { label: false, rec: false, timecode: false, date: false });
      Effects.frameItems(ctx, { x: 0, y: 0, w: 640, h: 360 }, project, 0, 0, '');
      const d = ctx.getImageData(0, 0, 640, 360).data;
      const lit = (x, y) => d[(y * 640 + x) * 4 + 3] > 100;
      let left = 0;
      let top = 0;
      while (left < 320 && !lit(left, 180)) left++;
      while (top < 180 && !lit(320, top)) top++;
      return `${left},${top}`;
    };
    return { usual: at(0), inwards: at(0.1), outwards: at(-0.05), saved: Project.frameDefaults().edge };
  });
  check(
    edgeCheck.usual === '17,17' &&
      edgeCheck.inwards === '81,53' &&
      edgeCheck.outwards === '0,0' &&
      edgeCheck.saved === 0,
    `Edge moves the frame in by a share of each side, or out to the edge ` +
      `(0: ${edgeCheck.usual}, +10%: ${edgeCheck.inwards}, −5%: ${edgeCheck.outwards})`
  );
  probe = await render(1, 'look.mp4');
  check(probe === '1920,1080,30', `render with Look and Frame is 1920×1080, 30 frames (${probe})`);

  // logos: an image library of their own, placed over cells, and image cells
  await page.locator('#image-actions input[webkitdirectory]').setInputFiles(path.join(clips, 'Logos'));
  await page.waitForFunction(() => Images.counts().ready === 2, null, { timeout: 30000 });
  const logoCheck = await page.evaluate(() => {
    const p = Project.data;
    Object.assign(p.logos, {
      on: true,
      source: { kind: 'images', id: 'Logos' },
      cycle: 'sequence',
      timing: 'interval',
      every: 2,
      hold: 1,
      fade: 0.25,
      scope: 'all',
    });
    p.cells[4].source = { kind: 'image', id: 'Logos/acme.png' };
    Project.changed('logos');
    const a = Logos.state(p, 0, 0.5); // cell 1 shows its logo for 1 s of every 2
    const gap = Logos.state(p, 0, 1.5);
    p.logos.timing = 'always';
    const b0 = Logos.state(p, 0, 0.5); // always on, the next cell has the next logo
    const b = Logos.state(p, 1, 0.5);
    p.logos.timing = 'interval';
    return {
      inLibrary: Library.counts().ready === 12 && Images.counts().ready === 2,
      shown: !!a && !!b && a.alpha === 1,
      turns: b0 && b && b0.image.id !== b.image.id,
      hidden: !gap,
      imageCell: Schedule.at(p.cells[4], 1) === null,
    };
  });
  check(logoCheck.inLibrary, 'logos load into their own library, not the clips');
  check(
    logoCheck.shown && logoCheck.turns && logoCheck.hidden && logoCheck.imageCell,
    'logos show at intervals, cells take turns, and an image cell plays no clip'
  );
  probe = await render(1, 'logos.mp4');
  check(probe === '1920,1080,30', `render with logos is 1920×1080, 30 frames (${probe})`);
  await page.evaluate(() => {
    Project.data.logos.on = false;
    Project.data.cells[4].source = { kind: 'clip', id: 'Set A/clip5.mp4' };
    Project.changed('logos');
  });

  // spans: merge the top-left 2×2 into one picture, with the gap cutting through it like monitor bezels
  await page.locator('.cell-box').nth(0).click();
  await page
    .locator('.cell-box')
    .nth(4)
    .click({ modifiers: ['Shift'] });
  await page.click('#cell button:text-is("Merge")');
  const spanCheck = await page.evaluate(() => {
    const p = Project.data;
    p.gap = 12;
    p.spanBezel = true;
    Project.changed('size');
    const layout = Layout.compute(p);
    const lead = layout.rects[0];
    const right = layout.rects[2];
    return {
      spans: JSON.stringify(p.spans),
      covered: [1, 3, 4].every((index) => layout.rects[index] === null),
      lead: lead && lead.x === right.x - 12 - lead.w && lead.h > layout.cellH * 2,
      bezels: layout.bezels.length,
      boxes: document.querySelectorAll('.cell-box').length,
    };
  });
  check(
    spanCheck.spans === '[{"col":0,"row":0,"cols":2,"rows":2}]' &&
      spanCheck.covered &&
      spanCheck.lead &&
      spanCheck.bezels === 2 &&
      spanCheck.boxes === 6,
    `a 2×2 span covers its cells, with bezels (${spanCheck.spans}, ${spanCheck.bezels} bezels, ${spanCheck.boxes} boxes)`
  );
  probe = await render(1, 'span.mp4');
  check(probe === '1920,1080,30', `render with a span is 1920×1080, 30 frames (${probe})`);
  await page.click('#cell button:text-is("Split")');
  await page.evaluate(() => {
    Project.data.gap = 0;
    Project.data.spanBezel = false;
    Project.changed('size');
  });
  check((await page.evaluate(() => Project.data.spans.length)) === 0, 'split span removes it');

  // TV transitions and transition clips
  await page
    .locator('#library-actions input[webkitdirectory]')
    .setInputFiles(path.join(clips, 'Transitions'));
  await page.waitForFunction(() => Library.counts().waiting === 0 && Library.counts().ready === 14, null, {
    timeout: 30000,
  });
  const transitionCheck = await page.evaluate(() => {
    Object.assign(Project.data.swaps, {
      on: true,
      pool: 'library',
      when: 'random',
      every: 1.2,
      transition: 0.6,
      blends: [...Object.keys(TRANSITIONS), 'clip'],
      transitionFolder: 'Transitions',
      transitionBlend: 'screen',
      seed: 99,
    });
    Project.data.loop.on = false;
    Project.changed('swaps');
    const seen = new Set();
    let overlays = 0;
    let transitionClipsInPool = 0;
    for (let frame = 0; frame < 30 * 20; frame++) {
      for (const cell of Project.data.cells) {
        const layers = Schedule.at(cell, frame / 30).layers;
        if (layers.length > 1) seen.add(layers[1].blend);
        if (layers.some((layer) => layer.overlay && layer.clip.folderId === 'Transitions')) overlays++;
        if (layers.some((layer) => !layer.overlay && layer.clip.folderId === 'Transitions'))
          transitionClipsInPool++;
      }
    }
    const expected = [...Object.keys(TRANSITIONS), 'clip'].sort().join(',');
    return { seen: [...seen].sort().join(','), expected, overlays, transitionClipsInPool };
  });
  check(
    transitionCheck.seen === transitionCheck.expected,
    `every TV transition and transition clips get used (${transitionCheck.seen})`
  );
  check(
    transitionCheck.overlays > 0 && transitionCheck.transitionClipsInPool === 0,
    `transition clips play over cuts and never as content (${transitionCheck.overlays} cell-frames)`
  );
  // the Clip folder can be one of your own folders, one holding only folders too
  const binTransitions = await page.evaluate(() => {
    const swaps = Project.data.swaps;
    const kept = JSON.stringify([Project.data.bins, swaps]);
    const ids = [...Media.folder('Transitions').clipIds];
    const bin = (id, name, parent, clipIds) => ({ id, name, colour: 'none', parent, clipIds });
    Project.data.bins = [bin('tr-top', 'Cuts', '', []), bin('tr-in', 'Bars', 'tr-top', ids)];
    Project.changed('bins');
    const select = $('#transition-folder');
    const before = select.value; // the disk folder, still chosen
    const options = [...select.options].map((option) => option.textContent);
    select.value = 'bin:tr-top';
    select.dispatchEvent(new Event('change'));
    let overlays = 0;
    let content = 0;
    for (let frame = 0; frame < 30 * 20; frame++)
      for (const cell of Project.data.cells)
        for (const layer of Schedule.at(cell, frame / 30).layers)
          if (ids.includes(layer.clip.id)) layer.overlay ? overlays++ : content++;
    const chosen = Project.data.swaps.transitionFolder;
    const error = select.classList.contains('error');
    const missing = Bundle.missing(Project.data).filter((name) => /bin:|tr-/.test(name)).length;
    // a preset taken to a project without that folder goes back to the one on disk
    Project.data.bins[0].path = 'Transitions';
    const preset = Presets.add('bin test', ['swaps']);
    Project.data.bins = [];
    Project.changed('bins');
    const deleted = select.selectedOptions[0].textContent;
    Presets.apply(preset);
    const elsewhere = `${Project.data.swaps.transitionFolder} ${select.value}`;
    Presets.remove(preset);
    [Project.data.bins, Project.data.swaps] = JSON.parse(kept);
    Project.changed('bins');
    return { before, options, chosen, overlays, content, error, missing, deleted, elsewhere };
  });
  check(
    binTransitions.before === 'Transitions' &&
      binTransitions.options.includes('▦ Cuts (2)') &&
      binTransitions.options.includes('\u00a0\u00a0▦ Bars (2)') &&
      binTransitions.chosen === 'bin:tr-top' &&
      binTransitions.overlays > 0 &&
      binTransitions.content === 0 &&
      !binTransitions.error &&
      !binTransitions.missing &&
      binTransitions.deleted === 'deleted folder' &&
      binTransitions.elsewhere === 'Transitions Transitions',
    `transition clips can come from your own folders, a folder of folders too (${JSON.stringify(binTransitions)})`
  );
  // a TV transition draws the same whatever the cell before it left set (it once kept an overlay's alpha)
  const leftover = await page.evaluate(() => {
    const solid = (colour) => {
      const canvas = new OffscreenCanvas(160, 90);
      const c = canvas.getContext('2d');
      c.fillStyle = colour;
      c.fillRect(0, 0, 160, 90);
      return canvas;
    };
    const from = solid('#c04020');
    const to = solid('#2060c0');
    const rect = { x: 0, y: 0, w: 160, h: 90 };
    const draw = (dirty) => {
      const ctx = new OffscreenCanvas(160, 90).getContext('2d');
      if (dirty) {
        ctx.globalAlpha = 0.34;
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = '#ff00ff';
      }
      return Object.keys(TRANSITIONS).map((name) => {
        ctx.clearRect(0, 0, 160, 90);
        Transitions.draw(ctx, name, from, to, 1, rect, 0.4, seededRandom(5), 'test');
        return Array.from(ctx.getImageData(0, 0, 160, 90).data).join();
      });
    };
    const clean = draw(false);
    const dirty = draw(true);
    return Object.keys(TRANSITIONS).filter((name, i) => clean[i] !== dirty[i]);
  });
  check(
    !leftover.length,
    `TV transitions ignore what the cell before left set (${leftover.join(',') || 'all same'})`
  );
  // Pixel sort's settings: the defaults draw what it drew without them, every setting changes the picture, they
  // never touch the swap timelines, and its settings show under its row while it's in the list
  const pixelSort = await page.evaluate(() => {
    const picture = (seed) => {
      const canvas = new OffscreenCanvas(160, 90);
      const c = canvas.getContext('2d');
      const random = seededRandom(seed);
      c.fillStyle = '#204060'; // opaque, as cells are
      c.fillRect(0, 0, 160, 90);
      for (let i = 0; i < 120; i++) {
        c.fillStyle = `hsl(${random() * 360},70%,${random() * 100}%)`;
        c.fillRect(random() * 160, random() * 90, random() * 40, random() * 40);
      }
      return canvas;
    };
    const from = picture(1);
    const to = picture(2);
    const rect = { x: 0, y: 0, w: 160, h: 90 };
    const ctx = new OffscreenCanvas(160, 90).getContext('2d');
    const draw = (settings, amount = 0.42) => {
      const project = settings && { swaps: { pixelsort: Object.assign(PIXEL_SORT.defaults(), settings) } };
      Transitions.draw(ctx, 'pixelsort', from, to, 1, rect, amount, seededRandom(5), 'swap', project);
      return Array.from(ctx.getImageData(0, 0, 160, 90).data).join();
    };
    const plain = draw(null);
    const variants = {
      direction: 'left',
      sortBy: 'hue',
      runs: 'dark',
      reach: 0.3,
      lines: 0.4,
      steady: true,
      maxLength: 0.1,
      detail: 80,
      shape: 'hold',
      change: 'cut',
    };
    const same = Object.entries(variants)
      .filter(([key, value]) => {
        // Change shows past the middle; Same lines only where some lines stay as they are
        const amount = key === 'change' ? 0.55 : 0.42;
        const base = key === 'steady' ? { lines: 0.4 } : {};
        return draw({ ...base, [key]: value }, amount) === draw(base, amount);
      })
      .map(([key]) => key);
    const project = Project.data;
    project.swaps.blends = ['pixelsort'];
    Project.changed('swaps');
    UI.refreshSettings();
    const shown = !UI.pixelSortUi.item.hidden;
    const cell = project.cells.find((one) => one.source);
    const before = Schedule.timeline(cell, 30, project);
    project.swaps.pixelsort.direction = 'up';
    const after = Schedule.timeline(cell, 30, project);
    project.swaps.pixelsort = PIXEL_SORT.defaults();
    project.swaps.blends = ['crossfade'];
    Project.changed('swaps');
    UI.refreshSettings();
    return {
      defaults: plain === draw({}),
      same,
      shown,
      hidden: UI.pixelSortUi.item.hidden,
      cached: before === after,
    };
  });
  check(
    pixelSort.defaults && !pixelSort.same.length && pixelSort.shown && pixelSort.hidden && pixelSort.cached,
    `Pixel sort's settings each change it, its defaults draw as before, and they never touch the swaps (${JSON.stringify(pixelSort)})`
  );
  probe = await render(2, 'transitions.mp4');
  check(probe === '1920,1080,60', `render with TV transitions is 1920×1080, 60 frames (${probe})`);

  await page.evaluate(() => {
    Project.data.swaps = Project.swapDefaults();
    Project.data.look = Project.lookDefaults();
    Project.data.frame = Project.frameDefaults();
    Project.data.cells[2].filter = 'auto';
    Project.data.loop.on = false;
    Project.changed('look');
  });

  // audio: a click track gives 120 BPM, beats every 0.5 s, swaps on the beat, and a sound track in the render
  await page.locator('#input-pop input[type=file]').setInputFiles(path.join(clips, 'Audio', 'clicks120.wav'));
  await page.waitForFunction(() => Sound.buffer && Sound.analysis, null, { timeout: 30000 });
  const audioCheck = await page.evaluate(() => {
    const p = Project.data;
    const near = (value, step) => Math.abs(value / step - Math.round(value / step)) * step < 0.03;
    const grid = Sound.beats(p);
    p.audio.beatSource = 'hits';
    Schedule.mediaChanged();
    const hits = Sound.beats(p);
    p.audio.beatSource = 'grid';
    Schedule.mediaChanged();
    Object.assign(p.swaps, {
      on: true,
      when: 'beats',
      everyBeats: 2,
      jitter: 0,
      transition: 0,
      blends: ['crossfade'],
    });
    p.cells.forEach((cell) => (cell.swaps = 'on'));
    Project.changed('swaps');
    const swaps = [];
    for (let t = 0.1; t < 7.5; t += 0.1) {
      const swap = Schedule.lastSwap(p.cells[0], t, p);
      if (swap && !swaps.includes(swap.time)) swaps.push(swap.time);
    }
    p.audio.react.pulse.amount = 0.6;
    p.audio.react.flash.amount = 0.3;
    Project.changed('audio');
    const values = Sound.values(p, 2.01);
    return {
      bpm: Sound.analysis.bpm,
      on: p.audio.on,
      grid: grid.length >= 15 && grid.slice(0, 15).every((t) => near(t, 0.5)),
      hits: hits.length >= 14 && hits.every((t) => near(t, 0.5)),
      swaps: swaps.length >= 3 && swaps.every((t) => near(t, 1)),
      swapTimes: swaps.map((t) => t.toFixed(2)).join(' '),
      beat: values.beat > 0.8 && values.bass > 0.3,
      track: /clicks120/.test(document.querySelector('#input-pop .track').textContent),
    };
  });
  check(audioCheck.on && audioCheck.track, 'loading a track turns sound on and names it');
  check(Math.abs(audioCheck.bpm - 120) < 1, `click track reads as 120 BPM (${audioCheck.bpm})`);
  check(audioCheck.grid && audioCheck.hits, 'beat grid and detected hits land every 0.5 s');
  check(audioCheck.swaps, `swaps every 2 beats land on the beat (${audioCheck.swapTimes})`);
  check(audioCheck.beat, 'the reactions see the beat and the bass');
  await render(2, 'audio.mp4');
  probe = execFileSync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type,codec_name',
    '-of',
    'csv=p=0',
    path.join(out, 'audio.mp4'),
  ])
    .toString()
    .trim()
    .replace(/\n/g, ' ');
  check(/audio/.test(probe), `render with sound has a sound track (${probe})`);
  await page.evaluate(() => {
    Sound.clear();
    Project.data.audio = Project.audioDefaults();
    Project.data.swaps.on = false;
    Project.changed('audio');
  });
  check(
    (await page.evaluate(() => Sound.exporting(Project.data))) === false,
    'removing the track takes sound out of renders'
  );

  // a vertical output (Reels): the preset turns Cells: Fill on, the 3×3 grid fills 1080 × 1920 with 9:16 cells
  // and no bars, a render comes out 1080 × 1920; Cells: 16:9 puts the bars back; a landscape preset goes 16:9
  await page.selectOption('#composition select', '1080x1920');
  const reel = await page.evaluate(() => {
    const layout = Layout.compute(Project.data);
    const last = layout.rects[layout.rects.length - 1];
    return {
      fill: Project.data.cellsFill,
      cell: `${Math.round(layout.cellW)}x${Math.round(layout.cellH)}`,
      edges: `${layout.rects[0].x},${layout.rects[0].y},${last.x + last.w},${last.y + last.h}`,
      shown: $('#composition .toggles .on')?.textContent,
    };
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(out, 'reel.png') });
  const reelProbe = (await render(1, 'reel.mp4')).split('\n')[0];
  await page.click('#composition .toggles button[data-value="16:9"]');
  const reelBars = await page.evaluate(() => [
    Project.data.cellsFill,
    Math.round(Layout.compute(Project.data).cellH),
  ]);
  await page.click('#composition .toggles button[data-value="fill"]');
  await page.selectOption('#composition select', '1920x1080');
  const reelBack = await page.evaluate(() => Project.data.cellsFill);
  check(
    reel.fill &&
      reel.cell === '360x640' &&
      reel.edges === '0,0,1080,1920' &&
      reel.shown === 'Fill' &&
      reelProbe.startsWith('1080,1920,30') &&
      reelBars.join() === 'false,203' &&
      reelBack === false,
    `1080 × 1920 fills the frame with 9:16 cells and renders vertical; Cells 16:9 brings bars back (${reel.cell} ${reel.edges} ${reelProbe} ${reelBars})`
  );

  // mosh: freeze holds a frame, trails mix in the last frame, and the same settings give the same pictures
  const moshCheck = await page.evaluate(() => {
    const project = JSON.parse(JSON.stringify(Project.data));
    const layout = Layout.compute(project);
    const scale = 1 / 8;
    const source = new OffscreenCanvas(Math.round(project.width * scale), Math.round(project.height * scale));
    const sctx = source.getContext('2d');
    const rect = layout.rects[0];
    const cx = Math.round((rect.x + rect.w / 2) * scale);
    const cy = Math.round((rect.y + rect.h / 2) * scale);
    const run = (settings, frames = 30) => {
      project.mosh = Object.assign(Project.moshDefaults(), { on: true, seed: 7 }, settings);
      const state = Mosh.state();
      const reds = [];
      let hash = 0;
      for (let f = 0; f < frames; f++) {
        sctx.fillStyle = `rgb(${f * 8},${(f * 37) % 256},${(f * 91) % 256})`;
        sctx.fillRect(0, 0, source.width, source.height);
        sctx.fillStyle = '#fff';
        sctx.fillRect((f * 5) % source.width, 0, 6, source.height); // something that moves
        const out = Mosh.apply(state, source, scale, project, layout, f / project.fps);
        const data = out.getContext('2d').getImageData(0, 0, out.width, out.height).data;
        reds.push(data[(cy * out.width + cx) * 4]);
        for (let i = 0; i < data.length; i += 97) hash = (Math.imul(hash, 31) + data[i]) | 0;
      }
      return { reds, hash };
    };
    const freeze = run({ events: ['freeze'], chance: 1, every: 1, length: 0.6 });
    const trails = run({ events: [], trails: 0.5 }, 3);
    const all = { events: Object.keys(MOSH_EVENTS), chance: 0.7, every: 0.25, length: 0.4, trails: 0.3 };
    const a = run(all, 60);
    const b = run(all, 60);
    const plain = run({ events: [], trails: 0 }, 60);
    project.loop = { on: true, blend: 1 };
    project.mosh.trails = 0.3;
    return {
      freeze: freeze.reds.slice(1, 10).every((red) => red === 0) && freeze.reds[29] === 29 * 8,
      trails: trails.reds[1] > 0 && trails.reds[1] < 8 && trails.reds[2] > 8 && trails.reds[2] < 16,
      same: a.hash === b.hash,
      changes: a.hash !== plain.hash,
      preroll: Mosh.preroll(project),
    };
  });
  check(moshCheck.freeze, 'mosh freeze holds a frame, then lets go');
  check(moshCheck.trails, 'mosh trails mix in the last frame');
  check(
    moshCheck.same && moshCheck.changes,
    'every mosh event together: the same settings give the same pictures'
  );
  check(moshCheck.preroll > 0, `loop mode draws ${moshCheck.preroll} frames first so mosh loops seamlessly`);
  await page.evaluate(() => {
    Object.assign(Project.data.mosh, {
      on: true,
      events: Object.keys(MOSH_EVENTS),
      chance: 0.6,
      every: 0.25,
      length: 0.4,
      trails: 0.3,
    });
    Project.changed('mosh');
  });
  probe = await render(1, 'mosh.mp4');
  check(probe === '1920,1080,30', `render with mosh is 1920×1080, 30 frames (${probe})`);
  await page.evaluate(() => {
    Project.data.mosh.on = false;
    Project.changed('mosh');
  });

  // scenes: a 3×3 scene and a green 2×2 scene, one second each on the base layer, with a dip to black between
  await page.evaluate(() => UI.setGrid(3, 3));
  await fillOnePerCell(page);
  await page.click('text=+ New scene');
  await page.click('text=+ New scene'); // a copy of the first, open: the edits below go into it
  await page.evaluate(() => {
    UI.setOwnGrid(true); // (else every scene is on the one grid)
    UI.setGrid(2, 2);
    Project.data.look.filter = 'green';
    Project.changed('look');
  });
  const opened = await page.evaluate(() => {
    const [a, b] = Project.data.scenes;
    return `${a.data.cols}×${a.data.rows} ${b.data.cols}×${b.data.rows} ${b.data.look.filter} ${Project.data.openScene === b.id}`;
  });
  check(opened === '3×3 2×2 green true', `edits go into the open scene, not the others (${opened})`);
  await page.evaluate(() => {
    const [a, b] = Project.data.scenes;
    UI.addSceneBar(a.id, 0, 0);
    UI.selectedBar().length = 1;
    UI.addSceneBar(b.id, 0, 1);
    UI.selectedBar().length = 1;
    Object.assign(Project.data.timeline, { transition: 'black', length: 0.4, on: false });
    Project.changed('scenes');
  });
  await page.click('text=Play the sequence');
  await page.click('text=Fit render length');
  const sceneCheck = await page.evaluate(() => {
    const p = Project.data;
    const a = Scenes.at(p, 0.5);
    const b = Scenes.at(p, 1.5);
    return {
      grids: `${a.cols}×${a.rows} ${b.cols}×${b.rows}`,
      looks: a.look.filter === 'none' && b.look.filter === 'green',
      repeats: Scenes.at(p, 2.5) === a,
      duration: p.exportDuration,
      dip: Scenes.transitionAt(b, 1).amount,
    };
  });
  check(
    sceneCheck.grids === '3×3 2×2' && sceneCheck.looks && sceneCheck.repeats,
    `the sequence plays each scene's own grid and look, then repeats (${sceneCheck.grids})`
  );
  check(
    sceneCheck.duration === 2 && sceneCheck.dip === 0.5,
    'Fit render length gives one pass of the sequence'
  );
  probe = await render(2, 'scenes.mp4');
  check(probe === '1920,1080,60', `render with scenes is 1920×1080, 60 frames (${probe})`);
  const pixel = (frame, file = 'scenes.mp4') => [
    ...execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-i',
      path.join(out, file),
      '-vf',
      `select=eq(n\\,${frame}),scale=1:1:flags=area`,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ]),
  ];
  const [first, dip, second] = [pixel(12), pixel(30), pixel(48)];
  check(
    Math.max(...dip) < 20 && second[1] > second[0] * 1.5 && second[1] > second[2] * 1.5 && first[0] > 40,
    `the render dips to black between scenes and the second is green (${first} / ${dip} / ${second})`
  );

  // layers: a scene on a higher layer covers only its matrix groups' cells; a random takeover rolls from the
  // seed, the same every time, differently for another seed, and the seed goes into the file name
  const layers = await page.evaluate(() => {
    const p = Project.data;
    const [a] = p.scenes;
    const grouped = JSON.parse(JSON.stringify(a));
    grouped.id = 'grouped';
    grouped.name = 'Grouped';
    grouped.data.cells.forEach((cell, i) => {
      cell.matrix = i < 2 ? 'A' : '';
      cell.source = { kind: 'folder', id: 'Loose files' };
    });
    p.scenes.push(grouped);
    p.timeline.bars = [
      { id: 'base', layer: 0, kind: 'scene', scene: a.id, start: 0, length: 6, claim: 'all' },
      { id: 'top', layer: 2, kind: 'scene', scene: 'grouped', start: 1, length: 1, claim: 'groups' },
      {
        id: 'rnd',
        layer: 1,
        kind: 'random',
        start: 2,
        length: 4,
        rule: {
          every: [0.5, 1],
          last: [0.5, 1],
          screens: [2, 4],
          chance: 100,
          source: { kind: 'folder', id: 'Loose files' },
          salt: 0,
        },
      },
    ];
    p.timeline.seed = 4242;
    Project.changed('scenes');
    const at1 = Scenes.at(p, 1.5);
    const rolls = (seed) => {
      p.timeline.seed = seed;
      Project.changed('scenes');
      return JSON.stringify(Scenes.events(p, p.timeline.bars[2], 0, 9));
    };
    const one = rolls(4242);
    const again = rolls(4242);
    const other = rolls(777);
    rolls(4242);
    const event = Scenes.events(p, p.timeline.bars[2], 0, 9)[0];
    const during = Scenes.at(p, (event.start + event.end) / 2);
    const taken = during.cells.filter((cell) => cell.source && cell.source.id === 'Loose files').length;
    return {
      covered: at1.cells.map((cell) => (cell.matrix ? 'A' : '.')).join(''),
      kept: at1.cells[2].source.id === a.data.cells[2].source.id,
      same: one === again,
      differs: one !== other,
      taken: taken === event.cells.length,
      name: Exporter.baseName(p),
    };
  });
  check(
    layers.covered === 'AA.......' && layers.kept,
    `a scene on a higher layer covers only its matrix group's cells (${layers.covered})`
  );
  check(
    layers.same && layers.differs && layers.taken,
    'random takeovers come from the seed and take over their cells'
  );
  check(/-seed4242$/.test(layers.name), `the file name carries the seed (${layers.name})`);
  // an old timeline (items one after another) opens as base-layer bars
  const migrated = await page.evaluate(() => {
    const made = Project.normalise({
      scenes: [{ id: 'x', name: 'X', data: {} }],
      timeline: {
        items: [
          { scene: 'x', length: 2 },
          { scene: 'x', length: 3 },
        ],
      },
    });
    return (
      made.timeline.bars.map((bar) => `${bar.layer}:${bar.start}+${bar.length}`).join(' ') +
      (made.timeline.items ? ' items' : '')
    );
  });
  check(migrated === '0:0+2 0:2+3', `an old timeline opens as bars on the base layer (${migrated})`);
  await page.evaluate(() => {
    const p = Project.data;
    p.scenes = p.scenes.filter((scene) => scene.id !== 'grouped');
    p.timeline.bars = p.timeline.bars.filter((bar) => bar.layer === 0);
    p.timeline.bars[0].length = 1;
    p.exportDuration = 2;
    p.timeline.on = false;
    p.openScene = null;
    p.look.filter = 'none';
    Project.changed('scenes');
  });
  await page.evaluate(() => UI.setGrid(3, 3));
  await fillOnePerCell(page);

  // batch: the working setup and the timeline, two copies each, four files with their own names and seeds
  const batchCheck = await page.evaluate(() => {
    const p = Project.data;
    Object.assign(p.batch, { sources: ['working', 'timeline'], copies: 2, fourThree: 'as' });
    p.exportDuration = 0.5;
    Project.changed('export');
    const list = Batch.variations(p);
    const again = Batch.variations(p);
    return {
      names: list.map((v) => v.project.renderName),
      timeline: list.map((v) => v.project.timeline.on).join(),
      reseeded: list[0].project.swaps.seed !== list[1].project.swaps.seed,
      kept: list[0].project.swaps.seed === p.swaps.seed,
      same:
        JSON.stringify(list.map((v) => v.project.cells.map((c) => c.seed))) ===
        JSON.stringify(again.map((v) => v.project.cells.map((c) => c.seed))),
      button: document.querySelector('#export button.wide:not(.primary):not(.quiet)').textContent,
    };
  });
  check(
    new Set(batchCheck.names).size === 4 && batchCheck.timeline === 'false,false,true,true',
    `a batch of 2 sources × 2 copies is 4 renders with their own names (${batchCheck.names.join(' ')})`
  );
  check(
    batchCheck.reseeded && batchCheck.kept && batchCheck.same,
    'copy 1 keeps the seeds, others get the same new seeds each time'
  );
  const batchFiles = [];
  const onDownload = (download) => batchFiles.push(download.suggestedFilename());
  page.on('download', onDownload);
  await page.click('text=/Render batch/');
  await page.waitForFunction(
    () => !Exporter.running && /Rendered 4|Failed/.test(document.body.textContent),
    null,
    {
      timeout: 300000,
    }
  );
  await page.waitForTimeout(500);
  page.off('download', onDownload);
  console.log('     ' + (await page.locator('#export-message').textContent()).slice(0, 160));
  check(
    batchFiles.length === 4 && batchFiles.every((name) => /-(working|timeline)-v[12]\.mp4$/.test(name)),
    `batch render made 4 files (${batchFiles.join(' ')})`
  );
  await page.evaluate(() => {
    Project.data.batch = { sources: ['working'], copies: 1, fourThree: 'as' };
    Project.changed('export');
  });

  // the views: the bar along the top shows each view's sections; Scenes shows the open scene, the Sequencer
  // plays the sequence, and the view is remembered
  const views = await page.evaluate(() => {
    const shown = () =>
      [...document.querySelectorAll('#left > section, #right > section, #right > .group')]
        .filter((node) => !node.hidden)
        .map((node) => node.dataset.key)
        .join(',');
    const out = {};
    for (const key of ['library', 'wall', 'scenes', 'sequencer', 'sources', 'render']) {
      if (key === 'wall') UI.setView('scenes');
      document
        .querySelector(key === 'wall' ? '#side-tabs [data-tab=wall]' : `#view-tabs button[data-view=${key}]`)
        .click();
      if (key === 'scenes') document.querySelector('#side-tabs [data-tab=scenes]').click();
      out[key] = { shown: shown(), on: Project.data.timeline.on, lanes: !$('#sequencer').hidden };
      out[key].right = $('#right').offsetWidth === $('#left').offsetWidth;
      if (key === 'library')
        out.browser =
          getComputedStyle($('#browser')).display === 'grid' && $('#preview-stack').offsetWidth > 200;
    }
    out.saved = JSON.parse(localStorage.getItem('videoarray.ui')).view;
    return out;
  });
  check(
    views.library.shown === 'library,images,formatting,loop,generate' &&
      views.browser &&
      views.wall.shown === 'wall,g-global,g-cell' &&
      views.wall.right &&
      views.scenes.shown.startsWith('library,scenes,presets') &&
      !views.scenes.on &&
      views.sequencer.on &&
      views.sequencer.lanes &&
      views.sequencer.shown.includes('sequence') &&
      views.render.shown.endsWith('g-output') &&
      views.sources.shown === 'sources,send,diagnostics,live' &&
      views.saved === 'render',
    `each view shows its own sections, and the Sequencer plays the sequence (${views.scenes.shown} / ${views.sequencer.shown})`
  );
  await page.evaluate(() => {
    Project.data.timeline.on = false;
    Project.changed('scenes');
  });
  await showAll();

  // your own folders (the Library view's browser): a file can be in several, they nest, keep an order, play in a
  // cell like a folder from disk, and Remove there takes a file out of every folder
  page.once('dialog', (dialog) => dialog.accept()); // Remove asks first when cells use the file
  const bins = await page.evaluate(async () => {
    const ids = Media.folder('Set A').clipIds.slice(0, 3);
    const name = (id) => id.split('/').pop();
    UI.newBin('');
    const top = UI.browser.bin;
    Media.bin(top).name = 'Picks';
    UI.addToBin(top, ids);
    UI.newBin(top);
    const inner = UI.browser.bin;
    UI.addToBin(inner, [ids[0]]);
    UI.browser.bin = top;
    UI.moveInBin([ids[2]], ids[0]);
    const order = Media.bin(top).clipIds.map(name);
    const saved = JSON.parse(JSON.stringify(Project.data.bins));
    const cell = Project.data.cells[0];
    const before = cell.source;
    cell.source = { kind: 'bin', id: top };
    Project.changed('cells');
    const plays = Schedule.at(cell, 0.5).layers.map((layer) => name(layer.clip.id));
    const label = Media.sourceName(cell.source);
    cell.source = before;
    Project.changed('cells');
    // the red ✕ on a folder's row deletes that folder; the lists have no Proxy / Source columns
    const view = UI.view;
    UI.setView('library');
    UI.newBin('');
    const spare = UI.browser.bin;
    document.querySelector('#browser .br-bin.on .br-x').click();
    const crossed = !Media.bin(spare) && !!Media.bin(top) && !!Media.bin(inner);
    const heads = [...document.querySelectorAll('#browser th')].map((th) => th.textContent).join();
    const columns =
      !/Proxy|Source/.test(heads) &&
      document.querySelectorAll('#browser td .br-x').length > 0 &&
      document.documentElement.scrollWidth <= innerWidth;
    UI.setView(view);
    const file = Media.clip(ids[0]).file;
    UI.removeBrowserClips([ids[0]]);
    const after = [Media.bin(top).clipIds.length, Media.bin(inner).clipIds.length, !!Media.clip(ids[0])];
    Library.add([{ file, path: ids[0] }]); // back, for the tests after this
    for (let i = 0; i < 100 && Media.clip(ids[0]).status !== 'ready'; i++)
      await new Promise((resolve) => setTimeout(resolve, 50));
    Project.data.bins = [];
    Project.changed('bins');
    return {
      order,
      nested: saved.find((bin) => bin.id === inner).parent === top,
      plays,
      label,
      after,
      first: name(ids[2]),
      crossed,
      columns,
    };
  });
  check(
    bins.order.join() === [bins.first, ...bins.order.slice(1)].join() &&
      bins.order[0] === bins.first &&
      bins.nested &&
      bins.order.includes(bins.plays[0]) &&
      bins.label === '▦ Picks' &&
      bins.after.join() === '2,0,false' &&
      bins.crossed &&
      bins.columns,
    `your folders nest, keep their order, play in a cell, and Remove takes a file out of all of them, ✕ deletes a folder, the view fits the window (${bins.crossed} ${bins.columns} ${bins.order.join(' ')} → ${bins.plays.join()}, ${bins.after.join()})`
  );
  // nothing leaves the window: every view at 1280 × 720 with a long file name picked in the Library
  await page.setViewportSize({ width: 1280, height: 720 });
  const bounds = await page.evaluate(async () => {
    const id = Media.folder('Set A').clipIds[1];
    const clip = Media.clip(id);
    const plain = clip.name;
    clip.name = 'YTSave.to_YouTube_Media_gnI4jrDU4UA_Free-Vj-Loop-29_001_1080p_with_a_very_long_name.mp4';
    const view = UI.view;
    const outside = [];
    ViewMotion.on = false; // (what lies where once a view stands still)
    for (const key of ['library', 'wall', 'scenes', 'sequencer', 'render', 'sources']) {
      UI.setView(key);
      if (key === 'library') {
        UI.browser.sel = [id];
        UI.refreshBrowser();
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
      for (const node of document.body.querySelectorAll('*')) {
        const rect = node.getBoundingClientRect();
        if (rect.width < 4 || rect.height < 4 || node.closest('[hidden]')) continue; // tiny: offscreen helpers
        // inside a box that scrolls it's reachable; else it must sit inside the box that clips it, or the window
        let box = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
        let scrolls = false;
        for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) {
          const style = getComputedStyle(up);
          const overflow = style.overflowX + style.overflowY;
          if (/auto|scroll/.test(overflow)) {
            scrolls = true;
            break;
          }
          if (/hidden|clip/.test(overflow)) {
            const r = up.getBoundingClientRect();
            box = {
              left: Math.max(box.left, r.left),
              top: Math.max(box.top, r.top),
              right: Math.min(box.right, r.right),
              bottom: Math.min(box.bottom, r.bottom),
            };
          }
        }
        if (scrolls) continue;
        if (rect.right > box.right + 1 || rect.bottom > box.bottom + 1 || rect.left < box.left - 1)
          outside.push(
            `${key}: ${node.tagName.toLowerCase()}${node.id ? '#' + node.id : ''}.${node.className} ${[rect.left, rect.right, rect.top, rect.bottom, box.right, box.bottom].map(Math.round)} ${node.parentElement.tagName}.${node.parentElement.className}`
          );
      }
    }
    clip.name = plain;
    UI.setView(view);
    ViewMotion.on = true;
    return outside;
  });
  await page.setViewportSize({ width: 1500, height: 900 });
  check(
    !bounds.length,
    `every view fits a 1280 × 720 window, long names included (${bounds.slice(0, 4).join(', ') || 'nothing outside'})`
  );
  // duplicating sequencer bars: Ctrl+C / Ctrl+V at the playhead on the selected layer, Ctrl+D right after,
  // Alt + drag a copy; and the noise band at the top of the timeline sits under its ruler
  const dupView = await page.evaluate(() => {
    const view = UI.view;
    const saved = JSON.stringify(Project.data.timeline);
    UI.setView('sequencer');
    const duration = Project.data.exportDuration;
    Project.data.exportDuration = 30;
    UI.setZoom(null);
    const timeline = Project.data.timeline;
    timeline.bars = [];
    timeline.layers = 3;
    UI.addBar({ kind: 'random', layer: 1, start: 1, length: 4, rule: Scenes.ruleDefaults() });
    Clock.seek(10);
    UI.seq.layer = 2;
    if (document.activeElement) document.activeElement.blur();
    return { view, saved, duration };
  });
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await page.keyboard.press('Control+d');
  const dupKeys = await page.evaluate(() =>
    Project.data.timeline.bars.map((bar) => `${bar.layer}@${bar.start}+${bar.length}`).join(' ')
  );
  const barNode = page.locator('.seq-lane .seq-bar:not(.repeat)').first();
  await barNode.scrollIntoViewIfNeeded();
  const barBox = await barNode.boundingBox();
  barBox.x = Math.max(barBox.x, 0);
  await page.keyboard.down('Alt');
  await page.mouse.move(barBox.x + 10, barBox.y + barBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(barBox.x + 90, barBox.y + barBox.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  const dup = await page.evaluate(({ view, saved, duration }) => {
    const bars = Project.data.timeline.bars;
    const out = {
      count: bars.length,
      ids: new Set(bars.map((bar) => bar.id)).size,
      kept: bars.filter((bar) => bar.layer === 1 && bar.start === 1).length,
    };
    Project.data.timeline = JSON.parse(saved);
    Project.data.exportDuration = duration;
    Project.changed('scenes', { apart: true });
    UI.setView(view);
    return out;
  }, dupView);
  await showAll();
  check(
    dupKeys === '1@1+4 2@10+4 2@14+4' && dup.count === 4 && dup.ids === 4 && dup.kept === 1,
    `sequencer bars copy, paste, duplicate and Alt + drag a copy (${dupKeys}, ${JSON.stringify(dup)})`
  );

  // trimming a bar's start (the end stays) and B cutting the selected bar at the playhead: both halves play on
  // as the whole did (a random bar's takeovers stay put; no scene change at a cut between the same scene)
  const bladeSetup = await page.evaluate(() => {
    const view = UI.view;
    const saved = JSON.stringify(Project.data.timeline);
    const sceneSaved = JSON.stringify(Project.data.scenes);
    UI.setView('sequencer');
    const duration = Project.data.exportDuration;
    Project.data.exportDuration = 30;
    UI.setZoom(null);
    if (!Project.data.scenes.length) UI.newScene();
    const timeline = Project.data.timeline;
    timeline.bars = [];
    timeline.layers = 3;
    timeline.transition = 'black';
    timeline.length = 1;
    const sceneId = Project.data.scenes[0].id;
    UI.addBar({ kind: 'scene', scene: sceneId, layer: 0, start: 0, length: 12, claim: 'all' });
    UI.addBar({
      kind: 'random',
      layer: 1,
      start: 1,
      length: 10,
      rule: Object.assign(Scenes.ruleDefaults(), {
        chance: 100,
        every: [0.5, 1],
        last: [0.5, 1],
        source: { kind: 'folder', id: 'Set A' },
      }),
    });
    const random = timeline.bars[1];
    window.takeovers = () => {
      const out = [];
      for (let t = 0; t < 12; t += 0.1)
        out.push(
          Scenes.playing(Project.data, t, 0)
            .over.map((o) => (o.event ? `${o.event.start.toFixed(2)}:${o.event.cells}` : ''))
            .join()
        );
      return out.join('|');
    };
    window.takeoversBefore = takeovers();
    window.takeoverCount = takeoversBefore.split('|').filter(Boolean).length;
    UI.seq.selected = random.id;
    Clock.seek(4.3);
    if (document.activeElement) document.activeElement.blur();
    return { view, saved, sceneSaved, duration };
  });
  await page.keyboard.press('b');
  await page.evaluate(() => {
    UI.seq.selected = Project.data.timeline.bars[0].id;
    Clock.seek(6);
  });
  await page.keyboard.press('b');
  // no dip at the cut; a scene on a higher layer starting gets one
  const changes = await page.evaluate(() => {
    const project = Object.assign({}, Project.data, { exportDuration: 30 });
    const atCut = Scenes.transitionAt(project, 6);
    const sceneId = Project.data.scenes[0].id;
    project.timeline = JSON.parse(JSON.stringify(Project.data.timeline));
    project.timeline.bars.push({
      id: 'upper',
      kind: 'scene',
      scene: sceneId,
      layer: 2,
      start: 3,
      length: 2,
      claim: 'all',
    });
    Scenes.stamp++;
    const upper = Scenes.transitionAt(project, 3) && Scenes.transitionAt(project, 5);
    Scenes.stamp++;
    return { noDip: !atCut, upper: !!upper };
  });
  await page.evaluate(() => UI.refreshSequencer());
  // drag the left end of the last base piece 40 px to the right
  const grip = page.locator('.seq-lane .seq-bar:not(.repeat) .seq-grip.start').last();
  await grip.scrollIntoViewIfNeeded();
  const gripBox = await grip.boundingBox();
  const lastBase = await page.evaluate(() => {
    const bar = Project.data.timeline.bars.filter((b) => b.layer === 0).sort((a, b) => b.start - a.start)[0];
    return { id: bar.id, end: bar.start + bar.length };
  });
  await page.mouse.move(gripBox.x + 3, gripBox.y + gripBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(gripBox.x + 43, gripBox.y + gripBox.height / 2, { steps: 4 });
  await page.mouse.up();
  const blade = await page.evaluate(
    ({ view, saved, sceneSaved, duration, lastBase }) => {
      const bars = Project.data.timeline.bars;
      const trimmed = bars.find((bar) => bar.id === lastBase.id);
      const out = {
        pieces: bars
          .map((bar) => `${bar.layer}@${+bar.start.toFixed(2)}+${+bar.length.toFixed(2)}`)
          .join(' '),
        same: takeovers() === takeoversBefore,
        some: takeoverCount,
        trimmed: trimmed.start > 6 && Math.abs(trimmed.start + trimmed.length - lastBase.end) < 1e-6,
      };
      Project.data.timeline = JSON.parse(saved);
      Project.data.scenes = JSON.parse(sceneSaved);
      Project.data.exportDuration = duration;
      Project.changed('scenes', { apart: true });
      UI.setView(view);
      return out;
    },
    Object.assign(bladeSetup, { lastBase })
  );
  await showAll();
  check(
    blade.pieces.startsWith('0@0+6') &&
      blade.pieces.includes('1@1+3.3 1@4.3+6.7') &&
      blade.same &&
      blade.some > 20 &&
      changes.noDip &&
      changes.upper &&
      blade.trimmed,
    `bars trim from the start and B cuts one in two that plays on unchanged; scenes on upper layers get the Change too (${JSON.stringify(blade)} ${JSON.stringify(changes)})`
  );

  // keys 1–6 switch views in the tabs' order; Space only plays / pauses, even on a focused button; the folder buttons; no scroll
  // bars, and noise bands where a pane has more to show (every scrolling box in the page is in SCROLLERS)
  const viewBefore = await page.evaluate(() => {
    if (document.activeElement) document.activeElement.blur();
    return UI.view;
  });
  const viewKeys = [];
  // Scenes after the Sequencer, which turns the sequence on: the tests below need the working setup playing
  for (const digit of ['3', '4', '5', '6', '2', '1']) {
    await page.keyboard.press(digit);
    viewKeys.push(await page.evaluate(() => UI.view));
  }
  await page.evaluate(() => {
    Clock.pause();
    window.spacePressed = 0;
    const button = [...document.querySelectorAll('#browser button')].find(
      (b) => b.textContent === '+ New folder'
    );
    button.addEventListener('click', () => window.spacePressed++);
    button.focus();
  });
  await page.keyboard.press('Space');
  const space = await page.evaluate(() => {
    const out = { playing: Clock.playing, pressed: window.spacePressed, bins: Project.data.bins.length };
    Clock.pause();
    return out;
  });
  const browserButtons = await page.evaluate(() =>
    [...document.querySelectorAll('#browser .br-head button')].map((b) => b.textContent).join('|')
  );
  const hints = await page.evaluate(async () => {
    const missing = [...document.querySelectorAll('body *')].filter((node) => {
      const style = getComputedStyle(node);
      return /auto|scroll/.test(style.overflowX + style.overflowY) && !node.matches(ScrollHints.SCROLLERS);
    });
    const bars = getComputedStyle(document.querySelector('#left')).scrollbarWidth;
    // the left panel: as short as it gets, so it has more below
    const left = document.querySelector('#left');
    left.scrollTop = 0;
    ScrollHints.dirty = true;
    await new Promise((resolve) => setTimeout(resolve, 200));
    const edges = ScrollHints.bands.filter((band) => band.pane === left).map((band) => band.edge);
    const can = left.scrollHeight > left.clientHeight + 1;
    return {
      missing: missing.map((node) => node.id || node.className).join(','),
      bars,
      edges: edges.join(),
      can,
    };
  });
  await page.evaluate((view) => UI.setView(view), viewBefore);
  await showAll();
  check(
    viewKeys.join() === 'sources,cameras,sequencer,render,scenes,library' &&
      space.playing &&
      space.pressed === 0 &&
      browserButtons.includes('+ New folder') &&
      browserButtons.includes('+ New sub folder') &&
      !browserButtons.includes('Delete') &&
      !hints.missing &&
      hints.bars === 'none' &&
      (hints.can ? hints.edges === 'bottom' : hints.edges === ''),
    `keys 1–6 switch views, Space plays (not the focused button), folder buttons, noise bands instead of scroll bars (${viewKeys.join()} ${JSON.stringify(space)} ${browserButtons} ${JSON.stringify(hints)})`
  );
  // test cards: a countdown leader made in the app joins the library's Generated folder as a 4 s clip
  const card = await page.evaluate(async () => {
    const id = await Generator.add({ kind: 'countdown', seconds: 4 });
    for (let i = 0; i < 100 && !(Media.clip(id) && Media.clip(id).duration); i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    const clip = Media.clip(id);
    const kept = (await GeneratedStore.all()).map((record) => record.key);
    Library.remove([id]);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const left = (await GeneratedStore.all()).length;
    return { id, duration: clip && clip.duration, size: clip && `${clip.width}x${clip.height}`, kept, left };
  });
  check(
    card.id === 'Generated/countdown-4s-001.mp4' &&
      Math.abs(card.duration - 4) < 0.1 &&
      card.size === '1280x720' &&
      card.kept.includes(card.id) &&
      card.left === 0,
    `a test card is made into the Generated folder, kept, and forgotten when removed (${card.id} ${card.duration} ${card.size})`
  );

  // Google Drive: a shared folder (the API answered here by stand-ins) downloads into the library by its name
  const driveClip = fs.readFileSync(path.join(clips, 'Set A', 'clip1.mp4'));
  const cors = { 'access-control-allow-origin': '*' };
  const driveCalls = [];
  await page.route('https://www.googleapis.com/drive/v3/**', (route) => {
    const url = new URL(route.request().url());
    driveCalls.push(url.pathname + (url.searchParams.get('alt') || ''));
    const json = (body) =>
      route.fulfill({
        status: 200,
        headers: cors,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    if (url.searchParams.get('key') !== 'TESTKEY')
      return route.fulfill({ status: 400, headers: cors, body: '{"error":{"message":"API key not valid"}}' });
    if (url.pathname.endsWith('/files/FOLDER1234567'))
      return json({ id: 'FOLDER1234567', name: 'Shoot', mimeType: 'application/vnd.google-apps.folder' });
    if (url.searchParams.get('alt') === 'media')
      return route.fulfill({ status: 200, headers: cors, contentType: 'video/mp4', body: driveClip });
    const q = url.searchParams.get('q');
    if (q.includes('FOLDER1234567'))
      return json({
        files: [
          {
            id: 'FILE_A',
            name: 'a.mp4',
            mimeType: 'video/mp4',
            size: String(driveClip.length),
            modifiedTime: '2026-01-01T00:00:00Z',
          },
          { id: 'SUB1', name: 'More', mimeType: 'application/vnd.google-apps.folder' },
          { id: 'DOC', name: 'notes.txt', mimeType: 'text/plain', size: '5' },
        ],
      });
    if (q.includes('SUB1'))
      return json({
        files: [{ id: 'FILE_B', name: 'b.mp4', mimeType: 'video/mp4', size: String(driveClip.length) }],
      });
    return json({ files: [] });
  });
  const drive = await page.evaluate(async () => {
    // (a refused key is read from Google's answer; not fetched here, as a failed request logs a page error)
    const refused = await Drive.problem(
      new Response('{"error":{"message":"API key not valid. Please pass a valid API key."}}', { status: 400 })
    );
    Drive.setKey('TESTKEY');
    const added = await Drive.addFolder('https://drive.google.com/drive/folders/FOLDER1234567?usp=sharing');
    const ids = ['Shoot/a.mp4', 'Shoot/More/b.mp4'];
    for (let i = 0; i < 100 && !ids.every((id) => Media.clip(id) && Media.clip(id).duration); i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    const result = {
      refused,
      added,
      durations: ids.map((id) => Media.clip(id) && Media.clip(id).duration),
      linked: Drive.load().folders,
      bins: Project.data.bins.map((bin) => `${bin.name}<${(Media.bin(bin.parent) || {}).name || ''}`).join(),
      plays: Media.playlistFor({ kind: 'folder', id: 'Shoot' }).length,
    };
    Project.data.bins = [];
    Project.changed('bins');
    Library.removeFolder('Shoot');
    Library.removeFolder('Shoot/More');
    Drive.forget('FOLDER1234567');
    Drive.setKey('');
    return result;
  });
  await page.unroute('https://www.googleapis.com/drive/v3/**');
  check(
    drive.refused === 'that API key is not valid' &&
      drive.added.count === 2 &&
      drive.durations.every((d) => d > 1) &&
      drive.linked.length === 1 &&
      drive.linked[0].name === 'Shoot' &&
      drive.bins === 'Shoot<,More<Shoot' &&
      drive.plays === 2 &&
      driveCalls.filter((call) => call.endsWith('media')).length === 2,
    `a Drive folder link loads its videos, subfolders too, with the key, into your own folders (${JSON.stringify(drive.added)}, ${drive.refused}, ${drive.bins}, ${drive.plays})`
  );

  // a clip added again (or given a new proxy) lets go of the old file's blob URL: the preview closes any deck
  // still reading it at once, rather than leave a <video> fetching from a URL about to be revoked, then reopens
  const reopened = await page.evaluate(async () => {
    const id = 'Set A/clip3.mp4';
    const cell = Project.data.cells[0];
    const before = cell.source;
    cell.source = { kind: 'clip', id };
    Project.changed('cells');
    const frames = async (test) => {
      for (let i = 0; i < 100 && !test(); i++) await new Promise((resolve) => setTimeout(resolve, 50));
      return test();
    };
    const decks = () => Preview.players[0].decks.filter((deck) => deck.fileId === id);
    const opened = await frames(() => decks().some((deck) => deck.kind === 'gpu' && deck.clip));
    const old = decks().find((deck) => deck.clip).clip;
    Library.add([{ file: old.file, path: id }]);
    const dropped = !Preview.players[0].decks.some((deck) => deck.released && deck.released());
    await frames(() => Media.clip(id).status === 'ready');
    const again = await frames(() => decks().some((deck) => deck.clip === Media.clip(id)));
    cell.source = before;
    Project.changed('cells');
    return { opened, released: !!old.released, dropped, again };
  });
  check(
    reopened.opened && reopened.released && reopened.dropped && reopened.again,
    `a clip added again: the preview drops the old file at once and opens the new one (${JSON.stringify(reopened)})`
  );

  // folders in folders: a folder plays its own clips, then its sub folders' (depth first); an added folder becomes
  // your own folders nested the same way, which play their insides too; adding it again fills the same ones
  const nested = path.join(out, 'Nested');
  fs.rmSync(nested, { recursive: true, force: true });
  for (const [from, to] of [
    ['clip1', 'top.mp4'],
    ['clip2', 'a/x.mp4'],
    ['clip3', 'b/c/y.mp4'],
    ['clip4', 'b/c/z.mp4'],
  ]) {
    fs.mkdirSync(path.dirname(path.join(nested, to)), { recursive: true });
    fs.copyFileSync(path.join(clips, 'Set A', `${from}.mp4`), path.join(nested, to));
  }
  const folderInput = page.locator('#library-actions input[webkitdirectory]');
  await folderInput.setInputFiles(nested);
  await page.waitForFunction(() => Library.counts().waiting === 0, null, { timeout: 30000 });
  const tree = await page.evaluate(() => {
    const short = (id) => id.replace('Nested/', '');
    const folder = (id) => Media.playlistFor({ kind: 'folder', id }).map((clip) => short(clip.id));
    const top = Project.data.bins.find((bin) => bin.path === 'Nested');
    const list = UI.binList().map(([bin, depth]) => `${depth}${bin.name}`);
    const bin = Media.playlistFor({ kind: 'bin', id: top.id }).map((clip) => short(clip.id));
    // a cell on the top folder plays clips from every level over one cycle
    const cell = Project.data.cells[0];
    const before = { source: cell.source, order: cell.order };
    cell.source = { kind: 'folder', id: 'Nested' };
    cell.order = 'sequential'; // (no Project.changed: the preview would open these clips, removed below)
    const seen = new Set();
    for (let t = 0; t < Schedule.cycleLength(cell); t += 0.5)
      for (const layer of Schedule.at(cell, t).layers) seen.add(short(layer.clip.id));
    Object.assign(cell, before);
    // renamed, coloured, then added again: the same folders, filled, with the user's name kept
    top.name = 'Shoot';
    top.colour = Object.keys(BIN_COLOURS)[1];
    Project.changed('bins');
    return {
      folders: [...Media.folders.keys()]
        .filter((id) => id.startsWith('Nested'))
        .sort()
        .join(),
      own: Media.folder('Nested').clipIds.map(short).join(),
      top: folder('Nested').join(),
      b: folder('Nested/b').join(),
      bin: bin.join(),
      list: list.join(),
      seen: [...seen].sort().join(),
      perCell: (() => {
        const saved = JSON.stringify(Project.data.cells);
        const changed = Project.changed;
        Project.changed = () => {}; // as above
        Fill.folderPerCell('sequential');
        Project.changed = changed;
        const ids = Project.data.cells
          .map((c) => (c.source.kind === 'bin' ? Media.bin(c.source.id).path : c.source.id))
          .filter((id) => id.startsWith('Nested'));
        Project.data.cells = JSON.parse(saved);
        return [...new Set(ids)].sort().join();
      })(),
      option: UI.folderOption(Media.folder('Nested/b')).textContent,
      // the side panel's list shows it once, as your folder, opening to its files and the folders inside it
      listed: (() => {
        UI.openFolders.add(`bin:${top.id}`);
        UI.refreshLibrary();
        const rows = [...document.querySelectorAll('#library-list > *')];
        const names = rows.map((row) => (row.querySelector('.name') || row).textContent);
        UI.openFolders.delete(`bin:${top.id}`);
        UI.refreshLibrary();
        // (the folder from disk it was made from isn't listed again under the app's)
        return (
          names.slice(0, names.indexOf('b') + 1).join(',') + (names.includes('Nested') ? ',Nested again' : '')
        );
      })(),
    };
  });
  check(
    tree.folders === 'Nested,Nested/a,Nested/b,Nested/b/c' &&
      tree.own === 'top.mp4' &&
      tree.top === 'top.mp4,a/x.mp4,b/c/y.mp4,b/c/z.mp4' &&
      tree.b === 'b/c/y.mp4,b/c/z.mp4' &&
      tree.option === 'Nested/b (2)' &&
      tree.perCell === 'Nested,Nested/a,Nested/b/c' &&
      tree.seen === tree.top.split(',').sort().join(),
    `a folder plays its sub folders' clips too, depth first (${tree.top}; ${tree.folders}; ${tree.seen}; per cell ${tree.perCell})`
  );
  check(
    tree.list === '0Nested,1a,1b,2c' && tree.bin === tree.top && tree.listed === 'Shoot,top.mp4,a,b',
    `an added folder becomes your own folders, nested as on disk, playing their insides, listed once (${tree.list}: ${tree.bin}; ${tree.listed})`
  );
  // Fill offers your own folders: one made in the Library that holds only folders fills the grid with their clips
  const fillBins = await page.evaluate(() => {
    const before = JSON.stringify([Project.data.cells, Project.data.bins, Chrome.state.fill]);
    const changed = Project.changed;
    Project.data.bins.push({ id: 'made-top', name: 'Clips', colour: 'none', parent: '', clipIds: [] });
    Project.data.bins.push({ id: 'made-none', name: 'Empty', colour: 'none', parent: '', clipIds: [] });
    Project.data.bins.find((bin) => bin.path === 'Nested').parent = 'made-top';
    Project.changed('bins'); // the picker follows by itself
    const select = $('#fill-folder');
    const options = [...select.options].map((o) => `${o.textContent}${o.disabled ? ' off' : ''}`);
    Project.changed = () => {}; // (as above: the preview would open these clips, removed below)
    const pick = (each) => {
      Chrome.state.fill.each = each;
      select.value = 'bin:made-top';
      select.onchange();
      return [...new Set(Project.data.cells.map((c) => `${c.source.kind}:${c.source.id}`))].sort().join();
    };
    const whole = pick('folder');
    const plays = Media.playlistFor(Project.data.cells[0].source).length;
    const dealt = pick('clip');
    const clipsListed = $('#fill-clip').options.length - 1;
    Project.changed = changed;
    const [cells, bins, fill] = JSON.parse(before);
    Project.data.cells = cells;
    Project.data.bins = bins;
    Object.assign(Chrome.state.fill, { folder: '', clip: '' }, fill);
    Chrome.save();
    Project.changed('bins');
    return { options, whole, plays, dealt, clipsListed };
  });
  check(
    fillBins.options.includes('▦ Clips (4)') &&
      fillBins.options.includes('\u00a0\u00a0▦ Shoot (4)') &&
      fillBins.options.includes('▦ Empty (empty) off') &&
      !fillBins.options.some((label) => label.startsWith('Nested')) &&
      fillBins.whole === 'bin:made-top' &&
      fillBins.plays === 4 &&
      fillBins.dealt === ['a/x', 'b/c/y', 'b/c/z', 'top'].map((name) => `clip:Nested/${name}.mp4`).join() &&
      fillBins.clipsListed === 4,
    `Fill takes your own folders, a folder of folders too (${JSON.stringify(fillBins)})`
  );
  fs.copyFileSync(path.join(clips, 'Set A', 'clip5.mp4'), path.join(nested, 'a', 'w.mp4'));
  await folderInput.setInputFiles(nested);
  await page.waitForFunction(() => Library.counts().waiting === 0, null, { timeout: 30000 });
  const again = await page.evaluate(async () => {
    const bins = Project.data.bins.filter((bin) => bin.path.startsWith('Nested'));
    const top = bins.find((bin) => bin.path === 'Nested');
    const a = bins.find((bin) => bin.path === 'Nested/a');
    // reconnecting a remembered folder (no asFolders) makes no folders of its own
    const count = Project.data.bins.length;
    Library.add([{ file: Media.clip('Nested/top.mp4').file, path: 'Elsewhere/top.mp4' }]);
    const reconnected = Project.data.bins.length === count;
    // taking the top folder out of the library takes its sub folders too; your folders keep their files' names
    const used = Project.data.cells[1];
    const before = used.source;
    used.source = { kind: 'folder', id: 'Nested/a' }; // (no Project.changed, as above)
    const ask = window.confirm;
    let asked = '';
    window.confirm = (text) => ((asked = text), true);
    UI.removeLibraryFolder(Media.folder('Nested'));
    window.confirm = ask;
    used.source = before;
    Library.removeFolder('Elsewhere');
    const result = {
      count: bins.length,
      name: top.name,
      colour: top.colour !== 'none',
      a: a.clipIds.map((id) => id.split('/').pop()).join(),
      reconnected,
      asked: /4 clips|5 clips/.test(asked) && /1 cell/.test(asked),
      left: [...Media.folders.keys()].filter((id) => /^(Nested|Elsewhere)/.test(id)).join(),
      kept: Media.binClipIds(top.id).length,
    };
    Project.data.bins = [];
    Project.changed('bins');
    return result;
  });
  check(
    again.count === 4 &&
      again.name === 'Shoot' &&
      again.colour &&
      again.a === 'x.mp4,w.mp4' &&
      again.reconnected,
    `adding a folder again fills the same folders (name and colour kept), a reconnect makes none (${JSON.stringify(again)})`
  );
  check(
    again.asked && again.left === '' && again.kept === 5,
    `removing a folder from the library takes its sub folders too; your folders keep the names (${JSON.stringify(again)})`
  );

  // the loop finder: in a noisy clip that repeats every 180 frames, the best loops are 180 frames (or a multiple)
  // long; a loop sets the clip's in/out points, and is written as a file of exactly its frames into Loops
  await page.locator('#library-actions input[webkitdirectory]').setInputFiles(path.dirname(makeLoopClip()));
  await page.waitForFunction(
    () => Media.clip('Loop/noisy.mp4') && Media.clip('Loop/noisy.mp4').status === 'ready'
  );
  await page.evaluate(() => {
    UI.setView('library');
    UI.inspectClip('Loop/noisy.mp4');
    LoopFinder.settings.minLength = 1;
    LoopFinder.settings.maxLength = 0;
    LoopFinder.settings.blend = 'crossfade';
    LoopFinder.settings.blendFrames = 8;
  });
  await page.click('#clip-inspector button:has-text("Find loops")');
  await page.waitForFunction(() => LoopFinder.analysis && UI.loopPick, null, { timeout: 60000 });
  const finder = await page.evaluate(async () => {
    const analysis = LoopFinder.analysis;
    const top = analysis.candidates.slice(0, 5);
    const worst = analysis.candidates[analysis.candidates.length - 1];
    const pick = top[0];
    UI.useLoopMarks();
    const clip = Media.clip('Loop/noisy.mp4');
    const trimmed = Media.trimmed(clip);
    const file = await LoopFinder.render(clip, pick);
    const id = LoopFinder.addToLibrary(file);
    for (let i = 0; i < 100 && !(Media.clip(id) && Media.clip(id).duration); i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    const made = Media.clip(id);
    const kept = (await GeneratedStore.all()).some((record) => record.key === id);
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    Library.remove([id]);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const forgotten = !(await GeneratedStore.all()).some((record) => record.key === id);
    delete Project.data.clipMarks['Loop/noisy.mp4'];
    Project.changed('marks');
    UI.closeLoopEditor();
    return {
      count: analysis.count,
      lengths: top.map((c) => c.frames),
      scores: top.map((c) => Math.round(c.score * 100)),
      worst: Math.round(worst.score * 100),
      pick: [pick.a, pick.b],
      blend: LoopFinder.blendFor(analysis, pick),
      trimmed: Math.round(trimmed.duration * 1000) / 1000,
      made: made && made.folderId,
      kept,
      forgotten,
      base64: btoa(binary),
    };
  });
  const finderFile = path.join(out, 'loop-finder.mp4');
  fs.writeFileSync(finderFile, Buffer.from(finder.base64, 'base64'));
  const finderFrames = execFileSync('ffprobe', [
    '-v',
    'error',
    '-count_frames',
    '-show_entries',
    'stream=nb_read_frames',
    '-of',
    'csv=p=0',
    finderFile,
  ])
    .toString()
    .trim();
  check(
    finder.count === 300 &&
      finder.lengths.every((length) => length % 180 === 0) &&
      finder.scores.every((score) => score >= 95) &&
      finder.worst < 90,
    `the loop finder finds the 180-frame loops in noisy video (${finder.lengths} at ${finder.scores}%, the last listed ${finder.worst}%)`
  );
  check(
    finder.trimmed === 6 && finderFrames === String(finder.lengths[0]) && finder.blend.frames === 8,
    `a loop sets the in/out points (${finder.trimmed} s) and is written as a ${finderFrames}-frame file, blended over ${finder.blend.frames} frames`
  );
  check(
    finder.made === 'Loops' && finder.kept && finder.forgotten,
    'a loop file joins the Loops folder, is kept in the browser, and is forgotten when removed'
  );
  // drift: in a panning clip the loops line up only with the crop moving across the loop
  await page.locator('#library-actions input[webkitdirectory]').setInputFiles(path.dirname(makeDriftClip()));
  await page.waitForFunction(
    () => Media.clip('Drift/panning.mp4') && Media.clip('Drift/panning.mp4').status === 'ready'
  );
  const drift = await page.evaluate(async () => {
    Object.assign(LoopFinder.settings, { minLength: 1, maxLength: 0, drift: 0.05, blendFrames: 0 });
    const clip = Media.clip('Drift/panning.mp4');
    const analysis = await LoopFinder.analyse(clip);
    const top = analysis.candidates[0];
    const plain = analysis.candidates.find((c) => !c.drift);
    const file = await LoopFinder.render(clip, top);
    LoopFinder.analysis = null;
    return {
      frames: top.frames,
      score: Math.round(top.score * 100),
      plain: Math.round(plain.score * 100),
      dx: top.drift && Math.round(top.drift.dx * 320),
      dy: top.drift && Math.round(top.drift.dy * 180),
      name: file.name,
    };
  });
  check(
    drift.frames % 60 === 0 &&
      drift.score >= 95 &&
      drift.plain <= drift.score - 5 &&
      Math.abs(drift.dx + 4) <= 1 &&
      Math.abs(drift.dy + 2) <= 1 &&
      /-drift\.mp4$/.test(drift.name),
    `drift lines up a panning loop (${drift.frames} frames at ${drift.score}%, plain ${drift.plain}%, crop moves ${drift.dx}, ${drift.dy} px)`
  );
  await page.evaluate(() => (LoopFinder.settings.drift = 0));

  // a long recording: the quick pass over its keyframes, then frame by frame around the best spots
  await page
    .locator('#library-actions input[webkitdirectory]')
    .setInputFiles(path.dirname(makeLongLoopClip()));
  await page.waitForFunction(
    () => Media.clip('LongLoop/recording.mp4') && Media.clip('LongLoop/recording.mp4').status === 'ready'
  );
  const longFinder = await page.evaluate(async () => {
    Object.assign(LoopFinder.settings, { minLength: 2, maxLength: 60, sample: 0, blendFrames: -1 });
    const clip = Media.clip('LongLoop/recording.mp4');
    const started = performance.now();
    const analysis = await LoopFinder.analyse(clip);
    const seconds = (performance.now() - started) / 1000;
    const top = analysis.candidates[0];
    const file = await LoopFinder.render(clip, top);
    const probe = await new Promise((resolve) => {
      const video = document.createElement('video');
      video.onloadedmetadata = () => resolve(video.duration);
      video.src = URL.createObjectURL(file);
    });
    return {
      mode: analysis.mode,
      how: analysis.scan.how,
      samples: analysis.scan.n,
      a: top.a,
      b: top.b,
      score: Math.round(top.score * 100),
      seconds: Math.round(seconds * 10) / 10,
      duration: Math.round(probe * 100) / 100,
      list: analysis.candidates.length,
    };
  });
  check(
    longFinder.mode === 'long' &&
      longFinder.how === 'keyframes' &&
      Math.abs(longFinder.b - longFinder.a - 613) <= 1 &&
      longFinder.a >= 1800 &&
      longFinder.a < 1980 &&
      longFinder.score >= 95,
    `a long recording is scanned in two passes and its seamless loop found (${longFinder.samples} keyframes, ` +
      `frames ${longFinder.a} → ${longFinder.b} at ${longFinder.score}%, ${longFinder.seconds} s)`
  );
  check(
    Math.abs(longFinder.duration - (longFinder.b - longFinder.a) / 30) < 0.05,
    `its loop is written at the right length (${longFinder.duration} s)`
  );
  await page.evaluate(() => (LoopFinder.analysis = null));
  await showAll();

  // quality of life: in/out points, favourites, undo/redo, thumbnails, cell adjustments, image pan & zoom
  await page.click('#library-list .folder:has-text("Set A")');
  await page.waitForFunction(() => [...Media.clips.values()].filter((clip) => clip.thumb).length >= 9, null, {
    timeout: 30000,
  });
  check(true, 'clips in an open folder get thumbnails');
  await page.click('#library-list .clip >> nth=0');
  await page.locator('#clip-inspector input[type=number] >> nth=0').fill('1');
  await page.locator('#clip-inspector input[type=number] >> nth=0').dispatchEvent('change');
  await page.locator('#clip-inspector input[type=number] >> nth=1').fill('1.5');
  await page.locator('#clip-inspector input[type=number] >> nth=1').dispatchEvent('change');
  await page.click('#library-list .clip >> nth=2 >> button.star');
  await page.click('#library-list .clip >> nth=4 >> button.star');
  const qolCheck = await page.evaluate(() => {
    const p = Project.data;
    const cell = Object.assign({}, p.cells[0], { offset: 0, swaps: 'off' });
    const times = [0, 0.25, 0.6].map((t) => Schedule.at(cell, t, p).layers[0].time.toFixed(2)).join(' ');
    const favourites = Media.playlistFor({ kind: 'favourites', id: '★' })
      .map((clip) => clip.name)
      .join(',');
    Object.assign(p.cells[1], { brightness: 1.2, contrast: 0.9, saturation: 0, hue: 30 });
    const filter = Effects.cssFilter(p.cells[1], p);
    Object.assign(p.cells[1], { brightness: 1, contrast: 1, saturation: 1, hue: 0 });
    // an image cell that fills the cell and drifts
    const image = { kind: 'image', id: 'Logos/acme.png' };
    const imageCell = Object.assign(newCell(), { source: image, imageFit: 'cover', imageMotion: 1, seed: 5 });
    const canvas = new OffscreenCanvas(320, 180);
    const ctx = canvas.getContext('2d');
    const rect = { x: 0, y: 0, w: 320, h: 180 };
    const shot = (time) => {
      Logos.drawCell(ctx, rect, imageCell, 0, p, time);
      const data = ctx.getImageData(0, 0, 320, 180).data;
      let hash = 0;
      for (let i = 0; i < data.length; i += 61) hash = (Math.imul(hash, 31) + data[i]) | 0;
      return hash;
    };
    const moves = shot(0) !== shot(1.5) && shot(1.5) === shot(1.5);
    return { times, favourites, filter, moves };
  });
  check(
    qolCheck.times === '1.00 1.25 1.10',
    `a clip plays and loops between its in and out points (${qolCheck.times})`
  );
  check(
    qolCheck.favourites === 'clip3.mp4,clip5.mp4',
    `starred clips make the Favourites source (${qolCheck.favourites})`
  );
  check(
    qolCheck.filter === 'brightness(1.2) contrast(0.9) saturate(0) hue-rotate(30deg)',
    `cell adjustments become the cell's filter (${qolCheck.filter})`
  );
  check(qolCheck.moves, 'an image cell pans and zooms, the same at the same time');
  const undoCheck = await page.evaluate(() => {
    const before = Project.data.cols;
    UI.setGrid(2, 2);
    const after = Project.data.cols;
    Project.undo();
    const undone = Project.data.cols;
    Project.redo();
    const redone = Project.data.cols;
    Project.undo();
    return `${before} ${after} ${undone} ${redone}`;
  });
  check(undoCheck === '3 2 3 2', `undo and redo step through edits (${undoCheck})`);
  probe = await render(1, 'marks.mp4');
  check(probe === '1920,1080,30', `render with in/out points is 1920×1080, 30 frames (${probe})`);
  await page.evaluate(() => {
    Project.data.clipMarks = {};
    Project.changed('marks');
  });

  // proxies: paired by name, played by the preview, used by the render in single cells, and a clip Chrome can't
  // decode plays from its proxy
  await page.locator('#library-actions input[webkitdirectory]').setInputFiles(path.join(clips, 'Proxied'));
  await page.waitForFunction(() => Library.counts().waiting === 0);
  const proxyCheck = await page.evaluate(() => {
    const a = Media.clip('Proxied/a.mp4');
    const b = Media.clip('Proxied/b.mov');
    const p = Project.data;
    const modes = ['cells', 'all', 'never'].map((mode) => {
      p.proxies.render = mode;
      return [Media.forRender(a, false, p), Media.forRender(a, true, p)]
        .map((f) => (f.isProxy ? 'p' : 'o'))
        .join('');
    });
    p.proxies.render = 'cells';
    p.cells[0].source = { kind: 'clip', id: b.id };
    Project.changed();
    return {
      folders: Media.folderList()
        .filter((folder) => folder.id.startsWith('Proxied'))
        .map((folder) => folder.id),
      a: `${a.status} ${Media.forPreview(a).isProxy ? 'proxy' : 'original'}`,
      b: `${b.status}${b.proxyOnly ? ' proxyOnly' : ''}`,
      modes: modes.join(' '),
      proxies: Library.counts().proxies,
    };
  });
  check(
    proxyCheck.folders.join() === 'Proxied' && proxyCheck.proxies === 2,
    `proxies pair with their clips and stay out of the library (${proxyCheck.folders} · ${proxyCheck.proxies} proxies)`
  );
  check(
    proxyCheck.a === 'ready proxy' && proxyCheck.b === 'ready proxyOnly',
    `the preview plays proxies, and a ProRes clip plays from its proxy (${proxyCheck.a} / ${proxyCheck.b})`
  );
  check(proxyCheck.modes === 'po pp oo', `render picks proxies by setting: cell/span (${proxyCheck.modes})`);
  probe = await render(1, 'proxies.mp4');
  check(probe === '1920,1080,30', `render with a proxy-only clip is 1920×1080, 30 frames (${probe})`);

  // a clip Chrome can't decode is marked with its codec by name
  await page
    .locator('#library-actions input[type=file]:not([webkitdirectory])')
    .setInputFiles(path.join(clips, 'Unplayable', 'prores.mov'));
  await page.waitForFunction(() => Library.counts().waiting === 0);
  const unplayable = await page.evaluate(() => {
    const clip = Media.clip('prores.mov') || [...Media.clips.values()].find((c) => c.name === 'prores.mov');
    return clip ? `${clip.status}: ${clip.problem}` : 'missing';
  });
  check(
    /^unsupported: .*ProRes 422 HQ/.test(unplayable),
    `a ProRes clip is marked with its codec (${unplayable})`
  );

  // PNG frames + ffmpeg scripts. Writing to a folder needs a secure origin, so this page gets the app from a
  // made-up https address answered from disk, and the folder picker hands over the browser's private storage.
  const pngPage = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  pngPage.on('pageerror', (error) => errors.push(error.message));
  await pngPage.addInitScript(() => {
    localStorage.clear();
    localStorage.setItem('videoarray.preview', JSON.stringify({ quality: 'high', version: 3 })); // (Auto would change the canvas's size on a slow computer)
    window.showDirectoryPicker = async () => navigator.storage.getDirectory();
  });
  const types = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
  await pngPage.route('https://videoarray.test/**', (route) => {
    const file = path.join(root, new URL(route.request().url()).pathname);
    route.fulfill({ body: fs.readFileSync(file), contentType: types[file.split('.').pop()] || 'text/plain' });
  });
  await pngPage.goto('https://videoarray.test/index.html#continue');
  // proxies made in the app are tested on their own page (below); here the full-size clips play
  await pngPage.evaluate(() => {
    Project.data.proxies.make = false;
    Project.changed('proxies');
  });
  await pngPage.locator('#library-actions input[webkitdirectory]').setInputFiles(path.join(clips, 'Set A'));
  await pngPage.waitForFunction(() => Library.counts().ready === 9);
  await fillOnePerCell(pngPage);
  await pngPage
    .locator('#input-pop input[type=file]')
    .setInputFiles(path.join(clips, 'Audio', 'clicks120.wav'));
  await pngPage.waitForFunction(() => Sound.buffer);
  await showAll(pngPage);
  await pngPage.selectOption('#export select >> nth=1', 'png');
  await pngPage.locator('#export input[type=number]').first().fill('1');
  await pngPage.locator('#export input[type=number]').first().dispatchEvent('change');
  await pngPage.click('text=Render PNG frames…');
  await pngPage.waitForFunction(
    () => !Exporter.running && /Rendered|Failed/.test(document.body.textContent),
    null,
    {
      timeout: 300000,
    }
  );
  console.log('     ' + (await pngPage.locator('#export-message').textContent()).slice(0, 120) + '…');
  const pngFiles = await pngPage.evaluate(async () => {
    const out = {};
    for await (const [, folder] of (await navigator.storage.getDirectory()).entries()) {
      if (folder.kind !== 'directory') continue;
      for await (const [name, handle] of folder.entries()) {
        const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
        let text = '';
        for (let i = 0; i < bytes.length; i += 0x8000)
          text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        out[name] = btoa(text);
      }
    }
    return out;
  });
  const frameFiles = Object.keys(pngFiles).filter((name) => name.endsWith('.png'));
  check(frameFiles.length === 30, `PNG render wrote 30 frames (${frameFiles.length})`);
  check('convert.bat' in pngFiles && 'convert.sh' in pngFiles, 'PNG render wrote convert.bat and convert.sh');
  check(
    'audio.wav' in pngFiles && /-i audio\.wav/.test(Buffer.from(pngFiles['convert.sh'], 'base64').toString()),
    'PNG render wrote audio.wav and the scripts use it'
  );
  const pngDir = path.join(out, 'png', 'frames');
  fs.rmSync(path.join(out, 'png'), { recursive: true, force: true });
  fs.mkdirSync(pngDir, { recursive: true });
  for (const [name, data] of Object.entries(pngFiles))
    fs.writeFileSync(path.join(pngDir, name), Buffer.from(data, 'base64'));
  execFileSync('sh', ['convert.sh'], { cwd: pngDir, stdio: 'ignore' });
  const converted = fs.readdirSync(path.join(out, 'png')).find((name) => name.endsWith('.mov'));
  probe = converted
    ? execFileSync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_name,profile,nb_frames',
        '-select_streams',
        'v',
        '-of',
        'csv=p=0',
        path.join(out, 'png', converted),
      ])
        .toString()
        .trim()
    : 'no file';
  check(probe === 'prores,HQ,30', `convert.sh makes a 30-frame ProRes 422 HQ file (${probe})`);

  // the ffmpeg helper (the Python one; the PowerShell one speaks the same protocol): render the same second
  // straight to FFV1 and check every frame is identical to the PNG frames above
  const helperOut = path.join(out, 'helper');
  fs.rmSync(helperOut, { recursive: true, force: true });
  const helper = spawn('python3', [path.join(root, 'tools', 'ffmpeg-helper.py'), '--out', helperOut], {
    stdio: 'ignore',
  });
  try {
    const helperPage = await browser.newPage({ viewport: { width: 1500, height: 900 } });
    helperPage.on('pageerror', (error) => errors.push(error.message));
    await helperPage.addInitScript(keepHigh);
    await helperPage.goto('file://' + path.join(root, 'index.html') + '#continue');
    await showAll(helperPage);
    // proxies made in the app are tested on their own page (below); here the full-size clips play
    await helperPage.evaluate(() => {
      Project.data.proxies.make = false;
      Project.changed('proxies');
    });
    await helperPage
      .locator('#library-actions input[webkitdirectory]')
      .setInputFiles(path.join(clips, 'Set A'));
    await helperPage.waitForFunction(() => Library.counts().ready === 9);
    await fillOnePerCell(helperPage);
    await helperPage
      .locator('#input-pop input[type=file]')
      .setInputFiles(path.join(clips, 'Audio', 'clicks120.wav'));
    await helperPage.waitForFunction(() => Sound.buffer);
    await showAll(helperPage);
    await helperPage.selectOption('#export select >> nth=1', 'ffmpeg');
    await helperPage.waitForFunction(() => FfmpegHelper.status && FfmpegHelper.status.ffmpeg, null, {
      timeout: 15000,
    });
    await helperPage.locator('#export select:visible').nth(2).selectOption('ffv1');
    await helperPage.locator('#export input[type=number]').first().fill('1');
    await helperPage.locator('#export input[type=number]').first().dispatchEvent('change');
    await helperPage.click('text=Render with ffmpeg');
    await helperPage.waitForFunction(
      () => !Exporter.running && /Rendered|Failed/.test(document.body.textContent),
      null,
      {
        timeout: 300000,
      }
    );
    console.log('     ' + (await helperPage.locator('#export-message').textContent()));
    const md5s = (args) =>
      execFileSync('ffmpeg', ['-loglevel', 'error', ...args, '-f', 'framemd5', '-pix_fmt', 'rgb24', '-'])
        .toString()
        .split('\n')
        .filter((line) => line && !line.startsWith('#'))
        .map((line) => line.split(',').pop().trim());
    const made = fs.existsSync(helperOut)
      ? fs.readdirSync(helperOut).find((name) => name.endsWith('.mkv'))
      : null;
    const helperFrames = made ? md5s(['-i', path.join(helperOut, made), '-map', '0:v']) : [];
    const helperAudio = made
      ? execFileSync('ffprobe', [
          '-v',
          'error',
          '-select_streams',
          'a',
          '-show_entries',
          'stream=codec_name',
          '-of',
          'csv=p=0',
          path.join(helperOut, made),
        ])
          .toString()
          .trim()
      : '';
    check(
      helperAudio === 'flac',
      `ffmpeg helper puts the sound in the file as FLAC (${helperAudio || 'none'})`
    );
    const pngFrames = md5s(['-framerate', '30', '-i', path.join(pngDir, 'frame_%06d.png')]);
    check(
      helperFrames.length === 30 && helperFrames.join() === pngFrames.join(),
      `ffmpeg helper's FFV1 matches the PNG frames exactly (${helperFrames.length} frames)`
    );

    // proxies made in the app: Chrome makes them for clips it plays, the helper for one it can't (ProRes); they
    // are kept in the browser's storage, so adding the clips again after a reload finds them
    const proxyPage = await browser.newPage({ viewport: { width: 1500, height: 900 } });
    proxyPage.on('pageerror', (error) => errors.push(error.message));
    await proxyPage.addInitScript(keepHigh);
    await proxyPage.goto('file://' + path.join(root, 'index.html') + '#continue');
    await proxyPage.evaluate(() => UI.setGrid(3, 3)); // the tests count on a 3×3 grid (the app starts at 4×4)
    await showAll(proxyPage);
    const addProxyClips = async (withProres) => {
      await proxyPage
        .locator('#library-actions input[webkitdirectory]')
        .setInputFiles(path.join(clips, 'Set B'));
      if (withProres) {
        await proxyPage
          .locator('#library-actions input[type=file]:not([webkitdirectory])')
          .setInputFiles(path.join(clips, 'Unplayable', 'prores.mov'));
      }
    };
    const proxiesDone = (count) =>
      proxyPage.waitForFunction(
        (count) =>
          !ProxyMaker.queue.length &&
          !ProxyMaker.current &&
          !ProxyMaker.scanning &&
          [...Media.proxies.values()].filter((p) => p.status === 'ready').length === count,
        count,
        { timeout: 120000, polling: 250 }
      );
    const fold = await proxyPage.evaluate(() => $('#proxy-box').classList.contains('collapsed'));
    await addProxyClips(true);
    // while they're made: the progress box names the clip, with a bar for the whole run and Pause
    const making = await (
      await proxyPage.waitForFunction(
        () => {
          if (!ProxyMaker.current) return false;
          UI.refreshProxies();
          const box = $('#proxy-progress');
          return {
            shown: !box.hidden,
            head: box.querySelector('.proxy-head').textContent,
            name: box.querySelector('.marquee').textContent,
            clip: ProxyMaker.current.clip.name,
            bar: box.querySelector('.progress').textContent,
            pause: box.querySelector('button').textContent,
          };
        },
        null,
        { timeout: 60000, polling: 50 }
      )
    ).jsonValue();
    check(
      fold &&
        making.shown &&
        /^Proxies \d+ \/ \d+/.test(making.head) &&
        making.name === making.clip &&
        /^\[#*\.*\] \d+%$/.test(making.bar) &&
        making.pause === 'Pause',
      `while proxies are made a box shows the clip, a bar and Pause; the settings start folded ` +
        `(${making.head} · ${making.bar})`
    );
    await proxyPage.evaluate(() => {
      FfmpegHelper.check(); // as the panel's own check every few seconds would
      Project.data.cells[0].source = { kind: 'folder', id: 'Set B' };
      Project.changed();
      Clock.play();
    });
    await proxiesDone(4);
    await proxyPage.waitForTimeout(1500);
    const madeCheck = await proxyPage.evaluate(async () => {
      await ProxyMaker.measure();
      const clips = [...Media.clips.values()];
      const playing = Preview.players
        .flatMap((player) => player.layers)
        .map(({ deck }) => deck)
        .filter((deck) => deck.ready);
      Clock.pause();
      return {
        proxies: clips
          .map((c) => `${c.name}:${Media.proxyFor(c) ? Media.proxyFor(c).height : '-'}`)
          .join(' '),
        prores: clips
          .filter((c) => c.proxyOnly)
          .map((c) => c.name)
          .join(),
        stored: ProxyMaker.stored.count,
        made: ProxyMaker.made,
        preview: playing.map((deck) => `${deck.height}${deck.kind}`).join(),
        status: $('#proxy-box').textContent,
      };
    });
    check(
      madeCheck.proxies.split(' ').every((entry) => entry.endsWith(':240')) &&
        madeCheck.prores === 'prores.mov',
      `the app makes 240p proxies, and the helper one for a ProRes clip (${madeCheck.proxies})`
    );
    const doneBox = await proxyPage.evaluate(() => {
      UI.refreshProxies();
      return $('#proxy-progress').hidden ? 'hidden' : $('#proxy-progress').textContent;
    });
    check(
      /Proxies done/.test(doneBox) && /\d+ prox(y|ies) made in/.test(doneBox),
      `when they're all made the box says so (${doneBox})`
    );
    check(
      madeCheck.stored === 4 && madeCheck.made === 4 && /^(240cpu,?)+$/.test(madeCheck.preview),
      `proxies are kept, and the playing cell switched to its proxy (${madeCheck.stored} kept, preview ${madeCheck.preview})`
    );
    // Decode: Processor (the default) plays the 240p proxies from frames decoded here, each cell on its layer's
    // exact frame; Graphics card plays them in <video> elements instead
    const decoded = await proxyPage.evaluate(async () => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const bottoms = () => Preview.players.map((player) => player.layers[0]).filter(Boolean);
      for (const cell of Project.data.cells) cell.source = { kind: 'folder', id: 'Set B' };
      Project.changed();
      Clock.play();
      await wait(3000);
      const cells = bottoms();
      const onCpu = cells.filter(({ deck }) => deck.kind === 'cpu' && deck.ready);
      const late = onCpu
        .map(({ deck, layer }) => layer.time - (deck.frames[0].u - deck.lap * deck.span))
        .filter((behind) => behind < -0.002 || behind > 0.1).length;
      const result = {
        cells: cells.length,
        cpu: onCpu.length,
        late,
        note: $('#preview-settings .note').textContent,
      };
      Preview.setSetting('decode', 'gpu');
      await wait(2000);
      result.gpu = bottoms().filter(({ deck }) => deck.kind === 'gpu' && deck.ready).length;
      result.saved = JSON.parse(localStorage.getItem('videoarray.preview')).decode;
      Clock.pause();
      Preview.setSetting('decode', 'cpu');
      for (const cell of Project.data.cells.slice(1)) cell.source = null;
      Project.changed();
      return result;
    });
    check(
      decoded.cells === 9 && decoded.cpu === 9 && decoded.late === 0,
      `Decode: Processor shows each cell's own frame of its proxy (${decoded.note}; ${decoded.late} late)`
    );
    check(
      decoded.gpu === 9 && decoded.saved === 'gpu',
      `Decode: Graphics card moves the cells to <video> elements, and the choice is kept (${decoded.gpu} of 9)`
    );
    await proxyPage.evaluate(() => {
      Project.data.proxies.height = 360;
      Project.changed('proxies');
    });
    await proxyPage.waitForFunction(
      () =>
        !ProxyMaker.queue.length &&
        !ProxyMaker.current &&
        [...Media.clips.values()].every((c) => Media.proxyFor(c) && Media.proxyFor(c).height === 360),
      null,
      { timeout: 120000, polling: 250 }
    );
    const resized = await proxyPage.evaluate(async () =>
      (await ProxyStore.all()).map((r) => r.height).join()
    );
    check(resized === '360,360,360,360', `a new proxy size replaces the kept ones (${resized})`);
    await proxyPage.reload(); // (the test clears the saved project on every load: set the size again)
    await proxyPage.evaluate(() => {
      Project.data.proxies.height = 360;
      Project.changed('proxies');
    });
    await addProxyClips(false);
    await proxyPage.waitForFunction(() => Library.counts().waiting === 0 && Library.counts().ready === 3);
    await proxiesDone(3);
    const again = await proxyPage.evaluate(async () => {
      const found = [...Media.clips.values()].map((c) => (Media.proxyFor(c) || {}).height).join();
      const cleared = await ProxyMaker.clearUnused();
      return { found, made: ProxyMaker.made, cleared, left: ProxyMaker.stored.count };
    });
    check(
      again.found === '360,360,360' && again.made === 0 && again.cleared === 1 && again.left === 3,
      `after a reload the kept proxies are found, not made again; Clear unused forgets the rest (${JSON.stringify(again)})`
    );
    // Save to folders writes each kept proxy into "proxies" beside its clips; that folder brings them back
    const saved = await proxyPage.evaluate(async () => {
      // a folder on the user's disk, in memory: the parts of a FileSystemDirectoryHandle Save to folders uses
      const missing = () => new DOMException('not there', 'NotFoundError');
      const fakeFile = (name) => {
        const file = { kind: 'file', name, data: null };
        file.getFile = async () => file.data;
        file.createWritable = async () => {
          const parts = [];
          return {
            write: async (part) => parts.push(part),
            close: async () => (file.data = new File(parts, name)),
          };
        };
        return file;
      };
      const fakeDir = (name) => {
        const children = new Map();
        const make = (child, kind, create, build) => {
          if (!children.has(child)) {
            if (!create) throw missing();
            children.set(child, build(child));
          }
          const found = children.get(child);
          if (found.kind !== kind) throw missing();
          return found;
        };
        return {
          kind: 'directory',
          name,
          queryPermission: async () => 'granted',
          requestPermission: async () => 'granted',
          getDirectoryHandle: async (child, { create } = {}) => make(child, 'directory', create, fakeDir),
          getFileHandle: async (child, { create } = {}) => make(child, 'file', create, fakeFile),
          values: async function* () {
            yield* children.values();
          },
        };
      };
      const disk = fakeDir('');
      const asked = [];
      const pick = async (name) => {
        asked.push(name);
        return disk.getDirectoryHandle(name, { create: true }); // a top folder added without a handle
      };
      const first = await ProxyMaker.saveToFolders(pick);
      const second = await ProxyMaker.saveToFolders(pick);
      const folder = await disk.getDirectoryHandle('Set B');
      const files = [];
      for await (const handle of (await folder.getDirectoryHandle('proxies')).values())
        files.push([handle.name, (await handle.getFile()).size]);
      const sizes = [...Media.clips.values()]
        .map((clip) => Media.proxyFor(clip).file.size)
        .sort()
        .join();
      // the clips and their saved proxies read back as a folder (as adding it again does)
      Library.add(await Library.readHandle(folder));
      return {
        first,
        second,
        asked: asked.join(),
        files: files
          .map((f) => f[1])
          .sort()
          .join(),
        sizes,
      };
    });
    await proxyPage
      .waitForFunction(
        () => [...Media.clips.values()].every((c) => Media.proxyFor(c) && !Media.proxyFor(c).inApp),
        null,
        { timeout: 20000 }
      )
      .catch(() => {});
    const readBack = await proxyPage.evaluate(() =>
      [...Media.clips.values()].map((c) => (Media.proxyFor(c) || {}).inApp === undefined).join()
    );
    check(
      saved.first.saved === 3 &&
        saved.second.saved === 0 &&
        saved.second.kept === 3 &&
        saved.files === saved.sizes &&
        readBack === 'true,true,true',
      `Save to folders writes the proxies into a "proxies" folder beside their clips, and adding it finds them (${JSON.stringify(saved)}, ${readBack})`
    );
    // clips above 30 fps get proxies at half the rate; a 60 fps render reads the full-size clip instead
    await proxyPage
      .locator('#library-actions input[webkitdirectory]')
      .setInputFiles(path.join(clips, 'Fast'));
    await proxiesDone(5);
    const fast = await proxyPage.evaluate(async () => {
      const out = [];
      for (const clip of [...Media.clips.values()].filter((c) => c.folderId === 'Fast')) {
        const proxy = Media.proxyFor(clip);
        const input = new Mediabunny.Input({
          source: new Mediabunny.BlobSource(proxy.file),
          formats: Mediabunny.ALL_FORMATS,
        });
        const stats = await (await input.getPrimaryVideoTrack()).computePacketStats();
        input.dispose();
        Project.data.fps = 60;
        const render = Media.forRender(clip, false) === clip ? 'clip' : 'proxy';
        Project.data.fps = 30;
        out.push(`${clip.name}:${Math.round(clip.fps)}>${Math.round(stats.averagePacketRate)}:${render}`);
      }
      return out.sort().join(' ');
    });
    check(
      fast === 'fast50.mov:50>25:proxy fast60.mp4:60>30:clip',
      `proxies of fast clips are made at half the frame rate, and a 60 fps render reads the clip (${fast})`
    );
    await proxyPage.close();

    helper.kill();
    await helperPage.click('text=Check again');
    await helperPage.waitForFunction(() => !FfmpegHelper.status, null, { timeout: 10000 });
    check(
      /isn.t running/.test(await helperPage.textContent('.helper-status')),
      'the panel says when the helper is not running'
    );
  } finally {
    helper.kill();
  }

  // removing from the libraries: a clip nothing uses goes straight away; a folder cells use asks first, and
  // those cells then show "not loaded"; a folder's "proxies" go with it; images too
  const removePage = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  removePage.on('pageerror', (error) => errors.push(error.message));
  const asked = [];
  removePage.on('dialog', (dialog) => {
    asked.push(dialog.message());
    dialog.accept();
  });
  await removePage.addInitScript(keepHigh);
  await removePage.goto('file://' + path.join(root, 'index.html') + '#continue');
  await showAll(removePage);
  await removePage.evaluate(() => {
    Project.data.proxies.make = false;
    Project.changed('proxies');
  });
  for (const folder of ['Set A', 'Proxied'])
    await removePage
      .locator('#library-actions input[webkitdirectory]')
      .setInputFiles(path.join(clips, folder));
  await removePage.locator('#image-actions input[webkitdirectory]').setInputFiles(path.join(clips, 'Logos'));
  await removePage.waitForFunction(() => Library.counts().waiting === 0 && Library.counts().ready === 11);
  await removePage.evaluate(() => {
    Project.data.cells[0].source = { kind: 'folder', id: 'Set A' };
    Project.data.cells[1].source = { kind: 'clip', id: 'Set A/clip2.mp4' };
    Project.changed();
  });
  const removeRow = async (row) => {
    await row.hover();
    await row.locator('button.remove').click();
  };
  await removePage.click('#library-list .folder:has-text("Set A")');
  await removeRow(removePage.locator('#library-list .clip[data-clip="Set A/clip5.mp4"]'));
  const askedForClip = asked.length;
  await removeRow(removePage.locator('#library-list .folder:has-text("Set A")'));
  await removeRow(removePage.locator('#library-list .folder:has-text("Proxied")'));
  await removePage.click('#image-list .folder');
  await removeRow(removePage.locator('#image-list .clip').first());
  const removed = await removePage.evaluate(() => ({
    clips: Media.clips.size,
    folders: Media.folders.size,
    proxies: Media.proxies.size,
    images: Images.images.size,
    label: $('#preview-overlay').textContent,
  }));
  check(
    askedForClip === 0 && asked.length === 1 && /2 cells use it/.test(asked[0]),
    `removing asks only when cells use it (${asked.length} asked: ${(asked[0] || '').split('\n')[0]})`
  );
  check(
    removed.clips === 0 &&
      removed.folders === 0 &&
      removed.proxies === 0 &&
      removed.images === 1 &&
      /Set A \(not loaded\)/.test(removed.label),
    `clips, folders, their proxies and an image are removed; cells show "not loaded" (${JSON.stringify(removed)})`
  );
  await removePage.close();

  // the quality-of-life list: Find and sort, copy / paste / swap cells, monitor view, a range and a still,
  // presets, the keyboard and its cheat sheet. A page of its own with Set A in a 3×3 grid.
  const qol = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  qol.on('pageerror', (error) => errors.push('qol: ' + error.message));
  await qol.addInitScript(keepHigh);
  await qol.goto('file://' + path.join(root, 'index.html') + '#continue');
  await showAll(qol);
  await qol.evaluate(() => {
    Project.data.proxies.make = false;
    Project.changed('proxies');
  });
  await qol.locator('#library-actions input[webkitdirectory]').setInputFiles(path.join(clips, 'Set A'));
  await qol.waitForFunction(() => Library.counts().waiting === 0 && Library.counts().ready === 9);
  await fillOnePerCell(qol);
  const cellNames = () =>
    qol.evaluate(() =>
      Project.data.cells.map((c) => (c.source ? c.source.id.split('/').pop() : '-')).join(' ')
    );

  // the Library list is one tree of folder names: no find box, no sort, no counts or times; an added folder is
  // listed once (as your folder), a folder made in the Library view is tagged "made"; a click opens one
  const treeList = await qol.evaluate(() => {
    UI.newBin('');
    const made = UI.browser.bin;
    Media.bin(made).name = 'Picks';
    Project.changed('bins');
    const rows = () => [...document.querySelectorAll('#library-list > *')];
    const closed = rows().map(
      (row) =>
        row.querySelector('.name').textContent +
        (row.querySelector('.tag') ? '+' + row.querySelector('.tag').textContent : '')
    );
    rows()[0].click();
    const open = rows();
    const result = {
      closed: closed.join(),
      clips: open.filter((row) => row.matches('.clip')).length,
      meta: open.filter((row) => row.querySelector('.meta')).length,
      times: open.some((row) => /\d:\d\d/.test(row.textContent)),
      find: !!document.querySelector('.library-find'),
    };
    rows()[0].click();
    UI.deleteBin(made);
    return result;
  });
  check(
    treeList.closed === 'Set A,Picks+made' &&
      treeList.clips === 9 &&
      !treeList.meta &&
      !treeList.times &&
      !treeList.find,
    `the Library list is one tree of folder names, each once, no find, counts or times (${JSON.stringify(treeList)})`
  );

  // copy cell 1 (with a changed setting), paste onto 5 and 6: separate copies, one undo step; drag 1 onto 9 swaps
  await qol.click('.cell-box[data-index="0"]');
  await qol.evaluate(() => {
    Project.data.cells[0].fit = 'contain';
    Project.changed();
  });
  await qol.keyboard.press('Control+c');
  await qol.click('.cell-box[data-index="4"]');
  await qol.click('.cell-box[data-index="5"]', { modifiers: ['Shift'] });
  await qol.keyboard.press('Control+v');
  const pasted = await cellNames();
  const copies = await qol.evaluate(() => {
    const [a, , , , b, c] = Project.data.cells;
    return (
      b.fit === 'contain' && c.fit === 'contain' && b !== c && b.source !== a.source && b.seed === a.seed
    );
  });
  await qol.keyboard.press('Control+z');
  const undone = await cellNames();
  await qol.dragAndDrop('.cell-box[data-index="0"]', '.cell-box[data-index="8"]');
  const swapped = await cellNames();
  check(
    pasted.split(' ')[4] === 'clip1.mp4' &&
      pasted.split(' ')[5] === 'clip1.mp4' &&
      copies &&
      undone.split(' ')[4] === 'clip5.mp4' &&
      undone.split(' ')[5] === 'clip6.mp4' &&
      swapped.split(' ')[0] === 'clip9.mp4' &&
      swapped.split(' ')[8] === 'clip1.mp4',
    `cells copy, paste (undone in one step) and swap by dragging (${swapped})`
  );
  await qol.keyboard.press('Control+z');

  // monitor view: each cell squeezed back to 4:3 between black bands (the preview only)
  await qol.evaluate(() => Clock.seek(1));
  await qol.click('#monitor-view');
  await qol.waitForTimeout(300);
  const monitors = await qol.evaluate(() => {
    const canvas = $('#preview-canvas');
    const pixel = (x, y) => [...canvas.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3)];
    const cell = Preview.layout.grid[0];
    const s = Preview.scale;
    return {
      band: pixel(Math.round((cell.x + 2) * s), Math.round((cell.y + cell.h / 2) * s)),
      middle: pixel(Math.round((cell.x + cell.w / 2) * s), Math.round((cell.y + cell.h / 2) * s)),
      badge: !$('#view-badge').hidden,
      saved: JSON.parse(localStorage.getItem('videoarray.preview')).view,
      project: 'view' in Project.data,
    };
  });
  await qol.click('#monitor-view');
  check(
    monitors.band.every((v) => v < 8) &&
      monitors.middle.some((v) => v > 40) &&
      monitors.badge &&
      monitors.saved === 'monitors' &&
      !monitors.project,
    `monitor view squeezes each cell to 4:3 with black sides, kept with the computer (${monitors.band} / ${monitors.middle})`
  );

  // Quality 50% (Q): half size, the colour filters applied over the finished cells, kept with the computer
  const quality = await qol.evaluate(async () => {
    // until the change is drawn (seconds, on a busy machine) and every cell has its picture
    const wait = async () => {
      const until = performance.now() + 8000;
      do await new Promise((resolve) => setTimeout(resolve, 300));
      while (performance.now() < until && (Preview.dirty || !Preview.settled));
    };
    const look = { ...Project.data.look };
    Project.data.look.filter = 'red';
    Project.changed('look');
    await wait();
    const cell = Preview.layout.rects[0];
    const at = () => {
      const s = Preview.scale;
      const data = $('#preview-canvas')
        .getContext('2d')
        .getImageData(
          Math.round((cell.x + cell.w / 2) * s),
          Math.round((cell.y + cell.h / 2) * s),
          8,
          8
        ).data;
      let r = 0;
      let gb = 0;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i];
        gb += data[i + 1] + data[i + 2];
      }
      return { r, gb };
    };
    const high = { width: Preview.canvas.width, tint: at() };
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', bubbles: true }));
    await wait();
    const low = {
      width: Preview.canvas.width,
      tint: at(),
      saved: JSON.parse(localStorage.getItem('videoarray.preview')).quality,
      reset: Compositor.quality,
    };
    Preview.setSetting('quality', '100');
    Object.assign(Project.data.look, look);
    Project.changed('look');
    return { high, low };
  });
  check(
    quality.low.width <= Math.ceil(quality.high.width / 2) + 1 &&
      quality.low.saved === '50' &&
      quality.low.reset === 'high' &&
      quality.low.tint.r > 2 * quality.low.tint.gb &&
      quality.high.tint.r > 2 * quality.high.tint.gb,
    `Quality 50% (Q) halves the preview and keeps the colour filter, kept with the computer (width ${quality.high.width} → ${quality.low.width}, red ${quality.high.tint.r} vs ${quality.high.tint.gb} → ${quality.low.tint.r} vs ${quality.low.tint.gb})`
  );

  // a range and a still are exactly the frames of the whole render (captured losslessly, with swaps on)
  const parts = await qol.evaluate(async () => {
    Object.assign(Project.data, { exportDuration: 4, width: 640, height: 360 });
    Object.assign(Project.data.swaps, { on: true, every: 1, transition: 0.5 });
    Project.changed('size');
    const capture = (wanted) => ({
      frames: {},
      count: 0,
      async start(project, canvas) {
        this.canvas = canvas;
      },
      async add(index) {
        this.count++;
        if (wanted.includes(index))
          this.frames[index] = this.canvas.getContext('2d').getImageData(0, 0, 640, 360).data.slice();
      },
      async finish() {
        return 'captured';
      },
      async abort() {},
    });
    const same = (a, b) => a.every((v, i) => v === b[i]);
    const whole = capture([30, 45, 60]);
    await Exporter.render(Project.data, whole, () => {});
    const range = capture([0, 15]);
    await Exporter.render(Project.data, range, () => {}, { first: 30, last: 76, total: 120 });
    const still = capture([0]);
    await Exporter.render(Project.data, still, () => {}, { first: 60, last: 61, total: 120 });
    Object.assign(Project.data.range, { on: true, start: 1, end: 2.5 });
    const span = Exporter.frameRange(Project.data);
    return {
      exact: same(range.frames[0], whole.frames[30]) && same(range.frames[15], whole.frames[45]),
      still: same(still.frames[0], whole.frames[60]),
      differ: !same(whole.frames[30], whole.frames[45]),
      counts: [whole.count, range.count, still.count],
      span: [span.first, span.last],
    };
  });
  check(
    parts.exact &&
      parts.still &&
      parts.differ &&
      parts.counts.join() === '120,46,1' &&
      parts.span.join() === '30,75',
    `a range and a still match the whole render frame for frame (${parts.counts} frames, range ${parts.span})`
  );
  await qol.evaluate(() => {
    Project.data.range.on = false;
    Project.data.swaps.on = false;
    Project.changed('range');
  });

  // presets keep the parts ticked, apply to the working setup as one undo step, and outlive the project
  await qol.evaluate(() => {
    Project.data.look.filter = 'sepia';
    Project.data.frame.border = 'corners';
    Project.changed('look');
  });
  await qol.click('section[data-key=presets] button:text-is("Save as preset")');
  await qol.evaluate(() => {
    Project.data.look.filter = 'none';
    Project.data.frame.border = 'none';
    Project.changed('look');
  });
  await qol.click('section[data-key=presets] button:text-is("Apply")');
  const preset = await qol.evaluate(() => ({
    filter: Project.data.look.filter,
    border: Project.data.frame.border,
    stored: JSON.parse(localStorage.getItem('videoarray.presets')).length,
  }));
  await qol.keyboard.press('Control+z');
  const presetUndo = await qol.evaluate(() => Project.data.look.filter);
  check(
    preset.filter === 'sepia' && preset.border === 'corners' && preset.stored === 1 && presetUndo === 'none',
    `a preset saves and applies the Look and Frame, undone in one step (${JSON.stringify(preset)})`
  );

  // the keyboard: frames and seconds, the range, cells by number, Delete, and the ? cheat sheet
  await qol.mouse.click(5, 5);
  const keyFrame = () => qol.evaluate(() => Math.round(Clock.time * Project.data.fps));
  await qol.keyboard.press('Home');
  await qol.keyboard.press('Shift+ArrowRight');
  await qol.keyboard.press('ArrowRight');
  const stepped = await keyFrame();
  await qol.keyboard.press('i');
  await qol.keyboard.press('Shift+ArrowRight');
  await qol.keyboard.press('o');
  const marked = await qol.evaluate(() => Project.data.range.on && Project.data.range.start > 1);
  await qol.keyboard.press('Alt+x');
  await qol.keyboard.press('Alt+5');
  await qol.keyboard.press('Alt+Shift+7');
  const picked = await qol.evaluate(() => [...Preview.selected].join(','));
  await qol.keyboard.press('Delete');
  const emptied = await qol.evaluate(() => Project.data.cells.filter((c) => !c.source).length);
  await qol.keyboard.press('Control+z');
  await qol.keyboard.press('?');
  const sheet = await qol.evaluate(
    () => !UI.shortcutSheet.hidden && document.querySelectorAll('#shortcuts .shortcut').length
  );
  await qol.keyboard.press('Space');
  const blocked = await qol.evaluate(() => !Clock.playing);
  await qol.keyboard.press('Escape');
  const closed = await qol.evaluate(() => UI.shortcutSheet.hidden);
  check(
    stepped === 31 &&
      marked &&
      picked === '4,6' &&
      emptied === 2 &&
      sheet === (await qol.evaluate(() => UI.SHORTCUTS.length)) &&
      blocked &&
      closed,
    `keys step frames, mark a range, pick and empty cells; ? lists every shortcut (frame ${stepped}, cells ${picked}, ${sheet} rows)`
  );
  await qol.close();

  {
    // the wall: a photo taken at an angle is straightened to its corners, screens are drawn and numbered in reading
    // order, Wall view puts each cell on its screen (the photo shows between them), and a saved wall comes back
    const wallContext = await browser.newContext({ viewport: { width: 1500, height: 900 } });
    const wallPage = await wallContext.newPage();
    wallPage.on('pageerror', (error) => errors.push('wall: ' + error.message));
    wallPage.on('dialog', (dialog) => dialog.accept());
    await wallPage.goto('file://' + path.join(root, 'index.html') + '#continue');
    await showAll(wallPage);
    await wallPage.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('videoarray.preview', JSON.stringify({ quality: 'high', version: 3 })); // (Auto would change the canvas's size on a slow computer)
      Project.replace(Project.defaults());
      Project.data.proxies.make = false;
      Project.changed('proxies');
    });
    await wallPage
      .locator('#library-actions input[webkitdirectory]')
      .setInputFiles(path.join(clips, 'Set A'));
    await wallPage.waitForFunction(() => Library.counts().waiting === 0 && Library.counts().ready === 9);
    await fillOnePerCell(wallPage);
    const straight = await wallPage.evaluate(async () => {
      // a grey room with the wall as a green quad, seen at an angle
      const canvas = new OffscreenCanvas(1200, 900);
      const g = canvas.getContext('2d');
      g.fillStyle = '#556';
      g.fillRect(0, 0, 1200, 900);
      const quad = [
        [200, 150],
        [1000, 100],
        [1050, 800],
        [150, 750],
      ];
      g.fillStyle = '#00aa00';
      g.beginPath();
      quad.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.fill();
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      await UI.loadWallPhoto(new File([blob], 'wall.png', { type: 'image/png' }));
      const wall = Project.data.wall;
      wall.corners = quad.map(([x, y]) => [x / 1200, y / 900]);
      wall.aspect = Wall.quadAspect(wall.corners, 1200, 900);
      Project.changed('wall', { apart: true });
      const picture = Wall.picture(wall);
      const read = picture.getContext('2d');
      const pixel = (x, y) => [...read.getImageData(x, y, 1, 1).data.slice(0, 3)];
      const w = picture.width - 1;
      const h = picture.height - 1;
      const corners = [
        pixel(1, 1),
        pixel(w - 1, 1),
        pixel(w - 1, h - 1),
        pixel(1, h - 1),
        pixel(w / 2, h / 2),
      ];
      // the map sends the unit square's corners to the quad's
      const map = Wall.squareToQuad(quad);
      const ends = [map(0, 0), map(1, 0), map(1, 1), map(0, 1)].flat().map(Math.round).join(',');
      return { corners, ends, mode: UI.wallEdit.mode, aspect: wall.aspect };
    });
    check(
      straight.corners.every(([r, g, b]) => r < 20 && g > 150 && b < 20) &&
        straight.ends === '200,150,1000,100,1050,800,150,750' &&
        straight.mode === 'corners' &&
        straight.aspect > 1.1 &&
        straight.aspect < 1.4,
      `a wall photo taken at an angle is straightened to its four corners (aspect ${straight.aspect.toFixed(2)})`
    );

    // draw a screen in the editor by dragging; one undo step takes it away
    await wallPage.click('#wall-editor >> text=Screens');
    const editor = await wallPage.locator('#wall-canvas').boundingBox();
    const at = (u, v) =>
      wallPage.evaluate(
        ([u, v]) => {
          const area = UI.wallEdit.area;
          const rect = $('#wall-canvas').getBoundingClientRect();
          return [rect.left + area.x + u * area.w, rect.top + area.y + v * area.h];
        },
        [u, v]
      );
    const [x0, y0] = await at(0.1, 0.1);
    const [x1, y1] = await at(0.4, 0.4);
    await wallPage.mouse.move(x0, y0);
    await wallPage.mouse.down();
    await wallPage.mouse.move(x1, y1, { steps: 6 });
    await wallPage.mouse.up();
    const drawn = await wallPage.evaluate(() => {
      const [s] = Project.data.wall.screens;
      return s && [s.label, s.cell, s.x.toFixed(2), s.y.toFixed(2), s.w.toFixed(2), s.h.toFixed(2)].join(' ');
    });
    await wallPage.keyboard.press('Control+z');
    const undone = await wallPage.evaluate(() => Project.data.wall.screens.length);
    check(
      drawn === '1 0 0.10 0.10 0.30 0.30' && undone === 0 && editor.width > 100,
      `a screen is drawn in the wall editor by dragging, and undone in one step (${drawn})`
    );

    // four screens drawn out of order are numbered in reading order; Wall view shows each cell on its screen
    const view = await wallPage.evaluate(async () => {
      const wall = Project.data.wall;
      const box = (id, x, y) => ({ id, label: '', cell: -1, x, y, w: 0.4, h: 0.4, rotate: 0 });
      wall.screens = [box('a', 0.55, 0.05), box('b', 0.05, 0.06), box('c', 0.56, 0.55), box('d', 0.05, 0.54)];
      Project.changed('wall', { apart: true });
      UI.numberWallScreens();
      const numbered = wall.screens.map((s) => `${s.id}${s.label}:${s.cell}`).join(' ');
      UI.closeWallEditor();
      Clock.seek(1);
      Preview.setSetting('view', 'wall');
      await new Promise((resolve) => setTimeout(resolve, 600));
      const canvas = $('#preview-canvas');
      const ctx = canvas.getContext('2d');
      const area = Wall.fit(wall.aspect, { x: 0, y: 0, w: canvas.width, h: canvas.height });
      const pixel = (u, v) => [
        ...ctx
          .getImageData(Math.round(area.x + u * area.w), Math.round(area.y + v * area.h), 1, 1)
          .data.slice(0, 3),
      ];
      return {
        numbered,
        screen: pixel(0.25, 0.26), // screen b, fed by cell 1's clip
        bezel: pixel(0.5, 0.5), // between the screens: the photo
        badge: $('#view-badge').textContent,
        boxes: getComputedStyle($('#preview-overlay')).display,
      };
    });
    await wallPage.evaluate(() => Preview.setSetting('view', 'signal'));
    const [r, g, b] = view.bezel;
    check(
      view.numbered === 'a2:1 b1:0 c4:3 d3:2' &&
        r < 30 &&
        g > 140 &&
        b < 30 &&
        !(view.screen[0] < 30 && view.screen[1] > 140) &&
        view.screen.some((v) => v > 30) &&
        view.badge === 'WALL VIEW' &&
        view.boxes === 'none',
      `screens are numbered in reading order and Wall view puts each cell on its screen in the photo (${view.numbered}; screen ${view.screen}, bezel ${view.bezel})`
    );

    // a saved wall (with a thumbnail) loads back after clearing, and the wall and its photo survive a reload
    await wallPage.click('text=Save wall');
    await wallPage.waitForFunction(() => Wall.setups.length === 1);
    await wallPage.evaluate(() => UI.clearWall());
    const cleared = await wallPage.evaluate(() => Project.data.wall.screens.length);
    await wallPage.click('.wall-setup >> text=Load');
    await wallPage.reload();
    await wallPage.waitForFunction(() => Wall.photoState(Project.data.wall) === 'ready');
    const kept = await wallPage.evaluate(() => ({
      screens: Project.data.wall.screens.length,
      setups: Wall.setups.length,
      thumb: Wall.setups[0] && Wall.setups[0].thumb.startsWith('data:image/png'),
      shown: document.querySelectorAll('.wall-thumb').length,
    }));
    check(
      cleared === 0 && kept.screens === 4 && kept.setups === 1 && kept.thumb && kept.shown === 1,
      `a saved wall with a thumbnail loads back, and the wall and its photo are kept after a reload (${JSON.stringify(kept)})`
    );
    await wallContext.close();
  }

  // Detect: a photo of a wall of lit screens, taken at an angle, is squared up and every screen boxed in one go
  {
    const detectPage = await browser.newPage({ viewport: { width: 1500, height: 900 } });
    detectPage.on('pageerror', (error) => errors.push('detect: ' + error.message));
    await detectPage.addInitScript(keepHigh);
    await detectPage.goto('file://' + path.join(root, 'index.html') + '#continue');
    await showAll(detectPage);
    const detected = await detectPage.evaluate(async () => {
      // the wall seen square-on: a grey wall, six monitors of different sizes, their screens lit with a picture
      const W = 1200;
      const H = 800;
      const flat = new OffscreenCanvas(W, H);
      const g = flat.getContext('2d');
      g.fillStyle = '#857f78';
      g.fillRect(0, 0, W, H);
      const random = seededRandom(5);
      const glass = [
        [150, 160, 260, 195],
        [470, 130, 300, 225],
        [830, 190, 200, 150],
        [140, 440, 330, 245],
        [530, 450, 220, 165],
        [820, 420, 260, 200],
      ];
      for (const [x, y, w, h] of glass) {
        g.fillStyle = '#1c1c1e';
        g.fillRect(x - 28, y - 24, w + 56, h + 70); // the cabinet and bezel
        const fill = g.createLinearGradient(x, y, x + w, y + h);
        fill.addColorStop(0, `hsl(${random() * 360}, 60%, 82%)`);
        fill.addColorStop(1, `hsl(${random() * 360}, 60%, 70%)`);
        g.fillStyle = fill;
        g.fillRect(x, y, w, h);
        g.fillStyle = '#333';
        g.fillRect(x + w * 0.35, y + h * 0.4, w * 0.25, h * 0.3); // something dark in the picture
      }
      // the photo: the same wall seen from below and to the left, turned a little
      const view = [
        [-0.06, 0.06],
        [1.03, -0.04],
        [0.98, 1.07],
        [0.02, 0.93],
      ];
      const photo = Wall.straighten(flat, view, W, H);
      const blob = await new Promise((resolve) => photo.toBlob(resolve, 'image/png'));
      await UI.loadWallPhoto(new File([blob], 'angle.png', { type: 'image/png' }));
      const wall = Project.data.wall;
      // where each screen's corners should land in wall space: flat → photo → straightened
      const unit = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
      const toPhoto = Wall.homography(
        view.map(([x, y]) => [x * W, y * H]),
        unit
      );
      const toWall = Wall.homography(wall.corners || unit, unit);
      const truth = glass.map(([x, y, w, h]) => {
        const [a, b, c, d] = [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
        ].map(([px, py]) => toWall(...toPhoto(px, py)));
        return { x: (a[0] + d[0]) / 2, y: (a[1] + b[1]) / 2, x1: (b[0] + c[0]) / 2, y1: (d[1] + c[1]) / 2 };
      });
      // each true screen's nearest box, and how far its sides are (in fractions of the wall)
      const off = truth.map((t) => {
        const near = wall.screens
          .map((s) =>
            Math.max(
              Math.abs(s.x - t.x),
              Math.abs(s.y - t.y),
              Math.abs(s.x + s.w - t.x1),
              Math.abs(s.y + s.h - t.y1)
            )
          )
          .sort((p, q) => p - q);
        return near[0];
      });
      return {
        found: wall.screens.length,
        labels: wall.screens.map((s) => `${s.label}:${s.cell}`).join(' '),
        straightened: !!wall.corners,
        off: off.map((v) => +v.toFixed(3)),
        open: !UI.wallEdit.box.hidden && UI.wallEdit.mode,
      };
    });
    check(
      detected.found === 6 &&
        detected.straightened &&
        detected.off.every((v) => v < 0.02) &&
        detected.open === 'screens' &&
        detected.labels.split(' ').sort().join(' ') === '1:0 2:1 3:2 4:3 5:4 6:5',
      `Detect squares up a photo taken at an angle and boxes every lit screen (${detected.found} found, sides off by ${detected.off})`
    );
    await detectPage.close();
  }

  // video matrix: a group of cells shows one clip across their screens on the wall, each the part behind its
  // own screen (bezels hidden, a turned monitor turned back); only the group's lead decodes
  {
    const matrixPage = await browser.newPage({ viewport: { width: 1500, height: 900 } });
    matrixPage.on('pageerror', (error) => errors.push('matrix: ' + error.message));
    await matrixPage.addInitScript(keepHigh);
    await matrixPage.goto('file://' + path.join(root, 'index.html') + '#continue');
    await showAll(matrixPage);
    await matrixPage.evaluate(() => {
      Project.data.proxies.make = false;
      Project.changed('proxies');
    });
    await matrixPage
      .locator('#library-actions input[webkitdirectory]')
      .setInputFiles(path.join(clips, 'Matrix'));
    await matrixPage
      .locator('#library-actions input[webkitdirectory]')
      .setInputFiles(path.join(clips, 'Set A'));
    await matrixPage.waitForFunction(() => Library.counts().waiting === 0 && Library.counts().ready === 10);
    const matrix = await matrixPage.evaluate(async () => {
      const project = Project.data;
      Object.assign(project, { width: 1280, height: 720, cols: 2, rows: 2, exportDuration: 1 });
      Project.resizeCells();
      const screen = (cell, x, y, w, h, rotate = 0) => ({
        id: `s${cell}`,
        label: '',
        cell,
        x,
        y,
        w,
        h,
        rotate,
      });
      project.wall.aspect = 16 / 9;
      project.wall.screens = [
        screen(0, 0.02, 0.03, 0.45, 0.42),
        screen(1, 0.52, 0.05, 0.4, 0.38),
        screen(2, 0.03, 0.52, 0.46, 0.44),
        screen(3, 0.6, 0.5, 0.25, 0.48, 90),
      ];
      project.cells.forEach((cell, i) => {
        cell.source = { kind: 'clip', id: i ? `Set A/clip${i}.mp4` : 'Matrix/gradient.mp4' };
        cell.matrix = 'A';
      });
      project.cells[0].fit = 'stretch';
      Project.changed('cells');
      const capture = async () => {
        const frames = [];
        const output = {
          async start(p, canvas) {
            this.canvas = canvas;
          },
          async add() {
            frames.push(this.canvas.getContext('2d').getImageData(0, 0, 1280, 720).data.slice());
          },
          async finish() {
            return 'captured';
          },
          async abort() {},
        };
        await Exporter.render(project, output, () => {}, { first: 15, last: 16, total: 30 });
        const frame = frames[0];
        return (x, y) => {
          const at = (Math.round(y) * 1280 + Math.round(x)) * 4;
          return [frame[at], frame[at + 1]];
        };
      };
      const grid = Preview.layout.grid.map((rect) => ({ ...rect }));
      const pixel = await capture();
      // the clip on its own, stretched over the whole frame: the colour it has at a point of the group's box
      // (the screens' union)
      const saved = structuredClone(project);
      Object.assign(project, { cols: 1, rows: 1 });
      Project.resizeCells();
      project.cells[0].matrix = '';
      Project.changed('cells');
      const plain = await capture();
      Project.replace(saved);
      const box = { x: 0.02, y: 0.03, w: 0.9, h: 0.95 };
      const expected = (u, v) => plain(((u - box.x) / box.w) * 1279, ((v - box.y) / box.h) * 719);
      const s = project.wall.screens;
      const off = (got, want) => Math.max(...got.map((v, i) => Math.abs(v - want[i])));
      const errors = [
        // each cell's middle is its screen's middle
        ...[0, 1, 2, 3].map((i) => {
          const r = grid[i];
          return off(pixel(r.x + r.w / 2, r.y + r.h / 2), expected(s[i].x + s[i].w / 2, s[i].y + s[i].h / 2));
        }),
        // cell 4's monitor is turned 90° clockwise: the top of its signal shows on the screen's right side
        off(pixel(960, 378), expected(s[3].x + s[3].w * 0.95, s[3].y + s[3].h / 2)),
      ];
      Clock.seek(0.5);
      await new Promise((resolve) => setTimeout(resolve, 800));
      const decks = Preview.players.map((player) => player.decks.length).join(',');
      Project.data.cells[1].matrix = '';
      Project.changed('cells');
      const outside = Matrix.groups(Project.data, Preview.layout)[0]
        .members.map((m) => m.index)
        .join(',');
      return { errors, decks, outside, note: (UI.matrixInfo(0) || {}).text };
    });
    check(
      matrix.errors.every((e) => e <= 6) &&
        /^[1-9]\d*,0,0,0$/.test(matrix.decks) &&
        matrix.outside === '0,2,3',
      `a video matrix spreads the lead's clip over the screens as they sit on the wall, turned monitors too, and only the lead decodes (off by ${matrix.errors}; decks ${matrix.decks})`
    );
    await matrixPage.close();
  }

  // remembered folders: a dropped folder comes back after a reload; when Chrome asks first, a Reconnect line
  // does it in one click; removing the folder forgets it
  const folderContext = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const folders = await folderContext.newPage();
  folders.on('pageerror', (error) => errors.push('folders: ' + error.message));
  folders.on('dialog', (dialog) => dialog.accept());
  await folders.goto('file://' + path.join(root, 'index.html') + '#continue');
  await showAll(folders);
  await folders.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('videoarray.preview', JSON.stringify({ quality: 'high', version: 3 })); // (Auto would change the canvas's size on a slow computer)
    const project = Object.assign(Project.defaults(), { cols: 3, rows: 3 }); // the test counts on 3×3
    project.cells.length = 9;
    project.proxies.make = false;
    localStorage.setItem('videoarray.project', JSON.stringify(project));
  });
  await folders.reload();
  const cdp = await folderContext.newCDPSession(folders);
  const data = { items: [], files: [path.join(clips, 'Set A')], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop'])
    await cdp.send('Input.dispatchDragEvent', { type, x: 700, y: 300, data });
  await folders.waitForFunction(() => Library.counts().ready === 9 && Library.counts().waiting === 0);
  await folders.waitForTimeout(300);
  await fillOnePerCell(folders);
  await folders.reload();
  await folders.waitForFunction(() => Library.counts().ready === 9 && Library.counts().waiting === 0, null, {
    timeout: 15000,
  });
  const restored = await folders.evaluate(
    () => Project.data.cells.filter((c) => c.source && Media.sourceExists(c.source)).length
  );
  const asking = await folderContext.newPage();
  asking.on('pageerror', (error) => errors.push('folders: ' + error.message));
  await asking.addInitScript(() => {
    FileSystemHandle.prototype.queryPermission = async () => 'prompt';
  });
  await asking.goto('file://' + path.join(root, 'index.html') + '#continue');
  await showAll(asking);
  await asking.waitForFunction(() => Library.waitingFolders.length === 1);
  await asking.waitForTimeout(200);
  const line = await asking.evaluate(
    () => !document.querySelector('.reconnect').hidden && Library.counts().ready
  );
  await asking.click('.reconnect button:has-text("Reconnect")');
  await asking.waitForFunction(() => Library.counts().ready === 9 && Library.counts().waiting === 0);
  await asking.close();
  await folders.evaluate(() => UI.removeLibraryFolder(Media.folderList()[0]));
  await folders.waitForTimeout(300);
  const forgotten = await folders.evaluate(async () => (await FolderStore.all()).length);
  check(
    restored === 9 && line === 0 && forgotten === 0,
    `a dropped folder reconnects after a reload, or with one click when Chrome asks; removing forgets it (${restored} cells, line ${line === 0}, ${forgotten} kept)`
  );
  await folderContext.close();
  await browser.close();

  check(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);

  console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
