/* panels/screens.js: the Render view's first two sections (Output group): Source, what goes out (program.js), and
 * Screens, the monitors it goes out to (secondscreen.js). Export (panels/export.js) makes a file of the same.
 *
 * Adds to UI: buildScreens, refreshProgram, refreshScreens
 */
'use strict';

UI.SECTION_INFO.program =
  'What goes out, to a screen or a file. The preview shows it while you are in Render.\n\nScenes: the scene open in Scenes, with every change you make there, or one you pick. Sequencer: the whole sequence. Live and Cameras: one source by itself over the whole picture, without the Look, logos or countdown.';
UI.SECTION_INFO.screens =
  'Shows the source full screen on another monitor, while you work here.\n\nClick a monitor, then press any key in the window that opens there: Chrome only allows full screen that way. Click the monitor again to stop, or press Esc there and close the window.\n\nIt keeps playing in every view: with the sequence out, you can edit a scene and the screens stay on the sequence. Play and Pause are for both. Playing two things at once is more work for the computer; Quality counts for both.\n\nChrome asks for permission to see the monitors each time the app is opened. While a file renders, the screens hold their last picture.';

Object.assign(UI, {
  buildScreens() {
    const pick = (change) => {
      SecondScreen.repicked();
      change(Project.data.program);
      Project.changed('export', { apart: true });
    };
    const controls = (this.programUi = {
      from: this.toggles(Object.entries(PROGRAM_FROM), (from) =>
        pick((program) => {
          program.from = from;
          if (from === 'scene' || from === 'sequence') Project.data.timeline.on = from === 'sequence';
        })
      ),
      which: this.select([], (id) => pick((program) => (program[Program.picked().from] = id))),
      note: el('div.note'),
    });
    controls.from.classList.add('tight');
    controls.whichRow = this.row('Scene', controls.which);
    $('#program').append(el('div.row.program-from', {}, controls.from), controls.whichRow, controls.note);

    this.screensUi = {
      find: this.button('Find monitors', () => SecondScreen.find(), '.wide'),
      list: el('div.screen-list'),
      note: el('div.note'),
    };
    const { find, list, note } = this.screensUi;
    $('#screens').append(find, list, note);
    Bus.on('screens', () => {
      this.refreshProgram(); // (what is out stays put)
      this.refreshScreens();
    });
    this.refreshScreens();
  },

  refreshProgram() {
    const project = Project.data;
    const { from, which, whichRow, note } = this.programUi;
    const now = Program.picked(project);
    from.show(now.from);
    for (const button of from.children) button.disabled = !Program.has(button.dataset.value, project);
    whichRow.hidden = now.from === 'sequence';
    const open = Scenes.find(project, project.openScene);
    const choices = Program.choices(now.from, project).map(({ id, name }) => [id, name]);
    if (now.from === 'scene') choices.unshift(['', open ? `Open: ${open.name}` : 'What Scenes shows']);
    if (this.whenChanged('program', [choices]))
      which.replaceChildren(...choices.map(([value, label]) => el('option', { value }, label)));
    which.value = now.id;
    whichRow.querySelector('.row-label').textContent =
      { live: 'Source', camera: 'Camera' }[now.from] || 'Scene';
    const { id } = now;
    const { input } = (now.from === 'camera' && Cameras.find(project, id)) || {};
    note.textContent =
      now.from === 'sequence'
        ? `${fmtTime(Scenes.total(project))} a pass`
        : input && !Cameras.isOn(input)
          ? 'This camera is off: switch it on in Cameras.'
          : '';
    note.hidden = !note.textContent;
  },

  refreshScreens() {
    const { find, list, note } = this.screensUi;
    const { details, refused, outputs } = SecondScreen;
    find.hidden = !!details || refused || !window.getScreenDetails;
    list.hidden = !find.hidden;
    const monitors = SecondScreen.monitors();
    list.replaceChildren(
      ...monitors.map((monitor) => {
        const { id, name, size, here, label } = monitor;
        const on = outputs.has(id);
        const button = this.button(
          [el('span', {}, name), el('span.screen-size', {}, on ? 'ON' : here ? 'this one' : size)],
          () => (on ? SecondScreen.close(id) : this.openScreen(monitor)),
          `.wide.screen${on ? '.on' : ''}`
        );
        button.title = [label, size].filter(Boolean).join(' · ');
        return button;
      })
    );
    const waiting = monitors.find(({ id }) => outputs.has(id) && !SecondScreen.isFull(id));
    let text = '';
    if (waiting) text = `${waiting.name}: press any key there for full screen.`;
    else if (refused) text = "Chrome won't show the monitors: open a window and drag it over.";
    else if (details && monitors.length === 1) text = 'Only this monitor is connected.';
    note.textContent = text;
    note.hidden = !text;
    document.body.classList.toggle('screens-out', SecondScreen.on); // (a dot on the Render tab, seen from every view)
  },

  /* what's out from now on is what's picked now, whatever the other views turn on */
  openScreen(monitor) {
    const { program } = Project.data;
    const { from } = Program.picked();
    SecondScreen.open(monitor);
    if (program.from === from) return;
    program.from = from;
    Project.changed('export');
  },
});
