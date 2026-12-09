/**
 * queries.js
 *
 * Read-only questions about the run ("which cells can the character reach?",
 * "can it attack that enemy?"). Used by the commands, the enemy AI and the UI,
 * so they all agree on the answer. Never mutates anything.
 * Depends on: hex-grid.js, path-engine.js, turn-engine.js, entity-model.js, fog-of-war.js, stats-engine.js, status-engine.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  /** The cells `mover` keeps out of when it picks a cell to stand on: the traps it knows (all of them for an enemy) and the effects of the other side. */
  function dangerKeys(run, mover) {
    return Object.assign({}, G().Traps.avoidKeys(run, mover), G().CellEffects.hostileKeys(run, mover));
  }

  /**
   * Keys of the cells occupied by a living entity, excluding `excludeEntity`.
   * Enforces that at most one entity is on a cell (used for the character's
   * movement and for the enemy AI). `passAllies`: the character's allies left out (its paths go through them: it swaps places).
   */
  function occupiedCellKeys(run, excludeEntity, ignoreHidden, passAllies) {
    const keys = new Set();
    if (run.character.alive && run.character !== excludeEntity) {
      keys.add(G().HexGrid.key(run.character.col, run.character.row));
    }
    run.enemies.concat(passAllies ? [] : (run.allies || [])).forEach((e) => {
      if (ignoreHidden && G().Stealth.isHidden(e)) return; // (the character's plans: a cell with one lying hidden looks free, or its path would give it away)
      if (e.alive && e !== excludeEntity) keys.add(G().HexGrid.key(e.col, e.row));
    });
    return keys;
  }

  /**
   * True if the character can pay `seconds` for an action. Only combat has a
   * budget of seconds per turn; outside combat time just passes (design-doc §4).
   */
  function canAfford(run, seconds) {
    return run.mode !== 'combat' || G().TurnEngine.canAfford(run.turnEngine, seconds);
  }

  /**
   * Map "col,row" -> { cost, path } of the cells the character can walk to: only
   * cells it has already seen, and in combat only those within the seconds it
   * has left this turn.
   */
  function reachableCellsForCharacter(run) {
    if (run.turnEngine.phase !== 'character') return new Map();
    if (G().SpecialStates.isHolding(run, run.character)) return new Map(); // it holds someone: it does not walk
    if (G().Load.isOverloaded(run, run.character)) return new Map(); // too heavy to move (design-doc §5)
    if (run.mode === 'combat' && G().Stats.hasFlag(run.character, 'root')) return new Map(); // held in place: it cannot walk until it breaks free
    return G().PathEngine.reachable(run.level, run.character.col, run.character.row, {
      maxCost: run.mode === 'combat' ? run.turnEngine.secondsLeft : Infinity,
      blockedKeys: occupiedCellKeys(run, run.character, true, true), // (its allies do not block it: it swaps places with them, Commands.walkStep)
      seenKeys: run.fog.seen,
      preferAvoidKeys: G().Traps.avoidKeys(run, run.character), // the known traps: crossed only if there is no other way
      entity: run.character,
    });
  }

  /**
   * Whether anything the character can do for a price in seconds still fits in what is left of its turn (design-doc §4: the turn ends by itself when nothing does).
   * It counts what is POSSIBLE, useful or not (drinking a potion at full health counts), and with a target or without (an ability counts if nothing blocks it); what costs
   * nothing (dropping an item, putting a weapon in a quick slot, ending a concentration) does not count, or the turn would never end. Reuses the checks of each action
   * (the same ones that grey out the radial menu and the buttons), so what the turn waits for and what the interface offers cannot drift apart.
   */
  function canStillAct(run) {
    const { Rules, HexGrid, AbilityEngine, ObjectActions, Traps } = G();
    if (run.mode !== 'combat' || run.turnEngine.phase !== 'character') return true;
    const c = run.character;
    if (G().Stats.hasFlag(c, 'down')) return false; // left for dead (Second Chance): it lies there until its next turn
    const own = HexGrid.key(c.col, c.row);
    if ([...reachableCellsForCharacter(run).keys()].some((key) => key !== own)) return true; // a step (the map also holds the cell it stands on)
    if (attackableEnemyIds(run).size > 0) return true; // a strike
    if ((c.skills || []).some((id) => AbilityEngine.blocker(run, c, id) === null)) return true; // an ability
    if (quickSlotOptions(run).some((o) => !o.disabled)) return true; // a potion, a wand, taking a weapon or shield in hand
    const hold = breakFreeOption(run);
    if (hold && !hold.disabled) return true; // getting free
    if (canAfford(run, Rules.searchSeconds) && Traps.searchRadius(run) > 0) return true; // searching (the same test as the Search voice)
    const loot = run.loot[HexGrid.key(c.col, c.row)];
    if (loot && loot.items.length > 0 && canAfford(run, Rules.pickupSeconds)) return true; // taking what lies here
    return HexGrid.neighbors(c.col, c.row).some((n) => ObjectActions.cellActions(run, n.col, n.row).some((a) => !a.disabled)); // drinking, disarming…
  }

  /** Can the character attack `enemy` with `weapon` right now (visible, in range, ammunition if it needs it, enough seconds, its turn)? */
  function weaponCanReach(run, enemy, weapon, slotKey) {
    return run.turnEngine.phase === 'character'
      && !!weapon && enemy.alive
      && G().FogOfWar.stateOf(run.fog, enemy.col, enemy.row) === 'visible' && !G().Stealth.isHidden(enemy)
      && G().HexGrid.distance(run.character.col, run.character.row, enemy.col, enemy.row) <= weapon.rangeCells
      && (!G().EntityModel.needsAmmunition(run.character, weapon) || !!G().EntityModel.ammunitionFor(run.character, weapon)) // a bow needs an arrow in the Quiver
      && G().TurnEngine.canAfford(run.turnEngine, G().Stats.attackSeconds(run.character, weapon, slotKey, slotKey === 'hand2' && !!run.turnEngine.hand1Struck));
  }

  /** The enemies the character can attack now with `slotKey`'s weapon, or (no key) with at least one of its weapons. */
  function attackableEnemyIds(run, slotKey) {
    const ids = new Set();
    const slots = slotKey
      ? [{ slotKey, weapon: G().EntityModel.activeWeapon(run.character, slotKey) }]
      : G().EntityModel.weaponSlots(run.character);
    run.enemies.forEach((e) => {
      if (slots.some((s) => weaponCanReach(run, e, s.weapon, s.slotKey))) ids.add(e.id);
    });
    return ids;
  }

  function canAttack(run, enemyId, slotKey) {
    return attackableEnemyIds(run, slotKey).has(enemyId);
  }

  /**
   * The attack voices of the radial menu on `enemyId`: one per weapon the character holds, in slot order:
   * [{ slotKey, name, icon, seconds, disabled }] (disabled: out of range, not enough seconds, not its turn).
   */
  function attackOptions(run, enemyId) {
    return G().EntityModel.weaponSlots(run.character).map(({ slotKey, weapon }) => ({
      slotKey, name: weapon.name, icon: weapon.icon, seconds: G().Stats.attackSeconds(run.character, weapon, slotKey, slotKey === 'hand2' && !!run.turnEngine.hand1Struck),
      disabled: !canAttack(run, enemyId, slotKey),
    }));
  }

  /** Whether the item in the quick slot `slotKey` can be used now (a consumable with a `use` ability: engine/item-abilities.js). */
  const canUseItem = (run, slotKey) => {
    const item = run.character.equipment[slotKey];
    if (item && (G().EntityModel.lookupItem(item.id) || {}).repair) return G().Repair.repairBlocker(run) === null; // a repair kit: out of combat (design-doc §5)
    if (item && (G().EntityModel.lookupItem(item.id) || {}).coating) return ['hand1', 'hand2'].some((h) => G().Alchemy.unguentBlocker(run, { slotKey }, h) === null); // an unguent: a weapon to put it on
    return G().ItemAbilities.useBlocker(run, slotKey) === null;
  };

  function exitReached(run) {
    const exit = run.level.exit; // (a secret area has no stairs)
    return !!exit && run.character.col === exit.col && run.character.row === exit.row;
  }

  /**
   * The occupied quick slots, for the "Quick Slot" voice of the character's radial menu: [{ slotKey, name, icon, seconds, disabled }].
   * A consumable is used by its `use` ability; an item that has none is listed but disabled.
   */
  function quickSlotOptions(run) {
    return G().EntityModel.quickSlotKeys()
      .filter((key) => !!run.character.equipment[key])
      .map((key) => {
        const item = run.character.equipment[key];
        if (G().EntityModel.isWieldable(item)) { // a weapon or a shield: a tap wields it (it asks which hand when it can go in either)
          return {
            slotKey: key, name: item.name, icon: item.icon, seconds: G().Stats.swapSeconds(run.character), wield: true, twoHanded: !!item.twoHanded,
            disabled: run.turnEngine.phase !== 'character' || !canAfford(run, G().Stats.swapSeconds(run.character)),
          };
        }
        return { slotKey: key, name: item.name, icon: item.icon, seconds: G().ItemAbilities.useSecondsOf(run.character, item) || undefined, disabled: !canUseItem(run, key) };
      });
  }

  /**
   * The Break free voice of the character's radial menu, or null when nothing holds it: { label, icon, seconds, disabled }.
   * The label comes from the status that holds it ("Escape from Rooted"; a status can name what holds it, `escapeLabel`, and so can
   * what put it on, `holder` of the status: "Escape from Net").
   */
  function breakFreeOption(run) {
    const status = G().StatusEngine.rootingStatus(run.character);
    if (!status) return null;
    const seconds = G().Rules.breakFreeSeconds;
    const entry = run.character.statuses.find((s) => s.id === status.id);
    return {
      label: 'Escape from ' + ((entry && entry.holder) || status.escapeLabel || status.name), icon: status.icon, seconds,
      disabled: run.turnEngine.phase !== 'character' || !canAfford(run, seconds),
    };
  }

  /**
   * The enemy a Hand button (or any quick attack) strikes with the weapon of `slotKey` (design-doc §10): the last one the character attacked, if it can
   * still be attacked with that weapon; otherwise, among those that can, the one with the lowest share of its HP left, and on a tie the nearest.
   * `null` if none can be attacked now (not visible, out of range, no ammunition, not enough seconds, not the character's turn).
   */
  function attackTargetFor(run, slotKey) {
    const { Stats, HexGrid } = G();
    const reachable = run.enemies.filter((e) => e.alive && canAttack(run, e.id, slotKey));
    if (reachable.length === 0) return null;
    const last = reachable.find((e) => e.id === run.lastTargetId);
    if (last) return last.id;
    const share = (e) => e.hp / Stats.maxHp(e);
    const dist = (e) => HexGrid.distance(run.character.col, run.character.row, e.col, e.row);
    return reachable.slice().sort((a, b) => (share(a) - share(b)) || (dist(a) - dist(b)))[0].id;
  }

  /** 'yellow' / 'red' when `item` (a durable one) is worn under the thresholds of the rules, else null: the dot of a Hand button and of the armor icon. */
  function wearAlert(item) {
    const { Rules } = G();
    if (!item || typeof item.durability !== 'number') return null;
    return item.durability < Rules.durabilityAlertRed ? 'red' : item.durability < Rules.durabilityAlertYellow ? 'yellow' : null;
  }

  /** The armor in the Body slot when it is worn under the thresholds: `{ icon, name, alert }`, else null (design-doc §10 "Icona dell'armatura"). */
  function armorWear(run) {
    const body = run.character.alive ? run.character.equipment.body1 : null;
    const alert = wearAlert(body);
    return alert ? { icon: body.icon, name: body.name, alert } : null;
  }

  /**
   * The Hand buttons of the HUD (design-doc §10): one per hand, Hand 1 big and Hand 2 small. Outside combat they are all there but off. Each is
   *   { hand, size, kind: 'weapon' | 'shield' | 'fist' | 'quiver', slotKey, icon, name, active, targetId, alert, quantity? }
   * A hand with a weapon is a weapon button; with a shield, a shield button (an attack with its `shieldAttack`, like a weapon; inactive for a shield that cannot strike); with nothing, a fist (it can
   * punch, so it is a button like a weapon: `slotKey` 'natural'). A two-handed weapon is one button, and a bow is followed by the button of the arrows
   * of the Quiver (informational, with their number). `alert`: 'yellow' / 'red' when the item is worn under the thresholds of the rules.
   */
  function handButtons(run) {
    const { EntityModel, ItemsData } = G();
    const me = run.character;
    if (!me.alive) return [];
    const inCombat = run.mode === 'combat'; // outside combat the buttons show what the hands hold, but nothing can be pressed
    const forHand = (hand, item, size) => {
      let button;
      if (!item) button = { kind: 'fist', slotKey: 'natural', icon: ItemsData.naturalWeapons.fists.icon, name: ItemsData.naturalWeapons.fists.name };
      else if (item.damageDice) button = { kind: 'weapon', slotKey: hand, icon: item.icon, name: item.name };
      else button = { kind: 'shield', slotKey: item.shieldAttack ? hand : null, icon: item.icon, name: item.name }; // a shield that can strike is an attack button too (design-doc §5)
      const targetId = button.slotKey && inCombat ? attackTargetFor(run, button.slotKey) : null;
      return Object.assign({ hand, size, active: targetId !== null, targetId, alert: wearAlert(item) }, button);
    };
    const h1 = me.equipment.hand1, h2 = me.equipment.hand2;
    if (h1 && h1.twoHanded) {
      const buttons = [forHand('hand1', h1, 'big')];
      if (h1.ammo) {
        const quiver = me.equipment.quiver1;
        const quantity = quiver && quiver.ammoType === h1.ammo ? quiver.quantity || 0 : 0;
        buttons.push({ hand: 'quiver', size: 'small', kind: 'quiver', slotKey: null, icon: 'GiQuiver', name: 'Quiver', active: inCombat && quantity > 0, targetId: null, alert: null, quantity });
      }
      return buttons;
    }
    return [forHand('hand1', h1, 'big'), forHand('hand2', h2, 'small')];
  }

  window.Game.Queries = {
    attackTargetFor, handButtons,
    attackOptions, quickSlotOptions, breakFreeOption,
    occupiedCellKeys, dangerKeys, canAfford, canStillAct, wearAlert, armorWear, reachableCellsForCharacter, attackableEnemyIds, canAttack,
    canUseItem, exitReached,
  };
})();
