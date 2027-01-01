/* Digigirl v14 run DATA (pure data, one entry per line): shop rank odds, commanders, events, progression ladder. Logic: js/run.js, js/meta.js. */
(function (global) {
  // Shop rank -> odds for tier 1..6 (rank = round + bonuses). Mythic (tier 7) is NOT in this table. Rows sum to 100. Shape follows research §6 (Batomon monster-pool table).
  const RANK_ODDS = [
    [100, 0, 0, 0, 0, 0],   // rank 1
    [90, 10, 0, 0, 0, 0],   // 2
    [75, 25, 0, 0, 0, 0],   // 3
    [67, 30, 3, 0, 0, 0],   // 4  first T3 (3%)
    [55, 30, 15, 0, 0, 0],  // 5
    [45, 32, 20, 3, 0, 0],  // 6  first T4 (3%)
    [32, 38, 25, 5, 0, 0],  // 7
    [25, 32, 33, 10, 0, 0], // 8
    [20, 26, 37, 15, 2, 0], // 9  first T5 (2%)
    [15, 21, 38, 20, 5, 1], // 10 first T6 (1%)
    [10, 18, 34, 24, 10, 4], // 11
    [6, 14, 30, 30, 14, 6],  // 12
    [3, 10, 26, 33, 18, 10], // 13
    [2, 6, 22, 38, 20, 12],  // 14+ (T5+T6 = 32%)
  ];
  // Unit gold cap per round (units + relics that sell/earn), commander gold is separate.
  const UNIT_GOLD_CAP = 6;
  const BASE_INCOME = 10;
  const MYTHIC_COST = 12;
  const START_LIVES = 10;
  const WIN_TARGET = 10;
  const WIN_TARGET_EXTENDED = 15;
  const EVENT_ROUNDS = { 3: 1, 6: 2, 9: 3 }; // round -> event tier

  // Commanders: pick 1 of 3 random at run start. w = draw weight (Gamer is rarer: Mythic must stay rare). build = archetype id it pushes.
  const COMMANDERS = [
    { id: "C01", th: "ช่างสะสม", en: "Collector", icon: "◆", build: "relic", w: 1, text: "เริ่มรัน: ได้ Relic ระดับ 2 สุ่ม 1 ชิ้น · ทุกครั้งที่รวมยูนิต เสนอ Relic 4 ตัวเลือก (ปกติ 3) · ทีม POW +2.5% ต่อ Relic 1 ชิ้น (สูงสุด +35%)" },
    { id: "C02", th: "วิศวกรจังหวะ", en: "Cadence", icon: "⏱", build: "cd", w: 1, text: "เริ่มรัน: ได้ DG-104 เทมโปเรีย LV1 · CD ท่าทีมเร็ว +35% และ +5% ทุกชัยชนะ (สูงสุด +100%) · ทีม POW +20%" },
    { id: "C03", th: "หมอผีกระสุน", en: "Necro", icon: "✚", build: "rev", w: 1, text: "เริ่มรัน: ได้ DG-110 บลาสเทีย LV1 · CD เกิดของทุกตัวลดลง 10% · เกิดใหม่แล้วได้โล่ 10% HP · ตายครั้งแรกของแต่ละตัวในไฟต์เกิดเร็วขึ้นอีก 20%" },
    { id: "C04", th: "สุภาพบุรุษ", en: "Gentleman", icon: "♛", build: "lux", w: 1, text: "ตั้งแต่รอบ 4 ร้านไม่ขายยูนิตระดับ 1–2 · ขายยูนิตระดับ 1–2 ได้เงินคืนเต็มราคา · ยูนิตระดับ 4 ขึ้นไปถูกลง 1 ทอง · ทีม POW +14%" },
    { id: "C05", th: "สาวฝาแฝด", en: "Twins", icon: "★", build: "lv3", w: 1, text: "เริ่มรัน: ได้ DG-101 บิตการ์ด LV1 · เมื่อรวมยูนิตเป็น LV3 ได้ LV1 ของยูนิตนั้นเพิ่ม 1 ตัวฟรี (ขายได้ 0 ทอง · ไม่เกิน 1 ตัวต่อรัน)" },
    { id: "C06", th: "เชฟเพลิง", en: "Pyro Chef", icon: "♨", build: "fire", w: 1, text: "เริ่มรัน: ได้ DG-103 แฟลร์ LV1 · ยูนิตไฟใส่ Burn มากขึ้น 150% (x2.5) · ยูนิตไฟ POW +16% และ +3% ทุกชัยชนะ (สูงสุด +34%) · ทีม POW +4%" },
    { id: "C07", th: "นักเคมี", en: "Chemist", icon: "☣", build: "poison", w: 1, text: "เริ่มรัน: ได้ DG-105 ไวรา LV1 · ยูนิตพิษใส่พิษ +1 ชั้นทุกครั้ง · ทุก 3 ครั้งที่ยูนิตเลเวลอัป ได้ +1 ชั้นเพิ่ม (สูงสุดรวม +3) · ยูนิตพิษ POW +18% · ทุกยูนิต HP +10%" },
    { id: "C08", th: "ช่างระเบิด", en: "Demolitionist", icon: "✹", build: "boom", w: 1, text: "เริ่มรัน: ได้ DG-106 ป๊อปปี้ LV1 · รัศมีระเบิดทีม +25% · ดาเมจระเบิด +12% · ยูนิตระเบิด POW +8%" },
    { id: "C09", th: "ผู้พิทักษ์โล่", en: "Warden", icon: "⛨", build: "shield", w: 1, text: "เริ่มรัน: ได้ DG-109 มิร์รอร่า LV1 · โล่ทุกชนิดแข็งขึ้น 40% · ทุกตัวเริ่มไฟต์ด้วยโล่ 16% HP · ทุกตัว HP +15% · ฐานเริ่มด้วยโล่ 8%" },
    { id: "C10", th: "นักการเงิน", en: "Banker", icon: "¤", build: "eco", w: 1, text: "เริ่มรัน: ได้ DG-204 มิสซิล่า LV1 · รายได้ +2 · รีโรลครั้งแรกของแต่ละรอบฟรี · ขายยูนิตได้คืนเต็มราคา +1 ทอง · ทีม POW +2% ต่อทอง 10 ที่ถือ (สูงสุด +4%)" },
    { id: "C11", th: "นักล่าสตรีค", en: "Streaker", icon: "↯", build: "streak", w: 1, text: "เริ่มรัน: ได้ DG-202 มัลวีน่า LV1 · ทีม POW +5% และ +8% ต่อ Streak (สูงสุด +80%) · Streak ≥ 2 ได้ทอง +3 ทุกรอบ" },
    { id: "C12", th: "ท่านหญิงเศรษฐี", en: "Rich Lady", icon: "♕", build: "lux", w: 1, text: "แรงก์ร้านค้า +2 ตลอดรัน · เริ่มรัน +10 ทอง · ทีม POW +5%" },
    { id: "C13", th: "เรนเจอร์", en: "Ranger", icon: "➶", build: "lv3", w: 1, text: "เริ่มรัน: ได้ยูนิตระดับ 2 สุ่ม LV1 · ทุก 3 รอบ ได้ยูนิตตัวเดิมเพิ่มอีก 1 ตัว (ขึ้นม้านั่ง) ไว้รวมเลเวล · เริ่มรัน +2 ทอง" },
    { id: "C14", th: "เกมเมอร์", en: "Gamer", icon: "✦", build: "myth", w: 0.2, text: "ต้นรอบ 8: ได้ยูนิตมิธิกสุ่ม LV1 และ +25 ทอง (ดูตัวที่จะได้ตั้งแต่เริ่ม) · เริ่มรัน +8 ทอง" },
    { id: "C15", th: "นักล่าสมบัติ", en: "Treasure Hunter", icon: "🗺", build: "relic", w: 1, text: "ของขวัญ Relic ทุกครั้ง (เลเวลอัป · เหตุการณ์ · กล่องในร้าน) สูงขึ้น 1 ระดับ (ไม่เกินระดับ 6 · ไม่ซ้อนกับแผนที่สมบัติ)" }, // v16: was Gambler (lux, overlapped C12 Rich Lady)
    { id: "C16", th: "ช่างป้อมปราการ", en: "Fortress", icon: "▣", build: "shield", w: 1, text: "ฐานทีม HP +50% · โบนัสกันดาเมจจากแนวหลัง x1.6 · ยูนิตหลังฐาน POW +16% · ทีม POW +14% · ยูนิตหน้า HP +8%" },
  ];

  // Events: before round 3 / 6 / 9 (tier 1 / 2 / 3). gate = completed runs needed (account unlock). w = draw weight. Each: 3 choices power / engine / gold.
  // fx ops are executed in js/run.js applyFx. k = flavour tag shown on the card.
  const EVENTS = [
    { id: "EV01", tier: 1, gate: 0, w: 1, th: "คลังอาวุธเก่า", en: "Old Armory", intro: "คุณเจอคลังอาวุธร้างหลังฐาน ของข้างในยังใช้ได้", choices: [
      { k: "power", th: "ดาบฮีโร่", desc: "ได้ Relic ดาบฮีโร่: ทีม POW +16% (ดาบไม้ +5%)", fx: [{ relicId: "RL-2-11" }] },
      { k: "engine", th: "ลังของขวัญ x2", desc: "ได้ Relic ระดับ 1 สุ่ม 2 ชิ้น (เพิ่มจำนวน Relic)", fx: [{ relic: 1 }, { relic: 1 }] },
      { k: "gold", th: "ขายเศษเหล็ก", desc: "ได้ทอง +10", fx: [{ gold: 10 }] } ] },
    { id: "EV02", tier: 1, gate: 0, w: 1, th: "พ่อค้าแผนที่ลับ", en: "Map Dealer", intro: "พ่อค้าเร่เสนอของจากแผนที่ลับ", choices: [
      { k: "power", th: "ปืนลับระดับ 3", desc: "ได้ยูนิตระดับ 3 สุ่ม LV1 ขึ้นม้านั่ง (ร้านยังไม่ขายตอนนี้)", fx: [{ unitTier: 3 }] },
      { k: "engine", th: "สมุดสะสมเล็ก", desc: "ได้ Relic สมุดสะสมเล็ก: ทุก 2 ชัยชนะได้ Relic ระดับ 1", fx: [{ relicId: "RL-1-11" }] },
      { k: "gold", th: "ค่าจ้างนำทาง", desc: "ได้ทอง +9", fx: [{ gold: 9 }] } ] },
    { id: "EV03", tier: 1, gate: 0, w: 1, th: "ค่ายฝึกยิง", en: "Range Camp", intro: "ครูฝึกเปิดค่ายฝึกให้ฟรีหนึ่งวัน", choices: [
      { k: "power", th: "ฝึกเข้ม", desc: "ยูนิตที่เลเวลต่ำสุดบนทีม +1 เลเวล (ไม่เสนอ Relic)", fx: [{ lvUp: 1 }] },
      { k: "engine", th: "แบตเตอรี่เร่งท่า", desc: "ได้ Relic แบตเตอรี่เร่งท่า: CD ท่าทีมเร็ว +10% (ซ้อน 3 ชิ้น)", fx: [{ relicId: "RL-2-12" }] },
      { k: "gold", th: "ค่าสอน", desc: "ได้ทอง +8", fx: [{ gold: 8 }] } ] },
    { id: "EV04", tier: 1, gate: 0, w: 1, th: "ตลาดมืดชั้นล่าง", en: "Lower Black Market", intro: "พ่อค้าเถื่อนยื่นข้อเสนอที่ปฏิเสธยาก", choices: [
      { k: "power", th: "ปืนหายาก", desc: "ได้ยูนิตระดับ 4 สุ่ม LV1 ขึ้นม้านั่ง (ปกติมาถึงรอบ 6)", fx: [{ unitTier: 4 }] },
      { k: "engine", th: "ใบอนุญาตตลาด", desc: "ได้ Relic ใบอนุญาตตลาด: แรงก์ร้านค้า +1 ตลอดรัน", fx: [{ relicId: "RL-2-13" }] },
      { k: "gold", th: "ขายของคืน", desc: "ได้ทอง +12", fx: [{ gold: 12 }] } ] },
    { id: "EV05", tier: 1, gate: 6, w: 1, th: "พ่อค้าเร่ต่างแดน", en: "Traveling Merchant", intro: "พ่อค้าจากต่างแดนมีของที่ร้านนี้ไม่เคยขาย (ปลดล็อกเมื่อเล่นจบ 6 รัน)", choices: [
      { k: "power", th: "ปืนต่างแดน", desc: "ได้ยูนิตระดับ 5 สุ่ม LV1 ขึ้นม้านั่ง", fx: [{ unitTier: 5 }] },
      { k: "engine", th: "บัตร VIP", desc: "ได้ Relic บัตร VIP: ร้านไม่ขายยูนิตระดับ 1–2 อีก", fx: [{ relicId: "RL-3-10" }] },
      { k: "gold", th: "เพชรปลอม", desc: "แพ้ครั้งถัดไปได้ทอง +40 (ครั้งเดียว)", fx: [{ nextLossGold: 40 }] } ] },
    { id: "EV06", tier: 2, gate: 0, w: 1, th: "อุกกาบาตตก", en: "Meteor Crash", intro: "อุกกาบาตตกกลางสนามฝึก เศษหินยังร้อนอยู่", choices: [
      { k: "power", th: "พลังจากดาว", desc: "ยูนิตเลเวลต่ำสุดบนทีม +1 เลเวล และทีมได้ POW ถาวร +4%", fx: [{ lvUp: 1 }, { teamPerm: 0.04 }] },
      { k: "engine", th: "แกนอุกกาบาต", desc: "ได้ Relic ระดับ 4 (ตำนาน) สุ่ม 1 ชิ้น", fx: [{ relic: 4 }] },
      { k: "gold", th: "ขายเศษหิน", desc: "ได้ทอง +14", fx: [{ gold: 14 }] } ] },
    { id: "EV07", tier: 2, gate: 0, w: 1, th: "บ่อนใต้ดิน", en: "Back-alley Casino", intro: "เจ้ามือท้าให้เสี่ยงดวงเรื่องความหายาก", choices: [
      { k: "power", th: "เสี่ยงดวง", desc: "50%: ได้ยูนิตระดับ 5 สุ่ม · 50%: เสียทอง 10 (ถ้ามี)", fx: [{ gamble: 0.5, win: [{ unitTier: 5 }], lose: [{ gold: -10 }] }] },
      { k: "engine", th: "ถุงเดิมพันปลอดภัย", desc: "ได้ Relic ระดับ 2 (หายาก) สุ่ม 1 ชิ้น", fx: [{ relic: 2 }] },
      { k: "gold", th: "รับเงินสด", desc: "ได้ทอง +12", fx: [{ gold: 12 }] } ] },
    { id: "EV08", tier: 2, gate: 3, w: 1, th: "ซากฟอสซิล", en: "Fossil Discovery", intro: "ขุดเจอซากอาวุธโบราณ (ปลดล็อกเมื่อเล่นจบ 3 รัน)", choices: [
      { k: "power", th: "ปืนโบราณ", desc: "ได้ยูนิตระดับ 6 สุ่ม LV1 ขึ้นม้านั่ง (ร้านขายตั้งแต่แรงก์ 10)", fx: [{ unitTier: 6 }] },
      { k: "engine", th: "ฟอสซิลพลัง", desc: "ได้ Relic ระดับ 4 (ตำนาน) สุ่ม 1 ชิ้น", fx: [{ relic: 4 }] },
      { k: "gold", th: "ขายฟอสซิล", desc: "ได้ทอง +16", fx: [{ gold: 16 }] } ] },
    { id: "EV09", tier: 2, gate: 0, w: 1, th: "ช่างปรับปืน", en: "Gun Tuner", intro: "ช่างปรับปืนเปลี่ยนชนิดกระสุนให้ได้ในครั้งเดียว", choices: [
      { k: "power", th: "ลับกระบอกปืน", desc: "ทีมได้ POW ถาวร +8%", fx: [{ teamPerm: 0.08 }] },
      { k: "engine", th: "เปลี่ยนชนิดกระสุน", desc: "ยูนิตประเภทธรรมดาบนทีมสูงสุด 3 ตัว เปลี่ยนเป็นประเภท ไฟ / พิษ / ระเบิด (ตามสายที่คุณมีมากสุด) ถาวร", fx: [{ retype: 3 }] },
      { k: "gold", th: "ค่าแรงช่าง", desc: "ได้ทอง +12", fx: [{ gold: 12 }] } ] },
    { id: "EV10", tier: 2, gate: 0, w: 1, th: "ศาลวิญญาณ", en: "Grave Shrine", intro: "ศาลเก่าที่เล่าว่าทหารไม่เคยตายจริง", choices: [
      { k: "power", th: "สัญญาฟีนิกซ์", desc: "ทุกตัวตายครั้งแรกในแต่ละไฟต์ ชุบทันทีด้วย HP 40% (ตลอดรัน)", fx: [{ flag: "phoenix" }] },
      { k: "engine", th: "ผู้คืนชีพ", desc: "ได้ DG-208 แพตช่า (ชุบเพื่อนทุก 9 วิ) และ DG-110 บลาสเทีย LV1 ขึ้นม้านั่ง", fx: [{ unitId: "DG-208" }, { unitId: "DG-110" }] },
      { k: "gold", th: "เครื่องเซ่น", desc: "ได้ทอง +14", fx: [{ gold: 14 }] } ] },
    { id: "EV11", tier: 3, gate: 5, w: 1, th: "ห้องทดลองกลับชาติ", en: "Recombobulator Lab", intro: "เครื่องแปลงร่างยูนิต ผลลัพธ์สุ่ม (ปลดล็อกเมื่อเล่นจบ 5 รัน)", choices: [
      { k: "power", th: "แปลงร่างทั้งทีม", desc: "ยูนิตทุกตัวเป็นยูนิตสุ่มที่สูงขึ้น 1 ระดับ (ระดับ 6 มีโอกาส 15% เป็นมิธิก) เลเวลคงเดิม", fx: [{ recomb: true }] },
      { k: "engine", th: "เลเวล 4", desc: "ยูนิต LV3 ที่ระดับสูงสุดบนทีมขึ้น LV4 (ไม่มี LV3: ยูนิตเลเวลสูงสุด +1)", fx: [{ lv4: true }] },
      { k: "gold", th: "ขายสิทธิบัตร", desc: "ได้ทอง +24", fx: [{ gold: 24 }] } ] },
    { id: "EV12", tier: 3, gate: 0, w: 0.35, th: "ศาสตราจารย์", en: "Professor Encounter", intro: "ศาสตราจารย์ปืนเสนอทางเลือกใหญ่", choices: [
      { k: "power", th: "ยกระดับ", desc: "ยูนิต LV3 ที่ระดับสูงสุดขึ้น LV4 (ไม่มี LV3: ยูนิตเลเวลสูงสุด +1)", fx: [{ lv4: true }] },
      { k: "engine", th: "ธูปมิธิก", desc: "ได้ Relic ธูปมิธิก: ร้านรอบถัดไปมียูนิตมิธิก 1 ช่อง (ใช้ 12 ทอง)", fx: [{ relicId: "RL-5-03" }] },
      { k: "gold", th: "ทุนวิจัย", desc: "ได้ทอง +30", fx: [{ gold: 30 }] } ], },
    { id: "EV13", tier: 3, gate: 0, w: 0.15, th: "ศาลเจ้าไข่มิธิก", en: "Mythic Egg Shrine", intro: "ไข่เรืองแสงวางอยู่บนแท่น ไม่มีใครรู้ว่าอะไรอยู่ข้างใน", choices: [
      { k: "power", th: "ฟักไข่", desc: "30%: ได้ยูนิตมิธิกสุ่ม LV1 · 70%: ได้ยูนิตระดับ 6 สุ่ม LV1", fx: [{ gamble: 0.3, win: [{ mythic: true }], lose: [{ unitTier: 6 }] }] },
      { k: "engine", th: "ดูดซับพลังแรงก์", desc: "แรงก์ร้านค้า +3 ตลอดรัน", fx: [{ rank: 3 }] },
      { k: "gold", th: "ขายไข่ปลอม", desc: "ได้ทอง +22", fx: [{ gold: 22 }] } ] },
    { id: "EV14", tier: 3, gate: 0, w: 0.15, th: "บูธตั๋วแดง", en: "Crimson Booth", intro: "บูธลึกลับขายตั๋วที่เปิดร้านของมิธิก", choices: [
      { k: "power", th: "Relic ระดับ 5", desc: "ได้ Relic มหัศจรรย์ (ระดับ 5) สุ่ม 1 ชิ้น", fx: [{ relic: 5 }] },
      { k: "engine", th: "ตั๋วแดง", desc: "ได้ตั๋วแดง 1 ใบ: ใช้ในร้านเพื่อเปลี่ยนทั้งร้านเป็นยูนิตมิธิก 1 ครั้ง", fx: [{ ticket: 1 }] },
      { k: "gold", th: "ขายตั๋วคืน", desc: "ได้ทอง +26", fx: [{ gold: 26 }] } ] },
    { id: "EV15", tier: 3, gate: 0, w: 1, th: "ช่างประดิษฐ์อัจฉริยะ", en: "Genius Inventor", intro: "ช่างประดิษฐ์มีเครื่องทำสำเนาและเครื่องปั๊มทอง", choices: [
      { k: "power", th: "ปืนโอเวอร์คล็อก", desc: "ทีมได้ POW ถาวร +10% และ CD ท่าเร็ว +10% ถาวร", fx: [{ teamPerm: 0.10 }, { teamHaste: 0.10 }] },
      { k: "engine", th: "เครื่องทำสำเนา", desc: "Relic ชนิดซ้อนได้ทุกชิ้นในกระเป๋าได้เพิ่มอีก 1 ชิ้น (สูงสุด 4 ชิ้น)", fx: [{ dupRelics: 4 }] },
      { k: "gold", th: "เครื่องปั๊มทอง", desc: "ได้ทอง +26", fx: [{ gold: 26 }] } ] },
  ];
  const SECOND_CHANCE = { id: "EV99", th: "โอกาสที่สอง", en: "Second Chance", intro: "ชีวิตหมดแล้ว แต่ยังมีผู้ช่วยหนึ่งคน คุณกลับมาที่ 1 ชีวิต เลือกรางวัล 1 อย่าง", choices: [
    { k: "power", th: "Relic ตำนาน", desc: "ได้ Relic ระดับ 4 (ตำนาน) สุ่ม 1 ชิ้น", fx: [{ relic: 4 }] },
    { k: "engine", th: "ยูนิตระดับ 5 LV2", desc: "ได้ยูนิตระดับ 5 สุ่ม LV2", fx: [{ unitTier: 5, level: 2 }] },
    { k: "gold", th: "ทุนฟื้นตัว", desc: "ได้ทอง +20 และทีม POW ถาวร +6%", fx: [{ gold: 20 }, { teamPerm: 0.06 }] } ] };

  // Ranked ladder (seasonless): tier names, divisions, stars.
  const LADDER = { tiers: ["บรอนซ์", "ซิลเวอร์", "โกลด์", "แพลตินัม", "ไดมอนด์", "มาสเตอร์"], divisions: 4, starsPerDivision: 5, startTier: 0, startDiv: 4 };
  const BADGES = [
    { id: "b_first", th: "กรอบเริ่มต้น", cond: "เล่นจบ 1 รัน", color: "#9fb4c7" },
    { id: "b_win10", th: "กรอบผู้ชนะ 10 ครั้ง", cond: "ชนะครบ 10 ครั้งในหนึ่งรัน", color: "#ffd166" },
    { id: "b_gold", th: "กรอบโกลด์", cond: "ไต่แรงก์ถึงโกลด์", color: "#f4c542" },
    { id: "b_master", th: "กรอบมาสเตอร์", cond: "ไต่แรงก์ถึงมาสเตอร์", color: "#ff5ad9" },
    { id: "b_collect", th: "กรอบนักสะสม", cond: "ปลดสติกเกอร์ ≥ 30 อัน", color: "#7ee7ff" },
    { id: "b_myth", th: "กรอบมิธิก", cond: "ชนะ 10 ครั้งโดยมียูนิตมิธิกในทีม", color: "#ff5ad9" },
  ];
  global.DigiRunData = { RANK_ODDS, UNIT_GOLD_CAP, BASE_INCOME, MYTHIC_COST, START_LIVES, WIN_TARGET, WIN_TARGET_EXTENDED, EVENT_ROUNDS, COMMANDERS, EVENTS, SECOND_CHANCE, LADDER, BADGES };
})(typeof window !== "undefined" ? window : globalThis);
