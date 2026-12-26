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
 * The chases (CHASES) are lights that run along those lines; 'chases' has another one at every visit of the border (Borders.visit).
 *
 * draw() puts it over the cells, added to their light. It is drawn on a sheet the shape of the wall, and the sheet's part for
 * each screen goes into the cell that feeds it (as a matrix group's). A steady or flickering line's sheet is kept till a
 * colour or a screen changes, with only its light changing; the ones that move are drawn for every frame. All of it
 * is a function of the time and the sound's latest hit, so a render matches the preview.
 */
'use strict';

const WallEdge = {
  STYLES: {
    steady: ['Steady'],
    ...OUTLINE_STYLES,
    chases: ['Chase lines: mix'],
    both: ['Chase lines: both ways'],
    lag: ['Chase lines: line after line'],
    tunnel: ['Chase lines: tunnel'],
    launch: ['Chase lines: on the hits'],
  },
  CHASES: ['launch', 'both', 'tunnel', 'lag'], // what 'chases' takes from, in turn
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

  /* The lights of a chase on the line at depth z (OutlineCard.runs), at `time`. */
  runs(project, style, time) {
    const { look } = project;
    const lights = (count, z, from, way, tail) =>
      Array.from({ length: count }, (_, i) => ({ from: mod(from + i / count, 1), way, light: 1, tail }));
    const lap = time / this.LAP;
    // every other line the other way round
    if (style === 'both') return (z) => lights(4, z, (z % 2 ? -lap : lap) + z * 0.07, z % 2 ? -1 : 1, 0.16);
    // each line a little behind the one before it
    if (style === 'lag') return (z) => lights(4, z, lap * 1.2 - z * 0.028, 1, 0.13);
    // the lines stream inwards, their lights with them
    if (style === 'tunnel') {
      const gone = Math.floor(time / this.STREAM);
      return (z) => {
        const line = z ? Math.floor(z) - gone : 0.5; // (the same one as it goes in; the front one stays)
        return lights(3, z, lap + Countdown.hash(look.seed, line, 0, 75), 1, 0.2);
      };
    }
    // a hit sends two lights off from the top, round both sides to the bottom, on each line a little later than on the one before
    const heard = look.edgeOn !== 'off' && !Generators.silent(project);
    const flying = heard
      ? Gothic.hits(
          project,
          Sound.liveOn() && !Clock.playing ? Sound.time() : time,
          look.edgeOn,
          8,
          this.FLIGHT + this.LATER * 20
        )
      : Array.from({ length: 3 }, (_, i) => ({ since: mod(time, 1) + i }));
    return (z, path) => {
      const top = path.lengths[1] / 2 / path.length; // the middle of the topmost side
      return flying
        .map(({ since }) => since - z * this.LATER)
        .filter((since) => since > 0 && since < this.FLIGHT)
        .flatMap((since) => {
          const k = since / this.FLIGHT;
          const way = 0.5 * (1 - (1 - k) * (1 - k));
          const light = Math.min(1, (1 - k) * 3);
          const tail = Math.min(0.16, way);
          return [
            { from: mod(top + way, 1), way: 1, light, tail },
            { from: mod(top - way, 1), way: -1, light, tail },
          ];
        });
    };
  },
  STREAM: 0.6, // tunnel: seconds a line takes to where the next one was
  FLIGHT: 1.6, // on the hits: seconds a light is on its way
  LATER: 0.05, //  …and how much later it sets off on the next line in

  /* `shown` (cell → 0–1): how much of it each screen shows, `visit`: which visit of the border it is
     (Borders) */
  draw(ctx, project, layout, time, shown = () => 1, visit = 0) {
    if (!this.on(project)) return;
    const { look } = project;
    const frame = this.frame(project, layout);
    if (!frame) return;
    const { index, light } = this.heard(project, time);
    let style = look.edgeStyle in this.STYLES ? look.edgeStyle : 'flicker';
    if (style === 'chases') style = this.CHASES[mod(visit, this.CHASES.length)];
    const chase = this.CHASES.includes(style);
    const still = style === 'steady' || style === 'flicker';
    // (a chase's lights stay bright between hits)
    const lit = chase ? 0.65 + 0.35 * light : light;
    const alpha = clamp(look.edge * lit * (style === 'flicker' ? this.flicker(look.seed, time) : 1), 0, 1);
    const colours = this.colours(look, index);
    const { width, height } = Matrix.size(frame, layout, Math.abs(ctx.getTransform().a) || 1);
    const t = still ? 0 : chase ? time : mod(time / this.LAP, 1);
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
      // (a tunnel's t: how far its lines are to the next place in)
      const along = chase ? mod(time / this.STREAM, 1) : t;
      OutlineCard.draw(this.sheet.getContext('2d', { alpha: false }), width, height, along, {
        outline: Wall.outline(frame.wall, frame.screens, look.edgeLine === 'each'),
        style: still ? 'steady' : style,
        runs: chase ? this.runs(project, style, time) : null,
        flow: style === 'tunnel',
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
