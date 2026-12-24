/* genbioshaders.js: the shaders of the live sources' Biology style (genbio.js).
 *
 * Defines: nothing of its own; adds to GenShapes (the shared pieces SCOPE, BODIES, CELLS) and GenShapes.CODE
 *
 * Each specimen is one function, Bit bit(vec2 q, float t): what is at a place. SCOPE turns that into light the four
 * ways of gen.scope: glowing outlines and insides on black, an electron microscope's relief (the slope of `high`, bright
 * along the edges), stained tissue on a slide, or lines only. The electron one asks for three places a pixel, so
 * `bit` must stay cheap. Pollen is marched in 3D instead. Uniforms besides those of genshapes.js: uSteps (steps
 * gone by), uSwell, uStir, uFlash and uFlashed (which hit), uClose (how close: 1 as usual).
 */
'use strict';

Object.assign(GenShapes, {
  STEEP: '\n#define STEEP\n', // ahead of SCOPE: d can be far off though the outline is near
  SCOPE: `
uniform float uScope, uSteps, uSwell, uStir, uFlash, uFlashed, uClose;
struct Bit {
  float d;     // how far outside the outline (inside: below 0)
  float high;  // how high it stands, for the electron microscope
  float in_;   // what is inside: 0-1
  float thin;  // how far a thin line of its own is (a tail, a fibre)
  float k;     // place on the palette
  float lit;   // how brightly it shows
};
Bit bit(vec2 q, float t);
float inside(float d){ return 1. - smoothstep(-uPx, uPx, d); }
vec3 shape(vec2 q, float t){
  Bit b = bit(q, t);
  float fill = inside(b.d), line = stroke(abs(b.d)), thin_ = stroke(b.thin), k = clamp(b.k + .45 * b.in_ * fill, 0., 1.);
  if (uScope < .5) {
    float deep = fill * (.1 + .16 * exp(min(b.d, 0.) * 40.));
    return vec3(1., k, clamp((max(max(line * .9, thin_ * .75), deep) + .85 * b.in_ * fill) * b.lit, 0., 1.));
  }
  if (uScope < 1.5) {
    float e = max(.0022, uPx);
    Bit x = b, y = b;
    // it slopes only where it is: well outside there's nothing more to ask (STEEP: d isn't quite a distance there)
#ifndef STEEP
    if (b.d < .02 + 2. * (uPx + e))
#endif
    { x = bit(q + vec2(e, 0.), t); y = bit(q + vec2(0., e), t); }
    // the plate it lies on is not quite smooth either
    float grit = .0035 * noise(q * 60.), high = b.high * fill;
    vec2 g = vec2(x.high * inside(x.d) - high + .0035 * noise((q + vec2(e, 0.)) * 60.) - grit,
                  y.high * inside(y.d) - high + .0035 * noise((q + vec2(0., e)) * 60.) - grit) / e;
    vec3 n = normalize(vec3(-g, 1.));
    float light = .1 + .5 * max(dot(n, normalize(vec3(-.55, .65, .55))), 0.) + .75 * pow(1. - n.z, 1.4);
    light *= mix(.38 - .26 * exp(-max(b.d, 0.) * 45.), 1., fill); // darker close to what stands on it
    light = max(light, thin_ * .55) * mix(1., b.lit, .75 * fill) + .12 * b.in_ * fill;
    light += (hash(gl_FragCoord.xy + floor(uTime * 12.)) - .5) * .07; // the picture's own noise
    float across = fract(q.y * .5 - uTime * .12); // the beam coming down
    light += .05 * exp(-across * 30.);
    return vec3(clamp(light * (1. + .25 * uGlow), 0., 1.), k * max(fill, thin_), 1.);
  }
  if (uScope < 2.5) {
    float tint = fill * (.34 + .2 * noise(q * 26. + b.k * 40.)), dark = max(max(line * .8, thin_ * .7), b.in_ * fill);
    return vec3(1., clamp(b.k * .35 + .75 * dark, 0., 1.), clamp(max(tint, dark) * b.lit, 0., 1.));
  }
  float rim = b.in_ * fill;
  return vec3(1., k, clamp(max(max(line, thin_ * .8), smoothstep(.25, .5, rim) * (1. - smoothstep(.5, .8, rim)) * .7) * b.lit, 0., 1.));
}
`,

  /* a list of things, and which of them reach into this tile (GenBio.bindBodies) */
  BODIES: `
uniform sampler2D uBodies, uTiles;
uniform float uTile;
vec4 row(float id, float n){ return LOOK(uBodies, vec2((id + .5) / 256., (n + .5) / 4.)); }
// four of them, the first or second lot
vec4 near_(vec2 q, float lot){
  vec2 c = floor(q / uTile + 16.);
  vec4 ids = LOOK(uTiles, vec2((c.x * 2. + lot + .5) / 64., (c.y + .5) / 32.));
  return min(c.x, c.y) < 0. || max(c.x, c.y) > 31. ? vec4(-1.) : ids;
}
Bit body(vec2 p, vec2 q, vec4 b, vec4 c, float t); // p: from its middle, along its own axis
Bit bit(vec2 q, float t){
  Bit best = Bit(9., 0., 0., 9., 0., 1.);
  float top = -1.;
  for (int lot = 0; lot < 2; lot++) {
    vec4 ids = near_(q, float(lot));
    for (int i = 0; i < 4; i++) {
      float id = ids.x;
      ids = ids.yzwx;
      if (id < 0.) break; // (none after it either)
      vec4 a = row(id, 0.);
      vec2 p = q - a.xy;
      Bit one = body(vec2(dot(p, a.zw), dot(p, vec2(-a.w, a.z))), q, row(id, 1.), row(id, 2.), t);
      float thin_ = min(best.thin, one.thin);
#ifdef STACKED
      // the later ones lie on top
      if (one.d < 0. ? id > top : (top < 0. && one.d < best.d)) { best = one; if (one.d < 0.) top = id; }
#else
      if (one.d < best.d) best = one;
#endif
      best.thin = thin_;
    }
  }
  return best;
}
// a rod of half its straight part h and half its width r, w of the way to being two
float rod(vec2 p, float h, float r, float w){
  float one = length(vec2(max(abs(p.x) - h, 0.), p.y)) - r;
  if (w <= 0.) return one;
  float half_ = max((h - r) * .5, 0.);
  return mix(one, length(vec2(max(abs(abs(p.x) - half_ - r) - half_, 0.), p.y)) - r, w);
}
float dome(float d, float r){ return sqrt(max(0., 1. - pow(1. + min(d, 0.) / r, 2.))) * r; }
`,

  /* cells packed wall to wall */
  CELLS: `
vec2 two(vec2 c){ return vec2(hash(c + uOwn), hash(c * 1.31 + 7.7 + uOwn)); }
vec2 gCell, gFrom, gOut; // the cell a place is in, where it is from that cell's middle, the way to the nearest wall
float gBrick; // 1: every other row half a cell along
vec2 middle(vec2 c, vec2 o, vec2 f, vec2 size, float loose){
  return (o + .5 + (two(c + o) - .5) * loose - f + vec2(.5 * gBrick * mod(c.y + o.y, 2.), 0.)) * size;
}
// how far the wall is: tiles of a size, their middles moved about by loose (0-1)
float tissue(vec2 q, vec2 size, float loose){
  vec2 g = q / size, c = floor(g), f = g - c, r1 = vec2(9.), own = vec2(0.);
  float d1 = 81., wall_ = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y)), r = middle(c, o, f, size, loose);
    float d = dot(r, r);
    if (d < d1) { d1 = d; r1 = r; own = o; }
  }
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = own + vec2(float(x), float(y)), r = middle(c, o, f, size, loose), way = r - r1;
    bool self = x == 0 && y == 0;
    way = normalize(self ? vec2(1.) : way);
    float d = self ? 9. : dot(.5 * (r1 + r), way);
    if (d < wall_) { wall_ = d; gOut = way; }
  }
  gCell = c + own;
  gFrom = -r1;
  return wall_;
}
// some light up on each hit
float flashed(vec2 c){ return uFlash * step(.72, hash(c * 1.7 + uFlashed)); }
`,
});

Object.assign(GenShapes.CODE, {
  bacteria: [
    'SCOPE',
    'BODIES',
    `
Bit body(vec2 p, vec2 q, vec4 b, vec4 c, float t){
  float h = b.x, r = b.y, d = rod(p, h, r, b.z);
  // its DNA: one tangle that draws out into two
  float apart = (h + r) * .5 * smoothstep(.1, .75, c.y), lump = .35 + .5 * noise(p / r * 2.6 + c.x * 90. + t * .4);
  vec2 n = vec2(abs(p.x) - apart, p.y) / vec2(.3 * h + .32 * r, r * .52);
  float in_ = (1. - smoothstep(.35, 1., length(n))) * lump * 1.3;
  in_ = max(in_, b.z * (1. - smoothstep(.0, r * .16 + uPx, abs(p.x))) * .8); // the wall across
  float skin = .05 * r * noise(p / r * 5. + c.x * 50.);
  return Bit(d, dome(d, r) + skin, clamp(in_ + c.w * .8, 0., 1.), 9., c.x * .6, b.w * (.85 + .15 * c.x + c.w));
}`,
  ],

  mitosis: [
    'SCOPE',
    'BODIES',
    `
Bit body(vec2 p, vec2 q, vec4 b, vec4 c, float t){
  float h = b.x, r = b.y, age = c.y, a = atan(p.y, p.x);
  float wob = r * .035 * (sin(a * 3. + t * .7 + c.x * 9.) + sin(a * 5. - t * .5)) * (1. - b.z);
  float d = rod(p, h, r, b.z) + wob, rough = noise(p / r * 7. + c.x * 60. + t * .1);
  // a nucleus, then threads, lined up in the middle, pulled to both ends, two nuclei
  float apart = (h + r) * .5 + .12 * r, pull = smoothstep(.66, .84, age) * apart, line_ = smoothstep(.42, .56, age);
  float late = smoothstep(.84, .97, age), quiet = max(1. - smoothstep(.4, .47, age), late);
  vec2 m = vec2(abs(p.x) - pull, p.y);
  if (pull <= 0.) m.x = p.x;
  float nr = r * mix(.46, .4, late), nuc = length(m) - nr;
  float ring = 1. - smoothstep(r * .02, r * .05 + uPx, abs(nuc));
  float knot = 1. - smoothstep(r * .07, r * .1 + uPx, length(m - r * vec2(.13, .1)));
  float round_ = inside(nuc) * (.3 + .35 * rough) + .5 * ring + .5 * knot;
  // the threads: short sticks standing across the way they'll be pulled
  float wide = mix(.42, .13, line_) * r, tall = mix(.42, .55, line_) * r;
  vec2 g = vec2(m.x + .25 * r * smoothstep(.0, 1., pull / apart) * pow(m.y / tall, 2.), m.y); // bent as they're dragged
  float stick = abs(fract(g.y / r * 6. + .5 * sin(g.x / r * 9. + c.x * 20.) * (1. - line_)) - .5);
  float threads = (1. - smoothstep(.85, 1.05, length(g / vec2(wide, tall)))) * smoothstep(.12, .3, stick);
  float in_ = max(round_ * quiet, threads * (1. - quiet) * 1.1);
  // fibres between the poles
  float pole = apart + .25 * r, env = .62 * r * (1. - p.x * p.x / (pole * pole)), on = smoothstep(.42, .55, age) * (1. - smoothstep(.86, .95, age));
  float fibre = env > 0. && on > 0. ? abs(fract(p.y / env * 3. + .5) - .5) / 3. * env + (1. - on) * r + step(env, abs(p.y)) : 9.;
  float high = dome(d, r) * .75 + (nuc < 0. ? .1 * r * quiet : 0.) + .035 * r * rough;
  return Bit(d, high, clamp(in_ + c.w * .5, 0., 1.), d < 0. ? fibre : 9., c.x * .45, b.w * (.9 + c.w));
}`,
  ],

  swimmers: [
    'SCOPE',
    'BODIES',
    `
Bit body(vec2 p, vec2 q, vec4 b, vec4 c, float t){
  float h = b.x, r = b.y, d = rod(p, h, r, 0.), tail = 9., back = -h - r - p.x, long_ = r * 13.;
  if (back > -r && back < long_) { // up to three tails, screwing round behind it
    float u = max(back, 0.) / long_, fade = smoothstep(1., .75, u);
    for (int i = 0; i < 3; i++) {
      float f = float(i);
      bool none = f > 0. && hash(vec2(c.x * 50., f)) < .45;
      float way = u * 13. - t * (9. + 5. * c.y) * c.z + f * 2.1, a = r * (1.5 - .35 * f) * min(1., u * 4.) * c.z;
      float slope = a * cos(way) * 13. / long_;
      tail = min(tail, none ? 9. : abs(p.y - a * sin(way) - (f - 1.) * step(.5, f) * r * u * 2.) / sqrt(1. + slope * slope) + (1. - fade) * .02);
    }
  }
  float in_ = (1. - smoothstep(.2, 1., length(p / vec2(h + r * .4, r * .7)))) * (.45 + .3 * c.x) + c.w;
  return Bit(d, dome(d, r), clamp(in_, 0., 1.), tail, c.x * .7, b.w * (1. + c.w));
}`,
  ],

  blood: [
    `
#define STACKED
`,
    'SCOPE',
    'BODIES',
    `
Bit body(vec2 p, vec2 q, vec4 b, vec4 c, float t){
  float r = b.y;
  if (c.z > .5) { // a white one: a rough ball
    float rough = noise(p / r * 6. + t * .3), e = length(p) - r * (.93 + .1 * rough);
    return Bit(e, dome(e, r) * .9 + .1 * r * noise(p / r * 11.), .35 * inside(length(p - r * .15) - r * .5) + c.w * .4, 9., .95, b.w * (1.1 + c.w));
  }
  vec2 s = vec2(r, r * max(c.y, .26)), u = p / s;
  float k0 = length(u), k1 = length(p / (s * s)), d = k0 * (k0 - 1.) / max(k1, 1e-3), w = min(k0, 1.);
  // thick round the rim, thin in the middle
  float high = r * .62 * sqrt(max(0., 1. - w * w)) * (.42 + 1.5 * w * w), dip = 1. - smoothstep(.25, .7, k0);
  return Bit(d, high, clamp((1. - dip) * .3 * inside(d) + c.w * .4, 0., 1.), 9., .12 + .3 * c.x, b.w * (.95 + c.w));
}`,
  ],

  petri: [
    'SCOPE',
    `
uniform vec3 uDish; // the middle of one, how far to the next, half its width
#define bit colony
`,
    'BODIES',
    `
#undef bit
Bit body(vec2 p, vec2 q, vec4 b, vec4 c, float t){
  float r = b.y, a = atan(p.y, p.x), far = length(p), kind = c.z;
  // smooth, lobed or feathered at the edge
  float lobes = 5. + floor(c.x * 9.), edge = r * (.03 + .1 * step(.55, kind)) * sin(a * lobes + c.x * 9.) * smoothstep(.0, .03, r);
  if (kind > .8) edge += r * .16 * (noise(vec2(a * 9., c.x * 40.)) - .5);
  float d = (far - r - edge) * .9, w = clamp(far / r, 0., 1.), young = smoothstep(.85, 1., w);
  // rings, one for each step it grew, or folds, or a plain dome with a shine
  float rings = .5 + .5 * cos((w * c.y * .9 - .2) * 2. * PI), folds = pow(.5 + .5 * sin(a * (lobes * 2. + 3.) + 3. * noise(p * 40.)), 2.) * smoothstep(.2, .6, w);
  float in_ = kind < .4 ? rings * .5 : kind < .7 ? folds * .55 : .35 * (1. - w) + .25 * step(length(p / r - vec2(-.3, .35)), .16);
  float high = r * .5 * sqrt(max(0., 1. - w * w)) + r * .05 * (kind < .4 ? rings : kind < .7 ? folds * 1.6 : 0.);
  return Bit(d, high, clamp(in_ + .35 * young * uPulse + c.w * .6, 0., 1.), 9., c.x * .75, b.w * (.95 + c.w));
}
Bit bit(vec2 q, float t){
  Bit b = colony(q, t);
  vec2 p = vec2(mod(q.x - uDish.x + .5 * uDish.y, uDish.y) - .5 * uDish.y, q.y);
  float r = length(p), rim = abs(r - uDish.z * 1.02), wall_ = abs(r - uDish.z * .96), a = atan(p.y, p.x);
  float marks = max(abs(fract(a / PI * 60.) - .5) / 60. * PI * r - .0, abs(r - uDish.z * .925) - uDish.z * .012);
  // light caught by the glass
  float shine = abs(r - uDish.z * .99) + .03 * smoothstep(.35, .7, abs(sin(a * .5 - 1.15)));
  b.thin = min(min(rim, wall_), min(max(marks, 0.) + .0015, shine));
  if (uScope > .5 && uScope < 1.5 && b.d > 0.) { // the glass stands up
    b.d = min(b.d, abs(r - uDish.z * .99) - uDish.z * .03);
    b.high = .02 * sqrt(max(0., 1. - pow((r - uDish.z * .99) / (uDish.z * .03), 2.)));
    b.k = .5;
    b.lit = 1.;
  }
  if (b.thin < b.d) { b.lit = 1.; b.k = .5; }
  return b;
}`,
  ],

  mould: [
    'SCOPE',
    'CELLS',
    `
uniform sampler2D uBranches;
uniform float uHead, uTail, uSize, uNear;
Bit bit(vec2 q, float t){
  vec2 p = q * turn(uOwn + uSteps * .05) / uSize;
  p += .012 * (1. + 3. * uStir) * (vec2(noise(p * 6. + t * .3), noise(p * 6. + 9. - t * .3)) - .5);
  if (max(abs(p.x), abs(p.y)) > .995) return Bit(9., 0., 0., 9., 0., 1.);
  vec4 s = LOOK(uBranches, p * .5 + .5);
  float old = uHead - s.g, here = step(0., old) * step(uTail, s.g);
  float d = s.r * uNear * uSize + .3 * smoothstep(.55, 1., s.r), wide = uSize * (.0028 + .017 * s.b * clamp(old * 3., 0., 1.)) * (1. + .7 * uSwell * uAmount);
  // where it has just grown to, it shines; at the ends it fruits
  float fresh = exp(-old * 16.), knob = s.a * (.012 + .014 * uSwell) * uSize * smoothstep(.1, .3, old);
  wide = max(wide, knob * smoothstep(.55, 1., s.a));
  float wave = exp(-pow((s.g - fract(uSteps * .5) * 1.3) * 9., 2.)) * (.4 + uFlash); // something carried outwards
  float down = here > 0. ? d - wide : 9.;
  // around it, the fine threads: fuzz
  float fuzz = here * (1. - s.r) * smoothstep(.45, .8, noise(p * 120.)) * .25;
  return Bit(down, max(0., -down) * .9 + .3 * wide, clamp(fresh + wave + fuzz, 0., 1.), fuzz > .1 ? .004 : 9., clamp(s.g * .75, 0., 1.), .75 + .25 * s.b + fresh + uFlash * step(.6, hash(floor(p * 9.) + uFlashed)));
}`,
  ],

  veins: [
    'STEEP',
    'SCOPE',
    'CELLS',
    `
uniform sampler2D uBranches;
uniform float uHead, uTail, uSize, uNear;
Bit bit(vec2 q, float t){
  vec2 p = (q + .004 * uStir * vec2(sin(q.y * 9. + t * 3.), cos(q.x * 8. + t * 2.6))) * turn(.18 * sin(uOwn)) / uSize;
  p *= .97;
  if (max(abs(p.x), abs(p.y)) > .995) return Bit(9., 0., 0., 9., 0., 1.);
  vec4 s = LOOK(uBranches, p * .5 + .5);
  float old = uHead - s.g, here = step(0., old) * step(uTail, s.g), d = s.r * uNear * uSize;
  float wide = uSize * (.0012 + .013 * s.b * s.b * clamp(old * 4., 0., 1.)) * (1. + .6 * uSwell * uAmount);
  // the smallest veins close the net between the others, once those are there
  float net = tissue(p, vec2(mix(.075, .035, uDensity)), .9), leaf = here * smoothstep(.04, .2, old);
  float sap = pow(.5 + .5 * cos((s.g * 5. - uSteps) * 2. * PI), 6.) * (.35 + uFlash); // running along them
  float fresh = exp(-old * 18.), down = here > 0. ? d - wide : 9., high = .016 * smoothstep(0., .03, net) * leaf;
  if (uScope > .5 && uScope < 1.5) { // the leaf itself, its veins standing proud of it
    if (down > 0.) return Bit(leaf > .5 ? -.02 : 9., high * uSize, 0., 9., .25 + .3 * hash(gCell), .8 + flashed(gCell));
    return Bit(down, .02 * uSize + sqrt(max(0., -down * wide)), 0., 9., .8, 1.1);
  }
  return Bit(down, high, clamp(fresh + sap * s.b * 1.4, 0., 1.), leaf > .02 ? net * uSize + (1. - leaf) * .01 + .0012 : 9., clamp(.75 * s.b, 0., 1.), .65 + .35 * s.b + fresh + .5 * flashed(gCell));
}`,
  ],

  leafcells: [
    'SCOPE',
    'CELLS',
    `
Bit bit(vec2 q, float t){
  float s = mix(.34, .12, uDensity) * uClose;
  vec2 size = vec2(2.1, 1.) * s, p = q * turn(.35 * sin(uOwn)) + vec2(uSteps * .02 + t * .004, 0.);
  gBrick = 1.;
  float e = tissue(p, size, .5), h = hash(gCell + uOwn), wall_ = s * (.045 + .035 * uSwell * uAmount), d = wall_ - e;
  vec2 at = gFrom;
  float lights = flashed(gCell);
  // green grains carried round along the walls
  float grain = 9., own = 0.;
  for (int i = 0; i < 2; i++) {
    float f = float(i), lane = wall_ + s * (.1 + .13 * f), gap = s * .19;
    float u = (dot(at, vec2(-gOut.y, gOut.x)) - (uSteps * .7 + t * .05) * s * (.5 + h) + 3. * f) / gap, c = floor(u);
    float g = hash(vec2(c + f * 40., h * 90.)), size_ = s * (.05 + .025 * g) * (1. + .5 * uStir * step(.5, g));
    float far = g < .22 ? 9. : length(vec2((fract(u) - .5) * gap, (e - lane - s * .07 * (g - .5)) * 1.25)) - size_;
    if (far < grain) { grain = far; own = g; }
  }
  // the nucleus, hung in the middle
  vec2 n = at - s * vec2(.5 * (h - .5), .3 * (hash(gCell + 3.) - .5));
  float nuc = length(n) - s * .13, knot = length(n - s * .03) - s * .045;
  float in_ = max(inside(grain) * (.5 + .4 * own), max(inside(nuc) * .4 + .5 * inside(abs(nuc) - uPx), inside(knot)));
  float bump = max(0., -grain) * .9 + max(0., -nuc) * .5;
  float high = s * .22 * (1. - exp(-max(0., -d) / s * 9.)) + bump + .004 * noise(p * 30.);
  if (uScope > .5 && uScope < 1.5 && d > 0.) return Bit(-1., s * .16 * smoothstep(0., .02 * s, d), 0., 9., .5, 1.); // walls that stand
  return Bit(d, high, clamp(in_ + .35 * lights, 0., 1.), 9., .1 + .35 * h, .8 + .2 * h + lights);
}`,
  ],

  stem: [
    'SCOPE',
    'CELLS',
    `
vec3 ring(float r, float a){ // cells in rings, big in the middle, small at the skin → how far the wall is, a number of its own, which ring
  const float A = .062, B = .098;
  float fine = mix(.7, 1.5, uDensity), u = -log(max(1. - B * r / A, .02)) / B * fine, i = floor(u), d1 = 9., d2 = 9.;
  vec2 p = r * vec2(cos(a), sin(a)), r1 = vec2(9.), r2 = vec2(9.), own = vec2(0.);
  for (int k = -1; k <= 1; k++) {
    float n = i + float(k);
    float at = A / B * (1. - exp(-B * (n + .5) / fine)), wide = (A - B * at) / fine;
    float many = max(3., floor(2. * PI * at / wide)), j = floor(fract(a / (2. * PI)) * many);
    for (int m = -1; m <= 1; m++) {
      float c = mod(j + float(m), many);
      vec2 h = two(vec2(n, c));
      float b = (c + .5 + .7 * (h.x - .5)) / many * 2. * PI, e = at + (h.y - .5) * .5 * wide;
      vec2 v = e * vec2(cos(b), sin(b)) - p;
      float far = n < 0. ? 99. : dot(v, v);
      if (far < d1) { d2 = d1; r2 = r1; d1 = far; r1 = v; own = vec2(n, c); } else if (far < d2) { d2 = far; r2 = v; }
    }
  }
  gCell = own;
  return vec3(dot(.5 * (r1 + r2), normalize(r2 - r1 + 1e-5)), hash(own + uOwn), i / fine);
}
Bit bit(vec2 q, float t){
  float size = uClose * 1.02;
  vec2 p = (q + .12 * vec2(sin(t * .05 + uOwn), cos(t * .043)) * max(0., size - .9)) * turn(uSteps * .035 + uOwn + .04 * uStir * sin(length(q) * 14. - t * 2.)) / size;
  float r = length(p), a = atan(p.y, p.x), skin = .475 + .006 * sin(a * 7. + uOwn) + .004 * sin(a * 13.);
  if (r > skin + .01) return Bit((r - skin) * size, 0., 0., 9., 0., 1.);
  vec3 cell = ring(r, a);
  float big = .062 - .098 * r, d = big * (.07 + .07 * uSwell * uAmount) - cell.x, k = .1 + .22 * cell.y + .35 * r;
  float in_ = cell.y > .72 ? .28 : 0.; // (some are full of starch)
  // bundles of tubes round it: wide ones for water, small ones for sugar, a cap of fibres
  float n = 9. + floor(hash(vec2(uOwn, 5.)) * 6.), w = 2. * PI / n, b = mod(a, w) - .5 * w, id = floor(a / w), at = .33;
  vec2 l = (vec2(r * sin(b), r * cos(b) - at)) / .062;
  float egg = length(l * vec2(1.25, .82) + vec2(0., .1 * l.y * l.y)) - 1., lights = flashed(gCell);
  if (egg < 0.) {
    vec2 v = vec2(abs(l.x) - .38, l.y + .12);
    float tube = min(length(v) - .27, length(l - vec2(0., -.62)) - .2), low = length(l - vec2(0., -1.02)) - .12;
    tube = min(tube, low) - .05 * uSwell;
    float small = tissue(p, vec2(.0105), .8), cap = smoothstep(.55, .6, l.y);
    d = .0012 + .0022 * cap - small; k = l.y > .15 ? .55 + .2 * cap : .75; big = .0105; in_ = .35 * cap;
    lights = flashed(gCell);
    if (tube < .09) { d = .003 - abs(tube) * .062; k = .95; big = .03; in_ = tube < 0. ? .25 * uSwell : 0.; }
    float edge = abs(egg) * .05;
    if (edge < .0016) d = max(d, .0016 - edge);
  }
  // hits run outwards through it
  float wave = exp(-pow((r - fract(uSteps) * .62) * 16., 2.)) * .45;
  float high = big * .5 * (1. - exp(d / big * 14.)) * step(d, 0.);
  high = .02 - high; // cut across: the walls stand, the cells are holes
  Bit o = Bit(d * size, high * size, clamp(in_ + wave + .6 * lights, 0., 1.), 9., clamp(k, 0., 1.), .82 + .3 * wave + lights);
  if (uScope > .5 && uScope < 1.5) { o.lit = d > 0. ? 1.25 : .62 + lights; o.d = (r - skin) * size; o.high = d > 0. ? .02 * size : high * size; }
  return o;
}`,
  ],

  stomata: [
    'SCOPE',
    'CELLS',
    `
Bit bit(vec2 q, float t){
  float s = mix(.24, .1, uDensity) * uClose;
  vec2 p = q + vec2(uSteps * .012 + t * .003, uOwn), g = p / (s * 2.1), c = floor(g), h = two(c + 31.);
  // the skin's cells fit together like a jigsaw
  vec2 v = p + s * (.16 + .05 * uStir) * vec2(sin(p.y / s * 7. + 2. * sin(p.x / s * 3.)), sin(p.x / s * 7. + 2. * sin(p.y / s * 3.3)));
  float e = tissue(v, vec2(s), .8) * .8, own = hash(gCell + uOwn), wall_ = s * .035, d = wall_ - e, lights = flashed(gCell);
  float high = s * .2 * (1. - exp(-max(0., e - wall_) / s * 7.)) + s * .02 * noise(p / s * 9.);
  Bit b = Bit(d, high, .22 * noise(p / s * 5. + own * 30.) + .4 * lights, 9., .1 + .3 * own, .75 + .25 * own + lights);
  if (h.x > .12) {
    // two lips round a pore that opens with the sound
    vec2 l = (p - (c + .5 + (h - .5) * .4) * s * 2.1) * turn(h.y * 6.3), a = s * vec2(.62, .42);
    float open = clamp(.12 + .2 * sin(t * .3 + h.y * 40.) * uAmount + uSwell * (.55 + .5 * h.x), .04, 1.);
    a.y *= .8 + .22 * open;
    vec2 u = l / a, m = l / (a * vec2(.62, .06 + .42 * open));
    float out_ = (length(u) - 1.) * a.y, pore = (length(m) - 1.) * a.y * (.06 + .42 * open);
    if (out_ < wall_ * 2.) {
      float lip = max(out_, -pore), seam = abs(l.y) + (abs(l.x) > a.x * .6 ? 0. : 9.);
      float ang = atan(u.y, u.x) / PI * 8., grain = length(vec2(fract(ang + h.y * 9.) - .5, (length(u) - .78) * 3.2)) - .33;
      float mid = 1. - pow(abs(length(u) - .74) / .27, 2.);
      if (out_ > 0.) return Bit(out_, 0., 0., 9., b.k, 1.);
      if (pore < 0.) return Bit(-pore * .5 + .0005, 0., 0., min(abs(pore), 9.), .9, .5);
      return Bit(lip, s * .3 * sqrt(max(0., mid)) + s * .08, clamp((grain < 0. ? .65 : .12) + flashed(c + 5.), 0., 1.), seam, .7 + .25 * h.x, 1.05 + flashed(c + 5.));
    }
  }
  return b;
}`,
  ],

  diatoms: [
    'STEEP',
    'SCOPE',
    'CELLS',
    `
float sided(vec2 p, float n, float soft){ // a shape of n sides, its corners soft
  float a = atan(p.y, p.x), w = 2. * PI / n, f = cos((fract(a / w + .5) - .5) * w * soft);
  return length(p) * f;
}
Bit one(vec2 p, vec2 c, float s, float t){
  vec2 h = two(c + 11.), g = two(c + 47.);
  float kind = g.x, way = h.x < .5 ? -1. : 1., lights = flashed(c), k = .1 + .6 * h.y;
  p -= (h - .5) * .16 * s + s * .04 * vec2(sin(t * .3 + h.x * 9.), cos(t * .26 + h.y * 9.));
  p *= turn(h.y * 6.3 + way * (uSteps * .25 + .35 * uStir * (h.x - .2)));
  float size = s * (.3 + .13 * g.y) * (1. + .12 * uSwell), r = length(p), a = atan(p.y, p.x), d, holes, high, in_ = 0.;
  if (kind < .45) { // round, with spokes and rows of holes
    float n = 8. + floor(g.y * 5.) * 4., x = r / size, rows_ = 9. + floor(h.x * 6.);
    d = r - size;
    float many = n * max(1., floor(x * 5.)), hole = length(vec2((fract(a / (2. * PI) * many) - .5) * 2. * PI * x / many * rows_, fract(x * rows_) - .5));
    holes = 1. - smoothstep(.24, .36, hole);
    float spoke = 1. - smoothstep(.01, .02 + uPx / size, abs(fract(a / (2. * PI) * n) - .5) / n * 2. * PI * x);
    if (x < .2) holes = 1. - smoothstep(.1, .13, x);
    in_ = max(holes * .75 * step(x, .88), spoke * .5 * step(.2, x));
    if (x > .88) in_ = .7 * step(.5, fract(a / (2. * PI) * n * 6.));
    high = size * (.16 * sqrt(max(0., 1. - x * x)) + .05 * smoothstep(.86, .93, x) - .05 * holes * step(x, .88));
  } else if (kind < .8) { // a boat, a seam down the middle, ribs to both sides
    float long_ = size * 1.18, fat = size * mix(.24, .42, h.x), x = abs(p.x) / long_;
    float rim = fat * pow(max(0., 1. - x * x), h.y < .5 ? 1. : .55) * (h.y > .7 ? 1. - .3 * exp(-x * x * 18.) : 1.);
    float e = abs(p.y) - rim;
    d = max(e * .85, abs(p.x) - long_);
    float ribs = smoothstep(.12, .3, abs(fract((p.x / size + .25 * sign(p.x) * p.y * p.y / (size * size)) * 17.) - .5)), seam = abs(p.y) / size;
    in_ = ribs * .6 * step(.07, seam) + (1. - smoothstep(.012, .03, seam)) * .9 * step(.09, x);
    in_ *= step(d, -size * .04); if (x < .09) in_ = .25;
    high = size * (.2 * sqrt(max(0., -e / fat)) - .035 * ribs * step(.07, seam) + .03 * (1. - smoothstep(.02, .06, seam)));
  } else { // three, four or five corners
    float n = 3. + floor(h.y * 3.), x = sided(p, n, .78) / size * 1.08;
    d = (x - .9) * size * .85;
    vec2 v = p / size * 11.; v.x += .5 * mod(floor(v.y), 2.);
    holes = 1. - smoothstep(.24, .36, length(fract(v) - .5));
    in_ = max(holes * .7 * step(x, .74), .5 * step(abs(x - .82), .02));
    high = size * (.12 + .06 * smoothstep(.76, .84, x) - .05 * holes * step(x, .74));
  }
  float sweep = .3 * exp(-pow((r / size - fract(uSteps + h.x) * 1.5) * 5., 2.));
  return Bit(d, high, clamp(in_ * (.8 + .3 * uMid) + sweep + .5 * lights, 0., 1.), 9., k, .7 + .3 * g.y + lights);
}
Bit bit(vec2 q, float t){
  float s = mix(.62, .2, uDensity) * uClose;
  vec2 p = (q + vec2(t * .006, uOwn + uSteps * .01)) * turn(.4) / s;
  // small ones between the big ones
  Bit big = one((fract(p) - .5) * s, floor(p), s, t);
  if (big.d < 0.) return big;
  vec2 b = p + .5;
  Bit small = one((fract(b) - .5) * s, floor(b) + 91., s * .5, t);
  small.lit *= .8;
  if (small.d < big.d) return small;
  return big;
}`,
  ],

  /* balls of spikes, warts, nets and furrows, marched in 3D: only the ones a pixel can meet */
  pollen: [
    `
uniform float uScope, uSteps, uSwell, uStir, uFlash, uFlashed, uClose;
float gKind, gOwn;
vec3 fold(vec3 p){ // onto one of the 120 alike corners of a football
  const vec3 n = vec3(-.5, -.809017, .309017);
  for (int i = 0; i < 3; i++) { p = abs(p); p -= 2. * min(0., dot(p, n)) * n; }
  return p;
}
float grain(vec3 p){ // 1: its half width
  float r = length(p);
  vec3 u = p / max(r, .01), f = fold(u);
  float a = dot(f, vec3(0., 0., 1.)), b = dot(f, normalize(vec3(.5, 0., .809017))), c = dot(f, normalize(vec3(0., .356822, .934172))), up;
  float swell = 1. + 1.1 * uSwell * (.3 + uAmount);
  if (gKind < .34) up = .34 * swell * exp(-(1. - max(a, max(b, c))) * 210.) + .02 * a;                                  // spikes
  else if (gKind < .56) up = .11 * swell * (sqrt(max(0., 1. - (1. - max(a, max(b, c))) * 55.)));                        // warts
  else if (gKind < .8) { float m = max(a, max(b, c)), n = a + b + c - m - min(a, min(b, c)); up = .1 * swell * exp(-(m - n) * 45.); } // a net
  else { float w = abs(sin(atan(u.y, u.x) * 1.5 + gOwn)); up = -.24 * swell * exp(-w * w * 26.) * (1. - pow(abs(u.z), 6.)) + .012 * sin(f.x * 70.) * sin(f.y * 70.); } // furrows
  return (r - .8 - up) * .62;
}
vec3 shape(vec2 q, float t){
  vec3 best = vec3(0., 0., 0.);
  float top = -9., near = 9., count = floor(mix(3., 11., uDensity));
  gLight = normalize(vec3(-.55, .65, .6));
  vec4 met = vec4(-1.); // which one is on top there: its number, h, kind and own
  vec3 v = vec3(0.), rd1 = vec3(0., 0., -1.), l1 = gLight;
  vec2 half_ = .5 * uDim / min(uDim.x, uDim.y);
  for (int i = 0; i < 11; i++) {
    float f = float(i);
    if (f >= count) break;
    float h = hash(vec2(f, uOwn)), g = hash(vec2(f, uOwn + 3.)), big = (i == 0 ? .34 : .07 + .15 * h * h) * uClose * (1. + .08 * uSwell);
    vec2 at = i == 0 ? vec2(0.) : vec2(hash(vec2(f, uOwn + 5.)) - .5, hash(vec2(f, uOwn + 7.)) - .5) * 2.1 * half_;
    if (i > 0) at += normalize(at + .001) * .12 * uClose;
    at += .03 * vec2(sin(t * .3 + f * 2.), cos(t * .27 + f)) + .02 * uStir * (vec2(h, g) - .5);
    vec2 p = (q - at) / big;
    float far = length(p), edge = 1.42 * 1.42 - far * far;
    near = min(near, (far - .85) * big);
    float deep = i == 0 ? 0. : -.5 - f * .1;
    if (edge >= 0. && deep + 2. >= top) {
    gKind = fract(h * 7.3 + (i == 0 ? uOwn * .137 : 0.)); gOwn = h * 9.;
    float turn_ = uSteps * .4 * (h < .5 ? -1. : 1.) + t * .08 + f, lean = g * 6. + .3 * sin(t * .1);
    mat2 A = turn(turn_), B = turn(lean);
    vec3 ro = vec3(p, sqrt(edge)), rd = vec3(0., 0., -1.), l = gLight;
    ro.yz *= B; rd.yz *= B; l.yz *= B; ro.xz *= A; rd.xz *= A; l.xz *= A;
    float x = 0., d = 9., close = 9., end = 2. * sqrt(edge);
    for (int j = 0; j < 40; j++) { d = grain(ro + rd * x); close = min(close, d); if (d < .004 || x > end) break; x += d; }
    if (d > .02 || x > end) { // just past its edge: the part of a pixel it covers
      float part = clamp(1. - close * big / uPx, 0., 1.);
      if (part > best.z) best = vec3(.7, .5, part);
    } else if (deep + (sqrt(edge) - x) * big >= top) {
      top = deep + (sqrt(edge) - x) * big;
      best.z = 1.;
      met = vec4(f, h, gKind, gOwn); v = ro + rd * x; rd1 = rd; l1 = l;
    }
    }
  }
  if (met.x > -.5) { // the one on top, lit
    float f = met.x, h = met.y;
    gKind = met.z; gOwn = met.w;
    vec3 rd = rd1, l = l1;
    vec2 e = vec2(.006, -.006);
    vec3 n = normalize(e.xyy * grain(v + e.xyy) + e.yyx * grain(v + e.yyx) + e.yxy * grain(v + e.yxy) + e.xxx * grain(v + e.xxx));
    float rim = pow(1. - max(dot(n, -rd), 0.), 2.), light = max(dot(n, l), 0.), up = (length(v) - .8) * 3.;
    float s = uScope < .5 ? .1 + .3 * light + .8 * rim + .5 * max(0., up)
            : uScope < 1.5 ? .1 + .5 * light + .65 * rim + .25 * max(0., up) + .05 * (hash(gl_FragCoord.xy + floor(uTime * 12.)) - .5)
            : uScope < 2.5 ? .45 + .4 * light : smoothstep(.22, .6, rim);
    s *= (f < .5 ? 1. : .8) * (1. + uFlash * step(.72, hash(vec2(f, uFlashed)))) ;
    best = vec3(clamp(s, 0., 1.), clamp(.25 + .5 * fract(h * 5.) * step(.5, f) + .55 * up + .2 * light, 0., 1.), 1.);
  }
  if (best.z > .2) return best;
  return vec3(1., .3, uGlow * .35 * exp(-max(near, 0.) * 14.));
}`,
  ],
});
