/* panels/mosh.js: the Mosh section (Global): trails and datamosh-style events.
 *
 * Adds to UI: buildMosh, refreshMosh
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
    const m = (this.moshUi = {
      on: el('input', { type: 'checkbox', onchange: (event) => set((x) => (x.on = event.target.checked)) }),
      trails: this.amount((value) => set((x) => (x.trails = Math.min(0.97, value)))),
      trailBlend: this.select(
        Object.entries(TRAIL_BLENDS).map(([value, [label]]) => [value, label]),
        (value) => set((x) => (x.trailBlend = value))
      ),
      events: {},
      chance: this.amount((value) => set((x) => (x.chance = value))),
      trigger: this.select(
        [
          ['time', 'Every N seconds'],
          ['beats', 'Every N beats'],
        ],
        (value) => set((x) => (x.trigger = value))
      ),
      every: this.number({ min: 0.1, max: 60, step: 0.1 }, (value) =>
        set((x) => (x.every = clamp(value || 1, 0.1, 60)))
      ),
      everyBeats: this.number({ min: 1, max: 64, step: 1 }, (value) =>
        set((x) => (x.everyBeats = clamp(Math.round(value) || 4, 1, 64)))
      ),
      length: this.number({ min: 0.1, max: 10, step: 0.1 }, (value) =>
        set((x) => (x.length = clamp(value || 0.6, 0.1, 10)))
      ),
      stutterFrames: this.number({ min: 2, max: 12, step: 1 }, (value) =>
        set((x) => (x.stutterFrames = clamp(Math.round(value) || 3, 2, 12)))
      ),
      rewindSpeed: this.select(
        [
          ['1', '1×'],
          ['2', '2×'],
          ['4', '4×'],
        ],
        (value) => set((x) => (x.rewindSpeed = Number(value)))
      ),
      blockSize: this.amount((value) => set((x) => (x.blockSize = 0.02 + value * 0.18))),
      together: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.together = event.target.checked)),
      }),
    });
    const eventBoxes = Object.entries(MOSH_EVENTS).map(([name, label]) => {
      const box = el('input', {
        type: 'checkbox',
        onchange: (event) =>
          set((x) => {
            x.events = Object.keys(MOSH_EVENTS).filter((key) =>
              key === name ? event.target.checked : x.events.includes(key)
            );
          }),
      });
      m.events[name] = box;
      return el('label.check', {}, box, el('span', {}, label));
    });
    m.body = el(
      'div',
      {},
      this.row('Trails', m.trails, m.trails.readout),
      (m.trailBlendRow = this.row('Trail blend', m.trailBlend)),
      el(
        'div.blend-head',
        {},
        'Events',
        this.info(
          'Now and then a cell breaks up for a moment:\n\nFreeze: holds a frame.\nStutter: repeats the last few frames.\nRewind: plays the last moments backwards.\nSmear: one row or column stretched across the rest.\nBlock bleed: blocks of the last frame drift over the new one, like a broken video file.\n\nEach slot (every N seconds, or every N beats of the Audio track) a cell has an event with this chance, picked from the ticked ones.'
        )
      ),
      el('div.blend-grid', {}, ...eventBoxes),
      this.row('Chance', m.chance, m.chance.readout),
      this.row('Slots', m.trigger),
      (m.everyRow = this.row('Every', m.every, el('span.unit', {}, 's'))),
      (m.everyBeatsRow = this.row('Every', m.everyBeats, el('span.unit', {}, 'beats'))),
      this.row('Length', m.length, el('span.unit', {}, 's (about)')),
      (m.stutterRow = this.row('Stutter', m.stutterFrames, el('span.unit', {}, 'frames'))),
      (m.rewindRow = this.row('Rewind', m.rewindSpeed)),
      (m.blockRow = this.row('Blocks', m.blockSize, m.blockSize.readout)),
      this.check(m.together, 'All cells at the same moments'),
      el(
        'div.buttons',
        {},
        this.button('Reroll', () => set((x) => (x.seed = Math.floor(Math.random() * 1e9))), '.small')
      )
    );
    $('#mosh').append(this.check(m.on, 'Use mosh'), m.body);
  },

  refreshMosh() {
    const mosh = Project.data.mosh;
    const m = this.moshUi;
    m.on.checked = mosh.on;
    m.trails.show(mosh.trails);
    m.trailBlend.value = mosh.trailBlend;
    m.trailBlendRow.hidden = !(mosh.trails > 0);
    for (const [name, box] of Object.entries(m.events)) box.checked = mosh.events.includes(name);
    m.chance.show(mosh.chance);
    m.trigger.value = mosh.trigger;
    if (document.activeElement !== m.every) m.every.value = mosh.every;
    if (document.activeElement !== m.everyBeats) m.everyBeats.value = mosh.everyBeats;
    m.everyRow.hidden = mosh.trigger !== 'time';
    m.everyBeatsRow.hidden = mosh.trigger !== 'beats';
    if (document.activeElement !== m.length) m.length.value = mosh.length;
    if (document.activeElement !== m.stutterFrames) m.stutterFrames.value = mosh.stutterFrames;
    m.stutterRow.hidden = !mosh.events.includes('stutter');
    m.rewindSpeed.value = String(mosh.rewindSpeed);
    m.rewindRow.hidden = !mosh.events.includes('rewind');
    m.blockSize.show((mosh.blockSize - 0.02) / 0.18);
    m.blockRow.hidden = !mosh.events.includes('bleed');
    m.together.checked = mosh.together;
    m.body.classList.toggle('dimmed', !mosh.on);
  },
});
