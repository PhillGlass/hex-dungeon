/**
 * status-engine.js
 *
 * Applying, ticking and removing statuses (data/statuses-data.js; design-doc §3, §4, §8; roadmap-specs B.7, C.1). A status is
 * `{ id, turns }` in `entity.statuses` (`turns: -1`: until removed); what it does is in its data: bonuses collected by
 * engine/stats-engine.js, damage or healing over time here, flags (rooted, stunned) read through Stats.hasFlag.
 *
 *   add          puts a status on a creature (after the resistance roll of a negative one); one already there lasts as long as the longer
 *   tryApply     a status offered with a probability: the probability (higher for a vulnerable creature), then `add`
 *   remove       takes one off;   cleanse   takes off all the negative ones (Fountain of Life, a new life);   breakFree   takes off what holds
 *                a creature in place (rooted)
 *   startTurn    damage and healing over time at the start of the creature's turn (poison and fire ignore absorption)
 *   endTurn      one turn less for every status with a duration; the ones that run out end
 *
 * THE POWER OF A STATUS is its source's (design-doc §3): the formulas of its data (`{ base, coeff }`) are worked out once, when it is put on, with
 * the modifier of the source in the attribute of the ability that puts it on (`opts.power`, the value of that attribute; none, as for a trap: the
 * base), and kept in the status as `values` (its bonuses, the bonus of its damage or the amount of its healing over time). A status put on again
 * keeps the stronger source. A status with no formula carries no `values`; one put on with no source at all is worth its base.
 *
 * Turns are counted at the turn boundaries of the creature: its own turns in combat, every 6 s of the exploration clock outside
 * it (engine/turn-flow.js decides when to call these). Nothing here knows about turns, the DOM or timers.
 * Depends on: stats-engine, combat-engine, rng, event-log, data/statuses-data.js, data/rules-data.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const log = (run, text, tone) => G().Events.log(run, text, tone);

  /** The resistance a negative status is rolled against: the one it declares (poison, fire…), otherwise its own id (`stunned`), so an immunity to it is data. */
  const resistKey = (data) => data.resist || data.id;

  const find = (entity, statusId) => entity.statuses.find((s) => s.id === statusId) || null;

  /** How the log names a status being put on: "Mario is Diseased" / "Mario gains Fury". */
  const startText = (entity, data) => (data.negative ? `${entity.name} is ${data.name}` : `${entity.name} gains ${data.name}`);

  const hasFormula = (v) => G().Stats.isFormula(v) || (!!v && typeof v === 'object' && Object.keys(v).some((k) => hasFormula(v[k])));
  const workOut = (v, m) => G().Stats.workOut(v, m);

  /** The numbers of `data` for a source of power `power` (the value of its attribute; undefined: the base), or null when nothing in it is a formula. */
  function valuesFor(data, power) {
    const parts = { bonuses: data.bonuses, dotBonus: data.dot && data.dot.bonus, hotAmount: data.hot && data.hot.amount };
    if (!hasFormula(parts)) return null;
    const m = power === undefined ? 0 : G().Stats.mod(power);
    const out = {};
    if (parts.bonuses) out.bonuses = workOut(parts.bonuses, m);
    if (parts.dotBonus !== undefined) out.dotBonus = workOut(parts.dotBonus, m);
    if (parts.hotAmount !== undefined) out.hotAmount = workOut(parts.hotAmount, m);
    return out;
  }

  /**
   * Puts `statusId` on `entity`. `opts.turns` (default -1: until removed), `opts.chancePercent` (the chance the source had, for
   * the log), `opts.power` (the value of its source's attribute: see above) and `opts.holder` (the name of what holds it, for "Escape from …": a net, a web). A negative status is rolled against the creature's resistance
   * first (`resistKey`: 1 = immune; a negative resistance does not make it more likely). Returns `{ applied, immune?, resisted? }`.
   */
  function add(run, entity, statusId, opts) {
    const { StatusesData, Stats, Rng, Events } = G();
    const data = StatusesData[statusId];
    if (!data || !entity.alive) return { applied: false };
    const o = opts || {};
    const turns = Number.isFinite(o.turns) ? o.turns : -1;

    if (data.negative) {
      const resistance = Stats.resist(entity, resistKey(data));
      if (resistance >= 1) {
        G().Events.result(run, `${entity.name} is immune to ${data.name}`, 'none');
        G().Events.say(run, entity, 'immune');
        return { applied: false, immune: true };
      }
      if (resistance > 0) {
        const roll = Rng.rand(run.rng);
        if (roll < resistance) {
          G().Events.result(run, `${entity.name} resists ${data.name} (resist ${Math.round(resistance * 100)}%, rolled ${Math.round(roll * 100)}%)`, 'none');
          G().Events.say(run, entity, 'resisted');
          return { applied: false, resisted: true };
        }
      }
    }

    const chanceText = o.chancePercent !== undefined ? ` (${Math.round(o.chancePercent * 10) / 10}% chance)` : '';
    const present = find(entity, statusId);
    const values = valuesFor(data, o.power);
    if (present) {
      present.turns = (present.turns === -1 || turns === -1) ? -1 : Math.max(present.turns, turns);
      if (o.power !== undefined && (present.power === undefined || o.power > present.power)) { // the stronger source is kept
        if (values) present.values = values;
        present.power = o.power;
      } else if (values && !present.values) present.values = values;
      if (o.source) present.source = o.source;
      if (o.holder) present.holder = o.holder;
      if (o.conc) present.conc = o.conc;
      Events.result(run, `${startText(entity, data)} for longer${chanceText}`, data.negative ? 'negative' : 'positive');
    } else {
      const entry = { id: statusId, turns };
      if (values) entry.values = values; // its numbers, from its source
      if (o.power !== undefined) entry.power = o.power; // (also what holds a web: the opposed test to break free)
      if (o.source) entry.source = o.source; // who holds or scared it
      if (o.holder) entry.holder = o.holder; // what holds it, if not the status itself ("Escape from Net")
      if (o.conc) entry.conc = o.conc; // the concentration that keeps it (it ends with it)
      entity.statuses.push(entry);
      Events.result(run, `${startText(entity, data)}${chanceText}`, data.negative ? 'negative' : 'positive'); // (what came of the action that put it on)
    }
    Stats.clampPools(entity); // a status can lower a maximum (disease lowers Constitution)
    Events.fx(run, { type: 'float', col: entity.col, row: entity.row, label: data.name, color: data.color });
    // stunned, paralyzed, on the ground or frightened: it can no longer keep hold of whoever it grabbed (design-doc §3 "Afferrato")
    if ((data.flags || []).some((f) => f === 'stun' || f === 'prone' || f === 'frightened')) G().SpecialStates.releaseFrom(run, entity.id, `is let go: ${entity.name} is ${data.name}`);
    return { applied: true };
  }

  /**
   * The chance that a status offered with probability `chance` (0–1) takes hold of `entity`, before the resistance roll of `add`: a negative status
   * is made MORE likely by a vulnerability (a negative resistance): `chance × (1 + |resistance|)`, at most 1 (design-doc §3).
   * A positive resistance is not here: it is the roll that `add` makes (a 20% resistance leaves `chance × 0.8`).
   */
  function effectiveChance(entity, statusId, chance) {
    const data = G().StatusesData[statusId];
    if (!data || !data.negative) return Math.min(1, chance);
    const resistance = G().Stats.resist(entity, resistKey(data));
    return Math.min(1, chance * (1 + Math.max(0, -resistance)));
  }

  /**
   * A status offered with a probability (a weapon that applies one on a hit, a trap): rolls the probability (made higher by a vulnerability), and if it
   * takes, applies it with the resistance roll of `add`. `opts`: `chance` (0–1), `turns`. Returns what `add` returns, or `{ applied: false }`.
   */
  function tryApply(run, entity, statusId, opts) {
    const chance = effectiveChance(entity, statusId, opts.chance);
    if (!G().Rng.chance(run.rng, chance)) return { applied: false };
    return add(run, entity, statusId, { turns: opts.turns, chancePercent: chance * 100, source: opts.source, conc: opts.conc, holder: opts.holder });
  }

  /** Takes `statusId` off `entity`. `how`: the log text after the name ("ends", "is cured"…). Returns true if it was there. */
  function remove(run, entity, statusId, how) {
    const status = find(entity, statusId);
    if (!status) return false;
    entity.statuses = entity.statuses.filter((s) => s !== status);
    G().Stats.clampPools(entity);
    log(run, `${G().StatusesData[statusId].name} ${how || 'ends'} on ${entity.name}.`, 'info');
    return true;
  }

  /** Takes off every negative status. Returns how many there were. */
  function cleanse(run, entity) {
    const negative = entity.statuses.filter((s) => G().StatusesData[s.id] && G().StatusesData[s.id].negative && !G().StatusesData[s.id].byRule); // (overloaded follows the weight)
    negative.forEach((s) => remove(run, entity, s.id, 'is cured'));
    return negative.length;
  }

  /**
   * The start of a turn of `entity`: damage over time (poison, fire) and healing over time (regeneration). The damage ignores
   * absorption and cannot be dodged; it can kill. Returns `{ acted }`: something was done (the caller may want to pause for it).
   */
  function startTurn(run, entity) {
    const { StatusesData, Rng, CombatEngine, Rules } = G();
    G().Events.close(run); // a new turn: what follows does not belong to the last action's log event
    run.heroAction = null; // ...nor to the hero's last action (its damage over time is not part of it: engine/journey.js)
    let acted = false;
    entity.statuses.slice().forEach((status) => {
      const data = StatusesData[status.id];
      if (!data || !entity.alive) return;
      if (data.dot) {
        const roll = Rng.rollDice(run.rng, data.dot.dice);
        const d = data.dot.dice;
        const bonus = status.values && status.values.dotBonus !== undefined ? status.values.dotBonus : (data.dot.bonus === undefined ? 0 : workOut(data.dot.bonus, 0)); // (no source: the base)
        const raw = roll + bonus;
        CombatEngine.applyDamage(run, entity, raw, data.dot.type, {
          source: null, ignoreAbsorb: true, noDodge: true, cause: data.cause, floatDamage: true,
          attackText: `${entity.name} suffers from ${data.name}`,
          rollText: `${raw} ${data.dot.type} (${d.count}d${d.sides}${bonus ? '+' + bonus : ''})`,
        });
        acted = true;
      }
      if (data.hot && entity.alive) {
        const amount = status.values && status.values.hotAmount !== undefined ? status.values.hotAmount : workOut(data.hot.amount, 0);
        CombatEngine.heal(run, entity, data.hot.dice ? Rng.rollDice(run.rng, data.hot.dice) : amount, data.name);
        acted = true;
      }
      G().Events.close(run); // (each tick is its own entry: nothing else joins it)
    });
    return { acted };
  }

  /** The end of a turn of `entity`: one turn less on every status with a duration; the ones that reach 0 end. */
  function endTurn(run, entity) {
    entity.statuses.slice().forEach((status) => {
      if (status.turns <= 0) return; // -1: no duration
      status.turns -= 1;
      if (status.turns === 0) remove(run, entity, status.id, 'ends');
    });
  }

  /** The creature gets free of whatever holds it (every status with the `root` flag). Returns true if there was any. */
  function breakFree(run, entity) {
    const { StatusesData } = G();
    const holders = entity.statuses.filter((s) => StatusesData[s.id] && (StatusesData[s.id].flags || []).includes('root'));
    if (holders.length === 0) return false;
    return G().SpecialStates.escape(run, entity); // a grab is a test of strength; a web just lets go
  }

  /** The status that holds `entity` in place (the first with the `root` flag), or null. */
  function rootingStatus(entity) {
    const { StatusesData } = G();
    const found = entity.statuses.find((s) => StatusesData[s.id] && (StatusesData[s.id].flags || []).includes('root'));
    return found ? StatusesData[found.id] : null;
  }

  window.Game.StatusEngine = { add, valuesFor, effectiveChance, tryApply, remove, cleanse, breakFree, startTurn, endTurn, find, rootingStatus };
})();
