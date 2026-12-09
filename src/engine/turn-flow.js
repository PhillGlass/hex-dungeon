/**
 * turn-flow.js
 *
 * Time and turns of the character (design-doc §4; roadmap-specs B.7). ONE continuous clock of 6-second turns:
 *   - in combat the seconds come out of the turn's budget (`run.turnEngine.secondsLeft`); when they run out the turn ends and the
 *     enemies play;
 *   - outside combat they add up on the exploration clock (`run.exploreClock`), and every 6 s a turn boundary passes;
 *   - a fight starts and ends in the middle of a turn (engine/mode-engine.js): the mode only changes how the seconds are spent.
 * What happens at a TURN BOUNDARY: the durations of the statuses go down by one (end of the turn), then damage and healing over time apply,
 * the Mana regenerates and the cooldowns run (start of the next). Time never stands still (design-doc §4): in combat and out, for the
 * character and for every enemy, engaged or not. In combat the boundary has the enemies' turn between its two halves (an enemy outside the
 * fight lives its turn there without acting, see idleTurn); outside combat both halves happen together, for the character and then for
 * every enemy of the floor.
 *
 * Does not decide what the character does. Depends on: turn-engine, status-engine, stats-engine, mode-engine, enemy-turn, event-log.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const round2 = (v) => Math.round(v * 100) / 100;
  const round6 = (v) => Math.round(v * 1e6) / 1e6;

  /** A turn boundary outside combat: the turn that was running ends and the next one begins. */
  function explorationBoundary(run) {
    const { StatusEngine, Stats } = G();
    const character = run.character;
    StatusEngine.endTurn(run, character);
    StatusEngine.startTurn(run, character);
    if (character.alive) { regenMana(character); G().AbilityEngine.tickCooldowns(character); }
    G().CellEffects.tick(run); // the effects on the cells run out on the character's turns, in combat and out
    G().CellEffects.trigger(run, character);
    run.enemies.slice().forEach((enemy) => { if (enemy.alive) { StatusEngine.endTurn(run, enemy); idleTurn(run, enemy); } }); // the floor lives on too
    (run.allies || []).slice().forEach((ally) => { if (ally.alive) { StatusEngine.endTurn(run, ally); idleTurn(run, ally); } }); // and the companion
  }

  /**
   * The start of a turn of an enemy that does not act (outside the fight, or outside combat): damage and healing over time, Mana, cooldowns,
   * getting up — what an engaged enemy does at the start of its own turn, without the AI. It can die (of poison: a kill like any other,
   * engine/defeat.js). The end of its turn (the durations) is the caller's: in combat the enemies' turn, outside the exploration boundary.
   */
  function idleTurn(run, enemy) {
    G().StatusEngine.startTurn(run, enemy);
    if (!enemy.alive) return;
    regenMana(enemy);
    G().AbilityEngine.tickCooldowns(enemy);
    G().SpecialStates.standUp(run, enemy);
  }

  /** Lets the exploration clock roll over the turns it has completed (a step may cross one boundary; the excess carries on). */
  function settleClock(run) {
    const turnSeconds = G().Rules.turnSeconds;
    while (run.mode === 'exploring' && run.exploreClock >= turnSeconds && run.character.alive) {
      run.exploreClock = round2(run.exploreClock - turnSeconds);
      explorationBoundary(run);
      autoStandUp(run); // a stun that ran out at the boundary may have been the only thing keeping it down
    }
  }

  /**
   * Outside combat a character on the ground that nothing holds gets up by itself, paying Rules.standUpSeconds on the exploration clock
   * (design-doc §3 "Atterrato"; in combat it happens at the start of its turn, see startCharacterTurn). If it is rooted or stunned it
   * stays down and this is tried again when the clock moves on. Returns the seconds spent (0 if it did not get up).
   */
  function autoStandUp(run) {
    const character = run.character;
    if (run.mode !== 'exploring' || !character.alive) return 0;
    const seconds = G().SpecialStates.standUp(run, character);
    if (seconds > 0) spendSeconds(run, seconds); // (the status is already gone: a boundary crossed by these seconds cannot get here again)
    return seconds;
  }

  /** Pays `seconds` of the character's time: from the turn in combat, on the clock outside it. */
  function spendSeconds(run, seconds) {
    run.stats.seconds += seconds; // the duration of the run: the character's own time, in combat and out (not the enemies' turns)
    if (run.mode === 'combat') {
      G().TurnEngine.spend(run.turnEngine, seconds);
      return;
    }
    run.exploreClock = round2(run.exploreClock + seconds);
    settleClock(run);
  }

  /** The character's turn ends (in combat): the seconds it did not use count as played, its statuses age, and the enemies begin. */
  function endCharacterTurn(run) {
    run.stats.seconds += Math.max(0, run.turnEngine.secondsLeft); // a turn is 6 s: the unused ones are part of the duration of the run
    G().StatusEngine.endTurn(run, run.character);
    G().TurnEngine.endCharacterTurn(run.turnEngine);
    G().EnemyTurn.begin(run);
  }

  /** In combat the turn ends by itself when the seconds run out, or when nothing the character could still do fits in what is left (design-doc §4). Nothing is said in the log. */
  function endTurnIfSpent(run) {
    if (run.mode === 'combat' && run.turnEngine.phase === 'character' && (run.turnEngine.secondsLeft <= 0 || !G().Queries.canStillAct(run))) endCharacterTurn(run);
  }

  /**
   * A new turn of the character after the enemies played (or after the fight ended while they played): damage and healing over time,
   * mana regeneration and cooldowns. A stunned character loses the turn: the enemies play again at once.
   * @returns {{ characterDied: boolean, lostTurn: boolean }}
   */
  /** A turn of `entity` begins: it regains Mana (fractions add up across turns). The same for the character and for an enemy in combat. */
  function regenMana(entity) {
    const { Stats } = G();
    const max = Stats.maxMana(entity);
    entity.manaFrac = round6((entity.manaFrac || 0) + Stats.manaRegen(entity)); // (rounded: 5 turns of 1.2 must be 6 Mana, not 5.999…)
    const whole = Math.floor(entity.manaFrac);
    entity.manaFrac = round6(entity.manaFrac - whole);
    entity.mana = Math.min(max, (entity.mana || 0) + whole);
    if (entity.mana >= max) entity.manaFrac = 0;
  }

  function startCharacterTurn(run) {
    const { TurnEngine, StatusEngine, Stats, Events } = G();
    const character = run.character;
    TurnEngine.startCharacterTurn(run.turnEngine);
    StatusEngine.startTurn(run, character);
    if (!character.alive) return { characterDied: true, lostTurn: false };
    G().Defeat.wake(run, character); // left for dead (Second Chance): after the damage over time, it comes to with 1 HP, on the ground

    if (run.mode !== 'combat') return { characterDied: false, lostTurn: false }; // (outside combat the exploration boundary does the rest)
    regenMana(character);
    G().AbilityEngine.tickCooldowns(character);
    G().CellEffects.tick(run);
    G().CellEffects.trigger(run, character); // starting the turn on an effect of the enemies
    const up = G().SpecialStates.standUp(run, character); // on the ground and free: it gets up first (2 s of this turn)
    if (up) run.turnEngine.secondsLeft = Stats.round2(run.turnEngine.secondsLeft - up);

    if (Stats.hasFlag(character, 'stun')) {
      Events.log(run, `${character.name} is stunned and loses the turn.`, 'combat');
      endCharacterTurn(run);
      return { characterDied: false, lostTurn: true };
    }
    return { characterDied: false, lostTurn: false };
  }

  window.Game.TurnFlow = { settleClock, autoStandUp, spendSeconds, endCharacterTurn, endTurnIfSpent, startCharacterTurn, regenMana, idleTurn };
})();
