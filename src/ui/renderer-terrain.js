/**
 * renderer-terrain.js
 *
 * The static layer of the map: the shared SVG defs (wall pattern and shadow),
 * the cells and walls of the visible rows, loot markers, target rings and the
 * movement-cost label. Does NOT draw entities and does not move the camera.
 * Reads the game state, never mutates it. Depends on: ui/svg-util.js, ui/icons.js,
 * ui/cell-art.js, data/terrain-data.js, data/objects-data.js, engine/hex-grid.js, level/level-model.js,
 * level/fog-of-war.js.
 */

window.Game = window.Game || {};

(function () {
  const el = window.Game.Svg.el;

  /**
   * SVG defs shared by every wall cell: the diagonal stripe pattern
   * (same colors/width as the design system, 149° angle) and the drop
   * shadow filter. Built once (ensureStaticGroups), not per render.
   */
  function buildDefs() {
    const defs = el('defs', {});

    const pattern = el('pattern', {
      id: 'pat-wall-stripes', width: 8, height: 8,
      patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(149)',
    });
    pattern.appendChild(el('rect', { width: 8, height: 8, fill: '#4D4A45' }));
    pattern.appendChild(el('rect', { width: 4, height: 8, fill: '#726F69' }));
    defs.appendChild(pattern);

    const filter = el('filter', { id: 'wall-drop-shadow', x: '-50%', y: '-50%', width: '200%', height: '200%' });
    // The classic three-primitive drop-shadow recipe (blur the shape's
    // alpha, offset the blurred copy, merge it under the original) —
    // used instead of the shorthand feDropShadow because it's supported
    // in more places and, more importantly, is something I could
    // actually verify rendering correctly rather than assume.
    filter.appendChild(el('feGaussianBlur', { in: 'SourceAlpha', stdDeviation: 2, result: 'blur' }));
    filter.appendChild(el('feOffset', { in: 'blur', dx: 0, dy: 3, result: 'offsetBlur' }));
    filter.appendChild(el('feFlood', { 'flood-color': '#000000', 'flood-opacity': 0.6, result: 'shadowColor' }));
    filter.appendChild(el('feComposite', { in: 'shadowColor', in2: 'offsetBlur', operator: 'in', result: 'shadow' }));
    const merge = el('feMerge', {});
    merge.appendChild(el('feMergeNode', { in: 'shadow' }));
    merge.appendChild(el('feMergeNode', { in: 'SourceGraphic' }));
    filter.appendChild(merge);
    defs.appendChild(filter);

    // Hexagon in bounding-box units: crops a cell picture to the shape of the cell.
    const clip = el('clipPath', { id: 'clip-hex', clipPathUnits: 'objectBoundingBox' });
    clip.appendChild(el('path', { d: 'M0.5 0 L1 0.25 L1 0.75 L0.5 1 L0 0.75 L0 0.25 Z' }));
    defs.appendChild(clip);

    return defs;
  }

  /** The picture of a cell (design-doc §13), placed on the cell's hexagon and cropped to it. */
  function artImage(url, center, drawSize, visibility) {
    const w = Math.sqrt(3) * drawSize;
    const h = 2 * drawSize;
    const image = el('image', {
      href: url, x: center.x - w / 2, y: center.y - h / 2, width: w, height: h,
      preserveAspectRatio: 'xMidYMid slice', 'clip-path': 'url(#clip-hex)', class: 'cell-art',
    });
    if (visibility) image.setAttribute('class', 'cell-art hex-' + visibility); // dimmed cells fade like the others
    return image;
  }

  /**
   * A picture that STANDS on its cell (design-doc §2): the width of the hexagon, whatever height the picture has (by its own aspect
   * ratio), its bottom edge on the lowest point of the hexagon. It is not cropped. It takes no taps.
   */
  function standImage(url, center, drawSize, visibility) {
    const natural = window.Game.CellArt.sizeOf(url) || { w: 1, h: 1 };
    const w = Math.sqrt(3) * drawSize;
    const h = w * natural.h / natural.w;
    const image = el('image', { href: url, x: center.x - w / 2, y: center.y + drawSize - h, width: w, height: h, preserveAspectRatio: 'none', class: 'cell-art cell-stand' });
    if (visibility) image.setAttribute('class', 'cell-art cell-stand hex-' + visibility);
    return image;
  }

  /** The floor cell under a standing picture that is not itself a tappable cell (a wall): its picture or the plain floor. */
  function baseCell(d, visibility, floorArt, center, drawSize) {
    const group = el('g', { class: 'hex-base hex-' + visibility });
    if (floorArt) group.appendChild(artImage(floorArt, center, drawSize));
    const shape = el('path', { d, class: 'hex-base-shape' });
    if (floorArt) shape.style.fill = 'transparent';
    group.appendChild(shape);
    return group;
  }

  /**
   * The icon of the placeholder look, centred on the cell, in the icon colour of its type. It never takes taps
   * (the cell under it does). `visibility`: dimmed cells fade, icons included; stand-up cells fade through their group.
   */
  /** The mark of an effect on a cell: the cell tinted and outlined in its colour, its icon in the middle (dimmed), the turns left at the bottom right. */
  function cellEffectMark(data, turns, center, drawSize, d) {
    const group = el('g', { class: 'cell-effect', 'data-effect': data.id });
    const tint = el('path', { d, class: 'cell-effect-tint' });
    tint.style.fill = data.color; tint.style.stroke = data.color;
    group.appendChild(tint);
    const icon = placeholderIcon({ icon: data.icon, iconColor: data.color }, center, drawSize * 0.55);
    icon.setAttribute('class', 'cell-effect-icon');
    group.appendChild(icon);
    const label = el('text', { x: center.x + drawSize * 0.42, y: center.y + drawSize * 0.62, class: 'cell-effect-turns' });
    label.textContent = String(turns);
    group.appendChild(label);
    return group;
  }

  function placeholderIcon(look, center, drawSize, visibility) {
    const size = look.iconSize ? look.iconSize * 2 * drawSize : drawSize * 1.05; // `iconSize`: a share of the cell's height (pointy-top: 2 × size)
    const group = el('g', { class: 'cell-icon' + (visibility ? ' hex-' + visibility : '') });
    const icon = window.Game.iconSvgNested(look.icon, center.x - size / 2, center.y - size / 2, size);
    if (look.opacity !== undefined) icon.style.opacity = look.opacity; // on the icon, so the fading of a remembered cell (on the group) still adds to it
    const path = icon.querySelector('path');
    if (path && look.iconColor) path.style.fill = look.iconColor; // style, not attribute: accepts var(--token)
    group.appendChild(icon);
    return group;
  }

  /**
   * Rebuilds cells, loot markers and walls for rows firstRow..lastRow. Wall
   * paths go into stackGroup (they are Y-sorted together with the entities by
   * renderer-entities.js's orderStack); this returns them as { node, y }.
   * Every cell is drawn through the same chain (ui/cell-art.js): its picture if there is one, otherwise
   * its colour and icon from data/terrain-data.js.
   */
  function drawTerrain(renderer, state, firstRow, lastRow) {
    const { level, fog, character, loot, reachable, preview } = state;
    const aimKeys = state.aimKeys || null; // the guide cells of a cone being aimed (ui/aiming.js): marked and tappable, walls too
    const cellEffects = state.cellEffects || {};
    const hex = window.Game.HexGrid;
    const size = renderer.hexSize;       // pitch: distance between cell centers, drives spacing/responsiveness
    const drawSize = size * hex.HEX_DRAW_RATIO; // actual drawn size of a cell's own shape — smaller, leaves a visible gap
    renderer.cellsGroup.innerHTML = '';
    renderer.lootGroup.innerHTML = '';
    renderer.targetRingGroup.innerHTML = '';
    renderer.highlightGroup.innerHTML = '';
    // Keys of the cells of the previewed path (combat movement, design doc §10), if any.
    const previewKeys = preview ? new Set(preview.cells.map((c) => hex.key(c.col, c.row))) : null;
    // Only what this module put in stackGroup gets torn down here (walls, and the standing pictures of thickets, fog
    // and objects) — entity nodes in the same group are persistent (see upsertEntity) and must survive across renders
    // for their movement transition.
    Array.from(renderer.stackGroup.querySelectorAll(':scope > .hex-wall, :scope > .cell-stand')).forEach((n) => n.remove());
    const wallEntries = []; // { node, y } — inserted into stackGroup by orderStack, once entities are placed

    const theme = level.theme;
    const CellArt = window.Game.CellArt;
    const floorArt = CellArt.imageFor('floor', theme); // the cell under a standing picture
    for (let row = firstRow; row <= lastRow; row++) {
      for (let col = 0; col < level.width; col++) {
        const cell = window.Game.Level.getCell(level, col, row);
        if (!cell) continue;
        const visibility = window.Game.FogOfWar.stateOf(fog, col, row);
        if (visibility === 'hidden') continue; // never-seen cells stay blank

        const center = hex.hexToPixel(col, row, size, renderer.levelRows);
        const cellKey = hex.key(col, row);
        const isEntrance = !window.Game.MapSwitch.isSideMap(level) && level.entrance.col === col && level.entrance.row === row; // (a side map has its way back instead)
        const isExit = !!level.exit && level.exit.col === col && level.exit.row === row;
        // What kind of cell this is, for its look: a feature (stairs) wins over the terrain under it.
        const type = isEntrance ? 'entrance' : isExit ? 'exit' : cell.terrain;
        const look = window.Game.FeatureData[type] || window.Game.TerrainData[type] || {};
        const art = CellArt.imageFor(type, theme);
        const standing = !!art && look.art === 'stand'; // its picture stands on the floor cell instead of filling the cell
        const d = hex.roundedHexPath(center.x, center.y, drawSize);
        if (aimKeys && aimKeys.has(cellKey)) {
          const guide = el('path', { d, class: 'hex-highlight hl-aim' });
          guide.setAttribute('data-col', col); guide.setAttribute('data-row', row);
          renderer.highlightGroup.appendChild(guide);
        }

        // Cells that stand up (wall, pillar: impassable and block sight) go into the stack, Y-sorted with the
        // entities, so a sprite poking into their row is painted correctly (design doc section 10).
        if (!cell.walkable && cell.blocksLoS) {
          const wallObject = cell.object && !cell.object.hidden ? window.Game.Level.objectOf(cell) : null; // a passage found on it (design-doc §15)
          if (wallObject) {
            // a cell to tap, under the wall (which lets taps through): only when the character is next to it
            const near = hex.distance(character.col, character.row, col, row) === 1;
            const tap = el('path', { d, class: 'hex-cell hex-' + visibility + ' object-' + wallObject.id });
            tap.style.fill = 'transparent';
            if (near) { tap.setAttribute('data-col', col); tap.setAttribute('data-row', row); tap.setAttribute('data-interact', '1'); }
            renderer.cellsGroup.appendChild(tap);
          }
          const topOf = (g) => { // the icon on the top face of the wall: a standing picture's top is above the cell
            if (!wallObject) return;
            const natural = standing ? window.Game.CellArt.sizeOf(art) || { w: 1, h: 1 } : null;
            const pictureTop = standing ? drawSize - Math.sqrt(3) * drawSize * natural.h / natural.w : 0; // (as in standImage, from the centre)
            const lift = standing ? pictureTop + drawSize * 0.78 : 0;
            g.appendChild(placeholderIcon({ icon: wallObject.icon, iconColor: wallObject.iconColor }, { x: center.x, y: center.y + lift }, drawSize * 0.9));
          };
          if (standing) {
            // With a picture: the floor cell under it, and the picture itself standing in the stack (no shadow: the
            // transparency of the picture is the author's).
            renderer.cellsGroup.appendChild(baseCell(d, visibility, floorArt, center, drawSize));
            const group = el('g', { class: 'hex-wall terrain-' + type + ' hex-' + visibility });
            group.appendChild(standImage(art, center, drawSize));
            topOf(group);
            wallEntries.push({ node: group, y: center.y });
          } else {
            // Placeholder: a group with the shadowed shape, then the image (never a standing one here) or the icon on top.
            const group = el('g', { class: 'hex-wall terrain-' + type + ' hex-' + visibility });
            const shape = el('path', { d, filter: 'url(#wall-drop-shadow)' });
            if (look.pattern !== 'wall') shape.style.fill = look.fill || '#000'; // the wall keeps the stripes of the stylesheet
            else if (art) shape.style.fill = look.fill;
            group.appendChild(shape);
            if (art) group.appendChild(artImage(art, center, drawSize));
            else if (look.icon && !wallObject) group.appendChild(placeholderIcon(look, center, drawSize));
            topOf(group);
            wallEntries.push({ node: group, y: center.y });
          }
          continue;
        }

        // An object on the cell (fountain…): each state has its own picture; if it is missing, the icon of the object in the
        // colour of that state stands in for it, and takes the place of the icon of the terrain.
        const object = cell.object && cell.object.hidden ? null : window.Game.Level.objectOf(cell); // a trap not found yet leaves no trace
        const objectUsed = !!(object && cell.object.used);
        const objectArt = object && !object.npc ? CellArt.imageFor(objectUsed ? object.id + '-used' : object.id, theme) : null; // (a person of a shop is drawn with the creatures: renderer-entities.js)
        const objectStanding = !!objectArt && object.art === 'stand';
        const interactive = !!object && object.actions.length > 0 && hex.distance(character.col, character.row, col, row) === 1;

        const classes = ['hex-cell', 'hex-' + visibility, 'terrain-' + type];
        if (object) classes.push('object-' + object.id);
        const tappable = cell.walkable || interactive; // a chasm, or a fountain you are not next to, has no coordinates to tap
        const isCharacterCell = character.col === col && character.row === row;
        const highlightClasses = [];
        if (cell.walkable && reachable && reachable.has(cellKey) && !isCharacterCell) { classes.push('hex-reachable'); highlightClasses.push('hl-reachable'); }
        if (previewKeys && previewKeys.has(cellKey)) { classes.push('hex-path'); highlightClasses.push('hl-path'); if (preview.danger) highlightClasses.push('hl-danger'); }
        if (isEntrance) classes.push('hex-entrance');
        if (isExit) classes.push('hex-exit');

        // What is under the outline: the picture of the type if it fills the cell; for a standing picture the floor cell
        // (its picture, or plain); with no picture, the colour of the type.
        const groundArt = standing ? floorArt : art;
        if (groundArt) renderer.cellsGroup.appendChild(artImage(groundArt, center, drawSize, visibility));
        if (objectArt && !objectStanding) {
          const picture = artImage(objectArt, center, drawSize, visibility);
          if (object.opacity !== undefined) { const wrap = el('g', {}); wrap.style.opacity = object.opacity; wrap.appendChild(picture); renderer.cellsGroup.appendChild(wrap); } // (a found trap shows through)
          else renderer.cellsGroup.appendChild(picture);
        }
        const path = el('path', { d, class: classes.join(' ') });
        if (tappable) { path.setAttribute('data-col', col); path.setAttribute('data-row', row); }
        if (interactive) path.setAttribute('data-interact', '1');
        // Placeholder colour; with a picture the shape is left transparent but still takes the taps.
        if (groundArt) path.style.fill = 'transparent';
        else if (!standing && look.fill) path.style.fill = look.fill;
        renderer.cellsGroup.appendChild(path);
        const fx = visibility === 'visible' ? cellEffects[cellKey] : null; // an effect laid on the cell (burning ground, caltrops): tint, icon, turns left
        if (fx && window.Game.CellEffectsData[fx.effect]) renderer.cellsGroup.appendChild(cellEffectMark(window.Game.CellEffectsData[fx.effect], fx.turns, center, drawSize, d));
        if (object) {
          if (!objectArt && object.icon && !object.npc) {
            const color = objectUsed ? (object.usedIconColor || object.iconColor) : object.iconColor;
            const icon = objectUsed ? (object.usedIcon || object.icon) : object.icon;
            renderer.cellsGroup.appendChild(placeholderIcon({ icon, iconColor: color, iconSize: object.iconSize, opacity: object.opacity }, center, drawSize, visibility));
          }
        } else if (!art && look.icon) {
          renderer.cellsGroup.appendChild(placeholderIcon(look, center, drawSize, visibility));
        }

        // Standing pictures (thicket, fog, a fountain) go in the stack. Fog is drawn over the creatures of its cell and
        // of the cells behind it (`over`), the others under the creature of their own cell.
        if (standing) wallEntries.push({ node: standImage(art, center, drawSize, visibility), y: center.y, over: !!look.coversEntities });
        if (objectStanding) wallEntries.push({ node: standImage(objectArt, center, drawSize, visibility), y: center.y, over: false });

        // The outline of the cells that can be reached / are on the previewed path: above the stack, since a standing
        // picture would cover it. It takes no taps.
        if (highlightClasses.length > 0) renderer.highlightGroup.appendChild(el('path', { d, class: 'hex-highlight ' + highlightClasses.join(' ') }));

        const lootHere = loot && loot[cellKey] && !object; // (what lies in a chest has no marker: the chest is the sign)
        if (lootHere) {
          renderer.lootGroup.appendChild(lootMarker(center.x, center.y, drawSize));
        }
      }
    }
    return wallEntries;
  }

  /** Cost label above the previewed destination, over everything else in the map. */
  function drawPreviewLabel(renderer, preview) {
    renderer.labelGroup.innerHTML = '';
    if (!preview || preview.label === null) return; // (the preview of an area has no label)
    const hex = window.Game.HexGrid;
    const dest = hex.hexToPixel(preview.destination.col, preview.destination.row, renderer.hexSize, renderer.levelRows);
    const label = previewLabel(dest.x, dest.y, preview.label);
    if (preview.danger) label.classList.add('danger'); // the path crosses a known trap (design-doc §10)
    renderer.labelGroup.appendChild(label);
    fitPreviewLabel(label); // needs the label in the DOM to measure its text
  }

  /**
   * Badge centered on the destination cell (cx,cy) with the seconds a previewed
   * move would cost. Font, size and weight come from the CSS (.preview-label
   * text); fitPreviewLabel then sizes the pill around the text.
   */
  function previewLabel(cx, cy, text) {
    const group = el('g', { class: 'preview-label' });
    group.appendChild(el('rect', {}));
    const label = el('text', { x: cx, y: cy, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
    label.textContent = text;
    group.appendChild(label);
    return group;
  }

  /** Sizes the pill of a label already in the DOM to its text, with a little padding. */
  function fitPreviewLabel(group) {
    const text = group.querySelector('text');
    const rect = group.querySelector('rect');
    const box = text.getBBox();
    const fontSize = parseFloat(window.getComputedStyle(text).fontSize);
    const padX = fontSize * 0.6;
    const padY = fontSize * 0.3;
    const height = box.height + 2 * padY;
    rect.setAttribute('x', box.x - padX);
    rect.setAttribute('y', box.y - padY);
    rect.setAttribute('width', box.width + 2 * padX);
    rect.setAttribute('height', height);
    rect.setAttribute('rx', height / 2);
  }

  /**
   * "There is loot here": a small bag icon (GiSwapBag) in the lower right of the cell, entirely inside the hexagon.
   * It is only an indication: taps go to the cell under it (pointer-events: none in the stylesheet).
   */
  function lootMarker(cx, cy, size) {
    const s = size * 0.46;
    const group = el('g', { class: 'loot-marker' });
    group.appendChild(window.Game.iconSvgNested('GiSwapBag', cx + size * 0.36 - s / 2, cy + size * 0.38 - s / 2, s));
    return group;
  }

  /**
   * Dashed hex outline marking a currently-attackable enemy's cell
   * (design doc section 10 "Bersaglio nemico"). A flat, non-protruding
   * ground decoration — same coordinate/shape helper as a floor cell —
   * so it never needs Y-sorting against walls/entities: it always
   * belongs directly above the floor and below every sprite, which is
   * exactly targetRingGroup's fixed position in the paint order (see
   * ensureStaticGroups). Styling (dash pattern, pulse) lives in
   * style.css's .target-ring rule.
   */
  function targetRing(cx, cy, size) {
    return el('path', {
      d: window.Game.HexGrid.roundedHexPath(cx, cy, size),
      class: 'target-ring',
    });
  }

  window.Game.RendererTerrain = { buildDefs, drawTerrain, drawPreviewLabel, targetRing };
})();
