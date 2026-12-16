/**
 * abilities-data.js
 *
 * Pure data: every ability (catalog C.2, design-doc §6): the 64 of the skill tree (16 per attribute) and those only enemies use.
 * Martial abilities and spells are the same thing. What an ability IS lives here; where it sits in the tree is in skill-tree-data.js.
 *
 *   attr          the associated attribute: the branch, the `mod` of its numbers, of its Mana cost and of its cooldown ('strength'…)
 *   kind          'active' | 'passive'
 *   mana          base Mana cost (it grows with the modifier of `attr`: engine/ability-engine.js manaCost; `manaFixed: true` keeps it); seconds: a number, or 'weapon' | 'weapon+N' | 'weapon-N' | 'shield' | 'shield+N' | 'path' | 'both-1' (C.2 notation)
 *   cooldown      in combat turns; concentration: true if it is kept by concentrating
 *   target        'self' | 'enemy' | 'ally' | 'cell'; range (cells, or 'weapon'); minRange (cells, default 1: not closer than that); needsLoS; area ({ radius, center } | 'cone'); noDodge
 *   requires      what the hands or the Body must hold (engine/requirements.js): 'melee', 'lightMelee', 'twoLight', 'twoHanded', 'shield',
 *                 'ranged:N', 'blunt', 'noArmor', 'concealingCell'
 *   passive       for a passive: the bonuses it gives, each with an optional `when` (a requirement), read by engine/stats-engine.js
 *   reaction      for a passive that answers an event (Riposte)
 *   enemyOnly     no node in the tree (the enemies use it); granted: carried by an item (`abilities: [{ abilityId, trigger, chance? }]` of the item)
 *   icon, description (game text, English)
 *
 * `effects` (at the end) say what an active ability does (engine/effects-engine.js). Numeric values that grow with the
 * attribute are written `{ base, coeff, attr }`: `max(0, floor(base + coeff·mod))` (roadmap-specs A.5). A `summon` may carry `scaling`
 * ({ attribute: points per point of the caster's modifier }): what the summoned creature gains from its summoner.
 * What an ability does to a creature that is not a blow (a negative status, a push, a fall, a grab, a broken concentration) takes the OPPOSED
 * TEST (design-doc §6): the attribute of the ability against the one that resists it; `contestBonus` is the ability's power (+ easier; no ability is made harder),
 * `defense` on a status effect names another resisting attribute than the status's own (Curse: Intelligence). A status effect with `chance` is
 * a plain probability instead: only what natural weapons carry (Infection, Venom), whose chance is the item's.
 * Plain data only: depends on nothing.
 */

window.Game = window.Game || {};

(function () {
  const A = {};
  const add = (id, name, attr, props) => { A[id] = Object.assign({ id, name, attr, kind: 'active', concentration: false }, props); };
  const passive = (id, name, attr, bonuses, icon, description) => add(id, name, attr, { kind: 'passive', passive: bonuses, icon, description });

  // --- Strength ---------------------------------------------------------------------------------------------------------------------------------------
  add('power_strike', 'Power Strike', 'strength', { mana: 3, seconds: 'weapon', cooldown: 2, target: 'enemy', range: 'weapon', needsLoS: true, requires: 'melee', icon: 'GiPunchBlast', description: 'An attack with your Hand 1 weapon dealing {mult} damage.' });
  add('shield_bash', 'Shield Bash', 'strength', { mana: 4, seconds: 'shield', cooldown: 4, target: 'enemy', range: 1, needsLoS: true, requires: 'shield', icon: 'GiShieldBash', description: 'Strike with your shield (shield damage + {bonus}). May push the target back a cell ({test:push}), without knocking it down.' });
  add('war_cry', 'War Cry', 'strength', { mana: 4, seconds: 1, cooldown: 5, concentration: true, target: 'self', icon: 'GiShouting', description: 'While you keep concentrating, your attacks deal {status:fury} more damage.' });
  add('cleave', 'Cleave', 'strength', { mana: 5, seconds: 'weapon+1', cooldown: 4, target: 'enemy', range: 'weapon', needsLoS: true, requires: 'melee', icon: 'GiSwordSlice', description: 'Strike an enemy with your Hand 1 weapon (weapon damage + {bonus}); the blow carries on to up to {chain.targets} more enemies, each within {chain.radius} cells of the last, for {chain.fraction} of the roll.' });
  add('guard_stance', 'Guard Stance', 'strength', { mana: 4, seconds: 1, cooldown: 6, concentration: true, target: 'self', requires: 'shield', icon: 'GiCheckedShield', description: 'While you keep concentrating, you absorb {status:guard_stance} more damage.' });
  passive('parry', 'Parry', 'strength', [{ bonuses: { absorb: 1 }, when: 'meleeWeapon' }, { bonuses: { absorb: 1 }, when: 'twoHanded' }], 'GiSwordClash', 'Passive: +{passive} absorption while you wield a melee weapon in Hand 1, +{passive2} more if it is two-handed.');
  add('crushing_blow', 'Crushing Blow', 'strength', { mana: 7, seconds: 'weapon+2', cooldown: 6, target: 'enemy', range: 'weapon', needsLoS: true, requires: 'melee', icon: 'GiSwordsPower', description: 'An attack with your Hand 1 weapon dealing {mult} damage. May stun the target for {turns:stunned} turn ({test:stunned}).' });
  add('charge', 'Charge', 'strength', { mana: 5, seconds: 'path', cooldown: 6, target: 'enemy', range: 6, needsLoS: true, requires: 'melee', icon: 'GiChargingBull', description: 'Rush {charge.minCells} to {charge.maxCells} cells at an enemy and strike it with your Hand 1 weapon. The longer the run, the harder the blow (up to + {run:bonus} at {charge.maxCells} cells) and the likelier it pushes the target back ({run:push} a cell, {test:push}).' });
  passive('broad_shoulders', 'Broad Shoulders', 'strength', [{ bonuses: { standFirm: 0.25 } }], 'GiWeightLiftingUp', 'Passive: whoever tries to push you, knock you down or grab you has {passive} less chance to succeed.');
  // A counter (design-doc §6): the blow lands on the shield, the foe is off balance; `counterMult` of a normal blow. One counter per enemies' turn, Riposte's too.
  add('retaliation', 'Retaliation', 'strength', { kind: 'passive', passive: [], reaction: 'shield_counter', counterMult: 0.5, requires: 'shield', icon: 'GiRiposte', description: 'Passive: when an enemy within reach of your Hand 1 weapon hits you with a blow, you strike back at once with that weapon, for {counter} of its damage. One counter per enemy turn, Riposte included.' });
  add('topple', 'Topple', 'strength', { mana: 6, seconds: 'shield+2', cooldown: 8, target: 'enemy', range: 1, needsLoS: true, requires: 'shield', icon: 'GiFallDown', description: 'Strike with your shield (shield damage + {bonus}) and try to knock the target to the ground ({test:knockdown}).' });
  add('intimidating_roar', 'Intimidating Roar', 'strength', { mana: 6, seconds: 3, cooldown: 8, target: 'self', area: { radius: 2, center: false }, icon: 'GiScreaming', description: 'Enemies within {radius} cells may become frightened for {turns:frightened} turns ({test:frightened}).' });
  add('executioner_strike', "Executioner's Strike", 'strength', { mana: 8, seconds: 'weapon+2', cooldown: 9, target: 'enemy', range: 'weapon', needsLoS: true, requires: 'melee', icon: 'GiGuillotine', description: 'A heavy blow with your Hand 1 weapon dealing {mult} damage, {mult:below} to a target below {below} HP.' });
  add('whirlwind', 'Whirlwind', 'strength', { mana: 8, seconds: 'weapon+2', cooldown: 10, target: 'self', area: { radius: 1, center: false }, requires: 'twoHanded', icon: 'GiWhirlwind', description: 'Strike every adjacent enemy {hits} times with your two-handed weapon (weapon damage + {bonus} each).' });
  add('overhead_smash', 'Overhead Smash', 'strength', { mana: 7, seconds: 'weapon+1', cooldown: 8, target: 'enemy', range: 'weapon', needsLoS: true, requires: 'twoHanded', icon: 'GiHammerDrop', description: 'A crushing two-handed blow dealing {mult} damage (weapon damage + {bonus}) that ignores the target\'s absorption.' });
  passive('two_handed_mastery', 'Two-Handed Mastery', 'strength', [{ bonuses: { blowMult: 1.15 }, when: 'twoHanded' }], 'GiBroadsword', 'Passive: your blows deal {passive} more damage while you wield a two-handed weapon.');

  // --- Agility ------------------------------------------------------------------------------------------------------------------------------------------
  add('dash', 'Dash', 'agility', { mana: 2, seconds: 1, cooldown: 3, target: 'cell', range: 3, needsLoS: true, icon: 'GiSprint', description: 'Move in an instant to a free cell, ignoring the terrain on the way.' });
  add('swift_strike', 'Swift Strike', 'agility', { mana: 2, seconds: 'weapon-1', cooldown: 2, target: 'enemy', range: 'weapon', needsLoS: true, requires: 'lightMelee', icon: 'GiQuickSlash', description: 'A quick strike with your light Hand 1 weapon (weapon damage + {bonus}). May make the target bleed for {turns:bleeding} turns: {status:bleeding} damage each turn ({test:bleeding}).' });
  add('cat_reflexes', 'Cat Reflexes', 'agility', { mana: 3, seconds: 1, cooldown: 4, concentration: true, target: 'self', icon: 'GiCat', description: 'While you concentrate, you dodge {status:cat_reflexes} more often, and your dodge can go {status2:cat_reflexes} past its usual limit.' });
  add('thrown_dagger', 'Thrown Dagger', 'agility', { mana: 2, seconds: 2, cooldown: 1, target: 'enemy', range: 4, needsLoS: true, icon: 'GiThrownDaggers', description: 'Throw a knife for {amount} piercing damage. May cripple the target for {turns:crippled} turns: every step takes {status:crippled} longer and it dodges {status2:crippled} less ({test:crippled}).' });
  passive('dual_wielding', 'Dual Wielding', 'agility', [{ bonuses: { offhandSeconds: -2 }, when: 'twoLight' }], 'GiCrossedSwords', 'Passive: with a light weapon in each hand, an attack with Hand 2 right after one with Hand 1 takes {passive} s, never under 1 s.');
  add('twin_strike', 'Twin Strike', 'agility', { mana: 4, seconds: 'both-1', cooldown: 3, target: 'enemy', range: 'weapon', needsLoS: true, requires: 'twoLight', icon: 'GiDaggers', description: 'Strike with both light weapons in a single blow, absorbed once (both weapons\' damage + {bonus}). May leave the target exposed for {turns:exposed} turns: {status:exposed} less absorption ({test:exposed}).' });
  passive('evasion', 'Evasion', 'agility', [{ bonuses: { dodge: 0.05 }, when: 'noHeavyArmor' }], 'GiDodging', 'Passive: you dodge {passive} more often, unless you wear heavy armor.');
  add('aimed_shot', 'Aimed Shot', 'agility', { mana: 3, seconds: 'weapon+1', cooldown: 3, target: 'enemy', range: 'weapon', needsLoS: true, requires: 'ranged:1', icon: 'GiTargetArrows', description: 'A precise shot with your ranged weapon that ignores absorption (weapon damage + {bonus}). May cripple the target for {turns:crippled} turns: every step takes {status:crippled} longer and it dodges {status2:crippled} less ({test:crippled}).' });
  passive('quick_draw', 'Quick Draw', 'agility', [{ bonuses: { quickSlotSeconds: 1 } }], 'GiCowboyHolster', 'Passive: whatever you take or use from a quick slot takes {passive} second less, never under 1: wielding a weapon or a shield, drinking a potion, throwing, using a wand.');
  add('blade_dance', 'Blade Dance', 'agility', { mana: 5, seconds: 'weapon+1', cooldown: 5, target: 'self', area: { radius: 1, center: false }, requires: 'lightMelee', icon: 'GiSpinningBlades', description: 'Strike every adjacent enemy with your light Hand 1 weapon (weapon damage + {bonus}). May make those you wound bleed for {turns:bleeding} turns: {status:bleeding} damage each turn ({test:bleeding}).' });
  add('riposte', 'Riposte', 'agility', { kind: 'passive', passive: [], reaction: 'riposte', requires: 'melee', icon: 'GiBackstab', description: 'Passive: when you dodge a melee attack, you strike back with your Hand 1 melee weapon at no time cost. One counter per enemy turn, Retaliation included.' });
  add('vital_strike', 'Vital Strike', 'agility', { mana: 4, seconds: 'weapon+1', cooldown: 6, target: 'enemy', range: 'weapon', needsLoS: true, requires: 'lightMelee', icon: 'GiSwordWound', description: 'Strike with your light Hand 1 weapon for the maximum of its dice (weapon damage + {bonus}). May leave the target exposed for {turns:exposed} turns: {status:exposed} less absorption ({test:exposed}).' });
  add('hide', 'Hide', 'agility', { mana: 3, seconds: 2, cooldown: 8, target: 'self', requires: 'concealingCell', icon: 'GiHoodedFigure', description: 'Slip out of sight in a concealing cell, until you attack, move or are hurt. Your first weapon attack from hiding deals the maximum of its dice.' });
  add('caltrops', 'Caltrops', 'agility', { mana: 4, seconds: 2, cooldown: 6, target: 'cell', range: 3, needsLoS: true, area: { radius: 1, center: true }, icon: 'GiCaltrops', description: 'Scatter spikes over a cell and its neighbors for {cell_effect.turns} turns. Enemies that enter it or start their turn there take {cell_damage} piercing damage, which ignores absorption, and may be slowed for {turns:slowed} turn: every action takes {status:slowed} longer ({test:slowed}).' });
  add('multishot', 'Multishot', 'agility', { mana: 5, seconds: 'weapon+2', cooldown: 5, target: 'enemy', targets: 3, range: 'weapon', needsLoS: true, requires: 'ranged:3', icon: 'GiArrowCluster', description: 'Fire {volley.shots} arrows, each at a target you choose, the same one too: weapon damage + {bonus} each.' });
  add('steady_aim', 'Steady Aim', 'agility', { mana: 4, seconds: 1, cooldown: 5, concentration: true, target: 'self', icon: 'GiBullseye', description: 'While you concentrate, your attacks with a ranged weapon deal {status:steady_aim} more damage.' });

  // --- Constitution ---------------------------------------------------------------------------------------------------------------------------------
  add('life_breath', 'Life Breath', 'constitution', { mana: 4, seconds: 2, cooldown: 3, target: 'self', icon: 'GiHealing', description: 'Recover {amount} HP.' });
  passive('toughness', 'Toughness', 'constitution', [{ bonuses: { maxHp: { base: 3, coeff: 0.5, attr: 'constitution' } } }], 'GiStrong', 'Passive: your maximum HP grows by {passive}.');
  add('stone_skin', 'Stone Skin', 'constitution', { mana: 3, seconds: 1, cooldown: 4, concentration: true, target: 'self', icon: 'GiStoneSphere', description: 'While you concentrate, you absorb {status:stone_skin} more damage.' });
  passive('second_chance', 'Second Chance', 'constitution', [{ bonuses: { lastStand: 1 } }], 'GiHeartBeats', 'Passive: once per fight, a blow that would kill you leaves you for dead instead: enemies leave you alone, and at the start of your turn you come to with {rule:lastStandHp} HP, on the ground.');
  passive('thick_hide', 'Thick Hide', 'constitution', [{ bonuses: { absorb: 2 }, when: 'noArmor' }], 'GiRockGolem', 'Passive: you absorb {passive} more damage while you wear no armor.');
  add('concussive_blow', 'Concussive Blow', 'constitution', { mana: 5, seconds: 'weapon+1', cooldown: 4, target: 'enemy', range: 'weapon', needsLoS: true, requires: 'blunt', icon: 'GiKnockout', description: 'Strike with your blunt weapon (weapon damage + {bonus}). May stun the target for {turns:stunned} turn ({test:stunned}).' });
  add('regeneration', 'Regeneration', 'constitution', { mana: 5, seconds: 2, cooldown: 7, concentration: true, target: 'self', icon: 'GiHeartPlus', description: 'While you concentrate, you recover {status:regeneration} HP at the start of each of your turns.' });
  passive('focused_mind', 'Focused Mind', 'constitution', [{ bonuses: { concentrationHold: 0.15 } }], 'GiMeditation', 'Passive: {passive} more chance to keep a concentration when you are hurt.');
  add('thunder_wave', 'Thunder Wave', 'constitution', { mana: 5, seconds: 'weapon+1', cooldown: 5, target: 'self', area: { radius: 1, center: false }, requires: 'blunt', icon: 'GiSoundWaves', description: 'Strike every adjacent enemy with your blunt weapon (weapon damage + {bonus}). May push them back a cell and knock them down ({test:push}).' });
  add('iron_body', 'Iron Body', 'constitution', { mana: 5, seconds: 1, cooldown: 6, concentration: true, target: 'self', requires: 'noArmor', icon: 'GiMuscularTorso', description: 'While you concentrate, you absorb {status:iron_body} more damage.' });
  passive('hardened_skin', 'Hardened Skin', 'constitution', [{ bonuses: { resist: { slashing: 0.15, piercing: 0.15, blunt: 0.15 } }, when: 'noArmor' }], 'GiStoneBlock', 'Passive: +{passive} resistance to slashing, piercing and blunt damage while you wear no armor.');
  add('purify', 'Purify', 'constitution', { mana: 5, seconds: 2, cooldown: 8, target: 'self', icon: 'GiWaterDrop', description: 'Remove from yourself: {cleanse}.' });
  add('elemental_ward', 'Elemental Ward', 'constitution', { mana: 6, seconds: 1, cooldown: 7, concentration: true, target: 'self', icon: 'GiMagicShield', description: 'While you concentrate, you resist fire, cold, lightning and acid by {status:elemental_ward}.' });
  passive('iron_will', 'Iron Will', 'constitution', [{ bonuses: { contestDefense: 0.1 } }], 'GiHeartShield', 'Passive: whoever tries to stun, hold, scare, push or otherwise hinder you has {passive} less chance to succeed.');
  add('earthquake', 'Earthquake', 'constitution', { mana: 7, seconds: 'weapon+2', cooldown: 9, target: 'self', area: 'cone', requires: 'blunt', icon: 'GiEarthCrack', description: 'Smash the ground: strike every enemy in the cone with your blunt weapon (weapon damage + {bonus}). May knock them down ({test:prone}).' });
  add('stonefist', 'Stonefist', 'constitution', { mana: 6, seconds: 'weapon+1', cooldown: 5, target: 'enemy', range: 'weapon', needsLoS: true, requires: 'blunt', icon: 'GiFist', description: 'A crushing blow with your blunt weapon (weapon damage + {bonus}).' });

  // --- Intelligence ---------------------------------------------------------------------------------------------------------------------------------
  add('arcane_bolt', 'Arcane Bolt', 'intelligence', { mana: 3, seconds: 3, cooldown: 1, target: 'enemy', range: 5, needsLoS: true, noDodge: true, icon: 'GiBoltSpellCast', description: 'Deals {amount} arcane damage. It cannot be dodged and ignores absorption.' });
  add('fireball', 'Fireball', 'intelligence', { mana: 7, seconds: 4, cooldown: 4, target: 'cell', range: 5, needsLoS: true, area: { radius: 1, center: true }, icon: 'GiFireball', description: 'Deals {amount} fire damage to everything in the area. May set them ablaze for {turns:burning} turns: {status:burning} fire damage each turn ({test:burning}).' });
  add('frost_bolt', 'Frost Bolt', 'intelligence', { mana: 4, seconds: 3, cooldown: 2, target: 'enemy', range: 5, needsLoS: true, icon: 'GiIceBolt', description: 'Deals {amount} cold damage. May slow the target for {turns:slowed} turns: every action takes {status:slowed} longer ({test:slowed}).' });
  passive('arcane_reserve', 'Arcane Reserve', 'intelligence', [{ bonuses: { maxMana: { base: 5, coeff: 0.5, attr: 'intelligence' } } }], 'GiPotionBall', 'Passive: your maximum Mana grows by {passive}.');
  add('scorched_earth', 'Scorched Earth', 'intelligence', { mana: 5, seconds: 3, cooldown: 6, target: 'cell', range: 4, needsLoS: true, area: { radius: 1, center: true }, icon: 'GiFireZone', description: 'Sets the area ablaze for {cell_effect.turns} turns. Enemies that enter it or start their turn there may catch fire for {turns:burning} turns: {status:burning} fire damage each turn ({test:burning}). Water does not burn.' });
  add('lightning_arc', 'Lightning Arc', 'intelligence', { mana: 5, seconds: 3, cooldown: 3, target: 'enemy', range: 5, needsLoS: true, icon: 'GiLightningArc', description: 'Deals {amount} lightning damage, then leaps to up to {chain.targets} more enemies, each within {chain.radius} cells of the last, for {chain.fraction} of the roll. Everyone hit may be stunned for {turns:stunned} turn ({test:stunned}).' });
  add('acid_splash', 'Acid Splash', 'intelligence', { mana: 4, seconds: 3, cooldown: 3, target: 'enemy', range: 5, needsLoS: true, icon: 'GiAcid', description: 'Deals {amount} acid damage; acid ignores half of the target\'s absorption. May leave the target exposed for {turns:exposed} turns: {status:exposed} less absorption ({test:exposed}).' });
  passive('split_mind', 'Split Mind', 'intelligence', [{ bonuses: { maxConcentration: 1 } }], 'GiBrain', 'Passive: you can keep {passive} more concentration.');
  add('spectral_wolf', 'Spectral Wolf', 'intelligence', { mana: 8, seconds: 4, cooldown: 8, concentration: true, target: 'cell', range: 2, needsLoS: true, icon: 'GiWolfHowl', description: 'While you concentrate, a spectral wolf fights beside you. It grows with your Intelligence: +{scaling:agility} Agility and +{scaling:constitution} Constitution.' });
  passive('elementalist', 'Elementalist', 'intelligence', [{ bonuses: { spellDamageMult: { fire: 0.2, cold: 0.2, lightning: 0.2, acid: 0.2 } } }], 'GiSpellBook', 'Passive: +{passive} damage with fire, cold, lightning and acid spells.');
  add('blizzard', 'Blizzard', 'intelligence', { mana: 8, seconds: 5, cooldown: 9, target: 'self', area: 'cone', icon: 'GiSnowflake1', description: 'Deals {amount} cold damage to everything in the cone. May slow them for {turns:slowed} turns: every action takes {status:slowed} longer ({test:slowed}).' });
  add('shadow_bolt', 'Shadow Bolt', 'intelligence', { mana: 6, seconds: 3, cooldown: 5, target: 'enemy', range: 5, needsLoS: true, icon: 'GiDeathZone', description: 'Deals {amount} shadow damage that ignores absorption. May weaken the target for {turns:weakened} turns: {status:weakened} less damage on every blow ({test:weakened}).' });
  add('hold', 'Hold', 'intelligence', { mana: 7, seconds: 3, cooldown: 9, target: 'cell', range: 4, needsLoS: true, area: { radius: 1, center: true }, icon: 'GiVines', description: 'Enemies in the area may be rooted for {turns:rooted} turns: they cannot move or dodge ({test:rooted}).' });
  add('mana_shield', 'Mana Shield', 'intelligence', { mana: 4, seconds: 1, cooldown: 5, concentration: true, target: 'self', icon: 'GiShieldEchoes', description: 'While you concentrate, half of the damage you take is paid with Mana instead.' });
  passive('quick_mind', 'Quick Mind', 'intelligence', [{ bonuses: { manaRegen: 0.5 } }], 'GiBrainstorm', 'Passive: you regain {passive} more Mana every turn.');
  add('mana_surge', 'Mana Surge', 'intelligence', { mana: 0, seconds: 3, cooldown: 10, target: 'self', icon: 'GiMagicPotion', description: 'Recover {amount} Mana.' });

  // --- Carried by items (engine/item-abilities.js): no node in the tree; an item refers to them with a trigger ('onHit', 'use') ------------------------
  // Their descriptions are impersonal («Deals…», «Restores…»: design-doc §6), read with the item's imprinted modifier (engine/ability-text.js).
  const carried = (id, name, attr, props) => add(id, name, attr, Object.assign({ granted: true }, props));
  carried('envenom', 'Venom', 'constitution', { mana: 0, seconds: 0, cooldown: 0, target: 'enemy', icon: 'GiPoisonBottle', description: 'Poisons for {turns:poison} turns: {status:poison} poison damage each turn, which ignores absorption.' });
  carried('ignite', 'Ignite', 'constitution', { mana: 0, seconds: 0, cooldown: 0, target: 'enemy', icon: 'GiFireflake', description: 'Sets ablaze for {turns:burning} turns: {status:burning} fire damage each turn.' });
  carried('lacerate', 'Lacerate', 'constitution', { mana: 0, seconds: 0, cooldown: 0, target: 'enemy', icon: 'GiBloodySword', description: 'Opens a wound that bleeds for {turns:bleeding} turns: {status:bleeding} damage each turn.' });
  carried('infect', 'Infection', 'constitution', { mana: 0, seconds: 0, cooldown: 0, target: 'enemy', icon: 'GiPoisonBottle', description: 'Diseases until cured: {status:disease} Strength and {status2:disease} Constitution.' });
  // The tomes (items-data.js `tome`): what reading one does, for good; one turn of reading.
  ['strength', 'agility', 'constitution', 'intelligence'].forEach((attr) => carried('read_tome_' + attr, 'Read', attr, { mana: 0, seconds: 6, cooldown: 0, target: 'self', icon: 'GiBookCover',
    description: `${attr[0].toUpperCase() + attr.slice(1)} +1, for good.` }));
  carried('read_tome_skill', 'Read', 'intelligence', { mana: 0, seconds: 6, cooldown: 0, target: 'self', icon: 'GiBookAura', description: '+1 skill point, to spend in the tree.' });
  carried('drink_healing', 'Healing Draught', 'constitution', { mana: 0, seconds: 2, cooldown: 0, target: 'self', icon: 'GiHealthPotion', description: 'Restores {amount} HP.' });
  // The potions (design-doc §5): 2 s; a potion that puts on a status gives its base (a potion has no attribute of its own: `atBase`), for 3 turns.
  const potion = (id, name, icon, description) => carried(id, name, 'constitution', { mana: 0, seconds: 2, cooldown: 0, target: 'self', icon, description });
  potion('drink_greater_healing', 'Greater Healing Draught', 'GiHeartBottle', 'Restores {amount} HP.');
  potion('drink_mana', 'Mana Draught', 'GiRoundPotion', 'Restores {amount} Mana.');
  potion('drink_greater_mana', 'Greater Mana Draught', 'GiPotionBall', 'Restores {amount} Mana.');
  potion('drink_antidote', 'Antidote', 'GiStandingPotion', 'Removes {cleanse}.');
  potion('drink_might', 'Draught of Might', 'GiSpiralBottle', 'Fury for {turns:fury} turns: {status:fury} more damage on every blow.');
  potion('drink_stone_skin', 'Draught of Stone Skin', 'GiSquareBottle', 'Stone Skin for {turns:stone_skin} turns: {status:stone_skin} more absorption.');
  potion('drink_evasion', 'Draught of Evasion', 'GiBottledBolt', 'Cat Reflexes for {turns:cat_reflexes} turns: {status:cat_reflexes} more dodge, which can go {status2:cat_reflexes} past its usual limit.');
  // What some natural weapons carry on a hit (design-doc §9): the acid slime's corrosion.
  carried('stunning_hit', 'Stunning Hit', 'strength', { mana: 0, seconds: 0, cooldown: 0, target: 'enemy', icon: 'GiKnockout', description: 'Stuns for {turns:stunned} turn: it loses its next turn and cannot dodge.' });
  carried('corrode', 'Corrosion', 'constitution', { mana: 0, seconds: 0, cooldown: 0, target: 'enemy', icon: 'GiAcidBlob', description: 'Eats {corrode.amount} points of the durability of the armour on the body.' });
  // Throwables (design-doc §5): cast from a flask with its imprinted modifier (the ability's attribute stands for the alchemist's).
  const thrown = (id, name, props) => carried(id, name, 'intelligence', Object.assign({ mana: 0, seconds: 2, cooldown: 0, needsLoS: true }, props));
  thrown('throw_fire_flask', 'Fire Flask', { target: 'cell', range: 4, area: { radius: 1, center: true }, icon: 'GiFireBottle', description: 'Deals {amount} fire damage to a cell and its neighbours. May set them ablaze for {turns:burning} turns: {status:burning} fire damage each turn ({test:burning}).' });
  thrown('throw_net', 'Net', { target: 'enemy', range: 3, icon: 'GiFishingNet', description: 'May hold an enemy in place for {turns:rooted} turns: it cannot move or dodge until it breaks free ({test:rooted}).' });
  thrown('throw_caltrops', 'Caltrops Bag', { target: 'cell', range: 3, area: { radius: 1, center: true }, icon: 'GiCaltrops', description: 'Scatters spikes over a cell and its neighbours for {cell_effect.turns} turns. Enemies that enter them or start their turn there take {cell_damage} piercing damage, which ignores absorption, and may be slowed for {turns:slowed} turn: every action takes {status:slowed} longer ({test:slowed}).' });
  potion('drink_warding', 'Draught of Warding', 'GiBottleVapors', 'Elemental Ward for {turns:elemental_ward} turns: {status:elemental_ward} resistance to fire, cold, lightning and acid.');

  // --- Only enemies (no node in the tree) --------------------------------------------------------------------------------------------------------------
  // Described in the third person, the enemy as the subject (design-doc §6); Fire Bolt, impersonal, is also a wand's.
  const enemy = (id, name, attr, props) => add(id, name, attr, Object.assign({ enemyOnly: true }, props));
  enemy('lunge', 'Lunge', 'strength', { mana: 0, seconds: 'path', cooldown: 3, target: 'enemy', range: 4, needsLoS: true, requires: 'melee', icon: 'GiWolfHead', description: 'Bounds {charge.minCells} to {charge.maxCells} cells at its prey and bites it, harder the longer the run (up to + {run:bonus} at {charge.maxCells} cells). A bite that hurts may bear the prey down ({test:knockdown}).' });
  enemy('net_throw', 'Net', 'agility', { mana: 0, seconds: 2, cooldown: 4, target: 'enemy', range: 3, needsLoS: true, icon: 'GiFishingNet', description: 'Throws a weighted net that may hold its target in place for {turns:rooted} turns: it cannot move or dodge until it breaks free ({test:rooted}).' });
  enemy('web', 'Web', 'agility', { mana: 3, seconds: 3, cooldown: 4, target: 'enemy', range: 3, needsLoS: true, icon: 'GiSpiderWeb', description: 'Spits a web that may root its target for {turns:rooted} turns: it cannot move or dodge until it breaks free ({test:rooted}).' });
  enemy('fire_bolt', 'Fire Bolt', 'intelligence', { mana: 4, seconds: 3, cooldown: 2, target: 'enemy', range: 4, needsLoS: true, icon: 'GiFlame', description: 'Deals {amount} fire damage.' });
  enemy('spark', 'Spark', 'intelligence', { mana: 3, seconds: 3, cooldown: 2, target: 'enemy', range: 4, needsLoS: true, icon: 'GiFlame', description: 'Deals {amount} fire damage.' });
  enemy('minor_heal', 'Minor Heal', 'intelligence', { mana: 4, seconds: 3, cooldown: 3, target: 'ally', range: 4, needsLoS: true, icon: 'GiHealing', description: 'Heals an ally for {amount} HP.' });
  enemy('slam', 'Slam', 'strength', { mana: 5, seconds: 5, cooldown: 4, target: 'self', area: { radius: 1, center: false }, icon: 'GiPunchBlast', description: 'Deals {amount} blunt damage to everyone adjacent. May stun them for {turns:stunned} turn ({test:stunned}).' });
  enemy('raise_skeleton', 'Raise Skeleton', 'intelligence', { mana: 6, seconds: 4, cooldown: 5, target: 'self', icon: 'GiSkeleton', description: 'Raises a skeleton that fights at its side for {summon.turns} turns.' });
  enemy('curse', 'Curse', 'intelligence', { mana: 4, seconds: 2, cooldown: 6, concentration: true, target: 'enemy', range: 5, needsLoS: true, icon: 'GiSkullSignet', description: 'While it keeps concentrating, its target deals {status:weakened} less damage on every blow ({test:weakened}). May also break the target\'s concentration ({test:break}).' });
  enemy('dark_bolt', 'Dark Bolt', 'intelligence', { mana: 2, seconds: 3, cooldown: 2, target: 'enemy', range: 5, needsLoS: true, icon: 'GiEvilComet', description: 'Deals {amount} shadow damage that ignores absorption.' });
  enemy('paralyzing_touch', 'Paralyzing Touch', 'agility', { mana: 3, seconds: 'weapon', cooldown: 3, target: 'enemy', range: 'weapon', needsLoS: true, icon: 'GiPadlock', description: 'An attack with its weapon that, if it hurts, may break the target\'s concentration ({test:break}) and paralyze it for {turns:paralyzed} turns ({test:paralyzed}): every blow on it deals maximum damage.' });
  enemy('hurl_rock', 'Hurl Rock', 'strength', { mana: 0, seconds: 3, cooldown: 3, target: 'enemy', range: 5, minRange: 2, needsLoS: true, icon: 'GiStoneSphere', description: 'Hurls a rock for {amount} blunt damage. A rock that hurts may knock the target down ({test:knockdown}).' });
  enemy('grab', 'Grab', 'strength', { mana: 0, seconds: 3, cooldown: 4, target: 'enemy', range: 1, needsLoS: true, icon: 'GiHandcuffed', description: 'Grabs an adjacent creature ({test:grab}): it cannot move or dodge until it breaks free with a test of Strength.' });

  // --- What the active abilities do (roadmap-specs B.5; engine/effects-engine.js) -------------------------------------------------------------------------
  // `bonus: { base, coeff }` of a weapon_attack uses the attribute of the ability, its modifier with diminishing returns (Stats.weaponMod). A damage, heal or restore_mana has only its dice and `bonus.base`:
  // it grows with the modifier by ONE rule, in proportion to its power (Rules.abilityScaling, engine/effects-engine.js scaledAmount); `fixed: true` (a
  // potion) does not grow. A status after a damaging effect touches only those that were hurt.
  const fx = (id, effects) => { A[id].effects = effects; };
  const wa = (extra) => Object.assign({ type: 'weapon_attack' }, extra || {});
  const dmg = (count, sides, damageType) => ({ type: 'damage', dice: { count, sides }, damageType }); // it grows with the modifier by the rule (engine scaledAmount)
  const st = (status, turns, extra) => Object.assign({ type: 'status', status, turns }, extra || {});
  fx('power_strike', [wa({ mult: 1.5 })]);
  fx('shield_bash', [wa({ weapon: 'shield', bonus: { base: 0, coeff: 0.5 } }), { type: 'push', contestBonus: 0, noFall: true }]); // a push only: Topple is the one that fells
  fx('war_cry', [st('fury', -1, { self: true })]);
  fx('cleave', [wa({ bonus: { base: 0, coeff: 0.25 } }), { type: 'chain', targets: 2, radius: 2, fraction: 1 }]); // the chain leaps from the blow, if it hit
  fx('guard_stance', [st('guard_stance', -1, { self: true })]);
  fx('crushing_blow', [wa({ mult: 1.75 }), st('stunned', 1)]);
  fx('charge', [{ type: 'charge', minCells: 3, maxCells: 6, bonusPerCell: 0.125, pushPerCell: 0.1 }]); // the blow: + floor(cells × bonusPerCell × the modifier); the push: + pushPerCell a cell
  fx('topple', [wa({ weapon: 'shield', bonus: { base: 0, coeff: 0.5 } }), { type: 'knockdown', contestBonus: 0.20 }]);
  fx('intimidating_roar', [st('frightened', 2)]);
  fx('executioner_strike', [wa({ mult: 2, multBelow: { hpFraction: 0.3, mult: 3 } })]);
  fx('whirlwind', [wa({ hits: 2, bonus: { base: 0, coeff: 0.25 } })]);
  fx('overhead_smash', [wa({ mult: 1.5, bonus: { base: 0, coeff: 0.5 }, ignoreAbsorb: true })]);
  fx('dash', [{ type: 'teleport' }]);
  fx('swift_strike', [wa({ bonus: { base: 1, coeff: 0.5 } }), st('bleeding', 2)]);
  fx('cat_reflexes', [st('cat_reflexes', -1, { self: true })]);
  fx('thrown_dagger', [dmg(1, 6, 'piercing'), st('crippled', 2)]);
  fx('twin_strike', [{ type: 'dual_attack', bonus: { base: 0, coeff: 0.25 } }, st('exposed', 2)]);
  fx('aimed_shot', [wa({ ignoreAbsorb: true, bonus: { base: 0, coeff: 0.5 } }), st('crippled', 2)]);
  fx('blade_dance', [wa({ bonus: { base: 0, coeff: 0.5 } }), st('bleeding', 3)]);
  fx('vital_strike', [wa({ maxDice: true, bonus: { base: 0, coeff: 0.5 } }), st('exposed', 3)]);
  fx('hide', [st('hidden', -1, { self: true })]);
  fx('caltrops', [{ type: 'cell_effect', effect: 'caltrops', turns: 4 }]);
  fx('multishot', [{ type: 'volley', shots: 3, bonus: { base: 0, coeff: 0.25 } }]);
  fx('steady_aim', [st('steady_aim', -1, { self: true })]);
  fx('life_breath', [{ type: 'heal', dice: { count: 1, sides: 6 }, bonus: { base: 1 } }]);
  fx('stone_skin', [st('stone_skin', -1, { self: true })]);
  fx('concussive_blow', [wa({ bonus: { base: 0, coeff: 0.5 } }), st('stunned', 1)]);
  fx('regeneration', [st('regeneration', -1, { self: true })]);
  fx('thunder_wave', [wa({ bonus: { base: 0, coeff: 0.5 } }), { type: 'push', contestBonus: 0 }]);
  fx('iron_body', [st('iron_body', -1, { self: true })]);
  fx('purify', [{ type: 'cleanse', statuses: ['poison', 'disease', 'burning', 'bleeding', 'weakened', 'slowed'] }]);
  fx('elemental_ward', [st('elemental_ward', -1, { self: true })]);
  fx('earthquake', [wa({ bonus: { base: 0, coeff: 0.5 } }), { type: 'knockdown', contestBonus: 0 }]);
  fx('stonefist', [wa({ bonus: { base: 4, coeff: 1 } })]);
  fx('arcane_bolt', [dmg(1, 8, 'arcane')]);
  fx('fireball', [dmg(2, 6, 'fire'), st('burning', 2)]);
  fx('frost_bolt', [dmg(1, 6, 'cold'), st('slowed', 2)]);
  fx('scorched_earth', [{ type: 'cell_effect', effect: 'burning_ground', turns: 4 }]);
  fx('lightning_arc', [dmg(2, 4, 'lightning'), { type: 'chain', targets: 3, radius: 2, fraction: 0.5 }, st('stunned', 1)]);
  fx('acid_splash', [dmg(2, 4, 'acid'), st('exposed', 2)]);
  fx('spectral_wolf', [{ type: 'summon', enemyId: 'spectral_wolf', count: 1, scaling: { agility: 1, constitution: 1 } }]);
  fx('blizzard', [dmg(2, 6, 'cold'), st('slowed', 2)]);
  fx('shadow_bolt', [dmg(2, 6, 'shadow'), st('weakened', 2)]);
  fx('hold', [st('rooted', 2)]);
  fx('mana_shield', [st('mana_shield', -1, { self: true })]);
  fx('mana_surge', [{ type: 'restore_mana', bonus: { base: 8 } }]);
  fx('web', [st('rooted', 2, { holder: 'Web' })]); // "Escape from Web"
  fx('fire_bolt', [dmg(2, 6, 'fire')]);
  fx('spark', [dmg(2, 4, 'fire')]);
  fx('minor_heal', [{ type: 'heal', dice: { count: 1, sides: 6 }, bonus: { base: 2 } }]);
  fx('slam', [dmg(2, 6, 'blunt'), st('stunned', 1)]);
  fx('raise_skeleton', [{ type: 'summon', enemyId: 'summoned_skeleton', count: 1, turns: 6 }]);
  fx('dark_bolt', [dmg(2, 4, 'shadow')]);
  fx('curse', [st('weakened', -1, { defense: 'intelligence' }), { type: 'break_concentration' }]);
  fx('paralyzing_touch', [wa(), { type: 'break_concentration' }, st('paralyzed', 2)]);
  fx('infect', [st('disease', -1, { chance: 1 })]);
  fx('envenom', [st('poison', 3, { chance: 1 })]);
  fx('ignite', [st('burning', 2, { chance: 1 })]); // (an unguent: Fire Oil)
  fx('lacerate', [st('bleeding', 3, { chance: 1 })]); // (an unguent: Serrated Paste)
  ['strength', 'agility', 'constitution', 'intelligence'].forEach((attr) => fx('read_tome_' + attr, [{ type: 'raise_attribute', attribute: attr, amount: 1 }]));
  fx('read_tome_skill', [{ type: 'gain_points', skill: 1 }]);
  fx('drink_healing', [{ type: 'heal', bonus: { base: 10 }, fixed: true }]);
  fx('drink_greater_healing', [{ type: 'heal', bonus: { base: 20 }, fixed: true }]);
  fx('drink_mana', [{ type: 'restore_mana', bonus: { base: 10 }, fixed: true }]);
  fx('drink_greater_mana', [{ type: 'restore_mana', bonus: { base: 20 }, fixed: true }]);
  fx('drink_antidote', [{ type: 'cleanse', statuses: ['poison', 'disease'] }]);
  fx('drink_might', [st('fury', 3, { self: true, atBase: true })]);
  fx('drink_stone_skin', [st('stone_skin', 3, { self: true, atBase: true })]);
  fx('drink_evasion', [st('cat_reflexes', 3, { self: true, atBase: true })]);
  fx('corrode', [{ type: 'corrode', amount: 5 }]);
  fx('lunge', [{ type: 'charge', minCells: 2, maxCells: 4, bonusPerCell: 0.125, then: 'knockdown' }]);
  fx('net_throw', [st('rooted', 2, { holder: 'Net' })]);
  fx('throw_fire_flask', [dmg(1, 6, 'fire'), st('burning', 2)]);
  fx('throw_net', [st('rooted', 2, { holder: 'Net' })]);
  fx('throw_caltrops', [{ type: 'cell_effect', effect: 'caltrops', turns: 4 }]);
  fx('drink_warding', [st('elemental_ward', 3, { self: true, atBase: true })]);
  fx('hurl_rock', [dmg(1, 8, 'blunt'), { type: 'knockdown', contestBonus: 0 }]); // not at arm's length (minRange): there it swings its club
  fx('stunning_hit', [st('stunned', 1)]);
  fx('grab', [{ type: 'contest', status: 'grabbed', contestBonus: 0.10 }]);

  window.Game.AbilitiesData = A;
})();
