/* genshapes.js: the live sources' Lines and 3D styles (generators.js has the ASCII one, and draws them all).
 *
 * Defines: GEN_STYLES, GEN_LINEWORK, GEN_FORMS, GEN_FINISHES, GEN_PALETTES, GEN_COLOUR_BY, GEN_LOOKS, GenShapes
 *
 * A shape is a piece of shader code (GenShapes.CODE) with one function: vec3 shape(vec2 q, float t) → how lit (0–1),
 * where on the palette (0–1) and how much of the background it covers (0–1). q is the place in the picture, 0 in the
 * middle, 1 the shorter side, y up; t the seconds. HEAD gives it noise, strokes and the uniforms: the sound (uBass,
 * uMid, uHigh, uPulse: 1 on a beat, then falling), uSeed (new each beat), uOwn (the recipe's, or the cell's) and the
 * sliders. TAIL does what they share: torn rows, hits, colours, and the three finishes: plain pixels, or one value a
 * character for the glyph pass of generators.js (ASCII, Pixels).
 *
 * Each shape is a program of its own, made when first needed: one big shader takes seconds to compile on some
 * graphics cards. The preview doesn't wait for one (Chrome compiles in the background); a render does.
 * The Maps style's shapes are in genmaps.js, Biology's in genbioshaders.js, Angels' in genangelshaders.js, the
 * Statues' in genstatueshaders.js, the Crucifix's in gencrucifixshaders.js, the Picture slices' in genslices.js.
 */
'use strict';

const GEN_STYLES = {
  ascii: 'ASCII',
  lines: 'Lines',
  forms: '3D',
  maps: 'Maps',
  dots: 'Pixels',
  vectors: 'Vectors',
  screens: 'Screens',
  bio: 'Biology',
  angels: 'Angels',
  statues: 'Statues',
  crucifix: 'Crucifix',
  stills: 'Picture slices',
};

/* the styles by kind, for the Live view's gallery and the Style picker: [label, the styles in it] */
const GEN_GROUPS = {
  glitch: ['Glitch', ['ascii']],
  generative: ['Generative', ['dots', 'vectors', 'lines', 'forms']],
  biology: ['Biology', ['bio']],
  angels: ['Angels', ['angels']],
  statues: ['Statues', ['statues', 'crucifix']],
  pictures: ['Pictures', ['stills']],
  interface: ['Interface', ['screens']],
  maps: ['Maps', ['maps']],
};

const GEN_LINEWORK = {
  ridges: 'Ridges',
  topo: 'Contour map',
  warp: 'Warp',
  strings: 'Strings',
  moire: 'Moiré',
  tunnel: 'Tunnel',
  terrain: 'Landscape',
  loops: 'Loops',
};
const GEN_FORMS = {
  blobs: 'Blobs',
  liquid: 'Liquid ball',
  voxels: 'Voxel blobs',
  city: 'Voxel city',
  cubes: 'Cube field',
  twist: 'Twist',
  gyroid: 'Gyroid',
};
const GEN_FINISHES = { plain: 'Plain', pixels: 'Pixels', ascii: 'ASCII' };

/* name → [label, four colours along it] ('one' and 'two' use the recipe's own) */
const GEN_PALETTES = {
  one: ['One colour'],
  two: ['Two colours'],
  fire: ['Fire', '#b3123f', '#ff3b1f', '#ff9a00', '#ffe97a'],
  ice: ['Ice', '#2b4bff', '#1fa8ff', '#6ff3ff', '#ffffff'],
  acid: ['Acid', '#00b35a', '#7dff00', '#e6ff00', '#ff4fd8'],
  neon: ['Neon', '#ff2bd6', '#8a3bff', '#1fa2ff', '#2bffd5'],
  sunset: ['Sunset', '#4b2bff', '#c02bd6', '#ff4f6d', '#ffb35c'],
  rainbow: ['Rainbow', '#ff3b3b', '#ffd23b', '#2bff88', '#3b7bff'],
  metal: ['Metal', '#4a5560', '#9aa7b3', '#e8eef2', '#ffd9a0'],
  signal: ['Red, white, blue', '#ff3a20', '#ffffff', '#ffffff', '#2f55ff'],
  phosphor: ['Phosphor', '#ff3020', '#ff8a1a', '#2bff8a', '#9affd0'],
  tactical: ['Tactical', '#8a1a28', '#ff7a4a', '#4a8098', '#f3ead8'],
  marker: ['Highlighter', '#ff3030', '#2f55ff', '#1fc45c', '#f2f2f2'],
};
/* what picks the place on the palette; the order is the shaders' uBy */
const GEN_COLOUR_BY = { shape: 'Shape', light: 'Brightness', down: 'Top to bottom', across: 'Left to right' };

/* ready-made recipes: what they set, over these: [label, settings] */
const GEN_LOOK_BASE = {
  finish: 'plain',
  mirror: 'off',
  crt: 0.4,
  every: 8,
  colour: '#f4f4f4',
  back: '#000000',
  palette: 'one',
  colourBy: 'shape',
  drift: 0,
  hits: 'off',
  glitch: 0,
  amount: 0.6,
  speed: 1,
  density: 0.5,
  width: 0.25,
  glow: 0.3,
  edges: 0.3,
  zoom: 0.45,
  lettering: 'full',
  title: '',
  play: 'drift',
  link: '',
  scroll: 'right',
  scrollSpeed: 0.4,
  start: 'map',
  ground: 'net',
  traffic: 0,
  marks: true,
  pace: 4,
  display: 'mix',
  screen: 'both',
  focus: 0.6,
  strobe: 0.6,
  streets: true,
  onZoom: 'off',
  onMove: 'off',
  onTurn: 'off',
  onPixels: 'off',
  onStrobe: 'off',
  onPick: 'off',
  onData: 'off',
  onPing: 'off',
  onCity: 'off',
  change: 'cut',
  radar: 'off',
  punch: 0.6,
  calls: 'off',
  callCount: 5,
  callShow: 'name+height+place',
  onCall: 'off',
  onCallFlicker: 'off',
  onCallDigits: 'off',
  onCallSize: 'off',
  sequence: 'off',
};
/* and what the ASCII ones set besides */
const GEN_ASCII_BASE = {
  style: 'ascii',
  pattern2: 'none',
  blend: 'diff',
  mix: 0.6,
  amount: 0.8,
  highlights: 'both',
  patches: 0.12,
  base: 0.6,
  solid: 0.2,
  chars: 'classic',
  rows: 40,
  glitch: 0.3,
};
const GEN_LOOKS = {
  ridges: ['White ridges', { style: 'lines', line: 'ridges', glow: 0 }],
  topo: ['Neon map', { style: 'lines', line: 'topo', palette: 'neon', drift: 0.2 }],
  strings: ['Plucked strings', { style: 'lines', line: 'strings', palette: 'fire', density: 0.35 }],
  grid: [
    'Sunset grid',
    { style: 'lines', line: 'terrain', palette: 'sunset', colourBy: 'down', back: '#0a0418', glow: 0.5 },
  ],
  lava: ['Lava blobs', { style: 'forms', form: 'blobs', palette: 'fire', glow: 0.6 }],
  chrome: ['Liquid metal', { style: 'forms', form: 'liquid', palette: 'metal', colourBy: 'light' }],
  voxels: ['Acid voxels', { style: 'forms', form: 'voxels', palette: 'acid', drift: 0.2 }],
  city: ['Neon city', { style: 'forms', form: 'city', palette: 'neon', edges: 0.7 }],
  asciiblob: ['ASCII blobs', { style: 'forms', form: 'blobs', finish: 'ascii', chars: 'detail', rows: 54 }],
  survey: [
    'Contour survey',
    {
      style: 'maps',
      map: 'contour',
      land: 'mountains',
      play: 'survey',
      onZoom: 'bass',
      onStrobe: 'high',
      calls: 'stream',
      onCallDigits: 'mid',
    },
  ],
  vfd: [
    'Hi-fi survey',
    {
      style: 'maps',
      map: 'contour',
      land: 'islands',
      play: 'survey',
      onZoom: 'bass',
      onStrobe: 'high',
      onData: 'mid',
      display: 'vfd',
      palette: 'two',
      colour: '#4ff0d0',
      colour2: '#ff6a2b',
      back: '#020a0a',
      glow: 0.55,
    },
  ],
  tape: [
    'Tape survey',
    {
      style: 'maps',
      map: 'relief',
      land: 'mountains',
      play: 'survey',
      onPixels: 'bass',
      onPick: 'mid',
      display: 'deck',
      colour: '#ffb347',
      back: '#0a0502',
      glow: 0.25,
    },
  ],
  volcano: [
    'Volcano slices',
    {
      style: 'maps',
      map: 'slices',
      land: 'volcano',
      density: 0.85,
      zoom: 0.3,
      play: 'survey',
      onTurn: 'mid',
      onZoom: 'bass',
      display: 'deck',
    },
  ],
  island: [
    'ASCII islands',
    {
      style: 'maps',
      map: 'heights',
      land: 'islands',
      finish: 'ascii',
      chars: 'map',
      rows: 54,
      zoom: 0.4,
      play: 'survey',
      onPixels: 'mid',
      onStrobe: 'high',
      display: 'vfd',
    },
  ],
  coast: [
    'Paper coast',
    {
      style: 'maps',
      map: 'relief',
      land: 'coast',
      colour: '#000000',
      back: '#ffffff',
      zoom: 0.5,
      play: 'survey',
      onMove: 'bass',
      onPick: 'mid',
    },
  ],
  /* maps on the beat (mapmotion.js): a fly-over, and sequences of shots */
  flyover: ['Fly-over', { style: 'maps', map: 'flight', land: 'mountains' }],
  descent: ['Descent', { style: 'maps', land: 'mountains', sequence: 'descent' }],
  glider: [
    'Night glider',
    {
      style: 'maps',
      land: 'mountroyal',
      sequence: 'glider',
      palette: 'two',
      colour: '#7dff9a',
      colour2: '#ffffff',
    },
  ],
  warroom: [
    'War room',
    { style: 'maps', land: 'coast', sequence: 'warroom', colour: '#4ff0d0', back: '#020a0a' },
  ],
  montreal: [
    'Montreal by night',
    {
      style: 'maps',
      map: 'contour',
      land: 'mountroyal',
      play: 'survey',
      onZoom: 'bass',
      onStrobe: 'high',
      calls: 'hunt',
      onCallFlicker: 'mid',
      onCallSize: 'bass',
      display: 'vfd',
      palette: 'two',
      colour: '#4ff0d0',
      colour2: '#ff6a2b',
      back: '#020a0a',
      glow: 0.5,
    },
  ],
  sites: [
    'Site finder',
    {
      style: 'maps',
      map: 'contour',
      land: 'montreal',
      play: 'survey',
      calls: 'hunt',
      onCall: 'beat',
      onCallFlicker: 'bass',
      onCallDigits: 'mid',
      onCallSize: 'bass',
      display: 'mix',
      palette: 'two',
      colour: '#ffb347',
      colour2: '#4ff0d0',
      back: '#0a0502',
      glow: 0.45,
    },
  ],
  toronto: [
    'Toronto on tape',
    {
      style: 'maps',
      map: 'relief',
      land: 'toronto',
      play: 'survey',
      onPixels: 'bass',
      onStrobe: 'high',
      onData: 'mid',
      calls: 'stream',
      onCall: 'mid',
      onCallFlicker: 'bass',
      display: 'deck',
      colour: '#ffb347',
      back: '#0a0502',
      glow: 0.25,
    },
  ],
  journey: [
    'Globe to city',
    {
      style: 'maps',
      map: 'contour',
      land: 'mountroyal',
      play: 'journey',
      ground: 'lines',
      traffic: 0.6,
      change: 'mix',
      radar: '4',
      calls: 'hunt',
      onStrobe: 'high',
      onCity: 'bass',
      onCallSize: 'bass',
      display: 'vfd',
      palette: 'two',
      colour: '#4ff0d0',
      colour2: '#ff6a2b',
      back: '#020a0a',
      glow: 0.5,
    },
  ],
  worldtour: [
    'Tour of real places',
    {
      style: 'maps',
      map: 'contour',
      land: 'tour',
      play: 'journey',
      ground: 'lines',
      traffic: 0.6,
      change: 'mix',
      onPing: 'bass',
      calls: 'hunt',
      onStrobe: 'high',
      onCity: 'mid',
      display: 'mix',
      colour: '#ffb347',
      back: '#0a0502',
      glow: 0.4,
    },
  ],
  madeup: [
    'Invented worlds',
    {
      style: 'maps',
      map: 'contour',
      land: 'worlds',
      play: 'journey',
      ground: 'lines',
      traffic: 0.6,
      change: 'mix',
      radar: '4',
      calls: 'hunt',
      onStrobe: 'high',
      onCity: 'bass',
      display: 'vfd',
      palette: 'two',
      colour: '#f2f5f0',
      colour2: '#ff3b30',
      back: '#050607',
      glow: 0.35,
    },
  ],
  wire: [
    'City rises',
    {
      style: 'maps',
      map: 'contour',
      land: 'harbour',
      play: 'city',
      ground: 'lines',
      traffic: 0.7,
      change: 'mix',
      radar: '8',
      onStrobe: 'high',
      onCity: 'bass',
      onZoom: 'mid',
      punch: 0.45,
      display: 'vfd',
      palette: 'two',
      colour: '#4ff0d0',
      colour2: '#ff6a2b',
      back: '#020a0a',
      glow: 0.4,
    },
  ],
  downtown: [
    'Downtown Montreal',
    {
      style: 'maps',
      map: 'contour',
      land: 'downtownmontreal',
      play: 'city',
      ground: 'lines',
      traffic: 0.8,
      change: 'mix',
      onStrobe: 'high',
      onCity: 'bass',
      punch: 0.4,
      lettering: 'map',
      display: 'vfd',
      palette: 'two',
      colour: '#ff3b30',
      colour2: '#ffd9cc',
      back: '#050101',
      glow: 0.4,
    },
  ],
  terrain: [
    'Endless terrain',
    {
      style: 'maps',
      map: 'flight',
      land: 'mountains',
      play: 'scroll',
      scroll: 'up',
      onCallFlicker: 'bass',
      onCallDigits: 'high',
      lettering: 'map',
      amount: 0.6,
      palette: 'two',
      colour: '#7dff9a',
      colour2: '#f4fff6',
      back: '#010502',
      glow: 0.4,
    },
  ],
  strip: [
    'Endless map',
    {
      style: 'maps',
      map: 'contour',
      land: 'coast',
      play: 'scroll',
      scroll: 'right',
      scrollSpeed: 0.2,
      zoom: 0.35,
      hud: 'targets',
      glow: 0.2,
      landPulse: 0.6,
    },
  ],
  seek: [
    'Zoom-in map',
    {
      style: 'maps',
      map: 'contour',
      land: 'mountains',
      play: 'seek',
      zoom: 0,
      callCount: 6,
      glow: 0.2,
    },
  ],
  radar: [
    'Radar map',
    {
      style: 'maps',
      map: 'contour',
      land: 'harbour',
      play: 'survey',
      change: 'mix',
      radar: '4',
      onPing: 'bass',
      onZoom: 'mid',
      display: 'deck',
      colour: '#7dff9a',
      back: '#020803',
      glow: 0.5,
    },
  ],
  panels: [
    'Maps and data panels',
    {
      style: 'maps',
      map: 'auto',
      land: 'mountains',
      play: 'survey',
      onZoom: 'bass',
      onStrobe: 'high',
      screen: 'mix',
      glow: 0.45,
    },
  ],
  /* Glitch */
  noise: ['Drifting noise', { ...GEN_ASCII_BASE, pattern: 'noise', chars: 'detail', rows: 54 }],
  rain: [
    'Green rain',
    { ...GEN_ASCII_BASE, pattern: 'rain', colour: '#3dff74', chars: 'binary', highlights: 'always' },
  ],
  tear: ['Torn signal', { ...GEN_ASCII_BASE, pattern: 'tear', chars: 'blocks', glitch: 0.6, hits: 'often' }],
  badtape: [
    'Bad tape',
    { ...GEN_ASCII_BASE, pattern: 'vhs', chars: 'blocks', palette: 'neon', rows: 48, glitch: 0.4 },
  ],
  shards: [
    'Shards',
    { ...GEN_ASCII_BASE, pattern: 'shards', pattern2: 'stretch', highlights: 'always', rows: 48 },
  ],
  wires: [
    'Wire collage',
    { ...GEN_ASCII_BASE, pattern: 'collage', pattern2: 'wireframe', blend: 'max', rows: 60 },
  ],
  chaos: [
    'Glitch storm',
    { ...GEN_ASCII_BASE, pattern: 'auto', pattern2: 'auto', hits: 'chaos', every: 4, glitch: 0.7 },
  ],
  /* Generative: pixels */
  trails: ['Pixel trails', { style: 'dots', dots: 'trails', palette: 'signal' }],
  barcode: ['Barcode', { style: 'dots', dots: 'barcode' }],
  sprites: ['Sprite swarm', { style: 'dots', dots: 'sprites', palette: 'neon' }],
  halftone: ['Halftone', { style: 'dots', dots: 'halftone', palette: 'ice' }],
  mosaic: ['Poster mosaic', { style: 'dots', dots: 'mosaic', palette: 'tactical', density: 0.4 }],
  leds: ['LED wall', { style: 'dots', dots: 'leds', palette: 'fire' }],
  dotkaleido: [
    'Pixel kaleidoscope',
    { style: 'dots', dots: 'trails', palette: 'neon', mirror: 'six', density: 0.7 },
  ],
  /* Generative: vectors */
  circuit: ['Mirror circuit', { style: 'vectors', vector: 'circuit', palette: 'rainbow', drift: 0.3 }],
  rings: ['Orbit rings', { style: 'vectors', vector: 'rings', palette: 'phosphor' }],
  network: ['Network', { style: 'vectors', vector: 'network', palette: 'ice' }],
  weave: ['Weave', { style: 'vectors', vector: 'weave', palette: 'neon' }],
  tiles: ['Shape poster', { style: 'vectors', vector: 'tiles', palette: 'tactical', glow: 0 }],
  polygons: ['Polygon tunnel', { style: 'vectors', vector: 'polygons', palette: 'sunset' }],
  field: ['Vector field', { style: 'vectors', vector: 'field', palette: 'acid' }],
  /* Interface */
  mission: [
    'Mission control',
    { style: 'screens', desk: 'mission', panes: '8', palette: 'phosphor', back: '#06040c' },
  ],
  code: ['Code grid', { style: 'screens', desk: 'code', palette: 'marker', crt: 0, glow: 0.15, every: 4 }],
  nodes: [
    'Node windows',
    { style: 'screens', desk: 'nodes', panes: '8', palette: 'tactical', back: '#02020c', crt: 0.2, every: 4 },
  ],
  cad: [
    'CAD drafting',
    {
      style: 'screens',
      desk: 'cad',
      panes: '8',
      palette: 'two',
      colour: '#4f7ba6',
      colour2: '#ffffff',
      crt: 0.15,
      glow: 0.15,
    },
  ],
  cadred: [
    'CAD red light',
    {
      style: 'screens',
      desk: 'cad',
      panes: '8',
      palette: 'two',
      colour: '#ff2a1a',
      colour2: '#ffd0b0',
      crt: 0.6,
      glow: 0.5,
    },
  ],
  console: ['Control desk', { style: 'screens', desk: 'console', panes: '8', palette: 'neon', crt: 0.2 }],
  hud: ['Target finder', { style: 'screens', desk: 'hud', palette: 'phosphor' }],
  popups: ['Pop-up windows', { style: 'screens', desk: 'popups', palette: 'signal', crt: 0.3, glow: 0.15 }],
  desktop: ['Tiled desktop', { style: 'screens', desk: 'desktop', scans: true, crt: 0, glow: 0, every: 4 }],
  desktopred: [
    'Tiled desktop, red',
    { style: 'screens', desk: 'desktop', scans: true, palette: 'signal', crt: 0.25, glow: 0, every: 4 },
  ],
  scanfield: [
    'Scan field',
    {
      style: 'screens',
      desk: 'field',
      palette: 'two',
      colour: '#c9c9c4',
      colour2: '#ffb01f',
      crt: 0,
      glow: 0.2,
      every: 4,
    },
  ],
  scanred: [
    'Scan field, red',
    { style: 'screens', desk: 'field', colour: '#ff3a22', crt: 0.15, glow: 0.25, every: 4, terrain: 'mixed' },
  ],
  index: [
    'Index',
    {
      style: 'screens',
      desk: 'index',
      panes: '8',
      palette: 'two',
      colour: '#f0eeec',
      colour2: '#e8142c',
      crt: 0,
      glow: 0.1,
    },
  ],
  carapace: [
    'Carapace',
    {
      style: 'screens',
      desk: 'carapace',
      palette: 'two',
      colour: '#b8b2b0',
      colour2: '#ff2d12',
      crt: 0,
      glow: 0.35,
    },
  ],
  desks: ['Every screen', { style: 'screens', desk: 'auto', panes: '8', palette: 'phosphor', every: 16 }],
};

/* The shaders below, and those other files add to CODE, must also get through Direct3D's compiler: Chrome on Windows
   translates them for it. Ways out of the middle (an early return in a function, called from one with its own) once
   kept it busy until it ran out of stack, which took Chrome's graphics process down, and after a few times Chrome gives
   no page the graphics card. So: a loop only finds the place and leaves with break; what is there is worked out after
   it, once; and pictures are read with LOOK (tools/liveview-test.js checks the loops). */
const GenShapes = {
  HEAD: `
#extension GL_EXT_shader_texture_lod : enable
precision highp float;
uniform vec2 uDim, uCell;
uniform float uPx, uTime, uBass, uMid, uHigh, uPulse, uSeed, uTurns, uOwn, uAmount, uDensity, uWidth, uGlow, uEdges, uGlitch;
uniform float uInvert, uThresh, uBlack, uWhite, uCorrupt, uFreeze, uBy, uDrift, uField, uN, uFlat, uMirror;
uniform vec3 uStops[4], uBack;
const float PI = 3.14159265;
// a picture's value at p, the same anywhere in a shader (texture2D compares with the pixels next to it)
#ifdef GL_EXT_shader_texture_lod
#define LOOK(picture, p) texture2DLodEXT(picture, p, 0.)
#else
#define LOOK(picture, p) texture2D(picture, p)
#endif
${GEN_HASH}
float hash3(vec3 p){ return hash(p.xy + p.z * vec2(7.31, 3.77)); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y); }
${GEN_LAP}
float fbm(vec2 p){ return .55 * noise(p) + .28 * noise(p * 2.03 + vec2(17.1, 9.2)) + .17 * noise(p * 4.1 + vec2(3.7, 28.3)); }
vec3 gLight; // where the light is: moved with the eye, so it stays over your shoulder
mat2 turn(float a){ float s = sin(a), c = cos(a); return mat2(c, -s, s, c); }
// half a line's width: a share of the picture, never thinner than a pixel can show
float thick(){ return max(.0008 + .012 * uWidth * uWidth, .6 * uPx); }
// a line d away: its core, and its glow
float stroke(float d){ float w = thick(); return max(1. - smoothstep(w - .5 * uPx, w + uPx, d), uGlow * .55 * exp(-d / (.006 + .03 * uGlow))); }
// further from a line than this there is nothing to see of it: not its core, and its glow is under a level
float glowing(){ return max(thick() + uPx, uGlow > 0. ? 6.5 * (.006 + .03 * uGlow) : 0.); }
// a surface with normal n seen along rd: lit from above on one side, its rim caught by uGlow
float lit(vec3 n, vec3 rd){
  float d = dot(n, gLight), s = pow(max(dot(reflect(-gLight, n), -rd), 0.), 24.);
  return .18 + .12 * d + .6 * max(d, 0.) + .5 * s + uGlow * .8 * pow(1. - max(dot(n, -rd), 0.), 3.);
}
// a cube's face with its edges drawn: f, the place on it (0-1 each way); px, a pixel's size there
float faced(float light, vec2 f, float px){
  vec2 e = min(f, 1. - f);
  float edge = 1. - smoothstep(.03, .05 + px, min(e.x, e.y));
  return mix(light, 1., edge * uEdges) * mix(1., .08 + .92 * edge, max(0., uEdges * 2. - 1.));
}
`,

  TAIL: `
vec3 palette(float x){
  x = 1. - abs(1. - mod(x + uDrift, 2.)); // there and back, so it can move along for ever
  x *= 3.;
  return x < 1. ? mix(uStops[0], uStops[1], x) : x < 2. ? mix(uStops[1], uStops[2], x - 1.) : mix(uStops[2], uStops[3], x - 2.);
}
vec2 folded(vec2 q){ // the picture over itself: left and right, all four quarters, or six slices of a cake
  if (uMirror < .5) return q;
  if (uMirror < 1.5) return vec2(abs(q.x), q.y);
  if (uMirror < 2.5) return abs(q);
  float w = PI / 3., a = abs(mod(atan(q.y, q.x) + .5 * w, w) - .5 * w);
  return length(q) * vec2(cos(a), sin(a));
}
void main(){
  vec2 p = floor(gl_FragCoord.xy) * uCell + .5 * uCell, at = p / uDim;
  // torn rows after a beat, and blocks out of place in a corrupt hit
  float row = floor(at.y * 48.);
  p.x += step(1. - uGlitch * .4, hash(vec2(row, uSeed))) * (hash(vec2(row, uSeed + 1.)) - .5) * uGlitch * .3 * uDim.x;
  vec2 b = floor(at * vec2(14., 10.));
  if (hash(b + floor(uTime * 8.)) < uCorrupt * .6) p += (vec2(hash(b + 3.1), hash(b + 5.7)) - .5) * .4 * uDim;
  vec3 s = shape(folded((p - .5 * uDim) / min(uDim.x, uDim.y)), uFreeze > 0. ? uFreeze : uTime);
  float light = clamp(s.x, 0., 1.), cover = clamp(s.z, 0., 1.) * (1. - uBlack), v = light * cover;
  // contrast hits
  v = mix(v, step(.3, v), uThresh);
  v = mix(v, 1. - v, uInvert);
  v = max(v, uWhite);
  float k = clamp(s.y, 0., 1.);
  if (uField > 0.) { // one value a character (generators.js, pass 2), brighter: characters come out darker
    v = mix(v, sqrt(v), cover);
    gl_FragColor = vec4(clamp(floor(v * (uN - 1.) + .5), 0., uN - 1.) / 255., v > .01 ? max(uFlat, .25 + .75 * v) : 0., k, 0.);
    return;
  }
  vec3 col = palette(uBy < .5 ? k : uBy < 1.5 ? v : uBy < 2.5 ? 1. - at.y : at.x);
  bool hit = uThresh + uInvert + uWhite > 0.;
  gl_FragColor = vec4(hit ? mix(uBack, mix(col, vec3(1.), uWhite), v) : mix(uBack, col * light, cover), 1.);
}
`,

  /* where the blobs are now (blobs, voxels) and how far p is from them */
  BLOBS: `
vec4 ball[7];
void place(float t){
  for (int i = 0; i < 7; i++) {
    float f = float(i), h = hash(vec2(f, uOwn));
    vec3 c = vec3(sin(t * CYC(.31 + h * .4) + f * 2.1), sin(t * CYC(.43 + h * .3) + f * 4.3), sin(t * CYC(.37 - h * .2) + f * 1.3));
    ball[i] = vec4(c * vec3(1.05, .75, .75) * (.45 + .6 * uAmount), (.2 + .3 * h) * (.85 + .35 * uBass) + .12 * uPulse * step(.5, hash(vec2(f, uSeed))));
  }
}
float blobs(vec3 p){
  float d = 9.;
  for (int i = 0; i < 7; i++) {
    float e = length(p - ball[i].xyz) - ball[i].w, h = clamp(.5 + .5 * (d - e) / .38, 0., 1.);
    d = mix(d, e, h) - .38 * h * (1. - h);
  }
  return d;
}
`,

  /* marching a ray to where map(p) is 0, for the shapes that define map: shape() through 'march' */
  MARCH: `
vec3 march(vec3 ro, vec3 rd, float reach, float far){
  // only inside the ball the shape is in
  float b = dot(ro, rd), c = dot(ro, ro) - reach * reach, h = b * b - c, near = 9.;
  if (h < 0.) return vec3(0.);
  h = sqrt(h);
  float halo = uGlow * .5 * smoothstep(0., 1., h); // gone at the ball's edge
  float x = max(0., -b - h), end = min(far, -b + h);
  for (int i = 0; i < 56; i++) {
    float d = map(ro + rd * x);
    near = min(near, d);
    if (d < .0015 * x || x > end) break;
    x += d * .85;
  }
  if (x > end) return vec3(1., .5, halo * exp(-near * 7.));
  vec3 p = ro + rd * x;
  vec2 e = vec2(.004, -.004);
  vec3 n = normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
  float rim = pow(1. - max(dot(n, -rd), 0.), 2.);
  float light = mix(lit(n, rd), smoothstep(.25, .7, rim), max(0., uEdges * 1.6 - .6));
  return vec3(light, .5 + .5 * dot(n, normalize(vec3(.5, .8, .3))), 1.);
}
`,

  /* name → its code: [the shared parts it uses…, its own] */
  CODE: {
    /* rows of hills, each hiding those behind it */
    ridges: [
      `
float hill(float x, float i, float t){
  float n = LAPS(x * 7. + i * 1.7 + uOwn, i * .31, .5) * LAPS(x * 17. - i * 2.3, i, .8);
  float edge = exp(-x * x * 7.);
  return edge * (n * (.12 + .5 * uAmount) * (.6 + .7 * uBass + .3 * uPulse) + .02 * uHigh * noise(vec2(x * 90., i + floor(t * 20.))));
}
vec3 shape(vec2 q, float t){
  float n = floor(mix(14., 64., uDensity)), gap = .84 / n, from = floor((q.y + .46 - .3) / gap);
  float s = 0., at = 0.;
  for (int k = 0; k < 24; k++) { // from the nearest row that can reach up here
    float i = max(from, 0.) + float(k), base = -.46 + i * gap;
    if (i >= n || base > q.y + .05) break;
    float h = hill(q.x, i, t), d = q.y - base - h;
    if (abs(d) < .05) {
      float one = stroke(abs(d) / sqrt(1. + pow((hill(q.x + .002, i, t) - h) / .002, 2.)));
      if (one > s) { s = one; at = i / n; }
    }
    if (d < 0.) break; // behind this hill
  }
  return vec3(1., at, s);
}`,
    ],

    /* the level lines of slowly changing hills */
    topo: [
      `
float field(vec2 q, float t){ return fbm(q * 2.4 + uOwn + WAY(.06, -.04)) + .25 * uAmount * noise(q * 7. + WAY(-.15, -.15)) + .06 * uPulse * noise(q * 3. + uSeed); }
vec3 shape(vec2 q, float t){
  float k = mix(6., 34., uDensity), f = field(q, t);
  vec2 g = vec2(field(q + vec2(.002, 0.), t) - f, field(q + vec2(0., .002), t) - f) / .002;
  float level = floor(f * k), d = abs(fract(f * k) - .5) / max(k * length(g), .5);
  float s = stroke(d) * (mod(level, 5.) < .5 ? 1. : .55 + .45 * uBass);
  return vec3(1., clamp(f * 1.6 - .45, 0., 1.), s);
}`,
    ],

    /* parallel lines pulled out of shape */
    warp: [
      `
float field(vec2 q, float t){
  q *= turn(uOwn + .15 * sin(t * CYC(.1)));
  vec2 w = vec2(noise(q * 2.2 + vec2(0., uOwn) + WAY(.13, 0.)), noise(q * 2.2 + vec2(uOwn, 0.) + WAY(0., -.11))) - .5;
  float bulge = exp(-dot(q, q) * 9.) * (.15 * uPulse + .25 * uBass);
  return q.y * (1. - bulge) + (.1 + .9 * uAmount) * (noise(q * 1.8 + w * 2.5 + WAY(.1, .1)) - .5);
}
vec3 shape(vec2 q, float t){
  float k = mix(10., 70., uDensity), f = field(q, t);
  vec2 g = vec2(field(q + vec2(.002, 0.), t) - f, field(q + vec2(0., .002), t) - f) / .002;
  float d = abs(fract(f * k) - .5) / max(k * length(g), .5);
  return vec3(1., clamp(f + .5, 0., 1.), stroke(d) * min(1., .45 + length(g)));
}`,
    ],

    /* strings held at both sides, plucked by the beats */
    strings: [
      `
float bow(float x, float i, float t){
  float h = hash(vec2(i, uOwn)), mode = 1. + floor(h * 5.), hit = step(.45, hash(vec2(i, uSeed)));
  float band = h < .4 ? uBass : h < .7 ? uMid : uHigh;
  float swing = (.1 + .8 * band + 1.3 * uPulse * hit) * (.25 + uAmount);
  return swing * sin(PI * mode * x) * sin(t * CYC(5. + 9. * h) + i) + .15 * uAmount * sin(PI * (mode + 6.) * x) * sin(t * CYC(13.) + i * 2.);
}
vec3 shape(vec2 q, float t){
  float n = floor(mix(5., 40., uDensity)), x = clamp(q.x * min(uDim.x, uDim.y) / uDim.x + .5, 0., 1.);
  float y = (q.y + .5) * n - .5, s = 0., k = 0.;
  for (int j = -2; j <= 2; j++) {
    float i = floor(y + .5) + float(j);
    float at = bow(x, i, t), slope = (bow(x + .002, i, t) - at) / .002 / n;
    float one = i < 0. || i >= n ? 0. : stroke(abs(y - i - at) / n / sqrt(1. + slope * slope));
    if (one > s) { s = one; k = i / max(n - 1., 1.); }
  }
  return vec3(1., k, s);
}`,
    ],

    /* two sets of rings sliding over each other */
    moire: [
      `
float rings(vec2 q, float k, float t){
  float f = length(q) * k - t;
  return stroke(abs(fract(f) - .5) / k);
}
vec3 shape(vec2 q, float t){
  float k = mix(12., 60., uDensity);
  vec2 a = vec2(sin(t * CYC(.23) + uOwn), cos(t * CYC(.19))) * (.05 + .35 * uAmount), b = -a.yx * (1. + .5 * uBass);
  float one = rings(q - a, k, t * LAP(.5) + uPulse * .5), two = rings((q - b) * turn(t * (CYC(.1) * .5)) * vec2(1., 1. + .3 * uAmount), k, -t * LAP(.4));
  return vec3(1., clamp(.5 + length(q - a) - length(q - b), 0., 1.), abs(one - two));
}`,
    ],

    /* a tube of rings and rails, bending away */
    tunnel: [
      `
vec3 shape(vec2 q, float t){
  vec2 c = vec2(sin(t * CYC(.31) + uOwn), cos(t * CYC(.27))) * .22 * uAmount, p = q;
  for (int i = 0; i < 3; i++) p = q - c * (1. - smoothstep(0., .6, length(p))); // further in, further over
  float corner = .5 + .5 * sin(t * CYC(.13) + uOwn), r = max(mix(length(p), max(abs(p.x), abs(p.y)), corner), .004);
  float k = mix(2., 7., uDensity), pace = LAP(.5 * k) / k, z = .22 / r + t * pace + uPulse * .12, n = floor(mix(6., 28., uDensity));
  float ring = abs(fract(z * k) - .5) / k * r * r / .22;
  float a = (atan(p.y, p.x) + .4 * uAmount * sin(z * .7 + t * MORE(CYC(.35) - .7 * pace))) / (2. * PI) * n, rail = abs(fract(a) - .5) / n * 2. * PI * r;
  float s = max(stroke(ring), stroke(rail) * .7) * smoothstep(.01, .16, r) * (.7 + .5 * uBass);
  return vec3(1., fract(z * .12 + t * MORE(LAP(.06) - .12 * pace)), s);
}`,
    ],

    /* a grid laid over hills, flown over */
    terrain: [
      `
float ground(vec2 p){
  float side = smoothstep(.3, 4., abs(p.x));
  return (LAID(p, .55, uOwn, 1.3) * 1.5 + .4 * LAID(p, 1.7, 0., 1.3)) * side * (.2 + 1.2 * uAmount) * (.8 + .4 * uBass);
}
vec3 shape(vec2 q, float t){
  vec3 ro = vec3(.6 * sin(t * CYC(.11)), 1.5, t * 1.3), rd = normalize(vec3(q.x, q.y - .12, .75));
  float x = .4, was = x;
  vec2 gap = vec2(mix(1.1, .3, uDensity));
  gap.y = EVEN(gap.y, 1.3);
  float most = 1.9 * (.2 + 1.2 * uAmount) * (.8 + .4 * uBass) + 1e-3; // no hill is higher
  bool hit = false;
  for (int i = 0; i < 60; i++) {
    vec3 p = ro + rd * x;
    if (p.y < most) hit = p.y < ground(p.xz);
    if (hit || x > 22. || (p.y >= most && rd.y >= 0.)) break; // (looking up over them all)
    was = x;
    x += .07 + x * .055;
  }
  if (!hit) return vec3(1., 0., 0.);
  for (int j = 0; j < 5; j++) { float mid = .5 * (was + x); vec3 p = ro + rd * mid; if (p.y < ground(p.xz)) x = mid; else was = mid; }
  vec3 p = ro + rd * x;
  vec2 e = abs(fract(p.xz / gap) - .5) * gap;
  // how flat the ground lies to the eye there: lines across it draw closer together
  float up = ground(p.xz), w = 1. / x;
  vec2 g = vec2(ground(p.xz + vec2(.02, 0.)) - up, ground(p.xz + vec2(0., .02)) - up) / .02;
  float flat_ = clamp(abs(dot(vec3(-g.x, 1., -g.y), rd)), .04, 1.);
  vec2 near = (.5 * gap - e) * w * vec2(flat_ / length(vec2(flat_, rd.y - g.y * rd.z)), flat_);
  return vec3(1., clamp(p.y * .55, 0., 1.), max(stroke(near.x), stroke(near.y)) * exp(-x * .09) * 1.25);
}`,
    ],

    /* one long curve winding round itself, turning in space */
    loops: [
      `
vec3 curve(float a, float t){
  float m = 2. + floor(hash(vec2(uOwn, 1.)) * 3.), n = m + 1. + floor(uDensity * 3.);
  vec3 p = vec3(sin(m * a + t * CYC(.3)), sin(n * a), cos((m + n) * .5 * a + t * CYC(.2))) * (.75 + .25 * sin(a * 5. + t * CYC(1.)) * uAmount * (.3 + uBass + uPulse));
  p.xz *= turn(t * CYC(.25)); p.yz *= turn(.5 + .2 * sin(t * CYC(.2)));
  return p * .36;
}
vec3 shape(vec2 q, float t){
  float best = 9., k = 0., deep = 0.;
  vec3 a = curve(0., t);
  a.xy /= 1. - .6 * a.z;
  for (int i = 1; i <= 110; i++) {
    float f = float(i) / 110.;
    vec3 b = curve(f * 2. * PI, t);
    b.xy /= 1. - .6 * b.z;
    vec2 u = b.xy - a.xy, w = q - a.xy;
    float h = clamp(dot(w, u) / max(dot(u, u), 1e-6), 0., 1.), d = length(w - u * h);
    if (d < best) { best = d; k = f; deep = mix(a.z, b.z, h); }
    a = b;
  }
  return vec3(1., 1. - abs(1. - 2. * k), stroke(best) * clamp(.65 + deep, .25, 1.));
}`,
    ],

    blobs: [
      'BLOBS',
      `
float map(vec3 p){ return blobs(p) + max(0., uDensity - .5) * .07 * sin(p.x * 14.) * sin(p.y * 14.) * sin(p.z * 14.); }`,
      'MARCH',
      `
vec3 shape(vec2 q, float t){
  place(t);
  vec3 ro = vec3(0., 0., 4.), rd = normalize(vec3(q * .8, -1.));
  gLight = normalize(vec3(-.5, .8, .6));
  ro.xz *= turn(t * CYC(.2)); rd.xz *= turn(t * CYC(.2)); gLight.xz *= turn(t * CYC(.2));
  return march(ro, rd, 2.1, 7.);
}`,
    ],

    /* a ball of something heavy: waves run over it, beats raise spikes */
    liquid: [
      `
float gT;
float map(vec3 p){
  float r = length(p);
  vec3 n = p / max(r, .001);
  float f = mix(2.5, 9., uDensity);
  float w = sin(n.x * f + gT * CYC(1.)) * sin(n.y * f * 1.1 + gT * CYC(1.3)) * sin(n.z * f * .9 - gT * CYC(.8));
  float fine = sin(n.x * f * 2.3 - gT * CYC(2.)) * sin(n.y * f * 2.1 + gT * CYC(1.)) * sin(n.z * f * 2.2);
  return (r - .95 - .12 * uBass - (.06 + .38 * uAmount) * w * (.7 + .5 * uBass) - .3 * uPulse * uAmount * abs(fine)) * .55;
}`,
      'MARCH',
      `
vec3 shape(vec2 q, float t){
  gT = t + uOwn;
  vec3 ro = vec3(0., 0., 4.), rd = normalize(vec3(q * .8, -1.));
  gLight = normalize(vec3(-.5, .8, .6));
  ro.xz *= turn(t * CYC(.3)); rd.xz *= turn(t * CYC(.3)); gLight.xz *= turn(t * CYC(.3));
  ro.xy *= turn(t * CYC(.1)); rd.xy *= turn(t * CYC(.1)); gLight.xy *= turn(t * CYC(.1));
  return march(ro, rd, 1.75, 7.);
}`,
    ],

    /* the blobs again, built of cubes */
    voxels: [
      'BLOBS',
      `
vec3 shape(vec2 q, float t){
  place(t);
  vec3 ro = vec3(0., 1.6, 4.), rd = normalize(vec3(q.x * .85, q.y * .85 - .4, -1.));
  float a = t * CYC(.22);
  ro.xz *= turn(a); rd.xz *= turn(a);
  rd += step(abs(rd), vec3(1e-4)) * 1e-4;
  float half_ = floor(mix(5., 15., uDensity)), size = 1.7 / half_;
  vec3 t0 = (-1.7 - ro) / rd, t1 = (1.7 - ro) / rd, lo = min(t0, t1), hi = max(t0, t1);
  float x = max(lo.x, max(lo.y, lo.z)), end = min(hi.x, min(hi.y, hi.z));
  if (x > end) return vec3(0.);
  vec3 n = step(vec3(x), lo) * -sign(rd), way = sign(rd);
  vec3 at = clamp(floor((ro + rd * (x + 1e-4)) / size), -half_, half_ - 1.);
  vec3 next = ((at + max(way, 0.)) * size - ro) / rd, by = size / abs(rd);
  float near = 9., d = 9.;
  for (int i = 0; i < 92; i++) {
    d = blobs((at + .5) * size);
    near = min(near, d);
    if (d < 0.) break;
    vec3 m = step(next, min(next.yzx, next.zxy));
    if (m.x + m.y + m.z > 1.5) m = m.x > .5 ? vec3(1., 0., 0.) : vec3(0., 1., 0.);
    x = dot(m, next);
    if (x > end) break;
    n = -way * m; at += way * m; next += by * m;
  }
  if (d < 0.) {
    vec3 f = fract((ro + rd * x) / size), an = abs(n);
    vec2 face = an.x > .5 ? f.yz : an.y > .5 ? f.xz : f.xy;
    vec3 l = normalize(vec3(-.5, .8, .6));
    l.xz *= turn(a); // (the light stays where you are)
    float light = .22 + .78 * max(dot(n, l), 0.) + uGlow * .35 * hash3(at + uSeed) * uPulse;
    return vec3(faced(light, face, x * uPx / size), clamp(at.y / half_ * .6 + .4 + .2 * hash3(at), 0., 1.), 1.);
  }
  return vec3(1., .5, uGlow * .4 * exp(-near * 6.));
}`,
    ],

    /* blocks on a plain, their heights the sound's, flown over */
    city: [
      `
float gSize; // of a block
float tall(vec2 c){
  c = ROUND(c.xxy, 1.1 / gSize).yz;
  float h = hash(c + uOwn), band = h < .4 ? uBass : h < .75 ? uMid : uHigh;
  float up = hash(c * 1.7 + 3.) * LAID(c, .23, uOwn, 1.1 / gSize) * 3.2;
  return .1 + up * (.25 + uAmount * (.7 + .8 * band)) + .7 * uPulse * uAmount * step(.86, hash(c + uSeed));
}
vec3 shape(vec2 q, float t){
  vec3 ro = vec3(3. * sin(t * CYC(.07)) + .5, 4.6, t * 1.1), rd = normalize(vec3(q.x, q.y - .42, .85));
  rd.xz *= turn(.35 * sin(t * CYC(.09)));
  rd += step(abs(rd), vec3(1e-4)) * 1e-4;
  float size = EVEN(mix(1.3, .45, uDensity), 1.1);
  gSize = size;
  vec2 at = floor(ro.xz / size), way = sign(rd.xz), by = size / abs(rd.xz), next = ((at + max(way, 0.)) * size - ro.xz) / rd.xz;
  vec3 n = vec3(0., 1., 0.);
  float x = 0., hit = -1., h = 0.;
  for (int i = 0; i < 84; i++) {
    float out_ = min(next.x, next.y);
    h = tall(at);
    if (ro.y + rd.y * x < h) hit = x;
    else if (ro.y + rd.y * out_ < h) { hit = (h - ro.y) / rd.y; n = vec3(0., 1., 0.); }
    if (hit >= 0. || x > 26.) break;
    x = out_;
    if (next.x < next.y) { at.x += way.x; next.x += by.x; n = vec3(-way.x, 0., 0.); }
    else { at.y += way.y; next.y += by.y; n = vec3(0., 0., -way.y); }
  }
  if (hit < 0.) return vec3(0.);
  vec3 p = ro + rd * hit;
  vec2 f = fract(p.xz / size);
  vec2 face = n.y > .5 ? f : vec2(abs(n.x) > .5 ? f.y : f.x, fract((h - p.y) / size));
  float light = n.y > .5 ? .95 : abs(n.x) > .5 ? .5 : .28;
  light *= mix(1., .35 + .65 * clamp(p.y / max(h, .01), 0., 1.), .7);
  return vec3(faced(light, face, hit * uPx / size), clamp(h * .42, 0., 1.), exp(-max(0., hit - 5.) * .13));
}`,
    ],

    /* cubes hanging in space, swelling with the sound, flown through */
    cubes: [
      `
vec3 shape(vec2 q, float t){
  vec3 ro = vec3(.5 + .3 * sin(t * CYC(.2)), .5 + .3 * cos(t * CYC(.17)), t * LAP(.9)), rd = normalize(vec3(q * turn(t * CYC(.08)), .75));
  rd.xz *= turn(.4 * sin(t * CYC(.1)));
  rd += step(abs(rd), vec3(1e-4)) * 1e-4;
  vec3 at = floor(ro), way = sign(rd), by = 1. / abs(rd), next = (at + max(way, 0.) - ro) / rd;
  vec3 c = vec3(0.), a = vec3(0.);
  float k = 2., s = 1., x = 0.;
  bool hit = false;
  for (int i = 0; i < 46; i++) {
    k = hash3(ROUND(at, .9) + uOwn) / (.15 + .45 * uDensity); // under 1: there's a cube here
    float band = k < .4 ? uBass : k < .7 ? uMid : uHigh;
    s = .1 + .14 * uAmount + .16 * uAmount * band + .1 * uPulse * step(.6, hash3(at + uSeed));
    c = at + .5;
    a = (c - way * s - ro) / rd;
    vec3 b = (c + way * s - ro) / rd;
    x = max(a.x, max(a.y, a.z));
    hit = k < 1. && x < min(b.x, min(b.y, b.z)) && x > .9;
    if (hit) break;
    vec3 m = step(next, min(next.yzx, next.zxy));
    if (m.x + m.y + m.z > 1.5) m = m.x > .5 ? vec3(1., 0., 0.) : vec3(0., 1., 0.);
    at += way * m; next += by * m;
  }
  if (!hit) return vec3(0.);
  vec3 an = step(vec3(x), a), n = -way * an, f = (ro + rd * x - c) / s * .5 + .5;
  vec2 face = an.x > .5 ? f.yz : an.y > .5 ? f.xz : f.xy;
  float light = .2 + .8 * max(dot(n, normalize(vec3(-.5, .8, -.6))), 0.) + .15 * abs(n.x);
  return vec3(faced(light, face, x * uPx / s), k, exp(-max(0., x - 2.) * .16) * smoothstep(.9, 1.5, x));
}`,
    ],

    /* a bar of soft corners, wrung */
    twist: [
      `
float gT;
float map(vec3 p){
  float a = p.y * (.4 + 2.6 * uAmount) * sin(gT * CYC(.4)) + gT * CYC(.5) + .5 * uPulse * sin(p.y * 3.);
  p.xz *= turn(a);
  float ribs = .035 * sin(p.y * mix(4., 30., uDensity) + gT * CYC(2.)) * (.6 + uBass);
  vec3 d = abs(p) - vec3(.5 + .14 * uBass, 1.35, .5 + .14 * uBass);
  return (length(max(d, 0.)) + min(max(d.x, max(d.y, d.z)), 0.) - .12 + ribs) * .55;
}`,
      'MARCH',
      `
vec3 shape(vec2 q, float t){
  gT = t + uOwn;
  vec3 ro = vec3(0., 0., 4.), rd = normalize(vec3(q * .9, -1.));
  gLight = normalize(vec3(-.5, .8, .6));
  mat2 one = turn(.6 + t * CYC(.13)), two = turn(.4 * sin(t * CYC(.2)));
  ro.xy *= one; rd.xy *= one; gLight.xy *= one;
  ro.yz *= two; rd.yz *= two; gLight.yz *= two;
  return march(ro, rd, 1.75, 7.);
}`,
    ],

    /* an endless sponge of two rooms that never meet, cut into a ball */
    gyroid: [
      `
float gT;
float map(vec3 p){
  float f = mix(3., 9., uDensity);
  vec3 g = p * f + vec3(0., 0., gT);
  float wall = abs(dot(sin(g), cos(g.yzx))) / f - .035 - .05 * uAmount * (.5 + uBass) - .02 * uPulse;
  return max(wall * .6, length(p) - 1.3 - .08 * uPulse);
}`,
      'MARCH',
      `
vec3 shape(vec2 q, float t){
  gT = t * CYC(.6) + uOwn;
  vec3 ro = vec3(0., 0., 4.), rd = normalize(vec3(q * .8, -1.));
  gLight = normalize(vec3(-.5, .8, .6));
  ro.xz *= turn(t * CYC(.25)); rd.xz *= turn(t * CYC(.25)); gLight.xz *= turn(t * CYC(.25));
  ro.xy *= turn(.4); rd.xy *= turn(.4); gLight.xy *= turn(.4);
  return march(ro, rd, 1.45, 6.);
}`,
    ],
  },

  /* the shape's program (all statues have the same one) */
  shader: (gen, name) => (gen.style === 'statues' ? 'statue' : name),

  /* …for a recipe that ends where it began (GenLoop: made with LOOP), or the plain one */
  looped: (name, state) => (state.uLoop ? `${name}~loop` : name),

  source(name) {
    if (name.endsWith('~loop')) return `#define LOOP\n${this.source(name.slice(0, -5))}`;
    if (/^ascii(Field|Over|Under)/.test(name)) return Generators.fieldSource(name); // the ASCII patterns and their pixels (generators.js)
    if (name === 'asciiPixels') return GEN_GLYPH_FS;
    if (typeof this.CODE[name] === 'string') return this.CODE[name]; // a whole shader (the Screens' monitor)
    const slopes = this.CODE[name].includes('SLOPES')
      ? '#extension GL_OES_standard_derivatives : enable\n'
      : '';
    return slopes + this.HEAD + this.CODE[name].map((part) => this[part] || part).join('') + this.TAIL;
  },

  WITH: {}, //     name → another program it can't do without

  /* the recipe's shapes: { name: label } */
  of(gen) {
    const { style } = gen;
    if (style === 'bio') return GEN_BIO;
    if (style === 'angels') return GenWeave.on(gen) ? { woven: '' } : GEN_ANGELS;
    if (style === 'statues') return GEN_STATUES;
    if (style === 'crucifix') return GEN_CRUCIFIXES;
    if (style === 'stills') return { stills: '' };
    return (
      { lines: GEN_LINEWORK, maps: GEN_MAPS, dots: GEN_DOTS, vectors: GEN_VECTORS, screens: GEN_DESKS }[
        style
      ] || GEN_FORMS
    );
  },
  /* which one it's set to ('auto', or a name) */
  picked(gen) {
    if (gen.style === 'bio') return gen.bio;
    if (gen.style === 'angels') return GenWeave.on(gen) ? 'woven' : gen.angel;
    if (gen.style === 'statues') return gen.statue;
    if (gen.style === 'crucifix') return gen.crucifix;
    if (gen.style === 'stills') return 'stills';
    return (
      { lines: gen.line, maps: gen.map, dots: gen.dots, vectors: gen.vector, screens: gen.desk }[gen.style] ||
      gen.form
    );
  },

  rgb(hex) {
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  },

  /* the four colours of a recipe's palette, one after another (uStops) */
  stops(gen) {
    if (gen.palette === 'one') return [1, 2, 3, 4].flatMap(() => this.rgb(gen.colour));
    if (gen.palette !== 'two') return GEN_PALETTES[gen.palette].slice(1).flatMap((hex) => this.rgb(hex));
    const [a, b] = [this.rgb(gen.colour), this.rgb(gen.colour2)];
    return [0, 1 / 3, 2 / 3, 1].flatMap((share) => a.map((value, i) => value + (b[i] - value) * share));
  },

  /* ── the programs ── */

  /* the vertex shaders of those that don't just fill the picture: name → { source, at: its attributes in order } */
  VERTEX: {},

  programs: new Map(), // name → { gl, p, shaders, ready, u } or { failed }
  AT_ONCE: 2, // made at the same time: on Windows a 3D shape's takes the processor seconds, and the gallery asks for 20

  /* how long it took to make (seen when it was next asked about) */
  took(made) {
    made.ms ??= performance.now() - made.began;
  },

  /* how many of gl's are still being made */
  making(gl, later) {
    if (gl.isContextLost()) return Infinity; // (it would call them all done)
    let count = 0;
    for (const made of this.programs.values()) {
      if (made.gl !== gl || made.done) continue;
      made.done = made.ready || made.failed;
      // (a browser that can't say waits here for it: one after the other, then, instead of all at once)
      if (!made.done && !later) made.done = gl.getProgramParameter(made.p, gl.LINK_STATUS) !== null;
      else if (!made.done) made.done = gl.getProgramParameter(made.p, later.COMPLETION_STATUS_KHR);
      if (!made.done) count++;
      else this.took(made);
    }
    return count;
  },

  /* Shaders this computer's graphics card went away while making, so each can do that only once: they stay empty, here
     and after a restart, until the user asks (the Live view's Try again) or they are changed. When several were being
     made it isn't clear which one it was: those are made one at a time from then on (`doubted`), which shows. */
  SKIPPED: 'videoarray.shaders', // localStorage: { name: a hash of its code }
  skipped: null,
  doubted: new Set(),
  skips(name) {
    this.skipped ||= Saved.read(this.SKIPPED, {});
    return name in this.skipped && this.skipped[name] === this.mark(name);
  },
  mark(name) {
    let hash = 0;
    for (const letter of this.source(name)) hash = (Math.imul(hash, 31) + letter.charCodeAt(0)) | 0;
    return hash;
  },
  /* the context `gl` is gone (Generators.lose) */
  lost(gl) {
    const making = [...this.programs.values()].filter((made) => made.gl === gl && !made.done && !made.ready);
    Diagnostics.note('graphics card lost', {
      look: Diagnostics.shown || '',
      making: making.map(({ name }) => name),
      autoStep: Preview.power,
      ...Diagnostics.running(),
    });
    if (making.length === 1) {
      const [{ name }] = making;
      this.skips(name); // (reads the list)
      this.skipped[name] = this.mark(name);
      this.doubted.delete(name);
      Saved.write(this.SKIPPED, this.skipped);
      console.warn(`Live source ${name} is left out: the graphics card went away while its shader was made`);
    } else for (const { name } of making) this.doubted.add(name);
  },
  forgive() {
    this.skipped = {};
    Saved.write(this.SKIPPED, {});
  },

  /* Start making `name`'s program (once per WebGL context) → it, or null: AT_ONCE others are being made, so ask again
     (never with `now`). */
  begin(gl, name, now) {
    let made = this.programs.get(name);
    if (made && made.gl === gl) return made;
    const later = gl.getExtension('KHR_parallel_shader_compile');
    if (this.skips(name) || gl.isContextLost()) return null;
    if (!now) {
      const making = this.making(gl, later);
      const alone =
        this.doubted.has(name) || [...this.programs.values()].some((one) => one.alone && !one.done);
      if (making >= (alone ? 1 : this.AT_ONCE)) return null;
    }
    const began = performance.now();
    gl.getExtension('EXT_shader_texture_lod'); // (LOOK)
    gl.getExtension('OES_standard_derivatives'); // (SLOPES)
    const { source, at } = this.VERTEX[name] || { source: GEN_VS, at: ['a'] };
    const shaders = [
      [gl.VERTEX_SHADER, source],
      [gl.FRAGMENT_SHADER, this.source(name)],
    ].map(([type, code]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      return shader;
    });
    const p = gl.createProgram();
    for (const shader of shaders) gl.attachShader(p, shader);
    at.forEach((attribute, i) => gl.bindAttribLocation(p, i, attribute));
    gl.linkProgram(p);
    made = { name, gl, p, shaders, ready: false, failed: false, u: {}, began };
    made.alone = this.doubted.has(name);
    this.programs.set(name, made);
    return made;
  },

  /* is there one that doesn't work here? */
  anyFailed() {
    this.skips(''); // (reads the list)
    return Object.keys(this.skipped).length > 0 || [...this.programs.values()].some((made) => made.failed);
  },

  failed(name) {
    const made = this.programs.get(name);
    return (!!made && made.failed) || this.skips(name) || (!!this.WITH[name] && this.failed(this.WITH[name]));
  },

  /* → the program, or null: it doesn't compile here, or (unless `wait`) it isn't done yet */
  program(gl, name, wait) {
    if (this.WITH[name] && !this.program(gl, this.WITH[name], wait)) return null;
    const made = this.begin(gl, name, wait);
    if (!made) return null;
    if (made.ready) return made;
    if (made.failed) return null;
    const later = gl.getExtension('KHR_parallel_shader_compile');
    if (!wait && later && !gl.getProgramParameter(made.p, later.COMPLETION_STATUS_KHR)) return null;
    if (!gl.getProgramParameter(made.p, gl.LINK_STATUS)) {
      made.failed = !gl.isContextLost();
      if (made.failed) {
        console.warn(
          `Live source ${name}:`,
          made.shaders.map((shader) => gl.getShaderInfoLog(shader)).join('') || gl.getProgramInfoLog(made.p)
        );
        Diagnostics.note('shader refused', { shader: name });
      }
      return null;
    }
    made.u = Generators.uniforms(gl, made.p);
    made.ready = made.done = true;
    this.took(made);
    this.doubted.delete(name);
    return made;
  },
};
