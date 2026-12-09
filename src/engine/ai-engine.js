/**
 * ai-engine.js
 *
 * Enemy decision making: given the state of the run, what should this enemy do
 * with the seconds it has left? Returns a description of ONE decision; it
 * never moves, attacks or logs anything (engine/commands.js carries the
 * decision out). Same logic for melee and ranged enemies: if an attack is
 * possible it WILL attack; what is optional is how the leftover seconds are
 * spent (a bow retreats to the furthest cell it can still shoot from).
 *
 * Depends on: hex-grid.js, path-engine.js, movement-rules.js, level-model.js, fog-of-war.js, stats-engine.js, queries.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  /** Cells of the level the mover can walk to (by what it can enter and what that costs), never through another creature. */
  function reachableFrom(run, mover, maxCost) {
    return G().PathEngine.reachable(run.level, mover.col, mover.row, {
      maxCost,
      blockedKeys: G().Queries.occupiedCellKeys(run, mover),
      avoidKeys: G().CellEffects.hostileKeys(run, mover), // it keeps out of the effects of the other side
      preferAvoidKeys: G().Traps.avoidKeys(run, mover), // and of the traps it knows, unless there is no other way
      entity: mover,
    });
  }

  function canAttackFrom(run, mover, weapon, target, col, row) {
    return G().HexGrid.distance(col, row, target.col, target.row) <= weapon.rangeCells
      && G().FogOfWar.hasLineOfSight(run.level, col, row, target.col, target.row, G().Stats.los(mover));
  }

  /**
   * One step along the cheapest path to a cell from which `mover` could attack `target` (in range and in sight).
   * It follows the real paths of the level, so it goes round walls and takes the cost of the terrain into account.
   * If no such cell can be reached, it walks toward the reachable cell that is nearest to the target; if it is
   * already there, null (it stays).
   */
  function stepAlongPathToward(run, mover, weapon, target) {
    const { HexGrid, Movement } = G();
    const reachable = reachableFrom(run, mover, Infinity);
    let goal = null;
    let fallback = null;
    reachable.forEach((entry, key) => {
      const [col, row] = key.split(',').map(Number);
      const dist = HexGrid.distance(col, row, target.col, target.row);
      const risky = entry.viaAvoided ? 1 : 0; // a way through a trap only if there is no other
      if (canAttackFrom(run, mover, weapon, target, col, row)) {
        // a way that keeps out of the traps first; then the cheapest; among equal costs the furthest from the target (a bow stays back)
        if (!goal || risky < goal.risky || (risky === goal.risky && (entry.cost < goal.cost || (entry.cost === goal.cost && dist > goal.dist)))) goal = { entry, cost: entry.cost, dist, risky };
      }
      if (!fallback || risky < fallback.risky || (risky === fallback.risky && (dist < fallback.dist || (dist === fallback.dist && entry.cost < fallback.cost)))) fallback = { entry, cost: entry.cost, dist, risky };
    });
    const chosen = goal || fallback;
    if (!chosen || chosen.entry.path.length < 2) return null;
    const next = chosen.entry.path[1];
    const cell = G().Level.getCell(run.level, next.col, next.row);
    return { col: next.col, row: next.row, moveCost: Movement.enterCost(mover, cell) };
  }

  /**
   * Given that `mover` can already attack `target` from its current cell, finds
   * the best cell to retreat to (or stay at) using at most `movementBudget`
   * seconds, among cells that would STILL let it attack (in range and in
   * sight) — preferring the one furthest from the target. The current cell
   * (cost 0) is always a candidate, so a melee weapon naturally stays put.
   */
  function bestAttackPositionWithinBudget(run, mover, weapon, target, movementBudget) {
    const reachable = reachableFrom(run, mover, movementBudget);
    let best = null;
    reachable.forEach((entry, key) => {
      const [col, row] = key.split(',').map(Number);
      const dist = G().HexGrid.distance(col, row, target.col, target.row);
      if (!canAttackFrom(run, mover, weapon, target, col, row) || entry.viaAvoided) return; // it does not step back onto a trap
      if (!best || dist > best.dist || (dist === best.dist && entry.cost < best.cost)) {
        best = { col, row, cost: entry.cost, dist, path: entry.path };
      }
    });
    return best;
  }

  /**
   * For an enemy that can't attack from where it is: prefers a neighbor cell it
   * could attack FROM (in range and in sight) — the furthest such cell — and
   * otherwise follows the path toward the nearest place it can attack from.
   */
  function bestKitingRepositionMove(run, mover, weapon, target) {
    const { HexGrid, Movement, Level } = G();
    const blocked = G().Queries.occupiedCellKeys(run, mover);
    const danger = G().Queries.dangerKeys(run, mover); // a neighbour with a trap it knows (or an effect of the other side) is no place to step to
    const spots = HexGrid.neighbors(mover.col, mover.row)
      .filter((n) => !blocked.has(HexGrid.key(n.col, n.row)) && !danger[HexGrid.key(n.col, n.row)])
      .map((n) => ({ n, cell: Level.getCell(run.level, n.col, n.row) }))
      .filter(({ n, cell }) => Movement.canEnter(mover, cell) && canAttackFrom(run, mover, weapon, target, n.col, n.row))
      .map(({ n, cell }) => ({ col: n.col, row: n.row, moveCost: Movement.enterCost(mover, cell), dist: HexGrid.distance(n.col, n.row, target.col, target.row) }));
    if (spots.length > 0) {
      spots.sort((a, b) => (b.dist - a.dist) || (a.moveCost - b.moveCost)); // furthest-while-still-attackable first, the cheaper to enter among equals
      return spots[0];
    }
    return stepAlongPathToward(run, mover, weapon, target);
  }

  /**
   * The step out of a cell effect of the other side that `mover` stands in (design-doc §9): it does not stay there to suffer it. Among the cells
   * it can reach outside every such effect (and not through a trap it knows), the one from which it could still attack `target`, else the
   * nearest; the first step of the way there (the way keeps out of the effects, so one step is enough to be out). Null when its cell is safe,
   * or no safe cell can be reached, or the step does not fit `budget`.
   */
  function escapeStep(run, mover, weapon, target, budget) {
    const { HexGrid, Movement, Level } = G();
    const own = HexGrid.key(mover.col, mover.row);
    if (!G().CellEffects.hostileKeys(run, mover)[own]) return null;
    let best = null;
    reachableFrom(run, mover, Infinity).forEach((entry, key) => {
      if (key === own || entry.viaAvoided) return;
      const [col, row] = key.split(',').map(Number);
      const attack = weapon && target && canAttackFrom(run, mover, weapon, target, col, row) ? 0 : 1;
      if (!best || attack < best.attack || (attack === best.attack && entry.cost < best.cost)) best = { entry, attack, cost: entry.cost };
    });
    if (!best || best.entry.path.length < 2) return null;
    const next = best.entry.path[1];
    const moveCost = Movement.enterCost(mover, Level.getCell(run.level, next.col, next.row));
    return moveCost <= budget ? { col: next.col, row: next.row, moveCost } : null;
  }

  /**
   * One decision for `enemy` with `budget` seconds left:
   *   { type: 'attack' }                          attack from where it stands
   *   { type: 'reposition_attack', path, cost }   walk `path` (path[0] is its own cell), then attack
   *   { type: 'step', col, row, moveCost, blockedLos }   one step toward a better cell
   *   { type: 'break_free' }                      held in place and cannot attack: spend the time getting free
   *   { type: 'none', blockedLos }                nothing useful to do this turn
   * `blockedLos` is true when the target is in range but a wall is in the way.
   */
  /** The abilities `enemy` has (its data's list), as ability records. */
  function abilitiesOf(enemy) {
    const data = G().EnemiesData[enemy.typeId];
    const ids = enemy.abilities || (data && data.abilities) || [];
    return ids.map((id) => G().AbilitiesData[id]).filter(Boolean);
  }

  const hasEffect = (a, type) => (a.effects || []).some((e) => e.type === type);
  const hasStatus = (e, id) => (e.statuses || []).some((s) => s.id === id);

  /**
   * Whether `enemy`, after holding the Mana of the concentration `a`, could still pay each of its other abilities with a cost (design-doc §9: a war cry
   * must not leave an orc unable to charge).
   */
  function leavesEnough(enemy, a) {
    const { AbilityEngine: A, Stats } = G();
    const left = Stats.maxMana(enemy) - A.manaCost(enemy, a);
    return abilitiesOf(enemy).every((o) => o === a || o.kind !== 'active' || A.manaCost(enemy, o) <= left);
  }

  /**
   * The ability `enemy` uses now, or null (roadmap-specs B.8, steps 2 and 3): a heal on the most wounded of its side at 60% or less; otherwise the first of
   * its abilities, in the order of its data, that has a fitting target: a summon if it has fewer than 2 of its own; a status or damage on its target (a
   * status it already has, or a grab on one already held, is skipped; break_concentration only on one who concentrates); an area around itself with the
   * target in it; a boost on itself if not already on. Only what it can pay (Mana, cooldown, the seconds left). Returns `{ abilityId, target, seconds }`.
   * An ally of the character (the companion) chooses the same way, for its side (its heals go on the character and on itself), but never summons and spends
   * an area (around itself or on a cell) only when it takes in 2 foes or more (roadmap Fase 12); there is no friendly fire (the areas take the other side only).
   */
  function chooseAbility(run, enemy, budget, target) {
    const { AbilityEngine: A, HexGrid, Stats } = G();
    const usable = abilitiesOf(enemy).filter((a) => a.kind === 'active' && A.blocker(run, enemy, a.id) === null);
    const isCharge = (a) => hasEffect(a, 'charge');
    const chargeRun = (a) => (isCharge(a) ? A.chargePath(run, enemy, target, a) : null); // the run of a Charge at its target: its seconds are its cost
    const secondsOf = (a) => (isCharge(a) ? (chargeRun(a) ? chargeRun(a).cost : null) : A.secondsOf(enemy, a));
    const fits = (a) => { const s = secondsOf(a); return s !== null && s <= budget; };
    const go = (a, t) => ({ abilityId: a.id, target: t, seconds: secondsOf(a) });
    // 2. heal
    for (const a of usable.filter((x) => hasEffect(x, 'heal') && fits(x))) {
      const wounded = (a.target === 'ally' ? A.enemyTargets(run, enemy, a) : [enemy])
        .filter((f) => f.hp <= Stats.maxHp(f) * 0.6).sort((x, y) => x.hp / Stats.maxHp(x) - y.hp / Stats.maxHp(y))[0];
      if (wounded) return go(a, a.target === 'ally' ? { enemyId: wounded.id } : null);
    }
    // 3. the others, in the order of the data
    for (const a of usable.filter((x) => !hasEffect(x, 'heal') && fits(x))) {
      if (hasEffect(a, 'summon')) {
        if (enemy.ally) continue; // an ally of the character never summons (one companion at a time, roadmap Fase 12)
        const own = run.enemies.filter((e) => e.alive && e.summoner === enemy.id).length;
        if (own < 2) return go(a, null); // (it appears next to the caster)
        continue;
      }
      const statusOf = (a.effects || []).find((e) => e.type === 'status' && !e.self);
      const grab = (a.effects || []).find((e) => e.type === 'contest');
      if (a.target === 'enemy') {
        if (!A.enemyTargets(run, enemy, a).includes(target)) continue; // (a Charge: only a target it can run at, 3–6 cells by the shortest way)
        if ((a.effects || []).every((e) => e.type === 'break_concentration') && !(target.conc || []).length) continue; // (only to break: only on one who concentrates)
        if (statusOf && !hasEffect(a, 'damage') && !hasEffect(a, 'weapon_attack') && hasStatus(target, statusOf.status)) continue;
        if (grab && hasStatus(target, grab.status)) continue;
        return go(a, { enemyId: target === run.character ? 'character' : target.id });
      }
      if (a.target === 'self' && a.area) {
        const hit = A.affected(run, enemy, a, null);
        if (hit.includes(target) && (!enemy.ally || hit.length >= 2)) return go(a, null); // the companion spends an area only on 2 foes or more
        continue;
      }
      if (a.target === 'self') {
        const own = (a.effects || []).find((e) => e.type === 'status' && e.self);
        if (own && hasStatus(enemy, own.status)) continue;
        if (a.concentration && !leavesEnough(enemy, a)) continue; // a concentration that would leave no Mana for its other abilities: not started
        return go(a, null);
      }
      if (a.target === 'cell' && HexGrid.distance(enemy.col, enemy.row, target.col, target.row) <= A.rangeOf(enemy, a) && A.cellIsValid(run, enemy, a, target.col, target.row)) {
        if (enemy.ally && a.area && A.affected(run, enemy, a, { col: target.col, row: target.row }).length < 2) continue; // (as above)
        return go(a, { col: target.col, row: target.row });
      }
    }
    return null;
  }

  /**
   * For a CASTER (data `aiBehavior: 'caster'`): the reach of the spell it would cast at a target, as the weapon the movement keeps in range of, so that it
   * stays as far as it can while still able to cast (the kiting of the archer). Null when it has no such spell it can use (now, or after its cooldown).
   */
  function castingReach(run, enemy) {
    const data = G().EnemiesData[enemy.typeId];
    if (!data || data.aiBehavior !== 'caster') return null;
    const { AbilityEngine: A } = G();
    const ready = (a) => { const b = A.blocker(run, enemy, a.id); return b === null || /^Cooldown/.test(b); }; // (a spell that only waits for its cooldown still counts)
    const spell = abilitiesOf(enemy).find((a) => a.kind === 'active' && a.target === 'enemy' && ready(a) && typeof a.range === 'number');
    if (!spell) return null;
    return { rangeCells: spell.range, speedSeconds: A.secondsOf(enemy, spell), handling: 'light', damageDice: { count: 1, sides: 1 } };
  }

  function chooseAction(run, enemy, weapon, budget, foe) {
    const { Stats, Rules } = G();
    const target = foe || run.character; // who it goes for (engine/enemy-turn.js: the character or one of its allies; for an ally, an enemy)
    const dist = G().HexGrid.distance(enemy.col, enemy.row, target.col, target.row);
    const canSee = G().FogOfWar.hasLineOfSight(
      run.level, enemy.col, enemy.row, target.col, target.row, Stats.los(enemy),
    );
    const seconds = Stats.attackSeconds(enemy, weapon);
    const rooted = Stats.hasFlag(enemy, 'root'); // held in place: it can still attack from where it stands, but frees itself rather than move
    const pinned = G().SpecialStates.cannotMove(run, enemy); // held in place, or holding someone (design-doc §3): no step, no repositioning

    // Frightened (design-doc §3): it spends its time getting away from who scared it; cornered, it strikes with its plain attack (the malus is in the blow).
    if (Stats.hasFlag(enemy, 'frightened')) {
      const S = G().SpecialStates;
      const source = S.fearSource(run, enemy);
      const away = !pinned && source ? S.fleeStep(run, enemy, source, budget) : null;
      if (away) return { type: 'step', col: away.col, row: away.row, moveCost: away.cost, blockedLos: false };
      if (dist <= weapon.rangeCells && canSee && budget >= seconds) return { type: 'attack' };
      return { type: 'none', blockedLos: false };
    }

    // 1b. Standing in an effect of the other side (burning ground, caltrops): out of it first, toward a cell it can still attack from
    if (!pinned) {
      const out = escapeStep(run, enemy, weapon, target, budget);
      if (out) return { type: 'step', col: out.col, row: out.row, moveCost: out.moveCost, blockedLos: false };
    }

    // 2–3. Its abilities (an ally of the character too: the companion's, roadmap Fase 12)
    {
      const pick = chooseAbility(run, enemy, budget, target);
      if (pick) return Object.assign({ type: 'ability', blockedLos: false }, pick);
      const data = G().EnemiesData[enemy.typeId] || {};
      if (data.aiBehavior === 'caster') {
        // A caster that casts nothing now (its spell waits for its cooldown, or no Mana) never walks in to strike (roadmap-specs B.8, step 6): too close,
        // it steps back to its keepDistance; out of reach of its spell, it moves into it (as the archer with its bow); otherwise it waits. Its weapon
        // only from where it stands: cornered, with its foe in reach. (Before, it stepped back, then in to strike, then back: its turn spent in between.)
        const keep = data.keepDistance || 0;
        if (keep && !pinned && dist < keep) {
          const away = G().SpecialStates.fleeStep(run, enemy, target, budget);
          if (away) return { type: 'step', col: away.col, row: away.row, moveCost: away.cost, blockedLos: false };
        }
        const reach = castingReach(run, enemy);
        if (reach && !pinned && !(dist <= reach.rangeCells && canSee)) {
          const step = bestKitingRepositionMove(run, enemy, reach, target);
          if (step && step.moveCost <= budget) return { type: 'step', col: step.col, row: step.row, moveCost: step.moveCost, blockedLos: false };
        }
        if (dist <= weapon.rangeCells && canSee && budget >= seconds) return { type: 'attack' };
        if (rooted && budget >= Rules.breakFreeSeconds) return { type: 'break_free', blockedLos: false };
        return { type: 'none', blockedLos: false };
      }
    }

    if (dist <= weapon.rangeCells && canSee && budget >= seconds) {
      // Only who SHOOTS steps back to strike from as far as it can (the archer); a melee weapon, even a long one, strikes from where it stands
      // (an acid slime's pseudopod: it does not dance back out of the character's reach, design-doc §9).
      if (pinned || G().CombatEngine.isMelee(weapon)) return { type: 'attack' };
      const spot = bestAttackPositionWithinBudget(run, enemy, weapon, target, budget - seconds);
      if (spot.cost > 0 && spot.path && spot.path.length > 1) {
        return { type: 'reposition_attack', path: spot.path, cost: spot.cost };
      }
      return { type: 'attack' };
    }

    const blockedLos = dist <= weapon.rangeCells && !canSee;
    if (rooted) return budget >= Rules.breakFreeSeconds ? { type: 'break_free', blockedLos } : { type: 'none', blockedLos };
    if (pinned) return { type: 'none', blockedLos }; // holding someone: it stays where it is (nothing to break free from)
    const step = bestKitingRepositionMove(run, enemy, weapon, target);
    if (!step || step.moveCost > budget) return { type: 'none', blockedLos };
    return { type: 'step', col: step.col, row: step.row, moveCost: step.moveCost, blockedLos };
  }

  /**
   * One step of the search of an enemy that lost sight of the character (design-doc §4): first to where it last saw it, then, from there,
   * to cells within Rules.awareness.searchRadiusCells of that place that it does not see right now, one after the other, drawn with the
   * run's generator (its current goal is kept in `enemy.searchGoal`, so a saved game goes on with the same one). Returns
   * `{ col, row, moveCost }`, or null when it cannot or need not move (held in place, frightened, nowhere left to look, not enough time).
   */
  function searchStep(run, enemy, budget) {
    const { HexGrid, Stats, Rules, FogOfWar, Movement, Level, Mode, Rng } = G();
    if (G().SpecialStates.cannotMove(run, enemy) || Stats.hasFlag(enemy, 'frightened')) return null;
    const center = Mode.lastKnownPosition(run, enemy);
    const at = (p) => p && p.col === enemy.col && p.row === enemy.row;
    const reachable = reachableFrom(run, enemy, Infinity);
    reachable.forEach((entry, key) => { if (entry.viaAvoided) reachable.delete(key); }); // it does not look anywhere that is a trap, or only reachable through one
    const own = HexGrid.key(enemy.col, enemy.row);

    if (enemy.searchGoal && (at(enemy.searchGoal) || !reachable.has(HexGrid.key(enemy.searchGoal.col, enemy.searchGoal.row)))) enemy.searchGoal = null;
    let goal = enemy.searchGoal;
    if (!goal && !enemy.searched) {
      const toCenter = reachable.get(HexGrid.key(center.col, center.row));
      if (toCenter && !at(center)) goal = center; // on the way to the last known position
      else enemy.searched = true; // there (or it cannot get there): it looks around
    }
    if (!goal) {
      const near = [];
      reachable.forEach((entry, key) => {
        if (key === own) return;
        const [col, row] = key.split(',').map(Number);
        if (HexGrid.distance(col, row, center.col, center.row) > Rules.awareness.searchRadiusCells) return;
        near.push({ col, row, unseen: !FogOfWar.hasLineOfSight(run.level, enemy.col, enemy.row, col, row, Stats.los(enemy)) });
      });
      const unseen = near.filter((c) => c.unseen);
      const pool = unseen.length > 0 ? unseen : near;
      if (pool.length === 0) return null;
      const chosen = Rng.pick(run.rng, pool);
      goal = { col: chosen.col, row: chosen.row };
      enemy.searchGoal = goal;
    }
    const entry = reachable.get(HexGrid.key(goal.col, goal.row));
    if (!entry || entry.path.length < 2) return null;
    const next = entry.path[1];
    const moveCost = Movement.enterCost(enemy, Level.getCell(run.level, next.col, next.row));
    return moveCost <= budget ? { col: next.col, row: next.row, moveCost } : null;
  }

  const MOVING_EFFECTS = ['teleport', 'charge']; // abilities that move their user

  /**
   * What `enemy` can do RIGHT NOW against `target` without moving (design-doc §4, the ambush): an ability (chosen as in its turn, with no limit of seconds,
   * skipping those that move it) or else an attack with its weapon from where it stands. `{ type: 'ability', abilityId, target } | { type: 'attack' }`, or null
   * when nothing reaches. The reach of an ambush is therefore the reach of what the creature can use at that moment (Mana, cooldowns, line of sight).
   */
  function actionInPlace(run, enemy, target) {
    const { EntityModel, AbilitiesData } = G();
    const ability = chooseAbility(run, enemy, Infinity, target);
    if (ability && !(AbilitiesData[ability.abilityId].effects || []).some((e) => MOVING_EFFECTS.includes(e.type))) {
      return { type: 'ability', abilityId: ability.abilityId, target: ability.target };
    }
    const weapon = EntityModel.activeWeapon(enemy);
    if (weapon && canAttackFrom(run, enemy, weapon, target, enemy.col, enemy.row)) return { type: 'attack' };
    return null;
  }

  window.Game.Ai = { leavesEnough, chooseAction, chooseAbility, abilitiesOf, searchStep, actionInPlace };
})();
