/* panels/liveview.js: the Live view: where live sources are made. In the middle, instead of the grid: a big preview of
 * the one being edited (1x1: alone, 2x2: in four cells, or over the whole wall), and a gallery of ready-made ones by group.
 * The right panel has every setting (panels/live.js); the left one lists the project's sources and sends this one to
 * Scenes.
 *
 * Defines: LookStore
 * Adds to UI: buildLiveView, moveLiveSection, enterLiveView, refreshLiveView, startLive, copyLive, dropLiveEdit,
 *             sendLive, liveUses, fitLive, drawLive, drawLiveCard, liveTick, liveJudge, liveSays,
 *             liveKept, showKept, tendCards, keepCard, lookMark, cardMark, keepLive, showMiddle, liveShown, liveClock,
 *             liveHears, fadeLive, slideCards, lookOf, lookInView, livePicked, pickLive, listLive
 *
 * Drafts: what is made or changed here is a recipe with `draft` set, in Project.data.generators like the others, so undo
 * and saving cover it, but nothing outside this view lists or plays it (Generators.sent). `draft: true` is a new one;
 * `draft: <id>` a changed copy of a sent one, which the scenes go on playing as it was. sendLive makes a new one a
 * source, or puts the copy's settings into the one it's of (same id, so every cell playing it follows), and can put it
 * straight into cells, over the wall (one matrix group) or in a folder.
 *
 * Several can be picked in the list (Ctrl / Shift + click, picks.js): its buttons and Send's then do all of them, one undo
 * step, while the preview and the right panel go on with one (livePicked).
 *
 * The middle shows the composition, as in Scenes, or the live preview (liveStage.middle); picking or changing a source
 * goes to the live preview. The bottom bar (#live-strip) is in the ruler's place and as tall, so the picture lies where it
 * does in Scenes.
 *
 * The preview draws with Generators.paint, as the cells do. It runs by itself while the transport is paused, on a clock
 * of its own (UI.liveStage.time); playing, it follows the transport. It reacts only to
 * what is heard: the project's Input, where a track stands still with the transport (liveHears) and a BPM, a device or a
 * tab goes on; with nothing to hear it only moves on evenly. The sound's block (its bars, the count, Tap) follows the same
 * clock (Sound.time).
 * The grid's own preview is covered meanwhile and draws nothing (Preview.covered). The gallery's pictures are ready-made
 * files (looks/, tools/look-pictures.js) and never move (playing under the pointer was too heavy).
 */
'use strict';

/* the pictures this browser drew itself (a gallery look without a ready-made one, and livethumbs.js): { key: the look, mark (UI.cardMark), picture: a PNG } */
const LookStore = new BrowserStore('videoarray-looks', 'pictures');

UI.SECTION_INFO.sources =
  'The live sources of this project. Pick one in the gallery under the preview, or press + New, and change it on the right.\n\n• Draft: only here. Nothing plays it until you send it to Scenes.\n• Edited: you changed one that is in Scenes. The scenes still play it as you sent it, until you update it.\n• In Scenes: cells can play it.\n\nCtrl + click picks one more, Shift + click a run. Duplicate, ✕ and the buttons under Send to Scenes then do all of them; the settings on the right change the lit one.';
UI.SECTION_INFO.send =
  'Makes this live source one that Scenes can use: it becomes a file in the Library (folder Live sources), to sort into your folders and drag onto cells.\n\nIt can go straight somewhere too:\n\nPicked cells: the cells lit in the little grid, in the scene that is open.\n\nEvery cell: all of them. With Cells on Own (right panel) no two look alike.\n\nWhole wall: one picture across every screen of your wall, as a video matrix group. It needs a wall (Wall view).\n\nA folder: it plays there next to clips, when swaps and playlists get to it.\n\nWith several picked, they are dealt out over the cells in turn.';

Object.assign(UI, {
  CARD: { width: 224, height: 126, every: 200 }, // a gallery picture (twice its size in the bar), and ms between two

  liveStage: {
    middle: 'composition', // what the middle shows: 'composition' (as in Scenes) | 'live' (the source being made)
    view: 'one', // 'one' (1x1) | 'cells' (2x2) | 'wall'
    running: true, // while the transport is paused (off: held still, for the tests)
    time: 0,
    last: 0,
    group: 'interface',
    cards: new Map(), // look → { canvas, gen, group, drawn }
    looping: false,
    silent: null, // { id, on }: the source drawn last, and whether there was nothing to hear
    fade: null, //   { canvas, from }: its last picture, fading out where that changed
    since: 0, //  the second being counted (liveJudge): when it began, frames drawn and animation frames in it
    frames: 0,
    loops: 0,
    fps: 0, //    and what the last whole one came to (the play bar's FPS box)
  },

  buildLiveView() {
    const stage = this.liveStage;
    const saved = Chrome.state.live || {};
    if (['one', 'cells', 'wall'].includes(saved.view)) stage.view = saved.view;
    if (GEN_GROUPS[saved.group]) stage.group = saved.group;
    if (['composition', 'live'].includes(saved.middle)) stage.middle = saved.middle;
    const keep = () => this.keepLive();
    const pickGroup = (value) => {
      stage.group = value;
      keep();
      controls.cards.scrollLeft = 0;
      this.refreshLiveView();
    };
    const controls = (this.liveViewUi = {
      canvas: el('canvas', { id: 'live-canvas' }),
      note: el('p.live-empty', { hidden: true }, 'Pick one below to start.'),
      again: this.button('Try again', () => {
        for (const card of this.liveStage.cards.values()) card.drawn = card.ready;
        Generators.retry();
      }),
      middle: this.toggles(
        [
          ['live', 'Preview'],
          ['composition', 'Composition'],
        ],
        (value) => this.showMiddle(value)
      ),
      view: this.toggles(
        [
          ['one', '1x1'],
          ['cells', '2x2'],
          ['wall', 'Wall'],
        ],
        (value) => {
          stage.view = value;
          keep();
          this.refreshLiveView();
        }
      ),
      groupPick: this.select(
        Object.entries(GEN_GROUPS).map(([key, [label]]) => [key, label]),
        pickGroup
      ),
      cards: el('div.live-cards'),
      list: el('div.live-list'),
      make: this.button('+ New', () => {
        this.liveId = null;
        this.addLive();
      }),
      copy: this.button('Duplicate', () => this.copyLive()),
      remove: this.takeOutButton('Delete this live source', () => this.removeLive()),
      state: el('p.hint.live-state'),
      where: el('select', { onchange: () => this.refreshLiveView() }),
      grid: el('div.live-grid'),
      wallNote: el('p.hint'),
      send: this.button('Send to Scenes', () => this.sendLive(controls.where.value), '.primary'),
      asNew: this.button('Save as a new one', () => this.sendLive(controls.where.value, true)),
      undo: this.button('Undo the changes', () => this.dropLiveEdit()),
      go: this.button('Go to Scenes', () => this.setView('scenes')),
    });
    // in the order of the styles in their group: the newest ones first in Generative
    const styles = Object.values(GEN_GROUPS).flatMap(([, list]) => list);
    const place = ([, [, look]]) => styles.indexOf(look.style || GEN_LOOK_BASE.style || 'ascii');
    for (const [key, [label, look]] of Object.entries(GEN_LOOKS).sort((a, b) => place(a) - place(b))) {
      const [gen] = Generators.normalise([
        { ...Generators.defaults(), ...GEN_LOOK_BASE, ...look, id: `look-${key}`, seed: 4242, vary: 'off' },
      ]);
      // a ready-made picture (looks/), unless the look has changed since: then it's drawn here
      const ready = LOOK_PICTURES[key] === this.lookMark(key);
      const canvas = ready ? null : el('canvas', { width: this.CARD.width, height: this.CARD.height });
      const picture = ready && el('img', { src: `looks/${key}.webp`, alt: '', decoding: 'async' });
      const group = Object.keys(GEN_GROUPS).find((one) => GEN_GROUPS[one][1].includes(gen.style));
      const node = el(
        'button.live-card',
        {
          type: 'button',
          dataset: { look: key },
          title: `Start from ${label}`,
          onclick: () => this.startLive(key),
        },
        picture || canvas,
        el('span', {}, label)
      );
      controls.cards.append(node);
      stage.cards.set(key, { canvas, gen, group, node, ready, drawn: ready });
    }
    $('#live-view').append(el('div', { id: 'live-stage' }, controls.canvas, controls.note, controls.again));
    this.livePicks = new Picks(controls.list, {
      changed: () => {
        // the one shown is always one of the picked ones
        const { ids, main } = this.livePicks;
        if (!ids.length) this.livePicks.only(main);
        else if (!ids.includes(main)) this.liveId = ids[ids.length - 1];
        this.refreshLive();
      },
      remove: () => this.removeLive(),
    });
    const { middle, view, groupPick } = controls;
    $('#live-strip').append(
      el('div.live-options', {}, el('div', {}, middle), el('div', {}, view, groupPick)),
      controls.cards
    );
    controls.middle.title =
      'What the middle shows: the composition, as in Scenes, or the live source you are making';
    controls.view.title = 'The preview: one picture, four cells, or across the screens of your wall';
    controls.groupPick.title = 'Which live sources the row shows';
    this.slideCards(controls.cards);
    $('#sources').append(controls.list, el('div.buttons', {}, controls.make, controls.copy, controls.remove));
    // (the left panel and the gallery stand in for these here)
    const { pickRow, binRow } = this.liveUi;
    for (const row of [pickRow, binRow]) row.classList.add('not-in-live');
    $('#send').append(
      controls.state,
      this.row('Put it in', controls.where),
      controls.grid,
      controls.wallNote,
      el('div.buttons', {}, controls.send),
      (controls.editButtons = el('div.buttons', {}, controls.asNew, controls.undo)),
      (controls.goButtons = el('div.buttons', {}, controls.go))
    );
    new ResizeObserver(() => this.wakeLive()).observe($('#live-stage'));
    for (const name of ['clock', 'sound', 'project', 'wall']) Bus.on(name, () => this.wakeLive());
    Bus.on('livefont', () => {
      for (const card of stage.cards.values())
        if (card.group === 'interface' && !card.kept && !card.ready) card.drawn = false;
      this.wakeLive();
    });
    Bus.on('livegl', () => this.wakeLive()); // (what the gallery has drawn stays)
    document.addEventListener('visibilitychange', () => this.wakeLive());
    document.body.classList.toggle('live-composition', stage.middle === 'composition');
    this.refreshLiveView();
  },

  keepLive() {
    const { view, group, middle } = this.liveStage;
    Chrome.state.live = { view, group, middle };
    Chrome.save();
  },

  /* What the middle shows. Only this window changes, never the composition or the render. */
  showMiddle(value) {
    const stage = this.liveStage;
    if (stage.middle === value) return;
    stage.middle = value;
    this.keepLive();
    document.body.classList.toggle('live-composition', value === 'composition');
    Preview.dirty = true;
    this.moveTransport(true); // (the sound's bars go by what is on screen)
    this.refreshLiveView();
    this.refreshFps();
  },

  /* is the live preview on screen? */
  liveShown() {
    return this.view === 'sources' && this.liveStage.middle === 'live';
  },

  /* the live preview's own time while the transport is paused, or null: what is on screen goes by the Clock */
  liveClock() {
    return this.liveShown() && !Clock.playing && !Exporter.running ? this.liveStage.time : null;
  },

  /* `project` as the live preview hears it: a track that is paused is no sound at all */
  liveHears(project) {
    if (this.liveClock() === null || Sound.liveOn() || Sound.input(project) !== 'file') return project;
    return { ...project, audio: { ...project.audio, on: false } };
  },

  /* The gallery goes sideways with the wheel, or dragged (and a drag isn't a pick). */
  slideCards(cards) {
    let drag = null;
    cards.addEventListener(
      'wheel',
      (event) => {
        if (event.ctrlKey) return;
        event.preventDefault();
        const by = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        cards.scrollLeft += by * (event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? cards.clientWidth : 1);
      },
      { passive: false }
    );
    cards.addEventListener('dragstart', (event) => event.preventDefault()); // (its pictures aren't for dragging out)
    cards.addEventListener('pointerdown', (event) => {
      if (event.button === 0) drag = { x: event.clientX, from: cards.scrollLeft, moved: false };
    });
    window.addEventListener('pointermove', (event) => {
      if (!drag) return;
      const by = event.clientX - drag.x;
      if (Math.abs(by) > 4) drag.moved = true;
      if (drag.moved) cards.scrollLeft = drag.from - by;
    });
    window.addEventListener('pointerup', () => {
      const ended = drag;
      drag = null;
      if (!ended || !ended.moved) return;
      const stop = (event) => event.stopPropagation();
      cards.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => cards.removeEventListener('click', stop, true));
    });
    window.addEventListener('pointercancel', () => (drag = null));
  },

  /* the ready-made look the picked source came from: it keeps the look's name, or that with a number */
  lookOf(gen) {
    const stem = gen && gen.name.replace(/ \d+$/, '');
    const found = Object.entries(GEN_LOOKS).find(([, [label]]) => label === stem);
    return found ? found[0] : null;
  },

  /* scroll the gallery to the lit look */
  lookInView() {
    const { cards } = this.liveViewUi;
    const node = cards.querySelector('.live-card.on:not([hidden])');
    if (!node || !cards.clientWidth) return;
    const [box, rect] = [cards.getBoundingClientRect(), node.getBoundingClientRect()];
    if (rect.left < box.left || rect.right > box.right)
      cards.scrollLeft += rect.left + rect.width / 2 - box.left - box.width / 2;
  },

  /* The Live sources section is one of the Global group's; in the Live view it stands alone in the right panel. */
  moveLiveSection(alone) {
    const section = $('section[data-key="live"]');
    if (alone) $('#right').prepend(section);
    else if (section.parentNode === $('#right')) {
      $('section[data-key="swaps"]').before(section);
      section.hidden = false;
    }
  },

  /* the view was opened or left */
  enterLiveView() {
    this.refreshLive();
    if (this.view === 'sources') this.lookInView(); // (a hidden box forgets how far it was scrolled)
  },

  /* ── making, sending ── */

  /* Start from a ready-made look: a new draft, or the one on screen if nothing has been changed in it yet. */
  startLive(key) {
    const now = this.liveGen();
    const plain = ({ seed, ...gen }) => JSON.stringify(gen);
    const untouched = now && now.draft === true && this.liveFresh === plain(now);
    const gen = untouched ? now : { ...Generators.defaults(), id: uid('g'), draft: true };
    if (!untouched) Project.data.generators.push(gen);
    const [label, look] = GEN_LOOKS[key];
    Object.assign(gen, Generators.defaults(), { id: gen.id, draft: true }, GEN_LOOK_BASE, look);
    gen.name = this.liveName(label, gen);
    this.liveId = gen.id;
    this.liveFresh = plain(gen);
    Project.changed('generators', { apart: true });
    this.showMiddle('live');
  },

  /* `label`, or with a number when another one has it */
  liveName(label, but = null) {
    const taken = new Set(Project.data.generators.filter((gen) => gen !== but).map((gen) => gen.name));
    const stem = label.replace(/ \d+$/, '');
    let name = label;
    for (let n = 2; taken.has(name); n++) name = `${stem} ${n}`;
    return name;
  },

  /* The recipes the list's buttons are for: the picked ones (a changed copy for the one it's of), or the one shown. */
  livePicked() {
    const list = Project.data.generators;
    const shown = this.liveGen();
    if (!shown || this.view !== 'sources') return shown ? [shown] : [];
    const { ids } = this.livePicks;
    const gens = ids.map((id) => list.find((gen) => gen.draft === id) || list.find((gen) => gen.id === id));
    return gens.includes(shown) ? gens.filter(Boolean) : [shown];
  },

  /* Pick those in the list; the one that was shown stays the one shown, or else the last */
  pickLive(ids, shown = ids[ids.length - 1]) {
    Object.assign(this.livePicks, { ids, anchor: shown });
    this.liveId = shown;
  },

  copyLive() {
    const gens = this.livePicked();
    if (!gens.length) return;
    const ids = gens.map((gen) => {
      const copy = {
        ...JSON.parse(JSON.stringify(gen)),
        id: uid('g'),
        draft: true,
        name: this.liveName(gen.name),
      };
      Project.data.generators.push(copy);
      return copy.id;
    });
    this.pickLive(ids, ids[gens.indexOf(this.liveGen())]);
    Project.changed('generators', { apart: true });
  },

  /* the changes to one that is in Scenes, gone */
  dropLiveEdit() {
    const gone = this.livePicked().filter((gen) => typeof gen.draft === 'string');
    if (!gone.length) return;
    const shown = this.liveGen();
    this.liveId = typeof shown.draft === 'string' ? shown.draft : shown.id;
    Project.data.generators = Project.data.generators.filter((one) => !gone.includes(one));
    Project.changed('generators', { apart: true });
  },

  /* Send the picked ones to Scenes, and into `where`: 'list' (only the sources), 'cells' (those picked), 'all',
     'wall', or 'bin:<id>'. `asNew`: a changed copy becomes a source of its own.
     Several go over the cells in turn; only one can go over the wall. One undo step. → the shown one's id */
  sendLive(where = 'list', asNew = false) {
    const project = Project.data;
    const shown = this.liveGen();
    if (!shown) return null;
    const send = (gen) => {
      const of = typeof gen.draft === 'string' ? Generators.find(project, gen.draft) : null;
      if (of && !asNew) {
        const { id, draft, ...settings } = gen;
        Object.assign(of, settings);
        project.generators = project.generators.filter((one) => one !== gen);
        return of;
      }
      if (of) gen.name = this.liveName(gen.name, gen);
      delete gen.draft;
      return gen;
    };
    // (Save as a new one leaves those that haven't changed alone)
    const picked = this.livePicked().filter((gen) => !asNew || typeof gen.draft === 'string');
    if (!picked.length) return null;
    const at = Math.max(0, picked.indexOf(shown));
    const gens = picked.map(send);
    const ids = gens.map((gen) => gen.id);
    this.pickLive(ids, ids[at]);
    const source = (n) => ({ kind: 'gen', id: ids[n % ids.length] });
    const { cells } = project;
    if (where === 'cells')
      [...Preview.selected].sort((x, y) => x - y).forEach((index, n) => (cells[index].source = source(n)));
    if (where === 'all') cells.forEach((cell, n) => (cell.source = source(n)));
    if (where === 'wall') this.liveOnWall(gens[at], source(at));
    const bin = where.startsWith('bin:') && Media.bin(where.slice(4));
    if (bin) bin.clipIds.push(...ids.filter((id) => !bin.clipIds.includes(id)));
    this.liveViewUi.where.value = 'list';
    Project.changed('bins', { apart: true }); // (what the folders and pickers list changes too)
    return ids[at];
  },

  /* the wall's screens that a cell feeds */
  liveScreens() {
    const { wall, cells } = Project.data;
    return ((wall && wall.screens) || []).filter((s) => s.w > 0 && s.h > 0 && cells[s.cell]);
  },

  /* One picture over every screen: their cells in one matrix group, its first cell playing it. While clips are tagged
     as wall clips a group only shows one picture for those (Matrix.wallMode), so there it plays from a wall folder. */
  liveOnWall(gen, source) {
    const project = Project.data;
    const indices = this.liveScreens()
      .map((screen) => screen.cell)
      .sort((a, b) => a - b);
    if (!indices.length) return;
    const { cells } = project;
    const group = indices.map((i) => cells[i].matrix).find(Boolean) || MATRIX_GROUPS[0];
    for (const cell of cells) if (cell.matrix === group) cell.matrix = '';
    for (const i of indices) cells[i].matrix = group;
    const lead = cells[indices[0]];
    if (Matrix.wallMode(project)) {
      const bin = { id: uid('b'), name: `${gen.name} (wall)`, clipIds: [gen.id], wall: true };
      project.bins.push(bin);
      lead.source = { kind: 'bin', id: bin.id };
    } else lead.source = source;
  },

  /* where a sent one plays: { cells: numbers, bins: names } */
  liveUses(gen) {
    const { cells, bins } = Project.data;
    const plays = (cell) => cell.source && cell.source.kind === 'gen' && cell.source.id === gen.id;
    return {
      cells: cells.flatMap((cell, index) => (plays(cell) ? [index + 1] : [])),
      bins: bins.filter((bin) => bin.clipIds.includes(gen.id)).map((bin) => bin.name),
    };
  },

  /* ── the panels ── */

  /* The list: a changed copy stands in for the one it's of. */
  listLive(shownId) {
    const { list } = this.liveViewUi;
    const all = Project.data.generators;
    const marks = { draft: 'Draft', edited: 'Edited', sent: 'In Scenes' };
    const rows = all
      .filter((one) => typeof one.draft !== 'string' || !Generators.find(Project.data, one.draft))
      .map((one) => {
        const copy = all.find((other) => other.draft === one.id);
        return [one.id, (copy || one).name, copy ? 'edited' : one.draft ? 'draft' : 'sent'];
      });
    const { main } = this.livePicks;
    if (this.whenChanged('live-list', rows)) {
      const { scrollTop } = list;
      const make = ([id, name, mark]) =>
        this.livePicks.row(
          el(
            `button.live-item.${mark}`,
            {
              type: 'button',
              onclick: () => {
                this.liveId = id;
                this.showMiddle('live');
                this.refreshLive();
                this.wakeLive();
              },
            },
            el('span.live-name', {}, name),
            el('span.live-mark', {}, marks[mark])
          ),
          id
        );
      list.replaceChildren(...rows.map(make));
      list.scrollTop = scrollTop;
    }
    this.livePicks.follow(shownId || '');
    for (const node of list.children) node.classList.toggle('on', node.dataset.pick === shownId);
    const on = shownId !== main && list.querySelector('.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  },

  refreshLiveView(gen = this.liveGen()) {
    const controls = this.liveViewUi;
    if (!controls || this.view !== 'sources') return;
    const stage = this.liveStage;
    const project = Project.data;
    const edited = !!gen && typeof gen.draft === 'string';
    const shownId = gen && (edited ? gen.draft : gen.id);
    this.listLive(shownId);
    const picked = this.livePicked();
    const several = picked.length > 1;
    const drafts = picked.filter((one) => one.draft === true).length;
    const changed = picked.filter((one) => typeof one.draft === 'string').length;
    const news = drafts + changed; // those Scenes doesn't have as they are now
    controls.copy.disabled = controls.remove.disabled = !gen;
    controls.copy.textContent = several ? `Duplicate ${picked.length}` : 'Duplicate';
    controls.remove.title = several
      ? `Delete these ${picked.length} live sources`
      : 'Delete this live source';
    controls.remove.setAttribute('aria-label', controls.remove.title);

    // sending
    const where = controls.where.value || 'list';
    const screens = this.liveScreens();
    const options = [
      ['list', 'Library only'],
      ['cells', 'Picked cells'],
      ['all', 'Every cell'],
      [
        'wall',
        screens.length ? `Whole wall (${plural(screens.length, 'screen')})` : 'Whole wall (none set up)',
      ],
      ...this.binList().map(([bin, depth]) => [
        `bin:${bin.id}`,
        `${'\u00a0\u00a0'.repeat(depth)}▦ ${bin.name}`,
      ]),
    ];
    controls.where.textContent = '';
    controls.where.append(...options.map(([value, label]) => el('option', { value }, label)));
    for (const option of controls.where.options)
      if (option.value === 'wall') option.disabled = !screens.length || several; // (one picture)
    const there = options.some(([value]) => value === where) && !(where === 'wall' && several);
    controls.where.value = there ? where : 'list';
    const to = controls.where.value;
    const uses =
      gen && !gen.draft ? this.liveUses(gen) : gen && edited ? this.liveUses({ id: gen.draft }) : null;
    const places = uses
      ? [
          uses.cells.length ? `${uses.cells.length > 1 ? 'cells' : 'cell'} ${uses.cells.join(', ')}` : '',
          ...uses.bins.map((name) => `▦ ${name}`),
        ].filter(Boolean)
      : [];
    const playing = places.length ? `Playing in ${places.join(', ')}.` : 'No cell plays it yet.';
    const kinds = [
      drafts && plural(drafts, 'draft'),
      changed && `${changed} edited`,
      picked.length > news && `${picked.length - news} in Scenes`,
    ].filter(Boolean);
    controls.state.textContent = !gen
      ? 'Nothing to send yet.'
      : several
        ? `${picked.length} picked: ${kinds.join(', ')}. The right panel changes ${gen.name}.`
        : drafts
          ? 'A draft: only here until you send it.'
          : changed
            ? `Changed since you sent it. Scenes still play it as it was. ${playing}`
            : `In Scenes. ${playing}`;
    const count = several ? `${news} ` : '';
    controls.send.textContent =
      gen && !news
        ? to === 'list'
          ? 'Already in Scenes'
          : several
            ? 'Put them there'
            : 'Put it there'
        : changed && !drafts
          ? `Update ${count}in Scenes`
          : `Send ${count}to Scenes`;
    controls.send.disabled = !gen || (!news && to === 'list');
    controls.editButtons.hidden = !changed;
    controls.asNew.textContent = changed > 1 ? `Save ${changed} as new` : 'Save as a new one';
    controls.goButtons.hidden = !gen || !(changed || picked.length > news);
    controls.wallNote.hidden = to !== 'wall';
    controls.wallNote.textContent = 'One picture across all of them, as a video matrix group.';

    // the little grid: which cells
    controls.grid.hidden = to !== 'cells';
    if (to === 'cells') {
      const { rects } = Preview.layout;
      const { width, height } = project;
      controls.grid.style.aspectRatio = `${width} / ${height}`;
      controls.grid.textContent = '';
      controls.grid.append(
        ...rects.flatMap((rect, index) => {
          if (!rect) return [];
          const node = el(
            'button',
            { type: 'button', onclick: () => Preview.select(index, true) },
            String(index + 1)
          );
          node.classList.toggle('on', Preview.selected.has(index));
          node.classList.toggle('plays', !!uses && uses.cells.includes(index + 1));
          const share = {
            left: rect.x / width,
            top: rect.y / height,
            width: rect.w / width,
            height: rect.h / height,
          };
          for (const [side, value] of Object.entries(share)) node.style[side] = `${value * 100}%`;
          return [node];
        })
      );
    }

    // the stage's own controls
    if (stage.view === 'wall' && !screens.length) stage.view = 'one';
    controls.view.show(stage.view);
    const composition = stage.middle === 'composition';
    controls.middle.show(stage.middle);
    for (const button of controls.view.children) button.disabled = composition; // (they're about the live preview)
    if (!screens.length) controls.view.querySelector('[data-value="wall"]').disabled = true;
    this.liveSays();
    // the look the picked source came from is lit; picking another source goes to its group
    const look = this.lookOf(gen);
    const moved = look !== stage.look;
    stage.look = look;
    if (moved && look) stage.group = stage.cards.get(look).group;
    controls.groupPick.value = stage.group;
    for (const [key, card] of stage.cards) {
      card.node.hidden = card.group !== stage.group;
      card.node.classList.toggle('on', key === look);
    }
    if (moved) this.lookInView();
    this.tendCards();
    this.wakeLive();
  },

  /* ── the preview ── */

  /* What stands in for the picture while there is none: why, and what to do about it. */
  liveSays() {
    const { note, again } = this.liveViewUi;
    const stage = this.liveStage;
    const gen = this.liveGen();
    const { failed, gl } = Generators;
    const making = performance.now() - Generators.waited < 200;
    const broken = !!gl && !!gen && Generators.broken(gen, Project.data, stage.time);
    const text = failed
      ? "Chrome isn't giving this page the graphics card (WebGL), so live sources can't be drawn. Restart Chrome, and check that “Use graphics acceleration when available” is on in its settings, under System."
      : !gl && (Generators.tries || Generators.lostAt > 0)
        ? 'Waiting for the graphics card…'
        : !gen
          ? 'Pick one below to start.'
          : broken
            ? "This one doesn't run on this graphics card, so it's left out. The others still work."
            : making
              ? 'Getting this one ready…'
              : '';
    if (note.textContent !== text) note.textContent = text;
    note.hidden = !text;
    again.hidden = !failed && !broken;
  },

  /* Once a second: the speed, and Quality Auto, which otherwise only judges the grid's preview. */
  liveJudge(now, moving) {
    const stage = this.liveStage;
    stage.loops++;
    const seconds = (now - stage.since) / 1000;
    if (seconds < 1) return;
    const whole = seconds < 3 && stage.steady; // (not the first after a pause)
    stage.steady = moving;
    if (whole && moving) {
      const [fps, loops] = [stage.frames / seconds, stage.loops / seconds];
      stage.fps = fps;
      if (!stage.waiting && now - Generators.waited > 1000)
        Preview.adapt(now, fps, Math.min(60, Preview.rate()), loops);
    }
    stage.since = now;
    stage.frames = stage.loops = 0;
    Bus.emit('diagnostics');
  },

  /* ask for a frame (the loop goes on by itself while something moves) */
  wakeLive() {
    const stage = this.liveStage;
    stage.dirty = true;
    if (stage.looping || this.view !== 'sources' || document.hidden || Exporter.running) return;
    stage.looping = true;
    requestAnimationFrame((now) => this.liveTick(now));
  },

  /* The gallery's missing pictures (looks changed since the ready-made ones): one now and then, never while the show
     plays, so nothing waits for them. */
  tendCards() {
    const stage = this.liveStage;
    if (stage.cardTimer || this.view !== 'sources') return;
    const next = () => {
      stage.cardTimer = 0;
      if (this.view !== 'sources') return;
      if (!Clock.playing && !document.hidden && !Exporter.running) {
        const live = Cameras.live;
        Cameras.live = true; // (shaders and lands are made in the background)
        try {
          this.drawLiveCards();
        } finally {
          Cameras.live = live;
        }
      }
      if (stage.waiting) stage.cardTimer = setTimeout(next, this.CARD.every);
    };
    stage.cardTimer = setTimeout(next, this.CARD.every);
  },

  liveTick(now) {
    const stage = this.liveStage;
    stage.looping = false;
    if (this.view !== 'sources' || document.hidden || Exporter.running) return;
    const shown = this.liveShown(); // (else only the gallery's pictures are made)
    const moving = shown && (Clock.playing || stage.running);
    const due = now - stage.last >= 1000 / Math.min(60, Preview.rate()) - 4;
    if (due) {
      if (stage.running && shown && !Clock.playing) stage.time += Math.min(0.1, (now - stage.last) / 1000);
      if (Clock.playing) stage.time = Clock.time;
      stage.last = now;
      const quality = Compositor.quality;
      const live = Cameras.live;
      Compositor.quality = Preview.low() ? 'low' : 'high';
      Cameras.live = true; // (shaders compile in the background, and big pictures are worked out smaller)
      try {
        Generators.newFrame();
        stage.dirty = false; // (first: a draw may ask for another)
        const gen = this.liveGen();
        const began = performance.now();
        if (shown) Diagnostics.timed('live', gen, () => this.drawLive());
        if (moving) Diagnostics.frame('live', gen, now, performance.now() - began);
        if (shown) stage.frames++;
      } finally {
        Compositor.quality = quality;
        Cameras.live = live;
      }
    }
    if (shown) this.liveSays();
    if (shown && !Clock.playing) this.moveTransport(); // (the sound's bars and the count)
    this.liveJudge(now, moving);
    // (without the graphics card nothing moves: 'livegl' wakes this when there's one to ask for)
    const making = now - Generators.waited < 1000;
    const early = stage.dirty && !due; // (asked for between two frames: still to be drawn)
    if (early || (Generators.gl && (moving || stage.dirty || making))) {
      stage.looping = true;
      requestAnimationFrame((next) => this.liveTick(next));
    }
  },

  /* What the Live view's picture is of (the output, or the wall's screens), fitted into its place.
     → { W, H, scale, screens, box }, or null while there's no room */
  fitLive() {
    const { canvas } = this.liveViewUi;
    const project = Project.data;
    const area = canvas.parentNode;
    const screens = this.liveStage.view === 'wall' ? this.liveScreens() : [];
    let [W, H] = [project.width, project.height];
    let box = null;
    if (screens.length) {
      const x0 = Math.min(...screens.map((s) => s.x));
      const y0 = Math.min(...screens.map((s) => s.y));
      box = { x: x0, y: y0 };
      box.w = Math.max(...screens.map((s) => s.x + s.w)) - x0;
      box.h = Math.max(...screens.map((s) => s.y + s.h)) - y0;
      const aspect = (box.w * project.wall.aspect) / box.h;
      [W, H] = aspect > 16 / 9 ? [1920, 1920 / aspect] : [1080 * aspect, 1080];
    }
    const fit = Math.min((area.clientWidth - 2) / W, (area.clientHeight - 2) / H);
    if (!(fit > 0)) return null;
    canvas.style.width = `${Math.floor(W * fit)}px`;
    canvas.style.height = `${Math.floor(H * fit)}px`;
    const scale = Math.min(1, fit * (window.devicePixelRatio || 1)) * Preview.size();
    return { W, H, scale, screens, box };
  },

  FADE: 350, // ms

  /* The sound starts or stops: what moves by itself and what follows the beats aren't at the same place, so the picture on
     the canvas is kept, to go over from it. */
  fadeLive(canvas, gen, project) {
    const stage = this.liveStage;
    const was = stage.silent;
    const on = Generators.silent(project);
    stage.silent = { id: gen.id, on };
    if (!stage.running || !was || was.id !== gen.id) stage.fade = null;
    else if (was.on !== on) {
      const kept = new OffscreenCanvas(canvas.width, canvas.height);
      kept.getContext('2d', { alpha: false }).drawImage(canvas, 0, 0);
      stage.fade = { canvas: kept, from: performance.now() };
    }
  },

  drawLive() {
    const { canvas } = this.liveViewUi;
    const stage = this.liveStage;
    const project = this.liveHears(Project.data);
    const fitted = this.fitLive();
    if (!fitted) return;
    const { W, H, scale, screens, box } = fitted;
    const [cw, ch] = [Math.max(1, Math.round(W * scale)), Math.max(1, Math.round(H * scale))];
    const gen = this.liveGen();
    if (gen) this.fadeLive(canvas, gen, project); // (before it's cleared)
    sizeCanvas(canvas, cw, ch);
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cw, ch);
    if (!gen || !Generators.setup()) return;
    ctx.setTransform(cw / W, 0, 0, ch / H, 0, 0);
    const now = stage.time;
    const paint = (rect, cell) =>
      Generators.paint(ctx, rect, gen, project, now, { t: now, cell, strict: true });
    if (box) {
      GenWeave.over(screens, box, W / H, () => paint({ x: 0, y: 0, w: W, h: H }, null));
      // only the screens show it; a trace of the rest, to see how it runs on behind the bezels
      const rects = screens.map((s) => [
        ((s.x - box.x) / box.w) * W,
        ((s.y - box.y) / box.h) * H,
        (s.w / box.w) * W,
        (s.h / box.h) * H,
      ]);
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      for (const rect of rects) ctx.rect(...rect);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.86)';
      ctx.fill('evenodd');
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 1 / scale;
      for (const rect of rects) ctx.strokeRect(...rect);
    } else if (stage.view === 'cells')
      // four cells side by side, each its own way as far as Cells says (the project's first four; it may have fewer)
      for (let i = 0; i < 4; i++) {
        const rect = { x: ((i % 2) * W) / 2, y: ((i >> 1) * H) / 2, w: W / 2, h: H / 2 };
        paint(rect, project.cells[i] ? project.cells[i].seed : i + 1);
      }
    else paint({ x: 0, y: 0, w: W, h: H }, null);
    if (!stage.fade) return;
    const left = 1 - (performance.now() - stage.fade.from) / this.FADE;
    if (left > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = left;
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(stage.fade.canvas, 0, 0, cw, ch);
      ctx.globalAlpha = 1;
    } else stage.fade = null;
  },

  /* One picture the gallery still lacks. */
  drawLiveCards() {
    const stage = this.liveStage;
    const shown = [...stage.cards].filter(([, card]) => card.group === stage.group);
    let missing = shown.filter(([, card]) => !card.drawn);
    stage.waiting = missing.length > 0;
    if (missing.length && !this.liveKept()) return;
    for (const [, card] of missing) if (card.kept) this.showKept(card);
    missing = missing.filter(([, card]) => !card.kept);
    // (round and round: one whose shader is still being made doesn't hold up the others)
    stage.turn = (stage.turn || 0) + 1;
    if (missing.length) {
      const [key, card] = missing[stage.turn % missing.length];
      card.drawn = this.drawLiveCard(card, Generators.cardTime(card.gen.style));
      if (card.drawn) this.keepCard(key, card);
    }
  },

  /* The pictures this browser kept from last time (LookStore), so the gallery shows without making every look's shader:
     → true once they are read. One is good for as long as the app's version and its recipe are the same. */
  liveKept() {
    const stage = this.liveStage;
    if (!stage.reading) {
      stage.reading = LookStore.all()
        .catch(() => [])
        .then((records) => {
          for (const { key, mark, picture } of records) {
            const card = stage.cards.get(key);
            if (card && mark === this.cardMark(card)) card.kept = picture;
          }
          stage.read = true;
        });
    }
    return !!stage.read;
  },
  /* a ready-made look's recipe as a short number: LOOK_PICTURES has the one its picture was made from */
  lookMark(key) {
    let hash = 0x811c9dc5;
    for (const letter of JSON.stringify([GEN_LOOK_BASE, GEN_LOOKS[key]]))
      hash = Math.imul(hash ^ letter.codePointAt(0), 0x01000193) >>> 0;
    return hash.toString(36);
  },
  cardMark({ gen }) {
    return `${Diagnostics.version()} ${JSON.stringify(gen)}`;
  },
  async showKept(card) {
    if (card.showing) return;
    card.showing = true;
    try {
      const picture = await createImageBitmap(card.kept);
      const ctx = card.canvas.getContext('2d', { alpha: false });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.drawImage(picture, 0, 0);
      picture.close();
      card.drawn = true;
    } catch {
      card.kept = null; // (unreadable: drawn again)
    }
    card.showing = false;
  },
  keepCard(key, card) {
    if ([GenScreens.font, GenMaps.font].includes('failed')) return; // (in a stand-in typeface)
    const mark = this.cardMark(card);
    card.canvas.toBlob((picture) => {
      if (picture) LookStore.put({ key, mark, picture }).catch(() => {}); // (storage full: drawn again next time)
    });
  },

  /* → drawn (false: its shader, land or typeface isn't there yet) */
  drawLiveCard({ canvas, gen }, time) {
    if (!Generators.setup()) return false;
    if (!Generators.ready(gen, Project.data, time)) return false;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.setTransform(canvas.width / 640, 0, 0, canvas.height / 360, 0, 0);
    ctx.globalAlpha = 1;
    Generators.paint(ctx, { x: 0, y: 0, w: 640, h: 360 }, gen, Project.data, time, { t: time, test: true });
    return true;
  },
});
