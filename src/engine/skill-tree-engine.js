/**
 * skill-tree-engine.js
 *
 * The rules of the skill tree (design-doc §6, catalog C.3) over the nodes of data/skill-tree-data.js:
 *   - the level of a node is its distance from the origin, `max(|col|, |row|)`;
 *   - a node can be LEARNED (is acquirable) if it is on level 1, or if one of its 8 neighbours of the SAME branch is already learned
 *     (the branches never touch each other);
 *   - what the panel shows of a node: 'learned', 'acquirable', 'dim' (not acquirable, but next to an acquirable one: the only band at 50%),
 *     or 'hidden'.
 * `learnSkill` is the command (spending one skill point, at no time cost, also in combat): the learned abilities are `character.skills`,
 * saved with the hero (engine/run-snapshot.js).
 *
 * Depends on: data/skill-tree-data.js, data/abilities-data.js, stats-engine, event-log.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const nodes = () => G().SkillTreeData.nodes;
  let index = null;
  let indexedFor = null;

  /** The node of an ability (null if it is not in the tree). */
  function nodeOf(abilityId) {
    if (indexedFor !== nodes()) {
      index = {};
      nodes().forEach((n) => { index[n.abilityId] = n; });
      indexedFor = nodes();
    }
    return index[abilityId] || null;
  }

  const levelOf = (node) => Math.max(Math.abs(node.col), Math.abs(node.row));

  /** The nodes of the same branch around `node` (8 neighbours, diagonals included). */
  function neighbours(node) {
    return nodes().filter((n) => n !== node && n.branch === node.branch && Math.abs(n.col - node.col) <= 1 && Math.abs(n.row - node.row) <= 1);
  }

  const learned = (entity) => entity.skills || [];
  const isLearned = (entity, abilityId) => learned(entity).includes(abilityId);

  /** True if the node of `abilityId` can be learned now (whether there are points is another question). */
  function isAcquirable(entity, abilityId) {
    const node = nodeOf(abilityId);
    if (!node || isLearned(entity, abilityId)) return false;
    if (levelOf(node) === 1) return true;
    return neighbours(node).some((n) => isLearned(entity, n.abilityId));
  }

  /** How the panel shows the node of `abilityId`: 'learned' | 'acquirable' | 'dim' | 'hidden'. */
  function visibility(entity, abilityId) {
    const node = nodeOf(abilityId);
    if (!node) return 'hidden';
    if (isLearned(entity, abilityId)) return 'learned';
    if (isAcquirable(entity, abilityId)) return 'acquirable';
    return neighbours(node).some((n) => isAcquirable(entity, n.abilityId)) ? 'dim' : 'hidden';
  }

  /** True when there are points to spend and something to spend them on (the dot on the Ability tab, design-doc §10). */
  const canLearnSomething = (entity) => (entity.points ? entity.points.skill : 0) > 0 && nodes().some((n) => isAcquirable(entity, n.abilityId));

  /** The learned ids that still exist in the tree, without repeats (what a saved hero is trusted with). */
  function validIds(ids) {
    if (!Array.isArray(ids)) return [];
    const seen = new Set();
    return ids.filter((id) => typeof id === 'string' && !!nodeOf(id) && !!G().AbilitiesData[id] && !seen.has(id) && seen.add(id));
  }

  /**
   * LEARN_SKILL: one skill point on the node of `abilityId`. No time is spent and it is allowed in combat (design-doc §7). What it adds to the
   * maximums (Toughness, Arcane Reserve) also goes to the current HP and Mana, as with attribute points.
   */
  function learnSkill(run, abilityId) {
    const { Stats, Events, AbilitiesData } = G();
    const c = run.character;
    const fail = (reason) => ({ ok: false, reason });
    if (run.status !== 'playing' || !c.alive) return fail('Not now');
    if (!nodeOf(abilityId) || !AbilitiesData[abilityId]) return fail('Unknown ability');
    if (isLearned(c, abilityId)) return fail('Already learned');
    if (!c.points || c.points.skill <= 0) return fail('No skill points');
    if (!isAcquirable(c, abilityId)) return fail('Not reachable yet');
    if (!Array.isArray(c.skills)) c.skills = [];
    Stats.growWith(c, () => { c.skills.push(abilityId); c.points.skill -= 1; });
    Events.log(run, `You learn ${AbilitiesData[abilityId].name}. ${c.points.skill} skill point${c.points.skill === 1 ? '' : 's'} left.`, 'good');
    return { ok: true };
  }

  /**
   * Gives a saved hero its learned abilities (`ids`): those that still exist in the tree. An ability taken out of the tree gives its skill point
   * back (the tree changes while the game is made: a point is never lost); one whose id changed (SkillTreeData.renamed) is kept under the new id.
   * Its `points` must already be set. Returns the points given back.
   */
  function restoreSkills(character, ids) {
    const renamed = G().SkillTreeData.renamed || {};
    ids = Array.isArray(ids) ? ids.map((id) => renamed[id] || id) : ids; // (an id that changed: the same node, kept)
    const kept = validIds(ids);
    const gone = new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string' && !kept.includes(id)));
    character.skills = kept;
    if (gone.size > 0 && character.points) character.points.skill = (character.points.skill || 0) + gone.size;
    return gone.size;
  }

  window.Game.SkillTree = { nodeOf, levelOf, neighbours, isLearned, isAcquirable, visibility, canLearnSomething, validIds, restoreSkills, learnSkill };
  window.Game.Commands = Object.assign(window.Game.Commands || {}, { learnSkill });
})();
