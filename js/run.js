/* Digigirl v14 run logic: pure (no DOM). Shop rank odds, commanders, events, Mythic gating, relic faucets, sell values, battle mods.
   Works on a plain run-state object `st` (player OR Arena AI), so the game UI, the Arena AI and the headless sims share one code path. */
(function (global) {
  const RD = global.DigiRunData;
  const A = global.DigiArch;
  const E = global.DigiEco;
  const Run = {};
  const cm = (st) => RD.COMMANDERS.find((c) => c.id === st.commander) || null;
  const C10_POW_PER_10G = 0.005; // B3: Banker team POW per 10 gold held at battle start (0.5%, no cap)
  const C15_POW = 0; // v16 Treasure Hunter team POW (commander text in rundata.js must match; checked by notes/audit_v16/tools/text_check.js)
  const bagN = (st, id) => (st.relics || []).filter((x) => x === id).length;
  const D = () => E.getData();
  Run.cmdr = cm;
  Run.COMMANDERS = RD.COMMANDERS;
  Run.isCmdr = (st, id) => st.commander === id;

  // ------------------------------------------------------------------ state
  Run.makeUnit = function (id, level, paid) {
    const u = { id, level: level || 1, perm: { pow: 0, hp: 0, haste: 0, fr: 0, sell: 0, k: {} } };
    if (typeof paid === "number") u.paid = paid;
    return u;
  };
  Run.newState = function (commander, opts) {
    opts = opts || {};
    return {
      commander, round: 1, gold: 0, lives: RD.START_LIVES, wins: 0, streak: 0, keepUsed: 0, lastWon: false,
      board: new Array(12).fill(null), bench: [], shop: [], shopLock: false, giftBox: null, relics: [], permPow: 0, bargainUsed: false,
      rerollsThisRound: 0, tickets: 0, eventRank: 0, levelUps: 0, sells: 0, unitGold: 0, archFired: {}, extended: !!opts.extended,
      flags: { phoenix: false, nextLossGold: 0, scUsed: false, mythicSlots: 0, mythicBought: false, gamerMythic: null, gamblerRefunds: 0, rangerId: null },
      eggs: [], events: {}, eventsDone: [], eventLog: [], gainLog: [],
    };
  };
  Run.winTarget = (st) => (st.extended ? RD.WIN_TARGET_EXTENDED : RD.WIN_TARGET);
  Run.ownedList = (st) => E.ownedList(st);

  // ------------------------------------------------------------------ shop rank / odds
  Run.rank = function (st) {
    let r = st.round + (A ? A.rankBonus(st) : 0) + (st.eventRank || 0) + bagN(st, "RL-2-13") + (st.commander === "C12" ? 2 : 0);
    return Math.max(1, Math.floor(r));
  };
  Run.noTierMax = function (st) {
    let m = A ? A.noTierMax(st) : 0;
    if (bagN(st, "RL-3-10")) m = Math.max(m, 2);
    if (st.commander === "C04" && st.round >= 4) m = Math.max(m, 2);
    return Math.min(5, Math.floor(m));
  };
  Run.oddsRow = function (st) {
    const row = RD.RANK_ODDS[Math.min(14, Run.rank(st)) - 1].slice();
    const nm = Run.noTierMax(st);
    for (let i = 0; i < nm; i++) row[i] = 0;
    let sum = row.reduce((a, b) => a + b, 0);
    if (sum <= 0) { row[nm] = 100; sum = 100; }
    return row.map((x) => (x * 100) / sum);
  };
  Run.rollTier = function (st, rng) {
    const o = Run.oddsRow(st);
    let t = rng() * 100, acc = 0;
    for (let i = 0; i < 6; i++) { acc += o[i]; if (t < acc) return i + 1; }
    for (let i = 5; i >= 0; i--) if (o[i] > 0) return i + 1;
    return 1;
  };
  function lv3Owned(st) {
    const s = {};
    E.ownedList(st).forEach((it) => { if (it.u.level >= 3) s[it.u.id] = true; });
    return s;
  }
  Run.rollId = function (st, rng, slot) {
    let tier = Run.rollTier(st, rng);
    const ex = lv3Owned(st);
    let pool = D().units.filter((u) => u.tier === tier && !ex[u.id]);
    if (!pool.length) pool = D().units.filter((u) => u.tier === tier);
    return pool[Math.floor(rng() * pool.length)].id;
  };
  Run.mythicIds = () => D().units.filter((u) => u.tier === 7).map((u) => u.id);
  Run.randomMythic = (rng, exclude) => { const p = Run.mythicIds().filter((x) => !exclude || x !== exclude); return p[Math.floor(rng() * p.length)]; };
  // Rolls the 5 shop slots. Locked slots keep their unit. Mythic slots (Incense / Ticket) replace the last slot(s) once.
  Run.rollShop = function (st, rng) {
    const next = [];
    for (let i = 0; i < 5; i++) next.push(st.shopLock && st.shop[i] ? st.shop[i] : Run.rollId(st, rng, i));
    const n = Math.min(5, st.flags.mythicSlots || 0);
    if (n > 0) {
      const used = {};
      for (let k = 0; k < n; k++) { const i = 4 - k; const id = Run.randomMythic(rng); used[id] = 1; next[i] = id; }
      st.flags.mythicSlots = 0;
    }
    if (!(st.shopLock && st.giftBox)) Run.rollGiftBox(st, rng); // v16: a locked shop keeps its gift box too
    st.shop = next;
    st.shopLock = false;
    return next;
  };
  // v16 shop gift boxes (Batomon Purple / Golden / Crimson Gift): a rare offer OUTSIDE the 5 unit slots.
  // Buying one gives ONE random relic of its tier (no choice). Batomon prices $40/$50/$70 keep their ratio; anchored so the
  // Golden box = 11 gold (~1.1 rounds of BASE_INCOME 10, under a Mythic unit 12). Treasure Hunter / Treasure Map raise it by 1 tier like any gift.
  Run.GIFT_BOX = { 4: { th: "กล่องของขวัญสีม่วง", en: "Purple Gift", cost: 9 }, 5: { th: "กล่องของขวัญสีทอง", en: "Golden Gift", cost: 11 }, 6: { th: "กล่องของขวัญสีแดง", en: "Crimson Gift", cost: 15 } };
  Run.GIFT_BOX_CHANCE = 0.15; // per shop roll (round start and every reroll)
  Run.GIFT_BOX_RANK = { purple: 4, golden: 7, crimson: 10 }; // shop rank needed before each box can appear
  Run.rollGiftBox = function (st, rng) {
    const rk = Run.rank(st), R = Run.GIFT_BOX_RANK;
    st.giftBox = null;
    if (rk < R.purple || rng() >= Run.GIFT_BOX_CHANCE) return null;
    const t = rng();
    const tier = rk >= R.crimson ? (t < 0.4 ? 4 : t < 0.8 ? 5 : 6) : rk >= R.golden ? (t < 0.6 ? 4 : 5) : 4;
    st.giftBox = { tier, cost: Run.GIFT_BOX[tier].cost };
    return st.giftBox;
  };
  function boxPool(st, tier) {
    return D().relics.filter((r) => r.stage === tier && r.id !== "RL-1-13" && !(E.RELIC_UNIQUE.indexOf(r.id) >= 0 && st.relics.indexOf(r.id) >= 0)).map((r) => r.id);
  }
  Run.buyGiftBox = function (st, rng) {
    const b = st.giftBox;
    if (!b || st.gold < b.cost) return null;
    if (!boxPool(st, b.tier).length) return null;
    const g = Run.openGift(st, b.tier);
    let pool = boxPool(st, g.tier);
    if (!pool.length) pool = boxPool(st, b.tier);
    st.gold -= b.cost;
    st.giftBox = null;
    const id = pool[Math.floor(rng() * pool.length)];
    const n0 = st.relics.length;
    Run.giveRelic(st, id, rng);
    st.flags.giftBoxes = (st.flags.giftBoxes || 0) + 1;
    return { id, tier: g.tier, boost: g.boost, cost: b.cost, dup: st.relics.length - n0 >= 2 };
  };
  // Crimson Ticket: the whole shop becomes Mythic (5 slots, distinct) once.
  Run.useTicket = function (st, rng) {
    if ((st.tickets || 0) <= 0) return false;
    st.tickets -= 1;
    const pool = Run.mythicIds().slice();
    E.shuffle(pool, rng);
    st.shop = [0, 1, 2, 3, 4].map((i) => pool[i % pool.length]);
    st.shopLock = false;
    st.flags.ticketUsed = (st.flags.ticketUsed || 0) + 1;
    return true;
  };
  Run.rerollCost = function (st) {
    if (st.commander === "C10" && st.rerollsThisRound < 1) return 0;
    return 1;
  };
  Run.priceAt = function (st, idx) {
    const def = D().byId[st.shop[idx]];
    if (!def) return 0;
    let p = E.buyCost(st, def);
    if (st.commander === "C04" && def.tier >= 4 && def.tier < 7 && p > 1) p -= 1;
    return p;
  };
  Run.afterBuy = function (st, idx) {
    if (D().byId[st.shop[idx]] && D().byId[st.shop[idx]].tier === 7) st.flags.mythicBought = true;
  };

  // ------------------------------------------------------------------ gold
  Run.income = function (st) {
    let g = RD.BASE_INCOME;
    if (st.commander === "C04") g += 1; // v17: Gentleman (no tier 1-2 bodies from round 4) +1 income, sims 8.7% -> 18%
    if (st.commander === "C10") g += 0; // v17 (12 units make gold worth ~+10% 10-win per gold/round): Banker income +2 -> 0; sims 56% -> ~25%
    // v15 balance: C12 income penalty (-1) removed
    return g;
  };
  Run.addUnitGold = function (st, n) {
    const g = Math.max(0, n); // v17: no per-round unit-gold cap (was RD.UNIT_GOLD_CAP 6)
    st.unitGold = (st.unitGold || 0) + g;
    st.gold += g;
    return g;
  };
  Run.sellValue = function (st, u) {
    const def = D().byId[u.id];
    const fast = E.fastNeed(st, u.id) === 2;
    // v17 B2: DG-101 has no level cap and needs 2 copies per level at any level (LV5 = 16 copies); other LV4+ units keep 9
    const copies = A.fastMergeSpecies(u.id) && u.level >= 2 ? Math.pow(2, u.level - 1) : u.level <= 1 ? 1 : u.level === 2 ? (fast ? 2 : 3) : u.level === 3 ? (fast ? 4 : 6) : 9;
    const full = (st.commander === "C04" && def.tier <= 2) || st.commander === "C10";
    let v = full ? def.cost * copies : Math.max(1, Math.floor(def.cost * copies * 0.5));
    if (typeof u.paid === "number") v = Math.min(v, Math.max(0, u.paid));
    if (u.perm && u.perm.sell) v += Math.floor(u.perm.sell);
    return v;
  };
  Run.sell = function (st, where, index, rng) {
    const u = where === "board" ? st.board[index] : st.bench[index];
    if (!u) return 0;
    let v = Run.sellValue(st, u);
    if (where === "board") st.board[index] = null; else st.bench.splice(index, 1);
    st.gold += v;
    st.sells = (st.sells || 0) + 1;
    if (st.commander === "C10") st.gold += 1;
    if (bagN(st, "RL-1-12")) Run.addUnitGold(st, 1);
    const h = A.runHook(st, "SL", { rng, sellUnit: u });
    Run.addUnitGold(st, h.gold);
    return v;
  };
  // v14 round start: interest, income, relic gold, unit/commander gold, eggs, commander gifts. Returns breakdown + the event due this round (if any).
  Run.roundStart = function (st, rng) {
    st.unitGold = 0; st.rerollsThisRound = 0; st.bargainUsed = false; st.flags.gamblerRefunds = 0;
    const notes = [];
    const base = E.roundGold({ round: st.round, saved: st.gold, commander: 1, owned: st.relics, lastWon: st.lastWon });
    let income = st.round <= 1 ? Run.income(st) : Run.income(st);
    let interest = st.round <= 1 ? 0 : base.interest;
    let relicG = st.round <= 1 ? 0 : base.relic;
    st.gold += interest + income + relicG;
    let extra = 0;
    if (st.round === 1) { if (st.commander === "C12") extra += 10; if (st.commander === "C14") extra += 0; if (st.commander === "C13") extra += 0; /* v15 balance: +4 -> +2 */ }
    if (st.commander === "C11" && (st.streak || 0) >= 2) { extra += 3; notes.push("นักล่าสตรีค: ได้ทอง +3"); }
    if (st.commander === "C14" && st.round === 8) {
      extra += 5; // v16 final sims 28.4% -> +30 gold cut to +25; v17 (12 units, no caps) 38.7% -> +15 -> +5
      const id = st.flags.gamerMythic || Run.randomMythic(Math.random);
      Run.giveUnit(st, id, 1, 0); notes.push("เกมเมอร์: ได้ยูนิตมิธิก " + D().byId[id].th);
    }
    st.gold += extra;
    // unit trait gold (v17: uncapped), commander / relic gifts
    if (st.round >= 1) {
      const h = A.runHook(st, "RS", { rng });
      const g = Run.addUnitGold(st, h.gold);
      if (g) notes.push("ยูนิตหาทอง: ทอง +" + g);
    }
    if (st.commander === "C13" && st.round > 1 && st.round % 5 === 0 /* v15 final: every 2 -> every 3 rounds; v17 (12 units) every 5 */ && st.flags.rangerId) { if (Run.giveUnit(st, st.flags.rangerId, 1, 0, true)) notes.push("เรนเจอร์: ได้ " + D().byId[st.flags.rangerId].th + " เพิ่ม 1 ตัว"); }
    // eggs hatch
    st.eggs = (st.eggs || []).filter((e) => { e.t -= 1; if (e.t > 0) return true; Run.giveUnit(st, e.id, 1, 0); notes.push("ไข่ฟัก: " + D().byId[e.id].th); return false; });
    const due = Run.eventDue(st);
    return { interest, income, relic: relicG, extra, total: interest + income + relicG + extra, notes, event: due };
  };
  // Gives a unit to the bench (or board if there is room). When there is no room the unit is converted to gold (never silently lost).
  Run.giveUnit = function (st, id, level, paid, benchOnly) {
    const u = Run.makeUnit(id, level, paid);
    if (st.bench.length < E.BENCH_MAX) { st.bench.push(u); }
    else if (!benchOnly && E.place(u, st.board)) { /* placed */ }
    else { st.gold += Math.max(1, Math.floor(D().byId[id].cost / 2)); return null; }
    return u;
  };

  // ------------------------------------------------------------------ start / commander
  Run.start = function (st, rng) {
    const c = st.commander, notes = [];
    const give = (id) => { Run.giveUnit(st, id, 1, 0); notes.push("เริ่มรัน: ได้ " + D().byId[id].th); };
    const R = (stage) => Run.giveRandomRelic(st, stage, rng);
    if (c === "C01") { const r = R(2); notes.push("ได้ Relic " + (r ? D().relicById[r].name : "")); }
    if (c === "C02") give("DG-104");
    if (c === "C03") give("DG-110");
    if (c === "C05") give("DG-101");
    if (c === "C06") give("DG-103");
    if (c === "C07") give("DG-105");
    if (c === "C08") give("DG-106");
    if (c === "C09") give("DG-109");
    if (c === "C10") give("DG-204");
    if (c === "C11") give("DG-202");
    if (c === "C13") { const p = D().units.filter((u) => u.tier === 2); const id = p[Math.floor(rng() * p.length)].id; st.flags.rangerId = id; give(id); }
    if (c === "C14") st.flags.gamerMythic = Run.randomMythic(rng);
    return notes;
  };
  Run.planEvents = function (st, completedRuns, rng) {
    st.events = {};
    Object.keys(RD.EVENT_ROUNDS).forEach((r) => {
      const tier = RD.EVENT_ROUNDS[r];
      const pool = RD.EVENTS.filter((e) => e.tier === tier && e.gate <= completedRuns);
      let tot = pool.reduce((a, e) => a + e.w, 0), t = rng() * tot, pick = pool[0];
      for (const e of pool) { t -= e.w; if (t <= 0) { pick = e; break; } }
      st.events[r] = pick.id;
    });
    return st.events;
  };
  Run.eventDue = function (st) {
    const id = st.events && st.events[st.round];
    if (!id || (st.eventsDone || []).indexOf(st.round) >= 0) return null;
    return RD.EVENTS.find((e) => e.id === id) || null;
  };

  // ------------------------------------------------------------------ relics
  Run.giveRelic = function (st, id, rng) {
    const ev = E.addRelic(st, id);
    A.runHook(st, "RG", { rng, gainedRelics: ev.indexOf("duplicated") >= 0 ? 2 : 1 });
    if (id === "RL-5-04") { Run.applyFx(st, [{ lv4: true }], rng); st.relics.splice(st.relics.indexOf(id), 1); }
    if (id === "RL-5-03") { st.flags.mythicSlots = 1; /* v15: 2 -> 1 slot (Mythic stays rare) */ st.relics.splice(st.relics.indexOf(id), 1); }
    return id;
  };
  Run.giveRandomRelic = function (st, stage, rng) {
    const pool = D().relics.filter((r) => r.stage === stage && !(E.RELIC_UNIQUE.indexOf(r.id) >= 0 && st.relics.indexOf(r.id) >= 0)).map((r) => r.id);
    if (!pool.length) return null;
    return Run.giveRelic(st, pool[Math.floor(rng() * pool.length)], rng);
  };
  Run.offerCount = (st) => (st.commander === "C01" ? 4 : 3);
  // v15 level-up gift (Batomon-style): EVERY unit level-up (merge LV2/LV3, event LV up, LV4 sources) opens a pick-1-of-3 relic gift.
  // v16: tier = merged unit's tier (economy.js relicStageFor, LV2 = LV3). LV4 is a special source: unit tier +1 (max 6).
  Run.giftStage = (unitTier, lvl) => (lvl >= 4 ? Math.min(6, Math.min(6, unitTier || 1) + 1) : E.relicStageFor(unitTier));
  // v16: +1 tier boosts, applied when a gift is opened. Treasure Hunter (C15) always; else one Treasure Map (RL-1-13) is spent.
  // They do not stack, and nothing is spent on a gift that is already tier 6. Returns { tier, boost: "" | "C15" | "map" }.
  Run.openGift = function (st, tier) {
    tier = Math.max(1, Math.min(6, tier | 0));
    if (tier >= 6) return { tier: 6, boost: "" };
    if (st.commander === "C15") return { tier: tier + 1, boost: "C15" };
    const i = (st.relics || []).indexOf("RL-1-13");
    if (i >= 0) { st.relics.splice(i, 1); return { tier: tier + 1, boost: "map" }; }
    return { tier, boost: "" };
  };
  Run.queueGift = function (st, unit, lvl) {
    (st.pendingGifts = st.pendingGifts || []).push({ id: unit.id, unit, lvl, stage: Run.giftStage(D().byId[unit.id].tier, lvl) });
  };

  // ------------------------------------------------------------------ merging
  Run.mergeAll = function (st, rng, onNewLevel) {
    const got = [];
    E.mergeAll(st, (merged, lvl) => {
      st.levelUps = (st.levelUps || 0) + 1;
      if (st.commander === "C05" && lvl >= 3 && (st.flags.twinCopies || 0) < 1) /* v15 outlier pass: only on a LV3 merge (was LV2 or LV3) */ /* v15 balance: 2 -> 1 copy per run */ { st.flags.twinCopies = (st.flags.twinCopies || 0) + 1; const u = Run.giveUnit(st, merged.id, 1, 0, true); if (u) u.paid = 0; }
      const h = A.runHook(st, "M", { rng, giveRelic: (stage) => !!Run.giveRandomRelic(st, stage, rng) });
      got.push({ merged, lvl });
      if (onNewLevel) onNewLevel(merged, lvl);
      else Run.queueGift(st, merged, lvl); // v15: merges caused by events / gifts still give the level-up gift
    });
    return got;
  };

  // ------------------------------------------------------------------ battle: mods, ctx, results
  Run.battleMods = function (st) {
    const m = { pow: 0, hp: 0, haste: 0, typePow: {}, rowPow: {}, rowHp: {}, baseHp: 1 };
    const c = st.commander, streak = st.streak || 0, relicN = (st.relics || []).length;
    m.pow += 0.16 * bagN(st, "RL-2-11") + 0.40 * bagN(st, "RL-3-09") + 0.95 * bagN(st, "RL-4-09") + 2.0 * bagN(st, "RL-5-01");
    if (bagN(st, "RL-5-02")) m.hp += 0.4;
    m.haste += 0.10 * bagN(st, "RL-2-12"); // v17: no 3-copy cap
    m.pow += 0.04 * streak * bagN(st, "RL-2-14"); // v17: no +40% cap
    if (c === "C01") m.pow += 0.025 * relicN; // v17: no +35% cap
    if (c === "C02") { m.haste += 0.10 + 0.03 * st.wins; m.pow += 0.06; } // v15 balance: POW 6% -> 10%; v16 Batomon CD rule: haste 15%+4%/win (max 50%) -> 35%+5%/win (max 100%)
    if (c === "C03") { m.respawnMult = 0.9; /* v15 balance: 15% -> 10% */ m.respawnShield = 0.10; m.firstDeath = 0.8; }
    if (c === "C06") { m.pow += 0.04; m.burnPlus = 0.75; /* v17: burn is uncapped now, x2.5 -> x1.75 */ m.typePow.fire = 0.13 + 0.02 * st.wins; } // v15 balance: fire POW 20% -> 16%
    if (c === "C07") { m.poisonPlus = 1 + Math.floor((st.levelUps || 0) / 3); m.typePow.poison = 0.18; /* v15 balance: 25% -> 18% */ m.rowHp.front = 0.10; m.rowHp.back = 0.10; }
    if (c === "C08") { m.boomR = 0.25; m.boomPow = 0.12; /* v16 skill x2 sweep: 30.0% -> 0.20 cut to 0.12 */ m.typePow.explosion = 0.08; }
    if (c === "C09") { m.shieldMult = 0.4; m.startShield = 0.16; m.baseShield = 0.08; m.hp += 0.15; } // v15 balance: HP 10% -> 15%, start shield 12% -> 16%
    if (c === "C10") m.pow += C10_POW_PER_10G * Math.floor(st.gold / 10); // B3 (B4b): Banker keeps a POW perk in the old spirit, small and uncapped (was 2% per 10 gold, cap 4%, removed in Phase A); text in rundata.js must match (text_check17)
    if (c === "C11") m.pow += 0.05 + 0.05 * streak; // v17: no +80% cap // v15 balance: +5% base, 10%/streak (max 100%) -> 8% (max 80%)
    if (c === "C15") m.pow += C15_POW; // v16 Treasure Hunter (was Gambler +20%)
    if (c === "C04") m.pow += 0.05; // v15 balance: new team POW +14%
    if (c === "C12") m.pow += 0.05; // v15 balance: new team POW +5%
    // v15 final: C13 team POW bonus removed (was +6%; it ramps late through Ranger copies)
    if (c === "C16") { m.pow += 0.14; /* v15 outlier pass: new team POW +10%; v16 final sims 13.5% -> +14% */ m.baseHp = 1.5; /* v15 balance: 1.3 -> 1.5 */ m.garrisonMult = 1.3; /* v17: garrison has no 40% cap: 8% x 1.6 x 6 back = 77% base DR -> 1.3 (62% ~ the old capped 64%) */ m.rowPow.back = 0.16; /* v15: 12% -> 16% */ m.rowHp.front = 0.08; }
    if (st.flags && st.flags.phoenix) m.phoenix = 0.4;
    if (bagN(st, "RL-5-05")) { m.goldenFeather = true; m.respawnMult = (m.respawnMult || 1) * 0.2; }
    return m;
  };
  Run.battleCtx = (st) => ({ relicN: (st.relics || []).length, streak: st.streak || 0, gold: st.gold, wins: st.wins });
  // Called once after every battle (win / loss / draw). Applies streak, win/loss hooks, relic gold, mythic gains. rng optional.
  Run.afterBattle = function (st, won, battle, rng) {
    const notes = [];
    st.lastWon = !!won;
    if (won) {
      st.streak = (st.streak || 0) + 1;
      const h = A.runHook(st, "W", { rng, byId: D().byId, giveRelic: (stage) => !!Run.giveRandomRelic(st, stage, rng) });
      if (bagN(st, "RL-1-11")) { st.rl11 = (st.rl11 || 0) + 1; if (st.rl11 % 2 === 0 && Run.giveRandomRelic(st, 1, rng)) notes.push("สมุดสะสมเล็ก: ได้ Relic ระดับ 1"); }
      if (bagN(st, "RL-5-02")) { st.gold += 6; notes.push("จอกศักดิ์สิทธิ์: ทอง +6"); }
    } else {
      const keeps = A.streakKeeps(st);
      if (st.streak > 0 && (st.keepUsed || 0) < keeps) { st.keepUsed += 1; notes.push("กัน Streak ไว้ได้ (" + st.keepUsed + "/" + keeps + ")"); }
      else st.streak = 0;
      // v17 DG-204: lost round -> the win traits of the units next to Missila run again (no streak / gold / interest / win counter; DG-408's streak step is skipped)
      { const hl = A.runHook(st, "L", { rng, byId: D().byId, giveRelic: (stage) => !!Run.giveRandomRelic(st, stage, rng) }); hl.notes.forEach((x) => notes.push(x)); }
      if (st.flags.nextLossGold) { st.gold += st.flags.nextLossGold; notes.push("เพชรปลอม: ทอง +" + st.flags.nextLossGold); st.flags.nextLossGold = 0; }
    }
    const gains = battle && battle.arch ? battle.arch[0].gains : null;
    if (gains && gains.relics.length) gains.relics.forEach((stage) => { const id = Run.giveRandomRelic(st, stage, rng || Math.random); if (id) notes.push("ออเรเลีย: ได้ Relic " + D().relicById[id].name); });
    return notes;
  };
  Run.afterBattleAi = function (ai, won, battle, rng) {
    ai.lastWon = !!won;
    if (!battle) A.runHook(ai, "BS", { rng, byId: D().byId }); // v17 B2: a pool deck that was not the opponent still gets its per-battle-start growth (DG-105)
    if (won) { ai.streak = (ai.streak || 0) + 1; A.runHook(ai, "W", { rng, byId: D().byId, giveRelic: (stage) => !!Run.giveRandomRelic(ai, stage, rng) }); }
    else { if (!(A.streakKeeps(ai) > (ai.keepUsed || 0))) ai.streak = 0; else ai.keepUsed = (ai.keepUsed || 0) + 1; A.runHook(ai, "L", { rng, byId: D().byId, giveRelic: (stage) => !!Run.giveRandomRelic(ai, stage, rng) }); }
  };
  Run.checkSecondChance = function (st) {
    if (st.lives > 0 || st.flags.scUsed) return null;
    st.flags.scUsed = true; st.lives = 1;
    return RD.SECOND_CHANCE;
  };

  // ------------------------------------------------------------------ events
  function randUnitTier(st, tier, rng) {
    const ex = lv3Owned(st);
    let pool = D().units.filter((u) => u.tier === tier && !ex[u.id]);
    if (!pool.length) pool = D().units.filter((u) => u.tier === tier);
    return pool[Math.floor(rng() * pool.length)].id;
  }
  Run.applyFx = function (st, fx, rng) {
    const notes = [];
    fx.forEach((f) => {
      if (f.gold !== undefined) { st.gold = Math.max(0, st.gold + f.gold); notes.push((f.gold >= 0 ? "ทอง +" : "ทอง ") + f.gold); }
      else if (f.relic) { const g = Run.openGift(st, f.relic); /* v16: event gifts get the +1 tier boost too (Batomon: Treasure Hunter raises event gifts) */ const id = Run.giveRandomRelic(st, g.tier, rng) || Run.giveRandomRelic(st, f.relic, rng); if (id) notes.push("Relic " + D().relicById[id].name + (g.boost ? " (+1 ระดับ)" : "")); }
      else if (f.relicId) { Run.giveRelic(st, f.relicId, rng); notes.push("Relic " + D().relicById[f.relicId].name); }
      else if (f.unitTier) { const id = randUnitTier(st, f.unitTier, rng); const u = Run.giveUnit(st, id, f.level || 1, 0); notes.push("ยูนิต " + D().byId[id].th + (u ? "" : " (ที่เต็ม ขายเป็นทอง)")); Run.mergeAll(st, rng); }
      else if (f.unitId) { Run.giveUnit(st, f.unitId, f.level || 1, 0); notes.push("ยูนิต " + D().byId[f.unitId].th); Run.mergeAll(st, rng); }
      else if (f.mythic) { const id = Run.randomMythic(rng); Run.giveUnit(st, id, 1, 0); notes.push("ยูนิตมิธิก " + D().byId[id].th); }
      else if (f.lvUp) {
        const own = E.ownedList(st).filter((it) => it.u.level < 3).sort((a, b) => a.u.level - b.u.level || D().byId[b.u.id].tier - D().byId[a.u.id].tier)[0];
        if (own) { own.u.level += 1; notes.push(D().byId[own.u.id].th + " LV" + own.u.level); Run.queueGift(st, own.u, own.u.level); }
      }
      else if (f.lv4) {
        const l = E.ownedList(st).filter((it) => it.u.level === 3).sort((a, b) => D().byId[b.u.id].tier - D().byId[a.u.id].tier)[0]
          || E.ownedList(st).filter((it) => it.u.level < 3).sort((a, b) => b.u.level - a.u.level || D().byId[b.u.id].tier - D().byId[a.u.id].tier)[0];
        if (l) { l.u.level += 1; notes.push(D().byId[l.u.id].th + " LV" + l.u.level); Run.queueGift(st, l.u, l.u.level); }
      }
      else if (f.teamPerm) { E.ownedList(st).forEach((it) => A.permAdd(it.u, "pow", f.teamPerm, "ev" + notes.length)); notes.push("POW ถาวร +" + Math.round(f.teamPerm * 100) + "%"); }
      else if (f.teamHaste) { E.ownedList(st).forEach((it) => A.permAdd(it.u, "haste", f.teamHaste, "evh" + notes.length)); notes.push("CD ท่าเร็ว +" + Math.round(f.teamHaste * 100) + "%"); }
      else if (f.flag) { st.flags[f.flag] = true; notes.push("ได้สัญญา " + f.flag); }
      else if (f.nextLossGold) { st.flags.nextLossGold = f.nextLossGold; notes.push("ถ้าแพ้ครั้งหน้าได้ทอง +" + f.nextLossGold); }
      else if (f.ticket) { st.tickets = (st.tickets || 0) + f.ticket; notes.push("ตั๋วแดง x" + f.ticket); }
      else if (f.rank) { st.eventRank = (st.eventRank || 0) + f.rank; notes.push("แรงก์ร้าน +" + f.rank); }
      else if (f.retype) {
        const cnt = { fire: 0, poison: 0, explosion: 0 };
        E.ownedList(st).forEach((it) => { const t = it.u.typeKey || D().byId[it.u.id].type_key; if (cnt[t] !== undefined) cnt[t] += 1; });
        let best = "fire", n = -1; Object.keys(cnt).forEach((k) => { if (cnt[k] > n || (cnt[k] === n && rng() < 0.5)) { n = cnt[k]; best = k; } });
        let done = 0;
        E.ownedList(st).filter((it) => !it.u.typeKey && D().byId[it.u.id].type_key === "normal" && D().byId[it.u.id].tier < 7).forEach((it) => { if (done < f.retype) { it.u.typeKey = best; done += 1; } });
        notes.push(done + " ตัวเปลี่ยนเป็นประเภท " + ({ fire: "ไฟ", poison: "พิษ", explosion: "ระเบิด" })[best]);
      }
      else if (f.recomb) {
        const all = E.ownedList(st);
        all.forEach((it) => {
          const t = D().byId[it.u.id].tier;
          let nid;
          if (t >= 6 && rng() < 0.08) nid = Run.randomMythic(rng); // v15: 15% -> 8%
          else nid = randUnitTier(st, Math.min(6, t + 1), rng);
          const nu = Run.makeUnit(nid, it.u.level, 0);
          if (it.where === "board") st.board[it.i] = nu; else st.bench[it.i] = nu;
        });
        notes.push("ยูนิตทุกตัวแปลงร่าง");
      }
      else if (f.dupRelics) {
        let added = 0;
        const have = {};
        st.relics.slice().forEach((id) => { have[id] = (have[id] || 0) + 1; });
        Object.keys(have).forEach((id) => { if (E.RELIC_UNIQUE.indexOf(id) < 0) { st.relics.push(id); added += 1; } }); // v17: no copy-count limit (was have[id] < 4)
        notes.push("สำเนา Relic " + added + " ชิ้น");
      }
      else if (f.gamble !== undefined) {
        const win = rng() < f.gamble;
        notes.push(win ? "เสี่ยงสำเร็จ!" : "เสี่ยงพลาด");
        notes.push.apply(notes, Run.applyFx(st, win ? f.win : f.lose, rng));
      }
    });
    return notes;
  };
  Run.applyEvent = function (st, ev, choice, rng) {
    const c = ev.choices[choice];
    const notes = Run.applyFx(st, c.fx, rng);
    if (ev.id !== "EV99") st.eventsDone.push(st.round);
    st.eventLog.push({ round: st.round, ev: ev.id, choice, notes });
    return notes;
  };

  global.DigiRun = Run;
})(typeof window !== "undefined" ? window : globalThis);
