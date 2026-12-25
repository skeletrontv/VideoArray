/* genangelshaders.js: the shaders of the live sources' Angels style (genangels.js).
 *
 * Defines: nothing of its own; adds to GenShapes (the shared pieces EYES, INK) and GenShapes.CODE
 *
 * EYES has what every one of them is made of: `eye` (lids, ball, iris, pupil; the lids thinner the wider it is open),
 * `gaze` (where the nth eye looks: jumps with the hits and by itself, and at the viewer when it strikes) and `plume` (a
 * ragged feather). INK turns a brightness into dots or engraved lines. No marching: the Throne's wheels are worked
 * out exactly, a ray against the faces and sides of three bands, and only what is in front is shaded: one eye a pixel.
 *
 * Here y points down, as on the page it was drawn on. Uniforms besides those of genshapes.js: uTurn, uRing, uMore (the
 * wheels: GenAngels.THRONE), uTense, uJump and uJumped (the latest gaze hit: which, seconds since), uStare (seconds
 * since the strike), uOpened, uWoken, uPuff (the eye in the middle), uNear (how close), uInk, uGrain.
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
  float off = max(max(top - p.y, p.y - low), abs(p.x) < 1. ? 0. : .02 + abs(p.y));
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
  float fibre = noise(vec2(a * mix(7., 34., big) + seed, i * 3.)), base = big > .5 ? .8 : hue < .4 ? .42 : hue < .75 ? .24 : .66;
  float iris = base * (.35 + 1.25 * fibre) * (1. - .85 * smoothstep(.78, .95, i)) * mix(.5, 1., smoothstep(pupil, pupil + .25, i));
  iris *= smoothstep(pupil * (1. - .7 * blur) - .03, pupil * (1. + .9 * blur) + .03, i);
  light = i < 1. ? iris : light;
  // the upper lid's shadow, a wet light, the wet edge of the lower lid
  float from = -.62 * WIDE * open + .3 * (1. - open);
  light *= 1. - .9 * (1. - smoothstep(0., .4 * (.25 - from), p.y - from));
  light = max(light, 1. - smoothstep(.7, 1.2, length((p - vec2(-.12 + g.x * .47, -.17 + g.y * .25)) / vec2(.085, .06))));
  light *= smoothstep(.01, .05, min(p.y - top, low - p.y));
  light = max(light, .75 * (1. - smoothstep(.02, .05, abs(low - .045 - p.y))) * step(abs(p.x), .85) * step(.12, open) * step(.3, rough));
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
  // struck: all turn to the viewer within a moment, one of them late
  float late = hash(vec2(n, 17.)) * .1 + (hash(vec2(n, uOwn + 3.)) > .97 ? .45 : 0.);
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
float inked(float v, vec2 q){
  if (uField > 0. || uInk > 1.5) return v;
  if (uInk < .5) {
    vec2 c = floor(gl_FragCoord.xy);
    float level = (spread(c * .25) * .25 + spread(c * .5)) * .25 + spread(c);
    return step(level * .97 + .02, v);
  }
  // engraved: lines across, bent by what is lit
  float gap = mix(.0045, .013, uGrain), y = (q.y + .012 * sin(q.x * 5.) + .012 * v) / gap;
  float px = uPx / gap, half_ = .5 * sqrt(clamp(v, 0., 1.)) * 1.02, d = abs(fract(y) - .5);
  return v < .02 ? 0. : clamp((half_ - d) / max(px, .02) + .5, 0., 1.);
}
`,
});

Object.assign(GenShapes.CODE, {
  throne: [
    'EYES',
    'INK',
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
  if (r < size * 1.7 && seen(q / size, uOpened)) { best = 1.; kind = 4.; }
  else if (r < size * 2.4) {
    if (r < size * 1.2) { best = 1.; kind = 3.; gain = 0.; }
    for (int i = 0; i < 3; i++) {
      float row = 2. - float(i), k = a / (2. * PI) * 30. - .5 * row, n = floor(k + .5), da = (k - n) * 2. * PI / 30. + .03 * sin(t * 47. + n) * uTense;
      vec2 on = vec2(r * sin(da) / .037, (r * cos(da) - (.1 - .0185 * row) * uPuff) / ((.078 - .0167 * row) * uPuff));
      if (plumed(on, n + row * 40. + 400.)) {
        best = 1.; kind = 3.; f = on; id = n + row * 40. + 400.; gain = (.45 + .5 * hash(vec2(n, row))) * (.75 - .4 * sin(a));
        break;
      }
    }
  }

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
});
