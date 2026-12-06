/**
 * ability-panel.js
 *
 * The sheet of the Ability tab (design-doc §6, §10, the user's mockup): the skill points to spend and the skill tree as a MAP, four wedges around
 * the origin, that the player drags freely in every direction (like a map: not along one axis at a time), with a little inertia, stopping at
 * the edges. Each visible node is a circle with the icon of its ability and its name under it (cut after two lines): learned = filled with the
 * colour of its branch, acquirable = at full opacity, the first band of those not yet acquirable = at half opacity, the rest is not drawn.
 * A tap on a node opens its CARD at the bottom of the map (icon, name, description, costs and the technical details); with points to spend
 * and an acquirable node it has Cancel and Learn. The chosen node is kept in view above the card.
 * It owns no game state: learning goes through the controller of main.js (Commands.learnSkill), and the panel is drawn again after.
 * Depends on: ui/sheet.js, ui/modal.js (el), ui/icons.js, engine/skill-tree-engine.js, engine/requirements.js, data/abilities-data.js,
 * data/skill-tree-data.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const el = (tag, attrs, children) => G().Modal.el(tag, attrs, children);
  const STEP_REM = 3.82;     // distance between two nodes (mockup: 61.1 px)
  const NODE_REM = 2.25;     // a node (36 px)
  const MARGIN_REM = 0.75;   // around the map, inside the box
  const SPAN = 4;            // the tree goes from −4 to +4 on both axes
  const TAP_PX = 6;          // a press that moves less than this is a tap, not a drag
  const FRICTION = 0.9;      // what is left of the speed at every frame after a drag

  let controller = null;
  // While the panel is open: the chosen node and where the map is (kept when the panel is drawn again after learning).
  const state = { selected: null, pan: null };
  let dom = null; // { box, map, info } of the panel on screen
  let glide = null;

  function init(c) { controller = c; }
  const isOpen = () => G().Sheet.current() === 'ability';
  const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const branchColor = (branch) => G().SkillTreeData.branches[branch].color;

  function open() {
    state.selected = null;
    state.pan = null;
    G().Sheet.open('ability', view());
    layout();
  }

  function render() {
    if (!isOpen()) return;
    G().Sheet.redraw('ability', view());
    layout();
  }

  // --- the map ---------------------------------------------------------------------------------------------------------------------------------------

  const cellPx = () => STEP_REM * rem();
  const mapSizePx = () => (2 * SPAN + 1) * cellPx() + 2 * MARGIN_REM * rem();
  /** Where the circle of the node at (col,row) has its top-left corner on the map (px). */
  function nodeOrigin(col, row) {
    const r = rem();
    return { x: MARGIN_REM * r + (col + SPAN) * cellPx() + (cellPx() - NODE_REM * r) / 2, y: MARGIN_REM * r + (row + SPAN) * cellPx() };
  }

  function nodeButton(abilityId, branch, col, row, look) {
    const ability = G().AbilitiesData[abilityId];
    const pos = nodeOrigin(col, row);
    const button = el('button', { class: `ability-node ${look}${state.selected === abilityId ? ' selected' : ''}`, 'data-ability': abilityId }, [
      el('span', { class: 'ability-node-circle', html: G().iconSvg(ability.icon, 22) }),
      el('span', { class: 'ability-node-label', text: ability.name }),
    ]);
    button.style.left = pos.x + 'px';
    button.style.top = pos.y + 'px';
    button.style.setProperty('--branch', branchColor(branch));
    return button;
  }

  function mapNode() {
    const character = controller.getCharacter();
    const { SkillTree, SkillTreeData } = G();
    const size = mapSizePx();
    const map = el('div', { class: 'ability-map' });
    map.style.width = size + 'px';
    map.style.height = size + 'px';
    const o = nodeOrigin(0, 0);
    const origin = el('span', { class: 'ability-origin', html: G().iconSvg('GiTargeting', 22) });
    origin.style.left = o.x + 'px';
    origin.style.top = o.y + 'px';
    map.appendChild(origin);
    SkillTreeData.nodes.forEach((n) => {
      const look = SkillTree.visibility(character, n.abilityId);
      if (look !== 'hidden') map.appendChild(nodeButton(n.abilityId, n.branch, n.col, n.row, look));
    });
    return map;
  }

  // --- the card of a node ---------------------------------------------------------------------------------------------------------------------------

  function secondsText(s) {
    if (typeof s === 'number') return `${s} s`;
    const m = /^(weapon|shield|both)([+-]\d+)?$/.exec(s || '');
    if (m) {
      const what = { weapon: 'weapon time', shield: 'shield time', both: 'both weapons' }[m[1]];
      return m[2] ? `${what} ${m[2][0] === '+' ? '+' : '\u2212'} ${m[2].slice(1)} s` : what;
    }
    return s === 'path' ? 'time of the run' : '';
  }

  /** The costs line: "3 Mana · weapon time · Cooldown 2 t" (and Concentration), or "Passive". The Mana and the cooldown are the ones of `character` (design-doc §6). */
  function costsLine(a, character) {
    if (a.kind === 'passive') return 'Passive';
    const parts = [`${G().AbilityEngine.manaCost(character, a)} Mana`, secondsText(a.seconds), `Cooldown ${G().AbilityEngine.cooldownTurns(character, a)} t`];
    if (a.concentration) parts.push('Concentration');
    return parts.join(' \u00B7 ');
  }

  /** The technical details: target, range, area, what it needs. */
  function detailsLine(a) {
    const parts = [];
    const targets = { self: 'Yourself', enemy: a.targets ? `Up to ${a.targets} shots at enemies` : 'An enemy', ally: 'An ally', cell: 'A cell' };
    if (a.target) parts.push(targets[a.target]);
    if (a.range) parts.push(a.range === 'weapon' ? 'weapon reach' : `range ${a.minRange ? a.minRange + '\u2013' : ''}${a.range}`);
    if (a.needsLoS) parts.push('line of sight');
    if (a.area === 'cone') parts.push('cone of 2, 3 and 4 cells');
    else if (a.area) parts.push(`radius ${a.area.radius}${a.area.center ? '' : ' around'}`);
    if (a.noDodge) parts.push('cannot be dodged');
    if (a.requires) parts.push(G().Requirements.message(a.requires).replace(/^Needs/, 'needs'));
    return parts.join(' \u00B7 ');
  }

  function infoCard(abilityId) {
    const a = G().AbilitiesData[abilityId];
    const node = G().SkillTree.nodeOf(abilityId);
    const c = controller.getCharacter();
    const close = el('button', { class: 'modal-close-x ability-info-close', text: '\u00D7' });
    close.addEventListener('click', () => select(null));
    const icon = el('div', { class: 'ability-info-icon', html: G().iconSvg(a.icon, 26) });
    icon.style.color = branchColor(node.branch);
    const name = el('div', { class: 'ability-info-name', text: a.name });
    name.style.color = branchColor(node.branch);
    const details = detailsLine(a);
    const children = [
      el('div', { class: 'ability-info-head' }, [icon, name, close]),
      el('div', { class: 'ability-info-body' }, [
        el('div', { class: 'ability-info-desc', text: G().AbilityText.describe(a, c) }), // the numbers worked out for this character
        el('div', { class: 'ability-info-meta', text: costsLine(a, c) }),
        details ? el('div', { class: 'ability-info-meta', text: details }) : null,
      ]),
    ];
    if (c.points && c.points.skill > 0 && G().SkillTree.isAcquirable(c, abilityId)) {
      const cancel = el('button', { class: 'modal-btn', text: 'Cancel' });
      cancel.addEventListener('click', () => select(null));
      const learn = el('button', { class: 'modal-btn primary ability-learn', text: 'Learn (1 point)' });
      learn.addEventListener('click', () => { controller.onLearnSkill(abilityId); render(); });
      children.push(el('div', { class: 'ability-info-foot' }, [cancel, learn]));
    }
    return el('div', { class: 'ability-info' }, children);
  }

  function select(abilityId) {
    state.selected = abilityId;
    render();
  }

  // --- the body, and dragging ------------------------------------------------------------------------------------------------------------------------

  function view() {
    const c = controller.getCharacter();
    const points = c.points ? c.points.skill : 0;
    const box = el('div', { class: 'ability-tree-box' }, [mapNode(), state.selected ? infoCard(state.selected) : null]);
    const body = el('div', { class: 'ability-panel' }, [
      points > 0 ? G().SheetParts.pointsNotice(`${points} skill point${points === 1 ? '' : 's'} to spend`) : null,
      el('div', { class: 'ability-title', text: 'Skill tree' }),
      box,
    ]);
    return { title: 'Ability', body };
  }

  /** The map inside its box: limits, the starting place (the origin in the middle), and the chosen node kept above the card. */
  function layout() {
    const box = document.querySelector('.sheet-panel .ability-tree-box');
    if (!box) return;
    dom = { box, map: box.querySelector('.ability-map'), info: box.querySelector('.ability-info') };
    if (!state.pan) {
      const o = nodeOrigin(0, 0);
      const half = NODE_REM * rem() / 2;
      state.pan = { x: box.clientWidth / 2 - (o.x + half), y: box.clientHeight / 2 - (o.y + half) };
    }
    if (state.selected && dom.info) keepInView(state.selected);
    place();
    bindDrag(box);
  }

  function clampPan() {
    const size = mapSizePx();
    state.pan.x = Math.min(0, Math.max(dom.box.clientWidth - size, state.pan.x));
    state.pan.y = Math.min(0, Math.max(dom.box.clientHeight - size, state.pan.y));
  }

  function place() {
    clampPan();
    dom.map.style.transform = `translate(${Math.round(state.pan.x)}px, ${Math.round(state.pan.y)}px)`;
  }

  /** Moves the map so that the chosen node is in the part of the box the card does not cover. */
  function keepInView(abilityId) {
    const n = G().SkillTree.nodeOf(abilityId);
    if (!n) return;
    const r = rem();
    const p = nodeOrigin(n.col, n.row);
    const free = dom.box.clientHeight - dom.info.offsetHeight - r;
    const top = p.y + state.pan.y;
    const bottom = top + NODE_REM * r + 1.5 * r;
    if (bottom > free || top < 0) state.pan.y = free / 2 - (p.y + NODE_REM * r / 2);
    const left = p.x + state.pan.x;
    if (left < 0 || left + NODE_REM * r > dom.box.clientWidth) state.pan.x = dom.box.clientWidth / 2 - (p.x + NODE_REM * r / 2);
  }

  function bindDrag(box) {
    let press = null;
    box.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.ability-info')) return; // the card is not part of the map
      if (glide) { cancelAnimationFrame(glide); glide = null; }
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, vx: 0, vy: 0, t: performance.now(), moved: false };
      box.setPointerCapture(e.pointerId);
    });
    box.addEventListener('pointermove', (e) => {
      if (!press || e.pointerId !== press.id) return;
      const dx = e.clientX - press.lastX, dy = e.clientY - press.lastY;
      if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < TAP_PX) return;
      press.moved = true;
      const now = performance.now();
      const dt = Math.max(1, now - press.t);
      press.vx = dx / dt * 16; press.vy = dy / dt * 16; // px per frame
      press.lastX = e.clientX; press.lastY = e.clientY; press.t = now;
      state.pan.x += dx; state.pan.y += dy;
      place();
    });
    const release = (e) => {
      if (!press || e.pointerId !== press.id) return;
      const p = press;
      press = null;
      if (!p.moved) { // a tap: the node under the finger, if any
        const hit = document.elementFromPoint(e.clientX, e.clientY);
        const node = hit && hit.closest('.ability-node');
        if (node) select(node.dataset.ability);
        return;
      }
      let vx = p.vx, vy = p.vy;
      const step = () => {
        vx *= FRICTION; vy *= FRICTION;
        if (Math.abs(vx) < 0.2 && Math.abs(vy) < 0.2) { glide = null; return; }
        state.pan.x += vx; state.pan.y += vy;
        place();
        glide = requestAnimationFrame(step);
      };
      glide = requestAnimationFrame(step);
    };
    box.addEventListener('pointerup', release);
    box.addEventListener('pointercancel', release);
    box.addEventListener('wheel', (e) => { e.preventDefault(); state.pan.x -= e.deltaX; state.pan.y -= e.deltaY; place(); }, { passive: false });
  }

  window.Game.AbilityPanel = { init, open, render, isOpen };
})();
