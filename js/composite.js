/* composite.js: the grid geometry and the drawing of one composition frame.
 *
 * Defines: Layout, Compositor
 *
 * The preview and the export both draw through Compositor.frame, so what you see is what renders. The caller
 * supplies, per cell, a picture (its size and a paint function) taken from a <video> element (preview) or a
 * decoded VideoSample (export).
 *
 * 16:9→4:3 mode: take the centre 4:3 of the clip (trimming the sides, or the top and bottom of anything taller
 * than 4:3) and stretch it across the whole 16:9 frame. It looks too wide on a 16:9 screen and right on a 4:3
 * monitor that squeezes a 16:9 signal. In the code this just means "use the 4:3 crop, but treat it as 16:9".
 */
'use strict';

const Layout = {
  /* → { cellW, cellH, rects: [{ x, y, w, h }] } in output pixels, cells in reading order */
  compute(project) {
    const { width, height, cols, rows } = project;
    const gap = Math.max(0, project.gap || 0);
    const freeW = width - gap * (cols - 1);
    const freeH = height - gap * (rows - 1);
    let cellW = freeW / cols;
    let cellH = freeH / rows;
    if (project.cellShape === '16:9') {
      cellW = Math.min(cellW, (cellH * 16) / 9);
      cellH = (cellW * 9) / 16;
    }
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
    return { cellW, cellH, rects };
  },

  /* The output size that fits the grid exactly with 16:9 cells at the current width. */
  heightForWidth(project) {
    const gap = Math.max(0, project.gap || 0);
    const cellW = (project.width - gap * (project.cols - 1)) / project.cols;
    const height = ((cellW * 9) / 16) * project.rows + gap * (project.rows - 1);
    return Math.round(height / 2) * 2; // video encoders want even sizes
  },
};

const Compositor = {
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

  /* Draw a whole frame. `pictureFor(index)` → { width, height, paint(sx, sy, sw, sh, dx, dy, dw, dh) } or null
     for a cell with nothing to show. */
  frame(ctx, project, layout, pictureFor) {
    ctx.fillStyle = project.background || '#000';
    ctx.fillRect(0, 0, project.width, project.height);
    for (let i = 0; i < layout.rects.length; i++) {
      const picture = pictureFor(i);
      if (!picture || !picture.width || !picture.height) continue;
      const p = this.placement(picture.width, picture.height, layout.rects[i], project.cells[i], project);
      picture.paint(p.sx, p.sy, p.sw, p.sh, p.dx, p.dy, p.dw, p.dh);
    }
  },
};
