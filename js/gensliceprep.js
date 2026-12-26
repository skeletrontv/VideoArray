/* gensliceprep.js: what the Picture slices style (genslices.js) works out about a picture, once, when it is loaded.
 *
 * Defines: slicePrep
 *
 * It runs in a worker started from its own source text (GenSlices.startWorker), or on the page for a render, so it may use
 * nothing from outside itself.
 */
'use strict';

/* `data`: RGBA pixels, w × h. → {
     side, pixels: side² RGBA for a texture, the picture stretched into a square, its first row on top: red the brightness, spread out over
       0–1 so every slice of it has something in it; green the outline drawing; blue the windows: 0 none, else 1–255, a number of its own each
     small: the same three, coarse × coarse × 3 bytes (what the flash limit measures with)
     sides: [left, right, top, bottom], how bright that edge is
     spots: [x, y] places worth a close-up, 0–1
     windows: how many }
   Lengths are for a picture 1920 long, as they were found to look right, and scaled to this one. */
function slicePrep(data, w, h, side, coarse) {
  const n = w * h;
  const long = Math.max(w, h) / 1920;
  const clip = (v, low = 0, high = 1) => (v < low ? low : v > high ? high : v);
  const LEVELS = 1024;

  /* the brightness: stretched between its darkest and lightest, half of it evened out over the picture */
  const grey = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const at = i * 4;
    const solid = data[at + 3] / 255; // (what's see-through is laid over black)
    grey[i] = ((0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2]) / 255) * solid;
  }
  const histogram = (values) => {
    const counts = new Float64Array(LEVELS);
    for (let i = 0; i < n; i++) counts[Math.round(clip(values[i]) * (LEVELS - 1))]++;
    for (let i = 1; i < LEVELS; i++) counts[i] += counts[i - 1];
    return counts;
  };
  const percentile = (counts, share) => {
    let i = 0;
    while (i < LEVELS - 1 && counts[i] < share * n) i++;
    return i / (LEVELS - 1);
  };
  const plain = histogram(grey);
  const low = percentile(plain, 0.005);
  const range = Math.max(0.02, percentile(plain, 0.997) - low);
  const spread = grey.map((v) => clip((v - low) / range));
  const below = histogram(spread);
  const light = spread.map((s) => {
    const evened = below[Math.round(s * (LEVELS - 1))] / n;
    return (0.5 * Math.pow(s, 0.75) + 0.5 * evened) * clip((s - 0.02) / 0.05);
  });

  /* three box blurs are as good as a round one; `sigma` in pixels */
  const blur = (values, sigma) => {
    let from = Float32Array.from(values);
    let to = new Float32Array(n);
    const pass = (r, count, length, step, next) => {
      const share = 1 / (2 * r + 1);
      for (let line = 0; line < count; line++) {
        const start = line * next;
        const end = start + (length - 1) * step;
        let sum = from[start] * r;
        for (let i = 0; i < r; i++) sum += from[Math.min(start + i * step, end)];
        for (let i = 0; i < length; i++) {
          sum += from[Math.min(start + (i + r) * step, end)];
          to[start + i * step] = sum * share;
          sum -= from[Math.max(start + (i - r) * step, start)];
        }
      }
      [from, to] = [to, from];
    };
    // the three widths that together come closest to sigma
    const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
    const lower = 2 * Math.floor((ideal - 1) / 2) + 1;
    const wide = Math.round((12 * sigma * sigma - 3 * lower * lower - 12 * lower - 9) / (-4 * lower - 4));
    for (let k = 0; k < 3; k++) {
      const r = (k < wide ? lower - 1 : lower + 1) / 2;
      if (r < 1) continue;
      pass(r, h, w, 1, w);
      pass(r, w, h, w, 1);
    }
    return from;
  };

  /* a line drawing: mostly paper, and hardly anything between paper and ink */
  const share = (from, to) =>
    (below[Math.round(to * (LEVELS - 1))] - below[Math.round(from * (LEVELS - 1))]) / n;
  const drawing = share(0.7, 1) > 0.55 && share(0.35, 0.7) < 0.12;

  /* the outline: the ridges of how steep the brightness is, where they stand out from what's round them */
  const outline = new Float32Array(n);
  if (drawing) for (let i = 0; i < n; i++) outline[i] = clip((0.62 - spread[i]) / 0.3);
  else {
    // contrast evened out tile by tile first (CLAHE: 8 × 8 of them, no level counted more than 3 times the average)
    const TILES = 8;
    const maps = [];
    for (let ty = 0; ty < TILES; ty++)
      for (let tx = 0; tx < TILES; tx++) {
        const counts = new Float64Array(256);
        const [x0, x1] = [tx, tx + 1].map((t) => Math.floor((t * w) / TILES));
        const [y0, y1] = [ty, ty + 1].map((t) => Math.floor((t * h) / TILES));
        const size = Math.max(1, (x1 - x0) * (y1 - y0));
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) counts[Math.round(clip(grey[y * w + x]) * 255)]++;
        const most = (3 * size) / 256;
        let over = 0;
        for (let i = 0; i < 256; i++)
          if (counts[i] > most) {
            over += counts[i] - most;
            counts[i] = most;
          }
        let sum = 0;
        maps.push(counts.map((count) => (sum += (count + over / 256) / size)));
      }
    const even = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      const fy = clip(((y + 0.5) * TILES) / h - 0.5, 0, TILES - 1);
      const ty = Math.min(TILES - 2, Math.floor(fy));
      for (let x = 0; x < w; x++) {
        const fx = clip(((x + 0.5) * TILES) / w - 0.5, 0, TILES - 1);
        const tx = Math.min(TILES - 2, Math.floor(fx));
        const v = Math.round(clip(grey[y * w + x]) * 255);
        const at = ty * TILES + tx;
        const top = maps[at][v] + (maps[at + 1][v] - maps[at][v]) * (fx - tx);
        const under = maps[at + TILES][v] + (maps[at + TILES + 1][v] - maps[at + TILES][v]) * (fx - tx);
        even[y * w + x] = top + (under - top) * (fy - ty);
      }
    }
    for (const [sigma, weight] of [
      [1.6, 1],
      [3.2, 0.8],
    ]) {
      const soft = blur(even, Math.max(0.9, sigma * long));
      const steep = new Float32Array(n);
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const [a, b, c] = [soft[i - w - 1], soft[i - w], soft[i - w + 1]];
          const [d, e] = [soft[i - 1], soft[i + 1]];
          const [f, g, j] = [soft[i + w - 1], soft[i + w], soft[i + w + 1]];
          steep[i] = Math.hypot(3 * (c - a + j - f) + 10 * (e - d), 3 * (f - a + j - c) + 10 * (g - b));
        }
      const usual = blur(steep, Math.max(6, 40 * long));
      // the steepest of the 5 × 5 round each: along the rows, then down
      const across = new Float32Array(n);
      for (let y = 0; y < h; y++)
        for (let x = 2; x < w - 2; x++) {
          const i = y * w + x;
          across[i] = Math.max(steep[i - 2], steep[i - 1], steep[i], steep[i + 1], steep[i + 2]);
        }
      for (let y = 2; y < h - 2; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const top = Math.max(across[i - 2 * w], across[i - w], across[i], across[i + w], across[i + 2 * w]);
          if (!(top > 0)) continue;
          const ridge = clip((steep[i] / top - 0.78) / 0.2);
          const stands = clip((steep[i] / (usual[i] + 0.25) - 0.9) / 1.1);
          outline[i] = Math.max(outline[i], weight * ridge * stands);
        }
    }
  }

  /* the windows: patches lighter than nearly all of it, neither specks nor the sky; in a drawing, paper closed in by ink */
  const soft = blur(spread, Math.max(0.9, 2 * long));
  const bar = drawing ? 0.62 : clip(percentile(below, 0.93), 0.32, 0.6);
  const [least, most] = (drawing ? [900, 150000] : [350, 60000]).map((size) => size * long * long);
  const windows = new Uint8Array(n);
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const found = [];
  for (let first = 0; first < n; first++) {
    if (seen[first] || soft[first] <= bar) continue;
    let top = 0;
    let size = 0;
    let [sumX, sumY] = [0, 0];
    const patch = [];
    stack[top++] = first;
    seen[first] = 1;
    while (top) {
      const i = stack[--top];
      const x = i % w;
      size++;
      if (size <= most) patch.push(i);
      sumX += x;
      sumY += (i - x) / w;
      for (const next of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (next >= 0 && next < n && !seen[next] && soft[next] > bar) {
          seen[next] = 1;
          stack[top++] = next;
        }
    }
    if (size < least || size > most) continue;
    found.push({ x: sumX / size / w, y: sumY / size / h, size });
    const own = 1 + ((found.length * 97) % 255); // (neighbours far apart, all of 1–255 used)
    for (const i of patch) windows[i] = own;
  }

  /* close-ups: the biggest windows; without any, where the most of the outline is */
  let spots = found
    .sort((a, b) => b.size - a.size)
    .slice(0, 6)
    .map(({ x, y }) => [x, y]);
  if (!spots.length) {
    const busy = Array.from({ length: 36 }, (_, i) => [
      ((i % 6) + 0.5) / 6,
      (Math.floor(i / 6) + 0.5) / 6,
      0,
    ]);
    for (let i = 0; i < n; i++)
      busy[Math.floor(((i % w) * 6) / w) + 6 * Math.floor((Math.floor(i / w) * 6) / h)][2] += outline[i];
    spots = busy
      .sort((a, b) => b[2] - a[2])
      .slice(0, 4)
      .map(([x, y]) => [x, y]);
  }

  /* how bright each edge is, over a fiftieth of the picture */
  const edge = (x0, y0, x1, y1) => {
    let [sum, count] = [0, 0];
    for (let y = Math.floor(y0 * h); y < y1 * h; y++)
      for (let x = Math.floor(x0 * w); x < x1 * w; x++) {
        sum += light[y * w + x];
        count++;
      }
    return sum / count;
  };
  const sides = [edge(0, 0, 0.02, 1), edge(0.98, 0, 1, 1), edge(0, 0, 1, 0.02), edge(0, 0.98, 1, 1)];

  /* into the square, and the small copy */
  const pixels = new Uint8Array(side * side * 4);
  const smooth = (values, x, y) => {
    const [fx, fy] = [clip(x, 0, w - 1), clip(y, 0, h - 1)];
    const [ix, iy] = [Math.min(w - 2, Math.floor(fx)), Math.min(h - 2, Math.floor(fy))];
    const [a, b, i] = [fx - ix, fy - iy, iy * w + ix];
    const top = values[i] + (values[i + 1] - values[i]) * a;
    return top + (values[i + w] + (values[i + w + 1] - values[i + w]) * a - top) * b;
  };
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const at = (y * side + x) * 4;
      const [px, py] = [((x + 0.5) * w) / side, ((y + 0.5) * h) / side];
      pixels[at] = Math.round(smooth(light, px - 0.5, py - 0.5) * 255);
      pixels[at + 1] = Math.round(smooth(outline, px - 0.5, py - 0.5) * 255);
      pixels[at + 2] = windows[Math.floor(py) * w + Math.floor(px)];
      pixels[at + 3] = 255;
    }
  const small = new Uint8Array(coarse * coarse * 3);
  const step = side / coarse;
  for (let y = 0; y < coarse; y++)
    for (let x = 0; x < coarse; x++) {
      const at = (y * coarse + x) * 3;
      const middle = (Math.floor((y + 0.5) * step) * side + Math.floor((x + 0.5) * step)) * 4;
      let lines = 0;
      for (let j = 0; j < step; j++)
        for (let i = 0; i < step; i++) lines += pixels[((y * step + j) * side + x * step + i) * 4 + 1];
      small[at] = pixels[middle];
      small[at + 1] = Math.round(lines / (step * step));
      small[at + 2] = pixels[middle + 2];
    }
  return { side, pixels, small, sides, spots, windows: found.length };
}
