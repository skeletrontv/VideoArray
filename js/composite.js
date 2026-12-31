/* composite.js: the grid geometry and the drawing of one composition frame.
 *
 * Defines: Layout, Compositor
 *
 * The preview and the export both draw through Compositor.cells and then Compositor.finish, so what you see is
 * what renders. The caller supplies, per cell, its layers: each a picture (its size and a paint function, from a
 * preview deck or a decoded VideoSample in the export) with its alpha and blend. cells() draws them with the fit
 * mode, 4:3 mode, colour filter, cell adjustments, blends and TV transitions; finish() copies the cells onto the
 * output and draws mosh, logos, the Look's textures and the Frame on top (effects.js, logos.js, mosh.js).
 * A video matrix group (matrix.js) is drawn once from its lead's layers and cropped into each member's cell; in
 * wall clips mode only the lead's wall layers are, over each member's own picture (wallSplit).
 *
 * 16:9→4:3 mode: take the centre 4:3 of the clip (trimming the sides, or the top and bottom of anything taller
 * than 4:3) and stretch it across the whole 16:9 frame. It looks too wide on a 16:9 screen and right on a 4:3
 * monitor that squeezes a 16:9 signal. In the code this just means "use the 4:3 crop, but treat it as 16:9".
 */
'use strict';

const Layout = {
  /* → { cellW, cellH, rects: [{ x, y, w, h } or null], bezels: [{ x, y, w, h }], grid: [{ x, y, w, h }] } in
     output pixels, cells in reading order. `grid` is every cell's own place, spans or not (one per monitor). A span (project.spans: { col, row, cols, rows }) gives its top-left cell the whole block, gaps
     included, and the other cells in it null: they aren't drawn. With project.spanBezel the gaps inside a span
     are listed in `bezels` and painted over the picture at the end, like a video wall's monitor edges. */
  compute(project) {
    const { width, height, cols, rows } = project;
    const gap = Math.max(0, project.gap || 0);
    const freeW = width - gap * (cols - 1);
    const freeH = height - gap * (rows - 1);
    let cellW = freeW / cols;
    let cellH = freeH / rows;
    // every cell has the cells' shape (cellAspect): the grid is centred, bars fill the rest
    const aspect = this.cellAspect(project);
    cellW = Math.min(cellW, cellH * aspect);
    cellH = cellW / aspect;
    const gridW = cellW * cols + gap * (cols - 1);
    const gridH = cellH * rows + gap * (rows - 1);
    const left = (width - gridW) / 2;
    const top = (height - gridH) / 2;

    // round each edge (not each size) so neighbouring cells meet without seams
    const rects = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x0 = Math.round(left + col * (cellW + gap));
        const y0 = Math.round(top + row * (cellH + gap));
        const x1 = Math.round(left + col * (cellW + gap) + cellW);
        const y1 = Math.round(top + row * (cellH + gap) + cellH);
        rects.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      }
    }
    const grid = rects.map((rect) => ({ ...rect })); // before spans take over their cells
    const bezels = [];
    for (const span of this.validSpans(project)) {
      const at = (col, row) => rects[row * cols + col];
      const first = at(span.col, span.row);
      const last = at(span.col + span.cols - 1, span.row + span.rows - 1);
      if (!first || !last) continue;
      const union = { x: first.x, y: first.y, w: last.x + last.w - first.x, h: last.y + last.h - first.y };
      if (project.spanBezel && gap > 0) {
        for (let col = span.col; col < span.col + span.cols - 1; col++) {
          const left = at(col, span.row);
          const right = at(col + 1, span.row);
          bezels.push({ x: left.x + left.w, y: union.y, w: right.x - left.x - left.w, h: union.h });
        }
        for (let row = span.row; row < span.row + span.rows - 1; row++) {
          const top = at(span.col, row);
          const below = at(span.col, row + 1);
          bezels.push({ x: union.x, y: top.y + top.h, w: union.w, h: below.y - top.y - top.h });
        }
      }
      for (let row = span.row; row < span.row + span.rows; row++)
        for (let col = span.col; col < span.col + span.cols; col++) rects[row * cols + col] = null;
      rects[span.row * cols + span.col] = union;
    }
    return { cellW, cellH, rects, bezels, grid };
  },

  /* the project's spans that fit the grid and don't overlap an earlier one */
  validSpans(project) {
    const taken = new Set();
    const out = [];
    for (const span of project.spans || []) {
      if (span.cols * span.rows < 2) continue;
      if (
        span.col < 0 ||
        span.row < 0 ||
        span.col + span.cols > project.cols ||
        span.row + span.rows > project.rows
      )
        continue;
      const slots = [];
      for (let row = span.row; row < span.row + span.rows; row++)
        for (let col = span.col; col < span.col + span.cols; col++) slots.push(row * project.cols + col);
      if (slots.some((slot) => taken.has(slot))) continue;
      slots.forEach((slot) => taken.add(slot));
      out.push(span);
    }
    return out;
  },

  /* The cells' shape: 16:9, or 4:3 when the output itself is 4:3; with project.cellsFill (Cells: Fill, picked
     with a vertical output) the output's own shape split evenly, so the grid fills the frame without bars.
     (project.cellShape, which once let cells stretch to fill the frame, is no longer read.) */
  cellAspect(project) {
    if (project.cellsFill) {
      const gap = Math.max(0, project.gap || 0);
      return (
        (project.width - gap * (project.cols - 1)) /
        project.cols /
        ((project.height - gap * (project.rows - 1)) / project.rows)
      );
    }
    return Math.abs(project.width / project.height - 4 / 3) < 0.01 ? 4 / 3 : 16 / 9;
  },

  /* The output size that fits the grid exactly with cells of their shape at the current width. */
  heightForWidth(project) {
    const gap = Math.max(0, project.gap || 0);
    const cellW = (project.width - gap * (project.cols - 1)) / project.cols;
    const height = (cellW / this.cellAspect(project)) * project.rows + gap * (project.rows - 1);
    return Math.round(height / 2) * 2; // video encoders want even sizes
  },
};

const Compositor = {
  /* 'high', or 'low' while the preview draws a frame at Quality Low (Preview.draw sets it and puts it back; the
     render never changes it). Low trades a little of the picture for speed on slow graphics: quicker scaling
     (smoothing), the glitch transitions and reactions worked out on fewer pixels (Transitions.grid), so their
     blocks and streaks don't fall exactly where the render puts them, and the colour filters applied once over
     the finished cells (paintCells) instead of to every clip as it's drawn. */
  quality: 'high',
  smoothing() {
    return this.quality === 'low' ? 'low' : 'high';
  },
  /* The cells whose colour filter and tint wait for paintCells, listed by cells() as it draws them: per cell,
     { index, rect, filter, tint }. At Quality Low, every cell; otherwise each cell showing one whole clip (no blend going
     on, nothing round it), where filtering the cell afterwards gives the same picture as filtering the clip as it
     is drawn, and every cell with the same filter is then one filtered draw instead of one each. */
  deferred: [],
  defer(index, rect, cell, tinted, part = 'clips') {
    if (!rect) return;
    const filter = Effects.cssFilter(cell, this.project, part);
    const tint = tinted ? Effects.tint(cell, this.project, part) : null;
    if (filter !== 'none' || tint) this.deferred.push({ index, rect, filter, tint });
  },
  /* does the cell's filter colour all it shows alike? (then it can go over the cell once it's drawn) */
  alike(cell, project, wallMode) {
    if (Effects.filterFor(cell, project) === 'none') return true;
    const { clips, transitions, wall } = Effects.colours(cell, project);
    return clips === transitions && (clips === wall || !wallMode);
  },
  /* one clip, opaque, filling the cell → its filter can wait (see deferred) */
  plain(layers, cell) {
    if (!Array.isArray(layers) || cell.fit === 'contain' || this.drawsItself(cell.source)) return false;
    let count = 0;
    for (const layer of layers) {
      if (!layer || !layer.width || !layer.height) continue;
      if (++count > 1 || layer.overlay || (layer.alpha !== undefined && layer.alpha < 1)) return false;
    }
    return count === 1;
  },
  /* true while the preview draws a frame with its heaviest effects left out (Preview.power): never in the render */
  light: false,
  lighter(project) {
    if (!this.light) return project;
    const look = { ...project.look, grain: 0, dust: 0, scanlines: 0, vhs: 0 };
    return { ...project, look, mosh: { ...project.mosh, on: false } };
  },
  /* Combined (combined.js) while the preview draws a frame with Effects: Combined, else null: always for the
     render (Preview.draw sets it and takes it away) */
  combined: null,
  /* per canvas cells() draws into: which cells it holds unfiltered (a cell kept while its video seeks is
     filtered afterwards only if it was drawn so) */
  unfiltered: new WeakMap(),
  /* per canvas cells() draws into: the filters its last draw left for finish() (see waiting), and the copy
     filteredCopy makes */
  left: new WeakMap(),
  filteredCopies: new WeakMap(),

  /* Canvases kept between frames (here and in transitions.js, scenes.js, wall.js, preview.js) say when they're
     used; the preview then empties the ones an effect that's off left behind (releaseUnused): at 1080p each is
     8 MB. They are sized again when next used. */
  used: new Map(), // canvas → when (performance.now())
  use(canvas) {
    this.used.set(canvas, performance.now());
    return canvas;
  },
  /* empty the canvases last used before `before`, except `keep` */
  releaseUnused(before, keep) {
    for (const [canvas, at] of this.used) {
      if (at >= before || canvas === keep) continue;
      canvas.width = canvas.height = 1;
      this.used.delete(canvas);
    }
  },

  /* A layer (Schedule.at) with its picture, as cells() takes them: `paint(ctx, source rect, destination rect)` draws the
     picture of width × height. */
  picture(layer, width, height, paint) {
    const { alpha, blend, overlay, key, wall, transition } = layer;
    return { width, height, paint, alpha, blend, overlay, id: key, wall: !!wall, transition: !!transition };
  },

  /* `rect` of what's on ctx so far, copied into scratch canvas `which` (from its top left, in canvas pixels) */
  copyOf(ctx, rect, which) {
    const m = ctx.getTransform();
    const scale = Math.abs(m.a) || 1;
    const canvas = this.scratch(which, rect, scale);
    const c = canvas.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'copy';
    c.filter = 'none';
    const [w, h] = [rect.w * scale, rect.h * scale];
    c.drawImage(ctx.canvas, rect.x * m.a + m.e, rect.y * m.d + m.f, w, h, 0, 0, w, h);
    c.globalCompositeOperation = 'source-over';
    return canvas;
  },

  /* a copy of the whole of `canvas`, to draw it back another way (the preview's monitor and wall views) */
  viewCopy: null,
  wholeCopy(canvas) {
    const copy = (this.viewCopy ||= document.createElement('canvas'));
    sizeCanvas(copy, canvas.width, canvas.height);
    this.use(copy).getContext('2d', { alpha: false }).drawImage(canvas, 0, 0);
    return copy;
  },

  fourThreeOn(cell, project) {
    return cell.fourThree === 'on' || (cell.fourThree !== 'off' && project.fourThree);
  },

  /* Source and destination rectangles for one picture in one cell.
     → { sx, sy, sw, sh, dx, dy, dw, dh } */
  placement(pictureW, pictureH, rect, cell, project) {
    let sx = 0;
    let sy = 0;
    let sw = pictureW;
    let sh = pictureH;
    let aspect = pictureW / pictureH; // how wide the picture is meant to look

    if (this.fourThreeOn(cell, project)) {
      if (aspect > 4 / 3) {
        sw = pictureH * (4 / 3);
        sx = (pictureW - sw) / 2;
      } else {
        sh = pictureW / (4 / 3);
        sy = (pictureH - sh) / 2;
      }
      aspect = 16 / 9; // the 4:3 crop fills a 16:9 frame: stretched across
    }

    const cellAspect = rect.w / rect.h;
    let dx = rect.x;
    let dy = rect.y;
    let dw = rect.w;
    let dh = rect.h;

    if (cell.fit === 'cover') {
      // trim the source further so it matches the cell's shape
      if (aspect > cellAspect) {
        const keep = sw * (cellAspect / aspect);
        sx += (sw - keep) / 2;
        sw = keep;
      } else if (aspect < cellAspect) {
        const keep = sh * (aspect / cellAspect);
        sy += (sh - keep) / 2;
        sh = keep;
      }
    } else if (cell.fit === 'contain') {
      if (aspect > cellAspect) {
        dh = rect.w / aspect;
        dy = rect.y + (rect.h - dh) / 2;
      } else {
        dw = rect.h * aspect;
        dx = rect.x + (rect.w - dw) / 2;
      }
    }
    // 'stretch': the source rectangle fills the cell as it is
    return { sx, sy, sw, sh, dx, dy, dw, dh };
  },

  /* Draw the cells' pictures at composition time `time`. `layersFor(index)` → the cell's layers, bottom first,
     each { width, height, paint(ctx, sx, sy, sw, sh, dx, dy, dw, dh), alpha, blend, overlay, id }; null / [] for
     an empty cell; or
     'keep' to leave the cell's previous picture on the canvas (the preview, while a video seeks).
     A second layer is a clip blending in (see Schedule.at); when its blend is a TV transition, the layers under
     it and the clip itself are painted into two scratch canvases and Transitions.draw mixes them. A layer with
     `overlay` (a transition clip) is drawn over everything with its blend mode at full strength.
     With `clearAll` false only the cells are painted: the background around them is left as it was. */
  cells(ctx, project, layout, layersFor, clearAll = true, time = 0) {
    const frameNo = Math.floor(time * project.fps + 1e-6);
    const low = this.quality === 'low'; // every cell's colour filter afterwards (paintCells)
    this.deferred = [];
    this.project = project;
    let unfiltered = this.unfiltered.get(ctx.canvas);
    if (!unfiltered) this.unfiltered.set(ctx.canvas, (unfiltered = []));
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = project.background || '#000';
    if (clearAll) ctx.fillRect(0, 0, project.width, project.height);
    GenCopies.begin(project, layout, Math.abs(ctx.getTransform().a) || 1);
    const groups = Matrix.groups(project, layout); // video matrix groups: drawn once each, below
    const wallMode = groups.length > 0 && Matrix.wallMode(project);
    // wall clips mode: every member draws its own picture, the lead without its wall layers (spread below)
    const split = new Map();
    if (wallMode)
      groups.forEach((group, g) => split.set(group.lead, this.wallSplit(layersFor(group.lead), g)));
    const grouped = wallMode
      ? new Set()
      : new Set(groups.flatMap((group) => group.members.map((member) => member.index)));
    // in wall clips mode a lead's wall clips go over every member: filtered afterwards only if all cells are
    this.deferAll = low && (!wallMode || project.cells.every((cell) => this.alike(cell, project, true)));
    const under = new Set(
      wallMode ? groups.flatMap((group) => group.members.map((member) => member.index)) : []
    );
    for (let i = 0; i < layout.rects.length; i++) {
      const rect = layout.rects[i];
      if (!rect || grouped.has(i)) continue; // inside a span, or part of a matrix group
      const layers = split.has(i) ? split.get(i).own : layersFor(i);
      const cell = project.cells[i];
      // 'keep': the cell's last picture stays, filtered afterwards if it was drawn unfiltered
      // (a cell under wall clips isn't: its filter would colour them too)
      const later =
        layers === 'keep'
          ? !!unfiltered[i]
          : (this.deferAll && this.alike(cell, project, wallMode)) ||
            (!under.has(i) && this.plain(layers, cell));
      if (layers !== 'keep') unfiltered[i] = later && (this.partOf(layers) || 'clips');
      if (later) this.defer(i, rect, cell, layers && !this.drawsItself(cell.source), unfiltered[i]);
      if (layers === 'keep') continue;
      if (!clearAll) {
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = project.background || '#000'; // an image cell before this one left its own colour
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      }
      if (!layers) continue;
      const filter = later ? 'none' : Effects.cssFilter(cell, project, this.partNow(cell, project, time));
      const filtered =
        filter !== 'none' || (!later && Effects.cssFilter(cell, project, 'transitions') !== 'none');
      // Chrome filters a layer as big as the clip region for every filtered draw: without a clip, the whole
      // canvas, for each layer of each cell. Clipped to the cell, a filter costs ~6× less at 1080p, more at 4K.
      if (filtered) this.clipToCell(ctx, rect);
      if (this.drawsItself(cell.source)) {
        ctx.filter = filter;
        this.drawSelf(ctx, rect, cell, i, project, time);
        ctx.filter = 'none';
      } else this.drawCell(ctx, layers, rect, cell, i, project, frameNo, later ? null : 'clips');
      if (filtered) ctx.restore();
    }
    GenCopies.end(); // (a group's canvas has a scale of its own)
    groups.forEach((group, g) => {
      if (!wallMode) this.drawMatrix(ctx, group, g, layersFor(group.lead), project, layout, frameNo, time);
      else
        split
          .get(group.lead)
          .spread.forEach((pass, k) =>
            this.drawMatrix(ctx, group, `${g}:${k}`, pass.layers, project, layout, frameNo, time, pass)
          );
    });
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.left.set(ctx.canvas, { items: this.deferred, scale: Math.abs(ctx.getTransform().a) || 1 });
    return ctx.canvas;
  },

  /* What cells() will ask of the live sources at `time`, without drawing any of it: for Ahead.plan, which listens in
     Generators.paint. `scale`: as it will be drawn. */
  rehearse(project, layout, time, scale) {
    const ctx = (this.rehearsal ||= new OffscreenCanvas(1, 1).getContext('2d'));
    const groups = Matrix.groups(project, layout);
    const wallMode = groups.length > 0 && Matrix.wallMode(project);
    const grouped = new Set(groups.flatMap((group) => group.members.map((member) => member.index)));
    const cellAt = (index, rect, cell) => {
      if (Generators.isSource(cell.source)) return Generators.drawCell(ctx, rect, cell, index, project, time);
      const state = Schedule.at(project.cells[index], time, project);
      for (const layer of state ? state.layers : []) {
        if (!layer.clip.live || layer.clip.camera) continue;
        const picture = Generators.picture(layer, project, cell);
        this.drawLayer(ctx, { ...picture, alpha: 1, blend: 'crossfade' }, rect, cell, project);
      }
    };
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    layout.rects.forEach((rect, index) => {
      if (rect && project.cells[index] && (wallMode || !grouped.has(index)))
        cellAt(index, rect, project.cells[index]);
    });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const group of groups) {
      const { width, height } = Matrix.size(group, layout, scale);
      const cell = { ...project.cells[group.lead], fourThree: 'off' };
      const screens = group.members.map((member) => member.screen);
      GenWeave.over(screens, group.box, group.aspect, () =>
        cellAt(group.lead, { x: 0, y: 0, w: width, h: height }, cell)
      );
    }
  },

  /* image cells and live sources: drawn by Logos.drawCell / Generators.drawCell, not from clip layers */
  drawsItself(source) {
    return Logos.isImageSource(source) || Generators.isSource(source);
  },
  /* what a cell that draws itself is to its colour filter: a live source mixing two scenes with a TV transition is one */
  partNow(cell, project, time) {
    if (!Generators.isSource(cell.source) || this.alike(cell, project, false)) return 'clips';
    const gen = Generators.find(project, cell.source.id);
    const offset = looping(project) ? 0 : cell.offset || 0;
    const look = { t: Math.max(0, time + offset), cell: GenCopies.view(cell).seed };
    return GenLoop.mixing(gen, project, time) || GenScenes.mixing(gen, project, time, look)
      ? 'transitions'
      : 'clips';
  },
  drawSelf(ctx, rect, cell, index, project, time) {
    if (Generators.isSource(cell.source)) {
      GenScreens.flat = project.look.bulgeAmount > 0 && Bulge.on(cell, project); // (bent once, not twice)
      Generators.drawCell(ctx, rect, cell, index, project, time);
      GenScreens.flat = false;
    } else Logos.drawCell(ctx, rect, cell, index, project, time);
  },

  /* A video matrix group (matrix.js): the lead's layers drawn once, with the lead's settings, into a canvas the
     shape of the group's screens together, then each member's part of it copied into its cell. 'keep' (the lead's
     video is seeking in the preview) leaves the members' last pictures. */
  matrixCanvases: [],
  drawMatrix(ctx, group, g, layers, project, layout, frameNo, time, pass = null) {
    const lead = project.cells[group.lead];
    const later = this.deferAll && this.alike(lead, project, !!pass); // the members' filters afterwards (paintCells)
    if (later && !pass)
      for (const { index } of group.members)
        this.defer(index, layout.rects[index], lead, layers && !this.drawsItself(lead.source));
    if (layers === 'keep' && !(pass && this.matrixCanvases[g])) return;
    const { width, height } = Matrix.size(group, layout, Math.abs(ctx.getTransform().a) || 1);
    let canvas = this.matrixCanvases[g];
    if (layers === 'keep') return this.copyMatrix(ctx, group, canvas, layout, pass);
    if (!canvas) canvas = this.matrixCanvases[g] = new OffscreenCanvas(width, height);
    sizeCanvas(canvas, width, height);
    const gctx = canvas.getContext('2d', { alpha: false });
    gctx.setTransform(1, 0, 0, 1, 0, 0);
    gctx.imageSmoothingQuality = this.smoothing();
    gctx.globalAlpha = 1;
    gctx.globalCompositeOperation = 'source-over';
    gctx.filter = 'none';
    gctx.fillStyle = project.background || '#000';
    gctx.fillRect(0, 0, width, height);
    const rect = { x: 0, y: 0, w: width, h: height };
    // 4:3 mode is in the canvas's shape already (Matrix.wide), so no 16:9→4:3 crop: with it on, the canvas is the wall
    // as it is, each member's part is stretched into its 16:9 cell, and the monitor squeezes it back
    const cell = { ...project.cells[group.lead], fourThree: 'off' };
    if (layers) {
      // (what falls between the screens is never seen: a live source leaves it out, and all the rest stays where it is)
      const before = Generators.seen;
      Generators.seen = {
        canvas,
        boxes: group.members.map(({ screen }) => Matrix.crop(group, screen, width, height)),
      };
      const filter = later ? 'none' : Effects.cssFilter(cell, project, this.partNow(cell, project, time));
      if (this.drawsItself(cell.source)) {
        gctx.filter = filter;
        GenWeave.over(
          group.members.map((m) => m.screen),
          group.box,
          group.aspect,
          () => this.drawSelf(gctx, rect, cell, group.lead, project, time)
        );
        gctx.filter = 'none';
      }
      // (a live source among its clips may grow over the group's screens)
      else
        GenWeave.over(
          group.members.map((m) => m.screen),
          group.box,
          group.aspect,
          () =>
            this.drawCell(
              gctx,
              layers,
              rect,
              cell,
              group.lead,
              project,
              frameNo,
              later ? null : pass ? 'wall' : 'clips'
            )
        );
      Generators.seen = before;
    }
    this.copyMatrix(ctx, group, canvas, layout, pass);
  },

  /* each member's part of a group's canvas into its cell (a wall pass: with its alpha and blend) */
  copyMatrix(ctx, group, canvas, layout, pass) {
    this.use(canvas);
    for (const { index, screen } of group.members) {
      const crop = Matrix.crop(group, screen, canvas.width, canvas.height);
      const rect = layout.rects[index];
      if (pass) Matrix.drawMember(ctx, canvas, crop, rect, screen.rotate, pass.alpha, pass.operation);
      else Matrix.drawMember(ctx, canvas, crop, rect, screen.rotate);
    }
  },

  /* Wall clips mode (Matrix.wallMode): a group lead's layers (pictures, each with `wall` from Schedule.at) → {
     own: what the lead's cell draws itself, spread: [{ layers, alpha, operation }] }, passes of wall layers that
     drawMatrix paints over the whole group (each member's own picture underneath): a wall clip playing, one
     coming in (its alpha and blend) or going out (1 − the next clip's alpha), and wall transition clips (their
     blend). TV transitions spread as crossfades. While the lead seeks ('keep'), its last passes are copied again
     from their canvases as they were (`keep`: their pictures may be gone). */
  lastSpread: [],
  wallSplit(layers, g) {
    if (layers === 'keep')
      return { own: 'keep', spread: (this.lastSpread[g] || []).map((pass) => ({ ...pass, layers: 'keep' })) };
    if (!layers || !layers.length) return { own: layers, spread: (this.lastSpread[g] = []) };
    const op = (blend) => (BLEND_MODES[blend] ? BLEND_MODES[blend][1] : 'source-over');
    const plain = (layer) => ({ ...layer, alpha: 1, blend: 'crossfade', overlay: false });
    const base = layers.filter((layer) => !layer.overlay);
    let own = base;
    const spread = [];
    if (base.some((layer) => layer.wall)) {
      const [out, coming] = base;
      if (base.length === 2 && coming.wall && !out.wall) {
        own = [out];
        spread.push({ layers: [plain(coming)], alpha: coming.alpha, operation: op(coming.blend) });
      } else if (base.length === 2 && out.wall && !coming.wall) {
        own = [plain(coming)];
        spread.push({ layers: [plain(out)], alpha: 1 - coming.alpha, operation: 'source-over' });
      } else {
        own = [];
        spread.push({ layers: base, alpha: 1, operation: 'source-over' });
      }
    }
    own = [...own];
    for (const layer of layers.filter((l) => l.overlay)) {
      if (layer.wall) spread.push({ layers: [plain(layer)], alpha: 1, operation: op(layer.blend) });
      else own.push(layer);
    }
    this.lastSpread[g] = spread;
    return { own, spread };
  },

  /* what cells() drew into `source`, with its filters still to come → { items, scale } or null */
  waiting(source) {
    const left = this.left.get(source);
    return left && left.items.length ? left : null;
  },

  /* `source` (what cells() drew) painted over ctx's canvas, which is the same size, with the colour filters and
     tints cells() left out (Compositor.deferred). Each different filter is one filtered draw over all its cells,
     where drawing each clip filtered costs a layer per clip (on a weak graphics chip, each one an extra pass). It
     goes straight into the picture that comes next (the screen, Mosh's, or filteredCopy), so no copy is made on
     the way. The source keeps its cells unfiltered: the preview leaves a seeking cell's last picture there. At
     Quality Low a filter after a blend instead of before it looks a little different from the render. */
  paintCells(ctx, source) {
    const { items, scale } = this.waiting(source) || { items: [], scale: 1 };
    this.paintFilters(ctx, source, items, scale);
  },

  /* `source` onto ctx's canvas, `items` ({ rect, filter, tint }) of it filtered and tinted. With `source` ctx's own
     canvas, only those change. */
  paintFilters(ctx, source, items, scale) {
    const EPS = 1e-6; // an edge on a whole pixel, give or take rounding
    const box = (rect) => {
      const x = Math.floor(rect.x * scale + EPS);
      const y = Math.floor(rect.y * scale + EPS);
      const right = Math.ceil((rect.x + rect.w) * scale - EPS);
      return [x, y, right - x, Math.ceil((rect.y + rect.h) * scale - EPS) - y];
    };
    const byFilter = new Map(); // filter → the boxes of its cells
    let area = 0;
    for (const { filter, rect } of items) {
      if (filter === 'none') continue;
      if (!byFilter.has(filter)) byFilter.set(filter, []);
      const b = box(rect);
      byFilter.get(filter).push(b);
      area += b[2] * b[3];
    }
    const whole = area >= source.width * source.height; // the filtered cells cover all of it (they don't overlap)
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    if (!whole && source !== ctx.canvas) ctx.drawImage(source, 0, 0);
    for (const [filter, boxes] of byFilter) {
      ctx.save();
      if (!whole || byFilter.size > 1) {
        ctx.beginPath();
        for (const b of boxes) ctx.rect(...b);
        ctx.clip();
      }
      ctx.filter = filter;
      ctx.drawImage(source, 0, 0);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'multiply';
    for (const item of items) {
      if (!item.tint) continue;
      ctx.fillStyle = item.tint;
      ctx.fillRect(...box(item.rect));
    }
    ctx.restore();
  },

  /* The colour filters that colour everything on their cells (Effects.colours: all), over the finished picture:
     the clips with all that was drawn over them, logos, text and the countdown included. A matrix group's screens
     take its lead's. */
  colourOver(ctx, project, layout) {
    const scale = Math.abs(ctx.getTransform().a) || 1;
    const at = (value) => Math.round(value * scale) / scale; // whole pixels, so neighbours don't overlap
    const items = [];
    const over = this.filtersOver(project, layout);
    layout.rects.forEach((rect, index) => {
      if (!rect) return;
      if (!over.has(index)) return;
      const [, filter, tint] = FILTERS[over.get(index)];
      const [x, y] = [at(rect.x), at(rect.y)];
      const box = { x, y, w: at(rect.x + rect.w) - x, h: at(rect.y + rect.h) - y };
      items.push({ rect: box, filter, tint });
    });
    if (items.length) this.paintFilters(ctx, ctx.canvas, items, scale);
  },

  /* cell → the FILTERS name that colours everything on it, for those that have one */
  filtersOver(project, layout) {
    const over = new Map();
    let leads = null; // cell → the lead of its group
    layout.rects.forEach((rect, index) => {
      if (!rect) return;
      if (!leads) {
        leads = new Map();
        if (!Matrix.wallMode(project))
          for (const { lead, members } of Matrix.groups(project, layout))
            for (const member of members) leads.set(member.index, lead);
      }
      const cell = project.cells[leads.get(index) ?? index];
      const name = Effects.filterFor(cell, project);
      if (FILTERS[name][1] !== 'none' && Effects.colours(cell, project).all) over.set(index, name);
    });
    return over;
  },

  /* `source` itself, or a copy of it with its filters painted, for what reads the cells' picture again */
  filteredCopy(source) {
    if (!this.waiting(source)) return source;
    let copy = this.filteredCopies.get(source);
    if (!copy) {
      copy = source instanceof OffscreenCanvas ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
      this.filteredCopies.set(source, copy);
    }
    this.use(copy);
    sizeCanvas(copy, source.width, source.height);
    this.paintCells(copy.getContext('2d', { alpha: false }), source);
    return copy;
  },

  /* does anything drawn over the cells read their picture again? (the VHS look; the zoom pulse and the shake) */
  readsCells(project) {
    const { look, audio } = project;
    if (look.vhs > 0 && project.cells.some((cell) => Effects.lookOn(cell, project))) return true;
    const moving = ['pulse', 'shake'].some((name) => audio.react[name] && audio.react[name].amount > 0);
    return moving && Sound.reacting(project);
  },

  /* Would finish() draw nothing but the cells as they are? (no filter, nothing over them) The preview then draws
     the cells straight onto the screen. */
  bare(project, layout, time) {
    project = this.lighter(project);
    return (
      !Mosh.on(project) &&
      !Sound.reacting(project) &&
      !project.logos.on &&
      !project.countdown.on &&
      !EventName.on(project) &&
      !Borders.on(project) &&
      !layout.bezels.length &&
      !Bulge.any(project) &&
      !Effects.any(project) &&
      project.cells.every(
        (cell) =>
          Effects.filterFor(cell, project) === 'none' && Effects.cssFilter(cell, project, null) === 'none'
      ) &&
      (project.sceneItem === undefined || (!Scenes.transitionAt(project, time) && !Masks.any(project, time)))
    );
  },

  /* Save the context and clip it to the cell, grown to whole pixels of the canvas, so a filtered draw filters
     only the cell. The colour filters never spread past what they draw, so the picture stays the same (Chrome
     may round a few pixels a level or two differently). restore() undoes it. */
  clipToCell(ctx, rect) {
    const t = ctx.getTransform(); // a scale in the preview, nothing in the export
    const EPS = 1e-6;
    const left = Math.floor(rect.x * t.a + t.e + EPS); // (EPS: an edge on a whole pixel, give or take rounding)
    const top = Math.floor(rect.y * t.d + t.f + EPS);
    const right = Math.ceil((rect.x + rect.w) * t.a + t.e - EPS);
    const bottom = Math.ceil((rect.y + rect.h) * t.d + t.f - EPS);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(left, top, right - left, bottom - top);
    ctx.clip();
    ctx.setTransform(t);
  },

  /* what the picture is made of, when it's all one kind: 'transitions' (a transition clip playing alone), else '' */
  partOf(layers) {
    if (!Array.isArray(layers)) return '';
    const valid = layers.filter((layer) => layer && layer.width && layer.height);
    return valid.length === 1 && valid[0].transition ? 'transitions' : '';
  },

  /* One cell's layers: with a TV transition between two of them, mixed by Transitions.draw; then the filter's tint
     (FILTERS) multiplied over. `part`: what its clips are to the colour filter ('clips', or 'wall' for a group's
     wall clips), or null when the filter comes afterwards. */
  drawCell(ctx, layers, rect, cell, index, project, frameNo, part) {
    const valid = layers.filter((layer) => layer && layer.width && layer.height);
    // a clip coming in with a TV transition (never the bottom layer, which has nothing to come in over)
    const t = valid.findIndex(
      (layer, i) => i > 0 && Transitions.isTransition(layer.blend) && layer.alpha > 0 && layer.alpha < 1
    );
    if (part && Effects.filterFor(cell, project) !== 'none') {
      const on = Effects.colours(cell, project);
      if (on[part] !== on.transitions && (t >= 0 || valid.some((layer) => layer.transition)))
        return this.drawApart(ctx, valid, t, rect, cell, index, project, frameNo, part);
    }
    const filter = part ? Effects.cssFilter(cell, project, part) : 'none';
    ctx.filter = filter;
    if (t < 0) {
      for (const layer of valid) this.drawLayer(ctx, layer, rect, cell, project);
    } else {
      this.drawTransition(ctx, valid, t, rect, cell, index, project, frameNo, filter);
      ctx.filter = filter;
      for (const layer of valid.slice(t + 1)) this.drawLayer(ctx, layer, rect, cell, project);
    }
    ctx.filter = 'none';
    const tint = part && Effects.tint(cell, project, part); // else paintCells tints it
    if (tint && layers.length) {
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = tint;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.fillStyle = project.background || '#000';
    }
  },

  /* A cell whose filter colours its clips but not its transitions, or the other way round, while one plays: each
     layer coloured (or not) on its own. While a TV transition mixes two clips, "transitions" is the whole mix. */
  drawApart(ctx, valid, t, rect, cell, index, project, frameNo, part) {
    const whole = t >= 0 && Effects.colours(cell, project).transitions; // the mix coloured, once it's made
    const layers = valid.map((layer, i) => {
      const own = whole && i <= t ? null : layer.transition ? 'transitions' : part;
      return this.coloured(
        layer,
        Effects.cssFilter(cell, project, own),
        own && Effects.tint(cell, project, own)
      );
    });
    ctx.filter = 'none';
    if (t >= 0) {
      this.drawTransition(ctx, layers, t, rect, cell, index, project, frameNo, 'none');
      if (whole) {
        const [, filter, tint] = FILTERS[Effects.filterFor(cell, project)];
        this.paintFilters(ctx, ctx.canvas, [{ rect, filter, tint }], Math.abs(ctx.getTransform().a) || 1);
      }
    }
    for (const layer of layers.slice(t + 1)) this.drawLayer(ctx, layer, rect, cell, project);
  },

  /* the layer, painted with a filter and a tint of its own (however it is then blended in) */
  coloured(layer, filter, tint) {
    const paint = (ctx, sx, sy, sw, sh, dx, dy, dw, dh) => {
      if (!tint) {
        ctx.filter = filter;
        layer.paint(ctx, sx, sy, sw, sh, dx, dy, dw, dh);
        ctx.filter = 'none';
        return;
      }
      const scale = Math.abs(ctx.getTransform().a) || 1;
      const canvas = this.scratch(5, { w: dw, h: dh }, scale);
      const w = Math.max(1, Math.ceil(dw * scale));
      const h = Math.max(1, Math.ceil(dh * scale));
      const c = canvas.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
      c.imageSmoothingQuality = this.smoothing();
      c.clearRect(0, 0, w, h);
      c.save();
      c.beginPath();
      c.rect(0, 0, w, h); // (a filtered draw filters all of the clip region)
      c.clip();
      c.filter = filter;
      layer.paint(c, sx, sy, sw, sh, 0, 0, w, h);
      c.filter = 'none';
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = tint;
      c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = 'destination-in'; // see-through where the clip is
      layer.paint(c, sx, sy, sw, sh, 0, 0, w, h);
      c.restore();
      ctx.drawImage(canvas, 0, 0, w, h, dx, dy, dw, dh);
    };
    return { ...layer, paint };
  },

  /* A TV transition: the layers under the incoming clip (`valid[t]`) go into one scratch canvas, the clip into
     another, and Transitions.draw mixes the two into the cell. A side the transition doesn't look at just now isn't
     drawn (Transitions.sides), but the one coming in is until all it needs is there: its shaders, pictures and maps
     get ready by being drawn, and mustn't start on that at the cut. One that's straight (Transitions.STRAIGHT) draws the
     layers into the cell itself, where it wants them: no copies. */
  isReady: new Set(), // the incoming layers drawn whole once
  drawTransition(ctx, valid, t, rect, cell, index, project, frameNo, filter) {
    const scale = Math.abs(ctx.getTransform().a) || 1; // the preview draws at screen size
    const incoming = valid[t];
    const straight = Transitions.STRAIGHT.has(incoming.blend);
    const [old, fresh] = Transitions.sides(incoming.blend, incoming.alpha, project);
    const under = valid.slice(0, t);
    const over = [{ ...incoming, alpha: 1, blend: 'crossfade' }];
    const canvas = (which) => this.scratch(which, rect, scale);
    const paint = (to, layers) => this.paintScratch(to, layers, rect, scale, cell, project, filter);
    const drawn = (layers) => (x, y) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = project.background || '#000';
      ctx.fillRect(0, 0, rect.w, rect.h);
      this.paintLocal(ctx, layers, rect, cell, project, filter);
      ctx.restore();
    };
    const [from, to] = straight ? [drawn(under), drawn(over)] : [canvas(0), canvas(1)];
    if (old && !straight) paint(from, under);
    const { seen } = Generators;
    Generators.seen = null; // (a transition moves its pictures about: what lay between the screens may come onto one)
    const which = `${index}|${incoming.id}`;
    if ((fresh && !straight) || !this.isReady.has(which)) {
      const { missing } = Generators;
      paint(canvas(1), over);
      if (this.isReady.size > 200) this.isReady.clear();
      if (Generators.missing === missing) this.isReady.add(which);
    }
    ctx.filter = 'none';
    Transitions.draw(
      ctx,
      incoming.blend,
      from,
      to,
      scale,
      rect,
      incoming.alpha,
      Effects.random(project, Schedule.synced(cell) ? 0 : index, frameNo, 11), // (synced: the same noise in all)
      String(incoming.id || ''),
      project
    );
    Generators.seen = seen;
  },

  /* paint layers into a scratch canvas as the cell would show them, from its top-left corner */
  paintScratch(canvas, layers, rect, scale, cell, project, filter) {
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.fillStyle = project.background || '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingQuality = this.smoothing();
    this.paintLocal(ctx, layers, rect, cell, project, filter);
  },
  /* the layers, the cell's top-left corner at ctx's origin */
  paintLocal(ctx, layers, rect, cell, project, filter) {
    const local = { x: 0, y: 0, w: rect.w, h: rect.h };
    ctx.filter = filter;
    for (const layer of layers) this.drawLayer(ctx, layer, local, cell, project);
    ctx.filter = 'none';
  },

  /* Two reusable canvases for the pictures either side of a transition, at least the cell's size in pixels. */
  scratches: [],
  scratch(which, rect, scale) {
    const width = Math.max(1, Math.ceil(rect.w * scale));
    const height = Math.max(1, Math.ceil(rect.h * scale));
    let canvas = this.scratches[which];
    if (!canvas || canvas.width < width || canvas.height < height) {
      canvas = this.scratches[which] = new OffscreenCanvas(
        Math.max(width, canvas ? canvas.width : 0),
        Math.max(height, canvas ? canvas.height : 0)
      );
    }
    return this.use(canvas);
  },

  /* Copy the cells' picture from `source` (drawn by cells(), `sourceScale` source pixels per output pixel) onto
     ctx, then draw the Look and the Frame over it for composition time `time`. ctx draws in output pixels. */
  finish(ctx, source, sourceScale, project, layout, time, mosh = null) {
    project = this.lighter(Sound.reactProject(project, time)); // the sound can push the Look's VHS and grain
    const joined = this.combined && this.combined.draw(ctx, source, sourceScale, project, layout, time);
    if (joined) {
      if (mosh) mosh.time = null; // its trails are in the combined pass: it starts afresh when it's back
      this.finishOver(ctx, source, sourceScale, joined, layout, time);
      return;
    }
    const moshed = Mosh.apply(mosh, source, sourceScale, project, layout, time); // trails, freezes, stutters…
    const sameSize = ctx.canvas.width === source.width && ctx.canvas.height === source.height;
    // the filters straight onto ctx, unless something reads the filtered picture again
    if (moshed !== source) source = moshed;
    else if (!sameSize || this.readsCells(project)) source = this.filteredCopy(source);
    if (sameSize) this.paintCells(ctx, source);
    else ctx.drawImage(source, 0, 0, project.width, project.height);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    Sound.drawReactive(ctx, source, sourceScale, project, layout, time);
    Logos.draw(ctx, project, layout, time, 'under');
    this.finishOver(ctx, source, sourceScale, project, layout, time);
  },

  /* the rest of finish(), over the picture: the Look and the Frame, logos, bezels, scene changes, the countdown */
  finishOver(ctx, source, sourceScale, project, layout, time) {
    if (Effects.any(project)) {
      layout.rects.forEach(
        (rect, index) =>
          rect && Effects.cell(ctx, source, sourceScale, rect, project.cells[index], index, project, time)
      );
      Effects.frame(ctx, project, time);
    }
    Borders.draw(ctx, project, layout, time, 'edge'); // the line of light round the wall's screens
    Logos.draw(ctx, project, layout, time, 'over');
    if (layout.bezels.length) {
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = project.background || '#000';
      for (const bezel of layout.bezels) ctx.fillRect(bezel.x, bezel.y, bezel.w, bezel.h);
    }
    Borders.draw(ctx, project, layout, time, 'gothic'); // stone, thorns and red signs round the screens' edges
    Scenes.drawTransition(ctx, project, time); // the timeline's scene changes, over everything
    Masks.draw(ctx, project, layout, time); // the timeline's masks: black where they're closed, but never over what follows
    Countdown.draw(ctx, project, layout, time); // the New Year countdown on screens 1–4, over even that
    EventName.draw(ctx, project, layout, time); // the event's name over the three in a row, when the countdown can spare them
    this.colourOver(ctx, project, layout); // the filters that colour all of it
    Bulge.draw(ctx, project, layout); // and all of it bends with the cell
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  },

  /* A blend mode on its own would leave the mix on screen at the end of the transition, so: the first half
     blends the incoming clip in with the mode, the second half crossfades from that mix to the clean clip. */
  drawLayer(ctx, layer, rect, cell, project) {
    // (a live source that fits the wall's screens takes the shape of them all, whatever Fit says: Generators.FIT_WALL)
    const p =
      layer.fitsWall && GenWeave.wall
        ? { sx: 0, sy: 0, sw: layer.width, sh: layer.height, dx: rect.x, dy: rect.y, dw: rect.w, dh: rect.h }
        : this.placement(layer.width, layer.height, rect, cell, project);
    const paint = () => layer.paint(ctx, p.sx, p.sy, p.sw, p.sh, p.dx, p.dy, p.dw, p.dh);
    const alpha = layer.alpha === undefined ? 1 : layer.alpha;
    if (alpha <= 0) return;
    const operation = (BLEND_MODES[layer.blend] || BLEND_MODES.crossfade)[1];
    if (layer.overlay) {
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = operation;
      paint();
      return;
    }

    if (alpha >= 1 || operation === 'source-over') {
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = 'source-over';
      paint();
      return;
    }
    ctx.globalAlpha = Math.min(1, alpha * 2);
    ctx.globalCompositeOperation = operation;
    paint();
    if (alpha > 0.5) {
      ctx.globalAlpha = alpha * 2 - 1;
      ctx.globalCompositeOperation = 'source-over';
      paint();
    }
  },
};
