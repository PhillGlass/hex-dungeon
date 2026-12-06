/**
 * rng.js
 *
 * The single source of randomness for every engine and generator
 * (engine-spec §8). Algorithm: mulberry32. The generator state is a plain
 * object `{ s }` that lives inside the run state, so it serializes with
 * everything else and a saved run resumes with the exact same sequence.
 *
 * Does NOT choose seeds (that is orchestration: main.js) and is not used by
 * cosmetic effects (particles, sprite jitter), which may use Math.random.
 * Depends on nothing.
 */

window.Game = window.Game || {};

(function () {
  /** Creates a generator state from an integer seed. */
  function create(seed) {
    return { s: seed >>> 0 };
  }

  /** Next float in [0, 1). Advances the state. */
  function rand(rng) {
    rng.s = (rng.s + 0x6D2B79F5) >>> 0;
    let t = rng.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [min, max], both inclusive. */
  function randInt(rng, min, max) {
    return min + Math.floor(rand(rng) * (max - min + 1));
  }

  /** True with probability `p` (0..1). */
  function chance(rng, p) {
    return rand(rng) < p;
  }

  /** Random element of a non-empty array. */
  function pick(rng, array) {
    return array[Math.floor(rand(rng) * array.length)];
  }

  /**
   * Weighted pick. `entries` is an array; `weightOf(entry)` returns its
   * non-negative weight. Returns undefined if the total weight is 0.
   */
  function weighted(rng, entries, weightOf) {
    let total = 0;
    entries.forEach((e) => { total += weightOf(e); });
    if (total <= 0) return undefined;
    let roll = rand(rng) * total;
    for (let i = 0; i < entries.length; i++) {
      roll -= weightOf(entries[i]);
      if (roll < 0) return entries[i];
    }
    return entries[entries.length - 1];
  }

  /** In-place Fisher-Yates shuffle. Returns the same array. */
  function shuffle(rng, array) {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(rand(rng) * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
  }

  /** Rolls `{ count, sides, bonus? }` (e.g. 1d6+1). Returns the total including the fixed bonus. */
  function rollDice(rng, { count, sides, bonus }) {
    let total = bonus || 0;
    for (let i = 0; i < count; i++) total += 1 + Math.floor(rand(rng) * sides);
    return total;
  }

  /**
   * Next id for something created at runtime: `prefix-N`, N from the run's
   * own counter (`run.seq`), never from Date.now() or Math.random().
   */
  function nextId(run, prefix) {
    run.seq += 1;
    return prefix + '-' + run.seq;
  }

  window.Game.Rng = { create, rand, randInt, chance, pick, weighted, shuffle, rollDice, nextId };
})();
