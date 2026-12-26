/* panels/wall.js: the Wall section (left panel) and the wall editor over the preview: a photo of the monitor
 * stack, straightened, with a box for each monitor's screen, its label and the cell that feeds it; saved walls.
 *
 * Adds to UI: buildWall, buildWallEditor, refreshWall, wallScreenRow, removeScreens, refreshWallSetups, removeSetups, loadWallPhoto, detectWall,
 *             squareUpWall, layOutWall, wallHint, openWallEditor, closeWallEditor, setWallMode, drawWallEditor,
 *             wallBoxCorners, wallPointer, numberWallScreens, clearWall, saveWallSetup
 *
 * The wall is Project.data.wall (Wall, wall.js); its photo and the saved walls are kept in this browser
 * (WallSetups). The editor draws on its own canvas over the preview while it's open. A drag edits the project
 * directly and ends in one Project.changed('wall') step.
 */
'use strict';

UI.SECTION_INFO.wall =
  "Map your monitor wall from a photo, so each cell lands on the screen it feeds.\n\nPhoto… loads a picture of the monitor stack, with every screen lit (white or any bright picture). The app squares the photo up and boxes every screen it finds, numbered in reading order; Detect does it again. Then refine by hand: Edit wall opens the editor over the composition; Done, or Edit wall again, closes it. Corners: drag the four corners onto the outer corners of the wall; the photo is straightened to them (Square up finds them from the screens). Screens: drag on the photo to draw a box over each screen's visible picture (the glass, not the bezel); drag a box to move it, its corners to resize it.\n\nEach screen has a label and the cell whose signal feeds that monitor. Number numbers the screens in reading order and gives screen N cell N. Turn: how far the monitor is turned clockwise.\n\nShape: the wall's width ÷ height, guessed from the corners. If the wall is 240 cm × 135 cm, type 1.78.\n\nWall view (▦ Wall under the preview, or W) shows each cell on its screen in the photo. The render is unchanged: it stays the grid signal, one cell per monitor.\n\nSave wall keeps the wall (with a thumbnail) in this browser, to load into any project. The photo stays in this browser too, not in the project file.\n\nCtrl + click picks one more screen in the list, Shift + click a run: Turn and × on one of them then do all. Saved walls pick the same way, for ×.";

Object.assign(UI, {
  buildWall() {
    const file = el('input', {
      type: 'file',
      accept: 'image/*',
      hidden: true,
      onchange: (event) => {
        const picked = event.target.files[0];
        event.target.value = '';
        if (picked) this.loadWallPhoto(picked);
      },
    });
    const aspect = this.number({ min: 0.1, max: 20, step: 0.01 }, (value) => {
      if (!(value >= 0.1 && value <= 20)) return this.refreshWall();
      Project.data.wall.aspect = value;
      Project.changed('wall');
    });
    const controls = (this.wallUi = {
      file,
      aspect,
      note: el('div.note'),
      screens: el('div.scene-list.wall-screens'),
      setups: el('div.scene-list'),
      number: this.button('Number', () => this.numberWallScreens(), '.small'),
      clear: this.button('Clear', () => this.clearWall(), '.small.quiet.reset'),
      plan: this.select(
        Object.entries(Wall.PLANS).map(([name, [label]]) => [name, label]),
        (name) => {
          const { fourThree, gapX = 4, gapY = 7 } = Wall.PLANS[name][2] || {};
          if (fourThree) controls.planTurn.show('43');
          controls.gapX.value = gapX;
          controls.gapY.value = gapY;
        }
      ),
      gapX: this.number({ min: 0, max: Wall.MOST_GAP, step: 1, value: 4 }, () => {}),
      gapY: this.number({ min: 0, max: Wall.MOST_GAP, step: 1, value: 7 }, () => {}),
      planTurn: this.toggles(
        [
          ['wide', 'Wide'],
          ['tall', 'Tall'],
          ['43', '4:3'],
        ],
        () => {}
      ),
    });
    this.wallPicks = new Picks(controls.screens, {
      remove: (ids) => this.removeScreens(ids),
      changed: () => this.drawWallEditor(),
    });
    this.setupPicks = new Picks(controls.setups, { remove: (keys) => this.removeSetups(keys) });
    $('#wall').append(
      el(
        'div.buttons',
        {},
        file,
        this.button('Photo…', () => file.click()),
        (controls.detect = this.button('Detect', () => this.detectWall(), '.primary')),
        (controls.edit = this.button('Edit wall', () =>
          this.wallEdit.box.hidden ? this.openWallEditor() : this.closeWallEditor()
        )),
        controls.number,
        controls.clear
      ),
      controls.note,
      this.row('Shape', aspect, el('span.unit', {}, 'W÷H')),
      this.row(
        'Plan',
        controls.plan,
        this.info(
          "No photo? Lay out puts the screens down in a plan instead: monitors in rows and columns with even gaps between them (Gaps), numbered in reading order (screen N, cell N). Wide: 16:9 monitors as usual; Tall: turned on their side (Turn 90°); 4:3: 4:3 monitors fed a 16:9 signal, for 16:9→4:3 mode (the matrix stretches each screen's part across its cell and the monitor squeezes it back, so a Wall outline card made after Lay out fits the glass).\n\nCross: five high, with one monitor each side of the second from the top: seven screens, cells 1 to 7 of a 3 × 3 grid. The grid grows if it has fewer cells than screens.\n\nThen put the cells in one video matrix group (select them, Cell → Video matrix) and give the group's first cell a Wall outline card (Library → Generate) or any clip: it is cut up across the screens."
        )
      ),
      this.toggleRow('Monitors', controls.planTurn),
      this.row(
        'Gaps',
        controls.gapX,
        el('span.unit', {}, '%'),
        el('span.times', {}, '×'),
        controls.gapY,
        el('span.unit', {}, '%'),
        this.info(
          "The room between two monitors' pictures, bezels included: across (in % of a picture's width), then down (in % of its height). Measure from glass to glass. Lay out uses them.\n\nCross of 7 TVs has those of a rack of old TVs: 45 across, 98 down."
        )
      ),
      el(
        'div.buttons',
        {},
        this.button('Lay out', () => this.layOutWall())
      ),
      controls.screens,
      el('div.subhead', {}, 'Saved walls'),
      controls.setups,
      el(
        'div.buttons',
        {},
        this.button('Save wall', () => this.saveWallSetup())
      )
    );
    controls.planTurn.show('wide');
    this.buildWallEditor();
    Bus.on('wall', () => {
      this.refreshWall();
      this.drawWallEditor();
    });
    Bus.on('wall-setups', () => this.refreshWallSetups());
    Wall.loadSetups();
    this.refreshWall();
  },

  /* The editor over the preview: its tools, the canvas and a hint line. */
  buildWallEditor() {
    const box = $('#wall-editor');
    const canvas = $('#wall-canvas');
    this.wallEdit = { mode: 'screens', selected: null, drag: null, area: null, box, canvas };
    const tools = (this.wallEdit.tools = {
      screens: this.button('Screens', () => this.setWallMode('screens'), '.small'),
      corners: this.button('Corners', () => this.setWallMode('corners'), '.small'),
      squareUp: this.button('Square up', () => this.squareUpWall(), '.small'),
      detect: this.button('Find screens', () => this.detectWall(false), '.small'),
    });
    tools.squareUp.title =
      "Straighten the photo automatically, so the stack's edges run straight across and down";
    tools.detect.title = 'Find the lit screens in the photo and box each one (replaces the boxes)';
    box.querySelector('.wall-tools').append(
      el('span.wall-title', {}, 'WALL'),
      tools.screens,
      tools.corners,
      el('span.wall-sep'),
      tools.squareUp,
      tools.detect,
      this.button('Number', () => this.numberWallScreens(), '.small'),
      el('span.wall-gap'),
      this.button('Done', () => this.closeWallEditor(), '.small.primary')
    );
    canvas.addEventListener('pointerdown', (event) => this.wallPointer('down', event));
    canvas.addEventListener('pointermove', (event) => this.wallPointer('move', event));
    canvas.addEventListener('pointerup', (event) => this.wallPointer('up', event));
    canvas.addEventListener('pointercancel', (event) => this.wallPointer('up', event));
    new ResizeObserver(() => this.drawWallEditor()).observe(canvas);
  },

  refreshWall() {
    const wall = Project.data.wall;
    const controls = this.wallUi;
    if (!controls) return;
    if (document.activeElement !== controls.aspect) controls.aspect.value = wall.aspect.toFixed(2);
    const state = Wall.photoState(wall);
    const photo = {
      none: 'No photo',
      loading: 'Reading the photo…',
      missing: `${wall.photoName || 'The photo'} isn't kept in this browser`,
      ready: wall.photoName,
    }[state];
    const cells = Project.data.cells.length;
    const fed = new Set(Wall.fed(wall, cells).map((s) => s.cell)).size;
    controls.note.textContent = `${photo} · ${plural(wall.screens.length, 'screen')}${
      wall.screens.length ? ` · ${fed} of ${plural(cells, 'cell')} on screens` : ''
    }`;
    controls.number.disabled = !wall.screens.length;
    controls.detect.disabled = state !== 'ready';
    controls.clear.disabled = !wall.screens.length && !wall.photo;
    controls.screens.textContent = '';
    // in label order (numbers as numbers); the boxes keep the order they were drawn in
    const order = new Intl.Collator(undefined, { numeric: true });
    const rows = [...wall.screens].sort((a, b) => order.compare(a.label, b.label));
    controls.screens.append(...rows.map((screen) => this.wallScreenRow(screen, cells)));
    this.wallPicks.follow(this.wallEdit.selected || '');
    this.refreshWallSetups();
  },

  /* A screen: its label, the cell that feeds it, how the monitor is turned, ×. Clicking it selects it. On one of several
     picked ones (Ctrl / Shift + click), the turn and × go for all of them. */
  wallScreenRow(screen, cellCount) {
    const edit = (change) => {
      change();
      Project.changed('wall');
    };
    const options = [['-1', '–']];
    for (let i = 0; i < Math.max(cellCount, screen.cell + 1); i++)
      options.push([String(i), i < cellCount ? `Cell ${i + 1}` : `Cell ${i + 1} (off grid)`]);
    const cell = this.select(options, (value) => edit(() => (screen.cell = Number(value))));
    cell.value = String(screen.cell);
    cell.title = 'The cell whose signal feeds this monitor';
    const turn = this.select(
      Wall.ROTATIONS.map((r) => [String(r), `${r}°`]),
      (value) =>
        edit(() => {
          const ids = this.wallPicks.on(screen.id);
          for (const one of Project.data.wall.screens) if (ids.includes(one.id)) one.rotate = Number(value);
        })
    );
    turn.value = String(screen.rotate);
    turn.title = 'How far the monitor is turned clockwise';
    const label = el('input.wall-label', {
      type: 'text',
      value: screen.label,
      spellcheck: false,
      maxLength: 8,
      title: 'Label',
      onchange: (event) => edit(() => (screen.label = event.target.value.trim())),
    });
    const row = el(
      'div.scene-row',
      {
        onclick: () => {
          this.wallEdit.selected = screen.id;
          this.refreshWall();
          this.drawWallEditor();
        },
      },
      label,
      cell,
      turn,
      this.button('×', () => this.removeScreens(this.wallPicks.on(screen.id)), '.small.quiet')
    );
    row.classList.toggle('selected', this.wallEdit.selected === screen.id);
    return this.wallPicks.row(row, screen.id);
  },

  removeScreens(ids) {
    const { wall } = Project.data;
    wall.screens = wall.screens.filter((screen) => !ids.includes(screen.id));
    Project.changed('wall', { apart: true });
  },

  refreshWallSetups() {
    const list = this.wallUi.setups;
    list.textContent = '';
    for (const setup of Wall.setups) {
      const name = el('input', {
        type: 'text',
        value: setup.name,
        spellcheck: false,
        maxLength: 40,
        onchange: (event) => Wall.renameSetup(setup, event.target.value.trim() || setup.name),
      });
      const load = () => {
        Project.data.wall = Wall.normalise(structuredClone(setup.wall));
        this.wallEdit.selected = null;
        Project.changed('wall', { apart: true });
      };
      const update = async () => {
        await Wall.saveSetup(Project.data.wall, setup.name, setup);
      };
      const row = el(
        'div.wall-setup',
        {},
        el('img.wall-thumb', { src: setup.thumb, alt: '' }),
        el(
          'div.wall-setup-side',
          {},
          name,
          el(
            'div.buttons',
            {},
            this.button('Load', load, '.small'),
            this.button('Update', update, '.small'),
            this.button('×', () => this.removeSetups(this.setupPicks.on(setup.key)), '.small.quiet')
          )
        )
      );
      list.append(this.setupPicks.row(row, setup.key));
    }
    this.setupPicks.show();
    if (!Wall.setups.length) list.append(el('div.note', {}, 'No saved walls yet.'));
  },

  async removeSetups(keys) {
    const setups = Wall.setups.filter((setup) => keys.includes(setup.key));
    if (!setups.length) return;
    const what = setups.length === 1 ? `the saved wall "${setups[0].name}"` : `${setups.length} saved walls`;
    if (!confirm(`Delete ${what}?`)) return;
    for (const setup of setups) await Wall.removeSetup(setup, Project.data);
  },

  /* A photo of the wall: kept in this browser and put on the wall (the old one stays kept, for Undo and saved
     walls). The corners start over; the screens stay. */
  async loadWallPhoto(file) {
    const wall = Project.data.wall;
    try {
      await Wall.addPhoto(wall, file);
    } catch (error) {
      alert(`Couldn't read the photo: ${errorText(error)}`);
      return;
    }
    Project.changed('wall', { apart: true });
    if (wall.screens.length) this.openWallEditor('screens');
    else this.detectWall(); // one go: squared up, screens boxed and numbered (Undo, or refine by hand)
  },

  /* Detect: square the photo up and box every lit screen, numbered (`straighten` false: the photo as it is now
     squared, only the screens). The grid grows to one cell per screen if it has fewer. One undo step. */
  detectWall(straighten = true) {
    const project = Project.data;
    const wall = project.wall;
    if (!Wall.photo(wall) || Exporter.running) return;
    const before = { corners: wall.corners, aspect: wall.aspect };
    const found = Wall.detect(wall, project.cells.length, { straighten });
    if (!found) {
      Object.assign(wall, before);
      this.openWallEditor(straighten ? 'corners' : 'screens');
      this.wallHint(
        'No screens found. Photograph the wall with every screen lit (white or a bright picture), or draw them by hand.'
      );
      return;
    }
    let grew = '';
    if (found > project.cells.length) {
      project.cols = Math.ceil(Math.sqrt(found));
      project.rows = Math.ceil(found / project.cols);
      Project.resizeCells(project);
      Wall.number(wall, project.cells.length);
      grew = ` The grid is now ${project.cols}×${project.rows}, one cell per screen.`;
    }
    this.wallEdit.selected = null;
    Project.changed('wall', { apart: true });
    this.openWallEditor('screens');
    this.wallHint(
      `Found ${plural(found, 'screen')}, numbered in reading order.${grew} Drag a box or its corners to fit the glass; draw any that were missed. Undo takes it all back.`
    );
  },

  /* Square up on its own: straighten the photo from the stack's straight edges (the boxes stay where they are on
     the wall, so square up before drawing them). */
  squareUpWall() {
    const wall = Project.data.wall;
    const photo = Wall.photo(wall);
    if (!photo) return;
    const corners = Wall.squareUpPhoto(photo);
    if (!corners) {
      this.wallHint('Not enough straight edges found to square up from: drag the four corners instead.');
      return;
    }
    wall.corners = corners;
    wall.aspect = Wall.quadAspect(corners, photo.width, photo.height);
    Project.changed('wall', { apart: true });
    this.setWallMode('corners');
    this.wallHint(
      'Squared up from the straight edges of the stack. Drag a corner to adjust; Screens shows the straightened photo.'
    );
  },

  /* A line in the editor's hint bar until the mode changes. */
  wallHint(text) {
    this.wallEdit.box.querySelector('.wall-hint').textContent = text;
  },

  openWallEditor(mode = this.wallEdit.mode) {
    if (Exporter.running) return;
    this.wallEdit.box.hidden = false;
    document.body.classList.add('wall-editing');
    this.wallUi.edit.classList.add('on');
    this.setWallMode(mode);
  },

  closeWallEditor() {
    this.wallEdit.box.hidden = true;
    this.wallEdit.drag = null;
    document.body.classList.remove('wall-editing');
    this.wallUi.edit.classList.remove('on');
    Preview.dirty = true; // it was covered
  },

  /* 'screens' (draw and move the screen boxes) or 'corners' (straighten the photo: needs one). */
  setWallMode(mode) {
    const edit = this.wallEdit;
    const photo = !!Wall.photo(Project.data.wall);
    if (mode === 'corners' && !photo) mode = 'screens';
    edit.mode = mode;
    edit.tools.screens.classList.toggle('on', mode === 'screens');
    edit.tools.corners.classList.toggle('on', mode === 'corners');
    edit.tools.corners.disabled = !photo;
    edit.tools.squareUp.disabled = !photo;
    edit.tools.detect.disabled = !photo;
    edit.box.querySelector('.wall-hint').textContent =
      mode === 'corners'
        ? 'Drag the four corners onto the outer corners of the wall. Straighten before drawing screens: the screens move with it.'
        : 'Drag on the photo to draw a screen (its visible picture only). Drag a screen to move it, the corners of the selected one to resize.';
    this.drawWallEditor();
  },

  /* The editor's canvas: in Corners, the photo as taken with the four corners; in Screens, the straightened
     photo (or a blank wall) with every screen, its label and cell. */
  drawWallEditor() {
    const edit = this.wallEdit;
    if (!edit || edit.box.hidden) return;
    const canvas = edit.canvas;
    const ratio = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (!cssW || !cssH) return;
    sizeCanvas(canvas, Math.round(cssW * ratio), Math.round(cssH * ratio));
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cssW, cssH);
    const fg = getComputedStyle(document.documentElement).getPropertyValue('--fg').trim() || '#e6ece8';
    const wall = Project.data.wall;
    const view = { x: 0, y: 0, w: cssW, h: cssH };
    const handle = (x, y) => {
      ctx.fillStyle = '#000';
      ctx.fillRect(x - 5, y - 5, 10, 10);
      ctx.strokeStyle = fg;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - 5, y - 5, 10, 10);
    };

    if (edit.mode === 'corners') {
      const photo = Wall.photo(wall);
      if (!photo) return;
      const area = (edit.area = Wall.fit(photo.width / photo.height, view, 24));
      ctx.drawImage(photo, area.x, area.y, area.w, area.h);
      const points = (wall.corners || this.WALL_FULL).map(([x, y]) => [
        area.x + x * area.w,
        area.y + y * area.h,
      ]);
      ctx.strokeStyle = fg;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.stroke();
      for (const [x, y] of points) handle(x, y);
      return;
    }

    const area = (edit.area = Wall.fit(wall.aspect, view, 24));
    const picture = Wall.picture(wall);
    if (picture) ctx.drawImage(picture, area.x, area.y, area.w, area.h);
    else {
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(area.x, area.y, area.w, area.h);
    }
    ctx.strokeStyle = fg;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.strokeRect(area.x - 0.5, area.y - 0.5, area.w + 1, area.h + 1);
    ctx.globalAlpha = 1;
    const size = clamp(Math.min(area.w, area.h) / 22, 10, 26);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const screen of wall.screens) {
      const x = area.x + screen.x * area.w;
      const y = area.y + screen.y * area.h;
      const w = screen.w * area.w;
      const h = screen.h * area.h;
      const selected = screen.id === edit.selected;
      const lit = selected || this.wallPicks.ids.includes(screen.id);
      ctx.fillStyle = fg;
      ctx.globalAlpha = lit ? 0.3 : 0.16;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = fg;
      ctx.lineWidth = lit ? 2 : 1;
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = '#000';
      ctx.font = `bold ${size}px ui-monospace, monospace`;
      const fed = Project.data.cells[screen.cell];
      const cell = fed ? `cell ${screen.cell + 1}${fed.matrix ? ` ▦${fed.matrix}` : ''}` : 'no cell';
      const lines = [screen.label || '·', `${cell}${screen.rotate ? ` ${screen.rotate}°` : ''}`];
      ctx.fillStyle = fg;
      ctx.shadowColor = '#000';
      ctx.shadowBlur = 4;
      ctx.fillText(lines[0], x + w / 2, y + h / 2 - size * 0.45);
      ctx.font = `${Math.round(size * 0.55)}px ui-monospace, monospace`;
      ctx.fillText(lines[1], x + w / 2, y + h / 2 + size * 0.5);
      ctx.shadowBlur = 0;
      if (selected) for (const [cx, cy] of this.wallBoxCorners(x, y, w, h)) handle(cx, cy);
    }
  },

  WALL_FULL: [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],

  /* top left, top right, bottom right, bottom left */
  wallBoxCorners(x, y, w, h) {
    return [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
  },

  /* Pointer on the editor's canvas ('down', 'move', 'up'): drag a corner (Corners); draw, move or resize a
     screen (Screens). */
  wallPointer(type, event) {
    const edit = this.wallEdit;
    const area = edit.area;
    const canvas = edit.canvas;
    if (!area) return;
    const rect = canvas.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const u = (px - area.x) / area.w;
    const v = (py - area.y) / area.h;
    const wall = Project.data.wall;
    const near = (x, y) => Math.abs(px - x) <= 9 && Math.abs(py - y) <= 9;
    const toArea = ([x, y]) => [area.x + x * area.w, area.y + y * area.h];

    if (type === 'down') {
      if (event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      if (edit.mode === 'corners') {
        const corners = wall.corners || this.WALL_FULL;
        const index = corners.findIndex((point) => near(...toArea(point)));
        if (index >= 0) edit.drag = { kind: 'corner', index, moved: false };
        return;
      }
      const selected = wall.screens.find((s) => s.id === edit.selected);
      if (selected) {
        const corners = this.wallBoxCorners(selected.x, selected.y, selected.w, selected.h);
        const index = corners.findIndex((point) => near(...toArea(point)));
        if (index >= 0) {
          // resize: the opposite corner stays put
          const fixed = corners[(index + 2) % 4];
          edit.drag = { kind: 'resize', screen: selected, fixed, moved: false };
          return;
        }
      }
      const hit = [...wall.screens]
        .reverse()
        .find((s) => u >= s.x && u <= s.x + s.w && v >= s.y && v <= s.y + s.h);
      if (hit) {
        edit.selected = hit.id;
        this.wallPicks.only(hit.id);
        edit.drag = { kind: 'move', screen: hit, from: [u, v], start: [hit.x, hit.y], moved: false };
        this.refreshWall();
      } else {
        edit.selected = null;
        edit.drag = { kind: 'new', from: [clamp(u, 0, 1), clamp(v, 0, 1)], screen: null, moved: false };
        this.refreshWall();
      }
      this.drawWallEditor();
      return;
    }

    const drag = edit.drag;
    if (type === 'move') {
      if (!drag) {
        // the cursor says what a drag would do
        let cursor = 'crosshair';
        if (edit.mode === 'corners') {
          cursor = (wall.corners || this.WALL_FULL).some((p) => near(...toArea(p))) ? 'move' : 'default';
        } else {
          const selected = wall.screens.find((s) => s.id === edit.selected);
          const corners = selected ? this.wallBoxCorners(selected.x, selected.y, selected.w, selected.h) : [];
          if (corners.some((p) => near(...toArea(p)))) cursor = 'nwse-resize';
          else if (wall.screens.some((s) => u >= s.x && u <= s.x + s.w && v >= s.y && v <= s.y + s.h))
            cursor = 'move';
        }
        canvas.style.cursor = cursor;
        return;
      }
      const cu = clamp(u, 0, 1);
      const cv = clamp(v, 0, 1);
      if (drag.kind === 'corner') {
        wall.corners = (wall.corners || this.WALL_FULL).map((point) => [...point]);
        wall.corners[drag.index] = [cu, cv];
        drag.moved = true;
      } else if (drag.kind === 'move') {
        const s = drag.screen;
        s.x = clamp(drag.start[0] + u - drag.from[0], 0, 1 - s.w);
        s.y = clamp(drag.start[1] + v - drag.from[1], 0, 1 - s.h);
        drag.moved = true;
      } else {
        const [ax, ay] = drag.kind === 'resize' ? drag.fixed : drag.from;
        if (drag.kind === 'new' && !drag.screen) {
          if (Math.hypot((cu - ax) * area.w, (cv - ay) * area.h) < 6) return; // a click, not a drag (yet)
          const next = Wall.nextScreen(wall, Project.data.cells.length);
          drag.screen = { id: uid('s'), ...next, x: ax, y: ay, w: 0, h: 0, rotate: 0 };
          wall.screens.push(drag.screen);
          edit.selected = drag.screen.id;
        }
        const s = drag.screen;
        s.x = Math.min(ax, cu);
        s.y = Math.min(ay, cv);
        s.w = Math.max(0.002, Math.abs(cu - ax));
        s.h = Math.max(0.002, Math.abs(cv - ay));
        drag.moved = true;
      }
      this.drawWallEditor();
      Preview.dirty = true;
      return;
    }

    // up
    if (!drag) return;
    edit.drag = null;
    if (!drag.moved) return;
    if (drag.kind === 'corner') {
      const photo = Wall.photo(wall);
      if (photo) wall.aspect = Wall.quadAspect(wall.corners, photo.width, photo.height);
    }
    Project.changed('wall', { apart: true });
  },

  /* Number the screens in reading order, screen N on cell N (one undo step). */
  numberWallScreens() {
    const wall = Project.data.wall;
    if (!wall.screens.length) return;
    Wall.number(wall, Project.data.cells.length);
    Project.changed('wall', { apart: true });
  },

  /* Lay out the Plan's screens on a wall with no photo (replaces the screens; Undo brings them back). The grid
     grows to one cell per screen if it has fewer. */
  layOutWall() {
    const project = Project.data;
    const { plan, planTurn } = this.wallUi;
    if (Exporter.running) return;
    if (project.wall.screens.length && !confirm('Replace the wall with the plan? Undo brings it back.'))
      return;
    const gapOf = (field) => clamp(Number(field.value) || 0, 0, Wall.MOST_GAP);
    const options = {
      cols: project.cols,
      rows: project.rows,
      portrait: planTurn.value === 'tall',
      fourThree: planTurn.value === '43',
      gapX: gapOf(this.wallUi.gapX),
      gapY: gapOf(this.wallUi.gapY),
    };
    let laid = Wall.plan(plan.value, project.cells.length, options);
    if (laid.screens.length > project.cells.length) {
      project.cols = Math.ceil(Math.sqrt(laid.screens.length));
      project.rows = Math.ceil(laid.screens.length / project.cols);
      Project.resizeCells(project);
      laid = Wall.plan(plan.value, project.cells.length, options);
    }
    project.wall = Object.assign(Wall.defaults(), laid);
    this.wallEdit.selected = null;
    Project.changed('wall', { apart: true });
  },

  /* Start the wall over: no photo, no screens (Undo brings it back). */
  clearWall() {
    if (!confirm('Clear the wall (its photo and every screen)? Undo brings it back.')) return;
    Project.data.wall = Wall.defaults();
    this.wallEdit.selected = null;
    Project.changed('wall', { apart: true });
  },

  /* Keep the wall in this browser as "Wall N" (rename it in its row). */
  async saveWallSetup() {
    let number = Wall.setups.length + 1;
    while (Wall.setups.some((setup) => setup.name === `Wall ${number}`)) number++;
    await Wall.saveSetup(Project.data.wall, `Wall ${number}`);
  },
});
