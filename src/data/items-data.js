/**
 * items-data.js
 *
 * Pure data definitions for every item in the game. No game logic lives
 * here — only stats and flavor text, as described in the design doc
 * (section 5, "Equipaggiamento e inventario"). Adding a new item means
 * adding an entry here, never touching the combat/inventory engines.
 *
 * Every item has:
 *  - category: one of CATEGORIES below — drives the inventory filter UI
 *    and which "verbs" (Equip/Consume/Drop) apply to it.
 *  - description: short flavor/explanatory text, shown on the item's
 *    info card.
 *  - icon: a game-icons.net key (`GiXxx`, resolved against
 *    data/icon-paths-data.js by ui/icons.js's Game.iconSvg), used
 *    whenever the item has no picture of its own (no item images exist
 *    yet at all — everything currently renders via its icon).
 *  - rarity: 'common' | 'rare' | 'epic' (an epic item is unique: there is never a second one in a game). An item of good make is a
 *    common weapon or protection with rarity 'fine' in its instance part (entities/entity-model.js, data/item-affixes-data.js)
 *  - tier (weapons and protections): its power, the grade T of the region from which it can be found; the loot draws the items of the grades
 *    near T (engine/loot-engine.js, design-doc §16). Consumables and ammunition have none: they come up at every depth
 *  - iconColor (optional): the colour of its icon when it has no rarity (Rules.itemColors; a potion)
 *  - value: its price in gold, new, of common make (a wand: of grade 1, with all its charges); what a copy costs and sells for is
 *    engine/item-value.js's (design-doc §5 «Negozi»). Natural weapons have none: they are not sold. An ingredient's is 4 per essence
 *  - essences (ingredients): what it gives to the alchemy, { essenceId: count } (data/alchemy-data.js, design-doc §5 «Alchimia e unguenti»)
 *  - shopKind (optional): the kind of goods it is for the shops when not the one of its category (the net and the caltrops are the armourer's)
 *  - coating (unguents): { abilityId, hits }: what the weapon it is put on carries, for how many blows that land
 *  - weightKg: 0 for ingredients (unlimited carry, design doc section 5);
 *    every other category counts against the character's carry limit.
 *  - slot: which equip-slot TYPE the item goes into (see
 *    entities/entity-model.js's EQUIP_SLOTS for the full slot list and
 *    how many physical instances of each type exist — e.g. 'hand' has
 *    2 instances, 'ring' has 2, 'quick' has 6). null for items that can
 *    never be equipped (ingredients, quest items, and — for now —
 *    consumables that aren't potions).
 */

window.Game = window.Game || {};

window.Game.ItemsData = {
  // The categories of what can be worn in the Body slot: every such item declares one in `equipType`. They decide the sprite of the character (nothing on the body is `unarmored`).
  BODY_TYPES: ['light_armor', 'heavy_armor', 'robe', 'unarmored'],

  CATEGORIES: ['weapon', 'armor', 'consumable', 'ammunition', 'magic', 'ingredient', 'quest'],

  weapons: {
    long_sword: {
      id: 'long_sword', value: 30,
      name: 'Long Sword',
      category: 'weapon',
      description: 'A well-balanced blade, equally at home cutting through cloth or hide.',
      icon: 'GiBroadsword',
      slot: 'hand',
      damageDice: { count: 1, sides: 8 }, // 1d8
      damageType: 'slashing',
      magic: false,
      handling: 'heavy', // 'heavy': speed and damage with Strength; 'light': speed with Agility, piercing with Agility; 'fixed' (shields): its own (design-doc §5)
      twoHanded: false,
      rarity: 'common', // wear per attack: Rules.wearRate (design-doc §5)
      tier: 1, // its power: from which grade of region it can be found (design-doc §16)
      rangeCells: 1,
      speedSeconds: 4,
      weightKg: 1.5,
      durabilityMax: 100,
    },
    dagger: {
      id: 'dagger', value: 15, name: 'Dagger', category: 'weapon', icon: 'GiPlainDagger', slot: 'hand',
      description: 'A short, light blade: quick in the hand, quick to strike again.',
      damageDice: { count: 1, sides: 4 }, damageType: 'piercing', magic: false, handling: 'light', twoHanded: false,
      rarity: 'common', tier: 1, rangeCells: 1, speedSeconds: 2.5, weightKg: 0.5, durabilityMax: 100,
    },
    studded_mace: {
      id: 'studded_mace', value: 120, name: 'Studded Mace', category: 'weapon', icon: 'GiSpikedMace', slot: 'hand',
      description: 'A heavy head of iron studs that crushes rather than cuts.',
      damageDice: { count: 1, sides: 8, bonus: 1 }, damageType: 'blunt', magic: false, handling: 'heavy', twoHanded: false,
      rarity: 'rare', tier: 2, rangeCells: 1, speedSeconds: 4.5, weightKg: 2.5, durabilityMax: 100,
    },
    greatsword: {
      id: 'greatsword', value: 140, name: 'Greatsword', category: 'weapon', icon: 'GiRelicBlade', slot: 'hand',
      description: 'A long blade that needs both hands, and rewards a strong arm.',
      damageDice: { count: 2, sides: 6 }, damageType: 'slashing', magic: false, handling: 'heavy', twoHanded: true,
      rarity: 'rare', tier: 2, rangeCells: 1, speedSeconds: 5.5, weightKg: 4, durabilityMax: 100,
    },
    gnarled_staff: {
      id: 'gnarled_staff', value: 25, name: 'Gnarled Staff', category: 'weapon', icon: 'GiWizardStaff', slot: 'hand',
      description: 'A twisted length of root wood, carved with crude marks. It hums faintly in a caster\'s hand.',
      damageDice: { count: 1, sides: 4, bonus: 1 }, damageType: 'blunt', magic: false, handling: 'heavy', twoHanded: true,
      rarity: 'common', tier: 1, rangeCells: 1, speedSeconds: 4, weightKg: 1.5, durabilityMax: 100,
      bonuses: { intelligence: 1 },
    },
    // The fighting staff (design-doc §5): the two-handed weapon of the first grade. It hits less than a long sword and as often, and it parries
    // (+1 absorption while wielded): a step and a blow fit in a turn, unlike the greatsword's.
    quarterstaff: {
      id: 'quarterstaff', value: 25, name: 'Quarterstaff', category: 'weapon', icon: 'GiBo', slot: 'hand',
      description: 'A long shaft of seasoned ash, bound at the grip: it strikes, sweeps and turns a blow aside.',
      damageDice: { count: 2, sides: 3 }, damageType: 'blunt', magic: false, handling: 'heavy', twoHanded: true,
      rarity: 'common', tier: 1, rangeCells: 1, speedSeconds: 4, weightKg: 2, durabilityMax: 100,
      bonuses: { absorb: 1 },
    },
    ritual_dagger: {
      id: 'ritual_dagger', value: 70, name: 'Ritual Dagger', category: 'weapon', icon: 'GiDrippingKnife', slot: 'hand',
      description: 'A thin blade stained dark. Whoever holds it feels a little more of the unseen.',
      damageDice: { count: 1, sides: 4, bonus: 1 }, damageType: 'piercing', magic: false, handling: 'light', twoHanded: false,
      rarity: 'rare', tier: 1, rangeCells: 1, speedSeconds: 2.5, weightKg: 0.6, durabilityMax: 100,
      bonuses: { maxMana: 2 },
    },
    short_bow: {
      id: 'short_bow', value: 35,
      name: 'Short Bow',
      category: 'weapon',
      description: 'A light hunting bow, quick to draw but with limited stopping power.',
      icon: 'GiPocketBow',
      slot: 'hand',
      damageDice: { count: 1, sides: 6 }, // 1d6
      damageType: 'piercing',
      magic: false,
      handling: 'light',
      twoHanded: true, // takes both hands: equipping it puts the shield (and any other weapon) back in the backpack
      ammo: 'arrow', // each shot uses one arrow of this type from the Quiver slot (the enemies' shots are free)
      rarity: 'common',
      tier: 1,
      rangeCells: 4,
      speedSeconds: 3,
      weightKg: 1,
      durabilityMax: 100,
    },
    grukk_club: {
      id: 'grukk_club', value: 150, name: "Grukk's Club", category: 'weapon', icon: 'GiSpikedBat', slot: 'hand',
      description: 'A knotted club studded with iron, the badge of the goblin chief. Heavy, slow, and it leaves no one standing.',
      damageDice: { count: 1, sides: 10 }, damageType: 'blunt', magic: false, handling: 'heavy', twoHanded: false,
      rarity: 'epic', rangeCells: 1, speedSeconds: 4.5, weightKg: 3, durabilityMax: 100, // epic: unique, only from Grukk (design-doc §5)
      bonuses: { strength: 1 }, abilities: [{ abilityId: 'stunning_hit', trigger: 'onHit', chance: 0.12 }], // the chief's own: a stronger arm, a blow that stuns
    },
    ogre_club: {
      id: 'ogre_club', value: 250, name: "Ogre's Club", category: 'weapon', icon: 'GiBoneMace', slot: 'hand',
      description: 'A tree trunk bound with bone and iron. Only something the size of an ogre was meant to swing it.',
      damageDice: { count: 2, sides: 8 }, damageType: 'blunt', magic: false, handling: 'heavy', twoHanded: true,
      rarity: 'epic', rangeCells: 1, speedSeconds: 5.8, weightKg: 6, durabilityMax: 100, // epic: unique, only from the Ogre
    },
    ancient_sword: {
      id: 'ancient_sword', value: 90, name: 'Ancient Sword', category: 'weapon', icon: 'GiBroadsword', slot: 'hand',
      description: 'A long blade from a forgotten age, pitted but still keen.',
      damageDice: { count: 1, sides: 8, bonus: 1 }, damageType: 'slashing', magic: false, handling: 'heavy', twoHanded: false,
      rarity: 'common', tier: 3, rangeCells: 1, speedSeconds: 4, weightKg: 1.8, durabilityMax: 100,
    },
    bone_bow: {
      id: 'bone_bow', value: 100, name: 'Bone Bow', category: 'weapon', icon: 'GiBowString', slot: 'hand',
      description: 'A bow of bone and sinew. It never warps, and it never forgives.',
      damageDice: { count: 1, sides: 8 }, damageType: 'piercing', magic: false, handling: 'light', twoHanded: true, ammo: 'arrow',
      rarity: 'common', tier: 3, rangeCells: 5, speedSeconds: 4, weightKg: 1.2, durabilityMax: 100,
    },
    velkhar_staff: {
      id: 'velkhar_staff', value: 350, name: "Vel'Khar's Staff", category: 'weapon', icon: 'GiSkullStaff', slot: 'hand',
      description: 'A staff of black bone crowned with a skull. The dead listen to who holds it.',
      damageDice: { count: 1, sides: 6 }, damageType: 'blunt', magic: false, handling: 'heavy', twoHanded: true,
      bonuses: { intelligence: 2, maxMana: 6 },
      rarity: 'epic', rangeCells: 1, speedSeconds: 4, weightKg: 2, durabilityMax: 100, // epic: unique, only from Vel'Khar
    },
    axe: {
      id: 'axe', value: 60, name: 'Axe', category: 'weapon', icon: 'GiWoodAxe', slot: 'hand',
      description: 'A heavy bearded axe: slow, and every blow bites deep.',
      damageDice: { count: 1, sides: 10 }, damageType: 'slashing', magic: false, handling: 'heavy', twoHanded: false,
      rarity: 'common', tier: 2, rangeCells: 1, speedSeconds: 4.5, weightKg: 2.5, durabilityMax: 100,
    },
    short_sword: {
      id: 'short_sword', value: 25, name: 'Short Sword', category: 'weapon', icon: 'GiGladius', slot: 'hand',
      description: 'A short straight blade: a little slower than a dagger, and it cuts deeper.',
      damageDice: { count: 1, sides: 6 }, damageType: 'slashing', magic: false, handling: 'light', twoHanded: false,
      rarity: 'common', tier: 1, rangeCells: 1, speedSeconds: 3, weightKg: 1, durabilityMax: 100,
    },
    cudgel: {
      id: 'cudgel', value: 20, name: 'Cudgel', category: 'weapon', icon: 'GiWoodClub', slot: 'hand',
      description: 'A short knotted club, light enough to swing fast. It bruises rather than cuts.',
      damageDice: { count: 2, sides: 3 }, damageType: 'blunt', magic: false, handling: 'light', twoHanded: false,
      rarity: 'common', tier: 1, rangeCells: 1, speedSeconds: 3.5, weightKg: 1.2, durabilityMax: 100,
    },
    rapier: {
      id: 'rapier', value: 120, name: 'Rapier', category: 'weapon', icon: 'GiDaggerRose', slot: 'hand',
      description: 'A slender duelling blade that finds the gaps in any guard.',
      damageDice: { count: 1, sides: 6, bonus: 1 }, damageType: 'piercing', magic: false, handling: 'light', twoHanded: false,
      rarity: 'rare', tier: 2, rangeCells: 1, speedSeconds: 3, weightKg: 1, durabilityMax: 100,
    },
    whip: {
      id: 'whip', value: 100, name: 'Whip', category: 'weapon', icon: 'GiWhip', slot: 'hand',
      description: 'A braided leather lash that reaches two steps away, over the head of whoever stands between.',
      damageDice: { count: 1, sides: 4 }, damageType: 'slashing', magic: false, handling: 'light', twoHanded: false,
      rarity: 'rare', tier: 2, rangeCells: 2, speedSeconds: 3, weightKg: 1, durabilityMax: 100,
    },
    long_bow: {
      id: 'long_bow', value: 130, name: 'Long Bow', category: 'weapon', icon: 'GiBowArrow', slot: 'hand',
      description: 'A tall bow of yew: slow to draw, and it strikes from far away.',
      damageDice: { count: 1, sides: 8, bonus: 1 }, damageType: 'piercing', magic: false, handling: 'light', twoHanded: true, ammo: 'arrow',
      rarity: 'rare', tier: 2, rangeCells: 7, speedSeconds: 5, weightKg: 1.5, durabilityMax: 100,
    },
  },

  protections: {
    dark_robes: {
      id: 'dark_robes', value: 160, name: 'Dark Robes', category: 'armor', icon: 'GiRobe', slot: 'body', equipType: 'robe',
      description: 'Black robes stitched with runes of the grave: they turn little, and they feed the Mana.',
      absorption: 1, bonuses: { maxMana: 4 }, rarity: 'rare', tier: 3, weightKg: 1.5, durabilityMax: 100,
    },
    leather_jerkin: {
      id: 'leather_jerkin', value: 30, name: 'Leather Jerkin', category: 'armor', icon: 'GiLeatherVest', slot: 'body', equipType: 'light_armor',
      description: 'Boiled leather sewn in thick panels: it turns a scratch, not a blade.',
      absorption: 2, rarity: 'common', tier: 1, weightKg: 3, durabilityMax: 100,
    },
    wooden_shield: {
      id: 'wooden_shield', value: 25,
      name: 'Wooden Shield',
      category: 'armor',
      description: 'A simple round shield, banded with iron at the rim.',
      icon: 'GiRoundShield',
      slot: 'hand',
      rarity: 'common',
      tier: 1,
      absorption: 2,
      // A shield can also strike (design-doc §5): this is its attack profile, read as a weapon by EntityModel.weaponSlots. Heavy: its speed scales with Strength.
      shieldAttack: { damageDice: { count: 1, sides: 4 }, damageType: 'blunt', magic: false, handling: 'fixed', rangeCells: 1, speedSeconds: 3 },
      weightKg: 2.5,
      durabilityMax: 100,
    },
    // Heavy Armor: heavier and stronger than the light one; its numbers are for trying the game (and the sprite of the heavy kind) and get tuned with the content (roadmap Fase 7).
    heavy_armor: {
      id: 'heavy_armor', value: 100,
      name: 'Heavy Armor',
      category: 'armor',
      description: 'Riveted plates over chain mail. It stops a lot, and you feel every kilo of it.',
      icon: 'GiChainMail',
      slot: 'body',
      equipType: 'heavy_armor',
      rarity: 'common',
      tier: 2,
      absorption: 4, // not 5: against the common foes' small blows a 5 made it every build's armour (tools/balance)
      weightKg: 12,
      durabilityMax: 100,
    },
    light_armor: {
      id: 'light_armor', value: 45,
      name: 'Light Armor',
      category: 'armor',
      description: 'Boiled leather over padded cloth — not much protection, but it barely slows you down.',
      icon: 'GiLeatherArmor',
      slot: 'body',
      equipType: 'light_armor', // the category of what goes in the Body slot (ItemsData.BODY_TYPES): it names the sprite of whoever wears it (char-light_armor-sprite.png); an item's own picture (char-[id]) comes first, and `sprite` lends it another's
      rarity: 'common',
      tier: 1,
      absorption: 3,
      weightKg: 6,
      durabilityMax: 100,
    },
  },

  // Ammunition: stackable, equipped in the Quiver slot (only what is in the Quiver can be shot). Each kind of ammunition has its own type
  // (`ammoType`, which a weapon names in `ammo`); there will be several kinds of arrows.
  ammunition: {
    wooden_arrows: {
      id: 'wooden_arrows', value: 1,
      name: 'Wooden Arrows',
      category: 'ammunition',
      description: 'Plain arrows with goose-feather fletching.',
      icon: 'GiBowArrow',
      slot: 'quiver',
      ammoType: 'arrow',
      weightKg: 0.05, // each
      stackable: true,
    },
  },

  // The bare hands of a creature that wields nothing (design-doc §5): never in a slot, never dropped, no wear. Light for speed (Agility); a natural
  // weapon for the damage (the reduced Strength bonus, no piercing from Agility: Rules.meleeStrengthBonus).
  naturalWeapons: {
    fists: {
      id: 'fists',
      name: 'Fists',
      icon: 'GiPunch', // the bare punch (not GiPunchBlast: that one is Power Strike's)
      damageDice: { count: 1, sides: 2 }, // 1d2
      damageType: 'blunt',
      magic: false,
      handling: 'light',
      rangeCells: 1,
      speedSeconds: 3,
    },
  },

  consumables: {
    health_potion: {
      id: 'health_potion', value: 15,
      name: 'Health Potion',
      category: 'consumable',
      description: 'A ruby-red tonic. Drinking it knits wounds shut almost instantly.',
      icon: 'GiHealthPotion',
      iconColor: '#A13A3A', // (it has no rarity: its own colour, Rules.itemColors)
      slot: 'quick',
      abilities: [{ abilityId: 'drink_healing', trigger: 'use' }], // what it is for, and its seconds, are those of the ability (engine/item-abilities.js)
      weightKg: 0.25,
      stackable: true,
      tier: 1,
    },
    // The repair kit (design-doc §5): one unit repairs one item that wears (worn or in the backpack), out of combat only; it is not drunk, so it has
    // no use ability: the kit opens the list of what it can repair (engine/equipment-commands.js repairable / repair).
    repair_kit: {
      id: 'repair_kit', value: 15, name: 'Repair Kit', category: 'consumable', icon: 'GiHammerNails', iconColor: '#C08457', slot: 'quick', repair: true,
      description: 'Tools, rivets and leather straps to mend a weapon, a shield or an armour in the field. Not in a fight.',
      weightKg: 0.5, stackable: true,
    },
    // Throwables (design-doc §5): thrown at a target from a quick slot, used up; `imprint`: the modifier their ability works with (fixed for a
    // kind: they stack), their tier follows it. Colour by what they do.
    fire_flask: {
      id: 'fire_flask', value: 15, name: 'Fire Flask', category: 'consumable', icon: 'GiFireBottle', iconColor: '#EA580C', slot: 'quick', tier: 1, imprint: 2,
      description: 'A stoppered flask of alchemical fire: thrown, it bursts into flame over a cell and its neighbours.',
      abilities: [{ abilityId: 'throw_fire_flask', trigger: 'use' }], weightKg: 0.5, stackable: true,
    },
    greater_fire_flask: {
      id: 'greater_fire_flask', value: 35, name: 'Greater Fire Flask', category: 'consumable', icon: 'GiInfernoBomb', iconColor: '#EA580C', slot: 'quick', tier: 2, imprint: 6,
      description: 'A heavier flask of a fiercer fire: thrown, it bursts over a cell and its neighbours.',
      abilities: [{ abilityId: 'throw_fire_flask', trigger: 'use' }], weightKg: 0.5, stackable: true,
    },
    net: {
      id: 'net', shopKind: 'tool', value: 12, name: 'Net', category: 'consumable', icon: 'GiFishingNet', iconColor: '#B08A5A', slot: 'quick', tier: 1, imprint: 2,
      description: 'A weighted net: thrown on an enemy, it may hold it in place until it breaks free.',
      abilities: [{ abilityId: 'throw_net', trigger: 'use' }], weightKg: 0.5, stackable: true,
    },
    caltrops_bag: {
      id: 'caltrops_bag', shopKind: 'tool', value: 12, name: 'Caltrops Bag', category: 'consumable', icon: 'GiCaltrops', iconColor: '#94A3B8', slot: 'quick', tier: 1, imprint: 2,
      description: 'A pouch of iron spikes to scatter over a cell and its neighbours, for 4 turns.',
      abilities: [{ abilityId: 'throw_caltrops', trigger: 'use' }], weightKg: 0.5, stackable: true,
    },
    // The other potions (design-doc §5): each its own icon and colour, a potion of the grade above too (so they are told apart in a quick slot);
    // a potion with a tier never comes up above the grade of the region, and does not fade below it (engine/loot-engine.js).
    greater_health_potion: {
      id: 'greater_health_potion', value: 35, name: 'Greater Health Potion', category: 'consumable', icon: 'GiHeartBottle', iconColor: '#A13A3A', slot: 'quick', tier: 2,
      description: 'A heart-shaped flask of deep red: it closes even grievous wounds.',
      abilities: [{ abilityId: 'drink_greater_healing', trigger: 'use' }], weightKg: 0.25, stackable: true,
    },
    mana_potion: {
      id: 'mana_potion', value: 15, name: 'Mana Potion', category: 'consumable', icon: 'GiRoundPotion', iconColor: '#4A5B8C', slot: 'quick', tier: 1,
      description: 'A round flask of blue light: the Mana flows back as you drink.',
      abilities: [{ abilityId: 'drink_mana', trigger: 'use' }], weightKg: 0.25, stackable: true,
    },
    greater_mana_potion: {
      id: 'greater_mana_potion', value: 35, name: 'Greater Mana Potion', category: 'consumable', icon: 'GiPotionBall', iconColor: '#4A5B8C', slot: 'quick', tier: 2,
      description: 'A sphere of glowing blue: much of the Mana flows back as you drink.',
      abilities: [{ abilityId: 'drink_greater_mana', trigger: 'use' }], weightKg: 0.25, stackable: true,
    },
    antidote: {
      id: 'antidote', value: 12, name: 'Antidote', category: 'consumable', icon: 'GiStandingPotion', iconColor: '#84CC16', slot: 'quick',
      description: 'A bitter green draught that drives poison and disease out of the blood.',
      abilities: [{ abilityId: 'drink_antidote', trigger: 'use' }], weightKg: 0.25, stackable: true,
    },
    potion_of_might: {
      id: 'potion_of_might', value: 20, name: 'Potion of Might', category: 'consumable', icon: 'GiSpiralBottle', iconColor: '#F97316', slot: 'quick', tier: 1,
      description: 'A fiery brew: for three turns every blow lands harder.',
      abilities: [{ abilityId: 'drink_might', trigger: 'use' }], weightKg: 0.25, stackable: true,
    },
    potion_of_stone_skin: {
      id: 'potion_of_stone_skin', value: 20, name: 'Potion of Stone Skin', category: 'consumable', icon: 'GiSquareBottle', iconColor: '#A8A29E', slot: 'quick', tier: 1,
      description: 'A gritty grey draught: for three turns the skin hardens like stone.',
      abilities: [{ abilityId: 'drink_stone_skin', trigger: 'use' }], weightKg: 0.25, stackable: true,
    },
    potion_of_evasion: {
      id: 'potion_of_evasion', value: 30, name: 'Potion of Evasion', category: 'consumable', icon: 'GiBottledBolt', iconColor: '#FACC15', slot: 'quick', tier: 2,
      description: 'A crackling yellow tonic: for three turns you move before the blow does.',
      abilities: [{ abilityId: 'drink_evasion', trigger: 'use' }], weightKg: 0.25, stackable: true,
    },
    potion_of_warding: {
      id: 'potion_of_warding', value: 30, name: 'Potion of Warding', category: 'consumable', icon: 'GiBottleVapors', iconColor: '#2DD4BF', slot: 'quick', tier: 2,
      description: 'A misty draught: for three turns fire, cold, lightning and acid bite less.',
      abilities: [{ abilityId: 'drink_warding', trigger: 'use' }], weightKg: 0.25, stackable: true,
    },
    // Unguents (design-doc §5 «Alchimia e unguenti»): made by the character, put on the weapon in hand (3 s, Rules.alchemy.applySeconds); for
    // the next `coating.hits` blows that land, the weapon carries `coating.abilityId` at 100% (engine/item-abilities.js).
    venom_unguent: {
      id: 'venom_unguent', value: 18, name: 'Venom Unguent', category: 'consumable', icon: 'GiVial', iconColor: '#84CC16', slot: 'quick', weightKg: 0.25, stackable: true, tier: 1,
      coating: { abilityId: 'envenom', hits: 5 },
      description: 'A green paste that clings to a blade: the next blows that land poison.',
    },
    fire_oil: {
      id: 'fire_oil', value: 30, name: 'Fire Oil', category: 'consumable', icon: 'GiFireflake', iconColor: '#EA580C', slot: 'quick', weightKg: 0.25, stackable: true, tier: 2,
      coating: { abilityId: 'ignite', hits: 5 },
      description: 'A thick oil that catches at the first strike: the next blows that land set ablaze.',
    },
    serrated_paste: {
      id: 'serrated_paste', value: 30, name: 'Serrated Paste', category: 'consumable', icon: 'GiBloodySword', iconColor: '#DC2626', slot: 'quick', weightKg: 0.25, stackable: true, tier: 2,
      coating: { abilityId: 'lacerate', hits: 5 },
      description: 'A gritty paste of ground shards: the next blows that land open bleeding wounds.',
    },
    // The TOMES (design-doc §5 «Libri»): read once (from the backpack, out of combat) and gone, for good: +1 to an attribute, or +1 skill point.
    // Never in the loot table nor in a shop today: only, very rarely, in the chest of a secret area (Rules.generation.chest.tomeChance).
    tome_of_strength: { id: 'tome_of_strength', value: 600, name: 'Tome of Strength', category: 'consumable', tome: true, useLabel: 'Read', icon: 'GiBookCover', iconColor: '#C76666', slot: null,
      description: 'A heavy book of exercises and secrets. Read to the end, it leaves you stronger in body or mind, for good.', abilities: [{ abilityId: 'read_tome_strength', trigger: 'use' }], weightKg: 1, stackable: true },
    tome_of_agility: { id: 'tome_of_agility', value: 600, name: 'Tome of Agility', category: 'consumable', tome: true, useLabel: 'Read', icon: 'GiBookCover', iconColor: '#D7AE42', slot: null,
      description: 'A heavy book of exercises and secrets. Read to the end, it leaves you stronger in body or mind, for good.', abilities: [{ abilityId: 'read_tome_agility', trigger: 'use' }], weightKg: 1, stackable: true },
    tome_of_constitution: { id: 'tome_of_constitution', value: 600, name: 'Tome of Constitution', category: 'consumable', tome: true, useLabel: 'Read', icon: 'GiBookCover', iconColor: '#6CC78D', slot: null,
      description: 'A heavy book of exercises and secrets. Read to the end, it leaves you stronger in body or mind, for good.', abilities: [{ abilityId: 'read_tome_constitution', trigger: 'use' }], weightKg: 1, stackable: true },
    tome_of_intelligence: { id: 'tome_of_intelligence', value: 600, name: 'Tome of Intelligence', category: 'consumable', tome: true, useLabel: 'Read', icon: 'GiBookCover', iconColor: '#A698CE', slot: null,
      description: 'A heavy book of exercises and secrets. Read to the end, it leaves you stronger in body or mind, for good.', abilities: [{ abilityId: 'read_tome_intelligence', trigger: 'use' }], weightKg: 1, stackable: true },
    tome_of_skill: { id: 'tome_of_skill', value: 800, name: 'Tome of Insight', category: 'consumable', tome: true, useLabel: 'Read', icon: 'GiBookAura', iconColor: '#DED2B8', slot: null,
      description: 'Pages that glow faintly as you turn them: what they teach is a skill you can learn.', abilities: [{ abilityId: 'read_tome_skill', trigger: 'use' }], weightKg: 1, stackable: true },
  },

  ingredients: {
    // Ingredients from disarmed traps (design-doc §15)
    rusted_spring: {
      id: 'rusted_spring', value: 4, essences: { swift: 1 }, name: 'Rusted Spring', category: 'ingredient', description: 'A coiled steel spring from a blade trap, flaked with rust.',
      icon: 'GiSpring', slot: null, weightKg: 0, stackable: true,
    },
    venom_vial: {
      id: 'venom_vial', value: 8, essences: { toxic: 2 }, name: 'Venom Vial', category: 'ingredient', description: 'A tiny glass vial of the poison that coated the darts.',
      icon: 'GiPoisonBottle', slot: null, weightKg: 0, stackable: true,
    },
    iron_weight: {
      id: 'iron_weight', value: 4, essences: { sturdy: 1 }, name: 'Iron Weight', category: 'ingredient', description: 'The heavy counterweight that swung the hammer.',
      icon: 'GiWeight', slot: null, weightKg: 0, stackable: true,
    },
    rune_shard: {
      id: 'rune_shard', value: 4, essences: { arcane: 1 }, name: 'Rune Shard', category: 'ingredient', description: 'A chip of carved stone that still hums with the trap\'s magic.',
      icon: 'GiRuneStone', slot: null, weightKg: 0, stackable: true,
    },
    tangled_cord: {
      id: 'tangled_cord', value: 4, essences: { binding: 1 }, name: 'Tangled Cord', category: 'ingredient', description: 'Knotted rope from a net trap, still strong.',
      icon: 'GiRopeCoil', slot: null, weightKg: 0, stackable: true,
    },
    goblin_ear: {
      id: 'goblin_ear', value: 4, essences: { fiery: 1 }, name: 'Goblin Ear', category: 'ingredient', description: 'A pointed, leathery ear. Proof of a goblin less.',
      icon: 'GiGoblinHead', slot: null, weightKg: 0, stackable: true,
    },
    glowing_mushroom: {
      id: 'glowing_mushroom', value: 12, essences: { vital: 2, arcane: 1 }, name: 'Glowing Mushroom', category: 'ingredient', description: 'A pale cap that glows a soft green in the dark.',
      icon: 'GiMushroomGills', slot: null, weightKg: 0, stackable: true,
    },
    ritual_ash: {
      id: 'ritual_ash', value: 8, essences: { fiery: 1, arcane: 1 }, name: 'Ritual Ash', category: 'ingredient', description: 'Grey ash from a burnt offering, still faintly warm.',
      icon: 'GiDustCloud', slot: null, weightKg: 0, stackable: true,
    },
    spider_silk: {
      id: 'spider_silk', value: 8, essences: { binding: 1, toxic: 1 }, name: 'Spider Silk', category: 'ingredient', description: 'A wad of sticky silk pulled from a cave spider.',
      icon: 'GiSpiderWeb', slot: null, weightKg: 0, stackable: true,
    },
    rat_tail: {
      id: 'rat_tail', value: 4, essences: { vital: 1 },
      name: 'Rat Tail',
      category: 'ingredient',
      description: 'A coarse, hairless tail. Alchemists buy these by the sack.',
      icon: 'GiRat',
      slot: null,
      weightKg: 0, // ingredients don't count toward carry weight (design doc, section 5)
      stackable: true,
    },
    bone_dust: { id: 'bone_dust', value: 4, essences: { binding: 1 }, name: 'Bone Dust', category: 'ingredient', icon: 'GiPowder', slot: null, weightKg: 0, stackable: true, description: 'Grey dust that was once a man.' },
    ghoul_claw: { id: 'ghoul_claw', value: 8, essences: { toxic: 1, vital: 1 }, name: 'Ghoul Claw', category: 'ingredient', icon: 'GiClawSlashes', slot: null, weightKg: 0, stackable: true, description: 'A black claw that still numbs the fingers.' },
    ectoplasm: { id: 'ectoplasm', value: 8, essences: { arcane: 2 }, name: 'Ectoplasm', category: 'ingredient', icon: 'GiGhost', slot: null, weightKg: 0, stackable: true, description: 'A cold, faintly glowing slime left by a specter.' },
    orc_tusk: { id: 'orc_tusk', value: 8, essences: { fiery: 1, sturdy: 1 }, name: 'Orc Tusk', category: 'ingredient', icon: 'GiBoarTusks', slot: null, weightKg: 0, stackable: true, description: 'A yellowed tusk, as long as a finger and as hard as stone.' },
    acid_gel: { id: 'acid_gel', value: 8, essences: { toxic: 1, binding: 1 }, name: 'Acid Gel', category: 'ingredient', icon: 'GiAcidBlob', slot: null, weightKg: 0, stackable: true, description: 'A quivering lump of a slime, still faintly hissing.' },
    warg_pelt: { id: 'warg_pelt', value: 8, essences: { swift: 1, vital: 1 }, name: 'Warg Pelt', category: 'ingredient', icon: 'GiWolfHead', slot: null, weightKg: 0, stackable: true, description: 'A coarse grey pelt that still smells of the hunt.' },
    // The ingredients of the places (design-doc §5 «Alchimia», §16): no creature carries them; the remains and the supply crates of their region hold them
    // (regions-data.js `ingredients`). The Glowing Mushroom, above, is the one of the Fungal Caverns.
    marsh_root: { id: 'marsh_root', value: 8, essences: { vital: 1, binding: 1 }, name: 'Marsh Root', category: 'ingredient', icon: 'GiPlantRoots', slot: null, weightKg: 0, stackable: true, description: 'A pale, knotted root pulled from the mud, tough as cord.' },
    grave_moss: { id: 'grave_moss', value: 8, essences: { vital: 1, arcane: 1 }, name: 'Grave Moss', category: 'ingredient', icon: 'GiGraveFlowers', slot: null, weightKg: 0, stackable: true, description: 'A soft green moss that grows only on old tombs.' },
    ogre_hide: { id: 'ogre_hide', value: 8, essences: { sturdy: 2 }, name: 'Ogre Hide', category: 'ingredient', icon: 'GiAnimalHide', slot: null, weightKg: 0, stackable: true, description: 'A slab of hide thick as a shield.' },
    crab_shell: {
      id: 'crab_shell', value: 4, essences: { sturdy: 1 }, name: 'Crab Shell', category: 'ingredient', icon: 'GiCrabClaw', slot: null, weightKg: 0, stackable: true,
      description: 'A plate of a giant crab\'s carapace, hard as stone and light as bark.',
    },
  },

  // Accessories (design-doc §5 «Accessori e bonus»): the slots Necklace, Ring (two: two rings that are the same add up), Belt and Boots; only
  // bonuses while worn (an item that casts is a wand, an effect of its own is an epic's). All rare, none of good make; they do not wear.
  magicItems: {
    ring_of_strength: {
      id: 'ring_of_strength', value: 180, name: 'Ring of Strength', category: 'magic', icon: 'GiRing', slot: 'ring', rarity: 'rare', tier: 1, weightKg: 0.05,
      bonuses: { strength: 1 },
      description: 'A plain band that lends its wearer a little more strength.',
    },
    ring_of_agility: {
      id: 'ring_of_agility', value: 180, name: 'Ring of Agility', category: 'magic', icon: 'GiRing', slot: 'ring', rarity: 'rare', tier: 1, weightKg: 0.05,
      bonuses: { agility: 1 },
      description: 'A plain band that lends its wearer a little more agility.',
    },
    ring_of_constitution: {
      id: 'ring_of_constitution', value: 180, name: 'Ring of Constitution', category: 'magic', icon: 'GiDiamondRing', slot: 'ring', rarity: 'rare', tier: 1, weightKg: 0.05,
      bonuses: { constitution: 1 },
      description: 'A plain band that lends its wearer a little more constitution.',
    },
    ring_of_intelligence: {
      id: 'ring_of_intelligence', value: 180, name: 'Ring of Intelligence', category: 'magic', icon: 'GiDiamondRing', slot: 'ring', rarity: 'rare', tier: 1, weightKg: 0.05,
      bonuses: { intelligence: 1 },
      description: 'A plain band that lends its wearer a little more intelligence.',
    },
    greater_ring_of_strength: {
      id: 'greater_ring_of_strength', value: 400, name: 'Greater Ring of Strength', category: 'magic', icon: 'GiRing', slot: 'ring', rarity: 'rare', tier: 2, weightKg: 0.05,
      bonuses: { strength: 2 },
      description: 'A finer band that lends its wearer much more strength.',
    },
    greater_ring_of_agility: {
      id: 'greater_ring_of_agility', value: 400, name: 'Greater Ring of Agility', category: 'magic', icon: 'GiRing', slot: 'ring', rarity: 'rare', tier: 2, weightKg: 0.05,
      bonuses: { agility: 2 },
      description: 'A finer band that lends its wearer much more agility.',
    },
    greater_ring_of_constitution: {
      id: 'greater_ring_of_constitution', value: 400, name: 'Greater Ring of Constitution', category: 'magic', icon: 'GiDiamondRing', slot: 'ring', rarity: 'rare', tier: 2, weightKg: 0.05,
      bonuses: { constitution: 2 },
      description: 'A finer band that lends its wearer much more constitution.',
    },
    greater_ring_of_intelligence: {
      id: 'greater_ring_of_intelligence', value: 400, name: 'Greater Ring of Intelligence', category: 'magic', icon: 'GiDiamondRing', slot: 'ring', rarity: 'rare', tier: 2, weightKg: 0.05,
      bonuses: { intelligence: 2 },
      description: 'A finer band that lends its wearer much more intelligence.',
    },
    ring_of_protection: {
      id: 'ring_of_protection', value: 400, name: 'Ring of Protection', category: 'magic', icon: 'GiGlobeRing', slot: 'ring', rarity: 'rare', tier: 2, weightKg: 0.05,
      bonuses: { absorb: 1 },
      description: 'A ring that turns a little of every blow aside.',
    },
    amulet_of_life: {
      id: 'amulet_of_life', value: 150, name: 'Amulet of Life', category: 'magic', icon: 'GiGemPendant', slot: 'necklace', rarity: 'rare', tier: 1, weightKg: 0.1,
      bonuses: { maxHp: 5 },
      description: 'A warm red stone that keeps a little more life in its wearer.',
    },
    arcane_amulet: {
      id: 'arcane_amulet', value: 160, name: 'Arcane Amulet', category: 'magic', icon: 'GiNecklace', slot: 'necklace', rarity: 'rare', tier: 1, weightKg: 0.1,
      bonuses: { maxMana: 4, manaRegen: 0.25 },
      description: 'A pendant humming with power: more Mana, and it comes back faster in a fight.',
    },
    greater_amulet_of_life: {
      id: 'greater_amulet_of_life', value: 350, name: 'Greater Amulet of Life', category: 'magic', icon: 'GiGemPendant', slot: 'necklace', rarity: 'rare', tier: 2, weightKg: 0.1,
      bonuses: { maxHp: 10 },
      description: 'A deep red stone that keeps much more life in its wearer.',
    },
    greater_arcane_amulet: {
      id: 'greater_arcane_amulet', value: 380, name: 'Greater Arcane Amulet', category: 'magic', icon: 'GiNecklace', slot: 'necklace', rarity: 'rare', tier: 2, weightKg: 0.1,
      bonuses: { maxMana: 8, manaRegen: 0.5 },
      description: 'A pendant thrumming with power: much more Mana, and it comes back faster in a fight.',
    },
    amulet_of_warding: {
      id: 'amulet_of_warding', value: 250, name: 'Amulet of Warding', category: 'magic', icon: 'GiEmeraldNecklace', slot: 'necklace', rarity: 'rare', tier: 2, weightKg: 0.1,
      bonuses: { resist: { fire: 0.1, cold: 0.1, lightning: 0.1, acid: 0.1 } },
      description: 'A green charm against the elements: fire, cold, lightning and acid hurt a little less.',
    },
    amulet_of_focus: {
      id: 'amulet_of_focus', value: 250, name: 'Amulet of Focus', category: 'magic', icon: 'GiPrayerBeads', slot: 'necklace', rarity: 'rare', tier: 2, weightKg: 0.1,
      bonuses: { concentrationHold: 0.15 },
      description: 'Beads to count when the blows come: a concentration is harder to break.',
    },
    leather_boots: {
      id: 'leather_boots', value: 80, name: 'Leather Boots', category: 'magic', icon: 'GiBoots', slot: 'boots', rarity: 'rare', tier: 1, weightKg: 1,
      bonuses: { stepMult: 0.95 },
      description: 'Sturdy boots that make every step a little quicker.',
    },
    elven_boots: {
      id: 'elven_boots', value: 330, name: 'Elven Boots', category: 'magic', icon: 'GiWalkingBoot', slot: 'boots', rarity: 'rare', tier: 2, weightKg: 0.5,
      bonuses: { agility: 1, stepMult: 0.9 },
      description: 'Soft boots of elven make: lighter on the feet, quicker in every step.',
    },
    boots_of_evasion: {
      id: 'boots_of_evasion', value: 300, name: 'Boots of Evasion', category: 'magic', icon: 'GiSonicShoes', slot: 'boots', rarity: 'rare', tier: 2, weightKg: 0.5,
      bonuses: { dodge: 0.05 },
      description: 'Boots that always seem to know where the next blow will fall.',
    },
    leather_belt: {
      id: 'leather_belt', value: 70, name: 'Leather Belt', category: 'magic', icon: 'GiBelt', slot: 'belt', rarity: 'rare', tier: 1, weightKg: 0.3,
      bonuses: { carry: 5 },
      description: 'A wide belt with loops and pouches: you carry more without feeling it.',
    },
    wanderers_belt: {
      id: 'wanderers_belt', value: 220, name: 'Wanderer\'s Belt', category: 'magic', icon: 'GiBeltBuckles', slot: 'belt', rarity: 'rare', tier: 2, weightKg: 0.3,
      bonuses: { carry: 10, stepMult: 0.95 },
      description: 'The belt of someone who walked far: much more to carry, and a lighter step.',
    },
    girdle_of_endurance: {
      id: 'girdle_of_endurance', value: 220, name: 'Girdle of Endurance', category: 'magic', icon: 'GiBeltArmor', slot: 'belt', rarity: 'rare', tier: 2, weightKg: 0.4,
      bonuses: { resist: { poison: 0.2, disease: 0.2 } },
      description: 'A thick girdle that hardens the body against poison and disease.',
    },
  },

  // Wands (design-doc §5): each copy carries the modifier of whoever made it (`power`) and its `charges` (instance part, entities/entity-model.js):
  // its ability works with that modifier, whoever holds it; a charge per use, at 0 it is gone, it never recharges; one weight whatever its charges.
  // A found wand: its grade between `minTier` and the region's, its modifier drawn in that grade's band (Rules.wands), 1 to `maxCharges` charges (full
  // in a chest). Its rarity is only how often it is found: never shown (its colour is what it does).
  wands: {
    wand_of_fire: {
      id: 'wand_of_fire', value: 50, name: 'Wand of Fire', category: 'wand', icon: 'GiCrystalWand', iconColor: '#EA580C', slot: 'quick', minTier: 1, maxCharges: 6, weightKg: 0.3,
      description: 'A wand that hurls a bolt of fire.',
      abilities: [{ abilityId: 'fire_bolt', trigger: 'use' }],
    },
    wand_of_frost: {
      id: 'wand_of_frost', value: 50, name: 'Wand of Frost', category: 'wand', icon: 'GiLunarWand', iconColor: '#38BDF8', slot: 'quick', minTier: 1, maxCharges: 6, weightKg: 0.3,
      description: 'A wand that looses a shard of frost that may slow its target.',
      abilities: [{ abilityId: 'frost_bolt', trigger: 'use' }],
    },
    wand_of_lightning: {
      id: 'wand_of_lightning', value: 60, name: 'Wand of Lightning', category: 'wand', icon: 'GiFairyWand', iconColor: '#FACC15', slot: 'quick', minTier: 2, maxCharges: 6, weightKg: 0.3,
      description: 'A wand that cracks with lightning that leaps from foe to foe.',
      abilities: [{ abilityId: 'lightning_arc', trigger: 'use' }],
    },
    wand_of_binding: {
      id: 'wand_of_binding', value: 60, name: 'Wand of Binding', category: 'wand', icon: 'GiOrbWand', iconColor: '#4ADE80', slot: 'quick', minTier: 2, maxCharges: 6, weightKg: 0.3,
      description: 'A wand whose vines may root every enemy around a cell.',
      abilities: [{ abilityId: 'hold', trigger: 'use' }],
    },
  },

  // Quest items (category 'quest'): they weigh nothing, have no value (nobody buys them), cannot be dropped, and survive the character's death
  // (RunEngine.respawn). The prison's key (roadmap Fase 12): one enemy of the prison's floor carries it; it goes when the character leaves the floor.
  questItems: {
    prison_key: {
      id: 'prison_key', name: 'Prison Key', category: 'quest', icon: 'GiKey', iconColor: '#d4a017', weightKg: 0,
      description: 'A heavy iron key. It opens the prison of this floor.',
    },
  },
};
