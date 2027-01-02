/* Digigirl v17 C4 codex (DOM). Layout: header strip (title, pill tabs, close) over three columns: filter rail (tier tabs, type chips, search),
   portrait tile grid, detail panel (art, LV1/LV2/LV3 switch, ability text, stat bars). Help tab: chapter nav + numbered step cards. Styles: css/codex17.css */
(function (global) {
  const E = global.DigiEco, A = global.DigiArch, RD = global.DigiRunData, AD = global.DigiArchData, Meta = global.DigiMeta;
  const Codex = {};
  let root = null, ctx = null;
  const S = { tab: "unit", sub: 1, sel: null, compare: null, cmpMode: false, lv: 1, q: "", types: {}, chap: 0 };
  const TABS = [["unit", "ยูนิต"], ["relic", "Relic"], ["cmdr", "ผู้บัญชาการ"], ["event", "อีเวนต์"], ["help", "วิธีเล่น"]];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const D = () => E.getData();
  const imgOf = (id) => "assets/units/" + id.toLowerCase().replace("-", "") + ".png";
  const meta = () => (ctx && ctx.meta ? ctx.meta() : null);

  // ------------------------------------------------------------------ stats
  const STATS = [
    { g: "หลัก", k: "hp", th: "HP (เลือด)", f: (d) => d.hp, c: "#d9645a", fmt: (v) => Math.round(v) },
    { g: "หลัก", k: "pow", th: "POW (พลังโจมตี)", f: (d) => d.pow, c: "#d9645a", fmt: (v) => Math.round(v) },
    { g: "หลัก", k: "fr", th: "FR (ความเร็วยิง)", f: (d) => d.fr, c: "#e6b43c", fmt: (v) => v.toFixed(2) },
    { g: "หลัก", k: "dps", th: "DPS (POW × FR)", f: (d) => d.pow * d.fr, c: "#4ea36a", fmt: (v) => Math.round(v) },
    { g: "รอง", k: "cd", th: "CD ท่า (วิ · ต่ำ = ดี)", f: (d) => d.cd, c: "#e6b43c", fmt: (v) => v.toFixed(1), low: true },
    { g: "รอง", k: "range", th: "ระยะยิง (ม.)", f: (d) => d.range, c: "#e6b43c", fmt: (v) => v.toFixed(1) },
    { g: "รอง", k: "spd", th: "ความเร็วเดิน", f: (d) => d.spd, c: "#e6b43c", fmt: (v) => v.toFixed(1) },
    { g: "รอง", k: "resp", th: "CD เกิด (วิ · ต่ำ = ดี)", f: (d) => d.respawn_cd, c: "#e6b43c", fmt: (v) => v.toFixed(1), low: true },
    { g: "พิเศษ", k: "cost", th: "ราคาซื้อ (ทอง)", f: (d) => d.cost, c: "#d9645a", fmt: (v) => Math.round(v), neutral: true },
    { g: "พิเศษ", k: "front", th: "POW เมื่อวางแนวหน้า (x1.45)", f: (d) => d.pow * 1.45, c: "#4ea36a", fmt: (v) => Math.round(v) },
    { g: "พิเศษ", k: "lv2", th: "POW เมื่อ LV2 (x2.2)", f: (d) => d.pow * 2.2, c: "#4ea36a", fmt: (v) => Math.round(v) },
    { g: "พิเศษ", k: "lv3", th: "POW เมื่อ LV3 (x4.8)", f: (d) => d.pow * 4.8, c: "#4ea36a", fmt: (v) => Math.round(v) },
    { g: "พิเศษ", k: "lv4", th: "★ POW เมื่อ LV4 (x" + global.DigiCombat.levelMult(4).toFixed(1) + " · เลเวลไม่จำกัด x" + (Math.round(global.DigiCombat.ulvMult(4) * 100) / 100) + ")", f: (d) => d.pow * global.DigiCombat.unitMult(d.id, 4, 0), c: "#c9a227", fmt: (v) => Math.round(v) },
  ];
  let scale = null;
  function getScale() {
    if (scale) return scale;
    scale = {};
    const base = D().units.filter((u) => u.tier <= 6);
    STATS.forEach((s) => { const vals = base.map(s.f).sort((a, b) => a - b); scale[s.k] = { max: vals[vals.length - 1], min: vals[0], p85: vals[Math.floor(vals.length * 0.85)], p15: vals[Math.floor(vals.length * 0.15)] }; });
    return scale;
  }
  // v17 C4: HP / POW / DPS follow the chosen level (combat.js unitMult, same as the shop tooltip); bar fill keeps the LV1 ratio; the LV2/LV3/LV4 POW rows stay LV1-based references.
  const LVK = { hp: 1, pow: 1, dps: 1 };
  function statRow(def, s, other, m) {
    const sc = getScale()[s.k];
    const mm = LVK[s.k] ? m : 1;
    const v = s.f(def) * mm;
    let frac = Math.max(0.03, Math.min(1, v / (sc.max * mm)));
    if (s.low) frac = Math.max(0.03, Math.min(1, 1 - (v - sc.min) / (sc.max - sc.min + 1e-9) * 0.95));
    const good = !s.neutral && (s.low ? v <= sc.p15 : v >= sc.p85 * mm);
    const cls = s.neutral ? "neu" : frac >= 0.66 ? "hi" : frac >= 0.36 ? "mid" : "lo";
    let cmp = "";
    if (other) { const d = v - s.f(other) * mm; cmp = "<span class='cx17-delta " + (d === 0 ? "" : ((s.low ? d < 0 : d > 0) ? "up" : "dn")) + "'>" + (d === 0 ? "=" : (d > 0 ? "+" : "") + s.fmt(d)) + "</span>"; }
    return "<div class='cx17-row'><span class='cx17-lab'>" + s.th + "</span><span class='cx17-valw'>" + (good ? "<span class='cx17-up' title='อยู่ใน 15% ที่ดีที่สุด'>👍</span>" : "") + "<b class='cx17-val'>" + s.fmt(v) + "</b>" + cmp + "</span><span class='cx17-bar " + cls + "'><i style='width:" + Math.round(frac * 100) + "%'></i></span></div>";
  }
  function statBlock(def, other, m) {
    return ["หลัก", "รอง", "พิเศษ"].map((g) => "<div class='cx17-grp'><h4>" + g + "</h4>" + STATS.filter((s) => s.g === g && !(def.siege && s.k === "cd")).map((s) => statRow(def, s, other, m)).join("") + "</div>").join("");
  }
  const lvMult = (def, lv) => (global.DigiCombat.unitMult ? global.DigiCombat.unitMult(def.id, lv, 0) : global.DigiCombat.levelMult(lv));
  const tierLab = (t) => (t === 7 ? "มิธิก" : "ระดับ " + t);
  const norm = (x) => String(x || "").toLowerCase();

  // ------------------------------------------------------------------ shared pieces
  function railSearch(ph) { return "<label class='cx17-search'><span class='cx17-lbl'>ค้นหา</span><input type='search' class='cx17-q' data-q='1' value='" + esc(S.q) + "' placeholder='" + esc(ph) + "' autocomplete='off' spellcheck='false'></label>"; }
  const gemHtml = (t, txt) => "<span class='cx17-gem'>" + (txt || "T" + t) + "</span>";
  const emptyGrid = "<p class='cx17-none'>ไม่พบรายการที่ตรงกับตัวกรอง</p>";

  // ------------------------------------------------------------------ unit tab
  function mythicKnown() {
    const m = meta();
    return !!(m && m.book && Object.keys(m.book.mythic || {}).length);
  }
  function unitDiscovered(def) {
    if (def.tier < 7) return true;
    const m = meta();
    return !!(m && m.book.mythic && m.book.mythic[def.id]);
  }
  function unitList(tier) { return D().units.filter((u) => u.tier === tier); }
  function unitsShown() {
    const q = norm(S.q.trim()), tf = Object.keys(S.types).filter((k) => S.types[k]);
    let list = q ? D().units : unitList(S.sub);
    if (q) list = list.filter((u) => unitDiscovered(u) && (norm(u.th).indexOf(q) >= 0 || norm(u.en).indexOf(q) >= 0 || norm(u.id).indexOf(q) >= 0));
    if (tf.length) list = list.filter((u) => unitDiscovered(u) && tf.indexOf(u.type_key) >= 0);
    return list;
  }
  function unitGrid() {
    const list = unitsShown();
    if (!list.length) return emptyGrid;
    return list.map((u) => {
      const disc = unitDiscovered(u);
      return "<button class='cxItem cx17-tile t" + u.tier + (S.sel === u.id ? " on" : "") + (S.cmpMode && S.compare === u.id ? " cmp" : "") + (disc ? "" : " lock") + "' data-unit='" + u.id + "' title='" + (disc ? esc(u.th) + " · " + esc(u.en) : "ยังไม่พบ") + "'>" +
        "<span class='cx17-art'>" + (disc ? "<img src='" + imgOf(u.id) + "' alt='' loading='lazy' decoding='async'>" : "<span class='cx17-q1'>?</span>") + "</span>" + gemHtml(u.tier) + "<span class='cx17-cost'>" + (disc ? u.cost : "?") + "</span>" +
        "<span class='cx17-nm'>" + (disc ? esc(u.th) : "???") + "</span></button>";
    }).join("");
  }
  const TYPES = [["normal", "ธรรมดา"], ["fire", "ไฟ"], ["poison", "พิษ"], ["explosion", "ระเบิด"]];
  function archPill(def) { return ""; } // v17 B2: no build/role label
  function unitRelatives(def) { return ""; } // v17 B2: no build/role lists (hover highlight on the board still shows who works with whom)
  // v16 skill x2: every per-level skill number of the unit (units.json skill_lv), generated - never hand-typed. v17 C4: the chosen level is highlighted.
  function skillLvBlock(def, lv) {
    const rows = global.DigiCombat.skillLvRows(def);
    if (!rows.length) return "";
    return "<div class='cx17-sk'><div class='cx17-skh'>ตัวเลขท่า LV1 / LV2 / LV3</div>" + rows.map((r) => {
      const parts = r.txt.split(" / ");
      const cells = parts.length === 3 ? parts.map((p, i) => "<span class='" + (i === lv - 1 ? "on" : "") + "'>" + esc(p) + "</span>").join("") : "<span class='on'>" + esc(r.txt) + "</span>";
      return "<div class='cx17-skr" + (r.pas ? " pas" : "") + "'" + (r.why ? " title='" + esc(r.why) + "'" : "") + "><span class='cx17-skn'>" + esc(r.th) + (r.pas ? " <em>(ไม่ใช่ท่า)</em>" : "") + "</span><span class='cx17-skv'>" + cells + "</span></div>";
    }).join("") + "</div>";
  }
  function unitDetail(def) {
    if (!unitDiscovered(def)) {
      return "<div class='cx17-hero t7'><div class='cx17-heroart'><span class='cx17-q1 big'>?</span></div><div class='cx17-heroinfo'><h2 class='cx17-h2'>???</h2><div class='cx17-chips'>" + gemHtml(7, "มิธิก") + "</div></div></div><div class='cx17-sec'><p><b>ยังไม่เคยพบ</b> ยูนิตมิธิกไม่ขายในร้านปกติ</p><p>วิธีได้: ผู้บัญชาการ <b>เกมเมอร์</b> (ต้นรอบ 8) · Relic <b>ธูปมิธิก</b> · <b>ตั๋วแดง</b> · เหตุการณ์ ไข่มิธิก / ห้องทดลองกลับชาติ</p></div>";
    }
    const lv = Math.max(1, Math.min(3, S.lv || 1));
    const lvTxt = (l) => A.abilityText(def.id, l);
    const m = meta(); const stk = m ? Meta.stickersOf(m, def.id) : { won: false, medal10: false, lv3: false };
    const cmpDef = S.cmpMode && S.compare && S.compare !== def.id ? D().byId[S.compare] : null;
    const tl = tierLab(def.tier), lm = lvMult(def, lv);
    let h = "<div class='cx17-hero t" + def.tier + "'><div class='cx17-heroart'><img src='" + imgOf(def.id) + "' alt=''>" + gemHtml(def.tier) + "</div><div class='cx17-heroinfo'><h2 class='cx17-h2'>" + esc(def.th) + "</h2><div class='cx17-en'>" + esc(def.en) + "</div><div class='cx17-chips'>" +
      "<span class='cx17-chip ty-" + def.type_key + "'>" + esc(def.type) + "</span><span class='cx17-chip'>" + (def.row_key === "front" ? "แนะนำแนวหน้า" : "แนะนำหลังฐาน") + "</span><span class='cx17-chip'>" + tl + " · " + def.cost + " ทอง</span></div>" +
      "<button class='cx17-cmpbtn" + (S.cmpMode ? " on" : "") + "' data-act='compare'>" + (S.cmpMode ? "เลิกเทียบ" : "เทียบยูนิต") + "</button></div></div>";
    h += "<div class='cx17-stk' title='สติกเกอร์สะสม (ไม่มีผลต่อพลัง)'><span class='" + (stk.won ? "on" : "") + "'>🥉 ชนะด้วย</span><span class='" + (stk.medal10 ? "on" : "") + "'>🏅 10 ชนะ</span><span class='" + (stk.lv3 ? "on" : "") + "'>⭐ LV3 10 ชนะ</span></div>";
    h += "<div class='cx17-lvsw' role='group' aria-label='เลเวล'><span class='cx17-lbl'>ดูที่เลเวล</span>" + [1, 2, 3].map((l) => "<button data-lv='" + l + "' class='" + (l === lv ? "on" : "") + "'>LV" + l + (l > 1 ? " <em>x" + lvMult(def, l) + "</em>" : "") + "</button>").join("") + "</div>";
    h += "<div class='cx17-sec'><p class='cx17-skill'><b>" + esc(def.special_th || "ท่า") + "</b></p><div class='cx17-lines'>" + String(def.skill_short || "").split(" · ").map((c) => "<div>" + esc(c) + "</div>").join("") + "</div>" + skillLvBlock(def, lv) +
      (lvTxt(1) ? "<p class='cx17-ab'><b>ความสามารถติดตัว LV" + lv + "</b> " + esc(lvTxt(lv)) + "</p>" + [1, 3].filter((l) => l !== lv).map((l) => "<p class='cx17-ab2'><i>LV" + l + "</i> " + esc(lvTxt(l)) + "</p>").join("") + "<p class='cx17-ab2 star'><i>★ LV4</i> " + esc(lvTxt(4)) + " <em>(HP/POW x" + (Math.round(lvMult(def, 4) / lvMult(def, 3) * 100) / 100) + " เทียบ LV3 · ท่าชาร์จเร็ว +20% · " + (A.fastMergeSpecies(def.id) ? "ได้จากการรวม 2 ตัว หรืออีเวนต์ / Relic" : "ได้จากอีเวนต์ / Relic เท่านั้น ไม่ได้จากการรวมยูนิต") + ")</em></p>" : "") + "</div>";
    h += "<div class='cx17-sec'>" + (cmpDef ? "<div class='cx17-cmphead'><b>" + esc(def.th) + "</b> เทียบกับ <b>" + esc(cmpDef.th) + "</b> <em>(+ = ดีกว่า)</em></div>" : "") +
      "<div class='cx17-lvnote'>HP / POW / DPS ที่ <b>LV" + lv + "</b>" + (lv > 1 ? " (x" + lm + " ของ LV1)" : "") + "</div>" + statBlock(def, cmpDef, lm) +
      "<p class='cx17-foot'>ทุกแถบใช้สเกลเดียวกันกับยูนิตทั้ง " + D().units.length + " ตัว (เต็ม = ค่าสูงสุดของเกม) · 👍 = อยู่ใน 15% สูงสุด (CD: ต่ำสุด 15%) · แถบเขียว/เหลือง/แดง = สูง/กลาง/ต่ำ · ค่าเป็น LV1 ไม่รวมโบนัส Relic · HP/POW: LV2 x2.2 (แรงกว่า LV1 สองตัว) · LV3 x4.8 · LV4 x6.0 (บิตการ์ด ทรอย่า มัลวีน่า x" + (Math.round(global.DigiCombat.ulvMult(4) * 100) / 100) + ")</p></div>";
    return h;
  }
  function unitTab() {
    const tierBtn = (t) => "<button data-sub='" + t + "' title='" + tierLab(t) + "' class='cx17-tb t" + t + (t === 7 ? " myth" : "") + (S.sub === t ? " on" : "") + "'>" + (t === 7 ? (mythicKnown() ? "มิธิก" : "???") : "T" + t) + "</button>";
    const chips = "<button data-type='all' class='cx17-tchip" + (Object.keys(S.types).some((k) => S.types[k]) ? "" : " on") + "'>ทั้งหมด</button>" + TYPES.map((t) => "<button data-type='" + t[0] + "' class='cx17-tchip ty-" + t[0] + (S.types[t[0]] ? " on" : "") + "'>" + t[1] + "</button>").join("");
    const rail = "<div class='cx17-rh'>ระดับ</div><div class='cxSub cx17-tiers'>" + [1, 2, 3, 4, 5, 6, 7].map(tierBtn).join("") + "</div><div class='cx17-rh'>ชนิดดาเมจ</div><div class='cx17-types'>" + chips + "</div>" + railSearch("ชื่อไทย หรือ English");
    const base = S.q.trim() ? D().units : unitList(S.sub);
    if (!S.sel || !D().byId[S.sel] || (!S.q.trim() && D().byId[S.sel].tier !== S.sub)) { const l = unitsShown(); S.sel = (l[0] || base[0]).id; }
    return { rail, grid: unitGrid(), detail: unitDetail(D().byId[S.sel]) };
  }

  // ------------------------------------------------------------------ relic tab
  const STAGE_TH = { 1: "ทั่วไป", 2: "หายาก", 3: "เอพิก", 4: "ตำนาน", 5: "มหัศจรรย์", 6: "สูงสุด" }; // v16: = unit shop tier names (economy.js RELIC_TIER_TH)
  // v16 footer: numbers come from code (economy.js relicStageFor, run.js giftStage / openGift, run.js GIFT_BOX) - text_check.js verifies them.
  const FOOT = "ของขวัญเลเวลอัป = Relic ระดับเดียวกับยูนิตที่รวม (LV2 และ LV3 เท่ากัน · ยูนิตระดับ 6 ให้ระดับ 5 · มิธิกให้ระดับ 6 · LV4 = +1) · แผนที่สมบัติ / นักล่าสมบัติ +1 ระดับ (ไม่ซ้อน) · กล่องของขวัญในร้าน: ม่วง ระดับ 4 · ทอง ระดับ 5 · แดง ระดับ 6 · ดาบ: ไม้ +5% (1) → ฮีโร่ +16% (3) → อัศวินสุริยะ +40% (4) → เดอรันดาล +95% (5) → เอกซ์คาลิเบอร์ +200% (6)";
  function relicKnown(r) { const m = meta(); return r.stage < 6 || !!(m && m.book.relics && m.book.relics[r.id]); }
  function relicsShown() {
    const q = norm(S.q.trim());
    const sub = S.sub >= 1 && S.sub <= 6 ? S.sub : 1;
    let list = q ? D().relics : D().relics.filter((r) => r.stage === sub);
    if (q) list = list.filter((r) => relicKnown(r) && (norm(r.name).indexOf(q) >= 0 || norm(r.cat).indexOf(q) >= 0 || norm(r.id).indexOf(q) >= 0));
    return list;
  }
  function relicTab() {
    const m = meta();
    const topSeen = !!(m && Object.keys(m.book.relics || {}).some((id) => D().relicById[id] && D().relicById[id].stage === 6));
    if (!(S.sub >= 1 && S.sub <= 6)) S.sub = 1;
    const rail = "<div class='cx17-rh'>ระดับ Relic</div><div class='cxSub cx17-vtabs'>" + [1, 2, 3, 4, 5, 6].map((t) => "<button data-sub='" + t + "' class='cx17-vt t" + t + (t === 6 ? " myth" : "") + (S.sub === t ? " on" : "") + "'><span class='cx17-dot'>" + t + "</span><span>" + (t === 6 && !topSeen ? "ระดับ 6 ???" : "ระดับ " + t + " " + STAGE_TH[t]) + "</span></button>").join("") + "</div>" + railSearch("ชื่อ Relic");
    const list = relicsShown();
    if (!S.selR || !D().relicById[S.selR] || (!S.q.trim() && D().relicById[S.selR].stage !== S.sub)) S.selR = (list[0] || D().relics.filter((r) => r.stage === S.sub)[0]).id;
    const grid = list.length ? list.map((r) => { const k = relicKnown(r);
      return "<button class='cxItem cx17-tile relic t" + r.stage + (S.selR === r.id ? " on" : "") + (k ? "" : " lock") + "' data-relic='" + r.id + "' title='" + (k ? esc(r.name) : "ยังไม่พบ") + "'><span class='cx17-art gemart'><span class='cx17-biggem rlIcBig'>" + (k ? relicIcon(r.id) : "?") + "</span></span>" + gemHtml(r.stage, "T" + r.stage) + "<span class='cx17-nm'>" + (k ? esc(r.name) : "???") + "</span><span class='cx17-sub'>" + (k ? esc(r.cat) : "ยังไม่พบ") + "</span></button>"; }).join("") : emptyGrid;
    const r = D().relicById[S.selR];
    const detail = !relicKnown(r) ? "<div class='cx17-hero t6'><div class='cx17-heroart gemart'><span class='cx17-biggem'>?</span></div><div class='cx17-heroinfo'><h2 class='cx17-h2'>???</h2><div class='cx17-chips'>" + gemHtml(6, "T6") + "</div></div></div><div class='cx17-sec'><p>Relic ระดับ 6 ไม่ออกจากของขวัญปกติ ได้จาก +1 ระดับเหนือระดับ 5 (แผนที่สมบัติ / นักล่าสมบัติ), ยูนิตมิธิก, LV4, เหตุการณ์ หรือกล่องของขวัญสีแดงในร้าน</p></div>" :
      "<div class='cx17-hero t" + r.stage + "'><div class='cx17-heroart gemart'><span class='cx17-biggem rlIcBig'>" + relicIcon(r.id) + "</span>" + gemHtml(r.stage, "T" + r.stage) + "</div><div class='cx17-heroinfo'><h2 class='cx17-h2'>" + esc(r.name) + "</h2><div class='cx17-en'>" + r.id + "</div><div class='cx17-chips'><span class='cx17-chip tierchip'>ระดับ " + r.stage + " · " + STAGE_TH[r.stage] + "</span><span class='cx17-chip'>" + esc(r.cat) + "</span><span class='cx17-chip'>" + (r.unique ? "Unique ไม่ซ้อน" : "ซ้อนได้") + "</span></div></div></div>" +
        "<div class='cx17-sec'><div class='cx17-box eff'><b>ผลลัพธ์</b><p>" + esc(r.effect) + "</p></div><div class='cx17-box trg'><b>เมื่อไหร่</b><p>" + esc(r.trigger) + "</p></div><div class='cx17-box anti'><b>ข้อจำกัด</b><p>" + esc(r.anti) + "</p></div>" + (r.stack ? "<div class='cx17-box stk'><b>การซ้อน</b><p>" + esc(r.stack) + "</p></div>" : "") + "<p class='cx17-foot'>" + FOOT + "</p></div>";
    return { rail, grid, detail };
  }

  // ------------------------------------------------------------------ commander tab
  function cmdrTab() {
    const m = meta();
    const q = norm(S.q.trim());
    const all = RD.COMMANDERS;
    const list = q ? all.filter((c) => norm(c.th).indexOf(q) >= 0 || norm(c.en).indexOf(q) >= 0) : all;
    if (!S.selC || !all.find((x) => x.id === S.selC)) S.selC = all[0].id;
    const rail = "<div class='cx17-rh'>ผู้บัญชาการ</div><div class='cxSub cx17-vtabs'><button class='cx17-vt on' data-sub='1'><span class='cx17-dot'>★</span><span>ทั้งหมด " + all.length + " คน</span></button></div>" + railSearch("ชื่อผู้บัญชาการ");
    const grid = list.length ? list.map((c) => "<button class='cxItem cx17-tile cmd t3" + (S.selC === c.id ? " on" : "") + "' data-cmdr='" + c.id + "' title='" + esc(c.th) + "'><span class='cx17-art gemart'><span class='cx17-emoji' style='color:" + (A.archInfo(c.build) || { color: "#2B2140" }).color + "'>" + c.icon + "</span></span><span class='cx17-nm'>" + esc(c.th) + "</span></button>").join("") : emptyGrid;
    const c = all.find((x) => x.id === S.selC);
    const rec = m && m.book.commanders[c.id] ? m.book.commanders[c.id] : null;
    const detail = "<div class='cx17-hero t3'><div class='cx17-heroart gemart'><span class='cx17-emoji big'>" + c.icon + "</span></div><div class='cx17-heroinfo'><h2 class='cx17-h2'>" + esc(c.th) + "</h2><div class='cx17-en'>" + esc(c.en) + "</div></div></div>" +
      "<div class='cx17-sec'><div class='cx17-box eff'><b>ความสามารถ (ตลอดรัน)</b><p>" + esc(c.text) + "</p></div>" +
      "<p class='cx17-foot'>เริ่มรันจะสุ่มเสนอ 3 ผู้บัญชาการ เลือก 1 (เกมเมอร์โผล่น้อยกว่า) · " + (rec ? "สถิติของคุณ: " + rec.runs + " รัน · ชนะรวม " + rec.wins + " · ครบ 10 ชนะ " + rec.win10 + " ครั้ง" : "ยังไม่เคยเล่นผู้บัญชาการนี้") + "</p></div>";
    return { rail, grid, detail };
  }

  // ------------------------------------------------------------------ event tab
  function eventTab() {
    const m = meta();
    const all = RD.EVENTS.concat([RD.SECOND_CHANCE]);
    const q = norm(S.q.trim());
    if ([1, 2, 3, 9].indexOf(S.sub) < 0) S.sub = 1;
    const open = (e) => !e.gate || (m && m.runs.completed >= e.gate);
    const inSub = all.filter((e) => (S.sub === 9 ? e.id === "EV99" : e.tier === S.sub));
    const shown = q ? all.filter((e) => norm(e.th).indexOf(q) >= 0 || norm(e.en).indexOf(q) >= 0) : inSub;
    if (!S.selE || !all.find((x) => x.id === S.selE) || (!q && !inSub.find((e) => e.id === S.selE))) S.selE = (shown[0] || inSub[0]).id;
    const rail = "<div class='cx17-rh'>ช่วงเวลา</div><div class='cxSub cx17-vtabs'>" + [1, 2, 3].map((t) => "<button data-sub='" + t + "' class='cx17-vt t" + t + (S.sub === t ? " on" : "") + "'><span class='cx17-dot'>" + t + "</span><span>ก่อนรอบ " + (t * 3) + " (T" + t + ")</span></button>").join("") + "<button data-sub='9' class='cx17-vt t6" + (S.sub === 9 ? " on" : "") + "'><span class='cx17-dot'>★</span><span>พิเศษ</span></button></div>" + railSearch("ชื่ออีเวนต์");
    const grid = shown.length ? shown.map((e) => "<button class='cxItem cx17-tile ev t" + (e.tier || 6) + (S.selE === e.id ? " on" : "") + (open(e) ? "" : " lock") + "' data-event='" + e.id + "' title='" + esc(e.th) + "'><span class='cx17-art gemart'><span class='cx17-emoji'>" + (open(e) ? "✦" : "🔒") + "</span></span><span class='cx17-nm'>" + esc(e.th) + "</span></button>").join("") : emptyGrid;
    const e = all.find((x) => x.id === S.selE);
    const kind = { power: "พลังทันที", engine: "เครื่องยนต์ระยะยาว", gold: "ทอง" };
    const detail = "<div class='cx17-hero t" + (e.tier || 6) + "'><div class='cx17-heroart gemart'><span class='cx17-emoji big'>" + (open(e) ? "✦" : "🔒") + "</span></div><div class='cx17-heroinfo'><h2 class='cx17-h2'>" + esc(e.th) + "</h2><div class='cx17-en'>" + esc(e.en) + "</div></div></div>" +
      "<div class='cx17-sec'><p>" + esc(e.intro) + "</p>" +
      (e.id === "EV99" ? "<p class='cx17-foot'>เกิดขึ้นครั้งเดียวต่อรัน เมื่อชีวิตหมดครั้งแรก: คุณกลับมาที่ 1 ชีวิต</p>" : "<p class='cx17-foot'>เกิดก่อนรอบที่ " + (e.tier * 3) + " (เหตุการณ์ระดับ " + e.tier + ") · สุ่ม 1 เหตุการณ์ต่อช่องตอนเริ่มรัน" + (e.gate ? " · ต้องเล่นจบ " + e.gate + " รัน" + (open(e) ? " (ปลดล็อกแล้ว)" : " (ยังล็อก)") : "") + "</p>") +
      "<div class='cx17-choices'>" + e.choices.map((c, i) => "<div class='cx17-choice k-" + c.k + "'><span class='cx17-cn'>" + (i + 1) + "</span><div><em>" + kind[c.k] + "</em><b>" + esc(c.th) + "</b><span>" + esc(c.desc) + "</span></div></div>").join("") + "</div></div>";
    return { rail, grid, detail };
  }

  // ------------------------------------------------------------------ help tab (chapter nav + numbered step cards)
  const HELP = [
    { ic: "🎯", t: "เป้าหมายและรอบการเล่น", steps: [
      "ซื้อยูนิต รวมตัวซ้ำเพื่อเพิ่มเลเวล แล้วสู้อัตโนมัติ",
      "ชนะ 10 ครั้งก่อนชีวิตหมด (เริ่ม 10 ชีวิต)",
      "แพ้เสียชีวิต 1 / 2 / 3 ตามรอบ",
      "ก่อนรอบ 3, 6, 9 มีเหตุการณ์ให้เลือก 1 จาก 3",
      "ชีวิตหมดครั้งแรก ได้ โอกาสที่สอง"] },
    { ic: "🛒", t: "ร้านค้าและแรงก์", steps: [
      "แรงก์ร้าน = รอบ + โบนัส ยิ่งสูงยิ่งเจอยูนิตระดับสูง",
      "ระดับ 3 เริ่มแรงก์ 4 · ระดับ 4 แรงก์ 6 · ระดับ 5 แรงก์ 9 · ระดับ 6 แรงก์ 10",
      "ยูนิตที่คุณมี LV3 แล้วจะไม่ออกร้านอีก",
      "<b>มิธิก</b>ไม่อยู่ในร้าน ได้จากเกมเมอร์ ธูปมิธิก ตั๋วแดง และเหตุการณ์เท่านั้น"] },
    { ic: "🎁", t: "Relic และของขวัญ", steps: [
      "Relic มี 6 ระดับ ชื่อเดียวกับระดับยูนิต: 1 ทั่วไป · 2 หายาก · 3 เอพิก · 4 ตำนาน · 5 มหัศจรรย์ · 6 สูงสุด",
      "ยูนิตเลเวลอัป (LV2 หรือ LV3) ได้<b>ของขวัญ</b>: เลือก Relic 1 จาก 3",
      "ระดับ Relic = ระดับยูนิต (ยูนิตระดับ 6 ให้ระดับ 5 · มิธิกให้ระดับ 6 · LV4 = +1)",
      "<b>แผนที่สมบัติ</b> (ใช้ครั้งเดียว) หรือผู้บัญชาการ<b>นักล่าสมบัติ</b> ทำให้ของขวัญสูงขึ้น 1 ระดับ (ไม่ซ้อนกัน)",
      "<b>กล่องของขวัญ</b>ในร้าน ได้ Relic สุ่ม 1 ชิ้นทันที:",
      "ม่วง ระดับ 4 = 9 ทอง (แรงก์ 4+) · ทอง ระดับ 5 = 11 ทอง (แรงก์ 7+) · แดง ระดับ 6 = 15 ทอง (แรงก์ 10+)"] },
    { ic: "⚡", t: "ความเร็ว CD ท่า", steps: [
      "<b>CD ท่าเร็ว +X%</b> ทุกแหล่งบวกรวมกัน",
      "CD จริง = CD ฐาน ÷ (1 + X) ปัดเป็น 0.1 วิ ต่ำสุด 0.1 วิ",
      "+100% = CD ครึ่งเดียว · +200% = หนึ่งในสาม",
      "<b>ชาร์จท่า</b> เติมแถบท่าของเป้าหมายทันที เป็น <b>% ของ CD เต็มของเป้าหมาย</b>",
      "เต็มแล้วร่ายเลย · ตัวเดียวกันร่ายห่างกันอย่างน้อย 0.1 วิ",
      "DG-703 กับความสามารถสายของ DG-506 ให้ชาร์จเป็นวินาที",
      "<b>ยูนิตที่ให้ชาร์จจะไม่รับชาร์จจากใคร</b> (DG-104 / 207 / 506 / 510 / 703)",
      "ไม่มีเพดานพลังใดๆ · ลดดาเมจหลายแหล่งคูณกัน (ไม่ถึง 100%)"] },
    { ic: "📖", t: "คำศัพท์ในการ์ดยูนิต", steps: [
      "<b>ถาวร</b> = เก็บไว้ตลอดรันนี้ (ขายยูนิตแล้วโบนัสหายไปกับตัว)",
      "<b>ไฟต์นี้</b> = ใช้เฉพาะรอบที่กำลังสู้",
      "<b>น็อก</b> = ยูนิตถูกกำจัด แล้ว<b>เกิดใหม่</b>ตามเวลา CD เกิด (ตายบ่อยยิ่งช้า)",
      "<b>ชีวิตแรก</b> = ช่วงก่อนถูกน็อกครั้งแรกของไฟต์ ยูนิตกลุ่มนี้เกิดใหม่แล้วอ่อนลงทุกครั้ง (รีเซ็ตไฟต์ถัดไป)",
      "<b>เกิดใหม่แล้วแรงขึ้น</b> = ยูนิตกลุ่มนี้ได้โบนัสเพิ่มทุกครั้งที่เกิดใหม่ในไฟต์",
      "<b>ตัวตรงข้าม</b> = ศัตรูเลนเดียวกันและช่องเดียวกัน ถ้าไม่มีจะเป็นศัตรูใกล้สุดในเลน",
      "<b>เลเวลไม่จำกัด</b> = บิตการ์ด ทรอย่า มัลวีน่า ขึ้น LV5, LV6 ... ได้เรื่อยๆ (HP และ POW x2.05 ต่อเลเวล ท่าแรงขึ้น 2 เท่าต่อเลเวลหลัง LV3)",
      "<b>ค้อนทุบฐาน</b> = สเลดเจียเดินช้าที่สุดในเกม ไม่สนใจยูนิตทุกตัว ทุบฐานศัตรูด้วยค้อนเท่านั้น ศัตรูยิงใส่เธอได้",
      "<b>เป้าหมาย</b> = ยูนิตตีเป้าที่ใกล้ที่สุด ระหว่างฐานศัตรูกับศัตรูแนวหน้า (ยกเว้นสเลดเจียที่ตีแต่ฐาน)",
      "<b>ยูนิตพิษ</b> = ยิงฐานศัตรูได้ดาเมจปกติเหมือนยูนิตอื่น แต่<b>สถานะพิษไม่ติดฐาน</b> (พิษติดแต่ยูนิต)"] },
    { ic: "✨", t: "ไฮไลต์ยูนิตที่เข้ากัน", steps: [
      "ชี้ยูนิตบนกระดานหรือในร้าน ยูนิตที่ทำงานร่วมกันจะมีกรอบสีเขียวหรือฟ้า",
      "อ่านความสามารถในการ์ดเพื่อหาทีมที่เข้ากัน"] },
  ];
  function helpTab() {
    if (!(S.chap >= 0 && S.chap < HELP.length)) S.chap = 0;
    const ch = HELP[S.chap];
    const rail = "<div class='cx17-rh'>หัวข้อ</div><div class='cx17-nav'>" + HELP.map((c, i) => "<button data-chap='" + i + "' class='cx17-navb" + (i === S.chap ? " on" : "") + "'><span class='cx17-navi'>" + c.ic + "</span><span class='cx17-navt'>" + c.t + "</span><span class='cx17-navn'>" + c.steps.length + "</span></button>").join("") + "</div>";
    const detail = "<div class='cx17-chap'><span class='cx17-chapi'>" + ch.ic + "</span><div><div class='cx17-chapk'>บทที่ " + (S.chap + 1) + " / " + HELP.length + "</div><h2 class='cx17-h2'>" + ch.t + "</h2></div></div>" +
      "<ol class='cx17-steps'>" + ch.steps.map((s, i) => "<li class='cx17-step'><span class='cx17-num'>" + (i + 1) + "</span><div class='cx17-stxt'>" + s + "</div></li>").join("") + "</ol>" +
      "<div class='cx17-pager'>" + (S.chap > 0 ? "<button data-chap='" + (S.chap - 1) + "'>◀ " + HELP[S.chap - 1].t + "</button>" : "<span></span>") + (S.chap < HELP.length - 1 ? "<button class='primary' data-chap='" + (S.chap + 1) + "'>" + HELP[S.chap + 1].t + " ▶</button>" : "<span></span>") + "</div>";
    return { rail, grid: "", detail };
  }

  // ------------------------------------------------------------------ shell
  function build() {
    if (S.tab === "unit") return unitTab();
    if (S.tab === "relic") return relicTab();
    if (S.tab === "cmdr") return cmdrTab();
    if (S.tab === "event") return eventTab();
    return helpTab();
  }
  function render(keep) {
    if (!root) return;
    const part = build();
    const g0 = root.querySelector(".cx17-grid"), d0 = root.querySelector(".cxDetail");
    const gs = g0 ? g0.scrollTop : 0, ds = d0 ? d0.scrollTop : 0;
    const help = S.tab === "help";
    const tabs = TABS.map((t) => "<button data-tab='" + t[0] + "' class='cx17-tab" + (S.tab === t[0] ? " on" : "") + "'>" + t[1] + "</button>").join("");
    root.innerHTML = "<div class='cxPanel cx17-panel'><div class='cx17-head'><h1 class='cx17-title'>โคเด็กซ์</h1><div class='cxTabs cx17-tabs'>" + tabs + "</div><button class='cxClose cx17-close' data-act='close' aria-label='ปิด'>✕</button></div>" +
      "<div class='cx17-body" + (help ? " help" : "") + "'><aside class='cx17-rail'>" + part.rail + "</aside>" + (help ? "" : "<section class='cx17-gridwrap'><div class='cx17-count'></div><div class='cx17-grid'>" + part.grid + "</div></section>") + "<article class='cxDetail cx17-detail'>" + part.detail + "</article></div></div>";
    countGrid();
    const g = root.querySelector(".cx17-grid"), d = root.querySelector(".cxDetail");
    if (g) g.scrollTop = gs;
    if (d && keep) d.scrollTop = ds;
    const sel = root.querySelector(".cxItem.on");
    if (sel && sel.scrollIntoView && !S.noScroll && !keep) sel.scrollIntoView({ block: "nearest" });
  }
  function countGrid() { const c = root.querySelector(".cx17-count"), g = root.querySelector(".cx17-grid"); if (c && g) { const n = g.querySelectorAll(".cxItem").length; c.textContent = (S.q.trim() ? "ผลค้นหา " : "แสดง ") + n + " รายการ"; } }
  let qTimer = 0;
  function onInput(ev) {
    const t = ev.target;
    if (!t || !t.dataset || !t.dataset.q) return;
    S.q = t.value;
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { // grid only: keep the input focused
      const part = build(), g = root.querySelector(".cx17-grid");
      if (g) { g.innerHTML = part.grid; g.scrollTop = 0; countGrid(); }
    }, 90);
  }
  function onClick(ev) {
    const b = ev.target.closest && ev.target.closest("button");
    if (!b) return;
    if (b.dataset.tab) { S.tab = b.dataset.tab; S.sub = 1; S.q = ""; S.cmpMode = false; render(); return; }
    if (b.dataset.sub) { S.sub = +b.dataset.sub; S.q = ""; S.cmpMode = false; render(); return; }
    if (b.dataset.act === "close") { Codex.close(); return; }
    if (b.dataset.act === "compare") { S.cmpMode = !S.cmpMode; S.compare = S.cmpMode ? S.sel : null; render(true); return; }
    if (b.dataset.lv) { S.lv = +b.dataset.lv; render(true); return; }
    if (b.dataset.chap) { S.chap = +b.dataset.chap; render(); return; }
    if (b.dataset.type) {
      if (b.dataset.type === "all") S.types = {}; else S.types[b.dataset.type] = !S.types[b.dataset.type];
      const sel = S.sel; render(); if (sel) S.sel = sel; return;
    }
    if (b.dataset.unit) {
      const id = b.dataset.unit;
      if (S.tab !== "unit") { S.tab = "unit"; S.sub = D().byId[id].tier; S.sel = id; S.cmpMode = false; S.q = ""; }
      else if (S.cmpMode && b.classList.contains("cxItem")) { if (id !== S.sel) S.compare = id; render(true); return; }
      else { S.sel = id; if (D().byId[id].tier !== S.sub && !S.q.trim()) S.sub = D().byId[id].tier; }
      render(); return;
    }
    if (b.dataset.relic) { S.selR = b.dataset.relic; render(); return; }
    if (b.dataset.cmdr) { S.selC = b.dataset.cmdr; render(); return; }
    if (b.dataset.event) { S.selE = b.dataset.event; render(); return; }
  }
  Codex.open = function (opt) {
    opt = opt || {};
    if (!root) {
      root = document.getElementById("codex");
      root.addEventListener("click", onClick);
      root.addEventListener("input", onInput);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && root.classList.contains("show")) Codex.close(); });
    }
    ctx = opt.ctx || ctx || {};
    if (opt.tab) { if (opt.tab !== S.tab) S.q = ""; S.tab = opt.tab; }
    if (opt.unit) { S.tab = "unit"; S.sel = opt.unit; S.sub = D().byId[opt.unit].tier; S.cmpMode = false; S.q = ""; }
    if (opt.sub) S.sub = opt.sub;
    if (opt.relic) { S.tab = "relic"; S.selR = opt.relic; S.sub = D().relicById[opt.relic].stage; S.q = ""; }
    if (opt.unit || opt.relic) S.types = {};
    scale = null;
    root.classList.add("show");
    render();
  };
  Codex.close = function () { if (root) root.classList.remove("show"); if (ctx && ctx.onClose) ctx.onClose(); };
  Codex.isOpen = () => !!(root && root.classList.contains("show"));
  Codex.state = S;
  Codex.setContext = (c) => { ctx = c; };
  global.DigiCodex = Codex;
})(typeof window !== "undefined" ? window : globalThis);
