/* Beats test: the count, tap tempo, step boxes, swaps synced to beats and to bass / mid / high hits, and the
 * glitch reactions. A track of kicks every 0.5 s (120 BPM) with four hi-hat hits at odd times, and one clip.
 *
 * Checks: a BPM with no track is a steady grid counted from its downbeat; taps set the BPM and make the first
 * tap the 1; a reaction fires only on its lit steps; swaps with Sync off are exactly as before; Sync: Beats
 * moves every swap onto a beat (and onto the lit beats of the count only); Sync: High hits onto the hi-hats;
 * each glitch reaction changes the picture, the same way every time, and not on an unlit beat; the app's five test
 * tracks load from the panel on their BPM, their hits on its sixteenths, the same each time.
 *
 * The trigger lines and the block beside the timeline: a line placed on a bar fires once a crossing and not again before
 * the level has dropped; Trigger against Amplitude; no line placed: the hits as before; the pop-ups; a BPM's pattern.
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
    UI.setBpm(120);
    Object.assign(p.audio, { downbeat: 0.25, count: 8 });
    Project.changed('audio');
    const beats = Sound.beats(p);
    return {
      lit: ['#sound-on', '#sound-input'].map((id) => $(id).classList.contains('on')).join(),
      first: beats.slice(0, 3),
      positions: [0.3, 0.8, 3.76, 4.26].map((t) => Sound.countAt(p, t).position),
      bpm: Sound.bpmNow(p),
    };
  });
  check(grid.lit === 'true,true', `typing a BPM turns the sound on, with Input lit (${grid.lit})`);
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
    const pick = UI.soundUi.bpmPick;
    pick.value = '128';
    pick.dispatchEvent(new Event('change'));
    const on = { bpm: p.audio.bpm, readout: Sound.bpmNow(p), beats: Sound.beats(p).length > 0 };
    UI.soundUi.on.click();
    const off = {
      kept: p.audio.bpm,
      readout: Sound.bpmNow(p),
      beats: Sound.reacting(p),
      note: UI.soundUi.on.textContent,
    };
    UI.soundUi.on.click();
    return { on, off, back: Sound.bpmNow(p), shown: pick.value };
  });
  check(
    picked.on.bpm === 128 && picked.on.readout === 128 && picked.on.beats && picked.shown === '128',
    `picking 128 BPM from the list uses it (${picked.on.bpm})`
  );
  check(
    picked.off.kept === 128 && !picked.off.beats && /Off/.test(picked.off.note),
    `Off: nothing reacts, the number is kept (${picked.off.note})`
  );
  check(picked.back === 128, 'On again brings the BPM back');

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
  await page.locator('#input-pop input[type=file]').setInputFiles(track);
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
    Object.assign(p.audio, { bpm: 90, downbeat: 0.1, offset: 0 });
    const times = Sound.beats(p);
    return { gap: times[5] - times[4], shown: Sound.bpmNow(p) };
  });
  check(
    Math.abs(offTrack.gap - 0.5) < 0.01 && Math.abs(offTrack.shown - 120) < 1,
    `with a music file as the input, the BPM typed for the other one isn't used (${offTrack.shown} BPM)`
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
        on: p.audio.on && UI.inputKind() === 'file' && Sound.bpmNow(p) === bpm,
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

  // the trigger lines: nothing placed keeps the old hits; placed, one kick a crossing
  const lines = await page.evaluate(() => {
    const p = Project.data;
    Object.assign(p.audio, { on: true, bpm: 0, beatSource: 'grid', offset: 0 });
    const old = Sound.hitTimes(p, 'bass').join();
    const none = JSON.parse(JSON.stringify(p));
    delete none.audio.lines; // (a project from before the lines)
    const before = Sound.hitTimes(Project.normalise(none), 'bass').join();
    // a level that wobbles about the line, then drops and comes back
    const { bass } = Sound.analysis;
    const kept = bass.slice();
    bass.fill(0);
    const put = (from, to, value) => bass.fill(value, from * Sound.RATE, to * Sound.RATE);
    put(1, 2, 0.8);
    for (let i = 110; i < 190; i += 10) bass[i] = 0.68; // (just under the line, not far enough to arm it again)
    put(3, 3.5, 0.9);
    put(5, 6, 0.65); // (never reaches it)
    Sound.setLine('bass', 0.7);
    const times = [...Sound.hitTimes(p, 'bass')];
    const flash = p.audio.react.flash;
    Object.assign(flash, { amount: 1, input: 'bass', steps: 0xffff, how: 'trigger' });
    const at = (t) => Sound.amount(p, Sound.values(p, t), 'flash');
    const trigger = [1.01, 1.9, 3.01, 5.5].map(at);
    flash.how = 'amplitude';
    const amplitude = [1.01, 1.9, 3.01, 5.5].map(at);
    bass.set(kept);
    Sound.setLine('bass', null);
    const back = Sound.hitTimes(p, 'bass').join();
    flash.amount = 0;
    return { same: old === before && back === old, times, trigger, amplitude };
  });
  check(lines.same, 'no line placed, or put back: the hits are the ones from before there were lines');
  check(
    lines.times.length === 2 && Math.abs(lines.times[0] - 1) < 0.02 && Math.abs(lines.times[1] - 3) < 0.02,
    `a line fires once a crossing, and again only after a drop (${lines.times.map((t) => t.toFixed(2))})`
  );
  check(
    lines.trigger[0] > 0.8 && lines.trigger[1] < 0.05 && lines.trigger[2] > 0.8 && lines.trigger[3] < 0.05,
    `Trigger kicks as it crosses, then lets go (${lines.trigger.map((v) => v.toFixed(2))})`
  );
  check(
    lines.amplitude.every((v) => v > 0.3),
    `Amplitude follows the level all along (${lines.amplitude.map((v) => v.toFixed(2))})`
  );

  // the block: a click and the keys place a line, a double click puts it back; the pop-ups
  const bar = await page.locator('.sound-bar').nth(2).locator('.level').boundingBox();
  await page.mouse.move(bar.x + bar.width * 0.2, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width * 0.4, bar.y + bar.height / 2);
  await page.mouse.up();
  const dragged = await page.evaluate(() => Project.data.audio.lines.bass);
  await page.keyboard.press('Tab');
  await page.locator('.sound-bar').nth(2).focus();
  const time = await page.evaluate(() => Clock.time);
  await page.keyboard.press('ArrowRight');
  const keyed = await page.evaluate((was) => [Project.data.audio.lines.bass, Clock.time === was], time);
  await page.locator('.sound-bar').nth(2).dblclick();
  const undone = await page.evaluate(() => Project.data.audio.lines.bass);
  check(Math.abs(dragged - 0.4) < 0.02, `dragging on a bar places its line (${dragged})`);
  check(Math.abs(keyed[0] - dragged - 0.02) < 0.001 && keyed[1], 'the arrow keys move it, and nothing else');
  check(undone === null, 'a double click puts it back');
  await page.click('#sound-input');
  const input = await page.locator('#input-pop').isVisible();
  const plain = await page.evaluate(() => {
    const before = JSON.stringify(Project.data.audio);
    $('#beat').click();
    $('#bpm').click();
    return JSON.stringify(Project.data.audio) === before && !$('#beat').matches('button, [role]');
  });
  check(plain, 'the BPM beside it only reads out: a click does nothing');
  const places = await page.evaluate(async () => {
    const wrong = [];
    for (const view of Object.keys(UI.VIEWS)) {
      UI.setView(view);
      UI.showSoundPop(true); // (while the view is still on its way)
      ViewMotion.stop();
      const pop = $('#input-pop').getBoundingClientRect();
      const bar = $('#transport').getBoundingClientRect();
      const rests = Math.abs(pop.bottom - bar.top) < 1 && Math.abs(pop.left - bar.left) < 1;
      if (!rests || pop.top < $('#views').getBoundingClientRect().bottom - 1) wrong.push(view);
    }
    UI.setView('scenes');
    ViewMotion.stop();
    return wrong;
  });
  await page.keyboard.press('Escape');
  const closed = !(await page.locator('#input-pop').isVisible());
  check(input, 'Input opens its pop-up');
  check(
    !places.length && closed,
    `it stands on the block in every view, and Escape closes it (${places.join() || 'all'})`
  );

  // one input at a time: each box takes the place of the one before, and only it is used
  const inputs = await page.evaluate(async () => {
    const p = Project.data;
    const ctx = Sound.context();
    navigator.mediaDevices.getUserMedia = async () => ctx.createMediaStreamDestination().stream;
    const { kinds } = UI.soundUi;
    const state = async () => {
      await new Promise((resolve) => setTimeout(resolve, 100)); // (the readout catches up)
      const list = Object.keys(kinds).filter((key) => kinds[key].box.checked);
      const shown = Object.keys(kinds).filter((key) => !kinds[key].rest.hidden);
      return `${list}/${shown}/${Sound.active(p)}/${!!Sound.live}/${$('#bpm').textContent}`;
    };
    const pick = async (key) => {
      kinds[key].box.click();
      return state();
    };
    await UI.loadTest('tech');
    const out = { file: await state() };
    UI.setBpm(97);
    out.bpm = await state();
    out.playing = Sound.wanted(p) || Sound.exporting(p);
    out.device = await pick('device');
    out.under = kinds.device.rest.contains(UI.soundUi.liveBox);
    // T does nothing while something else is listened to
    Sound.taps = [];
    Sound.tap();
    Sound.tap();
    out.tapped = await state();
    out.back = await pick('file');
    Sound.tap();
    Sound.tap();
    out.tappedFile = await state();
    out.again = await pick('bpm');
    out.none = await pick('bpm');
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('no', 'NotAllowedError');
    };
    await pick('bpm');
    out.refused = await pick('device');
    // projects from before BPM was an input
    const older = (audio) => {
      const project = Project.normalise({ audio: { on: true, ...audio } });
      return [Sound.input(project), Sound.typedBpm(project), Sound.downbeat(project)].join();
    };
    out.older = [
      older({ name: 'a.wav', bpm: 90, downbeat: 0.5 }),
      older({ name: 'a.wav', bpm: 90, bpmOn: false }),
      older({ bpm: 90, bpmOn: true, downbeat: 1 }),
    ].join(' ');
    return out;
  });
  check(
    inputs.file === 'file/file/true/false/128' && inputs.back === inputs.file,
    `Music file: the track alone, at its own tempo (${inputs.file})`
  );
  check(
    inputs.bpm === 'bpm/bpm/false/false/97' && inputs.again === inputs.bpm && !inputs.playing,
    `BPM: only the BPM; the track neither plays nor renders, and the number is kept (${inputs.bpm})`
  );
  check(
    inputs.device === 'device/device/true/true/–' && inputs.under,
    `Device: what it hears, no typed BPM (${inputs.device})`
  );
  check(
    inputs.tapped === inputs.device && inputs.tappedFile === inputs.file,
    'T leaves a device and a track alone'
  );
  check(inputs.none === '//false/false/–', `unchecking it leaves none (${inputs.none})`);
  check(inputs.refused === inputs.bpm, `a device Chrome refuses leaves the BPM in use (${inputs.refused})`);
  check(
    inputs.older === 'file,90,0.5 file,0, bpm,90,1',
    `older projects: a track keeps the BPM typed beside it, a BPM alone is the input (${inputs.older})`
  );

  // only a BPM: low and mid take turns, high on the half beats, the same in effects and bars
  const made = await page.evaluate(() => {
    Sound.clear();
    UI.setBpm(120);
    const p = Project.data;
    Object.assign(p.audio, { downbeat: 0 });
    Project.changed('audio');
    const at = (t) => ['bass', 'mid', 'high'].map((band) => +(Sound.values(p, t).made[band] > 0.5)).join('');
    const seen = [0.01, 0.26, 0.51, 0.76].map(at).join(' ');
    UI.followSound(0.01);
    return {
      seen,
      bars: Object.values(UI.soundUi.bars)
        .map(({ under }) => under.style.transform)
        .join(' '),
    };
  });
  check(made.seen === '101 001 011 001', `with only a BPM a plain pattern moves the bars (${made.seen})`);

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
