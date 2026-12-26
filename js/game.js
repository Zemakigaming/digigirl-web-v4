/* Digigirl game v11 (Batomon-style tier power curve). Was v10 (back-row poison + weak-unit buffs). Was v9 (gun-girl reworks + buff/effect UX). Was v8 (player-bag relics): shop with TFT-style interest, relics, whole-shop lock, random arenas, equal-gold Arena AI and local room. */
(function () {
  const canvas = document.getElementById("arena");
  const ctx = canvas.getContext("2d");
  const C = DigiCombat;
  const E = DigiEco;
  // v7: new key, so ghost boards saved by v5/v6 never inject old boards.
  const GHOST = "digigirl_arena_ghost_v12";
  const CELLS = 12;
  const MAX_ON_BOARD = C.MAX_UNITS;
  // PROPOSAL (Batomon-style run): 10 lives, a loss costs 1 life in rounds 1-2, 2 in rounds 3-4, 3 from round 5. 10 wins ends the run.
  const START_LIVES = 10;
  const WIN_TARGET = 10;
  function lossCost(r) { return r <= 2 ? 1 : r <= 4 ? 2 : 3; }
  let units = [];
  let byId = {};
  let relics = [];
  let relicById = {};
  let screen = "title";
  let commander = 1;
  let mode = "arena";
  let round = 1;
  let gold = 0;
  let lastWon = false;
  let roundGoldInfo = null;
  let lives = START_LIVES;
  let wins = 0;
  let rerollsThisRound = 0;
  let shop = [];
  // Whole-shop lock (Batomon style), see toggleShopLock().
  let shopLock = false;
  let relicQueue = [];
  let relicOffer = null;
  // v8 player-bag relics (Batomon trinket style): relics belong to the player, persist for the run, stack unless Unique.
  const bag = { relics: [], permPow: 0, bargainUsed: false };
  let relicLog = [];
  let arena = C.ARENAS[0];
  let arenaAi = null;
  let aiBoard = null;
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
  function st() { return { board, bench }; }
  function ownedList() { return E.ownedList(st()); }

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  window.addEventListener("resize", resize);
  resize();

  function income() { return E.income(commander); }
  function baseFor(r) { return C.baseFor(r); }
  function interestNow() { return E.interest(gold); }
  function makeUnit(id, level) { return { id, level: level || 1 }; }
  function relicName(id) { return relicById[id] ? relicById[id].name : ""; }
  function teamHas(id) { return bag.relics.indexOf(id) >= 0; }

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
      commander === 1 ? "ข้อเสนอ: ผู้บัญชาการเลเวล 1 ได้ 10 ทองต่อรอบ + ดอกเบี้ย" :
      commander === 2 ? "ข้อเสนอ: ผู้บัญชาการเลเวล 2 ได้ 11 ทองต่อรอบ + ดอกเบี้ย" :
      "ข้อเสนอ: ผู้บัญชาการเลเวล 3 ได้ 12 ทองต่อรอบ + ดอกเบี้ย และรีโรลแรกของร้านฟรี";
  }

  function setShopUi(on) {
    ["shopPanel", "bench", "info", "btnReroll", "btnLock", "btnSell", "btnFight"].forEach((id) => show(id, on));
    show("btnSpeed", !on);
    show("btnPause", !on);
    show("odds", on);
    show("fxLegend", true);
    document.getElementById("fxLegend").classList.toggle("battle", !on);
  }

  // Start of a round: gold carries over. Round 1 pays income only. From round 2: interest on the saved gold (+1 per 10, max +5),
  // then the base income, then relic gold (max +3 in total, paid after the interest so it never raises interest).
  function beginRoundGold() {
    const rg = E.roundGold({ round, saved: gold, commander, owned: bag.relics, lastWon });
    gold += rg.total;
    roundGoldInfo = rg;
    return rg;
  }

  function pickArena() {
    const others = C.ARENAS.filter((a) => a.id !== arena.id);
    arena = others[Math.floor(Math.random() * others.length)];
  }

  function openShop() {
    screen = "shop";
    drawRelicBag();
    battle = null;
    show("title", false);
    show("play", true);
    setShopUi(true);
    pickArena();
    const rg = beginRoundGold();
    rerollsThisRound = 0;
    bag.bargainUsed = false;
    if (mode === "room") aiShop();
    else aiBoard = E.aiTurn(arenaAi, round, Math.random);
    rollShopForRound();
    hint = "รอบ " + round + " · ได้ทอง +" + rg.total + " (รายได้ " + rg.income + (rg.interest ? " · ดอกเบี้ย " + rg.interest : "") + (rg.relic ? " · Relic " + rg.relic : "") + ")";
    drawShop();
  }

  // Whole-shop lock, exact behaviour:
  //  - ล็อคร้าน toggles ONE flag. While it is ON every unit still in the shop is locked (empty slots hold nothing).
  //  - Buying a unit empties its slot; an empty slot is never locked and never refilled until a reroll or the next round.
  //  - At the next round the locked units carry over unchanged, empty slots get fresh units, and the lock resets to OFF (Batomon).
  //  - With the lock OFF, a new round rolls all 5 slots from scratch (unbought units are not kept).
  //  - Reroll (costs gold) refills only the empty/unlocked slots while the lock is ON and then turns the lock OFF (reroll unfreezes);
  //    with the lock OFF it rerolls every slot.
  function rollShopForRound() {
    const next = [];
    for (let i = 0; i < 5; i++) next.push(shopLock && shop[i] ? shop[i] : E.rollId(round, Math.random));
    shop = next;
    shopLock = false;
  }
  function rerollShop() {
    const next = [];
    for (let i = 0; i < 5; i++) next.push(shopLock && shop[i] ? shop[i] : E.rollId(round, Math.random));
    shop = next;
    shopLock = false;
  }
  function toggleShopLock() {
    if (screen !== "shop") return;
    if (!shopLock && !shop.some(Boolean)) { hint = "ไม่มียูนิตในร้านให้ล็อค"; drawShop(); return; }
    shopLock = !shopLock;
    hint = shopLock ? "ล็อคร้านแล้ว ยูนิตที่เหลือจะไม่ถูกรีโรลและอยู่ถึงรอบหน้า (รีโรลจะปลดล็อค)" : "ปลดล็อคร้านแล้ว";
    drawShop();
  }
  function rerollCost() {
    const freeSlots = commander === 3 ? 1 : 0;
    return rerollsThisRound < freeSlots ? 0 : 1;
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
    const o = E.odds(round);
    return o.map((p, i) => "<span class='t" + (i + 1) + (p ? "" : " zero") + "'>ระดับ" + (i + 1) + " " + p + "%</span>").join("");
  }

  function hudRun() {
    return "ชนะ " + wins + "/" + WIN_TARGET + " · ชีวิต " + lives + "/" + START_LIVES;
  }
  function pipsHtml() {
    let h = "<span class='pips' title='ทองสะสมถึงรอบหน้า: ทุก 10 ทอง = ดอกเบี้ย +1 สูงสุด +5 (ทอง 50)'>";
    for (let i = 0; i < 5; i++) {
      const f = Math.max(0, Math.min(1, (gold - i * 10) / 10));
      h += "<i class='" + (f >= 1 ? "full" : "") + "'><b style='width:" + Math.round(f * 100) + "%'></b></i>";
    }
    return h + "</span>";
  }
  function setArenaPanel(on, battleMode) {
    const el = document.getElementById("arenaInfo");
    el.classList.toggle("hidden", !on);
    el.classList.toggle("battle", !!battleMode);
    if (on) el.innerHTML = "<b>สนามรอบนี้: " + arena.name + "</b><br>" + arena.sum;
  }

  // Relic bag tray: chips with stack counts, hover/click shows the full Thai description.
  function relicBagHtml(list, perm) {
    const order = [], cnt = {};
    (list || []).forEach((id) => { if (!cnt[id]) order.push(id); cnt[id] = (cnt[id] || 0) + 1; });
    if (!order.length) return "<span class='rbEmpty'>ยังไม่มี Relic · รวมยูนิตเป็น LV2/LV3 เพื่อเลือก</span>";
    return order.map((id) => {
      const r = relicById[id] || { name: id, effect: "", stage: 1 };
      const extra = id === "RL-1-02" && perm ? " · ตอนนี้ POW ถาวร +" + Math.round(perm * 100) + "%" : "";
      return "<button type='button' class='rbChip s" + r.stage + (r.unique ? " uniq" : "") + "' data-relic='" + id + "'><span class='rbName'>" + r.name + "</span>" +
        (cnt[id] > 1 ? "<span class='rbN'>x" + cnt[id] + "</span>" : "") +
        "<span class='rbTip'><b>" + r.name + "</b> · " + tierBadge(r.stage) + " · " + stackLabel(r) + "<br>" + r.effect + extra + "</span></button>";
    }).join("");
  }
  document.addEventListener("click", (ev) => {
    const chip = ev.target.closest && ev.target.closest(".rbChip");
    document.querySelectorAll(".rbChip.open").forEach((c) => { if (c !== chip) c.classList.remove("open"); });
    if (chip) chip.classList.toggle("open");
  });
  function drawRelicBag() {
    const el = document.getElementById("relicBagChips");
    if (el) el.innerHTML = relicBagHtml(bag.relics, bag.permPow);
    const bagEl = document.getElementById("relicBag");
    if (bagEl) bagEl.classList.toggle("battleBag", screen === "battle");
    const foe = document.getElementById("foeRelics");
    if (foe) {
      if (screen === "battle" && battle && battle.enemyRelicsShown && battle.enemyRelicsShown.length) foe.innerHTML = "<span class='rbLabel'>Relic คู่แข่ง</span>" + relicBagHtml(battle.enemyRelicsShown, battle.enemyPermShown);
      else foe.innerHTML = "";
    }
  }
  function drawShop() {
    drawRelicBag();
    const nF = rowCount(board, "front"), nB = rowCount(board, "back");
    document.getElementById("hudLeft").innerHTML = "<b>" + (mode === "arena" ? "Arena" : "ห้อง " + room.code) + "</b> · รอบ " + round + "<br>" + hudRun() + " · แพ้เสีย " + lossCost(round);
    document.getElementById("hudMid").innerHTML = "<span class='gold'>ทอง " + gold + "</span> · <span class='int'>ดอกเบี้ย +" + interestNow() + "</span><br>" + pipsHtml() + " ผบ." + commander;
    document.getElementById("hudRight").innerHTML = "<b>กระดาน " + boardCount() + "/" + MAX_ON_BOARD + "</b> · หน้า " + nF + " หลัง " + nB + "<br>ฐานรอบนี้ " + baseFor(round) + " HP";
    setArenaPanel(true, false);
    const cost = rerollCost();
    document.getElementById("btnReroll").textContent = "รีโรล (" + cost + " ทอง)";
    const lockBtn = document.getElementById("btnLock");
    lockBtn.textContent = shopLock ? "ปลดล็อคร้าน" : "ล็อคร้าน";
    lockBtn.classList.toggle("on", shopLock);
    lockBtn.title = "ล็อคยูนิตที่เหลือในร้านทั้งหมดไว้ถึงรอบหน้า (รีโรลจะปลดล็อค)";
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
      if (shopLock) el.classList.add("locked");
      const meta = el.querySelector(".meta");
      if (shopLock) {
        const lk = document.createElement("div");
        lk.className = "lockbadge";
        lk.textContent = "ล็อคแล้ว";
        meta.appendChild(lk);
      }
      const badge = mergeBadge(id);
      if (badge) {
        const b = document.createElement("div");
        b.className = "badge " + badge.cls;
        b.textContent = badge.text;
        meta.appendChild(b);
      }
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

  // v12: shop and bench cards show effective HP and POW (level + bag relics). Bench/shop are not in a front slot, so no front-row POW bonus.
  function cardStats(def, level) {
    const lm = C.levelMult(level || 1);
    const hp = def.hp * lm * (1 + 0.06 * cnt("RL-1-05"));
    let pow = def.pow * lm * (1 + 0.05 * cnt("RL-1-06") + (bag.permPow || 0));
    return { hp: Math.round(hp), pow: Math.round(pow) };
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
    const cst = cardStats(def, owned ? owned.level : 1);
    meta.innerHTML = "<div class='name'>" + def.th + lv + "</div>" +
      "<div><span class='type-" + def.type_key + "'>" + def.type + "</span> · ระดับ " + def.tier + " · แนะนำ" + (def.row_key === "front" ? "หน้า" : "หลัง") + "</div>" +
      "<div class='sp'>" + (def.special_th || "") + "</div>" +
      "<div class='cstats'><span class='cHp'>HP " + cst.hp + "</span> <span class='cPow'>⚔ " + cst.pow + "</span> <span class='cCd'>CD ท่า " + def.cd + "</span></div>" +
      "<div>" + (where === "shop" ? "<b>" + def.cost + " ทอง</b>" : "ลากลงช่อง") + "</div>" +
      (where === "shop" && def.tier === 1 && teamHas("RL-1-01") && !bag.bargainUsed ? "<div class='rel'>ถังของถูก: ฟรี</div>" : "");
    el.appendChild(img);
    el.appendChild(meta);
    el.addEventListener("pointerdown", (ev) => startDrag(ev, where, index, def));
    return el;
  }

  function drawInfo(def, level, owned, placedRow, hoverCell) {
    const body = document.getElementById("infoBody");
    if (!def) { body.innerHTML = "เลือกหรือลากยูนิต<br><span class='dim'>ทุกตัววางได้ทั้งแนวหน้าและหลังฐาน แนวหน้าตีแรง x" + C.FRONT_MULT + " หลังฐานไม่โดนตีปกติ และช่วยฐานกันดาเมจ " + Math.round(C.GARRISON * 100) + "% ต่อตัว (สูงสุด " + Math.round(C.GARRISON_CAP * 100) + "%)</span>"; return; }
    const mult = C.levelMult(level || 1);
    const pow = def.pow * mult;
    const cellIdx = hoverCell !== undefined ? hoverCell : (selected && selected.where === "board" ? selected.index : -1);
    const onBoard = placedRow && cellIdx >= 0 && board[cellIdx] ? prepEffects(cellIdx) : null;
    let statLine, fxHtml = "";
    if (onBoard) {
      const rowMul = placedRow === "front" ? C.FRONT_MULT : 1;
      statLine = "<div class='stats'>POW (" + (placedRow === "front" ? "แนวหน้า" : "หลังฐาน") + ") <b>" + Math.round(onBoard.pow.eff) + "</b>" + fmtDelta(onBoard.pow.eff, onBoard.pow.base) +
        " · HP <b>" + Math.round(onBoard.hp.eff) + "</b>" + fmtDelta(onBoard.hp.eff, onBoard.hp.base) +
        "<br>FR <b>" + onBoard.fr.eff.toFixed(2) + "</b>" + fmtDelta(onBoard.fr.eff, onBoard.fr.base, 2) +
        " · ระยะ " + def.range + " · ความไว " + def.spd + "<br><span class='cdSkill'>CD ท่า " + def.cd + " วิ</span> · <span class='cdResp'>CD เกิด " + def.respawn_cd + " วิ (+" + def.respawn_step + " ต่อการตายซ้ำ)</span></div>";
      const parts = [];
      onBoard.pow.parts.forEach((p) => parts.push(p[0] + ": POW " + (p[2] ? "= " + Math.round(p[2]) : "+" + Math.round(p[1] * 100) + "%")));
      onBoard.hp.parts.forEach((p) => parts.push(p[0] + ": HP +" + Math.round(p[1] * 100) + "%"));
      onBoard.fr.parts.forEach((p) => parts.push(p[0] + ": FR +" + Math.round(p[1] * 100) + "%"));
      const items = onBoard.fx.map((f) => "<li class='fx-" + f[0] + "'>" + f[1] + "</li>").concat(parts.map((p) => "<li class='fx-gold'>" + p + "</li>"));
      fxHtml = "<div class='fxList'><b>เอฟเฟกต์ที่มีผลตอนนี้</b>" + (items.length ? "<ul>" + items.join("") + "</ul>" : "<div class='dim'>ยังไม่มีบัฟจากสนาม เพื่อน หรือ Relic</div>") + "</div>";
    } else {
      statLine = "POW แนวหน้า " + Math.round(pow * C.FRONT_MULT) + " · หลังฐาน " + Math.round(pow) + "<br>" +
        "HP " + Math.round(def.hp * mult) + " · FR " + def.fr + " · ระยะ " + def.range + " · ความไว " + def.spd + "<br><span class='cdSkill'>CD ท่า " + def.cd + " วิ</span> · <span class='cdResp'>CD เกิด " + def.respawn_cd + " วิ (+" + def.respawn_step + " ต่อการตายซ้ำ)</span><br>";
    }
    body.innerHTML = "<b>" + def.th + " (" + def.en + ") LV" + (level || 1) + "</b><br>" +
      "<span class='type-" + def.type_key + "'>" + def.type + "</span> · " + def.tierLabel + " · แนะนำ" + def.row + "<br>" +
      (placedRow ? "วางอยู่: " + (placedRow === "front" ? "แนวหน้า" : "หลังฐาน") + "<br>" : "") +
      statLine + fxHtml +
      "<div class='skill'><b>" + (def.special_th || "ความสามารถ") + "</b><br>" + def.skill + "</div>" +
      (def.passive && def.passive !== "—" ? "<div class='pass'><b>ติดตัว:</b> " + def.passive + "</div>" : "") +
      "<div class='upg'><b>อัปเกรด:</b> " + def.upgrade + "</div>" +
      "<div class='upg'><b>โจมตีปกติ:</b> " + def.normal + "</div>";
  }

  function startDrag(ev, where, index, def) {
    if (relicOffer) return;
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
    const price = E.buyCost(bag, def);
    if (gold < price) { hint = "ทองไม่พอ"; drawShop(); return; }
    if (bench.length >= 4 && !wouldMerge(id)) { hint = "ม้านั่งเต็ม"; drawShop(); return; }
    gold -= price;
    E.noteBuy(bag, def);
    bench.push(Object.assign(makeUnit(def.id), { paid: price }));
    shop[index] = null;
    selected = null;
    hint = "ซื้อ " + def.th + " ลงม้านั่ง";
    tryMerge();
    drawShop();
  }
  function wouldMerge(id) { return E.wouldMerge(st(), id); }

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
    const price = E.buyCost(bag, def);
    if (gold < price) { hint = "ทองไม่พอ"; return; }
    const merges = wouldMerge(id);
    if (board[cell] && !merges) { hint = "ช่องนี้มีตัวอยู่แล้ว"; return; }
    if (!board[cell] && boardCount() >= MAX_ON_BOARD && !merges) { hint = "กระดานเต็ม " + MAX_ON_BOARD + "/" + MAX_ON_BOARD + " ซื้อลงม้านั่งแทน"; return; }
    gold -= price;
    E.noteBuy(bag, def);
    if (!board[cell] && boardCount() < MAX_ON_BOARD) board[cell] = Object.assign(makeUnit(def.id), { paid: price });
    else bench.push(Object.assign(makeUnit(def.id), { paid: price }));
    shop[index] = null;
    selected = null;
    hint = "วาง " + def.th + " ที่" + (cellRow(cell) === "front" ? "แนวหน้า" : "หลังฐาน");
    tryMerge();
  }

  // Merge rule (v5): 3 x LV1 -> LV2, 2 x LV2 -> LV3. LV2 opens a stage-1 relic pick, LV3 a stage-2 pick (queued when merges chain).
  function tryMerge() {
    E.mergeAll(st(), (merged, lvl) => {
      const stage = E.relicStageFor(byId[merged.id].tier, lvl);
      relicQueue.push({ unit: merged, stage });
      selected = null;
      hint = "รวม " + byId[merged.id].th + " เป็น LV" + lvl + " · เลือก Relic ขั้น " + stage + " (" + E.RELIC_TIER_TH[stage] + ")";
    });
    pumpRelics();
  }

  // v8: a relic pick belongs to the player bag, so it stays even if the merged unit is sold before choosing.
  function validQueued(q) { return !!q; }
  function pumpRelics() {
    if (relicOffer) return;
    while (relicQueue.length) {
      const q = relicQueue.shift();
      if (!validQueued(q)) continue;
      const def = byId[q.unit.id];
      relicOffer = { unit: q.unit, stage: q.stage, ids: E.offerRelics(q.stage, def, bag.relics, Math.random) };
      renderRelicModal();
      return;
    }
    document.getElementById("relicModal").classList.remove("show");
  }
  function stackLabel(r) { return r.unique ? "Unique · ไม่ซ้อน" : "ซ้อนได้"; }
  function tierBadge(stage) { return "ขั้น " + stage + " · " + (E.RELIC_TIER_TH[stage] || ""); }
  function renderRelicModal() {
    const o = relicOffer;
    const def = byId[o.unit.id];
    document.getElementById("relicTitle").textContent = "เลือก Relic " + tierBadge(o.stage) + " · จากการรวม " + def.th + " (T" + def.tier + ") LV" + o.unit.level;
    document.getElementById("relicTitle").className = "rt" + o.stage;
    document.getElementById("relicSub").textContent = "เลือก 1 จาก 3 · Relic จะเข้ากระเป๋า Relic ของคุณ (อยู่ทั้งรัน ไม่หายเมื่อขายตัว)";
    document.getElementById("relicNote").textContent = "ต้องเลือกก่อนเริ่มรบ · Relic แบบ Unique มีได้ชิ้นเดียวและจะไม่ถูกเสนอซ้ำ · แบบซ้อนได้ สะสมได้หลายชิ้น · ในกระเป๋าตอนนี้ " + bag.relics.length + " ชิ้น";
    const box = document.getElementById("relicCards");
    box.innerHTML = "";
    o.ids.forEach((id, i) => {
      const r = relicById[id];
      const have = E.bagCount(bag.relics, id);
      const b = document.createElement("button");
      b.className = "rcard t" + r.stage;
      b.setAttribute("data-relic", id);
      b.innerHTML = "<div class='rn'>" + r.name + "</div><div class='rm'><span class='rtier t" + r.stage + "'>" + tierBadge(r.stage) + "</span> · " + r.cat + "</div><div class='re'>" + r.effect + "</div>" +
        "<div class='" + (r.unique ? "rw" : "rok") + "'>" + stackLabel(r) + (have ? " · มีแล้ว x" + have : "") + "</div>";
      b.onclick = () => pickRelic(i);
      box.appendChild(b);
    });
    document.getElementById("relicModal").classList.add("show");
  }
  function pickRelic(i) {
    if (!relicOffer || !relicOffer.ids[i]) return false;
    const o = relicOffer;
    const id = o.ids[i];
    const before = bag.relics.slice();
    E.addRelic(bag, id);
    relicOffer = null;
    const dup = bag.relics.length - before.length >= 2;
    hint = "ได้ Relic " + relicName(id) + (dup ? " x2 (เครื่องทำสำเนาจิ๋ว)" : "") + " · เข้ากระเป๋า Relic ของคุณแล้ว";
    relicLog.push(id);
    pumpRelics();
    if (screen === "shop") drawShop();
    return true;
  }

  function payload(src) {
    const out = [];
    src.forEach((u, i) => {
      if (!u) return;
      const c = DigiRender.cellPos(i);
      out.push({ def: byId[u.id], level: u.level, row: c.row, col: c.col, slot: c.lane, cell: i });
    });
    return out;
  }
  function hasRestora(src) { return src.some((u) => u && u.id === "DG-206"); }

  function startFight() {
    if (relicOffer || relicQueue.some(validQueued)) { hint = "เลือก Relic ก่อนเริ่มรบ"; if (!relicOffer) pumpRelics(); drawShop(); return; }
    if (!board.some(Boolean)) { hint = "วางอย่างน้อย 1 ตัว"; drawShop(); return; }
    let enemyBoard;
    let enemyRelics = [], enemyPerm = 0, enemyAiRef = null;
    if (mode === "arena") {
      const ghost = loadGhost();
      const use = ghost && ghost.round === round && ghost.board && ghost.board.length === CELLS;
      // Default opponent: the equal-gold AI (it shopped at the start of this round). A saved v7 ghost board replaces it when it exists for this round.
      enemyBoard = use ? ghost.board : aiBoard;
      enemyRelics = use ? (ghost.relics || []) : ((arenaAi && arenaAi.relics) || []);
      enemyPerm = use ? (ghost.permPow || 0) : ((arenaAi && arenaAi.permPow) || 0);
      enemyAiRef = use ? null : arenaAi;
      enemyName = use ? "บอร์ดที่บันทึก" : "คู่แข่ง";
      localStorage.setItem(GHOST, JSON.stringify({ round, board, relics: bag.relics.slice(), permPow: bag.permPow }));
    } else {
      const foe = nextFoe();
      enemyBoard = foe.board;
      enemyRelics = (foe.ai && foe.ai.relics) || [];
      enemyPerm = (foe.ai && foe.ai.permPow) || 0;
      enemyAiRef = foe.ai;
      enemyName = foe.name;
      room.foe = foe;
    }
    const max = baseFor(round);
    screen = "battle";
    setShopUi(false);
    drawRelicBag();
    show("roomStatus", false);
    selected = null;
    endHold = 0;
    paused = false;
    document.getElementById("btnPause").textContent = "หยุดชั่วคราว";
    document.getElementById("btnPause").classList.remove("primary");
    battle = C.createBattle(payload(board), payload(enemyBoard), {
      playerHp: max, playerMax: max, enemyHp: max, enemyMax: max,
      playerRestora: hasRestora(board), enemyRestora: hasRestora(enemyBoard), arena,
      playerRelics: bag.relics.slice(), enemyRelics: enemyRelics.slice(), playerPermPow: bag.permPow, enemyPermPow: enemyPerm,
    });
    battle.enemyAiRef = enemyAiRef;
    battle.enemyRelicsShown = enemyRelics.slice();
    battle.enemyPermShown = enemyPerm;
    drawRelicBag();
    setArenaPanel(true, true);
    document.getElementById("hint").textContent = "แนวหน้ากำลังเข้าปะทะ";
  }

  function loadGhost() {
    try { return JSON.parse(localStorage.getItem(GHOST) || "null"); } catch (e) { return null; }
  }

  let relicNotes = [];
  function finishBattle() {
    const result = battle.result;
    let lost = 0;
    lastWon = result.winner === 0;
    if (result.winner === 0) wins += 1;
    else if (result.winner === 1) { lost = lossCost(round); lives = Math.max(0, lives - lost); }
    if (mode === "arena" && arenaAi) arenaAi.lastWon = result.winner === 1;
    relicNotes = [];
    if (result.winner === 0) { const g = E.onWin(bag); if (g) relicNotes.push("นวมชัยชนะ: ทีมได้ POW ถาวรรวม +" + Math.round(bag.permPow * 100) + "%"); }
    else if (result.winner === 1) { const got = E.onLoss(bag, Math.random); if (got) relicNotes.push("กล่องล็อกเปิด: ได้ Relic " + relicName(got)); }
    const eai = battle.enemyAiRef;
    if (eai) {
      if (result.winner === 1) E.onWin(eai);
      else if (result.winner === 0) E.onLoss(eai, Math.random);
    }
    if (mode === "room") resolveRoom(result, lost);
    const title = result.winner === 0 ? "ชนะรอบนี้" : result.winner < 0 ? "เสมอ" : "แพ้รอบนี้";
    const how = result.enemyHp <= 0 && result.winner === 0 ? "ฐานศัตรูแตก" : result.playerHp <= 0 && result.winner === 1 ? "ฐานคุณแตก" : "หมดเวลา ตัดสินจาก HP ฐานที่เหลือเป็น %";
    const body = how + "\nฐานคุณ " + Math.round(result.playerHp) + "/" + Math.round(battle.bases[0].max) +
      " · ฐานศัตรู " + Math.round(result.enemyHp) + "/" + Math.round(battle.bases[1].max) +
      "\nเวลา " + result.time.toFixed(0) + " วิ" + (lost ? " · เสีย " + lost + " ชีวิต" : "") + "\n" + hudRun() +
      (relicNotes.length ? "\n" + relicNotes.join(" · ") : "") + "\nทองสะสม " + gold + " · ดอกเบี้ยรอบหน้า +" + interestNow() + (teamHas("RL-1-03") && lastWon ? " · ถ้วยทอง +" + Math.min(3, E.bagCount(bag.relics, "RL-1-03")) : "");
    openModal(title, body, afterResult, recapHtml());
  }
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
      setArenaPanel(false);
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
    gold = 0;
    lastWon = false;
    board = emptyBoard();
    bench = [];
    shop = [];
    shopLock = false;
    relicQueue = [];
    relicOffer = null;
    bag.relics = []; bag.permPow = 0; bag.bargainUsed = false; relicLog = [];
    document.getElementById("relicModal").classList.remove("show");
    room = null;
    arenaAi = null;
    if (m === "room") {
      const names = ["คุณ", "มิ้นท์", "เรย์", "โนอา", "คิระ", "ลูน่า", "เซน", "อาริ"];
      room = {
        code: "DG" + String(Math.floor(1000 + Math.random() * 9000)),
        commanders: names.map((name, i) => ({ name, dead: false, lives: START_LIVES, wins: 0, board: emptyBoard(), ai: i === 0 ? null : E.newAi(1, Math.random) })),
        next: 1,
      };
      room.commanders[0].board = board;
      hint = "ห้องในเครื่อง รหัส " + room.code + " (ยังไม่เชื่อมต่อออนไลน์) · คนสุดท้ายที่เหลือหรือชนะครบ 10 คือผู้ชนะ";
    } else {
      arenaAi = E.newAi(1, Math.random);
      hint = "ลากยูนิตลงช่องแนวหน้าหรือหลังฐาน วางได้รวม 6 ตัว แบ่งหน้าหลังได้อิสระ";
    }
    openShop();
  }
  function roomStatus() {
    return room.commanders.map((c) => "<span class='" + (c.dead ? "dead" : "") + "'>" + c.name + " " + (c.dead ? "ตกรอบ" : "♥" + c.lives + " ชนะ" + c.wins) + "</span>").join("");
  }
  function aliveCount() { return room.commanders.filter((c) => !c.dead).length; }
  // Room AI commanders use the same economy as the player: income, interest, real shop costs, merges and relic picks.
  function aiShop() {
    room.commanders.forEach((c, i) => {
      if (i === 0 || c.dead) return;
      c.board = E.aiTurn(c.ai, round, Math.random);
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
      if (foe.ai) foe.ai.lastWon = result.winner === 1;
    }
    const others = room.commanders.filter((c, i) => i !== 0 && !c.dead && c !== foe);
    const max = baseFor(round);
    for (let i = 0; i + 1 < others.length; i += 2) {
      const a = others[i], b = others[i + 1];
      const sim = C.simulate(payload(a.board), payload(b.board), { playerHp: max, playerMax: max, enemyHp: max, enemyMax: max, playerRestora: hasRestora(a.board), enemyRestora: hasRestora(b.board), arena });
      if (sim.winner === 0) { a.wins += 1; b.lives -= lossCost(round); }
      else if (sim.winner === 1) { b.wins += 1; a.lives -= lossCost(round); }
      if (a.ai) a.ai.lastWon = sim.winner === 0;
      if (b.ai) b.ai.lastWon = sim.winner === 1;
    }
    room.commanders.forEach((c) => { if (c.lives <= 0) { c.lives = 0; c.dead = true; } });
  }


  // ---------------------------------------------------------------- v9 effect clarity (prep board pills, inspector breakdown, relic highlight)
  let relicHover = "";
  let hoverBoard = -1;
  let inspectUid = null;
  let inspectPinned = false;
  const cnt = (id) => bag.relics.filter((r) => r === id).length;
  function boardCells() {
    const out = [];
    board.forEach((u, i) => { if (u) { const c = DigiRender.cellPos(i); out.push({ i, u, def: byId[u.id], row: c.row, col: c.col, lane: c.lane, x: c.x, z: c.z, gcol: c.row === "front" ? c.col : 2 + c.col }); } });
    return out;
  }
  function spotAt(x, z) {
    const hit = [];
    (arena.spots || []).forEach((s) => {
      const d = Math.hypot(x - s.x, z - s.z);
      if (s.type === "cover") { if (d <= 1.5) hit.push(s); }
      else if (d <= s.r) hit.push(s);
    });
    return hit;
  }
  function basePowOf(e) { return e.def.pow * C.levelMult(e.u.level) * (e.row === "front" ? C.FRONT_MULT : 1); }
  // Returns { pills, effects, pow:{base,eff,parts}, hp:{...}, fr:{...} } for a board cell.
  function prepEffects(cell) {
    const all = boardCells();
    const me = all.find((e) => e.i === cell);
    if (!me) return null;
    const pills = [], fx = [];
    const lv = me.u.level;
    const L3 = (a, b, c) => (lv >= 3 ? c : lv === 2 ? b : a);
    // --- POW
    const powParts = [];
    let powMul = 1;
    const wood = cnt("RL-1-06");
    if (wood) { powParts.push(["Relic " + relicName("RL-1-06") + (wood > 1 ? " x" + wood : ""), 0.05 * wood]); }
    if (bag.permPow > 0) powParts.push(["Relic นวมชัยชนะ (ถาวร)", bag.permPow]);
    if (me.row === "front") {
      const flag = cnt("RL-1-09");
      if (flag) powParts.push(["Relic " + relicName("RL-1-09") + (flag > 1 ? " x" + flag : ""), 0.06 * flag]);
      if (all.some((e) => e.i !== me.i && e.row === "front" && e.u.id === "DG-401" && Math.hypot(e.x - me.x, e.z - me.z) <= 5)) {
        // v9: DG-401 aura removed
      }
    }
    // --- HP
    const hpParts = [];
    const wt = cnt("RL-1-05");
    if (wt) hpParts.push(["Relic " + relicName("RL-1-05") + (wt > 1 ? " x" + wt : ""), 0.06 * wt]);
    // --- FR
    const frParts = [];
    const bell = cnt("RL-1-04");
    if (bell) frParts.push(["Relic " + relicName("RL-1-04") + (bell > 1 ? " x" + bell : ""), 0.06 * bell]);
    // --- arena spots at the starting position
    spotAt(me.x, me.z).forEach((s) => {
      if (s.type === "cover") {
        let dr = 25;
        const cloak = cnt("RL-1-07");
        pills.push({ t: "กำบัง -" + (dr + 8 * cloak) + "%", k: "cover" });
        fx.push(["cover", "ที่กำบังสนาม (เริ่มไฟต์ในระยะ 1.5 ม.): รับดาเมจ -25%" + (cloak ? " และ Relic " + relicName("RL-1-07") + " -" + 8 * cloak + "%" : "") + (me.u.id === "DG-108" ? " และติดตัวบังเกอเรีย -10%" : "")]);
      } else if (s.type === "frpad") {
        frParts.push(["แผ่นเร่ง FR กลางสนาม", 0.2]);
        pills.push({ t: "จุด FR +20%", k: "fr" });
        fx.push(["fr", "แผ่นเร่ง FR: FR +20% ขณะยืนบนแผ่น"]);
      } else if (s.type === "speedpad") {
        pills.push({ t: "เร่งเดิน +20%", k: "fr" });
        fx.push(["fr", "แผ่นเร่งความไว: เดินเร็วขึ้น +20% ขณะยืนบนแผ่น"]);
      } else if (s.type === "vent") {
        pills.push({ t: "ช่องลมไฟ", k: "burn" });
        fx.push(["burn", "ช่องลมเพลิง: ติด Burn +1 ต่อวินาทีขณะยืนในวง"]);
      } else if (s.type === "beacon") {
        fx.push(["support", "จุดซ่อมฐาน: ฝั่งที่มีแนวหน้าในวงมากกว่าได้ซ่อมฐาน"]);
      }
    });
    // --- positional / mode effects
    const mates = all.filter((e) => e.i !== me.i && e.lane === me.lane);
    if (me.u.id === "DG-401") {
      if (me.row === "front") { pills.push({ t: "⚔ โหมดลุย", k: "mode" }); fx.push(["mode", "โหมดลุย (วางแนวหน้า): ยิงปืนกลมือคู่ + ตีฐานศัตรูแรงขึ้น " + Math.round(L3(0.3, 0.4, 0.5) * 100) + "% นาน 4 วิ"]);
      } else { pills.push({ t: "✚ โหมดซัพ", k: "support" }); fx.push(["support", "โหมดซัพ (วางหลังฐาน): ซ่อมฐานตัวเอง + เพื่อนแนวหน้า FR +" + Math.round(L3(0.2, 0.28, 0.36) * 100) + "%"]);
      }
    }
    if (me.u.id === "DG-303") pills.push({ t: "1/3", k: "fr" });
    // lane buffers
    mates.forEach((o) => {
      if (o.u.id === "DG-107") { pills.push({ t: "ลิงก์เลน", k: "buff" }); fx.push(["buff", "เพื่อนร่วมเลน " + o.def.th + " (DG-107): POW +" + Math.round(L3o(o, 0.12, 0.15, 0.18) * 100) + "% นาน 4 วิ เมื่อเธอร่ายสกิล"]); }
      if (o.u.id === "DG-506" && me.row === "front" && o.row === "back") { pills.push({ t: "รีเลย์เลน", k: "buff" }); fx.push(["buff", "เพื่อนร่วมเลน " + o.def.th + " (DG-506): นัดถัดไปแรงขึ้น +" + Math.round(L3o(o, 0.6, 0.8, 1) * 100) + "% และระยะ +1 ม."]); }
      if (o.u.id === "DG-310") { fx.push(["fr", "เพื่อนร่วมเลน " + o.def.th + " (DG-310): คูลดาวน์สกิล -1.5 วิ เมื่อเธอร่าย"]); pills.push({ t: "ลิงก์เลน", k: "fr" }); }
      if (o.u.id === "DG-510") { fx.push(["gold", "เพื่อนร่วมเลน " + o.def.th + " (DG-510): สั่งให้ร่ายสกิลทันทีเมื่อเธอร่าย"]); pills.push({ t: "ลิงก์เลน", k: "gold" }); }
      if (o.u.id === "DG-501" && o.gcol === me.gcol - 1) { pills.push({ t: "บอดี้การ์ด", k: "cover" }); fx.push(["cover", "บอดี้การ์ดช่องหน้า (DG-501): รับดาเมจ -8% ตลอดไฟต์ และรับดาเมจแทนเมื่อเธอร่าย"]); }
    });
    if (me.u.id === "DG-107") {
      if (mates.length) { pills.push({ t: "ลิงก์เลน x" + mates.length, k: "buff" }); fx.push(["buff", "เลนเดียวกันมีเพื่อน " + mates.length + " ตัว: บัฟ POW ให้เพื่อนในเลน"]); }
      else { pills.push({ t: "อยู่ลำพัง POW+20%", k: "buff" }); fx.push(["buff", "ไม่มีเพื่อนในเลนเดียวกัน: ตัวเองได้ POW +20%"]); }
    }
    if (me.u.id === "DG-104" || me.u.id === "DG-110") {
      const adj = all.filter((o) => o.i !== me.i && ((o.gcol === me.gcol && Math.abs(o.lane - me.lane) === 1) || (o.lane === me.lane && Math.abs(o.gcol - me.gcol) === 1)));
      pills.push({ t: "ติดกัน x" + adj.length, k: adj.length ? "fr" : "debuff" });
      fx.push(["fr", "เพื่อนช่องติดกัน " + adj.length + " ตัว" + (adj.length ? "" : " (ไม่มี: ใช้ผลสำรองของตัวเอง)")]);
    }
    if (me.u.id === "DG-505") {
      const side = (dl) => all.some((o) => o.row === "front" && o.lane === me.lane + dl);
      const n = (side(-1) ? 1 : 0) + (side(1) ? 1 : 0);
      if (me.row === "front") { pills.push({ t: n === 2 ? "ทัพลิ่ม" : n === 1 ? "โล่ปีก" : "กระสุนกระแทก", k: "buff" }); fx.push(["buff", "เพื่อนแนวหน้าในเลนติดกัน " + n + " ด้าน: " + (n === 2 ? "ทัพลิ่ม สาดข้างเป้า" : n === 1 ? "โล่ให้ตัวเองและเพื่อนด้านนั้น" : "กระสุนกระแทกผลักถอย")]); }
    }
    if (me.u.id === "DG-209" && me.row === "front") { pills.push({ t: me.col === 0 ? "แถวหน้าสุด" : "แถวรอง", k: "mode" }); fx.push(["mode", me.col === 0 ? "ยืนแถวหน้าสุด: ยิงชุดเจาะทะลุเป็นเส้น" : "ยืนแถวรอง: กางโล่ตั้งรับ"]);
    }
    if ((me.u.id === "DG-308" || me.u.id === "DG-606")) { pills.push({ t: me.row === "back" ? "หลังฐาน" : "แนวหน้า", k: "mode" }); }
    // --- relic team effects on this unit
    const lens = cnt("RL-1-08");
    if (lens && me.def.type_key === "normal") fx.push(["buff", "Relic " + relicName("RL-1-08") + (lens > 1 ? " x" + lens : "") + ": ดาเมจธรรมดา +" + 8 * lens + "%"]);
    const boom = cnt("RL-2-08");
    if (boom && me.def.type_key === "explosion") fx.push(["buff", "Relic " + relicName("RL-2-08") + (boom > 1 ? " x" + boom : "") + ": ดาเมจระเบิด +" + 10 * boom + "% รัศมี +" + (0.4 * boom).toFixed(1) + " ม."]);
    if (cnt("RL-2-03")) {
      let top = 0; all.forEach((e) => { top = Math.max(top, basePowOf(e)); });
      if (basePowOf(me) < top - 0.01) { powParts.push(["Relic มงกุฎอัลฟ่า (ยกเป็น POW สูงสุด)", 0, top]); fx.push(["gold", "Relic มงกุฎอัลฟ่า: เริ่มไฟต์ POW ถูกยกเป็น " + Math.round(top) + " เท่าเพื่อนที่แรงสุด"]); }
    }
    if (cnt("RL-2-04")) fx.push(["gold", "Relic กระดิ่งสะท้อน: สกิลครั้งแรกของไฟต์ทำงานซ้ำ 1 ครั้ง"]);
    const rb = cnt("RL-2-10");
    if (rb) fx.push(["shield", "Relic สัญญาณรีบูต" + (rb > 1 ? " x" + rb : "") + ": เกิดใหม่เร็วขึ้น " + (0.6 * rb).toFixed(1) + " วิ และได้โล่ " + 6 * rb + "% HP"]);
    powParts.forEach((p) => { if (!p[2]) powMul *= 1 + p[1]; });
    let base = basePowOf(me);
    const crown = powParts.find((p) => p[2]);
    if (crown) base = Math.max(base, crown[2]);
    const hpBase = me.def.hp * C.levelMult(lv);
    const hpMul = 1 + hpParts.reduce((s, p) => s + p[1], 0);
    const frMul = 1 + Math.min(1, frParts.reduce((s, p) => s + p[1], 0));
    const relicOn = powParts.length + hpParts.length + frParts.length > 0 || fx.some((f) => f[1].indexOf("Relic") === 0);
    if (relicOn) {
      const bits = [];
      const powPct = Math.round((powMul - 1) * 100);
      const hpPct = Math.round((hpMul - 1) * 100);
      const frPct = Math.round((frMul - 1) * 100);
      if (powPct) bits.push("POW+" + powPct + "%");
      if (hpPct) bits.push("HP+" + hpPct + "%");
      if (frPct) bits.push("FR+" + frPct + "%");
      pills.unshift({ t: bits.length ? "Relic " + bits.join(" ") : "Relic", k: "gold" });
    }
    // de-dup pills by text
    const seen = {};
    const uniq = pills.filter((p) => (seen[p.t] ? false : (seen[p.t] = true)));
    return {
      pills: uniq, fx,
      pow: { base: basePowOf(me), eff: base * powMul, parts: powParts },
      hp: { base: hpBase, eff: hpBase * hpMul, parts: hpParts },
      fr: { base: me.def.fr, eff: me.def.fr * frMul, parts: frParts },
      glow: relicHover ? relicAffects(relicHover, me) : false,
    };
  }
  function L3o(o, a, b, c) { return o.u.level >= 3 ? c : o.u.level === 2 ? b : a; }
  function relicAffects(id, e) {
    if (["RL-1-02", "RL-1-04", "RL-1-05", "RL-1-06", "RL-2-03", "RL-2-04", "RL-2-10"].indexOf(id) >= 0) return id !== "RL-1-02" || bag.permPow > 0;
    if (id === "RL-1-09") return e.row === "front";
    if (id === "RL-1-08") return e.def.type_key === "normal";
    if (id === "RL-2-08") return e.def.type_key === "explosion";
    if (id === "RL-1-07") return spotAt(e.x, e.z).some((s) => s.type === "cover");
    return false;
  }
  function fmtDelta(eff, base, digits) {
    const d = eff - base;
    if (Math.abs(d) < 0.005) return "";
    const v = digits ? d.toFixed(digits) : Math.round(d);
    return " <span class='buff'>(+" + v + ")</span>";
  }

  function shopFigures() {
    const figs = [];
    board.forEach((u, i) => {
      if (!u) return;
      const c = DigiRender.cellPos(i);
      const pe = prepEffects(i);
      figs.push({ id: u.id, level: u.level, row: c.row, x: c.x, z: c.z, relicName: "", selected: selected && selected.where === "board" && selected.index === i,
        pills: pe ? pe.pills : [], glow: pe ? pe.glow : false, hoverFx: hoverBoard === i,
        statHp: pe ? Math.round(pe.hp.eff) : Math.round(byId[u.id].hp * C.levelMult(u.level)), statPow: pe ? Math.round(pe.pow.eff) : Math.round(byId[u.id].pow * C.levelMult(u.level) * (c.row === "front" ? C.FRONT_MULT : 1)) });
    });
    return figs;
  }

  function canvasXY(ev) {
    const rect = canvas.getBoundingClientRect();
    return { x: (ev.clientX - rect.left) * (canvas.width / rect.width), y: (ev.clientY - rect.top) * (canvas.height / rect.height) };
  }
  canvas.addEventListener("pointermove", (ev) => {
    if (drag) return;
    if (screen === "shop") {
      const at = hitBoardUnit(ev.clientX, ev.clientY);
      if (at !== hoverBoard) {
        hoverBoard = at;
        if (!selected || selected.where !== "board") {
          if (at >= 0 && board[at]) drawInfo(byId[board[at].id], board[at].level, board[at], cellRow(at), at);
          else if (!selected) drawInfo();
        }
      }
    } else if (screen === "battle" && battle && !inspectPinned) {
      const p = canvasXY(ev);
      inspectUid = DigiRender.hitUnitAt(battle, p.x, p.y, canvas.width, canvas.height);
    }
  });
  canvas.addEventListener("pointerleave", () => { hoverBoard = -1; if (!inspectPinned) inspectUid = null; });
  canvas.addEventListener("click", (ev) => {
    if (screen !== "battle" || !battle) return;
    const p = canvasXY(ev);
    const uid = DigiRender.hitUnitAt(battle, p.x, p.y, canvas.width, canvas.height);
    if (uid && inspectPinned && uid === inspectUid) { inspectPinned = false; inspectUid = null; }
    else if (uid) { inspectUid = uid; inspectPinned = true; }
    else { inspectPinned = false; inspectUid = null; }
  });
  // Relic hover highlights the units it affects on the prep board.
  const bagBox = document.getElementById("relicBag");
  bagBox.addEventListener("pointerover", (ev) => { const chip = ev.target.closest && ev.target.closest(".rbChip"); if (chip) relicHover = chip.dataset.relic || ""; });
  bagBox.addEventListener("pointerout", (ev) => { const chip = ev.target.closest && ev.target.closest(".rbChip"); if (chip) relicHover = ""; });
  canvas.addEventListener("pointerdown", (ev) => {
    if (screen !== "shop" || relicOffer) return;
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
    if (screen !== "shop" || relicOffer) return;
    const cost = rerollCost();
    if (gold < cost) { hint = "ทองไม่พอ"; drawShop(); return; }
    gold -= cost;
    rerollsThisRound += 1;
    const wasLocked = shopLock;
    rerollShop();
    if (selected && selected.where === "shop") selected = null;
    hint = wasLocked ? "รีโรลช่องที่ว่างแล้ว ยูนิตที่ล็อคอยู่ยังอยู่ และปลดล็อคร้านให้" : "รีโรลร้านแล้ว";
    drawShop();
  };
  document.getElementById("btnLock").onclick = toggleShopLock;
  function sellSelected() {
    if (!selected || selected.where === "shop") { hint = "เลือกยูนิตบนกระดานหรือม้านั่งก่อน"; drawShop(); return; }
    const unit = selected.where === "board" ? board[selected.index] : bench[selected.index];
    if (!unit) return;
    const value = E.sellValue(byId[unit.id].cost, unit.level, false, unit.paid);
    gold += value;
    if (selected.where === "board") board[selected.index] = null;
    else bench.splice(selected.index, 1);
    selected = null;
    hint = "ขาย " + byId[unit.id].th + " ได้ " + value + " ทอง" + (bag.relics.length ? " · Relic ในกระเป๋ายังอยู่ครบ " + bag.relics.length + " ชิ้น" : "");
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
    else if (screen === "shop") DigiRender.drawArena(ctx, w, h, null, shopFigures(), "shop", { baseHp: baseFor(round), baseMax: baseFor(round), backCount: rowCount(board, "back"), front: rowCount(board, "front"), back: rowCount(board, "back"), count: boardCount(), occupied: board.map(Boolean), hover, arena });
    else if (battle) DigiRender.drawArena(ctx, w, h, battle, null, "battle", { enemyName, inspectUid });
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

  function aiState() {
    const a = arenaAi || (room && room.commanders[1] && room.commanders[1].ai) || null;
    if (!a) return null;
    return { gold: a.gold, earned: a.earned, spent: a.spent, refunds: a.refunds, board: a.board, bench: a.bench, history: a.history, round: a.round };
  }
  function setBoardList(list) {
    board = emptyBoard();
    list.forEach((e) => { board[e.cell] = { id: e.id, level: e.level || 1 }; });
    if (room) room.commanders[0].board = board;
    drawShop();
  }

  window.__digi = {
    fps: () => fps,
    screen: () => screen,
    addGold: (n) => { gold += n; drawShop(); },
    setGold: (n) => { gold = n; drawShop(); },
    gold: () => gold,
    interest: (g) => E.interest(g === undefined ? gold : g),
    setShop: (ids) => { shop = ids.slice(); drawShop(); },
    buyTo: (shopIndex, cell) => { buyToCell(shopIndex, cell); drawShop(); },
    move: (from, to) => { dropOnCell({ where: "board", index: from }, to); drawShop(); },
    toBench: (cell) => { dropOnBench({ where: "board", index: cell }); drawShop(); },
    fight: () => startFight(),
    startArena: () => startRun("arena"),
    startRoom: () => startRun("room"),
    setSpeed: (s) => { speed = s; },
    setBoard: setBoardList,
    setBench: (list) => { bench = list.map((e) => ({ id: e.id, level: e.level || 1 })); drawShop(); },
    setGhost: (list, r) => { const b = emptyBoard(); list.forEach((e) => { b[e.cell] = { id: e.id, level: e.level || 1 }; }); localStorage.setItem(GHOST, JSON.stringify({ round: r || round, board: b })); },
    clearGhost: () => localStorage.removeItem(GHOST),
    lock: () => toggleShopLock(),
    toggleShopLock,
    pickRelic,
    giveRelic: (id) => { E.addRelic(bag, id); drawShop(); },
    sellSelected: () => sellSelected(),
    selectBoard: (cell) => { selected = board[cell] ? { where: "board", index: cell } : null; drawShop(); return !!selected; },
    setArena: (id) => { arena = C.getArena(id); if (screen === "shop") drawShop(); },
    reroll: () => document.getElementById("btnReroll").click(),
    pause: () => document.getElementById("btnPause").click(),
    okModal: () => document.getElementById("modalOk").click(),
    state: () => ({
      paused, screen, gold, interest: interestNow(), roundGold: roundGoldInfo, round, lives, wins, board, bench, shop, battle, mode, room, hint, speed,
      locked: shop.map((id) => !!(shopLock && id)), shopLocked: shopLock,
      arena: { id: arena.id, name: arena.name }, relicQueue: relicQueue.filter(validQueued).length + (relicOffer ? 1 : 0),
      relicOffer: relicOffer ? { stage: relicOffer.stage, ids: relicOffer.ids.slice(), unit: relicOffer.unit.id } : null,
      relics: bag.relics.slice(), permPow: bag.permPow, bargainUsed: bag.bargainUsed,
      ai: aiState(), rerollCost: rerollCost(),
    }),
  };

  fetch("units.json").then((r) => r.json()).then((data) => {
    units = data.units;
    relics = data.relics || [];
    units.forEach((u) => { byId[u.id] = u; });
    relics.forEach((r) => { relicById[r.id] = r; });
    E.setData(units, relics);
    return DigiRender.loadUnits(units);
  }).then(() => {
    renderTitleLevels();
    requestAnimationFrame(frame);
  });
})();
