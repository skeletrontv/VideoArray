/* panels/soundblock.js: the block left of the timeline, in every view: the sound's On / Off, Input and BPM, and a bar
 * each for its high, mid and low, with the trigger lines.
 *
 * Adds to UI: buildSoundBlock, buildInputPop, buildBpmPop, setSound, showSoundPop, loadTrack, loadTest, readTrack, openInput,
 *             stopRecording, refreshDevices, soundMessage, setBpm, setBeats, refreshSoundBlock, refreshInputPop,
 *             refreshBpmPop, soundSource, trackText, bindSoundBar, followSound, BPM_PRESETS
 *
 * - On / Off is the project's audio.on. An open input stays open while it's off, so it's back at once.
 * - Input opens a pop-up above the block: a device, a tab's or the screen's sound (Chrome's own window picks which),
 *   or a music file, with what belongs to the one in use. It is lit while there's a sound to hear.
 * - BPM shows the tempo over the count, the beat playing now lit; its pop-up types, picks or taps one. It is lit while the
 *   BPM is a manual one. With no input that is all there is, and a plain drum pattern moves the bars (Sound.made).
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
      beat: $('#beat'),
      bars: {},
      shown: {}, // what the bars show, to touch only what changes
      open: '', //  the pop-up that's open: 'input' | 'bpm'
    });
    ui.on.onclick = () => this.setSound(!Project.data.audio.on);
    ui.input.onclick = () => this.showSoundPop('input');
    ui.beat.onclick = (event) => (event.shiftKey ? Sound.setOne() : this.showSoundPop('bpm'));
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
    this.buildBpmPop();
    window.addEventListener('pointerdown', (event) => {
      if (ui.open && !event.target.closest('.sound-pop, #sound-input, #beat, #tip')) this.showSoundPop('');
    });
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || !ui.open) return;
        event.preventDefault();
        event.stopPropagation(); // (it does other things elsewhere)
        this.showSoundPop('');
      },
      true
    );
    window.addEventListener('resize', () => ui.open && this.showSoundPop(ui.open, true));
    Bus.on('sound', () => this.refreshSoundBlock());
    Bus.on('project', () => this.refreshSoundBlock());
    Bus.on('export', ({ state }) => state === 'running' && this.showSoundPop(''));
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener)
      navigator.mediaDevices.addEventListener('devicechange', () => this.refreshDevices());
    this.refreshDevices();
    this.refreshSoundBlock();
  },

  /* On or off. On with nothing to hear yet asks for it. */
  setSound(on) {
    if (Exporter.running) return;
    Project.data.audio.on = on;
    Project.changed('audio', { apart: true });
    if (on && !Sound.reacting(Project.data)) this.showSoundPop('input', true);
  },

  /* ── the pop-ups ── */

  /* Open 'input' or 'bpm' above the block, resting on the bar's top edge ('' closes it; so does asking for the one that's
     open, unless `stay`: then it only finds its place again). */
  showSoundPop(name, stay = false) {
    const ui = this.soundUi;
    if (Exporter.running) name = '';
    if (name === ui.open && !stay) name = '';
    ui.open = name;
    for (const [key, node, button] of [
      ['input', ui.inputPop, ui.input],
      ['bpm', ui.bpmPop, ui.beat],
    ]) {
      node.hidden = key !== name;
      button.setAttribute('aria-expanded', String(key === name));
      if (key !== name) continue;
      // (as laid out: while the view changes, the bar is seen somewhere on the way there)
      let [left, top] = [0, 0];
      for (let one = $('#transport'); one; one = one.offsetParent) {
        left += one.offsetLeft;
        top += one.offsetTop;
      }
      node.style.left = `${left}px`;
      node.style.bottom = `${innerHeight - top}px`;
      node.style.maxHeight = `${top - $('#views').getBoundingClientRect().bottom}px`;
    }
    if (name === 'input') this.refreshDevices(); // (names may be known by now)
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
    ui.screen = this.button('Share a tab’s sound…', () => this.openInput('screen'));
    ui.screen.title = 'In Chrome’s window pick the tab that plays, or Entire screen, and tick Share audio';
    ui.record = this.button('● Record', () => Sound.startRecording());
    ui.stop = this.button('■ Stop recording', () => this.stopRecording());
    ui.close = this.button('Stop listening', () => Sound.closeInput());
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
    ui.trackBox = el(
      'div',
      {},
      this.row('Offset', ui.offset, el('span.unit', {}, 's')),
      this.row('Volume', ui.volume, ui.volume.readout),
      el(
        'div.blend-grid',
        {},
        el('label.check', {}, ui.monitor, el('span', {}, 'Play in preview')),
        el('label.check', {}, ui.export, el('span', {}, 'Put in render'))
      )
    );
    ui.liveBox = el('div.buttons', {}, ui.record, ui.stop, ui.close);
    const tests = Object.values(TEST_TRACKS).map(
      ({ label, bpm, about }) => `${label} (${bpm} BPM): ${about}`
    );
    ui.inputPop = el(
      'div.panel.sound-pop',
      { id: 'input-pop', role: 'dialog', 'aria-label': 'Input', hidden: true },
      el(
        'h2',
        {},
        'Input',
        this.info(
          "What the picture reacts to.\n\nA device: a microphone, a line in, or on Windows a loopback input such as Stereo Mix, which hears what the computer plays. Opened from a folder, Chrome may not tell the app their names: then it asks you which.\n\nA tab or the screen: in Chrome's window pick the tab that plays (a YouTube tab) or Entire screen, and tick Share audio. Headphones are fine: the app hears the sound before it reaches them.\n\nThese only move the preview. Renders use a track: load a file, or Record what comes in.\n\nThe track is analysed once, and the preview and the render read the same analysis, so they match. Only Save with clips keeps the track: otherwise load it again after reopening."
        )
      ),
      el('div.sound-head', {}, 'Device'),
      ui.devices,
      el('div.sound-head', {}, 'Tab or screen'),
      el('div.buttons', {}, ui.screen),
      ui.liveBox,
      el('div.sound-head', {}, 'Music file'),
      el('div.buttons', {}, ui.file, ui.load, ui.clear),
      this.row(
        'Test track',
        ui.test,
        this.info(
          `Five tracks made in the app, about a minute each, to see what reacts to what. Picking one sets its BPM, with the 1 on its first beat.\n\n${tests.join('\n')}`
        )
      ),
      ui.track,
      ui.trackBox,
      ui.message
    );
    document.body.append(ui.inputPop);
  },

  buildBpmPop() {
    const ui = this.soundUi;
    const set = (change) => {
      change(Project.data.audio);
      Schedule.mediaChanged();
      Project.changed('audio');
    };
    ui.bpm = this.number({ min: 0, max: 400, step: 0.1 }, (value) => this.setBpm(value));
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
      (value) => set((audio) => (audio.count = Number(value)))
    );
    ui.count.classList.add('tight');
    ui.beats = this.select([], (value) => this.setBeats(value));
    ui.beatsRow = this.row('Beats', ui.beats);
    ui.sensitivity = this.amount((value) => set((audio) => (audio.sensitivity = value)));
    ui.sensitivityRow = this.row('Sensitivity', ui.sensitivity, ui.sensitivity.readout);
    ui.bpmPop = el(
      'div.panel.sound-pop',
      { id: 'bpm-pop', role: 'dialog', 'aria-label': 'BPM', hidden: true },
      el(
        'h2',
        {},
        'BPM',
        this.info(
          "The tempo: type it, pick one, or tap along (Tap, or T). From the second tap on, the BPM is your taps' average and the first tap is the 1.\n\nIt's a steady grid of beats, with an input or without one. Without one, a plain drum pattern moves the bars: low and mid take turns, high on the half beats.\n\nBeats: Manual uses this BPM. The others go back to the beats of the input or the track. Detected hits are its own, uneven ones; Sensitivity finds more or fewer, for the swaps and live sources too, until you place a band's line.\n\nCount: the beats are counted 1 to 4, 8 or 16. The boxes under each effect are its beats."
        )
      ),
      this.row('BPM', ui.bpm, ui.bpmPick),
      el('div.buttons', {}, ui.tap, ui.setOne),
      this.toggleRow('Count', ui.count),
      ui.beatsRow,
      ui.sensitivityRow
    );
    document.body.append(ui.bpmPop);
  },

  /* ── the tempo ── */

  /* Use this BPM (0: the track's or the input's own again). */
  setBpm(value) {
    const { audio } = Project.data;
    audio.bpm = clamp(value || 0, 0, 400);
    if (audio.bpm > 0) Object.assign(audio, { bpmOn: true, beatSource: 'grid', on: true });
    Schedule.mediaChanged();
    Project.changed('audio');
  },

  /* 'manual' (the BPM), 'grid' (a steady grid at the track's tempo) or 'hits' (the ones heard) */
  setBeats(from) {
    const { audio } = Project.data;
    if (from === 'manual') return this.setBpm(audio.bpm || Math.round(Sound.bpmNow(Project.data)) || 120);
    audio.bpmOn = false; // (the number is kept)
    audio.beatSource = from;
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
    this.soundMessage('');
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
      : [['', 'Microphone or line in…']];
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

  /* The line at the foot of the Input pop-up: what's happening, or (in red) what went wrong. */
  soundMessage(text, error = false) {
    const { message } = this.soundUi;
    message.textContent = text;
    message.classList.toggle('error', error);
  },

  /* ── what it all shows ── */

  /* what's heard: 'live', 'track', 'lost' (a reopened project's track, to load again) or '' */
  soundSource() {
    if (Sound.live) return 'live';
    if (Sound.loaded) return 'track';
    return Project.data.audio.name ? 'lost' : '';
  },

  refreshSoundBlock() {
    const ui = this.soundUi;
    if (!ui) return;
    const project = Project.data;
    const { on } = project.audio;
    const source = this.soundSource();
    ui.on.textContent = on ? '● On' : '○ Off';
    ui.on.classList.toggle('on', on);
    ui.on.setAttribute('aria-pressed', String(on));
    ui.on.title = on ? 'The picture reacts to the sound. Click to stop it' : 'Click to react to the sound';
    const name = {
      live: Sound.live && (Sound.live.recording ? '● Rec' : Sound.live.name),
      track: Sound.name,
      lost: 'Load again',
      '': 'None',
    }[source];
    $('b', ui.input).textContent = name;
    ui.input.title = `Input: ${source === 'lost' ? `${project.audio.name} isn't loaded` : name}. Click to pick a device, a tab or a music file`;
    ui.input.classList.toggle('on', on && ['live', 'track'].includes(source));
    ui.input.classList.toggle('warn', source === 'lost' || (source === 'track' && Sound.unreadable));
    const manual = Sound.typedBpm(project) > 0 && project.audio.beatSource === 'grid';
    ui.beat.classList.toggle('on', on && manual);
    $('#sound').classList.toggle('off', !on);
    $('#sound').classList.toggle('made', on && !['live', 'track'].includes(source));
    for (const [band, { bar, top, line }] of Object.entries(ui.bars)) {
      const place = Sound.line(project, band);
      line.style.left = top.style.left = `${place * 100}%`;
      bar.setAttribute('aria-valuenow', Math.round(place * 100));
    }
    ui.shown = {};
    this.refreshInputPop();
    this.refreshBpmPop();
    this.moveTransport(true); // (the bars)
  },

  refreshInputPop() {
    const ui = this.soundUi;
    const { audio } = Project.data;
    const { live } = Sound;
    for (const button of ui.devices.children)
      button.classList.toggle('on', !!live && live.device === button.dataset.device);
    ui.screen.classList.toggle('on', !!live && live.device === 'screen');
    ui.liveBox.hidden = !live;
    ui.record.hidden = ui.close.hidden = !live || live.recording;
    ui.stop.hidden = !live || !live.recording;
    ui.load.classList.toggle('on', !live && Sound.loaded);
    ui.clear.hidden = !Sound.loaded;
    ui.trackBox.hidden = !Sound.loaded;
    ui.test.value = '';
    ui.track.textContent = this.trackText(audio);
    ui.track.hidden = !ui.track.textContent;
    ui.track.classList.toggle('error', !Sound.loaded && !!audio.name);
    if (document.activeElement !== ui.offset) ui.offset.value = audio.offset;
    ui.volume.show(audio.volume);
    ui.monitor.checked = audio.monitor;
    ui.export.checked = audio.export;
  },

  refreshBpmPop() {
    const ui = this.soundUi;
    const project = Project.data;
    const { audio } = project;
    const track = Sound.loaded && !Sound.live;
    if (document.activeElement !== ui.bpm) ui.bpm.value = audio.bpm;
    ui.bpmPick.value = this.BPM_PRESETS.includes(audio.bpm) ? String(audio.bpm) : '';
    ui.count.show(String(Sound.count(project)));
    ui.beatsRow.hidden = ui.sensitivityRow.hidden = !track && !Sound.live;
    const from = track
      ? [
          ['manual', 'Manual'],
          ['grid', `Steady (${Sound.analysis.bpm})`],
          ['hits', 'Detected hits'],
        ]
      : [
          ['manual', 'Manual'],
          ['hits', 'What it hears'],
        ];
    if (this.whenChanged('beats-from', from))
      ui.beats.replaceChildren(...from.map(([value, label]) => el('option', { value }, label)));
    const manual = Sound.typedBpm(project) > 0;
    ui.beats.value =
      track && audio.beatSource === 'hits' ? 'hits' : manual ? 'manual' : track ? 'grid' : 'hits';
    ui.sensitivity.show(audio.sensitivity);
  },

  /* "name · 3:12 · 120 BPM", or why there's no track. */
  trackText(audio) {
    if (Sound.loaded && Sound.unreadable) return Sound.LOST;
    if (Sound.loaded) return `${Sound.name} · ${fmtTime(Sound.duration, 0)} · ${Sound.analysis.bpm} BPM`;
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
    const values = Sound.reacting(project) ? Sound.values(project, time) : null;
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
