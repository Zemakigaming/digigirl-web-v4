/* Digigirl v15 Arena opponents (pure logic, no DOM; loaded after run.js, also by the Node sims).
   Batomon fights saved boards of other players at the same day. Digigirl has no server, so v15 runs a POOL of equal-gold Arena AIs
   in parallel (same income, shop odds, interest and costs as the player; each one commits to a different archetype under a different
   commander). Every round all of them shop; the opponent is picked from the pool:
     - never the same archetype or commander as last round, and archetypes not met yet are preferred (variety, Thongchai t118u);
     - matchmaking by strength: target = player strength x M[phase] x record pace (better record -> stronger ghost)
       (strength = board value x relics x commander/relic battle bonuses), so losses happen early, mid and late (t116u).
   Tuning knobs: M (by phase), M_REC (record pace), REPEAT_PEN (variety). */
(function (global) {
  const E = () => global.DigiEco, Run = () => global.DigiRun, RD = () => global.DigiRunData;
  const Ar = {};
  Ar.POOL_N = 11; // one AI per archetype (11), each under a different commander
  // Target opponent strength = player's board strength x M[phase] x (1 + M_REC x record pace). Board strength (Ar.power) predicts
  // the result well in sims (opponent at 0.8x: ~17-33% losses, 1.0x: ~50%), so this keeps losses possible in every phase.
  Ar.M = { early: 0.96, mid: 1.0, late: 1.20 }; // v17 (12 units, no caps): 0.93/0.97/1.12 -> 0.94/0.98/1.15 so the mean 10-win stays ~20% (first v17 sweep mean 24.7%); // v15 final: skilled-bot 10-win ~20% with even phase losses (grids notes/audit_v15/grid3/, grid4/; was 0.85/0.88/1.1)
  Ar.M_REC = 1.0;        /* v15 final: 0.25 -> 1.0 (record matchmaking like Batomon ghosts; compresses commander spread, notes/audit_v15/grid4/) */       // a player winning more than half gets slightly stronger ghosts (Batomon ghosts are matched by record)
  Ar.REPEAT_PEN = 0.08;  // log-strength penalty per earlier meeting of the same archetype (variety)
  function phaseOf(round) { return round <= 3 ? "early" : round <= 7 ? "mid" : "late"; }
  Ar.phaseOf = phaseOf;
  function pick(a, rng) { return a[Math.floor(rng() * a.length)]; }
  Ar.create = function (rng, opts) {
    opts = opts || {};
    const archs = E().shuffle(E().PLAY_ARCHS.slice(), rng).slice(0, Ar.POOL_N);
    const used = {};
    if (opts.playerCommander) used[opts.playerCommander] = 1; // the player's own commander is not mirrored by the pool
    const all = RD().COMMANDERS.filter((c) => c.id !== "C14");
    const ais = archs.map((a) => {
      const fit = all.filter((c) => c.build === a && !used[c.id]);
      const c = fit.length && rng() < 0.75 ? pick(fit, rng) : pick(all.filter((x) => !used[x.id]).length ? all.filter((x) => !used[x.id]) : all, rng);
      used[c.id] = 1;
      const ai = E().newAi(c.id, rng, { arch: a });
      ai.wins = 0; ai.losses = 0; ai.met = 0;
      return ai;
    });
    return { ais, last: null, met: {}, history: [], round: 0 };
  };
  // All pool AIs shop for this round (same economy as the player).
  Ar.advance = function (pool, round, rng) {
    pool.ais.forEach((ai) => { ai.wins = ai.wins || 0; E().aiTurn(ai, round, rng); });
    pool.round = round;
  };
  // Board combat value used for matchmaking (sum of the AI's own unit valuation, relic bag and permanent POW count a little).
  Ar.power = function (ai) {
    let p = 0;
    ai.board.forEach((u) => { if (u) p += E().aiPower(u.id, u.level); });
    const relics = (ai.relics || []).length;
    // v15 final: matchmaking also reads commander / relic battle bonuses (team POW, type POW, HP, base HP, haste), so strong commanders
    // meet equally strong ghosts instead of farming weaker ones.
    let mf = 1;
    try {
      const m = Run().battleMods(ai) || {}; const D = E().getData();
      const units = ai.board.filter(Boolean); let tp = 0;
      units.forEach((u) => { const d = D.byId[u.id]; tp += (m.typePow && d ? m.typePow[d.type_key] || 0 : 0) + (m.rowPow && d ? m.rowPow[d.row_key] || 0 : 0); });
      mf = 1 + (m.pow || 0) + (units.length ? tp / units.length : 0) + 0.5 * (m.hp || 0) + 0.3 * ((m.baseHp || 1) - 1) + 0.3 * (m.haste || 0);
    } catch (e) { mf = 1; }
    return p * (1 + 0.03 * Math.min(12, relics)) * (1 + (ai.permPow || 0)) * mf;
  };
  // rec = { round, wins, losses, power } of the player before this round's battle (power = Ar.power(player state)).
  Ar.targetMult = function (rec) {
    const played = rec.wins + rec.losses;
    const pace = played ? rec.wins / played - 0.5 : 0;
    const conf = Math.min(1, played / 4);
    return Ar.M[phaseOf(rec.round)] * (1 + Ar.M_REC * pace * conf);
  };
  Ar.choose = function (pool, rec, rng) {
    const last = pool.last;
    let elig = pool.ais.filter((ai) => !last || (ai.arch !== last.arch && ai.commander !== last.commander));
    if (!elig.length) elig = pool.ais.slice();
    const m = Ar.targetMult(rec);
    const target = Math.max(1, (rec.power || 1) * m);
    let best = null, bs = 1e9;
    elig.forEach((ai) => {
      const s = Math.abs(Math.log(Math.max(1, Ar.power(ai)) / target)) + Ar.REPEAT_PEN * (pool.met[ai.arch] || 0) + rng() * 0.03;
      if (s < bs) { bs = s; best = ai; }
    });
    pool.last = best;
    pool.met[best.arch] = (pool.met[best.arch] || 0) + 1;
    pool.history.push({ round: rec.round, commander: best.commander, arch: best.arch, mult: +m.toFixed(2) });
    return best;
  };
  // After the player's battle: the opponent records the real result; the others get a coin-flip result (they fought other ghosts).
  Ar.afterRound = function (pool, opp, oppWon, battle, rng) {
    pool.ais.forEach((ai) => {
      const won = ai === opp ? !!oppWon : rng() < 0.5;
      if (won) ai.wins += 1; else ai.losses += 1;
      if (ai === opp) return; // the caller already ran Run.afterBattleAi / onWin / onLoss for the real opponent
      Run().afterBattleAi(ai, won, null, rng);
      if (won) E().onWin(ai); else E().onLoss(ai, rng);
    });
  };
  global.DigiArena = Ar;
})(typeof window !== "undefined" ? window : globalThis);
