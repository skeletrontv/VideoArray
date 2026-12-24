/* Checks what the colour filter colours (look.filterOn, cell.filterOn; Effects.colours): clips, transitions, wall clips
 * or everything on the cell, at Quality High and Low. Black & white over strongly coloured pictures: a part is
 * coloured by the filter when it comes out grey. No clips needed. Part of `npm test`.
 *
 *   node tools/colours-test.js
 */
const { chromium } = require('playwright');
const path = require('path');

const root = path.join(__dirname, '..');
let failed = 0;
const check = (ok, name) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed++;
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.evaluate(() => {
    const [W, H] = [640, 360];
    const flat = (colour) => {
      const canvas = new OffscreenCanvas(320, 180);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, 320, 180);
      return canvas;
    };
    const pictures = { red: flat('#d03020'), blue: flat('#2040e0'), green: flat('#20c040') };
    const layer = (name, more = {}) => ({
      width: 320,
      height: 180,
      alpha: 1,
      id: name,
      paint: (ctx, ...r) => ctx.drawImage(pictures[name], ...r),
      ...more,
    });
    // one frame of a 2×2 grid, cell 0 showing `layers` → the colour at a place in a cell (0–1 each way)
    window.shoot = ({ set, layers, quality = 'high', scale = 1 }) => {
      const p = Project.normalise({});
      Object.assign(p, { width: W, height: H, cols: 2, rows: 2 });
      Project.resizeCells(p);
      p.look.filter = 'bw';
      set(p);
      const layout = Layout.compute(p);
      const context = () => {
        const ctx = new OffscreenCanvas(W * scale, H * scale).getContext('2d', { alpha: false });
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        return ctx;
      };
      const [base, out] = [context(), context()];
      Compositor.quality = quality;
      const cells = Compositor.cells(base, p, layout, (i) => layers(layer, i), true, 1);
      Compositor.finish(out, cells, scale, p, layout, 1, Mosh.state());
      Compositor.quality = 'high';
      return (index, x = 0.5, y = 0.5) => {
        const { x: left, y: top, w, h } = layout.rects[index];
        const at = [(left + w * x) * scale, (top + h * y) * scale].map(Math.floor);
        return [...out.getImageData(...at, 1, 1).data].slice(0, 3);
      };
    };
    window.grey = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) < 6;
  });

  for (const quality of ['high', 'low']) {
    const got = await page.evaluate((quality) => {
      const on = (parts, more) => (p) => {
        p.look.filterOn = parts;
        if (more) more(p);
      };
      const both = (parts, layers, more, scale) => shoot({ set: on(parts, more), layers, quality, scale });
      const clip = (l) => [l('red')];
      const alone = (l) => [l('green', { transition: true })]; // a transition clip playing alone
      const over = (l) => [l('red'), l('green', { transition: true, overlay: true, blend: 'crossfade' })];
      const mixed = (l) => [l('red'), l('blue', { alpha: 0.5, blend: 'pixelate' })]; // a glitch transition
      const out = {};
      const each = (name, layers, more, at = [0]) => {
        out[name] = ['clips', 'transitions', 'clips+transitions+wall', 'all', ''].map((parts) =>
          grey(both(parts, layers, more)(...at)) ? 1 : 0
        );
      };
      each('clip', clip);
      each('alone', alone);
      each('over', over);
      each('mixed', mixed);
      const border = (p) => Object.assign(p.frame, { border: 'thirds', colour: '#ff0000' });
      each('border', clip, border, [0, 1 / 3, 0.5]);
      // a tint on one part of a mix: only its own layer is tinted
      const tinted = both(
        'clips',
        (l) => [l('red'), l('green', { transition: true, alpha: 0.5 })],
        (p) => {
          p.look.filter = 'red';
        }
      )(0);
      out.tint = tinted;
      // a cell of its own: everything, over a Look with clips only
      const own = both('clips', clip, (p) => (border(p), (p.cells[1].filterOn = 'all')));
      out.own = [grey(own(0, 1 / 3, 0.5)), grey(own(1, 1 / 3, 0.5))].map(Number);
      const small = both('all', clip, (p) => ((p.look.filter = 'red'), (p.gap = 0)), 0.61);
      out.small = [small(0), small(3)];
      // adjustments stay on all of it, whatever the filter colours
      const plain = both('', clip, (p) => (p.cells[0].brightness = 0.5));
      out.bright = plain(0)[0];
      // a matrix group: a wall clip over both cells' own pictures
      const wall = (p) => {
        p.wall.screens = [0, 1].map((cell) => ({
          ...{ id: `s${cell}`, label: '', cell, x: 0.1 + cell * 0.4, y: 0.3, w: 0.3, h: 0.3, rotate: 0 },
        }));
        p.cells[0].matrix = p.cells[1].matrix = 'A';
        p.wallClips = ['w'];
      };
      const spread = (l, i) => (i === 0 ? [l('red', { wall: true })] : [l('blue')]);
      const walls = ['clips', 'wall', 'clips+transitions+wall', 'all'].map((parts) => {
        const at = both(parts, spread, wall);
        return [at(0), at(1), at(2)].map((v) => (grey(v) ? 1 : 0)).join('');
      });
      out.walls = walls;
      return out;
    }, quality);
    const is = (list, wanted) => list.join('') === wanted;
    const name = `Quality ${quality}: `;
    check(is(got.clip, '10110'), `${name}a clip is coloured by Clips and Everything (${got.clip})`);
    check(is(got.alone, '01110'), `${name}a transition clip by Transitions and Everything (${got.alone})`);
    check(is(got.over, '01110'), `${name}and so when it plays over a clip (${got.over})`);
    check(is(got.mixed, '11110'), `${name}a glitch transition by either (${got.mixed})`);
    check(is(got.border, '00010'), `${name}the Frame by Everything only (${got.border})`);
    check(got.tint[1] > 60 && got.tint[0] > 20, `${name}a tint keeps to its own layer (${got.tint})`);
    check(got.own.join() === '0,1', `${name}a cell can have its own (${got.own})`);
    check(
      got.small.every(([r, g, b]) => r > 3 * g && r > 3 * b),
      `${name}Everything at the preview's size (${got.small.join(' / ')})`
    );
    check(
      Math.abs(got.bright - 104) < 4,
      `${name}brightness still works with nothing coloured (${got.bright})`
    );
    check(got.walls.join() === '001,110,111,111', `${name}wall clips have their own tick (${got.walls})`);
  }

  // the panels, and what the schedule says a transition clip is
  const ui = await page.evaluate(() => {
    const { filterOn } = UI.lookUi;
    const out = { start: Project.data.look.filterOn };
    const pick = (box) => box.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    pick(filterOn.transitions);
    out.one = Project.data.look.filterOn;
    pick(filterOn.all);
    out.all = [
      Project.data.look.filterOn,
      Effects.colours(newCell(), Project.data).clips,
      filterOn.clips.disabled,
    ];
    pick(filterOn.all);
    out.back = Project.data.look.filterOn;
    const segment = { index: 1, overlayClip: { id: 'x', duration: 2 } };
    out.marked = Schedule.overlayLayer(segment, 0.5, Project.data.swaps).transition;
    // an older project has no filterOn: as before
    const old = Project.normalise({ look: { filter: 'red' }, cells: [{ source: null }] });
    out.old = [old.look.filterOn, old.cells[0].filterOn];
    return out;
  });
  check(ui.start === 'clips+transitions+wall' && ui.one === 'clips+wall', 'the Look panel sets it');
  check(
    ui.all.join() === 'clips+wall+all,false,true' && ui.back === 'clips+wall',
    'Everything keeps the other ticks'
  );
  check(ui.marked === true, 'transition clips are marked');
  check(ui.old.join() === 'clips+transitions+wall,auto', 'older projects look as they did');
  check(!errors.length, `no page errors ${errors.join('; ')}`);

  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall colours checks passed');
  process.exit(failed ? 1 : 0);
})();
