/* panels/mosh.js: Mosh, an item of the Transitions section's Transition effects (added from its + Add, taken out
 * with ✕, which turn mosh.on on and off): trails (each frame keeps some of the last) and datamosh-style events
 * (freeze, stutter, rewind, smear, block bleed) now and then, with their settings under it.
 *
 * Adds to UI: buildMosh, refreshMosh
 *
 * The settings are Project.data.mosh (Project.moshDefaults in core.js); Mosh (mosh.js) draws them.
 */
'use strict';

UI.SECTION_INFO.mosh =
  'Datamosh-style breakups on the cells.\n\nTrails: each frame keeps some of the last one (feedback); Lighten and Screen leave bright streaks.\n\nEvents: freezes, stutters, rewinds, smears and block bleed now and then, per cell or all together, on a timer or on the beat. They work on what the cells show, so the render matches the preview. A cell can turn mosh off in the Cell group.';

Object.assign(UI, {
  buildMosh() {
    const set = (change) => {
      change(Project.data.mosh);
      Project.changed('mosh');
    };
    const checkbox = (key) =>
      el('input', {
        type: 'checkbox',
        onchange: (event) => set((mosh) => (mosh[key] = event.target.checked)),
      });
    const controls = (this.moshUi = {
      remove: this.takeOutButton('Take Mosh out', () => set((mosh) => (mosh.on = false))),
      trails: this.amount((value) => set((mosh) => (mosh.trails = Math.min(0.97, value)))), // 1 would never fade
      trailBlend: this.select(
        Object.entries(TRAIL_BLENDS).map(([value, [label]]) => [value, label]),
        (value) => set((mosh) => (mosh.trailBlend = value))
      ),
      events: {}, // a checkbox per MOSH_EVENTS name
      chance: this.amount((value) => set((mosh) => (mosh.chance = value))),
      trigger: this.select(
        [
          ['time', 'Every N seconds'],
          ['beats', 'Every N beats'],
        ],
        (value) => set((mosh) => (mosh.trigger = value))
      ),
      every: this.number({ min: 0.1, max: 60, step: 0.1 }, (value) =>
        set((mosh) => (mosh.every = clamp(value || 1, 0.1, 60)))
      ),
      everyBeats: this.number({ min: 1, max: 64, step: 1 }, (value) =>
        set((mosh) => (mosh.everyBeats = clamp(Math.round(value) || 4, 1, 64)))
      ),
      length: this.number({ min: 0.1, max: 10, step: 0.1 }, (value) =>
        set((mosh) => (mosh.length = clamp(value || 0.6, 0.1, 10)))
      ),
      stutterFrames: this.number({ min: 2, max: 12, step: 1 }, (value) =>
        set((mosh) => (mosh.stutterFrames = clamp(Math.round(value) || 3, 2, 12)))
      ),
      rewindSpeed: this.select(
        [
          ['1', '1×'],
          ['2', '2×'],
          ['4', '4×'],
        ],
        (value) => set((mosh) => (mosh.rewindSpeed = Number(value)))
      ),
      blockSize: this.amount((value) => set((mosh) => (mosh.blockSize = 0.02 + value * 0.18))), // 2–20% of the cell
      together: checkbox('together'),
    });
    const eventBoxes = Object.entries(MOSH_EVENTS).map(([name, label]) => {
      const box = el('input', {
        type: 'checkbox',
        onchange: (event) =>
          set((mosh) => {
            mosh.events = Object.keys(MOSH_EVENTS).filter((key) =>
              key === name ? event.target.checked : mosh.events.includes(key)
            );
          }),
      });
      controls.events[name] = box;
      return el('label.check', {}, box, el('span', {}, label));
    });
    controls.body = el(
      'div',
      {},
      this.row('Trails', controls.trails, controls.trails.readout),
      (controls.trailBlendRow = this.row('Trail blend', controls.trailBlend)),
      el(
        'div.blend-head',
        {},
        'Events',
        this.info(
          'Now and then a cell breaks up for a moment:\n\nFreeze: holds a frame.\nStutter: repeats the last few frames.\nRewind: plays the last moments backwards.\nSmear: one row or column stretched across the rest.\nBlock bleed: blocks of the last frame drift over the new one, like a broken video file.\n\nEach slot (every N seconds, or every N beats of the Audio track) a cell has an event with this chance, picked from the ticked ones.'
        )
      ),
      el('div.blend-grid', {}, ...eventBoxes),
      this.row('Chance', controls.chance, controls.chance.readout),
      this.row('Slots', controls.trigger),
      (controls.everyRow = this.row('Every', controls.every, el('span.unit', {}, 's'))),
      (controls.everyBeatsRow = this.row('Every', controls.everyBeats, el('span.unit', {}, 'beats'))),
      this.row('Length', controls.length, el('span.unit', {}, 's (about)')),
      (controls.stutterRow = this.row('Stutter', controls.stutterFrames, el('span.unit', {}, 'frames'))),
      (controls.rewindRow = this.row('Rewind', controls.rewindSpeed)),
      (controls.blockRow = this.row('Blocks', controls.blockSize, controls.blockSize.readout)),
      this.check(controls.together, 'All cells at the same moments'),
      el(
        'div.buttons',
        {},
        this.reroll(() => set((mosh) => (mosh.seed = newSeed())), 'Reroll the mosh')
      )
    );
    controls.item = el(
      'div.mosh-item',
      {},
      el(
        'div.row.add-item',
        {},
        el('span.row-label.wide.mosh-name', {}, 'Mosh'),
        this.info(UI.SECTION_INFO.mosh),
        controls.remove
      ),
      controls.body
    );
    $('#swap-mosh').append(controls.item);
  },

  /* The settings back into the controls; rows for events that aren't ticked are hidden. */
  refreshMosh() {
    const mosh = Project.data.mosh;
    const controls = this.moshUi;
    controls.item.hidden = !mosh.on;
    controls.trails.show(mosh.trails);
    controls.trailBlend.value = mosh.trailBlend;
    controls.trailBlendRow.hidden = !(mosh.trails > 0);
    for (const [name, box] of Object.entries(controls.events)) box.checked = mosh.events.includes(name);
    controls.chance.show(mosh.chance);
    controls.trigger.value = mosh.trigger;
    if (document.activeElement !== controls.every) controls.every.value = mosh.every;
    if (document.activeElement !== controls.everyBeats) controls.everyBeats.value = mosh.everyBeats;
    controls.everyRow.hidden = mosh.trigger !== 'time';
    controls.everyBeatsRow.hidden = mosh.trigger !== 'beats';
    if (document.activeElement !== controls.length) controls.length.value = mosh.length;
    if (document.activeElement !== controls.stutterFrames) controls.stutterFrames.value = mosh.stutterFrames;
    controls.stutterRow.hidden = !mosh.events.includes('stutter');
    controls.rewindSpeed.value = String(mosh.rewindSpeed);
    controls.rewindRow.hidden = !mosh.events.includes('rewind');
    controls.blockSize.show((mosh.blockSize - 0.02) / 0.18);
    controls.blockRow.hidden = !mosh.events.includes('bleed');
    controls.together.checked = mosh.together;
  },
});
