/**
 * trap-engine.js
 *
 * Traps (design-doc §15, roadmap-specs B.9): hidden objects on walkable cells (`cell.object` with a `trap` in data/objects-data.js).
 *
 *   - trigger(run, entity): whoever enters a cell with a trap sets it off, once: one dodge roll for the whole trap (dodged: nothing),
 *     else its damage (T dice of its kind, T the grade of the floor's region: level/regions.js) and its status. The trap is then gone and the cell is a plain one again.
 *   - discoverAround(run): the passive discovery, at each step of the character: every hidden trap (or secret door) ADJACENT to it may be spotted.
 *   - search(run): the Search voice (3 s): every hidden trap, secret door or enemy within the character's line of sight − 1 (at least 1), that it sees, may be spotted.
 *   - the Disarm action of a known, adjacent trap (engine/object-actions.js): three outcomes, and the trap is gone in all of them.
 *   - avoidKeys(run, mover): the traps a creature keeps out of — the enemies know them all, the character and its allies only the
 *     ones found. They are avoided unless there is no other way (path-engine `preferAvoidKeys`).
 *
 * Every chance is `base + perAttr·mod(attr) − penalty·(difficulty − 1)`, between Rules.discovery.chanceMin and chanceMax.
 * Depends on: level-model, regions, hex-grid, rng, stats-engine, combat-engine, status-engine, progression, entity-model, event-log, rules-data.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  /** The trap on `cell` (the object data and the cell's own object), or null. */
  function trapAt(cell) {
    const data = G().Level.objectOf(cell);
    return data && data.trap ? { data, object: cell.object } : null;
  }

  /** Its name as the player sees it: a rune trap says its element ("Fire Rune Trap"). */
  function nameOf(trap) {
    const element = trap.object.element;
    return element ? element.charAt(0).toUpperCase() + element.slice(1) + ' ' + trap.data.name : trap.data.name;
  }

  function chance(base, perAttr, attrValue, difficulty) {
    const d = G().Rules.discovery;
    const raw = base + perAttr * G().Stats.mod(attrValue) - d.trapPenaltyPerDifficulty * ((difficulty || 1) - 1);
    return Math.min(d.chanceMax, Math.max(d.chanceMin, raw));
  }

  /** The chance that the character disarms the trap at `cell` (0–1). */
  function disarmChance(run, cell) {
    const d = G().Rules.discovery;
    return chance(d.disarmBase, d.disarmPerAgi, G().Stats.attr(run.character, 'agility'), cell.object.difficulty);
  }

  /** The trap on `cell` is gone: the cell is a plain one again. */
  function remove(cell) {
    delete cell.object;
    const terrain = G().TerrainData[cell.terrain];
    cell.walkable = terrain.passable;
    cell.blocksLoS = terrain.blocksLoS;
  }

  /** Where `cell` is on the level (cells do not carry their coordinates): `{ col, row }`, or null. */
  function placeOf(run, cell) {
    const key = Object.keys(run.level.cells).find((k) => run.level.cells[k] === cell);
    if (!key) return null;
    const [col, row] = key.split(',').map(Number);
    return { col, row };
  }

  /** The trap is now known to the character; the log names it. */
  function reveal(run, cell) {
    cell.object.hidden = false;
    if (cell.object.id === 'secret_door') { // design-doc §15: +25 XP
      G().Events.log(run, 'You find a secret door!', 'good');
      G().Events.say(run, placeOf(run, cell), 'secretDoor');
      G().RunEngine.secretOf(run, run.floor).doorFound = true; // found for the whole pass: a floor made again shows it, with no XP (design-doc §15)
      G().Journey.count(run, 'secrets');
      G().Progression.awardXp(run, G().Rules.xp.secretDoor);
      return;
    }
    G().Events.log(run, `You spot a ${nameOf(trapAt(cell))}.`, 'system');
    G().Journey.count(run, 'trapsFound');
  }

  /** What hidden thing is on `cell` for the character to find: 'trap', 'door' (a secret door), or null. */
  function hiddenThing(cell) {
    const o = cell && cell.object;
    if (!o || !o.hidden) return null;
    if (o.id === 'secret_door') return 'door';
    return G().ObjectData[o.id].trap ? 'trap' : null;
  }

  /**
   * The trap of `cell` goes off on `entity` (who stepped on it, or failed to disarm it). Returns true if it went off (it always does when
   * there is a trap). The trap is gone afterwards.
   */
  function fire(run, entity, cell) {
    const trap = trapAt(cell);
    if (!trap) return false;
    const { Stats, Rng, CombatEngine, StatusEngine, Events } = G();
    const t = trap.data.trap;
    const name = nameOf(trap);
    remove(cell);
    // The log: one event — who set it off, then the damage of the trap (its calc and result go to this event) and its status
    Events.event(run, `${entity === run.character ? 'You set' : entity.name + ' sets'} off a ${name}!`);
    Events.fx(run, { type: 'float', col: entity.col, row: entity.row, label: name, color: '#f87171' });
    if (!Stats.cannotReact(entity) && Rng.rand(run.rng) < Stats.dodge(entity)) {
      Events.result(run, `${entity.name} dodges the ${name.toLowerCase()} (dodge chance ${(Stats.dodge(entity) * 100).toFixed(1)}%)`, 'dodge');
      return true;
    }
    const element = t.elements ? t.elements.find((e) => e.type === trap.object.element) : null;
    const damageType = element ? element.type : t.damageType;
    if (t.damage) {
      const dice = { count: G().Regions.grade(run.floor), sides: t.damage.sides }; // the power grows in the number of dice (design-doc §15)
      const amount = Rng.rollDice(run.rng, dice);
      CombatEngine.applyDamage(run, entity, amount, damageType, {
        noDodge: true, inEvent: true, attackText: `The ${name} hits ${entity.name}`, rollText: `rolls ${amount} (${dice.count}d${dice.sides}) ${damageType}`,
        cause: 'a trap', floatDamage: true,
      });
    }
    const status = element ? element.status : t.status;
    if (status && entity.alive) StatusEngine.add(run, entity, status.id, { turns: status.turns, holder: t.holder });
    return true;
  }

  /** `entity` has just entered its cell: a trap there goes off. Returns true if one did. */
  function trigger(run, entity) {
    if (!entity.alive) return false;
    const cell = G().Level.getCell(run.level, entity.col, entity.row);
    return trapAt(cell) ? fire(run, entity, cell) : false;
  }

  /** Rolls the discovery of every hidden trap or secret door in `cells` with `chanceOf(kind, object)`. Returns how many were found. */
  function rollDiscovery(run, cells, chanceOf) {
    let found = 0;
    cells.forEach((p) => {
      const cell = G().Level.getCell(run.level, p.col, p.row);
      const kind = hiddenThing(cell);
      if (!kind) return;
      if (G().Rng.rand(run.rng) < chanceOf(kind, cell.object)) { reveal(run, cell); found += 1; }
    });
    return found;
  }

  /** The passive discovery, at each step of the character (design-doc §15): the hidden traps and secret door next to it. Returns how many it found. */
  function discoverAround(run) {
    const c = run.character;
    const d = G().Rules.discovery;
    const int = G().Stats.attr(c, 'intelligence');
    return rollDiscovery(run, G().HexGrid.neighbors(c.col, c.row), (kind, o) => (kind === 'door'
      ? chance(d.secretDoorPassiveBase, d.secretDoorPassivePerInt, int, 1)
      : chance(d.trapPassiveBase, d.trapPassivePerInt, int, o.difficulty)));
  }

  /** How far Search reaches: the character's line of sight − 1, at least 1; with no sight at all, 0 (Search cannot be used). */
  function searchRadius(run) {
    const los = G().Stats.los(run.character);
    return los <= 0 ? 0 : Math.max(1, los - 1);
  }

  /** SEARCH (the character's voice, 3 s): every hidden trap and hidden enemy within the search radius that the character sees. Returns how many it found (and logs it). */
  function search(run) {
    const { HexGrid, Rules, Stats, Events, TurnFlow, Queries, FogOfWar } = G();
    const c = run.character;
    if (run.turnEngine.phase !== 'character' || !Queries.canAfford(run, Rules.searchSeconds) || searchRadius(run) === 0) return { ok: false };
    TurnFlow.spendSeconds(run, Rules.searchSeconds);
    if (!c.alive) return { ok: true, found: 0 };
    const d = Rules.discovery;
    const int = Stats.attr(c, 'intelligence');
    const radius = searchRadius(run);
    const inReach = (col, row) => HexGrid.distance(c.col, c.row, col, row) <= radius && FogOfWar.hasLineOfSight(run.level, c.col, c.row, col, row, Stats.los(c));
    const cells = [];
    Object.keys(run.level.cells).forEach((k) => {
      const [col, row] = k.split(',').map(Number);
      if (inReach(col, row)) cells.push({ col, row }); // only what it sees
    });
    let found = rollDiscovery(run, cells, (kind, o) => chance(d.searchBase, d.searchPerInt, int, kind === 'door' ? 1 : o.difficulty));
    // the enemies lying hidden in reach too (no difficulty): found, they lose the status and behave like any other
    run.enemies.filter((e) => e.alive && G().Stealth.isHidden(e) && inReach(e.col, e.row)).forEach((e) => {
      if (G().Rng.rand(run.rng) >= chance(d.searchBase, d.searchPerInt, int, 1)) return;
      Events.log(run, `You spot a hidden ${e.name}!`, 'bad');
      G().Stealth.reveal(run, e, 'ends');
      found += 1;
    });
    G().Mode.updateAwareness(run);
    if (found === 0) Events.log(run, 'You search the area, but find nothing.', 'system');
    TurnFlow.endTurnIfSpent(run);
    return { ok: true, found };
  }

  /**
   * DISARM (object-actions): success → XP (× difficulty) and 1–2 ingredients; failure → half the time it goes off on the character, half
   * the time nothing happens. The trap is gone in every case.
   */
  function disarm(run, cell) {
    const { Rng, Rules, Events, Progression, EntityModel } = G();
    const trap = trapAt(cell);
    const name = nameOf(trap);
    const p = disarmChance(run, cell);
    const roll = Rng.rand(run.rng);
    const at = placeOf(run, cell);
    if (roll < p) {
      Events.say(run, at, 'disarmed');
      const difficulty = cell.object.difficulty || 1;
      remove(cell);
      const quantity = Rng.randInt(run.rng, 1, 2);
      const item = EntityModel.lookupItem(trap.data.trap.ingredient);
      EntityModel.addToInventory(run.character, item.id, quantity);
      Events.log(run, `You disarm the ${name} (${Math.round(p * 100)}%, rolled ${Math.round(roll * 100)}%) and keep ${quantity > 1 ? item.name + ' \u00D7' + quantity : item.name}.`, 'good');
      Progression.awardXp(run, Rules.xp.disarmTrap * difficulty);
      G().Journey.count(run, 'trapsDisarmed');
      return 'success';
    }
    Events.log(run, `You fail to disarm the ${name} (${Math.round(p * 100)}%, rolled ${Math.round(roll * 100)}%).`, 'bad');
    Events.say(run, at, 'disarmFailed');
    if (Rng.rand(run.rng) < Rules.discovery.disarmFailTriggerChance) { fire(run, run.character, cell); return 'triggered'; }
    remove(cell);
    Events.log(run, `The ${name} falls apart harmlessly.`, 'system');
    return 'broken';
  }

  /** The cells with a trap that `mover` keeps out of: all of them for an enemy (they set them), the known ones for the character's side. */
  function avoidKeys(run, mover) {
    const out = {};
    const knowsAll = mover !== run.character && !mover.ally;
    Object.keys(run.level.cells).forEach((k) => {
      const o = run.level.cells[k].object;
      if (o && G().ObjectData[o.id] && G().ObjectData[o.id].trap && (knowsAll || !o.hidden)) out[k] = true;
    });
    return out;
  }

  window.Game.Commands = Object.assign(window.Game.Commands || {}, { search });
  window.Game.Traps = { searchRadius, trigger, discoverAround, search, disarm, disarmChance, avoidKeys, nameOf: (cell) => nameOf(trapAt(cell)), isTrap: (cell) => !!trapAt(cell) };
})();
