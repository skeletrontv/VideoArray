/* livetempo.js: the tempo of what a live input hears, and where its beats fall.
 *
 * Defines: LiveTempo
 *
 * A laptop's microphone hears hardly any bass, and the room as loudly as the music, so counting bass thumps finds no
 * tempo there. This listens to the whole sound instead: how much of it sets in at each moment (`hear`: every band by
 * its own lately usual loudness, so neither the level nor the gain matters), and twice a second at what distance the
 * last `BACK` seconds of that repeat themselves (`find`). A tempo has to stand out (`SURE`): noise and talk have none.
 * Everything here is in the audio clock's time. Sound.updateLive calls it, Sound.tick steers the beats by it.
 */
'use strict';

const LiveTempo = {
  RATE: 100, // values a second it compares
  BACK: 10, //  seconds it looks back over…
  LEAST: 4, //  …and at least has to have heard
  EVERY: 0.5, // seconds between two looks
  SLOW: 70, //  BPM
  FAST: 180,
  LOW: 60, //   Hz: the lowest band's bottom, and the highest's top
  HIGH: 10000,
  BANDS: 20,
  LOWS: 7, //   the lowest of them, up to 360 Hz: where the beat is, not between two (that's the hi-hats)
  MEAN: 2, //   seconds a band's usual loudness goes back
  NOTHING: 1e-7, // an amplitude below this is no sound
  SURE: 0.16, // how alike the sound has to be a beat, two, three and four later (1: the same)
  KEEP: 0.7, // a tempo that was found stays while it does this well against the best
  DELAY: 0.02, // seconds an onset is seen late: the analyser looks at 43 ms at once

  state() {
    return {
      onsets: [], //    { at, value, low }: how much set in, and of that among the lowest bands
      was: new Float32Array(this.BANDS),
      usual: new Float32Array(this.BANDS),
      last: -1,
      looked: 0,
      period: 0, //     seconds a beat; 0 until a tempo was found
      beat: 0, //       a time a beat falls on
      sure: -Infinity, // when it last was sure of it
      strong: Infinity, // what sets in on a beat, about
      struck: -Infinity, // …and when something did last, half as strong at least
    };
  },

  /* what the analyser's bins (dB, `binHz` apart) say at `now` */
  hear(state, bins, binHz, now) {
    const gone = now - state.last;
    if (gone <= 0) return;
    const fresh = state.last < 0;
    const jumped = gone > 0.25; // (the page was hidden: no telling what set in)
    state.last = now;
    const share = fresh ? 1 : 1 - Math.exp(-gone / this.MEAN);
    let value = 0;
    let lows = 0;
    let low = this.LOW;
    const step = Math.pow(this.HIGH / this.LOW, 1 / this.BANDS);
    for (let b = 0; b < this.BANDS; b++, low *= step) {
      const first = Math.max(1, Math.round(low / binHz));
      const end = Math.min(bins.length, Math.max(first + 1, Math.round((low * step) / binHz)));
      let sum = 0;
      for (let i = first; i < end; i++) sum += Math.pow(10, bins[i] / 20);
      const loud = sum / Math.max(1, end - first);
      state.usual[b] += (loud - state.usual[b]) * share;
      const level = Math.log1p((2 * loud) / (state.usual[b] + this.NOTHING));
      const more = Math.max(0, level - state.was[b]);
      value += more;
      if (b < this.LOWS) lows += more;
      state.was[b] = level;
    }
    if (jumped) value = lows = 0;
    if (value / this.BANDS > state.strong / 2) state.struck = now;
    state.onsets.push({ at: now, value: value / this.BANDS, low: lows / this.LOWS });
    while (state.onsets[0].at < now - this.BACK - 0.5) state.onsets.shift();
    if (now - state.looked >= this.EVERY || now < state.looked) {
      state.looked = now;
      this.find(state, now);
    }
  },

  /* the onsets (`key`: 'value' | 'low') of the last seconds, evenly spaced and a little blurred, around 0 → values, the last one at `now` */
  even(state, now, key) {
    const { onsets } = state;
    const n = Math.floor(Math.min(this.BACK, now - onsets[0].at) * this.RATE);
    if (n < this.LEAST * this.RATE) return null;
    const plain = new Float32Array(n);
    for (let i = 0, k = 0; i < n; i++) {
      const at = now - (n - 1 - i) / this.RATE;
      while (k < onsets.length - 2 && onsets[k + 1].at < at) k++;
      const [a, b] = [onsets[k], onsets[k + 1]];
      plain[i] = a[key] + (b[key] - a[key]) * clamp((at - a.at) / (b.at - a.at), 0, 1);
    }
    const out = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) {
      const p = (d) => plain[clamp(i + d, 0, n - 1)];
      out[i] = (p(-3) + p(3) + 2 * (p(-2) + p(2)) + 3 * (p(-1) + p(1)) + 4 * p(0)) / 16;
      mean += out[i] / n;
    }
    for (let i = 0; i < n; i++) out[i] -= mean;
    return out;
  },

  find(state, now) {
    const heard = this.even(state, now, 'value');
    if (!heard) return;
    const n = heard.length;
    let all = 0;
    let late = 0; // (of it in the last two seconds)
    for (let i = 0; i < n; i++) {
      all += heard[i] * heard[i];
      if (i >= n - 200) late += heard[i] * heard[i];
    }
    // (the music has stopped: what's left of it says nothing about now)
    if (all / n < 1e-6 || late / 200 < (0.15 * all) / n) return;
    // how alike it is `lag` values later
    const most = Math.min(n - 100, Math.ceil((4 * 60 * this.RATE) / this.SLOW) + 1);
    const alike = new Float32Array(most + 1);
    for (let lag = Math.floor((60 * this.RATE) / this.FAST) - 1; lag <= most; lag++) {
      let sum = 0;
      for (let i = lag; i < n; i++) sum += heard[i] * heard[i - lag];
      alike[lag] = (sum / (n - lag)) * (n / all);
    }
    const at = (lag) => {
      const i = Math.floor(lag);
      return alike[i] + (alike[i + 1] - alike[i]) * (lag - i);
    };
    const fit = (period) => {
      let sum = 0;
      let count = 0;
      for (let k = 1; k <= 4 && k * period * this.RATE < most; k++, count++)
        sum += at(k * period * this.RATE);
      const how = sum / count;
      // (half and double the tempo fit nearly as well: most music is around 120)
      const off = Math.log2(60 / period / 120);
      return { period, how, score: how * Math.exp(-0.5 * (off / 0.8) ** 2) };
    };
    let best = null;
    let kept = null;
    for (let bpm = this.SLOW; bpm <= this.FAST; bpm += 0.25) {
      const one = fit(60 / bpm);
      if (!best || one.score > best.score) best = one;
      if (state.period && Math.abs(one.period / state.period - 1) < 0.03 && (!kept || one.score > kept.score))
        kept = one;
    }
    if (kept && kept.how > this.SURE && kept.score > best.score * this.KEEP) best = kept;
    if (best.how < this.SURE) return;
    // where the beats are: at what distance from now most sets in, the latest beats counting most
    const lag = best.period * this.RATE;
    const low = this.even(state, now, 'low');
    const lowest = low.reduce((sum, v) => sum + v * v, 0);
    const share = lowest > 0 ? Math.sqrt(all / lowest) : 0;
    for (let i = 0; i < n; i++) low[i] = heard[i] * 0.5 + low[i] * share;
    const place = (back) => {
      let sum = 0;
      for (let k = 0, i = n - 1 - back; i >= 0; k++, i = n - 1 - back - k * lag)
        sum += low[Math.round(i)] * Math.pow(0.9, k);
      return sum;
    };
    let back = 0;
    let top = -Infinity;
    const known = state.period ? (now - this.DELAY - state.beat) / best.period : null;
    for (let b = 0; b < lag; b++) {
      let sum = place(b);
      if (known !== null) {
        // (what sets in between the beats doesn't take their place because it's a little louder for a moment)
        const off = known - b / lag;
        if (Math.abs(off - Math.round(off)) < 0.12) sum *= sum > 0 ? 1.3 : 1;
      }
      if (sum > top) [top, back] = [sum, b];
    }
    const sorted = state.onsets.map(({ value }) => value).sort((a, b) => a - b);
    state.strong = sorted[Math.floor(sorted.length * 0.96)];
    state.period = best.period;
    state.beat = now - back / this.RATE - this.DELAY;
    state.sure = now;
  },

  /* how long after the beat nearest to it `time` is, in seconds (before: less than 0) */
  after(state, time) {
    const turns = (time - state.beat) / state.period;
    return (turns - Math.round(turns)) * state.period;
  },
};
