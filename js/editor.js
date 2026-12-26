window.FF = window.FF || {};

/**
 * FF.TrackEditor2D — Pinch-Free 2D Spline Track Studio!
 * - Uses OfficeMap's exact Minkowski disk-sweep renderer live: ZERO inner-corner wall spikes!
 * - Click empty ground to append node; drag nodes smoothly; Right-Drag or WASD to pan; Scroll to zoom.
 * - Per-node Surface Feature (Normal / Boost / Waxed Ice / Exec Carpet / Checkpoint),
 *   Track Width, Closed Loop vs Sprint, 4 Themes, Laplacian Smooth, Undo/Redo, Remix, Save, JSON & Test Drive!
 */
(function () {
  class TrackEditor2D {
    constructor(onChange) {
      this.onChange = onChange || (() => {});
      this.map = new window.FF.OfficeMap();
      this.cam = { x: 0, y: 0, zoom: 0.28 };
      this.track = null;
      this.selectedIdx = -1;
      this.hoverIdx = -1;

      this.undoStack = [];
      this.redoStack = [];

      this.draggingNode = false;
      this.panning = false;
      this.lastScreen = { x: 0, y: 0 };

      this.newTrack();
    }

    _clone(t) { return JSON.parse(JSON.stringify(t)); }

    _pushUndo() {
      if (!this.track) return;
      this.undoStack.push(this._clone(this.track));
      if (this.undoStack.length > 45) this.undoStack.shift();
      this.redoStack.length = 0;
    }

    newTrack() {
      this.track = {
        id: "custom_" + Date.now(),
        name: "My Technical Stage",
        tier: "Custom",
        theme: "executive",
        closed: false,
        halfW: 156,
        subtitle: "Custom Point-to-Point Technical Stage",
        nodes: [
          { x: -1600, y: 0, feature: "normal" },
          { x: -750, y: 0, feature: "normal" },
          { x: 100, y: -250, feature: "normal" },
          { x: 700, y: -700, feature: "checkpoint" },
          { x: 1350, y: -350, feature: "normal" },
          { x: 1100, y: 350, feature: "normal" },
          { x: 1850, y: 720, feature: "checkpoint" },
          { x: 2650, y: 550, feature: "normal" },
          { x: 3400, y: 200, feature: "normal" },
        ],
      };
      this.selectedIdx = 0;
      this.undoStack.length = 0;
      this.redoStack.length = 0;
      this.rebuild();
      this.fitView();
    }

    loadTrackForRemix(trackId) {
      const src = window.FF.State.getTrackById(trackId);
      if (!src) return;
      this._pushUndo();
      this.track = this._clone(src);
      if (src.tier !== "Custom") {
        this.track.id = "custom_" + Date.now();
        this.track.name = src.name + " Remix";
        this.track.tier = "Custom";
      }
      this.selectedIdx = 0;
      this.rebuild();
      this.fitView();
    }

    fitView(canvasW = 1280, canvasH = 720) {
      if (!this.map.spline) return;
      const b = this.map.bounds;
      this.cam.x = b.x + b.w * 0.5;
      this.cam.y = b.y + b.h * 0.5;
      const zX = (canvasW * 0.72) / Math.max(400, b.w);
      const zY = (canvasH * 0.78) / Math.max(400, b.h);
      this.cam.zoom = Math.max(0.10, Math.min(0.85, Math.min(zX, zY)));
    }

    rebuild() {
      if (!this.track) return;
      this.map.setTrack(this.track);
      this.map.rebuildCache();
      this.onChange(this.getUIState());
    }

    getUIState() {
      const sel = (this.selectedIdx >= 0 && this.selectedIdx < this.track.nodes.length)
        ? this.track.nodes[this.selectedIdx] : null;
      return {
        track: this.track,
        selectedIdx: this.selectedIdx,
        selectedNode: sel,
        nodeCount: this.track.nodes.length,
        lengthPx: this.map.spline ? Math.round(this.map.spline.totalLen) : 0,
        hasCrossing: !!(this.map.spline && this.map.spline.hasCrossing),
        canUndo: this.undoStack.length > 0,
        canRedo: this.redoStack.length > 0,
      };
    }

    setMeta(patch) {
      this._pushUndo();
      if (patch.name !== undefined) this.track.name = String(patch.name).slice(0, 32);
      if (patch.theme !== undefined && window.FF.State.THEMES[patch.theme]) this.track.theme = patch.theme;
      if (patch.closed !== undefined) this.track.closed = !!patch.closed;
      if (patch.halfW !== undefined) this.track.halfW = Math.max(115, Math.min(230, Math.round(Number(patch.halfW) || 156)));
      this.rebuild();
    }

    setSelectedFeature(feat) {
      if (this.selectedIdx < 0 || !this.track.nodes[this.selectedIdx]) return;
      this._pushUndo();
      this.track.nodes[this.selectedIdx].feature = feat;
      this.rebuild();
    }

    insertNodeAfterSelected() {
      const ns = this.track.nodes;
      if (ns.length < 2) return;
      this._pushUndo();
      const i = this.selectedIdx >= 0 ? this.selectedIdx : ns.length - 1;
      const a = ns[i];
      const b = ns[(i + 1) % ns.length];
      ns.splice(i + 1, 0, {
        x: Math.round((a.x + b.x) * 0.5),
        y: Math.round((a.y + b.y) * 0.5),
        feature: "normal",
      });
      this.selectedIdx = i + 1;
      this.rebuild();
    }

    deleteSelectedNode() {
      const ns = this.track.nodes;
      if (ns.length <= 3 || this.selectedIdx < 0) return;
      this._pushUndo();
      ns.splice(this.selectedIdx, 1);
      this.selectedIdx = Math.min(this.selectedIdx, ns.length - 1);
      this.rebuild();
    }

    // Laplacian Smooth Pass for silky curves!
    smoothTrack() {
      const ns = this.track.nodes;
      const len = ns.length;
      if (len < 4) return;
      this._pushUndo();
      const copy = ns.map((p) => ({ x: p.x, y: p.y }));
      const closed = this.track.closed !== false;
      for (let i = 0; i < len; i++) {
        if (!closed && (i === 0 || i === len - 1)) continue;
        const prev = copy[(i - 1 + len) % len];
        const cur = copy[i];
        const next = copy[(i + 1) % len];
        ns[i].x = Math.round(cur.x + ((prev.x + next.x) * 0.5 - cur.x) * 0.35);
        ns[i].y = Math.round(cur.y + ((prev.y + next.y) * 0.5 - cur.y) * 0.35);
      }
      this.rebuild();
    }

    undo() {
      if (!this.undoStack.length) return;
      this.redoStack.push(this._clone(this.track));
      this.track = this.undoStack.pop();
      this.selectedIdx = Math.min(this.selectedIdx, this.track.nodes.length - 1);
      this.rebuild();
    }

    redo() {
      if (!this.redoStack.length) return;
      this.undoStack.push(this._clone(this.track));
      this.track = this.redoStack.pop();
      this.selectedIdx = Math.min(this.selectedIdx, this.track.nodes.length - 1);
      this.rebuild();
    }

    save() {
      const saved = window.FF.State.saveCustomTrack(this.track);
      this.track = this._clone(saved);
      this.rebuild();
      return saved;
    }

    exportJSON() { return JSON.stringify(this.track, null, 2); }

    importJSON(str) {
      const p = JSON.parse(str);
      if (!p || !Array.isArray(p.nodes) || p.nodes.length < 3) {
        throw new Error("Track JSON needs at least 3 nodes.");
      }
      this._pushUndo();
      this.track = {
        id: p.id && String(p.id).startsWith("custom_") ? p.id : ("custom_" + Date.now()),
        name: String(p.name || "Imported Circuit").slice(0, 32),
        tier: "Custom",
        theme: window.FF.State.THEMES[p.theme] ? p.theme : "executive",
        closed: p.closed !== false,
        halfW: Math.max(115, Math.min(230, Math.round(Number(p.halfW) || 156))),
        subtitle: p.subtitle || "Imported 2D Technical Spline Track",
        nodes: p.nodes.map((n) => ({
          x: Math.round(Number(n.x) || 0),
          y: Math.round(Number(n.y) || 0),
          feature: n.feature === "checkpoint" ? "checkpoint" : "normal",
        })),
      };
      this.selectedIdx = 0;
      this.rebuild();
      this.fitView();
      return this.track;
    }

    // ---- 2D INTERACTION ----
    screenToWorld(sx, sy, cw, ch) {
      return {
        x: this.cam.x + (sx - cw * 0.5) / this.cam.zoom,
        y: this.cam.y + (sy - ch * 0.5) / this.cam.zoom,
      };
    }

    _pickNode(wx, wy) {
      const pickR = 24 / Math.max(0.1, this.cam.zoom);
      let best = -1, bestD = pickR;
      for (let i = 0; i < this.track.nodes.length; i++) {
        const n = this.track.nodes[i];
        const d = Math.hypot(n.x - wx, n.y - wy);
        if (d < bestD) { bestD = d; best = i; }
      }
      return best;
    }

    onMouseDown(sx, sy, button, cw, ch) {
      this.lastScreen = { x: sx, y: sy };
      if (button === 2 || button === 1) { this.panning = true; return; }
      if (button !== 0) return;

      const w = this.screenToWorld(sx, sy, cw, ch);
      const hit = this._pickNode(w.x, w.y);
      if (hit >= 0) {
        this.selectedIdx = hit;
        this.draggingNode = true;
        this._pushUndo();
        this.onChange(this.getUIState());
      } else {
        this._pushUndo();
        this.track.nodes.push({ x: Math.round(w.x), y: Math.round(w.y), feature: "normal" });
        this.selectedIdx = this.track.nodes.length - 1;
        this.rebuild();
      }
    }

    onMouseMove(sx, sy, cw, ch) {
      const dx = sx - this.lastScreen.x;
      const dy = sy - this.lastScreen.y;
      this.lastScreen = { x: sx, y: sy };

      if (this.panning) {
        this.cam.x -= dx / this.cam.zoom;
        this.cam.y -= dy / this.cam.zoom;
        return;
      }
      const w = this.screenToWorld(sx, sy, cw, ch);
      if (this.draggingNode && this.selectedIdx >= 0) {
        this.track.nodes[this.selectedIdx].x = Math.round(w.x);
        this.track.nodes[this.selectedIdx].y = Math.round(w.y);
        this.rebuild();
        return;
      }
      this.hoverIdx = this._pickNode(w.x, w.y);
    }

    onMouseUp() {
      this.draggingNode = false;
      this.panning = false;
    }

    onWheel(deltaY, sx, sy, cw, ch) {
      const before = this.screenToWorld(sx, sy, cw, ch);
      const factor = deltaY > 0 ? 0.88 : 1.13;
      this.cam.zoom = Math.max(0.08, Math.min(1.4, this.cam.zoom * factor));
      const after = this.screenToWorld(sx, sy, cw, ch);
      this.cam.x += before.x - after.x;
      this.cam.y += before.y - after.y;
    }

    update(dt, keys) {
      const panSpd = (560 / Math.max(0.1, this.cam.zoom)) * dt;
      if (keys.KeyW || keys.ArrowUp) this.cam.y -= panSpd;
      if (keys.KeyS || keys.ArrowDown) this.cam.y += panSpd;
      if (keys.KeyA || keys.ArrowLeft) this.cam.x -= panSpd;
      if (keys.KeyD || keys.ArrowRight) this.cam.x += panSpd;
    }

    draw(ctx, cw, ch) {
      const theme = window.FF.State.THEMES[this.track.theme] || window.FF.State.THEMES.executive;
      ctx.fillStyle = theme.backdrop;
      ctx.fillRect(0, 0, cw, ch);

      ctx.save();
      ctx.translate(cw * 0.5, ch * 0.5);
      ctx.scale(this.cam.zoom, this.cam.zoom);
      ctx.translate(-this.cam.x, -this.cam.y);

      // Draw exact pinch-free cached track (tiles when zoomed in, overview when zoomed out!)
      const vw = cw / this.cam.zoom, vh = ch / this.cam.zoom;
      this.map.draw(ctx, { x: this.cam.x - vw * 0.5, y: this.cam.y - vh * 0.5, w: vw, h: vh });

      // Control polygon guide line
      const ns = this.track.nodes;
      if (ns.length >= 2) {
        ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
        ctx.lineWidth = 2 / this.cam.zoom;
        ctx.setLineDash([8 / this.cam.zoom, 8 / this.cam.zoom]);
        ctx.beginPath();
        ctx.moveTo(ns[0].x, ns[0].y);
        for (let i = 1; i < ns.length; i++) ctx.lineTo(ns[i].x, ns[i].y);
        if (this.track.closed) ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Draw Interactive Control Nodes
      const rBase = 13 / this.cam.zoom;
      const fontPx = Math.round(11 / this.cam.zoom);
      ctx.font = `800 ${fontPx}px Inter, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const featCol = {
        normal: "#3b82f6",
        boost: "#10b981",
        icy: "#38bdf8",
        carpet: "#c084fc",
        checkpoint: "#f59e0b",
      };

      for (let i = 0; i < ns.length; i++) {
        const n = ns[i];
        const isSel = i === this.selectedIdx;
        const isHov = i === this.hoverIdx;
        const r = rBase * (isSel ? 1.38 : isHov ? 1.18 : 1.0);
        const col = i === 0 ? "#10b981" : (featCol[n.feature] || "#3b82f6");

        ctx.fillStyle = isSel ? "#ef4444" : col;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = (isSel ? 3.2 : 2) / this.cam.zoom;
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        const lbl = i === 0 ? "S" : (i === ns.length - 1 && !this.track.closed ? "F" : String(i + 1));
        ctx.fillText(lbl, n.x, n.y);
      }
      ctx.restore();
    }
  }

  window.FF.TrackEditor2D = TrackEditor2D;
})();
