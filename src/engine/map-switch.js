/**
 * map-switch.js
 *
 * The maps of a floor (design-doc §15): the main one and, on the floor of its group that has a secret door, the SECRET AREA; on the floor
 * that has the merchant's door, the MERCHANT'S ROOM. One map is ACTIVE — it is what `run.level`, `run.enemies`, `run.fog`, `run.loot` and `run.cellEffects` hold, and every engine works on it — and the
 * other waits in `run.parkedMaps`. Time does not stop there (design-doc §4): a parked map remembers when it was left (`parkedAt`, the
 * character's seconds) and, when it is active again, its enemies live the turns that went by at once (catchUp). Going through a
 * passage swaps them; the character's allies come along. `run.mapId`: 'main' | 'secret' | 'merchant' | 'prison' (engine/prison.js).
 *
 * A side map is made the first time it is entered, from the seed written on its door when the floor was made: what happens before
 * cannot change it. Never during a fight (the voices are off).
 *
 * Depends on: level-generator, fog-of-war, hex-grid, rng, enemy, stats-engine, mode-engine, event-log, level-model.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const MAP_KEYS = ['level', 'enemies', 'fog', 'loot', 'cellEffects']; // what belongs to one map

  function park(run) {
    const map = { parkedAt: run.stats.seconds };
    MAP_KEYS.forEach((k) => { map[k] = run[k]; });
    return map;
  }

  function load(run, map) {
    MAP_KEYS.forEach((k) => { run[k] = map[k]; });
    run.lastTargetId = null;
    catchUp(run, map.parkedAt);
  }

  /**
   * The enemies of the map just made active live the turns that went by while it waited (one per 6 s of the character's time since `since`;
   * none for a map just made, or parked before this was kept): every turn the end and the start of an idle turn (TurnFlow.idleTurn), as on
   * the active map outside combat. An enemy stops early once nothing on it can change any more (no status with a duration or over time, no
   * cooldown, full Mana). It can die there (a kill like any other).
   */
  function catchUp(run, since) {
    if (typeof since !== 'number') return;
    const { Rules, StatusEngine, StatusesData, Stats, TurnFlow } = G();
    const turns = Math.max(0, Math.floor(run.stats.seconds / Rules.turnSeconds) - Math.floor(since / Rules.turnSeconds));
    const settled = (e) => !e.statuses.some((s) => s.turns > 0 || (StatusesData[s.id] && (StatusesData[s.id].dot || StatusesData[s.id].hot)))
      && Object.keys(e.cooldowns || {}).length === 0 && (e.mana || 0) >= Stats.maxMana(e);
    run.enemies.slice().forEach((enemy) => {
      for (let i = 0; i < turns && enemy.alive && !settled(enemy); i++) {
        StatusEngine.endTurn(run, enemy);
        TurnFlow.idleTurn(run, enemy);
      }
    });
  }

  /**
   * The secret area behind `door` (its object carries the seed), with its enemies and its chest: full, or — if the chest of this group
   * of floors was already opened (in a life before) — open and empty.
   */
  function makeSecretArea(run, door) {
    const { LevelGenerator, Rng, Enemy, FogOfWar, LootEngine, HexGrid } = G();
    const rng = Rng.create(door.seed);
    const { level, spawns, chest } = LevelGenerator.generateSecretArea(rng, run.floor, run.level.theme);
    const loot = {};
    if (chest) {
      if (G().RunEngine.secretOf(run, run.floor).chestOpened) level.cells[HexGrid.key(chest.col, chest.row)].object.used = true;
      else loot[HexGrid.key(chest.col, chest.row)] = LootEngine.rollChest(rng, G().Regions.grade(run.floor));
    }
    const enemies = spawns.map((spawn) => {
      const enemy = Enemy.createEnemy(spawn.typeId);
      enemy.id = Rng.nextId(run, 'enemy');
      enemy.col = spawn.col;
      enemy.row = spawn.row;
      return enemy;
    });
    return { level, enemies, fog: FogOfWar.createFogOfWar(), loot, cellEffects: {} };
  }

  /**
   * The merchant's room behind `door` (design-doc §15): made from the seed of its door; nobody in it. The merchant's goods are those of this pass
   * through the region (ShopEngine.openStock: drawn the first time, kept with the hero), at the grade of the region.
   */
  function makeMerchantRoom(run, door) {
    const { LevelGenerator, Rng, FogOfWar, Regions, ShopEngine } = G();
    const { level } = LevelGenerator.generateMerchantRoom(Rng.create(door.seed), run.level.theme);
    G().RunEngine.secretOf(run, run.floor); // (the record of the pass exists)
    ShopEngine.openStock(run, Regions.visitOf(run.floor), 'merchant', Regions.grade(run.floor));
    return { level, enemies: [], fog: FogOfWar.createFogOfWar(), loot: {}, cellEffects: {} };
  }

  /** The free walkable cells of the active map nearest to `col,row` (itself first if free), as many as `count`. */
  function freeCellsNear(run, col, row, count) {
    const { HexGrid, Level } = G();
    const busy = new Set(run.enemies.filter((e) => e.alive).map((e) => HexGrid.key(e.col, e.row)));
    const out = [];
    const seen = { [HexGrid.key(col, row)]: true };
    const queue = [{ col, row }];
    while (queue.length > 0 && out.length < count) {
      const p = queue.shift();
      const cell = Level.getCell(run.level, p.col, p.row);
      if (cell && cell.walkable && !busy.has(HexGrid.key(p.col, p.row))) out.push(p);
      HexGrid.neighbors(p.col, p.row).forEach((n) => {
        const k = HexGrid.key(n.col, n.row);
        const c = Level.getCell(run.level, n.col, n.row);
        if (!seen[k] && c && c.walkable) { seen[k] = true; queue.push(n); }
      });
    }
    return out;
  }

  /** The character (on `spot`) and its allies (on the free cells nearest to it) arrive on the active map. */
  function arrive(run, spot) {
    const { FogOfWar, Stats, Mode } = G();
    const c = run.character;
    const cells = freeCellsNear(run, spot.col, spot.row, 1 + (run.allies || []).length);
    c.col = cells[0].col;
    c.row = cells[0].row;
    c.awareOfIds = {};
    (run.allies || []).forEach((ally, i) => {
      const p = cells[i + 1] || cells[0];
      ally.col = p.col;
      ally.row = p.row;
    });
    FogOfWar.updateVisibility(run.fog, c.col, c.row, run.level, Stats.los(c));
    Mode.updateAwareness(run);
  }

  /** The side maps (design-doc §15): the door that leads into each from the main map, the passage that leads back, and how it is made. */
  const SIDE_MAPS = {
    secret: { door: 'secret_door', passage: 'return_passage', make: makeSecretArea, enterText: 'You slip through the secret door.', backText: 'You come back through the secret door.' },
    merchant: { door: 'merchant_door', passage: 'shop_passage', make: makeMerchantRoom, enterText: 'You step into the merchant\u2019s room.', backText: 'You step back onto the floor.' },
    prison: { door: 'prison_door', passage: 'prison_passage', make: (run, door) => G().Prison.makePrisonRoom(run, door), enterText: 'You step into the prison.', backText: 'You step back onto the floor.' },
  };
  const mapOfDoor = (objectId) => Object.keys(SIDE_MAPS).find((id) => SIDE_MAPS[id].door === objectId) || null;

  /** ENTER, on the door at `door` (a cell of the main map): the map behind it becomes the active one; the main map waits, so does any other side map. */
  function enter(run, door) {
    const mapId = mapOfDoor(door.object.id);
    if (!mapId || run.mapId !== 'main') return;
    run.parkedMaps = run.parkedMaps || {};
    const side = run.parkedMaps[mapId] || SIDE_MAPS[mapId].make(run, door.object);
    delete run.parkedMaps[mapId];
    run.parkedMaps.main = park(run);
    load(run, side);
    run.mapId = mapId;
    G().Events.log(run, SIDE_MAPS[mapId].enterText, 'system');
    arrive(run, run.level.entrance);
  }

  /** GO BACK, on the passage of a side map: the main map is active again; the character comes out next to the door of that map. */
  function goBack(run) {
    const { HexGrid } = G();
    const from = SIDE_MAPS[run.mapId];
    if (!from) return;
    run.parkedMaps[run.mapId] = park(run);
    load(run, run.parkedMaps.main);
    delete run.parkedMaps.main;
    run.mapId = 'main';
    const doorKey = Object.keys(run.level.cells).find((k) => run.level.cells[k].object && run.level.cells[k].object.id === from.door);
    const [col, row] = doorKey.split(',').map(Number);
    const out = HexGrid.neighbors(col, row).find((n) => { const c = G().Level.getCell(run.level, n.col, n.row); return c && c.walkable; });
    G().Events.log(run, from.backText, 'system');
    arrive(run, out);
  }

  /** Whether `level` is a side map (it has a way back instead of an entrance, and no stairs). */
  const isSideMap = (level) => !!level && Object.keys(SIDE_MAPS).includes(level.kind);

  window.Game.MapSwitch = { enter, goBack, isSideMap, freeCellsNear, MAP_KEYS, SIDE_MAPS };
})();
