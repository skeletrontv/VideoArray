/* testtracks.js: five tracks to test the sound with, made in the app (the Input pop-up → Test track).
 *
 * Defines: TEST_TRACKS, TestTracks
 *
 * Each is about a minute (all it does comes by in the first 30 seconds, a new project's length), mono, worked out sample by sample from the numbers here (noise from fixed seeds), so it's the same
 * on every computer. `load` hands it to Sound as a WAV file, like any track, and sets the exact BPM with the 1 on the
 * first beat. A drum is made once and added in wherever it's hit; `Mix` places things by bar and beat.
 */
'use strict';

const TEST_TRACKS = {
  clicks: { label: 'Clicks', bpm: 120, bars: 32, about: 'only clicks, the 1 higher: is it on the beat?' },
  layers: {
    label: 'Layers',
    bpm: 100,
    bars: 24,
    about: 'bass, then mid, then high, then all: what reacts to what?',
  },
  deep: {
    label: 'Deep bass',
    bpm: 140,
    bars: 40,
    about: 'half time, long wobbling sub: bass reactions, big hits',
  },
  tech: { label: 'Tech', bpm: 128, bars: 32, about: 'four to the floor, acid line, a break and a drop' },
  rush: { label: 'Rush', bpm: 174, bars: 48, about: 'fast broken beat: does it keep up?' },
};

class Mix {
  RATE = 44100;
  constructor(bpm, bars) {
    this.beat = (60 / bpm) * this.RATE; // samples
    this.out = new Float32Array(Math.round(bars * 4 * this.beat));
    this.made = new Map();
  }
  /* `wave(t)` for `seconds`, made once under `name` */
  sound(name, seconds, wave) {
    if (!this.made.has(name)) {
      const data = new Float32Array(Math.round(seconds * this.RATE));
      for (let i = 0; i < data.length; i++) data[i] = wave(i / this.RATE);
      this.made.set(name, data);
    }
    return this.made.get(name);
  }
  add(data, bar, beat, gain = 1) {
    const from = Math.round((bar * 4 + beat) * this.beat);
    const n = Math.min(data.length, this.out.length - from);
    for (let i = 0; i < n; i++) this.out[from + i] += data[i] * gain;
  }

  noise(seed) {
    const random = seededRandom(seed);
    let last = 0;
    // (the difference from the last value: bright, no bass)
    return () => {
      const now = random() * 2 - 1;
      const high = now - last;
      last = now;
      return high * 0.6;
    };
  }
  click(bar, beat, high) {
    const f = high ? 2400 : 1500;
    const wave = (t) => Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 140);
    this.add(this.sound(`click${f}`, 0.05, wave), bar, beat, high ? 1 : 0.7);
  }
  kick(bar, beat, gain = 1) {
    // from 160 Hz down to 48, with a knock at its start
    const wave = (t) => {
      const turns = 48 * t + (112 / 38) * (1 - Math.exp(-38 * t));
      return Math.sin(2 * Math.PI * turns) * Math.exp(-t * 9) * Math.min(1, t * 900);
    };
    this.add(this.sound('kick', 0.42, wave), bar, beat, gain);
  }
  snare(bar, beat, gain = 0.6) {
    const noise = this.noise(3);
    const wave = (t) =>
      noise() * Math.exp(-t * 17) + 0.6 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 26);
    this.add(this.sound('snare', 0.28, wave), bar, beat, gain);
  }
  hat(bar, beat, gain = 0.3, open = false) {
    const noise = this.noise(5);
    let last = 0;
    const wave = (t) => {
      const now = noise();
      const v = now - last;
      last = now;
      return v * Math.exp(-t * (open ? 16 : 75));
    };
    this.add(this.sound(`hat${open}`, open ? 0.25 : 0.06, wave), bar, beat, gain);
  }
  /* a saw `beats` long through a low-pass; `cut(t)` is where it closes (Hz) */
  saw(name, midi, beats, bar, beat, gain, cut) {
    const f = 440 * 2 ** ((midi - 69) / 12);
    const long = (beats * this.beat) / this.RATE;
    let low = 0;
    let band = 0;
    const wave = (t) => {
      const v = 2 * ((f * t) % 1) - 1;
      const g = 2 * Math.sin((Math.PI * Math.min(7000, cut(t))) / this.RATE);
      low += g * band;
      band += g * (v - low - 0.45 * band);
      return low * Math.min(1, t * 300, (long - t) * 120);
    };
    this.add(this.sound(`${name}|${midi}|${beats}`, long, wave), bar, beat, gain);
  }
  sub(midi, beats, bar, beat, gain, wobble = 0) {
    const f = 440 * 2 ** ((midi - 69) / 12);
    const long = (beats * this.beat) / this.RATE;
    const turn = (2 * Math.PI * wobble * this.RATE) / this.beat; // `wobble` times a beat
    const wave = (t) =>
      Math.tanh(1.6 * Math.sin(2 * Math.PI * f * t)) *
      (wobble ? 0.55 - 0.45 * Math.cos(turn * t) : 1) *
      Math.min(1, t * 200, (long - t) * 60);
    this.add(this.sound(`sub|${midi}|${beats}|${wobble}`, long, wave), bar, beat, gain);
  }

  /* → 16-bit samples, the loudest at 90%, peaks rounded off */
  finish() {
    const { out } = this;
    let top = 0;
    for (let i = 0; i < out.length; i++) {
      const v = Math.max(-1.5, Math.min(1.5, out[i]));
      out[i] = v - v * v * v * (4 / 27);
      if (out[i] > top) top = out[i];
      else if (-out[i] > top) top = -out[i];
    }
    const samples = new Int16Array(out.length);
    const gain = 29490 / top;
    for (let i = 0; i < out.length; i++) samples[i] = out[i] * gain;
    return samples;
  }
}

const TestTracks = {
  /* what each plays, a bar at a time */
  clicks(mix, bar) {
    for (let beat = 0; beat < 4; beat++) mix.click(bar, beat, beat === 0);
  },

  // two bars each: kick and sub, chords, hats, all of it; then the lot with a snare
  layers(mix, bar) {
    const full = bar % 12 >= 8;
    const part = Math.floor((bar % 12) / 2);
    const all = full || part === 3;
    const root = [45, 41, 48, 43][bar % 4];
    for (let beat = 0; beat < 4; beat++) {
      if (all || part === 0) {
        mix.kick(bar, beat);
        mix.sub(root - 12, 0.4, bar, beat + 0.5, 0.35);
      }
      if ((all || part === 1) && beat % 2 === 0)
        for (const step of [12, 19, 24]) mix.saw('chord', root + step, 1, bar, beat, 0.22, () => 1800);
      if (all || part === 2)
        for (const at of [0, 0.5]) mix.hat(bar, beat + at, at ? 0.3 : 0.45, !at && beat === 3);
      if (full && beat % 2) mix.snare(bar, beat, 0.45);
    }
  },

  // half time: a kick on the 1, a snare on the 3, the sub wobbling at another speed each bar
  deep(mix, bar) {
    const root = [29, 29, 32, 27][Math.floor(bar / 2) % 4];
    const at20 = bar % 20;
    const quiet = at20 < 2 || (at20 >= 10 && at20 < 12);
    mix.sub(root, 2.9, bar, 0, 0.75, quiet ? 0 : [1, 2, 1, 3][bar % 4]);
    if (!quiet) {
      mix.sub(root + 12, 0.9, bar, 3, 0.5, 4);
      mix.kick(bar, 0, 1.1);
      if (bar % 2) mix.kick(bar, 1.5, 0.8);
      mix.snare(bar, 2, 0.8);
    }
    if (at20 >= 4) for (const at of [0.5, 1.5, 2.5, 3.5, 3.75]) mix.hat(bar, at, 0.18);
  },

  // the acid line opens up to a break (bars 9–11 of 16), a roll, and everything comes back at once
  tech(mix, bar) {
    const at16 = bar % 16;
    const rest = at16 >= 8 && at16 < 11;
    const open = at16 < 4 && bar < 16 ? 0 : at16 < 8 ? 1 : 2;
    const notes = [33, 33, 45, 33, 36, 33, 45, 40, 33, 33, 45, 48, 33, 36, 31, 45];
    const cut = (t) => 200 + (500 + 1500 * open) * Math.exp(-t * 22);
    for (let step = 0; step < 16; step++) {
      const beat = step / 4;
      if (!rest && step % 4 === 0) mix.kick(bar, beat);
      if (!rest && step % 4 === 2) mix.hat(bar, beat, 0.35, true);
      if (at16 !== 8 && at16 !== 9) mix.hat(bar, beat, step % 2 ? 0.1 : 0.16);
      if (at16 >= 4 && step % 8 === 4 && !rest) mix.snare(bar, beat, 0.4);
      mix.saw(`acid${open}`, notes[step], 0.22, bar, beat, 0.4, cut);
      if (bar % 4 === 3 && step % 3 === 0) mix.click(bar, beat, step % 2);
      if (at16 === 10) mix.snare(bar, beat, 0.1 + step * 0.03); // the roll
    }
  },

  // a broken beat, the bass from bar 5, two bars of hats alone in the middle
  rush(mix, bar) {
    const at24 = bar % 24;
    const rest = at24 >= 12 && at24 < 14;
    if (!rest) {
      for (const at of bar % 2 ? [0, 2.5] : [0, 2.5, 3.25]) mix.kick(bar, at);
      for (const at of [1, 3]) mix.snare(bar, at, 0.7);
      if (bar % 4 === 3) mix.snare(bar, 3.75, 0.35);
    }
    for (let step = 0; step < 8; step++) mix.hat(bar, step / 2, step % 2 ? 0.16 : 0.26);
    if (rest || (at24 < 4 && bar < 24)) return;
    const root = [33, 33, 36, 31][Math.floor(bar / 2) % 4];
    const at = bar % 2 ? 0.5 : 0;
    mix.saw('reese', root, 1.9, bar, at, 0.55, (t) => 350 + 250 * Math.sin(t * 9));
    mix.sub(root, 1.9, bar, at, 0.4);
  },

  /* → the track as a WAV file */
  make(name) {
    const { label, bpm, bars } = TEST_TRACKS[name];
    const mix = new Mix(bpm, bars);
    for (let bar = 0; bar < bars; bar++) this[name](mix, bar);
    return new File([Sound.wavFile([mix.finish()], mix.RATE)], `${label} ${bpm}.wav`, { type: 'audio/wav' });
  },

  /* make it the soundtrack, on its exact beat */
  async load(name) {
    await Sound.loadFile(this.make(name));
    const { bpm } = TEST_TRACKS[name];
    Object.assign(Project.data.audio, { bpm, bpmOn: true, beatSource: 'grid', downbeat: 0, offset: 0 });
    Schedule.mediaChanged();
    Project.changed('audio');
  },
};
