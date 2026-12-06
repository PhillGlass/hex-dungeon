/**
 * alchemy-data.js
 *
 * Pure data of the alchemy (design-doc §5 «Alchimia e unguenti»): the ESSENCES that ingredients carry and the RECIPES the character can know.
 * engine/alchemy-engine.js reads them; the ingredients say their essences in data/items-data.js (`essences: { vital: 1 }`).
 *
 *   EssencesData  { id: { id, name, icon, color } }: what a recipe asks for, shown with its icon and colour
 *   RecipesData   { id: { id, makes, grade, price, needs: { essences: { id: count }, items?: { itemId: count } } } }
 *                 `makes`: the item it makes (one); `grade`: from which grade of goods an alchemist can teach it; `price`: what learning it
 *                 costs; `needs`: the essences (any ingredients that carry them) and, for a special recipe, precise ingredients
 * The character knows the recipes of `Rules.alchemy.startingRecipes` from the start. The numbers are first guesses (design-doc §18).
 */

window.Game = window.Game || {};

window.Game.EssencesData = {
  vital: { id: 'vital', name: 'Vital', icon: 'GiHeartDrop', color: '#E05252' },
  arcane: { id: 'arcane', name: 'Arcane', icon: 'GiCrystalShine', color: '#819EF3' },
  toxic: { id: 'toxic', name: 'Toxic', icon: 'GiPoisonBottle', color: '#84CC16' },
  fiery: { id: 'fiery', name: 'Fiery', icon: 'GiFlame', color: '#EA580C' },
  binding: { id: 'binding', name: 'Binding', icon: 'GiSpiderWeb', color: '#C9B79C' },
  sturdy: { id: 'sturdy', name: 'Sturdy', icon: 'GiStoneBlock', color: '#A8A29E' },
  swift: { id: 'swift', name: 'Swift', icon: 'GiFeather', color: '#FACC15' },
};

(function () {
  const R = {};
  const recipe = (makes, grade, price, essences, items) => { R[makes] = { id: makes, makes, grade, price, needs: { essences, items: items || {} } }; };
  // Grade 1: what the first town (and the merchants of the first region) can teach
  recipe('health_potion', 1, 50, { vital: 2, binding: 1 });
  recipe('mana_potion', 1, 50, { arcane: 2, binding: 1 });
  recipe('antidote', 1, 40, { toxic: 1, vital: 1 });
  recipe('potion_of_might', 1, 60, { fiery: 2, vital: 1 });
  recipe('potion_of_stone_skin', 1, 60, { sturdy: 2, binding: 1 });
  recipe('fire_flask', 1, 50, { fiery: 2, binding: 1 });
  recipe('venom_unguent', 1, 60, { toxic: 2, binding: 1 });
  // Grade 2: four essences (their products are worth twice as much: the bought ingredients stay above the selling price, design-doc §5)
  recipe('greater_health_potion', 2, 120, { vital: 3, arcane: 1 });
  recipe('greater_mana_potion', 2, 120, { arcane: 3, vital: 1 });
  recipe('potion_of_evasion', 2, 110, { swift: 2, arcane: 1, binding: 1 });
  recipe('potion_of_warding', 2, 110, { arcane: 2, sturdy: 1, binding: 1 });
  recipe('greater_fire_flask', 2, 120, { fiery: 3, binding: 1 });
  recipe('fire_oil', 2, 110, { fiery: 3, binding: 1 });
  recipe('serrated_paste', 2, 110, { swift: 2, toxic: 1, binding: 1 });
  window.Game.RecipesData = R;
})();
