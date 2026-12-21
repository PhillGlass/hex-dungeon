/**
 * journey.js
 *
 * The numbers of the game in progress (design-doc §10 «Journey»), counted in one place, with two horizons:
 * - the LIFE, since the last respawn: `run.stats` ({ kills, bosses, damageDealt, damageTaken, seconds }), what the report of a death and the
 *   tab «This life» show; it starts again at each respawn;
 * - the GAME, since the New Game: `run.journey`, kept with the hero (hero.journey in the save, run-snapshot.js): the lives that ended, added to it
 *   when the hero starts again (`foldLife`), and what only makes sense for the whole game — secret areas, traps found and disarmed, prisoners freed,
 *   and the records (the highest damage of one action, the uses of each active ability, the blows of each type of weapon, the strongest enemy
 *   defeated). The tab «Journey» shows the game: `run.journey` plus the life in progress (`totals`). A New Game starts from `fresh()`.
 * Who counts what (design-doc §10): every enemy that dies and gives XP, whoever finished it (as the XP); the damage dealt and its record, only the HP
 * the hero takes away itself; the damage taken, what the hero loses; a secret door, once per pass (RunEngine.secretOf `doorFound`).
 * What can be worked out is not counted: the deaths are `run.deaths`, the deepest floor is the floor (the hero never goes up).
 * Depends on: enemies-data.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  /** The counters of a life, in run.stats, that a respawn adds to the game. */
  const LIFE = { kills: 'kills', bosses: 'bosses', damageDealt: 'dealt', damageTaken: 'taken', seconds: 'seconds' };
  const GAME_COUNTS = ['kills', 'bosses', 'dealt', 'taken', 'seconds', 'secrets', 'trapsFound', 'trapsDisarmed', 'prisoners'];

  /** The game of a New Game: nothing counted yet. */
  function fresh() {
    const j = { bestHit: null, abilities: {}, weapons: {}, strongest: null };
    GAME_COUNTS.forEach((k) => { j[k] = 0; });
    return j;
  }

  /** `raw` (a saved hero's `journey`, or nothing: a save from before) as the game can use it; what is not well formed starts from 0. */
  function clean(raw) {
    const j = fresh();
    if (!raw || typeof raw !== 'object') return j;
    const count = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
    GAME_COUNTS.forEach((k) => { j[k] = count(raw[k]); });
    const tally = (o) => {
      const out = {};
      if (o && typeof o === 'object') Object.keys(o).forEach((id) => { if (count(o[id]) > 0) out[id] = Math.floor(o[id]); });
      return out;
    };
    j.abilities = tally(raw.abilities);
    j.weapons = tally(raw.weapons);
    if (raw.bestHit && Number.isFinite(raw.bestHit.damage) && typeof raw.bestHit.label === 'string') j.bestHit = { damage: raw.bestHit.damage, label: raw.bestHit.label };
    const s = raw.strongest;
    if (s && typeof s.name === 'string' && Number.isFinite(s.xp) && Number.isInteger(s.floor)) j.strongest = { name: s.name, xp: s.xp, floor: s.floor };
    return j;
  }

  const journeyOf = (run) => { if (!run.journey) run.journey = fresh(); return run.journey; };

  /** The life that ended is added to the game (at the respawn, before its counters start again). */
  function foldLife(run) {
    const j = journeyOf(run);
    Object.keys(LIFE).forEach((k) => { j[LIFE[k]] += run.stats[k] || 0; });
  }

  /** The numbers of the game: the lives that ended plus this one. */
  function totals(run) {
    const out = Object.assign({}, journeyOf(run));
    Object.keys(LIFE).forEach((k) => { out[LIFE[k]] += run.stats[k] || 0; });
    out.deaths = run.deaths;
    return out;
  }

  /** One more of `key` for the game: 'secrets' | 'trapsFound' | 'trapsDisarmed' | 'prisoners'. */
  function count(run, key) {
    journeyOf(run)[key] += 1;
  }

  /** An enemy is defeated (defeat.js, whoever finished it): a boss counts for the life; the one that gives the most XP is the strongest (the first wins a tie). */
  function enemyDefeated(run, enemy) {
    const data = G().EnemiesData[enemy.typeId] || {};
    if (data.boss) run.stats.bosses = (run.stats.bosses || 0) + 1;
    const xp = enemy.xpReward || 0;
    const j = journeyOf(run);
    if (xp > 0 && (!j.strongest || xp > j.strongest.xp)) j.strongest = { name: enemy.name, xp, floor: run.floor };
  }

  /**
   * An action of the hero begins (an attack, an ability, an item used): the damage it does is added up until the next one (an area: all its targets; an
   * ability of several blows: all its blows), for the record of the highest damage. `label`: what the record names ("Whirlwind", "Long Sword").
   */
  function beginHeroAction(run, label) {
    run.heroAction = { label, damage: 0 };
  }

  /** HP the hero took away (combat-engine, the blow of the hero): for the record of the action in progress. */
  function heroDamage(run, amount) {
    if (!run.heroAction || amount <= 0) return;
    run.heroAction.damage += amount;
    const j = journeyOf(run);
    if (!j.bestHit || run.heroAction.damage > j.bestHit.damage) j.bestHit = { damage: run.heroAction.damage, label: run.heroAction.label };
  }

  /** The hero used an active ability of its own (not one an item carries): one use, however many targets. */
  function abilityUsed(run, abilityId) {
    const j = journeyOf(run);
    j.abilities[abilityId] = (j.abilities[abilityId] || 0) + 1;
  }

  /** A blow the hero struck with a weapon (an ability's blow too): one for its type. Shields, fists and throwables do not count. */
  function weaponBlow(run, weapon) {
    if (!weapon || weapon.category !== 'weapon') return; // (a shield is an armour, fists a natural weapon, a throwable a consumable)
    const j = journeyOf(run);
    j.weapons[weapon.id] = (j.weapons[weapon.id] || 0) + 1;
  }

  /** The most used of a tally (`{ id: n }`): `{ id, n }`, or null; a tie goes to the first counted. */
  function favourite(tally) {
    let best = null;
    Object.keys(tally || {}).forEach((id) => { if (!best || tally[id] > best.n) best = { id, n: tally[id] }; });
    return best;
  }

  /** Seconds of the world (6 per turn) as «2h 23m 12s»; from a day on, «3d 4h 12m». */
  function formatTime(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m ${r}s`;
    if (m > 0) return `${m}m ${r}s`;
    return `${r}s`;
  }

  window.Game.Journey = { fresh, clean, foldLife, totals, count, enemyDefeated, beginHeroAction, heroDamage, abilityUsed, weaponBlow, favourite, formatTime };
})();
