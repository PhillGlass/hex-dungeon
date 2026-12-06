/**
 * progression.js
 *
 * XP, levels and the points they give (design-doc §7): how much XP a level needs, awarding XP, and spending the points of attribute. Shared by
 * the engines that give XP (kills, stairs) and ui/hud.js (the XP bar), so there is exactly one definition of each.
 *
 * Every level above the first gives 2 attribute points and 1 skill point, nothing else (no HP or Mana: those come from the attributes and the
 * bonuses; a point on Constitution or Intelligence raises the current HP or Mana with the maximum, engine/stats-engine.js `growWith`). Points are in `character.points` ({ attribute, skill }) and, like
 * the attributes they raise (`character.base`), belong to the hero: they stay after a death and are saved with it. Attribute points are spent
 * at any time, even in combat, and for nothing. The skill points are spent in the skill tree (Fase 5).
 * Depends on: event-log.js, stats-engine.js, rules-data.js.
 */

window.Game = window.Game || {};

(function () {
  const G = () => window.Game;
  const ATTRIBUTES = ['strength', 'agility', 'constitution', 'intelligence'];
  const LABELS = { strength: 'Strength', agility: 'Agility', constitution: 'Constitution', intelligence: 'Intelligence' };

  /** XP needed to go from level L to the next: 60·L (design-doc §7). */
  function xpNeededForLevel(level) {
    return level * G().Rules.xpPerLevelFactor;
  }

  /** Gives the character `amount` XP, with the level-ups it causes, and records the floating labels ("+N XP", "Level N!") above it. */
  function awardXp(run, amount) {
    if (amount <= 0) return;
    const { Events, Rules, Stats } = G();
    const character = run.character;
    character.xp += amount;
    Events.log(run, `You gain ${amount} XP.`, 'good');
    const { col, row } = character;
    Events.fx(run, { type: 'float', col, row, label: `+${amount} XP`, color: Rules.ui.xpFloatColor });
    let leveled = false;
    while (character.xp >= xpNeededForLevel(character.level)) {
      character.xp -= xpNeededForLevel(character.level);
      Stats.growWith(character, () => { character.level += 1; });
      character.points.attribute += Rules.attrPointsPerLevel;
      character.points.skill += Rules.skillPointsPerLevel;
      leveled = true;
      Events.log(run, `Level up! You are now level ${character.level}: +${Rules.attrPointsPerLevel} attribute points, +${Rules.skillPointsPerLevel} skill point.`, 'good');
    }
    // One label for the whole gain, after the XP one (several levels at once show the final level)
    if (leveled) Events.fx(run, { type: 'float', col, row, label: `Level ${character.level}!`, color: Rules.ui.levelUpFloatColor }); // (after the XP: the labels of one cell follow one another, main.js)
  }

  /** SPEND_POINT: one attribute point on `attribute`, for good. Allowed whenever the character is alive and the game is being played. */
  function spendAttributePoint(run, attribute) {
    const { Events, Stats } = G();
    const character = run.character;
    if (run.status !== 'playing' || !character.alive || !ATTRIBUTES.includes(attribute) || character.points.attribute <= 0) return { ok: false };
    const before = character.base[attribute];
    Stats.growWith(character, () => { character.base[attribute] += 1; character.points.attribute -= 1; });
    Events.log(run, `${LABELS[attribute]} ${before} \u2192 ${before + 1}. ${character.points.attribute} attribute point${character.points.attribute === 1 ? '' : 's'} left.`, 'good');
    return { ok: true };
  }

  window.Game.Progression = { ATTRIBUTES, xpNeededForLevel, awardXp, spendAttributePoint };
  window.Game.Commands = Object.assign(window.Game.Commands || {}, { spendAttributePoint });
})();
