/**
 * craft-panel.js
 *
 * The screen of the alchemy (design-doc §5 «Alchimia e unguenti»), opened by the Craft voice of the character's radial menu: a STATION of the sheet (ui/sheet.js),
 * like a shop, so the panels of the bar open over it and only its cross closes it. On top the essences the backpack holds; then a row for every recipe the
 * hero knows: the product, the essences it asks for (those there are too few of in red) and how many times it can be made. A tap opens the accordion:
 * Craft (its seconds, or why not), Craft… (the slider) when it can be made more than once, Info (the product's card).
 * Every change is a command through the `controller` of main.js (Commands.craft).
 * Depends on: ui/sheet.js, ui/modal.js, ui/quantity-dialog.js, alchemy-engine, entity-model, data/alchemy-data.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const EM = () => G().EntityModel;
  const M = () => G().Modal;
  const S = () => G().Sheet;
  let controller = null;
  const state = { expanded: null };
  let justOpened = false;

  function init(modalController) { controller = modalController; }

  const el = (tag, attrs, children) => M().el(tag, attrs, children);
  const isOpen = () => S().stationOpen('craft');

  function open() {
    state.expanded = null;
    S().openStation('craft', view);
  }

  const redraw = () => S().redrawStation();

  function view() {
    const run = controller.getRun();
    const character = controller.getCharacter();
    const bank = G().Alchemy.bank(character);
    const E = G().EssencesData;
    const chips = el('div', { class: 'ess-bank' }, Object.keys(E).map((k) => el('span', {
      class: 'ess-chip' + ((bank[k] || 0) === 0 ? ' none' : ''), 'data-essence': k,
      html: `<span class="ess-icon" style="color:${E[k].color}">${window.Game.iconSvg(E[k].icon, 14)}</span>${E[k].name} ${bank[k] || 0}`,
    })));
    const list = el('div', { class: 'item-list' });
    (run.recipes || []).filter((id) => G().RecipesData[id]).forEach((id) => recipeRow(list, id, bank));
    if (!list.childNodes.length) list.appendChild(M().emptyNotice('You know no recipe.'));
    return { title: 'Craft', body: el('div', { class: 'equip-body' }, [chips, list]) };
  }

  function recipeRow(list, id, bank) {
    const run = controller.getRun();
    const character = controller.getCharacter();
    const recipe = G().RecipesData[id];
    const data = EM().lookupItem(recipe.makes);
    const times = G().Alchemy.timesCraftable(character, id);
    const fits = EM().maxQuantityThatFits(character, recipe.makes, times, {});
    const can = Math.min(times, fits);
    const needs = el('div', { class: 'item-row-desc' }, [M().essenceNode(recipe.needs.essences, bank)].concat(Object.keys(recipe.needs.items || {}).map((itemId) => {
      const have = (EM().findStack(character.inventory, itemId) || { quantity: 0 }).quantity;
      return el('span', { class: 'ess' + (have < recipe.needs.items[itemId] ? ' miss' : ''), html: `<b>${recipe.needs.items[itemId]}</b> ${EM().lookupItem(itemId).name}` });
    })));
    const node = el('div', { class: 'item-row clickable' + (can === 0 ? ' off' : '') + (state.expanded === id ? ' expanded' : ''), 'data-recipe': id }, [
      M().iconNode(data.icon, undefined, EM().iconColorOf(data)),
      el('div', { class: 'item-row-text' }, [el('div', { class: 'item-row-name', text: data.name }), needs]),
      el('div', { class: 'craft-count' + (can === 0 ? ' none' : ''), text: `×${can}` }),
    ]);
    node.addEventListener('click', () => { state.expanded = state.expanded === id ? null : id; justOpened = !!state.expanded; redraw(); justOpened = false; });
    list.appendChild(node);
    if (state.expanded !== id) return;
    const seconds = G().Rules.alchemy.craftSeconds;
    let reason = null;
    if (run.mode === 'combat') reason = 'In combat';
    else if (times === 0) {
      const missing = Object.keys(recipe.needs.essences).find((k) => (bank[k] || 0) < recipe.needs.essences[k]);
      reason = missing ? `Missing ${G().EssencesData[missing].name}` : 'Missing ingredients';
    } else if (fits === 0) reason = 'Too heavy';
    const make = (q) => {
      const r = controller.onCraft(id, q);
      if (r && !r.ok && r.reason) controller.log(`${data.name}: ${r.reason}.`);
      state.expanded = null;
      redraw();
    };
    const actions = [{ label: 'Craft', note: reason || `${seconds} s`, disabled: !!reason, onClick: () => make(1) }];
    if (!reason && can > 1) {
      actions.push({ label: 'Craft…', onClick: () => G().QuantityDialog.ask({
        title: 'Craft', subtitle: data.name, max: can, start: 1, confirmLabel: 'Craft', onConfirm: make,
        show: (v) => S().push(v), back: () => S().pop(),
        summary: (q) => el('div', { class: 'quantity-total', text: `${q * seconds} s` }),
      }) });
    }
    actions.push({ label: 'Info', onClick: () => S().push(M().itemInfoView(data)) });
    const acc = el('div', { class: 'accordion' }, [el('div', { class: 'accordion-inner' }, [M().buildActionList(actions)])]);
    acc.style.transitionDuration = G().Rules.ui.sheetAnimationMs + 'ms';
    if (justOpened) { acc.classList.add('collapsed'); setTimeout(() => { void acc.offsetHeight; acc.classList.remove('collapsed'); }, 0); }
    list.appendChild(acc);
  }

  window.Game.CraftPanel = { init, open, isOpen };
})();
