/**
 * object-actions.js
 *
 * What the character can do with the object on a cell (design-doc §2 "Oggetti
 * di cella"): the actions offered by the radial menu, and the one command that
 * carries them out, `Game.Commands.interact` (engine-spec §9: a single command
 * for every object, not one per object). Objects are touched only from an
 * ADJACENT cell, and only by the character.
 *
 * `cellActions` answers the menu: for each action of the object { id, label,
 * subLabel, disabled, reason }; a disabled action stays in the list with the
 * reason written (design-doc §10). `interact` checks the same rules, spends the
 * seconds (in combat and out, design-doc §4) and applies the effect.
 * What each action does lives in HANDLERS below, keyed by the action id of
 * data/objects-data.js. Depends on: level-model, hex-grid, queries, event-log,
 * rules-data, turn-flow, status-engine, stats-engine, trap-engine.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  const HANDLERS = {
    // Fountain of Life (design-doc §8): the negative statuses are cured, HP and Mana are back to full and the cooldowns are reset (the companion's HP and Mana too). Costs 2 s, works once.
    drink: {
      seconds: () => G().Rules.fountainSeconds,
      unavailable: (run, cell) => (cell.object.used ? 'Dried up' : null),
      apply(run, cell) {
        const character = run.character;
        G().StatusEngine.cleanse(run, character); // first: a disease lowers the maximum that the healing then fills
        character.hp = G().Stats.maxHp(character);
        character.mana = G().Stats.maxMana(character);
        character.manaFrac = 0;
        G().AbilityEngine.resetCooldowns(character);
        cell.object.used = true;
        G().Events.log(run, 'You drink from the Fountain of Life: your HP and Mana are fully restored and your abilities are ready. The fountain runs dry.', 'good');
        G().Events.say(run, character, 'restored');
        if (G().Companion.restore(run)) G().Events.say(run, G().Companion.of(run), 'restored'); // the companion too (roadmap Fase 12)
      },
    },
    // The chest and the supply crate (design-doc §16): Open, 2 s, also in a fight: their gold goes to the character at once, the rest waits in the
    // loot sheet; Look inside (0 s) while something is left. The chest (`oncePerPassage`) stays open for the whole group of floors, even after a death.
    open: {
      seconds: (run, cell) => (cell.object.used ? 0 : G().Rules.chestSeconds),
      label: (run, cell) => (cell.object.used ? 'Look inside' : 'Open'),
      unavailable: (run, cell, key) => (cell.object.used && !run.loot[key] ? 'Empty' : null),
      apply(run, cell, key) {
        if (cell.object.used) return;
        const { Events, EntityModel } = G();
        cell.object.used = true;
        const data = G().ObjectData[cell.object.id];
        if (data.oncePerPassage) G().RunEngine.secretOf(run, run.floor).chestOpened = true; // never a full chest again in this group of floors
        const name = data.name.toLowerCase();
        const bundle = run.loot[key];
        if (bundle && bundle.gold > 0) {
          EntityModel.addGold(run.character, bundle.gold);
          Events.log(run, `You open the ${name} and take ${bundle.gold} gold.`, 'loot');
          bundle.gold = 0;
          if (bundle.items.length === 0) delete run.loot[key];
        } else Events.log(run, `You open the ${name}.`, 'loot');
      },
    },
    // The passages between the maps of the floor (design-doc §15): 2 s, never during a fight.
    enter: {
      seconds: () => G().Rules.passageSeconds,
      unavailable: (run) => (run.mode === 'combat' ? 'In combat' : null),
      apply(run, cell) { G().MapSwitch.enter(run, cell); },
    },
    // The prison's door (roadmap Fase 12, engine/prison.js): one action. Locked, Unlock (the key's icon; off without the key: «Locked»), which spends
    // the key; open, Enter (the door's icon), as the merchant's door. 2 s, never during a fight.
    unlock: {
      seconds: () => G().Rules.passageSeconds,
      label: (run, cell) => (cell.object.used ? 'Enter' : 'Unlock'),
      icon: (run, cell) => (cell.object.used ? G().ObjectData.prison_door.icon : G().ItemsData.questItems.prison_key.icon),
      unavailable: (run, cell) => (run.mode === 'combat' ? 'In combat' : !cell.object.used && !G().Prison.hasKey(run) ? 'Locked' : null),
      apply(run, cell) { if (cell.object.used) G().MapSwitch.enter(run, cell); else G().Prison.unlock(run, cell); },
    },
    // The prisoner: Free opens a confirmation (the interface), then FREE_PRISONER (engine/prison.js); Info opens the sheet of its creature. No time.
    free: {
      seconds: () => 0, opens: 'free',
      icon: () => G().ObjectData.prisoner.icon,
      unavailable: (run) => (run.mode === 'combat' ? 'In combat' : null),
      apply() {},
    },
    prisoner_info: {
      seconds: () => 0, opens: 'creature-info',
      icon: () => 'GiInfo',
      unavailable: () => null,
      apply() {},
    },
    go_back: {
      seconds: () => G().Rules.passageSeconds,
      unavailable: (run) => (run.mode === 'combat' ? 'In combat' : null),
      apply(run) { G().MapSwitch.goBack(run); },
    },
    // The people of the shops and the stash (design-doc §5 «Negozi»): out of a fight, at no time; they OPEN a screen (`opens`: the interface
    // shows it, the trading itself is engine/shop-commands.js). Repairing is a tab of the shop's screen, where the shop has that service.
    trade: {
      seconds: () => 0, opens: 'shop',
      unavailable: (run) => (run.mode === 'combat' ? 'In combat' : null),
      apply() {},
    },
    recruit: { // the recruiter (roadmap Fase 12): its screen (ui/recruiter-panel.js), hiring is engine/recruit.js
      seconds: () => 0, opens: 'recruiter',
      unavailable: (run) => (run.mode === 'combat' ? 'In combat' : null),
      apply() {},
    },
    stash: {
      seconds: () => 0, opens: 'stash',
      unavailable: (run) => (run.mode === 'combat' ? 'In combat' : null),
      apply() {},
    },
    // A known trap (design-doc §15): 3 s (its chance is not shown). Success, failure that sets it off, failure that breaks it: it is gone.
    disarm: {
      seconds: () => G().Rules.disarmSeconds,
      unavailable: () => null,
      apply(run, cell) { G().Traps.disarm(run, cell); },
    },
  };

  /** The actions the character could pick on the object at `col,row`: [] unless it is adjacent and has any. */
  function cellActions(run, col, row) {
    const { Level, HexGrid, Queries } = G();
    const cell = Level.getCell(run.level, col, row);
    const data = Level.objectOf(cell);
    if (!data || data.actions.length === 0 || cell.object.hidden) return []; // a trap nobody has found offers nothing
    if (HexGrid.distance(run.character.col, run.character.row, col, row) !== 1) return [];
    return data.actions.map((action) => {
      const handler = HANDLERS[action.id];
      const key = HexGrid.key(col, row);
      const seconds = handler.seconds(run, cell, key);
      let reason = handler.unavailable(run, cell, key);
      if (!reason && run.turnEngine.phase !== 'character') reason = 'Not your turn';
      if (!reason && !Queries.canAfford(run, seconds)) reason = 'Not enough seconds';
      const out = { id: action.id, label: handler.label ? handler.label(run, cell) : action.label, subLabel: reason || `${seconds} s`, disabled: !!reason, reason, seconds };
      if (handler.icon) out.icon = handler.icon(run, cell); // (its own icon in the radial menu; otherwise the object's)
      if (cell.object.typeId) out.typeId = cell.object.typeId; // (the prisoner's creature)
      if (handler.opens) Object.assign(out, { opens: handler.opens, shop: data.shop ? { visit: G().Regions.visitOf(run.floor), shopId: data.shop } : null }); // (the screen to open, and for which shop)
      return out;
    });
  }

  /** INTERACT: the character does `actionId` on the object at `col,row`. Nothing happens (ok: false) if it is not allowed. */
  function interact(run, col, row, actionId) {
    const action = cellActions(run, col, row).find((a) => a.id === actionId);
    if (!action || action.disabled) return { ok: false };
    const cell = G().Level.getCell(run.level, col, row);
    G().TurnFlow.spendSeconds(run, action.seconds);
    HANDLERS[actionId].apply(run, cell, G().HexGrid.key(col, row));
    G().TurnFlow.autoStandUp(run); // a trap that went off while disarming may have knocked the character down
    G().TurnFlow.endTurnIfSpent(run);
    return { ok: true };
  }

  window.Game.ObjectActions = { cellActions };
  window.Game.Commands = Object.assign(window.Game.Commands || {}, { interact });
})();
