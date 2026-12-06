/**
 * renderer-camera.js
 *
 * The camera of the map: where the character is anchored on screen, which
 * rows are close enough to the viewport to be drawn (culling, design-doc §2)
 * and the transform that pans the SVG. Does NOT draw anything and does not
 * read the game rules. Depends on: engine/hex-grid.js, data/rules-data.js.
 */

window.Game = window.Game || {};

(function () {
  // The character sits at the vertical center of the map container
  // (product spec: 50% of the map).
  const CHARACTER_ANCHOR_RATIO = 0.5;

  /**
   * Pans the SVG with a CSS transform so the character stays anchored
   * at CHARACTER_ANCHOR_RATIO down the viewport — except near the
   * ends of the level (entrance at the bottom, exit at the top), where
   * panning further would reveal past the edge, so it clamps instead
   * (the top wall row ends flush with the top of the map container,
   * the entrance row with the bottom). No native scrolling is
   * involved any more (#viewport is `overflow: hidden`, style.css) —
   * this transform is the only thing moving the grid.
   */
  function computeCameraY(renderer, character, size) {
    const hex = window.Game.HexGrid;
    const center = hex.hexToPixel(character.col, character.row, size, renderer.levelRows);
    const viewportHeight = renderer.container.clientHeight || 0;
    const contentHeight = parseFloat(renderer.svg.getAttribute('height')) || 0;

    const desired = center.y - viewportHeight * CHARACTER_ANCHOR_RATIO;
    const maxCameraY = Math.max(0, contentHeight - viewportHeight);
    return Math.max(0, Math.min(maxCameraY, desired));
  }

  /**
   * Inclusive range of rows to draw: those that intersect the viewport at
   * the camera's target position, plus a margin of Rules.ui.cullMarginRows
   * on each side (covers the camera's own transition). An unlaid-out
   * container (height 0) draws every explored row.
   */
  function visibleRowRange(renderer, character, size) {
    const lastExplored = renderer.exploredRows - 1;
    const viewportHeight = renderer.container.clientHeight || 0;
    if (viewportHeight <= 0) return { firstRow: 0, lastRow: lastExplored };

    // A standing picture reaches up from its cell: rows below the viewport can still show their top, so the bottom margin
    // also covers the tallest picture loaded (its height in rows).
    const margin = window.Game.Rules.ui.cullMarginRows;
    const hexWidth = Math.sqrt(3) * size * window.Game.HexGrid.HEX_DRAW_RATIO;
    const reachRows = Math.ceil(window.Game.CellArt.tallestRatio() * hexWidth / (size * 1.5));
    const cameraY = computeCameraY(renderer, character, size);
    const rowPitch = size * 1.5;
    const rowOfY = (y) => renderer.levelRows - 1 - (y - size) / rowPitch; // inverse of HexGrid.hexToPixel's y
    return {
      firstRow: Math.max(0, Math.floor(rowOfY(cameraY + viewportHeight)) - Math.max(margin, reachRows)),
      lastRow: Math.min(lastExplored, Math.ceil(rowOfY(cameraY)) + margin),
    };
  }

  function updateCamera(renderer, character, size) {
    const cameraY = computeCameraY(renderer, character, size);

    renderer.svg.style.transform = `translateY(${-cameraY}px)`;
    renderer.fxCanvas.style.transform = renderer.svg.style.transform; // keeps particle world-coordinates aligned with the board, see createRenderer
  }

  window.Game.RendererCamera = { computeCameraY, visibleRowRange, updateCamera };
})();
