window.FF = window.FF || {};

/**
 * FF.Entities — Single Classic CO₂ Fire-Extinguisher Office Chair
 * Crisp 2D physics, Left-Click (or Space) propulsion toward mouse, A/D steer,
 * high-friction wall sparks, caster drift skids, soft CO₂ frost clouds, 2D Ghosts & LAN Peers.
 */
(function () {
  const TAU = Math.PI * 2;
  function wrapAngle(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
  function lerpAngle(a, b, t) { return a + wrapAngle(b - a) * Math.min(1, t); }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  const _cloudSprites = {};
  function getCloudSprite(kind = "white") {
    if (_cloudSprites[kind]) return _cloudSprites[kind];
    const c = document.createElement("canvas");
    c.width = 40; c.height = 40;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(18, 17, 3, 20, 20, 19);
    if (kind === "blue") {
      grad.addColorStop(0, "rgba(215, 248, 255, 1)");
      grad.addColorStop(0.65, "rgba(130, 224, 255, 0.85)");
      grad.addColorStop(1, "rgba(130, 224, 255, 0)");
    } else if (kind === "spark") {
      grad.addColorStop(0, "rgba(255, 250, 200, 1)");
      grad.addColorStop(0.55, "rgba(255, 120, 40, 0.9)");
      grad.addColorStop(1, "rgba(232, 75, 60, 0)");
    } else {
      grad.addColorStop(0, "rgba(255, 255, 255, 1)");
      grad.addColorStop(0.68, "rgba(240, 246, 252, 0.88)");
      grad.addColorStop(1, "rgba(232, 240, 248, 0)");
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, 40, 40);
    _cloudSprites[kind] = c;
    return c;
  }

  class FloorDecals {
    constructor() { this.foam = []; this.skids = []; }
    _caps() {
      const q = window.FF.State.graphics.decals || 0;
      if (q <= 0) return { foam: 0, skid: 0 };
      if (q === 1) return { foam: 75, skid: 120 };
      return { foam: 160, skid: 260 };
    }
    clear() { this.foam.length = 0; this.skids.length = 0; }
    addFoam(x, y, r = 14, life = 5.0) {
      const cap = this._caps().foam;
      if (cap <= 0) return;
      if (this.foam.length >= cap) this.foam.shift();
      this.foam.push({ x, y, r, age: 0, life });
    }
    addSkid(ax, ay, bx, by, alpha = 0.24) {
      const cap = this._caps().skid;
      if (cap <= 0) return;
      if (this.skids.length >= cap) this.skids.shift();
      this.skids.push({ ax, ay, bx, by, age: 0, life: 7.0, alpha });
    }
    update(dt) {
      if (window.FF.State.graphics.decals <= 0) { this.clear(); return; }
      for (let i = this.foam.length - 1; i >= 0; i--) {
        this.foam[i].age += dt;
        if (this.foam[i].age >= this.foam[i].life) this.foam.splice(i, 1);
      }
      for (let i = this.skids.length - 1; i >= 0; i--) {
        this.skids[i].age += dt;
        if (this.skids[i].age >= this.skids[i].life) this.skids.splice(i, 1);
      }
    }
    draw(ctx) {
      if (window.FF.State.graphics.decals <= 0) return;
      for (let i = 0; i < this.skids.length; i++) {
        const s = this.skids[i];
        const a = clamp(1 - s.age / s.life, 0, 1) * s.alpha;
        ctx.strokeStyle = `rgba(10, 14, 22, ${a.toFixed(2)})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(s.ax, s.ay); ctx.lineTo(s.bx, s.by); ctx.stroke();
      }
      const cloud = getCloudSprite("white");
      for (let i = 0; i < this.foam.length; i++) {
        const f = this.foam[i];
        const fade = clamp(1 - Math.max(0, (f.age - f.life * 0.4) / (f.life * 0.6)), 0, 1);
        const r = f.r * (0.9 + 0.25 * Math.min(1, f.age * 3));
        ctx.globalAlpha = 0.30 * fade;
        ctx.drawImage(cloud, f.x - r, f.y - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
    }
  }

  class ChairBase {
    constructor(opts = {}) {
      const cfg = window.FF.State.getChairConfig();
      this.isPlayer = !!opts.isPlayer;
      this.name = opts.name || "Driver";
      this.chairColor = opts.chairColor || cfg.color;
      this.accentColor = opts.accentColor || cfg.accent;
      this.shirtColor = opts.shirtColor || "#f8f6f0";
      this.hairColor = opts.hairColor || "#231b18";
      this.skinColor = opts.skinColor || "#f0c4a0";

      this.x = opts.x || 0;
      this.y = opts.y || 0;
      this.vx = 0;
      this.vy = 0;
      this.rot = 0;
      this.angVel = 0;
      this.radius = 22;

      this.facingAngle = opts.facingAngle !== undefined ? opts.facingAngle : 0;
      this.visualFacing = this.facingAngle;
      this.controlsEnabled = true;

      this.isThrusting = false;
      this.isAirBraking = false;
      this.wallScraping = false;
      this.offTrack = false;
      this.fallScale = 1;
      this.fallAlpha = 1;
      this.surfaceType = "track";
      this.surfaceLabel = "TRACK";
      this.lastTrackSeg = -1;
      this.boostSoundCd = 0;
      this.wallPenaltyCd = 0;

      this.prevX = this.x;
      this.prevY = this.y;
      this.foamAccum = 0;
      this.decalAccum = 0;
      this.skidAccum = 0;
      this.sparkAccum = 0;
      this.foam = [];

      this.onWallScraped = null;
      this.onImpact = null;
    }

    getSpeedKmh() { return Math.hypot(this.vx, this.vy) * 0.085; }
    getThrustDir() { return { x: Math.cos(this.facingAngle), y: Math.sin(this.facingAngle) }; }
    getNozzleDir() { return { x: -Math.cos(this.facingAngle), y: -Math.sin(this.facingAngle) }; }

    teleport(x, y, facingAngle = 0, seg = -1) {
      this.x = x; this.y = y;
      this.vx = 0; this.vy = 0;
      this.rot = 0; this.angVel = 0;
      this.facingAngle = facingAngle;
      this.visualFacing = facingAngle;
      this.prevX = x; this.prevY = y;
      this.lastTrackSeg = seg;
      this.wallScraping = false;
      this.offTrack = false;
      this.fallScale = 1;
      this.fallAlpha = 1;
    }

    update(dt, world) {
      if (this.wallPenaltyCd > 0) this.wallPenaltyCd -= dt;
      if (this.boostSoundCd > 0) this.boostSoundCd -= dt;

      this.visualFacing = lerpAngle(this.visualFacing, this.facingAngle, dt * 20);

      const ph = window.FF.State.getChairConfig().physics;
      const surf = world.map.querySurface();
      this.surfaceType = surf.type;
      this.surfaceLabel = surf.label;

      const drag = surf.drag * (ph.dragMult || 0.9);
      const active = this.isThrusting && this.controlsEnabled;
      this.isAirBraking = false;

      if (active) {
        const td = this.getThrustDir();
        const nd = { x: -td.x, y: -td.y };
        let accel = ph.thrust || 2350;

        const curSpd = Math.hypot(this.vx, this.vy);
        if (curSpd > 200) {
          const align = (this.vx * td.x + this.vy * td.y) / curSpd;
          if (align < -0.48) {
            this.isAirBraking = true;
            accel *= ph.airBrake || 1.9;
          }
        }

        this.vx += td.x * accel * dt;
        this.vy += td.y * accel * dt;

        // Exact old/js-game lateral grip damping (only while thrusting & not air-braking)
        const grip = ph.lateralGrip || 0.55;
        if (grip > 0.05 && !this.isAirBraking) {
          const px = -td.y, py = td.x;
          const lat = this.vx * px + this.vy * py;
          const kill = lat * (1 - Math.exp(-grip * dt));
          this.vx -= px * kill;
          this.vy -= py * kill;
        }

        if (curSpd > 50) {
          const cross = (this.vx * td.y - this.vy * td.x) / curSpd;
          this.angVel += cross * 0.7 * (ph.swivelMult || 0.85) * dt;
        }

        const pq = window.FF.State.graphics.particles || 0;
        const rate = pq === 0 ? 15 : pq === 1 ? 28 : 44;
        this.foamAccum += dt * rate;
        const spriteKind = this.isAirBraking ? "blue" : "white";
        while (this.foamAccum >= 1) {
          this.foamAccum -= 1;
          this._spawnFoam(nd, spriteKind);
        }

        if (world.decals) {
          this.decalAccum += dt;
          if (this.decalAccum >= 0.13) {
            this.decalAccum = 0;
            const d = 34 + Math.random() * 24;
            world.decals.addFoam(this.x + nd.x * d, this.y + nd.y * d, 10 + Math.random() * 5, 4.8);
          }
        }
      } else {
        this.foamAccum = 0;
      }

      const linDamp = Math.exp(-drag * dt);
      this.vx *= linDamp;
      this.vy *= linDamp;

      const cap = ph.maxSpeed || 1680;
      const spd = Math.hypot(this.vx, this.vy);
      if (spd > cap) {
        const next = spd + (cap - spd) * Math.min(1, dt * 4.5);
        this.vx *= next / spd;
        this.vy *= next / spd;
      }

      const stepDist = Math.hypot(this.vx * dt, this.vy * dt);
      const substeps = Math.max(1, Math.min(6, Math.ceil(stepDist / 12)));
      const subDt = dt / substeps;
      const bounce = window.FF.State.PHYSICS.wall_bounce;
      let scrapedAny = false;
      for (let s = 0; s < substeps; s++) {
        this.x += this.vx * subDt;
        this.y += this.vy * subDt;
        world.map.resolveCircleCollision(this, bounce, (impact) => this._handleWallImpact(impact));
        if (this.wallScraping) scrapedAny = true;
      }
      this.wallScraping = scrapedAny;

      if (this.wallScraping && Math.hypot(this.vx, this.vy) > 120) {
        this.sparkAccum += dt * 32;
        while (this.sparkAccum >= 1) {
          this.sparkAccum -= 1;
          const a = Math.random() * TAU;
          this._spawnFoam({ x: Math.cos(a), y: Math.sin(a) }, "spark", 120 + Math.random() * 140, 4.5 + Math.random() * 3.5);
        }
      } else {
        this.sparkAccum = 0;
      }

      this.rot += this.angVel * dt;
      const angDrag = this.surfaceType === "icy" ? 1.5 : 4.6;
      this.angVel = clamp(this.angVel * Math.exp(-angDrag * dt), -12, 12);

      if (world.decals && spd > 320) {
        this.skidAccum += dt;
        if (this.skidAccum >= 0.045) {
          this.skidAccum = 0;
          const px = (-this.vy / spd) * 10;
          const py = (this.vx / spd) * 10;
          const alpha = clamp((spd - 320) / 800, 0.06, 0.24);
          world.decals.addSkid(this.prevX + px, this.prevY + py, this.x + px, this.y + py, alpha);
          world.decals.addSkid(this.prevX - px, this.prevY - py, this.x - px, this.y - py, alpha);
        }
      }
      this.prevX = this.x;
      this.prevY = this.y;
      this._updateFoam(dt);
    }

    _handleWallImpact(impact) {
      if (impact > 75) {
        this.angVel += (Math.random() - 0.5) * 8 * clamp(impact / 380, 0.3, 1.3);
        if (this.onImpact) this.onImpact(impact);
        if (this.isPlayer) {
          window.FF.Sound.play(impact > 260 ? "bump_hard" : "bump_soft", impact > 260 ? 0.58 : 0.34, 0.88 + Math.random() * 0.16);
        }
      }
      if (impact > 110 && this.wallPenaltyCd <= 0) {
        this.wallPenaltyCd = 0.45;
        if (this.onWallScraped) this.onWallScraped(impact);
      }
    }

    _spawnFoam(nd, kind = "white", customSpd = 0, customR = 0) {
      const pq = window.FF.State.graphics.particles || 0;
      const maxP = pq === 0 ? 22 : pq === 1 ? 52 : 90;
      if (this.foam.length >= maxP) this.foam.shift();
      const ox = this.x + nd.x * 26, oy = this.y + nd.y * 26;
      const a = Math.atan2(nd.y, nd.x) + (Math.random() - 0.5) * 0.44;
      const spd = customSpd > 0 ? customSpd : 260 + Math.random() * 170;
      this.foam.push({
        x: ox, y: oy,
        vx: this.vx * 0.2 + Math.cos(a) * spd,
        vy: this.vy * 0.2 + Math.sin(a) * spd,
        r: customR > 0 ? customR : 7 + Math.random() * 4.5,
        grow: kind === "spark" ? 4 : 20 + Math.random() * 16,
        age: 0,
        life: kind === "spark" ? 0.16 + Math.random() * 0.1 : 0.22 + Math.random() * 0.18,
        kind,
      });
    }

    _updateFoam(dt) {
      const damp = Math.exp(-3.6 * dt);
      for (let i = this.foam.length - 1; i >= 0; i--) {
        const p = this.foam[i];
        p.age += dt;
        if (p.age >= p.life) { this.foam.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= damp; p.vy *= damp;
        p.r += p.grow * dt;
      }
    }

    drawFoam(ctx) {
      if (this.foam.length === 0) return;
      for (let i = 0; i < this.foam.length; i++) {
        const p = this.foam[i];
        const u = clamp(p.age / p.life, 0, 1);
        ctx.globalAlpha = Math.sin(Math.min(1, u * 5) * Math.PI * 0.5) * (1 - Math.pow(u, 1.65)) * 0.9;
        ctx.drawImage(getCloudSprite(p.kind || "white"), p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
      }
      ctx.globalAlpha = 1;
    }

    draw(ctx, shadows) {
      ctx.save();
      ctx.translate(this.x, this.y);
      if (this.fallScale < 0.999) {
        ctx.scale(this.fallScale, this.fallScale);
        ctx.globalAlpha *= Math.max(0.05, this.fallAlpha);
      }

      if (shadows && this.fallScale > 0.92) {
        ctx.fillStyle = "rgba(8, 12, 20, 0.28)";
        ctx.beginPath(); ctx.arc(3, 6, 23, 0, TAU); ctx.fill();
      }

      // 5-Spoke Spinning Caster Base
      ctx.save();
      ctx.rotate(this.rot);
      for (let i = 0; i < 5; i++) {
        const a = (i * TAU) / 5;
        const ex = Math.cos(a) * 21, ey = Math.sin(a) * 21;
        ctx.strokeStyle = "#2b313e"; ctx.lineWidth = 4; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.strokeStyle = "#b8c0ce"; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(ex * 0.78, ey * 0.78); ctx.stroke();
        ctx.fillStyle = "#181c24"; ctx.beginPath(); ctx.arc(ex, ey, 3.3, 0, TAU); ctx.fill();
      }
      ctx.restore();

      // Classic CO₂ Office Chair + Glossy Crimson Fire Extinguisher
      ctx.save();
      ctx.rotate(this.visualFacing);
      ctx.fillStyle = "#1e2430"; roundRect(ctx, -16, -16, 32, 32, 11); ctx.fill();
      ctx.fillStyle = this.chairColor; roundRect(ctx, -13, -13.5, 27, 27, 9); ctx.fill();
      ctx.fillStyle = "#1a202b";
      roundRect(ctx, -9, -17.5, 18, 4.5, 2.2); ctx.fill();
      roundRect(ctx, -9, 13, 18, 4.5, 2.2); ctx.fill();
      ctx.fillStyle = this.chairColor; roundRect(ctx, -18, -13, 8, 26, 4); ctx.fill();
      ctx.fillStyle = this.accentColor; roundRect(ctx, -17, -9, 3, 18, 1.5); ctx.fill();

      // Rear-Mounted Fire Extinguisher
      ctx.fillStyle = "#e84b3c"; roundRect(ctx, -26, -5.5, 14, 11, 4.5); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.35)"; roundRect(ctx, -24, -4, 9, 2.5, 1.2); ctx.fill();
      ctx.fillStyle = "#faf7f0"; ctx.fillRect(-20, -5.5, 3.5, 11);
      ctx.fillStyle = "#1d222e";
      ctx.beginPath(); ctx.moveTo(-26, -2); ctx.lineTo(-32, -5.5); ctx.lineTo(-32, 5.5); ctx.lineTo(-26, 2); ctx.closePath(); ctx.fill();
      if (this.isThrusting && this.controlsEnabled) {
        ctx.fillStyle = this.isAirBraking ? "rgba(130, 236, 255, 0.92)" : "rgba(255, 255, 255, 0.92)";
        ctx.beginPath(); ctx.arc(-34, 0, 5.5, 0, TAU); ctx.fill();
      }

      // Stylized Top-Down Driver
      ctx.fillStyle = this.shirtColor; roundRect(ctx, -8, -11.5, 14, 23, 7); ctx.fill();
      ctx.fillStyle = this.skinColor; ctx.beginPath(); ctx.arc(3.5, 0, 7.6, 0, TAU); ctx.fill();
      ctx.fillStyle = this.hairColor;
      ctx.beginPath(); ctx.arc(1.5, 0, 7.4, Math.PI * 0.45, Math.PI * 1.55); ctx.fill();
      ctx.beginPath(); ctx.arc(0.5, 0, 5.8, 0, TAU); ctx.fill();

      if (this.wallScraping) {
        ctx.strokeStyle = "rgba(255, 110, 50, 0.85)"; ctx.lineWidth = 2.8;
        ctx.beginPath(); ctx.arc(0, 0, 24, 0, TAU); ctx.stroke();
      }
      ctx.restore();
      ctx.restore();
    }
  }

  class PlayerChair extends ChairBase {
    constructor(x, y, facingAngle = 0, profile = null) {
      const cfg = window.FF.State.getChairConfig();
      super({
        isPlayer: true,
        name: (profile && profile.name) || "YOU",
        chairColor: (profile && profile.chairColor) || cfg.color,
        accentColor: (profile && profile.accentColor) || cfg.accent,
        x, y, facingAngle,
      });
      this.shakeTrauma = 0;
      this.onImpact = (spd) => this.addShake(clamp((spd - 90) / 520, 0.08, 0.52));
    }

    addShake(amt) {
      if (!window.FF.State.screenShakeEnabled) return;
      this.shakeTrauma = Math.min(1, this.shakeTrauma + amt);
    }

    applyInput(dt, input, mouseWorldX, mouseWorldY) {
      if (this.controlsEnabled) {
        if (input.touchSteerActive) {
          this.facingAngle = input.touchAngle;
        } else {
          const dx = mouseWorldX - this.x, dy = mouseWorldY - this.y;
          if (dx * dx + dy * dy > 16) this.facingAngle = Math.atan2(dy, dx);
        }
        this.isThrusting = (!input.uiHovered && !!input.spray) || !!input.touchBoost;
      } else {
        this.isThrusting = false;
      }

      if (this.shakeTrauma > 0.001) this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.4);

      if (this.controlsEnabled && this.isThrusting) {
        window.FF.Sound.setSpray(0.92, this.isAirBraking ? 1.48 : 1.18);
      } else {
        window.FF.Sound.setSpray(0, 1);
      }
    }

    drawAimOverlay(ctx) {
      if (!this.controlsEnabled) return;
      ctx.save();
      ctx.translate(this.x, this.y);
      const td = this.getThrustDir();
      const px = -td.y, py = td.x;

      const spd = Math.hypot(this.vx, this.vy);
      if (spd > 90) {
        const proj = Math.min(spd * 0.24, 210);
        const vx = this.vx / spd, vy = this.vy / spd;
        ctx.strokeStyle = this.isAirBraking ? "rgba(88, 224, 255, 0.85)" : "rgba(255, 255, 255, 0.24)";
        ctx.lineWidth = 2.2;
        ctx.setLineDash([7, 7]);
        ctx.beginPath(); ctx.moveTo(vx * 28, vy * 28); ctx.lineTo(vx * (28 + proj), vy * (28 + proj)); ctx.stroke();
        ctx.setLineDash([]);
      }

      const col = this.isAirBraking ? "rgba(56, 200, 248, 0.96)" : "rgba(232, 75, 60, 0.92)";
      const tipLen = this.isThrusting ? 56 : 44;
      const tx = td.x * tipLen, ty = td.y * tipLen;
      ctx.strokeStyle = col; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(td.x * 30, td.y * 30); ctx.lineTo(tx - td.x * 4, ty - td.y * 4); ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - td.x * 11 + px * 6.5, ty - td.y * 11 + py * 6.5);
      ctx.lineTo(tx - td.x * 11 - px * 6.5, ty - td.y * 11 - py * 6.5);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  class GhostChair extends ChairBase {
    constructor(samples, opts = {}) {
      super(Object.assign({ isPlayer: false, name: opts.name || "PB GHOST", chairColor: opts.chairColor || "#f5c842", accentColor: "#fff3b0" }, opts));
      this.isGhost = true;
      this.samples = Array.isArray(samples) ? samples : [];
      this.visible = false;
    }

    setTime(tSec) {
      const s = this.samples;
      if (!s || s.length < 2 || tSec < 0 || tSec > s[s.length - 1][0] + 0.15) { this.visible = false; return; }
      this.visible = true;
      let lo = 0, hi = s.length - 1;
      while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (s[mid][0] <= tSec) lo = mid; else hi = mid; }
      const a = s[lo], b = s[hi];
      const u = clamp((tSec - a[0]) / Math.max(1e-4, b[0] - a[0]), 0, 1);
      this.x = a[1] + (b[1] - a[1]) * u;
      this.y = a[2] + (b[2] - a[2]) * u;
      this.rot = lerpAngle(a[3], b[3], u);
      this.facingAngle = lerpAngle(a[4], b[4], u);
      this.visualFacing = this.facingAngle;
      this.isThrusting = !!(a[5] || b[5]);
    }

    draw(ctx) {
      if (!this.visible) return;
      ctx.save();
      ctx.globalAlpha = 0.44;
      super.draw(ctx, false);
      ctx.strokeStyle = this.chairColor; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(this.x, this.y, 26, 0, TAU); ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.font = '800 10px "Inter", "Segoe UI", sans-serif';
      const w = ctx.measureText(this.name).width + 14;
      ctx.fillStyle = "rgba(15, 23, 42, 0.74)";
      roundRect(ctx, this.x - w * 0.5, this.y - 45, w, 17, 5); ctx.fill();
      ctx.fillStyle = this.chairColor; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(this.name, this.x, this.y - 36.5);
      ctx.restore();
    }
  }

  window.FF.Entities = { FloorDecals, ChairBase, PlayerChair, GhostChair };
})();
