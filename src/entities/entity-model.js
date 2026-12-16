/**
 * entity-model.js
 *
 * Shared data model for the player character AND enemies (design doc,
 * section 9: enemies use the same model as the character). Everything
 * here is generic: base attributes, equipment, inventory, derived
 * stats. No entity knows whether it's "the player" or "a monster" —
 * that only affects which data feeds this model and who controls its
 * turn.
 */

window.Game = window.Game || {};

(function () {
  /**
   * Canonical equip slots (design doc, section 5). `count` is how many
   * physical instances of that slot type exist; equipment object keys
   * are always numbered `${type}${n}` (n starting at 1), even when
   * count is 1 — e.g. 'body1', 'hand1'/'hand2', 'ring1'/'ring2'. This
   * is what the equip screen (ui/modal.js) iterates to draw every slot,
   * and what a multi-instance type (hand, ring) offers as a choice when
   * equipping something new.
   */
  // The equipment slots (design-doc §5), in the order of the 3×3 grid of the Equip screen: Necklace | Body | Quiver, Hand 1 | Belt | Hand 2, Ring 1 | Boots | Ring 2.
  const EQUIP_SLOTS = [
    { type: 'necklace', label: 'Necklace', count: 1 },
    { type: 'body', label: 'Body', count: 1 },
    { type: 'quiver', label: 'Quiver', count: 1 },
    { type: 'hand', label: 'Hand', count: 2 },
    { type: 'belt', label: 'Belt', count: 1 },
    { type: 'ring', label: 'Ring', count: 2 },
    { type: 'boots', label: 'Boots', count: 1 },
  ];
  const QUICK_SLOT_COUNT = 6;

  function equipSlotKeys(type) {
    const def = EQUIP_SLOTS.find((s) => s.type === type);
    const count = def ? def.count : 1;
    const keys = [];
    for (let i = 1; i <= count; i++) keys.push(type + i);
    return keys;
  }

  function quickSlotKeys() {
    const keys = [];
    for (let i = 1; i <= QUICK_SLOT_COUNT; i++) keys.push('quick' + i);
    return keys;
  }

  /** Looks an item id up across every item category — the one place that knows items-data.js's shape. */
  function lookupItem(itemId) {
    const items = window.Game.ItemsData;
    return items.weapons[itemId] || items.protections[itemId] || items.consumables[itemId]
      || (items.ammunition && items.ammunition[itemId]) || items.ingredients[itemId]
      || (items.magicItems && items.magicItems[itemId])
      || (items.wands && items.wands[itemId])
      || (items.questItems && items.questItems[itemId])
      || null;
  }

  /**
   * An independent copy of catalog data (an item, a natural weapon) with `extra` fields on top. Entities must never
   * share objects with the catalogs or with each other: the run is serializable state (engine-spec §8), and two
   * rats built from the same template would otherwise point at the same weapon.
   */
  function cloneItem(data, extra) {
    return Object.assign(JSON.parse(JSON.stringify(data)), extra);
  }

  // --- The instance part of an item -----------------------------------------------------------------------------------------------------
  // What one copy of an item has of its own besides its id (design-doc §5): its wear (`durability`, for an item that wears) and, for an
  // item of good make, its `quality` ('fine'), its bonus (`affix`, data/item-affixes-data.js) and the damage type of that bonus
  // (`affixType`); for a wand, the modifier of whoever made it (`power`) and the `charges` it has left (design-doc §5); for a weapon with an unguent on
  // it, the unguent (`coating`, its item id) and the blows that land it still has (`coatHits`, design-doc §5 «Alchimia»). Two copies with
  // different parts are two stacks; the part travels with the item between the hand, the backpack and the
  // ground. Only this module knows its fields: everybody else passes the part along (a stack or an equipped item is a part too).
  const INSTANCE_KEYS = ['durability', 'quality', 'affix', 'affixType', 'power', 'charges', 'coating', 'coatHits'];

  /** The instance part of a stack, an equipped item or a part: only its own fields. */
  function instancePart(obj) {
    const part = {};
    if (obj) INSTANCE_KEYS.forEach((k) => { if (obj[k] !== undefined) part[k] = obj[k]; });
    return part;
  }

  /** Whether `obj` (a stack or an item) has exactly the instance part `part`. */
  const hasPart = (obj, part) => INSTANCE_KEYS.every((k) => (obj || {})[k] === (part || {})[k]);

  /** The name of an item with its part: «Fine Long Sword» for an item of good make. */
  function itemName(data, part) {
    if (!data) return '';
    return part && part.quality === 'fine' ? 'Fine ' + data.name : data.name;
  }

  /** The rarity of an item with its part: 'fine' for an item of good make, otherwise the catalog's. */
  const rarityOf = (data, part) => (part && part.quality === 'fine' ? 'fine' : (data && data.rarity) || null);

  /**
   * The colour of an item's icon, wherever it is shown (design-doc §5; Rules.itemColors): its rarity's ('fine' for an item of good make), otherwise
   * the item's own `iconColor` (a potion), otherwise the default. `part` defaults to the item itself (a copy in the world carries its own).
   */
  function iconColorOf(data, part) {
    const colors = window.Game.Rules.itemColors;
    const rarity = rarityOf(data, part === undefined ? data : part);
    if (rarity && colors.rarity[rarity]) return colors.rarity[rarity];
    return (data && data.iconColor) || colors.default;
  }

  /** The category of good make of an item: 'weapon' (weapon dice), 'protection' (absorption: armor, shields), or null. Only a common item can be of good make. */
  function fineCategory(data) {
    if (!data || data.rarity !== 'common') return null;
    if (data.damageDice) return 'weapon';
    if (typeof data.absorption === 'number') return 'protection';
    return null;
  }

  /** The bonus of good make of a part (data/item-affixes-data.js), or null. */
  const affixOf = (part) => (part && part.quality === 'fine' && window.Game.ItemAffixesData[part.affix]) || null;

  /** What the card of the item says of its bonus («+1 damage», «+10% fire resistance»), or null. */
  function affixLabel(part) {
    const affix = affixOf(part);
    return affix ? affix.label.replace('{type}', part.affixType || '') : null;
  }

  /** The part as it may be kept for `itemId`: a quality that the item cannot have, or a bonus the game does not know (an older save), is dropped. */
  function validPart(itemId, part) {
    const p = instancePart(part);
    const coat = p.coating !== undefined && lookupItem(p.coating);
    const data = lookupItem(itemId);
    if (p.coating !== undefined || p.coatHits !== undefined) { // an unguent only on a weapon, and one the game knows, with blows left
      if (!(coat && coat.coating && data && data.damageDice && Number.isInteger(p.coatHits) && p.coatHits > 0)) { delete p.coating; delete p.coatHits; }
    }
    if (p.quality === undefined && p.affix === undefined && p.affixType === undefined) return p;
    const affix = window.Game.ItemAffixesData[p.affix];
    const ok = p.quality === 'fine' && affix && affix.category === fineCategory(lookupItem(itemId))
      && (affix.resist === undefined ? p.affixType === undefined : !!window.Game.Rules.damageColors[p.affixType]);
    if (!ok) { delete p.quality; delete p.affix; delete p.affixType; }
    return p;
  }

  /**
   * A copy of `data` in the world, with its instance part (and any `extra`, e.g. a quantity): an item of good make takes the rarity
   * 'fine' (its wear, design-doc §5) and the name «Fine …»; the catalog entry is the same.
   */
  function instantiate(data, part, extra) {
    const p = instancePart(part);
    const item = cloneItem(data, Object.assign({}, p, extra || {}));
    if (p.quality === 'fine') { item.rarity = 'fine'; item.name = itemName(data, p); applyAffix(item, affixOf(p), p.affixType); }
    return item;
  }

  /**
   * What the bonus of good make does to the copy (design-doc §5, data/item-affixes-data.js), written into its own numbers so that everything
   * that reads the item reads it: `damage` on its dice (1d8 → 1d8+1), `absorbPierce` and `attackSpeed` for the blows of THIS weapon (read by
   * engine/combat-engine.js and engine/stats-engine.js), `absorption` added, the weight × `weightMult`, a resistance among its bonuses (for whoever
   * wears it). The catalog entry is never touched.
   */
  function applyAffix(item, affix, type) {
    if (!affix) return;
    const w = affix.weapon || {};
    if (w.damage) item.damageDice = Object.assign({}, item.damageDice, { bonus: (item.damageDice.bonus || 0) + w.damage });
    if (w.absorbPierce) item.absorbPierce = (item.absorbPierce || 0) + w.absorbPierce;
    if (w.attackSpeed) item.attackSpeed = w.attackSpeed;
    const own = affix.item || {};
    if (own.absorption) item.absorption = (item.absorption || 0) + own.absorption;
    if (own.weightMult) item.weightKg = Math.round(item.weightKg * own.weightMult * 1000) / 1000;
    if (affix.resist && type) {
      item.bonuses = Object.assign({}, item.bonuses);
      item.bonuses.resist = Object.assign({}, item.bonuses.resist);
      item.bonuses.resist[type] = (item.bonuses.resist[type] || 0) + affix.resist;
    }
  }

  /** The weight of one unit of `itemId` with its instance `part` (a lightened item of good make weighs less), for the backpack and the ground. */
  function unitWeightKg(data, part) {
    if (!data || typeof data.weightKg !== 'number') return 0;
    const affix = affixOf(instancePart(part));
    const mult = affix && affix.item && affix.item.weightMult ? affix.item.weightMult : 1;
    return Math.round(data.weightKg * mult * 1000) / 1000;
  }

  /**
   * Creates an entity from its base attributes and what it holds. `equipment` is a plain object keyed by slot key, e.g.
   * { hand1: weaponItem, hand2: shieldItem, body1: armorItem, quick1: potionItem }. `visionBase`: its line of sight before any
   * bonus (Stats.los); default the character's (Rules.playerLos).
   * `baseStats`: the four base attributes. `baseHp` / `baseMana`: the base of the maximums, before the Constitution / Intelligence bonus
   * (roadmap-specs B.1; the maximums themselves are never stored: Stats.maxHp / maxMana). `innate`: bonuses of the creature itself.
   */
  function createEntity({ name, baseStats, baseHp, baseMana, equipment, naturalWeapon, isPlayerControlled, visionBase, movementModifiers, innate }) {
    const entity = {
      name,
      isPlayerControlled: !!isPlayerControlled,
      level: 1,
      xp: 0,
      base: Object.assign({ strength: 10, agility: 10, constitution: 10, intelligence: 10 }, baseStats),
      baseHp: baseHp === undefined ? window.Game.Rules.playerBaseHp : baseHp,
      baseMana: baseMana === undefined ? window.Game.Rules.playerBaseMana : baseMana,
      hp: 0,
      mana: 0,
      manaFrac: 0, // the part of a Mana point regenerated so far (Mana comes back a fraction per combat turn)
      statuses: [], // active statuses: [{ id, turns }] (turns -1: until removed); data/statuses-data.js, engine/status-engine.js
      cooldowns: {}, // ability id -> combat turns left before it can be used again (a fraction while it recovers); engine/ability-engine.js
      innate: JSON.parse(JSON.stringify(innate || {})), // bonuses of the creature itself, same shape as an item's `bonuses`
      visionBase: visionBase === undefined ? window.Game.Rules.playerLos : visionBase,
      // IDs of other entities this one has ever had line of sight to, even
      // briefly — permanent "awareness" memory, not just current visibility.
      // Generic on purpose: it drives whether an enemy bothers acting at
      // all (see main.js), and the same rule will apply unchanged to
      // future allied summons or perception-altering abilities/statuses.
      awareOfIds: {}, // other entity id -> true (plain object so the run state stays serializable)
      equipment: equipment || {}, // slot key -> item instance (with its own durability)
      inventory: [], // backpack: [{ itemId, quantity, …instance part }, ...] — see newStack / addToInventory / removeFromInventory
      gold: 0, // accumulates as a plain counter, not a physical item (design doc, this session)
      // used when no weapon is held: an enemy's own weapon, the character's fists. `natural` marks it for the rules (design-doc §5: its own Strength bonus)
      naturalWeapon: naturalWeapon ? Object.assign(cloneItem(naturalWeapon), { natural: true }) : null,
      // How terrain changes this creature's movement (engine/movement-rules.js): plain data, filled by abilities, statuses and innate traits.
      movementModifiers: JSON.parse(JSON.stringify(movementModifiers || [])),
      alive: true,
      // Position on the level grid, set by the level/placement code.
      col: 0,
      row: 0,
    };
    entity.hp = window.Game.Stats.maxHp(entity);
    entity.mana = window.Game.Stats.maxMana(entity);
    return entity;
  }

  /** True if `entity` has ever had `otherId` in line of sight. */
  function isAwareOf(entity, otherId) {
    return entity.awareOfIds[otherId] === true;
  }

  function markAwareOf(entity, otherId) {
    entity.awareOfIds[otherId] = true;
  }

  /** Sum of the weight of everything in the backpack (ingredients weigh 0 — design doc, section 5). */
  function inventoryWeightKg(entity) {
    let total = 0;
    entity.inventory.forEach((stack) => {
      const data = lookupItem(stack.itemId);
      if (data && typeof data.weightKg === 'number') total += unitWeightKg(data, stack) * stack.quantity;
    });
    return total;
  }

  /** Equipped + backpack combined — what actually counts against the carry limit (Stats.weightLimit). */
  function totalCarriedWeightKg(entity) {
    return window.Game.Stats.equippedWeight(entity) + inventoryWeightKg(entity);
  }

  function remainingCarryWeightKg(entity) {
    return Math.max(0, window.Game.Stats.weightLimit(entity) - totalCarriedWeightKg(entity));
  }

  /** How many units of itemId (out of a stack of `available`) fit in the remaining carry weight. Ingredients always fully fit (0 weight). */
  function maxQuantityThatFits(entity, itemId, available, part) {
    const data = lookupItem(itemId);
    if (!data || !data.weightKg) return available;
    const perUnit = unitWeightKg(data, part); // (`part`: its instance part, a lighter item of good make)
    const fits = Math.floor(remainingCarryWeightKg(entity) / perUnit);
    return Math.max(0, Math.min(available, fits));
  }

  /**
   * The weapons this entity can attack with, in slot order: [{ slotKey, weapon }] — every hand that holds a weapon (a creature with two
   * weapons has two), or its natural weapon (slotKey 'natural') when it holds none.
   */
  /** True if the entity has a hand with nothing in it that can strike: a hand without an item, and not held by a two-handed weapon in the other one. */
  function hasFreeHand(entity) {
    const h1 = entity.equipment.hand1, h2 = entity.equipment.hand2;
    if (h1 && h1.twoHanded) return false;
    return !h1 || !h2;
  }

  /**
   * What the entity can attack with: the weapons in its hands, and its natural weapon (the character's fists) when it has nothing in hand (an enemy's
   * own weapon) or, for the character, whenever a hand is free: a sword in one hand and nothing in the other still has a fist to punch with (design-doc §5).
   */
  function weaponSlots(entity) {
    const hands = ['hand1', 'hand2'].filter((key) => entity.equipment[key]);
    const slots = hands
      .map((key) => ({ slotKey: key, weapon: entity.equipment[key].damageDice ? entity.equipment[key] : shieldAsWeapon(entity.equipment[key]) }))
      .filter((s) => !!s.weapon);
    const armed = hands.some((key) => entity.equipment[key].damageDice); // a shield alone does not count as a weapon for an enemy's own weapon
    if (entity.naturalWeapon) {
      if (entity.isPlayerControlled) { if (slots.length === 0 || hasFreeHand(entity)) slots.push({ slotKey: 'natural', weapon: entity.naturalWeapon }); }
      else if (!armed) slots.unshift({ slotKey: 'natural', weapon: entity.naturalWeapon });
    }
    return slots;
  }

  /**
   * A shield can strike (design-doc §5): its `shieldAttack` (dice, damage type, speed, handling, range) seen as a weapon, so that attacking, the radial menu and the
   * sheets treat it like any other. It is a VIEW, made on demand and never stored: its wear is the shield's own (`durability` reads and writes the shield, and
   * `heldItem` is the shield, so that wearing it out breaks the shield). Null for an item that cannot strike or is broken.
   */
  function shieldAsWeapon(item) {
    if (!item || !item.shieldAttack || (typeof item.durability === 'number' && item.durability <= 0)) return null;
    const view = JSON.parse(JSON.stringify(item.shieldAttack));
    view.name = item.name;
    view.icon = item.icon;
    view.rarity = item.rarity;
    Object.defineProperty(view, 'heldItem', { value: item, enumerable: false });
    Object.defineProperty(view, 'durability', { get: () => item.durability, set: (v) => { item.durability = v; }, enumerable: false });
    return view;
  }

  /**
   * The weapon this entity attacks with: the one in `slotKey` if given, otherwise the first of weaponSlots (so a creature with a
   * single weapon needs no key).
   */
  function activeWeapon(entity, slotKey) {
    const slots = weaponSlots(entity);
    if (slotKey) {
      const found = slots.find((s) => s.slotKey === slotKey);
      return found ? found.weapon : null;
    }
    return slots.length > 0 ? slots[0].weapon : null;
  }

  // --- Inventory / gold / equip-unequip -----------------------------------

  function addGold(entity, amount) {
    entity.gold = Math.max(0, entity.gold + amount);
  }

  // A stack in the backpack or on the ground is { itemId, quantity } plus its instance part (above): two swords with different wear, or a
  // sword and a fine sword, are two stacks. Identity = id + instance part. Every function below takes the part as an object (a stack, an
  // item or `instancePart(…)`); undefined = any copy (findStack) or a new one (newStack).

  /** A new stack; a durable item arrives with the `durability` of its part (default: new). */
  /** Whether `character` has an item `itemId`: worn, in a quick slot or in the backpack. */
  function owns(character, itemId) {
    return Object.values(character.equipment || {}).some((it) => it && it.id === itemId) || (character.inventory || []).some((s) => s.itemId === itemId);
  }

  function newStack(itemId, quantity, part) {
    const data = lookupItem(itemId);
    const stack = Object.assign({ itemId, quantity }, instancePart(part));
    if (data && data.durabilityMax !== undefined && stack.durability === undefined) stack.durability = data.durabilityMax;
    return stack;
  }

  /** The first stack of `itemId` in `list` with that instance `part`; any copy when `part` is undefined. */
  function findStack(list, itemId, part) {
    return list.find((s) => s.itemId === itemId && (part === undefined || hasPart(s, instancePart(part)))) || null;
  }

  /** Adds to the stack with the same identity, or creates a new one. Does NOT check carry weight — callers decide how much fits (maxQuantityThatFits) first. */
  function addToStacks(list, itemId, quantity, part) {
    if (quantity <= 0) return;
    const fresh = newStack(itemId, quantity, part);
    const stack = list.find((s) => s.itemId === itemId && hasPart(s, instancePart(fresh)));
    if (stack) stack.quantity += quantity;
    else list.push(fresh);
  }

  /** Removes up to `quantity` units of that stack from `list`; returns how many were actually removed (0 if it was not there). Returns the new list's content in place. */
  function removeFromStacks(list, itemId, quantity, part) {
    const stack = findStack(list, itemId, part);
    if (!stack) return 0;
    const removed = Math.min(stack.quantity, quantity);
    stack.quantity -= removed;
    if (stack.quantity <= 0) list.splice(list.indexOf(stack), 1);
    return removed;
  }

  const addToInventory = (entity, itemId, quantity, part) => addToStacks(entity.inventory, itemId, quantity, part);
  const removeFromInventory = (entity, itemId, quantity, part) => removeFromStacks(entity.inventory, itemId, quantity, part);

  /**
   * Equips one unit of itemId (already in the backpack, with that instance `part` when given) into slotKey, keeping its part (wear, make).
   * Whatever the new item displaces goes back into the backpack, with its wear:
   *   - what was in that slot;
   *   - for a two-handed weapon (design-doc §5): it always goes to hand1 and BOTH hands are emptied (a shield, a second weapon);
   *   - for anything else into a hand: a two-handed weapon in hand1 leaves, because it needs both hands.
   * Returns `{ displaced: [item, …] }` (the instances that went back to the backpack), or null if nothing was equipped.
   */
  /** A shield: what goes in a hand, has absorption and no weapon dice (design-doc §5). */
  const isShield = (item) => !!item && !item.damageDice && item.slot === 'hand' && typeof item.absorption === 'number';

  /** The hand a hand item goes to whatever slot is asked: a two-handed weapon always in hand1, a shield always in hand2 (design-doc §5), anything else where asked. */
  function handFor(itemData, slotKey) {
    if (itemData.twoHanded) return 'hand1';
    if (isShield(itemData)) return 'hand2';
    return slotKey;
  }

  /** The slots `itemData` can be equipped in, for the Equip screen: one for a two-handed weapon (hand1) or a shield (hand2), so that there is nothing to choose. */
  function equipSlotKeysFor(itemData) {
    if (itemData.slot === 'hand' && (itemData.twoHanded || isShield(itemData))) return [handFor(itemData, 'hand1')];
    return equipSlotKeys(itemData.slot);
  }

  /** The slots whose contents go back to the backpack when `itemData` is equipped in `slotKey` (the slot itself, both hands for a two-handed weapon, hand1 if it holds a two-handed weapon). */
  function leavingSlots(entity, itemData, slotKey) {
    const target = handFor(itemData, slotKey);
    const leaving = [target];
    if (itemData.twoHanded) leaving.push('hand1', 'hand2');
    else if (itemData.slot === 'hand' && entity.equipment.hand1 && entity.equipment.hand1.twoHanded) leaving.push('hand1');
    return leaving.filter((key, i) => leaving.indexOf(key) === i);
  }

  /** The items that equipping `itemData` in `slotKey` would send back to the backpack (for the comparison the Equip screen shows). */
  function displacedBy(entity, itemData, slotKey) {
    return leavingSlots(entity, itemData, slotKey).map((key) => entity.equipment[key]).filter(Boolean);
  }

  /**
   * The equipment `entity` would have after equipping `itemData` (a copy with its instance part: `instantiate`) in `slotKey`: a COPY of the slot -> item map, with what the item
   * sends away taken out and the item in. Nothing is changed in `entity`; for the comparison of the Equip screen (a copy of the entity with this equipment tells what it
   * would be: its absorption, dodge, weight, attributes).
   */
  function equipmentAfter(entity, itemData, slotKey) {
    const equipment = Object.assign({}, entity.equipment);
    leavingSlots(entity, itemData, slotKey).forEach((key) => { delete equipment[key]; });
    equipment[handFor(itemData, slotKey)] = cloneItem(itemData); // (a copy in the world already: EntityModel.instantiate, with its wear and make)
    return equipment;
  }

  /**
   * The equipment after taking the weapon or shield of quick slot `slotQuick` in `hand` (equipment-commands.js `swapFromQuickSlot`, and the comparison of the
   * Equip screen): what the hands give up goes to the quick slot the item leaves, then to the free ones. Touches nothing of `entity`.
   * @returns {{equipment: object, target: string, displaced: Array, fits: boolean}} `fits`: false when what comes out needs more quick slots than there are
   */
  function equipmentAfterSwap(entity, slotQuick, hand) {
    const item = entity.equipment[slotQuick];
    const target = handFor(item, hand);
    const leaving = leavingSlots(entity, item, hand).filter((key) => entity.equipment[key]);
    const room = [slotQuick].concat(emptyQuickSlotKeys(entity));
    const equipment = Object.assign({}, entity.equipment);
    delete equipment[slotQuick];
    const displaced = leaving.map((key) => equipment[key]);
    leaving.forEach((key, i) => { delete equipment[key]; if (room[i]) equipment[room[i]] = displaced[i]; });
    equipment[target] = item;
    return { equipment, target, displaced, fits: leaving.length <= room.length };
  }

  function equipItemFromInventory(entity, itemId, slotKey, part, quantity) {
    const itemData = lookupItem(itemId);
    if (!itemData) return null;
    const stack = findStack(entity.inventory, itemId, part);
    if (!stack) return null;

    if (itemData.slot === 'quiver') return equipAmmunition(entity, itemData, stack, quantity);

    const own = instancePart(stack);
    removeFromInventory(entity, itemId, 1, own);

    const target = handFor(itemData, slotKey);
    const displaced = [];
    leavingSlots(entity, itemData, slotKey).forEach((key) => {
      const occupant = entity.equipment[key];
      if (!occupant) return;
      delete entity.equipment[key];
      addToInventory(entity, occupant.id, occupant.quantity || 1, occupant);
      displaced.push(occupant);
    });

    entity.equipment[target] = instantiate(itemData, own);
    window.Game.Stats.clampPools(entity);
    return { displaced };
  }

  /**
   * A shield belongs in hand2 (design-doc §5). Puts right an equipment that has one in hand1 (an old saved game): into hand2 if it is free, swapped with
   * a weapon there; with a shield in each hand, the one in hand1 goes to a free quick slot (left where it is if there is none). Works on a slot -> item map.
   */
  function normalizeHands(equipment) {
    const h1 = equipment.hand1;
    if (!isShield(h1)) return equipment;
    const h2 = equipment.hand2;
    if (!h2 || !isShield(h2)) {
      if (h2) equipment.hand1 = h2; else delete equipment.hand1;
      equipment.hand2 = h1;
      return equipment;
    }
    const free = quickSlotKeys().find((key) => !equipment[key]);
    if (free) { equipment[free] = h1; delete equipment.hand1; }
    return equipment;
  }

  /** Ammunition goes to the Quiver as a whole stack: onto the same kind already there, or in place of another kind (which goes back to the backpack). */
  function equipAmmunition(entity, itemData, stack, wanted) {
    const quantity = Math.max(1, Math.min(stack.quantity, wanted === undefined ? stack.quantity : wanted));
    removeFromInventory(entity, itemData.id, quantity);
    const current = entity.equipment.quiver1;
    const displaced = [];
    if (current && current.id === itemData.id) {
      current.quantity += quantity;
    } else {
      if (current) {
        delete entity.equipment.quiver1;
        addToInventory(entity, current.id, current.quantity || 1);
        displaced.push(current);
      }
      entity.equipment.quiver1 = cloneItem(itemData, { quantity });
    }
    return { displaced };
  }

  /** What is in `slotKey` goes back to the backpack, with its wear: all of it, or only `quantity` units of a pile (the rest stays in the slot). */
  function unequipToInventory(entity, slotKey, quantity) {
    const item = entity.equipment[slotKey];
    if (!item) return null;
    const have = item.quantity || 1;
    const moved = Math.max(1, Math.min(have, quantity === undefined ? have : quantity));
    addToInventory(entity, item.id, moved, item);
    if (moved >= have) delete entity.equipment[slotKey];
    else item.quantity = have - moved;
    window.Game.Stats.clampPools(entity);
    return item;
  }

  /**
   * Quick slots hold a stackable consumable + how many (unlike every
   * other equip slot, which holds exactly one durability-tracked
   * instance) — so they need their own add/consume logic rather than
   * equipItemFromInventory's one-instance swap. Adding the SAME item the
   * slot already holds just grows the stack; a DIFFERENT item bumps
   * whatever was there back to the backpack first.
   */
  function addToQuickSlot(entity, itemId, slotKey, part, wanted) {
    const itemData = lookupItem(itemId);
    if (!itemData) return null;
    const stack = findStack(entity.inventory, itemId, part);
    if (!stack) return null;
    const own = instancePart(stack);
    // Something that stacks (a potion, a scroll…) moves as the whole pile; a weapon or a shield is one item with its own wear and never stacks (design-doc §5).
    const quantity = itemData.stackable ? Math.max(1, Math.min(stack.quantity, wanted === undefined ? stack.quantity : wanted)) : 1;
    removeFromInventory(entity, itemId, quantity, own);

    const existing = entity.equipment[slotKey];
    let bumped = null;
    if (existing && existing.id === itemId && itemData.stackable) {
      existing.quantity = (existing.quantity || 1) + quantity;
    } else {
      if (existing) {
        addToInventory(entity, existing.id, existing.quantity || 1, existing);
        bumped = existing;
      }
      entity.equipment[slotKey] = instantiate(itemData, own, { quantity });
    }
    window.Game.Stats.clampPools(entity);
    return bumped;
  }

  /**
   * The quick slot an item from the backpack goes to without asking: the slot that already holds the same kind of thing, if it stacks (a potion, a
   * scroll, a magic berry…), otherwise the first free slot. `null` when there is none (the player must choose the slot to replace).
   */
  function autoQuickSlotKey(entity, itemId) {
    const itemData = lookupItem(itemId);
    if (!itemData) return null;
    if (itemData.stackable) {
      const same = quickSlotKeys().find((key) => entity.equipment[key] && entity.equipment[key].id === itemId);
      if (same) return same;
    }
    return emptyQuickSlotKeys(entity)[0] || null;
  }

  /**
   * Where something the character picks up from the ground goes (design-doc §5): a thing that stacks and is already in a quick slot (the same kind) joins
   * that pile; ammunition goes to the Quiver if it is empty or holds the same kind (and stacks); anything else goes to the backpack. Works for every
   * stackable thing that can sit in a quick slot or in the Quiver, not for a particular item. Does NOT check weight (callers use `maxQuantityThatFits`).
   * Returns where it went: 'quick slot', 'Quiver' or 'backpack'.
   */
  function addToCarried(entity, itemId, quantity, part) {
    const itemData = lookupItem(itemId);
    if (itemData && itemData.stackable && itemData.slot === 'quick') {
      const same = quickSlotKeys().find((key) => entity.equipment[key] && entity.equipment[key].id === itemId);
      if (same) { entity.equipment[same].quantity = (entity.equipment[same].quantity || 1) + quantity; return 'quick slot'; }
    }
    if (itemData && itemData.stackable && itemData.slot === 'quiver') {
      const quiver = entity.equipment.quiver1;
      if (!quiver) { entity.equipment.quiver1 = cloneItem(itemData, { quantity }); return 'Quiver'; }
      if (quiver.id === itemId) { quiver.quantity = (quiver.quantity || 1) + quantity; return 'Quiver'; }
    }
    addToInventory(entity, itemId, quantity, part);
    return 'backpack';
  }

  /**
   * The ammunition `entity` can shoot `weapon` with: the stack in the Quiver slot, if it is of the type the weapon uses and not empty. Only what is
   * in the Quiver counts (not the backpack). `null` if the weapon needs none, or there is none. Creatures that are not the character shoot for free
   * (see `needsAmmunition`).
   */
  function ammunitionFor(entity, weapon) {
    if (!weapon || !weapon.ammo) return null;
    const quiver = entity.equipment.quiver1;
    return quiver && quiver.ammoType === weapon.ammo && (quiver.quantity || 0) > 0 ? quiver : null;
  }

  /** True when a shot with `weapon` by `entity` uses up an arrow: the weapon uses ammunition and the shooter is the character. */
  const needsAmmunition = (entity, weapon) => !!weapon && !!weapon.ammo && entity.isPlayerControlled;

  /**
   * The stacks of the backpack that can go into slot `slotKey` (a hand, the body, the Quiver, a quick slot…), for the Equip screen: those whose `slot`
   * is that kind of slot (a quick slot takes what has `slot: 'quick'` and the weapons and shields); never a broken item; a two-handed weapon is not
   * offered for Hand 2 while Hand 1 holds something (it would send that away).
   */
  function stacksForSlot(entity, slotKey) {
    const type = slotKey.replace(/\d+$/, '');
    const isQuick = quickSlotKeys().includes(slotKey);
    return entity.inventory.filter((stack) => {
      const data = lookupItem(stack.itemId);
      if (!data || (typeof stack.durability === 'number' && stack.durability <= 0)) return false;
      if (isQuick) return data.slot === 'quick' || isWieldable(data);
      if (data.slot !== type) return false;
      if (slotKey === 'hand1' && isShield(data)) return false; // a shield goes in hand2 only
      return !(slotKey === 'hand2' && data.twoHanded && entity.equipment.hand1);
    });
  }

  /** The keys of the quick slots with nothing in them, in order. */
  function emptyQuickSlotKeys(entity) {
    return quickSlotKeys().filter((key) => !entity.equipment[key]);
  }

  /** True for what is used by a tap on the quick bar by wielding it (a weapon or a shield), rather than by using it up. */
  const isWieldable = (item) => !!item && item.slot === 'hand';

  function consumeFromQuickSlot(entity, slotKey) {
    const item = entity.equipment[slotKey];
    if (!item) return null;
    item.quantity = (item.quantity || 1) - 1;
    if (item.quantity <= 0) delete entity.equipment[slotKey];
    return item;
  }

  window.Game.EntityModel = {
    EQUIP_SLOTS,
    QUICK_SLOT_COUNT,
    equipSlotKeys,
    quickSlotKeys,
    lookupItem,
    cloneItem,
    instancePart,
    hasPart,
    itemName,
    rarityOf,
    iconColorOf,
    unitWeightKg,
    instantiate,
    fineCategory,
    affixOf,
    affixLabel,
    validPart,
    createEntity,
    isAwareOf,
    markAwareOf,
    inventoryWeightKg,
    totalCarriedWeightKg,
    remainingCarryWeightKg,
    maxQuantityThatFits,
    weaponSlots,
    shieldAsWeapon,
    hasFreeHand,
    activeWeapon,
    addGold,
    newStack,
    findStack, owns,
    addToStacks,
    removeFromStacks,
    addToInventory,
    removeFromInventory,
    equipItemFromInventory, isShield, handFor, equipSlotKeysFor, leavingSlots, displacedBy, equipmentAfter, equipmentAfterSwap, normalizeHands,
    unequipToInventory,
    addToQuickSlot,
    autoQuickSlotKey,
    addToCarried,
    emptyQuickSlotKeys,
    stacksForSlot,
    ammunitionFor,
    needsAmmunition,
    isWieldable,
    consumeFromQuickSlot,
  };
})();
