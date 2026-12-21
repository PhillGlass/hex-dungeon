/**
 * save-repository.js
 *
 * Abstract persistence interface (design doc, section 12; engine-spec
 * section 6): today it is backed by localStorage, but nothing outside
 * this file should know that. Swapping to a remote database later means
 * rewriting this file only.
 *
 * ASYNC FROM THE START (engine-spec section 6): every method returns a
 * Promise, even though today's localStorage backend resolves
 * synchronously — so callers never need to change when this becomes a
 * real network call.
 *
 * WHAT IS SAVED (design doc §12, roadmap-specs F.1): one envelope
 * `{ schemaVersion, hero, dungeon }` — the hero (name, level, XP, attributes and points, deaths,
 * skills, what it wears, the floor to start again from) and the floor in
 * progress (`dungeon`, or null when there is none). This file only knows the
 * ENVELOPE (storage, version, migration, a defensive read of the hero); what
 * is inside `dungeon` and how it becomes a run again is engine/run-snapshot.js.
 * A save of another schemaVersion that cannot be migrated keeps the hero and
 * loses only the floor in progress (`dungeon: null`).
 */

window.Game = window.Game || {};

(function () {
  // Deliberately unchanged from the pre-1A.5 prototype: migrate() below
  // depends on reading whatever a returning player already has under
  // this exact key. Renaming it would just strand their save (it'd read
  // back as "no save" instead of being upgraded) for a purely cosmetic
  // gain — not worth it.
  const STORAGE_KEY = 'hex-dungeon-prototype:progress';
  // 3: the mini towns (design-doc §2): a region is 3 floors of dungeon and its town, so the floors are numbered anew (roadmap Phase 10.4).
  const SCHEMA_VERSION = 3;
  const OLD_FLOORS_PER_REGION = 3; // the regions of the saves before version 3: 3 floors, no town

  /** A floor of a save before version 3 in today's numbering: the same floor of dungeon of the same region (4 → 5: the first of the second region). */
  const renumbered = (floor) => (Number.isInteger(floor) && floor >= 1 ? floor + Math.floor((floor - 1) / OLD_FLOORS_PER_REGION) : floor);

  /** The hero of a save before version 3, its floors renumbered: the floor to start again from, and those of the doors of each pass. */
  function renumberHero(h) {
    const out = Object.assign({}, h, { floor: renumbered(h.floor) });
    if (h.secrets && typeof h.secrets === 'object') {
      out.secrets = {};
      Object.keys(h.secrets).forEach((g) => {
        const v = h.secrets[g];
        out.secrets[g] = v && typeof v === 'object' ? Object.assign({}, v, { floor: renumbered(v.floor), merchantFloor: renumbered(v.merchantFloor) }) : v;
      });
    }
    return out;
  }

  function defaultHero(name) {
    return {
      name: (name || 'Wanderer').trim().slice(0, 24) || 'Wanderer',
      level: 1,
      xp: 0,
      base: { strength: 10, agility: 10, constitution: 10, intelligence: 10 }, // the four attributes, raised by spending points (design-doc §7)
      points: { attribute: 0, skill: window.Game.Rules.startingSkillPoints }, // points still to spend
      unlockedSkillIds: [],
      deaths: 0, // every death since this game began; a New Game starts again from 0
      floor: 1, // the floor to start again from when the saved floor cannot be restored
      equipment: null, // what the hero wears, as references (run-snapshot.js); null = the base loadout
    };
  }

  /** A hero read defensively from saved data (never trust it blindly): every field is checked, what is missing gets its default. */
  function readHero(h) {
    const base = defaultHero();
    const equipment = h.equipment && typeof h.equipment === 'object' && !Array.isArray(h.equipment) ? {} : null;
    if (equipment) {
      Object.keys(h.equipment).forEach((slot) => {
        const ref = h.equipment[slot];
        if (ref && typeof ref === 'object' && typeof ref.id === 'string') equipment[slot] = ref;
      });
    }
    const count = (v, fallback) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback);
    const attributes = {};
    Object.keys(base.base).forEach((k) => { attributes[k] = h.base && Number.isFinite(h.base[k]) && h.base[k] >= 0 ? Math.floor(h.base[k]) : base.base[k]; });
    const points = { attribute: count(h.points && h.points.attribute, base.points.attribute), skill: count(h.points && h.points.skill, base.points.skill) };
    return {
      base: attributes, points,
      name: typeof h.name === 'string' && h.name.trim() ? h.name.trim().slice(0, 24) : base.name,
      level: Number.isFinite(h.level) ? h.level : base.level,
      xp: Number.isFinite(h.xp) ? h.xp : base.xp,
      unlockedSkillIds: Array.isArray(h.unlockedSkillIds) ? h.unlockedSkillIds : base.unlockedSkillIds,
      deaths: Number.isFinite(h.deaths) && h.deaths >= 0 ? Math.floor(h.deaths) : base.deaths,
      floor: Number.isInteger(h.floor) && h.floor >= 1 ? h.floor : base.floor,
      equipment,
      secrets: readSecrets(h.secrets),
      stash: readStacks(h.stash),
      recipes: Array.isArray(h.recipes) ? h.recipes.filter((r) => typeof r === 'string') : null, // (null: a hero from before the alchemy; the game gives the starting ones)
      journey: h.journey && typeof h.journey === 'object' && !Array.isArray(h.journey) ? h.journey : null, // the numbers of the game (engine/journey.js cleans them; null: from 0)
      companion: h.companion && typeof h.companion === 'object' && typeof h.companion.typeId === 'string' && Number.isFinite(h.companion.hp)
        ? { typeId: h.companion.typeId, hp: h.companion.hp } : null, // (engine/companion.js; its type is checked on load)
    };
  }

  /** A list of stacks (the chest, a stock): `[{ itemId, quantity, …part }]`; what is not well formed is dropped (the items are checked on load). */
  function readStacks(raw) {
    return Array.isArray(raw) ? raw.filter((s) => s && typeof s === 'object' && typeof s.itemId === 'string' && Number.isFinite(s.quantity) && s.quantity > 0) : [];
  }

  /** The stocks of the shops of a pass (design-doc §5): `{ shopId: { shopId, grade, items, services, recipes } }`; what is not well formed is dropped. */
  function readShops(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach((id) => {
      const v = raw[id];
      if (v && typeof v === 'object' && Number.isInteger(v.grade)) {
        out[id] = { shopId: typeof v.shopId === 'string' ? v.shopId : id, grade: v.grade, items: readStacks(v.items), services: Array.isArray(v.services) ? v.services.filter((x) => typeof x === 'string') : [],
          recipes: Array.isArray(v.recipes) ? v.recipes.filter((x) => typeof x === 'string') : [] };
      }
    });
    return out;
  }

  /** The secrets of the groups of floors (design-doc §15): `{ group: { floor, merchantFloor?, chestOpened, shops? } }`; whatever is not well formed is dropped. */
  function readSecrets(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach((g) => {
      const v = raw[g];
      if (!(/^\d+$/.test(g) && v && Number.isInteger(v.floor) && v.floor >= 1)) return;
      out[g] = { floor: v.floor, chestOpened: v.chestOpened === true };
      if (Number.isInteger(v.merchantFloor) && v.merchantFloor >= 1) out[g].merchantFloor = v.merchantFloor; // (none before the merchant: drawn later)
      if (v.shops && typeof v.shops === 'object') out[g].shops = readShops(v.shops);
      if (Number.isInteger(v.prisonFloor) && v.prisonFloor >= 1) out[g].prisonFloor = v.prisonFloor; // the prison (engine/prison.js; none before it: drawn later)
      if (v.prisonOpened === true) out[g].prisonOpened = true;
      if (v.doorFound === true) out[g].doorFound = true; // the secret door was found in this pass (design-doc §15)
      if (v.prisonerTaken === true) out[g].prisonerTaken = true;
      if (typeof v.prisonerTypeId === 'string') out[g].prisonerTypeId = v.prisonerTypeId; // (checked when the prison is made)
      if (Array.isArray(v.recruits)) out[g].recruits = v.recruits.filter((id) => typeof id === 'string'); // the recruiter's candidates (engine/recruit.js; checked when asked)
    });
    return out;
  }

  /**
   * Accepts whatever was in localStorage (already JSON.parse'd) and
   * returns a valid `{ schemaVersion, hero, dungeon }` envelope, or null if
   * there is truly nothing usable. Shapes recognized:
   *  - current (schemaVersion 3): the hero is read defensively; `dungeon` is
   *    kept only if it has the shape `{ catalogHash, run }` (what is inside is
   *    checked later, by run-snapshot.js).
   *  - any other schemaVersion with a hero (1, which saved the hero only; 2,
   *    before the mini towns; or a version this code does not know): the hero
   *    is kept and the floor in progress is dropped (`dungeon: null`), so
   *    Continue starts the floor again. Before 3 its floors are renumbered
   *    (renumberHero): the same floor of dungeon of the same region.
   *  - legacy prototype format (no schemaVersion at all — the flat
   *    `{ xp, level, unlockedSkillIds }` this file used to write
   *    directly): wrapped into a named hero ('Wanderer', matching the
   *    roadmap's documented migration), once.
   * Anything else unreadable returns null rather than throwing — a
   * corrupt save must never block the game (engine-spec section 6).
   */
  function migrate(raw) {
    if (!raw || typeof raw !== 'object') return null;

    if (raw.schemaVersion === SCHEMA_VERSION && raw.hero && typeof raw.hero === 'object') {
      const d = raw.dungeon;
      const dungeon = d && typeof d === 'object' && typeof d.catalogHash === 'string' && d.run && typeof d.run === 'object' ? d : null;
      return { schemaVersion: SCHEMA_VERSION, hero: readHero(raw.hero), dungeon };
    }

    // Any other version that has a hero (1 or 2, or a newer one after a downgrade): the hero is kept, the floor is not. Before version 3 its
    // floors are renumbered (the mini towns): it starts again on the same floor of dungeon of the same region.
    if (raw.schemaVersion && raw.hero && typeof raw.hero === 'object') {
      const hero = raw.schemaVersion < 3 ? renumberHero(raw.hero) : raw.hero;
      return { schemaVersion: SCHEMA_VERSION, hero: readHero(hero), dungeon: null };
    }

    if (!raw.schemaVersion && (Number.isFinite(raw.xp) || Number.isFinite(raw.level))) {
      return {
        schemaVersion: SCHEMA_VERSION,
        hero: readHero({ level: raw.level, xp: raw.xp, unlockedSkillIds: raw.unlockedSkillIds }),
        dungeon: null,
      };
    }

    return null;
  }

  /** Resolves to `{ schemaVersion, hero, dungeon }` (dungeon null when there is no floor in progress), or null if no save exists (or it was unreadable). */
  function loadSave() {
    let parsed = null;
    try {
      const rawText = window.localStorage.getItem(STORAGE_KEY);
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch (e) {
      console.warn('Save data unreadable, treating as no save.', e);
      parsed = null;
    }
    return Promise.resolve(migrate(parsed));
  }

  /**
   * `save`: `{ hero, dungeon }` (engine/run-snapshot.js `toSave`; `dungeon` may be null). Wraps it with the current
   * schemaVersion and persists. The write is synchronous inside the Promise (so a caller that goes on to read the save
   * straight away finds it). Resolves to the envelope actually written, or rejects if the write failed (e.g. storage
   * quota/disabled) — callers decide how to react (today: log and move on, never block play on a failed autosave).
   */
  function saveSave(save) {
    const envelope = {
      schemaVersion: SCHEMA_VERSION,
      hero: Object.assign(defaultHero(), save.hero),
      dungeon: save.dungeon || null,
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
      return Promise.resolve(envelope);
    } catch (e) {
      return Promise.reject(e);
    }
  }

  function deleteAll() {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  }

  window.Game.SaveRepository = { loadSave, saveSave, deleteAll, defaultHero };
})();
