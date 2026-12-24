/* genart.js: the live sources' generative styles: Pixels (pictures made of dots and squares on a grid) and Vectors
 * (drawn with lines and plain shapes).
 *
 * Defines: GEN_DOTS, GEN_VECTORS, GEN_MIRRORS, GenArt (and adds their shaders to GenShapes.CODE)
 *
 * Each is a shader like those of genshapes.js: vec3 shape(vec2 q, float t) → light, place on the palette, cover.
 * Some are made of a few dozen moving things (the trails, the circuit's boxes, the network's lines). Those are worked
 * out here once a frame (GenArt.ITEMS: a function of the recipe's seed and the time) and handed over as uItems, so a
 * pixel only measures how far it is from them. Every random choice hashes uOwn (the recipe or the cell) or uSeed (the
 * beat), never Math.random(), so the render matches the preview.
 *
 * Mirror (gen.mirror, the shared TAIL of genshapes.js) folds any line, 3D or generative shape over itself.
 */
'use strict';

const GEN_DOTS = {
  trails: 'Trails',
  barcode: 'Barcode',
  sprites: 'Sprites',
  halftone: 'Halftone',
  mosaic: 'Mosaic',
  leds: 'LED wall',
};
const GEN_VECTORS = {
  circuit: 'Circuit',
  rings: 'Rings',
  network: 'Network',
  weave: 'Weave',
  tiles: 'Shape tiles',
  polygons: 'Polygons',
  field: 'Vector field',
};
/* how a shape is folded; the order is the shaders' uMirror */
const GEN_MIRRORS = { off: 'Off', two: '2', four: '4', six: '6' };

Object.assign(GenShapes, {
  ITEMS: `
uniform vec4 uItems[48];
uniform float uCount;
float box(vec2 p, vec4 b){ vec2 d = abs(p - b.xy) - b.zw; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
`,
  /* squares and dots on a grid: rows() of them down the picture; dot(): one of a size (0–1) at f (0–1 each way) */
  GRID: `
float rows(){ return floor(mix(22., 96., uDensity)); }
float dot_(vec2 f, float size, float n){
  vec2 d = abs(f - .5) * 2.;
  float round_ = mix(max(d.x, d.y), length(d), .55 - .45 * smoothstep(.75, 1., size)), px = 2. * uPx * n;
  return smoothstep(0., .02, size) * (1. - smoothstep(size - px, size + px, round_));
}
`,
});

Object.assign(GenShapes.CODE, {
  /* blocks crawling along the axes, falling apart into dots behind them, with a red and a blue ghost either side */
  trails: [
    'ITEMS',
    'GRID',
    `
float passed(vec2 p){ // how fresh the track here is: 1 under a head, falling behind it
  float v = 0.;
  for (int i = 0; i < 48; i += 2) {
    if (float(i) >= uCount) break;
    vec4 s = uItems[i], w = uItems[i + 1]; // from, to; (age there, age here, half its width, how long it lasts)
    vec2 d = s.zw - s.xy;
    float len = max(length(d), 1e-3), u = dot(p - s.xy, d / len), side = abs(dot(p - s.xy, vec2(-d.y, d.x) / len));
    float on = step(side, w.z) * step(-w.z, u) * step(u, len + w.z), age = mix(w.x, w.y, clamp(u / len, 0., 1.)) + 1.6 * max(0., side / w.z - .5) * w.w;
    v = max(v, on * exp(-age / w.w));
  }
  return v;
}
vec3 shape(vec2 q, float t){
  float n = rows();
  vec2 g = q * n, c = floor(g), f = fract(g);
  float slot = floor(t * 7. + hash(c + uOwn) * 5.), h = hash(c * 1.3 + uOwn), tick = hash(c + slot * .37);
  // the edges fray along the rows
  vec2 at = c + .5 + vec2((hash(vec2(c.y, floor(t * 5.) + uOwn)) - .5) * 3., 0.);
  float gap = (1.5 + 3. * uAmount + 3. * uBass) * n / 60. + 1.;
  float mid = passed(at / n), up = passed((at - vec2(0., gap)) / n), down = passed((at + vec2(0., gap)) / n);
  float v = mid, k = .5, torn = noise(c * vec2(.21, .12) + vec2(uOwn, t * .9));
  // the ghosts come and go in patches, ragged along their far edge
  up *= smoothstep(.36, .5, torn) * step(hash(vec2(c.x, floor(t * 6.))) * .5, up);
  down *= smoothstep(.36, .5, 1. - torn) * step(hash(vec2(c.x + 7., floor(t * 6.))) * .5, down);
  if (up * .8 > mid + .04) { v = up * .85; k = 0.; }
  if (down * .8 > max(v, mid) + .04) { v = down * .85; k = 1.; }
  if (mid > .3 && torn > .66) k = 0.;
  if (mid > .3 && torn < .27) k = 1.;
  if (hash(c * .7 + slot) > .93) k = tick < .5 ? 0. : 1.;
  float size = v > .62 ? .96 : step(tick, v * 1.7 + .05) * (.12 + .9 * v);
  size = max(size, step(h, v * 5.) * min(.34, v * 1.4)); // the halftone it leaves
  // loose dots
  float speck = step(.965 - .03 * uHigh - .02 * uPulse, hash(c + floor(t * .8 + h * 9.) * 1.7));
  if (size < .2 && speck > 0.) { size = .3 + .5 * h; v = .75; k = tick < .6 ? .5 : tick < .8 ? 0. : 1.; }
  return vec3(1., k, dot_(f, size, n) * clamp(.35 + v * 1.1, 0., 1.));
}`,
  ],

  /* bands of bars scanning at their own speeds, cut again on the beats */
  barcode: [
    `
vec3 shape(vec2 q, float t){
  float y = q.y + .5, x = q.x, n = floor(mix(2., 11., uDensity));
  float band = floor(y * n), h = hash(vec2(band, uOwn + floor(uSeed / 4.)));
  if (h > .6) { band = band + floor(fract(y * n) * 4.) * .25 + .1; h = hash(vec2(band, uOwn)); } // some are split finer
  float way = h < .5 ? -1. : 1., pace = (.05 + .9 * h * h) * (.5 + uAmount);
  float scale = exp2(floor(3. + 5. * hash(vec2(band, uOwn + 2.))));
  float s = (x + way * t * pace) * scale, i = floor(s), f = fract(s);
  float bit = hash(vec2(i, band * 7.3 + uOwn)), wide = .15 + .85 * hash(vec2(i, band + 9.));
  float run = step(.35, hash(vec2(floor(i / 8.), band + 4. + uOwn)));
  float px = uPx * scale, on = step(.42 - .2 * uBass, bit) * run * (smoothstep(0., px, f) * (1. - smoothstep(wide - px, wide, f)));
  float edge = min(fract(y * n), 1. - fract(y * n)) / n;
  on *= smoothstep(.0, uPx, edge - .0015);
  float flash = uPulse * step(.8, hash(vec2(band, uSeed)));
  on = mix(on, 1. - on, step(.5, flash));
  // a reading head
  float head = fract(t * .11 + h) * 2.4 - 1.2;
  float line = 1. - smoothstep(.0, .002 + uPx, abs(x - head) - .001 - .004 * uHigh);
  return vec3(1., mix(h, 1., line), max(on * (.55 + .45 * bit), line * step(.7, h)));
}`,
  ],

  /* little creatures and signs, each a mirrored handful of pixels, some changing on every beat */
  sprites: [
    `
vec3 shape(vec2 q, float t){
  float n = floor(mix(3., 13., uDensity));
  vec2 g = (q + vec2(0., .5)) * n + vec2(.5 * step(.5, hash(vec2(uOwn, 3.))), 0.);
  g.x += (mod(floor(g.y), 2.) * 2. - 1.) * floor(t * 2. * uAmount) * .25;
  vec2 c = floor(g), big = floor(c / 2.);
  float size = 1.;
  if (hash(big + uOwn) > .8) { c = big + 91.; g = g * .5; size = 2.; } // some are twice as big
  float turn_ = floor(uTurns * hash(c + 5.) * .5), h = hash(c + uOwn + turn_ * .31), step_ = floor(t * 2. + h * 2.);
  vec2 f = fract(g) * 11. - 1., p = floor(f); // 9 × 9 and a margin
  if (p.x < 0. || p.y < 0. || p.x > 8. || p.y > 8.) return vec3(0.);
  vec2 m = vec2(min(p.x, 8. - p.x), p.y);
  float edge = length((p - 4.) / 5.2);
  float bit = step(edge * .85, hash(m * 1.7 + h * 57.));
  if (p.y < 2.) bit = step(.45, hash(m + h * 31. + mod(step_, 2.))); // it walks
  if (p.y == 5. && m.x == 2.) bit = step(.12, fract(t * .4 + h)) < .5 ? 1. : 0.; // it blinks
  float band = h < .4 ? uBass : h < .7 ? uMid : uHigh, jump = uPulse * step(.7, hash(c + uSeed));
  vec2 e = min(fract(f), 1. - fract(f));
  float soft = 11. * n * uPx / size, inside = smoothstep(.0, soft, min(e.x, e.y) - .04 * (1. - uWidth));
  return vec3(1., mix(h, hash(m + h), .25), bit * inside * clamp(.65 + .5 * band + jump, 0., 1.));
}`,
  ],

  /* dots on a turned screen, their size a field that ripples out from the beat */
  halftone: [
    `
vec3 shape(vec2 q, float t){
  float n = mix(18., 80., uDensity);
  mat2 r = turn(.45);
  vec2 g = q * r * n, c = floor(g) + .5, f = g - c, p = c / n * turn(-.45);
  vec2 a = .42 * vec2(sin(t * CYC(.31) + uOwn), cos(t * CYC(.23))), b = .4 * vec2(cos(t * CYC(.19) + 2.), sin(t * CYC(.37) + uOwn));
  float d = length(p - a), e = length(p - b);
  float v = .5 + .5 * sin(d * 16. - t * CYC(1.6)) * cos(e * (9. + 6. * uAmount) + t * CYC(1.));
  v = mix(v, noise(p * 3. + WAY(.2, .2) + uOwn), .35) * (.55 + .6 * uBass);
  v += uPulse * .7 * exp(-pow((length(p) - .9 * (1. - uPulse)) * 5., 2.));
  float radius = .68 * sqrt(clamp(v, 0., 1.)), px = uPx * n;
  return vec3(1., clamp(v * .8 + .3 * (p.y + .2), 0., 1.), 1. - smoothstep(radius - px, radius + px, length(f)));
}`,
  ],

  /* squares split into four, and four again, each with something in it */
  mosaic: [
    `
vec3 shape(vec2 q, float t){
  float size = .5, deep = 1. + 4. * uDensity;
  vec2 g = q / size, c = floor(g);
  float h = 0.;
  for (int i = 0; i < 5; i++) {
    float when = floor(t * .35 + hash(c + uOwn) * 7. + .5 * uTurns * step(.8, hash(c + uOwn + 1.)));
    h = hash(c * 1.9 + when * 3.3 + uOwn);
    if (float(i) >= deep || h > .58 + .08 * uBass) break;
    size *= .5; g = q / size; c = floor(g) + float(i + 1) * 37.;
    h = hash(c + when + uOwn);
  }
  vec2 f = fract(g);
  float px = uPx / size, kind = hash(vec2(h, 3.) * 9.7), way = floor(hash(vec2(h, 5.) * 7.1) * 4.), on;
  if (way > 2.5) f = vec2(1. - f.y, f.x); else if (way > 1.5) f = 1. - f; else if (way > .5) f = vec2(f.y, 1. - f.x);
  float bar = 1. + floor(h * 4.) * 2.;
  if (kind < .2) on = 1.;
  else if (kind < .36) on = 1. - smoothstep(1. - px, 1. + px, length(f));
  else if (kind < .5) on = smoothstep(-px, px, f.x - f.y);
  else if (kind < .66) on = smoothstep(-px, px, (abs(fract(f.x * bar) - .5) - .25) / bar);
  else if (kind < .78) on = 1. - smoothstep(.36 - px, .36 + px, length(f - .5));
  else if (kind < .88) on = step(.5, fract((floor(f.x * 4.) + floor(f.y * 4.)) * .5 + .25));
  else on = 0.;
  vec2 e = min(fract(g), 1. - fract(g));
  on *= smoothstep(0., px, min(e.x, e.y) - .004 / size * uWidth * 2.);
  float band = h < .5 ? uBass : uMid;
  return vec3(1., fract(h * 7.), on * clamp(.35 + .5 * hash(vec2(h, 8.)) + .5 * band * uAmount + uPulse * step(.8, hash(c + uSeed)), 0., 1.));
}`,
  ],

  /* columns of lamps: the sound's level across, with caps that fall slowly, over a wall that glimmers */
  leds: [
    'GRID',
    `
vec3 shape(vec2 q, float t){
  float n = floor(rows() * .7), half_ = .5 * uDim.x / min(uDim.x, uDim.y);
  vec2 g = q * n, c = floor(g), f = fract(g);
  float x = abs(c.x + .5) / n / half_;
  float band = x < .3 ? mix(uBass, uMid, x / .3 * .5) : x < .65 ? uMid : mix(uMid, uHigh, .7);
  float sway = noise(vec2(x * 9. + uOwn, t * 2.6)), fast = hash(vec2(abs(c.x + .5), floor(t * 14.)));
  float level = (.1 + .9 * band) * (.3 + .7 * sway) * (.75 + .35 * fast) * (.4 + .9 * uAmount) + .12 * uPulse;
  float y = abs(c.y + .5) / n * 2., cap = clamp(level + .06 + .1 * noise(vec2(x * 9., t * .7)), 0., .97);
  float on = step(y, level), top = step(abs(y - cap), 1.1 / n);
  float glim = smoothstep(.55, 1., noise(c * .13 + vec2(t * .4, uOwn))) * .28;
  float v = max(max(on * (.55 + .45 * y / max(level, .01)), top), glim);
  return vec3(1., clamp(max(y, top), 0., 1.), v * dot_(f, .55 + .35 * uWidth + .1 * on, n));
}`,
  ],

  /* ── Vectors ── */

  /* boxes sliding on a hidden grid, mirrored both ways; where they overlap only the outside shines */
  circuit: [
    'ITEMS',
    `
vec3 shape(vec2 q, float t){
  q = abs(q);
  float all = 9., faint = 0., k = 0., near = 9., fill = 0., own = 0., reach = glowing();
  for (int i = 0; i < 48; i++) {
    if (float(i) >= uCount) break;
    float id = floor(float(i) / 2.), echo = mod(float(i), 2.), d = box(q, uItems[i]);
    if (echo < .5) {
      if (abs(d) < near) { near = abs(d); k = hash(vec2(id, uOwn)); }
      all = min(all, d);
      if (d < 0. && hash(vec2(id, uSeed)) > .86) { fill = uPulse * .3 + .08; own = hash(vec2(id, uOwn)); }
    }
    if (abs(d) < reach) faint = max(faint, stroke(abs(d)) * (echo < .5 ? .2 + .25 * uMid : .16));
  }
  float s = max(stroke(abs(all)) * (.75 + .25 * uBass), faint);
  if (fill > s) k = own;
  float hot = step(.8, k); // a few in the far colour
  return vec3(1., mix(fract(t * .02 + k * .3 + .25 * length(q)), 1., hot), max(s, fill));
}`,
  ],

  /* rings of arcs, dashes and ticks, each turning its own way, and a hand sweeping round */
  rings: [
    `
vec3 shape(vec2 q, float t){
  float r = length(q), a = atan(q.y, q.x) / (2. * PI), n = floor(mix(6., 26., uDensity)), step_ = .47 / n;
  float i = floor(r / step_), s = 0., k = 0.;
  for (int j = 0; j < 2; j++) {
    float ring = i + float(j) + 1.;
    float h = hash(vec2(ring, uOwn)), h2 = hash(vec2(ring, uOwn + 4.)), kick = hash(vec2(ring, uSeed));
    float spin = a + t * LAP((h - .5) * .25 * (.3 + uAmount * 1.4)) + h2 + .04 * uPulse * step(.6, kick);
    float turn_ = fract(spin), d = abs(r - ring * step_), px = uPx / max(r, .02) / (2. * PI);
    float marks = 6. * floor(1. + 11. * h2), on, thick_ = 0.;
    if (h < .3) on = smoothstep(px, -px, turn_ - (.2 + .7 * h2)) * smoothstep(-px, px, turn_);             // an arc
    else if (h < .5) on = smoothstep(px * marks, -px * marks, abs(fract(turn_ * marks) - .5) - .3);         // dashes
    else if (h < .75) { on = smoothstep(px * marks, -px * marks, abs(fract(turn_ * marks) - .5) - .06); thick_ = step_ * .32; } // ticks
    else if (h < .88) { on = smoothstep(px, -px, abs(turn_ - .5) - .04 - .1 * uBass); thick_ = step_ * .4; } // a block
    else on = 1.;
    float one = stroke(max(0., d - thick_)) * on * (.5 + .5 * (h < .4 ? uBass : h < .7 ? uMid : uHigh) + .5 * uPulse * step(.6, kick));
    if (one > s && ring <= n) { s = one; k = h2; }
  }
  float hand = fract(a - t * LAP(.07)), sweep = exp(-hand * 14.) * .3 * step(r, .47) * (.4 + uAmount);
  float cross_ = stroke(min(abs(q.x), abs(q.y))) * .22 * step(r, .49);
  return vec3(1., k, clamp(max(max(s, sweep), cross_), 0., 1.));
}`,
  ],

  /* points adrift, joined to those near them */
  network: [
    'ITEMS',
    `
vec3 shape(vec2 q, float t){
  float s = 0., k = 0., reach = glowing() + .04; // (a knot's corner is .037 from its line)
  for (int i = 0; i < 48; i++) {
    if (float(i) >= uCount) break;
    vec4 l = uItems[i];
    vec2 d = l.zw - l.xy;
    float len = max(length(d), 1e-3), u = clamp(dot(q - l.xy, d) / (len * len), 0., 1.);
    float far = length(q - l.xy - d * u);
    if (far < reach) {
      float h = hash(vec2(float(i), uOwn)), fade = clamp(1.35 - len / .42, .12, 1.);
      float one = stroke(far) * fade * (.55 + .45 * uMid);
      float run = fract(t * LAP(.5) + h), bead = length(q - l.xy - d * run); // something travelling along it
      one = max(one, 1. - smoothstep(.0035 + .004 * uHigh, .0035 + .004 * uHigh + uPx * 1.5, bead));
      float knot = .006 + .012 * uBass * uAmount + .008 * uPulse * step(.6, hash(vec2(float(i), uSeed)));
      vec2 e = abs(q - l.xy);
      one = max(one, 1. - smoothstep(0., uPx * 1.5, abs(max(e.x, e.y) - knot) - thick()));
      if (one > s) { s = one; k = mix(h, len / .42, .5); }
    }
  }
  return vec3(1., clamp(k, 0., 1.), s);
}`,
  ],

  /* ribbons of lines over and under each other: tiles of two arcs, some turning on a beat */
  weave: [
    `
vec3 shape(vec2 q, float t){
  float n = mix(2.5, 9., uDensity);
  vec2 g = q * turn(.785 * step(.5, hash(vec2(uOwn, 8.)))) * n + vec2(t * .12, uOwn), c = floor(g), f = fract(g) - .5;
  float when = t * .4 + hash(c + uOwn) * 9., w = clamp((fract(when) - .82) / .18, 0., 1.);
  float side = floor(hash(c + floor(when)) * 4.), next = floor(hash(c + floor(when) + 1.) * 4.);
  f *= turn(PI * .5 * mix(side, next, w * w * (3. - 2. * w)));
  float lanes = 1. + floor(4. * uAmount), s = 0., k = 0.;
  for (int i = 0; i < 2; i++) {
    vec2 p = i == 0 ? f + .5 : f - .5;
    float d = length(p), from = d - .5, lane = (from / .32 + .5) * lanes;
    if (abs(from) < .17) {
      float one = stroke(abs(fract(lane) - .5) / lanes * .32 / n);
      if (one >= s) { s = one; k = (floor(lane) + .5) / lanes; }
      float run = fract(atan(p.y, p.x) / PI * 2. + t * (.4 + .3 * floor(lane)));
      s *= .5 + .5 * smoothstep(.75 - .5 * uBass, 1., run) + .3 * uPulse;
    }
  }
  return vec3(1., k, clamp(s, 0., 1.));
}`,
  ],

  /* a poster of circles, quarters, triangles and stripes that turn on the beat */
  tiles: [
    `
vec3 shape(vec2 q, float t){
  float n = floor(mix(2., 9., uDensity));
  vec2 g = q * n + .5 * mod(n, 2.), c = floor(g), f = fract(g) - .5;
  float h = hash(c + uOwn), beat_ = floor(t * .5 + h * 4.), e = clamp(fract(t * .5 + h * 4.) * 3.5, 0., 1.);
  float a = floor(hash(c + beat_) * 4.), b = floor(hash(c + beat_ - 1.) * 4.);
  e = 1. - pow(1. - e, 3.);
  f *= turn(PI * .5 * mix(b, a, e)) ;
  float band = h < .35 ? uBass : h < .7 ? uMid : uHigh, size = .46 * (1. - .35 * uAmount * (1. - band)), px = uPx * n;
  float kind = floor(hash(c * 1.7 + uOwn + floor(uSeed / 8.)) * 8.), d;
  if (kind < 1.) d = length(f) - size;
  else if (kind < 2.) d = max(length(f + size) - 2. * size, max(abs(f.x), abs(f.y)) - size);
  else if (kind < 3.) d = max(max(f.x, f.y) - size, -f.x - f.y);
  else if (kind < 4.) d = max(max(abs(f.x), abs(f.y)) - size, abs(fract(f.x * 5. + .5) - .5) / 5. - .055);
  else if (kind < 5.) d = abs(length(f) - size * .72) - size * .28;
  else if (kind < 6.) d = min(max(abs(f.x) - size * .3, abs(f.y) - size), max(abs(f.y) - size * .3, abs(f.x) - size));
  else if (kind < 7.) d = max(length(f) - size, f.y);
  else d = length(f) - size * .25;
  float solid = 1. - smoothstep(-px, px, d), outline = stroke(abs(d) / n);
  float drawn_ = step(.62, hash(c + uOwn + 6.));
  return vec3(1., fract(h * 5.), clamp(mix(solid, outline, drawn_) * (.6 + .4 * band + .4 * uPulse * step(.7, hash(c + uSeed))), 0., 1.));
}`,
  ],

  /* polygons inside one another, each turned a little more */
  polygons: [
    `
float side(vec2 q, float n){ // how far out, measured in polygons of n sides
  float a = atan(q.y, q.x), w = 2. * PI / n;
  return cos(floor(.5 + a / w) * w - a) * length(q);
}
vec3 shape(vec2 q, float t){
  float count = floor(mix(8., 40., uDensity)), s = 0., k = 0.;
  float form = t * (LAP(.024) * 5.) + hash(vec2(uOwn, 1.)) * 5., n = 3. + floor(mod(form, 5.)), next = 3. + floor(mod(form + 1., 5.));
  float w = smoothstep(.8, 1., fract(form)), r = length(q);
  for (int i = 0; i < 40; i++) {
    float f = (float(i) + fract(t * LAP(.25))) / count;
    if (f > 1.) break;
    float at = .56 * f * f + .01;
    if (r >= at * .9 && r <= at * 2.1) { // (none of it is anywhere else)
      vec2 p = q * turn((1. - f) * (1. + 4. * uAmount) * sin(t * CYC(.21) + uOwn) + t * CYC(.1) + .3 * uPulse * f);
      float d = abs(mix(side(p, n), side(p, next), w) - at * (1. + .12 * uBass * sin(f * 9. - t * CYC(3.))));
      float one = stroke(d) * smoothstep(0., .15, f) * (1. - smoothstep(.85, 1., f));
      if (one > s) { s = one; k = f; }
    }
  }
  return vec3(1., k, s);
}`,
  ],

  /* a field of little needles, all pointing where the current goes */
  field: [
    `
vec3 shape(vec2 q, float t){
  float n = floor(mix(12., 46., uDensity));
  vec2 g = q * n, c = floor(g) + .5, f = g - c, p = c / n;
  float turn_ = noise(p * 2.2 + vec2(0., uOwn) + WAY(.14, 0.)) * 2. + noise(p * 5. + WAY(-.1, -.1)) * uAmount;
  vec2 eye = .35 * vec2(sin(t * CYC(.33) + uOwn), cos(t * CYC(.27))), away = p - eye;
  float pull = exp(-dot(away, away) * (14. - 8. * uBass));
  float a = mix(turn_ * 2. * PI, atan(away.y, away.x) + .5 * PI, pull);
  f *= turn(-a);
  float force = clamp(.25 + .6 * noise(p * 3. + WAY(-.3, -.3)) + .6 * pull * uBass + .3 * uPulse * step(.75, hash(c + uSeed)), 0., 1.);
  float len = .44 * force + .04, x = clamp(f.x, -len, len), d = length(f - vec2(x, 0.)) / n;
  float tip = length(f - vec2(len, 0.)) / n - .09 / n * (1. + uHigh);
  float s = max(stroke(d) * (.4 + .6 * smoothstep(-len, len, f.x)), 1. - smoothstep(0., uPx * 1.3, tip));
  return vec3(1., clamp(mix(fract(turn_ * .5), 1., pull), 0., 1.), s * (.35 + .65 * force));
}`,
  ],
});

const GenArt = {
  /* a number 0–1 for `n`, `m` and a salt of the recipe's or cell's `own` */
  hash(own, n, m = 0) {
    return seededRandom((own * 7919 + Math.floor(n) * 104729 + m * 1299709) >>> 0)();
  },
  ease(x) {
    return x * x * x * (x * (x * 6 - 15) + 10);
  },

  /* what a shape is made of now: name → (gen, state, half: [half its width, half its height]) → vec4s, 48 at most */
  ITEMS: {
    trails(gen, state, [hw, hh]) {
      const t = state.uFreeze || state.uTime;
      const own = state.uOwn;
      const out = [];
      const hash = (n, m) => GenArt.hash(own, n + 5000, m);
      for (let i = 0; i < 6; i++) {
        const long = 1.1 + 1.5 * hash(i, 1); // seconds a stretch takes
        const phase = t / long + 40 * hash(i, 2);
        const n = Math.floor(phase);
        const across = hash(i, 3) < 0.5 ? 0 : 1;
        // it crawls along x, then y, then x…: every other stretch keeps the coordinate it came to
        const at = (k, axis) => {
          const turn = (k & 1) === (axis ^ across) ? k : k - 1;
          return (hash(i * 97 + turn, 4 + axis) * 2 - 1) * (axis ? hh : hw) * 0.92;
        };
        const width = (0.018 + 0.045 * hash(i, 7)) * (0.8 + 0.5 * state.uBass);
        const lasts = 0.6 + 1.5 * hash(i, 8);
        for (let back = 0; back < 4; back++) {
          const k = n - back;
          const from = [at(k, 0), at(k, 1)];
          const to = [at(k + 1, 0), at(k + 1, 1)];
          const done = back ? 1 : phase - n;
          const head = from.map((v, a) => v + (to[a] - v) * done);
          const there = (phase - k) * long;
          out.push([...from, ...head], [there, Math.max(0, there - long), width, lasts]);
        }
      }
      return out;
    },

    /* boxes of a few sizes on a grid, in one quarter; every so often one slides somewhere else. Two each: now, and
       a moment ago */
    circuit(gen, state, [hw, hh]) {
      const t = state.uFreeze || state.uTime;
      const own = state.uOwn;
      const unit = 0.09 - 0.035 * gen.density;
      const cols = Math.ceil(hw / unit);
      const rows = Math.ceil(hh / unit);
      const hash = (n, m) => GenArt.hash(own, n, m);
      const sizes = [
        [1, 1],
        [1, 1],
        [1, 1],
        [2, 1],
        [1, 2],
        [4, 1],
        [2, 3],
        [3, 2],
        [7, 1],
        [1, 4],
      ];
      const place = (i, k) => {
        const id = i * 131 + k;
        const [w, h] = sizes[Math.floor(hash(i + 900 + 7 * Math.floor(k / 5), 1) * sizes.length)];
        const middle = i < 5; // the spine down the middle, and the bar across it
        const x = middle ? Math.floor(hash(id, 2) * 3) / 2 : Math.floor(hash(id, 3) ** 1.4 * cols);
        const y = i % 5 === 4 ? 0 : Math.floor(hash(id, 4) * rows * (x > cols * 0.6 ? 1 : 0.8));
        const far = x > cols * 0.6 && w > 1 ? 2 : 1; // long ones further out
        return [x * unit, y * unit, (w * far * unit) / 2, (h * unit) / 2];
      };
      const at = (i, time) => {
        const phase = time * (0.35 + 0.5 * hash(i, 6)) * (0.4 + gen.amount) + 9 * hash(i, 7);
        const n = Math.floor(phase);
        const k = GenArt.ease(clamp((phase - n - 0.45) / 0.55, 0, 1));
        const from = place(i, n);
        const to = place(i, n + 1);
        // along one way first, then the other
        const [first, then] = [clamp(k * 2, 0, 1), clamp(k * 2 - 1, 0, 1)];
        return from.map((v, axis) => v + (to[axis] - v) * (axis === 0 ? first : axis === 1 ? then : k));
      };
      const out = [];
      for (let i = 0; i < 24; i++)
        for (let echo = 0; echo < 2; echo++) out.push(at(i, t - echo * (0.06 + 0.06 * state.uBass)));
      return out;
    },

    network(gen, state, [hw, hh]) {
      const t = state.uFreeze || state.uTime;
      const own = state.uOwn;
      const count = Math.round(10 + 16 * gen.density);
      const points = [];
      for (let i = 0; i < count; i++) {
        const h = (m) => GenArt.hash(own, i + 300, m);
        const sway = 0.05 + 0.16 * gen.amount;
        points.push([
          (h(1) * 2 - 1) * hw * 0.92 +
            sway * Math.sin(t * GenLoop.turns(0.2 + 0.4 * h(2), state.uLoop) + 6 * h(3)),
          (h(4) * 2 - 1) * hh * 0.9 +
            sway * Math.cos(t * GenLoop.turns(0.2 + 0.4 * h(5), state.uLoop) + 6 * h(6)),
        ]);
      }
      const lines = [];
      for (let i = 0; i < count; i++)
        for (let j = i + 1; j < count; j++) {
          const far = Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]);
          lines.push([far, i, j]);
        }
      // the shortest ones, in an order that doesn't change as lengths do (each keeps its colour while it's there)
      const most = lines.sort((a, b) => a[0] - b[0]).slice(0, 48);
      return most.sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(([, i, j]) => [...points[i], ...points[j]]);
    },
  },

  /* uItems for a shape that has them, for a w × h picture */
  bind(gl, u, name, gen, state, w, h) {
    if (!u.uItems) return;
    const short = Math.min(w, h);
    const items = this.ITEMS[name.split('~')[0]](gen, state, [w / short / 2, h / short / 2]).slice(0, 48);
    const flat = new Float32Array(48 * 4);
    items.forEach((item, i) => flat.set(item, i * 4));
    gl.uniform4fv(u.uItems, flat);
    gl.uniform1f(u.uCount, items.length);
  },
};
