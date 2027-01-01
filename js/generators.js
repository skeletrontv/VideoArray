/* generators.js: live sources. A generator is a saved recipe (a glitch pattern, a second layer, hits,
 * highlights, characters, colour) that a cell plays instead of clips: a source of kind 'gen' whose id is one of
 * project.generators. Nothing is written to disk; every frame is drawn from the recipe, the composition time and
 * the track's sound: as ASCII characters (this file's patterns), lines and 3D shapes (`style`; genshapes.js), maps
 * (genmaps.js), things under a microscope (genbio.js), angels (genangels.js) or slices of your own pictures (genslices.js).
 *
 * Defines: GEN_PATTERNS, GEN_BLENDS, GEN_HITS, GEN_HIGHLIGHTS, GEN_CHARSETS, GEN_VARY, Generators
 *
 * Generators.drawCell(ctx, rect, cell, index, project, time) is called by Compositor.cells (and drawMatrix), like
 * Logos.drawCell for image cells, so the preview and the render both get it; Schedule.at gives a gen cell no
 * layers, so no deck or ClipReader opens for it. What it draws is a function of the recipe, `time` and
 * Sound.values / Sound.lastBeat (the analysis, never the live analyser, except for live input in the preview,
 * as everywhere else). Hits and the auto pattern changes are picked by hashing the recipe's seed with the beat's
 * number; with no track and no BPM a steady 120 BPM grid stands in for the beats, and nothing pulses (silent).
 *
 * How it draws: one shared WebGL OffscreenCanvas. Pass 1 runs once per character (cols × rows, from the cell's
 * size in output pixels and recipe.rows, so the preview and the render get the same grid): the pattern, layer B,
 * hits and highlights → glyph index, brightness and a highlight flag. Pass 2 runs per pixel: the glyph from an
 * atlas, the brightest highlighted cells filled solid. The result is copied into the cell with drawImage.
 * A line or 3D shape is one pass of its own, or takes the place of pass 1 (its finish: ASCII or Pixels). What was drawn
 * last is kept while the next asks for exactly the same (`drawn`). Cells showing one recipe alike (Fill's Synced, or Cells:
 * Same) are copies of one drawing: gencopies.js.
 * With Seamless loop on it ends where it began, or goes over from its end into its start: genloop.js.
 *
 * Per cell (recipe.vary, GEN_VARY): cells playing one recipe differ by a hash of cell.seed: 'offset' gives each its
 * own moment (time offset, the beat its auto changes land on, its own hits), 'own' also its own pattern picks and
 * noise. The sound and the beats stay the composition's, so every cell still hits on the beat.
 *
 * Its scene changes (another pattern, shot, place) can play with the project's Transitions: genscenes.js, from `paint`.
 *
 * In folders: a recipe's id can sit in your folders (bins) next to clip ids. Media.playlistFor hands the schedule
 * `Generators.clipFor(project, id)`, a stand-in clip ({ live: id }, LENGTH seconds long), so swaps and playlists
 * pick it like a clip. Its layers carry `now` (the composition time, Schedule.stateAt); the preview and the export
 * open no deck or reader for them and draw them with `Generators.picture` (a 16:9 picture whose paint draws the
 * recipe at the layer's time), so transitions, blends and matrix groups treat it like any clip.
 */
'use strict';

const GEN_PATTERNS = {
  noise: 'Noise',
  plasma: 'Plasma',
  tunnel: 'Tunnel',
  rain: 'Rain',
  static: 'Static',
  waves: 'Waves',
  tear: 'Tear',
  blocks: 'Blocks',
  vhs: 'VHS',
  cracks: 'Cracks',
  datamosh: 'Datamosh',
  pixelsort: 'Pixel sort',
  bytes: 'Bytes',
  shards: 'Shards',
  xor: 'XOR',
  zoom: 'Zoom',
  smear: 'Smear',
  interlace: 'Interlace',
  spectrum: 'Spectrum',
  wireframe: 'Wireframe',
  bundles: 'Line bundles',
  contours: 'Contours',
  stretch: 'Stretch',
  dust: 'Dust',
  collage: 'Collage',
};
const GEN_BLENDS = {
  max: 'Lighten',
  add: 'Add',
  diff: 'Difference',
  xor: 'XOR',
  mult: 'Multiply',
  mask: 'Cut out',
};
// contrast moments, one picked per hit
const GEN_HITS = ['invert', 'threshold', 'blackout', 'whiteout', 'corrupt', 'freeze'];
const GEN_HIGHLIGHTS = {
  both: 'Small, on beats',
  beats: 'On beats',
  sparse: 'Small patches',
  always: 'Anywhere',
};
const GEN_CHARSETS = {
  classic: ['Classic', ' .:-=+*#%@'],
  detail: ['Detailed', ' .\'`^",:;Il!i~+_-?][}{1)(|tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$'],
  blocks: ['Blocks', ' ░▒▓█'],
  binary: ['Binary', ' .01'],
  glitch: ['Glitch', ' ·:¦+x╳#▓█'],
  map: ['Map', ' _.:-=+*o#%@'], // (the maps' height bands start at the third: the second marks the sea)
};
const GEN_LINES = '-/|\\'; // line characters by direction, after each set

// (numbers this big have no room left for a fraction: after an hour or so of a show a time slot's hash was always 0)
const GEN_HASH = `float hash(vec2 p){ p -= step(16384., abs(p)) * 1024. * floor(p / 1024.); p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`;
/* A live source that ends where it began (GenLoop, 'fit'): its shader is made with LOOP, and uLoop is how long that is in
   the pattern's own seconds. Then a speed for sin() is the nearest that makes whole turns (CYC), one for fract() whole laps
   (LAP), a second one that is added to another speed also whole turns together (AND), and a drift over noise goes round in a
   circle as fast (WAY). Without LOOP they are just what is written in them. LAPS is noise that comes round along y: `rate`
   is how fast t moves it. Flights go `rate` a second over a land that comes round too: LAID is noise over it (k its scale,
   o an offset), EVEN a square of it a whole number of which make a lap, ROUND the cubes' numbers. */
const GEN_LAP = `
#ifdef LOOP
uniform float uLoop;
float CYC(float k){ return (k < 0. ? -1. : 1.) * max(1., floor(abs(k) * uLoop / 6.2831853 + .5)) * 6.2831853 / uLoop; }
float LAP(float k){ return (k < 0. ? -1. : 1.) * max(1., floor(abs(k) * uLoop + .5)) / uLoop; }
vec2 away_(vec2 v, float t){ float a = 6.2831853 * t / uLoop; return length(v) * uLoop / 6.2831853 * vec2(cos(a), sin(a)); }
float laps_(vec2 p, float many){
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  float y0 = mod(i.y, many), y1 = mod(i.y + 1., many);
  return mix(mix(hash(vec2(i.x, y0)), hash(vec2(i.x + 1., y0)), u.x), mix(hash(vec2(i.x, y1)), hash(vec2(i.x + 1., y1)), u.x), u.y);
}
#define AND(k, both, one) (CYC(both) - (one))
#define WAY(x, y) away_(vec2(x, y), t)
#define LAPS(x, y, rate) laps_(vec2(x, t * LAP(rate) + (y)), max(1., floor((rate) * uLoop + .5)))
#define MORE(k) (k)
#define ROUND(at, rate) vec3((at).xy, mod((at).z, max(1., floor((rate) * uLoop + .5))))
#define EVEN(size, rate) ((rate) * uLoop / max(1., floor((rate) * uLoop / (size) + .5)))
#define LAID(p, k, o, rate) laps_(vec2((p).x * (k), (p).y / EVEN(1. / (k), rate)) + (o), floor((rate) * uLoop / EVEN(1. / (k), rate) + .5))
#define UNDER_PACE 1.
#else
#define CYC(k) (k)
#define LAP(k) (k)
#define AND(k, both, one) (k)
#define WAY(x, y) vec2(t * (x), t * (y))
#define LAPS(x, y, rate) noise(vec2(x, t * (rate) + (y)))
#define MORE(k) 0.
#define ROUND(at, rate) (at)
#define EVEN(size, rate) (size)
#define LAID(p, k, o, rate) noise((p) * (k) + (o))
#define UNDER_PACE 1.13
#endif`;

const GEN_VS = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';

// Pass 1: one fragment per character. r = glyph index / 255, g = brightness, a = highlight.
const GEN_FIELD_FS = `
precision highp float;
uniform vec2 uGrid;
uniform float uAspect, uTime, uBass, uMid, uHigh, uPulse, uBeat, uSeed, uPattern, uPattern2, uBlend, uMix, uAmount, uGlitch, uN;
uniform float uInvert, uThresh, uBlack, uWhite, uCorrupt, uFreeze, uHighs, uPatches, uBase;
${GEN_HASH}
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y); }
${GEN_LAP}
float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= .5; } return v; }

// macroblock corruption: random blocks of static, stripes or smears, a new set every 1/8 s
float corrupt(vec2 c, float t, float amount){
  vec2 size = vec2(8., 4.), b = floor(c / size), l = mod(c, size);
  float slot = floor(t * 8.), h = hash(b + slot * vec2(3.1, 1.7));
  if (h < 1. - amount) return -1.;
  float kind = hash(b * 1.3 + slot);
  if (kind < .3) return step(.5, hash(c + slot));
  if (kind < .6) return fract((l.x + l.y * 2.) / 6. + t * LAP(2.));
  if (kind < .8) return l.x / size.x;
  return hash(vec2(b.y, slot)) > .5 ? 1. : 0.;
}

// Line patterns set gDir to say which way their lines run (1 -, 2 /, 3 |, 4 backslash): those cells get line characters.
float gDir;

// wireframe: a lattice of thin lines in perspective, some segments missing, drifting towards you
float wire(vec2 q, float S, float t){
  float v = 0.;
  vec2 d = q - vec2(.18 * sin(t * CYC(.13)), .12 * cos(t * CYC(.11)));
  for (int k = 0; k < 5; k++) {
    float fk = float(k);
    float z = 1. - fract(fk / 5. + t * LAP(.05) * (1. + uBass * 1.5) + uPulse * .02);
    float s = 2.5 / (z * 1.8 + .12);
    vec2 g = d * s + vec2(fk * 3.7, fk * 1.3), cl = floor(g), f = fract(g);
    float wx = s / S, wy = s * uAspect / S;
    float fade = smoothstep(1., .55, z) * smoothstep(0., .1, z);
    float vx = step(f.x, wx) * step(.5, hash(vec2(cl.x, fk))) * step(.35, hash(vec2(cl.x, cl.y + fk * 9.)));
    float hy = step(f.y, wy) * step(.55, hash(vec2(cl.y, fk + 4.))) * step(.45, hash(vec2(cl.x + 3., cl.y + fk * 7.)));
    float b = fade * (.55 + .45 * hash(vec2(cl.x, fk + 2.)));
    if (vx * b > v) { v = vx * b; gDir = 3.; }
    if (hy * b > v) { v = hy * b; gDir = 1.; }
    // a bright knot where lines cross, now and then
    v = max(v, vx * hy * step(.8, hash(cl + fk)) * fade);
  }
  return v;
}

// bundles: clusters of thin vertical lines running down from the top, and bands of horizontal ones
float bundles(vec2 c, float t){
  float slot = floor(t * 1.5) + uSeed * 3.;
  float y = 1. - c.y / uGrid.y, xf = c.x / uGrid.x;
  float vb = step(.5, hash(vec2(floor(c.x / 14.), slot)));
  float vl = step(.55, hash(vec2(c.x, floor(slot * .5))));
  float vert = vb * vl * step(y, hash(vec2(c.x, slot + 1.)) * (.6 + uBass * .6));
  float hb = step(.55, hash(vec2(floor(c.y / 6.), slot + 4.)));
  float hl = step(.5, hash(vec2(c.y, floor(slot * .5) + 7.)));
  float x0 = hash(vec2(floor(c.y / 6.), slot + 5.));
  float hor = hb * hl * step(x0, xf) * step(xf, x0 + hash(vec2(c.y, slot + 6.)) * .7);
  float v = max(vert * (.65 + .35 * step(.9, hash(vec2(c.x, 3.)))), hor * (.35 + .65 * hash(vec2(c.y, 2.))));
  if (v > 0.) gDir = vert >= hor ? 3. : 1.;
  return v;
}

// contours: blueprint-like curves, the level lines of a slow field, with grey specks between
float contourField(vec2 q, float t){ return fbm(q * 2.2 + WAY(.05, -.03)) + .3 * fbm(q * 5. + WAY(-.1, -.1)); }
float contours(vec2 c, vec2 q, float S, float t){
  float n = contourField(q, t);
  float k = 9. + uMid * 4., f = fract(n * k);
  float nx = contourField(q + vec2(1. / S, 0.), t), ny = contourField(q + vec2(0., uAspect / S), t);
  vec2 g = vec2(nx - n, (ny - n));
  float cells = min(f, 1. - f) / max(k * length(g), 1e-4);  // distance to the curve, in cells
  float line = 1. - smoothstep(.35, .9 + uBass * .6, cells);
  float b = floor(mod(atan(g.y, g.x) + 1.5708 + .3927, 3.14159) / .7854);
  if (line > .3) gDir = 1. + min(b, 3.);
  float specks = step(.985, hash(c + floor(t * 3.))) * step(.5, n) * .55;
  return max(line * (.5 + .5 * step(.6, fract(n * 3.))), specks);
}

// stretch: stark black and white slabs, each tile smeared sideways, downwards or skewed, some hatched
float stretch(vec2 c, float t){
  vec2 ts = vec2(uGrid.x / 4., uGrid.y / 3.), tile = floor(c / ts);
  float slot = floor(t * 2.) + uSeed, h = hash(tile + slot);
  vec2 o = (tile + vec2(hash(tile + slot + 1.), hash(tile + slot + 2.))) * ts, p = c;
  if (h < .33) p.x = o.x + (c.x - o.x) * .04;
  else if (h < .66) p.y = o.y + (c.y - o.y) * .04;
  else p.x += (c.y - o.y) * 1.5;
  float b = step(.5 - uBass * .15, fbm(p * vec2(.05, .05 * uAspect) + slot * .37));
  float hatch = step(.5, fract((p.x + p.y * (h < .5 ? 1. : -1.)) / 3.));
  float v = b * mix(1., hatch, step(.55, hash(tile + slot + 3.)));
  return v * step(.25, hash(tile + slot + 4.));
}

// dust: sparse specks and short streaks drifting down
float dust(vec2 c, float t){
  float v = step(.993 - uHigh * .01, hash(vec2(c.x, floor((c.y + t * 6.) / 3.))));
  v = max(v * .8, step(.996, hash(c + floor(t * 8.))) * .5);
  return v;
}

float pattern(vec2 c, float tt, float id){
  vec2 dim = vec2(uGrid.x, uGrid.y * uAspect);
  float S = min(dim.x, dim.y);
  vec2 q = (vec2(c.x, c.y * uAspect) - .5 * dim) / S;
  float t = tt, v;
  // collage: the screen split at seams that move on beats, a different line texture (the five below) in each part
  bool split = id > 23.5;
  vec2 seam = vec2(.2 + .6 * hash(vec2(uSeed, 1.)), .2 + .6 * hash(vec2(uSeed, 2.))) * uGrid;
  if (split) id = 19. + min(4., floor(hash(vec2((c.x < seam.x ? 0. : 1.) + (c.y < seam.y ? 0. : 2.), uSeed + 3.)) * 5.));
  if (id < .5) {
    vec2 w = vec2(fbm(q * 3. + WAY(0., .15)), fbm(q * 3. + vec2(5.2, 0.) + WAY(0., -.12)));
    v = fbm(q * 4. + w * (1. + uBass * 2.5) + WAY(.05, 0.));
    v = smoothstep(.32 - uBass * .15, .85, v);
  } else if (id < 1.5) {
    float a = sin(q.x * 9. + t * CYC(1.)) + sin(q.y * 11. - t * CYC(1.3)) + sin((q.x + q.y) * 7. + t * CYC(.7)) + sin(length(q) * 18. - t * CYC(2.) - uBass * 3.);
    v = pow(.5 + .5 * sin(a * 1.6 + uPulse * 2.), 2.);
  } else if (id < 2.5) {
    float r = length(q) + 1e-3, ang = atan(q.y, q.x), z = .22 / r + t * (LAP(1.4) * .5) + uPulse * .5;
    v = smoothstep(.5, 1., fract(z * 2.)) * (.45 + .55 * (.5 + .5 * sin(ang * 8. + t * AND(.4, 1.1, LAP(1.4) * .5) + z)));
    v *= smoothstep(.02, .3, r) * (.7 + uBass * .6);
  } else if (id < 3.5) {
    float sp = .3 + hash(vec2(c.x, 1.)) * .9;
    float head = fract(t * LAP(sp * .35) + hash(vec2(c.x, 7.)));
    float d = head - (1. - c.y / uGrid.y); d += d < 0. ? 1. : 0.;
    v = exp(-d * (9. - uBass * 4.)) * step(.3, hash(vec2(c.x, 3.)));
  } else if (id < 4.5) {
    v = smoothstep(.6 - uBass * .35 - uHigh * .2, 1., hash(c + floor(t * 24.) * vec2(7.3, 3.1)));
  } else if (id < 5.5) {
    vec2 a = vec2(sin(t * CYC(.3)), cos(t * CYC(.4))) * .3;
    v = smoothstep(.35, 1., sin(length(q - a) * (50. + uBass * 20.) - t * CYC(3.)) * sin(length(q + a) * 50. - t * CYC(3.)));
  } else if (id < 6.5) {  // tear: streaky noise in bands that jump sideways, drop out, and white rows
    float slot = floor(t * 12.);
    float band = floor(c.y / (2. + floor(hash(vec2(floor(t * 3.), 2.)) * 7.)));
    float jump = step(.55 - uBass * .3, hash(vec2(band, slot + .5)));
    float x = c.x + (hash(vec2(band, slot)) - .5) * uGrid.x * .4 * jump;
    v = smoothstep(.42 - uBass * .2, .8, fbm(vec2(x * .035, c.y * .45) + vec2(t * .4, 0.)));
    v *= step(.12, hash(vec2(band, slot + 3.)));
    v = max(v, step(.96 - uHigh * .06, hash(vec2(c.y, slot))) * (.5 + .5 * hash(vec2(floor(c.x / 6.), slot))));
  } else if (id < 7.5) {  // blocks: macroblock corruption over a faint field
    v = corrupt(c, t, .25 + uBass * .35 + uPulse * .3);
    if (v < 0.) v = .35 * smoothstep(.55, .9, fbm(q * 5. + WAY(.1, .1)));
  } else if (id < 8.5) {  // vhs: line noise, a rolling bright bar, tracking lines, jittered rows
    float y = c.y / uGrid.y, slot = floor(t * 30.);
    float roll = fract(y + t * .11);
    float bar = smoothstep(0., .06, roll) * smoothstep(.2, .08, roll);
    float jit = (hash(vec2(c.y, slot)) - .5) * (2. + uBass * 8.);
    float line = noise(vec2((c.x + jit) * .09, c.y * .8 + t * 3.));
    float track = step(.9 - uBass * .1, hash(vec2(floor(c.y * .34), floor(t * 15.))));
    v = smoothstep(.5, .95, line) * .6 + bar * .8 * hash(c + slot) + track * step(.4, hash(c * .7 + slot));
  } else if (id < 9.5) {  // cracks: moving cell edges, wider and brighter with the bass
    vec2 g = q * (5. + uMid * 2.), i = floor(g), f = fract(g);
    float d1 = 9., d2 = 9.;
    for (int yy = -1; yy <= 1; yy++) for (int xx = -1; xx <= 1; xx++) {
      vec2 o = vec2(float(xx), float(yy));
      vec2 r = .5 + .5 * sin(t * CYC(.8) + 6.2831 * vec2(hash(i + o), hash(i + o + 7.)));
      float d = length(o + r - f);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    v = 1. - smoothstep(0., .06 + uBass * .12, d2 - d1);
    v = max(v, (1. - d1) * .5 * uPulse);
  } else if (id < 10.5) {  // datamosh: blocks smeared along a drifting flow, refreshed in patches
    vec2 b = floor(c / vec2(6., 3.));
    float slot = floor(t * 4.);
    vec2 flow = vec2(hash(b + slot) - .5, hash(b + slot + 9.) - .5) * 30. * (.3 + uBass);
    float age = fract(t * 4.);
    v = smoothstep(.45, .85, fbm((c - flow * age) * vec2(.05, .05 * uAspect) + vec2(0., slot * 3.7)));
    v = max(v, step(.92 - uPulse * .2, hash(b + slot * 1.7)) * step(.5, hash(c + floor(t * 20.))));
  } else if (id < 11.5) {  // pixelsort: columns broken into runs, each a sorted ramp from the field's value
    float len = 4. + floor(hash(vec2(c.x, 9.)) * 26.);
    float off = hash(vec2(c.x, 4.)) * len - t * 8. * (hash(vec2(c.x, 1.)) - .2) * (.5 + uBass);
    float run = floor((c.y + off) / len), k = fract((c.y + off) / len);
    float base = fbm(vec2(c.x * .045, run * len * .045 * uAspect) + vec2(t * .08, 0.));
    float on = step(.48 - uBass * .2, base);
    v = on * mix(base, 1., k) * (.35 + .65 * k);
    v = max(v, (1. - on) * smoothstep(.55, .95, fbm(q * 7. + t * .2)) * .35);
  } else if (id < 12.5) {  // bytes: rows of bits scrolling at their own speeds, some rows dropping out
    float sp = (hash(vec2(c.y, 1.)) - .5) * 60. * (.3 + uMid);
    float x = floor(c.x + t * sp);
    float word = floor(x / 8.), bit = mod(x, 8.);
    float val = hash(vec2(word, c.y + floor(t * 2. + hash(vec2(c.y, 2.))) * 13.));
    v = step(.5, fract(val * pow(2., bit)));
    v *= step(.3 - uBass * .25, hash(vec2(c.y, floor(t * 4.))));
    v *= .45 + .55 * hash(vec2(c.y, 3.));
  } else if (id < 13.5) {  // shards: overlapping rectangles that xor together, a new set every beat
    float cnt = 0., lit = 0.;
    for (int i = 0; i < 9; i++) {
      float fi = float(i);
      vec2 p0 = vec2(hash(vec2(fi, uSeed)), hash(vec2(fi, uSeed + .37))) * uGrid;
      vec2 sz = (vec2(hash(vec2(fi, uSeed + .71)), hash(vec2(fi, uSeed + .13))) * .45 + .04) * uGrid;
      p0 += vec2(sin(t * CYC(.7) + fi), cos(t * CYC(.5) + fi)) * 3.;
      float inside = step(p0.x, c.x) * step(c.x, p0.x + sz.x) * step(p0.y, c.y) * step(c.y, p0.y + sz.y);
      cnt += inside; lit = max(lit, inside * hash(vec2(fi, uSeed + 5.)));
    }
    float stripe = step(.5, fract((c.x + c.y * (mod(cnt, 3.) - 1.)) / 4. + t * LAP(1.)));
    v = mod(cnt, 2.) * (.45 + .55 * lit) * mix(1., stripe, step(2.5, cnt + 1.) * .6);
  } else if (id < 14.5) {  // xor: the x ^ y texture, scrolling, its scale stepping with the bass
    float sc = 1. + floor(uBass * 3. + uPulse);
    vec2 g = floor((c + vec2(t * 9., t * 4.)) / sc);
    float x = mod(g.x, 64.), y = mod(g.y * uAspect * .5, 64.), r = 0., bv = 1.;
    for (int i = 0; i < 6; i++) { r += abs(mod(floor(x / bv), 2.) - mod(floor(y / bv), 2.)) * bv; bv *= 2.; }
    v = smoothstep(.35, 1., fract(r / 64. + t * .15));
  } else if (id < 15.5) {  // zoom: squares rushing outwards, every other ring split by sectors
    vec2 a = abs(q);
    float d = max(a.x, a.y) + 1e-3, z = log(d) * 3. - t * 1.4 - uPulse * .8;
    float ring = step(.5, fract(z)) * step(.2, hash(vec2(floor(z), 4.)));
    float sector = step(.5, fract(atan(q.y, q.x) * 4. / 3.14159 + t * .2 + floor(z) * .5));
    v = abs(ring - sector * step(.5, hash(vec2(floor(z), 8.)))) * smoothstep(.01, .12, d);
  } else if (id < 16.5) {  // smear: groups of rows freeze on one row's picture and slide
    float slot = floor(t * 6.);
    float grp = floor(c.y / 10.);
    float hold = 1. + floor(hash(vec2(grp, slot)) * 10.);
    float yy = floor(c.y / hold) * hold;
    float slide = (hash(vec2(grp, slot + 2.)) - .5) * 30. * step(.6, hash(vec2(grp, slot + 1.)));
    v = smoothstep(.4, .85, fbm(vec2((c.x + slide) * .03, yy * .03 * uAspect) + vec2(t * .25, 0.)));
    v = max(v, step(.97, hash(vec2(yy, slot))) * .9);
  } else if (id < 17.5) {  // interlace: the two fields pull apart and wobble, sync spikes now and then
    float fieldNo = mod(c.y, 2.);
    float slot = floor(t * 15.), band = floor(c.y / 4.);
    float spike = step(.9 - uBass * .2, hash(vec2(band, slot + 1.))) * (hash(vec2(band, slot)) - .5) * 30.;
    float wob = sin(c.y * .25 + t * 5.) * 3. * (.3 + uBass) + spike;
    v = smoothstep(.45, .8, fbm(vec2((c.x + wob * (fieldNo * 2. - 1.)) * .04, c.y * .05 * uAspect) + t * .2));
    v *= .5 + .5 * fieldNo;
  } else if (id < 18.5) {  // spectrum: mirrored bars from the bands, ragged, with peak caps
    float bw = 3., b = floor(c.x / bw), f = b / (uGrid.x / bw);
    float lvl = f < .25 ? uBass : f < .65 ? uMid : uHigh;
    float h = lvl * (.35 + .65 * hash(vec2(b, floor(t * 12.)))) + uPulse * .1;
    float y2 = abs(c.y / uGrid.y - .5) * 2.;
    v = step(y2, h) * step(1., mod(c.x, bw)) * (.5 + .5 * (1. - y2));
    v = max(v, step(abs(y2 - h - .04), .015) * step(1., mod(c.x, bw)));
  } else if (id < 19.5) v = wire(q, S, t);
  else if (id < 20.5) v = bundles(c, t);
  else if (id < 21.5) v = contours(c, q, S, t);
  else if (id < 22.5) v = stretch(c, t);
  else v = dust(c, t);
  if (split && (abs(c.x - seam.x) < .5 || abs(c.y - seam.y) < .5)) { v = .7; gDir = abs(c.x - seam.x) < .5 ? 3. : 1.; }
  return v;
}

void main(){
  vec2 c = floor(gl_FragCoord.xy);
  // glitch: rows torn sideways for a moment after a beat
  float row = hash(vec2(floor(c.y / 2.), uSeed));
  float shift = step(1. - uGlitch * .4, row) * (hash(vec2(c.y, uSeed + 1.)) - .5) * uGlitch * .2;
  vec2 pc = c + vec2(floor(shift * uGrid.x), 0.);
  float tt = uFreeze > 0. ? uFreeze : uTime; // freeze: the pattern holds still for a moment
  gDir = 0.;
#ifdef UNDER // layer B by itself, for a shader with OVER: its value in three bytes, the way its lines run in the fourth
  float under = clamp(pattern(pc, tt * UNDER_PACE + 7.7, uPattern2), 0., 3.99) * 64.;
  vec3 bytes = floor(vec3(under, fract(under) * 256., fract(under * 256.) * 256.));
  gl_FragColor = vec4(bytes, gDir) / 255.;
}
#else
  float v = pattern(pc, tt, uPattern), dir = gDir;
  if (uMix > 0. && uPattern2 >= 0.) { // layer B
    gDir = 0.;
#ifdef OVER
    vec4 under = floor(texture2D(uUnder, gl_FragCoord.xy / uUnderDim) * 255. + .5);
    float b2 = dot(under.rgb, vec3(1., 1. / 256., 1. / 65536.)) / 64., mixed;
    gDir = under.a;
#else
    float b2 = pattern(pc, tt * UNDER_PACE + 7.7, uPattern2), mixed;
#endif
    if (uBlend < .5) mixed = max(v, b2);
    else if (uBlend < 1.5) mixed = min(1., v + b2);
    else if (uBlend < 2.5) mixed = abs(v - b2);
    else if (uBlend < 3.5) mixed = abs(step(.3, v) - step(.3, b2)) * max(v, b2);
    else if (uBlend < 4.5) mixed = v * b2 * 1.6;
    else mixed = v * step(.3, b2);
    v = mix(v, mixed, uMix);
    if (dir == 0.) dir = gDir;
  }
  v *= uAmount * (.65 + .35 * uBass + .3 * uPulse) * (1. - uBlack);
  if (uCorrupt > 0.) { float k = corrupt(c, uTime * 1.7, uCorrupt); if (k >= 0.) v = k; }
  // contrast hits
  v = mix(v, step(.3, v), uThresh);
  v = mix(v, 1. - v, uInvert);
  v = max(v, uWhite * (.7 + .3 * hash(c + uTime)));
  v = clamp(v, 0., 1.);
  // highs jitter the glyph choice
  float j = (hash(c + floor(uTime * 18.) * vec2(1.7, 9.2)) - .5) * (.3 + uHigh * 2.5);
  float idx = clamp(floor(v * (uN - 1.) + .5 + j * step(.03, v)), 0., uN - 1.);
  if (dir > 0. && v > .2 && uInvert < .5) idx = uN + dir - 1.; // the pattern's own lines
  float bright = v > .01 ? .15 + .85 * v : 0.;
  // highlights: only small patches (a new set each beat) and / or only just after a beat may go bright
  float patch = step(1. - uPatches, hash(floor(c / vec2(5. + floor(hash(vec2(uSeed, 4.)) * 12.), 3.)) + uSeed * 1.7));
  float gate = uHighs < .5 ? patch * uBeat : uHighs < 1.5 ? uBeat : uHighs < 2.5 ? patch : 1.;
  gate = max(gate, uWhite);
  float hl = smoothstep(.6, .95, v) * gate;
  bright = min(bright, uBase) + max(bright - uBase, 0.) * hl;
  gl_FragColor = vec4(idx / 255., bright, v, hl);
}
#endif`;

// Pass 2: per pixel, the cell's glyph.
const GEN_GLYPH_FS = `
precision highp float;
uniform sampler2D uField, uAtlas;
uniform vec2 uCell, uTex, uGrid;
uniform float uSlots, uSolid, uPalette, uPixels, uBy, uDrift;
uniform vec3 uColour, uStops[4], uBack;
void main(){
  vec2 cp = gl_FragCoord.xy / uCell, c = floor(cp), l = fract(cp);
  vec4 f = texture2D(uField, (c + .5) / uTex);
  float idx = floor(f.r * 255. + .5);
  float a = texture2D(uAtlas, vec2((idx + clamp(l.x, .02, .98)) / uSlots, clamp(l.y, .02, .98))).a;
  vec3 base = uColour;
  if (uPalette > 0.) { // as in genshapes.js
    vec2 at = c / uGrid;
    float x = uBy < .5 ? f.b : uBy < 1.5 ? f.g : uBy < 2.5 ? 1. - at.y : at.x;
    x = 3. * (1. - abs(1. - mod(x + uDrift, 2.)));
    base = x < 1. ? mix(uStops[0], uStops[1], x) : x < 2. ? mix(uStops[1], uStops[2], x - 1.) : mix(uStops[2], uStops[3], x - 2.);
  }
  if (uPixels > 0.) { gl_FragColor = vec4(mix(uBack, base, f.g), 1.); return; }
  vec3 col = mix(base, vec3(1.), smoothstep(.55, 1., f.g) * f.a); // highlights go to white
  vec3 lit = col * f.g;
  float fill = uSolid > 0. ? smoothstep(1. - uSolid, 1., f.g) * f.a : 0.; // the brightest fill in solid
  gl_FragColor = vec4(mix(lit * a, lit * (1. - .3 * a), fill) + uBack * (1. - max(a * f.g, fill)), 1.);
}`;

/* how cells playing one recipe differ */
const GEN_VARY = {
  off: 'Same',
  offset: 'Offset',
  own: 'Own',
};

const Generators = {
  LENGTH: 30, // seconds a recipe lasts as a clip in a folder (a playlist plays it this long)

  /* a new recipe (normalise fills in what an older one lacks) */
  defaults() {
    return {
      id: uid('g'),
      name: 'Glitch',
      style: 'ascii', //    a GEN_STYLES name
      line: 'ridges', //    Lines: a GEN_LINEWORK name, or 'auto'
      form: 'blobs', //     3D: a GEN_FORMS name, or 'auto'
      map: 'contour', //    Maps: a GEN_MAPS name, or 'auto'
      land: 'mountains', // Maps: what country, a GEN_LANDS or PLACES name, 'anywhere' (at, km) or 'city'
      at: '', //            "latitude, longitude"
      km: 30, //            how wide that is
      city: '', //          'city': the place typed in, found at `at`, `km`
      cityName: '', //      …and its name
      town: null, //        …its middle and country: { lat, lon, code }
      spots: [], //         …and the places of a list: { name, lat, lon, where, typed } (placelists.js)
      spotsFrom: '', //     …its file's name
      listText: '', //      …and as it was typed, a place a line
      order: 'listed', //   …how they come: a GEN_ORDERS name
      roam: true, //        …with more maps for those that don't fit on one
      streets: true, //     a real place's streets
      zoom: 0.45, //        0–1: Maps: how close
      lettering: 'full', // Maps: a GEN_LETTERING name
      title: '', //         Maps: the name written on it (none: an invented one)
      dots: 'trails', //    Pixels: a GEN_DOTS name, or 'auto'
      vector: 'circuit', // Vectors: a GEN_VECTORS name, or 'auto'
      desk: 'mission', //   Screens: a GEN_DESKS name, or 'auto'
      terrain: '8', //      Screens, Scan field: beats between its lands: a GEN_TERRAINS name
      scans: false, //      Screens, Tiled desktop: windows of scanned land and noise, and windows for each screen of a wall
      panes: 'off', //      Screens made of panes (GEN_PANED): beats between their layouts: a GEN_TERRAINS name
      words: '', //         Screens, Code grid: your own words in what it types, commas between them
      wordShare: 0.3, //    0–1: …how much of it they take the place of (1: nothing but them)
      crt: 0.4, //          0–1: Screens: the bulge, lines and colour fringes of an old monitor
      mirror: 'off', //     folds a line, 3D, pixel or vector shape: a GEN_MIRRORS name
      ...GEN_BIO_DEFAULTS, // Biology: what, how it's lit, what the sound does (genbio.js)
      ...GEN_WEAVE_DEFAULTS, // the Feather iris over a wall (genweave.js)
      ...GEN_ANGEL_DEFAULTS, // Angels: which, its ink, what the sound does (genangels.js)
      ...GEN_CRUCIFIX_DEFAULTS, // Crucifix: which design, what the sound does (gencrucifix.js)
      ...GEN_SLICE_DEFAULTS, // Picture slices: whose pictures, what the sound does, the film (genslices.js)
      ...GEN_STATUE_DEFAULTS, // Statues: which, what breaks out of them, how much work (genstatues.js)
      ...MAP_DEFAULTS, //   Maps: how they move, their readouts (mapmotion.js)
      finish: 'plain', //   Lines and 3D: a GEN_FINISHES name
      density: 0.5, //      0–1: how many lines or pieces, or how fine
      width: 0.25, //       0–1: the lines' thickness
      glow: 0.3, //         0–1: light round lines and shapes
      edges: 0.3, //        0–1: 3D: outlines, over the faces, then instead of them
      pattern: 'auto', //   a GEN_PATTERNS name, or 'auto': a new one every `every` beats
      pattern2: 'none', //  layer B: 'none' | 'auto' | a GEN_PATTERNS name
      blend: 'diff', //     how layer B combines: a GEN_BLENDS name
      mix: 0.6, //          0–1: how much of the blend
      every: 8, //          beats between auto changes
      amount: 0.8, //       0–1: how strong the pattern is
      speed: 1, //          × time
      glitch: 0.5, //       0–1: rows torn sideways after each beat
      hits: 'often', //     contrast moments: 'off' | 'bar' (every 4 beats) | 'big' (big bass hits) | 'often' | 'chaos'
      highlights: 'both', // where and when cells may go bright: a GEN_HIGHLIGHTS name
      patches: 0.12, //     0–1: how much of the picture a highlight may cover
      base: 0.6, //         0–1: the brightest anything gets outside a highlight
      solid: 0.2, //        0–1: the brightest highlighted characters fill their cell
      chars: 'classic', //  a GEN_CHARSETS name
      colour: '#f4f4f4',
      colour2: '#ff3b1f', // the far end of palette 'two'
      back: '#000000', //   the background
      palette: 'one', //    a GEN_PALETTES name
      colourBy: 'shape', // what picks the place on the palette: a GEN_COLOUR_BY name
      drift: 0, //          0–1: how fast the colours move along
      rows: 36, //          characters down a cell
      play: 'drift', //     maps: a GEN_PLAYS name (GenShow: camera moves, focus pulls, a grid, displays)
      link: '', //          maps: the id of the one whose place and spot it shows (GenLink)
      scroll: 'right', //   endless scroll: a GEN_WAYS name
      scrollSpeed: 0.4, //  0–1
      start: 'map', //      city: a GEN_STARTS name: what it rises out of
      ground: 'net', //     a wireframe's ground: a GEN_GROUNDS name
      traffic: 0, //        0–1: cars and trains in a wireframe city
      marks: true, //       callouts on a globe, a wireframe and an endless scroll
      change: 'cut', //     maps: how one picture takes over from another: a GEN_CHANGES name
      atLoop: 'auto', //    where the composition loops: a GEN_AT_LOOP name (GenLoop)
      loopEffect: 'glitch', // …and with what 'transition' does it: a BLEND_MODES or TRANSITIONS name
      scenes: 'own', //     its scene changes: a GEN_SCENES name ('project': with the project's Transitions)
      radar: 'off', //      maps: rings going out: a GEN_RADARS name (how many beats apart)
      pace: 4, //           beats a step of the survey takes
      display: 'mix', //    its displays: a GEN_DISPLAYS name
      screen: 'both', //    what a cell shows of it: a GEN_SCREENS name
      focus: 0.6, //        0–1: how big the pixels of a focus pull are
      onZoom: 'off', //     what the sound sets off in a survey (GEN_TRIGGERS), each by a GEN_SOURCES name
      onMove: 'off',
      onTurn: 'off',
      onPixels: 'off',
      onStrobe: 'off',
      onPick: 'off',
      onData: 'off',
      onPing: 'off',
      onCity: 'off',
      ...SEEK_DEFAULTS, // a zoom-in map (genseek.js)
      ...LENS_DEFAULTS, // …and its camera (genlens.js)
      ...FIELD_DEFAULTS, // endless scroll: what's on the land, corner windows, WAR (genfield.js)
      sides: GenField.sides(), // the colours at war: { colour, planes, boats, bases } each
      calls: 'off', //      callouts on the map: a GEN_CALLS name
      callCount: 5, //      2–9: how many at a time
      callShow: 'name+height+place', // what they say: GEN_CALL_WORDS names
      onCall: 'off', //     (what the sound does to them)
      onCallFlicker: 'off',
      onCallDigits: 'off',
      onCallSize: 'off',
      punch: 0.6, //        0–1: how strongly
      strobe: 0.6, //       0–1: how long things flicker as they come on
      vary: 'own', //       how cells playing it differ: a GEN_VARY name
      seed: newSeed(),
    };
  },

  normalise(list) {
    const pick = (value, table, fallback) => (Object.hasOwn(table, value) ? value : fallback);
    return (Array.isArray(list) ? list : [])
      .filter((gen) => gen && typeof gen.id === 'string')
      .map((gen) => {
        const out = Object.assign(this.defaults(), MapMotion.older(gen));
        out.name = String(out.name || 'Glitch').slice(0, 40);
        out.pattern = out.pattern === 'auto' ? 'auto' : pick(out.pattern, GEN_PATTERNS, 'noise');
        out.pattern2 = ['none', 'auto'].includes(out.pattern2)
          ? out.pattern2
          : pick(out.pattern2, GEN_PATTERNS, 'none');
        out.blend = pick(out.blend, GEN_BLENDS, 'diff');
        out.atLoop = pick(out.atLoop, GEN_AT_LOOP, 'auto');
        if (!BLEND_MODES[out.loopEffect]) out.loopEffect = pick(out.loopEffect, TRANSITIONS, 'glitch');
        out.highlights = pick(out.highlights, GEN_HIGHLIGHTS, 'both');
        out.chars = pick(out.chars, GEN_CHARSETS, 'classic');
        out.vary = pick(out.vary, GEN_VARY, 'own');
        out.hits = ['off', 'bar', 'big', 'often', 'chaos'].includes(out.hits) ? out.hits : 'often';
        if (out.draft !== true && typeof out.draft !== 'string') delete out.draft;
        const fresh = this.defaults();
        for (const key of ['colour', 'colour2', 'back'])
          if (!/^#[0-9a-f]{6}$/i.test(out[key])) out[key] = fresh[key];
        out.style = pick(out.style, GEN_STYLES, 'ascii');
        if (out.line !== 'auto') out.line = pick(out.line, GEN_LINEWORK, 'ridges');
        if (out.form !== 'auto') out.form = pick(out.form, GEN_FORMS, 'blobs');
        if (out.map !== 'auto') out.map = pick(out.map, GEN_MAPS, 'contour');
        if (out.dots !== 'auto') out.dots = pick(out.dots, GEN_DOTS, 'trails');
        if (out.vector !== 'auto') out.vector = pick(out.vector, GEN_VECTORS, 'circuit');
        if (out.desk !== 'auto') out.desk = pick(out.desk, GEN_DESKS, 'mission');
        out.terrain = pick(String(out.terrain), GEN_TERRAINS, '8');
        out.scans = out.scans === true;
        out.panes = pick(String(out.panes), GEN_TERRAINS, 'off');
        out.mirror = pick(out.mirror, GEN_MIRRORS, 'off');
        if (!Places.is(out.land) && !GenTour.is(out.land)) out.land = pick(out.land, GEN_LANDS, 'mountains');
        out.at = String(out.at || '').slice(0, 40);
        out.km = clamp(Math.round(out.km) || 30, 4, 200);
        out.city = String(out.city || '').slice(0, 80);
        out.cityName = String(out.cityName || '').slice(0, 80);
        out.spots = (Array.isArray(out.spots) ? out.spots : [])
          .slice(0, Cities.MOST)
          .map(Cities.spot)
          .filter(Boolean);
        const town = Cities.spot(out.town);
        out.town = town && { ...town, name: undefined, code: String(out.town.code || '').slice(0, 2) };
        out.spotsFrom = String(out.spotsFrom || '').slice(0, 80);
        out.listText = String(out.listText || '').slice(0, PlaceLists.LONGEST);
        // (recipes from before there were lists: as they were)
        out.order = Object.hasOwn(gen, 'order') ? pick(out.order, GEN_ORDERS, 'mixed') : 'mixed';
        out.roam = gen.roam === true;
        out.streets = out.streets !== false;
        out.lettering = pick(out.lettering, GEN_LETTERING, 'full');
        out.play = pick(out.play, GEN_PLAYS, 'drift');
        out.change = pick(out.change, GEN_CHANGES, 'cut');
        out.scenes = pick(out.scenes, GEN_SCENES, 'own');
        out.link = typeof out.link === 'string' ? out.link : '';
        out.scroll = pick(out.scroll, GEN_WAYS, 'right');
        out.start = pick(out.start, GEN_STARTS, 'map');
        out.ground = pick(out.ground, GEN_GROUNDS, 'net');
        out.marks = out.marks !== false;
        out.radar = pick(String(out.radar), GEN_RADARS, 'off');
        out.display = pick(out.display, GEN_DISPLAYS, 'mix');
        out.screen = pick(out.screen, GEN_SCREENS, 'both');
        for (const key of Object.keys(GEN_TRIGGERS)) out[key] = pick(out[key], GEN_SOURCES, 'off');
        out.calls = pick(out.calls, GEN_CALLS, 'off');
        GenLens.normalise(out, pick);
        out.callCount = clamp(Math.round(out.callCount) || 5, 2, 9);
        out.callShow = Object.keys(GEN_CALL_WORDS)
          .filter((word) => String(out.callShow).split('+').includes(word))
          .join('+');
        out.pace = [1, 2, 4, 8].includes(out.pace) ? out.pace : 4;
        out.title = String(out.title || '').slice(0, 24);
        out.words = String(out.words || '').slice(0, GenScreens.WORDS_MOST);
        MapMotion.normalise(out);
        GenBio.normalise(out, pick);
        GenAngels.normalise(out, pick);
        GenWeave.normalise(out, pick);
        GenStatues.normalise(out, pick);
        GenCrucifix.normalise(out, pick);
        GenField.normalise(out, pick);
        out.finish = pick(out.finish, GEN_FINISHES, 'plain');
        GenSlices.normalise(out, pick);
        out.palette = pick(out.palette, GEN_PALETTES, 'one');
        out.colourBy = pick(out.colourBy, GEN_COLOUR_BY, 'shape');
        out.rows = clamp(Math.round(out.rows) || 36, 6, 200);
        out.every = clamp(Math.round(out.every) || 8, 1, 64);
        const amounts = ['mix', 'amount', 'glitch', 'patches', 'base', 'solid'];
        for (const key of [
          ...amounts,
          'density',
          'width',
          'glow',
          'edges',
          'drift',
          'zoom',
          'focus',
          'strobe',
          'punch',
          'crt',
          'wordShare',
          'scrollSpeed',
          'traffic',
          'closer',
          'scout',
          'rounds',
        ])
          out[key] = clamp(
            Number(out[key]) || 0,
            0,
            key === 'zoom' && out.style === 'statues' ? GenStatues.CLOSEST : 1
          );
        out.speed = clamp(Number(out.speed) || 1, 0.05, 5);
        return out;
      });
  },

  isSource(source) {
    return !!source && source.kind === 'gen';
  },

  find(project, id) {
    return (project.generators || []).find((gen) => gen.id === id) || null;
  },

  /* ── a recipe as a clip in your folders ── */

  /* The Library's folder of all of them, beside Generated and Loops (Media.folder): made up from the project's
     recipes, never in Media.folders. (The mark in front: no folder from disk is likely to have its id.) */
  FOLDER: '≋ Live sources',
  folder(project = Project.data) {
    const clipIds = this.sent(project).map((gen) => gen.id);
    return { id: this.FOLDER, name: 'Live sources', clipIds, live: true };
  },

  clips: new Map(), // recipe id → its stand-in clip (kept, so caches keyed by the object hold)

  /* the stand-in clip for recipe `id` (null if the project has no such recipe) */
  clipFor(project, id) {
    const gen = this.find(project, id);
    if (!gen) return null;
    let clip = this.clips.get(id);
    if (!clip) {
      clip = { id, live: id, status: 'ready', duration: this.LENGTH, width: 1920, height: 1080 };
      clip.folderId = this.FOLDER;
      this.clips.set(id, clip);
    }
    clip.name = `≋ ${gen.name}`;
    return clip;
  },

  /* Those the scenes can play: not the Live view's drafts (gen.draft: true for a new one, or the id of the one it is a
     changed copy of, until it's sent: panels/liveview.js). */
  sent(project = Project.data) {
    return (project.generators || []).filter((gen) => !gen.draft);
  },

  /* every recipe as a stand-in clip, for the Library's file list */
  allClips(project = Project.data) {
    return this.sent(project).map((gen) => this.clipFor(project, gen.id));
  },

  /* Styles that give every screen of a wall its own part of the picture. Played from a folder over a video matrix group they are
     drawn at the group's own shape: in the middle of a 16:9 picture, the outer screens of a cross got only strips. */
  FIT_WALL: ['stills', 'crucifix'],
  fits: (gen) => Generators.FIT_WALL.includes(gen.style) || GenScans.fits(gen),

  /* a layer showing a recipe (or a camera: Cameras.picture) → a picture for Compositor.cells (in place of a deck's or a decoded frame) */
  picture(layer, project, cell) {
    if (layer.clip.camera) return Cameras.picture(layer, project, cell);
    const gen = this.find(project, layer.clip.live);
    const W = layer.clip.width;
    const H = layer.clip.height;
    const now = layer.now === undefined ? layer.time : layer.now;
    const rate = layer.frozen ? 0 : layer.speed || 1;
    const { synced = false } = cell || {}; // one picture for all of them (GenCopies)
    const look = { t: layer.time, cell: cell && !synced ? cell.seed : null, rate };
    // (a scene change of its own, mixed by a TV transition, is one to the colour filter too)
    const mixing = gen && gen.scenes === 'project' && cell && Effects.filterFor(cell, project) !== 'none';
    const transition = layer.transition || (mixing && GenScenes.mixing(gen, project, now, look));
    const fitsWall = !!gen && this.fits(gen);
    // drawn at the size the source rect maps to, clipped to the destination (a crop shows its part)
    const picture = Compositor.picture(
      { ...layer, transition },
      W,
      H,
      (ctx, sx, sy, sw, sh, dx, dy, dw, dh) => {
        if (!gen || !this.setup()) {
          ctx.fillStyle = '#000';
          ctx.fillRect(dx, dy, dw, dh);
          return;
        }
        const kx = dw / sw;
        const ky = dh / sh;
        const rect = { x: dx - sx * kx, y: dy - sy * ky, w: W * kx, h: H * ky };
        const moment = [now.toFixed(4), look.t.toFixed(4), rate];
        const crop = sx > 0.5 || sy > 0.5 || sw < W - 0.5 || sh < H - 0.5;
        // 4:3 mode (Compositor.placement) asks for the middle of the picture, a third wider than it is; the recipe is
        // drawn for that shape instead, so nothing of it is cut off. (Not every cell in 4:3 mode does: a matrix group's
        // picture isn't stretched. With Fit: stretch nothing else crops.)
        const over = fitsWall && GenWeave.wall; // (the whole of it, at the group's shape: Compositor.drawLayer)
        const fourThree = !over && (cell && cell.fit === 'stretch' ? sw < W - 0.5 : kx / ky > 1.2);
        if (fourThree) Object.assign(rect, { x: rect.x + rect.w / 8, w: rect.w * 0.75 });
        if (crop) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(dx, dy, dw, dh);
          ctx.clip();
        }
        GenCopies.draw(ctx, rect, gen, cell, true, moment, (to, box) =>
          this.stretched(fourThree, to, box, gen, (on, its) => this.paint(on, its, gen, project, now, look))
        );
        if (crop) ctx.restore();
      }
    );
    return Object.assign(picture, { fitsWall });
  },

  /* A recipe in 4:3 mode: `paint(ctx, rect)` draws it as wide as a 4:3 monitor shows `rect`, three quarters, and that is
     stretched across, so it is right once the monitor squeezes it. (By way of a canvas: what a recipe is drawn with
     goes by one scale both ways.) Not `on`: straight into `rect`. */
  stretched(on, ctx, rect, gen, paint) {
    if (!on) return paint(ctx, rect);
    const m = ctx.getTransform();
    const scale = Math.hypot(m.a, m.b);
    const [w, h] = [rect.w * 0.75, rect.h].map((v) => clamp(Math.round(v * scale), 1, 4096));
    const own = GenScenes.scratch('fourThree', w, h, scale, gen.back, ctx);
    paint(own, { x: 0, y: 0, w: w / scale, h: h / scale });
    ctx.drawImage(own.canvas, 0, 0, w, h, rect.x, rect.y, rect.w, rect.h);
  },

  /* ── what to draw: a function of the recipe, the time and the sound ── */

  /* The beat at or before `time` → { index, time }: the track's or the BPM's, else a steady 120 BPM grid. (A live input's
     has `gap` too, how long it lasts: Sound.tick.) */
  beatAt(project, time) {
    if (GenScenes.past && Sound.liveBeats(project)) return GenScenes.past.beat;
    if (Sound.tempoOn(project) || Sound.active(project) || Sound.liveBeats(project)) {
      const beat = Sound.lastBeat(project, time);
      return beat || { index: -1, time: -Infinity };
    }
    const index = Math.floor(Math.max(0, time) * 2);
    return { index, time: index / 2 };
  },

  /* Nothing to listen to: no track, no BPM, no live input (or one that hasn't heard a beat or a hit yet). The
     beats still count the changes then (beatAt), but no picture may pulse with them: what moves goes by evenly, and of the
     Sound triggers only GEN_UNHEARD go on. Glitch, Hits and Highlights go on too (they are what the patterns are made of), but not on maps, nor in the Live view's preview, where only
     what is heard may show (look.strict). */
  silent(project, look = {}) {
    if (look.test) return false;
    return Sound.liveOn() ? !Sound.liveHeard() : !Sound.tempoOn(project);
  },

  /* The same as a number that runs smoothly: 3.5 is halfway from the fourth beat to the fifth. */
  flowAt(project, time, beat) {
    const since = time - beat.time;
    if (Sound.liveBeats(project))
      return Math.max(0, beat.index) + Math.min(0.999, since / (beat.gap || 0.5) || 0);
    if (!Sound.tempoOn(project) && !Sound.active(project)) return Math.max(0, time) * 2;
    const times = Sound.beats(project);
    if (!times.length) return Math.max(0, time) * 2;
    if (beat.index < 0) return Math.max(-60, (time - times[0]) * 2);
    const next = times[beat.index + 1];
    if (next !== undefined) return beat.index + since / (next - beat.time);
    const length = beat.index ? beat.time - times[beat.index - 1] : 0.5;
    return beat.index + since / Math.max(0.1, length);
  },

  /* Beats at a tempo that never changes, for an endless scroll → { flow, tempo (beats a second), exact (the same as flowAt:
     the beats are a steady grid) }. Flow follows each beat, so with detected hits or a live input it speeds up, slows
     down and stops. */
  evenFlow(project, time) {
    const live = Sound.liveBeats(project);
    if (live || !Sound.tempoOn(project)) return { flow: Math.max(0, time) * 2, tempo: 2, exact: !live };
    const grid = Sound.grid(project);
    if (!grid) {
      const tempo = (Sound.typedBpm(project) || Sound.analysis.bpm || 120) / 60;
      return { flow: time * tempo, tempo, exact: false };
    }
    const [first = 0] = Sound.beats(project);
    const flow = (time - first) / grid.period;
    return {
      flow: Math.max(-60, flow),
      tempo: 1 / grid.period,
      exact: flow >= 0 && !Sound.beats(project).lap,
    };
  },

  /* The latest `count` hits (Sound.lastHit), the newest first → [{ index, since: seconds, flow: flowAt there }];
     none more than `back` seconds ago. */
  recent(project, now, source, beat, count, back = Infinity) {
    const kept = Sound.liveHits(project, source);
    if (kept)
      return kept
        .filter((hit) => !GenScenes.past || hit.clock < GenScenes.past.time)
        .filter((hit) => now - hit.clock <= back)
        .slice(-count)
        .reverse()
        .map((hit) => ({ index: hit.index, since: Math.max(0, now - hit.clock), flow: hit.flow }));
    const list = [];
    let time = now;
    let before = beat;
    while (list.length < count) {
      const hit = Sound.lastHit(project, time, source, before);
      if (!hit || now - hit.time > back) break;
      const there = this.beatAt(project, hit.time);
      list.push({ index: hit.index, since: now - hit.time, flow: this.flowAt(project, hit.time, there) });
      time = hit.time - 0.001;
      if (time < 0 || list.length >= count) break;
      before = this.beatAt(project, time);
    }
    return list;
  },

  /* A made-up beat, so a source can be seen reacting with nothing playing (the gallery's pictures). */
  testSound(now, beat) {
    const since = beat.index < 0 ? 9 : now - beat.time;
    return {
      bass: Math.exp(-since * 5),
      mid: 0.25 + 0.2 * Math.sin(now * 1.7) + (beat.index % 2 ? 0.55 * Math.exp(-since * 6) : 0),
      high: 0.8 * Math.exp(-((now * 4) % 1) * 3),
    };
  },

  /* a moment that shows a recipe of `style` well, with the test beat, for its small pictures (seconds) */
  cardTime: (style) =>
    ({ bio: 6.4, angels: 3.36, statues: 9.55, crucifix: 7.05, stills: 1.02 })[style] || 3.1,

  /* How one cell differs from the others playing `gen` (gen.vary), from a hash of its seed (`cellSeed`; null:
     none) → { time (s added), beats (added to the beat's number), phase (beats the auto changes move by), seed }. */
  variation(gen, cellSeed) {
    const none = { time: 0, beats: 0, phase: 0, seed: gen.seed };
    if (gen.vary === 'off' || cellSeed === null || cellSeed === undefined) return none;
    const random = seededRandom(Number(cellSeed) * 7 + 12345);
    const out = {
      time: random() * 60,
      beats: Math.floor(random() * 997),
      phase: Math.floor(random() * gen.every),
      seed: gen.seed,
    };
    if (gen.vary === 'own') out.seed = (gen.seed + Math.floor(random() * 1e6) + 1) >>> 0;
    return out;
  },

  /* Which it shows in its `turn`th stretch of gen.every beats: the numbers of its pattern (shape, map, screen) and of layer
     B's (-1: none). `seed`: a cell's (variation). */
  picks(gen, seed, turn) {
    const ascii = gen.style === 'ascii';
    const names = Object.keys(ascii ? GEN_PATTERNS : GenShapes.of(gen));
    const set = ascii ? gen.pattern : GenShapes.picked(gen);
    const layer = ascii ? gen.pattern2 : 'none';
    // (the screens there were before the Tiled desktop: Auto shows what it did in projects saved then)
    const count = gen.style === 'screens' ? names.indexOf('desktop') : names.length;
    const pick = (salt) => Math.floor(seededRandom(seed + turn * 7919 + salt)() * count);
    const a = set === 'auto' ? pick(1) : names.indexOf(set);
    const b = layer === 'none' ? -1 : layer === 'auto' ? pick(2) : names.indexOf(layer);
    return [a, layer === 'auto' && b === a ? (b + 5) % names.length : b];
  },

  /* What `gen` draws, as the shaders' uniforms: `now` is the composition time (the sound and the beats), look.t the pattern's
     own time (a cell's offset, a clip layer's time; now when unset), look.cell the cell's seed (gen.vary). */
  state(gen, project, now, look = {}) {
    const time = look.t === undefined ? now : look.t;
    const vary = this.variation(gen, look.cell);
    const beat = this.beatAt(project, now);
    const heard = look.test ? this.testSound(now, beat) : Sound.values(project, now);
    const values = heard || { bass: 0, mid: 0, high: 0 };
    const since = now - beat.time;
    const pulse = beat.index >= 0 ? Math.exp(-Sound.sinceThump(project, now, beat) / 0.13) : 0;
    const silent = this.silent(project, look);
    const strict = silent && !!look.strict;
    const still = silent && (gen.style === 'maps' || strict);
    const waiting = Sound.liveOn() && !Sound.liveBeats(project) && !look.test; // (no beat heard yet: the 120 a minute aren't it)
    const seed = vary.seed % 997;
    const turn = Math.floor((Math.max(0, beat.index) + vary.phase) / gen.every); // auto changes
    const ascii = gen.style === 'ascii';
    const names = Object.keys(ascii ? GEN_PATTERNS : GenShapes.of(gen));
    const set = ascii ? gen.pattern : GenShapes.picked(gen);
    const layer = ascii ? gen.pattern2 : 'none';
    const [a, b] = this.picks(gen, vary.seed, turn);
    const u = {
      uTime: time * gen.speed + seed + vary.time,
      uBass: values.bass || 0,
      uMid: values.mid || 0,
      uHigh: values.high || 0,
      silent,
      uPulse: silent || waiting ? 0 : pulse,
      uBeat: strict ? 0 : pulse, // (the ASCII highlights)
      uSeed: (Math.max(0, beat.index) + vary.beats + seed * 13) % 9973,
      uPattern: a,
      uPattern2: b,
      uBlend: Object.keys(GEN_BLENDS).indexOf(gen.blend),
      uMix: b >= 0 ? gen.mix : 0,
      uAmount: gen.amount,
      uGlitch: still ? 0 : gen.glitch * pulse,
      uInvert: 0,
      uThresh: 0,
      uBlack: 0,
      uWhite: 0,
      uCorrupt: 0,
      uFreeze: 0,
      uHighs: Object.keys(GEN_HIGHLIGHTS).indexOf(gen.highlights),
      uPatches: gen.patches,
      uBase: gen.base,
      uOwn: seed,
      uDensity: gen.density,
      uWidth: gen.width,
      uGlow: gen.glow,
      uEdges: gen.edges,
      uBy: Object.keys(GEN_COLOUR_BY).indexOf(gen.colourBy),
      uDrift: (Math.max(0, time) * gen.drift * 0.5) % 2,
    };
    // (uSeed, but running on smoothly while there's nothing to listen to: what changes at random does it one by one)
    u.uTurns = u.uSeed + (silent ? clamp(since * 2, 0, 0.999) : 0);
    if (ascii && (set === 'auto') !== (layer === 'auto')) u.next = this.picks(gen, vary.seed, turn + 1); // (its shader is made ahead)
    if (gen.mirror !== 'off' && !['ascii', 'maps', 'screens', 'crucifix', 'stills'].includes(gen.style))
      u.uMirror = Object.keys(GEN_MIRRORS).indexOf(gen.mirror);
    if (gen.style === 'bio') GenBio.state(gen, project, now, time, beat, vary, u);
    if (gen.style === 'angels') GenAngels.state(gen, project, now, time, beat, vary, u);
    if (gen.style === 'statues') GenStatues.state(gen, project, now, time, beat, vary, u);
    if (gen.style === 'crucifix') GenCrucifix.state(gen, project, now, beat, vary, u);
    if (gen.style === 'stills') GenSlices.state(gen, project, now, look, vary, u);
    if (gen.style === 'screens') {
      u.flow = 64 + vary.beats + this.flowAt(project, now, beat); // (beats, as in a survey)
      if (GenScans.fits(gen)) u.wall = GenWeave.wall ? GenWeave.wall.key : ''; // (its windows go on the screens)
      // how long one is (Scan field)
      if (gen.desk === 'field')
        u.beatFor = Sound.liveBeats(project) ? beat.gap || 0.5 : 1 / this.evenFlow(project, now).tempo;
      // the latest hit of each band: [which one, seconds since]
      u.hits = {};
      for (const band of ['bass', 'mid', 'high']) {
        const hit = strict ? null : Sound.lastHit(project, now, band, beat);
        u.hits[band] = hit ? [hit.index + vary.beats, now - hit.time] : [0, 9];
      }
    }
    if (gen.style === 'maps') {
      MapMotion.state(gen, project, now, look, u);
      // beats gone by, with the part of this one (from a number of whole surveys or journeys, so none is below 0; of whole lists)
      const from = (PlaceLists.lap(gen) || (gen.play === 'journey' ? 80 : 64)) + vary.beats;
      const shown = gen.play !== 'drift';
      const beats = from + this.flowAt(project, now, beat);
      if (shown || GenTour.on(gen) || gen.change !== 'cut') u.flow = beats;
      if (gen.play === 'scroll' || gen.play === 'seek') {
        const even = this.evenFlow(project, now);
        u.flow = from + even.flow;
        // (its own time isn't the beats' then: GenScenes, GenRadar)
        if (!even.exact) Object.assign(u, { tempo: even.tempo, beats });
        // for what's on the land (GenField): its clock's rate, and the latest hits that fire missiles
        const shots = (count, back) =>
          gen.fire === 'off'
            ? []
            : this.recent(project, now, gen.fire, beat, count, back).map(({ index, since: ago }) => ({ index: index + vary.beats, since: ago })); // prettier-ignore
        if (GenField.on(gen)) u.hud = () => ({ rate: even.tempo, shots });
      }
      if (gen.change !== 'cut' && set === 'auto') {
        // the kind of map before this one, and how many beats ago it changed
        const old = seededRandom(vary.seed + (turn - 1) * 7919 + 1)();
        u.was = turn ? Math.floor(old * names.length) : a;
        u.turns = turn;
        u.turned = ((Math.max(0, beat.index) + vary.phase) % gen.every) + (beats - Math.floor(beats));
      }
      if (shown) {
        // what the sound sets off: [which hit it was, seconds since] each
        u.hits = {};
        for (const key of Object.keys(GEN_TRIGGERS)) {
          const hit =
            gen[key] === 'off' || (silent && !GEN_UNHEARD.includes(key))
              ? null
              : Sound.lastHit(project, now, gen[key], beat);
          if (hit) u.hits[key] = [hit.index + vary.beats, now - hit.time];
        }
        if (gen.calls !== 'off' && gen.onCall !== 'off') {
          const recent = this.recent(project, now, gen.onCall, beat, GenCalls.needs(gen));
          u.calls = recent.map((hit) => ({
            index: hit.index + vary.beats,
            since: hit.since,
            flow: from + hit.flow,
          }));
          if (!recent.length) u.calls = null; // (on the beats until the first hit)
        }
        if (gen.onPing !== 'off') {
          const pings = this.recent(project, now, gen.onPing, beat, 5);
          if (pings.length) u.pings = pings.map(({ index, since: ago }) => ({ index, since: ago }));
        }
        u.role =
          look.cell === null || look.cell === undefined ? 1 : seededRandom(Number(look.cell) * 11 + 5)();
      }
    }
    if (look.loop) GenLoop.state(gen, project, now, look.loop, vary, u);
    // a contrast hit, picked from the beat's number and the seed
    if (beat.index >= 0 && gen.hits !== 'off' && !still) {
      const random = seededRandom(vary.seed * 31 + (beat.index + vary.beats) * 104729);
      const roll = random();
      const kind = GEN_HITS[Math.floor(random() * GEN_HITS.length)];
      const length = kind === 'whiteout' ? 0.12 : 0.18 + random() * 0.35;
      const big = () => (Sound.values(project, beat.time) || { bass: 0 }).bass > 0.85;
      const hit =
        (gen.hits === 'bar' && beat.index % 4 === 0) ||
        (gen.hits === 'often' && roll < 0.35) ||
        (gen.hits === 'chaos' && roll < 0.75) ||
        (gen.hits === 'big' && big());
      if (hit && since < length) {
        const fade = 1 - since / length;
        if (kind === 'invert') u.uInvert = 1;
        if (kind === 'threshold') (u.uThresh = 1), (u.uCorrupt = 0.1);
        if (kind === 'blackout') (u.uBlack = 1), (u.uThresh = 1);
        if (kind === 'whiteout') u.uWhite = fade;
        if (kind === 'corrupt') u.uCorrupt = 0.35 + 0.4 * fade;
        if (kind === 'freeze')
          (u.uFreeze = (beat.time - now + time) * gen.speed + seed + vary.time), (u.uThresh = 0.6);
      }
    }
    return u;
  },

  /* ── drawing ── */

  gl: null,
  failed: false, //   the browser has refused WebGL several times running (retry() asks again)
  tries: 0,
  retryAt: 0, //      when the preview may ask again
  lostAt: -Infinity, // when the graphics card last let go of it (a reset, a crash)
  MOST_TRIES: 6,
  RETRY: [1000, 2000, 4000, 8000, 15000], // ms between tries
  LATER: 30000, //    …once it has been refused MOST_TRIES times: a show left running must come back by itself

  /* The WebGL context, made when first needed, or null: none here, or not back yet after it was lost. Browsers refuse
     one for a while after the graphics card has been reset, so one refusal isn't the last word. A render doesn't wait
     between tries. */
  setup() {
    if (this.gl && this.gl.isContextLost()) this.lose(this.gl); // (its event comes later)
    if (this.gl) return this.gl;
    if (this.failed && !(Cameras.live && this.lostAt > 0)) return null; // (never had one, or a render: no use asking on)
    if (Cameras.live && performance.now() < this.retryAt) return null;
    try {
      const canvas = new OffscreenCanvas(16, 16);
      const gl = canvas.getContext('webgl', {
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
      });
      if (!gl) throw new Error('no WebGL');
      this.corners = gl.createBuffer();
      this.wholePicture(gl);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); // bottom-up, like gl_FragCoord
      this.fieldTex = this.texture(gl, gl.NEAREST);
      this.fieldSize = [0, 0];
      this.underTex = this.underFbo = this.underSize = null;
      this.fbo = gl.createFramebuffer();
      this.atlases = new Map();
      if (gl.isContextLost()) throw new Error('WebGL was lost at once');
      canvas.addEventListener('webglcontextlost', () => this.lose(gl));
      this.gl = gl;
      this.tries = 0;
      this.failed = false;
      if (this.lostAt > 0) Diagnostics.note('graphics card back');
      // the first draws can come out blank while the graphics process starts up: a paused preview looks again
      if (typeof Preview !== 'undefined')
        for (const ms of [300, 1500]) setTimeout(() => (Preview.dirty = true), ms);
    } catch (error) {
      const before = this.failed;
      this.failed = ++this.tries >= (this.lostAt > 0 ? this.MOST_TRIES : 2); // (never had one: it won't come)
      this.again(this.failed ? this.LATER : this.RETRY[Math.min(this.tries, this.RETRY.length) - 1]);
      if ((this.failed && !before) || this.tries === 1) console.warn('Live sources need WebGL:', error);
      if (this.failed && !before) Diagnostics.note('no graphics card for live sources');
    }
    return this.gl;
  },

  /* draws from here on are one triangle over the whole picture (the statues draw others) */
  wholePicture(gl) {
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.enableVertexAttribArray(0);
    for (let i = 1; i < 5; i++) gl.disableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  },

  /* The graphics card let go of the context: everything on it is gone. Made again in a moment, not at once, so a card
     that was given too much gets its breath back; Quality Auto takes a step down. */
  lose(gl) {
    if (this.gl !== gl) return;
    GenShapes.lost(gl);
    this.gl = null;
    this.drawn = '';
    this.warm = false;
    this.atlases = new Map();
    const now = performance.now();
    const often = now - this.lostAt < 60000;
    this.lostAt = now;
    this.again(this.RETRY[often ? 2 : 0]);
    if (typeof Preview !== 'undefined') Preview.strained();
  },

  /* ask for the context again in `ms` */
  again(ms) {
    this.retryAt = performance.now() + ms;
    setTimeout(() => {
      if (typeof Preview !== 'undefined') Preview.dirty = true;
      Bus.emit('livegl');
    }, ms + 20);
  },

  /* the user asks (the Live view's Try again) */
  retry() {
    GenShapes.forgive();
    this.failed = false;
    this.tries = 0;
    this.retryAt = 0;
    Bus.emit('livegl');
  },

  /* the graphics card the browser draws with, as it names it ('' when it doesn't say) */
  card() {
    const { gl } = this;
    const says = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const name = String((says && gl.getParameter(says.UNMASKED_RENDERER_WEBGL)) || '');
    // "ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11)" → its middle
    const angle = /^ANGLE \([^,]+, (.+), [^,]*\)$/.exec(name);
    return (angle ? angle[1] : name)
      .replace(/ \(0x[^)]*\)| Direct3D.*$|, or similar$/g, '')
      .replace(/\((R|TM)\)/g, '')
      .trim();
  },

  /* a program's uniforms: name → where it is */
  uniforms(gl, p) {
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const { name } = gl.getActiveUniform(p, i);
      u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
    }
    return u;
  },

  warm: false, // the WebGL canvas's pictures have been seen to arrive

  /* A scene's live sources drawn small and thrown away, so that their shaders are there when it plays → nothing missing? */
  warm(project, scene, time) {
    const before = this.missing;
    this.missing = 0;
    const ctx = (this.tiny ||= new OffscreenCanvas(64, 36)).getContext('2d');
    const seen = new Set();
    scene.data.cells.forEach((cell, index) => {
      if (!this.isSource(cell.source) || seen.has(cell.source.id)) return;
      seen.add(cell.source.id);
      this.drawCell(ctx, { x: 0, y: 0, w: 64, h: 36 }, cell, index, project, time);
    });
    const ready = !this.missing;
    this.missing = before;
    return ready;
  },

  /* Do they yet? On a busy machine the first ones can come out blank while the graphics process starts up: a white
     pixel sent through says. */
  warmUp(gl) {
    if (this.warm) return true;
    const probe = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.drawn = '';
    probe.drawImage(gl.canvas, 0, 0, 1, 1, 0, 0, 1, 1);
    this.warm = probe.getImageData(0, 0, 1, 1).data[0] > 200;
    return this.warm;
  },

  /* before a render: wait (2 s at most, 10 after a loss) until live sources can be drawn */
  async settle(project) {
    const { countdown } = project;
    if (countdown && countdown.on && countdown.grid) await GenScreens.loadFonts();
    if (!(project.generators || []).length) return;
    // (10 s when the context has just been lost)
    for (let tries = 0; tries < (this.gl ? 40 : 200) && !this.failed; tries++) {
      if (performance.now() >= this.retryAt && this.setup() && this.warmUp(this.gl)) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const used = this.sent(project);
    if (used.some((gen) => ['maps', 'bio'].includes(gen.style))) await GenMaps.loadFont();
    if (used.some((gen) => gen.style === 'screens')) await GenScreens.loadFonts();
    await Places.ready(used.flatMap((gen) => GenTour.all(gen)));
    if (used.some((gen) => gen.style === 'crucifix')) await GenCrucifix.ready();
    for (const gen of used) if (gen.style === 'stills') await GenSlices.ready(gen);
    await Statues.ready(used.flatMap((gen) => (gen.style === 'statues' ? GenStatues.scans(gen) : [])));
  },

  texture(gl, filter) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  },

  /* the glyphs of a character set at w × h pixels each (the set, then GEN_LINES), each stretched so its core
     is fully lit; kept per set and size */
  atlas(gl, chars, w, h) {
    const key = `${chars}|${w}|${h}`;
    let atlas = this.atlases.get(key);
    if (atlas) return atlas;
    if (this.atlases.size > 24) {
      for (const old of this.atlases.values()) gl.deleteTexture(old.texture);
      this.atlases.clear();
    }
    const ramp = [...GEN_CHARSETS[chars][1]];
    const glyphs = [...ramp, ...GEN_LINES];
    const canvas = new OffscreenCanvas(w * glyphs.length, h);
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const size = Math.round(h * (chars === 'blocks' ? 1.15 : 0.82));
    const map = chars === 'map' && GenMaps.font === 'ready'; // the maps' typeface, narrower and lighter
    c.font = map
      ? `${Math.round(h * 1.4)}px VT323`
      : `bold ${size}px "Cascadia Mono", Consolas, "DejaVu Sans Mono", Menlo, monospace`;
    glyphs.forEach((glyph, i) => c.fillText(glyph, i * w + w / 2, h * 0.54));
    const image = c.getImageData(0, 0, canvas.width, canvas.height);
    const d = image.data;
    for (let g = 0; g < glyphs.length; g++) {
      let top = 1;
      for (let y = 0; y < h; y++)
        for (let x = g * w; x < (g + 1) * w; x++) top = Math.max(top, d[(y * canvas.width + x) * 4 + 3]);
      for (let y = 0; y < h; y++)
        for (let x = g * w; x < (g + 1) * w; x++) {
          const i = (y * canvas.width + x) * 4 + 3;
          d[i] = Math.min(255, Math.round((d[i] * 255) / top));
        }
    }
    const texture = this.texture(gl, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    atlas = { texture, n: ramp.length, slots: glyphs.length };
    this.atlases.set(key, atlas);
    return atlas;
  },

  /* Draw the generator a gen cell plays into `rect` (output pixels; ctx may be scaled, as the preview's is). */
  drawCell(ctx, rect, cell, index, project, time) {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    const gen = this.find(project, cell.source.id);
    if (!gen || !this.setup()) return;
    const own = GenCopies.view(cell);
    const paint = (to, box) =>
      this.stretched(Compositor.fourThreeOn(cell, project), to, box, gen, (on, its) =>
        looping(project)
          ? GenLoop.draw(on, its, gen, project, time, own)
          : GenLoop.onward(on, its, gen, project, time, own)
      );
    if (cell.synced || !GenLoop.apart(gen, project, time, cell))
      GenCopies.draw(ctx, rect, gen, cell, false, [], paint);
    else paint(ctx, rect);
    ctx.globalAlpha = 1;
  },

  drawn: '', // what the WebGL canvas holds: everything that decided it
  /* The most pixels a preview frame works out for all its plain line and 3D shapes together, by Preview.power: past
     it they are worked out smaller and drawn bigger (a render does every pixel). Shared by how many the last frame had. */
  MOST: [900000, 450000, 200000],
  shapes: 0, //     drawn this frame
  lastShapes: 1, // and the frame before
  // pictures drawn this frame (copies aren't), the pixels the card worked out for them, and which recipes they were of
  work: { count: 0, pixels: 0, drew: new Set() },
  lastWork: { count: 0, pixels: 0, drew: new Set() }, // and the frame before (the FPS box's details)
  newFrame() {
    this.lastWork = this.work;
    this.work = { count: 0, pixels: 0, drew: new Set() };
    if (this.shapes) this.lastShapes = this.shapes;
    this.shapes = 0;
  },

  missing: 0, // counts the pictures left empty: something they need was still being made, or can't be

  /* Draw `gen` into `rect` with the context's own alpha and compositing (a layer's blend sets them). */
  paint(ctx, rect, gen, project, now, look) {
    if (Ahead.planning) return Ahead.heard(rect, gen, project, now, look); // (nothing is drawn: Compositor.rehearse)
    this.work.count++;
    if (gen.scenes === 'project' || gen.scenes === 'cut') GenScenes.paint(ctx, rect, gen, project, now, look);
    else this.paintNow(ctx, rect, gen, project, now, look);
  },

  /* the recipe as it plays at `now` (linked, in its sequence's shot, on its tour) and its state → { gen, state } */
  playing(gen, project, now, look) {
    const linked = GenLink.follow(gen, project, now, look);
    if (linked) gen = linked.gen;
    if (gen.style === 'maps') {
      gen = MapMotion.shot(gen, project, now, look);
      if (this.silent(project, look)) gen = { ...gen, even: true };
    }
    const state = (linked && linked.state) || this.state(gen, project, now, look);
    if (gen.style === 'maps') gen = this.touring(gen, state);
    return { gen, state };
  },

  /* …as it is at `now`, without the project's Transitions over its scene changes (GenScenes) */
  paintNow(ctx, rect, recipe, project, now, look) {
    this.work.drew.add(recipe);
    if (recipe.style === 'stills') look = { ...look, aspect: rect.w / rect.h };
    const { gen, state } = this.playing(recipe, project, now, look);
    if (gen.style === 'screens') {
      GenScreens.paint(ctx, rect, gen, state);
    } else if (gen.style === 'maps' && ((Cameras.live && !GenMaps.ready(gen)) || !GenMaps.land(gen))) {
      // land on its way (Places.load and the maps' worker draw again when it's there)
      this.missing++;
      ctx.fillStyle = gen.back;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    } else if (
      (gen.style === 'statues' && !Statues.has(GenStatues.scans(gen))) ||
      (gen.style === 'crucifix' && !GenCrucifix.has())
    ) {
      this.missing++; // (Statues.load draws again when they are there)
      ctx.fillStyle = gen.back;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    } else if (gen.style === 'stills' && !(state.slices && state.slices.length)) {
      this.missing++; // (GenSlices.keep draws again when a picture is there)
      ctx.fillStyle = gen.back;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      GenSlices.say(ctx, rect, gen);
    } else if (gen.style === 'maps' && gen.play !== 'drift')
      GenShow.paint(ctx, rect, gen, state, (own, box, its, of) => this.paintPicture(own, box, of, its));
    else if (gen.style === 'maps')
      GenMaps.paint(ctx, rect, gen, state, (box, its, of = gen) => this.paintPicture(ctx, box, of, its));
    else {
      this.paintPicture(ctx, rect, gen, state);
      if (gen.style === 'bio') GenBio.over(ctx, rect, gen, state);
    }
  },

  /* a tour's recipe as it is now, the places it goes to next on their way */
  touring(gen, state) {
    if (!GenTour.on(gen)) return gen;
    const { n } = GenTour.cycle(gen, state.flow);
    if (gen.land !== 'worlds') Places.land(GenTour.next(gen, n));
    else if (Cameras.live) GenTour.prepare(gen);
    return GenTour.at(gen, n);
  },

  /* Is everything there to draw `gen` at `time` (its shader, its land, its typeface)? Asks for what isn't. */
  ready(gen, project, time) {
    const gl = this.gl;
    if (!this.warmUp(gl)) return false;
    const made = (name) => !!GenShapes.program(gl, name, false) || GenShapes.failed(name);
    const ascii = gen.style === 'ascii';
    if (
      (ascii || (gen.finish !== 'plain' && gen.style !== 'screens')) &&
      !this.characters(gl, gen, this.state(gen, project, time), false)
    )
      return false;
    if (ascii) return true;
    if (gen.style === 'bio') {
      GenMaps.loadFont();
      if (GenMaps.font === 'loading') return false;
    }
    if (gen.style === 'screens') {
      GenScreens.loadFonts();
      const needs = [
        gen.crt > 0 && 'crt',
        ['cad', 'auto'].includes(gen.desk) && 'contour',
        ...(GenScans.NEEDS[gen.desk] || []),
      ].filter(Boolean);
      return needs.map(made).every(Boolean) && GenScreens.font !== 'loading';
    }
    if (gen.style === 'maps') {
      GenMaps.loadFont();
      const linked = GenLink.follow(gen, project, time, {});
      if (linked) gen = linked.gen;
      const now = GenTour.on(gen) ? this.touring(gen, this.state(gen, project, time)) : gen;
      if (GenMaps.font === 'loading' || !GenMaps.land(now)) return false;
    }
    if (gen.style === 'statues')
      return [Statues.has(GenStatues.scans(gen)), GenStatues.made(gl, false)].every(Boolean);
    if (gen.style === 'crucifix' && !GenCrucifix.has()) return false;
    if (gen.style === 'stills') {
      const { slices, late } = this.state(gen, project, time, { t: time, test: true });
      if (!slices || late) return false;
    }
    return made(Object.keys(GenShapes.of(gen))[this.state(gen, project, time).uPattern]);
  },

  /* the shader `gen` needs now can't be used here */
  broken(gen, project, time) {
    if (!GenShapes.anyFailed()) return false;
    if (gen.style === 'ascii') {
      const { uPattern, uPattern2 } = this.state(gen, project, time);
      return ['asciiPixels', ...this.fieldsFor(gen, [uPattern, uPattern2])].some((n) => GenShapes.failed(n));
    }
    if (gen.style === 'statues') return GenStatues.broken();
    // (the others are drawn without the monitor then)
    if (gen.style === 'screens') return (GenScans.NEEDS[gen.desk] || []).some((n) => GenShapes.failed(n));
    return GenShapes.failed(Object.keys(GenShapes.of(gen))[this.state(gen, project, time).uPattern]);
  },

  waited: -Infinity, // when a picture was last left out because its shader wasn't made yet

  /* The ASCII patterns' shaders for these two layers (their numbers). Only the patterns it draws are in one: all 25
     take Direct3D's compiler 10 s, one or two a fraction of one. With both layers on auto there would be hundreds of
     pairs, so there each layer has its own, B drawn first into a texture (asciiUnder) that A's reads (asciiOver). */
  fieldsFor(gen, [a, b], state = {}) {
    if (!(gen.mix > 0)) b = -1;
    if (b >= 0 && gen.pattern === 'auto' && gen.pattern2 === 'auto')
      return [`asciiOver:${a}`, `asciiUnder:${b}`];
    return [GenShapes.looped(`asciiField:${a},${b}`, state)];
  },
  fieldSource(name) {
    const [kind, only] = name.split(':');
    const [a, b] = kind === 'asciiField' ? only.split(',') : [only, only];
    const ways = {
      asciiField: '',
      asciiUnder: '#define UNDER\n',
      asciiOver: '#define OVER\nuniform sampler2D uUnder;\nuniform vec2 uUnderDim;\n',
    };
    const fixed = `const float uPattern = ${a}., uPattern2 = ${b}.;`;
    return GEN_FIELD_FS.replace('uPattern, uPattern2, ', '').replace(
      '\nuniform vec2',
      `\n${ways[kind]}${fixed}\nuniform vec2`
    );
  },

  /* Are the programs for characters there: the pixels' (glyph), and with an ASCII `gen` its patterns' (field, and
     under: layer B's own, or null)? */
  characters(gl, gen, state, wait) {
    const ascii = gen.style === 'ascii';
    this.glyph = GenShapes.program(gl, 'asciiPixels', wait);
    if (ascii) {
      const names = this.fieldsFor(gen, [state.uPattern, state.uPattern2], state);
      const made = names.map((name) => GenShapes.program(gl, name, wait));
      if (!made.every(Boolean)) return false;
      [this.field, this.under = null] = made;
      if (state.next && !wait) for (const name of this.fieldsFor(gen, state.next)) GenShapes.begin(gl, name);
    }
    return !!this.glyph;
  },

  /* Over a wall only what lands on a screen is worked out, though the picture is laid out over the gaps too: `seen` is
     { canvas, boxes: [{ sx, sy, sw, sh }] } while Compositor.drawMatrix draws a group's (null: all of it shows).
     → the parts of a w × h picture going to `rect` that show, [x, y, w, h] each from its bottom left, or null */
  seen: null,
  ROUND: 3, // pixels more on every side, for what smoothing takes from the neighbours
  parts(ctx, rect, w, h) {
    if (!this.seen || ctx.canvas !== this.seen.canvas) return null;
    const { a, b, c, d, e, f } = ctx.getTransform();
    if (b || c || !(a > 0 && d > 0)) return null;
    const [across, down] = [w / (rect.w * a), h / (rect.h * d)]; // the picture's pixels to one of the canvas's
    const list = [];
    for (const { sx, sy, sw, sh } of this.seen.boxes) {
      const [x, y] = [(sx - e - rect.x * a) * across, (sy - f - rect.y * d) * down];
      const [wide, high] = [this.ROUND * Math.max(1, across), this.ROUND * Math.max(1, down)];
      const left = clamp(Math.floor(x - wide), 0, w);
      const right = clamp(Math.ceil(x + sw * across + wide), 0, w);
      const top = clamp(Math.floor(y - high), 0, h);
      const bottom = clamp(Math.ceil(y + sh * down + high), 0, h);
      if (right > left && bottom > top) list.push([left, h - bottom, right - left, bottom - top]);
    }
    const share = list.reduce((sum, part) => sum + part[2] * part[3], 0) / (w * h);
    return share < 0.9 ? list : null;
  },

  paintPicture(ctx, rect, gen, state) {
    const gl = this.gl;
    const transform = ctx.getTransform();
    const low = Compositor.quality === 'low' ? 0.5 : 1;
    let scale = Math.hypot(transform.a, transform.b) * low;
    const live = Cameras.live; // the preview is drawing (Preview.draw)
    const shaped = gen.style !== 'ascii';
    const names = shaped
      ? Object.keys(GenShapes.of(gen)).map((name) => GenShapes.looped(GenShapes.shader(gen, name), state))
      : [];
    const statues = gen.style === 'statues';
    const there = !statues || GenStatues.made(gl, !live);
    const shape = shaped && there ? GenShapes.program(gl, names[state.uPattern], !live) : null;
    const needsCharacters = !shaped || gen.finish !== 'plain';
    if ((shaped && !shape) || (needsCharacters && !this.characters(gl, gen, state, !live))) {
      // still being made: look again in a moment (one that can't be made stays empty)
      this.missing++;
      const broken = statues ? GenStatues.broken() : shaped && GenShapes.failed(names[state.uPattern]);
      if (live && !broken) {
        this.waited = performance.now();
        setTimeout(() => (Preview.dirty = true), 80);
      }
      ctx.fillStyle = gen.back;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      return;
    }
    // (after the one needed now) the others ready for their beat
    if (shaped && (GenShapes.picked(gen) === 'auto' || gen.shot))
      for (const name of names) GenShapes.begin(gl, name, !live);
    const plain = !!shape && gen.finish === 'plain';
    const angels = plain && gen.style === 'angels';
    if (angels) scale *= GenAngels.finer(gen); // (what isn't dots is drawn bigger and brought down: smooth edges)
    if (plain && live && !(state.block > 1)) {
      const light =
        GenMaps.flat(gen, state) || statues
          ? 4
          : GenWeave.on(gen)
            ? 3
            : gen.style === 'crucifix'
              ? 2 / GenCrucifix.share()
              : gen.style === 'stills'
                ? 3 / GenCrucifix.share()
                : 1; // (a flat map is a few look-ups a pixel; a statue, triangles)
      const most = (this.MOST[Math.min(Preview.power, this.MOST.length - 1)] * light) / this.lastShapes;
      scale *= Math.min(1, Math.sqrt(most / Math.max(1, rect.w * rect.h * scale * scale)));
    }
    // a survey out of focus: fewer pixels, the same in the preview and the render, drawn bigger
    const coarse = state.block > 1;
    const dots = angels ? GenAngels.dots(rect, gen, scale) : 1; // (an angel's dither: a pixel a dot)
    const fewer = (coarse && plain) || dots > 1;
    const share = coarse && plain ? 1 / state.block : scale / dots;
    const w = clamp(Math.round(rect.w * share), 1, 4096);
    const h = clamp(Math.round(rect.h * share), 1, 4096);
    // the character grid comes from the cell's size in output pixels, so the preview and the render agree
    const pixels = !!shape && gen.finish === 'pixels';
    const rows = coarse ? Math.max(6, Math.round(gen.rows / Math.sqrt(state.block))) : gen.rows;
    const cols = Math.max(1, Math.round(rect.w / ((rect.h / rows) * (pixels ? 1 : 0.6))));
    if (statues) state.statue.level = GenStatues.level(gen, plain ? h : rows * 2, live);
    // (a crucifix and picture slices are drawn a screen at a time as it is)
    const alone = gen.style === 'crucifix' || gen.style === 'stills';
    const parts = plain && !alone ? this.parts(ctx, rect, w, h) : null;
    const canvas = gl.canvas;
    const { chars, solid, palette, colour, colour2, back, finish, style } = gen;
    const key = JSON.stringify([
      state,
      w,
      h,
      cols,
      rows,
      parts,
      chars,
      solid,
      palette,
      colour,
      colour2,
      back,
      finish,
      style,
      ...(style === 'maps' ? MapMotion.key(gen) : []),
    ]);
    if (!this.warmUp(gl) || key !== this.drawn) {
      this.fit(canvas, w, h);
      this.work.pixels += parts
        ? parts.reduce((sum, part) => sum + part[2] * part[3], 0)
        : w * h * (alone ? GenCrucifix.share() : 1);
      this.drawn = '';
      if (plain) {
        if (live) this.shapes++; // (a render's would leave the next preview frame coarse)
        // a relief's dots, whole pixels here too, so they never beat against the screen's
        const dot = Math.max(1, coarse ? 1 : Math.round(GenMaps.dots(rect, state) * scale));
        this.drawShape(gl, shape, gen, state, null, w, h, w, h, 0, dot, parts);
      } else this.drawCharacters(gl, shape, gen, state, cols, rows, w, h, pixels);
      if (this.warm) this.drawn = key; // (one that may have come out blank is drawn again)
    }
    // the drawn corner (bottom-left in WebGL, so the canvas's bottom rows) into the cell
    const smooth = ctx.imageSmoothingEnabled;
    if (fewer) ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvas, 0, canvas.height - h, w, h, rect.x, rect.y, rect.w, rect.h);
    ctx.imageSmoothingEnabled = smooth;
  },

  /* Make the WebGL canvas big enough. All of it is copied each time a picture is taken from it, so it also goes back
     to the biggest of the last FIT pictures when that is much smaller. */
  FIT: 240,
  needed: [0, 0, 0], // the widest, the highest, how many
  fit(canvas, w, h) {
    const needed = this.needed;
    needed[0] = Math.max(needed[0], w);
    needed[1] = Math.max(needed[1], h);
    let [width, height] = [Math.max(canvas.width, w), Math.max(canvas.height, h)];
    if (++needed[2] >= this.FIT) {
      if (needed[0] * needed[1] < width * height * 0.7) [width, height] = needed;
      this.needed = [0, 0, 0];
    }
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  },

  /* a program's uniforms by name, those it has */
  set(gl, u, values) {
    for (const [name, value] of Object.entries(values)) if (u[name] != null) gl.uniform1f(u[name], value);
  },
  setColours(gl, u, gen) {
    gl.uniform3fv(u.uStops, GenShapes.stops(gen));
    gl.uniform3fv(u.uBack, GenShapes.rgb(gen.back));
  },

  /* A line or 3D shape, one value for each of cols × rows pixels of a w × h picture; into `target` (pass 1's texture:
     values for the glyph pass, `n` characters to pick from) or, with null, the canvas. */
  drawShape(gl, shape, gen, state, target, cols, rows, w, h, n = 0, dot = 1, parts = null) {
    if (GenWeave.on(gen)) GenWeave.render(gl, gen, state, ...(target ? [cols * 2, rows * 2] : [w, h]), parts);
    // (a statue is a picture of its own first; a character is made from four of its pixels)
    const scene =
      gen.style === 'statues' &&
      GenStatues.scene(
        gl,
        gen,
        state,
        target ? cols * 2 : w,
        target ? Math.round((cols * 2 * h) / w) : h,
        !!target
      );
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, cols, rows);
    gl.useProgram(shape.p);
    const { u } = shape;
    gl.uniform2f(u.uDim, w, h);
    gl.uniform2f(u.uCell, w / cols, h / rows);
    this.set(gl, u, { uMirror: 0, ...state, uPx: h / rows / Math.min(w, h), uField: target ? 1 : 0, uN: n });
    this.setColours(gl, u, gen);
    if (gen.style === 'maps') GenMaps.bind(gl, u, gen, state, w, h, dot);
    else if (gen.style === 'bio') GenBio.bind(gl, u, shape.name, gen, state, w, h);
    else if (gen.style === 'angels') GenAngels.bind(gl, u, gen, state, w, h);
    else if (gen.style === 'crucifix') return GenCrucifix.draw(gl, u, gen, cols, rows, w, h, !!target);
    else if (gen.style === 'stills') return GenSlices.draw(gl, u, gen, state, cols, rows);
    else if (scene) GenStatues.bind(gl, shape, gen, state, w, h, scene);
    else GenArt.bind(gl, u, shape.name, gen, state, w, h);
    if (!parts) return gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.clearColor(...GenShapes.rgb(gen.back), 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
    for (const part of parts) {
      gl.scissor(...part);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
  },

  /* the texture layer B is drawn into (made when a recipe first has one of its own), at least cols × rows */
  fitUnder(gl, cols, rows) {
    if (this.underSize && this.underSize[0] >= cols && this.underSize[1] >= rows) return;
    this.underTex ||= this.texture(gl, gl.NEAREST);
    this.underFbo ||= gl.createFramebuffer();
    this.underSize = [0, 1].map((i) => Math.max((this.underSize || [0, 0])[i], [cols, rows][i]));
    gl.bindTexture(gl.TEXTURE_2D, this.underTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ...this.underSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.underFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.underTex, 0);
  },

  /* Two passes: a value for each of cols × rows characters (an ASCII pattern, or `shape`), then their pixels. */
  drawCharacters(gl, shape, gen, state, cols, rows, w, h, pixels) {
    if (this.fieldSize[0] < cols || this.fieldSize[1] < rows) {
      this.fieldSize = [Math.max(this.fieldSize[0], cols), Math.max(this.fieldSize[1], rows)];
      const [fw, fh] = this.fieldSize;
      gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, fw, fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fieldTex, 0);
    }
    const cw = w / cols;
    const ch = h / rows;
    const atlas = this.atlas(gl, gen.chars, Math.max(3, Math.round(cw)), Math.max(4, Math.round(ch)));

    // pass 1: the characters
    if (shape) this.drawShape(gl, shape, gen, state, this.fbo, cols, rows, w, h, atlas.n);
    else {
      const values = { ...state, uAspect: ch / cw, uN: atlas.n };
      const draw = ({ p, u }, target) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.viewport(0, 0, cols, rows);
        gl.useProgram(p);
        gl.uniform2f(u.uGrid, cols, rows);
        this.set(gl, u, values);
        if (u.uUnder) {
          gl.uniform1i(u.uUnder, 0);
          gl.uniform2f(u.uUnderDim, ...this.underSize);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      if (this.under) {
        this.fitUnder(gl, cols, rows);
        draw(this.under, this.underFbo);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.underTex);
      }
      draw(this.field, this.fbo);
    }

    // pass 2: the pixels
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.glyph.p);
    const g = this.glyph.u;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, atlas.texture);
    gl.uniform1i(g.uField, 0);
    gl.uniform1i(g.uAtlas, 1);
    gl.uniform2f(g.uCell, cw, ch);
    gl.uniform2f(g.uGrid, cols, rows);
    gl.uniform2f(g.uTex, this.fieldSize[0], this.fieldSize[1]);
    const { uBy, uDrift } = state;
    const uPalette = gen.palette === 'one' ? 0 : 1;
    this.set(gl, g, {
      uSlots: atlas.slots,
      uSolid: gen.solid,
      uPalette,
      uPixels: pixels ? 1 : 0,
      uBy,
      uDrift,
    });
    gl.uniform3fv(g.uColour, GenShapes.rgb(gen.colour));
    this.setColours(gl, g, gen);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  },
};
