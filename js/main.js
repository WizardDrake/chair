window.FF = window.FF || {};

/**
 * FF.App — 2D Top-Down Time Trials & Pinch-Free 2D Spline Editor Runtime
 */
(function () {
  const FIXED_DT = 1 / 60;

  class GameApp {
    constructor() {
      this.canvas = document.getElementById("game-canvas");
      this.ctx = this.canvas.getContext("2d", { alpha: false });

      this.activeMode = null;
      this.editor = null;
      this.testingFromEditor = false;
      this.lastHotSeatCfg = null;
      this.paused = false;

      // Live Menu Backdrop Track Preview
      this.previewMap = new window.FF.OfficeMap();
      this.previewAnimT = 0;

      this.cam = { x: 0, y: 0, zoom: 0.90, offX: 0, offY: 0 };

      this.keys = {};
      this.isTouchDevice = ("ontouchstart" in window) ||
        (navigator.maxTouchPoints > 0) ||
        !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

      this.input = {
        spray: false,
        mouseScreenX: 640,
        mouseScreenY: 360,
        mouseMoved: false,
        uiHovered: false,
        touchSteerActive: false,
        touchAngle: 0,
        touchBoost: false,
      };
      this._steerTouchId = null;
      this._boostTouchId = null;
      this._stickOriginX = 0;
      this._stickOriginY = 0;

      this.fpsFrames = 0;
      this.fpsTimer = 0;
      this.fps = 60;
      this.accum = 0;
      this.lastTs = performance.now();

      this.ui = new window.FF.UIController(this);

      this._resizeCanvas();
      window.addEventListener("resize", () => this._resizeCanvas());
      window.addEventListener("orientationchange", () => setTimeout(() => this._resizeCanvas(), 180));
      window.FF.State.on("graphics", () => {
        this._resizeCanvas();
        if (this.activeMode) this.activeMode.map.rebuildCache();
        if (this.editor) this.editor.rebuild();
        this.previewMap.rebuildCache();
      });

      this._bindInputs();
      this._bindTouchInputs();
      this._registerPWA();
      this.syncMobileMode();
      this.previewTrack(window.FF.State.getSelectedTrack());
      this.ui.showMenu();
      requestAnimationFrame((ts) => this._loop(ts));
    }

    _registerPWA() {
      if ("serviceWorker" in navigator && (location.protocol === "http:" || location.protocol === "https:")) {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      }
    }

    isMobileModeActive() {
      const pref = window.FF.State.mobileMode || "auto";
      if (pref === "on") return true;
      if (pref === "off") return false;
      return this.isTouchDevice;
    }

    syncMobileMode() {
      const active = this.isMobileModeActive();
      document.body.classList.toggle("mobile-mode", active);
      this.ui.syncFooterToggles();
    }

    previewTrack(trackObj) {
      if (!trackObj || !trackObj.nodes) return;
      this.previewMap.setTrack(trackObj);
      this.previewMap.rebuildCache();
    }

    _resizeCanvas() {
      const resMode = window.FF.State.graphics.render_res;
      const vw = window.innerWidth, vh = window.innerHeight;
      let w = vw, h = vh;
      if (resMode === 0) { h = 540; w = Math.round(h * (vw / Math.max(1, vh))); }
      else if (resMode === 1) { h = 720; w = Math.round(h * (vw / Math.max(1, vh))); }
      else { const dpr = Math.min(window.devicePixelRatio || 1, 2); w = Math.round(vw * dpr); h = Math.round(vh * dpr); }
      this.canvas.width = Math.max(320, w);
      this.canvas.height = Math.max(240, h);
    }

    _toCanvasCoords(e) {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * this.canvas.width,
        y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * this.canvas.height,
      };
    }

    _bindInputs() {
      const unlock = () => window.FF.Sound.unlock();

      window.addEventListener("mousemove", (e) => {
        const pt = this._toCanvasCoords(e);
        this.input.mouseScreenX = pt.x;
        this.input.mouseScreenY = pt.y;
        this.input.mouseMoved = true;
        this.input.uiHovered = e.target !== this.canvas;
        if (this.editor && !this.activeMode) {
          this.editor.onMouseMove(pt.x, pt.y, this.canvas.width, this.canvas.height);
        }
      });

      window.addEventListener("mousedown", (e) => {
        unlock();
        if (e.target !== this.canvas) return;
        const pt = this._toCanvasCoords(e);
        if (this.editor && !this.activeMode) {
          this.editor.onMouseDown(pt.x, pt.y, e.button, this.canvas.width, this.canvas.height);
          return;
        }
        if (e.button === 0) this.input.spray = true;
      });

      window.addEventListener("mouseup", (e) => {
        if (this.editor && !this.activeMode) this.editor.onMouseUp();
        if (e.button === 0) this.input.spray = false;
      });

      this.canvas.addEventListener("contextmenu", (e) => {
        if (this.editor && !this.activeMode) e.preventDefault();
      });

      this.canvas.addEventListener("wheel", (e) => {
        if (this.editor && !this.activeMode) {
          e.preventDefault();
          const pt = this._toCanvasCoords(e);
          this.editor.onWheel(e.deltaY, pt.x, pt.y, this.canvas.width, this.canvas.height);
        }
      }, { passive: false });

      window.addEventListener("blur", () => {
        this.input.spray = false;
        this.input.touchSteerActive = false; this.input.touchBoost = false;
        this._steerTouchId = null; this._boostTouchId = null;
        this.keys = {};
        window.FF.Sound.stopSpray();
      });

      window.addEventListener("keydown", (e) => {
        const tag = e.target && e.target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        unlock();
        const code = e.code;
        this.keys[code] = true;

        if (code === "Escape") {
          e.preventDefault();
          if (this.ui.isIosModalOpen()) { this.ui.closeIosModal(); return; }
          if (this.ui.isGraphicsOpen()) { this.ui.closeGraphics(); return; }
          if (this.ui.isHotSeatSetupOpen()) { this.ui.closeHotSeatSetup(); return; }
          if (this.ui.isJsonOpen()) { this.ui.closeJsonModal(); return; }
          if (this.activeMode && this.testingFromEditor) { this.returnToEditor(); return; }
          if (this.activeMode && !this.activeMode.isFinished) { this.togglePause(); return; }
          if (this.editor && !this.activeMode) { this.returnToMenu(); return; }
          return;
        }

        // Editor hotkeys
        if (this.editor && !this.activeMode) {
          if ((e.ctrlKey || e.metaKey) && code === "KeyZ") { e.preventDefault(); this.editor.undo(); return; }
          if ((e.ctrlKey || e.metaKey) && code === "KeyY") { e.preventDefault(); this.editor.redo(); return; }
          if (code === "Delete" || code === "Backspace") { e.preventDefault(); this.editor.deleteSelectedNode(); return; }
          return;
        }

        if (code === "Enter" && this.ui.isHotSeatTurnOpen()) {
          e.preventDefault();
          if (!e.repeat) this.beginHotSeatTurn();
          return;
        }
        if (code === "KeyM" && !e.repeat && this.activeMode) { this.ui.minimap.cycleSize(); return; }
        if (code === "KeyN" && !e.repeat && this.activeMode && this.activeMode.rollNewSeed && !this.paused) {
          this.rollEndlessSeed();
          return;
        }
        if (code === "KeyR" && !e.repeat && this.activeMode && !this.paused) {
          if (this.activeMode.isFinished) this.restartMode();
          else this.activeMode.resetPlayer();
          return;
        }
        if ((code === "Backspace" || code === "Delete") && !e.repeat && this.activeMode && !this.paused) {
          e.preventDefault();
          if (this.activeMode.respawnAtCheckpoint) this.activeMode.respawnAtCheckpoint();
          return;
        }
      });

      window.addEventListener("keyup", (e) => {
        this.keys[e.code] = false;
      });
    }

    _bindTouchInputs() {
      const stickZone = document.getElementById("touch-stick-zone");
      const boostZone = document.getElementById("touch-boost-zone");
      const stickBase = document.getElementById("stick-base");
      const stickKnob = document.getElementById("stick-knob");
      const boostBtn = document.getElementById("btn-touch-boost");
      if (!stickZone || !boostZone || !stickBase || !stickKnob || !boostBtn) return;

      const MAX_R = 52;
      const updateStickVisual = (cx, cy) => {
        const dx = cx - this._stickOriginX;
        const dy = cy - this._stickOriginY;
        const dist = Math.hypot(dx, dy);
        const clamped = Math.min(MAX_R, dist);
        const ang = Math.atan2(dy, dx);
        const kx = Math.cos(ang) * clamped;
        const ky = Math.sin(ang) * clamped;
        stickKnob.style.transform = `translate(${kx.toFixed(1)}px, ${ky.toFixed(1)}px)`;
        if (dist > 8) {
          this.input.touchSteerActive = true;
          this.input.touchAngle = ang;
        }
      };

      const resetStick = () => {
        this._steerTouchId = null;
        this.input.touchSteerActive = false;
        stickBase.classList.remove("active");
        stickKnob.style.transform = "translate(0px, 0px)";
      };

      const setBoost = (on) => {
        this.input.touchBoost = !!on;
        boostBtn.classList.toggle("active", !!on);
      };

      stickZone.addEventListener("touchstart", (e) => {
        window.FF.Sound.unlock();
        if (!this.activeMode || this.paused) return;
        e.preventDefault();
        for (const t of e.changedTouches) {
          if (this._steerTouchId === null) {
            this._steerTouchId = t.identifier;
            this._stickOriginX = t.clientX;
            this._stickOriginY = t.clientY;
            const rect = stickZone.getBoundingClientRect();
            stickBase.style.bottom = "auto";
            stickBase.style.left = `${t.clientX - rect.left}px`;
            stickBase.style.top = `${t.clientY - rect.top}px`;
            stickBase.classList.add("active");
            stickKnob.style.transform = "translate(0px, 0px)";
          }
        }
      }, { passive: false });

      stickZone.addEventListener("touchmove", (e) => {
        if (this._steerTouchId === null) return;
        e.preventDefault();
        for (const t of e.changedTouches) {
          if (t.identifier === this._steerTouchId) updateStickVisual(t.clientX, t.clientY);
        }
      }, { passive: false });

      const endStick = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === this._steerTouchId) resetStick();
        }
      };
      stickZone.addEventListener("touchend", endStick, { passive: false });
      stickZone.addEventListener("touchcancel", endStick, { passive: false });

      boostZone.addEventListener("touchstart", (e) => {
        window.FF.Sound.unlock();
        if (!this.activeMode || this.paused) return;
        e.preventDefault();
        for (const t of e.changedTouches) {
          if (this._boostTouchId === null) {
            this._boostTouchId = t.identifier;
            setBoost(true);
          }
        }
      }, { passive: false });

      const endBoost = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === this._boostTouchId) {
            this._boostTouchId = null;
            setBoost(false);
          }
        }
      };
      boostZone.addEventListener("touchend", endBoost, { passive: false });
      boostZone.addEventListener("touchcancel", endBoost, { passive: false });

      // Desktop mouse preview support when Mobile Mode is manually forced ON
      boostBtn.addEventListener("mousedown", (e) => {
        if (!this.isMobileModeActive()) return;
        e.stopPropagation();
        window.FF.Sound.unlock();
        setBoost(true);
      });
      window.addEventListener("mouseup", () => {
        if (this._boostTouchId === null && this.input.touchBoost) setBoost(false);
      });
    }

    startEndless(seed = null, theme = null) {
      const S = window.FF.State;
      window.FF.Sound.unlock();
      window.FF.Sound.play("ui_click", 0.4, 1.18);
      window.FF.Sound.stopSpray();
      this.paused = false;
      this.testingFromEditor = false;
      this.lastHotSeatCfg = null;
      S.currentMode = S.GameMode.ENDLESS;

      const selected = S.getSelectedTrack();
      const useTheme = theme || (selected && selected.theme) || S.endlessTheme || "executive";
      this.activeMode = new window.FF.Modes.EndlessMode({
        onToast: (txt, col) => this.ui.showToast(txt, col),
        onFinished: (sum) => this.ui.showResults(sum),
        endless: { seed, theme: useTheme },
      });
      this._snapCameraToPlayer();
      this.ui.closeHotSeatSetup();
      this.ui.closeHotSeatTurn();
      this.ui.showGameHUD(false, true);
    }

    rollEndlessSeed() {
      if (this.activeMode && this.activeMode.rollNewSeed) {
        const themes = Object.keys(window.FF.State.THEMES);
        const curIdx = themes.indexOf(this.activeMode.theme);
        const nextTheme = themes[(curIdx + 1) % themes.length];
        this.activeMode.rollNewSeed(nextTheme);
        this._snapCameraToPlayer();
      }
    }

    // ---- LAUNCH MODES (TIME TRIALS + ENDLESS + TRACK EDITOR) ----
    startSoloTimeTrial(trackIdOrObj = null, fromEditor = false) {
      const S = window.FF.State;
      window.FF.Sound.unlock();
      window.FF.Sound.play("ui_click", 0.4, 1.15);
      window.FF.Sound.stopSpray();
      this.paused = false;
      this.testingFromEditor = !!fromEditor;
      this.lastHotSeatCfg = null;
      S.currentMode = S.GameMode.TIME_TRIALS;

      const trackOverride = (trackIdOrObj && typeof trackIdOrObj === "object") ? trackIdOrObj : null;
      if (typeof trackIdOrObj === "string") S.setSelectedTrackId(trackIdOrObj);

      this.activeMode = new window.FF.Modes.TimeTrialsMode({
        onToast: (txt, col) => this.ui.showToast(txt, col),
        onFinished: (sum) => this.ui.showResults(sum),
        onHotSeatTurn: (info) => this.ui.showHotSeatTurn(info),
        trackOverride,
        fromEditor,
      });
      this._snapCameraToPlayer();
      this.ui.closeHotSeatSetup();
      this.ui.closeHotSeatTurn();
      this.ui.showGameHUD(fromEditor, false);
    }

    startHotSeat(hotSeatCfg) {
      const S = window.FF.State;
      window.FF.Sound.unlock();
      window.FF.Sound.stopSpray();
      this.paused = false;
      this.testingFromEditor = false;
      this.lastHotSeatCfg = hotSeatCfg;
      if (hotSeatCfg && hotSeatCfg.trackId) S.setSelectedTrackId(hotSeatCfg.trackId);
      S.currentMode = S.GameMode.TIME_TRIALS;

      this.activeMode = new window.FF.Modes.TimeTrialsMode({
        onToast: (txt, col) => this.ui.showToast(txt, col),
        onFinished: (sum) => this.ui.showResults(sum),
        onHotSeatTurn: (info) => this.ui.showHotSeatTurn(info),
        hotSeat: hotSeatCfg,
      });
      this._snapCameraToPlayer();
      this.ui.closeHotSeatSetup();
      this.ui.showGameHUD(false, false);
    }

    beginHotSeatTurn() {
      this.ui.closeHotSeatTurn();
      if (this.activeMode && this.activeMode.beginHotSeatTurn) this.activeMode.beginHotSeatTurn();
    }

    openTrackEditor(remixTrackId = null) {
      const S = window.FF.State;
      window.FF.Sound.unlock();
      window.FF.Sound.stopSpray();
      this.paused = false;
      this.activeMode = null;
      this.testingFromEditor = false;
      S.currentMode = S.GameMode.EDITOR;

      if (!this.editor) {
        this.editor = new window.FF.TrackEditor2D((st) => this.ui.syncEditorUI(st));
      }
      if (remixTrackId) this.editor.loadTrackForRemix(remixTrackId);
      else this.editor.rebuild();
      this.editor.fitView(this.canvas.width, this.canvas.height);
      this.ui.showEditorUI(this.editor.getUIState());
    }

    testDriveEditorTrack() {
      if (!this.editor || !this.editor.track || this.editor.track.nodes.length < 3) return;
      this.startSoloTimeTrial(this.editor.track, true);
    }

    returnToEditor() {
      window.FF.Sound.stopSpray();
      this.activeMode = null;
      this.paused = false;
      this.testingFromEditor = false;
      window.FF.State.currentMode = window.FF.State.GameMode.EDITOR;
      if (this.editor) {
        this.editor.rebuild();
        this.ui.showEditorUI(this.editor.getUIState());
      } else {
        this.returnToMenu();
      }
    }

    _snapCameraToPlayer() {
      if (this.activeMode && this.activeMode.player) {
        this.cam.x = this.activeMode.player.x;
        this.cam.y = this.activeMode.player.y;
        this.cam.offX = 0; this.cam.offY = 0; this.cam.zoom = 0.88;
      }
    }

    restartMode() {
      if (window.FF.State.currentMode === window.FF.State.GameMode.ENDLESS && this.activeMode) {
        this.activeMode.resetPlayer();
        this._snapCameraToPlayer();
        return;
      }
      if (this.testingFromEditor && this.editor) { this.testDriveEditorTrack(); return; }
      if (this.lastHotSeatCfg) { this.startHotSeat(this.lastHotSeatCfg); return; }
      this.startSoloTimeTrial();
    }

    nextTrack() {
      const S = window.FF.State;
      if (S.currentMode === S.GameMode.ENDLESS && this.activeMode && this.activeMode.rollNewSeed) {
        this.rollEndlessSeed();
        return;
      }
      const all = S.getAllTracks();
      const idx = all.findIndex((t) => t.id === S.selectedTrackId);
      const next = all[(idx + 1) % all.length];
      if (!next) return;
      S.setSelectedTrackId(next.id);
      if (this.lastHotSeatCfg) {
        this.startHotSeat(Object.assign({}, this.lastHotSeatCfg, { trackId: next.id }));
      } else {
        this.startSoloTimeTrial(next.id);
      }
    }

    togglePause() {
      if (this.paused) this.resumeGame();
      else {
        this.paused = true;
        window.FF.Sound.stopSpray();
        this.ui.showPause(true);
      }
    }

    resumeGame() { this.paused = false; this.ui.showPause(false); this.ui.closeGraphics(); }

    returnToMenu() {
      this.paused = false;
      if (this.activeMode && window.FF.State.currentMode === window.FF.State.GameMode.ENDLESS) {
        window.FF.State.recordEndlessRun(this.activeMode.distanceMeters, this.activeMode.sectorsCleared);
      }
      this.activeMode = null;
      this.testingFromEditor = false;
      window.FF.State.currentMode = window.FF.State.GameMode.MENU;
      window.FF.Sound.stopSpray();
      this.previewTrack(window.FF.State.getSelectedTrack());
      this.ui.showMenu();
    }

    _screenToWorld(sx, sy) {
      const cw = this.canvas.width, ch = this.canvas.height;
      const effZoom = this.cam.zoom * (ch / 720);
      return {
        x: this.cam.x + this.cam.offX + (sx - cw * 0.5) / effZoom,
        y: this.cam.y + this.cam.offY + (sy - ch * 0.5) / effZoom,
      };
    }

    _loop(ts) {
      const rawDt = Math.min(0.05, Math.max(0, (ts - this.lastTs) / 1000));
      this.lastTs = ts;

      this.fpsFrames++;
      this.fpsTimer += rawDt;
      if (this.fpsTimer >= 0.4) {
        this.fps = Math.round(this.fpsFrames / this.fpsTimer);
        this.fpsFrames = 0; this.fpsTimer = 0;
      }

      if (this.activeMode && !this.paused) {
        this.accum += rawDt;
        let steps = 0;
        const stepInput = this.paused
          ? { spray: false, mouseMoved: false, uiHovered: true }
          : this.input;
        while (this.accum >= FIXED_DT && steps < 4) {
          const mw = this._screenToWorld(this.input.mouseScreenX, this.input.mouseScreenY);
          this.activeMode.stepPhysics(FIXED_DT, stepInput, mw.x, mw.y);
          this.input.mouseMoved = false;
          this.accum -= FIXED_DT;
          steps++;
        }

        const p = this.activeMode.player;
        if (p) {
          const camCfg = window.FF.State.CAMERA || { minZoom: 0.46, maxZoom: 0.96, lookAhead: 440 };
          const ph = window.FF.State.getChairConfig().physics;
          this.cam.x += (p.x - this.cam.x) * Math.min(1, rawDt * 9.5);
          this.cam.y += (p.y - this.cam.y) * Math.min(1, rawDt * 9.5);

          // Generous velocity look-ahead
          const spd = Math.hypot(p.vx, p.vy);
          const maxLook = camCfg.lookAhead;
          let tx = p.vx * (maxLook / 1300), ty = p.vy * (maxLook / 1300);
          const tl = Math.hypot(tx, ty);
          if (tl > maxLook) { tx = (tx / tl) * maxLook; ty = (ty / tl) * maxLook; }
          this.cam.offX += (tx - this.cam.offX) * Math.min(1, rawDt * 4.6);
          this.cam.offY += (ty - this.cam.offY) * Math.min(1, rawDt * 4.6);

          // Smooth dynamic speed zoom-out
          const maxSpdRef = Math.max(600, ph.maxSpeed || 1860);
          const spdRatio = Math.min(1, spd / maxSpdRef);
          const eased = spdRatio * (1.25 - 0.25 * spdRatio);
          const targetZoom = camCfg.maxZoom - (camCfg.maxZoom - camCfg.minZoom) * Math.min(1, eased);
          const zoomRate = targetZoom < this.cam.zoom ? 4.4 : 2.6;
          this.cam.zoom += (targetZoom - this.cam.zoom) * Math.min(1, rawDt * zoomRate);
        }
      } else if (this.editor && !this.activeMode && window.FF.State.currentMode === window.FF.State.GameMode.EDITOR) {
        this.editor.update(rawDt, this.keys);
      } else {
        this.previewAnimT += rawDt;
      }

      this._render();
      this.ui.update(rawDt, this.activeMode, this.fps);
      requestAnimationFrame((nextTs) => this._loop(nextTs));
    }

    _render() {
      const ctx = this.ctx;
      const cw = this.canvas.width, ch = this.canvas.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      if (this.editor && !this.activeMode && window.FF.State.currentMode === window.FF.State.GameMode.EDITOR) {
        this.editor.draw(ctx, cw, ch);
        return;
      }

      if (!this.activeMode) {
        // Live animated bird's-eye preview of the selected 2D circuit behind the frosted menu!
        const b = this.previewMap.bounds;
        const theme = window.FF.State.THEMES[this.previewMap.themeId] || window.FF.State.THEMES.executive;
        ctx.fillStyle = theme.backdrop;
        ctx.fillRect(0, 0, cw, ch);
        if (this.previewMap.spline) {
          const z = Math.min((cw * 0.92) / b.w, (ch * 0.92) / b.h) * 1.15;
          const cx = b.x + b.w * 0.5 + Math.cos(this.previewAnimT * 0.22) * 180;
          const cy = b.y + b.h * 0.5 + Math.sin(this.previewAnimT * 0.17) * 120;
          ctx.save();
          ctx.translate(cw * 0.5, ch * 0.5);
          ctx.scale(z, z);
          ctx.translate(-cx, -cy);
          this.previewMap.draw(ctx);
          ctx.restore();
        }
        return;
      }

      const theme = window.FF.State.THEMES[this.activeMode.map.themeId] || window.FF.State.THEMES.executive;
      ctx.fillStyle = theme.backdrop;
      ctx.fillRect(0, 0, cw, ch);

      const effZoom = this.cam.zoom * (ch / 720);
      const p = this.activeMode.player;
      let sx = 0, sy = 0;
      if (p && p.shakeTrauma > 0.001) {
        const sq = p.shakeTrauma * p.shakeTrauma;
        sx = (Math.random() * 2 - 1) * 12 * sq;
        sy = (Math.random() * 2 - 1) * 12 * sq;
      }

      const viewCx = this.cam.x + this.cam.offX + sx;
      const viewCy = this.cam.y + this.cam.offY + sy;
      const viewW = cw / effZoom;
      const viewH = ch / effZoom;
      const viewRect = { x: viewCx - viewW * 0.5, y: viewCy - viewH * 0.5, w: viewW, h: viewH };

      ctx.save();
      ctx.translate(cw * 0.5, ch * 0.5);
      ctx.scale(effZoom, effZoom);
      ctx.translate(-viewCx, -viewCy);
      this.activeMode.drawWorld(ctx, viewRect);
      ctx.restore();
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    window.FF.App = new GameApp();
  });
})();
