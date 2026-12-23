/* Digigirl game v5: shop, flexible 6-unit formation, Arena and local room. */
(function () {
  const canvas = document.getElementById("arena");
  const ctx = canvas.getContext("2d");
  const C = DigiCombat;
  const GHOST = "digigirl_arena_ghost_v5";
  const CELLS = 12;
  const MAX_ON_BOARD = C.MAX_UNITS;
  // PROPOSAL (Batomon-style run): 10 lives, a loss costs 1 life in rounds 1-2, 2 in rounds 3-4, 3 from round 5. 10 wins ends the run.
  const START_LIVES = 10;
  const WIN_TARGET = 10;
  function lossCost(r) { return r <= 2 ? 1 : r <= 4 ? 2 : 3; }
  let units = [];
  let byId = {};
  let screen = "title";
  let commander = 1;
  let mode = "arena";
  let round = 1;
  let gold = 10;
  let lives = START_LIVES;
  let wins = 0;
  let freeReroll = false;
  let shop = [];
  let locked = [false, false, false, false, false];
  let paused = false;
  let board = emptyBoard();
  let bench = [];
  let selected = null;
  let battle = null;
  let endHold = 0;
  let enemyName = "คู่แข่ง";
  let room = null;
  let hint = "ลากยูนิตลงช่องแนวหน้าหรือหลังฐาน วางได้รวม 6 ตัว แบ่งหน้าหลังได้อิสระ";
  let hover = -1;
  let last = performance.now();
  let fps = 60;
  let drag = null;
  let speed = 1;

  function emptyBoard() { return new Array(CELLS).fill(null); }
  function cellRow(i) { return i < 6 ? "front" : "back"; }
  function boardCount(b) { return (b || board).filter(Boolean).length; }
  function rowCount(b, row) { return (b || board).filter((u, i) => u && cellRow(i) === row).length; }

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  window.addEventListener("resize", resize);
  resize();

  function income() { return commander === 3 ? 12 : commander === 2 ? 11 : 10; }
  function baseFor(r) { return C.baseFor(r); }
  function odds(r) {
    if (r <= 2) return [100, 0, 0, 0];
    if (r <= 4) return [75, 25, 0, 0];
    if (r <= 6) return [55, 35, 10, 0];
    if (r <= 8) return [40, 35, 20, 5];
    if (r <= 10) return [30, 30, 28, 12];
    return [25, 30, 27, 18];
  }
  function rollTier(r) {
    const o = odds(r || round);
    const roll = Math.floor(Math.random() * 100) + 1;
    let acc = 0;
    for (let i = 0; i < 4; i++) {
      acc += o[i];
      if (roll <= acc) return i + 1;
    }
    return 1;
  }
  function rollId(r) {
    const tier = rollTier(r);
    const pool = units.filter((u) => u.tier === tier);
    return pool[Math.floor(Math.random() * pool.length)].id;
  }
  function makeUnit(id, level) {
    return { id, level: level || 1, powMult: 1, hpMult: 1, frMult: 1, relic: "" };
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
      commander === 1 ? "ข้อเสนอ: ผู้บัญชาการเลเวล 1 ได้ 10 ทองต่อรอบ" :
      commander === 2 ? "ข้อเสนอ: ผู้บัญชาการเลเวล 2 ได้ 11 ทองต่อรอบ" :
      "ข้อเสนอ: ผู้บัญชาการเลเวล 3 ได้ 12 ทองต่อรอบ และรีโรลแรกของร้านฟรี";
  }

  function setShopUi(on) {
    ["shopPanel", "bench", "info", "btnReroll", "btnSell", "btnFight"].forEach((id) => show(id, on));
    show("btnSpeed", !on);
    show("btnPause", !on);
    show("odds", on);
  }

  function openShop() {
    screen = "shop";
    battle = null;
    show("title", false);
    show("play", true);
    setShopUi(true);
    gold = income();
    freeReroll = commander === 3;
    if (mode === "room") aiShop();
    rollShop();
    drawShop();
  }
  // Locked (frozen) slots survive rerolls and carry into the next round until bought or unlocked.
  function rollShop() {
    const next = [];
    for (let i = 0; i < 5; i++) {
      if (locked[i] && shop[i]) next.push(shop[i]);
      else { locked[i] = false; next.push(rollId()); }
    }
    shop = next;
  }
  function toggleLock(i) {
    if (!shop[i]) return;
    locked[i] = !locked[i];
    hint = (locked[i] ? "ล็อก " : "ปลดล็อก ") + byId[shop[i]].th + (locked[i] ? " ช่องนี้จะไม่ถูกรีโรลและอยู่ถึงรอบหน้า" : "");
    drawShop();
  }
  function mergeBadge(id) {
    let l1 = 0, l2 = 0, l3 = 0;
    ownedList().forEach((it) => { if (it.u.id === id) { if (it.u.level === 1) l1++; else if (it.u.level === 2) l2++; else l3++; } });
    if (l1 === 2 && l2 >= 1) return { text: "รวม LV3!", cls: "hot" };
    if (l1 === 2) return { text: "รวม LV2!", cls: "hot" };
    if (l1 === 1) return { text: "มี 1 · ต้อง 3", cls: "" };
    if (l2 >= 1) return { text: "มี LV2 · ต้อง 3 ตัวใหม่", cls: "" };
    if (l3 >= 1) return { text: "มี LV3 แล้ว", cls: "" };
    return null;
  }
  function oddsText() {
    const o = odds(round);
    return o.map((p, i) => "<span class='t" + (i + 1) + (p ? "" : " zero") + "'>ระดับ" + (i + 1) + " " + p + "%</span>").join("");
  }

  function hudRun() {
    return "ชนะ " + wins + "/" + WIN_TARGET + " · ชีวิต " + lives + "/" + START_LIVES;
  }
  function drawShop() {
    const nF = rowCount(board, "front"), nB = rowCount(board, "back");
    document.getElementById("hudLeft").innerHTML = "<b>" + (mode === "arena" ? "Arena" : "ห้อง " + room.code) + "</b> · รอบ " + round + "<br>" + hudRun();
    document.getElementById("hudMid").innerHTML = "ทอง " + gold + " · ผู้บัญชาการ " + commander + "<br>แพ้รอบนี้เสีย " + lossCost(round) + " ชีวิต";
    document.getElementById("hudRight").innerHTML = "<b>กระดาน " + boardCount() + "/" + MAX_ON_BOARD + "</b> · หน้า " + nF + " หลัง " + nB + "<br>ฐานรอบนี้ " + baseFor(round) + " HP";
    document.getElementById("btnReroll").textContent = "รีโรล (" + (freeReroll ? 0 : 1) + " ทอง)";
    document.getElementById("hint").textContent = hint;
    document.getElementById("odds").innerHTML = oddsText();
    const roomBox = document.getElementById("roomStatus");
    roomBox.classList.toggle("hidden", mode !== "room");
    if (mode === "room") roomBox.innerHTML = roomStatus();
    const cards = document.getElementById("shopCards");
    cards.innerHTML = "";
    shop.forEach((id, i) => {
      if (!id) {
        const empty = document.createElement("div");
        empty.className = "card empty";
        empty.textContent = "ซื้อแล้ว";
        cards.appendChild(empty);
        return;
      }
      const el = cardEl(byId[id], "shop", i);
      if (locked[i]) el.classList.add("locked");
      const badge = mergeBadge(id);
      if (badge) {
        const b = document.createElement("div");
        b.className = "badge " + badge.cls;
        b.textContent = badge.text;
        el.querySelector(".meta").appendChild(b);
      }
      const lock = document.createElement("button");
      lock.className = "lock" + (locked[i] ? " on" : "");
      lock.textContent = locked[i] ? "ปลดล็อก" : "ล็อก";
      lock.title = locked[i] ? "ปลดล็อกช่องนี้" : "ล็อกช่องนี้ไว้ ไม่ถูกรีโรล และอยู่ถึงรอบหน้า";
      lock.addEventListener("pointerdown", (ev) => { ev.stopPropagation(); });
      lock.addEventListener("click", (ev) => { ev.stopPropagation(); toggleLock(i); });
      el.appendChild(lock);
      cards.appendChild(el);
    });
    const benchBox = document.getElementById("benchCards");
    benchBox.innerHTML = "";
    bench.forEach((u, i) => benchBox.appendChild(cardEl(byId[u.id], "bench", i, u)));
    for (let i = bench.length; i < 4; i++) {
      const empty = document.createElement("div");
      empty.className = "card empty";
      empty.textContent = "ว่าง";
      benchBox.appendChild(empty);
    }
    if (selected && selected.where === "shop" && shop[selected.index]) drawInfo(byId[shop[selected.index]], 1);
    else if (selected && selected.where === "bench" && bench[selected.index]) drawInfo(byId[bench[selected.index].id], bench[selected.index].level, bench[selected.index]);
    else if (selected && selected.where === "board" && board[selected.index]) drawInfo(byId[board[selected.index].id], board[selected.index].level, board[selected.index], cellRow(selected.index));
    else drawInfo();
  }

  function cardEl(def, where, index, owned) {
    const el = document.createElement("div");
    el.className = "card" + (selected && selected.where === where && selected.index === index ? " sel" : "");
    const img = document.createElement("img");
    img.src = "assets/units/" + def.id.toLowerCase().replace("-", "") + ".png";
    img.alt = def.th;
    const meta = document.createElement("div");
    meta.className = "meta";
    const lv = owned ? " LV" + owned.level : "";
    meta.innerHTML = "<div class='name'>" + def.th + lv + "</div>" +
      "<div><span class='type-" + def.type_key + "'>" + def.type + "</span> · ระดับ " + def.tier + " · แนะนำ" + (def.row_key === "front" ? "หน้า" : "หลัง") + "</div>" +
      "<div class='sp'>" + (def.special_th || "") + "</div>" +
      "<div>" + (where === "shop" ? "<b>" + def.cost + " ทอง</b>" : "ลากลงช่อง") + "</div>";
    el.appendChild(img);
    el.appendChild(meta);
    el.addEventListener("pointerdown", (ev) => startDrag(ev, where, index, def));
    return el;
  }

  function drawInfo(def, level, owned, placedRow) {
    const body = document.getElementById("infoBody");
    if (!def) { body.innerHTML = "เลือกหรือลากยูนิต<br><span class='dim'>ทุกตัววางได้ทั้งแนวหน้าและหลังฐาน แนวหน้าตีแรง x" + C.FRONT_MULT + " หลังฐานไม่โดนตีปกติ และช่วยฐานกันดาเมจ " + Math.round(C.GARRISON * 100) + "% ต่อตัว (สูงสุด " + Math.round(C.GARRISON_CAP * 100) + "%)</span>"; return; }
    const mult = C.levelMult(level || 1);
    const pm = owned ? owned.powMult || 1 : 1;
    const hm = owned ? owned.hpMult || 1 : 1;
    const pow = def.pow * mult * pm;
    body.innerHTML = "<b>" + def.th + " (" + def.en + ") LV" + (level || 1) + "</b><br>" +
      "<span class='type-" + def.type_key + "'>" + def.type + "</span> · " + def.tierLabel + " · แนะนำ" + def.row + "<br>" +
      (placedRow ? "วางอยู่: " + (placedRow === "front" ? "แนวหน้า" : "หลังฐาน") + "<br>" : "") +
      "POW แนวหน้า " + Math.round(pow * C.FRONT_MULT) + " · หลังฐาน " + Math.round(pow) + "<br>" +
      "HP " + Math.round(def.hp * mult * hm) + " · FR " + def.fr + " · ระยะ " + def.range + " · ความไว " + def.spd + " · CD " + def.cd + "<br>" +
      "<div class='skill'><b>" + (def.special_th || "ความสามารถ") + "</b><br>" + def.skill + "</div>";
  }

  function startDrag(ev, where, index, def) {
    selected = { where, index };
    drag = { where, index, def, x: ev.clientX, y: ev.clientY, moved: false };
    const ghost = document.getElementById("dragGhost");
    ghost.src = "assets/units/" + def.id.toLowerCase().replace("-", "") + ".png";
    ev.preventDefault();
  }
  window.addEventListener("pointermove", (ev) => {
    if (screen === "shop") {
      const h = hitCell(ev.clientX, ev.clientY);
      hover = drag ? h : -1;
    }
    if (!drag) return;
    if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) > 6) drag.moved = true;
    const ghost = document.getElementById("dragGhost");
    if (drag.moved) ghost.style.display = "block";
    ghost.style.left = (ev.clientX - 36) + "px";
    ghost.style.top = (ev.clientY - 48) + "px";
  });
  window.addEventListener("pointerup", (ev) => {
    if (!drag) return;
    document.getElementById("dragGhost").style.display = "none";
    const d = drag;
    drag = null;
    hover = -1;
    if (!d.moved) {
      // a click selects; a later click on a cell places
      hint = d.where === "shop" ? "เลือก " + d.def.th + " แล้วคลิกช่องบนกระดาน หรือลากลงช่อง" : d.def.th + " · " + d.def.role;
      if (d.where === "board") hint = d.def.th + " · ลากไปช่องอื่นเพื่อย้ายแถว หรือลากลงม้านั่ง";
      drawShop();
      return;
    }
    const cell = hitCell(ev.clientX, ev.clientY);
    if (cell >= 0) dropOnCell(d, cell);
    else if (overBench(ev.clientX, ev.clientY)) dropOnBench(d);
    else if (overShop(ev.clientX, ev.clientY) && d.where !== "shop") { selected = { where: d.where, index: d.index }; sellSelected(); }
    drawShop();
  });

  function overBox(id, x, y) {
    const box = document.getElementById(id).getBoundingClientRect();
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  }
  function overBench(x, y) { return overBox("bench", x, y); }
  function overShop(x, y) { return overBox("shopPanel", x, y); }

  function dropOnBench(d) {
    if (d.where === "shop") { buyToBench(d.index); return; }
    if (d.where === "board") {
      if (bench.length >= 4) { hint = "ม้านั่งเต็ม (4 ช่อง)"; return; }
      bench.push(board[d.index]);
      board[d.index] = null;
      selected = null;
      hint = "ย้ายลงม้านั่งแล้ว";
    }
  }

  function buyToBench(index) {
    const id = shop[index];
    if (!id) return;
    const def = byId[id];
    if (gold < def.cost) { hint = "ทองไม่พอ"; drawShop(); return; }
    if (bench.length >= 4 && !wouldMerge(id)) { hint = "ม้านั่งเต็ม"; drawShop(); return; }
    gold -= def.cost;
    bench.push(makeUnit(def.id));
    shop[index] = null;
    locked[index] = false;
    selected = null;
    hint = "ซื้อ " + def.th + " ลงม้านั่ง";
    tryMerge();
    drawShop();
  }
  function wouldMerge(id) {
    return ownedList().filter((it) => it.u.id === id && it.u.level === 1).length >= 2;
  }

  function hitCell(clientX, clientY) {
    if (screen !== "shop") return -1;
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * (canvas.width / rect.width);
    const y = (clientY - rect.top) * (canvas.height / rect.height);
    const cells = DigiRender.cellRects(canvas.width, canvas.height);
    for (const s of cells) {
      if (x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) return s.index;
    }
    return -1;
  }
  function hitBoardUnit(clientX, clientY) {
    const c = hitCell(clientX, clientY);
    if (c >= 0 && board[c]) return c;
    // also allow grabbing a unit by its body
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * (canvas.width / rect.width);
    const y = (clientY - rect.top) * (canvas.height / rect.height);
    const cam = DigiRender.camera(canvas.width, canvas.height, "shop");
    let best = -1, bestZ = -99;
    board.forEach((u, i) => {
      if (!u) return;
      const p = DigiRender.cellPos(i);
      const s = DigiRender.project(p.x, p.z, canvas.width, canvas.height, "shop");
      const hw = cam.ppm * 0.45;
      if (x >= s.x - hw && x <= s.x + hw && y >= s.y - cam.unitH && y <= s.y && p.z > bestZ) { best = i; bestZ = p.z; }
    });
    return best;
  }

  function dropOnCell(d, cell) {
    if (d.where === "shop") { buyToCell(d.index, cell); return; }
    if (d.where === "bench") {
      const unit = bench[d.index];
      if (!unit) return;
      if (board[cell]) {
        const tmp = board[cell];
        board[cell] = unit;
        bench[d.index] = tmp;
      } else {
        if (boardCount() >= MAX_ON_BOARD) { hint = "กระดานเต็ม " + MAX_ON_BOARD + "/" + MAX_ON_BOARD + " ย้ายตัวบนกระดานลงม้านั่งก่อน"; return; }
        board[cell] = unit;
        bench.splice(d.index, 1);
      }
      selected = { where: "board", index: cell };
      hint = "วาง " + byId[unit.id].th + " ที่" + (cellRow(cell) === "front" ? "แนวหน้า" : "หลังฐาน");
      tryMerge();
      return;
    }
    if (d.where === "board") {
      const tmp = board[cell];
      board[cell] = board[d.index];
      board[d.index] = tmp;
      selected = { where: "board", index: cell };
      hint = "ย้าย " + byId[board[cell].id].th + " ไป" + (cellRow(cell) === "front" ? "แนวหน้า" : "หลังฐาน");
    }
  }

  function buyToCell(index, cell) {
    const id = shop[index];
    if (!id) return;
    const def = byId[id];
    if (gold < def.cost) { hint = "ทองไม่พอ"; return; }
    const merges = wouldMerge(id);
    if (board[cell] && !merges) { hint = "ช่องนี้มีตัวอยู่แล้ว"; return; }
    if (!board[cell] && boardCount() >= MAX_ON_BOARD && !merges) { hint = "กระดานเต็ม " + MAX_ON_BOARD + "/" + MAX_ON_BOARD + " ซื้อลงม้านั่งแทน"; return; }
    gold -= def.cost;
    if (!board[cell] && boardCount() < MAX_ON_BOARD) board[cell] = makeUnit(def.id);
    else bench.push(makeUnit(def.id));
    shop[index] = null;
    locked[index] = false;
    selected = null;
    hint = "วาง " + def.th + " ที่" + (cellRow(cell) === "front" ? "แนวหน้า" : "หลังฐาน");
    tryMerge();
  }

  function tryMerge() {
    let changed = true;
    while (changed) changed = mergeLevel(2, 2) || mergeLevel(1, 3);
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
      used.forEach((item) => { if (item.where === "board") board[item.i] = null; });
      bench = bench.filter((u) => !used.some((item) => item.where === "bench" && item.u === u));
      if (keep.where === "board") board[keep.i] = merged;
      else if (!place(merged, board)) bench.push(merged);
      selected = null;
      hint = "รวม " + byId[id].th + " เป็น LV" + (level + 1) + " ได้ Relic " + merged.relic + " (ข้อเสนอ)";
      return true;
    }
    return false;
  }
  function place(unit, b) {
    if (boardCount(b) >= MAX_ON_BOARD) return false;
    const pref = byId[unit.id].row_key === "front" ? 0 : 6;
    for (let k = 0; k < CELLS; k++) {
      const i = (pref + k) % CELLS;
      if (!b[i]) { b[i] = unit; return true; }
    }
    return false;
  }

  function payload(src) {
    const out = [];
    src.forEach((u, i) => {
      if (!u) return;
      const c = DigiRender.cellPos(i);
      out.push({ def: byId[u.id], level: u.level, row: c.row, col: c.col, slot: c.lane, powMult: u.powMult, hpMult: u.hpMult, frMult: u.frMult });
    });
    return out;
  }
  function hasRestora(src) { return src.some((u) => u && u.id === "DG-206"); }

  // AI boards pick a flexible front/back split, then fill rows with units that prefer that row first.
  const AI_FORMS = [[3, 3, 26], [4, 2, 24], [2, 4, 14], [5, 1, 12], [6, 0, 10], [1, 5, 14]];
  function aiForm() {
    let t = Math.random() * 100;
    for (const f of AI_FORMS) { if (t < f[2]) return f; t -= f[2]; }
    return AI_FORMS[0];
  }
  function makeAiBoard(budget, r) {
    const rr = r || round;
    const f = aiForm();
    const picks = [];
    let left = budget;
    for (let n = 0; n < 30 && left >= 3 && picks.length < MAX_ON_BOARD; n++) {
      const id = rollId(rr);
      const def = byId[id];
      if (def.cost > left) continue;
      const lvRoll = Math.random();
      const p2 = Math.min(0.5, 0.07 * Math.max(0, rr - 2));
      const level = rr >= 9 && lvRoll < 0.06 ? 3 : lvRoll < p2 ? 2 : 1;
      picks.push(makeUnit(id, level));
      left -= def.cost;
    }
    const b = emptyBoard();
    const wantF = Math.min(f[0], picks.length);
    const fronts = picks.filter((u) => byId[u.id].row_key === "front").concat(picks.filter((u) => byId[u.id].row_key !== "front"));
    const chosenF = fronts.slice(0, wantF);
    const rest = picks.filter((u) => !chosenF.includes(u));
    chosenF.forEach((u, i) => { b[i] = u; });
    rest.forEach((u, i) => { b[6 + i] = u; });
    return b;
  }

  function startFight() {
    if (!board.some(Boolean)) { hint = "วางอย่างน้อย 1 ตัว"; drawShop(); return; }
    let enemyBoard;
    if (mode === "arena") {
      const ghost = loadGhost();
      const use = ghost && ghost.round === round && ghost.board && ghost.board.length === CELLS;
      enemyBoard = use ? ghost.board : makeAiBoard(8 + round * 4);
      enemyName = use ? "บอร์ดที่บันทึก" : "คู่แข่ง";
      localStorage.setItem(GHOST, JSON.stringify({ round, board }));
    } else {
      const foe = nextFoe();
      enemyBoard = foe.board;
      enemyName = foe.name;
      room.foe = foe;
    }
    const max = baseFor(round);
    screen = "battle";
    setShopUi(false);
    show("roomStatus", false);
    selected = null;
    endHold = 0;
    paused = false;
    document.getElementById("btnPause").textContent = "หยุดชั่วคราว";
    document.getElementById("btnPause").classList.remove("primary");
    battle = C.createBattle(payload(board), payload(enemyBoard), {
      playerHp: max, playerMax: max, enemyHp: max, enemyMax: max,
      playerRestora: hasRestora(board), enemyRestora: hasRestora(enemyBoard),
    });
    document.getElementById("hint").textContent = "แนวหน้ากำลังเข้าปะทะ";
  }

  function loadGhost() {
    try { return JSON.parse(localStorage.getItem(GHOST) || "null"); } catch (e) { return null; }
  }

  function finishBattle() {
    const result = battle.result;
    let lost = 0;
    if (result.winner === 0) wins += 1;
    else if (result.winner === 1) { lost = lossCost(round); lives = Math.max(0, lives - lost); }
    if (mode === "room") resolveRoom(result, lost);
    const title = result.winner === 0 ? "ชนะรอบนี้" : result.winner < 0 ? "เสมอ" : "แพ้รอบนี้";
    const how = result.enemyHp <= 0 && result.winner === 0 ? "ฐานศัตรูแตก" : result.playerHp <= 0 && result.winner === 1 ? "ฐานคุณแตก" : "หมดเวลา ตัดสินจาก HP ฐานที่เหลือเป็น %";
    const body = how + "\nฐานคุณ " + Math.round(result.playerHp) + "/" + Math.round(battle.bases[0].max) +
      " · ฐานศัตรู " + Math.round(result.enemyHp) + "/" + Math.round(battle.bases[1].max) +
      "\nเวลา " + result.time.toFixed(0) + " วิ" + (lost ? " · เสีย " + lost + " ชีวิต" : "") + "\n" + hudRun();
    openModal(title, body, afterResult, recapHtml());
  }
  // Post-battle damage meter for the player's units (clone damage counts for its owner).
  function recapHtml() {
    const rows = [];
    battle.units.forEach((u) => {
      if (u.side === 0 && !u.clone) rows.push({ u, dmgU: u.dmgUnits, dmgB: u.dmgBase, heal: u.healDone, deaths: u.deaths, casts: u.casts });
    });
    battle.units.forEach((u) => {
      if (u.side !== 0 || !u.clone) return;
      const row = rows.find((r) => r.u.id === u.id && r.u.slot === u.slot) || rows.find((r) => r.u.id === u.id);
      if (row) { row.dmgU += u.dmgUnits; row.dmgB += u.dmgBase; }
    });
    const top = Math.max(1, ...rows.map((r) => r.dmgU + r.dmgB + r.heal));
    const tr = rows.sort((a, b) => (b.dmgU + b.dmgB + b.heal) - (a.dmgU + a.dmgB + a.heal)).map((r) => {
      const total = r.dmgU + r.dmgB + r.heal;
      return "<tr><td class='nm'>" + r.u.def.th + " LV" + r.u.level + "</td><td>" + (r.u.row === "front" ? "หน้า" : "หลัง") + "</td>" +
        "<td>" + Math.round(r.dmgU) + "</td><td>" + Math.round(r.dmgB) + "</td><td>" + Math.round(r.heal) + "</td><td>" + r.deaths + "</td><td>" + r.casts + "</td>" +
        "<td class='barc'><div class='bar' style='width:" + Math.round(100 * total / top) + "%'></div></td></tr>";
    }).join("");
    return "<table class='recap'><thead><tr><th>ยูนิตของคุณ</th><th>แถว</th><th>ดาเมจยูนิต</th><th>ดาเมจฐาน</th><th>ฮีล</th><th>ตาย</th><th>สกิล</th><th></th></tr></thead><tbody>" + tr + "</tbody></table>";
  }

  function afterResult() {
    const roomOver = mode === "room" && (room.commanders[0].dead || aliveCount() <= 1);
    if (lives <= 0 || wins >= WIN_TARGET || roomOver) {
      const won = lives > 0 && (wins >= WIN_TARGET || (mode === "room" && aliveCount() <= 1 && !room.commanders[0].dead));
      screen = "end";
      show("play", false);
      openModal(won ? "จบรัน คุณชนะ" : "จบรัน ชีวิตหมด", "ไปถึงรอบ " + round + " · " + hudRun(), () => location.reload());
      return;
    }
    round += 1;
    openShop();
  }

  function openModal(title, body, fn, extraHtml) {
    document.getElementById("modal").classList.add("show");
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").textContent = body;
    document.getElementById("modalExtra").innerHTML = extraHtml || "";
    document.getElementById("modalOk").onclick = () => {
      document.getElementById("modal").classList.remove("show");
      fn();
    };
  }

  function startRun(m) {
    mode = m;
    round = 1;
    lives = START_LIVES;
    wins = 0;
    board = emptyBoard();
    bench = [];
    shop = [];
    locked = [false, false, false, false, false];
    room = null;
    if (m === "room") {
      const names = ["คุณ", "มิ้นท์", "เรย์", "โนอา", "คิระ", "ลูน่า", "เซน", "อาริ"];
      room = {
        code: "DG" + String(Math.floor(1000 + Math.random() * 9000)),
        commanders: names.map((name) => ({ name, dead: false, lives: START_LIVES, wins: 0, board: emptyBoard() })),
        next: 1,
      };
      room.commanders[0].board = board;
      hint = "ห้องในเครื่อง รหัส " + room.code + " (ยังไม่เชื่อมต่อออนไลน์) · คนสุดท้ายที่เหลือหรือชนะครบ 10 คือผู้ชนะ";
    } else {
      hint = "ลากยูนิตลงช่องแนวหน้าหรือหลังฐาน วางได้รวม 6 ตัว แบ่งหน้าหลังได้อิสระ";
    }
    openShop();
  }
  function roomStatus() {
    return room.commanders.map((c) => "<span class='" + (c.dead ? "dead" : "") + "'>" + c.name + " " + (c.dead ? "ตกรอบ" : "♥" + c.lives + " ชนะ" + c.wins) + "</span>").join("");
  }
  function aliveCount() { return room.commanders.filter((c) => !c.dead).length; }
  function aiShop() {
    room.commanders.forEach((c, i) => {
      if (i === 0 || c.dead) return;
      c.board = makeAiBoard(8 + round * 4);
    });
    room.commanders[0].board = board;
  }
  function nextFoe() {
    const alive = room.commanders.map((c, i) => i).filter((i) => i !== 0 && !room.commanders[i].dead);
    const i = alive[(round - 1) % alive.length];
    return room.commanders[i];
  }
  function resolveRoom(result, lost) {
    const me = room.commanders[0];
    me.lives = lives;
    me.wins = wins;
    if (lives <= 0) me.dead = true;
    const foe = room.foe;
    if (foe) {
      if (result.winner === 0) { foe.lives -= lossCost(round); }
      else if (result.winner === 1) foe.wins += 1;
    }
    const others = room.commanders.filter((c, i) => i !== 0 && !c.dead && c !== foe);
    const max = baseFor(round);
    for (let i = 0; i + 1 < others.length; i += 2) {
      const a = others[i], b = others[i + 1];
      const sim = C.simulate(payload(a.board), payload(b.board), { playerHp: max, playerMax: max, enemyHp: max, enemyMax: max, playerRestora: hasRestora(a.board), enemyRestora: hasRestora(b.board) });
      if (sim.winner === 0) { a.wins += 1; b.lives -= lossCost(round); }
      else if (sim.winner === 1) { b.wins += 1; a.lives -= lossCost(round); }
    }
    room.commanders.forEach((c) => { if (c.lives <= 0) { c.lives = 0; c.dead = true; } });
  }

  function shopFigures() {
    const figs = [];
    board.forEach((u, i) => {
      if (!u) return;
      const c = DigiRender.cellPos(i);
      figs.push({ id: u.id, level: u.level, row: c.row, x: c.x, z: c.z, selected: selected && selected.where === "board" && selected.index === i });
    });
    return figs;
  }

  canvas.addEventListener("pointerdown", (ev) => {
    if (screen !== "shop") return;
    const cell = hitCell(ev.clientX, ev.clientY);
    if (cell >= 0 && !board[cell] && selected && selected.where === "shop" && shop[selected.index]) {
      buyToCell(selected.index, cell);
      drawShop();
      return;
    }
    if (cell >= 0 && !board[cell] && selected && selected.where === "bench" && bench[selected.index]) {
      dropOnCell({ where: "bench", index: selected.index }, cell);
      drawShop();
      return;
    }
    if (cell >= 0 && !board[cell] && selected && selected.where === "board" && board[selected.index]) {
      dropOnCell({ where: "board", index: selected.index }, cell);
      drawShop();
      return;
    }
    const at = hitBoardUnit(ev.clientX, ev.clientY);
    if (at >= 0) {
      startDrag(ev, "board", at, byId[board[at].id]);
      drawShop();
    }
  });

  document.getElementById("btnArena").onclick = () => startRun("arena");
  document.getElementById("btnRoom").onclick = () => startRun("room");
  document.getElementById("btnMenu").onclick = () => location.reload();
  document.getElementById("btnPause").onclick = () => {
    paused = !paused;
    document.getElementById("btnPause").textContent = paused ? "เล่นต่อ" : "หยุดชั่วคราว";
    document.getElementById("btnPause").classList.toggle("primary", paused);
  };
  document.getElementById("btnSpeed").onclick = () => {
    speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
    document.getElementById("btnSpeed").textContent = "ความเร็ว x" + speed;
  };
  document.getElementById("btnReroll").onclick = () => {
    const cost = freeReroll ? 0 : 1;
    if (gold < cost) { hint = "ทองไม่พอ"; drawShop(); return; }
    gold -= cost;
    freeReroll = false;
    rollShop();
    if (selected && selected.where === "shop") selected = null;
    hint = locked.some(Boolean) ? "รีโรลร้านแล้ว ช่องที่ล็อกยังอยู่" : "รีโรลร้านแล้ว";
    drawShop();
  };
  function sellSelected() {
    if (!selected || selected.where === "shop") { hint = "เลือกยูนิตบนกระดานหรือม้านั่งก่อน"; drawShop(); return; }
    const unit = selected.where === "board" ? board[selected.index] : bench[selected.index];
    if (!unit) return;
    const copies = unit.level === 1 ? 1 : unit.level === 2 ? 3 : 6;
    const value = Math.max(1, Math.floor(byId[unit.id].cost * copies * 0.5));
    gold += value;
    if (selected.where === "board") board[selected.index] = null;
    else bench.splice(selected.index, 1);
    selected = null;
    hint = "ขาย " + byId[unit.id].th + " ได้ " + value + " ทอง";
    drawShop();
  }
  document.getElementById("btnSell").onclick = sellSelected;
  document.getElementById("btnFight").onclick = startFight;

  function battleHud() {
    const b0 = battle.bases[0], b1 = battle.bases[1];
    const left = Math.max(0, C.TIMEOUT - battle.time);
    document.getElementById("hudLeft").innerHTML = "<b>ฐานคุณ</b> " + Math.round(b0.hp) + "/" + Math.round(b0.max) + "<br>" + hudRun();
    document.getElementById("hudMid").innerHTML = (battle.time < C.TIMEOUT ? "เวลา " + Math.ceil(left) + " วิ" : "หมดเวลา ฐานทั้งสองฝั่งลดลง") + "<br>รอบ " + round + " · แพ้เสีย " + lossCost(round) + " ชีวิต";
    document.getElementById("hudRight").innerHTML = "<b>ฐาน" + enemyName + "</b> " + Math.round(b1.hp) + "/" + Math.round(b1.max) + "<br>" + (mode === "room" ? "ห้อง " + room.code : "Arena");
    document.getElementById("hint").textContent = battle.log ? "ล่าสุด: " + battle.log : "แนวหน้ากำลังเข้าปะทะ";
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    fps = fps * 0.9 + (1 / Math.max(dt, 0.001)) * 0.1;
    last = now;
    if (screen === "battle" && battle) {
      if (!battle.finished) {
        if (!paused) for (let k = 0; k < speed; k++) if (!battle.finished) C.step(battle, dt);
        battleHud();
        if (paused) document.getElementById("hint").textContent = "หยุดชั่วคราว กด เล่นต่อ";
      } else {
        endHold += dt;
        battleHud();
        if (endHold >= 1.6 && endHold - dt < 1.6) finishBattle();
      }
    }
    const w = canvas.width;
    const h = canvas.height;
    if (screen === "title") DigiRender.drawArena(ctx, w, h, null, titleCast(), "title", { baseHp: baseFor(1), baseMax: baseFor(1), backCount: 1 });
    else if (screen === "shop") DigiRender.drawArena(ctx, w, h, null, shopFigures(), "shop", { baseHp: baseFor(round), baseMax: baseFor(round), backCount: rowCount(board, "back"), front: rowCount(board, "front"), back: rowCount(board, "back"), count: boardCount(), occupied: board.map(Boolean), hover });
    else if (battle) DigiRender.drawArena(ctx, w, h, battle, null, "battle", { enemyName });
    requestAnimationFrame(frame);
  }

  function titleCast() {
    return [
      { id: "DG-101", row: "front", x: 5.0, z: -2.2, level: 1 },
      { id: "DG-103", row: "front", x: 5.0, z: 0, level: 1 },
      { id: "DG-105", row: "front", x: 3.9, z: 2.2, level: 1 },
      { id: "DG-102", row: "back", x: 1.4, z: 0, level: 1 },
    ];
  }

  window.__digi = {
    fps: () => fps,
    screen: () => screen,
    addGold: (n) => { gold += n; drawShop(); },
    setShop: (ids) => { shop = ids.slice(); drawShop(); },
    buyTo: (shopIndex, cell) => { buyToCell(shopIndex, cell); drawShop(); },
    move: (from, to) => { dropOnCell({ where: "board", index: from }, to); drawShop(); },
    toBench: (cell) => { dropOnBench({ where: "board", index: cell }); drawShop(); },
    fight: () => startFight(),
    startArena: () => startRun("arena"),
    startRoom: () => startRun("room"),
    setSpeed: (s) => { speed = s; },
    setBoard: (list) => { board = emptyBoard(); list.forEach((e) => { board[e.cell] = makeUnit(e.id, e.level || 1); }); if (room) room.commanders[0].board = board; drawShop(); },
    setGhost: (list, r) => { const b = emptyBoard(); list.forEach((e) => { b[e.cell] = makeUnit(e.id, e.level || 1); }); localStorage.setItem(GHOST, JSON.stringify({ round: r || round, board: b })); },
    lock: (i) => toggleLock(i),
    reroll: () => document.getElementById("btnReroll").click(),
    pause: () => document.getElementById("btnPause").click(),
    okModal: () => document.getElementById("modalOk").click(),
    state: () => ({ locked, paused, screen, gold, round, lives, wins, board, bench, shop, battle, mode, room, hint, speed }),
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
