/**
 * level-generator.js
 *
 * Builds one floor of the dungeon (design-doc §2 "Generazione procedurale",
 * algorithm in roadmap-specs B.9) from a seeded RNG: a fixed-width grid of hex
 * cells with the entrance at the bottom, the stairs at the top, a guaranteed
 * walkable path between them, wall bands that split the floor into rooms,
 * ragged side columns, clusters of terrain (rubble, water, fog, thickets,
 * pillars, chasms), Fountains of Life, adventurer remains and the enemy
 * population. The floor number decides the REGION (level/regions.js): its creatures, its grade T (traps, gold, loot) and its THEME
 * (data/themes-data.js), which decides which terrains are drawn and how often.
 *
 * Rows: row 0 is one closing wall row under the entrance (nothing above the
 * exit); the entrance is on row 1 and the exit on the last row. The stairs are
 * always in the middle column and the rest of their row is wall.
 *
 * Also hides the traps and the secret door, and makes a secret area (design-doc §15). Does NOT know bosses. Which terrains exist comes from
 * data/terrain-data.js, how often each is drawn from the theme. Does NOT touch the
 * run: it returns plain data and the caller (main.js) places it.
 * Randomness only through the Rng passed in (engine-spec §8).
 * Depends on: data/rules-data.js, data/enemies-data.js, data/terrain-data.js,
 * data/themes-data.js, data/regions-data.js, data/objects-data.js, engine/rng.js, engine/hex-grid.js,
 * level/level-model.js, level/regions.js, engine/loot-engine.js (rollRemainsItems).
 */

window.Game = window.Game || {};

(function () {
  const ENTRY_BUFFER_ROWS = 1; // the wall row under the entrance (bottom of the map, under the HUD overlays)

  function neighborsInside(hex, col, row, width) {
    return hex.neighbors(col, row).filter((n) => n.col >= 0 && n.col < width);
  }

  /**
   * The guaranteed path from the entrance to the exit, as a list of cells.
   * Mostly climbs one row at a time, sometimes steps sideways; in the last
   * rows it steers by hex distance to the stairs so it always ends exactly on them.
   * It never steps sideways on `bandRows` (that would open the wall band wide).
   */
  function carvePath(rng, entrance, exit, width, bandRows) {
    const hex = window.Game.HexGrid;
    const Rng = window.Game.Rng;
    const g = window.Game.Rules.generation;
    const path = [{ col: entrance.col, row: entrance.row }];
    const used = { [hex.key(entrance.col, entrance.row)]: true };
    let cur = path[0];
    while (cur.row < exit.row) {
      const rowsLeft = exit.row - cur.row;
      const homing = rowsLeft <= g.pathHomingRows;
      let next = null;
      if (!homing && cur.row > entrance.row && bandRows.indexOf(cur.row) === -1 && Rng.chance(rng, g.pathLateralChance)) {
        const sideways = neighborsInside(hex, cur.col, cur.row, width)
          .filter((n) => n.row === cur.row && !used[hex.key(n.col, n.row)]);
        if (sideways.length > 0) next = Rng.pick(rng, sideways);
      }
      if (!next) {
        const up = neighborsInside(hex, cur.col, cur.row, width).filter((n) => n.row === cur.row + 1);
        if (homing) {
          const best = Math.min(...up.map((n) => hex.distance(n.col, n.row, exit.col, exit.row)));
          next = Rng.pick(rng, up.filter((n) => hex.distance(n.col, n.row, exit.col, exit.row) === best));
        } else {
          next = Rng.pick(rng, up);
        }
      }
      path.push({ col: next.col, row: next.row });
      used[hex.key(next.col, next.row)] = true;
      cur = next;
    }
    return path;
  }

  /** Cells reachable from the entrance by walking, as an object { "col,row": true } (flood fill, no turn budget). */
  function reachableFromEntrance(level) {
    const hex = window.Game.HexGrid;
    const start = hex.key(level.entrance.col, level.entrance.row);
    const visited = { [start]: true };
    const queue = [level.entrance];
    for (let i = 0; i < queue.length; i++) {
      hex.neighbors(queue[i].col, queue[i].row).forEach((n) => {
        const k = hex.key(n.col, n.row);
        if (visited[k]) return;
        const cell = window.Game.Level.getCell(level, n.col, n.row);
        if (!cell || !cell.walkable) return;
        visited[k] = true;
        queue.push(n);
      });
    }
    return visited;
  }

  /**
   * One floor. `depth` is the floor number (1-based): it decides the region (level/regions.js) and so the theme, unless `themeId` gives
   * another one. Returns plain data:
   *   { width, height, entrance, exit, cells, bands: [row, …], theme, region }
   * `height` counts every row including the closing wall row; the playable rows are `40 + random(0..10)`, the same on every floor
   * (design-doc §2). `bands` are the rows of the wall bands that divide the floor into rooms.
   */
  function generateFloor(rng, depth, themeId, withSecretDoor, withMerchantDoor, withPrisonDoor) {
    const hex = window.Game.HexGrid;
    const Rng = window.Game.Rng;
    const g = window.Game.Rules.generation;
    const region = window.Game.Regions.regionOf(depth);
    const theme = window.Game.ThemesData[themeId || region.theme];
    if (!theme) throw new Error('Unknown theme: ' + (themeId || region.theme));
    const width = g.levelWidth;
    const playableRows = g.heightBase + Rng.randInt(rng, 0, g.heightRandom);
    const height = ENTRY_BUFFER_ROWS + playableRows;
    const stairsCol = Math.floor(width / 2);
    const entrance = { col: stairsCol, row: ENTRY_BUFFER_ROWS };
    const exit = { col: stairsCol, row: height - 1 };

    const cells = {};
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) cells[hex.key(col, row)] = window.Game.Level.makeCell(row >= ENTRY_BUFFER_ROWS ? 'floor' : 'wall');
    }
    const wall = (col, row) => { cells[hex.key(col, row)] = window.Game.Level.makeCell('wall'); };

    // 1. Rows of the wall bands, one every 7–10 rows (decided first: the path must not open them sideways).
    const bands = [];
    let local = Rng.randInt(rng, g.bandFirstRow.min, g.bandFirstRow.max); // row counted from the entrance row
    while (local < playableRows - g.bandEndMargin) {
      bands.push(entrance.row + local);
      local += Rng.randInt(rng, g.bandStep.min, g.bandStep.max);
    }

    // 2. Guaranteed path, then the bands: all cells except the path are wall, sometimes with one extra gap.
    const path = carvePath(rng, entrance, exit, width, bands);
    const onPath = {};
    path.forEach((p) => { onPath[hex.key(p.col, p.row)] = true; });
    bands.forEach((row) => {
      for (let col = 0; col < width; col++) if (!onPath[hex.key(col, row)]) wall(col, row);
      if (Rng.chance(rng, g.bandGapChance)) cells[hex.key(Rng.randInt(rng, 0, width - 1), row)] = window.Game.Level.makeCell('floor');
    });

    // 3. Ragged side columns on the rows between bands.
    for (let row = entrance.row + 1; row < exit.row; row++) {
      if (bands.indexOf(row) !== -1) continue;
      [0, width - 1].forEach((col) => {
        if (!onPath[hex.key(col, row)] && Rng.chance(rng, g.edgeWallChance)) wall(col, row);
      });
    }

    // Stairs: the middle cell of the entrance row and of the exit row; every other cell of those rows is wall.
    [entrance.row, exit.row].forEach((row) => {
      for (let col = 0; col < width; col++) if (col !== stairsCol) wall(col, row);
    });

    const level = { width, height, entrance, exit, cells, bands, theme: theme.id, region: region.id };

    // 4. Terrain clusters in every room, never on the stairs rows' neighbours and never across the guaranteed path.
    const protectedKeys = {};
    [entrance, exit].forEach((p) => {
      protectedKeys[hex.key(p.col, p.row)] = true;
      hex.neighbors(p.col, p.row).forEach((n) => { protectedKeys[hex.key(n.col, n.row)] = true; });
    });
    placeTerrain(level, rng, theme, onPath, protectedKeys);
    // 5. Fountains of Life, then adventurer remains (both on cells that stay reachable).
    placeFountains(level, rng, onPath, protectedKeys);
    placeRemains(level, rng, protectedKeys);
    placeCrate(level, rng, protectedKeys);
    // 6. Hidden traps (design-doc §15): on any walkable cell, about half of them on the guaranteed path.
    placeTraps(level, rng, depth, onPath, protectedKeys);
    // 7. The secret door, on the one floor of the group that has it (RunEngine decides which); then the merchant's door (design-doc §15),
    // never hidden, on the floor that has it (it may be the same one: another wall).
    if (withSecretDoor) placeDoor(level, rng, bands, 'secret_door', true);
    if (withMerchantDoor) placeDoor(level, rng, bands, 'merchant_door', false);
    if (withPrisonDoor) placeDoor(level, rng, bands, 'prison_door', false); // the prison (roadmap Fase 12), on the floor of the group that has it
    return level;
  }

  /**
   * Puts a DOOR to a map of its own (design-doc §15, roadmap-specs B.9 step 11) — the secret door (`hidden`) or the merchant's — in a wall
   * next to a cell reachable from the entrance: on a side column if it can, in the rows from `doorRowsFromEntrance` after the entrance to
   * `doorRowsFromExit` before the exit, never in a wall band nor on a wall that already has an object; else on any such wall. It carries the
   * seed of the map behind it (made at the first visit, engine/map-switch.js).
   */
  function placeDoor(level, rng, bands, objectId, hidden) {
    const { HexGrid: hex, Rng, Level } = window.Game;
    const a = window.Game.Rules.generation.secretArea;
    const reachable = reachableFromEntrance(level);
    const candidates = (sideOnly) => {
      const out = [];
      for (let row = level.entrance.row + a.doorRowsFromEntrance; row <= level.exit.row - a.doorRowsFromExit; row++) {
        if (bands.indexOf(row) !== -1) continue;
        for (let col = 0; col < level.width; col++) {
          if (sideOnly && col !== 0 && col !== level.width - 1) continue;
          const cell = level.cells[hex.key(col, row)];
          if (!cell || cell.terrain !== 'wall' || cell.object) continue;
          if (hex.neighbors(col, row).some((n) => reachable[hex.key(n.col, n.row)])) out.push({ col, row });
        }
      }
      return out;
    };
    const pool = candidates(true).length > 0 ? candidates(true) : candidates(false);
    if (pool.length === 0) return;
    const spot = Rng.pick(rng, pool);
    const cell = level.cells[hex.key(spot.col, spot.row)];
    Level.setObject(cell, objectId);
    if (hidden) cell.object.hidden = true;
    cell.object.seed = Rng.randInt(rng, 1, 2147483646);
  }

  /**
   * The MINI TOWN of a region (design-doc §2 «Mini town»): a small floor of its own, 5 wide, with the theme of the region; plain floor and a few
   * walls, no terrain, no traps, no remains, nobody hostile; no fog (`noFog`: it is seen whole). The entrance and the stairs in the middle of
   * their rows, as on every floor; between them `town.rows` free rows. Its people — the shops, the stash, a fountain (`town.people`, objects of
   * data/objects-data.js) — stand on the floor away from the stairs (`town.rowsFromStairs`), never next to each other, each next to a free cell;
   * every walkable cell stays reachable. Returns the level (`kind: 'town'`).
   */
  function generateTown(rng, depth) {
    const { HexGrid: hex, Rng, Level } = window.Game;
    const g = window.Game.Rules.generation;
    const t = g.town;
    const region = window.Game.Regions.regionOf(depth);
    const width = g.levelWidth;
    const mid = Math.floor(width / 2);
    const entrance = { col: mid, row: ENTRY_BUFFER_ROWS };
    const exit = { col: mid, row: ENTRY_BUFFER_ROWS + 1 + Rng.randInt(rng, t.rows.min, t.rows.max) };
    const height = exit.row + 1;
    const cells = {};
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const stairsRow = row === entrance.row || row === exit.row;
        cells[hex.key(col, row)] = Level.makeCell(row < entrance.row || (stairsRow && col !== mid) ? 'wall' : 'floor');
      }
    }
    const level = { kind: 'town', noFog: true, width, height, entrance, exit, cells, bands: [], theme: region.theme, region: region.id };
    const near = (p, col, row) => hex.distance(p.col, p.row, col, row) <= 1;
    const allReachable = () => {
      const reach = reachableFromEntrance(level);
      return Object.keys(cells).every((k) => !cells[k].walkable || reach[k]);
    };
    const inner = () => Object.keys(cells).filter((k) => {
      const [col, row] = k.split(',').map(Number);
      return cells[k].terrain === 'floor' && !cells[k].object && row > entrance.row && row < exit.row && !near(entrance, col, row) && !near(exit, col, row);
    });
    // a few walls (never cutting anything off)
    const walls = Rng.randInt(rng, t.walls.min, t.walls.max);
    for (let i = 0, spots = Rng.shuffle(rng, inner()); i < spots.length && i < walls; i++) {
      cells[spots[i]] = Level.makeCell('wall');
      if (!allReachable()) cells[spots[i]] = Level.makeCell('floor');
    }
    // its people, spread out
    const placed = [];
    t.people.forEach((objectId) => {
      const spots = Rng.shuffle(rng, inner().filter((k) => {
        const [col, row] = k.split(',').map(Number);
        return row >= entrance.row + t.rowsFromStairs && row <= exit.row - t.rowsFromStairs && !placed.some((p) => near(p, col, row));
      }));
      for (let i = 0; i < spots.length; i++) {
        const [col, row] = spots[i].split(',').map(Number);
        Level.setObject(cells[spots[i]], objectId);
        if (allReachable() && hex.neighbors(col, row).some((n) => { const c = cells[hex.key(n.col, n.row)]; return c && c.walkable; })) { placed.push({ col, row }); return; }
        cells[spots[i]] = Level.makeCell('floor');
      }
      throw new Error('No room in the town for ' + objectId);
    });
    return level;
  }

  /**
   * The MERCHANT'S ROOM (design-doc §15 «Stanza del mercante»): a small map of its own, 5 wide, with the floor's theme; under the wall row hidden
   * by the HUD a row of wall with its WAY OUT in the middle, the character arriving above it (as in a secret area); side columns turning to
   * wall here and there; a fountain with its chance; nobody, no chest; the MERCHANT (an object, data/objects-data.js) in its last rows, next to
   * a walkable cell. Every walkable cell stays reachable. Returns `{ level, merchant }` (its cell).
   */
  function generateMerchantRoom(rng, themeId) {
    const g = window.Game.Rules.generation.merchantRoom;
    const r = smallRoom(rng, themeId, { kind: 'merchant', passage: 'shop_passage', person: 'merchant', lastRows: g.merchantLastRows, height: g.height, sideWallChance: g.sideWallChance, fountainChance: g.fountainChance });
    return { level: r.level, merchant: r.person };
  }

  /**
   * The PRISON (roadmap Fase 12): a room made as the merchant's, its way out the prison's, no fountain; the PRISONER (an object `prisoner` with the
   * `typeId` of its creature) in its last rows, unless `typeId` is null (it was freed). Returns `{ level, prisoner }` (its cell, or null).
   */
  function generatePrisonRoom(rng, themeId, typeId) {
    const g = window.Game.Rules.generation.prisonRoom;
    const r = smallRoom(rng, themeId, { kind: 'prison', passage: 'prison_passage', person: typeId ? 'prisoner' : null, lastRows: g.prisonerLastRows, height: g.height, sideWallChance: g.sideWallChance, fountainChance: 0 });
    if (r.person) r.level.cells[window.Game.HexGrid.key(r.person.col, r.person.row)].object.typeId = typeId;
    return { level: r.level, prisoner: r.person };
  }

  /** A small room of its own behind a door (the merchant's, the prison): see generateMerchantRoom. `o`: kind, passage, person (an object id, or null), lastRows, height, sideWallChance, fountainChance. */
  function smallRoom(rng, themeId, o) {
    const { HexGrid: hex, Rng, Level } = window.Game;
    const g = window.Game.Rules.generation;
    const m = { height: o.height, sideWallChance: o.sideWallChance, fountainChance: o.fountainChance, merchantLastRows: o.lastRows };
    const width = g.levelWidth;
    const passageRow = ENTRY_BUFFER_ROWS;
    const height = passageRow + 1 + Rng.randInt(rng, m.height.min, m.height.max) + 1; // (the closing wall row last)
    const mid = Math.floor(width / 2);
    const cells = {};
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) cells[hex.key(col, row)] = Level.makeCell(row <= passageRow || row === height - 1 ? 'wall' : 'floor');
    }
    const level = { kind: o.kind, width, height, cells, theme: themeId, entrance: { col: mid, row: passageRow + 1 }, exit: null };
    Level.setObject(cells[hex.key(mid, passageRow)], o.passage);
    const allReachable = () => {
      const reach = reachableFromEntrance(level);
      return Object.keys(cells).every((k) => !cells[k].walkable || reach[k]);
    };
    for (let row = level.entrance.row + 1; row < height - 1; row++) {
      [0, width - 1].forEach((col) => {
        if (!Rng.chance(rng, m.sideWallChance)) return;
        const key = hex.key(col, row);
        cells[key] = Level.makeCell('wall');
        if (!allReachable()) cells[key] = Level.makeCell('floor');
      });
    }
    const freeFloor = (fromRow) => Object.keys(cells).filter((k) => {
      const [, row] = k.split(',').map(Number);
      return row >= fromRow && cells[k].terrain === 'floor' && !cells[k].object && k !== hex.key(mid, level.entrance.row);
    });
    // the merchant first, in the last rows (the middle columns first: he faces whoever comes in)
    const spots = freeFloor(height - 1 - m.merchantLastRows);
    Rng.shuffle(rng, spots);
    spots.sort((a, b) => Math.abs(Number(a.split(',')[0]) - mid) - Math.abs(Number(b.split(',')[0]) - mid));
    let merchant = null;
    for (let i = 0; i < spots.length && !merchant && o.person; i++) {
      Level.setObject(cells[spots[i]], o.person);
      const [col, row] = spots[i].split(',').map(Number);
      if (allReachable() && hex.neighbors(col, row).some((n) => { const c = cells[hex.key(n.col, n.row)]; return c && c.walkable; })) merchant = { col, row };
      else cells[spots[i]] = Level.makeCell('floor');
    }
    if (m.fountainChance > 0 && Rng.chance(rng, m.fountainChance)) {
      const places = freeFloor(level.entrance.row + 1);
      Rng.shuffle(rng, places);
      for (let i = 0; i < places.length; i++) {
        Level.setObject(cells[places[i]], 'fountain');
        if (allReachable()) break;
        cells[places[i]] = Level.makeCell('floor');
      }
    }
    return { level, person: merchant };
  }

  /** The creatures of the region of floor `depth` (design-doc §9: the region decides them), each with its weight: [{ id, weight }]. */
  function enemyPool(depth) {
    const enemies = window.Game.Regions.regionOf(depth).enemies || {};
    return Object.keys(enemies).filter((id) => window.Game.EnemiesData[id] && enemies[id] > 0).map((id) => ({ id, weight: enemies[id] }));
  }

  /**
   * A SECRET AREA (design-doc §15, roadmap-specs B.9): a map of its own, 5 wide, with the floor's theme. Nobody (a chance in three), or one encounter
   * of the floor's region of at most 1 (a solitary) or 2 creatures (level/encounter-builder.js: a shaman never alone); 9–12 rows, plus
   * `rowsPerEnemy` for each. Under the wall row hidden by the HUD, a row of wall with the RETURN PASSAGE in the middle (where the main
   * floor has its entrance, so it can be seen and touched); the character arrives on the cell above it.
   * From the second row the side columns turn to wall here and there, and 1–3 obstacles stand inside; a fountain with its chance. Every
   * walkable cell stays reachable; a CHEST in the last rows. Returns `{ level, spawns, chest }` (`spawns`: [{ typeId, col, row }], at least 4
   * rows from the arrival; `chest`: its cell, or null).
   */
  function generateSecretArea(rng, depth, themeId) {
    const { HexGrid: hex, Rng, Level } = window.Game;
    const g = window.Game.Rules.generation;
    const a = g.secretArea;
    const width = g.levelWidth;
    // its creatures: nobody, or one encounter of the region of at most 1–2 (design-doc §15): composed first, the area is sized for it
    const cap = Rng.randInt(rng, a.enemies.min, a.enemies.max);
    const encounter = cap > 0 ? window.Game.EncounterBuilder.compose(rng, enemyPool(depth), cap === 1 ? 'solitary' : 'group', { maxSize: cap, campMax: g.encounters.campMax }) : [];
    const passageRow = ENTRY_BUFFER_ROWS;
    const height = passageRow + 1 + Rng.randInt(rng, g.secretAreaHeight.min, g.secretAreaHeight.max) + a.rowsPerEnemy * encounter.length;
    const mid = Math.floor(width / 2);
    const cells = {};
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const closed = row <= passageRow || row === height - 1;
        cells[hex.key(col, row)] = Level.makeCell(closed ? 'wall' : 'floor');
      }
    }
    const level = { kind: 'secret', width, height, cells, theme: themeId, entrance: { col: mid, row: passageRow + 1 }, exit: null };
    Level.setObject(cells[hex.key(mid, passageRow)], 'return_passage');
    const allReachable = () => {
      const reach = reachableFromEntrance(level);
      return Object.keys(cells).every((k) => !cells[k].walkable || reach[k]);
    };
    for (let row = level.entrance.row + 1; row < height - 1; row++) {
      [0, width - 1].forEach((col) => {
        if (!Rng.chance(rng, a.sideWallChance)) return;
        const key = hex.key(col, row);
        cells[key] = Level.makeCell('wall');
        if (!allReachable()) cells[key] = Level.makeCell('floor');
      });
    }
    const obstacles = Rng.randInt(rng, a.obstacles.min, a.obstacles.max);
    for (let i = 0; i < obstacles; i++) {
      const col = Rng.randInt(rng, 1, width - 2);
      const row = Rng.randInt(rng, level.entrance.row + 2, height - 3);
      const key = hex.key(col, row);
      cells[key] = Level.makeCell(Rng.pick(rng, ['pillar', 'rubble', 'thicket']));
      if (!allReachable()) cells[key] = Level.makeCell('floor');
    }
    const freeFloor = (fromRow) => Object.keys(cells).filter((k) => {
      const [, row] = k.split(',').map(Number);
      return row >= fromRow && cells[k].terrain === 'floor' && !cells[k].object && k !== hex.key(mid, level.entrance.row);
    });
    if (Rng.chance(rng, g.secretAreaFountainChance)) {
      const spots = freeFloor(level.entrance.row + 1);
      Rng.shuffle(rng, spots);
      for (let i = 0; i < spots.length; i++) {
        Level.setObject(cells[spots[i]], 'fountain');
        if (allReachable()) break;
        cells[spots[i]] = Level.makeCell('floor');
      }
    }
    // the chest, in the last rows (it must not cut anything off either)
    const chestSpots = freeFloor(height - 1 - g.chest.lastRows);
    Rng.shuffle(rng, chestSpots);
    let chest = null;
    for (let i = 0; i < chestSpots.length && !chest; i++) {
      Level.setObject(cells[chestSpots[i]], 'chest');
      if (allReachable() && hex.neighbors(...chestSpots[i].split(',').map(Number)).some((n) => { const c = cells[hex.key(n.col, n.row)]; return c && c.walkable; })) {
        const [col, row] = chestSpots[i].split(',').map(Number);
        chest = { col, row };
      } else cells[chestSpots[i]] = Level.makeCell('floor');
    }
    const spawns = [];
    const places = freeFloor(level.entrance.row + 4);
    Rng.shuffle(rng, places);
    for (let i = 0; i < encounter.length && i < places.length; i++) {
      const [col, row] = places[i].split(',').map(Number);
      spawns.push({ typeId: encounter[i], col, row });
    }
    return { level, spawns, chest };
  }

  /**
   * Hides `1 + randInt(0,1)` traps, one more from the 2nd floor of a region (roadmap-specs B.9): a share on the guaranteed path, the rest anywhere, on walkable cells
   * without an object (any terrain, adventurer remains too), never on a protected cell, in the rows from `firstRow` after the entrance to
   * `rowsFromEnd` before the exit. Each one: a type drawn among the traps of data/objects-data.js, a difficulty `T + randInt(0,1)` (the grade of the region), and
   * for a rune trap its element.
   */
  function placeTraps(level, rng, depth, onPath, protectedKeys) {
    const { HexGrid: hex, Rng, Level, ObjectData } = window.Game;
    const t = window.Game.Rules.generation.traps;
    const types = Object.keys(ObjectData).filter((id) => ObjectData[id].trap);
    const count = t.base + Rng.randInt(rng, 0, t.random) + (window.Game.Regions.positionIn(depth) >= t.extraFromPosition ? 1 : 0);
    const onPathCells = [];
    const otherCells = [];
    for (let row = level.entrance.row + t.firstRow; row <= level.exit.row - t.rowsFromEnd; row++) {
      for (let col = 0; col < level.width; col++) {
        const key = hex.key(col, row);
        const cell = level.cells[key];
        if (!cell || !cell.walkable || cell.object || protectedKeys[key]) continue;
        (onPath[key] ? onPathCells : otherCells).push(key);
      }
    }
    Rng.shuffle(rng, onPathCells);
    Rng.shuffle(rng, otherCells);
    for (let i = 0; i < count; i++) {
      const fromPath = Rng.chance(rng, t.onPathShare) ? onPathCells : otherCells;
      const key = (fromPath.length > 0 ? fromPath : (fromPath === onPathCells ? otherCells : onPathCells)).pop();
      if (!key) break;
      const cell = level.cells[key];
      const id = Rng.pick(rng, types);
      Level.setObject(cell, id);
      cell.object.hidden = true;
      cell.object.difficulty = window.Game.Regions.grade(depth) + Rng.randInt(rng, 0, t.difficultyRandom);
      const elements = ObjectData[id].trap.elements;
      if (elements) cell.object.element = Rng.pick(rng, elements).type;
    }
  }

  /**
   * Scatters clusters of terrain (weights from the theme): per room `random(1..3)` clusters (+1 in a long room), each of one terrain drawn by
   * weight, growing from a random cell over its neighbours. A cluster only takes plain floor cells of its own room,
   * never a protected cell, and an impassable one never takes a cell of the guaranteed path (so the path stays open).
   */
  function placeTerrain(level, rng, theme, onPath, protectedKeys) {
    const hex = window.Game.HexGrid;
    const Rng = window.Game.Rng;
    const g = window.Game.Rules.generation;
    const weightOf = (t) => theme.terrainWeights[t.id] || 0;
    const kinds = Object.keys(window.Game.TerrainData).map((id) => window.Game.TerrainData[id]).filter((t) => weightOf(t) > 0);
    if (kinds.length === 0) return;
    roomsOf(level).forEach(([firstRow, lastRow]) => {
      const clusters = Rng.randInt(rng, g.clustersPerRoom.min, g.clustersPerRoom.max) + (lastRow - firstRow + 1 > g.bigRoomRows ? 1 : 0);
      for (let c = 0; c < clusters; c++) {
        const kind = Rng.weighted(rng, kinds, weightOf);
        const sizes = kind.passable ? g.clusterSize.passable : g.clusterSize.impassable;
        const usable = (col, row) => {
          if (col < 0 || col >= level.width || row < firstRow || row > lastRow) return false;
          const k = hex.key(col, row);
          if (protectedKeys[k] || level.cells[k].terrain !== 'floor') return false;
          return kind.passable || !onPath[k];
        };
        let start = null;
        for (let i = 0; i < g.clusterStartTries && !start; i++) {
          const col = Rng.randInt(rng, 0, level.width - 1);
          const row = Rng.randInt(rng, firstRow, lastRow);
          if (usable(col, row)) start = { col, row };
        }
        if (!start) continue;
        const cluster = [start];
        const taken = { [hex.key(start.col, start.row)]: true };
        const size = Rng.randInt(rng, sizes.min, sizes.max);
        while (cluster.length < size) {
          const options = [];
          cluster.forEach((p) => hex.neighbors(p.col, p.row).forEach((n) => {
            if (!taken[hex.key(n.col, n.row)] && usable(n.col, n.row)) options.push(n);
          }));
          if (options.length === 0) break;
          const next = Rng.pick(rng, options);
          taken[hex.key(next.col, next.row)] = true;
          cluster.push(next);
        }
        cluster.forEach((p) => { level.cells[hex.key(p.col, p.row)] = window.Game.Level.makeCell(kind.id); });
      }
    });
  }

  /**
   * True if every object standing on the floor of the level (a fountain, a supply crate; not a door, which is in a wall) has at least one walkable
   * neighbour reachable from the entrance, and the exit is reachable.
   */
  function objectsAccessible(level) {
    const hex = window.Game.HexGrid;
    const reach = reachableFromEntrance(level);
    if (!reach[hex.key(level.exit.col, level.exit.row)]) return false;
    return Object.keys(level.cells).every((k) => {
      const cell = level.cells[k];
      if (!cell.object || (window.Game.ObjectData[cell.object.id] || {}).onWall) return true;
      const [col, row] = k.split(',').map(Number);
      return hex.neighbors(col, row).some((n) => reach[hex.key(n.col, n.row)]);
    });
  }

  /**
   * Fountains of Life: `clamp(round(h/28 + random(0..0.8)), 1, 3)`, each in its own slice of the rows between 25% and
   * 75% of the height, on plain floor, never on the guaranteed path nor on a protected cell, and only where the
   * fountain (which cannot be walked on) still leaves every fountain reachable from a neighbouring cell and the exit
   * reachable (design-doc §8). A slice with no valid cell gets no fountain.
   */
  function placeFountains(level, rng, onPath, protectedKeys) {
    const hex = window.Game.HexGrid;
    const Rng = window.Game.Rng;
    const g = window.Game.Rules.generation;
    const playable = level.height - 1;
    const count = Math.max(1, Math.min(3, Math.round(playable / g.fountainDivisor + Rng.rand(rng) * 0.8)));
    const first = level.entrance.row + Math.round(g.fountainRange.min * playable);
    const last = level.entrance.row + Math.round(g.fountainRange.max * playable);
    const slice = (last - first + 1) / count;
    for (let k = 0; k < count; k++) {
      const rowFrom = first + Math.floor(k * slice);
      const rowTo = first + Math.floor((k + 1) * slice) - 1;
      const candidates = [];
      for (let row = rowFrom; row <= rowTo; row++) {
        for (let col = 0; col < level.width; col++) {
          const key = hex.key(col, row);
          const cell = level.cells[key];
          if (cell && cell.terrain === 'floor' && cell.walkable && !cell.object && !onPath[key] && !protectedKeys[key]) candidates.push(key);
        }
      }
      Rng.shuffle(rng, candidates);
      for (let i = 0; i < candidates.length; i++) {
        const cell = level.cells[candidates[i]];
        window.Game.Level.setObject(cell, 'fountain');
        if (objectsAccessible(level)) break;
        level.cells[candidates[i]] = window.Game.Level.makeCell('floor'); // would cut something off: take it back
      }
    }
  }

  /**
   * Remains of adventurers: 1–2 per floor, on plain floor cells reachable from the entrance, between row 6 and the 6th
   * row from the end (counted from the entrance row), in the rooms (not on a band), never on the stairs or a protected cell. A remains cell is a
   * floor cell that holds loot (terrain `remains`): the loot itself is made by remainsLoot.
   */
  function placeRemains(level, rng, protectedKeys) {
    const hex = window.Game.HexGrid;
    const Rng = window.Game.Rng;
    const g = window.Game.Rules.generation;
    const playable = level.height - 1;
    const reach = reachableFromEntrance(level);
    const candidates = [];
    for (let row = level.entrance.row + g.remainsFirstRow; row <= level.entrance.row + playable - g.remainsRowsFromEnd; row++) {
      for (let col = 0; col < level.width; col++) {
        const key = hex.key(col, row);
        const cell = level.cells[key];
        if (cell && cell.terrain === 'floor' && cell.walkable && !cell.object && reach[key] && !protectedKeys[key] && level.bands.indexOf(row) === -1) candidates.push(key);
      }
    }
    Rng.shuffle(rng, candidates);
    const count = Rng.randInt(rng, g.remainsCount.min, g.remainsCount.max);
    candidates.slice(0, count).forEach((key) => { level.cells[key] = window.Game.Level.makeCell('remains'); });
  }

  /**
   * A SUPPLY CRATE (design-doc §16), with `Rules.generation.crate.chance`: on a cell where remains could lie (placeRemains), never where it would
   * cut something off (it cannot be walked on). Its content is made by crateLoot.
   */
  function placeCrate(level, rng, protectedKeys) {
    const hex = window.Game.HexGrid;
    const Rng = window.Game.Rng;
    const g = window.Game.Rules.generation;
    if (!Rng.chance(rng, g.crate.chance)) return;
    const playable = level.height - 1;
    const reach = reachableFromEntrance(level);
    const candidates = [];
    for (let row = level.entrance.row + g.remainsFirstRow; row <= level.entrance.row + playable - g.remainsRowsFromEnd; row++) {
      for (let col = 0; col < level.width; col++) {
        const key = hex.key(col, row);
        const cell = level.cells[key];
        if (cell && cell.terrain === 'floor' && cell.walkable && !cell.object && reach[key] && !protectedKeys[key] && level.bands.indexOf(row) === -1) candidates.push(key);
      }
    }
    Rng.shuffle(rng, candidates);
    for (let i = 0; i < candidates.length; i++) {
      window.Game.Level.setObject(level.cells[candidates[i]], 'crate');
      if (objectsAccessible(level)) return;
      level.cells[candidates[i]] = window.Game.Level.makeCell('floor'); // would cut something off: take it back
    }
  }

  /** What the supply crate of a floor holds (LootEngine.rollCrate), or null without one: { col, row, gold, items }. `drought`: run.drought. */
  function crateLoot(level, rng, depth, drought) {
    const key = Object.keys(level.cells).find((k) => level.cells[k].object && level.cells[k].object.id === 'crate');
    if (!key) return null;
    const [col, row] = key.split(',').map(Number);
    const bundle = window.Game.LootEngine.rollCrate(rng, window.Game.Regions.grade(depth), { ingredients: window.Game.Regions.regionOf(depth).ingredients, drought });
    return { col, row, gold: bundle.gold, items: bundle.items };
  }

  /**
   * The loot lying on the remains of a floor: `random(0..8) × T` gold (the grade of the region) and random items from the loot table and the
   * ingredients of the region. `drought`: run.drought (LootEngine.droughtFactor). Returns [{ col, row, gold, items }]; the run puts them among the loot
   * on the ground.
   */
  function remainsLoot(level, rng, depth, drought) {
    const Rng = window.Game.Rng;
    const g = window.Game.Rules.generation;
    const out = [];
    Object.keys(level.cells).forEach((key) => {
      const cell = level.cells[key];
      if (cell.terrain !== 'remains') return;
      const [col, row] = key.split(',').map(Number);
      const grade = window.Game.Regions.grade(depth);
      const items = window.Game.LootEngine.rollRemainsItems(rng, grade, g.remainsItems, { ingredients: window.Game.Regions.regionOf(depth).ingredients, drought });
      out.push({ col, row, gold: Rng.randInt(rng, g.remainsGold.min, g.remainsGold.max) * grade, items });
    });
    return out;
  }

  /** Rows of each room (the stretches between bands, the entrance row and the exit row), as [firstRow, lastRow] pairs. */
  function roomsOf(level) {
    const rooms = [];
    let first = level.entrance.row + 1;
    level.bands.concat([level.exit.row]).forEach((stop) => {
      if (stop - 1 >= first) rooms.push([first, stop - 1]);
      first = stop + 1;
    });
    return rooms;
  }

  /**
   * The boss in `room` (design-doc §2, §9; roadmap-specs B.9 step 7): on a free cell `bossDistance` cells from the exit (or, if none is free,
   * the closest), then its escort (level/encounter-builder.js 'escort': the boss as leader, creatures of its family from `pool`) around it,
   * within `groupRadius` or as close as the room allows. `cellsIn(room)` gives the free cells, `put(typeId, cell)` takes one.
   */
  function placeBoss(level, rng, room, bossId, pool, cellsIn, put) {
    const { HexGrid: hex, Rng, EncounterBuilder } = window.Game;
    const g = window.Game.Rules.generation;
    const cells = cellsIn(room);
    if (cells.length === 0) return;
    const fromExit = (c) => hex.distance(c.col, c.row, level.exit.col, level.exit.row);
    const ideal = cells.filter((c) => fromExit(c) >= g.bossDistance.min && fromExit(c) <= g.bossDistance.max);
    const nearest = Math.min(...cells.map((c) => Math.abs(fromExit(c) - g.bossDistance.min)));
    const at = Rng.pick(rng, ideal.length > 0 ? ideal : cells.filter((c) => Math.abs(fromExit(c) - g.bossDistance.min) === nearest));
    put(bossId, at);
    const escort = EncounterBuilder.compose(rng, pool, 'escort', { leader: bossId }).slice(1);
    escort.forEach((id) => {
      const left = cellsIn(room);
      if (left.length === 0) return;
      const dist = (c) => hex.distance(c.col, c.row, at.col, at.row);
      const near = left.filter((c) => dist(c) <= g.groupRadius);
      const closest = Math.min(...left.map(dist));
      put(id, Rng.pick(rng, near.length > 0 ? near : left.filter((c) => dist(c) === closest)), true); // (an escort: never the prison's key, engine/prison.js)
    });
  }

  /**
   * The creatures of a floor (design-doc §9 «Popolazione», roadmap-specs B.9 step 8), as ENCOUNTERS composed by level/encounter-builder.js from
   * the creatures of the floor's region, placed by the recipe of its place in the region:
   *   1st floor  `encounters.solitaries` solitaries and `encounters.smallGroups` small groups;
   *   2nd floor  the same, plus an ENCAMPMENT (if the region has a pack leader) in a room of the second half of the floor;
   *   1st floor  the base × `firstFloorShare`, rounded (lighter: a new region)
   *   3rd floor  the same base × (1 + `thirdFloorExtra`), rounded; its last room (from the last wall band to the exit) is left to the boss
   *              and its escort, whether the region has a boss or not. The BOSS of the region (`region.boss`) stands there `bossDistance` cells
   *              from the exit, its escort (composed as an encounter) around it; not when `opts.withoutBoss` (it was killed before the
   *              character died on this floor: design-doc §11).
   * A group goes to a room among those with the fewest encounters so far, its creatures around a random cell of it (within `groupRadius`,
   * or as close as the room allows); a solitary anywhere, also near a group. Only cells reachable from the entrance, never the exit, never
   * in the first `enemyMinRowsFromEntrance` rows from the entrance. Returns [{ typeId, col, row, escort? }] (the boss first, when there is one; `escort`: one of its escort).
   */
  function populateFloor(level, rng, depth, opts) {
    const { HexGrid: hex, Rng, EncounterBuilder, Regions } = window.Game;
    const g = window.Game.Rules.generation;
    const e = g.encounters;
    const pool = enemyPool(depth);
    if (pool.length === 0) return [];
    const position = Regions.positionIn(depth);

    const reachable = reachableFromEntrance(level);
    const minRow = level.entrance.row + g.enemyMinRowsFromEntrance;
    let rooms = roomsOf(level);
    const bossRoom = position === 3 && rooms.length > 1 ? rooms[rooms.length - 1] : null;
    if (bossRoom) rooms = rooms.slice(0, -1); // the last room is the boss's
    const taken = {};
    const free = (col, row) => {
      const key = hex.key(col, row);
      const cell = level.cells[key];
      return cell && reachable[key] && !taken[key] && row >= minRow && !(col === level.exit.col && row === level.exit.row) && !cell.object && cell.terrain !== 'remains';
    };
    const cellsIn = (room) => {
      const out = [];
      for (let row = room[0]; row <= room[1]; row++) for (let col = 0; col < level.width; col++) if (free(col, row)) out.push({ col, row });
      return out;
    };
    const spawns = [];
    const put = (typeId, cell, escort) => { taken[hex.key(cell.col, cell.row)] = true; spawns.push(Object.assign({ typeId, col: cell.col, row: cell.row }, escort ? { escort: true } : {})); };

    // an encounter in `room`: the leader on a random free cell, each other creature around it (within groupRadius, or as close as the room allows)
    const encountersIn = rooms.map(() => 0);
    const placeIn = (roomIndex, ids) => {
      const cells = cellsIn(rooms[roomIndex]);
      if (cells.length === 0) return false;
      encountersIn[roomIndex] += 1;
      const anchor = Rng.pick(rng, cells);
      put(ids[0], anchor);
      for (let i = 1; i < ids.length; i++) {
        const left = cellsIn(rooms[roomIndex]);
        if (left.length === 0) break;
        const dist = (c) => hex.distance(c.col, c.row, anchor.col, anchor.row);
        const near = left.filter((c) => dist(c) <= g.groupRadius);
        const closest = Math.min(...left.map(dist));
        put(ids[i], Rng.pick(rng, near.length > 0 ? near : left.filter((c) => dist(c) === closest)));
      }
      return true;
    };
    const fewestRoom = () => {
      const open = rooms.map((r, i) => i).filter((i) => cellsIn(rooms[i]).length > 0);
      if (open.length === 0) return -1;
      const fewest = Math.min(...open.map((i) => encountersIn[i]));
      return Rng.pick(rng, open.filter((i) => encountersIn[i] === fewest));
    };

    const boss = Regions.regionOf(depth).boss;
    if (bossRoom && boss && window.Game.EnemiesData[boss] && !(opts && opts.withoutBoss)) placeBoss(level, rng, bossRoom, boss, pool, cellsIn, put);

    const scale = position === 3 ? 1 + e.thirdFloorExtra : position === 1 ? e.firstFloorShare : 1; // (the 1st floor of a region lighter, the 3rd heavier)
    const solitaries = Math.round(Rng.randInt(rng, e.solitaries.min, e.solitaries.max) * scale);
    const groups = Math.round(Rng.randInt(rng, e.smallGroups.min, e.smallGroups.max) * scale);
    const composeOpts = { campMax: e.campMax };

    if (position === 2) { // the encampment first: it needs the room
      const camp = EncounterBuilder.compose(rng, pool, 'camp', composeOpts);
      const middle = (level.entrance.row + level.exit.row) / 2;
      const secondHalf = rooms.map((r, i) => i).filter((i) => (rooms[i][0] + rooms[i][1]) / 2 >= middle && cellsIn(rooms[i]).length > 0);
      if (camp.length > 0 && secondHalf.length > 0) placeIn(Rng.pick(rng, secondHalf), camp);
    }
    for (let i = 0; i < groups; i++) {
      const ids = EncounterBuilder.compose(rng, pool, 'group', composeOpts);
      const room = fewestRoom();
      if (ids.length === 0 || room < 0) break;
      placeIn(room, ids);
    }
    for (let i = 0; i < solitaries; i++) {
      const ids = EncounterBuilder.compose(rng, pool, 'solitary', composeOpts);
      const cells = rooms.reduce((all, r) => all.concat(cellsIn(r)), []);
      if (ids.length === 0 || cells.length === 0) break;
      put(ids[0], Rng.pick(rng, cells));
    }
    return spawns;
  }

  window.Game.LevelGenerator = { generateFloor, generateSecretArea, generateMerchantRoom, generatePrisonRoom, generateTown, remainsLoot, crateLoot, populateFloor, roomsOf, reachableFromEntrance };
})();
