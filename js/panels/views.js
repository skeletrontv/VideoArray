/* panels/views.js: the bar along the top and the seven views it switches between, in three groups: Library; Scenes,
 * Live (making live sources, panels/liveview.js), Cameras (panels/cameras.js, with the Cell settings) and
 * Overlays (what's drawn over the screens: the countdown, panels/countdown.js, and the Global settings); Sequencer and
 * Render. Each view shows only the sections it needs in the side panels
 * (VIEWS: data-keys of the sections and groups); the preview and the transport stay in the middle of every view.
 *
 * Adds to UI: VIEWS, buildViews, setView, changeView, sideTab, setSideTab
 *
 * The composition is in the middle of every view, and playback goes on through a switch. The Library view has the file
 * browser (panels/browser.js) along the bottom, as the Sequencer has its lanes; the right panel holds Formatting
 * (panels/formatting.js), the loop finder (panels/loops.js) and Generate (panels/generate.js: test cards and later
 * makers). The loop finder's editor takes the middle and the browser's place (body.loop-editing), and leaving the view
 * closes it.
 *
 * Scenes has two tabs in its left panel (`tabs`; #side-tabs): Scenes, and Wall (the wall's photo and screens), which was a
 * view of its own until v2026.12.24.22. setView('wall') still leads there. Edit wall opens the photo's editor over the
 * composition; leaving the tab closes it.
 *
 * The view belongs to this browser (Chrome.state.view), not the project. Scenes edits the working setup (the open
 * scene until saved), so the preview there shows it, not the sequence: entering Scenes turns the sequence off, entering the Sequencer turns
 * it on (when it has bars). Render plays whichever is on (the Export section's "Render" choice switches it).
 */
'use strict';

Object.assign(UI, {
  /* The tabs in order; the keys 1 to 7 follow it. `gap`: a small gap before this one (a new group of tabs).
     `tabs`: the left panel's own, in place of `left`. */
  VIEWS: {
    library: {
      label: 'Library',
      left: ['library', 'images'],
      right: ['formatting', 'loop', 'generate'],
    },
    scenes: {
      label: 'Scenes',
      tabs: {
        scenes: { label: 'Scenes', left: ['library', 'scenes', 'presets'] },
        wall: { label: 'Wall', left: ['wall'] },
      },
      right: ['g-global', 'g-cell'],
      gap: true,
    },
    sources: { label: 'Live', left: ['sources', 'send', 'diagnostics'], right: ['live'] },
    cameras: { label: 'Cameras', left: ['cameras', 'preview', 'diagnostics'], right: ['g-cell'] },
    overlays: { label: 'Overlays', left: ['overlays', 'preview', 'diagnostics'], right: ['g-global'] },
    sequencer: {
      label: 'Sequencer',
      left: ['sequence'],
      right: ['bar', 'sequence-settings'],
      sequencer: true,
      gap: true,
    },
    render: { label: 'Render', left: ['preview', 'diagnostics'], right: ['g-output'] },
  },

  /* The gaps between the groups of tabs: a dither in the theme's colour that gets thicker towards the bottom, in
     pixels of 2 × 2 */
  paintTabGaps() {
    const order = [
      [0, 8, 2, 10],
      [12, 4, 14, 6],
      [3, 11, 1, 9],
      [15, 7, 13, 5],
    ];
    const colour = getComputedStyle(document.documentElement).getPropertyValue('--fg').trim();
    for (const canvas of this.tabGaps) {
      const { width, height } = canvas;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = colour;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          if (0.95 * (y / height) ** 1.3 > (order[y % 4][x % 4] + 0.5) / 16) ctx.fillRect(x, y, 1, 1);
    }
  },

  buildViews() {
    const nav = $('#view-tabs');
    this.viewTabs = Object.entries(this.VIEWS).map(([key, view], index) =>
      el(
        'button',
        {
          type: 'button',
          dataset: { view: key },
          title: `${view.label} (${index + 1})`,
          onclick: () => this.setView(key),
        },
        el('span.view-num', {}, String(index + 1)),
        ` ${view.label}`
      )
    );
    this.tabGaps = [];
    for (const tab of this.viewTabs) {
      if (this.VIEWS[tab.dataset.view].gap) {
        const fade = el('canvas', { width: 8, height: 35 });
        this.tabGaps.push(fade);
        nav.append(el('span.tab-gap', { 'aria-hidden': 'true' }, fade));
      }
      nav.append(tab);
    }
    this.paintTabGaps();
    Bus.on('theme', () => this.paintTabGaps());
    this.sideTabs = Object.entries(this.VIEWS.scenes.tabs).map(([key, { label }]) =>
      el('button', { type: 'button', dataset: { tab: key }, onclick: () => this.setSideTab(key) }, label)
    );
    $('#side-tabs').append(...this.sideTabs);
    const { view } = Chrome.state;
    this.setView(this.VIEWS[view] || view === 'wall' ? view : 'scenes', { quiet: true });
  },

  /* Show `key`'s sections, with a quick transition (viewmotion.js). `quiet`: at start-up, without touching the
     project. */
  setView(key, { quiet = false } = {}) {
    if (key === 'wall') {
      if (this.view === 'scenes') return this.setSideTab('wall');
      if (!Exporter.running) Chrome.state.sideTab = 'wall';
      key = 'scenes';
    }
    if (!this.VIEWS[key] || Exporter.running) return;
    if (quiet || key === this.view) this.changeView(key, quiet);
    else ViewMotion.switch(() => this.changeView(key, quiet));
  },

  /* the left panel's tab in Scenes: 'scenes' | 'wall' (this browser's) */
  sideTab() {
    return this.VIEWS.scenes.tabs[Chrome.state.sideTab] ? Chrome.state.sideTab : 'scenes';
  },

  setSideTab(tab) {
    if (Exporter.running || tab === this.sideTab()) return;
    ViewMotion.switch(() => {
      Chrome.state.sideTab = tab;
      $('#left').scrollTop = 0;
      this.changeView(this.view, false);
    });
  },

  changeView(key, quiet) {
    const view = this.VIEWS[key];
    const before = this.view;
    this.view = key;
    Chrome.state.view = key;
    Chrome.save();
    document.body.dataset.view = key;
    this.moveLiveSection(key === 'sources'); // the Live sources section has the right panel to itself there
    const side = view.tabs ? this.sideTab() : '';
    const { left } = view.tabs ? view.tabs[side] : view;
    $('#side-tabs').hidden = !side;
    for (const tab of this.sideTabs) tab.classList.toggle('on', tab.dataset.tab === side);
    const shown = new Set([...left, ...view.right]);
    for (const node of document.querySelectorAll(
      '#left > section[data-key], #right > section[data-key], #right > .group[data-key]'
    ))
      node.hidden = !shown.has(node.dataset.key);
    $('#sequencer').hidden = !view.sequencer;
    // one timeline in the Sequencer: the transport's ruler moves into the lanes, over the layers
    const ruler = $('#ruler');
    const home = view.sequencer && this.seq ? this.seq.rulerSlot : $('#transport');
    if (ruler.parentNode !== home) home.append(ruler);
    this.drawRuler(); // (for its new place)
    for (const tab of this.viewTabs) tab.classList.toggle('on', tab.dataset.view === key);

    if (side !== 'wall' && this.wallEdit && !this.wallEdit.box.hidden) this.closeWallEditor();
    if (before === 'library' && key !== 'library') {
      this.closeLoopEditor();
      LoopFinder.rest();
    } else if (key === 'library') LoopFinder.wake();
    if (!quiet && before !== key) {
      // the Scenes view edits the open scene, so it shows that; the Sequencer plays the sequence
      const timeline = Project.data.timeline;
      const on =
        key === 'scenes' ? false : key === 'sequencer' ? Scenes.bars(Project.data).length > 0 : timeline.on;
      if (on !== timeline.on) {
        timeline.on = on;
        Project.changed('scenes');
      }
    }
    this.playPicked(key === 'library');
    if (key === 'library') this.refreshBrowser();
    Preview.dirty = true;
    window.dispatchEvent(new Event('resize')); // the middle column's width changed
    if (view.sequencer) this.refreshSequencer();
    if (key === 'sources' || before === 'sources') this.enterLiveView();
  },
});
