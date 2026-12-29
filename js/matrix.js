/* matrix.js: video matrix groups: cells whose monitors show one picture together, lined up across the real
 * screens of the wall (wall.js), bezels and different sizes included.
 *
 * Defines: MATRIX_GROUPS, Matrix
 *
 * A cell joins a group with cell.matrix = 'A' … 'D' (the Cell panel). It counts only when a screen on the wall is
 * fed by it (wall.screens[].cell): the group is then every such cell, and its box is the union of their screens in
 * wall space. The group's lead (the lowest-numbered member) plays the picture with its own source and settings
 * (swaps, filter, fit, 4:3 mode…); the other members' own sources rest. Compositor.cells draws the lead's layers
 * once into a canvas the shape of the group's box (drawMatrix), then copies into each member's cell the part of it
 * behind that member's screen, turned against the monitor's turn, so on the wall it stands upright. What hides
 * behind a bezel is simply never shown, as when cropping by hand.
 *
 * It lives in the project (cells and the wall), so scenes can switch a group on and off and the render matches the
 * preview: both draw through Compositor.cells, and both decode only the lead (Matrix.resting).
 *
 * Wall clips mode (Matrix.wallMode: any clip or folder tagged 'wall'): the group is one picture only while its
 * lead plays a wall clip; the rest of the time each member plays its own source, and only the leads ever pick
 * wall clips (see wallMode, follower).
 */
'use strict';

const MATRIX_GROUPS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

const Matrix = {
  MAX_SIZE: 4096, // largest side of a group's canvas, in pixels
  cache: { project: null, layout: null, groups: [] },

  /* → [{ name, lead, members: [{ index, screen }], box: { x, y, w, h } (wall space), aspect (box width ÷
     height as it's drawn for: see wide) }], groups with at least one member. Cached for the project object and layout. */
  groups(project, layout) {
    const cache = this.cache;
    if (cache.project === project && cache.layout === layout && cache.key === this.key(project))
      return cache.groups;
    const wall = project.wall;
    const groups = [];
    if (wall && wall.screens.length) {
      for (const name of MATRIX_GROUPS) {
        const members = [];
        project.cells.forEach((cell, index) => {
          if (cell.matrix !== name || !layout.rects[index]) return;
          const screen = wall.screens.find((s) => s.cell === index && s.w > 0 && s.h > 0);
          if (screen) members.push({ index, screen });
        });
        if (!members.length) continue;
        const x0 = Math.min(...members.map((m) => m.screen.x));
        const y0 = Math.min(...members.map((m) => m.screen.y));
        const x1 = Math.max(...members.map((m) => m.screen.x + m.screen.w));
        const y1 = Math.max(...members.map((m) => m.screen.y + m.screen.h));
        const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
        const { index: lead, screen } = members[0];
        const wide = this.wide(project, project.cells[lead], screen, layout.rects[lead]);
        groups.push({ name, lead, members, box, aspect: ((box.w * wall.aspect) / box.h) * wide });
      }
    }
    Object.assign(cache, { project, layout, key: this.key(project), groups });
    return groups;
  },

  /* 4:3 mode for a group, as its lead has it. On: its picture is made in the shape of the screens as they are, so a 4:3
     monitor squeezing its 16:9 signal shows it right. Off: as if those monitors showed the whole signal unsqueezed, like
     any other cell. → how much wider the picture is than the screens (1 where they're the shape of the cells anyway) */
  wide(project, lead, screen, rect) {
    if (project.groupsFit || Compositor.fourThreeOn(lead, project)) return 1;
    if (!this.narrow(project.wall, screen, rect.w / rect.h)) return 1;
    return screen.rotate === 90 || screen.rotate === 270 ? 3 / 4 : 4 / 3;
  },
  /* a 4:3 monitor for cells of that shape (screens are drawn on a photo by hand: about three quarters as wide) */
  narrow(wall, screen, shape = 16 / 9) {
    const looks = (screen.w * wall.aspect) / screen.h;
    const ratio = (screen.rotate === 90 || screen.rotate === 270 ? 1 / looks : looks) / shape;
    return ratio > 0.65 && ratio < 0.87;
  },

  /* What the groups depend on, so an edit in place (the panels edit Project.data itself) is noticed. */
  key(project) {
    const wall = project.wall;
    if (!wall || !wall.screens.length) return '';
    const cells = project.cells.map((cell) =>
      cell.matrix ? [cell.matrix, Compositor.fourThreeOn(cell, project)] : ''
    );
    return JSON.stringify([cells, !!project.groupsFit, wall.aspect, wall.screens]);
  },

  /* Wall clips mode: once any clip or folder is tagged 'wall' (Media.wallIds), a group shows one picture only
     while its lead plays a wall clip (as a clip, or as a transition clip over a cut); otherwise every member,
     the lead too, plays its own source. Compositor.cells lifts the lead's wall layers off its cell and spreads
     them over the group (wallSplit); no other cell picks wall clips itself (follower). */
  wallMode(project) {
    return Media.wallIds(project).size > 0;
  },

  /* In wall clips mode, any cell that isn't a group's lead (its lowest-numbered member feeding a screen): it
     leaves the wall clips in its pools to the leads, so a wall clip only ever plays across the wall. Worked out
     from the cells and the wall alone, so Schedule.at stays a function of the project (a span covering a member
     doesn't change it). */
  followerCache: { project: null, key: '', leads: null },
  follower(project, cell) {
    if (!this.wallMode(project)) return false;
    const cache = this.followerCache;
    const key = this.key(project);
    if (cache.project !== project || cache.key !== key) {
      const screens = (project.wall && project.wall.screens) || [];
      const fed = new Set(screens.filter((s) => s.w > 0 && s.h > 0).map((s) => s.cell));
      const byGroup = new Map();
      project.cells.forEach((c, index) => {
        if (c.matrix && fed.has(index) && !byGroup.has(c.matrix)) byGroup.set(c.matrix, c);
      });
      Object.assign(cache, { project, key, leads: new Set(byGroup.values()) });
    }
    return !cache.leads.has(cell);
  },

  /* The cells that don't play their own source: members of a group other than its lead (none in wall clips
     mode, where every member plays its own until the lead plays a wall clip). → Set of indices */
  resting(project, layout) {
    const out = new Set();
    if (this.wallMode(project)) return out;
    for (const group of this.groups(project, layout))
      for (const member of group.members) if (member.index !== group.lead) out.add(member.index);
    return out;
  },

  /* The group a cell is in (and counts in), or null. */
  groupOf(project, layout, index) {
    return this.groups(project, layout).find((g) => g.members.some((m) => m.index === index)) || null;
  },

  /* The group's canvas size in pixels: sharp enough for its sharpest member at this drawing scale (`scale`: canvas
     pixels per output pixel), at most MAX_SIZE a side. → { width, height } */
  size(group, layout, scale) {
    let width = 16;
    for (const { index, screen } of group.members) {
      const rect = layout.rects[index];
      const sideways = screen.rotate === 90 || screen.rotate === 270;
      const across = (sideways ? rect.h : rect.w) * scale; // the cell's pixels along the wall's x
      const down = (sideways ? rect.w : rect.h) * scale;
      width = Math.max(
        width,
        across / (screen.w / group.box.w),
        (down / (screen.h / group.box.h)) * group.aspect
      );
    }
    let height = width / group.aspect;
    const shrink = Math.min(1, this.MAX_SIZE / width, this.MAX_SIZE / height);
    width = Math.max(1, Math.round(width * shrink));
    height = Math.max(1, Math.round(height * shrink));
    return { width, height };
  },

  /* A member's part of the group canvas (canvas pixels) → { sx, sy, sw, sh } */
  crop(group, screen, width, height) {
    const box = group.box;
    return {
      sx: ((screen.x - box.x) / box.w) * width,
      sy: ((screen.y - box.y) / box.h) * height,
      sw: (screen.w / box.w) * width,
      sh: (screen.h / box.h) * height,
    };
  },

  /* Copy a member's part of the group canvas into its cell, turned back by the monitor's turn: a monitor turned
     90° clockwise shows its signal's left edge at the top, so the signal holds the picture turned 90° the other
     way. */
  drawMember(ctx, canvas, crop, rect, rotate, alpha = 1, operation = 'source-over') {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = operation;
    ctx.filter = 'none';
    ctx.translate(rect.x + rect.w / 2, rect.y + rect.h / 2);
    ctx.rotate((-rotate * Math.PI) / 180);
    const sideways = rotate === 90 || rotate === 270;
    const w = sideways ? rect.h : rect.w;
    const h = sideways ? rect.w : rect.h;
    ctx.drawImage(canvas, crop.sx, crop.sy, crop.sw, crop.sh, -w / 2, -h / 2, w, h);
    ctx.restore();
  },
};
