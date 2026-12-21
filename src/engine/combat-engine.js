/**
 * combat-engine.js
 *
 * Resolves a blow between any two creatures that follow the shared entity model (engine-spec §9; design-doc §3, §5; roadmap-specs
 * B.2 and B.3). It works identically for character-hits-enemy and enemy-hits-character, and for damage that has no attacker (poison).
 *
 *   attackWithWeapon   one attack with a weapon: wears the weapon, rolls the dice, adds the bonuses, hands the damage to applyDamage,
 *                      then the abilities the weapon and its arrow carry on a hit (engine/item-abilities.js)
 *   applyDamage        the one place where damage reaches a creature: dodge, absorption (and the wear it causes), resistance by
 *                      damage type, hit points, the counters of the run, death
 *   heal               healing, clamped to the maximum
 *   breakItem          an item at 0% durability falls to the ground (a broken item)
 *
 * Every number of a blow goes to the log (dice, bonus, absorbed, resistance, final damage), and a floating label or the attack
 * effect goes to `run.fx`. Randomness only from the run's generator. Does NOT know about turns, the DOM, or what happens after a
 * death (that is engine/defeat.js).
 * Depends on: stats-engine, entity-model, rng, event-log, status-engine (statuses a weapon applies), defeat.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const log = (run, text, tone) => G().Events.log(run, text, tone);
  const round4 = (v) => Math.round(v * 10000) / 10000; // durability keeps four decimals: a hit that wears 1/20 of a point must not vanish

  const diceText = (d) => `${d.count}d${d.sides}${d.bonus ? (d.bonus > 0 ? '+' : '') + d.bonus : ''}`;
  /** A weapon without ammunition that reaches at most two cells is a melee weapon: the Strength bonus to damage applies (B.2). */
  const isMelee = (weapon) => !weapon.ammo && weapon.rangeCells <= 2;

  // --- Wear (design-doc §5) -----------------------------------------------------------------------------------------

  /**
   * Takes the wear of one use off a durable item, by its rarity. At 0% it breaks (design-doc §5): `breakItem`. The blow that wore it out still
   * uses it (a weapon at the least damage it can do, a protection that absorbed it).
   */
  function wearItem(run, owner, item, share) {
    item = item.heldItem || item; // a shield that strikes is seen as a weapon: it is the shield that wears
    if (!G().Stats.isDurable(item) || item.durability <= 0) return;
    const rate = G().Rules.wearRate[item.rarity || 'common'] * (share === undefined ? 1 : share);
    item.durability = Math.max(0, round4(item.durability - rate));
    if (item.durability === 0) breakItem(run, owner, item);
  }

  /**
   * An item that has no durability left: it leaves the slot it was in and falls to the ground at the feet of its owner, with 0% durability (a broken
   * item can be picked up but not equipped). The log says so and a word floats above the owner (the same floating label as damage and statuses).
   */
  function breakItem(run, owner, item) {
    const slotKey = Object.keys(owner.equipment).find((key) => owner.equipment[key] === item);
    if (!slotKey) return;
    delete owner.equipment[slotKey];
    G().LootEngine.dropOnCell(run, owner.col, owner.row, item.id, 1, Object.assign(G().EntityModel.instancePart(item), { durability: 0 }));
    G().Stats.clampPools(owner);
    log(run, `${owner.name}'s ${item.name} breaks and falls to the ground.`, 'bad');
    G().Events.fx(run, { type: 'float', col: owner.col, row: owner.row, label: `${item.name} broke!`, color: '#f87171' });
  }

  /**
   * A blow that was absorbed wears the protections the creature has on, in proportion to what they absorbed (design-doc §5). The absorbed damage is shared
   * among all that absorbs (armor, shield, and the bonuses of statuses that do not wear) in proportion to what each can absorb; so every protection took
   * the same fraction of its own capacity: `absorbed / capacity`. A blow that takes all a protection can absorb (the orc against an armor of 20) wears it by the
   * full rate of its quality (1 / 0.75 / 0.5 / 0.25 %); a blow that took 1 of 20 by 1/20 of it. A blow under Rules.wearMinHit (before absorption)
   * wears nothing: so a robe that absorbs 1 does wear, under a blow of 5, by its full rate.
   */
  function wearProtections(run, owner, absorbed, capacity) {
    const share = Math.min(1, absorbed / capacity);
    G().Stats.worn(owner).forEach((item) => { // (what it wears: a shield waiting in a quick slot neither absorbs nor wears)
      if (item && typeof item.absorption === 'number') wearItem(run, owner, item, share);
    });
  }

  // --- Damage ------------------------------------------------------------------------------------------------------------

  /**
   * Damage reaching `target`: `raw` of type `dtype`. Order (design-doc §3): dodge, absorption, resistance. Returns
   *   { hit, dodged, halved, dodgeChancePercent, rawDamage, absorption, resistPercent, damage }
   * (`hit`: it was not dodged — it can still have done no damage). `opts`:
   *   source        the creature that deals it (null: poison, fire…) — whose counters and whose name
   *   attackText    the action of the log event: "Mario attacks Rat with Long Sword"
   *   rollText      what was rolled, the first piece of the event's calc: "rolls 5 (1d8) +1 melee = 6 slashing"
   *   inEvent       the calc and the result go to the event already open (a trap: "You set off a Spike Trap!") instead of a new one
   *   ignoreAbsorb  poison, fire over time and cell effects ignore absorption
   *   noDodge       a blow that cannot be dodged (an ability that says so)
   *   cause         what the report says killed the character when there is no source ("poison")
   *   floatDamage   show the damage as a floating number at the target (damage with no attack effect: poison, fire)
   *   area          an area blow: dodged, it still deals half damage
   * A creature that is rooted or stunned does not even roll a dodge.
   */
  function applyDamage(run, target, raw, dtype, opts) {
    const o = opts || {};
    const { Stats, Rng, Events } = G();
    const result = {
      hit: true, dodged: false, halved: false, dodgeChancePercent: Stats.dodge(target) * 100,
      rawDamage: Math.max(0, Math.round(raw)), absorption: 0, resistPercent: 0, damage: 0,
    };
    if (!target.alive || target.hp <= 0 || Stats.hasFlag(target, 'down')) return result; // (left for dead: nothing hurts it, engine/defeat.js)
    const at = { col: target.col, row: target.row };

    let dmg = result.rawDamage;
    // The log (design-doc §10 «Log»): one event — the action, the calc (no piece that is zero), the result.
    const open = () => (o.inEvent && G().Events.openEvent(run)) || Events.event(run, o.attackText || (o.source ? `${o.source.name} attacks ${target.name}` : `${target.name} is hurt`));
    if (!o.noDodge && !Stats.cannotReact(target) && Rng.rand(run.rng) < Stats.dodge(target)) {
      if (!o.area) {
        result.hit = false;
        result.dodged = true;
        open().results.push({ text: `${target.name} dodges the attack (dodge chance ${result.dodgeChancePercent.toFixed(1)}%)`, kind: 'dodge' });
        Events.fx(run, { type: 'float', col: at.col, row: at.row, label: 'Dodged', color: null }); // (like «Absorbed»)
        return result;
      }
      result.halved = true; // an area blow that was dodged still hurts, for half (design-doc §3)
      dmg = Math.round(dmg / 2);
    }

    let absorbed = 0;
    if (!o.ignoreAbsorb && dmg > 0) {
      // Arcane and shadow go through all of it, acid through half (roadmap-specs A.3); a light weapon goes through a share more with Agility (o.pierce).
      // then a weapon of good make ignores its points (o.absorbPierce), after the percentages (design-doc §5)
      const capacity = Math.max(0, Math.floor(Stats.absorb(target) * (1 - (G().Rules.absorptionPenetration[dtype] || 0)) * (1 - (o.pierce || 0))) - (o.absorbPierce || 0));
      absorbed = Math.min(dmg, capacity);
      dmg -= absorbed;
      if (dmg + absorbed >= G().Rules.wearMinHit && absorbed > 0) wearProtections(run, target, absorbed, capacity); // the whole blow, before absorption: a bite of 1–2 wears nothing; nothing absorbed, nothing worn
    }
    const resistance = Stats.resist(target, dtype);
    result.resistPercent = Math.round(resistance * 100);
    const resisted = resistance !== 0 && dmg > 0;
    if (resisted) dmg = Math.max(0, Math.round(dmg * (1 - resistance)));
    result.absorption = absorbed;
    result.damage = dmg;

    const pieces = [o.rollText || `${result.rawDamage} ${dtype}`];
    if (result.halved) pieces.push('dodged: half damage');
    if (absorbed > 0) pieces.push(`${absorbed} absorbed`);
    if (resisted) pieces.push(`resist ${result.resistPercent}%`);
    const entry = open();
    entry.calc = entry.calc ? entry.calc + ', ' + pieces.join(', ') : pieces.join(', ');

    if (dmg <= 0) {
      const why = result.rawDamage === 0 ? 'No damage' : resisted ? 'No damage: resisted' : absorbed > 0 ? 'No damage: all absorbed' : 'No damage';
      entry.results.push({ text: why, kind: 'none' });
      Events.fx(run, { type: 'float', col: at.col, row: at.row, label: absorbed > 0 ? 'Absorbed' : 'No damage', color: null });
      return result;
    }

    // Mana Shield: half of what is left is paid with Mana, as long as there is some (design-doc §6).
    let paid = 0;
    if (Stats.hasFlag(target, 'manaShield') && (target.mana || 0) > 0) {
      paid = Math.min(Math.floor(dmg / 2), target.mana);
      if (paid > 0) { target.mana -= paid; dmg -= paid; result.damage = dmg; }
    }
    entry.results.push({ text: `${dmg} damage taken${paid > 0 ? `, ${paid} paid with Mana` : ''}`, kind: 'damage' });
    const lost = Math.min(dmg, target.hp);
    if (o.floatDamage) Events.fx(run, { type: 'float', col: at.col, row: at.row, label: '-' + dmg, color: G().Rules.damageColors[dtype] });
    target.hp -= lost;
    if (lost > 0) G().Stealth.reveal(run, target, 'ends'); // hurt: no longer hidden
    if (target === run.character) run.stats.damageTaken += lost;
    else if (o.source === run.character) { run.stats.damageDealt += lost; G().Journey.heroDamage(run, lost); } // (and the record of the action, engine/journey.js)
    if (target.hp <= 0) {
      target.hp = 0;
      if (G().Defeat.lastStand(run, target)) return result; // Second Chance: left for dead, not dead
      target.alive = false;
      G().Defeat.resolve(run, target, o.source || null, o.cause || null);
    } else if (lost > 0) {
      G().Concentration.testOnDamage(run, target, lost); // hurt: a test for each concentration it keeps
    }
    return result;
  }

  /** Healing, never above the maximum. `label`: where it comes from, for the log. */
  function heal(run, entity, amount, label, detail) {
    const { Stats, Events } = G();
    if (!entity.alive || amount <= 0) return 0;
    const gained = Math.max(0, Math.min(amount, Stats.maxHp(entity) - entity.hp));
    entity.hp += gained;
    // `detail` (an ability's heal): an event like a blow's — "Hero casts Life Breath" / "rolls 4 +3 = 7" / "7 HP recovered"; otherwise a result of the open
    // event ("You use a Health Potion"), or a line of its own (regeneration)
    if (detail) {
      const done = { text: `${gained} HP recovered${gained < amount ? ' (full)' : ''}`, kind: 'heal' };
      const open = Events.openEvent(run); // the use of the ability or the item, still empty: the heal is its calc and result
      if (open && !open.calc && open.results.length === 0) {
        if (/ on /.test(detail.text)) open.text = detail.text; // (on another: the event names who is healed)
        open.calc = detail.roll;
        open.results.push(done);
      } else Events.event(run, detail.text, { calc: detail.roll, results: [done] });
    }
    else Events.result(run, `${entity.name} recovers ${gained} HP${label ? ' from ' + label : ''}`, 'heal');
    if (gained > 0) Events.fx(run, { type: 'float', col: entity.col, row: entity.row, label: '+' + gained, color: '#4ade80' });
    return gained;
  }

  // --- Attack with a weapon (roadmap-specs B.2) ------------------------------------------------------------------------

  /**
   * One attack of `attacker` on `target` with `weapon` (an item of its hands, or its natural weapon). The weapon wears
   * with every attack, dodged or not; below the durability threshold it deals less. Returns what applyDamage returns,
   * plus `weaponName`. If the blow does damage (some is left after absorption and resistance) and the target lives, the statuses of `weapon.onHit` are rolled.
   */
  /**
   * The damage of one blow of `attacker` with `weapon` on `target`, before the target's defences: `{ raw, text }`. The dice are at their maximum against a
   * helpless target (paralyzed) or with `opts.maxDice`; Strength (melee), the bonuses of statuses and passives (and `rangedDamage` for a weapon that shoots),
   * `opts.bonus` (an ability's), the wear of the weapon, `opts.mult` (an ability's) are applied in this order, then the malus of the attacker's
   * statuses (weakened) is taken off (roadmap-specs B.2).
   */
  function rollWeapon(run, attacker, target, weapon, opts) {
    const { Stats, Rng } = G();
    const o = opts || {};
    const diceBonus = weapon.damageDice.bonus || 0;
    const maxed = !!o.maxDice || Stats.hasFlag(target, 'helpless') || G().Stealth.isHidden(attacker); // from hiding: the maximum
    const dice = (maxed ? weapon.damageDice.count * weapon.damageDice.sides + diceBonus : Rng.rollDice(run.rng, weapon.damageDice)) - diceBonus;
    const melee = isMelee(weapon) ? Stats.meleeBonus(attacker, weapon) : 0;
    const bonus = Stats.damageBonus(attacker) + (isMelee(weapon) ? 0 : Stats.rangedDamageBonus(attacker));
    const extra = o.bonus || 0;
    const mult = Stats.weaponDamageMult(weapon);
    const abilityMult = o.mult || 1;
    const passiveMult = Stats.blowMult(attacker); // (Two-Handed Mastery)
    const weakened = Stats.damageMalus(attacker);
    let raw = Math.max(0, Math.round((dice + diceBonus + melee + bonus + extra) * mult * abilityMult * passiveMult) - weakened);
    // The malus (design-doc §3): on the ground and unable to stand, frightened and cornered, or shooting a ranged weapon at a target next to it
    // (design-doc §5): half the blow, once whatever the causes; the log names them.
    const causes = [];
    if (Stats.hasFlag(attacker, 'prone')) causes.push('on the ground');
    if (Stats.hasFlag(attacker, 'frightened')) causes.push('frightened');
    if (!isMelee(weapon) && target && G().HexGrid.distance(attacker.col, attacker.row, target.col, target.row) <= 1) causes.push('too close to shoot');
    const malus = causes.length > 0;
    if (malus) raw = Math.round(raw / 2);

    const signed = (n) => (n >= 0 ? '+' : '') + n;
    let text = `rolls ${dice + diceBonus} (${diceText(weapon.damageDice)}${maxed ? ', maximum' : ''})`;
    if (melee !== 0) text += ` ${signed(melee)} strength`;
    if (bonus !== 0) text += ` ${signed(bonus)} bonus`;
    if (extra !== 0) text += ` ${signed(extra)} ${o.label || 'ability'}`;
    if (mult < 1) text += ` \u00D7${mult.toFixed(2)} worn`;
    if (abilityMult !== 1) text += ` \u00D7${abilityMult}`;
    if (passiveMult !== 1) text += ` \u00D7${passiveMult} mastery`;
    if (weakened) text += ` \u2212${weakened} weakened`;
    if (malus) text += ` halved (malus: ${causes.join(', ')})`;
    return { raw, text };
  }

  /**
   * One blow of `attacker` with `weapon` on `target`: the weapon wears (unless `opts.noWear`: an ability on several targets wears it once), the roll
   * (rollWeapon), the target's defences (applyDamage: `opts.noDodge`, `opts.ignoreAbsorb`, `opts.area`), then the weapon's on-hit statuses.
   */
  function attackWithWeapon(run, attacker, target, weapon, opts) {
    const o = opts || {};
    if (attacker === run.character) G().Journey.weaponBlow(run, weapon); // a blow for the favourite weapon (design-doc §10 «Journey»)
    if (!o.noWear) wearItem(run, attacker, weapon);
    const roll = rollWeapon(run, attacker, target, weapon, o);
    G().Stealth.reveal(run, attacker, 'ends'); // an attack gives it away (the maximum is already rolled)
    const result = applyDamage(run, target, roll.raw, weapon.damageType, {
      source: attacker, attackText: `${attacker.name} ${o.label ? `uses ${o.label} on` : 'attacks'} ${target.name} with ${weapon.name}`, rollText: `${roll.text} = ${roll.raw} ${weapon.damageType}`,
      noDodge: o.noDodge, ignoreAbsorb: o.ignoreAbsorb, area: o.area, pierce: G().Stats.agilityPierce(attacker, weapon), absorbPierce: weapon.absorbPierce,
    });
    result.weaponName = weapon.name;

    // What the weapon (and its arrow) carries on a hit happens only if the blow really hurt: not dodged, some damage left (design-doc §5).
    if (result.damage > 0 && target.alive) G().ItemAbilities.triggerOnHit(run, attacker, target, weapon, o.ammunition || null);
    if (result.damage > 0) G().ItemAbilities.spendCoating(weapon); // a blow that landed spends one of the unguent's (design-doc §5 «Alchimia»), a killing one too
    return result;
  }

  /**
   * What one attack of `attacker` with `weapon` can deal, before absorption and resistance: `{ min, max, bonus }` (the lowest and highest roll, and the
   * bonus added to every roll: Strength for melee, statuses, passives). The same arithmetic as `attackWithWeapon`, for the character sheet.
   */
  function damageRange(attacker, weapon) {
    const { Stats } = G();
    const d = weapon.damageDice;
    const bonus = (isMelee(weapon) ? Stats.meleeBonus(attacker, weapon) : 0) + Stats.damageBonus(attacker);
    const mult = Stats.weaponDamageMult(weapon);
    const weakened = Stats.damageMalus(attacker);
    const at = (dice) => Math.max(0, Math.round((dice + (d.bonus || 0) + bonus) * mult) - weakened);
    return { min: at(d.count), max: at(d.count * d.sides), bonus };
  }

  window.Game.CombatEngine = { applyDamage, heal, attackWithWeapon, damageRange, isMelee, breakItem, rollWeapon, wearItem };
})();
