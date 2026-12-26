/* borders-test.js: when the borders show (borders.js), and the grid the countdown's midnight scene plays on, no clips.
 *
 *   node tools/borders-test.js
 *
 * A border comes, stays, goes, and leaves the screens free; there is never more than one; a glitch comes on hits, one screen
 * after another, till all have it; a strobe never flashes more than three times a second, at any tempo; the same moment is the same
 * whatever was asked before; the Outline's short visits (`brief`) never last longer than they say; whole visits fit a seamless loop; Show now is the preview's alone. The panel sets it all, and
 * the countdown at midnight leaves the composition as it is.
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (ok, name, more = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || more === '' ? '' : ` (${JSON.stringify(more)})`}`);
};

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (error) => check(false, 'no errors on the page', String(error)));
  await page.goto(`file://${path.join(__dirname, '..', 'index.html')}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.bordersUi && Project.data);

  await page.evaluate(() => {
    window.make = (choice, borders = {}, bpm = 0, more = {}) => {
      const project = Project.normalise({ ...Project.defaults(), ...more });
      project.wall = Wall.normalise(Wall.plan('tvs', 16, Wall.PLANS.tvs[2]));
      Borders.choose(project, choice);
      Object.assign(
        project.borders,
        { seed: 5, stay: 10, rest: 20, way: 'glitch', on: 'beat', brief: false },
        borders
      );
      if (bpm) Object.assign(project.audio, { on: true, input: 'bpm', bpm });
      return project;
    };
    // each screen at a moment: 0 dark, 1 there, 2 breaking up, or its light
    window.seen = (project, time) => {
      const layout = Layout.compute(project);
      const now = Borders.now(project, layout, time);
      return Borders.cells(project, layout).map((cell) => {
        if (!now) return 0;
        const { light, broken } = now.screen(cell);
        return broken === null ? light : 2;
      });
    };
  });

  const visits = await page.evaluate(() => {
    const out = {};
    const quiet = make('gothic');
    const run = (project, to, step = 0.05) =>
      Array.from({ length: Math.round(to / step) }, (_, i) => seen(project, i * step));
    const all = run(quiet, 400);
    const share = (test) => all.filter(test).length / all.length;
    out.full = share((s) => s.every((v) => v === 1));
    out.none = share((s) => s.every((v) => v === 0));
    // while it comes: more and more screens, not in the order they hang in, till all have it
    const coming = run(quiet, 5).map((s) => s.filter((v) => v > 0).length);
    out.grows = coming.every((v, i) => !i || v >= coming[i - 1]) && coming.at(-1) === 7;
    const firsts = [0, 1, 2, 3, 4, 5].map((n) => {
      const start = Array.from({ length: 800 }, (_, i) => n * 40 + i * 0.05).find((t) => seen(quiet, t).some((v) => v > 0)); // prettier-ignore
      return seen(quiet, start).findIndex((v) => v > 0);
    });
    out.firsts = new Set(firsts).size;
    // on the beat: at 60 BPM a screen starts to break up on a whole second, or has waited as long as it may
    const beat = make('gothic', {}, 60);
    let last = seen(beat, 0);
    out.starts = [];
    for (let t = 0.01; t < 5; t += 0.01) {
      const now = seen(beat, t);
      now.forEach((v, i) => v === 2 && last[i] === 0 && out.starts.push(Math.round(t * 100) / 100));
      last = now;
    }
    // jumping about changes nothing
    const times = [3.1, 250.2, 16.4, 0.4, 121.7];
    const once = times.map((t) => seen(beat, t).join());
    out.same = times
      .reverse()
      .every((t) => seen(beat, t).join() === once[times.length - 1 - times.indexOf(t)]);
    out.always = run(make('gothic', { comes: false }), 60, 0.5).every((s) => s.every((v) => v === 1));
    return out;
  });
  check(
    visits.full > 0.15 && visits.none > 0.3,
    'a border stays for a while, and then there is none',
    visits
  );
  check(visits.grows, 'it comes on one screen after another, till all have it', visits);
  check(visits.firsts > 2, 'starting on another screen each time', visits.firsts);
  check(visits.starts.length === 7 && visits.starts.filter((t) => Math.abs(t - Math.round(t)) < 0.02).length >= 4, 'on the hits', visits.starts); // prettier-ignore
  check(visits.same, 'the same moment is the same after any jump');
  check(visits.always, 'Comes and goes off: always there');

  const ways = await page.evaluate(() => {
    const out = { rates: {}, safe: true };
    const layout = Layout.compute(make('edge'));
    for (const bpm of [0, 40, 60, 90, 120, 128, 174, 181, 200, 300]) {
      const project = make('edge', { way: 'strobe' }, bpm);
      const onsets = [];
      let was = 0;
      for (let t = 0; t < 45; t += 0.005) {
        const [light] = seen(project, t);
        if (light > 0 && !was) onsets.push(t);
        was = light;
      }
      out.rates[bpm] = Borders.rate(project);
      if (onsets.some((t, i) => i >= 3 && t - onsets[i - 3] < 0.985)) out.safe = false;
      out.flashes = onsets.length;
    }
    const fade = make('edge', { way: 'fade' }, 120);
    const lights = Array.from({ length: 600 }, (_, i) => seen(fade, i * 0.01));
    out.together = lights.every((s) => s.every((v) => v === s[0]));
    out.between = lights.filter(([v]) => v > 0.05 && v < 0.95).length;
    out.pulses = lights.some(([v], i) => i && v < lights[i - 1][0] - 0.001);
    const mix = make('edge', { way: 'mix' });
    out.mix = [0, 1, 2].map((n) => Borders.wayOf(mix.borders, n)).sort();
    // one at a time, a visit each
    const turns = make('turns');
    const kinds = Array.from({ length: 1600 }, (_, i) => Borders.now(turns, layout, i * 0.1)).map((now) => now && now.kind); // prettier-ignore
    out.turns = kinds.filter((kind, i) => kind && kind !== kinds[i - 1]).join();
    // a seamless loop, short and long
    out.loops = [6, 47, 300].every((exportDuration) => {
      const project = make('gothic', {}, 0, { exportDuration, loop: { on: true, blend: 1 } });
      const ends = [0, exportDuration - 0.001, exportDuration].map((t) => seen(project, t).join());
      const some = Array.from({ length: 200 }, (_, i) => seen(project, (i * exportDuration) / 200));
      return ends.every((s) => s === '0,0,0,0,0,0,0') && some.some((s) => s.every((v) => v === 1));
    });
    return out;
  });
  check(ways.safe && Object.values(ways.rates).every((r) => r > 0 && r <= 3.0001), 'a strobe flashes three times a second at most, at any tempo', ways); // prettier-ignore
  check(ways.rates[120] === 2 && ways.flashes > 4, 'in time with the music', ways);
  check(ways.together && ways.between > 50 && ways.pulses, 'a fade is on all of them together, brighter on the hits', ways); // prettier-ignore
  check(ways.mix.join() === 'fade,glitch,strobe', 'Mix: each way in turn', ways.mix);
  check(ways.turns === 'gothic,edge,gothic,edge', 'both: one at a time, a visit each', ways.turns);
  check(ways.loops, 'whole visits fit in a seamless loop', ways);

  const brief = await page.evaluate(() => {
    const out = {};
    const layout = Layout.compute(make('turns'));
    // how long each visit is there, and the seconds between two, over half an hour
    const list = (project, to = 1800) => {
      const visits = [];
      for (let t = 0; t < to; t += 0.05) {
        const now = Borders.now(project, layout, t);
        const there = now && Borders.cells(project, layout).some((cell) => now.screen(cell).light > 0);
        const last = visits.at(-1);
        if (there && last && last.n === now.n) last.end = t;
        else if (there) visits.push({ n: now.n, kind: now.kind, start: t, end: t });
      }
      return visits;
    };
    const most = (visits, kind) =>
      Math.max(...visits.filter((v) => v.kind === kind).map((v) => v.end - v.start));
    const mine = { brief: true, stay: 10, rest: 12, lasts: 5, pause: 8, times: 3, way: 'mix' };
    const turns = make('turns', mine, 128);
    const visits = list(turns);
    out.kinds = visits
      .slice(0, 8)
      .map((v) => v.kind[0])
      .join('');
    out.most = [most(visits, 'gothic'), most(visits, 'edge')];
    out.often = visits.filter((v) => v.kind === 'edge').length;
    out.gaps = Math.min(...visits.slice(1).map((v, i) => v.start - visits[i].end));
    out.nth = visits.filter((v) => v.kind === 'edge').every((v, i) => Borders.nth(turns, v.n) === i);
    const alone = list(make('edge', mine), 300);
    out.alone = [alone.length, most(alone, 'edge')];
    // in a loop none gets longer, and its end meets its start
    out.loop = [30, 80, 300].map((exportDuration) => {
      const project = make('turns', mine, 0, { exportDuration, loop: { on: true, blend: 1 } });
      const ends = [0, exportDuration - 0.001].map((t) => seen(project, t).join());
      return [
        most(list(project, exportDuration), 'edge') <= 5.01,
        ends.every((s) => s === '0,0,0,0,0,0,0'),
      ].join();
    });
    // the strobe is no faster for being short
    const strobe = make('edge', { ...mine, way: 'strobe', pause: 0, lasts: 3 }, 181);
    const onsets = [];
    for (let t = 0, was = 0; t < 60; t += 0.005) {
      const [light] = seen(strobe, t);
      if (light > 0 && !was) onsets.push(t);
      was = light;
    }
    out.safe = onsets.every((t, i) => i < 3 || t - onsets[i - 3] >= 0.985);
    // a project from before keeps its times
    const older = Borders.normalise({ comes: true, stay: 20, rest: 40 });
    out.older = [older.brief, older.stay, older.rest].join();
    return out;
  });
  check(
    brief.kinds === 'geeegeee' && brief.nth,
    'short visits: three of the Outline to one Gothic edge',
    brief
  );
  check(brief.most[1] <= 5.01 && brief.most[1] > 3.5 && brief.most[0] <= 20.01 && brief.most[0] > 15, 'the Outline is gone in 5 seconds, the Gothic edge in 20', brief); // prettier-ignore
  check(brief.often > 50 && brief.gaps > 3 && brief.alone[0] > 15 && brief.alone[1] <= 5.01, 'often, with the screens free in between', brief); // prettier-ignore
  check(brief.loop.join() === 'true,true,true,true,true,true', 'also in a seamless loop', brief.loop);
  check(brief.safe, 'three flashes a second at most, however short');
  check(brief.older === 'false,20,40', 'an older project keeps its times', brief.older);

  const drawn = await page.evaluate(() => {
    const project = make('gothic', { stay: 10 });
    const layout = Layout.compute(project);
    const lit = (time) => {
      const canvas = new OffscreenCanvas(960, 540);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.scale(0.5, 0.5);
      const cells = new OffscreenCanvas(960, 540);
      Compositor.cells(cells.getContext('2d'), project, layout, () => null, true, time);
      Compositor.finish(ctx, cells, 0.5, project, layout, time);
      return Array.from({ length: 7 }, (_, i) => {
        const r = layout.rects[i];
        const { data } = ctx.getImageData(r.x / 2, r.y / 2, r.w / 2, r.h / 2);
        return data.some((v, k) => k % 4 < 3 && v > 90);
      });
    };
    const out = { gothic: [0, 8, 24].map((t) => lit(t).filter(Boolean).length) };
    out.part = lit(2).filter(Boolean).length;
    Borders.choose(project, 'edge');
    project.look.edgeStyle = 'steady';
    out.edge = [0, 8, 24].map((t) => lit(t).filter(Boolean).length);
    // Show now: in the preview only
    Borders.asked = { start: 20, n: 0 };
    out.render = lit(28).filter(Boolean).length;
    Countdown.live = true;
    out.preview = lit(28).filter(Boolean).length;
    Countdown.live = false;
    Borders.asked = null;
    return out;
  });
  check(drawn.gothic.join() === '0,7,0' && drawn.edge.join() === '0,7,0', 'drawn on every screen, then on none', drawn); // prettier-ignore
  check(drawn.part > 0 && drawn.part < 7, 'on some of them on the way', drawn.part);
  check(drawn.render === 0 && drawn.preview === 7, "Show now is the preview's alone", drawn);

  const panel = await page.evaluate(() => {
    const ui = UI.bordersUi;
    const P = Project.data;
    const out = {};
    UI.setView('overlays');
    UI.setOverlays('borders');
    const shown = () => [UI.gothicUi.fold, UI.edgeUi.fold].map((node) => node.offsetParent !== null).join();
    out.shown = ['', 'gothic', 'edge', 'turns'].map((value) => {
      ui.kind.value = value;
      ui.kind.dispatchEvent(new Event('change'));
      return [shown(), P.gothic.on, P.look.edge].join();
    });
    out.data = UI.countdownUi.on.offsetParent !== null;
    UI.setOverlays('data');
    out.data = [out.data, UI.countdownUi.on.offsetParent !== null, ui.kind.offsetParent !== null].join();
    UI.setOverlays('borders');
    const odd = Borders.normalise({ way: 'x', on: 'x', stay: 'long', rest: -4, comes: 0 });
    out.odd = [odd.way, odd.on, odd.stay, odd.rest, odd.comes].join();
    // a project from before: its border is kept
    const older = JSON.parse(JSON.stringify(P));
    delete older.borders;
    const opened = Project.normalise(older);
    out.older = [Borders.choice(opened), opened.borders.comes].join();
    return out;
  });
  check(panel.shown.join(' ') === 'false,false,false,0 true,false,true,0 false,true,false,1 true,true,true,1', 'the panel picks one, and shows its settings', panel.shown); // prettier-ignore
  check(panel.data === 'false,true,false', 'Borders and Data', panel.data);
  check(panel.odd === 'mix,bass,10,0,true' && panel.older === 'turns,true', 'odd and older settings', panel);

  /* ── midnight ── */
  const night = await page.evaluate(() => {
    const P = Project.normalise({ ...Project.defaults(), cols: 4, rows: 4 });
    P.cells[1].source = { kind: 'gen', id: 'x' };
    P.scenes = [{ id: 'n', name: 'Night', data: Scenes.snapshot(P) }];
    Object.assign(P, { cols: 3, rows: 2, fourThree: true });
    Project.resizeCells(P);
    Object.assign(P.countdown, { on: true, clock: 'timeline', lead: 5, scene: 'n', party: false });
    Scenes.stamp++;
    const at = (time) => {
      const now = Scenes.at(P, time);
      return [now.cols, now.rows, now.cells.length, now.fourThree, now.sceneName || ''].join();
    };
    const out = { small: [at(1), at(8)] };
    out.source = Scenes.at(P, 8).cells[1].source.id;
    Object.assign(P, { cols: 5, rows: 4 });
    Project.resizeCells(P);
    Scenes.stamp++;
    out.large = at(8);
    out.again = Scenes.at(P, 8).cells[17].source.id;
    // with the sequence on: the grid of what it plays (a scene with one of its own)
    P.scenes.push({ id: 's', name: 'Six', data: { ...Scenes.snapshot(P), cols: 2, rows: 3, ownGrid: true } });
    P.timeline.bars = [{ id: 'b', layer: 0, kind: 'scene', scene: 's', start: 0, length: 60, claim: 'all' }];
    P.timeline.on = true;
    Scenes.stamp++;
    out.sequence = [at(1), at(8)];
    out.kept = P.scenes[0].data.cols;
    return out;
  });
  check(night.small.join('|') === '3,2,6,true,|3,2,6,true,Night' && night.source === 'x', 'the midnight scene plays on the composition that is set', night); // prettier-ignore
  check(night.large === '5,4,20,true,Night' && night.again === 'x', 'a bigger one is filled', night);
  check(night.sequence.join('|') === '2,3,6,true,Six|2,3,6,true,Night' && night.kept === 4, "with the sequence on, on the grid it's playing", night); // prettier-ignore

  await browser.close();
  process.exit(failed ? 1 : 0);
})();
