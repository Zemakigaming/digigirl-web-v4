/* Digigirl v14 permanent progression (meta). Pure logic with an injectable storage (localStorage-like). NO gameplay power: ladder, collection stickers,
   unlocked events / extended mode, cosmetic badge frames. Versioned schema with migrations. Research basis: notes/batomon_archetypes_research.md section 5. */
(function (global) {
  const RD = global.DigiRunData;
  const KEY = "digigirl_meta_v1";
  const VERSION = 1;
  const L = RD.LADDER;
  const Meta = { KEY, VERSION };

  function fresh() {
    return {
      v: VERSION, created: 0,
      runs: { completed: 0, wins10: 0, bestWins: 0, ranked: 0, totalWins: 0, totalLosses: 0 },
      ladder: { tier: L.startTier, div: L.startDiv, stars: 0, peakTier: 0, peakDiv: L.startDiv },
      book: { units: {}, relics: {}, commanders: {}, events: {}, mythic: {} },
      settings: { extended: false },
      badges: { owned: [], equipped: "" },
      history: [],
    };
  }
  Meta.fresh = fresh;

  // migrations: each step upgrades from version n to n+1. v0 (pre-schema object or foreign shape) -> v1.
  const MIGRATIONS = {
    0: (m) => {
      const f = fresh();
      f.runs.completed = +m.completed || +(m.runs && m.runs.completed) || 0;
      f.runs.wins10 = +m.wins10 || +(m.runs && m.runs.wins10) || 0;
      f.runs.bestWins = +m.bestWins || 0;
      if (m.book && m.book.units) f.book.units = m.book.units;
      if (m.created) f.created = m.created;
      f.v = 1;
      return f;
    },
  };
  Meta.migrate = function (raw) {
    let m = raw && typeof raw === "object" ? raw : null;
    if (!m) return fresh();
    let v = typeof m.v === "number" ? m.v : 0;
    if (v > VERSION) return m; // saved by a newer build: leave untouched
    while (v < VERSION) { m = MIGRATIONS[v](m); v = m.v; }
    // defensive fill for any missing branch
    const f = fresh();
    ["runs", "ladder", "book", "settings", "badges"].forEach((k) => { m[k] = Object.assign({}, f[k], m[k] || {}); });
    m.book = Object.assign({ units: {}, relics: {}, commanders: {}, events: {}, mythic: {} }, m.book);
    m.history = Array.isArray(m.history) ? m.history : [];
    return m;
  };
  Meta.load = function (storage) {
    try { return Meta.migrate(JSON.parse(storage.getItem(KEY) || "null")); } catch (e) { return fresh(); }
  };
  Meta.save = function (storage, m) {
    try { storage.setItem(KEY, JSON.stringify(m)); return true; } catch (e) { return false; }
  };

  // ---------------------------------------------------------------- unlocks
  Meta.completed = (m) => m.runs.completed;
  Meta.ladderUnlocked = (m) => m.runs.wins10 >= 1;
  Meta.extendedUnlocked = (m) => m.runs.wins10 >= 1;
  Meta.eventUnlocks = (m) => RD.EVENTS.filter((e) => e.gate > 0).map((e) => ({ id: e.id, th: e.th, gate: e.gate, open: m.runs.completed >= e.gate }));
  Meta.rankLabel = function (lad) {
    const t = L.tiers[lad.tier];
    if (lad.tier >= L.tiers.length - 1) return t + " ★" + lad.stars;
    return t + " " + lad.div + " ★" + lad.stars;
  };
  Meta.rankIndex = (lad) => lad.tier * L.divisions + (L.divisions - lad.div); // monotone score

  // stars += wins - 5 per finished ranked run (research section 5: "stars change by wins - 5"). 5 stars per division, 4 divisions (4 -> 1), Master has no divisions.
  Meta.applyStars = function (lad, wins) {
    let delta = wins - 5;
    lad.stars += delta;
    const top = L.tiers.length - 1;
    for (let guard = 0; guard < 20; guard++) {
      if (lad.tier >= top) { lad.stars = Math.max(0, lad.stars); break; }
      if (lad.stars >= L.starsPerDivision) {
        lad.stars -= L.starsPerDivision;
        if (lad.div > 1) lad.div -= 1; else { lad.tier += 1; lad.div = L.divisions; }
        if (lad.tier >= top) lad.div = 1;
        continue;
      }
      if (lad.stars < 0) {
        if (lad.tier === 0 && lad.div === L.divisions) { lad.stars = 0; break; }
        lad.stars += L.starsPerDivision;
        if (lad.div < L.divisions) lad.div += 1; else { lad.tier -= 1; lad.div = 1; }
        continue;
      }
      break;
    }
    if (Meta.rankIndex(lad) > Meta.rankIndex({ tier: lad.peakTier || 0, div: lad.peakDiv || L.startDiv })) { lad.peakTier = lad.tier; lad.peakDiv = lad.div; }
    return delta;
  };

  function sticker(m, id) { return (m.book.units[id] = m.book.units[id] || { used: 0, won: 0, medal10: 0, lv3: 0 }); }
  // After every WON battle: units on the board get sticker 1 (won with it).
  Meta.onBattleWon = function (m, board) {
    (board || []).forEach((u) => { if (u) sticker(m, u.id).won += 1; });
  };
  Meta.noteSeen = function (m, kind, id) { if (id) m.book[kind][id] = (m.book[kind][id] || 0) + 1; };
  // End of a run. res = { commander, wins, target, won, ranked, extended, round, board:[{id,level}], relics:[ids], events:[ids], mythic:[ids] }
  Meta.recordRun = function (m, res) {
    const out = { starsDelta: 0, newBadges: [], unlockedLadder: false, unlockedExtended: false, unlockedEvents: [] };
    const before = { completed: m.runs.completed, wins10: m.runs.wins10 };
    m.runs.completed += 1;
    m.runs.totalWins += res.wins;
    m.runs.bestWins = Math.max(m.runs.bestWins, res.wins);
    const tenWin = res.wins >= RD.WIN_TARGET;
    if (tenWin) m.runs.wins10 += 1;
    (res.board || []).forEach((u) => { if (!u) return; const s = sticker(m, u.id); s.used += 1; if (tenWin) { s.medal10 += 1; if (u.level >= 3) s.lv3 += 1; } });
    const c = (m.book.commanders[res.commander] = m.book.commanders[res.commander] || { runs: 0, wins: 0, win10: 0 });
    c.runs += 1; c.wins += res.wins; if (tenWin) c.win10 += 1;
    (res.relics || []).forEach((id) => Meta.noteSeen(m, "relics", id));
    (res.events || []).forEach((id) => Meta.noteSeen(m, "events", id));
    (res.mythic || []).forEach((id) => { m.book.mythic[id] = (m.book.mythic[id] || 0) + 1; });
    if (res.ranked && Meta.ladderUnlocked({ runs: before })) { out.starsDelta = Meta.applyStars(m.ladder, res.wins); m.runs.ranked += 1; }
    if (!Meta.ladderUnlocked({ runs: before }) && tenWin) out.unlockedLadder = true;
    if (!Meta.extendedUnlocked({ runs: before }) && tenWin) out.unlockedExtended = true;
    RD.EVENTS.forEach((e) => { if (e.gate > 0 && before.completed < e.gate && m.runs.completed >= e.gate) out.unlockedEvents.push(e.id); });
    // badges (cosmetic only)
    const give = (id) => { if (m.badges.owned.indexOf(id) < 0) { m.badges.owned.push(id); out.newBadges.push(id); if (!m.badges.equipped) m.badges.equipped = id; } };
    give("b_first");
    if (tenWin) give("b_win10");
    if (m.ladder.tier >= 2) give("b_gold");
    if (m.ladder.tier >= L.tiers.length - 1) give("b_master");
    if (Meta.stickerCount(m) >= 30) give("b_collect");
    if (tenWin && (res.board || []).some((u) => u && u.id && /^DG-7/.test(u.id))) give("b_myth");
    m.history.unshift({ commander: res.commander, wins: res.wins, won: !!tenWin, round: res.round, ranked: !!res.ranked, extended: !!res.extended, t: res.t || 0 });
    m.history = m.history.slice(0, 20);
    return out;
  };
  Meta.stickerCount = function (m) {
    let n = 0;
    Object.keys(m.book.units).forEach((id) => { const s = m.book.units[id]; if (s.won > 0) n++; if (s.medal10 > 0) n++; if (s.lv3 > 0) n++; });
    return n;
  };
  Meta.stickersOf = (m, id) => { const s = m.book.units[id] || {}; return { won: (s.won || 0) > 0, medal10: (s.medal10 || 0) > 0, lv3: (s.lv3 || 0) > 0 }; };
  Meta.discovered = (m, kind, id) => !!(m.book[kind] && m.book[kind][id]);
  Meta.winRate = (m) => (m.runs.completed ? Math.round((100 * m.runs.wins10) / m.runs.completed) : 0);
  global.DigiMeta = Meta;
})(typeof window !== "undefined" ? window : globalThis);
