/**
 * shop-panel.js
 *
 * The screen of a shop (design-doc §5 «Negozi, armaiolo e baule»), opened by Trade on the person of a shop: a STATION of the sheet (ui/sheet.js), so the panels
 * of the bar open over it and give it back, and only its cross closes it. On top the person (its icon), its name and the character's gold; under it the tabs
 * Buy, Sell and, where the shop has the service, Repair.
 *  - Buy: the goods of the shop, each with how many it has and its price; what the character cannot pay has its price off, what it cannot carry its weight in
 *    red. A tap opens the accordion: Buy (or why not), Buy… for a pile of what stacks (the slider: the gold and the weight of that many), Compare for what
 *    can be worn, Info. What does not stack is bought one at a time.
 *  - Sell: what is in the backpack (never what is worn) that the shop buys, each at its selling price; Sell, Sell… for a pile of what stacks, Info.
 *  - Repair: every item that wears below its maximum, worn (with a chip of its slot) or in the backpack, with its price; a tap repairs it; Repair all.
 * It owns the flow, never the game: every change is a command through the `controller` of main.js (Commands.buyItem, sellItem, shopRepair, shopRepairAll).
 * Depends on: ui/sheet.js, ui/modal.js, ui/quantity-dialog.js, entity-model, item-value, shop-engine, item-compare, stats-engine, data/shops-data.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const EM = () => G().EntityModel;
  const M = () => G().Modal;
  const S = () => G().Sheet;
  let controller = null;
  // The shop shown ({ visit, shopId }), its tab, the filter by type, and the item whose accordion is open.
  const state = { ref: null, tab: 'buy', filter: 'all', expanded: null };

  function init(modalController) { controller = modalController; }

  const el = (tag, attrs, children) => M().el(tag, attrs, children);
  const isOpen = () => S().stationOpen('shop');

  // The filters of the lists (as the Stash's: ingredients have their own and are in All too, being goods here; a wand is magic).
  const FILTERS = [
    { id: 'weapon', label: 'Weapon', categories: ['weapon', 'ammunition'] },
    { id: 'armor', label: 'Armor', categories: ['armor'] },
    { id: 'consumable', label: 'Consumable', categories: ['consumable'] },
    { id: 'magic', label: 'Magic', categories: ['magic', 'wand'] },
    { id: 'ingredient', label: 'Ingredient', categories: ['ingredient'] },
  ];

  const stock = () => (state.ref ? G().ShopEngine.stockOf(controller.getRun(), state.ref.visit, state.ref.shopId) : null);
  const shopData = () => G().ShopsData[stock() ? stock().shopId : state.ref.shopId]; // (the merchant of the room: the kind he turned out to be)
  const partOf = (stack) => EM().instancePart(stack);
  const keyOf = (prefix, stack) => `${prefix}:${stack.itemId}:${JSON.stringify(partOf(stack))}`;
  const nameOf = (data, stack) => EM().itemName(data, stack);

  /** Opens the screen of the shop `ref` on its Buy tab. */
  function open(ref) {
    state.ref = ref;
    state.tab = 'buy';
    state.filter = 'all';
    state.expanded = null;
    S().openStation('shop', view);
  }

  function view() {
    if (!stock()) return { title: el('div', { class: 'modal-title', text: 'Shop' }), body: M().emptyNotice('Nobody trades here.') };
    const tabs = ['buy', 'sell'].concat((stock().services || []).includes('repair') ? ['repair'] : []).concat(teachable().length ? ['learn'] : []);
    if (!tabs.includes(state.tab)) state.tab = 'buy';
    const body = el('div', { class: 'equip-body' }, [segment(tabs)].concat(state.tab === 'repair' ? repairTab() : state.tab === 'learn' ? learnTab() : listTab()));
    const v = { title: header(), body };
    if (state.tab === 'repair') v.footer = repairFooter();
    return v;
  }

  /** What every command leaves behind: no accordion open, the screen drawn again. */
  function afterChange() {
    state.expanded = null;
    S().redrawStation();
  }

  const redraw = () => S().redrawStation();

  function header() {
    const object = Object.values(G().ObjectData).find((o) => o.shop === state.ref.shopId) || {};
    return el('div', { class: 'shop-head' }, [
      el('div', { class: 'shop-portrait', html: window.Game.iconSvg(object.icon || 'GiKnapsack', 26) }),
      el('div', {}, [el('div', { class: 'shop-name', text: shopData().name }), M().goldNode(`${controller.getCharacter().gold} gold`, 'shop-gold')]),
    ]);
  }

  function segment(tabs) {
    const labels = { buy: 'Buy', sell: 'Sell', repair: 'Repair', learn: 'Learn' };
    return el('div', { class: 'shop-tabs' }, tabs.map((id) => {
      const b = el('button', { class: 'shop-tab' + (state.tab === id ? ' on' : ''), 'data-tab': id, text: labels[id] });
      b.addEventListener('click', () => { state.tab = id; state.filter = 'all'; state.expanded = null; redraw(); });
      return b;
    }));
  }

  // --- Buy and Sell -----------------------------------------------------------------------------------------------------------------------------

  function listTab() {
    const character = controller.getCharacter();
    const buying = state.tab === 'buy';
    const stacks = buying ? stock().items
      : character.inventory.filter((s) => G().ShopEngine.buys(shopData(), EM().lookupItem(s.itemId))); // (ingredients: only the alchemists buy them)
    const dataOf = (s) => EM().lookupItem(s.itemId);
    const present = FILTERS.filter((f) => stacks.some((s) => dataOf(s) && f.categories.includes(dataOf(s).category)));
    if (state.filter !== 'all' && !present.some((f) => f.id === state.filter)) state.filter = 'all';
    const chips = [{ id: 'all', label: 'All' }].concat(present).map((f) => {
      const chip = el('button', { class: 'filter-tab' + (state.filter === f.id ? ' active' : ''), 'data-filter': f.id, text: f.label });
      chip.addEventListener('click', () => { state.filter = f.id; state.expanded = null; redraw(); });
      return chip;
    });
    const filter = FILTERS.find((f) => f.id === state.filter);
    const shown = stacks.filter((s) => dataOf(s) && (!filter || filter.categories.includes(dataOf(s).category)));
    const list = el('div', { class: 'item-list' });
    shown.forEach((stack) => (buying ? buyRow(list, stack) : sellRow(list, stack)));
    if (!shown.length) list.appendChild(M().emptyNotice(buying ? 'Nothing left to buy.' : 'Nothing this shop would buy.'));
    return [
      el('div', { class: 'filter-tabs' }, chips),
      G().Modal.carryingLine(character),
      list,
    ];
  }

  /** A row: icon, name with how many (in the stock: always), the summary (its weight in red when it does not fit), the price (off when it cannot be paid). */
  function row(stack, opts) {
    const data = EM().lookupItem(stack.itemId);
    const summary = M().itemSummary(data, stack);
    const desc = el('div', { class: 'item-row-desc' });
    const kg = `${EM().unitWeightKg(data, stack)}kg`;
    const at = opts.tooHeavy ? summary.lastIndexOf(kg) : -1;
    if (data.category === 'ingredient') desc.appendChild(M().essenceNode(data.essences)); // (an ingredient: its essences, design-doc §5 «Alchimia»)
    else if (at >= 0) {
      desc.appendChild(document.createTextNode(summary.slice(0, at)));
      desc.appendChild(el('span', { class: 'too-heavy', text: kg }));
      desc.appendChild(document.createTextNode(summary.slice(at + kg.length)));
    } else desc.textContent = summary;
    const name = el('div', { class: 'item-row-name', text: nameOf(data, stack) }, [
      opts.count ? el('span', { class: 'item-row-stock', text: ` ×${stack.quantity}` }) : null,
    ]);
    const node = el('div', { class: 'item-row clickable' + (state.expanded === opts.key ? ' expanded' : '') }, [
      M().iconNode(data.icon, undefined, EM().iconColorOf(data, stack)),
      el('div', { class: 'item-row-text' }, [name, desc]),
      M().goldNode(opts.price, 'item-row-price' + (opts.short ? ' short' : '')),
    ]);
    node.addEventListener('click', () => { state.expanded = state.expanded === opts.key ? null : opts.key; justOpened = !!state.expanded; redraw(); justOpened = false; });
    return node;
  }

  /** The accordion of the open item; the one that has just opened starts closed and grows (design-doc §10), once it is on the screen. */
  function accordion(actions) {
    const node = el('div', { class: 'accordion' }, [el('div', { class: 'accordion-inner' }, [M().buildActionList(actions)])]);
    node.style.transitionDuration = G().Rules.ui.sheetAnimationMs + 'ms';
    if (justOpened) {
      node.classList.add('collapsed');
      setTimeout(() => { void node.offsetHeight; node.classList.remove('collapsed'); }, 0);
    }
    return node;
  }
  let justOpened = false;

  /** How many of `stack` (bought at `price` each) the character can take now: the stock, the gold, the carry limit. */
  function affordable(stack, price) {
    const character = controller.getCharacter();
    return Math.min(stack.quantity, Math.floor(character.gold / price), EM().maxQuantityThatFits(character, stack.itemId, stack.quantity, partOf(stack)));
  }

  function buyRow(list, stack) {
    const { ItemValue } = G();
    const data = EM().lookupItem(stack.itemId);
    const price = ItemValue.price(stack.itemId, partOf(stack));
    const character = controller.getCharacter();
    const short = character.gold < price;
    const tooHeavy = EM().maxQuantityThatFits(character, stack.itemId, 1, partOf(stack)) < 1;
    const key = keyOf('buy', stack);
    list.appendChild(row(stack, { key, price, short, tooHeavy, count: true }));
    if (state.expanded !== key) return;
    const reason = short ? 'Not enough gold' : tooHeavy ? 'Too heavy' : null;
    const actions = [{ label: 'Buy', price: reason ? undefined : price, note: reason, disabled: !!reason, onClick: () => buy(stack, 1) }];
    const most = affordable(stack, price);
    if (data.stackable && most > 1) actions.push({ label: 'Buy…', onClick: () => askHowMany('Buy', stack, most, price, (q) => buy(stack, q)) });
    if (canCompare(data)) actions.push({ label: 'Compare', onClick: () => compare(stack, price, reason) });
    actions.push({ label: 'Info', onClick: () => S().push(M().itemInfoView(data, stack)) });
    list.appendChild(accordion(actions));
  }

  function sellRow(list, stack) {
    const data = EM().lookupItem(stack.itemId);
    const price = G().ItemValue.sellPrice(stack.itemId, partOf(stack));
    const key = keyOf('sell', stack);
    list.appendChild(row(stack, { key, price, count: stack.quantity > 1 }));
    if (state.expanded !== key) return;
    const actions = [{ label: 'Sell', price, onClick: () => sell(stack, 1) }];
    if (data.stackable && stack.quantity > 1) actions.push({ label: 'Sell…', onClick: () => askHowMany('Sell', stack, stack.quantity, price, (q) => sell(stack, q), true) });
    actions.push({ label: 'Info', onClick: () => S().push(M().itemInfoView(data, stack)) });
    list.appendChild(accordion(actions));
  }

  /** The slider for a pile: under it the gold of that many and the weight it adds (buying) or takes away (selling). */
  function askHowMany(title, stack, max, price, onConfirm, selling) {
    const data = EM().lookupItem(stack.itemId);
    const unit = EM().unitWeightKg(data, stack);
    G().QuantityDialog.ask({
      title, subtitle: nameOf(data, stack), max, start: selling ? max : 1, confirmLabel: title, onConfirm,
      show: (v) => S().push(v), back: () => S().pop(),
      summary: (q) => el('div', { class: 'quantity-total' }, [M().goldNode(price * q, 'acc-price'), el('span', { text: `· ${selling ? '−' : ''}${(unit * q).toFixed(2)}kg` })]),
    });
  }

  function buy(stack, quantity) {
    const r = controller.onBuy(state.ref, stack.itemId, partOf(stack), quantity);
    if (r && !r.ok && r.reason) controller.log(`${shopData().name}: ${r.reason}.`);
    afterChange();
  }

  function sell(stack, quantity) {
    const r = controller.onSell(state.ref, stack.itemId, partOf(stack), quantity);
    if (r && !r.ok && r.reason) controller.log(`${shopData().name}: ${r.reason}.`);
    afterChange();
  }

  /** What can be worn and compared with what the character wears (not what only sits in a quick slot, not arrows). */
  const canCompare = (data) => !!data.slot && data.slot !== 'quick' && data.slot !== 'quiver';

  /** The comparison of the item with what the character wears in its slot (as if it were equipped); its footer buys it. */
  function compare(stack, price, reason) {
    const data = EM().lookupItem(stack.itemId);
    const slotKey = EM().equipSlotKeysFor(data)[0];
    const comparison = G().ItemCompare.compareEquip(controller.getCharacter(), EM().instantiate(data, stack), slotKey);
    const v = M().comparisonView(comparison, () => {}, () => S().pop());
    v.title = 'Compare';
    v.footer = [
      { label: 'Back', onClick: () => S().pop() },
      reason ? { label: reason, disabled: true } : { label: 'Buy', primary: true, extra: M().goldNode(price, 'acc-price'), onClick: () => buy(stack, 1) },
    ];
    S().push(v);
  }

  // --- Learn (design-doc §5 «Alchimia»): the recipes the shop teaches -------------------------------------------------------------------------

  /** The recipes the shop teaches that the hero does not know (one learned elsewhere since is not offered). */
  const teachable = () => (stock().recipes || []).filter((id) => G().RecipesData[id] && !G().Alchemy.knows(controller.getRun(), id));

  function learnTab() {
    const character = controller.getCharacter();
    const list = el('div', { class: 'item-list' });
    teachable().forEach((id) => {
      const recipe = G().RecipesData[id];
      const data = EM().lookupItem(recipe.makes);
      const short = character.gold < recipe.price;
      const key = 'learn:' + id;
      const icon = M().iconNode(data.icon, undefined, EM().iconColorOf(data));
      icon.classList.add('recipe-badge');
      icon.appendChild(el('span', { class: 'rb', html: window.Game.iconSvg('GiScrollUnfurled', 10) }));
      const node = el('div', { class: 'item-row clickable' + (state.expanded === key ? ' expanded' : ''), 'data-recipe': id }, [
        icon,
        el('div', { class: 'item-row-text' }, [el('div', { class: 'item-row-name', text: data.name }), el('div', { class: 'item-row-desc' }, [M().essenceNode(recipe.needs.essences)])]),
        M().goldNode(recipe.price, 'item-row-price' + (short ? ' short' : '')),
      ]);
      node.addEventListener('click', () => { state.expanded = state.expanded === key ? null : key; justOpened = !!state.expanded; redraw(); justOpened = false; });
      list.appendChild(node);
      if (state.expanded !== key) return;
      list.appendChild(accordion([
        { label: 'Learn', price: short ? undefined : recipe.price, note: short ? 'Not enough gold' : undefined, disabled: short, onClick: () => {
          const r = controller.onLearn(state.ref, id);
          if (r && !r.ok && r.reason) controller.log(`${shopData().name}: ${r.reason}.`);
          afterChange();
        } },
        { label: 'Info', onClick: () => S().push(M().itemInfoView(data)) },
      ]));
    });
    return [el('div', { class: 'modal-subheader', text: 'Recipes' }), list];
  }

  // --- Repair -----------------------------------------------------------------------------------------------------------------------------------

  function slotLabel(slotKey) {
    const match = slotKey.match(/^([a-z]+)(\d+)$/);
    if (!match) return slotKey;
    if (match[1] === 'quick') return 'Quick ' + match[2];
    const def = EM().EQUIP_SLOTS.find((s) => s.type === match[1]);
    const label = def ? def.label : match[1];
    return def && def.count > 1 ? `${label} ${match[2]}` : label;
  }

  function repairTab() {
    const character = controller.getCharacter();
    const entries = G().ShopEngine.repairList(character);
    if (!entries.length) return [M().emptyNotice('Everything is whole.')];
    return [el('div', { class: 'item-list' }, entries.map((e) => {
      const data = EM().lookupItem(e.itemId);
      const worn = e.where !== 'backpack';
      const broken = e.durability <= 0;
      const change = el('span', { class: broken ? 'repair-broken' : 'repair-change', text: broken ? 'Broken' : `${Math.round(e.durability)}%` });
      const desc = el('div', { class: 'item-row-desc' }, [worn ? null : document.createTextNode('Backpack · '), change, document.createTextNode(` → ${data.durabilityMax}%`)]);
      const short = character.gold < e.cost;
      const node = el('div', { class: 'item-row clickable' }, [
        el('div', { class: 'item-icon' + (worn ? ' worn' : ''), style: `color: ${EM().iconColorOf(data, e.part)}`, html: window.Game.iconSvg(data.icon, 28) }),
        el('div', { class: 'item-row-text' }, [
          el('div', { class: 'item-row-name', text: e.name }, [worn ? el('span', { class: 'where-chip', text: slotLabel(e.where) }) : null]),
          desc,
          el('div', { class: 'wear-bar' + (e.durability < 25 ? ' low' : '') }, [el('i', { style: `width: ${Math.max(0, Math.min(100, e.durability / data.durabilityMax * 100))}%` })]),
        ]),
        M().goldNode(e.cost, 'item-row-price' + (short ? ' short' : '')),
      ]);
      node.addEventListener('click', () => {
        if (short) { controller.log(`${shopData().name}: Not enough gold.`); return; }
        controller.onShopRepair(state.ref, e.where, e.itemId, e.part);
        afterChange();
      });
      return node;
    }))];
  }

  function repairFooter() {
    const entries = G().ShopEngine.repairList(controller.getCharacter());
    if (!entries.length) return [];
    const total = entries.reduce((n, e) => n + e.cost, 0);
    const short = controller.getCharacter().gold < total;
    return [{ label: 'Repair all', primary: !short, disabled: short, extra: M().goldNode(total, 'acc-price'), onClick: () => { controller.onShopRepairAll(state.ref); afterChange(); } }];
  }

  window.Game.ShopPanel = { init, open, isOpen };
})();
