/* fourthree-test.js: the play bar's 4:3 mode button (Scenes.setFourThree). No clips.
 *
 *   node tools/fourthree-test.js
 *
 * One click puts every scene in 4:3 mode, one with a grid of its own and cells that said otherwise too, in Scenes, in the
 * Sequencer, for a live source that goes out by itself, and in the render; the next takes it off, one undo step each. The
 * button says when only some of it is on. An opened project keeps exactly what it had. Nothing changes during a render.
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
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (error) => check('no errors on the page', false, String(error.stack)));
  await page.goto(`file://${path.join(__dirname, '..', 'index.html')}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveUi && Project.data);

  // scenes A, B (a grid of its own) and C (cells of their own mind), in the sequence for 2 s each
  await page.evaluate(() => {
    const P = Project.data;
    P.generators = Generators.normalise([
      { ...Generators.defaults(), style: 'lines', id: 'g', name: 'Lines', seed: 4 },
    ]);
    Object.assign(P, { width: 640, height: 360, cols: 2, rows: 2, exportDuration: 6, fps: 10 });
    P.cells = Array.from({ length: 4 }, () => ({ ...newCell(), source: { kind: 'gen', id: 'g' } }));
    const scene = (id, change) => {
      const data = Scenes.snapshot(P);
      change(data);
      return { id, name: id, data };
    };
    P.scenes = [
      scene('A', () => {}),
      scene('B', (data) => (data.ownGrid = true)),
      scene('C', (data) => {
        data.cells[0].fourThree = 'on';
        data.cells[1].fourThree = 'off';
      }),
    ];
    P.openScene = 'A';
    P.composition = Scenes.composition(P);
    P.timeline.bars = P.scenes.map(({ id }, n) => ({
      id: `b${n}`,
      kind: 'scene',
      scene: id,
      layer: 0,
      start: n * 2,
      length: 2,
    }));
    Project.replace(JSON.parse(JSON.stringify(P)));

    // how many cells are in 4:3 mode → open scene, each scene as the sequence plays it, the live source by itself
    const count = (project) => project.cells.filter((cell) => Compositor.fourThreeOn(cell, project)).length;
    window.now = () => {
      const data = Project.data;
      const playing = { ...data, timeline: { ...data.timeline, on: true } };
      const alone = Program.make({ ...data, program: { ...data.program, from: 'live', live: 'g' } });
      const scenes = [1, 3, 5].map((time) => count(Scenes.at(playing, time)));
      const button = $('#four-three');
      return [
        count(data),
        ...scenes,
        count(alone),
        button.getAttribute('aria-pressed'),
        button.classList.contains('part') ? 'part' : button.classList.contains('on') ? 'on' : 'off',
      ].join();
    };
  });
  const now = () => page.evaluate(() => window.now());
  const click = async () => {
    await page.click('#four-three');
    return now();
  };

  const MIXED = '0,0,0,1,0,mixed,part';
  const ON = '4,4,4,4,1,true,on';
  const OFF = '0,0,0,0,0,false,off';
  let at = await now();
  check('an opened project keeps what it had, and the button says some of it is on', at === MIXED, at);
  at = await click();
  check('a click puts everything in 4:3 mode', at === ON, at);
  const ink = await page.evaluate(() => {
    const { color, backgroundColor } = getComputedStyle($('#four-three'));
    return [color, backgroundColor, $('#four-three').matches(':hover')];
  });
  check('its words can be read with the pointer still on it', ink[2] && ink[0] !== ink[1], ink);
  at = await page.evaluate(() => {
    Project.data = Project.normalise(JSON.parse(JSON.stringify(Project.data)));
    return window.now();
  });
  check('saved and opened, it still is', at === ON, at);
  at = await click();
  check('the next takes everything out of it', at === OFF, at);
  await page.evaluate(() => Project.undo());
  at = await now();
  check('undo takes back one click', at === ON, at);
  await page.evaluate(() => Project.undo());
  at = await now();
  check('and the other, with what the cells had', at === MIXED, at);

  // the open scene has the grid of its own: the shared setting follows as well
  at = await page.evaluate(() => {
    UI.openScene(Project.data.scenes[1]);
    UI.toggleFourThree();
    return window.now();
  });
  check('the same from a scene with a grid of its own', at === ON, at);
  at = await page.evaluate(() => {
    UI.openScene(Project.data.scenes[0]);
    return window.now();
  });
  check('and it stays as another scene opens', at === ON, at);

  // Composition's check box is the shared setting; a scene of its own mind makes it "some"
  at = await page.evaluate(() => {
    UI.compositionUi.fourThree.click();
    return window.now();
  });
  check("Composition's 4:3 mode leaves the scene with its own grid alone", at === '0,0,4,0,0,mixed,part', at);

  /* ── a picture over several screens: the same on and off, and the app says why ── */
  const wall = await page.evaluate(() => {
    const P = Project.data;
    const kept = JSON.stringify(P);
    P.wall = { ...P.wall, ...Wall.plan('row4', 4, { fourThree: true }) };
    const click = (groups) => {
      P.cells.forEach((cell, i) => (cell.matrix = groups[i] || ''));
      Project.changed('cells', { apart: true });
      UI.toggleFourThree();
      return $('#project-status').textContent;
    };
    const says = [click('AAAA'), click('AA'), click('')];
    Project.data = Project.normalise(JSON.parse(kept));
    Project.changed('all');
    return says;
  });
  check('it says when the scene on screen looks the same', /This scene looks the same/.test(wall[0]), wall);
  check('or part of it, and else nothing', /^4:3 mode is .*Pictures over/.test(wall[1]) && !wall[2], wall);

  /* ── the render, and during one ── */
  const pictures = await page.evaluate(async () => {
    const P = Project.data;
    P.timeline.on = true;
    const render = async () => {
      const made = [];
      const output = {
        start: (project, canvas) => (output.canvas = canvas),
        add: (number) => {
          if (number % 20 !== 10) return;
          const copy = new OffscreenCanvas(P.width, P.height).getContext('2d');
          copy.drawImage(output.canvas, 0, 0);
          made.push(copy.getImageData(0, 0, P.width, P.height).data);
        },
        finish: () => '',
        abort() {},
      };
      await Exporter.render(Project.data, output, () => {});
      return made;
    };
    const apart = (a, b) => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;
    Scenes.setFourThree(P, false);
    Project.changed('look', { apart: true });
    const off = await render();
    const before = window.now();
    Exporter.running = true;
    UI.toggleFourThree();
    Exporter.running = false;
    const kept = window.now() === before;
    UI.toggleFourThree();
    const on = await render();
    return { far: off.map((one, n) => Math.round(apart(one, on[n]) * 100) / 100), kept };
  });
  check('every scene is rendered in it', pictures.far.length === 3 && pictures.far.every((far) => far > 0.3), pictures); // prettier-ignore
  check('nothing changes while a render runs', pictures.kept, pictures);

  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
