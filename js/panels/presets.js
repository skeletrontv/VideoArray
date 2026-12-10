/* panels/presets.js: the Presets section (left panel): save the Look, Frame, Transitions and Mosh settings as a
 * preset, and put a preset on the working setup.
 *
 * Adds to UI: buildPresets, savePreset, refreshPresets, presetRow
 *
 * The presets are Presets' (presets.js), kept in this browser for every composition, not in the project.
 */
'use strict';

UI.SECTION_INFO.presets =
  'Save the Look, Frame, Transitions and Mosh settings (the parts ticked) as a preset, and put them on any composition later. Presets stay in this browser, not in the project file.\n\nApply replaces those settings (Undo takes it back); Update saves the current settings into the preset. The letters show what a preset holds: L Look, F Frame, T Transitions, M Mosh.';

Object.assign(UI, {
  buildPresets() {
    Presets.load();
    // which parts the next preset holds (all to start with)
    const ticks = Object.fromEntries(
      Object.entries(PRESET_PARTS).map(([part, [label]]) => [
        part,
        el('input', { type: 'checkbox', checked: true, 'aria-label': label }),
      ])
    );
    const controls = (this.presetsUi = {
      list: el('div.scene-list'),
      ticks,
      save: this.button('Save as preset', () => this.savePreset()),
    });
    $('#presets').append(
      controls.list,
      el(
        'div.preset-parts',
        {},
        ...Object.entries(PRESET_PARTS).map(([part, [label]]) =>
          el('label.check', {}, ticks[part], el('span', {}, label))
        )
      ),
      el('div.buttons', {}, controls.save)
    );
    for (const tick of Object.values(ticks))
      tick.onchange = () => (controls.save.disabled = !Object.values(ticks).some((box) => box.checked));
    Bus.on('presets', () => this.refreshPresets());
    this.refreshPresets();
  },

  /* The ticked parts of the working setup become a new preset, named "Preset N" (rename it in its row). */
  savePreset() {
    const parts = Object.keys(PRESET_PARTS).filter((part) => this.presetsUi.ticks[part].checked);
    if (!parts.length) return;
    let number = Presets.list.length + 1;
    while (Presets.list.some((preset) => preset.name === `Preset ${number}`)) number++;
    Presets.add(`Preset ${number}`, parts);
  },

  refreshPresets() {
    const list = this.presetsUi.list;
    list.textContent = '';
    list.append(...Presets.list.map((preset) => this.presetRow(preset)));
    if (!Presets.list.length) list.append(el('div.note', {}, 'No presets yet.'));
  },

  /* A preset: what it holds (LFTM), its name (editable), Apply, Update and ×. */
  presetRow(preset) {
    const parts = Object.entries(PRESET_PARTS);
    const holds = parts.filter(([part]) => preset.parts[part]);
    const name = el('input', {
      type: 'text',
      value: preset.name,
      spellcheck: false,
      maxLength: 40,
      onchange: (event) => Presets.rename(preset, event.target.value.trim() || preset.name),
    });
    const remove = () => confirm(`Delete the preset "${preset.name}"?`) && Presets.remove(preset);
    return el(
      'div.scene-row',
      {},
      el(
        'span.scene-grid.preset-holds',
        { title: `Holds: ${holds.map(([, [label]]) => label).join(', ')}` },
        parts.map(([part, [label]]) => (preset.parts[part] ? label[0] : '·')).join('')
      ),
      name,
      this.button('Apply', () => Presets.apply(preset), '.small'),
      this.button('Update', () => Presets.update(preset), '.small'),
      this.button('×', remove, '.small.quiet')
    );
  },
});
