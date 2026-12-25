/* genstatueshaders.js: the shaders of the live sources' Statues style (genstatues.js draws with them).
 *
 * Defines: nothing (it adds to GenShapes.CODE and GenShapes.VERTEX)
 *
 * Unlike the other styles these draw triangles: a scene of its own (stone, blocks, wires, over the ground) into a texture,
 * then `statue`, a picture-sized pass like the other styles' shapes, that adds the glow, the characters, torn rows and hits.
 * The scene's colours are light, not screen values, kept as the root of an eighth, so 0–8 fits in 8 bits; alpha 0 is
 * where characters go.
 *
 * Up to two parts of a statue are made of something else (uPartA, uPartB: what, its middle, half its width, a seed; along
 * uWayA, uWayB), with a ragged edge: 1 wires, 2 blocks, 3 level lines, 4 characters.
 */
'use strict';

(() => {
  const START = `
precision highp float;
precision highp int;
#ifdef GL_EXT_shader_texture_lod
#define LOOK(picture, p) texture2DLodEXT(picture, p, 0.)
#else
#define LOOK(picture, p) texture2D(picture, p)
#endif
`;

  /* the parts: how far inside one p is (below 0: outside both), and which it is (gPart) */
  const PARTS = `
uniform vec4 uPartA, uPartB;
uniform vec3 uWayA, uWayB;
float chance(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float rough(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(chance(i), chance(i + vec3(1., 0., 0.)), f.x), mix(chance(i + vec3(0., 1., 0.)), chance(i + vec3(1., 1., 0.)), f.x), f.y),
    mix(mix(chance(i + vec3(0., 0., 1.)), chance(i + vec3(1., 0., 1.)), f.x), mix(chance(i + vec3(0., 1., 1.)), chance(i + vec3(1., 1., 1.)), f.x), f.y), f.z);
}
float within(vec3 p, vec4 part, vec3 way){
  float ragged = (rough(p * 5. + part.w) - .5) * .22 + (rough(p * 17. + part.w) - .5) * .07;
  return part.z - abs(dot(p, way) + ragged - part.y);
}
float gPart;
float parted(vec3 p){
  float a = uPartA.x > 0. ? within(p, uPartA, uWayA) : -1., b = uPartB.x > 0. ? within(p, uPartB, uWayB) : -1.;
  gPart = a >= b ? uPartA.x : uPartB.x;
  return max(a, b);
}
`;

  /* where a figure stands, and the camera */
  const PLACED = `
uniform mat4 uView, uSun;
uniform mat3 uTurned;
uniform vec3 uStands;
uniform float uTall;
uniform vec3 uFrom;
uniform float uScale;
`;

  /* the light: a warm one high on the left, a coloured one behind on the right, a little from all round */
  const LIGHT = `
uniform vec3 uEye, uKey, uRim, uRimColour, uAccent, uStone;
uniform float uMetal, uShade;
uniform vec4 uHit; // blocks burst, lines flare
uniform float uGlow;
uniform sampler2D uShadow;
vec4 light(vec3 c, float a){ return vec4(sqrt(clamp(c, 0., 8.) / 8.), a); }
float unpacked(vec4 c){ return dot(c, vec4(1., 1. / 255., 1. / 65025., 1. / 16581375.)); }
// how much of the first light gets to a place (its place in the light's own picture)
float sunny(vec3 p, float lean){
  if (uShade <= 0.) return 1.;
  float s = 0., far = p.z - .0022 - .004 * lean;
  for (int i = 0; i < 9; i++) {
    vec2 at = p.xy + (vec2(mod(float(i), 3.), floor(float(i) / 3.)) - 1.) * uShade;
    s += step(far, unpacked(LOOK(uShadow, at)));
  }
  return s / 9.;
}
vec3 shaded(vec3 stone, vec3 n, vec3 v, float open, float thin, float s){
  float nl = dot(n, uKey), nr = max(dot(n, uRim), 0.), nv = max(dot(n, v), 0.);
  vec3 sun = vec3(1.25, 1.16, 1.04);
  // light goes into marble and comes out again a little further on; into metal it doesn't
  vec3 soft = mix(smoothstep(vec3(-.30, -.17, -.11), vec3(1.05), vec3(nl)), vec3(max(nl, 0.)) * .5, uMetal);
  vec3 c = stone * sun * soft * mix(s, 1., .1) * mix(1., open, .55);
  c += stone * vec3(1., .5, .26) * exp(-thin * 13.) * (.1 + .6 * pow(max(dot(-v, uRim), 0.), 2.)) * 1.1 * open * (1. - uMetal);
  c += stone * uRimColour * nr * open * 1.1;
  c += stone * (vec3(.030, .037, .052) * (.6 + .4 * n.y) + vec3(.030, .020, .014) * max(-n.y, 0.)) * open;
  // the shine
  vec3 shine = mix(vec3(1.), stone * 5., uMetal);
  float a = mix(.035, .09, uMetal), k = mix(.045, .22, uMetal);
  float h = max(dot(n, normalize(uKey + v)), 0.), d = h * h * (a - 1.) + 1.;
  c += shine * sun * a / (3.14 * d * d) * k * max(nl, 0.) * s;
  h = max(dot(n, normalize(uRim + v)), 0.); d = h * h * (a - 1.) + 1.;
  c += shine * uRimColour * a / (3.14 * d * d) * k * nr * open;
  c += (.04 + .96 * pow(1. - nv, 5.)) * mix(vec3(.10, .12, .16), stone * 1.6 + uRimColour * stone, uMetal) * open;
  return c;
}
`;

  const STONE_IN = `
varying vec3 vPlace, vNormal, vWorld, vSun;
varying vec2 vLight;
`;

  Object.assign(GenShapes.VERTEX, {
    statueStone: {
      at: ['aPlace', 'aLight', 'aNormal'],
      source: `
attribute vec3 aPlace, aNormal;
attribute vec2 aLight;
${PLACED}${STONE_IN}
void main(){
  vec3 p = aPlace * uScale + uFrom;
  vPlace = p; vNormal = aNormal; vLight = aLight;
  vec4 w = vec4(uTurned * p * uTall + uStands, 1.);
  vWorld = w.xyz;
  vSun = (uSun * w).xyz * .5 + .5;
  gl_Position = uView * w;
}`,
    },
    statueShadow: {
      at: ['aPlace'],
      source: `
attribute vec3 aPlace;
${PLACED}
varying float vFar;
void main(){
  gl_Position = uSun * vec4(uTurned * (aPlace * uScale + uFrom) * uTall + uStands, 1.);
  vFar = gl_Position.z * .5 + .5;
}`,
    },
    /* a cube a time: aCorner is one of its corners on the three faces turned to the eye, aFace which face */
    statueBlocks: {
      at: ['aCorner', 'aFace', 'aMiddle', 'aNormal', 'aOpen'],
      source: `
precision highp float;
attribute vec3 aCorner, aFace, aMiddle, aNormal;
attribute float aOpen;
${PLACED}${PARTS}
uniform vec3 uEyeIn;
uniform vec4 uHit;
uniform float uBlock;
varying vec3 vCorner, vNormal, vWorld, vSun;
varying vec2 vLight;
varying float vChance;
void main(){
  float inside = parted(aMiddle);
  if (inside <= 0. || gPart != 2.) { // (not in a part of blocks: nowhere)
    vCorner = vNormal = vWorld = vSun = vec3(0.); vLight = vec2(0.); vChance = 0.;
    gl_Position = vec4(2., 2., 2., 1.);
  } else {
    float h = chance(floor(aMiddle / uBlock) + 3.);
    float out1 = pow(h, 5.) * smoothstep(0., .12, inside);
    vec3 c = aMiddle + aNormal * out1 * (.05 + .5 * uHit.x) + vec3(0., out1 * .12 * uHit.x, 0.);
    vec3 way = vec3(uEyeIn.x < c.x ? -1. : 1., uEyeIn.y < c.y ? -1. : 1., uEyeIn.z < c.z ? -1. : 1.);
    vec3 corner = mix(aCorner, way, aFace);
    vCorner = corner; vNormal = aFace * way; vChance = h; vLight = vec2(aOpen, inside);
    vec3 p = c + corner * uBlock * .5 * (.93 - .3 * uHit.z * step(.6, fract(h * 7.)));
    vec4 w = vec4(uTurned * p * uTall + uStands, 1.);
    vWorld = w.xyz;
    vSun = (uSun * w).xyz * .5 + .5;
    gl_Position = uView * w;
  }
}`,
    },
    statueWire: {
      at: ['aPlace', 'aNormal', 'aCorner'],
      source: `
precision highp float;
attribute vec3 aPlace, aNormal;
attribute float aCorner;
${PLACED}
uniform vec4 uHit;
uniform float uLift;
varying vec3 vPlace, vEdge;
void main(){
  vPlace = aPlace + aNormal * (uLift + uLift * 4. * uHit.y);
  vEdge = vec3(aCorner < .5, aCorner > .5 && aCorner < 1.5, aCorner > 1.5);
  gl_Position = uView * vec4(uTurned * vPlace * uTall + uStands, 1.);
}`,
    },
  });

  Object.assign(GenShapes.CODE, {
    statueShadow: `${START}
varying float vFar;
void main(){
  vec4 c = fract(clamp(vFar, 0., .9999) * vec4(1., 255., 65025., 16581375.));
  gl_FragColor = c - c.yzww * vec4(1. / 255., 1. / 255., 1. / 255., 0.);
}`,

    /* the background, and the ground a statue stands on: only its shadow, and a little light round its feet */
    statueGround: `#extension GL_EXT_shader_texture_lod : enable
${START}${LIGHT}
uniform mat4 uSun;
uniform vec2 uSize;
uniform vec3 uAhead, uRight, uUp, uBackLight;
uniform float uFloor;
void main(){
  vec2 at = gl_FragCoord.xy / uSize * 2. - 1.;
  vec3 ray = normalize(uAhead + uRight * at.x + uUp * at.y);
  vec3 c = uBackLight + uRimColour * .012 * uGlow * exp(-dot(at, at) * 1.6);
  if (uFloor > 0. && ray.y < -.001) {
    vec3 p = uEye - ray * uEye.y / ray.y;
    float r = dot(p.xz, p.xz), near = exp(-r * .16) * uFloor;
    vec3 there = (uSun * vec4(p, 1.)).xyz * .5 + .5;
    float s = uShade > 0. ? sunny(there, 0.) : smoothstep(.05, .9, r);
    c = c * (1. - .6 * (1. - s) * near) + (vec3(.022, .023, .026) * s + .002) * near;
  }
  gl_FragColor = light(c, 1.);
}`,

    statueStone: `#extension GL_EXT_shader_texture_lod : enable
#extension GL_OES_standard_derivatives : enable
${START}${PARTS}${LIGHT}${STONE_IN}
uniform mat3 uTurned;
uniform sampler2D uGrain;
uniform vec4 uLevels; // the level lines: across which way, how many
uniform vec4 uVein; // their colour, how much of them
uniform float uFine, uTime, uWidth;
float cloud(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  vec2 two = LOOK(uGrain, (i.xy + vec2(37., 17.) * i.z + f.xy + .5) / 256.).yx;
  return mix(two.x, two.y, f.z);
}
float clouds(vec3 p){ return .53 * cloud(p) + .27 * cloud(p * 2.03 + 7.) + .13 * cloud(p * 4.1 + 21.) + .07 * cloud(p * 8.3 + 3.); }
void main(){
  float inside = parted(vPlace), part = inside > 0. ? gPart : 0.;
  if (part == 2.) discard; // (the blocks are drawn by themselves)
  vec3 v = normalize(uEye - vWorld), n = normalize(uTurned * vNormal);
  float open = pow(vLight.x, 1.5), beat = .35 + 1.5 * uHit.x + .8 * uHit.y;
  vec3 stone = uStone;
  if (uVein.w > 0.) {
    vec3 p = vPlace * 1.7;
    float w = uFine > 0. ? clouds(p * 1.3) : cloud(p * 1.3);
    float a = pow(1. - abs(2. * clouds(p * 1.1 + w * 2.2) - 1.), 16.);
    float b = uFine > 0. ? pow(1. - abs(2. * clouds(p * 2.7 + w * 3. + 9.) - 1.), 22.) : 0.;
    stone *= mix(.9, 1.03, w);
    stone = mix(stone, uVein.rgb, clamp(a * .8 + b * .4, 0., 1.) * uVein.w);
  }
  // what lies deep is darker, and warmer; on bronze, green
  stone *= mix(mix(vec3(.8, .7, .58), vec3(.45, 1.1, .85), uMetal), vec3(1.), smoothstep(.1, .6, open));
  vec3 c = shaded(stone, n, v, open, vLight.y, sunny(vSun, 1. - max(dot(n, uKey), 0.)));
  float a = 1.;
  if (part == 1.) c = c * .045 + uAccent * .012;
  if (part == 3.) {
    float y = dot(vPlace, uLevels.xyz) * uLevels.w - uTime * .35, w = fwidth(y) * (.7 + 1.6 * uWidth) + .0001;
    float line = 1. - smoothstep(w * .6, w * 1.5, .5 - abs(fract(y) - .5));
    line *= clamp(1.6 - w * 1.5, 0., 1.);
    float fifth = step(mod(floor(y + .5), 5.), .5), run = exp(-6. * abs(fract(vPlace.y * .5 - uTime * .2) - .5));
    c = c * .07 + uAccent * line * (.35 + .9 * fifth) * (.5 + beat + run * uHit.y * 2.) * (.6 + uGlow);
  }
  if (part == 4.) a = 0.;
  // where a part begins it burns
  if (gPart > 0.) c += uAccent * (1. - smoothstep(0., .013, abs(inside))) * (.8 + 2.6 * uHit.x) * (.4 + 1.2 * uGlow);
  gl_FragColor = light(c, a);
}`,

    statueBlocks: `#extension GL_EXT_shader_texture_lod : enable
#extension GL_OES_standard_derivatives : enable
${START}${LIGHT}
uniform mat3 uTurned;
uniform float uTime, uWidth;
varying vec3 vCorner, vNormal, vWorld, vSun;
varying vec2 vLight;
varying float vChance;
void main(){
  vec3 v = normalize(uEye - vWorld), n = normalize(uTurned * vNormal);
  vec3 c = shaded(uStone * .86, n, v, pow(vLight.x, 1.5), 1., sunny(vSun, 1.));
  // a face's outline: the bigger of its two places that aren't the face's own
  vec3 a = abs(vCorner) * (1. - abs(vNormal));
  float edge = max(a.x, max(a.y, a.z)), w = fwidth(edge), from = .94 - .16 * uWidth;
  edge = smoothstep(from - w, from + w, edge) * clamp(1.4 - 2. * w, .15, 1.);
  float lamp = step(.8, fract(vChance * 13.7 + floor(uTime * 1.6) * .37));
  float g = .4 + 1.2 * uGlow;
  c += uAccent * (edge * (.05 + .75 * uHit.x + .4 * uHit.y) + lamp * (.12 + 1.3 * uHit.y)) * g;
  c += uAccent * (1. - smoothstep(0., .03, vLight.y)) * (.25 + uHit.x) * g;
  gl_FragColor = light(c, 1.);
}`,

    statueWire: `#extension GL_EXT_shader_texture_lod : enable
#extension GL_OES_standard_derivatives : enable
${START}${PARTS}${LIGHT}
uniform float uTime, uWidth, uAll;
varying vec3 vPlace, vEdge;
void main(){
  bool here = uAll > 0. || (parted(vPlace) > 0. && gPart == 1.);
  if (!here) discard;
  vec3 w = fwidth(vEdge), a = smoothstep(w * (.1 + 1.2 * uWidth), w * (1. + 1.7 * uWidth), vEdge);
  float e = 1. - min(a.x, min(a.y, a.z));
  e *= clamp(1.35 - 2. * max(w.x, max(w.y, w.z)), .3, 1.); // (closer together than the pixels: fainter, not solid)
  if (e < .05) discard;
  float run = pow(.5 + .5 * sin(vPlace.y * 9. - uTime * 2.5), 6.);
  float lit = uAll > 0. ? uAll * (.5 + uHit.x + uHit.y) : (gl_FrontFacing ? 1. : .16) * (.7 + uHit.x + .56 * uHit.y + run * (.4 + 1.4 * uHit.y));
  gl_FragColor = light(uAccent * e * lit * (.5 + 1.4 * uGlow), 1.);
}`,

    /* one way of a blur, a quarter of the size: the first time only what is brighter than uOver */
    statueBlur: `#extension GL_EXT_shader_texture_lod : enable
${START}
uniform sampler2D uPicture;
uniform vec2 uSize, uStep;
uniform vec3 uOver;
void main(){
  vec2 at = gl_FragCoord.xy / uSize;
  vec3 sum = vec3(0.);
  float all = 0.;
  for (int i = -6; i <= 6; i++) {
    float k = exp(-float(i * i) / 15.);
    vec3 c = LOOK(uPicture, at + uStep * float(i)).rgb;
    sum += max(c * c * 8. - uOver, 0.) * k;
    all += k;
  }
  gl_FragColor = vec4(sqrt(min(sum / all, 8.) / 8.), 1.);
}`,

    /* the picture: the scene with its glow and characters, or (uField) one value a character for pass 2 */
    statue: `#extension GL_EXT_shader_texture_lod : enable
${START}
uniform vec2 uDim, uCell, uScene, uChar;
uniform sampler2D uPicture, uBloom, uLetters;
uniform vec3 uPlain, uAccent; // (uPlain: the stone, as a colour on the screen)
uniform vec4 uHit;
uniform float uTime, uSeed, uGlow, uGlitch, uInvert, uThresh, uBlack, uWhite, uCorrupt, uField, uN, uMirror, uKinds, uSlots, uChars;
${GEN_HASH}
vec3 lit(vec2 p){ vec3 c = LOOK(uPicture, p).rgb; return c * c * 8.; }
vec3 seen(vec3 c){ // light → a screen's values
  c = clamp((c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14), 0., 1.);
  return pow(c, vec3(1. / 2.2));
}
vec2 folded(vec2 q){ // as in genshapes.js
  if (uMirror < .5) return q;
  if (uMirror < 1.5) return vec2(abs(q.x), q.y);
  if (uMirror < 2.5) return abs(q);
  float w = 3.14159265 / 3., a = abs(mod(atan(q.y, q.x) + .5 * w, w) - .5 * w);
  return length(q) * vec2(cos(a), sin(a));
}
void main(){
  vec2 p = floor(gl_FragCoord.xy) * uCell + .5 * uCell, at = p / uDim;
  // torn rows after a beat, and blocks out of place in a corrupt hit (as in genshapes.js)
  float row = floor(at.y * 48.);
  p.x += step(1. - uGlitch * .4, hash(vec2(row, uSeed))) * (hash(vec2(row, uSeed + 1.)) - .5) * uGlitch * .3 * uDim.x;
  vec2 b = floor(at * vec2(14., 10.));
  if (hash(b + floor(uTime * 8.)) < uCorrupt * .6) p += (vec2(hash(b + 3.1), hash(b + 5.7)) - .5) * .4 * uDim;
  if (uMirror > .5) p = folded((p - .5 * uDim) / min(uDim.x, uDim.y)) * min(uDim.x, uDim.y) + .5 * uDim;
  at = clamp(p / uDim, 0., 1.);
  vec2 px = 1. / uScene;
  vec3 c = lit(at);
  if (uField > 0.) { // (a character is bigger than a pixel of the scene)
    vec2 q = .25 * uCell / uDim;
    c = .25 * (lit(at + q) + lit(at - q) + lit(at + vec2(q.x, -q.y)) + lit(at + vec2(-q.x, q.y)));
  } else {
    // edges smoothed along their direction, found from the light round here
    const vec3 L = vec3(.3, .6, .1);
    vec2 d = .5 * px;
    float nw = dot(seen(lit(at + vec2(-d.x, d.y))), L), ne = dot(seen(lit(at + d)), L);
    float sw = dot(seen(lit(at - d)), L), se = dot(seen(lit(at + vec2(d.x, -d.y))), L);
    vec2 way = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
    float most = max(max(nw, ne), max(sw, se)), least = min(min(nw, ne), min(sw, se));
    if (most - least > .06) {
      way = clamp(way / (min(abs(way.x), abs(way.y)) + .02), -4., 4.) * px;
      c = .5 * (lit(at + way * .17) + lit(at - way * .17));
    }
  }
  if (uChars > 0. && uField < 1.) { // characters stand where the scene says so
    vec2 on = floor(p / uChar), inn = fract(p / uChar), mid = (on + .5) * uChar / uDim;
    vec4 there = LOOK(uPicture, mid);
    if (there.a < .5) {
      vec3 m = there.rgb * there.rgb * 8.;
      float v = pow(dot(seen(m * .9), vec3(.3, .6, .1)), .8);
      float k = floor(clamp(v * 1.05 + uHit.y * .12 * hash(on + floor(uTime * 6.)), 0., .999) * uKinds);
      float ink = LOOK(uLetters, vec2((k + clamp(inn.x, .02, .98)) / uSlots, clamp(inn.y, .02, .98))).a;
      c = uAccent * (ink * (.35 + 1.5 * v + .7 * uHit.x) + .015);
    } else if (LOOK(uPicture, at).a < .5) c = uAccent * .02;
  }
  vec3 bloom = LOOK(uBloom, at).rgb;
  c += bloom * bloom * 8. * uGlow * 1.3;
  vec3 col = seen(c * .92);
  float v = clamp(dot(col, vec3(.3, .6, .1)), 0., 1.) * (1. - uBlack);
  float plain = v;
  // contrast hits
  v = mix(v, step(.3, v), uThresh);
  v = mix(v, 1. - v, uInvert);
  v = max(v, uWhite);
  if (uField > 0.) {
    // its place on the palette: the stone at one end, what glows at the other
    float hue = clamp(1.6 * length(col / (dot(col, vec3(.34)) + .02) - uPlain / (dot(uPlain, vec3(.34)) + .02)) - .25, 0., 1.);
    gl_FragColor = vec4(clamp(floor(v * (uN - 1.) + .5), 0., uN - 1.) / 255., v > .09 ? .25 + .75 * v : 0., hue, 0.);
    return;
  }
  col *= 1. - uBlack;
  if (uThresh + uInvert + uWhite > 0.) col = mix(col * v / max(plain, .02), vec3(v), max(uInvert, max(uThresh * .6, uWhite)));
  gl_FragColor = vec4(col + (hash(floor(gl_FragCoord.xy)) - .5) / 255., 1.);
}`,
  });
})();
