/**
 * requirements.js
 *
 * What an ability or a passive needs from the hands, the Body or the cell of a creature (catalog C.2 «requires», design-doc §6):
 * the abilities with a weapon use the attack of HAND 1 (the weapon held there, or the fist if the hand is empty), the shield abilities
 * a shield in a hand, and some passives only work without armor or with two light weapons. One function per name, so that the abilities
 * (engine/ability-engine.js, Fase 5B) and the passives (engine/stats-engine.js) ask the same question.
 *
 *   melee           Hand 1 is a melee weapon, or empty (the fist); not with a ranged weapon or a shield there
 *   meleeWeapon     Hand 1 is a melee weapon (the fist does not count)
 *   lightMelee      Hand 1 is a light melee weapon, or empty (the fist is light)
 *   twoLight        a light melee weapon in each hand
 *   twoHanded       Hand 1 is a two-handed melee weapon
 *   shield          a shield in Hand 2
 *   ranged:N        Hand 1 is a weapon that shoots, with at least N ammunition in the Quiver (only the character pays for ammunition)
 *   blunt           the attack of Hand 1 deals blunt damage (a mace, a hammer, the fist)
 *   noArmor         nothing in the Body slot, or something of the category `unarmored`
 *   noHeavyArmor    anything in the Body slot but heavy armor (light armor, a robe, nothing)
 *   concealingCell  the cell of the creature reduces the line of sight (fog, thicket); needs the run
 *
 * Reads only; changes nothing. Depends on: entity-model, data/items-data.js, data/terrain-data.js, hex-grid.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const hand = (entity, key) => (entity.equipment || {})[key] || null;
  const isWeapon = (item) => !!item && !!item.damageDice;
  const isMeleeWeapon = (item) => isWeapon(item) && !item.ammo && (item.rangeCells || 1) <= 2;
  const isShield = (item) => window.Game.EntityModel.isShield(item);
  const fist = (entity) => entity.naturalWeapon || null;

  /** The attack of Hand 1: the weapon held there, the fist if the hand is empty, null if it holds something that does not strike as a weapon. */
  function hand1Attack(entity) {
    const item = hand(entity, 'hand1');
    if (!item) return fist(entity);
    return isWeapon(item) ? item : null;
  }

  function bodyType(entity) {
    const body = hand(entity, 'body1');
    return body ? body.equipType || 'unarmored' : null;
  }

  const CHECKS = {
    melee: (e) => { const a = hand1Attack(e); return !!a && isMeleeWeapon(a); },
    meleeWeapon: (e) => isMeleeWeapon(hand(e, 'hand1')),
    lightMelee: (e) => { const a = hand1Attack(e); return !!a && isMeleeWeapon(a) && a.handling === 'light'; },
    twoLight: (e) => ['hand1', 'hand2'].every((k) => { const w = hand(e, k); return isMeleeWeapon(w) && w.handling === 'light'; }),
    twoHanded: (e) => { const w = hand(e, 'hand1'); return isMeleeWeapon(w) && !!w.twoHanded; },
    shield: (e) => isShield(hand(e, 'hand2')), // (a shield is only ever in hand2, design-doc §5)
    blunt: (e) => { const a = hand1Attack(e); return !!a && a.damageType === 'blunt'; },
    noArmor: (e) => { const t = bodyType(e); return t === null || t === 'unarmored'; },
    noHeavyArmor: (e) => bodyType(e) !== 'heavy_armor',
    concealingCell: (e, run) => {
      if (!run || !run.level || !run.level.cells) return false;
      const cell = run.level.cells[G().HexGrid.key(e.col, e.row)];
      const terrain = cell && G().TerrainData[cell.terrain];
      return !!terrain && (terrain.losReduction || 0) > 0;
    },
  };

  /** `ranged:N`: a weapon that shoots in Hand 1 and, for the character, N ammunition of its type in the Quiver. */
  function ranged(entity, count) {
    const w = hand(entity, 'hand1');
    if (!isWeapon(w) || !w.ammo) return false;
    if (!G().EntityModel.needsAmmunition(entity, w)) return true;
    const quiver = G().EntityModel.ammunitionFor(entity, w);
    return !!quiver && (quiver.quantity || 0) >= count;
  }

  /** True if `entity` meets the requirement `name` (no requirement: always true). `run` is needed only by `concealingCell`. */
  function check(entity, name, run) {
    if (!name) return true;
    const m = /^ranged:(\d+)$/.exec(name);
    if (m) return ranged(entity, Number(m[1]));
    const fn = CHECKS[name];
    return fn ? fn(entity, run) : false;
  }

  /** The message a blocked ability shows for a requirement that is not met (roadmap-specs B.5). */
  const MESSAGES = {
    melee: 'Needs a melee weapon', meleeWeapon: 'Needs a melee weapon', lightMelee: 'Needs a light melee weapon', twoLight: 'Needs two light weapons',
    twoHanded: 'Needs a two-handed weapon', shield: 'Needs a shield', blunt: 'Needs a blunt weapon', noArmor: 'Needs no armor',
    noHeavyArmor: 'Needs no heavy armor', concealingCell: 'Needs a concealing cell',
  };
  const message = (name) => (/^ranged:/.test(name) ? 'Needs a ranged weapon and ammunition' : MESSAGES[name] || 'Not available');

  window.Game.Requirements = { check, message, hand1Attack, isShield, names: Object.keys(CHECKS).concat(['ranged:N']) };
})();
