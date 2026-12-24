/* Beats test: the count, tap tempo, step boxes, swaps synced to beats and to bass / mid / high hits, and the
 * glitch reactions. A track of kicks every 0.5 s (120 BPM) with four hi-hat hits at odd times, and one clip.
 *
 * Checks: a BPM with no track is a steady grid counted from its downbeat; taps set the BPM and make the first
 * tap the 1; a reaction fires only on its lit steps; swaps with Sync off are exactly as before; Sync: Beats
 * moves every swap onto a beat (and onto the lit beats of the count only); Sync: High hits onto the hi-hats;
 * each glitch reaction changes the picture, the same way every time, and not on an unlit beat; the app's five test
 * tracks load from the panel on their BPM, their hits on its sixteenths, the same each time.
 *
 * node tools/beats-test.js (npm test runs it). Needs Playwright (with Chromium) and ffmpeg.
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'test-output', 'beats');
const clip = path.join(dir, 'pattern.mp4');
const track = path.join(dir, 'kicks-hats.wav');
const HATS = [1.3, 2.9, 4.1, 6.7];
const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

function makeMedia() {
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(clip))
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=320x180:r=30:d=10',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-g',
      '30',
      clip,
    ]);
  if (!fs.existsSync(track)) {
    const m = 'mod(t,0.5)';
    const kick = `0.8*sin(2*PI*55*t)*exp(-25*${m})*(1-exp(-600*${m}))`;
    const gate = HATS.map((t) => `between(t,${t},${t + 0.04})`).join('+');
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `aevalsrc='${kick}':s=44100:d=10`,
      '-f',
      'lavfi',
      '-i',
      `anoisesrc=d=10:c=white:a=0.6,highpass=f=6000,volume='if(${gate},1,0)':eval=frame`,
      '-filter_complex',
      '[0:a][1:a]amix=inputs=2:normalize=0[a]',
      '-map',
      '[a]',
      track,
    ]);
  }
}

(async () => {
  makeMedia();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('file://' + path.join(root, 'index.html') + '#continue');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => typeof UI !== 'undefined' && Project.data && UI.audioUi);

  // 1. BPM alone: no track, a steady grid from the downbeat, counted 1–8
  const grid = await page.evaluate(() => {
    const p = Project.data;
    UI.setAudioMode('tempo');
    Object.assign(p.audio, { bpm: 120, downbeat: 0.25, count: 8 });
    Project.changed('audio');
    const beats = Sound.beats(p);
    return {
      mode: UI.audioModeNow(),
      first: beats.slice(0, 3),
      positions: [0.3, 0.8, 3.76, 4.26].map((t) => Sound.countAt(p, t).position),
      bpm: Sound.bpmNow(p),
    };
  });
  check(grid.mode === 'tempo', `the BPM mode is picked (${grid.mode})`);
  check(
    JSON.stringify(grid.first) === '[0.25,0.75,1.25]' && grid.bpm === 120,
    `a BPM with no track is a grid from the downbeat (${grid.first})`
  );
  check(grid.positions.join() === '0,1,7,0', `the count runs 1–8 from the downbeat (${grid.positions})`);

  // 2. tap tempo: four taps 0.4 s apart → 150 BPM, the first tap the 1
  const tapped = await page.evaluate(() => {
    const p = Project.data;
    const real = performance.now;
    let now = 100000;
    performance.now = () => now;
    Sound.taps = [];
    Clock.seek(2);
    for (let i = 0; i < 4; i++) {
      Sound.tap();
      now += 400;
    }
    performance.now = real;
    return { bpm: p.audio.bpm, downbeat: p.audio.downbeat, at: Sound.countAt(p, 2.01).position };
  });
  check(tapped.bpm === 150, `four taps 0.4 s apart give 150 BPM (${tapped.bpm})`);
  check(
    Math.abs(tapped.downbeat - 0.8) < 0.002 && tapped.at === 3,
    `the first tap is the 1, the last one beat 4 (downbeat ${tapped.downbeat}, beat ${tapped.at + 1})`
  );

  // 2b. picking a BPM, and switching it off and on again
  const picked = await page.evaluate(() => {
    const p = Project.data;
    const pick = UI.audioUi.bpmPick;
    pick.value = '128';
    pick.dispatchEvent(new Event('change'));
    const on = { bpm: p.audio.bpm, readout: Sound.bpmNow(p), beats: Sound.beats(p).length > 0 };
    UI.audioUi.bpmOn.click();
    const off = {
      kept: p.audio.bpm,
      readout: Sound.bpmNow(p),
      beats: Sound.beats(p).length,
      note: UI.audioUi.bpmNote.textContent,
    };
    UI.audioUi.bpmOn.click();
    return { on, off, back: Sound.bpmNow(p), shown: pick.value };
  });
  check(
    picked.on.bpm === 128 && picked.on.readout === 128 && picked.on.beats && picked.shown === '128',
    `picking 128 BPM from the list uses it (${picked.on.bpm})`
  );
  check(
    picked.off.kept === 128 &&
      picked.off.readout === 0 &&
      picked.off.beats === 0 &&
      /Off/.test(picked.off.note),
    `Use this BPM off: no beats in the BPM mode, the number kept (${picked.off.note})`
  );
  check(picked.back === 128, 'ticking it again brings the BPM back');

  // 3. steps: a flash lit on 1, 3, 5, 7 fires on those beats only
  const steps = await page.evaluate(() => {
    const p = Project.data;
    Object.assign(p.audio, { bpm: 120, downbeat: 0, count: 8 });
    p.audio.react.flash = { amount: 1, input: 'beat', steps: 0x55 };
    Project.changed('audio');
    return [0, 0.5, 1, 1.5, 4, 4.5].map((t) => Sound.amount(p, Sound.values(p, t + 0.01), 'flash') > 0.5);
  });
  check(
    steps.join() === 'true,false,true,false,true,false',
    `a reaction fires only on its lit beats (${steps.join(' ')})`
  );

  // load the clip and the track
  await page.evaluate(() => {
    Project.data.proxies.make = false;
    Project.changed('proxies');
  });
  await page.locator('#library-actions input[type=file]:not([webkitdirectory])').setInputFiles(clip);
  await page.waitForFunction(() => Library.counts().ready === 1, null, { timeout: 30000 });
  await page.locator('#audio input[type=file]').setInputFiles(track);
  await page.waitForFunction(() => Sound.buffer && Sound.analysis, null, { timeout: 30000 });

  // swap times of one cell for these swap settings
  const swaps = (settings, audio = {}) =>
    page.evaluate(
      ({ settings, audio }) => {
        const clip = [...Media.clips.values()][0];
        const project = JSON.parse(JSON.stringify(Project.data));
        Object.assign(project.audio, { bpm: 0, downbeat: null, count: 8, offset: 0 }, audio);
        project.swaps = Object.assign(Project.swapDefaults(), {
          on: true,
          when: 'random',
          every: 1.3,
          jitter: 0.5,
          transition: 0.2,
          seed: 4321,
          ...settings,
        });
        if (settings.sync === undefined) delete project.swaps.sync;
        const cell = { ...project.cells[0], source: { kind: 'clip', id: clip.id }, seed: 77 };
        Schedule.swapCache.clear();
        const line = Schedule.timeline(cell, 9, project);
        // the middle of each transition: where the swap lands
        return line.segments
          .slice(0, -1)
          .filter((s) => s.end < 9.5)
          .map((s) => ({ at: s.end - project.swaps.transition / 2, clip: s.inPoint, blend: s.blend }));
      },
      { settings, audio }
    );
  const old = await swaps({});
  const off = await swaps({ sync: 'off' });
  check(JSON.stringify(old) === JSON.stringify(off), 'Sync off: the same swaps as before Sync existed');

  const beats = await page.evaluate(() => ({ bpm: Sound.analysis.bpm, beats: Sound.beats(Project.data) }));
  const offTrack = await page.evaluate(() => {
    const p = JSON.parse(JSON.stringify(Project.data));
    Object.assign(p.audio, { bpm: 90, bpmOn: false, downbeat: null, offset: 0 });
    const times = Sound.beats(p);
    return { gap: times[5] - times[4], shown: Sound.bpmNow(p) };
  });
  check(
    Math.abs(offTrack.gap - 0.5) < 0.01 && Math.abs(offTrack.shown - 120) < 1,
    `with a track, a BPM switched off gives the track's beats back (${offTrack.shown} BPM)`
  );
  check(Math.abs(beats.bpm - 120) < 1, `the track is 120 BPM (${beats.bpm})`);
  const onGrid = (times, step, from) =>
    times.every((t) => {
      const k = (t - from) / step;
      return Math.abs(k - Math.round(k)) * step < 0.03;
    });
  const beatPhase = beats.beats[0];
  const synced = await swaps({ sync: 'beat' });
  check(
    synced.length >= 5 &&
      onGrid(
        synced.map((s) => s.at),
        0.5,
        beatPhase
      ),
    `Sync Beats: every swap on a beat (${synced.map((s) => s.at.toFixed(2)).join(' ')})`
  );
  const both = Math.min(synced.length, old.length);
  check(
    JSON.stringify(synced.slice(0, both).map((s) => [s.clip, s.blend])) ===
      JSON.stringify(old.slice(0, both).map((s) => [s.clip, s.blend])),
    'Sync draws no random numbers: the clips and blends roll as before'
  );
  const bars = await swaps({ sync: 'beat', syncSteps: 0x1 }, { count: 4 });
  check(
    bars.length >= 2 &&
      onGrid(
        bars.map((s) => s.at),
        2,
        beatPhase
      ),
    `Sync Beats on the 1 of 4 only: swaps every 2 s (${bars.map((s) => s.at.toFixed(2)).join(' ')})`
  );
  const hats = await swaps({ sync: 'high', every: 1.5, jitter: 0 });
  const hits = await page.evaluate(() => Sound.hitTimes(Project.data, 'high'));
  check(
    hits.length === 4 && HATS.every((t) => hits.some((h) => Math.abs(h - t) < 0.04)),
    `high hits are the hi-hats (${hits.map((t) => t.toFixed(2)).join(' ')})`
  );
  check(
    hats.length >= 4 &&
      hats.filter((s) => s.at < 7).every((s) => HATS.some((t) => Math.abs(s.at - t) < 0.04)),
    `Sync High hits: swaps on the hi-hats while there are any (${hats.map((s) => s.at.toFixed(2)).join(' ')})`
  );

  // 4. glitch reactions: each changes the picture, the same way every time; nothing on an unlit beat
  const glitches = await page.evaluate(() => {
    const p = JSON.parse(JSON.stringify(Project.data));
    Object.assign(p.audio, { bpm: 0, downbeat: null, count: 8, offset: 0 });
    for (const r of Object.values(p.audio.react)) r.amount = 0;
    const layout = Layout.compute(p);
    const size = [p.width / 4, p.height / 4];
    const source = new OffscreenCanvas(...size);
    const s = source.getContext('2d');
    const gradient = s.createLinearGradient(0, 0, size[0], size[1]);
    gradient.addColorStop(0, '#102030');
    gradient.addColorStop(0.5, '#f0e0a0');
    gradient.addColorStop(1, '#3060f0');
    s.fillStyle = gradient;
    s.fillRect(0, 0, ...size);
    for (let i = 0; i < 40; i++) {
      s.fillStyle = i % 2 ? '#fff' : '#000';
      s.fillRect((i * 37) % size[0], (i * 53) % size[1], 20, 12);
    }
    const beat = Sound.beats(p)[4] + 0.01;
    const draw = (time) => {
      const out = new OffscreenCanvas(...size);
      const ctx = out.getContext('2d');
      ctx.setTransform(0.25, 0, 0, 0.25, 0, 0);
      ctx.drawImage(source, 0, 0, p.width, p.height);
      Sound.drawReactive(ctx, source, 1, p, layout, time);
      return ctx.getImageData(0, 0, ...size).data;
    };
    const plain = draw(beat);
    const differs = (a, b) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 4)
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) > 24) n++;
      return n / (a.length / 4);
    };
    const result = {};
    for (const name of ['sort', 'heavy', 'rgb', 'waves', 'pixelate', 'static', 'invert']) {
      p.audio.react[name].amount = 1;
      p.audio.react[name].steps = 0xffff;
      const first = draw(beat);
      const again = draw(beat);
      p.audio.react[name].steps = 0xffff & ~(1 << Sound.countAt(p, beat).position); // its beat unlit
      const unlit = draw(beat);
      p.audio.react[name].amount = 0;
      result[name] = {
        changed: differs(first, plain),
        same: differs(first, again) === 0,
        unlit: differs(unlit, plain),
      };
    }
    return result;
  });
  for (const [name, r] of Object.entries(glitches))
    check(
      r.changed > 0.01 && r.same && r.unlit === 0,
      `${name}: changes ${(r.changed * 100).toFixed(1)}% of the picture, the same each time, nothing on an unlit beat`
    );

  // the app's own test tracks, picked in the panel
  const tracks = await page.evaluate(async () => {
    const p = Project.data;
    UI.setAudioMode('file');
    const out = [];
    const bytes = async (file) => new Uint8Array(await file.arrayBuffer());
    for (const [name, { bpm, bars }] of Object.entries(TEST_TRACKS)) {
      await UI.loadTest(name);
      const a = await bytes(Sound.file);
      const b = await bytes(TestTracks.make(name));
      p.audio.beatSource = 'hits';
      const hits = Sound.beats(p);
      p.audio.beatSource = 'grid';
      const step = 15 / bpm;
      const off = hits.filter((time) => Math.abs(time - Math.round(time / step) * step) > 0.03).length;
      const { bass, mid, high } = Sound.analysis;
      out.push({
        name,
        file: Sound.name,
        on: p.audio.on && UI.audioModeNow() === 'file' && Sound.bpmNow(p) === bpm,
        one: Sound.countAt(p, 0.01).position === 0,
        long: Math.abs(Sound.duration - (bars * 240) / bpm) < 0.01,
        same: a.length === b.length && a.every((v, i) => v === b[i]),
        hits: hits.length,
        off: off / hits.length,
        quiet: [bass, mid, high].filter((band) => !(Math.max(...band) > 0.9)).length,
      });
    }
    return out;
  });
  for (const t of tracks)
    check(
      t.on && t.one && t.long && t.same && t.hits > 60 && t.off < 0.05 && !t.quiet,
      `test track ${t.file}: on its BPM from the 1, ${t.hits} hits, ${Math.round(t.off * 100)}% off the sixteenths, the same each time`
    );

  check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await browser.close();
  if (failures.length) {
    console.log(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log('\nall beats checks passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
