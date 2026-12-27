/* panels/soundblock.js: the block left of the timeline, in every view: the sound's On / Off, its Input, the BPM (a
 * readout), and a bar each for its high, mid and low, with the trigger lines.
 *
 * Adds to UI: buildSoundBlock, buildInputPop, setSound, showSoundPop, inputKind, setInput, loadTrack, loadTest, readTrack, openInput,
 *             stopRecording, refreshDevices, soundMessage, setBpm, refreshSoundBlock, refreshInputPop,
 *             trackText, bindSoundBar, followSound, BPM_PRESETS
 *
 * - On / Off is the project's audio.on. An open input stays open while it's off, so it's back at once.
 * - Input opens a pop-up above the block with a check box for each kind of input: a device, a tab's or the screen's sound
 *   (Chrome's own window picks which), a music file, or a BPM. One is checked at a time (Sound.input, or the live input
 *   that's open), it alone is used, and its settings show under it.
 * - BPM only reads out: the tempo of the input in use over the count, the beat playing now lit. With a BPM as the input
 *   there's no sound, and a plain drum pattern moves the bars (Sound.made).
 * - The bars show what the effects get (Sound.values), from the transport's own loop (followSound): only transforms, and
 *   only when they change. Click or drag places a band's line (Sound.setLine), a double click puts it back; what is over
 *   the line lights up, and the letter lights as it fires.
 *
 * The block is a size container (css: #sound): where there's no ruler beside it, the bars sit next to the buttons.
 * The settings are Project.data.audio; the track, its analysis and the live input are Sound's (sound.js). The track isn't
 * saved with the project, only its name (Save with clips keeps it: bundle.js).
 */
'use strict';

Object.assign(UI, {
  BPM_PRESETS: [
    60, 70, 80, 85, 90, 95, 100, 105, 110, 115, 120, 124, 125, 126, 128, 130, 135, 140, 145, 150, 160, 170,
    174, 175, 180,
  ],

  buildSoundBlock() {
    const ui = (this.soundUi = {
      on: $('#sound-on'),
      input: $('#sound-input'),
      bars: {},
      shown: {}, // what the bars show, to touch only what changes
      open: false, // the Input pop-up
    });
    ui.on.onclick = () => this.setSound(!Project.data.audio.on);
    ui.input.onclick = () => this.showSoundPop(!ui.open);
    for (const [band, letter, name] of [
      ['high', 'H', 'High'],
      ['mid', 'M', 'Mid'],
      ['bass', 'L', 'Low'],
    ]) {
      const under = el('i');
      const over = el('i');
      const top = el('span.over', {}, over); // from the line on
      const line = el('b');
      const track = el('span.level', {}, under, top, line);
      const bar = el(
        'div.sound-bar',
        {
          role: 'slider',
          tabIndex: 0,
          'aria-label': `${name}: trigger line`,
          'aria-valuemin': 0,
          'aria-valuemax': 100,
          title: `${name}. Click or drag to set where it triggers; double-click to put the line back`,
        },
        el('span.letter', {}, letter),
        track
      );
      ui.bars[band] = { bar, track, under, over, top, line };
      this.bindSoundBar(band);
      $('#sound-bars').append(bar);
    }
    this.buildInputPop();
    window.addEventListener('pointerdown', (event) => {
      if (ui.open && !event.target.closest('.sound-pop, #sound-input, #tip')) this.showSoundPop(false);
    });
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || !ui.open) return;
        event.preventDefault();
        event.stopPropagation(); // (it does other things elsewhere)
        this.showSoundPop(false);
      },
      true
    );
    window.addEventListener('resize', () => ui.open && this.showSoundPop(true));
    Bus.on('sound', () => this.refreshSoundBlock());
    Bus.on('project', () => this.refreshSoundBlock());
    Bus.on('export', ({ state }) => state === 'running' && this.showSoundPop(false));
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener)
      navigator.mediaDevices.addEventListener('devicechange', () => this.refreshDevices());
    this.refreshDevices();
    this.refreshSoundBlock();
  },

  /* On or off. On with nothing to hear yet asks for it. */
  setSound(on) {
    if (Exporter.running) return;
    Project.data.audio.on = on;
    Sound.nameTrack();
    Project.changed('audio', { apart: true });
    if (on && !Sound.reacting(Project.data)) this.showSoundPop(true);
  },

  /* ── the pop-up ── */

  /* Open it above the block, resting on the bar's top edge (or find its place again), or close it. */
  showSoundPop(open) {
    const ui = this.soundUi;
    const node = ui.inputPop;
    ui.open = open && !Exporter.running;
    node.hidden = !ui.open;
    ui.input.setAttribute('aria-expanded', String(ui.open));
    if (ui.open) {
      // (as laid out: while the view changes, the bar is seen somewhere on the way there)
      let [left, top] = [0, 0];
      for (let one = $('#transport'); one; one = one.offsetParent) {
        left += one.offsetLeft;
        top += one.offsetTop;
      }
      node.style.left = `${left}px`;
      node.style.bottom = `${innerHeight - top}px`;
      node.style.maxHeight = `${top - $('#views').getBoundingClientRect().bottom}px`;
      this.refreshDevices(); // (names may be known by now)
    }
    ScrollHints.scan();
  },

  buildInputPop() {
    const ui = this.soundUi;
    const set = (change, beats = false) => {
      change(Project.data.audio);
      if (beats) Schedule.mediaChanged(); // (swaps can land on the beats)
      Project.changed('audio');
    };
    const checkbox = (key) =>
      el('input', {
        type: 'checkbox',
        onchange: (event) => set((audio) => (audio[key] = event.target.checked)),
      });
    ui.file = el('input', {
      type: 'file',
      hidden: true,
      accept: 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.opus,.webm',
      onchange: (event) => {
        const file = event.target.files[0];
        event.target.value = ''; // so loading the same file again still counts as a change
        if (file) this.loadTrack(file);
      },
    });
    ui.devices = el('div.sound-list');
    ui.screen = this.button('Share another…', () => this.openInput('screen'));
    ui.record = this.button('● Record', () => Sound.startRecording());
    ui.stop = this.button('■ Stop recording', () => this.stopRecording());
    ui.load = this.button('Load a file…', () => ui.file.click());
    ui.clear = this.button('Remove', () => Sound.clear(), '.quiet');
    ui.test = this.select(
      [
        ['', 'Pick one…'],
        ...Object.entries(TEST_TRACKS).map(([key, { label, bpm }]) => [key, `${label} · ${bpm}`]),
      ],
      (name) => name && this.loadTest(name)
    );
    ui.track = el('div.note.track');
    ui.offset = this.number({ step: 0.01 }, (value) => set((audio) => (audio.offset = value || 0), true));
    ui.volume = this.amount((value) => set((audio) => (audio.volume = value)));
    ui.monitor = checkbox('monitor');
    ui.export = checkbox('export');
    ui.message = el('div.note');
    ui.ownTempo = this.button('', () => {
      set((audio) => (audio.track = { ...audio.track, bpm: 0 }), true);
    });
    ui.beats = this.select([], (value) => set((audio) => (audio.beatSource = value), true));
    ui.trackBox = el(
      'div',
      {},
      el('div.buttons', {}, ui.ownTempo),
      this.row('Beats', ui.beats),
      this.row('Offset', ui.offset, el('span.unit', {}, 's')),
      this.row('Volume', ui.volume, ui.volume.readout),
      el(
        'div.blend-grid',
        {},
        el('label.check', {}, ui.monitor, el('span', {}, 'Play in preview')),
        el('label.check', {}, ui.export, el('span', {}, 'Put in render'))
      )
    );
    ui.bpm = this.number({ min: 0, max: 400, step: 0.1 }, (value) => value > 0 && this.setBpm(value));
    ui.bpm.setAttribute('aria-label', 'BPM');
    ui.bpmPick = this.select(
      [['', 'Pick…'], ...this.BPM_PRESETS.map((bpm) => [String(bpm), String(bpm)])],
      (value) => value && this.setBpm(Number(value))
    );
    ui.tap = this.button('Tap', () => Sound.tap());
    ui.tap.title = 'Click along on the beat (T): the first tap is the 1. Wait 2 seconds to start again';
    ui.setOne = this.button('This is the 1', () => Sound.setOne());
    ui.setOne.title = 'The beat playing now is the 1 (Shift+T)';
    ui.count = this.toggles(
      Sound.COUNTS.map((n) => [String(n), String(n)]),
      (value) => set((audio) => (audio.count = Number(value)), true)
    );
    ui.count.classList.add('tight');
    ui.sensitivity = this.amount((value) => set((audio) => (audio.sensitivity = value), true));
    ui.sensitivityRow = this.row('Sensitivity', ui.sensitivity, ui.sensitivity.readout);
    ui.gain = this.range(
      0,
      Sound.GAIN_MOST,
      1,
      (value) => Sound.setGain(value),
      (value) => `+${value}`
    );
    ui.gain.setAttribute('aria-label', 'Gain, dB');
    ui.gainRow = this.row('Gain', ui.gain, ui.gain.readout);
    ui.gainRow.title = 'Lifts a quiet input, in dB. Kept for each input';
    ui.countBox = el(
      'div.sound-count',
      {},
      this.toggleRow('Count', ui.count),
      el('div.buttons', {}, ui.setOne)
    );
    ui.liveBox = el('div.buttons', {}, ui.record, ui.stop);
    const tests = Object.values(TEST_TRACKS).map(
      ({ label, bpm, about }) => `${label} (${bpm} BPM): ${about}`
    );
    // a check box for each kind, its settings under it while it's the one
    ui.kinds = {};
    const kind = (key, name, title, ...body) => {
      const box = el('input', {
        type: 'checkbox',
        onchange: (event) => this.setInput(key, event.target.checked),
      });
      const rest = el('div.kind-body', {}, ...body);
      ui.kinds[key] = { box, rest };
      return el('div.sound-kind', { title }, el('label.check', {}, box, el('span', {}, name)), rest);
    };
    ui.inputPop = el(
      'div.panel.sound-pop',
      { id: 'input-pop', role: 'dialog', 'aria-label': 'Input', hidden: true },
      el(
        'h2',
        {},
        'Input',
        this.info(
          "What the picture reacts to. One at a time: checking one takes the place of the other.\n\nDevice: a microphone, a line in, or on Windows a loopback input such as Stereo Mix, which hears what the computer plays. Opened from a folder, Chrome may not tell the app their names: then it asks you which.\n\nTab or screen: in Chrome's window pick the tab that plays (a YouTube tab) or Entire screen, and tick Share audio. Headphones are fine: the app hears the sound before it reaches them.\n\nThese two only move the preview. Renders use a track: load a music file, or Record what comes in.\n\nGain: for a device or tab whose bars stay low. Turn it up until the loud moments fill the bars; +6 dB doubles them. Each input keeps its own, on this computer. A recording is kept as it came in.\n\nMusic file: analysed once, and the preview and the render read the same analysis, so they match. It goes by its own tempo. Only Save with clips keeps the track: otherwise load it again after reopening.\n\nBPM: a steady beat and no sound; a loaded track isn't played or rendered then. Type the tempo, pick one, or tap along (Tap, or T): from the second tap on it's your taps' average, and the first tap is the 1. A plain drum pattern moves the bars: low and mid take turns, high on the half beats.\n\nCount: beats are counted 1 to 4, 8 or 16. The boxes under each effect are its beats. Sensitivity finds more or fewer hits, for the swaps and live sources too, until you place a band's line."
        )
      ),
      kind('device', 'Device', 'A microphone, a line in or a loopback input', ui.devices),
      kind(
        'tab',
        'Tab or screen',
        'In Chrome’s window pick what plays, and tick Share audio',
        el('div.buttons', {}, ui.screen)
      ),
      kind(
        'file',
        'Music file',
        '',
        el('div.buttons', {}, ui.file, ui.load, ui.clear),
        this.row(
          'Test track',
          ui.test,
          this.info(
            `Five tracks made in the app, about a minute each, to see what reacts to what. Each has its BPM, with the 1 on its first beat.\n\n${tests.join('\n')}`
          )
        ),
        ui.track,
        ui.trackBox
      ),
      kind(
        'bpm',
        'BPM',
        'A steady beat, no sound',
        this.row('Tempo', ui.bpm, ui.bpmPick),
        el('div.buttons', {}, ui.tap)
      ),
      ui.countBox,
      ui.sensitivityRow,
      ui.message
    );
    document.body.append(ui.inputPop);
  },

  /* ── which input ── */

  /* the one in use: 'device', 'tab', 'file', 'bpm' or 'none' */
  inputKind() {
    if (Sound.live) return Sound.live.device === 'screen' ? 'tab' : 'device';
    return Sound.input(Project.data);
  },

  /* A kind's box, checked (in the other's place) or not. */
  setInput(kind, on) {
    if (Exporter.running || (Sound.live && Sound.live.recording)) return this.refreshInputPop();
    this.soundMessage('');
    if (on && kind === 'device') return this.openInput('');
    if (on && kind === 'tab') return this.openInput('screen');
    const { audio } = Project.data;
    audio.input = on ? kind : 'none';
    if (on) audio.on = true;
    Sound.nameTrack();
    if (audio.input === 'bpm' && !(audio.bpm > 0)) audio.bpm = 120;
    Sound.closeInput();
    Schedule.mediaChanged();
    Project.changed('audio', { apart: true });
  },

  /* Listen to this BPM. */
  setBpm(value) {
    Sound.closeInput();
    Object.assign(Project.data.audio, { bpm: clamp(value, 1, 400), input: 'bpm', on: true });
    Schedule.mediaChanged();
    Project.changed('audio');
  },

  /* ── the input ── */

  loadTrack(file) {
    return this.readTrack('Reading the track…', () => Sound.loadFile(file));
  },

  /* one of the app's own (testtracks.js) */
  loadTest(name) {
    return this.readTrack('Making the track…', () => TestTracks.load(name));
  },

  async readTrack(message, read) {
    this.soundMessage(message);
    try {
      await new Promise((resolve) => setTimeout(resolve, 30)); // (the message shows first)
      await read();
      Sound.closeInput(); // the track is what's heard now
      this.soundMessage('');
    } catch (error) {
      this.soundMessage(`Couldn't read that file: ${errorText(error)}`, true);
    }
  },

  /* `device`: a deviceId, '' for the default (or the one Chrome asks for), or 'screen' */
  async openInput(device) {
    if (Sound.live && Sound.live.recording) return;
    this.soundMessage('');
    this.refreshInputPop(); // (the box is checked once it's open)
    try {
      await Sound.openInput(device);
      this.refreshDevices(); // names appear once the browser has permission
    } catch (error) {
      this.soundMessage(
        error && error.name === 'NotAllowedError'
          ? 'The browser was refused access to the input.'
          : `Couldn't open the input: ${errorText(error)}`,
        true
      );
    }
  },

  /* What was recorded becomes the track, and is what's heard from then on. */
  async stopRecording() {
    this.soundMessage('Analysing the recording…');
    try {
      await Sound.stopRecording();
      Sound.closeInput();
      this.soundMessage('');
    } catch (error) {
      this.soundMessage(`Recording failed: ${errorText(error)}`, true);
    }
  },

  /* The devices, a button each. Where Chrome doesn't name them there is one, and Chrome asks. */
  async refreshDevices() {
    const inputs = (await Sound.inputs()).filter((device) => device.deviceId && device.label);
    const own = inputs.filter(({ deviceId }) => !['default', 'communications'].includes(deviceId));
    const list = inputs.length
      ? [['', 'Default microphone'], ...own.map(({ deviceId, label }) => [deviceId, label])]
      : [['', 'Pick another…']];
    this.soundUi.devices.replaceChildren(
      ...list.map(([id, label]) => {
        const button = this.button(label, () => this.openInput(id));
        button.dataset.device = id;
        button.title = label;
        return button;
      })
    );
    this.refreshInputPop();
  },

  /* The line at the foot of the pop-up: what's happening, or (in red) what went wrong. */
  soundMessage(text, error = false) {
    const { message } = this.soundUi;
    message.textContent = text;
    message.classList.toggle('error', error);
  },

  /* ── what it all shows ── */

  refreshSoundBlock() {
    const ui = this.soundUi;
    if (!ui) return;
    const project = Project.data;
    const { on } = project.audio;
    const kind = this.inputKind();
    ui.on.textContent = on ? '● On' : '○ Off';
    ui.on.classList.toggle('on', on);
    ui.on.setAttribute('aria-pressed', String(on));
    ui.on.title = on ? 'The picture reacts to the sound. Click to stop it' : 'Click to react to the sound';
    const lost = kind === 'file' && (!Sound.loaded || Sound.unreadable);
    const name = Sound.live
      ? Sound.live.recording
        ? '● Rec'
        : Sound.live.name
      : kind === 'file'
        ? Sound.loaded
          ? Sound.name
          : project.audio.name
            ? 'Load again'
            : 'No file yet'
        : kind === 'bpm'
          ? 'BPM'
          : 'None';
    $('b', ui.input).textContent = name;
    ui.input.title = `Input: ${lost && project.audio.name ? `${project.audio.name} isn't loaded` : name}. Click to pick a device, a tab, a music file or a BPM`;
    ui.input.classList.toggle('on', on && kind !== 'none' && !lost);
    ui.input.classList.toggle('warn', lost);
    $('#sound').classList.toggle('off', !on);
    $('#sound').classList.toggle('made', on && kind === 'bpm');
    for (const [band, { bar, top, line }] of Object.entries(ui.bars)) {
      const place = Sound.line(project, band);
      line.style.left = top.style.left = `${place * 100}%`;
      bar.setAttribute('aria-valuenow', Math.round(place * 100));
    }
    ui.shown = {};
    this.refreshInputPop();
    this.moveTransport(true); // (the bars)
  },

  refreshInputPop() {
    const ui = this.soundUi;
    const project = Project.data;
    const { audio } = project;
    const { live } = Sound;
    const kind = this.inputKind();
    const recording = !!live && live.recording;
    for (const [key, { box, rest }] of Object.entries(ui.kinds)) {
      box.checked = key === kind;
      box.disabled = recording;
      rest.hidden = key !== kind;
    }
    for (const button of ui.devices.children) {
      button.classList.toggle('on', !!live && live.device === button.dataset.device);
      button.disabled = recording;
    }
    ui.screen.disabled = recording;
    ui.liveBox.hidden = !live;
    ui.gainRow.hidden = !live;
    ui.gain.show(Sound.gain());
    if (live) ui.kinds[kind].rest.append(ui.gainRow, ui.liveBox);
    ui.record.hidden = recording;
    ui.stop.hidden = !recording;
    ui.clear.hidden = !Sound.loaded;
    ui.trackBox.hidden = !Sound.loaded;
    ui.test.value = '';
    ui.track.textContent = this.trackText(audio);
    ui.track.hidden = !ui.track.textContent;
    ui.track.classList.toggle('error', !Sound.loaded && !!audio.name);
    if (Sound.loaded) {
      const own = Sound.analysis.bpm;
      const from = [
        ['grid', `Steady (${audio.track.bpm || own})`],
        ['hits', 'Detected hits'],
      ];
      if (this.whenChanged('beats-from', from))
        ui.beats.replaceChildren(...from.map(([value, label]) => el('option', { value }, label)));
      ui.beats.value = audio.beatSource;
      // (a tempo typed for it in an older project)
      ui.ownTempo.hidden = !(audio.track.bpm > 0 && Math.abs(audio.track.bpm - own) > 0.5);
      ui.ownTempo.textContent = `Use the detected tempo (${own})`;
    }
    if (document.activeElement !== ui.offset) ui.offset.value = audio.offset;
    ui.volume.show(audio.volume);
    ui.monitor.checked = audio.monitor;
    ui.export.checked = audio.export;
    if (document.activeElement !== ui.bpm) ui.bpm.value = audio.bpm;
    ui.bpmPick.value = this.BPM_PRESETS.includes(audio.bpm) ? String(audio.bpm) : '';
    ui.count.show(String(Sound.count(project)));
    ui.countBox.hidden = kind === 'none';
    ui.sensitivityRow.hidden = !live && !(kind === 'file' && Sound.loaded);
    ui.sensitivity.show(audio.sensitivity);
  },

  /* "name · 3:12 · 120 BPM", or why there's no track. */
  trackText(audio) {
    if (Sound.loaded && Sound.unreadable) return Sound.LOST;
    if (Sound.loaded)
      return `${Sound.name} · ${fmtTime(Sound.duration, 0)} · ${audio.track.bpm || Sound.analysis.bpm} BPM`;
    return audio.name ? `${audio.name} isn't loaded: load it again` : '';
  },

  /* ── the bars ── */

  /* Click or drag: the line goes there. Arrows move it, a double click (or Delete) puts it back. */
  bindSoundBar(band) {
    const { bar, track } = this.soundUi.bars[band];
    let box = null; // the bar's place while it's dragged
    const place = (event) => Sound.setLine(band, (event.clientX - box.left) / box.width);
    const end = () => (box = null);
    bar.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || Exporter.running) return;
      box = track.getBoundingClientRect();
      bar.setPointerCapture(event.pointerId);
      place(event);
    });
    bar.addEventListener('pointermove', (event) => box && place(event));
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
    bar.addEventListener('dblclick', () => !Exporter.running && Sound.setLine(band, null));
    bar.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 0.02, ArrowUp: 0.02, ArrowLeft: -0.02, ArrowDown: -0.02 }[event.key];
      const back = event.key === 'Delete' || event.key === 'Backspace';
      if (Exporter.running || (!step && !back)) return;
      event.preventDefault(); // (they do other things elsewhere)
      Sound.setLine(band, back ? null : Sound.line(Project.data, band) + step);
    });
  },

  /* The bars at `time` (followTransport, every frame while something moves). */
  followSound(time) {
    const ui = this.soundUi;
    if (!ui) return;
    const project = Project.data;
    const heard = this.liveHears(project); // (nothing, over Live's preview, from a track that is paused)
    const values = Sound.reacting(heard) ? Sound.values(heard, time) : null;
    for (const [band, { bar, under, over }] of Object.entries(ui.bars)) {
      const level = values ? clamp((values.made || values)[band], 0, 1) : 0;
      const line = Sound.line(project, band);
      const below = Math.min(1, level).toFixed(3);
      const above = Math.max(0, (level - line) / (1 - line)).toFixed(3);
      const fires = !!values && values.fired[band] > 0.37; // (0.12 s)
      const shown = `${below} ${above} ${fires}`;
      if (shown === ui.shown[band]) continue;
      ui.shown[band] = shown;
      under.style.transform = `scaleX(${below})`;
      over.style.transform = `scaleX(${above})`;
      bar.classList.toggle('fires', fires);
    }
  },
});
