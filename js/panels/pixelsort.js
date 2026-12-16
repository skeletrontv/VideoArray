/* panels/pixelsort.js: Pixel sort's settings, under its row in the Transitions section's Transition effects (it
 * shows while Pixel sort is in the list): which way the streaks pour, what sorts them, which pixels join a run,
 * how far it reaches, how many lines, how long the streaks get, how fine, and how it plays over a swap.
 *
 * Adds to UI: buildPixelSort, refreshPixelSort
 *
 * The settings are Project.data.swaps.pixelsort (PIXEL_SORT.defaults in transitions.js, which draws them); they
 * change how a swap looks, never when it happens, so they stay out of the swap cache key (Schedule.timeline).
 */
'use strict';

UI.SECTION_INFO.pixelsort =
  'Pixel sort: runs of pixels sorted along each line, so the picture pours into streaks over the cut.\n\nDirection: which way the streaks pour. Mixed picks one per swap.\nSort by: what orders a run (brightness, hue or saturation).\nRuns: which pixels sort. Bright or dark parts, everything between edges, random lengths, or whole lines.\nReach: how much of the picture joins the runs at full strength.\nLines: how many lines sort; Same lines keeps them for the whole swap instead of flickering.\nLongest: longer runs are cut into pieces this long (a share of the line).\nDetail: how many pixels get sorted, from chunky blocks to fine streaks.\nShape: strongest at the cut, building up and snapping to the new clip, snapping in and melting away, or full strength throughout.\nChange: the new clip dissolves in, or cuts in at the middle.';

Object.assign(UI, {
  buildPixelSort() {
    const set = (change) => {
      change(Project.data.swaps.pixelsort);
      Project.changed('swaps');
    };
    const pick = (key, options, number = false) =>
      this.select(
        options.map(([value, label]) => [String(value), label]),
        (value) => set((sort) => (sort[key] = number ? Number(value) : value))
      );
    const controls = (this.pixelSortUi = {
      direction: pick('direction', PIXEL_SORT.direction),
      sortBy: pick('sortBy', PIXEL_SORT.sortBy),
      runs: pick('runs', PIXEL_SORT.runs),
      reach: this.amount((value) => set((sort) => (sort.reach = value))),
      lines: this.amount((value) => set((sort) => (sort.lines = value))),
      maxLength: this.amount((value) => set((sort) => (sort.maxLength = Math.max(0.02, value)))),
      steady: el('input', {
        type: 'checkbox',
        onchange: (event) => set((sort) => (sort.steady = event.target.checked)),
      }),
      detail: pick('detail', PIXEL_SORT.detail, true),
      shape: pick('shape', PIXEL_SORT.shape),
      change: this.toggles(PIXEL_SORT.change, (value) => set((sort) => (sort.change = value))),
    });
    controls.reachRow = this.row('Reach', controls.reach, controls.reach.readout);
    controls.body = el(
      'div',
      {},
      this.row('Direction', controls.direction),
      this.row('Sort by', controls.sortBy),
      this.row('Runs', controls.runs),
      controls.reachRow,
      this.row('Lines', controls.lines, controls.lines.readout),
      this.check(controls.steady, 'Same lines for the whole swap'),
      this.row('Longest', controls.maxLength, controls.maxLength.readout),
      this.row('Detail', controls.detail),
      this.row('Shape', controls.shape),
      this.toggleRow('Change', controls.change),
      el(
        'div.buttons',
        {},
        this.resetButton(
          () => set((sort) => Object.assign(sort, PIXEL_SORT.defaults())),
          'Reset Pixel sort to how it started'
        )
      )
    );
    // Pixel sort's row in the list moves into a block of its own, with its settings under it
    const row = this.swapsUi.blendRows.pixelsort;
    row.insertBefore(this.info(UI.SECTION_INFO.pixelsort), row.remove);
    controls.item = el('div.effect-item');
    row.replaceWith(controls.item);
    controls.item.append(row, controls.body);
  },

  /* The settings back into the controls; the block shows while Pixel sort is in the list. */
  refreshPixelSort() {
    const swaps = Project.data.swaps;
    const sort = swaps.pixelsort;
    const controls = this.pixelSortUi;
    controls.item.hidden = !swaps.blends.includes('pixelsort');
    controls.direction.value = sort.direction;
    controls.sortBy.value = sort.sortBy;
    controls.runs.value = sort.runs;
    controls.reach.show(sort.reach);
    controls.reachRow.hidden = sort.runs === 'all' || sort.runs === 'random'; // those don't pick by brightness
    controls.lines.show(sort.lines);
    controls.steady.checked = sort.steady;
    controls.maxLength.show(sort.maxLength);
    controls.detail.value = String(sort.detail);
    controls.shape.value = sort.shape;
    controls.change.show(sort.change);
  },
});
