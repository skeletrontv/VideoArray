/* panels/logos.js: the Logos section (Global): logos over the cells or the whole frame.
 *
 * Adds to UI: buildLogos, refreshLogos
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
    const L = (this.logoUi = {
      on: el('input', { type: 'checkbox', onchange: (event) => set((x) => (x.on = event.target.checked)) }),
      source: el('select', {
        id: 'logo-source',
        onchange: (event) => {
          const value = event.target.value;
          const colon = value.indexOf(':');
          set((x) => (x.source = value ? { kind: value.slice(0, colon), id: value.slice(colon + 1) } : null));
        },
      }),
      scope: this.select(
        [
          ['all', 'Every cell'],
          ['chosen', 'Chosen cells'],
          ['frame', 'Whole frame'],
        ],
        (value) => set((x) => (x.scope = value))
      ),
      position: el('span.positions'),
      size: this.amount((value) => set((x) => (x.size = Math.max(0.02, value)))),
      margin: this.amount((value) => set((x) => (x.margin = value * 0.3))),
      opacity: this.amount((value) => set((x) => (x.opacity = value))),
      colour: this.select(
        [
          ['original', 'Original'],
          ['white', 'White'],
          ['black', 'Black'],
          ['tint', 'Tint'],
        ],
        (value) => set((x) => (x.colour = value))
      ),
      tint: el('input', { type: 'color', oninput: (event) => set((x) => (x.tint = event.target.value)) }),
      blend: this.select(
        [
          ['crossfade', 'Normal'],
          ['screen', 'Screen'],
          ['add', 'Add'],
          ['multiply', 'Multiply'],
          ['overlay', 'Overlay'],
          ['difference', 'Difference'],
        ],
        (value) => set((x) => (x.blend = value))
      ),
      layer: this.select(
        [
          ['over', 'Over textures'],
          ['under', 'Under textures'],
        ],
        (value) => set((x) => (x.layer = value))
      ),
      timing: this.select(
        [
          ['always', 'Always'],
          ['interval', 'At intervals'],
          ['swaps', 'When cells swap'],
          ['beats', 'On the beat'],
        ],
        (value) => set((x) => (x.timing = value))
      ),
      every: this.number({ min: 0.25, max: 600, step: 0.25 }, (value) =>
        set((x) => (x.every = clamp(value || 6, 0.25, 600)))
      ),
      hold: this.number({ min: 0.05, max: 600, step: 0.05 }, (value) =>
        set((x) => (x.hold = clamp(value || 2.5, 0.05, 600)))
      ),
      fade: this.number({ min: 0, max: 10, step: 0.05 }, (value) =>
        set((x) => (x.fade = clamp(value || 0, 0, 10)))
      ),
      entrance: this.select(
        [
          ['fade', 'Fade'],
          ['glitch', 'Glitch'],
          ['crt', 'CRT on'],
          ['cut', 'Cut'],
        ],
        (value) => set((x) => (x.entrance = value))
      ),
      cycle: this.select(
        [
          ['same', 'Same everywhere'],
          ['sequence', 'Cell by cell'],
          ['random', 'Random'],
        ],
        (value) => set((x) => (x.cycle = value))
      ),
    });
    L.positionButtons = {};
    for (const key of Object.keys(LOGO_POSITIONS)) {
      const button = el('button.pos', {
        type: 'button',
        title: key,
        onclick: () => set((x) => (x.position = key)),
      });
      L.positionButtons[key] = button;
      L.position.append(button);
    }
    L.body = el(
      'div',
      {},
      this.row('Logo', L.source),
      this.row('On', L.scope),
      this.row('Position', L.position, el('span.unit', {}, 'margin'), L.margin),
      this.row('Size', L.size, L.size.readout),
      this.row('Opacity', L.opacity, L.opacity.readout),
      this.row('Colour', L.colour, L.tint),
      this.row('Blend', L.blend),
      this.row('Layer', L.layer),
      this.row('Timing', L.timing),
      (L.everyRow = this.row('Every', L.every, el('span.unit', {}, 's'))),
      (L.holdRow = this.row('Show for', L.hold, el('span.unit', {}, 's'))),
      this.row('Fade', L.fade, el('span.unit', {}, 's'), L.entrance),
      (L.cycleRow = this.row('Folder', L.cycle)),
      el(
        'div.buttons',
        {},
        this.button('Reroll', () => set((x) => (x.seed = Math.floor(Math.random() * 1e9))), '.small')
      ),
      (L.note = el('div.note'))
    );
    $('#logos').append(this.check(L.on, 'Show logos'), L.body);
  },

  refreshLogos() {
    const logos = Project.data.logos;
    const L = this.logoUi;
    L.on.checked = logos.on;
    const key = logos.source ? `${logos.source.kind}:${logos.source.id}` : '';
    const optionKey = `${Images.version}|${Images.images.size}|${key}`;
    if (L.source.dataset.options !== optionKey) {
      L.source.dataset.options = optionKey;
      L.source.textContent = '';
      L.source.append(el('option', { value: '' }, '— pick a logo —'));
      for (const folder of Images.folderList()) {
        const group = el('optgroup', { label: folder.id });
        group.append(
          el('option', { value: `images:${folder.id}` }, `All of ${folder.name} (${folder.imageIds.length})`)
        );
        for (const id of folder.imageIds)
          group.append(el('option', { value: `image:${id}` }, Images.image(id).name));
        L.source.append(group);
      }
      if (key && ![...L.source.options].some((option) => option.value === key))
        L.source.append(el('option', { value: key }, `${Media.sourceName(logos.source)} (not loaded)`));
    }
    L.source.value = key;
    L.scope.value = logos.scope;
    for (const [position, button] of Object.entries(L.positionButtons))
      button.classList.toggle('on', position === logos.position);
    L.size.show(logos.size);
    L.margin.show(logos.margin / 0.3);
    L.opacity.show(logos.opacity);
    L.colour.value = logos.colour;
    L.tint.value = logos.tint;
    L.tint.hidden = logos.colour !== 'tint';
    L.blend.value = logos.blend;
    L.layer.value = logos.layer;
    L.timing.value = logos.timing;
    L.every.value = logos.every;
    L.hold.value = logos.hold;
    L.fade.value = logos.fade;
    L.entrance.value = logos.entrance;
    L.cycle.value = logos.cycle;
    const folder = logos.source && logos.source.kind === 'images';
    L.everyRow.hidden = !(logos.timing === 'interval' || (logos.timing === 'always' && folder));
    L.holdRow.hidden = logos.timing === 'always';
    L.cycleRow.hidden = !folder;
    L.body.classList.toggle('dimmed', !logos.on);
    const chosen = Project.data.cells.filter((cell) => cell.logo === 'on').length;
    const missing = logos.on && !Images.listFor(logos.source).length;
    L.note.classList.toggle('error', missing);
    L.note.textContent = missing
      ? 'Pick a logo (add some under Logos & images)'
      : logos.on && logos.scope === 'chosen'
        ? `${chosen} cell${chosen === 1 ? '' : 's'} chosen (Cell group → Logo: On)`
        : logos.on && logos.timing === 'swaps' && !Project.data.cells.some((cell) => Schedule.swapsOn(cell))
          ? 'No cells swap: turn on swaps'
          : '';
  },
});
