/**
 * fog-of-war.js
 *
 * Tracks what the player character has seen. Three states per cell
 * (design doc, section 2):
 *  - 'hidden'  : never seen, fully invisible
 *  - 'dimmed'  : seen before, currently outside line of sight
 *  - 'visible' : currently in line of sight
 *
 * Line of sight is now a real, wall-occluded sightline (previously just
 * a fixed-radius fan that ignored walls) and its radius is no longer a
 * fixed constant: every entity carries its own line-of-sight radius
 * (engine/stats-engine.js's Stats.los()), so this module takes the
 * radius as a parameter rather than assuming one.
 *
 * Also tracks the row range ever explored (minSeenRow/maxSeenRow), which
 * the renderer uses to bound what it draws — see ui/renderer.js.
 *
 * All state is plain serializable data (objects keyed by "col,row").
 */

window.Game = window.Game || {};

(function () {
  function createFogOfWar() {
    return {
      seen: {}, // "col,row" -> true, every cell ever seen
      currentlyVisible: {}, // "col,row" -> true, cells in line of sight right now
      minSeenRow: null,
      maxSeenRow: null,
    };
  }

  /** All cells within `radius` hex-steps of the center — pure geometry, no wall awareness. */
  function cellsWithinRadius(centerCol, centerRow, radius) {
    const results = [];
    const center = window.Game.HexGrid.offsetToAxial(centerCol, centerRow);
    for (let dq = -radius; dq <= radius; dq++) {
      for (let dr = Math.max(-radius, -dq - radius); dr <= Math.min(radius, -dq + radius); dr++) {
        const off = window.Game.HexGrid.axialToOffset(center.q + dq, center.r + dr);
        results.push(off);
      }
    }
    return results;
  }

  /**
   * True if `toCol,toRow` is actually visible from `fromCol,fromRow`
   * within `radius`: the line between them starts with a cost equal to the
   * distance, and each cell strictly between the ends adds its `losReduction`
   * (fog, mushrooms); a cell that `blocksLoS` (wall, pillar — not a chasm)
   * ends the line, and a cost above `radius` means not visible. A blocking
   * cell is itself still visible (nothing occludes the cell's own face).
   * Adjacent cells are always visible. The line is the same from either end,
   * so sight is symmetric.
   *
   * This is the single check both exploration (updateVisibility, below)
   * and combat (main.js — "can this attacker actually see this target,
   * regardless of weapon range") are built on.
   */
  function hasLineOfSight(level, fromCol, fromRow, toCol, toRow, radius) {
    const hex = window.Game.HexGrid;
    if (hex.distance(fromCol, fromRow, toCol, toRow) > radius) return false;

    const line = hex.hexLine(fromCol, fromRow, toCol, toRow);
    let cost = hex.distance(fromCol, fromRow, toCol, toRow);
    for (let i = 1; i < line.length - 1; i++) { // exclude both endpoints
      const cell = window.Game.Level.getCell(level, line[i].col, line[i].row);
      if (!cell || cell.blocksLoS) return false;
      cost += cell.losReduction;
      if (cost > radius) return false;
    }
    return true;
  }

  /**
   * Call once per turn (or on move) with the character's current position,
   * its own vision radius, and the level (needed to check walls). A level with `noFog` is visible whole.
   */
  function updateVisibility(fog, charCol, charRow, level, radius) {
    // a map without fog (the mini town, design-doc §2) is seen whole, from anywhere
    const visibleNow = level.noFog ? Object.keys(level.cells).map((k) => { const [col, row] = k.split(',').map(Number); return { col, row }; })
      : cellsWithinRadius(charCol, charRow, radius)
        .filter((c) => c.col >= 0 && c.col < level.width && c.row >= 0 && c.row < level.height)
        .filter((c) => hasLineOfSight(level, charCol, charRow, c.col, c.row, radius));

    fog.currentlyVisible = {};
    visibleNow.forEach((c) => {
      const k = window.Game.HexGrid.key(c.col, c.row);
      fog.seen[k] = true;
      fog.currentlyVisible[k] = true;
    });

    visibleNow.forEach((c) => {
      fog.minSeenRow = fog.minSeenRow === null ? c.row : Math.min(fog.minSeenRow, c.row);
      fog.maxSeenRow = fog.maxSeenRow === null ? c.row : Math.max(fog.maxSeenRow, c.row);
    });
  }

  function stateOf(fog, col, row) {
    const k = window.Game.HexGrid.key(col, row);
    if (fog.currentlyVisible[k]) return 'visible';
    if (fog.seen[k]) return 'dimmed';
    return 'hidden';
  }

  window.Game.FogOfWar = { createFogOfWar, updateVisibility, stateOf, hasLineOfSight, cellsWithinRadius };
})();
