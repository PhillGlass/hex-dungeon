/**
 * recruit.js
 *
 * The RECRUITER of the mini towns (roadmap Fase 12): a person from whom a companion can be hired. Its CANDIDATES are creatures marked `recruitable` in
 * data/enemies-data.js (never a boss), all different: Rules.recruit.fromRegion of the region whose town it is and Rules.recruit.fromPrevious of the
 * region before (the last pass's; on the first pass there is none, and they all come from this region). They are drawn the first time the town
 * asks for them and kept with the pass (`recruits` in its record, RunEngine.secretOf), so a death does not change them; one that is hired leaves the
 * list. A candidate costs its XP × Rules.recruit.priceXpFactor, paid once; it becomes the companion next to the character (engine/companion.js; the
 * one there was leaves).
 *
 *   candidates   the candidates of this town (drawn the first time)
 *   price        what a creature costs
 *   hire         HIRE command: a candidate, next to the recruiter, with the gold for it
 *
 * Depends on: run-engine (secretOf), regions, rng, companion, hex-grid, level-model, event-log, entity-model.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;

  const recruitableOf = (region) => Object.keys((region && region.enemies) || {})
    .filter((id) => region.enemies[id] > 0 && G().EnemiesData[id] && G().EnemiesData[id].recruitable && !G().EnemiesData[id].boss);

  /** The candidates of the town of this pass (creature ids), drawn with the run's generator the first time and kept. [] outside a town. */
  function candidates(run) {
    const { Regions, Rng, Rules, EnemiesData } = G();
    if (!Regions.isTown(run.floor)) return [];
    const rec = G().RunEngine.secretOf(run, run.floor);
    if (Array.isArray(rec.recruits)) return rec.recruits.filter((id) => EnemiesData[id]); // (a creature the game no longer knows is left out)
    const visit = Regions.visitOf(run.floor);
    const here = Rng.shuffle(run.rng, recruitableOf(Regions.regionOf(run.floor)));
    const before = visit > 0 ? Rng.shuffle(run.rng, recruitableOf(Regions.regionOf(Regions.firstFloorOf(visit - 1)))) : [];
    const r = Rules.recruit;
    const out = here.slice(0, r.fromRegion);
    before.filter((id) => !out.includes(id)).slice(0, r.fromPrevious).forEach((id) => out.push(id));
    here.filter((id) => !out.includes(id)).slice(0, r.fromRegion + r.fromPrevious - out.length).forEach((id) => out.push(id)); // (none before: all from here)
    rec.recruits = out;
    return out;
  }

  const price = (typeId) => (G().EnemiesData[typeId].xpReward || 0) * G().Rules.recruit.priceXpFactor;

  /** Whether the character stands next to the recruiter. */
  function nextToRecruiter(run) {
    const { HexGrid, Level } = G();
    const c = run.character;
    return HexGrid.neighbors(c.col, c.row).some((n) => { const cell = Level.getCell(run.level, n.col, n.row); return cell && cell.object && cell.object.id === 'recruiter'; });
  }

  /** Why `typeId` cannot be hired now, or null. */
  function blocker(run, typeId) {
    if (run.status !== 'playing' || run.mode === 'combat') return 'Not now';
    if (!candidates(run).includes(typeId) || !nextToRecruiter(run)) return 'Not here';
    if ((run.character.gold || 0) < price(typeId)) return 'Not enough gold';
    return null;
  }

  /** HIRE: the candidate `typeId` is paid for and becomes the companion; it leaves the list. */
  function hire(run, typeId) {
    const reason = blocker(run, typeId);
    if (reason) return { ok: false, reason };
    const cost = price(typeId);
    run.character.gold -= cost;
    const rec = G().RunEngine.secretOf(run, run.floor);
    rec.recruits = rec.recruits.filter((id) => id !== typeId);
    const companion = G().Companion.join(run, typeId, { silent: true });
    G().Events.log(run, `${companion.name} joins you for ${cost} gold.`, 'good');
    return { ok: true, companion };
  }

  window.Game.Recruit = { candidates, price, blocker, hire };
  window.Game.Commands = Object.assign(window.Game.Commands || {}, { hire });
})();
