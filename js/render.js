(function (global) {
  const images = {};

  function loadUnits(units) {
    return Promise.all(units.map((u) => new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { images[u.id] = img; resolve(); };
      img.onerror = () => resolve();
      img.src = "assets/units/" + u.id.toLowerCase().replace("-", "") + ".png";
    })));
  }

  function project(x, z, w, h) {
    const t = x / 24;
    const y = h * 0.40 + t * h * 0.08 + (1 - Math.abs(z) / 6) * 0;
    const depth = 0.72 + t * 0.08 + (z + 3) * 0.035;
    const lane = h * 0.46;
    const spread = 0.55 + t * 0.55;
    return {
      x: w * (0.10 + t * 0.80),
      y: lane + z * 72 * spread,
      s: depth,
    };
  }

  function drawArena(ctx, w, h, battle, shopUnits, mode) {
    drawSky(ctx, w, h);
    drawBoard(ctx, w, h);
    drawBase(ctx, w, h, 0, battle);
    drawBase(ctx, w, h, 1, battle);
    const figures = [];
    if (battle) {
      battle.units.forEach((u) => figures.push({ kind: "unit", u }));
      battle.mines.forEach((m) => figures.push({ kind: "mine", m }));
    } else if (shopUnits) {
      shopUnits.forEach((u) => figures.push({ kind: "shop", u }));
    }
    figures.sort((a, b) => figZ(a) - figZ(b));
    figures.forEach((f) => {
      if (f.kind === "unit") drawUnit(ctx, w, h, f.u);
      else if (f.kind === "shop") drawShopUnit(ctx, w, h, f.u);
      else drawMine(ctx, w, h, f.m);
    });
    if (battle) {
      battle.shots.forEach((s) => drawShot(ctx, w, h, s));
      battle.fx.forEach((f) => drawFx(ctx, w, h, f));
      drawBars(ctx, w, h, battle);
      battle.floats.forEach((f) => drawFloat(ctx, w, h, f));
    }
    if (mode === "shop") drawSlotHints(ctx, w, h);
  }

  function figZ(f) {
    if (f.kind === "unit") return f.u.z + f.u.x * 0.01;
    if (f.kind === "shop") return f.u.z;
    return f.m.z;
  }

  function drawSky(ctx, w, h) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#1a2744");
    g.addColorStop(0.45, "#243656");
    g.addColorStop(1, "#121826");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(255, 214, 140, 0.18)";
    ctx.beginPath();
    ctx.arc(w * 0.78, h * 0.16, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1b283c";
    for (let i = 0; i < 9; i++) {
      const x = 40 + i * (w / 8);
      const bh = 40 + (i % 3) * 28;
      ctx.fillRect(x, h * 0.34 - bh, 36 + (i % 2) * 16, bh);
    }
  }

  function drawBoard(ctx, w, h) {
    ctx.beginPath();
    ctx.moveTo(w * 0.04, h * 0.68);
    ctx.lineTo(w * 0.96, h * 0.68);
    ctx.lineTo(w * 0.88, h * 0.30);
    ctx.lineTo(w * 0.12, h * 0.30);
    ctx.closePath();
    const floor = ctx.createLinearGradient(0, h * 0.30, 0, h * 0.68);
    floor.addColorStop(0, "#24344c");
    floor.addColorStop(1, "#172333");
    ctx.fillStyle = floor;
    ctx.fill();
    ctx.strokeStyle = "rgba(120, 190, 220, 0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();
    for (let i = 1; i < 8; i++) {
      const t = i / 8;
      const y1 = h * 0.30 + t * h * 0.38;
      ctx.strokeStyle = "rgba(90, 150, 190, 0.22)";
      ctx.beginPath();
      ctx.moveTo(w * (0.12 - t * 0.08), y1);
      ctx.lineTo(w * (0.88 + t * 0.08), y1);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(80, 200, 230, 0.08)";
    ctx.fillRect(w * 0.18, h * 0.34, w * 0.64, h * 0.22);
  }

  function drawBase(ctx, w, h, side, battle) {
    const x = side === 0 ? w * 0.07 : w * 0.93;
    const baseY = h * 0.46;
    const color = side === 0 ? "#3ec6ff" : "#ff5d8f";
    const dark = side === 0 ? "#16344a" : "#4a1c30";
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(x - 54, baseY + 36);
    ctx.lineTo(x + 54, baseY + 36);
    ctx.lineTo(x + 40, baseY - 78);
    ctx.lineTo(x - 40, baseY - 78);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillRect(x - 28, baseY - 118, 56, 42);
    ctx.fillStyle = "#0d1520";
    ctx.fillRect(x - 22, baseY - 28, 44, 52);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(x - 16, baseY - 20, 32, 8);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#d7f4ff";
    ctx.font = "600 13px Kanit, sans-serif";
    ctx.textAlign = "center";
    const hp = battle ? Math.round(battle.bases[side].hp) : "";
    ctx.fillText(side === 0 ? "ฐานคุณ" : "ฐานศัตรู", x, baseY - 128);
    if (battle) {
      ctx.fillStyle = "#ffffff";
      ctx.fillText(String(hp), x, baseY - 96);
      if (battle.bases[side].burn > 0) {
        ctx.fillStyle = "#ff9a3c";
        ctx.fillText("ไหม้ " + battle.bases[side].burn, x, baseY + 54);
      }
    }
  }

  function drawUnit(ctx, w, h, u) {
    const p = project(u.x, u.z, w, h);
    const img = images[u.id];
    const tall = (u.row === "back" ? 118 : 156) * p.s;
    const wide = img ? tall * (img.width / img.height) : tall * 0.45;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = u.side === 0 ? "rgba(62, 198, 255, 0.35)" : "rgba(255, 93, 143, 0.35)";
    ctx.beginPath();
    ctx.ellipse(0, 6, wide * 0.38, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    if (!u.alive) ctx.globalAlpha = 0.35;
    if (u.hitFlash > 0) ctx.filter = "brightness(1.8)";
    if (img) {
      ctx.scale(u.side === 1 ? -1 : 1, 1);
      ctx.drawImage(img, -wide / 2, -tall, wide, tall);
    }
    ctx.restore();
    if (u.burn > 0) drawAura(ctx, p.x, p.y - tall * 0.45, "#ff8a3c");
    if (u.poison > 0) drawAura(ctx, p.x + 10, p.y - tall * 0.3, "#7dff62");
  }

  function drawShopUnit(ctx, w, h, u) {
    drawUnit(ctx, w, h, {
      id: u.id, x: u.x, z: u.z, row: u.row, side: 0, alive: true,
      hitFlash: 0, burn: 0, poison: 0,
    });
  }

  function drawAura(ctx, x, y, color) {
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(x, y, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawMine(ctx, w, h, m) {
    const p = project(m.x, m.z, w, h);
    ctx.fillStyle = m.trail ? "rgba(255, 140, 60, 0.55)" : "#f0c14a";
    ctx.beginPath();
    ctx.arc(p.x, p.y, m.trail ? 16 : 7, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawShot(ctx, w, h, s) {
    const a = project(s.x, s.z, w, h);
    const b = project(s.tx, s.tz, w, h);
    const t = Math.min(1, s.t / s.life);
    const x = a.x + (b.x - a.x) * t;
    const y = a.y - 50 + (b.y - a.y) * t;
    ctx.strokeStyle = s.dtype === "fire" ? "#ff9a3c" : s.dtype === "poison" ? "#8dff62" : s.dtype === "explosion" ? "#ffe08a" : "#e8f6ff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y - 48);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawFx(ctx, w, h, f) {
    const p = project(f.x, f.z, w, h);
    const k = f.t / f.life;
    ctx.strokeStyle = f.kind === "fire" ? "#ff9a3c" : f.kind === "poison" ? "#8dff62" : "#ffe08a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 30, 10 + k * 28, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawBars(ctx, w, h, battle) {
    const bars = [];
    battle.units.forEach((u) => {
      if (u.clone && !u.alive) return;
      const p = project(u.x, u.z, w, h);
      const tall = (u.row === "back" ? 118 : 156) * p.s;
      bars.push({ u, x: p.x, y: p.y - tall - 16 });
    });
    bars.sort((a, b) => a.y - b.y || a.x - b.x);
    const placed = [];
    bars.forEach((bar) => {
      let x = bar.x;
      let y = Math.max(100, bar.y);
      let guard = 0;
      const hits = () => placed.some((p) => Math.abs(p.x - x) < 150 && Math.abs(p.y - y) < 28);
      while (guard < 24 && hits()) {
        y += 28;
        if (y > h - 70) { y = 100; x += 120; }
        guard += 1;
      }
      bar.x = x;
      bar.y = y;
      placed.push(bar);
    });
    bars.forEach((bar) => {
      const u = bar.u;
      const pct = u.alive ? Math.max(0, u.hp / u.maxHp) : 0;
      const status = [];
      if (u.alive && u.burn > 0) status.push("ไหม้" + u.burn);
      if (u.alive && u.poison > 0) status.push("พิษ" + u.poison);
      const hpText = u.alive ? Math.round(u.hp) + "/" + Math.round(u.maxHp) : "เกิดใหม่ " + Math.max(0, u.respawn).toFixed(0);
      const label = status.length ? hpText + " " + status.join(" ") : hpText;
      ctx.font = "600 12px Kanit, sans-serif";
      const width = Math.max(78, ctx.measureText(label).width + 12);
      ctx.fillStyle = "rgba(8, 12, 20, 0.9)";
      ctx.fillRect(bar.x - width / 2, bar.y, width, 22);
      ctx.fillStyle = u.side === 0 ? "#3ec6ff" : "#ff5d8f";
      ctx.fillRect(bar.x - width / 2, bar.y + 16, width * pct, 6);
      ctx.strokeStyle = u.side === 0 ? "#9be7ff" : "#ffb0c8";
      ctx.strokeRect(bar.x - width / 2, bar.y, width, 22);
      ctx.textAlign = "center";
      ctx.fillStyle = "#f4f7fb";
      ctx.fillText(label, bar.x, bar.y + 13);
    });
  }

  function drawFloat(ctx, w, h, f) {
    const p = project(f.x, f.z, w, h);
    ctx.globalAlpha = Math.max(0, 1 - f.t / 0.8);
    ctx.font = "700 18px Kanit, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, p.x, p.y - 78 + f.y);
    ctx.globalAlpha = 1;
  }

  function drawSlotHints(ctx, w, h) {
    slotRects(w, h).forEach((slot) => {
      ctx.strokeStyle = slot.row === "front" ? "rgba(120, 220, 255, 0.7)" : "rgba(255, 210, 120, 0.7)";
      ctx.lineWidth = 2;
      ctx.strokeRect(slot.x, slot.y, slot.w, slot.h);
      ctx.fillStyle = "#f4f7fb";
      ctx.font = "600 12px Kanit, sans-serif";
      ctx.textAlign = slot.row === "front" ? "left" : "right";
      const labelX = slot.row === "front" ? slot.x + slot.w + 6 : slot.x - 6;
      ctx.fillText(slot.row === "front" ? "แนวหน้า" : "ในฐาน", labelX, slot.y + 14);
    });
  }

  function slotRects(w, h) {
    const slots = [];
    for (let i = 0; i < 6; i++) {
      const row = i < 3 ? "front" : "back";
      const slot = i % 3;
      const x = row === "front" ? 4.2 : 1.55;
      const z = [-2.2, 0, 2.2][slot];
      const p = project(x, z, w, h);
      slots.push({ index: i, row, x: p.x - 32, y: p.y - 96, w: 64, h: 100 });
    }
    return slots;
  }

  global.DigiRender = { loadUnits, drawArena, slotRects, project };
})(window);
