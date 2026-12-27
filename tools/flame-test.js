/* The flame graph (js/flame.js, js/panels/flame.js).
 *
 *   node tools/flame-test.js [folder for screenshots]
 *
 * Checks: every object and class of the app with methods is recorded or left out on purpose; a recording of live
 * sources in cells and of the Live view has the pieces in the right places and times that add up; the longest frame
 * is no shorter than the average one; every method and canvas call is put back afterwards, also when stopped; what
 * played goes on, and what stood still stands still again; Diagnostics' export has it without the user's names; the
 * window opens, widens a piece and closes; no frames are asked for afterwards; a made-up
 * microphone's level, bars and hits are in it, without its name. No clips.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const url = `file://${path.join(root, 'index.html')}#continue`;
const shots = process.argv[2];
let failed = 0;
const check = (ok, text) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
  if (!ok) failed++;
};

/* the names of the app's top-level objects with methods, and of its classes, from the files themselves */
function named() {
  const found = [];
  for (const dir of ['js', 'js/panels'])
    for (const file of fs.readdirSync(path.join(root, dir)).filter((name) => name.endsWith('.js'))) {
      const text = fs.readFileSync(path.join(root, dir, file), 'utf8');
      for (const [, name, body] of text.matchAll(/^const (\w+) = \{\n(.*?)^\};/gms))
        if (/^ {2}(async )?\*?(?!get |set )\w+\([^\n]*\) \{$/m.test(body)) found.push(name);
      for (const [, name] of text.matchAll(/^class (\w+)/gm)) found.push(name);
    }
  return found;
}

/* every kid's times fit in its parent's; → how many pieces there are */
function adds(kids, ms, wrong) {
  let count = 0;
  const sum = kids.reduce((total, kid) => total + kid.ms, 0);
  if (sum > ms + 0.05 + kids.length * 0.001) wrong.push([sum, ms, kids.map((kid) => kid.name)]);
  for (const kid of kids) count += 1 + adds(kid.kids, kid.ms, wrong);
  return count;
}
const under = (kids, names) =>
  names.reduce((at, name) => {
    const kid = at && at.find((one) => one.name.startsWith(name));
    return kid && kid.kids;
  }, kids);
const all = (kids) => kids.flatMap((kid) => [kid, ...all(kid.kids)]);

(async () => {
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.flameUi && Project.data);

  const known = await page.evaluate(() => [
    ...Object.keys(Flame.pieces()),
    ...Object.keys(Flame.classes()),
    ...Flame.LEFT_OUT,
  ]);
  const missing = named().filter((name) => !known.includes(name) && name !== 'PIXEL_SORT'); // (settings)
  check(!missing.length, `every object with methods is recorded (missing: ${missing.join(', ') || 'none'})`);

  // ── the grid: two live sources, a look over them ──
  await page.evaluate(() => {
    Flame.SECONDS = 3;
    Flame.CARD_SECONDS = 2.5;
    Preview.setSetting('quality', '50');
    const p = Project.data;
    const recipe = (look, id) => ({
      ...Generators.defaults(),
      ...GEN_LOOK_BASE,
      ...GEN_LOOKS[look][1],
      ...{ id, name: 'Secret name', seed: 7 },
    });
    p.name = 'Secret project';
    p.generators = Generators.normalise([recipe('voxels', 'g1'), recipe('nodes', 'g2')]);
    p.cells.forEach((cell, i) => (cell.source = { kind: 'gen', id: i % 2 ? 'g1' : 'g2' }));
    p.look.vignette = 0.5;
    p.look.scanlines = 0.5;
    Project.changed('generators');
    // every method as it is now
    window.kept = [];
    const objects = [
      ...Object.values(Flame.pieces()),
      ...Object.values(Flame.classes()).map((one) => one.prototype),
      ...Flame.natives().map(([, object]) => object),
    ];
    for (const object of objects)
      for (const key of Object.getOwnPropertyNames(object))
        window.kept.push([object, key, Object.getOwnPropertyDescriptor(object, key)]);
    window.changed = () =>
      window.kept
        .filter(([object, key, was]) => {
          const is = Object.getOwnPropertyDescriptor(object, key);
          return (
            typeof was.value === 'function' && (is.value !== was.value || is.enumerable !== was.enumerable)
          );
        })
        .map(([, key]) => key);
    UI.recordFlame();
  });
  const during = await page.evaluate(() => ({
    changed: window.changed().length,
    text: String(Compositor.cells).slice(0, 6),
    playing: Clock.playing,
  }));
  check(
    during.changed > 1000 && during.text === 'cells(',
    `recording notes ${during.changed} methods, each with its own text`
  );
  check(during.playing, 'and plays what stood still');
  await page.waitForFunction(() => !UI.flameUi.sheet.hidden, null, { timeout: 60000 });
  const grid = await page.evaluate(() => ({
    ...Flame.result,
    changed: window.changed(),
    playing: Clock.playing,
  }));
  check(!grid.changed.length, `every one is put back (${grid.changed.join(', ') || 'all'})`);
  check(!grid.playing, 'and it stands still again');
  check(
    grid.where === 'grid' && grid.frames > 3 && grid.fps > 0,
    `${grid.frames} frames, ${grid.fps} a second`
  );
  const cells = under(grid.tree, [
    'Preview.loop',
    'Preview.step',
    'Preview.draw',
    'Preview.drawFrame',
    'Preview.drawCells',
    'Preview.paintPictures',
    'Compositor.cells',
  ]);
  check(
    !!cells && all(cells).some((one) => /^Generators\.paintNow · forms voxels/.test(one.name)),
    'the live sources lie under the cells, by what they draw'
  );
  check(
    !!under(grid.tree, [
      'Preview.loop',
      'Preview.step',
      'Preview.draw',
      'Preview.drawFrame',
      'Preview.finish',
      'Compositor.finish',
    ]),
    'and the Look beside them'
  );
  check(
    all(grid.tree).some((one) => one.name === 'canvas.drawImage'),
    "the canvas's own calls are there"
  );
  const wrong = [];
  const pieces = adds(grid.tree, grid.busy, wrong) + adds(grid.worst.tree, grid.worst.busy, wrong);
  check(!wrong.length, `the times add up (${pieces} pieces) ${JSON.stringify(wrong.slice(0, 2))}`);
  check(grid.worst.busy >= grid.busy, `the longest frame ${grid.worst.busy} ms, the average ${grid.busy} ms`);
  // what the preview's own stopwatch says a frame takes, against the graph
  const watch = await page.evaluate(
    () => Diagnostics.spread(Diagnostics.frames.grid.slice(-Flame.result.frames).map((one) => one.ms)).average
  );
  const drawn = under(grid.tree, ['Preview.loop']) && grid.tree.find((one) => one.name === 'Preview.loop').ms;
  check(
    Math.abs(drawn - watch) < Math.max(2, watch * 0.25),
    `Preview.loop ${drawn} ms a frame, by the preview's own watch ${watch} ms`
  );
  check(
    grid.cost < Math.max(3, grid.busy * 0.1),
    `recording cost ${grid.cost} ms a frame; left out: ${grid.leftOut.join(', ') || 'none'}`
  );
  console.log(`     app ${grid.busy}, Chrome about ${grid.page} of ${grid.budget.toFixed(1)} ms`);

  check(
    grid.each.length === grid.frames && grid.slow.length > 1 && grid.worst.busy >= grid.slow[0].busy,
    `every frame's times are there, and the ${grid.slow.length + 1} longest whole`
  );
  check(
    grid.everySecond.length >= 2 && grid.settings.look.scanlines === 0.5,
    'how things stood each second, and the effects in use'
  );
  console.log(
    `     long frames ${JSON.stringify(grid.longFrames)}, processor ${JSON.stringify(grid.processor)}`
  );

  // ── the graphics card's part ──
  const { gpu } = grid;
  check(
    gpu && gpu.frames > 1 && gpu.software,
    `${gpu.frames} frames drawn step by step; it says there is no card here`
  );
  check(
    all(gpu.tree).some((one) => /^Generators\.paintNow · forms voxels/.test(one.name)),
    `with the live sources among the steps: ${gpu.busy} ms, asking ${gpu.asking} ms`
  );
  const off = [];
  adds(gpu.tree, gpu.busy, off);
  check(!off.length, 'and times that add up');
  check((await page.evaluate(() => Flame.card)) === null, 'its own WebGL picture is gone');

  // does waiting find work on the card? The same picture by a light and a heavy shader, handed over but not asked for
  const waits = await page.evaluate(() => {
    Object.assign(Flame, { stands: [], hot: [] });
    Flame.startCard(0, {});
    const draw = (loops) => {
      const canvas = new OffscreenCanvas(512, 512);
      const gl = canvas.getContext('webgl');
      const program = gl.createProgram();
      const add = (type, code) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, code);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      };
      add(gl.VERTEX_SHADER, 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }');
      add(
        gl.FRAGMENT_SHADER,
        `precision highp float; void main() { float s = 0.; for (int i = 0; i < ${loops}; i++) s += sin(gl_FragCoord.x + float(i)); gl_FragColor = vec4(s); }`
      );
      gl.linkProgram(program);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3); // (made ready)
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      const from = performance.now();
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const handed = performance.now() - from;
      Flame.card.touched.add(canvas);
      return [handed, Flame.drain()];
    };
    const result = { light: draw(1), heavy: draw(400) };
    Flame.closeCard();
    return result;
  });
  check(
    waits.heavy[1] > 5 * waits.light[1] && waits.heavy[1] > 5 * waits.heavy[0],
    `waiting finds what handing over doesn't show: heavy ${waits.heavy.map((ms) => ms.toFixed(1))} ms, light ${waits.light.map((ms) => ms.toFixed(1))} ms`
  );

  // ── the window ──
  if (shots) await page.screenshot({ path: path.join(shots, 'flame-grid.png') });
  const shown = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.flame-block')].map((one) => [
        one.textContent,
        one.style.left,
        one.style.width,
      ])
    );
  const before = await shown();
  await page
    .locator('.flame-block', { hasText: /^Compositor\.cells$/ })
    .first()
    .click();
  const wide = await shown();
  const at = wide.find(([name]) => name === 'Compositor.cells');
  check(
    before.length > 10 && at[1] === '0%' && at[2] === '100%',
    'a click on a piece makes it as wide as the window'
  );
  await page.locator('.flame-block').first().click();
  check(JSON.stringify(await shown()) === JSON.stringify(before), 'and a click on the top one goes back');
  await page
    .locator('.flame-block', { hasText: /^Compositor\.cells$/ })
    .first()
    .hover();
  check(
    /% of a frame/.test(await page.textContent('.flame-says')),
    `pointing says: ${await page.textContent('.flame-says')}`
  );
  await page.click('#flame button:text-is("App, longest")');
  check(/CAME AFTER/.test(await page.textContent('.flame-sums')), 'the longest frame has its own graph');
  await page.click('#flame button:text-is("Graphics card")');
  check(
    /No graphics card here/.test(await page.textContent('.flame-says')),
    'the graphics card has its own, and says what is missing'
  );
  if (shots) await page.screenshot({ path: path.join(shots, 'flame-card.png') });
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => UI.flameUi.sheet.hidden), 'Esc closes it');

  const report = await page.evaluate(async () => JSON.stringify(await Diagnostics.report()));
  check(
    JSON.parse(report).flame.tree.length > 0 && !/secret|file:|\/home|index\.html/i.test(report),
    'Export takes it along, without names of yours'
  );

  const lengths = await page.evaluate(() => {
    const { length } = UI.flameUi;
    const kept = [Flame.SECONDS, Flame.CARD_SECONDS];
    const start = length.value;
    length.value = '60';
    length.dispatchEvent(new Event('change'));
    const sum = Flame.WARM + Flame.SECONDS + Flame.CARD_SECONDS;
    [Flame.SECONDS, Flame.CARD_SECONDS] = kept;
    return { start, sum, saved: Saved.read('videoarray.flame') };
  });
  check(
    lengths.start === '30' && lengths.sum === 60 && lengths.saved === 60,
    'the length can be chosen, and is kept'
  );

  // ── what a microphone heard: a low tone at 0.1 (−20 dB) for 0.1 s every half second ──
  check(grid.sound === null, 'without a live input there is no sound in it');
  await page.evaluate(async () => {
    const ctx = new AudioContext();
    const tone = new OscillatorNode(ctx, { frequency: 80 });
    const loud = new GainNode(ctx, { gain: 0 });
    for (let i = 0; i < 400; i++) {
      loud.gain.setValueAtTime(0.1, ctx.currentTime + i * 0.5);
      loud.gain.setValueAtTime(0, ctx.currentTime + i * 0.5 + 0.1);
    }
    const out = ctx.createMediaStreamDestination();
    tone.connect(loud).connect(out);
    tone.start();
    const [track] = out.stream.getAudioTracks();
    Object.defineProperty(track, 'label', { value: 'Secret microphone' });
    navigator.mediaDevices.getUserMedia = async () => out.stream;
    await Sound.openInput('');
    UI.recordFlame();
  });
  await page.waitForFunction(() => !UI.flameUi.sheet.hidden, null, { timeout: 60000 });
  await page.click('#flame button:text-is("Sound input")');
  const { sound, frames: noted } = await page.evaluate(() => Flame.result);
  check(
    sound.each.length === noted && Math.abs(sound.loudest + 20) < 1 && sound.quietest < -60,
    `${noted} frames of a microphone: loudest ${sound.loudest} dB, usual ${sound.usual}, quietest ${sound.quietest}`
  );
  check(
    sound.hits.beat >= 2 && sound.hits.bass >= 2 && sound.each.some((one) => one[3] > 60),
    `its beats, hits and bars: ${JSON.stringify(sound.hits)}`
  );
  check(
    (await page.locator('.flame-lane').count()) === 4 &&
      /A good level/.test(await page.textContent('.flame-says')) &&
      !(await page.isVisible('.flame-list')),
    `and the window shows them: ${await page.textContent('.flame-sums')}`
  );
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#flame .flame-export')]);
  const saved = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
  check(
    saved.flame.sound.each.length === noted &&
      /Saved/.test(await page.textContent('#flame .shortcut-foot')) &&
      (await page.isVisible('#flame')),
    `its Export saves the recording from there: ${await page.textContent('#flame .shortcut-foot')}`
  );
  if (shots) await page.screenshot({ path: path.join(shots, 'flame-sound.png') });
  check(
    !/secret/i.test(await page.evaluate(async () => JSON.stringify(await Diagnostics.report()))),
    "Export doesn't name the microphone"
  );
  await page.click('#flame button:text-is("App")');
  check(await page.isVisible('.flame-list'), 'and the graph is back with a click');
  await page.keyboard.press('Escape');
  await page.evaluate(() => Sound.closeInput());

  // ── stopped half way ──
  await page.evaluate(() => {
    Clock.play();
    UI.recordFlame();
  });
  await page.waitForTimeout(700);
  await page.evaluate(() => UI.flameUi.record.click());
  await page.waitForFunction(() => UI.flameUi.record.textContent === 'Record');
  const stopped = await page.evaluate(() => ({
    changed: window.changed(),
    playing: Clock.playing,
    frames: Flame.result.frames,
  }));
  check(
    !stopped.changed.length && stopped.playing && stopped.frames === noted,
    'stopped, all is put back, it plays on and the last recording stays'
  );

  // ── the Live view, with a stand-in for Chrome's timer: 4 ms a drawing, a frame late ──
  await page.evaluate(() => {
    const { gl } = Generators;
    const real = gl.getExtension.bind(gl);
    const asked = [];
    window.wrongTimer = 0;
    let open = false;
    const timer = {
      TIME_ELAPSED_EXT: 1,
      QUERY_RESULT_AVAILABLE_EXT: 2,
      QUERY_RESULT_EXT: 3,
      GPU_DISJOINT_EXT: gl.DITHER,
      createQueryEXT: () => ({ at: performance.now() }),
      beginQueryEXT: (_, query) => {
        if (open) window.wrongTimer++; // (two at once: WebGL refuses)
        open = true;
        asked.push(query);
      },
      endQueryEXT: () => (open = false),
      deleteQueryEXT: () => {},
      getQueryObjectEXT: (query, what) => (what === 2 ? performance.now() - query.at > 30 : 4e6),
    };
    gl.disable(gl.DITHER);
    gl.getExtension = (name) => (name === 'EXT_disjoint_timer_query' ? timer : real(name));
    Clock.pause();
    UI.setView('sources');
    UI.startLive('voxels');
    UI.liveStage.running = false;
    UI.recordFlame();
  });
  await page.waitForFunction(() => !UI.flameUi.sheet.hidden, null, { timeout: 60000 });
  const live = await page.evaluate(() => ({
    ...Flame.result,
    changed: window.changed(),
    running: UI.liveStage.running,
  }));
  if (shots) await page.screenshot({ path: path.join(shots, 'flame-live.png') });
  check(
    live.where === 'live' && !!under(live.tree, ['UI.liveTick', 'UI.drawLive']),
    `the Live view too: ${live.frames} frames`
  );
  const drawn4 = all(live.gpu.tree).find((one) => /^Generators\.paintNow/.test(one.name));
  check(
    live.gpu.timer && drawn4 && drawn4.ms >= 3.9,
    `Chrome's timer counts where it says more: ${drawn4 && drawn4.ms} ms`
  );
  check((await page.evaluate(() => window.wrongTimer)) === 0, 'never two timers at once');
  check(!live.changed.length && !live.running, 'put back, and held again');
  await page.keyboard.press('Escape');

  await page.waitForTimeout(4000);
  const frames = await page.evaluate(async () => {
    let count = 0;
    const ask = window.requestAnimationFrame;
    window.requestAnimationFrame = (fn) => ask((now) => (count++, fn(now)));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    window.requestAnimationFrame = ask;
    return count;
  });
  check(frames <= 6, `afterwards nothing asks for frames (${frames})`);

  check(!errors.length, `no errors ${errors.join('; ')}`);
  await browser.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
