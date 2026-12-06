/**
 * effects.js
 *
 * Transient combat visual effects: attacker lunge, defender recoil,
 * weapon-type impact particles, ranged-weapon trajectory, and the
 * floating damage number. Pure presentation — reads pixel geometry via
 * ui/renderer.js's accessors and HexGrid's math, never touches game
 * state, and is never read back by anything else (no engine module
 * knows this exists). Called from main.js right after
 * CombatEngine.resolveAttack, with plain cell coordinates + the
 * weapon/result fields it already has at that point.
 *
 * The weapon-type impact and the ranged trajectory (the "particellare"
 * requirement) are built from ui/particle-system.js's canvas engine —
 * additive-blended, glowing dots/lines/rings, not flat SVG shapes.
 * Attacker lunge, defender recoil, and the floating number stay as
 * simple one-shot Web Animations API animations (element.animate())
 * on the existing SVG sprites/text — they're not "particles" per the
 * product spec, and WAAPI's arbitrary keyframes suit a per-attack
 * direction/distance without generating bespoke CSS @keyframes rules.
 *
 * Timing contract (product requirement): the attacker's lunge plays
 * immediately, win or miss. For a weapon with rangeCells > 1, the
 * trajectory effect must fully finish before the impact effect starts
 * — never overlapping. The defender's recoil and the floating damage
 * number are tied to the impact, not the trajectory, and both are
 * skipped on a dodge (the impact/trajectory itself still plays even on
 * a dodge — only the recoil and the number are conditional).
 */

window.Game = window.Game || {};

(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs || {}).forEach((k) => node.setAttribute(k, attrs[k]));
    return node;
  }

  function vectorBetween(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1; // guards divide-by-zero; attacker/target are never the same cell
    return { dx, dy, dist, ux: dx / dist, uy: dy / dist };
  }

  const LUNGE_MS = 160;
  const RECOIL_MS = 160;

  /** Brief out-and-back nudge on an entity's own `bump` node (see renderer.js) — never removed, just animated in place. */
  function bump(node, ux, uy, distancePx, durationMs) {
    if (!node || !node.bump) return; // entity may already be gone (e.g. a ranged killing blow — see main.js notes)
    node.bump.animate(
      [
        { transform: 'translate(0px, 0px)' },
        { transform: `translate(${(ux * distancePx).toFixed(1)}px, ${(uy * distancePx).toFixed(1)}px)`, offset: 0.45 },
        { transform: 'translate(0px, 0px)' },
      ],
      { duration: durationMs, easing: 'ease-out' },
    );
  }

  /**
   * White streak (plus a couple of trailing dots) traveling from `from`
   * to `to` in a straight line, using the canvas particle system (see
   * particle-system.js) — additive glow instead of a flat SVG line.
   * Duration scales with distance so a long bow shot visibly takes
   * longer to land than a short one. Calls `onDone` exactly once, when
   * it reaches `to` — the impact effect only ever starts from that
   * callback, guaranteeing the sequencing the product asked for. The
   * particles' own lifetime is set to match `duration`, but the actual
   * onDone timer is a plain setTimeout (same pattern main.js already
   * uses for its step animations) rather than something tied to canvas
   * particle bookkeeping, so the two stay simple and independent.
   */
  const MAGIC_TYPES = ['fire', 'cold', 'lightning', 'acid', 'arcane', 'shadow', 'poison'];
  const isMagic = (damageType) => MAGIC_TYPES.includes(damageType);
  const colorOf = (damageType) => (window.Game.Rules.damageColors || {})[damageType] || '#ffffff';

  /** A spell in flight: a glowing orb of the colour of its damage type, with a short trail (design-doc §10). */
  function playOrb(renderer, from, to, damageType, onDone) {
    const particles = window.Game.Renderer.getParticleSystem(renderer);
    const v = vectorBetween(from, to);
    const durationS = Math.max(150, Math.min(500, v.dist * (80 / 55))) / 1000;
    const speed = v.dist / durationS;
    const color = colorOf(damageType);
    particles.spawn({ x: from.x, y: from.y, vx: v.ux * speed, vy: v.uy * speed, shape: 'circle', size: 5, endSize: 4, color, glow: 18, life: durationS, fadeOut: false });
    [25, 50, 75].forEach((delayMs, i) => {
      window.setTimeout(() => {
        const remainingS = Math.max(0.05, durationS - delayMs / 1000);
        particles.spawn({ x: from.x + v.ux * speed * (delayMs / 1000), y: from.y + v.uy * speed * (delayMs / 1000), vx: v.ux * speed, vy: v.uy * speed, shape: 'circle', size: 3 - i * 0.7, endSize: 0.5, color, glow: 10, life: remainingS });
      }, delayMs);
    });
    window.setTimeout(onDone, durationS * 1000);
  }

  /** Where a spell lands: a flash and a ring of the colour of its damage type, with a few sparks. */
  function buildMagicImpact(particles, center, damageType) {
    const color = colorOf(damageType);
    particles.spawn({ x: center.x, y: center.y, shape: 'circle', size: 4, endSize: 18, color, glow: 20, life: 0.18 });
    particles.spawn({ x: center.x, y: center.y, shape: 'ring', size: 6, endSize: 30, color, glow: 10, life: 0.32 });
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      particles.spawn({ x: center.x, y: center.y, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, shape: 'circle', size: 1.8, endSize: 0.4, color, glow: 6, life: 0.3 });
    }
  }

  function playTrajectory(renderer, from, to, onDone) {
    const particles = window.Game.Renderer.getParticleSystem(renderer);
    const v = vectorBetween(from, to);
    const MS_PER_PIXEL = 70 / 55; // ~70ms per hex-pitch of travel (55px is DEFAULT_HEX_SIZE's rough pitch)
    const durationMs = Math.max(150, Math.min(450, v.dist * MS_PER_PIXEL));
    const durationS = durationMs / 1000;
    const speed = v.dist / durationS;
    const angle = Math.atan2(v.dy, v.dx);

    // A short lead streak plus two smaller trailing dots, staggered a
    // few ms apart so the trail reads as a single traveling shape
    // rather than three things launched at once.
    particles.spawn({
      x: from.x, y: from.y, vx: v.ux * speed, vy: v.uy * speed,
      shape: 'line', angle, length: 16, size: 2.5, endSize: 1.5,
      color: '#ffffff', glow: 12, life: durationS, fadeOut: false,
    });
    [18, 34].forEach((delayMs, i) => {
      window.setTimeout(() => {
        const remainingS = Math.max(0.05, durationS - delayMs / 1000);
        particles.spawn({
          x: from.x + v.ux * speed * (delayMs / 1000), y: from.y + v.uy * speed * (delayMs / 1000),
          vx: v.ux * speed, vy: v.uy * speed,
          shape: 'circle', size: 2 - i * 0.4, endSize: 0.5,
          color: '#ffffff', glow: 8, life: remainingS,
        });
      }, delayMs);
    });

    window.setTimeout(onDone, durationMs);
  }

  /** Type-specific impact burst, centered on `center`, oriented along the attacker->target line. All-white "steel" look, per product spec. */
  function playImpact(renderer, center, attackerCenter, damageType) {
    const particles = window.Game.Renderer.getParticleSystem(renderer);
    const v = vectorBetween(attackerCenter, center);
    const angle = Math.atan2(v.dy, v.dx);
    const cellWidth = Math.sqrt(3) * renderer.hexSize; // pointy-top hex horizontal span at this pitch, see HexGrid.hexToPixel

    if (isMagic(damageType)) buildMagicImpact(particles, center, damageType); // a spell, or a weapon of a magic type
    else if (damageType === 'piercing') buildPiercingImpact(particles, center, angle, cellWidth);
    else if (damageType === 'blunt') buildBluntImpact(particles, center);
    else buildSlashingImpact(particles, center, angle, cellWidth); // slashing, and the fallback for any future/unknown type
  }

  /**
   * One sword-slash mark across the target: a filled, tapered "blade"
   * particle (see particle-system.js's _drawBlade) sized a bit wider
   * than the target's own hex cell, plus a scatter of sparks along its
   * arc — loosely modeled on a slash effect from another of the user's
   * games (random per-swing angle, sinusoidal arc flex, fade-in/hold/
   * fade-out envelope, two-pass glow), simplified: no continuous
   * per-frame spark emission (this engine doesn't have that hook), just
   * a handful spread across roughly the first half of the blade's life,
   * and no independent random angle — jittered around the perpendicular
   * of the attacker->target direction instead (a slash sweeps ACROSS
   * the target, not lengthwise toward the attacker), so the mark still
   * reads as "came from that direction" rather than a random orientation.
   */
  function buildSlashingImpact(particles, center, baseAngle, cellWidth) {
    // Perpendicular to the attacker->target line, not along it: a real
    // slash sweeps ACROSS the target, it doesn't stab lengthwise toward
    // where the attacker is standing.
    const perpAngle = baseAngle + Math.PI / 2;
    const angle = perpAngle + (Math.random() - 0.5) * (Math.PI / 3); // +/-30deg jitter — a bit of the reference's "never identical" variety
    const length = cellWidth * 1.3; // a bit longer than before (was 1.15x the cell)
    const lifeS = 0.3;

    particles.spawn({
      x: center.x, y: center.y,
      shape: 'blade', angle, length,
      maxWidth: length * 0.14, bulge: length * 0.12, // thinner than before (was 0.22x length)
      color: '#ffffff', life: lifeS,
    });

    const SPARK_COUNT = 8;
    for (let i = 0; i < SPARK_COUNT; i++) {
      const delayMs = Math.random() * lifeS * 500; // spread across roughly the first half of the blade's life
      window.setTimeout(() => {
        const u = Math.random() * 2 - 1; // -1..1 along the blade, matches _drawBlade's local x axis
        const localX = u * (length / 2);
        const localY = (length * 0.12) * Math.sin(((u + 1) / 2) * Math.PI); // the blade's own arc at this point, so sparks ride the curve
        const px = center.x + Math.cos(angle) * localX - Math.sin(angle) * localY;
        const py = center.y + Math.sin(angle) * localX + Math.cos(angle) * localY;
        const sparkAngle = Math.random() * Math.PI * 2;
        const speed = 40 + Math.random() * 70;
        particles.spawn({
          x: px, y: py,
          vx: Math.cos(sparkAngle) * speed, vy: Math.sin(sparkAngle) * speed, friction: 0.85,
          shape: 'circle', size: 1.6, endSize: 0.3,
          color: '#ffffff', glow: 8, life: 0.15 + Math.random() * 0.1,
        });
      }, delayMs);
    }
  }

  /**
   * The piercing impact: a ">" chevron mark punched into the target,
   * oriented ALONG the attacker->target line (product spec: "una
   * freccia che sfreccia e colpisce il target seguendo la direzione dal
   * personaggio verso il target ... due linee spezzate che si
   * incontrano in un punto") — the opposite orientation from the
   * slashing blade, which sweeps ACROSS the target instead, and a
   * stroked open shape rather than a filled one (see _drawDart), so it
   * reads as an arrowhead and not as a rotated slash. Sized off the
   * target's own cell (like the blade is), and entirely self-contained/
   * evolving within the target cell, same as slashing — the multi-cell
   * "scia" for ranged weapons is playTrajectory's job, separate and
   * untouched here.
   */
  function buildPiercingImpact(particles, center, angle, cellWidth) {
    const length = cellWidth * 1.15;

    particles.spawn({
      x: center.x, y: center.y,
      shape: 'dart', angle, length,
      headLength: length * 0.3, headWidth: length * 0.09,
      color: '#ffffff', life: 0.22,
    });

    // Bright puncture flash at the actual entry point — a bit ahead of
    // center along the strike direction, at the arrowhead's tip rather
    // than the shaft's middle.
    const tipX = center.x + Math.cos(angle) * (length * 0.35);
    const tipY = center.y + Math.sin(angle) * (length * 0.35);
    particles.spawn({
      x: tipX, y: tipY,
      shape: 'circle', size: 2, endSize: 10,
      color: '#ffffff', glow: 16, life: 0.14,
    });

    // A couple of narrow fragments continuing forward past the impact
    // point — momentum carrying on in a tight line, not a wide burst
    // (that reads as "blunt hit", which is the blunt shockwave's
    // job, not this one's).
    const SHARD_COUNT = 3;
    for (let i = 0; i < SHARD_COUNT; i++) {
      const spread = ((-10 + (20 / (SHARD_COUNT - 1)) * i) * Math.PI) / 180; // narrow +/-10deg
      const shardAngle = angle + spread;
      particles.spawn({
        x: tipX, y: tipY,
        vx: Math.cos(shardAngle) * 110, vy: Math.sin(shardAngle) * 110, friction: 0.78,
        shape: 'line', angle: shardAngle, length: length * 0.28,
        size: 1.6, endSize: 0.3,
        color: '#ffffff', glow: 8, life: 0.16,
      });
    }
  }

  /**
   * The blunt impact: a hit landing at a single central point
   * that ripples outward as concentric shockwave rings — three of
   * them, staggered a little apart (same "spread across the first
   * stretch of life" trick slashing uses for its sparks) so it reads
   * as a pulse actually rippling outward rather than one ring popping
   * instantly — plus a bright point-of-contact flash and a scatter of
   * debris chips flying out and falling. No `angle` needed here, unlike
   * slashing/piercing: a blunt hit is radial, not directional. Timed to
   * land in roughly the same overall window as the other two impacts
   * (~0.45s end to end) and built from the exact same primitives
   * (`ring`, `circle`) already used elsewhere, at the same quality bar.
   */
  function buildBluntImpact(particles, center) {
    // Point-of-contact flash.
    particles.spawn({
      x: center.x, y: center.y,
      shape: 'circle', size: 3, endSize: 14,
      color: '#ffffff', glow: 18, life: 0.14,
    });

    // Three rings rippling outward, each a bit further delayed and a
    // bit larger than the last.
    const WAVES = [
      { delayMs: 0, endSize: 22, life: 0.3 },
      { delayMs: 70, endSize: 33, life: 0.32 },
      { delayMs: 140, endSize: 44, life: 0.34 },
    ];
    WAVES.forEach((wave) => {
      window.setTimeout(() => {
        particles.spawn({
          x: center.x, y: center.y,
          shape: 'ring', size: 8, endSize: wave.endSize,
          color: '#ffffff', glow: 10, life: wave.life,
        });
      }, wave.delayMs);
    });

    const DEBRIS_COUNT = 6;
    for (let i = 0; i < DEBRIS_COUNT; i++) {
      const deg = (360 / DEBRIS_COUNT) * i + (Math.random() * 20 - 10);
      const rad = (deg * Math.PI) / 180;
      const speed = 55 + Math.random() * 25;
      particles.spawn({
        x: center.x, y: center.y,
        vx: Math.cos(rad) * speed, vy: Math.sin(rad) * speed,
        friction: 0.82, gravity: 140,
        shape: 'circle', size: 2, endSize: 0.8,
        color: '#ffffff', glow: 6, life: 0.35,
      });
    }
  }

  /** Rising, fading damage number above the target. Only ever called for damage > 0 — see playAttackEffect. */
  function playDamageNumber(renderer, center, amount) {
    const layer = window.Game.Renderer.getEffectsLayer(renderer);
    const text = el('text', { x: center.x, y: center.y - 26, 'text-anchor': 'middle', class: 'fx-damage-number' });
    text.textContent = String(Math.round(amount));
    layer.appendChild(text);
    const anim = text.animate(
      [{ transform: 'translate(0px, 0px)', opacity: 1 }, { transform: 'translate(0px, -26px)', opacity: 0 }],
      { duration: 700, easing: 'ease-out' },
    );
    anim.onfinish = () => text.remove();
  }

  /**
   * Plays an 'attack' event of `run.fx` (through playEvent).
   *
   * @param renderer      state.renderer, as passed to Renderer.render.
   * @param attackerId    'character', or an enemy's id — matches what
   *                      renderer.js registered the entity under.
   * @param targetId      same, for the defender.
   * @param attackerCol/Row, targetCol/Row  OFFSET cell coords at the
   *                      moment of the attack (this module owns all the
   *                      pixel math — callers never touch HexGrid).
   * @param damageType    weapon.damageType ('slashing' | 'piercing' |
   *                      'blunt').
   * @param rangeCells    weapon.rangeCells — > 1 plays the trajectory
   *                      effect first; 1 (melee) goes straight to impact.
   * @param connected     true unless the attack was dodged. Gates ONLY
   *                      the defender's recoil — the weapon/trajectory
   *                      effect itself always plays, dodge or not (the
   *                      attack was still thrown/loosed either way).
   * @param damage        final damage (post-absorption). The floating
   *                      number only ever shows for damage > 0.
   */
  function playAttackEffect(renderer, {
    attackerId, targetId, attackerCol, attackerRow, targetCol, targetRow,
    damageType, rangeCells, connected, damage,
  }) {
    const hex = window.Game.HexGrid;
    const size = renderer.hexSize;
    const attackerCenter = hex.hexToPixel(attackerCol, attackerRow, size, renderer.levelRows);
    const targetCenter = hex.hexToPixel(targetCol, targetRow, size, renderer.levelRows);
    const v = vectorBetween(attackerCenter, targetCenter);
    const bumpDistance = Math.max(4, size * 0.16);

    bump(window.Game.Renderer.getEntityNode(renderer, attackerId), v.ux, v.uy, bumpDistance, LUNGE_MS);

    function showImpact() {
      playImpact(renderer, targetCenter, attackerCenter, damageType);
      if (connected) {
        // Opposite direction from the attacker->target vector used for
        // the lunge above — the defender is pushed AWAY from whoever
        // hit it, regardless of which way it happens to be facing.
        bump(window.Game.Renderer.getEntityNode(renderer, targetId), v.ux, v.uy, bumpDistance, RECOIL_MS);
      }
      if (damage > 0) {
        playDamageNumber(renderer, targetCenter, damage);
      }
    }

    if (rangeCells > 1) {
      if (isMagic(damageType)) playOrb(renderer, attackerCenter, targetCenter, damageType, showImpact); // a spell: an orb of its colour
      else playTrajectory(renderer, attackerCenter, targetCenter, showImpact);
    } else {
      showImpact();
    }
  }

  /** Rising, fading label above a cell where things were just picked up (e.g. "3 gold, Rat Tail"). */
  function playPickupLabel(renderer, event) {
    const hex = window.Game.HexGrid;
    const center = hex.hexToPixel(event.col, event.row, renderer.hexSize, renderer.levelRows);
    const layer = window.Game.Renderer.getEffectsLayer(renderer);
    const text = el('text', { x: center.x, y: center.y - 30, 'text-anchor': 'middle', class: 'fx-pickup-text' });
    text.textContent = '+ ' + event.label;
    if (event.delay) text.style.opacity = '0'; // hidden until its animation starts (after the labels before it on the cell, main.js)
    layer.appendChild(text);
    const anim = text.animate(
      [{ transform: 'translate(0px, 0px)', opacity: 1 }, { transform: 'translate(0px, -24px)', opacity: 0 }],
      { duration: 900, delay: event.delay || 0, easing: 'ease-out' },
    );
    anim.onfinish = () => text.remove();
  }

  /** Rising, fading label above a cell: a damage number with no attack, a healing, a status that was put on ("-2", "+3", "Poisoned"). */
  function playFloatingLabel(renderer, event) {
    const hex = window.Game.HexGrid;
    const center = hex.hexToPixel(event.col, event.row, renderer.hexSize, renderer.levelRows);
    const layer = window.Game.Renderer.getEffectsLayer(renderer);
    const text = el('text', { x: center.x, y: center.y - 30, 'text-anchor': 'middle', class: 'fx-float-text' });
    if (event.color) text.style.fill = event.color;
    text.textContent = event.label;
    if (event.delay) text.style.opacity = '0'; // hidden until its animation starts (no backwards fill)
    layer.appendChild(text);
    const anim = text.animate(
      [{ transform: 'translate(0px, 0px)', opacity: 1 }, { transform: 'translate(0px, -26px)', opacity: 0 }],
      { duration: 900, delay: event.delay || 0, easing: 'ease-out' },
    );
    anim.onfinish = () => text.remove();
  }

  /**
   * The labels of one cell, in order (design-doc §10): copies of `events` where each one after the first over the same cell (an attack counts at
   * its target, for its number; it is never delayed itself) starts `stepMs` later than the one before. Pure (no DOM): `run.fx` is not touched;
   * main.js plays what it returns.
   */
  function stagger(events, stepMs) {
    const onCell = {};
    return events.map((event) => {
      const col = event.type === 'attack' ? event.targetCol : event.col;
      const row = event.type === 'attack' ? event.targetRow : event.row;
      if (col === undefined) return event;
      const key = col + ',' + row;
      const index = onCell[key] || 0;
      onCell[key] = index + 1;
      return index > 0 && event.type !== 'attack' ? Object.assign({}, event, { delay: (event.delay || 0) + index * stepMs }) : event;
    });
  }

  /** Plays one visual event from `run.fx` (engine/event-log.js). Unknown types are ignored. */
  function playEvent(renderer, event) {
    if (event.type === 'attack') playAttackEffect(renderer, event);
    else if (event.type === 'pickup') playPickupLabel(renderer, event);
    else if (event.type === 'float') playFloatingLabel(renderer, event);
  }

  window.Game.Effects = { playEvent, playAttackEffect, stagger };
})();
