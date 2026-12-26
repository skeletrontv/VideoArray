/* seek-test.js: the zoom-in map (genseek.js): its camera, its wide land, that nothing on it goes by the beats, and that any
 * moment can be drawn first. No clips.
 *
 * Run: node tools/seek-test.js
 */
'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

(async () => {
  let failed = 0;
  const check = (ok, what) => {
    console.log(`${ok ? '✓' : '✗'} ${what}`);
    if (!ok) failed++;
  };
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1400 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href + '#continue');
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);

  const got = await page.evaluate(async () => {
    const make = (settings) =>
      Generators.normalise([{ ...Generators.defaults(), ...GEN_LOOK_BASE, ...GEN_LOOKS.seek[1], seed: 5, vary: 'same', ...settings }])[0]; // prettier-ignore
    const settle = (gen) =>
      Generators.settle({ ...Project.data, generators: [{ ...gen, id: 'x' }], cells: [{ source: { kind: 'gen', id: 'x' } }] }); // prettier-ignore
    const screen = { w: 960, h: 540 };
    const shotAt = (gen, t) => {
      const state = Generators.state(gen, Project.data, t, { t, cell: null });
      return { state, ...GenShow.shot(gen, state, state.flow, screen, 'full') };
    };
    const out = { cameras: {}, pulses: {} };
    const ctx = new OffscreenCanvas(960, 540).getContext('2d', { willReadFrequently: true });
    const hashOf = (from) => {
      let hash = 0;
      for (const v of from.getImageData(0, 0, 960, 540).data) hash = (hash * 31 + v) >>> 0;
      return hash;
    };

    // its way: no jumps or jerks (in views), the target in sight from the lock on and in the middle once there
    // (and with a round over the land first and a turn while it is there)
    const round = { scout: 1, rounds: 1, zoom: 0.7 };
    for (const [land, name = land, more = {}] of [
      ['mountains'],
      ['islands'],
      ['montreal'],
      ['mountains', 'mountains, scan and turn', round],
      ['montreal', 'montreal, scan and turn', round],
    ]) {
      const gen = make({ land, camMix: 'same', camShake: 0, camSpeed: 0.2, ...more });
      await settle(gen);
      const when = shotAt(gen, 0).m.when;
      const worst = { step: 0, jerk: 0, outside: 0, lost: 0, off: 0, spun: 0, turn: 0, went: 0 };
      const places = new Set();
      let before = null;
      let speed = null;
      for (let i = 0; i < 120 * 16 * 6; i++) {
        const { m, land: on } = shotAt(gen, i / 120);
        const { x, y, span } = m.cam;
        const wrap = (v) => GenMaps.wrap(v, on);
        const [dx, dy] = [wrap(m.spot.x - x) / span, wrap(m.spot.y - y) / span];
        if (m.at >= when.lock && m.at < when.leave && (Math.abs(dx) > 0.87 || Math.abs(dy) > 0.49))
          worst.lost++;
        // (and in the middle from the moment the view goes in, till it is out again)
        if (m.at >= when.zoom) worst.off = Math.max(worst.off, Math.hypot(dx, dy));
        if (on.real) {
          const reach = [Math.min(0.5, (span * 16) / 18), span / 2];
          if (Math.min(x - reach[0], 1 - x - reach[0], y - reach[1], 1 - y - reach[1]) < -1e-6)
            worst.outside++;
        }
        places.add(m.spot.name);
        if (before) {
          // (a whole turn is none)
          const spun = m.cam.spin - before.spin;
          worst.spun = Math.max(worst.spun, Math.abs(Math.sin(spun / 2)));
          const now = [wrap(x - before.x) / span, wrap(y - before.y) / span, Math.log(span / before.span)];
          worst.step = Math.max(worst.step, Math.hypot(...now));
          // (a real place's edge stops it)
          if (speed && !on.real)
            worst.jerk = Math.max(worst.jerk, Math.hypot(...now.map((v, k) => v - speed[k])));
          speed = now;
        }
        worst.turn = Math.max(worst.turn, Math.abs(m.cam.spin));
        if (m.at < when.begin) worst.went = Math.max(worst.went, Math.hypot(dx, dy));
        before = { x, y, span, spin: m.cam.spin };
      }
      out.cameras[name] = { ...worst, places: places.size };
    }

    // nothing on it goes by the beats, whatever they do: the camera's place and the lines' weights the same as with a tempo
    // that never changes, and no lift, light or jolt
    const audio = { ...Project.data.audio };
    const { beats, grid, liveBeats, lastBeat, countAt } = Sound;
    const kept = { beats, grid, liveBeats, lastBeat, countAt };
    const times = Array.from({ length: 60 }, (_, i) => i * 0.7 + 0.25 * Math.sin(i * 5));
    Object.assign(Project.data.audio, { on: true, input: 'bpm', bpm: 55, downbeat: null });
    const kinds = {
      off: {},
      bpm: {},
      hits: { beats: () => times, grid: () => null },
      live: {
        liveBeats: () => true,
        countAt: () => null,
        lastBeat: (_, t) => ({ index: Sound.beatBefore(times, t), time: times[Sound.beatBefore(times, t)] }),
      },
    };
    const gen = make();
    const plain = make({ lift: 1, scan: 1, jolt: 1, strobe: 1 });
    for (const [kind, sound] of Object.entries(kinds)) {
      Object.assign(Sound, kept, sound);
      Project.data.audio.on = kind !== 'off';
      let worst = 0;
      const flows = [];
      for (let i = 0; i < 600; i++) {
        const { state, its, m } = shotAt(plain, 3 + i / 30);
        worst = Math.max(worst, state.uLift, state.punch, state.sweep + 1);
        worst = Math.max(
          worst,
          Math.abs(its.cam.span - m.cam.span),
          Math.abs(GenMaps.wrap(its.cam.x - m.cam.x))
        );
        flows.push(state.flow);
      }
      const each = (flows[599] - flows[0]) / 599;
      flows.forEach((flow, i) => (worst = Math.max(worst, Math.abs(flow - flows[0] - each * i))));
      out.pulses[kind] = worst;
    }
    Object.assign(Sound, kept);
    Project.data.audio = audio;

    // its land: twice as wide, as rough as the others; the others' as they were
    const wide = GenMaps.land(gen);
    const usual = GenMaps.land(make({ play: 'survey' }));
    out.land = { km: [GenMaps.km(wide), GenMaps.km(usual)], side: [wide.h.length, usual.h.length], peaks: [wide.peaks.length, usual.peaks.length] }; // prettier-ignore
    const other = make({ seed: 77 });
    for (let i = 0; !GenMaps.ready(other) && i < 100; i++) await new Promise((done) => setTimeout(done, 100));
    const made = GenMaps.make('mountains', 77, true);
    out.worker = GenMaps.lands.has('mountains|77|vast') && GenMaps.land(other).h.every((v, i) => v === made.h[i]); // prettier-ignore

    // the same picture whichever way the playhead comes to it, with nothing kept
    await settle(gen);
    const draw = (t) => {
      Generators.drawn = '';
      Generators.paint(ctx, { x: 0, y: 0, w: 960, h: 540 }, gen, Project.data, t, { t, cell: null });
      return hashOf(ctx);
    };
    const moments = [2.5, 5.4, 5.9, 6.35, 14.4, 15.1]; // (wide, in the grain, getting sharp, out of focus, there, going out)
    const first = moments.map(draw);
    for (const key of ['seeks', 'called', 'ground']) delete wide[key];
    const again = [...moments].reverse().map(draw).reverse();
    out.again = first.every((one, i) => one === again[i]);
    out.differ = new Set(first).size;

    // the camera's transitions: every move gets there and back without a jump at either end, in time at every length of cycle
    // and speed; every part of every kind draws; and between them the picture is as sharp as without
    const LEVELS = ['grain', 'rush', 'iris', 'light', 'soft', 'split'];
    const calm = ({ lens }) =>
      LEVELS.every((key) => !(lens[key] > 1e-3 && !(key === 'light' && lens[key] > 0.999)));
    out.moves = {};
    for (const camMove of Object.keys(CAM_MOVES)) {
      let ok = true;
      for (const pace of [1, 4])
        for (const camSpeed of [0, 1]) {
          const one = make({ pace, camMix: 'same', camMove, camSpeed, camShake: 1 });
          const { zoom, there, read, leave, home } = shotAt(one, 0).m.when;
          const at = (step) => shotAt(one, (step * pace) / 2).m;
          const e = 1e-4;
          const near = (a, b) => Math.abs(at(a).cam.span / at(b).cam.span - 1) < 0.02 && Math.hypot(GenMaps.wrap(at(a).cam.x - at(b).cam.x), GenMaps.wrap(at(a).cam.y - at(b).cam.y)) / at(a).cam.span < 0.02; // prettier-ignore
          ok &&=
            there < read && read < leave && home < 7.95 &&
            near(zoom - e, zoom + e) && near(there - e, there + e) && near(leave - e, leave + e) &&
            near(home - e, home + e) && near(8 - e, 8 + e) &&
            at(there + e).near > 0.999 && at(home + e).near < 0.001 &&
            [1, zoom - e, leave - e, 7.96].every((step) => calm(at(step))); // prettier-ignore
        }
      out.moves[camMove] = ok;
    }
    const names = (gen_) =>
      Array.from({ length: Object.keys(CAM_SHOTS).length }, (_, i) =>
        JSON.stringify(GenLens.pick(gen_, 5, i))
      );
    out.shots = names(gen).length;
    out.ready = new Set(names(gen)).size;
    // an aperture shuts all the way, and a triple zoom stops three times
    const shut = make({ camMix: 'same', camLight: 'iris' });
    const timed = shotAt(shut, 0).m.when;
    const during = (one, k) => shotAt(one, ((timed.zoom + (timed.there - timed.zoom) * k) * one.pace) / 2).m;
    out.shut = during(shut, 0.6).lens.iris;
    out.stops = [0.31, 0.64, 0.97].map((k) => GenLens.way('triple', k)[0].toFixed(3)).join(' ');
    out.held = [0.26, 0.6, 0.93].map((k) => GenLens.way('triple', k)[0].toFixed(3)).join(' ');
    out.any = new Set(names(make({ camMix: 'any' }))).size;
    out.same = new Set(names(make({ camMix: 'same' }))).size;
    const without = make({ camMix: 'any', camGrain: 0, camBlur: 0 });
    out.off = Array.from({ length: 200 }, (_, i) => shotAt(without, i / 5).m.lens).every((one) => !one.grain && !one.soft); // prettier-ignore

    await settle(gen);
    const pictures = new Set();
    let count = 0;
    for (const [key, list, when, more] of [
      ['camBreak', CAM_BREAKS, 0.5, {}],
      ['camFrom', CAM_FROM, 0.3, {}],
      ['camFocus', CAM_FOCUS, 2.6, { camBreak: 'none', camView: 'off' }],
      ['camLight', CAM_LIGHT, 0.3, { camBreak: 'none' }],
      ['camScan', CAM_SCANS, 0.6, { camBreak: 'none', camMove: 'cut' }],
    ])
      for (const value of Object.keys(list)) {
        const one = make({ camMix: 'same', camFocus: 'none', camLight: 'none', ...more, [key]: value });
        const cut = shotAt(one, 0).m.when;
        // (at two moments: a focus that slips only shows after, one at every move only during it)
        const seen = [when, 0.35].map((part) => {
          const t = (cut.zoom * one.pace + cut.into.move * part) / 2;
          Generators.drawn = '';
          Generators.paint(ctx, { x: 0, y: 0, w: 960, h: 540 }, one, Project.data, t, { t, cell: null });
          return hashOf(ctx);
        });
        pictures.add(`${key} ${seen}`);
        count++;
      }
    out.parts = [pictures.size, count];

    // as big a picture in fewer pixels (the preview's) is the same one: no further off than a sharp map is, whose thinnest
    // lines are a pixel wide in both
    const small = new OffscreenCanvas(480, 270).getContext('2d', { willReadFrequently: true });
    const shrunk = new OffscreenCanvas(480, 270).getContext('2d', { willReadFrequently: true });
    out.apart = [7.6, 5.4, 5.7, 5.9, 6.35].map((t) => {
      draw(t);
      shrunk.drawImage(ctx.canvas, 0, 0, 480, 270);
      Generators.drawn = '';
      small.setTransform(0.5, 0, 0, 0.5, 0, 0);
      Generators.paint(small, { x: 0, y: 0, w: 960, h: 540 }, gen, Project.data, t, { t, cell: null });
      const [a, b] = [small, shrunk].map((from) => from.getImageData(0, 0, 480, 270).data);
      // (in blocks of 30: whole areas, not single grains)
      const sums = new Map();
      a.forEach((v, i) => {
        const p = i >> 2;
        const key = Math.floor((p % 480) / 30) + 100 * Math.floor(p / 480 / 30);
        sums.set(key, (sums.get(key) || 0) + (v - b[i]) / 3600);
      });
      return Math.max(...[...sums.values()].map(Math.abs));
    });

    // its rows in the panel
    UI.setView('sources');
    UI.addLive();
    UI.applyLiveLook('seek');
    const ui = UI.liveUi;
    const shown = (node) => !node.closest('[hidden]');
    out.panel = {
      play: ui.play.value,
      own: [ui.closer, ui.callCount, ui.camMix, ui.camSpeed, ui.camView].every(shown),
      others: [ui.scroll, ui.pace, ui.display, ui.callSound, ui.moveFold, ui.hud].some(shown),
    };
    return out;
  });

  for (const [land, one] of Object.entries(got.cameras)) {
    const { step, jerk, outside, lost, off, places, spun, turn, went } = one;
    check(step < 0.08 && jerk < 0.006, `${land}: the view moves without a jump or a jerk (${step.toFixed(3)}, ${jerk.toFixed(4)})`); // prettier-ignore
    check(
      !outside && !lost && off < 1e-6,
      `${land}: the target is in sight from the lock on, and in the middle all through a zoom`
    );
    const turns = /turn/.test(land);
    check(
      spun < 0.03 && (turns ? turn > 6.2 && went > 0.6 : turn === 0 && went === 0),
      `${land}: ${turns ? 'a scan first and a whole turn there, without a jump' : 'no scan and no turn'} (${went.toFixed(2)}, ${turn.toFixed(2)}, ${spun.toFixed(3)})`
    );
    check(places === 6, `${land}: another target each time (${places} of 6)`);
  }
  for (const [kind, worst] of Object.entries(got.pulses))
    check(worst < 1e-6, `sound ${kind}: nothing goes by the beats (${worst.toExponential(1)})`);
  check(got.land.km[0] === 48 && got.land.km[1] === 24 && got.land.side[0] === 4 * got.land.side[1], 'its land is twice as wide as the other maps’'); // prettier-ignore
  check(
    got.land.peaks[0] > 2 * got.land.peaks[1],
    `…with more on it (${got.land.peaks.join(' / ')} summits)`
  );
  check(got.worker, 'the worker makes the same land');
  check(got.again && got.differ === 6, 'a moment looks the same whichever way the playhead comes to it');
  for (const [move, ok] of Object.entries(got.moves))
    check(ok, `move '${move}': there and back in time, with no jump at either end, sharp in between`);
  check(got.ready === got.shots && got.any > got.shots - 4 && got.same === 1, `each zoom another: ${got.ready} ready-made in a row, ${got.any} of ${got.shots} of any parts, ${got.same} with Same`); // prettier-ignore
  check(got.shut > 0.999, 'an aperture shuts all the way');
  check(got.stops === got.held && got.stops === '0.333 0.667 1.000', `a triple zoom stops at ${got.stops}`);
  check(got.parts[0] === got.parts[1], `every part makes a picture of its own (${got.parts.join(' of ')})`);
  check(got.off, 'without break-up and blur it stays whole and in focus');
  check(Math.max(...got.apart.slice(1)) < got.apart[0] + 1, `the preview’s smaller picture is as near in a zoom as a sharp one (${got.apart.map((v) => v.toFixed(1)).join(', ')})`); // prettier-ignore
  check(got.panel.play === 'seek' && got.panel.own && !got.panel.others, 'the panel shows its own rows');
  check(!errors.length, `no errors on the page ${errors.join(' / ')}`);
  await browser.close();
  if (failed) process.exit(1);
})();
