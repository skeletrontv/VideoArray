/* genradar.js: the radar ping of the maps: rings going out from a place, everything marked blipping as one passes over
 * it. The same rhythm as the radar map in the user's Say Less app: a ring takes a little longer to reach the edge than
 * the time between two, fading all the way, and a mark lights, throws off a small ring and calms down again.
 *
 * Defines: GEN_RADARS, GenRadar
 *
 * gen.radar: 'off', or how many beats from one ring to the next. With gen.onPing set, hits send them instead. What is
 * out there is worked out from `state.flow` and `state.pings` (Generators.recent), so a render matches the preview.
 */
'use strict';

const GEN_RADARS = { off: 'Off', 1: 'Every beat', 2: 'Every 2', 4: 'Every 4', 8: 'Every 8' };

const GenRadar = {
  SWEEP: 1.2, // × the beats between two: how long one takes to its reach (Say Less: 3 s, one every 2.5 s)
  BLIP: 0.5, //  × that: how long a mark blips
  SECONDS: 1.5, // a hit's ring takes this long

  on: (gen, state) => gen.radar !== 'off' || !!state.pings,

  /* the rings out now, each 0–1 of its way (up to 1 + BLIP: gone, its last blips still going) */
  out(gen, state) {
    if (state.pings)
      return state.pings.map(({ since }) => since / this.SECONDS).filter((k) => k < 1 + this.BLIP);
    if (gen.radar === 'off') return [];
    const every = Number(gen.radar);
    const since = mod(state.beats ?? state.flow, every); // (on the beats, also where the map doesn't follow them)
    return [0, 1, 2].map((n) => (since + n * every) / (every * this.SWEEP)).filter((k) => k < 1 + this.BLIP);
  },

  /* The rings: `ring(r)` → the points of one, r out (0–1 of the reach; null: hidden there). */
  rings(pen, out, ring) {
    const { ctx } = pen;
    for (const k of out) {
      if (k >= 1 || k <= 0) continue;
      ctx.beginPath();
      let last = null;
      for (const p of ring(k)) {
        if (p && last) ctx.lineTo(p[0], p[1]);
        else if (p) ctx.moveTo(p[0], p[1]);
        last = p;
      }
      pen.dim(0.9 * (1 - k), () => {
        pen.stroke(0.5 * k + 0.12, pen.accent);
      });
      // light trailing behind it
      pen.dim(0.22 * (1 - k), () => pen.stroke(2.2 * k + 0.4, pen.accent));
    }
  },

  /* The marks: [x, y, how far out (0–1 of the reach)] each, `size` in pixels. */
  marks(pen, out, marks, size) {
    const { ctx } = pen;
    for (const [x, y, far] of marks) {
      let q = 1; // through its blip
      for (const k of out) if (k >= far && k - far < this.BLIP) q = Math.min(q, (k - far) / this.BLIP);
      q = 1 - (1 - q) ** 2;
      pen.dim(1 - 0.65 * q, () => pen.dot(x, y, size, pen.accent));
      if (q >= 1) continue;
      ctx.beginPath();
      ctx.arc(x, y, size * 1.8 * (0.6 + 1.8 * q), 0, 2 * Math.PI);
      pen.dim(1 - q, () => pen.stroke(0.12 * (0.6 + 1.8 * q), pen.accent));
    }
  },
};
