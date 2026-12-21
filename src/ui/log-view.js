/**
 * log-view.js
 *
 * The log of the HUD (design-doc §10 «Log»): `run.log` drawn top to bottom, the newest at the bottom. Two states:
 * - compact: the strip of the HUD, fixed, no scroll bar: the last lines, cut at the top;
 * - open: a tap on the strip lengthens it over the map, up to just under the header, scrolled to the bottom; the whole history scrolls.
 *   A tap on it, or anywhere else, closes it — and that tap does nothing else (the tab bar still works).
 * An entry is a line (one sentence) or an event (engine/event-log.js): the action, the calc in muted grey, each result on its own
 * line in the colour of its kind. A part in brackets is muted too ("(dodge chance 10%)"). Colours: style.css (.log-*).
 * Reads the run, never writes it. Depends on: rules-data.js (Rules.ui).
 */

window.Game = window.Game || {};

(function () {
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
  const esc = (t) => String(t).replace(/[&<>]/g, (c) => ESC[c]);

  /** A sentence as HTML: a full stop if it has none, and its brackets muted. */
  function sentence(text) {
    const t = /[.!?]$/.test(text) ? text : text + '.';
    return esc(t).replace(/\([^()]*\)/g, (m) => `<span class="log-paren">${m}</span>`);
  }

  function entryNode(entry) {
    const node = document.createElement('div');
    node.className = 'log-entry log-' + (entry.tone || 'info') + (entry.kind ? ' log-kind-' + entry.kind : '');
    node.dataset.id = entry.id;
    const lines = [`<div class="log-line log-act">${sentence(entry.text)}</div>`];
    if (entry.calc) lines.push(`<div class="log-line log-calc">${esc(entry.calc)}</div>`);
    (entry.results || []).forEach((r) => lines.push(`<div class="log-line log-res log-kind-${r.kind || 'plain'}">${sentence(r.text)}</div>`));
    node.innerHTML = lines.join('');
    return node;
  }

  /** What the strip shows changed: a new entry, or a result added to a recent event. */
  function signatureOf(run, count) {
    const recent = run.log.slice(-count);
    return run.seed + ':' + recent.map((e) => e.id + '.' + (e.results ? e.results.length + (e.calc ? 'c' : '') : '')).join(',');
  }

  /** Draws the log: the last `Rules.ui.logDomLines` entries in the strip, the whole history when it is open. */
  function sync(hud, run) {
    const el = hud.log;
    const open = el.classList.contains('open');
    const count = open ? run.log.length : window.Game.Rules.ui.logDomLines;
    const signature = (open ? 'open:' : '') + signatureOf(run, count);
    if (signature === hud.logSignature) return;
    hud.logSignature = signature;
    const atBottom = !open || el.scrollTop + el.clientHeight >= el.scrollHeight - 4; // (open and scrolled back: it stays where the player is reading)
    el.replaceChildren(...run.log.slice(-count).map(entryNode));
    if (atBottom) el.scrollTop = el.scrollHeight;
  }

  /** Lengthens the strip over the map (design-doc §10): its bottom stays, its top goes up to just under the header. */
  function open(hud, run) {
    const el = hud.log;
    if (isOpen(hud)) return;
    const row = el.parentElement;
    if (!el.classList.contains('open')) { // (still closing: it just goes up again from where it is)
      const rect = el.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      row.style.minHeight = rowRect.height + 'px'; // the row keeps its height: the map does not move
      const spacer = document.createElement('div'); // ...and its place between the HP and Mana bars
      spacer.className = 'log-spacer';
      el.before(spacer);
      el.style.left = (rect.left - rowRect.left) + 'px';
      el.style.width = rect.width + 'px';
      el.style.height = rect.height + 'px';
      el.classList.add('open');
    }
    el.classList.remove('closing');
    hud.logSignature = null;
    sync(hud, run);
    void el.offsetHeight; // (the compact height first, so the height is animated)
    const top = window.Game.Rules.ui.logOpenTopRem * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const bottom = row.getBoundingClientRect().bottom;
    el.style.height = Math.max(row.getBoundingClientRect().height, bottom - top) + 'px';
    el.scrollTop = el.scrollHeight;
  }

  /**
   * Back to the strip: it goes down (Rules.ui.logOpenMs), then takes its place in the row again. While it goes down it is already closed
   * for the taps (`closing`); a tap on it opens it again.
   */
  function close(hud, run) {
    const el = hud.log;
    if (!isOpen(hud)) return;
    const row = el.parentElement;
    el.classList.add('closing');
    el.style.height = row.getBoundingClientRect().height + 'px';
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      el.removeEventListener('transitionend', done);
      if (!el.classList.contains('closing')) return; // (opened again meanwhile)
      el.classList.remove('open', 'closing');
      ['left', 'width', 'height'].forEach((k) => { el.style[k] = ''; });
      row.style.minHeight = '';
      row.querySelectorAll('.log-spacer').forEach((n) => n.remove());
      hud.logSignature = null;
      sync(hud, run);
    };
    el.addEventListener('transitionend', done);
    setTimeout(done, window.Game.Rules.ui.logOpenMs + 50); // (no transition: reduced motion, a hidden page)
  }

  /** Open for the taps: lengthened, and not going down. */
  const isOpen = (hud) => hud.log.classList.contains('open') && !hud.log.classList.contains('closing');

  /**
   * The taps of the log: on the strip it opens or closes; open, a tap anywhere else closes it and is swallowed (the map does not act on
   * it), except on the tab bar. `getRun`: the run now.
   */
  function wire(hud, getRun) {
    hud.log.addEventListener('click', () => (isOpen(hud) ? close(hud, getRun()) : open(hud, getRun())));
    document.addEventListener('click', (event) => {
      if (!isOpen(hud) || hud.log.contains(event.target) || event.target.closest('#tab-bar')) {
        if (isOpen(hud) && event.target.closest('#tab-bar')) close(hud, getRun());
        return;
      }
      event.stopPropagation();
      event.preventDefault();
      close(hud, getRun());
    }, true);
  }

  window.Game.LogView = { sync, open, close, isOpen, wire };
})();
