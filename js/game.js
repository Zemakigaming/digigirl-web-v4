(function () {
  const canvas = document.getElementById("arena");
  const ctx = canvas.getContext("2d");
  const GHOST = "digigirl_arena_ghost_v4";
  let units = [];
  let byId = {};
  let screen = "title";
  let commander = 1;
  let mode = "arena";
  let round = 1;
  let gold = 10;
  let baseHp = 1500;
  let baseMax = 1500;
  let freeReroll = false;
  let shop = [];
  let board = [null, null, null, null, null, null];
  let bench = [];
  let selected = null;
  let battle = null;
  let enemyName = "คู่แข่ง";
  let room = null;
  let hint = "ลากยูนิตจากร้านหรือม้านั่งลงช่องบนกระดาน";
  let last = performance.now();
  let fps = 60;
  let drag = null;

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  window.addEventListener("resize", resize);
  resize();

  function income() { return commander === 3 ? 12 : commander === 2 ? 11 : 10; }
  function baseFor(r) { return 1500 + 250 * (r - 1); }
  function odds(r) {
    if (r <= 2) return [100, 0, 0, 0];
    if (r <= 4) return [75, 25, 0, 0];
    if (r <= 6) return [55, 35, 10, 0];
    if (r <= 8) return [40, 35, 20, 5];
    if (r <= 10) return [30, 30, 28, 12];
    return [25, 30, 27, 18];
  }
  function rollTier() {
    const o = odds(round);
    let roll = Math.floor(Math.random() * 100) + 1;
    let acc = 0;
    for (let i = 0; i < 4; i++) {
      acc += o[i];
      if (roll <= acc) return i + 1;
    }
    return 1;
  }
  function rollId() {
    const tier = rollTier();
    const pool = units.filter((u) => u.tier === tier);
    return pool[Math.floor(Math.random() * pool.length)].id;
  }
  function makeUnit(id) {
    return { id, level: 1, powMult: 1, hpMult: 1, frMult: 1, relic: "" };
  }

  function show(id, on) { document.getElementById(id).classList.toggle("hidden", !on); }

  function renderTitleLevels() {
    const box = document.getElementById("levels");
    box.innerHTML = "";
    [1, 2, 3].forEach((n) => {
      const b = document.createElement("button");
      b.textContent = "เลเวล " + n;
      if (commander === n) b.classList.add("on");
      b.onclick = () => { commander = n; renderTitleLevels(); };
      box.appendChild(b);
    });
    document.getElementById("levelNote").textContent =
      commander === 1 ? "ข้อเสนอ: เลเวล 1 ได้ 10 ทองต่อรอบ" :
      commander === 2 ? "ข้อเสนอ: เลเวล 2 ได้ 11 ทองต่อรอบ" :
      "ข้อเสนอ: เลเวล 3 ได้ 12 ทองต่อรอบ และรีโรลแรกของร้านฟรี";
  }

  function openShop() {
    screen = "shop";
    battle = null;
    show("title", false);
    show("play", true);
    document.getElementById("shopPanel").classList.remove("hidden");
    document.getElementById("bench").classList.remove("hidden");
    document.getElementById("info").classList.remove("hidden");
    document.getElementById("btnReroll").classList.remove("hidden");
    document.getElementById("btnSell").classList.remove("hidden");
    document.getElementById("btnFight").classList.remove("hidden");
    gold = income();
    freeReroll = commander === 3;
    const nextMax = baseFor(round);
    baseHp = Math.min(nextMax, baseHp + Math.max(0, nextMax - baseMax));
    baseMax = nextMax;
    if (mode === "room") aiShop();
    shop = [rollId(), rollId(), rollId(), rollId(), rollId()];
    drawShop();
  }

  function drawShop() {
    document.getElementById("hudLeft").innerHTML = "<b>" + (mode === "arena" ? "Arena" : "ห้อง " + room.code) + "</b><br>รอบ " + round + "/12";
    document.getElementById("hudMid").innerHTML = "ทอง " + gold + "<br>ผู้บัญชาการ " + commander;
    document.getElementById("hudRight").innerHTML = "ฐาน " + Math.round(baseHp) + "/" + Math.round(baseMax);
    document.getElementById("btnReroll").textContent = "รีโรล (" + (freeReroll ? 0 : 1) + ")";
    document.getElementById("hint").textContent = hint + (mode === "room" ? " · " + roomStatus() : "");
    const cards = document.getElementById("shopCards");
    cards.innerHTML = "";
    shop.forEach((id, i) => {
      if (!id) {
        const empty = document.createElement("div");
        empty.className = "card empty";
        empty.textContent = "ช่องว่าง";
        cards.appendChild(empty);
        return;
      }
      cards.appendChild(cardEl(byId[id], "shop", i));
    });
    const benchBox = document.getElementById("benchCards");
    benchBox.innerHTML = "";
    bench.forEach((u, i) => benchBox.appendChild(cardEl(byId[u.id], "bench", i, u)));
    if (selected && selected.where === "shop" && shop[selected.index]) drawInfo(byId[shop[selected.index]], 1);
    else if (selected && selected.where === "bench" && bench[selected.index]) drawInfo(byId[bench[selected.index].id], bench[selected.index].level);
    else if (selected && selected.where === "board" && board[selected.index]) drawInfo(byId[board[selected.index].id], board[selected.index].level);
    else drawInfo();
  }

  function cardEl(def, where, index, owned) {
    const el = document.createElement("div");
    el.className = "card";
    el.draggable = false;
    const img = document.createElement("img");
    img.src = "assets/units/" + def.id.toLowerCase().replace("-", "") + ".png";
    img.alt = def.th;
    const meta = document.createElement("div");
    meta.className = "meta";
    const lv = owned ? " LV" + owned.level : "";
    meta.innerHTML = "<div class='name'>" + def.th + lv + "</div>" +
      "<div class='type-" + def.type_key + "'>" + def.type + " · " + (def.row_key === "front" ? "แนวหน้า" : "แนวหลัง") + "</div>" +
      "<div>" + (where === "shop" ? def.cost + " ทอง" : "ลากเพื่อวาง") + "</div>";
    el.appendChild(img);
    el.appendChild(meta);
    el.addEventListener("pointerdown", (ev) => startDrag(ev, where, index, def));
    el.addEventListener("click", () => {
      selected = { where, index };
      hint = where === "shop" ? "เลือก " + def.th + " แล้วคลิกช่องบนกระดาน หรือลากลงช่อง" : def.th + " · " + def.role;
      drawInfo(def, owned ? owned.level : 1);
      drawShop();
    });
    return el;
  }

  function drawInfo(def, level) {
    const body = document.getElementById("infoBody");
    if (!def) { body.textContent = "เลือกหรือลากยูนิต"; return; }
    const mult = DigiCombat.levelMult(level || 1);
    body.innerHTML = "<b>" + def.th + " LV" + (level || 1) + "</b><br>" +
      def.row + " · " + def.type + "<br>" +
      "ระยะ " + def.range + " · ความไว " + def.spd + "<br>" +
      "FR " + def.fr + " · CD " + def.cd + "<br>" +
      "POW " + Math.round(def.pow * mult) + " · HP " + Math.round(def.hp * mult) + "<br>" +
      def.skill;
  }

  function startDrag(ev, where, index, def) {
    drag = { where, index, def, x: ev.clientX, y: ev.clientY };
    const ghost = document.getElementById("dragGhost");
    ghost.src = "assets/units/" + def.id.toLowerCase().replace("-", "") + ".png";
    ghost.style.display = "block";
    ghost.style.left = (ev.clientX - 36) + "px";
    ghost.style.top = (ev.clientY - 48) + "px";
    ev.preventDefault();
  }
  window.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    const ghost = document.getElementById("dragGhost");
    ghost.style.left = (ev.clientX - 36) + "px";
    ghost.style.top = (ev.clientY - 48) + "px";
  });
  window.addEventListener("pointerup", (ev) => {
    if (!drag) return;
    document.getElementById("dragGhost").style.display = "none";
    const slot = hitSlot(ev.clientX, ev.clientY);
    if (slot >= 0) dropOnSlot(slot);
    else if (overBench(ev.clientX, ev.clientY)) dropOnBench();
    drag = null;
  });

  function overBench(x, y) {
    const box = document.getElementById("bench").getBoundingClientRect();
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  }

  function dropOnBench() {
    if (!drag || drag.where !== "shop") return;
    buyToBench(drag.index);
  }

  function buyToBench(index) {
    const id = shop[index];
    if (!id) return;
    const def = byId[id];
    if (gold < def.cost) { hint = "ทองไม่พอ"; drawShop(); return; }
    if (bench.length >= 4) { hint = "ม้านั่งเต็ม"; drawShop(); return; }
    gold -= def.cost;
    bench.push(makeUnit(def.id));
    shop[index] = null;
    hint = "ซื้อ " + def.th + " ลงม้านั่ง";
    tryMerge();
    drawShop();
  }

  function hitSlot(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * (canvas.width / rect.width);
    const y = (clientY - rect.top) * (canvas.height / rect.height);
    const slots = DigiRender.slotRects(canvas.width, canvas.height);
    for (const s of slots) {
      if (x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) return s.index;
    }
    return -1;
  }

  function dropOnSlot(slot) {
    if (drag.where === "shop") {
      buyToSlot(drag.index, slot);
      return;
    }
    if (drag.where === "bench") {
      if (board[slot]) { hint = "ช่องนี้มีคนอยู่"; drawShop(); return; }
      board[slot] = bench[drag.index];
      bench.splice(drag.index, 1);
      tryMerge();
      drawShop();
      return;
    }
    if (drag.where === "board") {
      const tmp = board[slot];
      board[slot] = board[drag.index];
      board[drag.index] = tmp;
      drawShop();
    }
  }

  function buyToSlot(index, slot) {
    const id = shop[index];
    if (!id) return;
    const def = byId[id];
    if (gold < def.cost) { hint = "ทองไม่พอ"; drawShop(); return; }
    if (board[slot]) { hint = "ช่องนี้มีคนอยู่"; drawShop(); return; }
    gold -= def.cost;
    board[slot] = makeUnit(def.id);
    shop[index] = null;
    hint = "วาง " + def.th + " แล้ว";
    tryMerge();
    drawShop();
  }

  function tryMerge() {
    let changed = true;
    while (changed) {
      changed = mergeLevel(2, 2) || mergeLevel(1, 3);
    }
  }
  function ownedList() {
    const list = [];
    board.forEach((u, i) => { if (u) list.push({ where: "board", i, u }); });
    bench.forEach((u, i) => list.push({ where: "bench", i, u }));
    return list;
  }
  function mergeLevel(level, need) {
    const groups = {};
    ownedList().forEach((item) => {
      if (item.u.level !== level) return;
      (groups[item.u.id] ||= []).push(item);
    });
    for (const id of Object.keys(groups)) {
      const list = groups[id];
      if (list.length < need) continue;
      const used = list.slice(0, need);
      const keep = used.find((item) => item.where === "board") || used[0];
      const merged = { id, level: level + 1, powMult: 1, hpMult: 1, frMult: 1, relic: "" };
      const tier = byId[id].tier;
      if (tier === 1) { merged.hpMult = 1.08; merged.relic = "รวมประกาย"; }
      else if (tier === 2) { merged.powMult = 1.08; merged.relic = "รวมเสถียร"; }
      else if (tier === 3) { merged.frMult = 1.08; merged.relic = "รวมเร่ง"; }
      else { merged.powMult = 1.06; merged.hpMult = 1.06; merged.relic = "รวมต้นทาง"; }
      used.forEach((item) => {
        if (item.where === "board") board[item.i] = null;
      });
      bench = bench.filter((u) => !used.some((item) => item.where === "bench" && item.u === u));
      if (keep.where === "board") board[keep.i] = merged;
      else if (!place(merged)) bench.push(merged);
      hint = "รวม " + byId[id].th + " เป็น LV" + (level + 1) + " ได้ Relic " + merged.relic + " (ข้อเสนอ)";
      return true;
    }
    return false;
  }
  function place(unit) {
    for (let i = 0; i < 6; i++) if (!board[i]) { board[i] = unit; return true; }
    if (bench.length < 4) { bench.push(unit); return true; }
    return false;
  }

  function payload(src) {
    const out = [];
    src.forEach((u, i) => {
      if (!u) return;
      out.push({
        def: byId[u.id], level: u.level, row: i < 3 ? "front" : "back", slot: i % 3,
        powMult: u.powMult, hpMult: u.hpMult, frMult: u.frMult,
      });
    });
    return out;
  }
  function hasRestora(src) { return src.some((u) => u && u.id === "DG-206"); }

  function makeAiBoard(budget) {
    const b = [null, null, null, null, null, null];
    let left = budget;
    for (let n = 0; n < 16 && left >= 3; n++) {
      const id = rollId();
      const def = byId[id];
      if (def.cost > left) continue;
      const start = def.row_key === "front" ? 0 : 3;
      let placed = false;
      for (let i = 0; i < 3; i++) {
        if (!b[start + i]) { b[start + i] = makeUnit(id); placed = true; break; }
      }
      if (!placed) {
        for (let i = 0; i < 6; i++) if (!b[i]) { b[i] = makeUnit(id); placed = true; break; }
      }
      if (placed) left -= def.cost;
    }
    return b;
  }

  function startFight() {
    if (!board.some(Boolean)) { hint = "วางอย่างน้อย 1 ตัว"; drawShop(); return; }
    let enemyBoard;
    let enemyHp = baseMax;
    let enemyMax = baseMax;
    if (mode === "arena") {
      const ghost = loadGhost();
      enemyBoard = ghost && ghost.round === round ? ghost.board : makeAiBoard(8 + round * 4);
      enemyName = ghost && ghost.round === round ? "บอร์ดที่บันทึก" : "คู่แข่ง";
      localStorage.setItem(GHOST, JSON.stringify({ round, board }));
    } else {
      const foe = room.commanders.find((c, i) => i !== 0 && !c.dead);
      enemyBoard = foe ? foe.board : makeAiBoard(10);
      enemyName = foe ? foe.name : "คู่แข่ง";
      enemyHp = foe ? foe.hp : baseMax;
      enemyMax = foe ? foe.max : baseMax;
      room.foe = foe;
    }
    screen = "battle";
    document.getElementById("shopPanel").classList.add("hidden");
    document.getElementById("bench").classList.add("hidden");
    document.getElementById("info").classList.add("hidden");
    document.getElementById("btnReroll").classList.add("hidden");
    document.getElementById("btnSell").classList.add("hidden");
    document.getElementById("btnFight").classList.add("hidden");
    battle = DigiCombat.createBattle(payload(board), payload(enemyBoard), {
      playerHp: baseHp, playerMax: baseMax, enemyHp, enemyMax,
      playerRestora: hasRestora(board), enemyRestora: hasRestora(enemyBoard),
    });
  }

  function loadGhost() {
    try { return JSON.parse(localStorage.getItem(GHOST) || "null"); } catch (e) { return null; }
  }

  function finishBattle() {
    const result = battle.result;
    baseHp = result.playerHp;
    if (mode === "room") resolveRoom(result);
    const title = result.winner === 0 ? "ชนะรอบนี้" : result.winner < 0 ? "เสมอ" : "แพ้รอบนี้";
    openModal(title, "ฐานคุณเหลือ " + Math.round(result.playerHp) + " · ฐานศัตรูเหลือ " + Math.round(result.enemyHp) + " · ดาเมจฐานที่คุณทำ " + Math.round(result.playerDealt), afterResult);
  }

  function afterResult() {
    if (baseHp <= 0 || round >= 12 || (mode === "room" && aliveCount() <= 1)) {
      const won = baseHp > 0 && (round >= 12 || (mode === "room" && aliveCount() <= 1));
      screen = "end";
      show("play", false);
      openModal(won ? "จบรัน คุณผ่านรอบนี้" : "จบรัน ฐานพัง", "รอบที่ไปถึง " + round, () => location.reload());
      return;
    }
    round += 1;
    openShop();
  }

  function openModal(title, body, fn) {
    document.getElementById("modal").classList.add("show");
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").textContent = body;
    document.getElementById("modalOk").onclick = () => {
      document.getElementById("modal").classList.remove("show");
      fn();
    };
  }

  function startRoom() {
    mode = "room";
    round = 1;
    baseHp = 1500;
    baseMax = 1500;
    board = [null, null, null, null, null, null];
    bench = [];
    const names = ["คุณ", "มิ้นท์", "เรย์", "โนอา", "คิระ", "ลูน่า", "เซน", "อาริ"];
    room = {
      code: "DG" + String(Math.floor(1000 + Math.random() * 9000)),
      commanders: names.map((name, i) => ({ name, dead: false, hp: 1500, max: 1500, board: makeAiBoard(i === 0 ? 0 : 10) })),
    };
    room.commanders[0].board = board;
    hint = "ห้องในเครื่อง รหัส " + room.code + " ยังไม่เชื่อมต่อออนไลน์";
    openShop();
  }
  function roomStatus() {
    return room.commanders.map((c) => c.name + " " + (c.dead ? "ตกรอบ" : Math.round(c.hp))).join(" · ");
  }
  function aliveCount() { return room.commanders.filter((c) => !c.dead).length; }
  function aiShop() {
    room.commanders.forEach((c, i) => {
      if (i === 0 || c.dead) return;
      const nextMax = baseFor(round);
      c.hp = Math.min(nextMax, c.hp + Math.max(0, nextMax - c.max));
      c.max = nextMax;
      c.board = makeAiBoard(8 + round * 4);
    });
  }
  function resolveRoom(result) {
    room.commanders[0].hp = result.playerHp;
    if (room.foe) room.foe.hp = result.enemyHp;
    const others = room.commanders.filter((c, i) => i !== 0 && !c.dead && c !== room.foe);
    for (let i = 0; i + 1 < others.length; i += 2) {
      const sim = DigiCombat.simulate(payload(others[i].board), payload(others[i + 1].board), {
        playerHp: others[i].hp, playerMax: others[i].max, enemyHp: others[i + 1].hp, enemyMax: others[i + 1].max,
        playerRestora: hasRestora(others[i].board), enemyRestora: hasRestora(others[i + 1].board),
      });
      others[i].hp = sim.playerHp;
      others[i + 1].hp = sim.enemyHp;
    }
    room.commanders.forEach((c) => { if (c.hp <= 0) c.dead = true; });
  }

  function shopFigures() {
    const figs = [];
    board.forEach((u, i) => {
      if (!u) return;
      figs.push({
        id: u.id,
        row: i < 3 ? "front" : "back",
        x: i < 3 ? 4.2 : 1.55,
        z: [-2.2, 0, 2.2][i % 3],
      });
    });
    return figs;
  }

  canvas.addEventListener("pointerdown", (ev) => {
    if (screen !== "shop") return;
    const slot = hitSlot(ev.clientX, ev.clientY);
    if (slot < 0) return;
    if (!board[slot] && selected && selected.where === "shop") {
      buyToSlot(selected.index, slot);
      selected = null;
      return;
    }
    if (!board[slot] && selected && selected.where === "bench" && bench[selected.index]) {
      board[slot] = bench[selected.index];
      bench.splice(selected.index, 1);
      selected = null;
      tryMerge();
      drawShop();
      return;
    }
    if (board[slot]) {
      const def = byId[board[slot].id];
      selected = { where: "board", index: slot };
      drawInfo(def, board[slot].level);
      startDrag(ev, "board", slot, def);
    }
  });

  document.getElementById("btnArena").onclick = () => {
    mode = "arena";
    round = 1;
    baseHp = 1500;
    baseMax = 1500;
    board = [null, null, null, null, null, null];
    bench = [];
    openShop();
  };
  document.getElementById("btnRoom").onclick = startRoom;
  document.getElementById("btnMenu").onclick = () => location.reload();
  document.getElementById("btnReroll").onclick = () => {
    const cost = freeReroll ? 0 : 1;
    if (gold < cost) { hint = "ทองไม่พอ"; drawShop(); return; }
    gold -= cost;
    freeReroll = false;
    shop = [rollId(), rollId(), rollId(), rollId(), rollId()];
    hint = "รีโรลร้านแล้ว";
    drawShop();
  };
  document.getElementById("btnSell").onclick = () => {
    if (!selected || selected.where === "shop") { hint = "เลือกยูนิตบนกระดานหรือม้านั่ง"; drawShop(); return; }
    const unit = selected.where === "board" ? board[selected.index] : bench[selected.index];
    if (!unit) return;
    const copies = unit.level === 1 ? 1 : unit.level === 2 ? 3 : 6;
    const value = Math.floor(byId[unit.id].cost * copies * 0.5);
    gold += value;
    if (selected.where === "board") board[selected.index] = null;
    else bench.splice(selected.index, 1);
    selected = null;
    hint = "ขายได้ " + value + " ทอง";
    drawShop();
  };
  document.getElementById("btnFight").onclick = startFight;

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    fps = fps * 0.9 + (1 / Math.max(dt, 0.001)) * 0.1;
    last = now;
    if (screen === "battle" && battle && !battle.finished) {
      DigiCombat.step(battle, dt);
      document.getElementById("hudLeft").innerHTML = "<b>ฐานคุณ</b><br>" + Math.round(battle.bases[0].hp);
      document.getElementById("hudMid").innerHTML = battle.time < 45 ? "เวลา " + Math.ceil(45 - battle.time) : "หมดเวลา ฐานลดลง";
      document.getElementById("hudRight").innerHTML = "<b>ฐาน " + enemyName + "</b><br>" + Math.round(battle.bases[1].hp);
      document.getElementById("hint").textContent = battle.log || "แนวหน้ากำลังเข้าปะทะ";
      if (battle.finished) finishBattle();
    }
    const w = canvas.width;
    const h = canvas.height;
    if (screen === "title") DigiRender.drawArena(ctx, w, h, null, titleCast(), "title");
    else if (screen === "shop") DigiRender.drawArena(ctx, w, h, null, shopFigures(), "shop");
    else DigiRender.drawArena(ctx, w, h, battle, null, "battle");
    requestAnimationFrame(frame);
  }

  function titleCast() {
    return [
      { id: "DG-101", row: "front", x: 8.4, z: -2.2 },
      { id: "DG-103", row: "front", x: 10.2, z: 0 },
      { id: "DG-105", row: "front", x: 8.4, z: 2.2 },
      { id: "DG-102", row: "back", x: 1.55, z: 0 },
    ];
  }

  window.__digi = {
    fps: () => fps,
    screen: () => screen,
    buyFirstTo: (slot) => {
      const index = shop.findIndex(Boolean);
      if (index >= 0) buyToSlot(index, slot);
    },
    addGold: (n) => { gold += n; drawShop(); },
    buyBench: () => buyToBench(0),
    reroll: () => document.getElementById("btnReroll").click(),
    sellSelected: () => document.getElementById("btnSell").click(),
    selectBench: (i) => { selected = { where: "bench", index: i }; },
    fight: () => startFight(),
    startArena: () => document.getElementById("btnArena").click(),
    startRoom: () => document.getElementById("btnRoom").click(),
    setShop: (ids) => { shop = ids.slice(); drawShop(); },
    state: () => ({ screen, gold, round, board, bench, shop, baseHp, baseMax, battle, mode, room }),
  };

  fetch("units.json").then((r) => r.json()).then((data) => {
    units = data.units;
    units.forEach((u) => { byId[u.id] = u; });
    return DigiRender.loadUnits(units);
  }).then(() => {
    renderTitleLevels();
    requestAnimationFrame(frame);
  });
})();
