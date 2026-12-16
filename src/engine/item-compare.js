/**
 * item-compare.js
 *
 * Pure comparison logic between two items of the same equip slot — used
 * by the equip-confirmation modal (ui/modal.js) to highlight which
 * stats improve or get worse when swapping (`compareEquip`: what the CHARACTER gets, simulating the swap; `compareItems`: the items alone); and `effects`, what a worn item does NOW, as against what it does new (design-doc §5). No DOM here,
 * just data in, data out.
 * Depends on: stats-engine.js, data/rules-data.js (the damage types).
 */

window.Game = window.Game || {};

(function () {
  /** Average damage of the weapon as it is now: the dice, scaled down when it is worn under the threshold of durability. */
  function avgDamage(item) {
    if (!item.damageDice) return null;
    return (item.damageDice.count * (item.damageDice.sides + 1) / 2 + (item.damageDice.bonus || 0)) * window.Game.Stats.weaponDamageMult(item);
  }

  /**
   * What an item does at its current durability, against what it does new (design-doc §5): its absorption, and its damage as lowest–highest roll of the
   * dice (bonus included, before the bonuses of whoever wields it). Each is `null` for an item that has none, and carries `worn: true` when the item
   * does less than new, so the screens can write "2 absorb (max 3)". Items with no durability (a catalog entry) are shown as new.
   */
  function effects(item) {
    const { Stats } = window.Game;
    const out = { absorption: null, damage: null, bash: null };
    if (typeof item.absorption === 'number') {
      const now = Stats.effectiveAbsorb(item);
      out.absorption = { now, max: item.absorption, worn: now < item.absorption };
    }
    if (item.damageDice) {
      const d = item.damageDice;
      const mult = Stats.weaponDamageMult(item);
      const baseMin = d.count + (d.bonus || 0), baseMax = d.count * d.sides + (d.bonus || 0);
      out.damage = {
        min: Math.max(0, Math.round(baseMin * mult)), max: Math.max(0, Math.round(baseMax * mult)),
        baseMin, baseMax, worn: mult < 1,
      };
    }
    if (item.shieldAttack) { // what a shield deals when it strikes, at its wear
      const d = item.shieldAttack.damageDice;
      const mult = Stats.weaponDamageMult(item);
      const baseMin = d.count + (d.bonus || 0), baseMax = d.count * d.sides + (d.bonus || 0);
      out.bash = { min: Math.max(0, Math.round(baseMin * mult)), max: Math.max(0, Math.round(baseMax * mult)), baseMin, baseMax, worn: mult < 1 };
    }
    return out;
  }

  const effectiveAbsorption = (item) => (typeof item.absorption === 'number' ? window.Game.Stats.effectiveAbsorb(item) : null);

  /** Adds the row `label` to `rows`: the two values and whether the new one is better, worse or the same; nothing if neither exists. */
  function addRow(rows, label, oldRaw, newRaw, higherIsBetter, format) {
    if (oldRaw === null && newRaw === null) return;
    const fmt = format || ((v) => (v === null || v === undefined ? '—' : String(v)));
    let verdict = 'same';
    if (oldRaw !== newRaw && oldRaw !== null && newRaw !== null) {
      const newIsHigher = newRaw > oldRaw;
      verdict = newIsHigher === higherIsBetter ? 'better' : 'worse';
    } else if (oldRaw === null && newRaw !== null) {
      verdict = 'better';
    } else if (oldRaw !== null && newRaw === null) {
      verdict = 'worse';
    }
    rows.push({ label, oldValue: fmt(oldRaw), newValue: fmt(newRaw), verdict });
  }

  const oneDecimal = (v) => (v === null || v === undefined ? '—' : (Math.round(v * 10) / 10).toFixed(1));
  const trimmed = (v) => (v === null || v === undefined ? '—' : String(Math.round(v * 100) / 100));

  /**
   * What the bonuses of the worn items change for the character, one row each, shown only when the value changes (design-doc §10 «Confronto oggetti»).
   * `bonus` is the key of `bonuses` in the data it reads (`resist.fire`: one row per damage type of the game, and disease): every bonus an item can
   * give has its row here or among the rows always computed above (absorb, dodge); a test checks it against the data.
   */
  function statRows() {
    const { Stats, Rules } = window.Game;
    const attrs = [['Strength', 'strength'], ['Agility', 'agility'], ['Constitution', 'constitution'], ['Intelligence', 'intelligence']]
      .map(([label, key]) => ({ bonus: key, label, read: (e) => Stats.attr(e, key), higherIsBetter: true }));
    return attrs.concat([
      { bonus: 'maxHp', label: 'Max HP', read: Stats.maxHp, higherIsBetter: true },
      { bonus: 'maxMana', label: 'Max Mana', read: Stats.maxMana, higherIsBetter: true },
      { bonus: 'manaRegen', label: 'Mana per turn', read: Stats.manaRegen, higherIsBetter: true, format: trimmed },
      { bonus: 'concentrationHold', label: 'Concentration hold (%)', read: (e) => Stats.concentrationHold(e) * 100, higherIsBetter: true, format: trimmed },
      { bonus: 'stepMult', label: 'Step time (×)', read: Stats.moveMult, higherIsBetter: false, format: (v) => v.toFixed(2) },
      { bonus: 'carry', label: 'Carry limit (kg)', read: Stats.weightLimit, higherIsBetter: true, format: trimmed },
    ], Object.keys(Rules.damageColors).concat('disease').map((type) => ({ // the types of the resistance tiles of the sheets (ui/sheet-parts.js)
      bonus: `resist.${type}`, label: `Resist ${type} (%)`, read: (e) => Stats.resist(e, type) * 100, higherIsBetter: true, format: trimmed,
    })));
  }

  /**
   * What equipping `incoming` (an item with its `durability`) in `slotKey` does to `character`, by simulating it (design-doc §10 "Confronto oggetti"): the character as it is and
   * a copy of it with the item in and whatever it sends away out (a two-handed weapon takes the shield too). Damage and speed are those of the attack of each item FOR the
   * character in each state (Strength, Agility and attribute bonuses of the items, the damage bonuses and the wear of the weapon; not the time of a second hand's strike);
   * absorption, dodge and weight are the character's totals. Returns `{ oldName, newName, rows }`; `oldName` lists what goes away.
   */
  function compareEquip(character, incoming, slotKey) {
    const { EntityModel } = window.Game;
    const after = Object.assign({}, character, { equipment: EntityModel.equipmentAfter(character, incoming, slotKey) });
    return compareStates(character, after, incoming, EntityModel.handFor(incoming, slotKey), EntityModel.displacedBy(character, incoming, slotKey));
  }

  /**
   * The same comparison for the weapon or shield of quick slot `slotQuick` taken in `hand` (the Equip screen): what the hands give up goes to a quick slot,
   * not to the backpack (EntityModel.equipmentAfterSwap), so its weight stays among what is worn.
   */
  function compareSwap(character, slotQuick, hand) {
    const plan = window.Game.EntityModel.equipmentAfterSwap(character, slotQuick, hand);
    const after = Object.assign({}, character, { equipment: plan.equipment });
    return compareStates(character, after, character.equipment[slotQuick], plan.target, plan.displaced);
  }

  /** The rows of a comparison: `character` as it is and `after` (a copy with the new equipment), `incoming` going in `target`, `displaced` what comes out. */
  function compareStates(character, after, incoming, target, displaced) {
    const { Stats, EntityModel, CombatEngine } = window.Game;
    const newItem = after.equipment[target];
    // The attack of an item: the weapon itself, or what a shield strikes with.
    const attackOf = (item) => (!item ? null : item.damageDice ? item : EntityModel.shieldAsWeapon(item));
    const oldItem = displaced.find((item) => attackOf(item)) || displaced[0] || null;
    const oldAttack = attackOf(oldItem), newAttack = attackOf(newItem);
    const average = (entity, weapon) => { if (!weapon) return null; const r = CombatEngine.damageRange(entity, weapon); return (r.min + r.max) / 2; };
    const seconds = (entity, weapon) => (weapon ? Stats.attackSeconds(entity, weapon, target, false) : null);

    const rows = [];
    addRow(rows, 'Damage', average(character, oldAttack), average(after, newAttack), true, oneDecimal);
    addRow(rows, 'Speed (s)', seconds(character, oldAttack), seconds(after, newAttack), false, oneDecimal);
    addRow(rows, 'Range (cells)', oldAttack ? oldAttack.rangeCells : null, newAttack ? newAttack.rangeCells : null, true);
    const pierce = (w) => (w ? w.absorbPierce || 0 : 0); // a weapon of good make (piercing) ignores points of the target's absorption
    if (pierce(oldAttack) !== pierce(newAttack)) addRow(rows, 'Ignores absorption', pierce(oldAttack), pierce(newAttack), true);
    const absorbs = [Stats.absorb(character), Stats.absorb(after)];
    const armoured = [oldItem, newItem].some((item) => item && typeof item.absorption === 'number');
    if (armoured || absorbs[0] !== absorbs[1]) addRow(rows, 'Absorption', absorbs[0], absorbs[1], true);
    const dodges = [Stats.dodge(character), Stats.dodge(after)];
    if (dodges[0] !== dodges[1]) addRow(rows, 'Dodge (%)', dodges[0] * 100, dodges[1] * 100, true, trimmed);
    // What the bonuses of the items change (an accessory, a staff's Intelligence): a row only for what changes.
    statRows().forEach((r) => { const a = r.read(character), b = r.read(after); if (a !== b) addRow(rows, r.label, a, b, r.higherIsBetter, r.format); });
    addRow(rows, 'Durability (%)', oldItem ? oldItem.durability ?? null : null, newItem.durability ?? null, true, (v) => (v === null ? '—' : String(Math.round(v * 10) / 10)));
    addRow(rows, 'Weight equipped (kg)', Stats.equippedWeight(character), Stats.equippedWeight(after), false, trimmed);
    return { oldName: displaced.map((item) => item.name).join(' + '), newName: incoming.name, rows };
  }

  /**
   * The items alone, as they are in the catalog or at their wear (no character): the damage is the dice, the speed the one of the item.
   * @returns {Array<{label: string, oldValue: string, newValue: string, verdict: 'better'|'worse'|'same'}>}
   */
  function compareItems(oldItem, newItem) {
    const rows = [];
    const addRowHere = (label, oldRaw, newRaw, higherIsBetter, format) => addRow(rows, label, oldRaw, newRaw, higherIsBetter, format);

    if (oldItem.category === 'weapon' || newItem.category === 'weapon') {
      addRowHere('Damage', avgDamage(oldItem), avgDamage(newItem), true, (v) => (v === null ? '—' : v.toFixed(1)));
      addRowHere('Speed (s)', oldItem.speedSeconds ?? null, newItem.speedSeconds ?? null, false);
      addRowHere('Range (cells)', oldItem.rangeCells ?? null, newItem.rangeCells ?? null, true);
    }
    if (oldItem.category === 'armor' || newItem.category === 'armor') {
      addRowHere('Absorption', effectiveAbsorption(oldItem), effectiveAbsorption(newItem), true);
    }
    addRowHere('Durability (%)', oldItem.durability ?? null, newItem.durability ?? null, true, (v) => (v === null ? '—' : String(Math.round(v * 10) / 10)));
    addRowHere('Weight (kg)', oldItem.weightKg ?? null, newItem.weightKg ?? null, false);

    return rows;
  }

  window.Game.ItemCompare = { compareItems, compareEquip, compareSwap, effects, statRows };
})();
