/* panels/reel.js: the Reel section (the phone app's Scene tab): Reroll deals the clips again, which clips play
 * when, where and for how long, and keeps everything else (look, transitions, logos, sound). Keep saves the take
 * playing so a few can be compared and gone back to.
 *
 * Adds to UI: buildReel, refreshReel, rerollReel, takeSeeds
 *
 * A take is only seeds: project.takes [{ id, name, swaps, cells }] where swaps is swaps.seed (swap times, clip
 * picks, in points, blends) and cells each cell's seed (its shuffled order). Restoring one puts the seeds back,
 * so a take plays and renders exactly as it did. The transport's die (#reroll, phone only) rerolls too.
 */
'use strict';

UI.SECTION_INFO.reel =
  'Reroll: a new deal of the clips (which ones play, when, where and for how long). The look, transitions, logos and sound stay as they are.\n\nKeep: saves the take playing. Tap a take to go back to it; ✕ forgets it. Takes are saved with the project.\n\nUndo also steps back through rerolls.';

Object.assign(UI, {
  MAX_TAKES: 12,

  buildReel() {
    const controls = (this.reelUi = {
      reroll: this.button('Reroll', () => this.rerollReel(), '.primary'),
      keep: this.button('+ Keep take', () => this.keepTake()),
      list: el('div.take-list'),
      note: el('div.note'),
    });
    $('#reel').append(el('div.buttons', {}, controls.reroll, controls.keep), controls.list, controls.note);
    // the phone's transport: a die beside Full
    const die = this.reroll(() => this.rerollReel(), 'Reroll the reel');
    die.id = 'reroll';
    $('#fullscreen').after(die);
  },

  /* the seeds that decide the deal now */
  takeSeeds(project = Project.data) {
    return { swaps: project.swaps.seed, cells: project.cells.map((cell) => cell.seed) };
  },

  rerollReel() {
    if (Exporter.running) return;
    const project = Project.data;
    project.swaps.seed = newSeed();
    for (const cell of project.cells) cell.seed = newSeed();
    Project.changed('swaps', { apart: true });
  },

  keepTake() {
    const project = Project.data;
    const taken = project.takes.map((take) => Number(take.name.replace(/\D/g, '')) || 0);
    const take = { id: uid('t'), name: `Take ${Math.max(0, ...taken) + 1}`, ...this.takeSeeds(project) };
    project.takes = [...project.takes, take].slice(-this.MAX_TAKES);
    Project.changed('takes', { apart: true });
  },

  useTake(take) {
    if (Exporter.running) return;
    const project = Project.data;
    project.swaps.seed = take.swaps;
    project.cells.forEach((cell, index) => {
      if (take.cells[index] !== undefined) cell.seed = take.cells[index];
    });
    Project.changed('swaps', { apart: true });
  },

  refreshReel() {
    const controls = this.reelUi;
    if (!controls) return;
    const project = Project.data;
    const now = JSON.stringify(this.takeSeeds(project));
    let current = null;
    controls.list.textContent = '';
    for (const take of project.takes) {
      const playing = JSON.stringify({ swaps: take.swaps, cells: take.cells }) === now;
      if (playing) current = take;
      const pick = this.button(take.name, () => this.useTake(take), playing ? '.on' : '');
      const remove = this.takeOutButton(`Forget ${take.name}`, () => {
        project.takes = project.takes.filter((other) => other.id !== take.id);
        Project.changed('takes', { apart: true });
      });
      controls.list.append(el('div.take-row', {}, pick, remove));
    }
    controls.keep.disabled = !!current;
    controls.note.textContent = current
      ? `Playing ${current.name}`
      : project.takes.length
        ? 'A new take: Keep it to come back to it'
        : 'Reroll until you like it, then Keep';
  },
});
