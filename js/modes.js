window.FF = window.FF || {};

/**
 * FF.Modes — Offline Time Trials (Solo, Hot Seat 2-6P, Wall-Less Endless Mode, Track Editor)
 */
(function () {
  const { FloorDecals, PlayerChair, GhostChair } = window.FF.Entities;
  const OfficeMap = window.FF.OfficeMap;

  class TimeTrialsBase {
    constructor(callbacks) {
      this.onToast = callbacks.onToast || (() => {});
      this.onFinished = callbacks.onFinished || (() => {});
      this.onHotSeatTurn = callbacks.onHotSeatTurn || (() => {});
      this.hotSeatCfg = callbacks.hotSeat || null;
      this.endlessCfg = callbacks.endless || null;
      this.trackOverride = callbacks.trackOverride || null;
      this.fromEditor = !!callbacks.fromEditor;

      this.map = new OfficeMap();
      this.decals = new FloorDecals();
      this.player = null;
      this.ghostChair = null;
      this.chairs = [];
      this.isFinished = false;
      this.animTime = 0;

      this.setup();
      this.map.rebuildCache();
    }

    _resolveTrack() {
      if (this.trackOverride) return this.trackOverride;
      const S = window.FF.State;
      return S.getTrackById(S.selectedTrackId);
    }

    spawnPlayer(x, y, facing = 0, profile = null) {
      this.player = new PlayerChair(x, y, facing, profile);
      this.chairs.push(this.player);
      return this.player;
    }

    stepPhysics(dt, input, mouseWorldX, mouseWorldY) {
      this.animTime += dt;
      if (this.player) this.player.applyInput(dt, input, mouseWorldX, mouseWorldY);
      for (const c of this.chairs) c.update(dt, this);
      this.decals.update(dt);
      this.updateMode(dt);
    }

    drawWorld(ctx, viewRect = null) {
      const shadows = !!window.FF.State.graphics.shadows;
      this.map.draw(ctx, viewRect);
      this.decals.draw(ctx);
      for (const c of this.chairs) c.drawFoam(ctx);
      if (this.ghostChair) this.ghostChair.draw(ctx);
      for (const c of this.chairs) c.draw(ctx, shadows);
      if (this.player) this.player.drawAimOverlay(ctx);
    }

    getBaseHud() {
      const p = this.player;
      const cfg = window.FF.State.getChairConfig();
      return {
        modeTitle: "TIME TRIAL",
        primary: "",
        secondary: "",
        hint: cfg.controlsTip,
        countdown: "",
        markers: [],
        speedKmh: p ? p.getSpeedKmh() : 0,
        surface: p ? p.surfaceLabel : "TRACK",
        wallScraping: p ? p.wallScraping : false,
        isThrusting: p ? p.isThrusting : false,
        isAirBraking: p ? p.isAirBraking : false,
        liveBoard: null,
      };
    }
  }

  // =========================================================================
  // 1. SOLO TIME TRIALS & TRACKMANIA-STYLE HOT SEAT (2-6P)
  // =========================================================================
  class TimeTrialsMode extends TimeTrialsBase {
    setup() {
      const S = window.FF.State;
      this.track = this._resolveTrack();
      this.map.setTrack(this.track);
      const sp = this.map.spline;
      const startSeg = sp.closed ? sp.pts.length - 3 : 1;
      const p0 = sp.pts[startSeg];
      this.startPose = { x: p0.x, y: p0.y, facing: Math.atan2(p0.ty, p0.tx), seg: startSeg };
      this.respawnPose = Object.assign({}, this.startPose);

      this.isHotSeat = !!(this.hotSeatCfg && Array.isArray(this.hotSeatCfg.players) && this.hotSeatCfg.players.length >= 2);
      this.runTime = 0;
      this.runsDone = 0;
      this.passedCPs = new Set();
      this.halfwayPassed = false;
      this.lastSeg = startSeg;
      this.curSplits = [];
      this.refSplits = null;
      this.lastDeltaText = "";
      this.recSamples = [];
      this.recAccum = 0;

      this.countdown = 1.8;
      this.lastCdInt = 4;
      this.goBanner = 0;
      this.runStarted = false;
      this.awaitingHandover = false;

      if (this.isHotSeat) {
        const pal = [
          { chair: "#2563eb", accent: "#60a5fa" },
          { chair: "#e84b3c", accent: "#ff948a" },
          { chair: "#16a34a", accent: "#86efac" },
          { chair: "#7c3aed", accent: "#c4b5fd" },
          { chair: "#ea580c", accent: "#fdba74" },
          { chair: "#0891b2", accent: "#67e8f9" },
        ];
        this.runsPerPlayer = Math.max(1, Math.min(3, this.hotSeatCfg.runsPerPlayer || 2));
        this.hsPlayers = this.hotSeatCfg.players.map((name, idx) => ({
          idx,
          name: String(name || `Driver ${idx + 1}`).slice(0, 18),
          chairColor: pal[idx % pal.length].chair,
          accentColor: pal[idx % pal.length].accent,
          bestTime: 9999,
        }));
        this.turnQueue = [];
        for (let r = 1; r <= this.runsPerPlayer; r++) {
          for (let i = 0; i < this.hsPlayers.length; i++) this.turnQueue.push({ playerIdx: i, runNum: r });
        }
        this.turnCursor = 0;
        this.leaderTime = 9999;
        this.leaderName = "";
        this.leaderGhostSamples = null;

        this.spawnPlayer(this.startPose.x, this.startPose.y, this.startPose.facing, this.hsPlayers[0]);
        this.player.lastTrackSeg = this.startPose.seg;
        this.player.controlsEnabled = false;
        this._emitHotSeatHandover();
      } else {
        this.personalBest = S.records.best_tt_times[this.track.id] || 9999;
        const savedGhost = S.records.best_tt_ghosts[this.track.id];
        if (Array.isArray(savedGhost) && savedGhost.length > 4) {
          this.ghostChair = new GhostChair(savedGhost, { name: "PB GHOST", chairColor: "#f5c842" });
        }
        this.spawnPlayer(this.startPose.x, this.startPose.y, this.startPose.facing);
        this.player.lastTrackSeg = this.startPose.seg;
        this._resetRunClock();
      }
    }

    _sortedHotSeat() { return this.hsPlayers.slice().sort((a, b) => a.bestTime - b.bestTime); }

    _emitHotSeatHandover() {
      const S = window.FF.State;
      const turn = this.turnQueue[this.turnCursor];
      const pl = this.hsPlayers[turn.playerIdx];
      this.awaitingHandover = true;
      this.player.chairColor = pl.chairColor;
      this.player.accentColor = pl.accentColor;
      this.player.name = pl.name;
      this.player.teleport(this.startPose.x, this.startPose.y, this.startPose.facing, this.startPose.seg);
      this.player.controlsEnabled = false;
      this.decals.clear();
      if (this.leaderGhostSamples) {
        this.ghostChair = new GhostChair(this.leaderGhostSamples, { name: `LEADER (${this.leaderName})`, chairColor: "#f5c842" });
      }
      this.onHotSeatTurn({
        playerName: pl.name, playerColor: pl.chairColor,
        runNum: turn.runNum, totalRuns: this.runsPerPlayer, trackName: this.track.name,
        targetTime: this.leaderTime < 9999 ? `${S.formatTime(this.leaderTime)} (${this.leaderName})` : null,
        standings: this._sortedHotSeat().map((p, idx) => ({ rank: idx + 1, name: p.name, color: p.chairColor, time: S.formatTime(p.bestTime) })),
      });
    }

    beginHotSeatTurn() {
      if (!this.isHotSeat || !this.awaitingHandover) return;
      this.awaitingHandover = false;
      this._resetRunClock();
    }

    _resetRunClock() {
      this.decals.clear();
      this.respawnPose = Object.assign({}, this.startPose);
      this.player.teleport(this.startPose.x, this.startPose.y, this.startPose.facing, this.startPose.seg);
      this.player.controlsEnabled = false;
      this.isFinished = false;
      this.countdown = 1.8;
      this.lastCdInt = 4;
      this.goBanner = 0;
      this.runStarted = false;
      this.runTime = 0;
      this.passedCPs.clear();
      this.halfwayPassed = false;
      this.lastSeg = this.startPose.seg;
      this.curSplits = [];
      this.lastDeltaText = "";
      this.recSamples = [];
      this.recAccum = 0;
      if (this.ghostChair) this.ghostChair.setTime(-1);
    }

    resetPlayer() {
      if (this.awaitingHandover) return;
      this._resetRunClock();
    }

    respawnAtCheckpoint() {
      if (!this.runStarted || this.isFinished || this.awaitingHandover) return;
      const rp = this.respawnPose;
      this.player.teleport(rp.x, rp.y, rp.facing, rp.seg);
    }

    updateMode(dt) {
      if (this.isFinished || this.awaitingHandover) return;
      if (this.goBanner > 0) this.goBanner = Math.max(0, this.goBanner - dt);

      if (!this.runStarted) {
        this.countdown -= dt;
        const sec = Math.ceil(this.countdown / 0.6);
        if (sec < this.lastCdInt && sec >= 1) {
          this.lastCdInt = sec;
          window.FF.Sound.play("countdown_tick", 0.5, 1 + (3 - sec) * 0.08);
        }
        if (this.countdown <= 0) {
          this.runStarted = true;
          this.goBanner = 0.7;
          window.FF.Sound.play("countdown_go", 0.65, 1.0);
          this.player.controlsEnabled = true;
        }
        return;
      }

      this.runTime += dt;
      if (this.ghostChair) this.ghostChair.setTime(this.runTime);

      // Record ghost at 15 Hz (up to 2,400 samples = 160s of long stage coverage!)
      this.recAccum += dt;
      if (this.recAccum >= 0.066 && this.recSamples.length < 2400) {
        this.recAccum = 0;
        const p = this.player;
        this.recSamples.push([
          Math.round(this.runTime * 100) / 100,
          Math.round(p.x), Math.round(p.y),
          Math.round(p.rot * 100) / 100,
          Math.round(p.facingAngle * 100) / 100,
          p.isThrusting ? 1 : 0,
        ]);
      }

      const sp = this.map.spline;
      const m = sp.pts.length;
      const seg = this.player.lastTrackSeg >= 0 ? this.player.lastTrackSeg : 0;

      for (const cp of sp.checkpoints) {
        if (!this.passedCPs.has(cp.cpIndex) && Math.abs(seg - cp.seg) <= 7) {
          this.passedCPs.add(cp.cpIndex);
          this.curSplits[cp.cpIndex] = this.runTime;
          this.respawnPose = { x: cp.pt.x, y: cp.pt.y, facing: Math.atan2(cp.pt.ty, cp.pt.tx), seg: cp.seg };
          window.FF.Sound.play("checkpoint", 0.42, 1.0 + cp.cpIndex * 0.04);
          if (this.refSplits && this.refSplits[cp.cpIndex] > 0) {
            const diff = this.runTime - this.refSplits[cp.cpIndex];
            const sign = diff <= 0 ? "-" : "+";
            this.lastDeltaText = `${sign}${Math.abs(diff).toFixed(2)}s`;
            this.onToast(this.lastDeltaText, diff <= 0 ? "#34d399" : "#fb7185");
          }
        }
      }
      if (seg >= m * 0.42 && seg <= m * 0.62) this.halfwayPassed = true;

      const allCPs = sp.checkpoints.length > 0 ? this.passedCPs.size >= sp.checkpoints.length : this.halfwayPassed;
      if (sp.closed) {
        if (allCPs && this.lastSeg >= m - 14 && seg <= 12) this._completeRun();
      } else {
        if (allCPs && seg >= m - 5) this._completeRun();
      }
      this.lastSeg = seg;
    }

    _completeRun() {
      const S = window.FF.State;
      const t = this.runTime;
      const medal = S.getMedal(this.track, t);
      this.runsDone++;

      if (this.isHotSeat) {
        const turn = this.turnQueue[this.turnCursor];
        const pl = this.hsPlayers[turn.playerIdx];
        if (t < pl.bestTime) pl.bestTime = t;
        if (t < this.leaderTime) {
          this.leaderTime = t; this.leaderName = pl.name;
          this.leaderGhostSamples = this.recSamples.slice();
          this.refSplits = this.curSplits.slice();
          window.FF.Sound.play("victory", 0.6, 1.05);
          this.onToast(`NEW LEADER! ${pl.name} • ${S.formatTime(t)} (${medal.label})`, "#f5c842");
        } else {
          window.FF.Sound.play("lap_chime", 0.55, 1.0);
          this.onToast(`${pl.name}: ${S.formatTime(t)} (${medal.label})`, "#6ce3b3");
        }
        this.turnCursor++;
        if (this.turnCursor >= this.turnQueue.length) this._finishHotSeat();
        else { window.FF.Sound.stopSpray(); this._emitHotSeatHandover(); }
        return;
      }

      const isNewPB = S.recordTimeTrialLap(this.track.id, t, this.recSamples);
      if (isNewPB) {
        this.personalBest = t;
        this.refSplits = this.curSplits.slice();
        this.ghostChair = new GhostChair(this.recSamples.slice(), { name: "PB GHOST", chairColor: "#f5c842" });
        window.FF.Sound.play("victory", 0.65, 1.04);
      } else {
        window.FF.Sound.play("lap_chime", 0.55, 1.0);
      }

      if (this.map.spline.closed) {
        this.runTime = 0; this.passedCPs.clear(); this.halfwayPassed = false;
        this.recSamples = []; this.recAccum = 0; this.curSplits = [];
        if (isNewPB) this.onToast(`NEW PB! ${S.formatTime(t)}`, medal.color);
      } else {
        this.isFinished = true;
        this.player.controlsEnabled = false;
        window.FF.Sound.stopSpray();
        const m = this.track.medals || S.estimateMedals(this.track);
        this.onFinished({
          title: isNewPB ? "NEW PERSONAL BEST!" : "STAGE COMPLETE!",
          subtitle: `${this.track.name} • ${S.formatTime(t)}`,
          badge: `${medal.label} MEDAL`,
          rows: [
            { rank: "A", name: "Author Medal", value: S.formatTime(m.author), highlight: t <= m.author },
            { rank: "G", name: "Gold Medal", value: S.formatTime(m.gold), highlight: t <= m.gold && t > m.author },
            { rank: "S", name: "Silver Medal", value: S.formatTime(m.silver), highlight: t <= m.silver && t > m.gold },
            { rank: "PB", name: "Personal Best", value: S.formatTime(this.personalBest), highlight: isNewPB },
          ],
          canNextTrack: !this.fromEditor,
        });
      }
    }

    _finishHotSeat() {
      this.isFinished = true;
      this.awaitingHandover = false;
      this.player.controlsEnabled = false;
      window.FF.Sound.stopSpray();
      window.FF.Sound.play("victory", 0.7, 1.0);
      const S = window.FF.State;
      S.recordHotSeatMatch();
      const sorted = this._sortedHotSeat();
      const winner = sorted[0];
      const winMedal = S.getMedal(this.track, winner.bestTime);
      this.onFinished({
        title: `${winner.name.toUpperCase()} WINS HOT SEAT!`,
        subtitle: `${this.track.name} • Best ${S.formatTime(winner.bestTime)} • ${winMedal.label}`,
        badge: `HOT SEAT CHAMPION (${this.runsPerPlayer} RUNS EACH)`,
        rows: sorted.map((pl, idx) => {
          const m = S.getMedal(this.track, pl.bestTime);
          const gap = idx > 0 && pl.bestTime < 9999 && winner.bestTime < 9999 ? ` (+${(pl.bestTime - winner.bestTime).toFixed(2)}s)` : "";
          return { rank: idx + 1, name: pl.name, value: `${S.formatTime(pl.bestTime)}${gap} • ${m.label}`, highlight: idx === 0 };
        }),
        canNextTrack: true,
      });
    }

    getHudState() {
      const s = this.getBaseHud();
      const S = window.FF.State;
      const m = this.track.medals || S.estimateMedals(this.track);
      const sp = this.map.spline;
      const pct = Math.min(100, Math.round(((this.player.lastTrackSeg || 0) / Math.max(1, sp.pts.length - 1)) * 100));

      if (this.isHotSeat) {
        const turn = this.turnQueue[Math.min(this.turnCursor, this.turnQueue.length - 1)];
        const pl = this.hsPlayers[turn.playerIdx];
        s.modeTitle = `HOT SEAT • ${this.track.name.toUpperCase()}`;
        s.primary = `${pl.name.toUpperCase()} · ${S.formatTime(this.runTime)}`;
        s.secondary = `RUN ${turn.runNum}/${this.runsPerPlayer} · ${pct}% · TARGET ${this.leaderTime < 9999 ? S.formatTime(this.leaderTime) : "NONE"}`;
        s.liveBoard = {
          title: "HOT SEAT STANDINGS",
          subtitle: `Turn ${Math.min(this.turnCursor + 1, this.turnQueue.length)}/${this.turnQueue.length}`,
          rows: this._sortedHotSeat().map((p, idx) => ({ rank: idx + 1, name: p.name, color: p.chairColor, time: S.formatTime(p.bestTime), highlight: p.idx === pl.idx })),
        };
      } else {
        const pbMedal = S.getMedal(this.track, this.personalBest);
        s.modeTitle = `${this.fromEditor ? "TEST DRIVE" : "TIME TRIAL"} • ${this.track.name.toUpperCase()}`;
        s.primary = `${S.formatTime(this.runTime)} ${this.lastDeltaText ? "· " + this.lastDeltaText : ""}`;
        s.secondary = `PROGRESS ${pct}% · CP ${this.passedCPs.size}/${sp.checkpoints.length} · PB ${S.formatTime(this.personalBest)} (${pbMedal.label})`;
        s.liveBoard = {
          title: "MEDAL TARGETS",
          subtitle: `${Math.round(sp.totalLen / 10)}m Stage`,
          rows: [
            { rank: "A", name: "Author", color: "#34d399", time: S.formatTime(m.author), highlight: this.personalBest <= m.author },
            { rank: "G", name: "Gold", color: "#f5c842", time: S.formatTime(m.gold), highlight: this.personalBest <= m.gold && this.personalBest > m.author },
            { rank: "S", name: "Silver", color: "#d4dce8", time: S.formatTime(m.silver), highlight: this.personalBest <= m.silver && this.personalBest > m.gold },
            { rank: "B", name: "Bronze", color: "#e09158", time: S.formatTime(m.bronze), highlight: this.personalBest <= m.bronze && this.personalBest > m.silver },
          ],
        };
      }

      if (!this.awaitingHandover) {
        if (!this.runStarted) s.countdown = String(Math.max(1, Math.ceil(this.countdown / 0.6)));
        else if (this.goBanner > 0) s.countdown = "GO!";
      }

      const markers = [];
      if (this.ghostChair && this.ghostChair.visible) markers.push({ x: this.ghostChair.x, y: this.ghostChair.y, color: "#f5c842", r: 4.5, shape: "dot" });
      const p = this.player;
      const spd = Math.hypot(p.vx, p.vy);
      markers.push({ x: p.x, y: p.y, color: p.chairColor || "#60a5fa", r: 6, shape: "player", dir: spd > 10 ? { x: p.vx / spd, y: p.vy / spd } : p.getThrustDir() });
      s.markers = markers;
      return s;
    }
  }

  // =========================================================================
  // 2. ENDLESS PROCEDURAL MODE (Infinite Non-Crossing Technical Stage!)
  // Generates varied corner complexes ahead while dynamically trimming tail
  // nodes behind the chair -> 100% crossing-free & locked 60-144 FPS forever!
  // =========================================================================
  class EndlessMode extends TimeTrialsBase {
    setup() {
      const S = window.FF.State;
      const cfg = this.endlessCfg || {};
      this.seed = Number(cfg.seed) || Math.floor(100000 + Math.random() * 900000);
      this.theme = (cfg.theme && S.THEMES[cfg.theme]) ? cfg.theme : (S.endlessTheme || "executive");
      this.halfW = 204;
      this.bestDist = S.records.best_endless_dist || 0;
      this.bestSectors = S.records.best_endless_sectors || 0;

      this.spawnPlayer(0, 0, 0);
      this._initSeed(this.seed);
    }

    _initSeed(seed) {
      const S = window.FF.State;
      this.seed = seed;
      this.rng = S.createRNG(seed);
      this.gx = 0;
      this.gy = 0;
      this.gAng = 0;
      this.lastPattern = -1;
      this.nextCpNumber = 0;
      this.nodes = [{ x: 0, y: 0, feature: "normal" }];

      // Launch straight + 8 varied procedural corner complexes ahead (~30,000px)
      this._addStraight(1800, 3);
      for (let i = 0; i < 8; i++) this._appendComplex();

      this.baseDist = 0;
      this.startLineActive = true;
      this.passedCpIds = new Set();
      this.sectorsCleared = 0;
      this.distanceMeters = 0;
      this.elapsedTime = 0;
      this.extensionsCount = 0;
      this.trimsCount = 0;
      this.fallingOff = false;
      this.fallTimer = 0;
      this.beatBestThisRun = false;

      this.map.setTrack(
        { id: `endless_${seed}`, name: `Endless #${seed}`, theme: this.theme, closed: false, halfW: this.halfW, nodes: this.nodes },
        { isEndless: true, showStartLine: true }
      );

      const sp = this.map.spline;
      const p0 = sp.pts[1];
      this.startPose = { x: p0.x, y: p0.y, facing: Math.atan2(p0.ty, p0.tx), seg: 1 };
      this.respawnPose = Object.assign({}, this.startPose);

      this.decals.clear();
      this.player.teleport(this.startPose.x, this.startPose.y, this.startPose.facing, this.startPose.seg);
      this.player.controlsEnabled = false;

      this.countdown = 1.5;
      this.lastCdInt = 4;
      this.goBanner = 0;
      this.runStarted = false;
      this.isFinished = false;
    }

    _clampAng(a) {
      const lim = 64 * (Math.PI / 180);
      return a < -lim ? -lim : a > lim ? lim : a;
    }

    _pushNode(feature = "normal", cpNumber = undefined) {
      const node = { x: Math.round(this.gx), y: Math.round(this.gy), feature };
      if (cpNumber !== undefined) node.cpNumber = cpNumber;
      this.nodes.push(node);
    }

    _addStraight(len, steps = 2) {
      const ds = len / steps;
      for (let i = 0; i < steps; i++) {
        this.gx += Math.cos(this.gAng) * ds;
        this.gy += Math.sin(this.gAng) * ds;
        this._pushNode("normal");
      }
    }

    // Arc that strictly stays within [-64°, +64°] so X is monotonically increasing -> ZERO crossings forever!
    _addSafeArc(radius, targetDeg, steps = 4) {
      const DEG = Math.PI / 180;
      const startAng = this.gAng;
      const desiredEnd = this._clampAng(startAng + targetDeg * DEG);
      const totalRad = desiredEnd - startAng;
      if (Math.abs(totalRad) < 0.08) {
        this._addStraight(radius * 0.45, 2);
        return;
      }
      const dAng = totalRad / steps;
      for (let i = 0; i < steps; i++) {
        const ds = Math.abs(dAng) * radius;
        this.gAng += dAng * 0.5;
        this.gx += Math.cos(this.gAng) * ds;
        this.gy += Math.sin(this.gAng) * ds;
        this.gAng += dAng * 0.5;
        this._pushNode("normal");
      }
      this.gAng = desiredEnd;
    }

    _addSafeSpoon(rStart, rEnd, targetDeg, steps = 6) {
      const DEG = Math.PI / 180;
      const startAng = this.gAng;
      const desiredEnd = this._clampAng(startAng + targetDeg * DEG);
      const totalRad = desiredEnd - startAng;
      if (Math.abs(totalRad) < 0.12) {
        this._addStraight(800, 2);
        return;
      }
      const dAng = totalRad / steps;
      for (let i = 1; i <= steps; i++) {
        const u = i / steps;
        const r = rStart + (rEnd - rStart) * u;
        const ds = Math.abs(dAng) * r;
        this.gAng += dAng * 0.5;
        this.gx += Math.cos(this.gAng) * ds;
        this.gy += Math.sin(this.gAng) * ds;
        this.gAng += dAng * 0.5;
        this._pushNode("normal");
      }
      this.gAng = desiredEnd;
    }

    _pickTurnSign() {
      const deg = this.gAng * (180 / Math.PI);
      if (deg > 16) return -1;
      if (deg < -16) return 1;
      return this.rng() < 0.5 ? 1 : -1;
    }

    _appendComplex() {
      const r = this.rng;
      let pat = Math.floor(r() * 7);
      if (pat === this.lastPattern) pat = (pat + 1 + Math.floor(r() * 5)) % 7;
      this.lastPattern = pat;

      const s = this._pickTurnSign();
      const degNow = this.gAng * (180 / Math.PI);
      const room = s > 0 ? (62 - degNow) : (62 + degNow); // available turn degrees up to 124°!

      if (pat === 0) {
        // 1. High-Speed Drift Sweeper
        this._addStraight(1450 + r() * 550, 3);
        this._addSafeArc(1300 + r() * 450, s * Math.min(room, 54 + r() * 28), 4);
      } else if (pat === 1) {
        // 2. Counter-Thrust Air-Brake Bend
        this._addStraight(1300 + r() * 450, 2);
        this._addSafeArc(620 + r() * 120, s * Math.min(room, 82 + r() * 34), 5);
        this._addStraight(750 + r() * 250, 2);
      } else if (pat === 2) {
        // 3. Decreasing-Radius Drift Spoon
        this._addStraight(1200 + r() * 400, 2);
        this._addSafeSpoon(1380 + r() * 220, 660 + r() * 100, s * Math.min(room, 80 + r() * 32), 6);
        this._addStraight(700, 2);
      } else if (pat === 3) {
        // 4. Wide Double-Apex Bowl
        const halfTurn = Math.min(room * 0.48, 44 + r() * 14);
        this._addStraight(1200 + r() * 350, 2);
        this._addSafeArc(820 + r() * 140, s * halfTurn, 3);
        this._addStraight(420 + r() * 140, 1);
        this._addSafeArc(680 + r() * 120, s * halfTurn, 3);
      } else if (pat === 4) {
        // 5. Flowing Pendulum S-Esses
        const swing = Math.min(room, 52 + r() * 22);
        this._addStraight(1100 + r() * 300, 2);
        this._addSafeArc(880 + r() * 160, s * swing, 3);
        this._addSafeArc(840 + r() * 160, -s * (swing * 0.92), 3);
      } else if (pat === 5) {
        // 6. Flowing Drift Chicane
        const sw = Math.min(room, 50 + r() * 16);
        this._addStraight(1400 + r() * 450, 3);
        this._addSafeArc(560 + r() * 80, s * sw, 3);
        this._addStraight(340 + r() * 80, 1);
        this._addSafeArc(560 + r() * 80, -s * sw, 3);
        this._addStraight(750, 2);
      } else {
        // 7. Flat-Out Canyon Kink
        this._addStraight(1900 + r() * 600, 3);
        this._addSafeArc(1850 + r() * 450, s * Math.min(room, 36 + r() * 20), 3);
        this._addStraight(1050 + r() * 350, 2);
      }

      // Sector checkpoint gate at the end of every corner complex
      this.nextCpNumber++;
      const last = this.nodes[this.nodes.length - 1];
      last.feature = "checkpoint";
      last.cpNumber = this.nextCpNumber;
    }

    _maintainWindow() {
      const sp = this.map.spline;
      if (!sp) return;
      const seg = this.player.lastTrackSeg >= 0 ? this.player.lastTrackSeg : 0;
      const needExtend = (sp.pts.length - seg) < 360;
      if (!needExtend) return;

      const curNodeIdx = sp.pts[Math.min(sp.pts.length - 1, seg)].nodeIndex || 0;
      const prevNodeCount = this.nodes.length;
      const dirtyRects = [];

      // Compute dirty bounding box around old frontier + newly appended nodes
      const anchorIdx = Math.max(0, prevNodeCount - 3);
      for (let i = 0; i < 3; i++) this._appendComplex();
      this.extensionsCount++;

      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = anchorIdx; i < this.nodes.length; i++) {
        const n = this.nodes[i];
        if (n.x < minX) minX = n.x; if (n.y < minY) minY = n.y;
        if (n.x > maxX) maxX = n.x; if (n.y > maxY) maxY = n.y;
      }
      const pad = this.halfW + 360;
      dirtyRects.push({ x: minX - pad, y: minY - pad, w: (maxX - minX) + pad * 2, h: (maxY - minY) + pad * 2 });

      // Trim far-behind tail nodes so spline & memory remain bounded forever!
      if (curNodeIdx > 28 && this.nodes.length > 60) {
        const trimCount = Math.min(18, curNodeIdx - 14);
        // Find exact arc-length of the new node 0 so total distance never jumps!
        let trimDist = 0;
        for (let i = 0; i < sp.pts.length; i++) {
          if (sp.pts[i].nodeIndex >= trimCount) {
            trimDist = sp.pts[i].cumDist;
            break;
          }
        }
        this.baseDist += trimDist;
        this.nodes.splice(0, trimCount);
        this.startLineActive = false;
        this.trimsCount++;
      }

      this.map.setTrack(
        { id: `endless_${this.seed}`, name: `Endless #${this.seed}`, theme: this.theme, closed: false, halfW: this.halfW, nodes: this.nodes },
        { isEndless: true, showStartLine: this.startLineActive, dirtyRects }
      );

      // Re-anchor player & respawn pose cleanly on the updated spline!
      const pHit = this.map.findClosestSplinePoint(this.player.x, this.player.y, -1);
      this.player.lastTrackSeg = pHit.idx;
      const rHit = this.map.findClosestSplinePoint(this.respawnPose.x, this.respawnPose.y, -1);
      this.respawnPose.seg = rHit.idx;
    }

    rollNewSeed(themeOverride = null) {
      if (themeOverride && window.FF.State.THEMES[themeOverride]) {
        this.theme = themeOverride;
        window.FF.State.endlessTheme = themeOverride;
        window.FF.State.save();
      }
      const newSeed = Math.floor(100000 + Math.random() * 900000);
      this._initSeed(newSeed);
    }

    resetPlayer() {
      this._initSeed(this.seed);
    }

    respawnAtCheckpoint() {
      if (!this.runStarted || this.isFinished || this.fallingOff) return;
      const rp = this.respawnPose;
      this.player.teleport(rp.x, rp.y, rp.facing, rp.seg);
    }

    _triggerFallOff() {
      this.fallingOff = true;
      this.fallTimer = 0;
      this.player.controlsEnabled = false;
      this.player.isThrusting = false;
      this.player.angVel += (Math.random() < 0.5 ? 1 : -1) * 16;
      window.FF.Sound.stopSpray();
      window.FF.Sound.play("bump_hard", 0.52, 0.58);
      this.onToast("FELL OFF!", "#fb7185");
    }

    _finishEndlessRun() {
      this.isFinished = true;
      this.fallingOff = false;
      this.player.controlsEnabled = false;
      window.FF.Sound.stopSpray();
      const S = window.FF.State;
      const prevBest = S.records.best_endless_dist || 0;
      const isNewRec = S.recordEndlessRun(this.distanceMeters, this.sectorsCleared);
      this.bestDist = Math.max(this.bestDist, S.records.best_endless_dist || 0);
      this.bestSectors = Math.max(this.bestSectors, S.records.best_endless_sectors || 0);
      if (isNewRec && this.distanceMeters > prevBest) window.FF.Sound.play("victory", 0.6, 1.02);

      this.onFinished({
        title: isNewRec && this.distanceMeters > prevBest ? "NEW ENDLESS RECORD!" : "YOU FELL OFF!",
        subtitle: `Seed #${this.seed} • ${S.formatTime(this.elapsedTime)}`,
        badge: `${this.distanceMeters.toLocaleString()} METERS`,
        rows: [
          { rank: "M", name: "Distance", value: `${this.distanceMeters.toLocaleString()} m`, highlight: isNewRec },
          { rank: "PB", name: "Best Distance", value: `${this.bestDist.toLocaleString()} m`, highlight: false },
          { rank: "S", name: "Sectors Cleared", value: `${this.sectorsCleared} (Best ${this.bestSectors})`, highlight: false },
        ],
        canNextTrack: true,
        nextLabel: "New Seed",
      });
    }

    updateMode(dt) {
      if (this.isFinished) return;
      if (this.goBanner > 0) this.goBanner = Math.max(0, this.goBanner - dt);

      if (!this.runStarted) {
        this.countdown -= dt;
        const sec = Math.ceil(this.countdown / 0.5);
        if (sec < this.lastCdInt && sec >= 1) {
          this.lastCdInt = sec;
          window.FF.Sound.play("countdown_tick", 0.5, 1 + (3 - sec) * 0.08);
        }
        if (this.countdown <= 0) {
          this.runStarted = true;
          this.goBanner = 0.7;
          window.FF.Sound.play("countdown_go", 0.65, 1.0);
          this.player.controlsEnabled = true;
        }
        return;
      }

      if (this.fallingOff) {
        this.fallTimer += dt;
        const u = Math.min(1, this.fallTimer / 0.62);
        this.player.fallScale = Math.max(0.18, 1 - u * 0.82);
        this.player.fallAlpha = Math.max(0.08, 1 - u * 0.92);
        this.player.vx *= Math.exp(-2.4 * dt);
        this.player.vy *= Math.exp(-2.4 * dt);
        if (this.fallTimer >= 0.62) this._finishEndlessRun();
        return;
      }

      // Wall-less drop-off check!
      if (this.player.offTrack) {
        this._triggerFallOff();
        return;
      }

      this.elapsedTime += dt;
      this._maintainWindow();

      const sp = this.map.spline;
      const seg = Math.max(0, Math.min(sp.pts.length - 1, this.player.lastTrackSeg >= 0 ? this.player.lastTrackSeg : 0));
      const totalPx = this.baseDist + sp.pts[seg].cumDist;
      const curMeters = Math.floor(totalPx / 10);
      if (curMeters > this.distanceMeters) {
        const oldBest = window.FF.State.records.best_endless_dist || 0;
        this.distanceMeters = curMeters;
        if (this.distanceMeters > this.bestDist) this.bestDist = this.distanceMeters;
        if (!this.beatBestThisRun && oldBest > 0 && this.distanceMeters > oldBest) {
          this.beatBestThisRun = true;
          this.onToast("NEW RECORD!", "#f5c842");
        }
      }

      for (const cp of sp.checkpoints) {
        if (!this.passedCpIds.has(cp.cpId) && Math.abs(seg - cp.seg) <= 8) {
          this.passedCpIds.add(cp.cpId);
          this.sectorsCleared++;
          this.respawnPose = { x: cp.pt.x, y: cp.pt.y, facing: Math.atan2(cp.pt.ty, cp.pt.tx), seg: cp.seg };
          window.FF.Sound.play("checkpoint", 0.40, 1.04);

          const S = window.FF.State;
          S.recordEndlessRun(this.distanceMeters, this.sectorsCleared);
          this.bestDist = Math.max(this.bestDist, S.records.best_endless_dist || 0);
          this.bestSectors = Math.max(this.bestSectors, S.records.best_endless_sectors || 0);
        }
      }
    }

    getHudState() {
      const s = this.getBaseHud();
      s.primary = `${this.distanceMeters.toLocaleString()} m`;
      s.secondary = `BEST ${this.bestDist.toLocaleString()} m · ${this.sectorsCleared} SECTORS`;
      s.isEndless = true;
      if (!this.runStarted) s.countdown = String(Math.max(1, Math.ceil(this.countdown / 0.5)));
      else if (this.goBanner > 0) s.countdown = "GO!";
      s.liveBoard = null;

      const p = this.player;
      const spd = Math.hypot(p.vx, p.vy);
      s.markers = [{
        x: p.x, y: p.y, color: p.chairColor || "#60a5fa", r: 6, shape: "player",
        dir: spd > 10 ? { x: p.vx / spd, y: p.vy / spd } : p.getThrustDir(),
      }];
      return s;
    }
  }

  window.FF.Modes = { TimeTrialsMode, EndlessMode };
})();
