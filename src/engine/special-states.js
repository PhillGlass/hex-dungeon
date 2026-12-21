/**
 * special-states.js
 *
 * The states that change how a creature acts (design-doc §3, roadmap-specs A.5, B.5, B.7, B.8):
 *   - the OPPOSED TEST (design-doc §6): whatever an ability does to a creature that is not a blow — a status, a push, a fall, a grab, a broken
 *     concentration — succeeds with `clamp(A / (A + D) + bonus, 0.05, 0.95)`: A the attribute of the ability in who acts, D the attribute that
 *     resists it in who undergoes it (the status's `defense`, or the ability's; Strength for pushing, knocking down and grabbing), the bonus the
 *     ability's power; against a paralyzed creature it always succeeds. Escaping a grab is Strength against Strength;
 *   - PUSH: one cell straight away from who pushes, if that cell is free and walkable and the creature is not held; then a second test to knock it down;
 *   - PRONE: on the ground until it stands up, at the start of its turn, spending 2 s (not while held, stunned or paralyzed); no dodging meanwhile;
 *     after a fight the character stands up on the exploration clock;
 *   - GRABBED: held by a creature (the status keeps who holds it); escaping is a test against it; it ends when that creature dies;
 *   - FRIGHTENED: the creature spends its time getting away from who scared it; cornered, it strikes with its plain attack (with the malus);
 *     the character, frightened, plays its turn by itself;
 *   - fire goes out in shallow water;
 *   - IMMUNITIES: an enemy may be immune to some of these (its data: `immunities`), and the mini-bosses are never frightened.
 * Depends on: stats-engine, status-engine, rng, hex-grid, level, movement-rules, queries, entity-model, requirements, combat-engine, turn-flow, event-log.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const log = (run, text, tone) => G().Events.log(run, text, tone || 'combat');
  const holds = (e, flag) => G().Stats.hasFlag(e, flag);

  /** True if `entity` cannot be affected by `what` ('push', or a status id). */
  function isImmune(entity, what) {
    const data = entity.typeId && G().EnemiesData ? G().EnemiesData[entity.typeId] : null;
    if (!data) return false;
    if ((data.immunities || []).includes(what)) return true;
    const type = data.type && G().CreatureTypesData ? G().CreatureTypesData[data.type] : null; // what its whole type shares (undead: no bleeding)
    if (type && (type.immunities || []).includes(what)) return true;
    return what === 'frightened' && !!data.boss;
  }

  const NAMES = { strength: 'Strength', agility: 'Agility', constitution: 'Constitution', intelligence: 'Intelligence' };

  /** The probability of an opposed test: `a` the value of the attribute of who acts, `d` the one of who resists, `bonus` the power of the ability. */
  function contestChance(a, d, bonus) {
    const v = Math.max(1, a) / (Math.max(1, a) + Math.max(1, d)) + (bonus || 0);
    return Math.max(0.05, Math.min(0.95, v));
  }

  /**
   * An opposed test of `actor` against `target`: true if `actor` wins. Always won against a helpless (paralyzed) target. Logged. `t`:
   *   attr      the attribute of who acts (default Strength);   power   its value, when it is not the actor's own now (a cell laid earlier)
   *   item      `power` is an item's imprinted one (a wand, a flask: design-doc §5): the log says «power», not the attribute
   *   defense   the attribute of `target` that resists (default Strength);   against   its value instead (the power that holds a web);   bonus   the power of the ability
   *   what      the log text: "push", "grab"…;   status   the negative status it would put on: a vulnerability to it makes it likelier (design-doc §3)
   *   escape    a test to get FREE (the actor is the one held): the defence of passives (Iron Will) does not count
   *   stand     a test to move the target or hold it (push, knockdown, grab): its `standFirm` (Broad Shoulders) counts too
   * Otherwise the target's `contestDefense` (Iron Will) is taken off the chance, before the 5–95% limits.
   */
  function contest(run, actor, target, t) {
    const o = t || {};
    if (holds(target, 'helpless')) return true;
    const { Stats, StatusEngine } = G();
    const attr = o.attr || 'strength';
    const defense = o.defense || 'strength';
    const a = o.power !== undefined ? o.power : Stats.attr(actor, attr);
    const d = o.against !== undefined ? o.against : Stats.attr(target, defense); // (`against`: a value, not a creature's: the power that holds a web)
    const guard = o.escape ? 0 : Stats.contestDefense(target) + (o.stand ? Stats.standFirm(target) : 0); // (Iron Will; Broad Shoulders against being moved)
    let chance = contestChance(a, d, (o.bonus || 0) - guard);
    if (o.status) chance = Math.min(0.95, StatusEngine.effectiveChance(target, o.status, chance));
    const roll = G().Rng.rand(run.rng);
    const won = roll < chance;
    // The log: an event — the attempt, the calc, the outcome. A won test with a status to put on leaves the outcome to it ("Orc is Bleeding"),
    // a won escape to "breaks free"
    const calc = `${o.item ? 'power' : NAMES[attr]} ${a} against ${o.against !== undefined ? 'power' : NAMES[defense]} ${d}${guard ? `, resisted −${Math.round(guard * 100)}%` : ''}, ${Math.round(chance * 100)}%, rolled ${Math.round(roll * 100)}%`;
    const results = won ? (o.status || o.escape ? [] : [{ text: 'Succeeds', kind: 'plain' }]) : [{ text: 'Fails', kind: 'none' }];
    G().Events.event(run, `${actor.name} tries to ${o.what || 'overcome'} ${target.name}`, { calc, results });
    if (!won && !o.escape) G().Events.say(run, target, 'resisted');
    return won;
  }

  /** Puts `target` on the ground (an opposed test against its Strength, unless it is immune). `attr`: the attribute of the ability (Strength by default). */
  function knockdown(run, actor, target, bonus, attr) {
    if (!target.alive || isImmune(target, 'prone') || holds(target, 'prone')) return false;
    if (!contest(run, actor, target, { attr, defense: G().StatusesData.prone.defense, bonus, what: 'knock down', status: 'prone', stand: true })) return false;
    return G().StatusEngine.add(run, target, 'prone', { turns: -1 }).applied;
  }

  /**
   * Pushes `target` one cell straight away from `actor`, if it can go there; then a second test to knock it down (design-doc §3), unless
   * `opts.noFall` (Shield Bash: a push only).
   */
  function push(run, actor, target, bonus, attr, opts) {
    const { HexGrid, Level, Movement, Queries } = G();
    if (!target.alive || isImmune(target, 'push')) return false;
    if (!contest(run, actor, target, { attr, defense: 'strength', bonus, what: 'push', stand: true })) return false;
    if (!cannotMove(run, target)) { // (a creature held in place, or holding someone, is not moved)
      const neighbours = HexGrid.neighbors(actor.col, actor.row);
      const dir = neighbours.findIndex((n) => n.col === target.col && n.row === target.row);
      const away = dir >= 0 ? HexGrid.neighbors(target.col, target.row)[dir] : null;
      const cell = away && Level.getCell(run.level, away.col, away.row);
      const free = cell && Movement.canEnter(target, cell) && !Queries.occupiedCellKeys(run, target).has(HexGrid.key(away.col, away.row));
      if (free) {
        target.col = away.col; target.row = away.row;
        G().Events.result(run, `${target.name} is pushed back`, 'plain');
        if (target === run.character) G().Commands.enterCell(run, away.col, away.row);
        else { extinguishIfWater(run, target); G().Traps.trigger(run, target); } // pushed onto a trap, it goes off
      } else G().Events.result(run, `${target.name} cannot be pushed back: something is in the way`, 'none');
    }
    if (!(opts && opts.noFall)) knockdown(run, actor, target, 0, attr);
    return true;
  }

  /** Grabs `target` after an opposed test against its Strength: the status keeps who holds it. */
  function grab(run, actor, target, bonus, statusId, attr) {
    if (!target.alive || isImmune(target, statusId)) return false;
    if (isHolding(run, actor) || holds(actor, 'prone')) return false; // one grab at a time, and not from the ground (the ability is blocked before it gets here)
    // To be grabbed it resists with the better of its Strength and its Agility (it shoves the hand away or slips it; design-doc §3); getting free
    // again is Strength against Strength (escape).
    const { Stats } = G();
    const defense = Stats.attr(target, 'agility') > Stats.attr(target, 'strength') ? 'agility' : 'strength';
    if (!contest(run, actor, target, { attr, defense, bonus, what: 'grab', status: statusId, stand: true })) return false;
    return G().StatusEngine.add(run, target, statusId, { turns: -1, source: actor.id }).applied;
  }

  /** True while `entity` keeps a living creature grabbed: whoever holds someone cannot move (design-doc §3 "Afferrato"). */
  function isHolding(run, entity) {
    return [run.character].concat(run.enemies, run.allies || []).some((e) => e.alive && e.statuses.some((s) => s.id === 'grabbed' && s.source === entity.id));
  }

  /** True when `entity` cannot move by its own will: held in place (root flag) or holding someone. Attacking and abilities that do not move it stay possible. */
  const cannotMove = (run, entity) => holds(entity, 'root') || isHolding(run, entity);

  /**
   * Ends the grabs that cannot go on: the holder is gone, it is no longer next to who it holds (a teleport, a pull, a push: whatever moved
   * one of them), or, with `all`, every grab (the fight is over). Runs after every action (Mode.updateMode).
   */
  function settleGrabs(run, all) {
    const { HexGrid, StatusEngine } = G();
    [run.character].concat(run.enemies, run.allies || []).forEach((held) => {
      held.statuses.filter((s) => s.id === 'grabbed' && s.source).forEach((s) => {
        const holder = creature(run, s.source);
        if (all) StatusEngine.remove(run, held, s.id, 'is let go: the fight is over');
        else if (!holder || !holder.alive) StatusEngine.remove(run, held, s.id, 'is let go');
        else if (HexGrid.distance(holder.col, holder.row, held.col, held.row) > 1) StatusEngine.remove(run, held, s.id, `is let go: ${holder.name} is no longer next to ${held.name}`);
      });
    });
  }

  /** The creature with id `id` in the run (the character or an enemy). */
  const creature = (run, id) => (id === run.character.id || id === 'character' ? run.character : run.enemies.find((e) => e.id === id) || (run.allies || []).find((a) => a.id === id) || null);

  /**
   * Escaping what holds `entity` (after spending the time): a grab is an opposed test of Strength against who holds it (failed: it stays); a web,
   * vines or a net an opposed test of Strength against the power of who laid it (kept in the status; none: 10), in combat only (out of it, with nobody
   * fighting, the time is enough); a grab whose holder is gone lets go.
   * Returns true if it is free.
   */
  function escape(run, entity) {
    const { StatusesData, StatusEngine } = G();
    let free = true;
    entity.statuses.filter((s) => (StatusesData[s.id].flags || []).includes('root')).forEach((s) => {
      const holder = s.source ? creature(run, s.source) : null;
      if (StatusesData[s.id].escape === 'contest' && holder && holder.alive) {
        if (contest(run, entity, holder, { what: 'break free from', escape: true })) StatusEngine.remove(run, entity, s.id, 'ends');
        else free = false;
      } else if (StatusesData[s.id].escape !== 'contest' && run.mode === 'combat') { // a web, vines, a net: Strength against the power of who laid it (design-doc §3); none: the base, 10
        const what = { name: s.holder || StatusesData[s.id].name };
        if (contest(run, entity, what, { what: 'break free from', escape: true, against: s.power !== undefined ? s.power : 10 })) StatusEngine.remove(run, entity, s.id, 'ends');
        else free = false;
      } else StatusEngine.remove(run, entity, s.id, 'ends'); // (a grab whose holder is gone)
    });
    if (free) G().Events.result(run, `${entity.name} breaks free`, 'positive');
    G().Events.say(run, entity, free ? 'brokeFree' : 'stillHeld');
    return free;
  }

  /** A creature died, or can no longer hold: whatever it was holding is let go. Returns true if it held anyone. */
  function releaseFrom(run, holderId, how) {
    let any = false;
    [run.character].concat(run.enemies, run.allies || []).forEach((e) => {
      e.statuses.filter((s) => s.source === holderId && s.id === 'grabbed').forEach((s) => { G().StatusEngine.remove(run, e, s.id, how || 'is let go'); any = true; });
    });
    return any;
  }

  /** At the start of its combat turn a creature on the ground stands up if nothing holds it: returns the seconds it spent (0 if it did not). */
  function standUp(run, entity) {
    if (!holds(entity, 'prone') || holds(entity, 'root') || holds(entity, 'stun')) return 0;
    G().StatusEngine.remove(run, entity, 'prone', 'gets up');
    return G().Rules.standUpSeconds;
  }

  /** Fire goes out in shallow water. */
  function extinguishIfWater(run, entity) {
    const cell = G().Level.getCell(run.level, entity.col, entity.row);
    if (cell && cell.terrain === 'shallow_water' && G().StatusEngine.remove(run, entity, 'burning', 'is put out by the water')) return true;
    return false;
  }

  /** Who scared `entity`, or the nearest foe. */
  function fearSource(run, entity) {
    const s = entity.statuses.find((x) => x.id === 'frightened');
    const src = s && s.source ? creature(run, s.source) : null;
    if (src && src.alive) return src;
    if (entity !== run.character) return run.character;
    const { HexGrid } = G();
    return run.enemies.filter((e) => e.alive).sort((a, b) => HexGrid.distance(entity.col, entity.row, a.col, a.row) - HexGrid.distance(entity.col, entity.row, b.col, b.row))[0] || null;
  }

  /** The step that takes `entity` farthest from `source` within `budget` seconds, or null if no step gets it farther. */
  function fleeStep(run, entity, source, budget) {
    const { HexGrid, Level, Movement, Queries } = G();
    if (cannotMove(run, entity)) return null;
    const here = HexGrid.distance(entity.col, entity.row, source.col, source.row);
    const blocked = Queries.occupiedCellKeys(run, entity);
    const danger = Queries.dangerKeys(run, entity); // it does not back away onto a trap it knows, nor into the effects of the other side
    let best = null;
    HexGrid.neighbors(entity.col, entity.row).forEach((n) => {
      const cell = Level.getCell(run.level, n.col, n.row);
      if (!cell || !Movement.canEnter(entity, cell) || blocked.has(HexGrid.key(n.col, n.row)) || danger[HexGrid.key(n.col, n.row)]) return;
      const cost = Movement.enterCost(entity, cell);
      const d = HexGrid.distance(n.col, n.row, source.col, source.row);
      if (cost <= budget && d > here && (!best || d > best.d || (d === best.d && cost < best.cost))) best = { col: n.col, row: n.row, cost, d };
    });
    return best;
  }

  /** True when the character must play its turn by itself (frightened, in combat, its turn). */
  const mustActAlone = (run) => run.status === 'playing' && run.character.alive && run.mode === 'combat' && run.turnEngine.phase === 'character' && holds(run.character, 'frightened') && !holds(run.character, 'stun');

  /**
   * FRIGHTENED_TURN: the character, frightened, gets away from who scared it with all its seconds; if it cannot and that creature is in reach, it
   * strikes with the attack of Hand 1 (with the malus); then the turn ends. The player does not choose anything.
   */
  function frightenedTurn(run) {
    const { Commands, Requirements, Queries, EntityModel } = G();
    if (!mustActAlone(run)) return { ok: false };
    const c = run.character;
    const source = fearSource(run, c);
    let moved = false;
    for (let guard = 0; guard < 12 && source && c.alive && !cannotMove(run, c) && !G().Load.isOverloaded(run, c); guard += 1) { // (too heavy: it cannot flee)
      const step = fleeStep(run, c, source, run.turnEngine.secondsLeft);
      if (!step) break;
      Commands.walkStep(run, step.col, step.row);
      moved = true;
      if (run.mode !== 'combat' || run.turnEngine.phase !== 'character') return { ok: true };
    }
    if (!moved && source && c.alive) {
      const slot = EntityModel.weaponSlots(c).find((s) => s.weapon === Requirements.hand1Attack(c)) || EntityModel.weaponSlots(c)[0];
      if (slot && Queries.canAttack(run, source.id, slot.slotKey)) Commands.attack(run, source.id, slot.slotKey);
    }
    if (run.mode === 'combat' && run.turnEngine.phase === 'character' && c.alive) Commands.endTurn(run);
    return { ok: true };
  }

  window.Game.SpecialStates = {
    isHolding, cannotMove, settleGrabs, isImmune, contestChance, contest, knockdown, push, grab, escape, releaseFrom, standUp, extinguishIfWater, fearSource, fleeStep, mustActAlone, frightenedTurn,
  };
  window.Game.Commands = Object.assign(window.Game.Commands || {}, { frightenedTurn });
})();
