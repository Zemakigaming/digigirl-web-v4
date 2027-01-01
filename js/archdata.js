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
    "DG-102": { a: "relic", r: "E", t: [{ g: "W", e: "relic", s: [1, 1, 2], every: [2, 1, 1], th: "ชนะรอบ: ได้ Relic ระดับ {s} สุ่ม 1 ชิ้น (ทุก {every} ชัยชนะ)" }] },
    "DG-206": { a: "relic", r: "E", t: [{ g: "M", e: "relic", s: [1, 1, 2], th: "ทีมรวมยูนิตสำเร็จ (ตัวไหนก็ได้): ได้ Relic ระดับ {s} สุ่มเพิ่ม 1 ชิ้น" }] },
    "DG-410": { a: "relic", r: "F", t: [{ g: "S", e: "res", key: "relic", v: [1, 2, 3], th: "เริ่มรบ: ทีมนับเหมือนมี Relic เพิ่ม {v} ชิ้น (ให้ยูนิตสาย Relic เก็บผล)" }] },
    "DG-402": { a: "relic", r: "P", t: [{ g: "S", e: "powPer", per: "relic", v: [2.5, 3.5, 5], cap: 60, th: "เริ่มรบ: POW +{v}% ต่อ Relic 1 ชิ้นในกระเป๋า (สูงสุด +{cap}%)" }] },
    "DG-601": { a: "relic", r: "P", t: [{ g: "RG", e: "permPow", w: "self", v: [1.5, 2.5, 4], cap: 60, th: "ได้ Relic ใหม่: POW ถาวร +{v}% (สูงสุด +{cap}%)" }] },
    // ---- COOLDOWN
    "DG-104": { a: "cd", r: "E", t: [{ g: "S", e: "permHaste", w: "adj", v: [10, 20, 40], th: "เริ่มรบ: เพื่อนข้างเคียงได้ CD ท่าเร็ว +{v}% ถาวร" }] },
    "DG-207": { a: "cd", r: "E", t: [{ g: "W", e: "permHaste", w: "lane", v: [10, 20, 35], th: "ชนะรอบ: ตัวเองและเพื่อนเลนเดียวกันได้ CD ท่าเร็ว +{v}% ถาวร" }] },
    "DG-506": { a: "cd", r: "F", t: [{ g: "AC", e: "cdCut", w: "adjCaster", v: [1, 2, 4], th: "เพื่อนใช้ท่า: เพื่อนข้างเคียงผู้ใช้ท่าได้ชาร์จท่า +{v} วิ" }] },
    "DG-306": { a: "cd", r: "P", t: [{ g: "S", e: "powPer", per: "haste10", v: [8, 12, 18], cap: 150, th: "เริ่มรบ: POW +{v}% ต่อ CD เร็วถาวร 10% ที่ทีมสะสม (สูงสุด +{cap}%)" }] },
    "DG-510": { a: "cd", r: "P", t: [{ g: "C", e: "permPow", w: "self", v: [4, 6, 9], cap: 120, th: "ใช้ท่า: POW ถาวร +{v}% (สูงสุด +{cap}%)" }] },
    "DG-609": { a: "cd", r: "P", t: [{ g: "S", e: "frPer", per: "haste10", v: [8, 12, 18], cap: 120, th: "เริ่มรบ: FR +{v}% ต่อ CD เร็วถาวร 10% ที่ทีมสะสม (สูงสุด +{cap}%)" }] },
    // ---- REVIVE
    "DG-110": { a: "rev", r: "E", t: [{ g: "S", e: "sac", w: "adj", v: [60, 80, 100], th: "เริ่มรบ: เสียสละเพื่อนข้างเคียง 1 ตัว (ตายทันที เกิดใหม่ตาม CD เกิด) ตัวเองได้ POW +{v}% ไฟต์นี้" }] },
    "DG-208": { a: "rev", r: "E", t: [{ g: "P", e: "revive", p: [9, 7, 5], v: [40, 55, 75], th: "ทุก {p} วิ: ชุบเพื่อนที่ตายอยู่ 1 ตัวทันที ได้ HP {v}%" }] },
    "DG-301": { a: "rev", r: "F", t: [{ g: "AD", e: "shieldAll", v: [6, 9, 13], th: "เพื่อนตาย: เพื่อนที่เหลือทุกตัวได้โล่ {v}% HP" }] },
    "DG-405": { a: "rev", r: "P", t: [{ g: "AD", e: "powStack", w: "self", v: [12, 17, 24], cap: 6, th: "เพื่อนตาย: POW +{v}% ซ้อนได้ {cap} ครั้ง และแนวหน้าศัตรูติด Burn +1" }] },
    "DG-504": { a: "rev", r: "P", t: [{ g: "AR", e: "boomAlly", v: [120, 165, 230], th: "เพื่อนเกิดใหม่: ระเบิด {v}% POW รอบตัวเพื่อน (รัศมี 2.4 ม.)" }] },
    "DG-610": { a: "rev", r: "P", t: [{ g: "R", e: "permPow", w: "self", v: [10, 15, 22], cap: 90, th: "ตัวเองเกิดใหม่: POW ถาวร +{v}% (สูงสุด +{cap}%) และได้โล่ 20% HP" }] },
    // ---- EXPENSIVE
    "DG-107": { a: "lux", r: "E", t: [{ g: "O", e: "rank", v: [1, 1, 2], th: "ขณะอยู่บนกระดาน: แรงก์ร้านค้า +{v}" }] },
    "DG-310": { a: "lux", r: "E", t: [{ g: "O", e: "noTier", v: [1, 1, 2], th: ["ขณะอยู่บนกระดาน: ร้านไม่ขายยูนิตระดับ 1", "ขณะอยู่บนกระดาน: ร้านไม่ขายยูนิตระดับ 1", "ขณะอยู่บนกระดาน: ร้านไม่ขายยูนิตระดับ 1–2"] }] },
    "DG-409": { a: "lux", r: "F", t: [{ g: "S", e: "res", key: "lux", v: [1, 2, 3], th: "เริ่มรบ: สายตัวแพงนับเพื่อนระดับ 4+ เพิ่ม {v} ตัวทั้งทีม" }] },
    "DG-505": { a: "lux", r: "P", t: [{ g: "S", e: "powPer", per: "ally4", v: [6, 9, 12], cap: 60, th: "เริ่มรบ: POW +{v}% ต่อเพื่อนระดับ 4 ขึ้นไป (สูงสุด +{cap}%)" }] },
    "DG-603": { a: "lux", r: "P", t: [{ g: "S", e: "shieldPer", per: "ally5", v: [5, 7, 10], cap: 40, th: "เริ่มรบ: ทีมได้โล่ {v}% HP ต่อเพื่อนระดับ 5 ขึ้นไป (สูงสุด {cap}%)" }] },
    // ---- LEVEL 3
    "DG-101": { a: "lv3", r: "E", t: [{ g: "O", e: "fastMerge", v: [1, 1, 1], th: "ตัวนี้รวมเลเวลด้วย 2 ตัวต่อขั้น (LV2 ใช้ 2 ตัว · LV3 ใช้ LV2 2 ตัว)" }] },
    "DG-307": { a: "lv3", r: "E", t: [{ g: "S", e: "lvUp", w: "ahead", v: [1, 1, 2], maxTier: 2 /* v16 fair duel: was 3, so 2 x LV1 DG-307 lifted each other to LV2 + LV1 and beat one LV2 */, /* v16 lv3 outlier: lifting a fresh tier 4-7 buy to LV2 every fight was the cause (notes/audit_v16/lv3_ablate/) */ th: ["เริ่มรบ: เพื่อนระดับ 1-2 ด้านหน้า 1 ตัวในเลนเดียวกัน +1 เลเวลไฟต์นี้ (ไม่เกิน LV2)", "เริ่มรบ: เพื่อนระดับ 1-2 ด้านหน้า 1 ตัวในเลนเดียวกัน +1 เลเวลไฟต์นี้ (ไม่เกิน LV2)", "เริ่มรบ: เพื่อนระดับ 1-2 ด้านหน้า 2 ตัวในเลนเดียวกัน +1 เลเวลไฟต์นี้ (ไม่เกิน LV2)"] }] },
    "DG-407": { a: "lv3", r: "F", t: [{ g: "S", e: "res", key: "lv3", v: [1, 2, 3], th: "เริ่มรบ: สายเลเวล 3 นับเพื่อน LV2 เป็น LV3 เพิ่ม {v} ตัว" }] },
    "DG-401": { a: "lv3", r: "P", t: [{ g: "S", e: "permLv3", v: [3, 5, 7], cap: 45, /* v15 balance: [4,6,9] cap 60 */ th: "เริ่มรบ: เพื่อน LV3 ขึ้นไปทุกตัวได้ POW และ HP ถาวร +{v}% (สูงสุด +{cap}%)" }] },
    "DG-606": { a: "lv3", r: "P", t: [{ g: "AC", e: "shotLow", w: "lv3caster", v: [60, 80, 110], th: "เพื่อน LV3 ขึ้นไปใช้ท่า: ยิงเสริม {v}% POW ใส่ศัตรูเลือดน้อยสุด" }] },
    "DG-502": { a: "lv3", r: "P", t: [{ g: "S", e: "powPer", per: "lv3", v: [10, 13, 18], cap: 55, /* v15 balance: [12,16,22] cap 70 */ th: "เริ่มรบ: POW +{v}% ต่อเพื่อน LV3 ขึ้นไป (สูงสุด +{cap}%)" }] },
    // ---- FIRE
    "DG-103": { a: "fire", r: "E", t: [{ g: "C", e: "burnLane", v: [1, 2, 3], th: "ใช้ท่า: ศัตรูในเลนเดียวกันติด Burn +{v} ชั้น" }] },
    "DG-108": { a: "fire", r: "E", t: [{ g: "AC", e: "burnBurning", v: [2, 3, 4], th: "เพื่อนใช้ท่า: ศัตรูที่ไหม้อยู่ (เลือดน้อยสุด) ติด Burn +{v} ชั้น" }] },
    "DG-205": { a: "fire", r: "F", t: [{ g: "S", e: "res", key: "burnSlow", v: [20, 30, 45], th: "เริ่มรบ: Burn ที่ทีมใส่ลดช้าลง {v}%" }] },
    "DG-302": { a: "fire", r: "P", t: [{ g: "live", e: "powPer", per: "foeBurning", v: [18.2, 24.7, 33.8], cap: 91, th: "ขณะสู้: POW +{v}% ต่อศัตรูที่ไหม้อยู่ 1 ตัว รวมฐาน (สูงสุด +{cap}%)" }] },
    "DG-607": { a: "fire", r: "P", t: [{ g: "FD", e: "boomBurning", v: [170, 230, 300], th: "ศัตรูที่ไหม้ตาย: ระเบิดไฟ {v}% POW รอบศพ (รัศมี 2.2 ม.) และติด Burn" }] },
    // ---- POISON
    "DG-105": { a: "poison", r: "E", t: [{ g: "C", e: "poisonLane", v: [3, 4, 5], th: "ใช้ท่า: ศัตรูที่ติดพิษในเลนได้พิษ +{v} ชั้น" }] },
    "DG-201": { a: "poison", r: "E", t: [{ g: "S", e: "startPoison", v: [2, 3, 4], th: "เริ่มรบ: ศัตรูแนวหน้าทุกตัวติดพิษ {v} ชั้น" }] },
    "DG-305": { a: "poison", r: "F", t: [{ g: "P", e: "poisonAll", p: [4, 4, 4], v: [2, 2, 3], th: "ทุก {p} วิ: ศัตรูทุกตัวที่ติดพิษได้พิษ +{v} ชั้น" }] },
    "DG-404": { a: "poison", r: "P", t: [{ g: "live", e: "powPer", per: "foePoisoned", v: [30, 40, 52], cap: 160, th: "ขณะสู้: POW +{v}% ต่อศัตรูที่ติดพิษ 1 ตัว (สูงสุด +{cap}%)" }] },
    "DG-503": { a: "poison", r: "P", t: [{ g: "FD", e: "permPowIfPoison", w: "self", v: [6, 8.4, 11], cap: 110, th: "ศัตรูที่ติดพิษตาย: POW ถาวร +{v}% (สูงสุด +{cap}%)" }] },
    "DG-604": { a: "poison", r: "P", t: [{ g: "live", e: "frPer", per: "foePoisoned", v: [20, 28, 38], cap: 130, th: "ขณะสู้: FR +{v}% ต่อศัตรูที่ติดพิษ 1 ตัว (สูงสุด +{cap}%)" }] },
    // ---- EXPLOSION
    "DG-106": { a: "boom", r: "E", t: [{ g: "C", e: "boomNear", v: [60, 90, 130], th: "ใช้ท่า: ระเบิดรัศมี 2 ม. ใส่ศัตรูใกล้สุด {v}% POW" }] },
    "DG-203": { a: "boom", r: "E", t: [{ g: "H", e: "boomTarget", every: [4, 4, 4], v: [50, 70, 100], th: "ยิงปกติครบทุก {every} นัด: ระเบิดรัศมี 1.8 ม. {v}% POW ที่เป้า" }] },
    "DG-303": { a: "boom", r: "F", t: [{ g: "S", e: "res", key: "boomR", v: [20, 30, 45], th: "เริ่มรบ: รัศมีระเบิดของทีม +{v}%" }] },
    "DG-406": { a: "boom", r: "P", t: [{ g: "live", e: "powPer", per: "foeMarked", v: [10, 14, 20], cap: 60, th: "ขณะสู้: POW +{v}% ต่อศัตรูที่ถูกมาร์ก 1 ตัว (สูงสุด +{cap}%)" }] },
    "DG-509": { a: "boom", r: "P", t: [{ g: "BN", e: "boomAll", n: [6, 6, 6], v: [70, 100, 150], th: "ทุกครั้งที่ทีมระเบิดครบ {n} ลูก: ระเบิดใหญ่ใส่ศัตรูทุกตัว {v}% POW" }] },
    "DG-605": { a: "boom", r: "P", t: [{ g: "FD", e: "teamPowStackMarked", v: [3, 4, 6], cap: 5, th: "ศัตรูที่ถูกมาร์กตาย: ทีมทุกตัว POW +{v}% ซ้อนได้ {cap} ครั้ง" }] },
    // ---- SHIELD
    "DG-109": { a: "shield", r: "E", t: [{ g: "S", e: "shieldSelfAdj", v: [5, 14, 28], /* v16 fair duel: 5/7/10 -> 5/14/28 (2 x LV1 shield each other; LV2 alone lost) */ th: "เริ่มรบ: ตัวเองและเพื่อนข้างเคียงได้โล่ {v}% HP" }] },
    "DG-209": { a: "shield", r: "E", t: [{ g: "C", e: "shieldFront", v: [3, 4, 6], th: "ใช้ท่า: เพื่อนแนวหน้าที่ยังไม่มีโล่ได้โล่ {v}% HP" }] },
    "DG-308": { a: "shield", r: "F", t: [{ g: "S", e: "res", key: "shieldMult", v: [8, 12, 17], th: "เริ่มรบ: โล่ทุกชนิดของทีมแข็งขึ้น +{v}%" }] },
    "DG-501": { a: "shield", r: "P", t: [{ g: "live", e: "powPer", per: "allyShielded", v: [3, 5, 7], cap: 35, th: "ขณะสู้: POW +{v}% ต่อเพื่อนที่มีโล่อยู่ 1 ตัว (สูงสุด +{cap}%)" }] },
    "DG-602": { a: "shield", r: "P", t: [{ g: "SB", e: "burnFoes", v: [1, 2, 3], th: "โล่ตัวเองแตก: ศัตรูทุกตัวติด Burn +{v} ชั้น และได้โล่ใหม่ 10% (คูล 4 วิ)" }] },
    // ---- ECONOMY / SELL
    "DG-204": { a: "eco", r: "E", t: [{ g: "RS", e: "gold", v: [4, 5, 6], th: "เริ่มรอบ: ได้ทอง +{v}" }] },
    "DG-210": { a: "eco", r: "E", t: [{ g: "SL", e: "gold", v: [2, 2, 3], th: "ขายยูนิตตัวอื่น: ได้ทองเพิ่ม +{v}" }] },
    "DG-309": { a: "eco", r: "F", t: [{ g: "RS", e: "sellGrow", v: [1, 1, 2], th: "เริ่มรอบ: มูลค่าขายของตัวนี้ +{v} ทอง (สะสม สูงสุด +12)" }] },
    "DG-508": { a: "eco", r: "P", t: [{ g: "S", e: "powPer", per: "gold10", v: [24, 32, 44], cap: 220, th: "เริ่มรบ: POW +{v}% ต่อทองที่ถืออยู่ 10 (สูงสุด +{cap}%)" }] },
    "DG-608": { a: "eco", r: "P", t: [{ g: "SL", e: "permPow", w: "self", v: [22, 30, 40], cap: 220, th: "ขายยูนิต: POW ถาวร +{v}% (สูงสุด +{cap}%)" }] },
    // ---- WIN STREAK
    "DG-202": { a: "streak", r: "E", t: [{ g: "L", e: "streakKeep", v: [1, 2, 3], th: "แพ้รอบ: Streak ไม่รีเซ็ต (กันได้ {v} ครั้งต่อรัน)" }] },
    "DG-304": { a: "streak", r: "E", t: [{ g: "W", e: "permPowTeam", v: [4, 5, 7], cap: 45, th: "ชนะรอบ: ทั้งทีม POW ถาวร +{v}% (สูงสุด +{cap}%)" }] },
    "DG-408": { a: "streak", r: "F", t: [{ g: "W", e: "streakExtra", v: [3, 2, 1], th: "ชนะรอบ: ทุก {v} ชัยชนะได้ Streak เพิ่ม +1" }] },
    "DG-403": { a: "streak", r: "P", t: [{ g: "S", e: "powPer", per: "streak", v: [11, 16, 22], cap: 100, th: "เริ่มรบ: POW +{v}% ต่อ Streak ที่ชนะติดกัน (สูงสุด +{cap}%)" }] },
    "DG-507": { a: "streak", r: "P", t: [{ g: "S", e: "hpPer", per: "streak", v: [11, 16, 22], cap: 100, th: "เริ่มรบ: HP +{v}% ต่อ Streak (สูงสุด +{cap}%) และถ้า Streak ≥ 3 ชาร์จท่า 30%" }] },
    // ---- MYTHIC (tier 7: never in normal shop odds)
    "DG-701": { a: "myth", r: "P", t: [{ g: "S", e: "copyFoe", v: [60, 70, 80], th: "เริ่มรบ: ก๊อป POW และ HP {v}% ของศัตรูที่แรงที่สุดมาเป็นของตัวเองไฟต์นี้ (ชนะแล้ว POW ถาวร +3%) (ปรับตามเลเวลของตัวเอง)" }] },
    "DG-702": { a: "myth", r: "E", t: [{ g: "S", e: "mythRelic", v: [1, 2, 3], th: "เริ่มรบ: ต่อเพื่อนระดับ 5 ขึ้นไป 1 ตัว (สูงสุด {v}) ได้ Relic ระดับ 4 สุ่ม 1 ชิ้นเข้ากระเป๋า" }] },
    "DG-703": { a: "myth", r: "F", t: [{ g: "AC", e: "multicast", w: "adjCaster", v: [1, 1, 1], th: "เพื่อนข้างเคียงใช้ท่า: ท่านั้นทำงานซ้ำฟรีอีก 1 ครั้ง (คูล 4 วิ) · เริ่มรบ: เพื่อนข้างเคียง CD เร็ว +20% ถาวร" }] },
    "DG-704": { a: "myth", r: "E", t: [{ g: "AD", e: "mythRevive", v: [50, 65, 80], th: "เพื่อนตาย: ชุบเพื่อนตัวนั้นทันที HP {v}% (1 ครั้งต่อตัวต่อไฟต์) · ตัวเองตายครั้งแรก: ชุบทันที POW +50%" }] },
    "DG-705": { a: "myth", r: "P", t: [{ g: "P", e: "mythPoison", p: [3, 3, 3], v: [1, 1, 2], th: "ทุก {p} วิ: ศัตรูทุกตัวติดพิษ +{v} ชั้น · ขณะเธอมีชีวิต พิษของทีมแรงขึ้น 50%" }] },
    "DG-706": { a: "myth", r: "P", t: [{ g: "C", e: "mythDetonate", v: [100, 140, 200], th: "ใช้ท่า: มาร์กศัตรูทุกตัว แล้วระเบิดทุกเป้าที่ถูกมาร์ก {v}% POW รัศมี 3 ม. · รัศมีระเบิดของทีม +40%" }] },
  };
  // Value lookup by level (LV4 = LV3 x 1.25 on numbers).
  function lv(arr, level) {
    if (!Array.isArray(arr)) return arr;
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
      const a = x.map(FMT);
      return a[0] === a[1] && a[1] === a[2] ? a[0] : a.join("/");
    });
  }
  global.DigiArchData = { ROLES, ARCHS, TRAITS, lv, text };
})(typeof window !== "undefined" ? window : globalThis);
