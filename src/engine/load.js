/**
 * load.js
 *
 * The weight the character carries against its carry limit (design-doc §5 «Sovraccarico»). In combat only what it WEARS counts (the backpack is
 * out of reach, as if it lay on the ground: the same weight that the dodge reads); outside combat everything it carries, worn and in the
 * backpack. Beyond the limit it is OVERLOADED: it cannot move from its cell of its own will (a step, a walk, Dash, Charge, the flight of the
 * frightened), everything else it can do, and a push still moves it. Taking things never goes beyond the limit (only what fits is taken): the
 * character gets there by losing capacity (an item of Strength taken off, a disease), or by a fight that ends with a full backpack.
 *
 * isOverloaded is the truth every check reads; the `overloaded` status only shows it (chip, dot, log): settle keeps it in step after every action
 * (main.js dispatch).
 *
 * Depends on: stats-engine, entity-model, status-engine.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  /** The kilograms that count against the limit now: the worn ones in combat, all of them outside it. */
  function carried(run, entity) {
    return run.mode === 'combat' ? G().Stats.equippedWeight(entity) : G().EntityModel.totalCarriedWeightKg(entity);
  }

  /** True if the character carries more than its limit (see above). Only the character: the enemies carry what their data gives them. */
  function isOverloaded(run, entity) {
    const c = entity || run.character;
    if (c !== run.character) return false;
    return carried(run, c) > G().Stats.weightLimit(c) + 1e-9;
  }

  /** The status follows the weight: put on when the character is overloaded, taken off when it no longer is (each with its log line). */
  function settle(run) {
    const c = run.character;
    if (!c || !c.alive) return;
    const { StatusEngine } = G();
    const shown = !!StatusEngine.find(c, 'overloaded');
    const now = isOverloaded(run, c);
    if (now && !shown) StatusEngine.add(run, c, 'overloaded');
    else if (!now && shown) StatusEngine.remove(run, c, 'overloaded', 'ends');
  }

  window.Game.Load = { carried, isOverloaded, settle };
})();
