/* Digigirl game v14 (commander pick, events, codex, profile, archetype highlights, rank shop). Was v13 (combo pills, anchored unit tooltip, combo panel). Was v11 (Batomon-style tier power curve). Was v10 (back-row poison + weak-unit buffs). Was v9 (gun-girl reworks + buff/effect UX). Was v8 (player-bag relics): shop with TFT-style interest, relics, whole-shop lock, random arenas, equal-gold Arena AI and local room. */
(function () {
  const canvas = document.getElementById("arena");
  const ctx = canvas.getContext("2d");
  // v17.1: if the main canvas loses its GPU backing (Android), the offscreen sprite / background caches are rebuilt too.
  canvas.addEventListener("contextrestored", () => { if (window.DigiRender) DigiRender.dropCaches("main-restored"); });
  canvas.addEventListener("contextlost", () => { if (window.DigiRender) DigiRender.dropCaches("main-lost"); });
  const C = DigiCombat;
  const E = DigiEco;
  const Run = DigiRun, A = DigiArch, Meta = DigiMeta, RD = DigiRunData, AD = DigiArchData;
  // v7: new key, so ghost boards saved by v5/v6 never inject old boards.
  const GHOST = "digigirl_arena_ghost_v14";
  const CELLS = 12;
  const MAX_ON_BOARD = C.MAX_UNITS;
  // PROPOSAL (Batomon-style run): 10 lives, a loss costs 1 life in rounds 1-2, 2 in rounds 3-4, 3 from round 5. 10 wins ends the run.
  const START_LIVES = RD.START_LIVES;
  function winTarget() { return Run.winTarget(S); }
  function lossCost(r) { return r <= 2 ? 1 : r <= 4 ? 2 : 3; }
  let units = [];
  let byId = {};
  let relics = [];
  let relicById = {};
  let screen = "title";
  let commander = "C01";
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
  let relicLog = [];
  let arena = C.ARENAS[0];
  let arenaAi = null;
  let aiBoard = null;
  let arenaPool = null; // v15: pool of 11 equal-gold Arena AIs (js/arena.js); the opponent is picked from it every round
  let losses = 0;
  let paused = false;
  let board = emptyBoard();
  let bench = [];
  let selected = null;
  let battle = null;
  let endHold = 0;
  let enemyName = "คู่แข่ง";
  let room = null;
  let hint = "ลากยูนิตลงช่องแนวหน้าหรือหลังฐาน วางได้รวม 12 ตัว (หน้า 6 หลัง 6) แบ่งหน้าหลังได้อิสระ";
  let hover = -1;
  let last = performance.now();
  let fps = 60;
  let drag = null;
  let hudKey = ""; // C4: battle HUD is built once and patched (no per-frame innerHTML)
  let speed = 1;
  // v14: the run state object. Run / Arch / Eco logic works on S; the scalar fields below live in this file's variables (adapter getters/setters),
  // everything else (relics, streak, tickets, flags, events...) is a plain property created by Run.newState().
  const S = {
    get gold() { return gold; }, set gold(v) { gold = v; },
    get lives() { return lives; }, set lives(v) { lives = v; },
    get wins() { return wins; }, set wins(v) { wins = v; },
    get round() { return round; }, set round(v) { round = v; },
    get board() { return board; }, set board(v) { board = v; },
    get bench() { return bench; }, set bench(v) { bench = v; },
    get shop() { return shop; }, set shop(v) { shop = v; },
    get shopLock() { return shopLock; }, set shopLock(v) { shopLock = v; },
    get rerollsThisRound() { return rerollsThisRound; }, set rerollsThisRound(v) { rerollsThisRound = v; },
    get lastWon() { return lastWon; }, set lastWon(v) { lastWon = v; },
    get commander() { return commander; }, set commander(v) { commander = v; },
  };
  const bag = S; // v8 name kept: bag.relics / bag.permPow / bag.bargainUsed are plain properties of S

  function emptyBoard() { return new Array(CELLS).fill(null); }
  function cellRow(i) { return i < 6 ? "front" : "back"; }
  function boardCount(b) { return (b || board).filter(Boolean).length; }
  function rowCount(b, row) { return (b || board).filter((u, i) => u && cellRow(i) === row).length; }
  function st() { return S; }
  function ownedList() { return E.ownedList(st()); }

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    syncInsets();
  }
  // C4: the shop camera frames the board between the REAL top bar and dock rectangles (render.js camera(), shop mode).
  function syncInsets() {
    if (!window.DigiRender || !DigiRender.setInsets) return;
    const hud = document.getElementById("hud"), dock = document.getElementById("shopPanel");
    if (!hud || !dock) return;
    const a = hud.getBoundingClientRect(), b = dock.getBoundingClientRect();
    const top = a.height ? a.bottom : 0, bottom = b.height ? b.top : window.innerHeight;
    DigiRender.setInsets({ top, bottom });
  }
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => syncInsets()); ro.observe(document.getElementById("hud")); ro.observe(document.getElementById("shopPanel")); }
  window.addEventListener("resize", resize);
  window.addEventListener("resize", () => { if (screen === "battle") drawRelicBag(); }); // v15: re-fit the one-row enemy relic strip
  resize();

  function income() { return Run.income(S); }
  function baseFor(r) { return C.baseFor(r); }
  function interestNow() { return E.interest(gold); }
  function makeUnit(id, level) { return Run.makeUnit(id, level || 1); }
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function archPill(def, small) {
    return ""; // v17 B2: no build/role label is shown to the player (abilities are read from the text)
    const a = A.archInfo(def.arch);
    if (!a) return "";
    return "<span class='apill" + (small ? " sm" : "") + "' style='--ac:" + a.color + "'>" + a.icon + " " + a.th.replace("สาย", "") + " · " + (AD.ROLES[def.arch_role] || { th: "" }).th + "</span>";
  }
  const tierWord = (def) => (def.tier === 7 ? "มิธิก" : "ระดับ " + def.tier);
  function relicName(id) { return relicById[id] ? relicById[id].name : ""; }
  function teamHas(id) { return bag.relics.indexOf(id) >= 0; }

  function show(id, on) { document.getElementById(id).classList.toggle("hidden", !on); }

  // ---------------------------------------------------------------- v14 profile, title, commander pick, events, run end
  let meta = Meta.load(localStorage);
  let modeRanked = false, modeExtended = false;
  const saveMeta = () => Meta.save(localStorage, meta);
  const cmdrOf = (id) => RD.COMMANDERS.find((c) => c.id === id) || null;
  const cmdrName = (id) => (cmdrOf(id) ? cmdrOf(id).th : "");
  const archTh = (id) => (A.archInfo(id) ? A.archInfo(id).th : "");
  function badgeChip(id) { const b = RD.BADGES.find((x) => x.id === id); return b ? "<span class='bdg' style='--bc:" + b.color + "'>" + b.th + "</span>" : ""; }
  function renderTitle() {
    const lad = Meta.ladderUnlocked(meta);
    const rank = lad ? "<b>" + Meta.rankLabel(meta.ladder) + "</b>" : "<span class='dim'>ลีกจัดอันดับ: ปลดล็อกเมื่อชนะครบ 10 ครั้งในหนึ่งรัน</span>";
    document.getElementById("profileBrief").innerHTML = "<div class='pbRow'><span>แรงก์ " + rank + "</span><span>รันที่จบ <b>" + meta.runs.completed + "</b></span><span>ชนะ 10 ครั้ง <b>" + meta.runs.wins10 + "</b></span><span>สติกเกอร์ <b>" + Meta.stickerCount(meta) + "</b></span>" + (meta.badges.equipped ? "<span>" + badgeChip(meta.badges.equipped) + "</span>" : "") + "</div>";
    const box = document.getElementById("modeRow");
    box.innerHTML = "";
    const mk = (label, on, locked, fn, title) => { const b = document.createElement("button"); b.textContent = label + (locked ? " 🔒" : ""); if (on) b.classList.add("on"); if (locked) b.classList.add("locked"); b.title = title || ""; b.onclick = () => { if (!locked) fn(); }; box.appendChild(b); };
    mk("รันปกติ", !modeRanked, false, () => { modeRanked = false; renderTitle(); }, "ไม่นับแรงก์");
    mk("จัดอันดับ", modeRanked, !lad, () => { modeRanked = true; modeExtended = false; renderTitle(); }, lad ? "ดาว +(ชนะ − 5) ต่อรัน" : "ปลดล็อกหลังชนะ 10 ครั้งครั้งแรก");
    mk("Extended 15 ชนะ", modeExtended, !Meta.extendedUnlocked(meta), () => { modeExtended = !modeExtended; if (modeExtended) modeRanked = false; renderTitle(); }, Meta.extendedUnlocked(meta) ? "เป้าหมาย 15 ชนะ ไม่นับแรงก์" : "ปลดล็อกหลังชนะ 10 ครั้งครั้งแรก");
    document.getElementById("levelNote").textContent = modeRanked ? "จัดอันดับ: จบรันแล้วดาว +(ชนะ − 5) · ครบ 5 ดาวเลื่อนดิวิชัน" : modeExtended ? "Extended: เป้าหมาย 15 ชนะ ยังไม่นับแรงก์" : "เริ่มรันแล้วเลือกผู้บัญชาการ 1 จาก 3";
  }
  function weightedPick3(rng) {
    const pool = RD.COMMANDERS.slice(), out = [];
    for (let k = 0; k < 3; k++) {
      const tot = pool.reduce((a, c) => a + c.w, 0);
      let t = rng() * tot, idx = 0;
      for (let i = 0; i < pool.length; i++) { t -= pool[i].w; if (t <= 0) { idx = i; break; } }
      out.push(pool.splice(idx, 1)[0]);
    }
    return out;
  }
  let pickMode = "arena";
  function showPick(m) {
    pickMode = m;
    show("title", false); show("play", false); show("pick", true);
    screen = "pick";
    const box = document.getElementById("pickCards");
    box.innerHTML = "";
    const go = document.getElementById("btnPickGo");
    go.disabled = true; go.textContent = "เลือกผู้บัญชาการก่อน";
    let chosen = null;
    weightedPick3(Math.random).forEach((c) => {
      const a = A.archInfo(c.build);
      const el = document.createElement("button");
      el.className = "pcard";
      el.style.setProperty("--ac", a ? a.color : "#8B5CF6");
      el.dataset.cmdr = c.id;
      // C4: commander card = big emblem on a tinted backdrop, name, ability box (readable), selected ring + explicit confirm
      const parts = String(c.text).split(" · ");
      el.innerHTML = "<div class='pArt'><span class='pIcon'>" + c.icon + "</span><span class='pTick'>✓</span></div><div class='pName'>" + esc(c.th) + "</div><div class='pEn'>" + esc(c.en) + "</div>" +
        "<div class='pText'>" + parts.map((t) => "<div class='pLine'>" + esc(t) + "</div>").join("") + "</div><div class='pPick'>แตะเพื่อเลือก</div>";
      el.onclick = () => {
        chosen = c.id;
        box.querySelectorAll(".pcard").forEach((x) => { x.classList.toggle("sel", x === el); x.querySelector(".pPick").textContent = x === el ? "เลือกแล้ว" : "แตะเพื่อเลือก"; });
        go.disabled = false; go.textContent = "ยืนยัน · " + c.th;
      };
      el.ondblclick = () => beginRun(pickMode, c.id);
      box.appendChild(el);
    });
    go.onclick = () => { if (chosen) beginRun(pickMode, chosen); };
    document.getElementById("pickNote").textContent = "อ่านความสามารถให้ครบก่อนเลือก · ดับเบิลคลิกเพื่อเลือกและเริ่มทันที";
  }
  function openProfile() {
    const el = document.getElementById("profile");
    const lad = meta.ladder, unl = Meta.ladderUnlocked(meta);
    let stars = "";
    for (let i = 0; i < RD.LADDER.starsPerDivision; i++) stars += "<i class='" + (unl && lad.tier < RD.LADDER.tiers.length - 1 && i < lad.stars ? "on" : "") + "'>★</i>";
    const units = E.getData().units.filter((u) => u.tier <= 6);
    const book = units.map((u) => { const k = Meta.stickersOf(meta, u.id); return "<div class='bk" + (k.won ? " won" : "") + "' title='" + u.th + "'><span class='bkIc' style='background-image:url(assets/units/" + u.id.toLowerCase().replace("-", "") + ".png)'></span><em>" + (k.won ? "🥉" : "·") + (k.medal10 ? "🏅" : "·") + (k.lv3 ? "⭐" : "·") + "</em></div>"; }).join("");
    const evs = Meta.eventUnlocks(meta).map((e) => "<li class='" + (e.open ? "ok" : "") + "'>" + (e.open ? "✔" : "🔒") + " " + e.th + " <span>เล่นจบ " + e.gate + " รัน (" + Math.min(meta.runs.completed, e.gate) + "/" + e.gate + ")</span></li>").join("");
    const bd = RD.BADGES.map((b) => { const own = meta.badges.owned.indexOf(b.id) >= 0; return "<button class='bdgBtn" + (own ? " own" : "") + (meta.badges.equipped === b.id ? " eq" : "") + "' data-badge='" + b.id + "' style='--bc:" + b.color + "' title='" + b.cond + "'>" + (own ? "" : "🔒 ") + b.th + "<em>" + b.cond + "</em></button>"; }).join("");
    const cmds = RD.COMMANDERS.map((c) => { const r = meta.book.commanders[c.id]; return "<tr><td>" + c.icon + " " + c.th + "</td><td>" + (r ? r.runs : 0) + "</td><td>" + (r ? r.win10 : 0) + "</td></tr>"; }).join("");
    const hist = meta.history.slice(0, 8).map((h) => "<li>" + cmdrName(h.commander) + " · ชนะ " + h.wins + (h.won ? " ★" : "") + " · รอบ " + h.round + (h.ranked ? " · จัดอันดับ" : "") + (h.extended ? " · Extended" : "") + "</li>").join("") || "<li class='dim'>ยังไม่มีประวัติ</li>";
    el.innerHTML = "<div class='pfPanel'><div class='pfTop'><h2>โปรไฟล์ผู้เล่น</h2><button class='cxClose' data-act='pfClose' aria-label='ปิด'>✕</button></div><div class='pfGrid'>" +
      "<section class='pfRank'><h3>แรงก์</h3><div class='pfBig'>" + (unl ? Meta.rankLabel(lad) : "ยังไม่ปลดล็อก") + "</div><div class='pfStars'>" + stars + "</div><p class='dim'>" + (unl ? "ดาว +(ชนะ − 5) ต่อรันจัดอันดับ · ครบ 5 ดาวเลื่อนดิวิชัน (4 → 1) · มาสเตอร์ไม่มีดิวิชัน · แรงก์สูงสุด: " + RD.LADDER.tiers[lad.peakTier] + (lad.peakTier < 5 ? " " + lad.peakDiv : "") : "ชนะครบ 10 ครั้งในหนึ่งรัน เพื่อปลดล็อกลีกจัดอันดับและโหมด Extended") + "</p>" +
      "<div class='pfStats'><span>รันที่จบ <b>" + meta.runs.completed + "</b></span><span>ชนะ 10 ครั้ง <b>" + meta.runs.wins10 + "</b> (" + Meta.winRate(meta) + "%)</span><span>ชนะดีสุด <b>" + meta.runs.bestWins + "</b></span><span>จัดอันดับ <b>" + meta.runs.ranked + "</b> รัน</span></div></section>" +
      "<section class='pfUnl'><h3>ปลดล็อก</h3><ul>" + evs + "<li class='" + (Meta.extendedUnlocked(meta) ? "ok" : "") + "'>" + (Meta.extendedUnlocked(meta) ? "✔" : "🔒") + " โหมด Extended (15 ชนะ) <span>ชนะ 10 ครั้งครั้งแรก</span></li><li class='" + (unl ? "ok" : "") + "'>" + (unl ? "✔" : "🔒") + " ลีกจัดอันดับ <span>ชนะ 10 ครั้งครั้งแรก</span></li></ul><p class='dim'>ไม่มีสิ่งใดในนี้เพิ่มพลังในเกม ปลดล็อกแค่เนื้อหาเพิ่ม</p></section>" +
      "<section class='pfBadges'><h3>กรอบป้าย (ตกแต่งเท่านั้น)</h3><div class='bdgGrid'>" + bd + "</div></section>" +
      "<section class='pfBook'><h3>สมุดสะสม · สติกเกอร์ " + Meta.stickerCount(meta) + " <span class='dim'>🥉 ชนะด้วย · 🏅 ชนะ 10 ครั้งด้วย · ⭐ LV3 ตอนชนะ 10 ครั้ง</span></h3><div class='bkGrid'>" + book + "</div></section>" +
      "<section class='pfHist'><h3>ผู้บัญชาการและประวัติ</h3><table><tr><th>ผู้บัญชาการ</th><th>รัน</th><th>ชนะ 10</th></tr>" + cmds + "</table><ul>" + hist + "</ul></section></div></div>";
    el.classList.add("show");
  }
  function closeProfile() { document.getElementById("profile").classList.remove("show"); }
  document.getElementById("profile").addEventListener("click", (ev) => {
    const b = ev.target.closest && ev.target.closest("button");
    if (!b) return;
    if (b.dataset.act === "pfClose") closeProfile();
    if (b.dataset.badge && meta.badges.owned.indexOf(b.dataset.badge) >= 0) { meta.badges.equipped = b.dataset.badge; saveMeta(); openProfile(); renderTitle(); }
  });
  function codexCtx() { return { meta: () => meta }; }
  function openCodex(opt) { DigiCodex.open(Object.assign({ ctx: codexCtx() }, opt || {})); }
  // v18 Job B: Unit Appendix (สมุดยูนิต). Overlay only: no run / shop / battle state is touched; the battle loop in frame() waits while it is open.
  function openAppx(opt) { if (typeof hideTip === "function") hideTip(); DigiAppx.open(opt || {}); }
  DigiAppx.setHooks({ openHelp: () => { DigiAppx.hide(); openCodex({ tab: "help", ctx: { meta: () => meta, onClose: () => DigiAppx.open() } }); } });

  // Events (before round 3 / 6 / 9) and Second Chance: 3 choices (power / engine / gold).
  let evCur = null;
  const evQueue = [];
  function nextEvent() { if (!evCur && evQueue.length) openEvent(evQueue.shift()); }
  function openEvent(ev) {
    evCur = ev;
    const sc = ev.id === "EV99";
    document.getElementById("evTag").textContent = sc ? "โอกาสที่สอง · ครั้งเดียวต่อรัน" : "เหตุการณ์ก่อนรอบ " + round + " · ระดับ " + ev.tier;
    document.getElementById("evTitle").textContent = ev.th + " · " + ev.en;
    document.getElementById("evIntro").textContent = ev.intro;
    const box = document.getElementById("evChoices");
    box.innerHTML = "";
    ev.choices.forEach((c, i) => {
      const b = document.createElement("button");
      b.className = "evChoice k-" + c.k;
      b.dataset.choice = String(i);
      b.innerHTML = "<span class='evIc'>" + ({ power: "⚔", engine: "⚙", gold: "<i class='coin'></i>" })[c.k] + "</span><em>" + ({ power: "พลังทันที", engine: "เครื่องยนต์ระยะยาว", gold: "ทอง" })[c.k] + "</em><b>" + c.th + "</b><span class='evDesc'>" + c.desc + "</span><span class='evGo'>เลือกอย่างนี้</span>";
      b.onclick = () => chooseEvent(i);
      box.appendChild(b);
    });
    document.getElementById("evNote").textContent = "เลือกได้ 1 อย่าง ตัดสินใจก่อนเริ่มรอบ";
    document.getElementById("eventModal").classList.add("show");
    Meta.noteSeen(meta, "events", ev.id); saveMeta();
    hideTip();
  }
  function chooseEvent(i) {
    if (!evCur) return false;
    const ev = evCur;
    evCur = null;
    const notes = Run.applyEvent(S, ev, i, Math.random);
    document.getElementById("eventModal").classList.remove("show");
    hint = ev.th + ": " + ev.choices[i].th + " · " + notes.join(" · ");
    selected = null;
    tryMerge();
    if (screen === "shop") drawShop();
    nextEvent();
    return true;
  }
  document.getElementById("eventModal").addEventListener("click", (ev) => { const b = ev.target.closest && ev.target.closest(".evChoice"); if (b && evCur) chooseEvent(+b.dataset.choice); });

  // Run end: record permanent progression and describe the result.
  function runSummary(won) {
    const mythic = S.board.concat(S.bench).filter((u) => u && byId[u.id] && byId[u.id].tier === 7).map((u) => u.id);
    const ranked = modeRanked && Meta.ladderUnlocked(meta) && !S.extended;
    const lad0 = Meta.rankLabel(meta.ladder);
    const out = Meta.recordRun(meta, { commander: S.commander, wins, round, ranked, extended: S.extended, board: S.board.filter(Boolean), relics: S.relics.slice(), events: S.eventLog.map((e) => e.ev), mythic, t: Date.now() });
    saveMeta();
    let t = "ไปถึงรอบ " + round + " · " + hudRun() + " · ผบ. " + cmdrName(S.commander);
    if (ranked) t += "\nแรงก์: " + lad0 + " → " + Meta.rankLabel(meta.ladder) + " (ดาว " + (out.starsDelta >= 0 ? "+" : "") + out.starsDelta + ")";
    if (out.unlockedLadder) t += "\nปลดล็อก: ลีกจัดอันดับ";
    if (out.unlockedExtended) t += "\nปลดล็อก: โหมด Extended 15 ชนะ";
    out.unlockedEvents.forEach((id) => { const e = RD.EVENTS.find((x) => x.id === id); if (e) t += "\nปลดล็อกเหตุการณ์: " + e.th; });
    out.newBadges.forEach((id) => { const b = RD.BADGES.find((x) => x.id === id); if (b) t += "\nได้กรอบใหม่: " + b.th; });
    return t;
  }

  function setShopUi(on) {
    ["shopPanel", "bench", "btnReroll", "btnLock", "btnSell", "btnFight"].forEach((id) => show(id, on)); // v15: team archetype panel + combo strip removed (Batomon has no team synergy panel)
    if (!on) show("giftShop", false); // v16: the gift box shows only in the shop (drawGiftBox)
    show("btnSpeed", !on);
    show("btnPause", !on);
    show("odds", on);
    const pl = document.getElementById("play");
    pl.classList.toggle("mode-shop", on); pl.classList.toggle("mode-battle", !on); // C4: one class drives the top bar / button placement (css/ui17.css)
    document.getElementById("fxLegend").classList.remove("open"); // C4: status legend is a "?" popover, hidden until asked for
    document.getElementById("fxLegend").classList.toggle("battle", !on);
    hudKey = "";
    const rbag = document.getElementById("relicBag"); // C4: in battle the player's relic bag rides in the bottom-left strip (the dock is hidden)
    if (on) document.getElementById("dockTop").insertBefore(rbag, document.getElementById("giftShop"));
    else document.getElementById("actions").insertBefore(rbag, document.getElementById("hint"));
    if (window.DigiRender && DigiRender.setInsets) requestAnimationFrame(syncInsets);
  }

  function pickArena() {
    const others = C.ARENAS.filter((a) => a.id !== arena.id);
    arena = others[Math.floor(Math.random() * others.length)];
  }

  function openShop() {
    screen = "shop";
    tipHover = null;
    drawRelicBag();
    battle = null;
    show("title", false);
    show("pick", false);
    show("play", true);
    setShopUi(true);
    pickArena();
    const rs = Run.roundStart(S, Math.random); // income, interest, relic gold, unit/commander gold, eggs (same code the Arena AI uses)
    roundGoldInfo = rs;
    if (mode === "room") aiShop(); else { DigiArena.advance(arenaPool, round, Math.random); arenaAi = null; aiBoard = null; } // v15: every pool AI shops; the opponent is matched at fight start
    Run.rollShop(S, Math.random);
    noteMythicSeen();
    hint = "รอบ " + round + " · ได้ทอง +" + rs.total + " (รายได้ " + rs.income + (rs.interest ? " · ดอกเบี้ย " + rs.interest : "") + (rs.relic ? " · Relic " + rs.relic : "") + (rs.extra ? " · ผบ. " + rs.extra : "") + ")" + (rs.notes.length ? " · " + rs.notes.join(" · ") : "");
    tryMerge();
    drawShop();
    if (rs.event) evQueue.push(rs.event);
    nextEvent();
  }
  function noteMythicSeen() {
    let any = false;
    shop.forEach((id) => { if (id && byId[id] && byId[id].tier === 7) { Meta.noteSeen(meta, "mythic", id); any = true; } });
    if (any) saveMeta();
  }

  // Whole-shop lock, exact behaviour:
  //  - ล็อคร้าน toggles ONE flag. While it is ON every unit still in the shop is locked (empty slots hold nothing).
  //  - Buying a unit empties its slot; an empty slot is never locked and never refilled until a reroll or the next round.
  //  - At the next round the locked units carry over unchanged, empty slots get fresh units, and the lock resets to OFF (Batomon).
  //  - With the lock OFF, a new round rolls all 5 slots from scratch (unbought units are not kept).
  //  - Reroll (costs gold) refills only the empty/unlocked slots while the lock is ON and then turns the lock OFF (reroll unfreezes);
  //    with the lock OFF it rerolls every slot.
  function rerollShop() { Run.rollShop(S, Math.random); noteMythicSeen(); }
  function toggleShopLock() {
    if (screen !== "shop") return;
    if (!shopLock && !shop.some(Boolean)) { hint = "ไม่มียูนิตในร้านให้ล็อค"; drawShop(); return; }
    shopLock = !shopLock;
    hint = shopLock ? "ล็อคร้านแล้ว ยูนิตที่เหลือจะไม่ถูกรีโรลและอยู่ถึงรอบหน้า (รีโรลจะปลดล็อค)" : "ปลดล็อคร้านแล้ว";
    drawShop();
  }
  function rerollCost() { return Run.rerollCost(S); }

  // v13: any shop unit already owned (board or bench) is a duplicate -> pulsing glow + "ซ้ำ" badge; hot = the buy would merge now.
  function mergeBadge(id) {
    let l1 = 0, l2 = 0, l3 = 0;
    ownedList().forEach((it) => { if (it.u.id === id) { if (it.u.level === 1) l1++; else if (it.u.level === 2) l2++; else l3++; } });
    const need = E.fastNeed(S, id) - 1; // copies you must already own before this buy merges (2 normally, 1 for fast-merge species)
    if (l1 === need && l2 >= 1) return { text: "ซ้ำ · อัป LV3!", cls: "hot" };
    if (l1 === need) return { text: "ซ้ำ · อัป LV2!", cls: "hot" };
    if (l1 >= 1) return { text: "มี " + l1 + "/" + (need + 1), cls: "" };
    if (l2 >= 1) return { text: "มี LV2 · อีก " + (need + 1), cls: "" };
    if (l3 >= 1) return { text: "มี LV3 แล้ว", cls: "" };
    return null;
  }
  function oddsText() {
    const row = Run.oddsRow(S);
    const lock = Run.noTierMax(S);
    return "<span class='rk'>แรงก์ร้าน " + Run.rank(S) + "</span>" + row.map((p, i) => "<span class='t" + (i + 1) + (p ? "" : " zero") + "'>ระดับ" + (i + 1) + " " + (Math.round(p * 10) / 10) + "%</span>").join("") + (lock ? "<span class='nolow'>ไม่ขายระดับ 1–" + lock + "</span>" : "");
  }

  // v17.2: the Streak count is shown only inside the tooltip of an ability that uses it (C11, RL-2-14, streak-trait units).
  const STREAK_UNITS = ["DG-202", "DG-304", "DG-403", "DG-408", "DG-507"];
  function streakNowTxt() { return "Streak ตอนนี้ " + (S.streak || 0); }
  function hudRun() {
    return "ชนะ " + wins + "/" + winTarget() + " · ชีวิต " + lives + "/" + START_LIVES; // v17.2: generic Streak count removed (no reward by itself; streak abilities show it in their own tooltip)
  }
  function pipsHtml() {
    let h = "<span class='pips' title='ทองสะสมถึงรอบหน้า: ทุก 10 ทอง = ดอกเบี้ย +1 (ไม่มีเพดาน · แถบแสดง 5 ช่องแรก)'>";
    for (let i = 0; i < 5; i++) {
      const f = Math.max(0, Math.min(1, (gold - i * 10) / 10));
      h += "<i class='" + (f >= 1 ? "full" : "") + "'><b style='width:" + Math.round(f * 100) + "%'></b></i>";
    }
    if (gold >= 60) h += "<small>+" + (Math.floor(gold / 10) - 5) + "</small>"; // v17: no interest cap, the 5 pips are only the first 5 steps
    return h + "</span>";
  }
  function setArenaPanel(on, battleMode) {
    const el = document.getElementById("arenaInfo");
    el.classList.toggle("hidden", !on);
    el.classList.toggle("battle", !!battleMode);
    if (on) { el.innerHTML = "<b>สนามรอบนี้: " + arena.name + "</b><span class='aiSum'>" + arena.sum + "</span>"; el.title = arena.sum; }
  }

  // Relic bag tray: chips with stack counts, hover/click shows the full Thai description.
  function relicBagHtml(list, perm, own) {
    const order = [], cnt = {};
    (list || []).forEach((id) => { if (!cnt[id]) order.push(id); cnt[id] = (cnt[id] || 0) + 1; });
    if (!order.length) return "<span class='rbEmpty'>ยังไม่มี Relic · รวมยูนิตเป็น LV2/LV3 เพื่อเลือก</span>";
    return order.map((id) => {
      const r = relicById[id] || { name: id, effect: "", stage: 1 };
      const extra = (id === "RL-1-02" && perm ? " · ตอนนี้ POW ถาวร +" + Math.round(perm * 100) + "%" : "") + (id === "RL-2-14" && own ? " · <span style='white-space:nowrap'>" + streakNowTxt() + "</span>" : "");
      return "<button type='button' class='rbChip s" + r.stage + (r.unique ? " uniq" : "") + "' data-relic='" + id + "'><span class='rlIc sm'>" + relicIcon(id) + "</span><span class='rbName'>" + r.name + "</span>" +
        (cnt[id] > 1 ? "<span class='rbN'>x" + cnt[id] + "</span>" : "") +
        "<span class='rbTip'><b>" + r.name + "</b> · " + tierBadge(r.stage) + " · " + stackLabel(r) + "<br>" + r.effect + extra + "</span></button>";
    }).join("");
  }
  document.addEventListener("click", (ev) => {
    const chip = ev.target.closest && ev.target.closest(".rbChip");
    document.querySelectorAll(".rbChip.open").forEach((c) => { if (c !== chip) c.classList.remove("open"); });
    if (chip) chip.classList.toggle("open");
  });
  // v17.2: #relicBagChips scrolls (overflow-y: auto), which clipped the relic tooltip drawn above the chip, so the tooltip is placed as position: fixed.
  function placeRbTip(chip) {
    if (!chip) return;
    // .rbChip:hover sets filter, which makes the chip the containing block for position: fixed, so the tooltip is moved to <body> while shown.
    let tip = chip._rbTip || chip.querySelector(":scope > .rbTip");
    if (!tip) return;
    chip._rbTip = tip;
    if (tip.parentElement !== document.body) document.body.appendChild(tip);
    tip.classList.add("rbTipFixed");
    const open = chip.matches(":hover") || chip.matches(":focus") || chip.classList.contains("open");
    tip.style.display = open ? "block" : "none";
    if (!open) return;
    const c = chip.getBoundingClientRect();
    tip.style.position = "fixed"; tip.style.bottom = "auto"; tip.style.right = "auto";
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let left = chip.closest("#foeRelics") ? c.right - w : c.left;
    left = Math.max(4, Math.min(left, innerWidth - w - 4));
    let top = c.top - h - 8;
    if (top < 4) top = c.bottom + 6;
    tip.style.left = Math.round(left) + "px"; tip.style.top = Math.round(top) + "px";
  }
  document.addEventListener("mouseover", (ev) => { const chip = ev.target.closest && ev.target.closest(".rbChip"); if (chip) placeRbTip(chip); });
  document.addEventListener("click", (ev) => { const chip = ev.target.closest && ev.target.closest(".rbChip"); if (chip) placeRbTip(chip); });
  document.addEventListener("focusin", (ev) => { const chip = ev.target.closest && ev.target.closest(".rbChip"); if (chip) placeRbTip(chip); });
  document.addEventListener("mouseout", (ev) => { const chip = ev.target.closest && ev.target.closest(".rbChip"); if (chip && chip._rbTip && !(ev.relatedTarget && chip.contains(ev.relatedTarget))) setTimeout(() => placeRbTip(chip), 0); });
  document.addEventListener("focusout", (ev) => { const chip = ev.target.closest && ev.target.closest(".rbChip"); if (chip && chip._rbTip) setTimeout(() => placeRbTip(chip), 0); });
  function dropLooseRbTips() { document.querySelectorAll("body > .rbTipFixed").forEach((t) => t.remove()); }
  function drawRelicBag() {
    dropLooseRbTips(); // v17.2
    const el = document.getElementById("relicBagChips");
    if (el) el.innerHTML = relicBagHtml(bag.relics, bag.permPow, true);
    const bagEl = document.getElementById("relicBag");
    if (bagEl) bagEl.classList.toggle("battleBag", screen === "battle");
    const foe = document.getElementById("foeRelics");
    if (foe) {
      // v15: enemy relics sit under the top-right HUD in ONE row (never over the enemy base panel); extra chips fold into a "+N" chip.
      const show = screen === "battle" && battle && battle.enemyRelicsShown && battle.enemyRelicsShown.length;
      const key = show ? battle.enemyRelicsShown.join(",") + "|" + innerWidth + "x" + innerHeight : "";
      if (foe.dataset.key !== key) {
        foe.dataset.key = key;
        if (!show) foe.innerHTML = "";
        else {
          const hr = document.getElementById("hudRight");
          foe.style.top = Math.round((hr ? hr.getBoundingClientRect().bottom : 56) + 6) + "px";
          foe.innerHTML = "<span class='rbLabel'>Relic คู่แข่ง</span>" + relicBagHtml(battle.enemyRelicsShown, battle.enemyPermShown);
          const chips = [...foe.querySelectorAll(".rbChip")];
          const rowTop = (foe.querySelector(".rbLabel") || chips[0]).offsetTop;
          const over = () => chips.filter((c) => c.isConnected && c.offsetTop > rowTop + 10);
          if (over().length) {
            const more = document.createElement("span"); more.className = "rbChip s1 rbMore"; more.innerHTML = "<span class='rbName'>+99</span>"; foe.appendChild(more); // sized like the final chip while measuring
            const hidden = [];
            for (let i = chips.length - 1; i >= 0 && (over().length || more.offsetTop > rowTop + 10); i--) { hidden.unshift(chips[i].querySelector(".rbName").textContent + (chips[i].querySelector(".rbN") ? " " + chips[i].querySelector(".rbN").textContent : "")); chips[i].remove(); }
            more.innerHTML = "<span class='rbName'>+" + hidden.length + "</span><span class='rbTip'><b>Relic คู่แข่งอื่น ๆ</b><br>" + hidden.join(" · ") + "</span>";
            more.tabIndex = 0;
          }
        }
      }
    }
  }
  // v16: shop gift box (rare offer outside the 5 unit slots, Run.GIFT_BOX)
  function drawGiftBox() {
    const el = document.getElementById("giftShop");
    if (!el) return;
    const b = screen === "shop" ? S.giftBox : null;
    el.classList.toggle("hidden", !b);
    if (!b) { el.dataset.key = ""; return; }
    const g = Run.GIFT_BOX[b.tier], up = b.tier < 6 && (commander === "C15" || bag.relics.indexOf("RL-1-13") >= 0);
    const key = b.tier + "|" + b.cost + "|" + (gold >= b.cost) + "|" + up;
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    el.className = "gb" + b.tier;
    el.innerHTML = "<span class='rbLabel'>ของขวัญในร้าน</span><button id='btnGiftBox' class='gbBtn'" + (up ? " title='+1 ระดับจาก" + (commander === "C15" ? "ผู้บัญชาการนักล่าสมบัติ" : "การใช้แผนที่สมบัติ") + "'" : "") + (gold >= b.cost ? "" : " disabled") + ">" +
      // v17.2: always 3 short no-wrap lines (name / tier + cost / what you get) so the box fits the dock row at every size (was up to 5 wrapped lines, overflowed at 1280x800).
      "<span class='gbIcon'>🎁</span><span class='gbTxt'><b class='gbLine'>" + g.th + "</b><span class='gbLine'><span class='rtier t" + b.tier + "'>" + tierBadge(b.tier) + "</span> <span class='gbCost'>" + b.cost + " ทอง</span></span>" +
      "<span class='gbLine'>Relic สุ่ม 1 ชิ้น" + (up ? " · <i>+1 ระดับ</i>" : "") + "</span></span></button>";
    document.getElementById("btnGiftBox").onclick = buyGiftBox;
  }
  function buyGiftBox() {
    if (screen !== "shop" || relicOffer || !S.giftBox) return false;
    if (gold < S.giftBox.cost) { hint = "ทองไม่พอซื้อกล่องของขวัญ"; drawShop(); return false; }
    const got = Run.buyGiftBox(S, Math.random);
    if (!got) return false;
    relicLog.push(got.id);
    hint = "เปิดกล่องของขวัญ: ได้ Relic " + relicName(got.id) + " (ระดับ " + got.tier + ")" + (got.dup ? " x2" : "") + " · เข้ากระเป๋า Relic แล้ว";
    drawShop();
    return true;
  }
  function drawShop() {
    drawRelicBag();
    drawGiftBox();
    const nF = rowCount(board, "front"), nB = rowCount(board, "back");
    const cm = cmdrOf(commander);
    document.getElementById("hudLeft").innerHTML = "<div class='cmdCard' title='" + esc(cm ? cm.th + " · " + cm.text + (commander === "C11" ? " · " + streakNowTxt() : "") : "") + "'><span class='cmdIc'>" + (cm ? cm.icon : "◆") + "</span><span class='cmdTx'><b>ผบ. " + esc(cmdrName(commander)) + "</b><span class='cmdAb'>" + (commander === "C11" ? streakNowTxt() + " · " : "") + esc(cm ? cm.text : "") + "</span></span></div>";
    let tro = "";
    for (let i = 0; i < winTarget(); i++) tro += "<i class='" + (i < wins ? "on" : "") + "'></i>";
    document.getElementById("hudMid").innerHTML = "<div class='roundChip'><small>" + (mode === "arena" ? "Arena" : "ห้อง " + room.code) + "</small><b>รอบ " + round + "</b></div>" +
      "<div class='livesChip' title='ชีวิตที่เหลือ · แพ้รอบนี้เสีย " + lossCost(round) + " ชีวิต'><span class='heart'>♥</span><b class='num'>" + lives + "</b><small>/" + START_LIVES + "</small><em>แพ้ −" + lossCost(round) + "</em></div>" +
      "<div class='trophyChip' title='ชนะ " + wins + "/" + winTarget() + "'><span class='trophyIc'>🏆</span><span class='trophies" + (winTarget() > 10 ? " long" : "") + "'>" + tro + "</span><b class='num'>" + wins + "/" + winTarget() + "</b></div>"; // v17.2: generic Streak chip removed
    document.getElementById("hudRight").innerHTML = "<div class='boardChip' title='วางบนกระดาน " + boardCount() + "/" + MAX_ON_BOARD + " · แนวหน้า " + nF + " · หลังฐาน " + nB + "'><small>กระดาน</small><b class='num'>" + boardCount() + "/" + MAX_ON_BOARD + "</b></div>" +
      "<div class='baseChip' title='HP ฐานของแต่ละฝั่งรอบนี้'><small>ฐานรอบนี้</small><b class='num'>" + baseFor(round) + "</b></div>" +
      "<div class='goldChip'><span class='coin'></span><span class='goldTx'><b class='num'>" + gold + "</b><span class='intr'>+" + interestNow() + " ดอกเบี้ย</span></span>" + pipsHtml() + "</div>";
    setArenaPanel(true, false);
    const cost = rerollCost();
    const rb = document.getElementById("btnReroll");
    rb.innerHTML = "<span class='tbIc'>↻</span><span class='tbTx'>รีโรล</span><span class='coinPill'>" + cost + "</span>";
    rb.title = "รีโรลร้าน " + cost + " ทอง";
    rb.classList.toggle("poor", gold < cost);
    const tk = document.getElementById("btnTicket");
    tk.classList.toggle("hidden", !(S.tickets > 0));
    tk.textContent = "ตั๋วแดง x" + (S.tickets || 0);
    const lockBtn = document.getElementById("btnLock");
    lockBtn.innerHTML = "<span class='tbIc'>" + (shopLock ? "🔓" : "🔒") + "</span><span class='tbTx'>" + (shopLock ? "ปลดล็อค" : "ล็อคร้าน") + "</span>";
    lockBtn.classList.toggle("on", shopLock);
    lockBtn.title = "ล็อคยูนิตที่เหลือในร้านทั้งหมดไว้ถึงรอบหน้า (รีโรลจะปลดล็อค)";
    setHint(hint);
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
        empty.innerHTML = "<b>ว่าง</b><small>ซื้อแล้ว</small>";
        cards.appendChild(empty);
        return;
      }
      const el = cardEl(byId[id], "shop", i);
      if (shopLock) {
        el.classList.add("locked");
        const lk = document.createElement("div");
        lk.className = "ribbon lockRib";
        lk.textContent = "🔒 ล็อคแล้ว";
        el.appendChild(lk);
      }
      const badge = mergeBadge(id);
      if (badge) {
        el.classList.add("dupe");
        if (badge.cls === "hot") el.classList.add("dupeHot");
        const b = document.createElement("div");
        b.className = "ribbon mergeRib " + badge.cls;
        b.textContent = badge.cls === "hot" ? "รวมได้! " + badge.text.replace("ซ้ำ · ", "") : badge.text;
        b.title = badge.text;
        el.appendChild(b);
      }
      if (gold < Run.priceAt(S, i)) el.classList.add("poor");
      cards.appendChild(el);
    });
    const benchBox = document.getElementById("benchCards");
    benchBox.innerHTML = "";
    bench.forEach((u, i) => benchBox.appendChild(cardEl(byId[u.id], "bench", i, u)));
    for (let i = bench.length; i < 4; i++) {
      const empty = document.createElement("div");
      empty.className = "card empty";
      empty.innerHTML = "<b>ว่าง</b>";
      benchBox.appendChild(empty);
    }
    drawComboPanel();
    drawComboStrip();
    refreshTip();
    fitShopArt();
  }
  // v17.1: narrow shop cards (magazine layout, css/ui17.css v17.1 block): give each card the tallest full-body art stage that still leaves room
  // for its whole skill text above the stats line (binary search on --ah, a few px steps). Wide cards: the art spans the card, nothing to fit.
  function fitShopArt() {
    const box = document.getElementById("shopCards");
    if (!box) return;
    if (box.clientWidth >= 1150) { // wide cards: a very long skill text gets a slimmer art column (37% -> down to 27%) instead of running into the stats line
      box.querySelectorAll(".card:not(.empty)").forEach((card) => {
        const sp = card.querySelector(".sp"), foot = card.querySelector(".cFoot");
        if (!sp || !foot) return;
        card.style.removeProperty("--aw");
        for (let aw = 35; aw >= 27 && sp.getBoundingClientRect().bottom > foot.getBoundingClientRect().top - 2; aw -= 2) card.style.setProperty("--aw", aw + "%");
      });
      return;
    }
    box.querySelectorAll(".card:not(.empty)").forEach((card) => {
      const sp = card.querySelector(".sp"), foot = card.querySelector(".cFoot"), pt = card.querySelector(".portrait");
      if (!sp || !foot || !pt) return;
      const fits = () => { const lim = foot.getBoundingClientRect().top - 2; return sp.getBoundingClientRect().bottom <= lim && pt.getBoundingClientRect().bottom <= lim + 1; };
      card.classList.remove("dense");
      const inner = card.clientHeight - 26;
      let lo = 64, hi = Math.max(64, Math.floor(inner * 0.8));
      card.style.setProperty("--ah", hi + "px");
      if (fits()) return;
      card.style.setProperty("--ah", lo + "px");
      if (!fits()) card.classList.add("dense"); // very long skill text on a small card: 1 px smaller text, art keeps its minimum
      while (hi - lo > 2) { const mid = (lo + hi) >> 1; card.style.setProperty("--ah", mid + "px"); if (fits()) lo = mid; else hi = mid; }
      card.style.setProperty("--ah", lo + "px");
    });
  }
  window.addEventListener("resize", () => { if (screen === "shop") fitShopArt(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (screen === "shop") fitShopArt(); });

  // v12: shop and bench cards show effective HP and POW (level + bag relics). Bench/shop are not in a front slot, so no front-row POW bonus.
  function cardStats(def, level, bonus) {
    const lm = C.unitMult(def.id, level || 1, bonus);
    const hp = def.hp * lm * (1 + 0.06 * cnt("RL-1-05"));
    let pow = def.pow * lm * (1 + 0.05 * cnt("RL-1-06") + (bag.permPow || 0));
    return { hp: Math.round(hp), pow: Math.round(pow) };
  }
  function comboPill(def, small) {
    return ""; // v17 B2: combo role label removed
    if (!def.combo_tag) return "";
    return "<span class='cpill " + (COMBO_CLASS[def.combo_tag] || "") + (small ? " sm" : "") + "'>" + def.combo_tag + " · " + def.combo_role + "</span>";
  }
  function cardEl(def, where, index, owned) {
    const el = document.createElement("div");
    el.className = "card " + where + "Card" + (selected && selected.where === where && selected.index === index ? " sel" : "");
    el.dataset.where = where;
    el.dataset.index = String(index);
    el.dataset.tier = String(def.tier); // tier colour (frame + gem) from --t1..--t7 in css/ui17.css
    const portrait = document.createElement("div");
    portrait.className = "portrait";
    const img = document.createElement("img");
    img.src = "assets/units/" + def.id.toLowerCase().replace("-", "") + ".png";
    img.alt = def.th;
    img.draggable = false;
    portrait.appendChild(img);
    const gem = document.createElement("span");
    gem.className = "gem"; gem.textContent = "T" + def.tier; gem.title = tierWord(def);
    const meta = document.createElement("div");
    meta.className = "meta";
    const lv = owned ? "<span class='lvTag'>LV" + owned.level + "</span>" : "";
    const cst = cardStats(def, owned ? owned.level : 1);
    if (def.tier === 7) el.classList.add("mythic");
    const priceTxt = where === "shop" ? Run.priceAt(S, index) : def.cost;
    const bargain = where === "shop" && def.tier === 1 && teamHas("RL-1-01") && !bag.bargainUsed;
    const stats = "<span class='cHp' title='HP'><i>♥</i>" + cst.hp + "</span><span class='cPow' title='พลังโจมตี'><i>⚔</i>" + cst.pow + "</span>" + (def.siege ? "" : "<span class='cCd' title='CD ท่า (วินาที)'><i>⏱</i>" + def.cd + "</span>");
    const typeChip = "<span class='tchip type-" + def.type_key + "'>" + def.type + "</span>";
    if (where === "shop") {
      // v17.1: name on its own top line (full card width), tier gem on the art stage, tags beside / under the big full-body art
      meta.innerHTML = "<div class='tags'>" + typeChip + "<span class='tchip row'>" + (def.row_key === "front" ? "หน้า" : "หลัง") + "</span></div>" +
        archPill(def) + comboPill(def, true);
      const nm = document.createElement("div");
      nm.className = "name"; nm.textContent = def.th;
      portrait.appendChild(gem);
      el.appendChild(nm); el.appendChild(portrait); el.appendChild(meta);
      const sp = document.createElement("div");
      sp.className = "sp"; sp.textContent = A.abilityText(def.id, 1) || ((def.special_th ? def.special_th + ": " : "") + String(def.skill_short || "").split(" · ").slice(0, 2).join(" · ")); // 4 units have no passive line: show their skill instead of an empty box
      el.appendChild(sp);
      const foot = document.createElement("div");
      foot.className = "cFoot";
      foot.innerHTML = "<span class='cstats'>" + stats + "</span><span class='cost" + (bargain ? " free" : "") + "' title='ราคา'>" + (bargain ? "ฟรี" : priceTxt) + "<i class='coin sm'></i></span>";
      el.appendChild(foot);
      if (bargain) el.title = "ถังของถูก: ฟรี";
    } else {
      meta.innerHTML = "<div class='name'>" + esc(def.th) + lv + "</div><div class='cstats'>" + stats.replace(/<span class='cCd'.*$/, "") + "</div>";
      el.appendChild(gem); el.appendChild(portrait); el.appendChild(meta);
    }
    const info = document.createElement("button");
    info.type = "button"; info.className = "cardInfo"; info.textContent = "i"; info.title = "ดูในสมุดยูนิต"; info.setAttribute("aria-label", "ดูในสมุดยูนิต");
    info.addEventListener("pointerdown", (e) => e.stopPropagation());
    info.addEventListener("click", (e) => { e.stopPropagation(); openAppx({ unit: def.id }); });
    el.appendChild(info);
    el.addEventListener("pointerdown", (ev) => { lastPointerType = ev.pointerType || "mouse"; startDrag(ev, where, index, def); });
    el.addEventListener("pointerenter", (ev) => { if (ev.pointerType && ev.pointerType !== "mouse") return; tipHover = { where, index }; refreshTip(); });
    el.addEventListener("pointerleave", () => { if (tipHover && tipHover.where === where && tipHover.index === index) { tipHover = null; refreshTip(); } });
    return el;
  }

  // ---------------------------------------------------------------- v13 combo pills, combo panel and anchored unit tooltip
  const COMBO_CLASS = { "ไฟ": "c-fire", "พิษ": "c-poison", "ระเบิด": "c-boom", "เร่งท่า": "c-haste", "โล่": "c-shield" };
  const COMBO_TAGS = ["ไฟ", "พิษ", "ระเบิด", "เร่งท่า", "โล่"];
  const COMBO_ROLES = ["ปูทาง", "ต่อจังหวะ", "ปิดเกม"];
  const COMBO_FLOW = {
    "ไฟ": "ปูทางจุด Burn → ต่อจังหวะลามไฟ / ไฟไม่ดับ → ปิดเกมจุดระเบิด Burn ใส่ฐานและแนวหน้า",
    "พิษ": "ปูทางใส่พิษ → ต่อจังหวะชะลอท่าศัตรู / พิษลามเมื่อตาย → ปิดเกมปลิดชีพตามชั้นพิษ (ยิงฐานได้ดาเมจปกติ แต่พิษไม่ติดฐาน)",
    "ระเบิด": "ปูทางมาร์กเป้า → ต่อจังหวะยิงแรงใส่เป้ามาร์ก → ปิดเกมระเบิดเป้ามาร์กต่อกันเป็นทอด",
    "เร่งท่า": "ปูทางเร่งคูลดาวน์เพื่อน → ต่อจังหวะยิงเสริมทุกครั้งที่เพื่อนใช้ท่า → ปิดเกมยิงแรงตามจำนวนท่าที่ทีมใช้",
    "โล่": "ปูทางแปะโล่ → ต่อจังหวะแปลงโล่เป็น POW / สะท้อนดาเมจ → ปิดเกมปืนใหญ่แรงตามโล่รวมของทีม",
  };
  let tipHover = null; // { where: "shop" | "bench" | "board", index }
  let lastPointerType = "mouse";
  const tipEl = document.getElementById("unitTip");
  let tipCache = "";

  // v14 left panel: compact live archetype tracker (replaces the long v13 combo panel that clipped on small screens). Scrolls inside its own box.
  function resNow(id) {
    const own = board.filter(Boolean);
    switch (id) {
      case "relic": return "Relic " + S.relics.length + " ชิ้น";
      case "cd": return "CD เร็วถาวรรวม +" + Math.round(100 * own.reduce((a, u) => a + ((u.perm && u.perm.haste) || 0), 0)) + "%";
      case "lux": return "ระดับ 4+ บนทีม " + own.filter((u) => byId[u.id].tier >= 4).length + " ตัว";
      case "lv3": return "LV3+ บนทีม " + own.filter((u) => u.level >= 3).length + " ตัว";
      case "eco": return "ทอง " + gold + " · ขายแล้ว " + (S.sells || 0);
      case "streak": return "Streak " + (S.streak || 0);
      default: return A.archInfo(id).res;
    }
  }
  function drawComboPanel() {
    const body = document.getElementById("infoBody");
    if (!body) return; // v15: the left team archetype panel is removed (hover highlights and unit tags stay)
    const rc = A.roleCounts(board.filter(Boolean).map((u) => ({ id: u.id, tags: u.tags })));
    const keys = Object.keys(rc).filter((k) => k !== "myth").sort((a, b) => (rc[b].E + rc[b].F + rc[b].P) - (rc[a].E + rc[a].F + rc[a].P) || (a < b ? -1 : 1));
    const mythOn = board.filter(Boolean).some((u) => byId[u.id].tier === 7);
    let html = "<div class='cbHint'>ชี้ยูนิตเพื่อดูไฮไลต์: <b class='hlg'>เขียว ▶</b> = รับจากตัวที่ชี้ · <b class='hlb'>ฟ้า ◀</b> = ป้อนตัวที่ชี้ · ◆ = มีบัฟ Relic (ชี้ดูตัวเลข)</div>";
    if (!keys.length) html += "<div class='cbEmpty'>วางยูนิตลงกระดานเพื่อดูสายการเล่น</div>";
    keys.slice(0, 5).forEach((id) => {
      const a = A.archInfo(id), h = rc[id];
      const live = h.P > 0 && (h.E + h.F) > 0, wait = h.P > 0 ? "รอตัวเปิดสาย" : "รอตัวเก็บผล";
      html += "<div class='arRow" + (live ? " live" : "") + "' style='--ac:" + a.color + "'><div class='arTop'><b>" + a.icon + " " + a.th + "</b><span class='arSt'>" + (live ? "ทำงาน" : wait) + "</span></div>" +
        "<div class='arRoles'><span class='" + (h.E ? "has" : "") + "'>เปิดสาย " + h.E + "</span><span class='" + (h.F ? "has" : "") + "'>ป้อน " + h.F + "</span><span class='" + (h.P ? "has" : "") + "'>เก็บผล " + h.P + "</span></div><div class='arRes'>" + resNow(id) + "</div></div>";
    });
    if (keys.length > 5) html += "<div class='cbMore'>+ อีก " + (keys.length - 5) + " สาย</div>";
    if (mythOn) html += "<div class='arRow live' style='--ac:#ff5ad9'><div class='arTop'><b>✦ มิธิก</b><span class='arSt'>อยู่บนทีม</span></div></div>";
    body.innerHTML = html;
  }

  // v13 QoL: live strip above the board (prep) with per-archetype unit counts and Primer (ปูทาง) + Payoff (ปิดเกม) status.
  function drawComboStrip() {
    const el = document.getElementById("comboStrip");
    if (!el) return;
    const have = {};
    board.forEach((u) => { if (!u) return; const d = byId[u.id]; if (!d || !d.combo_tag) return; const t = (have[d.combo_tag] = have[d.combo_tag] || {}); t[d.combo_role] = (t[d.combo_role] || 0) + 1; });
    el.innerHTML = "<div class='csCap'>ตัวนับสาย · ✓ = มีปูทาง + ปิดเกม</div>" + COMBO_TAGS.map((tag) => {
      const h = have[tag] || {};
      const n = COMBO_ROLES.reduce((a, r) => a + (h[r] || 0), 0);
      const pp = !!(h["ปูทาง"] && h["ปิดเกม"]);
      const st = pp ? (h["ต่อจังหวะ"] ? "✓ ครบ" : "✓ พร้อม") : n ? "รอ" + (h["ปูทาง"] ? "ปิดเกม" : "ปูทาง") : "–";
      return "<div class='csItem" + (n ? " on" : "") + (pp ? " live" : "") + "' title='" + tag + ": ปูทาง " + (h["ปูทาง"] || 0) + " · ต่อจังหวะ " + (h["ต่อจังหวะ"] || 0) + " · ปิดเกม " + (h["ปิดเกม"] || 0) + "'><span class='cpill " + COMBO_CLASS[tag] + " sm'>" + tag + "</span><b>" + n + "</b><em>" + st + "</em></div>";
    }).join("");
  }
  function tipTarget() {
    if (drag) return null;
    if (tipHover) return tipHover;
    if (selected && lastPointerType !== "mouse") return selected; // tap / pen: the selected unit keeps its card
    return null;
  }
  function hideTip() { if (tipEl.classList.contains("show")) tipEl.classList.remove("show"); tipCache = ""; }
  function anchorFor(t) {
    if (t.where === "shop" || t.where === "bench") {
      const el = document.querySelector((t.where === "shop" ? "#shopCards" : "#benchCards") + " .card[data-index='" + t.index + "']");
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    const rects = DigiRender.cellRects(canvas.width, canvas.height);
    const r = rects.find((q) => q.index === t.index);
    if (!r) return null;
    const cam = DigiRender.camera(canvas.width, canvas.height, "shop");
    const tall = cam.unitH * (cellRow(t.index) === "back" ? 0.86 : 1);
    const cx = r.x + r.w / 2;
    return { left: cx - Math.max(r.w / 2, tall * 0.3), right: cx + Math.max(r.w / 2, tall * 0.3), top: r.y + r.h * 0.62 - tall, bottom: r.y + r.h };
  }
  function orderFor(t, a) {
    if (t.where === "shop") return ["left", "up", "down", "right"];
    if (t.where === "bench") return ["right", "up", "down", "left"];
    return (a.left + a.right) / 2 < window.innerWidth / 2 ? ["right", "up", "left", "down"] : ["left", "up", "right", "down"];
  }
  function showTip(html, anchor, order) {
    if (html !== tipCache) { tipEl.innerHTML = html; tipCache = html; }
    tipEl.classList.add("show");
    const pos = DigiTip.place(anchor, { w: tipEl.offsetWidth, h: tipEl.offsetHeight }, window.innerWidth, window.innerHeight, order);
    tipEl.style.left = pos.x + "px";
    tipEl.style.top = pos.y + "px";
    tipEl.dataset.side = pos.side;
  }
  // v13 tooltip = 5 separated sections: 1 header (name, tier, element, combo pill), 2 stat chips, 3 skill card, 4 combo line, 5 row footer.
  function tipHead(def, level) {
    return "<div class='tS tHead' data-tier='" + def.tier + "'><div class='tStrip'><span class='gem'>T" + def.tier + "</span><div class='tName'>" + esc(def.th) + (level ? " <span class='tLv'>LV" + level + "</span>" : "") + "<span class='tEn'>" + esc(def.en) + "</span></div></div>" +
      "<div class='tPills'><span class='tchip tier'>" + tierWord(def) + "</span><span class='tchip type-" + def.type_key + "'>" + def.type + "</span>" + comboPill(def) + "</div></div>";
  }
  const TYPE_TH = { normal: "ธรรมดา", fire: "ไฟ", poison: "พิษ", explosion: "ระเบิด" };
  // v14: archetype section: pill (E/F/P), the ability text with the trigger / condition for the unit's level, permanent growth, retype.
  function tipArch(def, level, unit, foe) {
    const a = A.archInfo(def.arch);
    if (!a) return "";
    const pm = unit && unit.perm ? unit.perm : null;
    const lvb = unit && unit.lvBonus > 0.004 ? "เลเวลโบนัส +" + (Math.round(unit.lvBonus * 100) / 100) : "";
    const grow = (pm && (pm.pow || pm.hp || pm.haste || pm.fr || pm.sell || pm.poison || pm.burn || pm.repeat)) || lvb ? "<div class='tGrow'>ถาวร: " + [lvb, pm && pm.poison ? "พิษแรง +" + Math.round(pm.poison * 100) + "%" : "", pm && pm.burn ? "Burn แรง +" + Math.round(pm.burn * 100) + "%" : "", pm && pm.repeat ? "ใช้ท่าซ้ำฟรี +" + Math.round(pm.repeat * 100) + "%" : "", pm && pm.pow ? "POW +" + Math.round(pm.pow * 100) + "%" : "", pm && pm.hp ? "HP +" + Math.round(pm.hp * 100) + "%" : "", pm && pm.haste ? "CD ท่าเร็ว +" + Math.round(pm.haste * 100) + "%" : "", pm && pm.fr ? "FR +" + Math.round(pm.fr * 100) + "%" : "", pm && pm.sell ? "มูลค่าขาย +" + Math.floor(pm.sell) : ""].filter(Boolean).join(" · ") + "</div>" : "";
    const rt = unit && unit.typeKey ? "<div class='tGrow'>ประเภทกระสุนถูกเปลี่ยนเป็น " + (TYPE_TH[unit.typeKey] || unit.typeKey) + " (ตลอดรัน)</div>" : "";
    const sk = !foe && STREAK_UNITS.indexOf(def.id) >= 0 ? "<div class='tGrow'>" + streakNowTxt() + "</div>" : ""; // v17.2
    return "<div class='tS tArch' style='--ac:" + a.color + "'><div class='tArD'>" + esc(A.abilityText(def.id, level || 1)) + "</div>" + sk + grow + rt + "</div>";
  }
  // v14 fix: LV4 section (events / Relic only): what changed versus LV3
  function tipLv4(level, def) { // v17.2: HP/POW ratio read from combat.js unitMult (x1.25, unlimited-level units x2.05)
    const r = def ? Math.round(C.unitMult(def.id, 4, 0) / C.unitMult(def.id, 3, 0) * 100) / 100 : 1.25;
    return level >= 4 ? "<div class='tS tLv4'><b>★ LV4</b> HP / POW x" + r + " เทียบ LV3 · ท่าชาร์จเร็ว +20% · ความสามารถติดตัวดูตัวเลข LV4 ด้านล่าง</div>" : "";
  }
  function tipStats(vals) {
    return "<div class='tS tGrid'>" + vals.map((v) => "<div><span>" + v[0] + "</span><b class='" + (v[2] || "") + "'>" + v[1] + "</b></div>").join("") + "</div>";
  }
  // v16 skill x2: per-level skill numbers generated from units.json skill_lv (LV1 / LV2 / LV3). Tooltip shows up to 5 lines (changed-by-rule lines first, passives left to the codex).
  function tipSkillLv(def) {
    const rows = C.skillLvRows(def).filter((r) => !r.pas);
    if (!rows.length) return "";
    const pick = rows.filter((r) => r.cls !== "A").concat(rows.filter((r) => r.cls === "A")).slice(0, 5);
    const keep = rows.filter((r) => pick.indexOf(r) >= 0);
    return "<div class='tSkLv'><div class='tSkLvH'>LV1 / LV2 / LV3</div>" + keep.map((r) => "<div class='tSkLvR'><span>" + esc(r.th) + "</span><b>" + esc(r.txt) + "</b></div>").join("") + "</div>";
  }
  function tipSkill(def) {
    return "<div class='tS tSkill'><div class='tSkT'>" + (def.special_th || "ท่า") + "</div><div class='tSkD'>" + String(def.skill_short || "").split(" · ").map((c) => "<div class='tSkC'>" + esc(c) + "</div>").join("") + "</div>" + tipSkillLv(def) + "</div>";
  }
  function tipCombo(def) {
    return ""; // v17 B2: combo step label removed
    if (!def.combo_tag) return "";
    const ri = COMBO_ROLES.indexOf(def.combo_role);
    const step = (COMBO_FLOW[def.combo_tag] || "").split(" → ")[ri] || "";
    return "<div class='tS tCombo'><span class='tLab'>คอมโบ</span> " + step + "</div>";
  }
  function tipFoot(txt) { return "<div class='tS tFoot'>" + txt + "</div>"; }
  // v16: base HP / POW per level (combat.js levelMult) so the player sees one LV2 > two LV1 and one LV3 > two LV2.
  function tipLvRow(def, level) {
    const cur = Math.min(3, level || 1);
    const col = (lv) => { const s = cardStats(def, lv); return "<span class='tLvC" + (lv === cur ? " on" : "") + "'><em>LV" + lv + (lv > 1 ? " x" + C.levelMult(lv) : "") + "</em>" + s.hp + " / " + s.pow + "</span>"; };
    return "<div class='tS tLv'><span class='tLvH'>HP / POW ตามเลเวล</span><div class='tLvG'>" + col(1) + col(2) + col(3) + "</div>" +
      "<i>LV2 1 ตัว แรงกว่า LV1 2 ตัว · LV3 1 ตัว แรงกว่า LV2 2 ตัว</i></div>";
  }
  function tipHtmlFor(t) {
    let def, owned = null, level = 1;
    if (t.where === "shop") { def = byId[shop[t.index]]; }
    else if (t.where === "bench") { owned = bench[t.index]; def = owned && byId[owned.id]; }
    else { owned = board[t.index]; def = owned && byId[owned.id]; }
    if (!def) return null;
    if (owned) level = owned.level;
    const frontMul = C.FRONT_MULT;
    let hp, pow, fr = def.fr, fx = [], rowTxt = "แนะนำ" + (def.row_key === "front" ? "แนวหน้า" : "หลังฐาน");
    const cst = cardStats(def, level);
    hp = cst.hp; pow = cst.pow;
    let powTxt = String(pow) + " <i>(หน้า " + Math.round(pow * frontMul) + ")</i>";
    if (t.where === "board") {
      const pe = prepEffects(t.index);
      const row = cellRow(t.index);
      if (pe) {
        hp = Math.round(pe.hp.eff); pow = Math.round(pe.pow.eff); fr = pe.fr.eff;
        powTxt = String(pow) + (row === "front" ? " <i>(แนวหน้า)</i>" : " <i>(หลังฐาน)</i>");
        fx = pe.fx.map((f) => f[1]);
        pe.pow.parts.forEach((p) => fx.push(p[0] + ": POW " + (p[2] ? "= " + Math.round(p[2]) : "+" + Math.round(p[1] * 100) + "%")));
        pe.hp.parts.forEach((p) => fx.push(p[0] + ": HP +" + Math.round(p[1] * 100) + "%"));
        pe.fr.parts.forEach((p) => fx.push(p[0] + ": FR +" + Math.round(p[1] * 100) + "%"));
      }
      rowTxt = "วางอยู่" + (row === "front" ? "แนวหน้า" : "หลังฐาน");
    }
    const fxBlock = fx.length ? "<div class='tS tFxBox'><ul class='tFx'>" + fx.slice(0, 5).map((x) => "<li>" + x + "</li>").join("") + "</ul></div>" : "";
    return tipHead(def, owned ? level : 0) +
      tipStats([["HP", hp, "cHp"], ["⚔ POW", powTxt, "cPow"], ["FR", Number(fr).toFixed(2), "cFr"], def.siege ? ["ความเร็วเดิน", def.spd + " ม./วิ", "cCd"] : ["CD ท่า", def.cd + " วิ", "cCd"], ["CD เกิด", def.respawn_cd + " วิ", "cResp"], ["ระยะ", def.range, "cRg"]]) +
      tipLvRow(def, level) + tipSkill(def) + tipLv4(level, def) + tipArch(def, level, owned) + tipCombo(def) + fxBlock + tipFoot(rowTxt + " · คลิกขวา / ⓘ = โคเด็กซ์");
  }
  // v14 highlight: hovering a unit lights the owned units (and shop cards) it feeds / is fed by (research 2.6).
  function hoveredId(t) {
    if (!t) return null;
    if (t.where === "shop") return shop[t.index] || null;
    const u = t.where === "bench" ? bench[t.index] : board[t.index];
    return u ? u.id : null;
  }
  function hlMap() {
    if (screen !== "shop") return null;
    const t = tipTarget();
    const id = hoveredId(t);
    if (!id) return null;
    const map = { board: {}, bench: {}, shop: {}, self: t };
    board.forEach((u, i) => { if (u && !(t.where === "board" && t.index === i)) { const r = A.relation(id, u.id, u.tags); if (r) map.board[i] = r; } });
    bench.forEach((u, i) => { if (u && !(t.where === "bench" && t.index === i)) { const r = A.relation(id, u.id, u.tags); if (r) map.bench[i] = r; } });
    shop.forEach((sid, i) => { if (sid && !(t.where === "shop" && t.index === i)) { const r = A.relation(id, sid); if (r) map.shop[i] = r; } });
    return map;
  }
  function applyHlDom(map) {
    document.querySelectorAll("#shopCards .card, #benchCards .card").forEach((el) => {
      const where = el.dataset.where, i = el.dataset.index;
      const r = map && map[where] ? map[where][i] : null;
      if (r) el.dataset.hl = r; else delete el.dataset.hl;
    });
  }
  function refreshTip() {
    applyHlDom(hlMap());
    if (screen !== "shop") return;
    if (document.getElementById("relicModal").classList.contains("show")) { hideTip(); return; } // v17 C2
    const t = tipTarget();
    if (!t) { hideTip(); return; }
    const html = tipHtmlFor(t);
    const a = html ? anchorFor(t) : null;
    if (!html || !a) { if (tipHover === t) tipHover = null; hideTip(); return; }
    showTip(html, a, orderFor(t, a));
  }
  // Battle: hover or pin a unit -> live card next to it (HP, POW, skill bar, active effects).
  // v17 B2: life / growth lines of one unit in battle (first life + decay, respawn bonus, repeat meter, jam, hammer)
  function tipLife(u) {
    if (u.drone || u.clone) return "";
    const rows = [];
    const FL = C.FIRST_LIFE && C.FIRST_LIFE[u.id], RG = C.RESPAWN_GROW && C.RESPAWN_GROW[u.id];
    const li = Math.max(1, Math.min(4, u.level || 1)) - 1;
    if (FL) {
      if (u.firstLife) rows.push("★ ชีวิตแรก: ยังไม่เคยถูกน็อก" + (FL.pow[li] ? " · POW +" + Math.round(FL.pow[li] * 100) + "% HP +" + Math.round(FL.hp[li] * 100) + "%" : "") + " · เกิดใหม่แล้วจะอ่อนลงครั้งละ " + Math.round(FL.dec[li] * 100) + "%");
      else rows.push("ชีวิตที่ " + (u.respN + 1) + ": หมดชีวิตแรกแล้ว" + (u.respN > 0 ? " · POW และ HP เหลือ " + Math.round(u.hpScale * 100) + "% (อ่อนลงครั้งละ " + Math.round(FL.dec[li] * 100) + "%)" : ""));
    }
    if (RG) rows.push("เกิดใหม่แล้ว " + (u.respN || 0) + " ครั้ง · " + (RG.fr ? "FR +" + Math.round(RG.fr[li] * (u.respN || 0) * 100) + "% (ครั้งละ +" + Math.round(RG.fr[li] * 100) + "%)" : RG.haste ? "CD ท่าเร็ว +" + Math.round(RG.haste[li] * (u.respN || 0) * 100) + "% (ครั้งละ +" + Math.round(RG.haste[li] * 100) + "%)" : "รับดาเมจ -" + Math.round(u.respDR * 100) + "% (ครั้งละ -" + Math.round(RG.dr[li] * 100) + "%)") + " · รีเซ็ตเมื่อจบไฟต์");
    if (u.repMeter + u.repBattle > 0.001) rows.push("ใช้ท่าซ้ำฟรี " + Math.round((u.repMeter + u.repBattle) * 100) + "% (ครบ 100% = ซ้ำ 1 ครั้ง)");
    if (u.traitOffT > 0 && battle && u.traitOffT > battle.time) rows.push("ถูกรบกวน: ความสามารถติดตัวปิดอีก " + Math.ceil(u.traitOffT - battle.time) + " วิ");
    if (u.siege) rows.push("ไม่สนใจยูนิตทุกตัว เดินตรงไปทุบฐานด้วยค้อน");
    if ((u.effLv || 0) > u.level + 0.004 || u.level >= 5) rows.push("เลเวลจริง " + (Math.round((u.effLv || u.level) * 100) / 100));
    return rows.length ? "<div class='tS tLife'>" + rows.map((r) => "<div>" + esc(r) + "</div>").join("") + "</div>" : "";
  }
  function battleTipHtml(u) {
    const def = u.def;
    const chargePct = !u.drone && !u.pilot && u.skillCd < 900 ? Math.round(100 * Math.max(0, Math.min(1, 1 - u.skillCd / u.cd))) : -1;
    const st = DigiRender.unitStatuses(u, battle);
    const chips = st.length ? "<div class='tS tFxBox'><div class='tChips'>" + st.map((s) => "<span class='fxc k-" + s.k + "'>" + s.t + "</span>").join("") + "</div></div>" : "";
    const foot = (u.side === 0 ? "ฝั่งเรา" : "ศัตรู") + " · " + (u.row === "front" ? "แนวหน้า" : "หลังฐาน");
    const head = u.drone ? "<div class='tS tHead'><div class='tName'>โดรนไวรัส</div></div>" : tipHead(def, u.level);
    const cdLine = chargePct >= 0 ? "<div class='tS tCd'><span>CD ท่า " + def.cd + " วิ</span><i><b style='width:" + chargePct + "%'></b></i><em>" + chargePct + "%</em></div>" : "";
    const resp = u.alive ? def.respawn_cd + " วิ" : "เหลือ " + Math.max(0, Math.ceil(u.respawn)) + " วิ";
    return head + (u.alive ? "" : "<div class='tS tDead'>ตายแล้ว · เกิดใหม่ใน " + Math.max(0, Math.ceil(u.respawn)) + " วิ</div>") + tipLife(u) +
      tipStats([["HP", Math.round(Math.max(0, u.hp)) + "/" + Math.round(u.maxHp), "cHp"], ["⚔ POW", Math.round(C.powOf(u)), "cPow"], ["FR", u.fr.toFixed(2), "cFr"], ["CD เกิด", resp, "cResp"]]) + cdLine +
      (u.drone ? "" : tipSkill(def) + tipLv4(u.level, def) + tipArch(def, u.level, u.ref, u.side !== 0) + tipCombo(def)) + chips + tipFoot(foot);
  }
  function refreshBattleTip() {
    if (!battle || !inspectUid) { hideTip(); return; }
    const u = battle.units.find((o) => o.uid === inspectUid);
    if (!u) { hideTip(); return; }
    const w = canvas.width, h = canvas.height;
    const p = DigiRender.project(u.alive ? u.x : u.homeX, u.alive ? u.z : u.homeZ, w, h, "battle");
    const cam = DigiRender.camera(w, h, "battle");
    const tall = cam.unitH * (u.row === "back" ? 0.86 : 1) * p.s * (u.drone ? 0.62 : 1);
    const a = { left: p.x - tall * 0.34, right: p.x + tall * 0.34, top: p.y - tall, bottom: p.y + 34 };
    showTip(battleTipHtml(u), a, p.x < w / 2 ? ["right", "left", "up", "down"] : ["left", "right", "up", "down"]);
  }

  function startDrag(ev, where, index, def) {
    if (relicOffer) return;
    selected = { where, index };
    drag = { where, index, def, x: ev.clientX, y: ev.clientY, moved: false };
    const ghost = document.getElementById("dragGhost");
    ghost.src = "assets/units/" + def.id.toLowerCase().replace("-", "") + ".png";
    if (where !== "shop") { // C4: dragging an owned unit -> the whole dock shows the red sell drop zone
      const u = where === "board" ? board[index] : bench[index];
      const val = u ? Run.sellValue(S, u) : 0;
      document.getElementById("sellDropTxt").textContent = "ขาย " + def.th + " +" + val + " ทอง · ปล่อยเพื่อขาย";
      document.getElementById("shopPanel").classList.add("selling");
    }
    ev.preventDefault();
  }
  function endSellUi() { const d = document.getElementById("shopPanel"); d.classList.remove("selling", "sellHot"); }
  window.addEventListener("pointermove", (ev) => {
    if (screen === "shop") {
      const h = hitCell(ev.clientX, ev.clientY);
      hover = drag ? h : -1;
    }
    if (!drag) return;
    if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) > 6) drag.moved = true;
    if (drag.where !== "shop") document.getElementById("shopPanel").classList.toggle("sellHot", overShop(ev.clientX, ev.clientY) && !overBench(ev.clientX, ev.clientY));
    const ghost = document.getElementById("dragGhost");
    if (drag.moved) ghost.style.display = "block";
    ghost.style.left = (ev.clientX - 36) + "px";
    ghost.style.top = (ev.clientY - 48) + "px";
  });
  window.addEventListener("pointerup", (ev) => {
    if (!drag) return;
    document.getElementById("dragGhost").style.display = "none";
    endSellUi();
    const d = drag;
    drag = null;
    hover = -1;
    if (!d.moved) {
      hint = d.where === "shop" ? "เลือก " + d.def.th + " แล้วคลิกช่องบนกระดาน หรือลากลงช่อง" : d.def.th;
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
  function overShop(x, y) { return overBox("shopPanel", x, y); } // C4: #shopPanel is the whole bottom dock (bench tray is tested first, so only the rest of the dock sells)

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
    const price = Run.priceAt(S, index);
    if (gold < price) { hint = "ทองไม่พอ"; drawShop(); return; }
    if (bench.length >= 4 && !wouldMerge(id)) { hint = "ม้านั่งเต็ม"; drawShop(); return; }
    gold -= price;
    E.noteBuy(bag, def);
    Run.afterBuy(S, index);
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
    const price = Run.priceAt(S, index);
    if (gold < price) { hint = "ทองไม่พอ"; return; }
    const merges = wouldMerge(id);
    if (board[cell] && !merges) { hint = "ช่องนี้มีตัวอยู่แล้ว"; return; }
    if (!board[cell] && boardCount() >= MAX_ON_BOARD && !merges) { hint = "กระดานเต็ม " + MAX_ON_BOARD + "/" + MAX_ON_BOARD + " ซื้อลงม้านั่งแทน"; return; }
    gold -= price;
    E.noteBuy(bag, def);
    Run.afterBuy(S, index);
    if (!board[cell] && boardCount() < MAX_ON_BOARD) board[cell] = Object.assign(makeUnit(def.id), { paid: price });
    else bench.push(Object.assign(makeUnit(def.id), { paid: price }));
    shop[index] = null;
    selected = null;
    hint = "วาง " + def.th + " ที่" + (cellRow(cell) === "front" ? "แนวหน้า" : "หลังฐาน");
    tryMerge();
  }

  // Merge rule (v5): 3 x LV1 -> LV2, 2 x LV2 -> LV3. v16: both open a gift of the merged unit's tier (queued when merges chain).
  // v15: every level-up (merge, event LV up, LV4 source) queues a pick-1-of-3 gift. Gifts queued by Run (events) are drained here.
  function drainGifts() {
    (S.pendingGifts || []).forEach((g) => relicQueue.push({ unit: g.unit, stage: g.stage, lvl: g.lvl }));
    S.pendingGifts = [];
  }
  function tryMerge() {
    drainGifts();
    Run.mergeAll(S, Math.random, (merged, lvl) => {
      const stage = Run.giftStage(byId[merged.id].tier, lvl);
      relicQueue.push({ unit: merged, stage, lvl });
      selected = null;
      hint = "รวม " + byId[merged.id].th + " เป็น LV" + lvl + " · ของขวัญเลเวลอัป: เลือก Relic 1 จาก " + Run.offerCount(S);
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
      const g = Run.openGift(S, q.stage); // v16: +1 tier from Treasure Hunter / Treasure Map is applied when the gift opens
      relicOffer = { unit: q.unit, stage: g.tier, base: q.stage, boost: g.boost, lvl: q.lvl || q.unit.level, ids: E.offerRelics(g.tier, def, bag.relics, Math.random, Run.offerCount(S)) };
      renderRelicModal();
      return;
    }
    document.getElementById("relicModal").classList.remove("show");
  }
  function stackLabel(r) { return r.unique ? "Unique · ไม่ซ้อน" : "ซ้อนได้"; }
  function tierBadge(stage) { return "ระดับ " + stage + " · " + (E.RELIC_TIER_TH[stage] || ""); }
  const BOOST_TH = { C15: "+1 ระดับ · นักล่าสมบัติ", map: "+1 ระดับ · ใช้แผนที่สมบัติแล้ว" };
  function renderRelicModal() {
    const o = relicOffer;
    const def = byId[o.unit.id];
    document.getElementById("relicTitle").textContent = "ของขวัญเลเวลอัป · " + def.th + " (ระดับ " + def.tier + ") ขึ้น LV" + o.lvl + " · Relic " + tierBadge(o.stage);
    document.getElementById("relicTitle").className = "rt" + o.stage;
    document.getElementById("relicSub").textContent = (o.boost ? "✦ " + BOOST_TH[o.boost] + " (ระดับ " + o.base + " → " + o.stage + ") · " : "") + "เลือก 1 จาก " + o.ids.length + " · ทุกตัวเลือกระดับ " + o.stage + " · เก็บไว้ทั้งรัน" + (relicQueue.length ? " · ยังมีของขวัญรออีก " + relicQueue.length : "");
    document.getElementById("relicNote").textContent = "ต้องเลือกก่อนเริ่มรบ · Unique = มีได้ชิ้นเดียว ไม่ถูกเสนอซ้ำ · ซ้อนได้ = สะสมหลายชิ้น · ในกระเป๋า " + bag.relics.length + " ชิ้น";
    const box = document.getElementById("relicCards");
    box.innerHTML = "";
    o.ids.forEach((id, i) => {
      const r = relicById[id];
      const have = E.bagCount(bag.relics, id);
      const b = document.createElement("button");
      b.className = "rcard t" + r.stage;
      b.setAttribute("data-relic", id);
      b.innerHTML = "<span class='gem'>ระดับ " + r.stage + "</span><div class='rn'><span class='rlIc'>" + relicIcon(id) + "</span>" + esc(r.name) + "</div><div class='rm'><span class='rtier t" + r.stage + "'>" + tierBadge(r.stage) + "</span><span class='rcat'>" + esc(r.cat) + "</span></div><div class='re'>" + esc(r.effect) + "</div>" +
        "<div class='rFoot'><span class='" + (r.unique ? "rw" : "rok") + "'>" + stackLabel(r) + (have ? " · มีแล้ว x" + have : "") + "</span><span class='rPick'>เลือกอันนี้</span></div>";
      b.onclick = () => pickRelic(i);
      box.appendChild(b);
    });
    document.getElementById("relicModal").classList.add("show");
    hideTip(); // v17 C2: unit tooltip (z-index 8) must not cover the gift cards
  }
  function pickRelic(i) {
    if (!relicOffer || !relicOffer.ids[i]) return false;
    const o = relicOffer;
    const id = o.ids[i];
    const before = bag.relics.slice();
    Run.giveRelic(S, id, Math.random);
    relicOffer = null;
    const dup = bag.relics.length - before.length >= 2;
    hint = "ได้ Relic " + relicName(id) + (dup ? " x2 (เครื่องทำสำเนาจิ๋ว)" : "") + " · เข้ากระเป๋า Relic ของคุณแล้ว";
    relicLog.push(id);
    pumpRelics();
    if (screen === "shop") drawShop();
    return true;
  }

  // v14: entries carry the run-unit reference (permanent growth), temporary level-ups (Streama) and retyped bullets.
  function payload(src) { return A.buildEntries(src, byId, DigiRender.cellPos); }
  function hasRestora(src) { return src.some((u) => u && u.id === "DG-206"); }

  function startFight() {
    if (evCur) { hint = "เลือกเหตุการณ์ก่อนเริ่มรบ"; return; }
    if (relicOffer || relicQueue.some(validQueued)) { hint = "เลือก Relic ก่อนเริ่มรบ"; if (!relicOffer) pumpRelics(); drawShop(); return; }
    if (!board.some(Boolean)) { hint = "วางอย่างน้อย 1 ตัว"; drawShop(); return; }
    let enemyBoard;
    let enemyRelics = [], enemyPerm = 0, enemyAiRef = null;
    if (mode === "arena") {
      // v15: opponent = one AI of the pool (different archetype + commander from last round, matched by board strength and record).
      // The v7 "own saved board" ghost no longer replaces it (it made you fight your own previous-run board).
      const use = false;
      arenaAi = DigiArena.choose(arenaPool, { round, wins, losses, power: DigiArena.power(S) }, Math.random);
      aiBoard = arenaAi.board.slice();
      enemyBoard = aiBoard;
      enemyRelics = use ? (ghost.relics || []) : ((arenaAi && arenaAi.relics) || []);
      enemyPerm = use ? (ghost.permPow || 0) : ((arenaAi && arenaAi.permPow) || 0);
      enemyAiRef = use ? null : arenaAi;
      enemyName = "คู่แข่ง ผบ." + cmdrName(arenaAi.commander);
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
    const pm = Run.battleMods(S), em = enemyAiRef ? Run.battleMods(enemyAiRef) : {};
    const maxP = Math.round(max * (pm.baseHp || 1)), maxE = Math.round(max * (em.baseHp || 1));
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
      playerHp: maxP, playerMax: maxP, enemyHp: maxE, enemyMax: maxE, playerMods: pm, enemyMods: em,
      ctx: [Run.battleCtx(S), enemyAiRef ? Run.battleCtx(enemyAiRef) : { relicN: enemyRelics.length, streak: 0, gold: 0 }],
      playerRestora: hasRestora(board), enemyRestora: hasRestora(enemyBoard), arena,
      playerRelics: bag.relics.slice(), enemyRelics: enemyRelics.slice(), playerPermPow: bag.permPow, enemyPermPow: enemyPerm,
    });
    battle.enemyAiRef = enemyAiRef;
    battle.enemyRelicsShown = enemyRelics.slice();
    battle.enemyPermShown = enemyPerm;
    drawRelicBag();
    setArenaPanel(true, true);
    setHint("แนวหน้ากำลังเข้าปะทะ");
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
    else if (result.winner === 1) { lost = lossCost(round); lives = Math.max(0, lives - lost); losses += 1; }
    if (mode === "arena" && arenaAi) arenaAi.lastWon = result.winner === 1;
    relicNotes = [];
    if (result.winner === 0) { const g = E.onWin(bag); if (g) relicNotes.push("นวมชัยชนะ: ทีมได้ POW ถาวรรวม +" + Math.round(bag.permPow * 100) + "%"); }
    else if (result.winner === 1) { const got = E.onLoss(bag, Math.random); if (got) relicNotes.push("กล่องล็อกเปิด: ได้ Relic " + relicName(got)); }
    const eai = battle.enemyAiRef;
    if (eai) {
      if (result.winner === 1) E.onWin(eai);
      else if (result.winner === 0) E.onLoss(eai, Math.random);
    }
    Run.afterBattle(S, result.winner === 0, battle, Math.random).forEach((n) => relicNotes.push(n));
    if (result.winner === 0) { Meta.onBattleWon(meta, board); saveMeta(); }
    if (eai) Run.afterBattleAi(eai, result.winner === 1, battle, Math.random);
    if (mode === "arena" && arenaPool && arenaAi) DigiArena.afterRound(arenaPool, arenaAi, result.winner === 1, battle, Math.random); // v15: the rest of the pool gets its own results
    if (mode === "room") resolveRoom(result, lost);
    const title = result.winner === 0 ? "ชนะรอบนี้" : result.winner < 0 ? "เสมอ" : "แพ้รอบนี้";
    const how = result.enemyHp <= 0 && result.winner === 0 ? "ฐานศัตรูแตก" : result.playerHp <= 0 && result.winner === 1 ? "ฐานคุณแตก" : "หมดเวลา ตัดสินจาก HP ฐานที่เหลือเป็น %";
    const body = how + "\nฐานคุณ " + Math.round(result.playerHp) + "/" + Math.round(battle.bases[0].max) +
      " · ฐานศัตรู " + Math.round(result.enemyHp) + "/" + Math.round(battle.bases[1].max) +
      "\nใช้เวลา " + result.time.toFixed(0) + " วิ" + (lost ? " · เสีย " + lost + " ชีวิต" : "") + "\n" + hudRun() +
      (relicNotes.length ? "\n" + relicNotes.join(" · ") : "") + "\nทองสะสม " + gold + " · ดอกเบี้ยรอบหน้า +" + interestNow() + (teamHas("RL-1-03") && lastWon ? " · ถ้วยทอง +" + E.bagCount(bag.relics, "RL-1-03") : "");
    const tiles = [
      { ic: "🛡", k: "ฐานคุณ", v: Math.round(result.playerHp) + "<small>/" + Math.round(battle.bases[0].max) + "</small>", sub: "ฐานศัตรู " + Math.round(result.enemyHp) + "/" + Math.round(battle.bases[1].max), cls: "base" },
      { ic: "⏱", k: "เวลาที่ใช้", v: result.time.toFixed(0) + "<small> วิ</small>", sub: how, cls: "time" },
      { ic: "🏆", k: "ชนะสะสม", v: wins + "<small>/" + winTarget() + "</small>", sub: "ชีวิต " + lives + "/" + START_LIVES + (lost ? " · เสีย " + lost : ""), cls: "wins" }, // v17.2: generic Streak count removed
      { ic: "<i class='coin'></i>", k: "ทองสะสม", v: gold, sub: "ดอกเบี้ยรอบหน้า +" + interestNow() + (teamHas("RL-1-03") && lastWon ? " · ถ้วยทอง +" + E.bagCount(bag.relics, "RL-1-03") : ""), cls: "gold" },
    ];
    openModal(title, body, afterResult, recapHtml(), { kind: result.winner === 0 ? "win" : result.winner < 0 ? "draw" : "loss", tiles, notes: relicNotes, sub: how });
  }
  // v13: compact post-battle meter: top 5 own units by damage + healing, with casts and deaths. Bars are split unit / base damage.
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
    rows.sort((a, b) => (b.dmgU + b.dmgB + b.heal) - (a.dmgU + a.dmgB + a.heal));
    const top = Math.max(1, ...rows.map((r) => r.dmgU + r.dmgB + r.heal));
    const totD = Math.round(rows.reduce((a, r) => a + r.dmgU + r.dmgB, 0)), totC = rows.reduce((a, r) => a + r.casts, 0);
    const tr = rows.slice(0, 5).map((r) => {
      const wu = Math.round(100 * r.dmgU / top), wb = Math.round(100 * r.dmgB / top), wh = Math.round(100 * r.heal / top);
      return "<div class='dmRow' data-tier='" + r.u.def.tier + "'><span class='dmPt'><img src='assets/units/" + r.u.def.id.toLowerCase().replace("-", "") + ".png' alt=''></span><div class='dmNm'>" + esc(r.u.def.th) + " <i>LV" + r.u.level + "</i></div>" +
        "<div class='dmBar'><b class='u' style='width:" + wu + "%'></b><b class='b' style='width:" + wb + "%'></b><b class='h' style='width:" + wh + "%'></b></div>" +
        "<div class='dmNum'>" + Math.round(r.dmgU + r.dmgB) + (r.heal >= 1 ? " <small>+" + Math.round(r.heal) + " ฮีล</small>" : "") + "</div><div class='dmCast'>สกิล " + r.casts + "</div></div>";
    }).join("");
    return "<div class='dmeter'><div class='dmTop'><b>สรุปการรบ</b><span>ดาเมจรวม " + totD + " · สกิลรวม " + totC + "</span><span class='lgd'><i class='u'></i>ยูนิต <i class='b'></i>ฐาน <i class='h'></i>ฮีล</span></div>" + tr + "</div>";
  }

  function afterResult() {
    const roomOver = mode === "room" && (room.commanders[0].dead || aliveCount() <= 1);
    if (lives <= 0 && !roomOver && wins < winTarget()) {
      const sc = Run.checkSecondChance(S);
      if (sc) { evQueue.unshift(sc); round += 1; openShop(); return; }
    }
    if (lives <= 0 || wins >= winTarget() || roomOver) {
      const won = lives > 0 && (wins >= winTarget() || (mode === "room" && aliveCount() <= 1 && !room.commanders[0].dead));
      screen = "end";
      show("play", false);
      setArenaPanel(false);
      const sum = runSummary(won); // records the run in the meta profile: call exactly once
      openModal(won ? "จบรัน คุณชนะ" : "จบรัน ชีวิตหมด", sum, () => location.reload(), "", { kind: won ? "win" : "loss", tiles: [
        { ic: "🏆", k: "ชนะทั้งรัน", v: wins + "<small>/" + winTarget() + "</small>", cls: "wins", sub: won ? "ครบเป้าหมาย" : "ยังไม่ถึงเป้าหมาย" },
        { ic: "🚩", k: "ไปถึงรอบ", v: round, cls: "time", sub: "ผบ. " + cmdrName(S.commander) },
        { ic: "❤️", k: "ชีวิตเหลือ", v: lives + "<small>/" + START_LIVES + "</small>", cls: "base", sub: "" },
        { ic: "<i class='coin'></i>", k: "ทองที่เหลือ", v: gold, cls: "gold", sub: "Relic " + S.relics.length + " ชิ้น" }], notes: sum.split("\n"), sub: won ? "ขอแสดงความยินดี! รันนี้สำเร็จ" : "สู้ใหม่ได้เสมอ ลองเปลี่ยนผู้บัญชาการหรือสายการเล่น" });
      return;
    }
    round += 1;
    openShop();
  }

  // C4: generic modal = result ribbon (win gold / loss red / neutral), optional 4 stat tiles, short body, recap, ONE primary button.
  function openModal(title, body, fn, extraHtml, opt) {
    opt = opt || {};
    const dlg = document.getElementById("modalDialog");
    dlg.className = "dialog " + (opt.kind ? "k-" + opt.kind : "k-info");
    document.getElementById("modal").classList.add("show");
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").textContent = opt.tiles ? (opt.sub || "") : body;
    document.getElementById("modalBody").classList.toggle("lines", !opt.tiles);
    document.getElementById("modalTiles").innerHTML = opt.tiles ? "<div class='tiles'>" + opt.tiles.map((t) => "<div class='tileStat " + (t.cls || "") + "'><span class='tsIc'>" + t.ic + "</span><span class='tsK'>" + t.k + "</span><b class='tsV num'>" + t.v + "</b><span class='tsS'>" + esc(t.sub || "") + "</span></div>").join("") + "</div>" +
      (opt.notes && opt.notes.length ? "<ul class='notes'>" + opt.notes.map((n) => "<li>" + esc(n) + "</li>").join("") + "</ul>" : "") : "";
    document.getElementById("modalExtra").innerHTML = extraHtml || "";
    document.getElementById("modalOk").onclick = () => {
      document.getElementById("modal").classList.remove("show");
      fn();
    };
  }

  function startRun(m) { showPick(m); }
  function beginRun(m, cmdrId) {
    mode = m;
    Object.assign(S, Run.newState(cmdrId, { extended: modeExtended }));
    S.extended = modeExtended;
    evQueue.length = 0; evCur = null;
    Run.planEvents(S, meta.runs.completed, Math.random);
    const startNotes = Run.start(S, Math.random);
    show("pick", false);
    round = 1;
    lives = START_LIVES;
    wins = 0;
    losses = 0;
    gold = 0;
    lastWon = false;
    board = emptyBoard();
    bench = [];
    shop = [];
    shopLock = false;
    relicQueue = [];
    relicOffer = null;
    relicLog = [];
    document.getElementById("relicModal").classList.remove("show");
    room = null;
    arenaAi = null;
    if (m === "room") {
      const names = ["คุณ", "มิ้นท์", "เรย์", "โนอา", "คิระ", "ลูน่า", "เซน", "อาริ"];
      room = {
        code: "DG" + String(Math.floor(1000 + Math.random() * 9000)),
        commanders: names.map((name, i) => ({ name, dead: false, lives: START_LIVES, wins: 0, board: emptyBoard(), ai: i === 0 ? null : E.newAi(undefined, Math.random) })),
        next: 1,
      };
      room.commanders[0].board = board;
      hint = "ห้องในเครื่อง รหัส " + room.code + " (ยังไม่เชื่อมต่อออนไลน์) · คนสุดท้ายที่เหลือหรือชนะครบ 10 คือผู้ชนะ";
    } else {
      arenaAi = null;
      arenaPool = DigiArena.create(Math.random, { playerCommander: S.commander });
      hint = "ลากยูนิตลงช่องแนวหน้าหรือหลังฐาน วางได้รวม 12 ตัว (หน้า 6 หลัง 6) แบ่งหน้าหลังได้อิสระ";
    }
    if (startNotes.length) hint = startNotes.join(" · ") + " · " + hint;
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
  function basePowOf(e) { return e.def.pow * C.unitMult(e.u.id, e.u.level, e.u.lvBonus) * (e.row === "front" ? C.FRONT_MULT : 1); }
  // Returns { pills, effects, pow:{base,eff,parts}, hp:{...}, fr:{...} } for a board cell.
  function prepEffects(cell) {
    const all = boardCells();
    const me = all.find((e) => e.i === cell);
    if (!me) return null;
    const pills = [], fx = [];
    const lv = me.u.level;
    // v16: per-level skill numbers come from units.json skill_lv (C.SKV), same table as the combat code
    const skvOf = (e, key) => C.SKV({ def: e.def || byId[e.u.id], level: e.u.level }, key);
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
      if (me.row === "front") { pills.push({ t: "⚔ โหมดลุย", k: "mode" }); fx.push(["mode", "โหมดลุย (วางแนวหน้า): ยิงปืนกลมือคู่ + ตีฐานศัตรูแรงขึ้น " + Math.round(skvOf(me, "assault") * 100) + "% นาน 4 วิ"]);
      } else { pills.push({ t: "✚ โหมดซัพ", k: "support" }); fx.push(["support", "โหมดซัพ (วางหลังฐาน): ซ่อมฐานตัวเอง + เพื่อนแนวหน้า FR +" + Math.round(skvOf(me, "fr") * 100) + "%"]);
      }
    }
    if (me.u.id === "DG-303") pills.push({ t: "1/3", k: "fr" });
    // lane buffers
    mates.forEach((o) => {
      if (o.u.id === "DG-107") { pills.push({ t: "ลิงก์เลน", k: "buff" }); fx.push(["buff", "เพื่อนร่วมเลน " + o.def.th + " (DG-107): POW +" + Math.round(skvOf(o, "pow_buff") * 100) + "% นาน " + skvOf(o, "buff_t") + " วิ เมื่อเธอร่ายสกิล · ชนะรอบ: POW +" + A.traitVal("DG-107", "permPowLane", o.u.level) + "% ถาวร"]); } // v18: + win-round permanent POW
      if (o.u.id === "DG-506" && me.row === "front" && o.row === "back") { pills.push({ t: "รีเลย์เลน", k: "buff" }); fx.push(["buff", "เพื่อนร่วมเลน " + o.def.th + " (DG-506): นัดถัดไปแรงขึ้น +" + Math.round(skvOf(o, "relay") * 100) + "% และระยะ +1 ม."]); }
      if (o.u.id === "DG-609") { fx.push(["fr", "เพื่อนร่วมเลน " + o.def.th + " (DG-609): FR +" + Math.round(skvOf(o, "fr") * 100) + "% นาน " + skvOf(o, "dur") + " วิ เมื่อเธอร่ายสกิล"]); pills.push({ t: "ลิงก์เลน", k: "fr" }); } // v18: replaces the removed DG-310 lane-charge hint
      if (o.u.id === "DG-510") { fx.push(["gold", "เพื่อนร่วมเลน " + o.def.th + " (DG-510): สั่งให้ร่ายสกิลทันทีเมื่อเธอร่าย"]); pills.push({ t: "ลิงก์เลน", k: "gold" }); }
      if (o.u.id === "DG-501" && o.gcol === me.gcol - 1) { pills.push({ t: "บอดี้การ์ด", k: "cover" }); fx.push(["cover", "บอดี้การ์ดช่องหน้า (DG-501): รับดาเมจ -8% ตลอดไฟต์ และรับดาเมจแทนเมื่อเธอร่าย"]); }
    });
    if (me.u.id === "DG-107") {
      if (mates.length) { pills.push({ t: "ลิงก์เลน x" + mates.length, k: "buff" }); fx.push(["buff", "เลนเดียวกันมีเพื่อน " + mates.length + " ตัว: บัฟ POW ให้เพื่อนในเลน"]); }
      else { const sp = Math.round(skvOf(me, "solo_pow") * 100); pills.push({ t: "อยู่ลำพัง POW+" + sp + "%", k: "buff" }); fx.push(["buff", "ไม่มีเพื่อนในเลนเดียวกัน: ตัวเองได้ POW +" + sp + "%"]); }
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
    if (cnt("RL-2-04")) fx.push(["gold", "Relic กระดิ่งสะท้อน: สกิลแรกของแต่ละชีวิต (เริ่มไฟต์และหลังเกิดใหม่) ทำงานซ้ำ 1 ครั้ง"]);
    const rb = cnt("RL-2-10");
    if (rb) fx.push(["shield", "Relic สัญญาณรีบูต" + (rb > 1 ? " x" + rb : "") + ": เกิดใหม่เร็วขึ้น " + (0.6 * rb).toFixed(1) + " วิ และได้โล่ " + 6 * rb + "% HP"]);
    powParts.forEach((p) => { if (!p[2]) powMul *= 1 + p[1]; });
    let base = basePowOf(me);
    const crown = powParts.find((p) => p[2]);
    if (crown) base = Math.max(base, crown[2]);
    const hpBase = me.def.hp * C.unitMult(me.def.id, lv, me.u.lvBonus);
    const hpMul = 1 + hpParts.reduce((s, p) => s + p[1], 0);
    const frMul = 1 + Math.min(1, frParts.reduce((s, p) => s + p[1], 0));
    let relicTxt = "";
    const relicOn = powParts.length + hpParts.length + frParts.length > 0 || fx.some((f) => f[1].indexOf("Relic") === 0);
    if (relicOn) {
      const bits = [];
      const powPct = Math.round((powMul - 1) * 100);
      const hpPct = Math.round((hpMul - 1) * 100);
      const frPct = Math.round((frMul - 1) * 100);
      if (powPct) bits.push("POW+" + powPct + "%");
      if (hpPct) bits.push("HP+" + hpPct + "%");
      if (frPct) bits.push("FR+" + frPct + "%");
      relicTxt = bits.join(" ") || "Relic";
    }
    // de-dup pills by text
    const seen = {};
    const uniq = pills.filter((p) => (seen[p.t] ? false : (seen[p.t] = true)));
    return {
      pills: uniq, fx, relic: relicTxt,
      pow: { base: basePowOf(me), eff: base * powMul, parts: powParts },
      hp: { base: hpBase, eff: hpBase * hpMul, parts: hpParts },
      fr: { base: me.def.fr, eff: me.def.fr * frMul, parts: frParts },
      glow: relicHover ? relicAffects(relicHover, me) : false,
    };
  }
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
        pills: pe ? pe.pills : [], relic: pe ? pe.relic : "", glow: pe ? pe.glow : false, hoverFx: hoverBoard === i,
        lvBonus: u.lvBonus || 0, statHp: pe ? Math.round(pe.hp.eff) : Math.round(byId[u.id].hp * C.unitMult(u.id, u.level, u.lvBonus)), statPow: pe ? Math.round(pe.pow.eff) : Math.round(byId[u.id].pow * C.unitMult(u.id, u.level, u.lvBonus) * (c.row === "front" ? C.FRONT_MULT : 1)) });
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
        if (at >= 0 && board[at]) tipHover = { where: "board", index: at };
        else if (tipHover && tipHover.where === "board") tipHover = null;
        refreshTip();
      }
    } else if (screen === "battle" && battle && !inspectPinned) {
      const p = canvasXY(ev);
      inspectUid = DigiRender.hitUnitAt(battle, p.x, p.y, canvas.width, canvas.height);
    }
  });
  canvas.addEventListener("pointerleave", () => { hoverBoard = -1; if (tipHover && tipHover.where === "board") { tipHover = null; refreshTip(); } if (!inspectPinned) inspectUid = null; });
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
  document.getElementById("btnCodex").onclick = () => openAppx();
  document.getElementById("btnHelp").onclick = () => openCodex({ tab: "help" });
  document.getElementById("btnBook").onclick = () => openAppx();
  document.getElementById("btnProfile").onclick = () => openProfile();
  document.getElementById("btnTicket").onclick = () => {
    if (screen !== "shop" || relicOffer || evCur) return;
    if (Run.useTicket(S, Math.random)) { noteMythicSeen(); hint = "ใช้ตั๋วแดง: ร้านทั้งร้านเป็นยูนิตมิธิก (ราคา " + RD.MYTHIC_COST + " ทอง) ซื้อได้เฉพาะรอบนี้"; drawShop(); }
  };
  canvas.addEventListener("contextmenu", (ev) => {
    if (screen !== "shop") return;
    const at = hitBoardUnit(ev.clientX, ev.clientY);
    if (at >= 0 && board[at]) { ev.preventDefault(); openAppx({ unit: board[at].id }); }
  });
  document.addEventListener("contextmenu", (ev) => {
    const card = ev.target.closest && ev.target.closest(".card[data-where]");
    if (!card) return;
    const where = card.dataset.where, i = +card.dataset.index;
    const id = where === "shop" ? shop[i] : (where === "bench" ? (bench[i] || {}).id : null);
    if (id) { ev.preventDefault(); openAppx({ unit: id }); }
  });
  document.getElementById("btnRoom").onclick = () => startRun("room");
  document.getElementById("btnMenu").onclick = () => location.reload();
  document.getElementById("btnLegend").onclick = (e) => { e.stopPropagation(); const l = document.getElementById("fxLegend"); l.classList.toggle("open"); document.getElementById("btnLegend").classList.toggle("on", l.classList.contains("open")); };
  document.addEventListener("pointerdown", (e) => { const l = document.getElementById("fxLegend"); if (l.classList.contains("open") && !e.target.closest("#fxLegend, #btnLegend")) { l.classList.remove("open"); document.getElementById("btnLegend").classList.remove("on"); } });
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
    const nm = byId[unit.id].th;
    const value = Run.sell(S, selected.where, selected.index, Math.random);
    selected = null;
    hint = "ขาย " + nm + " ได้ " + value + " ทอง" + (bag.relics.length ? " · Relic ในกระเป๋ายังอยู่ครบ " + bag.relics.length + " ชิ้น" : "");
    drawShop();
  }
  document.getElementById("btnSell").onclick = sellSelected;
  document.getElementById("btnFight").onclick = startFight;

  // C4: battle top bar = our base HP (blue, left) · timer + round (centre) · enemy base HP (red, right). Built once, then only changed nodes are patched.
  const hudRef = {};
  function setTx(node, v) { if (node._v !== v) { node._v = v; node.textContent = v; } }
  function setW(node, pct) { const v = pct.toFixed(1) + "%"; if (node._v !== v) { node._v = v; node.style.width = v; } }
  function setHint(t) { const h = document.getElementById("hint"); h._v = t; h.textContent = t; }
  function buildBattleHud() {
    document.getElementById("hudLeft").innerHTML = "<div class='baseBar me'><div class='bbTop'><b>ฐานคุณ</b><span class='num' data-r='myHp'></span></div><div class='bbTrack'><i data-r='myFill'></i></div></div>";
    document.getElementById("hudMid").innerHTML = "<div class='timerChip'><small data-r='tLab'>เวลา</small><b class='num' data-r='tVal'></b></div><div class='roundChip'><small data-r='mode'></small><b data-r='rnd'></b></div><div class='livesChip'><span class='heart'>♥</span><b class='num' data-r='liv'></b><small data-r='livMax'></small><em data-r='lossC'></em></div>";
    document.getElementById("hudRight").innerHTML = "<div class='baseBar foe'><div class='bbTop'><b data-r='foeName'></b><span class='num' data-r='foeHp'></span></div><div class='bbTrack'><i data-r='foeFill'></i></div></div>";
    ["hudLeft", "hudMid", "hudRight"].forEach((id) => document.getElementById(id).querySelectorAll("[data-r]").forEach((n) => { hudRef[n.dataset.r] = n; }));
  }
  function battleHud() {
    const b0 = battle.bases[0], b1 = battle.bases[1];
    if (hudKey !== "battle") { hudKey = "battle"; buildBattleHud(); }
    const left = Math.max(0, C.TIMEOUT - battle.time);
    setTx(hudRef.myHp, Math.round(b0.hp) + "/" + Math.round(b0.max));
    setW(hudRef.myFill, Math.max(0, Math.min(100, 100 * b0.hp / b0.max)));
    setTx(hudRef.foeName, "ฐาน" + enemyName);
    setTx(hudRef.foeHp, Math.round(b1.hp) + "/" + Math.round(b1.max));
    setW(hudRef.foeFill, Math.max(0, Math.min(100, 100 * b1.hp / b1.max)));
    const over = battle.time >= C.TIMEOUT;
    setTx(hudRef.tLab, over ? "หมดเวลา" : "เวลาเหลือ"); // v15: header counts DOWN (time left); the summary shows time used
    setTx(hudRef.tVal, over ? "ฐานลดลง" : Math.ceil(left) + " วิ");
    setTx(hudRef.mode, mode === "room" ? "ห้อง " + room.code : "Arena");
    setTx(hudRef.rnd, "รอบ " + round);
    setTx(hudRef.liv, String(lives)); setTx(hudRef.livMax, "/" + START_LIVES); setTx(hudRef.lossC, "แพ้ −" + lossCost(round));
    if (!paused) { const t = battle.log ? "ล่าสุด: " + battle.log : "แนวหน้ากำลังเข้าปะทะ"; const h = document.getElementById("hint"); setTx(h, t); }
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    fps = fps * 0.9 + (1 / Math.max(dt, 0.001)) * 0.1;
    last = now;
    if (screen === "battle" && battle) {
      const bookOpen = DigiAppx.isOpen(); // v18 Job B: the unit book freezes the battle (and the end-of-battle hold) while it is open
      if (!battle.finished) {
        if (!paused && !bookOpen) for (let k = 0; k < speed; k++) if (!battle.finished) C.step(battle, dt);
        battleHud();
        if (paused) setTx(document.getElementById("hint"), "หยุดชั่วคราว กด เล่นต่อ");
      } else {
        if (!bookOpen) endHold += dt;
        battleHud();
        if (!bookOpen && endHold >= 1.6 && endHold - dt < 1.6) finishBattle();
      }
    }
    const w = canvas.width;
    const h = canvas.height;
    const hlm = screen === "shop" ? hlMap() : null;
    if (screen === "title") DigiRender.drawArena(ctx, w, h, null, titleCast(), "title", { baseHp: baseFor(1), baseMax: baseFor(1), backCount: 1 });
    else if (screen === "shop") DigiRender.drawArena(ctx, w, h, null, shopFigures(), "shop", { baseHp: baseFor(round), baseMax: baseFor(round), backCount: rowCount(board, "back"), front: rowCount(board, "front"), back: rowCount(board, "back"), count: boardCount(), occupied: board.map(Boolean), hover, arena, hl: hlm ? hlm.board : null, hlSelf: hlm && hlm.self && hlm.self.where === "board" ? hlm.self.index : -1 });
    else if (battle) DigiRender.drawArena(ctx, w, h, battle, null, "battle", { enemyName, inspectUid });
    if (screen === "battle") refreshBattleTip(); else if (screen !== "shop") hideTip();
    requestAnimationFrame(frame);
  }

  function titleCast() { // C4: line-up sits in the free band between the logo block and the news card (decorative only)
    return [
      { id: "DG-102", row: "back", x: 1.6, z: 0.5, level: 1 },
      { id: "DG-101", row: "front", x: 3.7, z: -0.5, level: 1 },
      { id: "DG-105", row: "front", x: 5.6, z: 0.6, level: 1 },
      { id: "DG-103", row: "front", x: 7.5, z: -0.4, level: 1 },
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
    pickCommander: (id) => { if (screen === "pick") beginRun(pickMode, id); },
    pickOffer: () => Array.from(document.querySelectorAll("#pickCards .pcard")).map((e) => e.dataset.cmdr),
    eventChoose: (i) => chooseEvent(i),
    eventOpen: () => (evCur ? { id: evCur.id, choices: evCur.choices.length } : null),
    openCodex, openAppx, openProfile, closeProfile,
    meta: () => meta, setMeta: (m) => { meta = m; saveMeta(); renderTitle(); },
    S: () => S,
    setRelics: (list) => { bag.relics = list.slice(); drawShop(); },
    giveUnit: (id, lv) => { Run.giveUnit(S, id, lv || 1, 0); tryMerge(); drawShop(); },
    useTicket: () => document.getElementById("btnTicket").click(),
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
    setGiftBox: (tier) => { S.giftBox = tier ? { tier, cost: Run.GIFT_BOX[tier].cost } : null; drawShop(); return S.giftBox; },
    buyGiftBox: () => buyGiftBox(),
    pause: () => document.getElementById("btnPause").click(),
    okModal: () => document.getElementById("modalOk").click(),
    state: () => ({
      paused, screen, gold, interest: interestNow(), roundGold: roundGoldInfo, round, lives, wins, board, bench, shop, battle, mode, room, hint, speed,
      locked: shop.map((id) => !!(shopLock && id)), shopLocked: shopLock,
      arena: { id: arena.id, name: arena.name }, relicQueue: relicQueue.filter(validQueued).length + (relicOffer ? 1 : 0),
      relicOffer: relicOffer ? { stage: relicOffer.stage, ids: relicOffer.ids.slice(), unit: relicOffer.unit.id } : null,
      relics: bag.relics.slice(), permPow: bag.permPow, bargainUsed: bag.bargainUsed,
      commander, streak: S.streak, tickets: S.tickets, rank: Run.rank(S), odds: Run.oddsRow(S), events: S.events, eventLog: S.eventLog, flags: S.flags, extended: S.extended,
      ai: aiState(), rerollCost: rerollCost(), losses,
      opponent: arenaAi ? { commander: arenaAi.commander, arch: arenaAi.arch } : null, poolHistory: arenaPool ? arenaPool.history.slice() : [],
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
    const bs = document.getElementById("bookSub"); if (bs) bs.textContent = "ดูยูนิตครบทั้ง " + units.length + " ตัว · ท่า · ความสามารถ · คำศัพท์";
    renderTitle();
    requestAnimationFrame(frame);
  });
})();
