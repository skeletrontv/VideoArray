/* picks.js: picking several rows of a list, the same way in every list: a click picks one, Ctrl (⌘) + click one more or
 * one less, Shift + click a run from the last one clicked. A button on a picked row then acts on all of them.
 *
 * Defines: Picks
 *
 * A list makes one Picks for its box, gives each row it builds to `row(node, id)`, and calls `show()` after building:
 * that marks the picked rows (class `picked`) and forgets the ones that are gone. The order is the rows' own on the page.
 * Where one row is the open one (a scene, a live source), `follow(id)` keeps the picks with it. A button on row `id` acts
 * on `on(id)`: every picked row when it is one of them, else just that one.
 */
'use strict';

class Picks {
  /* `changed()`: after a Ctrl / Shift + click. `remove(ids)`: what Delete does while several are picked. */
  constructor(box, { changed = null, remove = null } = {}) {
    Object.assign(this, { box, changed, remove, ids: [], anchor: '', main: '' });
  }

  static last = null; // the list clicked last, for the Delete key (null: something else was)

  static adds(event) {
    return !!(event.shiftKey || event.ctrlKey || event.metaKey);
  }

  /* What a click on `id` leaves picked, of a list in `order`: → { ids, anchor } */
  static next({ ids, anchor }, id, order, event = {}) {
    const more = event.ctrlKey || event.metaKey;
    if (event.shiftKey && order.includes(anchor)) {
      const [from, to] = [order.indexOf(anchor), order.indexOf(id)].sort((x, y) => x - y);
      const run = order.slice(from, to + 1);
      return { ids: more ? [...new Set([...ids, ...run])] : run, anchor };
    }
    if (more) return { ids: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id], anchor: id };
    return { ids: [id], anchor: id };
  }

  get nodes() {
    return [...this.box.querySelectorAll('[data-pick]')];
  }

  get several() {
    return this.ids.length > 1;
  }

  /* The rows a button on row `id` is for, in the list's order. */
  on(id) {
    return this.ids.includes(id) ? [...this.ids] : [id];
  }

  /* Make `node` the row of `id`. `quiet`: a plain click on it does something else (a folder opens), so it isn't picked,
     only where a run starts. */
  row(node, id, { quiet = false } = {}) {
    node.dataset.pick = id;
    const inner = (event) => {
      const button = event.target.closest('button, [role="button"]');
      return !!button && button !== node && node.contains(button);
    };
    // on the press: a name field in the row would take the focus (and open its scene), and a name left half typed
    // rebuilds the list before the click comes
    node.addEventListener('mousedown', (event) => {
      if (event.button !== 0 || !Picks.adds(event) || inner(event)) return;
      event.preventDefault();
      const typing = document.activeElement;
      if (typing && typing.matches('input, select, textarea')) typing.blur();
      this.click(id, event);
    });
    node.addEventListener(
      'click',
      (event) => {
        if (inner(event)) return;
        if (Picks.adds(event)) {
          event.preventDefault();
          event.stopImmediatePropagation(); // (the row's own click is for one)
          if (!event.detail) this.click(id, event); // from the keyboard: there was no press
        } else if (quiet) this.only('', id);
        else this.only(id);
      },
      true
    );
    return node;
  }

  click(id, event) {
    Object.assign(this, Picks.next(this, id, this.order(), event));
    Picks.last = this;
    this.show();
    if (this.changed) this.changed();
  }

  /* just this one ('' for none) */
  only(id, anchor = id) {
    Object.assign(this, { ids: id ? [id] : [], anchor });
    Picks.last = this;
    this.show();
  }

  order() {
    return this.nodes.map((node) => node.dataset.pick);
  }

  /* The open row is `id` now: another one than before that isn't among the picked ones is picked by itself. */
  follow(id) {
    if (id !== this.main && !this.ids.includes(id)) Object.assign(this, { ids: id ? [id] : [], anchor: id });
    this.main = id;
    this.show();
  }

  /* Mark the picked rows; the ones no longer in the list aren't picked any more. */
  show() {
    const { nodes } = this;
    const picked = new Set(this.ids);
    this.ids = nodes.map((node) => node.dataset.pick).filter((id) => picked.has(id));
    for (const node of nodes) node.classList.toggle('picked', picked.has(node.dataset.pick));
  }
}

// (a click on a row says so again right after)
window.addEventListener('pointerdown', () => (Picks.last = null), true);
