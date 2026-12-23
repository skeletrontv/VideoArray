/* coastline.js: packs the world's coastlines for the globe (js/genglobe.js) into js/coastline.js.
 *
 *   node tools/places/coastline.js land-50m.json
 *
 * The file is from the npm package world-atlas (Natural Earth's land, public domain). Lines are thinned to 0.12° and
 * islands under 0.7° left out; then whole numbers of 0.05°, 7 bits a byte, as Places.numbers reads them.
 */
'use strict';
const fs = require('fs');

const THIN = 0.12;
const LEAST = 0.7;
const STEP = 0.05;

const atlas = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const { scale, translate } = atlas.transform;
const arcs = atlas.arcs.map((arc) => {
  let [x, y] = [0, 0];
  return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]]);
});
const ring = (list) =>
  list.flatMap((i, k) => (i < 0 ? [...arcs[~i]].reverse() : arcs[i]).slice(k ? 1 : 0));
const geometries = atlas.objects.land.geometries || [atlas.objects.land];
const rings = geometries.flatMap(({ type, arcs: parts }) => (type === 'Polygon' ? parts : parts.flat()).map(ring));

/* Douglas-Peucker: the points a line can't do without */
function thin(line) {
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const parts = [[0, line.length - 1]];
  while (parts.length) {
    const [a, b] = parts.pop();
    const [ax, ay] = line[a];
    const [dx, dy] = [line[b][0] - ax, line[b][1] - ay];
    const long = Math.hypot(dx, dy);
    let [most, at] = [THIN, -1];
    for (let i = a + 1; i < b; i++) {
      const [ex, ey] = [line[i][0] - ax, line[i][1] - ay];
      const off = long < 1e-9 ? Math.hypot(ex, ey) : Math.abs(ex * dy - ey * dx) / long;
      if (off > most) [most, at] = [off, i];
    }
    if (at > 0) {
      keep[at] = 1;
      parts.push([a, at], [at, b]);
    }
  }
  return line.filter((_, i) => keep[i]);
}

const wide = (line) =>
  Math.max(...[0, 1].map((c) => Math.max(...line.map((p) => p[c])) - Math.min(...line.map((p) => p[c]))));
const lines = rings.filter((line) => wide(line) > LEAST).map(thin);
const bytes = [];
const add = (v) => {
  let n = v < 0 ? -v * 2 - 1 : v * 2;
  while (n > 127) {
    bytes.push((n & 127) | 128);
    n = Math.floor(n / 128);
  }
  bytes.push(n);
};
add(lines.length);
let [x, y] = [0, 0];
for (const line of lines) {
  add(line.length);
  for (const point of line) {
    const [px, py] = point.map((v) => Math.round(v / STEP));
    add(px - x);
    add(py - y);
    [x, y] = [px, py];
  }
}
fs.writeFileSync(
  `${__dirname}/../../js/coastline.js`,
  `/* coastline.js: the world's coastlines, packed by tools/places/coastline.js from Natural Earth (public domain).
 *
 * Defines: COASTLINE
 */
'use strict';
const COASTLINE = '${Buffer.from(bytes).toString('base64')}';
`
);
console.log(lines.length, 'lines,', lines.reduce((n, l) => n + l.length, 0), 'points,', bytes.length, 'bytes');
