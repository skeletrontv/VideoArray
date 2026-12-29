/* livebeats-test.js: movement with a live input goes by evenly (`Sound.tick`), no clips.
 *
 *   node tools/livebeats-test.js
 *
 * An input that hears made-up music through a mic: kicks at 124 BPM, some early or late, some missing, some extra; the same at 90;
 * thumps at any time (a room with people in it); music that stops and starts again. Between any two frames what moves by
 * the beat goes on about as far as between any others, never a jump, and stands still only when nothing is heard. The beats
 * end up on the kicks, and the BPM is the music's. The test tracks as a laptop's microphone hears them (no bass, an echo, the room's
 * noise, quiet): their BPM is found (LiveTempo), what flashes goes on, and hiss alone has none. Paused, nothing moves on, and the levels are drawn at the full rate.
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (ok, name, more = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more === '' ? '' : ` (${JSON.stringify(more)})`}`);
};

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (error) => check(false, 'no errors on the page', String(error)));
  await page.goto(`file://${path.join(__dirname, '..', 'index.html')}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.scenesUi && Project.data);

  await page.evaluate(async () => {
    navigator.mediaDevices.getUserMedia = async () => Sound.context().createMediaStreamDestination().stream;
    const real = Sound.context();
    /* `seconds` of thumps at `kicks`, listened to 60 times a second and drawn 30 → what a map and the beats did, a frame each */
    window.play = async (kicks, seconds, paused = () => false) => {
      Sound.context = () => real;
      await Sound.openInput('');
      const fake = { currentTime: 100, sampleRate: 48000 };
      Sound.context = () => fake;
      let clock = 10;
      Sound.live.analyser = {
        fftSize: 2048,
        getFloatFrequencyData(bins) {
          const t = fake.currentTime - 100;
          let loud = 0.004;
          for (const at of kicks) if (t >= at) loud += 0.1 * Math.exp(-(t - at) / 0.07);
          bins.fill(20 * Math.log10(loud));
        },
      };
      const gen = Object.assign(Generators.defaults(), GEN_LOOK_BASE, {
        style: 'maps',
        play: 'drift',
        seed: 5,
      });
      const out = [];
      const project = Project.data;
      for (let i = 0; i < seconds * 60; i++) {
        fake.currentTime += 1 / 60;
        const still = paused(i / 60);
        if (!still) clock += 1 / 60;
        Clock.playing = !still;
        Sound.updateLive(clock);
        if (i % 2) continue;
        // (as the preview: at the frame's own time, which is a little before)
        const at = still ? clock : clock - 0.02;
        const beat = Generators.beatAt(project, at);
        const state = Generators.state(gen, project, at, { t: at, cell: null });
        out.push({
          t: i / 60,
          flow: Sound.liveBeats() ? Generators.flowAt(project, at, beat) : null,
          hops: Sound.liveBeats() ? state.hops : null,
          beat: beat.time - 10, // (in seconds of the music)
          bpm: Sound.bpmNow(project),
        });
      }
      Clock.playing = false;
      Sound.closeInput();
      Sound.context = () => real;
      return out;
    };
    /* how evenly it went from `from` seconds on: the furthest and the shortest way between two frames, in beats a second */
    window.even = (frames, key, from, to = Infinity) => {
      const steps = [];
      for (let i = 1; i < frames.length; i++) {
        const [a, b] = [frames[i - 1], frames[i]];
        if (a.t >= from && b.t <= to && a[key] !== null) steps.push((b[key] - a[key]) * 30);
      }
      const round = (x) => Math.round(x * 100) / 100;
      return {
        most: round(Math.max(...steps)),
        least: round(Math.min(...steps)),
        stood: round(steps.filter((step) => step < 0.05).length / steps.length),
      };
    };
    window.music = (bpm, seconds, seed) => {
      const random = seededRandom(seed);
      const kicks = [];
      for (let t = 0.7; t < seconds; t += 60 / bpm) {
        if (random() > 0.12) kicks.push(t + (random() - 0.5) * 0.04);
        if (random() < 0.12) kicks.push(t + 30 / bpm);
      }
      return kicks;
    };
  });

  for (const bpm of [124, 90, 150]) {
    const got = await page.evaluate(async (bpm) => {
      const frames = await play(music(bpm, 40, bpm), 40);
      const off = [];
      for (const { t, beat } of frames) {
        if (t < 15) continue;
        const k = ((beat - 0.7) * bpm) / 60;
        off.push(Math.abs(k - Math.round(k)));
      }
      off.sort((a, b) => a - b);
      return {
        flow: even(frames, 'flow', 1),
        hops: even(frames, 'hops', 1),
        bpm: frames.at(-1).bpm,
        off: Math.round(off[Math.floor(off.length * 0.9)] * 100) / 100,
      };
    }, bpm);
    const { flow } = got;
    check(flow.most < 3.5 && flow.least > 1 && flow.stood === 0, `music at ${bpm}: moves evenly`, flow);
    // (a move of the map is quickest as it begins: some 12 to 16 a second)
    check(got.hops.most < 17 && got.hops.least > -0.01, 'a map on the beat never jumps', got.hops);
    check(Math.abs(got.bpm - bpm) < 2, 'its BPM is found', got.bpm);
    check(got.off < 0.15, 'the beats are on the kicks (beats off, 90% of the time)', got.off);
  }

  const room = await page.evaluate(async () => {
    const random = seededRandom(3);
    const kicks = [];
    for (let t = 0.5; t < 40; t += 0.16 + random() * 1.2) kicks.push(t);
    const frames = await play(kicks, 40);
    return { flow: even(frames, 'flow', 1), hops: even(frames, 'hops', 1) };
  });
  check(room.flow.most < 3.5 && room.flow.least > 1, 'thumps at any time: it still moves evenly', room.flow);
  check(room.hops.most < 17 && room.hops.least > -0.01, 'nor does the map jump', room.hops);

  const stops = await page.evaluate(async () => {
    const kicks = music(124, 60, 9).filter((t) => t < 20 || t > 40);
    const frames = await play(kicks, 60);
    return {
      all: even(frames, 'flow', 1),
      quiet: even(frames, 'flow', 28, 39),
      again: even(frames, 'flow', 42),
    };
  });
  check(stops.quiet.most === 0, 'music that stops: it stands still after a while', stops.quiet);
  check(stops.all.most < 3.5 && stops.again.least > 1, 'and goes on from there', stops);

  const held = await page.evaluate(async () => {
    const frames = await play(music(124, 30, 4), 30, (t) => t > 12 && t < 20);
    return { held: even(frames, 'flow', 12.1, 19.9), all: even(frames, 'flow', 1) };
  });
  check(held.held.most === 0 && held.all.most < 3.5, 'paused, nothing moves on, nor jumps after', held);

  // music as a laptop's microphone hears it: hardly any bass, the room's echo and noise, far away
  const mic = (name, loud, noise) =>
    page.evaluate(
      async ([name, loud, noise]) => {
        const real = Sound.context();
        const seconds = 20;
        const ctx = new OfflineAudioContext(1, 48000 * seconds, 48000);
        const made = (length, value) => {
          const buffer = ctx.createBuffer(1, length, 48000);
          const data = buffer.getChannelData(0);
          for (let i = 0; i < length; i++) data[i] = value(i);
          return Object.assign(ctx.createBufferSource(), { buffer });
        };
        const analyser = Object.assign(ctx.createAnalyser(), { fftSize: 2048, smoothingTimeConstant: 0.5 });
        analyser.connect(ctx.destination);
        const random = seededRandom(9);
        const hiss = made(48000 * seconds, () => (random() * 2 - 1) * noise);
        hiss.connect(analyser);
        hiss.start();
        if (loud) {
          const file = await TestTracks.make(name);
          const source = ctx.createBufferSource();
          source.buffer = await real.decodeAudioData(await file.arrayBuffer());
          let node = source;
          for (let i = 0; i < 2; i++) {
            const thin = Object.assign(ctx.createBiquadFilter(), { type: 'highpass' });
            thin.frequency.value = 220;
            node = node.connect(thin);
          }
          const gain = ctx.createGain();
          gain.gain.value = loud;
          const echo = ctx.createConvolver();
          echo.buffer = made(24000, (i) => (random() * 2 - 1) * Math.exp(-i / 6000)).buffer;
          node.connect(gain);
          node.connect(echo).connect(gain);
          gain.connect(analyser);
          source.start();
        }
        const frames = [];
        for (let i = 1; i < seconds * 60 - 2; i++)
          ctx.suspend(i / 60).then(() => {
            const bins = new Float32Array(1024);
            analyser.getFloatFrequencyData(bins);
            frames.push([ctx.currentTime, bins]);
            ctx.resume();
          });
        await ctx.startRendering();
        await Sound.openInput('');
        const fake = { currentTime: 100, sampleRate: 48000 };
        Sound.context = () => fake;
        let heard;
        Sound.live.analyser = { fftSize: 2048, getFloatFrequencyData: (bins) => bins.set(heard) };
        Clock.playing = true;
        let found = null;
        let flashed = 0;
        let last = 0;
        for (const [t, bins] of frames) {
          fake.currentTime = 100 + t;
          heard = bins;
          Sound.updateLive(10 + t);
          if (found === null && Sound.bpmNow(Project.data)) found = Math.round(t * 10) / 10;
          if (t > 10 && Sound.live.flashed !== last) flashed++;
          last = Sound.live.flashed;
        }
        Clock.playing = false;
        const got = { bpm: Sound.bpmNow(Project.data), found, beats: Sound.live.count, flashed };
        Sound.closeInput();
        Sound.context = () => real;
        return got;
      },
      [name, loud, noise]
    );
  // (one at half time is as good at 70 as at 140)
  for (const [name, bpms] of Object.entries({ clicks: [120], tech: [128], layers: [100], deep: [70, 140] })) {
    const got = await mic(name, 0.02, 0.003);
    check(bpms.some((bpm) => Math.abs(bpm - got.bpm) <= 1) && got.found < 7, `${name} through a laptop's mic: its BPM is found`, got); // prettier-ignore
    check(got.beats > 18 && got.flashed > 8, 'the count goes on, and the beat flashes', got);
  }
  const hiss = await mic('', 0, 0.003);
  check(!hiss.bpm && hiss.flashed === 0, 'hiss alone has no BPM', hiss);

  const rate = await page.evaluate(async () => {
    Sound.liveOn = () => true;
    Clock.playing = false;
    const real = Preview.unwatched;
    Preview.unwatched = () => false;
    Preview.dirty = Preview.fresh = false;
    const now = Preview.lastDraw + 1000 / Preview.rate();
    const due = Preview.due(now);
    Preview.unwatched = real;
    return due;
  });
  check(rate, 'paused, what reacts is drawn at the full rate');

  await browser.close();
  console.log(failed ? `${failed} failed` : 'all ok');
  process.exit(failed ? 1 : 0);
})();
