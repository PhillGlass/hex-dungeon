/**
 * loot-table-data.js
 *
 * The table of random loot (catalog C.7): the items that a heap which is not an enemy's drop (the remains of an adventurer, a
 * chest) can hold. `weight` is how often it comes up at its full weight; WHERE it comes up is the item's own `tier` (items-data.js): never above
 * the grade T of the region, at full weight for T and T − 1, halved for every grade below that (Rules.loot.tierFalloff); a potion with a tier
 * does not fade below it, the antidote and the arrows have none and come up everywhere (engine/loot-engine.js entriesAt). The potions of the
 * table are also those of a chest (one, or two).
 * `quantity` (optional) is {min, max}. Only items that exist in items-data.js are listed; the rest of C.7 comes with the content phase.
 * Never an epic item: an epic item is unique (design-doc §5), no random source gives it.
 *
 * RemainsTable (design-doc §16): how the remains draw from it — first a category by weight (consumables: the potions and the arrows of the
 * table; weapons; protections: armor and shields; accessories: rings, necklaces, belts, boots), then, for a weapon or a protection, a quality by
 * weight: a common item, the same of good make, or a rare item of that category (of good make when the table has no rare one of it); an
 * accessory is drawn as it is (all rare, never of good make).
 */

window.Game = window.Game || {};

// Every item that exists today is here, equally likely (the table is for trying the game: the real weights come with the content phase). Wear: what is
// found has a random durability (Rules.randomDurabilityLoot, 55–100%): see engine/loot-engine.js.
window.Game.LootTable = [
  { itemId: 'health_potion', weight: 10 },
  { itemId: 'greater_health_potion', weight: 10 },
  { itemId: 'mana_potion', weight: 8 },
  { itemId: 'greater_mana_potion', weight: 8 },
  { itemId: 'antidote', weight: 5 },
  { itemId: 'potion_of_might', weight: 3 },
  { itemId: 'potion_of_stone_skin', weight: 3 },
  { itemId: 'potion_of_evasion', weight: 3 },
  { itemId: 'potion_of_warding', weight: 3 },
  { itemId: 'short_bow', weight: 20 },
  { itemId: 'long_bow', weight: 10 },
  { itemId: 'wooden_arrows', weight: 8, quantity: { min: 4, max: 12 } },
  { itemId: 'fire_flask', weight: 4, quantity: { min: 1, max: 2 } },
  { itemId: 'greater_fire_flask', weight: 4, quantity: { min: 1, max: 2 } },
  { itemId: 'net', weight: 3 },
  { itemId: 'repair_kit', weight: 12 },
  { itemId: 'caltrops_bag', weight: 3 },
  { itemId: 'venom_unguent', weight: 3 }, // the unguents (design-doc §5 «Alchimia»): found now and then, made by the character
  { itemId: 'fire_oil', weight: 2 },
  { itemId: 'serrated_paste', weight: 2 },
  { itemId: 'wand_of_fire', weight: 10 },
  { itemId: 'wand_of_frost', weight: 10 },
  { itemId: 'wand_of_lightning', weight: 6 },
  { itemId: 'wand_of_binding', weight: 6 },
  { itemId: 'long_sword', weight: 5 }, // (the hero starts with one)
  { itemId: 'axe', weight: 10 },
  { itemId: 'ancient_sword', weight: 10 },
  { itemId: 'bone_bow', weight: 10 },
  { itemId: 'dark_robes', weight: 10 },
  { itemId: 'wooden_shield', weight: 10 },
  { itemId: 'light_armor', weight: 10 },
  { itemId: 'leather_jerkin', weight: 10 },
  { itemId: 'heavy_armor', weight: 10 },
  { itemId: 'dagger', weight: 15 },
  { itemId: 'short_sword', weight: 10 },
  { itemId: 'cudgel', weight: 15 },
  { itemId: 'rapier', weight: 10 },
  { itemId: 'whip', weight: 10 },
  { itemId: 'studded_mace', weight: 10 },
  { itemId: 'greatsword', weight: 10 },
  { itemId: 'gnarled_staff', weight: 10 },
  { itemId: 'quarterstaff', weight: 10 },
  { itemId: 'ritual_dagger', weight: 10 },
  { itemId: 'ring_of_strength', weight: 10 },
  { itemId: 'ring_of_agility', weight: 10 },
  { itemId: 'ring_of_constitution', weight: 10 },
  { itemId: 'ring_of_intelligence', weight: 10 },
  { itemId: 'greater_ring_of_strength', weight: 10 },
  { itemId: 'greater_ring_of_agility', weight: 10 },
  { itemId: 'greater_ring_of_constitution', weight: 10 },
  { itemId: 'greater_ring_of_intelligence', weight: 10 },
  { itemId: 'ring_of_protection', weight: 10 },
  { itemId: 'amulet_of_life', weight: 10 },
  { itemId: 'arcane_amulet', weight: 10 },
  { itemId: 'greater_amulet_of_life', weight: 10 },
  { itemId: 'greater_arcane_amulet', weight: 10 },
  { itemId: 'amulet_of_warding', weight: 10 },
  { itemId: 'amulet_of_focus', weight: 10 },
  { itemId: 'leather_boots', weight: 10 },
  { itemId: 'elven_boots', weight: 10 },
  { itemId: 'boots_of_evasion', weight: 10 },
  { itemId: 'leather_belt', weight: 10 },
  { itemId: 'wanderers_belt', weight: 10 },
  { itemId: 'girdle_of_endurance', weight: 10 },
];

window.Game.RemainsTable = {
  categories: { consumable: 45, weapon: 35, protection: 20, ingredient: 15, accessory: 5, wand: 4 }, // ingredient: of its region (regions-data `ingredients`)
  quality: { common: 80, fine: 17, rare: 3 },
  ingredientQuantity: { min: 1, max: 2 },
};

/**
 * SupplyTable (design-doc §16 «Casse di provviste»): what a supply crate holds — `draws` items by weight from `items` (a potion with a tier never
 * above the grade of the region, as in the loot table; two of a kind make one stack), `ingredients` the weight of a draw of the ingredients of the
 * region (`ingredientQuantity` of one of them); then with `equipmentChance` one common weapon or protection, drawn as in the remains.
 */
window.Game.SupplyTable = {
  draws: 2,
  items: [
    { itemId: 'health_potion', weight: 30 },
    { itemId: 'greater_health_potion', weight: 15 },
    { itemId: 'repair_kit', weight: 25 },
    { itemId: 'mana_potion', weight: 10 },
    { itemId: 'greater_mana_potion', weight: 5 },
    { itemId: 'wooden_arrows', weight: 10, quantity: { min: 4, max: 12 } },
    { itemId: 'antidote', weight: 8 },
    { itemId: 'fire_flask', weight: 5 },
  ],
  ingredients: 25,
  ingredientQuantity: { min: 2, max: 3 },
  equipmentChance: 0.4,
};

