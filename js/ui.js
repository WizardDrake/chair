window.FF = window.FF || {};

/**
 * FF.UIController — Clean 2D Time Trials UI, High-Contrast Minimap,
 * Chair Garage, Hot Seat Setup, Online LAN Lobby, and 2D Spline Track Editor Controls!
 */
(function () {
  const S = () => window.FF.State;

  class MinimapRenderer {
    constructor(canvas, wrap) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.wrap = wrap;
      this.sizeIdx = 0; // 0 = Med, 1 = Large, 2 = Hidden
    }

    cycleSize() {
      this.sizeIdx = (this.sizeIdx + 1) % 3;
      this.wrap.classList.toggle("hidden", this.sizeIdx === 2 || !S().graphics.minimap_enabled);
      this.wrap.classList.toggle("minimap-lg", this.sizeIdx === 1);
    }

    draw(mode, markers) {
      if (this.sizeIdx === 2 || !S().graphics.minimap_enabled || !mode || !mode.map || !mode.map.spline) {
        this.wrap.classList.add("hidden");
        return;
      }
      this.wrap.classList.remove("hidden");
      const ctx = this.ctx;
      const w = this.canvas.width, h = this.canvas.height;
      const sp = mode.map.spline;
      const b = mode.map.bounds;
      const theme = S().THEMES[mode.map.themeId] || S().THEMES.executive;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "rgba(10, 15, 26, 0.85)";
      ctx.fillRect(0, 0, w, h);

      const pad = 16;
      const scale = Math.min((w - pad * 2) / Math.max(1, b.w), (h - pad * 2) / Math.max(1, b.h));
      const ox = w * 0.5 - (b.x + b.w * 0.5) * scale;
      const oy = h * 0.5 - (b.y + b.h * 0.5) * scale;
      const mp = (x, y) => [ox + x * scale, oy + y * scale];

      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(248, 250, 252, 0.82)";
      ctx.lineWidth = Math.max(4, sp.halfW * 2 * scale);
      ctx.beginPath();
      sp.pts.forEach((pt, i) => {
        const [px, py] = mp(pt.x, pt.y);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      if (sp.closed) ctx.closePath();
      ctx.stroke();

      // Checkpoints
      for (const cp of sp.checkpoints) {
        const [px, py] = mp(cp.pt.x, cp.pt.y);
        ctx.fillStyle = theme.cpCol;
        ctx.beginPath(); ctx.arc(px, py, 3.2, 0, Math.PI * 2); ctx.fill();
      }
      // Start (Green) & Finish (Gold) Markers
      const [sx, sy] = mp(sp.pts[0].x, sp.pts[0].y);
      ctx.fillStyle = "#10b981";
      ctx.beginPath(); ctx.arc(sx, sy, 4.2, 0, Math.PI * 2); ctx.fill();
      if (!sp.closed) {
        const last = sp.pts[sp.pts.length - 1];
        const [fx, fy] = mp(last.x, last.y);
        ctx.fillStyle = "#f59e0b";
        ctx.beginPath(); ctx.arc(fx, fy, 4.4, 0, Math.PI * 2); ctx.fill();
      }

      // Chair & Ghost Markers
      for (const mk of markers || []) {
        const [mx, my] = mp(mk.x, mk.y);
        if (mk.shape === "player" && mk.dir) {
          ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + mk.dir.x * 10, my + mk.dir.y * 10); ctx.stroke();
        }
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.arc(mx, my, mk.r + 1.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = mk.color;
        ctx.beginPath(); ctx.arc(mx, my, mk.r, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  class UIController {
    constructor(app) {
      this.app = app;
      this.activeTier = "All";
      this.toastTimer = 0;
      this.hsPlayers = ["Driver 1", "Driver 2"];
      this.hsRuns = 2;

      this._cacheEls();
      this.minimap = new MinimapRenderer(this.els.minimapCanvas, this.els.minimapWrap);
      this._bindMenu();
      this._bindHudAndModals();
      this._bindEditor();
      this._bindHotSeat();
      this.refreshTracks();
      this.syncFooterToggles();
    }

    _cacheEls() {
      const $ = (id) => document.getElementById(id);
      this.els = {
        mainMenu: $("main-menu"),
        hud: $("hud"),
        editorHud: $("editor-hud"),
        pauseModal: $("pause-modal"),
        graphicsModal: $("graphics-modal"),
        resultsModal: $("results-modal"),
        hsSetupModal: $("hotseat-setup-modal"),
        hsTurnModal: $("hotseat-turn-modal"),
        jsonModal: $("json-modal"),

        // Menu
        tierFilters: $("tier-filters"),
        trackGrid: $("track-grid"),
        btnPlaySolo: $("btn-play-solo"),
        btnPlayEndless: $("btn-play-endless"),
        menuEndlessBest: $("menu-endless-best"),
        btnOpenHotSeat: $("btn-open-hotseat"),
        btnOpenEditor: $("btn-open-editor"),
        btnRemixSelected: $("btn-remix-selected"),
        btnMenuMobile: $("btn-menu-mobile"),
        btnMenuIos: $("btn-menu-ios"),
        btnMenuGraphics: $("btn-menu-graphics"),
        btnMenuMute: $("btn-menu-mute"),
        btnMenuShake: $("btn-menu-shake"),

        // HUD
        hudPrimary: $("hud-primary"),
        hudSecondary: $("hud-secondary"),
        hudFps: $("hud-fps"),
        btnHudNewSeed: $("btn-hud-new-seed"),
        btnHudPause: $("btn-hud-pause"),
        btnHudRestart: $("btn-hud-restart"),
        btnHudBackEditor: $("btn-hud-back-editor"),
        btnTouchSeed: $("btn-touch-seed"),
        btnTouchCp: $("btn-touch-cp"),
        btnTouchRestart: $("btn-touch-restart"),
        btnTouchPause: $("btn-touch-pause"),
        hudLiveBoard: $("hud-live-board"),
        lbTitle: $("lb-title"),
        lbSub: $("lb-sub"),
        lbRows: $("lb-rows"),
        hudToast: $("hud-toast"),
        hudCountdown: $("hud-countdown"),
        hudSpeed: $("hud-speed"),
        hudThrustFill: $("hud-thrust-fill"),
        minimapWrap: $("minimap-wrap"),
        minimapCanvas: $("minimap-canvas"),

        // Pause / Graphics / Results / iOS PWA
        btnPauseResume: $("btn-pause-resume"),
        btnPauseRestart: $("btn-pause-restart"),
        btnPauseMobile: $("btn-pause-mobile"),
        btnPauseGraphics: $("btn-pause-graphics"),
        pauseVol: $("pause-vol"),
        btnPauseMute: $("btn-pause-mute"),
        btnPauseShake: $("btn-pause-shake"),
        btnPauseMenu: $("btn-pause-menu"),
        iosModal: $("ios-install-modal"),
        iosLanHint: $("ios-lan-hint"),
        btnIosClose: $("btn-ios-close"),

        gfxLiveFps: $("gfx-live-fps"),
        gfxPresetLow: $("gfx-preset-low"),
        gfxPresetMed: $("gfx-preset-medium"),
        gfxPresetHigh: $("gfx-preset-high"),
        gfxGrid: $("gfx-options-grid"),
        btnGfxClose: $("btn-gfx-close"),

        resTitle: $("res-title"),
        resBadge: $("res-badge"),
        resSub: $("res-subtitle"),
        resRows: $("res-rows"),
        btnResAgain: $("btn-res-again"),
        btnResNext: $("btn-res-next"),
        btnResMenu: $("btn-res-menu"),

        // Hot Seat
        hsTrackSelect: $("hs-track-select"),
        hsRunsBtns: $("hs-runs-btns"),
        hsPlayerInputs: $("hs-player-inputs"),
        btnHsAddPlayer: $("btn-hs-add-player"),
        btnHsStart: $("btn-hs-start"),
        btnHsCancel: $("btn-hs-cancel"),
        hsTurnKicker: $("hs-turn-kicker"),
        hsTurnDot: $("hs-turn-dot"),
        hsTurnTitle: $("hs-turn-title"),
        hsTurnTarget: $("hs-turn-target"),
        hsTurnStandings: $("hs-turn-standings"),
        btnHsBeginTurn: $("btn-hs-begin-turn"),

        // Editor
        edName: $("ed-name"),
        edTheme: $("ed-theme"),
        edClosed: $("ed-closed"),
        edWidth: $("ed-width"),
        edWidthVal: $("ed-width-val"),
        btnEdSmooth: $("btn-ed-smooth"),
        btnEdFit: $("btn-ed-fit"),
        btnEdUndo: $("btn-ed-undo"),
        btnEdRedo: $("btn-ed-redo"),
        btnEdTest: $("btn-ed-test"),
        btnEdSave: $("btn-ed-save"),
        btnEdExit: $("btn-ed-exit"),
        edStats: $("ed-stats"),
        edCrossingWarn: $("ed-crossing-warn"),
        edRemixSelect: $("ed-remix-select"),
        btnEdRemix: $("btn-ed-remix"),
        btnEdNew: $("btn-ed-new"),
        btnEdExport: $("btn-ed-export"),
        btnEdImport: $("btn-ed-import"),
        edNodeBox: $("ed-node-box"),
        edNodeLabel: $("ed-node-label"),
        edNodeFeat: $("ed-node-feat"),
        btnEdInsert: $("btn-ed-insert"),
        btnEdDelete: $("btn-ed-delete"),

        // JSON Modal
        jsonArea: $("json-textarea"),
        btnJsonCopy: $("btn-json-copy"),
        btnJsonApply: $("btn-json-apply"),
        btnJsonClose: $("btn-json-close"),
      };
    }

    refreshTracks() {
      const all = S().getAllTracks();
      const grid = this.els.trackGrid;
      grid.innerHTML = "";
      const filtered = all.filter((t) => this.activeTier === "All" || t.tier === this.activeTier);
      if (!filtered.length) {
        grid.innerHTML = `<div class="empty-msg">No custom tracks yet — build one in the 2D Track Editor!</div>`;
      }
      for (const t of filtered) {
        const theme = S().THEMES[t.theme] || S().THEMES.executive;
        const pb = S().records.best_tt_times[t.id];
        const medal = pb ? S().getMedal(t, pb) : null;
        const card = document.createElement("div");
        card.className = "track-card" + (t.id === S().selectedTrackId ? " selected" : "");
        card.style.borderLeftColor = theme.uiBadge;
        card.innerHTML = `
          <div class="tc-top">
            <span class="tc-tier tier-${t.tier.toLowerCase()}">${t.tier}</span>
            <span class="tc-theme">${theme.name}</span>
          </div>
          <div class="tc-name">${t.name}</div>
          <div class="tc-sub">${t.subtitle || ""}</div>
          <div class="tc-foot">
            <span class="tc-pb">${pb ? `PB ${S().formatTime(pb)}` : `Gold ${S().formatTime(t.medals.gold)}`}</span>
            ${medal && medal.id !== "none" ? `<span class="tc-medal" style="background:${medal.color}">${medal.label}</span>` : ""}
            ${t.tier === "Custom" ? `<button class="tc-del" title="Delete">✕</button>` : ""}
          </div>
        `;
        card.onclick = (e) => {
          if (e.target.classList.contains("tc-del")) {
            e.stopPropagation();
            S().deleteCustomTrack(t.id);
            this.refreshTracks();
            return;
          }
          S().setSelectedTrackId(t.id);
          this.app.previewTrack(t);
          grid.querySelectorAll(".track-card").forEach((c) => c.classList.remove("selected"));
          card.classList.add("selected");
        };
        card.ondblclick = () => this.app.startSoloTimeTrial(t.id);
        grid.appendChild(card);
      }

      const fillSel = (sel) => {
        const prev = sel.value;
        sel.innerHTML = "";
        for (const t of all) {
          const opt = document.createElement("option");
          opt.value = t.id;
          opt.textContent = `[${t.tier}] ${t.name}`;
          sel.appendChild(opt);
        }
        if (prev && all.some((x) => x.id === prev)) sel.value = prev;
        else sel.value = S().selectedTrackId;
      };
      fillSel(this.els.hsTrackSelect);
      fillSel(this.els.edRemixSelect);
    }

    _bindMenu() {
      this.els.tierFilters.querySelectorAll(".pill-btn").forEach((b) => {
        b.onclick = () => {
          this.els.tierFilters.querySelectorAll(".pill-btn").forEach((x) => x.classList.remove("active"));
          b.classList.add("active");
          this.activeTier = b.dataset.tier;
          this.refreshTracks();
        };
      });
      this.els.btnPlaySolo.onclick = () => this.app.startSoloTimeTrial();
      this.els.btnPlayEndless.onclick = () => this.app.startEndless();
      this.els.btnRemixSelected.onclick = () => this.app.openTrackEditor(S().selectedTrackId);
      this.els.btnOpenEditor.onclick = () => this.app.openTrackEditor(null);
      this.els.btnOpenHotSeat.onclick = () => this.openHotSeatSetup();
      this.els.btnMenuMobile.onclick = () => this._cycleMobileMode();
      this.els.btnMenuIos.onclick = () => this.openIosModal();
      this.els.btnMenuGraphics.onclick = () => this.openGraphics();
      this.els.btnMenuMute.onclick = () => { S().muted = !S().muted; S().save(); this.syncFooterToggles(); };
      this.els.btnMenuShake.onclick = () => { S().screenShakeEnabled = !S().screenShakeEnabled; S().save(); this.syncFooterToggles(); };
    }

    _cycleMobileMode() {
      const order = ["auto", "on", "off"];
      const cur = order.indexOf(S().mobileMode || "auto");
      S().mobileMode = order[(cur + 1) % order.length];
      S().save();
      this.app.syncMobileMode();
    }

    _bindHudAndModals() {
      this.els.btnHudNewSeed.onclick = () => this.app.rollEndlessSeed();
      this.els.btnHudPause.onclick = () => this.app.togglePause();
      this.els.btnHudRestart.onclick = () => this.app.activeMode && this.app.activeMode.resetPlayer();
      this.els.btnHudBackEditor.onclick = () => this.app.returnToEditor();
      this.els.btnTouchSeed.onclick = () => this.app.rollEndlessSeed();
      this.els.btnTouchCp.onclick = () => this.app.activeMode && this.app.activeMode.respawnAtCheckpoint && this.app.activeMode.respawnAtCheckpoint();
      this.els.btnTouchRestart.onclick = () => this.app.activeMode && this.app.activeMode.resetPlayer();
      this.els.btnTouchPause.onclick = () => this.app.togglePause();

      this.els.btnPauseResume.onclick = () => this.app.resumeGame();
      this.els.btnPauseRestart.onclick = () => { this.showPause(false); this.app.restartMode(); };
      this.els.btnPauseMobile.onclick = () => this._cycleMobileMode();
      this.els.btnPauseGraphics.onclick = () => this.openGraphics();
      this.els.btnIosClose.onclick = () => this.closeIosModal();
      this.els.pauseVol.oninput = () => { S().masterVolume = Number(this.els.pauseVol.value); S().save(); };
      this.els.btnPauseMute.onclick = () => { S().muted = !S().muted; S().save(); this.syncFooterToggles(); };
      this.els.btnPauseShake.onclick = () => { S().screenShakeEnabled = !S().screenShakeEnabled; S().save(); this.syncFooterToggles(); };
      this.els.btnPauseMenu.onclick = () => { this.showPause(false); this.app.returnToMenu(); };

      this.els.gfxPresetLow.onclick = () => { S().applyGraphicsPreset("low"); this._renderGraphicsGrid(); };
      this.els.gfxPresetMed.onclick = () => { S().applyGraphicsPreset("medium"); this._renderGraphicsGrid(); };
      this.els.gfxPresetHigh.onclick = () => { S().applyGraphicsPreset("high"); this._renderGraphicsGrid(); };
      this.els.btnGfxClose.onclick = () => this.closeGraphics();

      this.els.btnResAgain.onclick = () => { this.els.resultsModal.classList.add("hidden"); this.app.restartMode(); };
      this.els.btnResNext.onclick = () => { this.els.resultsModal.classList.add("hidden"); this.app.nextTrack(); };
      this.els.btnResMenu.onclick = () => { this.els.resultsModal.classList.add("hidden"); this.app.returnToMenu(); };
    }

    openIosModal() {
      const standalone = window.matchMedia && window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
      if (this.els.iosLanHint) {
        this.els.iosLanHint.textContent = standalone
          ? "You are already running Wheely Bad Idea in fullscreen iOS Home Screen mode!"
          : `Open ${location.protocol.startsWith("http") ? location.href : "this page"} in Safari, tap Share, then "Add to Home Screen" for fullscreen offline play!`;
      }
      this.els.iosModal.classList.remove("hidden");
    }
    closeIosModal() { this.els.iosModal.classList.add("hidden"); }
    isIosModalOpen() { return !this.els.iosModal.classList.contains("hidden"); }

    isAnyModalOpen() {
      return !this.els.pauseModal.classList.contains("hidden") ||
        !this.els.graphicsModal.classList.contains("hidden") ||
        !this.els.resultsModal.classList.contains("hidden") ||
        !this.els.hsSetupModal.classList.contains("hidden") ||
        !this.els.hsTurnModal.classList.contains("hidden") ||
        !this.els.iosModal.classList.contains("hidden") ||
        !this.els.jsonModal.classList.contains("hidden");
    }

    _bindEditor() {
      const ed = () => this.app.editor;
      this.els.edName.oninput = () => ed() && ed().setMeta({ name: this.els.edName.value });
      this.els.edTheme.onchange = () => ed() && ed().setMeta({ theme: this.els.edTheme.value });
      this.els.edClosed.onchange = () => ed() && ed().setMeta({ closed: this.els.edClosed.value === "loop" });
      this.els.edWidth.oninput = () => ed() && ed().setMeta({ halfW: Number(this.els.edWidth.value) });
      this.els.btnEdSmooth.onclick = () => ed() && ed().smoothTrack();
      this.els.btnEdFit.onclick = () => ed() && ed().fitView(this.app.canvas.width, this.app.canvas.height);
      this.els.btnEdUndo.onclick = () => ed() && ed().undo();
      this.els.btnEdRedo.onclick = () => ed() && ed().redo();
      this.els.btnEdTest.onclick = () => this.app.testDriveEditorTrack();
      this.els.btnEdSave.onclick = () => {
        if (!ed()) return;
        ed().save();
        this.refreshTracks();
        this.showToast("Custom Track Saved!", "#34d399");
      };
      this.els.btnEdExit.onclick = () => this.app.returnToMenu();

      this.els.btnEdRemix.onclick = () => ed() && ed().loadTrackForRemix(this.els.edRemixSelect.value);
      this.els.btnEdNew.onclick = () => ed() && ed().newTrack();
      this.els.edNodeFeat.onchange = () => ed() && ed().setSelectedFeature(this.els.edNodeFeat.value);
      this.els.btnEdInsert.onclick = () => ed() && ed().insertNodeAfterSelected();
      this.els.btnEdDelete.onclick = () => ed() && ed().deleteSelectedNode();

      this.els.btnEdExport.onclick = () => {
        if (!ed()) return;
        this.els.jsonArea.value = ed().exportJSON();
        this.els.jsonModal.classList.remove("hidden");
      };
      this.els.btnEdImport.onclick = () => {
        this.els.jsonArea.value = "";
        this.els.jsonModal.classList.remove("hidden");
      };
      this.els.btnJsonCopy.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(this.els.jsonArea.value).catch(() => {}); };
      this.els.btnJsonApply.onclick = () => {
        try {
          if (ed()) ed().importJSON(this.els.jsonArea.value);
          this.closeJsonModal();
        } catch (err) { alert(err.message); }
      };
      this.els.btnJsonClose.onclick = () => this.closeJsonModal();
    }

    _bindHotSeat() {
      this.els.hsRunsBtns.querySelectorAll("button").forEach((b) => {
        b.onclick = () => {
          this.hsRuns = Number(b.dataset.hsRuns) || 2;
          this.els.hsRunsBtns.querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
        };
      });
      this.els.btnHsAddPlayer.onclick = () => {
        if (this.hsPlayers.length >= 6) return;
        this.hsPlayers.push(`Driver ${this.hsPlayers.length + 1}`);
        this._renderHotSeatInputs();
      };
      this.els.btnHsStart.onclick = () => {
        const names = Array.from(this.els.hsPlayerInputs.querySelectorAll("input")).map((i, idx) => i.value.trim() || `Driver ${idx + 1}`);
        this.app.startHotSeat({ trackId: this.els.hsTrackSelect.value, runsPerPlayer: this.hsRuns, players: names });
      };
      this.els.btnHsCancel.onclick = () => this.closeHotSeatSetup();
      this.els.btnHsBeginTurn.onclick = () => this.app.beginHotSeatTurn();
    }

    _renderHotSeatInputs() {
      const wrap = this.els.hsPlayerInputs;
      wrap.innerHTML = "";
      this.hsPlayers.forEach((name, idx) => {
        const row = document.createElement("div");
        row.className = "hs-inp-row";
        row.innerHTML = `<input class="lan-input" maxlength="18" value="${name}" />` +
          (this.hsPlayers.length > 2 ? `<button class="btn-mini">✕</button>` : "");
        const inp = row.querySelector("input");
        inp.oninput = () => { this.hsPlayers[idx] = inp.value; };
        const del = row.querySelector("button");
        if (del) del.onclick = () => { this.hsPlayers.splice(idx, 1); this._renderHotSeatInputs(); };
        wrap.appendChild(row);
      });
    }

    syncFooterToggles() {
      const m = S().muted ? "SFX: OFF" : "SFX: ON";
      const sh = S().screenShakeEnabled ? "Shake: ON" : "Shake: OFF";
      const mobPref = (S().mobileMode || "auto").toUpperCase();
      const mobTxt = `Mobile: ${mobPref}`;
      this.els.btnMenuMute.textContent = m;
      this.els.btnPauseMute.textContent = m;
      this.els.btnMenuShake.textContent = sh;
      this.els.btnPauseShake.textContent = sh;
      if (this.els.btnMenuMobile) this.els.btnMenuMobile.textContent = mobTxt;
      if (this.els.btnPauseMobile) this.els.btnPauseMobile.textContent = mobTxt;
      this.els.pauseVol.value = String(S().masterVolume);
    }

    // ---- SCREENS & MODALS ----
    showMenu() {
      this.els.mainMenu.classList.remove("hidden");
      this.els.hud.classList.add("hidden");
      this.els.editorHud.classList.add("hidden");
      this.els.resultsModal.classList.add("hidden");
      this.els.pauseModal.classList.add("hidden");
      if (this.els.menuEndlessBest) {
        const bestD = S().records.best_endless_dist || 0;
        const bestS = S().records.best_endless_sectors || 0;
        this.els.menuEndlessBest.textContent = bestD > 0 ? `BEST ${bestD.toLocaleString()}m · ${bestS} SECTORS` : "INFINITE PROCEDURAL";
      }
      this.refreshTracks();
      this.syncFooterToggles();
    }

    showGameHUD(fromEditor, isEndless = false) {
      this.els.mainMenu.classList.add("hidden");
      this.els.editorHud.classList.add("hidden");
      this.els.resultsModal.classList.add("hidden");
      this.els.hud.classList.remove("hidden");
      this.els.btnHudBackEditor.classList.toggle("hidden", !fromEditor);
      this.els.btnHudNewSeed.classList.toggle("hidden", !isEndless);
      if (this.els.btnTouchSeed) this.els.btnTouchSeed.classList.toggle("hidden", !isEndless);
    }

    showEditorUI(st) {
      this.els.mainMenu.classList.add("hidden");
      this.els.hud.classList.add("hidden");
      this.els.resultsModal.classList.add("hidden");
      this.els.editorHud.classList.remove("hidden");
      this.refreshTracks();
      this.syncEditorUI(st);
    }

    syncEditorUI(st) {
      if (!st || !st.track) return;
      if (document.activeElement !== this.els.edName) this.els.edName.value = st.track.name;
      this.els.edTheme.value = st.track.theme;
      this.els.edClosed.value = st.track.closed ? "loop" : "sprint";
      this.els.edWidth.value = String(st.track.halfW);
      this.els.edWidthVal.textContent = `${st.track.halfW * 2}px`;
      this.els.btnEdUndo.disabled = !st.canUndo;
      this.els.btnEdRedo.disabled = !st.canRedo;
      this.els.edStats.textContent = `${Math.round(st.lengthPx / 10)}m · ${st.nodeCount} Nodes`;
      this.els.edCrossingWarn.classList.toggle("hidden", !st.hasCrossing);

      this.els.edNodeBox.classList.toggle("hidden", !st.selectedNode);
      if (st.selectedNode) {
        this.els.edNodeLabel.textContent = `Node #${st.selectedIdx + 1}`;
        this.els.edNodeFeat.value = st.selectedNode.feature || "normal";
      }
    }

    showPause(open) {
      this.els.pauseModal.classList.toggle("hidden", !open);
    }

    openGraphics() { this._renderGraphicsGrid(); this.els.graphicsModal.classList.remove("hidden"); }
    closeGraphics() { this.els.graphicsModal.classList.add("hidden"); }
    isGraphicsOpen() { return !this.els.graphicsModal.classList.contains("hidden"); }

    _renderGraphicsGrid() {
      const g = S().graphics;
      const items = [
        { k: "render_res", lbl: "Resolution", opts: ["540p Fast", "720p Crisp", "Native HD"] },
        { k: "particles", lbl: "Foam & Sparks", opts: ["Low", "Medium", "High"] },
        { k: "decals", lbl: "Skid Marks", opts: ["Off", "Low", "High"] },
        { k: "floor_detail", lbl: "Studio Decor", opts: ["Minimal", "Full"] },
        { k: "shadows", lbl: "Drop Shadows", bool: true },
        { k: "show_fps", lbl: "FPS Counter", bool: true },
      ];
      this.els.gfxGrid.innerHTML = "";
      for (const it of items) {
        const row = document.createElement("div");
        row.className = "gfx-row";
        const val = it.bool ? (g[it.k] ? "ON" : "OFF") : it.opts[g[it.k]];
        row.innerHTML = `<span>${it.lbl}</span><button class="btn-mini">${val}</button>`;
        row.querySelector("button").onclick = () => {
          const next = it.bool ? !g[it.k] : (g[it.k] + 1) % it.opts.length;
          S().setGraphicsOption(it.k, next);
          this._renderGraphicsGrid();
        };
        this.els.gfxGrid.appendChild(row);
      }
    }

    openHotSeatSetup() { this._renderHotSeatInputs(); this.els.hsSetupModal.classList.remove("hidden"); }
    closeHotSeatSetup() { this.els.hsSetupModal.classList.add("hidden"); }
    isHotSeatSetupOpen() { return !this.els.hsSetupModal.classList.contains("hidden"); }

    showHotSeatTurn(info) {
      this.els.hsTurnKicker.textContent = `RUN ${info.runNum} OF ${info.totalRuns} • ${info.trackName.toUpperCase()}`;
      this.els.hsTurnDot.style.background = info.playerColor;
      this.els.hsTurnTitle.textContent = `PASS CONTROLS TO ${info.playerName.toUpperCase()}`;
      this.els.hsTurnTarget.textContent = info.targetTime ? `Target to beat: ${info.targetTime}` : "Set the benchmark lap!";
      this.els.hsTurnStandings.innerHTML = (info.standings || []).map((r) => `
        <div class="res-row"><span>#${r.rank}</span><span class="b-dot" style="background:${r.color}"></span><b>${r.name}</b><span class="val">${r.time}</span></div>
      `).join("");
      this.els.hsTurnModal.classList.remove("hidden");
    }
    closeHotSeatTurn() { this.els.hsTurnModal.classList.add("hidden"); }
    isHotSeatTurnOpen() { return !this.els.hsTurnModal.classList.contains("hidden"); }

    closeJsonModal() { this.els.jsonModal.classList.add("hidden"); }
    isJsonOpen() { return !this.els.jsonModal.classList.contains("hidden"); }

    showResults(sum) {
      this.els.resTitle.textContent = sum.title || "FINISHED";
      this.els.resBadge.textContent = sum.badge || "";
      this.els.resSub.textContent = sum.subtitle || "";
      this.els.resRows.innerHTML = (sum.rows || []).map((r) => `
        <div class="res-row ${r.highlight ? "hl" : ""}"><span>${r.rank}</span><b>${r.name}</b><span class="val">${r.value}</span></div>
      `).join("");
      this.els.btnResNext.classList.toggle("hidden", !sum.canNextTrack);
      this.els.btnResNext.textContent = sum.nextLabel || "Next Circuit";
      this.els.resultsModal.classList.remove("hidden");
    }

    showToast(text, col = "#faf7f0") {
      this.els.hudToast.textContent = text;
      this.els.hudToast.style.color = col;
      this.els.hudToast.classList.remove("hidden");
      this.toastTimer = 2.0;
    }

    update(dt, mode, fps) {
      if (this.toastTimer > 0) {
        this.toastTimer -= dt;
        if (this.toastTimer <= 0) this.els.hudToast.classList.add("hidden");
      }
      this.els.gfxLiveFps.textContent = `${fps} FPS`;
      if (!mode) return;

      const h = mode.getHudState();
      this.els.hudFps.classList.toggle("hidden", !S().graphics.show_fps);
      this.els.hudFps.textContent = `${fps} FPS`;

      this.els.hudPrimary.textContent = h.primary;
      this.els.hudSecondary.textContent = h.secondary;
      this.els.hudSpeed.textContent = String(Math.round(h.speedKmh));

      if (h.countdown) {
        this.els.hudCountdown.classList.remove("hidden");
        this.els.hudCountdown.textContent = h.countdown;
      } else {
        this.els.hudCountdown.classList.add("hidden");
      }

      this.els.hudThrustFill.style.width = h.isThrusting ? "100%" : "0%";

      // Live Leaderboard / Medals
      if (h.liveBoard) {
        this.els.hudLiveBoard.classList.remove("hidden");
        this.els.lbTitle.textContent = h.liveBoard.title;
        this.els.lbSub.textContent = h.liveBoard.subtitle;
        this.els.lbRows.innerHTML = h.liveBoard.rows.map((r) => `
          <div class="lb-row ${r.highlight ? "hl" : ""}">
            <span class="lb-rk">${r.rank}</span>
            <span class="b-dot" style="background:${r.color}"></span>
            <span class="lb-nm">${r.name}</span>
            <span class="lb-tm">${r.time}</span>
          </div>
        `).join("");
      } else {
        this.els.hudLiveBoard.classList.add("hidden");
      }

      this.minimap.draw(mode, h.markers);
    }
  }

  window.FF.UIController = UIController;
})();
