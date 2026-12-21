/**
 * run-engine.js
 *
 * The run: the game in progress, as plain serializable data (engine-spec §8) —
 * the character, the current floor (level, enemies, fog, loot), the counters
 * of the report, and what the game is doing (`status`). This module is what
 * moves it from one floor to another and from one life to the next:
 *
 *   createRun    a new game: the character and floor 1
 *   beginFloor   builds a floor for the current character (first floor, descent, respawn)
 *   descend      DESCEND command: the stairs down (design-doc §2 "Uscita e scale"); the descent has no end
 *                (design-doc §1, §11): after the last region it starts again from the first
 *   die          the character died: the run waits for the player (status 'dead') and a
 *                report is made (design-doc §11)
 *   respawn      RESPAWN command: the player starts again from the same floor, keeping what the
 *                character wears
 *
 * `run.status`: 'playing' | 'dead' (the second waits for the player to press the button of the
 * report; nothing else can be done). `run.deaths`: every death since the game
 * began (the save keeps it; New Game resets it). `run.stats`: kills, damage dealt and taken and
 * the character's own seconds since the last respawn (not the enemies' turns).
 *
 * Pure engine: no DOM, no timers. Randomness only through run.rng. Depends on: rules-data,
 * level-generator, fog-of-war, turn-engine, entity-model, character, enemy, loot-engine, queries,
 * event-log, progression (XP), mode-engine (awareness), status-engine, stats-engine, run-snapshot (the hero's equipment).
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  /**
   * The record of the visit to a region that floor `depth` belongs to (design-doc §15): which of its floors has the secret door and which the
   * merchant's door and which the prison's (each drawn apart: they may be the same floor), drawn the first time a floor of the visit begins; whether its
   * chest was opened; whether the prison was opened, its prisoner's creature and whether it was freed (engine/prison.js); the recruiter's candidates (engine/recruit.js); the
   * stocks of its shops (ShopEngine). Kept with the hero: dying regenerates a floor, not what it holds. Each pass through a region has its own (a
   * region met again in a later cycle draws a new one). A record saved before the merchant draws its merchant's floor when it is first asked.
   */
  function secretOf(run, depth) {
    const per = G().Rules.generation.floorsPerRegion;
    const group = G().Regions.visitOf(depth);
    const draw = () => G().Regions.firstFloorOf(group) + G().Rng.randInt(run.rng, 0, per - 1); // (among its floors of dungeon, never its town)
    run.secrets = run.secrets || {};
    if (!run.secrets[group]) run.secrets[group] = { floor: draw(), chestOpened: false };
    if (run.secrets[group].merchantFloor === undefined) run.secrets[group].merchantFloor = draw();
    if (run.secrets[group].prisonFloor === undefined) run.secrets[group].prisonFloor = draw(); // the prison (engine/prison.js)
    return run.secrets[group];
  }

  /** The stocks of the shops kept with a hero, as the game can still use them: a shop it no longer knows is dropped, so is an item (a save is never trusted). */
  function cleanShops(secrets) {
    Object.values(secrets || {}).forEach((rec) => {
      if (!rec || !rec.shops) return;
      Object.keys(rec.shops).forEach((id) => {
        const stock = rec.shops[id];
        if (!G().ShopsData[id] || !stock || typeof stock !== 'object') { delete rec.shops[id]; return; }
        stock.items = G().ShopEngine.cleanStacks(stock.items);
        stock.services = Array.isArray(stock.services) ? stock.services.filter((sv) => typeof sv === 'string') : [];
        stock.recipes = Array.isArray(stock.recipes) ? stock.recipes.filter((r) => typeof r === 'string' && G().RecipesData[r]) : [];
        if (!G().ShopsData[stock.shopId]) stock.shopId = id;
        const top = G().ShopsData[stock.shopId];
        if (top.variants) { // a merchant saved before his kinds: the smith if he repaired, else the first kind
          stock.shopId = (stock.services.includes('repair') && top.variants.find((v) => (G().ShopsData[v].services || {}).repair)) || top.variants[0];
        }
      });
    });
  }

  /**
   * The stocks of the shops of the town of floor `depth` (design-doc §5 «Negozi»): drawn the first time, kept with the hero for the pass. A town
   * sells at the higher grade of the region just ended and the next one (a cycle starting again never sells weaker goods).
   */
  function openTownShops(run, depth) {
    const { Regions, ShopEngine, ObjectData, Rules } = G();
    const grade = Math.max(Regions.grade(depth), Regions.grade(depth + 1));
    Rules.generation.town.people.forEach((id) => {
      const shop = ObjectData[id] && ObjectData[id].shop;
      if (shop) ShopEngine.openStock(run, Regions.visitOf(depth), shop, grade);
    });
  }

  /** How a floor is called in the log and on the buttons: «floor 5», or the name of a town. */
  function placeName(floor) {
    return G().Regions.isTown(floor) ? G().Regions.regionOf(floor).town : 'floor ' + floor;
  }

  function freshStats() {
    return { kills: 0, bosses: 0, damageDealt: 0, damageTaken: 0, seconds: 0 }; // the counters of a life (engine/journey.js)
  }

  /**
   * Builds a floor of depth `depth` for the character of `run` and puts the character on its entrance. `sameFloor`:
   * this is the floor the character died on, started again: a boss killed there does not come back, nor its escort (design-doc §11).
   */
  function beginFloor(run, depth, sameFloor) {
    run.lastTargetId = null; // the enemies of the last floor are gone
    const { LevelGenerator, FogOfWar, TurnEngine, Stats, HexGrid, Rng, Mode } = G();
    run.floor = depth;
    if (!sameFloor) run.bossKilled = false; // (set by engine/defeat.js when a boss dies)
    const visit = secretOf(run, depth);
    const town = G().Regions.isTown(depth); // the mini town of the region (design-doc §2): nobody hostile, no remains, its shops
    run.level = town ? LevelGenerator.generateTown(run.rng, depth)
      : LevelGenerator.generateFloor(run.rng, depth, null, visit.floor === depth, visit.merchantFloor === depth, visit.prisonFloor === depth); // its region (level.region) gives its theme (level.theme)
    if (visit.prisonOpened) Object.values(run.level.cells).forEach((c) => { if (c.object && c.object.id === 'prison_door') c.object.used = true; }); // opened in a life before
    if (visit.doorFound) Object.values(run.level.cells).forEach((c) => { if (c.object && c.object.id === 'secret_door') c.object.hidden = false; }); // found in a life before: the hero knows it is there
    run.mapId = 'main'; // the active map (engine/map-switch.js); a side map (secret area, merchant's room), if visited, waits in run.parkedMaps
    run.parkedMaps = {};

    const character = run.character;
    character.col = run.level.entrance.col;
    character.row = run.level.entrance.row;
    character.awareOfIds = {};

    const spawns = town ? [] : LevelGenerator.populateFloor(run.level, run.rng, depth, { withoutBoss: run.bossKilled });
    run.enemies = spawns.map((spawn) => {
      const enemy = G().Enemy.createEnemy(spawn.typeId);
      enemy.id = Rng.nextId(run, 'enemy');
      enemy.col = spawn.col;
      enemy.row = spawn.row;
      return enemy;
    });

    run.fog = FogOfWar.createFogOfWar();
    FogOfWar.updateVisibility(run.fog, character.col, character.row, run.level, Stats.los(character));
    run.loot = {}; // "col,row" -> { gold, items } left behind by defeated enemies, or lying on adventurer remains
    run.cellEffects = {}; // "col,row" -> { effect, turns, faction } laid by abilities (engine/cell-effects.js)
    // the character's allies (they act in the enemies' turn, before them): the summons end with the floor, the companion comes along (engine/companion.js)
    const companion = G().Companion.of(run);
    run.allies = companion ? [companion] : [];
    if (companion) G().Companion.placeNear(run, companion, character.col, character.row);
    if (!town) G().Prison.giveKey(run, spawns); // on the prison's floor, one of its enemies carries the key
    if (!town) {
      // the remains and the supply crate (design-doc §16), with one floor more without what has not come up (the compensation, run.drought)
      G().LootEngine.advanceDrought(run);
      const heaps = LevelGenerator.remainsLoot(run.level, run.rng, depth, run.drought);
      const crate = LevelGenerator.crateLoot(run.level, run.rng, depth, run.drought);
      if (crate) heaps.push(crate);
      heaps.forEach((heap) => {
        G().LootEngine.mergeInto(run, HexGrid.key(heap.col, heap.row), { gold: heap.gold, items: heap.items });
        G().LootEngine.noteFound(run, heap.items);
      });
    } else openTownShops(run, depth);
    run.turnEngine = TurnEngine.createTurnEngine();
    run.mode = 'exploring'; // 'exploring' | 'combat'
    run.enemyTurn = null; // (run.exploreClock, the seconds of the current turn already spent outside combat, goes on across floors: time is continuous)
    Mode.updateAwareness(run);
    return run;
  }

  /**
   * A new game, or the hero starting a floor again after a saved floor could not be restored. `hero`: the saved hero (name,
   * level, XP, attributes (`base`), points, deaths, and optionally `floor` — the floor to start on, default 1 — and `equipment` — what it wears, as
   * references, see run-snapshot.js; without it the character has the base loadout) and `companion` (`{ typeId, hp }`, engine/companion.js). The backpack and the gold start empty.
   * `log`: the log of the previous run (the session is continuous).
   */
  function createRun({ seed, hero, log }) {
    const { Rng, Character, Events, RunSnapshot } = G();
    const run = {
      seed, rng: Rng.create(seed), seq: 0,
      log: log || [], fx: [], fxSeq: 0, enemyTurn: null,
      exploreClock: 0,
      status: 'playing', deaths: hero.deaths || 0, stats: freshStats(), lastHitBy: null, lastTargetId: null, report: null, bossKilled: false,
      secrets: hero.secrets ? JSON.parse(JSON.stringify(hero.secrets)) : {}, // (the hero's: see secretOf; the stocks of its shops, ShopEngine)
      stash: G().ShopEngine.cleanStacks(hero.stash), // the chest of the mini towns (design-doc §5): the hero's, it survives everything but a New Game
      recipes: G().Alchemy.cleanRecipes(hero.recipes), // the recipes it knows (design-doc §5 «Alchimia»): the hero's, from the start the starting ones
      journey: G().Journey.clean(hero.journey), // the numbers of the game (engine/journey.js): the hero's, a New Game starts them again
    };
    cleanShops(run.secrets);
    run.character = Character.createStartingCharacter(hero.name);
    run.character.xp = hero.xp;
    run.character.level = hero.level;
    if (hero.base) run.character.base = Object.assign({}, run.character.base, hero.base); // attributes raised with points are the hero's
    if (hero.points) run.character.points = Object.assign({}, hero.points);
    G().SkillTree.restoreSkills(run.character, hero.unlockedSkillIds); // the learned abilities are the hero's (one taken out of the tree gives its point back)
    run.character.hp = G().Stats.maxHp(run.character); // (the level and the attributes are known only now)
    run.character.mana = G().Stats.maxMana(run.character);
    if (hero.equipment) run.character.equipment = RunSnapshot.equipmentFromRefs(hero.equipment);
    const floor = hero.floor || 1;
    beginFloor(run, floor, false);
    G().Companion.fromRef(run, hero.companion); // the companion the hero had, next to it
    Events.log(run, floor === 1 ? 'You enter the dungeon. Find the stairs at the top.' : 'You wake at the entrance of ' + placeName(floor) + '.', 'system');
    return run;
  }

  // --- The stairs ---------------------------------------------------------------------------------------------------

  /**
   * What the Descend button should offer right now, or null when it must not be there: the character is on the stairs,
   * the game is being played, and there is no fight (design-doc §2: no descending during a combat).
   * Returns { label }.
   */
  function descendInfo(run) {
    if (run.status !== 'playing' || run.mode === 'combat' || run.turnEngine.phase !== 'character') return null;
    if (!G().Queries.exitReached(run)) return null;
    return { label: 'Descend to ' + placeName(run.floor + 1) };
  }

  /** The report of a death (design-doc §11): what happened since the last respawn. */
  function makeReport(run) {
    const seconds = run.stats.seconds;
    return {
      kind: 'death', floor: run.floor,
      cause: run.lastHitBy ? 'Killed by ' + run.lastHitBy : 'Unknown cause',
      kills: run.stats.kills, damageDealt: run.stats.damageDealt, damageTaken: run.stats.damageTaken,
      seconds, deaths: run.deaths,
    };
  }

  /**
   * DESCEND: takes the stairs. The next floor is generated and the character arrives at its entrance with everything it carries;
   * the floor left behind is discarded. No XP for descending (design-doc §7: the XP comes from the kills), and no last floor.
   */
  function descend(run) {
    if (!descendInfo(run)) return { ok: false };
    G().Prison.dropKey(run); // the key of this floor's prison is of no use further down
    beginFloor(run, run.floor + 1, false);
    G().Events.log(run, 'You descend to ' + placeName(run.floor) + '.', 'system');
    return { ok: true, floor: run.floor };
  }

  // --- Death and starting again ---------------------------------------------------------------------------------------

  /** The character has died: counts the death and makes the report. Nothing else changes until the player starts again. */
  function die(run) {
    if (run.status !== 'playing') return null;
    run.status = 'dead';
    run.deaths += 1;
    run.report = makeReport(run);
    G().Events.log(run, 'You die. ' + run.report.cause + '.', 'bad');
    G().Companion.dismiss(run, 'is gone'); // the companion does not outlive the character (roadmap Fase 12)
    return run.report;
  }

  /**
   * What a new life does to the equipment (design-doc §11): what is worn and wears, below Rules.respawnMinDurability, is brought up to it (the time
   * between two lives is a rest), a broken one stays broken; a hand 1 or a body empty or holding a broken item gets the starting one, new — the
   * hero never starts again bare-handed.
   */
  function mendForNewLife(character) {
    const { EntityModel, Rules, ItemsData } = G();
    const min = Rules.respawnMinDurability;
    Object.keys(character.equipment).filter((k) => !k.startsWith('quick')).forEach((k) => {
      const it = character.equipment[k];
      if (it && typeof it.durability === 'number' && it.durability > 0 && it.durability < min) it.durability = min;
    });
    const base = { hand1: ItemsData.weapons.long_sword, body1: ItemsData.protections.light_armor };
    Object.keys(base).forEach((k) => {
      const it = character.equipment[k];
      const empty = !it || (typeof it.durability === 'number' && it.durability <= 0);
      if (!empty) return;
      if (it) { character.inventory.push(EntityModel.newStack(it.id, 1, EntityModel.instancePart(it))); } // (the broken one stays the hero's: in the backpack, to be mended)
      character.equipment[k] = EntityModel.cloneItem(base[k], { durability: base[k].durabilityMax });
    });
  }

  /**
   * RESPAWN: the player presses the button of the report: the same floor starts again, generated from scratch. What the character wears and holds in its quick slots stays (with its wear); the backpack is
   * lost and half the gold (Rules.respawnGoldKept); with no repair kit left, one waits in the new backpack (Rules.respawnKit); HP and Mana are full; level, XP and attributes are untouched (design-doc §11).
   * The counters start again.
   */
  function respawn(run) {
    if (run.status === 'playing') return { ok: false };
    const { Events, Stats, StatusEngine, Rules, EntityModel } = G();
    const character = run.character;
    // the quest items stay (the prison's key), and the ingredients (design-doc §11: they weigh nothing and gather over many lives for the alchemy)
    character.inventory = character.inventory.filter((s) => ['quest', 'ingredient'].includes((EntityModel.lookupItem(s.itemId) || {}).category));
    character.gold = Math.floor((character.gold || 0) * Rules.respawnGoldKept);
    character.alive = true;
    mendForNewLife(character);
    if (Rules.respawnKit && !EntityModel.owns(character, Rules.respawnKit)) character.inventory.push(EntityModel.newStack(Rules.respawnKit, 1));
    G().Concentration.breakAll(run, character, 'death'); // its concentrations end with that life
    StatusEngine.cleanse(run, character); // a new life starts without the afflictions of the last one
    G().AbilityEngine.resetCooldowns(character); // ...and with every ability ready
    character.hp = Stats.maxHp(character);
    character.mana = Stats.maxMana(character);
    character.manaFrac = 0;
    run.exploreClock = 0;
    G().Journey.foldLife(run); // the life that ended is added to the game (design-doc §10 «Journey»)
    run.stats = freshStats();
    run.lastHitBy = null;
    run.report = null;
    run.status = 'playing';
    beginFloor(run, run.floor, true);
    Events.log(run, 'You wake at the entrance of ' + placeName(run.floor) + '.', 'system');
    return { ok: true, floor: run.floor };
  }

  window.Game.RunEngine = { secretOf, placeName, freshStats, createRun, beginFloor, descendInfo, descend, die, respawn };
  window.Game.Commands = Object.assign(window.Game.Commands || {}, { descend, respawn });
})();
