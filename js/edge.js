/* edge.js: the Outline (a border: borders.js says when it shows), a line of light round the wall's screens, over whatever plays on them.
 *
 * Defines: WallEdge
 *
 * The Wall outline test card's drawing (OutlineCard, generate.js), but live: on every picture the grid shows, clips and live
 * sources alike, in the preview and the render. Its settings are the Look's (project.look.edge…, core.js), so each scene
 * has its own. It runs round the screens cells feed on the wall (Wall.fed): one line round the shape they make, or one
 * round each; without a wall, round the cells. Infinity (edgeCopies) sets more lines in behind the first, each a colour of
 * its own with a palette, and the colours step inwards on every hit.
 *
 * draw() puts it over the cells, added to their light. It is drawn on a sheet the shape of the wall, and the sheet's part for
 * each screen goes into the cell that feeds it (as a matrix group's). A steady or flickering line's sheet is kept till a
 * colour or a screen changes, with only its light changing; the ones that move are drawn for every frame. All of it
 * is a function of the time and the sound's latest hit, so a render matches the preview.
 */
'use strict';

const WallEdge = {
  STYLES: { steady: ['Steady'], ...OUTLINE_STYLES },
  LAP: 4, //   seconds the moving styles take once round
  SLOT: 0.4, // the flicker: at most one stutter in each stretch of so many seconds
  FLOOR: 0.35, // how much of its light it keeps between hits
  sheet: null,
  drawn: '', //  what's on the sheet

  on: (project) => project.look.edge > 0,

  /* the screens it runs round, as a matrix group is kept (Matrix.groups) → { members, box, aspect, wall, screens } or null */
  frame(project, layout) {
    let wall = project.wall;
    let screens = Wall.fed(wall, project.cells.length).filter(
      (screen) => screen.w > 0 && screen.h > 0 && layout.rects[screen.cell]
    );
    if (!screens.length) {
      const shown = layout.rects.map((rect, cell) => rect && { ...rect, rotate: 0, cell }).filter(Boolean);
      if (!shown.length) return null;
      const w = Math.max(...shown.map((rect) => rect.x + rect.w));
      const h = Math.max(...shown.map((rect) => rect.y + rect.h));
      wall = { aspect: w / h };
      screens = shown.map((r) => ({ ...r, x: r.x / w, y: r.y / h, w: r.w / w, h: r.h / h }));
    }
    const x = Math.min(...screens.map((s) => s.x));
    const y = Math.min(...screens.map((s) => s.y));
    const box = {
      x,
      y,
      w: Math.max(...screens.map((s) => s.x + s.w)) - x,
      h: Math.max(...screens.map((s) => s.y + s.h)) - y,
    };
    const members = screens.map((screen) => ({ index: screen.cell, screen }));
    return { members, box, aspect: (box.w * wall.aspect) / box.h, wall, screens };
  },

  /* its colours from the front line back, `step` places along */
  colours(look, step) {
    const palette = (GEN_PALETTES[look.edgeColours] || []).slice(1);
    if (!palette.length) return [look.edgeColour];
    return palette.map((one, i) => palette[mod(i - step, palette.length)]);
  },

  /* a neon tube's light, 0–1: steady but for a stutter now and then, never more than one in a SLOT */
  flicker(seed, time) {
    const slot = Math.floor(time / this.SLOT);
    if (Countdown.hash(seed, slot, 0, 71) > 0.4) return 1;
    const start = Countdown.hash(seed, slot, 0, 72) * 0.5;
    const place = time / this.SLOT - slot - start;
    const length = 0.12 + 0.3 * Countdown.hash(seed, slot, 0, 73);
    return place >= 0 && place < length ? 0.25 + 0.3 * Countdown.hash(seed, slot, 0, 74) : 1;
  },

  /* the latest hit of what it listens to → { index, light }; nothing to hear: always lit */
  heard(project, time) {
    const { edgeOn } = project.look;
    if (edgeOn === 'off' || Generators.silent(project)) return { index: 0, light: 1 };
    const hit = Sound.lastHit(project, time, edgeOn);
    if (!hit) return { index: 0, light: this.FLOOR };
    const since = Math.max(0, time - hit.time);
    return { index: hit.index, light: this.FLOOR + (1 - this.FLOOR) * Math.exp(-since * 3.5) };
  },

  /* `shown` (cell → 0–1): how much of it each screen shows (Borders) */
  draw(ctx, project, layout, time, shown = () => 1) {
    if (!this.on(project)) return;
    const { look } = project;
    const frame = this.frame(project, layout);
    if (!frame) return;
    const { index, light } = this.heard(project, time);
    const style = look.edgeStyle in this.STYLES ? look.edgeStyle : 'flicker';
    const still = style === 'steady' || style === 'flicker';
    const alpha = clamp(look.edge * light * (style === 'flicker' ? this.flicker(look.seed, time) : 1), 0, 1);
    const colours = this.colours(look, index);
    const { width, height } = Matrix.size(frame, layout, Math.abs(ctx.getTransform().a) || 1);
    const t = still ? 0 : mod(time / this.LAP, 1);
    const key = JSON.stringify([
      [
        width,
        height,
        style,
        t,
        colours,
        look.edgeLine,
        look.edgeCopies,
        look.edgeGap,
        look.edgeWidth,
        look.seed,
      ],
      frame.wall.aspect,
      frame.screens.map((s) => [s.x, s.y, s.w, s.h]),
    ]);
    this.sheet ||= new OffscreenCanvas(width, height);
    if (key !== this.drawn || this.sheet.width !== width || this.sheet.height !== height) {
      sizeCanvas(this.sheet, width, height);
      OutlineCard.draw(this.sheet.getContext('2d', { alpha: false }), width, height, t, {
        outline: Wall.outline(frame.wall, frame.screens, look.edgeLine === 'each'),
        style: still ? 'steady' : style,
        colour: colours[0],
        colours,
        copies: look.edgeCopies,
        steps: 'inset',
        gap: look.edgeGap,
        width: look.edgeWidth,
        fade: 22,
        seed: look.seed,
      });
      this.drawn = key;
    }
    Compositor.use(this.sheet);
    for (const { index: cell, screen } of frame.members) {
      const share = shown(cell);
      if (!(share > 0)) continue;
      Matrix.drawMember(
        ctx,
        this.sheet,
        Matrix.crop(frame, screen, width, height),
        layout.rects[cell],
        screen.rotate || 0,
        alpha * share,
        'lighter'
      );
    }
  },
};
