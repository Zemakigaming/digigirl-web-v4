/* Digigirl v14 archetype engine: pure logic (no DOM). Reads js/archdata.js. Battle hooks are called from js/combat.js (A.*), run hooks from js/run.js.
   Every trait that fires increments battle.arch[side].fired[key] (battle) or st.archFired[key] (run) so tests can prove each trigger works. */
(function (global) {
  const D = global.DigiArchData;
  const A = {};
  const I = () => global.DigiCombat.I;
  const TR = D.TRAITS;
  const val = (tr, level) => D.lv(tr.v, level);
  const key = (id, i) => id + "#" + i;

  A.archOf = (id) => (TR[id] ? TR[id].a : null);
  A.roleOf = (id) => (TR[id] ? TR[id].r : null);
  A.traits = (id) => (TR[id] ? TR[id].t : []);
  A.abilityText = (id, level) => A.traits(id).map((t) => D.text(t, level)).join(" · ");
  A.abilityTextEn = (id, level) => A.traits(id).map((t) => D.textEn(t, level)).filter(Boolean).join(" "); // v18: English trait text (archdata `en` / `en4` templates); empty for units without a passive (units.json no_passive_en)
  A.archInfo = (aid) => D.ARCHS.find((a) => a.id === aid) || null;
  A.tagsOf = (u) => { const t = TR[u.id]; const out = t ? [t.a] : []; (u.tags || []).forEach((x) => { if (out.indexOf(x) < 0) out.push(x); }); return out; };

  // ------------------------------------------------------------------ highlight relations (prep screen)
  // E feeds F and P of the same archetype, F feeds P. "feeds" = what the hovered unit gives to; "fedBy" = what it receives from.
  A.relation = function (hoverId, otherId, otherTags) {
    const h = TR[hoverId], o = TR[otherId];
    if (!h || !o || hoverId === otherId) return null;
    const ha = h.a, oa = o.a;
    const sameArch = ha === oa || (otherTags && otherTags.indexOf(ha) >= 0);
    if (!sameArch || ha === "myth") return null;
    const rank = { E: 0, F: 1, P: 2 };
    if (rank[h.r] < rank[o.r]) return "feeds";
    if (rank[h.r] > rank[o.r]) return "fedBy";
    return "peer";
  };
  A.roleCounts = function (units) {
    const out = {};
    units.forEach((u) => {
      const t = TR[u.id];
      if (!t) return;
      const o = (out[t.a] = out[t.a] || { E: 0, F: 0, P: 0 });
      o[t.r] += 1;
      (u.tags || []).forEach((x) => { if (x !== t.a) { const q = (out[x] = out[x] || { E: 0, F: 0, P: 0 }); q[t.r] += 1; } });
    });
    return out;
  };

  // ------------------------------------------------------------------ run-level (prep) queries
  function boardUnits(st) { return (st.board || []).filter(Boolean); }
  // v18: the old shop-rank trait (DG-107) is gone; rank comes from the round, events, relic RL-2-13 and commander C12 only (run.js).
  A.traitVal = (id, e, level) => { const t = A.traits(id).find((x) => x.e === e); return t ? val(t, level) : 0; }; // value of the first trait with effect e at a level (combat hooks)
  A.noTierMax = function (st) {
    let m = 0;
    boardUnits(st).forEach((u) => A.traits(u.id).forEach((t) => { if (t.e === "noTier") m = Math.max(m, val(t, u.level)); }));
    return m;
  };
  A.fastMergeSpecies = (id) => A.traits(id).some((t) => t.e === "fastMerge");
  const BATTLE_CELLS_ADJ = (a, b) => {
    const ga = a < 6 ? Math.floor(a / 3) : 2 + Math.floor((a - 6) / 3), gb = b < 6 ? Math.floor(b / 3) : 2 + Math.floor((b - 6) / 3);
    const sa = a % 3, sb = b % 3;
    return (ga === gb && Math.abs(sa - sb) === 1) || (sa === sb && Math.abs(ga - gb) === 1);
  };
  A.cellAdjacent = BATTLE_CELLS_ADJ;
  A.cellGcol = (c) => (c < 6 ? Math.floor((c % 6) / 3) : 2 + Math.floor((c % 6) / 3));

  // perm helper: adds to ref.perm (v17: no per-source cap; percent values stored as fractions).
  function permAdd(ref, field, amount, srcKey) {
    ref.perm = ref.perm || { pow: 0, hp: 0, haste: 0, fr: 0, sell: 0, k: {} };
    const p = ref.perm; p.k = p.k || {};
    let add = amount; // v17: no per-source cap (the old capFrac argument is gone)
    // v16 Batomon CD rule: no +150% permanent cooldown-speed cap any more (diminishing returns come from CD / (1 + speed)).
    if (add <= 0) return 0;
    p.k[srcKey] = (p.k[srcKey] || 0) + add;
    p[field] = (p[field] || 0) + add;
    return add;
  }
  A.permAdd = permAdd;
  function fired(st, k) { st.archFired = st.archFired || {}; st.archFired[k] = (st.archFired[k] || 0) + 1; }

  const laneOf = (c) => c % 3;
  // Run hooks: info = { rng, giveRelic(stage), sellId, gainedRelics, round }
  // Returns { gold, notes }. Unit gold is uncapped (v17).
  A.runHook = function (st, trig, info) {
    info = info || {};
    const out = { gold: 0, notes: [] };
    const byId = info.byId || {};
    const boardCells = () => (st.board || []);
    // handle(u, cell, t, i, trig, replay): replay = the trait is re-run by DG-204 after a LOST round (no streak, no gold, no win counter of the run)
    const handle = (u, cell, t, i, trig, replay) => {
      const v = t.v ? val(t, u.level) : 0;
      const k = key(u.id, i);
      switch (t.e) {
        case "relic": {
          if (trig === "W") { u.wc = (u.wc || 0) + 1; if (u.wc % val({ v: t.every }, u.level) !== 0) return; }
          const stage = val({ v: t.s }, u.level);
          if (info.giveRelic && info.giveRelic(stage)) { fired(st, k); out.notes.push(D.text(t, u.level)); }
          break;
        }
        case "permHaste": {
          const targets = [];
          boardCells().forEach((o, c2) => { if (o && (c2 === cell || (trig === "W" && laneOf(c2) === laneOf(cell)))) targets.push(o); });
          targets.forEach((o) => { permAdd(o, "haste", v / 100, k); });
          fired(st, k);
          break;
        }
        case "permPowLane": { // v18 DG-107 Linkxia: win a round -> every OTHER unit in her lane (same column index of the board grid) gets POW +v% permanently
          boardCells().forEach((o, c2) => { if (o && o !== u && laneOf(c2) === laneOf(cell)) permAdd(o, "pow", v / 100, k); });
          fired(st, k);
          break;
        }
        case "permPowTeam": {
          boardCells().forEach((o) => { if (o) permAdd(o, "pow", v / 100, k); });
          fired(st, k);
          break;
        }
        case "streakExtra": {
          if (replay) break; // a replayed win must not touch the streak
          u.sw = (u.sw || 0) + 1;
          if (u.sw % v === 0) { st.streak = (st.streak || 0) + 1; fired(st, k); }
          break;
        }
        case "permPow": {
          if (trig === "RG") { const n = Math.max(1, info.gainedRelics || 1); permAdd(u, "pow", n * v / 100, k); fired(st, k); }
          else if (trig === "SL") { permAdd(u, "pow", v / 100, k); fired(st, k); }
          break;
        }
        case "gold": {
          if (trig === "SL" && info.sellUnit === u) return; // "ขายยูนิตตัวอื่น"
          out.gold += v; fired(st, k);
          break;
        }
        case "sellGrow": { permAdd(u, "sell", v, k, 12); fired(st, k); break; }
        // ---- v17 B2 progression traits
        case "lvBonusWin": { u.lvBonus = (u.lvBonus || 0) + v; fired(st, k); out.notes.push("เลเวล +" + v); break; }
        case "permHpCheap": {
          boardCells().forEach((o) => { if (o && (o === u || (byId[o.id] && byId[o.id].tier <= 2))) permAdd(o, "hp", v / 100, k); });
          fired(st, k);
          break;
        }
        case "replayWin": {
          if (trig !== "L") break;
          boardCells().forEach((o, c2) => {
            if (!o || c2 === cell || !A.cellAdjacent(cell, c2)) return;
            A.traits(o.id).forEach((t2, i2) => { if (t2.g === "W") for (let n = 0; n < v; n++) handle(o, c2, t2, i2, "W", true); });
          });
          fired(st, k);
          out.notes.push("ส่งต่อปลอบใจ x" + v);
          break;
        }
        case "permPoison": { // Arena AI decks that did not fight this round still "start a battle" once per round (their Poison power grows like a real deck's)
          if (trig === "BS") { permAdd(u, "poison", v / 100, k); fired(st, k); }
          break;
        }
        case "permPowBuyType": {
          const d = info.def;
          if (!d) break;
          const mine = o_type(u, byId);
          if (mine && mine === d.type_key) { permAdd(u, "pow", v / 100, k); fired(st, k); }
          break;
        }
        case "permPowBuyLives": {
          const lost = Math.max(0, info.lost || 0);
          if (lost > 0) { permAdd(u, "pow", v * lost / 100, k); fired(st, k); }
          break;
        }
        default: break;
      }
    };
    boardCells().forEach((u, cell) => {
      if (!u) return;
      A.traits(u.id).forEach((t, i) => { if (t.g === trig || (trig === "BS" && t.g === "S" && t.e === "permPoison")) handle(u, cell, t, i, trig, false); });
    });
    return out;
  };
  function o_type(u, byId) { return u.typeKey || (byId[u.id] && byId[u.id].type_key) || null; }
  // Number of streak protections available (L trigger "streakKeep"), per run.
  A.streakKeeps = function (st) {
    let n = 0;
    boardUnits(st).forEach((u) => A.traits(u.id).forEach((t) => { if (t.e === "streakKeep") n += val(t, u.level); }));
    return n;
  };

  // ------------------------------------------------------------------ pre-battle entries (temporary level-ups)
  // cells: array(12) of run units. Returns entries for combat.createBattle.
  A.buildEntries = function (cells, byId, cellPos, mods) {
    const lvl = cells.map((u) => (u ? u.level : 0));
    cells.forEach((u, c) => {
      if (!u) return;
      A.traits(u.id).forEach((t) => {
        if (t.e !== "lvUp") return;
        const n = val(t, u.level);
        const g = A.cellGcol(c), s = c % 3;
        // "ahead" = same lane, lower grid column (toward the front)
        const ahead = [];
        cells.forEach((o, c2) => { if (o && c2 !== c && c2 % 3 === s && A.cellGcol(c2) < g && (!t.maxTier || (byId[o.id] && byId[o.id].tier <= t.maxTier))) ahead.push({ c2, g: A.cellGcol(c2) }); }); // v16: t.maxTier - only allies up to that tier can be lifted
        ahead.sort((a, b) => b.g - a.g);
        ahead.slice(0, n).forEach((x) => { if (lvl[x.c2] < 2) lvl[x.c2] = 2; }); // v15 outlier pass: temporary level-up now stops at LV2 (was LV3: a free LV3 every fight was the main cause of the lv3 archetype outlier, notes/audit_v15/lv3_ablate/)
      });
    });
    const out = [];
    cells.forEach((u, c) => {
      if (!u) return;
      const p = cellPos(c);
      out.push({ def: byId[u.id], level: lvl[c], row: p.row, col: p.col, slot: p.lane, cell: c, ref: u, tempLv: lvl[c] > u.level, typeKey: u.typeKey });
    });
    return out;
  };

  // ------------------------------------------------------------------ battle engine
  function newSide() { return { res: { relic: 0, lux: 0, lv3: 0, burnSlow: 0, poisonDur: 0, boomR: 0, shieldMult: 0 }, fired: {}, boomN: 0, deaths: 0, respawns: 0, kills: 0, stacks: {}, gains: { relics: [], gold: 0 }, teamStack: 0, feather: 0 }; }
  function fire(battle, side, k) { const f = battle.arch[side].fired; f[k] = (f[k] || 0) + 1; battle.arch.total = (battle.arch.total || 0) + 1; }
  function team(battle, side) { return battle.units.filter((o) => o.alive && o.side === side && !o.clone && !o.drone); }
  function addPct(u, f, x) { u[f] = (u[f] || 0) + x; }
  function permFor(u) { if (!u.ref) u.ref = { id: u.id, level: u.level, perm: { pow: 0, hp: 0, haste: 0, fr: 0, sell: 0, k: {} } }; return u.ref; }
  function applyPerm(u, field, amount, k) {
    const got = isTempKey(k) ? (amount > 0 ? amount : 0) : permAdd(permFor(u), field, amount, k); // v18: a trait copied by DG-701 never writes the run-persistent store
    if (got <= 0) return 0;
    if (field === "pow") u.relicPow += got;
    else if (field === "hp") { u.hpBonus += got; I().applyMaxHp(u, false); }
    else if (field === "haste") u.permHaste = (u.permHaste || 0) + got;
    else if (field === "fr") u.archFr = (u.archFr || 0) + got;
    else if (field === "poison") u.permPoison = (u.permPoison || 0) + got;
    else if (field === "burn") u.permBurn = (u.permBurn || 0) + got;
    else if (field === "repeat") u.repMeter = (u.repMeter || 0) + got;
    return got;
  }

  function countFor(battle, u, per) {
    const S = battle.arch[u.side], ctx = (battle.ctx && battle.ctx[u.side]) || {};
    const mates = team(battle, u.side).filter((o) => o.uid !== u.uid);
    switch (per) {
      case "relic": return (ctx.relicN || 0) + S.res.relic;
      case "haste10": return Math.max(0, team(battle, u.side).reduce((a, o) => a + (o.permHaste || 0), 0) / 0.1);
      case "ally4": return Math.min(mates.length + S.res.lux, mates.filter((o) => o.def.tier >= 4).length + S.res.lux);
      case "ally5": return mates.filter((o) => o.def.tier >= 5).length + Math.floor(S.res.lux / 2);
      case "lv3": { const lv3 = mates.filter((o) => o.level >= 3).length; const lv2 = mates.filter((o) => o.level === 2).length; return lv3 + Math.min(S.res.lv3, lv2); }
      case "gold10": return Math.floor((ctx.gold || 0) / 10);
      case "streak": return ctx.streak || 0;
      case "foeBurning": return battle.units.filter((o) => o.alive && o.side !== u.side && !o.clone && o.burn > 0).length + (battle.bases[1 - u.side].burn > 0 ? 1 : 0);
      case "foePoisoned": return battle.units.filter((o) => o.alive && o.side !== u.side && !o.clone && o.poison > 0).length;
      case "foeMarked": return battle.units.filter((o) => o.alive && o.side !== u.side && !o.clone && o.tmark > 0 && o.tmarkSide === u.side).length;
      case "allyShielded": return mates.filter((o) => o.shield > 0 || o.shield2 > 0).length;
      default: return 0;
    }
  }
  function adjOf(battle, u) { return I().adjacentAllies(battle, u); }
  A.gainPerm = applyPerm;
  const off = (battle, u) => I().isOff(battle, u);
  // v18 DG-701 Omnichroma: traits copied from the highest-rank enemy live in u.gained (a sparse array indexed 100+j, so their keys "id#100+" never collide with the unit's own).
  // Every numeric per-level array of a copy is frozen to the value of the ENEMY's level (4 equal entries -> the same at every Omnichroma level, LV4 included).
  // Copies are per-fight only: applyPerm / lvBonusKO skip the run-persistent store for keys #100+.
  const trs = (u) => (u.gained ? u.gainedAll : A.traits(u.id));
  const isTempKey = (k) => typeof k === "string" && /#1\d\d$/.test(k);
  function freezeTrait(t, level) {
    const c = Object.assign({}, t);
    Object.keys(c).forEach((f) => { const x = c[f]; if (Array.isArray(x) && x.length && x.every((y) => typeof y === "number")) { const y = D.lv(x, level); c[f] = [y, y, y, y]; } });
    c.copied = true;
    return c;
  }
  function copyTraits(battle, u) { // highest rank (tier) first, tie: higher POW; units without a trait are skipped; none at all -> nothing
    const foes = battle.units.filter((o) => o.side !== u.side && !o.clone && !o.drone && A.traits(o.id).length > 0)
      .sort((a, b) => b.def.tier - a.def.tier || I().powOf(b) - I().powOf(a));
    const top = foes[0];
    if (!top) return null;
    const all = A.traits(u.id).slice();
    A.traits(top.id).forEach((t, j) => { all[100 + j] = freezeTrait(t, top.level || 1); });
    u.gained = true; u.gainedAll = all; u.gainedFrom = top.id;
    I().floatText(battle, u.x, u.z, "ก๊อปติดตัว " + top.def.th, "#ff5ad9");
    fire(battle, u.side, key(u.id, 100));
    return top;
  }
  // DG-605 Echo Anchor: the ally directly behind her (same lane, next column) gets its battle-start / while-fighting trait numbers multiplied.
  function ampOf(battle, u) {
    let a = 1;
    if (u.id === "DG-605") return 1;
    battle.units.forEach((o) => {
      if (o.alive && !o.clone && !o.drone && o.side === u.side && o.id === "DG-605" && o.slot === u.slot && u.gcol === o.gcol + 1 && !off(battle, o)) {
        A.traits("DG-605").forEach((t) => { if (t.e === "echoAnchor") a += val(t, o.level) / 100; });
      }
    });
    return a;
  }
  const AMPABLE = { powPer: 1, frPer: 1, hpPer: 1, shieldPer: 1, shieldSelfAdj: 1, res: 1, startPoison: 1 };

  A.battleStart = function (battle, opts) {
    battle.arch = [newSide(), newSide()];
    battle.ctx = [(opts && opts.ctx && opts.ctx[0]) || { relicN: 0, streak: 0, gold: 0 }, (opts && opts.ctx && opts.ctx[1]) || { relicN: 0, streak: 0, gold: 0 }];
    // default relicN from the bag lists when no ctx was given
    [opts && opts.playerRelics, opts && opts.enemyRelics].forEach((l, s) => { if (battle.ctx[s].relicN === undefined) battle.ctx[s].relicN = (l || []).length; });
    battle.units.forEach((u) => {
      u.tags = A.tagsOf({ id: u.id, tags: u.ref && u.ref.tags });
      u.live = [];
      u.archPow = u.archPow || 0; u.archFr = u.archFr || 0; u.archHaste = u.archHaste || 0; u.archPowAbs = 0; u.archPowLive = 0; u.archFrLive = 0;
      u.permHaste = u.permHaste || 0;
    });
    // pass 0 (v18): DG-701 copies the passive trait of the highest-rank enemy (before any trait runs)
    battle.units.forEach((u) => { if (u.id === "DG-701" && !u.clone && !u.drone && !off(battle, u)) A.traits(u.id).forEach((t) => { if (t.e === "copyTrait") copyTraits(battle, u); }); });
    // pass 1: resource feeders
    battle.units.forEach((u) => {
      if (u.clone || u.drone) return;
      trs(u).forEach((t, i) => {
        if (t.g === "S" && t.e === "res") { battle.arch[u.side].res[t.key] += val(t, u.level) * ampOf(battle, u); fire(battle, u.side, key(u.id, i)); }
      });
    });
    // pass 2: everything else at battle start
    battle.units.slice().forEach((u) => {
      if (u.clone || u.drone) return;
      trs(u).forEach((t, i) => {
        const k = key(u.id, i);
        if (t.g === "live") { u.live.push({ t, i }); return; }
        if (t.g === "T") { u.tT = 0; return; }
        if (t.e === "multicast" && t.g === "AC") { const ts = adjOf(battle, u); ts.forEach((o) => applyPerm(o, "haste", 0.2, k)); if (ts.length) fire(battle, u.side, k); return; }
        if (t.g === "P") { u.perT = u.perT || {}; u.perT[i] = (t.p ? D.lv(t.p, u.level) : 5); return; }
        if (t.g !== "S" || t.e === "res") return;
        if (!u.alive && t.e !== "mythRelic") return;
        const v = (t.v ? val(t, u.level) : 0) * (AMPABLE[t.e] ? ampOf(battle, u) : 1);
        const S = battle.arch[u.side];
        switch (t.e) {
          // v17 B2 battle-start traits
          case "permPoison": { if (applyPerm(u, "poison", v / 100, k) > 0) { fire(battle, u.side, k); I().floatText(battle, u.x, u.z, "พิษแรง +" + v + "%", "#8dff62"); } break; }
          case "hasteFire": {
            const n = team(battle, u.side).filter((o) => o.uid !== u.uid && o.dtype === "fire" && o.id !== "DG-108").length;
            if (n > 0) { u.archHaste += n * v / 100; u.hasteFireN = n; fire(battle, u.side, k); I().floatText(battle, u.x, u.z, "CD +" + Math.round(n * v) + "%", "#ff8a3c"); }
            break;
          }
          case "firstLife": { fire(battle, u.side, k); break; }
          // v15 DG-201: battle start, every living enemy FRONT unit gets {v} poison stacks (poison is permanent in v15, so this opens the poison engine).
          case "startPoison": { const ts = livingFoes(battle, u).filter((o) => o.row === "front"); ts.forEach((o) => I().applyPoison(o, v, u)); if (ts.length) fire(battle, u.side, k); break; }
          case "powPer": { const n = countFor(battle, u, t.per); const x = v * n; if (n > 0) { u.archPow += x / 100; fire(battle, u.side, k); } break; }
          case "frPer": { const n = countFor(battle, u, t.per); const x = v * n; if (n > 0) { u.archFr += x / 100; fire(battle, u.side, k); } break; }
          case "hpPer": {
            const n = countFor(battle, u, t.per); const x = v * n;
            if (n > 0) { u.hpBonus += x / 100; I().applyMaxHp(u, true); fire(battle, u.side, k); if (u.id === "DG-507" && (battle.ctx[u.side].streak || 0) >= 3) u.skillCd = Math.min(u.skillCd, u.cd * 0.7); }
            break;
          }
          case "shieldPer": {
            const n = countFor(battle, u, t.per); const x = v * n;
            if (n > 0) { team(battle, u.side).forEach((o) => I().addShield(o, o.maxHp * x / 100, 0, true)); fire(battle, u.side, k); }
            break;
          }
          case "shieldSelfAdj": { [u].concat(adjOf(battle, u)).forEach((o) => I().addShield(o, o.maxHp * v / 100, 0, true)); fire(battle, u.side, k); break; }
          case "permHaste": { const ts = t.w === "adj" ? adjOf(battle, u) : [u]; ts.forEach((o) => applyPerm(o, "haste", v / 100, k)); if (ts.length) fire(battle, u.side, k); break; }
          case "permLv3": {
            const ts = team(battle, u.side).filter((o) => o.level >= 3); // v15 fix: was "|| o.tempLv" - any temporary level-up (even LV1->LV2 from DG-307) earned PERMANENT LV3 stats
            ts.forEach((o) => { applyPerm(o, "pow", v / 100, k); applyPerm(o, "hp", v / 100, k + "h"); });
            if (ts.length) fire(battle, u.side, k);
            break;
          }
          case "sac": {
            const cand = adjOf(battle, u).filter((o) => o.def.tier < 7).sort((a, b) => a.def.tier - b.def.tier || a.def.cost - b.def.cost);
            const o = cand[0];
            if (o) { I().floatText(battle, o.x, o.z, "เสียสละ", "#c9a6ff"); I().kill(battle, o, null); u.archPow += v / 100; S.sacs = (S.sacs || 0) + 1; fire(battle, u.side, k); }
            break;
          }
          case "copyTrait": break; // handled in pass 0 (copyTraits)
          case "mythRelic": {
            const n = Math.min(v, team(battle, u.side).filter((o) => o.def.tier >= 5 && o.uid !== u.uid).length);
            for (let c = 0; c < n; c++) S.gains.relics.push(4); // v16: old stage 3 = new tier 4
            if (n) fire(battle, u.side, k);
            break;
          }
          default: break;
        }
      });
    });
    // commander / run mods (start shield) handled by combat; Mythic 706 team explosion radius
    battle.units.forEach((u) => { if (u.id === "DG-706" && !u.clone) battle.arch[u.side].res.boomR += 40; });
  };

  // ---- triggers during the fight
  function eachTrait(battle, side, g, fn) {
    battle.units.forEach((u) => {
      if (u.side !== side || u.clone || u.drone || off(battle, u)) return;
      trs(u).forEach((t, i) => { if (t.g === g) fn(u, t, i); });
    });
  }
  function livingFoes(battle, u) { return battle.units.filter((o) => o.alive && o.side !== u.side && !o.clone && !o.drone); }
  function frontFoes(battle, u) { return I().livingFront(battle, 1 - u.side); }
  function isAdjacentTo(battle, a, b) { return a.uid !== b.uid && a.side === b.side && ((a.gcol === b.gcol && Math.abs(a.slot - b.slot) === 1) || (a.slot === b.slot && Math.abs(a.gcol - b.gcol) === 1)); }

  A.onCast = function (battle, c) {
    if (c.clone || c.drone || battle.archDepth > 0) return;
    battle.archDepth = 1;
    const side = c.side;
    eachTrait(battle, side, "C", (u, t, i) => {
      if (u.uid !== c.uid || !u.alive) return;
      const v = val(t, u.level), k = key(u.id, i);
      switch (t.e) {
        case "burnLane": { frontFoes(battle, u).filter((o) => o.slot === u.slot).forEach((o) => { for (let n = 0; n < v; n++) I().applyBurnUnit(battle, o, u); }); fire(battle, side, k); break; }
        case "poisonLane": { const ts = livingFoes(battle, u).filter((o) => o.slot === u.slot && o.poison > 0); ts.forEach((o) => I().applyPoison(o, v, u)); if (ts.length) fire(battle, side, k); break; }
        case "boomNear": { const t0 = I().nearestFront(battle, u, 1 - side, 99); if (t0) { I().areaDmg(battle, u, t0.x, t0.z, I().rad(u, 2), I().powOf(u) * v / 100, "explosion", false); I().burst(battle, t0.x, t0.z, "explosion"); fire(battle, side, k); } break; }
        case "shieldFront": { team(battle, side).filter((o) => o.row === "front" && !(o.shield > 0 || o.shield2 > 0)).forEach((o) => I().addShield(o, o.maxHp * v / 100, 0, true)); fire(battle, side, k); break; }
        case "permPow": { if (applyPerm(u, "pow", v / 100, k) > 0) fire(battle, side, k); break; }
        case "shieldStack": { I().addShield(u, u.maxHp * v / 100, 0, true); I().floatText(battle, u.x, u.z, "โล่ +" + v + "%", "#ffb347"); fire(battle, side, k); break; }
        case "shieldTopAdj": {
          const ts = adjOf(battle, u);
          ts.forEach((o) => { const want = o.maxHp * v / 100, cur = (o.shield || 0) + (o.shield2 || 0); if (want > cur) I().addShield(o, want - cur, 0, true); });
          if (ts.length) { I().floatText(battle, u.x, u.z, "เติมโล่ " + v + "%", "#8ecbff"); fire(battle, side, k); }
          break;
        }
        case "mythDetonate": {
          const fs = livingFoes(battle, u).filter((o) => o.row === "front" || true);
          fs.forEach((o) => { o.tmark = Math.max(o.tmark, 4); o.tmarkSide = side; });
          fs.forEach((o) => { if (o.alive) I().areaDmg(battle, u, o.x, o.z, I().rad(u, 3), I().powOf(u) * v / 100 / Math.max(1, fs.length * 0.5), "explosion", false); o.tmark = 0; });
          I().burst(battle, u.x, u.z, "explosion"); fire(battle, side, k);
          break;
        }
        default: break;
      }
    });
    eachTrait(battle, side, "AC", (u, t, i) => {
      if (!u.alive) return;
      const k = key(u.id, i), v = t.v ? val(t, u.level) : 0;
      switch (t.e) {
        case "cdCut": { if (isAdjacentTo(battle, u, c) && !c.noCharge) { // v17 loop fix: casts of other charge-givers do not trigger it (two DG-506 ping-ponged charge down to the 0.1 s floor at LV4)
  I().cdCut(u, v, 0.05, true); fire(battle, side, k); I().floatText(battle, u.x, u.z, "ชาร์จ +" + v + " วิ", "#9be7ff"); } break; } // v17: DG-506 (one of the 2 seconds-givers: 0.75 / 1.5 / 3 s, LV4 6 s); it charges ITSELF
        case "shotLow": { if (c.uid !== u.uid && c.level >= 3) { const t0 = frontFoes(battle, u).slice().sort((a, b) => a.hp - b.hp)[0]; if (t0) { I().shoot(battle, u, t0, 0, u.dtype); I().hurtUnit(battle, t0, I().powOf(u) * v / 100, u.dtype, u, true); fire(battle, side, k); } } break; }
        case "catchCast": {
          if (c.uid !== u.uid && c.dtype === "poison" && isAdjacentTo(battle, u, c) && !(u.catchT > 0) && u.alive && !u.pilot && u.silence <= 0) {
            u.catchT = D.lv(t.gate, u.level);
            I().floatText(battle, u.x, u.z, "ต่อยอดเชื้อ!", "#8dff62");
            I().cast(battle, u); fire(battle, side, k); // free cast: no triggers, no charge, CD untouched
          }
          break;
        }
        case "hasteCaster": { if (c.uid !== u.uid && c.dtype === "fire" && c.id !== "DG-607") { c.archHaste += v / 100; I().floatText(battle, c.x, c.z, "CD +" + v + "%", "#ff8a3c"); fire(battle, side, k); } break; }
        case "burnBurning": { if (c.uid !== u.uid) { const t0 = livingFoes(battle, u).filter((o) => o.burn > 0).sort((a, b) => a.hp - b.hp)[0]; if (t0) { for (let n = 0; n < v; n++) I().applyBurnUnit(battle, t0, u); fire(battle, side, k); } } break; }
        case "multicast": {
          if (c.uid !== u.uid && isAdjacentTo(battle, u, c) && !(u.mcT > 0) && c.alive && !c.pilot) {
            u.mcT = 4; battle.archDepth = 2;
            I().floatText(battle, c.x, c.z, "ซ้ำฟรี!", "#ff5ad9");
            I().cast(battle, c); fire(battle, side, k);
          }
          break;
        }
        default: break;
      }
    });
    battle.archDepth = 0;
  };

  A.onDeath = function (battle, u, src, flags) {
    if (u.clone || u.drone) return;
    const side = u.side;
    const S = battle.arch[side];
    S.deaths += 1;
    if (src && src.side !== side) battle.arch[src.side].kills += 1;
    // v17 B2 KO payoffs: own KO (D), this-or-ally KO (DG-205), any KO on either side (AK)
    trs(u).forEach((t, i) => {
      if (t.g !== "D" || off(battle, u)) return;
      const v = val(t, u.level), k = key(u.id, i);
      if (t.e === "permRepeat") { if (applyPerm(u, "repeat", v / 100, k) > 0) { fire(battle, side, k); I().floatText(battle, u.x, u.z, "ซ้ำฟรี +" + v + "%", "#ff5ad9"); } }
      else if (t.e === "lvBonusKO" && !isTempKey(k)) { const r = permFor(u); r.lvBonus = (r.lvBonus || 0) + v; fire(battle, side, k); I().floatText(battle, u.x, u.z, "เลเวล +" + v, "#ffd166"); }
    });
    battle.units.forEach((o) => {
      if (o.side !== side || o.clone || o.drone || !(o.alive || o.uid === u.uid) || off(battle, o)) return;
      trs(o).forEach((t, i) => {
        if (t.e !== "permBurnKO") return;
        const v = val(t, o.level), k = key(o.id, i);
        if (applyPerm(o, "burn", v / 100, k) > 0) { fire(battle, side, k); if (o.alive) I().floatText(battle, o.x, o.z, "Burn +" + v + "%", "#ff8a3c"); }
      });
    });
    battle.units.forEach((o) => {
      if (!o.alive || o.clone || o.drone || off(battle, o)) return;
      trs(o).forEach((t, i) => {
        if (t.g !== "AK") return;
        const v = val(t, o.level), k = key(o.id, i);
        if (t.e === "permPowKO" && applyPerm(o, "pow", v / 100, k) > 0) { fire(battle, o.side, k); I().floatText(battle, o.x, o.z, "POW +" + v + "%", "#8dff62"); }
      });
    });
    // allies of the dead
    eachTrait(battle, side, "AD", (o, t, i) => {
      if (!o.alive || o.uid === u.uid) return;
      const v = val(t, o.level), k = key(o.id, i);
      switch (t.e) {
        case "shieldAll": team(battle, side).forEach((x) => I().addShield(x, x.maxHp * v / 100, 0, true)); fire(battle, side, k); break;
        case "copyFallen": { if (!u.pilot) { const gain = I().powOf(u) * v / 100; o.archPowAbs += gain; fire(battle, side, k); I().floatText(battle, o.x, o.z, "ก๊อป POW +" + Math.round(gain), "#ffb347"); } break; }
        case "powStack": { const n = (S.stacks[k + o.uid] || 0); { S.stacks[k + o.uid] = n + 1; o.archPow += v / 100; fire(battle, side, k); frontFoes(battle, o).forEach((f) => I().applyBurnUnit(battle, f, o)); I().floatText(battle, o.x, o.z, "POW+" + v + "%", "#c9a6ff"); } break; }
        case "mythRevive": {
          if (!u.mythSaved && !u.pilot) { u.mythSaved = true; I().reviveNow(battle, u, v); fire(battle, side, k); I().floatText(battle, u.x, u.z, "ชุบ!", "#ff5ad9"); }
          break;
        }
        default: break;
      }
    });
    // run flag: Phoenix Pact (event Grave Shrine) - every unit's first death of the fight revives at once
    { const M = battle.mods[side] || {}; if (M.phoenix && u.deaths === 1 && !u.phoenixed && !u.pilot) { u.phoenixed = true; I().reviveNow(battle, u, M.phoenix * 100); fire(battle, side, "flag:phoenix"); } }
    // own mythic: first death revives instantly
    if (u.id === "DG-704" && !u.selfSaved) { u.selfSaved = true; u.archPow += 0.5; I().reviveNow(battle, u, 100); fire(battle, side, key("DG-704", 99)); }
    // enemies of the dead: foe-death traits of the killer's side
    const ks = 1 - side;
    eachTrait(battle, ks, "FD", (o, t, i) => {
      if (!o.alive) return;
      const v = val(t, o.level), k = key(o.id, i);
      switch (t.e) {
        case "permPowIfPoison": if (flags && flags.poisoned) { if (applyPerm(o, "pow", v / 100, k) > 0) fire(battle, ks, k); } break;
        case "burnDeathBoom": if (flags && flags.burning && battle.chainDepth < 16) { // v18 DG-507 Cinderia: a Burning enemy dies -> it explodes v% of her POW, radius t.r m, and every enemy it hits gets 1 Burn stack
          battle.chainDepth += 1;
          I().areaDmg(battle, o, u.x, u.z, I().rad(o, t.r), I().powOf(o) * v / 100, "fire", true);
          I().burst(battle, u.x, u.z, "explosion"); fire(battle, ks, k);
          battle.chainDepth -= 1;
        } break;
        case "boomBurning": if (flags && flags.burning && battle.chainDepth < 3) {
          battle.chainDepth += 1;
          I().areaDmg(battle, o, u.x, u.z, I().rad(o, 2.2), I().powOf(o) * v / 100, "fire", true);
          I().burst(battle, u.x, u.z, "explosion"); fire(battle, ks, k);
          battle.chainDepth -= 1;
        } break;
        case "teamPowStackMarked": if (flags && flags.marked) {
          const n = battle.arch[ks].teamStack;
          { battle.arch[ks].teamStack = n + 1; team(battle, ks).forEach((x) => { x.archPow += v / 100; }); fire(battle, ks, k); I().floatText(battle, o.x, o.z, "ทีม POW+" + v + "%", "#ffe08a"); }
        } break;
        default: break;
      }
    });
  };

  A.onRespawn = function (battle, u) {
    if (u.clone || u.drone) return;
    const side = u.side;
    battle.arch[side].respawns += 1;
    { const M = battle.mods[side] || {}; if (M.goldenFeather && battle.arch[side].feather < 8) { battle.arch[side].feather += 1; team(battle, side).forEach((x) => { x.archPow += 0.1; }); fire(battle, side, "relic:RL-5-05"); } }
    eachTrait(battle, side, "R", (o, t, i) => {
      if (o.uid !== u.uid || !o.alive) return;
      const v = val(t, o.level), k = key(o.id, i);
      if (t.e === "permPow") { applyPerm(o, "pow", v / 100, k); I().addShield(o, o.maxHp * 0.2, 0, true); fire(battle, side, k); }
    });
    eachTrait(battle, side, "AR", (o, t, i) => {
      if (!o.alive || o.uid === u.uid) return;
      const v = val(t, o.level), k = key(o.id, i);
      if (t.e === "boomAlly") { I().areaDmg(battle, o, u.x, u.z, I().rad(o, 2.4), I().powOf(o) * v / 100, "explosion", false); I().burst(battle, u.x, u.z, "explosion"); fire(battle, side, k); }
    });
  };

  A.afterBasic = function (battle, u, target) {
    if (u.clone || u.drone || !u.alive || off(battle, u)) return;
    trs(u).forEach((t, i) => {
      if (t.g !== "H") return;
      u.hN = (u.hN || 0) + 1;
      if (u.hN % D.lv(t.every, u.level) !== 0 || !target || target.isBase || !target.alive) return;
      const v = val(t, u.level);
      I().areaDmg(battle, u, target.x, target.z, I().rad(u, 1.8), I().powOf(u) * v / 100, "explosion", false);
      I().burst(battle, target.x, target.z, "explosion");
      fire(battle, u.side, key(u.id, i));
    });
  };

  A.onBoom = function (battle, caster) {
    if (!caster || caster.clone || battle.archDepth === 3) return;
    const S = battle.arch[caster.side];
    S.boomN += 1;
    eachTrait(battle, caster.side, "BN", (u, t, i) => {
      if (!u.alive) return;
      const n = D.lv(t.n, u.level);
      if (S.boomN % n !== 0) return;
      const v = val(t, u.level);
      battle.archDepth = 3;
      livingFoes(battle, u).forEach((o) => I().hurtUnit(battle, o, I().powOf(u) * v / 100, "explosion", u, true));
      I().burst(battle, u.x, u.z, "explosion"); fire(battle, caster.side, key(u.id, i));
      battle.archDepth = 0;
    });
  };

  // v17 DG-604: whenever an ally applies Poison to an enemy she is charged by v% of her own full CD (she is not a charge giver, so she can receive it). Her own poison does not count.
  A.onPoisonApplied = function (battle, src, target) {
    if (!src || src.clone || src.drone || src.side === target.side || battle.archDepth === 9) return;
    battle.units.forEach((o) => {
      if (!o.alive || o.clone || o.drone || o.side !== src.side || o.uid === src.uid || off(battle, o) || o.poGate > 0) return;
      trs(o).forEach((t, i) => {
        if (t.e !== "chargeOnPoison") return;
        const v = val(t, o.level);
        o.poGate = 0.25; // one charge per 0.25 s (design worst case 4 applications per second)
        I().cdPct(o, v / 100, 0.05);
        fire(battle, o.side, key(o.id, i));
      });
    });
  };

  A.onShieldBreak = function (battle, u) {
    if (u.clone || u.drone || !u.alive) return;
    trs(u).forEach((t, i) => {
      if (t.g !== "SB" || u.sbT > 0) return;
      u.sbT = 4;
      const v = val(t, u.level);
      livingFoes(battle, u).forEach((o) => { for (let n = 0; n < v; n++) I().applyBurnUnit(battle, o, u); });
      I().addShield(u, u.maxHp * 0.1, 0, true);
      I().burst(battle, u.x, u.z, "explosion"); fire(battle, u.side, key(u.id, i));
    });
  };

  // Called every step: periodic traits and live (re-evaluated) traits.
  A.tick = function (battle, dt) {
    battle.liveT = (battle.liveT || 0) - dt;
    const doLive = battle.liveT <= 0;
    if (doLive) battle.liveT = 0.25;
    battle.units.forEach((u) => {
      if (u.clone || u.drone) return;
      if (u.sbT > 0) u.sbT -= dt;
      if (u.mcT > 0) u.mcT -= dt;
      if (u.catchT > 0) u.catchT -= dt;
      if (u.poGate > 0) u.poGate -= dt;
      if (!u.alive) return;
      if (u.tT !== undefined && !off(battle, u)) { // v17 DG-507: every 5 s the repeat meter grows for this battle
        trs(u).forEach((t, i) => {
          if (t.g !== "T") return;
          u.tT += dt;
          while (u.tT >= t.every) { u.tT -= t.every; const v = val(t, u.level); u.repBattle += v / 100; fire(battle, u.side, key(u.id, i)); I().floatText(battle, u.x, u.z, "ซ้ำฟรี +" + v + "%", "#ff5ad9"); }
        });
      }
      if (u.perT) {
        Object.keys(u.perT).forEach((i) => {
          u.perT[i] -= dt;
          if (u.perT[i] > 0) return;
          const t = trs(u)[i];
          u.perT[i] += t.p ? D.lv(t.p, u.level) : 5;
          const v = t.v ? val(t, u.level) : 0, k = key(u.id, +i);
          if (t.e === "revive") {
            const dead = battle.units.filter((o) => !o.alive && o.side === u.side && !o.clone && !o.drone && o.respawn > 0).sort((a, b) => b.respawn - a.respawn)[0];
            if (dead) { I().reviveNow(battle, dead, v); fire(battle, u.side, k); }
          } else if (t.e === "poisonAll" || t.e === "mythPoison") {
            const ts = livingFoes(battle, u).filter((o) => t.e === "mythPoison" || o.poison > 0);
            ts.forEach((o) => { I().applyPoison(o, v, u); });
            if (ts.length) fire(battle, u.side, k);
          }
        });
      }
      if (doLive && u.live && u.live.length) {
        let pw = 0, fr = 0;
        u.live.forEach(({ t }) => {
          const n = countFor(battle, u, t.per);
          const x = val(t, u.level) * n / 100 * (AMPABLE[t.e] ? ampOf(battle, u) : 1);
          if (t.e === "powPer") pw += x; else if (t.e === "frPer") fr += x;
        });
        if (pw > u.archPowLive + 1e-9 && !u.liveFired) { u.liveFired = true; fire(battle, u.side, key(u.id, 0)); }
        u.archPowLive = pw; u.archFrLive = fr;
      }
      // Mythic 705: poison never expires while she lives
      // v15: DG-705's poison-damage bonus lives in combat.js poisonMult (poison never expires for anyone now).
    });
  };

  A.onEnd = function (battle) {
    // nothing is written here: permanent growth is applied by run hooks / refs so that sims and the game share one path
  };

  // Mythic skills (castBase of tier-7 units): distinct from every other skill.
  A.mythicCast = function (battle, u) {
    const lvl = u.level, side = u.side;
    const SKV = I().SKV; // v16: per-level skill numbers come from units.json skill_lv
    const foes = frontFoes(battle, u);
    const pw = I().powOf(u);
    switch (u.id) {
      case "DG-701": { // prism volley: every enemy front takes 70% POW, plus the strongest gets 120%
        foes.forEach((o) => { I().shoot(battle, u, o, 0, "normal"); I().hurtUnit(battle, o, pw * 0.7, "normal", u, true); });
        const top = foes.slice().sort((a, b) => I().powOf(b) - I().powOf(a))[0];
        if (top) I().hurtUnit(battle, top, pw * SKV(u, "top"), "normal", u, true);
        break;
      }
      case "DG-702": { // gilded rain: 3 shots at the highest-HP foes, each also heals the lowest ally
        foes.slice().sort((a, b) => b.hp - a.hp).slice(0, 3).forEach((o) => { I().shoot(battle, u, o, 0, "normal"); I().hurtUnit(battle, o, pw * SKV(u, "dmg"), "normal", u, true); });
        const low = team(battle, side).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        if (low) I().healUnit(battle, low, low.maxHp * 0.12);
        break;
      }
      case "DG-703": { // time fold: every ally's skill bar +1.5 s, herself fires 4 rapid shots
        team(battle, side).forEach((o) => { if (o.uid !== u.uid) I().cdCut(o, SKV(u, "cd_cut"), 0.05); }); // v16 Batomon charge, no cap
        for (let n = 0; n < 4; n++) { const t0 = foes[n % Math.max(1, foes.length)]; if (t0) { I().shoot(battle, u, t0, 0, "normal"); I().hurtUnit(battle, t0, pw * 0.55, "normal", u, true); } }
        break;
      }
      case "DG-704": { // phoenix feather: burn all foes, heal and shield the team
        foes.forEach((o) => { for (let n = 0; n < 2; n++) I().applyBurnUnit(battle, o, u); I().hurtUnit(battle, o, pw * 0.5, "fire", u, true); });
        team(battle, side).forEach((o) => { I().healUnit(battle, o, o.maxHp * SKV(u, "heal")); I().addShield(o, o.maxHp * 0.08, 4); });
        break;
      }
      case "DG-705": { // blight bloom: heavy poison on the 3 healthiest foes, poison on backs
        foes.slice().sort((a, b) => b.hp - a.hp).slice(0, 3).forEach((o) => { I().applyPoison(o, SKV(u, "poison"), u); I().hurtUnit(battle, o, pw * 0.6, "poison", u, true); });
        const b0 = I().lowestBack(battle, 1 - side); if (b0) I().applyPoison(b0, 2, u);
        break;
      }
      case "DG-706": { // orbital strike: single huge blast on the densest cluster, then base hit
        const c0 = I().densestFront(battle, u, 3, 99, []);
        if (c0) I().areaDmg(battle, u, c0.x, c0.z, I().rad(u, 3), pw * SKV(u, "dmg"), "explosion", false);
        break;
      }
      default: break;
    }
  };

  global.DigiArch = A;
})(typeof window !== "undefined" ? window : globalThis);
