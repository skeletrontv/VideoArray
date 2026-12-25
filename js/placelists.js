/* placelists.js: lists of places for the maps (Land: Any city, place or list): reads them from files or typed lines, finds
 * where each is, and works out which maps they need and in what order those come.
 *
 * Defines: GEN_ORDERS, PlaceLists
 *
 * A list is text, a place a line (gen.listText), whatever it came from:
 *   Paris                             a town, or a part of one ("Mile End, Montreal")
 *   Club Soda, 45.5098, -73.5631      a name and its position; a Google Maps link and 45°30'35"N 73°33'47"W do too
 *   Club Soda | 1225 Saint-Laurent, Montreal     a name, then what to look for
 *   # not a place
 * PlaceLists.read(file) → such text from .txt, .csv, .tsv, .kml, .kmz, .geojson, .json or .gpx.
 * PlaceLists.resolve(lines) → { spots, lost }: towns from the app's own list (Cities), parts of towns from the map's tiles.
 * PlaceLists.lookUp(lines) asks Photon (photon.komoot.io, OpenStreetMap's addresses) for those not found that way: the one
 * thing here that sends what was typed anywhere, and only when asked to.
 *
 * What is found goes in gen.spots: { name, lat, lon, where (its town), typed (its line, if that has no position) }.
 * With gen.roam, places that don't fit on one map get more maps (`route`); GenTour goes from one to the next, a place a
 * cycle. gen.order 'listed' takes them in the order of the list (`turn`), 'mixed' as the zoom-in map picks (GenSeek.tour).
 */
'use strict';

const GEN_ORDERS = { listed: 'As listed', mixed: 'Mixed' };

const PlaceLists = {
  FILES: '.txt,.csv,.tsv,.kml,.kmz,.geojson,.json,.gpx',
  LONGEST: 30000, // characters of a list
  MAPS: 40, //       maps a list may need
  WIDE: 200, //      km: places within this all go on one map
  APART: 60, //      …else those within this of each other
  LEAST: 20, //      km across a map with only a place or two
  SERVER: 'https://photon.komoot.io/api/',
  EVERY: 1100, //    ms between questions to it (it is there for the odd search)

  /* ── reading files ── */

  async read(file) {
    const bytes = await file.arrayBuffer();
    if (new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength)).join() === '80,75') {
      const kml = await this.unpack(bytes);
      if (!kml) throw new Error('This is not a KMZ file. (A spreadsheet: save it as CSV.)');
      return this.lines(Cities.spots(kml));
    }
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder('windows-1252').decode(bytes); // (Excel's CSV)
    }
    const start = text.trimStart();
    if (/\.gpx$/i.test(file.name)) return this.lines(this.gpx(text));
    if (start.startsWith('<') || /\.km[lz]$/i.test(file.name)) return this.lines(Cities.spots(text));
    if (/^[[{]/.test(start) && /\.(geo)?json$/i.test(file.name)) return this.json(text);
    return this.table(text, /\.[ct]sv$/i.test(file.name));
  },

  /* spots as lines */
  lines: (spots) =>
    spots.map(({ name, lat, lon }) => [name.replace(/\s+/g, ' ').trim(), lat, lon].filter((v) => v !== '').join(', ')).join('\n'), // prettier-ignore

  /* the KML in a KMZ (a zip), or '' */
  async unpack(bytes) {
    const view = new DataView(bytes);
    let end = bytes.byteLength - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) return '';
    let at = view.getUint32(end + 16, true);
    for (let n = view.getUint16(end + 10, true); n > 0 && at + 46 <= end; n--) {
      const [packed, size] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true)];
      const [name, extra, note] = [28, 30, 32].map((o) => view.getUint16(at + o, true));
      const from = view.getUint32(at + 42, true);
      if (/\.kml$/i.test(new TextDecoder().decode(new Uint8Array(bytes, at + 46, name)))) {
        const start = from + 30 + view.getUint16(from + 26, true) + view.getUint16(from + 28, true);
        const part = new Blob([new Uint8Array(bytes, start, size)]);
        const out = packed ? part.stream().pipeThrough(new DecompressionStream('deflate-raw')) : part;
        return new Response(out).text();
      }
      at += 46 + name + extra + note;
    }
    return '';
  },

  gpx(text) {
    const page = new DOMParser().parseFromString(text, 'application/xml');
    if (page.getElementsByTagName('parsererror').length) throw new Error('This is not a GPX file');
    return [...page.getElementsByTagNameNS('*', 'wpt')]
      .map((one) => {
        const title = [...one.children].find(({ localName }) => localName === 'name');
        const [lat, lon] = ['lat', 'lon'].map((key) => parseFloat(one.getAttribute(key)));
        return Cities.spot({ name: title ? title.textContent : '', lat, lon });
      })
      .filter(Boolean);
  },

  /* GeoJSON's points (Google's saved places too), or a plain list of names or of { name, lat, lon } */
  json(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('This JSON file can’t be read');
    }
    const list = Array.isArray(data) ? data : data.features || data.places || data.locations || [];
    if (!Array.isArray(list)) return '';
    return list
      .map((one) => {
        if (typeof one === 'string') return one.replace(/\s+/g, ' ');
        if (!one || typeof one !== 'object') return '';
        const about = one.properties || one;
        const inner = about.location && typeof about.location === 'object' ? about.location : {};
        const point = one.geometry && one.geometry.type === 'Point' ? one.geometry.coordinates : [];
        const cell = { address: inner.address };
        for (const [key, value] of Object.entries(about))
          if (['string', 'number'].includes(typeof value)) cell[this.column(key)] ??= String(value);
        if (one.geometry && !point.length) return ''; // (a line or an area)
        if (point.length) [cell.lon, cell.lat] = point.map(String);
        cell.name ??= inner.name;
        return this.line(cell);
      })
      .filter(Boolean)
      .join('\n');
  },

  COLUMNS: {
    lat: ['lat', 'latitude', 'y'],
    lon: ['lon', 'lng', 'long', 'longitude', 'x'],
    name: ['name', 'title', 'venue', 'place', 'location', 'label', 'nom', 'lieu'],
    address: ['address', 'street', 'adresse', 'street address', 'full address'],
    city: ['city', 'town', 'ville'],
    region: ['region', 'state', 'province'],
    country: ['country', 'pays'],
    wkt: ['wkt', 'coordinates', 'coords', 'position', 'gps'],
  },
  /* which of those a column's title is, or '' */
  column(title) {
    const word = Cities.fold(title);
    return Object.keys(this.COLUMNS).find((key) => this.COLUMNS[key].includes(word)) || '';
  },

  /* A spreadsheet's text as lines, by its columns' titles if the first row has them; any other text as it is. */
  table(text, file = false) {
    text = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
    const first = text.split('\n').find((line) => line.trim()) || '';
    const count = (mark) => first.split(mark).length;
    const mark = ['\t', ';', ','].reduce((a, b) => (count(b) > count(a) ? b : a));
    const rows = this.rows(text, mark);
    const heads = (rows[0] || []).map((title) => this.column(title));
    const has = (key) => heads.includes(key);
    const titled = heads.filter(Boolean).length > 1 || has('wkt') || (file && heads.length === 1 && heads[0]);
    if (!titled && !file && mark !== '\t') return text;
    // (45,5 is a number where commas don't part the columns)
    const plain = (cell) => (mark !== ',' && /^-?\d+,\d+$/.test(cell) ? cell.replace(',', '.') : cell);
    if (!titled) return rows.map((row) => row.map(plain).filter(Boolean).join(', ')).join('\n');
    return rows
      .slice(1)
      .map((row) => {
        const cell = {};
        heads.forEach((key, i) => key && row[i] && (cell[key] ??= plain(row[i])));
        return this.line(cell);
      })
      .filter(Boolean)
      .join('\n');
  },

  rows(text, mark) {
    const out = [];
    let row = [];
    let cell = '';
    let quoted = false;
    const end = () => (row.push(cell.replace(/\s+/g, ' ').trim()), (cell = ''));
    for (let i = 0; i <= text.length; i++) {
      const c = text[i];
      if (quoted && c !== undefined) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') cell += text[++i];
        else quoted = false;
      } else if (c === '"' && !cell.trim()) [quoted, cell] = [true, ''];
      else if (c === mark) end();
      else if (c === '\n' || c === undefined) {
        end();
        if (row.some(Boolean)) out.push(row);
        row = [];
      } else cell += c;
    }
    return out;
  },

  /* a row's cells as a line of a list, '' if there is nothing to go by */
  line({ name = '', lat, lon, wkt, address, city, region, country }) {
    name = name.replace(/\s+/g, ' ').trim();
    const point = /POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)/i.exec(wkt || '');
    if (point) [lon, lat] = [point[1], point[2]];
    else if (wkt && this.position(wkt)) ({ lat, lon } = this.position(wkt));
    const numbers = [lat, lon].every((v) => v !== undefined && v !== '' && Number.isFinite(Number(v)));
    if (numbers) return [name, lat, lon].filter((v) => v !== '').join(', ');
    const rest = [address, city, region, country].filter(Boolean);
    if (!address) return [name, ...rest].filter(Boolean).join(', ');
    return [name, rest.join(', ')].filter(Boolean).join(' | ');
  },

  /* ── lines ── */

  /* the lines of a list that say something, each once */
  split(text) {
    const some = this.table(String(text || '').slice(0, this.LONGEST)).split('\n');
    const lines = some.map((line) => line.replace(/\s+/g, ' ').trim());
    return [...new Set(lines.filter((line) => line && !/^#(\s|$)/.test(line)))];
  },

  /* a position somewhere in a text → { lat, lon, rest: the text without it }, or null */
  position(text) {
    const give = (lat, lon, found) => ({
      lat,
      lon,
      rest: text.replace(found, ' ').replace(/^[\s,;:|]+|[\s,;:|]+$|\s+[-–]\s*$/g, '').replace(/\s+/g, ' '), // prettier-ignore
    });
    // a link to Google Maps: the place it's of, else the middle of its map
    const link = /https?:\/\/\S+/.exec(text);
    if (link) {
      const at =
        /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(link[0]) ||
        /[@=/](-?\d+\.\d+),(?:\+|%20)?(-?\d+\.\d+)/.exec(link[0].replace(/%2C/gi, ','));
      if (!at) return null;
      const out = give(Number(at[1]), Number(at[2]), link[0]);
      const name = /\/place\/([^/@]+)/.exec(link[0]);
      try {
        if (!out.rest && name) out.rest = decodeURIComponent(name[1].replace(/\+/g, ' '));
      } catch {} // (no name then)
      if (this.position(out.rest)) out.rest = '';
      return out;
    }
    const part = `(\\d+(?:\\.\\d+)?)\\s*°?\\s*(?:(\\d+(?:\\.\\d+)?)\\s*['′’]\\s*)?(?:(\\d+(?:\\.\\d+)?)\\s*(?:["″”]|'')\\s*)?`;
    const both = new RegExp(`(?<![\\w.])${part}([NS])\\b[\\s,;]*${part}([EWO])\\b`, 'i').exec(text);
    if (both) {
      const angle = (i) => Number(both[i]) + Number(both[i + 1] || 0) / 60 + Number(both[i + 2] || 0) / 3600;
      const [south, west] = [/s/i.test(both[4]), /[wo]/i.test(both[8])];
      return give(angle(1) * (south ? -1 : 1), angle(5) * (west ? -1 : 1), both[0]);
    }
    const number = '(-?\\d{1,3}(?:\\.\\d+)?)';
    const last = new RegExp(`(?:^|[\\s,;:|(])${number}\\s*[,;]\\s*${number}\\s*\\)?\\s*$`).exec(text);
    const first = new RegExp(`^\\(?${number}\\s*[,;]\\s*${number}(?=[\\s,;:|)])`).exec(text);
    const alone = new RegExp(`^\\(?${number}[\\s,;]+${number}\\)?$`).exec(text);
    // (whole numbers beside a name are more likely a street's)
    const found = alone || [last, first].find((one) => one && /\./.test(one[1] + one[2]));
    return found ? give(Number(found[1]), Number(found[2]), found[0]) : null;
  },

  /* → { spot } for a line with a position, { name, ask } for one to look for, or { wrong: why } */
  parse(line) {
    const at = this.position(line);
    if (at) {
      const spot = Cities.spot({ name: at.rest, lat: at.lat, lon: at.lon });
      return spot ? { spot } : { wrong: 'no such position' };
    }
    if (/^https?:/.test(line)) return { wrong: 'no position in this link' };
    const [name, ...more] = line.split('|').map((part) => part.trim());
    const ask = more.join(', ') || name;
    // (called what comes before the first comma, a number with what follows it)
    const short = /^(\d+\s*,)?[^,]*/.exec(name || ask)[0].trim();
    return { name: more.length && name ? name : short, ask };
  },

  /* ── finding ── */

  /* Every line's place: from its position, from those found before (`known`: a recipe's spots), or by its name.
     → { spots, lost: Map(line → why) } */
  async resolve(lines, known = []) {
    const before = new Map(known.filter(({ typed }) => typed).map((one) => [one.typed, one]));
    const lost = new Map();
    const spots = [];
    const some = lines.slice(0, Cities.MOST);
    for (const line of lines.slice(Cities.MOST)) lost.set(line, `only the first ${Cities.MOST}`);
    const found = await Promise.all(some.map((line) => before.get(line) || this.one(line)));
    found.forEach((one, i) => {
      if (one.lost) lost.set(some[i], one.lost);
      else spots.push(one);
    });
    await this.name(spots);
    return { spots, lost };
  },

  async one(line) {
    const { spot, name, ask, wrong } = this.parse(line);
    if (spot) return spot;
    if (wrong) return { lost: wrong };
    try {
      const town = await Cities.find(ask, true);
      if (!town) return { lost: 'not found' };
      const part = town.part && (await CityMap.whereabouts(town.part, town));
      if (town.part && !part) return { lost: `no such part of ${town.name} in the map` };
      const { lat, lon } = part || town.town || town;
      const where = part ? town.name : town.where;
      return Cities.spot({ name, lat, lon, where, typed: line });
    } catch {
      return { lost: 'no connection' };
    }
  },

  /* the town each place is in or near, where that isn't known */
  async name(spots) {
    const list = await Cities.list().catch(() => null);
    if (!list) return;
    for (const spot of spots) spot.where ||= Cities.nearest(list, spot).slice(0, 60);
  },

  /* Ask Photon for lines nobody knows, one after the other → { spots, lost } (`step(done)` after each) */
  async lookUp(lines, step = () => {}) {
    const lost = new Map();
    const spots = [];
    for (const [i, line] of lines.entries()) {
      if (i) await new Promise((go) => setTimeout(go, this.EVERY));
      const { name, ask } = this.parse(line);
      try {
        const answer = await fetch(`${this.SERVER}?limit=1&q=${encodeURIComponent(ask)}`, {
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        });
        if (!answer.ok) throw new Error(`Photon answered ${answer.status}`);
        const [best] = (await answer.json()).features || [];
        const [lon, lat] = best ? best.geometry.coordinates : [];
        const { city, state, country, street, housenumber, name: called } = best ? best.properties : {};
        const there = [called || [housenumber, street].filter(Boolean).join(' '), city || state || country];
        const where = [...new Set(there.filter(Boolean))].join(' · ');
        const spot = Cities.spot({ name, lat, lon, where, typed: line });
        if (spot) spots.push(spot);
        else lost.set(line, 'not found online either');
      } catch (error) {
        console.warn('No answer from Photon:', error);
        lost.set(line, 'no answer');
      }
      step(i + 1);
    }
    return { spots, lost };
  },

  /* a recipe's list as text (one from a KML file of before there were lists has none) */
  text: (gen) => gen.listText || PlaceLists.lines(gen.spots),

  /* a recipe's lines with where each is → [{ line, name, spot }] */
  status(gen) {
    const typed = new Map(gen.spots.filter((one) => one.typed).map((one) => [one.typed, one]));
    const key = ({ name, lat, lon }) => [name, lat, lon].join('|');
    const placed = new Map(gen.spots.map((one) => [key(one), one]));
    return this.split(this.text(gen)).map((line) => {
      if (typed.has(line)) return { line, name: typed.get(line).name, spot: typed.get(line) };
      const { spot, name } = this.parse(line);
      return { line, name: spot ? spot.name : name || line, spot: (spot && placed.get(key(spot))) || null };
    });
  },

  /* ── which maps, and when ── */

  routes: new WeakMap(), // a recipe's spots → { key, route }

  /* The maps of a list that needs more than one → { maps: [{ at, km, cityName, town, spots, slots }], runs: [{ map, from,
     count }] (the order they come in, in places), total }, or null: one map does. `slots`: its places' turns. */
  route(gen) {
    if (!gen.roam || gen.land !== 'city' || !gen.spots.length) return null;
    const key = [gen.city && [gen.at, gen.km, gen.cityName], gen.order].join('|');
    let kept = this.routes.get(gen.spots);
    if (!kept || kept.key !== key) {
      kept = { key, route: this.plan(gen) };
      this.routes.set(gen.spots, kept);
    }
    return kept.route;
  },

  plan({ spots, city, at, km, cityName, town, order }) {
    const groups = [];
    let left = spots.map((spot, i) => ({ spot, i }));
    const typed = city && Places.parse(at);
    if (typed) {
      const on = left.filter(({ spot }) => this.on(spot, typed, km));
      left = left.filter((one) => !on.includes(one));
      if (!left.length) return null;
      if (on.length) groups.push({ list: on, map: { at, km, cityName, town } });
    } else if (this.across(spots) <= this.WIDE) return null;
    const own = groups.length;
    for (const one of left) {
      const near = groups
        .slice(own)
        .find(({ list }) => this.across([...list.map(({ spot }) => spot), one.spot]) <= this.APART);
      if (near) near.list.push(one);
      else if (groups.length < this.MAPS) groups.push({ list: [one] });
    }
    const maps = groups.map(({ list, map }) => ({
      ...(map || this.map(list.map(({ spot }) => spot))),
      list,
    }));
    const turns = maps
      .flatMap(({ list }, map) => list.map(({ i }) => ({ map, i })))
      .sort((a, b) => (order === 'listed' ? a.i - b.i : 0));
    const runs = [];
    turns.forEach(({ map }, from) => {
      if (runs.length && runs.at(-1).map === map) runs.at(-1).count++;
      else runs.push({ map, from, count: 1 });
    });
    return {
      maps: maps.map(({ list, ...map }, n) => ({
        ...map,
        spots: list.map(({ spot }) => spot),
        slots: turns.flatMap((turn, k) => (turn.map === n ? [k] : [])),
      })),
      runs,
      total: turns.length,
    };
  },

  /* a map round places: where, how wide, and called what most of them say */
  map(spots) {
    const { lat, lon, km } = Cities.around(spots);
    // (a town says its region and country, whatever else the town it's in)
    const names = spots.map(({ where, name }) =>
      !where || where.includes(',') ? name : where.split(' · ').pop()
    );
    const often = (name) => names.filter((one) => one === name).length;
    const single = spots.length === 1 && spots[0].name;
    return {
      at: `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
      km: Math.max(spots.length > 2 ? 6 : this.LEAST, km),
      cityName: single || names.reduce((a, b) => (often(b) > often(a) ? b : a)),
      town: null,
    };
  },
  across(spots) {
    const lons = spots.map(({ lon }) => lon);
    if (Math.max(...lons) - Math.min(...lons) > 20) return Infinity;
    return Cities.around(spots, Infinity).km;
  },
  on(spot, at, km) {
    return CityMap.onto({ ...at, km })(spot.lat, spot.lon).every((v) => v > 0.02 && v < 0.98);
  },

  /* beats that a list in its order takes, a few times over: counted from there it begins with its first place (0: no such
     list, or another's land) */
  lap(gen) {
    if (gen.order !== 'listed' || gen.land !== 'city' || !gen.spots.length || gen.link) return 0;
    const route = this.route(gen);
    const at = Places.parse(gen.at);
    const alone = () => (at ? gen.spots.filter((spot) => this.on(spot, at, gen.km)).length : 0);
    const cycles = route ? (GenTour.stepped(gen) ? route.total : route.runs.length) : alone();
    const beats = Math.max(1, cycles) * GenTour.beats(gen);
    return beats * Math.ceil(64 / beats);
  },

  /* whose turn it is in cycle n on a land of a list in its order (land.listed); for another map's place, the last one here */
  turn({ listed: { list, total } }, n) {
    const slot = mod(n, total);
    return list.findLast((one) => one.slot <= slot) || list.at(-1);
  },

  /* ── keeping the maps ── */

  kept: new Set(), //     keys (CityMap.key) known to be all in this browser
  failed: new Map(), //   …that couldn't be downloaded → when (performance.now)
  gathering: '', //       the one being downloaded
  again: false,

  /* the recipes of all of a list's maps */
  maps(gen) {
    const route = this.route(gen);
    return route ? route.maps.map((map) => ({ ...gen, ...map, roam: false, of: route.total })) : [gen];
  },

  /* Download what the browser hasn't got of a list's maps, one after the other, ahead of their turn. (Kept only: no land is
     made, which takes the page's time.) */
  async gather(gen) {
    if (this.gathering) return void (this.again = gen);
    for (const one of this.maps(gen)) {
      const key = CityMap.key(one);
      if (!key || this.kept.has(key) || performance.now() - (this.failed.get(key) ?? -1e9) < 20000) continue;
      this.gathering = key;
      try {
        await CityMap.gather(key);
        this.kept.add(key);
        this.failed.delete(key);
      } catch (error) {
        console.warn(`No map of ${one.cityName}:`, error);
        this.failed.set(key, performance.now());
      }
      UI.nextFrame('place', () => UI.refreshPlace());
      if (this.again) break;
    }
    this.gathering = '';
    const next = this.again;
    this.again = false;
    if (next) await this.gather(next);
    UI.nextFrame('place', () => UI.refreshPlace());
  },
};
