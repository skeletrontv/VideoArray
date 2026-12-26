/* panels/presets.js: the Presets section (left panel): save the Look, Frame, Transitions and Mosh settings as a
 * preset, and put a preset on the working setup.
 *
 * Adds to UI: buildPresets, savePreset, refreshPresets, presetRow, removePresets
 *
 * The presets are Presets' (presets.js), kept in this browser for every composition, not in the project.
 */
'use strict';

UI.SECTION_INFO.presets =
  'Save the Look, Frame, Transitions and Mosh settings (the parts ticked) as a preset, and put them on any composition later. Presets stay in this browser, not in the project file.\n\nApply replaces those settings (Undo takes it back); Update saves the current settings into the preset. The letters show what a preset holds: L Look, F Frame, T Transitions, M Mosh.\n\nCtrl + click picks one more preset, Shift + click a run: the buttons on one of them then do all. Apply puts them on from the top down, so a look and a Mosh preset go on together.';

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
    this.presetPicks = new Picks(controls.list, { remove: (ids) => this.removePresets(ids) });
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
    this.presetPicks.show();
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
    const ids = () => this.presetPicks.on(preset.id);
    const all = () => ids().map((id) => Presets.list.find((one) => one.id === id));
    const update = () => {
      const list = all();
      if (list.length > 1 && !confirm(`Save the current settings into ${list.length} presets?`)) return;
      Presets.update(...list);
    };
    const row = el(
      'div.scene-row',
      {},
      el(
        'span.scene-grid.preset-holds',
        { title: `Holds: ${holds.map(([, [label]]) => label).join(', ')}` },
        parts.map(([part, [label]]) => (preset.parts[part] ? label[0] : '·')).join('')
      ),
      name,
      this.button('Apply', () => Presets.apply(...all()), '.small'),
      this.button('Update', update, '.small'),
      this.button('×', () => this.removePresets(ids()), '.small.quiet')
    );
    return this.presetPicks.row(row, preset.id);
  },

  removePresets(ids) {
    const presets = Presets.list.filter((preset) => ids.includes(preset.id));
    if (!presets.length) return;
    const what = presets.length === 1 ? `the preset "${presets[0].name}"` : `${presets.length} presets`;
    if (confirm(`Delete ${what}?`)) Presets.remove(...presets);
  },
});
