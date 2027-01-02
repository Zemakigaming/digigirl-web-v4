/* Digigirl render v14 (slot-staggered floating numbers, archetype highlight on prep cells). Was v13 (inspector card moved to the anchored DOM tooltip). Was v9 (status badges, prep effect pills, battle inspector). Was v6. Systems first: readable 2.5D board, back row behind the base, no overlapping text. */
(function (global) {
  const images = {};
  const C = global.DigiCombat;
  let cam = null;

  function loadUnits(units) {
    return Promise.all(units.map((u) => new Promise((resolve) => {
      const img = new Image();
      // v16: decode the (detailed) portraits up front, so the first frame that shows a unit does not stall on image decoding.
      img.onload = () => { images[u.id] = img; if (img.decode) img.decode().then(resolve, resolve); else resolve(); };
      img.onerror = () => resolve();
      img.src = "assets/units/" + u.id.toLowerCase().replace("-", "") + ".png";
    })));
  }

  // C4: the shop camera frames the 12 cells (+ heads above, HP / LV plates + row labels below) between the REAL top bar and dock rectangles.
  // game.js syncInsets() reports them (ResizeObserver on #hud and #shopPanel); the fallback covers headless/logic callers.
  let insets = { top: 0, bottom: 0 };
  function setInsets(i) { insets = { top: i.top || 0, bottom: i.bottom || 0 }; }
  const SHOP_BELOW = 96; // px under the lowest lane's feet: LV tag, HP/POW plate, relic tag, row label
  function camera(w, h, mode) {
    const shop = mode === "shop";
    const x0 = -0.8;
    const x1 = shop ? 6.8 : C.W + 0.8; // shop: 7.6 m window (base wall .. front column), the enemy half stays off-screen
    const L = 24;
    const R = w - 24;
    const ppm = (R - L) / (x1 - x0);
    if (!shop) {
      const unitH0 = Math.max(70, Math.min(h * 0.155, ppm * 1.55));
      if (mode === "title") return { mode, w, h, x0, x1, L, R, ppm, laneGap: Math.max(56, Math.min(125, h * 0.14)), cy: h * 0.5, unitH: unitH0 * 1.45 }; // title: bigger hero line-up
      // S2 (v17 final): battle arena uses the screen height (was ~36-44%): deeper lanes, centre kept so the base label panels stay under the top bar
      const laneGap = Math.max(56, Math.min(210, h * 0.19));
      const cy = Math.max(h * 0.5, 84 + 64 + unitH0 + laneGap);
      return { mode, w, h, x0, x1, L, R, ppm, laneGap, cy, unitH: unitH0 };
    }
    const top = (insets.top || h * 0.08) + 6, bottom = (insets.bottom || h * 0.72) - 6;
    const band = Math.max(200, bottom - top);
    // heads: 0.92 u above the top lane; lanes: 2 x laneGap (= 0.78 u); plates: SHOP_BELOW
    const unitH = Math.max(64, Math.min((band - SHOP_BELOW - 6) / (0.92 + 1.56), ppm * 1.3, h * 0.24));
    const laneGap = unitH * 0.78;
    const used = 0.92 * unitH + 2 * laneGap + SHOP_BELOW;
    const cy = top + Math.max(0, (band - used) / 2) + 0.92 * unitH + laneGap;
    return { mode, w, h, x0, x1, L, R, ppm, laneGap, cy, unitH, top, bottom };
  }
  function project(x, z) {
    const t = (x - cam.x0) / (cam.x1 - cam.x0);
    return {
      x: cam.L + t * (cam.R - cam.L) + z * 7,
      y: cam.cy + (z / 2.2) * cam.laneGap,
      s: 0.92 + (z / 2.2) * 0.08,
    };
  }

  // v17b: sky + floor are static for a given size / mode / arena / camera, so they are painted once into an
  // offscreen canvas and blitted each frame (same pixels; avoids re-rasterising gradients + textures every frame).
  let bgCache = null;
  function drawStaticBg(ctx, w, h, battle, theme, arena) {
    const key = [w, h, cam.mode, (arena && arena.id) || "bunkers", cam.laneGap, cam.cy, cam.unitH, cam.x0, cam.x1, cam.L, cam.R, cam.ppm, insets.top, insets.bottom].join("|");
    if (bgCache && (bgCache.g.isContextLost && bgCache.g.isContextLost())) bgCache = null; // v17.1: GPU backing lost -> repaint
    if (!bgCache || bgCache.key !== key) {
      const c = (bgCache && bgCache.c) || document.createElement("canvas");
      if (!c.__v171) { c.__v171 = 1; c.addEventListener("contextlost", () => { bgCache = null; cacheStats.lost++; }); }
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const g = c.getContext("2d");
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      drawSky(g, w, h, theme);
      drawFloor(g, battle, theme);
      bgCache = { key, c, g };
    }
    ctx.drawImage(bgCache.c, 0, 0);
  }
  function drawArena(ctx, w, h, battle, shopUnits, mode, extra) {
    cam = camera(w, h, mode);
    cacheHealth();
    const arena = battle ? battle.arena : extra && extra.arena;
    const theme = THEMES[(arena && arena.id) || "bunkers"] || THEMES.bunkers;
    drawStaticBg(ctx, w, h, battle, theme, arena);
    const spots = battle ? battle.spots : arena ? arena.spots : null;
    lastSpots = spots;
    drawSpots(ctx, spots);
    if (battle) drawGroundZones(ctx, battle);
    drawBase(ctx, 0, battle, extra);
    if (mode !== "shop") drawBase(ctx, 1, battle, extra);
    if (mode === "shop") drawCells(ctx, extra);
    const figures = [];
    if (battle) {
      battle.units.forEach((u) => { if (u.alive || !u.clone) figures.push({ kind: "unit", u }); });
      battle.mines.forEach((m) => figures.push({ kind: "mine", m }));
    } else if (shopUnits) {
      shopUnits.forEach((u) => figures.push({ kind: "shop", u }));
    }
    figures.sort((a, b) => figZ(a) - figZ(b));
    figures.forEach((f) => {
      if (f.kind === "unit") drawUnit(ctx, f.u);
      else if (f.kind === "shop") drawShopUnit(ctx, f.u, extra);
      else drawMine(ctx, f.m);
    });
    figures.forEach((f) => { if (f.kind === "shop") drawLevelTag(ctx, f.u); });
    if (battle) {
      drawAirZones(ctx, battle);
      battle.shots.forEach((s) => drawShot(ctx, s));
      battle.fx.forEach((f) => drawFx(ctx, f));
      drawBars(ctx, battle);
      drawStatusBadges(ctx, battle);
      drawFloats(ctx, battle);
      drawSpotLabels(ctx, battle.spots || lastSpots);
      if (extra && extra.inspectUid) drawInspector(ctx, battle, extra.inspectUid);
    }
    if (mode === "shop") {
      // v15: the shop camera crops the enemy half at x=10.2 (same window as v14); fade the right edge so cut arena props read as off-screen, not broken.
      const fw = Math.min(120, w * 0.08); const fg = ctx.createLinearGradient(w - fw, 0, w, 0);
      fg.addColorStop(0, "rgba(255,236,200,0)"); fg.addColorStop(1, "rgba(255,236,200,0.92)"); ctx.fillStyle = fg; ctx.fillRect(w - fw, 0, fw, h);
      drawShopLabels(ctx, extra);
      drawPrepPills(ctx, shopUnits);
    }
  }

  function figZ(f) {
    if (f.kind === "unit") return f.u.z * 10 + f.u.x * 0.01;
    if (f.kind === "shop") return f.u.z * 10;
    return f.m.z * 10 - 1;
  }

  // v17 Phase C: each arena has its own bright environment (sky, ground, edge props). Visual only; gameplay spots are unchanged.
  const THEMES = {
    bunkers: { sky: ["#7cc4f5", "#bfe4fb", "#e6f5ff"], sun: [0.86, 0.12], ground: ["#d9c49a", "#c9b184"], tile: "rgba(120, 90, 50, 0.10)", lane: "rgba(255, 255, 255, 0.16)", edge: "#8a6a3e", props: "bunkers" },
    flank:   { sky: ["#8fd3ff", "#c9ecff", "#eaf8ff"], sun: [0.12, 0.10], ground: ["#8fd06a", "#74b954"], tile: "rgba(40, 110, 40, 0.10)", lane: "rgba(255, 255, 255, 0.14)", edge: "#4f8a36", props: "flank" },
    repair:  { sky: ["#ffc98a", "#ffe1b8", "#fff1dc"], sun: [0.80, 0.16], ground: ["#b9c3cf", "#a3aebb"], tile: "rgba(60, 70, 90, 0.12)", lane: "rgba(255, 255, 255, 0.18)", edge: "#6c7888", props: "repair" },
    vent:    { sky: ["#ffb27a", "#ffd2a8", "#ffe9d2"], sun: [0.18, 0.14], ground: ["#c98a6a", "#b2745a"], tile: "rgba(90, 40, 20, 0.12)", lane: "rgba(255, 230, 200, 0.16)", edge: "#7a4430", props: "vent" },
    open:    { sky: ["#6fd0f0", "#b8ecf6", "#fdf3d0"], sun: [0.88, 0.10], ground: ["#f2dfa8", "#e6cf90"], tile: "rgba(170, 130, 60, 0.10)", lane: "rgba(255, 255, 255, 0.20)", edge: "#c9a85e", props: "open" },
  };
  function drawSky(ctx, w, h, th) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, th.sky[0]); g.addColorStop(0.55, th.sky[1]); g.addColorStop(1, th.sky[2]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // sun glow
    const sx = w * th.sun[0], sy = h * th.sun[1], sr = Math.max(w, h) * 0.22;
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
    sg.addColorStop(0, "rgba(255, 250, 220, 0.85)"); sg.addColorStop(0.25, "rgba(255, 245, 200, 0.35)"); sg.addColorStop(1, "rgba(255, 245, 200, 0)");
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    // soft clouds
    ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
    [[0.18, 0.09, 1], [0.46, 0.06, 0.8], [0.68, 0.11, 1.1], [0.34, 0.14, 0.6]].forEach(([cx, cy, k]) => {
      const x = w * cx, y = h * cy, r = h * 0.035 * k;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.arc(x + r * 1.1, y + r * 0.2, r * 0.8, 0, Math.PI * 2); ctx.arc(x - r * 1.1, y + r * 0.25, r * 0.7, 0, Math.PI * 2); ctx.fill();
    });
    drawBackdrop(ctx, w, h, th);
  }
  // distant scenery along the horizon, different per arena
  function drawBackdrop(ctx, w, h, th) {
    const hy = h * 0.2;
    if (th.props === "bunkers") { // city skyline
      ctx.fillStyle = "rgba(90, 130, 180, 0.35)";
      for (let i = 0; i < 22; i++) { const bw = w / 22, bh = h * (0.04 + ((i * 37) % 7) * 0.012); ctx.fillRect(i * bw + 3, hy - bh + h * 0.05, bw - 6, bh + h * 0.1); }
    } else if (th.props === "flank") { // rolling hills
      ctx.fillStyle = "rgba(70, 160, 90, 0.35)";
      ctx.beginPath(); ctx.moveTo(0, hy + h * 0.08);
      for (let x = 0; x <= w; x += 20) ctx.lineTo(x, hy + h * 0.05 - Math.sin(x / w * Math.PI * 3) * h * 0.05 - Math.sin(x / 90) * h * 0.012);
      ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
    } else if (th.props === "repair") { // factory sheds and chimneys
      ctx.fillStyle = "rgba(150, 110, 80, 0.32)";
      for (let i = 0; i < 8; i++) { const x = i * w / 8; ctx.fillRect(x + 10, hy - h * 0.02, w / 8 - 30, h * 0.14); ctx.fillRect(x + w / 16, hy - h * 0.09, 12, h * 0.1); }
    } else if (th.props === "vent") { // volcano cones
      ctx.fillStyle = "rgba(140, 70, 50, 0.35)";
      [[0.15, 0.16], [0.5, 0.2], [0.82, 0.14]].forEach(([cx, k]) => { ctx.beginPath(); ctx.moveTo(w * cx - w * k * 0.6, hy + h * 0.1); ctx.lineTo(w * cx, hy - h * k * 0.45); ctx.lineTo(w * cx + w * k * 0.6, hy + h * 0.1); ctx.closePath(); ctx.fill(); });
    } else { // sea horizon with sailboats
      ctx.fillStyle = "rgba(40, 150, 200, 0.28)"; ctx.fillRect(0, hy + h * 0.02, w, h * 0.08);
      ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
      [0.2, 0.55, 0.75].forEach((cx) => { const x = w * cx, y = hy + h * 0.06; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h * 0.05); ctx.lineTo(x + h * 0.035, y); ctx.closePath(); ctx.fill(); });
    }
  }

  function floorPoly(ctx, xa, xb, za, zb) {
    const a = project(xa, za), b = project(xb, za), c = project(xb, zb), d = project(xa, zb);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
    ctx.closePath();
  }

  function drawFloor(ctx, battle, th) {
    th = th || THEMES.bunkers;
    const zt = -3.4, zb = 3.4;
    // ground slab with a thick front lip (depth)
    const lip = Math.max(8, cam.laneGap * 0.12);
    floorPoly(ctx, cam.x0 + 0.2, cam.x1 - 0.2, zt, zb);
    ctx.save(); ctx.translate(0, lip);
    ctx.fillStyle = th.edge; ctx.fill();
    ctx.restore();
    floorPoly(ctx, cam.x0 + 0.2, cam.x1 - 0.2, zt, zb);
    const a0 = project(cam.x0, zt), a1 = project(cam.x1, zb);
    const fg = ctx.createLinearGradient(0, a0.y, 0, a1.y);
    fg.addColorStop(0, th.ground[0]); fg.addColorStop(1, th.ground[1]);
    ctx.fillStyle = fg; ctx.fill();
    ctx.save();
    floorPoly(ctx, cam.x0 + 0.2, cam.x1 - 0.2, zt, zb); ctx.clip();
    drawGroundTexture(ctx, th);
    ctx.restore();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
    ctx.lineWidth = 2.5;
    floorPoly(ctx, cam.x0 + 0.2, cam.x1 - 0.2, zt, zb); ctx.stroke();
    // lane strips
    C.LANE_Z.forEach((z) => {
      floorPoly(ctx, cam.x0 + 0.2, cam.x1 - 0.2, z - 0.85, z + 0.85);
      ctx.fillStyle = th.lane;
      ctx.fill();
    });
    // lane divider lines
    [-1.1, 1.1].forEach((z) => {
      const a = project(cam.x0 + 0.2, z), b = project(cam.x1 - 0.2, z);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.35)"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    });
    // back zones behind each base
    [0, 1].forEach((side) => {
      if (cam.mode === "shop" && side === 1) return;
      const xa = C.sideX(side, -0.4), xb = C.sideX(side, C.BASE_X - 0.45);
      floorPoly(ctx, Math.min(xa, xb), Math.max(xa, xb), zt + 0.1, zb - 0.1);
      ctx.fillStyle = side === 0 ? "rgba(40, 170, 255, 0.20)" : "rgba(255, 80, 130, 0.20)";
      ctx.fill();
    });
    // field midline
    if (cam.mode !== "shop") {
      const a = project(C.W / 2, zt), b = project(C.W / 2, zb);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
      ctx.setLineDash([8, 8]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.setLineDash([]);
    }
    drawEdgeProps(ctx, th);
  }
  function drawGroundTexture(ctx, th) {
    const zt = -3.4, zb = 3.4;
    ctx.strokeStyle = th.tile; ctx.lineWidth = 1.2;
    if (th.props === "flank") { // grass tufts
      ctx.fillStyle = th.tile;
      for (let x = cam.x0; x < cam.x1; x += 0.9) for (let z = zt + 0.3; z < zb; z += 0.7) {
        const p = project(x + ((Math.round(z * 10) % 2) ? 0.4 : 0), z);
        ctx.beginPath(); ctx.moveTo(p.x - 4, p.y); ctx.lineTo(p.x - 1, p.y - 7); ctx.lineTo(p.x + 1, p.y); ctx.lineTo(p.x + 3, p.y - 6); ctx.lineTo(p.x + 5, p.y); ctx.closePath(); ctx.fill();
      }
    } else if (th.props === "open") { // sand ripples
      for (let z = zt + 0.4; z < zb; z += 0.55) {
        ctx.beginPath();
        for (let x = cam.x0; x <= cam.x1; x += 0.4) { const p = project(x, z + Math.sin(x * 1.3) * 0.08); if (x === cam.x0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); }
        ctx.stroke();
      }
    } else { // paving tiles
      const step = th.props === "repair" ? 1.2 : 1.6;
      for (let x = Math.floor(cam.x0); x <= cam.x1; x += step) { const a = project(x, zt), b = project(x, zb); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      for (let z = zt + step * 0.6; z < zb; z += step * 0.6) { const a = project(cam.x0, z), b = project(cam.x1, z); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      if (th.props === "vent") { // glowing cracks
        ctx.strokeStyle = "rgba(255, 140, 60, 0.45)"; ctx.lineWidth = 2;
        [[2, -3, 3.2, -2.6], [14.5, 2.8, 16, 3.2], [5, 3.1, 6.4, 2.6], [12, -3.2, 13.4, -2.7]].forEach(([x1, z1, x2, z2]) => { const a = project(x1, z1), b = project((x1 + x2) / 2, (z1 + z2) / 2 + 0.15), c = project(x2, z2); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.stroke(); });
      }
    }
  }
  // decorative props sit on the outer strips of the floor (z beyond the lanes), never on unit cells
  function drawEdgeProps(ctx, th) {
    const xs = [];
    for (let x = cam.x0 + 1.2; x < cam.x1 - 0.6; x += 2.6) xs.push(x);
    xs.forEach((x, i) => {
      [ -3.05, 3.12 ].forEach((z, k) => {
        if (cam.mode === "shop" && x > 9.6) return;
        const p = project(x + k * 1.1, z);
        const sc = cam.ppm / 90;
        ctx.save(); ctx.translate(p.x, p.y); ctx.scale(sc, sc);
        ctx.fillStyle = "rgba(60, 40, 20, 0.18)"; ctx.beginPath(); ctx.ellipse(2, 2, 16, 5, 0, 0, Math.PI * 2); ctx.fill();
        const kind = th.props;
        if (kind === "flank") { // round trees
          ctx.fillStyle = "#8a5a32"; ctx.fillRect(-3, -18, 6, 18);
          ctx.fillStyle = (i + k) % 2 ? "#4fae4a" : "#3f9a45";
          ctx.beginPath(); ctx.arc(0, -28, 15, 0, Math.PI * 2); ctx.arc(-10, -20, 10, 0, Math.PI * 2); ctx.arc(10, -20, 10, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.25)"; ctx.beginPath(); ctx.arc(-5, -33, 5, 0, Math.PI * 2); ctx.fill();
        } else if (kind === "bunkers") { // striped barricades + lamps alternate
          if ((i + k) % 2 === 0) {
            ctx.fillStyle = "#f4f1ea"; ctx.fillRect(-18, -16, 36, 12); ctx.fillStyle = "#ff8a3d";
            for (let q = 0; q < 3; q++) ctx.fillRect(-16 + q * 12, -16, 6, 12);
            ctx.fillStyle = "#6b6b70"; ctx.fillRect(-16, -4, 4, 5); ctx.fillRect(12, -4, 4, 5);
          } else {
            ctx.fillStyle = "#5b6b80"; ctx.fillRect(-2, -40, 4, 40);
            ctx.fillStyle = "#ffe08a"; ctx.beginPath(); ctx.arc(0, -42, 6, 0, Math.PI * 2); ctx.fill();
          }
        } else if (kind === "repair") { // crates and pipes
          if ((i + k) % 2 === 0) {
            ctx.fillStyle = "#c98b4a"; ctx.fillRect(-14, -24, 26, 24); ctx.strokeStyle = "#8a5a2a"; ctx.lineWidth = 2; ctx.strokeRect(-14, -24, 26, 24);
            ctx.beginPath(); ctx.moveTo(-14, -24); ctx.lineTo(12, 0); ctx.moveTo(12, -24); ctx.lineTo(-14, 0); ctx.stroke();
          } else {
            ctx.fillStyle = "#8d99a8"; ctx.fillRect(-18, -12, 36, 10); ctx.fillStyle = "#b7c1cc"; ctx.fillRect(-18, -12, 36, 3);
            ctx.fillStyle = "#6f7b8a"; ctx.fillRect(-12, -2, 5, 3); ctx.fillRect(8, -2, 5, 3);
          }
        } else if (kind === "vent") { // rocks with ember glow
          ctx.fillStyle = "#6e4436"; ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(-10, -18); ctx.lineTo(2, -24); ctx.lineTo(14, -12); ctx.lineTo(16, 0); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "#8a5844"; ctx.beginPath(); ctx.moveTo(-10, -18); ctx.lineTo(2, -24); ctx.lineTo(4, -14); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "rgba(255, 150, 50, 0.8)"; ctx.beginPath(); ctx.ellipse(0, -2, 6, 2.5, 0, 0, Math.PI * 2); ctx.fill();
        } else { // beach umbrellas and palms alternate
          if ((i + k) % 2 === 0) {
            ctx.fillStyle = "#a0703a"; ctx.fillRect(-1.5, -34, 3, 34);
            ctx.fillStyle = (i % 4 < 2) ? "#ff6f61" : "#3fb6d8";
            ctx.beginPath(); ctx.arc(0, -32, 20, Math.PI, 0); ctx.closePath(); ctx.fill();
            ctx.fillStyle = "#fff6e0"; ctx.beginPath(); ctx.moveTo(-7, -32); ctx.arc(0, -32, 20, Math.PI * 1.15, Math.PI * 1.35); ctx.closePath(); ctx.fill();
          } else {
            ctx.strokeStyle = "#9a6a3a"; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(4, -20, -2, -36); ctx.stroke();
            ctx.fillStyle = "#3fae55";
            [[-18, -40], [14, -42], [-4, -50], [8, -30]].forEach(([ex, ey]) => { ctx.beginPath(); ctx.moveTo(-2, -36); ctx.quadraticCurveTo(ex / 2, ey - 6, ex, ey); ctx.quadraticCurveTo(ex / 2, ey + 6, -2, -36); ctx.fill(); });
          }
        }
        ctx.restore();
      });
    });
  }

  function garrisonPct(n) { return Math.round(100 * C.GARRISON * n); }

  function drawBase(ctx, side, battle, extra) {
    const bx = C.sideX(side, C.BASE_X);
    const color = side === 0 ? "#3ec6ff" : "#ff5d8f";
    const b = battle ? battle.bases[side] : null;
    const shk = battle && battle.baseShake ? battle.baseShake[side] : 0; // v17 Sledgia hammer impact: base shakes and flashes for 0.45 s
    if (shk > 0) { ctx.save(); ctx.translate(Math.sin(shk * 70) * 6 * Math.min(1, shk / 0.2), Math.cos(shk * 55) * 3); }
    const broken = b && b.hp <= 0;
    const top = project(bx, -3.2), bot = project(bx, 3.2);
    const half = 0.28 * cam.ppm;
    const wallH = cam.unitH * 0.55;
    // wall slab across all lanes
    ctx.beginPath();
    ctx.moveTo(top.x - half, top.y); ctx.lineTo(top.x + half, top.y);
    ctx.lineTo(bot.x + half, bot.y); ctx.lineTo(bot.x - half, bot.y);
    ctx.closePath();
    ctx.fillStyle = broken ? "#6b6b72" : side === 0 ? "#3b78b4" : "#b24468"; // C4: brighter base walls (palette), units and plates stay on top
    ctx.fill();
    ctx.strokeStyle = broken ? "#555" : "#ffffff";
    ctx.lineWidth = 3;
    ctx.stroke();
    // towers per lane
    C.LANE_Z.forEach((z, i) => {
      const p = project(bx, z);
      const th = broken ? wallH * 0.3 : wallH;
      ctx.fillStyle = broken ? "#8a8a92" : side === 0 ? "#5a9ad8" : "#d4668b";
      ctx.fillRect(p.x - half * 0.8, p.y - th, half * 1.6, th);
      ctx.fillStyle = broken ? "#666" : color;
      ctx.fillRect(p.x - half * 0.8, p.y - th, half * 1.6, 5);
      if (broken) {
        ctx.strokeStyle = "#999";
        ctx.beginPath();
        ctx.moveTo(p.x - half * 0.6, p.y - th); ctx.lineTo(p.x + half * 0.2, p.y - th * 0.4); ctx.lineTo(p.x - half * 0.1, p.y);
        ctx.stroke();
        ctx.fillStyle = "rgba(255, 120, 60, 0.5)";
        ctx.beginPath(); ctx.arc(p.x + (i - 1) * 4, p.y - th - 6, 7, 0, Math.PI * 2); ctx.fill();
      }
    });
    if (shk > 0) { // impact flash over the slab, then leave the shaken frame (the label panel below stays still so it remains readable)
      ctx.fillStyle = "rgba(255, 240, 200, " + Math.min(0.55, shk * 1.6).toFixed(2) + ")";
      ctx.beginPath(); ctx.moveTo(top.x - half, top.y); ctx.lineTo(top.x + half, top.y); ctx.lineTo(bot.x + half, bot.y); ctx.lineTo(bot.x - half, bot.y); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    if (cam.mode === "title") return; // C4: no HP plate behind the title menu
    // label block above the top lane
    const lab = project(bx, -2.2);
    const y = Math.max(78, lab.y - cam.unitH - 64);
    const name = side === 0 ? "ฐานคุณ" : "ฐาน" + ((extra && extra.enemyName) || "ศัตรู");
    ctx.font = "700 15px Kanit, sans-serif";
    const need = ctx.measureText(name + " แตกแล้ว").width + 24;
    const bw = Math.max(170, need);
    const x = clampX(lab.x, bw);
    baseLabelRects[side] = { x: x - bw / 2 - 3, y: y - 3, w: bw + 6, h: 52 }; // floats / status pills keep out of the base panels
    ctx.fillStyle = "rgba(255, 251, 243, 0.97)";
    ctx.beginPath(); ctx.roundRect(x - bw / 2, y, bw, 46, 12); ctx.fill();
    ctx.strokeStyle = broken ? "#E5484D" : side === 0 ? "#4A9BFF" : "#E5484D";
    ctx.lineWidth = 3; ctx.stroke();
    ctx.font = "600 13px Kanit, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#3a2a4d";
    let gar = 0;
    if (battle) gar = battle.units.filter((o) => o.alive && !o.clone && o.side === side && o.row === "back").length;
    else if (extra && extra.backCount !== undefined) gar = extra.backCount;
    if (broken) {
      ctx.fillStyle = "#ff6b7d";
      ctx.font = "700 15px Kanit, sans-serif";
      ctx.fillText(name + " แตกแล้ว", x, y + 20);
      ctx.font = "600 12px Kanit, sans-serif";
      ctx.fillStyle = "#ffb0b8";
      ctx.fillText("HP 0", x, y + 38);
      return;
    }
    const hp = b ? b.hp : extra && extra.baseHp;
    const max = b ? b.max : extra && extra.baseMax;
    ctx.fillText(name + " " + Math.round(hp || 0) + "/" + Math.round(max || 0), x, y + 16);
    const pct = max ? Math.max(0, hp / max) : 1;
    ctx.fillStyle = "#E9DFD0";
    ctx.beginPath(); ctx.roundRect(x - bw / 2 + 8, y + 22, bw - 16, 7, 3.5); ctx.fill();
    ctx.fillStyle = side === 0 ? "#4A9BFF" : "#E5484D";
    if (pct > 0) { ctx.beginPath(); ctx.roundRect(x - bw / 2 + 8, y + 22, Math.max(7, (bw - 16) * pct), 7, 3.5); ctx.fill(); }
    ctx.font = "600 11px Kanit, sans-serif";
    const parts = [];
    parts.push("กันดาเมจ -" + garrisonPct(gar) + "%");
    if (b && b.burn > 0) parts.push("ไหม้ " + Math.round(b.burn)); // v17: Burn is fractional (proportional decay), show whole stacks
    if (b && b.healed > 0) parts.push("ซ่อม +" + Math.round(b.healed));
    ctx.fillStyle = b && b.burn > 0 ? "#c2410c" : "#5d4a70";
    ctx.fillText(parts.join(" · "), x, y + 41);
  }
  const baseLabelRects = [];
  function clampX(x, bw) { return Math.max(bw / 2 + 6, Math.min(cam.w - bw / 2 - 6, x)); }

  // Sprites are pre-scaled once per (unit, height bucket) into small canvases: drawing the 640 px portraits straight every frame is the slowest part of a frame.
  // v17.1 (tablet fix): cached canvases live in GPU memory. On Android Chrome the GPU backing of a canvas can be dropped (tab in the background,
  // GPU memory pressure, GPU process restart); per the HTML "context lost" steps the canvas comes back BLANK and no code repainted it, so every
  // cached sprite drew as nothing while the per-frame drawing (shadows, LV / HP plates) still showed. Now: contextlost listener + isContextLost()
  // check per use, all caches dropped when the page is shown again, a 1-pixel self-test that rebuilds blanked caches, and the source image as fallback.
  const spriteCache = {};
  let spriteN = 0, healthI = 0, healthFrame = 0;
  const cacheStats = { built: 0, dropped: 0, lost: 0, blank: 0, fallback: 0 };
  function dropCaches(why) {
    for (const k in spriteCache) delete spriteCache[k];
    spriteN = 0; bgCache = null; cacheStats.dropped++; cacheStats.last = why;
  }
  // every 90 frames test ONE cached canvas (round robin) at a pixel that was opaque when it was built; a blank read means the backing was lost silently.
  function cacheHealth() {
    if (++healthFrame < 90) return;
    healthFrame = 0;
    try {
      if (bgCache && bgCache.c.width > 4 && bgCache.g.getImageData(bgCache.c.width >> 1, 2, 1, 1).data[3] < 200) { cacheStats.blank++; dropCaches("bg-blank"); return; }
      const keys = Object.keys(spriteCache);
      if (!keys.length) return;
      const e = spriteCache[keys[healthI++ % keys.length]];
      if (e.sx >= 0 && e.g.getImageData(e.sx, e.sy, 1, 1).data[3] < 100) { cacheStats.blank++; dropCaches("sprite-blank"); }
    } catch (err) { dropCaches("read-error"); }
  }
  if (global.addEventListener) {
    global.addEventListener("pageshow", () => dropCaches("pageshow"));
    if (global.document) global.document.addEventListener("visibilitychange", () => { if (global.document.visibilityState === "visible") dropCaches("visible"); });
  }
  // v16: which way each portrait looks in its source PNG (-1 = looks left). All new v16 art and front-facing art count as +1 (right).
  const NATIVE_FACE = { "DG-101": -1, "DG-102": -1, "DG-103": -1, "DG-104": -1, "DG-203": -1, "DG-204": -1, "DG-205": -1, "DG-207": -1, "DG-303": -1, "DG-306": -1, "DG-307": -1 };
  // Sprites are pre-scaled once per (unit, height bucket) into small canvases: drawing the 640 px portraits straight every frame is the slowest part of a frame.
  function sprite(id, tall) {
    const img = images[id];
    if (!img) return null;
    const hb = Math.max(16, Math.round(tall / 4) * 4);
    const key = id + "|" + hb;
    let e = spriteCache[key];
    if (e && e.g.isContextLost && e.g.isContextLost()) { delete spriteCache[key]; spriteN--; e = null; cacheStats.lost++; }
    if (!e) {
      if (spriteN >= 400) dropCaches("cap");
      const c = document.createElement("canvas");
      c.height = hb;
      c.width = Math.max(1, Math.round(hb * (img.width / img.height)));
      const g = c.getContext("2d");
      if (!g) { cacheStats.fallback++; return img; } // no 2D context available: draw the (decoded) source image directly
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = "high";
      g.drawImage(img, 0, 0, c.width, c.height);
      let sx = -1;
      const sy = Math.floor(hb * 0.55);
      try { const row = g.getImageData(0, sy, c.width, 1).data; for (let i = Math.floor(c.width * 0.3); i < c.width; i++) if (row[i * 4 + 3] > 220) { sx = i; break; } } catch (err) { sx = -1; }
      c.addEventListener("contextlost", () => { if (spriteCache[key] && spriteCache[key].c === c) { delete spriteCache[key]; spriteN--; } cacheStats.lost++; });
      e = { c, g, sx, sy };
      spriteCache[key] = e; spriteN++; cacheStats.built++;
    }
    return e.c;
  }

  const SIEGE_SWING_T = 0.55; // = combat.js SIEGE_SWING
  function drawUnit(ctx, u) {
    const home = !u.alive && !u.clone;
    const px = home ? u.homeX : u.x;
    const pz = home ? u.homeZ : u.z;
    const p = project(px, pz);
    const tall = cam.unitH * (u.row === "back" ? 0.86 : 1) * p.s * (u.clone ? 0.75 : 1);
    const spr = sprite(u.id, tall);
    const wide = spr ? spr.width * (tall / spr.height) : tall * 0.45;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = "rgba(50, 35, 20, 0.28)"; // v17 Phase C: soft ground shadow so units pop on the bright floor
    ctx.beginPath();
    ctx.ellipse(3, 5, Math.max(16, wide * 0.42), 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = u.side === 0 ? "rgba(30, 150, 235, 0.55)" : "rgba(235, 60, 115, 0.55)";
    ctx.beginPath();
    ctx.ellipse(0, 4, Math.max(14, wide * 0.36), 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = u.side === 0 ? "rgba(255, 255, 255, 0.8)" : "rgba(255, 255, 255, 0.8)";
    ctx.lineWidth = 1.5; ctx.stroke();
    if (!u.alive) ctx.globalAlpha = 0.28;
    else if (u.clone) ctx.globalAlpha = 0.7;
    if (u.shield > 0 || u.shield2 > 0) {
      ctx.strokeStyle = "rgba(150, 220, 255, 0.85)";
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(0, -tall * 0.5, wide * 0.55, tall * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (spr) {
      // v16: face the way the unit walks / aims. faceVis is +1 right, -1 left (combat.js tickFacing); NATIVE_FACE says which way the art itself looks.
      let fx = (u.faceVis != null ? u.faceVis : (u.facing != null ? u.facing : (u.side === 1 ? -1 : 1))) * (NATIVE_FACE[u.id] || 1);
      fx = (fx < 0 ? -1 : 1) * Math.max(0.18, Math.abs(fx));
      ctx.scale(fx, 1);
      if (u.siege && u.alive) { // v17 Sledgia: plodding walk bob, hammer wind-up (lean back) and strike (lean forward) around her feet
        const sw = u.swing > 0 ? SIEGE_SWING_T - u.swing : -1;
        if (sw < 0) ctx.translate(0, -Math.abs(Math.sin(u.x * 3.2)) * tall * 0.025);
        else if (sw < 0.4) ctx.rotate(-0.42 * Math.sin((sw / 0.4) * Math.PI / 2));
        else ctx.rotate(-0.42 + 0.95 * Math.min(1, (sw - 0.4) / 0.08));
      }
      ctx.drawImage(spr, -wide / 2, -tall, wide, tall);
      if (u.hitFlash > 0) {
        // hit flash: draw the sprite again additively (cheaper than ctx.filter)
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.45;
        ctx.drawImage(spr, -wide / 2, -tall, wide, tall);
      }
    }
    ctx.restore();
  }

  function drawShopUnit(ctx, u, extra) {
    drawUnit(ctx, { id: u.id, x: u.x, z: u.z, homeX: u.x, homeZ: u.z, row: u.row, side: 0, alive: true, hitFlash: 0, burn: 0, poison: 0, shield: 0 });
  }
  // level tag under the feet, drawn after every unit so no sprite covers it. A relic tag sits right under it.
  function drawLevelTag(ctx, u) {
    const p = project(u.x, u.z);
    const label = "LV" + u.level + (u.lvBonus > 0.004 ? "+" + (Math.round(u.lvBonus * 100) / 100) : ""); // v17: LV5, LV1+0.8 (DG-101 / 201 / 202 have no level cap)
    ctx.font = "700 12px Kanit, sans-serif";
    ctx.textAlign = "center";
    const lv4 = u.level >= 4;
    if (lv4) {
      // LV4 badge: gold plate with a star, clearly different from LV1-3
      const g = ctx.createLinearGradient(p.x - 24, 0, p.x + 24, 0);
      g.addColorStop(0, "#ffb300"); g.addColorStop(0.5, "#fff0a0"); g.addColorStop(1, "#ffb300");
      ctx.fillStyle = g; ctx.fillRect(p.x - 24, p.y + 8, 48, 16);
      ctx.strokeStyle = "#fff6c8"; ctx.lineWidth = 1.5; ctx.strokeRect(p.x - 24, p.y + 8, 48, 16);
      ctx.fillStyle = "#2a1800"; ctx.fillText("★ " + label, p.x, p.y + 21);
    } else {
      const lw = Math.max(38, ctx.measureText(label).width + 14);
      ctx.fillStyle = u.selected ? "#FFC53D" : "rgba(43, 33, 64, 0.94)";
      ctx.beginPath(); ctx.roundRect(p.x - lw / 2, p.y + 8, lw, 17, 8); ctx.fill();
      ctx.fillStyle = u.selected ? "#2B2140" : "#FFFFFF";
      ctx.fillText(label, p.x, p.y + 21);
    }
    // v12: prep board shows each unit's effective HP and POW under the LV tag.
    if (u.statHp !== undefined) {
      ctx.font = "700 11px Kanit, sans-serif";
      // v17: 12 units -> neighbouring columns are ~1.1 m apart; if the HP / POW line is wider than that gap (small screens) drop the "HP " word, then shrink the font
      const gapPx = Math.max(56, (cam ? cam.ppm : 100) * 1.1 - 3);
      let a = "HP " + u.statHp, b = " ⚔" + u.statPow;
      let wa = ctx.measureText(a).width, wb = ctx.measureText(b).width, w = wa + wb + 10;
      if (w > gapPx) { a = String(u.statHp); wa = ctx.measureText(a).width; wb = ctx.measureText(b).width; w = wa + wb + 10; }
      if (w > gapPx) { ctx.font = "700 10px Kanit, sans-serif"; wa = ctx.measureText(a).width; wb = ctx.measureText(b).width; w = wa + wb + 8; }
      ctx.fillStyle = "rgba(255, 251, 243, 0.97)";
      ctx.beginPath(); ctx.roundRect(p.x - w / 2, p.y + 27, w, 16, 7); ctx.fill();
      ctx.strokeStyle = "rgba(217, 154, 78, 0.9)"; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.textAlign = "left";
      ctx.fillStyle = "#1C7A42"; ctx.fillText(a, p.x - w / 2 + 5, p.y + 39);
      ctx.fillStyle = "#A8500A"; ctx.fillText(b, p.x - w / 2 + 5 + wa, p.y + 39);
      ctx.textAlign = "center";
    }
    if (u.relicName) {
      ctx.font = "600 10px Kanit, sans-serif";
      let name = u.relicName;
      while (name.length > 3 && ctx.measureText(name).width > 84) name = name.slice(0, -1);
      const tw = ctx.measureText(name).width + 20;
      // relic name sits under the HP / POW line (which occupies p.y+25..40) so the two never overlap
      const ry = u.statHp !== undefined ? 45 : 28;
      ctx.fillStyle = "rgba(44, 30, 6, 0.94)";
      ctx.fillRect(p.x - tw / 2, p.y + ry, tw, 14);
      ctx.strokeStyle = "#ffd98a";
      ctx.lineWidth = 1;
      ctx.strokeRect(p.x - tw / 2 + 0.5, p.y + ry + 0.5, tw - 1, 13);
      diamond(ctx, p.x - tw / 2 + 8, p.y + ry + 7, 4, "#ffd98a");
      ctx.fillStyle = "#ffe9b8";
      ctx.fillText(name, p.x + 6, p.y + ry + 11);
    }
  }
  function diamond(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.fill();
  }

  function drawMine(ctx, m) {
    const p = project(m.x, m.z);
    if (m.trail) {
      ctx.fillStyle = "rgba(255, 140, 60, 0.45)";
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 22, 8, 0, 0, Math.PI * 2); ctx.fill();
      return;
    }
    if (m.popup) {
      const k = Math.max(0, m.t / m.delay);
      ctx.strokeStyle = "rgba(255, 224, 138, 0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, m.r * cam.ppm * 0.5, m.r * cam.ppm * 0.18, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "rgba(255, 224, 138, " + (0.15 + 0.35 * (1 - k)) + ")";
      ctx.fill();
      return;
    }
    ctx.fillStyle = "#f0c14a";
    ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#6a4a00"; ctx.stroke();
  }

  function drawShot(ctx, s) {
    const a = project(s.x, s.z), b = project(s.tx, s.tz);
    const t = Math.min(1, s.t / s.life);
    const lift = cam.unitH * 0.45;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y - lift + (b.y - a.y) * t;
    ctx.strokeStyle = s.dtype === "fire" ? "#ff9a3c" : s.dtype === "poison" ? "#8dff62" : s.dtype === "explosion" ? "#ffe08a" : "#e8f6ff";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(a.x, a.y - lift); ctx.lineTo(x, y); ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
  }

  function drawFx(ctx, f) {
    const p = project(f.x, f.z);
    const k = f.t / f.life;
    if (f.kind === "rail") {
      // v9 DG-601 rail beam: bright line from the shooter down her lane to the enemy base.
      const ex = f.side === 0 ? C.W - C.BASE_X : C.BASE_X;
      const a = project(f.x, f.z), b = project(ex, f.z);
      const lift = cam.unitH * 0.45;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.strokeStyle = "rgba(255, 209, 102, 0.35)"; ctx.lineWidth = 14;
      ctx.beginPath(); ctx.moveTo(a.x, a.y - lift); ctx.lineTo(b.x, b.y - lift); ctx.stroke();
      ctx.strokeStyle = "#fff6d6"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(a.x, a.y - lift); ctx.lineTo(b.x, b.y - lift); ctx.stroke();
      ctx.restore();
      return;
    }
    if (f.kind === "snipe") {
      // v10 DG-304 Longshot: sniper beam from the shooter straight to the enemy back-row target + impact ring.
      const a = project(f.x, f.z), b = project(f.tx, f.tz);
      const lift = cam.unitH * 0.45;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.strokeStyle = "rgba(255, 120, 60, 0.4)"; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(a.x, a.y - lift); ctx.lineTo(b.x, b.y - lift); ctx.stroke();
      ctx.strokeStyle = "#fff1c2"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(a.x, a.y - lift); ctx.lineTo(b.x, b.y - lift); ctx.stroke();
      ctx.strokeStyle = "#ffb347"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(b.x, b.y - lift * 0.6, 8 + 26 * k, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      return;
    }
    if (f.kind === "shock") {
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.strokeStyle = "#ffe08a"; ctx.lineWidth = 4;
      for (let i = 0; i < 3; i++) {
        const off = (k * 60 + i * 16) * (f.dir || 1);
        ctx.beginPath(); ctx.arc(p.x + off, p.y - 18, 16 + i * 4, -1.1, 1.1, (f.dir || 1) < 0);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    if (f.kind === "fuelpop") {
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.fillStyle = "rgba(255, 140, 40, " + (0.55 * (1 - k)) + ")";
      ctx.beginPath(); ctx.arc(p.x, p.y - cam.unitH * 0.4, 10 + k * 34, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#ffd166"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y - cam.unitH * 0.4, 12 + k * 40, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      return;
    }
    ctx.strokeStyle = f.kind === "fire" ? "#ff9a3c" : f.kind === "poison" ? "#8dff62" : f.kind === "heal" ? "#7dffc2" : f.kind === "death" ? "#ff6b7d" : "#ffe08a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y - 10, 12 + k * 40, 5 + k * 14, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // HP bars sit under each unit's feet. Text is drawn only where it cannot overlap other text.
  // v12: screen rects of HP bars, CD bars and HP/POW labels, so floating numbers never cover them.
  const barLabelRects = [];
  function drawBars(ctx, battle) {
    const texts = [];
    barLabelRects.length = 0;
    const bars = [];
    battle.units.forEach((u) => {
      if (u.clone && !u.alive) return;
      const home = !u.alive;
      const p = project(home ? u.homeX : u.x, home ? u.homeZ : u.z);
      bars.push({ u, x: p.x, y: p.y + 9 });
    });
    bars.sort((a, b) => a.y - b.y || a.x - b.x);
    ctx.font = "600 11px Kanit, sans-serif";
    ctx.textAlign = "center";
    bars.forEach((bar) => {
      const u = bar.u;
      const bw = Math.max(40, Math.min(64, cam.ppm * 0.8));
      const pct = u.alive ? Math.max(0, u.hp / u.maxHp) : 0;
      ctx.fillStyle = "rgba(8, 12, 20, 0.9)";
      ctx.fillRect(bar.x - bw / 2, bar.y, bw, 7);
      barLabelRects.push({ x: bar.x - bw / 2 - 1, y: bar.y - 5, w: bw + 2, h: 18 });
      ctx.fillStyle = u.side === 0 ? "#3ec6ff" : "#ff5d8f";
      ctx.fillRect(bar.x - bw / 2, bar.y, bw * pct, 7);
      if (u.alive && u.shield > 0) {
        ctx.fillStyle = "#cfefff";
        ctx.fillRect(bar.x - bw / 2, bar.y, bw * Math.min(1, u.shield / u.maxHp), 3);
      }
      // v12 skill CD bar (CD ท่า) directly under the HP bar: fills 0 -> 100% as skillCd counts down to 0.
      const cy = bar.y + 8;
      if (u.alive && !u.drone && !u.pilot && u.cd > 0 && u.skillCd < 900) {
        const charge = Math.max(0, Math.min(1, 1 - u.skillCd / u.cd));
        const ready = charge >= 0.95;
        const pulse = ready ? 0.65 + 0.35 * Math.sin(performance.now() / 90) : 1;
        ctx.fillStyle = "rgba(8, 12, 20, 0.9)";
        ctx.fillRect(bar.x - bw / 2, cy, bw, 4);
        ctx.globalAlpha = pulse;
        ctx.fillStyle = ready ? "#fbbf24" : "#38bdf8";
        ctx.fillRect(bar.x - bw / 2, cy, bw * charge, 4);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "rgba(200, 230, 255, 0.55)"; ctx.lineWidth = 1;
        ctx.strokeRect(bar.x - bw / 2 - 0.5, cy - 0.5, bw + 1, 5);
      }
      if (u.alive && u.castFlash > 0) {
        const k = 1 - u.castFlash / 0.35;
        ctx.strokeStyle = "rgba(251, 191, 36, " + (1 - k).toFixed(2) + ")"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(bar.x, bar.y - 26, 14 + k * 26, 0, Math.PI * 2); ctx.stroke();
      }
      let sx = bar.x - bw / 2;
      // status pips sit above the HP bar so they never cover the HP / POW line under the CD bar
      if (u.alive && u.burn > 0) { ctx.fillStyle = "#ff8a3c"; ctx.fillRect(sx, bar.y - 4, Math.min(bw / 2, 4 + u.burn), 3); sx += bw / 2; }
      if (u.alive && u.poison > 0) { ctx.fillStyle = "#7dff62"; ctx.fillRect(sx, bar.y - 4, Math.min(bw / 2, u.poison * 4), 3); }
      drawLifeTags(ctx, u, bar, bw);
      // v12: every living unit shows live HP and live effective POW (buffs, front-row bonus, relics) under the HP + CD bars.
      const label = u.alive ? "HP " + Math.round(u.hp) : "CD เกิด " + Math.max(1, Math.ceil(u.respawn)) + "วิ";
      const powTxt = u.alive && C.powOf ? "⚔" + Math.round(C.powOf(u)) : "";
      ctx.font = "700 11px Kanit, sans-serif";
      const hpW = ctx.measureText(label).width, pwW = powTxt ? ctx.measureText(powTxt).width + 5 : 0;
      const tw = hpW + pwW + 8;
      // every living unit keeps its HP and POW visible: if the line would overlap a neighbor, step it down instead of hiding it
      let rect = { x: bar.x - tw / 2, y: bar.y + 14, w: tw, h: 13 };
      for (let k = 0; k < 6 && texts.some((r) => overlap(r, rect)); k++) rect = { x: rect.x, y: rect.y + 13, w: rect.w, h: rect.h };
      {
        texts.push(rect);
        barLabelRects.push({ x: rect.x - 1, y: rect.y - 1, w: rect.w + 2, h: rect.h + 2 });
        const ty = rect.y + 10;
        ctx.fillStyle = "rgba(8, 12, 20, 0.8)";
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        if (powTxt) {
          const x0 = bar.x - (hpW + pwW) / 2;
          ctx.textAlign = "left";
          ctx.fillStyle = "#6ee7a0";
          ctx.fillText(label, x0, ty);
          ctx.fillStyle = "#ffb347";
          ctx.fillText(powTxt, x0 + hpW + 5, ty);
          ctx.textAlign = "center";
        } else {
          ctx.fillStyle = "#9ad8ff";
          ctx.fillText(label, bar.x, ty);
        }
      }
    });
  }
  // v17 B2 in-battle indicators (one small row above the HP bar): gold star = first life still running, "-29%" = first-life decay after respawns,
  // pips + bonus text = respawn-growing units (one pip per respawn), LV5+ = unit with no level cap, "ปิดความสามารถ" = DG-603 jam, "ค้อน" = Sledgia.
  function drawLifeTags(ctx, u, bar, bw) {
    if (u.clone || u.drone) return;
    const items = []; // {t, bg, fg}
    const FL = C.FIRST_LIFE && C.FIRST_LIFE[u.id], RG = C.RESPAWN_GROW && C.RESPAWN_GROW[u.id];
    const li = Math.max(1, Math.min(4, u.level || 1)) - 1;
    if (FL) {
      if (u.firstLife) items.push({ t: "★ ชีวิตแรก", bg: "#ffcc33", fg: "#2a1800" });
      else if (u.respN > 0) items.push({ t: "-" + Math.round((1 - u.hpScale) * 100) + "%", bg: "#5a4a78", fg: "#f1e8ff" });
      else items.push({ t: "☆", bg: "#4a4f5a", fg: "#cfd6e2" });
    }
    if (RG && u.respN > 0) {
      const n = u.respN;
      const txt = RG.fr ? "FR+" + Math.round(RG.fr[li] * n * 100) + "%" : RG.haste ? "CD+" + Math.round(RG.haste[li] * n * 100) + "%" : "รับ-" + Math.round(u.respDR * 100) + "%";
      items.push({ t: "●".repeat(Math.min(n, 4)) + (n > 4 ? "+" : "") + " " + txt, bg: RG.fr ? "#c9731f" : RG.haste ? "#1f7f9c" : "#2f6fb3", fg: "#fff" });
    }
    if (u.traitOffT > 0 && u.battleRef && u.traitOffT > u.battleRef.time) items.push({ t: "ถูกรบกวน", bg: "#7a2f9c", fg: "#fff" });
    if (u.siege && u.alive) items.push({ t: "ค้อน", bg: "#d9691c", fg: "#fff" });
    if (u.repMeter + u.repBattle > 0.001 && !u.clone) items.push({ t: "ซ้ำ " + Math.round((u.repMeter + u.repBattle) * 100) + "%", bg: "#8b3aa8", fg: "#fff" });
    if ((u.effLv || 0) >= 4.5 || u.level >= 5) items.push({ t: "LV" + (u.level >= 5 ? u.level : Math.round(u.effLv)), bg: "#ffb300", fg: "#2a1800" });
    if (!items.length) return;
    ctx.font = "700 9px Kanit, sans-serif";
    ctx.textAlign = "left";
    let tot = -2;
    items.forEach((it) => { it.w = Math.ceil(ctx.measureText(it.t).width) + 6; tot += it.w + 2; });
    let x = bar.x - tot / 2;
    const y = bar.y - 16;
    barLabelRects.push({ x: x - 1, y: y - 1, w: tot + 2, h: 12 });
    items.forEach((it) => {
      ctx.fillStyle = it.bg; ctx.fillRect(x, y, it.w, 11);
      ctx.fillStyle = it.fg; ctx.fillText(it.t, x + 3, y + 9);
      x += it.w + 2;
    });
    ctx.textAlign = "center";
  }
  function overlap(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }

  // Floating numbers (v14): every float gets a persistent SLOT inside its unit's group (0 centre, 1 left, 2 right, 3 centre-up, ...) so numbers that
  // appear together sit side by side instead of stacking; then any float that would still touch a bar / badge / another float is lifted.
  const SLOT_DX = [0, -34, 34, 0, -34, 34, -68, 68];
  const SLOT_DY = [0, -10, -10, -22, -32, -32, -20, -20];
  const floatRects = [];
  function drawFloats(ctx, battle) {
    const placed = [];
    floatRects.length = 0;
    ctx.font = "700 16px Kanit, sans-serif";
    ctx.textAlign = "center";
    const groups = {};
    battle.floats.forEach((f) => { const k = Math.round(f.x * 1.5) + "," + Math.round(f.z * 1.5); (groups[k] = groups[k] || []).push(f); });
    Object.keys(groups).forEach((k) => {
      const list = groups[k];
      const used = {};
      list.forEach((f) => { if (f.slot !== undefined) used[f.slot] = true; });
      list.forEach((f) => { if (f.slot === undefined) { let n = 0; while (used[n]) n++; f.slot = n; used[n] = true; } });
    });
    for (let i = battle.floats.length - 1; i >= 0; i--) {
      const f = battle.floats[i];
      const p = project(f.x, f.z);
      const sl = f.slot % SLOT_DX.length;
      const y = p.y - cam.unitH * 0.75 + f.y + SLOT_DY[sl] - Math.floor(f.slot / SLOT_DX.length) * 26;
      const px = p.x + SLOT_DX[sl];
      const w = ctx.measureText(f.text).width + 6;
      let rect = { x: px - w / 2, y: y - 15, w, h: 19 };
      let fy = y;
      const blocked = (r) => placed.some((q) => overlap(q, r)) || barLabelRects.some((q) => overlap(q, r)) || badgeRects.some((q) => overlap(q, r));
      for (let k = 0; k < 10 && blocked(rect); k++) {
        const dy = baseLabelRects.some((q) => q && overlap(q, rect)) ? 12 : -10; // inside a base panel: move down out of it, otherwise lift
        fy += dy; rect = { x: rect.x, y: rect.y + dy, w, h: 19 };
      }
      if (blocked(rect)) continue;
      placed.push(rect);
      floatRects.push(rect);
      ctx.globalAlpha = Math.max(0, 1 - f.t / 0.8);
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillText(f.text, px + 1, fy + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, px, fy);
      ctx.globalAlpha = 1;
    }
  }

  // Shop cells: 6 front cells (2 columns x 3 lanes) and 6 back cells behind the base. Max 12 units in total (C.MAX_UNITS).
  function cellPos(i) {
    const row = i < 6 ? "front" : "back";
    const col = Math.floor((i % 6) / 3);
    const lane = i % 3;
    const pos = C.slotPos(0, row, col, lane);
    return { row, col, lane, x: pos.x, z: pos.z };
  }
  function cellRects(w, h) {
    cam = camera(w, h, "shop");
    const out = [];
    for (let i = 0; i < 12; i++) {
      const c = cellPos(i);
      const p = project(c.x, c.z);
      const cw = Math.min(cam.ppm * 0.9, cam.unitH * 0.95);
      const ch = cam.laneGap * 0.92;
      out.push({ index: i, row: c.row, x: p.x - cw / 2, y: p.y - ch * 0.62, w: cw, h: ch });
    }
    return out;
  }
  function drawCells(ctx, extra) {
    const full = extra && extra.count >= C.MAX_UNITS;
    cellRects(cam.w, cam.h).forEach((r) => {
      const occupied = extra && extra.occupied && extra.occupied[r.index];
      const hot = extra && extra.hover === r.index;
      ctx.fillStyle = r.row === "front" ? "rgba(20, 167, 184, 0.10)" : "rgba(255, 176, 60, 0.12)";
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = hot ? "#FF6A3D" : r.row === "front" ? "rgba(11, 124, 138, 0.75)" : "rgba(201, 138, 10, 0.8)";
      if (!occupied && full) ctx.strokeStyle = "rgba(140, 150, 160, 0.3)";
      ctx.lineWidth = hot ? 4 : 2;
      ctx.setLineDash(occupied ? [] : [6, 5]);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.setLineDash([]);
      // v14 archetype highlight: green = receives from the hovered unit, blue = feeds the hovered unit, white = the hovered unit itself
      const hl = extra && extra.hl ? extra.hl[r.index] : null;
      const self = extra && extra.hlSelf === r.index;
      if (hl || self) {
        const col = self ? "#ffffff" : hl === "feeds" ? "#6dff9a" : hl === "fedBy" ? "#6db8ff" : "#ffd166";
        ctx.save();
        ctx.shadowColor = col; ctx.shadowBlur = 14;
        ctx.strokeStyle = col; ctx.lineWidth = 3.5;
        ctx.strokeRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
        ctx.restore();
        ctx.fillStyle = col + "22";
        ctx.fillRect(r.x, r.y, r.w, r.h);
        if (!self) {
          // compact corner chip (never over the unit name / HP): ▶ receives from the hovered unit, ◀ feeds it, ≈ same archetype
          const txt = hl === "feeds" ? "▶" : hl === "fedBy" ? "◀" : "≈";
          ctx.font = "700 11px Kanit, sans-serif";
          ctx.fillStyle = "rgba(8,12,20,0.95)";
          ctx.fillRect(r.x - 2, r.y - 8, 18, 16);
          ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.strokeRect(r.x - 2, r.y - 8, 18, 16);
          ctx.fillStyle = col;
          if (txt === "≈") { ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(txt, r.x + 7, r.y + 0.5); ctx.textBaseline = "alphabetic"; }
          else { const d = txt === "▶" ? 1 : -1; ctx.beginPath(); ctx.moveTo(r.x + 7 - 4 * d, r.y - 4); ctx.lineTo(r.x + 7 + 4 * d, r.y); ctx.lineTo(r.x + 7 - 4 * d, r.y + 4); ctx.closePath(); ctx.fill(); }
        }
      }
    });
  }
  // C4: one-line row pills under the lowest lane (below the LV / HP plates): "แนวหน้า 6 · POW x1.45", "หลังฐาน 6 · ไม่โดนตีปกติ · ฐาน -48%"
  function drawShopLabels(ctx, extra) {
    const rects = cellRects(cam.w, cam.h);
    const block = (row) => {
      const rs = rects.filter((r) => r.row === row);
      const x0 = Math.min(...rs.map((r) => r.x)), x1 = Math.max(...rs.map((r) => r.x + r.w));
      return { x: (x0 + x1) / 2, feet: Math.max(...rs.map((r) => r.y)) + rs[0].h * 0.62 }; // cellRects: rect.y = feet - 0.62 * rect.h
    };
    ctx.textAlign = "center";
    const f = block("front"), b = block("back");
    const counts = extra || { front: 0, back: 0 };
    const label = (x, y, title, sub, color) => {
      ctx.font = "700 14px Kanit, sans-serif";
      const w1 = ctx.measureText(title).width;
      ctx.font = "600 12px Kanit, sans-serif";
      const w2 = ctx.measureText(sub).width;
      const bw = w1 + w2 + 34, bh = 26;
      let lx = Math.max(cam.L + bw / 2, Math.min(cam.R - bw / 2, x));
      ctx.fillStyle = "rgba(255, 251, 243, 0.96)";
      ctx.beginPath(); ctx.roundRect(lx - bw / 2, y, bw, bh, 13); ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = color; ctx.stroke();
      ctx.textAlign = "left";
      ctx.fillStyle = "#2B2140"; ctx.font = "700 14px Kanit, sans-serif";
      ctx.fillText(title, lx - bw / 2 + 14, y + 18.5);
      ctx.fillStyle = "#5E4F74"; ctx.font = "600 12px Kanit, sans-serif";
      ctx.fillText(sub, lx - bw / 2 + 20 + w1, y + 18);
      ctx.textAlign = "center";
    };
    const ly = Math.max(f.feet, b.feet) + 58;
    label(f.x, ly, "แนวหน้า " + counts.front, "POW x" + C.FRONT_MULT, "#14A7B8");
    label(b.x, ly, "หลังฐาน " + counts.back, "ไม่โดนตีปกติ · ฐาน -" + garrisonPct(counts.back) + "%", "#D99A4E");
  }

  // ---------------------------------------------------------------- arena spots and zones
  const SPOT_LABEL = { cover: "ที่กำบัง", frpad: "แผ่น FR +20%", speedpad: "แผ่นเร่ง +20%", beacon: "จุดซ่อมฐาน", vent: "ช่องลมไฟ" };
  function spotEllipse(s) {
    const p = project(s.x, s.z);
    return { p, rx: s.r * cam.ppm, ry: s.r * (cam.laneGap / 2.2) * 0.55 };
  }
  function drawSpots(ctx, spots) {
    if (!spots || !spots.length) return;
    if (!(cam.ppm > 0)) return; // v17.2: camera not laid out yet (ppm <= 0 for a frame) -> skip spots; ctx.ellipse threw IndexSizeError (pre-existing in v17.1)
    const t = performance.now() / 1000;
    ctx.save();
    if (cam.mode === "shop") { ctx.beginPath(); ctx.rect(cam.L - 4, 0, cam.R - cam.L + 8, cam.h); ctx.clip(); }
    const labels = [];
    spots.forEach((s) => {
      const e = spotEllipse(s);
      const p = e.p;
      if (s.type === "cover") {
        if (s.melted) return;
        const bw = Math.max(46, cam.ppm * 1.05), bh = cam.unitH * 0.42;
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, bw * 0.62, 8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#59697c"; ctx.fillRect(p.x - bw / 2, p.y - bh, bw, bh);
        ctx.fillStyle = "#7d8fa4"; ctx.fillRect(p.x - bw / 2, p.y - bh, bw, 6);
        ctx.strokeStyle = "#35424f"; ctx.lineWidth = 2;
        for (let k = 1; k < 3; k++) { ctx.beginPath(); ctx.moveTo(p.x - bw / 2, p.y - bh + k * bh / 3); ctx.lineTo(p.x + bw / 2, p.y - bh + k * bh / 3); ctx.stroke(); }
        ctx.strokeRect(p.x - bw / 2, p.y - bh, bw, bh);
        // sandbag knobs on the top edge
        ctx.fillStyle = "#a8b6c6";
        for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.arc(p.x - bw * 0.375 + k * bw * 0.25, p.y - bh - 1, 4, 0, Math.PI * 2); ctx.fill(); }
        // 1.5 m cover reach (faint)
        ctx.strokeStyle = "rgba(160, 190, 220, 0.3)"; ctx.lineWidth = 1; ctx.setLineDash([4, 5]);
        ctx.beginPath(); ctx.ellipse(p.x, p.y, 1.5 * cam.ppm, 1.5 * (cam.laneGap / 2.2) * 0.55, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      } else if (s.type === "frpad") {
        ctx.fillStyle = "rgba(255, 205, 70, 0.2)"; ctx.strokeStyle = "#ffcd46"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, e.rx, e.ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // lightning bolt
        ctx.fillStyle = "#ffe08a";
        ctx.beginPath();
        ctx.moveTo(p.x + 6, p.y - e.ry * 0.9); ctx.lineTo(p.x - 8, p.y + 1); ctx.lineTo(p.x - 1, p.y + 1); ctx.lineTo(p.x - 6, p.y + e.ry * 0.9);
        ctx.lineTo(p.x + 9, p.y - 3); ctx.lineTo(p.x + 2, p.y - 3);
        ctx.closePath(); ctx.fill();
      } else if (s.type === "speedpad") {
        ctx.fillStyle = "rgba(80, 220, 255, 0.18)"; ctx.strokeStyle = "#50dcff"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, e.rx, e.ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.lineWidth = 3;
        for (let k = -1; k <= 1; k++) {
          const ox = p.x + k * 14 + ((t * 20) % 8) - 4;
          ctx.beginPath(); ctx.moveTo(ox - 5, p.y - 7); ctx.lineTo(ox + 3, p.y); ctx.lineTo(ox - 5, p.y + 7); ctx.stroke();
        }
      } else if (s.type === "beacon") {
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
        ctx.fillStyle = "rgba(90, 255, 170, " + (0.1 + 0.08 * pulse) + ")"; ctx.strokeStyle = "#5affaa"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, e.rx, e.ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = "rgba(90, 255, 170, 0.5)"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, e.rx * (0.4 + 0.5 * pulse), e.ry * (0.4 + 0.5 * pulse), 0, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = "#2c6e55"; ctx.fillRect(p.x - 5, p.y - cam.unitH * 0.5, 10, cam.unitH * 0.5);
        ctx.fillStyle = "#5affaa"; ctx.fillRect(p.x - 9, p.y - cam.unitH * 0.5 - 8, 18, 8);
        ctx.fillStyle = "#e8fff4"; ctx.fillRect(p.x - 2, p.y - cam.unitH * 0.5 - 14, 4, 6);
      } else if (s.type === "vent") {
        ctx.fillStyle = "rgba(255, 90, 30, 0.22)"; ctx.strokeStyle = "#ff6a2a"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, e.rx, e.ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        for (let k = -1; k <= 1; k++) {
          const hh = 16 + 10 * Math.sin(t * 5 + k * 2);
          ctx.fillStyle = k === 0 ? "#ffb347" : "#ff6a2a";
          ctx.beginPath();
          ctx.moveTo(p.x + k * 16 - 7, p.y + 2); ctx.lineTo(p.x + k * 16, p.y - hh); ctx.lineTo(p.x + k * 16 + 7, p.y + 2);
          ctx.closePath(); ctx.fill();
        }
      }
    });
    // shop: names under the markers now. battle: names are drawn later (drawSpotLabels) so they can dodge HP bars, CD bars, HP/POW text and status pills.
    if (cam.mode === "shop") paintSpotLabels(ctx, spots, labels, false);
    ctx.restore();
  }
  let lastSpots = null;
  function paintSpotLabels(ctx, spots, labels, avoidUi) {
    ctx.save();
    if (cam.mode === "shop") { ctx.beginPath(); ctx.rect(cam.L - 4, 0, cam.R - cam.L + 8, cam.h); ctx.clip(); }
    ctx.font = "600 11px Kanit, sans-serif";
    ctx.textAlign = "center";
    spots.forEach((s) => {
      if (s.type === "cover" && s.melted) return;
      const p = project(s.x, s.z);
      const text = SPOT_LABEL[s.type];
      if (!text) return;
      const tw = ctx.measureText(text).width + 10;
      const e = spotEllipse(s);
      const cands = [{ x: p.x - tw / 2, y: p.y + 6 }];
      if (avoidUi) {
        cands.push({ x: p.x - tw / 2, y: p.y + e.ry - 4 });
        cands.push({ x: p.x - tw / 2, y: p.y - e.ry - 12 });
        cands.push({ x: p.x - tw / 2, y: p.y + e.ry + 12 });
        cands.push({ x: p.x + e.rx - tw + 4, y: p.y + 6 });
        cands.push({ x: p.x - e.rx - 4, y: p.y + 6 });
        cands.push({ x: p.x - tw / 2, y: p.y + e.ry + 28 });
        cands.push({ x: p.x - tw / 2, y: p.y - e.ry - 28 });
      }
      const uiHit = (r) => avoidUi && (barLabelRects.some((q) => overlap(q, r)) || badgeRects.some((q) => overlap(q, r)) || floatRects.some((q) => overlap(q, r)));
      let rect = null;
      for (const c of cands) {
        const r = { x: c.x, y: c.y, w: tw, h: 14 };
        if (labels.some((q) => overlap(q, r))) continue;
        if (uiHit(r)) continue;
        rect = r; break;
      }
      if (!rect) {
        // nowhere clear: keep the default spot only if it does not cover unit text; otherwise hide this label for the frame
        const r = { x: p.x - tw / 2, y: p.y + 6, w: tw, h: 14 };
        if (labels.some((q) => overlap(q, r)) || uiHit(r)) return;
        rect = r;
      }
      labels.push(rect);
      ctx.fillStyle = "rgba(8, 12, 20, 0.82)";
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.fillStyle = s.type === "cover" ? "#cfe0f2" : s.type === "frpad" ? "#ffe08a" : s.type === "speedpad" ? "#8be9ff" : s.type === "beacon" ? "#9bffcc" : "#ffb98a";
      ctx.fillText(text, rect.x + tw / 2, rect.y + 11);
    });
    ctx.restore();
  }
  function drawSpotLabels(ctx, spots) {
    if (!spots || !spots.length) return;
    paintSpotLabels(ctx, spots, [], true);
  }

  function drawGroundZones(ctx, battle) {
    const t = performance.now() / 1000;
    battle.zones.forEach((z) => {
      if (z.kind === "spray") { // v18: the DG-408 lane-beam zone ("lane") no longer exists
        floorPoly(ctx, cam.x0 + 0.2, cam.x1 - 0.2, z.z - 1.1, z.z + 1.1);
        ctx.fillStyle = "rgba(120, 255, 90, 0.18)";
        ctx.fill();
      } else if (z.kind === "pillar" || z.kind === "cloud" || z.kind === "magnet") {
        const p = project(z.x, z.z);
        const r = (z.r || z.blastR || 3) * cam.ppm;
        const ry = (z.r || z.blastR || 3) * (cam.laneGap / 2.2) * 0.55;
        if (z.kind === "magnet") {
          ctx.strokeStyle = z.hole ? "rgba(190, 120, 255, 0.9)" : "rgba(120, 200, 255, 0.9)";
          ctx.lineWidth = 3;
          const k = Math.max(0, z.t / z.life);
          for (let i = 0; i < 3; i++) {
            const f = ((k + i / 3) % 1);
            ctx.beginPath(); ctx.ellipse(p.x, p.y - 8, r * 0.35 * f + 6, ry * 0.35 * f + 3, 0, 0, Math.PI * 2); ctx.stroke();
          }
          ctx.fillStyle = z.hole ? "#1b0b33" : "#0b1b33";
          ctx.beginPath(); ctx.ellipse(p.x, p.y - 8, 12, 6, 0, 0, Math.PI * 2); ctx.fill();
        } else if (z.kind === "cloud") {
          ctx.fillStyle = "rgba(130, 255, 90, 0.2)";
          ctx.beginPath(); ctx.ellipse(p.x, p.y, 3 * cam.ppm, 3 * (cam.laneGap / 2.2) * 0.55, 0, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = "rgba(255, 150, 50, 0.22)";
          ctx.beginPath(); ctx.ellipse(p.x, p.y, r, ry, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(255, 190, 90, 0.8)";
          ctx.fillRect(p.x - 6, p.y - cam.unitH * 0.8, 12, cam.unitH * 0.8);
        }
      } else if (z.kind === "fuse") {
        z.pts.forEach((pt) => {
          if (pt.done) return;
          const p = project(pt.x, pt.z);
          ctx.fillStyle = "#ff5a3a";
          ctx.beginPath(); ctx.arc(p.x, p.y, 6 + 2 * Math.sin(t * 14), 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "#ffe08a"; ctx.lineWidth = 2; ctx.stroke();
        });
      }
    });
    battle.embers.forEach((e) => {
      const p = project(e.x, e.z);
      ctx.fillStyle = "rgba(255, 130, 40, " + Math.min(0.8, e.t / 1.5) + ")";
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 12, 5, 0, 0, Math.PI * 2); ctx.fill();
    });
  }
  // tall effects drawn after the units: Molten Pass fire wall, boomerang, satellites
  function drawAirZones(ctx, battle) {
    const t = performance.now() / 1000;
    battle.zones.forEach((z) => {
      if (z.kind === "wall") {
        const a = project(z.x, z.z - 1.1), b = project(z.x, z.z + 1.1);
        const hh = cam.unitH * 0.9;
        const g = ctx.createLinearGradient(0, a.y - hh, 0, b.y);
        g.addColorStop(0, "rgba(255, 200, 80, 0.15)"); g.addColorStop(1, "rgba(255, 90, 30, 0.75)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(a.x - 8, a.y); ctx.lineTo(b.x - 8, b.y); ctx.lineTo(b.x + 8, b.y - hh * (0.8 + 0.2 * Math.sin(t * 8))); ctx.lineTo(a.x + 8, a.y - hh * (0.8 + 0.2 * Math.cos(t * 7)));
        ctx.closePath(); ctx.fill();
      } else if (z.kind === "boom") {
        const p = project(z.x, z.z);
        ctx.strokeStyle = "#ffe08a"; ctx.lineWidth = 4;
        ctx.save(); ctx.translate(p.x, p.y - cam.unitH * 0.45); ctx.rotate(t * 16);
        ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(9, 0); ctx.moveTo(0, -9); ctx.lineTo(0, 9); ctx.stroke();
        ctx.restore();
      } else if (z.kind === "orbit") {
        const bx = C.sideX(z.side, C.BASE_X);
        for (let i = 0; i < z.n; i++) {
          const a = z.ang + (i * Math.PI * 2) / z.n;
          const p = project(bx + Math.cos(a) * 5, Math.sin(a) * 2.2);
          ctx.fillStyle = "#d8e8ff"; ctx.strokeStyle = "#6aa8ff"; ctx.lineWidth = 2;
          ctx.fillRect(p.x - 6, p.y - cam.unitH * 0.9 - 4, 12, 8); ctx.strokeRect(p.x - 6, p.y - cam.unitH * 0.9 - 4, 12, 8);
        }
      }
    });
  }


  // ---------------------------------------------------------------- v9 status badges
  // Each badge: text + kind (buff green/cyan/gold, debuff orange/purple/red, mode).
  const BADGE_STYLE = {
    buff: { bg: "rgba(10, 48, 36, 0.94)", bd: "#5dffb0", fg: "#c8ffe4" },
    fr: { bg: "rgba(8, 40, 58, 0.94)", bd: "#6fd8ff", fg: "#d4f4ff" },
    shield: { bg: "rgba(14, 34, 60, 0.94)", bd: "#bfe6ff", fg: "#eaf7ff" },
    gold: { bg: "rgba(58, 42, 8, 0.94)", bd: "#ffd166", fg: "#fff0c2" },
    mode: { bg: "rgba(60, 30, 8, 0.94)", bd: "#ffb36b", fg: "#ffe0c2" },
    support: { bg: "rgba(8, 52, 40, 0.94)", bd: "#7dffc2", fg: "#d8ffee" },
    burn: { bg: "rgba(70, 28, 6, 0.94)", bd: "#ff9a3c", fg: "#ffd9b0" },
    poison: { bg: "rgba(40, 16, 60, 0.94)", bd: "#c58cff", fg: "#ecd9ff" },
    fuel: { bg: "rgba(64, 40, 4, 0.94)", bd: "#ffb347", fg: "#ffe2b8" },
    viral: { bg: "rgba(30, 56, 8, 0.94)", bd: "#b8ff7a", fg: "#e6ffd0" },
    debuff: { bg: "rgba(64, 12, 20, 0.94)", bd: "#ff7a8a", fg: "#ffd6dc" },
    cover: { bg: "rgba(24, 34, 48, 0.94)", bd: "#a9c4de", fg: "#e3eef8" },
  };
  function pct(v) { return Math.round(v * 100) + "%"; }
  function fuelTotal(u) { let n = 0; if (u.fuelMap) Object.keys(u.fuelMap).forEach((k) => { n += u.fuelMap[k] || 0; }); return n; }
  // Status list for one battle unit, most important first.
  function unitStatuses(u, battle) {
    const out = [];
    if (!u.alive) return out;
    if (u.drone) out.push({ t: "โดรนไวรัส", k: "viral" });
    if (u.id === "DG-401" && !u.clone) out.push(u.row === "front" ? { t: "⚔ โหมดลุย" + (u.assaultT > 0 ? " ฐาน+" + pct(u.assaultV) : ""), k: "mode" } : { t: "✚ โหมดซัพ", k: "support" });
    if (u.id === "DG-303" && !u.clone) {
      const n = (u.shotN || 0) % 3;
      out.push(n === 2 ? { t: "3/3 พร้อม!", k: "gold" } : { t: (n + 1) + "/3", k: "fr" });
    }
    if (u.id === "DG-601" && u.rail) out.push({ t: "เรลกัน", k: "gold" });
    const sh = (u.shield || 0) + (u.shield2 || 0);
    if (sh > 0) out.push({ t: "โล่ " + Math.round(sh), k: "shield" });
    const pb = (u.powBuff || 0) + (u.aura || 0) + (u.relicPow || 0) + (u.crownPow && u.crownPow > u.pow ? 0 : 0);
    if (u.crownPow && u.crownPow > u.pow) out.push({ t: "มงกุฎ " + Math.round(u.crownPow), k: "gold" });
    const powUp = (u.powBuff || 0) + (u.aura || 0) + (u.relicPow || 0);
    if (powUp > 0.001) out.push({ t: "POW+" + pct(powUp), k: "buff" });
    if (u.relay) out.push({ t: "รีเลย์+" + pct(u.relay.v), k: "buff" });
    const frb = C.frBonus ? 0 : 0;
    let fr = (u.frBuff || 0) + (u.padFR || 0) + (u.frSoloT > 0 ? (u.frSoloV || 0) : 0) + (u.throttle > 0 && u.id === "DG-205" ? C.SKV(u, "fr") : 0);
    if (battle && battle.bags) fr += 0.06 * ((battle.bags[u.side] || {})["RL-1-04"] || 0);
    if (fr > 0.001) out.push({ t: "FR+" + pct(Math.min(1, fr)), k: "fr" });
    if (u.relay) out.push({ t: "ระยะ+1", k: "fr" });
    if (u.nearCover) out.push({ t: "กำบัง -25%", k: "cover" });
    if (u.bunkerT > 0) out.push({ t: "หมอบ -" + pct(u.bunkerV), k: "cover" });
    if (u.wallT > 0) out.push({ t: "กำแพง -15%", k: "cover" });
    if (u.drGuard) out.push({ t: "บอดี้การ์ด -8%", k: "cover" });
    if (u.bounceT > 0) out.push({ t: "สะท้อน", k: "shield" });
    if (u.burn > 0) out.push({ t: "ไฟ " + Math.round(u.burn), k: "burn" });
    if (u.poison > 0) out.push({ t: "พิษ x" + Math.round(u.poison), k: "poison" });
    const fu = fuelTotal(u);
    if (fu > 0) out.push({ t: "เชื้อไฟ x" + fu, k: "fuel" });
    if (u.viralT > 0) out.push({ t: "ไวรัส", k: "viral" });
    if (u.healCutT > 0 && u.healCut > 0) out.push({ t: "ฮีล-" + pct(u.healCut), k: "debuff" });
    if (u.slow > 0 || u.mslow > 0 || u.grav) out.push({ t: "ช้า", k: "debuff" });
    if (u.powDebuffT > 0 && u.powDebuff > 0) out.push({ t: "POW-" + pct(u.powDebuff), k: "debuff" });
    if (u.vuln > 0 && u.vulnV > 0) out.push({ t: "รับดาเมจ+" + pct(u.vulnV), k: "debuff" });
    if (u.stun > 0 || u.lock > 0) out.push({ t: "มึน/ล็อก", k: "debuff" });
    if (u.hack > 0) out.push({ t: "โดนแฮ็ก", k: "debuff" });
    if (u.taunt > 0) out.push({ t: "โดนยั่ว", k: "debuff" });
    if (u.mark > 0) out.push({ t: "ถูกล็อกเป้า", k: "debuff" });
    if (u.tmark > 0) out.push({ t: "มาร์กเป้า", k: "gold" });
    if (u.cdSlowT > 0) out.push({ t: "ท่าช้าลง", k: "debuff" });
    if (u.plagueT > 0) out.push({ t: "โรคระบาด", k: "poison" });
    if (u.burnAmpT > 0) out.push({ t: "ไฟ x2", k: "burn" });
    if (u.scorchT > 0) out.push({ t: "ลุกไหม้ +" + pct(u.scorchV), k: "burn" }); // v18 DG-408 Scorch: Burn +x%, no decay
    if (u.root > 0) out.push({ t: "ตรึง", k: "debuff" }); // v18 DG-410 Root: cannot move (can still attack)
    if (u.castAmpT > 0) out.push({ t: "ตามท่าเพื่อน", k: "mode" });
    if (u.inVent) out.push({ t: "ช่องลมไฟ", k: "burn" });
    return out;
  }
  function pill(ctx, text, cx, cy, style, fs) {
    ctx.font = "700 " + fs + "px Kanit, sans-serif";
    const w = ctx.measureText(text).width + 10, h = fs + 6;
    const x = cx - w / 2, y = cy - h;
    ctx.fillStyle = style.bg;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, 5); else ctx.rect(x, y, w, h);
    ctx.fill();
    ctx.strokeStyle = style.bd; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = style.fg; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(text, cx, y + h / 2 + 0.5);
    ctx.textBaseline = "alphabetic";
    return { x, y, w, h };
  }
  const badgeRects = [];
  const chipReport = { chips: [], hard: [] }; // C4: rects of the chips drawn this frame (tools/chipcheck_c4.mjs intersects them with plates / heads)
  function drawStatusBadges(ctx, battle) {
    badgeRects.length = 0;
    chipReport.chips.length = 0; chipReport.hard.length = 0;
    // C4: obstacles are 'hard' (base panels, HP bars / HP-POW plates / life tags, unit heads: a chip may NEVER cover these) or soft (rest of a body)
    baseLabelRects.forEach((r) => { if (r) badgeRects.push({ x: r.x, y: r.y, w: r.w, h: r.h, hard: true }); });
    barLabelRects.forEach((r) => badgeRects.push({ x: r.x, y: r.y, w: r.w, h: r.h, hard: true })); // B3b: HP bars, HP/POW plates and life tags are obstacles too
    const fs = 11, h = fs + 6;
    // HP bars and HP numbers under the feet are reserved
    battle.units.forEach((u) => {
      if (u.clone && !u.alive) return;
      const p = project(u.alive ? u.x : u.homeX, u.alive ? u.z : u.homeZ);
      badgeRects.push({ x: p.x - 50, y: p.y + 4, w: 100, h: 34, own: u.uid, hard: true, kind: "plate" }); // B3b: full HP bar + HP/POW plate
      if (u.alive) {
        const tall = cam.unitH * (u.row === "back" ? 0.86 : 1) * p.s * (u.drone ? 0.62 : 1);
        const sprB = sprite(u.id, tall); const wideB = sprB ? sprB.width * (tall / sprB.height) : tall * 0.45;
        const halfB = Math.max(tall * 0.5, wideB * 0.5 + 16, (u.shield > 0 || u.shield2 > 0) ? wideB * 0.55 + 4 : 0);
        badgeRects.push({ x: p.x - halfB, y: p.y - tall - 2, w: halfB * 2, h: tall + 4 }); // B3b: full sprite width (arms, guns, hair, shield bubble) so chips prefer not to sit on a unit (soft)
        const hw = Math.max(16, wideB * 0.26); badgeRects.push({ x: p.x - hw, y: p.y - tall - 2, w: hw * 2, h: tall * 0.27 + 2, hard: true, kind: "head" }); chipReport.hard.push({ kind: "head", uid: u.uid, x: p.x - hw, y: p.y - tall - 2, w: hw * 2, h: tall * 0.27 + 2 }); // C4: the head is never covered
      }
    });
    const items = [];
    battle.units.forEach((u) => {
      if (!u.alive) return;
      let st = unitStatuses(u, battle);
      if (!st.length) return;
      if (st.length > 3) st = st.slice(0, 2).concat([{ t: "+" + (st.length - 2), k: "cover" }]);
      const stFull = st; // C3: keep the full list; compact forms are tried when nothing is free
      if (st.length > 1) st = [st[0], { t: "+" + (st.length - 1), k: "cover" }]; // C3: one compact chip per unit on the dense 12v12 board
      const p = project(u.x, u.z);
      const tall = cam.unitH * (u.row === "back" ? 0.86 : 1) * p.s * (u.clone ? 0.75 : 1) * (u.drone ? 0.62 : 1);
      items.push({ u, st, x: p.x, y: p.y, top: p.y - tall, tall });
    });
    items.sort((a, b) => b.u.z - a.u.z || a.x - b.x);
    ctx.font = "700 " + fs + "px Kanit, sans-serif";
    const planFor = (it, st, mode) => { // mode: true = no overlap at all · "hard" = may touch soft body rects but never plates / tags / heads / panels / other chips · false = least overlap (last resort)
      const strict = mode !== false;
      const ws = st.map((b) => ctx.measureText(b.t).width + 10 + (/[\u2600-\u27BF\u2B00-\u2BFF]/.test(b.t) ? 8 : 0)); // C2: emoji glyphs draw wider than measured
      const gap = 2;
      const rowW = (idx) => idx.reduce((s, i) => s + ws[i] + gap, 0) - gap;
      const all = st.map((_, i) => i);
      // candidate layouts: one row, or two balanced rows
      const layouts = [all.map((_, i) => i)].map(() => [all]);
      if (st.length >= 3) {
        const half = Math.ceil(st.length / 2);
        layouts.push([all.slice(0, half), all.slice(half)]);
      }
      if (st.length >= 5) layouts.push([all.slice(0, 3), all.slice(3)]);
      const cands = [];
      // C2: dense search ring around the owner. Chips stay attached to their own unit; overlap area is the main cost,
      // distance from the owner and a mild preference for below/beside the plate break ties.
      const tallB = it.tall;
      layouts.forEach((rows, li) => {
        const maxW = Math.max(...rows.map(rowW));
        const totalH = rows.length * (h + 2);
        const add = (x0, yTop, pri) => cands.push({ rows, maxW, totalH, x0, yTop, pri });
        const anchors = [
          [it.x, it.y + 39 + totalH],            // below own plate
          [it.x + 50 + maxW / 2, it.y + 22 + totalH], // right of plate
          [it.x - 50 - maxW / 2, it.y + 22 + totalH], // left of plate
          [it.x, it.top - 4],                    // above head
        ];
        // C3: back-row units stand behind the base, so "below the plate" walks onto the front row in front of them.
        // Back row: above the head first, then beside the body at head height, then beside the plate. Never below the plate.
        if (it.u.row === "back" && !it.u.clone) {
          const midY = (it.top + it.y) / 2;
          anchors.length = 0;
          anchors.push([it.x, it.top - 4]);
          anchors.push([it.x + 50 + maxW / 2, midY + totalH / 2]);
          anchors.push([it.x - 50 - maxW / 2, midY + totalH / 2]);
          anchors.push([it.x + 50 + maxW / 2, it.y + 22 + totalH]);
          anchors.push([it.x - 50 - maxW / 2, it.y + 22 + totalH]);
        }
        anchors.forEach((a, ai) => {
          for (let ring = 0; ring < 7; ring++) {
            const rad = ring * 11;
            const steps = ring === 0 ? 1 : 16;
            for (let k = 0; k < steps; k++) {
              const ang = (k / steps) * Math.PI * 2;
              const cx = a[0] + Math.cos(ang) * rad * 1.35, cyB = a[1] + Math.sin(ang) * rad;
              const d = Math.hypot((cx - it.x) / 1.6, cyB - totalH / 2 - (it.y + 30));
              add(cx - maxW / 2, cyB - totalH, ai * 0.4 + li * 0.1 + d / 60);
            }
          }
        });
      });
      cands.sort((a, b) => a.pri - b.pri);
      let spot = null;
      for (const c of cands) {
        const box = { x: c.x0, y: c.yTop, w: c.maxW, h: c.totalH };
        if (box.y + box.h > cam.h - 98 || box.y < 100) continue;
        if (box.x < 4 || box.x + box.w > cam.w - 4) continue;
        if (!badgeRects.some((r) => (mode === "hard" ? r.hard : true) && overlap(r, box))) { spot = c; break; }
      }
      if (!spot && strict) return null;
      if (!spot) {
        // nothing free: stay attached above the owner's head (never drift to another lane)
        // B3b: nothing free -> the candidate that covers the least obstacle area (ties: lowest priority)
        const cost = (c) => { const box = { x: c.x0, y: c.yTop, w: c.maxW, h: c.totalH }; let o = 0; badgeRects.forEach((r) => { const w = Math.min(box.x + box.w, r.x + r.w) - Math.max(box.x, r.x), hh = Math.min(box.y + box.h, r.y + r.h) - Math.max(box.y, r.y); if (w > 0 && hh > 0) o += w * hh * (r.hard ? 20 : 1); }); return o * 1000 + c.pri; };
        spot = cands.filter((c) => c.yTop >= 100 && c.yTop + c.totalH <= cam.h - 98 && c.x0 >= 4 && c.x0 + c.maxW <= cam.w - 4).sort((p, q) => cost(p) - cost(q) || p.pri - q.pri)[0] || cands[0];
      }
      return { spot, ws, rowW, gap, st };
    };
    items.forEach((it) => {
      // declutter: full list -> first pill + "+k" -> only "+n"; each step only if the previous found no free spot
      const n = it.st.length;
      // C3: compact first; if no free spot, a single "+n" badge; only then the least-overlap fallback
      const plus = [{ t: "+" + n, k: "cover" }];
      const plan = planFor(it, it.st, true) || (n > 1 ? planFor(it, plus, true) : null) || planFor(it, it.st, "hard") || (n > 1 ? planFor(it, plus, "hard") : null) || planFor(it, it.st, false);
      const { spot, ws, rowW, gap } = plan; const stDraw = plan.st;
      badgeRects.push({ x: spot.x0 - 1, y: spot.yTop - 1, w: spot.maxW + 2, h: spot.totalH + 2, hard: true, kind: "chip" });
      chipReport.chips.push({ x: spot.x0, y: spot.yTop, w: spot.maxW, h: spot.totalH, uid: it.u.uid });
      if (typeof window !== 'undefined' && window.__chipDbg) { (window.__chipLog = window.__chipLog || []).push({ obs: badgeRects.map((r) => [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)].join(",")).join(" "), id: it.u.id, side: it.u.side, x: Math.round(it.x), y: Math.round(it.y), top: Math.round(it.top), chip: [Math.round(spot.x0), Math.round(spot.yTop), Math.round(spot.maxW), Math.round(spot.totalH)], t: stDraw.map((q) => q.t).join('|') }); }
      spot.rows.forEach((idx, ri) => {
        const rw = rowW(idx);
        let x = spot.x0 + (spot.maxW - rw) / 2;
        const cy = spot.yTop + (ri + 1) * (h + 2) - 2;
        idx.forEach((i) => {
          pill(ctx, stDraw[i].t, x + ws[i] / 2, cy, BADGE_STYLE[stDraw[i].k] || BADGE_STYLE.buff, fs);
          x += ws[i] + gap;
        });
      });
    });
  }
  // Prep board pills: each placed unit carries pre-battle effect pills computed by game.js (u.pills).
  function drawPrepPills(ctx, figs) {
    if (!figs) return;
    const placed = [];
    const fs = 11;
    const ap = typeof document !== "undefined" ? document.getElementById("arenaInfo") : null;
    let arenaPanel = null;
    if (ap && !ap.classList.contains("hidden")) { const r = ap.getBoundingClientRect(); arenaPanel = { x: r.left - 4, y: r.top - 4, w: r.width + 8, h: r.height + 8 }; }
    // reserve the LV tags under the feet so pills never cover them
    figs.forEach((u) => {
      const p = project(u.x, u.z);
      const tall = cam.unitH * (u.row === "back" ? 0.86 : 1) * p.s;
      placed.push({ x: p.x - 24, y: p.y + 7, w: 48, h: 19 });
      if (u.statHp !== undefined) placed.push({ x: p.x - 48, y: p.y + 26, w: 96, h: 19 });
      if (u.relicName) placed.push({ x: p.x - 48, y: p.y + 45, w: 96, h: 16 });
      placed.push({ x: p.x - tall * 0.28, y: p.y - tall, w: tall * 0.56, h: tall * 0.95 });
      if (u.relic) placed.push({ x: p.x + tall * 0.2, y: p.y - tall - 4, w: 22, h: 20 });
    });
    const order = figs.slice().sort((a, b) => b.z - a.z || a.x - b.x);
    order.forEach((u) => {
      const pills = (u.pills || []).slice(0, 4);
      const p = project(u.x, u.z);
      const tall = cam.unitH * (u.row === "back" ? 0.86 : 1) * p.s;
      if (u.glow) {
        ctx.save();
        ctx.strokeStyle = "#ffd166"; ctx.lineWidth = 3;
        ctx.shadowColor = "#ffd166"; ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.ellipse(p.x, p.y - tall * 0.5, tall * 0.42, tall * 0.58, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      // one compact relic badge per unit (numbers are in the tooltip), never a text stack
      if (u.relic) {
        const bx = p.x + tall * 0.2 + 11, by = p.y - tall + 6;
        ctx.save();
        ctx.fillStyle = "rgba(40,28,6,0.92)"; ctx.strokeStyle = "#ffd166"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(bx, by, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#ffd166";
        ctx.beginPath(); ctx.moveTo(bx, by - 5); ctx.lineTo(bx + 4, by); ctx.lineTo(bx, by + 5); ctx.lineTo(bx - 4, by); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      if (!pills.length) return;
      // stack upward from just above the head; if blocked, try the right side of the sprite, then the left side
      ctx.font = "700 " + fs + "px Kanit, sans-serif";
      const h = fs + 6;
      const ws = pills.map((b) => ctx.measureText(b.t).width + 10);
      const maxW = Math.max(...ws);
      const totalH = pills.length * (h + 2);
      const fits = (x0, yTop) => {
        const box = { x: x0, y: yTop, w: maxW, h: totalH };
        if (box.x < cam.L - 20 || box.x + box.w > cam.R + 20 || box.y < (cam.top || 104)) return false;
        if (arenaPanel && overlap(arenaPanel, box)) return false;
        return !placed.some((q) => overlap(q, box));
      };
      // Search nearby spots and keep the pill stack attached to its own unit, never over the arena banner, panels, or another stack.
      const cands = [];
      const add = (x, y, mode, pri) => cands.push({ x, y, mode, pri });
      add(p.x - maxW / 2, p.y - tall - 3 - totalH, "above", 0);
      add(p.x + tall * 0.34 + 4, p.y - tall * 0.62 - totalH / 2, "side", 1);
      add(p.x - tall * 0.34 - 4 - maxW, p.y - tall * 0.62 - totalH / 2, "side", 1.1);
      add(p.x + tall * 0.34 + 4, p.y - tall - totalH + 6, "side", 1.4);
      add(p.x - tall * 0.34 - 4 - maxW, p.y - tall - totalH + 6, "side", 1.5);
      for (let k = 1; k <= 4; k++) add(p.x - maxW / 2, p.y - tall - 3 - totalH - k * (h + 3), "above", 1.8 + k * 0.1);
      add(p.x - maxW / 2, p.y + 28, "above", 3.2);
      let best = null, bestScore = 1e9;
      for (const c of cands) {
        const box = { x: c.x, y: c.y, w: maxW, h: totalH };
        let bad = 0;
        if (box.x < cam.L || box.x + box.w > cam.R || box.y < (cam.top || 104) + 2 || box.y + box.h > (cam.bottom || cam.h) - 2) bad += 1000; // C4: bounds from the real board band (was fixed px for the old side-column layout)
        if (arenaPanel && overlap(arenaPanel, box)) bad += 1000;
        placed.forEach((q) => { if (overlap(q, box)) bad += 40; });
        const score = bad + c.pri;
        if (score < bestScore) { bestScore = score; best = c; }
        if (bad === 0 && c.pri <= 1.5) break;
      }
      let x0 = best.x, yTop = best.y, mode = best.mode;
      placed.push({ x: x0, y: yTop, w: maxW, h: totalH });
      pills.forEach((b, i) => {
        const w = ws[i];
        const cx = mode === "side" ? x0 + w / 2 : p.x;
        pill(ctx, b.t, cx, yTop + (i + 1) * (h + 2) - 2, BADGE_STYLE[b.k] || BADGE_STYLE.buff, fs);
      });
    });
  }
  // Battle inspector: click/hover a unit during battle to read every active effect and its current stats.
  function drawInspector(ctx, battle, uid) {
    // v13: the details card is the DOM tooltip anchored next to the unit (game.js); the canvas only draws the highlight ring.
    const u = battle.units.find((o) => o.uid === uid);
    if (!u) return;
    const p = project(u.alive ? u.x : u.homeX, u.alive ? u.z : u.homeZ);
    // highlight ring
    ctx.strokeStyle = "#ffd98a"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 26, 10, 0, 0, Math.PI * 2); ctx.stroke();
  }
  function hitUnitAt(battle, sx, sy, w, h) {
    cam = camera(w, h, "battle");
    let best = null, bd = 1e9;
    battle.units.forEach((u) => {
      if (u.clone && !u.alive) return;
      const p = project(u.alive ? u.x : u.homeX, u.alive ? u.z : u.homeZ);
      const tall = cam.unitH * (u.row === "back" ? 0.86 : 1);
      const dx = Math.abs(sx - p.x), dy = sy - (p.y - tall);
      if (dx <= Math.max(24, tall * 0.35) && dy >= -6 && dy <= tall + 22) {
        const d = dx + Math.abs(sy - (p.y - tall * 0.5)) * 0.3;
        if (d < bd) { bd = d; best = u; }
      }
    });
    return best ? best.uid : null;
  }

  global.DigiRender = { setInsets, dropCaches, cacheInfo: () => Object.assign({ sprites: spriteN, bg: !!bgCache }, cacheStats), _blankCachesForTest: () => { for (const k in spriteCache) spriteCache[k].g.clearRect(0, 0, spriteCache[k].c.width, spriteCache[k].c.height); if (bgCache) bgCache.g.clearRect(0, 0, bgCache.c.width, bgCache.c.height); }, chipReport: () => ({ chips: chipReport.chips.slice(), heads: chipReport.hard.slice(), bars: barLabelRects.slice() }), unitStatuses, hitUnitAt, loadUnits, drawArena, cellRects, cellPos, project: (x, z, w, h, mode) => { cam = camera(w, h, mode || "battle"); return project(x, z); }, camera };
})(window);
