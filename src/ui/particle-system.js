/**
 * particle-system.js
 *
 * Canvas-based particle engine for combat FX (see ui/effects.js): a
 * plain <canvas> 2D context + requestAnimationFrame, zero dependencies
 * — same shape as the Particle/ParticleSystem split from the reference
 * desktop game, just in plain JS instead of TypeScript since this
 * project has no build step, and without the React overlay component
 * since ui/renderer.js already owns a persistent canvas synced to the
 * board (see createRenderer/layout/updateCamera there).
 *
 * Coordinates are always in the same "world" pixel space that
 * HexGrid.hexToPixel produces — the canvas is sized and panned in
 * lockstep with the SVG board by renderer.js, so callers never need to
 * think about the camera.
 *
 * No devicePixelRatio handling (kept deliberately simple for this
 * prototype phase, same spirit as the rest of the rendering — can be
 * added later without changing this module's public shape if the
 * game's art gets sharp enough for it to matter).
 *
 * The rAF loop only runs while at least one particle is alive — starts
 * on the first spawn(), stops itself the instant the list empties, so
 * combat FX cost nothing between attacks.
 */

window.Game = window.Game || {};

(function () {
  /**
   * A single particle. Every visual parameter it can have lives here;
   * ui/effects.js just picks values per damage type — this class has
   * no idea what a "slash" or a "spike" is.
   *
   * shape: 'circle' (filled dot, grows/shrinks via size->endSize) |
   *        'line' (a short stroked segment, `angle` radians, `length`
   *        px — used for spikes, trajectory streaks) |
   *        'ring' (a stroked circle whose line thins as it expands —
   *        used for the blunt shockwave) |
   *        'blade' (a filled, tapered lens shape with its own arc flex
   *        and fade envelope — see _drawBlade — used for slashing) |
   *        'dart' (a stroked ">" chevron — two straight arms meeting at
   *        a point — pointing along `angle`, with a couple of smaller,
   *        fainter copies trailing behind it; own snap-in/hold/fade
   *        envelope — see _drawDart — used for the piercing impact).
   */
  class Particle {
    constructor(opts) {
      this.x = opts.x;
      this.y = opts.y;
      this.vx = opts.vx || 0;
      this.vy = opts.vy || 0;
      this.friction = opts.friction === undefined ? 1 : opts.friction; // 1 = no drag; e.g. 0.85 = slows down fast
      this.gravity = opts.gravity || 0; // px/s^2 added to vy every update — for debris that "falls"
      this.size = opts.size === undefined ? 2 : opts.size; // starting size (radius for circle/ring, stroke width for line)
      this.endSize = opts.endSize === undefined ? this.size : opts.endSize; // interpolated toward over the particle's life
      this.color = opts.color || '#ffffff';
      this.glow = opts.glow || 0; // shadowBlur radius in px; 0 = no glow
      this.life = opts.life; // seconds remaining
      this.maxLife = opts.life;
      this.shape = opts.shape || 'circle';
      this.angle = opts.angle || 0; // radians — orientation for 'line', 'blade' and 'dart'
      this.length = opts.length || 10; // px — full length for 'line', 'blade' and 'dart'
      this.maxWidth = opts.maxWidth || 0; // px — full thickness at the midpoint, 'blade' only
      this.bulge = opts.bulge || 0; // px — peak sideways flex of the blade's arc at mid-swing, 'blade' only
      this.headLength = opts.headLength || 0; // px — arm length of the ">" chevron, 'dart' only
      this.headWidth = opts.headWidth || 0; // px — stroke thickness of the chevron's two arms, 'dart' only
      this.fadeOut = opts.fadeOut !== false; // opacity ramps 1 -> 0 across life unless explicitly disabled
    }

    update(dt) {
      this.vy += this.gravity * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      if (this.friction !== 1) {
        const f = Math.pow(this.friction, dt * 60); // frame-rate-independent drag (tuned so `friction` reads like a "per 60fps frame" factor)
        this.vx *= f;
        this.vy *= f;
      }
      this.life -= dt;
    }

    get alive() {
      return this.life > 0;
    }

    draw(ctx) {
      // 'blade' is enough of a special case (filled tapered shape, its
      // own arc flex, its own fade envelope) that it handles its own
      // alpha/shadow state and returns early, rather than sharing the
      // generic circle/line/ring interpolation below.
      if (this.shape === 'blade') {
        this._drawBlade(ctx);
        return;
      }
      if (this.shape === 'dart') {
        this._drawDart(ctx);
        return;
      }

      const t = 1 - Math.max(0, this.life) / this.maxLife; // 0 at birth -> 1 at death
      const size = this.size + (this.endSize - this.size) * t;
      const alpha = this.fadeOut ? Math.max(0, this.life / this.maxLife) : 1;
      if (alpha <= 0 || size <= 0) return;

      ctx.globalAlpha = alpha;
      ctx.shadowBlur = this.glow;
      ctx.shadowColor = this.color;
      ctx.fillStyle = this.color;
      ctx.strokeStyle = this.color;

      if (this.shape === 'line') {
        ctx.lineWidth = size;
        ctx.lineCap = 'round';
        const hx = Math.cos(this.angle) * this.length * 0.5;
        const hy = Math.sin(this.angle) * this.length * 0.5;
        ctx.beginPath();
        ctx.moveTo(this.x - hx, this.y - hy);
        ctx.lineTo(this.x + hx, this.y + hy);
        ctx.stroke();
      } else if (this.shape === 'ring') {
        ctx.lineWidth = Math.max(0.5, this.size * 0.4 * (1 - t)); // thins as it expands, like a real shockwave
        ctx.beginPath();
        ctx.arc(this.x, this.y, size, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(this.x, this.y, size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    /**
     * A single sword-slash mark: a filled "eye"/lens shape (wide at the
     * middle, tapering to two sharp tips) instead of a stroked line, so
     * the taper the product asked for ("più spesso in mezzo e più
     * sottile alle estremità") is a real spatial shape, not just a
     * lineWidth that changes over time. Built from two quadratic-curve
     * edges sharing the same two tip points — the classic canvas trick
     * for a lens/almond outline.
     *
     * The whole shape also flexes sideways (`bulge`, peaking at the
     * midpoint of its life via sin(t*PI)) like a real blade swing, and
     * fades in for the first 20% of its life, holds, then fades out
     * over the last 20% — mirrors the reference implementation's timing
     * envelope. Drawn twice: a soft, wider, more blurred halo pass
     * behind a crisp, smaller-blur core pass, for a proper glow instead
     * of a flat silhouette.
     */
    _drawBlade(ctx) {
      const t = 1 - Math.max(0, this.life) / this.maxLife;
      let envelope;
      if (t < 0.2) envelope = t / 0.2;
      else if (t > 0.8) envelope = (1 - t) / 0.2;
      else envelope = 1;
      if (envelope <= 0) return;

      const half = this.length / 2;
      const bulge = this.bulge * Math.sin(t * Math.PI); // the blade's own flex, peaking mid-swing, flat at both tips
      const halfWidth = (this.maxWidth / 2) * envelope; // opens/closes together with the fade — keeps this simple, no separate time curve

      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(this.angle);
      ctx.fillStyle = this.color;

      const drawLens = (widthScale, lengthScale, alpha, blur) => {
        const hw = halfWidth * widthScale;
        const hl = half * lengthScale;
        ctx.globalAlpha = alpha;
        ctx.shadowBlur = blur;
        ctx.shadowColor = this.color;
        ctx.beginPath();
        ctx.moveTo(-hl, 0);
        ctx.quadraticCurveTo(0, bulge - hw, hl, 0);
        ctx.quadraticCurveTo(0, bulge + hw, -hl, 0);
        ctx.closePath();
        ctx.fill();
      };

      drawLens(1.7, 1.05, envelope * 0.3, 26); // soft outer halo — wider, more blurred, fainter
      drawLens(1, 1, envelope, 12); // crisp core

      ctx.restore();
    }

    /**
     * A ">" chevron — two straight arms meeting at a single point,
     * stroked (not filled) — pointing along `angle`, i.e. the strike
     * direction from attacker to target (the piercing impact: "una
     * freccia ... due linee spezzate che si incontrano in un punto").
     * Unlike _drawBlade's filled lens (which also reads as a slash no
     * matter which way it's rotated), a literal open chevron is what
     * actually reads as an arrowhead/dart rather than a blade.
     *
     * A couple of smaller, fainter chevrons are drawn trailing behind
     * the main one (same direction, offset back along the shaft, each
     * one smaller and dimmer) — a cheap motion-trail read for "sfreccia"
     * (whizzes past) without needing a real multi-particle stream for
     * something this short-lived.
     *
     * Envelope: a fast snap-in (12% of life), a short hold, then a fade
     * over the back half — punchier than the blade's slower swing,
     * since this needs to read as a sudden puncture, not a sustained
     * sweep. Same two-pass halo-then-core glow technique as _drawBlade
     * for visual consistency between the two.
     */
    _drawDart(ctx) {
      const t = 1 - Math.max(0, this.life) / this.maxLife;
      let envelope;
      if (t < 0.12) envelope = t / 0.12;
      else if (t > 0.5) envelope = (1 - t) / 0.5;
      else envelope = 1;
      if (envelope <= 0) return;

      const half = this.length / 2;
      const armLength = this.headLength;
      const spread = Math.PI / 4.5; // ~40deg half-angle between each arm and the shaft axis — a normal ">" proportion, not too narrow/wide

      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(this.angle);
      ctx.strokeStyle = this.color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // One chevron: two lines from the back corners converging on the tip.
      const drawChevron = (tipX, armScale, alpha, blur, lineWidth) => {
        const backX = tipX - armLength * armScale * Math.cos(spread);
        const backY = armLength * armScale * Math.sin(spread);
        ctx.globalAlpha = alpha;
        ctx.shadowBlur = blur;
        ctx.shadowColor = this.color;
        ctx.lineWidth = Math.max(0.5, lineWidth);
        ctx.beginPath();
        ctx.moveTo(backX, -backY);
        ctx.lineTo(tipX, 0);
        ctx.lineTo(backX, backY);
        ctx.stroke();
      };

      const w = this.headWidth * envelope;
      // Main chevron at the tip: soft halo pass, then a crisp core pass.
      drawChevron(half, 1, envelope * 0.35, 18, w * 1.8);
      drawChevron(half, 1, envelope, 8, w);
      // Two trailing copies, progressively further back / smaller / fainter.
      drawChevron(half - armLength * 0.9, 0.7, envelope * 0.45, 5, w * 0.65);
      drawChevron(half - armLength * 1.7, 0.5, envelope * 0.25, 3, w * 0.45);

      ctx.restore();
    }
  }

  class ParticleSystem {
    constructor() {
      this.particles = [];
      this.ctx = null;
      this.running = false;
      this.lastT = 0;
      this._loop = this._loop.bind(this);
    }

    /** Point this system at the 2D context it should draw into (renderer.js owns the canvas itself). */
    attach(ctx) {
      this.ctx = ctx;
    }

    /** Add one particle (see Particle's constructor for `opts`) and make sure the loop is running. */
    spawn(opts) {
      this.particles.push(new Particle(opts));
      this._ensureRunning();
    }

    _ensureRunning() {
      if (this.running || !this.ctx) return;
      this.running = true;
      this.lastT = performance.now();
      requestAnimationFrame(this._loop);
    }

    _loop(now) {
      const dt = Math.min(0.05, (now - this.lastT) / 1000); // clamp so a dropped/backgrounded frame can't cause a huge jump
      this.lastT = now;

      const ctx = this.ctx;
      const canvas = ctx.canvas;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.globalCompositeOperation = 'lighter'; // additive blending — overlapping particles brighten instead of just occluding, this is most of the "juicy" look
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.update(dt);
        if (!p.alive) { this.particles.splice(i, 1); continue; }
        p.draw(ctx);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.shadowBlur = 0;

      if (this.particles.length > 0) {
        requestAnimationFrame(this._loop);
      } else {
        this.running = false; // idle: no more frames requested until the next spawn()
      }
    }
  }

  window.Game.ParticleSystem = ParticleSystem;
})();
