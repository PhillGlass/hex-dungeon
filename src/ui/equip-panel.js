/**
 * equip-panel.js
 *
 * The Equip screen (design-doc §10, "Equip e Inventory"): the sheet of the Equip tab (ui/sheet.js) with two tabs of its own, Equip and Inventory, closed only by its
 * cross (or by the tab of the bar) and that no action closes. The Equip tab shows what the character wears in the 3×3 grid (Necklace | Body | Quiver, Hand 1 | Belt |
 * Hand 2, Ring 1 | Boots | Ring 2), the quick slots, the weight carried by the body and the dodge it leaves. The Inventory tab lists the backpack with a filter by type (only the
 * types there are items of). A tap on an EMPTY slot opens the Inventory showing only what fits that slot (nothing happens if there is nothing). A tap on an item
 * opens, under it, the ACCORDION of its actions (one at a time; a second tap closes it); what an action needs to show (an item's card, a quantity, a hand or a slot to
 * choose, a comparison) is a sub-view that replaces the content of the sheet, and its cross or Cancel go back to where it was. It owns the flow, never the game: every
 * change is a command through the `controller` of main.js.
 * Depends on: ui/sheet.js, ui/modal.js, ui/quantity-dialog.js, entity-model, stats-engine, data/items-data.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const EM = () => G().EntityModel;
  const M = () => G().Modal;
  const S = () => G().Sheet;
  let controller = null;
  // The tab shown, the filter of the Inventory by type, when the Inventory was opened from an empty slot that slot, and the item whose accordion is open (a key).
  const state = { tab: 'equip', filter: 'all', slotFilter: null, expanded: null };
  // What a tap on an item is animating while the screen is drawn again: the accordion that opens and the one that closes (keys), and the nodes waiting to move.
  let anim = { open: null, close: null };
  let pending = [];

  function init(modalController) {
    controller = modalController;
  }

  // The filters of the Inventory (ammunition is a kind of weapon here). Ingredients have a list of their own: they are not in "All".
  const FILTERS = [
    { id: 'weapon', label: 'Weapon', categories: ['weapon', 'ammunition'] },
    { id: 'armor', label: 'Armor', categories: ['armor'] },
    { id: 'consumable', label: 'Consumable', categories: ['consumable'] },
    { id: 'magic', label: 'Magic', categories: ['magic'] },
    { id: 'ingredient', label: 'Ingredient', categories: ['ingredient'] },
    { id: 'quest', label: 'Quest', categories: ['quest'] },
  ];
  const GRID = ['necklace1', 'body1', 'quiver1', 'hand1', 'belt1', 'hand2', 'ring1', 'boots1', 'ring2']; // the 3×3 grid, row by row

  const el = (tag, attrs, children) => M().el(tag, attrs, children);
  /** In combat the backpack is out of reach: its items can only be looked at (design-doc §4). */
  const locked = () => controller.getRun().mode === 'combat';
  const isOpen = () => S().current() === 'equip';

  /** Shows a sub-view: over the Equip sheet when it is open; otherwise (a hand chosen from the quick bar of the map) as a centred window. */
  const showView = (view) => (isOpen() ? S().push(view) : M().open(view.title, view.body, view.footer || []));
  /** Takes the sub-view away (back to the one before). */
  const back = () => (isOpen() ? S().pop() : M().close());

  function slotLabel(slotKey) {
    const match = slotKey.match(/^([a-z]+)(\d+)$/);
    if (!match) return slotKey;
    if (match[1] === 'quick') return 'Quick ' + match[2]; // (an empty quick slot on the Equip tab shows only its number)
    const def = EM().EQUIP_SLOTS.find((s) => s.type === match[1]);
    const label = def ? def.label : match[1];
    return def && def.count > 1 ? `${label} ${match[2]}` : label;
  }

  const countOf = (item) => (item.quantity > 1 ? ` \u00D7${item.quantity}` : '');
  const stackName = (stack, data) => EM().itemName(data, stack) + countOf(stack);
  const partOf = (stack) => EM().instancePart(stack); // (its wear and make: what tells this copy apart)

  // --- Opening and drawing -----------------------------------------------------------------------------------------------------------

  /** Opens the screen on a tab (it keeps the one it was on by default), or draws it again if it is already open. */
  function open(tab) {
    if (tab) { state.tab = tab; state.slotFilter = null; }
    if (!isOpen()) state.expanded = null;
    S().open('equip', view());
  }

  /** The Inventory showing what fits `slotKey` (from a tap on an empty slot, or on the empty slot of the quick bar). Nothing happens if nothing fits or in combat. */
  function openForSlot(slotKey) {
    if (locked() || EM().stacksForSlot(controller.getCharacter(), slotKey).length === 0) return;
    state.tab = 'inventory';
    state.slotFilter = slotKey;
    state.expanded = null;
    if (!isOpen()) S().open('equip', view());
    else { S().popToBase(); render(); }
  }

  const view = () => ({ title: titleNode(), body: content() });

  function render() {
    S().redraw('equip', view());
  }

  /** What every command leaves behind: the sub-views go, no accordion stays open, the screen is drawn again with what changed. */
  function afterChange() {
    state.expanded = null;
    S().popToBase();
    render();
  }

  /** Opens the accordion of the item `key`, or closes it if it was the one open (one at a time): the one that opens grows, the one that closes shrinks (no jump). */
  function toggle(key) {
    const previous = state.expanded;
    state.expanded = previous === key ? null : key;
    anim = { open: state.expanded, close: previous };
    render();
    flushAccordions();
    anim = { open: null, close: null };
  }

  /** True for the accordion that is open and for the one that is closing right now (it is drawn once more, to shrink). */
  const showsAccordion = (key) => state.expanded === key || anim.close === key;

  /**
   * The accordion of an item's actions: a column of buttons, all the same size, in a wrapper that grows and shrinks (`.accordion`). One that opens starts collapsed and
   * one that closes starts open: `flushAccordions` changes them once they are on the screen, so that the change is a transition.
   */
  function accordionNode(key, actions, extraClass) {
    const node = el('div', { class: 'accordion' + (extraClass ? ' ' + extraClass : ''), 'data-key': key }, [el('div', { class: 'accordion-inner' }, [M().buildActionList(actions)])]);
    node.style.transitionDuration = G().Rules.ui.sheetAnimationMs + 'ms';
    if (state.expanded === key && anim.open === key) { node.classList.add('collapsed'); pending.push({ node, opening: true }); }
    else if (state.expanded !== key) pending.push({ node, opening: false });
    return node;
  }

  function flushAccordions() {
    const list = pending;
    pending = [];
    list.forEach(({ node, opening }) => {
      void node.offsetHeight; // the starting state is on the screen before it changes
      node.classList.toggle('collapsed', !opening);
      if (opening) return;
      if (getComputedStyle(node).transitionProperty === 'none') node.remove(); // (transitions switched off: nothing to wait for)
      else setTimeout(() => node.remove(), G().Rules.ui.sheetAnimationMs + 40);
    });
  }

  function titleNode() {
    const tab = (id, label) => {
      const t = el('button', { class: 'equip-tab' + (state.tab === id ? ' on' : ''), 'data-tab': id, text: label });
      t.addEventListener('click', () => { state.tab = id; state.slotFilter = null; state.expanded = null; render(); });
      return t;
    };
    return el('div', { class: 'equip-tabs' }, [tab('equip', 'Equip'), tab('inventory', 'Inventory')]);
  }

  function content() {
    return state.tab === 'equip' ? equipTab() : inventoryTab();
  }

  // --- The Equip tab -----------------------------------------------------------------------------------------------------------------

  function slotTile(slotKey) {
    const item = controller.getCharacter().equipment[slotKey];
    const quickNumber = slotKey.startsWith('quick') ? slotKey.slice(5) : null;
    const children = [item ? M().iconNode(item.icon, 24, G().EntityModel.iconColorOf(item)) : null, // an empty slot is just its name (an empty quick slot, its number)
      el('div', { class: 'equip-slot-label', text: item ? item.name + countOf(item) : (quickNumber || slotLabel(slotKey)) })];
    if (item && typeof item.durability === 'number') {
      children.push(el('div', { class: 'equip-dur' }, [el('i', { style: `width: ${Math.max(0, Math.min(100, item.durability))}%` })]));
    }
    const tile = el('div', { class: 'equip-slot' + (item ? ' filled' : '') + (state.expanded === 'worn:' + slotKey ? ' expanded' : ''), 'data-slot': slotKey }, children);
    tile.addEventListener('click', () => (item ? toggle('worn:' + slotKey) : openForSlot(slotKey)));
    return tile;
  }

  /** The tiles of a grid, with the accordion of the open item right after the row it is in (full width). */
  function tilesWithAccordion(keys, perRow) {
    const nodes = [];
    keys.forEach((key, i) => {
      nodes.push(slotTile(key));
      const rowEnd = (i + 1) % perRow === 0 || i === keys.length - 1;
      if (!rowEnd) return;
      const rowKeys = keys.slice(Math.floor(i / perRow) * perRow, i + 1);
      rowKeys.filter((k) => showsAccordion('worn:' + k) && controller.getCharacter().equipment[k])
        .forEach((k) => nodes.push(accordionNode('worn:' + k, equippedActions(k), 'equip-accordion'))); // (the one that closes first, if two are in the same row)
    });
    return nodes;
  }

  function equipTab() {
    const character = controller.getCharacter();
    const { Stats } = G();
    const box = (label, value, over) => el('div', { class: 'char-box equip-sum-box' }, [el('span', { text: label }), el('span', { class: over ? 'too-heavy' : '', text: value })]);
    const grid = el('div', { class: 'equip-grid' }, tilesWithAccordion(GRID, 3));
    const quick = el('div', { class: 'equip-grid quick-row' }, tilesWithAccordion(EM().quickSlotKeys(), 6));
    return el('div', { class: 'equip-body' }, [
      locked() ? el('div', { class: 'modal-note', text: 'In combat your backpack is out of reach: you can only look at what is in it. You can still use what you wear and carry in your quick slots.' }) : null,
      el('div', { class: 'equip-summary' }, [
        box('Weight equipped', `${Stats.round1(Stats.equippedWeight(character))} / ${Stats.weightLimit(character)} kg`, Stats.equippedWeight(character) > Stats.weightLimit(character) + 1e-9), // red beyond the limit: in combat it cannot move (design-doc §5)
        box('Dodge', `${Stats.round1(Stats.dodge(character) * 100)}%`),
      ]),
      el('div', { class: 'modal-subheader', text: 'Equipment' }), grid,
      el('div', { class: 'modal-subheader', text: 'Quick slots' }), quick,
    ]);
  }

  // --- The Inventory tab ---------------------------------------------------------------------------------------------------------------

  function inventoryTab() {
    const character = controller.getCharacter();
    return state.slotFilter ? slotInventory(character) : fullInventory(character);
  }

  /** The row of a stack and, right under it when it is the open one, its accordion (`actions()`: what can be done with it). */
  function rowWithAccordion(list, stack, key, actions) {
    const data = EM().lookupItem(stack.itemId);
    const node = M().itemRow({ iconKey: data.icon, color: G().EntityModel.iconColorOf(data, stack), title: stackName(stack, data), subtitle: M().summaryNode(data, stack), onClick: () => toggle(key) });
    list.appendChild(node);
    if (state.expanded === key) node.classList.add('expanded');
    if (showsAccordion(key)) list.appendChild(accordionNode(key, actions()));
  }

  /** The Inventory opened from an empty slot: only what fits it; an item offers Equip (it goes into that slot) and Info; Cancel goes back to the Equip tab. */
  function slotInventory(character) {
    const slotKey = state.slotFilter;
    const list = el('div', { class: 'item-list' });
    EM().stacksForSlot(character, slotKey).forEach((stack) => rowWithAccordion(list, stack, packKey(stack), () => slotItemActions(stack, slotKey)));
    const cancel = el('button', { class: 'modal-btn', text: 'Cancel' });
    cancel.addEventListener('click', () => { state.tab = 'equip'; state.slotFilter = null; state.expanded = null; render(); });
    return el('div', { class: 'equip-body' }, [el('div', { class: 'modal-subheader', text: `Choose an item for ${slotLabel(slotKey)}` }), list, cancel]);
  }

  function fullInventory(character) {
    const { Stats } = G();
    const dataOf = (stack) => EM().lookupItem(stack.itemId);
    const present = FILTERS.filter((f) => character.inventory.some((s) => dataOf(s) && f.categories.includes(dataOf(s).category)));
    if (state.filter !== 'all' && !present.some((f) => f.id === state.filter)) state.filter = 'all'; // the last item of a type is gone: back to All
    const chips = [{ id: 'all', label: 'All' }].concat(present).map((f) => {
      const chip = el('button', { class: 'filter-tab' + (state.filter === f.id ? ' active' : ''), 'data-filter': f.id, text: f.label });
      chip.addEventListener('click', () => { state.filter = f.id; state.expanded = null; render(); });
      return chip;
    });
    const filter = FILTERS.find((f) => f.id === state.filter);
    const stacks = character.inventory.filter((stack) => {
      const data = dataOf(stack);
      if (!data) return false;
      return filter ? filter.categories.includes(data.category) : data.category !== 'ingredient';
    });
    const list = el('div', { class: 'item-list' });
    stacks.forEach((stack) => rowWithAccordion(list, stack, packKey(stack), () => backpackActions(stack)));
    if (!stacks.length) list.appendChild(M().emptyNotice('No items in this category.'));
    return el('div', { class: 'equip-body' }, [
      el('div', { class: 'filter-tabs' }, chips),
      G().Modal.carryingLine(character, ` \u00B7 ${character.gold} gold`),
      list,
    ]);
  }

  // --- What can be done with an item ----------------------------------------------------------------------------------------------------

  const ask = (title, stackOrItem, onConfirm) => G().QuantityDialog.ask({
    title, subtitle: stackOrItem.name || EM().lookupItem(stackOrItem.itemId).name, max: stackOrItem.quantity || 1, onConfirm, show: showView, back,
  });
  const packKey = (stack) => `pack:${stack.itemId}:${JSON.stringify(partOf(stack))}`;

  /** The actions of a stack of the backpack. In combat the backpack is out of reach: only Info. */
  function backpackActions(stack) {
    const data = EM().lookupItem(stack.itemId);
    if (!data) return [];
    const actions = [];
    if (!locked()) {
      const broken = typeof stack.durability === 'number' && stack.durability <= 0;
      // Something that can only sit in a quick slot (a potion, a scroll…) has no "Equip": its one place is "Put in quick slot".
      if (data.slot && data.slot !== 'quick' && !broken) actions.push({ label: 'Equip', onClick: () => beginEquip(stack) });
      if ((data.slot === 'hand' || data.slot === 'quick') && !broken) actions.push({ label: 'Put in quick slot', onClick: () => putInQuickSlot(stack) });
      if (data.repair) actions.push({ label: 'Repair\u2026', onClick: () => openRepair() }); // a repair kit: the list of what it can mend
      else if (data.coating) actions.push({ label: 'Apply', onClick: () => openUnguent({ itemId: stack.itemId, part: partOf(stack) }) }); // an unguent: on a weapon in hand
      else if (data.category === 'consumable') actions.push({ label: data.useLabel || 'Consume', onClick: () => { controller.onConsumeFromInventory(stack.itemId); afterChange(); } });
      if (repairEntry('backpack', stack)) actions.push({ label: 'Repair', onClick: () => { controller.onRepair('backpack', stack.itemId, partOf(stack)); afterChange(); } });
      if (data.category !== 'quest') actions.push({ label: 'Drop', onClick: () => ask('Drop', Object.assign({ name: EM().itemName(data, stack) }, stack), (q) => { controller.onDropFromInventory(stack.itemId, partOf(stack), q); afterChange(); }) });
    }
    actions.push({ label: 'Info', onClick: () => showView(M().itemInfoView(data, stack)) });
    return actions;
  }

  /** A stack chosen for a given empty slot: Equip (Put in quick slot, for a quick slot) puts it there, asking how many of a pile; Info. Then back to the Equip tab. */
  function slotItemActions(stack, slotKey) {
    const data = EM().lookupItem(stack.itemId);
    const done = () => { state.tab = 'equip'; state.slotFilter = null; afterChange(); };
    const equipHere = (quantity) => {
      if (EM().quickSlotKeys().includes(slotKey)) controller.onAddToQuickSlot(stack.itemId, slotKey, partOf(stack), quantity);
      else controller.onEquip(stack.itemId, slotKey, partOf(stack), quantity);
      done();
    };
    const pile = stack.quantity > 1 && (EM().quickSlotKeys().includes(slotKey) || data.slot === 'quiver');
    const toQuickSlot = EM().quickSlotKeys().includes(slotKey);
    return [
      { label: toQuickSlot ? 'Put in quick slot' : 'Equip', onClick: () => (pile ? ask(toQuickSlot ? 'Put in quick slot' : 'Equip', Object.assign({ name: EM().itemName(data, stack) }, stack), equipHere) : equipHere()) },
      { label: 'Info', onClick: () => showView(M().itemInfoView(data, stack)) },
    ];
  }

  /** Something worn or in a quick slot. Always Info and Drop (free); from a quick slot Equip (weapon, shield) or Use; from a hand Put in quick slot; Unequip / Take out not in combat. */
  function equippedActions(slotKey) {
    const character = controller.getCharacter();
    const item = character.equipment[slotKey];
    if (!item) return [];
    const inQuickSlot = EM().quickSlotKeys().includes(slotKey);
    const actions = [{ label: 'Info', onClick: () => showView(M().itemInfoView(item)) }];
    if (repairEntry(slotKey)) actions.push({ label: 'Repair', onClick: () => { controller.onRepair(slotKey); afterChange(); } }); // (with a kit, out of combat)
    if (inQuickSlot && EM().lookupItem(item.id).repair) {
      actions.push({ label: 'Repair\u2026', onClick: () => openRepair() });
    } else if (inQuickSlot) {
      actions.push(EM().isWieldable(item)
        ? { label: 'Equip', onClick: () => { state.expanded = null; openHandChooser(slotKey); } } // (here with the comparison, as from the backpack)
        : { label: 'Use', onClick: () => { controller.onUseQuickSlot(slotKey); afterChange(); } });
    } else if (EM().isWieldable(item) && EM().emptyQuickSlotKeys(character).length > 0) {
      actions.push({ label: 'Put in quick slot', onClick: () => { controller.onStowInQuickSlot(slotKey); afterChange(); } });
    }
    if (!locked()) {
      actions.push({ label: inQuickSlot ? 'Take out' : 'Unequip', onClick: () => ask(inQuickSlot ? 'Take out' : 'Unequip', item, (q) => { controller.onUnequip(slotKey, q); afterChange(); }) });
    }
    actions.push({ label: 'Drop', onClick: () => ask('Drop', item, (q) => { controller.onDropEquipped(slotKey, q); afterChange(); }) });
    return actions;
  }

  // --- Repair (design-doc §5): a kit mends one item; out of combat ------------------------------------------------------------------------

  /** What the kit can do to the item in `where` (a slot, or 'backpack' with its `stack`) now, or null (no kit, a fight, broken, at the cap). */
  function repairEntry(where, stack) {
    if (G().Repair.repairBlocker(controller.getRun())) return null;
    return G().Repair.repairable(controller.getCharacter()).find((e) => e.where === where
      && (where !== 'backpack' || (e.itemId === stack.itemId && JSON.stringify(e.part) === JSON.stringify(partOf(stack))))) || null;
  }

  /** Where an item to repair is, for its row: a slot's name, or the backpack. */
  const placeOf = (where) => (where === 'backpack' ? 'Backpack' : slotLabel(where));

  /**
   * The list of what a repair kit can mend (design-doc §5): a row per item that wears, worn or in the backpack, with where it is and what the kit
   * makes of it («42% → 67%»); a tap repairs it with one kit and the list stays, with what is left. Out of combat only (the caller checks).
   */
  function openRepair() {
    const run = controller.getRun();
    const blocked = G().Repair.repairBlocker(run);
    if (blocked) { controller.log(`Repair Kit: ${blocked}.`); return; }
    const entries = G().Repair.repairable(controller.getCharacter());
    const kits = (controller.getCharacter().inventory || []).filter((s) => (EM().lookupItem(s.itemId) || {}).repair).reduce((n, s) => n + s.quantity, 0)
      + EM().quickSlotKeys().map((k) => controller.getCharacter().equipment[k]).filter((i) => i && EM().lookupItem(i.id).repair).reduce((n, i) => n + (i.quantity || 1), 0);
    const body = entries.length === 0 ? M().emptyNotice('Nothing the kit can mend: what wears is whole enough, or broken (an armourer\u2019s work).')
      : el('div', { class: 'item-list' }, entries.map((e) => M().itemRow({
        iconKey: e.icon, color: EM().iconColorOf(EM().lookupItem(e.itemId), e.part), title: e.name,
        subtitle: `${placeOf(e.where)} \u00B7 ${Math.round(e.durability)}% \u2192 ${Math.round(e.after)}%`,
        onClick: () => { controller.onRepair(e.where, e.itemId, e.part); back(); if (isOpen()) render(); if (!G().Repair.repairBlocker(controller.getRun())) openRepair(); },
      })));
    showView({ title: `Repair \u2014 choose an item (${kits} ${kits === 1 ? 'kit' : 'kits'})`, body, footer: [{ label: 'Close', onClick: back }] });
  }

  // --- Equip from the backpack: which slot, a comparison, how many -------------------------------------------------------------------

  function beginEquip(stack) {
    const data = EM().lookupItem(stack.itemId);
    if (data.slot === 'quick') { putInQuickSlot(stack); return; }
    const keys = EM().equipSlotKeysFor(data); // a two-handed weapon (hand1) and a shield (hand2) have one place: nothing to choose
    if (keys.length > 1) openSlotChooser(stack, keys);
    else resolveEquip(stack, keys[0]);
  }

  /**
   * The one view that asks WHERE an item goes (which hand, which ring), for an item from the backpack and for one from a quick slot: a row per slot with what it holds
   * now (its icon) or, when it is empty, a fist for a hand and `emptyIconKey` (the item's own icon) for any other slot. `subtitle(occupant)` is the second line;
   * `onChoose(slotKey)` what the tap does.
   */
  function slotChoiceView(title, slotKeys, emptyIconKey, subtitle, onChoose, emptyColor) {
    const character = controller.getCharacter();
    const list = el('div', { class: 'item-list' }, slotKeys.map((slotKey) => {
      const occupant = character.equipment[slotKey];
      const isHand = slotKey === 'hand1' || slotKey === 'hand2';
      return M().itemRow({
        iconKey: occupant ? occupant.icon : isHand ? G().ItemsData.naturalWeapons.fists.icon : emptyIconKey,
        color: occupant ? G().EntityModel.iconColorOf(occupant) : isHand ? G().EntityModel.iconColorOf(G().ItemsData.naturalWeapons.fists) : emptyColor,
        title: slotLabel(slotKey), subtitle: subtitle(occupant), onClick: () => onChoose(slotKey),
      });
    }));
    showView({ title, body: list, footer: [{ label: 'Cancel', onClick: back }] });
  }

  function openSlotChooser(stack, slotKeys) {
    const data = EM().lookupItem(stack.itemId);
    slotChoiceView(`Equip ${EM().itemName(data, stack)} \u2014 choose slot`, slotKeys, data.icon,
      (occupant) => (occupant ? `Currently: ${occupant.name}` : 'Empty'), (slotKey) => { back(); resolveEquip(stack, slotKey); }, G().EntityModel.iconColorOf(data, stack));
  }

  function resolveEquip(stack, slotKey) {
    const character = controller.getCharacter();
    const data = EM().lookupItem(stack.itemId);
    const target = EM().handFor(data, slotKey);
    const occupant = EM().displacedBy(character, data, slotKey)[0]; // what it would send back: the slot's own item, else what a two-handed weapon or a shield pushes out of the other hand
    const equip = (quantity) => { controller.onEquip(stack.itemId, target, partOf(stack), quantity); afterChange(); };
    if (data.slot === 'quiver') { ask('Equip', Object.assign({ name: EM().itemName(data, stack) }, stack), equip); return; } // (ammunition: it stacks on the same kind, replaces another; nothing to compare)
    if (!occupant) { equip(); return; }
    const incoming = EM().instantiate(data, stack); // (its wear and make count in the comparison)
    showView(M().comparisonView(window.Game.ItemCompare.compareEquip(character, incoming, slotKey), () => equip(), back));
  }

  /** From the backpack into a quick slot: the engine picks the slot (the pile of the same kind, or the first free); only with none left does it ask which to replace. */
  function putInQuickSlot(stack) {
    const data = EM().lookupItem(stack.itemId);
    const put = (quantity) => {
      const result = controller.onAddToQuickSlot(stack.itemId, null, partOf(stack), quantity);
      if (result && result.needsChoice) { state.expanded = null; S().popToBase(); render(); openQuickSlotChooser(stack, quantity); } // (the quantity goes: the chooser takes its place)
      else afterChange();
    };
    ask('Put in quick slot', Object.assign({ name: EM().itemName(data, stack) }, stack), put);
  }

  function openQuickSlotChooser(stack, quantity) {
    const character = controller.getCharacter();
    const data = EM().lookupItem(stack.itemId);
    const list = el('div', { class: 'item-list' }, EM().quickSlotKeys().map((slotKey) => {
      const occupant = character.equipment[slotKey];
      const same = occupant && occupant.id === stack.itemId && data.stackable;
      return M().itemRow({
        iconKey: occupant ? occupant.icon : data.icon, color: occupant ? G().EntityModel.iconColorOf(occupant) : G().EntityModel.iconColorOf(data, stack), title: slotLabel(slotKey),
        subtitle: occupant ? (same ? `Stack here (currently \u00D7${occupant.quantity})` : `Replace: ${occupant.name}`) : 'Empty',
        onClick: () => { controller.onAddToQuickSlot(stack.itemId, slotKey, partOf(stack), quantity); afterChange(); },
      });
    }));
    showView({ title: `${EM().itemName(data, stack)} \u2014 choose quick slot`, body: list, footer: [{ label: 'Cancel', onClick: back }] });
  }

  /**
   * A weapon or shield in a quick slot is tapped (on the quick bar or in this screen): which hand? A two-handed weapon takes both and does not ask. What the
   * hand holds goes into the quick slot this item leaves; the seconds are those of the swap (design-doc §4). In this screen, when something comes out of the
   * hands, the comparison first, as from the backpack (design-doc §10 «Confronto oggetti»); from the quick bar of the map the swap is at once.
   */
  function openHandChooser(slotKey) {
    const character = controller.getCharacter();
    const item = character.equipment[slotKey];
    if (!item) return;
    const swap = (hand) => { controller.onSwapFromQuickSlot(slotKey, hand); if (isOpen()) afterChange(); else M().closeAll(); };
    const choose = (hand) => {
      if (!isOpen() || EM().equipmentAfterSwap(character, slotKey, hand).displaced.length === 0) { swap(hand); return; }
      showView(M().comparisonView(G().ItemCompare.compareSwap(character, slotKey, hand), () => swap(hand), back));
    };
    if (item.twoHanded || EM().isShield(item)) { choose(EM().handFor(item, 'hand1')); return; } // (both hands, or a shield's own hand: no question)
    slotChoiceView(`${item.name} \u2014 which hand? (${G().Stats.swapSeconds(character)} s)`, ['hand1', 'hand2'], item.icon,
      (occupant) => (occupant ? `${occupant.name} goes to a quick slot` : 'Empty'), (hand) => { if (isOpen()) back(); choose(hand); }, G().EntityModel.iconColorOf(item));
  }

  /**
   * Puts an unguent (`from`: { slotKey } or { itemId, part }) on a weapon in hand (design-doc §5 «Alchimia»): with one weapon at once, with two it asks
   * which hand; with none it says so.
   */
  function openUnguent(from) {
    const character = controller.getCharacter();
    const hands = G().Alchemy.coatableHands(character);
    const unguent = EM().lookupItem(from.slotKey ? character.equipment[from.slotKey].id : from.itemId);
    const apply = (hand) => {
      const r = controller.onApplyUnguent(from, hand);
      if (r && !r.ok && r.reason) controller.log(`${unguent.name}: ${r.reason}.`);
      if (isOpen()) afterChange(); else M().closeAll();
    };
    if (hands.length === 0) { controller.log(`${unguent.name}: no weapon in hand to put it on.`); return; }
    if (hands.length === 1) { apply(hands[0]); return; }
    slotChoiceView(`${unguent.name} \u2014 on which weapon? (${G().Stats.quickSlotSeconds(character, G().Rules.alchemy.applySeconds)} s)`, hands, unguent.icon,
      (occupant) => (occupant ? occupant.name : 'Empty'), (hand) => { back(); apply(hand); }, EM().iconColorOf(unguent));
  }

  window.Game.EquipPanel = { init, open, openForSlot, openHandChooser, openRepair, openUnguent, render, isOpen };
})();
