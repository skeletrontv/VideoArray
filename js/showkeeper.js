/* showkeeper.js: a show that was interrupted comes back as it was. While something plays, what it takes to go on is noted in
 * this browser every few seconds: where the playhead is, the view, the sound input and the monitors it's out on. Pausing
 * or closing the app clears the note, so one that is still there as the app opens means Chrome went down.
 *
 * Defines: ShowKeeper
 *
 * The launch window then offers Resume show in place of Continue. Started with tools/start-show.bat nobody has to press
 * it: tools/show-keeper.ps1 watches Chrome from outside (`pulse`), starts it again when it has gone or hangs, and calls
 * `resume` itself. The project isn't in the note: it is the one this browser keeps anyway (Project.save).
 */
'use strict';

const ShowKeeper = {
  KEY: 'videoarray.show', // { id, time, view, input, screens, at }
  EVERY: 5000, //  ms between notes
  GOOD: 12 * 3600000, // ms a note is worth resuming from
  timer: null,
  resuming: false,
  missing: null, // what the last resume couldn't open: { input, screens }, kept in the notes for the next one

  init() {
    this.found = this.read(); // (before anything here writes over it)
    Bus.on('clock', () => this.follow());
    Bus.on('screens', () => this.timer && this.note());
    Bus.on('sound', () => this.timer && this.note());
    window.addEventListener('pagehide', () => this.forget());
  },

  read() {
    const note = Saved.read(this.KEY);
    return note && Date.now() - note.at < this.GOOD && note.id === Project.data.id ? note : null;
  },
  /* the note of a show that was cut off, or null */
  interrupted() {
    return this.found && this.found.id === Project.data.id ? this.found : null;
  },

  follow() {
    if (Clock.playing === !!this.timer) return;
    if (!Clock.playing) return this.forget();
    this.timer = setInterval(() => this.note(), this.EVERY);
    this.note();
  },
  note() {
    if (this.resuming) return;
    const { input = null, screens = [] } = this.missing || {};
    Saved.write(this.KEY, {
      id: Project.data.id,
      time: Clock.time,
      view: UI.view,
      input: Sound.live ? Sound.live.device : input,
      screens: [...new Set([...SecondScreen.outputs.keys(), ...screens])],
      at: Date.now(),
    });
  },
  forget() {
    clearInterval(this.timer);
    this.timer = this.missing = null;
    if (!this.resuming) Saved.write(this.KEY, null);
  },

  /* Go on with the interrupted show → { screens, input, problems }, or null when there is none. Chrome asks for the
     monitors and the input, unless whoever started it has allowed them (show-keeper.ps1 has). */
  async resume() {
    const note = this.interrupted();
    if (!note || this.resuming) return null;
    this.found = null;
    this.resuming = true;
    const problems = [];
    const missing = { input: null, screens: [] };
    try {
      // the picture first: what has to be asked for may wait for an answer
      Clock.seek(note.time);
      Clock.play();
      if (note.view) UI.setView(note.view);
      if (note.screens.length) await SecondScreen.find();
      const monitors = SecondScreen.monitors();
      for (const id of note.screens) {
        const monitor = monitors.find((one) => one.id === id);
        try {
          if (!monitor) throw new Error('a monitor is not there');
          if (!SecondScreen.outputs.has(id)) UI.openScreen(monitor);
        } catch (error) {
          missing.screens.push(id);
          problems.push(errorText(error));
        }
      }
      // (a tab's or the screen's sound can only be picked by hand)
      if (note.input !== null && note.input !== 'screen') {
        await UI.openInput(note.input);
        if (!Sound.live && note.input) await UI.openInput(''); // (Chrome may have given it another id)
        if (!Sound.live) problems.push('the sound input did not open');
      } else if (note.input) problems.push('the shared sound has to be picked again');
      if (!Sound.live) missing.input = note.input;
    } finally {
      this.resuming = false;
      if (Clock.playing) {
        this.missing = missing;
        this.note();
      }
    }
    return { screens: SecondScreen.outputs.size, input: !!Sound.live, problems };
  },

  /* How it goes, for the watcher outside: frames counts up while anything moves. */
  pulse() {
    return {
      frames: Preview.frames,
      playing: Clock.playing,
      time: Math.round(Clock.time),
      fps: Math.round((Preview.stats && Preview.stats.fps) || 0),
      screens: SecondScreen.outputs.size,
      graphics: !!Generators.gl && !Generators.gl.isContextLost(),
      wants: Project.data.generators.length > 0,
      heap: Math.round((performance.memory ? performance.memory.usedJSHeapSize : 0) / 1e6),
      interrupted: !!this.interrupted(),
    };
  },
};
