/* lens.js (panel): the zoom-in map's camera transitions (genlens.js): the parts a zoom is made of and how much of each.
 *
 * Adds to UI: lensControls, lensRows, refreshLens
 * (live.js makes them into its rows, and `set` there puts an edit on the picked recipe)
 */
'use strict';

Object.assign(UI, {
  lensControls(set) {
    const pick = (key, list) =>
      this.select(Object.entries(list), (value) => set((gen) => (gen[key] = value)));
    const amount = (key) => this.amount((value) => set((gen) => (gen[key] = value)));
    const any = (list) => {
      const keys = Object.keys(list);
      return keys[Math.floor(Math.random() * keys.length)];
    };
    return {
      camMix: this.toggles(Object.entries(CAM_MIXES), (value) => set((gen) => (gen.camMix = value))),
      camShot: this.select(
        [['', 'Your own'], ...Object.entries(CAM_SHOTS).map(([key, [name]]) => [key, name])],
        (key) => key && set((gen) => Object.assign(gen, GenLens.settingsOf(key)), { apart: true })
      ),
      camDice: this.reroll(
        () =>
          set(
            (gen) =>
              Object.assign(gen, {
                camMove: any(CAM_MOVES),
                camBreak: any(CAM_BREAKS),
                camFrom: any(CAM_FROM),
                camFocus: any(CAM_FOCUS),
                camLight: any(CAM_LIGHT),
                camScan: any(CAM_SCANS),
              }),
            { apart: true }
          ),
        'Reroll: other parts'
      ),
      camMove: pick('camMove', CAM_MOVES),
      camBreak: pick('camBreak', CAM_BREAKS),
      camFrom: pick('camFrom', CAM_FROM),
      camFocus: pick('camFocus', CAM_FOCUS),
      camLight: pick('camLight', CAM_LIGHT),
      camScan: pick('camScan', CAM_SCANS),
      camSpeed: amount('camSpeed'),
      camGrain: amount('camGrain'),
      camBlur: amount('camBlur'),
      camShake: amount('camShake'),
      camView: this.toggles(
        [
          ['on', 'On'],
          ['off', 'Off'],
        ],
        (value) => set((gen) => (gen.camView = value))
      ),
    };
  },

  lensRows(controls) {
    const slider = (name, key, text) => this.row(name, controls[key], controls[key].readout, this.info(text));
    return el(
      'div.fold.starts-open',
      { dataset: { key: 'live-lens' } },
      el('div.fold-head', {}, el('span', {}, 'Zoom transitions')),
      el(
        'div.fold-body',
        {},
        this.toggleRow(
          'Each zoom',
          controls.camMix,
          'Same: every zoom, in and out, is the one set below. Mixed: another of the ready-made ones each time, all of them before any comes again. Any: the parts are picked anew each time.'
        ),
        (controls.camParts = el(
          'div',
          {},
          this.row('Ready-made', controls.camShot, controls.camDice),
          this.row(
            'Moves',
            controls.camMove,
            this.info('How the view gets there. Cut: at once, halfway through.')
          ),
          this.row('Breaks up', controls.camBreak, this.info('What the picture turns into on the way.')),
          (controls.camFromRow = this.row(
            'From',
            controls.camFrom,
            this.info(
              'Where the break-up starts. It goes over the picture from there, and the picture comes back the same way. A scan, a shutter, a light leak and a smear go that way too.'
            )
          )),
          this.row(
            'Focus',
            controls.camFocus,
            this.info(
              'Slips after: sharp first, then a short blur. Pulls into focus: blurred as it arrives. Hunts: past it and back, like an autofocus. At every move: blurred while it moves, sharp where it stops, as in a triple zoom.'
            )
          ),
          this.row(
            'Light',
            controls.camLight,
            this.info('Aperture closes: shuts right down on the spot, then opens where the zoom got to.')
          ),
          this.row(
            'Scan',
            controls.camScan,
            this.info(
              'Goes over the picture the way From says. Line, Radar sweep and Interlaced uncover the new view as they go (best with Moves on Cut); with a break-up, the sharp picture.'
            )
          )
        )),
        slider(
          'Speed',
          'camSpeed',
          'How short the zooms are: from three quarters of a second down to a sixth, at 120 a minute. Triple zooms, apertures and scans take about twice as long. The picture gathers and settles in about twice that.'
        ),
        slider('Break-up', 'camGrain', 'How coarse and how scattered the picture gets. 0: it stays whole.'),
        slider('Blur', 'camBlur', 'How far out of focus it goes. 0: always sharp.'),
        (controls.camShakeRow = slider('Shake', 'camShake', 'A knock to the camera as it lands.')),
        this.toggleRow(
          'Settings',
          controls.camView,
          'The focal length, f-stop, shutter and ISO along the top (with Lettering on Full).'
        )
      )
    );
  },

  refreshLens(gen) {
    const controls = this.liveUi;
    controls.camMix.show(gen.camMix);
    controls.camView.show(gen.camView);
    for (const key of ['camMove', 'camBreak', 'camFrom', 'camFocus', 'camLight', 'camScan'])
      controls[key].value = gen[key];
    for (const key of ['camSpeed', 'camGrain', 'camBlur', 'camShake']) controls[key].show(gen[key]);
    controls.camShot.value = GenLens.nameOf(gen);
    controls.camParts.hidden = gen.camMix !== 'same';
    controls.camShakeRow.hidden = gen.camMix === 'ready'; // (each has its own)
  },
});
