/**
 * shops-data.js
 *
 * The people who trade (design-doc §5 «Negozi, armaiolo e baule»): the three shops of the mini town and the merchant of the merchant's room.
 * Pure data: engine/shop-engine.js draws their goods, engine/shop-commands.js trades. Each:
 *  - kinds: what it sells, by the kind of an item (ShopEngine.kindOf): weapon, protection, ammunition, tool (the repair kit, the net, the caltrops),
 *    potion, throwable (the alchemist's: the fire flasks), unguent, accessory, wand, ingredient
 *  - buys: 'kinds' (only what it sells) or 'all' (anything that has a value)
 *  - fixed: goods it always has, never endless: { itemId, quantity: {min, max}, chance? } (chance: it may not have them; default always).
 *    An item with a tier above the grade of the shop is left out
 *  - random: how many other items, all different, drawn by weight from the loot table (data/loot-table-data.js) among its kinds at the grade
 *    of the shop, never epic; `quality`: for weapons and protections, the weights of common / of good make / rare (as the remains, design-doc §16)
 *  - condition: 'new' (100%, wands full) or 'used' (wear and charges as the remains of an adventurer, design-doc §16)
 *  - services: { serviceId: chance } — 'repair' (to 100%, broken items too)
 *  - ingredients (optional): how many different ingredients it sells and how many of each, among those of its grade or below (ShopEngine.ingredientGrade)
 *  - teaches (optional): how many recipes it can teach (design-doc §5 «Alchimia»), drawn among those of its grade or below the hero does not know
 *  - variants (instead of all the rest): the shops it can be, one drawn when its goods are (the merchant of the room)
 * The numbers are first guesses (design-doc §18).
 */

window.Game = window.Game || {};

window.Game.ShopsData = {
  armourer: {
    id: 'armourer', name: 'Armourer',
    kinds: ['weapon', 'protection', 'ammunition', 'tool'], buys: 'kinds',
    fixed: [
      { itemId: 'wooden_arrows', quantity: { min: 20, max: 30 } },
      { itemId: 'repair_kit', quantity: { min: 3, max: 5 } },
    ],
    random: { count: { min: 6, max: 8 }, quality: { common: 65, fine: 30, rare: 5 } },
    condition: 'new',
    services: { repair: 1 },
  },
  alchemist: {
    id: 'alchemist', name: 'Alchemist',
    kinds: ['potion', 'throwable', 'unguent', 'ingredient'], buys: 'kinds',
    fixed: [
      { itemId: 'health_potion', quantity: { min: 4, max: 6 } },
      { itemId: 'greater_health_potion', quantity: { min: 2, max: 4 } },
      { itemId: 'mana_potion', quantity: { min: 3, max: 5 } },
      { itemId: 'greater_mana_potion', quantity: { min: 2, max: 3 } },
      { itemId: 'antidote', quantity: { min: 2, max: 3 } },
    ],
    random: { count: { min: 6, max: 8 } },
    ingredients: { count: { min: 4, max: 6 }, quantity: { min: 2, max: 5 } },
    teaches: { min: 1, max: 2 },
    condition: 'new',
    services: {},
  },
  arcanist: {
    id: 'arcanist', name: 'Arcanist',
    kinds: ['accessory', 'wand'], buys: 'kinds',
    fixed: [],
    random: { count: { min: 3, max: 4 } }, // few, and dear: each visit is a chance (design-doc §5 «Negozi»)
    condition: 'new',
    services: {},
  },
  // The merchant of the merchant's room: a little of everything, worn, and he buys anything. He is of a kind drawn when his goods are (design-doc §5):
  // an alchemist (ingredients too, and he teaches a recipe) or a smith (he repairs).
  merchant: { id: 'merchant', name: 'Merchant', variants: ['merchant_alchemist', 'merchant_smith'] },
  merchant_alchemist: {
    id: 'merchant_alchemist', name: 'Merchant',
    kinds: ['weapon', 'protection', 'ammunition', 'tool', 'potion', 'throwable', 'unguent', 'accessory', 'wand', 'ingredient'], buys: 'all',
    fixed: [{ itemId: 'health_potion', quantity: { min: 1, max: 2 }, chance: 0.5 }],
    random: { count: { min: 3, max: 5 }, quality: { common: 75, fine: 20, rare: 5 } },
    ingredients: { count: { min: 2, max: 3 }, quantity: { min: 1, max: 3 } },
    teaches: { min: 1, max: 1 },
    condition: 'used',
    services: {},
  },
  merchant_smith: {
    id: 'merchant_smith', name: 'Merchant',
    kinds: ['weapon', 'protection', 'ammunition', 'tool', 'potion', 'throwable', 'unguent', 'accessory', 'wand'], buys: 'all',
    fixed: [
      { itemId: 'repair_kit', quantity: { min: 1, max: 1 }, chance: 0.6 },
      { itemId: 'wooden_arrows', quantity: { min: 6, max: 12 }, chance: 0.4 },
    ],
    random: { count: { min: 3, max: 5 }, quality: { common: 75, fine: 20, rare: 5 } },
    condition: 'used',
    services: { repair: 1 },
  },
};
