/* cities.js: finds a place by its name, and reads lists of places from KML files.
 *
 * Defines: Cities
 *
 * The names of the world's towns come with the app (places/cities.js, packed by tools/places/cities.py; a <script>, read
 * when a name is first typed), so nothing typed is sent anywhere.
 *
 * Cities.find('Montreal') → { name, where, lat, lon, km, part }: the biggest town of that name, narrowed down by what
 * follows it ("London, Ontario"); where the middle of a map of it is and how many km across, from how far the town
 * reaches and how many live there. `part`: a neighbourhood asked for ("Mile End, Montreal"), which the map itself finds
 * (CityMap.whereabouts). Coordinates do too. Null: no such place.
 * Cities.nearest(list, spot) → the town a place is in or near.
 *
 * Cities.spots(text) → [{ name, lat, lon }]: the points of a KML file (Google My Maps, Google Earth), each once.
 */
'use strict';

const Cities = {
  MOST: 300, // places taken from a file
  reading: null, // the promise of the list

  /* "Saint-Jérôme" → "saint jerome" */
  fold: (text) =>
    String(text)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/['’`.]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .replace(/^st /, 'saint ')
      .replace(/^ste /, 'sainte '),

  list() {
    this.reading ||= this.read().catch((error) => {
      this.reading = null;
      throw error;
    });
    return this.reading;
  },

  async read() {
    const data = await Places.script('cities');
    const [heads, names, others, packed] = await Promise.all(
      [data.heads, data.names, data.others, data.numbers].map((text) => Places.inflate(text))
    );
    const json = (bytes) => JSON.parse(new TextDecoder().decode(bytes));
    const list = {
      heads: json(heads),
      names: json(names),
      others: json(others),
      towns: [],
      called: new Map(),
    };
    const from = Places.numbers(packed);
    let at = 0;
    let n = 0;
    list.heads.forEach(([, , count], head) => {
      let [lat, lon] = [0, 0];
      for (let i = 0; i < count; i++, n++) {
        lat += from[at++];
        lon += from[at++];
        const town = { head, lat: lat / 1000, lon: lon / 1000, people: 2 ** (from[at++] / 10), sides: null };
        if (from[at++]) town.sides = [from[at++], from[at++], from[at++], from[at++]].map((v) => v / 100);
        list.towns.push(town);
        for (const name of [list.names[n], list.others[n]]) {
          const key = name && this.fold(name);
          if (!key) continue;
          if (!list.called.has(key)) list.called.set(key, []);
          list.called.get(key).push(n);
        }
      }
    });
    return list;
  },

  country(code) {
    try {
      return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
    } catch {
      return code;
    }
  },

  /* `whole`: no guesses from half a name (lists: placelists.js) */
  async find(text, whole = false) {
    const at = Places.parse(text);
    if (at) return { name: '', where: '', ...at, km: 30, part: '' };
    const list = await this.list();
    const words = String(text).split(',').map((word) => this.fold(word)).filter(Boolean); // prettier-ignore
    if (!words.length) return null;
    // the biggest town of a name in the regions and countries that go with it
    const biggest = (name, within) => {
      const fits = (n) => {
        const [code, region] = list.heads[list.towns[n].head];
        const known = [code, region, this.country(code)].map((one) => this.fold(one));
        return within.every((word) => known.includes(word) || known.some((one) => one.length > 3 && one.startsWith(word)));
      }; // prettier-ignore
      const some = (list.called.get(name) || []).filter(fits);
      return some.sort((a, b) => list.towns[b].people - list.towns[a].people)[0];
    };
    let part = '';
    let n = biggest(words[0], words.slice(1));
    if (n === undefined && words.length > 1) {
      n = biggest(words[1], words.slice(2));
      if (n !== undefined) part = words[0];
    }
    if (n === undefined && !whole && words[0].length > 3) {
      // (half a name)
      let best = 0;
      for (const [name, some] of list.called)
        if (name.startsWith(words[0]))
          for (const one of some)
            if (list.towns[one].people > best && biggest(name, words.slice(1)) === one)
              [n, best] = [one, list.towns[one].people];
    }
    if (n === undefined) return null;
    const town = list.towns[n];
    const [code, region] = list.heads[town.head];
    const where = [region, this.country(code)].filter(Boolean).join(', ');
    return { name: list.names[n], where, people: town.people, code, ...this.extent(town), town, part };
  },

  /* the middle and the width of a map of a town: all it reaches over, if that is anything like what a town of so many
     people needs; the town's own point never far from the middle */
  extent({ lat, lon, people, sides }) {
    const usual = 5 + 0.03 * Math.sqrt(people);
    if (!sides) return { lat, lon, km: Math.round(clamp(usual, 6, 60)) };
    const across = 111.32 * Math.cos((lat * Math.PI) / 180);
    const [west, east, south, north] = sides.map((v, i) => v * (i < 2 ? across : 111.32));
    const km = clamp(Math.max(east - west, north - south) * 1.06, usual * 0.55, usual * 1.15);
    const most = km * 0.3;
    return {
      lat: lat + clamp((south + north) / 2, -most, most) / 111.32,
      lon: lon + clamp((west + east) / 2, -most, most) / across,
      km: Math.round(clamp(km, 6, 60)),
    };
  },

  /* the name of the town a place is in, or near: bigger ones reach further */
  nearest({ towns, names }, { lat, lon }) {
    const across = Math.cos((lat * Math.PI) / 180);
    let [least, at] = [Infinity, -1];
    towns.forEach((town, n) => {
      const north = (town.lat - lat) * 111.32;
      if (Math.abs(north) > 60) return;
      const far = Math.hypot(north, (town.lon - lon) * 111.32 * across) / (5 + 0.03 * Math.sqrt(town.people));
      if (far < least) [least, at] = [far, n];
    });
    return least < 6 ? names[at] : '';
  },

  /* ── lists of places ── */

  spots(text) {
    const page = new DOMParser().parseFromString(text, 'application/xml');
    if (page.getElementsByTagName('parsererror').length) throw new Error('This is not a KML file');
    const out = [];
    const seen = new Set();
    for (const mark of page.getElementsByTagNameNS('*', 'Placemark')) {
      const point = mark.getElementsByTagNameNS('*', 'Point')[0];
      const at = point && point.getElementsByTagNameNS('*', 'coordinates')[0];
      const [lon, lat] = at ? at.textContent.trim().split(',').map(Number) : [];
      const title = [...mark.children].find((one) => one.localName === 'name');
      const name = (title ? title.textContent : '').replace(/\s+/g, ' ').trim();
      const spot = this.spot({ name, lat, lon });
      const key = spot && `${this.fold(name)} ${spot.lat.toFixed(4)} ${spot.lon.toFixed(4)}`;
      if (!spot || seen.has(key)) continue;
      seen.add(key);
      out.push(spot);
      if (out.length === this.MOST) break;
    }
    return out;
  },

  /* one place as a recipe keeps it, or null */
  spot(one) {
    const [lat, lon] = [Number(one && one.lat), Number(one && one.lon)];
    if (!one || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 80 || Math.abs(lon) > 180)
      return null;
    const out = { name: String(one.name || '').slice(0, 80), lat, lon };
    // (from a list: the town it's in, and its line)
    if (one.where) out.where = String(one.where).slice(0, 60);
    if (one.typed) out.typed = String(one.typed).slice(0, 300);
    return out;
  },

  /* a map that has all of them on it */
  around(spots, most = 200) {
    const span = (key) => [
      Math.min(...spots.map((one) => one[key])),
      Math.max(...spots.map((one) => one[key])),
    ];
    const [south, north] = span('lat');
    const [west, east] = span('lon');
    const lat = (south + north) / 2;
    const wide = (east - west) * 111.32 * Math.cos((lat * Math.PI) / 180);
    const km = Math.max(wide * 1.3, (north - south) * 111.32 * 1.9); // (cells are wider than high)
    return { lat, lon: (west + east) / 2, km: Math.round(clamp(km, 6, most)) };
  },
};
