/**
 * icons.js
 *
 * Two icon families, both reached through the single `Game.iconSvg` /
 * `Game.iconSvgNested` entry points below — callers never need to know
 * which family a key belongs to:
 *
 *  1. `Game.IconPaths` (from data/icon-paths-data.js, loaded before this
 *     file): game-icons.net icons (CC BY 3.0), keyed `GiXxx`, one filled
 *     path each on a 512x512 viewBox. This is the primary family — every
 *     weapon/item/enemy `icon` field in the data files points here now
 *     (roadmap Fase 1A.3).
 *  2. `Game.Icons` below: the original hand-drawn stroke set. Kept as a
 *     fallback family and for backward compatibility (some UI calls a
 *     literal key like 'gold' or 'generic' directly) — not referenced by
 *     the data files anymore, but still valid to pass to `iconSvg`.
 *
 * A key found in neither family renders the 'generic' hand-drawn icon
 * and logs a console.warn — once per missing key, not once per call.
 *
 * Every hand-drawn icon is authored on a 24x24 grid, stroke-based, no
 * fill, so it themes with CSS `color` wherever it's used.
 */

window.Game = window.Game || {};

window.Game.Icons = {
  sword: '<path d="M6 18L17 7M17 7h-3.2M17 7v3.2M6 18l-1.5 1.5M9 15l-2-2M7.5 16.5l2-2" />'
    + '<circle cx="5.2" cy="18.8" r="1.1" fill="currentColor" stroke="none" />',

  bow: '<path d="M8 3.5c-3 3-3 13.5 0 17M8 4l11 8-11 8" />'
    + '<path d="M8 4l11 8-11 8" stroke-dasharray="1 2" />',

  shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" />',

  armor: '<path d="M8 4l4 2 4-2 3 3-2 2v9a2 2 0 01-2 2h-6a2 2 0 01-2-2v-9L5 7l3-3z" />'
    + '<path d="M12 6v13" />',

  potion: '<path d="M10 3h4M10.5 3v4.2L7 13.5c-1 1.8.3 4.5 3.5 4.5h3c3.2 0 4.5-2.7 3.5-4.5l-3.5-6.3V3" />'
    + '<path d="M8.8 13.5h6.4" />',

  ingredient: '<path d="M12 20c-4-1-6-4.5-6-8.5C6 7 9 4 12 4s6 3 6 7.5c0 4-2 7.5-6 8.5z" />'
    + '<path d="M12 20V9" />',

  gold: '<circle cx="12" cy="12" r="8" />'
    + '<path d="M9.3 14.2c.4.9 1.3 1.4 2.7 1.4 1.8 0 2.8-.8 2.8-1.9 0-1.3-1.2-1.6-2.8-1.9-1.6-.3-2.8-.7-2.8-1.9 0-1 1-1.8 2.6-1.8 1.3 0 2.2.5 2.6 1.3" />'
    + '<path d="M12 7.3v1.1M12 15.6v1.1" />',

  magic: '<path d="M12 3l2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6L12 3z" />',

  quest: '<path d="M6 3.5h9.5L19 7v13.5H6V3.5z" />'
    + '<path d="M15.5 3.5V7H19M9 11h6M9 14h6M9 17h4" />',

  generic: '<rect x="4.5" y="4.5" width="15" height="15" rx="2" />'
    + '<path d="M12 9.2v3.6M12 15.6v.1" />',
};

// Keys we've already warned about — a missing/renamed key shouldn't spam
// the console once per render, just once ever per session.
const warnedMissingKeys = new Set();

function warnOnceMissing(key) {
  if (warnedMissingKeys.has(key)) return;
  warnedMissingKeys.add(key);
  console.warn(`[icons] unknown icon key "${key}" — falling back to 'generic'`);
}

/**
 * True for a game-icons.net key (data/icon-paths-data.js), false for a
 * hand-drawn key (or anything unrecognized — callers fall back either
 * way, this only decides which renderer to use when the key IS known).
 */
function isGameIconKey(key) {
  return !!(window.Game.IconPaths && Object.prototype.hasOwnProperty.call(window.Game.IconPaths, key));
}

/**
 * Wraps an icon's paths into a ready-to-insert, standalone <svg> string
 * — for item rows, HUD chips, panel headers, anywhere an icon is its
 * own element. `size` is in px.
 *
 * `options` (all optional):
 *  - `color`: fill color for a game-icons key (default 'currentColor');
 *    ignored for hand-drawn keys, which are always stroked in
 *    currentColor so they theme with CSS `color` on their container.
 *  - `strokeWidth`: hand-drawn keys only, in the icon's own 24-unit grid
 *    (looks best around 1.5-2). Ignored for game-icons keys (no stroke).
 *
 * For backward compatibility, a bare number as the third argument is
 * treated as `strokeWidth` (the original two-argument call shape).
 */
window.Game.iconSvg = function iconSvg(key, size, options) {
  const opts = typeof options === 'number' ? { strokeWidth: options } : (options || {});
  const s = size || 20;

  if (isGameIconKey(key)) {
    const d = window.Game.IconPaths[key];
    const color = opts.color || 'currentColor';
    return `<svg viewBox="0 0 512 512" width="${s}" height="${s}"><path fill="${color}" d="${d}" /></svg>`;
  }

  if (window.Game.Icons[key]) {
    const sw = opts.strokeWidth || 1.6;
    return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" `
      + `stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${window.Game.Icons[key]}</svg>`;
  }

  warnOnceMissing(key);
  const sw = opts.strokeWidth || 1.6;
  return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" `
    + `stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${window.Game.Icons.generic}</svg>`;
};

/**
 * Builds a nested <svg> element (an actual DOM node, via createElementNS
 * — NOT a string, since this is meant to be appended directly inside an
 * existing map <svg>) for drawing an icon at a specific position on the
 * hex map — terrain, tokens, map features (roadmap Fase 1A.2/1B). Not
 * wired into the renderer yet (that's Fase 1B.1's entity token work);
 * this is the API those call sites will use once they exist.
 *
 * `x`/`y`: top-left of the icon's box, in the parent <svg>'s coordinate
 * system. `size`: width and height of that box, in px/units.
 * `color`: fill color for a game-icons key (default 'currentColor');
 * ignored for hand-drawn keys (always currentColor, stroked).
 * `opacity`: optional, default 1.
 */
window.Game.iconSvgNested = function iconSvgNested(key, x, y, size, color, opacity) {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const nested = document.createElementNS(SVG_NS, 'svg');
  nested.setAttribute('x', x);
  nested.setAttribute('y', y);
  nested.setAttribute('width', size);
  nested.setAttribute('height', size);
  if (opacity !== undefined && opacity !== null) nested.setAttribute('opacity', opacity);

  if (isGameIconKey(key)) {
    nested.setAttribute('viewBox', '0 0 512 512');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('fill', color || 'currentColor');
    path.setAttribute('d', window.Game.IconPaths[key]);
    nested.appendChild(path);
    return nested;
  }

  const handDrawnKey = window.Game.Icons[key] ? key : (warnOnceMissing(key), 'generic');
  nested.setAttribute('viewBox', '0 0 24 24');
  nested.setAttribute('fill', 'none');
  nested.setAttribute('stroke', 'currentColor');
  nested.setAttribute('stroke-width', '1.6');
  nested.setAttribute('stroke-linecap', 'round');
  nested.setAttribute('stroke-linejoin', 'round');
  nested.innerHTML = window.Game.Icons[handDrawnKey];
  return nested;
};
