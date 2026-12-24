/* Any city as a map (js/tiles.js, cities.js, citymap.js), without the network: a made-up town stands in for the server.
 *   node tools/city-test.js */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

let failed = 0;
const check = (fine, what) => {
  console.log(`${fine ? 'ok  ' : 'FAIL'} ${what}`);
  if (!fine) failed++;
};
const KML = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>
<Placemark><name>Théâtre | Été [1]</name><Point><coordinates>
 -73.59,45.52,0 </coordinates></Point></Placemark>
<Placemark><name><![CDATA[Bar & <b>Grill</b>]]></name><Point><coordinates>-73.6,45.53</coordinates></Point></Placemark>
<Placemark><name>Théâtre | Été [1]</name><Point><coordinates>-73.59,45.52,0</coordinates></Point></Placemark>
<Placemark><name>A way</name><LineString><coordinates>-73,45 -74,46</coordinates></LineString></Placemark>
<Placemark><name>Far</name><Point><coordinates>2.35,48.85</coordinates></Point></Placemark>
</Document></kml>`;

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const asked = [];
  await page.route(/^https?:/, (route) => (asked.push(route.request().url()), route.abort()));
  await page.goto(`file://${path.resolve(__dirname, '../index.html')}#continue`);
  await page.waitForFunction(() => typeof UI !== 'undefined' && UI.liveViewUi && Project.data);

  // names
  const found = await page.evaluate(async () => {
    const out = {};
    for (const text of ['Montreal', 'montréal', 'London', 'London, Ontario', 'Mile End, Montreal', 'Köln', 'Cologne', 'St. Jerome, Quebec', '46.8, -71.2', 'zzqq']) {
      const one = await Cities.find(text);
      out[text] = one && [one.name, one.where, one.lat.toFixed(1), one.lon.toFixed(1), one.km, one.part].join('|');
    }
    return out;
  }); // prettier-ignore
  check(/^Montréal\|Québec, Canada\|45\.6\|-73\.7\|4\d\|$/.test(found.Montreal) && found.Montreal === found['montréal'], `a city by its name, the island in view (${found.Montreal})`); // prettier-ignore
  check(/England|United Kingdom/.test(found.London) && /Ontario, Canada/.test(found['London, Ontario']), 'the biggest of a name, or the one in the region that follows'); // prettier-ignore
  check(/^Montréal.*\|mile end$/.test(found['Mile End, Montreal']), 'a part of a city');
  check(found['Köln'] && found['Köln'] === found.Cologne, 'a city by either of its names');
  check(/^Saint-Jérôme/.test(found['St. Jerome, Quebec']), 'St. is Saint, accents or not');
  check(/^\|\|46\.8\|-71\.2/.test(found['46.8, -71.2']) && found.zzqq === null, 'coordinates too; no such place is null'); // prettier-ignore

  // files of places
  const spots = await page.evaluate((kml) => {
    let junk = 'none';
    try {
      Cities.spots('PK\u0003 junk');
    } catch (error) {
      junk = error.message;
    }
    return { list: Cities.spots(kml), junk };
  }, KML);
  check(
    spots.list.map((one) => one.name).join('; ') === 'Théâtre | Été [1]; Bar & <b>Grill</b>; Far',
    `a KML file's places, each once, names as they are (${spots.list.map((one) => one.name).join('; ')})`
  );
  check(spots.junk === 'This is not a KML file', 'and what is no KML file is said to be none');

  // the tiles' numbers, and a map from a stand-in server
  const got = await page.evaluate(async (list) => {
    const out = {};
    out.ids = [MapTiles.id(0, 0, 0), MapTiles.id(1, 0, 0), MapTiles.id(1, 0, 1), MapTiles.id(1, 1, 1), MapTiles.id(1, 1, 0), MapTiles.id(2, 0, 0), MapTiles.id(12, 3423, 1763)].join(); // prettier-ignore
    let asked = 0;
    const grid = (zoom) => {
      const some = [];
      for (let i = 1; i < 16; i++) {
        const kind = i % 4 ? 'residential' : 'secondary';
        some.push({ kind: 2, props: { class: kind, '@name': `Rue ${i}` }, lines: [[0, i / 16, 1, i / 16]] });
        some.push({ kind: 2, props: { class: kind, '@name': `Av. ${i}` }, lines: [[i / 16, 0, i / 16, 1]] });
      }
      return zoom < 13 ? [] : some;
    };
    MapTiles.read = async (theme, zoom, x, y, [layer]) => {
      asked++;
      if (theme === 'transportation') return { [layer]: grid(zoom) };
      if (theme === 'base')
        return {
          water: [{ kind: 3, props: { class: 'river' }, lines: [[0.8, 0, 1, 0, 1, 1, 0.8, 1, 0.8, 0]] }],
        };
      const area = (n, px, py) => ({ kind: 1, props: { id: `${x} ${y} ${n}`, subtype: 'neighborhood', '@name': `Quartier ${x % 10}${y % 10}${n}` }, lines: [[px, py]] }); // prettier-ignore
      return { division: zoom === 11 ? [area('a', 0.3, 0.3), area('b', 0.6, 0.7)] : [] };
    };
    Places.download = async () => {
      asked++;
      return Float32Array.from({ length: 512 * 512 }, (_, k) => 40 + 30 * Math.sin(k / 9000)).buffer;
    };
    const make = (more) => Generators.normalise([{ ...Generators.defaults(), ...GEN_LOOK_BASE, ...GEN_LOOKS.seek[1], land: 'city', city: 'Testville', cityName: 'Testville, Nowhere', at: '45.5300, -73.6000', km: 20, town: { lat: 45.53, lon: -73.6, code: 'CA' }, seed: 5, vary: 'same', ...more }])[0]; // prettier-ignore
    const load = async (gen) => {
      const settled = { ...Project.data, generators: [{ ...gen, id: 'x' }], cells: [{ source: { kind: 'gen', id: 'x' } }] }; // prettier-ignore
      await Generators.settle(settled);
      return GenMaps.land(gen);
    };
    const plain = make({});
    const land = await load(plain);
    out.kept = JSON.stringify(make(JSON.parse(JSON.stringify(plain)))) === JSON.stringify(plain);
    out.picks = land.picks.map((one) => one.name);
    out.first = asked;
    // once more, as if the app was opened again without a connection
    Places.lands.clear();
    const again = await load(plain);
    out.second = asked - out.first;
    out.same = JSON.stringify(again.picks) === JSON.stringify(land.picks);
    const mine = make({ spots: list });
    const filed = await load(mine);
    out.filed = filed.picks.map((one) => one.name);
    out.tour = [0, 1, 2, 3].map((n) => GenSeek.target(filed, 5, n).name);
    // what Save with clips takes along
    const keys = await CityMap.keys(plain);
    const records = await Promise.all(keys.map((key) => PlaceStore.get(key)));
    out.saved = keys.length > 3 && records.every((record) => record && record.heights.byteLength > 0);
    // close up: the worker's streets are the page's
    const pick = again.picks[0];
    const own = CityMap.pixels(CityMap.parts(again, pick));
    again.closer = { all: new Map(), next: new Map() };
    CityMap.soon(again, pick);
    for (let i = 0; i < 200 && !again.closer.next.get(pick); i++)
      await new Promise((go) => setTimeout(go, 50));
    const theirs = again.closer.next.get(pick);
    again.closer = null;
    out.worker = !!theirs && theirs.every((v, i) => v === own[i]);
    // a zoom ends on the streets round its target, with their names; the same whichever way it is come to
    const ctx = new OffscreenCanvas(960, 540).getContext('2d', { willReadFrequently: true });
    const at = (gen, t, w = 960, h = 540) => {
      Generators.drawn = '';
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 960, 540);
      Generators.paint(ctx, { x: 0, y: 0, w, h }, gen, Project.data, t, { t, cell: null });
      const { data } = ctx.getImageData(0, 0, w, h);
      let hash = 7;
      for (let i = 0; i < data.length; i += 4) hash = (Math.imul(hash, 31) + data[i]) | 0;
      return { hash };
    };
    const calm = make({ camMix: 'same', camMove: 'cut', camBreak: 'none', camFocus: 'none', camLight: 'none', camScan: 'none' }); // prettier-ignore
    const there = (6 * calm.pace) / 2;
    const a = at(calm, there);
    at(calm, there + 40);
    out.back = at(calm, there).hash === a.hash;
    out.streets = a.hash !== at({ ...calm, streets: false }, there).hash;
    const signs = GenSeek.town(again, GenSeek.target(again, 5, 0), 6, 0.1, [16 / 9, 1], () => 0.5);
    out.signs = signs.map((one) => one.word);
    out.errors = [...Places.failed.values()].map(String);
    return out;
  }, spots.list);
  check(got.ids === '0,1,2,3,4,5,' + got.ids.split(',').pop() && Number(got.ids.split(',').pop()) > 5592404, `tiles are numbered along the curve (${got.ids})`); // prettier-ignore
  check(got.kept, 'a recipe keeps its place when the project is opened');
  check(got.picks[0] === 'DOWNTOWN' && got.picks.length >= 5, `areas are picked where nobody says (${got.picks.join(', ')})`); // prettier-ignore
  check(got.first > 10 && got.second === 0 && got.same, `downloaded once (${got.first} parts), then kept (${got.second})`); // prettier-ignore
  check(got.filed.join('; ') === 'THÉÂTRE | ÉTÉ [1]; BAR & <B>GRILL</B>', `a file's places take over, those off the map left out (${got.filed.join('; ')})`); // prettier-ignore
  check(
    got.tour.every((name) => got.filed.includes(name)),
    'and the zooms go to them only'
  );
  check(got.saved, 'Save with clips has all of it');
  check(got.worker, 'streets made ahead by the worker are the same');
  check(got.back, 'the same moment, the same picture');
  check(got.streets && got.signs.some((word) => /^(RUE|AV\.) \d/.test(word)), `streets close up, by name (${got.signs.join(', ')})`); // prettier-ignore
  check(!got.errors.length, `nothing failed ${got.errors.join()}`);

  // the panel
  await page.evaluate(() => {
    UI.addLive();
    UI.setView('sources');
    UI.applyLiveLook('seek');
    UI.liveUi.land.value = 'city';
    UI.liveUi.land.dispatchEvent(new Event('change'));
    UI.liveUi.city.value = 'zzqq';
    UI.liveUi.city.dispatchEvent(new Event('change'));
  });
  await page.waitForFunction(() => /^No such place/.test(UI.liveUi.cityNote.textContent));
  check(true, 'the panel says when there is no such place');
  await page.setInputFiles('input[accept=".kml"]', { name: 'Mine.kml', mimeType: 'text/xml', buffer: Buffer.from(KML) }); // prettier-ignore
  await page.waitForFunction(() => UI.liveGen().spots.length === 3);
  const panel = await page.evaluate(async () => {
    const gen = UI.liveGen();
    const before = [gen.cityName, gen.at !== ''].join();
    const edge = document.querySelector('#right').getBoundingClientRect().right;
    const inside = [...UI.liveUi.cityRows.querySelectorAll('button, input:not([hidden])')].every((one) => one.getBoundingClientRect().right <= edge); // prettier-ignore
    UI.liveUi.city.value = 'Mile End, Montreal';
    UI.liveUi.city.dispatchEvent(new Event('change'));
    for (let i = 0; i < 100 && UI.liveGen().city !== UI.liveUi.city.value; i++) await new Promise((go) => setTimeout(go, 50)); // prettier-ignore
    for (let i = 0; i < 100 && /^Looking/.test(UI.liveUi.cityNote.textContent); i++) await new Promise((go) => setTimeout(go, 50)); // prettier-ignore
    return { before, inside, name: UI.liveGen().cityName, says: UI.liveUi.cityNote.textContent };
  });
  check(panel.before === 'Mine,true' && panel.inside, 'a file alone makes a map round its places');
  check(/^Montréal, Québec, Canada/.test(panel.name) && /^No such part/.test(panel.says), `a part nobody knows: all of the city (${panel.says})`); // prettier-ignore
  check(!asked.length, `nothing was asked of a server (${asked.slice(0, 2).join(' ')})`);
  check(!errors.length, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
