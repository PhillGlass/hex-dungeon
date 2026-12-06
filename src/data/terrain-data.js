/**
 * terrain-data.js
 *
 * Pure data for the kinds of cell on the map. Adding a terrain is adding an
 * entry here (design-doc §2 "Terreno/ostacoli"); no engine or renderer code
 * names a terrain.
 *
 * TerrainData: what a cell is made of. `passable` (can be entered), `moveCost`
 * (seconds to enter it), `losReduction` (extra sight cost for a line that goes
 * THROUGH it), `blocksLoS` (a line cannot go through it). Chasm is the case that
 * is impassable and does NOT block sight. `tags` are what abilities and traits talk about ("faster on water",
 * "can cross a void"): a creature's movementModifiers match a tag, so no ability lists terrain ids. How often a terrain is placed on a floor is decided by the
 * theme of the floor (themes-data.js).
 *
 * FeatureData: special cells that sit on a floor cell (entrance, exit...).
 * They have no movement rules of their own, only a look.
 *
 * Look of both (how a cell is drawn — design-doc §2 "Aspetto delle celle" and §13):
 *   Placeholder (no picture loaded): `fill` colour plus `icon` (a game-icons key) in `iconColor`, a little
 *   lighter than the fill. `fill: null` keeps the default floor colour of the design system; the wall keeps
 *   its stripes (`pattern: 'wall'`) and has no icon.
 *   With pictures, in order of priority: the picture of the theme (assets/cells/themes/{theme}/{type}.png),
 *   then the default one (assets/cells/{type}.png), where `{type}` is the id of the entry. How a picture is
 *   laid out depends on `art`:
 *     'fill' (default)  it fills the cell, cropped to the hexagon (floor, remains, rubble, shallow water, chasm, stairs)
 *     'stand'           it stands ON the floor cell: fixed width (the width of the hexagon), any height, anchored at
 *                       the bottom of the hexagon (wall, pillar, thicket, fog; the fountain in objects-data.js)
 *   `coversEntities: true` (fog) draws a standing picture OVER the creatures of its cell and of the cells behind it
 *   instead of under them.
 */

window.Game = window.Game || {};

window.Game.TerrainData = {
  floor: {
    id: 'floor', name: 'Floor', description: 'Worn stone slabs. Normal movement cost.', tags: [],
    passable: true, moveCost: 1, losReduction: 0, blocksLoS: false,
    fill: null, icon: null, iconColor: null,
  },
  // A floor cell that holds loot (adventurer remains, design-doc §16): it behaves exactly like floor; only its look says there was someone here.
  remains: {
    id: 'remains', name: 'Adventurer Remains', description: 'What is left of a less lucky adventurer. Something may still be among the bones.', tags: [],
    passable: true, moveCost: 1, losReduction: 0, blocksLoS: false,
    fill: null, icon: 'GiCrossedBones', iconColor: '#b3a98f',
  },
  wall: {
    id: 'wall', name: 'Wall', description: 'Rock and brick. Impassable, blocks sight.', tags: ['solid'],
    passable: false, moveCost: 1, losReduction: 0, blocksLoS: true,
    fill: '#4D4A45', pattern: 'wall', icon: null, iconColor: null, art: 'stand',
  },
  rubble: {
    id: 'rubble', name: 'Rubble', description: 'Difficult terrain: movement cost ×1.25.', tags: ['difficult'],
    passable: true, moveCost: 1.25, losReduction: 0, blocksLoS: false,
    fill: '#33291F', icon: 'GiStonePile', iconColor: '#7d6e60',
  },
  shallow_water: {
    id: 'shallow_water', name: 'Shallow Water', description: 'Knee-deep water: movement cost ×2.', tags: ['water', 'difficult'],
    passable: true, moveCost: 2, losReduction: 0, blocksLoS: false,
    fill: '#1f3a45', icon: 'GiWaves', iconColor: '#3f7ea3',
  },
  fog: {
    id: 'fog', name: 'Fog', description: 'Dense fog: reduces line of sight by 2 for anyone looking through it.', tags: ['mist'],
    passable: true, moveCost: 1, losReduction: 2, blocksLoS: false,
    fill: '#3a3d42', icon: 'GiFog', iconColor: '#a3adc2', art: 'stand', coversEntities: true,
  },
  // A dense growth whose look depends on the theme of the dungeon (mushrooms in the fungal caverns, stalagmites in an icy one…):
  // the name and the rules are about what it does, not about what it is made of.
  thicket: {
    id: 'thicket', name: 'Thicket', description: 'Dense growth in the way: movement cost ×1.5 and reduces line of sight by 1.', tags: ['difficult', 'dense'],
    passable: true, moveCost: 1.5, losReduction: 1, blocksLoS: false,
    fill: '#26342a', icon: 'GiMushrooms', iconColor: '#6fbf8e', art: 'stand',
  },
  pillar: {
    id: 'pillar', name: 'Pillar', description: 'A massive column. Impassable, blocks sight.', tags: ['solid'],
    passable: false, moveCost: 1, losReduction: 0, blocksLoS: true,
    fill: '#3a3733', icon: 'GiStoneTower', iconColor: '#8a8578', art: 'stand',
  },
  chasm: {
    id: 'chasm', name: 'Chasm', description: "A bottomless pit: impassable, but doesn't block sight.", tags: ['void'],
    passable: false, moveCost: 1, losReduction: 0, blocksLoS: false,
    fill: '#060504', icon: 'GiCaveEntrance', iconColor: '#1d1b1a',
  },
};

window.Game.FeatureData = {
  entrance: {
    id: 'entrance', name: 'Entrance', description: 'The point you came from. There is no way back.',
    fill: null, icon: 'GiDoorway', iconColor: 'var(--color-entrance)',
  },
  exit: {
    id: 'exit', name: 'Stairs down', description: 'Descends to the next floor, deeper into the dungeon.',
    fill: null, icon: 'GiStairsGoal', iconColor: 'var(--color-exit)',
  },
};

/**
 * What an effect laid on cells does (engine/cell-effects.js, catalog C.4): to a creature of the other side that enters the cell or starts its turn
 * there. `damage`: { dice, type } (absorption ignored, no dodge); `status`: { id, turns }, which takes the opposed test with the attribute of who laid it.
 */
window.Game.CellEffectsData = {
  burning_ground: { id: 'burning_ground', name: 'Burning Ground', icon: 'GiFlame', color: '#ff7a2f', status: { id: 'burning', turns: 2 } },
  caltrops: { id: 'caltrops', name: 'Caltrops', icon: 'GiCaltrops', color: '#d4d4d8', damage: { dice: { count: 1, sides: 4 }, type: 'piercing' }, status: { id: 'slowed', turns: 1 } },
};
