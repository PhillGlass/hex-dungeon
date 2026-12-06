/**
 * aiming.js
 *
 * Starting an ability from the ability bar or from the Ability menu of the character, and choosing its target (design-doc §10, «Puntamento»):
 *   - on itself without an area (Life Breath, Purify): it is used at once;
 *   - on an enemy: the map shows the enemies it can reach with the same mark as the enemies that can be attacked, a banner says what to do, a tap
 *     on one of them uses it, a tap anywhere else gives up;
 *   - on a cell (Dash, Fireball, Hold): the cells it can be aimed at are outlined like reachable cells; without an area a tap uses it, with an area
 *     the first tap shows the area and the second tap on the same cell uses it;
 *   - on itself with an area (Cleave): the area around the character is shown at once, a tap on it uses it;
 *   - a cone (Earthquake, Blizzard): the six GUIDE cells at the vertices of the character's hexagon are marked (walls too: they only give the direction);
 *     a tap on one shows its cone and keeps all six marked, so another can be chosen; a second tap on the chosen one uses it;
 *   - Charge: the enemies it can run at are marked; the first tap shows the run, the second on the same enemy uses it;
 *   - a volley (Multishot): each tap on an enemy gives it one more shot (its count shows on it, the banner says how many are left); the last one fires.
 * With no valid target the banner stays and a tap only gives up. While aiming, the map shows `hints()` instead of the usual outlines.
 * A wand or a throwable in a quick slot is aimed the same way (its ability's shape), and acts through `controller.useItem(slotKey, target)`.
 * It owns no game state: it only remembers what is being aimed, and acts through `controller.use(abilityId, target)`.
 * Depends on: engine/ability-engine.js, engine/item-abilities.js, data/abilities-data.js, hex-grid, level.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  let aim = null; // { abilityId, itemSlot (a wand or a throwable: the quick slot it is cast from), pending: { col, row } | null }

  /** Why what is being aimed cannot be used now: the ability's blocker, or the item's (engine/item-abilities.js). */
  const blockerOf = (run, abilityId, itemSlot) => (itemSlot ? G().ItemAbilities.aimBlocker(run, itemSlot) : G().AbilityEngine.blocker(run, run.character, abilityId));

  /** Aiming is over: the ability (or the item, from its slot) is used on `target`. */
  function fire(controller, target) {
    const { abilityId, itemSlot } = aim;
    aim = null;
    if (itemSlot) controller.useItem(itemSlot, target); else controller.use(abilityId, target);
  }

  const isActive = () => aim !== null;
  const cancel = () => { aim = null; };
  const ability = () => (aim ? G().AbilitiesData[aim.abilityId] : null);

  /** The cells within `radius` of `col,row` that exist on the level (without the centre if `center` is false). */
  function cellsAround(run, col, row, radius, center) {
    const { HexGrid, Level } = G();
    const cells = [];
    for (let c = col - radius - 1; c <= col + radius + 1; c += 1) {
      for (let r = row - radius - 1; r <= row + radius + 1; r += 1) {
        const d = HexGrid.distance(col, row, c, r);
        if (d <= radius && (center || d > 0) && Level.getCell(run.level, c, r)) cells.push({ col: c, row: r });
      }
    }
    return cells;
  }

  /** The cells `a` can be aimed at now. */
  function validCells(run, a) {
    const c = run.character;
    const range = G().AbilityEngine.rangeOf(c, a);
    return cellsAround(run, c.col, c.row, range, false).filter((p) => G().AbilityEngine.cellIsValid(run, c, a, p.col, p.row));
  }

  /**
   * The bar or the menu asks for `abilityId` — or, with `itemSlot`, a wand or a throwable in that quick slot casts it (design-doc §5). Blocked: the
   * reason goes to the log and nothing else happens. Otherwise it is used at once or aiming begins. `controller`: `{ use(abilityId, target),
   * useItem(slotKey, target), log(text), refresh() }`.
   */
  function start(run, abilityId, controller, itemSlot) {
    const { AbilitiesData } = G();
    const a = AbilitiesData[abilityId];
    aim = null;
    const blocked = blockerOf(run, abilityId, itemSlot);
    const name = itemSlot ? run.character.equipment[itemSlot].name : (a ? a.name : abilityId);
    if (blocked) { controller.log(`${name}: ${blocked}.`); return; }
    if (a.target === 'self' && !a.area) { controller.use(abilityId, null); return; }
    aim = { abilityId, itemSlot: itemSlot || null, name, pending: null, dir: null, chargeAt: null, shots: [] };
    controller.refresh();
  }

  /** A tap on the map while aiming (`enemyId` when it was on an enemy). Uses the ability, moves a step forward, or gives up. */
  function tap(run, col, row, enemyId, controller) {
    const a = ability();
    if (!a) return;
    const { AbilityEngine } = G();
    const c = run.character;
    if (a.target === 'enemy' && a.targets) { // a volley: one shot more on the enemy tapped; the last one fires
      if (!enemyId || !AbilityEngine.enemyTargets(run, c, a).some((e) => e.id === enemyId)) { aim = null; controller.refresh(); return; }
      aim.shots.push(enemyId);
      if (aim.shots.length < a.targets) { controller.refresh(); return; }
      fire(controller, { enemyIds: aim.shots.slice() });
      return;
    }
    if (a.target === 'enemy' && a.seconds === 'path') { // Charge: the first tap shows the run, the second on the same enemy runs
      if (!enemyId || !AbilityEngine.enemyTargets(run, c, a).some((e) => e.id === enemyId)) { aim = null; controller.refresh(); return; }
      if (aim.chargeAt !== enemyId) { aim.chargeAt = enemyId; controller.refresh(); return; }
      fire(controller, { enemyId });
      return;
    }
    if (a.target === 'enemy') {
      const ok = enemyId && AbilityEngine.enemyTargets(run, c, a).some((e) => e.id === enemyId);
      if (ok) fire(controller, { enemyId }); else { aim = null; controller.refresh(); }
      return;
    }
    if (a.area === 'cone') { // a guide chooses (or changes) the direction; the same guide again uses it; anything else gives up
      const dir = col === null ? -1 : [0, 1, 2, 3, 4, 5].find((d) => { const g = AbilityEngine.coneGuide(run, c.col, c.row, d); return g && g.col === col && g.row === row; });
      if (dir === undefined || dir < 0) { aim = null; controller.refresh(); return; }
      if (aim.dir === dir) { fire(controller, { dir }); return; }
      aim.dir = dir;
      controller.refresh();
      return;
    }
    if (a.target === 'self') { // an area around the character: a tap on it (or on the character) confirms
      const inside = col !== null && G().HexGrid.distance(c.col, c.row, col, row) <= a.area.radius;
      if (inside) fire(controller, null); else { aim = null; controller.refresh(); }
      return;
    }
    // a cell
    if (col === null || !AbilityEngine.cellIsValid(run, c, a, col, row)) { aim = null; controller.refresh(); return; }
    if (a.area && !(aim.pending && aim.pending.col === col && aim.pending.row === row)) { aim.pending = { col, row }; controller.refresh(); return; }
    fire(controller, { col, row });
  }

  /**
   * What the map shows while aiming, or null when not aiming: `{ reachable, attackable, preview, banner }`. Aiming ends by itself when it is no
   * longer the character's turn or the ability can no longer be used.
   */
  function hints(run) {
    const a = ability();
    if (!a) return null;
    const { AbilityEngine, HexGrid } = G();
    const c = run.character;
    if ((G().Sheet && G().Sheet.isOpen()) || run.status !== 'playing' || (run.mode === 'combat' && run.turnEngine.phase !== 'character') || blockerOf(run, aim.abilityId, aim.itemSlot)) { aim = null; return null; }
    const name = aim.name; // (an item: the wand's or the flask's name)
    const out = { reachable: new Set(), attackable: new Set(), preview: null, aimKeys: null, banner: `${name} \u2014 choose a target \u00B7 tap outside to cancel` };
    if (a.area === 'cone') {
      out.aimKeys = new Set([0, 1, 2, 3, 4, 5].map((d) => AbilityEngine.coneGuide(run, c.col, c.row, d)).filter(Boolean).map((p) => HexGrid.key(p.col, p.row)));
      out.banner = `${name} \u2014 choose a direction \u00B7 tap outside to cancel`;
      if (Number.isInteger(aim.dir)) {
        const cells = AbilityEngine.coneCells(run, c.col, c.row, aim.dir).filter((p) => AbilityEngine.seesCell(run, c, p.col, p.row));
        out.preview = { cells, destination: null, label: null };
        AbilityEngine.affected(run, c, a, { dir: aim.dir }).forEach((e) => out.attackable.add(e.id));
        out.banner = `${name} \u2014 tap again to confirm \u00B7 tap outside to cancel`;
      }
    } else if (a.target === 'enemy') {
      AbilityEngine.enemyTargets(run, c, a).forEach((e) => out.attackable.add(e.id));
      if (a.targets) { // a volley: the shots given so far, and how many are left
        out.counts = {};
        aim.shots.forEach((id) => { out.counts[id] = (out.counts[id] || 0) + 1; });
        const left = a.targets - aim.shots.length;
        out.banner = `${name} \u2014 ${left} ${left === 1 ? 'arrow' : 'arrows'} left \u00B7 tap outside to cancel`;
      } else if (a.seconds === 'path' && aim.chargeAt) {
        const foe = run.enemies.find((e) => e.id === aim.chargeAt);
        const charge = foe && AbilityEngine.chargePath(run, c, foe, a);
        if (charge) {
          out.preview = { cells: charge.path, destination: null, label: null };
          out.banner = `${name} \u2014 tap again to confirm \u00B7 tap outside to cancel`;
        }
      }
    } else if (a.target === 'self') {
      const cells = cellsAround(run, c.col, c.row, a.area.radius, a.area.center);
      out.preview = { cells, destination: { col: c.col, row: c.row }, label: null };
      AbilityEngine.affected(run, c, a, null).forEach((e) => out.attackable.add(e.id));
      out.banner = `${name} \u2014 tap again to confirm \u00B7 tap outside to cancel`;
    } else {
      validCells(run, a).forEach((p) => out.reachable.add(HexGrid.key(p.col, p.row)));
      if (aim.pending) {
        out.preview = { cells: cellsAround(run, aim.pending.col, aim.pending.row, a.area.radius, a.area.center), destination: aim.pending, label: null };
        AbilityEngine.affected(run, c, a, aim.pending).forEach((e) => out.attackable.add(e.id));
        out.banner = `${name} \u2014 tap again to confirm \u00B7 tap outside to cancel`;
      }
    }
    return out;
  }

  window.Game.Aiming = { start, tap, hints, isActive, cancel, cellsAround };
})();
