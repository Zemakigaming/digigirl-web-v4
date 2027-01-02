/* Digigirl combat v14 (archetype hooks: DigiArch triggers, run mods, permanent per-unit growth, revive/sacrifice, Mythic skills). Was v13 (5 combo archetypes with real Burn/Poison/Mark/cast-counter/shield-total hooks, role-staggered skill CD, every unit charges from 0). Was v12 (skill CD bar support, row-adaptive skills, longer respawn CD, 4-tier relics). Was v11 (Batomon-style tier power curve, flat T3-T6 shields scaled with HP). Was v10 (back-row poison DG-305/DG-404, buffs DG-201/203/304/407). Was v9 (6 TFT-inspired gun-girl reworks: DG-401/601/303/508/306/210, status badges for UX). Was v8: 60 units (Normal 24 / Fire 12 / Poison 12 / Explosion 12), 20 Batomon-style player-bag relics, random arenas with cover and tactical spots.
   The slot decides the row: a front slot walks out and hits harder. Pure logic, no DOM, runs in Node too.
   Layout, left to right: player back row | player base | player front | field | enemy front | enemy base | enemy back row.
   Board cell of a unit: lane = slot (0..2), row = front/back, col 0/1. Grid column g = front col0 -> 0, front col1 -> 1, back col0 -> 2, back col1 -> 3.
   Positional rules read the unit's board position (slot, row, col never change in a fight, even when the unit walks or warps)
   and the LIVE state of its allies (a dead ally is not "in the lane" until it respawns). */
(function (global) {
  const FRONT_MULT = 1.45;
  const TIMEOUT = 45;
  const W = 18;
  const LANE_Z = [-2.2, 0, 2.2];
  const BACK_X = [1.4, 0.4];
  const BASE_X = 2.7;
  const FRONT_X = [5.0, 3.9];
  const FIELD_MIN = BASE_X + 0.6;
  const FIELD_MAX = W - BASE_X - 0.6;
  const MAX_UNITS = 12; // v17: 12 units on the board (6 front + 6 back cells)
  // PROPOSAL (locked 2026-12-24): each living back-row unit guards its base, -8% damage taken, max -40%.
  const GARRISON = 0.08;
  // v17 (Thongchai): NO gameplay caps (Batomon has none). The old GARRISON_CAP / DR_CAP / BASE_DR_CAP / SHIELD_CAP / FR_BUFF_CAP / POISON_CAP / FUEL_CAP / DRONE_CAP
  // are gone (table in notes/audit_v17/REPORT.md). Damage reduction sources now multiply (1 - prod(1 - dr_i)), so 100% is never reached and no cap is needed.
  // v17: with the burn cap gone, Burn decays by max(1, BURN_DECAY x stacks) per step (0.5 s): small burns behave as before (-1), big burns fall off faster, so there is an equilibrium without a cap.
  const BURN_DECAY = 0.3;
  const BURN_TICK = 0.5, BURN_POW = 0.1; // v18 B: Burn ticks every BURN_TICK s and one Burn stack adds BURN_POW x the source POW (read by the unit appendix glossary)
  const RESPAWN_MIN = 2; // v18 B: a respawn timer is never shorter than 2 s
  const POISON_INTERVAL = 1; // v18 B: Poison ticks once per second
  const MARK_DEATH_POW = 0.7, MARK_DEATH_R = 1.8; // v18 B: a Marked enemy killed by the marking side explodes: 70% of the killer's POW, radius 1.8 m
  const TIMEOUT_GAP = 0.08; // v18 B: after TIMEOUT the fight ends when the bases differ by at least 8% HP
  const MARK_EXPLOSION = 1.2; // v18 B: explosion damage from the marking side vs a Marked unit (x1.2)
  const POISON_TICK = 0.035; // v15: per-stack tick cut 0.06 -> 0.035 so permanent stacking stays balanced (poison archetype 64.9% vs random, v14 64.4%)
  const DEATH_COST = 0;
  // A front whose lane is empty still fights an adjacent-lane enemy front within 3.5 m before going to the base.
  const COVER_R = 3.5;
  // Distance (m) from a cover/tactical spot that counts as "near cover".
  const NEAR_COVER = 1.5;
  const COVER_DR = 0.25;
  // v13: every unit (battle start and every respawn) charges its skill bar from 0, so the first cast comes at its FULL skill_cd (v12: 0.5 = half).
  const FIRST_CAST = 1;
  const HASTE_CAP = Infinity; // v16 Batomon rule: no cooldown-speed cap (was 4); kept only for the export list. Effective CD floor 0.1 s, see skillHaste.
  // v17.1 base HP grows by a PERCENT per round (Thongchai 2027-01-02 04:27/04:28: flat +400 could not keep up with uncapped late damage).
  // Was: 1500 + 400 x (round - 1). Now: 800 x 1.28^(round - 1), rounded to 10. 28% matches the measured growth of a normal board's damage on the
  // base per round (sims, notes/audit_v17/REPORT.md v17.1); 800 at round 1 lets early fights break a base (~77% of fights vs 48% before).
  const BASE_START = 800;
  const BASE_GROWTH = 0.28;
  const BASE_STEP = BASE_GROWTH; // export name kept for old callers; it is a growth rate now, not a flat step
  function baseFor(round) { return Math.round(BASE_START * Math.pow(1 + BASE_GROWTH, Math.max(1, round) - 1) / 10) * 10; }
  function sideX(side, x) { return side === 0 ? x : W - x; }
  function slotPos(side, row, col, lane) {
    const xs = row === "front" ? FRONT_X : BACK_X;
    return { x: sideX(side, xs[col] || xs[0]), z: LANE_Z[lane] || 0 };
  }
  function levelMult(level) {
    // v16 (Thongchai 2027-01-01 t141u): one LV2 must beat two LV1 in stats, one LV3 must beat two LV2 (LV3 = 2 x LV2 = 4 x LV1 copies).
    if (level >= 4) return 6.0; // LV4 (events / Mythic relic) = clearly above LV3
    if (level >= 3) return 4.8; // > 2 x 2.2
    if (level === 2) return 2.2; // > 2 x 1
    return 1;
  }
  // v17 B2: unlimited-level units (Addendum 6). Effective level L = merge level + lvBonus (fractional, stored on the run unit).
  // ulvMult(L): mult(1)=1, mult(2)=2.2, mult(3)=4.8, then x2.05 per level (LV4 9.84, LV5 20.2 ...); fractional L interpolates geometrically.
  const ULV_IDS = { "DG-101": 1, "DG-201": 1, "DG-202": 1 };
  const ULV_POW_KEYS = { "DG-101": ["shield", "taunt_n"], "DG-201": ["bd_mult", "fb_mult", "bd_poison", "fb_poison"], "DG-202": ["dmg"] }; // skill numbers that double per level beyond LV3
  function ulvMult(L) {
    const m = (x) => (x >= 3 ? 4.8 * Math.pow(2.05, x - 3) : x >= 2 ? 2.2 : 1);
    const f = Math.floor(L + 1e-9), fr = L - f;
    if (fr < 1e-6) return m(f);
    if (f < 1) return 1;
    return m(f) * Math.pow(m(f + 1) / m(f), fr);
  }
  // First-life group (Addendum 3/4). Index = min(level,4) - 1. pow / hp = first-life bonus (fraction), dec = POW and max-HP loss per respawn (fraction, stacking).
  const FIRST_LIFE = {
    "DG-209": { pow: [0.4, 0.8, 1.6, 3.2], hp: [0.2, 0.4, 0.8, 1.6], dec: [0.16, 0.08, 0.04, 0.02] },
    "DG-406": { pow: [0, 0, 0, 0], hp: [0, 0, 0, 0], dec: [0.16, 0.08, 0.04, 0.02] },
    "DG-504": { pow: [0, 0, 0, 0], hp: [0, 0, 0, 0], dec: [0.16, 0.08, 0.04, 0.02], last: [3, 6, 12, 24] },
    "DG-601": { pow: [0, 0, 0, 0], hp: [0, 0, 0, 0], dec: [0.16, 0.08, 0.04, 0.02] },
  };
  // Respawn-growing group (Addendum 5): per respawn in this battle (stacking, reset next battle). fr / haste = additive, dr = damage taken x (1 - step) per respawn.
  const RESPAWN_GROW = { "DG-301": { fr: [0.12, 0.24, 0.48, 0.96] }, "DG-403": { haste: [0.06, 0.12, 0.24, 0.48] }, "DG-501": { dr: [0.06, 0.12, 0.24, 0.48] } };
  const lvI = (u) => Math.max(1, Math.min(4, u.level || 1)) - 1;
  const COMBO_609_FR = 0.1, COMBO_609_T = 3; // v18 DG-609 combo: allies FR +10% for 3 s
  const SCORCH_DUR = 4; // v18 DG-408 Scorch ('ลุกไหม้') lasts 4 s
  const OVERRIDE_WINDOW = 7, OVERRIDE_BUFF_T = 4; // v18 DG-407: window after her cast (7 s) / length of the POW buff an allied caster gets (4 s)
  const SIEGE_SWING = 0.55, SIEGE_HIT_AT = 0.4, SIEGE_REACH = 1.0; // Sledgia hammer: wind-up 0.4 s, strike, recover 0.15 s
  function unitMult(id, level, bonus) { return ULV_IDS[id] ? ulvMult((level || 1) + (bonus || 0)) : levelMult(level || 1); } // HP / POW multiplier of a unit (DG-101/201/202: no level cap)
  function L(lv, a, b, c) { return lv >= 3 ? c : lv === 2 ? b : a; }
  // v16 skill x2 (Thongchai 2027-01-01): every per-level number of an ACTIVE skill lives in units.json "skill_lv" ([{k, th, v:[LV1, LV2, LV3], u, cls}]).
  // SKV(unit, key) -> value for the unit's level (LV4 uses the LV3 value). A missing key is a data bug and throws.
  // (L() stays only for the v13 combo layer, which is outside the active skill.)
  function SKV(u, key, lv) {
    const def = u.def;
    let tab = def.__skv;
    if (!tab) {
      tab = {};
      (def.skill_lv || []).forEach((e) => { tab[e.k] = e.v; });
      Object.defineProperty(def, "__skv", { value: tab, enumerable: false, writable: true });
    }
    const v = tab[key];
    if (!v) throw new Error("SKV: skill_lv key '" + key + "' missing for " + def.id);
    if (ULV_IDS[def.id] && !lv) { // v17 B2 unlimited-level units: fractional / LV4+ levels
      const Lv = u.effLv || u.level || 1;
      const isPow = (ULV_POW_KEYS[def.id] || []).indexOf(key) >= 0;
      if (Lv >= 3) return v[Math.min(2, v.length - 1)] * (isPow ? Math.pow(2, Lv - 3) : 1);
      const f = Math.max(1, Math.floor(Lv + 1e-9)), fr = Lv - f, a = v[f - 1], b = v[Math.min(f, v.length - 1)];
      if (fr < 1e-6 || a === b) return a;
      return a > 0 && b > 0 ? a * Math.pow(b / a, fr) : a + (b - a) * fr;
    }
    return v[Math.min(lv || u.level || 1, v.length >= 4 ? 4 : 3) - 1]; // v17: an entry with 4 values has its own LV4 value (charge units: 2 x LV3)
  }
  // v16 fix: poison spreads (DG-105 / DG-604) read the SPREADER's table. poisonSrc can be another poisoner after chains,
  // so use it only when it is that unit, else any unit of that id in the battle (alive or dead), else the given default.
  function SKVid(battle, src, id, key, lv, dflt) {
    const u = src && src.def && src.def.id === id ? src : (battle.units || []).find((x) => x.def && x.def.id === id);
    return u ? SKV(u, key, lv) : dflt;
  }
  // v16 Batomon "charge" (batomon.com/mechanics/cooldown-speed): a flat ally CD cut advances the current cast progress, no cap
  // (DG-104 / DG-310 / DG-609 / DG-703). A full bar casts on the next tick; casts of one unit are spaced >= 0.1 s (CAST_GAP). Returns the cut applied.
  const CAST_GAP = 0.1;
  const CHAIN_GUARD = 16; // v17 technical recursion guard for kill-explosion chains (was 3 as a gameplay limit; 16 > units on a side, so it never binds in play)
  // v17 charge rules (Thongchai): charge is a PERCENT of the TARGET's full CD (cdPct). Only DG-703 and DG-506 (trait) give seconds (cdCut).
  // A unit that GIVES charge (def.gives_charge in units.json -> u.noCharge) cannot RECEIVE charge from any other source (Batomon Dracana / Ironcore / Steamscuttle).
  // self = true: the unit charges ITSELF (kill refunds, own trait) - not a received charge.
  function cdCut(o, cut, floor, self) {
    if (o.noCharge && !self) return 0;
    const before = o.skillCd;
    o.skillCd = Math.max(floor || 0, o.skillCd - cut);
    return Math.round((before - o.skillCd) * 10) / 10;
  }
  function cdPct(o, pct, floor, self) { // pct = fraction of the target's full skill CD (0.15 = 15%). Returns the seconds applied.
    return cdCut(o, pct * (o.cd || 1), floor, self);
  }
  // Level-line text for tooltip / codex: "LV1 / LV2 / LV3" values of one skill_lv entry.
  function skillLvFmt(e) {
    const vs = e.v.slice(0, 3); // v17: the 4th (LV4) value is not shown in the LV1/LV2/LV3 line
    const n = (r) => String(Math.round(r * 100) / 100);
    const one = (x) => (e.flag ? (x > 0 ? "\u2713" : "\u2014") : (e.perk && x === 0) ? "\u2014" : n(e.pct ? x * 100 : x));
    const tail = e.flag ? "" : e.pct ? "%" + String(e.u || "").replace(/^%/, "").replace(/^x$/, "") : (e.u || "");
    return vs.map(one).join(" / ") + tail;
  }
  function skillLvRows(def) { return (def.skill_lv || []).map((e) => ({ k: e.k, th: e.th, txt: skillLvFmt(e), cls: e.cls, pas: !!e.pas, why: e.why || "" })); }

  // ---------------------------------------------------------------- arenas
  // Coordinates are absolute (x 0..18, z lanes -2.2/0/2.2). Spot types: cover (wall), frpad (+20% FR), speedpad (+20% move speed),
  // beacon (repair node), vent (thermal hazard, +1 Burn per second).
  function sp(type, x, z, r) { return { type, x, z, r }; }
  const ARENAS = [
    { id: "bunkers", name: "แนวบังเกอร์กลางสนาม", en: "Center Bunkers",
      sum: "กำแพงกำบัง 3 จุดกลางสนามขวางทุกเลน ยืนใกล้ ≤1.5 ม. รับดาเมจ −25%",
      spots: [sp("cover", 9, -2.2, 0.8), sp("cover", 9, 0, 0.8), sp("cover", 9, 2.2, 0.8)] },
    { id: "flank", name: "ป้อมขนาบข้าง", en: "Flank Cover + Mid Boost Pad",
      sum: "ที่กำบังเลนบนและล่าง 4 จุด · แผ่นเร่ง FR +20% กลางเลนกลาง",
      spots: [sp("cover", 6.4, -2.2, 0.8), sp("cover", 11.6, -2.2, 0.8), sp("cover", 6.4, 2.2, 0.8), sp("cover", 11.6, 2.2, 0.8), sp("frpad", 9, 0, 1.6)] },
    { id: "repair", name: "ซากป้อมซ่อมฐาน", en: "Repair Node + Staggered Cover",
      sum: "ที่กำบังเหลื่อมกัน 4 จุด · จุดซ่อมกลางสนาม ฝั่งที่มีแนวหน้าในวงมากกว่าซ่อมฐานตัวเอง",
      spots: [sp("cover", 6.6, -1.6, 0.8), sp("cover", 8, 1.7, 0.8), sp("cover", 10, -1.7, 0.8), sp("cover", 11.4, 1.6, 0.8), sp("beacon", 9, 0, 2.2)] },
    { id: "vent", name: "ช่องลมเพลิง", en: "Thermal Vent + Twin Bunkers",
      sum: "บังเกอร์คู่ 2 จุด · ช่องลมร้อนกลางสนามใส่ Burn +1 ต่อวินาทีให้ทุกตัวที่ยืนในวง",
      spots: [sp("cover", 6.8, -2, 0.8), sp("cover", 11.2, 2, 0.8), sp("vent", 9, 0, 1.5)] },
    { id: "open", name: "ลานเปิดโล่ง", en: "Open Arena",
      sum: "ที่กำบังเดียวกลางสนาม · แผ่นเร่งความไว +20% เลนบนและล่าง",
      spots: [sp("cover", 9, 0, 0.8), sp("speedpad", 7, -2.2, 1.6), sp("speedpad", 11, -2.2, 1.6), sp("speedpad", 7, 2.2, 1.6), sp("speedpad", 11, 2.2, 1.6)] },
  ];
  function getArena(id) { return ARENAS.find((a) => a.id === id) || ARENAS[0]; }

  // ---------------------------------------------------------------- v8 player-bag relics (Batomon trinket style)
  // Relics belong to the player, not to a unit: opts.playerRelics / opts.enemyRelics are arrays of relic ids (repeats = stacks).
  // Unique relics count once. Stackable relics scale per copy (v17: no stack cap).
  const RELIC_UNIQUE = ["RL-1-01", "RL-1-11", "RL-2-01", "RL-2-02", "RL-2-03", "RL-2-04", "RL-2-09", "RL-2-11", "RL-2-13", "RL-3-04", "RL-3-08", "RL-3-09", "RL-3-10", "RL-3-11", "RL-4-01", "RL-4-05", "RL-4-07", "RL-4-09",
    "RL-5-01", "RL-5-02", "RL-5-03", "RL-5-04", "RL-5-05"];
  function relicCounts(list) {
    const c = {};
    (list || []).forEach((id) => { if (typeof id === "string") c[id] = (c[id] || 0) + 1; });
    Object.keys(c).forEach((id) => {
      if (RELIC_UNIQUE.indexOf(id) >= 0) c[id] = 1;
    });
    return c;
  }
  function bagN(battle, side, id) { const b = battle.bags && battle.bags[side]; return b ? (b[id] || 0) : 0; }

  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createBattle(player, enemy, opts) {
    opts = opts || {};
    const arena = opts.arena || null;
    const battle = {
      time: 0,
      drain: 0,
      finished: false,
      result: null,
      units: [],
      mines: [],
      zones: [],
      embers: [],
      fx: [],
      shots: [],
      floats: [],
      arena,
      spots: arena ? arena.spots.map((s) => ({ type: s.type, x: s.x, z: s.z, r: s.r, melted: 0 })) : [],
      rng: opts.rng || Math.random,
      laneCnt: [[0, 0, 0], [0, 0, 0]],
      bases: [
        makeBase(0, opts.playerHp, opts.playerMax, opts.playerRestora),
        makeBase(1, opts.enemyHp, opts.enemyMax, opts.enemyRestora),
      ],
      log: "",
      events: [],
      beacon: [0, 0],
    };
    battle.bags = [relicCounts(opts.playerRelics), relicCounts(opts.enemyRelics)];
    // v14 run mods (commander / events / run flags) per side. All optional; neutral when absent.
    battle.mods = [opts.playerMods || {}, opts.enemyMods || {}];
    battle.chainDepth = 0; battle.relicDepth = 0; battle.archDepth = 0; battle.medicT = [6, 6];
    // v13 combo state: team cast counter + per-side combo counters (proof that each combo fired).
    battle.team = [{ casts: 0 }, { casts: 0 }];
    battle.cmb = [{}, {}];
    battle.ampDepth = 0;
    battle.curSm = 1;
    battle.noComboSide = opts.noComboSide || null;
    battle.noCombo = !!opts.noCombo; // test hook only: disables the v13 combo hooks to measure their effect
    // RL-1-02 Boxing Glove style: permanent team POW earned on earlier victories (+3% per win per copy, max +30%).
    battle.permPow = [Math.max(0, opts.playerPermPow || 0), Math.max(0, opts.enemyPermPow || 0)]; // v17: no +30% cap
    player.forEach((entry) => spawn(battle, entry, 0));
    enemy.forEach((entry) => spawn(battle, entry, 1));
    for (let side = 0; side < 2; side++) {
      const M = battle.mods[side];
      if (M.startShield) battle.units.forEach((u) => { if (u.side === side && !u.clone) addShield(u, u.maxHp * M.startShield, 0, true); });
    }
    for (let side = 0; side < 2; side++) {
      const b = battle.bases[side];
      b.relicDR = 0.05 * bagN(battle, side, "RL-1-10"); // v17: no 3-copy cap
      b.emergency = bagN(battle, side, "RL-2-09") > 0;
      // RL-2-05 Fortress Charm: the base starts with a shield of 8% max HP per copy.
      b.shield = b.max * 0.08 * bagN(battle, side, "RL-2-05");
    }
    for (let side = 0; side < 2; side++) { const M = battle.mods[side]; if (M.baseShield) battle.bases[side].shield += battle.bases[side].max * M.baseShield; }
    applyAlphaCrown(battle);
    if (global.DigiArch) global.DigiArch.battleStart(battle, opts);
    // RL-3-04 Quickdraw Holster (unique): every unit starts the fight with its skill bar at 80% instead of 50%.
    battle.units.forEach((u) => { if (!u.clone && bagN(battle, u.side, "RL-3-04")) u.skillCd = Math.min(u.skillCd, u.cd * 0.2); });
    return battle;
  }

  // v12 relic helpers
  const LV4_HASTE = 0.2; // v14 fix: LV4 skill upgrade = skill bar charges 20% faster (on top of x6.0 HP/POW and x1.25 archetype numbers)
  function skillHaste(battle, u) {
    let h = 1 + 0.15 * bagN(battle, u.side, "RL-3-01") + (u.permHaste || 0) + (u.archHaste || 0) + ((battle.mods[u.side] || {}).haste || 0) + ((u.level || 1) >= 4 ? LV4_HASTE : 0);
    // v16 Batomon rule (batomon.com/mechanics/cooldown-speed): no speed cap; every bonus adds to cooldown speed, effective CD = base / (1 + speed) (diminishing returns, never 0).
    const own = battle.bases[u.side];
    if (bagN(battle, u.side, "RL-4-06") && own.hp < own.max * 0.5) h += 0.25;
    if (u.jamT > 0) h *= 0.5;
    if (u.id === "DG-509") h *= Math.pow(2, Math.max(1, Math.min(4, u.level || 1)) - 1); // v17 Purge Disc: CD 12 / 6 / 3 / 1.5 s (halves per level)
    if (u.id === "DG-504" && u.firstLife) h *= 1 / 0.7; // v17 first life: CD -30%
    if (u.cdSlowT > 0) h *= 0.55; // v13 Poison amplifier: poisoned enemies charge their skill bar slower
    const base = u.cd || 1, eff = Math.max(0.1, Math.round((base / Math.max(0.1, h)) * 10) / 10); // rounded to 0.1 s, floor 0.1 s
    return base / eff; // bar charge rate (skillCd counts down from the base CD)
  }
  function relicTick(battle, dt) {
    for (let side = 0; side < 2; side++) {
      // RL-3-07 Medic Drone: every 6 s the lowest-HP% living ally recovers 6% of max HP.
      if (!bagN(battle, side, "RL-3-07")) continue;
      battle.medicT[side] -= dt;
      if (battle.medicT[side] > 0) continue;
      battle.medicT[side] += 6;
      let low = null;
      battle.units.forEach((o) => { if (o.alive && o.side === side && !o.clone && o.hp < o.maxHp - 0.5 && (!low || o.hp / o.maxHp < low.hp / low.maxHp)) low = o; });
      if (low) { const g = healUnit(battle, low, low.maxHp * 0.06 * bagN(battle, side, "RL-3-07")); if (g > 0) floatText(battle, low.x, low.z, "โดรน +" + Math.round(g), "#7dffc2"); note(battle, "medic-drone"); }
    }
    battle.units.forEach((u) => {
      if (u.castFlash > 0) u.castFlash -= dt;
      if (u.jamT > 0) u.jamT -= dt;
      if (u.orbitT > 0) u.orbitT -= dt;
      if (u.overdriveT > 0) u.overdriveT -= dt;
    });
  }
  // Called once per real skill cast (echoes excluded).
  function relicOnCast(battle, u) {
    if (u.clone || u.drone || battle.relicDepth > 0) return;
    const side = u.side;
    u.castFlash = 0.35;
    battle.relicDepth = 1;
    // RL-3-08 Orbital Flare (unique): the cast marks the nearest enemy front; marked enemies take +15% damage for 4 s.
    if (bagN(battle, side, "RL-3-08")) {
      const t = nearestFront(battle, u, 1 - side, 99);
      if (t) { t.orbitT = 4; t.orbitSide = side; floatText(battle, t.x, t.z, "แฟลร์", "#ffd166"); note(battle, "orbital-flare"); }
    }
    // RL-4-03 Tempo Network: every other living ally gets a shield of 3% max HP and skill CD -0.4 s.
    if (bagN(battle, side, "RL-4-03")) {
      battle.units.forEach((o) => {
        if (!o.alive || o.side !== side || o === u || o.clone || o.pilot) return;
        addShield(o, o.maxHp * 0.03, 3);
      });
      // v17: the charge part = 6.5% of the target's full CD (old 0.4 s at the median 6.1 s CD), narrowed to the ONE ally furthest from a cast so 12 units cannot feed each other.
      const slow = battle.units.filter((o) => o.alive && o.side === side && o !== u && !o.clone && !o.pilot && !o.drone && !o.noCharge && o.skillCd < 900).sort((a, b) => b.skillCd - a.skillCd)[0];
      if (slow) cdPct(slow, 0.065, 0.05);
      note(battle, "tempo-network");
    }
    // RL-4-04 Super Overdrive: the caster gets FR +30% for 3 s and her next basic shot deals +50%.
    if (bagN(battle, side, "RL-4-04")) { u.overdriveT = 3; u.overdriveShot = true; }
    // RL-4-07 Prism Array (unique): the cast splits a prism beam to the lowest-HP enemy back-row unit (else lowest-HP front) for 70% POW.
    if (bagN(battle, side, "RL-4-07")) {
      let t = lowestBack(battle, 1 - side);
      if (!t) t = livingFront(battle, 1 - side).slice().sort((a, b) => a.hp - b.hp)[0];
      if (t) { shoot(battle, u, t, 0, "normal"); hurtUnit(battle, t, powOf(u) * 0.7, u.dtype === "poison" ? "poison" : "normal", u, true); note(battle, "prism"); }
    }
    battle.relicDepth = 0;
  }
  function relicEchoLife(battle, u) {
    // RL-4-01 Double Tap Protocol (unique): the first skill cast of each life (start and after every respawn) triggers one more time.
    if (u.lifeEchoUsed || u.clone || u.drone || !u.alive || !bagN(battle, u.side, "RL-4-01")) return;
    u.lifeEchoUsed = true;
    if (u.channel > 0) { u.lifeEchoPending = true; return; }
    floatText(battle, u.x, u.z, "ยิงซ้ำ!", "#ffd166");
    cast(battle, u); u.casts += 1; note(battle, "double-tap:" + u.id);
  }
  function relicAfterBasic(battle, u, target) {
    if (u.overdriveShot && target && !target.isBase) { u.overdriveShot = false; }
    // RL-3-03 Twin Barrel: every 4th basic shot fires a second round at another enemy front for 55% POW.
    if (!bagN(battle, u.side, "RL-3-03") || u.clone) return;
    u.twinN = (u.twinN || 0) + 1;
    if (u.twinN % 4 !== 0) return;
    const others = livingFront(battle, 1 - u.side).filter((o) => !target || o.uid !== target.uid);
    const t = others.length ? others.sort((a, b) => dist(u, a) - dist(u, b))[0] : (target && !target.isBase ? target : null);
    if (!t || !t.alive) return;
    shoot(battle, u, t, 0, u.dtype);
    hurtUnit(battle, t, powOf(u) * 0.55, u.dtype, u, true);
    if (u.dtype === "fire") applyBurnUnit(battle, t, u);
    if (u.dtype === "poison") applyPoison(t, 1, u);
    note(battle, "twin-barrel");
  }

  // RL-2-03 Alpha Crown (unique): at battle start every unit's POW is raised to the POW of the strongest ally (by current POW), for this battle.
  function applyAlphaCrown(battle) {
    for (let side = 0; side < 2; side++) {
      if (!bagN(battle, side, "RL-2-03")) continue;
      const team = battle.units.filter((u) => u.side === side && !u.clone);
      if (team.length < 2) continue;
      let top = 0;
      team.forEach((u) => { top = Math.max(top, u.pow); });
      team.forEach((u) => {
        if (u.pow < top) { u.crownPow = top; floatText(battle, u.x, u.z, "มงกุฎอัลฟ่า", "#ffd98a"); }
      });
      note(battle, "alpha-crown:" + side);
    }
  }

  function makeBase(side, hp, max, restora) {
    return { side, hp, max, burn: 0, burnT: 0.5, burnDecT: 0.5, burnSlow: false, burnCap: 0, burnSide: 1 - side, dealt: 0, restora: !!restora, healed: 0, burnDealt: 0,
      relicDR: 0, shield: 0, dome: 0, domeT: 0, emergency: false, emergencyUsed: false, healCap: Infinity, beaconHealed: 0 }; // v17: no per-fight heal cap (healCap kept as Infinity only for old readers)
  }

  function spawn(battle, entry, side) {
    const def = entry.def;
    const effL = ULV_IDS[def.id] ? entry.level + ((entry.ref && entry.ref.lvBonus) || 0) : entry.level;
    const mult = ULV_IDS[def.id] ? ulvMult(effL) : levelMult(entry.level);
    const front = entry.row === "front";
    const col = entry.col || 0;
    const pos = slotPos(side, entry.row, col, entry.slot);
    if (def.siege) pos.z = entry.slot === 0 ? -1.1 : 1.1; // v17 Sledgia walks in the channel between two lanes: never blocks or overlaps a lane unit
    const relic = ""; // v8: relics live in the player bag, never on a unit
    const u = {
      uid: def.id + "-" + side + "-" + entry.row + col + entry.slot + "-" + battle.units.length,
      def, id: def.id, side, slot: entry.slot, col, row: entry.row, level: entry.level, cell: entry.cell === undefined ? -1 : entry.cell,
      gcol: front ? col : 2 + col,
      basePow: def.pow * mult * (entry.powMult || 1),
      hpBase: def.hp * mult * (entry.hpMult || 1),
      hpBonus: 0, hpLane: 0,
      pow: 0,
      maxHp: 0,
      hp: 0, shield: 0, shieldT: 0, shield2: 0,
      fr: def.fr * (entry.frMult || 1),
      range: def.range, spd: def.spd, cd: def.cd,
      dtype: entry.typeKey || def.type_key,
      relic, relicOn: true, relicPow: 0, battleRef: battle,
      x: pos.x,
      z: pos.z,
      homeX: 0, homeZ: 0,
      alive: true, respawn: 0, deaths: 0,
      atkCd: 0.2, skillCd: def.cd * FIRST_CAST,
      burn: 0, burnT: 0.5, burnDecT: 0.5, burnPow: 0, burnSide: 1 - side, burnSlow: false, burnSrc: null, burnHold: 0,
      poison: 0, poisonT: 1, poisonLife: 0, poisonPow: 0, poisonFrom: "", poisonSrc: null, poisonFromLevel: 1, poisonHealT: 0,
      stun: 0, lock: 0, taunt: 0, tauntUid: "", silence: 0,
      immStun: 0, immLock: 0, immTaunt: 0, immSil: 0,
      frBuff: 0, frBuffT: 0, powDebuff: 0, frDebuff: 0, powDebuffT: 0,
      powBuff: 0, powBuffT: 0, frSoloT: 0, frSoloV: 0,
      kindle: 0, slow: 0, vuln: 0, vulnV: 0, mslow: 0, mslowV: 0, throttle: 0, aura: 0,
      root: 0, scorchT: 0, scorchV: 0, // v18: root (DG-410: cannot move, can still attack) / scorch (DG-408: Burn damage +scorchV, Burn stacks do not decay)
      healCut: 0, healCutT: 0, noCleanse: 0, trap: null,
      bunkerT: 0, bunkerV: 0, wallT: 0, wallV: 0, markV: 0, guard: null, stand: 0,
      relay: null, wedge: false, hack: 0, fortT: 0, fortCd: 0,
      fwT: 0, passT: 6, ventT: 1,
      firstHit: true, pierce: 0, pierceStacks: 2, infect: 0, headshot: false,
      channel: 0, packet: 0, packetUid: "", chan: "",
      hitFlash: 0, facing: side === 0 ? 1 : -1, faceVis: side === 0 ? 1 : -1, faceHold: 0, faceTx: null, walkDx: 0, walkAt: -1,
      clone: false, cloneLife: 0, pilot: false,
      noCharge: !!def.gives_charge, kataResets: [], ref: null, tempLv: !!entry.tempLv, permHaste: 0, archPow: 0, archFr: 0, archHaste: 0, archPowAbs: 0, archPowLive: 0, archFrLive: 0,
      nearCover: false, padFR: 0, padSpd: 0, inVent: false, grav: false, solo: false, mates: 0, drGuard: false, towardCover: false,
      dmgUnits: 0, dmgBase: 0, healDone: 0, casts: 0, inRangeT: 0, aliveT: 0,
      // v9 gun-girl reworks
      assaultT: 0, assaultV: 0, rail: false, railUsed: false, shotN: 0, viralT: 0, drone: false,
      // v13 combo state
      tmark: 0, tmarkSide: -1, cdSlowT: 0, sinceCast: 9, burnAmpT: 0, plagueT: 0, castAmpT: 0, bounceV: 0,
      // v17 B2 life / progression state
      effLv: effL, firstLife: false, respN: 0, hpScale: 1, respDR: 0, permPoison: 0, poCarry: 0, permBurn: 0, repMeter: 0, repBattle: 0, repCarry: 0, traitOffT: 0,
      siege: !!def.siege, swing: 0, swingHit: false, catchT: 0, poGate: 0, selfKoT: -99, revivedT: -99, hasteFireN: 0,
    };
    // References to other units/zones are non-enumerable so a battle can be serialised (JSON, test tools) without cycles.
    ["burnSrc", "poisonSrc", "wallZone", "guard", "trap", "relay", "viralBy", "ref"].forEach((k) => Object.defineProperty(u, k, { value: null, writable: true, enumerable: false, configurable: true }));
    Object.defineProperty(u, "fuelMap", { value: {}, writable: true, enumerable: false, configurable: true });
    // v8 bag relics: Training Weights HP +6%/copy, Wood Sword POW +5%/copy, permanent Boxing Glove POW.
    u.hpBonus += 0.06 * bagN(battle, side, "RL-1-05");
    u.relicPow += 0.05 * bagN(battle, side, "RL-1-06") + ((battle.permPow && battle.permPow[side]) || 0);
    // v14: persistent per-unit growth (entry.ref.perm) and run mods (commander / events).
    u.ref = entry.ref || null;
    if (u.ref && u.ref.perm) { u.relicPow += u.ref.perm.pow || 0; u.hpBonus += u.ref.perm.hp || 0; u.permHaste += u.ref.perm.haste || 0; u.archFr += u.ref.perm.fr || 0; u.permPoison = u.ref.perm.poison || 0; u.permBurn = u.ref.perm.burn || 0; u.repMeter = u.ref.perm.repeat || 0; }
    { const FL = FIRST_LIFE[def.id]; if (FL) { u.firstLife = true; u.archPow += FL.pow[lvI(u)]; u.hpBonus += FL.hp[lvI(u)]; } } // v17 first-life group: bonus until the first KO
    { const M = battle.mods[side] || {};
      u.relicPow += (M.pow || 0) + ((M.typePow || {})[def.type_key] || 0) + ((M.rowPow || {})[entry.row] || 0) + (def.tier <= 2 ? (M.lowTierPow || 0) : 0);
      u.hpBonus += (M.hp || 0) + ((M.rowHp || {})[entry.row] || 0);
      u.archFr += (M.fr || 0);
    }
    u.echoUsed = false;
    u.lifeEchoUsed = false; u.castFlash = 0; u.jamT = 0; u.orbitT = 0; u.overdriveT = 0; u.twinN = 0;
    u.bounceT = 0;
    u.pow = u.basePow * (front ? FRONT_MULT : 1);
    applyMaxHp(u, true);
    u.homeX = u.x;
    u.homeZ = u.z;
    battle.units.push(u);
    return u;
  }
  function applyMaxHp(u, fill) {
    const old = u.maxHp;
    u.maxHp = u.hpBase * (u.hpScale === undefined ? 1 : u.hpScale) * (1 + u.hpBonus + u.hpLane);
    if (fill) u.hp = u.maxHp;
    else if (u.maxHp > old) u.hp += u.maxHp - old;
    else u.hp = Math.min(u.hp, u.maxHp);
  }

  function step(battle, dt) {
    if (battle.finished) return;
    battle.time += dt;
    if (battle.baseShake) { battle.baseShake[0] = Math.max(0, battle.baseShake[0] - dt); battle.baseShake[1] = Math.max(0, battle.baseShake[1] - dt); }
    tickAuras(battle);
    tickStatus(battle, dt);
    relicTick(battle, dt);
    if (global.DigiArch) global.DigiArch.tick(battle, dt);
    tickUnits(battle, dt);
    tickFacing(battle, dt);
    tickShots(battle, dt);
    tickZones(battle, dt);
    tickFx(battle, dt);
    tickTimeout(battle, dt);
    checkEnd(battle);
  }

  // ---------------------------------------------------------------- per-step derived state
  function tickAuras(battle) {
    const us = battle.units;
    const lc = battle.laneCnt;
    lc[0][0] = lc[0][1] = lc[0][2] = lc[1][0] = lc[1][1] = lc[1][2] = 0;
    for (let i = 0; i < us.length; i++) {
      const u = us[i];
      if (u.alive && !u.clone && !u.drone) lc[u.side][u.slot] += 1;
    }
    battle.beacon[0] = battle.beacon[1] = 0;
    let beaconSpot = null;
    for (let i = 0; i < us.length; i++) {
      const u = us[i];
      u.aura = 0;
      u.drGuard = false;
      u.grav = false;
      if (!u.alive) continue;
      u.mates = u.clone ? 0 : lc[u.side][u.slot] - 1;
      u.solo = !u.clone && u.mates === 0;
      u.nearCover = false; u.padFR = 0; u.padSpd = 0; u.inVent = false;
      for (let k = 0; k < battle.spots.length; k++) {
        const s = battle.spots[k];
        const d = Math.hypot(u.x - s.x, u.z - s.z);
        if (s.type === "cover") { if (!s.melted && d <= NEAR_COVER) u.nearCover = true; }
        else if (d <= s.r) {
          if (s.type === "frpad") u.padFR = 0.2;
          else if (s.type === "speedpad") u.padSpd = 0.2;
          else if (s.type === "vent") u.inVent = true;
          else if (s.type === "beacon") { beaconSpot = s; if (u.row === "front" && !u.clone) battle.beacon[u.side] += 1; }
        }
      }
    }
    for (let i = 0; i < us.length; i++) {
      const u = us[i];
      if (!u.alive) continue;
      if (u.id === "DG-501" && !u.clone) {
        const b = behindOf(battle, u);
        if (b) b.drGuard = true;
      }
      if (u.id === "DG-301" && u.auraFire > 0) {
        livingFront(battle, 1 - u.side).forEach((o) => { if (dist(u, o) <= 2) applyBurnUnit(battle, o, u); });
      }
    }
    battle.beaconSpot = beaconSpot;
  }

  function behindOf(battle, u) {
    for (let i = 0; i < battle.units.length; i++) {
      const o = battle.units[i];
      if (o.alive && !o.clone && o.side === u.side && o.slot === u.slot && o.gcol === u.gcol + 1) return o;
    }
    return null;
  }
  // Orthogonal grid neighbours: lane +-1 in the same column, or column +-1 in the same lane.
  function adjacentAllies(battle, u) {
    const out = [];
    battle.units.forEach((o) => {
      if (!o.alive || o.clone || o.side !== u.side || o.uid === u.uid) return;
      if ((o.gcol === u.gcol && Math.abs(o.slot - u.slot) === 1) || (o.slot === u.slot && Math.abs(o.gcol - u.gcol) === 1)) out.push(o);
    });
    return out;
  }
  function laneMates(battle, u) {
    return battle.units.filter((o) => o.alive && !o.clone && o.side === u.side && o.slot === u.slot && o.uid !== u.uid);
  }

  // ---------------------------------------------------------------- status ticks
  function tickStatus(battle, dt) {
    battle.bases.forEach((base) => {
      if (base.domeT > 0) { base.domeT -= dt; if (base.domeT <= 0) base.dome = 0; }
      base.burnT -= dt;
      if (base.burnT <= 0) {
        base.burnT += BURN_TICK;
        if (base.burn > 0) {
          const dmg = base.burn * burnMult(battle, base.burnSide);
          hurtBase(battle, base, dmg, "fire", true);
          battle.bases[base.burnSide].burnDealt += dmg;
          battle.bases[base.burnSide].dealt += dmg;
        }
      }
      base.burnDecT -= dt;
      if (base.burnDecT <= 0) {
        base.burnDecT += (base.burnSlow ? 0.65 : BURN_TICK) * (1 + (base.burnSlowK || 0) / 100);
        if (base.burn > 0 && !(base.burnHold > battle.time)) base.burn = Math.max(0, base.burn - Math.max(1, base.burn * BURN_DECAY));
      }
      // RL-2-09: first time per fight the own base drops under 40% HP it recovers 6% of max (half if burning); (v17: no heal cap).
      if (base.emergency && !base.emergencyUsed && base.hp > 0 && base.hp < base.max * 0.4) {
        base.emergencyUsed = true;
        let heal = base.max * 0.06;
        if (base.burn > 0) heal *= 0.5;
        heal = Math.min(heal, base.max - base.hp);
        if (heal > 0) {
          base.hp += heal; base.healed += heal;
          floatText(battle, baseX(base), 0, "+" + Math.round(heal), "#7dffc2");
          burst(battle, baseX(base), 0, "heal");
          note(battle, "emergency-repair");
        }
      }
    });
    // Repair beacon: the side with more living fronts inside the ring repairs its own base slightly (0.4% max HP per second, max 6% per fight from this node).
    if (battle.beaconSpot) {
      const a = battle.beacon[0], b = battle.beacon[1];
      if (a !== b) {
        const base = battle.bases[a > b ? 0 : 1];
        const room = Math.min(base.max * 0.06 - base.beaconHealed, base.max - base.hp); // v17: the repair node keeps its own 6%/fight budget (node rule, not a global cap)
        const amt = Math.min(base.max * 0.004 * dt, room);
        if (amt > 0) { base.hp += amt; base.healed += amt; base.beaconHealed += amt; }
      }
    }
    battle.units.forEach((u) => {
      u.hitFlash = Math.max(0, u.hitFlash - dt);
      if (u.auraFire > 0) u.auraFire -= dt;
      if (!u.alive) {
        if (!u.clone && u.respawn > 0) {
          u.respawn -= dt;
          if (u.respawn <= 0) respawn(battle, u);
        }
        return;
      }
      u.burnT -= dt;
      if (u.burnT <= 0) {
        u.burnT += BURN_TICK;
        if (u.burn > 0) hurtUnit(battle, u, u.burn * burnMult(battle, u.burnSide) * (u.burnAmpT > 0 ? 2 : 1) * (u.scorchT > 0 ? 1 + u.scorchV : 1), "fire", null, true); // v18 DG-408 Scorch: Burn damage on a Scorched unit +scorchV
      }
      u.burnDecT -= dt;
      if (u.burnDecT <= 0) {
        u.burnDecT += (u.burnSlow ? 0.65 : BURN_TICK) * (1 + (u.burnSlowK || 0) / 100);
        if (u.burn > 0 && !(u.burnHold > battle.time) && !(u.scorchT > 0)) u.burn = Math.max(0, u.burn - Math.max(1, u.burn * BURN_DECAY)); // v18 Scorch: Burn stacks do not decay
      }
      if (u.inVent && u.alive) {
        u.ventT -= dt;
        if (u.ventT <= 0) {
          u.ventT += 1;
          // Thermal vent: +1 Burn per second while standing in it (neutral Burn, no owner, holds while inside).
          u.burn += 1; // v17: no 8-stack cap (vent burn decays 1 per 0.5 s anyway)
          if (u.burnSide === 1 - u.side || u.burn <= 1) u.burnSide = -1;
          u.burnPow = Math.max(u.burnPow, 0);
          u.burnHold = battle.time + 1.1;
        }
      } else u.ventT = 1;
      if (u.poison > 0) {
        u.poisonT -= dt;
        if (u.poisonT <= 0) {
          u.poisonT = POISON_INTERVAL;
          const pDmg = u.poison * POISON_TICK * u.poisonPow * poisonMult(battle, u.poisonSide);
          hurtUnit(battle, u, pDmg, "poison", null, true);
          const pb = battle.bases[u.poisonSide]; if (pb) { pb.poisonDealt = (pb.poisonDealt || 0) + pDmg; pb.poisonPeak = Math.max(pb.poisonPeak || 0, u.poison); } // v15 stats (poison report)
        }
        // v15: poison is permanent for the whole fight (Batomon rule, verified in play 2026-12-31). Only death/respawn or a cleanse clears it.
        // DG-309 Corrosion: shield of a unit poisoned by Venomix melts 5% of the current shield per second.
        if (u.poisonFrom === "DG-309" && (u.shield > 0 || u.shield2 > 0)) {
          const k = 1 - 0.05 * dt;
          u.shield *= k; u.shield2 *= k;
        }
      }
      if (u.trap) {
        u.trap.t -= dt;
        if (u.trap.t <= 0) { const tr = u.trap; u.trap = null; if (u.poison > 0) trapBlast(battle, u, tr); }
      }
      ["stun", "lock", "taunt", "silence", "immStun", "immLock", "immTaunt", "immSil", "shieldT", "frBuffT", "powDebuffT", "powBuffT", "frSoloT", "kindle", "bounceT", "slow", "mslow", "vuln", "healCutT", "noCleanse", "bunkerT", "wallT", "stand", "hack", "throttle", "cloneLife", "mark", "poisonHealT", "fwT", "assaultT", "viralT", "cdSlowT", "tmark", "plagueT", "burnAmpT", "castAmpT", "root", "scorchT"].forEach((k) => {
        if (u[k] > 0) u[k] -= dt;
      });
      if (u.relay && (u.relay.t -= dt) <= 0) u.relay = null;
      if (u.guard && ((u.guard.t -= dt) <= 0 || !u.guard.by.alive)) u.guard = null;
      if (u.fortT > 0) u.fortT -= dt;
      if (u.fortCd > 0) u.fortCd -= dt;
      if (u.shieldT <= 0) u.shield = 0;
      if (u.frBuffT <= 0) u.frBuff = 0;
      if (u.powBuffT <= 0) u.powBuff = 0;
      if (u.powDebuffT <= 0) { u.powDebuff = 0; u.frDebuff = 0; }
      if (u.mslow <= 0) u.mslowV = 0;
      if (u.scorchT <= 0) u.scorchV = 0;
      if (u.vuln <= 0) u.vulnV = 0;
      if (u.healCutT <= 0) u.healCut = 0;
      if (u.clone && u.cloneLife <= 0) { u.alive = false; u.hp = 0; }
    });
  }

  // ---------------------------------------------------------------- v16 facing
  // Every unit faces where it walks; when it is not walking (shooting, idle, casting, knocked back, pulled) it faces its current target.
  // Hysteresis: the wanted side must hold for FACE_HOLD seconds before the unit turns, so tiny back-and-forth steps never make it jitter.
  // faceVis eases toward facing (render squashes the sprite through 0 for a quick, readable turn). Visual only: no combat number reads facing.
  const FACE_HOLD = 0.14, FACE_DEAD_X = 0.2, FACE_WALK_MIN = 0.25, FACE_TURN = 12;
  function tickFacing(battle, dt) {
    const us = battle.units;
    for (let i = 0; i < us.length; i++) {
      const u = us[i];
      if (!u.alive) { u.faceTx = null; continue; }
      let want = 0;
      if (u.walkAt === battle.time && Math.abs(u.walkDx) >= FACE_WALK_MIN) want = u.walkDx > 0 ? 1 : -1;
      else if (u.faceTx != null && Math.abs(u.faceTx - u.x) > FACE_DEAD_X) want = u.faceTx > u.x ? 1 : -1;
      u.faceTx = null;
      if (want !== 0 && want !== u.facing) {
        u.faceHold += dt;
        if (u.faceHold >= FACE_HOLD) { u.facing = want; u.faceHold = 0; }
      } else u.faceHold = 0;
      const f = u.facing || 1, v = u.faceVis == null ? f : u.faceVis;
      u.faceVis = Math.abs(f - v) < 0.02 ? f : v + Math.sign(f - v) * Math.min(Math.abs(f - v), FACE_TURN * dt);
    }
  }

  // ---------------------------------------------------------------- unit loop
  // v16 fairness fix (same-tick resolution, Batomon style): every unit that was alive when the tick started takes its action this tick,
  // even if an earlier unit in the same pass killed it (simultaneous fire; deaths, kill triggers and targeting stay exactly as before).
  // Units act interleaved (A0 B0 A1 B1 ...) and the side that goes first is a per-tick coin flip from a per-battle seed.
  // Before: battle.units order (side 0 first) + instant death let side 0 always shoot first -> 1xLV2 vs 2xLV1 flipped by side (DG-109 10/10 vs 0/10), mirror side 0 64%.
  function tickUnits(battle, dt) {
    battle.tickN = (battle.tickN || 0) + 1;
    if (battle.orderSeed === undefined) battle.orderSeed = Math.floor(battle.rng() * 2147483647);
    let h = (battle.orderSeed ^ Math.imul(battle.tickN, 2654435761)) >>> 0; h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; h ^= h >>> 13;
    const first = h & 1, a = [], b = [], order = [];
    for (let i = 0; i < battle.units.length; i++) { const u = battle.units[i]; if (u.alive) (u.side === first ? a : b).push(u); }
    for (let i = 0; i < a.length || i < b.length; i++) { if (i < a.length) order.push(a[i]); if (i < b.length) order.push(b[i]); }
    battle.unitPass = battle.tickN;
    try { for (let i = 0; i < order.length; i++) tickUnit(battle, order[i], dt); } finally { battle.unitPass = 0; }
  }
  function tickUnit(battle, u, dt) {
    if (!u.alive && u.deadTick !== battle.tickN) return; // killed earlier in this same pass: still fires once (simultaneous)
    {
      if (u.stun > 0 || u.lock > 0) return;
      if (u.swing > 0) { siegeSwing(battle, u, dt); return; } // Sledgia: wind-up and strike (she stands still)
      if (u.channel > 0) {
        u.channel -= dt;
        channelTick(battle, u, dt);
        // RL-2-04 Echo Bell: a channelled first cast echoes once the channel has finished.
        if (u.channel <= 0 && u.lifeEchoPending && u.alive) {
          u.lifeEchoPending = false;
          floatText(battle, u.x, u.z, "ยิงซ้ำ!", "#ffd166");
          cast(battle, u); u.casts += 1; note(battle, "double-tap:" + u.id);
        }
        if (u.channel <= 0 && u.echoPending && u.alive) {
          u.echoPending = false;
          floatText(battle, u.x, u.z, "สะท้อน!", "#c9a6ff");
          cast(battle, u); u.casts += 1; note(battle, "echo:" + u.id);
        }
        return;
      }
      if (!u.pilot && !u.drone) u.skillCd -= dt * skillHaste(battle, u);
      u.sinceCast = (u.sinceCast === undefined ? 9 : u.sinceCast) + dt;
      u.atkCd -= dt;
      if (!u.pilot && !u.drone && !u.siege && u.skillCd <= 0 && u.sinceCast >= CAST_GAP - 1e-6 && u.silence <= 0 && !holdCast(battle, u)) {
        u.sinceCast = 0;
        cast(battle, u);
        u.casts += 1;
        relicOnCast(battle, u);
        if (global.DigiArch) global.DigiArch.onCast(battle, u);
        relicEchoLife(battle, u);
        doRepeats(battle, u);
        // RL-2-04 Echo Bell (unique): the first skill cast of each unit in the battle triggers one more time.
        if (!u.echoUsed && !u.clone && bagN(battle, u.side, "RL-2-04") && u.alive) {
          u.echoUsed = true;
          if (u.channel > 0) u.echoPending = true;
          else { floatText(battle, u.x, u.z, "สะท้อน!", "#c9a6ff"); cast(battle, u); u.casts += 1; note(battle, "echo:" + u.id); }
        }
        u.skillCd = u.cd;
        if (u.rechargeNow) { u.rechargeNow = false; u.skillCd = 0; } // v18 DG-504 first life: the cast killed an enemy -> skill fully recharged at once
        return;
      }
      u.aliveT += dt;
      const target = pickTarget(battle, u);
      if (!target) return;
      u.faceTx = target.x; // v16: facing - a unit that is not walking turns toward its current target
      if (u.row === "back") u.inRangeT += dt;
      const distNow = distTo(u, target);
      const rng = rangeOf(u);
      const reach = u.siege ? SIEGE_REACH : target.isBase ? (u.row === "back" ? 99 : Math.max(rng, 1.8)) : rng;
      if (u.row === "front" && distNow > reach) {
        if (u.stand > 0 || u.root > 0) return; // v18 Root: cannot move (can still attack / cast)
        moveToward(battle, u, target, dt);
        if (u.siege) return;
        const wall = blocker(battle, u);
        if (wall) {
          const stop = wall.x + (u.side === 0 ? -0.9 : 0.9);
          if (u.side === 0 ? u.x > stop : u.x < stop) { u.x = stop; note(battle, "bitguard-block"); }
        }
      }
      else if (u.siege) {
        if (u.atkCd <= 0) { u.swing = SIEGE_SWING; u.swingHit = false; u.atkCd = 1 / Math.max(0.2, fireRate(u)); floatText(battle, u.x, u.z - 0.6, "ยกค้อน", "#ffd166"); }
      }
      else if (distNow <= reach + 0.2 && u.atkCd <= 0) {
        basic(battle, u, target);
        u.atkCd = 1 / Math.max(0.2, fireRate(u));
      }
    }
  }

  // v17 repeat meter (permanent / battle meters; v18: no unit grants it any more, the mechanism stays for relics / events / tests): every cast adds the meter to a carry; each whole 100% repeats the same cast once for free.
  // Repeats are plain copies of the cast: no on-cast relics / traits, no charge, so they cannot chain (Batomon Ratacomb / Zephyrex structure).
  function doRepeats(battle, u) {
    if (u.clone || u.drone || u.pilot || u.siege) return;
    let n = 0;
    const m = (u.repMeter || 0) + (u.repBattle || 0);
    if (m > 0) { u.repCarry += m; n = Math.floor(u.repCarry + 1e-9); u.repCarry -= n; }
    for (let i = 0; i < n; i++) {
      if (!u.alive || u.channel > 0) break;
      floatText(battle, u.x, u.z, "ซ้ำฟรี!", "#ff5ad9");
      cast(battle, u);
      battle.team[u.side].repeats = (battle.team[u.side].repeats || 0) + 1;
    }
  }
  // v17 Sledgia (DG-502, siege): no target search, walks to the enemy base and smashes it with a hammer. Wind-up 0.4 s, strike at 0.4 s, recover to 0.55 s.
  function siegeSwing(battle, u, dt) {
    const before = u.swing;
    u.swing = Math.max(0, u.swing - dt);
    const t0 = SIEGE_SWING - before, t1 = SIEGE_SWING - u.swing;
    if (!u.swingHit && t1 >= SIEGE_HIT_AT - 1e-9 && t0 < SIEGE_HIT_AT + 1e-9) {
      u.swingHit = true;
      const coef = SKV(u, "hammer"); // 1.5 / 3 / 6 / 12 x POW (2x per level)
      const base = battle.bases[1 - u.side];
      const dmg = powOf(u) * coef;
      const before2 = base.hp;
      hitBase(battle, u, dmg, "normal");
      battle.baseShake = battle.baseShake || [0, 0];
      battle.baseShake[1 - u.side] = 0.45;
      battle.fx.push({ x: baseX(base), z: u.z, kind: "explosion", t: 0, life: 0.4 });
      floatText(battle, baseX(base), u.z, "ทุบ! " + Math.round(before2 - base.hp), "#ffb347");
      note(battle, "hammer:" + Math.round(dmg));
    }
  }

  // v12: a unit standing in the back row (behind its base) fires across the field, so short-range front-role guns still reach enemy fronts.
  const BACK_REACH = 17;
  function rangeOf(u) { const r = u.range + (u.relay ? 1 : 0); return u.row === "back" && !u.drone ? Math.max(r, BACK_REACH) : r; }
  function skillReach(u, extra) { return u.row === "back" ? 99 : u.range + extra; }

  function frBonus(u) {
    let b = u.frBuff;
    if (u.throttle > 0) b += u.id === "DG-205" ? SKV(u, "fr") : 0;
    b += u.padFR;
    if (u.overdriveT > 0) b += 0.3;
    if (u.frSoloT > 0) b += u.frSoloV;
    if (u.battleRef) b += 0.06 * bagN(u.battleRef, u.side, "RL-1-04");
    b += (u.archFr || 0) + (u.archFrLive || 0);
    return b; // v17: no +100% FR-buff cap
  }
  function fireRate(u) {
    let fr = u.fr * (1 + frBonus(u));
    fr *= 1 - u.frDebuff;
    if (u.slow > 0) fr *= 0.7;
    return Math.max(0.15, fr); // technical fire-rate floor
  }

  function soloBonus(u) {
    let b = 0;
    return b;
  }
  function powOf(u) {
    let base = u.crownPow ? Math.max(u.pow, u.crownPow) : u.pow;
    let p = (base + (u.archPowAbs || 0)) * (1 + (u.aura || 0) + u.powBuff + u.relicPow + (u.archPow || 0) + (u.archPowLive || 0) + soloBonus(u)) * (1 - u.powDebuff);
    // RL-1-09 Rally Flag: front units POW +6% per copy.
    if (u.row === "front" && u.battleRef) p *= 1 + 0.06 * bagN(u.battleRef, u.side, "RL-1-09");
    if (u.hack > 0) p *= 1.2;
    // v12 RL-3-05 Gunline Doctrine: if 3+ living allies share this unit's damage type, those units get POW +12%.
    if (u.battleRef && bagN(u.battleRef, u.side, "RL-3-05")) {
      let n = 0;
      u.battleRef.units.forEach((o) => { if (o.alive && o.side === u.side && !o.clone && o.dtype === u.dtype) n += 1; });
      if (n >= 3) p *= 1.12;
    }
    return p;
  }

  // Units that always have a use for their skill (self buffs, shields, summons) never hold; every other unit waits while the enemy has no front.
  const NO_HOLD = ["DG-101", "DG-103", "DG-104", "DG-409", "DG-510", "DG-603", "DG-609", "DG-105", "DG-205", "DG-206", "DG-301", "DG-304", "DG-401", "DG-402", "DG-403", "DG-107", "DG-308", "DG-501"];
  function holdCast(battle, u) {
    const foes = livingFront(battle, 1 - u.side);
    switch (u.id) {
      case "DG-203": return !leapTarget(battle, u);
      case "DG-207": return !lanceTarget(battle, u);
      case "DG-201": return !lowestBack(battle, 1 - u.side) && foes.length === 0;
      case "DG-208": return !battle.units.some((o) => !o.alive && o.side === u.side && !o.clone && !o.drone && o.respawn > 0 && battle.time - o.revivedT >= 8 && battle.time - o.selfKoT >= 1);
      case "DG-407": case "DG-409": case "DG-603": return !oppositeOf(battle, u);
      case "DG-308": return !adjacentAllies(battle, u).some((o) => !o.drone && !o.pilot);
      case "DG-108": return !nearestFront(battle, u, 1 - u.side, skillReach(u, 1.5));
      case "DG-110": return adjacentAllies(battle, u).length > 0 && !nearestFront(battle, u, 1 - u.side, u.row === "back" ? 99 : rad(u, 2.5));
      case "DG-209":
        if (u.row === "front") return u.col === 0 ? !lineTargets(battle, u, 5).length : false;
        return !nearestFront(battle, u, 1 - u.side, skillReach(u, 0.5));
      case "DG-503": case "DG-504": return !nearestFront(battle, u, 1 - u.side, skillReach(u, 0.5));
      case "DG-210": return !battle.units.some((o) => o.alive && o.side !== u.side && o.fuelMap && o.fuelMap[u.uid] > 0);
      case "DG-306": return !livingFront(battle, 1 - u.side).length;
      case "DG-401": return u.row === "front" && !livingFront(battle, 1 - u.side).length;
      case "DG-309": return u.row === "back" ? foes.length === 0 : !coneTargets(battle, u).length;
      case "DG-510": return !foes.some((o) => o.slot === u.slot);
      case "DG-602": return u.wallZone && u.wallZone.t > 0 ? true : (!coverNear(battle, u) && !nearestFront(battle, u, 1 - u.side, skillReach(u, 0.5)));
      case "DG-605": return u.row === "back" ? foes.length === 0 : !foes.some((o) => aheadOf(u, o) && Math.abs(o.x - u.x) <= 8);
      case "DG-606": return u.row === "front" ? false : u.fortT > 0;
      case "DG-506": return foes.length === 0 && laneMates(battle, u).filter((o) => o.row === "front").length === 0;
      default: break;
    }
    return NO_HOLD.indexOf(u.id) >= 0 ? false : foes.length === 0;
  }

  // v17 opposite cell (Addendum 1 / Batomon "Opposite"): the enemy in the same lane and the same cell (row + column); else the nearest living enemy in the lane; else none.
  function oppositeOf(battle, u) {
    let same = null, near = null, nd = 99;
    battle.units.forEach((o) => {
      if (!o.alive || o.clone || o.drone || o.side === u.side || o.slot !== u.slot) return;
      if (o.row === u.row && o.col === u.col && !o.pilot) same = o;
      const d = Math.abs(o.x - u.x);
      if (d < nd) { nd = d; near = o; }
    });
    return same || near;
  }
  function laneFoe(battle, u) {
    let best = null;
    let bestD = 999;
    battle.units.forEach((o) => {
      if (o.alive && o.side !== u.side && o.row === "front" && o.slot === u.slot) {
        const d = dist(u, o);
        if (d < bestD) { bestD = d; best = o; }
      }
    });
    return best;
  }
  // Coverage: an enemy front in an adjacent lane that stands near this unit still guards the open lane.
  function coverFoe(battle, u) {
    if (COVER_R <= 0) return null;
    let best = null;
    let bestD = COVER_R;
    battle.units.forEach((o) => {
      if (o.alive && o.side !== u.side && o.row === "front" && Math.abs(o.slot - u.slot) === 1) {
        const d = dist(u, o);
        if (d <= bestD) { bestD = d; best = o; }
      }
    });
    return best;
  }
  function leapTarget(battle, u) {
    return laneFoe(battle, u) || coverFoe(battle, u) || nearestFront(battle, u, 1 - u.side, 7);
  }
  function lanceTarget(battle, u) {
    const reach = SKV(u, "reach");
    let best = null;
    livingFront(battle, 1 - u.side).forEach((o) => {
      const ahead = u.side === 0 ? o.x >= u.x - 0.2 : o.x <= u.x + 0.2;
      if (ahead && Math.abs(o.x - u.x) <= reach && Math.abs(o.z - u.z) <= 1.3 && (!best || Math.abs(o.x - u.x) < Math.abs(best.x - u.x))) best = o;
    });
    return best;
  }
  function aheadOf(u, o) { return u.side === 0 ? o.x >= u.x - 0.2 : o.x <= u.x + 0.2; }
  function lineTargets(battle, u, reach) {
    return livingFront(battle, 1 - u.side).filter((o) => aheadOf(u, o) && Math.abs(o.x - u.x) <= reach && Math.abs(o.z - u.z) <= 1.2);
  }
  // Cone of Acid Spray: 4 m long, 3 m wide (|dz| <= 1.5) in front of the caster.
  function coneTargets(battle, u) {
    return livingFront(battle, 1 - u.side).filter((o) => aheadOf(u, o) && Math.abs(o.x - u.x) <= 4 && Math.abs(o.z - u.z) <= 1.5);
  }
  function baseTarget(u) {
    return { isBase: true, side: 1 - u.side, x: sideX(1 - u.side, BASE_X + 0.6), z: u.z };
  }

  // DG-101 Bitguard: while her shield holds, enemy fronts in her lane cannot walk past her.
  function blocker(battle, u) {
    if (u.row !== "front" || u.clone) return null;
    return battle.units.find((o) => o.alive && o.id === "DG-101" && !o.clone && o.side !== u.side && (o.shield > 0 || o.shield2 > 0) && Math.abs(o.z - u.z) <= 1.1 &&
      (u.side === 0 ? o.x >= u.x - 0.3 : o.x <= u.x + 0.3)) || null;
  }
  function pickTarget(battle, u) {
    if (u.siege) return baseTarget(u); // Sledgia ignores every unit (taunts, walls, hacks): she only walks to the base
    if (u.hack > 0) {
      // DG-407 hacked: attacks the nearest front of its OWN side (never itself); with no other ally it stands still.
      return nearestFront(battle, u, u.side, 99, u.uid);
    }
    // v10 DG-201: while Backdoor is active she is behind the enemy base, so a taunt cannot pull her off the enemy back row.
    if (u.taunt > 0 && !(u.id === "DG-201" && u.pierce > 0)) {
      const t = battle.units.find((o) => o.uid === u.tauntUid && o.alive);
      if (t) return t;
    }
    const wall = blocker(battle, u);
    if (wall && u.pierce <= 0) return wall;
    if (u.pierce > 0) {
      const back = lowestBack(battle, 1 - u.side);
      if (back) return back;
      u.pierce = 0;
    }
    if (u.id === "DG-201") troyaReturn(u);
    // v17.1 nearest target (Thongchai 2027-01-02 04:21): a unit that may hit both the enemy base and enemy units attacks whichever is NEAREST:
    // distance to the base's front face (a wall across every lane) vs distance to the nearest valid enemy unit (enemy FRONTS only: the back row
    // behind the base is still not a target for normal attacks). Ties go to the unit. Was: own-lane foe > adjacent-lane cover foe > base.
    // Exceptions kept: Sledgia (siege) = base only (above); taunt / wall / hack / Backdoor above.
    // v17.2 (Thongchai ruling t6u 2027-01-02 19:08 UTC+7 "พิษมันต้องทำไม่ใช่หริ?"): the poison STATUS never sticks to a base; poison units target and shoot the base by this same nearest rule.
    const near = nearestFront(battle, u, 1 - u.side, 99);
    if (u.row === "back") {
      if (!near || baseFaceDist(u) < dist(u, near)) return baseTarget(u);
      if (near && dist(u, near) <= rangeOf(u) + 0.5) return near;
      return null;
    }
    if (near && dist(u, near) <= baseFaceDist(u)) return near;
    return baseTarget(u);
  }
  // v17.1: distance from a unit to the enemy base front face (the x where baseTarget stands; the wall spans every lane, so only x counts).
  function baseFaceDist(u) { return Math.abs(u.x - sideX(1 - u.side, BASE_X + 0.6)); }

  function basic(battle, u, target) {
    let dmg = powOf(u);
    let hsExtra = [];
    if (u.id === "DG-103" && u.firstHit) {
      dmg *= SKV(u, "first_hit"); // passive first strike after (re)spawn
      u.firstHit = false;
    }
    if (u.id === "DG-102" && u.headshot && !target.isBase) {
      // v16: headshot_n targets (1 / 2 / 4): the N lowest-HP% fronts in range each take the full headshot (and the execute check).
      const marks = lowestPctFronts(battle, u, SKV(u, "hs_n"));
      if (marks.length) { target = marks[0]; hsExtra = marks.slice(1); }
      dmg *= SKV(u, "hs_mult");
      u.headshot = false;
      u.pendingHeadshot = true;
    }
    if (u.id === "DG-307") dmg *= packetMult(u, target);
    if (u.overdriveShot) { dmg *= 1.5; u.overdriveShot = false; } // RL-4-04
    // v10 DG-201: Backdoor shots into the enemy back row deal 150% POW (LV2 175%, LV3 200%).
    if (u.id === "DG-201" && u.pierce > 0 && target && !target.isBase && target.row === "back") dmg *= SKV(u, "bd_mult"); // v11 LV3 225%
    if (u.relay) { dmg *= 1 + u.relay.v; u.relay = null; }
    shoot(battle, u, target, dmg, u.dtype);
    const killed = strike(battle, u, target, dmg, u.dtype, u.dtype === "explosion" ? 2 : 0);
    relicAfterBasic(battle, u, target);
    if (global.DigiArch) global.DigiArch.afterBasic(battle, u, target);
    if (u.pendingHeadshot) {
      u.pendingHeadshot = false;
      const execPct = SKV(u, "exec_pct");
      const execute = (t) => {
        if (t.alive && t.hp / t.maxHp < execPct) {
          floatText(battle, t.x, t.z, "Execute", "#ffffff");
          note(battle, "execute");
          hurtUnit(battle, t, t.hp + t.shield + t.shield2 + 1, "normal", u, false, 1);
        }
      };
      if (!killed) execute(target);
      hsExtra.forEach((o) => { // v16 extra headshot targets: same damage, own execute check
        if (!o.alive) return;
        shoot(battle, u, o, 0, u.dtype);
        strike(battle, u, o, dmg, u.dtype, 0);
        execute(o);
      });
      if (killed && SKV(u, "hs_refund") > 0) cdPct(u, SKV(u, "hs_refund"), 0, true); // v17: % of its own full CD (old 3 s = 50% at the median CD)
    }
    if (u.throttle > 0 && target && !target.isBase) {
      livingFront(battle, 1 - u.side).forEach((o) => {
        if (o.uid !== target.uid && dist(o, target) <= 2) applyBurnUnit(battle, o, u);
      });
    }
    if (u.wedge && target && !target.isBase) {
      u.wedge = false;
      // DG-505 wedge: this hit also strikes enemy fronts within 1.8 m of the target for +60% POW (LV3 +80%).
      const extra = powOf(u) * SKV(u, "wedge");
      livingFront(battle, 1 - u.side).forEach((o) => { if (o.uid !== target.uid && dist(o, target) <= 1.8) hurtUnit(battle, o, extra, "normal", u, true); });
      burst(battle, target.x, target.z, "hit");
    }
    if (u.pierce > 0) {
      u.pierce -= 1;
      if (u.pierce <= 0 && u.id === "DG-201") troyaReturn(u);
    }
    if (u.infect > 0) u.infect -= 1;
    // v9 DG-210 Fuelpop: every basic attack that hits an enemy unit coats it with 1 Fuel stack (v17: no stack limit).
    if (u.id === "DG-210" && target && !target.isBase && target.alive) {
      const fm = target.fuelMap;
      const before = fm[u.uid] || 0;
      fm[u.uid] = before + 1; // v17: no 8-stack cap
      if (fm[u.uid] % 2 === 0) floatText(battle, target.x, target.z, "เชื้อไฟ x" + fm[u.uid], "#ffb347");
    }
  }
  function troyaReturn(u) {
    const minX = sideX(1 - u.side, FIELD_MIN + 0.8);
    const behind = u.side === 0 ? u.x > minX : u.x < minX;
    if (behind) u.x = minX;
  }

  function packetMult(u, target) {
    const tid = target.isBase ? "base" : target.uid;
    if (u.packetUid === tid) u.packet += 1; // v17: no +20% packet cap
    else { u.packetUid = tid; u.packet = 0; }
    return 1 + 0.05 * u.packet;
  }

  function strike(battle, u, target, dmg, dtype, radius) {
    if (target.isBase) {
      hitBase(battle, u, dmg, dtype);
      return false;
    }
    if (!target.alive) return false;
    if (target.row === "back" && !canHitBack(u, target)) return false;
    const before = target.alive;
    hurtUnit(battle, target, dmg, dtype, u, true);
    if (dtype === "fire" || u.kindle > 0) applyBurnUnit(battle, target, u);
    if (dtype === "poison" || u.clone) {
      let stacks = 1;
      if (u.infect > 0) stacks = 3;
      if (u.pierce > 0 && target.row === "back") stacks = u.pierceStacks;
      applyPoison(target, stacks, u);
    }
    if (dtype === "explosion" && radius > 0) splash(battle, u, target, dmg * 0.5, radius, "basic");
    if (u.id === "DG-305") bounce(battle, u, target, dmg * 0.5);
    return before && !target.alive;
  }

  function hitBase(battle, u, dmg, dtype) {
    const base = battle.bases[1 - u.side];
    // v17.2: a poison unit's shot deals its normal direct damage to the base (no fire x1.5); poison stacks are never put on a base.
    let dealt = dmg;
    if (dtype === "fire") dealt *= 1.5;
    if (u.id === "DG-401" && u.assaultT > 0) dealt *= 1 + u.assaultV; // v9 assault mode
    if (u.row === "back" && u.battleRef) dealt *= 1 + 0.12 * bagN(u.battleRef, u.side, "RL-3-02"); // RL-3-02
    if (u.battleRef && bagN(u.battleRef, u.side, "RL-4-05")) dealt *= 1.22; // RL-4-05 Basebreaker Slugs (unique)
    if (u.battleRef && bagN(u.battleRef, u.side, "RL-4-06")) { const ob = u.battleRef.bases[u.side]; if (ob.hp < ob.max * 0.5) dealt *= 1.18; }
    const done = hurtBase(battle, base, dealt, dtype, false);
    battle.bases[u.side].dealt += done;
    u.dmgBase += done;
    if (dtype === "fire" || u.kindle > 0) {
      applyBurnBase(base, u);
      if (u.id === "DG-205" && u.throttle > 0) base.burnHold = battle.time + u.throttle;
    }
    if (dtype === "explosion") {
      battle.units.forEach((o) => {
        if (o.alive && o.side === base.side && o.row === "front" && Math.abs(o.x - baseX(base)) <= 2.4) {
          hurtUnit(battle, o, dealt * 0.5, "explosion", u, true);
        }
      });
      burst(battle, baseX(base), 0, "explosion");
    }
    onBaseHit(battle, base, u);
  }

  // ---------------------------------------------------------------- damage pipeline
  // v17: DR sources MULTIPLY (total = 1 - prod(1 - dr_i), never 100%, no cap): cover (-25%), RL-1-05 near cover (-12%), DG-108 passive near cover (-10%), DG-108 bunker,
  // DG-209 spear wall (-15%), DG-501 passive (-8%), RL-2-04 solo (-10%).
  function dmgReduction(u) {
    let keep = 1; // fraction of damage that still gets through
    const add = (r) => { if (r > 0) keep *= Math.max(0, 1 - r); };
    if (u.nearCover) {
      add(COVER_DR);
      if (u.battleRef) add(0.08 * bagN(u.battleRef, u.side, "RL-1-07"));
    }
    if (u.bunkerT > 0) add(u.bunkerV);
    if (u.wallT > 0) add(u.wallV);
    if (u.drGuard) add(0.08);
    if (u.respDR > 0) add(u.respDR); // v17 DG-501: each respawn x(1 - step) damage taken (already combined)
    return 1 - keep;
  }
  // flags: 1 = raw (no damage reduction, no redirect); 2 = no redirect.
  function hurtUnit(battle, u, amount, dtype, src, show, flags) {
    if (!u.alive || amount <= 0) return;
    flags = flags || 0;
    if (src && u.mark > 0 && u.markSide === src.side && src.uid !== u.markBy) { amount *= 1 + (u.markV || 0.15); note(battle, "mark-bonus"); }
    // v13 Explosion Mark (u.tmark): explosion damage from the marking side is +20%.
    if (src && dtype === "explosion" && u.tmark > 0 && u.tmarkSide === src.side) amount *= MARK_EXPLOSION;
    // Damage taken up: strongest of Venoma amp / Mirror Lane / RL-2-07 corrosion (no stacking).
    let up = u.vulnV;
    if (up > 0) amount *= 1 + up;
    // v15 RL-2-07 Corrosive Venom: an enemy carrying >= 6 poison stacks from our side takes +8% damage per copy (max 2) from our direct hits.
    if (src && src.battleRef && u.poison >= 6 && u.poisonSide === src.side) { const nC = bagN(src.battleRef, src.side, "RL-2-07"); if (nC) amount *= 1 + 0.08 * nC; }
    // RL-1-08 Normal Lens: Normal-type attackers deal +8% damage per copy.
    if (src && src.dtype === "normal" && src.battleRef) amount *= 1 + 0.08 * bagN(src.battleRef, src.side, "RL-1-08");
    if (src && dtype === "explosion" && src.battleRef) amount *= 1 + ((src.battleRef.mods[src.side] || {}).boomPow || 0);
    // RL-2-08 High Explosive: explosion damage +10% per copy.
    if (src && dtype === "explosion" && src.battleRef) amount *= 1 + 0.10 * bagN(src.battleRef, src.side, "RL-2-08");
    // v12 RL-3-02 Backline Scope: back-row attackers deal +12% damage per copy (v17: no max).
    if (src && src.row === "back" && src.battleRef) amount *= 1 + 0.12 * bagN(src.battleRef, src.side, "RL-3-02");
    // v12 RL-3-08 Orbital Flare mark.
    if (src && u.orbitT > 0 && u.orbitSide === src.side) amount *= 1.15;
    // v12 RL-4-06 Last Magazine: own base under 50% -> team POW +18%.
    if (src && src.battleRef && bagN(src.battleRef, src.side, "RL-4-06")) { const ob = src.battleRef.bases[src.side]; if (ob.hp < ob.max * 0.5) amount *= 1.18; }
    if (src && !(flags & 1)) amount *= 1 - dmgReduction(u);
    if (src && !(flags & 3) && u.guard && u.guard.t > 0 && u.guard.by.alive) {
      const part = amount * u.guard.pct;
      amount -= part;
      hurtUnit(battle, u.guard.by, part, dtype, src, show, 2);
    }
    let left = amount;
    const hadShield = (u.shield > 0 || u.shield2 > 0);
    if (u.shield > 0) {
      const absorbed = Math.min(u.shield, left);
      u.shield -= absorbed;
      left -= absorbed;
    }
    if (left > 0 && u.shield2 > 0) {
      const absorbed = Math.min(u.shield2, left);
      u.shield2 -= absorbed;
      left -= absorbed;
    }
    if (hadShield && !(u.shield > 0 || u.shield2 > 0) && u.hp - left > 0 && global.DigiArch) global.DigiArch.onShieldBreak(battle, u);
    u.hp -= left;
    u.lastOver = u.hp < 0 ? -u.hp : 0; // v9: damage beyond the HP that was left (after shields)
    if (src) src.dmgUnits += Math.max(0, left + Math.min(0, u.hp));
    if (src) src.dmgRaw = (src.dmgRaw || 0) + left; // v17 B2: damage incl. overkill (lv_duel_all metric for self-KO units)
    u.hitFlash = 0.12;
    if (show) floatText(battle, u.x, u.z, String(Math.round(amount)), colorOf(dtype));
    // DG-603 Mirror Guard: while active, part of the damage taken from an enemy is bounced back (no re-bounce).
    if (u.bounceT > 0 && src && src.side !== u.side && !(flags & 4) && src.alive && !src.isBase) {
      hurtUnit(battle, src, amount * u.bounceV, "normal", u, true, 4);
      note(battle, "mirror-bounce");
      cmbNote(battle, u.side, "reflect");
    }
    if (u.hp <= 0) kill(battle, u, src);
    else if (u.id === "DG-601" && !u.railUsed && !u.clone && u.firstLife && !isOff(battle, u) && u.hp <= u.maxHp * 0.5) railTransform(battle, u);
  }
  // v9 DG-601 Railvalkyrie passive: first time each life HP drops to <= 50%, Railgun Mode + shield 30/38/48% max HP for 5 s.
  function railTransform(battle, u) {
    u.railUsed = true;
    u.rail = true;
    addShield(u, u.maxHp * SKV(u, "rail_shield"), 5);
    floatText(battle, u.x, u.z, "RAILGUN! โล่", "#ffd166");
    burst(battle, u.x, u.z, "hit");
    note(battle, "railgun-mode:" + u.uid);
  }
  function addShield(u, amount, dur, permanent) {
    amount *= (u.battleRef && u.battleRef.curSm) || 1; // v13 role multiplier while a skill is casting
    if (u.battleRef && u.battleRef.arch) amount *= 1 + u.battleRef.arch[u.side].res.shieldMult / 100 + ((u.battleRef.mods[u.side] || {}).shieldMult || 0);
    const add = amount; // v17: no shield cap (was 50% max HP)
    if (add <= 0) return;
    if (permanent) u.shield2 += add;
    else { u.shield += add; u.shieldT = Math.max(u.shieldT, dur); }
  }

  function garrison(battle, side) {
    let n = 0;
    battle.units.forEach((o) => { if (o.alive && !o.clone && o.side === side && o.row === "back") n += 1; });
    return n;
  }
  // Base reduction (v17, no caps): garrison (8% per living back unit) + RL-1-10 (5% per copy) + Citadel dome; the three sources multiply, so 100% is never reached.
  function baseReduction(battle, base) {
    const gm = ((battle.mods[base.side] || {}).garrisonMult) || 1;
    const g = GARRISON * gm * garrison(battle, base.side);
    let keep = 1;
    [g, base.relicDR, base.domeT > 0 ? base.dome : 0].forEach((r) => { if (r > 0) keep *= Math.max(0, 1 - r); });
    return 1 - keep;
  }
  // Returns the damage the base really took.
  function hurtBase(battle, base, amount, dtype, fromBurn) {
    if (amount <= 0) return 0; // v17.2: poison-type direct damage counts on the base (only the poison status is kept off bases)
    amount *= 1 - baseReduction(battle, base);
    if (base.shield > 0) {
      const absorbed = Math.min(base.shield, amount);
      base.shield -= absorbed;
      amount -= absorbed;
      if (absorbed > 0) floatText(battle, baseX(base), 0, "โล่ " + Math.round(absorbed), "#9be7ff");
      if (amount <= 0) return 0;
    }
    const before = base.hp;
    base.hp = Math.max(0, base.hp - amount);
    floatText(battle, baseX(base), 0, String(Math.round(amount)), fromBurn || dtype === "fire" ? "#ff9a4a" : "#ffe7b0");
    return before - base.hp;
  }
  // DG-606 Return Volley: while in fortress mode, each hit on the own base is answered (max once per 0.5 s per tower).
  function onBaseHit(battle, base, attacker) {
    battle.units.forEach((o) => {
      if (!o.alive || o.id !== "DG-606" || o.side !== base.side || o.fortT <= 0 || o.fortCd > 0) return;
      let t = attacker && attacker.alive && attacker.row === "front" && dist(o, attacker) <= o.range ? attacker : null;
      if (!t) {
        let bestD = 99;
        livingFront(battle, 1 - o.side).forEach((e) => { const d = Math.abs(e.x - baseX(base)); if (d < bestD) { bestD = d; t = e; } });
      }
      if (!t) return;
      o.fortCd = 0.5;
      shoot(battle, o, t, 0, "normal");
      hurtUnit(battle, t, powS(o) * SKV(o, "volley"), "normal", o, true);
    });
  }

  function isOff(battle, u) { return u.traitOffT > battle.time; } // DG-603 Jam Signal: trait + passive disabled
  function endFirstLife(battle, u) {
    if (!u.firstLife) return;
    const FL = FIRST_LIFE[u.id];
    u.firstLife = false;
    if (FL) { u.archPow -= FL.pow[lvI(u)]; u.hpBonus -= FL.hp[lvI(u)]; if (u.hpBonus < 0) u.hpBonus = 0; }
    floatText(battle, u.x, u.z, "หมดชีวิตแรก", "#b0b0b0");
    note(battle, "first-life-end:" + u.id);
    if (FL && FL.last && !isOff(battle, u)) { // DG-504 last stand
      areaDmg(battle, u, u.x, u.z, rad(u, 2.5), powOf(u) * FL.last[lvI(u)], "explosion", false);
      burst(battle, u.x, u.z, "explosion");
      floatText(battle, u.x, u.z, "สู้ตาย!", "#ff8a3c");
    }
  }
  function kill(battle, u, src) {
    if (!u.alive) return;
    if (u.firstLife && !u.clone && !u.drone) endFirstLife(battle, u);
    if (u.id === "DG-406" && !u.pilot && !u.clone && !isOff(battle, u)) {
      eject(battle, u);
      return;
    }
    const archFlags = { poisoned: u.poison > 0, burning: u.burn > 0, marked: u.tmark > 0 && src && src.side === u.tmarkSide };
    if (battle.unitPass) u.deadTick = battle.unitPass; // v16 fairness: it still takes its own action this tick if it has not acted yet
    u.alive = false;
    u.hp = 0;
    // v12 RL-3-06 Hunter's Fuse: the killer's skill CD drops 2 s.
    if (src && src.side !== u.side && src.battleRef === battle && bagN(battle, src.side, "RL-3-06") && src.alive) { cdPct(src, 0.33, 0, true); floatText(battle, src.x, src.z, "ชาร์จ +33%", "#9be7ff"); } // v17: 2 s -> 33% of its own full CD
    // v12 RL-4-02 Chain Detonation: a dying enemy unit explodes for 90% of the killer's POW, radius 2.2 (units only, depth-limited).
    if (src && src.side !== u.side && !u.clone && bagN(battle, src.side, "RL-4-02") && battle.chainDepth < CHAIN_GUARD) {
      battle.chainDepth += 1;
      const amt = powOf(src) * 0.9;
      battle.units.forEach((o) => { if (o.alive && o.side === u.side && o.row === "front" && dist(o, u) <= 2.2) hurtUnit(battle, o, amt, "explosion", src, true); });
      burst(battle, u.x, u.z, "explosion");
      note(battle, "chain-detonation");
      battle.chainDepth -= 1;
    }
    { const ks = src && src.side !== u.side ? src : null; const KM = ks && battle.mods[ks.side] ? battle.mods[ks.side].killHaste : 0; if (KM && ks.alive) cdPct(ks, KM, 0, true); } // v17: killHaste is now a fraction of the killer's full CD (hook unused by current events)
    floatText(battle, u.x, u.z, "ตาย", "#ff6b7d");
    burst(battle, u.x, u.z, "death");
    // v13 Explosion: a marked enemy killed by the marking side explodes (70% of the killer's POW, radius 1.8, depth-limited).
    if (u.tmark > 0 && src && src.side !== u.side && src.side === u.tmarkSide && battle.chainDepth < CHAIN_GUARD) {
      battle.chainDepth += 1;
      u.tmark = 0;
      areaDmg(battle, src, u.x, u.z, rad(src, MARK_DEATH_R), powOf(src) * MARK_DEATH_POW, "explosion", false);
      burst(battle, u.x, u.z, "explosion");
      cmbNote(battle, src.side, "deathBoom");
      battle.chainDepth -= 1;
    }
    // v13 Poison amplifier: a plague-marked poisoned enemy passes half its stacks to every enemy front within 3.5 m when it dies.
    if (u.poison > 0 && u.plagueT > 0 && u.poisonFrom !== "DG-105" && u.poisonFrom !== "DG-604") deathSpread(battle, u);
    if (u.poison > 0 && u.poisonFrom === "DG-105") spreadPoison(battle, u);
    // v17 B2: DG-604's spread passive is replaced by the charge trait (chargeOnPoison)
    if (u.trap) { const tr = u.trap; u.trap = null; if (u.poison > 0) trapBlast(battle, u, tr); }
    u.channel = 0;
    if (u.drone) u.clone = true;
    if (u.clone) return;
    u.deaths += 1;
    if (u.deaths === 1 && bagN(battle, u.side, "RL-4-08")) u.quickRespawn = true;
    if (DEATH_COST > 0) {
      const cost = u.maxHp * DEATH_COST;
      hurtBase(battle, battle.bases[u.side], cost, "normal", false);
      battle.bases[1 - u.side].dealt += cost;
    }
    // v12 Respawn CD (CD เกิด, NOT the skill CD): base respawn_cd + respawn_step per earlier death, from units.json.
    // Default 6 + 4.5 per earlier death (v11: 4 + 3); DG-301 7.5 + 2.2 (v11: 5 + 1.5). DG-206 -1 s (team, no stack); RL-2-10 -0.6 s per copy; min 3 s.
    const rBase = typeof u.def.respawn_cd === "number" ? u.def.respawn_cd : (u.id === "DG-301" ? 7.5 : 6);
    const rStep = typeof u.def.respawn_step === "number" ? u.def.respawn_step : (u.id === "DG-301" ? 2.2 : 4.5);
    let cd = rBase + rStep * (u.deaths - 1);
    if (u.quickRespawn) { cd *= 0.6; u.quickRespawn = false; }
    if (battle.bases[u.side].restora) cd -= 1;
    cd -= 0.6 * bagN(battle, u.side, "RL-2-10");
    { const M = battle.mods[u.side] || {}; if (M.respawnMult) cd *= M.respawnMult; if (M.firstDeath && u.deaths === 1) cd *= M.firstDeath; }
    u.respawn = Math.max(RESPAWN_MIN, cd);
    note(battle, "death:" + u.id + ":" + u.respawn);
    if (u.id === "DG-203" && !isOff(battle, u)) nova(battle, u, powOf(u) * SKV(u, "dn_mult"), rad(u, SKV(u, "dn_r")), "explosion"); // v10 passive death blast
    // v9 DG-508 Virusshot: a marked enemy that dies while the Viral Mark lasts releases an allied Virus Drone.
    if (u.viralT > 0 && u.viralBy) spawnDrone(battle, u);
    if (global.DigiArch) global.DigiArch.onDeath(battle, u, src, archFlags);
  }
  // v14: instant revive (Patcha / Mythic Phoenessa): the unit returns now with pct% HP; its respawn count is NOT reset.
  function reviveNow(battle, u, pct) {
    if (u.alive || u.clone || u.drone) return false;
    u.respawn = 0;
    respawn(battle, u);
    u.hp = Math.max(1, u.maxHp * pct / 100);
    floatText(battle, u.x, u.z, "ชุบ", "#c9a6ff");
    return true;
  }

  function spawnDrone(battle, dead) {
    const by = dead.viralBy;
    dead.viralT = 0;
    const side = by.side;
    const live = battle.units.filter((o) => o.drone && o.alive && o.side === side).length;
    const d = spawn(battle, { def: by.def, level: by.level, row: "front", slot: dead.slot, col: 0 }, side);
    d.drone = true;
    d.id = "DRONE";
    d.maxHp = Math.max(1, by.maxHp * SKV(by, "drone_hp"));
    d.hp = d.maxHp;
    d.pow = by.basePow * SKV(by, "drone_pow");
    d.basePow = d.pow;
    d.dtype = "normal";
    d.range = 3.2;
    d.spd = 2.6;
    d.fr = 1;
    d.skillCd = 999;
    d.x = clamp(dead.x, FIELD_MIN, FIELD_MAX);
    d.z = dead.z;
    d.homeX = d.x; d.homeZ = d.z;
    d.relicPow = 0;
    floatText(battle, d.x, d.z, "DRONE!", "#b8ff7a");
    burst(battle, d.x, d.z, "poison");
    note(battle, "drone-spawn:" + side);
  }

  function eject(battle, u) {
    u.pilot = true;
    u.alive = true;
    const hp = SKV(u, "pilot_hp");
    u.maxHp = hp;
    u.hp = hp;
    u.pow = u.basePow * (u.row === "front" ? FRONT_MULT : 1) * SKV(u, "pilot_pow");
    u.shield = 0; u.shield2 = 0;
    u.skillCd = 999;
    u.channel = 0;
    floatText(battle, u.x, u.z, "ดีดตัว", "#ffe08a");
    note(battle, "eject");
  }


  function respawn(battle, u) {
    u.alive = true;
    u.pilot = false;
    { // v17 first-life decay (Addendum 4): every respawn multiplies POW and max HP by (1 - d) again, reset next battle
      const FL = FIRST_LIFE[u.id];
      u.respN = u.deaths || 0;
      const f = FL ? Math.pow(1 - FL.dec[lvI(u)], u.respN) : 1;
      u.hpScale = f;
      u.pow = u.basePow * (u.row === "front" ? FRONT_MULT : 1) * f;
      if (u.deaths > 0 && !u.clone) u.revivedT = battle.time;
    }
    applyMaxHp(u, true);
    u.burn = 0;
    u.poison = 0;
    u.trap = null;
    u.stun = 0;
    u.lock = 0;
    u.hack = 0;
    u.silence = 0;
    u.guard = null;
    u.relay = null;
    u.firstHit = true;
    u.pierce = 0;
    u.skillCd = u.cd * FIRST_CAST;
    u.tmark = 0; u.cdSlowT = 0; u.burnAmpT = 0; u.plagueT = 0; u.castAmpT = 0; u.root = 0; u.scorchT = 0; u.scorchV = 0;
    u.x = u.homeX;
    u.z = u.homeZ;
    u.facing = u.faceVis = u.side === 0 ? 1 : -1; u.faceHold = 0; u.faceTx = null; // v16: a respawned unit faces the enemy side again
    u.shield = 0;
    floatText(battle, u.x, u.z, "เกิดใหม่", "#9ad8ff");
    if (bagN(battle, u.side, "RL-2-10")) addShield(u, u.maxHp * 0.06 * bagN(battle, u.side, "RL-2-10"), 3);
    u.echoUsed = false;
    u.lifeEchoUsed = false;
    u.rail = false; u.railUsed = false; u.assaultT = 0; u.viralT = 0; u.fuelMap = {};
    { // v17 respawn-growing group (Addendum 5)
      const RG = RESPAWN_GROW[u.id];
      if (RG && !u.clone && !isOff(battle, u)) {
        const i = lvI(u);
        if (RG.fr) { u.archFr += RG.fr[i]; floatText(battle, u.x, u.z, "FR +" + Math.round(RG.fr[i] * 100) + "%", "#ffb347"); }
        if (RG.haste) { u.archHaste += RG.haste[i]; floatText(battle, u.x, u.z, "CD +" + Math.round(RG.haste[i] * 100) + "%", "#7ee7ff"); }
        if (RG.dr) { u.respDR = 1 - (1 - u.respDR) * (1 - RG.dr[i]); floatText(battle, u.x, u.z, "รับดาเมจ -" + Math.round(RG.dr[i] * 100) + "%", "#8ecbff"); }
      }
    }
    if (u.id === "DG-301" && !isOff(battle, u)) {
      nova(battle, u, powOf(u) * 0.7, 2.5, "fire");
      u.auraFire = SKV(u, "aura_t"); // LV3 only (0 before)
    }
    { const M = battle.mods[u.side] || {}; if (M.respawnShield) addShield(u, u.maxHp * M.respawnShield, 0, true); }
    if (global.DigiArch) global.DigiArch.onRespawn(battle, u);
  }

  // ---------------------------------------------------------------- skills
  function rad(u, r) {
    const b = u.battleRef;
    if (!b) return r;
    const k = ((b.arch && b.arch[u.side] ? b.arch[u.side].res.boomR : 0) / 100) + ((b.mods[u.side] || {}).boomR || 0);
    return r * (1 + k) + 0.4 * bagN(b, u.side, "RL-2-08");
  }
  function coverNear(battle, u) {
    for (let k = 0; k < battle.spots.length; k++) {
      const s = battle.spots[k];
      if (s.type === "cover" && !s.melted && Math.hypot(u.x - s.x, u.z - s.z) <= NEAR_COVER) return s;
    }
    return null;
  }
  function highestHpFront(battle, u, maxD) {
    let best = null;
    livingFront(battle, 1 - u.side).forEach((o) => {
      if ((maxD === undefined || dist(u, o) <= maxD) && (!best || o.hp > best.hp)) best = o;
    });
    return best;
  }
  function laneWithMostFoes(battle, u) {
    const n = [0, 0, 0];
    livingFront(battle, 1 - u.side).forEach((o) => { n[o.slot] += 1; });
    let best = 0;
    for (let i = 1; i < 3; i++) if (n[i] > n[best]) best = i;
    return n[best] > 0 ? best : -1;
  }
  function lineDmg(battle, u, o, amount, dtype) {
    hurtUnit(battle, o, amount, dtype, u, true);
    if (dtype === "fire") applyBurnUnit(battle, o, u);
  }
  function areaDmg(battle, u, cx, cz, r, amount, dtype, burn) {
    let n = 0;
    if (dtype === "explosion" && global.DigiArch && !u.clone) global.DigiArch.onBoom(battle, u);
    livingFront(battle, 1 - u.side).forEach((o) => {
      if (Math.hypot(o.x - cx, o.z - cz) <= r) {
        hurtUnit(battle, o, amount, dtype, u, true);
        if (burn && o.alive) applyBurnUnit(battle, o, u);
        n += 1;
      }
    });
    return n;
  }
  // v16 DG-203: stun_n targets (1 / 2 / 4): the hit target plus the nearest enemy fronts inside the splash radius, stun_t seconds each.
  function stunGroup(battle, u, t) {
    const grp = [t].concat(nearestFoes(battle, u, t, SKV(u, "splash_r"), SKV(u, "stun_n") - 1, t.uid));
    grp.forEach((o) => { if (o.alive) setControl(o, "stun", "immStun", SKV(u, "stun_t")); });
  }
  function setControl(o, key, immKey, dur) {
    if (o[immKey] > 0 || !o.alive) return false;
    o[key] = dur;
    o[immKey] = dur + 2;
    return true;
  }

  // v13: cast = the unit's own skill (castBase, damage scaled by its role multiplier) + its combo hook (comboCast).
  function cast(battle, u) {
    const prev = battle.curSm;
    battle.curSm = (u.clone || u.drone || u.pilot) ? 1 : smOf(u);
    castBase(battle, u);
    battle.curSm = 1;
    comboCast(battle, u);
    battle.curSm = prev;
  }
  function castBase(battle, u) {
    const lv = u.level;
    const p = powS(u);
    battle.log = u.def.th;
    note(battle, "cast:" + u.id);
    if (u.id.indexOf("DG-7") === 0 && global.DigiArch) { global.DigiArch.mythicCast(battle, u); return; }
    const foes = livingFront(battle, 1 - u.side);
    if (u.id === "DG-101") {
      addShield(u, SKV(u, "shield"), 4);
      // v12 back-row Firewall: from behind the base she fires a taunt flare at the enemy front with the highest POW (taunt cannot drag her out).
      if (u.row === "back") {
        // v16: taunt_n flares (1 / 2 / 4) at the highest-POW enemy fronts
        foes.slice().sort((a, b) => powOf(b) - powOf(a)).slice(0, SKV(u, "taunt_n")).forEach((top) => {
          if (top.immTaunt <= 0) { top.taunt = SKV(u, "taunt_dur"); top.tauntUid = u.uid; top.immTaunt = top.taunt + 2; shoot(battle, u, top, 0, "normal"); floatText(battle, top.x, top.z, "ยั่วยุ", "#ffd166"); }
        });
      }
      battle.units.forEach((o) => {
        if (u.row !== "back" && o.alive && o.side !== u.side && o.row === "front" && dist(u, o) <= SKV(u, "taunt_r") && o.immTaunt <= 0) {
          o.taunt = SKV(u, "taunt_dur");
          o.tauntUid = u.uid;
          o.immTaunt = o.taunt + 2;
        }
      });
    } else if (u.id === "DG-102") {
      u.headshot = true;
    } else if (u.id === "DG-103") {
      // v12 back-row Flare: instead of dashing, she lobs a flare shell that lays the burning trail on the densest enemy front.
      if (u.row === "back") {
        const t = densestFront(battle, u, 2, 99) || foes[0];
        if (t) { shoot(battle, u, t, 0, "fire"); battle.mines.push({ trail: true, side: u.side, x: t.x, z: t.z, t: SKV(u, "trail_t"), pow: p, owner: u }); hurtUnit(battle, t, p * 0.8, "fire", u, true); applyBurnUnit(battle, t, u); }
        return;
      }
      u.x += (u.side === 0 ? 1 : -1) * SKV(u, "dash");
      u.x = clamp(u.x, FIELD_MIN, FIELD_MAX);
      battle.mines.push({ trail: true, side: u.side, x: u.x, z: u.z, t: SKV(u, "trail_t"), pow: p, owner: u });
    } else if (u.id === "DG-104") {
      // v8 Normal: Tempo Charge - adjacent allies (grid neighbours) get their skill cooldown cut; alone she speeds up her own attacks.
      const adj = adjacentAllies(battle, u).filter((o) => !o.pilot);
      const cut = SKV(u, "cd_cut");
      if (adj.length) {
        adj.forEach((o) => {
          const got = cdPct(o, cut);
          if (got > 0) floatText(battle, o.x, o.z, "ชาร์จ +" + Math.round(cut * 100) + "%", "#9be7ff");
          shoot(battle, u, o, 0, "normal");
        });
        note(battle, "tempo-charge");
      } else {
        u.frSoloT = 4;
        u.frSoloV = SKV(u, "solo_fr");
        floatText(battle, u.x, u.z, "FR +" + Math.round(u.frSoloV * 100) + "%", "#9be7ff");
      }
    } else if (u.id === "DG-105") {
      u.infect = SKV(u, "infect_n");
    } else if (u.id === "DG-106") {
      // v17 Pop Shell (Stingarde-like): one heavy shell 800/1600/3200/6400% POW r2 at the nearest front, then she is knocked out (self-KO enabler).
      const t = nearestFront(battle, u, 1 - u.side, 99);
      if (t) {
        shoot(battle, u, t, 0, "explosion");
        areaDmg(battle, u, t.x, t.z, rad(u, 2), p * SKV(u, "shell_mult"), "explosion", false);
        burst(battle, t.x, t.z, "explosion");
        floatText(battle, u.x, u.z, "พลีชีพ!", "#ff8a3c");
        u.selfKoT = battle.time;
        kill(battle, u, null);
      }
    } else if (u.id === "DG-201") {
      if (lowestBack(battle, 1 - u.side)) {
        u.x = sideX(1 - u.side, (BACK_X[0] + BACK_X[1]) / 2);
        u.pierce = SKV(u, "bd_n");
        u.pierceStacks = SKV(u, "bd_poison"); // v11 DG-201 LV3 poison 6
      } else {
        // v6: no enemy back row -> Backdoor stabs the enemy front with the highest HP for 180/210/250% POW + poison 3.
        const t = highestHpFront(battle, u);
        if (t) {
          hurtUnit(battle, t, p * SKV(u, "fb_mult"), "normal", u, true); // v10 DG-201 fallback 220/265/320%
          applyPoison(t, SKV(u, "fb_poison"), u);
          burst(battle, t.x, t.z, "hit");
          note(battle, "backdoor-front");
        }
      }
    } else if (u.id === "DG-202") {
      // v18 Quick Patch: EVERY enemy back-row unit takes dmg% POW + poison stacks; no enemy back row -> the nearest front enemy takes the same instead.
      const backs = enemyBacks(battle, u);
      const hits = backs.length ? backs : [nearestFront(battle, u, 1 - u.side, 99)].filter(Boolean);
      hits.forEach((t) => {
        shoot(battle, u, t, 0, "poison");
        hurtUnit(battle, t, p * SKV(u, "dmg"), "poison", u, true);
        if (t.alive) applyPoison(t, SKV(u, "poison"), u);
      });
      if (hits.length) note(battle, backs.length ? "patch-backs:" + hits.length : "patch-front");
    } else if (u.id === "DG-203") {
      const t = leapTarget(battle, u) || (u.row === "back" ? nearestFront(battle, u, 1 - u.side, 99) : null);
      if (t && u.row === "back") {
        // v12 back-row Crashy: lobs the slam shell across the field instead of leaping out of the base.
        shoot(battle, u, t, 0, "explosion");
        hurtUnit(battle, t, p * SKV(u, "dmg"), "explosion", u, true);
        splash(battle, u, t, p * 0.7, SKV(u, "splash_r"), "skill");
        stunGroup(battle, u, t);
        burst(battle, t.x, t.z, "explosion");
      } else if (t) {
        u.x = clamp(t.x + (u.side === 0 ? -0.7 : 0.7), Math.min(FIELD_MIN, u.x), Math.max(FIELD_MAX, u.x));
        u.z = t.z;
        note(battle, "leap");
        hurtUnit(battle, t, p * SKV(u, "dmg"), "explosion", u, true); // v10 DG-203
        splash(battle, u, t, p * 0.7, SKV(u, "splash_r"), "skill");
        stunGroup(battle, u, t);
        burst(battle, t.x, t.z, "explosion");
      }
    } else if (u.id === "DG-204") {
      const base = battle.bases[1 - u.side];
      const unitMult = SKV(u, "unit_mult");
      const baseMult = SKV(u, "base_mult");
      const done = hurtBase(battle, base, p * baseMult, "explosion", false);
      battle.bases[u.side].dealt += done;
      u.dmgBase += done;
      onBaseHit(battle, base, u);
      foes.forEach((o) => {
        if (Math.abs(o.x - baseX(base)) <= rad(u, 3)) {
          hurtUnit(battle, o, p * unitMult, "explosion", u, true);
          splash(battle, u, o, p * unitMult * 0.5, 3, "skill");
        }
      });
      burst(battle, baseX(base), 0, "explosion");
    } else if (u.id === "DG-205") {
      u.throttle = SKV(u, "dur");
    } else if (u.id === "DG-206") {
      let best = null;
      battle.units.forEach((o) => {
        if (o.alive && o.side === u.side && o.row === "front" && !o.clone && (!best || o.hp / o.maxHp < best.hp / best.maxHp)) best = o;
      });
      if (best) {
        let heal = SKV(u, "heal");
        const ransoma = battle.units.some((o) => o.alive && o.side !== u.side && o.id === "DG-404");
        if (ransoma && best.poison >= 5) heal *= 0.5;
        const gain = healUnit(battle, best, heal, u);
        u.healDone += gain;
        if (SKV(u, "cleanse") > 0) cleanse(battle, best);
        floatText(battle, best.x, best.z, "+" + Math.round(gain), "#7dffc2");
      }
    } else if (u.id === "DG-208") {
      // v17 Reboot Wave (Shikitsune-like): every knocked-out ally returns now with hp_pct% HP and gains CD speed for this battle.
      // Limiters: a unit revived in the last 8 s or that knocked itself out in the last 1 s is skipped (no cast-die-revive loop).
      let n = 0;
      // v18: only SKV n (1 / 2 / 4) knocked-out allies come back, highest POW first
      const down = battle.units.filter((o) => !(o.alive || o.side !== u.side || o.clone || o.drone || o.respawn <= 0 || battle.time - o.revivedT < 8 || battle.time - o.selfKoT < 1)).sort((a, b) => powOf(b) - powOf(a)).slice(0, SKV(u, "n"));
      down.forEach((o) => {
        if (reviveNow(battle, o, SKV(u, "hp_pct"))) { o.archHaste += SKV(u, "haste"); n += 1; floatText(battle, o.x, o.z, "CD +" + Math.round(SKV(u, "haste") * 100) + "%", "#7ee7ff"); burst(battle, o.x, o.z, "heal"); }
      });
      if (n) note(battle, "reboot:" + n);
    } else if (u.id === "DG-207") {
      const t = lanceTarget(battle, u) || (u.row === "back" ? (laneFoe(battle, u) || nearestFront(battle, u, 1 - u.side, 99)) : null);
      if (t && u.row === "back") {
        // v12 back-row Lancer: the harpoon shot hits across the field and drags the target 1.5 m back toward its own base (out of position).
        shoot(battle, u, t, 0, "normal");
        hurtUnit(battle, t, p * SKV(u, "dmg"), "normal", u, true);
        // v16: pull_n targets (1 / 2 / 4): the nearest enemy fronts around the first target are dragged back too
        [t].concat(nearestFoes(battle, u, t, 4, SKV(u, "pull_n") - 1, t.uid)).forEach((o) => {
          if (o.alive) { o.x = clamp(o.x + (o.side === 0 ? -1.5 : 1.5), FIELD_MIN, FIELD_MAX); if (o.channel > 0) o.channel = 0; }
        });
        note(battle, "pull");
        burst(battle, t.x, t.z, "hit");
      } else if (t) {
        t.x = u.x + (u.side === 0 ? 1 : -1) * 1.1;
        t.z = u.z;
        if (t.channel > 0) t.channel = 0;
        // v16: pull_n targets (1 / 2 / 4): the nearest enemy fronts ahead of her inside the reach are dragged to her muzzle as well
        nearestFoes(battle, u, u, SKV(u, "reach"), SKV(u, "pull_n") - 1, t.uid).filter((o) => aheadOf(u, o)).forEach((o, i) => {
          o.x = u.x + (u.side === 0 ? 1 : -1) * 1.1;
          o.z = u.z + (i % 2 === 0 ? 0.5 : -0.5) * (1 + Math.floor(i / 2));
          if (o.channel > 0) o.channel = 0;
        });
        note(battle, "pull");
        hurtUnit(battle, t, p * SKV(u, "dmg"), "normal", u, true);
        burst(battle, t.x, t.z, "hit");
      }
    } else if (u.id === "DG-301") {
      if (u.row === "back") {
        // v12 back-row Phoenix: the rekindle burst lands on the densest enemy front instead of around herself behind the base.
        const t = densestFront(battle, u, 2.5, 99);
        if (t) { shoot(battle, u, t, 0, "fire"); areaDmg(battle, u, t.x, t.z, 2.5, p * SKV(u, "dmg"), "fire", true); battle.fx.push({ x: t.x, z: t.z, kind: "fire", t: 0, life: 0.5 }); }
      } else nova(battle, u, p * SKV(u, "dmg"), 2.5, "fire");
    } else if (u.id === "DG-302") {
      u.channel = SKV(u, "beam_t");
      u.chan = "beam";
      u.beamTick = 0;
      u.beamMult = SKV(u, "beam_mult");
    } else if (u.id === "DG-303") {
      // v9 DG-303 Blastshot: casts 1 and 2 = explosive buckshot; every 3rd cast = Shockwave Slug down her lane + knockback 1.5 m.
      u.shotN = (u.shotN || 0) + 1;
      const third = u.shotN % 3 === 0;
      const t = laneFoe(battle, u) || nearestFront(battle, u, 1 - u.side, 99);
      if (t) {
        shoot(battle, u, t, 0, "explosion");
        if (!third) {
          hurtUnit(battle, t, p * SKV(u, "shot"), "explosion", u, true);
          splash(battle, u, t, p * SKV(u, "shot") * 0.5, 1.8, "skill");
          burst(battle, t.x, t.z, "explosion");
          note(battle, "buckshot:" + (u.shotN % 3));
        } else {
          const lane = t.slot;
          const amt = p * SKV(u, "shock");
          let hit = 0;
          foes.forEach((o) => {
            if (o.slot !== lane && dist(o, t) > rad(u, 2.8)) return;
            hurtUnit(battle, o, amt, "explosion", u, true);
            hit += 1;
            if (o.alive) {
              const lo = Math.min(FIELD_MIN, o.x), hi = Math.max(FIELD_MAX, o.x);
              o.x = clamp(o.x + (o.side === 0 ? -1 : 1) * 1.5, lo, hi);
            }
          });
          battle.fx.push({ x: t.x, z: t.z, kind: "shock", t: 0, life: 0.45, dir: u.side === 0 ? 1 : -1 });
          floatText(battle, u.x, u.z, "3/3 SHOCKWAVE!", "#ffe08a");
          note(battle, "shockwave:" + hit);
        }
      }
    } else if (u.id === "DG-304") {
      // v10 DG-304 Longshot (replaces the landmine kit): Backline Snipe - explosive sniper round at the lowest-HP enemy back-row unit,
      // 210/255/310% POW, 50% splash to other enemy back-row units within 2.5 m.
      // Fallback (no enemy back row): the rear-most enemy front (closest to its own base), same splash among enemy fronts.
      const ebacks = battle.units.filter((o) => o.alive && !o.clone && o.side !== u.side && o.row === "back");
      let t = null, back = ebacks.length > 0;
      if (back) t = ebacks.slice().sort((a, b) => a.hp - b.hp)[0];
      else if (foes.length) { const bx = baseX(battle.bases[1 - u.side]); t = foes.slice().sort((a, b) => Math.abs(a.x - bx) - Math.abs(b.x - bx))[0]; }
      if (t) {
        const mult = SKV(u, "mult"); // v11 LV3 410%
        const splashMul = SKV(u, "splash"); // v11 LV3 splash 65%
        hurtUnit(battle, t, p * mult, "explosion", u, true);
        battle.units.forEach((o) => {
          if (o.alive && !o.clone && o.side !== u.side && o.uid !== t.uid && o.row === t.row && dist(o, t) <= 2.5) hurtUnit(battle, o, p * mult * splashMul, "explosion", u, true);
        });
        battle.fx.push({ x: u.x, z: u.z, tx: t.x, tz: t.z, kind: "snipe", t: 0, life: 0.4 });
        burst(battle, t.x, t.z, "explosion");
        floatText(battle, t.x, t.z - 0.6, back ? "สไนป์แนวหลัง!" : "สไนป์!", "#ffe08a");
        note(battle, (back ? "longshot-back:" : "longshot-front:") + t.uid);
      }
    } else if (u.id === "DG-305") {
      const sick = foes.filter((o) => o.poison > 0);
      if (!sick.length) {
        const big = foes.slice().sort((a, b) => b.hp - a.hp)[0];
        if (big) { applyPoison(big, SKV(u, "seed"), u); note(battle, "venoma-seed"); }
      } else {
        sick.forEach((o) => {
          applyPoison(o, SKV(u, "amp"), u);
          if (SKV(u, "vuln3") > 0) { o.vulnV = Math.max(o.vulnV, SKV(u, "vuln3")); o.vuln = Math.max(o.vuln, 4); }
        });
        note(battle, "venoma-amp");
      }
      // v10 DG-305: piercing venom dart at the highest-POW enemy back-row unit: 80/100/120% POW + poison 4/5/6.
      // No enemy back row: +3 poison on the highest-HP enemy front instead.
      const vbacks = battle.units.filter((o) => o.alive && !o.clone && o.side !== u.side && o.row === "back");
      if (vbacks.length) {
        const rear = vbacks.sort((a, b) => powOf(b) - powOf(a) || a.hp - b.hp)[0];
        shoot(battle, u, rear, 0, "poison");
        hurtUnit(battle, rear, p * SKV(u, "dart_dmg"), "poison", u, true); // v10 tuned
        if (rear.alive) applyPoison(rear, SKV(u, "dart_poison"), u);
        floatText(battle, rear.x, rear.z - 0.6, "พิษแนวหลัง!", "#b6ff7a");
        note(battle, "venoma-back:" + rear.uid);
      } else {
        const bigF = foes.slice().sort((a, b) => b.hp - a.hp)[0];
        if (bigF) {
          applyPoison(bigF, 3, u);
          floatText(battle, bigF.x, bigF.z - 0.6, "พิษ +3", "#b6ff7a");
          note(battle, "venoma-noback");
        }
      }
    } else if (u.id === "DG-306") {
      // v18 Pierceshot: snipe the lowest-HP enemy front; every kill immediately fires at the next lowest-HP enemy front, up to SKV shots in total.
      // The overkill of the LAST shot of the chain (the shot that killed and ended it) passes through to the enemy base.
      const maxShots = SKV(u, "shots");
      let shots = 0, last = null;
      while (shots < maxShots) {
        const t = livingFront(battle, 1 - u.side).sort((x, y) => x.hp - y.hp)[0];
        if (!t) break;
        shoot(battle, u, t, 0, "normal");
        hurtUnit(battle, t, p * SKV(u, "mult"), "normal", u, true);
        shots += 1;
        note(battle, "snipe");
        if (t.alive) { last = null; break; }
        last = { t, over: t.lastOver || 0 };
      }
      if (last && last.over > 0.5) {
        const base = battle.bases[1 - u.side];
        floatText(battle, last.t.x, last.t.z, "OVERKILL!", "#ffffff");
        const done = hurtBase(battle, base, last.over, "normal", false);
        battle.bases[u.side].dealt += done;
        u.dmgBase += done;
        onBaseHit(battle, base, u);
        note(battle, "overkill-base:" + Math.round(last.over));
      }
      note(battle, "snipe-chain:" + shots);
    } else if (u.id === "DG-307") {
      const tg = foes.filter((o) => dist(u, o) <= skillReach(u, 0.5)).sort((a, b) => b.hp - a.hp);
      u.streamTarget = tg[0] ? tg[0].uid : "";
      u.channel = 2;
      u.chan = "stream";
      u.streamLeft = SKV(u, "shots");
      u.streamGap = 0;
      u.streamMult = SKV(u, "shot_mult");
    } else if (u.id === "DG-401") {
      // v9 DG-401 Twinmode: front row = Assault Mode (twin-SMG burst + bonus damage vs the enemy base); back row = Support Mode (repair own base + front FR buff).
      if (u.row === "front") {
        const t = nearestFront(battle, u, 1 - u.side, 99);
        if (t) {
          for (let k = 0; k < 2; k++) shoot(battle, u, t, 0, "normal");
          hurtUnit(battle, t, p * SKV(u, "dmg"), "normal", u, true);
          burst(battle, t.x, t.z, "hit");
        }
        u.assaultV = SKV(u, "assault");
        u.assaultT = 4;
        floatText(battle, u.x, u.z, "โหมดลุย ฐาน +" + Math.round(u.assaultV * 100) + "%", "#ffb36b");
        note(battle, "assault-mode");
      } else {
        const own = battle.bases[u.side];
        let heal = SKV(u, "heal") * (battle.curSm || 1);
        if (own.burn > 0) heal *= 0.5;
        heal = Math.min(heal, own.max - own.hp);
        if (heal > 0) {
          own.hp += heal; own.healed += heal; u.healDone += heal;
          floatText(battle, baseX(own), 0, "ซ่อม +" + Math.round(heal), "#7dffc2");
          burst(battle, baseX(own), 0, "heal");
        }
        const fr = SKV(u, "fr");
        battle.units.forEach((o) => {
          if (o.alive && !o.clone && !o.drone && o.side === u.side && o.row === "front") {
            o.frBuff = Math.max(o.frBuff, fr);
            o.frBuffT = Math.max(o.frBuffT, 4);
            floatText(battle, o.x, o.z, "FR +" + Math.round(fr * 100) + "%", "#9be7ff");
          }
        });
        floatText(battle, u.x, u.z, "โหมดซัพ", "#7dffc2");
        note(battle, "support-mode:" + Math.round(heal));
      }
    } else if (u.id === "DG-402") {
      const mult = SKV(u, "mult"); // v12 DG-402 LV3 buff
      foes.forEach((o) => { if (Math.abs(o.z - u.z) <= 1.4) hurtUnit(battle, o, p * mult, "normal", u, true); });
      const back = highestPowBack(battle, 1 - u.side);
      if (back) hurtUnit(battle, back, p * mult * SKV(u, "back"), "normal", u, true);
    } else if (u.id === "DG-403") {
      const livingClones = battle.units.filter((o) => o.clone && o.alive && o.side === u.side).length;
      const want = SKV(u, "clone_n");
      const n = Math.max(0, want); // v17: no 3-clone cap (clone_life / clone_hp are the limits)
      for (let i = 0; i < n; i++) {
        spawn(battle, { def: u.def, level: u.level, row: "front", slot: u.slot, powMult: 0.4, hpMult: SKV(u, "clone_hp") }, u.side);
        const made = battle.units[battle.units.length - 1];
        made.clone = true;
        made.cloneLife = SKV(u, "clone_life");
        made.pow = powOf(u) * 0.4;
        made.basePow = made.pow;
        made.x = u.x;
        made.z = u.z + (i - 1) * 0.4;
        made.skillCd = 99;
      }
    } else if (u.id === "DG-404") {
      // v10 DG-404: lockdown virus sniper round at the highest-POW enemy back-row unit (fallback: highest-POW front):
      // lock 2.5/3/3.5 s + 140/175/220% POW + poison 5/6/8. LV3 also hits the next-highest enemy of that row.
      const rbacks = battle.units.filter((o) => o.alive && !o.clone && o.side !== u.side && o.row === "back");
      const pool = (rbacks.length ? rbacks : foes.slice()).sort((a, b) => powOf(b) - powOf(a));
      pool.slice(0, SKV(u, "lock_n")).forEach((f) => {
        shoot(battle, u, f, 0, "poison");
        const locked = setControl(f, "lock", "immLock", SKV(u, "lock_t"));
        hurtUnit(battle, f, p * SKV(u, "dmg"), "poison", u, true); // v11 LV1 250%
        if (f.alive) applyPoison(f, SKV(u, "poison"), u); // v11 LV1 poison 6
        floatText(battle, f.x, f.z - 0.6, (f.row === "back" ? "พิษแนวหลัง! " : "") + (locked ? "ล็อก" : ""), "#b6ff7a");
        note(battle, (f.row === "back" ? "ransoma-back:" : "ransoma-front:") + f.uid);
      });
    } else if (u.id === "DG-405") {
      // Meltdown (v6): 200/250/320% POW, Burn x2 (LV3 x3); ONE THIRD of each front's Burn is copied to the enemy base without raising its cap.
      let copy = 0;
      foes.forEach((o) => {
        hurtUnit(battle, o, p * SKV(u, "dmg"), "fire", u, true);
        const times = SKV(u, "burn_n");
        for (let i = 0; i < times; i++) applyBurnUnit(battle, o, u);
        if (o.alive && o.burn > 0) copy += Math.floor(o.burn / 3);
      });
      if (copy > 0) {
        const eb = battle.bases[1 - u.side];
        const before = eb.burn;
        eb.burn += copy; // v17: no burn cap
        eb.burnSide = u.side;
        if (eb.burn > before) {
          floatText(battle, baseX(eb), 0, "ไหม้ +" + Math.round(eb.burn - before), "#ff9a3c");
          note(battle, "nova-base-burn:" + Math.round(eb.burn - before));
        }
      }
    } else if (u.id === "DG-406") {
      u.channel = 2;
      u.chan = "barrage";
      u.barrage = SKV(u, "barrage");
      u.barrageGap = 0;
    } else castNew(battle, u, lv, p, foes);
  }

  // ---- the 33 new units
  function castNew(battle, u, lv, p, foes) {
    const id = u.id;
    if (id === "DG-107") {
      const mates = laneMates(battle, u);
      const dur = SKV(u, "buff_t");
      if (mates.length) mates.forEach((o) => { o.powBuff = Math.max(o.powBuff, SKV(u, "pow_buff")); o.powBuffT = Math.max(o.powBuffT, dur); floatText(battle, o.x, o.z, "POW+", "#ffe08a"); });
      else { u.powBuff = Math.max(u.powBuff, SKV(u, "solo_pow")); u.powBuffT = Math.max(u.powBuffT, dur); floatText(battle, u.x, u.z, "POW+" + Math.round(SKV(u, "solo_pow") * 100) + "%", "#ffe08a"); }
    } else if (id === "DG-108") {
      // v17 incendiary shell (the cover / bunker branch is gone): 150/300/600/1200% POW r2 + Burn at the nearest front
      const t = nearestFront(battle, u, 1 - u.side, skillReach(u, 1.5));
      if (t) {
        hurtUnit(battle, t, p * SKV(u, "shell"), "fire", u, true);
        applyBurnUnit(battle, t, u);
        splash(battle, u, t, p * SKV(u, "shell"), 2, "skill", "fire", true);
        burst(battle, t.x, t.z, "fire");
      }
    } else if (id === "DG-109") {
      let pool = foes.filter((o) => o.slot === u.slot);
      let stacks = 3;
      if (!pool.length) { pool = foes; stacks = 2; }
      const t = pool.slice().sort((a, b) => powOf(b) - powOf(a))[0];
      if (t) {
        hurtUnit(battle, t, p * SKV(u, "dmg"), "poison", u, true); // v12 DG-109 buff
        applyPoison(t, stacks, u);
        t.vulnV = Math.max(t.vulnV, SKV(u, "vuln")); t.vuln = Math.max(t.vuln, 4);
      }
    } else if (id === "DG-110") {
      const adj = adjacentAllies(battle, u);
      if (adj.length) {
        const mult = 1.2 + SKV(u, "coef") * adj.length;
        // v12 back-row Blastia: the charged blast is fired at the densest enemy front.
        const bt = u.row === "back" ? densestFront(battle, u, 2.5, 99) : null;
        if (bt) { shoot(battle, u, bt, 0, "explosion"); areaDmg(battle, u, bt.x, bt.z, rad(u, 2.5), p * mult, "explosion", false); burst(battle, bt.x, bt.z, "explosion"); }
        else areaDmg(battle, u, u.x, u.z, rad(u, 2.5), p * mult, "explosion", false);
        burst(battle, u.x, u.z, "explosion");
      } else addShield(u, SKV(u, "shield"), 5);
    } else if (id === "DG-209") {
      if (u.row === "front" && u.col === 0) {
        lineTargets(battle, u, 5).forEach((o) => { hurtUnit(battle, o, p * SKV(u, "line_dmg"), "normal", u, true); });
        note(battle, "vanguard-line");
      } else if (u.row === "front") {
        addShield(u, SKV(u, "shield"), 4);
        battle.units.forEach((o) => { if (o.alive && !o.clone && o.side === u.side && o.slot === u.slot && o.row === "front" && o.col === 0 && o.uid !== u.uid) { o.wallT = Math.max(o.wallT, SKV(u, "wall_t")); o.wallV = Math.max(o.wallV, SKV(u, "wall_dr")); } });
      } else {
        const t = nearestFront(battle, u, 1 - u.side, skillReach(u, 0.5));
        if (t) hurtUnit(battle, t, p * 1.5, "normal", u, true);
      }
    } else if (id === "DG-210") {
      // v9 DG-210 Fuelpop: detonate every Fuel stack she coated. v18: each stack deals per_stack (30/60/120% POW) fire damage + Burn, stacks are consumed, she survives.
      let popped = 0;
      battle.units.forEach((o) => {
        if (!o.alive || o.side === u.side || !o.fuelMap) return;
        const n = o.fuelMap[u.uid] || 0;
        if (!n) return;
        o.fuelMap[u.uid] = 0;
        popped += n;
        hurtUnit(battle, o, p * SKV(u, "per_stack") * n, "fire", u, true);
        if (o.alive) applyBurnUnit(battle, o, u);
        battle.fx.push({ x: o.x, z: o.z, kind: "fuelpop", t: 0, life: 0.45 });
        floatText(battle, o.x, o.z, "FUEL POP! x" + n, "#ffb347");
      });
      note(battle, "fuel-pop:" + popped);
      // v18: she no longer sacrifices herself (the v17 self-KO is gone); the Fuel stacks are consumed above.
    } else if (id === "DG-308") {
      // v18 Convert: each adjacent-slot ally turns conv% of its CURRENT HP into a Shield worth 2x that amount (the ally is never knocked out: conv <= 20% and HP stays >= 1);
      // she gains a Shield of shield_pct of her max HP per ally converted. All these shields are permanent for the battle (shield2) until broken.
      const adj = adjacentAllies(battle, u).filter((o) => o.alive && !o.drone && !o.pilot);
      let real = 0;
      adj.forEach((o) => {
        const conv = Math.min(o.hp * SKV(u, "conv"), o.hp - 1);
        if (conv <= 0) return;
        o.hp -= conv;
        addShield(o, conv * 2, 0, true);
        real += 1;
        floatText(battle, o.x, o.z, "HP→โล่ " + Math.round(conv * 2), "#8ecbff");
        shoot(battle, u, o, 0, "normal");
      });
      if (real > 0) { addShield(u, u.maxHp * SKV(u, "shield_pct") * real, 0, true); floatText(battle, u.x, u.z, "โล่ +" + Math.round(SKV(u, "shield_pct") * 100 * real) + "%", "#8ecbff"); }
      note(battle, "convert:" + real);
    } else if (id === "DG-309") {
      (u.row === "back" ? (function () { const c = densestFront(battle, u, 2.2, 99); return c ? foes.filter((o) => dist(o, c) <= 2.2) : []; })() : coneTargets(battle, u)).forEach((o) => {
        hurtUnit(battle, o, p * SKV(u, "dmg"), "poison", u, true);
        applyPoison(o, SKV(u, "poison"), u);
        o.healCut = Math.max(o.healCut, SKV(u, "hc")); o.healCutT = Math.max(o.healCutT, SKV(u, "cut_t"));
      });
      burst(battle, u.x + (u.side === 0 ? 2 : -2), u.z, "poison");
    } else if (id === "DG-310") {
      // v18 Echo Volley: 3 shots (LV3 4) at the enemy front with the highest POW, 65/75/85% POW each; each shot first strips 25/35/50% of the target's current Shield.
      const pool = foes.slice().sort((a, b) => powOf(b) - powOf(a));
      const t = pool[0];
      const n = SKV(u, "shots");
      const strip = SKV(u, "strip");
      if (t) for (let i = 0; i < n; i++) {
        if (!t.alive) break;
        shoot(battle, u, t, 0, "normal");
        // v18: every shot first destroys strip% of the target's CURRENT Shield, then deals its damage
        const sh = t.shield + t.shield2;
        if (sh > 0) { t.shield -= t.shield * strip; t.shield2 -= t.shield2 * strip; floatText(battle, t.x, t.z - 0.5, "โล่แตก -" + Math.round(sh * strip), "#9be7ff"); }
        hurtUnit(battle, t, p * SKV(u, "dmg"), "normal", u, true);
      }
      note(battle, "echo-volley");
    } else if (id === "DG-407") {
      // v17 Marked Shot (Reapra-like): one heavy shot at the OPPOSITE enemy (same lane, same cell). No instant KO (units respawn).
      const o = oppositeOf(battle, u);
      if (o) { shoot(battle, u, o, 0, "normal"); hurtUnit(battle, o, p * SKV(u, "shot"), "normal", u, true); burst(battle, o.x, o.z, "hit"); floatText(battle, o.x, o.z - 0.5, "เป้าตรงข้าม", "#ffd166"); }
      // v18: for OVERRIDE_WINDOW seconds after her cast every OTHER ally that casts gets POW +amp_pow (see triggerAmps)
      u.castAmpT = OVERRIDE_WINDOW; floatText(battle, u.x, u.z, "ตามท่า " + OVERRIDE_WINDOW + " วิ", "#ffd98a");
    } else if (id === "DG-408") {
      // v18 Scorch: every enemy front in the opposite lane gets burn_n Burn and 'ลุกไหม้' (Scorch) for SCORCH_DUR s: its Burn damage is +scorch% and its Burn stacks do not decay.
      const slot = lanePick(battle, u);
      if (slot >= 0) {
        const tg = foes.filter((o) => o.slot === slot);
        tg.forEach((o) => {
          shoot(battle, u, o, 0, "fire");
          ignite(battle, u, o, SKV(u, "burn_n"));
          o.scorchT = SCORCH_DUR; o.scorchV = Math.max(o.scorchV, SKV(u, "scorch"));
          floatText(battle, o.x, o.z - 0.5, "ลุกไหม้ +" + Math.round(SKV(u, "scorch") * 100) + "%", "#ff7a3c");
        });
        note(battle, "scorch:" + tg.length);
      }
    } else if (id === "DG-409") {
      // v17 Mirror Steal (Vengrieve-like): the OPPOSITE enemy loses pct of its current POW and max HP for this battle, she gains the same amount.
      const o = oppositeOf(battle, u);
      if (o) {
        const k = SKV(u, "steal");
        const dP = o.pow * k, dH = o.hpBase * k;
        o.pow -= dP; o.basePow = Math.max(0.01, o.basePow * (1 - k)); o.hpBase -= dH; o.hp *= 1 - k; applyMaxHp(o, false);
        u.pow += dP; u.basePow += dP / (u.row === "front" ? FRONT_MULT : 1); u.hpBase += dH; applyMaxHp(u, false); u.hp = Math.min(u.maxHp, u.hp + dH);
        shoot(battle, u, o, 0, "normal");
        floatText(battle, o.x, o.z, "POW -" + Math.round(k * 100) + "%", "#ff9b9b");
        floatText(battle, u.x, u.z, "POW +" + Math.round(dP), "#d5e7ff");
        note(battle, "mirror-steal");
      }
    } else if (id === "DG-410") {
      // v18 Link Pull: pulls the enemy fronts inside pull_r together (no damage). Every pulled enemy is Rooted (cannot move, can still attack / cast) for root_t s after the pull.
      const c = densestFront(battle, u, 3.5, 99);
      if (c) battle.zones.push({ kind: "magnet", side: u.side, owner: u, x: c.x, z: c.z, t: 1, life: 1, pullR: SKV(u, "pull_r"), rootT: SKV(u, "root_t"), blastR: rad(u, 3), dmg: 0 });
    } else if (id === "DG-501") {
      const ally = behindOf(battle, u);
      if (ally) {
        ally.guard = { by: u, pct: SKV(u, "guard"), t: SKV(u, "guard_t") };
        addShield(ally, SKV(u, "shield"), 5); // v11 scaled x1.4621
        floatText(battle, ally.x, ally.z, "คุ้มกัน", "#9be7ff");
      } else addShield(u, SKV(u, "solo_shield"), 5); // v11 scaled x1.4621
    } else if (id === "DG-502") {
      // v17 Sledgia has no active skill: she is a siege unit (siegeSwing)
    } else if (id === "DG-503") {
      const t = highestHpFront(battle, u, skillReach(u, 0.5));
      if (t) {
        hurtUnit(battle, t, p * 0.6, "poison", u, true);
        applyPoison(t, SKV(u, "poison"), u);
        t.trap = { t: 5, src: u, stacks: SKV(u, "trap_stacks"), r: SKV(u, "trap_r") };
        floatText(battle, t.x, t.z, "กับดัก", "#8dff62");
      }
    } else if (id === "DG-504") {
      // v17 Opening Volley (Frizzly-like): one heavy shell at the nearest front, 200/400/800/1600% POW r2. First life: CD -30% (skillHaste); v18: a kill by the skill recharges it fully.
      const t = nearestFront(battle, u, 1 - u.side, skillReach(u, 0.5));
      if (t) {
        const before = battle.units.filter((o) => o.alive && o.side !== u.side && !o.clone && !o.drone);
        shoot(battle, u, t, 0, "explosion"); areaDmg(battle, u, t.x, t.z, rad(u, 2), p * SKV(u, "shell"), "explosion", false); burst(battle, t.x, t.z, "explosion");
        // v18: first life only - if this skill knocked out an enemy, the skill is instantly fully recharged (applied after the cast in tickUnit)
        if (u.firstLife && !isOff(battle, u) && before.some((o) => !o.alive)) { u.rechargeNow = true; floatText(battle, u.x, u.z, "ชาร์จเต็ม!", "#ff5ad9"); note(battle, "recharge-on-kill"); }
      }
    } else if (id === "DG-505") {
      const left = battle.units.find((o) => o.alive && !o.clone && o.side === u.side && o.row === "front" && o.slot === u.slot - 1);
      const right = battle.units.find((o) => o.alive && !o.clone && o.side === u.side && o.row === "front" && o.slot === u.slot + 1);
      if (left && right) { u.wedge = true; floatText(battle, u.x, u.z, "ลิ่ม", "#ffe08a"); }
      else if (left || right) { const a = left || right; addShield(u, SKV(u, "shield"), 4); addShield(a, SKV(u, "shield"), 4); } // v11 scaled x1.4621
      else {
        const t = nearestFront(battle, u, 1 - u.side, u.row === "back" ? 99 : 9);
        if (t && u.row === "back") {
          shoot(battle, u, t, 0, "normal");
          hurtUnit(battle, t, p * SKV(u, "hit"), "normal", u, true);
          if (t.alive) t.x = clamp(t.x + (t.side === 0 ? -1 : 1), FIELD_MIN, FIELD_MAX);
          burst(battle, t.x, t.z, "hit");
        } else if (t) {
          u.x = clamp(t.x + (u.side === 0 ? -0.8 : 0.8), Math.min(FIELD_MIN, u.x), Math.max(FIELD_MAX, u.x));
          u.z = t.z;
          hurtUnit(battle, t, p * SKV(u, "hit"), "normal", u, true);
          t.x = clamp(t.x + (t.side === 0 ? -1 : 1), Math.min(FIELD_MIN, t.x), Math.max(FIELD_MAX, t.x));
          burst(battle, t.x, t.z, "hit");
        }
      }
    } else if (id === "DG-506") {
      const mates = laneMates(battle, u).filter((o) => o.row === "front");
      if (mates.length) mates.forEach((o) => { o.relay = { v: SKV(u, "relay"), t: 5 }; floatText(battle, o.x, o.z, "รีเลย์", "#9be7ff"); });
      else {
        const t = nearestFront(battle, u, 1 - u.side, skillReach(u, 0.5));
        if (t) { shoot(battle, u, t, p, "normal"); hurtUnit(battle, t, p * 2.5, "normal", u, true); }
      }
    } else if (id === "DG-507") {
      const lane = laneWithMostFoes(battle, u);
      if (lane >= 0) {
        const inLane = foes.filter((o) => o.slot === lane);
        const cx = inLane.reduce((a, o) => a + o.x, 0) / inLane.length;
        const cz = inLane.reduce((a, o) => a + o.z, 0) / inLane.length;
        areaDmg(battle, u, cx, cz, 2.5, p * SKV(u, "dmg"), "fire", true);
        battle.fx.push({ x: cx, z: cz, kind: "fire", t: 0, life: 0.5 });
      }
    } else if (id === "DG-508") {
      // v9 DG-508 Virusshot: Viral Bio-Round at the most-poisoned (else highest-HP) enemy front: poison 3/4/5 + Viral Mark 6 s.
      const sick = foes.filter((o) => o.poison > 0).sort((x, y) => y.poison - x.poison)[0];
      const t = sick || highestHpFront(battle, u);
      if (t) {
        shoot(battle, u, t, 0, "poison");
        applyPoison(t, SKV(u, "poison"), u);
        t.viralT = 6;
        t.viralBy = u;
        floatText(battle, t.x, t.z, "ไวรัส", "#b8ff7a");
        note(battle, "viral-mark");
      }
    } else if (id === "DG-509") {
      // v17 Purge Disc (Dirgefin-like KO enabler): knocks out every tier-1 (cost 3) unit on both sides (they respawn), then a disc hits the nearest enemy.
      let purged = 0;
      battle.units.slice().forEach((o) => { if (o.alive && !o.clone && !o.drone && !o.pilot && o.def.tier === 1) { o.selfKoT = battle.time; kill(battle, o, null); purged += 1; } });
      const t = nearestFront(battle, u, 1 - u.side, 99);
      if (t) { shoot(battle, u, t, 0, "normal"); hurtUnit(battle, t, p * SKV(u, "disc"), "normal", u, true); }
      floatText(battle, u.x, u.z, "ล้างไพ่! " + purged, "#c9a6ff");
      note(battle, "purge:" + purged);
    } else if (id === "DG-510") {
      // v8 Normal: Lane Trigger - same-lane allies cast their skill right away (once per trigger, depth-limited); if none, she strikes the enemy front in her lane.
      const mates = laneMates(battle, u).filter((o) => !o.pilot && o.silence <= 0 && o.stun <= 0 && o.lock <= 0);
      if (mates.length && (battle.triggerDepth || 0) < 2) {
        battle.triggerDepth = (battle.triggerDepth || 0) + 1;
        mates.forEach((o) => {
          if (o.channel > 0) return;
          floatText(battle, o.x, o.z, "ร่ายตาม!", "#ffd98a");
          cast(battle, o);
          o.casts += 1;
          o.skillCd = o.cd;
        });
        battle.triggerDepth -= 1;
        note(battle, "lane-trigger");
      } else {
        const inLane = foes.filter((o) => o.slot === u.slot);
        const list = inLane.length ? inLane : foes.slice().sort((a, b) => dist(u, a) - dist(u, b)).slice(0, 1);
        list.forEach((o) => { shoot(battle, u, o, 0, "normal"); hurtUnit(battle, o, p * SKV(u, "dmg"), "normal", u, true); });
      }
    } else if (id === "DG-601") {
      // v9 DG-601 Railvalkyrie: heavy shot 170/205/245%; in Railgun Mode a piercing beam down her lane hits every enemy in it + the enemy base for 190/230/280%.
      if (!u.rail) {
        const t = laneFoe(battle, u) || nearestFront(battle, u, 1 - u.side, 99);
        if (t) { shoot(battle, u, t, 0, "normal"); hurtUnit(battle, t, p * SKV(u, "heavy"), "normal", u, true); burst(battle, t.x, t.z, "hit"); }
        else if (!foes.length) {
          const base = battle.bases[1 - u.side];
          const done = hurtBase(battle, base, p * SKV(u, "heavy"), "normal", false);
          battle.bases[u.side].dealt += done; u.dmgBase += done; onBaseHit(battle, base, u);
        }
      } else {
        const amt = p * SKV(u, "beam");
        let hit = 0;
        foes.forEach((o) => { if (o.slot === u.slot || Math.abs(o.z - u.z) <= 1.1) { hurtUnit(battle, o, amt, "normal", u, true); hit += 1; } });
        const base = battle.bases[1 - u.side];
        const done = hurtBase(battle, base, amt, "normal", false);
        battle.bases[u.side].dealt += done; u.dmgBase += done; onBaseHit(battle, base, u);
        battle.fx.push({ x: u.x, z: LANE_Z[u.slot], kind: "rail", t: 0, life: 0.4, side: u.side, slot: u.slot });
        floatText(battle, u.x, u.z, "RAIL BEAM!", "#ffd166");
        note(battle, "rail-beam:" + hit);
      }
    } else if (id === "DG-602") {
      const cov = coverNear(battle, u);
      if (cov) {
        // Molten Pass: the cover melts into a fire wall across HER lane for 4 s; the cover gives no cover while melted. Max 1 wall per her.
        const dur = 4;
        cov.melted = dur;
        const wall = { kind: "wall", side: u.side, owner: u, x: cov.x, z: LANE_Z[u.slot], t: dur, life: dur, cover: cov, hit: [] };
        u.wallZone = wall;
        battle.zones.push(wall);
        note(battle, "fire-wall");
      } else {
        const tx = clamp(u.x + (u.side === 0 ? 1.5 : -1.5), 0.5, W - 0.5);
        areaDmg(battle, u, tx, u.z, 1.8, p * SKV(u, "fire"), "fire", true);
        battle.fx.push({ x: tx, z: u.z, kind: "fire", t: 0, life: 0.45 });
      }
    } else if (id === "DG-603") {
      // v17 Jam Signal (Celestia-like): the OPPOSITE enemy's trait and passive are off for jam_t seconds (attacks and skill still work) + one light shot.
      const o = oppositeOf(battle, u);
      if (o) {
        o.traitOffT = Math.max(o.traitOffT, battle.time + SKV(u, "jam_t"));
        shoot(battle, u, o, 0, "normal");
        hurtUnit(battle, o, p * 1.0, "normal", u, true);
        floatText(battle, o.x, o.z, "ถูกรบกวน " + SKV(u, "jam_t") + " วิ", "#9be7ff");
        note(battle, "jam");
      }
    } else if (id === "DG-604") {
      const c = nearestFront(battle, u, 1 - u.side, skillReach(u, 0.5));
      if (c) {
        const r = SKV(u, "r");
        foes.forEach((o) => { if (dist(o, c) <= r) applyPoison(o, SKV(u, "poison"), u); });
        battle.fx.push({ x: c.x, z: c.z, kind: "poison", t: 0, life: 0.5 });
      }
    } else if (id === "DG-605") {
      const n = SKV(u, "n");
      const dir = u.side === 0 ? 1 : -1;
      const pts = [];
      // v12 back-row Detonia: the fuse line starts at the enemy front line instead of in front of her own base.
      const fx0 = u.row === "back" ? (foes.length ? foes.reduce((a, o) => a + o.x, 0) / foes.length - dir * 1.5 : u.x) : u.x;
      for (let k = 0; k < n; k++) pts.push({ x: clamp(fx0 + dir * 1.5 * (k + 1), 0.5, W - 0.5), z: u.z, at: battle.time + 1 + 0.4 * k, done: false });
      battle.zones.push({ kind: "fuse", side: u.side, owner: u, pts, t: 1 + 0.4 * n + 0.2, life: 1 + 0.4 * n + 0.2, dmg: p * SKV(u, "dmg"), r: rad(u, 2) });
    } else if (id === "DG-606") {
      if (u.row === "back") { u.fortT = SKV(u, "fort_t"); u.fortCd = 0; floatText(battle, u.x, u.z, "โหมดป้อม", "#ffd278"); }
      else addShield(u, SKV(u, "shield"), 5); // v11 scaled x1.5484
    } else if (id === "DG-607") {
      const burning = foes.filter((o) => o.burn > 0).map((o) => ({ o, v: o.burn }));
      if (burning.length) {
        const k = SKV(u, "k");
        burning.forEach((b) => {
          areaDmg(battle, u, b.o.x, b.o.z, 2, b.v * k, "fire", false);
          battle.fx.push({ x: b.o.x, z: b.o.z, kind: "fire", t: 0, life: 0.4 });
        });
        burning.forEach((b) => { b.o.burn = Math.floor(b.o.burn / 2); });
      } else foes.forEach((o) => { applyBurnUnit(battle, o, u); applyBurnUnit(battle, o, u); });
    } else if (id === "DG-608") {
      const dur = SKV(u, "cut_t");
      for (let lane = 0; lane < 3; lane++) {
        const inLane = foes.filter((o) => o.slot === lane);
        if (!inLane.length) continue;
        const rear = inLane.slice().sort((a, b) => Math.abs(a.x - baseX(battle.bases[1 - u.side])) - Math.abs(b.x - baseX(battle.bases[1 - u.side])))[0];
        applyPoison(rear, inLane.length === 1 ? 3 : SKV(u, "poison"), u);
        const cut = SKV(u, "cut");
        if (cut >= rear.powDebuff) { rear.powDebuff = cut; rear.powDebuffT = Math.max(rear.powDebuffT, dur); }
        rear.healCut = Math.max(rear.healCut, SKV(u, "hc")); rear.healCutT = Math.max(rear.healCutT, dur);
        shoot(battle, u, rear, 0, "poison");
      }
    } else if (id === "DG-609") {
      // v18 Overclock Signal: every lane ally (same lane, not herself) gets FR +fr for dur s; she pays hp_cost of her MAX HP (never below 1 HP, so it cannot knock her out).
      // She pays only when at least one ally was buffed.
      const mates = laneMates(battle, u).filter((o) => !o.pilot);
      mates.forEach((o) => {
        o.frBuff = Math.max(o.frBuff, SKV(u, "fr")); o.frBuffT = Math.max(o.frBuffT, SKV(u, "dur"));
        floatText(battle, o.x, o.z, "FR +" + Math.round(SKV(u, "fr") * 100) + "%", "#9be7ff");
      });
      if (mates.length) {
        const cost = u.maxHp * SKV(u, "hp_cost");
        u.hp = Math.max(1, u.hp - cost);
        floatText(battle, u.x, u.z, "-" + Math.round(cost) + " HP", "#ff9b9b");
      }
      note(battle, "overclock:" + mates.length);
    } else if (id === "DG-610") {
      cascade(battle, u, lv, p, foes);
    }
  }

  function lanePick(battle, u) {
    const opp = livingFront(battle, 1 - u.side).filter((o) => o.slot === u.slot).length;
    if (opp > 0) return u.slot;
    return laneWithMostFoes(battle, u);
  }
  // Enemy front with the most other enemy fronts within r (itself counts); ties -> highest HP.
  function densestFront(battle, u, r, maxD, skipUids) {
    let best = null, bn = 0;
    const foes = livingFront(battle, 1 - u.side);
    foes.forEach((o) => {
      if (skipUids && skipUids.indexOf(o.uid) >= 0) return;
      if (maxD < 99 && dist(u, o) > maxD) return;
      let n = 0;
      foes.forEach((q) => { if (dist(o, q) <= r) n += 1; });
      if (n > bn || (n === bn && best && o.hp > best.hp)) { bn = n; best = o; }
    });
    return best;
  }
  function cascade(battle, u, lv, p, foes) {
    const step = SKV(u, "step");
    const used = [];
    let c = densestFront(battle, u, 2, 99);
    let k = 0;
    while (c && k < CHAIN_GUARD) { // v17: no chain-length cap (was skill_lv "max" 3/3/4): it stops at a blow that hits < 2 or when no unused cluster is left; CHAIN_GUARD is only a recursion guard
      const n = areaDmg(battle, u, c.x, c.z, rad(u, 2), p * 1.6 * (1 + step * k), "explosion", false);
      burst(battle, c.x, c.z, "explosion");
      used.push(c.uid);
      if (n < 2) break;
      c = densestFront(battle, u, 2, 99, used);
      k += 1;
    }
    note(battle, "cascade:" + k);
  }

  // ================================================================ v13 combo layer
  // Five archetypes share real state that every unit of the archetype reads or writes:
  //   Fire (ไฟ)      -> Burn stacks on units and on the base        (u.burn, base.burn)
  //   Poison (พิษ)   -> Poison stacks, skill-CD slow, death spread   (u.poison, u.cdSlowT, u.plagueT)  - poison stacks never stick to a base; poison units' shots still damage it (v17.2)
  //   Explosion (ระเบิด) -> Target Mark                               (u.tmark, chain explosion on death)
  //   Offense Normal (เร่งท่า) -> team cast counter + cast triggers  (battle.team[side].casts, u.castAmpT)
  //   Defense Normal (โล่)  -> team shield total                      (sum of shield + shield2 of living allies)
  // comboCast() runs right after a unit's own v12 skill (cast -> castBase + comboCast). Every unit has its own case.
  // Counters per side are kept in battle.cmb[side] so tests can prove each combo really fired.
  // Combo strength per archetype (multiplies the damage / stack / buff numbers of that archetype's combo hooks; tuned with notes/audit_v13/tools/combo_vs_random.js).
  const CMB_K = { "ไฟ": 3.5, "พิษ": 5.5, "ระเบิด": 2, "เร่งท่า": 8, "โล่": 1.3 };
  function cmbNote(battle, side, key, n) { const c = battle.cmb[side]; c[key] = (c[key] || 0) + (n === undefined ? 1 : n); }
  function smOf(u) {
    const d = u.def;
    if (typeof d.skill_mult === "number") return d.skill_mult;
    return d.combo_role === "ปูทาง" ? 0.45 : d.combo_role === "ต่อจังหวะ" ? 0.6 : 0.95;
  }
  function powS(u) { return powOf(u) * smOf(u); }
  function enemyBacks(battle, u) { return battle.units.filter((o) => o.alive && !o.clone && !o.drone && o.side !== u.side && o.row === "back"); }
  function teamShield(battle, side) {
    let s = 0;
    battle.units.forEach((o) => { if (o.alive && o.side === side && !o.clone && !o.drone) s += (o.shield > 0 ? o.shield : 0) + (o.shield2 > 0 ? o.shield2 : 0); });
    return s;
  }
  function hasShield(o) { return o.shield > 0 || o.shield2 > 0; }

  // ---- Fire helpers
  function ignite(battle, u, o, n) { for (let i = 0; i < n; i++) applyBurnUnit(battle, o, u); if (n > 0) cmbNote(battle, u.side, "ignite", n); }
  function igniteBase(battle, u, n) {
    const base = battle.bases[1 - u.side];
    for (let i = 0; i < n; i++) applyBurnBase(base, u);
    if (n > 0) { cmbNote(battle, u.side, "burnBase", n); floatText(battle, baseX(base), 0, "ไหม้ฐาน +" + n, "#ff9a3c"); }
  }
  function detBurn(battle, u, o, k, keep) {
    if (!o.alive || o.burn <= 0) return 0;
    const dmg = o.burn * k;
    hurtUnit(battle, o, dmg, "fire", u, true);
    o.burn = Math.floor(o.burn * keep);
    battle.fx.push({ x: o.x, z: o.z, kind: "fire", t: 0, life: 0.4 });
    cmbNote(battle, u.side, "burnDet");
    cmbNote(battle, u.side, "burnDetDmg", Math.round(dmg));
    return dmg;
  }
  function detBase(battle, u, k, keep) {
    const base = battle.bases[1 - u.side];
    if (base.burn <= 0) return 0;
    const dmg = base.burn * k;
    const done = hurtBase(battle, base, dmg, "fire", false);
    battle.bases[u.side].dealt += done;
    u.dmgBase += done;
    onBaseHit(battle, base, u);
    base.burn = Math.floor(base.burn * keep);
    battle.fx.push({ x: baseX(base), z: 0, kind: "fire", t: 0, life: 0.45 });
    floatText(battle, baseX(base), 0, "ระเบิดไฟ!", "#ff9a3c");
    cmbNote(battle, u.side, "burnDetBase");
    cmbNote(battle, u.side, "burnDetDmg", Math.round(done));
    return done;
  }

  // ---- Poison helpers (poison stacks never touch the base)
  function slowCd(battle, o, dur) { if (!o.alive) return; o.cdSlowT = Math.max(o.cdSlowT, dur); cmbNote(battle, 1 - o.side, "cdSlow"); }
  function execute(battle, u, o) {
    hurtUnit(battle, o, o.hp + o.shield + o.shield2 + 1, "poison", u, false, 1);
    floatText(battle, o.x, o.z, "พิษปลิดชีพ", "#b6ff7a");
    cmbNote(battle, u.side, "poisonExec");
  }
  function poisonedFoes(battle, u) { return livingFront(battle, 1 - u.side).concat(enemyBacks(battle, u)).filter((o) => o.poison > 0); }
  // A poisoned enemy marked by Plagueia-style spread (u.plagueT) hands its stacks to every enemy front within 3.5 m when it dies.
  function deathSpread(battle, dead) {
    livingFront(battle, dead.side).forEach((o) => {
      if (dist(o, dead) <= 3.5) {
        o.poison = o.poison + Math.max(1, Math.ceil(dead.poison / 2));
        o.poisonPow = Math.max(o.poisonPow, dead.poisonPow); o.poisonLife = Math.max(o.poisonLife, 4);
        o.poisonSrc = dead.poisonSrc; o.poisonSide = dead.poisonSide; o.plagueT = Math.max(o.plagueT, 3);
      }
    });
    cmbNote(battle, 1 - dead.side, "poisonSpread");
  }

  // ---- Explosion helpers (Mark)
  function markUnit(battle, u, o, dur) {
    if (!o.alive) return;
    if (!(o.tmark > 0)) { floatText(battle, o.x, o.z - 0.5, "มาร์ก", "#ffd166"); cmbNote(battle, u.side, "mark"); }
    o.tmark = Math.max(o.tmark, dur); o.tmarkSide = u.side;
  }
  function markedFoes(battle, u) { return livingFront(battle, 1 - u.side).filter((o) => o.tmark > 0 && o.tmarkSide === u.side); }
  function boomAt(battle, u, o, dmg, r) {
    areaDmg(battle, u, o.x, o.z, rad(u, r), dmg, "explosion", false);
    o.tmark = 0;
    burst(battle, o.x, o.z, "explosion");
    cmbNote(battle, u.side, "markBoom");
  }

  // ---- Offense helpers
  function haste(battle, u, o, pct) { // v17: combo-layer charge = fraction of the TARGET's full CD (old seconds / 6.1 s median CD)
    if (!o.alive || o.pilot || o.clone || o.drone || o.noCharge) return;
    cdPct(o, pct, 0);
    floatText(battle, o.x, o.z, "ชาร์จ +" + Math.round(pct * 100) + "%", "#9be7ff");
    shoot(battle, u, o, 0, "normal");
    cmbNote(battle, u.side, "haste");
  }

  function comboCast(battle, u) {
    if (u.clone || u.drone || u.pilot || battle.noCombo || (battle.noComboSide && battle.noComboSide[u.side])) return;
    const side = u.side, lv = u.level, tm = battle.team[side];
    const p = powOf(u);
    const K = CMB_K[u.def.combo_tag] || 1;
    const lm = L(lv, 1, 1.15, 1.3) * K;
    const plus = (lv >= 3 ? 1 : 0) + Math.floor((K - 1) / 2.5); // extra stacks / targets for strong archetype settings
    const foes = livingFront(battle, 1 - side);
    const near = (n) => foes.slice().sort((a, b) => dist(u, a) - dist(u, b)).slice(0, n);
    const topHp = () => foes.slice().sort((a, b) => b.hp - a.hp)[0];
    const allies = battle.units.filter((o) => o.alive && o.side === side && !o.clone && !o.drone && !o.pilot && o.uid !== u.uid);
    const team = allies.concat([u]);
    const eBacks = enemyBacks(battle, u);
    const N = tm.casts; // v17: no 12-cast cap
    const eb = battle.bases[1 - side];
    const ob = battle.bases[side];
    const marked = () => markedFoes(battle, u);
    switch (u.id) {
      // ------------------------------------------------ สายไฟ (Fire): Primer -> Amplifier -> Payoff
      case "DG-103": near(2).forEach((o) => ignite(battle, u, o, 2 + plus)); break;
      case "DG-301": foes.forEach((o) => ignite(battle, u, o, 1)); igniteBase(battle, u, 1 + plus); break;
      case "DG-408": foes.filter((o) => o.slot === u.slot || Math.abs(o.z - u.z) <= 1.3).forEach((o) => ignite(battle, u, o, 3 + plus)); break;
      case "DG-602": foes.forEach((o) => { ignite(battle, u, o, 1); o.burnHold = Math.max(o.burnHold, battle.time + 4 + plus); }); break;
      case "DG-108": igniteBase(battle, u, foes.filter((o) => o.burn > 0).length + plus); break;
      case "DG-205": {
        foes.forEach((o) => { if (o.burn > 0) { o.burnHold = Math.max(o.burnHold, battle.time + 4); applyBurnUnit(battle, o, u); cmbNote(battle, side, "burnHold"); } });
        if (eb.burn > 0) { eb.burnHold = Math.max(eb.burnHold || 0, battle.time + 4); cmbNote(battle, side, "burnHold"); }
        break;
      }
      case "DG-405": {
        const src = foes.filter((o) => o.burn > 0).map((o) => ({ o, b: o.burn }));
        src.forEach((s) => foes.forEach((q) => {
          if (q !== s.o && dist(q, s.o) <= 2.5 && q.burn < Math.floor(s.b * 0.8)) {
            q.burn = Math.floor(s.b * 0.8); q.burnPow = Math.max(q.burnPow, s.o.burnPow); q.burnSide = side; q.burnSrc = u;
            floatText(battle, q.x, q.z, "ไฟลาม", "#ff9a3c"); cmbNote(battle, side, "burnSpread");
          }
        }));
        break;
      }
      case "DG-507": foes.forEach((o) => { if (o.burn > 0) { o.burnAmpT = 4 + plus; floatText(battle, o.x, o.z, "ไฟแรง x2", "#ff7a3c"); cmbNote(battle, side, "burnDouble"); } }); break;
      case "DG-210": foes.forEach((o) => detBurn(battle, u, o, 9 * lm, 0.5)); break;
      case "DG-302": detBase(battle, u, 10 * lm, 0.5); break;
      case "DG-502": foes.forEach((o) => detBurn(battle, u, o, 6 * lm, 0)); detBase(battle, u, 6 * lm, 0); break;
      case "DG-607": {
        const hot = foes.filter((o) => o.burn > 0);
        hot.forEach((o) => { detBurn(battle, u, o, 7 * lm, 0.5); foes.forEach((q) => { if (q !== o && q.alive && dist(q, o) <= 2) ignite(battle, u, q, 2); }); });
        detBase(battle, u, 7 * lm, 0.3);
        break;
      }
      // ------------------------------------------------ สายพิษ (Poison): Primer -> Amplifier -> Payoff (poison stacks never go on the base)
      case "DG-105": near(2).forEach((o) => applyPoison(o, 2 + plus, u)); break;
      // v18: DG-202 has no combo any more (her skill itself poisons every enemy back-row unit)
      case "DG-309": { const t = topHp(); if (t) { applyPoison(t, 3 + plus, u); foes.forEach((o) => { if (o !== t && dist(o, t) <= 2.2) applyPoison(o, 1, u); }); } break; }
      case "DG-403": { const cl = battle.units.filter((o) => o.clone && o.alive && o.side === side).length; foes.forEach((o) => applyPoison(o, 1 + cl, u)); break; }
      case "DG-608": foes.concat(eBacks).forEach((o) => applyPoison(o, 1 + plus, u)); break;
      case "DG-109": { const sick = poisonedFoes(battle, u); const lane = sick.filter((o) => o.slot === u.slot); (lane.length ? lane : sick).forEach((o) => { applyPoison(o, 1, u); slowCd(battle, o, 4 + plus); }); break; }
      case "DG-201": poisonedFoes(battle, u).forEach((o) => { if (o.row === "back") { slowCd(battle, o, 5); o.silence = Math.max(o.silence, 1.2); } else slowCd(battle, o, 2.5); }); break;
      case "DG-305": poisonedFoes(battle, u).forEach((o) => { applyPoison(o, 1, u); slowCd(battle, o, 3); }); break;
      case "DG-604": poisonedFoes(battle, u).forEach((o) => { o.plagueT = Math.max(o.plagueT, 6); slowCd(battle, o, 3); floatText(battle, o.x, o.z, "โรคระบาด", "#b8ff7a"); }); break;
      case "DG-404": poisonedFoes(battle, u).forEach((o) => {
        const st = o.poison;
        hurtUnit(battle, o, p * 0.12 * st * lm, "poison", u, true);
        if (o.alive && o.hp / o.maxHp <= 0.05 * st * K) execute(battle, u, o);
      }); break;
      case "DG-503": poisonedFoes(battle, u).forEach((o) => {
        const st = o.poison;
        hurtUnit(battle, o, p * 0.3 * st * lm, "poison", u, true);
        if (o.alive) o.poison = Math.max(1, o.poison - 3);
        cmbNote(battle, side, "poisonBurst");
      }); break;
      case "DG-508": {
        const sick = poisonedFoes(battle, u).sort((a, b) => b.poison - a.poison)[0];
        if (sick) {
          const st = sick.poison;
          hurtUnit(battle, sick, p * 0.5 * st * lm, "poison", u, true);
          foes.forEach((o) => { if (o !== sick && o.alive && dist(o, sick) <= 3) applyPoison(o, Math.ceil(st / 2), u); });
          if (sick.alive) { slowCd(battle, sick, 2); sick.plagueT = 4; }
          cmbNote(battle, side, "poisonBurst");
        }
        break;
      }
      // ------------------------------------------------ สายระเบิด (Explosion): Mark -> stronger vs Mark -> chain explosion
      case "DG-106": foes.slice().sort((a, b) => powOf(b) - powOf(a)).slice(0, 2 + plus).forEach((o) => markUnit(battle, u, o, 6)); break;
      case "DG-203": { const c = densestFront(battle, u, 2.2, 99); if (c) foes.filter((o) => dist(o, c) <= 2.2).forEach((o) => markUnit(battle, u, o, 6)); break; }
      case "DG-303": { const t = laneFoe(battle, u) || nearestFront(battle, u, 1 - side, 99); if (t) foes.filter((o) => o.slot === t.slot).forEach((o) => markUnit(battle, u, o, 6)); break; }
      case "DG-410": {
        const c = densestFront(battle, u, 3.5, 99);
        if (c) foes.filter((o) => dist(o, c) <= 3.5).forEach((o) => { o.x += (c.x - o.x) * 0.4; o.z += (c.z - o.z) * 0.4; markUnit(battle, u, o, 6); });
        break;
      }
      case "DG-406": marked().forEach((o) => { hurtUnit(battle, o, p * 0.8 * lm, "explosion", u, true); o.tmark = Math.max(o.tmark, 4); cmbNote(battle, side, "markHit"); burst(battle, o.x, o.z, "explosion"); }); break;
      case "DG-504": {
        const mk = marked();
        let cur = mk.length ? mk[0] : nearestFront(battle, u, 1 - side, 99);
        let amt = p * 1.0 * lm;
        const seen = [];
        for (let i = 0; i <= 3 + plus && cur; i++) {
          hurtUnit(battle, cur, amt, "explosion", u, true);
          burst(battle, cur.x, cur.z, "explosion");
          markUnit(battle, u, cur, 4);
          seen.push(cur.uid);
          cmbNote(battle, side, "markHit");
          const from = cur; cur = null; let bd = 3.5;
          foes.forEach((o) => { if (o.alive && seen.indexOf(o.uid) < 0) { const d = dist(o, from) - (o.tmark > 0 ? 1 : 0); if (d < bd) { bd = d; cur = o; } } });
          amt *= 0.85;
        }
        break;
      }
      case "DG-509": marked().forEach((o) => { for (let k = 0; k < 2; k++) if (o.alive) { hurtUnit(battle, o, p * 0.55 * lm, "explosion", u, true); shoot(battle, u, o, 0, "explosion"); } o.tmark = Math.max(o.tmark, 3); cmbNote(battle, side, "markHit"); }); break;
      case "DG-605": marked().forEach((o) => { battle.mines.push({ popup: true, side, x: o.x, z: o.z, t: 1, delay: 1, r: rad(u, 1.8), dmg: p * 1.0 * lm, owner: u }); o.tmark = Math.max(o.tmark, 2); cmbNote(battle, side, "markHit"); }); break;
      case "DG-110": marked().forEach((o) => boomAt(battle, u, o, p * 1.3 * lm, 1.8)); break;
      case "DG-204": {
        const mk = marked();
        if (mk.length) {
          const done = hurtBase(battle, eb, p * (0.8 + 0.4 * mk.length) * lm, "explosion", false);
          battle.bases[side].dealt += done; u.dmgBase += done; onBaseHit(battle, eb, u);
          mk.forEach((o) => boomAt(battle, u, o, p * 0.8 * lm, 1.4));
        }
        break;
      }
      case "DG-304": {
        const mk = marked().sort((a, b) => b.hp - a.hp);
        let cur = mk[0], amt = p * 2.2 * lm;
        const seen = [];
        while (cur) {
          hurtUnit(battle, cur, amt, "explosion", u, true);
          burst(battle, cur.x, cur.z, "explosion");
          seen.push(cur.uid); cur.tmark = 0; cmbNote(battle, side, "markBoom");
          const from = cur; cur = null;
          mk.forEach((o) => { if (o.alive && seen.indexOf(o.uid) < 0 && dist(o, from) <= 3.5 && (!cur || dist(o, from) < dist(cur, from))) cur = o; });
          amt *= 0.8;
        }
        break;
      }
      case "DG-610": {
        const mk = marked().sort((a, b) => dist(u, a) - dist(u, b));
        let amt = p * 1.1 * lm;
        mk.forEach((o) => { if (o.alive || o.tmark > 0) { boomAt(battle, u, o, amt, 2); amt *= 1.25; } });
        break;
      }
      // ------------------------------------------------ สายเร่งท่า (Offense Normal): haste -> cast triggers -> volley scaled by team casts
      case "DG-104": allies.filter((o) => o.slot === u.slot || (Math.abs(o.gcol - u.gcol) + Math.abs(o.slot - u.slot) === 1)).forEach((o) => { haste(battle, u, o, 0.16); o.frBuff = Math.max(o.frBuff, 0.12); o.frBuffT = Math.max(o.frBuffT, 4); }); break;
      case "DG-207": allies.filter((o) => o.row === "front").forEach((o) => { haste(battle, u, o, 0.2); o.frBuff = Math.max(o.frBuff, 0.1); o.frBuffT = Math.max(o.frBuffT, 4); }); break;
      case "DG-506": { const s = allies.filter((o) => o.skillCd < 900 && !o.noCharge).sort((a, b) => b.skillCd - a.skillCd)[0]; if (s) { haste(battle, u, s, 0.4); s.frBuff = Math.max(s.frBuff, 0.15); s.frBuffT = Math.max(s.frBuffT, 4); } break; }
      case "DG-609": allies.forEach((o) => { o.frBuff = Math.max(o.frBuff, COMBO_609_FR); o.frBuffT = Math.max(o.frBuffT, COMBO_609_T); }); break; // v18: Sheet text "เพื่อนได้ FR +10% นาน 3 วิ" (no charge)
      case "DG-310": case "DG-510": case "DG-606": u.castAmpT = 7; floatText(battle, u.x, u.z, "ตามท่า 7 วิ", "#ffd98a"); break;
      case "DG-102": { const t = foes.slice().sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0]; if (t) { shoot(battle, u, t, 0, "normal"); hurtUnit(battle, t, p * (0.9 + 0.15 * N) * lm, "normal", u, true); cmbNote(battle, side, "castVolley"); cmbNote(battle, side, "castVolleyN", N); } break; }
      case "DG-209": { const t = foes.filter((o) => o.slot === u.slot || Math.abs(o.z - u.z) <= 1.2); (t.length ? t : near(1)).forEach((o) => hurtUnit(battle, o, p * (0.5 + 0.1 * N) * lm, "normal", u, true)); cmbNote(battle, side, "castVolley"); cmbNote(battle, side, "castVolleyN", N); break; }
      case "DG-306": { const t = topHp(); if (t) { shoot(battle, u, t, 0, "normal"); hurtUnit(battle, t, p * (1.0 + 0.18 * N) * lm, "normal", u, true); cmbNote(battle, side, "castVolley"); cmbNote(battle, side, "castVolleyN", N); } break; }
      case "DG-402": {
        const amt = p * (0.7 + 0.1 * N) * lm;
        foes.forEach((o) => { if (Math.abs(o.z - u.z) <= 1.4) hurtUnit(battle, o, amt, "normal", u, true); });
        const done = hurtBase(battle, eb, amt * 0.5, "normal", false);
        battle.bases[side].dealt += done; u.dmgBase += done; onBaseHit(battle, eb, u);
        cmbNote(battle, side, "castVolley"); cmbNote(battle, side, "castVolleyN", N);
        break;
      }
      // ------------------------------------------------ สายโล่ (Defense Normal): shield -> shield to POW / reflect -> cannon scaled by team shield
      case "DG-101": { const o = team.slice().sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0]; if (o) { addShield(o, o.maxHp * 0.1 * lm, 5); cmbNote(battle, side, "shield"); floatText(battle, o.x, o.z, "โล่", "#bfe6ff"); } break; }
      case "DG-206": team.filter((o) => o.row === "front").forEach((o) => { addShield(o, o.maxHp * 0.05 * lm, 5); cmbNote(battle, side, "shield"); }); break;
      case "DG-307": team.filter((o) => o.row === "back").forEach((o) => { addShield(o, o.maxHp * 0.07 * lm, 5); cmbNote(battle, side, "shield"); }); break;
      case "DG-501": {
        team.forEach((o) => { addShield(o, o.maxHp * 0.035 * lm, 5); cmbNote(battle, side, "shield"); });
        const heal = Math.min(ob.max * 0.012 * lm, ob.max - ob.hp);
        if (heal > 0) { ob.hp += heal; ob.healed += heal; floatText(battle, baseX(ob), 0, "ซ่อม +" + Math.round(heal), "#7dffc2"); }
        break;
      }
      case "DG-107": team.filter(hasShield).forEach((o) => { o.powBuff = Math.max(o.powBuff, 0.2 * lm); o.powBuffT = Math.max(o.powBuffT, 4); floatText(battle, o.x, o.z, "โล่→POW", "#ffe08a"); cmbNote(battle, side, "shieldPow"); }); break;
      case "DG-208": team.filter(hasShield).forEach((o) => { o.bounceT = 4; o.bounceV = 0.3 * lm; floatText(battle, o.x, o.z, "สะท้อน", "#d5e7ff"); }); break;
      case "DG-308": team.filter(hasShield).forEach((o) => { o.powBuff = Math.max(o.powBuff, 0.12 * lm); o.powBuffT = Math.max(o.powBuffT, 5); o.frBuff = Math.max(o.frBuff, 0.15 * K); o.frBuffT = Math.max(o.frBuffT, 5); cmbNote(battle, side, "shieldPow"); }); break;
      case "DG-409": {
        const sh = allies.filter(hasShield).sort((a, b) => powOf(b) - powOf(a))[0];
        if (sh) { u.powBuff = Math.max(u.powBuff, powOf(sh) * 0.3 * lm / Math.max(1, u.pow)); u.powBuffT = Math.max(u.powBuffT, 5); cmbNote(battle, side, "shieldPow"); floatText(battle, u.x, u.z, "ก๊อป POW โล่", "#d5e7ff"); }
        else addShield(u, u.maxHp * 0.06, 5);
        break;
      }
      case "DG-603": team.forEach((o) => { addShield(o, o.maxHp * 0.05 * lm, 4); o.bounceT = 4; o.bounceV = 0.35 * lm; }); cmbNote(battle, side, "shield", team.length); break;
      case "DG-401": { const ts = teamShield(battle, side); const t = topHp(); if (t) { shoot(battle, u, t, 0, "normal"); shoot(battle, u, t, 0, "normal"); hurtUnit(battle, t, (p * 0.6 + ts * 0.3) * lm, "normal", u, true); cmbNote(battle, side, "shieldBeam"); cmbNote(battle, side, "shieldBeamDmg", Math.round(ts * 0.3 * lm)); } break; }
      case "DG-505": {
        const ts = teamShield(battle, side);
        const amt = (p * 0.5 + ts * 0.2) * lm;
        const lane = foes.filter((o) => o.slot === u.slot);
        (lane.length ? lane : near(1)).forEach((o) => hurtUnit(battle, o, amt, "normal", u, true));
        const done = hurtBase(battle, eb, amt * 0.5, "normal", false);
        battle.bases[side].dealt += done; u.dmgBase += done; onBaseHit(battle, eb, u);
        cmbNote(battle, side, "shieldBeam"); cmbNote(battle, side, "shieldBeamDmg", Math.round(ts * 0.2 * lm));
        break;
      }
      case "DG-601": {
        const ts = teamShield(battle, side);
        const amt = (p * 0.5 + ts * 0.15) * lm;
        foes.forEach((o) => { if (o.slot === u.slot || Math.abs(o.z - u.z) <= 1.2) hurtUnit(battle, o, amt, "normal", u, true); });
        const done = hurtBase(battle, eb, amt, "normal", false);
        battle.bases[side].dealt += done; u.dmgBase += done; onBaseHit(battle, eb, u);
        battle.fx.push({ x: u.x, z: LANE_Z[u.slot], kind: "rail", t: 0, life: 0.4, side, slot: u.slot });
        cmbNote(battle, side, "shieldBeam"); cmbNote(battle, side, "shieldBeamDmg", Math.round(ts * 0.15 * lm));
        break;
      }
      default: break;
    }
    tm.casts += 1;
    triggerAmps(battle, u);
  }

  // Offense amplifiers (DG-310/407/510/606): while their window is open, every OTHER ally cast triggers a small bonus.
  function triggerAmps(battle, caster) {
    if (battle.ampDepth > 0) return;
    battle.ampDepth = 1;
    battle.units.forEach((a) => {
      if (!a.alive || a.side !== caster.side || a.castAmpT <= 0 || a.uid === caster.uid) return;
      const side = a.side;
      const foes = livingFront(battle, 1 - side);
      const lm = L(a.level, 1, 1.15, 1.3) * (CMB_K[a.def.combo_tag] || 1);
      const pa = powOf(a);
      if (a.id === "DG-310") {
        const t = foes.slice().sort((x, y) => powOf(y) - powOf(x))[0];
        if (t) { shoot(battle, a, t, 0, "normal"); hurtUnit(battle, t, pa * 0.6 * lm, "normal", a, true); cmbNote(battle, side, "ampTrig"); }
      } else if (a.id === "DG-407") {
        if (!caster.pilot) { const bv = SKV(a, "amp_pow"); caster.powBuff = Math.max(caster.powBuff, bv); caster.powBuffT = Math.max(caster.powBuffT, OVERRIDE_BUFF_T); floatText(battle, caster.x, caster.z, "POW+" + Math.round(bv * 100) + "%", "#ffe08a"); cmbNote(battle, side, "ampTrig"); }
      } else if (a.id === "DG-510") {
        const pool = battle.units.filter((o) => o.alive && o.side === side && !o.clone && !o.drone && !o.pilot && !o.noCharge && o.uid !== caster.uid && o.uid !== a.uid);
        if (pool.length) { const o = pool[Math.floor(rnd(battle) * pool.length)]; haste(battle, a, o, 0.16); cmbNote(battle, side, "ampTrig"); }
      } else if (a.id === "DG-606") {
        const t = nearestFront(battle, a, 1 - side, 99);
        if (t) { shoot(battle, a, t, 0, "normal"); hurtUnit(battle, t, pa * 0.45 * lm, "normal", a, true); }
        else {
          const eb = battle.bases[1 - side];
          const done = hurtBase(battle, eb, pa * 0.45 * lm, "normal", false);
          battle.bases[side].dealt += done; a.dmgBase += done; onBaseHit(battle, eb, a);
        }
        cmbNote(battle, side, "ampTrig");
      }
    });
    battle.ampDepth = 0;
  }

  // ---------------------------------------------------------------- channels and zones
  function channelTick(battle, u, dt) {
    if (u.id === "DG-302") {
      u.beamTick -= dt;
      if (u.beamTick <= 0) {
        u.beamTick = 0.5;
        livingFront(battle, 1 - u.side).forEach((o) => {
          if (Math.abs(o.z - u.z) <= 1.5) {
            hurtUnit(battle, o, powS(u) * u.beamMult, "fire", u, true);
            applyBurnUnit(battle, o, u);
          }
        });
      }
    } else if (u.id === "DG-307") {
      u.streamGap -= dt;
      if (u.streamGap <= 0 && u.streamLeft > 0) {
        u.streamGap = 0.22;
        u.streamLeft -= 1;
        const t = battle.units.find((o) => o.uid === u.streamTarget && o.alive) || nearestFront(battle, u, 1 - u.side, skillReach(u, 0.5));
        if (t) {
          t.mark = 0.6;
          t.markSide = u.side;
          t.markBy = u.uid;
          t.markV = SKV(u, "mark_v");
          const dmg = powS(u) * u.streamMult * packetMult(u, t);
          hurtUnit(battle, t, dmg, "normal", u, true);
        }
      }
    } else if (u.id === "DG-406") {
      u.barrageGap -= dt;
      if (u.barrageGap <= 0 && u.barrage > 0) {
        u.barrageGap = 0.28;
        u.barrage -= 1;
        const foes = livingFront(battle, 1 - u.side);
        if (foes.length) {
          const t = foes[Math.floor(rnd(battle) * foes.length)];
          hurtUnit(battle, t, powS(u) * 0.7, "explosion", u, true);
          splash(battle, u, t, powS(u) * 0.35, 2, "skill");
          burst(battle, t.x, t.z, "explosion");
        }
      }
    } else if (u.id === "DG-310") {
      u.chanGap -= dt;
      if (u.chanGap <= 0 && u.volleyIdx < u.volleys) {
        u.chanGap = 0.6;
        const k = u.volleyIdx;
        u.volleyIdx += 1;
        const dmg = powS(u) * L(u.level, 0.7, 0.8, 0.9);
        for (let lane = 0; lane < 3; lane++) {
          // One shell per lane per volley; successive volleys walk through the enemy fronts of that lane (highest HP first).
          const inLane = livingFront(battle, 1 - u.side).filter((o) => o.slot === lane).sort((a, b) => b.hp - a.hp);
          if (!inLane.length) continue;
          const t = inLane[k % inLane.length];
          areaDmg(battle, u, t.x, t.z, rad(u, 1.5), dmg, "explosion", false);
          battle.fx.push({ x: t.x, z: t.z, kind: "explosion", t: 0, life: 0.3 });
        }
      }
    }
  }

  function tickZones(battle, dt) {
    if (!battle.zones.length && !battle.embers.length) return;
    battle.zones = battle.zones.filter((z) => {
      z.t -= dt;
      const foes = z.side === undefined ? [] : livingFront(battle, 1 - z.side);
      if (z.kind === "pillar") {
        z.tick -= dt;
        if (z.tick <= 0) {
          z.tick += 0.5;
          areaDmg(battle, z.owner, z.x, z.z, z.r, powS(z.owner) * z.pct, "fire", true);
        }
      } else if (z.kind === "magnet") {
        foes.forEach((o) => {
          const d = Math.hypot(z.x - o.x, z.z - o.z);
          if (d <= z.pullR && z.rootT > 0) { if (!(o.root > 0)) floatText(battle, o.x, o.z - 0.5, "ตรึง " + z.rootT + " วิ", "#c9a6ff"); o.root = Math.max(o.root, z.rootT); } // v18 Root (re-armed every tick of the 1 s pull, so it lasts rootT s AFTER the pull)
          if (d > z.pullR || d < 0.05) return;
          const k = Math.min(1, dt / Math.max(0.05, z.t + dt));
          o.x += (z.x - o.x) * k;
          o.z += (z.z - o.z) * k;
        });
        if (z.t <= 0) {
          areaDmg(battle, z.owner, z.x, z.z, z.blastR, z.dmg, "explosion", false);
          burst(battle, z.x, z.z, "explosion");
        }
      } else if (z.kind === "fuse") {
        z.pts.forEach((pt) => {
          if (!pt.done && battle.time >= pt.at) {
            pt.done = true;
            areaDmg(battle, z.owner, pt.x, pt.z, z.r, z.dmg, "explosion", false);
            burst(battle, pt.x, pt.z, "explosion");
          }
        });
      } else if (z.kind === "boom") {
        const step = 14 * dt;
        const x0 = z.x;
        const sgn = z.phase === 0 ? z.dir : -z.dir;
        z.x += sgn * step;
        const lo = Math.min(x0, z.x) - 0.4, hi = Math.max(x0, z.x) + 0.4;
        const set = z.phase === 0 ? z.hitA : z.hitB;
        const mult = z.phase === 0 ? z.out : z.out * z.back;
        foes.forEach((o) => {
          if (Math.abs(o.z - z.z) <= 1.1 && o.x >= lo && o.x <= hi && set.indexOf(o.uid) < 0) {
            set.push(o.uid);
            areaDmg(battle, z.owner, o.x, o.z, rad(z.owner, 1.8), powS(z.owner) * mult, "explosion", false);
            burst(battle, o.x, o.z, "explosion");
          }
        });
        if (z.phase === 0) { z.travel += step; if (z.travel >= z.maxD) z.phase = 1; }
        else if ((z.dir > 0 && z.x <= z.x0) || (z.dir < 0 && z.x >= z.x0)) z.t = 0;
      } else if (z.kind === "wall") {
        foes.forEach((o) => {
          if (z.hit.indexOf(o.uid) >= 0) return;
          if (Math.abs(o.z - z.z) <= 1.1 && Math.abs(o.x - z.x) <= 0.6) {
            z.hit.push(o.uid);
            applyBurnUnit(battle, o, z.owner); applyBurnUnit(battle, o, z.owner);
            o.mslowV = Math.max(o.mslowV, 0.25); o.mslow = Math.max(o.mslow, 2);
          }
        });
        if (z.t <= 0) { z.cover.melted = 0; if (z.owner.wallZone === z) z.owner.wallZone = null; }
        else z.cover.melted = z.t;
      } else if (z.kind === "orbit") {
        z.ang += dt * 1.6;
        z.tick -= dt;
        if (z.tick <= 0 && z.owner.alive !== undefined) {
          z.tick += 1;
          const bx = baseX(battle.bases[z.side]);
          for (let i = 0; i < z.n; i++) {
            const a = z.ang + (i * Math.PI * 2) / z.n;
            const sx = bx + Math.cos(a) * 5, sz = Math.sin(a) * 2.2;
            let t = null, bd = 99;
            foes.forEach((o) => {
              if (Math.hypot(o.x - sx, o.z - sz) > 6) return;
              const d = Math.abs(o.x - bx);
              if (d < bd) { bd = d; t = o; }
            });
            if (t) {
              battle.shots.push({ x: sx, z: sz, tx: t.x, tz: t.z, t: 0, life: 0.2, dtype: "explosion" });
              areaDmg(battle, z.owner, t.x, t.z, z.r, z.dmg, "explosion", false);
              burst(battle, t.x, t.z, "explosion");
            }
          }
        }
      }
      return z.t > 0;
    });
    // DG-507 embers: burned (by Cinderia) enemies leave sparks; other enemy fronts stepping on one catch Burn.
    battle.embers = battle.embers.filter((e) => {
      e.t -= dt;
      livingFront(battle, 1 - e.side).forEach((o) => {
        if (o.uid !== e.from && e.hit.indexOf(o.uid) < 0 && Math.hypot(o.x - e.x, o.z - e.z) <= 0.8) { e.hit.push(o.uid); applyBurnUnit(battle, o, e.owner); }
      });
      return e.t > 0;
    });
  }
  function dropEmber(battle, u) {
    const src = u.burnSrc;
    if (!src || src.id !== "DG-507" || u.burn <= 0 || battle.embers.length >= 40) return;
    const last = battle.embers[battle.embers.length - 1];
    if (last && last.from === u.uid && Math.hypot(last.x - u.x, last.z - u.z) < 0.5) return;
    battle.embers.push({ x: u.x, z: u.z, t: SKV(src, "ember_t"), side: src.side, owner: src, from: u.uid, hit: [] });
  }

  function trapBlast(battle, u, tr) {
    const src = tr.src;
    u.healCut = Math.max(u.healCut, SKV(src, "hc")); u.healCutT = Math.max(u.healCutT, SKV(src, "hc_t"));
    livingFront(battle, u.side).forEach((o) => { if (dist(o, u) <= tr.r) applyPoison(o, tr.stacks, src); });
    battle.fx.push({ x: u.x, z: u.z, kind: "poison", t: 0, life: 0.45 });
    note(battle, "trap-blast");
  }

  // ---------------------------------------------------------------- timeout and end
  function tickTimeout(battle, dt) {
    if (battle.time < TIMEOUT) return;
    battle.drain += dt;
    const rate = 0.02 + 0.01 * Math.floor((battle.time - TIMEOUT) / 5);
    battle.bases.forEach((b) => { b.hp = Math.max(0, b.hp - b.max * rate * dt); });
  }

  function checkEnd(battle) {
    const a = battle.bases[0];
    const b = battle.bases[1];
    let apart = false;
    if (battle.time >= TIMEOUT) apart = Math.abs(a.hp / a.max - b.hp / b.max) >= TIMEOUT_GAP;
    if (a.hp <= 0 || b.hp <= 0 || battle.time >= TIMEOUT + 8 || apart) {
      battle.finished = true;
      let winner = -1;
      if (a.hp <= 0 && b.hp <= 0) winner = a.dealt === b.dealt ? -1 : a.dealt > b.dealt ? 0 : 1;
      else if (b.hp <= 0) winner = 0;
      else if (a.hp <= 0) winner = 1;
      else {
        const p0 = a.hp / a.max;
        const p1 = b.hp / b.max;
        winner = Math.abs(p0 - p1) < 0.001 ? (a.dealt === b.dealt ? -1 : a.dealt > b.dealt ? 0 : 1) : (p0 > p1 ? 0 : 1);
      }
      battle.result = { winner, playerHp: a.hp, enemyHp: b.hp, playerDealt: a.dealt, enemyDealt: b.dealt, time: battle.time };
    }
  }

  // ---------------------------------------------------------------- statuses
  function applyBurnUnit(battle, target, src) {
    if (!target || !target.alive) return;
    const pow = powOf(src);
    const add = Math.max(1, Math.round(pow * BURN_POW));
    target.burnPow = Math.max(target.burnPow, pow);
    target.burnSide = src.side;
    target.burnSrc = src;
    target.burnSlow = !!(src.battleRef && bagN(src.battleRef, src.side, "RL-2-06"));
    target.burnSlowK = src.battleRef && src.battleRef.arch ? src.battleRef.arch[src.side].res.burnSlow : 0;
    const bp = src.battleRef && src.dtype === "fire" ? ((src.battleRef.mods[src.side] || {}).burnPlus || 0) : 0;
    target.burn += add * (1 + bp + (src.permBurn || 0)); // v17: no burn cap (was 30% of source POW); permBurn = DG-205 permanent Burn power
    if (src.id === "DG-205" && src.throttle > 0) { target.burnHold = battle.time + src.throttle; note(battle, "burn-hold"); }
  }
  function applyBurnBase(base, src) {
    const pow = powOf(src);
    const add = Math.max(1, Math.round(pow * BURN_POW));
    base.burnSide = src.side;
    base.burnSlow = !!(src.battleRef && bagN(src.battleRef, src.side, "RL-2-06"));
    base.burnSlowK = src.battleRef && src.battleRef.arch ? src.battleRef.arch[src.side].res.burnSlow : 0;
    const bp = src.battleRef && src.dtype === "fire" ? ((src.battleRef.mods[src.side] || {}).burnPlus || 0) : 0;
    base.burn += add * (1 + bp + (src.permBurn || 0)); // v17: no burn cap
  }
  // Core Heat (DG-405): Burn damage dealt by that side +15% (one bonus per side, no stacking).
  // v15 Mythic DG-705 Toxaria: while she lives, her side's poison ticks deal +50% (replaces the old "poison never expires" bonus: poison is permanent for everyone in v15).
  function poisonMult(battle, side) {
    return battle.units.some((u) => u.alive && !u.clone && u.side === side && u.id === "DG-705") ? 1.5 : 1;
  }
  function burnMult(battle, side) {
    return battle.units.some((u) => u.alive && !u.clone && u.side === side && u.id === "DG-405") ? 1.15 : 1;
  }
  function applyPoison(target, stacks, src) {
    if (!target || target.isBase || !target.alive) return; // v17.2: the poison status never sticks to a base
    const pp = src.battleRef && src.dtype === "poison" ? ((src.battleRef.mods[src.side] || {}).poisonPlus || 0) : 0;
    if (src.permPoison > 0) { src.poCarry += stacks * (1 + src.permPoison); stacks = Math.floor(src.poCarry + 1e-9); src.poCarry -= stacks; } // v17 DG-105 permanent Poison power, fraction carried
    let extra = 0; // v18 DG-305 Venoma: Poison applied to an enemy that is ALREADY poisoned gets +extra stacks
    if (src.id === "DG-305" && target.poison > 0 && src.battleRef && !isOff(src.battleRef, src) && global.DigiArch) extra = Math.floor(global.DigiArch.traitVal("DG-305", "poisonExtra", src.level) + 1e-9);
    target.poison = target.poison + stacks + pp + extra;
    if (src.battleRef && src.battleRef !== undefined && global.DigiArch && src.id !== "DG-604") global.DigiArch.onPoisonApplied(src.battleRef, src, target);
    target.poisonPow = powOf(src);
    target.poisonFrom = src.id;
    target.poisonSrc = src;
    target.poisonFromLevel = src.level || 1;
    target.poisonLife = 999; // v15: no expiry (field kept for old hooks)
    target.poisonSide = src.side;
    target.poisonT = POISON_INTERVAL;
  }
  function spreadPoison(battle, dead) {
    const foes = livingFront(battle, dead.side).filter((o) => dist(o, dead) <= 4).sort((a, b) => dist(a, dead) - dist(b, dead));
    const n = SKVid(battle, dead.poisonSrc, "DG-105", "spread_n", dead.poisonFromLevel || 1, 1);
    foes.slice(0, n).forEach((next) => {
      next.poison = next.poison + dead.poison;
      next.poisonPow = dead.poisonPow;
      next.poisonFrom = "DG-105";
      next.poisonSrc = dead.poisonSrc;
      next.poisonFromLevel = dead.poisonFromLevel;
      next.poisonLife = Math.max(next.poisonLife, 4);
    });
    note(battle, "spread");
  }
  // Heals go through here: heal-cut (strongest of the debuffs), RL-2-07 corrosion (-30%) and DG-604 re-poison.
  function healUnit(battle, u, amount, from) {
    let cut = u.healCut;
    if (from && battle.curSm) amount *= battle.curSm;
    const gain = Math.max(0, Math.min(amount * (1 - cut), u.maxHp - u.hp));
    u.hp += gain;
    if (amount > 0 && u.poison > 0 && u.poisonFrom === "DG-604" && u.poisonHealT <= 0 && u.poisonSrc) {
      applyPoison(u, 2, u.poisonSrc);
      u.poisonHealT = 2;
    }
    return gain;
  }
  // Clears Burn and poison unless Serum Lock (DG-508) blocks it; a cleansed Antidote trap detonates.
  function cleanse(battle, u) {
    if (u.noCleanse > 0) { floatText(battle, u.x, u.z, "ล้างไม่ได้", "#8dff62"); return false; }
    const hadPoison = u.poison > 0;
    u.burn = 0;
    u.poison = 0;
    if (u.trap) { const tr = u.trap; u.trap = null; if (hadPoison) trapBlast(battle, u, tr); }
    return true;
  }
  function splash(battle, u, center, amount, radius, kind, dtype, burn) {
    const k = 1;
    let r = radius;
    if (kind === "skill" || kind === "basic") r = rad(u, r);
    battle.units.forEach((o) => {
      if (o.alive && o.side !== u.side && o.row === "front" && o.uid !== center.uid && dist(o, center) <= r) {
        hurtUnit(battle, o, amount * k, dtype || "explosion", u, true);
        if (burn) applyBurnUnit(battle, o, u);
      }
    });
  }
  function bounce(battle, u, first, amount) {
    let best = null;
    battle.units.forEach((o) => {
      if (o.alive && o.side !== u.side && o.row === "front" && o.uid !== first.uid && dist(o, first) <= 3) {
        if (!best || dist(o, first) < dist(best, first)) best = o;
      }
    });
    if (best) {
      hurtUnit(battle, best, amount, "poison", u, true);
      applyPoison(best, 1, u);
    }
  }
  function nova(battle, u, amount, radius, dtype) {
    livingFront(battle, 1 - u.side).forEach((o) => {
      if (dist(u, o) <= radius) {
        hurtUnit(battle, o, amount, dtype, u, true);
        if (dtype === "fire") applyBurnUnit(battle, o, u);
      }
    });
    burst(battle, u.x, u.z, dtype === "fire" ? "fire" : "explosion");
  }

  function shoot(battle, u, target, dmg, dtype) {
    battle.shots.push({ x: u.x, z: u.z, tx: target.x, tz: target.z, t: 0, life: 0.18, dtype });
  }
  function tickShots(battle, dt) {
    battle.shots.forEach((s) => { s.t += dt; });
    battle.shots = battle.shots.filter((s) => s.t < s.life);
    battle.mines = battle.mines.filter((m) => {
      if (m.popup) {
        m.t -= dt;
        if (m.t > 0) return true;
        let n = 0;
        livingFront(battle, 1 - m.side).forEach((o) => {
          if (Math.hypot(o.x - m.x, o.z - m.z) <= m.r) {
            hurtUnit(battle, o, m.dmg, "explosion", m.owner, true);
            if (m.slow) o.slow = Math.max(o.slow, 1.5);
            n += 1;
          }
        });
        burst(battle, m.x, m.z, "explosion");
        note(battle, "popup:" + n);
        return false;
      }
      if (m.trail) {
        m.t -= dt;
        livingFront(battle, 1 - m.side).forEach((o) => {
          if (Math.abs(o.x - m.x) < 1.2 && Math.abs(o.z - m.z) < 1.2) applyBurnUnit(battle, o, m.owner);
        });
        return m.t > 0;
      }
      let hit = false;
      livingFront(battle, 1 - m.side).forEach((o) => {
        if (!hit && Math.abs(o.x - m.x) < 0.7 && Math.abs(o.z - m.z) < 0.9) {
          hurtUnit(battle, o, m.dmg, "explosion", m.owner, true);
          splash(battle, m.owner, o, m.dmg * 0.5, m.r || 2, "skill");
          burst(battle, o.x, o.z, "explosion");
          hit = true;
        }
      });
      return !hit;
    });
  }
  function burst(battle, x, z, kind) {
    if (battle.fx.length > 80) return;
    battle.fx.push({ x, z, kind, t: 0, life: kind === "explosion" ? 0.35 : 0.28 });
  }
  function tickFx(battle, dt) {
    battle.fx.forEach((f) => { f.t += dt; });
    battle.fx = battle.fx.filter((f) => f.t < f.life);
    battle.floats.forEach((f) => { f.t += dt; f.y -= dt * 28; });
    battle.floats = battle.floats.filter((f) => f.t < 0.8);
  }
  // v14: damage numbers of the same colour on the same unit within 0.3 s are merged into ONE number (burn / poison ticks and multi-hits no longer stack).
  function floatText(battle, x, z, text, color) {
    const n = +text;
    if (text !== "" && !isNaN(n)) {
      for (let i = battle.floats.length - 1; i >= 0 && i >= battle.floats.length - 8; i--) {
        const f = battle.floats[i];
        if (Math.abs(f.x - x) < 0.4 && Math.abs(f.z - z) < 0.4 && f.color === color && f.t < 0.3 && !isNaN(+f.text)) { f.text = String(+f.text + n); return; }
      }
    }
    if (battle.floats.length > 60) return;
    battle.floats.push({ x, z, text, color, t: 0, y: 0 });
  }
  function note(battle, text) { if (battle.events.length < 4000) battle.events.push(text); }

  // ---------------------------------------------------------------- queries
  function livingFront(battle, side) {
    return battle.units.filter((u) => u.alive && u.side === side && u.row === "front");
  }
  function nearestFront(battle, u, side, maxD, skipUid) {
    let best = null;
    let bestD = maxD;
    battle.units.forEach((o) => {
      if (o.alive && o.side === side && o.row === "front" && o.uid !== skipUid && o.uid !== u.uid) {
        const d = dist(u, o);
        if (d < bestD) { bestD = d; best = o; }
      }
    });
    return best;
  }
  function nearestEnemyDist(battle, u) {
    const t = nearestFront(battle, u, 1 - u.side, 99);
    return t ? dist(u, t) : 99;
  }
  function lowestBack(battle, side) {
    let best = null;
    battle.units.forEach((o) => {
      if (o.alive && o.side === side && o.row === "back" && !o.clone && (!best || o.hp < best.hp)) best = o;
    });
    return best;
  }
  function highestPowBack(battle, side) {
    let best = null;
    battle.units.forEach((o) => {
      if (o.alive && o.side === side && o.row === "back" && (!best || o.pow > best.pow)) best = o;
    });
    return best;
  }
  function lowestPctFronts(battle, u, n) {
    return livingFront(battle, 1 - u.side).filter((o) => dist(u, o) <= u.range + 0.4).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp).slice(0, n);
  }
  // v16: the n enemy fronts nearest to `from` within r (skipUid excluded); used for the x2 / x4 CC target counts.
  function nearestFoes(battle, u, from, r, n, skipUid) {
    return livingFront(battle, 1 - u.side).filter((o) => o.uid !== skipUid && dist(o, from) <= r).sort((a, b) => dist(a, from) - dist(b, from)).slice(0, Math.max(0, n));
  }
  function lowestPctFront(battle, u) {
    let best = null;
    livingFront(battle, 1 - u.side).forEach((o) => {
      if (dist(u, o) <= u.range + 0.4 && (!best || o.hp / o.maxHp < best.hp / best.maxHp)) best = o;
    });
    return best;
  }
  function canHitBack(u, target) {
    if (target.row !== "back") return true;
    return (u.id === "DG-201" && u.pierce > 0) || u.id === "DG-402";
  }
  function moveSpeed(battle, u, dx, dz, d) {
    let s = u.spd * (u.slow > 0 ? 0.7 : 1) * (1 - (u.mslow > 0 ? u.mslowV : 0)) * (1 + u.padSpd);
    if (u.grav) s *= 0.85;
    return s;
  }
  function moveToward(battle, u, target, dt) {
    const dx = target.x - u.x;
    const dz = target.z - u.z;
    const d = Math.hypot(dx, dz) || 1;
    const stepLen = moveSpeed(battle, u, dx, dz, d) * dt;
    let lo = Math.min(FIELD_MIN, u.x);
    let hi = Math.max(FIELD_MAX, u.x);
    // v10 DG-201: during Backdoor she may walk back behind the enemy base to reach the back row (range 1.5).
    if (u.id === "DG-201" && u.pierce > 0) { hi = W - 0.3; lo = 0.3; }
    u.x += (dx / d) * Math.min(stepLen, d);
    u.z += (dz / d) * Math.min(stepLen, d);
    u.x = clamp(u.x, lo, hi);
    u.walkDx = dx / d; u.walkAt = battle.time; // v16: facing is decided in tickFacing (walk direction first, then target)
    if (u.burn > 0 && u.burnSrc && u.burnSrc.id === "DG-507") dropEmber(battle, u);
  }
  function rnd(battle) { return battle.rng(); }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
  function distTo(u, t) { return Math.hypot(u.x - t.x, u.z - t.z); }
  function baseX(base) { return sideX(base.side, BASE_X); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function colorOf(dtype) {
    if (dtype === "fire") return "#ff9a3c";
    if (dtype === "poison") return "#8dff62";
    if (dtype === "explosion") return "#ffe08a";
    return "#ffffff";
  }

  function simulate(player, enemy, opts) {
    const battle = createBattle(player, enemy, opts);
    let guard = 0;
    while (!battle.finished && guard < 2000) {
      step(battle, 0.05);
      guard += 1;
    }
    const r = battle.result || { winner: 0, playerHp: battle.bases[0].hp, enemyHp: battle.bases[1].hp, playerDealt: 0, enemyDealt: 0, time: battle.time };
    r.battle = battle;
    return r;
  }

  const INTERNAL = { pickTarget, SKV, cdCut, cdPct, castBase, applyMaxHp, adjacentAllies, addShield, floatText, kill, powOf, applyBurnUnit, applyPoison, nearestFront, areaDmg, rad, burst, livingFront, shoot, hurtUnit, cast, reviveNow, healUnit, lowestBack, densestFront, respawn, note, oppositeOf, isOff, ulvMult, doRepeats };
  // v18 Job B: constants the unit appendix glossary prints (read live, never typed there).
  const GLOSS = { BURN_TICK, BURN_POW, BURN_DECAY, POISON_TICK, POISON_INTERVAL, MARK_EXPLOSION, SCORCH_DUR, RESPAWN_MIN, MARK_DEATH_POW, MARK_DEATH_R, TIMEOUT_GAP, FRONT_MULT, GARRISON, TIMEOUT, BASE_START, BASE_GROWTH };
  global.DigiCombat = { GLOSS, GARRISON, DEATH_COST, COVER_R, NEAR_COVER, COVER_DR, BASE_START, BASE_STEP, BASE_GROWTH, baseFor, FRONT_MULT, TIMEOUT, W, LANE_Z, BACK_X, BASE_X, FRONT_X,
    MAX_UNITS, HASTE_CAP, reviveNow, smOf, teamShield, CMB_K, SKV, skillLvFmt, skillLvRows, get I() { return INTERNAL; }, sideX, slotPos, createBattle, step, simulate, levelMult, ulvMult, unitMult, ULV_IDS, FIRST_LIFE, RESPAWN_GROW, ARENAS, getArena, RELIC_UNIQUE, relicCounts, mulberry, powOf, dmgReduction, hurtUnit, makeBase };
})(typeof window !== "undefined" ? window : globalThis);
