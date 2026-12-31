/* Digigirl economy v14 (rank-based odds, archetype-aware merge rules, Arena AI with commanders). Was v12 (v12 Arena AI pacing, 4-tier relics by unit tier + merge level). Was v8 (v7 standard-curve Arena AI + player-bag relics): pure logic (no DOM). TFT-style interest, relic gold, relic offers, merging, the 6-tier shop and the equal-gold Arena AI.
   Loaded before game.js in the browser and loaded by Node in the simulation script. */
(function (global) {
  const C = global.DigiCombat;
  const CELLS = 12;
  const MAX_ON_BOARD = 6;
  const BENCH_MAX = 4;
  const INTEREST_STEP = 10;
  const INTEREST_CAP = 5;
  const RELIC_GOLD_CAP = 3;
  // v14: odds come from DigiRunData.RANK_ODDS (rank = round + bonuses). This export keeps the old name for tools.
  const ODDS = global.DigiRunData.RANK_ODDS.map((row, i) => [i + 1, row]);
  // v8 player-bag relics: Unique relics are never offered again while owned; stackable relics may be offered again.
  const RELIC_UNIQUE = ["RL-1-01", "RL-1-11", "RL-2-01", "RL-2-02", "RL-2-03", "RL-2-04", "RL-2-09", "RL-2-11", "RL-2-13", "RL-3-04", "RL-3-08", "RL-3-09", "RL-3-10", "RL-3-11", "RL-4-01", "RL-4-05", "RL-4-07", "RL-4-09",
    "RL-5-01", "RL-5-02", "RL-5-03", "RL-5-04", "RL-5-05"];
  function bagOf(st) { if (!st.relics) st.relics = []; return st.relics; }
  function bagCount(bag, id) { return (bag || []).filter((x) => x === id).length; }
  // Adds a relic to a bag. Mini Duplicator (RL-2-02): the next non-unique relic added is added twice, then the duplicator is consumed.
  function addRelic(st, id) {
    const bag = bagOf(st);
    const events = [];
    if (id !== "RL-2-02" && RELIC_UNIQUE.indexOf(id) < 0 && bag.indexOf("RL-2-02") >= 0) {
      bag.splice(bag.indexOf("RL-2-02"), 1);
      bag.push(id); bag.push(id);
      events.push("duplicated");
    } else bag.push(id);
    return events;
  }
  // Locked Box (RL-2-01): after a loss, grants a random stage-2 relic (not Locked Box / Mini Duplicator, not an owned Unique) and is consumed.
  function onLoss(st, rng) {
    const bag = bagOf(st);
    if (bag.indexOf("RL-2-01") < 0) return null;
    bag.splice(bag.indexOf("RL-2-01"), 1);
    const pool = DATA.relics.filter((r) => r.stage === 2 && r.id !== "RL-2-01" && r.id !== "RL-2-02" && !(RELIC_UNIQUE.indexOf(r.id) >= 0 && bag.indexOf(r.id) >= 0)).map((r) => r.id);
    if (!pool.length) return null;
    const id = pool[Math.floor(rng() * pool.length)];
    addRelic(st, id);
    return id;
  }
  // Boxing Glove (RL-1-02): +3% permanent team POW per win per copy, capped at +30%.
  function onWin(st) {
    const n = Math.min(5, bagCount(st.relics, "RL-1-02"));
    if (!n) return 0;
    st.permPow = Math.min(0.3, (st.permPow || 0) + 0.03 * n);
    return 0.03 * n;
  }
  // Bargain Bin (RL-1-01): the first tier-1 unit bought each round is free.
  function buyCost(st, def) {
    if (bagCount(st.relics, "RL-1-01") && def.tier === 1 && !st.bargainUsed) return 0;
    return def.cost;
  }
  function noteBuy(st, def) { if (def.tier === 1 && bagCount(st.relics, "RL-1-01")) st.bargainUsed = true; }
  let DATA = { units: [], byId: {}, relics: [], relicById: {} };

  function setData(units, relics) {
    DATA.units = units;
    DATA.byId = {};
    units.forEach((u) => { DATA.byId[u.id] = u; });
    DATA.relics = relics || [];
    DATA.relicById = {};
    DATA.relics.forEach((r) => { DATA.relicById[r.id] = r; });
  }

  // ------------------------------------------------------------ gold
  function interest(gold) { return Math.min(INTEREST_CAP, Math.floor(Math.max(0, gold) / INTEREST_STEP)); }
  function income(commander) { return commander === 3 ? 12 : commander === 2 ? 11 : 10; }
  // Relic gold v8: Gold Trophy RL-1-03 +1 per copy after a win. Capped at +3, paid AFTER interest.
  function relicGold(owned, interestGot, lastWon) {
    let g = 0;
    const bag = Array.isArray(owned) ? owned : Object.keys(owned || {}).filter((k) => owned[k]);
    if (lastWon) g += Math.min(3, bagCount(bag, "RL-1-03"));
    return Math.min(RELIC_GOLD_CAP, g);
  }
  // Round 1 pays income only. Later rounds: interest on the gold saved, then base income, then relic gold.
  function roundGold(o) {
    if (o.round <= 1) return { interest: 0, income: income(o.commander), relic: 0, total: income(o.commander) };
    const i = interest(o.saved);
    const inc = income(o.commander);
    const rel = relicGold(o.owned || {}, i, !!o.lastWon);
    return { interest: i, income: inc, relic: rel, total: i + inc + rel };
  }
  function sellValue(cost, level, fullRefund, paid) {
    const copies = level === 1 ? 1 : level === 2 ? 3 : 6;
    // RL-2-02: LV2+ units refund what was really paid (cost x copies), never more.
    let v = (fullRefund && level >= 2) ? cost * copies : Math.max(1, Math.floor(cost * copies * 0.5));
    // v8 Bargain Bin: a unit bought for 0 must not be sold for gold (no free-buy then sell profit).
    if (typeof paid === "number") v = Math.min(v, Math.max(0, paid));
    return v;
  }

  // ------------------------------------------------------------ shop
  // v14: plain-round odds (no bonuses). The real shop uses DigiRun.oddsRow(st).
  function odds(round) { return ODDS[Math.min(14, Math.max(1, round)) - 1][1]; }
  function rollTier(round, rng) {
    const o = odds(round);
    const roll = Math.floor(rng() * 100) + 1;
    let acc = 0;
    for (let i = 0; i < 6; i++) {
      acc += o[i];
      if (roll <= acc) return i + 1;
    }
    return 1;
  }
  function rollId(round, rng) {
    const tier = rollTier(round, rng);
    const pool = DATA.units.filter((u) => u.tier === tier);
    return pool[Math.floor(rng() * pool.length)].id;
  }

  // ------------------------------------------------------------ owned units, owned team relics
  function ownedList(st) {
    const list = [];
    st.board.forEach((u, i) => { if (u) list.push({ where: "board", i, u }); });
    st.bench.forEach((u, i) => list.push({ where: "bench", i, u }));
    return list;
  }
  // v8: the team's relics are the player bag.
  function teamOwned(st) { return (st && st.relics) || []; }
  function boardCount(b) { return b.filter(Boolean).length; }

  // ------------------------------------------------------------ relic offers
  // 3 distinct relics from the stage pool. Unique relics already in the bag are skipped.
  function relicUsable() { return true; }
  function offerRelics(stage, def, owned, rng, count) {
    const st = Math.max(1, Math.min(4, stage | 0));
    const prefix = "RL-" + st + "-";
    const bag = Array.isArray(owned) ? owned : [];
    let pool = DATA.relics.filter((r) => r.id.indexOf(prefix) === 0).map((r) => r.id);
    pool = pool.filter((id) => !(RELIC_UNIQUE.indexOf(id) >= 0 && bag.indexOf(id) >= 0));
    shuffle(pool, rng);
    return pool.slice(0, count || 3);
  }
  // v12 relic tier "ตามขั้น": depends on BOTH the merged unit's tier and the new merge level.
  //   LV2: T1-T2 -> 1 (ธรรมดา), T3-T4 -> 2 (หายาก), T5-T6 -> 3 (เอพิก)
  //   LV3: T1-T2 -> 2 (หายาก), T3-T4 -> 3 (เอพิก), T5-T6 -> 4 (ตำนาน)
  const RELIC_TIER_TH = { 1: "ธรรมดา", 2: "หายาก", 3: "เอพิก", 4: "ตำนาน" };
  function relicStageFor(unitTier, newLevel) {
    const t = unitTier || 1;
    const band = t <= 2 ? 0 : t <= 4 ? 1 : 2;
    return Math.min(4, 1 + band + (newLevel >= 3 ? 1 : 0));
  }
  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // ------------------------------------------------------------ merging (the v5 rule: 3 x LV1 -> LV2, 2 x LV2 -> LV3)
  function place(unit, b) {
    if (boardCount(b) >= MAX_ON_BOARD) return false;
    const pref = DATA.byId[unit.id].row_key === "front" ? 0 : 6;
    for (let k = 0; k < CELLS; k++) {
      const i = (pref + k) % CELLS;
      if (!b[i]) { b[i] = unit; return true; }
    }
    return false;
  }
  // v14: copies needed for LV1 -> LV2. 2 for species with the DG-101 trait and for tier 1-2 units while the Grow Lamp relic (RL-3-11) is owned.
  function fastNeed(st, id) {
    const d = DATA.byId[id];
    if (global.DigiArch && global.DigiArch.fastMergeSpecies(id)) return 2;
    if (d && d.tier <= 2 && bagCount(st.relics, "RL-3-11") > 0) return 2;
    return 3;
  }
  function mergeLevel(st, level, need, onMerge) {
    const groups = {};
    ownedList(st).forEach((item) => {
      if (item.u.level !== level) return;
      (groups[item.u.id] = groups[item.u.id] || []).push(item);
    });
    for (const id of Object.keys(groups)) {
      const list = groups[id];
      const needN = level === 1 ? fastNeed(st, id) : need;
      if (list.length < needN) continue;
      need = needN;
      const used = list.slice(0, need);
      const keep = used.find((item) => item.where === "board") || used[0];
      const merged = { id, level: level + 1, perm: { pow: 0, hp: 0, haste: 0, fr: 0, sell: 0, k: {} } };
      // v14: the merged unit keeps the strongest permanent bonus of each stat among the merged copies (not the sum), and any retype.
      used.forEach((item) => { const pm = item.u.perm; if (!pm) return; ["pow", "hp", "haste", "fr", "sell"].forEach((f) => { if ((pm[f] || 0) > merged.perm[f]) merged.perm[f] = pm[f]; }); if (item.u.typeKey) merged.typeKey = item.u.typeKey; if (item.u.tags) merged.tags = item.u.tags; });
      if (used.some((item) => typeof item.u.paid === "number")) merged.paid = used.reduce((a, item) => a + (typeof item.u.paid === "number" ? item.u.paid : DATA.byId[id].cost * (item.u.level === 1 ? 1 : item.u.level === 2 ? 3 : 6)), 0);
      used.forEach((item) => { if (item.where === "board") st.board[item.i] = null; });
      for (let k = st.bench.length - 1; k >= 0; k--) if (used.some((item) => item.where === "bench" && item.u === st.bench[k])) st.bench.splice(k, 1);
      if (keep.where === "board") st.board[keep.i] = merged;
      else if (!place(merged, st.board)) st.bench.push(merged);
      if (onMerge) onMerge(merged, level + 1);
      return true;
    }
    return false;
  }
  // Mutates st.board / st.bench in place. onMerge(unit, newLevel) is called per merge (chains included).
  function mergeAll(st, onMerge) {
    let changed = true;
    let n = 0;
    while (changed && n < 20) { changed = mergeLevel(st, 2, 2, onMerge) || mergeLevel(st, 1, 3, onMerge); n += 1; }
  }
  function wouldMerge(st, id) {
    return ownedList(st).filter((it) => it.u.id === id && it.u.level === 1).length >= fastNeed(st, id) - 1;
  }

  // ------------------------------------------------------------ Arena AI (same economy as the player)
  // v7: one standard difficulty curve (no random thrift). Same income, TFT interest, relic gold, shop odds, costs, 1g rerolls
  // and sell refunds as the player. The AI only decides better: saves on interest breakpoints, values units by real combat
  // stats x level (so LV2/LV3 low tiers are not blindly kept over T4-T6), sells dead weight when full, rolls down late,
  // builds one damage type and keeps a 3-4 front / 2-3 back split.
  // v14: the Arena AI plays under a random commander (not the Gamer) so its builds and power are comparable with the player's.
  function pickAiCommander(rng) {
    const pool = global.DigiRunData.COMMANDERS.filter((c) => c.id !== "C14");
    return pool[Math.floor(rng() * pool.length)].id;
  }
  function newAi(commander, rng) {
    const Run = global.DigiRun;
    const ai = Run.newState(typeof commander === "string" ? commander : pickAiCommander(rng));
    ai.earned = 0; ai.spent = 0; ai.refunds = 0; ai.round = 0; ai.history = []; ai.relicPicks = 0; ai.isAi = true;
    Run.start(ai, rng);
    Run.planEvents(ai, 6, rng); // the Arena AI also gets one event before rounds 3 / 6 / 9 (random power / engine / gold policy)
    return ai;
  }
  const RELIC_SCORE = { "RL-1-01": 3, "RL-1-02": 3.5, "RL-1-03": 2.5, "RL-1-04": 3, "RL-1-05": 3, "RL-1-06": 3, "RL-1-07": 2, "RL-1-08": 2, "RL-1-09": 3, "RL-1-10": 2.5,
    "RL-2-01": 3, "RL-2-02": 3, "RL-2-03": 5, "RL-2-04": 4.5, "RL-2-05": 3, "RL-2-06": 2.5, "RL-2-07": 2.5, "RL-2-08": 2.5, "RL-2-09": 3, "RL-2-10": 3,
    "RL-3-01": 5, "RL-3-02": 4.5, "RL-3-03": 4.5, "RL-3-04": 5, "RL-3-05": 4.5, "RL-3-06": 4.5, "RL-3-07": 4.5, "RL-3-08": 5,
    "RL-4-01": 6.5, "RL-4-02": 6, "RL-4-03": 6.5, "RL-4-04": 6, "RL-4-05": 6, "RL-4-06": 6, "RL-4-07": 6.5, "RL-4-08": 6,
    "RL-1-11": 3, "RL-1-12": 2, "RL-2-11": 5.5, "RL-2-12": 4, "RL-2-13": 2.5, "RL-2-14": 3.5, "RL-3-09": 6.5, "RL-3-10": 2, "RL-3-11": 3, "RL-4-09": 8 };
  function aiPickRelic(offer, ai, rng) {
    let best = offer[0], bs = -99;
    const mt = aiMainType(ai);
    offer.forEach((id) => {
      let s = (RELIC_SCORE[id] || 1) + rng() * 0.8;
      if (id === "RL-1-08" && mt === "normal") s += 1.5;
      if (id === "RL-2-06" && mt === "fire") s += 1.5;
      if (id === "RL-2-07" && mt === "poison") s += 1.5;
      if (id === "RL-2-08" && mt === "explosion") s += 1.5;
      if (id === "RL-3-03" && mt === "fire") s += 1;
      if (id === "RL-3-06" && mt === "poison") s += 1;
      if (id === "RL-4-02" && mt === "explosion") s += 1;
      s += ((DATA.relicById[id] && DATA.relicById[id].stage) || 1) * 0.3;
      if (s > bs) { bs = s; best = id; }
    });
    return best;
  }
  function unitScore(u) {
    const d = DATA.byId[u.id];
    return d.cost * (u.level === 1 ? 1 : u.level === 2 ? 2.6 : 6);
  }
  // Combat value: real HP and POW scaled by the level multiplier (LV2 x1.6, LV3 x2.4), front units get the front-slot POW bonus.
  // v12 combat value: HP + real DPS (POW x FR), level multiplier, and the v11 tier power curve, so the AI upgrades into higher tiers.
  const TIER_CURVE = { 1: 1, 2: 1.3, 3: 1.65, 4: 2.15, 5: 3.0, 6: 3.7, 7: 6.0 };
  function aiPower(id, level) {
    const d = DATA.byId[id];
    const lm = level >= 3 ? 2.4 : level === 2 ? 1.6 : 1;
    const tierBonus = Math.sqrt(TIER_CURVE[d.tier] || 1);
    return (d.hp / 250 + (d.pow * d.fr) / 14) * lm * tierBonus * (d.row_key === "front" ? 1.1 : 1);
  }
  function aiSellValue(ai, u) {
    return sellValue(DATA.byId[u.id].cost, u.level, false, u.paid);
  }
  // Standard curve per round: floor = gold the AI tries to keep (interest breakpoint), minUnits = bodies it wants before saving,
  // maxRerolls / rollFloor = how hard it searches, upTier = tier it starts preferring, replaceGap = power gain needed to swap a unit.
  // v12 pacing: R1 buys 2 bodies, R2 fields 3-4, from R3 the AI keeps a modest interest bank while upgrading the board,
  // and replaces its weakest BOARD unit as soon as the board holds 6 (it no longer waits for board + bench = 10).
  const AI_PLAN = {
    1: { floor: 0, minUnits: 2, maxUnits: 2, maxRerolls: 0, rollFloor: 99, upTier: 1, replaceGap: 2 },
    2: { floor: 0, minUnits: 3, maxUnits: 4, maxRerolls: 0, rollFloor: 99, upTier: 1, replaceGap: 2 },
    3: { floor: 10, minUnits: 4, maxRerolls: 0, rollFloor: 99, upTier: 1, replaceGap: 2.5, swap: false },
    4: { floor: 18, minUnits: 5, maxRerolls: 0, rollFloor: 99, upTier: 1, replaceGap: 2.5, swap: false },
    5: { floor: 24, minUnits: 5, maxRerolls: 1, rollFloor: 30, upTier: 2, replaceGap: 2.2, swap: false },
    6: { floor: 30, minUnits: 6, maxRerolls: 1, rollFloor: 36, upTier: 2, replaceGap: 2.2, swap: true },
    7: { floor: 30, minUnits: 6, maxRerolls: 1, rollFloor: 36, upTier: 2, replaceGap: 2, swap: true },
    8: { floor: 24, minUnits: 6, maxRerolls: 3, rollFloor: 28, upTier: 3, replaceGap: 1.6, swap: true },
    9: { floor: 20, minUnits: 6, maxRerolls: 3, rollFloor: 24, upTier: 3, replaceGap: 1.6, swap: true },
    10: { floor: 14, minUnits: 6, maxRerolls: 3, rollFloor: 17, upTier: 3, replaceGap: 1.4, swap: true },
    11: { floor: 8, minUnits: 6, maxRerolls: 4, rollFloor: 10, upTier: 4, replaceGap: 1.2, swap: true },
  };
  function aiPlan(round) { return AI_PLAN[Math.min(round, 11)] || AI_PLAN[1]; }
  // v14: the AI leans into the archetype it already owns (enablers first, payoffs once a feeder/enabler is present).
  function archBonus(list, id, ai) {
    const A = global.DigiArch;
    const ar = A.archOf(id), role = A.roleOf(id);
    if (!ar || ar === "myth") return 0;
    const cnt = {};
    list.forEach((it) => { const a = A.archOf(it.u.id); if (a) { cnt[a] = (cnt[a] || 0) + 1; } });
    const mine = cnt[ar] || 0;
    let b = mine >= 1 ? 2 + Math.min(3, mine) : 0;
    if (role === "P") { const feeders = list.filter((it) => A.archOf(it.u.id) === ar && A.roleOf(it.u.id) !== "P").length; b += feeders ? 2 : -2; }
    if (role === "E" && !mine) b += 0.5;
    if (ai && ai.focus && ai.focus === ar) b += 25; // test hook only (sims force a build); the live Arena AI never sets ai.focus
    return b;
  }
  function aiMainType(ai) {
    const c = {};
    ownedList(ai).forEach((it) => { const t = DATA.byId[it.u.id].type_key; c[t] = (c[t] || 0) + (it.u.level >= 2 ? 2 : 1); });
    let best = null, n = 0;
    Object.keys(c).forEach((t) => { if (c[t] > n) { n = c[t]; best = t; } });
    return n >= 3 ? best : null;
  }
  // One AI round: income, shopping (real costs, rerolls 1g, sells, merges, relic picks), then placement on its 12 cells.
  // test hook only: a player "rolling for a build" sees 2 of 5 slots filled with units of the focus archetype (same tier the slot rolled, or the nearest lower one)
  function focusSlots(ai, shop, rng) {
    const A = global.DigiArch;
    for (let k = 0; k < 2; k++) {
      const rolled = shop[k] ? DATA.byId[shop[k]].tier : 1;
      if (rolled === 7) continue;
      let pool = DATA.units.filter((u) => A.archOf(u.id) === ai.focus && u.tier === rolled);
      for (let t = rolled - 1; !pool.length && t >= 1; t--) pool = DATA.units.filter((u) => A.archOf(u.id) === ai.focus && u.tier === t);
      if (pool.length) shop[k] = pool[Math.floor(rng() * pool.length)].id;
    }
  }
  function aiTurn(ai, round, rng) {
    ai.round = round;
    const rec = { round, startGold: ai.gold, interest: 0, income: 0, relic: 0, earned: 0, spent: 0, refund: 0, rerolls: 0, buys: [], sells: [], board: [] };
    const Run = global.DigiRun;
    ai.round = round;
    const evId = ai.events && ai.events[round];
    if (evId && ai.eventsDone.indexOf(round) < 0) {
      const ev = global.DigiRunData.EVENTS.find((e) => e.id === evId);
      const r = rng(), k = r < 0.45 ? "power" : r < 0.8 ? "engine" : "gold";
      let ci = ev.choices.findIndex((c) => c.k === k); if (ci < 0) ci = 0;
      Run.applyEvent(ai, ev, ci, rng);
    }
    const rg = Run.roundStart(ai, rng); // income, interest, relic gold, commander + unit gold (same code as the player)
    ai.earned += rg.total;
    rec.interest = rg.interest; rec.income = rg.income; rec.relic = rg.relic; rec.earned = rg.total;
    const plan = aiPlan(round);
    let shop = [];
    for (let i = 0; i < 5; i++) shop.push(Run.rollId(ai, rng, i));
    const focusShop = () => { if (ai.focus) focusSlots(ai, shop, rng); };
    focusShop();
    let rerolls = 0;
    const onMerge = (merged, lvl) => {
      const def = DATA.byId[merged.id];
      const offer = offerRelics(relicStageFor(def.tier, lvl), def, ai.relics || [], rng, Run.offerCount(ai));
      if (offer.length) { Run.giveRelic(ai, aiPickRelic(offer, ai, rng), rng); ai.relicPicks += 1; }
    };
    for (let guard = 0; guard < 40; guard++) {
      const list = ownedList(ai);
      const boardN = boardCount(ai.board);
      const slotsFull = list.length >= MAX_ON_BOARD + BENCH_MAX;
      // v12: from round 3, a full board (6) may swap out its weakest board unit for a clearly stronger shop unit.
      const full = slotsFull || (plan.swap && boardN >= MAX_ON_BOARD);
      const mt = round >= 3 ? aiMainType(ai) : null;
      let bestI = -1, bestS = 0, bestSell = null;
      shop.forEach((id, i) => {
        if (!id) return;
        const def = DATA.byId[id];
        const price = buyCost(ai, def);
        if (ai.gold < price) return;
        const own = list.filter((it) => it.u.id === id);
        const l1 = own.filter((it) => it.u.level === 1).length;
        const l2 = own.filter((it) => it.u.level === 2).length;
        const merges = l1 >= 2;
        const towardLv3 = !merges && l2 >= 1 && l1 === 1;
        let s = aiPower(id, 1, "") * 1.5 + (l1 ? 4 * l1 : 0) + (l2 ? 4 : 0) + (merges ? 30 : 0) + (towardLv3 ? 10 : 0) + (l1 === 2 && l2 >= 1 ? 20 : 0);
        s += archBonus(list, id, ai);
        if (mt && def.type_key === mt) s += 2.5;
        if (list.length < plan.minUnits) s += 6;
        let sell = null;
        if (full && !merges) {
          // sell the weakest owned unit (by combat value) when the new unit is clearly better or completes a pair toward LV3
          const pool = slotsFull ? list : list.filter((it) => it.where === "board");
          const cand = pool.filter((it) => it.u.id !== id).sort((a, b) => aiPower(a.u.id, a.u.level) - aiPower(b.u.id, b.u.level))[0];
          if (!cand) return;
          const wp = aiPower(cand.u.id, cand.u.level);
          const np = aiPower(id, 1, "");
          if (!(np >= wp + plan.replaceGap || towardLv3)) return;
          sell = cand;
        }
        const after = ai.gold - price + (sell ? aiSellValue(ai, sell.u) : 0);
        const mustHave = merges || list.length < plan.minUnits;
        if (!mustHave && after < plan.floor) return;
        if (!mustHave && def.tier < plan.upTier && list.length >= 6 && !l1 && !l2 && !sell) return;
        if (plan.maxUnits && list.length >= plan.maxUnits && !merges) return; // v12: R1 stops at 2 bodies, R2 at 4
        if (s > bestS) { bestS = s; bestI = i; bestSell = sell; }
      });
      if (bestI >= 0) {
        const id = shop[bestI];
        const def = DATA.byId[id];
        if (bestSell) {
          const w = ownedList(ai).find((it) => it.u === bestSell.u);
          const v = aiSellValue(ai, w.u);
          if (w.where === "board") ai.board[w.i] = null; else ai.bench.splice(w.i, 1);
          ai.gold += v; ai.refunds += v; rec.refund += v; rec.sells.push(w.u.id);
        }
        const paid = buyCost(ai, def);
        noteBuy(ai, def);
        ai.gold -= paid; ai.spent += paid; rec.spent += paid; rec.buys.push(id);
        shop[bestI] = null;
        const unit = Run.makeUnit(id, 1, paid);
        if (ai.bench.length < BENCH_MAX) ai.bench.push(unit);
        else if (!place(unit, ai.board)) ai.bench.push(unit);
        Run.mergeAll(ai, rng, onMerge);
        continue;
      }
      // reroll (1 gold) while the plan allows and gold stays above the roll floor
      if (rerolls < plan.maxRerolls && ai.gold >= 1 && ai.gold - 1 >= plan.rollFloor) {
        ai.gold -= 1; ai.spent += 1; rec.spent += 1; rec.rerolls += 1; rerolls += 1;
        shop = [];
        for (let i = 0; i < 5; i++) shop.push(Run.rollId(ai, rng, i));
        focusShop();
        continue;
      }
      break;
    }
    aiArrange(ai);
    rec.endGold = ai.gold;
    rec.board = ai.board.map((u) => (u ? u.id + ":" + u.level + "" : null));
    ai.history.push(rec);
    ai.lastBoardRelics = (ai.relics || []).slice();
    return ai.board.slice(); // the real unit objects (they carry permanent growth between battles)
  }

  const LANE_SYNERGY = ["DG-107", "DG-506", "DG-603", "DG-505", "DG-110", "DG-501", "DG-209"];
  const SOLO = ["DG-210", "DG-510"];
  // Picks the best 6 of board + bench by combat value, keeps 3-4 front-role / 2-3 back-role when available, and places them:
  // front-preferring units in front, back units behind, positional units where their bonus works.
  function aiArrange(ai) {
    const all = ownedList(ai).map((it) => it.u);
    const pw = (u) => aiPower(u.id, u.level, u.relic);
    const sorted = all.slice().sort((a, b) => pw(b) - pw(a));
    const chosen = sorted.slice(0, MAX_ON_BOARD);
    const isFront = (u) => DATA.byId[u.id].row_key === "front";
    let fronts = chosen.filter(isFront).length;
    if (fronts < 3) {
      sorted.filter((u) => !chosen.includes(u) && isFront(u)).forEach((u) => {
        if (fronts >= 3) return;
        const drop = chosen.slice().reverse().find((c) => !isFront(c));
        if (drop) { chosen[chosen.indexOf(drop)] = u; fronts += 1; }
      });
    }
    fronts = chosen.filter(isFront).length;
    if (fronts > 4) {
      sorted.filter((u) => !chosen.includes(u) && !isFront(u)).forEach((u) => {
        if (fronts <= 4) return;
        const drop = chosen.slice().reverse().find((c) => isFront(c));
        if (drop) { chosen[chosen.indexOf(drop)] = u; fronts -= 1; }
      });
    }
    const board = new Array(CELLS).fill(null);
    const order = chosen.slice().sort((a, b) => prio(b) - prio(a));
    function prio(u) { return (SOLO.includes(u.id) ? 100 : 0) + (u.id === "DG-501" ? 50 : 0) + (u.id === "DG-505" ? 40 : 0) + pw(u); }
    const small = chosen.length <= 4;
    const reservedLane = {};
    order.forEach((u) => {
      const def = DATA.byId[u.id];
      let bestCell = -1, bestS = -1e9;
      const placedFront = board.filter((b, k) => b && k < 6).length;
      const placedBack = board.filter((b, k) => b && k >= 6).length;
      const left = chosen.length - placedFront - placedBack;
      for (let c = 0; c < CELLS; c++) {
        if (board[c]) continue;
        const row = c < 6 ? "front" : "back";
        // keep a 3-4 front / 2-3 back split once the board has 5+ units (front slot POW x1.45 rewards front, but back units guard the base)
        if (chosen.length >= 5) {
          if (row === "front" && placedFront >= 4) continue;
          if (row === "front" && 2 - placedBack >= left) continue;
          if (row === "back" && placedBack >= 3) continue;
          if (row === "back" && 3 - placedFront >= left) continue;
        }
        const col = Math.floor((c % 6) / 3);
        const lane = c % 3;
        const laneMates = board.filter((b, k) => b && k % 3 === lane).length;
        let s = 0;
        if (def.row_key === row) s += 10;
        if (row === "front") {
          if (def.hp >= 1200 || u.id === "DG-209" || u.id === "DG-501") s += col === 0 ? 3 : 0;
          else if (def.range >= 3.5) s += col === 1 ? 2 : 0;
        }
        if (u.id === "DG-308" || u.id === "DG-606") s += row === "back" ? 8 : -8;
        if (u.id === "DG-209") s += row === "front" && col === 0 ? 6 : 0;
        if (u.id === "DG-505") s += lane === 1 ? 4 : 0;
        if (LANE_SYNERGY.indexOf(u.id) >= 0) s += laneMates * 1.5;
        else s -= laneMates * 1.2;
        if (SOLO.indexOf(u.id) >= 0 && small) s += laneMates === 0 ? 6 : -6;
        else if (small && reservedLane[lane]) s -= 9;
        if (row === "front" && col === 1 && board[lane] && board[lane].id === "DG-501") s += 5;
        if (row === "back" && col === 0 && board[3 + lane] && board[3 + lane].id === "DG-501") s += 5;
        if (s > bestS) { bestS = s; bestCell = c; }
      }
      board[bestCell] = u;
      if (SOLO.indexOf(u.id) >= 0 && small) reservedLane[bestCell % 3] = true;
    });
    ai.board = board;
    ai.bench = all.filter((u) => !chosen.includes(u));
  }

  global.DigiEco = { fastNeed, CELLS, MAX_ON_BOARD, BENCH_MAX, INTEREST_STEP, INTEREST_CAP, RELIC_GOLD_CAP, ODDS, RELIC_UNIQUE, setData, interest, income, relicGold, roundGold, sellValue, odds, rollTier, rollId,
    ownedList, teamOwned, bagCount, addRelic, onLoss, onWin, buyCost, noteBuy, offerRelics, relicUsable, relicStageFor, RELIC_TIER_TH, place, mergeAll, wouldMerge, newAi, aiTurn, aiArrange, boardCount, shuffle, getData: () => DATA };
})(typeof window !== "undefined" ? window : globalThis);
