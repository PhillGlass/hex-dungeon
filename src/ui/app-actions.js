/**
 * app-actions.js
 *
 * What the interface asks for, turned into commands (moved out of main.js, which stays the place where the run is started, shown and saved): the
 * taps on enemies, quick slots, Hand buttons and status chips, the tabs, the radial menus' voices (`menuHandlers`), the aiming of abilities, the
 * loot notice, and the controller the windows and sheets use (`modalController`). Each one only forwards to a command; the engines decide if it is
 * allowed.
 * `create(app)` gets from main.js: `getState()` (the current run state: it changes with every new run), `dispatch(command, ...args)`,
 * `refreshAndRender()`, `persistRun()`, `showSplash()`.
 * Depends on: the engines' commands and queries, event-log, ui/hud.js, ui/aiming.js, ui/modal.js, ui/sheet.js and the panels.
 */

window.Game = window.Game || {};

(function () {
  function create(app) {
    const { Commands, Queries, Events, Hud, Rules, HexGrid } = window.Game;
    const S = () => app.getState();
    // Each one only forwards to a command; the engines decide if it is allowed.

    /** `slotKey`: the weapon (hand1 / hand2) the voice of the menu belongs to. */
    function onAttackEnemy(enemyId, slotKey) {
      if (S().animatingMove) return;
      const run = S().run;
      const enemy = run.enemies.find((e) => e.id === enemyId);
      if (!enemy || !Queries.canAttack(run, enemyId, slotKey)) return;
      // Same immediate-facing rule as movement: snaps to the attacked enemy's cell and stays there.
      S().characterFacing = {
        fromCol: run.character.col, fromRow: run.character.row,
        toCol: enemy.col, toRow: enemy.row,
      };
      app.dispatch(Commands.attack, enemyId, slotKey);
    }

    /** A tap on a quick slot (the bar or the radial menu): a potion is drunk; a wand or a flask is aimed; a weapon or shield is taken in hand (asking which hand, unless it takes both). */
    function onUseQuickSlot(slotKey) {
      if (S().animatingMove) return;
      const item = S().run.character.equipment[slotKey];
      if (!item) return;
      if (window.Game.EntityModel.lookupItem(item.id).repair) { window.Game.EquipPanel.openRepair(); return; } // a repair kit: what it can mend (not in combat)
      if (window.Game.EntityModel.lookupItem(item.id).coating) { window.Game.EquipPanel.openUnguent({ slotKey }); return; } // an unguent: on a weapon in hand
      if (window.Game.ItemAbilities.isAimed(item)) { window.Game.Aiming.start(S().run, window.Game.ItemAbilities.useAbilityOf(item).id, aimController, slotKey); return; } // a wand, a flask: aim it
      if (!window.Game.EntityModel.isWieldable(item)) { app.dispatch(Commands.useItem, slotKey); return; }
      if (item.twoHanded || window.Game.EntityModel.isShield(item)) app.dispatch(Commands.swapFromQuickSlot, slotKey, window.Game.EntityModel.handFor(item, 'hand1')); // (both hands, or a shield's own hand: no question)
      else window.Game.EquipPanel.openHandChooser(slotKey);
    }

    /** The Char tab and the Char voice of the radial menu: open the sheet, or close it if it is the one open (design-doc §10). */
    /** The Ability tab: open the sheet of the skill tree, or close it if it is the one open. */
    function onOpenAbility() {
      if (window.Game.Sheet.current() === 'ability') window.Game.Sheet.close();
      else window.Game.AbilityPanel.open();
    }

    /** The Level up button: the skill tree if there is a skill point to spend, else the Char sheet (never a toggle). */
    function onLevelUp() {
      if (window.Game.SkillTree.canLearnSomething(S().run.character)) window.Game.AbilityPanel.open();
      else window.Game.CharPanel.open();
    }

    function onOpenChar() {
      if (window.Game.Sheet.current() === 'char') window.Game.Sheet.close();
      else window.Game.CharPanel.open();
    }

    function onOpenJourney() {
      if (window.Game.Sheet.current() === 'journey') window.Game.Sheet.close();
      else window.Game.JourneyPanel.open();
    }

    function onEndTurn() {
      if (S().animatingMove) return;
      app.dispatch(Commands.endTurn);
    }

    function onBreakFree() {
      if (S().animatingMove) return;
      app.dispatch(Commands.breakFree);
    }

    /** A Hand button is the attack of that weapon on the enemy the engine chose (Queries.attackTargetFor): the same command as the radial menu. */
    function onHandButton(slotKey, targetId) {
      if (S().animatingMove) return;
      app.dispatch(Commands.attack, targetId, slotKey);
    }

    /** A tap on a status chip reads what it does in the log. */
    function onStatusTap(statusId) {
      app.dispatch(Commands.inspectStatus, statusId);
    }

    /** The "Info" voice of an enemy's radial menu opens its sheet (ui/enemy-panel.js). */
    function onShowEnemyInfo(enemyId) {
      window.Game.EnemyPanel.open(enemyId);
    }

    /** What the voices of the radial menus do (the voices themselves are described in ui/menus.js). */
    // Abilities from the bar, the Ability menu and the enemy menu (ui/aiming.js chooses the target).
    const aimController = {
      use: (abilityId, target) => {
        const r = app.dispatch(Commands.useAbility, abilityId, target);
        if (r && !r.ok && r.reason) { Events.log(S().run, `${window.Game.AbilitiesData[abilityId].name}: ${r.reason}.`, 'info'); app.refreshAndRender(); } // (e.g. a cone with nobody in it)
      },
      useItem: (slotKey, target) => {
        const name = (S().run.character.equipment[slotKey] || {}).name;
        const r = app.dispatch(Commands.useItemOn, slotKey, target);
        if (r && !r.ok && r.reason) { Events.log(S().run, `${name}: ${r.reason}.`, 'info'); app.refreshAndRender(); }
      },
      log: (text) => { Events.log(S().run, text, 'info'); app.refreshAndRender(); },
      refresh: () => app.refreshAndRender(),
    };
    const onStartAbility = (abilityId) => window.Game.Aiming.start(S().run, abilityId, aimController);
    function onAimTap(col, row, enemyId) {
      const c = S().run.character;
      if (col === 'character') { col = c.col; row = c.row; }
      if (enemyId) { const e = S().run.enemies.find((x) => x.id === enemyId); if (e) { col = e.col; row = e.row; } }
      window.Game.Aiming.tap(S().run, col, row, enemyId, aimController);
    }

    const menuHandlers = {
      onStartAbility,
      onUseAbility: (abilityId, target) => { window.Game.Aiming.cancel(); app.dispatch(Commands.useAbility, abilityId, target); },
      onAttack: (enemyId, slotKey) => onAttackEnemy(enemyId, slotKey),
      onEnemyInfo: (enemyId) => onShowEnemyInfo(enemyId),
      onUseSlot: (slotKey) => onUseQuickSlot(slotKey),
      onCharacter: () => onOpenChar(),
      onEquip: () => onOpenEquip(),
      onEndTurn: () => onEndTurn(),
      onBreakFree: () => onBreakFree(),
      onRepair: () => window.Game.EquipPanel.openRepair(),
      onCraft: () => window.Game.CraftPanel.open(),
      onSearch: () => { if (!S().animatingMove) app.dispatch(Commands.search); },
      onInteract: (col, row, actionId) => {
        const action = window.Game.ObjectActions.cellActions(S().run, col, row).find((a) => a.id === actionId); // (what it opens, if anything)
        const r = app.dispatch(Commands.interact, col, row, actionId);
        const key = HexGrid.key(col, row);
        if (actionId === 'open' && S().run.loot[key]) window.Game.Modal.openLoot(key); // what is in a chest: the loot sheet (design-doc §16)
        if (!r || !r.ok || !action || !action.opens) return;
        if (action.opens === 'shop') window.Game.ShopPanel.open(action.shop); // a shop, or the stash: a screen that stays under the panels of the bar (design-doc §5)
        else if (action.opens === 'stash') window.Game.StashPanel.open();
        else if (action.opens === 'recruiter') window.Game.RecruiterPanel.open(); // (roadmap Fase 12)
        else if (action.opens === 'creature-info') window.Game.EnemyPanel.openType(action.typeId); // the prisoner's creature (engine/prison.js)
        else if (action.opens === 'free') confirmFree(col, row, action.typeId);
      },
    };

    /** Free (roadmap Fase 12): a confirmation, which says so when the companion there is would leave; then FREE_PRISONER. */
    function confirmFree(col, row, typeId) {
      const M = window.Game.Modal;
      const name = window.Game.EnemiesData[typeId].name;
      const current = window.Game.Companion.of(S().run);
      const text = `The ${name} will join you.` + (current ? ` Your ${current.name} will leave you.` : '');
      M.open(`Free the ${name}?`, M.el('div', {}, [M.el('p', { text })]), [
        { label: 'Cancel', onClick: () => M.closeAll() },
        { label: 'Free', primary: true, onClick: () => { M.closeAll(); app.dispatch(Commands.freePrisoner, col, row); } },
      ]);
    }

    // --- Loot (design doc §16) ---------------------------------------------

    function showLootNotice() {
      S().lootNotice = true;
      Hud.showLootNotice(S().hud, { onOpen: openLootHere, onLeave: hideLootNotice });
    }

    function hideLootNotice() {
      S().lootNotice = false;
      Hud.hideLootNotice(S().hud);
    }

    /** Opens the loot sheet of the cell the character stands on. */
    function openLootHere() {
      if (S().animatingMove) return;
      const run = S().run;
      const cellKey = HexGrid.key(run.character.col, run.character.row);
      if (!run.loot[cellKey]) {
        Hud.toast(S().hud, 'No loot here');
        return;
      }
      hideLootNotice();
      window.Game.Modal.openLoot(cellKey);
    }


    /** The Equip tab and the Equip voice of the radial menu: open the sheet, or close it if it is the one open. */
    function onOpenEquip() {
      if (window.Game.Sheet.current() === 'equip') window.Game.Sheet.close();
      else window.Game.EquipPanel.open();
    }

    /**
     * Tab bar "Menu": straight back to the splash, no confirmation. The game is saved exactly as it is (even in the middle of a
     * walk or of the enemies' turn: both resume from the saved run) and this game stops, so Continue takes up from that point.
     */
    function onOpenMenu() {
      app.persistRun();
      S().closed = true;
      Hud.hideRadialMenu(S().hud);
      window.Game.Modal.close();
      window.Game.Sheet.close({ instant: true, all: true });
      app.showSplash();
    }

    // Modal controller: read access, plus one callback per command.
    function getCharacter() { return S().run.character; }
    function getLoot(cellKey) { return S().run.loot[cellKey] || null; }

    const modalController = {
      getCharacter,
      getLoot,
      canAct: () => S().run.turnEngine.phase === 'character',
      getPickupCost: () => Rules.pickupSeconds,
      getSecondsLeft: () => (S().run.mode === 'combat' ? S().run.turnEngine.secondsLeft : null),
      onPickupGold: (cellKey) => app.dispatch(Commands.pickupGold, cellKey),
      onPickupLootItem: (cellKey, itemId, part) => app.dispatch(Commands.pickupLootItem, cellKey, itemId, part),
      onTakeAllLoot: (cellKey) => app.dispatch(Commands.takeAllLoot, cellKey),
      onEquip: (itemId, slotKey, part, quantity) => app.dispatch(Commands.equip, itemId, slotKey, part, quantity),
      onUnequip: (slotKey, quantity) => app.dispatch(Commands.unequip, slotKey, quantity),
      onAddToQuickSlot: (itemId, slotKey, part, quantity) => app.dispatch(Commands.addToQuickSlot, itemId, slotKey, part, quantity),
      onStowInQuickSlot: (slotKey) => app.dispatch(Commands.stowInQuickSlot, slotKey),
      onDismissCompanion: () => app.dispatch(Commands.dismissCompanion),
      onHire: (typeId) => app.dispatch(Commands.hire, typeId),
      onDropEquipped: (slotKey, quantity) => app.dispatch(Commands.dropEquipped, slotKey, quantity),
      onUseQuickSlot: (slotKey) => onUseQuickSlot(slotKey),
      onLearnSkill: (abilityId) => app.dispatch(Commands.learnSkill, abilityId),
      onSwapFromQuickSlot: (slotKey, hand) => app.dispatch(Commands.swapFromQuickSlot, slotKey, hand),
      onSpendPoint: (attribute) => app.dispatch(Commands.spendAttributePoint, attribute),
      getRun: () => S().run,
      onConsumeFromInventory: (itemId) => app.dispatch(Commands.consumeFromInventory, itemId),
      onDropFromInventory: (itemId, part, quantity) => app.dispatch(Commands.dropFromInventory, itemId, part, quantity),
      onRepair: (where, itemId, part) => app.dispatch(Commands.repair, where, itemId, part),
      onBuy: (ref, itemId, part, quantity) => app.dispatch(Commands.buyItem, ref, itemId, part, quantity),
      onSell: (ref, itemId, part, quantity) => app.dispatch(Commands.sellItem, ref, itemId, part, quantity),
      onShopRepair: (ref, where, itemId, part) => app.dispatch(Commands.shopRepair, ref, where, itemId, part),
      onShopRepairAll: (ref) => app.dispatch(Commands.shopRepairAll, ref),
      onStashDeposit: (itemId, part, quantity) => app.dispatch(Commands.stashDeposit, itemId, part, quantity),
      onStashWithdraw: (itemId, part, quantity) => app.dispatch(Commands.stashWithdraw, itemId, part, quantity),
      onLearn: (ref, recipeId) => app.dispatch(Commands.learnRecipe, ref, recipeId),
      onCraft: (recipeId, quantity) => app.dispatch(Commands.craft, recipeId, quantity),
      onApplyUnguent: (from, hand) => app.dispatch(Commands.applyUnguent, from, hand),
      log: (text) => { Events.log(S().run, text, 'info'); app.refreshAndRender(); },
    };

    return {
      onAttackEnemy, onUseQuickSlot, onOpenAbility, onOpenChar, onOpenJourney, onLevelUp, onEndTurn, onBreakFree, onHandButton, onStatusTap, onShowEnemyInfo,
      onStartAbility, onAimTap, menuHandlers, showLootNotice, hideLootNotice, openLootHere, onOpenEquip, onOpenMenu, modalController, aimController,
    };
  }

  window.Game.AppActions = { create };
})();
