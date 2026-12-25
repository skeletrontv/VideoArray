/* panels/audio.js: the Sound effects section (Global group): what the picture does with the sound (reactions). Where the
 * sound comes from, the tempo and the trigger lines are in the block beside the timeline (panels/soundblock.js).
 *
 * Adds to UI: buildAudio, refreshAudio
 *
 * It starts empty: "+ Add" puts an effect in (a reaction is on while its amount is above 0), ✕ takes it out. Each
 * follows the Beat, a band (L, M, H) or All of the sound. One on a band follows its level (Amplitude) or fires once each
 * time the band crosses its line (Trigger; `how`). Under it, step boxes (UI.stepRow): the beats of the count it fires on.
 *
 * The settings are Project.data.audio.react (Project.audioDefaults in core.js).
 */
'use strict';

UI.SECTION_INFO.audio =
  "What the picture does with the sound. Pick the sound beside the timeline: an input, a music file or a BPM.\n\n+ Add puts in an effect; ✕ takes it out. Each follows the Beat (a pulse on every beat), L, M or H (low, mid, high) or All (the overall level).\n\nAmplitude: the effect moves with the band all the time.\nTrigger: one kick each time the band crosses the line you put on its bar beside the timeline.\n\nThe boxes under an effect are the beats of the count: it fires only on the lit ones, and the beat playing now is outlined. ÷ cycles every beat, every other, every 4th, only the 1. On L, M, H or All the effect is on for the whole of a lit beat.\n\nPixel sort, Heavy glitch, Waves, Pixelate and Static are the glitch transitions, played on the cell's own picture. The two Countdown ones are the countdown's own (Scenes, Overlays).\n\nSwaps can also land on the beat or on low, mid or high hits (Transitions → Sync), and logos can flash on the beat (Logos → Timing).";

Object.assign(UI, {
  buildAudio() {
    const set = (change) => {
      change(Project.data.audio);
      Project.changed('audio');
    };
    const controls = (this.audioUi = {
      react: {}, // { [REACT_TARGETS name]: { node, input, how, amount, steps } }
      added: new Set(), // put in with + Add, shown even at amount 0 until ✕ takes them out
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
    });
    const LETTERS = { beat: 'Beat', bass: 'L', mid: 'M', high: 'H', level: 'All' };
    const NAMES = { beat: 'Every beat', bass: 'Low', mid: 'Mid', high: 'High', level: 'The overall level' };
    const nodes = Object.entries(REACT_TARGETS).map(([name, label]) => {
      const change = (edit) => set((audio) => edit(audio.react[name]));
      const input = this.toggles(Object.entries(LETTERS), (value) => change((r) => (r.input = value)));
      for (const button of input.children) button.title = NAMES[button.dataset.value];
      const how = this.toggles(
        [
          ['amplitude', 'Amplitude'],
          ['trigger', 'Trigger'],
        ],
        (value) => change((r) => (r.how = value))
      );
      how.children[0].title = 'Moves with the level of its band all the time';
      how.children[1].title = 'One kick each time its band crosses the line on its bar, beside the timeline';
      for (const node of [input, how]) node.classList.add('tight');
      const amount = this.amount((value) => change((r) => (r.amount = value)));
      amount.setAttribute('aria-label', `${label}: how much`);
      const remove = this.takeOutButton(`Take ${label} out`, () => {
        controls.added.delete(name);
        change((r) => (r.amount = 0));
      });
      const steps = this.stepRow(
        '',
        () => Project.data.audio.react[name].steps,
        (mask) => change((r) => (r.steps = mask))
      );
      const node = el(
        'div.sound-effect',
        {},
        el('div.effect-line', {}, el('span', {}, label), remove),
        el('div.effect-line', {}, input),
        el('div.effect-line', {}, how),
        el('div.effect-line', {}, amount, amount.readout),
        steps
      );
      controls.react[name] = { node, input, how, amount, steps };
      return node;
    });
    // "+ Add": a picker of the ones that aren't in yet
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
    controls.note = el('div.note', {}, 'No sound yet: pick an input or a BPM beside the timeline.');
    controls.spreadRow = this.row('Cells', controls.spread, controls.flashColour);
    $('#audio').append(controls.note, ...nodes, el('div.buttons', {}, controls.add), controls.spreadRow);
    Bus.on('sound', () => this.refreshAudio());
  },

  refreshAudio() {
    const { audio } = Project.data;
    const controls = this.audioUi;
    const shown = [];
    for (const [name, { node, input, how, amount, steps }] of Object.entries(controls.react)) {
      if (!audio.react[name]) audio.react[name] = { ...Project.audioDefaults().react[name] }; // never a missing one
      const reaction = audio.react[name];
      input.show(reaction.input);
      how.show(reaction.how === 'trigger' ? 'trigger' : 'amplitude');
      how.parentNode.hidden = !(reaction.input in AUDIO_LINES); // (the beat is a trigger already; All has no line)
      amount.show(reaction.amount);
      node.hidden = !(reaction.amount > 0 || controls.added.has(name));
      steps.refresh();
      if (!node.hidden) shown.push(name);
    }
    const left = Object.entries(REACT_TARGETS).filter(([name]) => !shown.includes(name));
    controls.add.replaceChildren(
      el('option', { value: '' }, '+ Add'),
      ...left.map(([name, label]) => el('option', { value: name }, label))
    );
    controls.add.value = '';
    controls.add.hidden = !left.length;
    controls.note.hidden = Sound.reacting(Project.data);
    controls.spreadRow.hidden = !shown.length;
    controls.flashColour.hidden = !shown.includes('flash');
    controls.spread.value = audio.spread;
    controls.flashColour.value = audio.flashColour;
  },
});
