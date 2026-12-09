/**
 * enemy-panel.js
 *
 * The enemy sheet (the "Info" voice of an enemy's radial menu; design-doc §10): what the player may know about the creature, in the same form as the
 * character sheet (ui/char-panel.js, with the blocks of ui/sheet-parts.js). From top to bottom: its name and the XP it gives when it dies; its four
 * attributes, small boxes side by side with the number only; its HP (and Mana, if it has any); the numbers it fights with (dodge, absorption, melee bonus,
 * line of sight, cost of a step); its attacks; its resistances, only if some is not 0% (otherwise there is no such section); and its special abilities:
 * its own, then those its weapons carry on a hit (the rat's infection, the slime's corrosion), each described for this enemy. Read only — but the sheet of the
 * companion says «Companion» instead of its XP and has a Dismiss button, with a confirmation (roadmap Fase 12).
 * Depends on: ui/modal.js, ui/sheet-parts.js, engine stats/progression/ability-text/item-abilities, data/abilities-data.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  let controller = null;

  function init(modalController) {
    controller = modalController;
  }

  const el = (tag, attrs, children) => G().Modal.el(tag, attrs, children);
  const ATTRIBUTES = [['strength', 'Strength'], ['agility', 'Agility'], ['constitution', 'Constitution'], ['intelligence', 'Intelligence']];

  function header(enemy) {
    return el('div', { class: 'char-header' }, [
      el('div', { class: 'char-title' }, [
        el('span', { class: 'char-name', text: enemy.name }),
        el('span', { class: 'char-xp', text: enemy.companion ? 'Companion' : `XP on death: ${enemy.xpReward || 0}` }), // (a companion that dies gives none)
      ]),
    ]);
  }

  /** Four small boxes side by side: the name of the attribute and its value (with the bonuses of statuses and equipment). */
  function attributes(enemy) {
    const { Stats } = G();
    return G().SheetParts.section('Attributes', [el('div', { class: 'char-attrs-row' }, ATTRIBUTES.map(([key, label]) => {
      const bonus = Stats.attrBonus(enemy, key);
      return el('div', { class: 'char-attr-box', 'data-attribute': key }, [
        el('span', { class: 'char-attr-box-label', text: label }),
        el('span', { class: 'char-attr-box-value' + (bonus < 0 ? ' lower' : bonus > 0 ? ' higher' : ''), text: String(Stats.attr(enemy, key)) }),
      ]);
    }))]);
  }

  /** Its abilities, then those its weapons carry on a hit: [{ name, description, text }] (e.g. «Infection — 8% on a hit with Bite»). */
  function specialAbilities(enemy) {
    const { EntityModel } = G();
    const list = [];
    // Its own abilities (design-doc §10, «card delle abilità»): what each costs and how long it rests; on cooldown, how many turns are left.
    (G().Ai ? G().Ai.abilitiesOf(enemy) : []).forEach((a) => {
      const parts = [];
      if (a.mana) parts.push(`${G().AbilityEngine.manaCost(enemy, a)} Mana`); // what this enemy pays (design-doc §6)
      if (a.cooldown) parts.push(`cooldown ${G().AbilityEngine.cooldownTurns(enemy, a)} t`); // the rest of this enemy, after its attribute
      if (a.concentration) parts.push('concentration');
      const left = G().AbilityEngine.turnsLeft(enemy, a.id);
      if (left > 0) parts.push(`ready in ${left} t`);
      list.push({ name: a.name, description: G().AbilityText.describe(a, enemy), text: parts.join(' \u00B7 '), abilityId: a.id }); // its numbers, worked out for this enemy
    });
    EntityModel.weaponSlots(enemy).forEach(({ weapon }) => {
      G().ItemAbilities.onHitRefs(weapon, null).forEach((ref) => { // what the weapon carries on a hit: its ability, worked out for this enemy, at the weapon's chance
        const a = G().AbilitiesData[ref.abilityId];
        const when = ref.chance === undefined ? `on every hit with ${weapon.name}` : `${Math.round(ref.chance * 100)}% on a hit with ${weapon.name}`;
        list.push({ name: a.name, description: G().AbilityText.describe(a, enemy), text: when });
      });
    });
    return list;
  }

  function abilities(enemy) {
    const list = specialAbilities(enemy);
    if (list.length === 0) return null;
    return G().SheetParts.section('Special abilities', list.map((a) => el('div', Object.assign({ class: 'char-ability' }, a.abilityId ? { 'data-ability': a.abilityId } : {}), [
      el('div', { class: 'char-row' }, [el('span', { class: 'char-row-label', text: a.name }), el('span', { class: 'char-row-value', text: a.text })]),
      el('div', { class: 'char-ability-desc', text: a.description }),
    ])));
  }

  /** Dismiss (roadmap Fase 12): a confirmation, as Delete save's; Cancel goes back to the sheet. */
  function confirmDismiss(companion) {
    G().Modal.open(`Dismiss ${companion.name}?`, el('div', {}, [el('p', { text: `${companion.name} will leave you for good.` })]), [
      { label: 'Cancel', onClick: () => open(companion.id) },
      { label: 'Dismiss', primary: true, onClick: () => { G().Modal.closeAll(); controller.onDismissCompanion(); } },
    ]);
  }

  /** Opens the sheet of the enemy `enemyId`. */
  function open(enemyId) {
    const run = controller.getRun();
    const enemy = run.enemies.find((e) => e.id === enemyId) || (run.allies || []).find((a) => a.id === enemyId); // (an ally's sheet is the same)
    if (!enemy) return;
    show(enemy);
  }

  /** Opens the sheet of a creature of `typeId` as it comes (the prisoner, roadmap Fase 12). */
  function openType(typeId) {
    if (G().EnemiesData[typeId]) show(G().Enemy.createEnemy(typeId));
  }

  function body(enemy) {
    const P = G().SheetParts;
    return el('div', { class: 'char-panel enemy-panel' }, [
      header(enemy), attributes(enemy), P.vitals(enemy),
      P.section('Combat', [P.combat(enemy, false)].concat(P.attacks(enemy))),
      P.resistances(enemy, true), P.activeEffects(enemy, true), abilities(enemy),
    ]);
  }

  /** The sheet of a creature of `typeId` as a sub-view of a sheet (the recruiter's candidates): `{ title, body }` for Sheet.push. */
  function infoView(typeId) {
    return { title: el('div', { class: 'modal-title', text: 'Info' }), body: body(G().Enemy.createEnemy(typeId)) };
  }

  function show(enemy) {
    const footer = enemy.companion ? [{ label: 'Dismiss', onClick: () => confirmDismiss(enemy) }] : [];
    G().Modal.open('Info', body(enemy), footer); // a centred window, closed by its cross (or a tap outside)
  }

  window.Game.EnemyPanel = { init, open, openType, infoView };
})();
