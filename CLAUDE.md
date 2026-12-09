# VideoArray: notes for Claude

Browser tool: files/folders → a grid of 16:9 cells → live preview → frame-accurate MP4 render. Read `README.md`
for what it does and where things are.

UI style: dark terminal look, one phosphor colour per theme (`--fg`, the rest mixed from it with `color-mix`),
square corners, monospace. Keep panel text short; explanations go behind `UI.info(text)` [i] buttons.

## Ground rules

- **Plain scripts, one global scope, load order matters.** Every `js/` file is a classic `<script>` listed in
  `index.html`, so the app runs from `file://` with no server or build. No ES modules, no workers loaded from
  files (they don't work from `file://`). Keep each file's header comment (purpose + `Defines:` list) up to date.
- **Target: Chrome/Edge on the user's own machine.** WebCodecs, `showSaveFilePicker`, `webkitdirectory`.
- **Format with Prettier** (`.prettierrc`): `npm run format`. Test with `npm test` (Playwright + ffmpeg).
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
- A layer's `key` names one stretch of one clip. The preview keeps one `<video>` per key and the export one
  `ClipReader` per key, so a new key means a new player/decoder: keep keys stable while a clip plays on.
- All drawing goes through `Compositor.cells` (clips, filters, blends, TV transitions), then
  `Compositor.finish` (copies the cells onto the output and draws the Look and the Frame from `effects.js`). A new
  effect belongs there (or in a function they call), not in `preview.js` or `export.js`, so both paths get it.
  Effects that change per frame take their randomness from `Effects.random(project, cell, frameNo, salt)`,
  never `Math.random()`. The preview draws cells into a base canvas because a seeking cell keeps its last picture
  ('keep'); never draw overlays into that base or they stack up frame after frame.
- A swap's `blend` is a `BLEND_MODES` name, a `TRANSITIONS` name or `'clip'` (a transition clip: a third layer
  with `overlay: true`). Layer `paint` functions take the target context first, because transitions paint the
  two sides into scratch canvases.
- Sound is analysed once into bands and beats at 100 values a second (`Sound.analysis`); reactions and beat
  timing read that, never the live analyser, so renders match the preview. Live input only drives the preview.
  Anything that depends on beats goes into the swap cache key (`Sound.version` + `project.audio`).
- Mosh (`mosh.js`) is the one stateful effect: it keeps per-cell history and the last frame in a `Mosh.state()`
  owned by the renderer (the preview has one, each export makes one). `Compositor.finish` swaps the source for
  the moshed copy before anything else draws. Its events come from seeded time slots, never from frame counts
  of the renderer; the export renders from frame 0 (in loop mode after `Mosh.preroll` frames from the end).
- With the timeline on, `Scenes.at(project, time)` is the project to draw (a cached copy built from the
  scene playing then, with `sceneItem` set). The preview and the export call it every frame and draw with what
  it returns, recomputing the layout when it changes; `Project.data` stays the working setup the panels edit.
  Settings a scene keeps are `SCENE_KEYS`; anything new that belongs to the look of a grid goes there too.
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
  "proxies" folder is never replaced. The preview's `CellPlayer` reopens a `<video>` in place when
  `Media.forPreview` names a different file, so a proxy arriving swaps in without restarting the cells. It pauses
  (and restarts the clip later) while `Exporter.running`.
- Removing from the libraries (`Library.remove` / `removeFolder`, `Images.remove`) never edits the project:
  cells and settings keep the name and show "not loaded", as after reopening the app. It marks the clip objects
  `removed` (queues and `ProxyMaker` drop them) and revokes their blob URLs a little later.
- Undo: `Project.changed` records a snapshot (`Project.history`); anything that edits the project must end in
  `Project.changed`, or the edit is folded into the next step.
- Clip times: the schedule counts from a clip's first frame. The export adds `clip.start` (the file's first
  timestamp) before decoding; `<video>.currentTime` already counts from the first frame.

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

- Preview draws at screen resolution (`Preview.scale`), never the full output size, and only when `Preview.due`
  says so: once per composition frame while playing, on `dirty` (set by Bus events) or `PAUSED_RATE` while
  paused. Something that changes the picture while paused without a Bus event should set `Preview.dirty`.
  `Preview.measure` fills `Preview.stats` once a second (draw rate, clip frame rate and dropped frames from
  `getVideoPlaybackQuality`) for the transport's readout.
- Measured in the test container (software canvas, no GPU): nearly all of a preview frame is drawing the cells'
  video frames (`Compositor.cells`); the Look/Frame overlays cost under a millisecond; a colour filter
  (`ctx.filter`) per cell doubles the cell drawing there (on a GPU canvas it is far cheaper). Seeks happen about
  once per swap, not more. Software-decoding a 240p proxy with WebCodecs runs at ~2,200 frames a second on one
  stream here, so decoding the preview on the CPU (instead of `<video>`, which uses the GPU's decoder) is an
  option if the GPU's video decoder becomes the limit.
- A cell's `<video>` elements hold decoders: `CellPlayer` opens a coming clip only `LEAD_PROXY` / `LEAD_FULL`
  seconds before it starts (the schedule's `upcoming[].in`), lets go of a file nobody used for `IDLE` seconds, and
  pauses the stand-in picture (`held`) instead of letting it decode on.
- Export reads forward with one `ClipReader` per cell; a jump back or >3 s ahead reopens the decoder at a
  keyframe, so schedules should move forward through clips where they can.
- Close every `VideoSample` you take (`ClipReader` does); leaked frames stall the decoder.
