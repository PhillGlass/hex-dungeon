/**
 * item-value.js
 *
 * What an item costs, sells for and costs to repair (design-doc §5 «Negozi, armaiolo e baule»; roadmap-specs B.10 «Prezzi»). Pure
 * functions of the catalog (`value` in data/items-data.js), the instance part of a copy (entities/entity-model.js) and Rules.prices:
 *
 *   price(itemId, part)       the price of ONE unit as a shop sells it: the value × the good make × the durability (never under a minimum)
 *                             × for a wand its grade and the share of its charges left; at least 1. Null: not for sale (no value)
 *   sellPrice(itemId, part)   what the character gets for one unit: Rules.prices.sellRate of the price, rounded down, at least 1; or null
 *   repairPointPrice()        a point of durability at the armourer: repairFactor × a point of the repair kit (its value / Rules.repair.amount)
 *   repairCost(itemId, part)  bringing one copy back to its maximum, broken or not: the missing points × repairPointPrice(), rounded up; 0
 *                             when nothing is missing or the item does not wear
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  function price(itemId, part) {
    const { EntityModel, Rules, LootEngine } = G();
    const data = EntityModel.lookupItem(itemId);
    if (!data || typeof data.value !== 'number') return null;
    const p = EntityModel.instancePart(part);
    const r = Rules.prices;
    let v = data.value;
    if (p.quality === 'fine') v *= r.fineValueMult;
    if (data.category === 'wand') {
      v *= LootEngine.wandTier(p.power || 1);
      if (typeof p.charges === 'number' && data.maxCharges) v *= p.charges / data.maxCharges;
    }
    if (typeof data.durabilityMax === 'number' && typeof p.durability === 'number') {
      v *= Math.max(r.minDurabilityValue, Math.max(0, p.durability) / data.durabilityMax);
    }
    return Math.max(1, Math.round(v));
  }

  function sellPrice(itemId, part) {
    const full = price(itemId, part);
    return full === null ? null : Math.max(1, Math.floor(full * G().Rules.prices.sellRate));
  }

  function repairPointPrice() {
    const { Rules, EntityModel } = G();
    const kit = EntityModel.lookupItem(Rules.prices.repairKitItem);
    return (kit.value / Rules.repair.amount) * Rules.prices.repairFactor;
  }

  function repairCost(itemId, part) {
    const data = G().EntityModel.lookupItem(itemId);
    const p = G().EntityModel.instancePart(part);
    if (!data || typeof data.durabilityMax !== 'number' || typeof p.durability !== 'number') return 0;
    const missing = data.durabilityMax - Math.max(0, p.durability);
    if (missing <= 0) return 0;
    return Math.ceil(missing * repairPointPrice() - 1e-9);
  }

  window.Game.ItemValue = { price, sellPrice, repairPointPrice, repairCost };
})();
