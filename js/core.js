/* core.js: shared helpers, the project (what the composition is) and the media library (the clips loaded).
 *
 * Defines: $, el, clamp, mod, sizeCanvas, saveAs, openVideo, showing, looping, plural, errorText, BIN_COLOURS, fmtTime, uid, seededRandom, newSeed, shuffled, Bus,
 *          VIDEO_EXTENSIONS, Project, newCell, Media
 *
 * Nothing here draws or plays video: the schedule (schedule.js) and the compositor (composite.js) read these
 * objects, and the preview (preview.js) and the export (export.js) both drive the compositor.
 */
'use strict';

const $ = (selector, root = document) => root.querySelector(selector);

/* el('div.cell', { title: 'x' }, 'text', child) → element */
function el(tagAndClasses, attributes = {}, ...children) {
  const [tag, ...classes] = tagAndClasses.split('.');
  const node = document.createElement(tag || 'div');
  if (classes.length) node.className = classes.join(' ');
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key in node && key !== 'list') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
/* the remainder, never negative */
const mod = (value, by) => ((value % by) + by) % by;

/* `canvas` (or a WebGL context's) at w × h pixels: setting a canvas's size empties it, even to the size it has.
   → whether it changed */
function sizeCanvas(canvas, w, h) {
  if (canvas.width === w && canvas.height === h) return false;
  canvas.width = w;
  canvas.height = h;
  return true;
}

/* Give the user `data` (bytes or a Blob) as the file `name`, through the browser's downloads. */
function saveAs(data, name, type = 'video/mp4') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const link = el('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* a video file (a File or Blob) opened with Mediabunny; dispose() of it when done */
const openVideo = (file) =>
  new Mediabunny.Input({ source: new Mediabunny.BlobSource(file), formats: Mediabunny.ALL_FORMATS });

/* Is it a Show now: no length, the time just counts up (project.playback)? A render is always of a Clip; only Save still
   in a Show draws what's on screen (Exporter.asShown). */
const showing = (project) => project.playback === 'show' && (!Exporter.running || Exporter.asShown);
/* does its end flow into its start (Seamless loop)? */
const looping = (project) => !!(project.loop && project.loop.on) && !showing(project);

/* plural(3, 'clip') → "3 clips"; plural(1, 'clip') → "1 clip" */
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/* what went wrong, for a message: an Error's text, or whatever was thrown */
const errorText = (error) => String((error && error.message) || error);

/* the tag colours of your own folders and of files (Library view), the same in every theme */
const BIN_COLOURS = {
  none: '',
  red: '#ff5a4d',
  amber: '#ffb000',
  green: '#3dff74',
  blue: '#4da3ff',
  violet: '#a57cff',
};

/* 75.4 → "1:15.4" */
function fmtTime(seconds, decimals = 1) {
  if (!isFinite(seconds)) return '–';
  const sign = seconds < 0 ? '-' : '';
  seconds = Math.abs(seconds);
  // round first, so 59.97 s shows as 1:00.0, not 0:60.0
  const factor = 10 ** decimals;
  const total = Math.round(seconds * factor) / factor;
  const minutes = Math.floor(total / 60 + 1e-9);
  const rest = Math.max(0, total - minutes * 60)
    .toFixed(decimals)
    .padStart(decimals ? 3 + decimals : 2, '0');
  return `${sign}${minutes}:${rest}`;
}

let uidCounter = 0;
const uid = (prefix) => `${prefix}${Date.now().toString(36)}${(uidCounter++).toString(36)}`;

/* Small deterministic random generator (mulberry32): the same seed gives the same sequence, so a shuffled cell
   plays in the same order in the preview, in the export and after reloading the project. */
function seededRandom(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* A new random seed, for something that should come out differently (Reroll, a new cell, a new project). The
   randomness that decides a frame never comes from Math.random(): it comes from seededRandom(seed). */
const newSeed = () => Math.floor(Math.random() * 1e9);

/* A copy of the list in a shuffled order that's always the same for the same seed. */
function shuffled(list, seed) {
  const random = seededRandom(seed);
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/* ── Bus: tiny event hub between the panels, preview and export ── */
const Bus = {
  handlers: {},
  on(name, handler) {
    (this.handlers[name] ||= []).push(handler);
  },
  /* One listener failing never stops the rest (once, a panel's error kept the proxy maker from hearing about new
     clips): its error is thrown again a moment later, so it still shows in the console (and fails the tests). */
  emit(name, detail) {
    for (const handler of this.handlers[name] || []) {
      try {
        handler(detail);
      } catch (error) {
        setTimeout(() => {
          throw error;
        });
      }
    }
  },
};

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv'];

/* ── Project: the composition ──
   Saved to localStorage shortly after every change (and to a .json file on demand). Media is not saved: cells point at
   clips and folders by their path inside the folder you added, so adding the same folders again relinks them. */
function newCell() {
  return {
    source: null, //      { kind: 'folder' | 'clip', id } (ids are paths, see Media)
    order: 'sequence', // folder playback: 'sequence' | 'shuffle'
    synced: false, //     filled with Start: Synced: a live source shows the same picture in all of these (GenCopies)
    offset: 0, //         seconds: the cell starts this far into its playlist
    fit: 'cover', //      'cover' (crop to fill) | 'contain' (letterbox) | 'stretch'
    fourThree: 'auto', // 16:9→4:3 mode: 'auto' (use the composition setting) | 'on' | 'off'
    swaps: 'auto', //     random swaps: 'auto' (use the composition setting) | 'on' | 'off'
    filter: 'auto', //    colour filter: 'auto' (the composition's) | a FILTERS name
    filterOn: 'auto', //  what its filter colours: 'auto' (as the Look) | see look.filterOn
    bulge: 'auto', //     an old monitor's bulge: 'auto' (the Look's) | 'on' | 'off'
    effects: 'auto', //   grain, dust, scanlines, VHS: 'auto' | 'off'
    frame: 'auto', //     vignette, border and text when they're per cell: 'auto' | 'off'
    logo: 'auto', //      'auto' (the composition's logo setting) | 'on' | 'off'
    mosh: 'auto', //      mosh trails and events: 'auto' | 'off'
    imageBackground: '#000000', // image cells (source kind 'image' / 'images'): the colour behind the image
    imageSize: 0.6, //    image cells: how much of the cell the image may fill
    imageFit: 'size', //  image cells: 'size' (imageSize on the background) | 'cover' (fill the cell)
    imageMotion: 0, //    image cells: 0–1, slow pan and zoom (each image drifts its own seeded way)
    brightness: 1, //     0–2 (1 = as is)
    contrast: 1, //       0–2
    saturation: 1, //     0–3
    hue: 0, //            degrees, -180–180
    matrix: '', //        video matrix group: '' (none) | 'A'… (MATRIX_GROUPS): see Matrix (matrix.js)
    seed: newSeed(),
  };
}

const Project = {
  /* A new project: an empty 3×3 grid at 1920×1080, 30 fps, every effect off. Each section's settings come
     from its own …Defaults() below, which normalise() also uses to fill in what an older project lacks. */
  defaults() {
    return {
      version: 1,
      id: uid('p'), // this project's own, among those kept in Recent (recents.js)
      name: '', //     as typed in the launch window; '' for older ones and those opened from a file without one
      width: 1920,
      height: 1080,
      fps: 30,
      cols: 4,
      rows: 4,
      cellShape: '16:9', // no longer read: cells are 16:9, or 4:3 in a 4:3 output (Layout.cellAspect)
      gap: 0, //           pixels between cells
      cellsFill: false, // cells take the output's shape (split evenly) instead of 16:9 (Layout.cellAspect)
      background: '#000000',
      fourThree: false, // 16:9→4:3 mode for every cell left on 'auto'
      groupsFit: false, // matrix groups are always drawn for 4:3 monitors (a project from before they followed 4:3 mode)
      swaps: Project.swapDefaults(),
      look: Project.lookDefaults(),
      frame: Project.frameDefaults(),
      logos: Project.logoDefaults(),
      audio: Project.audioDefaults(),
      mosh: Project.moshDefaults(),
      countdown: Countdown.defaults(), // the New Year countdown on screens 1–4 (countdown.js, Scenes, Overlays)
      gothic: Gothic.defaults(), // stone, thorns and red signs round the screens' edges (gothic.js, Scenes, Overlays)
      borders: Borders.defaults(), // when those two come and go (borders.js, Scenes, Overlays)
      eventName: EventName.defaults(), // the event's name over three screens in a row (eventname.js, Scenes, Overlays)
      // the grid all scenes share: COMPOSITION_KEYS as last set (Scenes.keepGrid); `ownGrid`: the open scene has its own
      composition: null,
      ownGrid: false,
      scenes: [], //         saved setups: { id, name, data } (see Scenes)
      openScene: null, //    the scene the Scenes view edits (every edit is copied into it), or null
      timeline: Project.timelineDefaults(),
      batch: { sources: ['working'], copies: 1, fourThree: 'as' }, // see Batch
      program: Program.defaults(), // what goes out, to a file or another monitor (program.js, the Render view)
      // see Media.forPreview / forRender (render: 'cells' | 'all' | 'never') and ProxyMaker (make, height)
      proxies: { preview: true, render: 'cells', make: true, height: 240 },
      bins: [], //           your own folders (Library view): { id, name, colour, parent, path, clipIds }; a source kind 'bin'
      // live cameras: devices, and the cameras each carries, which cells play as a source of kind 'camera' (cameras.js)
      inputs: [],
      cameras: [],
      generators: [], //     live sources: recipes cells play as a source of kind 'gen' (see Generators, generators.js)
      tags: {}, //           clip id → a tag colour's name (BIN_COLOURS)
      labels: {}, //         clip id → the name it shows in the app (Smart rename; Media.label), else the file's
      wallClips: {}, //      clip id → true: a wall clip (so is every file of a bin with `wall: true`): see Media.isWall
      clipMarks: {}, //      clip id → { in, out, fav }: in/out points (seconds) and favourites (see Media.trimmed)
      spans: [], //          merged blocks of cells: { col, row, cols, rows } (see Layout.compute)
      spanBezel: false, //   the gaps cut through spans, like monitor bezels
      wall: Wall.defaults(), // the monitors' screens on a photo of the wall (see Wall, wall.js)
      loop: { on: false, blend: 1 }, // seamless loop: see Schedule.loopBlend
      playback: 'clip', //  'clip': exportDuration long, played over and over | 'show': no length (showing)
      exportDuration: 30,
      range: { on: false, start: 0, end: 0 }, // render only part, in seconds (I / O): see Exporter.frameRange
      format: 'mp4', //      'mp4' (encoded in the browser) | 'png' (lossless frames + ffmpeg scripts)
      ffmpegTarget: 'prores_hq', // what the PNG frames' convert scripts make: see FFMPEG_TARGETS
      codec: 'avc',
      quality: 'very-high',
      cells: Array.from({ length: 16 }, newCell),
    };
  },

  /* Colour filter and overlays on every cell (effects.js). Cells can pick their own filter or turn these off. */
  lookDefaults() {
    return {
      filter: 'none', // see FILTERS
      // what it colours, joined by '+': 'clips', 'transitions' (transition clips, TV transitions' noise), 'wall'
      // (wall clips spread over a matrix group); or 'all': everything drawn on the cell (see Effects.colours)
      filterOn: 'clips+transitions+wall',
      grain: 0, //       0–1 each
      dust: 0,
      scanlines: 0,
      vhs: 0,
      bulge: false, //   every cell left on 'auto' on the glass of an old monitor (bulge.js)
      bulgeAmount: 0.5, // 0–1, for all bulged cells
      edge: 0, //        0–1: a line of light round the wall's screens, over everything (edge.js)
      edgeStyle: 'flicker', // 'steady' | an OUTLINE_STYLES name
      edgeLine: 'shape', // 'shape': round all the screens | 'each': round each of them
      edgeColours: 'one', // 'one' (edgeColour) | a GEN_PALETTES name: a colour for each copy
      edgeColour: '#ff0000',
      edgeCopies: 4, //  Infinity: more lines behind the first
      edgeGap: 12, //    how far apart, % of a screen's height
      edgeWidth: 1, //   how thick they are (1: as the Wall outline card's)
      edgeOn: 'bass', // what lights it up: 'off' (always lit) | 'beat' | 'bass' | 'mid' | 'high'
      seed: newSeed(),
    };
  },

  /* Vignette, border and camera-style text (effects.js), on each cell or once over the whole frame. */
  frameDefaults() {
    const now = new Date();
    return {
      scope: 'cell', // 'cell' | 'frame'
      vignette: 0, //   0–1
      border: 'none', // see BORDERS
      colour: '#ffffff',
      label: false, //  CAM 01
      rec: false, //    ● REC
      timecode: false,
      date: false,
      edge: 0, //       moves the border and the text in from the edges (−0.05–0.2: see Effects.frameMargins)
      dateText: `${now.toLocaleString('en', { month: 'short' }).toUpperCase()} ${String(now.getDate()).padStart(2, '0')} ${now.getFullYear()}`,
    };
  },

  /* The soundtrack and what reacts to it (sound.js). The track itself isn't saved, only its name. */
  audioDefaults() {
    return {
      on: false,
      input: null, //       what it listens to: 'file' | 'bpm' | 'none', one at a time; null: whichever there is (Sound.input)
      name: '', //          the loaded track's name (reload it after reopening the project)
      offset: 0, //         seconds into the track at composition time 0
      volume: 1,
      monitor: true, //     play it with the preview
      export: true, //      put it in the render
      beatSource: 'grid', // 'grid' (steady beats at the BPM) | 'hits' (detected hits)
      bpm: 0, //            the BPM input's: typed, picked or tapped
      bpmOn: true, //       (older projects: the BPM above is used)
      downbeat: null, //    composition time of its beat counted as 1 (Tap, Set 1): it places the grid
      track: { bpm: 0, downbeat: null }, // the track's own: its tempo where it's known (0: as detected), and its 1
      count: 8, //          beats in the count (4, 8 or 16): the step boxes of reactions and swaps
      lines: { bass: null, mid: null, high: null }, // trigger lines, 0–1; null: not placed (AUDIO_LINES, Sound.line)
      sensitivity: 0.5, //  0–1: more hits / live beats
      spread: 'all', //     reactions on 'all' cells | 'one' random cell per beat
      flashColour: '#ffffff',
      react: {
        pulse: { amount: 0, input: 'beat' },
        flash: { amount: 0, input: 'beat' },
        glitch: { amount: 0, input: 'bass' },
        grain: { amount: 0, input: 'level' },
        shake: { amount: 0, input: 'beat' },
        sort: { amount: 0, input: 'beat' },
        heavy: { amount: 0, input: 'beat' },
        rgb: { amount: 0, input: 'beat' },
        waves: { amount: 0, input: 'beat' },
        pixelate: { amount: 0, input: 'beat' },
        static: { amount: 0, input: 'beat' },
        invert: { amount: 0, input: 'beat' },
        countColour: { amount: 0, input: 'beat' }, // these two also in the countdown's own panel
        countClear: { amount: 0, input: 'beat' },
      }, // each may also have steps: a bit per count position it fires on (unset = every beat; Sound.STEPS_ALL),
      // and how: 'trigger' (once each time its band crosses its line; unset = it follows the band's level)
    };
  },

  /* Logos over the cells or the frame (logos.js). */
  timelineDefaults() {
    return {
      on: false, //          play the sequence (the preview in the Sequencer view, and the render)
      bars: [], //           { id, layer (0 = base), kind: 'scene' | 'random' | 'mask', scene, start, length, claim, rule, mask }
      layers: 3, //          how many layers the Sequencer shows
      seed: newSeed() % 100000, // rolls every random bar (Scenes.events)
      live: false, //        the preview rolls random bars afresh each lap
      transition: 'black', // base scene changes: see SCENE_TRANSITIONS
      length: 0.6, //        seconds, centred on each change
    };
  },

  moshDefaults() {
    return {
      on: false,
      trails: 0, //            0–0.97: how much of the last frame each frame keeps
      trailBlend: 'normal', // see TRAIL_BLENDS
      events: ['freeze', 'stutter', 'bleed'], // see MOSH_EVENTS
      chance: 0.3, //          0–1: the chance of an event in each slot
      trigger: 'time', //      'time' (a slot every `every` s) | 'beats' (every `everyBeats` beats of the track)
      every: 1,
      everyBeats: 4,
      length: 0.6, //          seconds, roughly (±40%), never past the slot
      stutterFrames: 3,
      rewindSpeed: 2,
      blockSize: 0.05, //      bleed blocks, as a share of the cell's width
      together: false, //      every cell has its events at the same moments
      seed: newSeed(),
    };
  },

  logoDefaults() {
    return {
      on: false,
      source: null, //     { kind: 'image' | 'images', id }: one logo, or a folder of them
      scope: 'all', //     'all' cells (unless a cell says off) | 'chosen' cells (set to on) | 'frame' (once)
      position: 'br', //   see LOGO_POSITIONS
      size: 0.18, //       share of the cell's (or frame's) width
      margin: 0.05, //     share of its height
      opacity: 1,
      colour: 'original', // 'original' | 'white' | 'black' | 'tint'
      tint: '#ff3b30',
      blend: 'crossfade', // a BLEND_MODES name ('crossfade' = normal)
      layer: 'over', //    'over' the Look's textures | 'under' them
      timing: 'always', // 'always' | 'interval' | 'swaps' (when the cell swaps) | 'beats' (audio)
      every: 6, //         seconds: interval timing; 'always' with a folder changes logo this often
      hold: 2.5, //        seconds on screen each time (interval, swaps, beats)
      fade: 0.4, //        seconds in and out
      entrance: 'fade', // 'fade' | 'glitch' | 'crt' | 'cut'
      cycle: 'same', //    with a folder: 'same' logo everywhere | 'sequence' (cell by cell) | 'random'
      seed: newSeed(),
    };
  },

  /* Random swaps and blends (see schedule.js). Cells follow these unless set to on/off themselves. */
  swapDefaults() {
    return {
      on: false,
      when: 'both', //       'end' (when the clip ends) | 'random' (every so often) | 'both' (whichever is first)
      every: 4, //           seconds between random swaps, on average
      jitter: 0.6, //        0–1: how much that varies (0.6 → anywhere from 40% to 160% of `every`)
      pool: 'cell', //       swap in clips from 'cell' (the cell's own folder) | 'library' (every clip)
      inPoint: 'random', //  a new clip starts at its 'start' | a 'random' point | a 'lively' one (moments.js)
      speedMin: 1, //        playback speed range for each new clip
      speedMax: 1,
      transition: 0.8, //    seconds each blend takes (0 = hard cut)
      blends: ['crossfade'], // picked at random for each swap; none = a plain cut (Transition effects: + Add)
      freeze: false, //      the outgoing clip freezes on its last frame while the next blends over it
      together: false, //    every cell swaps at the same moments (random timing only)
      everyBeats: 4, //      when: 'beats': swap every this many beats (jitter halves or doubles it at random)
      sync: 'off', //        swaps land only on a 'beat' or a 'bass' | 'mid' | 'high' hit (Sound.syncTimes)
      syncSteps: 0xffff, //  …and only on beats at these count positions (a bit each)
      transitionFolder: '', // the folder of transition clips, for the blend 'clip' (Media.transitionSource)
      transitionBlend: 'screen', // how a transition clip is drawn over the cut: a BLEND_MODES name
      clipEffects: false, // transition clips come in and go out with the other effects picked, not drawn over
      pixelsort: PIXEL_SORT.defaults(), // how the Pixel sort transition draws (transitions.js)
      seed: newSeed(),
    };
  },

  data: null,

  load() {
    this.data = this.normalise(Saved.read(this.KEY) || this.defaults());
    // (the last edits, if the page goes before their turn)
    window.addEventListener('pagehide', () => this.saving && this.save());
    document.addEventListener('visibilitychange', () => document.hidden && this.saving && this.save());
    this.history.last = JSON.stringify(this.data);
  },

  /* A saved (or older) project → a complete one: every setting it lacks gets its default, so projects saved
     by older versions keep opening. */
  normalise(data) {
    const project = Object.assign(this.defaults(), data);
    if (!project.id || typeof project.id !== 'string') project.id = uid('p');
    project.name = typeof project.name === 'string' ? project.name.slice(0, 60) : '';
    project.swaps = Object.assign(this.swapDefaults(), data && data.swaps);
    project.swaps.pixelsort = Object.assign(
      PIXEL_SORT.defaults(),
      data && data.swaps && data.swaps.pixelsort
    );
    project.loop = Object.assign({ on: false, blend: 1 }, data && data.loop);
    project.range = Object.assign({ on: false, start: 0, end: 0 }, data && data.range);
    project.look = Object.assign(this.lookDefaults(), data && data.look);
    project.frame = Object.assign(this.frameDefaults(), data && data.frame);
    project.logos = Object.assign(this.logoDefaults(), data && data.logos);
    project.mosh = Object.assign(this.moshDefaults(), data && data.mosh);
    project.countdown = Object.assign(Countdown.defaults(), data && data.countdown);
    project.gothic = Gothic.normalise(data && data.gothic);
    project.borders = Borders.normalise(data && data.borders);
    project.eventName = EventName.normalise(data && data.eventName);
    project.timeline = Object.assign(this.timelineDefaults(), data && data.timeline);
    // a timeline saved before the sequencer: its items one after another on the base layer
    const timeline = project.timeline;
    if (!Array.isArray(timeline.bars)) timeline.bars = [];
    if (Array.isArray(timeline.items)) {
      if (!timeline.bars.length) {
        let start = 0;
        for (const item of timeline.items) {
          timeline.bars.push({
            id: uid('b'),
            layer: 0,
            kind: 'scene',
            scene: item.scene,
            start,
            length: item.length,
            claim: 'all',
          });
          start += item.length;
        }
      }
      delete timeline.items;
    }
    for (const bar of timeline.bars) {
      bar.layer = bar.layer || 0;
      bar.kind = ['random', 'mask'].includes(bar.kind) ? bar.kind : 'scene';
      if (bar.kind === 'random') bar.rule = Object.assign(Scenes.ruleDefaults(), bar.rule);
      else if (bar.kind === 'mask') {
        bar.mask = Masks.normalise(bar.mask);
        bar.layer = Math.max(1, bar.layer);
      } else bar.claim = bar.claim === 'groups' ? 'groups' : 'all';
    }
    timeline.layers = clamp(Math.round(timeline.layers) || 3, 1, 8);
    // the layers' names, bottom first ('' for the default: Base, Layer 2…)
    timeline.names = (Array.isArray(timeline.names) ? timeline.names : [])
      .slice(0, timeline.layers)
      .map((name) => (typeof name === 'string' ? name.slice(0, 40) : ''));
    project.scenes = Array.isArray(project.scenes) ? project.scenes : [];
    project.batch = Object.assign({ sources: ['working'], copies: 1, fourThree: 'as' }, data && data.batch);
    // (before there was a choice, a render was of the sequence whenever that was on)
    project.program = Program.normalise(
      (data && data.program) || { from: project.timeline.on ? 'sequence' : 'scene' }
    );
    project.clipMarks = project.clipMarks && typeof project.clipMarks === 'object' ? project.clipMarks : {};
    // your own folders: a file can be in several; parent '' is the top level
    project.bins = (Array.isArray(project.bins) ? project.bins : [])
      .filter((bin) => bin && typeof bin.id === 'string')
      .map((bin) => ({
        id: bin.id,
        name: String(bin.name || 'Folder').slice(0, 60),
        colour: BIN_COLOURS[bin.colour] ? bin.colour : 'none',
        parent: typeof bin.parent === 'string' ? bin.parent : '',
        // the folder on disk it was made from (Library.fileIntoBins), '' for one made in the app
        path: typeof bin.path === 'string' ? bin.path : '',
        clipIds: Array.isArray(bin.clipIds)
          ? [...new Set(bin.clipIds.filter((id) => typeof id === 'string'))]
          : [],
        ...(bin.wall ? { wall: true } : {}), // its files are wall clips (Media.wallIds)
      }));
    // (a project that looped before live sources had a choice goes on crossfading them)
    const older = data && data.loop && data.loop.on ? { atLoop: 'transition', loopEffect: 'crossfade' } : {};
    project.generators = Generators.normalise(
      (Array.isArray(project.generators) ? project.generators : []).map((gen) =>
        gen && gen.atLoop === undefined ? { ...gen, ...older } : gen
      )
    );
    project.playback = project.playback === 'show' ? 'show' : 'clip';
    Cameras.normalise(project);
    const ids = new Set(project.bins.map((bin) => bin.id));
    for (const bin of project.bins) if (!ids.has(bin.parent) || bin.parent === bin.id) bin.parent = '';
    project.tags = project.tags && typeof project.tags === 'object' ? project.tags : {};
    project.labels = project.labels && typeof project.labels === 'object' ? project.labels : {};
    for (const id of Object.keys(project.labels))
      if (typeof project.labels[id] !== 'string' || !project.labels[id].trim()) delete project.labels[id];
    for (const id of Object.keys(project.tags))
      if (!BIN_COLOURS[project.tags[id]] || project.tags[id] === 'none') delete project.tags[id];
    project.proxies = Object.assign(
      { preview: true, render: 'cells', make: true, height: 240 },
      data && data.proxies
    );
    const audio = this.audioDefaults();
    project.audio = Object.assign(audio, data && data.audio);
    const sound = data && data.audio;
    project.audio.track = { ...this.audioDefaults().track, ...project.audio.track };
    // before BPM was an input of its own, a track went by the BPM typed beside it: it keeps that as its tempo
    if (sound && !sound.input && !sound.track && sound.name)
      project.audio.track = {
        bpm: sound.bpmOn === false ? 0 : sound.bpm || 0,
        downbeat: sound.downbeat ?? null,
      };
    project.audio.lines = { ...this.audioDefaults().lines, ...project.audio.lines };
    // every reaction an object with its defaults filled in: a project saved before a reaction was added lacks it
    // (the Object.assign above has already put the saved reactions in place of the defaults)
    const saved = (data && data.audio && data.audio.react) || {};
    const defaults = this.audioDefaults().react;
    project.audio.react = { ...saved, ...defaults };
    for (const [name, base] of Object.entries(defaults))
      if (saved[name] && typeof saved[name] === 'object')
        project.audio.react[name] = { ...base, ...saved[name] };
    project.wall = Wall.normalise(data && data.wall);
    // (till the 4:3 mode button is pressed, or Composition's)
    if (data && data.cells && !('groupsFit' in data))
      project.groupsFit = project.wall.screens.some((screen) => Matrix.narrow(project.wall, screen));
    project.cells = (project.cells || []).map((cell) => Object.assign(newCell(), cell));
    this.resizeCells(project);
    project.ownGrid = !!project.ownGrid;
    project.composition = Scenes.compositionOf(project, data && data.composition);
    if (!project.ownGrid) Scenes.regrid(project, project, project.composition);
    return project;
  },

  /* Keep one cell per grid slot. Growing the grid brings back the open scene's cells that didn't fit before, else adds empty
     ones; shrinking keeps the first ones. */
  resizeCells(project = this.data) {
    const count = project.cols * project.rows;
    // (a grid filled in sync stays so as it grows)
    const synced = project.cells.length > 0 && project.cells.every((cell) => cell.synced);
    const before = project.cells.length;
    const spare = (before < count && Scenes.find(project, project.openScene)?.data?.spare) || [];
    while (project.cells.length < count) {
      const kept = spare[project.cells.length - before];
      project.cells.push(
        kept ? { ...newCell(), ...JSON.parse(JSON.stringify(kept)) } : { ...newCell(), synced }
      );
    }
    project.cells.length = count;
  },

  KEY: 'videoarray.project',
  SAVE_AFTER: 250, // ms: a slider being dragged is an edit per frame, and writing each one holds up the picture
  saving: 0,
  unsaved: false, // the browser couldn't keep the last save

  saveSoon() {
    this.saving ||= setTimeout(() => this.save(), this.SAVE_AFTER);
  },
  save() {
    clearTimeout(this.saving);
    this.saving = 0;
    const unsaved = !Saved.write(this.KEY, this.data);
    if (unsaved !== this.unsaved) {
      this.unsaved = unsaved;
      Bus.emit('saved');
    }
  },

  /* Call after every edit: saves, and tells the preview and panels to refresh. `apart`: this edit is its own undo
     step even right after another of its kind (a paste, a swap, a drop: one action each, never a slider drag). */
  changed(what = 'cells', { apart = false, whole = [] } = {}) {
    const { composition } = this.data;
    Scenes.keepGrid(this.data);
    if (this.data.openScene && what !== 'scenes') {
      // ('all': another scene or project came in, that's no edit)
      const others = what === 'all' ? [] : Scenes.others(this.data);
      if (others.length) Scenes.editAll(this.data, others, whole, composition);
      Scenes.syncOpen(this.data);
    }
    this.remember(what, apart);
    this.saveSoon();
    if (what === 'marks' || what === 'bins' || what === 'all') {
      Media.trimCache.clear();
      Schedule.mediaChanged();
    }
    Bus.emit('project', what);
  },

  replace(data) {
    this.data = this.normalise(data);
    this.changed('all');
  },

  /* ── undo / redo: snapshots of the project, one per edit (quick edits of the same kind make one step) ── */
  history: { past: [], future: [], last: null, lastWhat: '', lastAt: 0 },
  UNDO_STEPS: 100,

  /* Record an undo step after an edit (changed() calls this). Edits of the same kind less than 0.8 s apart
     are one step, so dragging a slider doesn't fill the history; `apart` edits always make their own. */
  remember(what, apart = false) {
    const h = this.history;
    const now = JSON.stringify(this.data);
    if (h.last === null) {
      h.last = now;
      return;
    }
    if (now === h.last) return;
    const merge = !apart && what === h.lastWhat && performance.now() - h.lastAt < 800 && h.past.length;
    if (!merge) {
      h.past.push(h.last);
      if (h.past.length > this.UNDO_STEPS) h.past.shift();
    }
    h.future = [];
    h.last = now;
    h.lastWhat = what;
    h.lastAt = performance.now();
  },

  undo() {
    this.step(this.history.past, this.history.future);
  },

  redo() {
    this.step(this.history.future, this.history.past);
  },

  /* Undo (from `past` to `future`) or redo (the other way): the current state goes onto `to`, and the last
     state in `from` comes back. */
  step(from, to) {
    const h = this.history;
    if (!from.length) return;
    to.push(h.last);
    h.last = from.pop();
    h.lastWhat = '';
    this.data = this.normalise(JSON.parse(h.last));
    this.save();
    Media.trimCache.clear();
    Schedule.mediaChanged();
    Bus.emit('project', 'all');
  },
};

/* ── Media: the clips you added ──
   A clip's id is its path ("Holiday/day 1/a.mp4"); a folder's id is its path too ("Holiday/day 1"). Every folder
   that directly holds video files becomes one folder in the library, so adding a parent folder with nine
   subfolders gives nine folders, ready for "a folder per cell"; the folders above them are listed too (with no
   clips of their own), and a folder as a source plays its sub folders' clips after its own (folderClipIds).
   Single files go into "Loose files". */
const Media = {
  clips: new Map(), //   id → { id, name, folderId, file, url, duration, start, width, height, codec, status }
  proxies: new Map(), // proxyKey → a clip-like proxy: a small copy found in a "proxies" folder (see proxyFor)
  folders: new Map(), // id → { id, name, clipIds: [] }: the clips directly in it

  LOOSE: 'Loose files',

  clip(id) {
    return this.clips.get(id) || null;
  },

  /* a folder from disk, or the one of all live sources (Generators.folder) */
  folder(id) {
    return this.folders.get(id) || (id === Generators.FOLDER ? Generators.folder() : null);
  },

  /* ── the name a clip shows in the app: its own (Smart rename, Project.data.labels) or the file's. The file name
     stays the clip's id, key and proxy name; only what's shown changes. ── */
  label(clip, project = Project.data) {
    if (!clip) return '';
    return (project.labels && project.labels[clip.id]) || clip.name;
  },

  SMART_STYLES: ['tidy', 'spaced', 'short'],
  SEP: /[_\s.\-]+/,

  /* Shorter names for `clips` in one of SMART_STYLES (id → name): 'tidy' drops the extension, what every file of
     the set starts with (downloaders' "Site.to_YouTube_Media_"), video ids (11 letters and digits, mixed case)
     and a downloader's leftovers; 'spaced' is that with spaces between the words; 'short' keeps only the words
     that tell the files apart, with the last shared word before them ("Loop 11 001"). A single file is
     compared with the rest of its folder. Two that come out the same get " 2", " 3"… */
  smartNames(clips, style) {
    const base = (clip) => clip.name.replace(/\.[^.]{1,5}$/, '');
    let set = clips;
    if (clips.length < 2 && clips[0]) {
      const folder = this.folder(clips[0].folderId);
      const others = folder ? folder.clipIds.map((id) => this.clip(id)).filter(Boolean) : [];
      if (others.length > 1) set = others;
    }
    // what every name in the set starts with, cut back to a separator
    const bases = set.map(base);
    let prefix =
      bases.length > 1
        ? bases.reduce((a, b) => {
            let i = 0;
            while (i < a.length && i < b.length && a[i] === b[i]) i++;
            return a.slice(0, i);
          })
        : '';
    const cut = Math.max(...['_', ' ', '.', '-'].map((c) => prefix.lastIndexOf(c)));
    prefix = cut >= 0 ? prefix.slice(0, cut + 1) : '';
    const isId = (word) =>
      word.length === 11 && /[A-Z]/.test(word) && /[a-z]/.test(word) && /[0-9]/.test(word);
    const LEFTOVER = /^(ytsave|y2mate|ssyoutube|savefrom|snapgram|youtube|yt|media|video|download(ed)?)$/i;
    const tidy = (clip) => {
      let name = base(clip);
      if (prefix && name.startsWith(prefix) && name.length > prefix.length) name = name.slice(prefix.length);
      name = name.replace(/^[\w-]+\.(com|to|io|net|org|cc|me|app|ws|tv)(?=[_\s.\-])/i, ''); // a site's name
      // words with what follows them; drop ids anywhere and leftovers at the start
      const parts = name.split(/([_\s.\-]+)/);
      const words = [];
      for (let i = 0; i < parts.length; i += 2) if (parts[i]) words.push([parts[i], parts[i + 1] || '']);
      let kept = words.filter(([word]) => !isId(word));
      while (kept.length > 1 && LEFTOVER.test(kept[0][0])) kept.shift();
      if (!kept.length) kept = words;
      return kept
        .map(([word, sep], i) => word + (i < kept.length - 1 ? sep : ''))
        .join('')
        .trim();
    };
    const words = (name) => name.split(this.SEP).filter(Boolean);
    const out = new Map();
    if (style === 'short') {
      const all = set.map((clip) => words(tidy(clip)));
      const lead = all.length > 1 ? this.sharedRun(all) : 0;
      const tail = all.length > 1 ? this.sharedRun(all.map((w) => [...w].reverse())) : 0;
      for (const clip of clips) {
        const w = words(tidy(clip));
        const from = Math.max(0, lead - 1);
        const to = Math.max(from + 1, w.length - tail);
        let pick = w.slice(from, Math.min(w.length, to));
        if (pick.length === 1 && lead === 0) pick = w; // nothing in common: keep it all
        out.set(clip.id, pick.join(' '));
      }
    } else
      for (const clip of clips)
        out.set(clip.id, style === 'spaced' ? words(tidy(clip)).join(' ') : tidy(clip));
    // never two the same
    const seen = new Map();
    for (const [id, name] of out) {
      const n = (seen.get(name) || 0) + 1;
      seen.set(name, n);
      if (n > 1) out.set(id, `${name} ${n}`);
    }
    return out;
  },

  /* how many words at the start every list shares */
  sharedRun(lists) {
    let n = 0;
    while (lists.every((w) => n < w.length - 1 && w[n].toLowerCase() === lists[0][n].toLowerCase())) n++;
    return n;
  },

  /* ── proxies: small copies (made by make-proxies.bat) that the preview, and the render where they're
     sharp enough, play instead of the clip. "Holiday/proxies/a.mp4" is the proxy of "Holiday/a.<any>". ── */
  proxyKey(folderId, fileName) {
    return `${folderId}/${fileName.replace(/\.[^.]*$/, '').toLowerCase()}`;
  },

  proxyFor(clip) {
    if (!this.proxies.size) return null;
    const proxy = this.proxies.get(this.proxyKey(clip.folderId, clip.name));
    return proxy && proxy.status === 'ready' ? proxy : null;
  },

  /* A clip Chrome can't decode plays from its proxy (preview and render). */
  linkProxies() {
    for (const clip of this.clips.values()) {
      const proxy = this.proxyFor(clip);
      if (clip.status === 'unsupported' && proxy) {
        Object.assign(clip, {
          status: 'ready',
          proxyOnly: true,
          duration: proxy.duration,
          start: proxy.start,
          width: clip.width || proxy.width,
          height: clip.height || proxy.height,
        });
      } else if (clip.proxyOnly && !proxy) {
        clip.status = 'unsupported';
        clip.proxyOnly = false;
      }
    }
  },

  /* the file the preview plays for `clip` */
  forPreview(clip, project = Project.data) {
    const proxy = this.proxyFor(clip);
    return proxy && (clip.proxyOnly || project.proxies.preview) ? proxy : clip;
  },

  /* the file the render reads for `clip` in a cell or span; `spanning` when it covers several cells */
  forRender(clip, spanning, project = Project.data) {
    const proxy = this.proxyFor(clip);
    if (!proxy) return clip;
    if (clip.proxyOnly) return proxy;
    const mode = project.proxies.render;
    if (mode === 'all') return proxy;
    // a proxy made at a lower frame rate (a fast clip's) than the render needs would repeat frames
    const slower = proxy.fps && clip.fps && proxy.fps < Math.min(project.fps, clip.fps) - 0.5;
    if (mode === 'cells') return spanning || slower ? clip : proxy;
    return clip;
  },

  /* the stand-in clip of a live source or a camera, which can be in your folders next to clips (else null) */
  standIn(id, project = Project.data) {
    return Generators.clipFor(project, id) || Cameras.clipFor(project, id);
  },

  /* Clips a cell can play (only those that are ready), in folder order. */
  playlistFor(source) {
    if (!source) return [];
    if (source.kind === 'clip') {
      const clip = this.clip(source.id);
      return clip && clip.status === 'ready' ? [this.trimmed(clip)] : [];
    }
    if (source.kind === 'camera') return [Cameras.clipFor(Project.data, source.id)].filter(Boolean);
    if (source.kind === 'favourites') return this.favourites();
    if (source.kind === 'bin') {
      return this.bin(source.id)
        ? this.binClipIds(source.id)
            .map((id) => this.clips.get(id) || this.standIn(id))
            .filter((clip) => clip && clip.status === 'ready')
            .map((clip) => this.trimmed(clip))
        : [];
    }
    if (!this.folder(source.id)) return [];
    return this.folderClipIds(source.id)
      .map((id) => this.clips.get(id) || this.standIn(id))
      .filter((clip) => clip && clip.status === 'ready')
      .map((clip) => this.trimmed(clip));
  },

  /* A folder from disk as a source: its own clips, then each sub folder's the same way (and theirs…), sub
     folders in name order. */
  folderClipIds(id) {
    const below = [...this.folders.values()]
      .filter((folder) => folder.id.startsWith(`${id}/`))
      .map((folder) => ({ folder, parts: folder.id.split('/') }))
      .sort((a, b) => {
        // depth first: compare the paths a folder name at a time
        for (let i = 0; i < Math.min(a.parts.length, b.parts.length); i++) {
          const order = a.parts[i].localeCompare(b.parts[i], undefined, { numeric: true });
          if (order) return order;
        }
        return a.parts.length - b.parts.length;
      });
    const own = this.folder(id);
    return [...(own ? own.clipIds : []), ...below.flatMap(({ folder }) => folder.clipIds)];
  },

  /* One of your own folders as a source: its own files in their order, then each folder inside it the same way
     (and theirs…), in the order the Library lists them; a file in several of them plays once, the first time. */
  binClipIds(id, project = Project.data) {
    const out = new Set();
    const seen = new Set();
    const walk = (binId) => {
      const bin = project.bins.find((b) => b.id === binId);
      if (!bin || seen.has(binId)) return;
      seen.add(binId);
      for (const clipId of bin.clipIds) out.add(clipId);
      for (const child of project.bins) if (child.parent === binId) walk(child.id);
    };
    walk(id);
    return [...out];
  },

  /* ── wall clips: a video matrix group shows one picture only while its lead plays one (Matrix.wallMode) ── */

  /* Worked out once per wallClips object (the working setup's, and each scene copy's: Scenes.at deep-copies the
     project, so the preview's copy and the panels' Project.data each keep theirs instead of throwing the other's
     away on every call). Each set carries `key`, the same number for the same clips, for the schedule's cache
     keys: a scene copy with the same wall clips reuses the swap timelines already made. */
  wallCache: new WeakMap(), // project.wallClips → { version, bins, ids }
  wallKeys: new Map(), //      the ids, sorted and joined → key
  wallKeyCount: 0,
  noWallClips: {},

  /* the ids of every wall clip: tagged themselves, or in a bin tagged 'wall' (or one inside it) → Set (+ .key) */
  wallIds(project = Project.data) {
    const wallClips = project.wallClips || this.noWallClips;
    const c = this.wallCache.get(wallClips);
    if (c && c.version === Schedule.mediaVersion && c.bins === project.bins) return c.ids;
    const ids = new Set(Object.keys(wallClips));
    for (const bin of project.bins)
      if (bin.wall) for (const id of this.binClipIds(bin.id, project)) ids.add(id);
    const content = [...ids].sort().join('\n');
    if (!this.wallKeys.has(content)) {
      if (this.wallKeys.size > 200) this.wallKeys.clear(); // keys keep counting up, so none is ever reused
      this.wallKeys.set(content, ++this.wallKeyCount);
    }
    ids.key = this.wallKeys.get(content);
    this.wallCache.set(wallClips, { version: Schedule.mediaVersion, bins: project.bins, ids });
    return ids;
  },

  /* a clip (or its trimmed view) is a wall clip */
  isWall(clip, project = Project.data) {
    return !!clip && this.wallIds(project).has(clip.id);
  },

  /* every ready favourite clip, in library order, then the favourite live sources */
  favourites() {
    const marks = Project.data.clipMarks;
    return [...this.clips.values()]
      .filter((clip) => clip.status === 'ready' && marks[clip.id] && marks[clip.id].fav)
      .sort((a, b) => a.id.localeCompare(b.id))
      .concat(Generators.allClips().filter((clip) => marks[clip.id] && marks[clip.id].fav))
      .map((clip) => this.trimmed(clip));
  },

  /* A clip as the schedule sees it: with in/out points, a view whose `duration` is out − in and whose
     `inPoint` the schedule adds to its layer times (Schedule.layer), so every time stays a file time. */
  trimCache: new Map(),
  /* A clip as the schedule sees it with its in/out points: a view (cached) whose `duration` is out − in, with
     `inPoint` where it starts in the file and `fileDuration` the whole file's length. A clip without marks is
     returned as it is. */
  trimmed(clip) {
    const mark = Project.data.clipMarks[clip.id];
    const start = mark ? clamp(mark.in || 0, 0, clip.duration) : 0;
    const end = mark && mark.out > 0 ? clamp(mark.out, start, clip.duration) : clip.duration;
    if (end - start < 0.1 || (start <= 0 && end >= clip.duration)) return clip;
    const key = `${clip.id}|${start}|${end}`;
    let view = this.trimCache.get(key);
    if (!view) {
      view = Object.create(clip);
      Object.assign(view, {
        inPoint: start,
        duration: end - start,
        fileDuration: clip.duration,
        trimmed: true,
      });
      this.trimCache.set(key, view);
    }
    return view;
  },

  sourceName(source) {
    if (!source) return '';
    if (source.kind === 'favourites') return '★ Favourites';
    if (source.kind === 'bin') return `▦ ${(this.bin(source.id) || { name: source.id }).name}`;
    if (source.kind === 'images') return `${source.id.split('/').pop()} (images)`;
    if (source.kind === 'gen')
      return `≋ ${(Generators.find(Project.data, source.id) || { name: 'live source' }).name}`;
    if (source.kind === 'camera')
      return `◉ ${(Cameras.find(Project.data, source.id) || { name: 'camera' }).name}`;
    if (source.kind === 'clip' && Project.data.labels && Project.data.labels[source.id])
      return Project.data.labels[source.id]; // Smart rename
    const parts = source.id.split('/');
    return parts[parts.length - 1] || source.id;
  },

  sourceExists(source) {
    if (!source) return false;
    if (source.kind === 'image') return Images.images.has(source.id);
    if (source.kind === 'images') return Images.folders.has(source.id);
    if (source.kind === 'favourites') return true;
    if (source.kind === 'bin') return !!this.bin(source.id);
    if (source.kind === 'gen') return !!Generators.find(Project.data, source.id);
    if (source.kind === 'camera') return !!Cameras.find(Project.data, source.id);
    return source.kind === 'clip' ? this.clips.has(source.id) : !!this.folder(source.id);
  },

  /* swaps.transitionFolder as a source: "bin:id" is one of your own folders, anything else a disk folder's id */
  transitionSource(value) {
    if (!value) return null;
    return value.startsWith('bin:') ? { kind: 'bin', id: value.slice(4) } : { kind: 'folder', id: value };
  },

  /* one of your own folders (Library view), by id */
  bin(id) {
    return Project.data.bins.find((bin) => bin.id === id) || null;
  },

  /* every folder from disk by name, then the live sources' (when there are any) */
  folderList() {
    const live = Generators.folder();
    return [...this.folders.values()]
      .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
      .concat(live.clipIds.length ? [live] : []);
  },
};
