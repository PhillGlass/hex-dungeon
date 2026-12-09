/**
 * equipment-commands.js
 *
 * What the character does with what it carries (design-doc §4, §5), as commands (engine-spec §9). Three kinds of operation:
 *
 *   BACKPACK (the Equip screen, items in the pack): equip from the pack, take what is worn or in a quick slot back to the pack (`unequip`), put a
 *   pack item in a quick slot, consume from the pack, drop from the pack. They take no time and are FORBIDDEN IN COMBAT: the character cannot
 *   rummage through its pack in the middle of a fight (`backpackLocked`). In combat the pack items can only be looked at.
 *
 *   WHAT IS WORN OR IN A QUICK SLOT (the Equip screen and the quick bar), in combat and out: drop it (`dropEquipped`, free), put what is in
 *   a hand in a free quick slot (`stowInQuickSlot`, free), use a potion (commands.js), and `swapFromQuickSlot`, which wields a weapon or shield
 *   kept in a quick slot. Wielding costs `Stats.swapSeconds` (2 s; 1 s with Quick Draw) for the item that goes from a quick slot to the hands; what the hands let go
 *   of goes into the quick slot that was freed (and, if two things come out, into a second free one) and costs nothing. If there is no room for
 *   what comes out, nothing happens and the log says why.
 *
 *   Dropping anything, from anywhere (pack, hands, quick slots), costs nothing.
 *
 *   REPAIR (design-doc §5): a repair kit mends ONE item that wears, worn or in the backpack, +Rules.repair.amount up to Rules.repair.cap of its
 *   maximum, never a broken one; out of combat only, at no time; one kit is used up.
 *
 * A pile (potions, arrows) moves, drops or is put away as a whole by default, or in part when the caller says how many (`quantity`).
 * Wear and make travel with every item (an instance with its own part: EntityModel.instancePart). Depends on: entity-model, stats-engine, turn-flow, event-log, hex-grid, rules-data.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const log = (run, text, tone) => G().Events.log(run, text, tone);

  /** True (and says so in the log) when the character cannot use its backpack now: in combat. */
  function backpackLocked(run) {
    if (run.mode !== 'combat') return false;
    log(run, "You can't rummage through your backpack in the middle of a fight. Your quick slots are at hand.", 'info');
    return true;
  }

  /** EQUIP: one unit of the stack (`itemId`, with that instance `part` when given: EntityModel.instancePart) from the backpack into `slotKey`; what it displaces goes back to the backpack. */
  function equip(run, itemId, slotKey, part, quantity) {
    const { EntityModel } = G();
    if (backpackLocked(run)) return { ok: false };
    const data = EntityModel.lookupItem(itemId);
    if (refuseBroken(run, itemId, part)) return { ok: false };
    const stack = EntityModel.findStack(run.character.inventory, itemId, part);
    const result = EntityModel.equipItemFromInventory(run.character, itemId, slotKey, part, quantity);
    if (!result) return { ok: false };
    const names = result.displaced.map((item) => item.name);
    const what = EntityModel.itemName(data, stack) + (data.slot === 'quiver' && run.character.equipment.quiver1 ? ` \u00D7${run.character.equipment.quiver1.quantity}` : '');
    log(run, names.length
      ? `You equip ${what}, putting ${names.join(' and ')} in your backpack.`
      : `You equip ${what}.`, 'info');
    return { ok: true };
  }

  /** UNEQUIP: what is in `slotKey` (a hand, the body, the quiver, a quick slot) goes back to the backpack (not in combat: the pack is out of reach). */
  function unequip(run, slotKey, quantity) {
    if (backpackLocked(run)) return { ok: false };
    const item = G().EntityModel.unequipToInventory(run.character, slotKey, quantity);
    if (item) log(run, `You unequip ${item.name}.`, 'info');
    return { ok: !!item };
  }

  /**
   * From the backpack into a quick slot: something that stacks (a potion, a scroll…) goes as the whole pile, a weapon or a shield is one item with its
   * wear. With `slotKey` null the slot is chosen here: the one that already holds the same kind of stackable thing (it stacks), otherwise the first free
   * slot. If there is none, nothing happens and the answer is `{ ok: false, needsChoice: true }`: the interface asks which slot to replace, and calls
   * again with that `slotKey` (what was there goes back to the backpack).
   */
  function addToQuickSlot(run, itemId, slotKey, part, wanted) {
    const { EntityModel } = G();
    if (backpackLocked(run)) return { ok: false };
    const data = EntityModel.lookupItem(itemId);
    if (!data || !(data.slot === 'quick' || EntityModel.isWieldable(data)) || !EntityModel.findStack(run.character.inventory, itemId, part)) return { ok: false };
    if (refuseBroken(run, itemId, part)) return { ok: false };
    const key = slotKey || EntityModel.autoQuickSlotKey(run.character, itemId);
    if (!key) return { ok: false, needsChoice: true };
    if (!EntityModel.quickSlotKeys().includes(key)) return { ok: false };
    const stack = EntityModel.findStack(run.character.inventory, itemId, part);
    const have = stack.quantity;
    const quantity = data.stackable ? Math.max(1, Math.min(have, wanted === undefined ? have : wanted)) : 1;
    const name = EntityModel.itemName(data, stack);
    const bumped = EntityModel.addToQuickSlot(run.character, itemId, key, part, quantity);
    const what = `${name}${quantity > 1 ? ` \u00D7${quantity}` : ''}`;
    log(run, bumped
      ? `You put ${what} in a quick slot, moving ${bumped.name} back to your backpack.`
      : `You put ${what} in a quick slot.`, 'info');
    return { ok: true };
  }

  /** Moves what is in a hand into the first free quick slot: nothing is lost and it costs nothing (the hands may be left empty). Allowed in combat. */
  function stowInQuickSlot(run, slotKey) {
    const { EntityModel, Stats } = G();
    const item = run.character.equipment[slotKey];
    if (!item || !EntityModel.isWieldable(item)) return { ok: false };
    const free = EntityModel.emptyQuickSlotKeys(run.character)[0];
    if (!free) {
      log(run, `You have no free quick slot for ${item.name}.`, 'info');
      return { ok: false };
    }
    delete run.character.equipment[slotKey];
    run.character.equipment[free] = Object.assign(item, { quantity: 1 });
    Stats.clampPools(run.character);
    log(run, `You put ${item.name} in a quick slot.`, 'info');
    return { ok: true };
  }

  /** CONSUME from the backpack: forbidden in combat; it does what the item's `use` ability does (engine/item-abilities.js); from the quick slots it is `useItem`. */
  function consumeFromInventory(run, itemId) {
    if (backpackLocked(run)) return { ok: false };
    return G().ItemAbilities.useFromBackpack(run, itemId);
  }

  /** Puts `quantity` of an item, with its instance part (wear, make), on the loot of the character's cell (merging into what is there). */
  function leaveOnTheGround(run, itemId, quantity, part) {
    G().LootEngine.dropOnCell(run, run.character.col, run.character.row, itemId, quantity, part);
  }

  /** True (and says so in the log) when the stack is a broken item: it can be picked up and carried, but not worn. */
  function refuseBroken(run, itemId, part) {
    const { EntityModel, Stats } = G();
    const stack = EntityModel.findStack(run.character.inventory, itemId, part);
    if (!stack || !Stats.isBroken(stack)) return false;
    log(run, `${EntityModel.itemName(EntityModel.lookupItem(itemId), stack)} is broken and cannot be equipped.`, 'info');
    return true;
  }

  /** DROP from the backpack: one unit of the stack (its instance part goes with it): one unit at a time. Free. Never a quest item. */
  function dropFromInventory(run, itemId, part, quantity) {
    const { EntityModel } = G();
    if (backpackLocked(run)) return { ok: false };
    const stack = EntityModel.findStack(run.character.inventory, itemId, part);
    if (!stack || (EntityModel.lookupItem(itemId) || {}).category === 'quest') return { ok: false }; // (a quest item cannot be dropped)
    const own = EntityModel.instancePart(stack);
    const wanted = Math.max(1, Math.min(stack.quantity, quantity === undefined ? 1 : quantity));
    const dropped = EntityModel.removeFromInventory(run.character, itemId, wanted, own);
    if (dropped <= 0) return { ok: false };
    leaveOnTheGround(run, itemId, dropped, own);
    log(run, `You drop ${EntityModel.itemName(EntityModel.lookupItem(itemId), own)}${dropped > 1 ? ` \u00D7${dropped}` : ''}.`, 'info');
    return { ok: true };
  }

  /** DROP what is equipped (a hand, the body, the quiver) or in a quick slot: all of it (a stack of potions, the arrows), with its wear. Free, in combat too. */
  function dropEquipped(run, slotKey, quantity) {
    const { Stats } = G();
    const item = run.character.equipment[slotKey];
    if (!item) return { ok: false };
    const have = item.quantity || 1;
    const dropped = Math.max(1, Math.min(have, quantity === undefined ? have : quantity));
    if (dropped >= have) delete run.character.equipment[slotKey];
    else item.quantity = have - dropped;
    leaveOnTheGround(run, item.id, dropped, item);
    Stats.clampPools(run.character);
    log(run, `You drop ${item.name}${dropped > 1 ? ` \u00D7${dropped}` : ''}.`, 'info');
    return { ok: true };
  }

  /**
   * SWAP from the quick bar: the weapon or shield in quick slot `slotQuick` is wielded in `hand` ('hand1' / 'hand2'; a two-handed weapon always takes both and a shield
   * always goes in hand2, whatever `hand` says). What the hands let go of goes into the quick slot that was freed, and into one more free slot if two things leave.
   * Costs `Stats.swapSeconds` (the item that goes from a quick slot to the hands), in combat and out; in combat the time must be there. If what
   * comes out has nowhere to go, or the time is short, nothing happens and the log says why. Returns { ok, swapped?: [names] }.
   */
  function swapFromQuickSlot(run, slotQuick, hand) {
    const { EntityModel, Queries, TurnFlow, Stats, Rules } = G();
    const character = run.character;
    const item = character.equipment[slotQuick];
    if (!item || !EntityModel.isWieldable(item) || !EntityModel.quickSlotKeys().includes(slotQuick)) return { ok: false };
    if (run.turnEngine.phase !== 'character') return { ok: false };
    if (!['hand1', 'hand2'].includes(hand) && !item.twoHanded && !EntityModel.isShield(item)) return { ok: false };
    if (!Queries.canAfford(run, G().Stats.swapSeconds(run.character))) {
      log(run, `Not enough time to take ${item.name} in hand (${G().Stats.swapSeconds(run.character)} s).`, 'info');
      return { ok: false };
    }

    const target = EntityModel.handFor(item, hand); // (a two-handed weapon in hand1, a shield in hand2, whatever `hand` says)
    const displaced = EntityModel.leavingSlots(character, item, hand).filter((key) => character.equipment[key]);

    // Room for what comes out: the slot this item leaves, plus the free ones.
    const room = [slotQuick].concat(EntityModel.emptyQuickSlotKeys(character));
    if (displaced.length > room.length) {
      const names = displaced.map((key) => character.equipment[key].name).join(' and ');
      log(run, `No room to swap: ${names} would need ${displaced.length} quick slots and you have ${room.length}. Free a quick slot first.`, 'info');
      return { ok: false };
    }

    delete character.equipment[slotQuick];
    const names = [];
    displaced.forEach((key, i) => {
      const out = character.equipment[key];
      delete character.equipment[key];
      character.equipment[room[i]] = Object.assign(out, { quantity: 1 });
      names.push(out.name);
    });
    delete item.quantity;
    character.equipment[target] = item;
    Stats.clampPools(character);

    TurnFlow.spendSeconds(run, G().Stats.swapSeconds(run.character));
    log(run, names.length ? `You take ${item.name} in hand and put ${names.join(' and ')} in a quick slot.` : `You take ${item.name} in hand.`, 'info');
    TurnFlow.endTurnIfSpent(run);
    return { ok: true, swapped: names };
  }

  // --- Repair (design-doc §5) ------------------------------------------------------------------------------------------------------------------

  /** True if the character has a repair kit, in the backpack or in a quick slot. */
  function hasRepairKit(character) {
    const isKit = (item) => !!item && !!(G().EntityModel.lookupItem(item.id || item.itemId) || {}).repair;
    return (character.inventory || []).some(isKit) || G().EntityModel.quickSlotKeys().some((k) => isKit(character.equipment[k]));
  }

  /**
   * What a kit can repair now (design-doc §5): every item that wears, worn (any slot, quick slots too) or in the backpack, that is not broken and is
   * below the kit's cap (Rules.repair.cap of its maximum). Each `{ where: slotKey | 'backpack', itemId, part, name, icon, durability, after }`.
   */
  function repairable(character) {
    const { EntityModel, Rules } = G();
    const r = Rules.repair;
    const out = [];
    const consider = (where, data, part, name) => {
      if (!data || typeof data.durabilityMax !== 'number' || typeof part.durability !== 'number') return;
      const cap = data.durabilityMax * r.cap;
      if (part.durability <= 0 || part.durability >= cap) return; // broken (the armourer's work), or the kit can do no more
      out.push({ where, itemId: data.id, part: EntityModel.instancePart(part), name, icon: data.icon, durability: part.durability, after: Math.min(cap, part.durability + r.amount) });
    };
    Object.keys(character.equipment || {}).forEach((key) => { const it = character.equipment[key]; if (it) consider(key, EntityModel.lookupItem(it.id), it, it.name); });
    (character.inventory || []).forEach((s) => { const d = EntityModel.lookupItem(s.itemId); if (d) consider('backpack', d, s, EntityModel.itemName(d, s)); });
    return out;
  }

  /** Why the character cannot repair now, or null: a fight, no kit. */
  function repairBlocker(run) {
    if (run.mode === 'combat') return 'Not in combat';
    if (!hasRepairKit(run.character)) return 'No repair kit';
    return null;
  }

  /**
   * REPAIR one item with one repair kit (design-doc §5), out of combat, at no time: `where` a slot key or 'backpack' (then `itemId` and `part` name the
   * pile, one unit of which is repaired and becomes its own pile). The kit comes from the backpack first, else from a quick slot. Returns { ok, reason }.
   */
  function repair(run, where, itemId, part) {
    const { EntityModel, Rules } = G();
    const c = run.character;
    const blocked = repairBlocker(run);
    if (blocked) return { ok: false, reason: blocked };
    const entry = repairable(c).find((e) => e.where === where && (where !== 'backpack' || (e.itemId === itemId && JSON.stringify(e.part) === JSON.stringify(EntityModel.instancePart(part || {})))));
    if (!entry) return { ok: false, reason: 'Nothing to repair' };
    const kitStack = (c.inventory || []).find((s) => (EntityModel.lookupItem(s.itemId) || {}).repair);
    if (kitStack) EntityModel.removeFromInventory(c, kitStack.itemId, 1, EntityModel.instancePart(kitStack));
    else EntityModel.consumeFromQuickSlot(c, EntityModel.quickSlotKeys().find((k) => c.equipment[k] && (EntityModel.lookupItem(c.equipment[k].id) || {}).repair));
    if (where === 'backpack') {
      EntityModel.removeFromInventory(c, entry.itemId, 1, entry.part);
      EntityModel.addToInventory(c, entry.itemId, 1, Object.assign({}, entry.part, { durability: entry.after }));
    } else c.equipment[where].durability = entry.after;
    log(run, `You repair ${entry.name}: ${Math.round(entry.durability)}% \u2192 ${Math.round(entry.after)}%.`, 'info');
    return { ok: true };
  }

  window.Game.Commands = Object.assign(window.Game.Commands || {}, {
    equip, unequip, addToQuickSlot, stowInQuickSlot, consumeFromInventory, dropFromInventory, dropEquipped, swapFromQuickSlot, repair,
  });
  window.Game.Repair = { repairable, repairBlocker, hasRepairKit };
})();
