/* panels/masks.js: a mask bar's settings, in the Sequencer's Bar section (refreshBar).
 *
 * Adds to UI: maskRows, maskNote, maskWhole
 *
 * The settings are bar.mask (Masks.defaults, masks.js).
 */
'use strict';

Object.assign(UI, {
  /* what a mask does, in a few words (on its bar) */
  maskNote(m) {
    const on = m.on === 'even' ? '' : ` · ${MASK_STEPS[m.on].toLowerCase()}`;
    if (m.mode === 'flash')
      return `flashes · ${m.cells} at a time${m.on === 'even' ? ` · every ${m.every} s` : on}`;
    const way = m.order === 'random' ? '' : ` · ${MASK_WAYS[m.way][0].toLowerCase()}`;
    return `${m.closes ? 'closes' : 'opens'} · ${MASK_ORDERS[m.order].toLowerCase()}${way}${on}`;
  },

  /* a mask's length was set: it's a whole one again, not a part of one cut in two */
  maskWhole(bar) {
    if (bar.kind !== 'mask') return;
    delete bar.rollIn;
    delete bar.whole;
  },

  maskRows(bar, field) {
    const m = bar.mask;
    const set = (key) => (value) => {
      if (m[key] === value) return;
      m[key] = value;
      Project.changed('scenes', { apart: true });
    };
    const choice = (entries, key) => {
      const node = this.select(entries, set(key));
      node.value = m[key];
      return node;
    };
    const toggle = (options, key, pick = set(key)) => {
      const node = this.toggles(options, pick);
      node.show(String(m[key]));
      return node;
    };
    const whole = (key, low, high) =>
      field(
        m[key],
        { min: low, max: high, step: 1 },
        (v) => (m[key] = clamp(Math.round(v) || low, low, high))
      );
    const unit = (text) => el('span.unit', {}, text);
    const flash = m.mode === 'flash';
    const ramp = !flash && m.order === 'ramp';
    const heard = m.on !== 'even';
    const count = Masks.places(Project.data, Layout.compute(Project.data)).list.length || 1; // the wall's screens

    const soft = this.amount((value) => {
      m.soft = value;
      Project.changed('scenes');
    });
    soft.show(m.soft);
    const safe = el('input', { type: 'checkbox', onchange: () => set('safe')(safe.checked) });
    safe.checked = m.safe;
    const looks = Object.entries(MASK_LOOKS);
    const look = el(
      'select',
      { onchange: (event) => set('look')(event.target.value) },
      [...new Set(looks.map(([, [, group]]) => group))].map((group) =>
        el(
          'optgroup',
          { label: group },
          looks
            .filter(([, one]) => one[1] === group)
            .map(([value, [label]]) => el('option', { value }, label))
        )
      )
    );
    look.value = m.look;
    const die = () =>
      this.reroll(() => {
        m.salt++;
        Project.changed('scenes', { apart: true });
      }, 'Another random order');

    return [
      this.toggleRow(
        'Mask',
        toggle(
          [
            ['reveal', 'Reveal'],
            ['flash', 'Flashes'],
          ],
          'mode'
        ),
        'Reveal: from all black to all open, over the length of the bar.\n\nFlashes: only some screens are open at a time, others at each change.'
      ),
      !flash &&
        this.toggleRow(
          'Goes',
          toggle(
            [
              ['false', 'Opens'],
              ['true', 'Closes'],
            ],
            'closes',
            (value) => set('closes')(value === 'true')
          )
        ),
      !flash &&
        this.row(
          'Order',
          choice(Object.entries(MASK_ORDERS), 'order'),
          this.info(
            'Row by row opens a whole row (or column, or ring) together. Gradient is one ramp from black to clear, across all the screens as one picture.'
          )
        ),
      !flash &&
        m.order !== 'random' &&
        this.row(
          'Direction',
          choice(
            Object.entries(MASK_WAYS).map(([way, [label]]) => [way, label]),
            'way'
          )
        ),
      ramp && m.look !== 'cut' && this.row('Softness', soft, soft.readout),
      !flash &&
        ['one', 'random'].includes(m.order) &&
        this.row('At a time', whole('by', 1, count), unit(`of ${count}`), m.order === 'random' && die()),
      flash && this.row('Open', whole('cells', 1, count), unit(`of ${count}`), die()),
      this.row(
        flash ? 'Changes on' : 'Steps on',
        choice(
          Object.entries(MASK_STEPS).map(([key, label]) => [key, flash && key === 'even' ? 'Time' : label]),
          'on'
        ),
        this.info(
          flash
            ? 'Time: every so many seconds. Otherwise on what the sound input beside the timeline gives; with nothing to hear, by time.'
            : 'Evenly: spread over the bar. Otherwise a step on each hit of the sound input beside the timeline. In the last quarter of the bar the steps no hit came for go by themselves, so the bar always ends whole.\n\nWith nothing to hear it goes evenly.'
        )
      ),
      heard && this.row('Every', whole('each', 1, 64), unit(m.each === 1 ? 'hit' : 'hits')),
      heard && ramp && this.row('Takes', whole('steps', 1, 64), unit(m.steps === 1 ? 'step' : 'steps')),
      flash &&
        !heard &&
        this.row(
          'Every',
          field(m.every, { min: 0.05, max: 600, step: 0.1 }, (v) => (m.every = clamp(v || 1, 0.05, 600))),
          unit('s')
        ),
      flash &&
        this.check(
          safe,
          `At most ${Masks.SAFE} changes a second`,
          'Faster flashing can set off seizures in people with photosensitive epilepsy.'
        ),
      this.row('Look', look, this.info('How each screen opens and closes. Mix: another one each time.')),
      m.look !== 'cut' &&
        !(ramp && !heard) &&
        this.row(
          'Over',
          field(m.over, { min: 0, max: 10, step: 0.1 }, (v) => (m.over = clamp(v || 0, 0, 10))),
          unit('s')
        ),
    ].filter(Boolean);
  },
});
