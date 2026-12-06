/**
 * cell-art.js
 *
 * Which picture a kind of cell is drawn with (design-doc §13). The order of
 * priority, for a cell of type `type` on a floor of theme `theme`:
 *   1. the image of the theme   assets/cells/themes/{theme}/{type}.png
 *   2. a default image          assets/cells/{type}.png
 *   3. nothing                  the renderer then draws the placeholder: the
 *                               colour of the type plus, if it has one, its icon
 * `theme` is the type of dungeon (data/themes-data.js), not the floor number.
 * `type` is a terrain id or a feature id of data/terrain-data.js, or an object
 * of data/objects-data.js (`fountain`, and `fountain-used` for its consumed state). A missing
 * file is looked for once and remembered; while a better image is still being
 * looked for, the lower priorities are not shown (so a cell never flashes the
 * default before its specific image). Same idea as the entity sprites
 * (assets/entities/README.md): image first, placeholder if there is none.
 *
 * Knows nothing about the level or the game state. Browser only (loads
 * images). Depends on: nothing.
 */

window.Game = window.Game || {};

(function () {
  const status = {}; // url -> 'loading' | 'ok' | 'missing'
  const sizes = {};  // url -> { w, h }: natural size of a loaded picture (a standing picture is laid out by its aspect ratio)
  let onChange = null;
  let notifyScheduled = false;

  function notify() {
    if (notifyScheduled || !onChange) return;
    notifyScheduled = true;
    window.setTimeout(() => { notifyScheduled = false; if (onChange) onChange(); }, 0);
  }

  /** Looks for the file once; returns its current status. */
  function probe(url) {
    if (status[url]) return status[url];
    status[url] = 'loading';
    const img = new window.Image();
    img.onload = () => { status[url] = 'ok'; sizes[url] = { w: img.naturalWidth, h: img.naturalHeight }; notify(); };
    img.onerror = () => { status[url] = 'missing'; notify(); };
    img.src = url;
    return 'loading';
  }

  /** The urls to try, best first. */
  function candidates(type, theme) {
    return [`assets/cells/themes/${theme}/${type}.png`, `assets/cells/${type}.png`];
  }

  /** The url of the image to draw now, or null (draw the placeholder). */
  function imageFor(type, theme) {
    const urls = candidates(type, theme);
    for (let i = 0; i < urls.length; i++) {
      const s = probe(urls[i]);
      if (s === 'ok') return urls[i];
      if (s === 'loading') return null; // a better image may still arrive: do not fall to the next one yet
    }
    return null;
  }

  /** Natural size { w, h } of a loaded picture, or null. */
  function sizeOf(url) {
    return sizes[url] || null;
  }

  /** Height / width of the tallest picture loaded so far (0 if none): how far a standing picture can reach above its cell. */
  function tallestRatio() {
    return Object.keys(sizes).reduce((max, url) => Math.max(max, sizes[url].h / sizes[url].w), 0);
  }

  /** `fn` is called (once per burst) when an image finished loading or turned out to be missing, so the map can be redrawn. */
  function setOnChange(fn) { onChange = fn; }

  window.Game.CellArt = { imageFor, sizeOf, tallestRatio, setOnChange, candidates };
})();
