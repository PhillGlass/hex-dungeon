/**
 * ability-engine.js
 *
 * Using an ability (design-doc §6, roadmap-specs B.5): what can block it, how many seconds it costs, which targets are valid and which creatures an
 * area touches, its cooldown, and the command USE_ABILITY. What the effects do is engine/effects-engine.js.
 *   - Blockers, in order (each with its reason): not learned, not the character's turn, stunned, not available yet (an effect whose mechanics come
 *     in a later sub-step), a requirement of the hands/Body (engine/requirements.js), rooted (Dash), on cooldown, not enough Mana, not enough time.
 *   - Seconds: a number, or 'weapon' | 'weapon±N' (the attack of Hand 1, already scaled by Strength or Agility), 'shield' | 'shield+N', 'both-1'
 *     (the two hands' attacks minus 1 s); slowed makes every one longer.
 *   - Cooldown: N_eff turns of rest after the turn of use (it starts at N_eff+1: the turn of use does not count); it goes down by one at the start
 *     of every turn of its owner, in combat and out (design-doc §4); the Fountain and a new life clear it.
 * Depends on: data/abilities-data.js, effects-engine, requirements, stats-engine, skill-tree-engine, queries, turn-flow, mode-engine, hex-grid,
 * fog-of-war, level, movement-rules, event-log.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const round1 = (n) => Math.round(n * 10) / 10;
  const data = (id) => G().AbilitiesData[id] || null;

  // --- seconds ---------------------------------------------------------------------------------------------------------------------------------------

  /**
   * Seconds `ability` costs `entity` now, or null when the hands cannot give it a time (no weapon for a weapon ability). A weapon ability takes the
   * time of the attack before its last steps (Stats.attackSecondsBase), adds or takes off its own seconds, then the minimum of 1 s and slowed
   * (Stats.finishSeconds, design-doc §4): a Swift Strike at the minimum costs 1 s, 1.25 s while slowed.
   */
  function secondsOf(entity, ability) {
    const { Stats, Requirements, EntityModel, AbilityEffects: Effects } = G();
    const s = ability.seconds;
    if (typeof s === 'number') return round1(s * Stats.timeMult(entity));
    const m = /^(weapon|shield|both)([+-]\d+)?$/.exec(s || '');
    if (!m) return null; // 'path' (Charge) comes with its sub-step
    const extra = m[2] ? Number(m[2]) : 0;
    let base;
    if (m[1] === 'weapon') {
      const w = Requirements.hand1Attack(entity);
      if (!w) return null;
      base = Stats.attackSecondsBase(entity, w, 'hand1');
    } else if (m[1] === 'shield') {
      const w = Effects.weaponFor(entity, { weapon: 'shield' });
      if (!w) return null;
      base = Stats.attackSecondsBase(entity, w);
    } else {
      const a = EntityModel.activeWeapon(entity, 'hand1');
      const b = EntityModel.activeWeapon(entity, 'hand2');
      if (!a || !b) return null;
      base = Stats.attackSecondsBase(entity, a, 'hand1') + Stats.attackSecondsBase(entity, b, 'hand2', true); // (in Twin Strike Hand 2 follows Hand 1)
    }
    return Stats.finishSeconds(entity, base + extra);
  }

  // --- targets and area ----------------------------------------------------------------------------------------------------------------------------

  /** Range of `ability` in cells for `entity` ('weapon': the reach of the attack of Hand 1). */
  function rangeOf(entity, ability) {
    if (ability.range === 'weapon') {
      const w = G().Requirements.hand1Attack(entity);
      return w ? w.rangeCells || 1 : 0;
    }
    return ability.range || 0;
  }

  const visibleCell = (run, col, row) => G().FogOfWar.stateOf(run.fog, col, row) === 'visible';

  const chargeOf = (ability) => (ability.effects || []).find((e) => e.type === 'charge') || null;

  /**
   * The run of a Charge of the character at `enemy`: the cheapest walk it can afford now to a free cell next to the enemy, if that walk is of
   * `minCells`–`maxCells` steps, as `{ path, cost, cells }` (path without the starting cell), or null when there is none.
   */
  function chargePath(run, entity, enemy, ability) {
    const { HexGrid, Queries } = G();
    const ch = chargeOf(ability);
    if (!ch || !enemy) return null;
    // the character's own reach (its seconds, its known traps); an enemy's: the cells it can walk, the others in the way (design-doc §9: an orc charges)
    const map = entity === run.character ? Queries.reachableCellsForCharacter(run)
      : G().PathEngine.reachable(run.level, entity.col, entity.row, { blockedKeys: Queries.occupiedCellKeys(run, entity), entity });
    // The shortest way to it (no going round it to run longer): a Charge is possible only if that way is 3–6 cells.
    let best = null;
    HexGrid.neighbors(enemy.col, enemy.row).forEach((n) => {
      const e = map.get(HexGrid.key(n.col, n.row));
      if (!e) return;
      const cells = e.path.length - 1;
      if (!best || e.cost < best.cost || (e.cost === best.cost && cells < best.cells)) best = { path: e.path.slice(1), cost: e.cost, cells };
    });
    return best && best.cells >= ch.minCells && best.cells <= ch.maxCells ? best : null;
  }

  /** The enemies `ability` can target now (alive, seen, in range; for a Charge, those it can run at). */
  function enemyTargets(run, entity, ability) {
    const { HexGrid } = G();
    const unseen = (e) => (entity === run.character || entity.ally) && G().Stealth.isHidden(e); // the character's side cannot aim at one lying hidden
    if (chargeOf(ability)) {
      if (entity === run.character) return run.enemies.filter((e) => e.alive && !unseen(e) && visibleCell(run, e.col, e.row) && chargePath(run, entity, e, ability));
      return foesOf(run, entity).filter((e) => seesCell(run, entity, e.col, e.row) && chargePath(run, entity, e, ability)); // (an enemy running at the character)
    }
    const range = rangeOf(entity, ability);
    const list = ability.target === 'ally' ? friendsOf(run, entity) : foesOf(run, entity);
    const near = ability.minRange || 0; // (a rock is not thrown at arm's length)
    return list.filter((e) => { const d = HexGrid.distance(entity.col, entity.row, e.col, e.row); return !unseen(e) && seesCell(run, entity, e.col, e.row) && d <= range && d >= near; });
  }

  /** True if `ability` (a cell target) can be aimed at `col,row`: seen, in range; for a teleport also free and walkable. */
  function cellIsValid(run, entity, ability, col, row) {
    const { HexGrid, Level, Movement, Queries } = G();
    const cell = Level.getCell(run.level, col, row);
    if (!cell || !seesCell(run, entity, col, row)) return false;
    const d = HexGrid.distance(entity.col, entity.row, col, row);
    if (d > rangeOf(entity, ability) || d < (ability.minRange || 0)) return false;
    if ((ability.effects || []).some((e) => e.type === 'teleport' || e.type === 'summon')) {
      if (col === entity.col && row === entity.row) return false;
      return Movement.canEnter(entity, cell) && !Queries.occupiedCellKeys(run, entity).has(HexGrid.key(col, row));
    }
    return true;
  }

  // The six directions of the sides (axial), counter-clockwise from the east. A CONE (design-doc §6) lies between two of them, `dir` and `dir+1`: at
  // distance k it has the k+1 cells between them (2, 3 and 4 cells for k = 1, 2, 3); its GUIDE is the cell at distance 2 on its axis, the
  // vertex of the character's hexagon it points to.
  const AXIAL = [{ q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 }, { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 }];
  const fromAxial = (a, steps) => G().HexGrid.axialToOffset(steps.reduce((q, s) => q + AXIAL[s[0]].q * s[1], a.q), steps.reduce((r, s) => r + AXIAL[s[0]].r * s[1], a.r));

  /** The cells of the cone `dir` (0–5) from `col,row` that exist on the level. */
  function coneCells(run, col, row, dir) {
    const a = G().HexGrid.offsetToAxial(col, row);
    const next = (dir + 1) % 6;
    const out = [];
    for (let k = 1; k <= 3; k += 1) {
      for (let i = 0; i <= k; i += 1) {
        const p = fromAxial(a, [[dir, k - i], [next, i]]);
        if (G().Level.getCell(run.level, p.col, p.row)) out.push(p);
      }
    }
    return out;
  }

  /** The guide cell of the cone `dir` (its axis at distance 2), or null when it is off the level (that cone cannot be chosen). */
  function coneGuide(run, col, row, dir) {
    const p = fromAxial(G().HexGrid.offsetToAxial(col, row), [[dir, 1], [(dir + 1) % 6, 1]]);
    return G().Level.getCell(run.level, p.col, p.row) ? p : null;
  }

  /** True if `caster` sees `col,row` (the character: a visible cell; an enemy: its line of sight). An area hits nobody behind a wall. */
  function seesCell(run, caster, col, row) {
    if (caster === run.character) return visibleCell(run, col, row);
    return G().FogOfWar.hasLineOfSight(run.level, caster.col, caster.row, col, row, G().Stats.los(caster));
  }

  /** The cells within `radius` of `col,row` that exist on the level (without the centre if `center` is false). */
  function areaCells(run, col, row, radius, center) {
    const cells = [];
    for (let c = col - radius - 1; c <= col + radius + 1; c += 1) {
      for (let r = row - radius - 1; r <= row + radius + 1; r += 1) {
        const d = G().HexGrid.distance(col, row, c, r);
        if (d <= radius && (center || d > 0) && G().Level.getCell(run.level, c, r)) cells.push({ col: c, row: r });
      }
    }
    return cells;
  }

  /** The hostile creatures within `radius` of `col,row` (without the centre if `center` is false). */
  function hostilesAround(run, caster, col, row, radius, center) {
    const { HexGrid } = G();
    return foesOf(run, caster).filter((e) => {
      if (!e.alive) return false;
      const d = HexGrid.distance(col, row, e.col, e.row);
      return d <= radius && (center || d > 0);
    });
  }

  /** The creatures `ability` touches when aimed at `target` (`{ enemyId }`, `{ col, row }` or null for the caster). */
  /** The other side of `caster`: for the character and its allies the enemies, for an enemy the character and its allies (alive). */
  function foesOf(run, caster) {
    if (caster === run.character || caster.ally) return run.enemies.filter((e) => e.alive);
    return [run.character].concat(run.allies || []).filter((e) => e.alive);
  }
  /** The side of `caster` (itself included). */
  function friendsOf(run, caster) {
    if (caster === run.character || caster.ally) return [run.character].concat(run.allies || []).filter((e) => e.alive);
    return run.enemies.filter((e) => e.alive);
  }
  const creatureIn = (list, id) => list.find((x) => x.id === id) || null;

  function affected(run, entity, ability, target) {
    const foes = foesOf(run, entity);
    if (ability.target === 'self' && ability.area === 'cone') {
      if (!target || !Number.isInteger(target.dir)) return [];
      const keys = new Set(coneCells(run, entity.col, entity.row, target.dir).filter((p) => seesCell(run, entity, p.col, p.row)).map((p) => G().HexGrid.key(p.col, p.row)));
      return foes.filter((e) => keys.has(G().HexGrid.key(e.col, e.row)));
    }
    if (ability.target === 'self') return ability.area ? hostilesAround(run, entity, entity.col, entity.row, ability.area.radius, ability.area.center) : [];
    if (ability.target === 'enemy') {
      if (target && Array.isArray(target.enemyIds)) return foes.filter((x) => target.enemyIds.includes(x.id)); // a volley: each one once
      const e = creatureIn(foes, target && target.enemyId);
      return e ? [e] : [];
    }
    if (ability.target === 'ally') { // a heal on one of its own side (itself too)
      const f = creatureIn(friendsOf(run, entity), target && target.enemyId);
      return f ? [f] : [];
    }
    if (ability.target === 'cell' && target && ability.area) return hostilesAround(run, entity, target.col, target.row, ability.area.radius, ability.area.center);
    return [];
  }


  // --- blockers -------------------------------------------------------------------------------------------------------------------------------------

  /** Why `entity` cannot cast anything now, whoever pays for it (the moment, its state), or null: what an ability and an item that casts share. */
  function stateBlocker(run, entity, ability) {
    const { Stats, AbilityEffects: Effects } = G();
    if (run.status !== 'playing' || !entity.alive) return 'Not now';
    if (entity.isPlayerControlled && run.mode === 'combat' && run.turnEngine.phase !== 'character') return 'Not your turn';
    if (Stats.hasFlag(entity, 'stun')) return 'Stunned';
    if (Stats.hasFlag(entity, 'frightened')) return 'Frightened'; // a frightened creature uses no abilities (nor a wand, nor a flask)
    if (!Effects.isSupported(ability)) return 'Not available yet';
    return null;
  }

  /** Why `entity` cannot use `abilityId` now, or null (roadmap-specs B.5). The target is checked by `use`. */
  function blocker(run, entity, abilityId) {
    const { Stats, Requirements, SkillTree, TurnEngine } = G();
    const ability = data(abilityId);
    if (!ability || ability.kind !== 'active') return 'Unknown ability';
    if (entity.isPlayerControlled && !ability.enemyOnly && !SkillTree.isLearned(entity, abilityId)) return 'Not learned';
    const state = stateBlocker(run, entity, ability);
    if (state) return state;
    if (ability.requires && !Requirements.check(entity, ability.requires, run)) return Requirements.message(ability.requires);
    if ((ability.effects || []).some((e) => e.type === 'teleport' || e.type === 'charge') && Stats.hasFlag(entity, 'root')) return 'Rooted';
    if ((ability.effects || []).some((e) => e.type === 'teleport' || e.type === 'charge') && G().SpecialStates.isHolding(run, entity)) return 'Holding'; // whoever holds someone does not move
    if ((ability.effects || []).some((e) => e.type === 'teleport' || e.type === 'charge') && G().Load.isOverloaded(run, entity)) return 'Too heavy to move';
    if ((ability.effects || []).some((e) => e.type === 'contest' && e.status === 'grabbed')) { // a grab: one at a time, and not from the ground
      if (G().SpecialStates.isHolding(run, entity)) return 'Already holding';
      if (Stats.hasFlag(entity, 'prone')) return 'On the ground';
    }
    const cdTurns = turnsLeft(entity, abilityId);
    if (cdTurns > 0) return `Cooldown ${cdTurns}`;
    if ((entity.mana || 0) < manaCost(entity, ability)) return 'Not enough Mana';
    if (chargeOf(ability)) return enemyTargets(run, entity, ability).length > 0 ? null : 'No one to charge'; // a Charge costs the run it makes: lit only when there is one to run at (3–6 cells, in the seconds left)
    const seconds = secondsOf(entity, ability);
    if (seconds === null) return Requirements.message(ability.requires || 'melee');
    if (entity === run.character && run.mode === 'combat' && !TurnEngine.canAfford(run.turnEngine, seconds)) return 'Not enough time'; // (an enemy's seconds are its budget: the AI checks them)
    return null;
  }

  // --- cooldowns ------------------------------------------------------------------------------------------------------------------------------------

  /**
   * The Mana `ability` costs `entity` (design-doc §6): its base cost × (1 + mod / divisor), the modifier of the ability's attribute and the divisor of
   * its branch (Rules.manaCostDivisor: 30, 10 for Intelligence), rounded, at least 1; a cost of 0 stays 0, `manaFixed` keeps the base. What is paid,
   * what a concentration holds, what every card and button shows.
   */
  function manaCost(entity, ability) {
    const base = (ability && ability.mana) || 0;
    if (base <= 0 || ability.manaFixed) return base;
    const { Stats, Rules } = G();
    const attr = ability.attr || 'strength';
    return Math.max(1, Math.round(base * (1 + Stats.mod(Stats.attr(entity, attr)) / Rules.manaCostDivisor[attr])));
  }

  /** `v` rounded to the nearest integer, halves up, without the noise of floating point (2.4999999 from 3 × 0.8333… is 2.5). */
  const roundNearest = (v) => Math.round(Math.round(v * 1e6) / 1e6);

  /**
   * The turns of rest `entity` needs after using `ability` (design-doc §6): its cooldown N scaled by the attribute of the ability like every time
   * (Stats.speedFactor, f = 0.5), rounded to the nearest: N_eff. Worked out once, when it is used. 0 for an ability without a cooldown.
   */
  function cooldownTurns(entity, ability) {
    if (!ability || !ability.cooldown) return 0;
    return roundNearest(ability.cooldown * G().Stats.speedFactor(entity, ability.attr || 'strength', 'cooldown'));
  }

  /**
   * The turns still missing before `entity` can use the ability again, counting the current one (0 = ready): 1 means it is free at the start of the
   * next turn. The saved value is already in turns (an older save may hold a fraction: it counts as the next whole turn).
   */
  function turnsLeft(entity, abilityId) {
    const left = (entity.cooldowns || {})[abilityId] || 0;
    return left > 0 ? Math.ceil(left) : 0;
  }

  /** At the start of a combat turn of `entity`: every cooldown goes down by one turn. */
  function tickCooldowns(entity) {
    const cds = entity.cooldowns || {};
    Object.keys(cds).forEach((id) => {
      const left = cds[id] - 1;
      if (left <= 0) delete cds[id]; else cds[id] = left;
    });
  }

  const resetCooldowns = (entity) => { entity.cooldowns = {}; };

  // --- the command -----------------------------------------------------------------------------------------------------------------------------------

  /**
   * USE_ABILITY: the character uses `abilityId` on `target` (`{ enemyId }`, `{ col, row }`, or nothing for one on itself). It pays the seconds and the
   * Mana, the cooldown starts, the effects happen; an enemy it touches notices the character (combat begins, as with an attack).
   * Returns `{ ok }` or `{ ok: false, reason }`.
   */
  /**
   * The target of `ability` for `caster`, checked: `{ touched, cell, extra }` (the creatures it touches, the cell, what a volley or a Charge carries),
   * or `{ reason }`. A target is `{ enemyId }` (any creature's id, 'character' included), `{ enemyIds }`, `{ col, row }`, `{ dir }` or nothing.
   */
  function prepare(run, caster, ability, target) {
    let cell = null;
    let extra = null;
    if (ability.target === 'enemy' && ability.targets) { // a volley: one target per shot, the same one more than once if wanted
      const valid = new Set(enemyTargets(run, caster, ability).map((e) => e.id));
      if (!target || !Array.isArray(target.enemyIds) || target.enemyIds.length !== ability.targets || !target.enemyIds.every((id) => valid.has(id))) return { reason: 'No target' };
      extra = { enemyIds: target.enemyIds.slice() };
    } else if (ability.target === 'enemy' || ability.target === 'ally') {
      if (!target || !enemyTargets(run, caster, ability).some((e) => e.id === target.enemyId)) return { reason: 'No target' };
      if (chargeOf(ability)) extra = { charge: chargePath(run, caster, enemyTargets(run, caster, ability).find((e) => (e === run.character ? 'character' : e.id) === target.enemyId), ability) };
    } else if (ability.target === 'cell') {
      if (!target || !cellIsValid(run, caster, ability, target.col, target.row)) return { reason: 'No target' };
      cell = { col: target.col, row: target.row };
    }
    if (ability.area === 'cone' && !(target && Number.isInteger(target.dir) && coneGuide(run, caster.col, caster.row, target.dir))) return { reason: 'No target' };
    const touched = affected(run, caster, ability, target);
    if (ability.target === 'self' && ability.area && touched.length === 0) return { reason: 'No target' };
    return { touched, cell, extra };
  }

  /**
   * What every use does once its time is paid: the Mana, the cooldown, the concentration, the effects, who noticed whom, the effects on screen.
   * `item` ({ name, imprint }): cast by an item (a wand, a flask: design-doc §5): no Mana, no cooldown, no concentration, the item's imprinted power.
   */
  function perform(run, caster, ability, prep, item) {
    const { Mode, Events, AbilityEffects: Effects, HexGrid } = G();
    const character = run.character;
    const { touched, cell } = prep;
    const extra = item ? Object.assign({}, prep.extra, { imprint: item.imprint }) : prep.extra;
    const paid = item ? 0 : manaCost(caster, ability);
    caster.mana = (caster.mana || 0) - paid;
    if (caster === character) { // the Journey (design-doc §10): an action of the hero, and a use of its own active ability
      G().Journey.beginHeroAction(run, item ? item.name : ability.name);
      if (!item && ability.kind === 'active') G().Journey.abilityUsed(run, ability.id);
    }
    if (!caster.cooldowns) caster.cooldowns = {}; // (a creature from an older save)
    if (ability.cooldown && !item) caster.cooldowns[ability.id] = 1 + cooldownTurns(caster, ability); // N_eff turns of rest AFTER this one: the turn of use does not count
    if (touched.length === 0 || ability.target === 'ally' || item) Events.event(run, item ? `${caster.name} uses ${item.name}: ${ability.name}` : `${caster.name} uses ${ability.name}`); // (what comes of it is added: a status, a heal)
    const concKey = ability.concentration && !item ? G().Concentration.start(run, caster, ability, paid) : null; // holds the Mana it cost
    const results = Effects.resolve(run, caster, ability, touched, cell, concKey, extra);
    G().Concentration.endIfEmpty(run, caster, concKey); // (a Curse resisted: no concentration left holding Mana for nothing)
    if (ability.target !== 'self' || touched.some((t) => t !== caster)) G().Stealth.reveal(run, caster, 'ends'); // used on another: it gives itself away
    touched.forEach((t) => {
      if ((caster === character || caster.ally) && run.enemies.includes(t)) Mode.engage(run, t); // touched by the character's side: in the fight
      else if (t === character && run.enemies.includes(caster)) Mode.engage(run, caster);
    });
    const idOf = (x) => (x === character ? 'character' : x.id);
    results.forEach(({ target: t, result, weapon }) => {
      Events.fx(run, {
        type: 'attack', attackerId: idOf(caster), targetId: idOf(t), attackerCol: caster.col, attackerRow: caster.row, targetCol: t.col, targetRow: t.row,
        damageType: weapon ? weapon.damageType : ((ability.effects || []).find((e) => e.damageType) || {}).damageType,
        rangeCells: weapon ? weapon.rangeCells : HexGrid.distance(caster.col, caster.row, t.col, t.row), connected: !result.dodged, damage: result.damage,
      });
    });
    if (caster === character && touched.length > 0) run.lastTargetId = touched[0].id;
  }

  /**
   * USE_ABILITY: the character uses `abilityId` on `target`. It pays the seconds (a Charge: those of its run) and the Mana, the cooldown starts, the
   * effects happen; an enemy it touches notices the character. Returns `{ ok }` or `{ ok: false, reason }`.
   */
  function useAbility(run, abilityId, target) {
    const character = run.character;
    const ability = data(abilityId);
    const blocked = blocker(run, character, abilityId);
    if (blocked) return { ok: false, reason: blocked };
    const prep = prepare(run, character, ability, target);
    if (prep.reason) return { ok: false, reason: prep.reason };
    G().TurnFlow.spendSeconds(run, prep.extra && prep.extra.charge ? prep.extra.charge.cost : secondsOf(character, ability));
    if (!character.alive) return { ok: true };
    perform(run, character, ability, prep);
    G().TurnFlow.endTurnIfSpent(run);
    return { ok: true };
  }

  /**
   * The character casts `abilityId` from an item (design-doc §5: a wand, a flask) on `target`, with the item's imprinted modifier `imprint`: what it
   * checks is only the moment and the character's state (no Mana, no cooldown, no tree), then the seconds of the ability and its effects. The item
   * itself (its charge, its quantity) is the caller's (engine/item-abilities.js). Returns `{ ok }` or `{ ok: false, reason }`.
   */
  function castFromItem(run, abilityId, target, item) {
    const { TurnEngine } = G();
    const character = run.character;
    const ability = data(abilityId);
    if (!ability) return { ok: false, reason: 'Unknown ability' };
    const state = stateBlocker(run, character, ability);
    if (state) return { ok: false, reason: state };
    const seconds = typeof ability.seconds === 'number' ? G().Stats.quickSlotSeconds(character, ability.seconds) : secondsOf(character, ability); // (from a quick slot)
    if (run.mode === 'combat' && !TurnEngine.canAfford(run.turnEngine, seconds)) return { ok: false, reason: 'Not enough time' };
    const prep = prepare(run, character, ability, target);
    if (prep.reason) return { ok: false, reason: prep.reason };
    G().TurnFlow.spendSeconds(run, seconds);
    if (!character.alive) return { ok: true };
    perform(run, character, ability, prep, item);
    G().TurnFlow.endTurnIfSpent(run);
    return { ok: true };
  }

  /** An enemy (or an ally of the character) uses `abilityId` on `target` in the enemies' turn: the same checks and effects; its seconds are its budget's. */
  function castBy(run, caster, abilityId, target) {
    const ability = data(abilityId);
    const blocked = blocker(run, caster, abilityId);
    if (blocked) return { ok: false, reason: blocked };
    const prep = prepare(run, caster, ability, target);
    if (prep.reason) return { ok: false, reason: prep.reason };
    perform(run, caster, ability, prep);
    return { ok: true };
  }


  window.Game.AbilityEngine = { castFromItem, stateBlocker, secondsOf, rangeOf, enemyTargets, cellIsValid, affected, blocker, manaCost, cooldownTurns, turnsLeft, tickCooldowns, resetCooldowns, useAbility, castBy, prepare, foesOf, friendsOf, coneCells, coneGuide, areaCells, seesCell, chargePath };
  window.Game.Commands = Object.assign(window.Game.Commands || {}, { useAbility });
})();
