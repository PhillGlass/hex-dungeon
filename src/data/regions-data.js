/**
 * regions-data.js
 *
 * Pure data for the REGIONS of the descent (design-doc §2 "Piani e regioni"), in their fixed order: the first region is floors 1–3 and its
 * mini town 4, the second 5–7 and its town 8, and so on (level/regions.js); after the last one the descent starts again from the first, identical. Each
 * region is unique and makes the difficulty of its floors: the next one has different, stronger creatures. Its grade `T` is its place in
 * the order (1, 2, 3…).
 *
 *   name     what the player reads: the title of its floors ("Floor 4 · Fungal Caverns")
 *   theme    the look of its floors (themes-data.js); several regions may share a theme
 *   enemies  its creatures and how often each comes up ({ enemyId: weight }): the population of its floors and of its secret area
 *            is drawn from these only
 *   town     the name of its mini town (design-doc §2 «Mini town»): the title of that floor
 *   boss     (optional) the enemy that guards the exit of its 3rd floor, with its escort (design-doc §9; its data says `boss: true` and
 *            `escort { size {min, max}, packWith }`)
 */

window.Game = window.Game || {};

window.Game.RegionsData = [
  {
    id: 'fungal_caverns', town: 'Sporelight Camp', name: 'Fungal Caverns', theme: 'fungal_cavern',
    enemies: { goblin_raider: 3, goblin_archer: 2, goblin_shaman: 1, dungeon_rat: 3, cave_spider: 2, giant_crab: 2 },
    boss: 'grukk',
  },
  {
    id: 'mud_hollow', town: 'Mudgut Outpost', name: 'Mudgut Hollow', theme: 'mud_hollow', // the muddy warrens of an orc tribe, and the goblins they keep as slaves
    enemies: { orc: 3, warg: 2, acid_slime: 2, goblin_raider: 1, goblin_archer: 1 },
    boss: 'ogre',
  },
  {
    id: 'forgotten_crypts', town: 'Candlewake Refuge', name: 'Forgotten Crypts', theme: 'crypt', // the dead, and the cult of the necromancer who raises them
    enemies: { skeleton_warrior: 3, skeleton_archer: 2, ghoul: 2, specter: 1, cultist: 2 },
    boss: 'velkhar',
  },
];
