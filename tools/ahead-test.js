/* Ahead test: what live sources about to come on need is made before they do (js/ahead.js): a statue's blocks by a worker, a
 * wireframe city and the numbers of its map a little a frame; all of it the same as made on the spot; a jump is caught
 * up with; nothing is drawn or left switched on by it. No clips. (Picture slices: slices-test.js)
 *
 * node tools/ahead-test.js (npm test runs it)
 */
const { chromium } = require('playwright');
const path = require('path');

let failed = 0;
const check = (ok, what, more) => {
  console.log(`${ok ? 'ok ' : 'NOT OK'} ${what}`);
  if (!ok) {
    failed++;
    if (more !== undefined) console.log('      ', JSON.stringify(more).slice(0, 1200));
  }
};

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '#continue');
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);

  /* two scenes: nothing for 20 s, then a statue in blocks and a wireframe city */
  const out = await page.evaluate(async () => {
    const recipe = (more) =>
      Generators.normalise([{ ...Generators.defaults(), ...GEN_LOOK_BASE, seed: 77, ...more }])[0];
    const statue = recipe({ id: 's', style: 'statues', statue: 'satan', partA: 'blocks', partB: 'none' });
    const city = recipe({ id: 'c', style: 'maps', play: 'city', land: 'oldmontreal', pattern: 'contour', lettering: 'full' }); // prettier-ignore
    const project = structuredClone(Project.data);
    project.generators = [statue, city];
    project.cells.forEach((cell, i) => (cell.seed = 1 + i));
    Object.assign(project.audio, { on: true, input: 'bpm', bpm: 120 });
    // (what is on screen by the time, instead of a sequence)
    const { at } = Scenes;
    const on = structuredClone(project);
    on.cells[0].source = { kind: 'gen', id: 's' };
    on.cells[1].source = { kind: 'gen', id: 'c' };
    Scenes.at = (_, time) => (time >= 20 ? on : project);
    project.exportDuration = on.exportDuration = 100;
    const calls = {};
    const watched = [
      [Statues, 'blocks'],
      [GenCity, 'make'],
      [GenTraffic, 'inside'],
      [Generators, 'paintNow'],
    ];
    const were = watched.map(([of, name]) => of[name]);
    watched.forEach(([of, name], i) => {
      calls[name] = 0;
      const stand = function (...args) {
        calls[name]++;
        return were[i].apply(this, args);
      };
      stand.toString = () => were[i].toString();
      of[name] = stand;
    });
    const { live } = Cameras;
    const out = {};
    const frame = () => new Promise((done) => setTimeout(done, 1));
    try {
      Cameras.live = true;
      Ahead.reached = -1;
      for (let time = 0; time < 4; time += 1 / 30) Ahead.getReady(project, { time }, 0.5);
      out.early = Statues.scans.size + Ahead.waiting.size;
      // a jump to shortly before: the steps in between are looked at one a frame
      let time = 12;
      for (
        const until = performance.now() + 20000;
        performance.now() < until;
        time = Math.min(19.9, time + 1 / 30)
      ) {
        Ahead.getReady(project, { time }, 0.5);
        await frame();
        const looked = Ahead.reached + Ahead.EVERY > time + Ahead.LEAD;
        if (time === 19.9 && looked && Statues.made.size && !Statues.asked.size && !Ahead.waiting.size) break;
      }
      out.ahead = { ...calls };
      out.made = [...Statues.made.keys()];
      // the worker's are the page's
      const [key] = out.made;
      const mine = were[0].call(Statues, ...key.split(' ').map((v, i) => (i ? +v : v)));
      out.same = mine.length > 7000 && mine.length === Statues.made.get(key).length && mine.every((v, i) => v === Statues.made.get(key)[i]); // prettier-ignore
      // and then they come on
      for (const name in calls) calls[name] = 0;
      const ctx = new OffscreenCanvas(480, 270).getContext('2d');
      const draw = (at) => {
        Generators.drawn = '';
        ctx.setTransform(0.25, 0, 0, 0.25, 0, 0);
        Compositor.cells(ctx, on, Layout.compute(on), () => [], true, at);
        return ctx.getImageData(0, 0, 480, 270).data.join();
      };
      await Generators.settle(on);
      Cameras.live = false; // (as a render: it waits for the shaders)
      // (as big as it will get: a picture out of a bigger canvas is smoothed a little differently)
      Generators.fit(Generators.gl.canvas, 480, 270);
      const warm = [20, 22, 24].map(draw);
      out.drawing = { ...calls };
      // the same picture with nothing made before
      Statues.made.clear();
      GenStatues.kept.things.clear();
      const land = GenMaps.land(city);
      land.cities = land.areasRead = undefined;
      out.pictures = [20, 22, 24].map(draw).map((one, i) => one === warm[i]);
      out.planning = Ahead.planning;
      // nothing to get ready: nothing kept
      Ahead.getReady({ ...project, generators: [] }, { time: 1 }, 0.5);
      out.left = Ahead.waiting.size + GenSlices.jobs.size;
    } finally {
      Cameras.live = live;
      Scenes.at = at;
      watched.forEach(([of, name], i) => (of[name] = were[i]));
    }
    return out;
  });
  check(out.early === 0, 'nothing is made for what is further off', out);
  check(
    out.made.length === 1 && out.ahead.blocks === 0 && out.same,
    "a worker makes the statue's blocks, the same as the page does",
    out
  );
  check(out.ahead.make > 0 && out.ahead.inside > 0 && !out.ahead.paintNow, 'the city is made, nothing drawn', out); // prettier-ignore
  check(!out.drawing.blocks && !out.drawing.make && !out.drawing.inside && out.drawing.paintNow > 0, 'as they come on, nothing is left to make', out.drawing); // prettier-ignore
  check(out.pictures.every(Boolean), 'the pictures are the same as without', out.pictures);
  check(!out.planning && out.left === 0, 'nothing stays switched on', out);
  check(!errors.length, 'no errors', errors);
  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nahead fine');
  process.exit(failed ? 1 : 0);
})();
