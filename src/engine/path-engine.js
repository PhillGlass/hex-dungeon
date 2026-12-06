/**
 * path-engine.js
 *
 * Least-cost paths over the level's walkable cells (Dijkstra with a binary
 * heap). Each step costs the destination cell's moveCost in seconds. Used for
 * the character's movement (and its preview) and for the enemy AI.
 *
 * Options of `reachable`:
 *   maxCost      highest total cost allowed (default Infinity: no budget)
 *   blockedKeys  Set of "col,row" occupied by other entities: cannot be entered or crossed
 *   seenKeys     object "col,row" -> true (fog.seen): only cells in it may be entered
 *                (the character plans only over what it has seen)
 *   avoidKeys    object "col,row" -> true: cells never to enter (known traps)
 *   entity       the creature that walks: what it can enter and what that costs come from
 *                engine/movement-rules.js (without it, what the cells say)
 *
 * Does NOT mutate anything. Depends on: hex-grid.js, level-model.js, movement-rules.js.
 */

window.Game = window.Game || {};

(function () {
  /** Min-heap ordered by cost, then by insertion order (equal costs come out first-in first-out). */
  const PREFER_PENALTY = 1000; // seconds of ranking per avoided cell crossed: far more than any real path costs

  function createHeap() {
    const items = [];
    let counter = 0;
    const less = (a, b) => a.cost < b.cost || (a.cost === b.cost && a.order < b.order);

    function push(node) {
      node.order = counter;
      counter += 1;
      items.push(node);
      let i = items.length - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (!less(items[i], items[parent])) break;
        [items[i], items[parent]] = [items[parent], items[i]];
        i = parent;
      }
    }

    function pop() {
      const top = items[0];
      const last = items.pop();
      if (items.length > 0) {
        items[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          const r = l + 1;
          let smallest = i;
          if (l < items.length && less(items[l], items[smallest])) smallest = l;
          if (r < items.length && less(items[r], items[smallest])) smallest = r;
          if (smallest === i) break;
          [items[i], items[smallest]] = [items[smallest], items[i]];
          i = smallest;
        }
      }
      return top;
    }

    return { push, pop, size: () => items.length };
  }

  /**
   * Every cell reachable from the start cell, as a Map "col,row" -> { cost, path: [{col,row}, …] }
   * (path[0] is the start cell itself; the start cell is always included with cost 0). Options: `maxCost`, `blockedKeys` (a Set: never
   * entered), `seenKeys` (only these), `avoidKeys` (never entered), `preferAvoidKeys` (entered only when there is no other way:
   * the entries whose path goes through one have `viaAvoided: true`), `entity`.
   */
  function reachable(level, startCol, startRow, options) {
    const { HexGrid, Level } = window.Game;
    const opts = options || {};
    const maxCost = opts.maxCost === undefined ? Infinity : opts.maxCost;
    const blocked = opts.blockedKeys || null;
    const seen = opts.seenKeys || null;
    const avoid = opts.avoidKeys || null;
    const prefer = opts.preferAvoidKeys || null;
    const entity = opts.entity || null;
    // A cell to keep out of unless there is no other way (a trap) weighs PREFER_PENALTY in the ranking, not in the cost: the paths
    // through the fewest of them win, and among those the cheapest. Its real cost is what is returned and what maxCost limits.
    const rankOf = (cost, crossed) => cost + PREFER_PENALTY * crossed;

    const best = new Map();
    best.set(HexGrid.key(startCol, startRow), { cost: 0, crossed: 0, path: [{ col: startCol, row: startRow }] });
    const heap = createHeap();
    heap.push({ col: startCol, row: startRow, cost: 0 });

    while (heap.size() > 0) {
      const current = heap.pop();
      const currentEntry = best.get(HexGrid.key(current.col, current.row));
      if (!currentEntry || current.cost > rankOf(currentEntry.cost, currentEntry.crossed)) continue; // a better way was found meanwhile

      HexGrid.neighbors(current.col, current.row).forEach((n) => {
        const nKey = HexGrid.key(n.col, n.row);
        if (blocked && blocked.has(nKey)) return;
        if (seen && !seen[nKey]) return;
        if (avoid && avoid[nKey]) return;
        const cell = Level.getCell(level, n.col, n.row);
        if (!window.Game.Movement.canEnter(entity, cell)) return;
        const cost = currentEntry.cost + window.Game.Movement.enterCost(entity, cell);
        if (cost > maxCost) return;
        const crossed = currentEntry.crossed + (prefer && prefer[nKey] ? 1 : 0);
        const rank = rankOf(cost, crossed);
        const existing = best.get(nKey);
        if (!existing || rank < rankOf(existing.cost, existing.crossed)) {
          best.set(nKey, { cost, crossed, path: currentEntry.path.concat([{ col: n.col, row: n.row }]) });
          heap.push({ col: n.col, row: n.row, cost: rank });
        }
      });
    }
    best.forEach((entry) => {
      if (entry.crossed > 0) entry.viaAvoided = true;
      delete entry.crossed;
    });
    return best;
  }

  window.Game.PathEngine = { reachable };
})();
