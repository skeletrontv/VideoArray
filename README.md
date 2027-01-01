# VideoArray

A browser tool for building video walls: assign files and folders to a grid of 16:9 cells, watch the result
live, and render a set duration of the whole composition to MP4.

## Running it

Open `index.html` in **Chrome or Edge** (double-click it; no server or install needed). It uses WebCodecs to read
and write video, which other browsers don't fully support yet.

## Using it

1. **Add clips.** _Add folder_ (or drop folders anywhere on the page). Every folder that directly holds videos
   becomes one folder in the library, so adding a parent folder with nine subfolders gives nine folders (for
   _Fill_ with _each folder_); the parent is listed too, and a folder in a cell plays its own clips and then
   every subfolder's, all the way down. An added folder (picked, dropped or from Drive) also becomes one of
   _Your folders_ in the Library view, subfolders nested inside it, to rename, colour and rearrange (the
   Library list shows it there, as a tree you open and close, with the app's own folders below); adding it
   again puts its new files into the same folders. Remembered folders that reconnect by themselves don't.
   MP4, MOV, M4V, WebM and MKV are read. Clips Chrome can't decode are shown in red with their codec (ProRes,
   DNxHR, DVCPRO HD, HAP, AVC-Intra, 10-bit or 4:2:2 H.264…) until they have a proxy (below). For full-size
   copies that play, drag the folder onto `make-playable-copies.bat` (needs ffmpeg): it writes high-quality H.264 MP4s into a `playable` folder beside
   the originals (deinterlaced, and stretched to square pixels where the source is squeezed, as DVCPRO HD is),
   skipping clips that already play (Mac, Linux:
   `pwsh tools/make-playable.ps1 <folder>`, or convert with ffmpeg yourself).
   **Test cards** (Library view, the Generate section in the right panel): make placeholder clips right in the
   app: a film-leader countdown (4, 3, 2, 1 with the sweeping hand), colour bars, a solid colour, TV snow, a
   text card or an alignment grid. Each is a seamless 1280 × 720 loop in the library's _Generated_ folder, numbered (name-001, -002…) so a new
   one never replaces an older one,
   kept in this browser for next time. _Wall outline_ is a border effect round the shape of your wall's screens
   (chase with any number of lights, evenly spaced or staggered at random, pulse, trace, dashes, scan, neon flicker; round the whole shape or each screen; a width scale; a scale across and down that stretches or squashes it from the
   centre screen;
   _Infinity_: copies receding into depth, each _Inset_ from the one in front by an even gap (or _Shrink_ towards
   the centre screen), with a gap across and down, an offset and a fade, still or flowing), made in the shape of
   the screens (up to 1920 a side). _Put it on the wall_ (on by default) puts the screens' cells in one video
   matrix group and plays the card from its first cell, so it is cut up over them.
   **Formatting** (Library view, top of the right panel): makes new clips of any files, clips, pictures or GIFs.
   Import them, click one in All files (Shift / Ctrl + click for several), tick _Black background_, _Make 16:9_ or
   both, check a frame, _Make clip_. Black background clears an even background of any colour (or a transparent
   one); _Tolerance_ is how far from its colour still counts, _Clear holes too_ also takes patches seen through
   the subject. Make 16:9 keeps the picture's height and adds black at the sides. The new clips (without sound; a
   still picture makes 4 s) join the library's _Formatted_ folder and are kept in this browser; your files stay
   as they are.
   **Google Drive** (Library view, folded too): paste the link of a folder shared with "anyone with the link"
   and its videos (and logos, subfolders included) download into the library under the folder's name. It needs
   a free Google API key of your own (the [i] there says how to make one), kept in this browser only. Nothing
   stays on disk: ↻ loads a linked folder again after reopening the app.
   **Proxies** keep the preview smooth, and are made for you: as soon as clips are added, the app makes a
   small H.264 copy (240p; the size beside _Make proxies_ for 360p, 480p or 720p) of every clip taller than 1.5 × that size,
   one at a time. While they're made, a box under the Library's status line shows the clip being made (a long
   name scrolls), a bar for the whole batch, the time left once it can tell (measured in seconds of video, so a
   long clip counts for more), and _Pause_ / _Resume_; then "N proxies made" for a few seconds. The settings
   below are folded under _Proxy settings_ (click to open; it stays open next time). Chrome decodes every frame at
   full size before anything can scale it, so small copies are the way to lighten the load. Nothing is written
   beside your clips: the proxies are kept in Chrome's own storage for this page, so adding the same folder
   again later (same files, unchanged) finds them straight away. _Stored_ says how many are kept and the space they take; _Keep at most_ (10 GB unless you change it)
   limits that space, deleting the ones unused for longest first, _Clear unused_ deletes the ones made from
   clips that aren't in the library now, and _Save to folders_ writes them as MP4s into a `proxies` folder beside
   their clips, so that folder brings them along to another browser or computer (they're small and silent, made
   for playback here, not a general way to compress video). Clips Chrome can't play (ProRes, DVCPRO HD…) are sent to the
   [ffmpeg helper](#the-ffmpeg-helper-one-click-prores-ffv1-dnxhr-h264) when it's running, which makes their
   proxies with ffmpeg; until then the Library says how many are waiting for it. Such a clip then plays from its
   proxy everywhere. Clips above 30 frames a second get proxies at half the rate (60 → 30, 50 → 25; faster ones
   a third or less), keeping every second frame: the preview draws at most 30 a second by default, and every
   frame a proxy has costs a decode. _Preview with_ picks proxies or full-resolution clips for the preview. _Render with_ Proxies uses them in
   single cells and the full-size clip where a clip spans several cells or where the render's frame rate is
   higher than the proxy's; Full resolution never uses them. A folder's own `proxies` folder
   (made by dragging it onto `make-proxies.bat`) still works and is used instead.
   Open a folder to see its clips with thumbnails. Click a clip to set its **in and out points** (type them,
   or play to a spot and _Set_): the clip then plays and loops only between them, everywhere it's used. **☆**
   makes a clip a favourite: _★ Favourites_ can fill cells like a folder, and swaps can pick from it. **✕**
   (on a row under the pointer) removes a clip or a whole folder from the library, and the same in Logos &
   images. The files on your computer stay as they are. Cells and settings that used it show "not loaded" until
   you add it again (you're asked first when something uses it).
   **Your folders** (the Library view): the bottom of the window is a file browser, with the composition playing on above it. On the far right, _Your folders_:
   _+ New folder_, _+ New sub folder_ (a folder in the open one), rename, a colour, the red ✕ deletes one (what was inside moves up a level;
   the files stay). Under them are the app's own folders (_Loops_, _Live sources_, _Generated_…, marked app): they open and play like yours, but fill themselves, so nothing can be dropped into them. Left of the folders, the open folder's files in their order (drag to reorder, _Take out_, _Use in
   selected cells_). First on the left, _Details_: a player and the picked file's details (☆, tags, In/out, Loops, Remove); then _All files_, sortable by name, length, size, resolution or folders (drag the line at a column name's right to resize that column, the ones after it move along; double click to reset), ↑ ↓ to move through a list (Shift picks a run), Delete to take the picked files out of the open folder (its list) or out of the project (All files), _Smart rename_ for shorter names of the picked files in the app (Tidy, Words, Shortest or back to the File name; the files on disk keep theirs), with a find box and
   filters (in no folder, unused). The red ✕ at the end of a row deletes a folder (its files stay), takes a
   file out of the open folder, or (in All files) removes the file from the project. Drag files (shift/ctrl-click for several) onto a folder, or use _Add →_; drag a file or a folder onto a cell of the composition to play it there. Delete empties the selected cells instead if you clicked the composition last. A file can be in any number of folders; a folder is a source for cells, matrix groups and
   takeovers like a folder from disk, and plays the folders inside it too (after its own files) (_Your folders_ in the pickers, or drag it onto a cell). _Remove_ in the
   browser takes the file out of the library and out of every folder.
   **Loop finder** (Library view, right panel): click a clip, then _⟲ Find loops_. It reads every frame of the
   original file and lists the pairs of frames that
   make the most seamless loops, e.g. `62 → 788`: play frame 62 to 787, then 62 again. Frames are compared
   small and blurred, by colour patches and colour histograms, so grain and noise don't hide a match, and the
   frames around the pair must match too, so the motion carries on through the jump. The _score_ is 100% when
   the jump is no bigger than the step between two neighbouring frames, 0% when it's as big as between two random
   frames. _Length_ sets the shortest and longest loop. Over the preview: the seam playing (the end of the loop,
   then its start), a map of every frame against every other (bright spots away from the diagonal are loops:
   click one), the two frames that meet, and ±1 frame nudges for the in and out frames. Where the ends don't quite
   match, _Blend_ fades the last frames of the loop into the frames that lead to its first: _Crossfade_,
   _Crossfade, eased_, _Dissolve (grain)_ (pixel by pixel, keeps the grain crisp) or _Luma_ (bright parts first);
   _Frames_ empty = suggested for the score. _Use as in/out_ sets the clip's in/out points to the loop (a straight
   cut); _Add to library_ writes the loop, blend and all, as an MP4 at the clip's size and frame rate (video only)
   into the Library's _Loops_ folder (kept in this browser; it gets a proxy like any clip); _Save MP4…_ saves it
   to your computer.
   **Long recordings** (an hour or more) are scanned in two passes: a _quick pass_ takes a small fingerprint of
   a frame every second or so through the whole file (by default the keyframes, which decode on their own, so
   it skips nearly all the decoding), finds where two fingerprints match with a length in range, then reads the
   frames around the 30 best spots one by one to find the exact frames. The list then shows times
   (`0:12:03.4 → 0:12:31.0`) and can be sorted in time order. A 1-hour test file took 18 s in the test machine
   (a small 320 × 180 file); at 1080p the quick pass took about 40 ms a keyframe there in software (2.5 minutes
   an hour), and the frame-by-frame pass about 50 s, both faster with the graphics card's decoder. _Search_
   (seconds, m:ss or h:mm:ss) limits it to part of the file; the quick pass is kept, so changing _Length_ looks
   again without reading the file again; _Stop_ ends a scan.
   **Drift** (on by default, _up to 5%_): where a loop's end is nearly its start but the picture has slid or
   zoomed a little (a slow pan, a drifting signal), the finder zooms in slightly and moves the crop steadily
   across the loop, so the last frame lines up with the first. It tries the best loops that aren't seamless
   (and the out point a few frames either way); one that drift makes clearly better is listed beside the plain
   one, marked `~` after its score (hover it, or see the editor, for how far it moves: "drift 2.7% ←, 1.7% ↑
   (zoomed in 11.1%)"). The preview and the loop file show the moving crop; _Use as in/out_ can't (in/out
   points don't move the picture), so it's off for those. On a test clip that pans 17 px per lap it found the
   exact lap and travel at 100%; on real glitch clips it helps some loops (one of the test clips went from 33%
   to 53%) and not others. More room (_up to 10%_) zooms in more and didn't find better loops in those tests.
2. **Set up the composition.** Output size (Custom shows width × height), grid (starts at 4×4) and frame rate.
   Cells are always 16:9 (4:3 when the output is 4:3): a grid that doesn't divide the output evenly gets bars
   around it (_Bars_ sets their colour), and _Fit height to grid_ sizes the output to fit it exactly (a 3×2
   grid at 1920 wide → 1920 × 720).
3. **Fill** (spread clips over the grid). Pick a folder (your own folders, ▦, nested as in the Library, then the
   app's; each plays the folders inside it too) and three toggles; every pick fills the grid at once
   (pick a lit one again to fill again).
   - _Each cell_: **Folder** (every cell plays the whole folder) or **Clip** (each cell its own clip: a folder of
     9 on a 3×3 grid gives each cell a different one; clips repeat if there are fewer than cells).
   - _Clip_ (with Each cell on Clip; faded otherwise): **Each a different clip**, or one clip of the folder to play
     it in every cell.
   - _Start_: **Staggered** (each cell further through what it plays) or **Synced** (all from the start;
     a live source is one and the same picture in every cell).
   - _Order_: **In order** or **Shuffled**.
   - Folder _each folder_: cell 1 plays the first folder, cell 2 the second, and so on.
   - Or drag a folder or clip from the library onto a cell. Click a cell to select it, shift-click to select
     several; a drop or a change in the Cell panel applies to every selected cell.
4. **Per cell** (the _Cell_ group): source (a folder plays every clip, in order or shuffled; a clip loops),
   start offset, fit (fill/crop, fit with bars, stretch), 16:9 → 4:3 mode, transitions (swaps on or off), colour filter, whether
   the Look's textures, Mosh and the Frame show on it, and _Color correction_: brightness, contrast, saturation, hue. The settings that stand in for
   the composition's are under _Overrides_; both fold, and say how many are changed (`2*`).
5. **Random swaps and blends** (_Transitions_ panel, for the whole grid; each cell can also be set to on or
   off on its own, in its _Transitions_ row). Each cell keeps switching to a new clip and blends it in:
   - _Swap_: when the clip ends, at random times (_Every_ N seconds ± a random amount), or whichever comes first.
   - _New clip from_: the cell's own folder, or any clip in the library. A cell given a single clip starts on it.
   - _In point_: the new clip starts from its beginning, at a random point, or at a **lively moment**: a
     random point that lands mostly where something happens. With _Lively moment_ each clip is read once in
     the background (its proxy when it has one, and its sound) and scored every quarter second by motion,
     cuts to a new shot and loud or sudden sound, with dark and flat pictures counting for less; the scores are
     kept in the browser, so a clip is read only once. Quiet stretches still come up now and then, and a
     random start always leaves _Every_ plus the blend before the clip's end. A render waits until every clip
     has been read, so it matches the preview.
   - _Speed_: each new clip plays at a random speed in this range (1 to 1 = normal speed).
   - _Blend_: how long each blend takes (0 = hard cuts). _Blends_: one of the ticked modes is picked at
     random for each swap. A blend mode (screen, difference…) mixes the new clip in over the first half of the
     blend, then crossfades to the clean clip, so every swap ends on the new clip.
   - _TV and glitch transitions_, picked the same way and generated, so they need no files. _+ Add_ and the list group
     them by what they cost the computer, and _All very light_ (and so on) puts a whole group in:
     - _Very light_: one picture at a time, so a cell costs hardly more than when nothing changes. Static burst,
       Channel change (snow, then the new channel rolls in with a green CH number), CRT off / on (the picture collapses
       to a line and a dot and opens up again), Static storm, No signal (a blue screen), Colour bars (a test card drops
       over the picture and falls away), Side collapse, Scanline close, Shutter, Signal skip (the picture jumps about),
       Dropout (blocks go missing), Punch in (three hard zooms), Torn signal, Stuck line (streaks pour from one line).
     - _Light_: both pictures, as in a blend. VHS glitch, Vertical roll, Pixelate, Beam sweep, Interlace.
     - _Medium_: Heavy glitch, Noise dissolve, Dither (the new clip comes through in dots), and transition clips.
     - _Heavy_: Waves, and Pixel sort (runs of pixels sorted into streaks that pour over the cut).

     Pixel sort has its own settings
     under its row once it's in the list: _Direction_ (down, up, right, left, or mixed: one per swap), _Sort
     by_ (brightness, hue, saturation), _Runs_ (bright parts, dark parts, between edges, random lengths, whole
     lines), _Reach_, _Lines_ (and _Same lines for the whole swap_ instead of flickering), _Longest_ streak,
     _Detail_ (chunky to finest), _Shape_ (peak at the cut, build up and snap, snap and melt away, hold) and
     _Change_ (dissolve or cut). They apply to sequence changes with Pixel sort too.

   - _Transition clips_: your own transition footage (static, glitches, light leaks…). Add a folder of it to
     the library and pick it (or one of your own folders, ▦) as the _Clip folder_: the swap cuts under one of its clips, drawn with _Screen_
     (best for clips on black), _Add_, _Overlay_ or _Normal_. The transition lasts as long as the clip (up to
     4 s). That folder is never used as cell content. _In and out with effects_: instead of playing over the cut,
     the transition clip comes in over the old clip with one of your other transition effects, plays on its own,
     and the next clip comes in over it with another (each over the Length).
   - _Freeze the outgoing clip_: the old clip stops on its last frame while the new one blends over it.
   - _All cells swap at the same moments_ (random times only).
   - _Reroll_: a new random sequence. The sequence comes from a stored seed, so the same settings always give
     the same result: in the preview, in every render, and after reopening the project.
6. **Render.** Pick what goes out under _Source_: _Scenes_ (the open scene or a saved one), _Sequencer_, or one _Live_
   source or camera by itself. _Screens_ puts it on other monitors: _Find monitors_ (Chrome asks each time the app is
   opened), click one, then press any key in the window that opens there for full screen. It stays there while you work
   in the other views. For a file, set the duration and the format, then _Render…_. Rendering is frame by frame, not real time,
   so nothing is dropped however big the grid. While it renders, the side panels dim and the preview shows the
   frames as they're made; the timecode and the ruler follow the render, the _REC_ box pulses red, the _FPS_
   box shows the render's speed, and _■ Stop_ cancels.
   - **MP4 (made in the browser):** H.264, HEVC, AV1 or VP9 at the chosen quality. Chrome asks where to save
     and writes the file as it renders.
   - **PNG frames (lossless):** pick a folder; each render writes its frames (`frame_000001.png` …) into a new
     folder inside it, plus `convert.bat` (Windows: double-click it) and `convert.sh` (Mac, Linux:
     `sh convert.sh`), which turn the frames into the format chosen under _Then make_ with
     [ffmpeg](https://ffmpeg.org) (install it first: browsers can't write these formats themselves):
     ProRes 422 HQ, ProRes 4444, FFV1 (truly lossless: every frame identical to the PNGs), DNxHR HQ, or H.264
     for players and devices. The file lands next to the frames folder. The command is also shown in the
     panel, with a copy button. Every YUV format is converted and tagged as BT.709, video (limited) range,
     which hardware players expect. MP4s made in the browser come out full range, which a few players show
     washed out or too dark: if a device shows that, use this H.264 instead.
   - **ffmpeg helper:** the same formats in one step, with no PNG folder: see below.
7. **Look** (for every cell): a colour filter (black & white, hard B&W, sepia, red, green, blue, amber, cyan,
   magenta, invert) and amounts of film grain, dust and scratches, scanlines and VHS tearing/tracking.
   Tick what the filter colours: _Clips_, _Transitions_ (transition clips, and the picture while a TV or glitch
   transition plays), _Wall clips_ (spread over a video matrix group), or _Everything_ drawn on the cell, with its
   textures, logos, Frame and countdown. _Reroll noise_ changes the random pattern. Cells can pick their own filter
   and what it colours (_Colours_), or turn the textures off.
   **Bulged screens** puts every cell on the glass of an old monitor: it swells, its corners round off and its edges
   darken, with all that's on it. _Bulge_ is how much. For just some cells, set _Bulge_ to On in the Cell group.
8. **Frame:** camera-monitor overlays on each cell or once over the whole frame: a soft black vignette, a
   border (line, corners, corners + cross, thirds grid) in any colour, a _CAM 01_ label, blinking _● REC_,
   timecode and a camcorder date stamp (edit its text). _Edge_ moves the border and the text in towards the
   centre (up to +20%) or out to the edges (−5%), by a share of the width across and of the height down, the way
   a CRT's overscan hides the edges of the picture: if they get cut off on a monitor, move them in until they
   show. The vignette doesn't move. Cells can turn the frame off.
9. **Clip or Show** (the switch right of Play). A **Clip** is as long as the render's _Duration_, starts again at its end
   and is what Render makes. A **Show** has no length, for playing live: the time counts up, clips keep looping, live
   sources, swaps and beats go on and nothing starts again. The ruler shows the minute it's in, or one pass of the sequence
   while that plays; a loaded track plays over and over. _Save still_ saves what the Show shows; Render still makes the
   Clip, from the start.
10. **Seamless loop** (Export panel). The render's last frame flows into its first, so it can play on repeat
    with no jump. Over the first _Loop blend_ seconds each cell blends from what it would show just after the
    end into its start, so frame 0 is exactly the frame that follows the last one. Cells that repeat exactly
    within the duration (a 3 s clip in a 30 s render) need no blend and are left alone. Swapping cells avoid
    starting anything near the end, and their loop point is blended like one more swap (their swap blend
    length and a mode from their ticked blends). The preview plays the same loop.
11. **Logos & images** (their own library, left pane): add a folder of logos (PNG, SVG, WebP, JPG). The
    _Logos_ panel puts one over every cell, chosen cells (set per cell in the Cell group) or once over the
    whole frame: one of nine positions, margin, size, opacity, original colour or white/black/a tint, a blend
    mode, over or under the Look's textures. _Timing_: always, at intervals (show for _hold_ seconds every _N_;
    cells take turns), after each swap, or on the beat. Entrances: fade, glitch, CRT or cut. Give it a folder
    and it cycles through the logos in order or at random. A cell can also show an image instead of video
    (drag an image or image folder onto it): sized on a background colour or filling the cell, cycling through
    a folder, with an optional slow _Pan & zoom_ (each image drifts its own way).
12. **Spans:** select a block of cells (shift-click) and _Merge_: one clip plays across the whole
    block, like a video wall. _Gaps cut through spans_ (Composition) keeps the gaps between cells as bars over
    the span, as the bezels between real monitors would. _Split_ undoes it.
13. **Sound:** a block left of the timeline, in every view: _On / Off_, _Input_, _BPM_, and a bar each for the sound's
    high, mid and low. What the picture does with it is under **Sound effects** in the right panel.
    - _Input_ opens a pop-up above the block with a check box for each kind of input. One is checked at a time, and only
      that one is used:
      - _Device_: a microphone or a line in (on Windows, a loopback input such as _Stereo Mix_ hears what the computer
        plays).
      - _Tab or screen_: choose the tab that plays, or _Entire screen_, and tick _Share audio_ in Chrome's dialog; with
        headphones too.
      - _Music file_ (MP3, WAV, M4A, OGG, FLAC…), at its own tempo; _Beats_ picks between a steady grid and the hits
        detected. _Test track_ makes one of five in the app, a minute each, to try the effects with (Clicks 120, Layers
        100, Deep bass 140, Tech 128, Rush 174 BPM).
      - _BPM_: a steady beat with no sound; a plain drum pattern moves the bars. Type the tempo, pick one from the list, or
        tap along (_Tap_, or **T**): from the second tap it's the taps' average, and the first tap is the 1. A music file
        that's loaded neither plays nor renders meanwhile.
    - A device or a tab only moves the preview; renders use a track, so _● Record_ what comes in to render with it (it
      starts the preview from the top, so what you record lines up with the picture). _Gain_ (0 to +36 dB) lifts one whose
      bars stay low: the bars, the trigger lines and all that follows them. Each input keeps its own on this computer, and
      recordings are kept as they came in.
    - _Count_: 4, 8 or 16 beats. _This is the 1_ (or **Shift+T**) makes the beat playing now the 1.
    - _BPM_ beside the Input button only shows the tempo of the input in use, over the count, the beat playing now lit.
    - _Trigger lines_: click or drag on a bar to place its line; a double click puts it back. The line fires once as
      the sound crosses it, and again only after dropping a little below. The letter lights as it fires. Once you've placed
      one, swaps and live sources set to that band's hits use it too.
    - _Sound effects_ start empty: _+ Add_ puts one in, ✕ takes it out. Zoom pulse, flash, VHS glitch, grain, shake,
      pixel sort, heavy glitch, RGB split, waves, pixelate, static and invert, each following the beat, L, M, H (low, mid,
      high) or all of the sound, on all cells or one cell per beat. On L, M or H, _Amplitude_ moves with the band all the time and
      _Trigger_ is one kick each time it crosses its line. Under each, a box per beat of the count: it fires only
      on the lit ones (÷ cycles every beat, every other, every 4th, only the 1).
    - Swaps can land on the beat (_Swap: On the beat_, every N beats), and logos can flash on it. With a device or tab listened to, cells that
      play only live sources swap on the beats as they are heard, and hold still when the music stops.
      Transitions → _Sync_ makes swaps land only on beats or on bass, mid or high hits (and only in the lit
      beats of the count); with Every or Clip end each swap moves to the nearest one.
    - The track goes into the render: in the MP4 (AAC, or Opus where Chrome has no AAC encoder), as
      `audio.wav` beside PNG frames (the convert scripts add it), and through the ffmpeg helper (PCM in MOV,
      FLAC in MKV, AAC in MP4). Only _Save with clips_ keeps the track: otherwise load it again after
      reopening.
14. **Mosh:** datamosh-style breakups, added from the bottom of Transitions → _Transition effects_ → _+ Add_
    (its settings show under it; it runs on its own timer, whether cells swap or not). _Trails_ keep some of each frame in the next (feedback; _Lighten_ and
    _Screen_ leave bright streaks). _Events_ break a cell up for a moment: _Freeze_ (hold a frame), _Stutter_
    (repeat the last few frames), _Rewind_ (play the last moments backwards), _Smear_ (one row or column
    stretched across the rest) and _Block bleed_ (blocks of the last frame drift over the new one, like a broken
    video file). Every slot (_Every_ N seconds, or every N beats) each cell has an event with
    the _Chance_ you set, picked from the ticked ones; _All cells at the same moments_ syncs them. Mosh works on
    what the cells show, so it needs no extra decoding and the render matches the preview. Rewind and stutter
    reach back at most a second. In loop mode the render first draws its last frames once, so the trails and
    history at frame 0 carry on from the end.
15. **Views, scenes and the sequencer.** The bar along the top switches between six views (or the keys 1 to 6, the numbers on the tabs): **Library** (the file browser and your folders, adding clips, proxies, test cards, loop finder); **Scenes** (the scene builder: the clips on the left, the scenes, and the
    Global and Cell settings on the right; its left panel has two more tabs: _Wall_, for the wall photo and its screens, set up once per venue, and _Overlays_, what's drawn over the screens: the New Year countdown and Midnight), **Live** (making live sources), **Cameras** (live camera inputs, and the Cell settings); **Sequencer**
    (scenes arranged over time) and **Render** (the export). The composition stays in the middle of all of them and plays on; only the panels round it change, with a flick of static (none where the system asks for less motion). In _Scenes_, _+ New scene_ makes what you see a scene and opens it; click a scene to open
    it, double click it to rename it, ⧉ copies it, × deletes it. With several picked (Ctrl / Shift + click), what you change on the right goes to all of them: only the settings you touch, not what their cells play. The open scene is what the preview shows, and every
    change you make is kept in it (cells, sources, matrix groups, Transitions, Look, Frame, Logos, Mosh). The grid is the exception: what _Composition_ sets (the grid, _Cells_,
    _4:3 mode_) counts for every scene, also in the Sequencer. Each scene's cells keep their numbers; on a smaller grid the last ones
    wait till it grows again. _Grid for this scene only_ gives the open scene one of its own. In
    the _Sequencer_, the timeline runs the full width of the window: the transport's own ruler over the layers,
    its lines carried down through them (the sequence's later passes show faintly). The wheel scrolls it sideways
    when zoomed in, Alt + wheel zooms; _Snap_ pulls bars to the lines, the playhead and other bars' edges; _+ Layer_
    / _− Layer_, and double-click a layer's name to rename it. The colour says what a bar plays (gold: cells,
    violet: the wall's matrix groups, takeovers included); stripes mean random. Drag a scene onto a layer (or click it to add it at
    the playhead). The bottom layer, _Base_, plays one scene at a time over the whole grid (where it has no bar, the grid is
    empty); a scene on a higher layer covers the whole picture with its own cells and look, or only its matrix
    groups (_Covers_, the default for a scene that has groups; those cells keep its filter), and the layers below
    show through the rest. Delete removes the selected bar. _+ Random
    takeover_ adds a striped bar that is a rule: every so often (_Every_), for a while (_Lasts_), it takes some
    cells (_Cells_, with a _Chance_) over with one source, as a matrix group when the wall has screens. With _Takes over_
    on _Scenes_ it is the whole picture instead, by one of the scenes you tick, each in its turn (two such bars never
    cover each other: one waits for the other). The
    marks along its bottom show where this seed's takeovers land; _Reroll_ rolls that bar again. _+ Mask_ adds a bar that is
    black over the layers below it. _Reveal_ opens it onto them (or _Closes_): _One by one_, _Row by row_, _Random_ or as a
    _Gradient_ over all the screens, in a direction or from the centre, by the rows of the wall set up in Scenes (without a wall,
    the grid's). The steps come evenly over the bar, or on beats, bass, mid or high hits of the sound input; what no hit came for opens
    by itself in the bar's last quarter. _Flashes_ keep some screens open at a time, others every so many seconds or hits, three
    changes a second at most unless you say so. _Look_ is how each screen opens: a fade, a cut, dither, or any TV or glitch
    transition. Layers above the mask, the countdown and midnight are never covered. Drag bars to
    move them, either end to trim them. Alt + drag drags a copy; `Ctrl+C` / `Ctrl+V` paste the selected bar at
    the playhead on the selected layer, `Ctrl+D` puts a copy right after it; `B` cuts the selected bar in two
    at the playhead (both halves play on as before). Wherever a scene starts or ends, on any layer, _Change_
    plays (cut, dip to black or white, or a TV transition); takeovers of cells cut. **Seed**: everything random on the sequence comes from it (Sequencer and Render
    show the same one), so the same seed always renders the same file, and its number goes into the file name.
    _New roll each lap_ makes the preview roll afresh each time it loops, for a wall running live. The sequence
    repeats after its last bar; _Fit render length_ makes the render one pass. In _Render_, _Render_ picks the
    sequence or what Scenes shows: a project with no sequence just renders that. Projects saved with the old
    timeline open with its scenes one after another on the base layer.
16. **Batch render** (bottom of the Export panel): several renders in one go, into one folder you pick once (or
    through the ffmpeg helper), each with the format and length set above. Tick what to render: the working
    setup, the timeline, saved scenes. _Copies_: copy 1 keeps your seeds, each further copy gets new random
    swaps, shuffles, noise and mosh (the same ones every time you render the batch). _4:3 mode_ _Both_ renders
    each with 16:9 → 4:3 mode off and on. Files are named after what they are
    (`videoarray-3x3-1920x1080-timeline-v2-43.mp4`).
17. **Wall** (a tab at the top of the left panel in _Scenes_): map your real monitor wall from a photo of it, taken with every screen lit (white or
    any bright picture). _Photo…_ loads the picture and sets the wall up in one go: the photo is squared up
    (turned and keystoned until the straight edges of the stack run level and plumb, so it works with the
    screens off too), every lit screen gets a box on its glass, numbered in
    reading order and given a cell (the grid grows to one cell per screen if it's smaller). _Detect_ does it
    again; in the editor, _Square up_ and _Find screens_ do each half. Then refine by hand in the editor over the
    preview. In _Corners_, drag the four corners onto the outer corners of the wall: a photo
    taken at an angle is straightened. In _Screens_, drag a box over each monitor's visible picture (the glass,
    not the bezel); drag a box to move it, the corners of the selected one to resize it. Each screen has a label,
    the cell whose signal feeds it and how far the monitor is turned. _Number_ numbers them in reading order
    and gives screen N cell N. **Wall view** (_▦ Wall_ under the preview, or W) shows each cell on its screen in
    the photo, so you see the wall before you render; the render itself is unchanged (still the grid signal, one
    cell per monitor). _Save wall_ keeps the wall with a thumbnail in this browser, to load into any project; the
    photo stays in this browser too, not in the project file. No photo? _Plan_ and _Lay out_ put the screens down
    in rows and columns (a cross of 7: five high with one each side of the second; the same as a rack of old 4:3 TVs, with its big
    gaps; a plus, a T, a column, a row or the grid; _Wide_, _Tall_ or _4:3_ monitors), numbered screen N, cell N. _Gaps_ is the room
    between two pictures, across and down, in % of a picture.
18. **Video matrix** (Cell panel, needs the Wall set up): put cells in the same group (A–H) and they show one
    picture together, spread over their monitors as they really sit on the wall. Each monitor shows only the part
    behind its screen, so the picture lines up across bezels and screens of different sizes, and a turned monitor
    gets its part turned back. The group's lowest-numbered cell plays the picture with its own source and settings
    (transitions, filter, fit…); the other cells' own sources rest while they're in the group, and only that one
    clip is decoded. To switch between the grid and the matrix during a piece, save a scene with the group on and
    one with it off, and play them on the timeline.
    **Wall clips:** tag files, or one of your folders, _▦ Wall_ (Library view, the file browser). Once anything
    is tagged, a matrix group is one picture only while its first cell plays a wall clip, as a clip or as a
    transition clip over a cut: it spreads over the group, over each cell's own picture (blending in and out with
    the transition). The rest of the time every cell plays its own source, and no cell but a group's first ever
    picks a wall clip. So: give every cell the same folder, tag a few clips in it (or your transition clips)
    Wall, and the wall lights up now and then. For 16:9→4:3 mode, lay the wall out with _4:3_ monitors.

Help for each panel is behind its **[i]** button: hover to read it, click to keep it open. Click a section's
title to fold it away; the theme (_white_, _green_, _red_, top right) and folded sections are remembered in this
browser.

**Transport** (under the preview): the timecode (hours:minutes:seconds:frames) and the render length, and a
ruler with a tick for every few frames and a labelled one each second (or every few seconds for long renders).
Click or drag on the ruler to move the playhead to that frame; hover it to read the time. **|◀** goes back to the start, **▶|** to 5 seconds before
the end, to see how it loops. **⛶ Full** shows the preview alone on the whole screen
(also `F`; `Esc` or `F` leaves; the pointer hides when it rests).

**Keys** (`?` or the **?** button at the top right lists them all):

| Keys                                             | Does                                                       |
| ------------------------------------------------ | ---------------------------------------------------------- |
| `Space`                                          | play / pause (never presses a button)                      |
| `←` `→` (`Shift`: a second) · `Home` `End`       | one frame back / on · the first / last frame               |
| `I` `O` · `Alt+X`                                | the render range starts / ends here · forget the range     |
| `S`                                              | save a still of this frame                                 |
| `1`–`6`                                          | Library, Scenes, Live, Cameras, Sequencer, Render          |
| `Alt+1`–`9` (`Alt+Shift` adds) · `Ctrl+A`        | select that cell · every cell                              |
| `Ctrl+C` `Ctrl+V` · `Delete`                     | copy / paste a cell · empty the selected cells             |
| Sequencer: `Ctrl+C` `Ctrl+V` · `Ctrl+D` · `B`    | copy / paste a bar · duplicate it · cut it at the playhead |
| `F` · `M` · `Q`                                  | full screen · monitor view · preview quality 50%, and back |
| `Ctrl+Z` · `Ctrl+Shift+Z` or `Ctrl+Y` · `Ctrl+S` | undo · redo · save the project file                        |

On a Mac, `Cmd` works for `Ctrl`. Quick edits of the same kind, like dragging a slider, make one undo step. Keys
don't act while you type in a field (except `Ctrl+S`), and while a render runs only `F`, `M`, `W`, `Q` and `?` do.

**Quality and FPS** are two small boxes at the end of the transport bar. _FPS_ shows how many frames a second the
preview draws while playing (while rendering, how many the render makes), in red when the preview can't keep up. Click
it to choose the most it may draw. _Quality_ shows how big the preview is drawn; click it to choose, hover it for the step
Quality Auto is on.

Hover _FPS_ while it plays for the details, over the last three seconds: what holds the number where it is (_Limit_), a
bar for each frame with a line where it should be, how many came late, the time a frame takes in the app's own code and
on the graphics card (live sources only), how many live pictures and clips it's drawing, the size it draws at, and about
how often your screen refreshes. When it's red:
pick a lower _Quality_ (`Q` for 50%), make proxies, try the other _Decode_ (left panel), use fewer cells or fewer
blends at once.

**Preview settings** (left panel, kept in this browser for this computer; they don't change the project or the
render):

- **A show that runs for hours** (Windows): start it with `tools/start-show.bat` (double click) and leave its black window open. If
  Chrome crashes or hangs, it is started again and the show goes on where it was, out on the same monitors, full screen, with its
  sound input (a shared tab's sound has to be picked again; folders of clips may have to be allowed again, live sources need nothing).
  That takes half a minute or so, a hang a minute longer. Closing Chrome ends it. Started like this Chrome also keeps using the
  graphics card however often its graphics process crashes: normally it stops after three times in a few minutes, and live
  sources stay black. The window has a profile of its own: open the save there once, from File. Only there, the page may use the
  sound inputs and see the monitors without asking. What happened, and the memory used every five minutes, is written to
  `show-log.txt` in `%LocalAppData%\VideoArrayShow`.
- **Resume show**: when a show was cut off any other way, the launch window offers to go on where it was, in place of Continue.
- _Quality_: how big the preview is drawn, of its size on screen. **100%** and **75%** draw everything as the render
  does. **50%** and **25%** are for live shows on slow computers (an Intel Core i3 with its own graphics, say): they
  also scale clips the quick way, apply the colour filters once over the finished cells instead of to every clip as
  it's drawn (one filtered pass per filter instead of one per clip), work the glitch transitions and glitch reactions
  out on fewer pixels (coarser blocks, falling a little differently from the render), and keep the frame-rate cap with
  Mosh on (trails then fade a little faster). `Q` switches to 50% and back. **Auto** (default) is 100% for as long as
  this computer keeps up. When the preview falls behind for two seconds it gets lighter one step at a time: 75%, then
  50%, then 20 frames a second, then without grain, dust, scanlines, VHS and Mosh. With time to spare for half a minute
  it takes a step back, waiting longer each time that was too soon. On a busy 4×4 grid (glitch transitions every 0.7 s,
  B&W hard, VHS, grain, scanlines, Mosh trails) full screen at 1080p, a draw took 39 ms at 100% and 17 ms at 50% here
  (no graphics card), 10 → 28 frames a second (`node tools/bench-preview.js`). The render is always 100%.
- _Decode_: **Processor** (default) decodes proxies and other clips of 480p or less on the processor (WebCodecs
  in software mode). The graphics card's video decoder costs nearly as much per frame for a small video as for a
  big one, so many small videos tie it up, while the processor gets through a 240p frame in a fraction of a
  millisecond. On a 4×4 grid of 240p proxies with swaps, this took the graphics card's video decoder off the job
  (it had been 91% busy) for 1.3 points more processor use, and the preview went from 28 to 30 fps. Bigger clips
  always use the graphics card. **Graphics card** plays everything in Chrome's video player, which uses the
  graphics card's video decoder: try it when Task Manager shows the processor near its limit.
- _Frame rate_: the most frames a second the preview draws (default 30): a 60 fps composition previews at 30.
  With Mosh on it draws every frame, because Mosh builds each frame from the last ones.
- _Effects_: **Combined** is on trial. It works out the colour filters, Mosh's trails, VHS, scanlines, grain and
  the vignette in one go on the graphics card, where **Standard** (default) paints the picture again for each. Which
  is faster depends on the computer: _Compare speed_ plays the project both ways for about 16 seconds, as fast as
  this computer can, and shows the frames a second of each. Pictures with beat reactions (other than VHS and
  grain), Mosh's events or logos under the Look are drawn the standard way, and so is every render.

### Cameras

The **Cameras** view (key 4) puts live cameras in cells: webcams, and capture cards. **+** adds an input; pick its
_Device_ (with only one connected it's picked for you) and allow the camera when Chrome asks. Then select cells and
press **Use in selected cells**, drag a camera's picture onto a cell, press **Fill the grid** (each cell gets a camera
in turn), or pick it in a cell's source picker.

- Opened from a folder, Chrome doesn't tell the app which cameras there are. It asks each time one is switched on:
  pick the camera in that question, then Allow. To change it later, pick
  _Ask Chrome…_ as the _Device_.
- _Carries_: **2×2 grid** makes four cameras of one capture card that carries four in a 2×2 grid. Give it
  1920 × 1080, so each gets 960 × 540. _Left, right, top, bottom_ trim a camera's edges, to lose the lines between the
  pictures.
- Cameras work wherever clips do: spans, video matrix groups, the wall, 4:3 mode, filters, transitions, scenes, and in
  your folders, where swaps mix them with clips.
- Cameras are off each time the app opens, and the app never asks for one until you switch its _Feed_ on (or add an
  input). Until then their cells are black, marked _(off)_.
- They stay live while the app is paused; then only their cells are drawn again. Each device is opened once however
  many cells show it, and its video rests while none does.
- _Tracking_ (off by default, per camera) marks what it finds on the camera's picture: a box round each face, and the
  name of a hand sign (peace, thumbs up, heart, prayer…) at the hand. Each picture of a 2×2 input is looked at on its
  own. The first time it downloads what it needs (27 MB: Google's MediaPipe) and keeps it in this browser, so
  afterwards it works offline; pictures never leave the computer. Cameras take turns, hands and bodies are looked for
  less often than faces, it eases off before the preview's quality drops, and it rests while the camera isn't on
  screen. _Runs on_ picks the processor (default) or the graphics card.
- _Filter and effect_, per camera. **Filter** is what its colours become: black and white, night vision, heat, negative, cold blue,
  red room, gold. **Effect** is what it's drawn with: dither, halftone, ASCII, pixels, outline, glitch, mirrors, and four
  that use a made-up depth map: **Topo** (contour lines), **Depth map**, **Ridges** and **Sway in depth**. The depth comes from
  the light in the picture; with Tracking on, faces stand out. _Pulse on_, _Glitch on_ and _Pixelate on_ make beats or bass, mid
  or high hits do something to the picture. Only what's heard counts: a track or BPM while it plays, or a device.
- _Faces and hands_, per camera (switches Tracking on). **Zoom in on** _All faces_, _One by one_, or _One per screen_: each cell
  showing the camera gets a face of its own. **One face per screen** sets that up in the selected cells, or all of them.
  The faces in view show as little pictures: click one to leave it out, drag one onto a cell to have it there. _Next on_ goes on to
  the next face with the sound. **Glasses** puts 2027 glasses on everyone (gold, neon, black, LED). **Hand signs** set
  something off: a heart or "I love you" hearts, thumbs up confetti, praying hands a halo, peace glasses, devil horns a glitch,
  a fist a push in, and a middle finger is pixelated.
- _Delay_ shows a camera up to 60 seconds late. It holds a still picture until the delay is reached, and goes on
  recording for a minute while the camera is off screen, so swaps don't start it over. **+** beside the camera's name
  makes another camera of the same picture: give the copy a delay to have it live and late side by side. The last
  seconds are kept compressed in memory only.
- _Face clips_ (off by default, per camera; needs tracking) saves a short clip of each face that stays more than a
  second and a half, once a visit, framed on the face or whole. They're in the Library's _Face clips_ folder and play,
  swap and render like any clip: **Play in selected** puts the folder in the selected cells. They stay in this browser
  on this computer; the oldest go past the number you _Keep_, and **Delete all** removes them. They're recordings of
  people: tell the people you film.
- The cameras themselves are live only: renders and stills show those cells black.
- The project keeps the inputs, their names and trims. This browser remembers which device each one is, and its
  exposure and focus. An input finds its device again by itself, also after it was unplugged; with two of
  the same name it asks you.

### Event name

Under _Overlays_, _Data_: two lines over three screens side by side (the wall's row of three, else cells 1–3), a word on each. The first is
there briefly, then it glitches into the second: RED · ROOF · CHURCH, then NIGHTS · OF · WORSHIP. It comes every so many seconds, each time the
sequence gets to a scene you pick, or both, over whatever plays. With _First line only then_ the first line comes with that scene alone. The countdown goes first: no name during a time check, in
the last ten minutes before midnight, or while the year is up.

### Borders

The **Overlays** tab (left panel in _Scenes_) has two halves: **Borders**, drawn round the screens, and **Data**, which has the countdown.

There is one border at a time: _Border_ picks the _Gothic edge_, the _Outline_, or both taking turns. That and how each looks belong to
the open scene; the rest is the same for all scenes, so a border stays through a change of scenes that both have it.

- _Comes and goes_: it arrives, _Stays_ for so many seconds following the sound, leaves the same way, and then the screens are free for
  the _Break_. Off, it is always there.
- _Outline: short visits_ gives the Outline times of its own: it _Lasts_ 5 s in all, coming and going included, then the screens are
  free for _Its break_. With both borders, _Visits_ is how often it comes between two visits of the Gothic edge. New projects have it on.
- _Comes by_: _Glitch_ puts it on one screen after another, in a random order, until all have it. _Strobe_ flashes it on all together, in
  time with the music and three times a second at most. _Fade_ brings it up on all together, brighter on every hit. _Mix_ takes each in turn.
- _Comes on_ is what in the sound it waits for. With nothing to hear it comes by itself.
- _Show now_ brings one at once, in the preview only. The line under it says what is there and what comes next.

### Outline

A line of light round the wall's screens, over whatever plays on them (_Overlays_ tab, _Borders_): clips and live sources
alike. _Round_: one line round the shape the screens make together (_All_), or one round each. _Infinity_ sets more lines in behind
the first; with a palette each has its own colour, and they step inwards on every hit. _Style_ _Neon flicker_ stutters now and
then, or it stays steady, chases, pulses… The _Chase lines_ are lights running along all the lines: every other line the other way
round, line after line, a tunnel streaming inwards, or lights sent off from the top by every hit; _mix_ has another one at each visit. _Lit by_ is what in the sound makes it flare. Every scene has its own.

### New Year's countdown

The **Overlays** tab (left panel in _Scenes_) has it, under **Data**. **Countdown** counts down to midnight on screens 1–4, and **Midnight** is what
happens then: the screens glitch to black (2 s), the year strobes in TV static (8 s), fireworks go up behind it (60 s),
and the clips fade back in under the year, which stays for as long as _Shown for_ says.

- _Screens_: _1–4_ (hours, minutes, seconds, hundredths), or _Row of 3_: hours, minutes and seconds on the wall's row of three
  screens, such as the arms of a cross. From midnight the year is then on the outer two (20 and 27), pulsing on the beat, and the middle
  one is left to the picture. _Its scene_ (under _After midnight_) is a scene that plays under the year, whatever was playing before, on the grid that is
  there already.
- _Code grid takes over_ (under _Midnight_, off by default): one second before midnight a code grid glitches in hard over every screen,
  until half a second after; then it glitches to black, _Stay black_ is for how long (half a second), and the new year starts from there.
  _Grid_ picks one of your own Code grid live sources, with its words and colours.
- _After midnight_: _Its border_ keeps the Gothic edge or the outline round the screens while that scene plays. _Shown for_ is how long the year and its scene stay; then what was playing comes back. With _Comes back_ the
  year still shows for 20 seconds every few minutes, over whatever plays, for eight hours.
- _Time check every 10 min_ (off by default): at 10, 20, 30… minutes before midnight the time left flashes on screens 1–4
  for ten seconds, once a second and clear of glitches, also while the digits are otherwise hidden. Then the screens go
  back to glitching in and out. _Demo: check_ jumps to just before one.
  _Checks_: all evening, or only in the last hour.
- _Colour_: one, two or a palette, _Spread_ over the screens (_Each_), down the digits (_Blend_) or changing as midnight
  nears (_Time_). _See-through_ lets the picture show through the digits.
- _Follow the music_: the colour, the see-through or both follow the beat, bass, mids, highs or level of the sound in
  the block beside the timeline (the same ones are in Sound effects). The digits stay solid enough to read in time checks, the last ten
  minutes and the new year.
- What is set once and left (when the glitches start and how many, the year shown, a render's start…) is under _More_.
- To rehearse the rest, press _Demo: 5 s_ (or _Fireworks_ to skip to them). The demo moves this computer's countdown clock only.
  **Press _Live clock_ afterwards**: until then the real midnight is missed. Reopening the app does it too.
- It follows the computer's clock and time zone, playing or paused, and comes every midnight while it's on.
- _Flashes_ is how fast the year strobes: 3 a second by default, the usual safety limit. Faster can set off seizures
  in people with photosensitive epilepsy; warn your audience about flashing lights either way, as the glitches flicker.
- _Screens_: all of them join in, or only 1–4 while the others play on.
- For a video of it, _Video start_ (Countdown, under _More_) says how many seconds in midnight comes: with 30, the composition must
  be at least 1 min 42 s long to hold it all.

### Gothic edge

**Gothic edge** (Scenes, the **Overlays** tab, _Borders_) grows round the edges of the screens, over whatever plays: columns, arches and candles in coarse
one-bit stone, ribs, claws and thorns reaching in, and flat red signs on top. The middle of every screen stays clear.

- _Round_: **Each** gives every screen a frame of its own; **All** makes one frame round the shape the wall's screens make together
  (the whole cross), with claws in its inner corners. Without a wall it goes round the grid.
- _Reach_ is how far it grows in, _Signs_ how much red there is.
- _Text_ (off to begin with) adds red lettering and small print; _Words_ is what it says (commas between the words).
- _Sound and more_: the limbs lunge on the bass, light runs up the stone on the mids, the signs tear on the highs, and a hit
  brings new ones every five seconds or so. Each can follow something else or nothing. Also the size of the dots, the shadow, and _Reroll_ for another growth.
- Every scene keeps its own, so it can be on in some scenes and off in others.

### Live sources

A cell can play a **live source** instead of clips: a picture made fresh every frame, in six groups: **Glitch**
(ASCII patterns), **Generative** (pixels, vectors, lines, 3D shapes), **Biology** (cells, dishes, plants), **Angels** (wheels of eyes, feathers, limbs), **Statues** (scanned sculptures), **Interface** (invented computer screens) and
**Maps**.

**The Live view (key 3)** is where they're made:

1. Pick one in the gallery at the bottom (it scrolls sideways: wheel or drag), or press **+ New**. The middle goes from the composition to the live preview; the _Preview / Composition_ switch goes back.
2. Set it up on the right and watch the big preview: **1x1** (one picture), **2x2** (four cells, each its own way) or
   **Wall** (across your screens). It runs with the transport paused, and reacts only to
   what the Input beside the timeline lets it hear: a music file while it plays, a BPM, device or tab all the time. **Full** fills the screen.
3. **Send to Scenes** (left): to the source lists only, or straight into picked cells, every cell, the whole wall (one
   picture over all screens, as a video matrix group) or one of your folders.

Until it's sent it's a _Draft_, seen only here. Changing one that is in Scenes makes an _Edited_ copy: the scenes play it
as you sent it until you press **Update in Scenes** (or **Save as a new one**, or **Undo the changes**).
In Scenes, sent ones are in a cell's source picker, and the **Live sources** section (Global group) edits them in place:
there a change shows in the cells at once.

- _Ready-made_ sets a whole look to start from: white ridges, neon map, plucked strings, sunset grid, lava blobs,
  liquid metal, acid voxels, neon city, ASCII blobs, contour survey, globe to city, two tours, radar map, hi-fi survey, tape survey, volcano slices, ASCII islands,
  paper coast, fly-over, descent, night glider, war room, Montreal by night, site finder, Toronto on tape, maps and data panels.
- _Style_ **Lines**: ridges, contour map, warp, strings (plucked by the beats), moiré, tunnel, landscape, loops.
  **3D**: blobs, a liquid ball, voxel blobs, a voxel city whose blocks rise with the sound, a cube field, twist,
  gyroid. **Auto** changes on beats, as for the ASCII patterns. _Amount_ is how far they bend, move and rise;
  _Density_ how many or how fine; _Thickness_ the lines'; _Edges_ outlines on 3D shapes, past half way instead of
  their faces; _Glow_ the light round them.
- _Style_ **Pixels**: trails (dots leaving red, white and blue ghosts), barcode, sprites, halftone, mosaic, LED wall.
  **Vectors**: circuit (mirrored neon outlines), rings, network, weave, shape poster, polygon tunnel, vector field.
  _Mirror_ folds the picture in 2, 4 or 6; any line, 3D or vector shape can be folded too.
- _Style_ **Biology**: things that grow, under a microscope or in a dish. Nothing is a real sample.
  - _Specimen_: **Dividing bacteria** (one becomes about a hundred, then the view dives into one of them and it starts over), **Cell
    division** (nucleus, chromosomes, spindle, two cells), swimming bacteria, blood cells; **Petri dish** (colonies spread, then
    the view goes on to a new dish), branching mould; plant cells with green grains going round, a slice of a stem, leaf
    pores that open, leaf veins, diatoms, pollen. **Auto** changes between them on beats.
  - _Microscope_: **Glow** (lit outlines on black), **Electron** (relief like an electron microscope's; the colours tint it),
    **Stained** (ink on a slide: pick a light Background) or **Lines**. Any specimen can have any of them.
  - _What the sound does_: _Grows on_, _Swells on_, _Stirs on_ and _Lights on_ each follow the beats or the hits of bass, mid
    or high, or nothing. _Step beats_: how many beats a generation takes. _Strength_: how strongly they react.
  - _Readouts_: a **Scale** bar with the magnification, or **Full**: frames that follow single cells as well.
- _Style_ **Angels**: biblically accurate ones. **Throne**: three feathered wheels lined with eyes, turning about one big eye.
  **Reach**: limbs lined with eyes, spikes down both sides, closing on a far bigger eye from outside the picture.
  **Feather iris**: rings of feathers and eyes, closed like a pupil over the eye behind. **Under the land**: a map whose
  hills are eyes and wings. **Strands**: bare shafts with loose hairs, an eye at the end of each.
  - _What the sound does_: _Strikes on_ throws the wheels out past the picture, the outer first, then the middle, then the
    inner (_Stagger_: how far apart), and they snap back tight while every eye opens wide and turns to you. _Turns on_ turns
    the wheels a notch, _Looks on_ makes the eyes jump to look somewhere else, _Tenses with_ opens them further and shivers the
    feathers the louder it is. Each follows the beats or bass, mid or high, or nothing. _Strength_: how far they're thrown.
  - _Strike_ (Throne): what a strike does. **Burst** is the one above. **Clench**: the wheels slam shut round the eye, every
    eye closed, then spring open. **Lunge**: the eye comes at you. **Tumble**: each wheel is flung right over. **Halo**: they
    lock flat, facing you, and hold still. **Slash**: they turn on edge and sweep across like blades. **Bristle**: the feathers
    shoot out as spines. **Judder**: out in three jerks. **Another each hit** plays all of them in a shuffled order.
  - _Rings rest_ (Throne): the angles the wheels stand at between strikes. **Always the same**, **Its own** (each source or
    cell another) or **New after each strike** (every strike leaves them at new angles).
  - In **Reach** a strike makes the limbs lash in at the eye and tear it open, then recoil; a turn swings them over to the
    other side. _Density_ is how many limbs, _Amount_ how long their spikes, _Thickness_ how broad they are.
  - The other three: a strike bursts the **Feather iris** open, throws the wings open in **Under the land** and whips the
    **Strands** straight; a turn twists the rings, wakes three buried eyes, or swings the strands over.
  - The Feather iris can also grow over a whole wall (**Grows as**): eyes of different sizes on some of the monitors,
    joined by feathers that run on behind the bezels. **Plait**, **Plumage** (feathers everywhere), **One body** (one
    huge eye and its limbs) or **Threads**. It fits any wall set up in Scenes; send it to Whole wall. Reroll
    grows another. A low hit opens the eyes from the heart of the wall outwards and pulls the ropes taut, a mid one
    twists them, a high one makes the eyes jump.
  - _Ink_: **Dither** (dots; _Grain_ is their size), **Etched** (lines that swell) or **Smooth**; _Finish_ still does Pixels
    and ASCII. _Density_ is how many eyes, _Amount_ how long the feathers, _Thickness_ how broad the wheels.
  - With no track, BPM or live input the wheels only turn and the eyes look about: nothing strikes.
- _Style_ **Statues**: scans of real sculptures, turning in the light: **Mary** (a mourning Penelope, with a halo), a **Shepherd**, an
  **Altar** with Anne, Mary and the child Jesus, **Eve**, **Satan** (the god Pan, with wings and horns), **All together**,
  **Jesus on the cross** (Tuscany, about 1300, on a glowing wireframe cross) and Michelangelo's **Pietà**. Two parts of
  a statue turn into blocks, wireframe, level lines or characters and wander over it, or jump on a hit; the blocks burst out on the bass.
  _Rotation_: how many seconds a turn takes. _Turning_: **Upright**, **Float** or **Tumble**. Satan's wings fold, open and stretch on the bass. _Stone_: white or black marble, bronze, plaster. _Detail_ is how much work it is: **Low** (4,000 triangles, the Pietà 14,000) for slow
  computers, up to **Full** (100,000); **Auto** goes by its size on the screen, and lower when _Quality_ Auto steps down. The scans are
  from [Three D Scans](https://threedscans.com); the cross and the Pietà are by Scan the World, CC BY-NC-SA 4.0: credit them, and use
  them only where nobody makes money (`statues/LICENSE.md`).
- _Style_ **Crucifix**: a flat, spooky one, made for a cross of screens. Put the cross's cells in one video matrix group and each screen
  shows its own part, whatever the gaps between them: the sign, the hands, the head, then down to the feet. In a cell by
  itself, or on another wall, it's one whole figure. _Design_: **Engraved** (an old woodcut, thorns and blood), **X-ray** (his skeleton,
  nails that glow), **Dithered moon** or **The eyes open**. Light flares on the bass, blood runs (nails burn, eyes tear open) on the mid,
  and the picture jerks on the high; pick others under _What the sound does_. _Amount_ is how much blood and how far the eyes open,
  _Density_ how fine the lines and dots are. Drawn after the same scan as Jesus on the cross: the same credit, and only where nobody makes money.
- _Style_ **Picture slices**: stills from a folder of yours, nearly all black. Each bass hit shows another slice of the picture's
  brightness (only the sky, only the stone, only the shadows), its edge crumbling into grain; mids fill in some windows, highs flash
  the thin outline; every few beats the next picture comes. _Pictures_ is a folder of the image library (**Add folder** loads
  one, Save with clips takes it along); without one it plays three drawn churches. _What the sound does_ says which hits do what,
  _Slices_ how wide and how restless, _Film_ has grain, clumps, a white flash and the **Flash limit**: no part of a screen flashes
  more than three times a second. _On a wall_ (cells in one video matrix group): a picture for each screen, one across all of
  them, or in turn. Photos with strong light work best. With nothing to hear one slice slides through each picture, and nothing flashes.
- _Style_ **Screens**: whole invented interfaces, drawn for the cell's size and moving on the beats: mission control (every band has something of its own there: the bass throws rings and takes the craft apart, the mids jump a lock about, the highs light the feed),
  code grid, node windows, CAD drafting, a control desk, a target finder, pop-up windows; **Auto** changes between them. **Tiled desktop** (not in Auto) is a small
  computer in black and white dots, up to 18 windows on one grid: the pointer goes from one to the next every few beats
  (_Change every_), and the one it's on grows and squeezes the others. _Amount_ is how far, and how hard the hits push,
  _Density_ how many windows, _Text size_ how big the dots; _Title_ is what the poster window says. More than one colour adds an accent.
  With _Scans_ on, some windows show scanned land from the air (its crests in the accent, a ring over it at each bass hit), the land surveyed from
  above, a specimen and mirrored code over noise. Over a video matrix group each screen then has windows and a pointer of its own under one menu bar,
  and every fourth change one land opens across all the screens.
  Three more after scan pictures (not in Auto either): **Scan field** flies over a land made of small scanned marks, its ridges in the
  second colour, and each bass hit sends a ring over the land. Every few beats (_Change every_) a sight with mirrored text or a set of windows comes
  up: they glitch open one after the other, at new places and sizes each time. _New terrain_ swaps the land for a completely different one every 4, 8 or
  16 beats, or a mix: cables, terraces, ridges, craters, dunes, blocks, spines. Over a video matrix group it is one land
  across all the screens, each window on one of them.
  **Index** is a column of running numbers wired to a barcode, a few rows a beat, beside plates of a specimen that go from the
  picture to its edges to the second colour. **Carapace** is a black, glossy creature over mirrored code: it clenches on the bass, its
  glints flare with the highs, and it takes another pose every few beats.
  **Index**, **Mission control**, **Control desk**, **Node windows** and **CAD drafting** have four or five layouts each: _New layout_ says how often
  their panes slide over and set themselves out another way (every 4, 8 or 16 beats, a mix, or never).
  _Title_ writes your own name on it, _Text size_ sets how big the lettering is, _Monitor_ makes it look like an old tube
  (curve, lines, colour fringe, 0 = clean). Nothing on them is real data. In the code grid, _Words_ takes your own words or
  phrases, with commas between them, and _Frequency_ is how much of the code and numbers they take the place of: 0 none, 100 nothing
  but your words.
- _Style_ **Maps**: invented land on a retro terminal, black and white unless you pick colours. _Map_: a contour survey
  (level lines, grid, section line, cursor), stacked slices turning round, height bands (with Finish ASCII, a map in
  characters), shaded relief in dots, or a fly-over low across a net laid on the land. _Land_: mountains, a volcano, islands
  or a coast (or a real place, or one with towns: below); **Reroll** makes another. _Zoom_ is how close, _Density_ how many lines or slices, _Amount_ how high the land
  stands. _Lettering_: **Full** has readouts, **Map** only names on the map itself, **Off** none. It follows the cell's size:
  everything from 480 px high, the name and a few big things from 200, below that just the name. _Title_ writes your own name
  on it.
  - _Movement_ also lists sequences: shots cut on the 1, all of the same land: **Descent**, **Enhance**, **War room**, **Night glider**,
    **Map table**, **Place to place** (below). _Shots_ makes them half or twice as long; _Zoom_ moves them all closer or further.
  - _Movement_ **On the beat**, with _How it moves_ (folded): _Moves_, every how many beats the map makes one; _Step_, how far it goes; _Snap_, how sudden (0 flows
    from beat to beat); _Jolt_, closer for a moment; _Turn_, for the slices; _Bass lift_ raises the land and thickens the
    lines; _Drift_, slow movement between the beats (0: only the beat moves it); _Scan_, the light that runs over the land
    after a move, up it, out from the cursor or across; _Path_, straight on or from summit to summit.
  - _Cursor and readouts_ (folded): where the cursor goes (searching, on summits, in the middle) and how often, a _Trail_ of
    where it was, and _Readouts_: **Frame** round the map, or **Panels** over it. Each panel (title, reading, section,
    summits, sound, scale) has a place: one of eight at the edges, or **Follow the cursor**, **Keep clear of it** (the side
    furthest from it) or **Roam** (another place each time the cursor goes on). _React_ is how much they flash, swell and
    scramble with the beat. _Bass lift_ and _Scan_ work in a survey and a journey too. In a sequence each shot has panels of its own unless _Readouts_ is on **Panels**.
  - What the sequences take from film and TV (the idea, not the pictures): Descent, the wireframe landing in _Alien_ and the
    flight down to the surface in _Prometheus_; Enhance, the stepped photo search in _Blade Runner_; War room, the big board
    of _WarGames_; Night glider, the glider's display in _Escape from New York_ and the trench briefing in _Star Wars_; Map
    table, the turning model of the park in _Westworld_ and the light table in _Oblivion_; Place to place, the title map of _Game of
    Thrones_.
  - _Movement_ **Survey** moves the camera in eight steps on the beats (_Step beats_), over
    and over: **find** a sector along x, then y; **grid**: lines are drawn over it, squares light one after the other and
    one is picked; **zoom** in, in jumps, as big pixels (_Pixelate_ says how big); **focus**: they shrink until it is sharp;
    **read**: the square's parts light up and windows open with its sections, slopes and heights; **turn** and **track**
    round and along; **back** out to the next. The numbers of the square under the cursor drive the displays round the
    map: _Displays_ **Hi-fi** (lit segments, a spectrum of the heights, level meters, a compass), **Tape** (reels, a counter,
    needles, a waveform) or a **Mix**. _Cells show_ **Both** (map and data), only **Data** (other displays in each cell), or a **Mix** of
    such cells. _Strobe_ is how long things flicker as they come on, _Glow_ the light round them. With no track or BPM the
    steps still come at 120 a minute, but the camera goes evenly and nothing pulses.
- **Real places** (Maps, _Land_): Montreal (the island, Mount Royal, Old Montreal), Toronto (the city, downtown, the Don
  Valley, Scarborough Bluffs), and more of Quebec (Quebec City, Charlevoix, Saguenay, Tremblant, Orford, the Chic-Chocs,
  Percé, Manicouagan) and Ontario (Ottawa, Niagara, Hamilton, Blue Mountains, Sudbury, Thunder Bay). They come with the
  app: true heights, water, streets (_Streets_), metro lines, and the names of neighbourhoods, stations and summits. The
  survey goes from one to the next, and the displays show the roads, buildings, water and tallest building in the
  square, with its latitude and longitude. **By coordinates…** takes any other spot (_Position_, _Width_): its heights
  are downloaded once, then kept in the browser and by Save with clips. Data: Terrain Tiles, Overture Maps, ©
  OpenStreetMap contributors (`places/LICENSE.md` says how to credit them).
- **Any city or place…** (Maps, _Land_): type a city, a town or a part of one (_Montreal_; _London, Ontario_; _Mile End,
  Montreal_) and get its map: every street with its name, water, trains, neighbourhoods and heights. It's downloaded once
  (20–80 MB for a city), then kept in the browser, offline, and by Save with clips (some 3–10 MB). **Zoom in on targets**
  goes to neighbourhoods picked for it, where the streets are densest near the middle, down to their streets. Names are
  looked up in a list in the app; only map tiles are asked for. When you show or publish it, credit © OpenStreetMap contributors, Overture Maps Foundation.
- **A list of places** (Maps, _Land_: Any city, place or list…, _List_): type or paste them, one a line, or open a file. A
  line is a town or a part of one (_Mile End, Montreal_), a name with its latitude and longitude, a Google Maps link, or
  _name | address_. Files: .txt, .csv / .tsv (columns called name, latitude, longitude, address, city…), .kml / .kmz (Google
  My Maps), .geojson, .gpx. Zoom in on targets, Survey, Journey and City rises go to one after the other, _As listed_ or
  _Mixed_. Places too far apart for one map get maps of their own, downloaded ahead. Lines that aren't found are marked;
  **Look up online** sends those, and only those, to Photon (photon.komoot.io, OpenStreetMap), for street addresses and
  venues. Up to 300 places, 40 maps.
- **Callouts** (Maps, _Movement_ Survey): places marked on the map with their name, height and coordinates (tick what
  they show). **Sequence**: they flicker on and off one after the other. **Narrow down**: several come up (_How many_, 2
  to 9), all but one flicker away, and the map zooms in on the one that is left. On the sound, each by beats, bass, mid or
  high hits: _Next one_, _Flicker_, _Scramble_ (their letters and numbers) and _Grow_. With Narrow down, _Next one_ makes
  the hits run the whole survey: one callout a hit, then a hit that leaves one, a hit that zooms in, a hit that opens
  its data. The ready-made **Site finder** does that on the beats. Each is one or two short lines of small type; small cells show less.
- **Journey** (Maps, _Movement_): ten steps from a turning globe to a wireframe city: the globe slows down over a region,
  locks on and dives at it; the map there is scanned, several sites come up, one is left; the camera goes closer, out of
  big pixels; that piece of the map tips over into a model whose buildings come up, and circles it. A real place's model
  has its own streets, heights and water; the buildings are made up, as many and as tall as the counts there say. Where
  nobody lives it is the ground alone.
- **Invented places with towns** (Maps, _Land_): Harbour city, River delta and Mountain towns have rivers, roads, streets,
  a metro, buildings and names, on an invented world of their own. **Tour: Real places** and **Tour: Invented places** go
  somewhere else with each journey or survey (a drifting map every 32 beats).
- **City rises** (Maps, _Movement_, or _Style_: **Wireframe city**): a wireframe as a live source of its own. The map from
  above tips over, main roads, streets and train lines draw themselves, the buildings stand up, and cars and trains run
  while the view circles it; then the next place. _Rises from_: its map, or nothing. _Ground_: contours or a net.
  _Traffic_: how much (a Journey's city has it too). Land without towns gets an invented one. Round downtown Montreal
  the buildings are the real ones, as simple blocks (Land: **Downtown Montreal**, and near there in the other Montreal
  places): footprints from Overture Maps, 7 in 10 of the heights estimated from the buildings beside them (shown as ~).
- **Endless scroll** (Maps, _Movement_): the land goes by to the right, left, up or down (_Goes_, _Pace_) without end;
  what stands out on it is locked on to as it comes into view, followed, and let go at the other side. It goes by at an even
  pace: only what Sound triggers set off follows the beat. With _Map_ on
  Fly-over it is a flight over hills. A real place ends, so its map goes to and fro.
- **Terrain pulse** (Contour survey): every bass hit sends a band of light up the land, from the shore to the summits, and swells its level lines
  for a moment. The map's own movement stays even.
- **Targeting** (Endless scroll, _Shows_; the ready-made **Endless map**): the map fills the picture, with aircraft, boats,
  towns, roads and military bases on it (_On the map_: how many of each on the whole land).
  _Corner windows_ glitch or fade in at the corners, each with a line to what it picked out, a turning wireframe of it and
  its numbers. _Frequency_: low, mostly one at a time, sometimes two; high, all four. _Stays_: from and to how many
  seconds. _Aims at_: everything, summits and towns, or vehicles and bases.
  _War_: 2–8 colours, each with its own aircraft, boats and bases, that fire missiles at each other on the beats or a
  band's hits; what is hit drops out, and comes back after a few beats (or isn't put out). A missile steers for its target
  as that moves; its trail stays on the map where it flew, and fades over _Trail fades_ seconds.
  _Nukes_: how often bombers drop one as they pass over land, on an enemy base or a town if there is one below. Where it
  hits there's a crater instead of what was there, for _Craters stay_ seconds.
- **Zoom in on targets** (Maps, _Movement_; the ready-made **Zoom-in map**): a wide map seen from high up, twice as wide as
  the other invented ones. Small callouts come up on it, brackets go from one to the next and lock on to one, and the view
  zooms in on it, where the ground is called out: tops, the lowest and the steepest place, heights. Then back out, to the
  next. The zooms are quick (_Zoom transitions_): the
  target comes to the middle, the view goes in on it, the picture breaks up on the way and gathers again. Each is made of
  parts that combine: _Moves_ (zoom, snap, overshoot, punches, whip pan, cut, a triple zoom with short stops), _Breaks up_
  (film grain, big pixels, TV static, smear), _From_ (everywhere at once, from a side, the middle, the edges, in tiles),
  _Focus_ (slips after, pulls into focus, hunts, at every move), _Light_ (an aperture that shuts and opens again on the spot,
  a shutter, a light leak) and _Scan_ (a line or frame, a radar sweep, interlaced strips, a scanner's band, a crosshair).
  _Each zoom_: the same one, another of the 28 ready-made ones, or any parts. _Speed_, _Break-up_, _Blur_, _Shake_: how much.
  _Settings_: the focal length, f-stop, shutter and ISO along the top.
  _Zoom beats_: how long one place takes (8 to 64 beats; 120 a minute without a track or BPM). _Closer_: 3 to 12 times.
  _Zoom_: how far off it starts. It keeps an even tempo, never in time with single beats. Contours, height bands and relief;
  Slices and Fly-over show contours.
- **Scan** and **Turn** (Zoom in on targets): before each target the wide view goes once round over the land, as far out as Scan
  says (turn Zoom up a little, so there is land left to go over); while it is close it turns round the target, up to once round,
  always seen from straight above. Both are at 0 to begin with.
- **Callouts** On / Off (City rises, Endless scroll, Zoom in on targets, Journey): the labels on buildings, trains, tracked places and the
  globe.
- **Linked to** (Maps): a map and a wireframe, or two maps, on the same land and the same spot. A linked wireframe starts
  to rise once its map has picked a place and circles it until the next; linked surveys keep in step. _Add a linked
  wireframe_ / _map_ makes the partner. Put them in cells side by side.
- **Transition** (Maps): how one picture takes over from the next, in a journey, on a tour and when _Map_ is on Auto:
  pixels, a scan line, squares, a radar circle, strips, a torn signal, or a mix.
- **Radar ping** (Maps, Survey and Journey): rings going out from the place it is looking for; what is marked on the map
  blips as one passes. On the beats, or sent by hits (_Sound triggers_).
- **Sound triggers** (Maps, _Movement_ Survey): what each hit sets off: _Zoom in_, _Move_, _Turn_, _Pixelate_, _Strobe_ (a run of squares), _Pick square_ (the displays read it), _Open data_ (a window with a chart), _Radar ping_, _Buildings_ (a journey's jump up). Each follows the beats, or the
  bass, mid or high hits of the track or, in the preview, of a live input. _Strength_ is how far they go. Without sound
  they play a plain pattern on the beats of a BPM; with no sound at all only _Pick square_, _Open data_, _Radar ping_ and the
  callouts' _Next one_ go on.
- _Finish_ (Lines, 3D and Maps): **Plain**, or drawn coarse as **Pixels** or **ASCII** (_Rows_ says how many down a cell).
- _Colours_, for all four styles: one colour, two, or a palette (fire, ice, acid, neon, sunset, rainbow, metal).
  _Coloured by_ picks what decides the place on it (the shape, its brightness, top to bottom, left to right),
  _Drift_ moves the colours along, and _Background_ is the colour behind.
- ASCII's _Pattern_: 25 of them, from noise, tear, VHS, datamosh, pixel sort and bytes to the line patterns (wireframe,
  line bundles, contours, stretch, dust, collage), drawn with `| - / \` where their lines run. **Auto** picks a
  new one every few beats (_Auto change_). _Layer B_ mixes in a second pattern (lighten, add, difference, XOR,
  multiply, cut out).
- _Glitch_ tears rows sideways after each beat; _Hits_ flash moments of high contrast (invert, threshold,
  blackout, a white flash, corruption, a freeze) for a fraction of a second on some beats.
- _Highlights_: only small patches, just after a beat, go bright by default; everything else stays at the _Base
  level_. _Solid highs_ fills the brightest characters so they read as white.
- _Characters_ and _Rows_ (characters down a cell) set how the ASCII looks.
- _Scene changes_: what happens when a live source goes on to something else by itself. **Your Transitions** plays one
  of the effects picked under _Transitions_ (Scenes view) over each change: VHS glitch, Static storm, Pixel sort, a
  blend… for as long as _Blend_ says there, but never longer than half the time to the next change. _Random transition_
  can stay off. Changes are: another pattern, shape, map or screen picked by **Auto**; the shots of a sequence; the next
  place of a tour; a Journey's globe, map and city; a wireframe's next place, and its map turning into the city; a
  Survey's next area and its zoom in; a screen's next view, layout or window (not CAD drafting); Barcode and Shape tiles
  laying themselves out anew. Anything else set to one pattern or shape never changes, and the panel says so. The old
  picture holds still while it goes. Transition clips and Mosh don't take part. Maps can also keep their own
  _Transition_ (**Its own**, as before) or **Cut**.
- _At the loop_: what happens where a Clip starts again, with **Seamless loop** on. **Fit** times its movement to end where
  it began: turns, waves and flows make whole rounds, a Survey, Journey, Wireframe city or Zoom in a whole number of
  cycles. **Transition** covers the jump with the _Loop effect_ picked under it, for as long as _Loop blend_: for what never
  comes back, such as an endless scroll, Screens, Biology, Angels and Statues. **Cut** just starts again. **Auto** is Fit where that's
  possible without rushing it, else Transition.
- _Cells_: how cells playing the same live source differ. **Same**: all alike. **Offset**: each cell at its own
  moment, with its own hits and its auto changes on a different beat. **Own** (the default): each also picks its
  own patterns and noise. Every cell still hits on the beat. Cells filled with _Start_: **Synced** all show one and the
  same picture instead, whatever is set here: it is drawn once a frame and copied into the others, as with **Same**, so a
  full grid costs about as much as one cell.
- **In the Library** each one you sent from the Live view is a file, in a folder called _Live sources_ (beside Generated
  and Loops), with a picture. Drag one, or the whole folder, onto cells; ☆ it; click it to change it in the Live view; ✕
  deletes it (Ctrl+Z brings it back). In the Library view, _Live_ lists only them in All files, _Details_ plays the picked
  one and has its name, and they drag into your folders, several at a time.
- _Folder_ puts it in one of your folders next to clips (or drag it there in the Library view). Swaps and playlists then pick it like a clip, so one folder can mix clips and live sources; as a clip it
  lasts 30 s in a playlist, and transitions, blends and matrix groups work on it as on any clip.

They react to the track's analysis (bass, mid, high and the beats), or to a BPM as the input; with neither nothing
pulses: movement goes on evenly, and only what changes from time to time (another pattern, a survey's steps, _Glitch_, _Hits_
and _Highlights_, the first two not on maps) keeps to a steady 120 BPM. Set the Input to a BPM to see how one reacts without music. In a grid full of plain line or 3D shapes the preview works them out a little smaller to stay
smooth, and smaller still when Quality Auto steps down; the render draws every pixel. Nothing is decoded, so a live cell costs the graphics card no video decoding, and the render
draws exactly what the preview shows. Filters, the Look, the Frame and video matrix groups work on them as on
clips.

### 16:9 → 4:3 mode

For 4:3 monitors fed by devices that only send 16:9: each clip's centre 4:3 is cropped and stretched across the
full 16:9 frame. A live source is drawn in 4:3 and stretched the same way, so nothing of it is cut off. It looks too wide on a 16:9 screen and right on a 4:3 monitor that squeezes the signal. Turn it
on for the whole composition, or per cell; **4:3 mode** on the play bar switches it on or off for everything at once
(every scene, those with a grid of their own too, every cell, and a live source or camera that goes out by itself). It's
dashed while only some of it is on. A picture over several monitors (a video matrix group) follows it too: on, it is made in
the shape of the wall's 4:3 screens; off, as if they showed the 16:9 signal unsqueezed (on a wall of 16:9 screens there is
nothing to change). Projects saved before groups did this open as they looked, made for 4:3, so the button may be lit or
dashed when they open. The countdown's digits keep their own _4:3_ setting, and borders always fit the wall's screens.

### Saving

The app opens with a window over it: **Continue** (or `Enter`) goes on with the last project, **Create** starts a new
one (without a name it's _VideoArrayProject_), _Open a save…_ takes a `.zip` or `.json`, and **Recent** lists the
projects before (a double-click opens one). Its ✕ starts a new project too. Nothing is lost by any of them: the
project that was there goes to Recent, whole, in this browser (the latest 50; clearing the browser's data clears
them). A recent project opens as you left it even if its `.zip` has moved or Chrome isn't allowed to read it; only
its clips are missing then, and the line under _File_ says so. **File › Recent…** brings the window back. For a show
that must come up by itself, open `index.html#continue`: no window.

The composition is kept in the browser between visits. The **File** menu
(_New_, _Open_, _Recent…_, _Save_, _Save with clips_), _Undo_ and _Redo_ (the loop arrows) and _Diagnostic_ are at the left of the top bar in every view, with the time now under them. Point at _Diagnostic_ for how the computer copes; click it for a window you can drag anywhere, with the flame graph (also what a microphone, line in or tab heard while it recorded: how loud, and which hits) and Export. To move the composition to another browser or
computer, or keep a copy:

- **Save with clips** writes one `.zip` with everything: the project, every clip and picture in the library (the
  ones made in the app too), your folders, the soundtrack, the wall photo, the proxies, your presets and saved
  walls. On the other computer use _Open_, or drop the zip on the page. Nothing is unpacked: the clips
  play from inside the zip, so keep it where it is; it is remembered like a folder. It's as big as your clips
  together (over 4 GB needs a drive that isn't FAT32).
- **Save** (`Ctrl+S`) writes only a small `.json`. Cells refer to clips by their path inside the folder you
  added (`Holiday/day 1/a.mp4`), so adding the same folders again reconnects them; after opening one, the line
  under _File_ names the folders still to add. Cells whose clips aren't loaded show hatched.

Opening either replaces the composition (which goes to Recent) and adds to the clips already loaded. Preview
settings and the theme belong to each computer and aren't saved.

Folders added with _Add folder_ or dropped on the page are **remembered** in this browser: next time they're read
again by themselves. When Chrome wants your say-so first, a line under the Library names them with
**↻ Reconnect** (one click, then Chrome asks once) and _Forget_. Removing a folder forgets it. If Chrome refuses
its folder picker for a page opened from a file, _Add folder_ falls back to the classic one, whose folders can't
be remembered.

### Handy extras

- **Copy, paste, swap cells:** _Copy_ / _Paste_ under Cell (or `Ctrl+C` / `Ctrl+V`) copy a cell's clip and every
  setting onto the selected cells; drag one cell onto another to swap them.
- **Monitor view** (**▭ Monitor** under the preview, or `M`): each cell shown as its 4:3 monitor will show it, the
  16:9 signal squeezed back between black bands, so 4:3 mode can be judged without the monitors. Preview only:
  renders are unchanged.
- **A range, and stills:** `I` and `O` (or click the ruler, then the keys) mark part of the render; with
  _Range_ ticked under Export, renders make only that part, exactly the frames the whole render would have
  there (Mosh and loops included). _Save still_ (or `S`) saves the frame at the playhead as a full-size PNG.
- **Presets** (left panel): save the Look, Frame, Transitions and Mosh settings (tick which) under a name and
  apply them to any project later. They're kept in this browser, not in the project; _Update_ overwrites one
  with the current settings.

### The ffmpeg helper (one-click ProRes, FFV1, DNxHR, H.264)

Browsers can't write these formats, so a small helper on your computer does it with
[ffmpeg](https://ffmpeg.org):

1. Install ffmpeg once. **Windows:** `winget install ffmpeg` in a terminal, or download a build and put
   `ffmpeg.exe` in the VideoArray folder. **Mac:** `brew install ffmpeg`.
2. **Windows:** double-click `start-ffmpeg-helper.bat`. **Mac:** double-click `start-ffmpeg-helper.command`
   (Linux: `python3 tools/ffmpeg-helper.py`). A window opens; keep it open while you render. It shows
   ffmpeg's progress.
3. In the Export panel pick **ffmpeg helper**: it says _Helper ready_ once it finds the helper. Pick the
   format under _Make_ and click _Render with ffmpeg_. The file is saved in `Videos\VideoArray` (Mac:
   `Movies/VideoArray`); the panel shows the folder. Cancelling stops ffmpeg and deletes the unfinished file.

The helper also makes proxies of clips Chrome can't play (see Proxies above): the page sends it the clip, it
writes a temporary copy, runs ffmpeg, and the page takes the proxy back; both temporary files are then deleted.
That needs room for a copy of the clip in the temporary folder.

Each frame goes from the page to the helper as raw pixels and straight into ffmpeg, so the result is exactly the
rendered frames (FFV1 matches the PNG export bit for bit). The helper listens on this computer only
(`localhost:47800`), answers only the VideoArray page, never runs a command it is sent (the page names one of its
own formats), and only writes into its output folder. To save somewhere else, start it with
`start-ffmpeg-helper.bat -OutDir D:\Renders` (Mac/Linux: `--out ~/Renders`).

## How it works

```
index.html            markup + the ordered <script> tags (plain scripts, one shared scope: works from file://)
css/videoarray.css    all styles
js/picks.js           Picks: Ctrl / Shift + click picks several rows, the same in every list
js/store.js           Saved (settings) and BrowserStore (files and records) this browser keeps between visits
js/core.js            helpers, seeded random, Bus (events), Project (the composition, undo), Media (loaded clips)
js/recents.js         RecentStore, Recents: the projects before this one, kept in the browser (the launch window's list)
js/schedule.js        Schedule.at(cell, time): which clips a cell shows (two while blending), and how far in;
                      the seeded random swap timelines; BLEND_MODES
js/composite.js       Layout (grid geometry), Compositor (draws a frame: fit modes, 4:3 mode, filters, blends)
js/effects.js         FILTERS, BORDERS, Effects: grain, dust, scanlines, VHS, vignette, border, camera text
js/pixelreader.js     PixelReader: small pictures read back from the graphics card without waiting, for the preview
js/transitions.js     TRANSITIONS, PIXEL_SORT, Transitions: the generated TV and glitch transitions
js/edge.js            WallEdge: the line of light round the wall's screens (Overlays)
js/bulge.js           Bulge: cells bent like the glass of an old monitor
js/combined.js        Combined: the preview's effects in one pass on the graphics card (on trial)
js/mosh.js            MOSH_EVENTS, TRAIL_BLENDS, Mosh: trails, freeze, stutter, rewind, smear, block bleed
js/scenes.js          SCENE_KEYS, SCENE_TRANSITIONS, Scenes: saved setups, the sequence (layers, random takeovers),
                      scene changes
js/masks.js           Masks: the sequence's mask bars: black that opens screen by screen, evenly or on the sound
js/wall.js            Wall: the screens on the wall photo, straightening, saved walls, Wall view
js/walldetect.js      Wall.detect: finding the screens in the photo and squaring it up
js/matrix.js          MATRIX_GROUPS, Matrix: video matrix groups (one picture cropped to each member's screen)
js/images.js          Images: the logos & images library
js/logos.js           Logos: logo placement and timing, image cells
js/generators.js      GEN_PATTERNS, Generators: live sources (a cell source drawn with WebGL), and their ASCII patterns
js/newyear.js         NewYear: what follows the countdown's midnight (to black, the year strobing, fireworks)
js/midnightgrid.js    MidnightGrid: the code grid over every screen just before that, and the black after it
js/eventname.js       EventName: the event's name over three screens in a row, two lines of a word each
js/borders.js         Borders: when the borders (Gothic edge, Outline) come and go, one at a time
js/gothic.js          Gothic: the Gothic edge round the screens (stone, limbs, red signs)
js/genshapes.js       GEN_STYLES, GEN_PALETTES, GEN_LOOKS, GenShapes: their lines, 3D shapes, colours and ready-made looks
js/flame.js           Flame: a few seconds recorded piece by piece, for the flame graph (panels/flame.js)
js/diagnostics.js     Diagnostics: speeds, shader times and what went wrong, for Diagnostics and its export
js/genart.js          GEN_DOTS, GEN_VECTORS, GEN_MIRRORS, GenArt: their pixel and vector shapes
js/genbio.js          GEN_BIO, GEN_SCOPES, GenBio: their biology: colonies, dishes, branches, the sound, the readouts
js/genbioshaders.js   (its shaders, one per specimen, and the microscopes)
js/genangels.js       GEN_ANGELS, GenAngels: their angels: how they strike, turn and look on the sound
js/genweave.js        GEN_WEAVES, GenWeave: the Feather iris grown over a whole wall, and its shaders
js/genangelshaders.js (its shaders: eyes, feathers, the Throne, Reach, Feather iris, Under the land, Strands, dither and engraving)
js/statues.js         STATUES, Statues: the scanned statues (statues/<id>.js, by tools/statues/pack.py), their wires and blocks
js/genstatues.js      GEN_STATUES, GenStatues: the live sources' statues: how they turn and break up, how much detail
js/genstatueshaders.js (its shaders: marble, blocks, wires, level lines, glow)
js/gencrucifix.js     GEN_CRUCIFIXES, GenCrucifix: the flat crucifix: which screen shows which part, his bones, the sound
js/gencrucifixshaders.js (its shaders: Engraved, X-ray, Dithered moon, The eyes open)
js/genslices.js       GenSlices: the Picture slices style: what the sound does, the flash limit, its shader
js/ahead.js           Ahead: what live sources about to come on need, made a little a frame before they do
js/gensliceprep.js    slicePrep: a picture's brightness, outline and windows, worked out once (in a worker)
js/genslicepictures.js SLICE_PICTURES, SlicePictures: the three drawn churches it plays without a folder
js/genscreens.js      GEN_DESKS, GenScreens, DeskPen: their invented interfaces, drawn in 2D, and the old monitor
js/genscans.js        GenScans: Scan field, Index and Carapace: the camera, the displays, the numbers, the limbs
js/genscanshaders.js  (their shaders: the marks, the plates, the limbs, the code behind them)
js/gentilescans.js    the Tiled desktop's scan windows (Scans): land from the air and from above, a specimen, a signal
js/gentiles.js        TileBits, GenTiles: the Tiled desktop: its dots, how the windows share the grid, what's in each
js/genmaps.js         GEN_MAPS, GEN_LANDS, GEN_LETTERING, GenMaps: their maps: the land, the views of it, the lettering
js/places.js          PLACES, Places, PlaceStore: real places for the maps (packed in places/, by tools/places/pack.py)
js/tiles.js           MapTiles: reads Overture Maps' vector tiles from their server
js/placelists.js      PlaceLists: lists of places from files or typed lines, the maps they need and their order
js/cities.js          Cities: finds a place by its name (places/cities.js, by tools/places/cities.py); reads KML files
js/citymap.js         CityMap: the map of any place typed in: downloaded, kept, its areas picked, its streets close up
js/coastline.js       COASTLINE: the world's coasts for the globe (Natural Earth, public domain; tools/places/coastline.js)
js/genglobe.js        GenGlobe: the maps' globe, the Earth or an invented world
js/geninvent.js       GEN_COUNTRIES, GenInvent: invented places with towns, roads, streets, buildings and names
js/gencity.js         GenCity: a piece of a map as a wireframe model with buildings
js/genradar.js        GEN_RADARS, GenRadar: the maps' radar ping
js/gentraffic.js      GenTraffic: the wireframe's roads and train lines, its cars and trains, streets for a new town
js/genwire.js         GEN_STARTS, GEN_GROUNDS, GenWire: the wireframe city as a source of its own
js/genscroll.js       GEN_WAYS, GenScroll: the endless scroll and what it tracks
js/genseek.js         SEEK_DEFAULTS, GenSeek: the zoom-in map: its camera, target finder and callouts
js/genscan.js         CAM_SCANS, GenScan: the scans of its transitions
js/genlens.js         CAM_MOVES … CAM_SHOTS, GenLens: its transitions: moves, break-ups, focus, light
js/genfield.js        GenField: Targeting on an endless scroll: towns, roads, bases, boats, aircraft
js/gencraft.js        GenCraft: their symbols and wireframe models
js/gentargets.js      GenTargets: the windows at the corners
js/genwar.js          GenWar: colours firing missiles at each other
js/gennukes.js        GenNukes: bombers' nukes, their clouds and craters
js/panels/field.js    the panel rows for those
js/panels/lens.js     the panel rows for the zoom-in map's transitions
js/panels/fpsdetails.js  what hovering the FPS box shows
js/genlink.js         GenLink: live sources that share a place and the spot picked in it
js/genloop.js         GEN_AT_LOOP, GenLoop: live sources at the loop point of a Clip, and in a long Show
js/gencopies.js       GenCopies: Synced live sources (and Cells: Same), drawn once a frame and copied to every cell
js/genscenes.js       GEN_SCENES, GenScenes: their scene changes played with the project's Transitions
js/genjourney.js      GEN_TOURS, GEN_CHANGES, GenChange, GenTour, GenJourney: globe to city, tours, map transitions
js/genshow.js         GEN_PLAYS, GEN_DISPLAYS, GEN_SCREENS, GenShow, ShowPen: the maps' survey: camera moves, focus pulls, displays
js/gencalls.js        GEN_CALLS, GEN_CALL_WORDS, GenCalls: the survey's callouts: places marked, hunts that narrow down to one
js/mapmotion.js       MAP_DEFAULTS, MAP_SEQUENCES, MapMotion: how they move on the beat, the sequences of shots, the cursor
js/mappanels.js       MapPanels: their readouts as panels, at a place or moving
js/cameras.js         Cameras: live camera inputs, their 2×2 split, devices, and drawing them in cells
js/camerafx.js        CAMERA_FILTERS, CAMERA_EFFECTS, CameraFx: cameras' filters and effects, and the sound's part in them
js/facetricks.js      FaceFocus, FaceTricks: zooming in on faces, a face a screen, 2027 glasses, what hand signs set off
js/tracking.js        Tracking: faces and hand signs on cameras: its files, when to look, drawing the marks
js/trackworker.js     its background thread: finds faces, hands and bodies (MediaPipe)
js/cameradelay.js     CameraMemory: the last seconds of a camera, compressed, to show it late
js/faceclips.js       FaceClips: clips of the faces tracking finds, saved in the library
js/gestures.js        hand signs read from hand and body points (from Face Sync)
js/testtracks.js      TEST_TRACKS, TestTracks: five tracks to test the sound with, made in the app
js/sound.js           Sound: the track and live input, analysis (bands, beats, BPM), reactions, audio export
js/livethumbs.js      LiveThumbs: the little pictures of live sources in the Library's list
js/media.js           Library: adding files and folders, reading each clip (length, size, codec), removing them
js/clipwriter.js      ClipWriter: drawn pictures → an MP4 (test cards, loops, formatted and face clips)
js/generate.js        CARDS, GeneratedStore, Generator: test cards made in the app
js/formatting.js      Formatter: new clips of picked files, on a black background, made 16:9
js/drive.js           Drive: a shared Google Drive folder into the library, with the user's API key
js/proxymaker.js      ProxyStore (proxies kept in IndexedDB), ProxyMaker (makes proxies after clips are added)
js/decks.js           VideoDeck (a <video>), FrameDeck (decoding on the processor), CellPlayer (up to four decks
                      per cell)
js/preview.js         Clock, Preview (canvas, overlay, frame loop, Preview settings)
js/program.js         Program: what goes out, to a file and to other monitors
js/secondscreen.js    SecondScreen: what goes out, full screen on other monitors
js/bundle.js          ZipWriter, ZipReader, Bundle: Save with clips (the project and its media in one zip), opening it
js/export.js          ClipReader (decoded frames per cell), Mp4Output, PngOutput (+ ffmpeg scripts),
                      Exporter (the frame-by-frame render loop)
js/batch.js           Batch: the variations of a batch render (Exporter.startBatch renders them)
js/helper.js          FfmpegHelper (talks to the helper), HelperOutput (the "ffmpeg helper" export)
js/ui.js              start-up of the panels, the shared form helpers, [i] popovers (Tip), theme and folding
                      (Chrome), drag and drop, keys
js/panels/*.js        views.js (the bar along the top), sequencer.js (the Sequencer view); one file per side-panel
                      section: library (+ generate: test cards; formatting; drive; loops; browser.js: the Library
                      view's file browser and your folders), images, wall (+ the wall editor), scenes, presets,
                      project, preview, composition (+ Fill), swaps (Transitions; + pixelsort: its settings),
                      logos, audio (Sound effects), mosh, look (+ Frame), live, cameras, countdown, newyear, eventname, borders, gothic and edge (Overlays), cell, export
                      (+ batch), shortcuts; and
                      transport.js, the bar under the preview (ruler, readouts, REC, full screen);
                      soundblock.js, the sound's block left of it (input, BPM, trigger lines)
js/boot.js            start-up (loads last)
vendor/mediabunny.js  Mediabunny (MPL-2.0): reading MP4/MOV and writing MP4 over WebCodecs
vendor/vt323.js       VT323 (OFL-1.1): the typeface the maps are lettered in
vendor/screenfonts.js JetBrains Mono, Chakra Petch, Saira Condensed (OFL-1.1): the typefaces of the screens
start-ffmpeg-helper.*  double-click launchers for the ffmpeg helper (.bat Windows, .command Mac)
make-proxies.bat      drag a folder onto it: 240p proxies in a "proxies" folder (tools/make-proxies.ps1)
make-playable-copies.bat  drag a folder onto it: H.264 copies of clips Chrome can't play (tools/make-playable.ps1)
tools/                ffmpeg-helper.ps1 (Windows) / .py (Mac, Linux), smoke test, render benchmark, vendor build
```

Every `js/` file starts with a comment saying what it's for, what it defines and how its parts fit together.
Each panel file has a `build…` function (makes its controls once) and a `refresh…` function (shows the project's
values in them; called on every change, so it never rebuilds a control you're typing in).

- **One schedule, one compositor.** What each cell shows is a pure function of time (`Schedule.at`), and both
  the preview and the export draw through `Compositor.cells` (the clips) and `Compositor.finish` (the Look and
  the Frame on top). Grain, dust and glitches come from a stored seed and the frame number. The preview plays
  the clips in real time; the export decodes the exact frame each cell needs at each output frame. So the render
  matches the preview, and shuffles are seeded per cell so they come out the same every time.
- **Preview** draws at screen resolution (or less, with _Quality_), not the output size, and only as often as
  there's something new: once per frame of the composition's frame rate (or the Preview cap, if lower) while
  playing (a 144 Hz screen doesn't make it draw 144 times a second). Paused, it draws once per change and then
  stops; a live countdown redraws only its own screens. Hidden or covered (the Library, the wall and loop editors,
  a minimised window), it draws and decodes nothing. Paused or hidden for half a minute, the clips close (the
  picture stays) and open again on the next change or Play. Each cell keeps up to four decks (the clip on screen, one
  blending in, a transition clip, the next one loading) so switches have no gap. A deck is a decoder of our own
  (WebCodecs, software) for proxies and small clips with _Decode: Processor_ (the default), or a `<video>` element
  for bigger clips and with _Decode: Graphics card_. Our own decoder shows exactly the frame of the cell's time,
  keeps a few frames decoded ahead and starts a looping clip's next lap before the end. The next clip is only
  opened a moment before it starts (1 s for a proxy, 2.5 s for a full-size clip), and a file no deck has used for a
  second is let go, so a cell playing one clip holds one decoder. `<video>` cells follow the master clock by
  nudging their playback speed. A cell that falls behind keeps its last frame while it jumps back in step. The
  export never falls behind: it waits for every frame.
- **Export** writes H.264 (or HEVC, AV1, VP9) MP4 with Chrome's hardware encoder where it has one.

## Development

```sh
npm install          # Prettier, esbuild, Mediabunny (only needed to rebuild vendor/)
npm run format
npm test             # needs Playwright, ffmpeg and python3: renders a test grid and checks it
npm run vendor       # rebuild vendor/mediabunny.js after changing its version in package.json
```
