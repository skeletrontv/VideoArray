/* presets.js: presets, named copies of the Look, Frame, Transitions and Mosh settings. They're kept in this
 * browser, not in the project, so a look made for one composition can be put on another.
 *
 * Defines: PRESET_PARTS, Presets
 *
 * A preset is { id, name, parts: { look?, frame?, swaps?, mosh? } }: the parts ticked when it was saved, each a
 * copy of that section of the project (seeds included, so it looks the same wherever it's applied). Applying one
 * replaces those sections of the working setup, filled out with today's defaults for anything an older preset
 * lacks; Undo takes it back. A Clip folder that is one of your own folders belongs to its project: `clipPath` keeps
 * the disk folder it came from, used where your folder isn't there.
 */
'use strict';

/* the project sections a preset can hold → their names in the panels, and where their defaults come from */
const PRESET_PARTS = {
  look: ['Look', () => Project.lookDefaults()],
  frame: ['Frame', () => Project.frameDefaults()],
  swaps: ['Transitions', () => Project.swapDefaults()],
  mosh: ['Mosh', () => Project.moshDefaults()],
};

const Presets = {
  KEY: 'videoarray.presets', // localStorage: [preset…]
  list: [],

  load() {
    const saved = Saved.read(this.KEY);
    this.list = Array.isArray(saved) ? saved.filter((preset) => preset && preset.parts) : [];
  },

  /* Keep the list, and tell the panel. */
  changed() {
    Saved.write(this.KEY, this.list);
    Bus.emit('presets');
  },

  /* The working setup's sections named in `parts` (keys of PRESET_PARTS) as a new preset. → it */
  add(name, parts) {
    const preset = { id: uid('p'), name, parts: {} };
    this.fill(preset, parts);
    this.list.push(preset);
    this.changed();
    return preset;
  },

  /* Save the working setup's settings into these presets (the same parts each had). */
  update(...presets) {
    for (const preset of presets) this.fill(preset, Object.keys(preset.parts));
    this.changed();
  },

  fill(preset, parts) {
    preset.parts = {};
    for (const part of parts)
      if (PRESET_PARTS[part]) preset.parts[part] = structuredClone(Project.data[part]);
    const from = preset.parts.swaps && Media.transitionSource(preset.parts.swaps.transitionFolder);
    const bin = from && from.kind === 'bin' && Media.bin(from.id);
    preset.clipPath = (bin && bin.path) || '';
  },

  /* Put presets' settings on the working setup, one after another: where two hold the same part, the last one's stays
     (one undo step). */
  apply(...presets) {
    for (const preset of presets) this.put(preset);
    const whole = Object.keys(PRESET_PARTS).filter((part) => presets.some((preset) => preset.parts[part]));
    Project.changed('preset', { apart: true, whole });
  },

  put(preset) {
    const project = Project.data;
    for (const [part, settings] of Object.entries(preset.parts)) {
      if (!PRESET_PARTS[part]) continue;
      project[part] = Object.assign(PRESET_PARTS[part][1](), structuredClone(settings));
      const from = part === 'swaps' && Media.transitionSource(project.swaps.transitionFolder);
      if (from && preset.clipPath && !Media.sourceExists(from))
        project.swaps.transitionFolder = preset.clipPath;
    }
  },

  rename(preset, name) {
    preset.name = name;
    this.changed();
  },

  remove(...presets) {
    this.list = this.list.filter((other) => !presets.includes(other));
    this.changed();
  },
};
