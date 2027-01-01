/* Digigirl v14 archetype DATA (pure data, one entry per line). Engine: js/arch.js. Design: notes/audit_v14/DESIGN_v14.md.
   Trait fields: g = trigger, e = effect, w = who, v/s/p/every/... = per-level arrays [LV1, LV2, LV3] (LV4 = LV3 x1.25), cap = cap in %, th = Thai text template.
   Triggers: S battle start | C own cast | AC ally cast | D own death | AD ally death | FD foe death | R own respawn | AR ally respawn | P periodic (p seconds)
             H every Nth basic shot | SB own shield broke | live (re-evaluated every 0.25 s) | W win | L loss | M merge | RG relic gained | RS round start | SL sell | O ongoing on board */
(function (global) {
  // Roles: E = enabler (opens the build), F = feeder (amplifies / links), P = payoff (turns the resource into power).
  const ROLES = { E: { th: "เปิดสาย", long: "ตัวเปิดสาย (Enabler)" }, F: { th: "ป้อน", long: "ตัวป้อน (Feeder)" }, P: { th: "เก็บผล", long: "ตัวเก็บผล (Payoff)" } };
  const ARCHS = [
    { id: "relic", th: "สาย Relic", color: "#ffd166", icon: "◆", res: "จำนวน Relic ในกระเป๋า", plan: "สะสม Relic แล้วให้ยูนิตเก็บผลเป็น POW / โล่ · ตัวเปิดสายคือหัวก๊อก Relic", counter: "ศัตรูที่จบไวก่อน Relic สะสมครบ · DG-102 Pixel ปลิดชีพ" },
    { id: "cd", th: "สายคูลดาวน์", color: "#7ee7ff", icon: "⏱", res: "CD ท่าเร็วถาวรของทีม", plan: "ซ้อน CD เร็วถาวรทุกไฟต์ แล้วแปลงเป็น POW / FR", counter: "พิษชะลอชาร์จท่า (DG-109 · DG-305) · ปิดท่า (DG-201)" },
    { id: "rev", th: "สายตายแล้วเกิด", color: "#c9a6ff", icon: "✚", res: "จำนวนครั้งที่ยูนิตตาย / เกิดใหม่", plan: "ให้เพื่อนตาย-ชุบ-เกิดใหม่เพื่อเรียกผลตอบแทน", counter: "ลดการฮีล/ชุบ (DG-202 ลดพลัง · Heal-cut) · ฆ่าตัวเก็บผลก่อน" },
    { id: "lux", th: "สายตัวแพง", color: "#ffb347", icon: "♛", res: "จำนวนเพื่อนระดับ 4 ขึ้นไป", plan: "ดันแรงก์ร้าน ตัดยูนิตถูกออกจากร้าน แล้วอัดยูนิตแพงให้ครบ", counter: "เริ่มช้า: โดนบุกตั้งแต่รอบต้น · ฐานแตกก่อนครบทีม" },
    { id: "lv3", th: "สายเลเวล 3", color: "#9dff8a", icon: "★", res: "จำนวนเพื่อน LV3 ขึ้นไป", plan: "รวมตัวถูกให้เป็น LV3 ไว เสริมให้ LV3 ทุกตัวแรงขึ้น", counter: "ยิงเร็วก่อน LV3 ครบ · ตัว LV3 ตายซ้ำ ๆ" },
    { id: "fire", th: "สายไฟ Burn", color: "#ff8a3c", icon: "♨", res: "Burn บนศัตรู", plan: "จุด Burn ให้ทั่วแล้วให้ไฟลามเป็นพลังโจมตี · ดีต่อฐาน", counter: "โล่ตัด Burn · ล้างสถานะ (DG-206)" },
    { id: "poison", th: "สายพิษ", color: "#8dff62", icon: "☣", res: "ศัตรูที่ติดพิษ", plan: "พิษสะสมทั้งไฟต์ไม่หมดเวลา (ไม่โดนฐาน) ยิ่งสู้นานยิ่งแรง", counter: "ล้างพิษ (DG-206) · จบไฟต์เร็วด้วยดาเมจใส่ฐาน" },
    { id: "boom", th: "สายระเบิด", color: "#ffe08a", icon: "✹", res: "จำนวนระเบิดและเป้ามาร์ก", plan: "มาร์ก-ระเบิดรัศมี ยิ่งศัตรูกองรวมยิ่งโดนหนัก", counter: "ศัตรูกระจายเลน · ตัวหลังฐานไม่โดนระเบิดปกติ" },
    { id: "shield", th: "สายโล่", color: "#8ecbff", icon: "⛨", res: "โล่ของทีม", plan: "ทับโล่ให้หนาแล้วเปลี่ยนโล่เป็นพลังโจมตี", counter: "ดาเมจต่อเนื่อง · Burn · ยิงรัวทะลุโล่" },
    { id: "eco", th: "สายเศรษฐกิจ/ขาย", color: "#f4d35e", icon: "¤", res: "ทองสะสมและจำนวนครั้งที่ขาย", plan: "เก็บทอง ขายต่อให้เกิดกำไร แล้วแปลงเป็นพลัง", counter: "ช่วงต้นอ่อนแอ · ถูกบุกก่อนทองงอก" },
    { id: "streak", th: "สายชนะติดกัน", color: "#ff6b9d", icon: "↯", res: "Streak ชนะติดต่อกัน", plan: "ชนะซ้ำเพื่อซ้อน Streak ยิ่งต่อยิ่งแรง · แพ้ครั้งเดียวรีเซ็ต", counter: "แพ้ครั้งเดียวสูญเสียทุกอย่าง · มีตัวกัน Streak (DG-202)" },
    { id: "myth", th: "มิธิก", color: "#ff5ad9", icon: "✦", res: "—", plan: "ระดับสูงสุด ไม่ขายในร้านปกติ", counter: "—" },
  ];
  const TRAITS = {
    // ---- RELIC
    "DG-102": { a: "relic", r: "E", t: [{ g: "W", e: "relic", s: [1, 1, 2], every: [2, 1, 1], th: "ชนะรอบ: ทุก {every} ชัยชนะ ได้ Relic ระดับ {s} สุ่ม 1 ชิ้น" }] },
    "DG-206": { a: "relic", r: "E", t: [{ g: "M", e: "relic", s: [1, 1, 2], th: "ขณะอยู่บนกระดาน เมื่อทีมรวมยูนิต: ได้ Relic ระดับ {s} สุ่ม 1 ชิ้น" }] },
    "DG-410": { a: "relic", r: "F", t: [{ g: "S", e: "res", key: "relic", v: [1, 2, 3], th: "เริ่มรบ: ยูนิตที่นับ Relic ของทีม นับเพิ่ม {v} ชิ้น" }] },
    "DG-402": { a: "relic", r: "P", t: [{ g: "BY", e: "permPowBuyLives", v: [1.5, 3, 6, 12], th: "ซื้อยูนิต: POW ตัวเอง +{v}% ถาวร ต่อชีวิตที่เสียไป" }] },
    "DG-601": { a: "relic", r: "P", t: [{ g: "RG", e: "permPow", w: "self", v: [1.5, 2.5, 4], th: "ได้ Relic ใหม่: POW ถาวร +{v}% ต่อชิ้น" }] },
    // ---- COOLDOWN
    "DG-104": { a: "cd", r: "E", t: [{ g: "S", e: "permHaste", w: "adj", v: [8, 16, 32], th: "เริ่มรบ: เพื่อนข้างเคียงได้ CD ท่าเร็ว +{v}% ถาวร" }] },
    "DG-207": { a: "cd", r: "E", t: [{ g: "W", e: "permHaste", w: "lane", v: [8, 16, 28], th: "ชนะรอบ: ตัวเองและเพื่อนเลนเดียวกันได้ CD ท่าเร็ว +{v}% ถาวร" }] },
    "DG-506": { a: "cd", r: "F", t: [{ g: "AC", e: "cdCut", w: "adjCaster", v: [0.75, 1.5, 3, 6], th: "เพื่อนข้างเคียงใช้ท่า: เธอชาร์จท่า +{v} วิ" }] },
    "DG-306": { a: "cd", r: "P", t: [{ g: "S", e: "powPer", per: "haste10", v: [6, 9, 13.5], th: "เริ่มรบ: POW +{v}% ต่อ CD เร็วถาวร 10% ของทีม" }] },
    "DG-510": { a: "cd", r: "P", t: [{ g: "C", e: "permPow", w: "self", v: [3, 4.5, 7], th: "ใช้ท่า: POW ถาวร +{v}%" }] },
    "DG-609": { a: "cd", r: "P", t: [{ g: "S", e: "frPer", per: "haste10", v: [6, 9, 13.5], th: "เริ่มรบ: FR +{v}% ต่อ CD ท่าเร็วถาวร 10% ที่ทีมสะสม" }] },
    // ---- REVIVE
    "DG-110": { a: "rev", r: "E", t: [{ g: "S", e: "sac", w: "adj", v: [60, 80, 100], th: "เริ่มรบ: เสียสละเพื่อนข้างเคียง 1 ตัว ตัวเองได้ POW +{v}% ไฟต์นี้" }] },
    "DG-208": { a: "rev", r: "E", t: [] },
    "DG-301": { a: "rev", r: "F", t: [{ g: "AD", e: "shieldAll", v: [6, 9, 13], th: "เพื่อนตาย: เพื่อนที่เหลือทุกตัวได้โล่ {v}% HP" }] },
    "DG-405": { a: "rev", r: "P", t: [{ g: "AD", e: "copyFallen", w: "self", v: [12, 24, 48, 96], th: "เพื่อนถูกน็อก: ได้ POW {v}% ของเพื่อนคนนั้น (ไฟต์นี้ สะสม)" }] },
    "DG-504": { a: "rev", r: "P", t: [] },
    "DG-610": { a: "rev", r: "P", t: [{ g: "R", e: "permPow", w: "self", v: [10, 15, 22], th: "ตัวเองเกิดใหม่: POW ถาวร +{v}% และได้โล่ 20% HP" }] },
    // ---- EXPENSIVE
    "DG-107": { a: "lux", r: "E", t: [{ g: "O", e: "rank", v: [1, 1, 2], th: "ขณะอยู่บนกระดาน: แรงก์ร้านค้า +{v}" }] },
    "DG-310": { a: "lux", r: "E", t: [{ g: "O", e: "noTier", v: [1, 1, 2], th: "ขณะอยู่บนกระดาน: ร้านไม่ขายยูนิตระดับ {v} ลงไป" }] },
    "DG-409": { a: "lux", r: "F", t: [{ g: "S", e: "res", key: "lux", v: [1, 2, 3], th: "เริ่มรบ: ยูนิตที่นับเพื่อนระดับ 4 ขึ้นไป นับเพิ่ม {v} ตัว" }] },
    "DG-505": { a: "lux", r: "P", t: [{ g: "S", e: "powPer", per: "ally4", v: [6, 9, 12], th: "เริ่มรบ: POW +{v}% ต่อเพื่อนระดับ 4 ขึ้นไป" }] },
    "DG-603": { a: "lux", r: "P", t: [{ g: "S", e: "shieldPer", per: "ally5", v: [5, 7, 10], th: "เริ่มรบ: ทั้งทีมได้โล่ {v}% HP ต่อเพื่อนระดับ 5 ขึ้นไป" }] },
    // ---- LEVEL 3
    "DG-101": { a: "lv3", r: "E", t: [{ g: "O", e: "fastMerge", v: [1, 1, 1], th: "รวม 2 ตัวต่อขั้น ไม่มีเลเวลสูงสุด · LV4+: HP/POW ×2.05 ต่อเลเวล โล่ของท่า ×2" }] },
    "DG-307": { a: "lv3", r: "E", t: [{ g: "BY", e: "permPowBuyType", v: [4, 8, 16, 32], th: "ซื้อยูนิตธาตุธรรมดา: ตัวเองได้ POW +{v}% ถาวร" }] },
    "DG-407": { a: "lv3", r: "F", t: [{ g: "S", e: "res", key: "lv3", v: [1, 2, 3], th: "เริ่มรบ: ยูนิตที่นับเพื่อน LV3 นับเพื่อน LV2 เป็น LV3 เพิ่ม {v} ตัว" }] },
    "DG-401": { a: "lv3", r: "P", t: [{ g: "S", e: "permLv3", v: [2.5, 4, 6], /* v15 balance: [4,6,9] cap 60 */ th: "เริ่มรบ: ยูนิต LV3 ขึ้นไปของทีมได้ POW/HP ถาวร +{v}%" }] },
    "DG-606": { a: "lv3", r: "P", t: [{ g: "AC", e: "shotLow", w: "lv3caster", v: [60, 80, 110], th: "เพื่อน LV3 ขึ้นไปใช้ท่า: ยิงเสริม {v}% POW ใส่ศัตรูที่ HP น้อยสุด" }] },
    "DG-502": { a: "lv3", r: "P", t: [] },
    // ---- FIRE
    "DG-103": { a: "fire", r: "E", t: [{ g: "C", e: "shieldStack", v: [4, 8, 16, 32], th: "ใช้ท่า: ได้โล่ {v}% ของ HP ซ้อนเพิ่มไปจนจบไฟต์" }] },
    "DG-108": { a: "fire", r: "E", t: [{ g: "S", e: "hasteFire", v: [6, 12, 24, 48], th: "เริ่มรบ: CD ท่าเร็ว +{v}% ต่อเพื่อนธาตุไฟ 1 ตัว (ไฟต์นี้)" }] },
    "DG-205": { a: "fire", r: "F", t: [{ g: "AD", e: "permBurnKO", v: [0.6, 1.2, 2.4, 4.8], th: "ตัวเองหรือเพื่อนถูกน็อก: Burn ที่ใส่แรงขึ้น {v}% ถาวร" }] },
    "DG-302": { a: "fire", r: "P", t: [{ g: "live", e: "powPer", per: "foeBurning", v: [18.2, 24.7, 33.8], th: "ขณะสู้: POW +{v}% ต่อศัตรูที่ไหม้ (รวมฐาน)" }] },
    "DG-607": { a: "fire", r: "P", t: [{ g: "AC", e: "hasteCaster", v: [2, 4, 8, 16], th: "เพื่อนธาตุไฟตัวอื่นใช้ท่า: ตัวนั้น CD ท่าเร็ว +{v}% ไฟต์นี้ (ซ้อนได้)" }] },
    // ---- POISON
    "DG-105": { a: "poison", r: "E", t: [{ g: "S", e: "permPoison", v: [4, 8, 16, 32], th: "เริ่มรบ: พิษที่เธอใส่แรงขึ้น {v}% ถาวร" }] },
    "DG-201": { a: "poison", r: "E", t: [{ g: "D", e: "lvBonusKO", v: [0.04, 0.08, 0.16, 0.32], th: "ถูกน็อก: เลเวล +{v} ถาวร ไม่มีเลเวลสูงสุด · LV4+: HP/POW ×2.05 ต่อเลเวล ท่า ×2" }] },
    "DG-305": { a: "poison", r: "F", t: [{ g: "AC", e: "catchCast", w: "adjPoison", gate: [6, 3, 1.5, 0.75], v: [6, 3, 1.5, 0.75], th: "เพื่อนธาตุพิษข้างเคียงใช้ท่า: เธอใช้ท่าฟรี ไม่เสีย CD (ห่างกัน {gate} วิ)" }] },
    "DG-404": { a: "poison", r: "P", t: [{ g: "live", e: "powPer", per: "foePoisoned", v: [30, 40, 52], th: "ขณะสู้: POW +{v}% ต่อศัตรูที่ติดพิษ" }] },
    "DG-503": { a: "poison", r: "P", t: [{ g: "AK", e: "permPowKO", w: "self", v: [0.7, 1.4, 2.8, 5.6], th: "ใครถูกน็อกก็ตาม (ทั้งสองฝั่ง): POW +{v}% ถาวร" }] },
    "DG-604": { a: "poison", r: "P", t: [{ g: "live", e: "frPer", per: "foePoisoned", v: [20, 28, 38], th: "ขณะสู้: FR +{v}% ต่อศัตรูที่ติดพิษ 1 ตัว" }, { g: "PO", e: "chargeOnPoison", v: [3, 6, 12, 24], th: "เพื่อนใส่พิษให้ศัตรู: เธอชาร์จท่า {v}% ของ CD เต็ม (พิษของเธอเองไม่นับ)" }] },
    // ---- EXPLOSION
    "DG-106": { a: "boom", r: "E", t: [{ g: "C", e: "boomNear", v: [60, 90, 130], th: "ใช้ท่า: ระเบิดรัศมี 2 ม. ใส่ศัตรูใกล้สุด {v}% POW" }] },
    "DG-203": { a: "boom", r: "E", t: [{ g: "D", e: "permRepeat", v: [3, 6, 12, 24], th: "ถูกน็อก: ท่าซ้ำฟรีสะสม +{v}% ถาวร (ครบ 100% = ซ้ำ 1 ครั้ง)" }] },
    "DG-303": { a: "boom", r: "F", t: [{ g: "W", e: "permHpCheap", v: [6, 12, 24, 48], th: "ชนะรอบ: ตัวเองและยูนิตระดับ 1-2 ได้ HP +{v}% ถาวร" }] },
    "DG-406": { a: "boom", r: "P", t: [{ g: "live", e: "powPer", per: "foeMarked", v: [10, 14, 20], th: "ขณะสู้: POW +{v}% ต่อศัตรูที่ทีมเรามาร์ก 1 ตัว" }] },
    "DG-509": { a: "boom", r: "P", t: [] },
    "DG-605": { a: "boom", r: "P", t: [{ g: "S", e: "echoAnchor", v: [25, 50, 100, 200], th: "เพื่อนที่อยู่ข้างหลังติดกัน: โบนัสความสามารถติดตัวแรงขึ้น {v}% (ไม่รวมชาร์จและของถาวร)" }] },
    // ---- SHIELD
    "DG-109": { a: "shield", r: "E", t: [{ g: "S", e: "shieldSelfAdj", v: [5, 14, 28], /* v16 fair duel: 5/7/10 -> 5/14/28 (2 x LV1 shield each other; LV2 alone lost) */ th: "เริ่มรบ: ตัวเองและเพื่อนข้างเคียงได้โล่ {v}% ของ HP" }] },
    "DG-209": { a: "shield", r: "E", t: [{ g: "S", e: "firstLife", pow: [40, 80, 160, 320], hp: [20, 40, 80, 160], dec: [16, 8, 4, 2], v: [40, 80, 160, 320], th: "ชีวิตแรก: POW +{v}% HP +{hp}% จนถูกน็อก · เกิดใหม่แต่ละครั้งอ่อนลง {dec}%" }] },
    "DG-308": { a: "shield", r: "F", t: [{ g: "S", e: "res", key: "shieldMult", v: [8, 12, 17], th: "เริ่มรบ: โล่ทุกชนิดของทีมแข็งขึ้น +{v}%" }] },
    "DG-501": { a: "shield", r: "P", t: [{ g: "live", e: "powPer", per: "allyShielded", v: [3, 5, 7], th: "ขณะสู้: POW +{v}% ต่อเพื่อนที่มีโล่อยู่ 1 ตัว" }] },
    "DG-602": { a: "shield", r: "P", t: [{ g: "C", e: "shieldTopAdj", v: [8, 16, 32, 64], th: "ใช้ท่า: เพื่อนข้างเคียงเติมโล่ให้ถึง {v}% HP สูงสุด" }] },
    // ---- ECONOMY / SELL
    "DG-204": { a: "eco", r: "E", t: [{ g: "L", e: "replayWin", v: [1, 2, 4, 8], th: "แพ้รอบ: ผลชนะรอบของเพื่อนข้างเคียงทำงาน {v} ครั้ง (ไม่นับชนะ)" }] },
    "DG-210": { a: "eco", r: "E", t: [{ g: "SL", e: "gold", v: [1, 1, 2], th: "ขายยูนิตตัวอื่น: ได้ทองเพิ่ม +{v}" }] },
    "DG-309": { a: "eco", r: "F", t: [{ g: "RS", e: "sellGrow", v: [1, 1, 2], th: "เริ่มรอบ: มูลค่าขายของตัวนี้ +{v} ทอง" }] },
    "DG-508": { a: "eco", r: "P", t: [{ g: "S", e: "powPer", per: "gold10", v: [16, 22, 30], th: "เริ่มรบ: POW +{v}% ต่อทองที่ถืออยู่ทุก 10" }] },
    "DG-608": { a: "eco", r: "P", t: [{ g: "SL", e: "permPow", w: "self", v: [22, 30, 40], th: "ขายยูนิต: ตัวเองได้ POW ถาวร +{v}%" }] },
    // ---- WIN STREAK
    "DG-202": { a: "streak", r: "E", t: [{ g: "W", e: "lvBonusWin", v: [0.10, 0.20, 0.40, 0.80], th: "ชนะรอบ: เลเวล +{v} ถาวร ไม่มีเลเวลสูงสุด · LV4+: HP/POW ×2.05 ต่อเลเวล ท่า ×2" }] },
    "DG-304": { a: "streak", r: "E", t: [{ g: "W", e: "permPowTeam", v: [4, 5, 7], th: "ชนะรอบ: ทั้งทีมบนกระดาน POW ถาวร +{v}%" }] },
    "DG-408": { a: "streak", r: "F", t: [{ g: "W", e: "streakExtra", v: [3, 2, 1], th: "ชนะรอบ: ทุก {v} ครั้งที่ชนะ Streak เพิ่มอีก 1" }] },
    "DG-403": { a: "streak", r: "P", t: [{ g: "S", e: "powPer", per: "streak", v: [11, 16, 22], th: "เริ่มรบ: POW +{v}% ต่อ Streak ที่ชนะติดกัน" }] },
    "DG-507": { a: "streak", r: "P", t: [{ g: "T", e: "repeatTime", every: 5, v: [4, 8, 16, 32], th: "ทุก {every} วิ: โอกาสซ้ำท่าฟรี +{v}% (ไฟต์นี้ ครบ 100% ซ้ำ 1 ครั้ง)" }] },
    // ---- MYTHIC (tier 7: never in normal shop odds)
    "DG-701": { a: "myth", r: "P", t: [{ g: "S", e: "copyFoe", v: [60, 70, 80], th: "เริ่มรบ: ก๊อป POW และ HP {v}% ของศัตรูที่ POW สูงสุดมาเป็นของตัวเอง ไฟต์นี้" }] },
    "DG-702": { a: "myth", r: "E", t: [{ g: "S", e: "mythRelic", v: [1, 2, 3], th: "เริ่มรบ: ทุกเพื่อนระดับ 5 ขึ้นไป 1 ตัว (สูงสุด {v}) ให้ Relic ระดับ 4 สุ่ม 1 ชิ้น" }] },
    "DG-703": { a: "myth", r: "F", t: [{ g: "AC", e: "multicast", w: "adjCaster", v: [1, 1, 1], th: "เพื่อนข้างเคียงใช้ท่า: ซ้ำฟรี 1 ครั้ง (คูล 4 วิ) · เริ่มรบ: ข้างเคียง CD เร็ว +20% ถาวร" }] },
    "DG-704": { a: "myth", r: "E", t: [{ g: "AD", e: "mythRevive", v: [50, 65, 80], th: "เพื่อนถูกน็อก: ชุบทันที HP {v}% (1 ครั้งต่อตัว) · ตัวเองถูกน็อกครั้งแรก: ชุบ POW +50%" }] },
    "DG-705": { a: "myth", r: "P", t: [{ g: "P", e: "mythPoison", p: [3, 3, 3], v: [1, 1, 2], th: "ทุก {p} วิ: ศัตรูทุกตัวติดพิษ +{v} ชั้น · พิษของทีมแรงขึ้น 50% ขณะเธอยังอยู่" }] },
    "DG-706": { a: "myth", r: "P", t: [{ g: "C", e: "mythDetonate", v: [100, 140, 200], th: "ใช้ท่า: ระเบิดทุกศัตรู ลูกละ {v}% POW หารครึ่งจำนวนศัตรู (ต่ำสุด 1) · รัศมีระเบิดทีม +40%" }] },
  };
  // Value lookup by level (LV4 = LV3 x 1.25 on numbers).
  function lv(arr, level) {
    if (!Array.isArray(arr)) return arr;
    if ((level || 1) >= 4 && arr.length >= 4) return arr[3]; // v17: a 4-value array carries its own LV4 value (DG-506 charge seconds)
    const i = Math.max(1, Math.min(3, level || 1)) - 1;
    const x = arr[i];
    return (level || 1) >= 4 && typeof x === "number" ? Math.round(x * 125) / 100 : x;
  }
  const FMT = (x) => (typeof x === "number" ? String(Math.round(x * 100) / 100) : String(x));
  // text(trait, level): level given -> that level's numbers; otherwise "a/b/c".
  function text(tr, level) {
    let th = tr.th;
    if (Array.isArray(th)) th = th[Math.max(1, Math.min(3, level || 1)) - 1];
    return th.replace(/\{(\w+)\}/g, (m, k) => {
      const x = tr[k];
      if (x === undefined) return m;
      if (!Array.isArray(x)) return FMT(x);
      if (level) return FMT(lv(x, level));
      const a = x.slice(0, 3).map(FMT);
      return a[0] === a[1] && a[1] === a[2] ? a[0] : a.join("/");
    });
  }
  global.DigiArchData = { ROLES, ARCHS, TRAITS, lv, text };
})(typeof window !== "undefined" ? window : globalThis);
