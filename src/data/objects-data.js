/**
 * objects-data.js
 *
 * Pure data for the OBJECTS that sit on a cell (design-doc §2 "Oggetti di
 * cella"): the fountain and the traps; chests use the same mechanism later (adventurer remains are NOT an object: they are a terrain, a floor cell that holds loot). An
 * object lives in `cell.object = { id, used }` on top of the terrain; a trap adds `hidden` (not discovered yet), `difficulty` and, for the
 * rune trap, `element` (drawn when the floor is made).
 *
 *   blocksMovement  nobody can enter the cell (a terrain trait cannot override it)
 *   blocksLoS       sight cannot go through it
 *   actions         what the radial menu offers from an ADJACENT cell: { id, label };
 *                   what each action does is in engine/object-actions.js
 *   icon, iconColor the placeholder look; `usedIconColor` is the duller colour once consumed, `usedIcon` another icon then
 *                   (an object without it has no consumed state, e.g. remains)
 *   iconSize        the icon's size as a share of the cell's (default: the whole cell); `opacity` (default 1) of its look
 *   onWall          it sits on a wall cell (a secret door, a return passage): its icon is drawn on the top of the wall
 *   trap            a trap (design-doc §15): walked over, it goes off once and is gone; disarmed, it is gone too. `damage`: the die
 *                   (`sides`; as many dice as the grade T of the region, `count` is the first region's) of `damageType` (or of the drawn element, from `elements`), the `status` it leaves, the
 *                   `ingredient` a disarm gives (1–2), `holder` (what holds the creature: "Escape from Net")
 *
 * Look, in order of priority (design-doc §2): the picture of the theme, the default picture,
 * the icon. An object has TWO states with their own pictures — `{id}.png` and `{id}-used.png`
 * — and each state falls to the icon (in that state's colour) if its picture is missing.
 * The picture is drawn ON TOP of the cell (`art`: 'stand' = it stands on it, anchored at the bottom of the
 * hexagon; 'fill' = it fills the cell above the cell's own picture).
 */

window.Game = window.Game || {};

window.Game.ObjectData = {
  fountain: {
    id: 'fountain', name: 'Fountain of Life',
    description: 'Fully restores HP and Mana, removes negative statuses and resets all cooldowns. Usable once.',
    usedName: 'Dry Fountain', usedDescription: 'Its magic is spent.',
    blocksMovement: true, blocksLoS: false,
    actions: [{ id: 'drink', label: 'Drink' }],
    icon: 'GiFountain', iconColor: '#5ee0f0', usedIconColor: '#4b5563',
    art: 'stand', // its picture stands on the floor cell (see terrain-data.js for the two ways a picture is laid out)
  },

  chest: {
    id: 'chest', name: 'Chest', description: 'A heavy chest, left here long ago.',
    usedName: 'Open Chest', usedDescription: 'Its lid stands open.',
    blocksMovement: true, blocksLoS: false,
    actions: [{ id: 'open', label: 'Open' }],
    icon: 'GiChest', iconColor: '#e0b44c', usedIcon: 'GiOpenChest', usedIconColor: '#8a7a55',
    oncePerPassage: true, // opened, it stays open and empty for the whole pass through the region, even after a death (engine/object-actions.js)
    art: 'stand', // like the fountain: chest.png / chest-used.png, by theme or by default, else the icon
  },

  // The supply crate (design-doc §16): on a floor of dungeon, 60% of the time; it opens as the chest, but it comes back with the floor (a new one
  // after a death) and holds provisions, not treasure. Pictures: crate.png / crate-used.png, by theme or by default, else the icon.
  crate: {
    id: 'crate', name: 'Supply Crate', description: 'A wooden crate of provisions, left by those who came before.',
    usedName: 'Open Crate', usedDescription: 'Its boards are pried loose.',
    blocksMovement: true, blocksLoS: false,
    actions: [{ id: 'open', label: 'Open' }],
    icon: 'GiWoodenCrate', iconColor: '#b8865b', usedIconColor: '#6b5a48',
    art: 'stand',
  },

  // --- Passages between the maps of a floor (design-doc §15): on a wall cell, touched from a cell next to it ---
  secret_door: {
    id: 'secret_door', name: 'Secret Door', description: 'A hidden passage to another area of the same floor.',
    blocksMovement: true, blocksLoS: true, // (it stays a wall: it is a way through only with Enter)
    actions: [{ id: 'enter', label: 'Enter' }],
    icon: 'GiSecretDoor', iconColor: '#c084fc', onWall: true,
  },
  return_passage: {
    id: 'return_passage', name: 'Return Passage', description: 'Leads back to the main area of the floor.',
    blocksMovement: true, blocksLoS: true,
    actions: [{ id: 'go_back', label: 'Go back' }],
    icon: 'GiSecretDoor', iconColor: '#c084fc', onWall: true,
  },
  // The door of the merchant's room (design-doc §15 «Stanza del mercante»): never hidden; its room is a map of its own, like the secret area.
  merchant_door: {
    id: 'merchant_door', name: 'Merchant’s Door', description: 'A door with a painted sign: someone trades behind it.',
    blocksMovement: true, blocksLoS: true,
    actions: [{ id: 'enter', label: 'Enter' }],
    icon: 'GiWoodenDoor', iconColor: '#e0b44c', onWall: true,
  },
  // The PRISON (roadmap Fase 12): its door, always seen, locked until the prison's key opens it (one action, Unlock then Enter: engine/object-actions.js),
  // the way out from inside, and the prisoner (`typeId`: its creature, drawn with that creature's pictures; Free makes it the companion).
  prison_door: {
    id: 'prison_door', name: 'Prison Door', description: 'An iron door. Someone is held behind it.',
    blocksMovement: true, blocksLoS: true,
    actions: [{ id: 'unlock', label: 'Unlock' }],
    icon: 'GiSteelDoor', iconColor: '#a8a29e', onWall: true,
  },
  prison_passage: {
    id: 'prison_passage', name: 'Way Out', description: 'Leads back to the floor.',
    blocksMovement: true, blocksLoS: true,
    actions: [{ id: 'go_back', label: 'Go back' }],
    icon: 'GiSteelDoor', iconColor: '#a8a29e', onWall: true,
  },
  prisoner: {
    id: 'prisoner', name: 'Prisoner', description: 'Chained to the wall.',
    blocksMovement: true, blocksLoS: false,
    actions: [{ id: 'free', label: 'Free' }, { id: 'prisoner_info', label: 'Info' }], npc: true, prisoner: true,
    icon: 'GiManacles', iconColor: '#a8a29e',
  },
  shop_passage: {
    id: 'shop_passage', name: 'Way Out', description: 'Leads back to the floor.',
    blocksMovement: true, blocksLoS: true,
    actions: [{ id: 'go_back', label: 'Go back' }],
    icon: 'GiWoodenDoor', iconColor: '#e0b44c', onWall: true,
  },

  // --- People who trade (design-doc §5 «Negozi»): they stand on a cell like the fountain, nobody walks through them, nobody fights them.
  // `shop`: which shop of data/shops-data.js. `npc`: drawn like a creature, facing the character (ui/renderer-entities.js: pictures
  // `npc-[id]-[theme]`, then `npc-[id]`, in assets/entities; then the icon).
  merchant: {
    id: 'merchant', name: 'Merchant', description: 'A trader of the depths, with a pack full of wares.',
    blocksMovement: true, blocksLoS: false,
    actions: [{ id: 'trade', label: 'Trade' }], shop: 'merchant', npc: true,
    icon: 'GiKnapsack', iconColor: '#e0b44c',
    art: 'stand',
  },
  // The shops of the mini town (design-doc §2 «Mini town», §5 «Negozi»).
  armourer: {
    id: 'armourer', name: 'Armourer', description: 'Hammer, anvil and a wall of blades: she sells arms and armour, and mends them.',
    blocksMovement: true, blocksLoS: false,
    actions: [{ id: 'trade', label: 'Trade' }], shop: 'armourer', npc: true,
    icon: 'GiAnvil', iconColor: '#e0b44c',
    art: 'stand',
  },
  alchemist: {
    id: 'alchemist', name: 'Alchemist', description: 'Bubbling flasks and bitter smells: potions and things to throw.',
    blocksMovement: true, blocksLoS: false,
    actions: [{ id: 'trade', label: 'Trade' }], shop: 'alchemist', npc: true,
    icon: 'GiCauldron', iconColor: '#e0b44c',
    art: 'stand',
  },
  arcanist: {
    id: 'arcanist', name: 'Arcanist', description: 'Rings, amulets and wands, under a careful eye.',
    blocksMovement: true, blocksLoS: false,
    actions: [{ id: 'trade', label: 'Trade' }], shop: 'arcanist', npc: true,
    icon: 'GiCrystalBall', iconColor: '#e0b44c',
    art: 'stand',
  },
  // The recruiter of the mini towns (roadmap Fase 12, engine/recruit.js): a person like the shopkeepers (`npc`: its pictures `npc-recruiter…`
  // in assets/entities), the sign of a tavern as its icon until there is one. Hire opens its screen (ui/recruiter-panel.js).
  recruiter: {
    id: 'recruiter', name: 'Recruiter', description: 'A broker of sellswords: for a price, one of them fights at your side.',
    blocksMovement: true, blocksLoS: false,
    actions: [{ id: 'recruit', label: 'Hire' }], npc: true,
    icon: 'GiTavernSign', iconColor: '#e0b44c',
    art: 'stand',
  },
  // The chest of the mini towns (design-doc §5 «Baule»): the same things in every town.
  stash: {
    id: 'stash', name: 'Stash', description: 'Your own chest: what you leave in it waits for you in every town.',
    blocksMovement: true, blocksLoS: false,
    actions: [{ id: 'stash', label: 'Open' }],
    icon: 'GiLockedChest', iconColor: '#e0b44c',
    art: 'stand',
  },

  // --- Traps (design-doc §15, catalog C.4) ---
  blade_trap: {
    id: 'blade_trap', name: 'Blade Trap', description: 'A scything blade hidden in the floor.',
    blocksMovement: false, blocksLoS: false,
    actions: [{ id: 'disarm', label: 'Disarm' }],
    icon: 'GiWolfTrap', iconColor: '#f87171', iconSize: 0.5, opacity: 0.5, art: 'fill', // every trap looks the same once found
    trap: { damage: { count: 1, sides: 8 }, damageType: 'slashing', ingredient: 'rusted_spring' },
  },
  dart_trap: {
    id: 'dart_trap', name: 'Dart Trap', description: 'Poisoned darts shot from holes in the walls.',
    blocksMovement: false, blocksLoS: false,
    actions: [{ id: 'disarm', label: 'Disarm' }],
    icon: 'GiWolfTrap', iconColor: '#f87171', iconSize: 0.5, opacity: 0.5, art: 'fill', // every trap looks the same once found
    trap: { damage: { count: 1, sides: 4 }, damageType: 'piercing', status: { id: 'poison', turns: 3 }, ingredient: 'venom_vial' },
  },
  hammer_trap: {
    id: 'hammer_trap', name: 'Hammer Trap', description: 'A heavy hammer swings down and knocks you off your feet.',
    blocksMovement: false, blocksLoS: false,
    actions: [{ id: 'disarm', label: 'Disarm' }],
    icon: 'GiWolfTrap', iconColor: '#f87171', iconSize: 0.5, opacity: 0.5, art: 'fill', // every trap looks the same once found
    trap: { damage: { count: 1, sides: 6 }, damageType: 'blunt', status: { id: 'prone', turns: -1 }, ingredient: 'iron_weight' },
  },
  rune_trap: {
    id: 'rune_trap', name: 'Rune Trap', description: 'A carved rune that bursts with magic when stepped on.',
    blocksMovement: false, blocksLoS: false,
    actions: [{ id: 'disarm', label: 'Disarm' }],
    icon: 'GiWolfTrap', iconColor: '#f87171', iconSize: 0.5, opacity: 0.5, art: 'fill', // every trap looks the same once found
    trap: {
      damage: { count: 1, sides: 6 }, ingredient: 'rune_shard',
      elements: [
        { type: 'fire', status: { id: 'burning', turns: 2 } }, { type: 'cold', status: { id: 'slowed', turns: 2 } },
        { type: 'lightning', status: { id: 'stunned', turns: 1 } }, { type: 'arcane' }, { type: 'shadow' }, { type: 'acid' },
      ],
    },
  },
  net_trap: {
    id: 'net_trap', name: 'Net Trap', description: 'A weighted net drops and holds you in place.',
    blocksMovement: false, blocksLoS: false,
    actions: [{ id: 'disarm', label: 'Disarm' }],
    icon: 'GiWolfTrap', iconColor: '#f87171', iconSize: 0.5, opacity: 0.5, art: 'fill', // every trap looks the same once found
    trap: { status: { id: 'rooted', turns: 2 }, holder: 'Net', ingredient: 'tangled_cord' },
  },
};
