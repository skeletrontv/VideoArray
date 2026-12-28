/* program.js: what goes out: the picture the Render view's Source section picks, for the file and the monitors alike.
 *
 * Defines: PROGRAM_FROM, Program
 *
 * project.program says where it comes from: the scene Scenes shows (or a saved one), the sequence, or one live source or
 * camera by itself, filling the output. `Program.project()` is the project that draws it: Project.data itself when that is
 * what's picked already, else a copy made from it, kept until the next edit. The copy shares its settings with the
 * project, so nothing may edit it.
 *
 * The Render view's preview shows it (Preview.subject), Exporter renders it, and SecondScreen puts it on the monitors,
 * where it stays while the other views edit something else.
 */
'use strict';

const PROGRAM_FROM = { scene: 'Scenes', sequence: 'Sequencer', live: 'Live', camera: 'Cameras' };

const Program = {
  defaults() {
    return {
      from: 'scene', // a PROGRAM_FROM name
      scene: '', //     a scene's id; '': the one Scenes shows
      live: '', //      a live source's id; '' (or one that's gone): the first
      camera: '', //    the same for a camera
      fourThree: false, // 4:3 mode for one of those by itself: set along with everything else's (Scenes.setFourThree)
    };
  },
  normalise(saved) {
    const made = this.defaults();
    if (saved && PROGRAM_FROM[saved.from]) made.from = saved.from;
    for (const key of ['scene', 'live', 'camera'])
      if (saved && typeof saved[key] === 'string') made[key] = saved[key];
    made.fourThree = !!(saved && saved.fourThree);
    return made;
  },

  /* what can be picked of a kind → [{ id, name }] */
  choices(from, project = Project.data) {
    if (from === 'live') return Generators.sent(project);
    if (from === 'camera') return project.cameras;
    return from === 'scene' ? project.scenes : [];
  },
  has(from, project = Project.data) {
    if (from === 'scene') return true;
    return from === 'sequence' ? Scenes.bars(project).length > 0 : this.choices(from, project).length > 0;
  },

  /* What's picked and still there → { from, id, name }: Scenes stands in for what's gone. Scenes or the sequence is
     whichever plays (timeline.on), until something is out on a monitor: that stays what it was. */
  picked(project = Project.data) {
    const { program } = project;
    let { from } = program;
    if (!SecondScreen.on && (from === 'scene' || from === 'sequence'))
      from = project.timeline.on ? 'sequence' : 'scene';
    if (!this.has(from, project)) from = 'scene';
    const list = this.choices(from, project);
    const one = list.find(({ id }) => id === program[from]) || (from === 'scene' ? null : list[0]);
    return { from, id: one ? one.id : '', name: one ? one.name : '' };
  },

  /* Is the sequence on (timeline.on) in the Render view? */
  playing(project) {
    const { from } = this.picked(project);
    return from === 'sequence' || (from !== 'scene' && project.timeline.on);
  },

  cache: { of: null, stamp: -1, out: false, made: null },
  project() {
    const project = Project.data;
    const { stamp } = Scenes;
    const out = SecondScreen.on;
    const { cache } = this;
    if (cache.of !== project || cache.stamp !== stamp || cache.out !== out)
      this.cache = { of: project, stamp, out, made: this.make(project) };
    return this.cache.made;
  },

  make(project) {
    const { from, id, name } = this.picked(project);
    const sequence = from === 'sequence';
    const size = `${project.width}x${project.height}`;
    if (from === 'live' || from === 'camera') {
      const kind = from === 'live' ? 'gen' : 'camera';
      return {
        ...this.bare(project),
        cells: [{ ...newCell(), source: { kind, id }, synced: true, seed: 1 }],
        renderName: `videoarray-${from}-${Batch.slug(name)}-${size}`,
        programName: `${from} ${id}`,
      };
    }
    const timeline =
      project.timeline.on === sequence ? project.timeline : { ...project.timeline, on: sequence };
    if (!sequence && id && id !== project.openScene) {
      const data = JSON.parse(JSON.stringify(Scenes.dataOf(project, Scenes.find(project, id))));
      const made = Project.normalise({ ...project, gothic: Gothic.defaults(), ...data, timeline });
      made.renderName = `videoarray-${Batch.slug(name)}-${size}`;
      made.programName = `scene ${id}`;
      return made;
    }
    return timeline === project.timeline ? project : { ...project, timeline };
  },

  /* the project with one empty cell filling the output, and nothing over it */
  bare(project) {
    const defaults = Project.defaults();
    const made = { ...project };
    for (const key of SCENE_KEYS) made[key] = defaults[key];
    return Object.assign(made, {
      cols: 1,
      rows: 1,
      cellsFill: true,
      fourThree: project.program.fourThree,
      timeline: { ...project.timeline, on: false },
      countdown: { ...project.countdown, on: false },
      borders: defaults.borders,
      eventName: defaults.eventName,
    });
  },
};
