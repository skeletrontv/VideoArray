# VideoArray: notes for Claude

Browser tool: files/folders → a grid of 16:9 cells → live preview → frame-accurate MP4 render. Read `README.md`
for what it does and where things are.

UI style: dark terminal look, one phosphor colour per theme (`--fg`, the rest mixed from it with `color-mix`),
square corners, monospace. Keep panel text short; explanations go behind `UI.info(text)` [i] buttons.

## Ground rules

- **Plain scripts, one global scope, load order matters.** Every `js/` file is a classic `<script>` listed in
  `index.html`, so the app runs from `file://` with no server or build. No ES modules, no workers loaded from
  files (they don't work from `file://`). Keep each file's header comment (purpose + `Defines:` list) up to date.
- **Shared pieces, once:** what the browser keeps goes through `store.js` (`Saved.read` / `Saved.write` for settings,
  a `BrowserStore` per kind of record; database and store names are users' data: never rename them), and clips made
  in the app through `ClipWriter.write` (it lets go of the encoder when drawing fails). `core.js` has `sizeCanvas`
  (resizes only when needed), `openVideo` (a Mediabunny Input) and `saveAs` (a download); a layer's picture is made by
  `Compositor.picture`, a copy of part of a canvas by `Compositor.copyOf`. `wall.js` + `walldetect.js`
  make one `Wall`; `decks.js` holds the preview's players.
- **The side panels are one file per section** (`js/panels/*.js`, loaded after `ui.js`). Each sets
  `UI.SECTION_INFO.<key>` and adds its functions to `UI` with `Object.assign(UI, { … })`, listed under
  `Adds to UI:` in its header: `build…` makes the controls once (from the helpers in `ui.js`: `row`, `select`,
  `number`, `range`, `amount`, `check`, `button`, `info`, `folderOption`; `toggles` in a `toggleRow`: a few one-word choices side by side, equal widths, filling the row like a select), `refresh…` shows the project's values
  in them and is called from `UI.refreshSettings` / the Bus wiring in `UI.init`. Shared helpers: `plural`,
  `errorText`, `newSeed` (core.js), `UI.sourceValue` / `UI.sourceFromValue` (a cell source ↔ a select value).
  `UI.fold(key, name, more, ...rows)` is a group of settings inside a section, whose head counts what's changed (`2*`,
  `node.count(n)`); `UI.pickAgain(select)` for a drop-down where picking the current choice must do something.
  `UI.asciiBar(fraction, width)` is the text progress bar (render, proxies); `UI.marquee()` a line that scrolls
  when too long (`node.show(text)`). A `.fold[data-key]` inside a section (the proxy settings) is folded until
  opened; `Chrome` remembers opened folds in `state.open` (sections it remembers folded, in `state.collapsed`).
  `el(tag, attrs, ...children)` flattens arrays of children, but the DOM's own `append()` doesn't: spread a
  list (`node.append(...items)`), or it's added as one text node (the cell source picker once lost its clips so).
- **Lists** (`js/picks.js` → `Picks`): Ctrl / Shift + click works the same in every one (the user's wish). A list makes one `Picks`
  for its box, gives each row to `picks.row(node, id)`, calls `show()` (or `follow(openId)`) after building, and a button on a row acts on
  `picks.on(id)`: all picked rows in one undo step, asking once. Delete goes to the list clicked last, only while several are picked.
  The browser's file lists keep theirs in `browser.sel` (not all rows are in the page) and share `Picks.next`. Not in it: the
  Sequencer's bars, and lists that open one thing (Recent, loops, camera tiles). `tools/picks-test.js`.
- **Layout rules** (the block at the end of `css/videoarray.css`): both side panels `--side` wide; a row is a
  30% label and 70% controls ending in a square `--control` slot ([i], a unit, an icon button; empty otherwise, so
  right edges line up); controls fill, number fields share equally, button rows fill the width; three text sizes
  (10px small caps / units / hints, 11.5px text, 14px titles); everything clickable `--control` tall (in the top and play bars `--bar`, set on `.transport-row > button` for all); spacing in
  4px steps. A row with fields is one shared grid (`UI.splitRow`: field | joiner | field | end slot, a lone
  field across all three), and a number field's unit (s, px, beats…) goes inside it, faded (`UI.withSuffixes`: pass
  `field, el('span.unit', {}, 's')` to `row`). New controls follow them rather than setting their own widths.
- **Target: Chrome/Edge on the user's own machine.** WebCodecs, `showSaveFilePicker`, `webkitdirectory`.
- **Format with Prettier** (`.prettierrc`): `npm run format`. Test with `npm test` (Playwright + ffmpeg): it runs
  `tools/scenes-test.js` (quick, no clips), `tools/idle-test.js` (six small clips: nothing runs while paused or hidden), `tools/combined-test.js` (the combined effects pass, no clips), `tools/colours-test.js` (what the colour filter colours, no clips), `tools/power-test.js` (Quality Auto, no clips), `tools/live-test.js` (live sources, no clips), `tools/field-test.js` (Targeting on an endless scroll: windows, WAR, no clips), `tools/seek-test.js` (the zoom-in map, no clips), `tools/city-test.js` (maps of typed places, without the network), `tools/livescenes-test.js` (live sources' scene changes through Transitions, no clips), `tools/liveview-test.js` (pixel, vector and screen sources, the Live view), `tools/tiles-test.js` (the Tiled desktop: no window over another, no jumps, Auto as before, no clips), `tools/scans-test.js` (Scan field, Index, Carapace: the same at every asking, no jumps, quiet without sound, no clips), `tools/livefiles-test.js` (live sources as files in the Library), `tools/diagnostics-test.js` (the Diagnostics panel, its export, the gallery's kept pictures), `tools/fpsdetails-test.js` (what pointing at the FPS box shows, no clips), `tools/flame-test.js` (the flame graph: what's recorded, times that add up, everything put back, no clips), `tools/bio-test.js` (biology sources, no clips), `tools/angels-test.js` (the angels' strikes and what hears what, no clips), `tools/statues-test.js` (the statues: every part and detail level, what hears what, no clips), `tools/crucifix-test.js` (the crucifix on crosses of screens, the wall plans' gaps, no clips), `tools/slices-test.js` (Picture slices: jumps, what hears what, at most three flashes a second on the pixels, walls, folders, no clips), `tools/ahead-test.js` (what's about to come on is made before, the same, no clips), `tools/transitions-test.js` (the sides a transition spares, what each costs, pixel sort without waiting, no clips), `tools/bulge-test.js` (bulged cells, no clips), `tools/cameras-test.js` (Chrome's fake cameras), `tools/tracking-test.js` (a fake 2×2 card with a face near, one far, a hand sign; downloads MediaPipe's files once, skips itself without them; also face clips), `tools/cameratricks-test.js` (cameras' filters, effects, faces a screen, glasses, signs, with made-up faces, no clips), `tools/delay-test.js` (a camera's delay, against a picture getting brighter), `tools/moments-test.js` (one generated clip), `tools/beats-test.js` (a click track and a clip; the trigger lines and the sound's block), `tools/livebeats-test.js` (a live input's beats: even movement, no jumps, paused, the BPM through a laptop's mic, no clips), `tools/formatting-test.js` (GIFs and a video onto black, 16:9), `tools/saved-test.js` (every control moved to every choice: what it sets must open as it was; whose soundtrack plays, no clips), `tools/bundle-test.js` (Save with clips, into an empty profile), `tools/launch-test.js` (the launch window: nothing it does loses a project, no clips), `tools/showkeeper-test.js` (a show that was cut off goes on, no clips), `tools/picks-test.js` (several rows picked at once in every list, no clips), `tools/viewmotion-test.js` (the transition between views and the Live view's bars, no clips), `tools/clipshow-test.js` (Clip and Show, a ten-hour show, live sources at the loop point, no clips), `tools/synced-test.js` (Synced live sources: one picture copied to every cell, no clips), `tools/fourthree-test.js` (the 4:3 mode button: everything on and off, what an opened project keeps, no clips), `tools/countdown-test.js` (an evening of the countdown through midnight, its time checks, no clips), `tools/midnightgrid-test.js` (the Code grid's own words, the code grid over every screen at midnight, no clips), `tools/gothic-test.js` (the Gothic edge: the middle stays clear, which sides, no clips), `tools/scrollhints-test.js` (the noise bands: where they are in every view, their steady rate, no clips), `tools/secondscreen-test.js` (what goes out, on other monitors and to a file, no clips), `tools/edge-test.js` (the Outline, swaps on a live input's beats, no clips), `tools/borders-test.js` (when the borders come and go, the midnight scene's grid, no clips), `tools/masks-test.js` (the Sequencer's masks: orders, hits, looks, what they cover, preview and render, no clips), `tools/eventname-test.js` (the event's name: when it comes, what it gives way to, no clips), then
  `tools/smoke.js`.
- **Seeded order is part of the saved look.** The order of the `random()` calls in `Schedule.addSegment`,
  `Mosh`, `Transitions` and `Effects` decides what a saved project shows: reordering them changes existing
  compositions. Refactor around them, and compare rendered frames before and after.
- **Version** (`.brand-version` in `index.html`, under the name): `vYYYY.MM.DD` of the latest change, with `.2`,
  `.3`… for later changes the same day. Bump it in every change, so the user can tell which build they run.
- `vendor/mediabunny.js` is generated (`npm run vendor`); don't edit it by hand.

## Keep preview and export identical

- What a cell shows is decided only by `Schedule.at(cell, time)`: a pure function of the project and the clip
  durations. Anything random (shuffle, swaps, blends, speeds) must come from a seed stored in the project
  (`cell.seed`, `project.swaps.seed`, through `seededRandom`), never `Math.random()` at play time, or the render
  won't match the preview. Swap timelines are generated forward from time 0 and cached
  (`Schedule.swapCache`); the cache key includes every setting they depend on.
- Loop mode lives in `Schedule.at` too (`loopBlend`): near time 0 a cell's layers are its state at
  `time + duration` with its state at `time` blended in. Anything that changes what a cell shows must keep
  `at(0)`'s bottom layers equal to `at(duration)`'s; `npm test` checks this.
- A layer's `key` names one stretch of one clip. The preview keeps one deck (a `<video>` or a `FrameDeck`) per key
  and the export one `ClipReader` per key, so a new key means a new player/decoder: keep keys stable while a clip
  plays on.
- All drawing goes through `Compositor.cells` (clips, filters, blends, TV transitions), then
  `Compositor.finish` (copies the cells onto the output and draws the Look and the Frame from `effects.js`). A new
  effect belongs there (or in a function they call), not in `preview.js` or `export.js`, so both paths get it.
  Effects that change per frame take their randomness from `Effects.random(project, cell, frameNo, salt)`,
  never `Math.random()`. The preview draws cells into a base canvas because a seeking cell keeps its last picture
  ('keep'); never draw overlays into that base or they stack up frame after frame.
- A swap's `blend` is a `BLEND_MODES` name, a `TRANSITIONS` name or `'clip'` (a transition clip: a third layer
  with `overlay: true`; with `swaps.clipEffects` it is an ordinary layer instead, coming in with `segment.clipIn`
  and the next clip coming in over it with `clipOut`, both picked from `line.effectRandom`, a stream of their own,
  so the main seeded order is untouched). Layer `paint` functions take the target context first, because transitions paint the
  two sides into scratch canvases. A transition with settings reads them from the project `Transitions.draw`
  is handed (Pixel sort: `swaps.pixelsort`, `PIXEL_SORT`, panel `js/panels/pixelsort.js`); they stay out of the
  swap cache key, and their defaults must draw what the transition drew before it had them.
- Sound is analysed once into bands and beats at 100 values a second (`Sound.analysis`); reactions and beat
  timing read that, never the live analyser, so renders match the preview. Live input only drives the preview.
  Anything that depends on beats goes into the swap cache key (`Sound.version` + `project.audio`).
- Test tracks (`testtracks.js`): made from numbers and fixed seeds, so the same everywhere; `TestTracks.load` hands Sound
  a WAV like any file and sets the track's own tempo (`audio.track`). `Sound.wavFile` writes every WAV.
- One input at a time (`Sound.input(project)`: 'file' | 'bpm' | 'none', from `audio.input`; an open live input stands in front of it, so
  `UI.inputKind()` is what's in use). `Sound.active` is false for a loaded track while BPM is the input: ask it, not `Sound.loaded`,
  whether the track counts. `audio.bpm` / `downbeat` are the BPM input's; the track's are `audio.track` (0: as detected; an older
  project's BPM typed beside its track moves there in `normalise`). `Sound.typedBpm` / `Sound.downbeat` pick the right ones.
- Beats and the count (`sound.js`): `Sound.beats` comes from the track, or from a typed / tapped BPM
  (`tempoOn`; anchored on `Sound.downbeat`, the beat counted as 1). `Sound.countAt` places a time in the
  count (`audio.count`); a reaction's `steps` and `swaps.syncSteps` are 16-bit masks of count positions
  (`stepOn`, `mask`). `swaps.sync` ('beat' | 'bass' | 'mid' | 'high') makes `Schedule.snapLength` move each swap
  onto `Sound.syncTimes` without drawing random numbers (unset = as before). The glitch reactions
  (`REACT_PAINTERS`) borrow transition painters with the cell's own picture, copied from what's drawn so far.
- The sound's block (`js/panels/soundblock.js`, `#sound` in `#transport`, left of the ruler in every view; `js/panels/audio.js` is only
  Sound effects): On / Off is `audio.on` (an input stays open while off; `Sound.liveOn` asks for both), Input opens a
  pop-up above the block (`showSoundPop`) with a check box per kind (`setInput`), `#beat` only reads out, the bars show `Sound.values` from the transport's own loop (`followSound`). Trigger lines:
  `audio.lines[band]`, null until placed, when `AUDIO_LINES` only draws it. A band's hits (`Sound.hitTimes`) come from the line only
  once it's placed, so older projects keep theirs; an effect with `how: 'trigger'` always goes by the line (`Sound.fired`,
  `crossTimes`: once a crossing, again below `REARM` of the line). Live levels are measured against `tops`, which fade slowly
  (`TOP_HALF`), so a line holds when the room gets quieter. An input's Gain (`Sound.gain`, dB, this browser's, by the input's name) multiplies
  what is measured against them (before the analyser `tops` would cancel it) and lowers `TOP_FLOOR` alike. With only a BPM `values.made` is a pattern for the bars and the
  effects; the bands themselves stay 0, so live sources draw as before. Layout: `#sound` is a size container (compact at the
  play bar's height where no ruler is beside it), `--sound` wide, under the play bar below a window of 1340.
- A live input's beats (`Sound.tick`): never count what the detector hears as beats. Those thumps come early, late or not at all (the user saw
  maps skip and freeze), and a laptop's mic hears hardly any bass, so few thumps (the user got no BPM at all). `js/livetempo.js` → `LiveTempo` finds the tempo from what sets in over the
  whole sound (`hear` each frame, `find` twice a second: how alike the last 10 s are one to four beats later) and where its beats fall (the low
  bands count most); it only steers the count, whose beats follow one another exactly, each `gap` seconds long,
  fixed as it begins. So `Generators.flowAt` / `MapMotion.beats` go by `beat.gap`, never by half a second. What flashes goes by the
  thump, or the tempo's beat where none was heard (`flash`, `sinceThump`, `values.beat`). With nothing heard (`live.sounded`: hits, thumps, music with a tempo) for `TEMPO.hold` s the count stops. Paused (`moves` false) no beat or hit
  is counted, only levels go on, drawn at `Preview.rate()`. Try changes on the test tracks through a made-up mic (thin, echo, noise), as `tools/livebeats-test.js` does, not on kicks alone.
- Countdown (`countdown.js`, panel `js/panels/countdown.js`, the Overlays tab in Scenes, its Data half; each piece of data is a `.fold.starts-open` in `#data`): `project.countdown` draws
  the time left to midnight, HH:MM:SS:hundredths, on screens 1–4 (`Countdown.cells`: wall screens labelled 1–4, else cells 1–4) in
  `Compositor.finish`, last. The one effect that may read the computer's clock: only while `Countdown.live` (set by
  `Preview.draw` for its frame) and Clock 'live'; renders and Clock 'timeline' count from `lead` s before midnight.
  Glitches (transition painters with the screen's own picture as both sides, `Countdown.glitchAt`) hash 40 ms
  slots with `countdown.seed`; scratch canvases 3 and 4 are its own. `appear` shows the digits in a growing share
  of 200 ms stretches across the build-up (`Countdown.visible`); `fourThree` fits them to the middle 4:3. `Countdown.offset` (the Demo) belongs to the browser.
  `checks`: `Countdown.check` is the ten seconds at each whole ten minutes left, only the last `checksFor` minutes' if set (digits lit 750 ms of each second, no glitches but
  at its ends); it stands before `visible` and the build-up's glitches. A paused preview sleeps till `Countdown.quiet` says:
  whatever else comes to show by the clock must count there, and in `key`. `over` 'row': three screens instead (`Countdown.row`: the wall's
  highest three side by side), the year on the outer two. `again`: after `hold` the state has `rest` (ms till the year is back, 0 while
  it is): `since` is still ≥ 0 then, so whatever is only for the year's own time must ask `rest === undefined`. `scene`: what plays from midnight (`nightScene`, asked by `Scenes.at` before the
  sequence, so preview and render agree; with `border` that one is forced on in the built copy; on the grid that is there already, `Scenes.regrid`, never its own; `prepare` makes its shaders in the last minute). The digits' colours and how solid they are: `Countdown.skin`
  (a function of the project, the clock and the composition time); following the sound they are the reactions `countColour` and
  `countClear` (`REACT_ELSEWHERE`: no other effect draws those), which may never take the digits below `SOLID` in a check, from `LATE` on
  or after midnight.
- Borders (`borders.js` → `Borders`, panel `js/panels/borders.js`, the Overlays tab's Borders half): one at a time (the user's wish), and not always
  one. Which a scene has is `gothic.on` / `look.edge > 0` (both: they take turns); when they come is `project.borders`, the project's, so a
  visit goes on across scenes. `Borders.now` says what each screen shows of it, a function of the time, the seed and the hits;
  `Compositor.finishOver` asks `Borders.draw` at each one's place, and the painters take a function cell → 0–1. A new border: a
  painter with that `draw`, a name in `kinds`, `choice` and `draw`. `SAFE` flashes a second at most: keep it so. `round` lists the visits of one round, `nth` says the how-manieth of its kind one is; with `brief`
  (on in new projects, off in older ones) the Outline has its own times: `lasts` s in all (the user's wish: 5 at most, the Gothic edge 20 with
  coming and going), `pause`, `times` between two Gothic ones. `asked` (Show now) counts only
  while `Countdown.live`. Projects from before `borders` get the defaults, so theirs come and go too. `tools/borders-test.js`.
- Event name (`eventname.js` → `EventName`, panel `js/panels/eventname.js`, the Overlays tab's Data half; `project.eventName`, the project's): two
  lines, a word a screen on the countdown's row of three, drawn in `Compositor.finishOver` after the countdown, in the Gothic edge's lettering.
  The countdown comes first (`blocked`: checks, the last ten minutes, midnight, the year); only digits that flicker by earlier wait
  (`takes`). `asked` (Show now) counts only while `Countdown.live`. `tools/eventname-test.js`.
- Outline (called Wall edge before; `edge.js` → `WallEdge`, panel `js/panels/edge.js`; settings `look.edge…`, so a scene's own): the
  Wall outline card's drawing (`OutlineCard`, `steps: 'inset'`, a colour a depth from `recipe.colours`) live over the wall's screens, in
  `Compositor.finishOver` before scene transitions and the countdown. Steady and flickering lines keep their sheet and only change
  its alpha; the flicker is at most one stutter a `SLOT` (under 3 a second: keep it so). The chase lines (`CHASES`, `runs`: which lights are where on the line at a depth, drawn by
  `OutlineCard.runs` in few strokes) are the Outline's only, not the card's; style 'chases' goes by the visit's `nth`. `tools/edge-test.js`.
- Swaps with a live input (`Schedule.heard`): no beats can be listed ahead, so cells that swap `when: 'beats'` and play only live
  sources are scheduled in heard beats (`BEAT` s each, `heardTime`). Live sources draw by `now`, so nothing else notices. Clips can't.
- Midnight (`newyear.js` → `NewYear`, panel `js/panels/newyear.js`; settings in `project.countdown`, `party`): from the
  countdown's `since`, `NewYear.phase` → 'out' (glitches to black), 'strobe' (the year in static), 'fireworks', 'fade'.
  `Countdown.draw` hands it the frame, then draws the year over the last two. All hashed from the ms and
  `countdown.seed`. With `partyAll` it draws on every screen, so `Countdown.rects` is the whole layout then and once
  after (`drawnAll`). `SKIES` displays are drawn once a frame and copied to the screens. Strobe rate: 3 flashes a second
  by default, the photosensitivity limit; don't raise the default, and keep full-screen flashes out of the fireworks.
- The code grid at midnight (`midnightgrid.js` → `MidnightGrid`; `countdown.grid`, `gridSource`, `gridBlack`; off by default): from 1 s before midnight
  to 0.5 s after, then a glitch to black and the black. `Countdown.state` has `grid` (ms from midnight) then, and `since` counts from its end, so whatever goes by `since`
  waits for it by itself: never compare the clock with midnight for that. `NewYear.parts` has no 'out' with it. Each screen's grid goes on in 80 ms steps, a few a
  frame, each a function of its step (`state`). `tools/midnightgrid-test.js`.
- Gothic edge (`gothic.js` → `Gothic`, panel `js/panels/gothic.js`; `project.gothic`, a `SCENE_KEYS` key): drawn in `Compositor.finishOver` under
  the scene changes and the countdown, on the processor, in dots (a whole number of output pixels each). `half` makes one half of a
  screen once per shape and seed (~30 ms; reordering its `random()` calls changes saved looks) and the other is its mirror image; `compose` only
  compares: `needs` is how far the limbs must have grown for a dot to be there, so growing costs nothing. `limb` shortens what would come
  into the oval `CLEAR`: the middle must stay free (the test checks). All that moves is in `state` (whole turns in a seamless loop), all from the latest
  hits. `screens` works out which sides have no neighbour ('whole'). The lettering is its own (`GOTHIC_FONT`, `GOTHIC_SMALL`): no typeface to wait for; none of it
  is drawn unless `text` is on (off by default, the user's wish).
  4:3 mode is a `COMPOSITION_KEYS` setting; the play bar's button sets it for everything (`Scenes.setFourThree`: shared, own grids, cells, `program.fourThree`), and
  `Scenes.fourThree` says 'on' | 'off' | 'mixed'. Opening a project never sets it.
  A key added to `SCENE_KEYS` needs its default where an older scene is opened (`openScene`, `Batch`), or it keeps the last one's.
- Mosh (`mosh.js`) is the one stateful effect: it keeps per-cell history and the last frame in a `Mosh.state()`
  owned by the renderer (the preview has one, each export makes one). `Compositor.finish` swaps the source for
  the moshed copy before anything else draws. It works on two whole pictures (`cur`, `prev`): the source copied
  once, each cell's events drawn into its part, the trails one draw of `prev` clipped to the cells (per-cell
  canvases cost four draws a cell); the small past-frame ring is kept only for stutter / rewind. Its events come from seeded time slots, never from frame counts
  of the renderer; the export renders from frame 0 (in loop mode after `Mosh.preroll` frames from the end).
- With the timeline on, `Scenes.at(project, time)` is the project to draw (a cached copy built from the
  scene playing then, with `sceneItem` set). The preview and the export call it every frame and draw with what
  it returns, recomputing the layout when it changes; `Project.data` stays the working setup the panels edit.
  One grid for the whole show (the user's wish): `COMPOSITION_KEYS` are the project's (`project.composition`, from every edit by
  `Scenes.keepGrid`), and a scene plays and opens on them unless its `ownGrid` is on. Read a scene through `Scenes.dataOf(project, scene)`,
  never `scene.data.cols` / `cells` for what it shows; cells that don't fit wait in `data.spare`.
  Settings a scene keeps are `SCENE_KEYS`; anything new that belongs to the look of a grid goes there too.
  Several scenes picked in the list: `Project.changed` first makes the open one's edit to the others (`Scenes.editAll`: what differs from the
  open scene's data, setting by setting; `whole` for a preset; never what a cell plays), so an edit must not touch what it didn't mean to change.
  A list's names are `UI.nameField` + `nameRow`: a double click edits, a click is the row's.
  A scene changes only through edits while it is open in Scenes (or picked with it; `Scenes.syncOpen`, from `Project.changed`) or
  the sequencer's bar edits, and `Scenes.at` builds only from scenes (a gap in the base layer is `Scenes.gap`,
  an empty grid, never the working setup). Never hand a scene's `data` (or anything
  in it) to the working setup or another scene without a deep copy; `tools/scenes-test.js` checks all of this.
  A random bar takes over cells (`rule.source`) or, `rule.takes` 'scenes', the whole picture with `rule.scenes` in turn (`event.scene`): ask
  `Scenes.takes`, not `rule.source`, whether it plays. Two such bars take turns (`events` over `roll`). `Scenes.prepare` makes those scenes' shaders ready while the sequence plays.
  A whole-picture bar draws with its own scene's SCENE_KEYS; a 'groups' bar's cells carry their scene's 'auto'
  choices (`Scenes.ownCell`).
- Mask bars (`masks.js` → `Masks`, panel `js/panels/masks.js`; `bar.kind` 'mask', `bar.mask`): drawn over the picture in `Compositor.finishOver`,
  after the scene changes and before the countdown (midnight must never be covered), so they aren't in `Scenes.playing` or in the key of
  the built copy; `made.claimed` says what the layers above a mask took, which it leaves alone. All of it goes by the time since the bar's start, the seed
  and `Sound.hitsBetween` (a live input's from `live.times`), never by the frame before. A reveal must end whole however few hits
  come (`LATE`). `SAFE` changes a second at most in flashes by default: keep it so. Rows, columns and the middle come from `places`
  (the wall's screens, else the grid). A cut bar keeps `whole` and `rollIn`; setting its length drops them (`UI.maskWhole`). `tools/masks-test.js`.
- Live sources (`generators.js`, panel `js/panels/live.js`, Global group): `project.generators` are recipes; a cell
  plays one as a source `{ kind: 'gen', id }`. `Schedule.at` gives it no layers (no deck, no `ClipReader`) and
  `Compositor.cells` / `drawMatrix` draw it with `Generators.drawCell` (`drawsItself` / `drawSelf`, like image
  cells). One shared WebGL OffscreenCanvas: pass 1 per character (cols × rows from the cell's size in output
  pixels and `rows`, so preview and render share the grid), pass 2 per pixel from a glyph atlas, then `drawImage`.
  What it draws is `Generators.state(gen, project, time)`: `Sound.values` / `Sound.lastBeat` (a 120 BPM grid
  without a track or BPM), hits and auto patterns hashed from `gen.seed` and the beat's number, never
  `Math.random()`. `GEN_PATTERNS`' order is the shader's pattern numbers: add new ones at the end. Loop mode draws
  the state at time + duration under the start, fading over the loop's blend. Per cell (`gen.vary`,
  `Generators.variation`): a hash of `cell.seed` offsets time, the beat number and the auto-change phase ('offset')
  and the seed ('own'); the sound is always read at the composition time (`state(gen, project, now, { t, cell })`).
  In folders: a recipe id can sit in `bin.clipIds`; `Media.playlistFor` hands the schedule
  `Generators.clipFor(project, id)`, a stand-in clip (`clip.live`, `LENGTH` s). `Schedule.stateAt` gives its layers
  `now` (`liveNow`); the preview's `CellPlayer` and `Exporter.readCells` open no deck or reader for a `clip.live`
  layer and draw it with `Generators.picture` (a 1920 × 1080 picture whose `paint` draws the recipe, cropped like
  a clip). `tools/live-test.js` checks all this.
  Over a video matrix group from a folder, styles that give each screen a part of its own (`Generators.FIT_WALL`) are drawn at the
  group's shape (`Compositor.drawLayer`), not cropped from 16:9: their screens are shares of the whole picture. A new one goes in that list.
  4:3 mode: `Generators.stretched` draws the recipe three quarters as wide and stretches that, for cells and layers alike; whatever
  else draws a recipe into a cell must go through it (a matrix group's picture is never stretched).
  The gaps of a wall aren't worked out (the user's wish), but counted in: a group's picture is laid out over them as ever, and `Generators.seen` (set in
  `drawMatrix`, null in a TV transition, which moves pictures about) says which parts land on a screen (`parts`): `drawShape` draws only those (scissor), the woven
  iris' pieces through a stencil (`GenWeave.keepTo`). A screen must show the same to the pixel (`tools/angels-test.js`): a shader that looks further round than
  `ROUND` / `EDGE` needs more there. Only for finish 'plain', drawn straight into the group's canvas; anything by way of another canvas is drawn whole.
  Shaders must get through Direct3D's compiler (Chrome on Windows). Shaded relief didn't (23 December): `ways()` returned
  early inside a shape that returned early, the compiler never finished and overflowed its stack, the GPU process went down
  six times, and then Chrome gives no WebGL at all. SwiftShader here shows none of this. So: no early `return` in the maps'
  helpers, loops only search and leave with `break` (shading after them), pictures are read with `LOOK` (`liveview-test.js`
  checks the loops). A new shader is worth running through the real compiler: ANGLE's Windows DLLs and `d3dcompiler_47.dll`
  from an Electron zip, under Wine; over a few seconds is too long. The ASCII patterns are built one or two at a time for
  that (`Generators.fieldsFor`; both layers on Auto: a shader each, B drawn first into a texture A's reads). `GenShapes.AT_ONCE` are made at a time; one the card was lost to is `skipped`
  (localStorage, by a hash of its code). `Generators.setup` may return null for a while after a loss (`lose`, `RETRY`):
  don't take that as drawn. It never stops asking (`LATER`): on the user's show computer (Intel UHD 630) Chrome's graphics process
  crashed nine times in a night (31 December), and at the third in a few minutes Chrome gives no WebGL until it is restarted, unless it was started
  with `--disable-gpu-process-crash-limit` (`tools/start-show.bat`). The note of a loss says what was drawn (`Diagnostics.running`). The Live view runs Quality Auto itself (`liveJudge`).
  Styles (`gen.style`): 'ascii' (above), or 'lines' / 'forms' (`js/genshapes.js`: `GenShapes.CODE`, one `vec3
shape(q, t)` each: light, place on the palette, cover). Add a shape at the end of `GEN_LINEWORK` / `GEN_FORMS`
  (Auto picks by number) and to `CODE`; every random choice in it hashes `uOwn` (the recipe or cell) or `uSeed` (the
  beat). Each is its own program, compiled when first needed: the preview shows the background until it's done
  (`KHR_parallel_shader_compile`), a render waits. 'plain' is one pass; 'pixels' / 'ascii' write pass 1's texture.
  'maps' (`js/genmaps.js` → `GenMaps`; `gen.map` / `land` / `zoom` / `lettering` / `title`): `GenMaps.land` makes a tiling
  256² height field once per seed (~0.1 s; reordering its `random()` calls changes saved maps), the shader reads it as
  a texture, the lettering (`MapPen`, VT323 from `vendor/vt323.js`, two colours) is drawn in 2D over it in
  `GenMaps.paint`. Shader and lettering share `GenMaps.view(gen, state, w, h)`, `place` / `under` repeat the shader's
  projection (slices too): change both. What `paint` adds to `state` (`small`, `near`) is part of the `drawn` key.
  Survey (`js/genshow.js` → `GenShow`, `gen.play === 'survey'`; 'drift' is the default and draws as before): eight `STEPS`
  of `gen.pace` beats, all of it a function of the recipe and `state.flow` (beats with the part gone by,
  `Generators.flowAt`). `GenShow.moment` is the camera and must never jump, also between cycles (`npm test` checks); it
  reaches the shader through `state.cam` → `GenMaps.view` (`spin` turns flat maps, `turn` the slices). Big pixels:
  `state.block` output pixels each, `paintPicture` draws the map that much smaller. Displays are functions on `SET`; new
  ones get a place in `layout`. New random choices hash with a salt of their own; changing a salt changes saved looks.
  Real places (`js/places.js` → `Places`; `gen.land` is a `PLACES` id or 'anywhere' with `at` / `km`): `places/<id>.js`,
  loaded as a `<script>` when first asked for, packed by `tools/places/pack.py` (don't edit or format them).
  `GenMaps.land` is null until it's there: `Generators.paint` fills the background, a render waits (`Places.ready` in
  `settle`). A `land.real` has its own `side`, `km` and `base` (its lowest metres), doesn't repeat (`wrap(d, land)`, the
  camera stops at its edges), and water is `shore` (a distance), not a height: ask `GenMaps.wet` / `reading` / `metres`,
  never compare with `land.sea`. Streets are a 1024² texture of distances (R main, G small, B metro). 'anywhere' asks
  only the tile server for heights; they're kept in `PlaceStore` and by `Bundle`.
  Any place typed in (`gen.land === 'city'`; `js/tiles.js` → `MapTiles`, `js/cities.js` → `Cities`, `js/citymap.js` →
  `CityMap`): the panel (`findCity`, `readSpots`) finds it once and the recipe keeps the answer (`at`, `km`, `cityName`,
  `town`, `spots`), so a land depends on nothing but its recipe and what `PlaceStore` has. `MapTiles` reads Overture's
  PMTiles by ranges (works from `file://`, no key; the server keeps two releases, so never fix one in the code). Zoom 13
  has every street but not every one's class (`mend` joins main roads up); 14 has all, and is asked for only round
  `land.picks`, where the zooms go. `uNear` / `uClose` in the contour shader is the square round the target from those
  (`CityMap.texture`; a worker makes the next one, `soon`; a render on the spot, the same). Changing `choose`, `mend` or
  what is kept changes saved looks. Anything new kept in `PlaceStore` goes in `CityMap.keys` for `Bundle`.
  `tools/city-test.js` stands in for the server; try real cities by hand after changing the reading.
  Lists of places (`js/placelists.js` → `PlaceLists`, panel `js/panels/placelist.js`): `gen.listText` is what was typed (any
  file is turned into such lines), `gen.spots` what was found. `route(gen)` splits a list that doesn't fit on one map
  (`gen.roam`); then a 'city' recipe is a tour: ask `GenTour.on(gen)`, not `GenTour.is(gen.land)`, and `GenTour.moved` for when
  it last changed maps (a cycle is a place, several can be on one map). `land.listed` is the list's order; recipes from before
  lists are 'mixed' without `roam` and draw as they did. Only `lookUp` (the button) sends anything typed anywhere.
  Sound triggers (`GEN_TRIGGERS`, `gen.onZoom`…): `state.hits[key]` is [hit number, seconds since] from
  `Sound.lastHit`; what they do is a function of those two (`GenShow.pushed`, `picked`, `struck`), never a counter.
  Callouts (`js/gencalls.js` → `GenCalls`, `gen.calls`): `up` lists those showing (`{ site, age, gone }`) from
  `state.flow` or, with `onCall`, from `state.calls` (`Generators.recent`: the latest hits with the flow at each; a live
  input keeps its last 24 in `Sound.live.recent`). A hunt on hits `leads` the survey: `GenCalls.moment` stands in for
  `GenShow.moment` and must give all it gives, without a jump. Sites are kept on the land (`land.hunts`).
  Journey (`js/genjourney.js` → `GenJourney`, `gen.play === 'journey'`): `moment` gives what `GenShow.moment` does (steps
  named as the survey's) plus `stage` ('globe' | 'map' | 'city'), so `GenShow.scene` draws its map and displays;
  `picture` / `over` draw the globe (`GenGlobe`) and the model (`GenCity`, kept on `land.cities`). `GenShow.shot` is a
  recipe at a moment and `before` the one it takes over from; `GenChange.paint` mixes the two (`gen.change`, 'cut' as
  before). A tour (`gen.land` 'tour' / 'worlds') is resolved once, in `Generators.paint` (`touring` → `GenTour.at`, the
  original in `.tour`): `GenMaps.land` takes only resolved recipes. `GenInvent` makes lands with `Places.make`, so
  `land.real` means "has edges, a shore and coordinates", not "exists" (`land.invented` does); reordering its
  `random()` calls changes saved maps. `GenRadar.out` is the rings, from `state.flow` or `state.pings`.
  Movements: `GenShow.mover(gen)` gives what has the `moment` for `gen.play` (GenShow, GenJourney, GenWire, GenScroll); each
  takes the recipe last and must give all GenShow's gives. Wireframe city (`js/genwire.js`, `gen.play === 'city'`; the
  panel lists it as a style, 'wire', but its style is 'maps'): `GenWire.city` says how much of the model is there
  (`grown`, `rise`, `rolling`, `under`: its map still showing), GenCity / GenTraffic draw it. Traffic is a function of
  `state.flow`. `GenCity.of(…, town)` invents a town where a land has no `lines`. Real buildings: `PLACE_BLOCKS`,
  `places/<id>-blocks.js` (`pack.py`'s `BLOCKS`) → `land.blocks`, on every real land that has that spot on it.
  Scroll (`js/genscroll.js`): the camera's place goes on past 1; `GenScroll.tracked` works out what's locked on to from
  where it is, never from the frame before; `picked` is settled once per land so nothing changes in mid-crossing.
  Its `state.flow` is `Generators.evenFlow`, never the uneven beats of hits or a live input (`state.tempo` / `state.beats`
  are set when the two differ), and nothing on its map may pulse: no lift, scan or jolt. `GenShow.views` measures every
  camera's widest view: whatever changes that with the beat throws the map about (`state.punch` is 'drift' only).
  `GenMaps.view` with a camera and 'flight' needs `cam.far` (the way come, not wrapped), or the net slides over the land.
  Targeting (`gen.hud === 'targets'`, scroll only, 'displays' draws as before; `js/genfield.js` → `GenField`, settings
  `FIELD_DEFAULTS` + `sides`; `GenShow.onMap` hands over to `GenField.paint`): places on a land are ranked once
  (`spots`), so counts only add; everything moves on `f.T`, seconds of the even flow (`state.hud().rate`), never the
  beats, and `f.look(T)` is the camera at any such time. `GenTargets` (corner windows: `timing` plays them forward from
  0, `aim` picks what each shows; those up together pick in the order of `turn`, not of time) and `GenWar` (a salvo a hit, worked
  out from what was in the picture then) must give the same whatever the playhead did before. A missile is a place on the land for each time (`GenWar.place`); its trail is those
  gone by, so it never moves with what fired it.
  `GenNukes` (`js/gennukes.js`, `gen.nukes`, 0 by default): a drop is worked out from the bomber's turn, the land and the camera alone, never from
  the missiles, which ask it instead (`busy`, `gone`). What decides where things
  are goes in `f.key`.
  `gen.sides` is always a new list (`GenField.normalise`, the panel), never changed in place. `tools/field-test.js`.
  Zoom-in map (`js/genseek.js` → `GenSeek`, `gen.play === 'seek'`): a cycle of eight `gen.pace` steps on the even flow, like
  the scroll's: nothing on it may go by the beats. `moment` ties the camera's way from the target to the width of the view
  (a zoom about a fixed point), and a cycle ends in the next one's wide view. Its invented land is `GenMaps.vast`: 512
  points and 48 km a side, a land of its own under a key of its own (`land.side` / `land.km` are set on it, never on the usual ones, whose
  `random()` calls it leaves alone); a linked follower gets `gen.vast`. Its level lines (`state.smooth` → `view.fine` → `uFine`)
  fade in between each two as it gets closer; `uFine` below 0 draws the other maps as before. `tools/seek-test.js`.
  The target is in the very middle from the moment the view goes in till it's out again (`look`; near a real land's edge the
  wide view is less wide for it): the test checks. `gen.scout` puts a loop over the land (`round`) before each target, and all the steps
  come `SCOUT` later then: ask `steps(gen)` / `s.when`, never `STEPS`. `gen.rounds` turns the view while it is close (`cam.spin`, back to
  none or a whole turn on the way out). Both are 0 by default and then draw as before.
  Its transitions (`js/genlens.js` → `GenLens`, `js/genscan.js` → `GenScan`, panel `js/panels/lens.js`, `gen.cam…`): a shot is
  one of each of `CAM_MOVES`, `CAM_BREAKS`, `CAM_FROM`, `CAM_FOCUS`, `CAM_LIGHT`, `CAM_SCANS` and a shake; `pick` says which for
  a zoom (`camMix`), `times` how long (`GenSeek.when` puts them in the cycle), `way` / `shaken` move the camera, `at` works
  out the levels from the time since it began, `picture` draws a source through them (it needs only a function that draws it
  sharp). Everything round is round `lens.centre`; a scan that `reveals` draws the view before (`lens.old`) where it hasn't
  been. A new part: a name at the end of its list and, for a break-up or a light, a function of that name on `GenLens`, for
  a scan on `GenScan`; a break-up only draws a whole picture of few pixels into `out`, `broken` lays it over in strips. Moves
  must be 0 and 1 at their ends (the test checks). Keep whole pictures of a break-up about as bright as the map (no flashes).
  Links (`js/genlink.js`, `gen.link`): `GenLink.follow` swaps a recipe for one with its leader's land, `sites(n)` (asked for
  in `GenShow.target`, by leader and followers alike) and, for a wireframe, `led` (cycle, beats since the pick, flow).
  Sizes go by the cell's output pixels, so the preview matches the render; `settle` waits for the typeface.
  In the preview a land not made yet comes from a worker (`GenMaps.ready`, `startWorker`: from the functions' source, so
  what it lists may use nothing else) and the cell shows the background meanwhile; a render makes it on the spot. Slices
  and fly-overs read a second texture (`tall`: the highest land near each point) and jump over levels and rows it rules
  out; a skip must be exact (`live-test.js` compares with none).
  A real place's own `tall` is its buildings' heights: the textures' pixels wait under `flatPixels` / `tallPixels`. Its slices
  read the shore from a second texture (`uShore`); a fly-over goes past its edges over its mirror image (`fold`).
  The one thing on an evenly moving map that hears the bass is `gen.landPulse` (`state.waves` / `surge` in `MapMotion.state`, `crest` in the contour shader): light and line
  weight only, never the camera; 0 by default.
  Movement on the beat (`gen.play` 'drift', and the sequences: `gen.sequence`, which `normalise` turns off for the others) is `js/mapmotion.js` (`MAP_DEFAULTS`: every setting, flat on the recipe): from the beat's number (`beats`: `n`,
  every 4th a 1) and the time since it, never counted up. `state.hops` / `state.stops` climb by one a move (whole part:
  where from; the rest: how far there; whole = arrived). `MapMotion.shot` lays a sequence's shot over the recipe
  (`Generators.paint`, before `state`); a shot sets what is seen, the movement sliders stay the user's. `gen.shots` and `gen.jolt` were `pace` and `punch` in
  two builds of 23 December without the survey, which has those names itself (`MapMotion.older` reads such recipes). Settings that
  decide the picture under the lettering go in `MapMotion.key`. A fly-over's rows are fixed to the land (`fly`,
  `uGone`), so it only flies straight. Panels (`js/mappanels.js`): `arrange(stop)` places them for one stop of the cursor,
  `place` slides between two; the map's labels keep clear of them (`plan.panels`).
  All of the WebGL canvas is copied for every picture taken from it: `Generators.fit` keeps it as small as the pictures are.
  The preview shares `Generators.MOST` pixels a frame between all plain shapes (by `Preview.power`), a render never
  does (`Cameras.live` tells them apart). `Generators.warmUp` checks that WebGL pictures arrive before any is kept
  (a render waits: `settle`). `Generators.drawn` keeps the last picture for a cell asking for the same: anything new
  that decides a picture must be in its key. Defaults must draw what older recipes drew.
  'dots' / 'vectors' (`js/genart.js` → `GenArt`): shaders in `GenShapes.CODE` like the lines; `GenArt.ITEMS` works out up
  to 48 rectangles / points in JS (`uItems`) for trails, circuit and network. `GEN_GROUPS` sorts styles for the panel and
  the gallery: a new style goes in one of them. `uMirror` folds `q` before any shape.
  'screens' (`js/genscreens.js` → `GenScreens`, `GEN_DESKS`): each desk is a function drawing in 2D with `DeskPen`
  (sizes in text heights, from the cell's output pixels and `gen.zoom`), everything hashed from the seed and
  `state.flow` / `hits`; then `CODE.crt` (a whole shader: a string in `CODE` gets no HEAD / TAIL). All names and numbers
  on them are invented: keep it so (the Code grid's `words` / `wordShare` are the user's: `worded`, `wordAt`). The typefaces load late: `Generators.ready` and `settle` ask, 'livefont' tells.
  Mission control hears through `heard` (all 0 when silent) and draws what it sets off in `signals`: anything new that reacts there asks `heard`, not `state`.
  The Tiled desktop (`js/gentiles.js` → `GenTiles`, desk 'desktop'; from a recording the user sent, all in it our own) isn't drawn by the canvas: `TileBits` is a
  byte a dot, filled by plain loops and uploaded once, a dot a whole number of output pixels (big in small cells: dots are what it costs).
  `plan` is from the seed alone (reordering its `random()` calls changes saved looks), `sizes` from the turn, the hits' ages and the time. Ask `b.hot(other)`
  for the accent: with one colour there is none. Letters: `vendor/fixed6x10.js` (public domain). A new window: `NAMES`, `WINDOWS` (that changes saved plans too).
  Auto leaves it out (`Generators.picks`), so that older projects keep theirs. `tools/tiles-test.js`.
  `gen.scans` (off in older recipes: then all must stay to the dot) brings in the windows of `js/gentilescans.js` (`SCANS`, never in `NAMES`) and, over a wall, a
  plan, pointer and dock a screen (`regions`, `share`); every fourth turn the FLYOVER is the open one on all of them, one land across (`u.view`). Its lands are
  `GenScans.LANDS` again in JS (`RELIEFS`): a new land needs one there too, in the same place.
  Scan field, Index, Carapace (`js/genscans.js` → `GenScans`, shaders in `js/genscanshaders.js`; desks 'field', 'index', 'carapace', from pictures the user
  sent, all in them our own): letters in 2D, pictures from the card through `card` (into the live sources' canvas, copied from there; `d.late` while a
  shader is being made, `NEEDS` lists them). The field's marks are points of a grid fixed to the land (`uFrom`, whole steps): never move them with the camera.
  Desks of panes (`GEN_PANED`, `gen.panes`, off in older recipes) have several layouts: a list of { pane: [x, y, w, h] } handed to `GenScreens.panes`, which says where each is
  now, also on its way to the next (the Index: `GenScans.indexed`, whose plates differ in number). The first of a list is how the desk always was: keep it to the pixel. Whatever a
  desk draws goes by its pane's rectangle, never by `w` / `h`. Over a row of screens they are drawn at the wall's shape (`GenScans.fits`) and `onWall` puts
  the panes' edges on the gaps. `due` is the timing, shared with the field's lands.
  Its lands (`LANDS`, a shader each: `scanMarks0`…) go by `land(d, state)` (`gen.terrain`); a new one: an entry there, one in `genscanshaders.js`'s `LANDS` and in `NEEDS`.
  All three are drawn at the shape of the wall they are on (`fits`, `Generators.fits`); the field keeps its windows and the sight on its screens.
  What strikes goes through `struck` (nothing to hear: nothing). A limb is an arc (`limbs`: 32 at most, as the shader's lists); the code behind is one
  texture that wraps, so its rows are a whole number of the height. Another salt or word changes saved looks. `tools/scans-test.js`.
  'bio' (`js/genbio.js` → `GenBio`, shaders in `js/genbioshaders.js`; `gen.bio` / `scope` / `readout`, and `grow`, `swell`,
  `stir`, `flash`: GEN_SOURCES names): a specimen is one GLSL function `Bit bit(q, t)` (outline distance, height, insides);
  `SCOPE` lights it the four ways, asking for it three times a pixel for Electron, so keep it cheap. All growth is a function
  of `state.steps` (`GenBio.state`; from `BEFORE`, a multiple of every cycle's length, 4–9 steps: keep it one if you add a
  length). Specimens of many bodies: `GenBio.BODIES` → `bindBodies` (a float texture of them, one of which reach each tile);
  `reach` must cover all a body draws, or its tile's edges show. A colony (`colony`) and branches (`branches`) are worked out once
  per seed (~40 ms) and kept; reordering their `random()` calls changes saved looks, and the colony's end must stay the
  start of the next (`tools/bio-test.js` checks for jumps). `branches`' `side` repeats the shaders' widths: change both.
  'angels' (`js/genangels.js` → `GenAngels`, shaders in `js/genangelshaders.js`; `gen.angel` / `ink` / `grain` / `stagger`, and
  `strikeOn`, `turnOn`, `gazeOn`, `tenseOn`: GEN_SOURCES names): all movement is a function of the latest hits' ages
  (`strike`, `opened`, `notch`), worked out in JS into `state.angel` and handed over as uniforms. The Throne is no march: each
  pixel's ray meets three bands exactly, and one eye is shaded, the one in front. Reach's limbs are curves of angle by distance
  from the middle (`bowed`), so a pixel needs no search for the nearest point; the first in the list lies in front; Strands go outwards the same way
  (`swung`). Under the land is one `height`, its lines from the card's own slopes (`SLOPES`, `contour`). The Throne's strikes are `STRIKES`
  (`gen.strike`; what each adds to a wheel, by the seconds since it was hit; 'burst' must draw as before): one more is an
  entry there and in `GEN_STRIKES` (before 'mix'), but that reshuffles what 'mix' plays in saved projects.
  How its wheels stand between strikes is `stands` (`gen.rest`; `pose(own, n)` is the nth way; 'fixed' must draw as before). A new angel: a name at the end of
  `GEN_ANGELS`, a method of its name in capitals like `THRONE`, a shader from `EYES` and `INK`. Eyelids must get thinner as an eye opens (`LID`): the
  user asked for that on all of them. Dither is one drawn pixel a dot (`GenAngels.dots`, whole screen pixels, so it's also the
  lightest); the other inks are drawn 1.5 times as big and brought down.
  The Feather iris over a wall (`js/genweave.js` → `GenWeave`, `gen.weave`; 'one' is the old iris, untouched): the one live source made of pieces
  instead of a shader over the whole picture. `plan` is worked out once per recipe and wall (`seededRandom`: reordering `arrange`
  changes saved looks) and kept as a texture of pieces; a frame sends only the ropes' points (`ways`), the rings and the back-to-front
  `order` (new only while a turn twists the ropes). `VERTEX` has a branch for each kind of piece: its list and `grow` go together. The picture
  that makes is inked by the shape `woven` (`GenShapes.WITH`: it needs `wovenMesh`). Whatever draws a picture for a wall's screens says so with
  `GenWeave.over` (drawMatrix, the Live view); a cell alone gets a small wall made up. Nothing here may count up or
  use whole points of a rope where it meets an eye (`detour`, `edge`): it twitches. `tools/angels-test.js` checks that no rope lies over an eye.
  'statues' (`js/genstatues.js` → `GenStatues`, shaders in `js/genstatueshaders.js`, scans in `js/statues.js` → `Statues`): the one style
  that draws triangles. `GenStatues.scene` draws stone, blocks (instanced cubes) and wires into a picture with a depth buffer,
  before `drawShape` lays the `statue` shader over it; all of `PROGRAMS` must be made first (`GenShapes.VERTEX` has their vertex shaders,
  `Generators.wholePicture` puts back the triangle the others draw with). No sampler may be left on the picture drawn into: a
  feedback loop draws nothing. Whatever makes a texture binds it, so make it before binding others. `statue.figures` and `open` (the wings) are
  all that moves; there are no shadows and no ground (the user's wish: they float).
  `LEVELS` / `level`: Detail decides only the work (triangles, fine marble, smooth edges), never how big the blocks are. Files
  `statues/<id>.js` come from `tools/statues/pack.py` (don't edit or format them); `Statues.has` is false until they're
  there, a render waits (`settle`). A new statue: `STATUES`, `GEN_STATUES` (at the end), `SCENES`, `FRAMES`, `statues/LICENSE.md`.
  `christ` and `pieta` are CC BY-NC-SA (no money made with them, credited): keep that said wherever they're listed.
  `tools/statues-test.js`.
  'crucifix' (`js/gencrucifix.js` → `GenCrucifix`, shaders in `js/gencrucifixshaders.js`; `gen.crucifix` / `haloOn` / `woundOn` / `jerkOn`): a flat
  figure (`statues/crucifix.js`, by `tools/statues/crucifix.py`: normals, depth, distance to the outline) drawn a screen at a time (`draw`, with
  a scissor: gaps cost nothing), so it is the one shape with several draws. `parts` says which piece of the paper and of the figure
  each screen of `GenWeave.wall` has: on a cross (`cross`) the head, hands and feet must each lie on a screen whatever the gaps (the user's TVs
  hang a picture's height apart), else it's one whole figure. Everything placed on him goes through `place`, in the figure's measure. No Mirror:
  a screen's piece knows nothing of the others'. CC BY-NC-SA like `christ`. `tools/crucifix-test.js`.
  'stills' (called Picture slices in the app: a map is named 'slices' already, and shaders share one list of names; `js/genslices.js` → `GenSlices`, `js/gensliceprep.js`, `js/genslicepictures.js`; `gen.pictures`, a folder of `Images`, and
  `GEN_SLICE_DEFAULTS`): a picture is prepared once (`slicePrep`: self-contained, its source runs in a worker; a render does it on the
  spot): brightness, outline, a number per window in one texture. Time goes in ticks (`rate`, about 30 a second); `moment` is what one picture shows at a
  tick, a function of the recipe, the hits and the tick (`hash`: another salt changes saved looks). The one thing that needs
  what came before is the flash limit: `limited` plays the ticks from fixed places (`ERA`, `BEFORE`), so a jump and a render agree, and
  the next era's run gets ready a little a frame. A source
  about to come on too (`catchUp`, from `Ahead`): whatever comes to decide a run's key there must be the same in the real drawing. It goes by an estimate (`measure`): whatever else comes to light a screen up must be in
  it. `tools/slices-test.js` counts the flashes on the pixels; keep the limit on by default. The pictures of the user's mockup have no known
  licence: only drawn ones in the repo. What a live source plays from the image library goes in `Library.usage` and `Bundle.missing`.
- Ready before it comes on (`js/ahead.js` → `Ahead.getReady`, once a frame from `Preview.drawFrame` while playing): `Compositor.rehearse` walks what
  will be on screen up to `LEAD` s ahead, drawing nothing (`Ahead.planning`: `Generators.paint` hands each source to `heard`), and what those need is
  made a little a frame into the caches the drawing looks in: slices' runs, statues' scans and blocks (`Statues.getReady`, a worker), lands,
  wireframe cities and measures (`GenShow.getReady`), a zoom-in map's first close-up (`CityMap.begin`). Anything new that takes over
  ~5 ms the first time a source is drawn belongs there; it must be the same as made on the spot (a render never comes here).
  `tools/ahead-test.js`.
- Nothing to listen to (`Generators.silent`: no track, BPM or live input): `beatAt` still counts 120 a minute for what
  changes, but nothing may pulse or be thrown about with it. `state.silent` has `uPulse` 0, no lift, scan or jolt, `hops` that
  climb evenly along a smooth `MapMotion.curve`, and of the Sound triggers only `GEN_UNHEARD`; `gen.even` (set in `paintNow`)
  makes the cameras' four jumps in one move (`GenShow.closer`). `uBeat` (ASCII highlights) and `uTurns` (`uSeed`, running on
  smoothly) are for what must go on. New reactions hang on `uPulse` / `state.hits`, never on `since` or `beat` themselves.
  With sound or a BPM all is as before. The Live view has no sound of its own and shows only what is heard (`UI.liveHears`: a
  paused track is no sound; a BPM, device or tab goes on; `look.strict` also stops Glitch, Hits and Highlights with nothing to
  hear), else what a cell shows. Paused, its preview has its own clock: ask `Sound.time()`, not `Clock.time`, for when the sound is
  heard (bars, count, Tap, a live input's hits).
- Live sources as files: `Generators.folder()` is the Library's folder of all sent ones (id `Generators.FOLDER`), made up from
  the project's recipes and never in `Media.folders`: ask `Media.folder(id)` / `Media.folderList()`, and take an id of
  `clipIds` through `Media.clip(id) || Media.standIn(id)` (`Fill.sourceOf(id)` is what a cell plays for it). A recipe added or
  taken away must call `Schedule.mediaChanged()` ('bins' does), since cells may play that folder. `LiveThumbs`
  (`js/livethumbs.js`) makes a row's picture: one at a time, never while playing or rendering, kept in `LookStore`.
  Deleting goes through `UI.takeOutLive`. `UI.playLive` runs the picked one in Details, only while it's on screen.
  `tools/livefiles-test.js` checks it.
- Clip and Show (`project.playback`, 'clip' | 'show'; the switch `#playback`): ask `showing(project)` whether there is a length
  at all and `looping(project)` for Seamless loop, never `playback` or `loop.on` (a render is always of the Clip;
  `Exporter.asShown` only while a still of a Show is made). In a Show `Clock.time` only climbs, so nothing may grow with
  it or be listed up to it once: `Sound.beats` reaches to `Sound.horizon` (by the hour; a track's `lapped`), swap timelines
  start at an era (`Schedule.eras`, the same for cells with the same settings) and keep only the latest segments
  (`segment.index` isn't its place in the list). On the ruler and the lanes a time is `UI.onRuler(time)`, back with
  `UI.fromRuler`; their length is `UI.rulerLength()`, not `exportDuration`.
- Synced live sources (`js/gencopies.js` → `GenCopies`; `cell.synced`, set by Fill's Start: Synced, taken away by Staggered):
  every such cell shows one picture, whatever `gen.vary` says: it has no seed for a live source (`GenCopies.view`,
  `look.cell` null) and one seed for swaps and shuffles when it plays nothing but live sources (`Schedule.seedOf`; clips keep
  their own). `GenCopies.draw` makes a picture once per `Compositor.cells` and copies it (`vary: 'off'` cells of one size
  too). Whatever else comes to decide a live cell's picture must be in its `moment` / key; anything of a cell's own is drawn
  over the copy, in the compositor, not in `Generators`. Nothing is kept between frames.
- At the loop (`js/genloop.js` → `GenLoop`; `gen.atLoop` 'auto' | 'fit' | 'transition' | 'cut', `loopEffect`):
  `Generators.drawCell` hands over to `GenLoop.draw` (Clip) or `onward` (else: the pattern's own time goes back to 0 every two
  hours, since shaders count in 32 bits). Fit: shaders are made again with `#define LOOP` (names ending in `~loop`,
  `GEN_LAP`), where a speed goes through `CYC` (for sin), `LAP` (for fract), `WAY` / `LAPS` / `LAID` (over noise); without LOOP
  these must stay exactly what is written in them. Maps make whole cycles: whatever is picked by a cycle's number goes
  through `GenLoop.wrap`, a speed along something that comes round through `pace`. A new shape that comes round goes in
  `GenLoop.SHAPES`; without that it has a transition. Compare the last frame with the first (`clipshow-test.js`).
- Scene changes with the project's Transitions (`js/genscenes.js` → `GenScenes`; `gen.scenes`: 'own' draws as before,
  'cut', 'project'): `changes` works out from the recipe and the time when it last went on to something else (`ago` in
  beats; a new kind of change, movement or screen goes there), `paint` (from `Generators.paint`; `paintNow` is the recipe
  by itself) mixes the picture now with a still of the last frame before it, through `Transitions.draw` or a blend. The
  still is drawn from the recipe at that moment (`before`), never kept from the screen, or a render and a jump would
  differ; whatever decides it must be in its key. A live input's beats only know the latest: while the still is
  drawn, `GenScenes.past` says what they were. What can't be drawn yet counts itself in `Generators.missing`, and then it
  cuts. `Generators.picks` is what Auto picks. `tools/livescenes-test.js` checks it.
- The Live view (`js/panels/liveview.js`, key 3; its key is 'sources', since old saved 'live' means Overlays): covers the
  preview and draws one recipe with `Generators.paint` in a loop of its own, asleep when held, hidden or rendering
  (`wakeLive`). Drafts are recipes with `draft` (true, or the id of the sent one they change): whatever lists or plays
  recipes outside this view goes through `Generators.sent`. Edits in the Live panel go through `liveEditable`, which
  makes that copy only in the Live view; `sendLive` puts it back under the same id. The panel section is moved between
  `#right` and the Global group (`moveLiveSection`); what the view replaces has the class `not-in-live`.
  `tools/liveview-test.js` checks it all.
- The Live view's bottom bar is `#live-strip`, in the ruler's place under the transport and exactly its height, so the
  picture has the same place as in Scenes; the gallery scrolls sideways there. `liveStage.middle` ('composition' | 'live') is what the
  middle shows: ask `UI.liveShown()`, never `view === 'sources'`, whether the live preview is on screen. Picking or changing a source
  shows the live preview (`showMiddle`), since the composition can't show a draft.
- Cameras (`cameras.js`, panel `js/panels/cameras.js`, the Cameras view, key 4): `project.inputs` (a device each:
  size, `split`) and `project.cameras` (what cells play, source `{ kind: 'camera', id }`: a `part` of an input, 'whole'
  or a quarter 0–3, with `trim` and `mirror`). The schedule plays a stand-in clip (`Cameras.clipFor`: `live` like a live
  source's, so every `clip.live` guard holds, plus `camera`), so all that works on clips works on them;
  `Media.standIn(id)` finds either kind, and `Generators.picture` hands cameras to `Cameras.picture`. One
  `getUserMedia` and one `<video>` per input; cells crop straight from it (a copy per quarter didn't help). Which device
  an input is belongs to the browser (`Cameras.kept`, localStorage; matched by id, else by a name only one has: Chrome's
  ids can change). Nothing may open a camera or microphone but the user switching one on: not a load, a project or an
  undo (`Cameras.feeds` has the inputs that are on; `cameras-test.js` counts the asks). On `file://` Chrome never lists the devices (one entry, no id, no name; `Cameras.hidden`) and asks at
  every `getUserMedia`: never pass on a listed id without checking it (`exact: ''` is an OverconstrainedError), and take
  the id and name from the opened track. Chrome's `--use-fake-ui-for-media-stream` hides this. `Cameras.tend` (after each full draw, and when the preview is covered, hidden or suspended) pauses
  the videos nothing shows; the device stays open, so it's back at once. Live only: `Cameras.live` is set by
  `Preview.draw` for its frame, and renders draw black.
  Paused, a new frame (`Preview.cameraFrame` → `fresh`) redraws only the cells showing cameras (`drawFeeds`: no
  schedule, the rest 'keep'), and doesn't count as a move for `REST_AFTER`; `Cameras.shows` names the frame, so a
  cell is kept when it's still the same one. What needs the feeds while no cell shows them is counted in `tend` (a delay: `CameraMemory.tend`). `Cameras.source` is the picture a camera
  takes its part of (the video, or a late frame): draw from that, not from `feed.video`.
- A camera's look (`Cameras.LOOKS`, checked in `Cameras.looks`; panel `js/panels/cameratricks.js`) is drawn in `Cameras.view`, so
  tiles and cells get it alike; face clips and the delay's memory keep the plain picture. `js/camerafx.js` → `CameraFx`: one filter
  and one effect, a WebGL shader each (`CODE`: a coloured `vec3 fx`, or `#define INK` and a `vec2` of ink and tone), nothing
  at all while `state` is null. Topo, Depth, Ridges and Sway read a made-up depth (`DEPTH`: the light blurred, bumps for the
  faces). Sound comes only through `CameraFx.hit`, which is null when there's nothing to hear or a track or BPM stands
  still; it goes by the computer's clock, since cameras go on while paused. Same rule for shaders as the live sources': no
  early `return`, no `break`.
  `js/facetricks.js` → `FaceFocus` (which part of the picture a cell shows; moves on only in `frame`, with the feed) and
  `FaceTricks` (glasses, `SIGN_TRICKS`: functions of the time since a sign was first seen). Faces left out and faces put
  in a cell (`pins`; the drag carries `face`, never kept in the project) are by tracking's number, good until that
  face leaves. What needs tracking switches it on without its marks, and goes off with it. With something worn, looks come up to
  30 a second and the marks run ahead by the face's speed (`Tracking.QUICK`, `AHEAD`): eyes were 3.6% of a face's width off
  on swaying heads, 9.5% without.
- Tracking (`tracking.js` on the page, `trackworker.js` + `gestures.js` in one worker for all cameras; `camera.track`,
  off by default). The worker is started from the functions' own source text (`toString`: `file://` can't load worker
  files), so `trackerWorker` and `handSigns` may use nothing from outside themselves. The library and models are
  downloaded once, checked against the SHA-256 in `Tracking.FILES`, kept in IndexedDB (`TrackingFiles`). Looks start
  from a camera's new frame (`Tracking.frame`, from `Cameras.follow`; no timers or animation loop): one `VideoFrame`
  to the worker at a time, for the camera waiting longest, only cameras `Cameras.tend` finds on screen. Models look at
  single pictures (IMAGE mode: in VIDEO mode they'd carry one camera's faces into the next); identities, holds and
  signs are kept per camera in the worker. Faces: the small detector (4 ms) on the whole part, round known faces and on
  one or two zoomed squares a look (faces under ~⅛ of the width are missed otherwise), each new one confirmed once by
  the mesh (25 ms; the detector takes hands for faces). In the container a look for faces took 22 ms, with hands 50–110,
  with the body 40–80. Give-way order: `Tracking.judge` (from `Preview.measure`) lowers the worker's share of the
  time (`DUTY`) before `Preview.adapt` touches the picture. Marks are drawn by `Tracking.paint` inside the camera's own
  picture (`Cameras.view`), so crops, spans and matrix groups fit by themselves. The sign rules match Face Sync's
  (checked on 200,000 random poses), except that folded arms are no prayer.
- Camera delay (`cameradelay.js` → `CameraMemory`; `camera.delay`): a recorder per recorded area of an input
  (`VideoEncoder`, shared by cameras of the same part; trimming inward doesn't change the area, so it doesn't start over)
  keeps compressed chunks as far back as needed, cut at key frames; a reader per late camera decodes them again. Driven
  by the feed's frames (`frame`), no timers. Every `VideoFrame` taken must be closed (`waiting`, `shown`). Off screen it
  goes on for `LINGER`. Tracking's marks on a late picture come from `Tracking.marksAt` (`seen.past`, between looks).
  Several cameras may share a part (`Cameras.copy`): don't take a camera's place in the list for its part.
- Face clips (`faceclips.js` → `FaceClips`; `camera.keep`, settings in localStorage): `Tracking.remember` → `saw` (a
  visit per tracked face) → `take` (chunks from the recorder, the face's path) → `make` (a 640 × 360 MP4) → `commit` (into
  `Face clips/`, kept in `GeneratedStore`; together, since a folder's shuffled order changes with its clips). It
  records only while a face is there (`needs`). `ids()` lists only files named by the app: never remove others.
- Spans: `Layout.compute` gives the span's lead cell the whole block and `null` for the cells it covers; skip
  `null` rects everywhere.
- In/out points: `Media.playlistFor` and the swap pools hand the schedule `Media.trimmed(clip)` views whose
  `duration` is out − in; `Schedule.layer` adds `clip.inPoint`, so a layer's `time` is always a file time. Use
  `clip.fileDuration || clip.duration` when clamping to the file. Editing marks calls
  `Project.changed('marks')`, which drops cached views and swap timelines.
- Proxies: a clip's playback file is `Media.forPreview(clip)` in the preview and `Media.forRender(clip, spanning)`
  in the export, never `clip.file` directly. Proxies count time from their first frame like any clip, so layer
  times work for both; `clip.proxyOnly` marks a clip Chrome can't decode that plays from its proxy.
  `ProxyMaker` (`proxymaker.js`) makes them after clips are read: in the browser with Mediabunny for clips Chrome
  decodes, through the ffmpeg helper (`/proxy`) for the rest; finished ones are kept in IndexedDB (`ProxyStore`,
  keyed by path, size, date and height) and registered in `Media.proxies` with `inApp: true`. A proxy from a
  "proxies" folder is never replaced. `ProxyMaker.progress()` describes the run under way for the Library's
  progress box (`batch`: from the first clip that can be made until none is left, paused or waiting for a render
  included; counted in seconds of video; the time left from seconds made per second spent making); `finished`
  shows for a few seconds after. The preview's `CellPlayer` reopens a deck in place when `Media.forPreview`
  names a different file (or hands it to a deck of the other kind), so a proxy arriving swaps in without
  restarting the cells. It pauses (and restarts the clip later) while `Exporter.running`.
- Clip names: what the app shows is `Media.label(clip)` (Smart rename's `Project.data.labels`, clip id → name,
  `Media.smartNames`), else `clip.name`. `clip.name` stays the file's name: ids, proxy keys and files use it.
- Fill's folders are `Fill.folders()`: `binList`, then the disk folders no `bin.path` names (as the Library list);
  a picker value is the folder's path on disk (`bin.path` or the disk folder's id), or `bin:<id>` for one made in
  the app, so the choice survives a bin being deleted. The transitions' Clip folder lists the same folders;
  `swaps.transitionFolder` is `bin:<id>` or a disk folder's id (`Media.transitionSource`), and a disk id keeps
  playing the disk folder even where a bin stands for it, so older projects don't change.
- Removing from the libraries (`Library.remove` / `removeFolder`, `Images.remove`) never edits the project:
  cells and settings keep the name and show "not loaded", as after reopening the app. It marks the clip objects
  `removed` (queues and `ProxyMaker` drop them) and revokes their blob URLs a little later.
- Your folders (`Project.data.bins`, `js/panels/browser.js`, the Library view's file browser): lists of clip ids that nest (`parent`) and are a source kind `'bin'` (`Media.playlistFor`, shuffled
  like `'folder'`). Folders include what's inside them: a `'folder'` source plays `Media.folderClipIds` (its own
  clips, then its sub folders' depth first; `Library.addClip` also lists the folders above, with no clips of
  their own) and a `'bin'` plays `Media.binClipIds` (own files, then child bins in `binList` order, each file once).
  A folder the user adds (`Library.add(entries, { asFolders: true })`: picker, drop, Drive; not reconnects or
  generated clips) becomes bins too (`fileIntoBins`), marked with `bin.path`; adding it again fills those. The side
  panel's list (`refreshLibrary`) is one tree of names (no find, sort, counts or times): your folders
  (`binRows`), then only the disk folders no `bin.path` names (Generated, Loops, Loose files…), so each folder
  is listed once. The browser's folders are on the far right, the open one's files left of them (files are dragged from left
  to right); under the bins it lists the app's own (`UI.appRow`, `isAppFolder`), open as `browser.bin` `'folder:<id>'`: ask
  `UI.openedFolder()` what's open, and `Media.bin` (null for those) before anything that edits. Only the browser's Remove takes a file out of bins; `Library.remove` itself still never edits
  the project. Edits end in `Project.changed('bins')`. The composition stays in the middle of every view and plays on
  through a switch (the user's aim: only the controls round it change). The browser is a bar along the bottom like `#sequencer`
  (full width; `ViewMotion.look`'s `bar`), and gives its place to the loop editor (`body.loop-editing`). Delete there is for
  the files or the cells, whichever was clicked last (`UI.browser.keys`). The wall's section is a tab of the left panel
  in Scenes (`VIEWS.scenes.tabs`, `UI.setSideTab`; `setView('wall')` leads there); only Edit wall (and a new photo or
  Detect) opens the wall's editor over the composition.
- No scroll bars (CSS hides them): `ScrollHints` (`js/scrollhints.js`) puts a band of animated noise (a small div in
  `#scroll-hints`) at the edges of panes that can scroll further. Its `SCROLLERS` lists every selector that sets
  overflow auto/scroll (a `file://` page can't read its own style rules); a new scrolling box goes in that list,
  and `npm test` fails if one is missing. What sticks to a pane's top goes in `STICKY`, or the band lies over it. It reads
  the layout (`measure`) only after a scroll, click, key or resize and in its `SCAN_MS` scan. The noise has a clock of its own
  (`run`, a timer, `RATE` a second, never faster or slower, also while nobody touches anything: the user's wish) and a
  tick only moves a ready-made picture along: never change the noise from anything else. Pop-ups cover bands by z-index
  (`level`): one over the panes needs 10 or more. `tools/scrollhints-test.js` checks it.
- Switching views (`js/viewmotion.js` → `ViewMotion`): `UI.setView` → `ViewMotion.switch(change)`, where `changeView` lays the new view out at once and
  the rest is compositor animations (transform / opacity only) from the old places to the new. Never animate a size: a
  panel or preview that changes size each frame resizes canvases while a show plays. A bottom bar that leaves stays on
  screen as `.leaving` (its `hidden` is already true). `tools/viewmotion-test.js` checks that all 30 switches end up
  exactly as without one, and that keys and clicks count on the way.
- Keys 1–6 switch views (the numbers on the tabs); Alt+1–9 picks cells. Space only plays: a keyup listener stops a
  focused button or checkbox from pressing itself.
- Sequencer bars: Alt + drag / Ctrl+C, V / Ctrl+D copy a bar (`cloneBar`: a new id), either end trims, B cuts
  (`bladeBar`). A cut must play on unchanged: a random bar's `rollIn` (seconds it started rolling before its
  start) keeps `Scenes.events` where they were, and `Scenes.transitionAt` plays a Change only where the scenes
  playing (any layer, not takeovers) differ on the two sides of an edge.
- Saving: `Project.changed` writes the project `SAVE_AFTER` ms later (and when the page is hidden or left), once for
  a run of edits; `Project.save()` writes now. When the browser can't keep it, the line in the top bar says so (`saved`).
- The launch window (`js/panels/launch.js`, `Recents` in `js/recents.js`): opens over the last project, already loaded behind it
  (so Continue only closes it). **Whatever puts another project in place of the one here calls `Recents.makeWay()` first**, and
  an opened file gets an id of its own (`Project.data.id`), so an older save never takes the newer one's place in Recent. A
  record's `json` is what opens; its file only brings the clips. While it's up the rest is `inert` and its key listener
  lets nothing through. `index.html#continue` opens without it: every test does (`goto(… + '#continue')`).
- A show that was cut off (`js/showkeeper.js` → `ShowKeeper`; stability comes before anything else, the user's wish): while the clock plays, a note every 5 s
  (place, view, input, monitors) that pausing or leaving clears, so one still there means a crash: the launch window then says Resume show.
  Whatever else a show needs to go on by itself belongs in `note` / `resume`. `tools/start-show.bat` runs `tools/show-keeper.ps1` (plain ASCII, PowerShell
  5.1), which watches Chrome over its DevTools port (`pulse`; a profile of its own), starts it again when it is gone, hangs or has no graphics card, calls
  `resume` with a user gesture and logs the memory. Try changes to it with PowerShell for Linux (`-More '--headless=new --no-sandbox'`) by killing
  Chrome, its page and its graphics process. Anything asked every frame must not grow with the hours a show has run (`Sound.hitsBetween` did).
- Undo: `Project.changed` records a snapshot (`Project.history`); anything that edits the project must end in
  `Project.changed`, or the edit is folded into the next step. Edits of the same kind less than 0.8 s apart merge
  into one step; pass `{ apart: true }` for deliberate one-off edits (paste, assign, apply a preset, Delete).
- Keys: `UI.SHORTCUTS` (`js/panels/shortcuts.js`) is the one table of keyboard shortcuts; the ? cheat sheet is
  built from it. Add a shortcut there, not with another `keydown` listener (the ruler keeps its own arrows).
- Render a part: `Exporter.render(project, output, report, span)` with `span = { first, last, total }` frames
  (`Exporter.whole` / `frameRange` make them; the project's `range` is the marked one). A part renders exactly
  the frames the whole render has there: Mosh prerolls from the frames before `first`
  (`Mosh.preroll(project, first)`), and `outputProject` shifts the audio. A still is a one-frame span into a
  `StillOutput`.
- Monitor view (`Preview.settings.view === 'monitors'`) is drawn by `squeezeToMonitors` after
  `Compositor.finish`, in the preview only, over `layout.grid` (the plain cell rects, before spans).
- The wall (`project.wall`, `js/wall.js`): screens are boxes in wall space (the photo straightened to its
  `corners`, 0–1 each way, `aspect` = width ÷ height), each fed by one grid cell. Wall view
  (`Preview.settings.view === 'wall'`) is drawn by `Wall.drawView` after `Compositor.finish`, in the preview only,
  like the monitor view. The photo and saved walls live in IndexedDB (`WallPhotos`, `WallSetups`), not in the project.
  A wall without a photo comes from a plan (`Wall.PLANS`, `Wall.plan`: screens in rows and columns, numbered, `gapX` / `gapY` % of a
  picture apart; 'tvs' is the user's own cross of seven 4:3 TVs, measured on a photo).
  A Wall outline card (`OutlineCard` in `generate.js`) is drawn from `Wall.outline` (one clockwise loop round
  screens that sit in a grid, `traceGrid`, else one per screen) at that shape's aspect, so it fills a matrix group
  over those screens (`Wall.outlineScreens`) exactly; the recipe keeps the outline. Infinity draws the outline
  again at depths z: `steps: 'inset'` (the panel's default) sets each side in by z × gap % of a screen's height
  (`OutlineCard.inset`: sides along their normals, corners where they meet, null once a side turns over; copies
  fade out before that) and moves it by z / copies of the offset; unset / 'shrink' (older recipes) scales
  1 / (1 + z × gap) across, `gapY` down, towards `outline.centres`, the hub screen, moved by `offsetX` /
  `offsetY`. `OutlineCard.alpha`
  carrying each depth's fade; flowing copies fade in at z 0 and out at z = copies, so t 0 and 1 match. Chase:
  `chasers` a line (2 when unset), each moved by `stagger` % of the spacing from `OutlineCard.stagger` (hashed
  from `recipe.seed`, per path and chaser, random at whole depths and eased between, so flowing stays seamless).
  Detect (`Wall.detect`: `squareUpPhoto` (`edges` → `upright`: level and plumb straight edges, level ones only
  round the screens found; `squareUp` from screens as a fallback) → `findScreens` on the straightened picture, on
  the stack cropped from it, and on the photo carried into wall space → `number`) works on brightness alone; `npm test` checks it on a synthetic wall photographed at an angle.
- Video matrix (`js/matrix.js`): cells with the same `cell.matrix` group that feed a screen on the wall show one
  picture. `Compositor.cells` skips the members and `drawMatrix` paints the lead's layers once into a canvas the
  shape of the group's screens, then crops each member's screen into its cell (turned back by `screen.rotate`).
  The other members are `Matrix.resting`: the preview and the export don't decode them; the lead reads the
  full-size clip in the render (like a span).
  Wall clips mode (`Matrix.wallMode`: any clip in `project.wallClips` or a bin with `wall: true`,
  `Media.wallIds`): `Schedule.at` marks layers `wall`; cells that aren't a group lead (`Matrix.follower`) leave
  wall clips out of their pools (in the swap / playlist cache keys); nothing rests; `Compositor.wallSplit` lifts
  the lead's wall layers (clips coming in or going out, transition clips) into passes `drawMatrix` paints over
  every member's own picture. The group canvas never takes the 16:9→4:3 crop: 4:3 mode (the lead's) is in its shape,
  `Matrix.wide` (off, over 4:3 screens: 4/3 as wide as the wall is). `project.groupsFit`, set by `Project.normalise` for projects
  from before that, keeps groups fitted whatever 4:3 mode says; the button and Composition's check box end it. The Sequencer's
  one-cell groups count: a save can have a group a cell (the user's cross has), so try both kinds.
- Formatting (`js/formatting.js` → `Formatter`, panel `js/panels/formatting.js`, first in the Library view's right
  panel): the files picked in All files → new MP4s in `Formatted/` (`Generator.keep`, shared with the test cards),
  with `black` (background cleared), `wide` (16:9, black added), or both. Reading: `Formatter.open` (ImageDecoder,
  or Mediabunny for videos). `clear` floods from the frame's edge within `tolerance` of the edge's commonest colour
  (read once, on the first frame, so it can't flicker), then `unmix` takes the old background out of the 2 px rim.
  Transparency means already cut out (laid over black) only where `picture` finds no opaque rectangle filling the
  frame or most of it: some GIFs have transparent bars beside a picture with a white background.
  `holes` is off by default: white highlights match a white background exactly. Not a subject detector: a real
  scene behind the subject can't be cleared. Images are listed in All files so they can be picked for this
  (`browserEntry` can return one), but folders (`bins`) and the wall take clips only.
- Save with clips (`js/bundle.js` → `Bundle`, buttons in `js/panels/project.js`): one stored (uncompressed) zip,
  `project.json` + `videoarray.json` (the list of files, presets, saved walls) + `media/<library path>` +
  soundtrack, wall photos, in-app proxies. Opened clips are `Blob.slice`s of the zip under their old ids, with
  their old `lastModified` (proxy and moment keys depend on it). The zip's handle is a `FolderStore` record of kind
  'bundle'. Anything new that a project needs but keeps outside `Project.data` (IndexedDB, a loaded file) must go in
  `Bundle.contents` and come back in `open`; a new `Project.data` field that names media, in `Bundle.missing`.
  The loaded track is the project's only when `audio.name` names it or it names none (`Sound.loaded`; `Sound.nameTrack` as it's
  switched on), so an opened project never plays the last one's.
  `Project.normalise` rebuilds `bins` field by field: a new bin field must be added there or opening, reloading
  and undo drop it.
- Presets (`js/presets.js`) and remembered folders (`FolderStore`, IndexedDB `videoarray-folders`, in
  `media.js`) belong to the browser, not the project. `Chrome.load()` runs first in `UI.init`, so panels can read
  saved interface choices (`Chrome.state`) while they're built.
- Loop finder (`js/loops.js` → `LoopFinder`, panel `js/panels/loops.js`, editor `#loop-editor` over the preview
  in the Library view): reads the original file (`LoopFinder.fileFor`: the proxy only for `proxyOnly` clips),
  frame features at 128 × 72 → 16 × 9 colour grid + RGB histograms, a full distance matrix (≤ `MAX_FRAMES`), pair
  cost = neighbours along the diagonal (`cost`) + `motion`; scores between the clip's own yardsticks (`measure`).
  Pair (a, b) plays a … b−1. Blends (`plan` / `mix`) are shared by the seam preview and `render`, which writes an
  MP4 kept in `GeneratedStore` under `Loops/` (`Generator.restore` / `forget` cover it). Its settings belong to
  the browser (localStorage `videoarray.loops`); only Use as in/out edits the project. Past `MAX_FRAMES` a
  clip is a long recording (`analyseLong`): `coarseScan` (8 × 4 fingerprints of the keyframes or every
  `settings.sample` s, streamed, kept in `coarseCache`) → `sweep` (lags in the length range, phase-tolerant via
  halfway points, best per block + the map) → `readAround` the `REFINE` best spots into `analysis.fine` (frame
  number → features) → `bestAround`. There an index is a frame number and `LoopFinder.time(analysis, k)` is
  computed from the fps (a quarter frame in); use `time` / `featureAt` / `distance`, never `times` or the matrix.
  Drift (`addDrift` → `driftFor`, after the search in both modes): a candidate with `drift: { dx, dy, r, w0 }`
  shows the frame through `cropAt(candidate, t)` (window w0, moving dx/dy and zooming by r across the loop);
  `plan`'s 4th value is the partner's loop time, so blends crop it as the next lap. The search compares 32 × 18
  draws (`DRIFT_SEAM` frames), the result is judged by `fullCost` on cropped views against the same loop
  cropped still (`DRIFT_GAIN`). `npm test` checks it on a panning clip.
- Lively moments (`js/moments.js`, Transitions → In point: Lively moment, `swaps.inPoint === 'lively'`): each clip
  is read once in the background while any setting (the working setup or a scene) asks for it, scored every
  `STEP` s (motion, cuts, sound; flat/dark pictures less) and kept in IndexedDB (`MomentStore`, keyed by path,
  size, date and `ALGORITHM`). `Schedule.addSegment` draws the same `random()` as Random point and
  `Moments.inPoint` maps it through the score-weighted distribution (monotonic, in [0, clip − (Every + blend) ×
  speed]). Scores come into use in batches (`commit`, bumping `Moments.version`, which is in the swap cache key),
  never while a render runs; `Exporter.render` first `Moments.settle`s so every clip is scored. `npm test` checks
  it on a clip that is lively only from 6 to 9 s.
- Clip times: the schedule counts from a clip's first frame. The export adds `clip.start` (the file's first
  timestamp) before decoding; `<video>.currentTime` already counts from the first frame.

## Transport and render screen

- The transport bar (`js/panels/transport.js`) follows `Clock.time`, or `Exporter.view` while a render runs, from
  its own `requestAnimationFrame` loop (`followTransport`), touching the DOM only when the frame changes. The
  ruler is a canvas redrawn on resize, `project` and `theme` events; a canvas can't read CSS variables, so
  `rulerColours` mixes its colours from `--fg` / `--ink` (theme colours stay hex for that). Ruler seeks land on
  whole frames between the first and the last frame of the render (`frameTime`).
- While `Exporter.running`, `body.exporting` dims and disables the side panels, the keys don't edit, play or
  seek, and the preview is suspended (`Preview.suspend` closes every deck): `Preview.showRender` copies
  `Exporter.view.canvas` (the render's output canvas, set after each finished frame; between awaits it always
  holds a whole frame) at most `RENDER_VIEW_RATE` times a second. Don't draw into the preview from anything else
  while suspended, and don't let `resize` call `draw` then (that wakes the players).
- The top bar (`#views`): File, Undo and Redo (↺ ↻) and Diagnostic (`#project`, `js/panels/project.js`; under the [i] the time now, `#now`) as wide as the left panel, the tabs, the
  name, version and themes as wide as the right one. The tabs are all equally wide
  and fill the room between, with a gap (`.tab-gap`) at either end and between their groups; they shrink by container queries
  down to a window of 1000. `tools/viewmotion-test.js` checks it all fits.
- The play bar (`.transport-row`) is always one line, down to a window of 1000 (container queries: words go first, then what
  keys do too); the `.gauge` boxes (Quality, FPS: `UI.gauges`) keep their width whatever they say, the rest is in their hover tip. `tools/viewmotion-test.js` checks: anything added there needs its place.
- What goes out (`js/program.js` → `Program`, `project.program`; Source and Screens in the Render view, `js/panels/screens.js`; the user's
  UI): Scenes (the open scene or a saved one), Sequencer, or one live source / camera by itself, for the file and the monitors alike.
  `Program.project()` is the project that draws it (often `Project.data` itself, else a cached copy: never edit it); a preview's own is
  `Preview.subject()`, so ask that, not `Project.data`, for what is on screen. Scenes or Sequencer follows `timeline.on` until a monitor
  is on; then it stays as picked whatever the views do.
- Monitors (`js/secondscreen.js` → `SecondScreen`): a window with a canvas each, given a copy of every finished picture (`show`, before
  `drawView`). While the preview shows the program too (`mirrors`) nothing is drawn or decoded twice: `Preview.resize` draws for the larger,
  it is never `covered()` and Wall view plays every cell. Else (a scene edited while the sequence is out) a `feed`, a second Preview made with
  `Object.create(Preview)`, draws after the first; `trade` hands players and pictures over as they part or meet, so nothing blinks. State
  that a Preview keeps between frames must be set in `makeFeed`, or both share it; count its players through `Preview.allPlayers()`.
  With the app minimised the loop runs on a monitor's window (`Preview.moveLoop`). On `file://` Chrome asks for the monitors every time the
  app opens (only on Find monitors: never on a load), and only a press inside a window can make it full screen. `tools/secondscreen-test.js`.
- Full screen is `#preview-area` (`UI.toggleFullscreen`); the overlay hides and `Preview.resize` drops the margin.

## Export outputs

`Exporter.render` draws each frame into an OffscreenCanvas and hands it to an output object with
`start(project, canvas)`, `add(frame, time, duration)`, `finish()` → description, `abort()`. `Mp4Output` encodes
in the browser; `PngOutput` writes PNGs and the ffmpeg scripts (`FFMPEG_TARGETS`, `PngOutput.command`). `HelperOutput`
(`helper.js`) posts RGBA frames to the local ffmpeg helper. A new format is a new output object.

The ffmpeg helper exists twice, `tools/ffmpeg-helper.ps1` (Windows PowerShell 5.1: keep it plain ASCII, no
`??`/ternary) and `tools/ffmpeg-helper.py` (Mac, Linux). Same protocol (in both headers), same format table,
same safety rules: localhost only, origin check, the page names a format and never sends a command, output only
into the helper's folder under a cleaned name. Proxy jobs write only temporary files (`videoarray-proxy-<id>.*`), deleted once the
page has fetched the proxy or cancels; they don't hold up a render's requests. Change both together; `npm test` runs the Python one. YUV ffmpeg targets must keep the BT.709 limited-range conversion and tags
(`YUV_TAGS`): the PNGs are full-range RGB.

## Performance

- Preview draws at screen resolution (`Preview.scale`, × `Preview.size()`), never the full output size, and only
  when `Preview.due` says so: once per frame of `Preview.rate()` while playing (the composition's fps, or the
  Preview cap if lower; never capped with Mosh on, which needs every frame), on `dirty` (set by Bus events), and
  while paused `PAUSED_RATE` only until every cell has its picture (`CellPlayer.settled`); a live input keeps it at `rate()`.
  Playing, `nextFrame` decides: it leans the frame count by up to half a frame so frames last equally many screen refreshes
  (else 30 a second at 60 Hz came 1, 3, 1, 3 refreshes apart from one start in six), and draws at the frame's own time
  (`Preview.time`, as the render has it), not `Clock.time`: anything drawn takes that time.
  Then the loop sleeps: no animation frames at all (`awake`, `sleep`). Something that changes the picture while
  paused without a Bus event must set `Preview.dirty`, which wakes it (decks do: `Preview.arrived`). Never add a
  `requestAnimationFrame` loop that runs while nothing moves (the transport and the loop editor
  sleep too; `ScrollHints` has only its 12 ticks a second); `tools/idle-test.js` checks it.
- What changes every frame while playing may not lay out the page: move with `transform`, and put changing text in a box of
  its own (`#time span`: `contain: size layout`, a layer, and not itself a flex item, or Chrome lays out everything:
  2.5 ms a frame here). `tools/power-test.js` checks.
- Every edit refreshes every panel, and a dragged slider is an edit per frame: what takes long to rebuild (lists of
  scenes, the ruler) asks `UI.whenChanged(name, values, same)` first. No clones of the project in a `refresh…`.
- An error in a frame must never stop the show: `Preview.loop` catches it, restores the canvases (`stumbled`),
  reports it at most every 5 s and plays on.
- Nothing is drawn or decoded while the preview is `covered()` (the Live view's own preview, `body.wall-editing`, `body.loop-editing`): whatever uncovers it sets `dirty`. Wall view plays only `Wall.fedCells`. After
  `REST_AFTER` without the cells moving, every clip closes and the canvas keeps the pictures (`CellPlayer.rest`).
- Drawn again only where it changed: a live countdown over still cells finishes from `Preview.source` (the cells as
  last drawn), clipped to `Countdown.rects`, when `Countdown.key` differs from what was drawn; while playing, a cell
  whose one opaque clip still shows the same decoded frame is 'keep' (`pictures(reuse)`; never on a dirty frame,
  so an edit redraws all). That needs cell edges on whole pixels (`Preview.onPixels`), or a kept cell's edge
  collects its neighbours' antialiasing. A project edit resets the canvases only when the grid, output size or
  background changed (`Preview.rebuild`).
- Memory: a canvas kept between frames calls `Compositor.use(canvas)` each time it's drawn into; once a second
  `Preview.tidy` empties (1 × 1) those the last draw didn't use and nothing has for `UNUSED_AFTER`, so its user must
  size it again itself (all do), and Mosh's pictures once it's off. The decoded soundtrack (`Sound.buffer`) is kept
  only while it can be played (`Sound.wanted`: sound on with Play in preview, or a render): ask `Sound.loaded`
  whether there's a track, `Sound.duration` for its length, and `await Sound.decode()` before reading samples. The
  loop finder's matrix goes when the Library view is left (`LoopFinder.rest` / `wake`).
- The browser's file lists have only the rows in view in the page (`UI.fillRows` / `showRows`, blank rows standing
  for the rest): find a row through `body.list` or `scrollToRow`, not by its place among `body.children`.
- Stored proxies: `ProxyMaker.stored` is counted along in `keep`; `ProxyStore.all()` reads every record, so keep it
  out of anything that runs per proxy (`ProxyStore.from(id)` reads one clip's). `prune` holds them under
  `ProxyMaker.limit` GB (this browser's), the longest unused first, never those of clips in the library.
- `Preview.measure` fills `Preview.stats` once a second (draw rate, clip frame rate and dropped
  frames from each deck's `quality()`) for the transport's readout.
- Quality (`Preview.settings.quality`: 'auto' or '100' / '75' / '50' / '25', per cent of the size on screen, `Preview.size()`;
  the play bar's box and the panel show the same setting). At 50% and under (`Preview.low()`, called Low in the code; `Q`), for
  live shows on slow machines (the user's: 8th-gen Core i3, Intel graphics): `Preview.draw` sets `Compositor.quality = 'low'`
  for that frame only and puts back `'high'` (the render never changes it). Low: `imageSmoothingQuality` from
  `Compositor.smoothing()`, every cell's colour filter deferred to `paintCells` (below, also for blends),
  `Transitions.grid` half as fine and never finer than the preview's pixels, and the fps cap counts with Mosh on.
  It's the one place the preview may differ from the render. `node tools/bench-preview.js` times 100% against
  50% (busy 4×4, full screen 1080p: 39 → 17 ms a draw here). Hundreds of small draws a frame cost more
  than a few big ones on the user's laptop (Waves: 640 a cell took 12 ms; it now lays both pictures into one buffer, twice side by side,
  and draws each strip once). Glitch buffers are `willReadFrequently` only when
  read back (`buffer(name, w, h, read)`: pixel sort); otherwise every draw into them copies from the graphics
  card to the processor.
- Quality Auto (the default; `Preview.adapt`, once a second while playing): `Preview.power` counts the steps taken
  (`POWER_STEPS`: 75%, 50%, `SLOW_FPS`, `Compositor.light` = no textures or Mosh). Under `LATE` of the frames for
  `LATE_FOR` s takes the next step that changes anything (`powerStep`); `patience` s with every frame drawn and the
  screen's own animation rate kept up (up to 60 a second: on a 144 Hz screen every draw misses
  a refresh or two; it falls when the graphics card is behind, which script timings don't show)
  takes one back. `bide()` holds judgement after starts, jumps and steps. Ask `Preview.low()`, never
  `settings.quality`. `light` and `quality` are set by `Preview.draw` for its frame only. New heavy features should look at `Preview.power` too. Tests that judge pictures set Quality 100 first.
- `Preview.settings` (decode, fpsCap, quality) belong to the computer, not the project: kept in localStorage
  (`videoarray.preview`, with `SETTINGS_VERSION`), changed with `Preview.setSetting`, never in `Project.data` or
  the render. Decode defaults to `'cpu'` (Processor): on the user's machine a 4×4 grid of 240p proxies
  had the GPU's Video Decode engine at 91% and the preview at 28 fps with `'gpu'`; with `'cpu'` decoding left the
  GPU and the preview held 30 fps, for +1.3 points of CPU. A `'gpu'` saved before version 2 was the old default
  and is read as unset; `setSetting` saves the version.
- Measured in the test container (software canvas, no GPU): nearly all of a preview frame is drawing the cells'
  video frames (`Compositor.cells`); the Look/Frame overlays cost under a millisecond. Seeks happen about
  once per swap, not more. Software-decoding a 240p proxy with WebCodecs runs at ~2,200 frames a second on one
  stream here; 16 cells of 360p on FrameDecks cost the same total CPU as `<video>` elements here (both decode in
  software in the container: 1.20 vs 1.15 cores), so the processor path adds no overhead of its own. Half size
  cut the preview's drawing to a third; `imageSmoothingQuality` made no measurable difference.
- Reading pixels back from the graphics card is the dearest thing there is: on the user's laptop (RTX 2070, first flame graph, 26 Dec)
  pixel sort's `getImageData` took some 50 ms each time. So a preview that plays reads through `PixelReader` (`js/pixelreader.js`:
  the frame before's picture, no waiting); renders and paused previews read the very frame. Never draw a big picture straight into
  a `willReadFrequently` canvas: shrink it on the card first. `Transitions.sides(name, amount, project)` says which of its two
  pictures a transition looks at, and `Compositor.drawTransition` draws only those: a painter that reads another must be changed there too.
- `EXT_disjoint_timer_query` can lie: that laptop's "card" time was simply the time between two frames (33 ms at a steady 30 a second).
  Ask `Diagnostics.cardTime`, whose `unsure` says so, and trust the flame graph's waits (`flame.gpu`) more.
- What a transition costs (`TRANSITION_COSTS`, the group of each in `TRANSITIONS`; every picker lists them by it through `UI.grouped`): in the
  user's recordings making one of its pictures took about 1 ms and what Static or Channel does with it under 0.1, so the number
  of pictures counts most. Very light: `sides` never asks for both, no pixels read, few draws; `tools/transitions-test.js` holds
  each to its group (`--costs` prints them). Those in `STRAIGHT` get functions instead of canvases (`Compositor.drawTransition`):
  they may only call `whole(picture, x, y)`, at its own size (another size would have a live source drawn anew), once a frame.
  New ones aren't in the seeded lists (`GLITCHES`, `Masks.MIX`): adding there changes saved looks.
- Colour filters: for every draw with `ctx.filter` set, Chrome filters a layer as big as the clip region, so
  without a clip each layer of each filtered cell filtered the whole canvas. `Compositor.cells` clips a filtered
  cell to its rect (`clipToCell`): a busy 4×4 1080p render went from 453 to 126 ms a frame here (cell drawing 384 →
  60 ms). Keep a clip around anything drawn with a filter. Frames stay the same up to rounding (a few pixels a
  level or two, where a filter chain pushes values hard). A cell showing one opaque clip that fills it
  (`Compositor.plain`: no blend, no overlay, not 'contain', not an image or live source) draws unfiltered and
  lists its filter and tint in `Compositor.deferred`; `finish()` draws them with `paintCells` (one
  clipped filtered draw per distinct filter, one pass instead of one per cell on a graphics card) straight into the
  next picture: the screen, or Mosh's `cur`; only what reads the filtered cells again (VHS, zoom pulse, shake,
  Mosh's events) has a `filteredCopy` made. The base keeps those cells unfiltered (a seeking cell keeps its picture there;
  `Compositor.unfiltered` remembers which, per canvas).
- No spare copies: with nothing to draw over the cells (`Compositor.bare`) the preview draws them straight onto the
  screen and empties the base (`Preview.useBase`, which carries the pictures over when that changes). Anything new
  that `Compositor.finish` draws must be in `bare`, or it won't show over a plain grid.
- Effects: Combined (`combined.js`, `Preview.settings.effects`, on trial, off by default): one WebGL shader for the
  filters, trails, VHS, scanlines, grain and vignette instead of a full repaint each. `Preview.draw` sets
  `Compositor.combined` for that frame only, like `quality`: the render never uses it. `Combined.draw` returns the
  project without what it drew and `finishOver` does the rest, or null (`why`) for what it can't do (`reason`: beat
  reactions, Mosh events, logos under the Look), and the standard way draws. Randomness comes from the same
  `Effects.vhsPlan` / `Effects.random`; a change to one of those effects goes in both places, and
  `tools/combined-test.js` compares them. `Preview.compareEffects` (Compare speed) times both on the user's
  machine; here WebGL runs on the processor, so timings here say nothing about it.
- The FPS box's hover details (`js/panels/fpsdetails.js`): built only while the pointer is on it, once a second. `UI.pace()` is how
  the preview on screen does (the grid's or the Live view's). Whoever shows the graphics card's time says so with
  `Diagnostics.watch(who, on)`. `Generators.work` counts the pictures and pixels of a frame.
- Diagnostics (`diagnostics.js`; `js/panels/diagnostics.js`: a button in the top bar, not a section: pointed at it shows the figures, clicked
  a window that can be dragged and stays open in every view, the user's wish): the pieces report to it (`frame`, `timed`, `note`); it
  never asks for frames itself. The graphics card's time (`EXT_disjoint_timer_query`) is taken only while its figures
  are on screen. The export names nothing of the user's: put no names, titles, places or error texts in it
  (`tools/diagnostics-test.js` checks). What can go wrong on a graphics card should `note` itself.
- Flame graph (`flame.js` → `Flame`, window `js/panels/flame.js`, Record in Diagnostics): while recording, every method of the objects in
  `Flame.pieces` / `classes` and the canvases' slow calls is replaced by a stand-in that times it, then put back: nothing else costs
  anything. A new global object with methods goes in that list (the test fails otherwise). Names in it are functions and looks, never the
  user's. After the app's part comes the graphics card's
  (`startCard`, the last third): some frames are drawn step by step (`STAGES`) with a wait for the card after each (`drain`), and each WebGL
  drawing has Chrome's timer round it; there can be one timer at once, so `Diagnostics.timed` steps aside while `Flame.probing`. A new kind of
  drawing over the cells goes in `STAGES`. Decoding clips and Chrome's own compositing can't be seen from a page. The user sends
  its Export from their laptop: read `flame.tree` (an average frame), `flame.gpu.tree`, `flame.slow`, `flame.everySecond` and `flame.sound` (a live input: dB, bars, hits, never its name) there before guessing what is slow. What is called hundreds of times looks dearer there
  than it is (each noted call costs something): the live sources' `state` read 3.4 ms a frame, and is a tenth of that. Time it without the recorder first.
- The Live gallery's pictures are ready-made (`looks/<key>.webp`, 224 × 126, made by `npm run looks`; `js/lookpictures.js` says what
  recipe each is of). **After adding or changing a look, or a shader, run it** (`node tools/look-pictures.js <key>…` for some). A
  look whose recipe changed is drawn in the browser instead (`tendCards`: one now and then, never while playing, kept in
  `LookStore` by the app's version); a changed shader can't be told. Never go back to drawing the gallery as Live opens:
  each look can need a shader of its own, which held the page up for seconds. `tools/diagnostics-test.js` checks that none is missing.
- Bulge (`bulge.js`; `look.bulge`, `look.bulgeAmount`, `cell.bulge`): the last thing `Compositor.finishOver` draws, on the
  finished picture, preview and render alike: one upload, one quad a bulged cell. It reads the canvas it writes to, so
  it must run once per finish and only over cells drawn afresh (a clip holds). `GenScreens.flat` keeps a Screens source from
  bending twice. `tools/bulge-test.js` checks it.
- What the colour filter colours: `look.filterOn` / `cell.filterOn` (parts joined by '+', `Effects.colours`):
  'clips', 'transitions' (layers marked `transition`, and the mix while a TV transition plays), 'wall' (a group's
  wall clip passes), or 'all' (`Compositor.colourOver`, last in `finish`, over the countdown too; nothing on the
  way). `cssFilter` / `tint` take the part. Coloured alike, a cell is drawn as before there was a choice (and only
  then may its filter be deferred: `alike`); otherwise `drawApart` colours each layer on its own.
  `tools/colours-test.js` checks it. A new kind of layer needs its part decided in `drawCell`.
- Drawing state: every drawing function sets the `globalAlpha`, `globalCompositeOperation` and `fillStyle` it
  needs instead of trusting what the last cell left (a TV transition once inherited an overlay's alpha and drew
  at 34%; `npm test` checks this).
- Export reading: in the busy test (swaps every 0.7 s in 16 cells, 0.5–2× speeds) reading is bound by decoding
  work, about 45 decoded frames per output frame; opening the next clips' decoders a few frames ahead was tried
  and didn't help there (5% with light swaps), so it was left out.
- Reading a folder sends a `media` event per clip (hundreds a second for a big folder). The panels catch up
  once per frame at most (`UI.nextFrame`): the source pickers list every clip, so refreshing them per event was
  quadratic (1,000 clips took 7.8 s to read, 3.6 s batched). A new `media` listener with real work should batch
  the same way.
- A cell's decks hold decoders: `CellPlayer` opens a coming clip only `LEAD_PROXY` / `LEAD_FULL` seconds before it
  starts (the schedule's `upcoming[].in`), lets go of a file nobody used for `IDLE` seconds, and pauses the
  stand-in picture (`held`) instead of letting it decode on.
- Two kinds of deck, one interface (`opened`, `open`, `follow`, `hold`, `ready`, `width`/`height`, `paint`, `quality`,
  `close`, `dispose`): `VideoDeck` (a `<video>`, the graphics card's decoder) and `FrameDeck` (Mediabunny
  `VideoSampleSink` with `hardwareAcceleration: 'prefer-software'`, for files ≤ `FrameDeck.MAX_HEIGHT` with
  Decode: Processor). `CellPlayer.kindFor(file)` picks; when it changes for a key, a new deck takes over and the
  old one stays on screen as `held`. A FrameDeck shows the latest decoded frame at or before the layer's time
  (no drift), decodes `AHEAD` frames ahead from an async pump woken by `follow`, restarts on jumps back or more
  than `FAR` seconds ahead (short of that it decodes on and skips the frames it passes: a restart starts from the
  keyframe before, which in a clip with few keyframes is further back), and counts
  laps (`u = lap × loop length + time`) so a looping layer decodes its next lap before the end. It must close
  every sample it drops. Files are shared between decks (`FrameDeck.inputs`, closed `LINGER` ms after their
  last user; `Preview.suspend` closes everything). A file it can't decode gets `cpuFailed` and goes back to a
  VideoDeck.
- Proxies of clips above 30 fps are made at `ProxyMaker.rate(clip)` (half, a third…; `clip.fps` from the probe's
  packet stats): `frameRate` in the browser, `&fps=` to the helper (version 4; older helpers ignore it). The
  divisor is part of the proxy key only when > 1, so other proxies keep their keys. `Media.forRender` reads the
  full clip in a cell when the proxy's fps is below the render's.
- Export decoding: `ClipReader` decodes files ≤ `FrameDeck.MAX_HEIGHT` (proxies) with `prefer-software`, as the
  preview does, where `VideoDecoder.isConfigSupported` says Chrome has a software decoder for the codec (none for
  HEVC); bigger files stay on the graphics card. `node tools/bench-render.js` times a busy 4×4 render (read vs
  draw ms a frame; `hash` checks frames match between builds). Here (no GPU) it made no difference: the render is
  bound by the main thread, ~50% of it `drawImage` of VideoFrames (software canvas) and the rest Mediabunny's
  JS and decoder callbacks, idle 17%. Reading frame N+1 while drawing N (closing N's samples after the draw) gave
  the same frames and no gain (25.6 vs 25.4 fps over three 15 s runs each), so it was left out: Mediabunny keeps
  only 4 frames in flight per decoder and feeds them from the main thread, so decoders starve while it draws.
- Export reads forward with one `ClipReader` per cell; a jump back or >3 s ahead reopens the decoder at a
  keyframe, so schedules should move forward through clips where they can.
- Close every `VideoSample` you take (`ClipReader` does); leaked frames stall the decoder.
