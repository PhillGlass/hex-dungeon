/**
 * inventory-commands.js
 *
 * Loot commands (engine-spec §9: picking up gold, items, "take all"), added to the same
 * `Game.Commands` object as commands.js (what the character does with its equipment is in equipment-commands.js). They are the only code allowed to
 * change the character's inventory, equipment or gold, or the loot on the
 * ground; the modal in ui/modal.js only asks for them. Same rules as the other
 * commands: atomic, no DOM, no timers, results reported through `run.log`.
 *
 * Depends on: event-log, entity-model, loot-engine, hex-grid, rules-data, queries,
 * turn-flow (time), stats-engine.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const log = (run, text, tone) => G().Events.log(run, text, tone);

  /** Clears the marker once a loot bundle is fully collected. */
  function pruneLootIfEmpty(run, cellKey, bundle) {
    if (G().LootEngine.isEmpty(bundle)) delete run.loot[cellKey];
  }

  /**
   * Seconds one picked-up object costs, in combat and out (time always passes, design-doc §4).
   * Gold and ingredients picked up automatically while walking are free.
   */
  function pickupSeconds() {
    return G().Rules.pickupSeconds;
  }

  /**
   * Called when the character enters a cell: gold and ingredients (no weight)
   * are picked up on the spot, with a log line and a visual effect; whatever
   * else is there stays. Free of time cost.
   * @returns {string|null} the cell's key if loot other than that is left, else null
   */
  function collectLootAutomatically(run) {
    const { EntityModel, HexGrid, Events } = G();
    const character = run.character;
    const cellKey = HexGrid.key(character.col, character.row);
    const bundle = run.loot[cellKey];
    if (!bundle) return null;

    const parts = [];
    if (bundle.gold > 0) {
      EntityModel.addGold(character, bundle.gold);
      parts.push(`${bundle.gold} gold`);
      bundle.gold = 0;
    }
    bundle.items = bundle.items.filter((stack) => {
      const data = EntityModel.lookupItem(stack.itemId);
      if (!data || data.category !== 'ingredient') return true;
      EntityModel.addToInventory(character, stack.itemId, stack.quantity);
      parts.push(stack.quantity > 1 ? `${data.name} \u00D7${stack.quantity}` : data.name);
      return false;
    });

    if (parts.length > 0) {
      log(run, `You pick up ${parts.join(', ')}.`, 'loot');
      Events.fx(run, { type: 'pickup', col: character.col, row: character.row, label: parts.join(', ') });
    }
    pruneLootIfEmpty(run, cellKey, bundle);
    return run.loot[cellKey] ? cellKey : null;
  }

  function pickupGold(run, cellKey) {
    const bundle = run.loot[cellKey];
    if (!bundle || bundle.gold <= 0) return { ok: false };
    G().EntityModel.addGold(run.character, bundle.gold);
    log(run, `You pick up ${bundle.gold} gold.`, 'loot');
    bundle.gold = 0;
    pruneLootIfEmpty(run, cellKey, bundle);
    return { ok: true };
  }

  /**
   * Picks up as much of one loot stack as fits in the remaining carry weight; logs if it had to leave some behind.
   * In combat it costs 2 s: `{ ok: false, reason: 'time' }` if the turn has less left.
   */
  function pickupLootItem(run, cellKey, itemId, part) {
    const { EntityModel, Queries } = G();
    const bundle = run.loot[cellKey];
    if (!bundle) return { ok: false };
    const stack = EntityModel.findStack(bundle.items, itemId, part);
    if (!stack) return { ok: false };
    if (!Queries.canAfford(run, pickupSeconds(run))) return { ok: false, reason: 'time' };

    const data = { name: EntityModel.itemName(EntityModel.lookupItem(itemId), stack) }; // (for the log: «Fine Long Sword»)
    const originalQuantity = stack.quantity;
    const fits = EntityModel.maxQuantityThatFits(run.character, itemId, originalQuantity, stack);
    if (fits <= 0) {
      log(run, `Not enough room to carry ${data.name} (too heavy).`, 'info');
      return { ok: false, reason: 'weight' };
    }
    const where = EntityModel.addToCarried(run.character, itemId, fits, stack); // (its wear and make go with it)
    const into = where === 'backpack' ? '' : ` into your ${where}`;
    stack.quantity -= fits;
    if (stack.quantity <= 0) bundle.items = bundle.items.filter((s) => s !== stack);

    if (fits < originalQuantity) {
      log(run, `You pick up ${fits}\u00D7 ${data.name}${into} (not enough room for the rest).`, 'loot');
    } else {
      log(run, `You pick up ${data.name}${fits > 1 ? ` \u00D7${fits}` : ''}${into}.`, 'loot');
    }
    pruneLootIfEmpty(run, cellKey, bundle);
    G().TurnFlow.spendSeconds(run, pickupSeconds(run));
    G().TurnFlow.endTurnIfSpent(run);
    return { ok: true };
  }

  /**
   * "Take All": grabs the gold and as much of every item stack as fits, leaving the rest on the ground.
   * In combat each stack taken costs 2 s, so it stops when the seconds run out.
   */
  function takeAllLoot(run, cellKey) {
    const { EntityModel, Queries } = G();
    const bundle = run.loot[cellKey];
    if (!bundle) return { ok: false };
    let leftSomethingBehind = false;
    let outOfTime = false;
    const cost = pickupSeconds(run);

    if (bundle.gold > 0) {
      EntityModel.addGold(run.character, bundle.gold);
      bundle.gold = 0;
    }
    bundle.items.forEach((stack) => {
      if (!Queries.canAfford(run, cost)) { outOfTime = true; return; }
      const fits = EntityModel.maxQuantityThatFits(run.character, stack.itemId, stack.quantity, stack);
      if (fits > 0) {
        EntityModel.addToCarried(run.character, stack.itemId, fits, stack);
        G().TurnFlow.spendSeconds(run, cost);
      }
      if (fits < stack.quantity) leftSomethingBehind = true;
      stack.quantity -= fits;
    });
    bundle.items = bundle.items.filter((s) => s.quantity > 0);

    // what is left behind is said in the log and over the character too (as a failed test or a broken hold is)
    if (outOfTime) { log(run, 'You take what you have time for and leave the rest.', 'loot'); G().Events.say(run, run.character, 'outOfTime'); }
    else if (leftSomethingBehind) { log(run, 'You take what you can carry and leave the rest behind.', 'loot'); G().Events.say(run, run.character, 'tooHeavy'); }
    else log(run, 'You take everything.', 'loot');
    pruneLootIfEmpty(run, cellKey, bundle);
    G().TurnFlow.endTurnIfSpent(run);
    return { ok: true };
  }

  window.Game.Commands = Object.assign(window.Game.Commands || {}, {
    collectLootAutomatically, pickupGold, pickupLootItem, takeAllLoot,
  });
})();
