/**
 * alchemy-engine.js
 *
 * The alchemy of the character (design-doc §5 «Alchimia e unguenti»): what it knows, what its ingredients give, what it can make, and the one command
 * that makes it (`Commands.craft`). Recipes and essences are data (data/alchemy-data.js); the essences of an ingredient are in its item data.
 *
 *   knows(run, recipeId)          whether the hero knows the recipe (`run.recipes`, kept with the hero: data/rules-data.js startingRecipes for a new one)
 *   essencesOf(itemId)            { essenceId: count } of an ingredient ({} for anything else)
 *   bank(character)               the essences of every ingredient in the backpack, added up: { essenceId: count }
 *   plan(stacks, recipe)          the ingredients one making of `recipe` uses, chosen by the rule of the design-doc: precise ingredients first, then for
 *                                 each essence those of a single essence, then those of two, last those worth double; a search with backtracking when
 *                                 that greedy order is not enough. [{ itemId, part, quantity }] or null when it cannot be made
 *   timesCraftable(character, recipeId)   how many times it can be made in a row from the backpack (at most Rules.alchemy.maxBatch)
 *   cheapestPurchase(recipe)      the least gold that buys the ingredients of one making, any ingredient of the game at its value (the test against
 *                                 buying to make and sell: design-doc §5)
 *   craft(run, recipeId, quantity)   the command: out of combat, a known recipe, the ingredients there, the product fitting the carry limit; uses the
 *                                 ingredients, puts the product in the backpack, Rules.alchemy.craftSeconds each. { ok, made?, reason? }
 *   cleanRecipes(list)            the known recipes of a save, as the game can use them (unknown ids dropped; the starting ones always there)
 *   coatableHands(character)      the hands holding a weapon an unguent can go on; unguentBlocker(run, from, hand): why not now, or null
 *   applyUnguent(run, from, hand) the command: an unguent from a quick slot or the backpack on the weapon in `hand` (design-doc §5)
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const MAX_BATCH = 99;

  const knows = (run, recipeId) => (run.recipes || []).includes(recipeId);

  function essencesOf(itemId) {
    const data = G().EntityModel.lookupItem(itemId);
    return (data && data.category === 'ingredient' && data.essences) || {};
  }

  function bank(character) {
    const out = {};
    (character.inventory || []).forEach((s) => {
      const e = essencesOf(s.itemId);
      Object.keys(e).forEach((k) => { out[k] = (out[k] || 0) + e[k] * s.quantity; });
    });
    return out;
  }

  /** The order in which ingredients are spent for an essence: a single essence first, then two different ones, last one worth double; then the cheaper. */
  function rank(itemId) {
    const e = essencesOf(itemId);
    const counts = Object.values(e);
    const tier = counts.some((n) => n >= 2) ? 2 : counts.length >= 2 ? 1 : 0;
    return [tier, (G().EntityModel.lookupItem(itemId) || {}).value || 0];
  }
  const byRank = (a, b) => { const ra = rank(a.itemId), rb = rank(b.itemId); return ra[0] - rb[0] || ra[1] - rb[1]; };

  function plan(stacks, recipe) {
    const pool = stacks.filter((s) => s.quantity > 0).map((s) => ({ itemId: s.itemId, part: G().EntityModel.instancePart(s), left: s.quantity }));
    const used = [];
    const take = (entry, n) => { entry.left -= n; const u = used.find((x) => x.entry === entry); if (u) u.quantity += n; else used.push({ entry, quantity: n }); };
    // precise ingredients first
    const items = recipe.needs.items || {};
    for (const itemId of Object.keys(items)) {
      let need = items[itemId];
      pool.filter((p) => p.itemId === itemId).forEach((p) => { const n = Math.min(p.left, need); if (n > 0) { take(p, n); need -= n; } });
      if (need > 0) return null;
    }
    const need = Object.assign({}, recipe.needs.essences || {});
    const candidates = pool.filter((p) => Object.keys(essencesOf(p.itemId)).length > 0).sort(byRank);
    // search: cover the essences one by one, the essence with fewest providers first; each step tries the providers in rank order
    function solve() {
      const missing = Object.keys(need).filter((k) => need[k] > 0);
      if (missing.length === 0) return true;
      const providers = (k) => candidates.filter((p) => p.left > 0 && essencesOf(p.itemId)[k]);
      missing.sort((a, b) => providers(a).length - providers(b).length);
      const k = missing[0];
      for (const p of providers(k)) {
        const e = essencesOf(p.itemId);
        take(p, 1);
        Object.keys(e).forEach((x) => { if (need[x] !== undefined) need[x] -= e[x]; });
        if (solve()) return true;
        Object.keys(e).forEach((x) => { if (need[x] !== undefined) need[x] += e[x]; });
        p.left += 1;
        const u = used.find((x) => x.entry === p); u.quantity -= 1; if (u.quantity === 0) used.splice(used.indexOf(u), 1);
      }
      return false;
    }
    if (!solve()) return null;
    return used.map((u) => Object.assign({ itemId: u.entry.itemId, part: u.entry.part, quantity: u.quantity }));
  }

  /** A copy of the backpack's stacks, with `planUsed` taken away. */
  function without(stacks, planUsed) {
    const copy = stacks.map((s) => Object.assign({}, s));
    planUsed.forEach((u) => { const s = copy.find((x) => x.itemId === u.itemId && G().EntityModel.hasPart(x, u.part)); s.quantity -= u.quantity; });
    return copy.filter((s) => s.quantity > 0);
  }

  function timesCraftable(character, recipeId) {
    const recipe = G().RecipesData[recipeId];
    if (!recipe) return 0;
    let stacks = (character.inventory || []).map((s) => Object.assign({}, s));
    let n = 0;
    while (n < MAX_BATCH) {
      const p = plan(stacks, recipe);
      if (!p) break;
      stacks = without(stacks, p);
      n += 1;
    }
    return n;
  }

  function cheapestPurchase(recipe) {
    const { ItemsData } = G();
    const ingredients = Object.values(ItemsData.ingredients).filter((d) => d.essences && typeof d.value === 'number');
    let total = 0;
    Object.keys(recipe.needs.items || {}).forEach((id) => { total += (G().EntityModel.lookupItem(id).value || 0) * recipe.needs.items[id]; });
    // smallest cost covering the essence vector: a search over counts (the needs are small)
    const keys = Object.keys(recipe.needs.essences || {});
    const memo = new Map();
    function best(need) {
      const key = need.join(',');
      if (memo.has(key)) return memo.get(key);
      const i = need.findIndex((n) => n > 0);
      if (i < 0) return 0;
      let min = Infinity;
      ingredients.filter((d) => d.essences[keys[i]]).forEach((d) => {
        const next = need.map((n, j) => Math.max(0, n - (d.essences[keys[j]] || 0)));
        min = Math.min(min, d.value + best(next));
      });
      memo.set(key, min);
      return min;
    }
    return total + best(keys.map((k) => recipe.needs.essences[k]));
  }

  function craft(run, recipeId, quantity) {
    const { EntityModel: EM, Rules, RecipesData, TurnFlow, Events } = G();
    const c = run.character;
    const recipe = RecipesData[recipeId];
    if (!recipe || !knows(run, recipeId)) return { ok: false, reason: 'Unknown recipe' };
    if (run.mode === 'combat') return { ok: false, reason: 'Not in combat' };
    const want = Number.isInteger(quantity) && quantity > 0 ? quantity : 1;
    let made = 0;
    for (let i = 0; i < want; i++) {
      const p = plan(c.inventory, recipe);
      if (!p) { if (made === 0) return { ok: false, reason: 'Missing essences' }; break; }
      if (EM.maxQuantityThatFits(c, recipe.makes, 1, {}) < 1) { if (made === 0) return { ok: false, reason: 'Too heavy' }; break; }
      p.forEach((u) => EM.removeFromInventory(c, u.itemId, u.quantity, u.part));
      EM.addToInventory(c, recipe.makes, 1, {});
      TurnFlow.spendSeconds(run, Rules.alchemy.craftSeconds);
      made += 1;
    }
    const name = EM.lookupItem(recipe.makes).name;
    Events.log(run, `You make ${made > 1 ? made + ' × ' : ''}${name}.`, 'info');
    return { ok: true, made };
  }

  /** The hands holding a weapon an unguent can go on (not a shield, never the fists): ['hand1', 'hand2'] or fewer. */
  function coatableHands(character) {
    const EM = G().EntityModel;
    return ['hand1', 'hand2'].filter((h) => { const it = character.equipment[h]; return !!it && !!it.damageDice && !EM.isShield(it) && !it.natural; });
  }

  /** Why the unguent `from` cannot go on the weapon in `hand` now, or null. `from`: { slotKey } (a quick slot) or { itemId, part } (the backpack). */
  function unguentBlocker(run, from, hand) {
    const { Stats, Queries, EntityModel: EM, Rules } = G();
    const c = run.character;
    const item = from && from.slotKey ? c.equipment[from.slotKey] : from ? EM.findStack(c.inventory, from.itemId, from.part) : null;
    const data = item && EM.lookupItem(item.id || item.itemId);
    if (!data || !data.coating) return 'No unguent';
    if (!from.slotKey && run.mode === 'combat') return 'Not in combat'; // the backpack is out of reach in a fight: a quick slot is not
    if (run.status !== 'playing' || !c.alive) return 'Not now';
    if (run.mode === 'combat' && run.turnEngine.phase !== 'character') return 'Not your turn';
    if (Stats.hasFlag(c, 'stun')) return 'Stunned';
    if (!coatableHands(c).includes(hand)) return 'No weapon';
    if (!Queries.canAfford(run, Stats.quickSlotSeconds(c, Rules.alchemy.applySeconds))) return 'Not enough time';
    return null;
  }

  /**
   * APPLY an unguent (design-doc §5 «Alchimia»): from a quick slot (in combat too) or the backpack (out of combat), on the weapon in `hand`, in
   * Rules.alchemy.applySeconds (less with Quick Draw, Stats.quickSlotSeconds). It replaces the one that was there. One unguent is used.
   */
  function applyUnguent(run, from, hand) {
    const { EntityModel: EM, Rules, Stats, TurnFlow, Events } = G();
    const blocked = unguentBlocker(run, from, hand);
    if (blocked) return { ok: false, reason: blocked };
    const c = run.character;
    const unguentId = from.slotKey ? c.equipment[from.slotKey].id : from.itemId;
    const data = EM.lookupItem(unguentId);
    if (from.slotKey) EM.consumeFromQuickSlot(c, from.slotKey);
    else EM.removeFromInventory(c, from.itemId, 1, from.part);
    const weapon = c.equipment[hand];
    weapon.coating = unguentId;
    weapon.coatHits = data.coating.hits;
    TurnFlow.spendSeconds(run, Stats.quickSlotSeconds(c, Rules.alchemy.applySeconds));
    Events.log(run, `You put ${data.name} on ${weapon.name}: ${data.coating.hits} blows.`, 'info');
    TurnFlow.endTurnIfSpent(run);
    return { ok: true };
  }

  function cleanRecipes(list) {
    const known = (Array.isArray(list) ? list : []).filter((id) => typeof id === 'string' && G().RecipesData[id]);
    G().Rules.alchemy.startingRecipes.forEach((id) => { if (!known.includes(id)) known.unshift(id); });
    return known.filter((id, i) => known.indexOf(id) === i);
  }

  window.Game.Alchemy = { knows, essencesOf, bank, plan, timesCraftable, cheapestPurchase, craft, cleanRecipes, coatableHands, unguentBlocker };
  window.Game.Commands = Object.assign(window.Game.Commands || {}, { craft, applyUnguent });
})();
