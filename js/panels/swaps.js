/* panels/swaps.js: the Swaps & blends section (Global group): cells jump to a new clip now and then and blend
 * into it. When they swap, where the new clip comes from, its speed, the blend's length, and which blend modes
 * and TV transitions are picked from.
 *
 * Adds to UI: buildSwaps, refreshSwaps, refreshTransitionFolders
 *
 * The settings are Project.data.swaps (Project.swapDefaults in core.js); the swap timelines are Schedule's
 * (schedule.js), the blend modes BLEND_MODES (schedule.js) and the TV transitions TRANSITIONS (transitions.js).
 */
'use strict';

UI.SECTION_INFO.swaps =
  'Cells jump to a new clip from time to time and blend into it.\n\nThe random sequence is stored with the project, so the preview and every render match. Reroll for a different one.\n\nCells can opt in or out in the Cell group.';

Object.assign(UI, {
  buildSwaps() {
    const set = (change) => {
      change(Project.data.swaps);
      Project.changed('swaps');
    };
    const checkbox = (key) =>
      el('input', {
        type: 'checkbox',
        onchange: (event) => set((swaps) => (swaps[key] = event.target.checked)),
      });
    const controls = (this.swapsUi = {
      on: checkbox('on'),
      when: this.select(
        [
          ['both', 'End or random'],
          ['end', 'Clip end'],
          ['random', 'Random times'],
          ['beats', 'On the beat'],
        ],
        (value) => set((swaps) => (swaps.when = value))
      ),
      every: this.number({ min: 0.25, max: 600, step: 0.25 }, (value) =>
        set((swaps) => (swaps.every = clamp(value || 4, 0.25, 600)))
      ),
      jitter: el('input', {
        type: 'range',
        min: 0,
        max: 100,
        title: 'How much the time between swaps varies',
        oninput: (event) => set((swaps) => (swaps.jitter = Number(event.target.value) / 100)),
      }),
      pool: this.select(
        [
          ['cell', "Cell's folder"],
          ['library', 'Whole library'],
          ['favourites', 'Favourites ★'],
        ],
        (value) => set((swaps) => (swaps.pool = value))
      ),
      inPoint: this.select(
        [
          ['random', 'Random point'],
          ['start', 'Clip start'],
        ],
        (value) => set((swaps) => (swaps.inPoint = value))
      ),
      speedMin: this.number({ min: 0.1, max: 8, step: 0.05 }, (value) =>
        set((swaps) => (swaps.speedMin = clamp(value || 1, 0.1, 8)))
      ),
      speedMax: this.number({ min: 0.1, max: 8, step: 0.05 }, (value) =>
        set((swaps) => (swaps.speedMax = clamp(value || 1, 0.1, 8)))
      ),
      transition: this.number({ min: 0, max: 30, step: 0.1 }, (value) =>
        set((swaps) => (swaps.transition = clamp(value || 0, 0, 30)))
      ),
      freeze: checkbox('freeze'),
      together: checkbox('together'),
      blends: {}, // a checkbox per blend mode, TV transition and 'clip', by name
      clipFolder: el('select', {
        id: 'transition-folder',
        onchange: (event) => set((swaps) => (swaps.transitionFolder = event.target.value)),
      }),
      clipBlend: this.select(
        [
          ['screen', 'Screen'],
          ['add', 'Add'],
          ['overlay', 'Overlay'],
          ['crossfade', 'Normal'],
        ],
        (value) => set((swaps) => (swaps.transitionBlend = value))
      ),
      note: el('div.note'),
    });
    // the blend modes and TV transitions to pick from: at least one stays ticked (crossfade, if you untick all)
    const blendBox = el('div.blend-grid');
    const tvBox = el('div.blend-grid');
    const choices = [
      ...Object.entries(BLEND_MODES).map(([mode, [label]]) => [mode, label, blendBox]),
      ...Object.entries(TRANSITIONS).map(([mode, [label]]) => [mode, label, tvBox]),
      ['clip', 'Transition clips', tvBox],
    ];
    for (const [mode, label, grid] of choices) {
      const box = el('input', {
        type: 'checkbox',
        onchange: () =>
          set((swaps) => {
            const chosen = choices.map(([name]) => name).filter((name) => controls.blends[name].checked);
            swaps.blends = chosen.length ? chosen : ['crossfade'];
          }),
      });
      controls.blends[mode] = box;
      grid.append(el('label.check', {}, box, el('span', {}, label)));
    }
    controls.clipBox = el(
      'div',
      {},
      this.row('Clip folder', controls.clipFolder),
      this.row('Clips drawn', controls.clipBlend)
    );
    // which rows show depends on when cells swap (refreshSwaps)
    controls.everyRow = this.row('Every', controls.every, el('span.unit', {}, 's ±'), controls.jitter);
    controls.everyBeats = this.number({ min: 1, max: 64, step: 1 }, (value) =>
      set((swaps) => (swaps.everyBeats = clamp(Math.round(value) || 4, 1, 64)))
    );
    controls.beatsRow = this.row(
      'Every',
      controls.everyBeats,
      el('span.unit', {}, 'beats'),
      this.info(
        'Needs a track (Audio section). Raise the jitter on Random times to vary it: each gap may halve or double.'
      )
    );
    controls.togetherRow = this.check(controls.together, 'All cells swap together');
    controls.body = el(
      'div',
      {},
      this.row('Swap', controls.when),
      controls.everyRow,
      controls.beatsRow,
      this.row('From', controls.pool),
      this.row('In point', controls.inPoint),
      this.row(
        'Speed',
        controls.speedMin,
        el('span.times', {}, 'to'),
        controls.speedMax,
        el('span.unit', {}, '×')
      ),
      this.row('Blend', controls.transition, el('span.unit', {}, 's')),
      el(
        'div.blend-head',
        {},
        'Blends',
        this.info(
          'One of the ticked blends is picked at random for each swap.\n\nEvery mode except crossfade mixes the two clips over the first half of the blend, then fades to the clean new clip.'
        )
      ),
      blendBox,
      el(
        'div.blend-head',
        {},
        'TV transitions',
        this.info(
          'Generated old-TV transitions, picked at random like the blends:\n\nStatic burst: snow over the cut.\nChannel change: the picture loses sync, snow, then the new channel rolls in with a green CH number.\nCRT off / on: the picture collapses to a line and a dot, then opens up again.\nVHS glitch: tearing and colour ghosts.\nVertical roll: the picture rolls up into the next one.\n\nTransition clips: your own clips (static, glitches, light leaks…) from a library folder, played over a cut. Each lasts as long as its clip, up to 4 s. Clips on black work best with Screen or Add.'
        )
      ),
      tvBox,
      controls.clipBox,
      this.check(
        controls.freeze,
        'Freeze outgoing clip',
        'The old clip stops on its last frame while the new one blends over it.'
      ),
      controls.togetherRow,
      el(
        'div.buttons',
        {},
        this.button('Reroll', () => set((swaps) => (swaps.seed = newSeed())), '.small')
      ),
      controls.note
    );
    $('#swaps').append(this.check(controls.on, 'Random swaps in every cell'), controls.body);
  },

  /* The settings back into the controls, and which rows apply to the chosen timing. */
  refreshSwaps() {
    const swaps = Project.data.swaps;
    const controls = this.swapsUi;
    controls.on.checked = swaps.on;
    controls.when.value = swaps.when;
    controls.every.value = swaps.every;
    controls.jitter.value = Math.round(swaps.jitter * 100);
    controls.pool.value = swaps.pool;
    controls.inPoint.value = swaps.inPoint;
    controls.speedMin.value = swaps.speedMin;
    controls.speedMax.value = swaps.speedMax;
    controls.transition.value = swaps.transition;
    controls.freeze.checked = swaps.freeze;
    controls.together.checked = swaps.together;
    for (const [mode, box] of Object.entries(controls.blends)) box.checked = swaps.blends.includes(mode);
    controls.clipBox.hidden = !swaps.blends.includes('clip');
    controls.clipFolder.value = swaps.transitionFolder;
    controls.clipBlend.value = swaps.transitionBlend;
    controls.clipFolder.classList.toggle(
      'error',
      swaps.blends.includes('clip') && !Media.folder(swaps.transitionFolder)
    );
    controls.everyRow.hidden = swaps.when === 'end' || swaps.when === 'beats';
    controls.beatsRow.hidden = swaps.when !== 'beats';
    controls.everyBeats.value = swaps.everyBeats;
    controls.togetherRow.hidden = swaps.when !== 'random';
    // cells can turn swaps on for themselves (Cell group) while they're off for the grid
    const forced = Project.data.cells.filter((cell) => cell.swaps === 'on').length;
    controls.body.classList.toggle('dimmed', !swaps.on && !forced);
    controls.note.textContent =
      !swaps.on && forced ? `Off for the grid · on in ${plural(forced, 'cell')}` : '';
  },

  /* The transition folder picker: the loaded folders, and the chosen one even while it isn't loaded. */
  refreshTransitionFolders() {
    const select = $('#transition-folder');
    const chosen = Project.data.swaps.transitionFolder;
    select.textContent = '';
    select.append(el('option', { value: '' }, '— pick a folder —'));
    select.append(...Media.folderList().map((folder) => this.folderOption(folder)));
    if (chosen && !Media.folder(chosen))
      select.append(el('option', { value: chosen }, `${chosen} (not loaded)`));
    select.value = chosen;
  },
});
