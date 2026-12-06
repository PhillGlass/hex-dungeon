/**
 * character.js
 *
 * Builds the player character with the fixed starting loadout from the
 * design doc, section 14: all attributes at 10, Long Sword + Wooden
 * Shield + Light Armor + one Health Potion in a quick slot.
 */

window.Game = window.Game || {};

(function () {
  function createStartingCharacter(heroName) {
    const items = window.Game.ItemsData;

    // Each equipped instance carries its own durability so items can
    // degrade independently of the shared data definition.
    const weapon = window.Game.EntityModel.cloneItem(items.weapons.long_sword, { durability: 100 });
    const shield = window.Game.EntityModel.cloneItem(items.protections.wooden_shield, { durability: 100 });
    const armor = window.Game.EntityModel.cloneItem(items.protections.light_armor, { durability: 100 });
    const potion = window.Game.EntityModel.cloneItem(items.consumables.health_potion, { quantity: 1 });
    const kit = window.Game.EntityModel.cloneItem(items.consumables.repair_kit, { quantity: 1 }); // one repair kit to start (design-doc §5)

    const character = window.Game.EntityModel.createEntity({
      // The hero's name (design doc, section 1: "un eroe con nome, scelto
      // alla prima partenza") — chosen on the splash (ui/splash.js) and
      // persisted in the save's hero.name. Falls back to the old
      // placeholder if none was supplied, so nothing else calling this
      // factory without a name (there is none today, but just in case)
      // silently breaks.
      name: heroName || 'Adventurer',
      isPlayerControlled: true,
      baseStats: { strength: 10, agility: 10, constitution: 10, intelligence: 10 },
      visionBase: window.Game.Rules.playerLos,
      baseHp: window.Game.Rules.playerBaseHp,
      baseMana: window.Game.Rules.playerBaseMana,
      naturalWeapon: items.naturalWeapons.fists, // bare hands when nothing is held (design-doc §5)
      equipment: {
        hand1: weapon,
        hand2: shield,
        body1: armor,
        quick1: potion,
        quick2: kit,
      },
    });
    character.id = 'character';
    // The points of the hero (design-doc §7): attribute points to spend, and skill points (the skill tree comes with Fase 5); one skill point to start.
    character.points = { attribute: 0, skill: window.Game.Rules.startingSkillPoints };
    character.skills = []; // the abilities learned in the skill tree (engine/skill-tree-engine.js), kept with the hero

    return character;
  }

  window.Game.Character = { createStartingCharacter };
})();
