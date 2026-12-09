/**
 * companion.js
 *
 * The character's COMPANION (roadmap Fase 12): one ally that, unlike a summon, stays — after the fights, from floor to floor, in the save —
 * and is gone only when it dies, when it is dismissed, or when the character dies. It is an ally like the others (`run.allies`, the green
 * bar, it acts before the enemies in a fight) with `companion: true` and no concentration keeping it. One at a time: a new one sends the
 * old one away. It does not grow and carries nothing: it is what its type is (data/enemies-data.js).
 *
 *   of           the living companion, or null
 *   join         a companion of a type, next to the character (the one there was leaves)
 *   dismiss      it leaves (it is gone)
 *   follow       outside a fight, it walks to a cell next to the character (up to a few steps): over the cells it can enter, around the
 *                traps the character knows (Traps.avoidKeys), never through anyone; with no way it stays where it is
 *   placeNear    it arrives next to `col,row` (a new floor: the entrance)
 *   restore      full HP and Mana, the negative statuses cured (the Fountain of Life, when the character drinks)
 *   dismissCompanion  the command (Game.Commands): the player sends it away from its sheet
 *   toRef / fromRef   what the hero keeps of it (`{ typeId, hp }`), so that it survives a floor that cannot be restored (run-snapshot.js)
 *
 * The rest of what a companion does is the allies': the enemies' turn (engine/enemy-turn.js), the awareness (an enemy that sees it engages,
 * engine/mode-engine.js), the swap with the character (engine/commands.js walkStep), the map switches (engine/map-switch.js).
 *
 * Depends on: enemy, rng, hex-grid, level-model, path-engine, movement-rules, trap-engine, special-states, status-engine, stats-engine,
 * ability-engine, enemy-turn (arrive), map-switch (freeCellsNear), event-log.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  function of(run) {
    return (run.allies || []).find((a) => a.companion && a.alive) || null;
  }

  /** A companion of `typeId` joins the character, on the free cell nearest to it; one there was leaves first. `opts.hp`: its HP (default full); `opts.silent`: no log line. */
  function join(run, typeId, opts) {
    const o = opts || {};
    const old = of(run);
    if (old) dismiss(run);
    const companion = G().Enemy.createEnemy(typeId);
    companion.id = G().Rng.nextId(run, 'companion');
    companion.ally = true;
    companion.companion = true;
    if (typeof o.hp === 'number') companion.hp = Math.max(1, Math.min(G().Stats.maxHp(companion), o.hp));
    if (!run.allies) run.allies = [];
    run.allies.push(companion);
    placeNear(run, companion, run.character.col, run.character.row);
    if (!o.silent) G().Events.log(run, `${companion.name} joins you.`, 'good');
    return companion;
  }

  /** The companion leaves: it is gone. `reason`: the log line's end ("leaves you" by default). */
  function dismiss(run, reason) {
    const companion = of(run);
    if (!companion) return false;
    run.allies = run.allies.filter((a) => a !== companion);
    G().Events.log(run, `${companion.name} ${reason || 'leaves you'}.`, 'system');
    return true;
  }

  /** `companion` arrives on the free cell nearest to `col,row` other than that cell itself (where the character stands). */
  function placeNear(run, companion, col, row) {
    const busy = (p) => (p.col === run.character.col && p.row === run.character.row) || (run.allies || []).some((a) => a !== companion && a.alive && a.col === p.col && a.row === p.row);
    const spot = G().MapSwitch.freeCellsNear(run, col, row, 8).find((p) => !busy(p)) || { col, row };
    companion.col = spot.col;
    companion.row = spot.row;
    companion.awareOfIds = {};
  }

  /**
   * Outside a fight the companion keeps up with the character: if it is not next to it, it walks (at most `maxSteps` cells) toward the
   * nearest free cell next to it, as it can and avoiding the traps the character knows; a trap it did not know goes off under it.
   */
  function follow(run, maxSteps) {
    const { HexGrid, PathEngine, Queries, Traps, Level } = G();
    const companion = of(run);
    const c = run.character;
    if (!companion || !c.alive || run.mode !== 'exploring') return false;
    if (HexGrid.distance(companion.col, companion.row, c.col, c.row) <= 1) return false;
    if (G().SpecialStates.cannotMove(run, companion)) return false; // held in place, or holding someone
    const map = PathEngine.reachable(run.level, companion.col, companion.row, {
      blockedKeys: Queries.occupiedCellKeys(run, companion),
      avoidKeys: Traps.avoidKeys(run, companion),
      entity: companion,
    });
    let best = null;
    HexGrid.neighbors(c.col, c.row).forEach((n) => {
      const r = map.get(HexGrid.key(n.col, n.row));
      if (r && Level.getCell(run.level, n.col, n.row) && (!best || r.cost < best.cost)) best = r;
    });
    if (!best) return false; // no way: it stays and catches up when it can
    let moved = false;
    for (const p of best.path.slice(1, 1 + (maxSteps || 2))) { // (path[0] is where it stands)
      G().EnemyTurn.arrive(run, companion, p.col, p.row);
      moved = true;
      if (!companion.alive) break; // (a trap)
    }
    return moved;
  }

  /** Full HP and Mana, its negative statuses cured (the Fountain of Life, when the character drinks). */
  function restore(run) {
    const companion = of(run);
    if (!companion) return false;
    const { Stats, StatusEngine } = G();
    StatusEngine.cleanse(run, companion);
    companion.hp = Stats.maxHp(companion);
    companion.mana = Stats.maxMana(companion);
    companion.manaFrac = 0;
    return true;
  }

  /** What the hero keeps of the companion (run-snapshot.js), or null. */
  function toRef(run) {
    const companion = of(run);
    return companion ? { typeId: companion.typeId, hp: companion.hp } : null;
  }

  /** The companion of a hero's record `ref`, back next to the character (a floor started again from the hero). Ignored if its type is unknown. */
  function fromRef(run, ref) {
    if (!ref || typeof ref !== 'object' || !G().EnemiesData[ref.typeId]) return null;
    return join(run, ref.typeId, { hp: typeof ref.hp === 'number' ? ref.hp : undefined, silent: true });
  }

  /** DISMISS_COMPANION command: the player sends the companion away (its sheet, after a confirmation). Free, in combat too. */
  function dismissCompanion(run) {
    if (run.status !== 'playing') return { ok: false };
    return { ok: dismiss(run) };
  }

  window.Game.Companion = { of, join, dismiss, follow, placeNear, restore, toRef, fromRef };
  window.Game.Commands = Object.assign(window.Game.Commands || {}, { dismissCompanion });
})();
