/**
 * stats-engine.js
 *
 * The one place where the derived statistics of a creature are worked out (design-doc §3, roadmap-specs B.1): hit points and
 * mana maximums, dodge, absorption, speed, line of sight, resistances, the carry limit… Nothing else in the game reads the raw
 * attributes (`entity.base`) to decide something: it asks here. The numbers are the base ones of the creature plus the BONUSES of
 * everything that applies to it, all in the same shape (engine-spec §4): what it wears (not broken), its active statuses, its innate
 * traits (`entity.innate`) and the passive abilities it has learned (`entity.skills`: each passive gives its bonuses, some only `when` a requirement
 * of engine/requirements.js is met, e.g. no armor). A bonus is a number or a formula `{ base, coeff, attr, floor? }` worth
 * `max(0, floor(base + coeff·mod(attr)))` (roadmap-specs A.5; `floor: false` for fractions like dodge), worked out each time it is read, so it
 * follows the attribute as it changes; the formulas of a status are worked out once, when it is put on, with its source's modifier, and read from
 * the status (`values`, engine/status-engine.js). Bonuses to the attributes themselves are numbers only.
 *
 * Derived values are never stored (the run keeps only `hp`, `mana` and the base numbers), so they cannot go stale; the cost is
 * recomputing them on demand, which is cheap. After something that can lower a maximum (a status, equipment) the caller runs
 * `clampPools` so that hp and mana do not exceed it.
 *
 * Does NOT mutate anything except in `clampPools`. Knows nothing about turns, combat or the DOM.
 * Depends on: data/rules-data.js, data/statuses-data.js, data/abilities-data.js, engine/requirements.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const rules = () => G().Rules;
  const mod = (v) => v - 10; // the modifier of an attribute: nothing at 10 (design-doc §3)
  const round1 = (v) => Math.round(v * 10) / 10;
  const round2 = (v) => Math.round(v * 100) / 100;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // --- Where the bonuses come from ---------------------------------------------------------------------------------

  function statusData(status) {
    return G().StatusesData[status.id] || null;
  }

  const isBrokenItem = (item) => typeof item.durability === 'number' && item.durability <= 0;

  /**
   * What `entity` WEARS: its equipment without the quick slots (design-doc §5: an item gives its bonuses and its absorption only when worn; one
   * ready in a quick slot is carried, it weighs, it gives nothing).
   */
  const worn = (entity) => Object.keys(entity.equipment || {}).filter((k) => !k.startsWith('quick')).map((k) => entity.equipment[k]);

  /** Every `bonuses` object that applies to `entity` right now. */
  function bonusSources(entity) {
    const list = [];
    worn(entity).forEach((item) => {
      if (item && item.bonuses && !isBrokenItem(item)) list.push(item.bonuses);
    });
    (entity.statuses || []).forEach((status) => { // a status with formulas carries its numbers, worked out when it was put on (status.values)
      const data = statusData(status);
      const bonuses = status.values && status.values.bonuses ? status.values.bonuses : data && workOut(data.bonuses, 0); // (no source: the base)
      if (bonuses) list.push(bonuses);
    });
    if (entity.innate) list.push(entity.innate);
    (entity.skills || []).forEach((id) => {
      const ability = G().AbilitiesData && G().AbilitiesData[id];
      if (!ability || !Array.isArray(ability.passive)) return;
      ability.passive.forEach((entry) => {
        if (entry.bonuses && (!entry.when || G().Requirements.check(entity, entry.when))) list.push(entry.bonuses);
      });
    });
    return list;
  }

  const ATTRIBUTES = ['strength', 'agility', 'constitution', 'intelligence'];
  const isFormula = (v) => !!v && typeof v === 'object' && typeof v.base === 'number';

  /**
   * A formula `{ base, coeff, floor?, min?, max? }` at the modifier `m`: `base + coeff·m`, floored unless `floor: false`, kept within `min`/`max` and
   * never below 0 (roadmap-specs A.5). The one place every formula of the data is worked out.
   */
  function formulaAt(v, m) {
    const raw = v.base + (v.coeff || 0) * m;
    const kept = Math.min(v.max === undefined ? Infinity : v.max, Math.max(v.min === undefined ? -Infinity : v.min, v.floor === false ? raw : Math.floor(raw)));
    return Math.max(0, kept);
  }

  /** A copy of `v` with every formula in it worked out at the modifier `m` (bonuses can nest: `resist: { fire: … }`). */
  function workOut(v, m) {
    if (isFormula(v)) return formulaAt(v, m);
    if (!v || typeof v !== 'object') return v;
    const out = {};
    Object.keys(v).forEach((k) => { out[k] = workOut(v[k], m); });
    return out;
  }

  /** The value of a bonus: a number, or a formula on the current attribute `v.attr` of `entity` (0 for anything else). */
  function valueOf(entity, v) {
    if (typeof v === 'number') return v;
    if (!isFormula(v)) return 0;
    return formulaAt(v, mod(attr(entity, v.attr)));
  }

  // The bonuses to the attributes are numbers only: a formula there would read the attribute it changes.
  const sum = (entity, key) => bonusSources(entity).reduce((t, b) => {
    const v = b[key];
    if (typeof v === 'number') return t + v;
    return ATTRIBUTES.includes(key) ? t : t + valueOf(entity, v);
  }, 0);
  const product = (entity, key) => bonusSources(entity).reduce((t, b) => t * (typeof b[key] === 'number' ? b[key] : 1), 1);

  /** True if some active status of `entity` has `flag` ('root' | 'stun'). */
  function hasFlag(entity, flag) {
    return (entity.statuses || []).some((status) => {
      const data = statusData(status);
      return !!data && Array.isArray(data.flags) && data.flags.includes(flag);
    });
  }

  /** A creature that cannot react to a blow: immobilized or stunned (it does not even roll a dodge, design-doc §3). */
  const cannotReact = (entity) => hasFlag(entity, 'root') || hasFlag(entity, 'stun') || hasFlag(entity, 'prone'); // (frightened can still dodge)

  // --- Attributes -------------------------------------------------------------------------------------------------------

  /** The value of an attribute with the bonuses applied (`strength`, `agility`, `constitution`, `intelligence`). */
  const attr = (entity, name) => entity.base[name] + sum(entity, name);

  /** What the bonuses (statuses, equipment) add to an attribute: negative while it is lowered, e.g. by a disease. */
  const attrBonus = (entity, name) => sum(entity, name);

  // --- Weight and dodge --------------------------------------------------------------------------------------------------

  /** Weight of everything equipped, quick slots included (the backpack is not counted: design-doc §3). Stacks weigh by quantity. */
  function equippedWeight(entity) {
    let total = 0;
    Object.values(entity.equipment || {}).forEach((item) => {
      if (item && typeof item.weightKg === 'number') total += item.weightKg * (item.quantity || 1);
    });
    return total;
  }

  const weightLimit = (entity) => rules().weightPerStrength * attr(entity, 'strength') + sum(entity, 'carry');

  /**
   * Dodge chance as a fraction: no penalty up to half the carry limit, then linear down to nothing at the limit; never above `Rules.maxDodge` plus
   * the `dodgeCap` of the bonuses (Cat Reflexes: +0.1).
   */
  function dodge(entity) {
    const r = rules();
    const limit = weightLimit(entity);
    const base = Math.max(0, attr(entity, 'agility') * r.dodgePerAgility);
    const free = limit * r.dodgeFreeRatio;
    const factor = limit <= 0 ? 0 : clamp((limit - equippedWeight(entity)) / (limit - free), 0, 1);
    return clamp((base * factor + sum(entity, 'dodge')) * product(entity, 'dodgeMult'), 0, r.maxDodge + sum(entity, 'dodgeCap')); // (crippled: halved)
  }

  // --- Absorption, wear -----------------------------------------------------------------------------------------------

  const isDurable = (item) => !!item && typeof item.durability === 'number';

  /** A worn-out thing: an item that wears and has no durability left. It gives nothing, cannot be equipped, and is dropped when it reaches 0 (engine/combat-engine.js). */
  const isBroken = (item) => isDurable(item) && item.durability <= 0;

  /** What a protection absorbs now: all of it down to the threshold of durability, then less and less, nothing when worn out. */
  function effectiveAbsorb(item) {
    if (!item || typeof item.absorption !== 'number') return 0;
    if (!isDurable(item)) return item.absorption;
    const threshold = rules().durabilityEffectThreshold;
    if (item.durability <= 0) return 0;
    if (item.durability >= threshold) return item.absorption;
    return Math.ceil(item.absorption * item.durability / threshold);
  }

  /** The share of its damage a weapon still deals: all of it down to the threshold of durability, then less (never below the minimum). */
  function weaponDamageMult(item) {
    if (!isDurable(item)) return 1;
    const threshold = rules().durabilityEffectThreshold;
    if (item.durability >= threshold) return 1;
    return clamp(item.durability / threshold, rules().minWeaponDamageMult, 1);
  }

  function absorb(entity) {
    let total = sum(entity, 'absorb') - sum(entity, 'absorbMalus'); // (exposed)
    worn(entity).forEach((item) => { total += effectiveAbsorb(item); }); // (not what waits in a quick slot)
    return Math.max(0, total);
  }

  // --- Maximums ------------------------------------------------------------------------------------------------------------

  const lockedMana = (entity) => (entity.conc || []).reduce((t, c) => t + (c.lockedMana || 0), 0);

  // HP and Mana do not grow with the level (design-doc §7): only the attributes and the bonuses move them. The part from the base and the
  // attribute never drops under 1 (a disease lowering Constitution), except the Mana of a creature that has none at its own attributes.
  const baseHpPart = (entity) => Math.max(1, entity.baseHp + rules().hpPerConstitution * mod(attr(entity, 'constitution')));

  function baseManaPart(entity) {
    const perInt = rules().manaPerIntelligence;
    const hasPool = entity.baseMana + perInt * mod(entity.base.intelligence) > 0;
    return Math.max(hasPool ? 1 : 0, entity.baseMana + perInt * mod(attr(entity, 'intelligence')));
  }

  const maxHp = (entity) => Math.max(1, Math.round(baseHpPart(entity) + sum(entity, 'maxHp')));

  const maxMana = (entity) => Math.max(0, Math.round(baseManaPart(entity) + sum(entity, 'maxMana')) - lockedMana(entity));

  /** Adds `points` to the base `attribute` of `entity` (a summon growing with its summoner, design-doc §6): the one writer of the base besides the points. */
  function raiseBase(entity, attribute, points) {
    entity.base[attribute] = (entity.base[attribute] || 0) + points;
  }

  /**
   * Runs `change` (a level gained, a point spent) and gives the creature, in HP and Mana, what its maximums gained by it: the current value
   * goes up by the same amount (design-doc §7), never above the maximum.
   */
  function growWith(entity, change) {
    const hp = maxHp(entity), mana = maxMana(entity);
    change();
    entity.hp = Math.min(maxHp(entity), entity.hp + Math.max(0, maxHp(entity) - hp));
    entity.mana = Math.min(maxMana(entity), entity.mana + Math.max(0, maxMana(entity) - mana));
  }

  /** How many concentrations a creature can keep at once (design-doc §6). */
  const maxConcentration = (entity) => 1 + sum(entity, 'maxConcentration');
  /** What the passives add to the chance of keeping a concentration (Focused Mind). */
  const concentrationHold = (entity) => sum(entity, 'concentrationHold');
  /** What passives take off the chance of an opposed test against the creature (Iron Will, engine/special-states.js contest). */
  const contestDefense = (entity) => sum(entity, 'contestDefense');
  /** What passives take off the chance of moving the creature or holding it: a push, a knockdown, a grab (Broad Shoulders), on top of contestDefense. */
  const standFirm = (entity) => sum(entity, 'standFirm');
  /** What multiplies every weapon blow of the creature (Two-Handed Mastery, engine/combat-engine.js rollWeapon): the product of its sources. */
  const blowMult = (entity) => product(entity, 'blowMult');
  /** Whether a passive saves the creature from a killing blow once per fight (Second Chance, engine/defeat.js). */
  const hasLastStand = (entity) => sum(entity, 'lastStand') > 0;

  /** Brings hp and mana back under their maximums (after a status, equipment or anything that lowered them). */
  function clampPools(entity) {
    entity.hp = Math.min(entity.hp, maxHp(entity));
    entity.mana = Math.min(entity.mana, maxMana(entity));
  }

  /** The `baseHp` / `baseMana` that make a creature end up with `finalValue` as its maximum (enemy data declares the final ones). */
  const baseHpFor = (finalHp, constitution) => finalHp - rules().hpPerConstitution * mod(constitution);
  const baseManaFor = (finalMana, intelligence) => finalMana - rules().manaPerIntelligence * mod(intelligence);

  function manaRegen(entity) {
    const r = rules();
    if (entity.baseMana <= 0 && maxMana(entity) <= 0) return 0;
    return Math.max(0, r.manaRegenBase * (1 + r.manaRegenPerIntelligence * mod(attr(entity, 'intelligence'))) + sum(entity, 'manaRegen'));
  }

  // --- Speed and sight ----------------------------------------------------------------------------------------------------------

  /**
   * The factor of a time that `attrName` scales (design-doc §4): `kind` ('weapon' | 'move' | 'cooldown') gives the share f no speed takes away,
   * `shareKey` ('attackSpeed' | 'moveSpeed') the bonuses of speed that combine with the attribute, `ownShare` one more share of the thing timed
   * (the `attackSpeed` of a balanced weapon, for its own blows). The attribute gives the share mod / (mod + k); the
   * shares combine as 1 − Π(1 − s) and take off (1 − f)·s_tot, so the factor tends to f without reaching it. A negative modifier is a penalty
   * applied apart, after the shares: ×(1 + (1 − f)·|mod| / (|mod| + k)). Slowed is not here: it multiplies the finished time (`timeMult`).
   */
  function speedFactor(entity, attrName, kind, shareKey, ownShare) {
    const r = rules();
    const k = r.speedHalfModifier;
    const f = r.speedMinFraction[kind];
    const m = mod(attr(entity, attrName));
    let kept = m > 0 ? k / (m + k) : 1; // 1 − the share of the attribute
    if (shareKey) bonusSources(entity).forEach((b) => { if (b[shareKey] !== undefined) kept *= 1 - clamp(valueOf(entity, b[shareKey]), 0, 1); });
    if (ownShare) kept *= 1 - clamp(ownShare, 0, 1); // the share of the thing itself (a balanced weapon, for its own blows)
    const factor = 1 - (1 - f) * (1 - kept);
    return m < 0 ? factor * (1 + (1 - f) * -m / (-m + k)) : factor;
  }

  /** Multiplier of the time a step costs: Agility and the `moveSpeed` shares (boots…), then slowed. The terrain multipliers are the cell's (engine/movement-rules.js). */
  const moveMult = (entity) => speedFactor(entity, 'agility', 'move', 'moveSpeed') * timeMult(entity) * product(entity, 'stepMult'); // (crippled: steps only)

  /** Multiplier of the time of EVERY action (steps, attacks, abilities, swaps): 1, more when slowed (×1.25, design-doc §3). */
  const timeMult = (entity) => product(entity, 'timeMult');

  /** What a weapon that shoots adds to its damage (Steady Aim). */
  const rangedDamageBonus = (entity) => sum(entity, 'rangedDamage');

  /** What a spell of damage type `type` adds to its damage (Elementalist: fire, cold, lightning, acid). */
  /** The share added to the damage of a spell of `type` (Elementalist: +0.2 = +20%), summed over every source. */
  const spellDamageMult = (entity, type) => bonusSources(entity).reduce((t, b) => t + (b.spellDamageMult ? valueOf(entity, b.spellDamageMult[type]) : 0), 0);

  /**
   * Seconds of something taken or used from a quick slot (wielding, a potion, a throwable, a wand) that costs `seconds`: less the `quickSlotSeconds`
   * of the bonuses (Quick Draw: 1), never under 1 s (an action of 0 s stays 0), then slowed like every time.
   */
  function quickSlotSeconds(entity, seconds) {
    const saved = sum(entity, 'quickSlotSeconds');
    const s = seconds > 0 ? Math.max(Math.min(1, seconds), seconds - saved) : seconds;
    return round1(s * timeMult(entity));
  }

  /** Seconds to take an item from a quick slot into the hands (weapons and shields): `Rules.swapSeconds`, less with Quick Draw. */
  const swapSeconds = (entity) => quickSlotSeconds(entity, rules().swapSeconds);

  /** The movement rules of the creature (engine/movement-rules.js): its innate ones plus those of its statuses. */
  function movementModifiers(entity) {
    const list = (entity.movementModifiers || []).slice();
    (entity.statuses || []).forEach((status) => {
      const data = statusData(status);
      if (data && data.movementModifiers) data.movementModifiers.forEach((m) => list.push(m));
    });
    return list;
  }

  /** Line of sight in cells. */
  const los = (entity) => Math.max(1, entity.visionBase + sum(entity, 'los'));

  /** The attribute that scales the speed of a weapon: Strength for a heavy one, Agility for a light one, none for a shield ('fixed', design-doc §5). */
  const weaponAttr = (weapon) => (weapon.handling === 'heavy' ? 'strength' : weapon.handling === 'fixed' ? null : 'agility');

  /**
   * The seconds of one attack before the minimum and slowed (design-doc §4, steps 1–3 and Dual Wielding): the weapon's time scaled by its attribute
   * and the `attackSpeed` shares (a shield keeps its own time), with the penalty of a negative modifier. An attack with `slotKey` 'hand2' right after one with Hand 1 (`afterHand1`)
   * takes off what Dual Wielding gives (−2 s), never under 1 s. Not rounded: an ability adds its own seconds before `finishSeconds`.
   */
  function attackSecondsBase(entity, weapon, slotKey, afterHand1) {
    const scaledBy = weaponAttr(weapon);
    let seconds = weapon.speedSeconds * (scaledBy ? speedFactor(entity, scaledBy, 'weapon', 'attackSpeed', weapon.attackSpeed) : 1);
    const offhand = slotKey === 'hand2' && afterHand1 ? sum(entity, 'offhandSeconds') : 0;
    if (offhand < 0) seconds = Math.max(1, seconds + offhand);
    return seconds;
  }

  /** The last steps of the time of an attack (design-doc §4): at least 1 s, then slowed (×1.25) on top; rounded to a tenth. */
  const finishSeconds = (entity, seconds) => round1(Math.max(1, seconds) * timeMult(entity));

  /** Seconds one attack with `weapon` costs `entity` (see `attackSecondsBase` and `finishSeconds`). */
  const attackSeconds = (entity, weapon, slotKey, afterHand1) => finishSeconds(entity, attackSecondsBase(entity, weapon, slotKey, afterHand1));

  // --- Damage -------------------------------------------------------------------------------------------------------------------------

  /** The kind of a weapon for its Strength bonus (Rules.meleeStrengthBonus): a natural one is 'natural' unless heavy; a shield is 'fixed'. */
  const strengthKind = (weapon) => (weapon.natural && weapon.handling !== 'heavy' ? 'natural' : weapon.handling);

  /**
   * The modifier of `attr` as every weapon bonus reads it (design-doc §5, §6): with diminishing returns, m·K / (m + K) for a positive m — always under
   * the modifier, half of it at K (Rules.weaponBonusHalfModifier) —, a negative one whole. Not rounded.
   */
  function weaponMod(entity, attrName) {
    const m = mod(attr(entity, attrName)), k = rules().weaponBonusHalfModifier;
    return m > 0 ? m * k / (m + k) : m;
  }

  /** The power of a weapon's dice: their average plus their fixed part (1d8 = 4.5, 2d6 = 7, 1d8+1 = 5.5), like an ability's (design-doc §6). */
  const weaponPower = (weapon) => { const d = weapon.damageDice; return d ? d.count * (d.sides + 1) / 2 + (d.bonus || 0) : 0; };

  /**
   * The damage a melee blow of `entity` with `weapon` gets from Strength (design-doc §5), in proportion to the weapon's dice by the rule of the abilities:
   * round(abilityScaling.perMod × share × power × weaponMod), the share by the kind of the weapon (heavy 1, natural ½, light and shield nothing).
   * Without a weapon, nothing.
   */
  const meleeBonus = (entity, weapon) => {
    const share = weapon ? rules().meleeStrengthBonus[strengthKind(weapon)] || 0 : 0;
    return share ? Math.round(rules().abilityScaling.perMod * share * weaponPower(weapon) * weaponMod(entity, 'strength')) : 0;
  };

  /**
   * The share of the target's absorption a blow of `entity` with `weapon` goes through thanks to Agility (design-doc §5): only a light weapon that is not
   * natural, 0.75 × mod / (mod + 20), nothing for a modifier ≤ 0 (a low Agility does not make the target sturdier).
   */
  function agilityPierce(entity, weapon) {
    if (!weapon || weapon.natural || weapon.handling !== 'light') return 0;
    const m = mod(attr(entity, 'agility'));
    return m > 0 ? rules().agilityPierceMax * m / (m + rules().agilityPierceHalfModifier) : 0;
  }

  /** Bonus to every damage dealt, from statuses, equipment, passives. */
  const damageBonus = (entity) => sum(entity, 'damage');

  /** What is taken off every damage `entity` deals (weakened), weapons and abilities alike (design-doc §3). */
  const damageMalus = (entity) => sum(entity, 'damageMalus');

  /**
   * Resistance to `type` (a damage type, disease, or the id of a status) as a fraction (design-doc §3). The positive sources combine
   * multiplicatively, `1 − Π(1 − r)`, so they tend to 100% without reaching it; the negative ones (vulnerabilities) add up apart and are taken off at
   * the end, down to −100%. One source worth 1 or more is an immunity: nothing takes it away. Constitution adds `1 − 0.96^mod` to poison and disease
   * (a vulnerability when its modifier is negative).
   */
  function resist(entity, type) {
    const values = bonusSources(entity).map((b) => (b.resist ? valueOf(entity, b.resist[type]) : 0));
    if (type === 'poison' || type === 'disease') values.push(1 - Math.pow(rules().constitutionResistBase, mod(attr(entity, 'constitution'))));
    if (values.some((v) => v >= 1)) return 1;
    let kept = 1, vulnerability = 0;
    values.forEach((v) => { if (v > 0) kept *= 1 - v; else vulnerability += v; });
    return Math.max(-1, 1 - kept + vulnerability);
  }

  /** Everything at once, for the character sheet and the inspect lines. */
  function snapshot(entity) {
    return {
      strength: attr(entity, 'strength'), agility: attr(entity, 'agility'), constitution: attr(entity, 'constitution'), intelligence: attr(entity, 'intelligence'),
      maxHp: maxHp(entity), maxMana: maxMana(entity), dodge: dodge(entity), absorb: absorb(entity), moveMult: moveMult(entity), los: los(entity),
      weightLimit: weightLimit(entity), equippedWeight: equippedWeight(entity), damageBonus: damageBonus(entity),
    };
  }

  window.Game.Stats = {
    mod, round1, round2, hasFlag, cannotReact, attr, attrBonus, isBroken, equippedWeight, weightLimit, dodge, isDurable, effectiveAbsorb, weaponDamageMult, absorb,
    maxHp, maxMana, growWith, raiseBase, maxConcentration, clampPools, baseHpFor, baseManaFor, manaRegen, speedFactor, moveMult, timeMult, attackSecondsBase, finishSeconds, swapSeconds, quickSlotSeconds, rangedDamageBonus, spellDamageMult, movementModifiers, los, attackSeconds,
    valueOf, formulaAt, workOut, isFormula, bonusSources, worn, concentrationHold, contestDefense, standFirm, blowMult, hasLastStand, lockedMana,
    meleeBonus, weaponMod, agilityPierce, damageBonus, damageMalus, resist, snapshot,
  };
})();
