/**
 * renderer-entities.js
 *
 * Entities on the map: persistent DOM nodes (so movement can transition),
 * the 3-tier sprite (8-direction sheet, rotated single image, the creature's icon),
 * facing, HP bar, and the paint order of walls and entities (orderStack).
 * Does NOT draw cells or walls (renderer-terrain.js) and does not move the
 * camera. Reads the game state, never mutates it. Depends on: ui/svg-util.js,
 * ui/renderer-terrain.js (target rings), level/fog-of-war.js, engine/hex-grid.js.
 */

window.Game = window.Game || {};

(function () {
  const el = window.Game.Svg.el;
  const angleDegBetween = window.Game.Svg.angleDegBetween;

  const SPRITE_DEFAULT_FACING_DEG = 90; // artwork's authored orientation = pointing down
  // Facing of an entity that has no direction yet (a character that has not
  // picked a target since the run started): pointing up, i.e. toward the
  // exit, which is at the top of the screen (design doc §2).
  const SPRITE_IDLE_FACING_DEG = -90;

  function rotationForFacing(facingDeg) {
    return facingDeg - SPRITE_DEFAULT_FACING_DEG;
  }

  /**
   * Places every live, currently visible enemy and the character (creating or
   * updating their persistent nodes), removes the nodes of what is gone, and
   * finally orders walls and entities by screen Y.
   */
  function drawEntities(renderer, state, wallEntries) {
    const { fog, character, enemies, attackableEnemyIds, characterFacing } = state;
    const hex = window.Game.HexGrid;
    const size = renderer.hexSize;
    const drawSize = size * hex.HEX_DRAW_RATIO;
    // Entities: persistent nodes, positioned via CSS transform (see
    // upsertEntity) so movement between cells can transition smoothly
    // instead of snapping. Hidden outside current LoS, and never share
    // a cell with anything else (design constraint unchanged). Paint
    // order relative to walls/other entities is settled by orderStack
    // at the end of render().
    const seenIds = new Set();
    const characterCenter = hex.hexToPixel(character.col, character.row, size, renderer.levelRows);
    enemies.forEach((enemy) => {
      if (!enemy.alive) return;
      const visibility = window.Game.FogOfWar.stateOf(fog, enemy.col, enemy.row);
      if (visibility !== 'visible' || window.Game.Stealth.isHidden(enemy)) return; // one lying hidden is not drawn at all

      const center = hex.hexToPixel(enemy.col, enemy.row, size, renderer.levelRows);
      const isAttackable = attackableEnemyIds && attackableEnemyIds.has(enemy.id);
      if (isAttackable) {
        renderer.targetRingGroup.appendChild(window.Game.RendererTerrain.targetRing(center.x, center.y, drawSize));
      }
      const shots = state.aimCounts && state.aimCounts[enemy.id]; // a volley being aimed: the shots given to this enemy (ui/aiming.js)
      if (shots) renderer.targetRingGroup.appendChild(shotCount(center, drawSize, shots));
      seenIds.add(enemy.id);
      upsertEntity(renderer, enemy.id, {
        center, drawSize, scale: enemy.spriteScale || 1,
        imageId: withStatusPictures([enemy.typeId], enemy.statuses), ...iconOf(window.Game.EnemiesData[enemy.typeId]),
        dataAttr: { 'data-enemy-id': enemy.id },
        hp: enemy.hp, hpMax: window.Game.Stats.maxHp(enemy), statuses: enemy.statuses,
        // Enemies always face the character's current cell — recomputed
        // fresh every render (product rule: "always", not "on select").
        facingDeg: angleDegBetween(center, characterCenter),
      });
    });

    // The character's allies (summons, the companion): drawn like the enemies, with a green bar. In combat they face the nearest enemy that is drawn
    // (one lying hidden or out of sight does not turn them: it would give it away); outside it, like the character, the way of their last step.
    (state.allies || []).forEach((ally) => {
      if (!ally.alive || window.Game.FogOfWar.stateOf(fog, ally.col, ally.row) !== 'visible') return;
      const center = hex.hexToPixel(ally.col, ally.row, size, renderer.levelRows);
      seenIds.add(ally.id);
      const known = renderer.entityNodes.get(ally.id);
      const facingDeg = state.inCombat ? allyFacingInCombat(ally, center) : stepFacing(known, ally, center);
      upsertEntity(renderer, ally.id, {
        center, drawSize, scale: ally.spriteScale || 1,
        imageId: withStatusPictures([ally.typeId], ally.statuses), ...iconOf(window.Game.EnemiesData[ally.typeId]),
        dataAttr: { 'data-ally-id': ally.id },
        hp: ally.hp, hpMax: window.Game.Stats.maxHp(ally), statuses: ally.statuses,
        facingDeg,
      });
      const node = renderer.entityNodes && renderer.entityNodes.get ? renderer.entityNodes.get(ally.id) : null;
      if (node && node.group) node.group.classList.add('is-ally');
      if (node) node.cell = { col: ally.col, row: ally.row }; // (where it stood at this render: the start of its next step)
    });

    /** In combat: toward the nearest enemy that is drawn (alive, in sight, not hidden); with none, the facing it had. */
    function allyFacingInCombat(ally, center) {
      const HexGrid = window.Game.HexGrid;
      const foe = enemies
        .filter((e) => e.alive && window.Game.FogOfWar.stateOf(fog, e.col, e.row) === 'visible' && !window.Game.Stealth.isHidden(e))
        .sort((a, b) => HexGrid.distance(ally.col, ally.row, a.col, a.row) - HexGrid.distance(ally.col, ally.row, b.col, b.row))[0];
      return foe ? angleDegBetween(center, hex.hexToPixel(foe.col, foe.row, size, renderer.levelRows)) : null;
    }

    /** Outside combat: the way of the step from the cell of the last render to this one; standing still (or put down elsewhere), the facing it had. */
    function stepFacing(node, ally, center) {
      const from = node && node.cell;
      if (!from || (from.col === ally.col && from.row === ally.row)) return null;
      if (window.Game.HexGrid.distance(from.col, from.row, ally.col, ally.row) > 2) return null; // not a step: a new floor, a side map
      return angleDegBetween(hex.hexToPixel(from.col, from.row, size, renderer.levelRows), center);
    }

    // The people of the shops (design-doc §5 «Negozi»): objects of their cell, drawn like creatures and always facing the character; their pictures
    // `npc-[id]-[theme]`, then `npc-[id]`, then their icon, upright. Static: drawn wherever the cell has been seen. Taps go through to the cell.
    const level = state.level;
    Object.keys(level.cells).forEach((key) => {
      const obj = level.cells[key].object;
      const data = obj && window.Game.ObjectData[obj.id];
      if (!data || !data.npc) return;
      const [col, row] = key.split(',').map(Number);
      if (window.Game.FogOfWar.stateOf(fog, col, row) === 'hidden') return;
      const center = hex.hexToPixel(col, row, size, renderer.levelRows);
      const id = 'npc:' + key;
      seenIds.add(id);
      upsertEntity(renderer, id, {
        center, drawSize, scale: 1,
        // (the prisoner, roadmap Fase 12: its creature's pictures and icon, as that creature is drawn)
        imageId: data.prisoner ? withStatusPictures([obj.typeId], []) : npcImageChain(data.id, level.theme),
        ...iconOf(data.prisoner ? window.Game.EnemiesData[obj.typeId] : data), upright: !data.prisoner,
        dataAttr: {},
        hp: 1, hpMax: 1, statuses: [],
        facingDeg: angleDegBetween(center, characterCenter),
      });
      const node = renderer.entityNodes.get(id);
      if (node) node.group.classList.add('is-npc');
    });

    // Character
    {
      const center = characterCenter;
      seenIds.add('character');
      // Character facing is NOT recomputed live from current position:
      // it's a snapshot {from, to} taken once, at the moment a move or
      // attack target was selected (see main.js), so it stays fixed for
      // the whole move (and after arrival) instead of drifting to 0 as
      // the character approaches/reaches its own target cell.
      let facingDeg = SPRITE_IDLE_FACING_DEG;
      if (characterFacing) {
        const fromCenter = hex.hexToPixel(characterFacing.fromCol, characterFacing.fromRow, size, renderer.levelRows);
        const toCenter = hex.hexToPixel(characterFacing.toCol, characterFacing.toRow, size, renderer.levelRows);
        facingDeg = angleDegBetween(fromCenter, toCenter);
      }
      upsertEntity(renderer, 'character', {
        center, drawSize, scale: 1,
        imageId: withStatusPictures(characterImageChain(character), character.statuses),
        icon: window.Game.Rules.playerIcon, iconColor: 'var(--color-accent)',
        dataAttr: { 'data-character': 'true' },
        hidden: window.Game.Stealth.isHidden(character), // drawn half transparent (design-doc §10)
        hp: character.hp, hpMax: window.Game.Stats.maxHp(character), statuses: character.statuses,
        facingDeg,
      });
    }

    // Drop nodes for anything no longer alive/visible (dead enemy, or
    // one that walked out of sight) — everything still present just
    // got repositioned above, nothing here needs rebuilding.
    renderer.entityNodes.forEach((node, id) => {
      if (seenIds.has(id)) return;
      node.group.remove();
      renderer.entityNodes.delete(id);
    });

    orderStack(renderer, wallEntries);
  }

  /**
   * Paint order of everything in stackGroup (walls and entities): the lower
   * a thing is on screen (larger Y), the later it is in the DOM, so it is
   * painted on top. Browsers do NOT honor CSS z-index on SVG elements, so
   * DOM order is the only lever (engine-spec §10).
   *
   * Walls were just rebuilt, so they are simply inserted at their sorted
   * place. Entity nodes are persistent and only moved when their relative
   * order actually changed (e.g. one crosses a row below another); moving
   * a node cancels its running transform transition, so moveEntityBefore
   * restarts it from the on-screen position.
   */
  function orderStack(renderer, wallEntries) {
    const stack = renderer.stackGroup;
    const items = wallEntries.map((w) => ({ node: w.node, y: w.y, entity: null, over: !!w.over }));
    renderer.entityNodes.forEach((entity) => items.push({ node: entity.group, y: entity.y, entity }));
    // Equal Y: what stands under the creatures first (walls, pillars, thickets), then the creatures, then what covers them (fog).
    // Array.sort is stable.
    const rank = (item) => (item.entity ? 1 : item.over ? 2 : 0);
    items.sort((a, b) => (a.y - b.y) || (rank(a) - rank(b)));

    // At this point the DOM holds only the (old-ordered) entity nodes.
    let ref = stack.firstChild;
    items.forEach((item) => {
      if (!item.entity) {
        stack.insertBefore(item.node, ref);
      } else if (item.node === ref) {
        ref = ref.nextSibling;
      } else {
        moveEntityBefore(stack, item.entity, ref);
      }
    });
  }

  /** Re-inserts an entity node before `ref` without visibly interrupting its movement transition. */
  function moveEntityBefore(stack, entity, ref) {
    const group = entity.group;
    const inFlight = window.getComputedStyle(group).transform; // mid-transition position
    const target = group.style.transform;
    stack.insertBefore(group, ref);
    if (!inFlight || inFlight === 'none' || inFlight === target) return;
    group.style.transition = 'none';
    group.style.transform = inFlight;
    void group.getBoundingClientRect(); // commit the start position
    group.style.transition = '';
    group.style.transform = target;
  }

  const SPRITE_SCALE = 1.9; // sprite drawn bigger than the hex on purpose — inside the cell, never clipped by it
  const missingSpriteIds = new Set(); // image ids that failed to load once — skip straight to the next tier from then on

  /** The pictures of one of the people of the shops (design-doc §5): of the theme of the floor, then the generic one. */
  const npcImageChain = (id, theme) => (theme ? ['npc-' + id + '-' + theme] : []).concat(['npc-' + id]);

  /**
   * The pictures to try for the character, in order (design-doc §5, "Sprite del personaggio"): the picture named by the item's `sprite` if it sets one
   * (to share another item's art), then the picture of the item itself (`char-[id]`: a file in the folder is enough), then that of its category
   * (`equipType`: light_armor, heavy_armor, robe, unarmored), then the default one, and last the icon. With nothing on the body the category is
   * `unarmored`. For the Dark Robes: char-dark_robes-sprite.png, char-dark_robes.png, char-robe-sprite.png, char-robe.png, character-sprite.png,
   * character.png, the icon.
   */
  function characterImageChain(character) {
    const body = character.equipment.body1;
    const ids = [];
    if (!body) ids.push('char-unarmored');
    else {
      if (body.sprite) ids.push('char-' + body.sprite);
      ids.push('char-' + body.id);
      if (body.equipType) ids.push('char-' + body.equipType);
    }
    ids.push('character');
    return ids.filter((id, i) => ids.indexOf(id) === i); // the Light Armor's id is also its category: tried once
  }

  /**
   * The pictures of a creature in a status (design-doc §5, «Sprite»): for each status it has, the last one taken first, `[id]-[status]` (tried as
   * `[id]-[status]-sprite.png`, the 8-direction sheet, then `[id]-[status].png`), for each id of its usual chain; then the usual chain. The first
   * picture that exists wins: the last status that HAS a picture, or else the usual one. No list of statuses: a file in the folder is enough.
   */
  const statusPictureIds = new Set(); // the ids `[id]-[status]`: their single picture stays as drawn, never rotated
  function withStatusPictures(ids, statuses) {
    const chain = [];
    (statuses || []).slice().reverse().forEach((s) => ids.forEach((id) => { chain.push(`${id}-${s.id}`); statusPictureIds.add(`${id}-${s.id}`); }));
    return chain.concat(ids);
  }

  // A sheet's frame is drawn at a fixed pixel density (assets/entities/README.md): SHEET_FRAME_REFERENCE_PX pixels of the file are the side of the
  // normal square (spriteSize). A wider frame spills out of the cell on both sides, a taller one rises above it. The frame size in pixels is read
  // from the file once; until then (or if unreadable) the frame is taken as one reference square.
  const SHEET_FRAME_REFERENCE_PX = 400;
  const frameSizePx = new Map(); // sheet url -> { w, h } of one frame, in pixels

  /** The frame of a sheet on screen: as wide and as tall as the file says (at the reference density), centred on the cell, the bottom where the square's bottom was. */
  function placeSheet(node, spriteSize) {
    const px = node.sheetUrl && frameSizePx.get(node.sheetUrl);
    const w = px ? spriteSize * px.w / SHEET_FRAME_REFERENCE_PX : spriteSize;
    const h = px ? spriteSize * px.h / SHEET_FRAME_REFERENCE_PX : spriteSize;
    const top = spriteSize / 2 - h;
    node.frameTop = top;
    node.frameWidth = w;
    if (node.frameImage) {
      node.frameImage.setAttribute('y', String(top)); node.frameImage.setAttribute('height', String(h));
      node.frameImage.setAttribute('width', String(w * SPRITE_SHEET_FRAME_COUNT));
      showFrame(node, node.frameIndex === undefined ? DEFAULT_SPRITE_FRAME_INDEX : node.frameIndex);
    }
    if (node.frameClip) {
      node.frameClip.setAttribute('x', String(-w / 2)); node.frameClip.setAttribute('width', String(w));
      node.frameClip.setAttribute('y', String(top)); node.frameClip.setAttribute('height', String(h));
    }
  }

  /** Shifts a sheet so that frame `index` sits in the clip window, centred on the cell. */
  function showFrame(node, index) {
    node.frameIndex = index;
    if (!node.frameImage) return;
    const w = node.frameWidth || node.spriteSize;
    node.frameImage.setAttribute('x', String(-w / 2 - index * w));
  }

  function spriteUrl(imageId) {
    return `assets/entities/${imageId}.png`;
  }

  /**
   * 8-direction sprite sheets (assets/entities/{imageId}-sprite.png,
   * see the README.md there): one square frame per compass direction,
   * laid out left-to-right in this fixed clockwise order, no padding
   * between frames. The correct frame is picked by facing angle — no
   * CSS rotation, unlike the single-image fallback below, since each
   * frame is already pre-drawn facing that way.
   */
  const SPRITE_SHEET_FRAME_COUNT = 8;
  const SPRITE_SHEET_DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

  // angleDegBetween/facingDeg uses atan2 in SVG's y-down space, where
  // 0°=East, 90°=South, 180°=West, 270°(or -90°)=North — this table is
  // that same clockwise order, so index i corresponds to i*45°.
  const ATAN2_COMPASS_ORDER = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];

  function frameIndexForFacing(facingDeg) {
    const normalized = ((facingDeg % 360) + 360) % 360;
    const sector = Math.round(normalized / 45) % SPRITE_SHEET_FRAME_COUNT;
    return SPRITE_SHEET_DIRECTIONS.indexOf(ATAN2_COMPASS_ORDER[sector]);
  }

  const DEFAULT_SPRITE_FRAME_INDEX = SPRITE_SHEET_DIRECTIONS.indexOf('N'); // idle pose: pointing up, same as the single-image fallback rotated to SPRITE_IDLE_FACING_DEG

  function spriteSheetUrl(imageId) {
    return `assets/entities/${imageId}-sprite.png`;
  }

  const missingSpriteSheetIds = new Set(); // image ids confirmed to have no -sprite.png — skip straight to the single-image tier

  /**
   * Creates (first call for this id) or updates (every call after) one
   * entity's persistent on-board node: a <g class="entity-sprite"> that
   * is positioned via the CSS `transform` property (not the SVG
   * `transform` attribute — only the CSS property is what style.css's
   * `transition: transform 170ms ease-out` on .entity-sprite actually
   * animates) so repeated calls as the entity walks read as one fluid
   * motion rather than a snap. Everything drawn inside it is drawn at
   * local origin (0,0) for exactly this reason — the group's transform
   * is the only thing that ever changes position.
   *
   * The sprite is bigger than the hex on purpose (SPRITE_SCALE) so it
   * visually sits "inside" the cell without being cropped by its edges.
   * `scale` multiplies that further, for a bigger creature
   * (entity.spriteScale, see assets/entities/README.md).
   *
   * Falls back to the entity's icon (design-doc §13) if no PNG of its
   * chain loads — checked once per image id and cached, so a missing
   * file doesn't retry on every re-render.
   */
  /** «×N» in a small accent circle at the top right of an enemy's cell: the shots of a volley given to it. */
  function shotCount(center, drawSize, n) {
    const el = window.Game.Svg.el;
    const g = el('g', { class: 'shot-count' });
    const x = center.x + drawSize * 0.62, y = center.y - drawSize * 0.62, r = drawSize * 0.28;
    g.appendChild(el('circle', { cx: x, cy: y, r }));
    const t = el('text', { x, y: y + r * 0.38 });
    t.textContent = '\u00D7' + n;
    g.appendChild(t);
    return g;
  }

  function upsertEntity(renderer, id, opts) {
    const { center, drawSize, scale, imageId, dataAttr, hp, hpMax, facingDeg, statuses } = opts;
    const spriteSize = drawSize * SPRITE_SCALE * scale;

    let node = renderer.entityNodes.get(id);
    if (!node) {
      const group = el('g', { class: 'entity-sprite' }); // CSS transition lives on this class, style.css
      // `bump` carries the brief attack-lunge / hit-recoil nudge
      // (effects.js, via Renderer.getEntityNode) as its own short-lived
      // Web Animations API animation — kept OUT of `group`'s own
      // transform because render() overwrites that every call (it's
      // always exactly the entity's board position); nesting the bump
      // one level in means a mid-animation re-render can't clobber it.
      const bump = el('g', { class: 'entity-sprite-bump' });
      // `visual` carries the rotation (see below). Its transform-origin
      // is pinned to the group's local (0,0) — the entity's own center,
      // since the image/fallback shape is always drawn centered there
      // (see spriteSize math) — so it always spins in place regardless
      // of the SVG default transform-box behavior. No CSS `transition`
      // is defined for this class/property: unlike position (.entity-
      // sprite's transform), rotation must snap instantly.
      const visual = el('g', { class: 'entity-sprite-visual' });
      visual.style.transformOrigin = '0px 0px';
      const hpBg = el('rect', { class: 'hp-bar-bg' });
      const hpFill = el('rect', { class: 'hp-bar-fill' });
      bump.appendChild(visual);
      group.appendChild(bump);
      group.appendChild(hpBg);
      group.appendChild(hpFill);
      const statusRing = el('g', { class: 'status-ring' }); // one dot per status, on a circle round the avatar
      group.appendChild(statusRing);
      // Created here; its place among walls/other entities is decided by
      // orderStack after every render, which only moves it when its
      // order relative to another entity actually changes.
      renderer.stackGroup.appendChild(group);
      node = {
        group, bump, visual, hpBg, hpFill, statusRing, ringSignature: null, builtFor: null, lastFacingDeg: null,
        // spriteMode/frameImage: set by buildVisual below, read every
        // call (not just on rebuild) to know whether facing should
        // pick a pre-drawn frame or rotate the whole image/shape.
        spriteMode: null, frameImage: null,
      };
      renderer.entityNodes.set(id, node);
    }

    node.group.style.transform = `translate(${center.x}px, ${center.y}px)`;
    node.group.classList.toggle('is-hidden', !!opts.hidden); // hidden: half transparent, HP bar included
    // Screen Y, used by orderStack to place this node among walls and
    // other entities (lower on screen = painted on top).
    node.y = center.y;
    Object.keys(dataAttr || {}).forEach((k) => node.group.setAttribute(k, dataAttr[k]));

    // A null facingDeg (centers coincide — no defined direction this
    // call) keeps whatever facing was last applied; an entity that never
    // had one starts in the idle pose (pointing up).
    const effectiveFacingDeg = facingDeg === null || facingDeg === undefined
      ? (node.lastFacingDeg === null ? SPRITE_IDLE_FACING_DEG : node.lastFacingDeg)
      : facingDeg;
    node.lastFacingDeg = effectiveFacingDeg;
    node.upright = !!opts.upright;

    // (Re)build the visual sprite/shape only when something about it
    // actually changed — in practice almost never, since an entity's
    // image id/shape/size are stable for its whole lifetime — rather
    // than tearing it down every render.
    const signature = imageId + '|' + opts.icon + '|' + spriteSize;
    if (node.builtFor !== signature) {
      node.visual.innerHTML = '';
      node.frameImage = null;
      node.spriteSize = spriteSize; // (kept for a rebuild after a missing file: applyCurrentFacing)
      node.fallbackIcon = { icon: opts.icon, iconColor: opts.iconColor }; // the last tier, when no picture of the chain loads
      buildVisual(node, imageId, spriteSize, dataAttr);
      node.builtFor = signature;
    }

    // Facing: an 8-direction sheet just swaps to the closest pre-drawn
    // frame (no rotation — that frame is already drawn facing that
    // way); a single image instead rotates the
    // whole thing continuously, as before. node.spriteMode reflects
    // whichever tier actually loaded, which can change later (e.g. a
    // sheet's `error` event demotes it to 'single' — see buildVisual),
    // so this is re-checked every call, not just on rebuild.
    if (effectiveFacingDeg !== null && effectiveFacingDeg !== undefined) {
      if (node.spriteMode === 'sheet' && node.frameImage) {
        showFrame(node, frameIndexForFacing(effectiveFacingDeg));
        node.visual.style.transform = '';
      } else {
        node.visual.style.transform = isUnrotated(node) ? '' : `rotate(${rotationForFacing(effectiveFacingDeg)}deg)`;
      }
    }

    // hp bar: drawn in the same local coordinate system as the sprite
    // (relative to the group's own transform), so it moves with it for free.
    const barWidth = drawSize * 0.9;
    const barY = (node.spriteMode === 'sheet' && typeof node.frameTop === 'number' ? node.frameTop : -spriteSize * 0.5) - 6; // above a tall frame too
    node.hpBg.setAttribute('x', -barWidth / 2);
    node.hpBg.setAttribute('y', barY);
    node.hpBg.setAttribute('width', barWidth);
    node.hpBg.setAttribute('height', 4);
    const fillWidth = Math.max(0, barWidth * (hp / hpMax));
    node.hpFill.setAttribute('x', -barWidth / 2);
    node.hpFill.setAttribute('y', barY);
    node.hpFill.setAttribute('width', fillWidth);
    node.hpFill.setAttribute('height', 4);

    drawStatusRing(node, renderer.hexSize, statuses || []);
  }

  /**
   * The statuses of a creature as coloured dots on an invisible circle round its avatar (design-doc §10): the first at 1:30 on the
   * clock, the next ones clockwise every 45° (at 3, 4:30…); with more than 8 they get closer, to 12 at most (the chips list them all).
   * The circle is the one inscribed in the hexagon and a dot is about a ninth of the hexagon's radius, both proportional to it.
   */
  function drawStatusRing(node, hexSize, statuses) {
    const { StatusesData, Rules } = window.Game;
    const colors = statuses.map((s) => StatusesData[s.id]).filter(Boolean).map((d) => d.color).slice(0, Rules.ui.statusRingMax);
    const signature = colors.join('|') + '@' + hexSize;
    if (node.ringSignature === signature) return;
    node.ringSignature = signature;
    node.statusRing.innerHTML = '';
    const slots = Math.max(Rules.ui.statusRingSlots, colors.length);
    const radius = hexSize * Math.sqrt(3) / 2;
    colors.forEach((color, i) => {
      const angle = (45 + (360 / slots) * i) * Math.PI / 180; // clockwise from 12 o'clock
      node.statusRing.appendChild(el('circle', {
        cx: radius * Math.sin(angle), cy: -radius * Math.cos(angle), r: hexSize * 0.107, fill: color, class: 'status-dot',
      }));
    });
  }

  /**
   * Fills node.visual with whichever tier is available for this
   * imageId, cheapest/most-specific first — see the file-level comment
   * on SPRITE_SHEET_FRAME_COUNT above for the sheet format. Each tier
   * that fails to load demotes to the next one and remembers that
   * (missingSpriteSheetIds/missingSpriteIds), so it's only attempted
   * once per imageId, not once per entity instance.
   */
  function buildVisual(node, chain, spriteSize, dataAttr) {
    // `chain`: an image id or a list of them, tried in order (for each one its sheet, then its single image); with none left, the icon.
    const ids = [].concat(chain);
    const imageId = ids.find((id) => !(missingSpriteSheetIds.has(id) && missingSpriteIds.has(id)));
    if (imageId === undefined) {
      node.visual.appendChild(fallbackIcon(node, spriteSize, dataAttr));
      node.spriteMode = 'icon';
      return;
    }
    if (missingSpriteSheetIds.has(imageId)) {
      buildSingleImage(node, imageId, ids, spriteSize, dataAttr);
    } else {
      buildSpriteSheet(node, imageId, ids, spriteSize, dataAttr);
    }
  }

  /** Tier 1: assets/entities/{imageId}-sprite.png, an 8-direction sheet. Falls to buildSingleImage on error. */
  function buildSpriteSheet(node, imageId, chain, spriteSize, dataAttr) {
    // Unique per node/build so multiple entities using the same sheet
    // (e.g. several enemies of the same type, later) don't collide on
    // one <clipPath> id.
    const clipId = 'sprite-clip-' + Math.random().toString(36).slice(2);
    const clipPath = el('clipPath', { id: clipId });
    const clipRect = el('rect', {
      x: -spriteSize / 2, y: -spriteSize / 2, width: spriteSize, height: spriteSize,
    });
    clipPath.appendChild(clipRect);
    const clipped = el('g', { 'clip-path': `url(#${clipId})` });
    // The <image> is drawn at its full 8-frames-wide size and shifted
    // left by frameIndex * frame width (showFrame, called every render
    // as facing changes); the clipPath above is what actually crops
    // that down to just the current frame. Size and position: placeSheet.
    const image = el('image', {
      href: spriteSheetUrl(imageId),
      x: -spriteSize / 2 - DEFAULT_SPRITE_FRAME_INDEX * spriteSize, y: -spriteSize / 2,
      width: spriteSize * SPRITE_SHEET_FRAME_COUNT, height: spriteSize,
      preserveAspectRatio: 'none', // (the size follows the file's pixels: placeSheet)
      class: 'entity-sprite-image is-sheet', // a sheet takes no taps: the hit area below does (style.css)
    });
    node.sheetUrl = spriteSheetUrl(imageId);
    node.frameClip = clipRect;
    if (!frameSizePx.has(node.sheetUrl)) { // read the size of the file once, then put the frames in place
      const probe = new Image();
      probe.onload = () => {
        if (probe.naturalWidth > 0) frameSizePx.set(node.sheetUrl, { w: probe.naturalWidth / SPRITE_SHEET_FRAME_COUNT, h: probe.naturalHeight });
        if (node.frameImage === image) placeSheet(node, spriteSize);
      };
      probe.src = node.sheetUrl;
    }
    // Taps: only on the normal square of the cell, never on what a wide or tall frame spills onto the cells around it (a tap there reaches
    // the cell or creature under it). The data-* go on this invisible square, since ui/input.js reads them straight off event.target.
    const hitArea = el('rect', {
      x: -spriteSize / 2, y: -spriteSize / 2, width: spriteSize, height: spriteSize,
      class: 'entity-hit-area',
    });
    Object.keys(dataAttr || {}).forEach((k) => hitArea.setAttribute(k, dataAttr[k]));
    image.addEventListener('error', () => {
      missingSpriteSheetIds.add(imageId);
      node.visual.innerHTML = '';
      node.frameImage = null;
      buildVisual(node, chain, spriteSize, dataAttr); // its single image, or the next id of the chain
      applyCurrentFacing(node); // demoted after the first render: re-apply the pose now, not at the next render
    });
    clipped.appendChild(image);
    node.visual.appendChild(clipPath);
    node.visual.appendChild(clipped);
    node.visual.appendChild(hitArea);
    node.spriteMode = 'sheet';
    node.frameImage = image;
    placeSheet(node, spriteSize);
  }

  /** Tier 2: the single image, rotated; when it is missing too, the next id of the chain, or at the end the icon. */
  function buildSingleImage(node, imageId, chain, spriteSize, dataAttr) {
    if (missingSpriteIds.has(imageId)) {
      buildVisual(node, chain, spriteSize, dataAttr);
      return;
    }
    const image = el('image', {
      href: spriteUrl(imageId),
      x: -spriteSize / 2, y: -spriteSize / 2,
      width: spriteSize, height: spriteSize,
      class: 'entity-sprite-image',
    });
    node.fixedPicture = statusPictureIds.has(imageId); // the picture of a status stays as drawn
    Object.keys(dataAttr || {}).forEach((k) => image.setAttribute(k, dataAttr[k]));
    image.addEventListener('error', () => {
      missingSpriteIds.add(imageId);
      node.visual.innerHTML = '';
      buildVisual(node, chain, spriteSize, dataAttr); // the next id of the chain, or the icon
      applyCurrentFacing(node);
    });
    node.visual.appendChild(image);
    node.spriteMode = 'single';
  }

  /**
   * Puts a picture just rebuilt (after a missing file fell to the next of the chain) in the entity's last known facing: a sheet shows the frame of
   * that facing, unrotated; a single image is rotated (the icon never is). Without it a sheet came back at its default frame (or, worse, rotated whole).
   */
  function applyCurrentFacing(node) {
    if (node.lastFacingDeg === null || node.lastFacingDeg === undefined) return;
    if (node.spriteMode === 'sheet' && node.frameImage && node.spriteSize) {
      showFrame(node, frameIndexForFacing(node.lastFacingDeg));
      node.visual.style.transform = '';
      return;
    }
    node.visual.style.transform = isUnrotated(node) ? '' : `rotate(${rotationForFacing(node.lastFacingDeg)}deg)`;
  }

  /**
   * What stands as drawn instead of turning to its facing: the icon (a head upside down reads badly), a person of a shop (only a sheet turns it)
   * and the picture of a status.
   */
  function isUnrotated(node) {
    return node.spriteMode === 'icon' || node.upright || (node.spriteMode === 'single' && node.fixedPicture);
  }

  /** The icon of an entity's data and its colour, for the last tier of its pictures (`iconColor`; without one, the colour of the text). */
  function iconOf(data) {
    return { icon: data && data.icon, iconColor: (data && data.iconColor) || 'var(--color-text)' };
  }

  /**
   * The last tier, when no picture of the chain loads (design-doc §13: the icon is the fallback of a sprite): the entity's icon in its colour,
   * upright, the size of the icons of a cell; taps go to an invisible square as large as a sprite's (as for a sheet), which carries the data-*.
   */
  function fallbackIcon(node, spriteSize, dataAttr) {
    const g = el('g', { class: 'entity-icon' });
    const side = spriteSize / SPRITE_SCALE * 1.05;
    const { icon, iconColor } = node.fallbackIcon || {};
    if (icon) {
      const svg = window.Game.iconSvgNested(icon, -side / 2, -side / 2, side);
      const path = svg.querySelector('path');
      if (path) path.style.fill = iconColor;
      g.appendChild(svg);
    }
    const hitArea = el('rect', {
      x: -spriteSize / 2, y: -spriteSize / 2, width: spriteSize, height: spriteSize,
      class: 'entity-hit-area',
    });
    Object.keys(dataAttr || {}).forEach((k) => hitArea.setAttribute(k, dataAttr[k]));
    g.appendChild(hitArea);
    return g;
  }

  window.Game.RendererEntities = { drawEntities };
})();
