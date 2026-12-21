/**
 * commands.js
 *
 * The one layer through which every game action goes (engine-spec §9). Each command takes the run, changes it, and reports what
 * happened through `run.log` / `run.fx` (engine/event-log.js). The UI never mutates the run: all its routes (radial menu, quick
 * slots, taps on the map) end up here.
 *
 * Commands here: WALK_STEP (walkStep), ATTACK (attack), END_TURN (endTurn), BREAK_FREE (breakFree), reading a status
 * (inspectStatus: the sheets of the character and of an enemy are windows, ui/char-panel.js and ui/enemy-panel.js), and the enemy turn (enemyStep, which engine/enemy-turn.js implements). Loot and inventory commands are in
 * inventory-commands.js, added to the same `Game.Commands` object.
 *
 * Each command is atomic and instantaneous: no timers, no DOM, no animation (the orchestration in main.js paces them). A command
 * returns `{ ok }` plus command-specific fields; `ok: false` means nothing happened. Time passes through engine/turn-flow.js.
 *
 * Depends on: event-log, queries, mode-engine, turn-flow, enemy-turn, combat-engine, status-engine, stats-engine, fog-of-war, hex-grid,
 * level-model, entity-model, rules-data.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const log = (run, text, tone) => G().Events.log(run, text, tone);

  // --- Character actions --------------------------------------------------

  /**
   * WALK_STEP: the character moves to the adjacent cell `col,row`, pays for it, and sees what is there. Returns
   *   { ok, interrupted, exitReached, lootKey }
   * where `interrupted` means the walk must stop right here: the character saw a new enemy (design-doc §4) or died on the way (poison
   * ticks as the clock runs); `exitReached` that the character is now on the exit. Gold and ingredients on the cell are picked up on
   * the way; if other loot is left there `lootKey` is that cell's key (a walk goes on: loot never interrupts it, design-doc §4 and §16).
   * A rooted character cannot walk in combat; outside it, walking frees it first, for 3 s (design-doc §4). Onto one of its allies it swaps
   * places with it; outside a fight its companion then follows (engine/companion.js).
   */
  function walkStep(run, col, row) {
    const { HexGrid, Level, FogOfWar, Stats, Queries, Movement, Mode, TurnFlow, StatusEngine, Rules } = G();
    const character = run.character;
    if (run.turnEngine.phase !== 'character') return { ok: false };
    if (G().SpecialStates.isHolding(run, character)) return { ok: false, holding: true }; // whoever holds someone does not walk
    if (G().Load.isOverloaded(run, character)) return { ok: false, overloaded: true }; // too heavy to move (design-doc §5)
    if (HexGrid.distance(character.col, character.row, col, row) !== 1) return { ok: false };
    const cell = Level.getCell(run.level, col, row);
    if (!Movement.canEnter(character, cell)) return { ok: false };
    const lurker = run.enemies.find((e) => e.alive && e.col === col && e.row === row && G().Stealth.isHidden(e));
    if (lurker) { // it walks into one lying hidden: the ambush springs, whatever its reach (design-doc §4)
      G().EnemyTurn.ambush(run, lurker, true);
      G().Mode.updateAwareness(run);
      G().TurnFlow.endTurnIfSpent(run);
      return { ok: false, ambushed: true };
    }
    // one of its allies there (the companion): they swap places, for the price of the step (roadmap Fase 12) — unless it cannot move there
    const friend = (run.allies || []).find((a) => a.alive && a.col === col && a.row === row) || null;
    if (friend) {
      if (G().SpecialStates.cannotMove(run, friend) || !Movement.canEnter(friend, Level.getCell(run.level, character.col, character.row))) return { ok: false };
    } else if (Queries.occupiedCellKeys(run, character).has(HexGrid.key(col, row))) return { ok: false };

    if (Stats.hasFlag(character, 'root')) {
      if (run.mode === 'combat') return { ok: false, rooted: true };
      TurnFlow.spendSeconds(run, Rules.breakFreeSeconds);
      if (!character.alive) return { ok: true, interrupted: true, exitReached: false, lootKey: null };
      StatusEngine.breakFree(run, character);
    }

    const cost = Movement.enterCost(character, cell);
    if (!Queries.canAfford(run, cost)) return { ok: false };

    const from = { col: character.col, row: character.row };
    TurnFlow.spendSeconds(run, cost);
    if (!character.alive) return { ok: true, interrupted: true, exitReached: false, lootKey: null }; // died of poison while walking
    if (friend && friend.alive) G().EnemyTurn.arrive(run, friend, from.col, from.row);
    const arrived = enterCell(run, col, row);
    if (character.alive) G().Companion.follow(run, 2); // outside a fight the companion keeps up
    TurnFlow.endTurnIfSpent(run);
    return Object.assign({ ok: true }, arrived);
  }

  /**
   * The character is now on `col,row` (a step, or a teleport): it sees from there, picks up gold and ingredients, may spot enemies, may be on the
   * stairs. Returns `{ interrupted, exitReached, lootKey }` as walkStep does. Spends no time.
   */
  function enterCell(run, col, row) {
    G().Stealth.reveal(run, run.character, 'ends'); // moving gives it away
    const { FogOfWar, Stats, Mode, Queries } = G();
    const character = run.character;
    character.col = col;
    character.row = row;
    FogOfWar.updateVisibility(run.fog, col, row, run.level, Stats.los(character));
    G().SpecialStates.extinguishIfWater(run, character);
    G().CellEffects.trigger(run, character); // an effect of the enemies on the cell
    const sprung = G().Traps.trigger(run, character); // a trap there goes off (design-doc §15)
    if (!character.alive) return { interrupted: true, exitReached: false, lootKey: null };
    const spotted = G().Traps.discoverAround(run) > 0; // the hidden traps next to it may be spotted
    const lootKey = G().Commands.collectLootAutomatically(run);
    const interrupted = Mode.updateAwareness(run).enemySpotted || sprung || spotted; // a new enemy, a trap that went off or was found stop a walk
    const exitReached = Queries.exitReached(run);
    if (exitReached) log(run, 'You reach the stairs down.', 'system');
    return { interrupted, exitReached, lootKey };
  }

  /** A shot of the character uses up one ammunition of `weapon` from the Quiver (the enemies' shots are free). */
  function spendAmmunition(run, weapon) {
    const { EntityModel } = G();
    const character = run.character;
    if (!EntityModel.needsAmmunition(character, weapon)) return;
    const ammunition = EntityModel.ammunitionFor(character, weapon);
    if (!ammunition) return;
    ammunition.quantity -= 1;
    if (ammunition.quantity <= 0) { delete character.equipment.quiver1; log(run, `You shoot your last ${ammunition.name.replace(/s$/, '')}.`, 'bad'); G().Events.say(run, character, 'outOfArrows'); }
  }

  /**
   * ATTACK: the character attacks `enemyId` with the weapon in `slotKey` (hand1 / hand2 / natural). Without a key, with the first
   * weapon that can reach the enemy.
   */
  function attack(run, enemyId, slotKey) {
    const { EntityModel, CombatEngine, Mode, Stats, TurnFlow, Queries, Events } = G();
    const enemy = run.enemies.find((e) => e.id === enemyId);
    if (!enemy) return { ok: false };
    const chosen = slotKey || (EntityModel.weaponSlots(run.character).find((s) => Queries.canAttack(run, enemyId, s.slotKey)) || {}).slotKey;
    if (!chosen || !Queries.canAttack(run, enemyId, chosen)) return { ok: false };

    const character = run.character;
    const weapon = EntityModel.activeWeapon(character, chosen);
    const afterHand1 = chosen === 'hand2' && !!run.turnEngine.hand1Struck; // Dual Wielding: Hand 2 right after Hand 1
    TurnFlow.spendSeconds(run, Stats.attackSeconds(character, weapon, chosen, afterHand1));
    if (run.turnEngine.phase === 'character') run.turnEngine.hand1Struck = chosen === 'hand1'; // (a blow with Hand 2 uses up the one before)
    const ammunition = EntityModel.needsAmmunition(character, weapon) ? Object.assign({}, EntityModel.ammunitionFor(character, weapon)) : null; // (what it carries, even if it was the last)
    spendAmmunition(run, weapon); // a shot uses up an arrow from the Quiver

    G().Journey.beginHeroAction(run, weapon.name); // (its damage, for the record of one action)
    const result = CombatEngine.attackWithWeapon(run, character, enemy, weapon, { ammunition });
    run.lastTargetId = enemy.id; // a Hand button strikes the same enemy again while it can (Queries.attackTargetFor)
    Mode.engage(run, enemy); // attacked, it is in the fight (and raises the alarm)
    Events.fx(run, {
      type: 'attack', attackerId: 'character', targetId: enemy.id,
      attackerCol: character.col, attackerRow: character.row, targetCol: enemy.col, targetRow: enemy.row,
      damageType: weapon.damageType, rangeCells: weapon.rangeCells,
      connected: !result.dodged, damage: result.damage,
    });

    TurnFlow.endTurnIfSpent(run);
    return { ok: true };
  }

  /** END_TURN: in combat the character gives up what is left of its turn and the enemies play. Outside combat there is nothing to end. */
  function endTurn(run) {
    if (run.mode !== 'combat' || run.turnEngine.phase !== 'character') return { ok: false };
    G().TurnFlow.endCharacterTurn(run);
    return { ok: true };
  }


  /** BREAK_FREE: the character spends 3 s getting free of what holds it (rooted). Allowed in combat and out of it. */
  function breakFree(run) {
    const { Queries, TurnFlow, StatusEngine } = G();
    const option = Queries.breakFreeOption(run);
    if (!option || option.disabled) return { ok: false };
    TurnFlow.spendSeconds(run, option.seconds);
    if (!run.character.alive) return { ok: true };
    StatusEngine.breakFree(run, run.character);
    TurnFlow.endTurnIfSpent(run);
    return { ok: true };
  }

  /** Reads a status of the character in the log: what it does and how long it lasts (the chips of the HUD call this). */
  function inspectStatus(run, statusId) {
    const status = G().StatusEngine.find(run.character, statusId);
    const data = G().StatusesData[statusId];
    if (!status || !data) return { ok: false };
    const duration = status.turns === -1 ? 'until it is removed' : `${status.turns} more turn${status.turns === 1 ? '' : 's'}`;
    log(run, `${data.name}: ${data.description} (${duration})`, 'system');
    return { ok: true };
  }

  window.Game.Commands = Object.assign(window.Game.Commands || {}, {
    walkStep, attack, endTurn, breakFree, inspectStatus,
    enemyStep: (run) => G().EnemyTurn.step(run), enterCell, spendAmmunition });
})();
