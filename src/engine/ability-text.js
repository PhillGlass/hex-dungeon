/**
 * ability-text.js (Game.AbilityText)
 *
 * The description of an ability as the player reads it (design-doc §6, «Descrizioni»): the text of the data with its PLACEHOLDERS filled from
 * the data, so that a number is written in one place only. For a creature (`entity`: the character in the tree, an enemy in its sheet) the
 * numbers are worked out with its own attribute; without one (the catalog) the formula is shown. A value that grows with the modifier is shown
 * split into its parts — the base, then what the modifier adds: «8 + 6», «1d8 + 4» (catalog: «1d8 + 0.495·mod INT»).
 * An ability cast by an ITEM (`opts.item`: a wand, a flask, design-doc §5) is read with the item's imprinted modifier (`opts.imprint`), whoever
 * holds it: «1d6 + 1», an opposed test «power +3 vs Constitution»; without a copy (a wand in the catalog) «1d6 + 0.385·power», «power vs …».
 *
 * Placeholders, in `{…}`:
 *   {amount} / {amount:N}   the Nth (1st by default) damage, heal or restore_mana of the ability: dice + base + its gain (effects-engine scaledAmount)
 *   {turns:status}          the turns of the ability's effect that puts that status
 *   {test:status}           the opposed test of that effect: «Intelligence vs Agility» (the attribute of the ability against the defence); {test:push}
 *                           the push (against Strength); {test:break} a broken concentration (against Intelligence); {test:grab} a grab (against
 *                           the better of Strength and Agility, with its power: «+10%»)
 *   {status:status}         the strength of that status put by this ability: its damage over time («1d4 + 2»), or its first bonus («2 + 5»,
 *                           a multiplier as a percentage: slowed «25%»); {status2:status} its second bonus (Cat Reflexes: the dodge limit «10%»)
 *   {passive}               the first bonus of a passive («5 + 5», a share as a percentage: Elementalist «20%», also when it grows: «20% + 4%»)
 *   {bonus}                 the damage a weapon ability adds to the blow (its first weapon_attack, dual_attack or volley), its modifier with the
 *                           diminishing returns of every weapon bonus (Stats.weaponMod): Stonefist «4 + 4»
 *   {cell_damage}           the damage of the cell effect the ability lays, which grows like an amount (Caltrops: «1d4 + 2»)
 *   {passive2}              the first bonus of the second entry of a passive (Parry: «1» more with a two-handed weapon)
 *   {mult} / {mult:below}   the multiplier of the blow of the first weapon_attack («×1.5»), and the one on a wounded target; {below} its threshold («30%»)
 *   {hits}                  the blows a weapon_attack deals to each target (Whirlwind «2»);   {radius} the radius of the ability's area
 *   {run:bonus} / {run:push} a charge: what the blow gains at the longest run, the push it gains a cell («+10%»)
 *   {test:knockdown}        the opposed test of a fall (the defence of `prone`), with the power of the effect («Strength vs Strength, +20%»); also
 *                           the fall after a charge (`then: 'knockdown'`, a warg's lunge)
 *   {cleanse}               the statuses a cleanse takes off, by name: «Poisoned, Diseased and Burning»
 *   {counter}               the share of a normal blow a counter deals (Retaliation: «50%»)
 *   {rule:key}              a constant of the rules (Rules[key]): Second Chance comes back with {rule:lastStandHp} HP
 *   {scaling:attribute}     what a summoned creature gains in that attribute from its summoner's modifier (Spectral Wolf)
 *   {type.field}            a field of the ability's first effect of that type: {chain.targets}, {chain.radius}, {cell_effect.turns}, {summon.turns};
 *                           a `fraction` reads as a percentage
 * A placeholder that cannot be resolved stays as it is (tests/node/engine-ability-text.test.js checks that none is left).
 * Depends on: stats-engine, effects-engine (at call time).
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const ATTR_NAME = { strength: 'Strength', agility: 'Agility', constitution: 'Constitution', intelligence: 'Intelligence' };
  const ATTR_SHORT = { strength: 'STR', agility: 'AGI', constitution: 'CON', intelligence: 'INT' };
  const PERCENT_KEYS = ['spellDamageMult', 'dodge', 'dodgeCap', 'resist', 'concentrationHold', 'contestDefense', 'standFirm'];

  const num = (v) => String(Math.round(v * 1000) / 1000);
  const pct = (v) => `${Math.round(v * 1000) / 10}%`;
  const diceText = (d) => (d ? `${d.count}d${d.sides}${d.bonus ? (d.bonus > 0 ? '+' : '−') + Math.abs(d.bonus) : ''}` : '');
  const amountEffects = (a) => (a.effects || []).filter((e) => ['damage', 'heal', 'restore_mana'].includes(e.type));
  const statusEffect = (a, id) => (a.effects || []).find((e) => e.type === 'status' && e.status === id);

  /**
   * «base + gain» of a formula `{ base, coeff }` for reader `R` (its creature's modifier in `attr`, or the item's imprinted one; its formula
   * without either). `percent`: a share, every part read as a percentage («20% + 4%», formula «20% + 1%·mod CON»). `atBase`: modifier 0 (a potion).
   */
  function split(f, attr, R, percent, atBase) {
    const show = percent ? pct : num;
    const base = f.base || 0;
    if (!f.coeff) return show(base);
    if (!atBase && R.power === undefined && !R.entity) return `${base ? show(base) + ' + ' : ''}${show(f.coeff)}·${R.item ? 'power' : `mod ${ATTR_SHORT[attr] || attr}`}`;
    const m = atBase ? 0 : G().Stats.mod(R.power !== undefined ? R.power : G().Stats.attr(R.entity, attr));
    const gain = G().Stats.formulaAt(f, m) - base;
    if (!base) return show(gain);
    return Math.abs(gain) < 1e-9 ? show(base) : `${show(base)} ${gain > 0 ? '+' : '−'} ${show(Math.abs(gain))}`;
  }

  /** Who works an opposed test out: the attribute of the ability, or the power of the item that casts it («power +3»). */
  function attacker(a, R) {
    if (!R.item) return ATTR_NAME[a.attr];
    return R.power === undefined ? 'power' : `power ${R.power >= 10 ? '+' : '−'}${Math.abs(R.power - 10)}`;
  }

  /** Joins non-empty parts with « + » (a part may start with «−»). */
  const join = (parts) => parts.filter((p) => p !== '' && p !== '0').join(' + ').replace(/\+ −/g, '− ') || '0';

  function amountText(a, effect, R) {
    const base = effect.bonus && effect.bonus.base ? effect.bonus.base : 0;
    if (effect.fixed) return join([diceText(effect.dice), base ? num(base) : '']);
    const coeff = G().Rules.abilityScaling.perMod * G().AbilityEffects.powerOf(effect);
    return join([diceText(effect.dice), split({ base, coeff }, a.attr, R)]);
  }

  /** The strength of status `id` put by ability `a`: its damage over time, its healing, or its first bonus. */
  function statusText(a, id, R, index) {
    const data = G().StatusesData[id];
    if (!data) return null;
    const effect = statusEffect(a, id);
    const atBase = !!(effect && effect.atBase);
    const f = (v, percent) => (typeof v === 'number' ? (percent ? pct(v) : num(v)) : split(v, a.attr, R, percent, atBase).replace(/^0%? \+ /, ''));
    if (!index && data.dot) return join([diceText(data.dot.dice), data.dot.bonus ? f(data.dot.bonus) : '']);
    if (!index && data.hot) return data.hot.dice ? diceText(data.hot.dice) : f(data.hot.amount);
    const keys = Object.keys(data.bonuses || {});
    const key = keys[index || 0];
    if (!key) return null;
    return bonusText(key, data.bonuses[key], f);
  }

  /** One bonus as the player reads it: a multiplier as the percentage it adds, a share as a percentage, else the number or its parts. */
  function bonusText(key, v, f) {
    if (v && typeof v === 'object' && !G().Stats.isFormula(v)) v = v[Object.keys(v)[0]]; // grouped by type (resist, spellDamageMult): the first
    if (typeof v === 'number' && /Mult$/.test(key) && key !== 'spellDamageMult') return pct(Math.abs(v - 1));
    if (PERCENT_KEYS.includes(key)) return f(v, true);
    return f(v);
  }

  const RESOLVERS = {
    amount(a, arg, R) { const e = amountEffects(a)[arg ? Number(arg) - 1 : 0]; return e ? amountText(a, e, R) : null; },
    turns(a, arg) {
      const e = statusEffect(a, arg);
      if (e) return e.turns === -1 ? 'unlimited' : num(e.turns);
      const cell = (a.effects || []).find((x) => x.type === 'cell_effect'); // a cell that puts the status on who enters it (Scorched Earth)
      const data = cell && G().CellEffectsData[cell.effect];
      return data && data.status && data.status.id === arg ? num(data.status.turns) : null;
    },
    test(a, arg, R) {
      const who = attacker(a, R);
      if (arg === 'push' || arg === 'knockdown') { // a push (against Strength), a fall (the defence of `prone`, also after a charge); a power of its own reads «+20%»
        const e = (a.effects || []).find((x) => x.type === arg || (x.type === 'charge' && (arg === 'push' ? x.pushPerCell : x.then === 'knockdown')));
        if (!e) return null;
        const defense = arg === 'push' ? 'strength' : G().StatusesData.prone.defense;
        return `${who} vs ${ATTR_NAME[defense]}${e.type === arg && e.contestBonus ? `, +${pct(e.contestBonus)}` : ''}`;
      }
      if (arg === 'break') return (a.effects || []).some((x) => x.type === 'break_concentration') ? `${who} vs Intelligence` : null;
      if (arg === 'grab') { // the grabbed resists with the better of its Strength and Agility (engine/special-states.js grab)
        const e = (a.effects || []).find((x) => x.type === 'contest');
        return e ? `${who} vs the better of Strength and Agility${e.contestBonus ? `, +${pct(e.contestBonus)}` : ''}` : null;
      }
      const e = statusEffect(a, arg); const data = G().StatusesData[arg];
      const defense = (e && e.defense) || (data && data.defense);
      return defense ? `${who} vs ${ATTR_NAME[defense]}` : null;
    },
    status(a, arg, R) { return statusText(a, arg, R); },
    status2(a, arg, R) { return statusText(a, arg, R, 1); },
    passive2(a, arg, R) { // the first bonus of the second entry of a passive (Parry: what a two-handed weapon adds)
      const p = (a.passive || [])[1];
      const key = p && p.bonuses ? Object.keys(p.bonuses)[0] : null;
      return key ? bonusText(key, p.bonuses[key], (v, percent) => (typeof v === 'number' ? (percent ? pct(v) : num(v)) : split(v, v.attr || a.attr, R, percent))) : null;
    },
    mult(a, arg) { // the multiplier of the blow (its first weapon_attack): «×1.5»; `below`: the one on a wounded target
      const e = (a.effects || []).find((x) => x.type === 'weapon_attack');
      const v = e && (arg === 'below' ? e.multBelow && e.multBelow.mult : e.mult);
      return typeof v === 'number' ? `\u00D7${num(v)}` : null;
    },
    below(a) { const e = (a.effects || []).find((x) => x.type === 'weapon_attack' && x.multBelow); return e ? pct(e.multBelow.hpFraction) : null; },
    hits(a) { const e = (a.effects || []).find((x) => x.type === 'weapon_attack' && x.hits); return e ? num(e.hits) : null; },
    radius(a) { return a.area && typeof a.area.radius === 'number' ? num(a.area.radius) : null; },
    run(a, arg, R) { // a charge: `bonus` what the blow gains at the longest run (cells × bonusPerCell × the modifier, as every weapon bonus); `push` a cell
      const e = (a.effects || []).find((x) => x.type === 'charge');
      if (!e) return null;
      if (arg === 'push') return e.pushPerCell ? `+${pct(e.pushPerCell)}` : null;
      if (arg !== 'bonus' || !e.bonusPerCell) return null;
      const per = e.maxCells * e.bonusPerCell;
      if (!R.entity) return `${num(per)}·mod ${ATTR_SHORT[a.attr]}`;
      return num(Math.floor(per * G().Stats.weaponMod(R.entity, a.attr)));
    },
    passive(a, arg, R) {
      const p = (a.passive || [])[0];
      const keys = p && p.bonuses ? Object.keys(p.bonuses) : [];
      if (!keys.length) return null;
      const key = arg || keys[0];
      return bonusText(key, p.bonuses[key], (v, percent) => (typeof v === 'number' ? (percent ? pct(v) : num(v)) : split(v, v.attr || a.attr, R, percent)));
    },
    bonus(a, arg, R) {
      const e = (a.effects || []).find((x) => ['weapon_attack', 'dual_attack', 'volley'].includes(x.type) && x.bonus);
      if (!e) return null;
      const f = { base: e.bonus.base || 0, coeff: e.bonus.coeff || 0 };
      if (!R.entity || !f.coeff) return split(f, a.attr, { entity: null }); // the catalog: the formula, its modifier read as every weapon bonus (Stats.weaponMod)
      const gain = G().AbilityEffects.weaponBonus(R.entity, a, f) - f.base; // the same number the blow gets
      return f.base ? join([num(f.base), num(gain)]) : num(gain);
    },
    cell_damage(a, arg, R) {
      const cell = (a.effects || []).find((x) => x.type === 'cell_effect');
      const data = cell && G().CellEffectsData[cell.effect];
      if (!data || !data.damage) return null;
      const coeff = G().Rules.abilityScaling.perMod * G().AbilityEffects.powerOf({ dice: data.damage.dice });
      return join([diceText(data.damage.dice), split({ base: 0, coeff }, a.attr, R)]);
    },
    counter(a) { return typeof a.counterMult === 'number' ? pct(a.counterMult) : null; },
    cleanse(a) {
      const e = (a.effects || []).find((x) => x.type === 'cleanse');
      if (!e || !e.statuses || !e.statuses.length) return null;
      const names = e.statuses.map((id) => (G().StatusesData[id] || { name: id }).name);
      return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    },
    rule(a, arg) { const v = G().Rules[arg]; return typeof v === 'number' ? num(v) : null; },
    scaling(a, arg, R) {
      const s = (a.effects || []).find((e) => e.scaling && e.scaling[arg]);
      if (!s) return null;
      return split({ base: 0, coeff: s.scaling[arg] }, a.attr, R);
    },
  };

  function field(a, type, name) {
    const e = (a.effects || []).find((x) => x.type === type);
    if (!e || e[name] === undefined) return null;
    return name === 'fraction' ? pct(e[name]) : num(e[name]);
  }

  /**
   * The description of ability `a` with its placeholders filled, for `entity` (or the formulas, with none). `opts.item`: cast by an item, read
   * with its imprinted modifier `opts.imprint` (a number; left out: the formula of the power).
   */
  function describe(a, entity, opts) {
    if (!a || !a.description) return '';
    const item = !!(opts && opts.item);
    const R = { entity: item ? null : entity || null, item, power: item && typeof opts.imprint === 'number' ? 10 + opts.imprint : undefined };
    return a.description.replace(/\{([a-z_0-9]+)(?:[:.]([A-Za-z_0-9]+))?\}/g, (whole, key, arg) => {
      let out = null;
      if (RESOLVERS[key]) out = RESOLVERS[key](a, arg, R);
      else if (arg) out = field(a, key, arg);
      return out === null || out === undefined ? whole : out;
    });
  }

  window.Game.AbilityText = { describe };
})();
