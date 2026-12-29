/* batch.js: batch renders: several renders in one go, one after another, into one folder.
 *
 * Defines: Batch
 *
 * The batch is a list of variations (Batch.variations): each thing ticked (the working setup, the sequence,
 * saved scenes) × copies (copy 1 keeps the seeds you have; each further copy gets new seeds for swaps,
 * shuffles, noise, logos and mosh, made from the copy number, so the same batch renders the same files
 * again) × 16:9 → 4:3 mode as set, or both off and on. Every variation is a full project copy handed to
 * Exporter.render with its own file name (project.renderName).
 */
'use strict';

const Batch = {
  defaults() {
    return {
      sources: ['working'], // 'working' | 'timeline' | a scene id
      copies: 1,
      fourThree: 'as', //     'as' (as set) | 'both' (off and on)
    };
  },

  /* the things that can be ticked → [[value, label]] */
  choices(project) {
    const list = [['working', 'Working setup']];
    if (Scenes.bars(project).length) list.push(['timeline', 'Sequence']);
    for (const scene of project.scenes) list.push([scene.id, `Scene: ${scene.name}`]);
    return list;
  },

  /* new seeds for copy `copy`, from the old ones */
  reseed(data, copy) {
    const next = (seed) =>
      (Math.imul((seed ^ Math.imul(copy + 1, 0x9e3779b1)) >>> 0, 0x85ebca77) >>> 0) % 1e9;
    for (const key of ['swaps', 'look', 'logos', 'mosh', 'gothic'])
      if (data[key]) data[key].seed = next(data[key].seed || 1);
    for (const cell of data.cells || []) cell.seed = next(cell.seed || 1);
    if (data.timeline) data.timeline.seed = next(data.timeline.seed || 1); // the sequence's random bars
  },

  slug(text) {
    return (
      String(text)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'render'
    );
  },

  /* the choices ticked that still exist */
  ticked(project) {
    const valid = this.choices(project).map(([value]) => value);
    return project.batch.sources.filter((source) => valid.includes(source));
  },
  copies(batch) {
    return clamp(Math.round(batch.copies) || 1, 1, 50);
  },

  /* how many variations() there are, without making them (each is a whole project) */
  count(project) {
    const { batch } = project;
    return this.ticked(project).length * this.copies(batch) * (batch.fourThree === 'both' ? 2 : 1);
  },

  /* → [{ label, project }] */
  variations(project) {
    const batch = project.batch;
    const clone = (value) => JSON.parse(JSON.stringify(value));
    const out = [];
    const copies = this.copies(batch);
    for (const source of this.ticked(project)) {
      let base = clone(project);
      let label;
      if (source === 'working') {
        base.timeline.on = false;
        label = 'working';
      } else if (source === 'timeline') {
        base.timeline.on = true;
        label = 'timeline';
      } else {
        const scene = Scenes.find(project, source);
        Object.assign(base, { gothic: Gothic.defaults() }, Scenes.dataOf(project, scene));
        base.timeline.on = false;
        label = scene.name;
      }
      for (let copy = 0; copy < copies; copy++) {
        const made = clone(base);
        if (copy > 0) {
          this.reseed(made, copy);
          for (const scene of made.scenes) this.reseed(scene.data, copy);
        }
        const modes = batch.fourThree === 'both' ? [false, true] : [null];
        for (const fourThree of modes) {
          const variant = modes.length > 1 ? clone(made) : made;
          if (fourThree !== null) {
            variant.fourThree = fourThree;
            variant.groupsFit = false;
            variant.composition.fourThree = fourThree;
            for (const scene of variant.scenes) scene.data.fourThree = fourThree;
          }
          const parts = [Exporter.baseName(project), this.slug(label)];
          if (copies > 1) parts.push(`v${copy + 1}`);
          if (fourThree !== null) parts.push(fourThree ? '43' : '169');
          variant.renderName = parts.join('-');
          out.push({
            label: `${label}${copies > 1 ? ` v${copy + 1}` : ''}${fourThree === null ? '' : fourThree ? ' 4:3' : ' 16:9'}`,
            project: Project.normalise(variant),
          });
        }
      }
    }
    return out;
  },
};
