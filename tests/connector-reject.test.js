// ทดสอบตัวเชื่อม: สาเหตุที่ KEX ปฏิเสธ (reject_category) · ข้อมูลสมมติทั้งหมด
// ใช้: node tests/connector-reject.test.js
const assert = require('assert');
const setup = require('./connector-pending.test.js');

const out = [];
function t(name, fn) { try { fn(); out.push('ผ่าน  ' + name); } catch (e) { out.push('ไม่ผ่าน ' + name + '\n      ' + e.message); process.exitCode = 1; } }
const save = (api, id, action, fields) => api('saveCase', [{ case_id: id, action, fields: fields || {} }]);
const REJ = { kex_decision: 'ปฏิเสธ', kex_decision_date: '2026-12-15', reject_category: 'เอกสารไม่สมบูรณ์', reject_reason: 'ขาดใบแจ้งหนี้ (ทดสอบ)' };
const CATS = ['แจ้งเคลมเกินกำหนดเวลา', 'เอกสารไม่สมบูรณ์', 'รูปภาพไม่สมบูรณ์', 'สินค้าไม่ได้สูญหาย', 'สินค้าไม่เข้าเงื่อนไขการเคลม',
  'บรรจุภัณฑ์ไม่เหมาะสม', 'ความเสียหายไม่ได้เกิดจากการขนส่ง', 'อื่น ๆ (ระบุในรายละเอียด)'];

t('ครั้งแรก: เพิ่มคอลัมน์ "สาเหตุ KEX ปฏิเสธ" ในชีต Lists พร้อม 8 รายการ · เรียกซ้ำไม่เพิ่มซ้ำ', () => {
  const { ss, api } = setup();
  const b = api('getBootstrap');
  assert.deepStrictEqual(b.lists.reject_category, CATS);
  const head = ss.sheets.Lists.g[0];
  assert.strictEqual(head.filter(v => v === 'สาเหตุ KEX ปฏิเสธ').length, 1);
  assert.strictEqual(head.indexOf('สาเหตุ KEX ปฏิเสธ'), 21, 'ต่อจากคอลัมน์กลุ่มสินค้า (U) = คอลัมน์ V');
  assert.strictEqual(head[20], 'กลุ่มสินค้า', 'คอลัมน์กลุ่มสินค้าต้องไม่ถูกแตะ');
  api('getBootstrap');
  assert.strictEqual(ss.sheets.Lists.g[0].filter(v => v === 'สาเหตุ KEX ปฏิเสธ').length, 1, 'ต้องไม่เพิ่มคอลัมน์ซ้ำ');
});

t('ทีมแก้รายการในชีตเองแล้ว → ใช้รายการของทีม ไม่เขียนทับ · คอลัมน์ไหนก็หาเจอ', () => {
  const { ss, api } = setup();
  const ls = ss.sheets.Lists.g;
  while (ls[0].length < 25) ls[0].push('');
  ls[0][22] = 'หมายเหตุอื่นของทีม'; ls[1][22] = 'ห้ามแตะ';
  ls[0][24] = 'สาเหตุ KEX ปฏิเสธ';
  ['สาเหตุของทีม 1', 'สาเหตุของทีม 2'].forEach((v, i) => { while (ls[i + 1].length < 25) ls[i + 1].push(''); ls[i + 1][24] = v; });
  const b = api('getBootstrap');
  assert.deepStrictEqual(b.lists.reject_category, ['สาเหตุของทีม 1', 'สาเหตุของทีม 2']);
  assert.strictEqual(ls[1][22], 'ห้ามแตะ');
  assert.strictEqual(ls[0].filter(v => v === 'สาเหตุ KEX ปฏิเสธ').length, 1);
});

t('มีคอลัมน์อื่นต่อท้ายอยู่แล้ว → เพิ่มคอลัมน์สาเหตุถัดไป ไม่ทับของเดิม', () => {
  const { ss, api } = setup();
  const ls = ss.sheets.Lists.g;
  while (ls[0].length < 22) ls[0].push('');
  ls[0][21] = 'คอลัมน์ที่ทีมเพิ่มเอง'; ls[1][21] = 'ข้อมูลเดิม';
  const b = api('getBootstrap');
  assert.deepStrictEqual(b.lists.reject_category, CATS);
  assert.strictEqual(ls[0][21], 'คอลัมน์ที่ทีมเพิ่มเอง');
  assert.strictEqual(ls[1][21], 'ข้อมูลเดิม');
  assert.strictEqual(ls[0].indexOf('สาเหตุ KEX ปฏิเสธ'), 22);
});

t('ปิดฝั่ง KEX · ปฏิเสธ โดยไม่เลือกสาเหตุ → ไม่ผ่าน ฝั่ง KEX ยังรอผล', () => {
  const { api, get } = setup(); api('init');
  const f = Object.assign({}, REJ); delete f.reject_category;
  const r = save(api, 'T-B', 'kex_close_reject', f);
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.missing, ['reject_category']);
  assert.ok(/^K2 /.test(get('T-B', 'kex_track')));
});

t('เลือกสาเหตุ + รายละเอียด → KEX ปฏิเสธ (KX) · บันทึกสาเหตุ · ประวัติมีทั้งสาเหตุและรายละเอียด', () => {
  const { api, get, hist } = setup(); api('init');
  const r = save(api, 'T-B', 'kex_close_reject', REJ);
  assert.ok(r.ok, r.message);
  assert.ok(/^KX /.test(get('T-B', 'kex_track')));
  assert.strictEqual(get('T-B', 'reject_category'), 'เอกสารไม่สมบูรณ์');
  assert.strictEqual(get('T-B', 'reject_reason'), 'ขาดใบแจ้งหนี้ (ทดสอบ)');
  const h = hist().filter(x => x[1] === 'T-B').map(x => x[4]).join('\n');
  assert.ok(/KEX ปฏิเสธ: เอกสารไม่สมบูรณ์ · ขาดใบแจ้งหนี้ \(ทดสอบ\)/.test(h), h);
});

t('ยื่นอุทธรณ์ → ล้างสาเหตุ (รอผลรอบใหม่) · สาเหตุเดิมอยู่ในประวัติ', () => {
  const { api, get, hist } = setup(); api('init');
  const r = save(api, 'T-B', 'kex_appeal', { kex_decision: 'ปฏิเสธ', kex_decision_date: '2026-12-15', reject_category: 'รูปภาพไม่สมบูรณ์', reject_reason: 'รูปไม่ชัด',
    appeal_date: '2026-12-16', appeal_reason: 'ส่งรูปใหม่ (ทดสอบ)' });
  assert.ok(r.ok, r.message);
  assert.ok(/^K2 /.test(get('T-B', 'kex_track')));
  assert.strictEqual(get('T-B', 'reject_category'), '');
  const h = hist().filter(x => x[1] === 'T-B').map(x => x[4]).join('\n');
  assert.ok(/ผลเดิม: ปฏิเสธ \(รูปภาพไม่สมบูรณ์ · รูปไม่ชัด\)/.test(h), h);
});

t('เคส KEX ปฏิเสธที่ยังไม่มีสาเหตุ (เคสเก่า) → เลือกสาเหตุแล้วบันทึกได้ สถานะไม่เปลี่ยน', () => {
  const { api, get } = setup(); api('init');
  const f = Object.assign({}, REJ, { reject_category: 'เอกสารไม่สมบูรณ์' });
  assert.ok(save(api, 'T-B', 'kex_close_reject', f).ok);
  const ks = get('T-B', 'kex_track');
  const r = save(api, 'T-B', 'save', { reject_category: 'บรรจุภัณฑ์ไม่เหมาะสม' });
  assert.ok(r.ok, r.message);
  assert.strictEqual(get('T-B', 'reject_category'), 'บรรจุภัณฑ์ไม่เหมาะสม');
  assert.strictEqual(get('T-B', 'kex_track'), ks);
});

t('ชีต UpdateStatus: ปิดฝั่ง KEX แบบปฏิเสธต้องมีสาเหตุ (คอลัมน์ reject_category)', () => {
  const { ctx } = setup();
  assert.ok(ctx.STEP_RULES.kex_close_reject.need.indexOf('reject_category') >= 0);
  assert.ok(ctx.STATUS_FIELDS.indexOf('reject_category') >= 0);
});

console.log(out.join('\n'));
