/**
 * item-affixes-data.js
 *
 * The bonuses of an item of GOOD MAKE (design-doc §5 «Buona fattura», catalog C.6): a weapon or a protection of good make is the
 * same item with rarity 'fine' and ONE of these bonuses, drawn by weight among those of its category when the item is made and kept with
 * it (its instance part: engine/entities EntityModel.instancePart). Adding a bonus is adding an entry.
 *
 *   category   'weapon' (an item with weapon dice) or 'protection' (armor and shields: an item with absorption)
 *   weight     how often it comes up among those of its category
 *   label      what the item's card says; `{type}` is the damage type drawn for it
 *   weapon     what it does to the blows of THAT weapon only: `damage` (added to the dice), `absorbPierce` (points of the target's absorption
 *              ignored, after the percentages), `attackSpeed` (a share of speed of that weapon's attacks, design-doc §4)
 *   item       what it does to the item itself: `absorption` (added), `weightMult` (its weight ×)
 *   resist     a share of resistance to a damage type drawn when the item is made (`affixType`), for whoever wears it
 */

window.Game = window.Game || {};

window.Game.ItemAffixesData = {
  keen: { id: 'keen', category: 'weapon', weight: 1, label: '+1 damage', weapon: { damage: 1 } },
  piercing: { id: 'piercing', category: 'weapon', weight: 1, label: 'Ignores 1 absorption', weapon: { absorbPierce: 1 } },
  balanced: { id: 'balanced', category: 'weapon', weight: 1, label: '\u221210% attack time', weapon: { attackSpeed: 0.2 } },
  reinforced: { id: 'reinforced', category: 'protection', weight: 1, label: '+1 absorption', item: { absorption: 1 } },
  lightened: { id: 'lightened', category: 'protection', weight: 1, label: '\u221210% weight', item: { weightMult: 0.9 } },
  warded: { id: 'warded', category: 'protection', weight: 1, label: '+10% {type} resistance', resist: 0.1 },
};
