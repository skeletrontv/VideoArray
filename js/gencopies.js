/* gencopies.js: one live source shown the same in many cells is drawn once a frame and copied into the others.
 *
 * Defines: GenCopies
 *
 * Which cells show the same: those filled with Start: Synced (cell.synced, saved with the project: whatever the recipe's Cells
 * says, they show the recipe itself, without the cell's own offset or picks) and those playing a recipe whose Cells is Same.
 * Two of them ask for one picture when recipe, moment and size agree (the key in `draw`). Synced cells of other sizes
 * (a span among them) copy the picture made for the largest one, scaled; those in 4:3 mode have one of their own
 * (Generators.stretched). What is a cell's own goes over the copy, as
 * over a clip: its crop, colours, blends, labels.
 *
 * Compositor.cells calls `begin` before its cells and `end` after them; nothing is kept from one frame to the next, so a
 * render and a preview of the same moment copy the same. Generators.drawCell (a cell playing a recipe) and
 * Generators.picture (a recipe in a folder) draw through `draw`. A video matrix group's one picture isn't shared.
 */
'use strict';

const GenCopies = {
  NEAR: 1.5, // pixels: sizes this close are one (cells on whole pixels differ by one), and are copied without scaling
  frame: null, // while Compositor.cells draws: { project, scale, cells: Map(what a cell plays → its rects), made: Map(key → canvas), used }
  canvases: [],

  /* the cell as a live source should see it: a synced one has no seed, so nothing of its own */
  view(cell) {
    return cell && cell.synced ? { ...cell, seed: null } : cell;
  },

  /* what a cell plays and from where: cells with the same may show the same */
  playing(cell, project) {
    const { kind, id } = cell.source;
    return `${kind}:${id}|${cell.offset || 0}|${!!cell.synced}|${Compositor.fourThreeOn(cell, project)}`;
  },

  begin(project, layout, scale) {
    const cells = new Map();
    project.cells.forEach((cell, index) => {
      const rect = layout.rects[index];
      if (!rect || !cell.source) return;
      const direct = Generators.isSource(cell.source);
      // (cells of a folder that aren't synced differ as soon as they swap or shuffle)
      if (!cell.synced && !direct && (cell.order === 'shuffle' || Schedule.swapsOn(cell, project))) return;
      const key = this.playing(cell, project);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(rect);
    });
    this.frame = { project, scale, cells, made: new Map(), used: 0 };
  },
  end() {
    this.frame = null;
  },

  /* The size (output pixels) a picture for `rect` is made at. `wide`: it is a clip's 16:9 picture, whatever part of it the
     cell shows. */
  size(rect, rects, cell, wide) {
    if (wide)
      rects = rects.map((one) => {
        const w = Math.max(one.w, (one.h * 16) / 9);
        return { w, h: (w * 9) / 16 };
      });
    const largest = (sizes, first) => sizes.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a), first);
    if (!cell.synced)
      return largest(
        rects.filter(({ w, h }) => this.near(w, rect.w) && this.near(h, rect.h)),
        rect
      );
    if (wide) return largest(rects, rects[0]);
    const shape = rect.w / rect.h;
    return largest(
      rects.filter((one) => Math.abs(one.w / one.h / shape - 1) < 0.03),
      rect
    );
  },
  near(a, b) {
    return Math.abs(a - b) * this.frame.scale <= this.NEAR;
  },

  /* Draw a live picture into `rect` with `paint(ctx, rect)`, or copy the one already made this frame. `moment`: all that
     decides it besides the recipe, the cell's being synced and the size. */
  draw(ctx, rect, gen, cell, wide, moment, paint) {
    const { frame } = this;
    const rects = frame && cell && cell.source && frame.cells.get(this.playing(cell, frame.project));
    if (!rects || rects.length < 2 || !(cell.synced || gen.vary === 'off')) return paint(ctx, rect);
    const m = ctx.getTransform();
    const { scale } = frame;
    if (Math.abs(Math.hypot(m.a, m.b) - scale) > 1e-6) return paint(ctx, rect);
    // (half see-through, a picture of several parts looks different from its copy: only what's new to synced may)
    const solid = ctx.globalAlpha === 1 && ctx.globalCompositeOperation === 'source-over';
    if (!cell.synced && !solid) return paint(ctx, rect);

    const size = this.size(rect, rects, cell, wide);
    const w = clamp(Math.ceil(size.w * scale - 1e-6), 1, 4096);
    const h = clamp(Math.ceil(size.h * scale - 1e-6), 1, 4096);
    const key = JSON.stringify([
      gen.id,
      !!cell.synced,
      Compositor.fourThreeOn(cell, frame.project),
      wide,
      w,
      h,
      GenScreens.flat,
      GenWeave.wall && GenWeave.wall.key,
      moment,
    ]);
    let canvas = frame.made.get(key);
    if (!canvas) {
      const own = (this.canvases[frame.used] ||= new OffscreenCanvas(w, h).getContext('2d'));
      frame.used++;
      GenScenes.clean(own, w, h, scale, gen.back, ctx);
      paint(own, { x: 0, y: 0, w: size.w, h: size.h });
      canvas = own.canvas;
      frame.made.set(key, canvas);
    }
    // a pixel less is left out rather than squeezed in, which would blur it all
    const close = this.near(size.w, rect.w) && this.near(size.h, rect.h);
    const from = close ? rect : size;
    const [fw, fh] = [Math.min(w, from.w * scale), Math.min(h, from.h * scale)];
    ctx.drawImage(canvas, 0, 0, fw, fh, rect.x, rect.y, rect.w, rect.h);
  },
};
