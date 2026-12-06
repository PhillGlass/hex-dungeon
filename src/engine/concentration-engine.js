/**
 * concentration-engine.js
 *
 * Concentration (design-doc §6, roadmap-specs B.6): an ability kept by concentrating holds the Mana it cost for as long as it lasts (the maximum
 * Mana is lower by that much, stats-engine) and what it does that lasts (a status with turns −1) carries its KEY, so that it ends with it.
 *   - `entity.conc` = [{ key, ability, lockedMana }]; at most `Stats.maxConcentration` (1, 2 with Split Mind): a new one beyond it breaks the oldest;
 *     using the same ability again renews it (the old one ends first);
 *   - it breaks: on a failed test when hurt (`clamp(0.75 + 0.05·mod(Constitution) − 0.03·damage + passives, 0.10, 0.95)`), by `break_concentration`,
 *     by a new one beyond the limit, at death, and when the fight ends (all of them); and by choice, at no time (STOP_CONCENTRATING);
 *     and at once when the use that started it keeps nothing up (a Curse resisted or dodged: `endIfEmpty`), the Mana paid stays spent.
 *   - when it ends, the maximum Mana is whole again but the current Mana does not go up by itself.
 * Depends on: stats-engine, status-engine, rng, event-log, data/abilities-data.js, data/rules-data.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const keyOf = (entity, abilityId) => `${entity.id}/${abilityId}`;

  /** Ends the concentration `key` of `entity`: what it keeps up goes (on every creature), its Mana is no longer held. */
  function breakConcentration(run, entity, key, reason) {
    const entry = (entity.conc || []).find((c) => c.key === key);
    if (!entry) return false;
    entity.conc = entity.conc.filter((c) => c.key !== key);
    [run.character].concat(run.enemies).forEach((e) => {
      (e.statuses || []).filter((s) => s.conc === key).forEach((s) => G().StatusEngine.remove(run, e, s.id, 'ends'));
    });
    G().CellEffects.removeByConc(run, key);
    (run.allies || []).concat(run.enemies).filter((a) => a.alive && a.keptBy === key).forEach((a) => { a.alive = false; G().Events.log(run, `${a.name} fades away.`, 'combat'); });
    if (run.allies) run.allies = run.allies.filter((a) => a.alive);
    const name = (G().AbilitiesData[entry.ability] || { name: entry.ability }).name;
    G().Events.log(run, `${entity.name}: concentration on ${name} broken (${reason}).`, entity === run.character ? 'bad' : 'combat');
    return true;
  }

  function breakAll(run, entity, reason) {
    (entity.conc || []).slice().forEach((c) => breakConcentration(run, entity, c.key, reason));
  }

  /**
   * `entity` starts concentrating on `ability` (its cost is already paid): renews it if it was on, makes room by breaking the oldest beyond the limit,
   * then holds the Mana it cost (`paid`: what this use cost, roadmap-specs B.6). Returns the key the lasting effects will carry.
   */
  function start(run, entity, ability, paid) {
    const key = keyOf(entity, ability.id);
    if (!Array.isArray(entity.conc)) entity.conc = [];
    if (entity.conc.some((c) => c.key === key)) breakConcentration(run, entity, key, 'renewed');
    while (entity.conc.length >= G().Stats.maxConcentration(entity)) breakConcentration(run, entity, entity.conc[0].key, 'new concentration');
    const held = paid || 0;
    entity.conc.push({ key, ability: ability.id, lockedMana: held });
    G().Events.log(run, `${entity.name} concentrates on ${ability.name}${held ? ` (${held} Mana held)` : ''}.`, 'combat');
    return key;
  }

  /** True if something still depends on the concentration `key`: a status on some creature, an effect on a cell, a creature it keeps. */
  function keepsAnything(run, key) {
    const creatures = [run.character].concat(run.enemies, run.allies || []);
    if (creatures.some((e) => (e.statuses || []).some((s) => s.conc === key))) return true;
    if (Object.values(run.cellEffects || {}).some((f) => f.conc === key)) return true;
    return creatures.some((e) => e.alive && e.keptBy === key);
  }

  /** Right after a use: a concentration that keeps nothing up (its target resisted or dodged) ends at once (design-doc §6). */
  function endIfEmpty(run, entity, key) {
    if (key && (entity.conc || []).some((c) => c.key === key) && !keepsAnything(run, key)) breakConcentration(run, entity, key, 'nothing to keep');
  }

  /** The chance of keeping a concentration after taking `damage` (roadmap-specs A.5). */
  function holdChance(entity, damage) {
    const { Stats, Rules } = G();
    const r = Rules.concentration;
    const v = r.base + r.perConstitution * Stats.mod(Stats.attr(entity, 'constitution')) - r.perDamage * damage + Stats.concentrationHold(entity);
    return Math.max(r.min, Math.min(r.max, v));
  }

  /** After `entity` lost `damage` (more than 0): one test for each of its concentrations. */
  function testOnDamage(run, entity, damage) {
    if (!entity.alive || damage <= 0) return;
    (entity.conc || []).slice().forEach((c) => {
      const chance = holdChance(entity, damage);
      const roll = G().Rng.rand(run.rng);
      if (roll >= chance) { breakConcentration(run, entity, c.key, `failed test ${Math.round(chance * 100)}%, rolled ${Math.round(roll * 100)}%`); G().Events.say(run, entity, 'concentrationLost'); }
      else G().Events.log(run, `${entity.name} keeps concentrating on ${(G().AbilitiesData[c.ability] || { name: c.ability }).name} (test ${Math.round(chance * 100)}%, rolled ${Math.round(roll * 100)}%).`, 'combat');
    });
  }

  /** The fight is over: every creature lets its concentrations go. */
  function endOfCombat(run) {
    [run.character].concat(run.enemies).forEach((e) => breakAll(run, e, 'the fight is over'));
  }

  /** STOP_CONCENTRATING: the character lets one of its concentrations go, by choice, at no time. */
  function stopConcentrating(run, key) {
    const c = run.character;
    if (!(c.conc || []).some((e) => e.key === key)) return { ok: false };
    breakConcentration(run, c, key, 'by choice');
    return { ok: true };
  }

  window.Game.Concentration = { keyOf, start, endIfEmpty, keepsAnything, breakConcentration, breakAll, holdChance, testOnDamage, endOfCombat, stopConcentrating };
  window.Game.Commands = Object.assign(window.Game.Commands || {}, { stopConcentrating });
})();
