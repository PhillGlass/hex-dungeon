/**
 * event-log.js
 *
 * How engines tell the UI what happened (engine-spec §9): text lines go to
 * `run.log`, visual events to `run.fx`. Both live inside the run, so they are
 * plain serializable data; the UI reads them and never the other way round.
 *
 * - `run.log`: oldest first, capped at Rules.logMaxLines. Two kinds of entry (design-doc §10 «Log»):
 *     a line    { id, text, tone, kind? }  — a sentence ("You descend to Floor 2."); `kind`: a result written on its own (below)
 *     an event  { id, text, tone, calc?, results: [{ text, kind }] } — an action ("Orc attacks Hero with Axe"), how it was worked
 *               out (`calc`: "rolls 10 (1d10) +3 strength = 13 slashing, 4 absorbed") and what came of it, one result per line
 *               ("9 damage taken", "Hero is Bleeding"). Result kinds: 'damage' | 'heal' | 'dodge' | 'negative' | 'positive' |
 *               'none' (nothing came of it) | 'plain'. The engines say what a piece IS; the UI picks the colours.
 *   Tones: 'info' | 'combat' | 'good' | 'bad' | 'system' | 'loot'. The same rule for every creature: a tone or a kind never
 *   depends on who acts or who is hit.
 * - The open event (`run.logOpen`, its id): what came of an action that is written later (a status after the damage, the
 *   outcome of an opposed test) is added to it by `result`. A new event opens; `close` (a new action, the start of a turn)
 *   closes. With none open, a result is written as a line of its own.
 * - `run.fx`: [{ id, type, ... }], emptied at the start of every new action
 *   (beginAction). `run.fxSeq` keeps ids increasing across those resets, so
 *   the UI can tell which events it has already played.
 *
 * Does NOT know about DOM, animations or timers. Depends on: rules-data.js.
 */

window.Game = window.Game || {};

(function () {
  function push(run, entry) {
    const last = run.log.length ? run.log[run.log.length - 1].id : 0;
    entry.id = last + 1;
    run.log.push(entry);
    while (run.log.length > window.Game.Rules.logMaxLines) run.log.shift();
    return entry;
  }

  /** Appends a line. Ids increase by one, whatever was trimmed before. It does not close the open event. */
  function log(run, text, tone) {
    return push(run, { id: 0, text, tone: tone || 'info' });
  }

  /**
   * Appends an event and opens it. `o`: { calc, results: [{ text, kind }], tone }. Returns the entry (an engine may add to it
   * before it returns: `addCalc`, `result`).
   */
  function event(run, text, o) {
    const opts = o || {};
    const entry = { id: 0, text, tone: opts.tone || 'combat', results: (opts.results || []).slice() };
    if (opts.calc) entry.calc = opts.calc;
    push(run, entry);
    run.logOpen = entry.id;
    return entry;
  }

  /** The open event, if it is still in the log. */
  function openEvent(run) {
    if (!run.logOpen) return null;
    for (let i = run.log.length - 1; i >= 0; i -= 1) {
      if (run.log[i].id === run.logOpen) return run.log[i].results ? run.log[i] : null;
      if (run.log[i].id < run.logOpen) break;
    }
    return null;
  }

  /**
   * What came of the open event: added to it as a result. With none open, it is written as a line of its own that keeps its kind
   * (its colour). Returns true if it went to an event.
   */
  function result(run, text, kind) {
    const open = openEvent(run);
    if (open) { open.results.push({ text, kind: kind || 'plain' }); return true; }
    push(run, { id: 0, text, tone: 'combat', kind: kind || 'plain' });
    return false;
  }

  /** Closes the open event: what follows belongs to something else. */
  function close(run) {
    run.logOpen = null;
  }

  /** The whole entry as one sentence (a line's text; an event's action, calc and results), for tests and plain readers. */
  function textOf(entry) {
    if (!entry.results) return entry.text;
    return entry.text + (entry.calc ? ': ' + entry.calc : '') + entry.results.map((r) => ', ' + r.text).join('');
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

  /** Call at the start of every player-visible action: drops the previous action's events and closes the open log event. */
  function beginAction(run) {
    run.fx = [];
    close(run);
  }

  window.Game.Events = { log, event, openEvent, result, close, textOf, fx, say, beginAction };
})();
