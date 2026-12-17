/**
 * ตัวเชื่อม Google Sheet ↔ โปรแกรมเคส KEX บน GitHub — NIM Express (ทีม Claim)
 * วางไฟล์นี้ใน Extensions > Apps Script ของไฟล์ KEX_Claim_Tracker (Google Sheets)
 * ห้ามเปลี่ยนชื่อชีต หรือแถวชื่อคอลัมน์ภาษาอังกฤษ
 *
 * รุ่น 15 ต.ค. (2): 2 ช่องทางรับรู้เคส · แยกสถานะฝั่ง KEX กับฝั่ง NIM · ตัดขั้น CC (กรอกผล CC ตอนเปิดเคส)
 */

/* ▼▼▼ ตั้งรหัสผ่านทีมตรงนี้ (เปลี่ยนแล้วกด Save และ Deploy > Manage deployments > New version) ▼▼▼ */
var TEAM_PASSWORD = 'เปลี่ยนรหัสนี้';
/* ▲▲▲ ---------------------------------------------------------------------------------- ▲▲▲ */

var VERSION = 'สาเหตุที่ KEX ปฏิเสธ (17 ธ.ค.)';
/* รอลูกค้ายื่นเคลม (A1) เกินกี่วันนับจากวันที่บันทึกเคส → ปิดอัตโนมัติเป็น "ลูกค้าไม่ยื่นเคลม" (X5) · ทำงานทุกเช้า 08:00 */
var AUTO_CLOSE_DAYS = 5;
var CURRENT_USER = '';

var CFG = {
  CASES: 'Cases', CASES_KEY_ROW: 3, CASES_START: 5,
  FU: 'Followups', FU_KEY_ROW: 2, FU_START: 3,
  LISTS: 'Lists',
  MONTHLY: 'สรุปรายเดือน', MONTHLY_START: 5,
  HISTORY: 'History',
  TZ: 'Asia/Bangkok',
  LAST_INPUT_KEY: 'cust_slip_link'
};

/* ช่องทางรับรู้เคส */
var SOURCES = ['KEX แจ้ง (Email)', 'ลูกค้ายื่นเคลม (เว็บ NIM)'];
/* ผลตรวจเงื่อนไขเบื้องต้นของทีม Claim (ตอน KEX แจ้ง ก่อนลูกค้ายื่นเคลม) */
/* ผลพิจารณาเงื่อนไขตอนเปิดเคส · ค่าเดิม 'เข้าเงื่อนไขเบื้องต้น' (ก่อน 25 ต.ค.) ยังเดินขั้นเดิม */
var PRESCREEN = ['เข้าเงื่อนไข', 'ไม่เข้าเงื่อนไข', 'รอตรวจสอบ'];

/* ผลพิจารณา KEX ระหว่างรอผล (ฝั่ง KEX = K2) — ระบบใส่ให้เอง ไม่ใช่ผลจริง · ไม่นับเป็น "ได้ผลแล้ว"
   รอบแรก = รอพิจารณา · หลังยื่นอุทธรณ์ (รอบเคลม > 1) = รอพิจารณา (อุทธรณ์) · ฝั่ง KEX ขั้นอื่นไม่ใส่ */
var KEX_PENDING = 'รอพิจารณา';
var KEX_PENDING_APPEAL = 'รอพิจารณา (อุทธรณ์)';
function isKexPending_(v) { var s = String(v || '').trim(); return s === KEX_PENDING || s === KEX_PENDING_APPEAL; }
function kexPendingFor_(d) { return (Number(d.claim_round) || 1) > 1 ? KEX_PENDING_APPEAL : KEX_PENDING; }
/** ช่องบังคับที่ยังไม่ได้กรอก · ผลพิจารณา KEX = รอพิจารณา นับเป็นยังไม่ได้กรอก */
function emptyField_(k, v) { return blank_(v) || (k === 'kex_decision' && isKexPending_(v)); }
/** รอผล KEX (K2) และยังไม่มีผลจริง → ใส่รอพิจารณา · ฝั่ง KEX ไม่ได้รอผลแล้ว แต่ยังค้างคำว่ารอพิจารณา → ล้าง */
function syncKexPending_(d) {
  var waiting = code_(d.kex_track) === 'K2';
  if (waiting && emptyField_('kex_decision', d.kex_decision)) d.kex_decision = kexPendingFor_(d);
  else if (!waiting && isKexPending_(d.kex_decision)) d.kex_decision = '';
}

/* สถานะทั้งหมด: [รหัส, ชื่อ, SLA (วัน), กลุ่ม] — ระบบเขียนลงชีต Lists ให้ แก้ SLA ในชีตได้ */
var STATUS_LIST = [
  ['A1', 'รอลูกค้ายื่นเคลมผ่านเว็บ', 3, 'สถานะเคส'],
  ['C1', 'รอพิจารณาเงื่อนไขเคลม', 1, 'สถานะเคส'],
  ['C2', 'กำลังเคลม (ฝั่ง KEX / NIM)', '', 'สถานะเคส'],
  ['X1', 'ปิด · เคลมสำเร็จ', '', 'ปิดเคส'],
  ['X2', 'ปิด · KEX ปฏิเสธ (NIM จ่ายเอง)', '', 'ปิดเคส'],
  ['X3', 'ปิด · KEX ปฏิเสธ (ไม่จ่าย)', '', 'ปิดเคส'],
  ['X4', 'ปิด · ไม่เคลม', '', 'ปิดเคส'],
  ['X5', 'ปิด · ลูกค้าไม่ยื่นเคลม', '', 'ปิดเคส'],
  ['X6', 'ปิด · ไม่เข้าเงื่อนไข', '', 'ปิดเคส'],
  ['X7', 'ปิด · NIM จ่ายเอง (ไม่เคลม KEX)', '', 'ปิดเคส'],
  ['X8', 'ปิด · ลูกค้ายกเลิกเคลม', '', 'ปิดเคส'],
  ['K1', 'รอแจ้งเคลมเข้าระบบ KEX', 1, 'ฝั่ง KEX'],
  ['K2', 'รอผลพิจารณา KEX', 15, 'ฝั่ง KEX'],
  ['K3', 'รอรับเงินจาก KEX', 15, 'ฝั่ง KEX'],
  ['KD', 'ได้รับเงินจาก KEX แล้ว', '', 'ฝั่ง KEX'],
  ['KX', 'KEX ปฏิเสธ · ปิดฝั่ง KEX', '', 'ฝั่ง KEX'],
  ['KN', 'ไม่เคลม KEX (NIM รับภาระ)', '', 'ฝั่ง KEX'],
  ['KC', 'ยกเลิกเคลมกับ KEX (ลูกค้ายกเลิก)', '', 'ฝั่ง KEX'],
  ['N2', 'รอโอนเงินลูกค้า', 7, 'ฝั่ง NIM'],
  ['ND', 'โอนเงินลูกค้าแล้ว', '', 'ฝั่ง NIM'],
  ['NX', 'NIM ไม่จ่าย', '', 'ฝั่ง NIM'],
  ['NC', 'ลูกค้ายกเลิก ไม่ต้องโอน', '', 'ฝั่ง NIM']
];
/* ชื่อที่แสดงในประวัติ (ไม่มีรหัส) */
var NAME = { A1: 'รอลูกค้ายื่นเคลม', C1: 'รอพิจารณาเงื่อนไข', C2: 'กำลังเคลม', K1: 'รอแจ้งเคลม KEX', K2: 'รอผล KEX', K3: 'รอเงิน KEX',
  N2: 'รอโอนลูกค้า', KD: 'ได้เงิน KEX แล้ว', KX: 'KEX ปฏิเสธ', ND: 'โอนลูกค้าแล้ว', NX: 'ไม่จ่ายลูกค้า',
  X1: 'ปิด · เคลมสำเร็จ', X2: 'ปิด · KEX ปฏิเสธ · NIM จ่ายเอง', X3: 'ปิด · KEX ปฏิเสธ · ไม่จ่าย', X4: 'ปิด · ไม่เคลม', X5: 'ปิด · ลูกค้าไม่ยื่นเคลม',
  X6: 'ปิด · ไม่เข้าเงื่อนไข', KN: 'ไม่เคลม KEX (NIM รับภาระ)', X7: 'ปิด · NIM จ่ายเอง (ไม่เคลม KEX)',
  X8: 'ปิด · ลูกค้ายกเลิกเคลม', KC: 'ยกเลิกเคลมกับ KEX', NC: 'ลูกค้ายกเลิก ไม่ต้องโอน' };
/* ผลการปิดเคส (คอลัมน์ close_result) */
function closeResult_(c) { return NAME[c] ? NAME[c].replace('ปิด · ', '') : ''; }
function nm_(st) { var c = code_(st); return NAME[c] || c || '–'; }
var ST = {};
STATUS_LIST.forEach(function (s) { ST[s[0]] = s[0] + ' ' + s[1]; });
var LISTS_STATUS_ROWS = 29; /* Lists แถว 2–30 สำรองไว้สำหรับตารางสถานะ */

/* คอลัมน์ที่เพิ่มภายหลัง (ระบบเพิ่มต่อท้ายชีต Cases ให้เอง): [key, ชื่อภาษาไทย, รูปแบบ] */
var EXTRA_COLS = [
  ['nim_tracking_no', 'เลข Tracking NIM', '@'],
  ['source', 'ช่องทางรับรู้เคส', '@'],
  ['cust_claim_date', 'วันที่ลูกค้ายื่นเคลม (เว็บ)', 'dd/mm/yyyy'],
  ['nim_claim_no', 'เลขเคลม NIM', '@'],
  ['goods_received_date', 'วันที่ลูกค้ารับสินค้า', 'dd/mm/yyyy'],
  ['not_eligible_reason', 'เหตุผลไม่เข้าเงื่อนไข', '@'],
  ['kex_track', 'สถานะฝั่ง KEX', '@'],
  ['kex_track_at', 'วันที่เปลี่ยนสถานะฝั่ง KEX', 'dd/mm/yyyy'],
  ['nim_track', 'สถานะฝั่ง NIM', '@'],
  ['nim_track_at', 'วันที่เปลี่ยนสถานะฝั่ง NIM', 'dd/mm/yyyy'],
  ['close_result', 'ผลการปิดเคส', '@'],
  ['prescreen', 'ผลตรวจเงื่อนไขเบื้องต้น (ทีม Claim)', '@'],
  ['product_group', 'กลุ่มสินค้า', '@'],
  ['size', 'Size (NIM)', '@'],
  ['bill_date', 'วันที่บิล NIM', 'dd/mm/yyyy'],
  ['kex_send_date', 'วันที่ส่งให้ KEX', 'dd/mm/yyyy'],
  ['report_month', 'รอบเดือนข้อมูล (ปี-เดือน)', '@'],
  ['overpay_action', 'วิธีจัดการยอด KEX โอนเกิน', '@'],
  ['overpay_date', 'วันที่จัดการยอดโอนเกิน', 'dd/mm/yyyy'],
  ['overpay_note', 'หมายเหตุยอดโอนเกิน', '@'],
  ['cancel_date', 'วันที่ลูกค้าแจ้งยกเลิกเคลม', 'dd/mm/yyyy'],
  ['cancel_reason', 'เหตุผลลูกค้ายกเลิกเคลม', '@'],
  ['reject_category', 'สาเหตุที่ KEX ปฏิเสธ', '@']
];
/* วิธีจัดการยอดที่ KEX โอนเกิน */
var OVERPAY_ACTIONS = ['โอนคืน KEX', 'KEX หักรอบถัดไป', 'NIM เก็บไว้ (KEX ยืนยัน)', 'อื่น ๆ'];
/* Size ของ NIM: N01–N50 (1 เลข KEX = 1 Size) */
var SIZES = (function () { var a = []; for (var i = 1; i <= 50; i++) a.push('N' + (i < 10 ? '0' : '') + i); return a; })();
/** 'n7', 'N7 ', 'N07' → 'N07' · ไม่ใช่รูปแบบ Size → คืนค่าเดิม */
function normSize_(v) {
  var m = /^\s*N\s*0*(\d{1,2})\s*$/i.exec(String(v || ''));
  if (!m) return String(v || '').trim();
  var n = Number(m[1]);
  return (n >= 1 && n <= 50) ? SIZES[n - 1] : String(v).trim();
}
/** รอบเดือนข้อมูล 'yyyy-MM' · ว่าง = ตามเดือนที่ได้รับแจ้ง (KEX แจ้ง / ลูกค้ายื่นเคลม / วันเปิดเคส) */
function normMonth_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CFG.TZ, 'yyyy-MM');
  var m = /^(\d{4})-(\d{1,2})/.exec(String(v || '').trim());
  return m ? m[1] + '-' + (m[2].length < 2 ? '0' : '') + m[2] : '';
}
function autoMonth_(d) {
  return normMonth_(d.kex_notice_date) || normMonth_(d.cust_claim_date) || normMonth_(d.opened_at);
}
/* กลุ่มสินค้าเริ่มต้น (ชีต Lists คอลัมน์ U · แก้/เพิ่มเองได้) */
var PRODUCT_GROUPS = ['ของเหลวและเครื่องดื่ม', 'อาหารแห้งและอาหารแปรรูป', 'ผลไม้สด', 'เครื่องใช้ไฟฟ้าและอุปกรณ์อิเล็กทรอนิกส์',
  'สื่อสิ่งพิมพ์และของตกแต่ง', 'ยาและผลิตภัณฑ์สุขภาพ', 'อะไหล่และอุปกรณ์ช่าง', 'ของเหลวและสารเคมี', 'สินค้าอื่น ๆ', 'สินค้าไม่ระบุรายละเอียด'];
var PRODUCT_GROUP_COL = 21;
/* สาเหตุที่ KEX ปฏิเสธ (ชีต Lists คอลัมน์ที่หัวตาราง = REJECT_CAT_HEAD · ระบบเพิ่มต่อท้ายให้ครั้งแรก · แก้/เพิ่มเองได้) */
var REJECT_CAT_HEAD = 'สาเหตุ KEX ปฏิเสธ';
var REJECT_CATS = ['แจ้งเคลมเกินกำหนดเวลา', 'เอกสารไม่สมบูรณ์', 'รูปภาพไม่สมบูรณ์', 'สินค้าไม่ได้สูญหาย', 'สินค้าไม่เข้าเงื่อนไขการเคลม',
  'บรรจุภัณฑ์ไม่เหมาะสม', 'ความเสียหายไม่ได้เกิดจากการขนส่ง', 'อื่น ๆ (ระบุในรายละเอียด)'];
/** คอลัมน์สาเหตุ KEX ปฏิเสธในชีต Lists · ยังไม่มี = เพิ่มต่อท้ายพร้อมรายการตั้งต้น */
function rejectCatCol_(ls) {
  var w = Math.max(ls.getLastColumn(), PRODUCT_GROUP_COL);
  var head = ls.getRange(1, 1, 1, w).getValues()[0].map(function (v) { return String(v).trim(); });
  var i = head.indexOf(REJECT_CAT_HEAD);
  if (i >= 0) return i + 1;
  var col = w + 1;
  ls.getRange(1, col).setValue(REJECT_CAT_HEAD);
  ls.getRange(2, col, REJECT_CATS.length, 1).setValues(REJECT_CATS.map(function (g) { return [g]; }));
  return col;
}
/** สาเหตุ + รายละเอียด สำหรับบันทึกประวัติ */
function rejectTxt_(d) { return [d.reject_category, d.reject_reason].filter(function (v) { return !blank_(v); }).join(' · '); }

var DATE_KEYS = ['status_changed_at', 'opened_at', 'closed_at', 'kex_notice_date', 'incident_date', 'cc_date',
  'cc_notify_kex_date', 'intent_date', 'goods_done_date', 'claim_submit_date', 'kex_decision_date', 'appeal_date',
  'kex_paid_date', 'cust_paid_date', 'followup_date', 'cust_claim_date', 'goods_received_date', 'kex_track_at', 'nim_track_at', 'bill_date', 'kex_send_date', 'overpay_date', 'cancel_date'];
var NUM_KEYS = ['qty', 'goods_value', 'claim_round', 'claim_amount', 'approved_amount', 'kex_paid_amount',
  'cust_paid_amount'];

/* ช่องที่ผู้ใช้แก้ตรงไม่ได้ (ระบบจัดการเอง) */
var PROTECTED = ['case_id', 'status', 'status_changed_at', 'opened_at', 'closed_at', 'kex_track', 'kex_track_at',
  'nim_track', 'nim_track_at', 'claim_round', 'close_result'];

/* ------------------------------------------------------------------ API สำหรับหน้าเว็บบน GitHub */

var ACTIONS = { login: true, init: true, getBootstrap: true, getCases: true, getCaseDetail: true, saveCase: true, addFollowup: true };

/** เปิดลิงก์ตัวเชื่อมในเบราว์เซอร์เพื่อเช็กว่าทำงาน */
function doGet() {
  return json_({ ok: true, message: 'ตัวเชื่อม KEX Claim ทำงานปกติ', version: VERSION });
}

/** หน้าเว็บส่ง { action, args, password, user } มาเป็นข้อความ JSON */
function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (TEAM_PASSWORD === 'เปลี่ยนรหัสนี้') return json_({ ok: false, error: 'ยังไม่ได้ตั้งรหัสผ่านทีมในตัวเชื่อม (บรรทัด TEAM_PASSWORD)' });
    if (String(req.password || '') !== TEAM_PASSWORD) return json_({ ok: false, auth: false, error: 'รหัสผ่านไม่ถูกต้อง' });
    var map = { login: login, init: init, getBootstrap: getBootstrap, getCases: getCases, getCaseDetail: getCaseDetail,
      saveCase: saveCase, addFollowup: addFollowup };
    if (!ACTIONS[req.action] || !map[req.action]) return json_({ ok: false, error: 'ไม่รู้จักคำสั่ง ' + req.action });
    CURRENT_USER = String(req.user || '').trim().slice(0, 80);
    var fn = map[req.action];
    var result = fn.apply(null, req.args || []);
    return json_({ ok: true, result: result });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function login() { return { ok: true }; }

/** เปิดโปรแกรม: ส่งทุกอย่างในรอบเดียว */
function init() {
  var boot = getBootstrap();
  return { boot: boot, cases: getCases() };
}

/** ข้อมูลล่าสุดหลังบันทึก: รายการเคส + รายละเอียดเคสที่แก้ ในรอบเดียว */
var NO_BUNDLE = false; /* true ระหว่างอัปเดตหลายเคสจากเมนู (ไม่ต้องส่งข้อมูลกลับหน้าเว็บ) */
function bundle_(res, caseId) {
  if (!caseId || NO_BUNDLE) return res;
  var fu = readFollowups_();
  var cases = getCases(fu);
  res.cases = cases;
  try { res.detail = getCaseDetail(caseId, cases, fu); } catch (e) {}
  return res;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ Helpers */

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('ไม่พบชีต "' + name + '" — ตรวจว่าชื่อชีตไม่ถูกเปลี่ยน');
  return sh;
}

function keys_(sh, row) {
  return sh.getRange(row, 1, 1, sh.getLastColumn()).getValues()[0].map(function (k) { return String(k).trim(); });
}

/** วันที่ 'yyyy-MM-dd' → เที่ยงคืนตามเขตเวลาของ Sheet (กันวันที่เลื่อนจากเขตเวลา Apps Script ไม่ตรงกับ Sheet) */
function toDate_(s) {
  if (s instanceof Date) return s;
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return '';
  var tz = CFG.TZ;
  try { tz = ss_().getSpreadsheetTimeZone() || CFG.TZ; } catch (e) {}
  return Utilities.parseDate(m[1] + '-' + m[2] + '-' + m[3] + ' 00:00:00', tz, 'yyyy-MM-dd HH:mm:ss');
}

function toClient_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CFG.TZ, 'yyyy-MM-dd');
  return v;
}

function toSheet_(key, v) {
  if (v === null || v === undefined || v === '') return '';
  if (DATE_KEYS.indexOf(key) >= 0) return toDate_(v);
  if (NUM_KEYS.indexOf(key) >= 0) {
    var n = Number(String(v).replace(/,/g, ''));
    return isNaN(n) ? '' : n;
  }
  return String(v).trim();
}

function userEmail_() {
  if (CURRENT_USER) return CURRENT_USER;
  /* เรียกจากเมนูใน Google Sheet: ใช้อีเมลคนที่กดเมนู */
  var em = '';
  try { em = Session.getActiveUser().getEmail(); } catch (e) {}
  return em ? em + ' (เมนูใน Sheet)' : 'เมนูใน Sheet';
}

function blank_(v) { return v === '' || v === null || v === undefined; }

/** รหัสสถานะ เช่น 'K2 รอผลพิจารณา KEX' → 'K2', 'S01 เปิดเคส' → 'S01' */
function code_(status) { return String(status || '').split(' ')[0].trim(); }

/** แถวแรกที่ว่าง (คอลัมน์ A) ตั้งแต่ startRow; ถ้าเต็ม เพิ่มแถวใหม่และคัดลอกสูตรจากแถวก่อนหน้า */
function freeRow_(sh, startRow, formulaFromCol) {
  var last = Math.max(sh.getLastRow(), startRow);
  var colA = sh.getRange(startRow, 1, last - startRow + 1, 1).getValues();
  for (var i = 0; i < colA.length; i++) {
    if (colA[i][0] === '') return startRow + i;
  }
  var row = last + 1;
  if (formulaFromCol) {
    var width = sh.getLastColumn() - formulaFromCol + 1;
    sh.getRange(last, formulaFromCol, 1, width).copyTo(sh.getRange(row, formulaFromCol, 1, width));
  }
  return row;
}

/** แถวสุดท้ายที่มีข้อมูลในคอลัมน์ A (ไม่นับแถวที่มีแต่สูตรรอไว้) */
function lastDataRow_(sh, startRow) {
  var last = sh.getLastRow();
  if (last < startRow) return startRow - 1;
  var colA = sh.getRange(startRow, 1, last - startRow + 1, 1).getValues();
  for (var i = colA.length - 1; i >= 0; i--) if (colA[i][0] !== '') return startRow + i;
  return startRow - 1;
}

/** เพิ่มคอลัมน์ใหม่ต่อท้ายชีต Cases ถ้ายังไม่มี (ไม่แตะข้อมูลเดิม) */
function ensureColumns_() {
  var sh = sheet_(CFG.CASES);
  var keys = keys_(sh, CFG.CASES_KEY_ROW);
  EXTRA_COLS.forEach(function (c) {
    if (keys.indexOf(c[0]) >= 0) return;
    var col = keys.length + 1;
    sh.getRange(1, col, 3, 1).setValues([['เพิ่มเติม'], [c[1]], [c[0]]]);
    sh.getRange(CFG.CASES_START, col, Math.max(sh.getMaxRows() - CFG.CASES_START + 1, 1), 1).setNumberFormat(c[2]);
    keys.push(c[0]);
  });
}

/* ------------------------------------------------------------------ กฎสถานะ */

var OPEN_COMMON = ['owner', 'source', 'tracking_no', 'nim_tracking_no', 'incident_type', 'origin_dc', 'sender',
  'product_desc', 'product_group', 'size'];

/** ช่องที่ต้องกรอกตอนเปิดเคส (ขึ้นกับช่องทาง) */
function openMissing_(d) {
  var m = OPEN_COMMON.filter(function (k) { return blank_(d[k]); });
  if (d.incident_type === 'เสียหาย' && blank_(d.damage_type)) m.push('damage_type');
  if (d.source === SOURCES[0] && blank_(d.kex_notice_date)) m.push('kex_notice_date');
  if (d.source === SOURCES[1]) {
    ['cust_claim_date', 'nim_claim_no', 'goods_value'].forEach(function (k) { if (blank_(d[k])) m.push(k); });
  }
  if (!blank_(d.source) && SOURCES.indexOf(d.source) < 0) m.push('source');
  if (blank_(d.prescreen) || PRESCREEN.indexOf(d.prescreen) < 0) m.push('prescreen');
  if (d.prescreen === PRESCREEN[1] && blank_(d.not_eligible_reason)) m.push('not_eligible_reason');
  /* เข้าเงื่อนไข + ลูกค้ายื่นเคลมแล้ว → เริ่มเคลมทันที ต้องมีข้อมูลการยื่นเคลมและมูลค่าสินค้า */
  if (d.prescreen === PRESCREEN[0] && (d.source === SOURCES[1] || !blank_(d.cust_claim_date))) {
    ['cust_claim_date', 'nim_claim_no', 'goods_value'].forEach(function (k) { if (blank_(d[k]) && m.indexOf(k) < 0) m.push(k); });
  }
  if (!blank_(d.size) && SIZES.indexOf(d.size) < 0) m.push('size');
  return m;
}

/**
 * ทำงานตามปุ่มที่กด (แก้ d ในตัว) คืน { ok, missing[], message, log }
 * สถานะเคส: A1 → (C1 | X4 | X5 | X6) · C1 → (C2 | X6) · C2 = 2 ฝั่งเดินคู่กัน
 * ช่องทาง KEX แจ้ง: ตอนเปิดเคส ทีม Claim ตรวจเบื้องต้นไม่เข้าเงื่อนไข → ปิด X6 · ลูกค้าไม่ประสงค์เคลม (CC) → ปิด X4 ทันที
 * ฝั่ง KEX: K1 → K2 → K3 → KD · K2 ปฏิเสธ → อุทธรณ์ (K2) หรือ KX · ฝั่ง NIM: N2 → ND | NX (เมื่อ KEX ปฏิเสธ)
 */
function runAction_(action, d, today) {
  var cs = code_(d.status), ks = code_(d.kex_track), ns = code_(d.nim_track);
  var res = { ok: false, missing: [], message: '', log: '' };
  var WRONG = 'ขั้นนี้ทำไม่ได้ในสถานะปัจจุบัน — รีเฟรชหน้าแล้วลองใหม่';
  function need(keys) {
    var m = keys.filter(function (k) { return emptyField_(k, d[k]); });
    if (m.length) { res.missing = m; res.message = 'กรอกช่องที่บังคับให้ครบก่อน'; return false; }
    return true;
  }
  function setCase(c) { d.status = ST[c]; d.status_changed_at = today; if (c.charAt(0) === 'X') { d.closed_at = today; d.close_result = closeResult_(c); } }
  function setKex(c) { d.kex_track = ST[c]; d.kex_track_at = today; }
  function setNim(c) { d.nim_track = ST[c]; d.nim_track_at = today; }
  function wrong() { res.message = WRONG; return res; }

  switch (action) {
    case 'save':
      break;
    case 'customer_filed':
      if (cs !== 'A1') return wrong();
      if (d.prescreen === PRESCREEN[0]) {
        /* พิจารณาแล้วว่าเข้าเงื่อนไขตั้งแต่เปิดเคส → ลูกค้ายื่นเคลมแล้วเริ่มเคลมเลย */
        if (!need(['cust_claim_date', 'nim_claim_no', 'goods_value'])) return res;
        setCase('C2'); setKex('K1'); setNim('N2');
        if (blank_(d.claim_round)) d.claim_round = 1;
        res.log = 'ลูกค้ายื่นเคลมผ่านเว็บ · เลขเคลม NIM ' + d.nim_claim_no + ' · เข้าเงื่อนไข (พิจารณาตอนเปิดเคส) → เริ่มเคลม';
        break;
      }
      if (!need(['cust_claim_date', 'nim_claim_no'])) return res;
      setCase('C1');
      res.log = 'ลูกค้ายื่นเคลมผ่านเว็บ · เลขเคลม NIM ' + d.nim_claim_no;
      break;
    case 'close_noclaim':
      if (cs !== 'A1') return wrong();
      if (d.claim_intent !== 'ไม่ประสงค์เคลม') d.claim_intent = 'ไม่ประสงค์เคลม';
      setCase('X4');
      res.log = 'ไม่เคลม: ' + d.claim_intent + (d.cc_action ? ' · ' + d.cc_action : '');
      break;
    case 'close_nofile':
      if (cs !== 'A1') return wrong();
      setCase('X5');
      break;
    case 'eligible':
      if (cs !== 'C1') return wrong();
      if (!need(['cust_claim_date', 'goods_value'])) return res;
      setCase('C2'); setKex('K1'); setNim('N2');
      if (blank_(d.claim_round)) d.claim_round = 1;
      break;
    case 'not_eligible':
      if (cs !== 'C1' && cs !== 'A1') return wrong();
      if (!need(['not_eligible_reason'])) return res;
      if (cs === 'A1') d.prescreen = PRESCREEN[1];
      setCase('X6');
      res.log = 'ไม่เข้าเงื่อนไข: ' + d.not_eligible_reason;
      break;
    case 'reopen':
      /* ลูกค้ายื่นเคลมเข้ามาหลังเคสปิดก่อนเริ่มเคลม (ไม่เคลม / ลูกค้าไม่ยื่น / ไม่เข้าเงื่อนไข) → พิจารณาใหม่ */
      if (['X4', 'X5', 'X6'].indexOf(cs) < 0 || !blank_(d.kex_track)) return wrong();
      if (!need(['cust_claim_date', 'nim_claim_no'])) return res;
      res.log = 'ลูกค้ายื่นเคลม · พิจารณาใหม่ · เลขเคลม NIM ' + d.nim_claim_no + ' — ผลเดิม: ' + (d.close_result || closeResult_(cs)) +
        (d.not_eligible_reason ? ' (' + d.not_eligible_reason + ')' : '');
      d.not_eligible_reason = '';
      setCase('C1');
      d.closed_at = ''; d.close_result = '';
      break;
    case 'kex_submit':
      if (cs !== 'C2' || ks !== 'K1') return wrong();
      if (!need(['claim_submit_date', 'claim_amount'])) return res;
      setKex('K2');
      res.log = 'แจ้งเคลม KEX ' + d.claim_amount + (d.kex_claim_no ? ' · เลขเคลม ' + d.kex_claim_no : '');
      break;
    case 'kex_result':
      if (cs !== 'C2' || ks !== 'K2') return wrong();
      if (!need(['kex_decision', 'kex_decision_date'])) return res;
      if (d.kex_decision === 'ปฏิเสธ') {
        res.message = 'KEX ปฏิเสธ — เลือก "ยื่นอุทธรณ์" หรือ "ปิดฝั่ง KEX (ปฏิเสธ)"';
        return res;
      }
      if (!need(['approved_amount'])) return res;
      setKex('K3');
      res.log = 'KEX ' + d.kex_decision + ' ' + d.approved_amount;
      break;
    case 'kex_appeal':
      if (cs !== 'C2' || (ks !== 'K2' && ks !== 'K3')) return wrong();
      if (d.kex_decision !== 'ปฏิเสธ' && d.kex_decision !== 'อนุมัติบางส่วน') {
        res.message = 'อุทธรณ์ได้เมื่อ KEX ปฏิเสธ หรืออนุมัติบางส่วน';
        return res;
      }
      if (ks === 'K3' && !blank_(d.kex_paid_amount)) { res.message = 'รับเงินจาก KEX แล้ว อุทธรณ์ไม่ได้'; return res; }
      if (!need(['appeal_date', 'appeal_reason'])) return res;
      res.log = 'อุทธรณ์ — ผลเดิม: ' + d.kex_decision + (d.approved_amount !== '' ? ' ' + d.approved_amount : '') +
        (rejectTxt_(d) ? ' (' + rejectTxt_(d) + ')' : '') + ' · เหตุผลอุทธรณ์: ' + d.appeal_reason;
      d.claim_round = (Number(d.claim_round) || 1) + 1;
      d.kex_decision = ''; d.kex_decision_date = ''; d.approved_amount = ''; d.reject_reason = ''; d.reject_category = '';
      setKex('K2');
      break;
    case 'kex_close_reject':
      if (cs !== 'C2' || ks !== 'K2') return wrong();
      if (d.kex_decision !== 'ปฏิเสธ') { res.missing = ['kex_decision']; res.message = 'ปิดฝั่ง KEX ได้เมื่อผล KEX = ปฏิเสธ'; return res; }
      if (!need(['reject_category', 'reject_reason', 'kex_decision_date'])) return res;
      setKex('KX');
      res.log = 'KEX ปฏิเสธ: ' + rejectTxt_(d);
      break;
    case 'kex_noclaim':
      /* ไม่แจ้งเคลม KEX เลย (เช่น สินค้าที่ KEX ไม่รับเคลม หรือความผิดฝั่ง NIM) · NIM รับภาระเอง */
      if (cs !== 'C2' || ks !== 'K1') return wrong();
      if (!need(['reject_reason'])) return res;
      setKex('KN');
      res.log = 'ไม่เคลม KEX (NIM รับภาระ): ' + d.reject_reason;
      break;
    case 'kex_paid':
      if (cs !== 'C2' || ks !== 'K3') return wrong();
      if (!need(['kex_paid_date', 'kex_paid_amount'])) return res;
      setKex('KD');
      res.log = 'รับเงิน KEX ' + d.kex_paid_amount;
      break;
    case 'nim_paid':
      if (cs !== 'C2' || ns !== 'N2') return wrong();
      if (!need(['cust_paid_date', 'cust_paid_amount'])) return res;
      setNim('ND');
      res.log = 'โอนลูกค้า ' + d.cust_paid_amount;
      break;
    case 'cancel_nodamage':
      /* เข้าเงื่อนไขไปแล้ว แต่ตรวจพบภายหลังว่าไม่ต้องเคลม (เช่น สินค้าไม่เสียหาย ลูกค้ารับกลับเรียบร้อย)
         ทำได้เมื่อยังไม่ได้ยื่น KEX (K1 หรือ KN) และยังไม่ได้โอนลูกค้า → ปิด X6 · ไม่นับในยอดเงิน */
      if (cs !== 'C2' || (ks !== 'K1' && ks !== 'KN') || ns !== 'N2') return wrong();
      if (!need(['not_eligible_reason'])) return res;
      res.log = 'ยกเลิกเคลม · ' + d.not_eligible_reason + ' (เดิม: ' + nm_(d.kex_track) + ' / ' + nm_(d.nim_track) + ')';
      d.kex_track = ''; d.kex_track_at = today; d.nim_track = ''; d.nim_track_at = today;
      setCase('X6');
      break;
    case 'cust_cancel':
      /* ลูกค้ายกเลิกเคลมหลังแจ้ง KEX แล้ว (รอผล KEX หรือ KEX ปฏิเสธ) และยังไม่ได้โอนลูกค้า → ปิด X8
         ฝั่ง KEX = KC · ฝั่งลูกค้า = NC · ไม่นับในยอดค้างรับ KEX / ค้างโอนลูกค้า · KEX อนุมัติ/จ่ายแล้ว ใช้ไม่ได้ */
      if (cs !== 'C2' || (ks !== 'K2' && ks !== 'KX') || ns !== 'N2') return wrong();
      if (!need(['cancel_date', 'cancel_reason'])) return res;
      res.log = 'ลูกค้ายกเลิกเคลม · แจ้งวันที่ ' + d.cancel_date + ' · ' + d.cancel_reason + ' · ผล KEX เดิม: ' +
        (emptyField_('kex_decision', d.kex_decision) ? 'ยังไม่มีผล' : d.kex_decision) + (rejectTxt_(d) ? ' (' + rejectTxt_(d) + ')' : '') +
        (d.kex_claim_no ? ' · เลขเคลม KEX ' + d.kex_claim_no : '');
      setKex('KC');
      setNim('NC');
      setCase('X8');
      break;
    case 'nim_nopay':
      if (cs !== 'C2' || ns !== 'N2') return wrong();
      if (ks !== 'KX') { res.message = '"ไม่จ่าย" เลือกได้เมื่อฝั่ง KEX ปิดเพราะปฏิเสธแล้ว'; return res; }
      setNim('NX');
      break;
    default:
      res.message = 'ไม่รู้จักการทำงาน ' + action;
      return res;
  }

  /* ปิดเคสอัตโนมัติเมื่อทั้ง 2 ฝั่งเสร็จ */
  if (code_(d.status) === 'C2') {
    var k = code_(d.kex_track), n = code_(d.nim_track);
    if (k === 'KN' && n === 'ND') setCase('X7');
    else if ((k === 'KD' || k === 'KX') && (n === 'ND' || n === 'NX')) {
      setCase(k === 'KD' ? 'X1' : (n === 'ND' ? 'X2' : 'X3'));
    }
  }
  res.ok = true;
  return res;
}

/* ------------------------------------------------------------------ ย้ายข้อมูลจากรุ่นก่อน (ทำครั้งเดียวอัตโนมัติ) */

/** สถานะรุ่นก่อน → สถานะรุ่นนี้ (8 ขั้น S01–S08 · 5 ขั้น S1–S5 · รุ่นมีขั้น CC · รุ่นปิดเคส 5 แบบ) */
var NOCLAIM = ['ไม่ประสงค์เคลม', 'ไม่เข้าเงื่อนไข'];
function mapOld_(o) {
  var label = String(o.status || '').trim();
  var c = code_(label);
  var claimSubmitted = !blank_(o.claim_submit_date);
  var noClaim = NOCLAIM.indexOf(o.claim_intent) >= 0;
  /* ปิดแบบไม่เคลม: แยก "ไม่เข้าเงื่อนไข" (X6) ออกจาก "ไม่เคลม" (X4) */
  var nc = (!blank_(o.not_eligible_reason) || o.claim_intent === 'ไม่เข้าเงื่อนไข') ? 'X6' : 'X4';
  if (label === 'A1 รอ CC ประสานลูกค้า') return { st: noClaim ? nc : 'A1' };
  if (label === 'A2 รอลูกค้ายื่นเคลมผ่านเว็บ') return { st: 'A1' };
  if (label.indexOf('A3 ') === 0) return { st: nc };
  if (label === 'X4 ปิด · ไม่เคลม') return nc === 'X6' ? { st: 'X6' } : null;
  switch (c) {
    case 'S01': case 'S02': case 'S03': case 'S1': return { st: noClaim ? nc : 'A1' };
    case 'S04': case 'S2': return { st: nc };
    case 'S05': case 'S06': case 'S3': return { st: 'C2', k: claimSubmitted ? 'K2' : 'K1', n: 'N2' };
    case 'S07': case 'S4': return { st: 'C2', k: 'K3', n: 'N2' };
    case 'S08': case 'S5': return { st: 'C2', k: 'KD', n: 'N2' };
    case 'X1': return o.kex_track ? null : { st: 'X1', k: 'KD', n: 'ND' };
    case 'X2': return o.kex_track || o.not_eligible_reason || o.source ? null : { st: nc };
    case 'X3': return o.kex_track ? null : { st: 'X3', k: 'KX', n: 'NX' };
  }
  return null;
}

/** ตาราง Lists ตรงกับรุ่นนี้แล้วหรือยัง (รายการสถานะครบทุกตัว) */
function listsCurrent_(ls) {
  var have = ls.getRange(2, 1, LISTS_STATUS_ROWS, 1).getValues().map(function (r) { return String(r[0]); });
  return STATUS_LIST.every(function (st, i) { return have[i] === st[0] + ' ' + st[1]; });
}

function migrate_() {
  var ls = sheet_(CFG.LISTS);
  if (listsCurrent_(ls)) return;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (listsCurrent_(ls)) return;

    /* 1) ตารางสถานะในชีต Lists — เก็บ SLA ที่ตั้งเองไว้ (K2←S06/S3, K3←S07/S4, N2←S08/S5) */
    var oldSla = {}, oldName = {};
    ls.getRange(2, 2, LISTS_STATUS_ROWS, 3).getValues().forEach(function (r) {
      if (r[0] !== '' && r[2] !== '') oldSla[String(r[0])] = r[2];
      if (r[0] !== '') oldName[String(r[0])] = String(r[1]);
    });
    var fromOld = { A1: ['A2'], C1: ['C1'], K1: ['K1'], K2: ['S06', 'S3', 'K2'], K3: ['S07', 'S4', 'K3'], N2: ['S08', 'S5', 'N2'] };
    var rows = [];
    for (var i = 0; i < LISTS_STATUS_ROWS; i++) {
      var st = STATUS_LIST[i];
      if (!st) { rows.push(['', '', '', '', '']); continue; }
      var sla = st[2];
      (fromOld[st[0]] || []).forEach(function (oc) { if (oldSla[oc] !== undefined) sla = oldSla[oc]; });
      if (oldName[st[0]] === st[1] && oldSla[st[0]] !== undefined) sla = oldSla[st[0]]; /* สถานะเดิมชื่อเดิม: เก็บ SLA ที่ตั้งเอง */
      rows.push([st[0] + ' ' + st[1], st[0], st[1], sla, st[3]]);
    }
    ls.getRange(2, 1, LISTS_STATUS_ROWS, 5).setValues(rows);

    /* ตารางเดิมเป็นรุ่นแยกฝั่ง KEX/NIM อยู่แล้ว (มี K1) = แค่เพิ่ม/แก้รายการสถานะ · ไม่ต้องแปลงข้อมูลเคสหรือตัวเลือกจากรุ่นเก่า */
    if (oldName.K1 !== undefined) { SpreadsheetApp.flush(); return; }

    /* 2) ตัวเลือก: ความประสงค์ผู้รับ / ความประสงค์เคลม */
    var opt = function (col, items) {
      var vals = [];
      for (var r = 0; r < 100; r++) vals.push([items[r] || '']);
      ls.getRange(2, col, 100, 1).setValues(vals);
    };
    if (String(ls.getRange(2, 10).getValue()) === 'ส่งต่อปลายทาง' || ls.getRange(2, 10).getValue() === '') {
      ls.getRange(1, 10).setValue('ความประสงค์ผู้รับ (CC)');
      opt(10, ['นำส่ง', 'ส่งคืน', 'ทำลาย']);
    }
    opt(11, ['ประสงค์เคลม', 'ไม่ประสงค์เคลม']);

    /* 3) เคสเดิม → สถานะใหม่ */
    ensureColumns_();
    var data = readCases_();
    var col = function (k) { return data.keys.indexOf(k) + 1; };
    data.rows.forEach(function (o) {
      var m = mapOld_(o);
      if (!m) {
        var cc = code_(o.status);
        if (cc.charAt(0) === 'X' && blank_(o.close_result)) data.sh.getRange(o._row, col('close_result')).setValue(closeResult_(cc));
        return;
      }
      var at = o.status_changed_at || o.opened_at || '';
      data.sh.getRange(o._row, col('status')).setValue(ST[m.st]);
      if (m.st.charAt(0) === 'X') {
        if (blank_(o.closed_at)) data.sh.getRange(o._row, col('closed_at')).setValue(toSheet_('closed_at', at));
        data.sh.getRange(o._row, col('close_result')).setValue(closeResult_(m.st));
      }
      if (blank_(o.source)) data.sh.getRange(o._row, col('source')).setValue(SOURCES[0]);
      if (m.k) {
        data.sh.getRange(o._row, col('kex_track')).setValue(ST[m.k]);
        data.sh.getRange(o._row, col('kex_track_at')).setValue(toSheet_('kex_track_at', at));
      }
      if (m.n) {
        data.sh.getRange(o._row, col('nim_track')).setValue(ST[m.n]);
        data.sh.getRange(o._row, col('nim_track_at')).setValue(toSheet_('nim_track_at', at));
      }
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ Read */

/* ซ่อมเคสที่เปลี่ยนเป็นสถานะปิด (X…) ตรงในชีต โดยไม่ผ่านหน้าเว็บ → ไม่มีวันที่ปิด / ผลการปิด
   เติมให้อัตโนมัติ + บันทึก History · ชุดแรก (ก่อน พ.ย. 69) ใช้วันที่ 24 ต.ค. 69 ตามที่ทีมยืนยัน หลังจากนั้นใช้วันที่ซ่อม */
function repairClosed_() {
  var data = readCases_(), keys = data.keys;
  var ci = keys.indexOf('closed_at'), ri = keys.indexOf('close_result');
  if (ci < 0 || ri < 0) return 0;
  var today = Utilities.formatDate(new Date(), CFG.TZ, 'yyyy-MM-dd');
  var day = today < '2026-11-01' ? '2026-10-24' : today, n = 0;
  data.rows.forEach(function (o) {
    var c = code_(o.status);
    if (c.charAt(0) !== 'X' || !blank_(o.closed_at)) return;
    data.sh.getRange(o._row, ci + 1).setValue(toSheet_('closed_at', day));
    if (blank_(o.close_result)) data.sh.getRange(o._row, ri + 1).setValue(closeResult_(c));
    log_(o.case_id, 'ปิดในชีต (ซ่อมข้อมูล)', nm_(o.status) + ' · เปลี่ยนสถานะตรงในชีต ไม่ผ่านหน้าเว็บ · ใส่วันที่ปิด ' + day);
    n++;
  });
  if (n) SpreadsheetApp.flush();
  return n;
}

/* เคสที่แจ้งเคลม KEX แล้วและรอผล (K2) แต่ช่องผลพิจารณา KEX ว่าง → ใส่รอพิจารณา + บันทึก History
   (เคสเดิมก่อนรุ่น 16 ธ.ค. หรือเคสที่เปลี่ยนสถานะตรงในชีต) · ไม่แตะเคสที่มีผลอยู่แล้ว หรือฝั่ง KEX ขั้นอื่น */
function fillKexPending_() {
  var data = readCases_(), di = data.keys.indexOf('kex_decision');
  if (di < 0) return 0;
  var n = 0;
  data.rows.forEach(function (o) {
    if (code_(o.kex_track) !== 'K2' || !blank_(o.kex_decision)) return;
    var v = kexPendingFor_(o);
    data.sh.getRange(o._row, di + 1).setValue(v);
    log_(o.case_id, 'เติมผลพิจารณา KEX = ' + v + ' (ระบบ)', 'แจ้งเคลม KEX แล้ว รอผล · ช่องผลพิจารณาเดิมว่าง');
    n++;
  });
  if (n) SpreadsheetApp.flush();
  return n;
}

function getBootstrap() {
  ensureColumns_();
  migrate_();
  repairClosed_();
  fillKexPending_();
  var ls = sheet_(CFG.LISTS);
  if (ls.getRange(1, PRODUCT_GROUP_COL).getValue() === '') {
    ls.getRange(1, PRODUCT_GROUP_COL).setValue('กลุ่มสินค้า');
    ls.getRange(2, PRODUCT_GROUP_COL, PRODUCT_GROUPS.length, 1).setValues(PRODUCT_GROUPS.map(function (g) { return [g]; }));
  }
  var rcCol = rejectCatCol_(ls);
  var grid = ls.getRange(1, 1, 101, Math.max(PRODUCT_GROUP_COL, rcCol)).getValues();
  var statuses = [];
  for (var r = 1; r <= LISTS_STATUS_ROWS; r++) {
    if (grid[r][0] === '') continue;
    statuses.push({ label: grid[r][0], code: grid[r][1], sla: grid[r][3] === '' ? null : Number(grid[r][3]), group: grid[r][4] });
  }
  var colKeys = { 7: 'incident_type', 8: 'damage_type', 9: 'cause', 10: 'cc_action', 11: 'claim_intent',
    12: 'kex_decision', 13: 'service_type', 14: 'customer_type', 15: 'owner', 16: 'origin_dc', 17: 'dest_province',
    18: 'unit', 19: 'incident_location', 20: 'channel', 21: 'product_group' };
  colKeys[rcCol] = 'reject_category';
  var lists = {};
  Object.keys(colKeys).forEach(function (c) {
    var items = [];
    for (var r = 1; r < grid.length; r++) {
      var v = grid[r][Number(c) - 1];
      if (v !== '' && v !== null) items.push(String(v));
    }
    lists[colKeys[c]] = items;
  });
  lists.source = SOURCES.slice();
  lists.prescreen = PRESCREEN.slice();
  lists.size = SIZES.slice();
  lists.overpay_action = OVERPAY_ACTIONS.slice();
  lists.claim_intent = (lists.claim_intent || []).filter(function (v) { return v !== 'ไม่เข้าเงื่อนไข'; }); /* ไม่เข้าเงื่อนไข = ทีม Claim ตัดสิน (prescreen) */
  lists.kex_decision = (lists.kex_decision || []).filter(function (v) { return !isKexPending_(v); }); /* รอพิจารณา = ระบบใส่เอง ไม่ใช่ตัวเลือกผล */
  return {
    statuses: statuses,
    autoCloseDays: AUTO_CLOSE_DAYS,
    lists: lists,
    volumes: getVolumes_(),
    user: userEmail_(),
    sheetUrl: ss_().getUrl(),
    version: VERSION,
    today: Utilities.formatDate(new Date(), CFG.TZ, 'yyyy-MM-dd')
  };
}

function getVolumes_() {
  var sh = ss_().getSheetByName(CFG.MONTHLY);
  if (!sh) return [];
  var n = sh.getLastRow() - CFG.MONTHLY_START + 1;
  if (n < 1) return [];
  return sh.getRange(CFG.MONTHLY_START, 1, n, 2).getValues()
    .filter(function (r) { return r[0] instanceof Date; })
    .map(function (r) {
      return { month: Utilities.formatDate(r[0], CFG.TZ, 'yyyy-MM'), volume: r[1] === '' ? null : Number(r[1]) };
    });
}

function readCases_() {
  var sh = sheet_(CFG.CASES);
  var keys = keys_(sh, CFG.CASES_KEY_ROW);
  var n = lastDataRow_(sh, CFG.CASES_START) - CFG.CASES_START + 1;
  if (n < 1) return { sh: sh, keys: keys, rows: [] };
  var vals = sh.getRange(CFG.CASES_START, 1, n, keys.length).getValues();
  var rows = [];
  vals.forEach(function (r, i) {
    if (r[0] === '') return;
    var o = { _row: CFG.CASES_START + i };
    keys.forEach(function (k, j) { if (k) o[k] = toClient_(r[j]); });
    rows.push(o);
  });
  return { sh: sh, keys: keys, rows: rows };
}

function readFollowups_() {
  var sh = sheet_(CFG.FU);
  var keys = keys_(sh, CFG.FU_KEY_ROW);
  var n = lastDataRow_(sh, CFG.FU_START) - CFG.FU_START + 1;
  if (n < 1) return [];
  return sh.getRange(CFG.FU_START, 1, n, keys.length).getValues()
    .filter(function (r) { return r[0] !== ''; })
    .map(function (r) {
      var o = {};
      keys.forEach(function (k, j) { if (k) o[k] = toClient_(r[j]); });
      return o;
    });
}

function historySheet_() {
  var sh = ss_().getSheetByName(CFG.HISTORY);
  if (!sh) {
    sh = ss_().insertSheet(CFG.HISTORY);
    sh.getRange(1, 1, 1, 5).setValues([['เวลา', 'เลขเคส', 'ผู้ใช้', 'การทำงาน', 'รายละเอียด']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function log_(caseId, action, detail) {
  historySheet_().appendRow([new Date(), caseId, userEmail_(), action, detail || '']);
}

/** ข้อมูลทุกเคส (ใช้ทุกหน้า) */
function getCases(fuIn) {
  var data = readCases_();
  var fu = fuIn || readFollowups_();
  var count = {};
  fu.forEach(function (f) { count[f.case_id] = (count[f.case_id] || 0) + 1; });
  data.rows.forEach(function (o) { o.followup_count = count[o.case_id] || 0; });
  return data.rows;
}

/** รายละเอียดเคสเดียว + การติดตาม + ประวัติ */
function getCaseDetail(caseId, casesIn, fuIn) {
  var c = (casesIn || readCases_().rows).filter(function (o) { return o.case_id === caseId; })[0];
  if (!c) throw new Error('ไม่พบเคส ' + caseId);
  var allFu = fuIn || readFollowups_();
  c.followup_count = allFu.filter(function (f) { return f.case_id === caseId; }).length;
  var fu = allFu.filter(function (f) { return f.case_id === caseId; })
    .sort(function (a, b) { return String(b.followup_date).localeCompare(String(a.followup_date)); });
  var hs = historySheet_();
  var hist = [];
  if (hs.getLastRow() > 1) {
    hist = hs.getRange(2, 1, hs.getLastRow() - 1, 5).getValues()
      .filter(function (r) { return r[1] === caseId; })
      .map(function (r) {
        var at = r[0] instanceof Date ? Utilities.formatDate(r[0], CFG.TZ, 'yyyy-MM-dd HH:mm') : String(r[0]);
        return { at: at, user: r[2], action: r[3], detail: r[4] };
      })
      .reverse();
  }
  return { caseData: c, followups: fu, history: hist };
}

/* ------------------------------------------------------------------ Write */

function nextCaseId_(rows) {
  var prefix = 'CLM-' + Utilities.formatDate(new Date(), CFG.TZ, 'yyMM') + '-';
  var max = 0;
  rows.forEach(function (o) {
    var id = String(o.case_id);
    if (id.indexOf(prefix) === 0) max = Math.max(max, Number(id.slice(prefix.length)) || 0);
  });
  return prefix + ('0000' + (max + 1)).slice(-4);
}

/**
 * บันทึกเคส
 * p = { case_id (ว่าง = เคสใหม่), fields: {...}, action: 'save' | ชื่อปุ่ม (ดู runAction_) }
 * คืน { ok, case_id, status, kex_track, nim_track, missing[], message, cases, detail }
 */
function saveCase(p) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    ensureColumns_();
    var data = readCases_();
    var sh = data.sh, keys = data.keys;
    var lastInput = keys.indexOf(CFG.LAST_INPUT_KEY);
    if (lastInput < 0) throw new Error('ไม่พบคอลัมน์ ' + CFG.LAST_INPUT_KEY + ' ในชีต Cases');
    var inputKeys = keys.slice(0, lastInput + 1);
    var extraKeys = EXTRA_COLS.map(function (c) { return c[0]; }).filter(function (k) { return keys.indexOf(k) >= 0; });
    var allInput = inputKeys.concat(extraKeys);
    var calcStartCol = lastInput + 2;

    var isNew = !p.case_id;
    var cur = isNew ? {} : data.rows.filter(function (o) { return o.case_id === p.case_id; })[0];
    if (!cur) return { ok: false, missing: [], message: 'ไม่พบเคส ' + p.case_id };

    var d = {};
    allInput.forEach(function (k) { d[k] = blank_(cur[k]) ? '' : cur[k]; });
    var f = p.fields || {};
    allInput.forEach(function (k) {
      if (PROTECTED.indexOf(k) >= 0) return;
      if (Object.prototype.hasOwnProperty.call(f, k)) d[k] = blank_(f[k]) ? '' : String(f[k]).trim();
    });

    if (!blank_(d.size)) d.size = normSize_(d.size);
    if (!blank_(d.report_month)) d.report_month = normMonth_(d.report_month);
    if (isNew) {
      var om = openMissing_(d);
      if (om.length) return { ok: false, missing: om, message: 'กรอกช่องที่บังคับให้ครบก่อนเปิดเคส' };
    } else if (blank_(d.tracking_no)) {
      return { ok: false, missing: ['tracking_no'], message: 'กรุณาใส่เลข Tracking KEX' };
    }
    var dup = data.rows.filter(function (o) {
      return String(o.tracking_no).trim() === String(d.tracking_no).trim() && o.case_id !== cur.case_id;
    })[0];
    if (dup) {
      var dc = code_(dup.status);
      return { ok: false, missing: ['tracking_no'],
        message: 'Tracking KEX นี้มีอยู่แล้วในเคส ' + dup.case_id + ' · ' + nm_(dup.status) +
          (dup.not_eligible_reason ? ' · เหตุผล: ' + dup.not_eligible_reason : '') + ' (1 เคส = 1 Tracking KEX)',
        dup: { case_id: dup.case_id, status: dup.status, closed_at: dup.closed_at || '', reason: dup.not_eligible_reason || '',
          prescreen: dup.prescreen || '', reopenable: ['X4', 'X5', 'X6'].indexOf(dc) >= 0 && blank_(dup.kex_track) } };
    }

    var todayStr = Utilities.formatDate(new Date(), CFG.TZ, 'yyyy-MM-dd');
    if (isNew) {
      d.case_id = nextCaseId_(data.rows);
      /* เปิดเคส + พิจารณาเงื่อนไขในครั้งเดียว
         ไม่เข้าเงื่อนไข → X6 · KEX แจ้ง + ลูกค้าไม่ประสงค์เคลม → X4
         ลูกค้ายื่นเคลมแล้ว (ช่องทางเว็บ หรือ KEX แจ้งที่กรอกวันที่ยื่นเคลม): เข้าเงื่อนไข → C2 (K1 + N2) · รอตรวจสอบ → C1
         KEX แจ้งที่ลูกค้ายังไม่ยื่น → A1 (เข้าเงื่อนไขแล้ว: พอลูกค้ายื่น กดครั้งเดียวไป C2) */
      var filed = d.source === SOURCES[1] || !blank_(d.cust_claim_date);
      d.status = (d.prescreen === PRESCREEN[1] || d.claim_intent === 'ไม่เข้าเงื่อนไข') ? ST.X6
        : (d.source === SOURCES[0] && d.claim_intent === 'ไม่ประสงค์เคลม') ? ST.X4
        : !filed ? ST.A1
        : d.prescreen === PRESCREEN[0] ? ST.C2 : ST.C1;
      if (code_(d.status) === 'C2') {
        d.kex_track = ST.K1; d.kex_track_at = todayStr; d.nim_track = ST.N2; d.nim_track_at = todayStr;
        if (blank_(d.claim_round)) d.claim_round = 1;
      }
      d.opened_at = todayStr;
      d.status_changed_at = todayStr;
      if (blank_(d.report_month)) d.report_month = autoMonth_(d);
      if (code_(d.status).charAt(0) === 'X') { d.closed_at = todayStr; d.close_result = closeResult_(code_(d.status)); }
    }
    if (blank_(d.report_month)) d.report_month = autoMonth_(d); /* เคสเดิมที่ยังไม่มีรอบเดือน */
    var before = { status: d.status, kex: d.kex_track, nim: d.nim_track, over: cur.overpay_action || '' };
    var row = isNew ? null : cur._row;
    var writeRow = function () {
      syncKexPending_(d);
      if (!row) row = freeRow_(sh, CFG.CASES_START, calcStartCol);
      var out = inputKeys.map(function (k) { return toSheet_(k, d[k]); });
      sh.getRange(row, 1, 1, inputKeys.length).setValues([out]);
      extraKeys.forEach(function (k) { sh.getRange(row, keys.indexOf(k) + 1).setValue(toSheet_(k, d[k])); });
      SpreadsheetApp.flush();
    };

    var r = runAction_(p.action || 'save', d, todayStr);
    if (!r.ok) {
      /* ยืนยันไม่ผ่าน: เคสเดิมยังบันทึกข้อมูลที่กรอกไว้ (สถานะไม่เปลี่ยน) เพื่อไม่ให้ข้อมูลหาย */
      if (isNew) return { ok: false, missing: r.missing, message: r.message };
      d.status = before.status; d.kex_track = before.kex; d.nim_track = before.nim;
      writeRow();
      log_(d.case_id, 'แก้ไขข้อมูล', '');
      return bundle_({ ok: false, saved: true, case_id: d.case_id, missing: r.missing, message: r.message }, d.case_id);
    }

    writeRow();
    if (isNew) log_(d.case_id, 'เปิดเคส', d.source + ' · Tracking KEX ' + d.tracking_no +
      (d.prescreen ? ' · พิจารณาเงื่อนไข: ' + d.prescreen : '') +
      (d.claim_intent ? ' · ' + d.claim_intent : '') + (d.cc_action ? ' · ' + d.cc_action : '') +
      (code_(d.status) !== 'A1' ? ' → ' + nm_(d.status) : ''));
    var changed = false;
    if (d.status !== before.status && !isNew) { log_(d.case_id, nm_(before.status) + ' → ' + nm_(d.status), r.log || ''); changed = true; }
    if (d.kex_track !== before.kex) { log_(d.case_id, 'เคลมกับ KEX: ' + nm_(before.kex) + ' → ' + nm_(d.kex_track), r.log || ''); changed = true; }
    if (d.nim_track !== before.nim) { log_(d.case_id, 'โอนเงินลูกค้า: ' + nm_(before.nim) + ' → ' + nm_(d.nim_track), r.log || ''); changed = true; }
    if (!isNew && d.overpay_action && d.overpay_action !== before.over) {
      log_(d.case_id, 'จัดการยอด KEX โอนเกิน: ' + d.overpay_action, (d.overpay_date ? 'วันที่ ' + d.overpay_date : '') + (d.overpay_note ? ' · ' + d.overpay_note : ''));
      changed = true;
    }
    if (!changed && !isNew) log_(d.case_id, r.log ? 'อัปเดต' : 'แก้ไขข้อมูล', r.log || '');

    return bundle_({ ok: true, case_id: d.case_id, status: d.status, kex_track: d.kex_track, nim_track: d.nim_track,
      missing: [], message: 'บันทึกแล้ว' }, d.case_id);
  } finally {
    lock.releaseLock();
  }
}

/** เพิ่มบันทึกการติดตาม p = { case_id, followup_date, channel, by, detail, result } */
function addFollowup(p) {
  if (!p || !p.case_id) return { ok: false, message: 'ไม่มีเลขเคส' };
  if (blank_(p.followup_date) || blank_(p.detail)) return { ok: false, message: 'กรอกวันที่และรายละเอียดการติดตาม' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var c = readCases_().rows.filter(function (o) { return o.case_id === p.case_id; })[0];
    if (!c) return { ok: false, message: 'ไม่พบเคส ' + p.case_id };
    var sh = sheet_(CFG.FU);
    var row = freeRow_(sh, CFG.FU_START, 2);
    sh.getRange(row, 1).setValue(p.case_id);
    sh.getRange(row, 3, 1, 6).setValues([[
      toDate_(p.followup_date), Number(c.claim_round) || '', p.channel || '', p.by || userEmail_(),
      String(p.detail).trim(), String(p.result || '').trim()
    ]]);
    SpreadsheetApp.flush();
    return bundle_({ ok: true, message: 'เพิ่มบันทึกการติดตามแล้ว' }, p.case_id);
  } finally {
    lock.releaseLock();
  }
}


/* ------------------------------------------------------------------ นำเข้าเคสจากชีต Import (เมนู KEX Claim) */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('KEX Claim')
    .addItem('นำเข้าเคสจากชีต Import', 'importFromSheet')
    .addItem('อัปเดตจากไฟล์เคลม NIM (ชีต ClaimNIM)', 'updateFromClaimSheet')
    .addItem('เติมข้อมูลเคสเดิม (ชีต UpdateCases)', 'updateCasesFromSheet')
    .addItem('อัปเดตสถานะเคส (ชีต UpdateStatus)', 'updateStatusFromSheet')
    .addSeparator()
    .addItem('ตั้งปิดอัตโนมัติทุกเช้า 08:00 (ทำครั้งเดียว)', 'installAutoClose')
    .addItem('ปิดเคสลูกค้าไม่ยื่นเคลม (เกิน ' + AUTO_CLOSE_DAYS + ' วัน) ตอนนี้', 'autoCloseNoFileNow')
    .addToUi();
}

/** เรียกจากเมนูครั้งเดียว: ตั้งเวลาให้ autoCloseNoFile ทำงานทุกวันช่วง 08:00–09:00 (เวลาไทย) · กดซ้ำได้ ไม่ซ้อนกัน */
function installAutoClose() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'autoCloseNoFile') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('autoCloseNoFile').timeBased().everyDays(1).atHour(8).inTimezone(CFG.TZ).create();
  try { SpreadsheetApp.getUi().alert('ตั้งปิดอัตโนมัติแล้ว', 'ทุกวันเวลาประมาณ 08:00 ระบบจะปิดเคสที่รอลูกค้ายื่นเคลมเกิน ' + AUTO_CLOSE_DAYS + ' วัน (นับจากวันที่บันทึกเคส) เป็น "ลูกค้าไม่ยื่นเคลม"', SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
}

function autoCloseNoFileNow() {
  var n = autoCloseNoFile();
  try { SpreadsheetApp.getUi().alert('ปิดเคสลูกค้าไม่ยื่นเคลม', 'ปิดแล้ว ' + n + ' เคส', SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
  return n;
}

/** ตัวตั้งเวลาเรียกทุกเช้า: เคสรอลูกค้ายื่นเคลม (A1) ที่บันทึกมาแล้ว ≥ AUTO_CLOSE_DAYS วัน → ปิด X5 · ไม่มีวันที่บันทึกเคส → ข้าม */
function autoCloseNoFile() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var data = readCases_(), keys = data.keys, n = 0;
    var today = Utilities.formatDate(new Date(), CFG.TZ, 'yyyy-MM-dd');
    var setv = function (row, k, v) { var c = keys.indexOf(k); if (c >= 0) data.sh.getRange(row, c + 1).setValue(toSheet_(k, v)); };
    data.rows.forEach(function (o) {
      if (code_(o.status) !== 'A1') return;
      var d = autoCloseDue_(o.opened_at);
      if (!d || today < d) return;
      setv(o._row, 'status', ST.X5); setv(o._row, 'status_changed_at', today);
      setv(o._row, 'closed_at', today); setv(o._row, 'close_result', closeResult_('X5'));
      log_(o.case_id, nm_(ST.A1) + ' → ' + nm_(ST.X5), 'ปิดอัตโนมัติ · ลูกค้าไม่ยื่นเคลมภายใน ' + AUTO_CLOSE_DAYS + ' วันหลังบันทึกเคส (' + o.opened_at + ')');
      n++;
    });
    if (n) SpreadsheetApp.flush();
    return n;
  } finally {
    lock.releaseLock();
  }
}

/** วันที่ครบกำหนดปิด = วันที่บันทึกเคส + AUTO_CLOSE_DAYS วัน (yyyy-MM-dd) */
function autoCloseDue_(opened) {
  var m = String(opened || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  var t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + AUTO_CLOSE_DAYS));
  return Utilities.formatDate(t, 'UTC', 'yyyy-MM-dd');
}

/** เรียกจากเมนู: อ่านชีต Import แล้วเปิดเคสให้ทุกแถว แสดงผลเป็นกล่องข้อความ */
function importFromSheet() {
  var r = importCases_();
  var msg = 'นำเข้าแล้ว ' + r.added + ' เคส' + (r.first ? ' (' + r.first + ' ถึง ' + r.last + ')' : '') +
    '\nข้าม ' + r.skipped.length + ' แถว' + (r.skipped.length ? ':\n' + r.skipped.slice(0, 30).join('\n') : '');
  try { SpreadsheetApp.getUi().alert('นำเข้าเคส', msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
  return r;
}

/**
 * ชีต Import: แถว 1 = ชื่อภาษาไทย, แถว 2 = key (source, tracking_no, ...), ข้อมูลเริ่มแถว 3
 * ไม่มีเลขเคลม NIM → รอลูกค้ายื่นเคลม · ลูกค้ายื่นเอง + มีเลขเคลม NIM → รอพิจารณาเงื่อนไข · ข้ามแถวที่ Tracking KEX ซ้ำ
 */
function importCases_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensureColumns_();
    migrate_();
    var imp = ss_().getSheetByName('Import');
    if (!imp) throw new Error('ไม่พบชีตชื่อ Import');
    var grid = imp.getDataRange().getValues();
    var ikeys = grid[1].map(function (k) { return String(k).trim(); });
    var data = readCases_();
    var sh = data.sh, keys = data.keys;
    var lastInput = keys.indexOf(CFG.LAST_INPUT_KEY);
    var inputKeys = keys.slice(0, lastInput + 1);
    var extraKeys = EXTRA_COLS.map(function (c) { return c[0]; }).filter(function (k) { return keys.indexOf(k) >= 0; });
    var calcStartCol = lastInput + 2;
    var seen = {};
    data.rows.forEach(function (o) { seen[String(o.tracking_no).trim()] = o.case_id; });
    var today = Utilities.formatDate(new Date(), CFG.TZ, 'yyyy-MM-dd');
    var res = { added: 0, skipped: [], first: '', last: '' };
    var allRows = data.rows.slice();

    for (var i = 2; i < grid.length; i++) {
      var d = {};
      ikeys.forEach(function (k, j) {
        if (!k) return;
        var v = grid[i][j];
        d[k] = (v instanceof Date) ? Utilities.formatDate(v, CFG.TZ, 'yyyy-MM-dd') : (blank_(v) ? '' : String(v).trim());
      });
      var trk = d.tracking_no || '';
      if (!trk) { if (ikeys.some(function (k, j) { return k && !blank_(grid[i][j]); })) res.skipped.push('แถว ' + (i + 1) + ': ไม่มี Tracking KEX'); continue; }
      if (seen[trk]) { res.skipped.push('แถว ' + (i + 1) + ': ' + trk + ' มีอยู่แล้วในเคส ' + seen[trk]); continue; }
      if (SOURCES.indexOf(d.source) < 0) { res.skipped.push('แถว ' + (i + 1) + ': ช่องทางไม่ถูกต้อง (' + d.source + ')'); continue; }

      d.case_id = nextCaseId_(allRows);
      /* ยังไม่มีเลขเคลม NIM = ลูกค้ายังไม่ได้แจ้งเคลมเข้าระบบ → รอลูกค้ายื่นเคลม */
      d.status = (d.source === SOURCES[1] && !blank_(d.nim_claim_no)) ? ST.C1 : ST.A1;
      d.opened_at = today;
      d.status_changed_at = today;
      if (!blank_(d.size)) d.size = normSize_(d.size);
      d.report_month = normMonth_(d.report_month) || autoMonth_(d);
      var row = freeRow_(sh, CFG.CASES_START, calcStartCol);
      sh.getRange(row, 1, 1, inputKeys.length).setValues([inputKeys.map(function (k) { return toSheet_(k, d[k]); })]);
      /* เขียนทุกคอลัมน์เพิ่มเติม (รวมช่องว่าง) กันค่าค้างจากแถวที่คัดลอกสูตรมา */
      extraKeys.forEach(function (k) { sh.getRange(row, keys.indexOf(k) + 1).setValue(toSheet_(k, d[k])); });
      log_(d.case_id, 'เปิดเคส (นำเข้า)', d.source + ' · Tracking KEX ' + trk);
      seen[trk] = d.case_id;
      allRows.push({ case_id: d.case_id });
      res.added++;
      if (!res.first) res.first = d.case_id;
      res.last = d.case_id;
    }
    SpreadsheetApp.flush();
    return res;
  } finally {
    lock.releaseLock();
  }
}


/* ------------------------------------------------------------------ อัปเดตเคสจากไฟล์เคลม NIM (ชีต ClaimNIM) */

/** เรียกจากเมนู */
function updateFromClaimSheet() {
  var r = updateFromClaims_();
  var msg = 'อัปเดตแล้ว ' + r.updated + ' เคส (' + r.bills + ' บิล)\n' +
    Object.keys(r.byResult).map(function (k) { return '· ' + k + ': ' + r.byResult[k] + ' เคส'; }).join('\n') +
    (r.reopened ? '\nเปิดเคสที่ปิด (ลูกค้าไม่ยื่นเคลม) กลับมา: ' + r.reopened + ' เคส' : '') +
    (r.unchanged ? '\nอัปเดตไว้แล้วก่อนหน้า (ไม่เปลี่ยน): ' + r.unchanged + ' เคส' : '') +
    '\nบิลในไฟล์ที่ไม่มีเคสในระบบ: ' + r.notFound +
    (r.skipped.length ? '\nข้าม ' + r.skipped.length + ' เคส (ทีมเดินสถานะไปแล้ว):\n' + r.skipped.slice(0, 20).join('\n') : '');
  try { SpreadsheetApp.getUi().alert('อัปเดตจากไฟล์เคลม NIM', msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
  return r;
}

/**
 * ชีต ClaimNIM: แถว 1 = ชื่อภาษาไทย, แถว 2 = key, ข้อมูลเริ่มแถว 3
 * key: nim_tracking_no (เลขที่บิล), nim_claim_no, cust_claim_date, nim_claim_status, approved_by_nim
 * จับคู่ด้วยเลข Tracking NIM · อัปเดตเฉพาะเคสที่ยังอยู่ "รอลูกค้ายื่นเคลม" หรือ "รอพิจารณาเงื่อนไข"
 * A00 → รอพิจารณาเงื่อนไข · A03/A04 → กำลังเคลม (รอแจ้งเคลม KEX + รอโอนลูกค้า) · A89 → ปิด · ไม่เข้าเงื่อนไข · CC = ไม่ใช้
 */
function updateFromClaims_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensureColumns_();
    migrate_();
    var src = ss_().getSheetByName('ClaimNIM');
    if (!src) throw new Error('ไม่พบชีตชื่อ ClaimNIM');
    var grid = src.getDataRange().getValues();
    var ik = grid[1].map(function (k) { return String(k).trim(); });
    var col = function (k) { return ik.indexOf(k); };
    var dstr = function (v) { return (v instanceof Date) ? Utilities.formatDate(v, CFG.TZ, 'yyyy-MM-dd') : String(v || '').trim(); };

    /* 1 บิล อาจมีหลายรายการเคลม: ไม่ใช้ CC (ยกเลิก) · ถ้ามีหลายรายการ ใช้วันที่เอกสารล่าสุด */
    var claims = {};
    for (var i = 2; i < grid.length; i++) {
      var bill = String(grid[i][col('nim_tracking_no')] || '').trim();
      if (!bill) continue;
      var st = String(grid[i][col('nim_claim_status')] || '').trim();
      var stc = st.split(/\s+/)[0];
      if (stc === 'CC') continue;
      var rec = { claimNo: String(grid[i][col('nim_claim_no')] || '').trim(), date: dstr(grid[i][col('cust_claim_date')]),
        st: st, stc: stc, amount: grid[i][col('approved_by_nim')] };
      if (!claims[bill] || rec.date > claims[bill].date) claims[bill] = rec;
    }

    var data = readCases_();
    var sh = data.sh, keys = data.keys;
    var setv = function (row, k, v) { var c = keys.indexOf(k); if (c >= 0) sh.getRange(row, c + 1).setValue(toSheet_(k, v)); };
    var today = Utilities.formatDate(new Date(), CFG.TZ, 'yyyy-MM-dd');
    var res = { updated: 0, bills: 0, notFound: 0, unchanged: 0, byResult: {}, skipped: [] };
    var byBill = {};
    data.rows.forEach(function (o) { var b = String(o.nim_tracking_no || '').trim(); if (b) (byBill[b] = byBill[b] || []).push(o); });

    Object.keys(claims).forEach(function (bill) {
      var c = claims[bill], cases = byBill[bill];
      if (!cases) { res.notFound++; return; }
      var touched = false;
      cases.forEach(function (o) {
        var cs = code_(o.status);
        var to = c.stc === 'A00' ? 'C1' : (c.stc === 'A03' || c.stc === 'A04') ? 'C2' : c.stc === 'A89' ? 'X6' : '';
        /* อัปเดตจากเลขเคลมนี้ไปแล้ว (หรือทีมเดินสถานะต่อไปแล้ว) → ไม่แตะ */
        /* เคสปิดเพราะลูกค้าไม่ยื่นเคลม (X5) ที่ยังไม่ได้ยื่น KEX → ลูกค้ายื่นมาทีหลัง เปิดกลับมาได้ */
        var reopen = cs === 'X5' && blank_(o.kex_track);
        if (String(o.nim_claim_no || '').trim() === c.claimNo && (cs === to || (cs !== 'A1' && cs !== 'C1' && !reopen))) { res.unchanged++; return; }
        if (cs !== 'A1' && cs !== 'C1' && !reopen) { res.skipped.push(o.case_id + ' (' + nm_(o.status) + ')'); return; }
        if (!to) { res.skipped.push(o.case_id + ' (สถานะเคลม NIM ไม่รู้จัก: ' + c.st + ')'); return; }
        var r = o._row;
        setv(r, 'nim_claim_no', c.claimNo);
        if (c.date) setv(r, 'cust_claim_date', c.date); /* วันที่เอกสารเคลม NIM = วันที่ลูกค้ายื่นเคลม */
        setv(r, 'status', ST[to]); setv(r, 'status_changed_at', today);
        if (to === 'C2') {
          setv(r, 'kex_track', ST.K1); setv(r, 'kex_track_at', today);
          setv(r, 'nim_track', ST.N2); setv(r, 'nim_track_at', today);
          if (blank_(o.claim_round)) setv(r, 'claim_round', 1);
          if (!blank_(c.amount) && blank_(o.claim_amount)) setv(r, 'claim_amount', c.amount);
        }
        if (reopen && to !== 'X6') { setv(r, 'closed_at', ''); setv(r, 'close_result', ''); res.reopened = (res.reopened || 0) + 1; }
        if (to === 'X6') {
          setv(r, 'not_eligible_reason', 'เคลม NIM: ' + c.st);
          setv(r, 'closed_at', today); setv(r, 'close_result', closeResult_('X6'));
        }
        log_(o.case_id, 'อัปเดตจากไฟล์เคลม NIM', (reopen ? 'เปิดเคสที่ปิด (ลูกค้าไม่ยื่นเคลม) กลับมา · ' : '') + 'เลขเคลม NIM ' + c.claimNo + ' · ' + c.st + ' → ' + nm_(ST[to]) +
          (to === 'C2' && !blank_(c.amount) ? ' · ยอดอนุมัติ NIM ' + c.amount : ''));
        res.updated++; touched = true;
        var label = nm_(ST[to]) + (to === 'C2' ? ' (รอโอนลูกค้า)' : '');
        res.byResult[label] = (res.byResult[label] || 0) + 1;
      });
      if (touched) res.bills++;
    });
    SpreadsheetApp.flush();
    return res;
  } finally {
    lock.releaseLock();
  }
}


/* ------------------------------------------------------------------ เติมข้อมูลเคสเดิม (ชีต UpdateCases) */

/** ช่องที่เติมผ่านเมนูได้ (ไม่แตะสถานะ / ยอดเงิน) */
var UPDATE_KEYS = ['size', 'bill_date', 'kex_send_date', 'report_month', 'product_group', 'kex_notice_date', 'incident_detail_add'];

/** เรียกจากเมนู */
function updateCasesFromSheet() {
  var r = updateCases_();
  var msg = 'อัปเดตแล้ว ' + r.updated + ' เคส' + (r.unchanged ? '\nข้อมูลตรงอยู่แล้ว (ไม่เปลี่ยน): ' + r.unchanged + ' เคส' : '') +
    '\nTracking KEX ที่ไม่มีเคสในระบบ: ' + r.notFound.length + (r.notFound.length ? '\n' + r.notFound.slice(0, 20).join('\n') : '') +
    (r.bad.length ? '\nค่าไม่ถูกต้อง (ข้ามช่องนั้น):\n' + r.bad.slice(0, 20).join('\n') : '');
  try { SpreadsheetApp.getUi().alert('เติมข้อมูลเคสเดิม', msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
  return r;
}

/**
 * ชีต UpdateCases: แถว 1 = ชื่อภาษาไทย, แถว 2 = key, ข้อมูลเริ่มแถว 3
 * จับคู่ด้วย tracking_no (เลข Tracking KEX) · เติมเฉพาะช่องใน UPDATE_KEYS ที่มีค่า (ช่องว่างในไฟล์ = ไม่แตะ)
 */
function updateCases_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensureColumns_();
    var src = ss_().getSheetByName('UpdateCases');
    if (!src) throw new Error('ไม่พบชีตชื่อ UpdateCases');
    var grid = src.getDataRange().getValues();
    var ik = grid[1].map(function (k) { return String(k).trim(); });
    var data = readCases_();
    var sh = data.sh, keys = data.keys;
    var byTrk = {};
    data.rows.forEach(function (o) { byTrk[String(o.tracking_no || '').trim()] = o; });
    var res = { updated: 0, unchanged: 0, notFound: [], bad: [] };
    var groups = getBootstrapLists_().product_group || [];
    for (var i = 2; i < grid.length; i++) {
      var trk = String(grid[i][ik.indexOf('tracking_no')] || '').trim();
      if (!trk) continue;
      var o = byTrk[trk];
      if (!o) { res.notFound.push(trk); continue; }
      var changes = [];
      UPDATE_KEYS.forEach(function (k) {
        var j = ik.indexOf(k);
        if (j < 0 || blank_(grid[i][j])) return;
        var v = grid[i][j];
        if (k === 'size') { v = normSize_(v); if (SIZES.indexOf(v) < 0) { res.bad.push(trk + ': Size ' + grid[i][j]); return; } }
        else if (k === 'report_month') { v = normMonth_(v); if (!v) { res.bad.push(trk + ': รอบเดือน ' + grid[i][j]); return; } }
        else if (k === 'incident_detail_add') {
          /* ต่อท้ายรายละเอียดเหตุการณ์ (ไม่ทับของเดิม · ไม่ต่อซ้ำ) */
          var add = String(v).trim(), old = String(o.incident_detail || '');
          if (!add || old.indexOf(add) >= 0) return;
          var cd = keys.indexOf('incident_detail');
          if (cd >= 0) { sh.getRange(o._row, cd + 1).setValue(old ? old + ' · ' + add : add); changes.push('incident_detail'); }
          return;
        }
        else if (k === 'bill_date' || k === 'kex_send_date' || k === 'kex_notice_date') { v = (v instanceof Date) ? Utilities.formatDate(v, CFG.TZ, 'yyyy-MM-dd') : String(v).trim(); if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) { res.bad.push(trk + ': วันที่ ' + grid[i][j]); return; } }
        else { v = String(v).trim(); if (k === 'product_group' && groups.length && groups.indexOf(v) < 0) { res.bad.push(trk + ': กลุ่มสินค้า ' + v); return; } }
        var cur = k === 'report_month' ? normMonth_(o[k]) : String(o[k] == null ? '' : o[k]).slice(0, 10);
        if (cur === v) return;
        var c = keys.indexOf(k);
        if (c >= 0) { sh.getRange(o._row, c + 1).setValue(toSheet_(k, v)); changes.push(k); }
      });
      if (changes.length) { res.updated++; log_(o.case_id, 'เติมข้อมูล (นำเข้า)', changes.map(function (k) { return ({ kex_notice_date: 'วันที่ KEX แจ้ง', incident_detail: 'รายละเอียดเหตุการณ์' })[k] || (EXTRA_COLS.filter(function (c) { return c[0] === k; })[0] || [k, k])[1]; }).join(', ')); }
      else res.unchanged++;
    }
    SpreadsheetApp.flush();
    return res;
  } finally {
    lock.releaseLock();
  }
}

/** รายการ product_group จากชีต Lists (คอลัมน์ U) */
function getBootstrapLists_() {
  var ls = sheet_(CFG.LISTS);
  var vals = ls.getRange(2, PRODUCT_GROUP_COL, 100, 1).getValues().map(function (r) { return String(r[0]).trim(); }).filter(String);
  return { product_group: vals };
}


/* ------------------------------------------------------------------ อัปเดตสถานะเคส (ชีต UpdateStatus) */

/* ขั้นที่ทำได้จากเมนู: สถานะที่ต้องเป็นก่อนทำ + ช่องที่ต้องมี (ตรงกับปุ่มในหน้าเว็บ) */
var STEP_RULES = {
  customer_filed: { at: ['status', 'A1'], need: ['cust_claim_date', 'nim_claim_no'] },
  close_noclaim: { at: ['status', 'A1'], need: [] },
  close_nofile: { at: ['status', 'A1'], need: [] },
  eligible: { at: ['status', 'C1'], need: ['cust_claim_date', 'goods_value'] },
  kex_submit: { at: ['kex_track', 'K1'], need: ['claim_submit_date', 'claim_amount'] },
  kex_result: { at: ['kex_track', 'K2'], need: ['kex_decision', 'kex_decision_date', 'approved_amount'] },
  kex_close_reject: { at: ['kex_track', 'K2'], need: ['kex_decision', 'kex_decision_date', 'reject_category', 'reject_reason'] },
  kex_noclaim: { at: ['kex_track', 'K1'], need: ['reject_reason'] },
  kex_paid: { at: ['kex_track', 'K3'], need: ['kex_paid_date', 'kex_paid_amount'] },
  nim_paid: { at: ['nim_track', 'N2'], need: ['cust_paid_date', 'cust_paid_amount'] },
  nim_nopay: { at: ['nim_track', 'N2'], need: [] }
};
var STATUS_FIELDS = ['goods_value', 'cust_claim_date', 'nim_claim_no', 'claim_submit_date', 'kex_claim_no', 'claim_amount', 'kex_decision',
  'kex_decision_date', 'approved_amount', 'reject_category', 'reject_reason', 'kex_paid_date', 'kex_paid_amount', 'kex_payment_ref', 'cust_paid_date', 'cust_paid_amount'];

/** เรียกจากเมนู */
function updateStatusFromSheet() {
  var r = updateStatus_();
  var msg = 'อัปเดตแล้ว ' + r.updated + ' เคส (' + r.steps + ' ขั้น)' + (r.done ? '\nทำไว้แล้ว (ไม่เปลี่ยน): ' + r.done + ' เคส' : '') +
    (r.notFound.length ? '\nไม่พบ Tracking KEX: ' + r.notFound.join(', ') : '') +
    (r.waiting.length ? '\nยังไม่ครบ (หยุดที่ขั้นนี้):\n' + r.waiting.slice(0, 30).join('\n') : '');
  try { SpreadsheetApp.getUi().alert('อัปเดตสถานะเคส', msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
  return r;
}

/**
 * ชีต UpdateStatus: แถว 1 = ชื่อภาษาไทย, แถว 2 = key, ข้อมูลเริ่มแถว 3
 * key: tracking_no, steps (ขั้นเรียงกัน คั่นด้วย , เช่น eligible,kex_submit) + ช่องข้อมูลใน STATUS_FIELDS
 * ทำทีละขั้นผ่านกฎเดียวกับปุ่มในหน้าเว็บ · ขั้นที่ทำไปแล้วข้าม · ขั้นที่ข้อมูลไม่ครบหยุดแล้วแจ้ง · กดซ้ำได้
 */
function updateStatus_() {
  var src = ss_().getSheetByName('UpdateStatus');
  if (!src) throw new Error('ไม่พบชีตชื่อ UpdateStatus');
  var grid = src.getDataRange().getValues();
  var ik = grid[1].map(function (k) { return String(k).trim(); });
  var val = function (row, k) {
    var j = ik.indexOf(k); if (j < 0) return '';
    var v = row[j];
    if (v instanceof Date) return Utilities.formatDate(v, CFG.TZ, 'yyyy-MM-dd');
    return blank_(v) ? '' : String(v).trim();
  };
  var res = { updated: 0, steps: 0, done: 0, notFound: [], waiting: [] };
  NO_BUNDLE = true;
  try {
    for (var i = 2; i < grid.length; i++) {
      var trk = val(grid[i], 'tracking_no');
      if (!trk) continue;
      var steps = val(grid[i], 'steps').split(/[,\s]+/).filter(String);
      var c = readCases_().rows.filter(function (o) { return String(o.tracking_no).trim() === trk; })[0];
      if (!c) { res.notFound.push(trk); continue; }
      var fields = {};
      STATUS_FIELDS.forEach(function (k) { var v = val(grid[i], k); if (v !== '') fields[k] = v; });
      var moved = 0, stop = '';
      for (var s = 0; s < steps.length && !stop; s++) {
        var st = steps[s], rule = STEP_RULES[st];
        if (!rule) { stop = 'ไม่รู้จักขั้น ' + st; break; }
        var cur = code_(c[rule.at[0]]);
        if (cur !== rule.at[1]) {
          /* เลยขั้นนี้ไปแล้ว = ข้าม · ยังไม่ถึง = หยุด */
          if (stepRank_(rule.at[0], cur) > stepRank_(rule.at[0], rule.at[1])) continue;
          stop = st + ': ยังไม่ถึงขั้นนี้ (ตอนนี้ ' + nm_(c.status) + (c.kex_track ? ' · ' + nm_(c.kex_track) : '') + ')';
          break;
        }
        var merged = {}; Object.keys(c).forEach(function (k) { merged[k] = c[k]; }); Object.keys(fields).forEach(function (k) { merged[k] = fields[k]; });
        var miss = rule.need.filter(function (k) { return emptyField_(k, merged[k]); });
        if (miss.length) { stop = st + ': ขาด ' + miss.join(', '); break; }
        var r = saveCase({ case_id: c.case_id, fields: fields, action: st });
        if (!r.ok) { stop = st + ': ' + r.message; break; }
        moved++; res.steps++;
        c = readCases_().rows.filter(function (o) { return o.case_id === c.case_id; })[0];
      }
      if (moved) res.updated++; else if (!stop) res.done++;
      if (stop) res.waiting.push(trk + ' (' + c.case_id + ') → ' + stop);
    }
  } finally {
    NO_BUNDLE = false;
  }
  return res;
}

/** ลำดับของสถานะในแต่ละส่วน (ใช้ดูว่าเคสเลยขั้นไปแล้วหรือยัง) */
function stepRank_(field, cd) {
  if (field === 'status') return cd.charAt(0) === 'X' ? 3 : ({ A1: 0, C1: 1, C2: 2 }[cd] || 0);
  if (field === 'kex_track') return ({ K1: 1, K2: 2, K3: 3, KD: 4, KX: 4, KN: 4, KC: 4 }[cd] || 0);
  return ({ N2: 1, ND: 2, NX: 2, NC: 2 }[cd] || 0);
}
