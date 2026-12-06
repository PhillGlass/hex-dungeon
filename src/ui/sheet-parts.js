/**
 * sheet-parts.js
 *
 * The blocks that the character sheet (ui/char-panel.js) and the enemy sheet (ui/enemy-panel.js) have in common (design-doc §10), so that both
 * look the same and are written once: a labelled row, a titled section, the HP and Mana bars, the combat numbers, the attack of each weapon, and the
 * resistances. Each block takes the creature (anyone, the character or an enemy) and asks the engine for its numbers (stats-engine, combat-engine);
 * nothing here changes the game. Sizes are in rem (styles in style.css, ".char-*").
 * Depends on: ui/modal.js (its `el` builder), stats-engine, combat-engine, entity-model, data/rules-data.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const el = (tag, attrs, children) => G().Modal.el(tag, attrs, children);
  const round1 = (n) => Math.round(n * 10) / 10;
  const signed = (n) => (n > 0 ? '+' : '') + n;

  const row = (label, value, extra) => el('div', { class: 'char-row' + (extra ? ' ' + extra : '') }, [
    el('span', { class: 'char-row-label', text: label }), el('span', { class: 'char-row-value', text: value }),
  ]);

  const section = (title, nodes) => el('div', { class: 'char-section' }, [el('div', { class: 'char-section-title', text: title })].concat(nodes));

  /** HP and, if the creature has any Mana, Mana: a value and a bar each. */
  function vitals(entity) {
    const { Stats } = G();
    const pool = (label, value, max, cls) => el('div', { class: 'char-pool' }, [
      el('div', { class: 'char-row' }, [el('span', { text: label }), el('span', { text: `${value} / ${max}` })]),
      el('div', { class: 'char-bar' }, [el('div', { class: 'char-bar-fill ' + cls, style: `width: ${max > 0 ? Math.max(0, (value / max) * 100) : 0}%` })]),
    ]);
    const pools = [pool('HP', entity.hp, Stats.maxHp(entity), 'hp')];
    if (Stats.maxMana(entity) > 0 || entity.isPlayerControlled) pools.push(pool('Mana', entity.mana, Stats.maxMana(entity), 'mana'));
    return section('Vitals', [el('div', { class: 'char-pools' + (pools.length === 1 ? ' single' : '') }, pools)]);
  }

  /** What the creature does in combat. `forCharacter` adds what only the character has: the weight it carries and its concentrations. */
  function combat(entity, forCharacter) {
    const { Stats, Rules } = G();
    const rows = [row('Dodge', `${round1(Stats.dodge(entity) * 100)}%`)];
    if (forCharacter) rows.push(row('Weight equipped', `${round1(Stats.equippedWeight(entity))} / ${Stats.weightLimit(entity)} kg`));
    rows.push(
      row('Absorption', String(Stats.absorb(entity))),
      row('Melee damage bonus', signed(Stats.meleeBonus(entity, G().Requirements.hand1Attack(entity)))), // of the weapon it strikes with (design-doc §5)
      row('Line of sight', `${Stats.los(entity)} cells`),
      row('Movement cost', `${Math.round(Rules.baseMoveCost * Stats.moveMult(entity) * 100) / 100} s per cell`),
    );
    if (forCharacter) rows.push(row('Concentrations', `${(entity.conc || []).length} / ${Stats.maxConcentration(entity)}`));
    return el('div', { class: 'char-box' }, rows);
  }

  /** The "Attack" block: one row per weapon the creature can attack with: lowest–highest damage with its type, and the seconds of a blow. */
  function attacks(entity) {
    const { Stats, EntityModel, CombatEngine } = G();
    const rows = EntityModel.weaponSlots(entity).map(({ slotKey, weapon }) => {
      const r = CombatEngine.damageRange(entity, weapon);
      const range = r.min === r.max ? String(r.min) : `${r.min}\u2013${r.max}`;
      return row(weapon.name, `${range} ${weapon.damageType} \u00B7 ${Stats.attackSeconds(entity, weapon, slotKey)} s`, 'char-attack');
    });
    return [el('div', { class: 'char-subtitle', text: 'Attack' }), el('div', { class: 'char-box' }, rows)];
  }

  /** The resistance tiles, one per damage type and for disease. `onlyNonZero`: leave out the types at 0%; with none left the section is not drawn (null). */
  function resistances(entity, onlyNonZero) {
    const { Stats, Rules } = G();
    const types = Object.keys(Rules.damageColors).concat('disease')
      .map((type) => ({ type, value: Math.round(Stats.resist(entity, type) * 100) }))
      .filter((r) => !onlyNonZero || r.value !== 0);
    if (types.length === 0) return null;
    return section('Resistances', [el('div', { class: 'char-resists' }, types.map((r) => el('div', { class: 'char-resist', 'data-type': r.type }, [
      el('span', { class: 'char-resist-type', text: r.type[0].toUpperCase() + r.type.slice(1) }),
      el('span', { text: `${r.value}%` }),
    ])))]);
  }

  /**
   * «Active effects»: a chip for each status of `entity` (its icon, name and colour); a tap on a chip writes under them what it does and for how long.
   * `hideIfEmpty`: no section at all when there is nothing (the enemy sheet); otherwise it says «No active effects.» (the Char sheet).
   */
  function activeEffects(entity, hideIfEmpty) {
    const { StatusesData } = window.Game;
    const statuses = (entity.statuses || []).filter((s) => StatusesData[s.id]);
    const conc = entity.conc || [];
    if (statuses.length === 0 && conc.length === 0 && hideIfEmpty) return null;
    const detail = el('div', { class: 'char-effect-detail', text: statuses.length || conc.length ? 'Tap an effect to read what it does.' : 'No active effects.' });
    const concChips = conc.map((c) => {
      const a = window.Game.AbilitiesData[c.ability] || { name: c.ability, icon: 'GiBrain', description: '' };
      const chip = el('button', { class: 'status-chip conc-chip', 'data-conc': c.key }, [
        el('span', { class: 'status-chip-icon', html: window.Game.iconSvg(a.icon, 12) }), el('span', { class: 'status-chip-name', text: a.name }),
        c.lockedMana ? el('span', { class: 'conc-held', text: `${c.lockedMana}M` }) : null,
      ]);
      chip.addEventListener('click', () => { detail.textContent = `${a.name} \u2014 concentrating, holding ${c.lockedMana} Mana: ${a.description ? window.Game.AbilityText.describe(a, entity) : ''}`; });
      return chip;
    });
    const chips = el('div', { class: 'char-effects' }, concChips.concat(statuses.map((s) => {
      const data = StatusesData[s.id];
      const chip = el('button', { class: 'status-chip', 'data-status': s.id, style: `--chip-color: ${data.color}; --chip-fill: ${data.color}40` }, [
        el('span', { class: 'status-chip-icon', html: window.Game.iconSvg(data.icon, 12) }),
        el('span', { class: 'status-chip-name', text: data.name }),
      ]);
      chip.addEventListener('click', () => {
        const duration = s.turns === -1 ? 'until it is removed' : `${s.turns} more turn${s.turns === 1 ? '' : 's'}`;
        detail.textContent = `${data.name} \u2014 ${data.description} (${duration})`;
      });
      return chip;
    })));
    return section('Active effects', [chips, detail]);
  }

  /** The box shown when there are points to spend (accent border, golden background, dot): the same in Char and Ability. */
  function pointsNotice(text) { return el('div', { class: 'char-points', text }); }

  window.Game.SheetParts = { pointsNotice, el, row, section, vitals, combat, attacks, resistances, activeEffects, round1, signed };
})();
