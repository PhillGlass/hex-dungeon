/**
 * prison.js
 *
 * The PRISON (roadmap Fase 12): in each pass through a region one of its three floors of dungeon has it (`prisonFloor` in the record of the pass,
 * RunEngine.secretOf). Its DOOR is always seen and LOCKED; the PRISON'S KEY (a quest item) is carried by one enemy of that floor drawn when the floor
 * begins (never the boss nor its escort) and falls with its loot, however it dies. Unlock (2 s, out of a fight) takes the key away and opens the door
 * for the whole pass (`prisonOpened`); then Enter, as the merchant's door. Behind it a small map with the PRISONER: a creature of the floor's region
 * (never a boss), drawn the first time and kept (`prisonerTypeId`), so that a death does not change it. Free (a confirmation in the interface) makes
 * it the companion, at no cost (engine/companion.js; the one there was leaves); once freed it is gone for the pass (`prisonerTaken`).
 * The key survives the character's death (RunEngine.respawn keeps the quest items) and goes when the character goes down the stairs.
 *
 *   isPrisonFloor     whether floor `depth` is the prison's floor of its pass
 *   hasKey            whether the character has the key
 *   giveKey           when a floor begins: the key to one enemy of the prison's floor, unless the door is open or the character has the key
 *   unlock            the door at `cell` opens (the key is spent)
 *   makePrisonRoom    the map behind the door (engine/map-switch.js)
 *   freePrisoner      FREE_PRISONER command: the prisoner at `col,row` becomes the companion
 *   dropKey           the character leaves the floor: the key goes
 *
 * Depends on: run-engine (secretOf), level-generator, regions, rng, entity-model, companion, fog-of-war, hex-grid, level-model, event-log.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const KEY = 'prison_key';

  const record = (run, depth) => G().RunEngine.secretOf(run, depth === undefined ? run.floor : depth);
  const isPrisonFloor = (run, depth) => record(run, depth).prisonFloor === (depth === undefined ? run.floor : depth);
  const hasKey = (run) => G().EntityModel.owns(run.character, KEY);

  /**
   * A floor has begun (RunEngine.beginFloor): on the prison's floor, with its door still locked and the character without the key, one of its
   * enemies drawn by the run's generator carries the key (`carries`, dropped by engine/defeat.js). `spawns`: what the floor was peopled with, in the
   * same order as `run.enemies` (the boss and its escort are left out).
   */
  function giveKey(run, spawns) {
    if (!isPrisonFloor(run) || record(run).prisonOpened || hasKey(run)) return null;
    const { EnemiesData, Rng } = G();
    const able = run.enemies.filter((e, i) => !(spawns[i] && spawns[i].escort) && !(EnemiesData[e.typeId] || {}).boss);
    if (able.length === 0) return null;
    const holder = Rng.pick(run.rng, able);
    holder.carries = KEY;
    return holder;
  }

  /** The door at `cell` opens: the key is spent, the door stays open for the pass. */
  function unlock(run, cell) {
    const { EntityModel, Events } = G();
    const stack = run.character.inventory.find((s) => s.itemId === KEY);
    if (!stack || cell.object.used) return false;
    stack.quantity -= 1;
    if (stack.quantity <= 0) run.character.inventory = run.character.inventory.filter((s) => s !== stack);
    cell.object.used = true;
    record(run).prisonOpened = true;
    Events.log(run, `You unlock the prison door with the ${EntityModel.lookupItem(KEY).name}.`, 'good');
    return true;
  }

  /** The prisoner's creature: a creature of the floor's region (never a boss), drawn with `rng` the first time and kept with the pass. */
  function prisonerType(run, rng) {
    const rec = record(run);
    const { EnemiesData, Regions, Rng } = G();
    if (rec.prisonerTypeId && EnemiesData[rec.prisonerTypeId]) return rec.prisonerTypeId;
    const enemies = Regions.regionOf(run.floor).enemies || {};
    const pool = Object.keys(enemies).filter((id) => EnemiesData[id] && !EnemiesData[id].boss && enemies[id] > 0).map((id) => ({ id, weight: enemies[id] }));
    if (pool.length === 0) return null;
    rec.prisonerTypeId = Rng.weighted(rng, pool, (p) => p.weight).id;
    return rec.prisonerTypeId;
  }

  /** The prison behind `door` (its object carries the seed): its prisoner, unless it was freed in this pass; nobody hostile. */
  function makePrisonRoom(run, door) {
    const { LevelGenerator, Rng, FogOfWar } = G();
    const rng = Rng.create(door.seed);
    const typeId = record(run).prisonerTaken ? null : prisonerType(run, rng);
    const { level } = LevelGenerator.generatePrisonRoom(rng, run.level.theme, typeId);
    return { level, enemies: [], fog: FogOfWar.createFogOfWar(), loot: {}, cellEffects: {} };
  }

  /** FREE_PRISONER: the prisoner at `col,row` (next to the character, out of a fight) joins it as its companion; the cell is left empty. */
  function freePrisoner(run, col, row) {
    const { Level, HexGrid } = G();
    const cell = Level.getCell(run.level, col, row);
    if (run.status !== 'playing' || run.mode === 'combat' || run.turnEngine.phase !== 'character') return { ok: false };
    if (!cell || !cell.object || cell.object.id !== 'prisoner' || !G().EnemiesData[cell.object.typeId]) return { ok: false };
    if (HexGrid.distance(run.character.col, run.character.row, col, row) !== 1) return { ok: false };
    const typeId = cell.object.typeId;
    delete cell.object;
    record(run).prisonerTaken = true;
    G().Journey.count(run, 'prisoners'); // (once per pass: the prisoner does not come back)
    const companion = G().Companion.join(run, typeId);
    companion.col = col; companion.row = row; // (it stands where it was chained)
    return { ok: true, companion };
  }

  /** The character leaves the floor (the stairs): the key, if it has one, stays behind. */
  function dropKey(run) {
    if (!run.character.inventory.some((s) => s.itemId === KEY)) return false;
    run.character.inventory = run.character.inventory.filter((s) => s.itemId !== KEY);
    G().Events.log(run, `The ${G().EntityModel.lookupItem(KEY).name} is of no use any more: you leave it behind.`, 'system');
    return true;
  }

  window.Game.Prison = { KEY, isPrisonFloor, hasKey, giveKey, unlock, makePrisonRoom, freePrisoner, dropKey };
  window.Game.Commands = Object.assign(window.Game.Commands || {}, { freePrisoner });
})();
