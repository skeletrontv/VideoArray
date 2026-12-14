/* panels/logos.js: the Logos section (Global group): a logo, or a folder of them, over every cell, chosen cells
 * or the whole frame: where, how big, in what colour, and when it shows.
 *
 * Adds to UI: buildLogos, refreshLogos, refreshLogoSources, logoNote
 *
 * The settings are Project.data.logos (Project.logoDefaults in core.js); Logos (logos.js) draws them, from the
 * images in Images (images.js).
 */
'use strict';

UI.SECTION_INFO.logos =
  'A logo (or a folder of logos) over every cell, chosen cells or once over the whole frame.\n\nTiming: always on, at intervals, when a cell swaps, or on the beat (Audio). With a folder, every cell can show the same logo, take turns, or pick at random; it changes each appearance.\n\nUnder textures puts grain, scanlines, dust and the vignette over the logo, so it sits in the footage.';

Object.assign(UI, {
  buildLogos() {
    const set = (change) => {
      change(Project.data.logos);
      Project.changed('logos');
    };

    const controls = (this.logoUi = {
      // the big "Use logos" switch: the settings show only while it's on
      on: this.button('Use logos', () => set((logos) => (logos.on = !logos.on)), '.use-switch'),
      // the logo: "images:folder" (all of it) or "image:id" (filled by refreshLogoSources)
      source: el('select', {
        id: 'logo-source',
        onchange: (event) => set((logos) => (logos.source = this.sourceFromValue(event.target.value))),
      }),
      scope: this.select(
        [
          ['all', 'Every cell'],
          ['chosen', 'Chosen cells'],
          ['frame', 'Whole frame'],
        ],
        (value) => set((logos) => (logos.scope = value))
      ),
      position: el('span.positions'),
      size: this.amount((value) => set((logos) => (logos.size = Math.max(0.02, value)))),
      margin: this.amount((value) => set((logos) => (logos.margin = value * 0.3))), // the slider's 100% is 0.3
      opacity: this.amount((value) => set((logos) => (logos.opacity = value))),
      colour: this.select(
        [
          ['original', 'Original'],
          ['white', 'White'],
          ['black', 'Black'],
          ['tint', 'Tint'],
        ],
        (value) => set((logos) => (logos.colour = value))
      ),
      tint: el('input', {
        type: 'color',
        oninput: (event) => set((logos) => (logos.tint = event.target.value)),
      }),
      blend: this.select(
        [
          ['crossfade', 'Normal'],
          ['screen', 'Screen'],
          ['add', 'Add'],
          ['multiply', 'Multiply'],
          ['overlay', 'Overlay'],
          ['difference', 'Difference'],
        ],
        (value) => set((logos) => (logos.blend = value))
      ),
      layer: this.select(
        [
          ['over', 'Over textures'],
          ['under', 'Under textures'],
        ],
        (value) => set((logos) => (logos.layer = value))
      ),
      timing: this.select(
        [
          ['always', 'Always'],
          ['interval', 'At intervals'],
          ['swaps', 'When cells swap'],
          ['beats', 'On the beat'],
        ],
        (value) => set((logos) => (logos.timing = value))
      ),
      every: this.number({ min: 0.25, max: 600, step: 0.25 }, (value) =>
        set((logos) => (logos.every = clamp(value || 6, 0.25, 600)))
      ),
      hold: this.number({ min: 0.05, max: 600, step: 0.05 }, (value) =>
        set((logos) => (logos.hold = clamp(value || 2.5, 0.05, 600)))
      ),
      fade: this.number({ min: 0, max: 10, step: 0.05 }, (value) =>
        set((logos) => (logos.fade = clamp(value || 0, 0, 10)))
      ),
      entrance: this.select(
        [
          ['fade', 'Fade'],
          ['glitch', 'Glitch'],
          ['crt', 'CRT on'],
          ['cut', 'Cut'],
        ],
        (value) => set((logos) => (logos.entrance = value))
      ),
      cycle: this.select(
        [
          ['same', 'Same everywhere'],
          ['sequence', 'Cell by cell'],
          ['random', 'Random'],
        ],
        (value) => set((logos) => (logos.cycle = value))
      ),
    });
    // a 3×3 pad of position buttons (LOGO_POSITIONS: top-left … bottom-right)
    controls.positionButtons = {};
    for (const key of Object.keys(LOGO_POSITIONS)) {
      const button = el('button.pos', {
        type: 'button',
        title: key,
        onclick: () => set((logos) => (logos.position = key)),
      });
      controls.positionButtons[key] = button;
      controls.position.append(button);
    }
    controls.body = el(
      'div',
      {},
      this.row('Logo', controls.source),
      this.row('On', controls.scope),
      this.row('Position', controls.position, el('span.unit', {}, 'margin'), controls.margin),
      this.row('Size', controls.size, controls.size.readout),
      this.row('Opacity', controls.opacity, controls.opacity.readout),
      this.row('Colour', controls.colour, controls.tint),
      this.row('Blend', controls.blend),
      this.row('Layer', controls.layer),
      this.row('Timing', controls.timing),
      (controls.everyRow = this.row('Every', controls.every, el('span.unit', {}, 's'))),
      (controls.holdRow = this.row('Show for', controls.hold, el('span.unit', {}, 's'))),
      this.row('Fade', controls.fade, el('span.unit', {}, 's'), controls.entrance),
      (controls.cycleRow = this.row('Folder', controls.cycle)),
      el(
        'div.buttons',
        {},
        this.reroll(() => set((logos) => (logos.seed = newSeed())), 'Reroll the logos')
      ),
      (controls.note = el('div.note'))
    );
    $('#logos').append(controls.on, controls.body);
  },

  refreshLogos() {
    const logos = Project.data.logos;
    const controls = this.logoUi;
    controls.on.classList.toggle('on', !!logos.on);
    controls.on.setAttribute('aria-pressed', String(!!logos.on));
    this.refreshLogoSources();
    controls.scope.value = logos.scope;
    for (const [position, button] of Object.entries(controls.positionButtons))
      button.classList.toggle('on', position === logos.position);
    controls.size.show(logos.size);
    controls.margin.show(logos.margin / 0.3);
    controls.opacity.show(logos.opacity);
    controls.colour.value = logos.colour;
    controls.tint.value = logos.tint;
    controls.tint.hidden = logos.colour !== 'tint';
    controls.blend.value = logos.blend;
    controls.layer.value = logos.layer;
    controls.timing.value = logos.timing;
    controls.every.value = logos.every;
    controls.hold.value = logos.hold;
    controls.fade.value = logos.fade;
    controls.entrance.value = logos.entrance;
    controls.cycle.value = logos.cycle;
    // rows that apply to the chosen timing and source
    const folder = logos.source && logos.source.kind === 'images';
    controls.everyRow.hidden = !(logos.timing === 'interval' || (logos.timing === 'always' && folder));
    controls.holdRow.hidden = logos.timing === 'always';
    controls.cycleRow.hidden = !folder;
    controls.body.hidden = !logos.on;
    const note = this.logoNote(logos);
    controls.note.textContent = note.text;
    controls.note.classList.toggle('error', note.error);
  },

  /* The logo picker: each image folder (all of it) and its images. Rebuilt only when the images or the choice
     change, so an open picker isn't rebuilt under the pointer. */
  refreshLogoSources() {
    const logos = Project.data.logos;
    const select = this.logoUi.source;
    const chosen = this.sourceValue(logos.source);
    const version = `${Images.version}|${Images.images.size}|${chosen}`;
    if (select.dataset.options !== version) {
      select.dataset.options = version;
      select.textContent = '';
      select.append(el('option', { value: '' }, '— pick a logo —'));
      for (const folder of Images.folderList())
        select.append(
          el(
            'optgroup',
            { label: folder.id },
            el(
              'option',
              { value: `images:${folder.id}` },
              `All of ${folder.name} (${folder.imageIds.length})`
            ),
            folder.imageIds.map((id) => el('option', { value: `image:${id}` }, Images.image(id).name))
          )
        );
      if (chosen && ![...select.options].some((option) => option.value === chosen))
        select.append(el('option', { value: chosen }, `${Media.sourceName(logos.source)} (not loaded)`));
    }
    select.value = chosen;
  },

  /* What's missing for the logos to show, or which cells show them: → { text, error } */
  logoNote(logos) {
    if (logos.on && !Images.listFor(logos.source).length)
      return { text: 'Pick a logo (add some under Logos & images)', error: true };
    if (logos.on && logos.scope === 'chosen') {
      const chosen = Project.data.cells.filter((cell) => cell.logo === 'on').length;
      return { text: `${plural(chosen, 'cell')} chosen (Cell group → Logo: On)`, error: false };
    }
    if (logos.on && logos.timing === 'swaps' && !Project.data.cells.some((cell) => Schedule.swapsOn(cell)))
      return { text: 'No cells swap: turn on swaps', error: false };
    return { text: '', error: false };
  },
});
