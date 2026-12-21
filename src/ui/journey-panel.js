/**
 * journey-panel.js
 *
 * The panel of the tab Journey (design-doc §10): the game in progress, in two tabs in its title, as the Equip panel's.
 * - «This life»: the numbers since the last respawn (run.stats, the same as the report of a death): the floor, the time played, enemies and bosses
 *   defeated, damage dealt and taken.
 * - «Journey»: the whole game (engine/journey.js `totals`): the deepest floor, the region and the pass, the time played; combat, with the deaths;
 *   exploration; the records. A record not yet set reads «—».
 * It opens on «This life» and keeps the tab chosen while it stays open. With the Adventure mode, the missions will be a third tab. It only reads the
 * game. Sizes are in rem (styles in style.css, ".char-*", ".equip-tab*").
 * Depends on: ui/modal.js, ui/sheet.js, ui/sheet-parts.js, engine journey/run-engine/regions, data (items, abilities).
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  let controller = null;
  let tab = 'life';

  function init(modalController) {
    controller = modalController;
  }

  const el = (tag, attrs, children) => G().Modal.el(tag, attrs, children);
  const row = (...args) => G().SheetParts.row(...args);
  const box = (title, rows) => G().SheetParts.section(title, [el('div', { class: 'char-box' }, rows)]);
  const number = (n) => Math.round(n).toLocaleString('en-US');
  const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const PASSES = ['first', 'second', 'third', 'fourth', 'fifth'];

  /** «Floor 6 · Mossy Ruins» (the town: its name). */
  function floorName(floor) {
    const { Regions } = G();
    return Regions.isTown(floor) ? Regions.regionOf(floor).town : `Floor ${floor} \u00B7 ${Regions.regionOf(floor).name}`; // (as the header)
  }

  /** «2nd, first pass»: the place of the region in the order, and how many times the hero went through the regions. */
  function regionName(floor) {
    const { Regions, RegionsData } = G();
    const grade = Regions.grade(floor);
    const cycle = Math.floor(Regions.visitOf(floor) / RegionsData.length);
    return `${ordinal(grade)}, ${PASSES[cycle] || ordinal(cycle + 1)} pass`;
  }

  function header(character) {
    return el('div', { class: 'char-header' }, [el('div', { class: 'char-title' }, [
      el('span', { class: 'char-name', text: character.name }), el('span', { class: 'char-level', text: 'Lv. ' + character.level }),
    ])]);
  }

  function lifeTab(run) {
    const s = run.stats;
    return [
      header(run.character),
      box('This life', [row('Floor', floorName(run.floor)), row('Time played', G().Journey.formatTime(s.seconds))]),
      box('Combat', [row('Enemies defeated', number(s.kills)), row('Bosses defeated', number(s.bosses || 0)),
        row('Damage dealt', number(s.damageDealt)), row('Damage taken', number(s.damageTaken))]),
    ];
  }

  function journeyTab(run) {
    const { Journey, AbilitiesData, EntityModel } = G();
    const t = Journey.totals(run);
    const ability = Journey.favourite(t.abilities);
    const weapon = Journey.favourite(t.weapons);
    const nameOfAbility = (id) => (AbilitiesData[id] || {}).name || id;
    const nameOfWeapon = (id) => (EntityModel.lookupItem(id) || {}).name || id;
    const none = '\u2014';
    return [
      header(run.character),
      box('Journey', [row('Deepest floor', floorName(run.floor)), row('Region', regionName(run.floor)), row('Time played', Journey.formatTime(t.seconds))]),
      box('Combat', [row('Enemies defeated', number(t.kills)), row('Bosses defeated', number(t.bosses)), row('Damage dealt', number(t.dealt)),
        row('Damage taken', number(t.taken)), row('Deaths', number(t.deaths))]),
      box('Exploration', [row('Secret areas found', number(t.secrets)), row('Traps found', number(t.trapsFound)),
        row('Traps disarmed', number(t.trapsDisarmed)), row('Prisoners freed', number(t.prisoners))]),
      box('Records', [
        row('Highest damage in one action', t.bestHit ? `${number(t.bestHit.damage)} \u00B7 ${t.bestHit.label}` : none),
        row('Favourite ability', ability ? `${nameOfAbility(ability.id)} \u00B7 ${number(ability.n)} use${ability.n === 1 ? '' : 's'}` : none),
        row('Favourite weapon', weapon ? `${nameOfWeapon(weapon.id)} \u00B7 ${number(weapon.n)} hit${weapon.n === 1 ? '' : 's'}` : none),
        row('Strongest enemy defeated', t.strongest ? `${t.strongest.name} \u00B7 Floor ${t.strongest.floor}` : none),
      ]),
    ];
  }

  function titleNode() {
    const button = (id, label) => {
      const b = el('button', { class: 'equip-tab' + (tab === id ? ' on' : ''), 'data-tab': id, text: label });
      b.addEventListener('click', () => { tab = id; draw(); });
      return b;
    };
    return el('div', { class: 'equip-tabs' }, [button('life', 'This life'), button('journey', 'Journey')]);
  }

  function draw() {
    const run = controller.getRun();
    const body = el('div', { class: 'char-panel journey-panel', 'data-tab': tab }, tab === 'life' ? lifeTab(run) : journeyTab(run));
    G().Sheet.open('journey', { title: titleNode(), body });
  }

  /** Opens the panel on «This life» (or draws it again on the tab it shows). */
  function open() {
    if (G().Sheet.current() !== 'journey') tab = 'life';
    draw();
  }

  window.Game.JourneyPanel = { init, open, floorName, regionName };
})();
