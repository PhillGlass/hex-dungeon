/**
 * modal.js
 *
 * The CENTRED windows (the panels of the navigation bar are sheets, ui/sheet.js): the loot window, the report of a death, the enemy sheet, a hand to choose
 * from the quick bar. One window at a time, with no window over another. It also builds the views that the Equip sheet shows for an item's card and for the
 * comparison of two items, and the small shared pieces (rows, icons, summaries).
 * It owns no game state and never changes it: every actual change goes through the `controller` callbacks supplied once via init() (main.js implements
 * them with the commands of the engine), the same pattern ui/input.js uses for board actions.
 */

window.Game = window.Game || {};

(function () {
  const EM = () => window.Game.EntityModel;

  let rootEl = null;
  let controller = null;
  let open_ = false; // a centred window is open

  function init(rootElement, controllerFns) {
    rootEl = rootElement;
    controller = controllerFns;
  }

  const isOpen = () => open_;

  function closeAll() {
    if (!rootEl) return;
    open_ = false;
    rootEl.innerHTML = '';
    rootEl.classList.add('hidden');
  }
  const close = closeAll;

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.keys(attrs || {}).forEach((k) => {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach((c) => c && node.appendChild(c));
    return node;
  }

  /**
   * title: a string, or a DOM node. bodyEl: a DOM node. footerButtons: [{label, primary, onClick}] (none: no footer, the cross is the way out).
   * options.closable === false: no close cross and a tap outside does not close it (a report that must be answered).
   * options.backdropClose === false: a tap outside does not close it. Opening a window closes the sheet of the navigation bar, if one is open.
   */
  function open(title, bodyEl, footerButtons, options) {
    const opts = options || {};
    const closable = opts.closable !== false;
    if (window.Game.Sheet) window.Game.Sheet.close({ instant: true, all: true }); // (a station too)
    closeAll();
    rootEl.classList.remove('hidden');

    const closeBtn = closable ? el('button', { class: 'modal-close-x', text: '\u00D7' }) : null;
    if (closeBtn) closeBtn.addEventListener('click', closeAll);

    const header = el('div', { class: 'modal-header' }, [
      typeof title === 'string' ? el('div', { class: 'modal-title', text: title }) : title,
      closeBtn,
    ]);
    const body = el('div', { class: 'modal-body' }, [bodyEl]);
    const panel = el('div', { class: 'modal-panel' }, [header, body]);

    if (footerButtons && footerButtons.length) {
      const footerBtns = footerButtons.map((btn) => {
        const b = el('button', { class: 'modal-btn' + (btn.primary ? ' primary' : ''), text: btn.label });
        b.addEventListener('click', btn.onClick);
        return b;
      });
      panel.appendChild(el('div', { class: 'modal-footer' }, footerBtns));
    }

    const backdrop = el('div', { class: 'modal-backdrop' }, [panel]);
    if (closable && opts.backdropClose !== false) backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeAll(); });
    rootEl.appendChild(backdrop);
    open_ = true;
  }

  // --- Shared row/icon helpers -------------------------------------------

  /** An item's icon in its square; `color`: the colour of the item (Game.itemColor), default the colour of an item without rarity. */
  function iconNode(iconKey, size, color) {
    return el('div', { class: 'item-icon', style: `color: ${color || window.Game.Rules.itemColors.default}`, html: window.Game.iconSvg(iconKey || 'generic', size || 28) });
  }

  // What the bonuses of an item say in its summary (design-doc §5 «Accessori e bonus»), in this order.
  const ATTRIBUTE_NAMES = { strength: 'Strength', agility: 'Agility', constitution: 'Constitution', intelligence: 'Intelligence' };
  const signed = (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100) / 100}`;
  const percent = (v) => Math.round(v * 100);
  const BONUS_TEXT = [
    ['strength', (v) => `${signed(v)} Strength`], ['agility', (v) => `${signed(v)} Agility`],
    ['constitution', (v) => `${signed(v)} Constitution`], ['intelligence', (v) => `${signed(v)} Intelligence`],
    ['maxHp', (v) => `${signed(v)} max HP`], ['maxMana', (v) => `${signed(v)} max Mana`], ['manaRegen', (v) => `${signed(v)} Mana per turn`],
    ['damage', (v) => `${signed(v)} damage`], ['rangedDamage', (v) => `${signed(v)} ranged damage`],
    ['absorb', (v) => `${signed(v)} absorb`], ['dodge', (v) => `${signed(percent(v))}% dodge`],
    ['stepMult', (v) => (v < 1 ? `steps ${percent(1 - v)}% quicker` : `steps ${percent(v - 1)}% slower`)],
    ['carry', (v) => `${signed(v)} kg carried`], ['los', (v) => `${signed(v)} sight`],
    ['maxConcentration', (v) => `${signed(v)} concentration`], ['concentrationHold', (v) => `${signed(percent(v))}% to hold a concentration`],
  ];
  /** The bonuses of an item as short texts ("+1 Strength", "10% resist fire, cold"); resistances of the same value are named together. */
  function bonusTexts(bonuses) {
    if (!bonuses) return [];
    const out = BONUS_TEXT.filter(([key]) => typeof bonuses[key] === 'number' && bonuses[key] !== 0).map(([key, text]) => text(bonuses[key]));
    const byValue = {};
    Object.keys(bonuses.resist || {}).forEach((type) => { const v = bonuses.resist[type]; (byValue[v] = byValue[v] || []).push(type); });
    Object.keys(byValue).forEach((v) => out.push(`${percent(Number(v))}% resist ${byValue[v].join(', ')}`));
    return out;
  }

  /**
   * One-line mechanical summary shown under an item's name in a list row. `part`: the instance part of this copy (its wear, its make:
   * EntityModel.instancePart), when `data` is the catalog entry of a stack; left out for a copy in the world, which carries it.
   */
  function itemSummary(catalogOrItem, part) {
    const parts = [];
    const own = part === undefined ? EM().instancePart(catalogOrItem) : EM().instancePart(part);
    // the numbers of THIS copy: a catalog entry with its part is made into the copy (a keen sword says 1d8+1, a reinforced shield its absorption)
    const data = part === undefined ? catalogOrItem : EM().instantiate(EM().lookupItem(catalogOrItem.id) || catalogOrItem, own);
    const wear = own.durability; // an item that is in the world (not a catalog entry) carries its wear
    // What the item does NOW, not new: a worn armor says "2 absorb (max 3)", a worn weapon its lower damage and its dice as the maximum (design-doc §5).
    const effects = window.Game.ItemCompare.effects(data); // (its wear and its make count)
    if (data.damageDice) {
      const dice = `${data.damageDice.count}d${data.damageDice.sides}${data.damageDice.bonus ? (data.damageDice.bonus > 0 ? '+' : '') + data.damageDice.bonus : ''}`;
      parts.push((effects.damage.worn ? `${effects.damage.min}\u2013${effects.damage.max} ${data.damageType || ''} (max ${dice})` : `${dice} ${data.damageType || ''}`).trim());
      if (typeof data.speedSeconds === 'number') parts.push(`${data.speedSeconds} s`);
      if (data.handling) parts.push(data.handling); // 'light' scales its speed with Agility, 'heavy' with Strength
    }
    if (data.shieldAttack) {
      const d = data.shieldAttack.damageDice;
      const dice = `${d.count}d${d.sides}${d.bonus ? (d.bonus > 0 ? '+' : '') + d.bonus : ''}`;
      parts.push(`bash ${effects.bash.worn ? `${effects.bash.min}\u2013${effects.bash.max} ${data.shieldAttack.damageType} (max ${dice})` : `${dice} ${data.shieldAttack.damageType}`}, ${data.shieldAttack.speedSeconds} s`); // a fixed time and damage: no handling to name (design-doc §5)
    }
    if (typeof data.rangeCells === 'number') parts.push(`range ${data.rangeCells}`);
    if (effects.absorption) parts.push(effects.absorption.worn ? `${effects.absorption.now} absorb (max ${effects.absorption.max})` : `${effects.absorption.max} absorb`);
    if (data.equipType) parts.push(data.equipType.replace(/_/g, ' ')); // what kind of armor: light armor, heavy armor, robe, or any kind to come
    window.Game.ItemAbilities.useTexts(data).forEach((text) => parts.push(text)); // what a potion does: "heals 10", "restores 10 Mana"…
    const cast = window.Game.ItemAbilities.isAimed(data) ? window.Game.ItemAbilities.useAbilityOf(data) : null;
    if (cast) { // a wand or a throwable (design-doc §5): what it casts, with which power, how far, and a wand's charges
      const power = window.Game.ItemAbilities.imprintOf(Object.assign({}, data, own));
      parts.push(`casts ${cast.name}`);
      if (typeof power === 'number') parts.push(`power +${power}`);
      if (typeof cast.range === 'number') parts.push(`range ${cast.range}`);
      if (typeof own.charges === 'number') parts.push(`${own.charges} ${own.charges === 1 ? 'charge' : 'charges'}`);
    }
    if (data.twoHanded) parts.push('two-handed');
    bonusTexts(data.bonuses).forEach((text) => parts.push(text)); // what it gives while worn: a ring, a staff's Intelligence
    if (typeof data.weightKg === 'number' && data.weightKg > 0) parts.push(`${data.weightKg}kg`);
    if (typeof wear === 'number') parts.push(`${Math.round(wear * 10) / 10}% durability`);
    if (own.coating && own.coatHits > 0) { const u = EM().lookupItem(own.coating); if (u) parts.push(`${u.name} \u00D7${own.coatHits}`); } // an unguent on it: its blows left (design-doc §5 «Alchimia»)
    const bonus = EM().affixLabel(own); // an item of good make: its bonus (design-doc §5)
    if (bonus) parts.push(bonus);
    return parts.length ? parts.join(' \u00B7 ') : (data.description || '');
  }

  function itemRow({ iconKey, color, title, subtitle, onClick }) {
    const row = el('div', { class: 'item-row' + (onClick ? ' clickable' : '') }, [
      iconNode(iconKey, undefined, color),
      el('div', { class: 'item-row-text' }, [
        el('div', { class: 'item-row-name', text: title }),
        typeof subtitle === 'string' || subtitle === undefined ? el('div', { class: 'item-row-desc', text: subtitle }) : el('div', { class: 'item-row-desc' }, [subtitle]),
      ]),
    ]);
    if (onClick) row.addEventListener('click', onClick);
    return row;
  }

  function emptyNotice(text) {
    return el('div', { class: 'modal-empty', text });
  }

  // --- Loot modal ----------------------------------------------------------

  /** `warning`: a line shown on top when the last action was refused (e.g. not enough time). */
  function openLoot(cellKey, warning) {
    const bundle = controller.getLoot(cellKey);
    if (!bundle || window.Game.LootEngine.isEmpty(bundle) || !controller.canAct()) { close(); return; }

    const character = controller.getCharacter();
    const headerLines = [];
    if (warning) headerLines.push(el('div', { class: 'modal-warning', text: warning }));
    headerLines.push(carryingLine(character));
    const cost = controller.getPickupCost();
    const secondsLeft = controller.getSecondsLeft(); // null outside combat: there is no budget, time just passes
    headerLines.push(el('div', {
      class: 'modal-subheader',
      text: secondsLeft === null
        ? `Each item you take costs ${cost} s.`
        : `Each item you take costs ${cost} s (${secondsLeft} s left this turn).`,
    }));

    const body = el('div', { class: 'item-list' }, headerLines);
    if (bundle.gold > 0) {
      body.appendChild(itemRow({
        iconKey: 'gold', title: 'Gold', subtitle: `${bundle.gold} coins`,
        onClick: () => { controller.onPickupGold(cellKey); openLoot(cellKey); },
      }));
    }
    bundle.items.forEach((stack) => {
      const data = EM().lookupItem(stack.itemId);
      if (!data) return;
      body.appendChild(itemRow({
        iconKey: data.icon, color: window.Game.EntityModel.iconColorOf(data, stack),
        title: EM().itemName(data, stack) + (stack.quantity > 1 ? ` \u00D7${stack.quantity}` : ''),
        subtitle: itemSummary(data, stack),
        onClick: () => {
          const result = controller.onPickupLootItem(cellKey, stack.itemId, EM().instancePart(stack));
          const refused = { time: 'Not enough time left this turn.', weight: 'Too heavy to carry.' };
          openLoot(cellKey, result && refused[result.reason]);
        },
      }));
    });
    if (!body.children.length) body.appendChild(emptyNotice('Nothing left here.'));

    open('Loot', body, [
      { label: 'Take All', onClick: () => { controller.onTakeAllLoot(cellKey); close(); } },
      { label: 'Close', primary: true, onClick: close },
    ]);
  }

  // --- Per-item cards ------------------------------------------------------

  /** The buttons of an item's actions, as the accordion that opens under the item (design-doc §10): all the same size. */
  /**
   * The voices of an accordion. A voice may also have, on its right, a `price` (gold, with its coin) or a `note` (why it is off); `disabled`: drawn off,
   * it does nothing (design-doc §5 «Negozi»: «Not enough gold», «Too heavy»).
   */
  function buildActionList(actions) {
    return el('div', { class: 'action-list item-accordion' }, actions.map((a) => {
      const btn = el('button', { class: 'action-list-item' + (a.disabled ? ' off' : '') }, [el('span', { text: a.label })]);
      if (typeof a.price === 'number') btn.appendChild(goldNode(a.price, 'acc-price'));
      else if (a.note) btn.appendChild(el('span', { class: 'acc-note', text: a.note }));
      if (a.disabled) btn.disabled = true;
      else btn.addEventListener('click', a.onClick);
      return btn;
    }));
  }

  /**
   * Essences as a line of icons (design-doc §5 «Alchimia»): «♥ 2 Vital  ◆ 1 Arcane». `have` (optional, { essence: count }): an essence the character
   * has less of than asked is in red (a recipe it cannot make).
   */
  function essenceNode(essences, have) {
    const E = window.Game.EssencesData;
    return el('span', { class: 'ess-line' }, Object.keys(essences || {}).filter((k) => E[k]).map((k) => el('span', {
      class: 'ess' + (have && (have[k] || 0) < essences[k] ? ' miss' : ''),
      html: `<span class="ess-icon" style="color:${E[k].color}">${window.Game.iconSvg(E[k].icon, 13)}</span><b>${essences[k]}</b> ${E[k].name}`,
    })));
  }

  /** What a row says under an item's name: the essences of an ingredient, the summary of anything else (`itemSummary`). */
  function summaryNode(data, part) {
    if (data && data.category === 'ingredient' && data.essences) return essenceNode(data.essences);
    return document.createTextNode(itemSummary(data, part));
  }

  /** An amount of gold with its coin (GiTwoCoins), in a span of class `cls`. */
  function goldNode(amount, cls) {
    return el('span', { class: cls || 'gold-amount', html: window.Game.iconSvg('GiTwoCoins', 14) + '<span>' + amount + '</span>' });
  }

  /** The view of an item's card (its picture, description and numbers; for a wand or a throwable, what its ability does), for the Equip sheet. `part`: the instance part of this unit (as itemSummary). */
  function itemInfoView(data, part) {
    const own = part === undefined ? EM().instancePart(data) : EM().instancePart(part);
    const catalog = EM().lookupItem(data.id) || data;
    const body = el('div', { class: 'item-info' }, [
      el('div', { class: 'item-info-icon' }, [iconNode(data.icon, 56, window.Game.EntityModel.iconColorOf(catalog, own))]),
      el('div', { class: 'item-info-desc', text: data.description || '' }),
      own.durability === 0 ? el('div', { class: 'item-info-broken', text: 'Broken' }) : null,
      catalog.category === 'ingredient' && catalog.essences ? el('div', { class: 'item-info-ess' }, Object.keys(catalog.essences).map((k) => {
        const e = window.Game.EssencesData[k];
        return el('span', { class: 'ess-chip', html: `<span class="ess-icon" style="color:${e.color}">${window.Game.iconSvg(e.icon, 14)}</span>${e.name}${catalog.essences[k] > 1 ? ' \u00D7' + catalog.essences[k] : ''}` });
      })) : null,
      el('div', { class: 'item-info-stats', text: catalog.category === 'ingredient' ? 'Ingredient \u00B7 no weight' : itemSummary(catalog, own) }),
    ]);
    if (own.coating && own.coatHits > 0) { // an unguent on a weapon: what it does and the blows left (design-doc §5 «Alchimia»)
      const u = EM().lookupItem(own.coating);
      const a = u && window.Game.AbilitiesData[u.coating.abilityId];
      if (u) body.appendChild(el('div', { class: 'item-info-coat', style: `color:${u.iconColor || 'inherit'}`, html: `${window.Game.iconSvg(u.icon, 14)}<span>${u.name} \u00B7 ${own.coatHits} ${own.coatHits === 1 ? 'hit' : 'hits'}${a ? ' \u00B7 ' + a.name.toLowerCase() + ' on hit' : ''}</span>` }));
    }
    const cast = window.Game.ItemAbilities.useDescription(Object.assign({}, catalog, own)); // a wand, a throwable: what it does, with this copy's power
    if (cast) body.appendChild(el('div', { class: 'item-info-ability', text: cast }));
    return { title: EM().itemName(catalog, own), body };
  }

  /** The view of the comparison of what is worn and what would replace it (`ItemCompare.compareEquip`: the character's numbers after the swap), for the Equip sheet. `onConfirm`: the swap is accepted; `onCancel`: go back. */
  function comparisonView(comparison, onConfirm, onCancel) {
    const table = el('div', { class: 'compare-table' });
    table.appendChild(el('div', { class: 'compare-row compare-header' }, [
      el('div', { text: '' }), el('div', { text: comparison.oldName }), el('div', { text: comparison.newName }),
    ]));
    comparison.rows.forEach((r) => {
      table.appendChild(el('div', { class: 'compare-row' }, [
        el('div', { class: 'compare-label', text: r.label }),
        el('div', { class: 'compare-value', text: r.oldValue }),
        el('div', { class: 'compare-value compare-' + r.verdict, text: r.newValue }),
      ]));
    });
    return { title: 'Compare equipment', body: table, footer: [{ label: 'Cancel', onClick: onCancel }, { label: 'Equip', primary: true, onClick: onConfirm }] };
  }

  /**
   * The window of one of the character's concentrations (design-doc §10): the ability's icon and name in the colour of concentration, what it does, the Mana
   * it holds and what it keeps up; Cancel, and Stop concentrating (at no time).
   */
  function openConcentration(character, entry, onStop) {
    const a = window.Game.AbilitiesData[entry.ability];
    const kept = (character.statuses || []).filter((s) => s.conc === entry.key).map((s) => window.Game.StatusesData[s.id].name);
    const title = el('div', { class: 'modal-title conc-title' }, [el('span', { class: 'conc-title-icon', html: window.Game.iconSvg(a.icon, 18) }), el('span', { text: a.name })]);
    const body = el('div', { class: 'conc-window' }, [
      el('div', { class: 'conc-window-desc', text: window.Game.AbilityText.describe(a, character) }),
      el('div', { class: 'conc-window-meta', text: [`Holding ${entry.lockedMana} Mana`].concat(kept).join(' \u00B7 ') }),
    ]);
    open(title, body, [{ label: 'Cancel', onClick: closeAll }, { label: 'Stop concentrating', primary: true, onClick: () => { closeAll(); onStop(entry.key); } }]);
  }

  /** m:ss from a number of seconds. */
  function clock(seconds) {
    const whole = Math.floor(seconds);
    return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
  }

  /**
   * The report of a death (design-doc §11), over the game screen: what happened since the last respawn and a
   * single button to start again. It cannot be closed any other way. `report`: from run-engine.js (`run.report`).
   */
  function openReport(report, onStartAgain) {
    const rows = [];
    rows.push(['cause', 'Cause of death', report.cause]);
    rows.push(['kills', 'Enemies killed', String(report.kills)]);
    rows.push(['damageDealt', 'Damage dealt', String(report.damageDealt)]);
    rows.push(['damageTaken', 'Damage taken', String(report.damageTaken)]);
    rows.push(['duration', 'Time played', report.turns + (report.turns === 1 ? ' turn' : ' turns') + ' (' + clock(report.seconds) + ')']);
    rows.push(['deaths', 'Times died', String(report.deaths)]);
    const body = el('div', { class: 'report-list' }, rows.map(([key, label, value]) => el('div', { class: 'report-row', 'data-key': key }, [
      el('span', { class: 'report-label', text: label }),
      el('span', { class: 'report-value', text: value }),
    ])));
    open('You died', body, [{
      label: 'Start again from ' + window.Game.RunEngine.placeName(report.floor), primary: true, onClick: onStartAgain,
    }], { closable: false });
  }

  /**
   * The «Carrying x / y kg» line (Equip, loot, shops, stash): what the character carries against its limit, the two numbers in red when it carries more
   * (design-doc §5 «Sovraccarico»; the class of what does not fit). `suffix`: what follows on the line (« · 12 gold»).
   */
  function carryingLine(character, suffix) {
    const total = window.Game.EntityModel.totalCarriedWeightKg(character), limit = window.Game.Stats.weightLimit(character);
    const numbers = el('span', { class: total > limit + 1e-9 ? 'too-heavy' : '', text: `${total.toFixed(2)} / ${limit} kg` });
    return el('div', { class: 'modal-subheader' }, [document.createTextNode('Carrying '), numbers, suffix ? document.createTextNode(suffix) : null]);
  }

  window.Game.Modal = {
    carryingLine,
    init, isOpen, close, closeAll, open, el, iconNode, itemRow, itemSummary, emptyNotice, buildActionList, goldNode, essenceNode, summaryNode, clock,
    openReport, openLoot, itemInfoView, comparisonView, openConcentration,
  };
})();
