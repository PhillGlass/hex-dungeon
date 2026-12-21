/**
 * defeat.js
 *
 * What happens when a creature's hit points reach 0, wherever the blow came from (a weapon, poison, a trap): one place, so that
 * every way of dying has the same consequences (engine-spec §9).
 *   - an enemy: it counts as a kill, drops its loot on its cell, gives its XP, and the fight may be over;
 *   - the character: the cause is remembered for the report. The run itself waits for the player (engine/run-engine.js `die`,
 *     called by the orchestration once it sees the character dead).
 * And what keeps the character from dying: SECOND CHANCE (design-doc §6), once per fight. The killing blow leaves it LEFT FOR DEAD at 0 HP instead
 * (the `left_for_dead` status, flag 'down'): as at death its concentrations break, whoever it grabbed or was grabbed by lets go, and a stun or a
 * paralysis ends (the time on the ground stands for the lost turn); it falls to the ground. Nothing hurts it (combat-engine) and no enemy goes
 * for it (enemy-turn targetFor); the fight goes on. At the start of its next turn, after the damage over time, it comes to with
 * Rules.lastStandHp HP (turn-flow), still on the ground; outside combat at once. `second_chance_spent` marks the charge as used until the fight ends.
 * Called by combat-engine's applyDamage. Depends on: loot-engine, progression, mode-engine, hex-grid, event-log.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  /**
   * `entity` has just died (alive is already false). `source`: the creature that killed it, if any; `cause`: what killed it when there is
   * no creature ("poison"), for the death report.
   */
  function resolve(run, entity, source, cause) {
    const { LootEngine, HexGrid, Progression, Mode, Events } = G();
    if (entity === run.character) {
      run.lastHitBy = cause || (source ? source.name : null);
      return;
    }

    if (entity.ally) { // a summon of the character: no loot, no experience; the concentration that kept it ends
      Events.log(run, entity.companion ? `${entity.name} dies.` : `${entity.name} is destroyed.`, 'bad');
      run.allies = (run.allies || []).filter((a) => a !== entity);
      if (entity.keptBy) G().Concentration.breakConcentration(run, run.character, entity.keptBy, 'its summon is gone');
      return;
    }
    G().SpecialStates.releaseFrom(run, entity.id); // what it was holding is let go
    G().Concentration.breakAll(run, entity, 'death'); // and what it kept up by concentrating
    run.stats.kills += 1;
    G().Journey.enemyDefeated(run, entity); // bosses, the strongest defeated (engine/journey.js)
    if ((G().EnemiesData[entity.typeId] || {}).boss) run.bossKilled = true; // it will not come back if the character dies on this floor (design-doc §11)
    const dropped = LootEngine.generateLoot(entity.typeId, run.rng, (id) => G().EntityModel.owns(run.character, id));
    if (entity.carries) dropped.items.push(G().EntityModel.newStack(entity.carries, 1, {})); // what it carried (the prison's key, engine/prison.js)
    LootEngine.noteFound(run, dropped.items); // a potion it dropped: no longer missing (design-doc §16 «Compensazione»)
    if (!LootEngine.isEmpty(dropped)) {
      LootEngine.mergeInto(run, HexGrid.key(entity.col, entity.row), dropped); // keeps any loot already on the cell
      Events.log(run, `${entity.name} is defeated and leaves its loot behind.`, 'good');
    } else {
      Events.log(run, `${entity.name} is defeated.`, 'good');
    }
    Progression.awardXp(run, entity.xpReward || 0);
    Mode.updateMode(run); // the fight may be over: no enemy left that is aware of us
  }

  /**
   * `entity` has just reached 0 HP: if it is the character and Second Chance still has its charge, it is left for dead instead of dying.
   * Returns true if it was (the caller must not kill it).
   */
  function lastStand(run, entity) {
    const { Stats, StatusEngine, StatusesData, SpecialStates, Events } = G();
    if (entity !== run.character || !Stats.hasLastStand(entity) || entity.statuses.some((s) => s.id === 'second_chance_spent')) return false;
    entity.hp = 0;
    Events.log(run, `${entity.name} falls, left for dead (Second Chance)!`, 'bad');
    Events.fx(run, { type: 'float', col: entity.col, row: entity.row, label: 'Second Chance!', color: StatusesData.left_for_dead.color });
    G().Concentration.breakAll(run, entity, 'left for dead'); // as at death: what it kept up ends (a summon with it)
    SpecialStates.releaseFrom(run, entity.id, 'is let go'); // whoever it was holding
    entity.statuses.filter((s) => s.id === 'grabbed').forEach((s) => StatusEngine.remove(run, entity, s.id, 'lets go of the body')); // and whoever held it
    entity.statuses.filter((s) => (StatusesData[s.id].flags || []).includes('stun')).forEach((s) => StatusEngine.remove(run, entity, s.id, 'ends'));
    StatusEngine.add(run, entity, 'second_chance_spent');
    StatusEngine.add(run, entity, 'left_for_dead');
    StatusEngine.add(run, entity, 'prone');
    if (run.mode !== 'combat') { wake(run, entity); G().TurnFlow.autoStandUp(run); } // nobody fighting: it comes to at once and gets up
    return true;
  }

  /** The character left for dead comes to: Rules.lastStandHp HP, still on the ground. */
  function wake(run, entity) {
    if (!G().StatusEngine.remove(run, entity, 'left_for_dead', 'ends')) return;
    entity.hp = Math.min(G().Rules.lastStandHp, G().Stats.maxHp(entity));
    G().Events.log(run, `${entity.name} comes to with ${entity.hp} HP.`, 'good');
    G().Events.fx(run, { type: 'float', col: entity.col, row: entity.row, label: '+' + entity.hp, color: '#4ade80' });
  }

  /** The fight is over: the character left for dead comes to, and Second Chance has its charge again. */
  function endOfCombat(run) {
    const c = run.character;
    if (!c.alive) return;
    wake(run, c);
    G().StatusEngine.remove(run, c, 'second_chance_spent', 'is ready again');
  }

  window.Game.Defeat = { resolve, lastStand, wake, endOfCombat };
})();
