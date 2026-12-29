/* genscanshaders.js: the shaders of the Scan field, the Index's plates and Carapace (genscans.js). Whole shaders: they go into
 * GenShapes.CODE as strings and GenShapes.VERTEX has the vertex shaders of the marks (one for each land) and the limbs.
 *
 * Defines: nothing (adds scanMarks0–6, scanPlate, scanLimbs and scanBody to GenShapes.CODE)
 *
 * No early returns and no breaks: Direct3D's compiler has choked on those.
 */
'use strict';

{
  const NOISE = `
${GEN_HASH}
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y); }
`;

  /* The lands (GenScans.LANDS, in its order), a program each: land() → height, how near a crest (0–1: where the accent goes) */
  const LANDS = [
    // cables that branch and meet over plains
    `
float cable(vec2 p, float wide){ // 1 along the middle of a winding line, 0 past its edge
  float d = abs(noise(p) + .5 * noise(p * 2.1 + 7.3) - .75);
  return max(0., 1. - d / wide);
}
vec2 land(vec2 p){
  vec2 w = p + .9 * vec2(noise(p * .6 + 3.1), noise(p * .6 + 19.7));
  float a = cable(w * .42, .13), b = cable(w * .85 + 31., .1), c = cable(w * 1.9 + 57., .11);
  float body = sqrt(a) * .5 + sqrt(b) * .24;
  float near = max(a, max(b * .8, c * .45 * smoothstep(0., .3, a + b)));
  float rough = (noise(p * 9.) - .5) * .12 + (noise(p * 23.) - .5) * .06;
  float mound = .5 * noise(p * .5 + 71.);
  return vec2(mound + body + .07 * sqrt(c) + rough * smoothstep(.0, .25, near + .25 * smoothstep(.55, .8, noise(p * .8 + 5.))), near);
}`,
    // terraces: flat steps, one above the other, their rims lit
    `
vec2 land(vec2 p){
  vec2 w = p + .5 * vec2(noise(p * 1.1 + 3.1), noise(p * 1.1 + 19.7));
  float h = (noise(w * .42 + 3.) + .45 * noise(w * 1.05 + 9.) + .12 * noise(w * 2.7 + 23.)) * 6.5, f = fract(h);
  return vec2((floor(h) + smoothstep(0., .2, f)) * .24 + .015 * noise(p * 14.), 1. - smoothstep(0., .2, abs(f - .16)));
}`,
    // peaks: sharp ridges that run down from the tops
    `
float ridge(vec2 p){ float r = 1. - abs(2. * noise(p) - 1.); return r * r; }
vec2 land(vec2 p){
  vec2 w = p + .3 * vec2(noise(p * .9 + 3.1), noise(p * .9 + 19.7));
  float a = ridge(w * .52 + 5.), b = ridge(w * 1.15 + 31.), c = ridge(w * 2.6 + 57.);
  return vec2(a * 1.35 + (.25 + a) * (b * .5 + b * c * .28) - .25, a * .72 + a * b * .5);
}`,
    // craters, big and small, over one another
    `
vec2 pits(vec2 p, float salt){
  vec2 c = floor(p), sum = vec2(0.);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = c + vec2(float(i), float(j));
    float r = .16 + .4 * pow(hash(g + salt), 2.);
    float d = length(g + .5 + .5 * (vec2(hash(g + salt + 3.3), hash(g + salt + 8.1)) - .5) - p) / r;
    float rim = exp(-pow((d - 1.) * 4.2, 2.));
    sum += vec2((rim * .34 - .5 * (1. - smoothstep(.45, 1., d))) * r, rim * smoothstep(.2, .4, r));
  }
  return sum;
}
vec2 land(vec2 p){
  vec2 a = pits(p * .46 + 3., 1.7), b = pits(p * 1.25 + 40., 5.1);
  return vec2(a.x * 2.1 + b.x * .7 + .35 * noise(p * .5 + 71.) + .05 * noise(p * 7.), clamp(a.y + .5 * b.y, 0., 1.));
}`,
    // dunes: long waves with a slow side and a steep one
    `
vec2 land(vec2 p){
  float q = p.y * .62 + p.x * .22 + 1.5 * noise(p * vec2(.32, .26) + 7.) + .22 * noise(p * 1.3 + 40.), f = fract(q);
  float tall = .3 + .7 * noise(p * .4 + 17.);
  float wave = smoothstep(0., .74, f) * (1. - smoothstep(.74, 1., f));
  return vec2(wave * tall * .95 + .014 * sin(q * 75. + 6. * noise(p * 2.)), exp(-pow((f - .74) * 11., 2.)) * smoothstep(.3, .75, tall));
}`,
    // blocks: a town without windows, streets between
    `
vec2 land(vec2 p){
  vec2 r = vec2(p.x * .92 + p.y * .39, p.y * .92 - p.x * .39) * .9, big = floor(r), f = fract(r);
  float split = step(.45, hash(big + 9.1)); // (some are four small ones)
  vec2 g = mix(big, floor(r * 2.) * .5 + 70., split); f = mix(f, fract(r * 2.), split);
  float side = min(min(f.x, 1. - f.x), min(f.y, 1. - f.y)) / mix(1., 2., split) - .07;
  float tall = (.1 + 2.1 * pow(hash(g + 3.7), 2.2)) * (.45 + .8 * noise(g * .35 + 11.));
  float on = smoothstep(0., .1, side);
  return vec2(on * tall, on * mix(.78, 1., 1. - smoothstep(.1, .17, side)) * smoothstep(.12, .6, tall));
}`,
    // spines: thorns out of a plain
    `
vec2 land(vec2 p){
  vec2 c = floor(p * 1.15); float h = 0.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = c + vec2(float(i), float(j));
    vec2 o = g + .5 + .7 * (vec2(hash(g + 3.3), hash(g + 8.1)) - .5) - p * 1.15;
    float tall = .25 + 1.6 * pow(hash(g + 1.7), 2.);
    h = max(h, tall * pow(max(0., 1. - length(o) / (.34 + .2 * tall)), 2.3));
  }
  return vec2(h + .16 * noise(p * 1.4 + 5.) + .03 * noise(p * 9.), smoothstep(.1, .75, h));
}`,
  ];

  const marks = (land) => `
precision highp float;
attribute float aNumber;
uniform vec2 uFrom, uLens, uRing;
uniform vec3 uEye;
uniform vec4 uLook;
uniform float uCols, uStep, uSize, uLift, uSweep, uMid, uHigh, uTick, uBreak, uJolt, uFar;
varying vec4 vMark; // light, how much of the accent, the way it points (cos, sin)
varying float vLong;
${NOISE}
${land}
vec3 seen(vec3 p){ // across, up, deep
  vec3 d = p - uEye;
  float on = d.x * uLook.y + d.z * uLook.x;
  return vec3(d.x * uLook.x - d.z * uLook.y, on * uLook.w + d.y * uLook.z, on * uLook.z - d.y * uLook.w);
}
void main(){
  float line = floor(aNumber / uCols);
  vec2 cell = uFrom + vec2(aNumber - line * uCols, line), at = cell * uStep;
  float h = hash(mod(cell, 977.) + 3.3), h2 = hash(mod(cell, 911.) + 41.7);
  vec2 here = land(at), right = land(at + vec2(.03, 0.)), ahead = land(at + vec2(0., .03));
  vec2 slope = vec2(right.x - here.x, ahead.x - here.x) / .03 * uLift;
  float steep = length(slope);
  // the last bass hit runs out over the land
  float far = length(at - uEye.xz - vec2(0., 1.6)), wave = uRing.y * exp(-pow((far - uRing.x) * 1.6, 2.));
  vec3 p = vec3(at.x, here.x * uLift + wave * .22 + (h - .5) * .05 * min(steep, 1.5), at.y);
  p.xz += (vec2(h2, h) - .5) * uStep * .7 * min(1., steep);
  // a new land: the marks fly about first, whole rows of them torn aside
  p.y += (hash(vec2(h * 37., uJolt)) - .3) * 1.5 * uBreak * uBreak * step(.35, h2);
  vec3 s = seen(p);
  // a dash lies along the slope's own way up, seen from here
  vec2 way = steep > .02 ? slope / steep : vec2(.6, .8);
  vec3 s2 = seen(p + vec3(way.x, steep * .8, way.y) * .02);
  vec2 dash = s2.xy / s2.z - s.xy / s.z;
  dash = length(dash) > 1e-6 ? normalize(dash) : vec2(1., 0.);
  float light = dot(slope, normalize(vec2(-.8, .5)));
  float cloud = smoothstep(.28, .7, noise(at * .33 + 11.));
  float crest = smoothstep(.45, .95, here.y);
  float v = .07 + .15 * cloud + .24 * clamp(light, 0., 1.2) + .3 * pow(crest, 3.) - .3 * clamp(-light, 0., 1.);
  // a line sweeps from near to far
  float share = s.y / s.z * uLens.y * .5 + .5;
  float sweep = exp(-pow((share - uSweep) * 42., 2.));
  v += sweep * (.5 + .4 * uMid) + wave * .7;
  float lively = hash(vec2(h * 91., uTick));
  float hot = step(.62, h2 * .55 + .5 * crest) ;
  hot *= smoothstep(.35, .6, noise(at * 1.7 + 83.)); // in stretches, not all along
  hot = max(hot, step(.5, wave) * step(.7, h));
  v = mix(v, .5 + .5 * lively, hot * (.65 + .35 * uHigh));
  v *= .35 + .65 * smoothstep(-.1, .55, share); // darker towards the bottom, where the marks are far apart
  v *= 1. - smoothstep(6.8, 9.2, s.z / uFar); // (the land ends somewhere)
  hot = max(hot, step(1. - .3 * uBreak, h2));
  vMark = vec4(clamp(v, 0., 1.), hot, dash);
  float size = uSize / s.z * (1.3 + .8 * min(steep, 1.) + .7 * hot);
  vLong = clamp(.35 + .65 * min(steep, 1.) + .3 * hot, 0., 1.);
  gl_Position = vec4(s.xy * uLens, 0., s.z);
  float row = floor(share * 26.);
  gl_Position.x += (hash(vec2(row, uJolt + 3.)) - .5) * 1.1 * uBreak * step(.45, hash(vec2(row, uJolt + 9.))) * s.z;
  gl_PointSize = clamp(size, 1., 40.);
  if (s.z < .1 || v < .03) gl_Position = vec4(2., 2., 0., 1.);
}`;
  const mark = `
precision highp float;
uniform vec3 uInk, uHot;
varying vec4 vMark;
varying float vLong;
void main(){
  vec2 p = (gl_PointCoord - .5) * vec2(2., -2.);
  vec2 q = vec2(dot(p, vMark.zw), dot(p, vec2(-vMark.w, vMark.z)));
  q.x = max(0., abs(q.x) - .72 * vLong);
  float d = max(q.x * 1.2, abs(q.y));
  gl_FragColor = vec4(mix(uInk, uHot, vMark.y), (1. - smoothstep(.2, .42, d)) * vMark.x);
}`;
  LANDS.forEach((land, i) => {
    GenShapes.VERTEX[`scanMarks${i}`] = { at: ['aNumber'], source: marks(land) };
    GenShapes.CODE[`scanMarks${i}`] = mark;
  });

  /* A specimen: 0 a web of bone with holes, 1 long strands, 2 ribs. As under an electron microscope: edges shine */
  GenShapes.CODE.scanPlate = `
precision highp float;
uniform vec2 uDim, uAt;
uniform float uSpan, uKind, uStage, uTime, uHigh, uFlash, uBreak, uJolt;
uniform vec3 uBack, uInk, uHot;
${NOISE}
vec2 web(vec2 p){ // the two nearest of a point a square: how much nearer the first, a number of its own
  vec2 c = floor(p);
  float a = 9., b = 9., own = 0.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = c + vec2(float(i), float(j));
    vec2 o = g + .5 + .42 * vec2(sin(6.283 * hash(g + 1.7) + uTime * .11), cos(6.283 * hash(g + 9.2) + uTime * .13)) - p;
    float d = length(o);
    if (d < a) { b = a; a = d; own = hash(g + 5.5); } else b = min(b, d);
  }
  return vec2(b - a, own);
}
/* one layer: x how bright, y how solid */
vec2 tissue(vec2 p, float wide){
  vec2 v = web(p);
  float x = v.x / wide, on = 1. - smoothstep(.96, 1.04, x);
  float bend = noise(p * 2.3), fibre = noise(vec2(x * 9. + 4. * bend, dot(p, vec2(1.3, .7)) * 2.)), fine = noise(vec2(x * 31. + 9. * bend, dot(p, vec2(.7, -1.3)) * 4.));
  float skin = .1 + .3 * fibre * fibre + .2 * pow(fine, 3.) + .8 * pow(clamp(x, 0., 1.), 7.);
  float hollow = .1 * exp(-max(0., x - 1.) * 2.2); // light spilling into a hole
  return vec2(mix(hollow, skin, on), on);
}
float specimen(vec2 p){
  vec2 warp = vec2(noise(p * 1.1), noise(p * 1.1 + 13.)) * 1.1 + vec2(noise(p * 3.1 + 5.), noise(p * 3.1 + 29.)) * .34;
  float v;
  if (uKind < .5) {
    vec2 a = tissue(p * 1.5 + warp, .3), b = tissue(p * 2.9 + warp * 1.7 + 20., .2);
    v = mix(b.x * .5, a.x, a.y);
  } else if (uKind < 1.5) {
    float s = .62; vec2 r = vec2(p.x * cos(s) + p.y * sin(s), p.y * cos(s) - p.x * sin(s));
    vec2 a = tissue(r * vec2(.55, 2.3) + warp * .7, .34), b = tissue(r * vec2(.9, 4.4) + warp + 40., .22);
    v = mix(b.x * .55, a.x, a.y);
  } else {
    // ribs hung from a back, each a round bar lit at its edges
    float row = p.x * 2.6 + .8 * sin(p.y * 1.3 + p.x) + .3 * sin(p.y * 2.9), n = floor(row), f = abs(fract(row) - .5) * 2.;
    float thin = .55 - .1 * hash(vec2(n, 3.)), x = f / thin, on = 1. - smoothstep(.94, 1.04, x);
    float ends = smoothstep(0., .3, abs(p.y - floor(p.y / 4.) * 4. - 2.) - .15 - .4 * hash(vec2(n, 7.)));
    vec2 b = tissue(p * 1.7 + warp + 60., .24);
    v = mix(b.x * .6, .12 + .8 * pow(clamp(x, 0., 1.), 4.) + .12 * noise(p * vec2(9., 2.)), on * ends);
  }
  return v;
}
void main(){
  vec2 q = (gl_FragCoord.xy - .5 * uDim) / uDim.y;
  // breaking up: rows torn aside, squares of big pixels, rows that aren't there
  float row = floor(gl_FragCoord.y / uDim.y * 21.), torn = step(1. - .7 * uBreak, hash(vec2(row, uJolt)));
  q.x += (hash(vec2(row, uJolt + 5.)) - .5) * 1.3 * uBreak * torn;
  q = mix(q, (floor(q * 19.) + .5) / 19., step(1. - .6 * uBreak, hash(floor(q * 6.) + uJolt)));
  vec2 p = uAt + q * uSpan;
  p.x += (hash(vec2(floor(gl_FragCoord.y / uDim.y * 40.), floor(uTime * 20.))) - .5) * .25 * uFlash * step(.8, hash(vec2(floor(gl_FragCoord.y / uDim.y * 40.), 3.)));
  float v = specimen(p), near = specimen(p + vec2(.02, .013));
  float edge = clamp(abs(v - near) * 7., 0., 1.);
  float soft = .04 + .96 * smoothstep(0., .95, v), one = clamp(uStage, 0., 1.), two = clamp(uStage - 1., 0., 1.);
  float light = mix(soft, edge * .9 + .06, one);
  light = mix(light, .1 + edge * .9, two);
  light += (hash(gl_FragCoord.xy * .7131 + floor(mod(uTime, 9.) * 24.) * 1.731) - .5) * (.1 + .12 * uHigh);
  light *= 1. - .85 * step(1. - .4 * uBreak, hash(vec2(row, uJolt + 11.)));
  vec3 ink = mix(uInk, uHot, max(.8 * torn * uBreak, two * (.55 + .45 * smoothstep(.1, .5, light))));
  gl_FragColor = vec4(mix(uBack, ink, clamp(light * (1. + .5 * uFlash), 0., 1.)), 1.);
}`;

  GenShapes.VERTEX.scanLimbs = {
    at: ['aLimb', 'aAt'],
    source: `
precision highp float;
attribute float aLimb;
attribute vec2 aAt;
uniform vec4 uA[32], uB[32], uC[32], uE[32];
uniform vec2 uLens;
uniform vec3 uMove;
varying vec3 vNormal, vPlace;
varying vec4 vAlong; // along the limb, within its joint, its number, how lit
float thick(float u, float joints){
  float f = fract(u * joints * .9999), last = step(joints - 1., u * joints);
  float bulb = .5 + .62 * pow(sin(3.14159 * pow(f, .62)), .8);
  float collar = .2 * exp(-pow((f - .05) * 16., 2.));
  float spike = .5 + .62 * sin(min(1.5708, 3.14159 * pow(f, .62))) * (1. - smoothstep(.25, 1., f) * .985) - .485 * smoothstep(.3, 1., f);
  return mix(bulb + collar, spike, last) * mix(1., .42, u);
}
void main(){
  int i = int(aLimb + .5);
  vec4 a = uA[i], b = uB[i], c = uC[i], e = uE[i];
  float u = aAt.x, curl = abs(b.w) < .001 ? .001 : b.w, t = curl * u, turn = aAt.y * 6.2831853;
  // an arc from the root
  vec3 along = b.xyz * cos(t) + c.xyz * sin(t), out_ = c.xyz * cos(t) - b.xyz * sin(t), side = cross(b.xyz, c.xyz);
  vec3 middle = a.xyz + a.w / curl * (b.xyz * sin(t) + c.xyz * (1. - cos(t)));
  float r = c.w * thick(u, e.x), next = c.w * thick(min(1., u + .006), e.x);
  vec3 round_ = out_ * cos(turn) + side * sin(turn);
  vec3 p = middle + round_ * max(r, 0.) + uMove * vec3(1., 1., 0.);
  float slope = clamp((next - r) / (.006 * a.w), -1.6, 1.6);
  vNormal = round_ - along * slope;
  vPlace = p - vec3(0., 0., uMove.z);
  vAlong = vec4(u, fract(u * e.x * .9999), e.y, e.z);
  float deep = uMove.z - p.z;
  gl_Position = vec4(p.xy * uLens, (deep - 4.5) / 4.5 * deep, deep);
}`,
  };
  /* red: how much of the first colour, green: of the accent, blue: how much it bends what's behind, alpha: it's there */
  GenShapes.CODE.scanLimbs = `
precision highp float;
uniform float uGlint, uRun, uTime, uSoft; // uSoft: 1, more in a small picture, where fine glints would vanish
varying vec3 vNormal, vPlace;
varying vec4 vAlong;
${NOISE}
float lamp(vec3 r, vec3 at, float small){ return pow(max(dot(r, normalize(at)), 0.), small); }
void main(){
  vec3 n = normalize(vNormal), v = normalize(-vPlace);
  // the shell is a little uneven, so what it mirrors runs like oil
  float wob = noise(vec2(vAlong.x * 26. + vAlong.z, n.x * 2.5 + n.y * 1.5 + vAlong.z));
  n = normalize(n + (wob - .5) * .28 * vec3(.6, 1., .3));
  float face = max(dot(n, v), 0.), rim = pow(1. - face, 3.);
  vec3 r = reflect(-v, n);
  float joint = exp(-vAlong.y * 7.) + exp(-(1. - vAlong.y) * 9.);
  float oil = abs(sin((r.y * 2.2 + r.x * 1.4 + wob * 1.7) * 4.));
  float grey = .6 * rim + .8 * pow(1. - oil, 3.) * (.2 + joint) + .75 * smoothstep(.93, .99, r.y * .8 + r.x * .5 + .1 * wob) + .02;
  float hot = lamp(r, vec3(-.35, .75, .75), 60. / uSoft) + .9 * lamp(r, vec3(.55, -.25, .8), 90. / uSoft) + .7 * lamp(r, vec3(.1, .2, 1.), 160. / uSoft);
  float haze = lamp(r, vec3(-.35, .75, .75), 9.) * .3 + lamp(r, vec3(.55, -.25, .8), 12.) * .2;
  haze *= sqrt(uSoft);
  // a glint that runs from root to tip
  float run = exp(-pow((vAlong.x - uRun * 1.3 + .15) * 14., 2.));
  hot *= .75 + 1.6 * run;
  float back = clamp((-vPlace.z - 3.2) / 3., 0., 1.); // further back, darker
  gl_FragColor = vec4(clamp(grey * (1. - .7 * back), 0., 1.), clamp((hot * 1.5 + haze) * uGlint * vAlong.w * (1. - .6 * back) + .16 * rim, 0., 1.), rim, 1.);
}`;

  GenShapes.CODE.scanBody = `
precision highp float;
uniform sampler2D uPicture, uText;
uniform vec2 uDim, uPixel;
uniform vec3 uBack, uInk, uHot;
uniform float uClimbed, uLit, uBeat, uSeed;
${NOISE}
float text(vec2 p){ return texture2D(uText, vec2(p.x, fract(p.y - uClimbed))).r; }
void main(){
  vec2 p = gl_FragCoord.xy / uDim, o = uPixel * .5;
  vec4 s = .25 * (texture2D(uPicture, p + o) + texture2D(uPicture, p - o) + texture2D(uPicture, p + vec2(o.x, -o.y)) + texture2D(uPicture, p + vec2(-o.x, o.y)));
  // some rows brighten with the mids
  float row = floor((p.y - uClimbed) * 34.), up = step(.8, hash(vec2(row, uSeed))) * uBeat;
  float behind = text(p) * (uLit * 1.05 + .5 * up);
  float through = text(p + vec2(s.b - .4, s.b * .5) * .05) * .1 * (1. - s.b); // the shell lets a little of it through, bent
  vec3 col = mix(uBack, uInk, clamp(behind, 0., 1.));
  col = mix(col, mix(uBack * .25, uInk, clamp(through + s.r, 0., 1.)), s.a);
  col = mix(col, uHot, clamp(s.g, 0., 1.));
  col = mix(col, vec3(1.), .55 * smoothstep(.75, 1., s.g)); // the hottest points go white
  gl_FragColor = vec4(col, 1.);
}`;
}
