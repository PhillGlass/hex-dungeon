/**
 * menus.js
 *
 * What each radial menu offers (design-doc §10), as plain descriptions for ui/hud.js to draw. A voice is
 *   { label, icon, seconds?, mana?, disabled?, onSelect }   — or `submenu: () => [voices]` instead of onSelect
 * (a second round of voices, which input.js completes with the Back voice). `seconds` / `mana` become the bullets of the voice; a voice that
 * cannot be used right now is `disabled` (drawn faded, not clickable). A menu is { cell: {col,row}, items } — `cell` is where the menu is centred.
 *
 * Only the voices of functions that exist are offered; the menu adapts to however many there are. The voices of the character follow the order
 * of the mockups, clockwise from the top: Ability, Quick Slot, Search, Craft, Break free, Char, Equip, End Turn (Break free only while something holds
 * the character). Does NOT change the game: it reads the run and calls the handlers `cb` it is given (main.js).
 * Depends on: engine/queries.js, level/level-model.js, engine/object-actions.js.
 */

window.Game = window.Game || {};

(function () {
  /** The attack voices on an enemy — one per weapon held, with its icon, its name and its seconds — and Info. */
  /**
   * The voices of the active abilities the character has learned, in the order of the tree (by branch, then level), each in the colour of its branch with
   * its seconds and Mana; dimmed when something blocks it now. `only(ability)`: keep only some.
   */
  function abilityVoices(run, onSelect, only) {
    const { SkillTreeData, AbilitiesData, AbilityEngine } = window.Game;
    const c = run.character;
    return SkillTreeData.nodes.filter((n) => (c.skills || []).includes(n.abilityId)).map((n) => AbilitiesData[n.abilityId])
      .filter((a) => a.kind === 'active' && (!only || only(a)))
      .map((a) => {
        const seconds = AbilityEngine.secondsOf(c, a);
        return {
          label: a.name, icon: a.icon, seconds: seconds === null ? undefined : seconds, mana: AbilityEngine.manaCost(c, a), color: SkillTreeData.branches[a.attr].color,
          disabled: AbilityEngine.blocker(run, c, a.id) !== null, ability: a.id, onSelect: () => onSelect(a.id),
        };
      });
  }

  /** The Ability voice of the character: pages of at most 5 abilities, with a voice that turns to the next page (1/N) when they are more. */
  function abilityPages(voices) {
    const per = 5;
    const pages = Math.ceil(voices.length / per);
    const page = (i) => {
      const list = voices.slice(i * per, i * per + per);
      if (pages > 1) list.push({ label: `${i + 1}/${pages}`, icon: 'GiNextButton', keepBack: true, submenu: () => page((i + 1) % pages) });
      return list;
    };
    return { label: 'Ability', icon: 'GiTargeting', disabled: voices.length === 0, submenu: () => page(0) };
  }

  function enemyMenu(run, enemyId, cb) {
    const enemy = run.enemies.find((e) => e.id === enemyId);
    const items = window.Game.Queries.attackOptions(run, enemyId).map((o) => ({
      label: o.name, icon: o.icon, seconds: o.seconds, disabled: o.disabled,
      onSelect: () => cb.onAttack(enemyId, o.slotKey),
    }));
    // The abilities that can hit this enemy from here (design-doc §10)
    const reach = (a) => a.target === 'enemy' && window.Game.AbilityEngine.enemyTargets(run, run.character, a).some((e) => e.id === enemyId);
    abilityVoices(run, (id) => cb.onUseAbility(id, { enemyId }), reach).forEach((v) => items.push(v));
    items.push({ label: 'Info', icon: 'GiInfo', onSelect: () => cb.onEnemyInfo(enemyId) });
    return { cell: { col: enemy.col, row: enemy.row }, items };
  }

  /** The character's own menu. */
  /** The menu of an ally (a summon): only Info. It is not commanded (it acts by itself in the enemies' turn) and it is not attacked. */
  function allyMenu(run, allyId, cb) {
    const ally = (run.allies || []).find((a) => a.id === allyId);
    return { cell: { col: ally.col, row: ally.row }, items: [{ label: 'Info', icon: 'GiInfo', onSelect: () => cb.onEnemyInfo(allyId) }] };
  }

  function characterMenu(run, cb) {
    const items = [abilityPages(abilityVoices(run, (id) => cb.onStartAbility(id)))];
    const slots = window.Game.Queries.quickSlotOptions(run);
    items.push({
      label: 'Quick Slot', icon: 'GiHeartBottle', disabled: slots.length === 0,
      submenu: () => slots.map((o) => ({
        label: o.name, icon: o.icon, iconColor: window.Game.EntityModel.iconColorOf(run.character.equipment[o.slotKey]), seconds: o.seconds, disabled: o.disabled,
        onSelect: () => cb.onUseSlot(o.slotKey),
      })),
    });
    const search = window.Game.Rules.searchSeconds; // Search (design-doc §15): hidden traps and enemies in sight, line of sight − 1 away (none with no sight)
    items.push({
      label: 'Search', icon: 'GiMagnifyingGlass', seconds: search,
      disabled: run.turnEngine.phase !== 'character' || !window.Game.Queries.canAfford(run, search) || window.Game.Traps.searchRadius(run) === 0, onSelect: () => cb.onSearch(),
    });
    // Repair (with a kit: the list of what it can mend, design-doc §5) and Craft (the recipes it knows, §5 «Alchimia») are never done in a fight:
    // there they are not offered at all (design-doc §10), rather than dimmed.
    if (run.mode !== 'combat') {
      if (window.Game.Repair.hasRepairKit(run.character)) items.push({ label: 'Repair', icon: 'GiHammerNails', onSelect: () => cb.onRepair() });
      items.push({ label: 'Craft', icon: 'GiCauldron', onSelect: () => cb.onCraft() });
    }
    const breakFree = window.Game.Queries.breakFreeOption(run);
    if (breakFree) {
      items.push({ label: breakFree.label, icon: breakFree.icon, seconds: breakFree.seconds, disabled: breakFree.disabled, onSelect: () => cb.onBreakFree() });
    }
    items.push({ label: 'Char', icon: 'GiSkills', onSelect: () => cb.onCharacter() });
    items.push({ label: 'Equip', icon: 'GiBackpack', onSelect: () => cb.onEquip() });
    // End Turn only exists in combat (outside it a turn is not something the player ends)
    if (run.mode === 'combat') {
      items.push({ label: 'End Turn', icon: 'GiHourglass', disabled: run.turnEngine.phase !== 'character', onSelect: () => cb.onEndTurn() });
    }
    return { cell: { col: run.character.col, row: run.character.row }, items };
  }

  /** The voices of the object on an adjacent cell (a fountain…), from engine/object-actions.js. */
  function cellMenu(run, col, row, cb) {
    const object = window.Game.Level.objectOf(window.Game.Level.getCell(run.level, col, row));
    const items = window.Game.ObjectActions.cellActions(run, col, row).map((a) => ({
      label: a.label, icon: a.icon || (object ? object.icon : null), seconds: a.seconds, disabled: a.disabled,
      onSelect: () => cb.onInteract(col, row, a.id),
    }));
    return { cell: { col, row }, items };
  }

  window.Game.Menus = { allyMenu, enemyMenu, characterMenu, cellMenu };
})();
