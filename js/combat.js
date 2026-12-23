/* Digigirl combat v5. The slot decides the row: a front slot walks out and hits harder.
   Layout, left to right: player back row | player base | player front | field | enemy front | enemy base | enemy back row. */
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
  const MAX_UNITS = 6;
  // PROPOSAL (locked 2026-12-24): each living back-row unit guards its base, -8% damage taken, max -40%.
  const GARRISON = 0.08;
  const GARRISON_CAP = 0.4;
  // Off: dying does not cost the base.
  const DEATH_COST = 0;
  // A front whose lane is empty still fights an adjacent-lane enemy front within 3.5 m before going to the base.
  const COVER_R = 3.5;
  // First cast after spawn or respawn comes at 50% of CD, so short-lived fronts still use their special.
  const FIRST_CAST = 0.5;
  // Base HP per fight: 1500 in round 1, +250 each round.
  const BASE_START = 1500;
  const BASE_STEP = 250;
  function baseFor(round) { return BASE_START + BASE_STEP * (Math.max(1, round) - 1); }
  function sideX(side, x) { return side === 0 ? x : W - x; }
  function slotPos(side, row, col, lane) {
    const xs = row === "front" ? FRONT_X : BACK_X;
    return { x: sideX(side, xs[col] || xs[0]), z: LANE_Z[lane] || 0 };
  }

  function levelMult(level) {
    if (level >= 3) return 2.4;
    if (level === 2) return 1.6;
    return 1;
  }

  function createBattle(player, enemy, opts) {
    const battle = {
      time: 0,
      drain: 0,
      finished: false,
      result: null,
      units: [],
      mines: [],
      fx: [],
      shots: [],
      floats: [],
      bases: [
        makeBase(0, opts.playerHp, opts.playerMax, opts.playerRestora),
        makeBase(1, opts.enemyHp, opts.enemyMax, opts.enemyRestora),
      ],
      log: "",
      events: [],
    };
    player.forEach((entry) => spawn(battle, entry, 0));
    enemy.forEach((entry) => spawn(battle, entry, 1));
    return battle;
  }

  function makeBase(side, hp, max, restora) {
    return { side, hp, max, burn: 0, burnT: 0.5, burnCap: 1, burnSide: 1 - side, dealt: 0, restora: !!restora, healed: 0, burnDealt: 0 };
  }

  function spawn(battle, entry, side) {
    const def = entry.def;
    const mult = levelMult(entry.level);
    const front = entry.row === "front";
    const col = entry.col || 0;
    const pos = slotPos(side, entry.row, col, entry.slot);
    const u = {
      uid: def.id + "-" + side + "-" + entry.row + col + entry.slot + "-" + battle.units.length,
      def, id: def.id, side, slot: entry.slot, col, row: entry.row, level: entry.level,
      basePow: def.pow * mult * (entry.powMult || 1),
      hpMult: entry.hpMult || 1,
      pow: 0,
      maxHp: def.hp * mult * (entry.hpMult || 1),
      hp: 0, shield: 0, shieldT: 0,
      fr: def.fr * (entry.frMult || 1),
      range: def.range, spd: def.spd, cd: def.cd,
      dtype: def.type_key,
      x: pos.x,
      z: pos.z,
      homeX: 0, homeZ: 0,
      alive: true, respawn: 0, deaths: 0,
      atkCd: 0.2, skillCd: def.cd * FIRST_CAST,
      burn: 0, burnT: 0.5, burnPow: 0, burnSide: 1 - side,
      poison: 0, poisonT: 1, poisonLife: 0, poisonPow: 0, poisonFrom: "",
      stun: 0, lock: 0, taunt: 0, tauntUid: "",
      immStun: 0, immLock: 0, immTaunt: 0,
      frBuff: 0, frBuffT: 0, powDebuff: 0, frDebuff: 0, powDebuffT: 0,
      kindle: 0, slow: 0, vuln: 0, throttle: 0, aura: 0,
      firstHit: true, pierce: 0, pierceStacks: 2, infect: 0, headshot: false,
      channel: 0, packet: 0, packetUid: "",
      hitFlash: 0, facing: side === 0 ? 1 : -1,
      clone: false, cloneLife: 0, pilot: false,
      kataResets: [],
      dmgUnits: 0, dmgBase: 0, healDone: 0, casts: 0, inRangeT: 0, aliveT: 0,
    };
    u.pow = u.basePow * (front ? FRONT_MULT : 1);
    u.hp = u.maxHp;
    u.homeX = u.x;
    u.homeZ = u.z;
    battle.units.push(u);
    return u;
  }

  function step(battle, dt) {
    if (battle.finished) return;
    battle.time += dt;
    tickAuras(battle);
    tickStatus(battle, dt);
    tickUnits(battle, dt);
    tickShots(battle, dt);
    tickFx(battle, dt);
    tickTimeout(battle, dt);
    checkEnd(battle);
  }

  function tickAuras(battle) {
    battle.units.forEach((u) => {
      u.aura = 0;
      if (!u.alive || u.row !== "front" || u.clone) return;
      const boosted = battle.units.some((a) => a.alive && !a.clone && a.side === u.side && a.id === "DG-401" && a.uid !== u.uid && dist(a, u) <= 5);
      if (boosted) u.aura = 0.1;
    });
    battle.units.forEach((u) => {
      if (u.alive && u.id === "DG-301" && u.level >= 3 && u.auraFire > 0) {
        livingFront(battle, 1 - u.side).forEach((o) => {
          if (dist(u, o) <= 2) applyBurnUnit(battle, o, u);
        });
      }
    });
  }

  function tickStatus(battle, dt) {
    battle.bases.forEach((base) => {
      base.burnT -= dt;
      if (base.burnT <= 0) {
        base.burnT += 0.5;
        if (base.burn > 0) {
          const dmg = base.burn * burnMult(battle, base.burnSide);
          hurtBase(battle, base, dmg, "fire", true);
          battle.bases[base.burnSide].burnDealt += dmg;
          battle.bases[base.burnSide].dealt += dmg;
          if (!(base.burnHold > battle.time)) base.burn = Math.max(0, base.burn - 1);
        }
      }
    });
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
        u.burnT += 0.5;
        if (u.burn > 0) {
          hurtUnit(battle, u, u.burn * burnMult(battle, u.burnSide), "fire", null, true);
          if (!(u.burnHold > battle.time)) u.burn = Math.max(0, u.burn - 1);
        }
      }
      if (u.poison > 0) {
        u.poisonT -= dt;
        u.poisonLife -= dt;
        if (u.poisonT <= 0) {
          u.poisonT = 1;
          hurtUnit(battle, u, u.poison * 0.06 * u.poisonPow, "poison", null, true);
        }
        if (u.poisonLife <= 0) u.poison = 0;
      }
      ["stun", "lock", "taunt", "immStun", "immLock", "immTaunt", "shieldT", "frBuffT", "powDebuffT", "kindle", "slow", "vuln", "throttle", "cloneLife", "mark"].forEach((k) => {
        if (u[k] > 0) u[k] -= dt;
      });
      if (u.shieldT <= 0) u.shield = 0;
      if (u.frBuffT <= 0) u.frBuff = 0;
      if (u.powDebuffT <= 0) { u.powDebuff = 0; u.frDebuff = 0; }
      if (u.clone && u.cloneLife <= 0) { u.alive = false; u.hp = 0; }
    });
  }

  function tickUnits(battle, dt) {
    battle.units.forEach((u) => {
      if (!u.alive || u.stun > 0 || u.lock > 0) return;
      if (u.channel > 0) {
        u.channel -= dt;
        channelTick(battle, u, dt);
        return;
      }
      if (!u.pilot) u.skillCd -= dt;
      u.atkCd -= dt;
      if (!u.pilot && u.skillCd <= 0 && !holdCast(battle, u)) {
        cast(battle, u);
        u.casts += 1;
        u.skillCd = u.cd;
        return;
      }
      u.aliveT += dt;
      const target = pickTarget(battle, u);
      if (!target) return;
      if (u.row === "back") u.inRangeT += dt;
      const distNow = distTo(u, target);
      const reach = target.isBase ? (u.row === "back" ? 99 : Math.max(u.range, 1.8)) : u.range;
      if (u.row === "front" && distNow > reach) {
        moveToward(u, target, dt);
        const wall = blocker(battle, u);
        if (wall) {
          const stop = wall.x + (u.side === 0 ? -0.9 : 0.9);
          if (u.side === 0 ? u.x > stop : u.x < stop) { u.x = stop; note(battle, "bitguard-block"); }
        }
      }
      else if (distNow <= reach + 0.2 && u.atkCd <= 0) {
        basic(battle, u, target);
        u.atkCd = 1 / Math.max(0.2, fireRate(u));
      }
    });
  }

  function fireRate(u) {
    let fr = u.fr * (1 + Math.min(1, u.frBuff + (u.throttle > 0 ? (u.level >= 3 ? 0.8 : 0.6) : 0)));
    fr *= 1 - u.frDebuff;
    if (u.slow > 0) fr *= 0.7;
    return Math.max(0.15, fr);
  }

  function powOf(u) {
    return u.pow * (1 + (u.aura || 0)) * (1 - u.powDebuff);
  }

  function holdCast(battle, u) {
    if (u.id === "DG-203") return !leapTarget(battle, u);
    if (u.id === "DG-207") return !lanceTarget(battle, u);
    if (u.id === "DG-102") return livingFront(battle, 1 - u.side).length === 0;
    if (u.id === "DG-201") return !lowestBack(battle, 1 - u.side);
    if (["DG-106", "DG-202", "DG-305", "DG-404", "DG-307", "DG-306", "DG-302", "DG-405", "DG-406"].includes(u.id)) return livingFront(battle, 1 - u.side).length === 0;
    if (u.id !== "DG-208") return false;
    const own = battle.bases[u.side];
    return own.hp >= own.max - 1 || own.healed >= own.max * healCapPct(u.level) - 1;
  }
  function healCapPct(level) { return level >= 3 ? 0.3 : level === 2 ? 0.25 : 0.2; }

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
    const reach = u.level >= 3 ? 6 : 5;
    let best = null;
    livingFront(battle, 1 - u.side).forEach((o) => {
      const ahead = u.side === 0 ? o.x >= u.x - 0.2 : o.x <= u.x + 0.2;
      if (ahead && Math.abs(o.x - u.x) <= reach && Math.abs(o.z - u.z) <= 1.3 && (!best || Math.abs(o.x - u.x) < Math.abs(best.x - u.x))) best = o;
    });
    return best;
  }
  function baseTarget(u) {
    return { isBase: true, side: 1 - u.side, x: sideX(1 - u.side, BASE_X + 0.6), z: u.z };
  }

  // DG-101 Bitguard: while her shield holds, enemy fronts in her lane cannot walk past her.
  function blocker(battle, u) {
    if (u.row !== "front" || u.clone) return null;
    return battle.units.find((o) => o.alive && o.id === "DG-101" && !o.clone && o.side !== u.side && o.shield > 0 && Math.abs(o.z - u.z) <= 1.1 &&
      (u.side === 0 ? o.x >= u.x - 0.3 : o.x <= u.x + 0.3)) || null;
  }
  function pickTarget(battle, u) {
    if (u.taunt > 0) {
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
    if (u.row === "back") {
      const t = nearestFront(battle, u, 1 - u.side, u.range + 0.5);
      if (t) return t;
      // PROPOSAL: with no enemy front alive, a non-poison back unit fires at the enemy base from behind its own base.
      if (u.dtype !== "poison" && livingFront(battle, 1 - u.side).length === 0) return baseTarget(u);
      return null;
    }
    const opp = laneFoe(battle, u);
    if (opp) return opp;
    const cover = coverFoe(battle, u);
    if (cover) return cover;
    if (u.dtype === "poison" && u.kindle <= 0) {
      const near = nearestFront(battle, u, 1 - u.side, 99);
      if (near) return near;
    }
    return baseTarget(u);
  }

  function basic(battle, u, target) {
    let dmg = powOf(u);
    if (u.id === "DG-103" && u.firstHit) {
      dmg *= u.level >= 3 ? 2.5 : 2;
      u.firstHit = false;
    }
    if (u.id === "DG-102" && u.headshot && !target.isBase) {
      const marked = lowestPctFront(battle, u);
      if (marked) target = marked;
      dmg *= u.level === 1 ? 2.5 : u.level === 2 ? 3 : 3.5;
      u.headshot = false;
      u.pendingHeadshot = true;
    }
    if (u.id === "DG-307") dmg *= packetMult(u, target);
    shoot(battle, u, target, dmg, u.dtype);
    const killed = strike(battle, u, target, dmg, u.dtype, u.dtype === "explosion" ? 2 : 0);
    if (u.pendingHeadshot) {
      u.pendingHeadshot = false;
      // Execute: a headshot leaves no survivor under 30% HP (LV3 35%).
      if (!killed && target.alive && target.hp / target.maxHp < (u.level >= 3 ? 0.35 : 0.3)) {
        floatText(battle, target.x, target.z, "Execute", "#ffffff");
        note(battle, "execute");
        hurtUnit(battle, target, target.hp + target.shield + 1, "normal", u, false);
      }
      if (killed && u.level >= 3) u.skillCd = Math.max(0, u.skillCd - 3);
    }
    if (u.throttle > 0 && target && !target.isBase) {
      livingFront(battle, 1 - u.side).forEach((o) => {
        if (o.uid !== target.uid && dist(o, target) <= 2) applyBurnUnit(battle, o, u);
      });
    }
    if (u.pierce > 0) {
      u.pierce -= 1;
      if (u.pierce <= 0 && u.id === "DG-201") troyaReturn(u);
    }
    if (u.infect > 0) u.infect -= 1;
  }
  // Troya ends her pierce in front of the enemy base, on the field side, never behind it.
  function troyaReturn(u) {
    const minX = sideX(1 - u.side, FIELD_MIN + 0.8);
    const behind = u.side === 0 ? u.x > minX : u.x < minX;
    if (behind) u.x = minX;
  }

  function packetMult(u, target) {
    const tid = target.isBase ? "base" : target.uid;
    if (u.packetUid === tid) u.packet = Math.min(4, u.packet + 1);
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
    let dealt = dmg;
    if (target.vuln > 0) dealt *= 1.1;
    const before = target.alive;
    hurtUnit(battle, target, dealt, dtype, u, true);
    if (dtype === "fire" || u.kindle > 0) applyBurnUnit(battle, target, u);
    if (dtype === "poison" || u.clone) {
      let stacks = 1;
      if (u.infect > 0) stacks = 3;
      if (u.pierce > 0 && target.row === "back") stacks = u.pierceStacks;
      applyPoison(target, stacks, powOf(u), u.id, u.level);
    }
    if (dtype === "explosion" && radius > 0) splash(battle, u, target, dealt * 0.5, radius);
    if (u.id === "DG-305") bounce(battle, u, target, dealt * 0.5);
    return before && !target.alive;
  }

  function hitBase(battle, u, dmg, dtype) {
    const base = battle.bases[1 - u.side];
    if (dtype === "poison") {
      if (u.kindle > 0) applyBurnBase(base, powOf(u), u.side);
      note(battle, "poison-base");
      return;
    }
    let dealt = dmg;
    if (dtype === "fire") dealt *= 1.5;
    if (u.id === "DG-303" && !u.pilot) dealt *= 1.5;
    hurtBase(battle, base, dealt, dtype, false);
    battle.bases[u.side].dealt += dealt;
    u.dmgBase += dealt;
    if (dtype === "fire" || u.kindle > 0) {
      applyBurnBase(base, powOf(u), u.side);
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
  }

  function hurtUnit(battle, u, amount, dtype, src, show) {
    if (!u.alive || amount <= 0) return;
    // DG-307 Streama mark: other allies of the streamer deal +15% to the marked target.
    if (src && u.mark > 0 && u.markSide === src.side && src.uid !== u.markBy) { amount *= 1.15; note(battle, "mark-bonus"); }
    let left = amount;
    if (u.shield > 0) {
      const absorbed = Math.min(u.shield, left);
      u.shield -= absorbed;
      left -= absorbed;
    }
    u.hp -= left;
    if (src) src.dmgUnits += Math.max(0, left + Math.min(0, u.hp));
    u.hitFlash = 0.12;
    if (show) floatText(battle, u.x, u.z, String(Math.round(amount)), colorOf(dtype));
    if (u.hp <= 0) kill(battle, u, src);
  }

  function garrison(battle, side) {
    let n = 0;
    battle.units.forEach((o) => { if (o.alive && !o.clone && o.side === side && o.row === "back") n += 1; });
    return n;
  }
  function hurtBase(battle, base, amount, dtype, fromBurn) {
    if (dtype === "poison" || amount <= 0) return;
    amount *= 1 - Math.min(GARRISON_CAP, GARRISON * garrison(battle, base.side));
    base.hp = Math.max(0, base.hp - amount);
    floatText(battle, baseX(base), 0, String(Math.round(amount)), fromBurn || dtype === "fire" ? "#ff9a4a" : "#ffe7b0");
  }

  function kill(battle, u, src) {
    if (!u.alive) return;
    if (u.id === "DG-406" && !u.pilot && !u.clone) {
      eject(battle, u);
      return;
    }
    u.alive = false;
    u.hp = 0;
    floatText(battle, u.x, u.z, "ตาย", "#ff6b7d");
    burst(battle, u.x, u.z, "death");
    if (u.poison > 0 && u.poisonFrom === "DG-105") spreadPoison(battle, u);
    if (u.clone) return;
    u.deaths += 1;
    if (DEATH_COST > 0) {
      const cost = u.maxHp * DEATH_COST;
      hurtBase(battle, battle.bases[u.side], cost, "normal", false);
      battle.bases[1 - u.side].dealt += cost;
    }
    let cd = 4 + 3 * (u.deaths - 1);
    if (u.id === "DG-301") cd = 4;
    if (battle.bases[u.side].restora) cd -= 1.5;
    u.respawn = Math.max(2, cd);
    note(battle, "death:" + u.id + ":" + u.respawn);
    if (u.id === "DG-203") nova(battle, u, powOf(u) * (u.level >= 3 ? 1.5 : 1), 2, "explosion");
    if (src && src.id === "DG-306" && !u.clone) kataReset(battle, src);
  }

  function eject(battle, u) {
    u.pilot = true;
    u.alive = true;
    const hp = u.level >= 3 ? 1080 : u.level === 2 ? 720 : 450;
    u.maxHp = hp;
    u.hp = hp;
    u.pow = u.basePow * (u.row === "front" ? FRONT_MULT : 1) * (u.level >= 3 ? 1 : 0.5);
    u.shield = 0;
    u.skillCd = 999;
    u.channel = 0;
    floatText(battle, u.x, u.z, "ดีดตัว", "#ffe08a");
    note(battle, "eject");
  }

  function kataReset(battle, kata) {
    kata.kataResets = kata.kataResets.filter((t) => battle.time - t <= 10);
    if (kata.kataResets.length >= 2) return;
    kata.kataResets.push(battle.time);
    kata.skillCd = 2;
    note(battle, "kata-reset");
  }

  function respawn(battle, u) {
    u.alive = true;
    u.pilot = false;
    u.pow = u.basePow * (u.row === "front" ? FRONT_MULT : 1);
    u.maxHp = u.def.hp * levelMult(u.level) * (u.hpMult || 1);
    u.hp = u.maxHp;
    u.burn = 0;
    u.poison = 0;
    u.stun = 0;
    u.lock = 0;
    u.firstHit = true;
    u.pierce = 0;
    u.skillCd = u.cd * FIRST_CAST;
    u.x = u.homeX;
    u.z = u.homeZ;
    floatText(battle, u.x, u.z, "เกิดใหม่", "#9ad8ff");
    if (u.id === "DG-301") {
      nova(battle, u, powOf(u), 2.5, "fire");
      if (u.level >= 3) u.auraFire = 3;
    }
  }

  function cast(battle, u) {
    const lv = u.level;
    const p = powOf(u);
    battle.log = u.def.th;
    note(battle, "cast:" + u.id);
    if (u.id === "DG-101") {
      u.shield = Math.min(u.maxHp * 0.5, lv === 1 ? 150 : lv === 2 ? 240 : 360);
      u.shieldT = 4;
      battle.units.forEach((o) => {
        if (o.alive && o.side !== u.side && o.row === "front" && dist(u, o) <= (lv >= 3 ? 5 : 4) && o.immTaunt <= 0) {
          o.taunt = lv === 1 ? 2 : lv === 2 ? 2.5 : 3;
          o.tauntUid = u.uid;
          o.immTaunt = o.taunt + 2;
        }
      });
    } else if (u.id === "DG-102") {
      u.headshot = true;
    } else if (u.id === "DG-103") {
      u.x += (u.side === 0 ? 1 : -1) * (lv >= 2 ? 6 : 5);
      u.x = clamp(u.x, FIELD_MIN, FIELD_MAX);
      battle.mines.push({ trail: true, side: u.side, x: u.x, z: u.z, t: lv >= 3 ? 5 : lv === 2 ? 4 : 3, pow: p, owner: u });
    } else if (u.id === "DG-104") {
      let allies = battle.units.filter((o) => o.alive && o.side === u.side && o.row === "front" && !o.clone);
      // No front ally: kindle the nearest ally, herself included.
      if (!allies.length) allies = battle.units.filter((o) => o.alive && o.side === u.side && !o.clone).sort((a, b) => dist(a, u) - dist(b, u)).slice(0, 1);
      else allies.sort((a, b) => nearestEnemyDist(battle, a) - nearestEnemyDist(battle, b));
      allies.slice(0, lv >= 2 ? 3 : 2).forEach((a) => { a.kindle = lv >= 3 ? 6 : 4; floatText(battle, a.x, a.z, "ติดไฟ", "#ffb15a"); });
    } else if (u.id === "DG-105") {
      u.infect = lv >= 3 ? 5 : lv === 2 ? 4 : 3;
    } else if (u.id === "DG-106") {
      // Pop-up bombs land on enemy front positions, wait 1.2 s, then explode in a 2 m radius. Enemies can walk out.
      const foes = livingFront(battle, 1 - u.side);
      const shots = lv >= 3 ? 4 : 3;
      for (let i = 0; i < shots && foes.length; i++) {
        const t = foes[i % foes.length];
        battle.mines.push({ popup: true, side: u.side, x: t.x + (Math.random() - 0.5) * 0.6, z: t.z, t: 1.2, delay: 1.2, r: 2, dmg: p * (lv === 1 ? 1.6 : lv === 2 ? 1.9 : 2.2), slow: lv >= 3, owner: u });
      }
    } else if (u.id === "DG-201") {
      u.x = sideX(1 - u.side, (BACK_X[0] + BACK_X[1]) / 2);
      u.pierce = lv >= 3 ? 5 : lv === 2 ? 4 : 3;
      u.pierceStacks = lv >= 3 ? 3 : 2;
    } else if (u.id === "DG-202") {
      const foes = livingFront(battle, 1 - u.side).filter((o) => dist(u, o) <= u.range + 0.5).sort((a, b) => powOf(b) - powOf(a));
      foes.slice(0, lv >= 3 ? 2 : 1).forEach((f) => {
        const cut = lv === 1 ? 0.25 : lv === 2 ? 0.3 : 0.35;
        if (cut >= f.powDebuff) {
          f.powDebuff = cut;
          f.frDebuff = cut;
          f.powDebuffT = lv === 1 ? 5 : lv === 2 ? 5.5 : 6;
        }
        applyPoison(f, 2, p, u.id, u.level);
      });
    } else if (u.id === "DG-203") {
      const t = leapTarget(battle, u);
      if (t) {
        // Leap onto the target: Crashie lands right in front of it.
        u.x = clamp(t.x + (u.side === 0 ? -0.7 : 0.7), Math.min(FIELD_MIN, u.x), Math.max(FIELD_MAX, u.x));
        u.z = t.z;
        note(battle, "leap");
        hurtUnit(battle, t, p * (lv === 1 ? 1.5 : lv === 2 ? 1.8 : 2.2), "explosion", u, true);
        splash(battle, u, t, p * 0.7, 2.5);
        if (t.alive && t.immStun <= 0) { t.stun = lv === 1 ? 0.5 : lv === 2 ? 0.75 : 1; t.immStun = t.stun + 2; }
        burst(battle, t.x, t.z, "explosion");
      }
    } else if (u.id === "DG-204") {
      const base = battle.bases[1 - u.side];
      const unitMult = lv === 1 ? 2 : lv === 2 ? 2.5 : 3;
      const baseMult = lv >= 3 ? 1.5 : 1;
      hurtBase(battle, base, p * baseMult, "explosion", false);
      battle.bases[u.side].dealt += p * baseMult;
      u.dmgBase += p * baseMult;
      livingFront(battle, 1 - u.side).forEach((o) => {
        if (Math.abs(o.x - baseX(base)) <= 3) {
          hurtUnit(battle, o, p * unitMult, "explosion", u, true);
          splash(battle, u, o, p * unitMult * 0.5, 3);
        }
      });
      burst(battle, baseX(base), 0, "explosion");
    } else if (u.id === "DG-205") {
      u.throttle = lv >= 3 ? 4 : lv === 2 ? 3.5 : 3;
    } else if (u.id === "DG-206") {
      let best = null;
      battle.units.forEach((o) => {
        if (o.alive && o.side === u.side && o.row === "front" && !o.clone && (!best || o.hp / o.maxHp < best.hp / best.maxHp)) best = o;
      });
      if (best) {
        let heal = lv === 1 ? 180 : lv === 2 ? 290 : 430;
        const ransoma = battle.units.some((o) => o.alive && o.side !== u.side && o.id === "DG-404");
        if (ransoma && best.poison >= 5) heal *= 0.5;
        const gain = Math.min(heal, best.maxHp - best.hp);
        best.hp += gain;
        u.healDone += gain;
        if (lv >= 3) { best.burn = 0; best.poison = 0; }
        floatText(battle, best.x, best.z, "+" + Math.round(heal), "#7dffc2");
      }
    } else if (u.id === "DG-208") {
      const own = battle.bases[u.side];
      let heal = lv === 1 ? 120 : lv === 2 ? 180 : 260;
      if (own.burn > 0) heal *= 0.5;
      const room = Math.max(0, own.max * healCapPct(lv) - own.healed);
      heal = Math.min(heal, room, own.max - own.hp);
      if (heal > 0) {
        own.hp += heal;
        own.healed += heal;
        u.healDone += heal;
        floatText(battle, baseX(own), 0, "+" + Math.round(heal), "#7dffc2");
        burst(battle, baseX(own), 0, "heal");
        note(battle, "base-heal:" + Math.round(heal));
      }
    } else if (u.id === "DG-207") {
      // Harpoon: pull the nearest enemy front ahead in her lane to her spear tip, then stab it.
      const t = lanceTarget(battle, u);
      if (t) {
        t.x = u.x + (u.side === 0 ? 1 : -1) * 1.1;
        t.z = u.z;
        if (t.channel > 0) t.channel = 0;
        note(battle, "pull");
        hurtUnit(battle, t, p * (lv === 1 ? 1.8 : lv === 2 ? 2.2 : 2.6), "normal", u, true);
        burst(battle, t.x, t.z, "hit");
      }
    } else if (u.id === "DG-301") {
      nova(battle, u, p * (lv === 1 ? 1.5 : lv === 2 ? 1.8 : 2.2), 2.5, "fire");
    } else if (u.id === "DG-302") {
      u.channel = lv >= 3 ? 4 : 3;
      u.beamTick = 0;
      u.beamMult = lv === 1 ? 1.5 : lv === 2 ? 1.8 : 2.2;
    } else if (u.id === "DG-303") {
      livingFront(battle, 1 - u.side).forEach((o) => {
        if (dist(u, o) <= 3) {
          hurtUnit(battle, o, p * (lv === 1 ? 1.6 : lv === 2 ? 2 : 2.5), "explosion", u, true);
          const lo = Math.min(FIELD_MIN, o.x);
          const hi = Math.max(FIELD_MAX, o.x);
          o.x = clamp(o.x + (o.side === 0 ? -1 : 1) * 2, lo, hi);
          if (lv >= 3 && o.alive && o.immStun <= 0) { o.stun = 1; o.immStun = 3; }
        }
      });
      burst(battle, u.x, u.z, "explosion");
    } else if (u.id === "DG-304") {
      const cap = lv >= 2 ? 6 : 4;
      const n = lv >= 2 ? 3 : 2;
      const owned = battle.mines.filter((m) => !m.trail && m.side === u.side).length;
      const room = Math.max(0, cap - owned);
      for (let i = 0; i < Math.min(n, room); i++) {
        battle.mines.push({
          side: u.side,
          x: sideX(u.side, 5.8 + Math.random() * 3),
          z: LANE_Z[i % 3],
          dmg: p * (lv >= 3 ? 2.5 : 2),
          owner: u,
        });
      }
    } else if (u.id === "DG-305") {
      const foes = livingFront(battle, 1 - u.side);
      const sick = foes.filter((o) => o.poison > 0);
      if (!sick.length) {
        // Seed: no poisoned enemy front, so infect the one with the most HP.
        const big = foes.sort((a, b) => b.hp - a.hp)[0];
        if (big) { applyPoison(big, lv >= 3 ? 5 : 4, p, u.id, u.level); note(battle, "venoma-seed"); }
      } else {
        sick.forEach((o) => {
          applyPoison(o, lv >= 3 ? 5 : lv === 2 ? 4 : 3, p, u.id, u.level);
          if (lv >= 3) o.vuln = 4;
        });
        note(battle, "venoma-amp");
      }
    } else if (u.id === "DG-306") {
      const foes = livingFront(battle, 1 - u.side).filter((o) => dist(u, o) <= 8).sort((a, b) => a.hp - b.hp);
      if (foes[0]) {
        u.x = foes[0].x + (u.side === 0 ? -1.1 : 1.1);
        hurtUnit(battle, foes[0], p * (lv === 1 ? 2 : lv === 2 ? 2.4 : 3), "normal", u, true);
      }
    } else if (u.id === "DG-307") {
      const foes = livingFront(battle, 1 - u.side).filter((o) => dist(u, o) <= u.range + 0.5).sort((a, b) => b.hp - a.hp);
      u.streamTarget = foes[0] ? foes[0].uid : "";
      u.channel = 2;
      u.streamLeft = lv >= 3 ? 10 : 8;
      u.streamGap = 0;
      u.streamMult = lv >= 2 ? 0.7 : 0.6;
    } else if (u.id === "DG-401") {
      battle.units.forEach((o) => {
        if (o.alive && o.side === u.side) {
          const buff = lv === 1 ? 0.25 : lv === 2 ? 0.3 : 0.35;
          o.frBuff = Math.max(o.frBuff, buff);
          o.frBuffT = Math.max(o.frBuffT, lv >= 3 ? 5 : 4);
        }
      });
      u.shield = Math.min(u.maxHp * 0.5, lv === 1 ? 300 : lv === 2 ? 480 : 720);
      u.shieldT = 4;
    } else if (u.id === "DG-402") {
      const mult = lv === 1 ? 4 : lv === 2 ? 4.5 : 5;
      livingFront(battle, 1 - u.side).forEach((o) => {
        if (Math.abs(o.z - u.z) <= 1.4) hurtUnit(battle, o, p * mult, "normal", u, true);
      });
      const back = highestPowBack(battle, 1 - u.side);
      if (back) hurtUnit(battle, back, p * mult * (lv >= 3 ? 1 : 0.5), "normal", u, true);
    } else if (u.id === "DG-403") {
      const livingClones = battle.units.filter((o) => o.clone && o.alive && o.side === u.side).length;
      const want = lv >= 3 ? 3 : 2;
      const n = Math.max(0, Math.min(want, 3 - livingClones));
      for (let i = 0; i < n; i++) {
        spawn(battle, { def: u.def, level: u.level, row: "front", slot: u.slot, powMult: 0.4, hpMult: lv >= 3 ? 0.35 : 0.25 }, u.side);
        const made = battle.units[battle.units.length - 1];
        made.clone = true;
        made.cloneLife = lv >= 2 ? 8 : 6;
        made.pow = powOf(u) * 0.4;
        made.basePow = made.pow;
        made.x = u.x;
        made.z = u.z + (i - 1) * 0.4;
        made.skillCd = 99;
      }
    } else if (u.id === "DG-404") {
      const foes = livingFront(battle, 1 - u.side).filter((o) => dist(u, o) <= u.range + 0.5).sort((a, b) => powOf(b) - powOf(a));
      foes.slice(0, lv >= 3 ? 2 : 1).forEach((f) => {
        if (f.immLock <= 0) {
          f.lock = lv === 1 ? 2.5 : lv === 2 ? 3 : 3.5;
          f.immLock = f.lock + 2;
        }
        applyPoison(f, 4, p, u.id, u.level);
      });
    } else if (u.id === "DG-405") {
      let copy = 0;
      livingFront(battle, 1 - u.side).forEach((o) => {
        hurtUnit(battle, o, p * (lv === 1 ? 2.5 : lv === 2 ? 3 : 3.8), "fire", u, true);
        const times = lv >= 3 ? 3 : 2;
        for (let i = 0; i < times; i++) applyBurnUnit(battle, o, u);
        if (o.alive && o.burn > 0) copy += Math.floor(o.burn * 0.5);
      });
      // Meltdown: half of each burned enemy front's Burn is copied onto the enemy base.
      if (copy > 0) {
        const eb = battle.bases[1 - u.side];
        eb.burn += copy;
        eb.burnCap = Math.max(eb.burnCap, eb.burn);
        eb.burnSide = u.side;
        floatText(battle, baseX(eb), 0, "ไหม้ +" + copy, "#ff9a3c");
        note(battle, "nova-base-burn:" + copy);
      }
    } else if (u.id === "DG-406") {
      u.channel = 2;
      u.barrage = lv >= 3 ? 10 : lv === 2 ? 8 : 6;
      u.barrageGap = 0;
    }
  }

  function channelTick(battle, u, dt) {
    if (u.id === "DG-302") {
      u.beamTick -= dt;
      if (u.beamTick <= 0) {
        u.beamTick = 0.5;
        livingFront(battle, 1 - u.side).forEach((o) => {
          if (Math.abs(o.z - u.z) <= 1.5) {
            hurtUnit(battle, o, powOf(u) * u.beamMult, "fire", u, true);
            applyBurnUnit(battle, o, u);
          }
        });
      }
    } else if (u.id === "DG-307") {
      u.streamGap -= dt;
      if (u.streamGap <= 0 && u.streamLeft > 0) {
        u.streamGap = 0.22;
        u.streamLeft -= 1;
        const t = battle.units.find((o) => o.uid === u.streamTarget && o.alive) || nearestFront(battle, u, 1 - u.side, u.range + 0.5);
        if (t) {
          t.mark = 0.6;
          t.markSide = u.side;
          t.markBy = u.uid;
          const dmg = powOf(u) * u.streamMult * packetMult(u, t);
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
          const t = foes[Math.floor(Math.random() * foes.length)];
          hurtUnit(battle, t, powOf(u) * 0.7, "explosion", u, true);
          splash(battle, u, t, powOf(u) * 0.35, 2);
          burst(battle, t.x, t.z, "explosion");
        }
      }
    }
  }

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
    if (battle.time >= TIMEOUT) apart = Math.abs(a.hp / a.max - b.hp / b.max) >= 0.08;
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

  function applyBurnUnit(battle, target, src) {
    if (!target || !target.alive) return;
    const pow = powOf(src);
    const add = Math.max(1, Math.round(pow * 0.1));
    const cap = Math.max(1, Math.round(Math.max(target.burnPow, pow) * 0.3));
    target.burnPow = Math.max(target.burnPow, pow);
    target.burnSide = src.side;
    target.burn = Math.min(cap, target.burn + add);
    if (src.id === "DG-205" && src.throttle > 0) { target.burnHold = battle.time + src.throttle; note(battle, "burn-hold"); }
  }
  function applyBurnBase(base, pow, side) {
    const add = Math.max(1, Math.round(pow * 0.1));
    base.burnCap = Math.max(base.burnCap, Math.max(1, Math.round(pow * 0.3)));
    base.burnSide = side;
    base.burn = Math.min(base.burnCap, base.burn + add);
  }
  function burnMult(battle, side) {
    return battle.units.some((u) => u.alive && !u.clone && u.side === side && u.id === "DG-405") ? 1.25 : 1;
  }
  function applyPoison(target, stacks, pow, fromId, fromLevel) {
    if (!target || !target.alive) return;
    target.poison = Math.min(8, target.poison + stacks);
    target.poisonPow = pow;
    target.poisonFrom = fromId || target.poisonFrom;
    if (fromId === "DG-105") target.poisonFromLevel = fromLevel || 1;
    target.poisonLife = 4;
    target.poisonT = 1;
  }
  function spreadPoison(battle, dead) {
    const foes = livingFront(battle, dead.side).filter((o) => dist(o, dead) <= 4).sort((a, b) => dist(a, dead) - dist(b, dead));
    const n = (dead.poisonFromLevel || 1) >= 3 ? 2 : 1;
    foes.slice(0, n).forEach((next) => {
      next.poison = Math.min(8, next.poison + dead.poison);
      next.poisonPow = dead.poisonPow;
      next.poisonFrom = "DG-105";
    });
    note(battle, "spread");
  }
  function splash(battle, u, center, amount, radius) {
    battle.units.forEach((o) => {
      if (o.alive && o.side !== u.side && o.row === "front" && o.uid !== center.uid && dist(o, center) <= radius) {
        hurtUnit(battle, o, amount, "explosion", u, true);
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
      applyPoison(best, 1, powOf(u), u.id, u.level);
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
          splash(battle, m.owner, o, m.dmg * 0.5, 2);
          burst(battle, o.x, o.z, "explosion");
          hit = true;
        }
      });
      return !hit;
    });
  }
  function burst(battle, x, z, kind) {
    battle.fx.push({ x, z, kind, t: 0, life: kind === "explosion" ? 0.35 : 0.28 });
  }
  function tickFx(battle, dt) {
    battle.fx.forEach((f) => { f.t += dt; });
    battle.fx = battle.fx.filter((f) => f.t < f.life);
    battle.floats.forEach((f) => { f.t += dt; f.y -= dt * 28; });
    battle.floats = battle.floats.filter((f) => f.t < 0.8);
  }
  function floatText(battle, x, z, text, color) {
    battle.floats.push({ x, z, text, color, t: 0, y: 0 });
  }
  function note(battle, text) { battle.events.push(text); }

  function livingFront(battle, side) {
    return battle.units.filter((u) => u.alive && u.side === side && u.row === "front");
  }
  function nearestFront(battle, u, side, maxD) {
    let best = null;
    let bestD = maxD;
    battle.units.forEach((o) => {
      if (o.alive && o.side === side && o.row === "front") {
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
  function moveToward(u, target, dt) {
    const dx = target.x - u.x;
    const dz = target.z - u.z;
    const d = Math.hypot(dx, dz) || 1;
    const stepLen = u.spd * dt * (u.slow > 0 ? 0.7 : 1);
    const lo = Math.min(FIELD_MIN, u.x);
    const hi = Math.max(FIELD_MAX, u.x);
    u.x += (dx / d) * Math.min(stepLen, d);
    u.z += (dz / d) * Math.min(stepLen, d);
    u.x = clamp(u.x, lo, hi);
    u.facing = dx >= 0 ? 1 : -1;
  }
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
    return battle.result || { winner: 0, playerHp: battle.bases[0].hp, enemyHp: battle.bases[1].hp, playerDealt: 0, enemyDealt: 0, time: battle.time };
  }

  global.DigiCombat = { GARRISON, GARRISON_CAP, DEATH_COST, COVER_R, BASE_START, BASE_STEP, baseFor, FRONT_MULT, TIMEOUT, W, LANE_Z, BACK_X, BASE_X, FRONT_X, MAX_UNITS, sideX, slotPos, createBattle, step, simulate, levelMult };
})(typeof window !== "undefined" ? window : globalThis);
