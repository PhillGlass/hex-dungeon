/**
 * run-snapshot.js
 *
 * The bridge between the run (the game in progress, engine-spec §8) and what is saved (design-doc §12,
 * roadmap-specs F.1). Pure functions: no DOM, no storage (that is persistence/save-repository.js), no randomness.
 *
 * The save is split by what survives a floor that cannot be restored:
 *   hero     name, level, XP, deaths, skills, its attributes and points, what the character wears and holds in its quick slots (as references
 *            `{ id, durability?, quantity? }`, re-made from the catalog on load), `floor`, the floor to start again
 *            from if the saved one is lost, `secrets` (per pass through a region: secret door, chest, stocks of the shops) and `stash` (the chest
 *            of the mini towns), `recipes` (what it knows of the alchemy), `companion` (`{ typeId, hp }`, if it has one: the floor keeps the
 *            companion itself, with the other allies; the hero keeps it for a floor that is lost)
 *   dungeon  the rest of the run, as it is: `{ catalogHash, run }`
 * The run is saved almost whole (the UI keeps its own state outside it), so what an engine adds to the run is saved
 * without touching this file. Two things protect a load from a game that is no longer the one that was saved:
 *   - `catalogHash`: a fingerprint of the data catalogs and rules (everything the saved copies of entities and cells were
 *     made from). If it differs, the saved floor is dropped and the hero is kept (the player starts the floor again).
 *   - a structural check (`validateRun`): a damaged or hand-edited file never reaches the engines.
 * What this cannot see is a change of the SHAPE of the run made in code: that needs `SCHEMA_VERSION` in
 * save-repository.js to go up (tests/node/engine-save.test.js fails when the shape of the run changes, as a reminder).
 *
 * Depends on: rules-data and the other data catalogs (statuses included), entity-model.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  /** The fields of an item instance that differ from its catalog entry (everything else is re-made from the catalog). */
  const MODES = ['exploring', 'combat'];
  const STATUSES = ['playing', 'dead'];
  const PHASES = ['character', 'enemies'];

  // --- Fingerprint of the catalogs -------------------------------------------------------------------------------------

  /** JSON with the keys of every object sorted, so the same data always gives the same text. */
  function stableText(value) {
    if (Array.isArray(value)) return '[' + value.map(stableText).join(',') + ']';
    if (value && typeof value === 'object') {
      return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + stableText(value[k])).join(',') + '}';
    }
    return JSON.stringify(value) === undefined ? 'null' : JSON.stringify(value);
  }

  /** FNV-1a, 32 bit, as 8 hex digits: enough to notice a change (it is not a security measure). */
  function hashText(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  /**
   * Fingerprint of everything a saved floor was made from: the catalogs and the rules. The `ui`, `damageColors` and `logMaxLines` rules
   * are left out (how the game looks and how much of the log it keeps, not how it plays).
   */
  function catalogFingerprint() {
    const g = G();
    const rules = Object.assign({}, g.Rules);
    delete rules.ui;
    delete rules.damageColors;
    delete rules.logMaxLines;
    return hashText(stableText({
      rules, items: g.ItemsData, affixes: g.ItemAffixesData, enemies: g.EnemiesData, terrain: g.TerrainData, features: g.FeatureData,
      objects: g.ObjectData, themes: g.ThemesData, regions: g.RegionsData, loot: g.LootTable, remains: g.RemainsTable, shops: g.ShopsData, essences: g.EssencesData, recipes: g.RecipesData, skills: g.SkillTreeData, abilities: g.AbilitiesData, statuses: g.StatusesData,
    }));
  }

  // --- What the character wears -----------------------------------------------------------------------------------------

  function validSlotKeys() {
    const EM = G().EntityModel;
    const keys = EM.quickSlotKeys();
    EM.EQUIP_SLOTS.forEach((def) => { EM.equipSlotKeys(def.type).forEach((k) => keys.push(k)); });
    return keys;
  }

  /** `equipment` (slot -> item instance) as light references: `{ slot: { id, …instance part, quantity? } }`. */
  function equipmentToRefs(equipment) {
    const refs = {};
    Object.keys(equipment || {}).forEach((slot) => {
      const item = equipment[slot];
      if (!item) return;
      const ref = Object.assign({ id: item.id }, G().EntityModel.instancePart(item)); // its wear and make (EntityModel.instancePart)
      if (item.quantity !== undefined) ref.quantity = item.quantity;
      refs[slot] = ref;
    });
    return refs;
  }

  /**
   * References back to item instances, made from the CURRENT catalog (so a rebalanced item arrives with its new numbers).
   * An item that is gone from the catalog, or in a slot that does not exist any more, is left out.
   */
  function equipmentFromRefs(refs) {
    const EM = G().EntityModel;
    const slots = validSlotKeys();
    const equipment = {};
    Object.keys(refs || {}).forEach((slot) => {
      const ref = refs[slot];
      if (!ref || !slots.includes(slot)) return;
      const data = EM.lookupItem(ref.id);
      if (!data) return;
      // its part as it may be kept (a bonus the game no longer knows is dropped: the item stays, common); a save without a quality is common
      equipment[slot] = EM.instantiate(data, EM.validPart(ref.id, ref), ref.quantity === undefined ? {} : { quantity: ref.quantity });
    });
    return EM.normalizeHands(equipment); // (a shield saved in hand1 by an older version goes to hand2)
  }

  // --- Run -> save ----------------------------------------------------------------------------------------------------------

  /**
   * `{ hero, dungeon }` for `run`. Shares the run's data (no copy): the caller serializes it at once. Nothing in the result
   * is repeated: what is in `hero` is taken out of `dungeon.run` (name, level, XP and equipment of the character, deaths).
   */
  function toSave(run) {
    const character = run.character;
    const hero = {
      name: character.name, level: character.level, xp: character.xp,
      base: character.base, points: character.points, // the attributes raised with points and the points still to spend are the hero's
      deaths: run.deaths, unlockedSkillIds: (character.skills || []).slice(),
      floor: run.floor,
      equipment: equipmentToRefs(character.equipment),
    };
    if (run.secrets) hero.secrets = run.secrets; // which floor of each group has the secret door, whether its chest was opened, the stocks of its shops
    hero.stash = run.stash || []; // the chest of the mini towns (design-doc §5)
    hero.recipes = run.recipes || []; // the recipes it knows (design-doc §5 «Alchimia»)
    hero.journey = run.journey || G().Journey.fresh(); // the numbers of the game (engine/journey.js)
    const companion = G().Companion.toRef(run);
    if (companion) hero.companion = companion; // who the companion is and its HP: it survives a floor that cannot be restored (engine/companion.js)
    const rest = Object.assign({}, run);
    delete rest.deaths;
    delete rest.secrets;
    delete rest.stash;
    delete rest.recipes;
    delete rest.journey;
    rest.character = Object.assign({}, character);
    ['name', 'level', 'xp', 'equipment', 'base', 'points', 'skills'].forEach((k) => { delete rest.character[k]; });
    return { hero, dungeon: { catalogHash: catalogFingerprint(), run: rest } };
  }

  // --- Structural check -----------------------------------------------------------------------------------------------------

  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

  function cellAt(run, col, row) {
    return isNum(col) && isNum(row) ? run.level.cells[col + ',' + row] || null : null;
  }

  /** A list of statuses: [{ id, turns }] with ids the game knows. */
  function validStatuses(list) {
    return Array.isArray(list) && list.every((s) => isObject(s) && G().StatusesData[s.id] && isNum(s.turns));
  }

  /** Stacks of the backpack or of the ground: [{ itemId, quantity, …instance part }] of items the game knows, with a part they may have. */
  function validStacks(list) {
    const EM = G().EntityModel;
    return Array.isArray(list) && list.every((s) => isObject(s) && isNum(s.quantity) && EM.lookupItem(s.itemId)
      && (s.durability === undefined || isNum(s.durability)) && EM.hasPart(EM.validPart(s.itemId, s), EM.instancePart(s)));
  }

  /** Why `run` (a saved run, with the hero's part already put back) cannot be played, or null if it looks fine. */
  function validateRun(run) {
    const g = G();
    if (!isObject(run)) return 'the run is not an object';
    if (![run.seed, run.seq, run.fxSeq, run.exploreClock, run.floor, run.deaths].every(isNum)) return 'a counter of the run is not a number';
    if (!Number.isInteger(run.floor) || run.floor < 1) return 'floor out of range'; // the descent has no last floor
    if (!isObject(run.rng) || !isNum(run.rng.s)) return 'no generator state';
    if (!STATUSES.includes(run.status)) return 'unknown status';
    if (!MODES.includes(run.mode)) return 'unknown mode';
    if (!Array.isArray(run.log) || !Array.isArray(run.fx)) return 'no log';
    if (!isObject(run.stats) || !['kills', 'damageDealt', 'damageTaken', 'seconds'].every((k) => isNum(run.stats[k]))) return 'no counters';
    if (run.status !== 'playing' && !isObject(run.report)) return 'waiting for the player without a report';

    const level = run.level;
    if (!isObject(level) || !isObject(level.cells) || !isNum(level.width) || !isNum(level.height)) return 'no level';
    const keys = Object.keys(level.cells);
    if (keys.length === 0) return 'empty level';
    for (const key of keys) {
      const cell = level.cells[key];
      if (!isObject(cell) || !g.TerrainData[cell.terrain]) return 'unknown terrain at ' + key;
      if (cell.object !== undefined && (!isObject(cell.object) || !g.ObjectData[cell.object.id])) return 'unknown object at ' + key;
      if (cell.object && cell.object.id === 'prisoner' && !g.EnemiesData[cell.object.typeId]) return 'unknown prisoner at ' + key;
    }
    if (!isObject(level.entrance) || !cellAt(run, level.entrance.col, level.entrance.row)) return 'no entrance';
    if (!g.MapSwitch.isSideMap(level) && (!isObject(level.exit) || !cellAt(run, level.exit.col, level.exit.row))) return 'no exit'; // a side map has none

    const c = run.character;
    if (!isObject(c) || !cellAt(run, c.col, c.row)) return 'the character is outside the level';
    if (![c.hp, c.mana, c.manaFrac, c.baseHp, c.baseMana, c.gold, c.visionBase].every(isNum) || typeof c.alive !== 'boolean') return 'the character is damaged';
    if (!isObject(c.base) || !isObject(c.awareOfIds) || !isObject(c.equipment) || !isObject(c.innate) || !validStatuses(c.statuses)) return 'the character is damaged';
    if (!validStacks(c.inventory)) return 'unknown item in the backpack';
    if (run.status === 'playing' && !c.alive) return 'a dead character in a game that is playing';

    if (!Array.isArray(run.enemies)) return 'no enemies';
    for (const e of run.enemies) {
      if (!isObject(e) || !g.EnemiesData[e.typeId] || typeof e.id !== 'string') return 'unknown enemy';
      if (!cellAt(run, e.col, e.row) || !isNum(e.hp) || !isNum(e.baseHp) || typeof e.alive !== 'boolean' || !isObject(e.awareOfIds) || !validStatuses(e.statuses)) return 'an enemy is damaged';
    }

    if (run.allies !== undefined && (!Array.isArray(run.allies) || !run.allies.every((a) => isObject(a) && g.EnemiesData[a.typeId] && typeof a.id === 'string' && cellAt(run, a.col, a.row)))) return 'unknown ally';
    if (!isObject(run.fog) || !isObject(run.fog.seen) || !isObject(run.fog.currentlyVisible)) return 'no fog of war';
    if (!validStacks(run.stash)) return 'unknown item in the chest';
    const validStock = (id, st) => g.ShopsData[id] && isObject(st) && validStacks(st.items) && Array.isArray(st.services)
      && g.ShopsData[st.shopId] && !g.ShopsData[st.shopId].variants && (st.recipes === undefined || (Array.isArray(st.recipes) && st.recipes.every((r) => g.RecipesData[r])));
    const validRecord = (rec) => !isObject(rec) || rec.shops === undefined || (isObject(rec.shops) && Object.keys(rec.shops).every((id) => validStock(id, rec.shops[id])));
    if (run.secrets !== undefined && (!isObject(run.secrets) || !Object.values(run.secrets).every(validRecord))) return 'a damaged shop';
    if (!isObject(run.loot) || !Object.values(run.loot).every((b) => isObject(b) && isNum(b.gold) && validStacks(b.items))) return 'damaged loot';
    const turn = run.turnEngine;
    if (!isObject(turn) || !PHASES.includes(turn.phase) || !isNum(turn.secondsLeft)) return 'no turn state';
    if (turn.phase === 'enemies' && (!isObject(run.enemyTurn) || !isNum(run.enemyTurn.enemyIndex) || !Array.isArray(run.enemyTurn.path))) return 'the enemies\' turn is missing';
    return null;
  }

  // --- Save -> run ----------------------------------------------------------------------------------------------------------------

  /**
   * The run saved in `save` (`{ hero, dungeon }`, as the repository returns it), or `{ run: null, reason }` when there is
   * none or it cannot be used (another version of the game data, a damaged file). The hero is never lost by this: the caller
   * starts the floor again from `save.hero` (`RunEngine.createRun`).
   */
  function restore(save) {
    try {
      const { hero, dungeon } = save;
      if (!dungeon) return { run: null, reason: null }; // nothing was saved: not a problem
      if (!isObject(dungeon.run)) return { run: null, reason: 'the saved floor is damaged' };
      if (dungeon.catalogHash !== catalogFingerprint()) return { run: null, reason: 'the game data changed since it was saved' };
      if (!isObject(hero) || !isObject(hero.equipment)) return { run: null, reason: 'the hero has no equipment record' };

      const run = dungeon.run;
      if (!isObject(run.character)) return { run: null, reason: 'the character is missing' };
      run.deaths = hero.deaths;
      if (isObject(hero.secrets)) run.secrets = hero.secrets;
      run.stash = Array.isArray(hero.stash) ? hero.stash : []; // (a save from before the chest has none)
      run.recipes = G().Alchemy.cleanRecipes(hero.recipes); // (a save from before the alchemy: the starting ones)
      run.journey = G().Journey.clean(hero.journey); // (a save from before the Journey: from 0)
      if (Array.isArray(run.allies) && !isObject(hero.companion)) run.allies = run.allies.filter((a) => !isObject(a) || !a.companion); // the hero says whether there is one
      if (!isObject(hero.base) || !isObject(hero.points)) return { run: null, reason: 'the hero has no attributes record' };
      Object.assign(run.character, { name: hero.name, level: hero.level, xp: hero.xp, base: hero.base, points: hero.points, equipment: equipmentFromRefs(hero.equipment) });
      G().SkillTree.restoreSkills(run.character, hero.unlockedSkillIds); // (one taken out of the tree gives its point back)
      const problem = validateRun(run);
      return problem ? { run: null, reason: problem } : { run, reason: null };
    } catch (e) {
      return { run: null, reason: 'the saved floor could not be read: ' + e.message };
    }
  }

  window.Game.RunSnapshot = { catalogFingerprint, equipmentToRefs, equipmentFromRefs, toSave, validateRun, restore };
})();
