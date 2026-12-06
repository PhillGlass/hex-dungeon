/**
 * stealth.js
 *
 * The HIDDEN status (design-doc §4, catalog C.1): whoever has it — the character after Hide, an enemy lying in wait — is seen by
 * nobody, aware of it or not. It ends when the hidden one attacks or uses an ability on another, moves, or is hurt; and when an enemy ends
 * up next to the hidden character (it bumps into it). Its first attack from hiding deals the maximum damage (combat-engine.rollWeapon).
 * What a hidden one does is the status's business, not the creature's: an enemy that loses it behaves like any other.
 *
 * Depends on: stats-engine, status-engine, hex-grid, event-log.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  function isHidden(entity) {
    return !!entity && G().Stats.hasFlag(entity, 'hidden');
  }

  /** `entity` is hidden no longer (`how`: what the log says, e.g. "ends"). Returns true if it was. */
  function reveal(run, entity, how) {
    if (!isHidden(entity)) return false;
    return G().StatusEngine.remove(run, entity, 'hidden', how);
  }

  /** An enemy (not hidden itself) next to the hidden character finds it. Returns true if it was found. */
  function bumpCheck(run) {
    const c = run.character;
    if (!isHidden(c)) return false;
    const finder = run.enemies.find((e) => e.alive && !isHidden(e) && G().HexGrid.distance(e.col, e.row, c.col, c.row) <= 1);
    if (!finder) return false;
    G().Events.log(run, `${finder.name} stumbles upon you!`, 'bad');
    return reveal(run, c, 'ends');
  }

  window.Game.Stealth = { isHidden, reveal, bumpCheck };
})();
