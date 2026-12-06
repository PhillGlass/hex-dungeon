/**
 * skill-tree-data.js
 *
 * Pure data: the skill tree (design-doc §6, catalog C.3). Four wedges of 16 nodes around an ORIGIN at (0,0), which is not an ability:
 * Strength above, Agility to the right, Constitution below, Intelligence to the left. A node is `{ abilityId, branch, col, row }` (row
 * negative = up); its level is `max(|col|, |row|)`: 1, 3, 5 and 7 nodes on levels 1 to 4. Which nodes can be learned, and how they show,
 * is engine/skill-tree-engine.js: adding or moving a node is changing this list only.
 *
 * Each wedge is written as its rows of the catalog table, from level 1 outwards, every row from one side to the other.
 * Plain data only: depends on nothing.
 */

window.Game = window.Game || {};

(function () {
  const BRANCHES = {
    strength: { name: 'Strength', color: '#C76666' },
    agility: { name: 'Agility', color: '#D7AE42' },
    constitution: { name: 'Constitution', color: '#6CC78D' },
    intelligence: { name: 'Intelligence', color: '#A698CE' },
  };
  const ORIGIN_COLOR = '#DED2B8';

  // Level k holds 2k−1 nodes, listed from the lowest offset across the wedge to the highest.
  const WEDGES = {
    strength: [ // up: row = −level, col = offset
      ['power_strike'],
      ['shield_bash', 'war_cry', 'cleave'],
      ['guard_stance', 'parry', 'crushing_blow', 'charge', 'broad_shoulders'],
      ['retaliation', 'topple', 'intimidating_roar', 'executioner_strike', 'whirlwind', 'overhead_smash', 'two_handed_mastery'],
    ],
    agility: [ // right: col = +level, row = offset
      ['dash'],
      ['swift_strike', 'cat_reflexes', 'thrown_dagger'],
      ['dual_wielding', 'blade_dance', 'evasion', 'aimed_shot', 'steady_aim'],
      ['twin_strike', 'vital_strike', 'riposte', 'hide', 'quick_draw', 'caltrops', 'multishot'],
    ],
    constitution: [ // down: row = +level, col = offset
      ['life_breath'],
      ['toughness', 'stone_skin', 'thunder_wave'],
      ['thick_hide', 'second_chance', 'elemental_ward', 'focused_mind', 'concussive_blow'],
      ['iron_body', 'hardened_skin', 'purify', 'regeneration', 'iron_will', 'earthquake', 'stonefist'],
    ],
    intelligence: [ // left: col = −level, row = offset
      ['arcane_bolt'],
      ['fireball', 'frost_bolt', 'arcane_reserve'],
      ['scorched_earth', 'lightning_arc', 'acid_splash', 'mana_shield', 'spectral_wolf'],
      ['elementalist', 'blizzard', 'quick_mind', 'mana_surge', 'split_mind', 'hold', 'shadow_bolt'],
    ],
  };
  const PLACE = {
    strength: (level, offset) => ({ col: offset, row: -level }),
    agility: (level, offset) => ({ col: level, row: offset }),
    constitution: (level, offset) => ({ col: offset, row: level }),
    intelligence: (level, offset) => ({ col: -level, row: offset }),
  };

  const nodes = [];
  Object.keys(WEDGES).forEach((branch) => {
    WEDGES[branch].forEach((ids, i) => {
      const level = i + 1;
      ids.forEach((abilityId, j) => nodes.push(Object.assign({ abilityId, branch }, PLACE[branch](level, j - (level - 1)))));
    });
  });

  // An ability whose id changed: a hero who learned it under the old id keeps it under the new one (SkillTree.restoreSkills), not a point back.
  const renamed = { bulwark: 'retaliation' };

  window.Game.SkillTreeData = { branches: BRANCHES, originColor: ORIGIN_COLOR, nodes, renamed };
})();
