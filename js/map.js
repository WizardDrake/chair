window.FF = window.FF || {};

/**
 * FF.OfficeMap — Native-Resolution LRU Tiled, Pinch-Free 2D Minkowski Spline Engine
 * - Handles sprawling 3x longer (40,000–70,000px) Point-to-Point stages at razor-sharp HD!
 * - Minkowski disk-sweep rounded stroking + source-atop tarmac masking -> ZERO inner-corner pinches!
 * - Fast spatial hash grid for O(1) closest-spline queries and collision-free outer studio decor.
 */
(function () {
  const TAU = Math.PI * 2;
  const TILE_WORLD = 1600;
  const TILE_PX = 1024;
  const TILE_SCALE = TILE_PX / TILE_WORLD;
  const MAX_TILES = 36;
  const GRID_CELL = 600;

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function segIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
    const rX = bx - ax, rY = by - ay;
    const sX = dx - cx, sY = dy - cy;
    const denom = rX * sY - rY * sX;
    if (Math.abs(denom) < 1e-6) return false;
    const t = ((cx - ax) * sY - (cy - ay) * sX) / denom;
    const u = ((cx - ax) * rY - (cy - ay) * rX) / denom;
    return t > 0.05 && t < 0.95 && u > 0.05 && u < 0.95;
  }

  class OfficeMap {
    constructor() {
      this.bounds = { x: -2400, y: -1800, w: 4800, h: 3600 };
      this.spline = null;
      this.themeId = "executive";
      this.startFinish = null;
      this.finishLine = null;

      // High-Res LRU Tile Cache (key "tx,ty" -> { canvas, usedAt })
      this.tiles = new Map();
      this._tileTick = 0;
      // Spatial hash for fast segment lookup on massive 65,000px tracks!
      this.segGrid = new Map();
      // Overview cache (for Editor zoomed-out & Menu backdrop)
      this.overviewCanvas = null;
      this.overviewScale = 1;
    }

    setBounds(x, y, w, h) { this.bounds = { x, y, w, h }; }

    clearCaches() {
      this.tiles.clear();
      this.overviewCanvas = null;
    }

    invalidateTilesInRect(rx, ry, rw, rh) {
      const tx0 = Math.floor(rx / TILE_WORLD);
      const ty0 = Math.floor(ry / TILE_WORLD);
      const tx1 = Math.floor((rx + rw) / TILE_WORLD);
      const ty1 = Math.floor((ry + rh) / TILE_WORLD);
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          this.tiles.delete(`${tx},${ty}`);
        }
      }
      this.overviewCanvas = null;
    }

    // Build uniform arc-length resampled Centripetal Catmull-Rom 2D spline
    setTrack(trackDef, opts = null) {
      if (!trackDef || !Array.isArray(trackDef.nodes) || trackDef.nodes.length < 3) {
        this.spline = null;
        this.clearCaches();
        return null;
      }

      const nodes = trackDef.nodes;
      const n = nodes.length;
      const closed = !!trackDef.closed;
      const isEndless = !!(opts && opts.isEndless);
      const showStartLine = !opts || opts.showStartLine !== false;
      const halfW = Math.max(115, Math.min(230, Number(trackDef.halfW) || 156));
      this.themeId = trackDef.theme || "executive";

      const getP = (i) => {
        if (closed) return nodes[((i % n) + n) % n];
        if (i < 0) return { x: nodes[0].x * 2 - nodes[1].x, y: nodes[0].y * 2 - nodes[1].y, feature: nodes[0].feature || "normal" };
        if (i >= n) return { x: nodes[n - 1].x * 2 - nodes[n - 2].x, y: nodes[n - 1].y * 2 - nodes[n - 2].y, feature: nodes[n - 1].feature || "normal" };
        return nodes[i];
      };

      const knot = (ti, a, b) => ti + Math.pow(Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), 0.5);
      const lerpPt = (a, b, ta, tb, t) => {
        const u = (t - ta) / Math.max(1e-5, tb - ta);
        return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      };

      // 1. Oversample spline
      const dense = [];
      const segCount = closed ? n : n - 1;
      const subPerSeg = 16;
      for (let i = 0; i < segCount; i++) {
        const p0 = getP(i - 1), p1 = getP(i), p2 = getP(i + 1), p3 = getP(i + 2);
        const t0 = 0, t1 = knot(t0, p0, p1), t2 = knot(t1, p1, p2), t3 = knot(t2, p2, p3);
        const feat = p1.feature || "normal";
        const steps = (!closed && i === segCount - 1) ? subPerSeg + 1 : subPerSeg;
        for (let s = 0; s < steps; s++) {
          const t = t1 + ((t2 - t1) * s) / subPerSeg;
          const A1 = lerpPt(p0, p1, t0, t1, t);
          const A2 = lerpPt(p1, p2, t1, t2, t);
          const A3 = lerpPt(p2, p3, t2, t3, t);
          const B1 = lerpPt(A1, A2, t0, t2, t);
          const B2 = lerpPt(A2, A3, t1, t3, t);
          const C = lerpPt(B1, B2, t1, t2, t);
          dense.push({ x: C.x, y: C.y, feature: feat, nodeIndex: i, dist: 0 });
        }
      }

      let totalLen = 0;
      for (let i = 1; i < dense.length; i++) {
        totalLen += Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y);
        dense[i].dist = totalLen;
      }
      if (closed && dense.length > 1) {
        totalLen += Math.hypot(dense[0].x - dense[dense.length - 1].x, dense[0].y - dense[dense.length - 1].y);
      }

      // 2. Uniform Arc-Length Resampling (up to 2,400 samples -> silky smooth even at 70,000px!)
      const spacing = 38;
      const sampleCount = Math.max(24, Math.min(2400, Math.round(totalLen / spacing)));
      const stepLen = totalLen / (closed ? sampleCount : Math.max(1, sampleCount - 1));
      const pts = [];
      let cursor = 0;
      for (let k = 0; k < sampleCount; k++) {
        const td = k * stepLen;
        while (cursor < dense.length - 2 && dense[cursor + 1].dist < td) cursor++;
        const a = dense[cursor];
        const b = dense[Math.min(dense.length - 1, cursor + 1)];
        const sl = Math.max(1e-5, b.dist - a.dist);
        const u = Math.max(0, Math.min(1, (td - a.dist) / sl));
        pts.push({
          x: a.x + (b.x - a.x) * u,
          y: a.y + (b.y - a.y) * u,
          tx: 1, ty: 0, nx: 0, ny: 1,
          cumDist: td, curv: 0,
          feature: a.feature,
          nodeIndex: a.nodeIndex,
        });
      }

      // 3. Tangents, Normals, Curvature, Bounds & Spatial Hash Grid
      const m = pts.length;
      const segMax = closed ? m : m - 1;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      this.segGrid.clear();

      for (let i = 0; i < m; i++) {
        const prev = closed ? pts[(i - 1 + m) % m] : pts[Math.max(0, i - 1)];
        const next = closed ? pts[(i + 1) % m] : pts[Math.min(m - 1, i + 1)];
        const cur = pts[i];
        const dx = next.x - prev.x, dy = next.y - prev.y;
        const l = Math.hypot(dx, dy) || 1;
        cur.tx = dx / l; cur.ty = dy / l;
        cur.nx = -cur.ty; cur.ny = cur.tx;
        if (cur.x < minX) minX = cur.x;
        if (cur.y < minY) minY = cur.y;
        if (cur.x > maxX) maxX = cur.x;
        if (cur.y > maxY) maxY = cur.y;

        if (i < segMax) {
          const gx = Math.floor(cur.x / GRID_CELL);
          const gy = Math.floor(cur.y / GRID_CELL);
          const key = `${gx},${gy}`;
          let arr = this.segGrid.get(key);
          if (!arr) { arr = []; this.segGrid.set(key, arr); }
          arr.push(i);
        }
      }

      const chevrons = [];
      for (let i = 0; i < m; i++) {
        const a = closed ? pts[(i - 3 + m) % m] : pts[Math.max(0, i - 3)];
        const b = closed ? pts[(i + 3) % m] : pts[Math.min(m - 1, i + 3)];
        pts[i].curv = Math.atan2(a.tx * b.ty - a.ty * b.tx, a.tx * b.tx + a.ty * b.ty);
      }

      let lastPeak = -999;
      for (let i = 6; i < m - 6; i++) {
        const ac = Math.abs(pts[i].curv);
        if (ac < 0.56) continue;
        if (ac >= Math.abs(pts[i - 1].curv) && ac >= Math.abs(pts[i + 1].curv) && i - lastPeak >= 14) {
          lastPeak = i;
          const side = pts[i].curv > 0 ? 1 : -1;
          for (const off of [-2, 0, 2]) {
            const q = pts[(i + off + m) % m];
            chevrons.push({
              x: q.x - q.nx * side * (halfW + 30),
              y: q.y - q.ny * side * (halfW + 30),
              angle: Math.atan2(q.ty, q.tx),
            });
          }
        }
      }

      // Checkpoints
      const checkpoints = [];
      const seenNodes = new Set();
      for (let i = 4; i < m - 4; i++) {
        if (pts[i].feature === "checkpoint" && !seenNodes.has(pts[i].nodeIndex)) {
          seenNodes.add(pts[i].nodeIndex);
          const srcNode = nodes[pts[i].nodeIndex];
          checkpoints.push({
            seg: i,
            cpIndex: checkpoints.length,
            cpId: srcNode && srcNode.cpNumber !== undefined ? srcNode.cpNumber : checkpoints.length,
            pt: pts[i],
          });
        }
      }
      if (!isEndless && checkpoints.length === 0 && m >= 24) {
        for (const frac of [0.25, 0.5, 0.75]) {
          const idx = Math.floor(m * frac);
          checkpoints.push({ seg: idx, cpIndex: checkpoints.length, cpId: checkpoints.length, pt: pts[idx] });
        }
      }

      // Fast non-adjacent crossing detection using spatial hash!
      let hasCrossing = false;
      outer: for (let i = 0; i < segMax; i += 2) {
        const a = pts[i], b = pts[(i + 1) % m];
        const gx = Math.floor(a.x / GRID_CELL), gy = Math.floor(a.y / GRID_CELL);
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const bucket = this.segGrid.get(`${gx + ox},${gy + oy}`);
            if (!bucket) continue;
            for (let k = 0; k < bucket.length; k++) {
              const j = bucket[k];
              if (j <= i + 10) continue;
              if (closed && i === 0 && j >= segMax - 10) continue;
              const c = pts[j], d = pts[(j + 1) % m];
              if (segIntersect(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y)) {
                hasCrossing = true;
                break outer;
              }
            }
          }
        }
      }

      const margin = halfW + 460;
      this.setBounds(minX - margin, minY - margin, maxX - minX + margin * 2, maxY - minY + margin * 2);

      const s0 = pts[0];
      this.startFinish = showStartLine ? {
        ax: s0.x - s0.nx * (halfW - 4), ay: s0.y - s0.ny * (halfW - 4),
        bx: s0.x + s0.nx * (halfW - 4), by: s0.y + s0.ny * (halfW - 4),
        dx: s0.tx, dy: s0.ty,
        isStart: !closed,
      } : null;
      if (!closed && !isEndless) {
        const sf = pts[m - 1];
        this.finishLine = {
          ax: sf.x - sf.nx * (halfW - 4), ay: sf.y - sf.ny * (halfW - 4),
          bx: sf.x + sf.nx * (halfW - 4), by: sf.y + sf.ny * (halfW - 4),
          dx: sf.tx, dy: sf.ty,
          isFinish: true,
        };
      } else {
        this.finishLine = null;
      }

      this.spline = { pts, halfW, closed, isEndless, totalLen, chevrons, checkpoints, hasCrossing };
      if (opts && Array.isArray(opts.dirtyRects)) {
        for (const dr of opts.dirtyRects) this.invalidateTilesInRect(dr.x, dr.y, dr.w, dr.h);
      } else {
        this.clearCaches();
      }
      return this.spline;
    }

    findClosestSplinePoint(x, y, hintIdx = -1) {
      const sp = this.spline;
      const pts = sp.pts;
      const m = pts.length;
      const maxSeg = sp.closed ? m : m - 1;
      let bestDist2 = Infinity;
      let bestX = pts[0].x, bestY = pts[0].y, bestIdx = 0;

      const checkSeg = (i) => {
        const a = pts[i];
        const b = pts[(i + 1) % m];
        const abx = b.x - a.x, aby = b.y - a.y;
        const ab2 = abx * abx + aby * aby;
        let t = 0;
        if (ab2 > 1e-4) {
          t = ((x - a.x) * abx + (y - a.y) * aby) / ab2;
          if (t < 0) t = 0; else if (t > 1) t = 1;
        }
        const cx = a.x + abx * t, cy = a.y + aby * t;
        const dx = x - cx, dy = y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestDist2) { bestDist2 = d2; bestX = cx; bestY = cy; bestIdx = i; }
      };

      if (hintIdx >= 0 && hintIdx < m) {
        const win = 28;
        for (let k = -win; k <= win; k++) {
          let idx = hintIdx + k;
          if (sp.closed) idx = ((idx % m) + m) % m;
          else if (idx < 0 || idx >= maxSeg) continue;
          checkSeg(idx);
        }
        if (bestDist2 <= (sp.halfW * 2.1) ** 2) {
          return { x: bestX, y: bestY, dist: Math.sqrt(bestDist2), idx: bestIdx };
        }
      }

      // Fast spatial hash query (3x3 buckets around x,y)
      const gx = Math.floor(x / GRID_CELL), gy = Math.floor(y / GRID_CELL);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const bucket = this.segGrid.get(`${gx + ox},${gy + oy}`);
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k++) checkSeg(bucket[k]);
        }
      }
      if (bestDist2 < Infinity) {
        return { x: bestX, y: bestY, dist: Math.sqrt(bestDist2), idx: bestIdx };
      }

      // Full fallback if far outside all track buckets
      for (let i = 0; i < maxSeg; i += 2) checkSeg(i);
      return { x: bestX, y: bestY, dist: Math.sqrt(bestDist2), idx: bestIdx };
    }

    querySurface() {
      // Exact old/js-game track surface drag (0.92)
      return { type: "track", label: "TARMAC", drag: 0.92, gripMult: 1.0 };
    }

    resolveCircleCollision(obj, bounce, onWallHit) {
      let maxImpact = 0;
      const r = obj.radius;
      obj.wallScraping = false;
      obj.offTrack = false;
      if (!this.spline) return 0;

      const sp = this.spline;
      const hit = this.findClosestSplinePoint(obj.x, obj.y, obj.lastTrackSeg !== undefined ? obj.lastTrackSeg : -1);
      obj.lastTrackSeg = hit.idx;

      // Endless Mode has NO walls — drift past the open edge and you fall off!
      if (sp.isEndless) {
        obj.offTrack = hit.dist > (sp.halfW + 4);
        return 0;
      }

      const maxDist = sp.halfW - r - 2;
      if (hit.dist > maxDist && hit.dist > 0.001) {
        const nx = (hit.x - obj.x) / hit.dist;
        const ny = (hit.y - obj.y) / hit.dist;
        const pen = hit.dist - maxDist;
        obj.x += nx * pen;
        obj.y += ny * pen;

        const tx = -ny, ty = nx;
        const vn = obj.vx * nx + obj.vy * ny;
        let vt = obj.vx * tx + obj.vy * ty;
        let newVn = vn;
        if (vn < 0) {
          if (-vn > maxImpact) maxImpact = -vn;
          newVn = -vn * (bounce * 0.55);
          vt *= 0.54;
        } else {
          vt *= 0.82;
        }
        obj.vx = nx * newVn + tx * vt;
        obj.vy = ny * newVn + ty * vt;
        obj.wallScraping = true;
        if (maxImpact > 0 && onWallHit) onWallHit(maxImpact);
      }
      return maxImpact;
    }

    rebuildCache() {
      this.clearCaches();
    }

    // =========================================================================
    // RENDER A REGION (used by both Native-Res Streaming Tiles AND Overview!)
    // =========================================================================
    _renderRegion(ctx, rx, ry, rw, rh, scale, fullDetail) {
      const S = window.FF.State;
      const theme = S.THEMES[this.themeId] || S.THEMES.executive;
      const sp = this.spline;
      const cw = Math.max(32, Math.ceil(rw * scale));
      const ch = Math.max(32, Math.ceil(rh * scale));

      ctx.setTransform(scale, 0, 0, scale, -rx * scale, -ry * scale);

      // 1. Rich Architectural Studio Backdrop strictly inside region
      this._drawThemedBackdrop(ctx, { x: rx, y: ry, w: rw, h: rh }, theme, fullDetail);

      // 2. Pinch-Free Minkowski Circuit clipped cleanly via `source-atop`
      this._drawPinchFreeCircuit(ctx, sp, { x: rx, y: ry, w: rw, h: rh }, theme, fullDetail, cw, ch, scale);
    }

    _getOrBuildTile(tx, ty) {
      const key = `${tx},${ty}`;
      let entry = this.tiles.get(key);
      if (entry) { entry.usedAt = ++this._tileTick; return entry.canvas; }

      const c = document.createElement("canvas");
      c.width = TILE_PX;
      c.height = TILE_PX;
      const ctx = c.getContext("2d");
      const fullDetail = (window.FF.State.graphics.floor_detail || 0) > 0;
      this._renderRegion(ctx, tx * TILE_WORLD, ty * TILE_WORLD, TILE_WORLD, TILE_WORLD, TILE_SCALE, fullDetail);

      // Evict oldest tile if cache exceeds MAX_TILES
      if (this.tiles.size >= MAX_TILES) {
        let oldestKey = null, oldestTick = Infinity;
        for (const [k, v] of this.tiles.entries()) {
          if (v.usedAt < oldestTick) { oldestTick = v.usedAt; oldestKey = k; }
        }
        if (oldestKey) this.tiles.delete(oldestKey);
      }
      this.tiles.set(key, { canvas: c, usedAt: ++this._tileTick });
      return c;
    }

    _ensureOverview() {
      if (this.overviewCanvas || !this.spline) return;
      const maxDim = Math.max(this.bounds.w, this.bounds.h);
      this.overviewScale = maxDim > 2600 ? 2600 / maxDim : 1.0;
      const c = document.createElement("canvas");
      c.width = Math.max(64, Math.ceil(this.bounds.w * this.overviewScale));
      c.height = Math.max(64, Math.ceil(this.bounds.h * this.overviewScale));
      const ctx = c.getContext("2d");
      this._renderRegion(ctx, this.bounds.x, this.bounds.y, this.bounds.w, this.bounds.h, this.overviewScale, false);
      this.overviewCanvas = c;
    }

    // Draw using Native-Resolution Streaming Tiles when driving (or Overview when zoomed way out in Editor!)
    draw(ctx, viewRect = null) {
      if (!this.spline) return;
      if (!viewRect || viewRect.w > TILE_WORLD * 4.5) {
        this._ensureOverview();
        if (this.overviewCanvas) {
          ctx.drawImage(this.overviewCanvas, this.bounds.x, this.bounds.y, this.bounds.w, this.bounds.h);
        }
        return;
      }

      const tx0 = Math.floor(viewRect.x / TILE_WORLD);
      const ty0 = Math.floor(viewRect.y / TILE_WORLD);
      const tx1 = Math.floor((viewRect.x + viewRect.w) / TILE_WORLD);
      const ty1 = Math.floor((viewRect.y + viewRect.h) / TILE_WORLD);

      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const tileCanvas = this._getOrBuildTile(tx, ty);
          ctx.drawImage(tileCanvas, tx * TILE_WORLD, ty * TILE_WORLD, TILE_WORLD + 1, TILE_WORLD + 1);
        }
      }
    }

    _drawThemedBackdrop(ctx, r, theme, fullDetail) {
      ctx.fillStyle = theme.backdrop;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      if (!fullDetail) return;

      if (theme.id === "executive") {
        ctx.fillStyle = theme.backdropAlt;
        const plankW = 180;
        const sx = Math.floor(r.x / (plankW * 2)) * (plankW * 2);
        for (let x = sx; x < r.x + r.w; x += plankW * 2) ctx.fillRect(x, r.y, plankW, r.h);
        this._drawGrid(ctx, r, 180, theme.gridCol);
      } else if (theme.id === "blueprint") {
        this._drawGrid(ctx, r, 90, "rgba(125, 211, 252, 0.05)");
        this._drawGrid(ctx, r, 360, "rgba(125, 211, 252, 0.14)");
      } else if (theme.id === "rooftop") {
        ctx.fillStyle = theme.backdropAlt;
        const tile = 260;
        const sx = Math.floor(r.x / tile) * tile, sy = Math.floor(r.y / tile) * tile;
        for (let x = sx; x < r.x + r.w; x += tile) {
          for (let y = sy; y < r.y + r.h; y += tile) {
            if ((Math.round(x / tile) + Math.round(y / tile)) % 2 === 0) ctx.fillRect(x, y, tile, tile);
          }
        }
        this._drawGrid(ctx, r, 260, theme.gridCol);
      } else {
        this._drawGrid(ctx, r, 160, theme.gridCol);
      }

      // Tasteful outer architectural studio decor strictly outside track corridor!
      const sp = this.spline;
      const step = 380;
      const safeDist = sp.halfW + 140;
      const gx0 = Math.floor((r.x - 160) / step) * step;
      const gy0 = Math.floor((r.y - 160) / step) * step;
      for (let gx = gx0; gx <= r.x + r.w + 160; gx += step) {
        for (let gy = gy0; gy <= r.y + r.h + 160; gy += step) {
          const hash = Math.abs(Math.sin(gx * 0.013 + gy * 0.029) * 43758.5453) % 1;
          if (hash > 0.42) continue;
          const wx = gx + (hash - 0.2) * 140;
          const wy = gy + ((hash * 7.3) % 1 - 0.5) * 140;
          const hit = this.findClosestSplinePoint(wx, wy, -1);
          if (hit.dist < safeDist) continue;

          ctx.save();
          ctx.translate(wx, wy);
          if (theme.id === "executive") {
            if (hash < 0.18) {
              ctx.fillStyle = "rgba(0,0,0,0.28)"; ctx.beginPath(); ctx.arc(6, 8, 34, 0, TAU); ctx.fill();
              ctx.fillStyle = "#5b4636"; ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU); ctx.fill();
              ctx.fillStyle = "#2f6e52"; ctx.beginPath(); ctx.arc(0, 0, 32, 0, TAU); ctx.fill();
              ctx.fillStyle = "#41916d"; ctx.beginPath(); ctx.arc(-6, -6, 18, 0, TAU); ctx.fill();
            } else {
              ctx.fillStyle = "rgba(63, 106, 88, 0.30)"; roundRectPath(ctx, -68, -44, 136, 88, 12); ctx.fill();
              ctx.fillStyle = "rgba(138, 98, 66, 0.55)"; roundRectPath(ctx, -44, -22, 88, 44, 8); ctx.fill();
            }
          } else if (theme.id === "blueprint") {
            ctx.strokeStyle = "rgba(125, 211, 252, 0.18)"; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(-38, 0); ctx.lineTo(38, 0); ctx.moveTo(0, -38); ctx.lineTo(0, 38); ctx.stroke();
          } else if (theme.id === "rooftop") {
            ctx.fillStyle = "rgba(51, 65, 85, 0.22)"; roundRectPath(ctx, -56, -34, 112, 68, 8); ctx.fill();
            ctx.strokeStyle = "rgba(255, 255, 255, 0.35)"; ctx.lineWidth = 2; ctx.stroke();
          } else {
            const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 52);
            glow.addColorStop(0, hash < 0.2 ? "rgba(236, 72, 153, 0.24)" : "rgba(56, 189, 248, 0.22)");
            glow.addColorStop(1, "rgba(0, 0, 0, 0)");
            ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, 52, 0, TAU); ctx.fill();
          }
          ctx.restore();
        }
      }
    }

    _drawPinchFreeCircuit(ctx, sp, region, theme, fullDetail, cw, ch, scale) {
      const pts = sp.pts;
      const hw = sp.halfW;
      const pad = hw + 80;
      const rx0 = region.x - pad, ry0 = region.y - pad;
      const rx1 = region.x + region.w + pad, ry1 = region.y + region.h + pad;

      // Fast frustum-culled sub-path tracer (only strokes segments touching this tile!)
      const traceVisible = (c) => {
        c.beginPath();
        let penDown = false;
        const m = pts.length;
        const lim = sp.closed ? m : m - 1;
        for (let i = 0; i < lim; i++) {
          const a = pts[i], b = pts[(i + 1) % m];
          const inBox = (a.x >= rx0 && a.x <= rx1 && a.y >= ry0 && a.y <= ry1) ||
                        (b.x >= rx0 && b.x <= rx1 && b.y >= ry0 && b.y <= ry1);
          if (inBox) {
            if (!penDown) { c.moveTo(a.x, a.y); penDown = true; }
            c.lineTo(b.x, b.y);
          } else {
            penDown = false;
          }
        }
      };

      ctx.lineJoin = "round";
      ctx.lineCap = "round";

      // 1. Elevated Deck Drop Shadow (deeper drop shadow on wall-less Endless decks!)
      ctx.save();
      ctx.translate(0, sp.isEndless ? 28 : 18);
      traceVisible(ctx);
      ctx.strokeStyle = sp.isEndless ? "rgba(4, 7, 14, 0.56)" : "rgba(4, 7, 14, 0.44)";
      ctx.lineWidth = sp.isEndless ? (hw * 2 + 10) : (hw * 2 + 44);
      ctx.stroke();
      ctx.restore();

      if (!sp.isEndless) {
        // 2. Dark Outer Barrier Wall + Metallic Rail (Time Trials & Custom tracks only)
        traceVisible(ctx);
        ctx.strokeStyle = theme.wallOuter;
        ctx.lineWidth = hw * 2 + 34;
        ctx.stroke();

        traceVisible(ctx);
        ctx.strokeStyle = theme.wallRail;
        ctx.lineWidth = hw * 2 + 22;
        ctx.stroke();

        // 3. Alternating F1 Rumble Curbs
        traceVisible(ctx);
        ctx.strokeStyle = theme.curbA;
        ctx.lineWidth = hw * 2 + 12;
        ctx.stroke();

        ctx.save();
        traceVisible(ctx);
        ctx.strokeStyle = theme.curbB;
        ctx.lineWidth = hw * 2 + 12;
        ctx.setLineDash([36, 36]);
        ctx.stroke();
        ctx.restore();
      } else {
        // Wall-less Endless Mode: crisp painted open drop-off edge stripe!
        traceVisible(ctx);
        ctx.strokeStyle = theme.curbA;
        ctx.lineWidth = hw * 2 + 6;
        ctx.stroke();

        ctx.save();
        traceVisible(ctx);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.82)";
        ctx.lineWidth = hw * 2 + 6;
        ctx.setLineDash([28, 28]);
        ctx.stroke();
        ctx.restore();
      }

      // 4. Offscreen Tarmac Mask (`source-atop` guarantees ZERO inner-corner spikes or overflow!)
      const roadCanvas = document.createElement("canvas");
      roadCanvas.width = cw;
      roadCanvas.height = ch;
      const rctx = roadCanvas.getContext("2d");
      rctx.setTransform(scale, 0, 0, scale, -region.x * scale, -region.y * scale);
      rctx.lineJoin = "round";
      rctx.lineCap = "round";

      traceVisible(rctx);
      rctx.strokeStyle = theme.roadBase;
      rctx.lineWidth = hw * 2 - 4;
      rctx.stroke();

      rctx.globalCompositeOperation = "source-atop";

      // Subtle inner racing groove
      traceVisible(rctx);
      rctx.strokeStyle = theme.roadInner;
      rctx.lineWidth = hw * 1.42;
      rctx.stroke();

      if (fullDetail) {
        rctx.save();
        traceVisible(rctx);
        rctx.strokeStyle = theme.centerLine;
        rctx.lineWidth = 4;
        rctx.setLineDash([28, 32]);
        rctx.stroke();
        rctx.restore();
      }

      // Direction Chevrons on straights
      for (let i = 10; i < pts.length; i += 20) {
        const p = pts[i];
        if (p.x < rx0 || p.x > rx1 || p.y < ry0 || p.y > ry1) continue;
        if (Math.abs(p.curv) < 0.25) {
          this._drawFloorChevron(rctx, p.x, p.y, p.tx, p.ty, theme.centerLine, 4.5);
        }
      }

      // Sector Checkpoint Timing Bars
      for (const cp of sp.checkpoints) {
        const p = cp.pt;
        if (p.x < rx0 || p.x > rx1 || p.y < ry0 || p.y > ry1) continue;
        rctx.save();
        rctx.strokeStyle = theme.cpCol; rctx.lineWidth = 10;
        rctx.beginPath();
        rctx.moveTo(p.x - p.nx * (hw + 8), p.y - p.ny * (hw + 8));
        rctx.lineTo(p.x + p.nx * (hw + 8), p.y + p.ny * (hw + 8));
        rctx.stroke();
        rctx.strokeStyle = "rgba(255, 255, 255, 0.80)"; rctx.lineWidth = 3;
        rctx.stroke();
        rctx.restore();
      }

      // Start & Finish Checkered Lines (strictly clipped inside tarmac!)
      if (this.startFinish) this._drawStartFinish(rctx, this.startFinish, "#10b981");
      if (this.finishLine) this._drawStartFinish(rctx, this.finishLine, "#f59e0b");

      // Composite clean clipped tarmac onto tile
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(roadCanvas, 0, 0);
      ctx.restore();

      // Outside Hairpin Chevron Warning Boards (skip on wall-less Endless Mode!)
      if (!sp.isEndless) {
        for (const ch of sp.chevrons) {
          if (ch.x < rx0 || ch.x > rx1 || ch.y < ry0 || ch.y > ry1) continue;
          const near = this.findClosestSplinePoint(ch.x, ch.y, -1);
          if (near.dist < hw + 14) continue;
          ctx.save();
          ctx.translate(ch.x, ch.y);
          ctx.rotate(ch.angle);
          ctx.fillStyle = theme.curbA;
          roundRectPath(ctx, -18, -8, 36, 16, 4);
          ctx.fill();
          ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.moveTo(-6, -4); ctx.lineTo(2, 0); ctx.lineTo(-6, 4);
          ctx.moveTo(4, -4); ctx.lineTo(12, 0); ctx.lineTo(4, 4);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    _drawGrid(ctx, r, step, col) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      const sx = Math.floor(r.x / step) * step;
      const sy = Math.floor(r.y / step) * step;
      for (let x = sx; x < r.x + r.w; x += step) { ctx.moveTo(x, r.y); ctx.lineTo(x, r.y + r.h); }
      for (let y = sy; y < r.y + r.h; y += step) { ctx.moveTo(r.x, y); ctx.lineTo(r.x + r.w, y); }
      ctx.stroke();
    }

    _drawFloorChevron(ctx, x, y, dx, dy, col, lw = 5) {
      const px = -dy, py = dx;
      ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(x - dx * 10 - px * 20, y - dy * 10 - py * 20);
      ctx.lineTo(x + dx * 18, y + dy * 18);
      ctx.lineTo(x - dx * 10 + px * 20, y - dy * 10 + py * 20);
      ctx.stroke();
    }

    _drawStartFinish(ctx, sf, accentCol = null) {
      const adx = sf.bx - sf.ax, ady = sf.by - sf.ay;
      const total = Math.hypot(adx, ady) || 1;
      const ux = adx / total, uy = ady / total;
      const sq = 22;
      const count = Math.ceil(total / sq);
      for (let row = 0; row < 2; row++) {
        for (let i = 0; i < count; i++) {
          const p0x = sf.ax + ux * (i * sq) + sf.dx * ((row - 1) * sq);
          const p0y = sf.ay + uy * (i * sq) + sf.dy * ((row - 1) * sq);
          const step = Math.min(sq, total - i * sq);
          ctx.fillStyle = (i + row) % 2 === 0 ? "#181d27" : "#faf7f0";
          ctx.beginPath();
          ctx.moveTo(p0x, p0y);
          ctx.lineTo(p0x + ux * step, p0y + uy * step);
          ctx.lineTo(p0x + ux * step + sf.dx * sq, p0y + uy * step + sf.dy * sq);
          ctx.lineTo(p0x + sf.dx * sq, p0y + sf.dy * sq);
          ctx.closePath();
          ctx.fill();
        }
      }
      if (accentCol) {
        ctx.strokeStyle = accentCol;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(sf.ax - sf.dx * (sq + 5), sf.ay - sf.dy * (sq + 5));
        ctx.lineTo(sf.bx - sf.dx * (sq + 5), sf.by - sf.dy * (sq + 5));
        ctx.stroke();
      }
    }
  }

  window.FF.OfficeMap = OfficeMap;
})();
