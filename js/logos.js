/* logos.js: logos over the cells or the whole frame, and image cells (a logo on a colour, like a channel ident).
 *
 * Defines: LOGO_POSITIONS, Logos
 *
 * project.logos (see Project.logoDefaults) says which image or image folder, where, how big, in what colour and
 * when. Compositor.finish calls Logos.draw twice: once under the Look's textures (grain, dust, scanlines and the
 * frame's vignette go over the logo, so it sits in the footage) and once over them, and only the pass that
 * matches `layer` draws. Image cells are drawn by Compositor.cells through Logos.drawCell.
 *
 * Which logo shows and how visible it is depends only on the settings, the cell and the time, with randomness
 * from project.logos.seed, so the render matches the preview.
 */
'use strict';

/* 9-point placement: [x, y] as 0 (left/top), 0.5 (middle) or 1 (right/bottom) */
const LOGO_POSITIONS = {
  tl: [0, 0],
  tc: [0.5, 0],
  tr: [1, 0],
  ml: [0, 0.5],
  mc: [0.5, 0.5],
  mr: [1, 0.5],
  bl: [0, 1],
  bc: [0.5, 1],
  br: [1, 1],
};

const Logos = {
  /* Does this cell get a logo? ('all': unless the cell says off; 'chosen': only cells set to on) */
  onCell(cell, project) {
    const logos = project.logos;
    if (!logos.on || logos.scope === 'frame') return false;
    return logos.scope === 'chosen' ? cell.logo === 'on' : cell.logo !== 'off';
  },

  isImageSource(source) {
    return !!source && (source.kind === 'image' || source.kind === 'images');
  },

  /* → { image, alpha, entrance (0–1, 1 = fully in) } or null, for cell `index` (−1: the whole frame) */
  state(project, index, time) {
    const logos = project.logos;
    const list = Images.listFor(logos.source);
    if (!list.length) return null;
    const every = Math.max(0.25, logos.every);
    let appearance = 0;
    let local = 0; // seconds since this appearance started
    let hold = Infinity;

    if (logos.timing === 'always') {
      appearance = list.length > 1 ? Math.floor(time / every) : 0;
      local = list.length > 1 ? time - appearance * every : time;
    } else if (logos.timing === 'interval') {
      // cells take turns unless every cell shows the same logo at once
      const shift = logos.cycle === 'same' || index < 0 ? 0 : ((index * 0.618034) % 1) * every;
      const position = time + every - shift;
      appearance = Math.floor(position / every);
      local = position - appearance * every;
      hold = Math.min(Math.max(0.1, logos.hold), every);
    } else if (logos.timing === 'swaps') {
      const cell =
        index >= 0 ? project.cells[index] : project.cells.find((c) => Schedule.swapsOn(c, project));
      const swap = cell ? Schedule.lastSwap(cell, time, project) : null;
      if (!swap) return null;
      appearance = swap.index;
      local = time - swap.time;
      hold = Math.max(0.1, logos.hold);
    } else if (logos.timing === 'beats') {
      const beat = typeof Sound !== 'undefined' && Sound.lastBeat ? Sound.lastBeat(project, time) : null;
      if (!beat) return null;
      appearance = beat.index;
      local = time - beat.time;
      hold = Math.max(0.05, logos.hold);
    }
    if (local < 0 || local > hold) return null;

    // which logo: the same for every cell, in turn across the cells, or random per cell
    let pick = appearance;
    if (logos.cycle === 'sequence' && index >= 0) pick = appearance + index;
    else if (logos.cycle === 'random') {
      pick = Math.floor(
        seededRandom((logos.seed ^ Math.imul(appearance + 1, 0x9e3779b1) ^ (index + 7)) >>> 0)() * 1e6
      );
    }
    const image = list[((pick % list.length) + list.length) % list.length];

    const fade = Math.max(0, logos.fade);
    const entrance = fade > 0 ? clamp(local / fade, 0, 1) : 1;
    const exit = fade > 0 && hold !== Infinity ? clamp((hold - local) / fade, 0, 1) : 1;
    const alpha = logos.entrance === 'cut' ? 1 : Math.min(entrance, exit);
    return { image, alpha, entrance: Math.min(entrance, exit), key: `${appearance}` };
  },

  /* the picture to draw for an image, in the chosen colour */
  picture(image, colour, tint) {
    if (colour === 'white') return Images.tinted(image, '#ffffff');
    if (colour === 'black') return Images.tinted(image, '#000000');
    if (colour === 'tint') return Images.tinted(image, tint);
    return image.bitmap;
  },

  /* Draw the logos of one pass ('under' or 'over') over every cell or the whole frame. */
  draw(ctx, project, layout, time, pass) {
    const logos = project.logos;
    if (!logos.on || logos.layer !== pass) return;
    if (logos.scope === 'frame') {
      this.drawOne(ctx, project, { x: 0, y: 0, w: project.width, h: project.height }, -1, time);
      return;
    }
    layout.rects.forEach((rect, index) => {
      if (!rect) return;
      const cell = project.cells[index];
      if (this.onCell(cell, project) && !this.isImageSource(cell.source))
        this.drawOne(ctx, project, rect, index, time);
    });
  },

  /* Draw one logo into `rect` (a cell, or the whole frame with `index` -1): placed, sized and coloured by the
     Logos settings, and faded in or brought in with its entrance. */
  drawOne(ctx, project, rect, index, time) {
    const state = this.state(project, index, time);
    if (!state || state.alpha <= 0) return;
    const logos = project.logos;
    const { image } = state;
    const picture = this.picture(image, logos.colour, logos.tint);
    const w = rect.w * clamp(logos.size, 0.02, 1);
    const h = (w * image.height) / image.width;
    const margin = rect.h * logos.margin;
    const [px, py] = LOGO_POSITIONS[logos.position] || LOGO_POSITIONS.br;
    const x = rect.x + margin + (rect.w - 2 * margin - w) * px;
    const y = rect.y + margin + (rect.h - 2 * margin - h) * py;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    ctx.globalAlpha = clamp(logos.opacity * state.alpha, 0, 1);
    ctx.globalCompositeOperation = (BLEND_MODES[logos.blend] || BLEND_MODES.crossfade)[1];
    const k = state.entrance;
    if (logos.entrance === 'glitch' && k < 1) {
      // slices jump about until it settles
      const random = Effects.random(project, index + 1000, Math.floor(time * project.fps + 1e-6), 21);
      const slices = 6;
      for (let i = 0; i < slices; i++) {
        const sy = (image.height * i) / slices;
        const dy = (h * i) / slices;
        const shift = (random() - 0.5) * w * 0.4 * (1 - k);
        if (random() < 0.15 * (1 - k)) continue;
        ctx.drawImage(
          picture,
          0,
          sy,
          image.width,
          image.height / slices,
          x + shift,
          y + dy,
          w,
          h / slices + 0.5
        );
      }
    } else if (logos.entrance === 'crt' && k < 1) {
      // opens from a bright line, like a CRT warming up
      const open = k < 0.4 ? 0.02 : (k - 0.4) / 0.6;
      const lineH = Math.max(1, h * open);
      ctx.drawImage(picture, x, y + (h - lineH) / 2, w, lineH);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha *= 1 - k;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y + (h - lineH) / 2, w, lineH);
    } else {
      ctx.drawImage(picture, x, y, w, h);
    }
    ctx.restore();
  },

  /* An image cell: the cell's background colour with the image on it. 'logo' fits it inside, at the logo size
     setting's share of the cell, or larger when the cell has no logo size of its own (60%). */
  drawCell(ctx, rect, cell, index, project, time) {
    const list = Images.listFor(cell.source);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = cell.imageBackground || '#000000';
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    if (!list.length) return;
    const every = Math.max(0.25, project.logos.every);
    const position = Math.max(0, time + (cell.offset || 0));
    // a folder shows each image for `every` seconds; one image drifts over a longer, back-and-forth period
    const single = list.length === 1;
    const period = single ? Math.max(every, 8) : every;
    const turn = Math.floor(position / period);
    const image = list[turn % list.length];
    const cover = cell.imageFit === 'cover';
    const share = clamp(cell.imageSize || 0.6, 0.05, 1);
    const fit = cover
      ? Math.max(rect.w / image.width, rect.h / image.height)
      : Math.min((rect.w * share) / image.width, (rect.h * share) / image.height);
    let w = image.width * fit;
    let h = image.height * fit;
    let x = rect.x + (rect.w - w) / 2;
    let y = rect.y + (rect.h - h) / 2;
    const motion = clamp(cell.imageMotion || 0, 0, 1);
    if (motion > 0) {
      // slow pan and zoom: each turn of each cell zooms in or out and drifts its own seeded way
      const random = seededRandom((cell.seed ^ Math.imul((single ? 0 : turn) + 1, 0x9e3779b1)) >>> 0);
      let progress = (position % period) / period;
      if (single) progress = 0.5 - 0.5 * Math.cos(Math.PI * 2 * (position / (period * 2)));
      const zoomIn = random() < 0.5;
      const near = 1 + 0.04 * motion;
      const far = 1 + 0.28 * motion;
      const zoom = zoomIn ? near + (far - near) * progress : far - (far - near) * progress;
      const angle = random() * Math.PI * 2;
      const reach = (zoom - 1) / 2; // stay inside the image's own edges when it fills the cell
      const along = (progress - 0.5) * 2 * reach;
      const cx = x + w / 2 + Math.cos(angle) * along * w;
      const cy = y + h / 2 + Math.sin(angle) * along * h;
      w *= zoom;
      h *= zoom;
      x = cx - w / 2;
      y = cy - h / 2;
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    ctx.drawImage(image.bitmap, x, y, w, h);
    ctx.restore();
  },
};
