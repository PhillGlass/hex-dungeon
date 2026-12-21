/**
 * effects-engine.js (Game.AbilityEffects: not to be confused with ui/effects.js, Game.Effects, the visual effects)
 *
 * What the effects of an ability do (roadmap-specs B.5): a list of typed effects in the catalog (data/abilities-data.js), resolved in order on the
 * creatures the ability touches. This file knows the CORE of the vocabulary (Fase 5B):
 *   weapon_attack   a blow with the attack of Hand 1 (or of the shield) on every hostile target: `bonus` and `mult`, `hits`, `noDodge`, `ignoreAbsorb`,
 *                   `maxDice`, `multBelow` ({ hpFraction, mult }: stronger on a wounded target); on several targets the weapon wears once
 *   dual_attack     one blow that adds up the two light weapons (one dodge roll, one absorption), the type of Hand 1
 *   damage          dice of a damage type + `bonus.base` + what it gains from the modifier (scaledAmount: the same rule for every ability), then ×
 *                   the spell share of the type (Elementalist +20%)
 *   heal            dice + `bonus.base` + the same gain, on the caster (or the ally it chose)
 *   status          a status with its `turns`; after a damaging effect it touches only those that were hurt; `self: true` puts it on the caster;
 *                   `atBase: true` gives it its base numbers (a potion: no attribute of its own).
 *                   A negative status on another creature takes the OPPOSED TEST (engine/special-states.js): the attribute of the ability against the
 *                   status's `defense` (or the effect's), with the effect's `contestBonus`; two effects of one ability with the same defense share one
 *                   roll per target (Curse: weakened and the broken concentration). With `chance` instead it is a plain probability (what a natural
 *                   weapon carries: the rat's bite). The numbers of the status come from the caster (its `power`, engine/status-engine.js)
 *   cleanse         takes the listed statuses off the caster; restore_mana: `bonus.base` Mana + the same gain; teleport: the caster to the target cell
 *   push, knockdown, contest (a grab), break_concentration: an opposed test too (Strength resists the first three, Intelligence the last)
 * Every other type (push, knockdown, charge, chain, volley, summon, cell_effect, contest, break_concentration), the statuses whose mechanics
 * are not in yet and the abilities kept by concentration are UNSUPPORTED: the ability is "Not available yet" (engine/ability-engine.js) until
 * their sub-step brings them (5D, 5E, 5F).
 * Numbers with `{ base, coeff }` use the attribute of the ability: `max(0, floor(base + coeff·mod))` (roadmap-specs A.5).
 * Depends on: combat-engine, status-engine, stats-engine, rng, requirements, entity-model, commands (enterCell, spendAmmunition), event-log.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const SUPPORTED = ['weapon_attack', 'dual_attack', 'damage', 'heal', 'status', 'cleanse', 'restore_mana', 'teleport', 'push', 'knockdown', 'contest', 'break_concentration', 'chain', 'cell_effect', 'charge', 'volley', 'summon', 'corrode'];
  const STATUS_FLAGS_IN = ['root', 'stun', 'helpless', 'prone', 'frightened', 'manaShield', 'hidden']; // the flags whose mechanics exist

  /**
   * The value of `{ base, coeff }` (or a plain number) for `entity` with the attribute of `ability`; with `power` (the value of an attribute imprinted
   * in an item: a wand, a flask) that value instead of the entity's.
   */
  function amount(entity, ability, v, power) {
    if (typeof v === 'number') return v;
    if (!v) return 0;
    const f = { base: v.base, coeff: v.coeff || 0, attr: ability.attr };
    return power === undefined ? G().Stats.valueOf(entity, f) : G().Stats.formulaAt(f, G().Stats.mod(power));
  }

  /**
   * What a weapon ability adds to its blow, `{ base, coeff }` (or a number), for `entity`: the modifier of the ability's attribute with the
   * diminishing returns of every weapon bonus (Stats.weaponMod, design-doc §6), rounded down, never below 0.
   */
  function weaponBonus(entity, ability, v) {
    if (typeof v === 'number') return v;
    if (!v) return 0;
    return G().Stats.formulaAt({ base: v.base || 0, coeff: v.coeff || 0 }, G().Stats.weaponMod(entity, ability.attr));
  }

  /**
   * The POWER of an amount (design-doc §6): the average of its dice plus its flat `base`. A damage, a heal or a restore_mana grows with the modifier
   * in proportion to it, with one rule for every ability: `+ Rules.abilityScaling.perMod × power × mod` (so a 2d6 stays about 1.5 times a 1d8 at
   * every level). `fixed: true` (a potion) never grows.
   */
  function powerOf(effect) {
    const d = effect.dice;
    return (d ? d.count * (d.sides + 1) / 2 + (d.bonus || 0) : 0) + (effect.bonus && effect.bonus.base ? effect.bonus.base : 0);
  }

  /** The flat part of a damage, heal or restore_mana, with what it gains from the modifier by the rule above (an imprinted `power`: that one). */
  function scaledAmount(entity, ability, effect, power) {
    const base = effect.bonus && effect.bonus.base ? effect.bonus.base : 0;
    if (effect.fixed) return base;
    return amount(entity, ability, { base, coeff: G().Rules.abilityScaling.perMod * powerOf(effect) }, power);
  }

  /**
   * The opposed test of `caster` (with `ability`) against `target` resisted by `defense`, rolled once per target and defense in one use of the
   * ability (`ctx.tests`): true if it takes. `opts`: `bonus`, `what` (the log), `status` (a vulnerability to it makes it likelier).
   */
  function opposed(run, caster, ability, target, defense, ctx, opts) {
    const key = `${target.id}|${defense}`;
    if (!ctx.tests.has(key)) ctx.tests.set(key, G().SpecialStates.contest(run, caster, target, { attr: ability.attr, power: ctx.power, item: ctx.power !== undefined, defense, bonus: opts.bonus, what: opts.what, status: opts.status }));
    return ctx.tests.get(key);
  }

  /** True if the engine can carry out everything `ability` does now (otherwise it is "Not available yet"). */
  function isSupported(ability) {
    if (!ability || ability.kind !== 'active') return false;
    const effects = ability.effects || [];
    if (effects.length === 0) return false;
    return effects.every((e) => SUPPORTED.includes(e.type) && (e.type !== 'status' || (G().StatusesData[e.status].flags || []).every((f) => STATUS_FLAGS_IN.includes(f))));
  }

  /** The weapon a weapon_attack uses: the attack of Hand 1 (the fist if empty), or the shield's attack for `weapon: 'shield'`. */
  function weaponFor(caster, effect) {
    const { Requirements, EntityModel } = G();
    if (effect.weapon === 'shield') {
      const slot = EntityModel.weaponSlots(caster).find((s) => s.weapon.heldItem && Requirements.isShield(s.weapon.heldItem));
      return slot ? slot.weapon : null;
    }
    return Requirements.hand1Attack(caster);
  }

  function weaponAttack(run, caster, ability, effect, targets, ctx) {
    const { CombatEngine, Commands, Stats } = G();
    const weapon = weaponFor(caster, effect);
    if (!weapon) return;
    const hits = effect.hits || 1;
    let worn = false;
    targets.forEach((target) => {
      for (let i = 0; i < hits && target.alive; i += 1) {
        const ammunition = caster.isPlayerControlled && G().EntityModel.needsAmmunition(caster, weapon) ? Object.assign({}, G().EntityModel.ammunitionFor(caster, weapon)) : null;
        if (caster.isPlayerControlled) Commands.spendAmmunition(run, weapon);
        let mult = effect.mult || 1;
        if (effect.multBelow && target.hp < Stats.maxHp(target) * effect.multBelow.hpFraction) mult = effect.multBelow.mult;
        const result = CombatEngine.attackWithWeapon(run, caster, target, weapon, {
          bonus: weaponBonus(caster, ability, effect.bonus), mult, maxDice: effect.maxDice, noDodge: effect.noDodge || ability.noDodge,
          ignoreAbsorb: effect.ignoreAbsorb, area: !!ability.area, noWear: worn, label: ability.name, ammunition,
        });
        worn = true;
        if (result.hit) ctx.last = { target, raw: result.rawDamage, type: weapon.damageType, blow: true }; // what a chain leaps from (Cleave: the blow carries on)
        ctx.note(target, result, weapon);
      }
    });
  }

  function dualAttack(run, caster, ability, effect, targets, ctx) {
    const { CombatEngine, EntityModel } = G();
    const first = EntityModel.activeWeapon(caster, 'hand1');
    const second = EntityModel.activeWeapon(caster, 'hand2');
    if (!first || !second) return;
    targets.forEach((target) => {
      if (!target.alive) return;
      const a = CombatEngine.rollWeapon(run, caster, target, first, { bonus: weaponBonus(caster, ability, effect.bonus), label: ability.name });
      const b = CombatEngine.rollWeapon(run, caster, target, second, {});
      [first, second].forEach((w) => CombatEngine.wearItem(run, caster, w)); // each weapon wears, as by its own blow
      const result = CombatEngine.applyDamage(run, target, a.raw + b.raw, first.damageType, {
        source: caster, attackText: `${caster.name} uses ${ability.name} on ${target.name}`, rollText: `${a.text} and ${b.text} = ${a.raw + b.raw} ${first.damageType}`,
        pierce: G().Stats.agilityPierce(caster, first), // one blow of two light weapons
        absorbPierce: (first.absorbPierce || 0) + (second.absorbPierce || 0), // each weapon of good make (piercing) ignores its point
      });
      ctx.note(target, result, first);
    });
  }

  function damage(run, caster, ability, effect, targets, ctx) {
    const { Rng, CombatEngine, Stats } = G();
    targets.forEach((target) => {
      if (!target.alive) return;
      const roll = effect.dice ? Rng.rollDice(run.rng, effect.dice) : 0;
      const bonus = scaledAmount(caster, ability, effect, ctx.power);
      const share = ctx.power === undefined ? Stats.spellDamageMult(caster, effect.damageType) : 0; // Elementalist: + a share of the damage (an item: its own power only)
      const weakened = Stats.damageMalus(caster); // (design-doc §3)
      const raw = Math.max(0, Math.round((roll + bonus) * (1 + share)) - weakened);
      ctx.last = { target, raw, type: effect.damageType }; // what a chain leaps from
      const result = CombatEngine.applyDamage(run, target, raw, effect.damageType, {
        source: caster, noDodge: ability.noDodge, area: !!ability.area,
        attackText: `${caster.name} casts ${ability.name} on ${target.name}`, rollText: `rolls ${roll}${bonus ? ` +${bonus}` : ''}${share ? ` \u00D7${Math.round((1 + share) * 100) / 100}` : ''}${weakened ? ` \u2212${weakened} weakened` : ''} = ${raw} ${effect.damageType}`,
      });
      ctx.note(target, result, null);
    });
  }

  function status(run, caster, ability, effect, targets, ctx) {
    const { StatusEngine } = G();
    const touched = effect.self ? [caster] : (ctx.damaging ? Array.from(ctx.hurt) : targets); // (after a chain, also those it leapt to)
    const data = G().StatusesData[effect.status];
    const power = effect.atBase ? undefined : ctx.power !== undefined ? ctx.power : G().Stats.attr(caster, ability.attr); // the status's numbers come from its source (engine/status-engine.js): an item's imprinted power; a potion: the base
    touched.forEach((t) => {
      if (!t.alive) return;
      if (G().SpecialStates.isImmune(t, effect.status)) { G().Events.result(run, `${t.name} is immune to ${data.name}`, 'none'); G().Events.say(run, t, 'immune'); return; }
      const opts = { turns: effect.turns, power, source: caster.id, conc: effect.turns === -1 ? ctx.concKey : undefined, holder: effect.holder };
      if (effect.chance !== undefined) { StatusEngine.tryApply(run, t, effect.status, Object.assign(opts, { chance: effect.chance })); return; } // a natural weapon's
      if (data.negative && t !== caster && !opposed(run, caster, ability, t, effect.defense || data.defense, ctx, { bonus: effect.contestBonus, what: `inflict ${data.name} on`, status: effect.status })) return;
      StatusEngine.add(run, t, effect.status, opts);
    });
  }

  /**
   * What `ability` does, cast by `caster` on `targets` (and `cell`). `extra`: what a volley or a Charge carries, and `imprint`: the modifier imprinted in
   * the item that casts it (a wand, a flask: design-doc §5): the numbers, the opposed tests and the statuses use it instead of the caster's attribute,
   * and the caster's own bonuses to spells (Elementalist) do not count.
   */
  function resolve(run, caster, ability, targets, cell, concKey, extra) {
    const { CombatEngine, StatusEngine, Stats, Events } = G();
    const ctx = {
      power: extra && extra.imprint !== undefined ? 10 + extra.imprint : undefined, // the attribute an imprinted modifier stands for
      concKey: concKey || null, // a lasting status of a concentration carries its key
      hurt: new Set(), damaging: false, results: [], tests: new Map(), // tests: the opposed tests already rolled, by target and defense
      note(target, result, weapon) { this.results.push({ target, result, weapon }); if (result.damage > 0) this.hurt.add(target); },
    };
    (ability.effects || []).forEach((effect) => {
      switch (effect.type) {
        case 'weapon_attack': ctx.damaging = true; weaponAttack(run, caster, ability, effect, targets, ctx); break;
        case 'dual_attack': ctx.damaging = true; dualAttack(run, caster, ability, effect, targets, ctx); break;
        case 'damage': ctx.damaging = true; damage(run, caster, ability, effect, targets, ctx); break;
        case 'status': status(run, caster, ability, effect, targets, ctx); break;
        case 'heal': {
          const roll = effect.dice ? G().Rng.rollDice(run.rng, effect.dice) : 0;
          const bonus = scaledAmount(caster, ability, effect, ctx.power);
          const who = ability.target === 'ally' && targets[0] ? targets[0] : caster; // on itself, or on the one of its side it chose
          const text = `${caster.name} ${ability.granted ? 'uses' : 'casts'} ${ability.name}${who !== caster ? ' on ' + who.name : ''}`;
          const rollText = effect.dice ? `rolls ${roll}${bonus ? ` +${bonus}` : ''} = ${roll + bonus}` : `heals ${bonus}`;
          CombatEngine.heal(run, who, roll + bonus, ability.name, { text, roll: rollText });
          break;
        }
        case 'raise_attribute': { // a tome (design-doc §5 «Libri»): the attribute itself grows, for good (it is the hero's, kept with it)
          const before = Stats.attr(caster, effect.attribute);
          Stats.growWith(caster, () => Stats.raiseBase(caster, effect.attribute, effect.amount)); // (HP and Mana gain what their maximums gain, as with a point spent)
          const name = effect.attribute[0].toUpperCase() + effect.attribute.slice(1);
          Events.result(run, `${name} ${before} \u2192 ${Stats.attr(caster, effect.attribute)}, for good`, 'positive');
          Events.fx(run, { type: 'float', col: caster.col, row: caster.row, label: `${name} +${effect.amount}`, color: null });
          break;
        }
        case 'gain_points': { // a tome of skill: points to spend in the tree, as a new level gives
          caster.points = caster.points || { attribute: 0, skill: 0 };
          caster.points.skill = (caster.points.skill || 0) + effect.skill;
          Events.result(run, `${caster.name} gains ${effect.skill} skill point${effect.skill === 1 ? '' : 's'}`, 'positive');
          Events.fx(run, { type: 'float', col: caster.col, row: caster.row, label: `+${effect.skill} skill point`, color: null });
          break;
        }
        case 'cleanse':
          (effect.statuses || []).forEach((id) => StatusEngine.remove(run, caster, id, 'is cured'));
          break;
        case 'restore_mana': {
          const before = caster.mana;
          caster.mana = Math.min(Stats.maxMana(caster), caster.mana + scaledAmount(caster, ability, effect, ctx.power));
          Events.result(run, `${caster.name} recovers ${caster.mana - before} Mana`, 'heal');
          if (caster.mana > before) Events.fx(run, { type: 'float', col: caster.col, row: caster.row, label: '+' + (caster.mana - before), color: G().Rules.ui.manaFloatColor });
          break;
        }
        case 'charge': { // the run (its seconds are paid), then a blow of Hand 1 at no time: + floor(cells · bonusPerCell · weaponMod), and a push (+pushPerCell a cell)
          const run_ = extra && extra.charge;
          const target = targets[0];
          if (!run_ || !target) break;
          run_.path.forEach((p) => { // the character walks in with its own step (traps, loot, what it sees); an enemy arrives like on any step of its
            if (!caster.alive) return;
            if (caster === run.character) G().Commands.enterCell(run, p.col, p.row); else G().EnemyTurn.arrive(run, caster, p.col, p.row);
          });
          const weapon = G().Requirements.hand1Attack(caster);
          if (!caster.alive || !target.alive || !weapon) break;
          const bonus = Math.floor(run_.cells * (effect.bonusPerCell || 0) * Stats.weaponMod(caster, ability.attr));
          const result = CombatEngine.attackWithWeapon(run, caster, target, weapon, { bonus, label: ability.name });
          ctx.note(target, result, weapon);
          if (result.damage > 0) { // then a push (+pushPerCell a cell), or with `then: 'knockdown'` a fall (a warg's lunge)
            if (effect.then === 'knockdown') G().SpecialStates.knockdown(run, caster, target, 0, ability.attr);
            else G().SpecialStates.push(run, caster, target, (effect.pushPerCell || 0) * run_.cells, ability.attr);
          }
          break;
        }
        case 'volley': { // one shot per target chosen (the same one may be chosen more than once); the bow wears once
          const weapon = weaponFor(caster, effect);
          if (!weapon || !extra) break;
          let worn = false;
          extra.enemyIds.forEach((id) => {
            const target = run.enemies.find((e) => e.id === id);
            if (!target || !target.alive) return;
            const ammunition = G().EntityModel.needsAmmunition(caster, weapon) ? Object.assign({}, G().EntityModel.ammunitionFor(caster, weapon)) : null;
            G().Commands.spendAmmunition(run, weapon);
            const result = CombatEngine.attackWithWeapon(run, caster, target, weapon, { bonus: weaponBonus(caster, ability, effect.bonus), noWear: worn, label: ability.name, ammunition });
            worn = true;
            ctx.note(target, result, weapon);
          });
          break;
        }
        case 'summon': { // an ally on the cell, kept by the concentration (it vanishes with it); a summon of the enemies joins them
          if (!cell) { // (an ability on itself: a free cell next to the caster)
            const { HexGrid, Level, Movement, Queries } = G();
            const busy = Queries.occupiedCellKeys(run, caster);
            cell = HexGrid.neighbors(caster.col, caster.row).find((n) => { const k = Level.getCell(run.level, n.col, n.row); return k && Movement.canEnter(caster, k) && !busy.has(HexGrid.key(n.col, n.row)); }) || null;
            if (!cell) break;
          }
          const ally = G().Enemy.createEnemy(effect.enemyId);
          // It grows with its summoner (design-doc §6): `scaling` gives the points of each attribute per point of the caster's modifier in the
          // ability's attribute, added once and kept; a modifier ≤ 0 leaves the catalog. HP and Mana follow (±2 / ±1 per point, design-doc §3).
          if (effect.scaling) {
            const { Stats } = G();
            const lift = Math.max(0, Stats.mod(Stats.attr(caster, ability.attr)));
            Object.keys(effect.scaling).forEach((k) => Stats.raiseBase(ally, k, Math.floor(effect.scaling[k] * lift)));
            ally.hp = Stats.maxHp(ally); ally.mana = Stats.maxMana(ally);
          }
          ally.id = `summon:${ctx.concKey || ability.id}:${cell.col},${cell.row}`;
          ally.col = cell.col; ally.row = cell.row;
          ally.summoner = caster.id;
          if (ctx.concKey) ally.keptBy = ctx.concKey; // (not `conc`: that is the list of a creature's own concentrations)
          if (caster === run.character) { ally.ally = true; if (!run.allies) run.allies = []; run.allies.push(ally); } else run.enemies.push(ally);
          G().Events.result(run, `A ${ally.name} appears`, 'plain'); // (the same for every caster)
          break;
        }
        case 'chain': { // the damage leaps from the last target hit (a spell's, or a weapon blow's) to the nearest foes within `radius`, each with a part of the roll
          if (!ctx.last) break;
          const hit = new Set(targets);
          let from = ctx.last.target;
          const foes = G().AbilityEngine.foesOf(run, caster);
          for (let i = 0; i < effect.targets; i += 1) {
            const next = foes.filter((e) => e.alive && !hit.has(e) && G().HexGrid.distance(from.col, from.row, e.col, e.row) <= effect.radius)
              .sort((a, b) => G().HexGrid.distance(from.col, from.row, a.col, a.row) - G().HexGrid.distance(from.col, from.row, b.col, b.row))[0];
            if (!next) break;
            hit.add(next);
            const raw = Math.round(ctx.last.raw * effect.fraction);
            const result = CombatEngine.applyDamage(run, next, raw, ctx.last.type, { source: caster, attackText: `${ability.name} ${ctx.last.blow ? 'carries on to' : 'leaps to'} ${next.name}`, rollText: `${raw} ${ctx.last.type}` });
            ctx.note(next, result, null);
            from = next;
          }
          break;
        }
        case 'cell_effect':
          if (cell) {
            const area = ability.area || { radius: 0, center: true };
            G().CellEffects.place(run, caster, G().AbilityEngine.areaCells(run, cell.col, cell.row, area.radius, area.center), effect.effect, effect.turns, ctx.concKey, ability.attr, ctx.power);
          }
          break;
        case 'corrode': // the acid eats the armour of the body: `amount` points of its durability (an acid slime's blow, design-doc §9)
          targets.filter((t) => t.alive && t.equipment && t.equipment.body1 && typeof t.equipment.body1.durability === 'number' && t.equipment.body1.durability > 0).forEach((t) => {
            const armour = t.equipment.body1;
            armour.durability = Math.max(0, armour.durability - effect.amount);
            Events.result(run, `The acid eats into ${t.name}'s ${armour.name} (${Math.round(armour.durability)}%)`, 'plain');
            if (armour.durability <= 0) G().CombatEngine.breakItem(run, t, armour); // (worn to nothing: it breaks and falls, like any item)
          });
          break;
        case 'break_concentration': // an opposed test against Intelligence (after a blow, only on those it hurt), only on who is concentrating
          (ctx.damaging ? targets.filter((t) => ctx.hurt.has(t)) : targets).filter((t) => t !== caster && t.alive && (t.conc || []).length > 0).forEach((t) => {
            if (opposed(run, caster, ability, t, 'intelligence', ctx, { bonus: effect.contestBonus, what: 'break the concentration of' })) { G().Concentration.breakAll(run, t, `${ability.name}`); G().Events.say(run, t, 'concentrationLost'); }
          });
          break;
        case 'push': case 'knockdown': case 'contest': {
          // after a blow, only on those it hurt (a dodged Shield Bash pushes nobody); on its own, on every target
          const on = ctx.damaging ? targets.filter((t) => ctx.hurt.has(t)) : targets;
          const S = G().SpecialStates;
          on.forEach((t) => {
            if (effect.type === 'push') S.push(run, caster, t, effect.contestBonus, ability.attr, { noFall: effect.noFall });
            else if (effect.type === 'knockdown') S.knockdown(run, caster, t, effect.contestBonus, ability.attr);
            else S.grab(run, caster, t, effect.contestBonus, effect.status, ability.attr);
          });
          break;
        }
        case 'teleport':
          if (cell) G().Commands.enterCell(run, cell.col, cell.row);
          break;
        default:
          break;
      }
    });
    return ctx.results;
  }

  window.Game.AbilityEffects = { powerOf, scaledAmount, weaponBonus, resolve, isSupported, amount, weaponFor, SUPPORTED };
})();
