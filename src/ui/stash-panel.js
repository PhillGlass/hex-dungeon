/**
 * stash-panel.js
 *
 * The screen of the stash of the mini towns (design-doc §5 «Baule»), opened by Open on the stash: a STATION of the sheet (ui/sheet.js), like a shop. Two tabs,
 * Backpack and Stash, with the filters by type and the weight carried. A tap on an item opens its accordion: Put in stash / Take (or why not: Too heavy, its
 * weight in red), Put in stash… / Take… for a pile of what stacks (the slider), Info. What does not stack moves one at a time. Ingredients go in too.
 * Every change is a command through the `controller` of main.js (Commands.stashDeposit, stashWithdraw).
 * Depends on: ui/sheet.js, ui/modal.js, ui/quantity-dialog.js, entity-model, stats-engine.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const EM = () => G().EntityModel;
  const M = () => G().Modal;
  const S = () => G().Sheet;
  let controller = null;
  const state = { tab: 'stash', filter: 'all', expanded: null };
  let justOpened = false;

  function init(modalController) { controller = modalController; }

  const el = (tag, attrs, children) => M().el(tag, attrs, children);
  const isOpen = () => S().stationOpen('stash');
  const partOf = (stack) => EM().instancePart(stack);
  const keyOf = (stack) => `${state.tab}:${stack.itemId}:${JSON.stringify(partOf(stack))}`;

  const FILTERS = [
    { id: 'weapon', label: 'Weapon', categories: ['weapon', 'ammunition'] },
    { id: 'armor', label: 'Armor', categories: ['armor'] },
    { id: 'consumable', label: 'Consumable', categories: ['consumable'] },
    { id: 'magic', label: 'Magic', categories: ['magic', 'wand'] },
    { id: 'ingredient', label: 'Ingredient', categories: ['ingredient'] },
    { id: 'quest', label: 'Quest', categories: ['quest'] },
  ];

  function open() {
    state.tab = 'stash';
    state.filter = 'all';
    state.expanded = null;
    S().openStation('stash', view);
  }

  const redraw = () => S().redrawStation();
  function afterChange() { state.expanded = null; redraw(); }

  function view() {
    const tab = (id, label) => {
      const t = el('button', { class: 'equip-tab' + (state.tab === id ? ' on' : ''), 'data-tab': id, text: label });
      t.addEventListener('click', () => { state.tab = id; state.filter = 'all'; state.expanded = null; redraw(); });
      return t;
    };
    return { title: el('div', { class: 'equip-tabs' }, [tab('backpack', 'Backpack'), tab('stash', 'Stash')]), body: content() };
  }

  function content() {
    const character = controller.getCharacter();
    const stacks = state.tab === 'stash' ? (controller.getRun().stash || []) : character.inventory;
    const dataOf = (s) => EM().lookupItem(s.itemId);
    const present = FILTERS.filter((f) => stacks.some((s) => dataOf(s) && f.categories.includes(dataOf(s).category)));
    if (state.filter !== 'all' && !present.some((f) => f.id === state.filter)) state.filter = 'all';
    const chips = [{ id: 'all', label: 'All' }].concat(present).map((f) => {
      const chip = el('button', { class: 'filter-tab' + (state.filter === f.id ? ' active' : ''), 'data-filter': f.id, text: f.label });
      chip.addEventListener('click', () => { state.filter = f.id; state.expanded = null; redraw(); });
      return chip;
    });
    const filter = FILTERS.find((f) => f.id === state.filter);
    const shown = stacks.filter((s) => dataOf(s) && (filter ? filter.categories.includes(dataOf(s).category) : true));
    const list = el('div', { class: 'item-list' });
    shown.forEach((stack) => itemRow(list, stack));
    if (!shown.length) list.appendChild(M().emptyNotice(state.tab === 'stash' ? 'The stash is empty.' : 'Nothing in the backpack.'));
    return el('div', { class: 'equip-body' }, [
      el('div', { class: 'filter-tabs' }, chips),
      G().Modal.carryingLine(character),
      list,
    ]);
  }

  function itemRow(list, stack) {
    const data = EM().lookupItem(stack.itemId);
    const character = controller.getCharacter();
    const taking = state.tab === 'stash';
    const tooHeavy = taking && EM().maxQuantityThatFits(character, stack.itemId, 1, partOf(stack)) < 1;
    const key = keyOf(stack);
    const summary = M().itemSummary(data, stack);
    const desc = el('div', { class: 'item-row-desc' });
    const kg = `${EM().unitWeightKg(data, stack)}kg`;
    const at = tooHeavy ? summary.lastIndexOf(kg) : -1;
    if (data.category === 'ingredient') desc.appendChild(M().essenceNode(data.essences)); // (its essences)
    else if (at >= 0) {
      desc.appendChild(document.createTextNode(summary.slice(0, at)));
      desc.appendChild(el('span', { class: 'too-heavy', text: kg }));
      desc.appendChild(document.createTextNode(summary.slice(at + kg.length)));
    } else desc.textContent = summary;
    const node = el('div', { class: 'item-row clickable' + (state.expanded === key ? ' expanded' : '') }, [
      M().iconNode(data.icon, undefined, EM().iconColorOf(data, stack)),
      el('div', { class: 'item-row-text' }, [
        el('div', { class: 'item-row-name', text: EM().itemName(data, stack) }, [stack.quantity > 1 ? el('span', { class: 'item-row-stock', text: ` ×${stack.quantity}` }) : null]),
        desc,
      ]),
    ]);
    node.addEventListener('click', () => { state.expanded = state.expanded === key ? null : key; justOpened = !!state.expanded; redraw(); justOpened = false; });
    list.appendChild(node);
    if (state.expanded !== key) return;
    const label = taking ? 'Take' : 'Put in stash';
    const move = (q) => {
      const r = taking ? controller.onStashWithdraw(stack.itemId, partOf(stack), q) : controller.onStashDeposit(stack.itemId, partOf(stack), q);
      if (r && !r.ok && r.reason) controller.log(`Stash: ${r.reason}.`);
      afterChange();
    };
    const actions = [{ label, note: tooHeavy ? 'Too heavy' : undefined, disabled: tooHeavy, onClick: () => move(1) }];
    const most = taking ? EM().maxQuantityThatFits(character, stack.itemId, stack.quantity, partOf(stack)) : stack.quantity;
    if ((data.stackable || data.category === 'ingredient') && most > 1) {
      actions.push({ label: label + '…', onClick: () => G().QuantityDialog.ask({ title: label, subtitle: EM().itemName(data, stack), max: most, confirmLabel: label, onConfirm: move, show: (v) => S().push(v), back: () => S().pop() }) });
    }
    actions.push({ label: 'Info', onClick: () => S().push(M().itemInfoView(data, stack)) });
    const acc = el('div', { class: 'accordion' }, [el('div', { class: 'accordion-inner' }, [M().buildActionList(actions)])]);
    acc.style.transitionDuration = G().Rules.ui.sheetAnimationMs + 'ms';
    if (justOpened) { acc.classList.add('collapsed'); setTimeout(() => { void acc.offsetHeight; acc.classList.remove('collapsed'); }, 0); }
    list.appendChild(acc);
  }

  window.Game.StashPanel = { init, open, isOpen };
})();
