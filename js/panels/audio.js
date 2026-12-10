/* panels/audio.js: the Audio section (Global): the soundtrack, live input, and what the picture does with the sound.
 *
 * Adds to UI: buildAudio, refreshDevices, openInput, audioMessage, refreshAudio, refreshMeter
 */
'use strict';

UI.SECTION_INFO.audio =
  "A soundtrack for the render, and what the picture does with it.\n\nLoad an audio file, or record an input: a microphone, a sound device (on Windows, a loopback input such as Stereo Mix records what the computer plays), or the sound of a browser tab or the whole screen (tick Share audio in the dialog).\n\nThe track is analysed for bass, mid, high and beats. The preview and the render read the same analysis, so they match. The track isn't saved with the project: load it again after reopening.";

Object.assign(UI, {
  buildAudio() {
    const set = (change, what = 'audio') => {
      change(Project.data.audio);
      if (what === 'beats') Schedule.mediaChanged();
      Project.changed('audio');
    };
    const fileInput = el('input', {
      type: 'file',
      hidden: true,
      accept: 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.opus,.webm',
      onchange: async (event) => {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        this.audioMessage('Reading the track…');
        try {
          await Sound.loadFile(file);
          this.audioMessage('');
        } catch (error) {
          this.audioMessage(`Couldn't read that file: ${error.message}`, true);
        }
      },
    });
    const A = (this.audioUi = {
      on: el('input', { type: 'checkbox', onchange: (event) => set((x) => (x.on = event.target.checked)) }),
      track: el('div.note.track'),
      load: this.button('Load track', () => fileInput.click()),
      clear: this.button('Remove', () => Sound.clear(), '.small.quiet'),
      device: el('select', { id: 'audio-device' }),
      open: this.button('Listen', () => this.openInput()),
      close: this.button('Stop', () => Sound.closeInput(), '.small'),
      record: this.button('● Record', () => Sound.startRecording()),
      stop: this.button('■ Stop recording', async () => {
        this.audioMessage('Analysing the recording…');
        try {
          await Sound.stopRecording();
          this.audioMessage('');
        } catch (error) {
          this.audioMessage(`Recording failed: ${error.message}`, true);
        }
      }),
      live: el('input', {
        type: 'checkbox',
        onchange: (event) => {
          if (Sound.live) Sound.live.react = event.target.checked;
          Bus.emit('sound');
        },
      }),
      offset: this.number({ step: 0.01 }, (value) => set((x) => (x.offset = value || 0), 'beats')),
      volume: this.amount((value) => set((x) => (x.volume = value))),
      monitor: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.monitor = event.target.checked)),
      }),
      export: el('input', {
        type: 'checkbox',
        onchange: (event) => set((x) => (x.export = event.target.checked)),
      }),
      beatSource: this.select(
        [
          ['grid', 'Steady (BPM)'],
          ['hits', 'Detected hits'],
        ],
        (value) => set((x) => (x.beatSource = value), 'beats')
      ),
      bpm: this.number({ min: 0, max: 400, step: 0.1 }, (value) =>
        set((x) => (x.bpm = clamp(value || 0, 0, 400)), 'beats')
      ),
      sensitivity: this.amount((value) => set((x) => (x.sensitivity = value), 'beats')),
      spread: this.select(
        [
          ['all', 'All cells'],
          ['one', 'One cell per beat'],
        ],
        (value) => set((x) => (x.spread = value))
      ),
      flashColour: el('input', {
        type: 'color',
        oninput: (event) => set((x) => (x.flashColour = event.target.value)),
      }),
      meter: el('pre.meter'),
      message: el('div.note'),
      react: {},
    });
    const reactRows = Object.entries(REACT_TARGETS).map(([name, label]) => {
      const input = this.select(Object.entries(AUDIO_INPUTS), (value) =>
        set((x) => (x.react[name].input = value))
      );
      const amount = this.amount((value) => set((x) => (x.react[name].amount = value)));
      A.react[name] = { input, amount };
      input.classList.add('react-input');
      return this.row(label, input, amount, amount.readout);
    });
    A.body = el(
      'div',
      {},
      el('div.buttons', {}, fileInput, A.load, A.clear),
      A.track,
      this.row('Input', A.device),
      el('div.buttons', {}, A.open, A.record, A.stop, A.close),
      this.check(
        A.live,
        'React to live input',
        'The preview reacts to what the input hears right now. Renders use the loaded or recorded track: record first to render it.'
      ),
      A.meter,
      this.row('Offset', A.offset, el('span.unit', {}, 's into the track')),
      this.row('Volume', A.volume, A.volume.readout),
      el(
        'div.blend-grid',
        {},
        el('label.check', {}, A.monitor, el('span', {}, 'Play in preview')),
        el('label.check', {}, A.export, el('span', {}, 'Put in render'))
      ),
      this.row('Beats', A.beatSource),
      (A.bpmRow = this.row('BPM', A.bpm, (A.bpmNote = el('span.unit')))),
      (A.sensitivityRow = this.row('Sensitivity', A.sensitivity, A.sensitivity.readout)),
      el(
        'div.blend-head',
        {},
        'Reactions',
        this.info(
          'What the picture does with the sound. Each reaction follows one input: Beat (a pulse on every beat), Bass, Mid, High or Level, scaled by its amount.\n\nSwaps can also land on the beat (Swaps → Swap: On the beat), and logos can flash on it (Logos → Timing).'
        )
      ),
      ...reactRows,
      this.row('Cells', A.spread, A.flashColour),
      A.message
    );
    $('#audio').append(this.check(A.on, 'Use sound'), A.body);
    Bus.on('sound', () => this.refreshAudio());
    Bus.on('tick', () => this.refreshMeter());
    navigator.mediaDevices &&
      navigator.mediaDevices.addEventListener &&
      navigator.mediaDevices.addEventListener('devicechange', () => this.refreshDevices());
    this.refreshDevices();
  },

  async refreshDevices() {
    const select = this.audioUi.device;
    const keep = select.value;
    const inputs = await Sound.inputs();
    select.textContent = '';
    select.append(el('option', { value: '' }, 'Default microphone'));
    for (const device of inputs) {
      if (!device.deviceId || device.deviceId === 'default') continue;
      select.append(el('option', { value: device.deviceId }, device.label || 'Input'));
    }
    select.append(el('option', { value: 'screen' }, 'Tab or screen sound…'));
    if ([...select.options].some((option) => option.value === keep)) select.value = keep;
  },

  async openInput() {
    this.audioMessage('');
    try {
      await Sound.openInput(this.audioUi.device.value);
      this.refreshDevices(); // labels appear once the browser has permission
    } catch (error) {
      this.audioMessage(
        error && error.name === 'NotAllowedError'
          ? 'The browser was refused access to the input.'
          : `Couldn't open the input: ${error.message}`,
        true
      );
    }
  },

  audioMessage(text, error = false) {
    const message = this.audioUi.message;
    message.textContent = text;
    message.classList.toggle('error', error);
  },

  refreshAudio() {
    const audio = Project.data.audio;
    const A = this.audioUi;
    A.on.checked = audio.on;
    A.track.classList.toggle('error', !Sound.buffer && !!audio.name);
    A.track.textContent =
      Sound.buffer && Sound.analysis
        ? `${Sound.name} · ${fmtTime(Sound.buffer.duration, 0)} · ${Sound.analysis.bpm} BPM`
        : audio.name
          ? `${audio.name} isn't loaded: load it again`
          : 'No track. Load one, or record an input.';
    A.clear.hidden = !Sound.buffer;
    const live = Sound.live;
    A.open.hidden = !!live;
    A.close.hidden = !live || live.recording;
    A.record.hidden = !live || live.recording;
    A.stop.hidden = !live || !live.recording;
    A.device.disabled = !!live;
    A.live.checked = !!(live && live.react);
    A.live.disabled = !live;
    if (document.activeElement !== A.offset) A.offset.value = audio.offset;
    A.volume.show(audio.volume);
    A.monitor.checked = audio.monitor;
    A.export.checked = audio.export;
    A.beatSource.value = audio.beatSource;
    if (document.activeElement !== A.bpm) A.bpm.value = audio.bpm;
    A.bpmNote.textContent =
      audio.bpm > 0 ? '' : Sound.analysis ? `0 = detected (${Sound.analysis.bpm})` : '0 = detected';
    A.bpmRow.hidden = audio.beatSource !== 'grid';
    A.sensitivity.show(audio.sensitivity);
    for (const [name, { input, amount }] of Object.entries(A.react)) {
      input.value = audio.react[name].input;
      amount.show(audio.react[name].amount);
    }
    A.spread.value = audio.spread;
    A.flashColour.value = audio.flashColour;
    A.body.classList.toggle('dimmed', !audio.on);
    this.refreshMeter();
  },

  /* a small text level meter: what the reactions see right now */
  refreshMeter() {
    const A = this.audioUi;
    if (!A) return;
    const values = Project.data.audio.on || Sound.live ? Sound.values(Project.data, Clock.time) : null;
    A.meter.hidden = !values;
    if (!values) return;
    const bar = (value) => '█'.repeat(Math.round(value * 8)).padEnd(8, '·');
    A.meter.textContent = `B ${bar(values.bass)} M ${bar(values.mid)} H ${bar(values.high)} ${
      values.beat > 0.5 ? '●' : '○'
    }`;
  },
});
