/* Saved settings test: whatever the app lets you set must come back when the project is opened again. Every control in
 * the panels is moved to every choice it has (sliders and numbers to both ends and between), and every ready-made live
 * source and every choice in its tables is tried; after each, the project as it would open (Project.normalise) must be
 * the project as it is. Then the soundtrack: a project started with a track already loaded keeps it in its zip, and an
 * opened project never plays the track of the one before it. No clips. (tools/bundle-test.js has the zip itself.)
 *
 * node tools/saved-test.js (npm test runs it). Needs Playwright (with Chromium).
 */
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoarray-saved-'));
  const browser = await chromium.launch();
  const errors = [];
  const openApp = async () => {
    const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, acceptDownloads: true });
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('dialog', (dialog) => dialog.accept());
    await page.addInitScript(() => (window.showSaveFilePicker = undefined));
    await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '#continue');
    await page.waitForFunction(() => typeof UI !== 'undefined' && UI.soundUi && Project.data);
    return page;
  };

  /* ── every control ── */
  const page = await openApp();
  const swept = await page.evaluate(async () => {
    Preview.suspend(); // (only the settings matter here)
    const project = Project.data;
    const styles = Object.keys(GEN_STYLES);
    project.generators = Generators.normalise(
      styles.map((style, i) => ({ ...Generators.defaults(), id: `g${i}`, name: style, style }))
    );
    project.cells[0].source = { kind: 'gen', id: 'g0' };
    Cameras.addInput();
    const screen = (i) => ({ id: `s${i}`, label: `${i}`, cell: i, x: i / 5, y: 0.1, w: 0.1, h: 0.2 });
    project.wall = Wall.normalise({ screens: [0, 1, 2, 3].map(screen) });
    Project.changed('all');

    // what differs between two values → [path, was, is]…
    const compare = (a, b, at = '', out = []) => {
      if (Object.is(a, b)) return out;
      if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b))
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
          compare(a[key], b[key], `${at}.${key}`, out);
      else out.push([at, JSON.stringify(a), JSON.stringify(b)]);
      return out;
    };
    const reopened = (data) => Project.normalise(JSON.parse(JSON.stringify(data)));
    const lost = new Map(); // setting → what happened to it
    const moved = new Set(); // settings some control changed
    let before = structuredClone(Project.data);
    const step = (control) => {
      for (const name of ['input', 'change']) control.dispatchEvent(new Event(name, { bubbles: true }));
      const what = control.getAttribute('aria-label') || control.title || control.type;
      for (const [at] of compare(before, Project.data)) moved.add(at.replace(/\.\d+(?=\.|$)/g, ''));
      for (const [at, was, is] of compare(Project.data, reopened(Project.data)))
        if (!lost.has(at)) lost.set(at, `${at} (${what}): ${was} opens as ${is}`);
      before = structuredClone(Project.data);
    };
    for (const control of document.querySelectorAll('select, input, textarea')) {
      if (!control.isConnected || control.disabled || ['file', 'search'].includes(control.type)) continue;
      const first = control.type === 'checkbox' ? control.checked : control.value;
      const values = [];
      if (control.tagName === 'SELECT')
        for (const option of control.options) !option.disabled && values.push(option.value);
      else if (control.type === 'checkbox') values.push(!first);
      else if (control.type === 'color') values.push('#12ab9f');
      else if (control.type === 'time') values.push('21:35');
      else if (['range', 'number'].includes(control.type)) {
        const [min, max] = [Number(control.min || 0), Number(control.max || 100)];
        for (const value of [min, max, min + (max - min) * 0.37]) values.push(String(+value.toFixed(2)));
      } else values.push('Ünï 名 "x"\\/<b>', 'y'.repeat(control.maxLength > 0 ? control.maxLength : 300));
      for (const value of [...values, first]) {
        if (!control.isConnected) break; // (a list made anew)
        control[control.type === 'checkbox' ? 'checked' : 'value'] = value;
        step(control);
      }
    }
    return { lost: [...lost.values()], moved: moved.size };
  });
  check(swept.moved > 250, `the controls change ${swept.moved} settings`);
  check(!swept.lost.length, `and each opens as it was set ${swept.lost.slice(0, 5).join('; ')}`);

  /* ── every live source ── */
  const live = await page.evaluate(() => {
    const auto = (table) => ({ auto: 1, ...table });
    const tables = {
      strike: GEN_STRIKES,
      rest: GEN_RESTS,
      angel: GEN_ANGELS,
      ink: GEN_ANGEL_INKS,
      bio: auto(GEN_BIO),
      scope: GEN_SCOPES,
      line: auto(GEN_LINEWORK),
      form: auto(GEN_FORMS),
      map: auto(GEN_MAPS),
      dots: auto(GEN_DOTS),
      vector: auto(GEN_VECTORS),
      desk: auto(GEN_DESKS),
      terrain: GEN_TERRAINS,
      panes: GEN_TERRAINS,
      pattern: auto(GEN_PATTERNS),
      pattern2: auto({ none: 1, ...GEN_PATTERNS }),
      land: { ...GEN_LANDS, ...PLACES, ...GEN_TOURS, anywhere: 1, city: 1 },
      play: GEN_PLAYS,
      palette: GEN_PALETTES,
      scenes: GEN_SCENES,
      atLoop: GEN_AT_LOOP,
      statue: auto(GEN_STATUES),
      crucifix: auto(GEN_CRUCIFIXES),
      pictureOrder: GEN_SLICE_ORDERS,
      blackFor: GEN_SLICE_GAPS,
      outlines: GEN_SLICE_LINES,
      fillTone: GEN_SLICE_TONES,
      acrossWall: GEN_SLICE_WALLS,
      partA: auto(GEN_STATUE_PARTS),
      partB: auto(GEN_STATUE_PARTS),
      wander: GEN_STATUE_WAYS,
      stone: GEN_STATUE_STONES,
      floats: GEN_STATUE_FLOATS,
      detail: GEN_STATUE_DETAILS,
      spin: { 0: 1, 12.5: 1, 40: 1 },
      loopEffect: { ...BLEND_MODES, ...TRANSITIONS },
    };
    for (const triggers of [
      GEN_TRIGGERS,
      GEN_BIO_SOUND,
      GEN_ANGEL_SOUND,
      GEN_STATUE_SOUND,
      GEN_CRUCIFIX_SOUND,
      GEN_SLICE_SOUND,
    ])
      for (const key of Object.keys(triggers)) tables[key] = GEN_SOURCES;
    const lost = [];
    let tried = 0;
    const opens = (name, wanted) => {
      const [gen] = Generators.normalise([{ ...Generators.defaults(), ...wanted }]);
      for (const key of Object.keys(wanted)) {
        tried++;
        if (JSON.stringify(gen[key]) !== JSON.stringify(wanted[key])) lost.push(`${name} ${key}`);
      }
    };
    for (const [key, table] of Object.entries(tables))
      for (const value of Object.keys(table)) opens(value, { [key]: key === 'spin' ? Number(value) : value });
    for (const [name, [, look]] of Object.entries(GEN_LOOKS)) opens(name, { ...GEN_LOOK_BASE, ...look });
    return { lost, tried };
  });
  check(!live.lost.length, `${live.tried} live source settings open as they are ${live.lost.slice(0, 5)}`);
  await page.close();

  /* ── the soundtrack ── */
  const one = await openApp();
  const load = (name) =>
    one.evaluate((name) => {
      const wave = Float32Array.from({ length: 44100 }, (_, i) => Math.sin(i / 40) * (i % 11025 < 2000));
      return Sound.loadFile(new File([Sound.wavFile([wave], 44100)], name));
    }, name);
  const sound = (page) =>
    page.evaluate(() => {
      const { name, track, lines } = Project.data.audio;
      return [name, Sound.loaded && Sound.name, Sound.active(), track.bpm, lines.bass].join();
    });
  const zipOf = async (name) => {
    const file = path.join(dir, name);
    const saving = one.waitForEvent('download');
    await one.evaluate(() => UI.saveWithClips());
    await (await saving).saveAs(file);
    return file;
  };
  const open = async (page, file) => {
    await page.evaluate(() => UI.projectStatus(''));
    await page.setInputFiles('#project input[type=file]', file);
    await page.waitForFunction(() => /^Opened/.test($('#project-status').textContent));
  };
  await load('first.wav');
  await one.evaluate(() => {
    Object.assign(Project.data.audio, { track: { bpm: 121, downbeat: 0.5 } });
    Project.data.audio.lines.bass = 0.3;
    Project.changed('audio');
  });
  const first = await zipOf('first.zip');
  const json = path.join(dir, 'first.json');
  fs.writeFileSync(json, await one.evaluate(() => JSON.stringify(Project.data)));

  await one.evaluate(() => Recents.startNew('Second'));
  await one.evaluate(() => UI.setSound(true));
  const second = await zipOf('second.zip');
  // …and as such a zip was before the project kept the name
  await one.evaluate(() => (Project.data.audio.name = ''));
  const older = await zipOf('older.zip');

  const other = await openApp();
  await open(other, first);
  check((await sound(other)) === 'first.wav,first.wav,true,121,0.3', `a track comes back with its settings (${await sound(other)})`); // prettier-ignore
  await other.close();
  for (const [file, what] of [
    [second, 'a project started with a track loaded keeps it'],
    [older, 'so does a zip saved before it did'],
  ]) {
    const page = await openApp();
    await open(page, file);
    check((await sound(page)) === 'first.wav,first.wav,true,0,', `${what} (${await sound(page)})`);
    await page.close();
  }
  await load('another.wav');
  await open(one, json);
  check((await sound(one)) === 'first.wav,false,false,121,0.3', `an opened project doesn't play the track of the one before (${await sound(one)})`); // prettier-ignore
  await load('first.wav');
  check((await sound(one)) === 'first.wav,first.wav,true,121,0.3', `and has its own once it's loaded again (${await sound(one)})`); // prettier-ignore

  check(!errors.length, `no page errors ${errors.join('; ')}`);
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (failures.length) {
    console.error(`\n${failures.length} failed`);
    process.exit(1);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
