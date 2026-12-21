/**
 * rules-data.js
 *
 * Every numeric constant of the game rules lives here (engine-spec §11).
 * Engines hold the formulas and read the values from `Game.Rules`; no rule
 * number is written inline in a module. Changing a value is a balancing
 * change; changing a rule also means updating design-doc.md.
 *
 * Plain data only: loaded before any other module, depends on nothing.
 */

window.Game = window.Game || {};

window.Game.Rules = {
  // --- Turns and time ---------------------------------------------------
  turnSeconds: 6, // budget of one turn; also one exploration turn outside combat
  baseMoveCost: 1, // seconds per cell, before terrain and speed multipliers
  minStepSeconds: 0.01, // a step always costs some time, whatever the terrain modifiers of a creature (the speed has its own limit, below)

  // --- Seconds costs of actions (design-doc §4) --------------------------
  searchSeconds: 3,
  breakFreeSeconds: 3,
  disarmSeconds: 3,
  pickupSeconds: 2, // per item, combat only
  fountainSeconds: 2,
  // How much of the target's absorption a damage type goes through (roadmap-specs A.3): arcane and shadow all of it, acid half, poison all.
  absorptionPenetration: { arcane: 1, shadow: 1, acid: 0.5, poison: 1 },
  standUpSeconds: 2, // getting up from the ground at the start of a turn (design-doc §3)
  lastStandHp: 1, // Second Chance: the HP the character comes back with, left for dead (design-doc §6)
  swapSeconds: 2, // change equipment from a quick slot (weapons and shields); from the backpack: forbidden in combat, free outside

  // --- Attributes and derived stats (design-doc §3) ----------------------
  weightPerStrength: 2, // kg of carry limit per point of Strength
  dodgePerAgility: 0.01, // base dodge = Agility × 1%
  dodgeFreeRatio: 0.5, // fraction of the carry limit with no dodge penalty
  maxDodge: 0.6,
  hpPerConstitution: 2, // per attribute modifier point
  manaPerIntelligence: 1, // per attribute modifier point
  manaRegenBase: 0.5, // Mana per turn, in combat and out (design-doc §4)
  manaRegenPerIntelligence: 0.1,
  // Speed (design-doc §4): a time t scaled by an attribute is t·(f + (1 − f)·k / (k + mod)); it tends to f·t without reaching it. The bonuses
  // of speed combine as shares s in [0, 1): s_tot = 1 − Π(1 − s), the attribute giving s = mod / (mod + k); then t·(1 − (1 − f)·s_tot).
  // A negative modifier is a penalty applied apart, after the shares: t·(1 + (1 − f)·|mod| / (|mod| + k)).
  // The Mana an ability costs grows with the modifier of its branch (design-doc §6): round(base × (1 + mod / divisor)), at least 1 (a cost of 0
  // stays 0). An ability with `manaFixed: true` pays its base. The branches whose attribute does not raise the reserve grow slower (60): Intelligence
  // stays worth something to a fighter, without being a tax.
  manaCostDivisor: { strength: 60, agility: 60, constitution: 60, intelligence: 10 },
  speedHalfModifier: 20, // k: the modifier that halves the reducible part of a time
  speedMinFraction: { weapon: 0.5, move: 0.7, cooldown: 0.5 }, // f: the share of a time that no speed takes away
  constitutionResistBase: 0.96, // poison/disease resistance from Constitution: 1 − 0.96^mod (a vulnerability when mod < 0)
  // Damage of a melee blow from Strength (design-doc §5): it grows with the weapon's dice by the rule of the abilities,
  // round(abilityScaling.perMod × share × power of the dice × Strength mod), the share by the kind of weapon. A natural weapon (fists, fangs,
  // claws) is 'natural' unless it is heavy; a shield strikes with its own fixed damage and time ('fixed').
  meleeStrengthBonus: { heavy: 1, natural: 0.5, light: 0, fixed: 0 },
  // The modifier of every weapon bonus — the Strength bonus above and what a weapon ability adds to its blow — has diminishing returns: a positive
  // modifier m counts as m·K / (m + K), half of itself at m = K (a negative one counts whole). Stats.weaponMod.
  weaponBonusHalfModifier: 40,
  // A light weapon (not a natural one) goes through absorption with Agility: p = 0.75 × mod / (mod + 20), 0 for a mod ≤ 0; it combines with the
  // penetration of the damage type as (1 − p1)·(1 − p2) on the absorption.
  agilityPierceMax: 0.75,
  agilityPierceHalfModifier: 20,

  // --- Progression --------------------------------------------------------
  attrPointsPerLevel: 2,
  skillPointsPerLevel: 1,
  startingSkillPoints: 1,
  xpPerLevelFactor: 60, // xpToNext(L) = 60·L

  // --- Character base -------------------------------------------------------
  playerLos: 5, // base line of sight in cells (design-doc §2, §14)
  playerBaseHp: 10,
  playerBaseMana: 10,
  playerIcon: 'GiCowled', // the character's icon on the map when none of its pictures loads (design-doc §13: the icon is the fallback of a sprite)

  // --- Drops -----------------------------------------------------------------
  equippedDropChance: 0.25, // chance an equipped non-natural enemy item drops (bosses: 1)

  // --- Durability (design-doc §5) -------------------------------------------
  wearRate: { common: 1, fine: 0.75, rare: 0.5, epic: 0.25 }, // % lost per attack / absorbed hit
  durabilityEffectThreshold: 50, // % below which weapons/protections lose efficacy
  randomDurabilityLoot: { min: 55, max: 100 },
  wearMinHit: 3, // a blow of less damage than this (before absorption) wears no protection (bites, scratches: design-doc §5)
  respawnMinDurability: 50, // at a new life what is worn below this is brought up to it; a broken item stays broken (design-doc §11)
  respawnGoldKept: 0.5, // at a new life the share of the gold kept, rounded down (design-doc §11)
  respawnKit: 'repair_kit', // at a new life a hero with none of these (worn, in a quick slot) gets one in the new backpack (design-doc §11)
  enemyDropDurability: { min: 40, max: 70 }, // what an enemy fought with and drops is worn (design-doc §16)
  enemyWeaponDurability: { min: 45, max: 95 },
  enemyArmorDurability: { min: 50, max: 100 },

  // --- Wear and damage (roadmap-specs B.1, B.2, B.3) -------------------------
  durabilityAlertYellow: 50, // an equipped weapon or shield under this durability (%) gets a yellow alert dot on its Hand button (design-doc §10)
  durabilityAlertRed: 25, // …and a red one under this
  minWeaponDamageMult: 0.1, // a weapon at 0% durability still deals this fraction of its damage

  // --- Damage types: effect colors -----------------------------------------
  // The colour of an item's icon, wherever it is shown (design-doc §5): its rarity's; without a rarity, the item's own `iconColor` (a potion);
  // otherwise the default. A fine item is a common one of good make: its instance part makes it 'fine' (EntityModel.rarityOf).
  itemColors: { rarity: { common: '#DED2B8', fine: '#819EF3', rare: '#BE9838', epic: '#A698CE' }, default: '#DED2B8' },
  damageColors: {
    slashing: '#fca5a5',
    piercing: '#e5e7eb',
    blunt: '#d6d3d1',
    fire: '#fb923c',
    arcane: '#a78bfa',
    poison: '#84cc16',
    shadow: '#8b5cf6',
    acid: '#a3e635',
    lightning: '#facc15',
    cold: '#7dd3fc',
  },

  // --- XP sources ------------------------------------------------------------
  xp: {
    disarmTrap: 15, // × the trap's difficulty
    secretDoor: 25, // (descending gives nothing: design-doc §7)
  },

  // --- Discovery / disarm / concentration (formula terms) -------------------
  passageSeconds: 2, // Enter / Go back (design-doc §15)
  recruit: { priceXpFactor: 6, fromRegion: 2, fromPrevious: 1 }, // the recruiter (roadmap Fase 12): a companion costs its XP × priceXpFactor; its candidates, of different creatures, so many from the region of the town and from the one before
  chestSeconds: 2, // Open a chest (design-doc §16); looking inside an open one is free
  discovery: {
    trapPassiveBase: 0.25, trapPassivePerInt: 0.04,
    secretDoorPassiveBase: 0.2, secretDoorPassivePerInt: 0.04,
    searchBase: 0.6, searchPerInt: 0.05,
    disarmBase: 0.55, disarmPerAgi: 0.05,
    disarmFailTriggerChance: 0.5, // of the failures, those that set the trap off (the others do nothing): the trap is gone either way
    trapPenaltyPerDifficulty: 0.05, // each point of difficulty above 1 takes this off the passive discovery, the search and the disarm
    chanceMin: 0.05, chanceMax: 0.95,
  },
  // --- Awareness of the enemies (design-doc §4, roadmap-specs B.7bis) -------------
  awareness: {
    loseTrackTurns: 2, // a defensive enemy gives up after this many of its turns in a row without seeing the character (or an ally of it)
    alarmRadiusCells: 2, // an enemy entering the fight drags in the enemies this close that it has in line of sight
    searchRadiusCells: 2, // an enemy that lost sight of the character searches the cells this close to where it last saw it
  },
  concentration: {
    base: 0.75, perConstitution: 0.05, perDamage: 0.03, min: 0.1, max: 0.95,
  },

  // --- Loot -------------------------------------------------------------------------
  abilityScaling: { perMod: 0.11 }, // a damage, heal or restore_mana of an ability gains perMod × its power (average dice + base) per point of modifier (design-doc §6)
  repair: { amount: 25, cap: 0.75 }, // a repair kit: +25 points of durability, never above 75% of the item's maximum; never on a broken one (design-doc §5)
  // Prices (design-doc §5 «Negozi», engine/item-value.js): an item of good make is worth fineValueMult × its value; a worn one in proportion to its
  // durability, never under minDurabilityValue of it; the character sells at sellRate of the price. A point of durability at the armourer costs
  // repairFactor × a point of the kit (the value of `repairKitItem` / repair.amount): cheaper than the kit, on any item.
  // Alchemy (design-doc §5 «Alchimia e unguenti»): what every hero knows from the start; the seconds of making one item and of putting an unguent on a weapon
  alchemy: { startingRecipes: ['health_potion'], craftSeconds: 6, applySeconds: 3 },
  prices: { fineValueMult: 1.5, minDurabilityValue: 0.1, sellRate: 0.4, repairFactor: 0.6, repairKitItem: 'repair_kit' },
  ambushSteps: 2, // a hidden enemy springs from up to 2 free steps beyond its reach (design-doc §4)
  wands: { modPerTier: 4 }, // the grade of a wand is ceil(modifier / 4): grade 1 = modifier 1–4, 2 = 5–8… (design-doc §5)
  loot: {
    tierFalloff: 0.5, // the weight of an item for every grade of region below T − 1 (its tier against the grade, design-doc §16)
    // What has been missing comes up more often (design-doc §16 «Compensazione»): for every floor in a row whose remains, crate and fallen enemies
    // gave none, the weight of its items in the remains and the crates grows by `step` (× 1 + step × floors); one found sets it back.
    drought: { step: 0.5, kinds: { healing: ['health_potion', 'greater_health_potion'], repair: ['repair_kit'] } },
  },

  // --- Level generation -------------------------------------------------------
  generation: {
    levelWidth: 5,
    heightBase: 40, heightRandom: 10, // playable rows 40 + random(0..10), the same on every floor (design-doc §2)
    bandFirstRow: { min: 6, max: 8 }, bandStep: { min: 7, max: 10 },
    bandEndMargin: 5, bandGapChance: 0.4, // no band closer than this many rows to the exit; chance of one extra gap in a band
    pathLateralChance: 0.18, pathHomingRows: 4, // sideways step on the guaranteed path; last rows steer straight to the stairs
    edgeWallChance: 0.22, // ragged side columns
    groupRadius: 2, // the creatures of an encounter stand within 2 cells of its leader (as the room allows)
    enemyMinRowsFromEntrance: 8, // no enemy in the 8 rows from the entrance (row 0 = the character's row): it does not start in a fight
    remainsCount: { min: 2, max: 3 }, remainsFirstRow: 6, remainsRowsFromEnd: 6, remainsGold: { min: 0, max: 8 }, // adventurer remains (rows counted from the entrance row); the gold × the grade T
    remainsItems: 2, // how many different random items lie on each remains cell (catalog C.7)
    crate: { chance: 0.6 }, // a supply crate on a floor (design-doc §16), where the remains may lie; what it holds: loot-table-data.js SupplyTable
    clustersPerRoom: { min: 1, max: 3 }, bigRoomRows: 7, // a room longer than this gets one more cluster
    clusterSize: { passable: { min: 1, max: 4 }, impassable: { min: 1, max: 2 } }, clusterStartTries: 5,
    fountainDivisor: 28, fountainRange: { min: 0.25, max: 0.75 },
    // the population of a floor (design-doc §9, level/level-generator.js populateFloor): solitaries and small groups; an encampment on the 2nd
    // floor of a region (at most campMax creatures); on the 3rd the base × (1 + thirdFloorExtra)
    encounters: { solitaries: { min: 2, max: 3 }, smallGroups: { min: 2, max: 3 }, firstFloorShare: 0.75, thirdFloorExtra: 0.25, campMax: 7 }, // 1st floor: the base × firstFloorShare (a new region gives room to breathe)
    // 1 + randInt(0,1) traps, +1 from the 2nd floor of a region; difficulty T + randInt(0,1); damage T dice of the trap's kind (design-doc §15)
    traps: { base: 1, random: 1, extraFromPosition: 2, onPathShare: 0.5, firstRow: 5, rowsFromEnd: 5, difficultyRandom: 1 },
    secretAreaHeight: { min: 9, max: 12 }, // without enemies; +rowsPerEnemy for each
    secretAreaFountainChance: 0.45,
    // the merchant's room (design-doc §15): its free rows (the wall rows besides); the merchant in its last `merchantLastRows` rows
    merchantRoom: { height: { min: 5, max: 7 }, sideWallChance: 0.3, fountainChance: 0.35, merchantLastRows: 3 },
    prisonRoom: { height: { min: 5, max: 7 }, sideWallChance: 0.3, prisonerLastRows: 3 }, // the prison (roadmap Fase 12): as the merchant's room, no fountain
    // the mini town (design-doc §2): its free rows between the entrance and the stairs, a few walls, its people (data/objects-data.js) and a fountain
    town: { rows: { min: 9, max: 11 }, walls: { min: 2, max: 4 }, people: ['armourer', 'alchemist', 'arcanist', 'recruiter', 'stash', 'fountain'], rowsFromStairs: 2 },
    chest: { rareChance: 0.6, fineCount: 2, twoPotionsChance: 0.25, tomeChance: 0.05, // tomeChance: a tome as well, any of them (design-doc §16)
      gold: { min: 25, max: 50 }, lastRows: 4 }, // always 1 potion, 2 at twoPotionsChance; // gold × the grade T; // the chest of a secret area (design-doc §16)
    secretArea: { enemies: { min: 0, max: 2 }, rowsPerEnemy: 3, sideWallChance: 0.3, obstacles: { min: 1, max: 3 }, doorRowsFromEntrance: 8, doorRowsFromExit: 9 },
    floorsPerRegion: 3, // the floors of dungeon of a region, then its mini town (design-doc §2, data/regions-data.js, level/regions.js): one of them has the secret door
    bossDistance: { min: 2, max: 3 }, // cells from the exit
  },

  // --- Log ----------------------------------------------------------------
  logMaxLines: 300, // entries kept in run.log (a line or an event): the history of the log (design-doc §10)

  // --- UI timings (orchestration only, never read by engines) ---------------
  ui: {
    stepMs: 115, // one path step
    enemyStepMs: 230,
    entityTransitionMs: 170,
    cameraTransitionMs: 260,
    fxLifetimeMs: 1000,
    toastMs: 1800,
    xpFloatColor: '#e0b44c', levelUpFloatColor: '#c68a45', // floating "+N XP" and "Level N!" above the character
    floatStaggerMs: 450, // floating labels of one cell in one action start one after the other, this far apart (design-doc §10)
    manaFloatColor: '#60a5fa', // "+N" of Mana recovered
    // The words of what happens with no number (design-doc §10, «Effetti visivi»), by key: Events.say. color null = the neutral one of the CSS.
    floats: {
      brokeFree: { label: 'Broke free!', color: null }, stillHeld: { label: 'Still held', color: null },
      resisted: { label: 'Resisted', color: null }, immune: { label: 'Immune', color: null },
      concentrationLost: { label: 'Concentration lost', color: null }, riposte: { label: 'Riposte!', color: null }, counter: { label: 'Counter!', color: null },
      disarmed: { label: 'Disarmed', color: null }, disarmFailed: { label: 'Failed', color: null },
      secretDoor: { label: 'Secret door!', color: null }, outOfArrows: { label: 'Out of arrows', color: null },
      restored: { label: 'Restored', color: '#4ade80' },
      tooHeavy: { label: 'Too heavy', color: null }, outOfTime: { label: 'Out of time', color: null }, // Take All left something behind (design-doc §16)
    },
    lootNoticeMs: 5000, // how long the "There is loot here" notice stays if nobody answers it
    cameraPlayerY: 0.5,
    statusRingSlots: 8, statusRingMax: 12, // dots around an avatar: 45° apart up to 8, closer together up to 12 (no more are drawn; the chips list all)
    cullMarginRows: 3, // rows drawn above and below the viewport (design-doc §2)
    logDomLines: 30, // entries the strip of the log keeps in the DOM (its last ones; open, it draws the whole history)
    logOpenTopRem: 3.75, // the top of the open log, from the top of the screen: just under the header (design-doc §10)
    logOpenMs: 180, // how long the log takes to open or close (the CSS transition of #hud-log has the same)
    sheetAnimationMs: 180,
  },
};
