/**
 * event-log.js
 *
 * How engines tell the UI what happened (engine-spec §9): text lines go to
 * `run.log`, visual events to `run.fx`. Both live inside the run, so they are
 * plain serializable data; the UI reads them and never the other way round.
 *
 * - `run.log`: [{ id, text, tone }], oldest first, capped at Rules.logMaxLines.
 *   Tones: 'info' | 'combat' | 'good' | 'bad' | 'system' | 'loot'.
 * - `run.fx`: [{ id, type, ... }], emptied at the start of every new action
 *   (beginAction). `run.fxSeq` keeps ids increasing across those resets, so
 *   the UI can tell which events it has already played.
 *
 * Does NOT know about DOM, animations or timers. Depends on: rules-data.js.
 */

window.Game = window.Game || {};

(function () {
  /** Appends a log line. Ids increase by one, whatever was trimmed before. */
  function log(run, text, tone) {
    const last = run.log.length ? run.log[run.log.length - 1].id : 0;
    run.log.push({ id: last + 1, text, tone: tone || 'info' });
    while (run.log.length > window.Game.Rules.logMaxLines) run.log.shift();
  }

  /** Records a visual event (damage number, projectile, impact…) for the UI to play. */
  function fx(run, event) {
    run.fxSeq += 1;
    run.fx.push(Object.assign({ id: run.fxSeq }, event));
  }

  /**
   * A floating word over `at` (a creature, or `{ col, row }`): the one of `Rules.ui.floats[key]` (design-doc §10), or `label` in its place with
   * that key's colour.
   */
  function say(run, at, key, label) {
    const f = window.Game.Rules.ui.floats[key] || {};
    if (!at || at.col === undefined) return;
    fx(run, { type: 'float', col: at.col, row: at.row, label: label || f.label, color: f.color || null });
  }

  /** Call at the start of every player-visible action: drops the previous action's events. */
  function beginAction(run) {
    run.fx = [];
  }

  window.Game.Events = { log, fx, say, beginAction };
})();
