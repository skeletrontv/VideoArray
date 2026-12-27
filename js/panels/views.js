/* panels/views.js: the bar along the top and the six views it switches between, in three groups: Library; Scenes,
 * Live (making live sources, panels/liveview.js) and Cameras (panels/cameras.js, with the Cell settings); Sequencer and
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
 * Scenes has three tabs in its left panel (`tabs`; #side-tabs): Scenes, Wall (the wall's photo and screens) and Overlays
 * (what's drawn over the screens: the countdown and Midnight). The last two were views of their own until v2026.12.24.22
 * and .25: setView('wall') and setView('overlays') still lead there. Edit wall opens the photo's editor over the
 * composition; leaving the tab closes it.
 *
 * The view belongs to this browser (Chrome.state.view), not the project. Scenes edits the working setup (the open
 * scene until saved), so the preview there shows it, not the sequence: entering Scenes turns the sequence off, entering the Sequencer turns
 * it on (when it has bars). Render shows what goes out (program.js, panels/screens.js): its
 * Source switches between the two, or to a live source or a camera.
 */
'use strict';

Object.assign(UI, {
  /* The tabs in order; the keys 1 to 6 follow it. `gap`: a gap before this one (a new group of tabs).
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
        overlays: { label: 'Overlays', left: ['overlays'] },
      },
      right: ['g-global', 'g-cell'],
      gap: true,
    },
    sources: { label: 'Live', left: ['sources', 'send'], right: ['live'] },
    cameras: { label: 'Cameras', left: ['cameras', 'preview'], right: ['g-cell'] },
    sequencer: {
      label: 'Sequencer',
      left: ['sequence'],
      right: ['bar', 'sequence-settings'],
      sequencer: true,
      gap: true,
    },
    render: { label: 'Render', left: ['preview'], right: ['g-output'] }, // (shows what goes out: program.js)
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
    // a gap at either end and between two groups
    const gap = () => el('span.tab-gap', { 'aria-hidden': 'true' });
    for (const [i, tab] of this.viewTabs.entries())
      nav.append(...(!i || this.VIEWS[tab.dataset.view].gap ? [gap()] : []), tab);
    nav.append(gap());
    this.sideTabs = Object.entries(this.VIEWS.scenes.tabs).map(([key, { label }]) =>
      el('button', { type: 'button', dataset: { tab: key }, onclick: () => this.setSideTab(key) }, label)
    );
    $('#side-tabs').append(...this.sideTabs);
    const { view } = Chrome.state;
    this.setView(this.VIEWS[view] || this.VIEWS.scenes.tabs[view] ? view : 'scenes', { quiet: true });
  },

  /* Show `key`'s sections, with a quick transition (viewmotion.js). `quiet`: at start-up, without touching the
     project. */
  setView(key, { quiet = false } = {}) {
    if (!this.VIEWS[key] && this.VIEWS.scenes.tabs[key]) {
      if (this.view === 'scenes') return this.setSideTab(key);
      if (!Exporter.running) Chrome.state.sideTab = key;
      key = 'scenes';
    }
    if (!this.VIEWS[key] || Exporter.running) return;
    if (quiet || key === this.view) this.changeView(key, quiet);
    else ViewMotion.switch(() => this.changeView(key, quiet));
  },

  /* the left panel's tab in Scenes: 'scenes' | 'wall' | 'overlays' (this browser's) */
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
    this.refreshGauges(); // (the Live view has its own frames)
    for (const tab of this.viewTabs) tab.classList.toggle('on', tab.dataset.view === key);

    if (side !== 'wall' && this.wallEdit && !this.wallEdit.box.hidden) this.closeWallEditor();
    if (before === 'library' && key !== 'library') {
      this.closeLoopEditor();
      LoopFinder.rest();
    } else if (key === 'library') LoopFinder.wake();
    if (!quiet && before !== key) {
      // the Scenes view edits the open scene, so it shows that; the Sequencer plays the sequence
      const timeline = Project.data.timeline;
      let { on } = timeline;
      if (key === 'scenes') on = false;
      else if (key === 'sequencer') on = Scenes.bars(Project.data).length > 0;
      else if (key === 'render') on = Program.playing(Project.data); // (back to what's out on a monitor)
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
    if (this.soundUi && this.soundUi.open) this.showSoundPop(true); // (the bar may have moved)
  },
});
