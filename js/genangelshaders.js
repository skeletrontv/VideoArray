/* genangelshaders.js: the shaders of the live sources' Angels style (genangels.js).
 *
 * Defines: nothing of its own; adds to GenShapes (the shared pieces EYES, INK) and GenShapes.CODE
 *
 * EYES has what every one of them is made of: `eye` (lids, ball, iris, pupil; the lids thinner the wider it is open),
 * `gaze` (where the nth eye looks: jumps with the hits and by itself, and at the viewer when it strikes) and `plume` (a
 * ragged feather). INK turns a brightness into dots or engraved lines. No marching: the Throne's wheels are worked
 * out exactly, a ray against the faces and sides of three bands, and Reach's limbs from the angle each is at that far
 * from the middle. Only what is in front is shaded: one eye a pixel.
 *
 * Here y points down, as on the page it was drawn on. Uniforms besides those of genshapes.js: uTurn, uRing, uMore (the
 * wheels: GenAngels.THRONE), uTense, uJump and uJumped (the latest gaze hit: which, seconds since), uStare (seconds
 * since the strike), uOpened, uWoken, uPuff (the eye in the middle), uNear (how close), uInk, uGrain; Reach's
 * limbs: uLimb, uTip, uLimbs (GenAngels.REACH), uLong (how long their spikes are).
 */
'use strict';

Object.assign(GenShapes, {
  EYES: `
uniform float uTense, uJump, uJumped, uStare, uOpened, uWoken, uPuff, uNear, uInk, uGrain;
float ease(float x){ x = clamp(x, 0., 1.); return x * x * (3. - 2. * x); }
float upto(float x, float e){ return pow(max(x, 0.), e); }

const float WIDE = 1.25; // how round an eye is
// the edges of the opening at u (-1..1, corner to corner): the upper lid's, open 0..1.2, and the lower one's
float upper(float u, float open, float w){
  float a = abs(u);
  return a >= 1. ? 0. : mix(.3 - .06 * u, -upto(1. - upto(a, 2.2), .75) * (.6 * w - .05 * u), open);
}
float lower(float u, float w){ return upto(1. - upto(abs(u), 2.3), .85) * (.43 * w + .04 * u); }

// how thick the lids are: the wider open, the thinner
float LID(float open){ return mix(.3, .045, smoothstep(.3, 1.05, open)); }
// is there any of an eye at p, its lids counted?
bool seen(vec2 p, float open){
  float lid = LID(open), u = p.x / (1. + lid), bow = upto(1. - u * u, .42), low = lower(u, WIDE);
  return abs(u) < 1. && p.y > min(upper(u, max(open, .55), WIDE), low) - lid * 1.1 * bow && p.y < low + lid * .95 * bow;
}
/* How bright an eye is at p (where it is seen), in units of half its width; g: where it looks, -1..1 each way; big: 1 for
   the one in the middle, with creases and more veins */
float eye(vec2 p, float open, vec2 g, float pupil, float blur, float seed, float big){
  float lid = LID(open), low = lower(p.x, WIDE), top = min(upper(p.x, open, WIDE), low), rough = noise(p * 6. + seed);
  // the lids: folds that follow the opening, darkest at its edge
  float off = max(top - p.y, p.y - low), corner = length(vec2(abs(p.x) - 1., p.y));
  off = abs(p.x) < 1. ? min(off, corner) : corner;
  float k = clamp(off / max(lid, .06), 0., 3.), fold = .5 + .5 * cos(k * mix(9., 26., big) + rough * 2.5 * big);
  float skin = max(.05, p.y < top ? .62 - .2 * k : .5 - .14 * k) * mix(.45, 1., fold) * smoothstep(0., .06 + .1 * lid, off);
  // the ball, veins in from its edge
  vec2 b = (p - g * .1) / 1.08;
  float r = length(b), light = mix(.86, .3, smoothstep(.15, .95, r)), vein = abs(fract(atan(b.y, b.x) * 3.5 + rough * 1.6) - .5);
  light *= 1. - .6 * (1. - smoothstep(.03, .1, vein)) * smoothstep(.5, .85, r + .25 * rough) * (.4 + .6 * big);
  // the iris, narrower the further it is turned away
  vec2 c = p - vec2(g.x * .62, .02 + g.y * .42), d = g / max(length(g), 1e-3);
  float m = min(1., length(g));
  c += d * dot(c, d) * (1. / (1. - .38 * m * m) - 1.);
  float i = length(c) / .4, a = atan(c.y, c.x), hue = hash(vec2(seed, 91.));
  float fibre = noise(vec2(a * mix(7., 34., big) + seed, i * 3.)), base = big > .5 ? .62 : hue < .4 ? .42 : hue < .75 ? .24 : .66;
  float iris = base * (.35 + 1.25 * fibre) * (1. - .85 * smoothstep(.78, .95, i)) * mix(.5, 1., smoothstep(pupil, pupil + .25, i));
  iris *= smoothstep(pupil * (1. - .7 * blur) - .03, pupil * (1. + .9 * blur) + .03, i);
  light = i < 1. ? iris : light;
  // the upper lid's shadow, a wet light, the wet edge of the lower lid
  float from = -.62 * WIDE * open + .3 * (1. - open);
  light *= 1. - .9 * (1. - smoothstep(0., .4 * (.25 - from), p.y - from));
  light = max(light, 1. - smoothstep(.7, 1.2, length((p - vec2(-.12 + g.x * .47, -.17 + g.y * .25)) / vec2(.085, .06))));
  light *= smoothstep(.01, .05, min(p.y - top, low - p.y));
  float wet = big > .5 ? smoothstep(.3, 1., noise(vec2(p.x * 9. + seed, p.y * 9.))) * smoothstep(.9, .3, abs(p.x)) : step(abs(p.x), .85) * step(.3, rough);
  light = max(light, .75 * (1. - smoothstep(.02, .05, abs(low - .045 - p.y))) * step(.12, open) * wet);
  return off > 0. ? skin : light;
}

// where eye n looks, towards the viewer being z: a jump with each hit and, now and then, by itself
vec3 glance(float n, float hit, float slot){
  float together = hash(vec2(hit, slot * .37 + 41.)) * 2. * PI, own = hash(vec2(n + slot * 7.3, hit + 43.)) * 2. * PI;
  float far = .35 + .65 * hash(vec2(hit + slot, 42.));
  return vec3(mix(cos(together) * far, cos(own) * .9, .35), mix(sin(together) * far * .8, sin(own) * .8, .35), .55);
}
vec3 gaze(float n, float t){
  float own = t / 2.6 + hash(vec2(n, 5.)), slot = floor(own), since = (own - slot) * 2.6;
  bool itself = since < min(uJumped, .055); // which of the two it is on its way from
  vec3 v = mix(glance(n, uJump - (itself ? 0. : 1.), slot - (itself ? 1. : 0.)), glance(n, uJump, slot), ease((itself ? since : uJumped) / .05));
  v.xy += .013 * vec2(sin(t * 9. + n), cos(t * 7.3 + n));
  // struck: all turn to the viewer within a moment, one of them late (never the big one, 900)
  float late = hash(vec2(n, 17.)) * .1 + (n < 899. && hash(vec2(n, uOwn + 3.)) > .97 ? .45 : 0.);
  float stare = ease((uStare - late) / .05) * (1. - ease((uStare - .9 - late) / .06));
  return normalize(mix(v, vec3(0., 0., 1.), stare));
}
// lids shut for a moment, each in its own time; some never
float blink(float n, float t){
  float every = 4. * (.7 + hash(vec2(n, 62.))), at = mod(t + hash(vec2(n, 63.)) * every, every) / .2;
  return at < 1. && hash(vec2(n, 61.)) > .25 && uStare > 1. ? upto(abs(1. - 2. * at), 1.5) : 1.2;
}

// a feather, f.x across (-.5..0.5), f.y along it from its root (0..1): how wide it is there
float vane(vec2 f, float n){
  float k = f.y, w = (f.x < 0. ? .27 : .4) * upto(clamp(k / .16, 0., 1.), .6) * upto(clamp((1. - k) / .42, 0., 1.), .55);
  return w * (.86 + .2 * hash(vec2(floor((k - .1 * abs(f.x) / max(w, .01)) * 34.), n)));
}
// ...is there any of it at f?
bool plumed(vec2 f, float n){ return f.y > 0. && f.y < 1. && abs(f.x) < vane(f, n); }
// ...and how bright
float plume(vec2 f, float n){
  float k = f.y, a = abs(f.x) / max(vane(f, n), .01), thin = noise(vec2(k * 90. - a * 9., n * 3. + sign(f.x)));
  float light = (.3 + .55 * k + .3 * (thin - .5) + (f.x > 0. ? .1 : -.06)) * mix(.2, 1., smoothstep(0., .5, k)) * mix(1., .1, smoothstep(.55, 1., a)); // (black between one and the next)
  return max(.02, 1.25 * max(light, .8 * (1. - smoothstep(.02, .05, abs(f.x))) * (1. - .5 * k)));
}
`,

  /* a brightness as ink: dots (one a pixel: the picture is drawn that much smaller), or lines that swell */
  INK: `
float spread(vec2 a){ a = floor(a); return fract(a.x * .5 + a.y * a.y * .75); }
// (px: a pixel's size, in q's lengths)
float inkedAt(float v, vec2 q, float size){
  if (uField > 0. || uInk > 1.5) return v;
  if (uInk < .5) {
    vec2 c = floor(gl_FragCoord.xy);
    float level = (spread(c * .25) * .25 + spread(c * .5)) * .25 + spread(c);
    return step(level * .97 + .02, v);
  }
  // engraved: lines across, bent by what is lit
  float gap = mix(.0045, .013, uGrain), y = (q.y + .012 * sin(q.x * 5.) + .012 * v) / gap;
  float px = size / gap, half_ = .5 * sqrt(clamp(v, 0., 1.)) * 1.02, d = abs(fract(y) - .5);
  return v < .02 ? 0. : clamp((half_ - d) / max(px, .02) + .5, 0., 1.);
}
float inked(float v, vec2 q){ return inkedAt(v, q, uPx); }
`,
});

Object.assign(GenShapes, {
  /* the eye in the middle of the Throne and Strands over three rows of feathers: the kind of thing at q (3 a feather, f the
     place on it, or black where gain is 0; 4 the eye; 0 nothing) */
  MIDDLE: `
float middle(vec2 q, float size, float t, out vec2 f, out float id, out float gain){
  float r = length(q), a = atan(q.y, q.x), kind = 0., big = size / .1037;
  f = vec2(0.); id = 0.; gain = 1.;
  if (r > size * 2.4) return 0.;
  if (seen(q / size, uOpened)) return 4.;
  if (r < size * 1.2) { kind = 3.; gain = 0.; }
  for (int i = 0; i < 3; i++) {
    float row = 2. - float(i), k = a / (2. * PI) * 30. - .5 * row, n = floor(k + .5), da = (k - n) * 2. * PI / 30. + .03 * sin(t * 47. + n) * uTense;
    vec2 on = vec2(r * sin(da) / .037 / big * uPuff, (r * cos(da) - (.1 - .0185 * row) * big) / ((.078 - .0167 * row) * big));
    if (plumed(on, n + row * 40. + 400.)) {
      kind = 3.; f = on; id = n + row * 40. + 400.; gain = (.45 + .5 * hash(vec2(n, row))) * (.75 - .4 * sin(a));
      break;
    }
  }
  return kind;
}
`,
  /* the lines at every whole number of a height, as on a map: x how much of one is here, y whether it's a main one (every
     fourth). Thinner than they are far apart, whatever the slope */
  SLOPES: `
vec2 contour(float height, float broad){
  float w = max(fwidth(height), 1e-4), n = floor(height + .5), main = step(mod(n, 4.), .5), d = abs(height - n) / w;
  float half_ = broad * mix(.55, .95, main) * max(1., .0011 / uPx);
  float here = 1. - smoothstep(half_ - .5, half_ + .6, d);
  return vec2(mix(here, .4, smoothstep(.4, .9, w)) * (1. - smoothstep(1.5, 4., w)), main);
}
`,
});

Object.assign(GenShapes.CODE, {
  throne: [
    'EYES',
    'INK',
    'MIDDLE',
    `
uniform mat3 uTurn[3];
uniform vec4 uRing[3], uMore[3]; // radius, width, depth, feathers; eyes, spin, open, pupil
const float FAR = 2.96; // how far away the viewer is
const vec3 SUN = vec3(-.435, -.726, .532);

vec3 shape(vec2 q, float t){
  q = vec2(q.x, -q.y) / uNear;
  vec2 from = q;
  q.x -= .037; // a little off the middle
  vec3 ro = vec3(0., 0., FAR), rd = vec3(q, -FAR); // at 1 the ray is level with the big eye

  // First what is nearest on the ray: a band's face (1) or side (2), a feather (3), the big eye (4), nothing (0). Only that
  // is shaded, after the loops. f and id: where on its feather, and which
  float best = 99., kind = 0., wheel = 0., id = 0., gain = 1., r = length(q), a = atan(q.y, q.x), size = .1037 * uPuff;
  vec2 f = vec2(0.);

  // the middle: the eye, over three rows of feathers
  kind = middle(q, size, t, f, id, gain);
  if (kind > .5) best = 1.;

  for (int i = 0; i < 3; i++) {
    mat3 m = uTurn[i];
    vec4 ring = uRing[i], more = uMore[i];
    vec3 o = ro * m, d = rd * m; // the ray as the wheel has it: its axis is z
    d.z = abs(d.z) < 1e-4 ? 1e-4 : d.z;
    float in_ = ring.x - .5 * ring.z, out_ = ring.x + .5 * ring.z, w = .5 * ring.y;
    // its face
    float s = (sign(-d.z) * w - o.z) / d.z, rr = length(o.xy + d.xy * s);
    if (s < best && rr > in_ && rr < out_) { best = s; kind = 1.; wheel = float(i); }
    // the outer side as seen from outside, the inner one from inside: where the ray goes in, and out
    float A = dot(d.xy, d.xy), B = dot(o.xy, d.xy), C = dot(o.xy, o.xy);
    vec2 h = B * B - A * (C - vec2(out_ * out_, in_ * in_)), hit = (vec2(-1., 1.) * sqrt(max(h, 0.)) - B) / A;
    if (h.x > 0. && hit.x < best && abs(o.z + d.z * hit.x) < w) { best = hit.x; kind = 2.; wheel = float(i); }
    if (h.y > 0. && hit.y < best && abs(o.z + d.z * hit.y) < w) { best = hit.y; kind = 2.; wheel = float(i); }
    // its feathers, flat round it, one over the next
    s = -o.z / d.z;
    vec2 p = o.xy + d.xy * s;
    rr = length(p);
    float root = ring.x + .3 * ring.z;
    if (s < best && rr > root && rr < root + ring.w * 1.25) {
      float many = more.x * 3., k = (atan(p.y, p.x) - more.y) / (2. * PI) * many;
      for (int j = 0; j < 3; j++) {
        float n = floor(k + .5) + (j == 0 ? 0. : j == 1 ? 1. : -1.), who = mod(n, many) + 1000. * float(i + 1);
        float da = (k - n) * 2. * PI / many + .02 * sin(t * 53. + who * 2.1) * uTense;
        vec2 on = vec2(rr * sin(da) / (.8 * ring.y), (rr * cos(da) - root) / (ring.w * (.7 + .5 * hash(vec2(who, 1.)))));
        if (plumed(on, who)) {
          best = s; kind = 3.; wheel = float(i); f = on; id = who;
          gain = (.75 + .4 * hash(vec2(who, 2.))) * (.6 + .4 * clamp(.5 + .5 * (1. - s) * FAR / ring.x, 0., 1.));
          break;
        }
      }
    }
  }

  float light = 0., tone = .15 + .25 * hash(vec2(id, 8.));
  if (kind > 2.5 && kind < 3.5) light = gain > 0. ? plume(f, id) * gain : 0.;
  else if (kind > .5) {
    // a band, and the eye on that part of it; or the big one
    bool big = kind > 3.5;
    mat3 m = wheel < .5 ? uTurn[0] : wheel < 1.5 ? uTurn[1] : uTurn[2];
    vec4 ring = wheel < .5 ? uRing[0] : wheel < 1.5 ? uRing[1] : uRing[2], more = wheel < .5 ? uMore[0] : wheel < 1.5 ? uMore[1] : uMore[2];
    vec3 p = (ro + rd * best) * m, ray = normalize(rd * m), sun = SUN * m, front = vec3(0., 0., 1.) * m;
    bool face = kind < 1.5;
    float rr = length(p.xy), part = 2. * PI / more.x, k = (atan(p.y, p.x) - more.y) / part, n = floor(k), c = (n + .5) * part + more.y;
    id = mod(n, more.x);
    vec3 out_ = vec3(cos(c), sin(c), 0.), along = vec3(-sin(c), cos(c), 0.), up = face ? out_ : vec3(0., 0., 1.);
    vec3 normal = face ? vec3(0., 0., sign(-ray.z)) : out_ * (rr > ring.x ? 1. : -1.);
    float wide = face ? ring.z : ring.y, across = face ? rr - ring.x : p.z, behind = dot(p, front), facing = abs(dot(normal, ray));
    float shade = (.55 + .45 * clamp(.5 + .5 * behind / ring.x, 0., 1.)) * mix(.62, 1., smoothstep(-.02, .02, behind)); // darker at the back
    light = shade * (.24 + .75 * max(0., dot(normal, sun)) + .1 * hash(vec2(id, wheel + kind * 5.)));
    light *= .55 + .45 * cos(across / wide * 2.8) + .2 * (noise(vec2(k * 6., across / wide * 14.) + wheel * 9.) - .5);
    vec2 e = vec2((k - n - .5) * part * (face ? rr : ring.x), across) / (min(part * ring.x * .43, .64 * wide) * .9);
    light *= .8 * smoothstep(1., 2.1, length(e * vec2(1., 1.16)) + 3. * step(facing, .12)); // black hollows round them
    tone = .4;
    float who = big ? 900. : id + 40. * wheel + (face ? 500. : 0.), open = big ? uOpened : min(blink(who, t), more.z);
    e = big ? q / size : e;
    if (big || (facing > .12 && seen(e, open))) {
      vec3 to = gaze(who, t), its = to * m;
      vec2 g = big ? to.xy : vec2(dot(its, along), dot(its, up));
      light = eye(e, open, g, big ? .6 - .42 * uWoken : more.w, big ? .7 * (1. - uWoken) : 0., who + uOwn, big ? 1. : 0.);
      light *= big ? 1.25 : shade * (.75 + .75 * clamp(facing * 1.3, 0., 1.));
      tone = .85;
    }
  }

  float v = light * 1.15, off = length(from);
  // a haze behind, brighter as it strikes
  float haze = uField > 0. ? 0. : (uInk > 1.5 ? .04 + .08 * uGlow : 0.) + .24 * uGlow * uWoken; // (at rest it would only be specks of ink)
  haze *= exp(-off * 2.6) * (.4 + 1.2 * noise(from * 3. + vec2(t * .06, uOwn)));
  v = upto(clamp(v * 1.2 - .07, 0., 1.), 1.12) * mix(1., .4, smoothstep(.55, 1.06, off * uNear));
  v = kind < .5 ? haze : uField > 0. ? min(1., v * 1.6) : v;
  return vec3(1., kind < .5 ? .1 : clamp(tone + .2 * v, 0., 1.), inked(v, q));
}`,
  ],
  reach: [
    'EYES',
    'INK',
    `
const int LIMBS = 13;
uniform vec4 uLimb[LIMBS], uTip[LIMBS]; // angle, bow, curl, wave; length, width, phase, how open its eyes are
uniform float uLimbs, uLong;
const float FROM = 1.05, TIP = .0065, RIB = .5, EVERY = 2.4; // where limbs begin, how thin they end; ribs, eyes: a half width each
const vec2 WIDER = vec2(1.08, .88); // they stand in an oval

// the angle at which a limb is, u of the way in (y: how fast that changes)
vec2 bowed(vec4 l, float phase, float u){
  float v = max(u, 0.), s = sin(v * 5.4 - phase), k = 1. + .5 * v, c = l.y * v * v + l.w * s * v + l.z * v * v * v;
  float d = 2. * l.y * v + l.w * (s + 5.4 * v * cos(v * 5.4 - phase)) + 3. * l.z * v * v;
  return vec2(l.x + c * k, u < 0. ? 0. : d * k + .5 * c);
}
// half as wide as this
float girth(float width, float u){ return width * (1. - clamp(u, 0., 1.)) + TIP; }
// how far along it is, in half widths: they get smaller to the tip, and so does all that is on them
float along(float len, float width, float u){
  return u < 0. ? u * len / (width + TIP) : len / width * log((width + TIP) / girth(width, u));
}
// ...and back
float backTo(float len, float width, float x){
  return x < 0. ? x * (width + TIP) / len : 1. - ((width + TIP) * exp(-x * width / len) - TIP) / width;
}

vec3 shape(vec2 q, float t){
  q = vec2(q.x, -q.y) / uNear;
  vec2 pp = q / WIDER;
  float r = length(pp), a = atan(pp.y, pp.x), size = .295 * uPuff;

  // The limb in front here: its body (1) or one of its spikes (2); the big eye (3) lies behind them all. Only that is
  // shaded, after the loop. at: across it (-1..1 is its body) and along it, in half widths
  float kind = 0., best = 0., shadow = 1., fold = 1.35 - .8 * uWoken, id = 0., gain = 1., light = 0., tone = .2;
  vec2 at = vec2(0.), f = vec2(0.), way = vec2(1., 0.);
  vec4 limb = vec4(0.), tip = vec4(0.);
  for (int i = 0; i < LIMBS; i++) {
    if (float(i) >= uLimbs || kind > .5) break;
    vec4 l = uLimb[i], e = uTip[i];
    float u = (FROM - r) / e.x;
    if (u < 1.) {
      vec2 b = bowed(l, e.z, u);
      float off = mod(a - b.x + PI, 2. * PI) - PI, wide = girth(e.y, u);
      vec2 er = pp / max(r, 1e-4), et = vec2(-er.y, er.x);
      // how fast the angle off it changes: that makes a distance of it
      vec2 slope = (er * b.y / e.x + et / max(r, 1e-4)) / WIDER;
      float steep = length(slope);
      if (abs(off) < 4. * steep * wide) {
        // the point of the limb nearest to here, and from there how far across and along
        vec2 in_ = vec2(slope.y, -slope.x) / steep;
        float share = dot(in_, er / WIDER);
        u = clamp(u - dot(WIDER * et * r * off, in_) * share / e.x, u - .25, min(u + .25, 1.));
        b = bowed(l, e.z, u);
        wide = girth(e.y, u);
        er = vec2(cos(b.x), sin(b.x));
        way = WIDER * (vec2(-er.y, er.x) * (FROM - e.x * u) * b.y - er * e.x);
        float stretch = length(way) / e.x;
        way = normalize(way);
        vec2 rest = q - WIDER * er * (FROM - e.x * u);
        float y = dot(rest, vec2(-way.y, way.x)) / wide, far = abs(y);
        float x = along(e.x, e.y, u) + dot(rest, way) / wide / stretch, rib = x / RIB, bump = abs(fract(rib) - .5);
        if (far < .93 + .1 * sqrt(1. - 4. * bump * bump)) { kind = 1.; best = float(i); at = vec2(y, x); limb = l; tip = e; }
        else {
          // spikes, a pair a rib: leaning out, forward as it lashes
          float lean = fold + .06 * sin(t * 51. + rib) * uTense, s = 1. / sin(lean + .7), c = cos(lean + .7) * s;
          float root = x - (far - .5) * c / stretch, n = floor(root / RIB + .5);
          for (int j = 0; j < 3; j++) {
            float m = n + (j == 0 ? 0. : j == 1 ? 1. : -1.), who = m + 90. * float(i) + (y < 0. ? 45. : 0.);
            vec2 on = vec2((root - m * RIB) * stretch / s * 1.15, (far - .5) * s / (uLong * (1.6 + .8 * hash(vec2(who, 21.)))));
            if (kind < .5 && plumed(on, who)) {
              kind = 2.; best = float(i); f = on; id = who; at = vec2(y, x); limb = l; tip = e;
              gain = .55 + .45 * hash(vec2(who, 22.));
            }
          }
          shadow = min(shadow, mix(.05, 1., smoothstep(1.4, 3.2, far)));
        }
      }
    }
  }

  if (kind > .5) {
    float lit = clamp((FROM - r) / tip.x, 0., 1.);
    lit = .62 + .5 * sin(PI * min(1., .15 + lit * .95)); // out of the dark, and into it at the tip
    if (kind > 1.5) { light = plume(f, id) * gain * lit; tone = .12 + .2 * hash(vec2(id, 8.)); }
    else {
      // a round body in rings, lit from above
      float up = sqrt(max(0., 1. - at.x * at.x)), rib = at.y / RIB + .12 * at.x * at.x, k = fract(rib);
      vec2 side = vec2(-way.y, way.x) * sign(at.x);
      light = .1 + 1.05 * max(0., dot(side * abs(at.x), vec2(-.42, -.78)) + up * .45);
      light *= smoothstep(0., .22, k) * (1. - .8 * k) * (.75 + .5 * noise(vec2(rib * 1.3, at.x * 5.) + best * 7.)) * lit;
      tone = .3;
      // the eye on this part of it, its centre worked out, so it isn't bent
      float n = floor(at.y / EVERY), u = backTo(tip.x, tip.y, (n + .5) * EVERY), wide = girth(tip.y, u);
      vec2 b = bowed(limb, tip.z, u), er = vec2(cos(b.x), sin(b.x));
      float rr = FROM - tip.x * u;
      vec2 on = normalize(WIDER * (-er * tip.x + vec2(-er.y, er.x) * rr * b.y)), e = q - WIDER * er * rr;
      if (on.x < 0.) on = -on; // (none upside down)
      e = vec2(dot(e, on), dot(e, vec2(-on.y, on.x))) / (.92 * wide);
      light *= smoothstep(.95, 1.5, length(e * vec2(1., 1.2)));
      float who = n + 30. * best + 200., open = min(blink(who, t), tip.w);
      if (seen(e, open)) {
        vec3 to = gaze(who, t);
        light = eye(e, open, vec2(dot(to.xy, on), dot(to.xy, vec2(-on.y, on.x))), .56 - .3 * uWoken, 0., who + uOwn, 0.) * (.25 + .85 * lit);
        tone = .85;
      }
    }
  }
  else {
    // the big eye, in a pit, creased skin round it
    vec2 e = q / size;
    float off = length(e * vec2(1., 1.45));
    if (seen(e, uOpened)) {
      vec3 to = gaze(900., t);
      light = eye(e, uOpened, to.xy * vec2(.75, .7), .6 - .44 * uWoken, .6 * (1. - uWoken), 900. + uOwn, 1.) * mix(1.15, .68, smoothstep(.25, 1.05, length(e * vec2(1., 1.3)) - .1 * uWoken)) * smoothstep(1., .88, abs(e.x) / (1. + LID(uOpened)));
      tone = .85;
    } else {
      // sinews, drawn in to it from all round and over each other
      float turn = atan(e.y * 1.45, e.x), out_ = log(max(off, 1.)), warp = noise(e * 1.4 + uOwn), one = noise(vec2(turn * 9. + 2.5 * warp, out_ * 2.6 + 7.)),
        two = noise(vec2(turn * 21. - 3. * warp, out_ * 4. - uWoken * .5));
      light = .62 * upto(1. - 2. * abs(one - .5), 5.) + .4 * upto(1. - 2. * abs(two - .5), 6.);
      light *= smoothstep(1.03, 1.5, off) * exp(-(off - 1.) * 1.1) * (.5 + .5 * uWoken + .3 * uTense) * (uInk < .5 ? .62 : 1.); // (in dots it would drown the limbs)
      tone = .1;
    }
    light *= shadow;
  }

  float v = light * 1.15, off = length(q * uNear);
  if (kind < .5) {
    float haze = ((uInk > 1.5 ? .05 + .1 * uGlow : 0.) + .2 * uGlow * uWoken) * smoothstep(.2, .5, r);
    if (haze > .004) v += haze * exp(-off * 1.4) * (.3 + 1.4 * noise(q * 3. + vec2(t * .06, uOwn))) * shadow;
  }
  v = upto(clamp(v * 1.2 - .06, 0., 1.), 1.12) * mix(1., .5, smoothstep(.7, 1.2, off));
  if (uField > 0.) v = min(1., v * 1.6);
  return vec3(1., clamp(tone + .2 * v, 0., 1.), inked(v, q));
}`,
  ],
  iris: [
    'EYES',
    'INK',
    `
uniform vec4 uRow[7], uPlumes[7], uRowEyes[7]; // root, length, twist, lean; width, how many, gain, tremble; how many, size, open, pupil
uniform float uIris;

vec3 shape(vec2 q, float t){
  q = vec2(q.x, -q.y) / uNear;
  float r = length(q), a = atan(q.y, q.x), kind = 0., row = 0., id = 0., gain = 1., shadow = 1.;
  vec2 f = vec2(0.), at = vec2(1., 0.);
  // The nearest in front here: a feather (1) or an eye (2), the outer rings lying over the inner ones; else the eye behind
  for (int i = 0; i < 7; i++) {
    vec4 e = uRow[6 - i], p = uPlumes[6 - i], s = uRowEyes[6 - i];
    float which = 6. - float(i), tip = e.x - e.y * 1.35;
    if (r >= tip - .02) {
      if (s.x > .5) {
        float part = 2. * PI / s.x, n = floor((a - e.z * 1.5) / part), c = (n + .5) * part + e.z * 1.5, far = e.x - .9 * e.y;
        vec2 on = vec2(-sin(c), cos(c)) * (sin(c) > 0. ? -1. : 1.), d = (q - vec2(cos(c), sin(c)) * far) / s.y;
        d = vec2(dot(d, on), dot(d, vec2(-on.y, on.x)));
        float who = mod(n, s.x) + which * 40. + 100., pit = length(d * vec2(1., 1.3));
        if (pit < 1.5) {
          if (seen(d, min(blink(who, t), s.z))) { kind = 2.; f = d; at = on; id = who; row = which; break; }
          shadow *= smoothstep(.8, 1.5, pit);
        }
      }
      if (r < e.x) {
        // each feather is a straight one from its root, leaning off the middle: which root lies in line with this?
        float side = e.x * sin(e.w), along = e.x * cos(e.w) - sqrt(max(0., r * r - side * side));
        if (r > abs(side) && along > 0. && along < e.y * 1.35) {
          float k = (a - e.z + asin(clamp(along * sin(e.w) / r, -1., 1.))) / (2. * PI) * p.y, first = floor(k + .5);
          for (int j = 0; j < 3; j++) {
            float n = first + 1. - float(j), who = mod(n, p.y) + 100. * which, c = n / p.y * 2. * PI + e.z;
            float lean = c + PI + e.w + (hash(vec2(who, 71.)) - .5) * .08 + .022 * sin(t * 57. + who) * p.w;
            vec2 d = q - vec2(cos(c), sin(c)) * e.x, way = vec2(cos(lean), sin(lean));
            d = vec2(dot(d, vec2(-way.y, way.x)) / p.x, dot(d, way) / (e.y * (1.05 + .3 * hash(vec2(who, 72.)))));
            if (plumed(d, who)) {
              kind = 1.; f = d; id = who; row = which;
              gain = p.z * (.5 + .55 * hash(vec2(who, 73.))) * (.85 - .3 * sin(c + .7));
              break;
            }
          }
          if (kind > .5) break;
        }
      }
    }
  }

  float light = 0., tone = .2;
  if (kind > 1.5) {
    vec3 to = gaze(id, t);
    vec4 s = row < 3.5 ? (row < 1.5 ? uRowEyes[1] : row < 2.5 ? uRowEyes[2] : uRowEyes[3]) : row < 4.5 ? uRowEyes[4] : row < 5.5 ? uRowEyes[5] : uRowEyes[6];
    light = eye(f, min(blink(id, t), s.z), vec2(dot(to.xy, at), dot(to.xy, vec2(-at.y, at.x))), s.w, 0., id + uOwn, 0.) * (.85 + .05 * row);
    tone = .85;
  } else if (kind > .5) {
    light = plume(f, id) * gain;
    tone = .12 + .2 * hash(vec2(id, 8.));
  } else {
    vec2 e = q / uIris;
    if (seen(e, uOpened) && uOpened > .03) {
      vec3 to = gaze(900., t);
      light = eye(e, uOpened, to.xy * .7, .62 - .46 * uWoken, .6 * (1. - uWoken), 900. + uOwn, 1.) * mix(1.15, .7, smoothstep(.3, 1.05, length(e))) * min(1., uOpened * 4.);
      tone = .85;
    }
  }
  light *= shadow;
  float v = upto(clamp(light * 1.5 - .1, 0., 1.), uInk < .5 ? 1.5 : 1.15) * mix(1., .5, smoothstep(.6, 1.15, r * uNear));
  if (uField > 0.) v = min(1., v * 1.5);
  return vec3(1., clamp(tone + .2 * v, 0., 1.), inked(v, q));
}`,
  ],
  land: [
    'SLOPES',
    'EYES',
    'INK',
    `
uniform vec4 uWing[6], uHill[13], uWake[13]; // angle, side, reach, spread; x, y, size, turn; how risen, open, pupil, -
uniform vec3 uWave[3]; // how far out, how high

// the opened eyes and the wings are nothing but height: the lines are drawn on the sum
float height(vec2 q, float t){
  float hills = fbm(q * 2.1 + uOwn * 3.1) + .06 * noise(q * 17. + uOwn), h = .1 + (.45 + .22 * uTense) * hills + .03 * sin(q.x * 5. + q.y * 8. + t * .5);
  float d = length(q * vec2(1., 1.15));
  for (int i = 0; i < 3; i++) { float u = (d - uWave[i].x) / .063; if (abs(u) < 3.) h += uWave[i].y * exp(-u * u); }
  for (int i = 0; i < 6; i++) {
    vec4 w = uWing[i];
    vec2 p = vec2((q.x - w.y * .139) * w.y, q.y);
    float r = length(p);
    if (p.x >= -.02 && r <= w.z * 1.1) {
      float th = atan(p.y, p.x) - r / w.z * .16 * (w.x < -.2 ? 1. : w.x > .2 ? -1. : .2) + .03 * sin(r * 19. - t * 1.6 + w.x), u = (th - w.x) / w.w;
      if (abs(u) < 1.) {
        float f = (u + 1.) * 4.5, k = floor(f), e = 2. * (f - k) - 1.; // nine feathers
        float z = (w.z * (.72 + .34 * hash(vec2(k + w.y * 20., w.x * 9.))) * (1. - .12 * u * u) - r) / (.081 + r * .05);
        if (z > 0.) h += (.55 + .45 * smoothstep(.09, .335, w.w)) * sqrt(1. - e * e) * min(1., sqrt(z)) * ease(r / .26) * (.2 + .22 * r / w.z);
      }
    }
  }
  for (int i = 0; i < 13; i++) {
    vec4 l = uHill[i], w = uWake[i];
    float rough = hills - .5, c = cos(l.w), s = sin(l.w);
    vec2 p = (q - l.xy) / l.z + rough * (i == 0 ? vec2(.1, .16) : vec2(.2, .3));
    p = vec2(p.x * c + p.y * s, -p.x * s + p.y * c);
    float rr = p.x * p.x * .42 + p.y * p.y * .8;
    if (rr <= 1.2) {
      float here = ease(1.25 - rr * 1.05) * w.x, low = lower(p.x, 1.15), top = min(upper(p.x, w.y, 1.15), low);
      float lid = mix(1.15, .3, smoothstep(.3, 1.05, w.y)), dome = .55 * max(0., 1. - p.x * p.x * .6 - p.y * p.y * .9);
      float out_ = max(top - p.y, p.y - low), corner = length(vec2(abs(p.x) - 1., p.y));
      out_ = abs(p.x) < 1. ? min(out_, corner) : corner;
      float one = (out_ - .09 * lid) / (.07 * lid), two = (out_ - .3 * lid) / (.05 * lid + .01);
      float skin = .5 + dome * .75 + .2 * exp(-one * one) - .09 * exp(-two * two) + .4 * rough, to = skin;
      if (out_ < 0.) {
        vec2 g = gaze(i == 0 ? 900. : float(i) + 70., t).xy, b = vec2(p.x - g.x * .55, p.y - .02 - g.y * .36);
        float R = length(b) / .42, ball = .4 + dome * .6;
        if (R < 1.) ball += .26 * ease((1. - R) * 7.) - (R < .97 ? .13 * noise(vec2(atan(b.y, b.x) * (i == 0 ? 11. : 4.) + 40., R * 2.)) * ease((1. - R) * 4.) * ease((R - w.z) * 6.) : 0.);
        ball = mix(ball, .02, ease((w.z - R) * 9. + .5)); // the pupil is a pit
        to = mix(skin, ball, ease(-out_ * 22.));
      }
      h = mix(h, to, here);
    }
  }
  return h;
}

vec3 shape(vec2 q, float t){
  q = vec2(q.x, -q.y) / uNear;
  float h = height(q, t), far = length(q * uNear), dark = mix(1., .45, smoothstep(.7, 1.2, far));
  vec2 line = contour(h / mix(.075, .03, uDensity), .4 + 1.2 * uWidth);
  float lines = line.x * mix(.55, 1., line.y);
  // lit from the upper left; Amount: how steep it looks
  vec2 slope = vec2(dFdx(h) / dFdx(q.x), dFdy(h) / dFdy(q.y));
  float lit_ = clamp(dot(normalize(vec3(-slope * (.1 + .35 * uAmount), 1.)), vec3(-.5, -.62, .6)), 0., 1.), relief = lit_ * lit_ * (.25 + 1.3 * clamp(h, 0., 1.));
  float v = uField > 0. ? min(1., relief * 1.5 + .4 * lines) : uInk < .5 ? max(inked((relief * 1.25 - .12) * dark, q), step(.5, lines)) : uInk < 1.5 ? lines : max(relief, lines * .6);
  return vec3(1., clamp(.1 + .85 * h, 0., 1.), v * (uInk < .5 ? 1. : dark));
}`,
  ],
  strands: [
    'EYES',
    'INK',
    'MIDDLE',
    `
const int STRANDS = 22;
uniform vec4 uStrand[STRANDS], uWhip[STRANDS], uEnd[STRANDS], uEndAt[STRANDS]; // angle, length, bend, phase; the strike as it runs out along it; the eye's size, open, gain, curl; where it is
uniform float uStrands, uLong;
const float ROOT = .06;

// the angle a strand is at, u of the way out; its strike runs out along it (GenAngels.STRANDS works out u = 1 the same way)
float swung(vec4 s, vec4 w, float curl, float u){
  float k = u * 3., whip = k < 1. ? mix(w.x, w.y, k) : k < 2. ? mix(w.y, w.z, k - 1.) : mix(w.z, w.w, k - 2.), hook = max(0., u - .72);
  return s.x + (1. - .85 * whip) * (s.z * u * u / (u + .15) + .22 * sin(u * 4.2 - s.w) * u + curl * hook * hook);
}
vec2 there(vec4 s, vec4 w, float curl, float u){ float a = swung(s, w, curl, u); return vec2(cos(a), sin(a)) * (ROOT + s.y * u); }

vec3 shape(vec2 q, float t){
  q = vec2(q.x, -q.y) / uNear;
  float r = length(q), a = atan(q.y, q.x), id = 0., gain = 1., light = 0., tone = .2, size = .125 * uPuff, off = r;
  vec2 f;
  float kind = middle(q, size, t, f, id, gain);
  if (kind > 3.5) {
    vec3 to = gaze(900., t);
    light = eye(q / size, uOpened, to.xy, .6 - .42 * uWoken, .7 * (1. - uWoken), 900. + uOwn, 1.) * 1.15;
    tone = .85;
  } else if (kind > .5) light = gain > 0. ? plume(f, id) * gain : 0.;
  else {
    // from the front one to the back one, till there is something here: a hair is no more than a line
    vec2 e = vec2(0.);
    float ink = max(.0013, .6 * uPx) * (.5 + 1.1 * uWidth), dim = 1., open = 1.;
    for (int i = 0; i < STRANDS; i++) {
      if (float(i) >= uStrands || kind > .5) break;
      vec4 s = uStrand[i], w = uWhip[i], z = uEnd[i];
      float who = float(i);
      // the eye at its end, hairs whirling round it
      vec2 d = (q - uEndAt[i].xy) / z.x;
      float far = length(d);
      if (far < 1.9) {
        float lids = min(blink(who + 20., t), z.y);
        if (seen(d, lids)) { kind = 2.; e = d; id = who + 20.; dim = z.z; open = lids; break; }
        float spin = (atan(d.y, d.x) - (far - .8) * .9 * sign(z.w)) / (2. * PI) * 22., m = floor(spin + .5);
        float hair = abs(spin - m) * 2. * PI / 22. * far * z.x;
        if (far > .8 && far < 1.3 + .6 * hash(vec2(m, who)) && hair < ink * 1.3) { kind = 1.; light = .75 * z.z * (.5 + .5 * hash(vec2(m, who + 5.))); break; }
        if (far < 1.25) { kind = 1.; break; } // black round it
      }
      float u = (r - ROOT) / s.y;
      if (u > -.02 && u < 1.15) {
        if (abs(mod(a - s.x + PI, 2. * PI) - PI) < 1.02 + .13 / max(r, .02)) {
          u = clamp(u, 0., 1.);
          float here = swung(s, w, z.w, u), turned = (swung(s, w, z.w, u + .02) - here) / .02, away = mod(a - here + PI, 2. * PI) - PI;
          vec2 slope = vec2(-turned / s.y, 1. / max(r, .02)); // out, round
          float steep = length(slope);
          if (abs(away) < .13 * steep && abs(away) < 1.2) {
            // the point of the strand nearest to here
            float shift = away * r * slope.x / steep;
            u = clamp(u - shift * slope.y / steep / s.y, 0., 1.);
            vec2 p = there(s, w, z.w, u), way = normalize(there(s, w, z.w, u + .02) - p), rest = q - p;
            float stretch = sqrt(1. + pow(slope.x / slope.y, 2.)), y = dot(rest, vec2(-way.y, way.x)), out_ = abs(y);
            if (u < .999 || dot(rest, way) < 0.) {
              if (out_ < ink * 1.7) { kind = 1.; light = .95 * z.z; break; }
              if (out_ < ink * 3.2) { kind = 1.; light = 0.; break; }
              // hairs off both sides, leaning out and bending on, straighter up as it is whipped
              float whip = max(w.y, w.z), along = u * s.y * stretch + dot(rest, way) - out_ * (.72 + .7 * whip) - out_ * out_ * (5. - 3. * whip);
              float gap = max(.0155, ink * 7.), n = floor(along / gap + .5), one = n + 200. * who + (y > 0. ? 90. : 0.), from = n * gap / (s.y * stretch);
              float length_ = (.062 * sin(PI * pow(clamp(from, 0., 1.), .8)) + .013) * (.55 + .65 * hash(vec2(one, 31.))) * uLong;
              along += .0035 * sin(t * 2.1 + n * .5 + who) * out_ / .08 + .004 * uTense * sin(t * 49. + one) * out_ / .08;
              if (n > 1.5 && from < .97 && out_ < length_) {
                if (abs(along - n * gap) * .8 < ink * (1.7 - 1.1 * out_ / length_)) {
                  kind = 1.; light = (.45 + .55 * hash(vec2(one, 32.))) * mix(1.1, .55, out_ / length_) * z.z; tone = .1 + .3 * hash(vec2(one, 33.)); break;
                }
                if (out_ < .75 * length_) { kind = 1.; break; } // what lies behind doesn't show through
              }
            }
          }
        }
      }
    }
    if (kind > 1.5) {
      light = eye(e, open, gaze(id, t).xy, .56 - .32 * uWoken, 0., id + uOwn, 0.) * dim * 1.1;
      tone = .85;
    }
  }
  float v = light * 1.2;
  if (kind < .5 && uGlow * uWoken > .02) v = .2 * uGlow * uWoken * exp(-off * 2.4) * (.4 + 1.2 * noise(q * 3. + vec2(t * .06, uOwn)));
  v = upto(clamp(v * 1.2 - .06, 0., 1.), 1.1) * mix(1., .55, smoothstep(.65, 1.2, off * uNear));
  if (uField > 0.) v = min(1., v * 1.7);
  return vec3(1., clamp(tone + .2 * v, 0., 1.), inked(v, q));
}`,
  ],
});
