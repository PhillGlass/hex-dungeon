/**
 * enemy-turn.js
 *
 * The enemies' turn, one visible action at a time (engine-spec §9). `begin` starts it; every `step` is an atomic command that advances
 * it by ONE action (a cell of movement, an attack, breaking free…) and returns `{ done: false }`, or, when the turn is over,
 * `{ done: true, characterDied }`. The caller paces the calls (the pause between actions is a UI matter). The state between calls is
 * `run.enemyTurn`, so a saved game can resume in the middle of it, with nothing repeated.
 *
 * Enemies act in list order, each with its own copy of the turn's seconds. For every enemy that is engaged in the fight: its turn
 * starts (damage and healing over time apply, a stunned enemy loses the turn), it acts, its turn ends (its statuses age). Enemies that
 * are not engaged do not act, but their time runs as everyone's (TurnFlow.idleTurn, design-doc §4).
 *
 * Depends on: ai-engine, combat-engine, status-engine, stats-engine, mode-engine, turn-flow, turn-engine, entity-model, event-log.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  /** The order of this phase: the character's allies first, then the enemies (ids; a creature that is gone is skipped). */
  function begin(run) {
    const order = (run.allies || []).filter((a) => a.alive).map((a) => a.id).concat(run.enemies.map((e) => e.id));
    run.enemyTurn = { order, enemyIndex: 0, started: false, budget: 0, guard: 0, path: [], attackPending: false, targetId: null, riposteDue: null, riposteUsed: false };
  }

  const creature = (run, id) => (id === 'character' ? run.character : run.enemies.find((e) => e.id === id) || (run.allies || []).find((a) => a.id === id) || null);

  /** `mover` (an enemy or an ally) steps onto `col,row`: water puts out its fire, an effect of the other side and a trap there act on it. */
  function arrive(run, mover, col, row) {
    G().Stealth.reveal(run, mover, 'ends'); // moving gives it away
    mover.col = col;
    mover.row = row;
    G().SpecialStates.extinguishIfWater(run, mover);
    G().CellEffects.trigger(run, mover);
    G().Traps.trigger(run, mover);
  }

  /**
   * Who `actor` goes for: an ally, the nearest living enemy that is in the fight (it never goes and wakes up the others), but one that fights in melee
   * first the nearest of those next to the character; an enemy, the
   * nearest of the character and its allies (the character on a tie) — but a DEFENSIVE enemy that does not see the character does not
   * know where it is: it goes for the character's allies only, and with none it searches (null: see `Ai.searchStep`). An aggressive one
   * always knows where the character is.
   */
  function targetFor(run, actor) {
    const { HexGrid, Mode } = G();
    const d = (x) => HexGrid.distance(actor.col, actor.row, x.col, x.row);
    if (actor.ally) {
      const inFight = run.enemies.filter((e) => e.alive && Mode.isEngaged(run, e)).sort((a, b) => d(a) - d(b));
      // one that fights in melee guards the character: first the enemies next to it (roadmap Fase 12)
      const c = run.character;
      const melee = (G().EnemiesData[actor.typeId] || {}).aiBehavior === 'melee';
      const onHero = melee && c.alive ? inFight.filter((e) => HexGrid.distance(e.col, e.row, c.col, c.row) <= 1) : [];
      return onHero[0] || inFight[0] || null;
    }
    const down = G().Stats.hasFlag(run.character, 'down'); // left for dead (Second Chance): taken for dead, nobody goes for it
    const tracks = !down && (actor.temperament !== 'defensive' || Mode.enemySees(run, actor, run.character));
    const foes = (tracks ? [run.character] : []).concat((run.allies || []).filter((a) => a.alive));
    return foes.reduce((best, x) => (!best || d(x) < d(best) ? x : best), null);
  }

  function attack(run, enemy, weapon, target) {
    const { CombatEngine, Events, Mode } = G();
    const character = run.character;
    const foe = target || character;
    const result = CombatEngine.attackWithWeapon(run, enemy, foe, weapon);
    if (foe === character) Mode.engage(run, enemy);
    else if (enemy.ally) Mode.engage(run, foe); // hit by an ally of the character: it is in the fight, and knows where the character is
    // The character's counters (design-doc §6), one in this enemies' turn whichever it is, at the next step: Riposte answers a dodged blow of an
    // adjacent enemy in melee; Retaliation a blow that hit (a weapon's: it can be absorbed), with a shield in hand, the enemy within reach of Hand 1.
    const t = run.enemyTurn;
    if (foe === character && t && !t.riposteUsed) {
      const { HexGrid, Requirements } = G();
      const skills = character.skills || [];
      const dist = HexGrid.distance(enemy.col, enemy.row, character.col, character.row);
      const hand1 = Requirements.hand1Attack(character);
      let by = null;
      if (result.dodged && skills.includes('riposte') && CombatEngine.isMelee(weapon) && dist === 1 && Requirements.check(character, 'melee')) by = 'riposte';
      else if (result.hit && skills.includes('retaliation') && Requirements.check(character, 'shield') && Requirements.check(character, 'melee') && hand1 && dist <= hand1.rangeCells) by = 'retaliation';
      if (by) { t.riposteDue = { id: enemy.id, by }; t.riposteUsed = true; }
    }
    Events.fx(run, {
      type: 'attack', attackerId: enemy.id, targetId: foe === character ? 'character' : foe.id,
      attackerCol: enemy.col, attackerRow: enemy.row, targetCol: foe.col, targetRow: foe.row,
      damageType: weapon.damageType, rangeCells: weapon.rangeCells,
      connected: !result.dodged, damage: result.damage,
    });
  }

  /** The enemies are done (or the fight ended, or the character died): the character's next turn begins. */
  function finish(run) {
    run.enemyTurn = null;
    if (!run.character.alive) {
      G().TurnEngine.startCharacterTurn(run.turnEngine);
      return { done: true, characterDied: true };
    }
    const turn = G().TurnFlow.startCharacterTurn(run);
    return { done: true, characterDied: turn.characterDied, lostTurn: turn.lostTurn };
  }

  function step(run) {
    const { EntityModel, Ai, Stats, StatusEngine, Mode, Rules, Events, TurnEngine } = G();
    const t = run.enemyTurn;
    if (!t) return { done: true, characterDied: !run.character.alive };
    const character = run.character;

    /** This enemy is done: its statuses age (if its turn had started) and the next one comes. */
    function endEnemy(enemy) {
      if (t.started && enemy.alive) StatusEngine.endTurn(run, enemy);
      if (t.started && enemy.alive && !enemy.ally) Mode.endEnemyTurn(run, enemy); // its temperament: a defensive one may give up
      t.enemyIndex += 1;
      t.started = false;
    }

    for (;;) {
      if (!t.order) t.order = run.enemies.map((e) => e.id); // (an enemies' turn saved before the allies existed)
      if (!character.alive || run.mode !== 'combat' || t.enemyIndex >= t.order.length) return finish(run);
      const enemy = creature(run, t.order[t.enemyIndex]);
      if (!enemy) { t.enemyIndex += 1; t.started = false; continue; }
      const weapon = EntityModel.activeWeapon(enemy);

      // The character's counter, a step after the blow (0 s): the attack of Hand 1 on that enemy — Riposte's whole, Retaliation's at its share.
      // (`riposteDue` is `{ id, by }`; a save from before the counters keeps the enemy's id alone: a Riposte.)
      if (t.riposteDue) {
        const due = typeof t.riposteDue === 'string' ? { id: t.riposteDue, by: 'riposte' } : t.riposteDue;
        const foe = run.enemies.find((e) => e.id === due.id);
        t.riposteDue = null;
        const w = G().Requirements.hand1Attack(character);
        if (foe && foe.alive && w) {
          const ability = G().AbilitiesData[due.by];
          Events.say(run, character, due.by === 'retaliation' ? 'counter' : 'riposte');
          G().Journey.beginHeroAction(run, ability.name); // (a counter is an action of the hero of its own)
          const r = G().CombatEngine.attackWithWeapon(run, character, foe, w, { label: ability.name, mult: ability.counterMult || 1 });
          Events.fx(run, { type: 'attack', attackerId: 'character', targetId: foe.id, attackerCol: character.col, attackerRow: character.row, targetCol: foe.col, targetRow: foe.row, damageType: w.damageType, rangeCells: w.rangeCells, connected: !r.dodged, damage: r.damage });
          return { done: false };
        }
      }
      // An enemy can die in the middle of its own turn (a Riposte): it does nothing more.
      if (t.started && !enemy.alive) { t.path = []; t.attackPending = false; endEnemy(enemy); continue; }

      // Finish a repositioning walk, cell by cell, then the attack that follows it.
      if (t.path.length > 0) {
        const next = t.path.shift();
        arrive(run, enemy, next.col, next.row);
        return { done: false };
      }
      if (t.attackPending) {
        t.attackPending = false;
        const foe = creature(run, t.targetId);
        if (foe && foe.alive) attack(run, enemy, weapon, foe);
        return character.alive ? { done: false } : finish(run);
      }

      if (!t.started) {
        if (!enemy.alive || (!enemy.ally && !Mode.isEngaged(run, enemy))) { // (an ally acts in every fight)
          if (enemy.alive) { G().TurnFlow.idleTurn(run, enemy); if (enemy.alive) StatusEngine.endTurn(run, enemy); } // outside the fight its time runs too, without acting
          t.enemyIndex += 1; continue;
        }
        t.started = true;
        t.guard = 0;
        t.budget = run.turnEngine.secondsLeft;
        const tick = StatusEngine.startTurn(run, enemy); // damage and healing over time
        if (!enemy.alive) { endEnemy(enemy); if (tick.acted) return { done: false }; continue; }
        G().TurnFlow.regenMana(enemy); // it regains Mana and its cooldowns run, as the character's
        G().AbilityEngine.tickCooldowns(enemy);
        t.budget = Stats.round2(t.budget - G().SpecialStates.standUp(run, enemy)); // on the ground and free: it gets up first (2 s)
        G().CellEffects.trigger(run, enemy); // starting its turn on an effect of the character's side
        if (!enemy.alive) { endEnemy(enemy); continue; }
        if (Stats.hasFlag(enemy, 'stun')) {
          Events.log(run, `${enemy.name} is stunned and loses the turn.`, 'combat');
          t.budget = 0;
        } else if ((!enemy.ally && !EntityModel.isAwareOf(enemy, character.id)) || !weapon) {
          t.budget = 0; // an enemy that never had the character in sight does nothing at all (not even a log line)
        }
        if (tick.acted) return { done: false };
      }

      // (an enemy whose weapon broke has nothing to attack with: its turn is over — design-doc §5)
      if (!weapon || t.budget <= 0 || t.guard >= 10) { endEnemy(enemy); continue; }
      t.guard += 1;
      Mode.updateAwareness(run); // positions may have changed since the last action

      const target = targetFor(run, enemy);
      if (!target && !enemy.ally && Stats.hasFlag(character, 'down')) { endEnemy(enemy); continue; } // the character lies there, taken for dead: it waits
      if (!target && !enemy.ally) { // a defensive enemy that lost sight of the character: it searches where it last saw it
        const search = Ai.searchStep(run, enemy, t.budget);
        if (!search) { endEnemy(enemy); continue; }
        t.budget = Stats.round2(t.budget - search.moveCost);
        arrive(run, enemy, search.col, search.row);
        return { done: false };
      }
      if (!target) { endEnemy(enemy); continue; } // an ally with no enemy left
      const action = Ai.chooseAction(run, enemy, weapon, t.budget, target);
      if (action.blockedLos) {
        Events.log(run, `${enemy.name} has no clear line of sight to ${target.name} (blocked).`, 'combat');
      }

      if (action.type === 'ability') { // an ability, through the same engine as the character's (its seconds come from its budget)
        t.budget = Stats.round2(t.budget - action.seconds);
        G().AbilityEngine.castBy(run, enemy, action.abilityId, action.target);
        return character.alive ? { done: false } : finish(run);
      }

      if (action.type === 'attack') {
        t.budget = Stats.round2(t.budget - Stats.attackSeconds(enemy, weapon));
        attack(run, enemy, weapon, target);
        return character.alive ? { done: false } : finish(run);
      }
      if (action.type === 'reposition_attack') {
        t.budget = Stats.round2(t.budget - action.cost - Stats.attackSeconds(enemy, weapon));
        t.path = action.path.slice(1).map((c) => ({ col: c.col, row: c.row }));
        t.attackPending = true;
        t.targetId = target === character ? 'character' : target.id;
        continue;
      }
      if (action.type === 'step') {
        t.budget = Stats.round2(t.budget - action.moveCost);
        arrive(run, enemy, action.col, action.row);
        return { done: false };
      }
      if (action.type === 'break_free') {
        t.budget = Stats.round2(t.budget - Rules.breakFreeSeconds);
        StatusEngine.breakFree(run, enemy);
        return { done: false };
      }
      // Nothing useful to do: this enemy is done.
      endEnemy(enemy);
    }
  }

  /**
   * THE AMBUSH (design-doc §4): a hidden enemy that sees the character, with the character within reach of something it can do from where it stands, acts at
   * once — a free action (0 s), inside the character's turn, from hiding (a weapon attack deals its maximum) — and is hidden no more: it notices the character
   * and raises the alarm. The character goes on with the seconds it had (its walk stops: a new enemy in sight). With `contact` the character tried to step
   * into its cell: it springs whatever its reach. Before its action it may take up to Rules.ambushSteps free steps towards the character, when they
   * bring it within reach (it springs from 2 steps beyond its reach). Returns true if it sprang.
   */
  function ambush(run, enemy, contact) {
    const { Ai, Mode, Events, Stealth, AbilityEngine, EntityModel } = G();
    const character = run.character;
    if (!enemy.alive || enemy.ally || !Stealth.isHidden(enemy) || !character.alive || G().Stats.hasFlag(character, 'down')) return false;
    if (!contact && !Mode.enemySees(run, enemy, character)) return false;
    let action = Ai.actionInPlace(run, enemy, character);
    if (!action && !contact) {
      const path = freeApproach(run, enemy, character); // the steps that bring it within reach, if there are any
      if (!path) return false;
      path.forEach((p) => { enemy.col = p.col; enemy.row = p.row; });
      action = Ai.actionInPlace(run, enemy, character);
      if (!action) return false;
    }
    Events.log(run, `${enemy.name} ambushes you!`, 'bad');
    Events.fx(run, { type: 'float', col: enemy.col, row: enemy.row, label: 'Ambush!', color: '#f87171' });
    if (action && action.type === 'ability') AbilityEngine.castBy(run, enemy, action.abilityId, action.target);
    else if (action) attack(run, enemy, EntityModel.activeWeapon(enemy), character);
    Stealth.reveal(run, enemy, 'ends');
    Mode.engage(run, enemy); // it is after the character now, and the alarm goes off
    return true;
  }

  /**
   * The free steps of an ambush: up to Rules.ambushSteps cells into which `enemy` can move (free, walkable, each one closer to `target`) after which
   * it can act on `target` from where it stands; null when none bring it within reach. The cells are tried without moving it.
   */
  function freeApproach(run, enemy, target) {
    const { HexGrid, Level, Movement, Queries, Ai, Rules } = G();
    const from = { col: enemy.col, row: enemy.row };
    const busy = Queries.occupiedCellKeys(run, enemy);
    let path = [], at = from, found = null;
    for (let i = 0; i < Rules.ambushSteps && !found; i++) {
      const next = HexGrid.neighbors(at.col, at.row)
        .filter((n) => { const c = Level.getCell(run.level, n.col, n.row); return c && Movement.canEnter(enemy, c) && !busy.has(HexGrid.key(n.col, n.row)) && !(n.col === target.col && n.row === target.row); })
        .sort((a, b) => HexGrid.distance(a.col, a.row, target.col, target.row) - HexGrid.distance(b.col, b.row, target.col, target.row))[0];
      if (!next || HexGrid.distance(next.col, next.row, target.col, target.row) >= HexGrid.distance(at.col, at.row, target.col, target.row)) break;
      path = path.concat([next]); at = next;
      enemy.col = at.col; enemy.row = at.row;
      if (Ai.actionInPlace(run, enemy, target)) found = path;
    }
    enemy.col = from.col; enemy.row = from.row;
    return found;
  }

  window.Game.EnemyTurn = { targetFor, begin, step, arrive, ambush };
})();
