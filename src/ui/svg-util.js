/**
 * svg-util.js
 *
 * Tiny SVG helpers shared by the renderer modules (renderer.js,
 * renderer-terrain.js, renderer-entities.js). Does NOT know the game: no
 * level, no entities. Depends on: nothing.
 */

window.Game = window.Game || {};

(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs || {}).forEach((k) => node.setAttribute(k, attrs[k]));
    return node;
  }

  /**
   * Facing/rotation (UI-only concern — no game rule reads this back):
   * every entity sprite is authored pointing "down" (positive Y) with
   * no rotation applied. To make it face an arbitrary pixel direction
   * we rotate by (target angle - 90deg), since atan2's 90deg is
   * already "straight down" in SVG's y-down coordinate system.
   *
   * Returns null when the two centers coincide (no defined direction) —
   * callers should leave any previous rotation as-is in that case.
   */
  function angleDegBetween(fromCenter, toCenter) {
    const dx = toCenter.x - fromCenter.x;
    const dy = toCenter.y - fromCenter.y;
    if (dx === 0 && dy === 0) return null;
    return Math.atan2(dy, dx) * (180 / Math.PI);
  }

  window.Game.Svg = { el, angleDegBetween };
})();
