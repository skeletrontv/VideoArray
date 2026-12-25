/* gencrucifixshaders.js: the shaders of the live sources' Crucifix style (gencrucifix.js draws with them, a screen at a time).
 *
 * Defines: nothing of its own; adds to GenShapes (the shared piece CORPUS) and GenShapes.CODE
 *
 * CORPUS has what the four share: the paper (`paper`: a place on it, y down, a screen 3 high), the figure there (`look`), lines
 * that swell (`line`), the cross, the thorns, the blood and the sign. Each design is a `vec2` of light and place on the
 * palette, light over the background. Uniforms besides those of genshapes.js: uFrom (the screen's top left corner, in pixels),
 * uUnit (pixels a unit of paper), uAt (the paper there), uShow (the figure there, and how much of it a unit is), uFinest (a
 * pixel in the figure's measure), uDot (a dot of the dither, in paper), uFine (how close lines and dots are), uHead, uBoard (the
 * sign: its middle and size), uTop (where the cross ends), uWounds, uEyes; the sound: uHalo, uWound, uJerk, uJerks (which).
 */
'use strict';

Object.assign(GenShapes, {
  CORPUS: `
uniform sampler2D uFace, uForm, uSign;
uniform vec2 uFrom, uAt, uHead;
uniform vec3 uBoard;
uniform vec4 uShow, uWounds[5];
uniform float uUnit, uFinest, uDot, uFine, uTop, uHalo, uWound, uJerk, uJerks;

vec2 paper(vec2 q){ // the picture's place → on the paper of this screen
  vec2 p = q * min(uDim.x, uDim.y) + .5 * uDim;
  return uAt + vec2(p.x - uFrom.x, uFrom.y - p.y) / uUnit;
}
vec2 figure(vec2 p){ p -= uAt; return uShow.xy + vec2(p.x, -p.y) * uShow.zw; }
vec2 on(vec2 f){ return vec2((f.x + 1.) * .5, (2.05 - f.y) / 2.1); }

struct Body { float m, s, z, d; vec3 n; }; // is there any, how lit, how far forward, how far in from the outline, its normal
vec2 form(vec2 a){ vec3 c = LOOK(uForm, (a + .5) / 1024.).rgb; return vec2((c.r * 256. + c.g) * 255. / 65535. * .8 - .4, (c.b * 255. - 128.) / 127. * .06); }
Body look(vec2 p){
  Body b;
  vec2 f = figure(p), u = on(f), a = u * 1024. - .5, i = floor(a), w = a - i;
  vec2 both = mix(mix(form(i), form(i + vec2(1., 0.)), w.x), mix(form(i + vec2(0., 1.)), form(i + vec2(1., 1.)), w.x), w.y);
  float inside = step(abs(f.x), .998) * step(abs(u.y - .5), .499);
  b.z = both.x;
  b.d = mix(-.06, both.y, inside);
  b.m = clamp(b.d / uFinest + .5, 0., 1.) * inside;
  vec3 t = texture2D(uFace, u).rgb;
  b.n.xy = t.xy * 2. - 1.;
  b.n.z = sqrt(max(0., 1. - dot(b.n.xy, b.n.xy)));
  b.s = (.78 * max(0., dot(b.n, normalize(vec3(-.6, .62, .5)))) + .34 * max(0., dot(b.n, normalize(vec3(.85, -.1, .3)))) + .12) * pow(max(t.z, .001), 1.3) * 1.35;
  return b;
}
// lines a whole number of v apart, w (0-1) of the room between them wide; a grey where they get too fine to draw
float line(float v, float w){
  float d = fwidth(v), a = abs(fract(v) - .5);
  return clamp((w * .5 - (.5 - a)) / max(d, 1e-4) + .5, 0., 1.) * clamp(2. - d * 2.2, 0., 1.) + w * clamp(d * 2.2 - 1., 0., 1.);
}
// how far inside the wooden cross
float beam(vec2 p){
  float r = .26 * (noise(vec2(p.y * 1.3, 3.)) - .5) + .1 * (noise(vec2(p.y * 7., p.x)) - .5);
  float up = p.y > uTop ? .95 - abs(p.x + r) : -1., side = .8 - abs(p.y - 7.2 + .26 * (noise(vec2(p.x * 1.3, 9.)) - .5));
  return max(up, side);
}
float board(vec2 p){ // the sign: how white, below 0 beside it
  vec2 s = (p - uBoard.xy) / uBoard.z / vec2(3.2, 1.9) + .5;
  float white = texture2D(uSign, s).r;
  return s.x > 0. && s.x < 1. && s.y > 0. && s.y < 1. ? white : -1.;
}
// blood from a wound (its place, how wide, how far it runs): in columns, each its own length, a drop at the end
float drips(vec2 p, vec4 from, float s){
  float a = (p.x - from.x + from.z) / .16, c = floor(a), r = hash(vec2(c, s * 31.));
  float x = (a - c - .5) * .16 + .03 * sin(p.y * 3. + c);
  float full = .22 + .12 * sin(uTime * .31 + r * 17.) + 1.2 * uWound * (.4 + .6 * hash(vec2(c + 7., s)));
  float to = from.w * (.25 + .75 * hash(vec2(c * 3., s))) * full * min(uAmount / .6, 1.5), d = p.y - from.y - .1 * r;
  float wide = .018 + .02 * r + .03 * smoothstep(.35, 0., to - d);
  float here = step(.42, r) * step(abs(p.x - from.x), from.z) * step(0., d) * step(.02, uAmount);
  return here * (1. - smoothstep(wide - .02, wide, length(vec2(x, max(0., d - to)))));
}
float blood(vec2 p){
  float b = 0.;
  for (int i = 0; i < 5; i++) b = max(b, drips(p, uWounds[i], float(i) + 1.));
  return b;
}
float thorns(vec2 p){
  vec2 q = p - uHead - vec2(-.08, -.68);
  q = vec2(.99 * q.x - .1 * q.y, .1 * q.x + .99 * q.y);
  float v = 0.;
  if (abs(q.x) < 1.3 && abs(q.y) < .9) {
    for (int i = 0; i < 4; i++) {
      float k = float(i), y = q.y - .28 * q.x * q.x + .11 * sin(q.x * (5. + k) + k * 2.1) * (.7 + .2 * k) - .02 * k;
      v = max(v, (1. - smoothstep(.02, .045, abs(y))) * step(abs(q.x), 1.02 - .06 * k));
    }
    for (int i = 0; i < 17; i++) {
      float k = float(i), x = -1. + k * .125, an = -1.57 + (hash(vec2(k, 1.)) - .5) * 1.7 + (k > 8. ? 3.14 * step(.6, hash(vec2(k, 2.))) : 0.);
      vec2 d = q - vec2(x, .28 * x * x + .1 * sin(x * 6.)), u = vec2(cos(an), sin(an));
      float l = .24 + .22 * hash(vec2(k, 3.)), t = dot(d, u);
      v = max(v, step(0., t) * step(t, l) * (1. - smoothstep(0., .012, abs(dot(d, vec2(-u.y, u.x))) - .042 * (1. - t / l))));
    }
  }
  return v;
}
// b over a, as much as k of it: both light and place on the palette
vec2 over(vec2 a, vec2 b, float k){ float l = mix(a.x, b.x, k); return vec2(l, mix(a.x * a.y, b.x * b.y, k) / max(l, 1e-4)); }
`,
});

Object.assign(GenShapes.CODE, {
  engraved: [
    'SLOPES',
    'CORPUS',
    `
vec3 shape(vec2 q, float t){
  vec2 p = paper(q);
  p.x += .012 * sin(p.y * 1.1 + t * .7);
  p.y += .05 * uJerk * (hash(vec2(floor(p.x * 5.), uJerks + floor(uJerk * 6.))) - .5);
  Body b = look(p);
  float w = clamp(b.s, 0., 1.);
  float one = line(p.y * 12.5 * uFine + b.z * 55. * uFine + .25 * fbm(p * 3.), clamp(pow(w, 1.25) * 1.02, 0., .9));
  float two = line((p.x + p.y) * 8.4 * uFine + b.z * 30. * uFine, clamp(w * 1.6 - 1.05, 0., .7));
  // behind him: rays from the head, a halo, the wood
  vec2 d = p - uHead;
  float r = length(d), an = atan(d.y, d.x), g = beam(p);
  float rays = line(an * 31. + .3 * fbm(p), min(.95, .1 + .55 * smoothstep(.35, 1., .5 + .5 * sin(an * 12. + t * .15)) * (1. + uHalo * .7)));
  rays *= smoothstep(1.45, 1.7, r) * exp(-r * .16) * (1. + .5 * uHalo) * (.4 + 2. * uGlow);
  bool side = abs(p.y - 7.2) < 1.3 && abs(p.x) > .95;
  float grain = line((side ? p.y * 7. + 1.6 * fbm(p * vec2(.5, 2.5)) : p.x * 7. + 1.6 * fbm(p * vec2(2.5, .5))) * mix(1., uFine, .6), .17 + .25 * fbm(p * 1.5));
  float back = g > 0. ? .47 * grain * smoothstep(0., .1, g) : .47 * rays;
  back = max(back, .7 * (1. - smoothstep(.02, .05, abs(g))));
  back = max(back, max(1. - smoothstep(.03, .05, abs(r - 1.62)), 1. - smoothstep(.01, .03, abs(r - 1.76))));
  float light = mix(back * smoothstep(.016, .02, -b.d), .93 * max(one, two), b.m);
  light = max(light, .85 * (1. - smoothstep(.003, .0055, abs(b.d))));
  vec2 c = vec2(light, 0.);
  c = over(c, vec2(1., 1.), thorns(p));
  float s = board(p + .012 * (vec2(noise(p * 6.), noise(p * 6. + 9.)) - .5) * uBoard.z);
  if (s >= 0.) c = vec2(mix(.15 * line(p.y * 9. * uFine + fbm(p * 2.), .5), .93, s), 0.);
  c = over(c, vec2(1., 1.), blood(p));
  return vec3(1., c.y, c.x);
}`,
  ],

  xray: [
    'SLOPES',
    'CORPUS',
    `
uniform sampler2D uBones, uSoft;
vec3 shape(vec2 q, float t){
  vec2 p = paper(q);
  p.x += .012 * sin(p.y * 1.1 + t * .7);
  vec2 a = p + vec2(.09 * uJerk * (hash(vec2(floor(p.y * 9.), uJerks + floor(uJerk * 6.))) - .5), 0.), u = on(figure(a));
  Body b = look(a);
  float near = step(abs(u.x - .5), .5) * step(abs(u.y - .5), .5);
  float bone = texture2D(uBones, u).r * near, soft = texture2D(uSoft, u).r * near;
  float v = b.m * (.1 + .42 * pow(1. - b.n.z, 1.4) + .1 * fbm(a * 3.)) + bone * mix(.3, .55 + .55 * fbm(a * 5. + 3.), b.m) + soft * b.m * (.12 + .75 * uGlow);
  v = v * 1.15 * (1. + .35 * uHalo) + .05 * fbm(p * .8 + t * .1) + thorns(p) * .9;
  for (int i = 0; i < 5; i++) { // the nails: through the hands and the feet
    if (i < 2 || i > 3) {
      float d = length(p - uWounds[i].xy + vec2(0., .1)), hot = (.25 + uGlow * .5) * (.5 + 1.6 * uWound * min(uAmount / .6, 1.5));
      v = max(v, 1.3 * (1. - smoothstep(.09, .13, d)) + hot * exp(-d * mix(3.2, 1.5, uWound)));
    }
  }
  float s = board(p);
  if (s >= 0.) v = max(v, .12 + .95 * s);
  // the screen it hangs on: rows, a bar of light going down, grain
  v *= .86 + .14 * sin(p.y * 70. * uFine);
  v *= 1. + .8 * exp(-abs(p.y - mod(t * 6., 34.) + 4.) * 2.);
  v += .06 * (hash(floor(p * 40.) + mod(floor(t * 20.), 97.)) - .5);
  return vec3(1., smoothstep(.5, 1.5, v), v);
}`,
  ],

  moon: [
    'SLOPES',
    'CORPUS',
    `
float bayer(vec2 a){ // 8 × 8: 0-1, each once
  float v = 0., k = 1.;
  for (int i = 0; i < 3; i++) {
    vec2 b = mod(a, 2.);
    k *= .25;
    v += k * (2. * abs(b.x - b.y) + b.y);
    a = floor(a * .5);
  }
  return v + .0078;
}
vec3 shape(vec2 q, float t){
  vec2 p = paper(q);
  float slot = uJerks + floor(uJerk * 5.), row = floor(p.y / .31);
  p.x += step(.7, hash(vec2(row, slot))) * uJerk * (hash(vec2(row + 3., slot)) - .5) * 1.6;
  vec2 cell = floor((p - uAt) / uDot), a = (cell + .5) * uDot + uAt;
  Body b = look(a);
  float r = length(a - vec2(0., 6.6)), crater = smoothstep(.5, .68, fbm(a * .55 + 4.));
  float moon = (1. - smoothstep(7.28, 7.35, r)) * clamp(.25 + 1.05 * fbm(a * .8 + 2.) + .25 * (1. - r / 7.3) - .5 * crater, .1, .97);
  float v = moon + uGlow * exp(-max(0., r - 7.3) * .6) * (1. + 1.6 * uHalo);
  v *= 1. - .8 * smoothstep(.45, .75, fbm(vec2(a.x * .35 - t * .12, a.y * 1.1)));
  // fire at the foot of it
  float foot = smoothstep(0., 1., (a.y - uWounds[4].y + 4.) / 6.);
  v = max(v, foot * (.33 + .25 * uHalo + 1.1 * fbm(vec2(a.x * 1.1, a.y * .7 + t * 1.6))));
  float s = board(a);
  if (s >= 0.) v = .97 - .95 * step(.4, s);
  bool his = b.d > 0.;
  v = his ? .02 + .95 * smoothstep(.25, 1.12, b.s) : b.d > -.006 ? 0. : v;
  if (thorns(a) > .4) v = 1.;
  float on = step(bayer(cell), clamp(v, 0., 1.) * 1.02 - .01), k = his ? 0. : 1.;
  if (blood(a) > .4) { on = 1.; k = 1.; }
  return vec3(1., k, on);
}`,
  ],

  eyes: [
    'SLOPES',
    'EYES',
    'CORPUS',
    `
uniform vec4 uEyes[13]; // where, half its width, which
vec3 shape(vec2 q, float t){
  vec2 p = paper(q);
  p.x += .012 * sin(p.y * 1.1 + t * .7) + .05 * uJerk * (hash(vec2(floor(p.y * 5.), uJerks + floor(uJerk * 6.))) - .5);
  Body b = look(p);
  float v = (b.z * (1. + .06 * sin(t * 1.6)) + .012 * sin(t * 1.6)) * 78. * mix(1., uFine, .7) + .4 * fbm(p * 2. + t * .1), big = step(mod(floor(v + .5), 5.), .5);
  float his = line(v, .11 + .11 * big + .14 * uHalo) * (.3 + .9 * b.s + .5 * big) + .05;
  float field = length((p - uHead) * vec2(.75, 1.)) - 1.8 * fbm(p * .55 + t * .05);
  float back = .45 * line(field * 2.3 * mix(1., uFine, .7) - t * .35, .05 + .06 * uHalo) * exp(-length(p - uHead) * .055) * (.55 + .45 * uHalo) * (.4 + 2. * uGlow);
  float light = max(mix(back, his, b.m), .95 * (1. - smoothstep(.003, .0055, abs(b.d)))), k = 0.;
  // the nearest eye, in a hollow of its own
  float near = 99.;
  vec4 it = vec4(0.);
  vec2 a = vec2(0.);
  for (int i = 0; i < 13; i++) {
    vec4 e = uEyes[i];
    float turned = i == 0 ? 0. : (hash(vec2(e.w, 2.)) - .5) * .7;
    vec2 o = turn(turned) * (p - e.xy) / e.z;
    float d = length(o * vec2(.8, 1.25));
    if (d < near) { near = d; it = e; a = o; }
  }
  light *= smoothstep(.85, 1.35, near);
  // each opens and shuts in its own time, and tears open with the hits
  float own = t / 3.2 + hash(vec2(it.w, 5.)), slot = floor(own), at = (own - slot) * 3.2;
  float shut = it.w > .5 && hash(vec2(slot, it.w)) < .4 ? 0. : 1., calm = shut * smoothstep(0., .25, at) * (1. - smoothstep(2.8, 3.1, at));
  float torn = uWound * step(hash(vec2(it.w, 8.)) * .5, uWound + .001);
  float open = min(blink(it.w, t), mix(it.w < .5 ? .45 : .05, .62, calm) * min(uAmount / .6, 1.) + .85 * torn * min(uAmount / .6, 1.3));
  open = min(open, 1.2);
  if (abs(a.x) < 1.35 && abs(a.y) < 1.3 && seen(a, open)) {
    vec3 g = gaze(it.w, t);
    float seenAs = eye(a, open, g.xy, mix(.5, .3, open), 0., it.w * 3.7, it.w < .5 ? 1. : 0.);
    light = min(1.1, seenAs * 1.25);
    k = smoothstep(.35, 1.05, seenAs);
  }
  return vec3(1., k, light);
}`,
  ],
});
