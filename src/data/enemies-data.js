/**
 * enemies-data.js
 *
 * Pure data definitions for enemy types. Enemies share the exact same
 * entity model as the player character (design doc, section 9: "Il
 * nemico è strutturato con lo stesso modello dati del personaggio").
 * A new monster is a new entry here, not new code.
 *
 * `aiBehavior` is metadata for FUTURE differentiated behaviors (e.g. a
 * coward that flees below a HP threshold, a berserker that never
 * bothers repositioning). The attack-and-reposition reasoning itself is
 * the same for every enemy regardless of this field — it only depends
 * on the weapon's own range/speed (see main.js's processEnemiesTurn) —
 * so today this value is stored but not yet branched on anywhere.
 *
 * `recruitable`: the recruiter of the mini towns may offer it as a companion (roadmap Fase 12, engine/recruit.js); never a boss.
 * Where it appears and how often is not here: each region lists its creatures with their weights (regions-data.js, design-doc §9).
 *
 * How it gathers with others (design-doc §9 «Popolazione», level/encounter-builder.js): `type` (beast, humanoid, undead…: for the rules)
 * (what a type shares, such as its immunities, is in CreatureTypesData below) and `family` (goblin, spider…: who goes with whom); `role` 'core' (can open an encounter: `packSize {min, max}` is the size of the encounter
 * it opens, `packWith` 'family' or 'species' who fills it), 'member' (only in an encounter of its family), 'support' (only in an encounter with
 * at least `minCompanions` others); `maxPerEncounter` (optional): how many at most in one encounter. A summon has no role.
 * A boss (`boss: true`) has no role either: a region names it (regions-data.js), and `escort { size {min, max}, packWith }` says who
 * stands around it (composed as an encounter with it as leader).
 *
 * `baseStats`: `hp` and `mana` are the FINAL maximums of the creature (the base values are worked out from them and its Constitution /
 * Intelligence, roadmap-specs B.1); the four attributes are its base attributes. `abilities` (optional, on a weapon): abilities it carries, e.g. `{ abilityId, trigger: 'onHit', chance }` (engine/item-abilities.js)
 * when it hits, each with its own chance: `[{ status, chance, turns }]` (`turns: -1` = until cured). `innate` (optional): bonuses of the
 * creature itself in the same shape as an item's `bonuses` (e.g. `resist`). These three creatures are test enemies, to be tuned once the
 * abilities exist (roadmap Fase 7).
 *
 * `equipmentItemIds` (optional) lets an enemy wield a real weapon/armor
 * from items-data.js instead of only a natural weapon — resolved into
 * actual item instances by entities/enemy.js.
 *
 * `spriteScale` (optional, defaults to 1 — not set on either entry
 * below) multiplies the on-board sprite size for a bigger creature
 * (see assets/entities/README.md). It only affects how large the
 * picture is drawn; it does NOT make the creature occupy more than one
 * cell — that's a separate design/engine change for whenever the first
 * genuinely multi-cell monster is added.
 *
 * `lootTable` (array of {itemId, chance, quantity}) and `goldRange`
 * ({min, max}) are read by engine/loot-engine.js when the enemy dies to
 * generate what's left on its cell — see ui's loot modal for how the
 * player collects it.
 *
 * `icon` is a game-icons.net key (`GiXxx`, resolved against
 * data/icon-paths-data.js by ui/icons.js's Game.iconSvg) — same
 * fallback-icon mechanism as items-data.js, used today by the enemy
 * info panel and, from Fase 1B.1 on, by the on-board token whenever no
 * sprite is available for this creature.
 */

window.Game = window.Game || {};

window.Game.EnemiesData = {
  spectral_wolf: {
    id: 'spectral_wolf',
    summon: true, // a summon: in no region's population
    name: 'Spectral Wolf',
    type: 'spirit', family: 'wolf',
    icon: 'GiWolfHead', iconColor: '#93c5fd',
    aiBehavior: 'melee',
    temperament: 'aggressive', // design-doc §4: it never gives up the chase
    visionRadius: 5,
    baseStats: { hp: 12, mana: 0, strength: 12, agility: 14, constitution: 11, intelligence: 3 },
    naturalWeapon: { name: 'Fangs', damageDice: { count: 1, sides: 8, bonus: 1 }, damageType: 'piercing', magic: false, handling: 'light', rangeCells: 1, speedSeconds: 3 },
    equipmentItemIds: {},
    protections: [],
    abilities: [],
    goldRange: { min: 0, max: 0 },
    xpReward: 0,
  },
  goblin_shaman: {
    id: 'goblin_shaman', recruitable: true,
    name: 'Goblin Shaman',
    type: 'humanoid', family: 'goblin', role: 'support', minCompanions: 4, maxPerEncounter: 1, // only in a goblin encounter of 5 or more, one at most
    icon: 'GiWizardFace', iconColor: '#65a30d',
    aiBehavior: 'caster', keepDistance: 3, // keeps at the reach of its spells, never closer than 3 if it can step back
    temperament: 'defensive', // design-doc §4: it gives up when it loses sight of the character
    visionRadius: 6,
    baseStats: { hp: 7, mana: 12, strength: 8, agility: 11, constitution: 9, intelligence: 14 },
    naturalWeapon: null,
    equipmentItemIds: { hand1: 'gnarled_staff' },
    protections: [],
    abilities: ['minor_heal', 'spark'],
    goldRange: { min: 4, max: 12 },
    lootTable: [
      { itemId: 'goblin_ear', chance: 0.4, quantity: 1 },
      { itemId: 'glowing_mushroom', chance: 0.3, quantity: 1 },
      { itemId: 'mana_potion', chance: 0.1, quantity: 1 },
      { itemId: 'health_potion', chance: 0.08, quantity: 1 }, // a humanoid may carry a potion (design-doc §16); a beast never
    ],
    xpReward: 13,
  },
  cultist: {
    id: 'cultist', recruitable: true,
    name: 'Cultist',
    type: 'humanoid', family: 'cultist', role: 'core', packSize: { min: 1, max: 2 }, packWith: 'species',
    icon: 'GiCultist', iconColor: '#8b7fb0',
    aiBehavior: 'caster', keepDistance: 3,
    temperament: 'defensive', // design-doc §4: it gives up when it loses sight of the character
    visionRadius: 6,
    baseStats: { hp: 18, mana: 22, strength: 9, agility: 11, constitution: 10, intelligence: 15 }, // the necromancer's servant (the crypts) // mana: with its dagger's +2, 24: a Curse held (6) and six Dark Bolts (3)
    naturalWeapon: null,
    equipmentItemIds: { hand1: 'ritual_dagger' },
    innate: { absorb: 1 },
    protections: [],
    abilities: ['curse', 'dark_bolt'], // ITS TRAIT, the curse: it weakens from afar while its master's dead come on (Dark Bolt: cheap, no status)
    goldRange: { min: 8, max: 20 },
    lootTable: [{ itemId: 'ritual_ash', chance: 0.5, quantity: 1 }, { itemId: 'health_potion', chance: 0.08 }],
    xpReward: 40,
  },
  cave_spider: {
    id: 'cave_spider',
    name: 'Cave Spider',
    type: 'beast', family: 'spider', role: 'core', packSize: { min: 1, max: 3 }, packWith: 'species',
    icon: 'GiSpiderAlt', iconColor: '#a16207',
    aiBehavior: 'melee',
    temperament: 'defensive', // design-doc §4: it gives up when it loses sight of the character
    hidden: true, // it starts HIDDEN (design-doc §4): it waits unseen and strikes first when the character comes within reach of what it can do
    visionRadius: 4,
    baseStats: { hp: 7, mana: 6, strength: 8, agility: 15, constitution: 9, intelligence: 3 },
    naturalWeapon: {
      name: 'Venomous Bite', damageDice: { count: 1, sides: 4, bonus: 1 }, damageType: 'piercing', magic: false, handling: 'light', rangeCells: 1, speedSeconds: 4, // 1d4+1 (its Strength of 8 takes 1 off)
      absorbPierce: 4, // like the rat: small enough to find the gaps of an armour, so the venom gets in (it ignores 4 points of absorption)
      abilities: [{ abilityId: 'envenom', trigger: 'onHit', chance: 0.35 }], // poison for 3 turns when it lands
    },
    innate: { resist: { poison: 1 } },
    equipmentItemIds: {},
    protections: [],
    abilities: ['web'], // roots its target for 2 turns ("Escape from Web"), range 3
    goldRange: { min: 0, max: 0 },
    lootTable: [{ itemId: 'spider_silk', chance: 0.6, quantity: 1 }],
    xpReward: 12,
  },

  dungeon_rat: {
    id: 'dungeon_rat',
    name: 'Dungeon Rat',
    type: 'beast', family: 'rat', role: 'core', packSize: { min: 2, max: 3 }, packWith: 'species', // ITS TRAIT, the swarm: weak alone, in numbers it bites through
    icon: 'GiRat', iconColor: '#b8a48c',
    aiBehavior: 'melee',
    temperament: 'defensive', // design-doc §4: it gives up when it loses sight of the character
    visionRadius: 5, // same line of sight as the character (design doc §9)
    baseStats: {
      hp: 4,
      mana: 0,
      strength: 5,
      agility: 13,
      constitution: 6,
      intelligence: 2,
    },
    naturalWeapon: {
      name: 'Bite',
      damageDice: { count: 1, sides: 4, bonus: 1 }, // 1d4+1 (its Strength of 5 takes 2 off)
      damageType: 'piercing',
      magic: false,
      handling: 'light', // its speed scales with Agility
      absorbPierce: 4, // small enough to find the gaps of an armour: it ignores 4 points of absorption
      abilities: [{ abilityId: 'infect', trigger: 'onHit', chance: 0.08 }], // the bite may infect when it lands (design-doc §5): the ability is the item's, the chance the rat's
      rangeCells: 1,
      speedSeconds: 2,
    },
    equipmentItemIds: {},
    protections: [], // no armor
    abilities: [],
    goldRange: { min: 0, max: 0 }, // a beast carries no gold
    lootTable: [
      { itemId: 'rat_tail', chance: 0.5, quantity: 1 },
    ],
    xpReward: 6, // it comes in a swarm
  },

  goblin_raider: {
    id: 'goblin_raider', recruitable: true,
    name: 'Goblin Raider',
    type: 'humanoid', family: 'goblin', role: 'core', packSize: { min: 2, max: 4 }, packWith: 'family', // a coward alone, dangerous in a pack
    icon: 'GiGoblinHead', iconColor: '#4d7c0f',
    aiBehavior: 'melee',
    temperament: 'aggressive', // design-doc §4: it never gives up the chase
    visionRadius: 5,
    baseStats: {
      hp: 7,
      mana: 0,
      strength: 12,
      agility: 13,
      constitution: 9,
      intelligence: 8,
    },
    naturalWeapon: null,
    equipmentItemIds: { hand1: 'short_sword', hand2: 'wooden_shield' },
    protections: [],
    abilities: [],
    goldRange: { min: 2, max: 8 },
    lootTable: [
      { itemId: 'goblin_ear', chance: 0.4, quantity: 1 },
      { itemId: 'short_sword', chance: 0.15, quantity: 1 }, // what it fought with, worn (Rules.enemyDropDurability)
      { itemId: 'wooden_shield', chance: 0.15, quantity: 1 },
      { itemId: 'health_potion', chance: 0.08, quantity: 1 },
    ],
    xpReward: 12,
  },

  goblin_archer: {
    id: 'goblin_archer', recruitable: true,
    name: 'Goblin Archer',
    type: 'humanoid', family: 'goblin', role: 'member', // only with goblins
    icon: 'GiGoblinHead', iconColor: '#84cc16',
    aiBehavior: 'ranged_kiting',
    temperament: 'defensive', // design-doc §4: it gives up when it loses sight of the character
    visionRadius: 5, // same line of sight as the character (design doc §9)
    baseStats: {
      hp: 8,
      mana: 0,
      strength: 7,
      agility: 12,
      constitution: 6,
      intelligence: 6,
    },
    naturalWeapon: null, // always fights with its bow, never barehanded
    equipmentItemIds: { hand1: 'short_bow' },
    protections: [], // no armor
    abilities: [], // no abilities in the prototype
    goldRange: { min: 2, max: 6 },
    lootTable: [
      { itemId: 'goblin_ear', chance: 0.4, quantity: 1 },
      { itemId: 'wooden_arrows', chance: 0.5, quantity: { min: 2, max: 6 } },
      { itemId: 'short_bow', chance: 0.15, quantity: 1 }, // what it fought with, worn
      { itemId: 'health_potion', chance: 0.08, quantity: 1 },
    ],
    xpReward: 10,
  },

  grukk: {
    id: 'grukk', name: 'Grukk, Goblin Chief', type: 'humanoid', family: 'goblin', boss: true,
    escort: { size: { min: 2, max: 3 }, packWith: 'family' }, // his raiders
    icon: 'GiGoblinHead', iconColor: '#65a30d',
    aiBehavior: 'melee', temperament: 'aggressive', visionRadius: 6,
    baseStats: { hp: 28, mana: 14, strength: 15, agility: 11, constitution: 14, intelligence: 8 },
    naturalWeapon: null,
    equipmentItemIds: { hand1: 'grukk_club', body1: 'leather_jerkin' },
    protections: [],
    abilities: ['net_throw', 'war_cry'], // HIS TRAIT: the net (whoever runs from him is caught), the war cry; his club stuns (items-data)
    goldRange: { min: 30, max: 60 },
    lootTable: [{ itemId: 'grukk_club', chance: 1, quantity: 1 }, { itemId: 'goblin_ear', chance: 1, quantity: 1 }],
    xpReward: 60,
  },
  orc: {
    id: 'orc', recruitable: true, name: 'Orc', type: 'humanoid', family: 'orc', role: 'core', packSize: { min: 1, max: 3 }, packWith: ['orc', 'goblin'], // ITS TRAIT, the brute
    icon: 'GiOrcHead', iconColor: '#65a30d', aiBehavior: 'melee', temperament: 'aggressive', visionRadius: 6,
    baseStats: { hp: 16, mana: 12, strength: 16, agility: 10, constitution: 14, intelligence: 6 }, // two steps and a blow fit in a turn (6.0 s)
    naturalWeapon: null, equipmentItemIds: { hand1: 'axe', body1: 'leather_jerkin' }, protections: [],
    abilities: ['charge', 'war_cry'], // and a Charge: it closes the distance when it can (design-doc §9)
    goldRange: { min: 5, max: 15 },
    lootTable: [{ itemId: 'orc_tusk', chance: 0.4, quantity: 1 }, { itemId: 'axe', chance: 0.15, quantity: 1 }, { itemId: 'leather_jerkin', chance: 0.15, quantity: 1 }, { itemId: 'health_potion', chance: 0.08, quantity: 1 }],
    xpReward: 25,
  },
  acid_slime: {
    id: 'acid_slime', name: 'Acid Slime', type: 'ooze', family: 'slime', role: 'core', packSize: { min: 1, max: 2 }, packWith: 'species',
    icon: 'GiSlime', iconColor: '#a3e635', aiBehavior: 'melee', temperament: 'aggressive', visionRadius: 4,
    baseStats: { hp: 12, mana: 0, strength: 10, agility: 4, constitution: 16, intelligence: 1 },
    naturalWeapon: {
      id: 'acid_pseudopod', name: 'Acid Pseudopod', damageDice: { count: 1, sides: 6 }, damageType: 'acid', magic: false, handling: 'heavy', rangeCells: 2, speedSeconds: 4, // it reaches 2 cells: slow to move, long to strike
      abilities: [{ abilityId: 'corrode', trigger: 'onHit' }], // ITS TRAIT, the corrosion: every blow that lands eats the armour
    },
    equipmentItemIds: {}, protections: [],
    innate: { resist: { slashing: 0.5, piercing: 0.5, blunt: 0.5, acid: 1, poison: 1 } }, // a body of jelly: every physical blow does half
    immunities: ['prone', 'poison', 'bleeding'],
    abilities: [],
    goldRange: { min: 0, max: 0 },
    lootTable: [{ itemId: 'acid_gel', chance: 0.5, quantity: 1 }],
    xpReward: 22,
  },
  warg: {
    id: 'warg', recruitable: true, name: 'Warg', type: 'beast', family: 'wolf', role: 'core', packSize: { min: 2, max: 3 }, packWith: 'species',
    icon: 'GiWolfHead', iconColor: '#a8a29e', aiBehavior: 'melee', temperament: 'aggressive', visionRadius: 7,
    baseStats: { hp: 12, mana: 0, strength: 13, agility: 16, constitution: 12, intelligence: 3 },
    naturalWeapon: {
      id: 'warg_bite', name: 'Bite', damageDice: { count: 1, sides: 8 }, damageType: 'piercing', magic: false, handling: 'light', rangeCells: 1, speedSeconds: 3,
    },
    equipmentItemIds: {}, protections: [],
    innate: { stepMult: 0.5 }, // ITS TRAIT, the speed: a step in half the time
    abilities: ['lunge'], // its lunge: it bounds 2–4 cells at its prey, bites, and may bear it down
    goldRange: { min: 0, max: 0 },
    lootTable: [{ itemId: 'warg_pelt', chance: 0.4, quantity: 1 }],
    xpReward: 20,
  },
  ogre: {
    id: 'ogre', name: 'Ogre', type: 'giant', family: 'ogre', boss: true,
    escort: { size: { min: 2, max: 2 }, packWith: ['orc'] }, // two orcs
    icon: 'GiOgre', iconColor: '#d97706', aiBehavior: 'melee', temperament: 'aggressive', visionRadius: 6,
    baseStats: { hp: 60, mana: 12, strength: 20, agility: 8, constitution: 18, intelligence: 5 }, // a step and a blow fit in a turn (5.83 s)
    naturalWeapon: null, equipmentItemIds: { hand1: 'ogre_club' }, protections: [],
    innate: { absorb: 3 }, // ITS TRAIT, the bulk: a hide like armour, a slam that shakes the ground, and a rock for whoever keeps away
    abilities: ['slam', 'hurl_rock'],
    goldRange: { min: 60, max: 120 },
    lootTable: [{ itemId: 'ogre_club', chance: 1, quantity: 1 }, { itemId: 'ogre_hide', chance: 1, quantity: 1 }],
    xpReward: 150,
  },
  skeleton_warrior: {
    id: 'skeleton_warrior', recruitable: true, name: 'Skeleton Warrior', type: 'undead', family: 'skeleton', role: 'core', packSize: { min: 1, max: 3 }, packWith: 'family',
    icon: 'GiSkeleton', iconColor: '#e7e5e4', aiBehavior: 'melee', temperament: 'aggressive', visionRadius: 6,
    baseStats: { hp: 20, mana: 0, strength: 14, agility: 11, constitution: 12, intelligence: 1 },
    naturalWeapon: null, equipmentItemIds: { hand1: 'ancient_sword' }, protections: [],
    innate: { resist: { slashing: 0.5, piercing: 0.5, blunt: -0.5 } }, // ITS TRAIT, the bones: blades and arrows pass between the ribs, a blunt blow shatters them
    abilities: [],
    goldRange: { min: 0, max: 0 },
    lootTable: [{ itemId: 'bone_dust', chance: 0.5, quantity: 1 }, { itemId: 'ancient_sword', chance: 0.15, quantity: 1 }],
    xpReward: 40,
  },
  skeleton_archer: {
    id: 'skeleton_archer', recruitable: true, name: 'Skeleton Archer', type: 'undead', family: 'skeleton', role: 'member',
    icon: 'GiSkeleton', iconColor: '#d6d3d1', aiBehavior: 'ranged', temperament: 'aggressive', visionRadius: 7,
    baseStats: { hp: 16, mana: 0, strength: 10, agility: 15, constitution: 10, intelligence: 1 },
    naturalWeapon: null, equipmentItemIds: { hand1: 'bone_bow' }, protections: [],
    innate: { resist: { slashing: 0.5, piercing: 0.5, blunt: -0.5 } }, // the bones, from afar
    abilities: [],
    goldRange: { min: 0, max: 0 },
    lootTable: [{ itemId: 'bone_dust', chance: 0.5, quantity: 1 }, { itemId: 'bone_bow', chance: 0.15, quantity: 1 }, { itemId: 'wooden_arrows', chance: 0.5, quantity: { min: 2, max: 6 } }],
    xpReward: 40,
  },
  ghoul: {
    id: 'ghoul', name: 'Ghoul', type: 'undead', family: 'ghoul', role: 'core', packSize: { min: 1, max: 2 }, packWith: 'species',
    icon: 'GiBoneGnawer', iconColor: '#a3a3a3', aiBehavior: 'melee', temperament: 'aggressive', visionRadius: 6,
    baseStats: { hp: 24, mana: 8, strength: 15, agility: 12, constitution: 14, intelligence: 3 },
    naturalWeapon: { id: 'ghoul_claws', name: 'Claws', damageDice: { count: 1, sides: 8 }, damageType: 'slashing', magic: false, handling: 'heavy', rangeCells: 1, speedSeconds: 3.5 },
    equipmentItemIds: {}, protections: [],
    abilities: ['paralyzing_touch'], // ITS TRAIT, the paralysing touch
    goldRange: { min: 0, max: 0 },
    lootTable: [{ itemId: 'ghoul_claw', chance: 0.4, quantity: 1 }],
    xpReward: 45,
  },
  specter: {
    id: 'specter', name: 'Specter', type: 'undead', family: 'specter', role: 'core', packSize: { min: 1, max: 1 }, packWith: 'species',
    icon: 'GiSpectre', iconColor: '#a5b4fc', aiBehavior: 'melee', temperament: 'aggressive', visionRadius: 6,
    hidden: true, // it starts hidden: the ambush (2 free steps, then its touch)
    baseStats: { hp: 18, mana: 0, strength: 6, agility: 16, constitution: 10, intelligence: 14 },
    naturalWeapon: { id: 'chill_touch', name: 'Chill Touch', damageDice: { count: 1, sides: 8 }, damageType: 'cold', magic: true, handling: 'light', rangeCells: 1, speedSeconds: 3 },
    equipmentItemIds: {}, protections: [],
    innate: { resist: { slashing: 0.75, piercing: 0.75, blunt: 0.75 } }, // ITS TRAIT, the intangible: weapons hardly touch it (magic, fire, acid do)
    immunities: ['prone', 'grabbed', 'rooted'],
    abilities: [],
    goldRange: { min: 0, max: 0 },
    lootTable: [{ itemId: 'ectoplasm', chance: 0.4, quantity: 1 }],
    xpReward: 55,
  },
  summoned_skeleton: {
    id: 'summoned_skeleton', summon: true, name: 'Risen Skeleton', type: 'undead', family: 'skeleton',
    icon: 'GiSkeleton', iconColor: '#a8a29e', aiBehavior: 'melee', temperament: 'aggressive', visionRadius: 6,
    baseStats: { hp: 10, mana: 0, strength: 12, agility: 10, constitution: 10, intelligence: 1 },
    naturalWeapon: null, equipmentItemIds: { hand1: 'ancient_sword' }, protections: [],
    innate: { resist: { slashing: 0.5, piercing: 0.5, blunt: -0.5 } },
    abilities: [], goldRange: { min: 0, max: 0 }, lootTable: [], xpReward: 0,
  },
  velkhar: {
    id: 'velkhar', name: "Vel'Khar, the Necromancer", type: 'humanoid', family: 'cultist', boss: true,
    escort: { size: { min: 2, max: 2 }, packWith: ['skeleton'] },
    icon: 'GiCultist', iconColor: '#a698ce', aiBehavior: 'caster', keepDistance: 3, temperament: 'aggressive', visionRadius: 7,
    baseStats: { hp: 70, mana: 40, strength: 8, agility: 10, constitution: 14, intelligence: 20 },
    naturalWeapon: null, equipmentItemIds: { hand1: 'velkhar_staff', body1: 'dark_robes' }, protections: [],
    abilities: ['raise_skeleton', 'curse', 'dark_bolt'], // HIS TRAIT, the summoner
    goldRange: { min: 100, max: 200 },
    lootTable: [{ itemId: 'velkhar_staff', chance: 1, quantity: 1 }, { itemId: 'dark_robes', chance: 1, quantity: 1 }],
    xpReward: 300,
  },
  giant_crab: {
    id: 'giant_crab',
    name: 'Giant Crab',
    type: 'beast', family: 'crab', role: 'core', packSize: { min: 1, max: 1 }, packWith: 'species', // always alone
    icon: 'GiCrab', iconColor: '#ea580c',
    aiBehavior: 'melee',
    temperament: 'aggressive', // design-doc §4: it never gives up the chase
    visionRadius: 5, // same line of sight as the character (design doc §9)
    baseStats: {
      hp: 8, // few HP: its shell does the work
      mana: 0,
      strength: 13,
      agility: 6, // slow — a crab isn't outrunning or outmaneuvering anything
      constitution: 15,
      intelligence: 1,
    },
    naturalWeapon: {
      name: 'Claw Crush',
      damageDice: { count: 1, sides: 8 },
      damageType: 'blunt',
      magic: false,
      handling: 'heavy', // its speed scales with Strength
      rangeCells: 1,
      speedSeconds: 4, // slower swing than the rat's 3s bite, same speed class as the melee weapons in items-data.js
    },
    equipmentItemIds: {},
    protections: [],
    innate: { absorb: 2, resist: { blunt: -0.5 } }, // ITS TRAIT, the shell: blades and arrows glance off, a blunt blow cracks it (−50%: it takes 50% more)
    abilities: ['grab'], // it grabs what is next to it (a test of strength; engine/ai-engine.js)
    goldRange: { min: 0, max: 0 }, // a beast carries no gold
    lootTable: [{ itemId: 'crab_shell', chance: 0.5, quantity: 1 }],
    xpReward: 12,
  },
};

/**
 * What every creature of a `type` shares for the rules (design-doc §9): `immunities`, the statuses (or 'push') none of them can be given, added to
 * the creature's own `immunities` (engine/special-states.js isImmune). A type not listed here has nothing in common.
 */
window.Game.CreatureTypesData = {
  undead: { immunities: ['bleeding', 'poison', 'disease'] }, // no blood to lose, nothing left to sicken
  spirit: { immunities: ['bleeding'] },
};
