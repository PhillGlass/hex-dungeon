/**
 * recruiter-panel.js
 *
 * The screen of the RECRUITER of the mini towns (roadmap Fase 12), opened by Hire on the recruiter: a STATION of the sheet (ui/sheet.js), like a shop, with
 * one list and no tabs. On top its sign, its name and the character's gold; then its candidates (engine/recruit.js): the creature's icon, its name, a line
 * with its HP, its kind and its abilities, and its price (off when the gold is short). A tap opens the accordion: Hire (or why not), Info (the sheet of
 * the creature, a sub-view). Hire asks for a confirmation, which says so when the companion there is would leave; then Commands.hire through the
 * `controller` of main.js, and the screen comes back with what is left.
 * Depends on: ui/sheet.js, ui/modal.js, ui/enemy-panel.js, engine recruit/companion, entity data.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const M = () => G().Modal;
  const S = () => G().Sheet;
  let controller = null;
  const state = { expanded: null };
  let justOpened = false;
  const KIND = { melee: 'Melee', ranged: 'Ranged', ranged_kiting: 'Ranged', caster: 'Caster' };

  function init(modalController) { controller = modalController; }
  const el = (tag, attrs, children) => M().el(tag, attrs, children);
  const isOpen = () => S().stationOpen('recruiter');

  /** Opens the recruiter's screen. */
  function open() {
    state.expanded = null;
    S().openStation('recruiter', view);
  }

  function view() {
    const run = controller.getRun();
    const head = el('div', { class: 'shop-head' }, [
      el('div', { class: 'shop-portrait', html: window.Game.iconSvg(G().ObjectData.recruiter.icon, 26) }),
      el('div', {}, [el('div', { class: 'shop-name', text: G().ObjectData.recruiter.name }), M().goldNode(`${run.character.gold} gold`, 'shop-gold')]),
    ]);
    const list = el('div', { class: 'item-list' });
    const ids = G().Recruit.candidates(run);
    ids.forEach((id) => candidateRow(list, run, id));
    if (!ids.length) list.appendChild(M().emptyNotice('Nobody is waiting here.'));
    return { title: head, body: el('div', { class: 'equip-body' }, [list]) };
  }

  /** «16 HP · Melee · Charge · War Cry»: what the creature is, as it comes. */
  function summary(id) {
    const data = G().EnemiesData[id];
    const hp = G().Stats.maxHp(G().Enemy.createEnemy(id));
    const abilities = (data.abilities || []).map((a) => (G().AbilitiesData[a] || {}).name).filter(Boolean);
    return [`${hp} HP`, KIND[data.aiBehavior] || ''].concat(abilities).filter(Boolean).join(' · ');
  }

  function candidateRow(list, run, id) {
    const data = G().EnemiesData[id];
    const price = G().Recruit.price(id);
    const short = run.character.gold < price;
    const node = el('div', { class: 'item-row clickable' + (state.expanded === id ? ' expanded' : ''), 'data-recruit': id }, [
      M().iconNode(data.icon, undefined, getComputedStyle(document.documentElement).getPropertyValue('--color-text').trim()), // (a creature has no rarity: the text's colour)
      el('div', { class: 'item-row-text' }, [el('div', { class: 'item-row-name', text: data.name }), el('div', { class: 'item-row-desc', text: summary(id) })]),
      M().goldNode(price, 'item-row-price' + (short ? ' short' : '')),
    ]);
    node.addEventListener('click', () => { state.expanded = state.expanded === id ? null : id; justOpened = !!state.expanded; S().redrawStation(); justOpened = false; });
    list.appendChild(node);
    if (state.expanded !== id) return;
    const reason = G().Recruit.blocker(run, id);
    list.appendChild(accordion([
      { label: 'Hire', price: reason ? undefined : price, note: reason, disabled: !!reason, onClick: () => confirmHire(id, price) },
      { label: 'Info', onClick: () => S().push(G().EnemyPanel.infoView(id)) },
    ]));
  }

  /** The accordion of the open row; the one that has just opened starts closed and grows (as the shop's). */
  function accordion(actions) {
    const node = el('div', { class: 'accordion' }, [el('div', { class: 'accordion-inner' }, [M().buildActionList(actions)])]);
    node.style.transitionDuration = G().Rules.ui.sheetAnimationMs + 'ms';
    if (justOpened) {
      node.classList.add('collapsed');
      setTimeout(() => { void node.offsetHeight; node.classList.remove('collapsed'); }, 0);
    }
    return node;
  }

  /** «Hire the Orc?» — its price, and the companion there is that would leave; Cancel and Hire both come back to the screen. */
  function confirmHire(id, price) {
    const name = G().EnemiesData[id].name;
    const current = G().Companion.of(controller.getRun());
    const text = `${price} gold.` + (current ? ` Your ${current.name} will leave you.` : '');
    M().open(`Hire the ${name}?`, el('div', {}, [el('p', { text })]), [
      { label: 'Cancel', onClick: () => { M().closeAll(); open(); } },
      { label: 'Hire', primary: true, onClick: () => { M().closeAll(); controller.onHire(id); open(); } },
    ]);
  }

  window.Game.RecruiterPanel = { init, open, isOpen };
})();
