/* Checks the combined effects pass (js/combined.js, Preview → Effects: Combined) against the standard way: the same
 * picture for every effect it draws, the standard way for what it can't, never in the render, and the speed test.
 * No clips needed. Part of `npm test`.
 *
 *   node tools/combined-test.js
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

  const looks = await page.evaluate(() => {
    const [W, H] = [640, 360];
    const clip = (n) => {
      const canvas = new OffscreenCanvas(320, 180);
      const ctx = canvas.getContext('2d');
      const gradient = ctx.createLinearGradient(0, 0, 320, 180);
      gradient.addColorStop(0, `hsl(${n * 37}, 80%, 30%)`);
      gradient.addColorStop(1, `hsl(${n * 37 + 120}, 70%, 75%)`);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 320, 180);
      return canvas;
    };
    const clips = Array.from({ length: 8 }, (_, n) => clip(n));
    const context = () => {
      const ctx = new OffscreenCanvas(W, H).getContext('2d', { alpha: false });
      ctx.imageSmoothingQuality = 'low'; // the shader scales its textures as the canvas does at Quality Low
      return ctx;
    };
    const mosh = (p, more) => Object.assign(p.mosh, { on: true, trails: 0.6, chance: 0 }, more);
    const setups = {
      filters: (p) => {
        p.look.filter = 'amber';
        p.cells[1].filter = 'sepia';
        Object.assign(p.cells[2], { brightness: 1.3, contrast: 1.4, saturation: 0.4, hue: 80 });
        Object.assign(p, { gap: 8, background: '#204060' });
      },
      grain: (p) => (p.look.grain = 0.7),
      scanlines: (p) => (p.look.scanlines = 0.7),
      vhs: (p) => Object.assign(p.look, { vhs: 0.8, filter: 'hard' }),
      vignette: (p) => (p.frame.vignette = 0.8),
      trails: (p) => mosh(p),
      'trails (screen)': (p) => mosh(p, { trailBlend: 'screen' }),
      'trails (difference)': (p) => mosh(p, { trailBlend: 'difference' }),
      everything: (p) => {
        Object.assign(p.look, { filter: 'red', vhs: 0.5, grain: 0.5, scanlines: 0.4, dust: 0.5 });
        Object.assign(p.frame, { vignette: 0.5, border: 'line', timecode: true });
        p.cells[0].effects = 'off';
        p.cells[3].mosh = 'off';
        mosh(p);
      },
      'Mosh events': (p) => (mosh(p, { chance: 1, every: 0.1 }), (p.look.grain = 0.3)),
      'logos under the Look': (p) => (
        Object.assign(p.logos, { on: true, layer: 'under' }), (p.look.vhs = 0.3)
      ),
    };
    const out = {};
    for (const [name, set] of Object.entries(setups)) {
      const p = Project.normalise({});
      Object.assign(p, { width: W, height: H, cols: 2, rows: 2 });
      Project.resizeCells(p);
      p.look.seed = 5;
      set(p);
      const layout = Layout.compute(p);
      const [base, one, two] = [context(), context(), context()];
      const [a, b] = [Mosh.state(), Mosh.state()];
      let sum = 0;
      let changed = 0; // how much the effects do at all
      Combined.stop();
      const drawn = Combined.drawn;
      for (let f = 0; f < 6; f++) {
        const layers = (i) => [
          { width: 320, height: 180, id: i, paint: (ctx, ...r) => ctx.drawImage(clips[(i + f) % 8], ...r) },
        ];
        const cells = Compositor.cells(base, p, layout, layers, true, f / 30);
        Compositor.finish(one, cells, 1, p, layout, f / 30, a);
        Compositor.combined = Combined;
        Compositor.finish(two, cells, 1, p, layout, f / 30, b);
        Compositor.combined = null;
        const [x, y, z] = [one, two, base].map((ctx) => ctx.getImageData(0, 0, W, H).data);
        for (let i = 0; i < x.length; i++) {
          sum += Math.abs(x[i] - y[i]);
          changed += Math.abs(x[i] - z[i]);
        }
      }
      const values = W * H * 4 * 6;
      out[name] = {
        apart: sum / values,
        changed: changed / values,
        drawn: Combined.drawn - drawn,
        why: Combined.why,
      };
    }
    return out;
  });
  for (const [name, { apart, changed, drawn, why }] of Object.entries(looks)) {
    const numbers = `${apart.toFixed(2)} levels apart, of ${changed.toFixed(1)} the effects change`;
    if (['Mosh events', 'logos under the Look'].includes(name))
      check(drawn === 0 && why === name && apart === 0, `${name}: drawn the standard way`);
    else check(drawn === 6 && apart < 1.5 && changed > apart * 3, `${name}: the same picture (${numbers})`);
  }

  // in the preview: the setting, the speed test, and letting go of the memory
  const preview = await page.evaluate(async () => {
    Object.assign(Project.data.look, { vhs: 0.5, grain: 0.5, filter: 'hard' });
    Project.data.cells.forEach((cell) => (cell.brightness = 1.2));
    Project.changed('look');
    const out = {};
    const draws = () => {
      const from = Combined.drawn;
      Preview.draw();
      return Combined.drawn - from;
    };
    out.standard = draws();
    Preview.setSetting('effects', 'combined');
    out.combined = draws();
    out.outside = Compositor.combined; // what a render draws with
    out.saved = JSON.parse(localStorage.getItem(Preview.SETTINGS_KEY)).effects;
    Preview.setSetting('effects', 'standard');
    Clock.seek(1.5);
    let done = 0;
    out.result = await Preview.compareEffects((share) => (done = share), 0.4);
    Object.assign(out, { done, time: Clock.time, playing: Clock.playing, setting: Preview.settings.effects });
    // a picture it can't draw says so
    Object.assign(Project.data.mosh, { on: true, chance: 1 });
    Project.changed('mosh');
    out.cant = (await Preview.compareEffects(undefined, 0.2)).why;
    Combined.release(-1e9);
    out.gone = Combined.gl === null;
    Project.data.mosh.on = false;
    Preview.setSetting('effects', 'combined');
    await new Promise((resolve) => setTimeout(resolve, 200)); // (its context is lost by now)
    out.back = draws();
    return out;
  });
  check(preview.standard === 0 && preview.combined === 1, 'the preview uses it only with Effects: Combined');
  check(
    preview.outside === null && preview.saved === 'combined',
    'never outside the preview; the choice is saved'
  );
  const { result } = preview;
  check(
    result && !result.why && result.standard.fps > 0 && result.combined.fps > 0 && preview.done > 0.9,
    `Compare speed times both (${JSON.stringify(result)})`
  );
  check(
    preview.time === 1.5 && !preview.playing && preview.setting === 'standard',
    'and puts the time, the pause and the setting back'
  );
  check(preview.cant === 'Mosh events', `it says what it can't draw (${preview.cant})`);
  check(preview.gone && preview.back === 1, 'its graphics memory can go, and comes back');
  check(!errors.length, `no page errors ${errors.join('; ')}`);

  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall combined checks passed');
  process.exit(failed ? 1 : 0);
})();
