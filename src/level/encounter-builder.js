/**
 * encounter-builder.js
 *
 * What an ENCOUNTER is made of (design-doc §9 «Popolazione», roadmap-specs B.9 step 8): a coherent group of creatures composed from
 * their data, not creatures drawn one by one. Pure: it knows the enemy data and the pool it is given, not the map (placing an encounter
 * is level/level-generator.js's job). Randomness only through the Rng passed in.
 *
 *   compose(rng, pool, kind, opts) → [enemyId, …] (the leader first), or [] when the pool has no leader for that kind
 *
 *   pool   the creatures that may appear, with their weight: [{ id, weight }] (a region's `enemies`, level/regions.js)
 *   kind   'solitary'  a leader that can stand alone (`packSize.min = 1`), by itself
 *          'group'     any leader, with `randInt(packSize)` creatures in all
 *          'camp'      a pack leader (`packSize.max ≥ 3`), with `packSize.max + 1 … min(2·packSize.max, campMax)` creatures
 *          'escort'    `opts.leader` (a boss) with `randInt(escort.size)` creatures around it, drawn by its `escort.packWith`
 *   opts   { campMax, leader (escort), maxSize (a cap on the whole encounter, e.g. a secret area) }
 *
 * The rules (design-doc §9):
 *   1. the leader is drawn by weight among the `core` of the pool that the kind admits;
 *   2. the size comes from the leader (or from the kind);
 *   3. every other place is drawn by weight among the creatures that may go with the leader — its family (`packWith: 'family'`) or only its
 *      own kind (`'species'`) — that are `core` or `member`, or `support` when the encounter will have at least `minCompanions` others,
 *      and none beyond its `maxPerEncounter`. The check is on the size of the encounter, not on the order of the places. With no creature
 *      left that may go, the encounter stays smaller (and a support it no longer has company for leaves it).
 *
 * Depends on: data/enemies-data.js, engine/rng.js.
 */

window.Game = window.Game || {};

(function () {
  const data = (id) => window.Game.EnemiesData[id];

  /** Whether creature `d` (data) may open an encounter of `kind`. */
  function canLead(d, kind) {
    if (!d || d.role !== 'core' || !d.packSize) return false;
    if (kind === 'solitary') return d.packSize.min <= 1;
    if (kind === 'camp') return d.packSize.max >= 3;
    return true;
  }

  /** Whether `d` may go with `leader` (data) when the companions follow `packWith`. */
  function goesWith(d, leader, packWith) {
    if (!d || !d.role || d.summon) return false;
    if (Array.isArray(packWith)) return packWith.includes(d.family); // the families it goes with (orcs and their goblins; the ogre's orcs)
    return packWith === 'family' ? d.family === leader.family : d.id === leader.id;
  }

  /** Whether `d` may take one more place in an encounter of `size` creatures that already counts `count` of its kind. */
  function admitted(d, size, count) {
    if (d.maxPerEncounter !== undefined && count >= d.maxPerEncounter) return false;
    if (d.role === 'support') return size - 1 >= (d.minCompanions || 0);
    return d.role === 'core' || d.role === 'member';
  }

  /** The leader and the size the kind gives, or null. */
  function leaderAndSize(rng, pool, kind, opts) {
    const Rng = window.Game.Rng;
    if (kind === 'escort') {
      const leader = data(opts.leader);
      if (!leader) return null;
      const size = leader.escort ? Rng.randInt(rng, leader.escort.size.min, leader.escort.size.max) : 0;
      return { leader, size: 1 + size, packWith: (leader.escort && leader.escort.packWith) || 'family' };
    }
    const leaders = pool.filter((p) => canLead(data(p.id), kind));
    if (leaders.length === 0) return null;
    const leader = data(Rng.weighted(rng, leaders, (p) => p.weight).id);
    const ps = leader.packSize;
    let size = 1;
    if (kind === 'group') size = Rng.randInt(rng, ps.min, ps.max);
    else if (kind === 'camp') size = Rng.randInt(rng, ps.max + 1, Math.max(ps.max + 1, Math.min(2 * ps.max, opts.campMax || 2 * ps.max)));
    return { leader, size, packWith: leader.packWith || 'species' };
  }

  function compose(rng, pool, kind, opts) {
    const o = opts || {};
    const start = leaderAndSize(rng, pool, kind, o);
    if (!start) return [];
    const { leader, packWith } = start;
    const size = o.maxSize ? Math.min(start.size, o.maxSize) : start.size;
    const ids = [leader.id];
    const counts = { [leader.id]: 1 };
    while (ids.length < size) {
      const candidates = pool.filter((p) => { const d = data(p.id); return goesWith(d, leader, packWith) && admitted(d, size, counts[p.id] || 0); });
      if (candidates.length === 0) break;
      const id = window.Game.Rng.weighted(rng, candidates, (p) => p.weight).id;
      ids.push(id);
      counts[id] = (counts[id] || 0) + 1;
    }
    // the check is on the size it really has: a support left without its company goes too (and again, if that leaves another one short)
    let out = ids;
    for (;;) {
      const kept = out.filter((id, i) => i === 0 || data(id).role !== 'support' || out.length - 1 >= (data(id).minCompanions || 0));
      if (kept.length === out.length) return out;
      out = kept;
    }
  }

  window.Game.EncounterBuilder = { compose, canLead };
})();
