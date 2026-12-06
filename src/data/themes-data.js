/**
 * themes-data.js
 *
 * Pure data for the THEMES (design-doc §2 "Temi"): the look of a floor and what its rooms are made of, nothing else. A theme belongs to
 * a REGION (regions-data.js), and several regions can share one: the first region is in the crypts, a twelfth could be in the crypts
 * again with creatures of its own. The player never sees a theme's name; the title of a floor is its region's.
 *
 *   terrainWeights how often each terrain is drawn in the clusters of a room
 *                  (a terrain that is not listed is never placed)
 *
 * The art of a theme is looked for in assets/cells/themes/{id}/ (see assets/cells/README.md and ui/cell-art.js).
 * Adding a theme is adding an entry here (and, optionally, pictures).
 */

window.Game = window.Game || {};

window.Game.ThemesData = {
  crypt: {
    id: 'crypt', name: 'Crypt',
    terrainWeights: { pillar: 3, rubble: 4, shallow_water: 1.5, fog: 1.2, thicket: 1.5, chasm: 0.6 },
  },
  fungal_cavern: {
    id: 'fungal_cavern', name: 'Fungal cavern',
    terrainWeights: { pillar: 3, rubble: 4, shallow_water: 3, fog: 3, thicket: 4, chasm: 0.6 },
  },
  mud_hollow: {
    id: 'mud_hollow', name: 'Mud hollow', // (its images: assets/cells/themes/mud_hollow/; until they exist, the default ones)
    terrainWeights: { pillar: 3, rubble: 4, shallow_water: 6, fog: 3, thicket: 2, chasm: 0.6 },
  },
  obsidian: {
    id: 'obsidian', name: 'Obsidian',
    terrainWeights: { pillar: 3, rubble: 4, shallow_water: 3, fog: 3, thicket: 1.5, chasm: 2.5 },
  },
};
