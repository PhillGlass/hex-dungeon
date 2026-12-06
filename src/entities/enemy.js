/**
 * enemy.js
 *
 * Builds an enemy entity from an id in enemies-data.js, using the very
 * same createEntity() the player character uses (design doc, section 9).
 */

window.Game = window.Game || {};

(function () {
  /** Resolves a slot -> itemId map (enemies-data.js's equipmentItemIds) into real item instances. */
  function resolveEquipment(equipmentItemIds) {
    const equipment = {};
    Object.keys(equipmentItemIds || {}).forEach((slot) => {
      const itemId = equipmentItemIds[slot];
      const found = window.Game.EntityModel.lookupItem(itemId);
      if (!found) throw new Error('Unknown item id: ' + itemId);
      equipment[slot] = window.Game.EntityModel.cloneItem(found, { durability: found.durabilityMax || 100 });
    });
    return equipment;
  }

  function createEnemy(typeId) {
    const data = window.Game.EnemiesData[typeId];
    if (!data) throw new Error('Unknown enemy type: ' + typeId);

    // The data declares the FINAL hit points and mana; the base ones are what makes the maximums come out so (roadmap-specs B.1).
    const stats = data.baseStats;
    const attributes = { strength: stats.strength, agility: stats.agility, constitution: stats.constitution, intelligence: stats.intelligence };
    const enemy = window.Game.EntityModel.createEntity({
      name: data.name,
      isPlayerControlled: false,
      baseStats: attributes,
      baseHp: window.Game.Stats.baseHpFor(stats.hp, stats.constitution),
      baseMana: window.Game.Stats.baseManaFor(stats.mana, stats.intelligence),
      innate: data.innate,
      visionBase: data.visionRadius,
      equipment: resolveEquipment(data.equipmentItemIds),
      naturalWeapon: data.naturalWeapon,
      movementModifiers: data.movementModifiers, // innate traits (optional in the data), e.g. faster on water
    });
    enemy.typeId = typeId;
    enemy.aiBehavior = data.aiBehavior || 'melee';
    enemy.temperament = data.temperament || 'aggressive'; // how long it stays after the character (design-doc §4): 'aggressive' never gives up
    enemy.lastSeenAt = null; // where it last saw the character (it searches there when it does not see it)
    enemy.blindTurns = 0; // its turns in a row in a fight without seeing the character or an ally of it
    enemy.searchGoal = null; // the cell it is heading for while searching around the last known position
    enemy.searched = false; // it reached the last known position (or could not): now it looks around it
    if (data.hidden) enemy.statuses.push({ id: 'hidden', turns: -1 }); // lying in wait (design-doc §4): the status decides how it behaves
    enemy.spriteScale = data.spriteScale || 1; // bigger creatures later, see assets/entities/README.md
    enemy.xpReward = data.xpReward;
    return enemy;
  }

  window.Game.Enemy = { createEnemy };
})();
