/**
 * shop-engine.js
 *
 * The goods of the people who trade (design-doc §5 «Negozi, armaiolo e baule», data/shops-data.js). Pure functions, no commands (those are
 * engine/shop-commands.js):
 *
 *   kindOf(data)                 the kind of an item for the shops: weapon, protection, ammunition, tool, potion, throwable, unguent, accessory, wand,
 *                                ingredient, or null
 *   sells(shop, data)            whether a shop (its data) sells items of that kind
 *   buys(shop, data)             whether it buys it from the character (its kinds, or anything with a value; ingredients only a shop that has them among its kinds)
 *   rollStock(rng, shopId, grade, known)   a new stock: { shopId, grade, items: [stacks], services: [ids], recipes: [ids] } — for a shop with
 *                                `variants`, one of them (its id as `shopId`); fixed goods (each with its chance, never above the grade), then `random.count`
 *                                different items of its kinds from the loot table at that grade, new or used; ingredients of its grade or below; the
 *                                recipes it teaches (none `known`)
 *   ingredientGrade(itemId)      the grade an ingredient comes from (the first region that leaves it; 1 for the traps')
 *   stockOf(run, visit, shopId)  the stock of that shop in that pass through a region (run.secrets[visit].shops), or null
 *   openStock(run, visit, shopId, grade)   …drawn with run.rng the first time: it is kept with the hero (design-doc §5: dying does not renew it)
 *   repairList(character)        what can be repaired at a shop: every item that wears below its maximum, broken ones too, worn or in the backpack:
 *                                [{ where, itemId, part, name, icon, durability, cost }]
 *   cleanStacks(list)            the stacks of a saved list that the game still knows, each with a part it may have (a save is never trusted)
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  function kindOf(data) {
    if (!data) return null;
    if (data.shopKind) return data.shopKind; // (the net and the caltrops: the armourer's tools)
    const { ItemAbilities, LootEngine } = G();
    if (data.category === 'ammunition') return 'ammunition';
    if (data.category === 'ingredient') return 'ingredient';
    if (data.category === 'consumable') {
      if (data.repair) return 'tool';
      if (data.coating) return 'unguent';
      if (ItemAbilities.isAimed(data)) return 'throwable';
      if (ItemAbilities.isUsable(data)) return 'potion';
      return null;
    }
    const c = LootEngine.lootCategory(data);
    return c === 'weapon' || c === 'protection' || c === 'accessory' || c === 'wand' ? c : null;
  }

  const sells = (shop, data) => !!shop && shop.kinds.includes(kindOf(data));

  function buys(shop, data) {
    if (!shop || !data || typeof data.value !== 'number') return false;
    const kind = kindOf(data);
    if (kind === 'ingredient') return shop.kinds.includes('ingredient'); // only those who work them (design-doc §5 «Alchimia»)
    return shop.buys === 'all' || shop.kinds.includes(kind);
  }

  /** A stack of `itemId` as a shop has it: new (full durability, a wand full), or used (as the remains of an adventurer). */
  function shopStack(rng, entry, quantity, grade, condition, part) {
    const { EntityModel, LootEngine, Rules, Rng } = G();
    const data = EntityModel.lookupItem(entry.itemId);
    if (data.category === 'wand') return LootEngine.foundWand(rng, entry, grade, condition === 'new');
    const p = Object.assign({}, part || {});
    if (typeof data.durabilityMax === 'number') {
      const r = Rules.randomDurabilityLoot;
      p.durability = condition === 'new' ? data.durabilityMax : Rng.randInt(rng, r.min, r.max);
    }
    return EntityModel.newStack(entry.itemId, quantity, p);
  }

  /**
   * The grade of an ingredient (for what a shop sells): the place of the first region whose creatures leave it, 1 for what the traps give (they are
   * everywhere); an ingredient nobody leaves counts as the last grade.
   */
  function ingredientGrade(itemId) {
    const { RegionsData, EnemiesData, ObjectData } = G();
    if (Object.values(ObjectData).some((o) => o.trap && o.trap.ingredient === itemId)) return 1;
    for (let i = 0; i < RegionsData.length; i++) {
      const r = RegionsData[i];
      const ids = Object.keys(r.enemies || {}).concat(r.boss ? [r.boss] : []);
      if (ids.some((id) => EnemiesData[id] && (EnemiesData[id].lootTable || []).some((l) => l.itemId === itemId))) return i + 1;
    }
    return RegionsData.length;
  }

  function rollStock(rng, shopId, grade, known) {
    const { Rng, EntityModel, LootEngine } = G();
    const top = G().ShopsData[shopId];
    if (top.variants) return rollStock(rng, Rng.pick(rng, top.variants), grade, known); // (the merchant of the room: one of his kinds)
    const shop = top;
    const items = [];
    const add = (stack) => EntityModel.addToStacks(items, stack.itemId, stack.quantity, stack);
    // fixed goods
    (shop.fixed || []).forEach((f) => {
      const data = EntityModel.lookupItem(f.itemId);
      if (!data || (data.tier !== undefined && data.tier > grade)) return;
      if (f.chance !== undefined && !Rng.chance(rng, f.chance)) return;
      add(shopStack(rng, f, Rng.randInt(rng, f.quantity.min, f.quantity.max), grade, shop.condition));
    });
    // random goods: all different, never one of the fixed ones; weapons and protections by quality (a rare one only through it)
    const fixedIds = (shop.fixed || []).map((f) => f.itemId);
    const picked = [];
    const equipment = (d) => { const c = LootEngine.lootCategory(d); return c === 'weapon' || c === 'protection'; };
    const free = (e) => !fixedIds.includes(e.itemId) && !picked.includes(e.itemId);
    const count = shop.random ? Rng.randInt(rng, shop.random.count.min, shop.random.count.max) : 0;
    for (let i = 0; i < count; i++) {
      const pool = LootEngine.entriesAt(grade, (e, d) => free(e) && sells(shop, d) && !(equipment(d) && d.rarity === 'rare'));
      if (pool.length === 0) break;
      let entry = Rng.weighted(rng, pool, (e) => e.weight);
      let data = EntityModel.lookupItem(entry.itemId);
      let part = null;
      if (equipment(data) && shop.random.quality) {
        const q = shop.random.quality;
        let quality = Rng.weighted(rng, Object.keys(q), (k) => q[k]);
        if (quality === 'rare') {
          const category = LootEngine.lootCategory(data);
          const rares = LootEngine.entriesAt(grade, (e, d) => free(e) && d.rarity === 'rare' && LootEngine.lootCategory(d) === category);
          if (rares.length > 0) { entry = Rng.weighted(rng, rares, (e) => e.weight); data = EntityModel.lookupItem(entry.itemId); } else quality = 'fine';
        }
        if (quality === 'fine') part = LootEngine.rollFine(rng, entry.itemId);
      }
      picked.push(entry.itemId);
      const qty = entry.quantity ? Rng.randInt(rng, entry.quantity.min, entry.quantity.max) : 1;
      add(shopStack(rng, entry, qty, grade, shop.condition, part));
    }
    // ingredients (an alchemist): different ones, of its grade or below
    if (shop.ingredients) {
      const pool = Object.keys(G().ItemsData.ingredients).filter((id) => typeof G().ItemsData.ingredients[id].value === 'number' && ingredientGrade(id) <= grade);
      Rng.shuffle(rng, pool);
      pool.slice(0, Rng.randInt(rng, shop.ingredients.count.min, shop.ingredients.count.max))
        .forEach((id) => add(EntityModel.newStack(id, Rng.randInt(rng, shop.ingredients.quantity.min, shop.ingredients.quantity.max), {})));
    }
    // recipes it can teach: of its grade or below, never one the hero knows
    let recipes = [];
    if (shop.teaches) {
      const pool = Object.values(G().RecipesData).filter((r) => r.grade <= grade && !(known || []).includes(r.id)).map((r) => r.id);
      Rng.shuffle(rng, pool);
      recipes = pool.slice(0, Rng.randInt(rng, shop.teaches.min, shop.teaches.max));
    }
    const services = Object.keys(shop.services || {}).filter((s) => { const p = shop.services[s]; return p >= 1 || Rng.chance(rng, p); });
    return { shopId, grade, items, services, recipes };
  }

  function visitRecord(run, visit) {
    run.secrets = run.secrets || {};
    return run.secrets[visit] || null;
  }

  function stockOf(run, visit, shopId) {
    const rec = visitRecord(run, visit);
    return (rec && rec.shops && rec.shops[shopId]) || null;
  }

  function openStock(run, visit, shopId, grade) {
    const rec = visitRecord(run, visit);
    if (!rec) throw new Error('no record of the pass ' + visit);
    rec.shops = rec.shops || {};
    if (!rec.shops[shopId]) rec.shops[shopId] = rollStock(run.rng, shopId, grade, run.recipes);
    return rec.shops[shopId];
  }

  function repairList(character) {
    const { EntityModel, ItemValue } = G();
    const out = [];
    const consider = (where, data, part, name) => {
      if (!data || typeof data.durabilityMax !== 'number' || typeof part.durability !== 'number' || part.durability >= data.durabilityMax) return;
      const p = EntityModel.instancePart(part);
      out.push({ where, itemId: data.id, part: p, name, icon: data.icon, durability: part.durability, cost: ItemValue.repairCost(data.id, p) });
    };
    Object.keys(character.equipment || {}).forEach((key) => { const it = character.equipment[key]; if (it) consider(key, EntityModel.lookupItem(it.id), it, it.name); });
    (character.inventory || []).forEach((s) => { const d = EntityModel.lookupItem(s.itemId); if (d) consider('backpack', d, s, EntityModel.itemName(d, s)); });
    return out;
  }

  function cleanStacks(list) {
    const EM = G().EntityModel;
    if (!Array.isArray(list)) return [];
    const out = [];
    list.forEach((s) => {
      if (!s || typeof s.itemId !== 'string' || !EM.lookupItem(s.itemId) || !(Number.isFinite(s.quantity) && s.quantity > 0)) return;
      EM.addToStacks(out, s.itemId, Math.floor(s.quantity), EM.validPart(s.itemId, s));
    });
    return out;
  }

  window.Game.ShopEngine = { kindOf, ingredientGrade, sells, buys, rollStock, stockOf, openStock, repairList, cleanStacks };
})();
