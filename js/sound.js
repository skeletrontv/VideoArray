/* sound.js: the soundtrack: loading or recording it, analysing it, playing it with the preview, and what the
 * picture does with it.
 *
 * Defines: Sound, REACT_TARGETS, REACT_ELSEWHERE, AUDIO_INPUTS, AUDIO_LINES
 *
 * A track comes from an audio file, or is recorded from a microphone, a sound device (a loopback input such as
 * "Stereo Mix"), or the sound of a tab or the whole screen (Chrome's share dialog: tick "Share audio").
 * It's analysed once, offline, into 100 values a second: overall level, bass, mid and high, and the beats (the
 * detected hits, or a steady grid at the detected or a typed BPM). Everything the picture does with the sound
 * reads those arrays at the composition time (`Sound.values`, `Sound.beats`), so the render matches the preview.
 *
 * Live mode: while recording, or while an input is open and the sound is on, the preview reacts to what the input
 * hears right now. A render always uses the analysed track (record first). Its Gain (`Sound.gain`, dB, kept by this
 * browser for each input by name) lifts the levels and what counts as sound at all; a recording is kept as it came in.
 *
 * Trigger lines: bass, mid and high each have a line (`Sound.line`: `audio.lines`, else AUDIO_LINES). A reaction with
 * `how: 'trigger'` fires once as its band comes up over the line, and again only after the band has dropped a
 * way below it (REARM); one without follows the level, as reactions always did. The crossings are worked out from the
 * analysis (`Sound.crossTimes`), so a render has the preview's. A line the user has placed also decides the hits that
 * swaps and live sources ask for (`hitTimes`, `updateLive`); until then the detector does, as before there were lines.
 *
 * Tempo and count: a typed or tapped BPM (`Sound.tap`) is a steady grid of beats, with a track or without one
 * (the BPM mode: no sound at all, just beats), anchored on `audio.downbeat` (a beat counted as 1). Beats are
 * counted 1 to `audio.count` (`Sound.countAt`); a reaction's `steps` and the swaps' `syncSteps` are a bit per
 * count position, and an effect fires only on the beats whose bit is set (`Sound.stepOn`). Bass, mid and high
 * hits (`Sound.hitTimes`) are peaks in each band's own onsets; swaps can be made to land only on them
 * (`swaps.sync`, `Sound.syncTimes`). With live input and a typed or tapped BPM, the grid gives the beats (steady
 * count); with BPM 0 the live input's detected beats do.
 *
 * Glitch reactions (pixel sort, heavy glitch, waves, pixelate, static) borrow the transition painters
 * (transitions.js) with the cell's own picture on both sides, at the reaction's strength.
 *
 * The track isn't saved with the project (only its name and settings), except by Save with clips (bundle.js);
 * otherwise load it again after reopening.
 */
'use strict';

/* what reacts, and to what: name → label (new ones at the end) */
const REACT_TARGETS = {
  pulse: 'Zoom pulse',
  flash: 'Flash',
  glitch: 'VHS glitch',
  grain: 'Grain',
  shake: 'Shake',
  sort: 'Pixel sort',
  heavy: 'Heavy glitch',
  rgb: 'RGB split',
  waves: 'Waves',
  pixelate: 'Pixelate',
  static: 'Static',
  invert: 'Invert',
  countColour: 'Countdown colour',
  countClear: 'Countdown see-through',
};
/* those drawn elsewhere: pushed into the Look (reactProject), or in the countdown's digits (Countdown.skin) */
const REACT_ELSEWHERE = ['glitch', 'grain', 'countColour', 'countClear'];
/* reactions drawn by a transition painter (transitions.js) over the cell's own picture: name → painter */
const REACT_PAINTERS = {
  sort: 'pixelsort',
  heavy: 'glitch',
  waves: 'waves',
  pixelate: 'pixelate',
  static: 'storm',
};
/* the bands with a trigger line, and where it is until the user moves it (0–1) */
const AUDIO_LINES = { bass: 0.75, mid: 0.8, high: 0.6 };
const AUDIO_INPUTS = { beat: 'Beat', bass: 'Bass', mid: 'Mid', high: 'High', level: 'Level' };

const Sound = {
  RATE: 100, // analysis values per second
  STEPS_ALL: 0xffff, // every count position on
  COUNTS: [4, 8, 16],
  REARM: 0.87, //  a trigger fires again once its band has been under this share of its line…
  LINE_GAP: 0.12, // …and this many seconds after the last time
  TOP_HALF: 60, //  a live input: seconds until the loudest moment counts for half (what its levels are measured by)
  TOP_FLOOR: 3e-5, // and nothing quieter than this fills a bar: a silent room's noise
  GAIN_KEY: 'videoarray.gains', // localStorage: { input name: dB }
  GAIN_MOST: 36, // dB
  TAP_RESET: 2, // seconds without a tap start a new tempo
  taps: [], //     { wall, clock } of the taps so far
  ctx: null,
  buffer: null, //   the track (AudioBuffer)
  name: '',
  file: null, //     the file it came from (a recording's own), for Save with clips and to decode it again
  duration: 0, //    the track's length in seconds
  REST_AFTER: 10000, // ms after which a decoded track nothing plays is let go of (23 MB a minute)
  unreadable: false, // its file couldn't be decoded again (moved or changed on disk)
  analysis: null, // { level, bass, mid, high, onset (Float32Array), bpm, phase, duration }
  version: 0, //     bumped when the track changes: caches key on it
  rendering: false, // the export is reading: never use live values
  live: null, //     { stream, analyser, recorder, chunks, values, beats, recording }

  context() {
    if (!this.ctx) this.ctx = new AudioContext();
    return this.ctx;
  },

  /* The composition time the sound is heard at now: the Clock's, or while the transport is paused the Live view's preview's
     own (it runs on, UI.liveClock). A track stands still with the transport. */
  time() {
    const own = UI.liveClock();
    return own === null || (!this.live && this.input() === 'file') ? Clock.time : own;
  },

  /* What the project listens to, one thing at a time: 'file' (the track), 'bpm' or 'none'. A live input stands in front
     of it while it's open (`live`); a render can't hear that, and goes by this. */
  input(project = Project.data) {
    const { input, name, bpm, bpmOn } = project.audio;
    if (input) return input;
    if (name) return 'file'; // (a project from before there was a choice)
    return bpm > 0 && bpmOn !== false ? 'bpm' : this.loaded ? 'file' : 'none';
  },

  /* the project uses a track that's loaded */
  active(project = Project.data) {
    return !!(project.audio.on && this.loaded && this.input(project) === 'file');
  },

  /* A track is loaded, and it's this project's: one left from the project before counts only where this one names none
     (a new one started with a track loaded). `buffer`, its decoded sound, may still be null: it is only kept while something can play
     it (rest), and decoded again from `file` (decode). The beats and the reactions need only `analysis`. */
  get loaded() {
    const name = Project.data && Project.data.audio.name;
    return !!(this.file && this.analysis && (!name || name === this.name));
  },

  /* The project names the track it goes by, also one that was loaded before it began: it's saved and found by name. */
  nameTrack() {
    const { audio } = Project.data;
    if (!audio.name && this.active()) audio.name = this.name;
  },

  /* can something play the decoded track now? */
  wanted(project = Project.data) {
    return this.rendering || (this.active(project) && project.audio.monitor);
  },

  /* After the sound settings changed: decode the track if it can be played now, or let it go a little later. */
  restSoon() {
    clearTimeout(this.restTimer);
    if (!this.loaded) return;
    if (this.wanted()) this.decode().catch(() => {});
    else if (this.buffer)
      this.restTimer = setTimeout(() => {
        if (this.wanted() || !this.loaded) return;
        this.stopPlayback();
        this.buffer = null;
      }, this.REST_AFTER);
  },

  /* The decoded track, ready to play or render (once, however many ask). */
  decode() {
    if (this.buffer || !this.loaded) return Promise.resolve();
    if (this.unreadable) return Promise.reject(new Error(this.LOST));
    if (!this.decoding) {
      const file = this.file;
      const decoding = (this.decoding = file
        .arrayBuffer()
        .then((data) => this.context().decodeAudioData(data))
        .then(
          (buffer) => {
            if (this.file === file) this.buffer = buffer;
          },
          () => {
            if (this.file !== file) return;
            this.unreadable = true;
            Bus.emit('sound');
            throw new Error(this.LOST);
          }
        )
        .finally(() => {
          if (this.decoding === decoding) this.decoding = null;
        }));
    }
    return this.decoding;
  },
  LOST: "The track's file can't be read any more: load it again.",

  /* ── loading ── */
  /* `restored`: the name of the project's own track, coming back from a saved project (Bundle) */
  async loadFile(file, restored = '') {
    const data = await file.arrayBuffer();
    const buffer = await this.context().decodeAudioData(data);
    await this.setTrack(buffer, restored || file.name, file, !restored);
  },

  /* Use a decoded track as the soundtrack. `file`: what it was decoded from. `turnOn` false leaves the project's
     sound settings alone. */
  async setTrack(buffer, name, file, turnOn = true) {
    // analyse first: the rest of the app treats `buffer` as ready to use
    const analysis = await this.analyse(buffer);
    this.stopPlayback();
    this.buffer = buffer;
    this.duration = buffer.duration;
    this.unreadable = false;
    this.decoding = null;
    this.name = name;
    this.file = file;
    this.analysis = analysis;
    this.version++;
    this.beatCache = null;
    Schedule.mediaChanged(); // swaps timed to beats
    if (turnOn) {
      const audio = Project.data.audio;
      if (audio.name !== name) audio.track = { bpm: 0, downbeat: null };
      Object.assign(audio, { name, on: true, input: 'file' });
      Project.changed('audio');
    }
    Bus.emit('sound');
  },

  /* Take the track away. */
  clear() {
    this.stopPlayback();
    this.buffer = null;
    this.file = null;
    this.analysis = null;
    this.name = '';
    this.version++;
    this.beatCache = null;
    Schedule.mediaChanged();
    Object.assign(Project.data.audio, { name: '', track: { bpm: 0, downbeat: null } });
    Project.changed('audio');
    Bus.emit('sound');
  },

  /* ── analysis ── */

  /* the track → { level, bass, mid, high (0–1), onset, bpm, phase (seconds), duration }; the arrays hold RATE
     values a second */
  async analyse(buffer) {
    const rate = 22050; // plenty for loudness and beats
    const length = Math.ceil(buffer.duration * rate);
    if (!length) throw new Error('The track is empty.');
    const [full, bass, mid, high] = await Promise.all([
      this.band(buffer, rate, length, null),
      this.band(buffer, rate, length, ['lowpass', 160]),
      this.band(buffer, rate, length, ['bandpass', 1200, 0.6]),
      this.band(buffer, rate, length, ['highpass', 4000]),
    ]);
    const hop = rate / this.RATE; // samples per value
    const frames = Math.ceil(length / hop);
    const raw = {
      level: this.loudness(full, frames, hop),
      bass: this.loudness(bass, frames, hop),
      mid: this.loudness(mid, frames, hop),
      high: this.loudness(high, frames, hop),
    };
    const onset = this.onsets(raw, frames);
    const tempo = this.tempo(onset, frames);
    // each band's own onsets (how much it jumps), for bass / mid / high hits
    const bandOnset = {};
    for (const key of ['bass', 'mid', 'high']) {
      const values = raw[key];
      const out = (bandOnset[key] = new Float32Array(frames));
      for (let i = 1; i < frames; i++) out[i] = Math.max(0, Math.sqrt(values[i]) - Math.sqrt(values[i - 1]));
    }
    return {
      level: this.levels(raw.level),
      bass: this.levels(raw.bass),
      mid: this.levels(raw.mid),
      high: this.levels(raw.high),
      onset,
      bandOnset,
      bpm: Math.round(((60 * this.RATE) / tempo.lag) * 10) / 10,
      phase: tempo.phase / this.RATE,
      duration: buffer.duration,
    };
  },

  /* the track mixed down to one channel at `rate`, through a filter ([type, frequency, Q]) or none */
  async band(buffer, rate, length, filter) {
    const offline = new OfflineAudioContext(1, length, rate);
    const source = offline.createBufferSource();
    source.buffer = buffer; // resampled and mixed down by the context
    let node = source;
    if (filter) {
      const biquad = offline.createBiquadFilter();
      Object.assign(biquad, { type: filter[0] });
      biquad.frequency.value = filter[1];
      biquad.Q.value = filter[2] || 0.707;
      source.connect(biquad);
      node = biquad;
    }
    node.connect(offline.destination);
    source.start();
    return (await offline.startRendering()).getChannelData(0);
  },

  /* the loudness (root mean square) of each stretch of `hop` samples */
  loudness(signal, frames, hop) {
    const out = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      let sum = 0;
      const from = Math.floor(i * hop);
      const to = Math.min(signal.length, Math.floor((i + 1) * hop));
      for (let j = from; j < to; j++) sum += signal[j] * signal[j];
      out[i] = Math.sqrt(sum / Math.max(1, to - from));
    }
    return out;
  },

  /* onset strength: how much the (mostly bass) energy jumps from one value to the next */
  onsets(raw, frames) {
    const onset = new Float32Array(frames);
    for (let i = 1; i < frames; i++) {
      const now = Math.sqrt(raw.bass[i]) * 0.7 + Math.sqrt(raw.level[i]) * 0.3;
      const before = Math.sqrt(raw.bass[i - 1]) * 0.7 + Math.sqrt(raw.level[i - 1]) * 0.3;
      onset[i] = Math.max(0, now - before);
    }
    return onset;
  },

  /* 0–1 levels: scaled to the loud end of the track, falling back slowly so pulses stay visible */
  levels(values) {
    const sorted = Float32Array.from(values).sort();
    const top = sorted[Math.floor(sorted.length * 0.98)] || 1e-9;
    const out = new Float32Array(values.length);
    let held = 0;
    for (let i = 0; i < values.length; i++) {
      held = Math.max(Math.min(1, values[i] / top), held * 0.9);
      out[i] = held;
    }
    return out;
  },

  /* the tempo: the onset pattern repeats every beat. Tries 70–180 BPM → { lag: values per beat, phase: the
     value the beats line up on } */
  tempo(onset, frames) {
    let lag = 50;
    let best = -1;
    for (
      let tryLag = Math.round((60 / 180) * this.RATE);
      tryLag <= Math.round((60 / 70) * this.RATE);
      tryLag++
    ) {
      let score = 0;
      for (let i = tryLag; i < frames; i++) score += onset[i] * onset[i - tryLag];
      // a slight preference for 90–140 BPM, where most music sits
      const bpm = (60 * this.RATE) / tryLag;
      score *= bpm >= 90 && bpm <= 140 ? 1.08 : 1;
      if (score > best) {
        best = score;
        lag = tryLag;
      }
    }
    let phase = 0;
    best = -1;
    for (let tryPhase = 0; tryPhase < lag; tryPhase++) {
      let score = 0;
      for (let i = tryPhase; i < frames; i += lag) score += onset[i];
      if (score > best) {
        best = score;
        phase = tryPhase;
      }
    }
    return { lag, phase };
  },

  /* ── reading: beats and levels at composition time ── */

  /* the BPM that's set: the BPM input's, or the track's own where it's known (a test track's, or one typed for it in an
     older project); else 0: the tempo detected, or none */
  typedBpm(project) {
    const { bpm, track } = project.audio;
    const input = this.input(project);
    return Math.max(0, (input === 'bpm' ? bpm : input === 'file' && track ? track.bpm : 0) || 0);
  },

  /* the composition time of the beat counted as the 1 (the BPM's or the track's), or null */
  downbeat(project) {
    const { downbeat, track } = project.audio;
    return (this.input(project) === 'file' ? track && track.downbeat : downbeat) ?? null;
  },

  /* there are beats: a loaded track, or a BPM that's set (the input, or of a track not loaded yet) */
  tempoOn(project = Project.data) {
    return !!(project.audio.on && (this.active(project) || this.typedBpm(project) > 0));
  },

  /* the steady grid's beat length in seconds and the time of one of its beats, or null (detected hits, or no
     tempo at all) */
  grid(project) {
    const audio = project.audio;
    const track = this.active(project);
    if (track && audio.beatSource === 'hits') return null;
    const bpm = this.typedBpm(project) > 0 ? this.typedBpm(project) : track ? this.analysis.bpm : 0;
    if (!(bpm > 0)) return null;
    const period = 60 / bpm;
    const downbeat = this.downbeat(project);
    if (this.typedBpm(project) > 0 && downbeat !== null) return { period, anchor: downbeat };
    const a = this.analysis;
    if (!track) return { period, anchor: 0 };
    return { period, anchor: (this.typedBpm(project) > 0 ? a.phase % period : a.phase) - audio.offset };
  },

  /* In a Show the time never ends, so beats are listed an hour or so ahead, and the list grows with the hours: up to
     here (seconds); 0 in a Clip. */
  horizon(project) {
    return showing(project) ? 3600 * Math.ceil((Math.max(0, Clock.time) + 900) / 3600) : 0;
  },

  /* …and a loaded track plays over and over: its `times` once a lap, up to the horizon (`lap`: how many a lap has) */
  lapped(project, times) {
    const end = this.horizon(project);
    const long = this.analysis.duration;
    if (!end || !times.length || !(long > 0.1)) return times;
    const out = [];
    for (let from = 0; from - project.audio.offset < end; from += long)
      for (const time of times) out.push(time + from);
    out.lap = times.length;
    return out;
  },
  /* the place in the track at composition time `time`, in seconds */
  trackTime(project, time) {
    const at = time + project.audio.offset;
    const long = this.analysis ? this.analysis.duration : 0;
    return at >= long && long > 0 && showing(project) ? at % long : at;
  },

  /* beat times in composition seconds (the track's offset applied), sorted */
  beats(project = Project.data) {
    if (!this.tempoOn(project)) return [];
    const audio = project.audio;
    const track = this.active(project);
    // (a BPM goes on for as long as the Live view's preview runs, paused: its own clock knows no end)
    const own = track || this.rendering ? null : UI.liveClock();
    const horizon = Math.max(this.horizon(project), own > 540 ? 3600 * Math.ceil((own + 900) / 3600) : 0);
    const { offset, beatSource, sensitivity } = audio;
    const [typed, downbeat] = [this.typedBpm(project), this.downbeat(project)];
    const { version } = this;
    // (asked for a hundred times a frame: compared one by one, not as a text)
    const kept = this.beatCache;
    if (
      kept &&
      kept.version === version &&
      kept.track === track &&
      kept.offset === offset &&
      kept.beatSource === beatSource &&
      kept.typed === typed &&
      kept.sensitivity === sensitivity &&
      kept.downbeat === downbeat &&
      kept.length === project.exportDuration &&
      kept.horizon === horizon
    )
      return kept.times;
    const a = this.analysis;
    let times = [];
    if (track && audio.beatSource === 'hits') {
      times = this.peaks(a.onset, audio.sensitivity, audio.offset);
    } else if (track && !(this.typedBpm(project) > 0 && this.downbeat(project) !== null)) {
      // (as it always was: the swaps of saved projects time themselves on these)
      const bpm = this.typedBpm(project) > 0 ? this.typedBpm(project) : a.bpm;
      const period = 60 / bpm;
      const phase = this.typedBpm(project) > 0 ? a.phase % period : a.phase;
      for (let time = phase; time < a.duration; time += period) times.push(time - audio.offset);
    } else {
      // a tapped or typed grid: over the track, or without one from 0 to well past the render's end
      const { period, anchor } = this.grid(project);
      const from = track ? -audio.offset : 0;
      const to = track
        ? a.duration - audio.offset
        : Math.max(600, (project.exportDuration || 0) + 60, horizon);
      for (let k = Math.ceil((from - anchor) / period - 1e-9); anchor + k * period < to; k++)
        times.push(anchor + k * period);
    }
    if (track) times = this.lapped(project, times);
    const length = project.exportDuration;
    this.beatCache = { version, track, offset, beatSource, typed, sensitivity, downbeat, length, horizon, times }; // prettier-ignore
    return times;
  },

  /* peaks in an onset strength that stand out from the second around them → composition times */
  peaks(onset, sensitivity, offset, floor = 1e-4) {
    const times = [];
    const window = this.RATE;
    const strictness = 3 - 1.8 * clamp(sensitivity, 0, 1);
    let sum = 0;
    let sumSq = 0;
    const n = onset.length;
    const prefix = new Float64Array(n + 1);
    const prefixSq = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      sum += onset[i];
      sumSq += onset[i] * onset[i];
      prefix[i + 1] = sum;
      prefixSq[i + 1] = sumSq;
    }
    let last = -Infinity;
    for (let i = 1; i < n - 1; i++) {
      const value = onset[i];
      if (value <= onset[i - 1] || value < onset[i + 1]) continue;
      const from = Math.max(0, i - window);
      const to = Math.min(n, i + window);
      const count = to - from;
      const mean = (prefix[to] - prefix[from]) / count;
      const variance = Math.max(0, (prefixSq[to] - prefixSq[from]) / count - mean * mean);
      if (value < mean + strictness * Math.sqrt(variance) || value < floor) continue;
      const time = i / this.RATE;
      if (time - last < 0.11) continue;
      last = time;
      times.push(time - offset);
    }
    return times;
  },

  /* bass, mid or high hits: peaks in that band's onsets, in composition seconds (a loaded track only) */
  hitTimes(project, band) {
    if (!this.active(project) || !this.analysis.bandOnset) return [];
    if (this.placed(project, band)) return this.crossTimes(project, band);
    const audio = project.audio;
    const key = `${this.version}|${band}|${audio.offset}|${audio.sensitivity}|${this.horizon(project)}`;
    this.hitCache ||= new Map();
    let times = this.hitCache.get(key);
    if (!times) {
      if (this.hitCache.size > 12) this.hitCache.clear();
      // a hit must also be loud for the track: a quiet stretch's small bumps don't count
      const onset = this.analysis.bandOnset[band];
      const sorted = Float32Array.from(onset).sort();
      const top = sorted[Math.floor(sorted.length * 0.995)] || 0;
      const floor = Math.max(1e-4, top * (0.35 - 0.3 * clamp(audio.sensitivity, 0, 1)));
      times = this.lapped(project, this.peaks(onset, audio.sensitivity, audio.offset, floor));
      this.hitCache.set(key, times);
    }
    return times;
  },

  /* has the user placed this band's trigger line? */
  placed(project, band) {
    const { lines } = project.audio;
    return !!lines && lines[band] > 0;
  },
  line(project, band) {
    return this.placed(project, band) ? project.audio.lines[band] : AUDIO_LINES[band];
  },
  /* Place a band's line, 0–1 (null: back where it was at first, and the hits are the detector's again). */
  setLine(band, place) {
    const { audio } = Project.data;
    audio.lines = { ...audio.lines, [band]: place === null ? null : clamp(place, 0.05, 0.98) };
    if (Project.data.swaps.sync === band) Schedule.mediaChanged();
    Project.changed('audio');
  },

  /* Does `band` fire now? `state`: { armed, at } of that band, `at` the last time it did, in the same seconds as `now`. */
  crossed(state, value, line, now) {
    if (value < line * this.REARM) state.armed = true;
    if (!state.armed || value < line || now - state.at < this.LINE_GAP) return false;
    state.armed = false;
    state.at = now;
    return true;
  },

  /* when the track's `band` comes up over its line, in composition seconds */
  crossTimes(project, band) {
    const { offset } = project.audio;
    const line = this.line(project, band);
    const horizon = this.horizon(project);
    const kept = (this.crossCache ||= {})[band];
    if (
      kept &&
      kept.version === this.version &&
      kept.line === line &&
      kept.offset === offset &&
      kept.horizon === horizon
    )
      return kept.times;
    const values = this.analysis[band];
    const state = { armed: true, at: -1 };
    let times = [];
    for (let i = 0; i < values.length; i++)
      if (this.crossed(state, values[i], line, i / this.RATE)) times.push(i / this.RATE - offset);
    times = this.lapped(project, times);
    this.crossCache[band] = { version: this.version, line, offset, horizon, times };
    return times;
  },

  /* how strongly each band's trigger goes now: 1 as it fires, gone in about half a second, as a beat is */
  fired(project, time) {
    const pulse = (since) => (since >= 0 ? Math.exp(-since / 0.12) : 0);
    const out = {};
    for (const band of Object.keys(AUDIO_LINES)) {
      if (this.liveOn()) {
        const { at } = this.live.over[band];
        out[band] = at >= 0 ? pulse(this.context().currentTime - at) : 0;
      } else {
        const times = this.crossTimes(project, band);
        const index = this.beatBefore(times, time);
        out[band] = index < 0 ? 0 : pulse(time - times[index]);
      }
    }
    return out;
  },

  /* A BPM and no sound: the plain drum pattern of lastHit (bass and mid take turns, high on the half beats) as levels. */
  made(project, time) {
    const out = {};
    for (const band of Object.keys(AUDIO_LINES)) {
      const hit = this.lastHit(project, time, band);
      out[band] = hit ? Math.exp(-Math.max(0, time - hit.time) / 0.12) : 0;
    }
    return out;
  },

  /* the times swaps may land on: beats, or bass / mid / high hits, kept only where the count position (of the
     beat, or of the beat the hit falls in) has its bit in `steps` */
  syncTimes(project, source, steps = this.STEPS_ALL) {
    const beats = this.beats(project);
    const times = source === 'beat' || !source ? beats : this.hitTimes(project, source);
    const mask = this.mask(project, steps);
    if (mask === this.mask(project, this.STEPS_ALL) || !beats.length) return times;
    return times.filter((time) => {
      const beat = this.beatBefore(beats, time + 0.02); // a hit a hair early still counts as on its beat
      return beat >= 0 && (mask >> this.position(project, beats, beat)) & 1;
    });
  },

  /* the index of the latest of `times` at or before `time`, or -1 */
  beatBefore(times, time) {
    let low = 0;
    let high = times.length - 1;
    if (high < 0 || times[0] > time) return -1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (times[mid] <= time) low = mid;
      else high = mid - 1;
    }
    return low;
  },

  /* steps cut to the count: bits past the count are dropped */
  mask(project, steps) {
    const count = this.count(project);
    return (steps === undefined || steps === null ? this.STEPS_ALL : steps) & ((1 << count) - 1);
  },

  count(project) {
    return this.COUNTS.includes(project.audio.count) ? project.audio.count : 8;
  },

  /* beat `index` of `times` → its place in the count, 0 (the 1) to count − 1. On a steady grid it's measured
     from the downbeat; otherwise beats are counted from the downbeat's (or the first) beat. */
  position(project, times, index) {
    if (times.lap) index %= times.lap; // (a Show's track, starting again: the count too)
    const count = this.count(project);
    const downbeat = this.downbeat(project);
    const hasDown = downbeat !== null;
    const grid = this.grid(project);
    if (grid && hasDown) {
      const k = Math.round((times[index] - downbeat) / grid.period);
      return ((k % count) + count) % count;
    }
    const one = hasDown ? Math.max(0, this.beatBefore(times, downbeat + 0.05)) : 0;
    return (((index - one) % count) + count) % count;
  },

  /* a live input is on and has heard beats: they are the ones that count */
  liveBeats() {
    return this.liveOn() && !!this.live.beats.length;
  },
  /* …or at least a hit in a band */
  liveHeard() {
    return this.liveBeats() || (this.liveOn() && Object.values(this.live.hits).some((hit) => hit.count > 0));
  },

  /* the latest beat at or before `time` → { index, time }, or null (a live input's with `gap`: seconds to the next) */
  lastBeat(project, time) {
    if (this.liveBeats(project)) {
      // (a frame is drawn at its own time, a little before what was heard last: the beat then may be the one before)
      const { beats, count } = this.live;
      const n = Math.max(
        0,
        beats.findLastIndex(({ clock }) => clock <= time + 1e-6)
      );
      return {
        index: count - (beats.length - 1 - n),
        time: Math.min(time, beats[n].clock),
        gap: beats[n].gap,
      };
    }
    const times = this.beats(project);
    const index = this.beatBefore(times, time);
    return index < 0 ? null : { index, time: times[index] };
  },

  /* The latest hit at or before `time` → { index, time }, or null. `source`: 'beat', or 'bass' | 'mid' | 'high': the
     track's hits in that band, the live input's, or with neither a plain drum pattern on the beats (every other beat,
     the ones between, and half beats). `beat`: the latest beat, where the caller has one of its own. */
  lastHit(project, time, source, beat = this.lastBeat(project, time)) {
    if (source !== 'beat' && this.liveOn()) {
      const hit = this.live.hits[source];
      return hit.count ? { index: hit.count, time: Math.min(time, hit.clock) } : null;
    }
    if (this.liveOn() && !this.liveBeats()) return null; // (none heard yet)
    if (source !== 'beat' && this.active(project)) {
      const times = this.hitTimes(project, source);
      const index = this.beatBefore(times, time);
      return index < 0 ? null : { index, time: times[index] };
    }
    if (!beat || beat.index < 0) return null;
    if (source === 'beat') return beat;
    const beats = this.beats(project);
    const length = beats.length > 1 ? beats[1] - beats[0] : 0.5;
    if (source === 'high') {
      const half = time - beat.time >= length / 2 ? 1 : 0;
      return { index: beat.index * 2 + half, time: beat.time + (half * length) / 2 };
    }
    const odd = source === 'mid' ? 1 : 0;
    const back = (beat.index + odd) % 2; // the beat before was the one
    if (beat.index - back < 0) return null;
    return { index: (beat.index - back) >> 1, time: beat.time - back * length };
  },

  /* a live input's latest hits, the newest last → [{ index, clock, flow }] (clock: composition time; flow: beats gone
     by then, Generators.flowAt), or null when `source` doesn't come from one */
  liveHits(project, source) {
    if (source === 'beat') return this.liveBeats(project) ? this.live.recent.beat : null;
    return this.liveOn() ? this.live.recent[source] : null;
  },

  /* The times of all hits from `from` to `to`, sorted (what lastHit goes through one by one; `source` as there). A live
     input's own are those it heard then. */
  hitsBetween(project, source, from, to) {
    if (this.liveOn()) {
      if (source === 'beat' && !this.liveBeats()) return [];
      // (paused, all it hears is at the playhead: that's no time gone by)
      return this.live.times[source].map(({ clock }) => clock).filter((at) => at >= from - 1e-6 && at < to);
    }
    const track = this.active(project);
    const times = track && source !== 'beat' ? this.hitTimes(project, source) : this.beats(project);
    const first = this.beatBefore(times, from - 1e-6) + 1;
    const last = this.beatBefore(times, to + 1e-6) + 1;
    if (track || source === 'beat') return Array.from(times.slice(first, last));
    if (source !== 'high') return Array.from(times.slice(first, last)).filter((_, i) => (first + i) % 2 === (source === 'mid' ? 1 : 0)); // prettier-ignore
    const half = times.length > 1 ? (times[1] - times[0]) / 2 : 0.25;
    return Array.from(times.slice(Math.max(0, first - 1), last))
      .flatMap((at) => [at, at + half])
      .filter((at) => at >= from - 1e-6 && at <= to + 1e-6);
  },

  /* where the count is at `time` → { position (0 = the 1), count, index } or null (no beat yet, or no tempo) */
  countAt(project, time) {
    const count = this.count(project);
    if (this.liveBeats(project)) {
      const { index } = this.lastBeat(project, time);
      return { position: (((index - this.live.one) % count) + count) % count, count, index };
    }
    const times = this.beats(project);
    const index = this.beatBefore(times, time);
    if (index < 0) return null;
    return { position: this.position(project, times, index), count, index };
  },

  /* does an effect with these steps fire at `time`? (always, with every step on or no tempo) */
  stepOn(project, steps, time, count = undefined) {
    const mask = this.mask(project, steps);
    if (mask === this.mask(project, this.STEPS_ALL)) return true;
    if (count === undefined) count = this.countAt(project, time);
    if (!count) return !this.tempoOn(project) && !this.liveOn();
    return !!((mask >> count.position) & 1);
  },

  /* the tempo shown: the live input's (from its last beats), the BPM that's set, or the track's */
  bpmNow(project) {
    if (this.liveOn()) return this.liveBpm();
    if (!project.audio.on) return 0;
    if (this.typedBpm(project) > 0) return this.typedBpm(project);
    return this.active(project) ? this.analysis.bpm : 0;
  },

  /* the live input's tempo (followTempo); 0 until one was found */
  liveBpm() {
    return this.live && this.live.found ? Math.round(600 / this.live.period) / 10 : 0;
  },

  /* ── a live input's beats ──
     What it hears are thumps: some early, some late, some missing, some no beat at all. Movement can't hang on those (it
     skipped ahead at an early one and stood still till a late one), so they only steer a count of its own: beats that come
     one after another, each as long as was said when it began (`gap`), so what goes by them never jumps (Generators.flowAt).
     `live.period` is the tempo the thumps have, `live.beats` the count, `live.thumps` the thumps. What flashes goes by
     the thumps themselves (`sinceThump`, `values.beat`). The thumps are kept in the audio clock's time, which goes on through
     a pause, the beats in composition time. */
  TEMPO: { slow: 70, fast: 180, back: 8, needs: 6, sure: 0.65, bend: 0.12, hold: 4 },

  /* the tempo of the thumps: the one at whose beats most of them fall → `live.period`, and how far (seconds, −½ to ½ a
     beat) they come after beats counted from `from`; 0 while they have no tempo */
  followTempo(live, from) {
    const { slow, fast, back, needs, sure } = this.TEMPO;
    const thumps = live.thumps.filter((at) => at > from - back);
    if (thumps.length < needs) return 0;
    const fit = (period) => {
      let [x, y, all] = [0, 0, 0];
      for (const at of thumps) {
        const weight = Math.pow(0.5, (from - at) / (back / 2));
        const turn = ((at - from) / period) * 2 * Math.PI;
        x += weight * Math.cos(turn);
        y += weight * Math.sin(turn);
        all += weight;
      }
      return { period, late: (Math.atan2(y, x) / (2 * Math.PI)) * period, how: Math.hypot(x, y) / all };
    };
    // (the slowest that does nearly as well: at double the tempo those between two beats would fall on one too)
    const all = [];
    for (let bpm = slow; bpm <= fast; bpm += 0.5) all.push(fit(60 / bpm));
    const most = Math.max(...all.map(({ how }) => how));
    if (most < sure) return 0;
    const first = all.findIndex(({ how }) => how > most * 0.75);
    let best = all[first]; // …and the top of that hill
    for (let i = first + 1; i < all.length && all[i].how >= best.how; i++) best = all[i];
    const kept = live.found && fit(live.period);
    // (no wavering between two as good, but down from double the tempo as soon as that will do)
    if (kept && kept.how > best.how - 0.02 && best.period < live.period * 1.1) best = kept;
    live.period = best.period;
    live.found = true;
    // (about half a beat off is as far one way as the other: always the same way, or it would stay there)
    return best.late < -0.35 * best.period ? best.late + best.period : best.late;
  },

  /* The count goes on to `clock` → is there a new beat? It begins with a thump, and stops when none came for a while. */
  tick(live, clock, now) {
    const { bend, hold } = this.TEMPO;
    const heard = live.thumps.length ? live.thumps[live.thumps.length - 1] : -Infinity;
    const last = live.beats[live.beats.length - 1];
    let at = last ? last.clock + last.gap : clock;
    if (clock < at || now - heard > hold) return false;
    if (clock - at > 0.1) at = clock; // (it had stopped)
    const late = this.followTempo(live, now - (clock - at));
    // towards the tempo and the thumps, a little a beat: a change of speed nobody sees
    const before = last ? last.gap : live.period;
    let gap = clamp(live.period, before * (1 - bend), before * (1 + bend));
    gap += clamp(late * 0.3, -bend * gap, bend * gap);
    live.beats.push({ clock: at, gap });
    if (live.beats.length > 64) live.beats.shift();
    live.count++;
    return true;
  },

  /* seconds since what flashes on the beat was set off: a live input's latest thump, else `beat` */
  sinceThump(project, time, beat) {
    const live = this.liveBeats(project) && !GenScenes.past ? this.live : null;
    return live && live.lastBeat >= 0 ? this.context().currentTime - live.lastBeat : time - beat.time;
  },

  /* Tap tempo: each tap is a beat; from the second one on, the BPM is the taps' average and the first tap of the
     run is the 1. A pause of TAP_RESET seconds starts a new run. It turns the sound on. Only for the BPM input, or with
     none picked (then it's picked): a T pressed by mistake never takes the place of a track or a live input. */
  tap() {
    if (this.live || this.input() === 'file') return 0;
    const wall = performance.now() / 1000;
    const last = this.taps[this.taps.length - 1];
    if (!last || wall - last.wall > this.TAP_RESET) this.taps = [];
    this.taps.push({ wall, clock: this.time() });
    if (this.taps.length > 16) this.taps.shift();
    const n = this.taps.length;
    if (n < 2) return 0;
    const first = this.taps[0];
    const period = (wall - first.wall) / (n - 1);
    const bpm = Math.round(clamp(60 / period, 30, 300) * 10) / 10;
    const audio = Project.data.audio;
    audio.on = true;
    audio.input = 'bpm';
    audio.bpm = bpm;
    // the last tap is a beat, n − 1 beats after the 1
    audio.downbeat = Math.round((this.taps[n - 1].clock - (n - 1) * (60 / bpm)) * 1000) / 1000;
    this.beatCache = null;
    Schedule.mediaChanged();
    Project.changed('audio');
    Bus.emit('sound');
    return bpm;
  },

  /* Count the latest beat as the 1 (the live input's, or the grid's / track's). */
  setOne(project = Project.data) {
    if (this.liveBeats(project)) {
      this.live.one = this.live.count;
      return;
    }
    const beat = this.lastBeat(project, this.time());
    if (!beat) return;
    const downbeat = Math.round(beat.time * 1000) / 1000;
    if (this.input(project) === 'file') project.audio.track = { ...project.audio.track, downbeat };
    else project.audio.downbeat = downbeat;
    this.beatCache = null;
    Schedule.mediaChanged();
    Project.changed('audio', { apart: true });
  },

  /* → { level, bass, mid, high, beat } (each 0–1; beat is a pulse that dies away after each beat), with `fired`
     (each band's trigger, 0–1), and `made`: the pattern standing in for the bands where a BPM is all there is */
  values(project, time) {
    let values;
    if (this.liveOn()) {
      values = { ...this.live.values, fired: this.fired(project, time) };
    } else if (this.active(project)) {
      const a = this.analysis;
      const at = this.trackTime(project, time);
      const index = clamp(Math.floor(at * this.RATE), 0, a.level.length - 1);
      const inside = at >= 0 && at < a.duration;
      values = {
        level: inside ? a.level[index] : 0,
        bass: inside ? a.bass[index] : 0,
        mid: inside ? a.mid[index] : 0,
        high: inside ? a.high[index] : 0,
        fired: this.fired(project, time),
      };
    } else if (this.tempoOn(project)) {
      // a BPM alone. (The bands stay 0, so live sources draw as they always did; reactions and the bars use `made`.)
      const made = this.made(project, time);
      values = { level: 0, bass: 0, mid: 0, high: 0, made, fired: made };
    } else return null;
    if (!this.liveBeats(project)) {
      const beat = this.lastBeat(project, time);
      values.beat = beat ? Math.exp(-(time - beat.time) / 0.12) : 0;
      values.beatIndex = beat ? beat.index : -1;
    }
    values.count = this.countAt(project, time);
    return values;
  },

  /* ── what reacts: a copy of the project with the Look turned up, and the drawn effects ── */

  /* how much reaction `name` gets now: its amount × its input, or 0 */
  amount(project, values, name) {
    const r = project.audio.react[name];
    if (!r || !(r.amount > 0) || !values) return 0;
    if (!this.stepOn(project, r.steps, 0, values.count || null)) return 0;
    const from = !(r.input in AUDIO_LINES)
      ? values
      : r.how === 'trigger'
        ? values.fired
        : values.made || values;
    return r.amount * ((from && from[r.input]) || 0);
  },

  /* the picture reacts: a track, a live input, or a tempo */
  reacting(project) {
    return project.audio.on && (this.active(project) || this.liveOn() || this.tempoOn(project));
  },

  /* the project with the Look's VHS and grain pushed by the sound (null-safe: returns the project as is) */
  reactProject(project, time) {
    if (!this.reacting(project)) return project;
    const values = this.values(project, time);
    const glitch = this.amount(project, values, 'glitch');
    const grain = this.amount(project, values, 'grain');
    if (!glitch && !grain) return project;
    return {
      ...project,
      look: {
        ...project.look,
        vhs: clamp(project.look.vhs + glitch, 0, 1),
        grain: clamp(project.look.grain + grain, 0, 1),
      },
    };
  },

  /* zoom pulse, shake, the glitch reactions and flash, drawn from `source` (the cells' picture) over each
     cell. The glitches work on what's on ctx by then (pulse and shake included). */
  drawReactive(ctx, source, sourceScale, project, layout, time) {
    if (!this.reacting(project)) return;
    const values = this.values(project, time);
    const amounts = {};
    let any = false;
    for (const name of Object.keys(REACT_TARGETS)) {
      if (REACT_ELSEWHERE.includes(name)) continue;
      amounts[name] = Math.min(1, this.amount(project, values, name));
      any ||= amounts[name] > 0.01;
    }
    if (!any) return;
    const { pulse, flash, shake } = amounts;
    const audio = project.audio;
    // 'one': each beat picks one cell (seeded by the beat number)
    let only = -1;
    if (audio.spread === 'one') {
      const cells = layout.rects.map((rect, index) => (rect ? index : -1)).filter((index) => index >= 0);
      const pick = seededRandom(
        (project.look.seed ^ Math.imul((values.beatIndex || 0) + 3, 0x9e3779b1)) >>> 0
      )();
      only = cells[Math.floor(pick * cells.length)];
    }
    const frameNo = Math.floor(time * project.fps + 1e-6);
    const random = seededRandom((frameNo * 2654435761) >>> 0);
    layout.rects.forEach((rect, index) => {
      if (!rect || (only >= 0 && index !== only)) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.w, rect.h);
      ctx.clip();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if (pulse || shake) {
        const zoom = 1 + pulse * 0.25;
        const dx = (random() - 0.5) * rect.w * 0.06 * shake;
        const dy = (random() - 0.5) * rect.h * 0.06 * shake;
        const w = rect.w * zoom;
        const h = rect.h * zoom;
        ctx.drawImage(
          source,
          rect.x * sourceScale,
          rect.y * sourceScale,
          rect.w * sourceScale,
          rect.h * sourceScale,
          rect.x - (w - rect.w) / 2 + dx,
          rect.y - (h - rect.h) / 2 + dy,
          w,
          h
        );
      }
      ctx.restore();
      this.drawGlitches(ctx, rect, index, amounts, project, frameNo);
      if (flash) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(rect.x, rect.y, rect.w, rect.h);
        ctx.clip();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = clamp(flash * 0.7, 0, 1);
        ctx.fillStyle = audio.flashColour || '#ffffff';
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.restore();
      }
    });
  },

  /* The glitch reactions of one cell, each over what's on ctx so far: the cell is copied out of ctx's canvas
     and handed to a transition painter as both sides, at the reaction's strength (a painter is strongest at
     amount 0.5). RGB split and Invert are drawn here. */
  drawGlitches(ctx, rect, index, amounts, project, frameNo) {
    const names = ['sort', 'heavy', 'rgb', 'waves', 'pixelate', 'static', 'invert'].filter(
      (name) => amounts[name] > 0.01
    );
    if (!names.length) return;
    const m = ctx.getTransform();
    const scale = Math.abs(m.a) || 1;
    names.forEach((name, n) => {
      const strength = amounts[name];
      const random = Effects.random(project, index, frameNo, 40 + n);
      if (REACT_PAINTERS[name]) {
        const picture = Compositor.copyOf(ctx, rect, 2);
        Transitions.draw(
          ctx,
          REACT_PAINTERS[name],
          picture,
          picture,
          scale,
          rect,
          strength / 2,
          random,
          `react${index}`,
          project // Pixel sort follows its settings here too
        );
        return;
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.w, rect.h);
      ctx.clip();
      ctx.globalAlpha = 1;
      if (name === 'invert') {
        ctx.globalCompositeOperation = 'difference';
        ctx.globalAlpha = strength;
        ctx.fillStyle = '#fff';
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      } else if (name === 'rgb') {
        // red one way, blue the other, green where it was, added back together on black
        const picture = Compositor.copyOf(ctx, rect, 2);
        const sw = Math.max(1, Math.round(rect.w * scale));
        const sh = Math.max(1, Math.round(rect.h * scale));
        const shift = rect.w * 0.035 * strength * (0.6 + random() * 0.8);
        const lift = rect.h * 0.012 * strength * (random() - 0.5);
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#000';
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.globalCompositeOperation = 'lighter';
        Transitions.scale = scale;
        for (const [colour, dx, dy] of [
          ['#f00', -shift, lift],
          ['#0f0', 0, 0],
          ['#00f', shift, -lift],
        ]) {
          const channel = Transitions.buffer('rgbsplit', sw, sh);
          channel.ctx.drawImage(picture, 0, 0, sw, sh, 0, 0, sw, sh);
          channel.ctx.globalCompositeOperation = 'multiply';
          channel.ctx.fillStyle = colour;
          channel.ctx.fillRect(0, 0, sw, sh);
          channel.ctx.globalCompositeOperation = 'source-over';
          ctx.drawImage(channel.canvas, rect.x + dx, rect.y + dy, rect.w, rect.h);
        }
      }
      ctx.restore();
    });
  },

  /* ── playing the track with the preview ── */
  node: null,
  /* Keep the track playing in step with the preview, while it plays with "Play in preview" on. */
  sync(playing, time, project) {
    const want = playing && this.active(project) && !this.liveOn() && project.audio.monitor;
    if (!want) {
      this.stopPlayback();
      return;
    }
    if (!this.buffer) {
      this.decode().catch(() => {}); // it starts once decoded
      return;
    }
    const ctx = this.context();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const loop = showing(project); // over and over (trackTime)
    const at = this.trackTime(project, time);
    if (this.node) {
      let position = this.node.startAt + (ctx.currentTime - this.node.startedAt);
      if (loop) position = mod(position, this.buffer.duration);
      const { volume } = project.audio;
      if (Math.abs(position - at) < 0.12 && this.node.volume === volume && this.node.loop === loop) return;
      this.stopPlayback();
    }
    if (at >= this.buffer.duration) return;
    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    source.loop = loop;
    const gain = ctx.createGain();
    gain.gain.value = project.audio.volume;
    source.connect(gain).connect(ctx.destination);
    const from = Math.max(0, at);
    source.start(ctx.currentTime + Math.max(0, -at), from);
    // (a negative offset: the track starts -at seconds from now)
    this.node = {
      source,
      startedAt: ctx.currentTime + Math.max(0, -at),
      startAt: from,
      loop,
      volume: project.audio.volume,
    };
  },

  stopPlayback() {
    if (!this.node) return;
    try {
      this.node.source.stop();
    } catch {}
    this.node = null;
  },

  /* ── live input and recording ── */
  liveOn() {
    return !!(
      this.live &&
      this.live.analyser &&
      !this.rendering &&
      (this.live.recording || Project.data.audio.on)
    );
  },

  async inputs() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.filter((device) => device.kind === 'audioinput');
    } catch {
      return [];
    }
  },

  /* device: a deviceId, '' for the default input, or 'screen' for a tab's or the screen's sound. The one that was open
     goes once this one is there. */
  async openInput(device) {
    let stream;
    if (device === 'screen') {
      // Chrome only shares sound along with a picture; the picture is stopped at once. systemAudio asks it to offer
      // "Share system audio" for the whole screen (Windows, ChromeOS); a tab's sound works everywhere.
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        systemAudio: 'include',
        selfBrowserSurface: 'exclude',
        preferCurrentTab: false,
      });
      for (const track of stream.getVideoTracks()) track.stop();
      if (!stream.getAudioTracks().length)
        throw new Error('No sound was shared: tick "Share audio" (or "Share system audio") in the dialog.');
    } else {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: device ? { exact: device } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    }
    this.closeInput();
    const ctx = this.context();
    if (ctx.state === 'suspended') await ctx.resume();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.5;
    ctx.createMediaStreamSource(stream).connect(analyser);
    this.live = {
      hits: Object.fromEntries(
        ['bass', 'mid', 'high'].map((band) => [band, { average: 0, at: -1, clock: 0, count: 0 }])
      ),
      recent: { beat: [], bass: [], mid: [], high: [] }, // (liveHits)
      times: { beat: [], bass: [], mid: [], high: [] }, // {clock} of every hit, for hours (hitsBetween)
      stream,
      analyser,
      bins: new Float32Array(analyser.frequencyBinCount),
      values: { level: 0, bass: 0, mid: 0, high: 0, beat: 0, beatIndex: -1 },
      peaks: { level: 1e-6, bass: 1e-6, mid: 1e-6, high: 1e-6 }, // the loudest lately: what a hit is judged by
      tops: { level: 0, bass: 0, mid: 0, high: 0 }, // the loudest for longer: what the levels are measured by
      over: Object.fromEntries(Object.keys(AUDIO_LINES).map((band) => [band, { armed: true, at: -1 }])),
      heard: 0, //    when it last listened (audio clock),
      clock: null, // and the composition time then
      device, //      '' | a deviceId | 'screen'
      name: device === 'screen' ? 'Tab sound' : (stream.getAudioTracks()[0] || {}).label || 'Microphone',
      average: 0,
      thumps: [], //   when it heard one, lately (audio clock)
      heardThumps: 0, // …and how many so far
      period: 0.5, //  seconds a beat, as the thumps have it (followTempo)
      found: false, // …once they had a tempo
      beats: [], //    the count they steer (tick): { clock (composition time), gap (seconds to the next) }
      count: 0, //     beats so far
      one: 0, //       the beat count that was the 1 (Set 1)
      lastBeat: -1,
      recording: false,
    };
    this.live.gain = clamp(
      Number(Saved.read(this.GAIN_KEY, {})[this.gainName(this.live.name)]) || 0,
      0,
      this.GAIN_MOST
    );
    for (const track of stream.getAudioTracks()) track.onended = () => this.closeInput();
    // one input at a time: the BPM is off (a loaded track is what a render goes by, and what's back when this closes)
    Object.assign(Project.data.audio, { on: true, input: Project.data.audio.name ? 'file' : 'none' });
    Schedule.mediaChanged();
    Project.changed('audio');
    Bus.emit('sound');
  },

  /* The open input's gain in dB. The same device can be open as itself or as Chrome's default ("Default - …"). */
  gain() {
    return this.live ? this.live.gain || 0 : 0;
  },

  setGain(db) {
    if (!this.live) return;
    this.live.gain = clamp(db, 0, this.GAIN_MOST);
    const gains = Saved.read(this.GAIN_KEY, {});
    gains[this.gainName(this.live.name)] = this.live.gain;
    Saved.write(this.GAIN_KEY, gains);
  },

  gainName(name) {
    return name.replace(/^(Default|Communications) - /, '');
  },

  closeInput() {
    if (!this.live) return;
    if (this.live.recorder && this.live.recorder.state !== 'inactive') this.live.recorder.stop();
    for (const track of this.live.stream.getTracks()) track.stop();
    this.live = null;
    Bus.emit('sound');
  },

  /* The composition time jumped by `by` seconds (a seek, the Clip starting again, Live's preview going over to its own clock):
     what a live input heard stays as long ago as it was. */
  shiftLive(by) {
    const { beats, hits, recent, times } = this.live;
    for (const one of [beats, Object.values(hits), ...Object.values(recent), ...Object.values(times)].flat())
      one.clock += by;
  },

  /* Called every preview frame while an input is open: band levels and beats from what it hears now. While the
     transport is paused (and Live's preview isn't running on by itself) no time goes by for what moves, so no hit or beat
     moves it on either: only the levels, the trigger lines and the flashes go on. */
  updateLive(clockTime) {
    const live = this.live;
    if (!live) return;
    const ctx = this.context();
    live.analyser.getFloatFrequencyData(live.bins);
    const binHz = ctx.sampleRate / live.analyser.fftSize;
    const band = (low, high) => {
      let sum = 0;
      let count = 0;
      for (
        let i = Math.max(1, Math.floor(low / binHz));
        i <= Math.min(live.bins.length - 1, high / binHz);
        i++
      ) {
        sum += Math.pow(10, live.bins[i] / 20);
        count++;
      }
      return count ? sum / count : 0;
    };
    const raw = {
      bass: band(20, 160),
      mid: band(400, 2500),
      high: band(4000, 12000),
      level: band(20, 12000),
    };
    // the gain goes on after the loudest is found: before it, it would only raise what the levels are measured by
    const gain = Math.pow(10, this.gain() / 20);
    const floor = this.TOP_FLOOR / gain;
    const values = live.values;
    const now = ctx.currentTime;
    const gone = clamp(now - live.heard, 0, 1);
    const fade = Math.pow(0.5, gone / this.TOP_HALF);
    const jump = live.clock === null ? 0 : clockTime - live.clock;
    if (jump < 0 || jump > gone + 0.3) this.shiftLive(jump - Math.min(gone, 0.05));
    const moves = Clock.playing || UI.liveClock() !== null;
    live.heard = now;
    live.clock = clockTime;
    for (const key of ['level', 'bass', 'mid', 'high']) {
      live.peaks[key] = Math.max(raw[key], live.peaks[key] * 0.9995); // slowly forgets loud moments
      // the levels forget much slower, so a quiet stretch stays quiet and doesn't creep up over the trigger lines
      live.tops[key] = Math.max(raw[key], live.tops[key] * fade, this.TOP_FLOOR);
      values[key] = Math.max(clamp((raw[key] * gain) / live.tops[key], 0, 1), values[key] * 0.9);
    }
    const keep = (source, index) => {
      const list = live.recent[source];
      const beat = Generators.beatAt(Project.data, clockTime);
      const flow = Generators.flowAt(Project.data, clockTime, beat);
      // (a beat began a little before this frame)
      const clock = source === 'beat' ? beat.time : clockTime;
      list.push({ index, clock, flow: source === 'beat' ? index : flow, gap: beat.gap });
      if (list.length > 24) list.shift();
      live.times[source].push({ clock });
      if (live.times[source].length > 40000) live.times[source].shift();
    };
    // a hit: a band jumps well above its recent average
    const needs = 1.9 - 0.8 * clamp(Project.data.audio.sensitivity, 0, 1);
    for (const [key, hit] of Object.entries(live.hits)) {
      hit.average = hit.average * 0.92 + raw[key] * 0.08;
      const fires = this.crossed(live.over[key], values[key], this.line(Project.data, key), now);
      if (this.placed(Project.data, key)) {
        if (!fires) continue; // (the line decides, not the detector)
      } else if (
        raw[key] < hit.average * needs ||
        raw[key] < Math.max(live.peaks[key] * 0.3, floor) ||
        now - hit.at < 0.12
      )
        continue;
      hit.at = now;
      if (!moves) continue;
      Object.assign(hit, { clock: clockTime, count: hit.count + 1 });
      keep(key, hit.count);
    }
    // a thump: the bass, the same way. The beats are what they steer (tick).
    live.average = live.average * 0.95 + raw.bass * 0.05;
    const strictness = 1.9 - 0.8 * clamp(Project.data.audio.sensitivity, 0, 1);
    if (
      raw.bass > live.average * strictness &&
      raw.bass > Math.max(live.peaks.bass * 0.3, floor) && // (a paused tab, a silent room: no beats)
      now - live.lastBeat > 0.15
    ) {
      live.lastBeat = now;
      live.heardThumps++;
      live.thumps.push(now);
      if (live.thumps.length > 64) live.thumps.shift();
      if (!moves) this.followTempo(live, now); // (the BPM shown goes on)
      values.beatIndex = (values.beatIndex || 0) + 1;
    }
    if (moves && this.tick(live, clockTime, now)) keep('beat', live.count);
    values.beat = live.lastBeat >= 0 ? Math.exp(-(now - live.lastBeat) / 0.12) : 0;
  },

  /* Record the open input; the preview plays from the start so the recording lines up with time 0. */
  startRecording() {
    const live = this.live;
    if (!live || live.recording) return;
    live.chunks = [];
    live.recorder = new MediaRecorder(new MediaStream(live.stream.getAudioTracks()));
    live.recorder.ondataavailable = (event) => event.data.size && live.chunks.push(event.data);
    live.recording = true;
    live.recordStarted = new Date();
    live.recorder.start(250);
    Clock.seek(0);
    Clock.play();
    Bus.emit('sound');
  },

  /* Stop recording: what was recorded becomes the track. */
  async stopRecording() {
    const live = this.live;
    if (!live || !live.recording) return;
    const stopped = new Promise((resolve) => (live.recorder.onstop = resolve));
    live.recorder.stop();
    await stopped;
    live.recording = false;
    Clock.pause();
    const blob = new Blob(live.chunks, { type: live.recorder.mimeType });
    const buffer = await this.context().decodeAudioData(await blob.arrayBuffer());
    const stamp = live.recordStarted.toTimeString().slice(0, 8);
    Project.data.audio.offset = 0;
    await this.setTrack(buffer, `Recording ${stamp}`, blob);
  },

  /* ── export: the part of the track the render covers ── */

  /* `seconds` of the render's sound from composition time `from`, as an AudioBuffer (silence where the track
     doesn't reach), at the track's rate and channel count (stereo at most) */
  slice(project, from, seconds) {
    const buffer = this.buffer;
    const rate = buffer.sampleRate;
    const channels = Math.min(2, buffer.numberOfChannels);
    const length = Math.max(1, Math.round(seconds * rate));
    const out = new AudioBuffer({ length, numberOfChannels: channels, sampleRate: rate });
    const start = Math.round((from + project.audio.offset) * rate);
    const gain = project.audio.volume;
    for (let channel = 0; channel < channels; channel++) {
      const input = buffer.getChannelData(channel);
      const output = out.getChannelData(channel);
      for (let i = 0; i < length; i++) {
        const j = start + i;
        output[i] = j >= 0 && j < input.length ? input[j] * gain : 0;
      }
    }
    return out;
  },

  /* the render's sound as a 16-bit WAV file */
  wav(project) {
    const audio = this.slice(project, 0, project.exportDuration);
    const channels = Array.from({ length: audio.numberOfChannels }, (_, channel) =>
      Int16Array.from(audio.getChannelData(channel), (value) => {
        const v = clamp(value, -1, 1);
        return v < 0 ? v * 0x8000 : v * 0x7fff;
      })
    );
    return this.wavFile(channels, audio.sampleRate);
  },

  /* 16-bit samples, a list for each channel → a WAV file */
  wavFile(channels, rate) {
    const count = channels.length;
    const frames = channels[0].length;
    const header = new DataView(new ArrayBuffer(44));
    const text = (offset, value) =>
      [...value].forEach((c, i) => header.setUint8(offset + i, c.charCodeAt(0)));
    text(0, 'RIFF');
    header.setUint32(4, 36 + frames * count * 2, true);
    text(8, 'WAVEfmt ');
    header.setUint32(16, 16, true);
    header.setUint16(20, 1, true);
    header.setUint16(22, count, true);
    header.setUint32(24, rate, true);
    header.setUint32(28, rate * count * 2, true);
    header.setUint16(32, count * 2, true);
    header.setUint16(34, 16, true);
    text(36, 'data');
    header.setUint32(40, frames * count * 2, true);
    // (every computer Chrome runs on keeps the low byte first, as WAV does)
    let data = channels[0];
    if (count > 1) {
      data = new Int16Array(frames * count);
      channels.forEach((samples, c) => {
        for (let i = 0; i < frames; i++) data[i * count + c] = samples[i];
      });
    }
    return new Blob([header, data], { type: 'audio/wav' });
  },

  /* the render includes the sound */
  exporting(project) {
    return this.active(project) && project.audio.export;
  },
};

for (const name of ['project', 'sound', 'export']) Bus.on(name, () => Sound.restSoon());
