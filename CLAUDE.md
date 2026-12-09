# VideoArray: notes for Claude

Browser tool: files/folders → a grid of 16:9 cells → live preview → frame-accurate MP4 render. Read `README.md`
for what it does and where things are.

## Ground rules

- **Plain scripts, one global scope, load order matters.** Every `js/` file is a classic `<script>` listed in
  `index.html`, so the app runs from `file://` with no server or build. No ES modules, no workers loaded from
  files (they don't work from `file://`). Keep each file's header comment (purpose + `Defines:` list) up to date.
- **Target: Chrome/Edge on the user's own machine.** WebCodecs, `showSaveFilePicker`, `webkitdirectory`.
- **Format with Prettier** (`.prettierrc`): `npm run format`. Test with `npm test` (Playwright + ffmpeg).
- `vendor/mediabunny.js` is generated (`npm run vendor`); don't edit it by hand.

## Keep preview and export identical

- What a cell shows is decided only by `Schedule.at(cell, time)`: a pure function of the project and the clip
  durations. Anything random (shuffle, and later random swaps and blends) must come from a seed stored in the
  project (`seededRandom`), never `Math.random()` at play time, or the render won't match the preview.
- All drawing goes through `Compositor.frame` / `Compositor.placement`. A new effect belongs there (or in a
  function it calls), not in `preview.js` or `export.js`, so both paths get it.
- Clip times: the schedule counts from a clip's first frame. The export adds `clip.start` (the file's first
  timestamp) before decoding; `<video>.currentTime` already counts from the first frame.

## Performance

- Preview draws at screen resolution (`Preview.scale`), never the full output size.
- Export reads forward with one `ClipReader` per cell; a jump back or >3 s ahead reopens the decoder at a
  keyframe, so schedules should move forward through clips where they can.
- Close every `VideoSample` you take (`ClipReader` does); leaked frames stall the decoder.
