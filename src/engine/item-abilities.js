/**
 * item-abilities.js
 *
 * Abilities carried by ITEMS (design-doc §5, §6): an ability is an entity of its own (data/abilities-data.js) and an item refers to it with
 * `abilities: [{ abilityId, trigger, chance? }]`. It belongs to the item, so whoever holds the item has it:
 *   trigger 'onHit'  a weapon (or an arrow shot with it) whose blow really hurt (not dodged, some damage left) applies the ability to the target;
 *                    `chance` is the item's own (the rat's bite infects 8% of the times, a ghoul's claws 20% with the same ability)
 *   trigger 'use'    a consumable: using it (from a quick slot, or from the backpack outside combat) does what the ability does, at the seconds of
 *                    the ability, and one unit is gone. A potion is a generic item: its ability says what it is for.
 * Commands here: USE_ITEM (useItem).
 * Depends on: data/abilities-data.js, effects-engine (Game.AbilityEffects), ability-text, entity-model, queries, turn-flow, stats-engine, event-log.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const refs = (item, trigger) => ((item && item.abilities) || []).filter((r) => r.trigger === trigger && G().AbilitiesData[r.abilityId]);

  /** The ability an item does when used (a consumable), or null. */
  function useAbilityOf(item) {
    const r = refs(item, 'use')[0];
    return r ? G().AbilitiesData[r.abilityId] : null;
  }
  const isUsable = (item) => !!useAbilityOf(item);
  /** Whether using `item` needs a target to aim at (a wand, a throwable: design-doc §5); otherwise it is used on oneself (a potion). */
  const isAimed = (item) => { const a = useAbilityOf(item); return !!a && a.target !== 'self'; };

  /** The modifier `item` casts its ability with: a wand's own (`power`, its instance part), a throwable's kind's (`imprint`); undefined for a potion. */
  function imprintOf(item) {
    if (!item) return undefined;
    if (typeof item.power === 'number') return item.power;
    const data = G().EntityModel.lookupItem(item.id || item.itemId);
    return data && typeof data.imprint === 'number' ? data.imprint : undefined;
  }

  /**
   * What the ability of an aimed item (a wand, a throwable) does, with the numbers of THIS copy: worked out with its imprinted modifier, whoever
   * holds it (design-doc §5, §6 «Descrizioni»); '' for any other item (a potion says what it does in its summary).
   */
  function useDescription(item) {
    if (!isAimed(item)) return '';
    return G().AbilityText.describe(useAbilityOf(item), null, { item: true, imprint: imprintOf(item) });
  }

  /** HP the use of `item` heals, for the item card and the red of a healing slot (0 if it does not heal). */
  function healAmountOf(item) {
    const a = useAbilityOf(item);
    if (!a) return 0;
    return (a.effects || []).filter((e) => e.type === 'heal').reduce((t, e) => t + (e.bonus ? e.bonus.base : 0) + (e.dice ? e.dice.count : 0), 0);
  }

  /** What using `item` does, as short texts for its summary ("heals 10", "restores 10 Mana", "cures poison, disease", "Fury for 3 turns"). */
  function useTexts(item) {
    const a = useAbilityOf(item);
    if (!a) return [];
    return (a.effects || []).map((e) => {
      if (e.type === 'heal') return `heals ${(e.bonus ? e.bonus.base : 0)}`;
      if (e.type === 'restore_mana') return `restores ${(e.bonus ? e.bonus.base : 0)} Mana`;
      if (e.type === 'cleanse') return `cures ${(e.statuses || []).join(', ')}`;
      if (e.type === 'status' && e.self) return `${G().StatusesData[e.status].name} for ${e.turns} turns`;
      return null;
    }).filter(Boolean);
  }

  /** Seconds using `item` costs `entity`: those of its ability, less what Quick Draw saves (Stats.quickSlotSeconds; slowed makes it longer). */
  function useSecondsOf(entity, item) {
    const data = item && G().EntityModel.lookupItem(item.id || item.itemId);
    if (data && data.coating) return G().Stats.quickSlotSeconds(entity, G().Rules.alchemy.applySeconds); // an unguent: put on a weapon (design-doc §5 «Alchimia»)
    const a = useAbilityOf(item);
    return a && typeof a.seconds === 'number' ? G().Stats.quickSlotSeconds(entity, a.seconds) : null;
  }

  /** The `onHit` references of a weapon and of the ammunition it shoots now. */
  const onHitRefs = (weapon, ammunition) => refs(weapon, 'onHit').concat(refs(ammunition, 'onHit')).concat(coatingRefs(weapon));

  /** What the unguent on a weapon carries (design-doc §5 «Alchimia»): its ability at 100%, while it has blows left. */
  function coatingRefs(weapon) {
    if (!weapon || !weapon.coating || !(weapon.coatHits > 0)) return [];
    const data = G().EntityModel.lookupItem(weapon.coating);
    return data && data.coating ? [{ abilityId: data.coating.abilityId, trigger: 'onHit', chance: 1 }] : [];
  }

  /** A blow of `weapon` landed (it did damage): its unguent loses one of its blows, and is gone at the last. */
  function spendCoating(weapon) {
    if (!weapon || !weapon.coating) return;
    weapon.coatHits -= 1;
    if (!(weapon.coatHits > 0)) { delete weapon.coating; delete weapon.coatHits; }
  }

  /**
   * After a blow of `attacker` that hurt `target`: every onHit ability of the weapon (and of its arrow) on the target, each with the item's chance
   * for its statuses.
   */
  function triggerOnHit(run, attacker, target, weapon, ammunition) {
    onHitRefs(weapon, ammunition).forEach((r) => {
      if (!target.alive) return;
      const a = G().AbilitiesData[r.abilityId];
      // a status carries the chance itself (and a resistance); anything else (a fall, a corrosion) happens with that chance first
      if (r.chance !== undefined && !(a.effects || []).some((e) => e.type === 'status') && !G().Rng.chance(run.rng, r.chance)) return;
      const effects = (a.effects || []).map((e) => (e.type === 'status' && r.chance !== undefined ? Object.assign({}, e, { chance: r.chance }) : e));
      G().AbilityEffects.resolve(run, attacker, Object.assign({}, a, { effects }), [target], null);
    });
  }

  /** Why the character cannot use the item in `slotKey` now, or null. */
  function useBlocker(run, slotKey) {
    const c = run.character;
    const item = c.equipment[slotKey];
    if (!isUsable(item)) return 'Nothing to use';
    if (isAimed(item) && G().Stats.hasFlag(c, 'frightened')) return 'Frightened'; // a wand, a flask: like an ability
    if (run.status !== 'playing' || !c.alive) return 'Not now';
    if (run.mode === 'combat' && run.turnEngine.phase !== 'character') return 'Not your turn';
    if (G().Stats.hasFlag(c, 'stun')) return 'Stunned';
    if (!G().Queries.canAfford(run, useSecondsOf(c, item))) return 'Not enough time';
    return null;
  }

  /** USE_ITEM: the consumable in the quick slot `slotKey` (or, without one, the first that heals): its seconds, its ability, one unit gone. */
  function useItem(run, slotKey) {
    const c = run.character;
    const slot = slotKey || G().EntityModel.quickSlotKeys().find((k) => healAmountOf(c.equipment[k]) > 0);
    if (!slot || useBlocker(run, slot) || isAimed(c.equipment[slot])) return { ok: false }; // (an aimed one: useItemOn)
    const item = c.equipment[slot];
    const a = useAbilityOf(item);
    G().TurnFlow.spendSeconds(run, useSecondsOf(c, item));
    if (!c.alive) return { ok: true };
    G().EntityModel.consumeFromQuickSlot(c, slot);
    G().Events.event(run, `You use a ${item.name}`); // (its heal, its statuses: results of this event)
    G().AbilityEffects.resolve(run, c, a, [], null);
    G().TurnFlow.endTurnIfSpent(run);
    return { ok: true };
  }

  /** Why the wand or the throwable in `slotKey` cannot be aimed now (the aiming of ui/aiming.js), or null. */
  function aimBlocker(run, slotKey) {
    const item = run.character.equipment[slotKey];
    if (!isAimed(item)) return 'Nothing to aim';
    return G().AbilityEngine.stateBlocker(run, run.character, useAbilityOf(item)) || useBlocker(run, slotKey);
  }

  /**
   * USE_ITEM_ON: the wand or the throwable in the quick slot `slotKey` cast on `target` (as an ability's: `{ enemyId }`, `{ col, row }`), with the item's
   * imprinted modifier (design-doc §5): the seconds of its ability, no Mana, no cooldown; then a wand loses a charge (at 0 it is gone), a throwable one
   * unit. Returns `{ ok }` or `{ ok: false, reason }`.
   */
  function useItemOn(run, slotKey, target) {
    const { EntityModel, Events, AbilityEngine } = G();
    const c = run.character;
    const item = c.equipment[slotKey];
    if (!isAimed(item)) return { ok: false, reason: 'Nothing to aim' };
    const a = useAbilityOf(item);
    const r = AbilityEngine.castFromItem(run, a.id, target, { name: item.name, imprint: imprintOf(item) });
    if (!r.ok) return r;
    const now = c.equipment[slotKey];
    if (now && typeof now.charges === 'number') { // a wand: one charge less; with none left it is gone (it never recharges)
      now.charges -= 1;
      if (now.charges <= 0) { delete c.equipment[slotKey]; Events.log(run, `${item.name} crumbles to dust: no charges left.`, 'info'); }
    } else if (now) EntityModel.consumeFromQuickSlot(c, slotKey);
    return r;
  }

  /** Using a consumable from the backpack, outside combat (equipment-commands.js decides when it is allowed): its ability, one unit gone. */
  function useFromBackpack(run, itemId) {
    const { EntityModel } = G();
    const data = EntityModel.lookupItem(itemId);
    const a = useAbilityOf(data);
    if (!a || a.target !== 'self') return { ok: false }; // (an aimed one is used from a quick slot)
    if (EntityModel.removeFromInventory(run.character, itemId, 1) <= 0) return { ok: false };
    G().Events.event(run, `You use a ${data.name}`);
    G().AbilityEffects.resolve(run, run.character, a, [], null);
    return { ok: true };
  }

  window.Game.ItemAbilities = { coatingRefs, spendCoating, useAbilityOf, isUsable, isAimed, imprintOf, useDescription, useItemOn, aimBlocker, healAmountOf, useTexts, useSecondsOf, onHitRefs, triggerOnHit, useBlocker, useItem, useFromBackpack };
  window.Game.Commands = Object.assign(window.Game.Commands || {}, { useItem, useItemOn });
})();
