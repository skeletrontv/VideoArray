/* panels/swaps.js: the Transitions section (Global group): cells jump to a new clip now and then and blend into it.
 * When they swap (and Sync: only on beats or bass / mid / high hits, on chosen beats of the count), where the new
 * clip comes from, its speed, the blend's length, and which blend modes and TV transitions are picked from (a list
 * with + Add and ✕, like the Sound effects, grouped by what each costs: TRANSITION_COSTS).
 *
 * Adds to UI: buildSwaps, refreshSwaps, refreshMoments, refreshTransitionFolders
 *
 * The settings are Project.data.swaps (Project.swapDefaults in core.js); the swap timelines are Schedule's
 * (schedule.js), Lively moment's scores Moments' (moments.js), the blend modes BLEND_MODES (schedule.js) and the TV transitions TRANSITIONS (transitions.js).
 */
'use strict';

UI.SECTION_INFO.swaps =
  'Random transition: cells jump to a new clip from time to time and blend into it with one of the transition effects.\n\nFreeze last frame: the old clip stops on its last frame while the new one blends over it.\n\nThe random sequence is stored with the project, so the preview and every render match. The die rolls a different one.\n\nCells can opt in or out in the Cell group.';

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
    // a button that is on or off (lit when on), for a setting of the swaps
    const switchButton = (label, key) => {
      const button = this.button(label, () => set((swaps) => (swaps[key] = !swaps[key])));
      button.dataset.key = key;
      button.setAttribute('aria-pressed', 'false');
      return button;
    };
    const controls = (this.swapsUi = {
      on: switchButton('Random transition', 'on'),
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
      // typed in seconds (up to Every): the gap between swaps is Every give or take this much
      vary: this.number({ min: 0, max: 600, step: 0.25 }, (value) =>
        set((swaps) => (swaps.jitter = swaps.every > 0 ? clamp((value || 0) / swaps.every, 0, 1) : 0))
      ),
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
          ['lively', 'Lively moment'],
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
      freeze: switchButton('Freeze last frame', 'freeze'),
      together: checkbox('together'),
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
      clipEffects: checkbox('clipEffects'),
      note: el('div.note'),
    });
    // the blends and TV transitions picked from at random: a row each (✕ takes it out; none = a plain cut),
    // + Add puts one back in; swaps.blends keeps this list's order, as it always has (the seeded picks read it)
    const choices = [
      ...Object.entries(BLEND_MODES).map(([mode, [label]]) => [mode, label, 'Blends']),
      ...Object.entries(TRANSITIONS).map(([mode, [label, group]]) => [mode, label, group]),
      ['clip', 'Transition clips', 'Medium'], // (a third clip to decode)
    ];
    const setBlends = (names) =>
      set((swaps) => {
        const chosen = choices.map(([name]) => name).filter((name) => names.includes(name));
        swaps.blends = chosen; // none: a plain cut
      });
    controls.blendList = el('div.add-list');
    controls.blendRows = {};
    // the rows under what they cost, the cheapest first
    controls.costs = ['Blends', ...TRANSITION_COSTS].map((group) => {
      const box = el('div', {}, el('div.cost-head', {}, group === 'Blends' ? 'Blends (light)' : group));
      controls.blendList.append(box);
      return { group, box };
    });
    for (const [mode, label, group] of choices) {
      const remove = this.takeOutButton(`Take ${label} out`, () =>
        setBlends(Project.data.swaps.blends.filter((name) => name !== mode))
      );
      const row = el('div.row.add-item', {}, el('span.row-label.wide', {}, label), remove);
      row.remove = remove;
      controls.blendRows[mode] = row;
      controls.costs.find((cost) => cost.group === group).box.append(row);
    }
    controls.addBlend = el('select.add-pick', {
      onchange: (event) => {
        const name = event.target.value;
        event.target.value = '';
        if (name === 'mosh') {
          Project.data.mosh.on = true;
          Project.changed('mosh', { apart: true });
        } else if (name.startsWith('group:')) {
          const group = name.slice(6);
          const names = controls.choices.filter(([, , g]) => g === group).map(([mode]) => mode);
          setBlends([...Project.data.swaps.blends, ...names]);
        } else if (name) setBlends([...Project.data.swaps.blends, name]);
      },
    });
    controls.choices = choices;
    controls.clipBox = el(
      'div',
      {},
      this.row('Clip folder', controls.clipFolder),
      (controls.clipBlendRow = this.row('Clips drawn', controls.clipBlend)),
      this.check(
        controls.clipEffects,
        'In and out with effects',
        'Off: a transition clip plays over the cut, drawn with the blend chosen above (Screen keys out its black).\n\nOn: the transition clip comes in over the outgoing clip with one of your other transition effects (picked at random, like any swap), plays on its own, then the next clip comes in over it with another. Each takes the Length (at most half the transition clip). With no other effects in the list, they crossfade.'
      )
    );
    // which rows show depends on when cells swap (refreshSwaps)
    controls.everyRow = el(
      'div.every-row',
      {},
      this.row(
        'Every',
        controls.every,
        el('span.unit', {}, 's ±'),
        controls.vary,
        el('span.unit', {}, 's'),
        this.info(
          'Each gap between swaps is Every, give or take up to the second number of seconds (± 0 = always exactly Every).'
        )
      )
    );
    controls.everyBeats = this.number({ min: 1, max: 64, step: 1 }, (value) =>
      set((swaps) => (swaps.everyBeats = clamp(Math.round(value) || 4, 1, 64)))
    );
    controls.beatsRow = this.row(
      'Every',
      controls.everyBeats,
      el('span.unit', {}, 'beats'),
      this.info(
        'Needs beats (beside the timeline: a track, or a typed or tapped BPM). Counts the hits chosen in Sync, if any. Raise the jitter on Random times to vary it: each gap may halve or double.'
      )
    );
    controls.togetherRow = this.check(controls.together, 'All cells swap together');
    // Sync: swaps land only on beats, or on bass / mid / high hits, and only on the lit beats of the count
    controls.sync = this.select(
      [
        ['off', 'Off'],
        ['beat', 'Beats'],
        ['bass', 'Bass hits'],
        ['mid', 'Mid hits'],
        ['high', 'High hits'],
      ],
      (value) => set((swaps) => (swaps.sync = value))
    );
    controls.syncRow = this.row(
      'Sync',
      controls.sync,
      this.info(
        'Makes swaps land only on the music: on a beat, or on a bass, mid or high hit of the track (hits are the moments that band jumps; Sensitivity in the Input pop-up finds more or fewer; once you place a line on a band’s bar, its hits are the moments it crosses that). With Every or Clip end, each swap moves to the nearest one; with On the beat, Every counts them.\n\nThe boxes are the beats of the count (Input → Count): swaps land only in the lit beats. ÷ cycles every beat, every other, every 4th, only the 1.\n\nBass, mid and high need a loaded or recorded track; beats also come from a typed or tapped BPM.'
      )
    );
    controls.syncSteps = this.stepRow(
      '',
      () => Project.data.swaps.syncSteps,
      (mask) => set((swaps) => (swaps.syncSteps = mask))
    );
    controls.body = el(
      'div',
      {},
      this.row('Swap', controls.when),
      controls.everyRow,
      controls.beatsRow,
      controls.syncRow,
      controls.syncSteps,
      this.row('From', controls.pool),
      this.row(
        'In point',
        controls.inPoint,
        this.info(
          'Random point: anywhere in the clip, leaving room for the swap.\n\nLively moment: a random point too, but mostly where something happens. Each clip is read once in the background (it stays remembered) and scored every quarter second by motion, cuts to a new shot and loud or sudden sound; dark and flat pictures count for less. Quiet stretches still come up now and then. A render waits until every clip has been read, so it matches the preview.\n\nClip start: from the beginning.'
        )
      ),
      (controls.moments = el('div.note')),
      this.row('Speed', controls.speedMin, el('span.times', {}, 'to'), controls.speedMax),
      (controls.blendRow = this.row('Blend', controls.transition, el('span.unit', {}, 's'))),
      (controls.effects = el(
        'div.fold',
        { dataset: { key: 'swap-effects' } },
        el(
          'div.fold-head',
          {},
          el('span', {}, 'Transition effects'),
          (controls.effectsMeta = el('span.fold-meta')),
          this.info(
            'One of these is picked at random for each swap; with none, cells cut straight to the new clip. + Add puts one in, ✕ takes it out. They are grouped by what they ask of the computer.\n\nVery light: they show one picture at a time, so a cell costs hardly more than when nothing changes. Static burst, Channel change, CRT off / on and Static storm; No signal (a blue screen), Colour bars, Side collapse, Scanline close, Shutter; Signal skip (jumps), Dropout (missing blocks), Punch in (three hard zooms), Torn signal and Stuck line (streaks pour from one line, a cheap stand-in for Pixel sort).\n\nLight: both pictures at once, like every blend. VHS glitch, Vertical roll, Pixelate, Beam sweep, Interlace.\n\nMedium: both, worked over. Heavy glitch, Noise dissolve, Dither. Transition clips are here too: your own clips (static, light leaks…) from a library folder, played over a cut. Each lasts as long as its clip, up to 4 s. Clips on black work best with Screen or Add.\n\nHeavy: Waves and Pixel sort (it has settings of its own under it). Many cells swapping at once with these can cost frames.\n\nBlend modes (Screen, Difference…) mix the two clips over the first half of the blend, then fade to the clean new clip.\n\nLive sources with Scene changes on Your Transitions use the list too, for their own changes (not transition clips), with Random transition on or off.\n\nMosh (at the bottom of + Add) is different: datamosh breakups with settings of their own. It runs on its own timer, every N seconds or beats, whether cells swap or not.'
          )
        ),
        el(
          'div.fold-body',
          {},
          controls.blendList,
          controls.clipBox,
          // Mosh (panels/mosh.js builds its item here): an effect of its own with its own settings, on its own timer
          (controls.moshSlot = el('div', { id: 'swap-mosh' })),
          el('div.buttons', {}, controls.addBlend)
        )
      )),
      controls.togetherRow,
      el(
        'div.buttons',
        {},
        this.reroll(() => set((swaps) => (swaps.seed = newSeed())), 'Reroll the swaps')
      ),
      controls.note
    );
    $('#swaps').append(el('div.toggles.switches', {}, controls.on, controls.freeze), controls.body);
    Bus.on('moments', () => this.refreshMoments());
  },

  /* The settings back into the controls, and which rows apply to the chosen timing. */
  refreshSwaps() {
    const swaps = Project.data.swaps;
    const controls = this.swapsUi;
    for (const button of [controls.on, controls.freeze]) {
      const on = !!swaps[button.dataset.key];
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
    }
    controls.when.value = swaps.when;
    controls.every.value = swaps.every;
    if (document.activeElement !== controls.vary)
      controls.vary.value = Math.round(swaps.every * swaps.jitter * 100) / 100;
    controls.pool.value = swaps.pool;
    controls.inPoint.value = swaps.inPoint;
    controls.speedMin.value = swaps.speedMin;
    controls.speedMax.value = swaps.speedMax;
    controls.transition.value = swaps.transition;
    controls.together.checked = swaps.together;
    for (const [mode, row] of Object.entries(controls.blendRows)) {
      row.hidden = !swaps.blends.includes(mode);
    }
    for (const { group, box } of controls.costs)
      box.hidden = !controls.choices.some(([mode, , g]) => g === group && swaps.blends.includes(mode));
    // + Add: the ones not in the list, grouped
    const add = controls.addBlend;
    add.textContent = '';
    add.append(el('option', { value: '' }, '+ Add'));
    for (const { group } of controls.costs) {
      const left = controls.choices.filter(([name, , g]) => g === group && !swaps.blends.includes(name));
      if (left.length)
        add.append(
          el(
            'optgroup',
            { label: group },
            ...left.map(([name, label]) => el('option', { value: name }, label)),
            // the whole group in one go
            left.length > 1 ? el('option', { value: `group:${group}` }, `All ${group.toLowerCase()}`) : ''
          )
        );
    }
    // Mosh last, set apart by a line: an effect of its own, with its own settings
    const mosh = Project.data.mosh.on;
    if (!mosh)
      add.append(
        el('option', { disabled: true, value: '-' }, '─'.repeat(40)),
        el('option.mosh-option', { value: 'mosh' }, 'MOSH')
      );
    add.value = '';
    add.hidden = swaps.blends.length === controls.choices.length && mosh;
    controls.effectsMeta.textContent =
      (swaps.blends.length ? String(swaps.blends.length) : 'cut') + (mosh ? ' + mosh' : '');
    controls.blendRow.hidden = !swaps.blends.length; // a cut has no length
    controls.clipBox.hidden = !swaps.blends.includes('clip');
    controls.clipFolder.value = swaps.transitionFolder;
    if (controls.clipFolder.value !== swaps.transitionFolder) this.refreshTransitionFolders(); // not listed yet
    controls.clipBlend.value = swaps.transitionBlend;
    controls.clipEffects.checked = !!swaps.clipEffects;
    controls.clipBlendRow.hidden = !!swaps.clipEffects;
    controls.clipFolder.classList.toggle(
      'error',
      swaps.blends.includes('clip') && !Media.sourceExists(Media.transitionSource(swaps.transitionFolder))
    );
    controls.everyRow.hidden = swaps.when === 'end' || swaps.when === 'beats';
    controls.beatsRow.hidden = swaps.when !== 'beats';
    controls.everyBeats.value = swaps.everyBeats;
    controls.togetherRow.hidden = swaps.when !== 'random';
    controls.sync.value = swaps.sync || 'off';
    controls.syncSteps.hidden = !swaps.sync || swaps.sync === 'off';
    controls.syncSteps.refresh();
    // cells can turn swaps on for themselves (Cell group) while they're off for the grid
    const forced = Project.data.cells.filter((cell) => cell.swaps === 'on').length;
    // off: the swap settings dim; Mosh (inside Transition effects) runs whether cells swap or not
    const off = !swaps.on && !forced;
    // (live sources may play their own scene changes with the effects, whether cells swap or not)
    const live = Generators.sent().some((gen) => gen.scenes === 'project');
    const lit = live ? [controls.effects, controls.blendRow, controls.blendList] : [controls.effects];
    for (const node of [...controls.body.children, controls.blendList, controls.clipBox])
      node.classList.toggle('dimmed', off && !lit.includes(node));
    this.refreshMoments();
    controls.note.textContent =
      !swaps.on && forced ? `Off for the grid · on in ${plural(forced, 'cell')}` : '';
  },

  /* Lively moment: how far reading the clips has got (Moments.progress) */
  refreshMoments() {
    const node = this.swapsUi.moments;
    const progress = Project.data.swaps.inPoint === 'lively' ? Moments.progress() : null;
    node.hidden = !progress;
    if (progress) node.textContent = `Reading clips: ${progress.done} of ${progress.total}`;
  },

  /* The transition folder picker: Fill.folders ("bin:id" for yours, else the disk folder's id), and the chosen one
     when it isn't among them: a disk folder one of yours stands for (chosen before yours could be: it plays on as
     it did), one that isn't loaded, or one of yours since deleted. */
  refreshTransitionFolders() {
    const select = $('#transition-folder');
    const chosen = Project.data.swaps.transitionFolder;
    select.textContent = '';
    select.append(el('option', { value: '' }, '— pick a folder —'));
    select.append(
      ...this.folderOptions(Fill.folders(), ({ source }) =>
        source.kind === 'bin' ? `bin:${source.id}` : source.id
      )
    );
    if (chosen && ![...select.options].some((option) => option.value === chosen)) {
      const missing = chosen.startsWith('bin:') ? 'deleted folder' : `${chosen} (not loaded)`;
      const folder = Media.folder(chosen);
      select.append(folder ? this.folderOption(folder) : el('option', { value: chosen }, missing));
    }
    select.value = chosen;
  },
});
