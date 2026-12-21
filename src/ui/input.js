/**
 * input.js
 *
 * Translates clicks on the SVG into game intents, via the callbacks
 * object passed to wireInput(). Never touches game state directly —
 * main.js decides what each intent actually does.
 */

window.Game = window.Game || {};

(function () {
  function wireInput(svgElement, hud, callbacks) {
    // Tracks which target's radial menu is currently open ('enemy:<id>' or
    // 'character'), so clicking the SAME target again closes it instead of
    // re-opening it.
    let openMenuTargetKey = null;

    function closeMenu() {
      window.Game.Hud.hideRadialMenu(hud);
      openMenuTargetKey = null;
    }

    /** Where a menu is centred: the centre of the cell it is about (the character, an enemy, an object), or the tap if that cell is not on screen. */
    function centerOf(cell, event) {
      const node = cell && svgElement.querySelector('.hex-cell[data-col="' + cell.col + '"][data-row="' + cell.row + '"]');
      if (node) {
        const r = node.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      return { x: event.clientX, y: event.clientY };
    }

    /**
     * Draws `items` (from ui/menus.js). A voice with a `submenu` opens a second round of voices, completed with a Back voice that returns to
     * this round; any other voice closes the menu and acts. `backItems`: the round Back returns to (null on the first round).
     */
    function showMenu(center, items, backItems) {
      const wired = items.map((item) => {
        if (item.submenu) return { ...item, onSelect: () => showMenu(center, item.submenu(), item.keepBack ? backItems : items) }; // (a next page keeps the Back of its first page)
        return { ...item, onSelect: () => { closeMenu(); item.onSelect(); } };
      });
      if (backItems) wired.push({ label: 'Back', icon: 'GiCancel', onSelect: () => showMenu(center, backItems, null) });
      window.Game.Hud.showRadialMenu(hud, center.x, center.y, wired);
    }

    /** `menu`: { cell, items } from ui/menus.js. */
    function openMenu(targetKey, menu, event) {
      openMenuTargetKey = targetKey;
      showMenu(centerOf(menu.cell, event), menu.items, null);
    }

    svgElement.addEventListener('click', (event) => {
      const target = event.target;

      // Aiming an ability (ui/aiming.js): a tap on an enemy or a cell is its target; anywhere else gives up.
      if (callbacks.isAiming()) {
        closeMenu();
        const d = target.dataset || {};
        if (d.enemyId) callbacks.onAimTap(null, null, d.enemyId);
        else if (d.col !== undefined) callbacks.onAimTap(parseInt(d.col, 10), parseInt(d.row, 10), null);
        else if (d.character !== undefined) callbacks.onAimTap('character', null, null);
        else callbacks.onAimTap(null, null, null);
        return;
      }

      // A tap on anything but a floor cell drops a previewed move
      if (!(target.dataset && target.dataset.col !== undefined) || target.dataset.interact !== undefined) callbacks.onClearPreview();

      if (target.dataset && target.dataset.allyId) { // an ally: its menu has only Info
        const allyKey = 'ally:' + target.dataset.allyId;
        if (openMenuTargetKey === allyKey) { closeMenu(); return; }
        openMenu(allyKey, callbacks.allyMenu(target.dataset.allyId), event);
        return;
      }
      if (target.dataset && target.dataset.enemyId) {
        const targetKey = 'enemy:' + target.dataset.enemyId;
        if (openMenuTargetKey === targetKey) {
          closeMenu();
          return;
        }
        openMenu(targetKey, callbacks.enemyMenu(target.dataset.enemyId), event);
        return;
      }

      if (target.dataset && target.dataset.character) {
        const targetKey = 'character';
        if (openMenuTargetKey === targetKey) {
          closeMenu();
          return;
        }
        openMenu(targetKey, callbacks.characterMenu(), event);
        return;
      }

      // An object next to the character (a fountain…): the menu of what can be done with it. No actions, no menu.
      if (target.dataset && target.dataset.interact !== undefined) {
        const col = parseInt(target.dataset.col, 10);
        const row = parseInt(target.dataset.row, 10);
        const targetKey = 'cell:' + col + ',' + row;
        if (openMenuTargetKey === targetKey) {
          closeMenu();
          return;
        }
        const menu = callbacks.cellMenu(col, row);
        if (menu.items.length === 0) {
          closeMenu();
          return;
        }
        openMenu(targetKey, menu, event);
        return;
      }

      if (target.dataset && target.dataset.col !== undefined) {
        closeMenu();
        callbacks.onCellTap(parseInt(target.dataset.col, 10), parseInt(target.dataset.row, 10));
        return;
      }

      closeMenu();
    });

    document.getElementById('end-turn-button').addEventListener('click', () => {
      closeMenu();
      callbacks.onEndTurn();
    });

    // Quick slots (rebuilt by hud.js, hence delegation on the container):
    // a filled slot uses its item; the empty slot opens the Inventory showing what fits a quick slot (nothing, in combat or with nothing to put).
    document.getElementById('quick-slots').addEventListener('click', (event) => {
      const slot = event.target.closest('.quick-slot');
      if (!slot) return;
      closeMenu();
      if (slot.dataset.ability) callbacks.onStartAbility(slot.dataset.ability);
      else if (slot.dataset.slot) callbacks.onUseQuickSlot(slot.dataset.slot);
      else if (slot.dataset.emptySlot) callbacks.onEmptyQuickSlot(slot.dataset.emptySlot);
    });

    // Tab bar: Equip, Ability, Char, Journey and Menu; Equip opens the same screen as the character's radial-menu "Equip".
    document.getElementById('tab-equip').addEventListener('click', () => {
      closeMenu();
      callbacks.onOpenEquip();
    });
    document.getElementById('tab-ability').addEventListener('click', () => {
      closeMenu();
      callbacks.onOpenAbility();
    });
    document.getElementById('tab-char').addEventListener('click', () => {
      closeMenu();
      callbacks.onOpenChar();
    });
    document.getElementById('tab-journey').addEventListener('click', () => {
      closeMenu();
      callbacks.onOpenJourney();
    });
    document.getElementById('tab-menu').addEventListener('click', () => {
      closeMenu();
      callbacks.onOpenMenu();
    });
  }

  window.Game.Input = { wireInput };
})();
