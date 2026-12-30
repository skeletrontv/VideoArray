/* genmaps.js: the live sources' Maps style: moving topographic maps with a terminal's lettering over them.
 *
 * Defines: GEN_MAPS, GEN_LANDS, GEN_LETTERING, GenMaps, MapPen (and adds the maps' shaders to GenShapes.CODE)
 *
 * The land is invented: `land(gen)` makes a 256 × 256 square of heights that tiles (noise, then rain running down it so
 * there are valleys) from the recipe's seed, once, and keeps the last few. The shaders read it as a texture (height,
 * slope, distance to the shore), so a pixel costs a few look-ups, and the lettering reads the same numbers here: the
 * summits' names and heights, the height under the cursor, the section, the areas.
 *
 * Where the picture looks is `view(...)`: a function of the recipe and Generators.state, handed to the shader (`bind`)
 * and used by the lettering, so labels sit on their summits in the preview and the render alike. Generators.paint calls
 * `paint`: the map in its part of the cell (`layout`), then the lettering, in output pixels. How much lettering depends
 * on the cell's size: all of it from 480 px high, a few big things from 200, else only the map's tag and name.
 *
 * How it moves is in mapmotion.js, readouts as panels over the map in mappanels.js.
 *
 * The typeface (vendor/vt323.js) loads when the first map is drawn; until then there is no lettering. A render waits
 * for it (Generators.settle).
 */
'use strict';

const GEN_MAPS = {
  contour: 'Contour survey',
  slices: 'Stacked slices',
  heights: 'Height bands',
  relief: 'Shaded relief',
  flight: 'Fly-over',
};
// (new ones at the end: their place decides what a seed gives)
const GEN_LANDS = {
  mountains: 'Mountains',
  volcano: 'Volcano',
  islands: 'Islands',
  coast: 'Coast',
  ...GEN_COUNTRIES,
};
const GEN_LETTERING = { full: 'Full', map: 'Map', off: 'Off' };

Object.assign(GenShapes, {
  /* the land, for every map: uAt, the middle of the view; uSpan, how much land the shorter side shows (1: all of it) */
  LAND: `
uniform sampler2D uLand;
uniform vec2 uAt;
uniform vec2 uCursor; // in the middle: 0, as q
uniform float uSpan, uSea, uStep, uSweep, uScan, uScanBy, uLift, uTurn, uRise, uLevels, uDot, uPaper, uFit;
uniform float uFine; // a zoom-in map's level lines: how much of every second one is there, 0–1 (below 0: the other maps)
uniform float uLandPulse, uSurge; // the terrain's pulse: how strong, and how much of the latest hit is left
uniform vec2 uWaves; //  how far up the land the last two hits are, 0–1 (below 0: none)
uniform vec2 uSpin; // the cosine and sine of the angle the picture is turned by
uniform float uSide; //  the land's points each way
#define SIDE uSide
#define TALL (23. / uSide)
// real places (places.js): water isn't a height but a map of its own, and there are streets
uniform sampler2D uStreets;
uniform sampler2D uClose; // a typed place close up (citymap.js): streets and shore of a square of it
uniform vec4 uNear; //       that square: its middle, how wide it is, and how much of it there is (0: none)
uniform float uReal, uLow, uWays, uMinor; // uLow: the lowest height over the range; uMinor: small streets too
float wetness(vec4 l){ return uReal > .5 ? (l.w - .5) * 64. / uSide : uSea - l.x; }
float inside(vec2 p){ return uReal > .5 ? step(max(abs(p.x - .5), abs(p.y - .5)), .5) : 1.; }
// where on the land a place in the picture is
vec2 on(vec2 q){ return uAt + vec2(uSpin.x * q.x - uSpin.y * q.y, uSpin.y * q.x + uSpin.x * q.y) * uSpan; }
// (height, slope east, slope north, distance to the shore; in the stacked maps the last is the highest land within
// TALL), smoothed between the land's points
vec4 land(vec2 p){
  vec2 s = p * SIDE - .5, i = floor(s), f = s - i, g = 1. - f;
  vec2 a = g * g * g / 6., d = f * f * f / 6., b = 2. / 3. - .5 * f * f * (2. - f), c = 1. - a - b - d;
  vec2 u = a + b, v = c + d, lo = (i - .5 + b / u) / SIDE, hi = (i + 1.5 + d / v) / SIDE;
  vec4 m = mix(mix(LOOK(uLand, lo), LOOK(uLand, vec2(hi.x, lo.y)), v.x),
    mix(LOOK(uLand, vec2(lo.x, hi.y)), LOOK(uLand, hi), v.x), v.y);
  return vec4(m.x, (m.yz - .5) * .25 * SIDE, m.w);
}
float above(float h){ return clamp((h - uSea) / (1. - uSea), 0., 1.); }
// the light that runs over it after a beat: up the land, out from the cursor, or across
float swept(float h, vec2 q){
  if (uSweep < 0.) return 0.;
  float d = uScanBy < .5 ? above(h) - uSweep : uScanBy < 1.5 ? (length(q - uCursor) - uSweep * 1.1) * 1.6 :
    q.x + (.5 - uSweep) * uDim.x / min(uDim.x, uDim.y);
  return uScan * 1.4 * (1. - uSweep * .7) * (1. - smoothstep(0., .09, abs(d)));
}
// a pulse on its way up the land: bright in front, trailing off below
float crest(float h, float f){
  float d = f * 1.2 - h;
  return step(0., f) * (1. - f) * smoothstep(-.03, 0., d) * (1. - smoothstep(0., .3, d));
}
// a hard line d away, w wide
float rule(float d, float w){ return 1. - smoothstep(w * .5 - .5 * uPx, w * .5 + .5 * uPx, abs(d)); }
float inked(){ return max(1.2 * uPx, .0011 + .005 * uWidth); }
// (main road, small street, metro) at a place on the land, 0–1 each; "wide": how much wider to draw them
vec3 ways(vec2 p, float wide){
  vec3 d = (1. - LOOK(uStreets, p).rgb) * 5. / 1024. / uSpan;
  vec3 near = step(d, vec3(4.6 / 1024. / uSpan)) * inside(p) * step(.5, uWays); // (no way out before this: see relief)
  // (never thinner than what its points can hold: close up, streets have a width)
  float w = inked(), least = 1. / 1024. / uSpan;
  vec3 broad = max(w * vec3(1.5, .8, 2.4), least * vec3(1.5, 1.1, 1.3)) + wide;
  return near * vec3(rule(d.x, broad.x), rule(d.y, broad.y) * uMinor, rule(d.z, broad.z));
}
`,
});

Object.assign(GenShapes.CODE, {
  /* level lines, every fifth heavier, and the shore */
  contour: [
    'LAND',
    `
vec3 shape(vec2 q, float t){
  vec4 l = land(on(q));
  // (a pulse swells the land for a moment: its level lines run downhill and come back)
  float slope = max(length(l.yz) * uSpan, uReal > .5 ? .004 : .02), k = (l.x - uSea + uLow) / uStep + .9 * uSurge * above(l.x), n = floor(k + .5), w = inked();
  float major = step(abs(mod(n + 2.5, 5.) - 2.5), .1), s = swept(l.x, q);
  float high = above(l.x), beat = uLandPulse * max(crest(high, uWaves.x), crest(high, uWaves.y));
  float there = 1., heavy = major > .5 ? 2.2 + 3. * uLift + 2. * s : 1. + .8 * uLift + 3. * s;
  if (uFine >= 0.) {
    // how many times its number halves: the more, the heavier the line, and closer in each gets heavier by one
    float two = step(mod(n + .25, 2.), .5), four = two * step(mod(n + .25, 4.), .5), eight = four * step(mod(n + .25, 8.), .5);
    float rank = two + four + eight + uFine;
    there = clamp(rank, 0., 1.);
    heavy = 1. + 1.2 * clamp(rank - 2., 0., 1.);
  }
  heavy += 2.6 * beat + .7 * uSurge;
  float glow = (.75 * beat + .35 * uSurge * high) * step(uSea, l.x);
  float line = rule((k - n) * uStep / slope, w * heavy) * there * step(-.5, k);
  if (uSea > 0.) line = max(line * step(0., k), rule((l.x - uSea) / slope, w * 2.6));
  if (uReal > .5) {
    vec3 s3 = ways(on(q), 0.);
    float wet = wetness(l);
    vec2 c = (on(q) - uNear.xy) / max(uNear.z, .0001) + .5;
    float here = uNear.w * step(max(abs(c.x - .5), abs(c.y - .5)), .5), fine = uNear.z / 1024. / uSpan;
    vec4 m = LOOK(uClose, c);
    vec3 d = (1. - m.rgb) * 5. * fine, broad = max(w * vec3(1.7, .8, 1.2), fine * vec3(1.5, 1., 1.2));
    vec3 t3 = step(d, vec3(4.6 * fine)) * vec3(rule(d.x, broad.x), rule(d.y, broad.y), rule(d.z, broad.z));
    s3 = mix(s3, t3 * vec3(1., 1.2, .7), here);
    wet = mix(wet, (m.a - .5) * 64. / 1024. * uNear.z, step(.5, here));
    float dry = 1. - step(0., wet), shore = rule(wet / uSpan, w * 1.8);
    line *= dry * (uWays > .5 ? .5 : 1.);
    float street = max(s3.x, s3.y * .4), all = max(max(max(line, street), max(s3.z, shore)), glow * dry) * inside(on(q));
    return vec3(1., s3.z > .3 ? 1. : above(l.x) * (1. - s3.x), all);
  }
  return vec3(1., high, max(line, glow));
}`,
  ],

  /* the same land cut into slices, stacked, seen from above at an angle: the first slice from the top that covers a
     pixel hides the ones under it */
  slices: [
    'LAND',
    `
uniform sampler2D uShore; // a real place's flat map: its shore
vec3 shape(vec2 q, float t){
  const float SE = .52, CE = .854; // how steeply it is looked down on
  float s = sin(uTurn), c = cos(uTurn), w = inked() / uFit, px = uPx / uFit;
  q /= uFit;
  // where the way down through the pixel is inside the block: only those levels are looked at
  float down = -CE / SE / .5, y0 = (q.y + .17) / SE / .5, x0 = q.x / .5;
  vec2 b0 = vec2(c * x0 + s * y0, c * y0 - s * x0), v = vec2(s, c) * down;
  v = vec2(abs(v.x) < 1e-5 ? 1e-5 : v.x, abs(v.y) < 1e-5 ? 1e-5 : v.y);
  vec2 e0 = (-1. - b0) / v, e1 = (1. - b0) / v, lo = min(e0, e1), hi = max(e0, e1);
  float per = uLevels / uRise, last = floor(max(lo.x, lo.y) * per) - 1.;
  float n = min(uLevels - 1., floor(min(hi.x, hi.y) * per) + 1.);
  float leap = floor(TALL / (uRise * CE / SE * uSpan / uLevels)); // levels gone down before leaving what l.w covers
  float level = 0.;
  vec2 b = vec2(0.);
  vec4 l = vec4(0.);
  bool hit = false;
  for (int i = 0; i < 28; i++) {
    if (hit || n < -.5 || n < last) break;
    level = n / uLevels;
    vec2 r = vec2(q.x, (q.y + .17 - level * uRise * CE) / SE) / .5; // on the slice's own plane, 1 to the edge of the block
    b = vec2(c * r.x + s * r.y, c * r.y - s * r.x);
    l = LOOK(uLand, uAt + b * .5 * uSpan);
    if (max(abs(b.x), abs(b.y)) > 1.) n -= 1.;
    else if (l.x < level && n > .5) n = min(n - 1., max(n - leap - 1., floor(l.w * uLevels + .001))); // past the levels above all the land near here
    else hit = true;
  }
  if (!hit) return vec3(0.);
  vec2 g = (l.yz - .5) * .25 * SIDE * uSpan;
  vec2 up = vec2(c * g.x - s * g.y, (s * g.x + c * g.y) / SE);
  float edge = n < .5 ? 9. : (l.x - level) / max(length(up), .02);
  edge = min(edge, .5 * min((1. - abs(b.x)) / length(vec2(c, s / SE)), (1. - abs(b.y)) / length(vec2(s, c / SE))));
  float run = uScanBy < .5 ? (level - uSweep) * uLevels / .6 : uScanBy < 1.5 ? (length(b) - uSweep * 1.4) / .08 : (b.x + 1. - uSweep * 2.) / .08;
  float lit_ = uSweep < 0. ? 0. : uScan * (1. - uSweep * .7) * step(abs(run), 1.), major = step(mod(n, 5.), .1);
  float line = 1. - smoothstep(0., px, edge - w * (.8 + 1.1 * major + 4. * lit_));
  if (uReal < .5) return vec3(1., level, line);
  vec2 p = uAt + b * .5 * uSpan;
  vec3 s3 = ways(p, 0.);
  line = max(line, max(max(s3.x * .7, s3.z), rule(wetness(LOOK(uShore, p)) / uSpan, w * 1.4)));
  return vec3(1., s3.z > .3 ? 1. : level, line);
}`,
  ],

  /* a tone a height, or a character (finish ASCII: the Map characters start with one for the sea) */
  heights: [
    'LAND',
    `
vec3 shape(vec2 q, float t){
  vec4 l = land(on(q));
  float n = uField > 0. ? uN - 2. : 10., h = clamp(above(l.x) + .1 * uLift, 0., 1.), s = swept(l.x, q);
  float band = min(floor(pow(h, .85) * n), n - 1.), v;
  if (inside(on(q)) < .5) return vec3(0.);
  if (wetness(l) > 0.) {
    // marks on the water in rows that follow the shore
    vec2 at = floor(gl_FragCoord.xy);
    float row = fract((uReal > .5 ? l.w * 2. - 1. : l.w) * 9. - uTime * LAP(.06));
    v = uField > 0. ? step(row, .16) * step(.35, hash(at + floor((uAt * SIDE)))) / (uN - 1.) : .1 * step(row, .1);
  } else v = uField > 0. ? (min(band + floor(s * 4.), n - 1.) + 2.) / (uN - 1.) : min(1., (band + 2.) / 11. + s * .4);
  if (uReal > .5) {
    vec3 s3 = ways(on(q), uCell.x * .3 / min(uDim.x, uDim.y) * uField);
    float street = max(max(s3.x, s3.y * .5), s3.z);
    if (uField > 0.) v = max(v * .75, street);
    else v = max(v * .6, street);
    if (s3.z > .3) h = 1.;
  }
  return uField > 0. ? vec3(v * v, h, 1.) : vec3(1., h, v);
}`,
  ],

  /* lit from the north-west in one colour, by dots, with water lines along the shore */
  relief: [
    'LAND',
    `
float bayer(vec2 a){ // the order the dots of an 8 × 8 square come on in, 0–1
  float v = 0., w = 16.;
  for (int i = 0; i < 3; i++) {
    vec2 b = mod(a, 2.);
    v += w * (b.x + b.y > 1.5 ? 1. : b.x > .5 ? 2. : b.y > .5 ? 3. : 0.);
    a = floor(a / 2.);
    w /= 4.;
  }
  return (v + .5) / 64.;
}
vec3 shape(vec2 q, float t){
  vec2 dot2 = floor(gl_FragCoord.xy / uDot);
  q += ((dot2 + .5) * uDot - gl_FragCoord.xy) * uCell / min(uDim.x, uDim.y); // the middle of its dot
  vec4 l = land(on(q));
  float px = uDot * uPx, ink;
  if (wetness(l) > 0.) {
    float d = (uReal > .5 ? wetness(l) : l.w * 32. / SIDE) / uSpan, f = sqrt(d * 90.) - uBass * .25; // lines further and further apart
    ink = step(abs(fract(f) - .5) * 2. * sqrt(max(d, .0001) * 90.) / 90., px * .55) * step(f, 6.);
    ink = max(ink, step(uReal > .5 ? d : (uSea - l.x) / max(length(l.yz) * uSpan, .02), px * 1.5));
    return vec3(1., 0., ink * inside(on(q)));
  }
  vec3 n = normalize(vec3(-l.yz * (.08 + .3 * uAmount) * (1. + .6 * uLift), 1.));
  float lit = clamp(.6 + .85 * (dot(n, vec3(-.57, .57, .59)) - .59) + .5 * swept(l.x, q), 0., 1.);
  bool on_ = lit >= bayer(dot2);
  float k = above(l.x);
  if (uWays > .5) {
    // streets are cut out of the light, with the metro and the main roads drawn in the gap
    vec3 gap = ways(on(q), px * 2.), line = ways(on(q), 0.);
    // (ways() used to return early where there are no streets, and so did this outside the land: together they kept
    // Direct3D's compiler busy until it ran out of stack)
    float near = max(gap.x, gap.z);
    if (near >= .5) on_ = false;
    if (line.y >= .5 && near <= .5) on_ = !on_;
    if (max(line.x, line.z) >= .5) on_ = true;
    if (line.z > .5) k = 1.;
  }
  return inside(on(q)) < .5 ? vec3(0.) : vec3(1., k, on_ != (uPaper > .5) ? 1. : 0.);
}`,
  ],

  /* low over the land: a net laid on it, in perspective. Rows across the way flown, the nearest first: the first one that
     reaches above a pixel hides what's behind it. Rows and strands stay put on the land (uGone). */
  flight: [
    'LAND',
    `
uniform vec2 uWay, uGone;
// (a real place goes on as its mirror image)
vec2 fold(vec2 p){ return uReal > .5 ? 1. - abs(mod(p, 2.) - 1.) : p; }
// main roads and the metro on the ground, "deep" away
float roads(vec2 p, float deep){
  vec3 d = (1. - LOOK(uStreets, fold(p)).rgb) * 5. / 1024. / deep;
  float least = 1. / 1024. / deep;
  return step(.5, uWays) * max(rule(d.x, max(inked() * 1.2, least)) * step(d.x, 4.6 * least), rule(d.z, max(inked() * 2., least)) * step(d.z, 4.6 * least));
}
uniform float uReach, uCam, uHor, uFov, uPeak, uSteep;
vec3 shape(vec2 q, float t){
  float w = inked(), dz = uReach / uLevels, dx = dz * 1.5, below = -9., before = 0.;
  vec2 right = vec2(uWay.y, -uWay.x);
  // above the horizon: how far away the highest land in view still reaches up to the pixel
  float edge = (w * (.65 + 2. * uScan) + uPx) * sqrt(1. + uSteep * uSteep * uRise * uRise), sky = q.y - uHor - edge;
  float most = sky > 0. ? (max(uPeak, uSea) * uRise - uCam) / sky : 1e6;
  float leap = floor(TALL / (dz * sqrt(1. + q.x * q.x * uFov * uFov))), n = 0.;
  float z = 0., deep = 0., y = 0., far = 0., line = 0.;
  vec4 l = vec4(0.);
  float met = 0.; // 1: on a row's line, 2: under a row, so on the land in front of it
  for (int i = 0; i < 48; i++) {
    if (met > 0. || n >= uLevels) break;
    z = uReach * .1 + (n + 1. - uGone.x) * dz;
    deep = z * uFov;
    if (deep > most) break;
    l = LOOK(uLand, fold(uAt + uWay * z + right * q.x * deep));
    y = uHor + (max(l.x, uSea) * uRise - uCam) / deep;
    if (q.y - y < edge) {
      far = n / uLevels;
      float tilt = l.x < uSea ? 0. : dot((l.yz - .5) * .25 * SIDE, right) * uRise;
      float hit = uSweep < 0. ? 0. : uScan * (1. - uSweep * .7) * step(abs(far - uSweep), 1.2 / uLevels);
      // (the furthest row grows in as it comes over the edge)
      float wide = w * (1.3 - .7 * far + 4. * hit) * min(1., (uLevels - n - 1. + uGone.x) * 2.);
      line = 1. - smoothstep(0., uPx, abs(q.y - y) / sqrt(1. + tilt * tilt) - wide * .5);
      met = line > 0. ? 1. : q.y < y ? 2. : 0.;
    }
    if (met < .5) {
      below = y;
      before = z;
      // on to the last of the next rows that all the land near here is too low for
      float up = max(l.w, uSea) * uRise - uCam, on = leap;
      if (up > 0.) on = uHor + up / deep < q.y - edge ? leap : 1.;
      else if (sky < 0.) on = min(leap, floor((up / sky - deep) / (dz * uFov) - .01));
      n += max(1., min(on, uLevels - 1. - n));
    }
  }
  if (met < .5 || (met > 1.5 && n < .5)) return vec3(0.);
  if (met > 1.5) {
    // on the land between this row and the one before: a strand along the way?
    float at = mix(before, z, clamp((q.y - below) / max(y - below, .0001), 0., 1.)) * uFov;
    float net = rule((fract(q.x * at / dx + uGone.y + .5) - .5) * dx / at, w * (1. - .5 * far));
    line = max(net, roads(uAt + uWay * at / uFov + right * q.x * at, at));
  }
  return vec3(1., above(l.x), line);
}`,
  ],
});

const GenMaps = {
  SIDE: 256, // points of land each way (as in LAND)
  KM: 24, //    how wide that is
  KEPT: 6, //   lands kept, and any drawn in the last
  REST: 5000, // ms
  lands: new Map(),

  /* ── the land ── */

  /* The land a recipe is of → { h (SIDE² heights, 0–1, south to north), sea (the height of the shore, 0: none), top
     (metres), peaks, areas, name, … }. */
  land(gen) {
    if (Places.is(gen.land)) return Places.land(gen);
    const country = gen.land in GEN_COUNTRIES; // with towns and streets (GenInvent)
    const world = gen.world ?? gen.seed;
    const vast = !country && this.vast(gen);
    const key = `${gen.land}|${gen.seed}${country ? `|${world}` : vast ? '|vast' : ''}`;
    let land = this.lands.get(key);
    if (land) land.used = performance.now();
    else {
      land = country ? GenInvent.make(gen.land, gen.seed, world) : this.make(gen.land, gen.seed, vast);
      this.keep(key, land);
    }
    return land;
  },
  /* is it a land twice as wide, for a map that starts further out (GenSeek), or one that follows such a map (GenLink)? */
  vast: (gen) => gen.vast ?? gen.play === 'seek',
  release(land) {
    if (land.gl !== Generators.gl) return;
    for (const texture of Object.values(land.textures || {})) land.gl.deleteTexture(texture);
    if (land.waysTexture) land.gl.deleteTexture(land.waysTexture);
    land.textures = {};
    land.waysTexture = null;
    CityMap.release(land);
  },

  /* keep a new one, letting go of those not drawn for a while */
  keep(key, land) {
    land.used = performance.now();
    this.lands.set(key, land);
    for (const [name, old] of this.lands) {
      if (this.lands.size <= this.KEPT) break;
      if (land.used - old.used < this.REST) continue;
      this.lands.delete(name);
      this.release(old);
    }
  },

  /* Is a recipe's land there? The preview asks first: if not, a worker makes it (0.1 s and more, in which a frame would
     be late), and the preview draws again when it's done. */
  ready(gen) {
    const vast = this.vast(gen);
    const key = `${gen.land}|${gen.seed}${vast ? '|vast' : ''}`;
    // (real places have a loader of their own, invented countries GenTour.prepare)
    if (Places.is(gen.land) || gen.land in GEN_COUNTRIES || this.lands.has(key) || this.noWorker) return true;
    if (this.asked.has(key)) return false;
    try {
      this.worker ||= this.startWorker();
    } catch {
      this.noWorker = true;
      return true;
    }
    this.asked.add(key);
    this.worker.postMessage([gen.land, gen.seed, vast, key]);
    return false;
  },
  asked: new Set(),

  /* The worker, from the functions' own source (`file://` can't load worker files): what's listed here may use nothing
     else. It ends once there's nothing left to make. */
  startWorker() {
    const parts = 'make rain survey apart wrap height metres pixels coastal highest'.split(' ');
    const source = `'use strict';
      ${seededRandom}
      const GEN_LANDS = ${JSON.stringify(GEN_LANDS)};
      const maker = { SIDE: ${this.SIDE}, KM: ${this.KM}, TALL: ${this.TALL}, ${parts.map((name) => this[name]).join(',\n')} };
      onmessage = ({ data: [kind, seed, vast, key] }) => {
        const land = maker.make(kind, seed, vast);
        land.flatPixels = maker.pixels(land, false);
        land.tallPixels = maker.pixels(land, true);
        postMessage([key, land], [land.h.buffer, land.flatPixels.buffer, land.tallPixels.buffer]);
      };`;
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    const end = () => {
      worker.terminate();
      this.worker = null;
      this.asked.clear();
      Preview.dirty = true;
    };
    worker.onmessage = ({ data: [key, land] }) => {
      if (!this.lands.has(key)) this.keep(key, land);
      this.asked.delete(key);
      Preview.dirty = true;
      if (!this.asked.size) end();
    };
    worker.onerror = () => {
      this.noWorker = true; // made on the page instead
      end();
    };
    return worker;
  },

  /* `vast`: twice as wide, its hills and valleys as big as ever (what it adds comes after the `random()` calls of the
     others, or changes only how many of them there are) */
  make(kind, seed, vast = false) {
    const big = vast ? 2 : 1;
    const N = this.SIDE * big;
    const random = seededRandom(seed * 13 + Object.keys(GEN_LANDS).indexOf(kind) * 101 + 5);
    // smooth noise that repeats after `cells`
    const layer = (count) => {
      const cells = count * big;
      const grid = Float32Array.from({ length: cells * cells }, random);
      return (x, y) => {
        const gx = x * cells;
        const gy = y * cells;
        const i = Math.floor(gx);
        const j = Math.floor(gy);
        const a = gx - i;
        const b = gy - j;
        const u = a * a * (3 - 2 * a);
        const v = b * b * (3 - 2 * b);
        const x0 = ((i % cells) + cells) % cells;
        const y0 = (((j % cells) + cells) % cells) * cells;
        const x1 = (x0 + 1) % cells;
        const y1 = (y0 + cells) % (cells * cells);
        const low = grid[y0 + x0] + (grid[y0 + x1] - grid[y0 + x0]) * u;
        const high = grid[y1 + x0] + (grid[y1 + x1] - grid[y1 + x0]) * u;
        return low + (high - low) * v;
      };
    };
    const octaves = (first, count) =>
      Array.from({ length: count }, (_, i) => [layer(first << i), 0.5 ** (i + 1)]);
    const sum = (list, x, y) => list.reduce((total, [noise, share]) => total + share * noise(x, y), 0);
    const ridged = (list, x, y) =>
      list.reduce((total, [noise, share]) => total + share * (1 - Math.abs(noise(x, y) * 2 - 1)) ** 2, 0);
    const warpX = octaves(3, 3);
    const warpY = octaves(3, 3);
    const broad = octaves(3, 5);
    const ridges = octaves(4, 5);
    const noiseA = layer(4);
    const noiseB = layer(7);
    const wander = vast ? layer(1.5) : null; // (a vast coast isn't one straight shore)
    const h = new Float32Array(N * N);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const x0 = i / N;
        const y0 = j / N;
        const x = x0 + (0.16 / big) * (sum(warpX, x0, y0) - 0.45);
        const y = y0 + (0.16 / big) * (sum(warpY, x0, y0) - 0.45);
        const low = sum(broad, x, y);
        // folds of the noise are valleys that join up, other folds the ridges between them
        const valleys = Math.abs(noiseA(x, y) * 2 - 1) * 0.6 + Math.abs(noiseB(x, y) * 2 - 1) * 0.3;
        const up = 0.35 * low + 0.65 * valleys;
        let v = up * 0.7 + ridged(ridges, x, y) * up * 0.8;
        if (kind === 'volcano') {
          const dx = x0 - 0.5 + (x - x0) * 0.25;
          const dy = y0 - 0.5 + (y - y0) * 0.25;
          const r = Math.hypot(dx, dy) * big * (1 + 0.5 * (low - 0.45));
          const cone = Math.exp(-r * 6.2);
          v = v * 0.16 + (r < 0.075 ? 0.63 - 0.2 * (1 - (r / 0.075) ** 2) : cone);
        } else if (kind === 'islands') v = v * 1.1 + 0.2 * low - 0.14;
        else if (kind === 'coast')
          v = v * 0.62 + (vast ? 1.1 * (wander(x, y) - 0.5) : 0.3 * Math.cos((x0 - 0.62) * 2 * Math.PI));
        h[j * N + i] = v;
      }
    this.rain(h, random, (kind === 'volcano' ? 9000 : 26000) * big * big, N);
    // one light smoothing, then 0–1
    const at = (i, j) => h[((j + N) % N) * N + ((i + N) % N)];
    const out = new Float32Array(N * N);
    let least = Infinity;
    let most = -Infinity;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const v = 0.5 * at(i, j) + 0.125 * (at(i - 1, j) + at(i + 1, j) + at(i, j - 1) + at(i, j + 1));
        out[j * N + i] = v;
        least = Math.min(least, v);
        most = Math.max(most, v);
      }
    for (let i = 0; i < out.length; i++) out[i] = (out[i] - least) / (most - least);
    const share = { islands: 0.56, coast: 0.36 }[kind] || 0; // how much of it is sea
    const sea = share ? Float32Array.from(out).sort()[Math.floor(share * out.length)] : 0;
    let steep = 0;
    const M = N - 1;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const east = out[j * N + ((i + 1) & M)] - out[j * N + ((i - 1) & M)];
        const north = out[((j + 1) & M) * N + i] - out[((j - 1) & M) * N + i];
        steep = Math.max(steep, east * east + north * north);
      }
    // (steep: the most it rises over a whole land's width)
    const land = { kind, h: out, sea, steep: (Math.sqrt(steep) * N) / 2, levels: new Map() };
    if (vast) Object.assign(land, { side: N, km: this.KM * big });
    land.top =
      Math.round({ volcano: 1900, islands: 900, coast: 1250 }[kind] || 2100) + Math.floor(random() * 600);
    this.survey(land, random);
    return land;
  },

  /* rain: drops run downhill, taking ground where it's steep and leaving it where it flattens */
  rain(h, random, drops, N) {
    const M = N - 1; // (a power of two: & M wraps)
    for (let drop = 0; drop < drops; drop++) {
      let x = random() * N;
      let y = random() * N;
      let dx = 0;
      let dy = 0;
      let speed = 1;
      let water = 1;
      let load = 0;
      for (let step = 0; step < 34; step++) {
        const i = Math.floor(x);
        const j = Math.floor(y);
        const a = x - i;
        const b = y - j;
        const k00 = (j & M) * N + (i & M);
        const k10 = (j & M) * N + ((i + 1) & M);
        const k01 = ((j + 1) & M) * N + (i & M);
        const k11 = ((j + 1) & M) * N + ((i + 1) & M);
        const gx = (h[k10] - h[k00]) * (1 - b) + (h[k11] - h[k01]) * b;
        const gy = (h[k01] - h[k00]) * (1 - a) + (h[k11] - h[k10]) * a;
        const here = (h[k00] * (1 - a) + h[k10] * a) * (1 - b) + (h[k01] * (1 - a) + h[k11] * a) * b;
        dx = dx * 0.1 - gx * 0.9;
        dy = dy * 0.1 - gy * 0.9;
        const length = Math.sqrt(dx * dx + dy * dy);
        if (length < 1e-7) break;
        x += dx / length;
        y += dy / length;
        dx /= length * 40;
        dy /= length * 40;
        const i2 = Math.floor(x);
        const j2 = Math.floor(y);
        const a2 = x - i2;
        const b2 = y - j2;
        const row = (j2 & M) * N;
        const next = ((j2 + 1) & M) * N;
        const there =
          (h[row + (i2 & M)] * (1 - a2) + h[row + ((i2 + 1) & M)] * a2) * (1 - b2) +
          (h[next + (i2 & M)] * (1 - a2) + h[next + ((i2 + 1) & M)] * a2) * b2;
        const fall = there - here;
        const carries = Math.max(-fall, 0.0004) * speed * water * 5;
        const left =
          fall > 0
            ? Math.min(fall, load)
            : load > carries
              ? (load - carries) * 0.25
              : -Math.min((carries - load) * 0.25, -fall);
        load -= left;
        h[k00] += left * (1 - a) * (1 - b);
        h[k10] += left * a * (1 - b);
        h[k01] += left * (1 - a) * b;
        h[k11] += left * a * b;
        speed = Math.sqrt(Math.max(0, speed * speed - fall * 8));
        water *= 0.97;
      }
    }
  },

  /* what the lettering says about it: summits with names, areas by height, the volcano's rim */
  survey(land, random) {
    const N = land.side || this.SIDE;
    const big = N / this.SIDE;
    const { h, sea } = land;
    const word = () => {
      const first = 'HAL VOR TES KOR SKE IR GRE AR MOE NUB BRA DUN FEN OS THU VAL RIM STO KAR LOM'.split(' ');
      const last = 'DEN RA DAL VIK MER GARD NES HOLM BEK EN ER UN'.split(' ');
      return first[Math.floor(random() * first.length)] + last[Math.floor(random() * last.length)];
    };
    const found = [];
    const R = 5;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const v = h[j * N + i];
        if (v < sea + 0.12 * (1 - sea)) continue;
        let summit = true;
        for (let b = -R; b <= R && summit; b++)
          for (let a = -R; a <= R; a++)
            if (h[((j + b + N) % N) * N + ((i + a + N) % N)] > v) {
              summit = false;
              break;
            }
        if (summit) found.push({ x: (i + 0.5) / N, y: (j + 0.5) / N, h: v });
      }
    found.sort((a, b) => b.h - a.h);
    land.peaks = [];
    for (const peak of found) {
      if (land.peaks.length >= 22 * big * big) break;
      if (land.peaks.some((other) => this.apart(peak, other) < 0.075 / big)) continue;
      do peak.name = word();
      while (land.peaks.some((other) => other.name === peak.name));
      peak.metres = this.metres(land, peak.h);
      land.peaks.push(peak);
    }
    land.areas = new Array(10).fill(0); // % of the land in each tenth of its height
    let dry = 0;
    for (const v of h)
      if (v >= sea) {
        dry++;
        land.areas[Math.min(9, Math.floor(((v - sea) / (1 - sea)) * 10))]++;
      }
    land.areas = land.areas.map((count) => (count * 100) / dry);
    land.dry = Math.round((dry * 100) / h.length);
    const kinds = {
      mountains: ['MASSIF', 'RANGE', 'HIGHLANDS'],
      volcano: ['CALDERA', 'CRATER', 'VENT'],
      islands: ['ISLES', 'ISLANDS', 'REACH'],
      coast: ['COAST', 'SOUND', 'SHORE'],
    }[land.kind];
    land.name = `${word()} ${kinds[Math.floor(random() * kinds.length)]}`;
    if (land.kind !== 'volcano') return;
    const crater = { x: 0.5, y: 0.5 };
    crater.h = this.height(land, crater.x, crater.y);
    let rim = null;
    for (let k = 0; k < 64; k++)
      for (let r = 0.05; r < 0.13; r += 0.004) {
        const x = 0.5 + r * Math.cos((k * Math.PI) / 32);
        const y = 0.5 + r * Math.sin((k * Math.PI) / 32);
        const v = this.height(land, x, y);
        if (!rim || v > rim.h) rim = { x, y, h: v };
      }
    Object.assign(land, { crater, rim });
  },

  apart(a, b, land) {
    return Math.hypot(this.wrap(a.x - b.x, land), this.wrap(a.y - b.y, land));
  },
  /* a distance on land that repeats: the short way round (a real place doesn't) */
  wrap(d, land) {
    return land && land.real ? d : d - Math.round(d);
  },

  /* a place past the edge of a real one, as if it had a mirror there */
  fold: (v) => 1 - Math.abs((((v % 2) + 2) % 2) - 1),

  height(land, x, y) {
    const N = land.side || this.SIDE;
    if (land.real) [x, y] = [this.fold(x), this.fold(y)];
    const gx = x * N - 0.5;
    const gy = y * N - 0.5;
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const a = gx - i;
    const b = gy - j;
    const at = land.real
      ? (u, v) => land.h[clamp(v, 0, N - 1) * N + clamp(u, 0, N - 1)]
      : (u, v) => land.h[(((v % N) + N) % N) * N + (((u % N) + N) % N)];
    return (
      (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
    );
  },
  metres(land, h) {
    return Math.round(((h - land.sea) / (1 - land.sea)) * land.top + (land.base || 0));
  },
  /* …and back: metres → 0–1 */
  heightOf(land, metres) {
    return ((metres - (land.base || 0)) / land.top) * (1 - land.sea) + land.sea;
  },
  /* is there water? `h`: the height there, if it's known */
  wet(land, x, y, h = this.height(land, x, y)) {
    if (!land.real) return h < land.sea;
    const N = land.side;
    const at = (v) => clamp(Math.floor(v * N), 0, N - 1);
    return land.shore[at(y) * N + at(x)] > 0;
  },
  /* the height somewhere, as it's written */
  reading(land, x, y) {
    const h = this.height(land, x, y);
    return this.wet(land, x, y, h) ? (land.real ? 'WATER' : 'SEA') : String(this.metres(land, h));
  },
  /* a summit with its height; a town, an area or a station is only its name */
  called: (peak) => (peak.kind && peak.kind !== 'peak' ? peak.name : `${peak.name} ${peak.metres}`),
  /* …and its sign: a triangle, a square, or a dot for a station */
  mark(pen, { x, y }, { kind = 'peak' }, r) {
    if (kind === 'peak') pen.triangle(x, y, r);
    else if (kind === 'station') pen.dot(x, y, r * 0.9);
    else pen.fill(x - r * 0.65, y - r * 0.65, r * 1.3, r * 1.3);
  },
  km: (land) => land.km || GenMaps.KM,

  /* The land for the shaders, four numbers a point, each 0–1: height, slope east, slope north, and the distance to the
     shore or (`tall`) the highest land within TALL points each way, which lets the stacked maps skip what it can't reach. */
  pixels(land, tall) {
    const N = land.side || this.SIDE;
    // (a real place ends, the others go round: N is a power of two)
    const at = land.real ? (v) => Math.min(N - 1, Math.max(0, v)) : (v) => v & (N - 1);
    const { h } = land;
    // (a real place knows its shore: its distance, below 0 on land)
    const real = land.shore && ((k) => Math.min(1, Math.max(0, 0.5 + land.shore[k] / 64)));
    const last = tall ? this.highest(h, N, !!land.real) : real ? null : this.coastal(land);
    const data = new Float32Array(N * N * 4);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        const east = (h[j * N + at(i + 1)] - h[j * N + at(i - 1)]) / 2;
        const north = (h[at(j + 1) * N + i] - h[at(j - 1) * N + i]) / 2;
        data[k * 4] = h[k];
        data[k * 4 + 1] = Math.min(1, Math.max(0, 0.5 + east * 4));
        data[k * 4 + 2] = Math.min(1, Math.max(0, 0.5 + north * 4));
        data[k * 4 + 3] = last ? last[k] : real(k);
      }
    return data;
  },

  /* how far from the shore each point of the sea is: two sweeps each way, twice round (1: 32 points or more) */
  coastal({ h, sea, side }) {
    const N = side || this.SIDE;
    const M = N - 1;
    const far = new Float32Array(N * N);
    for (let i = 0; i < far.length; i++) far[i] = h[i] < sea ? 1e6 : 0;
    for (let pass = 0; sea && pass < 2; pass++)
      for (const way of [1, -1])
        for (let n = 0; n < N * N; n++) {
          const k = way > 0 ? n : N * N - 1 - n;
          const i = k & M;
          const j = (k - i) / N;
          const back = ((j - way) & M) * N;
          const side = (i - way) & M;
          far[k] = Math.min(
            far[k],
            far[j * N + side] + 1,
            far[back + i] + 1,
            far[back + side] + Math.SQRT2,
            far[back + ((i + way) & M)] + Math.SQRT2
          );
        }
    return far.map((d) => Math.min(1, d / 32));
  },

  TALL: 24, // (one more than the shaders count on: they read between points)
  highest(h, N = this.SIDE, edges = false) {
    const R = this.TALL;
    const long = N + 2 * R;
    const wide = 2 * R + 1;
    const padded = new Float32Array(long);
    const down = new Float32Array(long); // the highest since its stretch of `wide` began…
    const up = new Float32Array(long); // …and until it ends
    const across = new Float32Array(N * N);
    const out = new Float32Array(N * N);
    // along the rows, then down the columns
    for (const [from, to, one, line] of [
      [h, across, 1, N],
      [across, out, N, 1],
    ])
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < long; i++) {
          const at = edges ? Math.min(N - 1, Math.max(0, i - R)) : (i - R + N) % N;
          padded[i] = from[j * line + at * one];
        }
        for (let i = 0; i < long; i++)
          down[i] = i % wide && down[i - 1] > padded[i] ? down[i - 1] : padded[i];
        for (let i = long - 1; i >= 0; i--)
          up[i] = (i + 1) % wide && i + 1 < long && up[i + 1] > padded[i] ? up[i + 1] : padded[i];
        for (let i = 0; i < N; i++) to[j * line + i * one] = Math.max(up[i], down[i + 2 * R]);
      }
    return out;
  },

  /* that as a texture, made when it's first drawn */
  texture(gl, land, tall = false) {
    const kept = tall ? 'tallPixels' : 'flatPixels';
    if (land.gl !== gl) Object.assign(land, { gl, textures: {}, waysTexture: null });
    if (land.textures[kept]) return land.textures[kept];
    const float = gl.getExtension('OES_texture_float') && gl.getExtension('OES_texture_float_linear');
    let data = land[kept] || this.pixels(land, tall);
    delete land[kept];
    // (rounded up: the highest land may not come out lower)
    if (!float)
      data = Uint8Array.from(data, (v, i) =>
        tall && i % 4 === 3 ? Math.ceil(v * 255) : Math.round(v * 255)
      );
    const texture = (land.textures[kept] = Generators.texture(gl, gl.LINEAR));
    const edge = land.real ? gl.CLAMP_TO_EDGE : gl.REPEAT;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, edge);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, edge);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); // south first already
    const N = land.side || this.SIDE;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, float ? gl.FLOAT : gl.UNSIGNED_BYTE, data);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    return texture;
  },

  /* …and a real place's streets */
  waysTexture(gl, land) {
    if (land.waysTexture && land.gl === gl) return land.waysTexture;
    const N = Places.STREETS;
    land.waysTexture = Generators.texture(gl, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, land.ways);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    return land.waysTexture;
  },

  /* ── where it looks ── */

  /* a real place ends: how near its edges the middle of a w × h view may come, each way */
  reach(span, w, h) {
    const side = Math.min(w, h);
    return [Math.min(0.5, (span * w) / side / 2), Math.min(0.5, (span * h) / side / 2)];
  },

  /* the part of the land a w × h picture shows, for the shader and the lettering */
  view(gen, state, w, h) {
    const land = this.land(gen);
    const t = state.uFreeze || state.uTime;
    const map = Object.keys(GEN_MAPS)[state.uPattern];
    const slices = map === 'slices';
    const flight = map === 'flight';
    const spanAt = (zoom) => 0.95 + (0.22 - 0.95) * zoom;
    const at = MapMotion.path({ ...gen, map }, state, land, spanAt(gen.zoom)); // (gen.map can be 'auto')
    let { x, y } = at;
    if (slices && land.kind === 'volcano' && gen.aim === 'free') x = y = 0.5; // it turns round its crater
    const closer = slices || flight ? 1 : 1 - 0.28 * state.punch;
    const most = Math.min(w, h) / Math.max(w, h); // of a flat map: never the same land twice
    let span = spanAt(gen.shot ? gen.shot.zoom : gen.zoom);
    if (slices) span = Math.min(0.9, span * 1.1);
    else if (!flight) span = Math.min(span, most);
    if (gen.shot && !slices && !flight) span = most * (1 - 0.78 * gen.shot.zoom); // (a shot's 0: all of it)
    span = Math.max(0.08, span * closer);
    const lines = (state.small ? 0.6 : 1) * (land.sea ? 0.7 : 1); // fewer in a small cell, and where shores are steep
    // contour lines a round number of metres apart
    const wanted = land.top / ((8 + 38 * gen.density) * lines);
    const step = (land.real ? [2, 5, 10, 20, 25, 50, 100, 200] : [10, 20, 25, 50, 100, 200, 250]).reduce(
      (best, one) => (Math.abs(Math.log(one / wanted)) < Math.abs(Math.log(best / wanted)) ? one : best)
    );
    const spin = 0;
    if (state.cam) {
      // the survey's camera (GenShow): closer in, the lines come at finer heights
      const { cam, closer } = state;
      const rounded = [...(land.real ? [1, 2] : []), 5, 10, 20, 25, 50, 100, 200, 250, 500];
      // (big pixels show fewer of them, so more appear as it sharpens)
      const fewer = Math.max(1, (state.block / state.high) * 140);
      const finer = (step / closer ** 0.75) * fewer;
      const seen = {
        land,
        map,
        step: rounded.reduce((a, b) =>
          Math.abs(Math.log(b / finer)) < Math.abs(Math.log(a / finer)) ? b : a
        ),
        turn: slices ? ((GenLoop.turned(0.09, t, state.uLoop) - cam.spin) % (2 * Math.PI)) + 2 * Math.PI : 0,
        fit: clamp(w / h / 1.4, 0.68, 1),
        rise: (0.12 + 0.4 * gen.amount) * (0.85 + 0.5 * state.uLift),
        levels: Math.max(4, Math.round(((8 + 20 * gen.density) * (state.small ? 0.7 : 1)) / fewer)),
        sweep: state.sweep,
        ...cam,
      };
      if (state.smooth) {
        // level lines come in one between each two, and get heavier, as it gets closer: never all at once
        const roomy = 1.3 * clamp(480 / state.high, 1, 4) ** 0.7; // (fewer in a small cell)
        const level = Math.log2(200 / ((step / closer ** 0.75) * roomy));
        seen.step = 200 / 2 ** (Math.floor(level) + 1);
        seen.fine = level - Math.floor(level);
      }
      if (flight) {
        // it flies up the picture; to look at a place, from a little before it
        const way = [-Math.sin(cam.spin), Math.cos(cam.spin)];
        const back = cam.low ? 0 : 0.45 * (0.35 + 0.75 * cam.span);
        [seen.x, seen.y] = [seen.x - way[0] * back, seen.y - way[1] * back];
        const [fx, fy] = [cam.far[0] - way[0] * back, cam.far[1] - way[1] * back];
        const gone = fx * way[0] + fy * way[1];
        const aside = fx * way[1] - fy * way[0];
        seen.spin = 0;
        this.fly(seen, { way, gone, aside }, gen, state, cam.span);
      }
      return seen;
    }
    if (state.near)
      return { spin, land, map, step, turn: 0, rise: 0, levels: 0, fit: 1, sweep: -1, ...state.near };
    if (land.real && !flight) {
      // to and fro inside its edges
      const [rx, ry] = slices ? [span / 2, span / 2] : this.reach(span, w, h);
      const within = (v, r) =>
        r >= 0.5
          ? 0.5
          : gen.aim === 'free'
            ? r + (1 - 2 * r) * this.fold((v - r) / (1 - 2 * r))
            : clamp(v, r, 1 - r);
      [x, y] = [within(x, rx), within(y, ry)];
    }
    const lap = land.real ? 2 : 1; // (a real place is flown over to and fro: there, then its mirror image)
    const view = {
      land,
      map,
      x: mod(x, lap),
      y: mod(y, lap),
      span,
      spin,
      step,
      turn: slices ? (t * gen.glide * 0.6 + state.hops * gen.turn * 0.7) % (2 * Math.PI) : 0,
      fit: clamp(w / h / 1.4, 0.68, 1) * (1 + 0.12 * state.punch), // the block turns: a narrow cell gets it smaller
      rise: (0.12 + 0.4 * gen.amount) * (0.85 + 0.5 * state.uLift),
      levels: Math.round((8 + 20 * gen.density) * (state.small ? 0.7 : 1)),
      sweep: state.sweep,
    };
    if (flight) this.fly(view, at, gen, state, span);
    return view;
  },

  /* a fly-over's view: how far it sees (`reach`), how high it flies (`cam`), where the horizon is (`hor`) */
  fly(view, at, gen, state, span) {
    const { land } = view;
    view.levels = Math.round((18 + 28 * gen.density) * (state.small ? 0.7 : 1));
    view.reach = 0.35 + 0.75 * span;
    view.way = at.way;
    view.fov = 0.95 * (1 - 0.2 * state.punch);
    // (real slopes are gentler, but their hills are the whole range: lower, or they'd be needles)
    view.rise = view.reach * (land.real ? 0.62 : 1) * (0.1 + 0.32 * gen.amount) * (0.9 + 0.35 * state.uLift);
    view.hor = 0.2;
    // over the land just ahead, following it loosely
    let sum = 0;
    for (let i = 0; i < 8; i++) {
      const z = (i / 8) * 0.35 * view.reach;
      sum += Math.max(land.sea, this.height(land, view.x + at.way[0] * z, view.y + at.way[1] * z)) / 8;
    }
    view.cam = view.rise * (sum * 0.7 + 0.3) + view.reach * 0.075;
    const dz = view.reach / view.levels;
    view.gone = [mod(at.gone / dz, 1), mod(at.aside / (dz * 1.5), 1)];
  },

  /* nothing in a fly-over's view is higher than this: the highest of its squares, a few points each way (kept with the
     land) */
  highestAhead({ land, x, y, way, reach, fov }) {
    const N = land.side || this.SIDE;
    const n = 16; // squares each way
    const side = N / n; // points
    const fold = land.real ? this.fold : (v) => mod(v, 1);
    if (!land.squares) {
      land.squares = new Float32Array(n * n);
      land.h.forEach((v, k) => {
        const at = Math.floor(k / N / side) * n + Math.floor((k % N) / side);
        land.squares[at] = Math.max(land.squares[at], v);
      });
    }
    let high = 0;
    const [e, w] = way;
    // the squares round points no more than half a square apart, over a strip as wide as the widest cell sees
    const step = side / N / 2;
    for (let z = 0; z < reach * 1.15 + step; z += step) {
      const wide = Math.min(1, z * fov * 1.2 + step * 2);
      for (let a = -wide; a <= wide; a += step) {
        const i = Math.floor(fold(x + e * z + w * a) * n) % n;
        const j = Math.floor(fold(y + w * z - e * a) * n) % n;
        high = Math.max(high, land.squares[j * n + i]);
      }
    }
    return high;
  },

  /* the most a land rises over a whole land's width (made with the invented ones, else worked out once) */
  steepest(land) {
    if (land.steep) return land.steep;
    const N = land.side || this.SIDE;
    const { h } = land;
    let most = 0;
    for (let j = 1; j < N - 1; j++)
      for (let i = 1; i < N - 1; i++) {
        const k = j * N + i;
        most = Math.max(most, (h[k + 1] - h[k - 1]) ** 2 + (h[k + N] - h[k - N]) ** 2);
      }
    return (land.steep = (Math.sqrt(most) * N) / 2);
  },

  degrees(view) {
    const angle = view.way ? Math.atan2(view.way[0], view.way[1]) : view.turn;
    return String(Math.round(mod((angle * 180) / Math.PI, 360)) % 360).padStart(3, '0');
  },

  /* A place on the land → where it is in the box `map` of the picture ({ x, y, inside }). */
  place(view, map, at) {
    const side = Math.min(map.w, map.h);
    const lap = view.map === 'flight' && view.land.real ? 2 : 1; // (its mirror image has no names)
    let qx = (lap * this.wrap((at.x - view.x) / lap, lap === 2 ? null : view.land)) / view.span;
    let qy = (lap * this.wrap((at.y - view.y) / lap, lap === 2 ? null : view.land)) / view.span;
    let inside = true;
    let ahead = true;
    if (view.map === 'slices') {
      // as the shader's: turned, then seen at an angle
      const bx = qx / 0.5;
      const by = qy / 0.5;
      const c = Math.cos(view.turn);
      const s = Math.sin(view.turn);
      inside = Math.max(Math.abs(bx), Math.abs(by)) < 1;
      qx = view.fit * 0.5 * (c * bx - s * by);
      qy = view.fit * (0.5 * (s * bx + c * by) * 0.52 + at.h * view.rise * 0.854 - 0.17);
    } else if (view.map === 'flight') {
      const [e, n] = view.way;
      const dx = qx * view.span;
      const dy = qy * view.span;
      const z = dx * e + dy * n; // ahead
      const aside = dx * n - dy * e;
      const deep = Math.max(0.001, z * view.fov);
      // as high as the net is there: straight between the rows before and behind it
      const dz = view.reach / view.levels;
      const first = view.reach * 0.1 - view.gone[0] * dz;
      const row = Math.floor((z - first) / dz);
      const on = (k) =>
        this.height(view.land, at.x + e * (first + k * dz - z), at.y + n * (first + k * dz - z));
      const part = (z - first) / dz - row;
      const up = on(row) * (1 - part) + on(row + 1) * part;
      const rises = (h) => (Math.max(h, view.land.sea) * view.rise - view.cam) / view.fov;
      qx = aside / deep;
      qy = view.hor + rises(up) / z;
      ahead = z > view.reach * 0.1;
      inside = z > view.reach * 0.14 && z < view.reach;
      // behind nearer land?
      for (let k = 0.2; inside && k < 0.95; k += 0.1) {
        const h = this.height(view.land, view.x + dx * k, view.y + dy * k);
        inside = view.hor + rises(h) / (z * k) < qy + 0.01;
      }
    } else if (view.spin) {
      const c = Math.cos(view.spin);
      const s = Math.sin(view.spin);
      [qx, qy] = [c * qx + s * qy, c * qy - s * qx];
    }
    const x = map.x + map.w / 2 + qx * side;
    const y = map.y + map.h / 2 - qy * side;
    return {
      x,
      y,
      ahead,
      inside: inside && x > map.x && x < map.x + map.w && y > map.y && y < map.y + map.h,
    };
  },
  /* …and the land at a place in the box (on a block of slices or a fly-over: as if it were flat) */
  under(view, map, x, y) {
    const side = Math.min(map.w, map.h);
    const qx = (x - map.x - map.w / 2) / side;
    const qy = (y - map.y - map.h / 2) / side;
    if (view.map === 'flight') {
      const [e, n] = view.way;
      const z = view.reach * clamp(0.55 - qy, 0.15, 1);
      const aside = qx * z * view.fov;
      const at = { x: view.x + e * z + n * aside, y: view.y + n * z - e * aside };
      return view.land.real ? { x: this.fold(at.x), y: this.fold(at.y) } : at;
    }
    if (view.map === 'slices') {
      const c = Math.cos(view.turn);
      const s = Math.sin(view.turn);
      const a = qx / view.fit;
      const b = -qy / view.fit / 0.52;
      return { x: view.x + (c * a + s * b) * view.span, y: view.y + (c * b - s * a) * view.span };
    }
    const c = Math.cos(view.spin) * view.span;
    const s = Math.sin(view.spin) * view.span;
    return { x: view.x + c * qx + s * qy, y: view.y + s * qx - c * qy };
  },
  /* the land along the section line, `k` (0–1) of the way across the box */
  across(view, map, k) {
    const flat = view.map !== 'slices' && view.map !== 'flight';
    return this.under(view, map, map.x + k * map.w, map.y + map.h * (flat ? this.SECTION : 0.5));
  },
  /* how high above the shore, 0–1 */
  above(land, h) {
    return Math.max(0, (h - land.sea) / (1 - land.sea));
  },

  /* the shader's side of it (Generators.drawShape); `dot`: a relief's dots, in drawn pixels */
  bind(gl, u, gen, state, w, h, dot) {
    const view = this.view(gen, state, w, h);
    const { land } = view;
    gl.activeTexture(gl.TEXTURE2);
    const flat = this.flat(gen, state);
    gl.bindTexture(gl.TEXTURE_2D, this.texture(gl, land, !flat));
    const ways = land.ways && gen.streets;
    if (ways) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.waysTexture(gl, land));
    }
    if (u.uShore) {
      gl.uniform1i(u.uShore, 4);
      if (land.real) {
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, this.texture(gl, land));
      }
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u.uLand, 2);
    if (u.uStreets) gl.uniform1i(u.uStreets, 3);
    if (u.uNear) {
      // round what a zoom goes to, once so much of it fills the view
      const there = view.pick && land.tiles && ways ? GenSeek.fine(view, w, h) : 0;
      const near = there > 0 && CityMap.texture(gl, land, view.pick);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, near ? near.texture : null);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(u.uClose, 5);
      gl.uniform4f(u.uNear, near ? near.x : 0, near ? near.y : 0, near ? near.size : 1, there);
    }
    if (u.uAt) gl.uniform2f(u.uAt, view.x, view.y);
    if (u.uSpin) gl.uniform2f(u.uSpin, Math.cos(view.spin), Math.sin(view.spin));
    if (u.uCursor && state.cam) gl.uniform2f(u.uCursor, 0, 0);
    else if (u.uCursor && !state.near) {
      const [cx, cy] = MapMotion.cursor(view, { x: 0, y: 0, w, h }, gen, state);
      gl.uniform2f(u.uCursor, ((cx - 0.5) * w) / Math.min(w, h), ((0.5 - cy) * h) / Math.min(w, h));
    }
    if (view.map === 'flight') {
      gl.uniform2f(u.uWay, ...view.way);
      gl.uniform2f(u.uGone, ...view.gone);
      Generators.set(gl, u, {
        uReach: view.reach,
        uCam: view.cam,
        uHor: view.hor,
        uFov: view.fov,
        uPeak: this.highestAhead(view),
        uSteep: this.steepest(land),
      });
    }
    gl.uniform2f(u.uWaves, ...(state.waves || [-1, -1]));
    Generators.set(gl, u, {
      uSpan: view.span,
      uSea: land.sea,
      uSide: land.side || this.SIDE,
      uReal: land.real ? 1 : 0,
      // (heights come in whole metres: half a metre off, no line fills a flat field)
      uLow: land.real ? (land.base + 0.5) / land.top : 0,
      uWays: ways ? 1 : 0,
      uMinor: ways && view.span * land.km < (land.km > 12 ? 30 : 8) ? 1 : 0,
      uStep: (view.step / land.top) * (1 - land.sea),
      uSweep: gen.scan > 0 ? view.sweep : -1,
      uScanBy: Object.keys(MAP_SCANS).indexOf(gen.scanBy),
      uFine: view.fine ?? -1,
      uLandPulse: state.waves ? gen.landPulse : 0,
      uSurge: state.surge || 0,
      uTurn: view.turn,
      uRise: view.rise,
      uLevels: view.levels,
      uFit: view.fit,
      uDot: dot,
      uFlat: view.map === 'heights' ? 1 : 0, // its characters are all as bright
      uPaper: this.bright(gen.back) ? 1 : 0,
    });
  },

  /* how big a relief's dots are, in output pixels (its detail says: twice the map's) */
  dots(box, state) {
    return state.near ? state.near.dot : Math.max(1, Math.round(Math.min(box.w, box.h) / 320));
  },

  /* is it a map seen from straight above (cheap to draw)? */
  flat(gen, state) {
    return gen.style === 'maps' && !['slices', 'flight'].includes(Object.keys(GEN_MAPS)[state.uPattern]);
  },

  /* the recipe's colour at a place on its palette, as the shaders' palette() */
  colourAt(gen, place) {
    const stops = GenShapes.stops(gen);
    const x = 3 * (1 - Math.abs(1 - (place % 2)));
    const i = Math.min(2, Math.floor(x));
    const mix = (c) => stops[i * 3 + c] + (stops[i * 3 + 3 + c] - stops[i * 3 + c]) * (x - i);
    return `rgb(${[0, 1, 2].map((c) => Math.round(mix(c) * 255))})`;
  },

  bright(hex) {
    const [r, g, b] = GenShapes.rgb(hex);
    return r * 0.3 + g * 0.6 + b * 0.1 > 0.5;
  },

  /* ── the picture ── */

  font: null, // 'loading' | 'ready' | 'failed'
  loaded: null, // the promise of it

  /* the typeface: → a promise; the preview looks again when it's there */
  loadFont() {
    if (this.loaded) return this.loaded;
    this.font = 'loading';
    const face = new FontFace('VT323', `url(data:font/woff;base64,${VT323_WOFF})`);
    return (this.loaded = face.load().then(
      () => {
        document.fonts.add(face);
        this.font = 'ready';
        if (Generators.atlases) Generators.atlases.clear(); // characters drawn in another typeface
        Generators.drawn = '';
        Preview.dirty = true;
      },
      (error) => {
        this.font = 'failed';
        console.warn('The maps have no lettering:', error);
      }
    ));
  },

  /* Where things go in a cell: `size` 'full' | 'some' | 'little', the text's height `t`, and the map's box. */
  layout(gen, map, rect) {
    const { x, y, w, h } = rect;
    if (gen.lettering === 'off') return { size: 'off', t: 0, map: rect };
    const short = Math.min(w, h);
    const size = short >= 480 ? 'full' : short >= 200 ? 'some' : 'little';
    const t =
      size === 'full' ? clamp(short * 0.026, 16, 60) : Math.max(size === 'some' ? 16 : 11, short * 0.066);
    const whole = map === 'slices' || map === 'flight' || size === 'little' || MapPanels.on(gen);
    if (gen.lettering === 'map' || whole) return { size, t, map: rect };
    // (whole pixels: a map that isn't on them is drawn soft)
    const pad = Math.round(t * 1.1);
    if (size === 'some') {
      const head = Math.round(t * 1.5);
      return { size, t, head, map: { x, y: y + head, w, h: h - head } };
    }
    const wide = w > h * 1.25; // a column of readouts beside the map, else only above and below it
    const head = Math.round(map === 'relief' ? short * 0.15 : t * 2.6);
    const foot = Math.round(map === 'relief' && !wide ? short * 0.17 : t * 2.4);
    const side = wide ? Math.round(clamp(w * 0.235, t * 13, w * 0.4)) : 0;
    const left = map === 'relief' ? 0 : pad;
    return {
      size,
      t,
      pad,
      head,
      foot,
      side,
      wide,
      map: { x: x + left, y: y + head, w: w - left * 2 - (side ? side + pad : 0), h: h - head - foot },
    };
  },

  /* A cell's map and its lettering; `draw(box, state)` draws the picture into a box (Generators.paintPicture). `state`
     gets `small` (a small cell) and, for a relief's detail, `near` (where to look instead: view). */
  paint(ctx, rect, gen, state, draw) {
    if (gen.lettering !== 'off' || (gen.finish === 'ascii' && gen.chars === 'map')) this.loadFont();
    const map = Object.keys(GEN_MAPS)[state.uPattern];
    const plan = this.layout(gen, map, rect);
    state = { ...state, small: Math.min(rect.w, rect.h) < 480 ? 1 : 0 };
    ctx.fillStyle = gen.back;
    if (plan.map !== rect) ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    const old = this.before(gen, state);
    if (old) {
      const pen = new ShowPen(ctx, this.colourAt(gen, 0), gen.back, Math.max(10, plan.t), state);
      pen.accent = this.colourAt(gen, 1);
      const was = { ...old, state: { ...state, uPattern: old.pattern } };
      const [from, to] = [(box) => draw(box, was.state, old.gen), (box) => draw(box, state)];
      GenChange.paint(pen, plan.map, GenChange.kind(gen, state.uOwn, old.n), old.k, old.n, from, to);
    } else draw(plan.map, state);
    if (plan.size === 'off' || this.font !== 'ready' || state.uBlack || state.uWhite > 0.5) return;
    const stops = GenShapes.stops(gen);
    const css = (at) => `rgb(${stops.slice(at * 3, at * 3 + 3).map((v) => Math.round(v * 255))})`;
    const flip = state.uInvert > 0;
    const paper = flip ? css(3) : gen.back;
    const pen = new MapPen(ctx, flip ? gen.back : css(this.bright(gen.back) ? 0 : 3), paper, plan.t, state);
    if (flip && plan.map !== rect) {
      // the columns turn over with the map
      ctx.fillStyle = paper;
      const m = plan.map;
      ctx.fillRect(rect.x, rect.y, rect.w, m.y - rect.y);
      ctx.fillRect(rect.x, m.y + m.h, rect.w, rect.y + rect.h - m.y - m.h);
      ctx.fillRect(rect.x, m.y, m.x - rect.x, m.h);
      ctx.fillRect(m.x + m.w, m.y, rect.x + rect.w - m.x - m.w, m.h);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    const view = this.view(gen, state, plan.map.w, plan.map.h);
    const sheet = {
      title: (gen.title || view.land.name).toUpperCase(),
      tag: `TOPO/${String((state.uOwn % 99) + 1).padStart(2, '0')}`,
      cursor: MapMotion.cursor(view, plan.map, gen, state),
      blink: state.uTime % 1.1 < 0.55,
    };
    const panels = MapPanels.on(gen);
    plan.panels = panels ? MapPanels.place(gen, state, view, plan, rect, sheet.title) : [];
    this.trail(pen, view, plan, gen, state);
    this.onMap(pen, view, plan, sheet, gen, (box, near) => draw(box, { ...state, near }));
    if (panels) MapPanels.draw(pen, view, plan, sheet, gen, state);
    else if (gen.lettering === 'full') this.around(pen, view, plan, sheet, rect, gen);
    ctx.restore();
  },

  /* What a drifting map was showing before, while it's changing: { gen, pattern, k (0–1), n (which change) }, or null.
     The kind of map changed by itself, or a tour moved on. */
  before(gen, state) {
    if (gen.change === 'cut') return null;
    const long = GenChange.length(gen);
    if (gen.tour) {
      const { n, into } = GenTour.moved(gen.tour, state.flow);
      const old = GenTour.at(gen.tour, n - 1);
      if (n > 0 && into < long && this.land(old))
        return { gen: old, pattern: state.uPattern, k: into / long, n };
    }
    if (state.was === undefined || state.was === state.uPattern || state.turned >= long) return null;
    return { gen, pattern: state.was, k: state.turned / long, n: state.turns };
  },

  /* lines back through the places the cursor was (gen.trail: how many) */
  trail(pen, view, plan, gen, state) {
    const { map, t, size } = plan;
    const many = Math.round(gen.trail * 8);
    if (!many || size === 'little' || gen.pointer === 'off' || gen.pointer === 'centre') return;
    const last = Math.ceil(state.stops);
    const at = ([cx, cy]) => [map.x + cx * map.w, map.y + cy * map.h];
    const points = [at(MapMotion.cursor(view, map, gen, state))];
    for (let k = 1; k <= many; k++) points.push(at(MapMotion.stop(view, map, gen, state, last - k)));
    for (let k = 1; k < points.length; k++) {
      pen.dashes(...points[k], ...points[k - 1]);
      const [x, y] = points[k];
      pen.back(x - t * 0.45, y - t * 0.45, t * 0.9, t * 0.9);
      pen.box(x - t * 0.32, y - t * 0.32, t * 0.64, t * 0.64, 0.12);
    }
  },

  /* ── lettering on the map ── */

  onMap(pen, view, plan, sheet, gen, draw) {
    const { map, t, size } = plan;
    const { land } = view;
    const full = size === 'full';
    pen.ctx.save();
    pen.ctx.beginPath();
    pen.ctx.rect(map.x, map.y, map.w, map.h);
    pen.ctx.clip();
    if (view.map === 'slices') {
      this.onSlices(pen, view, plan);
      if (gen.pointer === 'summits' && size !== 'little') this.pointer(pen, view, plan, sheet, []);
    } else {
      if (view.map === 'contour' && full) {
        const names = this.grid(pen, view, map, t);
        this.levelLabels(pen, view, map);
        for (const [name, x, y] of names) pen.knock(name, x, y, 0.85);
        if (!MapPanels.on(gen) || gen.placeSection !== 'off') this.section(pen, map, t);
      }
      const taken = [...plan.panels]; // where there is lettering already
      const framed = !MapPanels.on(gen);
      const plain = full && framed && !land.real && gen.finish === 'plain' && gen.lettering === 'full';
      if (view.map === 'relief' && plain) this.detail(pen, view, map, t, taken, draw);
      if ((view.map !== 'relief' || !framed) && gen.pointer !== 'off' && size !== 'little')
        this.pointer(pen, view, plan, sheet, taken);
      // summits, the highest first, where there's room
      const most = taken.length + (full ? 9 : size === 'some' ? 3 : 0);
      for (const peak of land.peaks) {
        if (taken.length >= most) break;
        const at = this.place(view, map, peak);
        const text = this.called(peak);
        const box = { x: at.x + t * 0.7, y: at.y - t * 0.55, w: pen.width(text) + t * 0.4, h: t * 0.92 };
        if (!at.inside || at.x < map.x + t || box.x + box.w > map.x + map.w - t * 0.3) continue;
        if (at.y < map.y + t || at.y > map.y + map.h - t) continue;
        const room = (o) =>
          box.x > o.x + o.w || o.x > box.x + box.w || box.y > o.y + o.h || o.y > box.y + box.h;
        if (!taken.every(room)) continue;
        taken.push(box);
        if (view.map === 'heights') {
          pen.back(at.x - t * 0.5, box.y, box.w + t * 1.2, box.h);
          pen.text(text, box.x + t * 0.2, box.y);
        } else pen.tag(text, box.x, box.y, t * 0.2);
        this.mark(pen, at, peak, t * 0.36);
      }
    }
    pen.ctx.restore();
    const stands = view.map === 'slices' || view.map === 'flight';
    if (size === 'little' || (gen.lettering === 'full' && stands && !full && !MapPanels.on(gen)))
      pen.tag(
        size === 'little' ? sheet.title : `${sheet.tag} ${sheet.title}`,
        map.x + t * 0.4,
        map.y + t * 0.4,
        t * 0.25
      );
  },

  /* the cursor, and the height under it unless a column of readouts says it */
  pointer(pen, view, plan, sheet, taken) {
    const { map, t } = plan;
    const [cx, cy] = sheet.cursor;
    const x = map.x + cx * map.w;
    const y = map.y + cy * map.h;
    const r = t * (plan.size === 'full' ? 1.8 : 1.1);
    pen.crosshair(x, y, r);
    taken.push({ x: x - r, y: y - r, w: r * 2, h: r * 2 });
    if (plan.side || plan.panels.some((panel) => panel.key === 'placeReading')) return;
    const { land } = view;
    const spot = this.under(view, map, x, y);
    const read = this.reading(land, spot.x, spot.y);
    const text = /\d/.test(read) ? `${read} M` : read;
    const box = { x: x + r * 0.75, y: y + r * 0.75, w: pen.width(text) + t * 0.3, h: t * 0.9 };
    pen.back(box.x, box.y, box.w, box.h);
    pen.text(text, box.x + t * 0.15, box.y);
    taken.push(box);
  },

  /* a cross each kilometre → the names of every other line, along the edges ([name, x, y] each) */
  grid(pen, view, map, t) {
    const side = Math.min(map.w, map.h);
    const { land } = view;
    const KM = this.km(land);
    const km = side / (view.span * KM);
    const every = [1, 2, 5, 10, 20, 50].find((n) => n * km > (land.real || n > 1 ? t * 1.5 : t * 2.2)) || 50;
    const from = this.under(view, map, map.x, map.y + map.h); // the south-west corner
    const e0 = Math.ceil((from.x * KM) / every) * every;
    const n0 = Math.ceil((from.y * KM) / every) * every;
    const px = (e) => map.x + (e - from.x * KM) * km;
    const py = (n) => map.y + map.h - (n - from.y * KM) * km;
    const name = (letter, value) => letter + String(((value % KM) + KM) % KM).padStart(2, '0');
    const marks = [];
    for (let e = e0; px(e) < map.x + map.w; e += every)
      for (let n = n0; py(n) > map.y; n += every)
        if (px(e) < map.x + map.w - t * 2.2 && py(n) < map.y + map.h - t * 1.3) marks.push([px(e), py(n)]);
    pen.crosses(marks, t * 0.24);
    const names = [];
    for (let e = e0; px(e) < map.x + map.w - t * 2; e += every)
      if (e % (every * 2) === 0 && px(e) > map.x + t * 2)
        names.push([name('E', e), px(e) - t * 0.6, map.y + map.h - t * 0.95]);
    for (let n = n0; py(n) > map.y + t; n += every)
      if (n % (every * 2) === 0 && py(n) < map.y + map.h - t * 2)
        names.push([name('N', n), map.x + map.w - t * 1.4, py(n) - t * 0.4]);
    return names;
  },

  SECTION: 0.62, // how far down the map the section line runs

  section(pen, map, t) {
    const y = map.y + map.h * this.SECTION;
    pen.dashes(map.x, y, map.x + map.w, y);
    pen.tag('A', map.x, y - t * 0.6, t * 0.3, 1.1);
    pen.tag("A'", map.x + map.w - t * 1.35, y - t * 0.6, t * 0.3, 1.1);
  },

  /* heights written along the heavier lines */
  levelLabels(pen, view, map) {
    for (const label of this.labelsAt(view.land, view.step * 5)) {
      const at = this.place(view, map, label);
      if (at.inside) pen.turned(String(label.metres), at.x, at.y, label.angle, 0.8);
    }
  },
  /* where: spots on every `metres` line, away from each other and from summits (kept with the land) */
  labelsAt(land, metres) {
    let list = land.levels.get(metres);
    if (list) return list;
    list = [];
    const N = this.SIDE;
    const random = seededRandom(metres * 3 + land.top);
    for (let tries = 0; tries < 9000 && list.length < 70; tries++) {
      const x = random();
      const y = random();
      const h = this.height(land, x, y);
      const level = Math.round(this.metres(land, h) / metres) * metres;
      if (level <= 0 || this.wet(land, x, y, h)) continue;
      const gx = ((this.height(land, x + 1 / N, y) - this.height(land, x - 1 / N, y)) * N) / 2;
      const gy = ((this.height(land, x, y + 1 / N) - this.height(land, x, y - 1 / N)) * N) / 2;
      const slope = Math.hypot(gx, gy);
      const off = this.heightOf(land, level) - h;
      if (slope < 0.5 || slope > 5 || Math.abs(off / slope) > 0.012) continue;
      const spot = { x: x + (off * gx) / slope ** 2, y: y + (off * gy) / slope ** 2, metres: level };
      if (list.some((other) => this.apart(spot, other, land) < 0.085)) continue;
      if (land.peaks.some((peak) => this.apart(spot, peak, land) < 0.04)) continue;
      const along = Math.atan2(gx, gy); // (screen: y down)
      spot.angle = Math.abs(along) > Math.PI / 2 ? along - Math.sign(along) * Math.PI : along;
      list.push(spot);
    }
    land.levels.set(metres, list);
    return list;
  },

  /* names on leader lines: a volcano's rim and crater, else the two highest summits in the block */
  onSlices(pen, view, plan) {
    const { map, t, size } = plan;
    const { land } = view;
    if (size === 'little') return;
    const deep = land.crater && this.metres(land, land.rim.h) - this.metres(land, land.crater.h);
    const points = land.crater
      ? [
          [`CRATER ${deep} M DEEP`, land.crater],
          [`RIM ${this.metres(land, land.rim.h)} M`, land.rim],
        ]
      : land.peaks
          .filter((peak) => this.place(view, map, peak).inside)
          .slice(0, 2)
          .map((peak) => [`${this.called(peak)}${peak.kind && peak.kind !== 'peak' ? '' : ' M'}`, peak]);
    const placed = points.map(([text, at]) => [text, this.place(view, map, at)]);
    placed.sort((a, b) => a[1].x - b[1].x);
    const side = Math.min(map.w, map.h);
    placed.forEach(([text, at], i) => {
      const way = i ? 1 : -1;
      // above what it points at, below the title
      const y = clamp(at.y - t * 2, map.y + t * (size === 'full' ? 3 : 2.9), map.y + map.h / 2 - side * 0.26);
      const long = pen.width(text) + t * 0.3;
      const bend =
        map.x + map.w / 2 + way * Math.max(t * 0.5, Math.min(side * 0.16, map.w / 2 - long - t * 0.4));
      const end = bend + way * long;
      pen.leader(at.x, at.y, bend, y, end);
      pen.knock(text, Math.min(bend, end) + t * 0.15, y - t * 1.05);
    });
  },

  /* the highest summit in view, boxed, and shown at twice the size in the corner */
  detail(pen, view, map, t, taken, draw) {
    const big = Math.round(Math.min(map.w, map.h) * 0.27);
    const bar = Math.round(t * 1.2);
    const small = big / 2;
    const corner = { x: map.x + bar, y: map.y + Math.round(t), w: big, h: big + bar };
    const clear = ({ x, y }) =>
      x - small > corner.x + big || (y - small > corner.y + corner.h && x - small / 2 > map.x);
    const fits = ({ x, y }) =>
      x + small / 2 < map.x + map.w && y - small / 2 > map.y && y + small / 2 < map.y + map.h;
    let at = null;
    const peak = view.land.peaks.find((one) => {
      at = this.place(view, map, one);
      return at.inside && clear(at) && fits(at);
    });
    if (!peak) return;
    pen.line(corner.x + big, corner.y + bar, at.x - small / 2, at.y - small / 2, 0.12);
    pen.box(at.x - small / 2, at.y - small / 2, small, small, 0.2);
    const { x, y } = corner;
    const box = { x, y: y + bar, w: big, h: big };
    draw(box, {
      x: peak.x,
      y: peak.y,
      span: (small / Math.min(map.w, map.h)) * view.span,
      dot: 2 * this.dots(map, {}),
    });
    pen.fill(x, y, big, bar);
    pen.text('DETAIL', x + t * 0.35, y + t * 0.12, 1, pen.paper);
    pen.text('2X', x + big - t * 1.1, y + t * 0.12, 1, pen.paper);
    pen.box(x, y, big, corner.h, 0.12);
    taken.push(corner);
  },

  /* ── lettering round the map ── */

  around(pen, view, plan, sheet, rect, gen) {
    const { t, size, map } = plan;
    if (size === 'little') return;
    if (size === 'some') {
      if (view.map === 'slices' || view.map === 'flight') return;
      pen.tag(sheet.tag, rect.x + t * 0.3, rect.y + t * 0.2, t * 0.3);
      const from = rect.x + t * 0.9 + pen.width(sheet.tag) + t * 0.6;
      pen.text(sheet.title, from, rect.y + t * 0.22);
      pen.line(rect.x, map.y, rect.x + rect.w, map.y, 0.08);
      return;
    }
    if (view.map === 'slices') return this.aroundSlices(pen, view, plan, sheet, rect);
    if (view.map === 'flight') return this.aroundFlight(pen, view, plan, sheet, rect);
    if (view.map === 'relief') return this.aroundRelief(pen, view, plan, sheet, rect);
    const right = rect.x + rect.w - plan.pad;
    const left = rect.x + plan.pad;
    const mid = rect.y + (plan.head - t) / 2;
    const foot = map.y + map.h + (plan.foot - t) / 2;
    const [cx, cy] = sheet.cursor;
    const spot = this.under(view, map, map.x + cx * map.w, map.y + cy * map.h);
    if (view.map === 'contour') {
      const from = left + pen.tag(sheet.tag, left, mid - t * 0.15, t * 0.5, 1.25) + t;
      pen.text(sheet.title, from, mid - t * 0.3, 1.5);
      const facts = [`CONTOUR ${view.step} M`, `INDEX ${view.step * 5} M`];
      const wide = facts.reduce((sum, fact) => sum + pen.width(fact) + t, 0);
      const start = from + pen.width(sheet.title, 1.5) + t;
      if (start + wide < right) {
        let x = right - wide + t;
        pen.line(start, mid + t / 2, x - t, mid + t / 2, 0.05);
        for (const fact of facts) {
          pen.text(fact, x, mid);
          x += pen.width(fact) + t;
        }
      }
      pen.box(map.x, map.y, map.w, map.h, 0.05);
      pen.prompt('SURVEY RUNNING', left, foot, sheet.blink);
      this.scale(pen, view, map, right, foot, t);
    } else {
      const asked = `plot ${sheet.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')} --mode ${gen.finish === 'ascii' ? 'ascii' : 'bands'}${gen.finish === 'plain' ? '' : ` --rows ${gen.rows}`}`;
      pen.text(`> ${asked}`, left, mid);
      pen.line(map.x, map.y, map.x + map.w, map.y, 0.08);
      pen.line(map.x, map.y + map.h, map.x + map.w, map.y + map.h, 0.08);
      pen.prompt('', left, foot, sheet.blink);
    }
    if (!plan.side) return;
    const x = map.x + map.w + plan.pad;
    const w = right - x;
    if (view.map === 'contour') this.readouts(pen, view, map, spot, x, w, t);
    else this.legend(pen, view, map, sheet, x, w, t, gen);
  },

  /* the contour survey's column: the cursor, the section, the areas */
  readouts(pen, view, map, spot, x, w, t) {
    const { land } = view;
    const km = (value) => ((value - Math.floor(value)) * this.KM).toFixed(2);
    const where = land.real
      ? Places.coordinates(land, spot.x, spot.y)
      : [`E ${km(spot.x)}`, `N ${km(spot.y)}`];
    let y = map.y;
    pen.line(x, y, x + w, y, 0.05);
    pen.text('CURSOR', x, y + t * 0.35);
    pen.textRight(where.join('  '), x + w, y + t * 0.35);
    const reading = this.reading(land, spot.x, spot.y);
    pen.text(reading, x, y + t * 1.4, 5);
    if (/\d/.test(reading)) pen.text('M', x + pen.width(reading, 5) + t * 0.5, y + t * 4, 2);
    // the section: bars along A–A'
    y = map.y + t * 7.4;
    pen.line(x, y, x + w, y, 0.05);
    const at = map.y + map.h * this.SECTION;
    const bars = 64;
    const tall = t * 5.4;
    const heights = Array.from({ length: bars }, (_, i) => {
      const p = this.under(view, map, map.x + ((i + 0.5) / bars) * map.w, at);
      return Math.max(0, this.metres(land, this.height(land, p.x, p.y)));
    });
    pen.text("SECTION A-A'", x, y + t * 0.35);
    pen.textRight(`MAX ${Math.max(...heights)}`, x + w, y + t * 0.35);
    const base = y + t * 1.8 + tall;
    pen.bars(
      heights.map((value, i) => {
        const high = Math.max(0, (value - (land.base || 0)) / land.top) * tall;
        return [x + (i / bars) * w, base - high, (w / bars) * 0.55, high];
      })
    );
    pen.line(x, base, x + w, base, 0.05);
    // areas by height, as many rows as there's room for
    y = base + t * 1.1;
    pen.line(x, y, x + w, y, 0.05);
    pen.text('AREA BY ELEVATION', x, y + t * 0.35);
    pen.textRight('%', x + w, y + t * 0.35);
    const most = Math.max(...land.areas);
    const room = w - t * 4.6;
    for (let i = 0; i < 10; i++) {
      const row = y + t * (1.6 + i * 0.92);
      if (row + t > map.y + map.h) break;
      const area = land.areas[9 - i];
      pen.textRight(
        String(land.real ? this.metres(land, (9 - i) / 10) : Math.round(((9 - i) * land.top) / 100) * 10),
        x + t * 1.9,
        row,
        0.85
      );
      pen.fill(x + t * 2.3, row + t * 0.15, Math.max(1, (area / most) * room), t * 0.58);
      pen.text(area.toFixed(1), x + t * 2.6 + (area / most) * room, row, 0.85);
    }
    this.summits(pen, view, map, x, y + t * 11.7, w, t);
  },

  /* the height bands' column: the name, what each character stands for, the summits */
  legend(pen, view, map, sheet, x, w, t, gen) {
    const drift = pen.state.uDrift;
    const { land } = view;
    const words = sheet.title.split(' ');
    const big = Math.min(4, (w / Math.max(...words.map((word) => pen.width(word)))) * 0.98);
    let y = map.y - t * 0.2;
    for (const word of words.slice(0, 3)) {
      pen.text(word, x, y, big);
      y += t * big * 0.74;
    }
    pen.text(sheet.tag, x, y + t * 0.5);
    const chars = [...GEN_CHARSETS[gen.chars][1]];
    const ascii = gen.finish === 'ascii';
    const bands = ascii ? Math.min(10, chars.length - 2) : 10;
    const step = t * 1.08;
    y = Math.max(y + t * 2.4, map.y + map.h - step * (bands + 8));
    pen.fill(x, y, w, t * 1.25);
    pen.text('RAMP, LOWER BOUND', x + t * 0.35, y + t * 0.15, 1, pen.paper);
    y += t * 1.6;
    const n = ascii ? chars.length - 2 : 10;
    for (let i = 0; i < bands; i++) {
      const band = Math.round(((bands - 1 - i) * (n - 1)) / Math.max(1, bands - 1));
      if (ascii) pen.text(chars[band + 2].repeat(12), x + t * 0.35, y);
      else {
        const colour = gen.colourBy === 'shape' ? this.colourAt(gen, drift + (band + 0.5) / n) : pen.ink;
        pen.tone((band + 2) / 11, colour, x + t * 0.35, y + t * 0.1, t * 4.6, t * 0.85);
      }
      pen.textRight(
        `${Math.round((band / n) ** (1 / 0.85) * land.top + (land.base || 0))} M`,
        x + w - t * 0.35,
        y
      );
      y += step;
    }
    this.summits(pen, view, map, x, y + t * 0.5, w, t);
  },

  /* the summits in view, the highest first, as many as fit above the map's foot */
  summits(pen, view, map, x, y, w, t) {
    const rows = Math.floor((map.y + map.h - y - t * 1.5) / (t * 1.08));
    if (rows < 2) return;
    pen.fill(x, y, w, t * 1.25);
    pen.text('SUMMITS', x + t * 0.35, y + t * 0.15, 1, pen.paper);
    y += t * 1.6;
    const seen = view.land.peaks.filter(
      (peak) => (!peak.kind || peak.kind === 'peak') && this.place(view, map, peak).inside
    );
    if (view.land.real && !seen.length) return;
    for (const peak of seen.slice(0, Math.min(rows, 8))) {
      const end = `${peak.metres} M`;
      const dots = Math.max(0, Math.floor((w - t * 1.5 - pen.width(peak.name + end)) / pen.width('.')));
      pen.text(`${peak.name} ${'.'.repeat(dots)}`, x + t * 0.35, y);
      pen.textRight(end, x + w - t * 0.35, y);
      y += t * 1.08;
    }
  },

  aroundSlices(pen, view, plan, sheet, rect) {
    const { t } = plan;
    const { land } = view;
    const gap = t * 0.9;
    pen.corners(rect.x + gap, rect.y + gap, rect.w - gap * 2, rect.h - gap * 2, t * 1.5);
    const big = Math.min(4.8, (rect.w * 0.4) / pen.width(sheet.title));
    pen.text(sheet.title, rect.x + t * 2.1, rect.y + t * 1.5, big);
    pen.text(
      `${view.levels} SLICES / ${Math.round(land.top / view.levels)} M STEP`,
      rect.x + t * 2.1,
      rect.y + t * (1.9 + big)
    );
    const low = rect.y + rect.h - t * 2;
    const km = (view.span * this.km(land)).toFixed(1);
    pen.tag(sheet.tag, rect.x + t * 2.1, low - t * 3.9, t * 0.35);
    pen.text(`${km} x ${km} KM`, rect.x + t * 2.1, low - t * 2.3);
    pen.text(`VIEW ${this.degrees(view)} DEG`, rect.x + t * 2.1, low - t * 1.1);
    if (rect.w < rect.h * 1.2) return;
    // the heights of the slices
    const x = rect.x + rect.w - t * 6.4;
    const top = rect.y + rect.h * 0.22;
    const tall = rect.h * 0.6;
    pen.text('ELEV M', x, top - t * 1.6);
    const n = view.levels;
    for (let i = 0; i < n; i++) {
      const y = top + tall * (1 - i / (n - 1));
      const major = i % 5 === 0;
      pen.line(x, y, x + t * (major ? 2 : 1), y, major ? 0.11 : 0.055);
      if (major)
        pen.text(String(Math.round((i / n) * land.top + (land.base || 0))), x + t * 2.4, y - t * 0.5);
    }
    if (view.sweep >= 0) pen.fill(x - t * 0.8, top + tall * (1 - view.sweep) - t * 0.15, t * 0.5, t * 0.3);
  },

  aroundFlight(pen, view, plan, sheet, rect) {
    const { t } = plan;
    const gap = t * 0.9;
    const x = rect.x + t * 2.1;
    pen.corners(rect.x + gap, rect.y + gap, rect.w - gap * 2, rect.h - gap * 2, t * 1.5);
    const big = Math.min(3.4, (rect.w * 0.4) / pen.width(sheet.title));
    pen.knock(sheet.title, x, rect.y + t * 1.5, big);
    pen.tag(sheet.tag, x, rect.y + t * (1.9 + big), t * 0.35);
    // the way flown, on a strip, and the height over the land
    const mid = rect.x + rect.w / 2;
    const y = rect.y + rect.h - t * 3.6;
    const way = Number(this.degrees(view));
    const wide = Math.min(rect.w * 0.2, t * 9);
    pen.back(mid - wide, y - t * 0.3, wide * 2, t * 2.3);
    for (let d = Math.ceil((way - 40) / 10) * 10; d <= way + 40; d += 10) {
      const at = mid + ((d - way) / 40) * wide;
      pen.line(at, y, at, y + t * (d % 30 ? 0.4 : 0.8), 0.08);
      if (d % 30 === 0 && Math.abs(d - way) > 9)
        pen.text(String(mod(d, 360)).padStart(3, '0'), at - pen.width('000') / 2, y + t * 0.9);
    }
    pen.tag(this.degrees(view), mid - pen.width('000') / 2 - t * 0.25, y + t * 0.6, t * 0.25);
    const { land } = view;
    const below = this.metres(land, Math.max(land.sea, this.height(land, view.x, view.y)));
    const high = Math.max(below, this.metres(land, view.cam / view.rise));
    const text = [`ALT ${String(high).padStart(4, '0')} M`, `GND ${String(below).padStart(4, '0')} M`];
    text.forEach((line, i) =>
      pen.knock(line, rect.x + rect.w - t * 2.1 - pen.width(line), rect.y + t * (1.8 + i * 1.2))
    );
  },

  aroundRelief(pen, view, plan, sheet, rect) {
    const { t, map } = plan;
    const { land } = view;
    const pad = t * 1.2;
    const big = Math.min((plan.head / t) * 1.02, (rect.w - pad * 2) / pen.width(sheet.title));
    pen.text(sheet.title, rect.x + pad, rect.y + (plan.head - t * big * 0.96) / 2, big);
    pen.line(map.x, map.y, rect.x + rect.w, map.y, 0.2);
    pen.line(map.x, map.y + map.h, map.x + map.w, map.y + map.h, 0.2);
    const facts = (x, y, w) => {
      pen.tag(sheet.tag, x, y, t * 0.35);
      const km = view.span * this.km(land);
      const side = Math.min(map.w, map.h);
      pen.text(
        `${((map.w / side) * km).toFixed(1)} x ${((map.h / side) * km).toFixed(1)} KM`,
        x,
        y + t * 1.7
      );
      pen.text('LIGHT FROM NW', x, y + t * 2.8);
      return w;
    };
    const share = (x, y, w) => {
      pen.text(`LAND ${land.dry}%`, x, y);
      pen.box(x, y + t * 1.4, w, t * 0.9, 0.1);
      pen.fill(x, y + t * 1.4, (w * land.dry) / 100, t * 0.9);
    };
    if (!plan.side) {
      const y = map.y + map.h + (plan.foot - t * 3.9) / 2;
      facts(rect.x + pad, y, 0);
      share(rect.x + rect.w - pad - t * 11, y, t * 11);
      this.scale(pen, view, map, rect.x + rect.w - pad, y + t * 2.8, t);
      return;
    }
    // a column on the right
    const x = map.x + map.w + plan.pad;
    const w = rect.x + rect.w - pad - x;
    pen.line(map.x + map.w, map.y, map.x + map.w, map.y + map.h, 0.2);
    facts(x, map.y + pad, w);
    share(x, map.y + t * 6.2, w);
    this.summits(pen, view, map, x, map.y + t * 10, w, t);
    const low = map.y + map.h + (plan.foot - t) / 2;
    this.scale(pen, view, map, rect.x + rect.w - pad, low, t);
    pen.prompt('RELIEF 1 BIT', rect.x + pad, low, sheet.blink);
  },

  /* a scale bar ending at `right` */
  scale(pen, view, map, right, y, t, room = t * 14) {
    const km = Math.min(map.w, map.h) / (view.span * this.km(view.land));
    const length = [1, 2, 3, 5, 10, 20].filter((n) => n * km < room).pop() || 1;
    const text = `${length} KM`;
    const x = right - pen.width(text) - t * 0.4 - length * km;
    pen.box(x, y + t * 0.28, length * km, t * 0.45, 0.08);
    pen.fill(x, y + t * 0.28, (length * km) / 3, t * 0.45);
    pen.fill(x + (length * km * 2) / 3, y + t * 0.28, (length * km) / 3, t * 0.45);
    pen.text('0', x - t * 0.7, y);
    pen.textRight(text, right, y);
  },
};

/* The lettering's pen: two colours, no greys, everything measured in text heights (`t`). A glitch swaps some characters
   for others for a moment (from the beat's number, so a render agrees). */
class MapPen {
  constructor(ctx, ink, paper, t, state) {
    Object.assign(this, { ctx, ink, paper, t, state, mess: 0 }); // mess: 0–1, characters scrambled
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  // VT323: every character 0.4 of the size wide
  width(text, k = 1) {
    return text.length * 0.4 * this.t * k;
  }
  /* `k` × the text's height; y is the top of its line */
  text(text, x, y, k = 1, colour = this.ink) {
    const { ctx, t } = this;
    ctx.fillStyle = colour;
    ctx.font = `${t * k}px VT323`;
    ctx.fillText(this.garble(text), x, y + t * k * 0.78);
  }
  textRight(text, x, y, k = 1) {
    this.text(text, x - this.width(text, k), y, k);
  }
  garble(text) {
    const share = Math.max(this.state.uGlitch * 0.5, this.state.uCorrupt * 0.6, this.mess);
    if (share < 0.02) return text;
    const random = seededRandom(this.state.uSeed * 53 + text.length * 7 + Math.floor(this.state.uTime * 12));
    return [...text]
      .map((c) => (c !== ' ' && random() < share ? '#%@*/\\|=+-_01'[Math.floor(random() * 13)] : c))
      .join('');
  }

  fill(x, y, w, h) {
    this.ctx.fillStyle = this.ink;
    this.ctx.fillRect(x, y, w, h);
  }
  /* the paper showing: behind text, so the map doesn't run through it */
  back(x, y, w, h) {
    this.ctx.fillStyle = this.paper;
    this.ctx.fillRect(x, y, w, h);
  }
  /* a block of the height bands' tones */
  tone(share, colour, x, y, w, h) {
    const { ctx } = this;
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * share;
    ctx.fillStyle = colour;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = alpha;
  }
  bars(list) {
    for (const [x, y, w, h] of list) this.fill(x, y, w, h);
  }
  /* text on a block of the ink → its width */
  tag(text, x, y, pad, k = 1) {
    const { t } = this;
    const w = this.width(text, k) + pad * 2;
    this.fill(x, y, w, t * k * 1.08);
    this.text(text, x + pad, y + t * k * 0.06, k, this.paper);
    return w;
  }
  knock(text, x, y, k = 1) {
    this.back(x - this.t * 0.12, y, this.width(text, k) + this.t * 0.24, this.t * k * 0.95);
    this.text(text, x, y, k);
  }
  turned(text, x, y, angle, k) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    this.knock(text, -this.width(text, k) / 2, -this.t * k * 0.48, k);
    ctx.restore();
  }

  stroke(width, colour = this.ink) {
    const { ctx, t } = this;
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(1, width * t);
    ctx.stroke();
  }
  /* what's in the path, with the paper showing round it */
  outlined(width) {
    this.stroke(width + 0.22, this.paper);
    this.stroke(width);
  }
  line(x0, y0, x1, y1, width) {
    this.ctx.beginPath();
    this.ctx.moveTo(x0, y0);
    this.ctx.lineTo(x1, y1);
    this.stroke(width);
  }
  box(x, y, w, h, width) {
    this.ctx.beginPath();
    this.ctx.rect(x, y, w, h);
    this.stroke(width);
  }
  dashes(x0, y0, x1, y1) {
    const { ctx, t } = this;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    this.stroke(0.28, this.paper);
    ctx.setLineDash([t * 0.6, t * 0.35]);
    this.stroke(0.12);
    ctx.setLineDash([]);
  }
  /* the four corners of a square round (x, y), r to each side; they reach in to `open` × r of its middle lines */
  brackets(x, y, r, open) {
    const { ctx } = this;
    ctx.beginPath();
    for (const [a, b] of [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ]) {
      ctx.moveTo(x + a * r, y + b * r * open);
      ctx.lineTo(x + a * r, y + b * r);
      ctx.lineTo(x + a * r * open, y + b * r);
    }
  }
  crosses(list, r) {
    const { ctx } = this;
    ctx.beginPath();
    for (const [x, y] of list) {
      ctx.moveTo(x - r, y);
      ctx.lineTo(x + r, y);
      ctx.moveTo(x, y - r);
      ctx.lineTo(x, y + r);
    }
    this.outlined(0.08);
  }
  dot(x, y, r, colour = this.ink) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = colour;
    ctx.fill();
  }

  triangle(x, y, r) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y + r * 0.8);
    ctx.lineTo(x - r, y + r * 0.8);
    ctx.closePath();
    this.stroke(0.24, this.paper);
    ctx.fillStyle = this.ink;
    ctx.fill();
  }
  /* corners of a box, `r` long each way */
  corners(x, y, w, h, r) {
    this.cornerPath(x, y, w, h, r);
    this.stroke(0.11);
  }
  cornerPath(x, y, w, h, r) {
    const { ctx } = this;
    ctx.beginPath();
    for (const [cx, cy, sx, sy] of [
      [x, y, 1, 1],
      [x + w, y, -1, 1],
      [x + w, y + h, -1, -1],
      [x, y + h, 1, -1],
    ]) {
      ctx.moveTo(cx + sx * r, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * r);
    }
  }
  crosshair(x, y, r) {
    const { ctx } = this;
    this.cornerPath(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7, r * 0.38);
    this.outlined(0.11);
    ctx.beginPath();
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      ctx.moveTo(x + dx * r * 0.3, y + dy * r * 0.3);
      ctx.lineTo(x + dx * r, y + dy * r);
    }
    this.outlined(0.11);
  }
  leader(x, y, bend, top, end) {
    const { ctx, t } = this;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(bend, top);
    ctx.lineTo(end, top);
    this.outlined(0.08);
    this.fill(x - t * 0.22, y - t * 0.22, t * 0.44, t * 0.44);
  }
  prompt(text, x, y, on) {
    const line = text ? `> ${text} ` : '> ';
    this.text(line, x, y);
    if (on) this.fill(x + this.width(line), y + this.t * 0.05, this.t * 0.42, this.t * 0.9);
  }
}
