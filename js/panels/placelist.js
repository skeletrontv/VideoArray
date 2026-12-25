/* panels/placelist.js: the list of places of a map (Live sources, Maps, Land: Any city, place or list): typed or pasted, a
 * place a line, or read from a file.
 *
 * Adds to UI: buildPlaceList, openPlaceList, refreshPlaceList, placesSay, applyPlaces, setPlaces, readPlaces,
 * lookUpPlaces, dropPlaces
 *
 * PlaceLists (placelists.js) reads the lines and finds the places; what is found is kept in the recipe (gen.spots), the
 * lines as they are in gen.listText. A list that has no city typed in above it makes its own map or maps.
 */
'use strict';

Object.assign(UI, {
  placesOpen: false, // the list is unfolded
  placesBusy: '', //    what is being done about it

  buildPlaceList(controls) {
    const set = (change) => {
      const gen = this.liveEditable();
      if (!gen) return;
      change(gen);
      Project.changed('generators');
    };
    controls.placesFile = el('input', {
      type: 'file',
      accept: PlaceLists.FILES,
      hidden: true,
      onchange: (event) => this.readPlaces(event.target),
    });
    controls.placesOpen = this.button('Type…', () => this.openPlaceList(!this.placesOpen));
    controls.placesText = el('textarea', {
      rows: 7,
      maxLength: PlaceLists.LONGEST,
      spellcheck: false,
      'aria-label': 'Places, one a line',
      placeholder:
        'One a line:\nParis\nMile End, Montreal\nClub Soda, 45.5098, -73.5631\nMy place | 12 Main St, Toronto',
      onchange: () => this.applyPlaces(controls.placesText.value),
      onkeydown: (event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) controls.placesText.blur();
      },
    });
    controls.placesList = el('ol.place-list');
    controls.placesLook = this.button('', () => this.lookUpPlaces());
    controls.placesOrder = this.toggles(Object.entries(GEN_ORDERS), (value) =>
      set((gen) => (gen.order = value))
    );
    controls.placesRoam = this.toggles(
      [
        ['on', 'Go there'],
        ['off', 'Skip'],
      ],
      (value) => set((gen) => (gen.roam = value === 'on'))
    );
    controls.placesBox = el(
      'div.place-box',
      {},
      controls.placesText,
      el(
        'div.buttons',
        {},
        // (leaving the field finds them; this is where to click for that)
        this.button('Find them', () => this.applyPlaces(controls.placesText.value)),
        this.button('Clear', () => this.dropPlaces())
      ),
      controls.placesList,
      (controls.placesLookRow = el(
        'div.buttons',
        {},
        controls.placesLook,
        this.info(
          'Street addresses and venues aren’t in the app’s own list of towns. This sends the lines that weren’t found, and nothing else, to Photon (photon.komoot.io), a free search of OpenStreetMap, one a second. What it finds is kept in the project. It is a small public server: fine for a list now and then.'
        )
      ))
    );
    return [
      this.row(
        'List',
        el(
          'span.place-buttons',
          {},
          controls.placesOpen,
          this.button('File…', () => controls.placesFile.click())
        ),
        this.info(
          'Your own places, to go to one after the other: with Movement on Zoom in on targets, Survey, Journey or City rises, one each time; the other movements call them out.\n\nType or paste one a line: a town, or a part of one (Mile End, Montreal); a name and its latitude, longitude; a Google Maps link with the position in it; or a name | an address. Lines that start with # and a space are left out.\n\nFiles: text (.txt), spreadsheets saved as .csv or .tsv (columns called name, latitude, longitude, address, city…), Google My Maps and Google Earth (.kml, .kmz), .geojson and .gpx. They are read here and sent nowhere.\n\nPlaces too far apart for one map get a map each, or one for each group; those are downloaded ahead and kept in this browser. Up to 300 places, 40 maps.'
        )
      ),
      controls.placesFile,
      controls.placesBox,
      (controls.placesOrderRow = this.toggleRow(
        'Order',
        controls.placesOrder,
        'As listed: from the first to the last, then again. Mixed: in an order of its own, all the places of one map before the next.'
      )),
      (controls.placesRoamRow = this.toggleRow(
        'Far places',
        controls.placesRoam,
        'What to do with the places that aren’t on the map of the city typed in above: go to them on maps of their own, or leave them out.'
      )),
    ];
  },

  openPlaceList(open) {
    this.placesOpen = open;
    this.refreshPlaceList(this.liveGen());
    if (open) this.liveUi.placesText.focus();
  },

  refreshPlaceList(gen) {
    const controls = this.liveUi;
    const { spots } = gen;
    const text = PlaceLists.text(gen);
    controls.placesOpen.textContent = text ? plural(PlaceLists.split(text).length, 'place') : 'Type…';
    controls.placesOpen.title = gen.spotsFrom ? `From ${gen.spotsFrom}` : '';
    controls.placesOpen.setAttribute('aria-expanded', String(this.placesOpen));
    controls.placesOrderRow.hidden = spots.length < 2;
    controls.placesOrder.show(gen.order);
    const typed = gen.city && Places.parse(gen.at);
    controls.placesRoamRow.hidden =
      !typed || spots.every((spot) => PlaceLists.on(spot, typed, gen.km)) || !spots.length;
    controls.placesRoam.show(gen.roam ? 'on' : 'off');
    controls.placesBox.hidden = !this.placesOpen;
    if (!this.placesOpen) return;
    const why = this.placesLost && this.placesLost.id === gen.id ? this.placesLost.why : new Map();
    if (!this.whenChanged('live-places', [gen.id, text, JSON.stringify(spots), [...why].join()])) return;
    if (document.activeElement !== controls.placesText) controls.placesText.value = text;
    const list = PlaceLists.status(gen);
    controls.placesList.replaceChildren(
      ...list.map(({ line, name, spot }) =>
        el(
          `li${spot ? '' : '.warn'}`,
          {
            title: `${line}\n${spot ? `${spot.lat.toFixed(5)}, ${spot.lon.toFixed(5)}` : why.get(line) || 'not found'}`,
          },
          el('span', {}, name || Places.title(spot.lat, spot.lon)),
          el('span.place-where', {}, spot ? spot.where || Places.title(spot.lat, spot.lon) : 'not found') // prettier-ignore
        )
      )
    );
    controls.placesList.hidden = !list.length;
    const ask = list.filter(({ line, spot }) => !spot && !PlaceLists.parse(line).wrong);
    controls.placesLookRow.hidden = !ask.length;
    controls.placesLook.textContent = `Look up ${ask.length} online`;
  },

  /* how the list's maps are doing, for the line under the controls */
  placesSay(gen) {
    if (this.placesBusy) return this.placesBusy;
    const maps = PlaceLists.maps(gen).map((one) => ({ one, key: CityMap.key(one) }));
    const kept = maps.filter(({ key }) => PlaceLists.kept.has(key)).length;
    const route = PlaceLists.route(gen);
    const on = route ? route.total : this.placesOn(gen);
    const out = gen.spots.length - on;
    const lost = PlaceLists.split(PlaceLists.text(gen)).length - gen.spots.length;
    const words = [`${plural(on, 'place')} on ${plural(maps.length, 'map')}`];
    if (out > 0) words.push(`${out} left out`);
    if (lost > 0) words.push(`${lost} not found`);
    let tail = 'kept in this browser, works offline.';
    if (kept < maps.length) {
      const step = maps.map(({ key }) => CityMap.progress.get(key)).find(Boolean);
      const failed = maps.some(({ key }) => PlaceLists.failed.has(key) || Places.failed.has(key));
      const part = step ? ` ${Math.round((step.done / step.all) * 100)}%` : '';
      const count = maps.length > 1 ? ` ${Math.min(kept + 1, maps.length)} of ${maps.length}` : '';
      tail =
        failed && !step
          ? 'the maps couldn’t all be downloaded. Is there a connection?'
          : `downloading${count}…${part}`;
      if (!PlaceLists.gathering) PlaceLists.gather(gen);
    }
    const still = ['drift', 'scroll'].includes(gen.play) && !gen.link;
    const go = still ? ' To go to each: Movement, Zoom in on targets.' : '';
    return `${words.join(', ')}: ${tail}${go}`;
  },
  placesOn(gen) {
    const at = Places.parse(gen.at);
    return at ? gen.spots.filter((spot) => PlaceLists.on(spot, at, gen.km)).length : 0;
  },

  /* Find the places of a list's lines, and give the recipe what is found */
  async applyPlaces(text, from = '') {
    const gen = this.liveGen();
    if (!gen) return;
    const lines = PlaceLists.split(text);
    const joined = lines.join('\n');
    if (!lines.length) return PlaceLists.text(gen) && this.dropPlaces();
    if (joined === PlaceLists.text(gen) && lines.length === gen.spots.length) return;
    const turn = (this.placesTurn = {});
    this.sayCity(gen, 'Looking them up…');
    const { spots, lost } = await PlaceLists.resolve(lines, gen.spots);
    // (another list, or another source opened, in the meantime)
    if (this.placesTurn !== turn || this.liveGen() !== gen) return;
    this.setPlaces(joined, spots, lost, from);
  },

  setPlaces(text, spots, lost, from) {
    const gen = this.liveEditable();
    if (!gen) return;
    if (!gen.listText && !gen.spots.length) Object.assign(gen, { order: 'listed', roam: true });
    Object.assign(gen, { listText: text, spots, spotsFrom: from });
    this.placesLost = { id: gen.id, why: lost };
    // a city typed in stays if any of them are there; else the maps go round them
    const at = gen.city && Places.parse(gen.at);
    if (spots.length && (!at || !spots.some((spot) => PlaceLists.on(spot, at, gen.km)))) {
      Object.assign(gen, { city: '', roam: true });
      const route = PlaceLists.route(gen);
      const { at: middle, km, cityName } = route ? route.maps[0] : PlaceLists.map(spots);
      Object.assign(gen, { at: middle, km, town: null, cityName });
    }
    this.sayCity(gen, spots.length ? '' : 'None of these places could be found.');
    Project.changed('generators', { apart: true });
  },

  async readPlaces(input) {
    const [file] = input.files;
    const gen = file && this.liveGen();
    if (!gen) return;
    let text = '';
    let trouble = '';
    try {
      text = await PlaceLists.read(file);
      if (!PlaceLists.split(text).length) trouble = 'No places in this file.';
    } catch (error) {
      trouble = errorText(error);
    }
    input.value = '';
    if (this.liveGen() !== gen) return;
    if (trouble) return this.sayCity(gen, trouble);
    this.placesOpen = true;
    await this.applyPlaces(text, file.name.replace(/\.\w+$/, ''));
  },

  /* ask the outside service for the lines that weren't found */
  async lookUpPlaces() {
    const gen = this.liveGen();
    if (!gen || this.placesBusy) return;
    const text = PlaceLists.text(gen);
    const missing = PlaceLists.status(gen).filter(({ line, spot }) => !spot && !PlaceLists.parse(line).wrong);
    const lines = missing.map(({ line }) => line);
    const say = (done) => {
      this.placesBusy = `Asking Photon: ${done} of ${lines.length}…`;
      this.sayCity(gen, this.placesBusy);
    };
    say(0);
    const got = await PlaceLists.lookUp(lines, say);
    this.placesBusy = '';
    this.sayCity(gen, '');
    const now = this.liveGen();
    if (now !== gen || PlaceLists.text(gen) !== text) return;
    // (in the order of the lines)
    const { spots } = await PlaceLists.resolve(PlaceLists.split(text), [...gen.spots, ...got.spots]);
    if (this.liveGen() !== gen || PlaceLists.text(gen) !== text) return;
    if (got.spots.length) this.setPlaces(text, spots, got.lost, gen.spotsFrom);
    else if ([...got.lost.values()].includes('no answer'))
      this.sayCity(
        gen,
        'Photon didn’t answer. A position (45.5111, -73.5633) or a Google Maps link works without it.'
      );
    else this.sayCity(gen, 'Photon doesn’t know them either. Try their positions, or Google Maps links.');
  },

  dropPlaces() {
    const gen = this.liveEditable();
    if (!gen) return;
    this.placesTurn = null;
    this.liveUi.placesText.value = '';
    Object.assign(gen, { spots: [], spotsFrom: '', listText: '' });
    if (!gen.city) gen.cityName = '';
    this.sayCity(gen, '');
    Project.changed('generators', { apart: true });
  },
});
