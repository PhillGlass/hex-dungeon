/**
 * level-model.js
 *
 * The level data structure and its reading helpers. A level is plain,
 * serializable data (engine-spec §8):
 *   { width, height, entrance: {col,row}, exit: {col,row}, bands: [row, …],
 *     cells: { "col,row": cell } }
 * and a cell is
 *   { terrain, walkable, moveCost, losReduction, blocksLoS, object? }
 * `terrain` is an id of data/terrain-data.js (what the renderer looks at); the
 * other four are copied from that entry when the cell is made, so the engines
 * (paths, AI, sight) read the cell and never the catalog. Building a level is
 * level-generator.js's job; this module only makes cells and looks them up.
 * `object` is `{ id, used }` (data/objects-data.js): a fountain, remains…; it can make the
 * cell impassable or opaque, and then `walkable` / `blocksLoS` already say so.
 * `level.theme` is the id of the theme of the floor (data/themes-data.js).
 * Depends on: engine/hex-grid.js (key), data/terrain-data.js, data/objects-data.js.
 */

window.Game = window.Game || {};

(function () {
  /** The cell at `col,row`, or null if outside the level. */
  function getCell(level, col, row) {
    return level.cells[window.Game.HexGrid.key(col, row)] || null;
  }

  /** A new cell of the given terrain id (default floor), with the movement and sight rules of that terrain. */
  function makeCell(terrainId) {
    const id = terrainId || 'floor';
    const t = window.Game.TerrainData[id];
    if (!t) throw new Error('Unknown terrain: ' + id);
    return {
      terrain: id,
      walkable: t.passable,
      moveCost: t.moveCost, // seconds to enter this cell
      losReduction: t.losReduction, // extra sight cost for a line through it
      blocksLoS: t.blocksLoS,
    };
  }

  /** The data of the object on `cell`, or null. */
  function objectOf(cell) {
    return cell && cell.object ? window.Game.ObjectData[cell.object.id] || null : null;
  }

  /** Puts a new, unused object on `cell` and updates what the cell lets through. */
  function setObject(cell, objectId) {
    const data = window.Game.ObjectData[objectId];
    if (!data) throw new Error('Unknown object: ' + objectId);
    const terrain = window.Game.TerrainData[cell.terrain];
    cell.object = { id: objectId, used: false };
    cell.walkable = terrain.passable && !data.blocksMovement;
    cell.blocksLoS = terrain.blocksLoS || data.blocksLoS;
    return cell;
  }

  window.Game.Level = { getCell, makeCell, objectOf, setObject };
})();
