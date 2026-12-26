window.FF = window.FF || {};

/**
 * FF.State — 2D Office Chair Time Trials (Single Classic CO₂ Fire-Extinguisher Chair)
 * 4 Rich Architectural Themes + 8 Brand-New Non-Looping Point-to-Point Technical Stages (~3x Longer!)
 */
(function () {
  const SAVE_KEY = "foam_furious_2d_p2p_v6";
  const CUSTOM_KEY = "foam_furious_2d_custom_p2p_v6";
  const DEG = Math.PI / 180;

  const GameMode = {
    MENU: 0,
    TIME_TRIALS: 1,
    EDITOR: 3,
    ENDLESS: 4,
  };

  function createRNG(seed) {
    let a = (Number(seed) >>> 0) || 1337;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 4 Rich Architectural Office & Motorsport 2D Themes
  const THEMES = {
    executive: {
      id: "executive",
      name: "Executive Studio",
      backdrop: "#231e1b",
      backdropAlt: "#2b2420",
      gridCol: "rgba(244, 219, 178, 0.065)",
      wallOuter: "#1c1816",
      wallRail: "#493e36",
      curbA: "#e0533c",
      curbB: "#f6efe2",
      roadBase: "#323741",
      roadInner: "#2b3039",
      centerLine: "rgba(246, 239, 226, 0.22)",
      boostCol: "#10b981",
      icyCol: "#7dd3fc",
      carpetCol: "#7c3f4c",
      cpCol: "#38bdf8",
      uiBadge: "#e0533c",
    },
    blueprint: {
      id: "blueprint",
      name: "Blueprint Lab",
      backdrop: "#0d2240",
      backdropAlt: "#112b50",
      gridCol: "rgba(125, 211, 252, 0.11)",
      wallOuter: "#081427",
      wallRail: "#1e4b85",
      curbA: "#f59e0b",
      curbB: "#f8fafc",
      roadBase: "#1e3a5f",
      roadInner: "#18304f",
      centerLine: "rgba(186, 230, 253, 0.26)",
      boostCol: "#14b8a6",
      icyCol: "#bae6fd",
      carpetCol: "#4338ca",
      cpCol: "#fbbf24",
      uiBadge: "#38bdf8",
    },
    rooftop: {
      id: "rooftop",
      name: "Sunlit Rooftop",
      backdrop: "#cfd6df",
      backdropAlt: "#c3ccd8",
      gridCol: "rgba(30, 41, 59, 0.075)",
      wallOuter: "#1e293b",
      wallRail: "#475569",
      curbA: "#ef4444",
      curbB: "#ffffff",
      roadBase: "#334155",
      roadInner: "#2c384a",
      centerLine: "rgba(255, 255, 255, 0.24)",
      boostCol: "#059669",
      icyCol: "#93c5fd",
      carpetCol: "#9a4b3c",
      cpCol: "#f59e0b",
      uiBadge: "#ef4444",
    },
    midnight: {
      id: "midnight",
      name: "Midnight HQ",
      backdrop: "#0b0f19",
      backdropAlt: "#111827",
      gridCol: "rgba(167, 139, 250, 0.075)",
      wallOuter: "#050811",
      wallRail: "#334155",
      curbA: "#ec4899",
      curbB: "#e2e8f0",
      roadBase: "#1e2433",
      roadInner: "#171c28",
      centerLine: "rgba(56, 189, 248, 0.25)",
      boostCol: "#22d3ee",
      icyCol: "#a5f3fc",
      carpetCol: "#6d28d9",
      cpCol: "#34d399",
      uiBadge: "#ec4899",
    },
  };

  // Single Classic CO₂ Fire-Extinguisher Office Chair (Identical Physics to old/js-game!)
  const CHAIR_CONFIG = {
    id: "extinguisher",
    name: "Classic CO₂ Racer",
    color: "#2563eb",
    accent: "#60a5fa",
    controlsTip: "",
    physics: {
      thrust: 2350,
      maxSpeed: 1680,
      airBrake: 1.9,
      dragMult: 0.9,
      lateralGrip: 0.55,
      swivelMult: 0.85,
    },
  };

  const PHYSICS = { wall_bounce: 0.22, wall_friction: 0.46 };
  const CAMERA = { minZoom: 0.46, maxZoom: 0.96, lookAhead: 440 };

  // =========================================================================
  // EXPRESSIVE POINT-TO-POINT STAGE BUILDER (Pure Tarmac, Zero Speed/Slow Zones!)
  // Built for dynamic speed zoom-out: fast flat-out sweepers flow directly into
  // readable heavy-braking hairpins, chicanes, spoons, double-apexes & carousels!
  // =========================================================================
  class StageBuilder {
    constructor(startX = 0, startY = 0, startDeg = 0) {
      this.x = startX;
      this.y = startY;
      this.ang = startDeg * DEG;
      this.nodes = [{ x: Math.round(startX), y: Math.round(startY), feature: "normal" }];
    }

    _push(feature = "normal") {
      this.nodes.push({ x: Math.round(this.x), y: Math.round(this.y), feature });
    }

    straight(len, steps = 3) {
      const ds = len / steps;
      for (let i = 0; i < steps; i++) {
        this.x += Math.cos(this.ang) * ds;
        this.y += Math.sin(this.ang) * ds;
        this._push("normal");
      }
      return this;
    }

    arc(radius, deg, steps = 4) {
      const sign = deg >= 0 ? 1 : -1;
      const rad = Math.abs(deg) * DEG;
      const cx = this.x - Math.sin(this.ang) * radius * sign;
      const cy = this.y + Math.cos(this.ang) * radius * sign;
      const startA = Math.atan2(this.y - cy, this.x - cx);
      for (let i = 1; i <= steps; i++) {
        const a = startA + sign * rad * (i / steps);
        this.x = cx + Math.cos(a) * radius;
        this.y = cy + Math.sin(a) * radius;
        this._push("normal");
      }
      this.ang += sign * rad;
      return this;
    }

    // Fast sweeping flat-out kink (built for full zoom-out speed!)
    kink(radius, deg) {
      return this.arc(radius, deg, 3);
    }

    // Decreasing-radius technical spoon (fast entry -> tight late apex!)
    spoon(rStart, rEnd, deg, steps = 6) {
      const sign = deg >= 0 ? 1 : -1;
      const dAng = (Math.abs(deg) * DEG) / steps;
      for (let i = 1; i <= steps; i++) {
        const u = i / steps;
        const r = rStart + (rEnd - rStart) * u;
        const ds = r * dAng;
        this.ang += sign * dAng * 0.5;
        this.x += Math.cos(this.ang) * ds;
        this.y += Math.sin(this.ang) * ds;
        this.ang += sign * dAng * 0.5;
        this._push("normal");
      }
      return this;
    }

    // Double-apex corner (two tight bends linked by a short flat chord)
    doubleApex(r1, deg1, chord, r2, deg2) {
      this.arc(r1, deg1, 3);
      this.straight(chord, 1);
      this.arc(r2, deg2, 3);
      return this;
    }

    // Flowing S-Esses (sized for committed sideways chair drifts!)
    esses(radius, deg, firstRight = true) {
      const s = firstRight ? 1 : -1;
      this.arc(radius, s * deg, 4);
      this.arc(radius * 0.94, -s * deg, 4);
      return this;
    }

    // Wide sustained drift bowl / carousel
    carousel(radius, deg) {
      return this.arc(radius, deg, 7);
    }

    // Counter-thrust air-brake hairpin
    hairpin(radius, deg) {
      return this.arc(radius, deg, 6);
    }

    // Flowing drift chicane (wide enough to flick sideways cleanly!)
    chicane(firstRight = true, scale = 1.0) {
      const s = firstRight ? 1 : -1;
      this.arc(560 * scale, s * 64, 3);
      this.straight(360 * scale, 1);
      this.arc(560 * scale, -s * 64, 3);
      return this;
    }

    cp() {
      this.nodes[this.nodes.length - 1].feature = "checkpoint";
      return this;
    }

    build() {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const n of this.nodes) {
        if (n.x < minX) minX = n.x; if (n.x > maxX) maxX = n.x;
        if (n.y < minY) minY = n.y; if (n.y > maxY) maxY = n.y;
      }
      const ox = Math.round((minX + maxX) * 0.5);
      const oy = Math.round((minY + maxY) * 0.5);
      return this.nodes.map((n) => ({ x: n.x - ox, y: n.y - oy, feature: n.feature }));
    }
  }

  // =========================================================================
  // 8 ALL-NEW DRIFT-TUNED POINT-TO-POINT STAGES (Built for old/js-game Physics!)
  // Wide 372-428px drift ribbons, big carousels, pendulum esses & air-brake hairpins!
  // =========================================================================
  const BUILTIN_TRACKS = [
    // STAGE 1 (~41,000px, Club, Executive Studio)
    {
      id: "stage_01_drift_lobby",
      name: "01 Drift Lobby",
      tier: "Club",
      theme: "executive",
      closed: false,
      halfW: 214,
      subtitle: "Extra-wide sweepers, easy drifts & a big bowl finish.",
      nodes: new StageBuilder(0, 0, -10)
        .straight(3000, 4)
        .kink(2100, 42)
        .straight(1800, 2)
        .carousel(1320, 128).cp()
        .straight(2600, 3)
        .esses(1180, 62, false)
        .straight(2200, 3).cp()
        .spoon(1520, 820, -118, 6)
        .straight(2800, 3)
        .chicane(true, 1.15).cp()
        .straight(2200, 3)
        .hairpin(720, -148)
        .straight(2600, 3).cp()
        .esses(1120, 66, true)
        .straight(2000, 2)
        .carousel(1260, 136).cp()
        .straight(3400, 4)
        .build(),
    },

    // STAGE 2 (~44,000px, Club, Blueprint Lab)
    {
      id: "stage_02_airbrake_alley",
      name: "02 Air-Brake Alley",
      tier: "Club",
      theme: "blueprint",
      closed: false,
      halfW: 206,
      subtitle: "Fast chutes built for blue counter-thrust hairpins.",
      nodes: new StageBuilder(0, 0, -35)
        .straight(3400, 4)
        .hairpin(680, 152)
        .straight(2800, 3).cp()
        .hairpin(700, -146)
        .straight(2600, 3)
        .kink(2000, 46).cp()
        .straight(2400, 3)
        .spoon(1480, 740, 126, 6)
        .straight(2800, 3).cp()
        .chicane(false, 1.12)
        .straight(2500, 3)
        .hairpin(660, -156).cp()
        .straight(3000, 4)
        .esses(1080, 68, true)
        .straight(2400, 3).cp()
        .doubleApex(920, 64, 520, 760, 68)
        .straight(3800, 4)
        .build(),
    },

    // STAGE 3 (~46,000px, Technical, Sunlit Rooftop)
    {
      id: "stage_03_pendulum_pass",
      name: "03 Pendulum Pass",
      tier: "Technical",
      theme: "rooftop",
      closed: false,
      halfW: 198,
      subtitle: "Linked S-curves & wide drift spoons across the roof.",
      nodes: new StageBuilder(0, 0, -25)
        .straight(3100, 4)
        .esses(1060, 74, true)
        .straight(1900, 2)
        .spoon(1420, 700, 124, 6).cp()
        .straight(2700, 3)
        .esses(980, 78, false)
        .straight(2100, 3).cp()
        .chicane(true, 1.06)
        .carousel(1140, -138)
        .straight(2600, 3).cp()
        .doubleApex(880, 66, 480, 700, 70)
        .straight(2800, 3)
        .kink(1950, -48).cp()
        .hairpin(640, -144)
        .straight(2500, 3)
        .esses(960, 76, true).cp()
        .spoon(1380, 720, 118, 6)
        .straight(3600, 4)
        .build(),
    },

    // STAGE 4 (~48,000px, Technical, Midnight HQ)
    {
      id: "stage_04_carousel_heights",
      name: "04 Carousel Heights",
      tier: "Technical",
      theme: "midnight",
      closed: false,
      halfW: 196,
      subtitle: "Long sweeping midnight bowls & flowing slingshots.",
      nodes: new StageBuilder(0, 0, -20)
        .straight(3200, 4)
        .carousel(1240, 152)
        .straight(2600, 3).cp()
        .kink(2100, -44)
        .carousel(1160, -148)
        .straight(2700, 3).cp()
        .esses(1020, 72, true)
        .chicane(false, 1.04)
        .straight(2500, 3).cp()
        .doubleApex(920, 70, 520, 760, 72)
        .straight(2900, 3).cp()
        .hairpin(650, -148)
        .straight(2600, 3)
        .spoon(1460, 720, 126, 6).cp()
        .straight(2400, 3)
        .carousel(1120, -138)
        .straight(3900, 4)
        .build(),
    },

    // STAGE 5 (~50,000px, Master, Executive Studio)
    {
      id: "stage_05_switchback_tower",
      name: "05 Switchback Tower",
      tier: "Master",
      theme: "executive",
      closed: false,
      halfW: 190,
      subtitle: "Stacked high-speed switchbacks with wide drift lanes.",
      nodes: new StageBuilder(0, 0, -42)
        .straight(3400, 4)
        .hairpin(620, 162)
        .straight(2600, 3).cp()
        .hairpin(610, -158)
        .straight(2800, 3)
        .chicane(true, 1.0).cp()
        .straight(2300, 3)
        .spoon(1360, 640, 136, 6)
        .straight(2700, 3).cp()
        .esses(920, 80, false)
        .hairpin(600, -154)
        .straight(2900, 3).cp()
        .doubleApex(820, 68, 440, 650, 74)
        .straight(2600, 3).cp()
        .kink(1850, -50)
        .hairpin(620, -148)
        .straight(2600, 3)
        .esses(940, 76, true).cp()
        .straight(3900, 4)
        .build(),
    },

    // STAGE 6 (~52,000px, Master, Blueprint Lab)
    {
      id: "stage_06_slingshot_lab",
      name: "06 Slingshot Lab",
      tier: "Master",
      theme: "blueprint",
      closed: false,
      halfW: 188,
      subtitle: "Fast kinks into late-apex spoons & drift chicanes.",
      nodes: new StageBuilder(0, 0, 18)
        .straight(3500, 4)
        .kink(2000, -48)
        .chicane(true, 1.0)
        .straight(2400, 3).cp()
        .spoon(1400, 650, -134, 6)
        .straight(2900, 3)
        .carousel(1080, 146).cp()
        .straight(2600, 3)
        .esses(880, 82, false)
        .doubleApex(820, 68, 460, 660, 70).cp()
        .straight(3200, 4)
        .hairpin(610, -156)
        .straight(2600, 3).cp()
        .chicane(false, 0.98)
        .spoon(1340, 660, 132, 6)
        .straight(2700, 3).cp()
        .esses(900, 78, true)
        .hairpin(630, -146)
        .straight(4100, 4)
        .build(),
    },

    // STAGE 7 (~56,000px, Endurance, Midnight HQ)
    {
      id: "stage_07_midnight_driftway",
      name: "07 Midnight Driftway",
      tier: "Endurance",
      theme: "midnight",
      closed: false,
      halfW: 188,
      subtitle: "7-sector night stage blending bowls, esses & hairpins.",
      nodes: new StageBuilder(0, 0, -24)
        .straight(3600, 4)
        .kink(2100, 46)
        .carousel(1180, 142).cp()
        .straight(2900, 3)
        .chicane(false, 1.02)
        .esses(960, 76, true).cp()
        .straight(3100, 4)
        .hairpin(630, -152)
        .straight(2700, 3).cp()
        .doubleApex(860, 68, 480, 680, 70)
        .straight(2800, 3)
        .kink(1950, -48).cp()
        .spoon(1380, 660, -132, 6)
        .straight(2700, 3)
        .esses(920, 80, false).cp()
        .straight(2800, 3)
        .hairpin(620, 154)
        .chicane(true, 1.0)
        .straight(2800, 3).cp()
        .carousel(1160, -136)
        .straight(4200, 4)
        .build(),
    },

    // STAGE 8 (~58,000px, Endurance, Sunlit Rooftop)
    {
      id: "stage_08_grand_swivel_gp",
      name: "08 Grand Swivel GP",
      tier: "Endurance",
      theme: "rooftop",
      closed: false,
      halfW: 186,
      subtitle: "8-sector rooftop finale uniting every chair drift style.",
      nodes: new StageBuilder(0, 0, -30)
        .straight(3800, 4)
        .kink(2150, 44)
        .spoon(1420, 680, 118, 6).cp()
        .straight(3000, 3)
        .chicane(false, 1.02)
        .carousel(1180, -138).cp()
        .straight(3100, 4)
        .hairpin(640, 128)
        .esses(940, 76, true).cp()
        .straight(2800, 3)
        .doubleApex(860, -64, 460, 680, -64)
        .straight(3000, 3).cp()
        .kink(2000, 46)
        .hairpin(640, 116)
        .straight(2900, 3).cp()
        .esses(900, 78, false)
        .spoon(1360, 660, -124, 6)
        .straight(2900, 3).cp()
        .chicane(true, 1.0)
        .carousel(1160, 122)
        .straight(2800, 3).cp()
        .hairpin(650, -128)
        .straight(4400, 5)
        .build(),
    },
  ];

  function estimateTrackLength(nodes, closed = false) {
    if (!nodes || nodes.length < 2) return 4000;
    let len = 0;
    const n = nodes.length;
    const lim = closed ? n : n - 1;
    for (let i = 0; i < lim; i++) {
      const a = nodes[i], b = nodes[(i + 1) % n];
      len += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return len;
  }

  function estimateMedals(track) {
    const len = estimateTrackLength(track.nodes, !!track.closed);
    // Calibrated for old/js-game CO2 physics (maxSpeed 1680, thrust 2350, lateralGrip 0.55)
    const avgSpd = track.tier === "Endurance" ? 885 : track.tier === "Master" ? 865 : track.tier === "Technical" ? 915 : 960;
    const author = Math.max(8.0, Number((len / avgSpd).toFixed(1)));
    return {
      author,
      gold: Number((author * 1.14).toFixed(1)),
      silver: Number((author * 1.32).toFixed(1)),
      bronze: Number((author * 1.56).toFixed(1)),
    };
  }

  for (const tr of BUILTIN_TRACKS) tr.medals = estimateMedals(tr);

  const DEFAULT_GRAPHICS = {
    preset: "medium",
    render_res: 1,
    particles: 1,
    decals: 1,
    shadows: true,
    floor_detail: 1,
    minimap_enabled: true,
    show_fps: false,
  };

  function loadCustomTracks() {
    try {
      const raw = localStorage.getItem(CUSTOM_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter((t) => t && Array.isArray(t.nodes) && t.nodes.length >= 3) : [];
    } catch (_) { return []; }
  }

  function saveCustomTrack(def) {
    const list = loadCustomTracks();
    const clean = {
      id: def.id && String(def.id).startsWith("custom_") ? def.id : ("custom_" + Date.now()),
      name: String(def.name || "Custom Stage").trim().slice(0, 32) || "Custom Stage",
      tier: "Custom",
      theme: THEMES[def.theme] ? def.theme : "executive",
      closed: !!def.closed,
      halfW: Math.max(115, Math.min(230, Math.round(Number(def.halfW) || 156))),
      subtitle: def.subtitle || "Custom Point-to-Point Technical Stage",
      nodes: (def.nodes || []).map((n) => ({
        x: Math.round(Number(n.x) || 0),
        y: Math.round(Number(n.y) || 0),
        feature: n.feature === "checkpoint" ? "checkpoint" : "normal",
      })),
    };
    clean.medals = estimateMedals(clean);
    const idx = list.findIndex((x) => x.id === clean.id);
    if (idx >= 0) list[idx] = clean;
    else list.unshift(clean);
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(list)); } catch (_) {}
    return clean;
  }

  function deleteCustomTrack(id) {
    const list = loadCustomTracks().filter((x) => x.id !== id);
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(list)); } catch (_) {}
  }

  const state = {
    GameMode,
    THEMES,
    CHAIR_CONFIG,
    BUILTIN_TRACKS,
    PHYSICS,
    CAMERA,
    DEFAULT_GRAPHICS,
    StageBuilder,
    createRNG,

    currentMode: GameMode.MENU,
    selectedTrackId: BUILTIN_TRACKS[0].id,
    endlessTheme: "executive",
    mobileMode: "auto", // "auto" | "on" | "off"
    masterVolume: 0.85,
    muted: false,
    screenShakeEnabled: true,
    graphics: Object.assign({}, DEFAULT_GRAPHICS),

    records: {
      best_tt_times: {},
      best_tt_ghosts: {},
      hotseat_matches: 0,
      best_endless_dist: 0,
      best_endless_sectors: 0,
    },

    listeners: { graphics: [] },
    on(topic, fn) { if (this.listeners[topic]) this.listeners[topic].push(fn); },
    emit(topic, arg) { for (const fn of (this.listeners[topic] || [])) fn(arg); },

    getChairConfig() { return CHAIR_CONFIG; },
    getAllTracks() { return [...BUILTIN_TRACKS, ...loadCustomTracks()]; },
    getTrackById(id) { return this.getAllTracks().find((t) => t.id === id) || BUILTIN_TRACKS[0]; },
    getSelectedTrack() { return this.getTrackById(this.selectedTrackId); },
    setSelectedTrackId(id) { this.selectedTrackId = id; this.save(); },
    saveCustomTrack,
    deleteCustomTrack,
    estimateMedals,

    applyGraphicsPreset(preset) {
      if (preset === "low") {
        Object.assign(this.graphics, { preset: "low", render_res: 0, particles: 0, decals: 0, shadows: false, floor_detail: 0, minimap_enabled: true });
      } else if (preset === "medium") {
        Object.assign(this.graphics, { preset: "medium", render_res: 1, particles: 1, decals: 1, shadows: true, floor_detail: 1, minimap_enabled: true });
      } else if (preset === "high") {
        Object.assign(this.graphics, { preset: "high", render_res: 2, particles: 2, decals: 2, shadows: true, floor_detail: 1, minimap_enabled: true });
      }
      this.emit("graphics");
      this.save();
    },

    setGraphicsOption(key, val) {
      this.graphics[key] = val;
      if (key !== "preset" && key !== "show_fps") this.graphics.preset = "custom";
      this.emit("graphics");
      this.save();
    },

    getMedal(trackObj, timeSec) {
      const m = (trackObj && trackObj.medals) || estimateMedals(trackObj || BUILTIN_TRACKS[0]);
      if (!isFinite(timeSec) || timeSec <= 0 || timeSec >= 9999) return { id: "none", label: "NO MEDAL", color: "#8d99ae" };
      if (timeSec <= m.author) return { id: "author", label: "AUTHOR", color: "#34d399" };
      if (timeSec <= m.gold) return { id: "gold", label: "GOLD", color: "#f5c842" };
      if (timeSec <= m.silver) return { id: "silver", label: "SILVER", color: "#d4dce8" };
      if (timeSec <= m.bronze) return { id: "bronze", label: "BRONZE", color: "#e09158" };
      return { id: "none", label: "FINISHED", color: "#9aa5b8" };
    },

    recordTimeTrialLap(trackId, lapTime, ghostSamples) {
      const map = this.records.best_tt_times || (this.records.best_tt_times = {});
      const gmap = this.records.best_tt_ghosts || (this.records.best_tt_ghosts = {});
      const isNewPB = lapTime > 0 && lapTime < 9999 && (map[trackId] === undefined || lapTime < map[trackId]);
      if (isNewPB) {
        map[trackId] = lapTime;
        if (Array.isArray(ghostSamples) && ghostSamples.length > 4) {
          gmap[trackId] = ghostSamples.slice(0, 2400);
        }
        this.save();
      }
      return isNewPB;
    },

    recordHotSeatMatch() { this.records.hotseat_matches = (this.records.hotseat_matches || 0) + 1; this.save(); },

    recordEndlessRun(distMeters, sectors) {
      let improved = false;
      const dm = Math.max(0, Math.floor(Number(distMeters) || 0));
      const sc = Math.max(0, Math.floor(Number(sectors) || 0));
      if (dm > (this.records.best_endless_dist || 0)) {
        this.records.best_endless_dist = dm;
        improved = true;
      }
      if (sc > (this.records.best_endless_sectors || 0)) {
        this.records.best_endless_sectors = sc;
        improved = true;
      }
      if (improved) this.save();
      return improved;
    },

    formatTime(sec) {
      if (sec < 0 || sec >= 9999 || !isFinite(sec)) return "--:--.--";
      const mins = Math.floor(sec / 60);
      const secs = Math.floor(sec % 60);
      const hun = Math.floor((sec % 1) * 100);
      return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(hun).padStart(2, "0")}`;
    },

    save() {
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify({
          masterVolume: this.masterVolume,
          muted: this.muted,
          screenShakeEnabled: this.screenShakeEnabled,
          selectedTrackId: this.selectedTrackId,
          endlessTheme: this.endlessTheme,
          mobileMode: this.mobileMode,
          graphics: this.graphics,
          records: this.records,
        }));
      } catch (_) {}
    },

    load() {
      try {
        const d = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
        if (!d || typeof d !== "object") return;
        if (typeof d.masterVolume === "number") this.masterVolume = d.masterVolume;
        if (typeof d.muted === "boolean") this.muted = d.muted;
        if (typeof d.screenShakeEnabled === "boolean") this.screenShakeEnabled = d.screenShakeEnabled;
        if (typeof d.selectedTrackId === "string") this.selectedTrackId = d.selectedTrackId;
        if (typeof d.endlessTheme === "string" && THEMES[d.endlessTheme]) this.endlessTheme = d.endlessTheme;
        if (d.mobileMode === "auto" || d.mobileMode === "on" || d.mobileMode === "off") this.mobileMode = d.mobileMode;
        if (d.graphics && typeof d.graphics === "object") Object.assign(this.graphics, d.graphics);
        if (d.records && typeof d.records === "object") Object.assign(this.records, d.records);
      } catch (_) {}
    },
  };

  state.load();
  window.FF.State = state;
})();
