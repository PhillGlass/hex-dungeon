/**
 * loot-engine.js
 *
 * Turns an enemy's static lootTable/goldRange (enemies-data.js) into an
 * actual dropped loot bundle when it dies. Pure generation — where that
 * bundle is stored, displayed and picked up is main.js/ui/modal.js's
 * job, not this module's. Randomness comes from the run's seeded
 * generator passed by the caller. Depends on: engine/rng.js, data/loot-table-data.js,
 * entities/entity-model.js (item lookup).
 */

window.Game = window.Game || {};

(function () {
  /**
   * @returns {{ gold: number, items: Array<{itemId: string, quantity: number, durability?: number}> }}
   */
  function generateLoot(enemyTypeId, rng, owns) {
    const Rng = window.Game.Rng;
    const data = window.Game.EnemiesData[enemyTypeId];
    if (!data) return { gold: 0, items: [] };

    const gold = data.goldRange ? Rng.randInt(rng, data.goldRange.min, data.goldRange.max) : 0;
    const worn = window.Game.Rules.enemyDropDurability;
    const isEpic = (id) => (window.Game.EntityModel.lookupItem(id) || {}).rarity === 'epic';
    const items = (data.lootTable || [])
      .filter((entry) => !(isEpic(entry.itemId) && owns && owns(entry.itemId))) // an epic is unique: never a second while the hero has one (design-doc §5)
      .filter((entry) => Rng.chance(rng, entry.chance))
      .map((entry) => { // a quantity, or a range of it; what wears comes worn (what the enemy fought with: design-doc §16)
        const q = entry.quantity && typeof entry.quantity === 'object' ? Rng.randInt(rng, entry.quantity.min, entry.quantity.max) : entry.quantity || 1;
        const item = window.Game.EntityModel.lookupItem(entry.itemId);
        return window.Game.EntityModel.newStack(entry.itemId, q, item && item.durabilityMax !== undefined ? { durability: Rng.randInt(rng, worn.min, worn.max) } : {});
      });

    return { gold, items };
  }

  /** True if a loot bundle has nothing left in it — the marker disappears at this point. */
  function isEmpty(lootBundle) {
    return lootBundle.gold <= 0 && lootBundle.items.length === 0;
  }

  /** The durability of an item found lying around: random between the limits of the rules (55–100%); nothing for what does not wear. */
  function foundDurability(rng, itemId) {
    const data = window.Game.EntityModel.lookupItem(itemId);
    const r = window.Game.Rules.randomDurabilityLoot;
    return data && data.durabilityMax !== undefined ? window.Game.Rng.randInt(rng, r.min, r.max) : undefined;
  }

  /** The category of an item for the random tables: 'consumable' (potions, arrows), 'weapon', 'protection' (armor, shields), 'accessory', or null. */
  function lootCategory(data) {
    if (!data) return null;
    if (data.category === 'consumable' || data.category === 'ammunition') return 'consumable';
    if (data.category === 'magic') return 'accessory';
    if (data.category === 'wand') return 'wand';
    if (data.damageDice) return 'weapon';
    if (typeof data.absorption === 'number') return 'protection';
    return null;
  }

  /**
   * How much an item of `tier` weighs at grade `grade` (design-doc §16): 0 above it, 1 at `grade` and the grade below, then × `tierFalloff` for every
   * grade further down; an item with no tier (the antidote, ammunition) always 1; a consumable (`lasting`) never fades below its grade: a weak potion
   * is still of use deep down.
   */
  function tierFactor(tier, grade, lasting) {
    if (tier === undefined) return 1;
    if (tier > grade) return 0;
    if (lasting) return 1;
    const below = grade - tier;
    return below <= 1 ? 1 : Math.pow(window.Game.Rules.loot.tierFalloff, below - 1);
  }

  /**
   * The entries of the loot table available at grade `grade` that `keep(entry, data)` admits, each with its weight at that grade (tierFactor);
   * never an epic item (it is unique).
   */
  function entriesAt(grade, keep) {
    const { EntityModel } = window.Game;
    return (window.Game.LootTable || []).map((e) => {
      const data = EntityModel.lookupItem(e.itemId);
      const factor = !data ? 0 : lootCategory(data) === 'wand' ? (data.minTier <= grade ? 1 : 0) : tierFactor(data.tier, grade, lootCategory(data) === 'consumable'); // (a wand: its copy's grade is drawn below)
      return factor > 0 && data.rarity !== 'epic' && keep(e, data) ? Object.assign({}, e, { weight: e.weight * factor }) : null;
    }).filter(Boolean);
  }

  /** A stack of `entry` as it is found: its quantity, a random wear, and the `part` of good make when there is one. */
  /**
   * A found WAND (design-doc §5): its grade drawn between its `minTier` and `grade` with the weights of the grades (tierFactor), its modifier drawn in
   * that grade's band (Rules.wands.modPerTier: grade 1 = 1–4…), its charges 1 to `maxCharges` (`full`: all of them, a chest's).
   */
  function foundWand(rng, entry, grade, full) {
    const { Rng, EntityModel, Rules } = window.Game;
    const data = EntityModel.lookupItem(entry.itemId);
    const grades = [];
    for (let t = data.minTier; t <= grade; t++) grades.push(t);
    const tier = Rng.weighted(rng, grades, (t) => tierFactor(t, grade));
    const step = Rules.wands.modPerTier;
    const power = Rng.randInt(rng, (tier - 1) * step + 1, tier * step);
    return EntityModel.newStack(entry.itemId, 1, { power, charges: full ? data.maxCharges : Rng.randInt(rng, 1, data.maxCharges) });
  }

  /** The grade of a wand with modifier `power` (design-doc §5): ceil(power / Rules.wands.modPerTier), at least 1. */
  const wandTier = (power) => Math.max(1, Math.ceil(power / window.Game.Rules.wands.modPerTier));

  function found(rng, entry, part) {
    const q = entry.quantity;
    return window.Game.EntityModel.newStack(entry.itemId, q ? window.Game.Rng.randInt(rng, q.min, q.max) : 1, Object.assign({ durability: foundDurability(rng, entry.itemId) }, part || {}));
  }

  /**
   * One item of the REMAINS of an adventurer (design-doc §16, data/loot-table-data.js RemainsTable), at grade `grade`, never one of `excluded`
   * (item ids): a category by weight; a consumable from the table; a weapon or a protection by quality — common, of good make (the same item,
   * EntityModel's bonus drawn by `rollFine`), or a rare one of the category (of good make when there is none; a rare one when only rare ones are
   * left). Null when nothing is left.
   */
  function rollRemainsItem(rng, grade, excluded, opts) {
    const { Rng, EntityModel } = window.Game;
    const table = window.Game.RemainsTable;
    const o = opts || {};
    const free = (e) => !(excluded || []).includes(e.itemId);
    const of = (category, rarity) => (category === 'ingredient' ? ingredientEntries(o.ingredients).filter(free)
      : entriesAt(grade, (e, d) => free(e) && lootCategory(d) === category && (!rarity || (d.rarity || 'common') === rarity)));
    const categories = Object.keys(table.categories).filter((c) => (!o.categories || o.categories.includes(c)) && of(c).length > 0); // (`o.categories`: only these)
    if (categories.length === 0) return null;
    const category = Rng.weighted(rng, categories, (c) => table.categories[c]);
    if (category === 'ingredient') return EntityModel.newStack(Rng.weighted(rng, of(category), (e) => e.weight).itemId, Rng.randInt(rng, table.ingredientQuantity.min, table.ingredientQuantity.max));
    if (category === 'consumable') return found(rng, Rng.weighted(rng, of(category), (e) => e.weight * droughtFactor(o.drought, e.itemId))); // (what has been missing weighs more)
    if (category === 'accessory') return found(rng, Rng.weighted(rng, of(category), (e) => e.weight)); // (as it is)
    if (category === 'wand') return foundWand(rng, Rng.weighted(rng, of(category), (e) => e.weight), grade, false); // (left by someone: 1 to 6 charges)
    const commons = of(category, 'common');
    const rares = of(category, 'rare');
    let quality = Rng.weighted(rng, Object.keys(table.quality), (q) => table.quality[q]);
    if (quality === 'rare' && rares.length === 0) quality = 'fine'; // no rare one of this category: of good make
    if (quality !== 'rare' && commons.length === 0) quality = 'rare'; // (only rare ones left: one of them)
    if (quality === 'rare') return found(rng, Rng.weighted(rng, rares, (e) => e.weight));
    const entry = Rng.weighted(rng, commons, (e) => e.weight);
    return found(rng, entry, quality === 'fine' ? rollFine(rng, entry.itemId) : null);
  }

  /**
   * `count` DIFFERENT items for a remains (rollRemainsItem; fewer if the table runs out at that grade). `opts`: `ingredients`, those of the region
   * ({ itemId: weight }, regions-data.js); `drought`, the floors without each kind of provision (run.drought, droughtFactor).
   */
  function rollRemainsItems(rng, grade, count, opts) {
    const picked = [];
    while (picked.length < count) {
      const item = rollRemainsItem(rng, grade, picked.map((p) => p.itemId), opts);
      if (!item) break;
      picked.push(item);
    }
    return picked;
  }

  /**
   * What a CHEST holds (design-doc §16): with `rareChance` one rare item (a weapon, a protection or an accessory), else `fineCount` DIFFERENT items of good
   * make (common weapons and protections, each with its bonus); when the table has no rare item at that grade, the items of good make. Never an
   * epic item. Always gold, `gold × T` (the grade of the region), and potions: one (two with `twoPotionsChance`), each drawn on its own among the
   * potions of the table at that grade with their weights (two of a kind make one stack of 2). Returns { gold, items }.
   */
  function rollChest(rng, grade) {
    const Rng = window.Game.Rng;
    const c = window.Game.Rules.generation.chest;
    const equipment = (rarity) => entriesAt(grade, (e, d) => (lootCategory(d) === 'weapon' || lootCategory(d) === 'protection') && (d.rarity || 'common') === rarity);
    const rares = equipment('rare').concat(entriesAt(grade, (e, d) => (lootCategory(d) === 'accessory' && d.rarity === 'rare') || lootCategory(d) === 'wand'));
    const items = [];
    if (Rng.chance(rng, c.rareChance) && rares.length > 0) {
      const entry = Rng.weighted(rng, rares, (e) => e.weight);
      items.push(lootCategory(window.Game.EntityModel.lookupItem(entry.itemId)) === 'wand' ? foundWand(rng, entry, grade, true) : found(rng, entry)); // a wand: full
    } else {
      const left = equipment('common');
      while (items.length < c.fineCount && left.length > 0) {
        const entry = Rng.weighted(rng, left, (e) => e.weight);
        left.splice(left.indexOf(entry), 1);
        items.push(found(rng, entry, rollFine(rng, entry.itemId)));
      }
    }
    const potions = entriesAt(grade, (e, d) => d.category === 'consumable' && window.Game.ItemAbilities.isUsable(d) && !window.Game.ItemAbilities.isAimed(d)); // (no arrows, throwables or kits)
    const count = Rng.chance(rng, c.twoPotionsChance) ? 2 : 1;
    for (let i = 0; i < count && potions.length > 0; i++) {
      const entry = Rng.weighted(rng, potions, (e) => e.weight);
      const same = items.find((s) => s.itemId === entry.itemId);
      if (same) same.quantity += 1; else items.push(window.Game.EntityModel.newStack(entry.itemId, 1));
    }
    if (Rng.chance(rng, c.tomeChance)) { // very rarely a tome (design-doc §5 «Libri»): any of them, equally likely
      const tomes = Object.keys(window.Game.ItemsData.consumables).filter((id) => window.Game.ItemsData.consumables[id].tome);
      if (tomes.length) items.push(window.Game.EntityModel.newStack(Rng.pick(rng, tomes), 1));
    }
    return { gold: Rng.randInt(rng, c.gold.min, c.gold.max) * grade, items };
  }

  /** The ingredients of a region as entries of a table ({ itemId, weight }); none for a region that lists none. */
  function ingredientEntries(ingredients) {
    return Object.keys(ingredients || {}).filter((id) => window.Game.EntityModel.lookupItem(id)).map((itemId) => ({ itemId, weight: ingredients[itemId] }));
  }

  /** The kind of provision an item is for the compensation (Rules.loot.drought.kinds: 'healing', 'repair'), or null. */
  function droughtKind(itemId) {
    const kinds = window.Game.Rules.loot.drought.kinds;
    return Object.keys(kinds).find((k) => kinds[k].includes(itemId)) || null;
  }

  /** How much more an item weighs after `drought[kind]` floors without its kind (design-doc §16 «Compensazione»): 1 + step × floors. */
  function droughtFactor(drought, itemId) {
    const kind = droughtKind(itemId);
    return kind && drought ? 1 + window.Game.Rules.loot.drought.step * (drought[kind] || 0) : 1;
  }

  /** A new floor of dungeon: one floor more without each kind of provision (run.drought, kept with the run). */
  function advanceDrought(run) {
    if (!run.drought) run.drought = {};
    Object.keys(window.Game.Rules.loot.drought.kinds).forEach((k) => { run.drought[k] = (run.drought[k] || 0) + 1; });
  }

  /** Some loot came up (`items`, stacks): a kind of provision among them is no longer missing. */
  function noteFound(run, items) {
    (items || []).forEach((s) => { const kind = droughtKind(s.itemId); if (kind && run.drought) run.drought[kind] = 0; });
  }

  /**
   * What a SUPPLY CRATE holds (design-doc §16, data/loot-table-data.js SupplyTable): `draws` provisions by weight — the items of the table at grade
   * `grade` (a tiered potion never above it), each weighing more after floors without its kind (`opts.drought`), or the ingredients of the region
   * (`opts.ingredients`); two of a kind make one stack — then, with `equipmentChance`, one common weapon or protection as in the remains (worn,
   * sometimes of good make). No gold. Returns { gold: 0, items }.
   */
  function rollCrate(rng, grade, opts) {
    const { Rng, EntityModel } = window.Game;
    const table = window.Game.SupplyTable;
    const o = opts || {};
    const items = (table.items || []).map((e) => {
      const data = EntityModel.lookupItem(e.itemId);
      const factor = data ? tierFactor(data.tier, grade, true) : 0;
      return factor > 0 ? Object.assign({}, e, { weight: e.weight * factor * droughtFactor(o.drought, e.itemId) }) : null;
    }).filter(Boolean);
    const ingredients = ingredientEntries(o.ingredients);
    const choices = items.concat(ingredients.length ? [{ ingredients: true, weight: table.ingredients }] : []);
    const out = [];
    const add = (stack) => EntityModel.addToStacks(out, stack.itemId, stack.quantity, stack);
    for (let i = 0; i < table.draws && choices.length > 0; i++) {
      const pick = Rng.weighted(rng, choices, (e) => e.weight);
      if (pick.ingredients) add(EntityModel.newStack(Rng.weighted(rng, ingredients, (e) => e.weight).itemId, Rng.randInt(rng, table.ingredientQuantity.min, table.ingredientQuantity.max)));
      else add(found(rng, pick));
    }
    if (Rng.chance(rng, table.equipmentChance)) {
      const gear = rollRemainsItem(rng, grade, [], { categories: ['weapon', 'protection'] });
      if (gear) add(gear);
    }
    return { gold: 0, items: out };
  }

  /**
   * Adds `bundle` ({gold, items}) to the loot on the ground at `cellKey` — never replaces what is already there
   * (two things dropping on one cell keep both). Same item with the same wear = one stack.
   */
  function mergeInto(run, cellKey, bundle) {
    let target = run.loot[cellKey];
    if (!target) {
      target = { gold: 0, items: [] };
      run.loot[cellKey] = target;
    }
    target.gold += bundle.gold || 0;
    (bundle.items || []).forEach((item) => {
      window.Game.EntityModel.addToStacks(target.items, item.itemId, item.quantity, item); // a worn (or fine) item stays apart from a new one
    });
    return target;
  }

  /** Leaves `quantity` of an item (with its instance part: wear, make) on the loot of the cell `col,row`, merging into what is already there. */
  function dropOnCell(run, col, row, itemId, quantity, part) {
    const { EntityModel, HexGrid } = window.Game;
    const cellKey = HexGrid.key(col, row);
    if (!run.loot[cellKey]) run.loot[cellKey] = { gold: 0, items: [] };
    EntityModel.addToStacks(run.loot[cellKey].items, itemId, quantity, part);
  }

  /**
   * The part of a new item of GOOD MAKE (design-doc §5): quality 'fine' and a bonus drawn by weight among those of its category
   * (data/item-affixes-data.js); a resistance bonus also draws its damage type, all equally likely. Null for an item that cannot be fine
   * (not a common weapon or protection).
   */
  function rollFine(rng, itemId) {
    const { EntityModel, Rng, ItemAffixesData, Rules } = window.Game;
    const category = EntityModel.fineCategory(EntityModel.lookupItem(itemId));
    if (!category) return null;
    const affix = Rng.weighted(rng, Object.values(ItemAffixesData).filter((a) => a.category === category), (a) => a.weight);
    const part = { quality: 'fine', affix: affix.id };
    if (affix.resist !== undefined) part.affixType = Rng.pick(rng, Object.keys(Rules.damageColors));
    return part;
  }

  window.Game.LootEngine = { tierFactor, wandTier, foundWand, lootCategory, entriesAt,
    rollFine,
    dropOnCell, generateLoot, isEmpty, rollRemainsItem, rollRemainsItems, rollChest, rollCrate, mergeInto, advanceDrought, noteFound, droughtFactor };
})();
