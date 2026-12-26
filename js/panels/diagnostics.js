/* panels/diagnostics.js: Diagnostic, a button in the top bar (beside Undo and Redo). Pointing at it shows the figures: the
 * graphics card Chrome draws with, how fast the preview goes, what has gone wrong. A click opens them in a window of their own over
 * the page, in every view, with the flame graph and Export for all of it as one file. The window is dragged by its head and
 * stays where it was put (this browser's).
 *
 * Adds to UI: buildDiagnosticButton, buildDiagnostics, toggleDiagnostics, placeDiagnostics, refreshDiagnostics, showDiagTip,
 *             bindDiagWindow, diagnosticsShown, exportDiagnostics
 *
 * The figures are Diagnostics' (diagnostics.js). They are shown again about once a second while the preview moves, and
 * the graphics card's own time is only measured while they are on screen.
 */
'use strict';

UI.SECTION_INFO.diagnostics =
  "How this computer copes, for finding out why something is slow or stays black.\n\nCard: what Chrome draws live sources and effects with. In red when it's software: Chrome has no graphics card then, and everything is worked out on the processor.\n\nSpeed: frames a second over the last few seconds, and the slowest frame.\n\nFrame: the time one takes, in the app's own code and on the graphics card (measured while these figures are on screen, where Chrome allows it). At 60 fps there are 16.7 ms for both.\n\nQuality: how far Quality Auto has eased off.\n\nShaders: how many live sources' programs are ready, and the one that took longest to prepare.\n\nTrouble: how often the graphics card was lost, a look was left out or the page crashed, kept from one visit to the next.\n\nFlame graph: Record plays what's on screen for as long as you choose and shows which parts of the app a frame's time goes to, and how much of it is left. Play the part that is slow, then record. For the last third of it, it draws some frames step by step and waits for the graphics card after each, so the picture stutters: that gives the card a graph of its own. Those times are close, not exact. What Chrome tells no page: how long decoding clips takes, and putting the page on the screen.\n\nExport saves all of it, with more detail (each look's speed, each shader's time, the flame graph, this browser's version and settings), as one file to send along with a problem. It has none of your file, folder, project or source names in it. Copy puts the same on the clipboard.";

Object.assign(UI, {
  buildDiagnostics() {
    const value = () => el('span.diag-value', {}, '–');
    const shown = (this.diagUi = {
      card: value(),
      speed: value(),
      frame: value(),
      quality: value(),
      shaders: value(),
      trouble: value(),
      said: el('div.note'),
    });
    const copy = this.button('Copy', () => this.exportDiagnostics(true));
    const clear = this.button('Clear', () => {
      Diagnostics.clear();
      shown.said.textContent = '';
    });
    clear.title = 'Forget the speeds and what went wrong so far';
    this.diagWindow = el(
      'div',
      { id: 'diagnostics-window', role: 'dialog', 'aria-label': 'Diagnostics', hidden: true },
      el(
        'div.window-head',
        { title: 'Drag to move' },
        el('span', {}, 'Diagnostics'),
        this.info(this.SECTION_INFO.diagnostics),
        Object.assign(
          this.button('✕', () => this.toggleDiagnostics(false), '.small.quiet'),
          { title: 'Close (Esc)' }
        )
      ),
      el('div', { id: 'diagnostics' })
    );
    document.body.append(this.diagWindow);
    this.bindDiagWindow();
    $('#diagnostics').append(
      this.row('Card', shown.card),
      this.row('Speed', shown.speed),
      this.row('Frame', shown.frame),
      this.row('Quality', shown.quality),
      this.row('Shaders', shown.shaders),
      this.row('Trouble', shown.trouble),
      this.buildFlame(),
      el(
        'div.buttons',
        {},
        this.button('Export', () => this.exportDiagnostics()),
        copy,
        clear
      ),
      shown.said
    );
    for (const name of ['diagnostics', 'stats', 'livegl', 'preview-settings'])
      Bus.on(
        name,
        () => this.diagnosticsShown() && this.nextFrame('diagnostics', () => this.refreshDiagnostics())
      );
    // (opened, or another view's: there may be nothing moving to show it again)
    new ResizeObserver(() => this.refreshDiagnostics()).observe($('#diagnostics'));
  },

  /* the button in the top bar, and what pointing at it shows */
  buildDiagnosticButton() {
    this.diagTip = el('div', { id: 'diagnostic-tip', hidden: true });
    this.diagButton = this.button('Diagnostic', () => this.toggleDiagnostics());
    this.diagButton.id = 'diagnostic';
    this.diagButton.setAttribute('aria-expanded', 'false');
    this.diagButton.addEventListener('pointerenter', () => this.showDiagTip(true));
    this.diagButton.addEventListener('pointerleave', () => this.showDiagTip(false));
    $('#project').append(this.diagTip);
    return this.diagButton;
  },

  showDiagTip(show) {
    // (with the window open they're on screen already, and File's menu has the same place)
    show &&= this.diagWindow.hidden && this.fileMenu.hidden;
    if (show) this.showProjectNote(false);
    this.diagTip.hidden = !show;
    this.refreshDiagnostics();
  },

  /* open or close the window (`show` left out: the other one) */
  toggleDiagnostics(show = this.diagWindow.hidden) {
    this.diagWindow.hidden = !show;
    this.diagButton.classList.toggle('on', show);
    this.diagButton.setAttribute('aria-expanded', String(show));
    this.showDiagTip(false);
    if (show) this.placeDiagnostics();
  },

  DIAG_KEY: 'videoarray.diagnostics.window', // localStorage: [x, y], where the window was put
  /* the window where it was put, or under its button; all of it on the page */
  placeDiagnostics(at = this.diagAt || Saved.read(this.DIAG_KEY, null)) {
    const { offsetWidth, offsetHeight, style } = this.diagWindow;
    if (!Array.isArray(at) || !at.every(Number.isFinite)) at = [12, $('#views').offsetHeight + 8];
    const [x, y] = at;
    style.left = `${clamp(x, 0, Math.max(0, innerWidth - offsetWidth))}px`;
    style.top = `${clamp(y, 0, Math.max(0, innerHeight - offsetHeight))}px`;
  },

  bindDiagWindow() {
    const node = this.diagWindow;
    const head = node.querySelector('.window-head');
    head.addEventListener('pointerdown', (event) => {
      if (event.button || event.target.closest('button')) return;
      event.preventDefault();
      const { left, top } = node.getBoundingClientRect();
      const [dx, dy] = [event.clientX - left, event.clientY - top];
      head.setPointerCapture(event.pointerId);
      const move = (to) => this.placeDiagnostics((this.diagAt = [to.clientX - dx, to.clientY - dy]));
      const done = () => {
        head.removeEventListener('pointermove', move);
        const box = node.getBoundingClientRect();
        Saved.write(this.DIAG_KEY, (this.diagAt = [box.left, box.top]));
      };
      head.addEventListener('pointermove', move);
      head.addEventListener('lostpointercapture', done, { once: true });
    });
    node.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.target.matches('select')) return;
      event.stopPropagation(); // (Escape does other things elsewhere)
      this.toggleDiagnostics(false);
      this.diagButton.focus();
    });
    window.addEventListener('resize', () => node.hidden || this.placeDiagnostics());
  },

  /* the figures are on screen: the window's, or the button's */
  diagnosticsShown() {
    return !this.diagWindow.hidden || !this.diagTip.hidden;
  },

  refreshDiagnostics() {
    Diagnostics.watch('panel', this.diagnosticsShown());
    if (!this.diagnosticsShown()) return;
    const shown = this.diagUi;
    const say = (node, text, wrong = false, title = '') => {
      if (node.textContent !== text) node.textContent = text;
      node.classList.toggle('warn', wrong);
      node.title = title || text;
    };
    const card = Diagnostics.graphics();
    if (card)
      say(
        shown.card,
        card.software ? `Software (no card)` : [card.card, card.way].filter(Boolean).join(' · '),
        card.software,
        card.renderer
      );
    else if (Generators.failed) say(shown.card, 'Chrome gives this page none', true);
    else
      say(shown.card, Generators.lostAt > 0 ? 'Lost, asking again' : 'Not used yet', Generators.lostAt > 0);

    const speed = Diagnostics.speed(this.liveShown() ? 'live' : 'grid');
    const late = !!speed && speed.gap.most > 60;
    say(
      shown.speed,
      speed ? `${speed.fps.toFixed(0)} fps · worst ${Math.round(speed.gap.worst)} ms` : 'Shown while playing',
      late
    );
    const cards =
      speed && (speed.card && !speed.card.unsure ? ` · card ${speed.card.average.toFixed(1)}` : '');
    say(shown.frame, speed ? `app ${speed.script.average.toFixed(1)}${cards} ms` : '–');
    const { power } = Preview;
    const { quality } = Preview.settings;
    say(
      shown.quality,
      quality !== 'auto'
        ? `Set to ${quality}%`
        : power
          ? `Auto: ${Preview.POWER_STEPS[power]}`
          : 'Auto: full',
      power > 0
    );

    const shaders = Diagnostics.shaders();
    const ready = shaders.filter((one) => one.state === 'ready');
    const making = shaders.filter((one) => one.state === 'being made').length;
    const slowest = ready.find((one) => one.ms !== null);
    say(
      shown.shaders,
      [
        `${ready.length} ready`,
        making && `${making} coming`,
        slowest && `slowest ${(slowest.ms / 1000).toFixed(1)} s`,
      ]
        .filter(Boolean)
        .join(' · '),
      false,
      ready
        .slice(0, 12)
        .map((one) => `${one.name}: ${one.ms} ms`)
        .join('\n')
    );

    const count = (kind) => Diagnostics.events.filter((one) => one.kind === kind).length;
    const troubles = [
      [count('graphics card lost'), 'card lost'],
      [Diagnostics.skipped().length, 'left out'],
      [count('shader refused'), 'refused'],
      [count('page crashed or was killed'), 'crashed'],
      [count('error'), 'errors'],
    ].filter(([times]) => times);
    const last = Diagnostics.events.at(-1);
    say(
      shown.trouble,
      troubles.map(([times, what]) => `${times}× ${what}`).join(', ') || 'None',
      troubles.length > 0,
      last ? `Last: ${last.kind}, ${new Date(last.at).toLocaleString()}` : ''
    );
    if (this.diagTip.hidden) return;
    const names = ['card', 'speed', 'frame', 'quality', 'shaders', 'trouble'];
    this.diagTip.replaceChildren(
      ...names.map((name) => {
        const { textContent, classList } = shown[name];
        const warn = classList.contains('warn') ? '.warn' : '';
        return el(
          `span.gauge-row${warn}`,
          {},
          el('small', {}, name[0].toUpperCase() + name.slice(1)),
          el('span', {}, textContent)
        );
      }),
      el('small', {}, 'Click for the flame graph and Export')
    );
  },

  /* all of it as a file, or on the clipboard */
  async exportDiagnostics(copy = false) {
    const { said } = this.diagUi;
    try {
      const text = JSON.stringify(await Diagnostics.report(), null, 1);
      const when = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
      if (copy) await navigator.clipboard.writeText(text);
      else saveAs(new Blob([text], { type: 'application/json' }), `videoarray-diagnostics-${when}.json`);
      said.textContent = copy ? 'Copied.' : 'Saved to your downloads.';
    } catch (error) {
      said.textContent = errorText(error);
    }
  },
});
