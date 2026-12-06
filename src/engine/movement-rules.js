/**
 * movement-rules.js
 *
 * The one place that answers "can this creature enter this cell, and what does
 * it cost?". Every engine that moves something (paths, the walk of the
 * character, the enemy AI) asks here instead of reading the cell directly, so
 * that abilities, statuses and innate traits of a creature can change the answer
 * without touching those engines (design-doc §6: abilities belong to no one in
 * particular, a creature of the water can be faster on water cells).
 *
 * The rules of a creature are its movement modifiers (`entity.movementModifiers` plus those of its statuses, collected by
 * Stats.movementModifiers), a list of plain data:
 *   { terrainTag: 'water' | terrain: 'rubble',   which cells it is about (a tag of the terrain, or its id)
 *     costMultiplier: 0.5,                        the cost of entering them is multiplied
 *     canEnter: true }                            a terrain that nobody can enter is open to this creature
 * An entity without modifiers gets the cost of the cell times its own speed. The innate modifiers of an enemy come from its
 * data; abilities (Fase 5) will add theirs in the stats engine.
 *
 * Sight (fog, mushrooms) is not here yet: it reads the cell in level/fog-of-war.js.
 * Does NOT mutate anything. Depends on: data/terrain-data.js, level/level-model.js, engine/stats-engine.js, data/rules-data.js.
 */

window.Game = window.Game || {};

(function () {
  function matches(modifier, terrain) {
    if (!terrain) return false;
    if (modifier.terrain !== undefined) return modifier.terrain === terrain.id;
    return modifier.terrainTag !== undefined && (terrain.tags || []).indexOf(modifier.terrainTag) !== -1;
  }

  function terrainOf(cell) {
    return window.Game.TerrainData[cell.terrain] || null;
  }

  /** The movement rules of the creature: its innate ones and those of its statuses (engine/stats-engine.js). */
  function modifiersOf(entity) {
    return entity ? window.Game.Stats.movementModifiers(entity) : [];
  }

  /** True if `entity` (or anybody, when it is null) can stand on and walk through `cell`. */
  function canEnter(entity, cell) {
    if (!cell) return false;
    const object = window.Game.Level.objectOf(cell);
    if (object && object.blocksMovement) return false; // nothing overrides an object that fills the cell
    if (cell.walkable) return true;
    const terrain = terrainOf(cell);
    return modifiersOf(entity).some((m) => m.canEnter === true && matches(m, terrain));
  }

  /**
   * Seconds `entity` spends entering `cell` (roadmap-specs B.1): the base cost of a step, times the cost of the cell, times the speed
   * of the creature (Agility, speed bonuses, slowed: Stats.moveMult, which never goes under 0.7), times the multipliers of its terrain modifiers
   * (the cell's cost for that creature, outside the limit of speed); rounded to two decimals (rubble costs 1.25 s), never free. With 10 Agility and no
   * modifiers it is exactly the cost of the cell.
   */
  function enterCost(entity, cell) {
    const terrain = terrainOf(cell);
    let cost = window.Game.Rules.baseMoveCost * cell.moveCost * (entity ? window.Game.Stats.moveMult(entity) : 1);
    modifiersOf(entity).forEach((m) => {
      if (m.costMultiplier !== undefined && matches(m, terrain)) cost *= m.costMultiplier;
    });
    return Math.max(window.Game.Rules.minStepSeconds, Math.round(cost * 100) / 100);
  }

  window.Game.Movement = { canEnter, enterCost };
})();
