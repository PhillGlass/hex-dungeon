/**
 * char-panel.js
 *
 * The character sheet (tab Char, the "Char" voice of the radial menu; design-doc §10): everything about the character in one window,
 * built with the same modal as the other screens (ui/modal.js). Sections: name, level and XP; the attributes with the points to spend
 * (each "+" is a command, `spendAttributePoint`, and the sheet is drawn again); HP and Mana; what the character does in combat (dodge,
 * weight, absorption, melee bonus, sight, cost of a step, concentrations, each attack); resistances; active effects (a tap on one reads
 * what it does); the statistics of this life. It only reads the game through the engine's functions and never changes it itself.
 * The blocks it shares with the enemy sheet are in ui/sheet-parts.js.
 * Depends on: ui/modal.js, ui/sheet-parts.js, engine stats/progression, data/rules-data.js, data/statuses-data.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  let controller = null;

  function init(modalController) {
    controller = modalController;
  }

  const el = (tag, attrs, children) => G().Modal.el(tag, attrs, children);
  const row = (...args) => G().SheetParts.row(...args);
  const section = (...args) => G().SheetParts.section(...args);
  const round1 = (n) => G().SheetParts.round1(n);

  const ATTRIBUTES = [
    { key: 'strength', label: 'Strength', hint: (c, S) => `carry ${S.weightLimit(c)} kg` },
    { key: 'agility', label: 'Agility', hint: (c, S) => `dodge ${round1(S.dodge(c) * 100)}%` },
    { key: 'constitution', label: 'Constitution', hint: (c, S) => `max HP ${S.maxHp(c)}` },
    { key: 'intelligence', label: 'Intelligence', hint: (c, S) => `max Mana ${S.maxMana(c)}` },
  ];

  function header(character) {
    const needed = G().Progression.xpNeededForLevel(character.level);
    return el('div', { class: 'char-header' }, [
      el('div', { class: 'char-title' }, [
        el('span', { class: 'char-name', text: character.name }),
        el('span', { class: 'char-level', text: 'Lv. ' + character.level }),
        el('span', { class: 'char-xp', text: `XP ${character.xp} / ${needed}` }),
      ]),
      el('div', { class: 'char-bar' }, [el('div', { class: 'char-bar-fill xp', style: `width: ${Math.min(100, (character.xp / needed) * 100)}%` })]),
    ]);
  }

  function attributes(character, S) {
    const canSpend = character.alive && character.points.attribute > 0;
    const rows = ATTRIBUTES.map((a) => {
      const bonus = S.attrBonus(character, a.key);
      const value = el('span', { class: 'char-attr-value' + (bonus < 0 ? ' lower' : bonus > 0 ? ' higher' : ''), text: String(S.attr(character, a.key)) });
      const node = el('div', { class: 'char-attr', 'data-attribute': a.key }, [
        el('span', { class: 'char-row-label', text: a.label }),
        el('span', { class: 'char-attr-hint', text: a.hint(character, S) }),
        value,
      ]);
      const plus = el('button', { class: 'char-plus' + (canSpend ? '' : ' hidden'), text: '+', 'aria-label': 'Add a point to ' + a.label, 'data-plus': a.key });
      plus.addEventListener('click', () => { controller.onSpendPoint(a.key); open(); });
      node.appendChild(plus);
      return node;
    });
    const points = character.points.attribute;
    return [
      points > 0 ? G().SheetParts.pointsNotice(`${points} attribute point${points === 1 ? '' : 's'} to spend`) : null,
      section('Attributes', [el('div', { class: 'char-box' }, rows)]),
    ];
  }

  function statistics(run) {
    const seconds = run.stats.seconds;
    const turns = Math.round(seconds / G().Rules.turnSeconds);
    return section('Statistics', [el('div', { class: 'char-box' }, [
      row('Enemies defeated', String(run.stats.kills)),
      row('Damage dealt', String(run.stats.damageDealt)),
      row('Damage taken', String(run.stats.damageTaken)),
      row('Time this life', `${turns} turn${turns === 1 ? '' : 's'} (${G().Modal.clock(seconds)})`),
      row('Deaths', String(run.deaths)),
    ])]);
  }

  /** The passive abilities learned (design-doc §10: they show only here and in the tree): icon in the colour of the branch, name, what it gives. */
  function passives(character) {
    const { AbilitiesData, SkillTree, SkillTreeData } = G();
    const learned = (character.skills || []).map((id) => AbilitiesData[id]).filter((a) => a && a.kind === 'passive');
    if (learned.length === 0) return section('Passive abilities', [el('div', { class: 'char-empty', text: 'No passive abilities.' })]);
    return section('Passive abilities', [el('div', { class: 'char-box' }, learned.map((a) => {
      const node = SkillTree.nodeOf(a.id);
      const icon = el('span', { class: 'char-passive-icon', html: G().iconSvg(a.icon, 18) });
      if (node) icon.style.color = SkillTreeData.branches[node.branch].color;
      return el('div', { class: 'char-row char-passive', 'data-ability': a.id }, [
        icon, el('div', { class: 'char-passive-text' }, [el('div', { text: a.name }), el('div', { class: 'char-passive-desc', text: G().AbilityText.describe(a, character).replace(/^Passive: /, '') })]),
      ]);
    }))]);
  }

  /** Opens the sheet (or draws it again, after a point was spent). */
  function open() {
    const run = controller.getRun();
    const character = run.character;
    const S = G().Stats;
    const P = G().SheetParts;
    const body = el('div', { class: 'char-panel' }, [header(character)]
      .concat(attributes(character, S), [
        P.vitals(character),
        section('Combat', [P.combat(character, true)].concat(P.attacks(character))),
        P.resistances(character, false), P.activeEffects(character, false), passives(character), statistics(run),
      ]));
    G().Sheet.open('char', { title: 'Char', body });
  }

  window.Game.CharPanel = { init, open };
})();
