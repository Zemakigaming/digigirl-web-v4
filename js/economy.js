/* Digigirl economy v14 (rank-based odds, archetype-aware merge rules, Arena AI with commanders). Was v12 (v12 Arena AI pacing, 4-tier relics by unit tier + merge level). Was v8 (v7 standard-curve Arena AI + player-bag relics): pure logic (no DOM). TFT-style interest, relic gold, relic offers, merging, the 6-tier shop and the equal-gold Arena AI.
   Loaded before game.js in the browser and loaded by Node in the simulation script. */
(function (global) {
  const C = global.DigiCombat;
  const CELLS = 12;
  const MAX_ON_BOARD = 12; // v17 (Thongchai): 12 units on the board (6 front + 6 back cells); was 6
  const BENCH_MAX = 4;
  const INTEREST_STEP = 10;
  // v17: INTEREST_CAP (5) and RELIC_GOLD_CAP (3) removed: no gameplay caps.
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
  // Locked Box (RL-2-01): after a loss, grants a random relic of the highest unit tier the shop can roll right now (Batomon Locked Box; max tier 5, min 2), not Locked Box / Mini Duplicator / Treasure Map, not an owned Unique, then is consumed.
  function onLoss(st, rng) {
    const bag = bagOf(st);
    if (bag.indexOf("RL-2-01") < 0) return null;
    bag.splice(bag.indexOf("RL-2-01"), 1);
    const Run = global.DigiRun; let tier = 2;
    if (Run && Run.oddsRow) { const o = Run.oddsRow(st); for (let i = 0; i < 6; i++) if (o[i] > 0) tier = i + 1; }
    tier = Math.max(2, Math.min(5, tier));
    let pool = [];
    for (let t = tier; t >= 1 && !pool.length; t--) pool = DATA.relics.filter((r) => r.stage === t && r.id !== "RL-2-01" && r.id !== "RL-2-02" && r.id !== "RL-1-13" && !(RELIC_UNIQUE.indexOf(r.id) >= 0 && bag.indexOf(r.id) >= 0)).map((r) => r.id);
    if (!pool.length) return null;
    const id = pool[Math.floor(rng() * pool.length)];
    addRelic(st, id);
    return id;
  }
  // Boxing Glove (RL-1-02): +3% permanent team POW per win per copy (v17: no cap).
  function onWin(st) {
    const n = bagCount(st.relics, "RL-1-02"); // v17: no 5-copy cap
    if (!n) return 0;
    st.permPow = (st.permPow || 0) + 0.03 * n; // v17: no +30% cap
    return 0.03 * n;
  }
  // Bargain Bin (RL-1-01): the first tier-1 unit bought each round is free.
  function buyCost(st, def) {
    if (bagCount(st.relics, "RL-1-01") && def.tier === 1 && !st.bargainUsed) return 0;
    return def.cost;
  }
  // v17 B2: one buy hook for the player and the Arena AI (game.js and aiTurn both call it): DG-307 (same-type buy) and DG-402 (buy per lost life) grow here.
  // Lives lost: the player's real count; an Arena AI deck has no lives, so it uses floor(round / 2) (an AI that loses about half its rounds).
  function noteBuy(st, def) {
    if (def.tier === 1 && bagCount(st.relics, "RL-1-01")) st.bargainUsed = true;
    if (global.DigiArch) {
      const lost = st.isAi ? Math.floor((st.round || 0) / 2) : Math.max(0, ((global.DigiRunData && global.DigiRunData.START_LIVES) || 3) - (st.lives === undefined ? ((global.DigiRunData && global.DigiRunData.START_LIVES) || 3) : st.lives));
      global.DigiArch.runHook(st, "BY", { def, byId: DATA.byId, lost });
    }
  }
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
  function interest(gold) { return Math.floor(Math.max(0, gold) / INTEREST_STEP); } // v17: no interest cap (was 5)
  function income(commander) { return commander === 3 ? 12 : commander === 2 ? 11 : 10; }
  // Relic gold v8: Gold Trophy RL-1-03 +1 per copy after a win. Uncapped (v17), paid AFTER interest.
  function relicGold(owned, interestGot, lastWon) {
    let g = 0;
    const bag = Array.isArray(owned) ? owned : Object.keys(owned || {}).filter((k) => owned[k]);
    if (lastWon) g += bagCount(bag, "RL-1-03"); // v17: no +3 cap
    return g;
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
    const copies = level === 1 ? 1 : level === 2 ? 3 : level === 3 ? 6 : 6 * Math.pow(2, level - 3); // v17: LV4+ (DG-101 only) doubles per level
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
  // v16: 3 distinct relics, ALL of the gift's tier (Batomon: one shared rarity per gift). Unique relics already in the bag are skipped.
  function relicUsable() { return true; }
  function offerRelics(stage, def, owned, rng, count) {
    const st = Math.max(1, Math.min(6, stage | 0));
    const bag = Array.isArray(owned) ? owned : [];
    let pool = DATA.relics.filter((r) => r.stage === st).map((r) => r.id);
    pool = pool.filter((id) => !(RELIC_UNIQUE.indexOf(id) >= 0 && bag.indexOf(id) >= 0));
    shuffle(pool, rng);
    return pool.slice(0, count || 3);
  }
  // v16 Batomon gift rule (approved 2027-01-01): gift tier = the merged unit's tier, the SAME for LV2 and LV3.
  //   Unit tier 1-5 -> relic tier 1-5 · unit tier 6 -> 5 (tier 6 is the top relic tier, only via +1 or special sources) · Mythic unit (tier 7) -> 6.
  //   Relic tier names = the unit shop tier names (units.json tierLabel).
  const RELIC_TIER_TH = { 1: "ทั่วไป", 2: "หายาก", 3: "เอพิก", 4: "ตำนาน", 5: "มหัศจรรย์", 6: "สูงสุด" };
  function relicStageFor(unitTier) {
    const t = unitTier || 1;
    return t >= 7 ? 6 : Math.min(5, t);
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
  const MERGE_LV1 = 3, MERGE_UP = 2; // v18 B: copies needed to merge LV1 -> LV2 (3) and LV2 -> LV3 (2); read by the unit appendix glossary
  function fastNeed(st, id) {
    const d = DATA.byId[id];
    if (global.DigiArch && global.DigiArch.fastMergeSpecies(id)) return 2;
    if (d && d.tier <= 2 && bagCount(st.relics, "RL-3-11") > 0) return 2;
    return MERGE_LV1;
  }
  function mergeLevel(st, level, need, onMerge) {
    const groups = {};
    ownedList(st).forEach((item) => {
      if (item.u.level !== level) return;
      (groups[item.u.id] = groups[item.u.id] || []).push(item);
    });
    for (const id of Object.keys(groups)) {
      if (level >= 3 && !(global.DigiArch && global.DigiArch.fastMergeSpecies(id))) continue; // v17 B2: only DG-101 levels past LV3 (2 copies per level, no limit)
      const list = groups[id];
      const needN = level === 1 ? fastNeed(st, id) : need;
      if (list.length < needN) continue;
      need = needN;
      const used = list.slice(0, need);
      const keep = used.find((item) => item.where === "board") || used[0];
      const merged = { id, level: level + 1, perm: { pow: 0, hp: 0, haste: 0, fr: 0, sell: 0, poison: 0, burn: 0, repeat: 0, k: {} } };
      merged.lvBonus = used.reduce((a, item) => Math.max(a, item.u.lvBonus || 0), 0); // v17: bonus levels are not summed (no merge exploit)
      // v14: the merged unit keeps the strongest permanent bonus of each stat among the merged copies (not the sum), and any retype.
      used.forEach((item) => { const pm = item.u.perm; if (!pm) return; ["pow", "hp", "haste", "fr", "sell", "poison", "burn", "repeat"].forEach((f) => { if ((pm[f] || 0) > (merged.perm[f] || 0)) merged.perm[f] = pm[f]; }); if (item.u.typeKey) merged.typeKey = item.u.typeKey; if (item.u.tags) merged.tags = item.u.tags; });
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
    while (changed && n < 40) { changed = false; for (let lv = 12; lv >= 2 && !changed; lv--) changed = mergeLevel(st, lv, MERGE_UP, onMerge); if (!changed) changed = mergeLevel(st, 1, 3, onMerge); n += 1; }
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
  // v15: every Arena AI commits to ONE archetype for the whole run (its commander's build unless opts.arch says otherwise)
  // and plays it with full roles: enabler (เปิดสาย) -> feeder (ป้อน) -> payoff (เก็บผล).
  const PLAY_ARCHS = ["relic", "cd", "rev", "lux", "lv3", "fire", "poison", "boom", "shield", "eco", "streak"];
  function aiArchFor(commander, rng) {
    const c = global.DigiRunData.COMMANDERS.find((x) => x.id === commander);
    return c && PLAY_ARCHS.indexOf(c.build) >= 0 ? c.build : PLAY_ARCHS[Math.floor(rng() * PLAY_ARCHS.length)];
  }
  function newAi(commander, rng, opts) {
    const Run = global.DigiRun;
    const ai = Run.newState(typeof commander === "string" ? commander : pickAiCommander(rng));
    ai.earned = 0; ai.spent = 0; ai.refunds = 0; ai.round = 0; ai.history = []; ai.relicPicks = 0; ai.isAi = true;
    ai.arch = (opts && opts.arch) || aiArchFor(ai.commander, rng);
    Run.start(ai, rng);
    Run.planEvents(ai, 6, rng); // the Arena AI also gets one event before rounds 3 / 6 / 9 (random power / engine / gold policy)
    return ai;
  }
  const RELIC_SCORE = { "RL-1-01": 3, "RL-1-02": 3.5, "RL-1-03": 2.5, "RL-1-04": 3, "RL-1-05": 3, "RL-1-06": 3, "RL-1-07": 2, "RL-1-08": 2, "RL-1-09": 3, "RL-1-10": 2.5,
    "RL-2-01": 3, "RL-2-02": 3, "RL-2-03": 5, "RL-2-04": 4.5, "RL-2-05": 3, "RL-2-06": 2.5, "RL-2-07": 2.5, "RL-2-08": 2.5, "RL-2-09": 3, "RL-2-10": 3,
    "RL-3-01": 5, "RL-3-02": 4.5, "RL-3-03": 4.5, "RL-3-04": 5, "RL-3-05": 4.5, "RL-3-06": 4.5, "RL-3-07": 4.5, "RL-3-08": 5,
    "RL-4-01": 6.5, "RL-4-02": 6, "RL-4-03": 6.5, "RL-4-04": 6, "RL-4-05": 6, "RL-4-06": 6, "RL-4-07": 6.5, "RL-4-08": 6,
    "RL-1-11": 3, "RL-1-12": 2, "RL-2-11": 5.5, "RL-2-12": 4, "RL-2-13": 2.5, "RL-2-14": 3.5, "RL-3-09": 6.5, "RL-3-10": 2, "RL-3-11": 3, "RL-4-09": 8,
    "RL-1-13": 3.5, "RL-5-01": 12, "RL-5-02": 9, "RL-5-03": 6, "RL-5-04": 8, "RL-5-05": 7 }; // v16: Treasure Map + top-tier relics can now be offered
  // v15: relics that feed each archetype (the AI's level-up gift and event picks prefer these).
  const ARCH_RELIC = { relic: ["RL-1-11", "RL-2-02", "RL-1-02", "RL-1-03", "RL-1-13"], cd: ["RL-3-01", "RL-2-12", "RL-3-04", "RL-2-04", "RL-4-01", "RL-3-06", "RL-4-04"],
    rev: ["RL-2-10", "RL-4-08", "RL-5-05", "RL-2-09"], lux: ["RL-3-10", "RL-2-13", "RL-1-03"], lv3: ["RL-3-11", "RL-5-04", "RL-2-03"],
    fire: ["RL-2-06", "RL-4-05", "RL-3-03"], poison: ["RL-2-07", "RL-3-06", "RL-4-07"], boom: ["RL-2-08", "RL-4-02", "RL-3-08"],
    shield: ["RL-2-05", "RL-4-03", "RL-1-05", "RL-1-10"], eco: ["RL-1-12", "RL-1-03", "RL-2-01"], streak: ["RL-2-14", "RL-1-02", "RL-1-03"] };
  function aiPickRelic(offer, ai, rng) {
    let best = offer[0], bs = -99;
    const mt = aiMainType(ai);
    offer.forEach((id) => {
      let s = (RELIC_SCORE[id] || 1) + rng() * 0.8;
      if (ai && ai.arch && (ARCH_RELIC[ai.arch] || []).indexOf(id) >= 0) s += 2.5;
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
    return d.cost * (u.level === 1 ? 1 : u.level === 2 ? 2.6 : u.level === 3 ? 6 : 6 * Math.pow(2.05, u.level - 3)) * (1 + 0.5 * (u.lvBonus || 0));
  }
  // Combat value: real HP and POW scaled by the level multiplier (combat.js levelMult), front units get the front-slot POW bonus.
  // v12 combat value: HP + real DPS (POW x FR), level multiplier, and the v11 tier power curve, so the AI upgrades into higher tiers.
  const TIER_CURVE = { 1: 1, 2: 1.3, 3: 1.65, 4: 2.15, 5: 3.0, 6: 3.7, 7: 6.0 };
  function aiPower(id, level) {
    const d = DATA.byId[id];
    const lm = global.DigiCombat.unitMult(id, level || 1, 0); // v16: same table as combat (LV2 x2.2 · LV3 x4.8 · LV4 x6.0); v17 DG-101/201/202 ulv
    const tierBonus = Math.sqrt(TIER_CURVE[d.tier] || 1);
    return (d.hp / 250 + (d.pow * d.fr) / 14) * lm * tierBonus * (d.row_key === "front" ? 1.1 : 1);
  }
  function archVal(ai, id, level) { return aiPower(id, level) * (ai && ai.pick ? (ai.pick[id] ? 2.2 : 1) : ai && ai.arch && global.DigiArch.archOf(id) === ai.arch ? 1.6 : 1); }
  function aiSellValue(ai, u) {
    return sellValue(DATA.byId[u.id].cost, u.level, false, u.paid);
  }
  // Standard curve per round: floor = gold the AI tries to keep (interest breakpoint), minUnits = bodies it wants before saving,
  // maxRerolls / rollFloor = how hard it searches, upTier = tier it starts preferring, replaceGap = power gain needed to swap a unit.
  // v12 pacing: R1 buys 2 bodies, R2 fields 3-4, from R3 the AI keeps a modest interest bank while upgrading the board,
  // and replaces its weakest BOARD unit as soon as the board is full (12) (it no longer waits for board + bench = 10).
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
    if (ai && ai.pick) { const w = ai.pick[id]; return w ? (w >= 2 ? 16 : 9) : 0; } // B3 test hook: a bot that builds around one core unit (w 2) + partners (w 1); the live game never sets ai.pick
    if (!ar || ar === "myth") return 0;
    // v15: committed archetype. Enablers first, feeders always welcome, payoffs strongly once an enabler/feeder is owned.
    if (ai && ai.arch && !ai.focus) {
      if (ar !== ai.arch) return 0;
      const opened = list.filter((it) => A.archOf(it.u.id) === ar && A.roleOf(it.u.id) !== "P").length;
      if (role === "E") return 9 + (opened ? 0 : 5);
      if (role === "F") return 8;
      return opened ? 11 : 4;
    }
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
      // v15: the AI scores each event choice for its archetype and board (was a blind 45/35/20 power/engine/gold roll).
      let ci = 0, cs = -1e9;
      ev.choices.forEach((c, i) => { const s = fxScore(ai, c.fx, round) + rng() * 1.5; if (s > cs) { cs = s; ci = i; } });
      Run.applyEvent(ai, ev, ci, rng);
      aiTakeGifts(ai, rng);
    }
    const rg = Run.roundStart(ai, rng); // income, interest, relic gold, commander + unit gold (same code as the player)
    ai.earned += rg.total;
    rec.interest = rg.interest; rec.income = rg.income; rec.relic = rg.relic; rec.earned = rg.total;
    const plan = aiPlan(round);
    ai.shopLock = false;
    let shop = Run.rollShop(ai, rng).slice(); // v15: same roll as the player (Mythic Incense slots included)
    const focusShop = () => { if (ai.focus) focusSlots(ai, shop, rng); };
    focusShop();
    let rerolls = 0;
    const onMerge = (merged, lvl) => {
      const def = DATA.byId[merged.id];
      const g = Run.openGift(ai, Run.giftStage(def.tier, lvl)); // v16: AI gifts use the same tier rule and +1 boosts (Treasure Map / Treasure Hunter)
      const offer = offerRelics(g.tier, def, ai.relics || [], rng, Run.offerCount(ai));
      if (offer.length) { Run.giveRelic(ai, aiPickRelic(offer, ai, rng), rng); ai.relicPicks += 1; }
    };
    for (let guard = 0; guard < 40; guard++) {
      const list = ownedList(ai);
      const boardN = boardCount(ai.board);
      const slotsFull = list.length >= MAX_ON_BOARD + BENCH_MAX;
      // v12: from round 3, a full board (12) may swap out its weakest board unit for a clearly stronger shop unit.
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
          // v15: archetype units are protected (valued x1.6) when the AI picks what to sell, and a new archetype unit counts x1.6 too.
          const others = pool.filter((it) => it.u.id !== id), offArch = others.filter((it) => !(ai.arch && global.DigiArch.archOf(it.u.id) === ai.arch));
          const cand = (offArch.length ? offArch : others).sort((a, b) => archVal(ai, a.u.id, a.u.level) - archVal(ai, b.u.id, b.u.level))[0];
          if (!cand) return;
          const wp = archVal(ai, cand.u.id, cand.u.level);
          const np = archVal(ai, id, 1);
          if (!(np >= wp + plan.replaceGap || towardLv3)) return;
          sell = cand;
        }
        const after = ai.gold - price + (sell ? aiSellValue(ai, sell.u) : 0);
        // v15: the AI keeps collecting its archetype (up to 5 different species) even when it is saving gold or prefers higher tiers.
        const archWant = ai.pick ? !!(ai.pick[id] && (ai.pick[id] >= 2 || !own.length) && list.filter((it) => ai.pick[it.u.id]).length < 6 && after >= Math.min(plan.floor, 10)) : !!(ai.arch && global.DigiArch.archOf(id) === ai.arch && !own.length && list.filter((it) => global.DigiArch.archOf(it.u.id) === ai.arch).length < 5 && after >= Math.min(plan.floor, 10));
        const mustHave = merges || list.length < plan.minUnits || archWant;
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
      // v15: while its archetype has fewer than 3 species (rounds 2-9) the AI may roll up to 2 extra times to find them.
      const archN = ai.pick ? 9 : ai.arch ? new Set(ownedList(ai).filter((it) => global.DigiArch.archOf(it.u.id) === ai.arch).map((it) => it.u.id)).size : 9;
      const archNeed = round >= 2 && round <= 9 && archN < 3;
      const maxR = plan.maxRerolls + (archNeed ? 2 : 0), rollF = archNeed ? Math.min(plan.rollFloor, plan.floor) : plan.rollFloor;
      if (rerolls < maxR && ai.gold >= 1 && ai.gold - 1 >= rollF) {
        ai.gold -= 1; ai.spent += 1; rec.spent += 1; rec.rerolls += 1; rerolls += 1;
        shop = [];
        for (let i = 0; i < 5; i++) shop.push(Run.rollId(ai, rng, i));
        Run.rollGiftBox(ai, rng); // v16: rerolls roll the gift box too (same as the player)
        focusShop();
        continue;
      }
      break;
    }
    // v15: Crimson Ticket (events) -> the AI turns its next shop Mythic and buys one when it can pay.
    const mc = global.DigiRunData.MYTHIC_COST || 12;
    if ((ai.tickets || 0) > 0 && ai.gold >= mc) {
      Run.useTicket(ai, rng);
      const sid = (ai.shop || []).find((id) => DATA.byId[id] && DATA.byId[id].tier === 7);
      if (sid && Run.giveUnit(ai, sid, 1, mc)) { ai.gold -= mc; ai.spent += mc; rec.buys.push(sid); Run.mergeAll(ai, rng, onMerge); }
    }
    // v16: shop gift box -> the AI buys it with spare gold (tier 5/6 always when it can pay; tier 4 when 3 gold stays).
    if (ai.giftBox && ai.gold >= ai.giftBox.cost + (ai.giftBox.tier >= 5 ? 0 : 3)) {
      const c = ai.giftBox.cost, got = Run.buyGiftBox(ai, rng);
      if (got) { ai.spent += c; rec.spent += c; rec.giftBox = got.id; }
    }
    aiTakeGifts(ai, rng);
    aiArrange(ai);
    rec.endGold = ai.gold;
    rec.board = ai.board.map((u) => (u ? u.id + ":" + u.level + "" : null));
    ai.history.push(rec);
    ai.lastBoardRelics = (ai.relics || []).slice();
    return ai.board.slice(); // the real unit objects (they carry permanent growth between battles)
  }

  // v15 event scoring for the AI (gold value falls as the run goes on; LV4 only when an LV3 exists; archetype fits score extra).
  const STAGE_V = [0, 3, 5, 7, 10, 14, 20]; // v16: 6 relic tiers
  function fxScore(ai, fx, round) {
    const A = global.DigiArch;
    const own = ownedList(ai);
    let s = 0;
    (fx || []).forEach((f) => {
      if (f.gold !== undefined) s += f.gold * (round <= 3 ? 0.55 : round <= 6 ? 0.45 : 0.35);
      else if (f.relic) s += STAGE_V[f.relic] || 3;
      else if (f.relicId) { const r = DATA.relicById[f.relicId]; s += (STAGE_V[r ? r.stage : 1] || 3) + (ai.arch && (ARCH_RELIC[ai.arch] || []).indexOf(f.relicId) >= 0 ? 4 : 0); }
      else if (f.unitTier) s += [0, 3, 5, 7, 10, 14, 18][f.unitTier] * (f.level || 1) * 0.9;
      else if (f.unitId) s += A.archOf(f.unitId) === ai.arch ? 9 : 3;
      else if (f.lvUp) s += own.length ? 8 : 2;
      else if (f.lv4) s += own.some((it) => it.u.level === 3) ? 22 : own.some((it) => it.u.level === 2) ? 9 : 2;
      else if (f.teamPerm) s += f.teamPerm * 120;
      else if (f.teamHaste) s += f.teamHaste * 80 * (ai.arch === "cd" ? 1.5 : 1);
      else if (f.flag === "phoenix") s += ai.arch === "rev" ? 14 : 7;
      else if (f.retype) s += 4;
      else if (f.gamble !== undefined) s += f.gamble * fxScore(ai, f.win, round) + (1 - f.gamble) * fxScore(ai, f.lose, round);
      else if (f.mythic) s += 14;
      else if (f.rank) s += ai.arch === "lux" ? 12 : 6;
      else if (f.ticket) s += 6;
      else if (f.dupRelics) s += ai.arch === "relic" ? 16 : 9;
      else if (f.recomb) s += 8;
      else if (f.nextLossGold) s += 9;
      else s += 3;
    });
    return s;
  }
  // v15: level-up gifts queued by events / LV4 sources (st.pendingGifts) are picked by the AI here (the player picks them in the 3-card modal).
  function aiTakeGifts(ai, rng) {
    const Run = global.DigiRun;
    const q = ai.pendingGifts || [];
    ai.pendingGifts = [];
    q.forEach((g) => {
      const gt = Run.openGift(ai, g.stage);
      const offer = offerRelics(gt.tier, DATA.byId[g.id], ai.relics || [], rng, Run.offerCount(ai));
      if (offer.length) { Run.giveRelic(ai, aiPickRelic(offer, ai, rng), rng); ai.relicPicks += 1; }
    });
  }

  const LANE_SYNERGY = ["DG-107", "DG-506", "DG-603", "DG-505", "DG-110", "DG-501", "DG-209", "DG-609"]; // v18: + DG-609 (her skill now buffs her lane allies)
  const SOLO = ["DG-210", "DG-510"];
  // Picks the best 12 (MAX_ON_BOARD) of board + bench by combat value, keeps 3-4 front-role / 2-3 back-role when available, and places them:
  // front-preferring units in front, back units behind, positional units where their bonus works.
  function aiArrange(ai) {
    const all = ownedList(ai).map((it) => it.u);
    const pw = (u) => aiPower(u.id, u.level, u.relic);
    // v15: units of the committed archetype are worth more on the board (x1.45 once enabler/feeder + payoff are owned, x1.15 before).
    const A = global.DigiArch;
    const mineA = ai.arch ? all.filter((u) => A.archOf(u.id) === ai.arch) : [];
    const live = mineA.some((u) => A.roleOf(u.id) !== "P") && mineA.some((u) => A.roleOf(u.id) === "P");
    const pwSel = (u) => pw(u) * (ai.pick ? (ai.pick[u.id] ? 1.6 : 1) : ai.arch && A.archOf(u.id) === ai.arch ? (live ? 1.45 : 1.15) : 1);
    const sorted = all.slice().sort((a, b) => pwSel(b) - pwSel(a));
    const chosen = sorted.slice(0, MAX_ON_BOARD);
    // v17: role split scales with the board size n (n = 6 keeps the old 3-4 front / 2-3 back; n = 12 is 6 + 6).
    const nB = chosen.length, minFront = Math.min(6, Math.ceil(nB / 2)), maxFront = Math.min(6, Math.ceil(nB * 2 / 3)), minBack = Math.max(0, nB - maxFront), maxBack = Math.min(6, nB - minFront);
    const isFront = (u) => DATA.byId[u.id].row_key === "front";
    let fronts = chosen.filter(isFront).length;
    if (fronts < minFront) {
      sorted.filter((u) => !chosen.includes(u) && isFront(u)).forEach((u) => {
        if (fronts >= minFront) return;
        const drop = chosen.slice().reverse().find((c) => !isFront(c));
        if (drop) { chosen[chosen.indexOf(drop)] = u; fronts += 1; }
      });
    }
    fronts = chosen.filter(isFront).length;
    if (fronts > maxFront) {
      sorted.filter((u) => !chosen.includes(u) && !isFront(u)).forEach((u) => {
        if (fronts <= maxFront) return;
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
          if (row === "front" && placedFront >= maxFront) continue;
          if (row === "front" && minBack - placedBack >= left) continue;
          if (row === "back" && placedBack >= maxBack) continue;
          if (row === "back" && minFront - placedFront >= left) continue;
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

  global.DigiEco = { MERGE_LV1, MERGE_UP, fastNeed, CELLS, MAX_ON_BOARD, BENCH_MAX, INTEREST_STEP, ODDS, RELIC_UNIQUE, setData, interest, income, relicGold, roundGold, sellValue, odds, rollTier, rollId,
    ownedList, teamOwned, bagCount, addRelic, onLoss, onWin, buyCost, noteBuy, offerRelics, relicUsable, relicStageFor, RELIC_TIER_TH, place, mergeAll, wouldMerge, newAi, aiTurn, aiArrange, boardCount, shuffle, getData: () => DATA,
    aiPower, aiPickRelic, fxScore, aiTakeGifts, PLAY_ARCHS, ARCH_RELIC, aiArchFor };
})(typeof window !== "undefined" ? window : globalThis);
