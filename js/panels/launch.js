/* panels/launch.js: the launch window, over the app as it opens: go on with the last project, start a new one, open a
 * save or a recent one. File › Recent… brings it back later.
 *
 * Adds to UI: launching, openLaunch, closeLaunch, continueLast, buildLaunch, refreshLaunch, launchRecents, launchStatus, launchRun,
 *             pickRecent, drawLaunchArt
 *
 * The project from last time is already loaded behind it, so Continue only closes the window. Whatever puts another
 * in its place keeps it in Recent first (Recents, recents.js). The X is New, as the window opens; brought back from
 * the File menu it only closes. While it's up the rest of the page is inert and no shortcut reaches the app.
 * index.html#continue opens the app without it (for a show that must come up by itself, and the tests).
 */
'use strict';

Object.assign(UI, {
  launching() {
    return !!this.launch && !this.launch.hidden;
  },

  /* `starting`: the app just opened (else: from the File menu) */
  openLaunch(starting = false) {
    if (Exporter.running || (starting && location.hash === '#continue')) return;
    if (!starting) Recents.note();
    if (!this.launch) this.buildLaunch();
    this.launchStarting = starting;
    this.launch.hidden = false;
    for (const node of document.body.children)
      if (!node.matches('script, #launch, #scroll-hints')) node.inert = true;
    this.launchStatus('');
    this.launchName.value = '';
    this.refreshLaunch();
    this.drawLaunchArt();
  },

  closeLaunch() {
    if (!this.launching()) return;
    this.launch.hidden = true;
    for (const node of document.body.children) node.inert = false;
    if (document.activeElement) document.activeElement.blur(); // (Space plays from here)
  },

  /* Back to the project behind the window, at once. As the app opens the click also lets Chrome be asked for the
     folders the project still lacks. */
  async continueLast() {
    const starting = this.launchStarting;
    this.closeLaunch();
    if (!starting) return;
    ShowKeeper.resume(); // (one that was cut off; else nothing)
    const record = await RecentStore.get(Project.data.id).catch(() => null);
    const problem = await Recents.bringClips(record && record.file);
    if (problem) this.projectStatus(problem, true);
  },

  buildLaunch() {
    const box = (name, ...children) => el('fieldset', {}, el('legend', {}, name), ...children);
    const button = (name, run, kind = '') => el(`button${kind}`, { type: 'button', onclick: run }, name);
    const create = () => this.launchRun(() => Recents.startNew(this.launchName.value));
    this.launchName = el('input', {
      type: 'text',
      id: 'launch-name',
      placeholder: Recents.NAME,
      maxLength: 60,
      autocomplete: 'off',
      spellcheck: false,
    });
    this.launchCreate = button('Create', create);
    this.launchContinue = button('Continue', () => this.continueLast(), '.default');
    this.launchThumb = el('span.launch-thumb');
    this.launchLastName = el('b');
    this.launchLastAt = el('small');
    this.launchLast = box(
      'Last project',
      el(
        'div.launch-row',
        {},
        this.launchThumb,
        el('div.launch-text', {}, this.launchLastName, this.launchLastAt),
        this.launchContinue
      )
    );
    this.launchList = el('div.launch-list', { role: 'listbox', 'aria-label': 'Recent projects' });
    this.launchOpen = button('Open', () => this.pickRecent());
    this.launchLine = el('div.launch-status', { role: 'status' });
    this.launchX = el(
      'button.launch-x',
      {
        type: 'button',
        'aria-label': 'Close',
        onclick: () => (this.launchStarting ? create() : this.closeLaunch()),
      },
      '✕'
    );
    this.launchArt = el('canvas');
    this.launch = el(
      'div',
      { id: 'launch', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'launch-title' },
      el(
        'div.launch-window',
        {},
        el(
          'header.launch-title',
          {},
          el('span.launch-icon', { 'aria-hidden': 'true' }, '▦'),
          el('span', { id: 'launch-title' }, 'Welcome to VideoArray'),
          this.launchX
        ),
        el(
          'div.launch-body',
          {},
          el(
            'div.launch-art',
            {},
            this.launchArt,
            el(
              'div',
              {},
              el('strong', {}, 'VIDEO', el('br'), 'ARRAY', el('span.cursor', {}, '_')),
              el('small', {}, $('.brand-version').textContent),
              el(
                'a',
                { href: 'https://skeletron.tv', target: '_blank', rel: 'noopener noreferrer' },
                'Skeletron.tv ↗'
              )
            )
          ),
          el(
            'div.launch-side',
            {},
            this.launchLast,
            box(
              'New project',
              el(
                'div.launch-row',
                {},
                el('label', { htmlFor: 'launch-name' }, 'Name'),
                this.launchName,
                this.launchCreate
              )
            ),
            box(
              'Recent',
              this.launchList,
              el(
                'div.launch-row.end',
                {},
                this.launchLine,
                button('Open a save…', () => this.pickProject(this.projectInput)),
                this.launchOpen
              )
            )
          )
        )
      )
    );
    document.body.append(this.launch);
    Bus.on('theme', () => this.launching() && this.drawLaunchArt());

    // before anything else hears a key: the app's shortcuts rest while the window is up
    window.addEventListener(
      'keydown',
      (event) => {
        if (!this.launching()) return;
        event.stopPropagation();
        const row = event.target.closest('.launch-list button');
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        const used = () => event.preventDefault();
        if (event.key === 'Escape') {
          used();
          if (!this.launchStarting) this.closeLaunch();
        } else if ((event.ctrlKey || event.metaKey) && /^[sod]$/i.test(event.key))
          used(); // (the browser's own)
        else if (event.key === 'Enter' && !event.repeat) {
          if (row) (used(), this.pickRecent());
          else if (event.target === this.launchName) (used(), create());
          else if (!event.target.closest('button, a')) (used(), this.launchDefault().click());
        } else if (row && step) {
          used();
          const next = step > 0 ? row.nextElementSibling : row.previousElementSibling;
          if (next) next.focus();
        }
      },
      true
    );
  },

  /* what Enter does as the window opens */
  launchDefault() {
    return this.launchLast.hidden ? this.launchCreate : this.launchContinue;
  },

  launchTime(at) {
    if (!at) return '';
    const then = new Date(at);
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round(
      (midnight - new Date(then.getFullYear(), then.getMonth(), then.getDate())) / 864e5
    );
    if (days <= 0) return `Today ${then.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    if (days === 1) return 'Yesterday';
    const year = then.getFullYear() === now.getFullYear() ? undefined : 'numeric';
    return then.toLocaleDateString('en', { month: 'short', day: 'numeric', year });
  },

  async refreshLaunch() {
    const picture = (url) => (url ? el('img', { src: url, alt: '' }) : null);
    const last = Recents.last();
    const nothing = Recents.untouched();
    this.launchLast.hidden = nothing;
    this.launchLastName.textContent = Recents.title();
    this.launchLastAt.textContent = this.launchTime(last.at);
    const cut = ShowKeeper.interrupted();
    this.launchContinue.textContent = cut ? 'Resume show' : 'Continue';
    this.launchContinue.title = cut
      ? 'It was cut off: plays on from there, with its monitors and sound input'
      : '';
    this.launchThumb.replaceChildren(...[picture(last.thumb)].filter(Boolean));
    this.launchCreate.classList.toggle('default', nothing);
    this.launchX.title = this.launchStarting ? 'New project' : 'Back to the project';
    (nothing ? this.launchName : this.launchContinue).focus();
    this.launchRecents([]);
    const current = await RecentStore.get(Project.data.id).catch(() => null);
    if (current && !Project.data.name) this.launchLastName.textContent = Recents.title(current);
    this.launchRecents(await Recents.list());
  },

  launchRecents(records) {
    const where = ({ file }) => {
      if (!file) return 'in this browser';
      if (!/\.zip$/i.test(file.name)) return '.json';
      return file.size >= 1e9
        ? `.zip, ${(file.size / 1e9).toFixed(1)} GB`
        : `.zip, ${Math.ceil(file.size / 1e6)} MB`;
    };
    const pick = (row) => {
      for (const other of this.launchList.children) {
        other.classList.toggle('on', other === row);
        other.setAttribute('aria-selected', String(other === row));
      }
    };
    const rows = records.map((record) => {
      const row = el(
        'button',
        {
          type: 'button',
          role: 'option',
          title: record.file ? record.file.name : null,
          dataset: { key: record.key },
          onclick: () => pick(row),
          onfocus: () => pick(row),
          ondblclick: () => this.pickRecent(),
        },
        el('span.launch-name', {}, Recents.title(record)),
        el('span', {}, where(record)),
        el('span', {}, this.launchTime(record.at))
      );
      return row;
    });
    if (rows.length) this.launchList.replaceChildren(...rows);
    else this.launchList.replaceChildren(el('p', {}, 'Projects you make or open are listed here.'));
    if (rows.length) pick(rows[0]);
    this.launchOpen.disabled = !rows.length;
  },

  launchStatus(text, error = false) {
    if (!this.launch) return;
    this.launchLine.textContent = text;
    this.launchLine.classList.toggle('error', error);
  },

  pickRecent() {
    const row = $('.launch-list .on', this.launch);
    if (!row) return;
    this.launchRun(async () => {
      this.launchStatus('Opening…');
      const problem = await Recents.open(row.dataset.key);
      if (problem === null) return false;
      this.launchProblem = problem;
      return true;
    });
  },

  /* `run`, once however often it's clicked, then the window goes; it stays when `run` gives false or fails. */
  async launchRun(run) {
    if (this.launchBusy) return;
    this.launchBusy = true;
    this.launchProblem = '';
    try {
      const done = await run();
      if (!done) return this.launchStatus('');
      this.closeLaunch();
      if (this.launchProblem) this.projectStatus(this.launchProblem, true);
    } catch (error) {
      console.warn(error);
      this.launchStatus(`Couldn't open it: ${errorText(error)}`, true);
    } finally {
      this.launchBusy = false;
    }
  },

  /* the picture down the left side: ridges, in the theme's colour. Still: nothing here needs drawing twice. */
  drawLaunchArt() {
    const canvas = this.launchArt;
    const scale = window.devicePixelRatio || 1;
    const w = (canvas.width = Math.round(canvas.clientWidth * scale));
    const h = (canvas.height = Math.round(canvas.clientHeight * scale));
    if (!w || !h) return; // (a narrow window hides it)
    const ctx = canvas.getContext('2d');
    const style = getComputedStyle(document.documentElement);
    ctx.strokeStyle = style.getPropertyValue('--fg');
    ctx.fillStyle = '#000';
    ctx.lineWidth = 1.5 * scale;
    ctx.lineJoin = 'round';
    ctx.fillRect(0, 0, w, h);
    const random = seededRandom(1979);
    const LINES = 34;
    for (let line = 0; line < LINES; line++) {
      const base = h * (0.17 + (0.62 * line) / LINES);
      const peaks = Array.from({ length: 7 }, () => ({
        x: 0.5 + (random() - 0.5) * 0.62,
        wide: 0.025 + random() * 0.05,
        high: random() ** 1.6,
      }));
      ctx.beginPath();
      ctx.moveTo(-5, base);
      for (let i = 0; i <= 120; i++) {
        const x = i / 120;
        let y = (random() - 0.5) * 0.05;
        for (const peak of peaks) y += peak.high * Math.exp(-(((x - peak.x) / peak.wide) ** 2));
        ctx.lineTo(x * w, base - y * h * 0.085);
      }
      ctx.lineTo(w + 5, base);
      ctx.fill(); // hides the lines behind
      ctx.stroke();
    }
  },
});
