/**
 * mode-engine.js
 *
 * Awareness between the character and the enemies, and the mode of the game it decides: exploring or combat (design-doc §4).
 *
 * Time is CONTINUOUS: there is one clock of 6-second turns, and the mode only changes how its seconds are spent. When a fight begins the
 * character has what was left of the turn it was in (`6 − exploration clock`: seen at 4 s of the clock, it has 2 s); when it ends the
 * seconds the character had left count on the exploration clock. A mode change is never a turn boundary, so nothing that happens at
 * a boundary (poison, durations, regeneration) happens or repeats because of it.
 *
 * Awareness lasts according to the enemy's temperament (design-doc §4, roadmap-specs B.7bis): a defensive enemy that does not see the
 * character for a few of its turns gives up; an aggressive one never does. An enemy entering the fight drags its neighbours in (the alarm).
 *
 * Does NOT move anything. Depends on: fog-of-war, entity-model, stats-engine, turn-engine, turn-flow, event-log, rules-data.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const round2 = (v) => Math.round(v * 100) / 100;

  /** Whether the character has `enemy` in its line of sight right now (a hidden enemy is never seen). */
  function characterSees(run, enemy) {
    const { FogOfWar, Stats, Stealth } = G();
    const c = run.character;
    if (Stealth.isHidden(enemy)) return false; // nobody sees a hidden one
    return FogOfWar.hasLineOfSight(run.level, c.col, c.row, enemy.col, enemy.row, Stats.los(c));
  }

  /** Whether `enemy` has `other` (the character, or one of its allies) in its line of sight right now (a hidden one is never seen). */
  function enemySees(run, enemy, other) {
    const { FogOfWar, Stats, Stealth } = G();
    if (Stealth.isHidden(other)) return false; // nobody sees a hidden one, aware of it or not
    return FogOfWar.hasLineOfSight(run.level, enemy.col, enemy.row, other.col, other.row, Stats.los(enemy));
  }

  /**
   * An enemy is engaged in the fight while it is after the character, that is aware of it (design-doc §4). The character seeing an
   * enemy that has not noticed it does not make a fight: there is combat only while someone is searching for the character, and an
   * aggressive enemy keeps it going even out of view.
   */
  function isEngaged(run, enemy) {
    return enemy.alive && G().EntityModel.isAwareOf(enemy, run.character.id);
  }

  /** Where `enemy` believes the character is: where it last saw it (or, if it has no record, where it really is). */
  function lastKnownPosition(run, enemy) {
    return enemy.lastSeenAt || { col: run.character.col, row: run.character.row };
  }

  /** `enemy` becomes aware of the character, which is at `knownAt` as far as it knows. Its search, if any, starts over. */
  function setAware(run, enemy, knownAt) {
    G().EntityModel.markAwareOf(enemy, run.character.id);
    enemy.lastSeenAt = { col: knownAt.col, row: knownAt.row };
    enemy.blindTurns = 0;
    enemy.searchGoal = null;
    enemy.searched = false;
  }

  /**
   * The alarm (design-doc §4): an enemy that has just become aware of the character drags into the fight every enemy within
   * Rules.awareness.alarmRadiusCells that it has in line of sight and that is not aware yet; each of them does the same, in a chain.
   * It happens once, when the enemy enters the fight: an enemy already in it drags nobody, whatever it does later. Those dragged in
   * did not see the character: they know only where the one that alarmed them last saw it.
   */
  function alarm(run, source) {
    const { EntityModel, HexGrid, FogOfWar, Rules } = G();
    const radius = Rules.awareness.alarmRadiusCells;
    const queue = [source];
    while (queue.length > 0) {
      const from = queue.shift();
      run.enemies.forEach((other) => {
        if (!other.alive || other === from || EntityModel.isAwareOf(other, run.character.id)) return;
        if (G().Stealth.isHidden(other)) return; // one lying in wait stays there until the character comes within its reach
        if (HexGrid.distance(from.col, from.row, other.col, other.row) > radius) return;
        if (!FogOfWar.hasLineOfSight(run.level, from.col, from.row, other.col, other.row, radius)) return;
        setAware(run, other, lastKnownPosition(run, from));
        queue.push(other);
      });
    }
  }

  /**
   * `enemy` notices the character because something happened to it (it was attacked, by the character or by one of its allies, or
   * it attacked the character): it knows where the character is. The character becomes aware of it too. On its first entry into the
   * fight it raises the alarm.
   */
  function engage(run, enemy) {
    const { EntityModel } = G();
    const character = run.character;
    if (!enemy || enemy.ally || !enemy.alive) return;
    G().Stealth.reveal(run, enemy, 'ends'); // touched: no longer lying in wait
    const isNew = !EntityModel.isAwareOf(enemy, character.id);
    setAware(run, enemy, character);
    EntityModel.markAwareOf(character, enemy.id);
    if (isNew) alarm(run, enemy);
  }

  /**
   * Updates the awareness between the character and each living enemy, in both directions (the two are kept apart: each depends on
   * its own line of sight). The character's side only says what it has spotted (a new sighting interrupts a walk); the fight depends
   * on the enemies' side. An enemy that sees the character records where (its last known position); one that sees it for the first
   * time raises the alarm. Enemies seeing each other does not matter. Then updateMode decides whether there is combat.
   * @returns {{ newAwareness: boolean, enemySpotted: boolean }} `newAwareness`: anyone newly saw anyone; `enemySpotted`: the CHARACTER
   *   itself newly saw an enemy (this, and only this, is what interrupts a walk — an enemy that sees the character without being seen
   *   does not stop the walk).
   */
  function updateAwareness(run) {
    const { EntityModel } = G();
    const character = run.character;
    let newAwareness = false;
    let enemySpotted = false;
    G().Stealth.bumpCheck(run); // an enemy next to the hidden character finds it
    // after what the character did, the enemies lying in wait that now have it within reach spring (a free action each)
    if (run.turnEngine.phase === 'character' && !run.ambushing) {
      run.ambushing = true; // (what an ambush does updates the awareness again: no ambush inside an ambush)
      try {
        run.enemies.filter((e) => e.alive && G().Stealth.isHidden(e)).forEach((e) => { if (G().EnemyTurn.ambush(run, e)) enemySpotted = true; }); // an ambush stops a walk
      } finally { delete run.ambushing; }
    }

    run.enemies.filter((e) => e.alive).forEach((enemy) => {
      const seen = characterSees(run, enemy);
      if (seen && !EntityModel.isAwareOf(character, enemy.id)) {
        EntityModel.markAwareOf(character, enemy.id);
        newAwareness = true;
        enemySpotted = true;
      }
      if (G().Stealth.isHidden(enemy)) return; // lying in wait: it notices nothing until it springs (EnemyTurn.ambush, below)
      if (enemySees(run, enemy, character)) {
        if (!EntityModel.isAwareOf(enemy, character.id)) {
          setAware(run, enemy, character);
          alarm(run, enemy);
          newAwareness = true;
        } else {
          enemy.lastSeenAt = { col: character.col, row: character.row };
          enemy.searchGoal = null; // a search, if any, starts over from the new place
          enemy.searched = false;
        }
      } else if (!EntityModel.isAwareOf(enemy, character.id)) {
        // the companion in view gives the character away: the enemy enters the fight, believing the character is there; a hidden character stays
        // hidden (roadmap Fase 12). A summon does not: it never wakes up the enemies outside the fight.
        const ally = (run.allies || []).find((a) => a.companion && a.alive && enemySees(run, enemy, a));
        if (ally) {
          setAware(run, enemy, ally);
          alarm(run, enemy);
          newAwareness = true;
        }
      }
      // an enemy that is not after the character is known to it only while in view: seeing it again is a new sighting
      if (!seen && !EntityModel.isAwareOf(enemy, character.id)) delete character.awareOfIds[enemy.id];
    });

    updateMode(run);
    return { newAwareness, enemySpotted };
  }

  /**
   * The end of an enemy's own turn in a fight (roadmap-specs B.7bis). An enemy that sees the character, or one of its allies, is
   * still in the fight. A DEFENSIVE one that sees neither counts the turn; after Rules.awareness.loseTrackTurns of them in a row it
   * gives up: it is no longer aware of the character and stays where it is, as if it had never seen it. An aggressive one never gives up. Seeing the character again makes it aware anew (and raises the
   * alarm again). Then the mode is updated: the last one giving up ends the fight.
   */
  function endEnemyTurn(run, enemy) {
    const { EntityModel, Rules, Events } = G();
    const character = run.character;
    if (enemy.ally || !enemy.alive || !EntityModel.isAwareOf(enemy, character.id)) return;
    const seesFoe = enemySees(run, enemy, character) || (run.allies || []).some((a) => a.alive && enemySees(run, enemy, a));
    if (seesFoe) { enemy.blindTurns = 0; return; }
    if (enemy.temperament !== 'defensive') return;
    enemy.blindTurns = (enemy.blindTurns || 0) + 1;
    if (enemy.blindTurns < Rules.awareness.loseTrackTurns) return;

    delete enemy.awareOfIds[character.id];
    enemy.lastSeenAt = null;
    enemy.blindTurns = 0;
    enemy.searchGoal = null;
    enemy.searched = false;
    if (characterSees(run, enemy)) Events.log(run, `${enemy.name} loses track of you.`, 'combat'); // (out of view, nothing is said)
    updateAwareness(run); // the last one giving up ends the fight
  }

  /**
   * There is combat exactly while some living enemy is engaged. The mode changes both ways without restarting the turn:
   *   exploring → combat: the character goes on with the seconds left of its current turn;
   *   combat → exploring: the seconds it had left become exploration clock (the Mana is not restored, design-doc §4). If the fight ends
   *   while the enemies are playing (one died of poison), the clock restarts at 0 and the enemy phase simply ends.
   */
  function updateMode(run) {
    const { TurnEngine, TurnFlow, Stats, Events, Rules } = G();
    const involved = run.enemies.filter((e) => isEngaged(run, e));
    G().SpecialStates.settleGrabs(run); // a grab does not outlast its holder or the cells between the two

    if (involved.length > 0 && run.mode === 'exploring') {
      run.mode = 'combat';
      TurnEngine.beginCombatTurn(run.turnEngine, round2(Rules.turnSeconds - run.exploreClock));
      run.exploreClock = 0;
      // only what the character sees is named: an enemy out of view that noticed it stays unknown
      const seen = involved.filter((e) => characterSees(run, e));
      Events.log(run, seen.length > 0 ? `${seen.map((e) => e.name).join(' and ')} appear${seen.length === 1 ? 's' : ''}!` : 'Something has noticed you!', 'combat');
    } else if (involved.length === 0 && run.mode === 'combat') {
      run.mode = 'exploring';
      // (the Mana is not refilled when a fight ends, design-doc §4); every concentration ends with the fight
      G().Concentration.endOfCombat(run);
      G().Defeat.endOfCombat(run); // left for dead, it comes to; Second Chance is ready again
      G().SpecialStates.settleGrabs(run, true); // and so does every grab
      if (run.turnEngine.phase === 'character') {
        run.exploreClock = round2(Rules.turnSeconds - Math.max(0, run.turnEngine.secondsLeft));
        TurnFlow.settleClock(run); // a turn that was spent to the last second is over
      } else {
        run.exploreClock = 0;
      }
    }
    // on the ground outside combat (knocked down by a trap, or still down when a fight ends): it gets up at once, on the exploration clock
    if (run.mode === 'exploring') TurnFlow.autoStandUp(run);
  }

  window.Game.Mode = { isEngaged, characterSees, enemySees, lastKnownPosition, engage, updateAwareness, endEnemyTurn, updateMode };
})();
