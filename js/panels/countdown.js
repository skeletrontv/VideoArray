/* panels/countdown.js: the Countdown in the Overlays section (a tab of Scenes' left panel): the New Year time code on screens
 * 1–4, its clock, glitches and look, and the Demo buttons that jump the clock to just before midnight.
 *
 * Adds to UI: demoCountdown, demoCheck, liveCountdown, showCountdownStatus, buildCountdown, refreshCountdown
 *
 * The settings are Project.data.countdown (countdown.js, Countdown.defaults); Countdown.draw draws them. The
 * Demo's jump (Countdown.offset) belongs to this browser, not the project. The status line under the buttons
 * shows the clock and the time to midnight, updated a few times a second while the section shows. What happens to the year is in
 * the fold After midnight ('countdown-after'), what is set once and left in More ('countdown-more').
 *
 * Each piece of data is a fold of its own in #data ('div.fold.starts-open', its data-key remembered by Chrome when
 * folded), with on / off at the end of its head: a new one is another panel file that adds its fold there.
 */
'use strict';

UI.SECTION_INFO.overlays =
  "Drawn over the screens, on top of the cells and their effects, in the preview and the render. Click an overlay's name to fold its settings away; its head says whether it's on.";

UI.SECTION_INFO.countdown =
  "A New Year countdown: the time left until midnight as HH:MM:SS:hundredths across screens 1, 2, 3 and 4 (the wall's screens with those numbers, else cells 1–4), or as HH:MM:SS over the wall's row of three. Glitch transitions break the screens up more and more often as midnight nears, every screen on each of the last ten seconds, and at midnight the new year takes over (Midnight, below).\n\nTime checks show the time left now and then on the way there. The digits' colours and how see-through they are can follow the music. The rest of its settings are under More.\n\nIt follows this computer's clock in the preview. A render always counts on the timeline: it starts the given seconds before midnight. Demo jumps the live clock to just before midnight (this computer only; Live clock puts it back).";

Object.assign(UI, {
  /* the live clock jumps to `seconds` before midnight (less than 0: after it), in this browser only */
  demoCountdown(seconds) {
    const c = Project.data.countdown;
    Countdown.offset = Countdown.nextMidnight(Date.now(), c.at) - seconds * 1000 - Date.now();
    if (!c.on || c.clock !== 'live') {
      c.on = true;
      c.clock = 'live';
      Project.changed('countdown', { apart: true });
    }
    Preview.dirty = true;
    this.refreshCountdown();
  },
  /* …to just before the last time check, turned on if it isn't */
  demoCheck() {
    const c = Project.data.countdown;
    if (!c.checks) {
      c.checks = true;
      Project.changed('countdown', { apart: true });
    }
    this.demoCountdown(Countdown.EVERY / 1000 + 2);
  },
  /* and back to the real time */
  liveCountdown() {
    Countdown.offset = 0;
    Preview.dirty = true;
    this.refreshCountdown();
  },

  buildCountdown() {
    const set = (change, options) => {
      change(Project.data.countdown);
      Project.changed('countdown', options);
    };
    const minutes = (key, choices) =>
      this.select(
        choices.map((m) => [String(m), m < 1 ? `${m * 60} s` : m >= 60 ? `${m / 60} h` : `${m} min`]),
        (value) => set((c) => (c[key] = Number(value)))
      );
    const controls = (this.countdownUi = {
      on: el('input', {
        type: 'checkbox',
        onchange: (event) => set((c) => (c.on = event.target.checked), { apart: true }),
      }),
      appear: el('input', {
        type: 'checkbox',
        onchange: (event) => set((c) => (c.appear = event.target.checked), { apart: true }),
      }),
      checks: el('input', {
        type: 'checkbox',
        onchange: (event) => set((c) => (c.checks = event.target.checked), { apart: true }),
      }),
      fourThree: el('input', {
        type: 'checkbox',
        onchange: (event) => set((c) => (c.fourThree = event.target.checked), { apart: true }),
      }),
      over: this.toggles(
        [
          ['four', '1–4'],
          ['row', 'Row of 3'],
        ],
        (value) => set((c) => (c.over = value), { apart: true })
      ),
      clock: this.toggles(
        [
          ['live', 'Clock'],
          ['timeline', 'Timeline'],
        ],
        (value) => set((c) => (c.clock = value))
      ),
      glitch: this.select(
        [['mix', 'Mix'], ...Countdown.GLITCHES.map((name) => [name, TRANSITIONS[name][0]])],
        (value) => set((c) => (c.glitch = value))
      ),
      at: el('input', {
        type: 'time',
        onchange: (event) => set((c) => (c.at = event.target.value || '00:00')),
      }),
      year: el('input', {
        type: 'text',
        maxLength: 8,
        spellcheck: false,
        onchange: (event) => set((c) => (c.year = event.target.value.trim())),
      }),
      scene: this.select([['', 'What was playing']], (value) => set((c) => (c.scene = value))),
      border: this.toggles(
        [
          ['', 'As usual'],
          ['gothic', 'Gothic'],
          ['edge', 'Outline'],
        ],
        (value) => set((c) => (c.border = value), { apart: true })
      ),
      buildup: minutes('buildup', [0.5, 1, 2, 5, 10, 20, 30, 60]),
      checksFor: this.toggles(
        [
          ['0', 'All evening'],
          ['60', 'Last hour'],
        ],
        (value) => set((c) => (c.checksFor = Number(value)), { apart: true })
      ),
      hold: minutes('hold', [0.5, 1, 2, 3, 5, 10, 15, 30, 60, 600]),
      again: this.select(
        [['0', 'Never'], ...[1, 2, 3, 5, 10, 20, 30].map((m) => [String(m), `Every ${m} min`])],
        (value) => set((c) => (c.again = Number(value)))
      ),
      glitches: this.amount((value) => set((c) => (c.glitches = value))),
      backdrop: this.amount((value) => set((c) => (c.backdrop = value))),
      colour: el('input', {
        type: 'color',
        oninput: (event) => set((c) => (c.colour = event.target.value)),
      }),
      colours: this.select(
        Object.entries({ ...GEN_PALETTES, one: ['One'], two: ['Two'] }).map(([key, [label]]) => [key, label]),
        (value) => set((c) => (c.colours = value))
      ),
      colour2: el('input', {
        type: 'color',
        title: 'The second colour',
        oninput: (event) => set((c) => (c.colour2 = event.target.value)),
      }),
      across: this.toggles(
        [
          ['screens', 'Each'],
          ['blend', 'Blend'],
          ['midnight', 'Time'],
        ],
        (value) => set((c) => (c.across = value))
      ),
      clear: this.amount((value) => set((c) => (c.clear = Math.min(0.9, value)))),
      lead: this.number({ min: 0, max: 3600, step: 1 }, (value) =>
        set((c) => (c.lead = clamp(value || 0, 0, 3600)))
      ),
      meta: el('span.fold-meta'), // on the head: "on" or "off"
      status: el('div.note.countdown-status'),
    });
    // the digits' reactions, kept with the Sound effects' (project.audio.react): which input each follows, and how much
    const follow = (name, label, tip) => {
      const change = (edit) => {
        edit(Project.data.audio.react[name]);
        Project.changed('audio');
      };
      const input = this.select([['off', 'Off'], ...Object.entries(AUDIO_INPUTS)], (value) =>
        change((reaction) => {
          if (value === 'off') return (reaction.amount = 0);
          reaction.input = value;
          if (!(reaction.amount > 0)) reaction.amount = 1;
        })
      );
      input.classList.add('react-input');
      const amount = this.amount((value) => change((reaction) => (reaction.amount = value)));
      controls.follows[name] = { input, amount };
      return this.row(label, input, amount, amount.readout, this.info(tip));
    };
    controls.follows = {};
    const music = el(
      'div.fold',
      { dataset: { key: 'countdown-music' } },
      el(
        'div.fold-head',
        {},
        el('span', {}, 'Follow the music'),
        (controls.followMeta = el('span.fold-meta'))
      ),
      el(
        'div.fold-body',
        {},
        follow(
          'countColour',
          'Colour',
          'The sound moves the digits along their colours. With one colour they turn to the second one (its box appears beside the first).'
        ),
        follow(
          'countClear',
          'See-through',
          'The digits are solid on the sound and fade where it is quiet. In time checks, the last ten minutes and the new year they stay solid enough to read.'
        ),
        (controls.followNote = el(
          'div.note',
          {},
          'Nothing to follow yet: pick an input beside the timeline.'
        ))
      )
    );
    // what happens from midnight on
    const after = el(
      'div.fold',
      { dataset: { key: 'countdown-after' } },
      el('div.fold-head', {}, el('span', {}, 'After midnight')),
      el(
        'div.fold-body',
        {},
        this.row(
          'New year',
          controls.year,
          this.info(
            'What shows from midnight, a character or two a screen. Empty: the year that starts then.'
          )
        ),
        this.row(
          'Its scene',
          controls.scene,
          this.info(
            'What plays under the year from midnight, whatever was playing before: one of your scenes. When the year goes (Shown for), what was playing comes back.'
          )
        ),
        (controls.borderRow = this.toggleRow(
          'Its border',
          controls.border,
          'Gothic or Outline: that border is there for as long as the scene plays. As usual: borders come and go as they do before midnight (Borders).'
        )),
        this.row(
          'Shown for',
          controls.hold,
          this.info(
            'How long the year and its scene stay up after midnight. Then what was playing comes back.'
          )
        ),
        this.row(
          'Comes back',
          controls.again,
          this.info(
            'After that the year shows again for 20 seconds about this often, over whatever plays, for eight hours. Never: the countdown to the next midnight starts right away.'
          )
        )
      )
    );
    // what is set once and left: folded until it's asked for
    const more = el(
      'div.fold',
      { dataset: { key: 'countdown-more' } },
      el('div.fold-head', {}, el('span', {}, 'More')),
      el(
        'div.fold-body',
        {},
        this.row(
          'Glitch from',
          controls.buildup,
          this.info('How long before midnight the glitches start. They come more and more often from there.')
        ),
        this.row('How often', controls.glitches, controls.glitches.readout),
        this.row(
          'Glitch',
          controls.glitch,
          this.info('What the screens break up with. Mix: a different one each time.')
        ),
        this.check(
          controls.appear,
          'Digits glitch in and out',
          'The digits are hidden until the glitches start, then show more and more often, in short stretches, until they are always on at midnight. Off: always on.'
        ),
        this.row(
          'Dim behind',
          controls.backdrop,
          controls.backdrop.readout,
          this.info('How dark the picture behind the digits gets.')
        ),
        this.check(
          controls.fourThree,
          'Fit digits to 4:3 screens',
          'Keeps the digits inside the middle 4:3 of each screen, so a 4:3 monitor that crops the 16:9 picture shows them whole.'
        ),
        this.toggleRow(
          'Follows',
          controls.clock,
          "Clock: this computer's clock, playing or paused. Timeline: the playhead, as in a render."
        ),
        this.row(
          'Video start',
          controls.lead,
          el('span.unit', {}, 's'),
          this.info(
            'A render (and Follows: Timeline) starts this many seconds before midnight, so midnight comes that far in.'
          )
        )
      )
    );
    const body = el(
      'div.fold-body',
      {},
      this.check(controls.on, 'On', UI.SECTION_INFO.countdown),
      this.toggleRow(
        'Screens',
        controls.over,
        "1–4: hours, minutes, seconds and hundredths on the wall's screens with those numbers, else on cells 1–4. Row of 3: hours, minutes and seconds on the wall's row of three screens, such as the arms of a cross (else on cells 1–3). From midnight the year is on the outer two, pulsing on the beat, and the middle one is free for the picture."
      ),
      this.check(
        controls.checks,
        'Time check every 10 min',
        'Every ten minutes the time left flashes on its screens for ten seconds, clear of glitches. Then the screens go back to what they were doing. The last one is ten minutes before midnight.'
      ),
      (controls.checksRow = this.toggleRow('Checks', controls.checksFor)),
      this.row(
        'Midnight',
        controls.at,
        this.info('Any time of day, to try it out: the countdown comes to this time every day.')
      ),
      this.row('Colour', controls.colours, controls.colour, controls.colour2),
      (controls.acrossRow = this.toggleRow(
        'Spread',
        controls.across,
        'Each: each screen its own colour. Blend: from the top of the digits to the bottom. Time: all alike, going from the first colour to the last as midnight nears (over Glitch from, under More).'
      )),
      this.row('See-through', controls.clear, controls.clear.readout),
      el(
        'div.buttons',
        {},
        this.button('Demo: check', () => this.demoCheck()),
        this.button('Demo: 30 s', () => this.demoCountdown(30)),
        this.button('Demo: 2 min', () => this.demoCountdown(120)),
        this.button('Live clock', () => this.liveCountdown())
      ),
      controls.status,
      after,
      music,
      more
    );
    $('#data').append(
      el(
        'div.fold.starts-open',
        { dataset: { key: 'countdown' } },
        el('div.fold-head', {}, el('span', {}, 'Countdown'), controls.meta),
        body
      )
    );
    Bus.on('sound', () => this.refreshCountdown()); // (is there something to follow?)
    // the status line follows the clock while the section shows
    setInterval(() => {
      if (this.countdownUi.on.offsetParent && !document.hidden) this.showCountdownStatus();
    }, 250);
  },

  showCountdownStatus() {
    const c = Project.data.countdown;
    const ui = this.countdownUi;
    const demo = Countdown.offset ? ' (demo)' : '';
    const text = !c.on
      ? 'Off'
      : c.clock === 'live'
        ? Countdown.status(Project.data) + demo
        : `Timeline: midnight at ${fmtTime(c.lead, 0)}`;
    if (ui.status.textContent !== text) ui.status.textContent = text;
  },

  refreshCountdown() {
    const ui = this.countdownUi;
    if (!ui) return;
    const c = Project.data.countdown;
    ui.on.checked = c.on;
    ui.meta.textContent = c.on ? 'on' : 'off';
    ui.checks.checked = c.checks;
    ui.checksFor.show(c.checksFor > 0 ? '60' : '0');
    ui.checksRow.hidden = !c.checks;
    ui.appear.checked = c.appear;
    ui.over.show(c.over);
    const scenes = Project.data.scenes.map((scene) => [scene.id, scene.name]);
    if (this.whenChanged('countdownScenes', scenes.flat()))
      ui.scene.replaceChildren(
        ...[['', 'What was playing'], ...scenes].map(([value, label]) => el('option', { value }, label))
      );
    ui.scene.value = Scenes.find(Project.data, c.scene) ? c.scene : '';
    ui.border.show(c.border);
    ui.borderRow.hidden = !ui.scene.value;
    ui.fourThree.checked = c.fourThree;
    ui.clock.show(c.clock);
    ui.glitch.value = c.glitch;
    if (document.activeElement !== ui.at) ui.at.value = c.at;
    if (document.activeElement !== ui.year) ui.year.value = c.year;
    ui.year.placeholder = Countdown.newYear(Countdown.nextMidnight(Date.now(), c.at));
    ui.buildup.value = String(c.buildup);
    ui.hold.value = String(c.hold);
    ui.again.value = String(c.again);
    ui.glitches.show(c.glitches);
    ui.backdrop.show(c.backdrop);
    ui.colour.value = c.colour;
    ui.colour2.value = c.colour2;
    ui.colours.value = GEN_PALETTES[c.colours] ? c.colours : 'one';
    ui.across.show(c.across);
    ui.clear.show(c.clear);
    const react = Project.data.audio.react;
    const following = Object.keys(ui.follows).filter((name) => react[name].amount > 0);
    for (const [name, { input, amount }] of Object.entries(ui.follows)) {
      input.value = react[name].amount > 0 ? react[name].input : 'off';
      amount.show(react[name].amount);
      amount.disabled = !(react[name].amount > 0);
    }
    ui.colour.hidden = !['one', 'two'].includes(ui.colours.value);
    ui.colour2.hidden = !(c.colours === 'two' || (c.colours === 'one' && react.countColour.amount > 0));
    ui.acrossRow.hidden = c.colours === 'one';
    ui.followMeta.textContent = following.length ? 'on' : 'off';
    ui.followNote.hidden = !following.length || Sound.reacting(Project.data);
    ui.lead.value = c.lead;
    this.showCountdownStatus();
  },
});
