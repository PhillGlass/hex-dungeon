/**
 * statuses-data.js
 *
 * Pure data: every status a creature can have (catalog C.1, design-doc §3, §8). A status is a list of
 * `bonuses` (the same shape as the bonuses of equipment and passives, engine-spec §4, collected by engine/stats-engine.js),
 * plus optionally damage or healing over time and flags that change what the creature may do. Nothing here is logic:
 * adding a status is adding an entry.
 *
 *   negative        a harmful status: the Fountain of Life and cleansing remove it, and its `resist` roll applies
 *   byRule          the game puts it on and takes it off by a rule (overloaded: the weight, engine/load.js): nothing cleanses it
 *   bonuses         { strength, agility, constitution, intelligence, maxHp, maxMana, manaRegen, absorb, dodge, damage, rangedDamage,
 *                     los, attackSpeed, moveSpeed (shares of speed, 0–1: design-doc §4), timeMult (slowed: ×, on the finished time), carry,
 *                     maxConcentration, damageMalus (weakened: taken off every damage dealt, weapons and abilities), absorbMalus (exposed: taken off the
 *                     absorption), stepMult (crippled; boots: × the time of a step, not of attacks), dodgeMult (crippled: × the dodge), resist: { type: fraction } }; a value can be a formula
 *                     `{ base, coeff, floor?, min?, max? }`: it is worked out ONCE, when the status is put on, with the modifier of whoever puts it
 *                     on in the attribute of the ability that does it, and kept in the status (`values`): the power of a status is its
 *                     source's (design-doc §3); a trap, which has no attribute, gives the base
 *   dot             damage at the start of the creature's turn: { dice: {count, sides}, bonus?, type } (`bonus` a number or a formula), always
 *                   ignores absorption
 *   hot             healing at the start of the turn: { dice } or { amount } (a number or a formula)
 *   defense         the attribute that resists a negative status put on by an ability (the opposed test, design-doc §6); an ability may
 *                   name another one
 *   flags           'root' (cannot move, cannot dodge: leaves with Break free) | 'stun' (loses its turn, cannot dodge) | 'prone' | 'helpless'
 *                   (attacks on it deal maximum damage) | 'frightened' | 'hidden' | 'manaShield' | 'down' (left for dead: at 0 HP, untouchable and nobody's
 *                   target; engine/defeat.js) — what the last five do arrives with Fase 5 (D, E)
 *   resist          the resistance (Stats.resist key) rolled when a negative status is applied: 1 = immune, 0.3 = 30% to resist;
 *                   without it the key is the status id (`resist: { stunned: 1 }` makes a creature immune to being stunned)
 *   cause           what the death report says when this status kills ("Killed by poison")
 *   escapeLabel     optional: the name of what holds the creature, for "Escape from ..." (default: the name of the status)
 *   icon, color     game-icons key and semantic colour (chip and dot around the avatar); the colour of each status is its own
 *   description     what the player reads when tapping the chip
 *
 * Plain data only: depends on nothing.
 */

window.Game = window.Game || {};

window.Game.StatusesData = {
  poison: {
    id: 'poison', name: 'Poisoned', negative: true, resist: 'poison', cause: 'poison', defense: 'constitution',
    dot: { dice: { count: 1, sides: 2 }, bonus: { base: 0, coeff: 0.25 }, type: 'poison' },
    icon: 'GiPoisonBottle', color: '#84cc16',
    description: 'Takes 1d2 poison damage at the start of every turn, more from a stronger source. Absorption does not help.',
  },
  disease: {
    id: 'disease', name: 'Diseased', negative: true, resist: 'disease', cause: 'disease', defense: 'constitution',
    bonuses: { strength: -1, constitution: -1 },
    icon: 'GiVileFluid', color: '#a3a635',
    description: 'Strength and Constitution are reduced by 1 until cured.',
  },
  rooted: {
    id: 'rooted', name: 'Rooted', negative: true, flags: ['root'], defense: 'agility',
    icon: 'GiSpiderWeb', color: '#e5e7eb',
    description: 'Cannot move and cannot dodge. Break free to get loose.',
  },
  overloaded: {
    id: 'overloaded', name: 'Overloaded', negative: true, byRule: true, flags: [], icon: 'GiWeight', color: '#d4a373',
    description: 'Carrying more than it can: it cannot move from its cell until it drops something.',
  },
  stunned: {
    id: 'stunned', name: 'Stunned', negative: true, flags: ['stun'], defense: 'constitution',
    icon: 'GiStunGrenade', color: '#facc15',
    description: 'Loses the next turn and cannot dodge.',
  },
  burning: {
    id: 'burning', name: 'Burning', negative: true, resist: 'fire', cause: 'fire', defense: 'agility',
    dot: { dice: { count: 1, sides: 4 }, bonus: { base: 0, coeff: 0.25 }, type: 'fire' },
    icon: 'GiFlame', color: '#fb923c',
    description: 'Takes 1d4 fire damage at the start of every turn, more from a stronger source. Water or purification puts it out.',
  },
  weakened: {
    id: 'weakened', name: 'Weakened', negative: true, defense: 'constitution',
    bonuses: { damageMalus: { base: 2, coeff: 0.5 } }, // 2 + ½ the modifier of who weakened it, off every damage dealt
    icon: 'GiDeathZone', color: '#a78bfa',
    description: 'Deals less damage with every blow and ability: 2 less, plus half the modifier of who weakened it.',
  },
  slowed: {
    id: 'slowed', name: 'Slowed', negative: true, defense: 'constitution',
    bonuses: { timeMult: 1.25 },
    icon: 'GiEmptyHourglass', color: '#93c5fd',
    description: 'Every action takes 25% more time.',
  },
  bleeding: {
    id: 'bleeding', name: 'Bleeding', negative: true, cause: 'bleeding', defense: 'constitution',
    dot: { dice: { count: 1, sides: 4 }, bonus: { base: 0, coeff: 0.25 }, type: 'slashing' },
    icon: 'GiBleedingWound', color: '#b91c1c',
    description: 'Takes 1d4 damage at the start of every turn, more from a stronger source. Absorption does not help.',
  },
  crippled: {
    id: 'crippled', name: 'Crippled', negative: true, defense: 'agility',
    bonuses: { stepMult: 1.5, dodgeMult: 0.5 },
    icon: 'GiAchillesHeel', color: '#e879f9',
    description: 'Every step takes 50% more time, and it dodges half as well; attacks and abilities are not slower.',
  },
  exposed: {
    id: 'exposed', name: 'Exposed', negative: true, defense: 'agility',
    bonuses: { absorbMalus: { base: 1, coeff: 0.5 } }, // 1 + ½ the modifier of who exposed it, off the absorption (never below 0)
    icon: 'GiCrackedShield', color: '#c2410c',
    description: 'Absorbs less damage: 1 less, plus half the modifier of who exposed it.',
  },
  fury: {
    id: 'fury', name: 'Fury', negative: false,
    bonuses: { damage: { base: 2, coeff: 0.25 } },
    icon: 'GiShouting', color: '#f87171',
    description: 'Deals more damage (2 + a quarter of the Strength modifier of who put it on).',
  },
  stone_skin: {
    id: 'stone_skin', name: 'Stone Skin', negative: false,
    bonuses: { absorb: { base: 2, coeff: 0.25 } },
    icon: 'GiStoneSphere', color: '#a8a29e',
    description: 'Absorbs more damage (2 + a quarter of the Constitution modifier).',
  },
  cat_reflexes: {
    id: 'cat_reflexes', name: 'Cat Reflexes', negative: false,
    bonuses: { dodge: { base: 0.10, coeff: 0.01, floor: false }, dodgeCap: 0.1 },
    icon: 'GiCat', color: '#fbbf24',
    description: 'Dodges more often (10% + 1% per point of Agility modifier), and its dodge can go 10% past the usual limit.',
  },
  hawk_eye: {
    id: 'hawk_eye', name: 'Hawk Eye', negative: false,
    bonuses: { los: 2 },
    icon: 'GiEagleEmblem', color: '#38bdf8',
    description: 'Sees 2 cells further.',
  },
  regeneration: {
    id: 'regeneration', name: 'Regeneration', negative: false,
    hot: { amount: { base: 1, coeff: 0.25 } },
    icon: 'GiHeartPlus', color: '#4ade80',
    description: 'Recovers health at the start of every turn (1 + a quarter of the Constitution modifier).',
  },
  grabbed: {
    id: 'grabbed', name: 'Grabbed', negative: true, flags: ['root'], escapeLabel: 'Grab', escape: 'contest', defense: 'strength', // escaping is a test of strength against who holds it
    icon: 'GiHandcuffed', color: '#d6d3d1',
    description: 'Held: cannot move or dodge until it breaks free with a test of strength.',
  },
  prone: {
    id: 'prone', name: 'Prone', negative: true, flags: ['prone'], defense: 'strength',
    icon: 'GiFallDown', color: '#a8a29e',
    description: 'On the ground: cannot dodge; stands up at the start of its turn (2 s) if nothing holds it.',
  },
  paralyzed: {
    id: 'paralyzed', name: 'Paralyzed', negative: true, flags: ['stun', 'helpless'], defense: 'constitution',
    icon: 'GiPadlock', color: '#94a3b8',
    description: 'Loses its turns and cannot dodge; every blow on it deals maximum damage.',
  },
  frightened: {
    id: 'frightened', name: 'Frightened', negative: true, flags: ['frightened'], defense: 'intelligence',
    icon: 'GiTerror', color: '#fb7185',
    description: 'Flees from what scared it and uses no ability; it can still dodge.',
  },
  guard_stance: {
    id: 'guard_stance', name: 'Guard Stance', negative: false,
    bonuses: { absorb: { base: 1, coeff: 0.25 } },
    icon: 'GiCheckedShield', color: '#cbd5e1',
    description: 'Absorbs more damage behind the shield (1 + a quarter of the Strength modifier).',
  },
  steady_aim: {
    id: 'steady_aim', name: 'Steady Aim', negative: false,
    bonuses: { rangedDamage: { base: 1, coeff: 0.5 } },
    icon: 'GiBullseye', color: '#e9d28a',
    description: 'Ranged attacks deal more damage (1 + half the Agility modifier).',
  },
  left_for_dead: {
    id: 'left_for_dead', name: 'Left for Dead', negative: false, flags: ['down'],
    icon: 'GiTombstone', color: '#94a3b8',
    description: 'At 0 HP and taken for dead: enemies leave it alone and nothing hurts it. It comes to with 1 HP at the start of its turn, on the ground.',
  },
  second_chance_spent: {
    id: 'second_chance_spent', name: 'Second Chance spent', negative: false,
    icon: 'GiHeartBeats', color: '#64748b',
    description: 'Second Chance has saved you once in this fight: it comes back when the fight ends.',
  },
  hidden: {
    id: 'hidden', name: 'Hidden', negative: false, flags: ['hidden'],
    icon: 'GiHoodedFigure', color: '#94a3b8',
    description: 'Out of sight of those who have not noticed it, until it attacks, moves or is hurt.',
  },
  iron_body: {
    id: 'iron_body', name: 'Iron Body', negative: false,
    bonuses: { absorb: { base: 4, coeff: 0.5 } },
    icon: 'GiMuscularTorso', color: '#9ca3af',
    description: 'Absorbs much more damage without armor (4 + half the Constitution modifier).',
  },
  elemental_ward: {
    id: 'elemental_ward', name: 'Elemental Ward', negative: false,
    bonuses: { resist: (() => { const r = { base: 0.20, coeff: 0.01, floor: false }; return { fire: r, cold: r, lightning: r, acid: r }; })() },
    icon: 'GiMagicShield', color: '#5eead4',
    description: 'Resists fire, cold, lightning and acid (20% + 1% per point of Constitution modifier).',
  },
  mana_shield: {
    id: 'mana_shield', name: 'Mana Shield', negative: false, flags: ['manaShield'],
    icon: 'GiShieldEchoes', color: '#818cf8',
    description: 'Half of the damage taken is paid with Mana while it lasts.',
  },
};
