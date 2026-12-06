/**
 * renderer.js
 *
 * Draws the hex grid, entities and highlights into an SVG element.
 * Pure rendering: reads game state, never mutates it. Entities are PNG
 * sprites (assets/entities/, see the README.md there for the naming
 * convention), each with a 3-tier fallback: an 8-direction sprite
 * sheet, then a single image rotated continuously to face any angle,
 * then a plain vector shape (circle for the character, rectangle for
 * enemies) if no art is found at all.
 *
 * Responsiveness rule (explicit product requirement): the grid is
 * responsive HORIZONTALLY ONLY. The hex size is derived from the
 * viewport container's width so the fixed 5-column width always fills
 * the screen edge to edge. Vertically, the viewport simply takes up
 * ALL available height (handled by CSS: #viewport fills the screen,
 * HUD/header float on top of it — see index.html/style.css) — on a
 * very tall screen that can mean the whole level is visible with no
 * scrolling at all, on a normal screen it means camera panning (see
 * updateCamera below).
 *
 * Camera rule (explicit product requirement): there is no free/native
 * scrolling any more — #viewport is `overflow: hidden` (style.css) and
 * this module pans the SVG itself with a CSS transform, keeping the
 * character at a fixed screen position (at the vertical center of the map container) except
 * when that would reveal past the top/bottom of the explored content,
 * where it clamps instead. See updateCamera.
 *
 * Entity persistence rule (explicit product requirement): character and
 * enemy movement is smooth (CSS transition on .entity-sprite's
 * `transform`), which requires the SAME DOM node to survive from one
 * render() call to the next — a node that's destroyed and recreated
 * every frame has nothing to transition from. So, unlike the cells/
 * walls/loot layer (cheaply rebuilt from scratch every render, no
 * animation needed there), entity nodes are created once and reused;
 * see entityNodes/upsertEntity.
 */

window.Game = window.Game || {};

(function () {
  const el = window.Game.Svg.el;

  function createRenderer(containerElement, svgElement) {
    // fxCanvas is a plain <canvas> overlay, sibling of the SVG inside
    // the same container, painted on top of it in normal DOM order
    // (appended after). It's kept sized/panned identically to the SVG
    // (see layout()/updateCamera() below) so particle-system.js can
    // draw straight in HexGrid's "world" pixel space with zero extra
    // coordinate conversion. pointer-events is off so it never steals
    // clicks meant for the board underneath.
    const fxCanvas = document.createElement('canvas');
    fxCanvas.id = 'fx-canvas';
    fxCanvas.style.position = 'absolute';
    fxCanvas.style.top = '0';
    fxCanvas.style.left = '0';
    fxCanvas.style.pointerEvents = 'none';
    containerElement.appendChild(fxCanvas);

    const particleSystem = new window.Game.ParticleSystem();
    particleSystem.attach(fxCanvas.getContext('2d'));

    return {
      container: containerElement,
      svg: svgElement,
      fxCanvas,
      particleSystem,
      hexSize: window.Game.HexGrid.DEFAULT_HEX_SIZE,
      entityNodes: new Map(), // entity id -> persistent DOM refs, see upsertEntity
      staticReady: false,
    };
  }

  /**
   * Builds the SVG's permanent structure once (defs + the groups below,
   * in paint order):
   *   cells -> loot -> target rings -> stack (walls + entities, ordered by
   *   screen-Y) -> labels -> effects
   *
   * Cells/loot/rings get emptied and rebuilt every render() (cheap, no
   * animation needed); the stack group's wall paths are rebuilt too,
   * but its entity nodes are never destroyed — see upsertEntity. Paint
   * order inside the stack is DOM order (CSS z-index does not work on SVG
   * elements), sorted by screen-Y by orderStack after every render; an
   * entity node is only moved when its order relative to another entity
   * changes, and then its movement transition is restarted from where it
   * is on screen (moveEntityBefore).
   *
   * Target rings (design doc section 10 "Bersaglio nemico") sit above
   * every cell but below every wall/entity, so a ring is never itself
   * mistaken for something standing on the cell, and a wall or sprite
   * that legitimately overlaps the ringed cell still reads on top of it.
   *
   * Walls do NOT get an always-on-top layer of their own (an earlier
   * version of this file did that) — a wall is just another obstacle
   * with a screen position, and must yield to an entity sprite poking
   * into its row from a neighboring cell exactly like two entities
   * would yield to each other (design doc section 10 / roadmap D-36).
   * Effects paint last of all: combat feedback must never be hidden
   * behind anything.
   */
  function ensureStaticGroups(renderer) {
    if (renderer.staticReady) return;
    renderer.svg.appendChild(window.Game.RendererTerrain.buildDefs());
    renderer.cellsGroup = el('g', { class: 'cells' });
    renderer.lootGroup = el('g', { class: 'loot' });
    renderer.targetRingGroup = el('g', { class: 'target-rings' });
    renderer.stackGroup = el('g', { class: 'stack' }); // walls + entities, ordered by screen Y through DOM order (orderStack)
    renderer.highlightGroup = el('g', { class: 'highlights' }); // outline of reachable / previewed cells: above the stack, a standing picture would cover it
    renderer.labelGroup = el('g', { class: 'labels' }); // movement cost label: above walls and sprites
    renderer.effectsGroup = el('g', { class: 'effects' }); // combat FX (effects.js) — always on top
    renderer.svg.appendChild(renderer.cellsGroup);
    renderer.svg.appendChild(renderer.lootGroup);
    renderer.svg.appendChild(renderer.targetRingGroup);
    renderer.svg.appendChild(renderer.stackGroup);
    renderer.svg.appendChild(renderer.highlightGroup);
    renderer.svg.appendChild(renderer.labelGroup);
    renderer.svg.appendChild(renderer.effectsGroup);
    renderer.staticReady = true;
  }

  /**
   * Recomputes hex size from the container width, and sizes the SVG to the
   * FULL level height. Coordinates must not shift as more of the level
   * gets explored (row 0 is at the bottom, so a size that grew with the
   * explored rows would move everything already drawn); unexplored
   * cells are simply not drawn (fog).
   */
  function layout(renderer, level, fog) {
    const hex = window.Game.HexGrid;
    const containerWidth = renderer.container.clientWidth || 360;
    renderer.hexSize = hex.hexSizeForWidth(level.width, containerWidth);

    const exploredRows = Math.min(level.height, (fog.maxSeenRow === null ? 0 : fog.maxSeenRow) + 1);
    const exploredGrid = hex.gridPixelSize(level.width, level.height, renderer.hexSize);

    renderer.svg.setAttribute('width', exploredGrid.width);
    renderer.svg.setAttribute('height', exploredGrid.height);
    renderer.svg.setAttribute('viewBox', `0 0 ${exploredGrid.width} ${exploredGrid.height}`);
    renderer.exploredRows = exploredRows; // highest row that can have anything to draw, +1
    renderer.levelRows = level.height;

    // fxCanvas mirrors the SVG's box exactly (1:1, no devicePixelRatio
    // scaling — see particle-system.js). Guarded so an unchanged size
    // doesn't reset the canvas bitmap (and mid-flight particles' one
    // visible frame) on every single render() call for nothing.
    if (renderer.fxCanvas.width !== exploredGrid.width || renderer.fxCanvas.height !== exploredGrid.height) {
      renderer.fxCanvas.width = exploredGrid.width;
      renderer.fxCanvas.height = exploredGrid.height;
      renderer.fxCanvas.style.width = exploredGrid.width + 'px';
      renderer.fxCanvas.style.height = exploredGrid.height + 'px';
    }
  }

  /**
   * One frame: sizes the SVG, draws the visible rows (renderer-terrain.js),
   * places the entities (renderer-entities.js), then the movement-cost label
   * and the camera (renderer-camera.js).
   */
  function render(renderer, state) {
    const { level, fog, character } = state;
    ensureStaticGroups(renderer);
    layout(renderer, level, fog);

    // Only rows near the viewport are drawn (design-doc §2): the camera
    // position decides which ones, computed before drawing.
    const { firstRow, lastRow } = window.Game.RendererCamera.visibleRowRange(renderer, character, renderer.hexSize);
    const wallEntries = window.Game.RendererTerrain.drawTerrain(renderer, state, firstRow, lastRow);
    window.Game.RendererEntities.drawEntities(renderer, state, wallEntries);
    window.Game.RendererTerrain.drawPreviewLabel(renderer, state.preview);
    window.Game.RendererCamera.updateCamera(renderer, character, renderer.hexSize);
  }

  window.Game.Renderer = {
    createRenderer,
    render,
    // Narrow, read-only doors into this module's otherwise-private
    // per-entity DOM nodes and effects layer — used only by
    // ui/effects.js, which needs a place to attach transient combat
    // animations without duplicating this module's node bookkeeping.
    getEntityNode: (renderer, id) => renderer.entityNodes.get(id) || null,
    getEffectsLayer: (renderer) => renderer.effectsGroup,
    getParticleSystem: (renderer) => renderer.particleSystem,
  };
})();
