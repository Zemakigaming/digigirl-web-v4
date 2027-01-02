/* Digigirl v18 Job B: Unit Appendix / สมุดยูนิต (DOM, overlay #appendix). Shows EVERY unit of units.json: list (rank tabs, search, cards grouped by rank),
   detail (stats per level, full skill + trait text with per-level value tables, keywords of the unit) and a glossary tab.
   ALL numbers and texts are generated from live data: units.json (skill_tpl / skill_tpl_en / skill_lv / text_lv / stats), archdata.js (trait templates via
   DigiArch.abilityText / abilityTextEn), combat.js (DigiCombat.unitMult / skillLvFmt / GLOSS constants) and economy.js (merge counts). Only names and short
   labels that exist nowhere else come from js/appendixdata.js. Styles: css/appendix18.css. */
(function (global) {
  const E = global.DigiEco, C = global.DigiCombat, A = global.DigiArch, AD = global.DigiArchData, X = global.DigiAppxData;
  const Appx = {};
  const LS_LANG = "digigirl_appx_lang";
  const S = { lang: "th", rank: 0, q: "", view: "units", sel: null, lv: 1 };
  let root = null, hooks = {}, ctx = null, lastFocus = null, wired = false, resumed = false;
  try { const v = localStorage.getItem(LS_LANG); if (v === "en" || v === "th") S.lang = v; } catch (e) { /* storage blocked: keep default */ }

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const D = () => E.getData();
  const units = () => D().units;
  const byId = (id) => D().byId[id];
  const n2 = (r) => String(Math.round(r * 100) / 100);
  const imgOf = (id) => "assets/units/" + id.toLowerCase().replace("-", "") + ".png";
  const T = (th, en) => (S.lang === "en" ? en : th);
  const isEn = () => S.lang === "en";

  // ------------------------------------------------------------------ live text rendering (same data the shop card and combat use)
  // skill_lv / text_lv entry -> value at a level (LV4 only when the entry carries 4 values, like combat.js SKV)
  const fmtV = (e, x) => n2(e.pct ? x * 100 : x);
  const slashOf = (e) => { const a = e.v.slice(0, 3).map((x) => fmtV(e, x)); return a[0] === a[1] && a[1] === a[2] ? a[0] : a.join("/"); };
  const atLv = (e, lv) => fmtV(e, e.v[Math.min(lv, e.v.length >= 4 ? 4 : 3) - 1]);
  function renderTpl(tpl, d, lv) {
    return tpl.replace(/\{(\w+)\}/g, (m, k) => {
      if (k === "cd") return n2(d.cd);
      const e = (d.skill_lv || []).concat(d.text_lv || []).find((x) => x.k === k);
      if (!e) return m;
      return lv ? atLv(e, lv) : slashOf(e);
    });
  }
  // Skill text. lv omitted -> "a/b/c" form (= what the shop card shows).
  Appx.skillText = (d, lang, lv) => renderTpl(lang === "en" ? (d.skill_tpl_en || "") : d.skill_tpl, d, lv);
  // Trait (passive) text. Units without a trait show their stored "no passive" line.
  Appx.hasTrait = (id) => A.traits(id).length > 0;
  Appx.traitText = (d, lang, lv) => {
    if (!Appx.hasTrait(d.id)) return lang === "en" ? (d.no_passive_en || "No passive.") : (d.no_passive_th || "ไม่มีความสามารถติดตัว");
    return lang === "en" ? A.abilityTextEn(d.id, lv) : A.abilityText(d.id, lv);
  };
  Appx.nameOf = (d, lang) => (lang === "en" ? d.en : d.th);
  Appx.skillName = (d, lang) => (lang === "en" ? (X.NAME_EN[d.id] || "") : (d.special_th || ""));
  Appx.roleOf = (d, lang) => (lang === "en" ? (X.ROLE_EN[d.id] || "") : (d.role || X.ROLE_TH_FALLBACK[d.id] || ""));
  // Stats at a level: same formula as the shop card (game.js cardStats without Relic bonuses) = base x DigiCombat.unitMult, rounded.
  Appx.statsAt = (d, lv) => { const m = C.unitMult(d.id, lv, 0); return { pow: Math.round(d.pow * m), hp: Math.round(d.hp * m), dps: Math.round(d.pow * m * d.fr) }; };
  Appx.respawn = (d) => ({ base: typeof d.respawn_cd === "number" ? d.respawn_cd : (d.id === "DG-301" ? 7.5 : 6), step: typeof d.respawn_step === "number" ? d.respawn_step : (d.id === "DG-301" ? 2.2 : 4.5) });
  const rankOf = (t) => X.RANKS[t - 1];
  const rankLabel = (t, lang) => (lang === "en" ? "Tier " + t + " · " + rankOf(t).en : "ระดับ " + t + " · " + rankOf(t).th);

  const sing = (t) => t.replace(/^1 (stack|shot|rocket|point)s\b/, "1 $1"); // EN: "1 stack", not "1 stacks"
  // one cell of a value table: the LIVE combat formatter (skillLvFmt) applied to a one-value copy of the entry
  function skillCell(e, i, lang) {
    const v = e.v[Math.min(i, e.v.length - 1)];
    const one = Object.assign({}, e, { v: [v] });
    if (lang === "en" && !e.pct) one.u = Object.prototype.hasOwnProperty.call(X.UNIT_EN, e.u || "") ? X.UNIT_EN[e.u || ""] : (e.u || "");
    const out = C.skillLvFmt(one);
    return lang === "en" ? sing(out) : out;
  }
  // rows of the per-level skill table (skill_lv + text_lv entries that the text shows as {key})
  Appx.skillRows = (d, lang) => {
    return (d.skill_lv || []).concat(d.text_lv || []).map((e) => ({
      k: e.k, pas: !!e.pas, label: lang === "en" ? (X.SKL_EN[d.id + "|" + e.k] || "") : e.th, cells: [0, 1, 2].map((i) => skillCell(e, i, lang)),
      same: e.v[0] === e.v[1] && e.v[1] === e.v[2],
    }));
  };
  // rows of the per-level trait table: one row per {placeholder} whose array differs between LV1..LV3 (numbers rendered by DigiArchData.text itself)
  Appx.traitRows = (d, lang) => {
    const rows = [];
    A.traits(d.id).forEach((t) => {
      const keys = []; (t.th.match(/\{(\w+)\}/g) || []).forEach((m) => { const k = m.slice(1, -1); if (keys.indexOf(k) < 0) keys.push(k); });
      keys.forEach((k) => {
        const arr = t[k]; if (!Array.isArray(arr)) return;
        const cells = [1, 2, 3].map((lv) => AD.text(Object.assign({}, t, { th: "{" + k + "}", th4: undefined }), lv));
        if (cells[0] === cells[1] && cells[1] === cells[2]) return;
        const def = (X.TRAIT_ROW_UNIT[d.id + "|" + t.e] || X.TRAIT_ROW[t.e] || {})[k] || (X.TRAIT_ROW[t.e] || {})[k];
        const tail = def ? (lang === "en" ? def[3] : def[2]) : "";
        rows.push({ k, label: def ? (lang === "en" ? def[1] : def[0]) : k, cells: cells.map((c) => { const t = c + (c === "—" ? "" : tail); return lang === "en" ? sing(t) : t; }) });
      });
    });
    return rows;
  };

  // ------------------------------------------------------------------ glossary (every number comes from live code / data)
  const G = () => C.GLOSS;
  const pct = (x) => n2(x * 100) + "%";
  function execRow() { const d = byId("DG-102"), e = d && (d.skill_lv || []).find((x) => x.k === "exec_pct"); return e ? slashOf(e) + "%" : "?"; }
  // term: id, th / en names, rx = keyword detectors (TH text / EN text), group, def(lang) -> one sentence (trigger first)
  const GLOSS = [
    { id: "burn", g: "status", th: "Burn", en: "Burn", rx: [/Burn/, /Burn/],
      d: (l) => l === "en" ? "Fire damage over time. Every " + n2(G().BURN_TICK) + "s the target takes fire damage equal to its Burn value. 1 Burn stack adds " + pct(G().BURN_POW) + " of the applier's POW (at least 1). Every " + n2(G().BURN_TICK) + "s Burn falls by " + pct(G().BURN_DECAY) + " (at least 1)."
        : "ไฟเผาต่อเนื่อง ทุก " + n2(G().BURN_TICK) + " วิ เป้าโดนดาเมจไฟเท่าค่า Burn · Burn 1 ชั้นเพิ่ม " + pct(G().BURN_POW) + " ของ POW ผู้ใส่ (อย่างน้อย 1) · ทุก " + n2(G().BURN_TICK) + " วิ Burn ลดลง " + pct(G().BURN_DECAY) + " (อย่างน้อย 1)" },
    { id: "scorch", g: "status", th: "ลุกไหม้", en: "Scorch", rx: [/ลุกไหม้/, /Scorch/],
      d: (l) => l === "en" ? "Lasts " + n2(G().SCORCH_DUR) + "s. Burn on a Scorched enemy hits harder by the % on the card and does not decay."
        : "นาน " + n2(G().SCORCH_DUR) + " วิ: Burn บนตัวลุกไหม้แรงขึ้นตาม % ที่การ์ดบอก และไม่ลดลง" },
    { id: "fuel", g: "status", th: "เชื้อไฟ", en: "Fuel", rx: [/เชื้อไฟ/, /Fuel/],
      d: (l) => l === "en" ? "Each basic attack of Fuelpop adds one Fuel stack to the enemy. Her skill ignites all Fuel on every enemy at once, then the Fuel is gone."
        : "ตีปกติของ Fuelpop เพิ่มเชื้อไฟให้ศัตรูทีละชั้น · ท่าของเธอจุดเชื้อไฟทุกชั้นพร้อมกัน แล้วเชื้อไฟหมด" },
    { id: "poison", g: "status", th: "พิษ", en: "Poison", rx: [/พิษ/, /Poison/],
      d: (l) => l === "en" ? "Every " + n2(G().POISON_INTERVAL) + "s the target takes poison damage = stacks × " + pct(G().POISON_TICK) + " of the applier's POW. It never wears off in the fight (only a Knock Out or a cleanse removes it) and never sticks to a base."
        : "ทุก " + n2(G().POISON_INTERVAL) + " วิ เป้าโดนดาเมจพิษ = ชั้นพิษ × " + pct(G().POISON_TICK) + " ของ POW ผู้ใส่ · ไม่หายเองจนจบไฟต์ (หายเมื่อถูกน็อกหรือถูกล้าง) และไม่ติดที่ฐาน" },
    { id: "shield", g: "status", th: "โล่", en: "Shield", rx: [/โล่/, /Shield/],
      d: (l) => l === "en" ? "Extra HP that is used up first. A Shield with a time on the card disappears when the time ends."
        : "เลือดสำรองที่ถูกหักก่อน HP · โล่ที่ระบุเวลาจะหายเมื่อหมดเวลา" },
    { id: "stun", g: "status", th: "มึน", en: "Stun", rx: [/มึน/, /Stun/],
      d: (l) => l === "en" ? "For the time on the card the unit can't move, shoot or cast." : "ตามเวลาที่การ์ดบอก: เดิน ยิง ใช้ท่าไม่ได้" },
    { id: "lock", g: "status", th: "ล็อก", en: "Lock", rx: [/ล็อก/, /\bLock/],
      d: (l) => l === "en" ? "For the time on the card the unit can't act (same effect as Stun)." : "ตามเวลาที่การ์ดบอก: ทำอะไรไม่ได้ (ผลเหมือนมึน)" },
    { id: "taunt", g: "status", th: "ยั่วยุ", en: "Taunt", rx: [/ยั่วยุ/, /Taunt/],
      d: (l) => l === "en" ? "For the time on the card the enemy must attack the unit that taunted it." : "ตามเวลาที่การ์ดบอก: ศัตรูต้องโจมตีตัวที่ยั่วยุ" },
    { id: "root", g: "status", th: "ตรึง", en: "Root", rx: [/ตรึง/, /Root/],
      d: (l) => l === "en" ? "The unit can't walk, but it can still shoot and cast." : "เดินไม่ได้ แต่ยังยิงและใช้ท่าได้" },
    { id: "mark", g: "status", th: "มาร์ก", en: "Mark", rx: [/มาร์ก/, /\bMark/],
      d: (l) => l === "en" ? "A Marked enemy takes ×" + n2(G().MARK_EXPLOSION) + " explosion damage from the marking side. If that side kills it, it explodes for " + pct(G().MARK_DEATH_POW) + " of the killer's POW in " + n2(G().MARK_DEATH_R) + "m."
        : "ศัตรูที่ถูกมาร์กรับดาเมจระเบิดจากฝั่งที่มาร์ก ×" + n2(G().MARK_EXPLOSION) + " · ถ้าฝั่งนั้นฆ่าได้ จะระเบิด " + pct(G().MARK_DEATH_POW) + " ของ POW ผู้ฆ่า รัศมี " + n2(G().MARK_DEATH_R) + " ม." },
    { id: "execute", g: "status", th: "ปลิดชีพ", en: "Execute", rx: [/ปลิด|ตายทันที/, /Execut/],
      d: (l) => l === "en" ? "After the hit, a target below the HP% on the card dies at once (Pixel: " + execRow() + " at LV1/LV2/LV3)."
        : "หลังโดนยิง ถ้า HP ของเป้าต่ำกว่า % ที่การ์ดบอก ตายทันที (Pixel: " + execRow() + " ที่ LV1/LV2/LV3)" },
    { id: "charge", g: "status", th: "ชาร์จท่า", en: "Charge", rx: [/ชาร์จ/, /[Cc]harge/],
      d: (l) => l === "en" ? "Moves the target's skill bar forward by a % of its full Skill CD. A unit that gives charge can't receive it." : "เลื่อนแถบท่าของเป้าไปข้างหน้าเป็น % ของ CD ท่าเต็มของเป้า · ตัวที่ให้ชาร์จจะรับชาร์จไม่ได้" },
    { id: "ko", g: "flow", th: "น็อก · เกิดใหม่", en: "Knock Out · Respawn", rx: [/น็อก|เกิดใหม่/, /Knock|Respawn|Reborn/],
      d: (l) => l === "en" ? "At 0 HP the unit is Knocked Out and leaves the field. Respawn CD = its base + its step for every earlier Knock Out (min " + n2(G().RESPAWN_MIN) + "s, both on the unit page). It returns with full HP and no Burn or Poison."
        : "HP หมด = น็อก ออกจากสนาม · CD เกิด = ค่าฐาน + ค่าเพิ่มต่อการถูกน็อกครั้งก่อน (ต่ำสุด " + n2(G().RESPAWN_MIN) + " วิ ดูค่าที่หน้ายูนิต) · กลับมาด้วย HP เต็ม ไม่มี Burn และพิษ" },
    { id: "revive", g: "flow", th: "ชุบ", en: "Revive", rx: [/ชุบ/, /Reviv/],
      d: (l) => l === "en" ? "Brings a Knocked-Out ally back at once with the HP% on the card. Its respawn count is not reset." : "ชุบเพื่อนที่ถูกน็อกกลับมาทันทีด้วย HP % ที่การ์ดบอก · จำนวนครั้งที่ตายไม่ถูกรีเซ็ต" },
    { id: "skillcd", g: "stat", th: "CD ท่า", en: "Skill CD", rx: [/CD/, /CD/],
      d: (l) => l === "en" ? "Seconds between two casts. The bar starts empty when the unit enters the field or respawns, so the first cast comes after a full CD." : "วินาทีระหว่างการใช้ท่า 2 ครั้ง · แถบเริ่มจากว่างทุกครั้งที่ลงสนามหรือเกิดใหม่ ท่าแรกจึงมาเมื่อครบ CD เต็ม" },
    { id: "fr", g: "stat", th: "FR", en: "FR", rx: [/FR/, /FR/],
      d: (l) => l === "en" ? "Fire rate: how many basic attacks per second. DPS = POW × FR." : "ความเร็วยิง: จำนวนครั้งที่ยิงปกติต่อวินาที · DPS = POW × FR" },
    { id: "pow", g: "stat", th: "POW", en: "POW", rx: [/POW/, /POW/],
      d: (l) => l === "en" ? "Attack power: a basic attack deals POW damage. In the front row POW is ×" + n2(G().FRONT_MULT) + "." : "พลังโจมตี: ยิงปกติดาเมจเท่า POW · ยืนแนวหน้า POW ×" + n2(G().FRONT_MULT) },
    { id: "hp", g: "stat", th: "HP", en: "HP", rx: [/HP/, /HP/],
      d: (l) => l === "en" ? "Health. At 0 HP the unit is Knocked Out." : "เลือด · หมด = ถูกน็อก" },
    { id: "lv", g: "stat", th: "LV · รวมเลเวล", en: "LV · Merge", rx: [/LV\d/, /LV\d|Merge/],
      d: (l) => l === "en" ? "Buy " + E.MERGE_LV1 + " copies of a unit to merge into LV2, then " + E.MERGE_UP + " copies of LV2 into LV3. POW and HP are ×" + n2(C.levelMult(2)) + " at LV2 and ×" + n2(C.levelMult(3)) + " at LV3. Card numbers written a/b/c are LV1/LV2/LV3."
        : "ซื้อซ้ำ " + E.MERGE_LV1 + " ตัวรวมเป็น LV2 · LV2 อีก " + E.MERGE_UP + " ตัวรวมเป็น LV3 · POW และ HP ×" + n2(C.levelMult(2)) + " ที่ LV2 และ ×" + n2(C.levelMult(3)) + " ที่ LV3 · เลข a/b/c บนการ์ด = LV1/LV2/LV3" },
    { id: "combo", g: "field", th: "หลังท่า", en: "Combo", rx: [/หลังท่า/, /Combo/],
      d: (l) => l === "en" ? "Extra effect that fires right after the unit's skill, every cast." : "ผลเสริมที่เกิดทันทีหลังใช้ท่า ทุกครั้งที่ใช้ท่า" },
    { id: "row", g: "field", th: "แนวหน้า · แนวหลัง", en: "Front row · Back row", rx: [/แนวหน้า|แนวหลัง|หลังฐาน/, /[Ff]ront|[Bb]ack|[Bb]ehind/],
      d: (l) => l === "en" ? "Front row (" + (C.MAX_UNITS / 2) + " cells) walks in to fight, POW ×" + n2(G().FRONT_MULT) + ". Back row (" + (C.MAX_UNITS / 2) + " cells) shoots from behind the base; each back unit still fighting cuts the damage its base takes by " + pct(G().GARRISON) + "."
        : "แนวหน้า (" + (C.MAX_UNITS / 2) + " ช่อง) เดินเข้าสู้ POW ×" + n2(G().FRONT_MULT) + " · แนวหลัง (" + (C.MAX_UNITS / 2) + " ช่อง) ยิงจากหลังฐาน และทุกตัวที่ยังสู้อยู่ลดดาเมจที่ฐานรับ " + pct(G().GARRISON) },
    { id: "lane", g: "field", th: "เลน", en: "Lane", rx: [/เลน/, /[Ll]ane/],
      d: (l) => l === "en" ? "The field has " + C.LANE_Z.length + " lanes. Units in the same slot number share a lane; the opposite lane is the enemy's same slot." : "สนามมี " + C.LANE_Z.length + " เลน · ยูนิตช่องเดียวกันอยู่เลนเดียวกัน · เลนตรงข้าม = ช่องเดียวกันของศัตรู" },
    { id: "base", g: "field", th: "ฐาน", en: "Base", rx: [/ฐาน/, /[Bb]ase/],
      d: (l) => l === "en" ? "Each side has a base: " + C.baseFor(1) + " HP in round 1, +" + pct(G().BASE_GROWTH) + " per round. A base at 0 HP loses the round. After " + n2(G().TIMEOUT) + "s both bases keep losing HP until they differ by " + pct(G().TIMEOUT_GAP) + " or more."
        : "แต่ละฝั่งมีฐาน: HP " + C.baseFor(1) + " ในรอบ 1 เพิ่มรอบละ " + pct(G().BASE_GROWTH) + " · ฐานเหลือ 0 = แพ้รอบ · ครบ " + n2(G().TIMEOUT) + " วิ ฐานทั้งสองฝั่งเสียเลือดต่อเนื่องจนต่างกันตั้งแต่ " + pct(G().TIMEOUT_GAP) + " ขึ้นไป" },
    { id: "perm", g: "other", th: "ถาวร · ไฟต์นี้", en: "Permanent · This fight", rx: [/ถาวร|ไฟต์นี้/, /[Pp]ermanent|this fight|for the fight|for this battle/],
      d: (l) => l === "en" ? "Permanent stays for the whole run. This fight / this battle ends when the battle ends." : "ถาวร = อยู่ตลอดรัน · ไฟต์นี้ = หายเมื่อจบการต่อสู้" },
    { id: "relic", g: "other", th: "Relic", en: "Relic", rx: [/Relic/, /Relic/],
      d: (l) => l === "en" ? "A permanent team item. You get Relics from level-up gifts, events and some units." : "ไอเทมติดทีมตลอดรัน ได้จากของขวัญเลเวลอัป อีเวนต์ และบางยูนิต" },
    { id: "streak", g: "other", th: "Streak", en: "Streak", rx: [/Streak/, /Streak/],
      d: (l) => l === "en" ? "Rounds won in a row." : "จำนวนรอบที่ชนะติดกัน" },
  ];
  const GGROUPS = [["status", "สถานะและเอฟเฟกต์", "Statuses and effects"], ["flow", "น็อกและเกิดใหม่", "Knock Out and Respawn"], ["stat", "ค่าพลัง", "Stats"], ["field", "สนามรบ", "The field"], ["other", "อื่น ๆ", "Other"]];
  Appx.glossary = () => GLOSS;
  Appx.glossDef = (t, lang) => t.d(lang);
  // keywords that occur in this unit's (displayed-language) texts
  Appx.keywords = (d, lang) => {
    const txt = lang === "en"
      ? [Appx.skillText(d, "en"), Appx.traitText(d, "en"), Appx.roleOf(d, "en"), Appx.skillName(d, "en")].join(" \n ")
      : [Appx.skillText(d, "th"), Appx.traitText(d, "th"), Appx.roleOf(d, "th"), Appx.skillName(d, "th")].join(" \n ");
    return GLOSS.filter((t) => t.rx[lang === "en" ? 1 : 0].test(txt));
  };

  // ------------------------------------------------------------------ html helpers
  // bold the numbers of a text (not the digits of LV3 / DG-102)
  const escT = (s) => String(s == null ? "" : s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])); // text nodes only (attributes use esc)
  const hl = (s) => escT(s).replace(/(?<![A-Za-z\-\d.])(\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)*%?)/g, "<b class='ax-n'>$1</b>");
  const frTxt = (x) => (Math.abs(x * 10 - Math.round(x * 10)) < 1e-9 ? x.toFixed(1) : n2(x)); // 1 -> 1.0, 1.2 -> 1.2, 0.85 -> 0.85
  Appx.frTxt = frTxt;
  const comboTh = (d) => (d.combo_tag ? d.combo_tag + " · " + d.combo_role : "");
  const COMBO_EN = { "ไฟ": "Fire", "พิษ": "Poison", "ระเบิด": "Explosion", "เร่งท่า": "Haste", "โล่": "Shield", "ปูทาง": "Opener", "ต่อจังหวะ": "Follow-up", "ปิดเกม": "Finisher" };
  const comboTxt = (d) => (d.combo_tag ? (isEn() ? (COMBO_EN[d.combo_tag] || d.combo_tag) + " · " + (COMBO_EN[d.combo_role] || d.combo_role) : comboTh(d)) : "—");
  const typeTxt = (d) => (isEn() ? X.TYPE_EN[d.type_key] || d.type : d.type);
  const rowTxt = (d) => X.ROW[d.row_key][S.lang];
  function namePair(d) { return isEn() ? { a: d.en, b: d.th } : { a: d.th, b: d.en }; }

  // ------------------------------------------------------------------ list view
  function filtered() {
    const q = S.q.trim().toLowerCase();
    return units().filter((d) => (!S.rank || d.tier === S.rank) &&
      (!q || d.th.toLowerCase().indexOf(q) >= 0 || d.en.toLowerCase().indexOf(q) >= 0 || d.id.toLowerCase().indexOf(q) >= 0));
  }
  function cardHtml(d) {
    const nm = namePair(d);
    const st = [1, 2, 3].map((lv) => Appx.statsAt(d, lv));
    const sk = Appx.skillText(d, S.lang), tr = Appx.traitText(d, S.lang);
    const noTr = !Appx.hasTrait(d.id);
    return "<button type='button' class='ax-card t" + d.tier + "' data-unit='" + d.id + "' data-tier='" + d.tier + "' aria-label='" + esc(nm.a + " — " + T("ดูรายละเอียด", "details")) + "'>" +
      "<span class='ax-art'><img src='" + imgOf(d.id) + "' alt='' loading='lazy' decoding='async'><span class='ax-gem'>T" + d.tier + "</span></span>" +
      "<span class='ax-main'><span class='ax-nm'>" + esc(nm.a) + "</span><span class='ax-nm2'>" + esc(nm.b) + "</span>" +
      "<span class='ax-chips'><span class='ax-chip ax-cost'><i class='coin sm'></i>" + d.cost + "</span><span class='ax-chip ax-row'>" + esc(rowTxt(d)) + "</span><span class='ax-chip ty-" + d.type_key + "'>" + esc(typeTxt(d)) + "</span></span>" +
      "<span class='ax-role'>" + esc(Appx.roleOf(d, S.lang)) + "</span></span>" +
      "<span class='ax-stats'><span class='ax-sh'></span><span class='ax-sh'>LV1</span><span class='ax-sh'>LV2</span><span class='ax-sh'>LV3</span>" +
      "<span class='ax-sl'>POW</span>" + st.map((x) => "<span class='ax-sv'>" + x.pow + "</span>").join("") +
      "<span class='ax-sl'>HP</span>" + st.map((x) => "<span class='ax-sv'>" + x.hp + "</span>").join("") + "</span>" +
      "<span class='ax-blk ax-sk'><span class='ax-bh'>" + esc(T("ท่า", "Skill")) + " · " + esc(Appx.skillName(d, S.lang)) + "</span><span class='ax-bt'>" + hl(sk) + "</span></span>" +
      "<span class='ax-blk ax-tr" + (noTr ? " none" : "") + "'><span class='ax-bh'>" + esc(T("ติดตัว", "Passive")) + "</span><span class='ax-bt'>" + (noTr ? esc(T("ไม่มีความสามารถติดตัว", "No passive")) : hl(tr)) + "</span></span></button>";
  }
  function rankTabs() {
    const all = "<button type='button' data-rank='0' class='ax-rt all" + (S.rank === 0 ? " on" : "") + "'><span class='ax-rtn'>" + T("ทั้งหมด", "All") + "</span><span class='ax-rtc'>" + units().length + "</span></button>";
    return all + X.RANKS.map((r) => {
      const n = units().filter((d) => d.tier === r.n).length;
      return "<button type='button' data-rank='" + r.n + "' class='ax-rt t" + r.n + (S.rank === r.n ? " on" : "") + "'><span class='ax-rtn'>" + r.n + " · " + esc(T(r.th, r.en)) + "</span><span class='ax-rtc'>" + n + "</span></button>";
    }).join("");
  }
  function gridHtml() {
    const list = filtered();
    if (!list.length) return "<p class='ax-none'>" + T("ไม่พบยูนิตที่ตรงกับคำค้น", "No unit matches your search") + "</p>";
    let h = "";
    X.RANKS.forEach((r) => {
      const ls = list.filter((d) => d.tier === r.n);
      if (!ls.length) return;
      h += "<section class='ax-sec t" + r.n + "' data-sec='" + r.n + "'><h2 class='ax-sech'><span class='ax-sgem'>T" + r.n + "</span><span class='ax-sname'>" + esc(rankLabel(r.n, S.lang)) + "</span><span class='ax-scount'>" + ls.length + " " + T("ยูนิต", "units") + "</span></h2><div class='ax-grid" + (isEn() ? " en" : "") + "'>" + ls.map(cardHtml).join("") + "</div></section>";
    });
    return h;
  }
  function headHtml() {
    return "<header class='ax-head'><h1 class='ax-title'><span class='ax-tic'>📚</span>" + T("สมุดยูนิต", "Unit Book") + "<small>" + T("Unit Appendix", "สมุดยูนิต") + "</small></h1>" +
      "<div class='ax-tabs' role='tablist'><button type='button' role='tab' data-view='units' class='ax-tab" + (S.view === "units" ? " on" : "") + "'>" + T("ยูนิต", "Units") + " <span class='ax-tabn'>" + units().length + "</span></button>" +
      "<button type='button' role='tab' data-view='gloss' class='ax-tab" + (S.view === "gloss" ? " on" : "") + "'>" + T("คำศัพท์", "Glossary") + " <span class='ax-tabn'>" + GLOSS.length + "</span></button></div>" +
      "<div class='ax-right'><div class='ax-lang' role='group' aria-label='Language / ภาษา'><button type='button' data-lang='th' class='" + (S.lang === "th" ? "on" : "") + "' aria-pressed='" + (S.lang === "th") + "'>ไทย</button><button type='button' data-lang='en' class='" + (S.lang === "en" ? "on" : "") + "' aria-pressed='" + (S.lang === "en") + "'>EN</button></div>" +
      "<button type='button' class='ax-more' data-act='help' title='" + esc(T("วิธีเล่น · Relic · ผู้บัญชาการ", "How to play · Relics · Commanders")) + "'>📖 <span>" + T("วิธีเล่น", "How to play") + "</span></button>" +
      "<button type='button' class='ax-x' data-act='close' aria-label='" + esc(T("ปิด", "Close")) + "' title='" + esc(T("ปิด (Esc)", "Close (Esc)")) + "'>✕</button></div></header>";
  }
  function toolbarHtml() {
    return "<div class='ax-bar'><div class='ax-ranks' role='group' aria-label='" + T("ระดับ", "Tier") + "'>" + rankTabs() + "</div>" +
      "<label class='ax-search'><span class='ax-sr'>" + T("ค้นหา", "Search") + "</span><input type='search' class='ax-q' value='" + esc(S.q) + "' placeholder='" + esc(T("ค้นชื่อ ไทย / อังกฤษ", "Search name (TH / EN)")) + "' autocomplete='off' spellcheck='false'></label></div>";
  }
  function glossHtml() {
    let h = "<div class='ax-gloss'><p class='ax-gintro'>" + T("ทุกตัวเลขในหน้านี้ดึงจากค่าจริงในเกม", "Every number on this page is read from the live game values") + "</p>";
    GGROUPS.forEach((gr) => {
      const ts = GLOSS.filter((t) => t.g === gr[0]);
      h += "<section class='ax-gg'><h2>" + esc(T(gr[1], gr[2])) + "</h2>" + ts.map((t) => {
        const a = isEn() ? "en" : "th", b = isEn() ? "th" : "en";
        return "<div class='ax-g' id='ax-g-" + t.id + "'><div class='ax-gt'><b>" + esc(t[a]) + "</b>" + (t.th !== t.en ? "<span>" + esc(t[b]) + "</span>" : "") + "</div><p class='ax-gd'>" + hl(t.d(a)) + "</p><p class='ax-gd2' lang='" + b + "'>" + hl(t.d(b)) + "</p></div>";
      }).join("") + "</section>";
    });
    return h + "</div>";
  }

  // ------------------------------------------------------------------ detail view
  function valueTable(rows, cols, emptyMsg) {
    if (!rows.length) return "<p class='ax-note'>" + esc(emptyMsg) + "</p>";
    return "<div class='ax-vt' role='table'><div class='ax-vr ax-vh' role='row'><span role='columnheader'></span>" + cols.map((c, i) => "<span role='columnheader' class='" + (i + 1 === S.lv ? "on" : "") + "'>" + c + "</span>").join("") + "</div>" +
      rows.map((r) => "<div class='ax-vr' role='row'><span class='ax-vl' role='rowheader'>" + esc(r.label) + (r.pas ? " <em>" + esc(T("(ไม่ใช่ท่า)", "(passive)")) + "</em>" : "") + "</span>" + r.cells.map((c, i) => "<span role='cell' class='" + (i + 1 === S.lv ? "on" : "") + "'>" + esc(c) + "</span>").join("") + "</div>").join("") + "</div>";
  }
  function detailHtml(d) {
    const list = filtered(), idx = list.findIndex((x) => x.id === d.id);
    const nm = namePair(d), rs = Appx.respawn(d), lang = S.lang;
    const st = [1, 2, 3].map((lv) => Appx.statsAt(d, lv));
    const skTxt = Appx.skillText(d, lang, S.lv), trTxt = Appx.traitText(d, lang, S.lv), noTr = !Appx.hasTrait(d.id);
    const fact = (k, v, wide) => "<div class='ax-f" + (wide ? " wide" : "") + "'><span class='ax-fk'>" + esc(k) + "</span><span class='ax-fv'>" + v + "</span></div>";
    const sk = Appx.skillRows(d, lang), tr = Appx.traitRows(d, lang);
    const lvCols = ["LV1", "LV2", "LV3"];
    const kws = Appx.keywords(d, lang);
    const bar = "<div class='ax-dbar'><button type='button' class='ax-nav' data-act='prev' aria-label='" + esc(T("ยูนิตก่อนหน้า", "Previous unit")) + "'>◀<span> " + T("ก่อนหน้า", "Prev") + "</span></button>" +
      "<div class='ax-dcount'><b>" + (idx + 1) + " / " + list.length + "</b><span>" + esc(nm.a) + "</span></div>" +
      "<button type='button' class='ax-nav' data-act='next' aria-label='" + esc(T("ยูนิตถัดไป", "Next unit")) + "'><span>" + T("ถัดไป", "Next") + " </span>▶</button>" +
      "<button type='button' class='ax-x' data-act='back' aria-label='" + esc(T("ปิดรายละเอียด", "Close details")) + "' title='" + esc(T("ปิด (Esc)", "Close (Esc)")) + "'>✕</button></div>";
    let h = bar + "<div class='ax-dscroll' tabindex='-1'><div class='ax-dbody t" + d.tier + "'>";
    h += "<div class='ax-lvsw' role='group' aria-label='" + esc(T("เลเวลที่แสดง", "Level shown")) + "'><span class='ax-lvl'>" + T("ดูที่เลเวล", "Show level") + "</span>" + [1, 2, 3].map((l) => "<button type='button' data-lv='" + l + "' class='" + (l === S.lv ? "on" : "") + "' aria-pressed='" + (l === S.lv) + "'>LV" + l + "</button>").join("") + "</div>";
    h += "<div class='ax-hero'><div class='ax-bigart'><img src='" + imgOf(d.id) + "' alt='" + esc(nm.a) + "'><span class='ax-gem big'>T" + d.tier + "</span></div><div class='ax-hinfo'>" +
      "<h2 class='ax-h2'>" + esc(nm.a) + "</h2><div class='ax-h2b'>" + esc(nm.b) + " · " + d.id + "</div>" +
      "<div class='ax-chips big'><span class='ax-chip ax-rk'>" + esc(rankLabel(d.tier, lang)) + "</span><span class='ax-chip ax-cost'><i class='coin sm'></i>" + d.cost + " " + T("ทอง", "gold") + "</span></div>" +
      "<p class='ax-role big'>" + esc(Appx.roleOf(d, lang)) + "</p>" +
      "<div class='ax-facts'>" +
      fact(T("แถวที่ลง", "Row"), esc(rowTxt(d))) + fact(T("ธาตุดาเมจ", "Damage type"), "<span class='ty-" + d.type_key + "'>" + esc(typeTxt(d)) + "</span>") +
      fact(T("ระยะยิง", "Range"), n2(d.range) + " " + T("ม.", "m")) + fact(T("ความเร็วเดิน", "Move speed"), n2(d.spd) + " " + T("ม./วิ", "m/s")) +
      fact("FR", frTxt(d.fr) + " " + T("ครั้ง/วิ", "shots/s")) + fact(T("CD ท่า", "Skill CD"), d.siege ? "—" : n2(d.cd) + " " + T("วิ", "s")) +
      fact(T("CD เกิดใหม่", "Respawn CD"), n2(rs.base) + " " + T("วิ", "s") + " <small>+" + n2(rs.step) + " " + T("วิ ต่อการถูกน็อกครั้งก่อน", "s per earlier Knock Out") + "</small>", true) +
      fact(T("สายคอมโบ", "Combo type"), esc(comboTxt(d)), true) + "</div></div></div>";
    h += "<section class='ax-sx'><h3>" + T("พลังตามเลเวล", "Stats by level") + "</h3><div class='ax-vt ax-stt' role='table'><div class='ax-vr ax-vh'><span></span>" + lvCols.map((c, i) => "<span class='" + (i + 1 === S.lv ? "on" : "") + "'>" + c + "</span>").join("") + "</div>" +
      [["POW", "pow"], ["HP", "hp"], ["DPS", "dps"]].map((r) => "<div class='ax-vr'><span class='ax-vl'>" + r[0] + (r[1] === "dps" ? " <em>POW × FR</em>" : "") + "</span>" + st.map((x, i) => "<span class='" + (i + 1 === S.lv ? "on" : "") + "'>" + x[r[1]] + "</span>").join("") + "</div>").join("") + "</div></section>";
    h += "<section class='ax-sx ax-skx'><h3>" + T("ท่า", "Skill") + " · " + esc(Appx.skillName(d, lang)) + "</h3><p class='ax-txt'>" + hl(skTxt) + "</p>" +
      valueTable(sk, lvCols, T("ท่านี้ไม่มีตัวเลขที่เปลี่ยนตามเลเวล", "No skill number changes with level")) + "</section>";
    h += "<section class='ax-sx ax-trx'><h3>" + T("ความสามารถติดตัว", "Passive") + "</h3><p class='ax-txt" + (noTr ? " none" : "") + "'>" + hl(trTxt) + "</p>" +
      (noTr ? "" : valueTable(tr, lvCols, T("ตัวเลขเท่ากันทุกเลเวล", "The numbers are the same at every level"))) + "</section>";
    h += "<section class='ax-sx ax-kw'><h3>" + T("คำศัพท์ในการ์ดนี้", "Keywords on this card") + "</h3>" +
      (kws.length ? kws.map((t) => "<div class='ax-kwi'><b>" + esc(isEn() ? t.en : t.th) + "</b><span>" + hl(t.d(lang)) + "</span></div>").join("") : "<p class='ax-note'>" + T("ไม่มีคำศัพท์พิเศษ", "No special keywords") + "</p>") + "</section>";
    return h + "</div></div>";
  }

  // ------------------------------------------------------------------ shell
  function render(keepScroll) {
    if (!root) return;
    const sc = root.querySelector(".ax-scroll"), y = sc ? sc.scrollTop : 0;
    const det = S.sel ? byId(S.sel) : null;
    root.innerHTML = "<div class='ax-panel' role='dialog' aria-modal='true' aria-label='" + esc(T("สมุดยูนิต", "Unit Book")) + "'>" + headHtml() +
      (S.view === "units" ? toolbarHtml() : "") + "<div class='ax-scroll' tabindex='-1'>" + (S.view === "units" ? "<div class='ax-count'>" + T("แสดง ", "Showing ") + filtered().length + " / " + units().length + T(" ตัว", " units") + "</div>" + gridHtml() : glossHtml()) + "</div>" +
      (det ? "<div class='ax-detail'><div class='ax-dlg' role='dialog' aria-modal='true' aria-label='" + esc(namePair(det).a) + "'>" + detailHtml(det) + "</div></div>" : "") + "</div>";
    const sc2 = root.querySelector(".ax-scroll"); if (sc2 && keepScroll) sc2.scrollTop = y;
  }
  function renderGridOnly() {
    const sc = root.querySelector(".ax-scroll"); if (!sc || S.view !== "units") return render();
    sc.innerHTML = "<div class='ax-count'>" + T("แสดง ", "Showing ") + filtered().length + " / " + units().length + T(" ตัว", " units") + "</div>" + gridHtml(); sc.scrollTop = 0;
    const rk = root.querySelector(".ax-ranks"); if (rk) rk.innerHTML = rankTabs();
  }
  function go(step) {
    const list = filtered(); if (!list.length || !S.sel) return;
    let i = list.findIndex((x) => x.id === S.sel); if (i < 0) i = 0;
    S.sel = list[(i + step + list.length) % list.length].id;
    render(); const ds = root.querySelector(".ax-dscroll"); if (ds) ds.scrollTop = 0;
    const b = root.querySelector(".ax-detail [data-act='" + (step > 0 ? "next" : "prev") + "']"); if (b) b.focus({ preventScroll: true });
  }
  function openDetail(id) { S.sel = id; render(true); const ds = root.querySelector(".ax-dscroll"); if (ds) ds.focus({ preventScroll: true }); }
  function closeDetail() {
    const id = S.sel; S.sel = null; render(true);
    const c = id && root.querySelector(".ax-card[data-unit='" + id + "']");
    if (c) { c.focus({ preventScroll: true }); if (c.scrollIntoView) c.scrollIntoView({ block: "nearest" }); }
  }
  function onClick(ev) {
    const b = ev.target.closest && ev.target.closest("button");
    if (!b) { if (ev.target.classList && ev.target.classList.contains("ax-detail")) closeDetail(); else if (ev.target === root) Appx.close(); return; }
    if (b.dataset.act === "close") { Appx.close(); return; }
    if (b.dataset.act === "back") { closeDetail(); return; }
    if (b.dataset.act === "prev") { go(-1); return; }
    if (b.dataset.act === "next") { go(1); return; }
    if (b.dataset.act === "help") { if (hooks.openHelp) hooks.openHelp(); return; }
    if (b.dataset.lang) { S.lang = b.dataset.lang; try { localStorage.setItem(LS_LANG, S.lang); } catch (e) { /* ignore */ } document.documentElement.lang = S.lang; render(true); return; }
    if (b.dataset.view) { S.view = b.dataset.view; S.sel = null; render(); return; }
    if (b.dataset.rank !== undefined) { S.rank = +b.dataset.rank; renderGridOnly(); return; }
    if (b.dataset.lv) { S.lv = +b.dataset.lv; const ds = root.querySelector(".ax-dscroll"), y = ds ? ds.scrollTop : 0; render(true); const d2 = root.querySelector(".ax-dscroll"); if (d2) d2.scrollTop = y; const nb = root.querySelector(".ax-lvsw button.on"); if (nb) nb.focus({ preventScroll: true }); return; }
    if (b.dataset.unit) { openDetail(b.dataset.unit); return; }
  }
  let qTimer = 0;
  function onInput(ev) {
    const t = ev.target; if (!t || !t.classList || !t.classList.contains("ax-q")) return;
    S.q = t.value; clearTimeout(qTimer);
    qTimer = setTimeout(() => { const sc = root.querySelector(".ax-scroll"); if (!sc) return; sc.innerHTML = "<div class='ax-count'>" + T("แสดง ", "Showing ") + filtered().length + " / " + units().length + T(" ตัว", " units") + "</div>" + gridHtml(); sc.scrollTop = 0; }, 80);
  }
  function onKey(ev) {
    if (!Appx.isOpen()) return;
    if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); if (S.sel) closeDetail(); else Appx.close(); return; }
    if (S.sel && (ev.key === "ArrowLeft" || ev.key === "ArrowRight") && !(ev.target && ev.target.tagName === "INPUT")) { ev.preventDefault(); go(ev.key === "ArrowRight" ? 1 : -1); return; }
    if (ev.key === "Tab") { // keep focus inside the appendix (or inside the open detail)
      const scope = root.querySelector(S.sel ? ".ax-detail" : ".ax-panel"); if (!scope) return;
      const f = Array.from(scope.querySelectorAll("button, input, [tabindex='0']")).filter((e) => e.offsetParent !== null); if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (ev.shiftKey && i <= 0) { ev.preventDefault(); f[f.length - 1].focus(); } else if (!ev.shiftKey && (i === f.length - 1 || i < 0 && !scope.contains(document.activeElement))) { ev.preventDefault(); f[0].focus(); }
    }
  }
  // opt: { unit, view, onClose }
  Appx.open = function (opt) {
    opt = opt || {};
    if (!root) root = document.getElementById("appendix");
    if (!wired) { root.addEventListener("click", onClick); root.addEventListener("input", onInput); document.addEventListener("keydown", onKey, true); wired = true; }
    ctx = opt.onClose ? opt : null;
    if (!resumed) lastFocus = document.activeElement;
    const back = resumed; // coming back from the codex (help) keeps the page exactly as it was
    if (opt.unit && byId(opt.unit)) { S.view = "units"; S.rank = 0; S.q = ""; S.sel = opt.unit; }
    else if (!back && !Appx.isOpen()) { S.view = "units"; S.rank = 0; S.q = ""; S.sel = null; } // a fresh open always starts on the unit list (the language is remembered)
    if (opt.view) S.view = opt.view;
    resumed = false;
    document.documentElement.lang = S.lang;
    root.classList.add("show");
    render();
    if (S.sel) { const ds = root.querySelector(".ax-dscroll"); if (ds) ds.focus({ preventScroll: true }); }
    else { const f = root.querySelector(".ax-tab.on"); if (f) f.focus({ preventScroll: true }); }
  };
  Appx.close = function () {
    if (!root || !root.classList.contains("show")) return;
    root.classList.remove("show"); root.innerHTML = ""; S.sel = null; document.documentElement.lang = "th"; // the game page itself is Thai
    const cb = ctx && ctx.onClose; ctx = null;
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) { try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    if (cb) cb();
    if (hooks.onClose) hooks.onClose();
  };
  Appx.hide = function () { if (root) { resumed = true; root.classList.remove("show"); root.innerHTML = ""; } }; // keeps state (used while the codex is open on top)
  Appx.isOpen = () => !!(root && root.classList.contains("show"));
  Appx.setHooks = (h) => { hooks = h || {}; };
  Appx.state = S;
  Appx.setLang = (l) => { S.lang = l === "en" ? "en" : "th"; try { localStorage.setItem(LS_LANG, S.lang); } catch (e) { /* ignore */ } };
  Appx.LS_LANG = LS_LANG;
  global.DigiAppx = Appx;
})(typeof window !== "undefined" ? window : globalThis);
