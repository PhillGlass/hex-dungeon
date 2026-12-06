/**
 * shop-commands.js
 *
 * Trading and the chest of the mini town (design-doc §5 «Negozi, armaiolo e baule»), added to `Game.Commands`. A shop is named by `ref`:
 * `{ visit, shopId }`, its stock being the one of that pass through a region (ShopEngine.stockOf). Out of combat only, at no time (as changing
 * equipment out of a fight), and only next to the person of that shop (or to the stash) on the active map. Every command returns
 * `{ ok, reason? }` and writes a line in the log.
 *
 *   buyItem(run, ref, itemId, part, quantity)     from the stock into the backpack: the price × quantity in gold, within the carry limit
 *   sellItem(run, ref, itemId, part, quantity)    from the backpack (never what is worn) to a shop that buys it, at ItemValue.sellPrice; it stays
 *                                                 in the stock, with its wear, and can be bought back at its price
 *   shopRepair(run, ref, where, itemId, part)     at a shop with the 'repair' service: one item (a slot key, or 'backpack' with the pile) to its
 *                                                 maximum, broken ones too, for ItemValue.repairCost
 *   shopRepairAll(run, ref)                       everything at once, only if the gold pays for it all
 *   learnRecipe(run, ref, recipeId)               a recipe the shop teaches: its price; the hero knows it from now on (design-doc §5 «Alchimia»)
 *   stashDeposit(run, itemId, part, quantity)     from the backpack into the chest (run.stash: unlimited, no gold, kept with the hero)
 *   stashWithdraw(run, itemId, part, quantity)    from the chest into the backpack, within the carry limit
 *
 * Depends on: entity-model, item-value, shop-engine, event-log, data/shops-data.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const log = (run, text) => G().Events.log(run, text, 'info');
  const fail = (reason) => ({ ok: false, reason });
  const count = (q) => (Number.isInteger(q) && q > 0 ? q : 1);

  function nameOf(itemId, part, quantity) {
    const EM = G().EntityModel;
    const name = EM.itemName(EM.lookupItem(itemId), part);
    return quantity > 1 ? `${quantity} × ${name}` : name;
  }

  /** Whether the character stands next to an object of the active map that `match(objectData)` accepts (a person of a shop, the stash). */
  function nextTo(run, match) {
    const { HexGrid, Level } = G();
    const c = run.character;
    return HexGrid.neighbors(c.col, c.row).some((n) => { const data = Level.objectOf(Level.getCell(run.level, n.col, n.row)); return !!data && match(data); });
  }

  /** The stock and the data of the shop `ref`, or a reason: only the shop of this pass, and only next to its person (design-doc §5). */
  function shopAt(run, ref) {
    if (run.mode === 'combat') return { reason: 'Not in combat' };
    const stock = ref && ref.visit === G().Regions.visitOf(run.floor) ? G().ShopEngine.stockOf(run, ref.visit, ref.shopId) : null;
    if (!stock || !nextTo(run, (d) => d.shop === ref.shopId)) return { reason: 'No shop here' };
    return { stock, shop: G().ShopsData[stock.shopId] };
  }

  /** Why the stash cannot be used now, or null: a fight, or the character is not next to it. */
  function stashBlocker(run) {
    if (run.mode === 'combat') return 'Not in combat';
    if (!nextTo(run, (d) => d.id === 'stash')) return 'No stash here';
    return null;
  }

  function buyItem(run, ref, itemId, part, quantity) {
    const { EntityModel: EM, ItemValue } = G();
    const at = shopAt(run, ref);
    if (at.reason) return fail(at.reason);
    const c = run.character;
    const q = count(quantity);
    const stack = EM.findStack(at.stock.items, itemId, part);
    if (!stack || stack.quantity < q) return fail('Not in stock');
    const p = EM.instancePart(stack);
    const cost = ItemValue.price(itemId, p) * q;
    if (c.gold < cost) return fail('Not enough gold');
    if (EM.maxQuantityThatFits(c, itemId, q, p) < q) return fail('Too heavy');
    EM.removeFromStacks(at.stock.items, itemId, q, p);
    EM.addToInventory(c, itemId, q, p);
    c.gold -= cost;
    log(run, `You buy ${nameOf(itemId, p, q)} for ${cost} gold.`);
    return { ok: true, cost };
  }

  function sellItem(run, ref, itemId, part, quantity) {
    const { EntityModel: EM, ItemValue, ShopEngine } = G();
    const at = shopAt(run, ref);
    if (at.reason) return fail(at.reason);
    const c = run.character;
    const q = count(quantity);
    const stack = EM.findStack(c.inventory, itemId, part);
    if (!stack || stack.quantity < q) return fail('Not in the backpack');
    if (!ShopEngine.buys(at.shop, EM.lookupItem(itemId))) return fail('Not bought here');
    const p = EM.instancePart(stack);
    const gain = ItemValue.sellPrice(itemId, p) * q;
    EM.removeFromInventory(c, itemId, q, p);
    EM.addToStacks(at.stock.items, itemId, q, p);
    c.gold += gain;
    log(run, `You sell ${nameOf(itemId, p, q)} for ${gain} gold.`);
    return { ok: true, gain };
  }

  /** Brings one repair-list entry to its maximum (its cost already paid). */
  function mend(c, entry) {
    const EM = G().EntityModel;
    const max = EM.lookupItem(entry.itemId).durabilityMax;
    if (entry.where === 'backpack') {
      EM.removeFromInventory(c, entry.itemId, 1, entry.part);
      EM.addToInventory(c, entry.itemId, 1, Object.assign({}, entry.part, { durability: max }));
    } else c.equipment[entry.where].durability = max;
  }

  function repairShop(run, ref) {
    const at = shopAt(run, ref);
    if (at.reason) return at;
    if (!(at.stock.services || []).includes('repair')) return { reason: 'No repairs here' };
    return at;
  }

  function shopRepair(run, ref, where, itemId, part) {
    const EM = G().EntityModel;
    const at = repairShop(run, ref);
    if (at.reason) return fail(at.reason);
    const c = run.character;
    const wanted = JSON.stringify(EM.instancePart(part || {}));
    const entry = G().ShopEngine.repairList(c).find((e) => e.where === where && (where !== 'backpack' || (e.itemId === itemId && JSON.stringify(e.part) === wanted)));
    if (!entry) return fail('Nothing to repair');
    if (c.gold < entry.cost) return fail('Not enough gold');
    c.gold -= entry.cost;
    mend(c, entry);
    log(run, `${at.shop.name} repairs ${entry.name} for ${entry.cost} gold.`);
    return { ok: true, cost: entry.cost };
  }

  function shopRepairAll(run, ref) {
    const at = repairShop(run, ref);
    if (at.reason) return fail(at.reason);
    const c = run.character;
    const list = G().ShopEngine.repairList(c);
    if (list.length === 0) return fail('Nothing to repair');
    const cost = list.reduce((sum, e) => sum + e.cost, 0);
    if (c.gold < cost) return fail('Not enough gold');
    c.gold -= cost;
    list.forEach((e) => mend(c, e));
    log(run, `${at.shop.name} repairs everything for ${cost} gold.`);
    return { ok: true, cost };
  }

  /** LEARN a recipe the shop teaches (design-doc §5 «Alchimia»): its price in gold; it is the hero's from now on and leaves the shop. */
  function learnRecipe(run, ref, recipeId) {
    const at = shopAt(run, ref);
    if (at.reason) return fail(at.reason);
    const recipe = G().RecipesData[recipeId];
    if (!recipe || !(at.stock.recipes || []).includes(recipeId)) return fail('Not taught here');
    if (G().Alchemy.knows(run, recipeId)) return fail('Already known');
    const c = run.character;
    if (c.gold < recipe.price) return fail('Not enough gold');
    c.gold -= recipe.price;
    run.recipes = (run.recipes || []).concat([recipeId]);
    at.stock.recipes = at.stock.recipes.filter((id) => id !== recipeId);
    log(run, `You learn to make ${G().EntityModel.lookupItem(recipe.makes).name} for ${recipe.price} gold.`);
    return { ok: true, cost: recipe.price };
  }

  function stashDeposit(run, itemId, part, quantity) {
    const EM = G().EntityModel;
    const blocked = stashBlocker(run);
    if (blocked) return fail(blocked);
    const c = run.character;
    const q = count(quantity);
    const stack = EM.findStack(c.inventory, itemId, part);
    if (!stack || stack.quantity < q) return fail('Not in the backpack');
    const p = EM.instancePart(stack);
    run.stash = run.stash || [];
    EM.removeFromInventory(c, itemId, q, p);
    EM.addToStacks(run.stash, itemId, q, p);
    log(run, `You put ${nameOf(itemId, p, q)} in the chest.`);
    return { ok: true };
  }

  function stashWithdraw(run, itemId, part, quantity) {
    const EM = G().EntityModel;
    const blocked = stashBlocker(run);
    if (blocked) return fail(blocked);
    const c = run.character;
    const q = count(quantity);
    const stack = EM.findStack(run.stash || [], itemId, part);
    if (!stack || stack.quantity < q) return fail('Not in the chest');
    const p = EM.instancePart(stack);
    if (EM.maxQuantityThatFits(c, itemId, q, p) < q) return fail('Too heavy');
    EM.removeFromStacks(run.stash, itemId, q, p);
    EM.addToInventory(c, itemId, q, p);
    log(run, `You take ${nameOf(itemId, p, q)} from the chest.`);
    return { ok: true };
  }

  window.Game.Commands = Object.assign(window.Game.Commands || {}, {
    buyItem, sellItem, shopRepair, shopRepairAll, learnRecipe, stashDeposit, stashWithdraw,
  });
})();
