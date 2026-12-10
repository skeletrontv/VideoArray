/* panels/swaps.js: the Swaps & blends section (Global): when cells change clips and how they blend.
 *
 * Adds to UI: buildSwaps, refreshSwaps
 */
'use strict';

UI.SECTION_INFO.swaps =
  'Cells jump to a new clip from time to time and blend into it.\n\nThe random sequence is stored with the project, so the preview and every render match. Reroll for a different one.\n\nCells can opt in or out in the Cell group.';

Object.assign(UI, {
  buildSwaps() {
    const settings = () => Project.data.swaps;
    const set = (change) => {
      change(settings());
      Project.changed('swaps');
    };
    const s = (this.swap = {
      on: el('input', { type: 'checkbox', onchange: (event) => set((x) => (x.on = event.target.checked)) }),
      when: this.select(
        [
          ['both', 'End or random'],
          ['end', 'Clip end'],
          ['random', 'Random times'],
          ['beats', 'On the beat'],
        ],
        (value) => set((x) => (x.when = value))
      ),
      every: this.number({ min: 0.25, max: 600, step: 0.25 }, (value) =>
        set((x) => (x.every = clamp(value || 4, 0.25, 600)))
      ),
      jitter: el('input', {
        type: 'range',
        min: 0,
        max: 100,
        title: 'How much the time between swaps varies',
        oninput: (event) => set((x) => (x.jitter = Number(event.target.value) / 100)),
      }),
      pool: this.select(
        [
          ['cell', "Cell's folder"],
          ['library', 'Whole library'],
          ['favourites', 'Favourites ★'],
        ],
        (value) => set((x) => (x.pool = value))
      ),
      inPoint: this.select(
        [
          ['random', 'Random point'],
          ['start', 'Clip start'],
        ],
        (value) => set((x) => (x.inPoint = value))
      ),
      speedMin: this.number({ min: 0.1, max: 8, step: 0.05 }, (value) =>
        set((x) => (x.speedMin = clamp(value || 1, 0.1, 8)))
      ),
      speedMax: this.number({ min: 0.1, max: 8, step: 0.05 }, (value) =>
        set((x) => (x.speedMax = clamp(value || 1, 0.1, 8)))
      ),
      transition: this.number({ min: 0, max: 30, step: 0.1 }, (value) =>
        set((x) => (x.transition = clamp(value || 0, 0, 30)))
      ),
      freeze: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.freeze = event.target.checked)),
      }),
      together: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.together = event.target.checked)),
      }),
      blends: {},
      clipFolder: el('select', {
        id: 'transition-folder',
        onchange: (event) => set((x) => (x.transitionFolder = event.target.value)),
      }),
      clipBlend: this.select(
        [
          ['screen', 'Screen'],
          ['add', 'Add'],
          ['overlay', 'Overlay'],
          ['crossfade', 'Normal'],
        ],
        (value) => set((x) => (x.transitionBlend = value))
      ),
      note: el('div.note'),
    });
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
          set((x) => {
            const chosen = choices.map(([name]) => name).filter((name) => s.blends[name].checked);
            x.blends = chosen.length ? chosen : ['crossfade'];
          }),
      });
      s.blends[mode] = box;
      grid.append(el('label.check', {}, box, el('span', {}, label)));
    }
    s.clipBox = el('div', {}, this.row('Clip folder', s.clipFolder), this.row('Clips drawn', s.clipBlend));
    s.everyRow = this.row('Every', s.every, el('span.unit', {}, 's ±'), s.jitter);
    s.everyBeats = this.number({ min: 1, max: 64, step: 1 }, (value) =>
      set((x) => (x.everyBeats = clamp(Math.round(value) || 4, 1, 64)))
    );
    s.beatsRow = this.row(
      'Every',
      s.everyBeats,
      el('span.unit', {}, 'beats'),
      this.info(
        'Needs a track (Audio section). Raise the jitter on Random times to vary it: each gap may halve or double.'
      )
    );
    s.togetherRow = this.check(s.together, 'All cells swap together');
    s.body = el(
      'div',
      {},
      this.row('Swap', s.when),
      s.everyRow,
      s.beatsRow,
      this.row('From', s.pool),
      this.row('In point', s.inPoint),
      this.row('Speed', s.speedMin, el('span.times', {}, 'to'), s.speedMax, el('span.unit', {}, '×')),
      this.row('Blend', s.transition, el('span.unit', {}, 's')),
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
      s.clipBox,
      this.check(
        s.freeze,
        'Freeze outgoing clip',
        'The old clip stops on its last frame while the new one blends over it.'
      ),
      s.togetherRow,
      el(
        'div.buttons',
        {},
        this.button('Reroll', () => set((x) => (x.seed = Math.floor(Math.random() * 1e9))), '.small')
      ),
      s.note
    );
    $('#swaps').append(this.check(s.on, 'Random swaps in every cell'), s.body);
  },

  refreshSwaps() {
    const x = Project.data.swaps;
    const s = this.swap;
    s.on.checked = x.on;
    s.when.value = x.when;
    s.every.value = x.every;
    s.jitter.value = Math.round(x.jitter * 100);
    s.pool.value = x.pool;
    s.inPoint.value = x.inPoint;
    s.speedMin.value = x.speedMin;
    s.speedMax.value = x.speedMax;
    s.transition.value = x.transition;
    s.freeze.checked = x.freeze;
    s.together.checked = x.together;
    for (const [mode, box] of Object.entries(s.blends)) box.checked = x.blends.includes(mode);
    s.clipBox.hidden = !x.blends.includes('clip');
    s.clipFolder.value = x.transitionFolder;
    s.clipBlend.value = x.transitionBlend;
    s.clipFolder.classList.toggle('error', x.blends.includes('clip') && !Media.folder(x.transitionFolder));
    s.everyRow.hidden = x.when === 'end' || x.when === 'beats';
    s.beatsRow.hidden = x.when !== 'beats';
    s.everyBeats.value = x.everyBeats;
    s.togetherRow.hidden = x.when !== 'random';
    const forced = Project.data.cells.filter((cell) => cell.swaps === 'on').length;
    s.body.classList.toggle('dimmed', !x.on && !forced);
    s.note.textContent = x.on
      ? ''
      : forced
        ? `Off for the grid · on in ${forced} cell${forced === 1 ? '' : 's'}`
        : '';
  },

  /* The transition folder picker: the loaded folders, and the chosen one even while it isn't loaded. */
  refreshTransitionFolders() {
    const select = $('#transition-folder');
    const chosen = Project.data.swaps.transitionFolder;
    select.textContent = '';
    select.append(el('option', { value: '' }, '— pick a folder —'));
    select.append(...Media.folderList().map((folder) => this.folderOption(folder)));
    if (chosen && !Media.folder(chosen)) select.append(el('option', { value: chosen }, `${chosen} (not loaded)`));
    select.value = chosen;
  },
});
