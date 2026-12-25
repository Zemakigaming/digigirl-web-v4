/* Digigirl economy v7 (v6 rules + standard-curve Arena AI): pure logic (no DOM). TFT-style interest, relic gold, relic offers, merging, the 6-tier shop and the equal-gold Arena AI.
   Loaded before game.js in the browser and loaded by Node in the simulation script. */
(function (global) {
  const C = global.DigiCombat;
  const CELLS = 12;
  const MAX_ON_BOARD = 6;
  const BENCH_MAX = 4;
  const INTEREST_STEP = 10;
  const INTEREST_CAP = 5;
  const RELIC_GOLD_CAP = 3;
  // shop_odds_6_tiers from notes/v6_proposal_roster_relics.json: [last round of the band, odds for tier 1..6]
  const ODDS = [
    [2, [100, 0, 0, 0, 0, 0]], [4, [75, 25, 0, 0, 0, 0]], [6, [55, 35, 10, 0, 0, 0]], [8, [40, 35, 20, 5, 0, 0]],
    [10, [28, 30, 25, 12, 5, 0]], [12, [22, 25, 25, 16, 9, 3]], [9999, [18, 22, 24, 18, 12, 6]],
  ];
  // Team relics never stack: a second copy is never offered while the team owns one.
  const TEAM_RELIC = ["RL-1-01", "RL-1-02", "RL-1-10", "RL-2-01", "RL-2-02", "RL-2-09"];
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
  // Relic gold: RL-1-02 +1 when this round's interest hit the +5 cap, RL-2-01 +2 after a win. Summed, capped at +3, paid AFTER interest.
  function relicGold(owned, interestGot, lastWon) {
    let g = 0;
    if (owned["RL-1-02"] && interestGot >= INTEREST_CAP) g += 1;
    if (owned["RL-2-01"] && lastWon) g += 2;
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
  function sellValue(cost, level, fullRefund) {
    const copies = level === 1 ? 1 : level === 2 ? 3 : 6;
    // RL-2-02: LV2+ units refund what was really paid (cost x copies), never more.
    if (fullRefund && level >= 2) return cost * copies;
    return Math.max(1, Math.floor(cost * copies * 0.5));
  }

  // ------------------------------------------------------------ shop
  function odds(round) {
    for (const b of ODDS) if (round <= b[0]) return b[1];
    return ODDS[ODDS.length - 1][1];
  }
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
  function teamOwned(st) {
    const o = {};
    ownedList(st).forEach((it) => { if (it.u.relic) o[it.u.relic] = true; });
    return o;
  }
  function boardCount(b) { return b.filter(Boolean).length; }

  // ------------------------------------------------------------ relic offers
  // 3 distinct relics from the stage pool. Team relics the team already owns are skipped, and at least one choice must be
  // neutral (not type specific) or match the holder's damage type.
  function relicUsable(relicId, dtype) { return !C.RELIC_TYPE[relicId] || C.RELIC_TYPE[relicId] === dtype; }
  function offerRelics(stage, def, owned, rng, ignoreRelic) {
    const prefix = stage === 1 ? "RL-1-" : "RL-2-";
    let pool = DATA.relics.filter((r) => r.id.indexOf(prefix) === 0).map((r) => r.id);
    pool = pool.filter((id) => !(TEAM_RELIC.indexOf(id) >= 0 && owned[id] && id !== ignoreRelic));
    shuffle(pool, rng);
    const usable = pool.filter((id) => relicUsable(id, def.type_key));
    const first = usable[0];
    const picks = [first];
    pool.forEach((id) => { if (picks.length < 3 && picks.indexOf(id) < 0) picks.push(id); });
    shuffle(picks, rng);
    return picks;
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
  function mergeLevel(st, level, need, onMerge) {
    const groups = {};
    ownedList(st).forEach((item) => {
      if (item.u.level !== level) return;
      (groups[item.u.id] = groups[item.u.id] || []).push(item);
    });
    for (const id of Object.keys(groups)) {
      const list = groups[id];
      if (list.length < need) continue;
      const used = list.slice(0, need);
      const keep = used.find((item) => item.where === "board") || used[0];
      // the merged unit keeps the relic of the unit that stays (a LV3 unit holds one relic until its stage-2 pick replaces it)
      const merged = { id, level: level + 1, relic: level + 1 === 3 ? (keep.u.relic || "") : "" };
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
    return ownedList(st).filter((it) => it.u.id === id && it.u.level === 1).length >= 2;
  }

  // ------------------------------------------------------------ Arena AI (same economy as the player)
  // v7: one standard difficulty curve (no random thrift). Same income, TFT interest, relic gold, shop odds, costs, 1g rerolls
  // and sell refunds as the player. The AI only decides better: saves on interest breakpoints, values units by real combat
  // stats x level (so LV2/LV3 low tiers are not blindly kept over T4-T6), sells dead weight when full, rolls down late,
  // builds one damage type and keeps a 3-4 front / 2-3 back split.
  function newAi(commander, rng) {
    return { commander: commander || 1, gold: 0, earned: 0, spent: 0, refunds: 0, board: new Array(CELLS).fill(null), bench: [], round: 0, history: [],
      lastWon: false, relicPicks: 0 };
  }
  const RELIC_SCORE = { "RL-1-01": 1.5, "RL-1-02": 1.6, "RL-1-03": 3, "RL-1-04": 3, "RL-1-05": 2, "RL-1-06": 4, "RL-1-07": 4, "RL-1-08": 4, "RL-1-09": 4, "RL-1-10": 2.5,
    "RL-2-01": 1.5, "RL-2-02": 1, "RL-2-03": 3.5, "RL-2-04": 2.5, "RL-2-05": 2, "RL-2-06": 4.5, "RL-2-07": 4.5, "RL-2-08": 4.5, "RL-2-09": 3, "RL-2-10": 3.5 };
  function aiPickRelic(offer, def, rng) {
    let best = offer[0], bs = -99;
    offer.forEach((id) => {
      let s = (RELIC_SCORE[id] || 1) + rng() * 0.8;
      if (C.RELIC_TYPE[id] && C.RELIC_TYPE[id] !== def.type_key) s -= 3;
      if (s > bs) { bs = s; best = id; }
    });
    return best;
  }
  function unitScore(u) {
    const d = DATA.byId[u.id];
    return d.cost * (u.level === 1 ? 1 : u.level === 2 ? 2.6 : 6) + (u.relic ? 0.6 : 0);
  }
  // Combat value: real HP and POW scaled by the level multiplier (LV2 x1.6, LV3 x2.4), front units get the front-slot POW bonus.
  function aiPower(id, level, relic) {
    const d = DATA.byId[id];
    const lm = level >= 3 ? 2.4 : level === 2 ? 1.6 : 1;
    return (d.hp / 250 + d.pow / 12) * lm * (d.row_key === "front" ? 1.15 : 1) + (relic ? 0.4 : 0);
  }
  function aiSellValue(ai, u) {
    return sellValue(DATA.byId[u.id].cost, u.level, !!teamOwned(ai)["RL-2-02"]);
  }
  // Standard curve per round: floor = gold the AI tries to keep (interest breakpoint), minUnits = bodies it wants before saving,
  // maxRerolls / rollFloor = how hard it searches, upTier = tier it starts preferring, replaceGap = power gain needed to swap a unit.
  const AI_PLAN = {
    1: { floor: 0, minUnits: 3, maxRerolls: 0, rollFloor: 99, upTier: 1, replaceGap: 2 },
    2: { floor: 0, minUnits: 5, maxRerolls: 0, rollFloor: 99, upTier: 1, replaceGap: 2 },
    3: { floor: 10, minUnits: 4, maxRerolls: 0, rollFloor: 99, upTier: 1, replaceGap: 1.5 },
    4: { floor: 20, minUnits: 5, maxRerolls: 0, rollFloor: 99, upTier: 1, replaceGap: 1.5 },
    5: { floor: 26, minUnits: 5, maxRerolls: 1, rollFloor: 30, upTier: 2, replaceGap: 1.2 },
    6: { floor: 36, minUnits: 6, maxRerolls: 1, rollFloor: 40, upTier: 2, replaceGap: 1.2 },
    7: { floor: 40, minUnits: 6, maxRerolls: 1, rollFloor: 44, upTier: 2, replaceGap: 1 },
    8: { floor: 30, minUnits: 6, maxRerolls: 3, rollFloor: 34, upTier: 3, replaceGap: 1 },
    9: { floor: 20, minUnits: 6, maxRerolls: 5, rollFloor: 22, upTier: 3, replaceGap: 0.8 },
    10: { floor: 10, minUnits: 6, maxRerolls: 7, rollFloor: 10, upTier: 4, replaceGap: 0.8 },
    11: { floor: 0, minUnits: 6, maxRerolls: 9, rollFloor: 0, upTier: 4, replaceGap: 0.6 },
  };
  function aiPlan(round) { return AI_PLAN[Math.min(round, 11)] || AI_PLAN[1]; }
  function aiMainType(ai) {
    const c = {};
    ownedList(ai).forEach((it) => { const t = DATA.byId[it.u.id].type_key; c[t] = (c[t] || 0) + (it.u.level >= 2 ? 2 : 1); });
    let best = null, n = 0;
    Object.keys(c).forEach((t) => { if (c[t] > n) { n = c[t]; best = t; } });
    return n >= 3 ? best : null;
  }
  // One AI round: income, shopping (real costs, rerolls 1g, sells, merges, relic picks), then placement on its 12 cells.
  function aiTurn(ai, round, rng) {
    ai.round = round;
    const rec = { round, startGold: ai.gold, interest: 0, income: 0, relic: 0, earned: 0, spent: 0, refund: 0, rerolls: 0, buys: [], sells: [], board: [] };
    const rg = roundGold({ round, saved: ai.gold, commander: ai.commander, owned: teamOwned(ai), lastWon: ai.lastWon });
    ai.gold += rg.total;
    ai.earned += rg.total;
    rec.interest = rg.interest; rec.income = rg.income; rec.relic = rg.relic; rec.earned = rg.total;
    const plan = aiPlan(round);
    let shop = [];
    for (let i = 0; i < 5; i++) shop.push(rollId(round, rng));
    let rerolls = 0;
    const onMerge = (merged, lvl) => {
      const def = DATA.byId[merged.id];
      const offer = offerRelics(lvl === 2 ? 1 : 2, def, teamOwned(ai), rng, lvl === 3 ? merged.relic : "");
      merged.relic = aiPickRelic(offer, def, rng);
      ai.relicPicks += 1;
    };
    for (let guard = 0; guard < 40; guard++) {
      const list = ownedList(ai);
      const full = list.length >= MAX_ON_BOARD + BENCH_MAX;
      const mt = round >= 3 ? aiMainType(ai) : null;
      let bestI = -1, bestS = 0, bestSell = null;
      shop.forEach((id, i) => {
        if (!id) return;
        const def = DATA.byId[id];
        if (ai.gold < def.cost) return;
        const own = list.filter((it) => it.u.id === id);
        const l1 = own.filter((it) => it.u.level === 1).length;
        const l2 = own.filter((it) => it.u.level === 2).length;
        const merges = l1 >= 2;
        const towardLv3 = !merges && l2 >= 1 && l1 === 1;
        let s = aiPower(id, 1, "") * 1.5 + (l1 ? 4 * l1 : 0) + (l2 ? 4 : 0) + (merges ? 30 : 0) + (towardLv3 ? 10 : 0) + (l1 === 2 && l2 >= 1 ? 20 : 0);
        if (mt && def.type_key === mt) s += 2.5;
        if (list.length < plan.minUnits) s += 6;
        let sell = null;
        if (full && !merges) {
          // sell the weakest owned unit (by combat value) when the new unit is clearly better or completes a pair toward LV3
          const cand = list.filter((it) => it.u.id !== id).sort((a, b) => aiPower(a.u.id, a.u.level, a.u.relic) - aiPower(b.u.id, b.u.level, b.u.relic))[0];
          if (!cand) return;
          const wp = aiPower(cand.u.id, cand.u.level, cand.u.relic);
          const np = aiPower(id, 1, "");
          if (!(np >= wp + plan.replaceGap || towardLv3)) return;
          sell = cand;
        }
        const after = ai.gold - def.cost + (sell ? aiSellValue(ai, sell.u) : 0);
        const mustHave = merges || list.length < plan.minUnits;
        if (!mustHave && after < plan.floor) return;
        if (!mustHave && def.tier < plan.upTier && list.length >= 6 && !l1 && !l2 && !sell) return;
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
        ai.gold -= def.cost; ai.spent += def.cost; rec.spent += def.cost; rec.buys.push(id);
        shop[bestI] = null;
        const unit = { id, level: 1, relic: "" };
        if (ai.bench.length < BENCH_MAX) ai.bench.push(unit);
        else if (!place(unit, ai.board)) ai.bench.push(unit);
        mergeAll(ai, onMerge);
        continue;
      }
      // reroll (1 gold) while the plan allows and gold stays above the roll floor
      if (rerolls < plan.maxRerolls && ai.gold >= 1 && ai.gold - 1 >= plan.rollFloor) {
        ai.gold -= 1; ai.spent += 1; rec.spent += 1; rec.rerolls += 1; rerolls += 1;
        shop = [];
        for (let i = 0; i < 5; i++) shop.push(rollId(round, rng));
        continue;
      }
      break;
    }
    aiArrange(ai);
    rec.endGold = ai.gold;
    rec.board = ai.board.map((u) => (u ? u.id + ":" + u.level + (u.relic ? ":" + u.relic : "") : null));
    ai.history.push(rec);
    return ai.board.map((u) => (u ? { id: u.id, level: u.level, relic: u.relic || "" } : null));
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

  global.DigiEco = { CELLS, MAX_ON_BOARD, BENCH_MAX, INTEREST_STEP, INTEREST_CAP, RELIC_GOLD_CAP, ODDS, TEAM_RELIC, setData, interest, income, relicGold, roundGold, sellValue, odds, rollTier, rollId,
    ownedList, teamOwned, offerRelics, relicUsable, place, mergeAll, wouldMerge, newAi, aiTurn, aiArrange, boardCount, shuffle, getData: () => DATA };
})(typeof window !== "undefined" ? window : globalThis);
