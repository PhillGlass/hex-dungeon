/**
 * turn-engine.js
 *
 * Tracks whose turn it is and how many of the 6 seconds are left
 * (design doc, section 4). Knows nothing about hexes or combat —
 * only the budget bookkeeping and turn order.
 *
 * Turn order in the prototype: the character acts first (no stealth/ambush
 * enemies yet), then any living enemies act, then the cycle repeats. Unspent
 * seconds are lost, never carried over. Time is continuous: a fight begins
 * in the middle of the 6-second turn the character was already in
 * (beginCombatTurn), engine/mode-engine.js.
 */

window.Game = window.Game || {};

(function () {
  const TURN_BUDGET_SECONDS = window.Game.Rules.turnSeconds;

  function createTurnEngine() {
    return {
      phase: 'character', // 'character' | 'enemies'
      secondsLeft: TURN_BUDGET_SECONDS,
      hand1Struck: false, // the last attack of this turn was with Hand 1 (Dual Wielding shortens the next one with Hand 2)
    };
  }

  function canAfford(turnEngine, cost) {
    return cost <= turnEngine.secondsLeft;
  }

  function spend(turnEngine, cost) {
    turnEngine.secondsLeft = Math.max(0, Math.round((turnEngine.secondsLeft - cost) * 100) / 100); // costs have at most 2 decimals
  }

  /** Ends the character's turn regardless of leftover seconds (they are lost). */
  function endCharacterTurn(turnEngine) {
    turnEngine.phase = 'enemies';
    turnEngine.secondsLeft = TURN_BUDGET_SECONDS; // enemies get their own fresh budget
    turnEngine.hand1Struck = false;
  }

  /** A fresh turn for the character: full budget of seconds. */
  function startCharacterTurn(turnEngine) {
    turnEngine.phase = 'character';
    turnEngine.secondsLeft = TURN_BUDGET_SECONDS;
    turnEngine.hand1Struck = false;
  }

  /**
   * The character's turn goes on from what an exploration turn had left when a fight begins (time is continuous: the 6-second turn is
   * not restarted, design-doc §4). `seconds`: what is left of it.
   */
  function beginCombatTurn(turnEngine, seconds) {
    turnEngine.phase = 'character';
    turnEngine.secondsLeft = seconds;
    turnEngine.hand1Struck = false;
  }

  window.Game.TurnEngine = {
    TURN_BUDGET_SECONDS,
    createTurnEngine,
    canAfford,
    spend,
    endCharacterTurn,
    startCharacterTurn,
    beginCombatTurn,
  };
})();
