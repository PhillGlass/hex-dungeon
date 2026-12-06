/**
 * cell-effects.js
 *
 * Effects laid on cells for some turns (design-doc §6, catalog C.4): Scorched Earth's burning ground, Caltrops. `run.cellEffects` maps
 * "col,row" to `{ effect, turns, faction, conc?, source, attr, power, item? }` (`item`: laid by an item, its power imprinted); what each effect does is in data/terrain-data.js (CellEffectsData).
 *   - the cell remembers who laid it (`source`, a name for the log) and the value of the attribute of its ability (`attr`, `power`) when it laid it:
 *     the status it puts on takes the opposed test with that value (the caster may be dead by then) and gets its numbers from it, and its damage
 *     grows with it like the damage of an ability;
 *   - they touch only the creatures of the OTHER side (the character's side = the character and its allies; the enemies' side), when they ENTER the cell
 *     and when they START their turn on it;
 *   - they go down by one at the start of every turn of the character (a combat turn, or 6 s of exploration) and vanish at 0;
 *   - they are never laid on shallow water (water does not burn) nor on a cell that cannot be walked;
 *   - the creatures of the other side avoid them when they choose where to go (engine/ai-engine.js).
 * Depends on: data/terrain-data.js, effects-engine (scaledAmount), status-engine, special-states, combat-engine, stats-engine, rng, level, hex-grid, event-log.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const sideOf = (run, entity) => (entity === run.character || entity.ally ? 'player' : 'enemy');

  /**
   * Lays `effectId` for `turns` turns on `cells` (those that can take it), for the side of `caster`, with the value of its attribute `attr` (the
   * ability's; `power`: the value an item imprints instead). Returns how many cells took it.
   */
  function place(run, caster, cells, effectId, turns, conc, attr, power) {
    const { Level, HexGrid } = G();
    if (!run.cellEffects) run.cellEffects = {};
    let n = 0;
    cells.forEach((p) => {
      const cell = Level.getCell(run.level, p.col, p.row);
      if (!cell || !cell.walkable || cell.terrain === 'shallow_water') return;
      const value = power !== undefined ? power : attr ? G().Stats.attr(caster, attr) : 10; // (an item: its imprinted power)
      run.cellEffects[HexGrid.key(p.col, p.row)] = Object.assign({ effect: effectId, turns, faction: sideOf(run, caster), source: caster.name, attr: attr || 'intelligence', power: value }, conc ? { conc } : {}, power !== undefined ? { item: true } : {});
      n += 1;
    });
    if (n > 0) G().Events.log(run, `${G().CellEffectsData[effectId].name} covers ${n} cell${n === 1 ? '' : 's'}.`, 'combat');
    return n;
  }

  /**
   * What the damage of a cell gains from the attribute value it remembers (design-doc §6): the same rule as every damage of an ability (AbilityEffects
   * scaledAmount), on the power of its dice. A cell without a value (laid before it was remembered) counts as 10: nothing.
   */
  function damageBonus(here, data) {
    return G().AbilityEffects.scaledAmount(null, { attr: here.attr }, { dice: data.damage.dice }, typeof here.power === 'number' ? here.power : 10);
  }

  /** What `entity` suffers from the effect of its cell, if it is of the other side (on entering it, or at the start of its turn there). */
  function trigger(run, entity) {
    if (!entity.alive || !run.cellEffects) return;
    const here = run.cellEffects[G().HexGrid.key(entity.col, entity.row)];
    if (!here || here.faction === sideOf(run, entity)) return;
    const data = G().CellEffectsData[here.effect];
    if (!data) return;
    const { Rng, StatusEngine, CombatEngine, Events } = G();
    if (data.damage) {
      const roll = Rng.rollDice(run.rng, data.damage.dice);
      const bonus = damageBonus(here, data);
      const amount = roll + bonus;
      CombatEngine.applyDamage(run, entity, amount, data.damage.type, { ignoreAbsorb: true, noDodge: true, attackText: `${data.name} hurts ${entity.name}`, rollText: `${roll}${bonus ? ` +${bonus}` : ''} = ${amount} ${data.damage.type}`, floatDamage: true });
    }
    if (data.status && entity.alive) { // the opposed test, with the attribute the cell remembers
      const status = G().StatusesData[data.status.id];
      if (G().SpecialStates.isImmune(entity, data.status.id)) { Events.log(run, `${entity.name} is immune to ${status.name}.`, 'combat'); Events.say(run, entity, 'immune'); return; }
      const who = { name: `${data.name} (${here.source})` };
      if (!G().SpecialStates.contest(run, who, entity, { attr: here.attr, power: here.power, item: !!here.item, defense: status.defense, what: `inflict ${status.name} on`, status: data.status.id })) return;
      StatusEngine.add(run, entity, data.status.id, { turns: data.status.turns, power: here.power });
    }
  }

  /** At the start of every turn of the character: one turn less for every effect; those at 0 vanish. */
  function tick(run) {
    const all = run.cellEffects || {};
    Object.keys(all).forEach((k) => { all[k].turns -= 1; if (all[k].turns <= 0) delete all[k]; });
  }

  /** Removes the effects kept up by the concentration `key`. */
  function removeByConc(run, key) {
    const all = run.cellEffects || {};
    Object.keys(all).forEach((k) => { if (all[k].conc === key) delete all[k]; });
  }

  /** The cells `mover` keeps away from: the effects of the other side (as `avoidKeys` of the path engine). */
  function hostileKeys(run, mover) {
    const out = {};
    const side = sideOf(run, mover);
    Object.keys(run.cellEffects || {}).forEach((k) => { if (run.cellEffects[k].faction !== side) out[k] = true; });
    return out;
  }

  window.Game.CellEffects = { place, trigger, tick, removeByConc, hostileKeys, sideOf, damageBonus };
})();
