/* panels/audio.js: the Audio section (Global group): a soundtrack (loaded, or recorded from an input), live
 * input, how beats are found, and what the picture does with the sound (reactions).
 *
 * Adds to UI: buildAudio, setAudioMode, audioModeNow, loadTrack, loadTest, readTrack, stopRecording, refreshDevices, openInput,
 *             audioMessage, refreshAudio, trackText, refreshMeter, BPM_PRESETS
 *
 * The section starts with one choice, Off | File | Input | BPM (beats alone, from a typed or tapped BPM: no
 * sound), and shows only what that choice needs. BPM (a preset list and a field; Use this BPM switches it off
 * without losing it), Tap and Count (4, 8 or 16 beats; Set 1) show with any of
 * them. Each reaction has step boxes under it (UI.stepRow): the beats of the count it fires on. the track's
 * settings and the reactions appear once there's a track (or a live input). Reactions start empty: "+ Add" puts
 * one in (a reaction is on while its amount is above 0), ✕ takes it out. Which of File / Input is picked belongs
 * to the browser (Chrome.state.audioMode); Off is the project's audio.on.
 *
 * The settings are Project.data.audio (Project.audioDefaults in core.js); the track, its analysis and the live
 * input are Sound's (sound.js). The track itself isn't saved with the project, only its name (Save with
 * clips keeps it: bundle.js).
 */
'use strict';

UI.SECTION_INFO.audio =
  "A soundtrack for the render, and what the picture does with it.\n\nLoad an audio file, or record an input: a microphone, a sound device (on Windows, a loopback input such as Stereo Mix records what the computer plays), or the computer's own sound: pick Computer sound, then in Chrome's dialog choose the tab that plays (a YouTube tab) or Entire screen, and tick Share audio. Headphones are fine: the app hears the sound before it reaches them.\n\nOnce an input is open the preview reacts to it right away (add a reaction or set swaps to the beat).\n\nThe track is analysed for bass, mid, high and beats. The preview and the render read the same analysis, so they match. Only Save with clips keeps the track: otherwise load it again after reopening.";

Object.assign(UI, {
  BPM_PRESETS: [
    60, 70, 80, 85, 90, 95, 100, 105, 110, 115, 120, 124, 125, 126, 128, 130, 135, 140, 145, 150, 160, 170,
    174, 175, 180,
  ],

  buildAudio() {
    // settings that move the beats change the swap timelines too (they can swap on the beat)
    const set = (change, what = 'audio') => {
      change(Project.data.audio);
      if (what === 'beats') Schedule.mediaChanged();
      Project.changed('audio');
    };
    const checkbox = (key) =>
      el('input', {
        type: 'checkbox',
        onchange: (event) => set((audio) => (audio[key] = event.target.checked)),
      });
    const fileInput = el('input', {
      type: 'file',
      hidden: true,
      accept: 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.opus,.webm',
      onchange: (event) => {
        const file = event.target.files[0];
        event.target.value = ''; // so loading the same file again still counts as a change
        if (file) this.loadTrack(file);
      },
    });
    const controls = (this.audioUi = {
      mode: this.toggles(
        [
          ['off', 'Off'],
          ['file', 'File'],
          ['input', 'Input'],
          ['tempo', 'BPM'],
        ],
        (value) => this.setAudioMode(value)
      ),
      fileInput,
      track: el('div.note.track'),
      load: this.button('Load track', () => fileInput.click()),
      clear: this.button('Remove', () => Sound.clear(), '.small.quiet'),
      device: el('select', { id: 'audio-device' }),
      open: this.button('Listen', () => this.openInput()),
      close: this.button('Stop', () => Sound.closeInput(), '.small'),
      record: this.button('● Record', () => Sound.startRecording()),
      stop: this.button('■ Stop recording', () => this.stopRecording()),
      live: el('input', {
        type: 'checkbox',
        onchange: (event) => {
          if (Sound.live) Sound.live.react = event.target.checked;
          Bus.emit('sound');
        },
      }),
      offset: this.number({ step: 0.01 }, (value) => set((audio) => (audio.offset = value || 0), 'beats')),
      volume: this.amount((value) => set((audio) => (audio.volume = value))),
      monitor: checkbox('monitor'),
      export: checkbox('export'),
      beatSource: this.select(
        [
          ['grid', 'Steady (BPM)'],
          ['hits', 'Detected hits'],
        ],
        (value) => set((audio) => (audio.beatSource = value), 'beats')
      ),
      // typing or picking a BPM switches it on
      bpm: this.number({ min: 0, max: 400, step: 0.1 }, (value) =>
        set((audio) => {
          audio.bpm = clamp(value || 0, 0, 400);
          audio.bpmOn = true;
        }, 'beats')
      ),
      bpmPick: this.select(
        [['0', 'Auto'], ...this.BPM_PRESETS.map((bpm) => [String(bpm), String(bpm)]), ['custom', 'Typed']],
        (value) => {
          if (value === 'custom') return this.audioUi.bpm.focus();
          set((audio) => {
            audio.bpm = Number(value);
            audio.bpmOn = true;
          }, 'beats');
        }
      ),
      bpmOn: el('input', {
        type: 'checkbox',
        onchange: (event) => set((audio) => (audio.bpmOn = event.target.checked), 'beats'),
      }),
      tap: this.button('Tap', () => Sound.tap()),
      count: this.select(
        Sound.COUNTS.map((n) => [String(n), `${n}`]),
        (value) => set((audio) => (audio.count = Number(value)))
      ),
      setOne: this.button('1', () => Sound.setOne(), '.icon'),
      sensitivity: this.amount((value) => set((audio) => (audio.sensitivity = value), 'beats')),
      spread: this.select(
        [
          ['all', 'All cells'],
          ['one', 'One cell per beat'],
        ],
        (value) => set((audio) => (audio.spread = value))
      ),
      flashColour: el('input', {
        type: 'color',
        oninput: (event) => set((audio) => (audio.flashColour = event.target.value)),
      }),
      meter: el('pre.meter'), // B ████···· M ██······ H █······· ●
      message: el('div.note'),
      react: {}, // { [REACT_TARGETS name]: { row, input, amount } }
      added: new Set(), // reactions put in with + Add, shown even at amount 0 until ✕ takes them out
    });
    // a row per reaction, shown while it's on: which input it follows (Beat, Bass, Mid, High, Level) and how much
    const reactRows = Object.entries(REACT_TARGETS).map(([name, label]) => {
      const input = this.select(Object.entries(AUDIO_INPUTS), (value) =>
        set((audio) => (audio.react[name].input = value))
      );
      const amount = this.amount((value) => set((audio) => (audio.react[name].amount = value)));
      const remove = this.takeOutButton(`Take ${label} out`, () => {
        controls.added.delete(name);
        set((audio) => (audio.react[name].amount = 0));
      });
      input.classList.add('react-input');
      const row = this.row(label, input, amount, amount.readout, remove);
      const steps = this.stepRow(
        '',
        () => Project.data.audio.react[name].steps,
        (mask) => set((audio) => (audio.react[name].steps = mask))
      );
      steps.classList.add('react-steps');
      controls.react[name] = { row, input, amount, steps };
      return [row, steps];
    });
    // "+ Add": a picker of the reactions that aren't on yet
    controls.add = el('select.add-pick', {
      onchange: (event) => {
        const name = event.target.value;
        event.target.value = '';
        if (!name) return;
        controls.added.add(name);
        if (!(Project.data.audio.react[name].amount > 0)) set((audio) => (audio.react[name].amount = 0.5));
        else this.refreshAudio();
      },
    });
    controls.test = this.select(
      [
        ['', 'Pick one…'],
        ...Object.entries(TEST_TRACKS).map(([key, { label, bpm }]) => [key, `${label} · ${bpm}`]),
      ],
      (name) => name && this.loadTest(name)
    );
    controls.fileBox = el(
      'div',
      {},
      el('div.buttons', {}, fileInput, controls.load, controls.clear),
      this.row(
        'Test track',
        controls.test,
        this.info(
          `Five tracks made in the app, about a minute each, to see what reacts to what. Picking one sets its BPM, with the 1 on its first beat.\n\n${Object.values(
            TEST_TRACKS
          )
            .map(({ label, bpm, about }) => `${label} (${bpm} BPM): ${about}`)
            .join('\n')}`
        )
      )
    );
    controls.inputBox = el(
      'div',
      {},
      this.row('Input', controls.device),
      el('div.buttons', {}, controls.open, controls.record, controls.stop, controls.close),
      this.check(
        controls.live,
        'React to live input',
        'The preview reacts to what the input hears right now. Renders use the loaded or recorded track: record first to render it.'
      )
    );
    controls.trackBox = el(
      'div',
      {},
      this.row('Offset', controls.offset, el('span.unit', {}, 's')),
      this.row('Volume', controls.volume, controls.volume.readout),
      el(
        'div.blend-grid',
        {},
        el('label.check', {}, controls.monitor, el('span', {}, 'Play in preview')),
        el('label.check', {}, controls.export, el('span', {}, 'Put in render'))
      ),
      this.row('Beats', controls.beatSource),
      (controls.sensitivityRow = this.row('Sensitivity', controls.sensitivity, controls.sensitivity.readout))
    );
    controls.setOne.title = 'This beat is the 1 (Shift+T)';
    controls.tempoBox = el(
      'div',
      {},
      (controls.bpmRow = this.row('BPM', controls.bpmPick, controls.bpm)),
      (controls.bpmOnRow = this.check(
        controls.bpmOn,
        'Use this BPM',
        "The tempo: pick one, type it, or tap along (Tap, T, or click the readout in the transport). From the second tap on, the BPM is your taps' average and the first tap is the 1; wait 2 seconds to start again. Auto (0) = the one found in the track, or live, in what the input hears.\n\nA picked, typed or tapped BPM is a steady grid of beats, with a track or without one (Sound: BPM is beats alone, no sound), and with live input it keeps the count steady.\n\nUntick to switch it off and keep the number: the beats come from the track or the input again (none in the BPM mode). Picking, typing or tapping a BPM ticks it again."
      )),
      (controls.bpmNote = el('div.note')),
      this.row('Count', controls.count, controls.tap, controls.setOne)
    );
    controls.reactBox = el(
      'div',
      {},
      el(
        'div.blend-head',
        {},
        'Reactions',
        this.info(
          "What the picture does with the sound. + Add puts in a reaction; each follows one input: Beat (a pulse on every beat), Bass, Mid, High or Level, scaled by its amount. ✕ takes it out.\n\nThe boxes under a reaction are the beats of the count (Count: 4, 8 or 16): it fires only on the lit ones, and the beat playing now is outlined. ÷ cycles every beat, every other, every 4th, only the 1. With Bass, Mid, High or Level the reaction is on for the whole of a lit beat.\n\nPixel sort, Heavy glitch, Waves, Pixelate and Static are the glitch transitions, played on the cell's own picture as strong as the reaction is. The two Countdown ones are the countdown's own (Scenes, Overlays).\n\nSwaps can also land on the beat or on bass, mid or high hits (Transitions → Sync), and logos can flash on the beat (Logos → Timing)."
        )
      ),
      ...reactRows,
      el('div.buttons', {}, controls.add),
      (controls.spreadRow = this.row('Cells', controls.spread, controls.flashColour))
    );
    controls.body = el(
      'div',
      {},
      controls.fileBox,
      controls.inputBox,
      controls.track,
      controls.meter,
      controls.trackBox,
      controls.tempoBox,
      controls.reactBox,
      controls.message
    );
    controls.mode.classList.add('tight');
    $('#audio').append(this.toggleRow('Sound', controls.mode), controls.body);
    Bus.on('sound', () => this.refreshAudio());
    Bus.on('tick', () => this.refreshMeter());
    navigator.mediaDevices &&
      navigator.mediaDevices.addEventListener &&
      navigator.mediaDevices.addEventListener('devicechange', () => this.refreshDevices());
    this.refreshDevices();
  },

  /* Off | File | Input. Off turns the sound off (and closes a live input); File opens the file picker when no
     track is loaded yet. */
  setAudioMode(mode) {
    if (mode !== 'off') {
      Chrome.state.audioMode = mode;
      Chrome.save();
    }
    if ((mode === 'off' || mode === 'tempo') && Sound.live) Sound.closeInput();
    const on = mode !== 'off';
    if (Project.data.audio.on !== on) {
      Project.data.audio.on = on;
      Project.changed('audio', { apart: true });
    } else this.refreshAudio();
    if (mode === 'file' && !Sound.loaded) this.audioUi.fileInput.click();
  },

  /* What the Off | File | Input choice shows now. */
  audioModeNow() {
    if (Sound.live) return 'input';
    if (!Project.data.audio.on) return 'off';
    if (Chrome.state.audioMode === 'tempo' && !Sound.loaded) return 'tempo';
    return Chrome.state.audioMode === 'input' ? 'input' : 'file';
  },

  loadTrack(file) {
    return this.readTrack('Reading the track…', () => Sound.loadFile(file));
  },

  /* one of the app's own (testtracks.js) */
  loadTest(name) {
    return this.readTrack('Making the track…', () => TestTracks.load(name));
  },

  async readTrack(message, read) {
    this.audioMessage(message);
    try {
      Chrome.state.audioMode = 'file'; // before the track's 'sound' event refreshes the section
      Chrome.save();
      await new Promise((resolve) => setTimeout(resolve, 30)); // (the message shows first)
      await read();
      this.audioMessage('');
    } catch (error) {
      this.audioMessage(`Couldn't read that file: ${errorText(error)}`, true);
    }
  },

  async stopRecording() {
    this.audioMessage('Analysing the recording…');
    try {
      await Sound.stopRecording();
      this.audioMessage('');
    } catch (error) {
      this.audioMessage(`Recording failed: ${errorText(error)}`, true);
    }
  },

  /* The input picker: the default microphone, each other input the browser lists, and tab or screen sound. */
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
    select.append(el('option', { value: 'screen' }, 'Computer sound (tab or screen)…'));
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
          : `Couldn't open the input: ${errorText(error)}`,
        true
      );
    }
  },

  /* The line at the bottom of the section: what's happening, or (in red) what went wrong. */
  audioMessage(text, error = false) {
    const message = this.audioUi.message;
    message.textContent = text;
    message.classList.toggle('error', error);
  },

  refreshAudio() {
    const audio = Project.data.audio;
    const controls = this.audioUi;
    const mode = this.audioModeNow();
    controls.mode.show(mode);
    controls.fileBox.hidden = mode !== 'file';
    controls.inputBox.hidden = mode !== 'input';
    controls.track.hidden = mode === 'off' || (mode === 'input' && !Sound.loaded);
    // the track's settings and the reactions only once there's something to react to
    const sound =
      mode !== 'off' &&
      !!(Sound.loaded || Sound.live || mode === 'tempo' || Sound.typedBpm(Project.data) > 0);
    controls.tempoBox.hidden = mode === 'off';
    controls.trackBox.hidden = !sound || !Sound.loaded;
    controls.reactBox.hidden = !sound;
    controls.track.classList.toggle('error', !Sound.loaded && !!audio.name);
    controls.track.textContent = this.trackText(audio);
    controls.clear.hidden = !Sound.loaded;
    controls.test.value = '';
    // the input's buttons: Listen, then Record / Stop while it's open
    const live = Sound.live;
    controls.open.hidden = !!live;
    controls.close.hidden = !live || live.recording;
    controls.record.hidden = !live || live.recording;
    controls.stop.hidden = !live || !live.recording;
    controls.device.disabled = !!live;
    controls.live.checked = !!(live && live.react);
    controls.live.disabled = !live;
    if (document.activeElement !== controls.offset) controls.offset.value = audio.offset;
    controls.volume.show(audio.volume);
    controls.monitor.checked = audio.monitor;
    controls.export.checked = audio.export;
    controls.beatSource.value = audio.beatSource;
    if (document.activeElement !== controls.bpm) controls.bpm.value = audio.bpm;
    const bpmOn = audio.bpmOn !== false;
    controls.bpmOn.checked = bpmOn;
    controls.bpmPick.value =
      this.BPM_PRESETS.includes(audio.bpm) || !(audio.bpm > 0) ? String(audio.bpm || 0) : 'custom';
    controls.bpmRow.classList.toggle('dimmed', !bpmOn);
    controls.bpmNote.textContent = !bpmOn
      ? Sound.analysis
        ? `Off: the track's beats (${Sound.analysis.bpm} BPM)`
        : mode === 'input'
          ? 'Off: the beats the input hears'
          : 'Off: no beats'
      : audio.bpm > 0
        ? ''
        : Sound.analysis
          ? `0 = the track's (${Sound.analysis.bpm})`
          : mode === 'input'
            ? '0 = what the input hears'
            : 'Type a BPM or tap one.';
    controls.bpmNote.hidden = !controls.bpmNote.textContent;
    controls.bpmRow.hidden = controls.bpmOnRow.hidden = audio.beatSource !== 'grid' && !!Sound.loaded;
    controls.count.value = String(Sound.count(Project.data));
    controls.sensitivity.show(audio.sensitivity);
    const shown = [];
    for (const [name, { row, input, amount, steps }] of Object.entries(controls.react)) {
      if (!audio.react[name]) audio.react[name] = { ...Project.audioDefaults().react[name] }; // never a missing one
      input.value = audio.react[name].input;
      amount.show(audio.react[name].amount);
      row.hidden = !(audio.react[name].amount > 0 || controls.added.has(name));
      steps.hidden = row.hidden;
      steps.refresh();
      if (!row.hidden) shown.push(name);
    }
    const left = Object.entries(REACT_TARGETS).filter(([name]) => !shown.includes(name));
    controls.add.textContent = '';
    controls.add.append(
      el('option', { value: '' }, '+ Add'),
      ...left.map(([name, label]) => el('option', { value: name }, label))
    );
    controls.add.value = '';
    controls.add.hidden = !left.length;
    controls.spreadRow.hidden = !shown.length;
    controls.flashColour.hidden = !shown.includes('flash');
    controls.spread.value = audio.spread;
    controls.flashColour.value = audio.flashColour;
    this.refreshMeter();
  },

  /* "name · 3:12 · 120 BPM", or why there's no track. */
  trackText(audio) {
    if (Sound.loaded && Sound.unreadable) return Sound.LOST;
    if (Sound.loaded) return `${Sound.name} · ${fmtTime(Sound.duration, 0)} · ${Sound.analysis.bpm} BPM`;
    if (audio.name) return `${audio.name} isn't loaded: load it again`; // reopened project: load the track again
    if (this.audioModeNow() === 'tempo') return 'Beats alone, no sound: type or tap a BPM.';
    return Chrome.state.audioMode === 'input' ? 'Listen, then record.' : 'No track yet.';
  },

  /* A small text level meter: what the reactions see right now (every tick). */
  refreshMeter() {
    const controls = this.audioUi;
    if (!controls) return;
    const values =
      (Project.data.audio.on && Sound.loaded) || Sound.live ? Sound.values(Project.data, Clock.time) : null;
    controls.meter.hidden = !values;
    if (!values) return;
    const bar = (value) => '█'.repeat(Math.round(value * 8)).padEnd(8, '·');
    controls.meter.textContent = `B ${bar(values.bass)} M ${bar(values.mid)} H ${bar(values.high)} ${
      values.beat > 0.5 ? '●' : '○'
    }`;
  },
});
