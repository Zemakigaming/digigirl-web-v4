/* Digigirl v14 codex page (DOM). Layout follows the approved reference: top tabs, tier sub-tabs, scrollable list with icons, big portrait + short skill text,
   grouped coloured stat bars (หลัก / รอง / พิเศษ) with exact numbers and a thumbs-up on standout stats, a compare button and a scale footnote. */
(function (global) {
  const E = global.DigiEco, A = global.DigiArch, RD = global.DigiRunData, AD = global.DigiArchData, Meta = global.DigiMeta;
  const Codex = {};
  let root = null, ctx = null;
  const S = { tab: "unit", sub: 1, sel: null, compare: null, cmpMode: false };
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
    { g: "พิเศษ", k: "lv4", th: "★ POW เมื่อ LV4 (x6.0 · อีเวนต์/Relic)", f: (d) => d.pow * 6.0, c: "#c9a227", fmt: (v) => Math.round(v) },
  ];
  let scale = null;
  function getScale() {
    if (scale) return scale;
    scale = {};
    const base = D().units.filter((u) => u.tier <= 6);
    STATS.forEach((s) => { const vals = base.map(s.f).sort((a, b) => a - b); scale[s.k] = { max: vals[vals.length - 1], min: vals[0], p85: vals[Math.floor(vals.length * 0.85)], p15: vals[Math.floor(vals.length * 0.15)] }; });
    return scale;
  }
  function statRow(def, s, other) {
    const sc = getScale()[s.k];
    const v = s.f(def);
    let frac = Math.max(0.03, Math.min(1, v / sc.max));
    if (s.low) frac = Math.max(0.03, Math.min(1, 1 - (v - sc.min) / (sc.max - sc.min + 1e-9) * 0.95));
    const good = !s.neutral && (s.low ? v <= sc.p15 : v >= sc.p85);
    const col = s.neutral ? "#6f8fa6" : frac >= 0.66 ? "#4ea36a" : frac >= 0.36 ? "#e6b43c" : "#d9645a";
    let cmp = "";
    if (other) { const ov = s.f(other); const d = v - ov; cmp = "<span class='cxDelta " + (d === 0 ? "" : ((s.low ? d < 0 : d > 0) ? "up" : "dn")) + "'>" + (d === 0 ? "=" : (d > 0 ? "+" : "") + s.fmt(Math.abs(d) * (d < 0 ? -1 : 1))) + "</span>"; }
    return "<div class='cxRow'><span class='cxLab'>" + s.th + "</span><span class='cxBar'><i style='width:" + Math.round(frac * 100) + "%;background:" + col + "'></i></span><b class='cxVal'>" + s.fmt(v) + "</b><span class='cxGood'>" + (good ? "👍" : "") + "</span>" + cmp + "</div>";
  }
  function statBlock(def, other) {
    let html = "";
    ["หลัก", "รอง", "พิเศษ"].forEach((g) => {
      html += "<div class='cxGroup'><h4>" + (g === "หลัก" ? "หลัก" : g === "รอง" ? "รอง" : "พิเศษ") + "</h4>" + STATS.filter((s) => s.g === g).map((s) => statRow(def, s, other)).join("") + "</div>";
    });
    return html;
  }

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
  function archPill(def) {
    const a = A.archInfo(def.arch);
    if (!a) return "";
    return "<span class='axPill' style='--ac:" + a.color + "'>" + a.icon + " " + a.th + " · " + (AD.ROLES[def.arch_role] || { th: "" }).th + "</span>";
  }
  function unitRelatives(def) {
    const same = D().units.filter((u) => u.arch === def.arch && u.id !== def.id && def.arch !== "myth");
    const feeds = same.filter((u) => A.relation(def.id, u.id) === "feeds"), fed = same.filter((u) => A.relation(def.id, u.id) === "fedBy");
    const chip = (u) => "<button class='cxChip' data-unit='" + u.id + "'>" + esc(u.th) + " <em>T" + u.tier + "</em></button>";
    return (fed.length ? "<div class='cxRel'><span>รับจาก</span>" + fed.map(chip).join("") + "</div>" : "") + (feeds.length ? "<div class='cxRel'><span>ป้อนให้</span>" + feeds.map(chip).join("") + "</div>" : "");
  }
  function unitDetail(def) {
    if (!unitDiscovered(def)) {
      return "<div class='cxHead'><h2>???</h2></div><div class='cxBody'><div class='cxPortrait q'><span>?</span></div><div class='cxText'><p><b>ยังไม่เคยพบ</b> ยูนิตมิธิกไม่ขายในร้านปกติ</p><p>วิธีได้: ผู้บัญชาการ <b>เกมเมอร์</b> (ต้นรอบ 8) · Relic <b>ธูปมิธิก</b> · <b>ตั๋วแดง</b> · เหตุการณ์ ไข่มิธิก / ห้องทดลองกลับชาติ</p></div></div>";
    }
    const lvTxt = (lv) => A.abilityText(def.id, lv);
    const m = meta(); const stk = m ? Meta.stickersOf(m, def.id) : { won: false, medal10: false, lv3: false };
    const cmpDef = S.cmpMode && S.compare && S.compare !== def.id ? D().byId[S.compare] : null;
    const tl = def.tier === 7 ? "มิธิก" : "ระดับ " + def.tier;
    let html = "<div class='cxHead'><h2>" + esc(def.th) + " <small>" + esc(def.en) + "</small></h2><div class='cxBtns'><button class='cxBtn" + (S.cmpMode ? " on" : "") + "' data-act='compare'>" + (S.cmpMode ? "เลิกเทียบ" : "เทียบยูนิต") + "</button></div></div>";
    html += "<div class='cxBody'><div class='cxLeft'><div class='cxPortrait t" + def.tier + " ty-" + def.type_key + "'><img src='" + imgOf(def.id) + "' alt=''><span class='cxTier'>" + tl + "</span></div>" +
      "<div class='cxStk' title='สติกเกอร์สะสม (ไม่มีผลต่อพลัง)'><span class='" + (stk.won ? "on" : "") + "'>🥉 ชนะด้วย</span><span class='" + (stk.medal10 ? "on" : "") + "'>🏅 10 ชนะ</span><span class='" + (stk.lv3 ? "on" : "") + "'>⭐ LV3 10 ชนะ</span></div></div>";
    html += "<div class='cxMid'><div class='cxText'><p class='cxSkill'><b>" + esc(def.special_th || "ท่า") + "</b> · " + esc(def.skill_short) + "</p>" + skillLvBlock(def) +
      "<p class='cxAb'><b>ความสามารถสาย</b> " + archPill(def) + "<br>" + esc(lvTxt(1)) + "</p><p class='cxAb2'><i>LV3</i> " + esc(lvTxt(3)) + "</p><p class='cxAb4'><i>★ LV4</i> " + esc(lvTxt(4)) + " <em>(HP/POW x1.42 เทียบ LV3 · ท่าชาร์จเร็ว +20% · ได้จากอีเวนต์ / Relic เท่านั้น ไม่ได้จากการรวมยูนิต)</em></p>" +
      "<div class='cxTags'><span class='cxTag ty-" + def.type_key + "'>" + def.type + "</span>" + (def.combo_tag ? "<span class='cxTag'>คอมโบ " + def.combo_tag + " · " + def.combo_role + "</span>" : "") + "<span class='cxTag'>" + (def.row_key === "front" ? "แนะนำแนวหน้า" : "แนะนำหลังฐาน") + "</span><span class='cxTag'>" + tl + " · " + def.cost + " ทอง</span></div>" +
      unitRelatives(def) + "</div></div>";
    html += "<div class='cxRight'>" + (cmpDef ? "<div class='cxCmpHead'><b>" + esc(def.th) + "</b> เทียบกับ <b>" + esc(cmpDef.th) + "</b> <em>(+ = ดีกว่า)</em></div>" : "") + statBlock(def, cmpDef) +
      "<p class='cxFoot'>ทุกแถบใช้สเกลเดียวกันกับยูนิตทั้ง " + D().units.length + " ตัว (เต็ม = ค่าสูงสุดของเกม) · 👍 = อยู่ใน 15% สูงสุด (CD: ต่ำสุด 15%) · แถบเขียว/เหลือง/แดง = สูง/กลาง/ต่ำ · ค่าเป็น LV1 ไม่รวมโบนัส Relic · HP/POW: LV2 x2.2 (แรงกว่า LV1 สองตัว) · LV3 x4.8 · LV4 x6.0</p></div></div>";
    return html;
  }
  // v16 skill x2: every per-level skill number of the unit (units.json skill_lv), LV1 / LV2 / LV3, generated - never hand-typed.
  function skillLvBlock(def) {
    const rows = global.DigiCombat.skillLvRows(def);
    if (!rows.length) return "";
    return "<div class='cxSkLv'><div class='cxSkLvH'>ตัวเลขท่า LV1 / LV2 / LV3</div>" + rows.map((r) =>
      "<div class='cxSkLvR" + (r.pas ? " pas" : "") + "'" + (r.why ? " title='" + esc(r.why) + "'" : "") + "><span>" + esc(r.th) + (r.pas ? " <em>(ไม่ใช่ท่า)</em>" : "") + "</span><b>" + esc(r.txt) + "</b></div>").join("") + "</div>";
  }
  function unitTab() {
    const showMyth = S.sub === 7;
    const tabs = [1, 2, 3, 4, 5, 6].map((t) => "<button data-sub='" + t + "' class='" + (S.sub === t ? "on" : "") + "'>ระดับ " + t + "</button>").join("") +
      "<button data-sub='7' class='myth" + (S.sub === 7 ? " on" : "") + "'>" + (mythicKnown() ? "มิธิก" : "???") + "</button>";
    const list = unitList(S.sub);
    if (!S.sel || D().byId[S.sel].tier !== S.sub) S.sel = list[0].id;
    const listHtml = list.map((u) => {
      const disc = unitDiscovered(u);
      return "<button class='cxItem" + (S.sel === u.id ? " on" : "") + (disc ? "" : " lock") + "' data-unit='" + u.id + "'><span class='cxIcon' style='background-image:url(" + (disc ? imgOf(u.id) : "") + ")'>" + (disc ? "" : "?") + "</span><span class='cxNm'>" + (disc ? esc(u.th) : "???") + "<em>" + (disc ? (A.archInfo(u.arch) ? A.archInfo(u.arch).th : "") + " · " + (AD.ROLES[u.arch_role] || { th: "" }).th : "ยังไม่พบ") + "</em></span></button>";
    }).join("");
    return { sub: tabs, list: listHtml, detail: unitDetail(D().byId[S.sel]) };
  }

  // ------------------------------------------------------------------ relic tab
  const STAGE_TH = { 1: "ทั่วไป", 2: "หายาก", 3: "เอพิก", 4: "ตำนาน", 5: "มหัศจรรย์", 6: "สูงสุด" }; // v16: = unit shop tier names (economy.js RELIC_TIER_TH)
  // v16 footer: numbers come from code (economy.js relicStageFor, run.js giftStage / openGift, run.js GIFT_BOX) - text_check.js verifies them.
  const FOOT = "ของขวัญเลเวลอัป = Relic ระดับเดียวกับยูนิตที่รวม (LV2 และ LV3 เท่ากัน · ยูนิตระดับ 6 ให้ระดับ 5 · มิธิกให้ระดับ 6 · LV4 = +1) · แผนที่สมบัติ / นักล่าสมบัติ +1 ระดับ (ไม่ซ้อน) · กล่องของขวัญในร้าน: ม่วง ระดับ 4 · ทอง ระดับ 5 · แดง ระดับ 6 · ดาบ: ไม้ +5% (1) → ฮีโร่ +16% (3) → อัศวินสุริยะ +40% (4) → เดอรันดาล +95% (5) → เอกซ์คาลิเบอร์ +200% (6)";
  function relicTab() {
    const m = meta();
    const stages = [1, 2, 3, 4, 5, 6];
    const topSeen = !!(m && Object.keys(m.book.relics || {}).some((id) => D().relicById[id] && D().relicById[id].stage === 6));
    const tabs = stages.map((t) => "<button data-sub='" + t + "' class='rt" + t + (t === 6 ? " myth" : "") + (S.sub === t ? " on" : "") + "'>" + (t === 6 && !topSeen ? "ระดับ 6 ???" : "ระดับ " + t + " " + STAGE_TH[t]) + "</button>").join("");
    const sub = stages.indexOf(S.sub) >= 0 ? S.sub : 1;
    const list = D().relics.filter((r) => r.stage === sub);
    if (!S.selR || D().relicById[S.selR].stage !== sub) S.selR = list[0].id;
    const known = (r) => r.stage < 6 || !!(m && m.book.relics && m.book.relics[r.id]);
    const listHtml = list.map((r) => "<button class='cxItem relic s" + r.stage + (S.selR === r.id ? " on" : "") + "' data-relic='" + r.id + "'><span class='cxIcon rl'>" + (known(r) ? "◈" : "?") + "</span><span class='cxNm'>" + (known(r) ? esc(r.name) : "???") + "<em>" + (known(r) ? esc(r.cat) : "ยังไม่พบ") + "</em></span></button>").join("");
    const r = D().relicById[S.selR];
    const detail = !known(r) ? "<div class='cxHead'><h2>???</h2></div><div class='cxBody one'><div class='cxText'><p>Relic ระดับ 6 ไม่ออกจากของขวัญปกติ ได้จาก +1 ระดับเหนือระดับ 5 (แผนที่สมบัติ / นักล่าสมบัติ), ยูนิตมิธิก, LV4, เหตุการณ์ หรือกล่องของขวัญสีแดงในร้าน</p></div></div>" :
      "<div class='cxHead'><h2>" + esc(r.name) + " <small>" + r.id + "</small></h2></div><div class='cxBody one'><div class='cxText'><p><span class='axPill rs" + r.stage + "'>ระดับ " + r.stage + " · " + STAGE_TH[r.stage] + "</span> <span class='cxTag'>" + esc(r.cat) + "</span> <span class='cxTag'>" + (r.unique ? "Unique ไม่ซ้อน" : "ซ้อนได้") + "</span></p>" +
        "<p class='cxSkill'><b>ผลลัพธ์</b> " + esc(r.effect) + "</p><p><b>เมื่อไหร่</b> " + esc(r.trigger) + "</p><p><b>บทบาท</b> " + esc(r.role) + "</p><p><b>ข้อจำกัด / ตัวต้านทาน</b> " + esc(r.anti) + "</p>" +
        "<p class='cxFoot'>" + FOOT + "</p></div></div>";
    return { sub: tabs, list: listHtml, detail };
  }

  // ------------------------------------------------------------------ commander tab
  function cmdrTab() {
    const m = meta();
    const list = RD.COMMANDERS;
    if (!S.selC) S.selC = list[0].id;
    const listHtml = list.map((c) => "<button class='cxItem cmd" + (S.selC === c.id ? " on" : "") + "' data-cmdr='" + c.id + "'><span class='cxIcon rl' style='color:" + (A.archInfo(c.build) || { color: "#fff" }).color + "'>" + c.icon + "</span><span class='cxNm'>" + esc(c.th) + "<em>" + esc(c.en) + " · " + esc((A.archInfo(c.build) || { th: "" }).th) + "</em></span></button>").join("");
    const c = list.find((x) => x.id === S.selC);
    const a = A.archInfo(c.build);
    const rec = m && m.book.commanders[c.id] ? m.book.commanders[c.id] : null;
    const units = D().units.filter((u) => u.arch === c.build && c.build !== "myth").map((u) => "<button class='cxChip' data-unit='" + u.id + "'>" + esc(u.th) + " <em>" + (AD.ROLES[u.arch_role] || { th: "" }).th + "</em></button>").join("");
    const detail = "<div class='cxHead'><h2>" + esc(c.th) + " <small>" + esc(c.en) + "</small></h2></div><div class='cxBody one'><div class='cxText'><p>" + (a ? "<span class='axPill' style='--ac:" + a.color + "'>" + a.icon + " ผลักดัน: " + a.th + "</span>" : "") + "</p><p class='cxSkill'><b>ความสามารถ (ตลอดรัน)</b><br>" + esc(c.text) + "</p>" +
      "<p><b>เล่นอย่างไร</b> " + (a ? esc(a.plan) : "") + "</p>" + (units ? "<div class='cxRel'><span>ยูนิตที่เข้ากับสายนี้</span>" + units + "</div>" : "") +
      "<p class='cxFoot'>เริ่มรันจะสุ่มเสนอ 3 ผู้บัญชาการ เลือก 1 (เกมเมอร์โผล่น้อยกว่า) · " + (rec ? "สถิติของคุณ: " + rec.runs + " รัน · ชนะรวม " + rec.wins + " · ครบ 10 ชนะ " + rec.win10 + " ครั้ง" : "ยังไม่เคยเล่นผู้บัญชาการนี้") + "</p></div></div>";
    return { sub: "<button class='on' data-sub='1'>ทั้งหมด " + list.length + " คน</button>", list: listHtml, detail };
  }

  // ------------------------------------------------------------------ event tab
  function eventTab() {
    const m = meta();
    const list = RD.EVENTS.concat([RD.SECOND_CHANCE]);
    if (!S.selE) S.selE = list[0].id;
    const tabsT = [1, 2, 3].map((t) => "<button data-sub='" + t + "' class='" + (S.sub === t ? "on" : "") + "'>ก่อนรอบ " + (t * 3) + " (T" + t + ")</button>").join("") + "<button data-sub='9' class='" + (S.sub === 9 ? "on" : "") + "'>พิเศษ</button>";
    const sub = [1, 2, 3, 9].indexOf(S.sub) >= 0 ? S.sub : 1;
    const shown = list.filter((e) => (sub === 9 ? e.id === "EV99" : e.tier === sub));
    if (!shown.find((e) => e.id === S.selE)) S.selE = shown[0].id;
    const open = (e) => !e.gate || (m && m.runs.completed >= e.gate);
    const listHtml = shown.map((e) => "<button class='cxItem ev" + (S.selE === e.id ? " on" : "") + (open(e) ? "" : " lock") + "' data-event='" + e.id + "'><span class='cxIcon rl'>" + (open(e) ? "✦" : "🔒") + "</span><span class='cxNm'>" + esc(e.th) + "<em>" + esc(e.en) + (e.gate ? " · ปลดล็อกเมื่อเล่นจบ " + e.gate + " รัน" : "") + "</em></span></button>").join("");
    const e = list.find((x) => x.id === S.selE);
    const detail = "<div class='cxHead'><h2>" + esc(e.th) + " <small>" + esc(e.en) + "</small></h2></div><div class='cxBody one'><div class='cxText'><p>" + esc(e.intro) + "</p>" +
      (e.id === "EV99" ? "<p class='cxFoot'>เกิดขึ้นครั้งเดียวต่อรัน เมื่อชีวิตหมดครั้งแรก: คุณกลับมาที่ 1 ชีวิต</p>" : "<p class='cxFoot'>เกิดก่อนรอบที่ " + (e.tier * 3) + " (เหตุการณ์ระดับ " + e.tier + ") · สุ่ม 1 เหตุการณ์ต่อช่องตอนเริ่มรัน" + (e.gate ? " · ต้องเล่นจบ " + e.gate + " รัน" + (open(e) ? " (ปลดล็อกแล้ว)" : " (ยังล็อก)") : "") + "</p>") +
      "<div class='cxChoices'>" + e.choices.map((c) => "<div class='cxChoice k-" + c.k + "'><em>" + ({ power: "พลังทันที", engine: "เครื่องยนต์ระยะยาว", gold: "ทอง" })[c.k] + "</em><b>" + esc(c.th) + "</b><span>" + esc(c.desc) + "</span></div>").join("") + "</div></div></div>";
    return { sub: tabsT, list: listHtml, detail };
  }

  // ------------------------------------------------------------------ help tab
  function helpTab() {
    const arch = AD.ARCHS.filter((a) => a.id !== "myth").map((a) => {
      const us = D().units.filter((u) => u.arch === a.id);
      const row = (r) => us.filter((u) => u.arch_role === r).map((u) => "<button class='cxChip' data-unit='" + u.id + "'>" + esc(u.th) + " <em>T" + u.tier + "</em></button>").join("");
      return "<div class='cxArch' style='--ac:" + a.color + "'><h4>" + a.icon + " " + a.th + "</h4><p>" + esc(a.plan) + "<br><em>ทรัพยากร: " + esc(a.res) + " · ตัวต้านทาน: " + esc(a.counter) + "</em></p>" +
        "<div class='cxRel'><span>เปิดสาย</span>" + row("E") + "</div><div class='cxRel'><span>ป้อน</span>" + row("F") + "</div><div class='cxRel'><span>เก็บผล</span>" + row("P") + "</div></div>";
    }).join("");
    const html = "<div class='cxHelp'><h3>เป้าหมายและรอบการเล่น</h3><p>ซื้อยูนิต รวมตัวซ้ำเพื่อเพิ่มเลเวล แล้วสู้อัตโนมัติ ชนะ 10 ครั้งก่อนชีวิตหมด (เริ่ม 10 ชีวิต แพ้เสีย 1/2/3 ตามรอบ) · ก่อนรอบ 3, 6, 9 มีเหตุการณ์ให้เลือก 1 จาก 3 · ชีวิตหมดครั้งแรกได้ โอกาสที่สอง</p>" +
      "<h3>ร้านค้าและแรงก์</h3><p>แรงก์ร้าน = รอบ + โบนัส ยิ่งแรงก์สูง ยิ่งเจอยูนิตระดับสูง (ระดับ 3 เริ่มแรงก์ 4 · ระดับ 4 แรงก์ 6 · ระดับ 5 แรงก์ 9 · ระดับ 6 แรงก์ 10) · ยูนิตที่คุณมี LV3 แล้วจะไม่ออกร้านอีก · <b>มิธิก</b>ไม่อยู่ในตารางร้าน ได้จากผู้บัญชาการเกมเมอร์ ธูปมิธิก ตั๋วแดง และเหตุการณ์เท่านั้น</p>" +
      "<h3>Relic และของขวัญ</h3><p>Relic มี 6 ระดับ ชื่อเดียวกับระดับยูนิต: 1 ทั่วไป · 2 หายาก · 3 เอพิก · 4 ตำนาน · 5 มหัศจรรย์ · 6 สูงสุด · ยูนิตเลเวลอัป (LV2 หรือ LV3) ได้<b>ของขวัญ</b>: เลือก Relic 1 จาก 3 ทุกตัวเลือกระดับเท่ากับระดับยูนิต (ยูนิตระดับ 6 ให้ระดับ 5 · มิธิกให้ระดับ 6 · LV4 = +1) · <b>แผนที่สมบัติ</b> (ใช้ครั้งเดียว) หรือผู้บัญชาการ<b>นักล่าสมบัติ</b> ทำให้ของขวัญสูงขึ้น 1 ระดับ (ไม่ซ้อนกัน) · บางรอบร้านมี<b>กล่องของขวัญ</b>ใต้กระเป๋า Relic: ม่วง ระดับ 4 = 9 ทอง (แรงก์ 4+) · ทอง ระดับ 5 = 11 ทอง (แรงก์ 7+) · แดง ระดับ 6 = 15 ทอง (แรงก์ 10+) ได้ Relic สุ่ม 1 ชิ้นทันที</p>" +
      "<h3>ความเร็ว CD ท่า</h3><p><b>CD ท่าเร็ว +X%</b> ทุกแหล่งบวกรวมกัน แล้ว CD จริง = CD ฐาน ÷ (1 + X) ปัดเป็น 0.1 วิ ต่ำสุด 0.1 วิ (+100% = CD ครึ่งเดียว, +200% = หนึ่งในสาม) ไม่มีเพดาน · <b>ลด CD / ชาร์จท่า</b> เติมแถบท่าทันที ไม่มีเพดาน เต็มแล้วร่ายเลย ตัวเดียวกันร่ายห่างกันอย่างน้อย 0.1 วิ</p>" +
      "<h3>สายการเล่น 11 สาย</h3><p>ทุกสายมี 3 บทบาท: <b>เปิดสาย</b> สร้างทรัพยากร · <b>ป้อน</b> ขยายผล · <b>เก็บผล</b> แปลงเป็นพลัง ตัวเก็บผลที่ไม่มีตัวเปิดสายจะอ่อน ชี้ยูนิตเพื่อดูว่ามันป้อนหรือรับจากใคร (ไฮไลต์เขียว/ฟ้า)</p>" + arch + "</div>";
    return { sub: "<button class='on' data-sub='1'>คู่มือ</button>", list: "<div class='cxHelpList'><p>หัวข้อ</p><b>เป้าหมาย</b><b>ร้านค้า</b><b>Relic และของขวัญ</b><b>ความเร็ว CD</b><b>11 สาย</b></div>", detail: html };
  }

  // ------------------------------------------------------------------ shell
  function render() {
    if (!root) return;
    let part;
    if (S.tab === "unit") part = unitTab(); else if (S.tab === "relic") part = relicTab(); else if (S.tab === "cmdr") part = cmdrTab(); else if (S.tab === "event") part = eventTab(); else part = helpTab();
    const tabs = TABS.map((t) => "<button data-tab='" + t[0] + "' class='" + (S.tab === t[0] ? "on" : "") + "'>" + t[1] + "</button>").join("");
    root.innerHTML = "<div class='cxPanel'><div class='cxTop'><div class='cxTabs'>" + tabs + "</div><button class='cxClose' data-act='close' aria-label='ปิด'>✕</button></div>" +
      "<div class='cxSub'>" + part.sub + "</div><div class='cxMain" + (S.tab === "help" ? " help" : "") + "'><div class='cxList'>" + part.list + "</div><div class='cxDetail'>" + part.detail + "</div></div></div>";
    const sel = root.querySelector(".cxItem.on");
    if (sel && sel.scrollIntoView && !S.noScroll) sel.scrollIntoView({ block: "nearest" });
  }
  function onClick(ev) {
    const b = ev.target.closest && ev.target.closest("button");
    if (!b) return;
    if (b.dataset.tab) { S.tab = b.dataset.tab; S.sub = S.tab === "event" ? 1 : 1; S.cmpMode = false; render(); return; }
    if (b.dataset.sub) { S.sub = +b.dataset.sub; S.cmpMode = false; render(); return; }
    if (b.dataset.act === "close") { Codex.close(); return; }
    if (b.dataset.act === "compare") { S.cmpMode = !S.cmpMode; S.compare = S.cmpMode ? S.sel : null; render(); return; }
    if (b.dataset.unit) {
      const id = b.dataset.unit;
      if (S.tab !== "unit") { S.tab = "unit"; S.sub = D().byId[id].tier; S.sel = id; S.cmpMode = false; }
      else if (S.cmpMode && b.classList.contains("cxItem")) { S.compare = S.compare && S.compare !== S.sel ? S.compare : S.sel; if (id !== S.sel) { S.compare = id; } render(); return; }
      else { S.sel = id; if (D().byId[id].tier !== S.sub) S.sub = D().byId[id].tier; }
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
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && root.classList.contains("show")) Codex.close(); });
    }
    ctx = opt.ctx || ctx || {};
    if (opt.tab) S.tab = opt.tab;
    if (opt.unit) { S.tab = "unit"; S.sel = opt.unit; S.sub = D().byId[opt.unit].tier; S.cmpMode = false; }
    if (opt.sub) S.sub = opt.sub;
    if (opt.relic) { S.tab = "relic"; S.selR = opt.relic; S.sub = D().relicById[opt.relic].stage; }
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
