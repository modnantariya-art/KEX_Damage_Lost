// ทดสอบตัวเชื่อม: ลูกค้ายกเลิกเคลมหลังแจ้ง KEX (X8 / KC / NC) · ข้อมูลสมมติทั้งหมด
// ใช้: node tests/connector-cancel.test.js
const assert = require('assert');
const setup = require('./connector-pending.test.js');

const out = [];
function t(name, fn) { try { fn(); out.push('ผ่าน  ' + name); } catch (e) { out.push('ไม่ผ่าน ' + name + '\n      ' + e.message); process.exitCode = 1; } }
const save = (api, id, action, fields) => api('saveCase', [{ case_id: id, action, fields: fields || {} }]);
const CANCEL = { cancel_date: '2026-12-17', cancel_reason: 'ลูกค้าได้รับสินค้าครบแล้ว (ทดสอบ)' };

t('สถานะใหม่ X8 / KC / NC อยู่ในตารางสถานะ + รุ่นตัวเชื่อมใหม่', () => {
  const { api } = setup();
  const b = api('getBootstrap');
  ['X8', 'KC', 'NC'].forEach(cd => assert.ok(b.statuses.some(s => s.code === cd), 'ไม่มี ' + cd));
  assert.ok(b.version, 'ต้องมีชื่อรุ่นตัวเชื่อม');
});

t('รอผล KEX (รอพิจารณา) → ลูกค้ายกเลิกเคลม: ปิด X8 · KC · NC · ล้างคำว่ารอพิจารณา · บันทึกประวัติ', () => {
  const { api, get, hist } = setup(); api('init');
  const r = save(api, 'T-B', 'cust_cancel', CANCEL);
  assert.ok(r.ok, r.message);
  assert.ok(/^X8 /.test(get('T-B', 'status')), get('T-B', 'status'));
  assert.ok(/^KC /.test(get('T-B', 'kex_track')));
  assert.ok(/^NC /.test(get('T-B', 'nim_track')));
  assert.strictEqual(get('T-B', 'close_result'), 'ลูกค้ายกเลิกเคลม');
  assert.ok(get('T-B', 'closed_at') instanceof Date, 'ต้องมีวันที่ปิด');
  assert.strictEqual(get('T-B', 'kex_decision'), '', 'รอพิจารณาต้องถูกล้าง');
  assert.strictEqual(get('T-B', 'cancel_reason'), CANCEL.cancel_reason);
  assert.ok(get('T-B', 'cancel_date') instanceof Date);
  const h = hist().filter(x => x[1] === 'T-B').map(x => x[3] + ' | ' + x[4]).join('\n');
  assert.ok(/ลูกค้ายกเลิกเคลม/.test(h) && /ยังไม่มีผล/.test(h), h);
});

t('ยังไม่กรอกวันที่ / เหตุผล → ไม่ผ่าน เคสยังเปิดอยู่', () => {
  const { api, get } = setup(); api('init');
  const r = save(api, 'T-B', 'cust_cancel', {});
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.missing.slice().sort(), ['cancel_date', 'cancel_reason']);
  assert.ok(/^C2 /.test(get('T-B', 'status')));
  assert.ok(/^K2 /.test(get('T-B', 'kex_track')));
});

t('KEX ปฏิเสธ (ปิดฝั่ง KEX แล้ว) → ลูกค้ายกเลิกเคลม · ผล KEX เดิมยังอยู่ในประวัติ', () => {
  const { api, get, hist } = setup(); api('init');
  assert.ok(save(api, 'T-C', 'kex_close_reject', { kex_decision: 'ปฏิเสธ', kex_decision_date: '2026-12-10', reject_category: 'สินค้าไม่ได้สูญหาย', reject_reason: 'ไม่ได้สูญหาย' }).ok);
  const r = save(api, 'T-C', 'cust_cancel', CANCEL);
  assert.ok(r.ok, r.message);
  assert.ok(/^X8 /.test(get('T-C', 'status')));
  assert.strictEqual(get('T-C', 'kex_decision'), 'ปฏิเสธ', 'ผลจริงต้องไม่หาย');
  const h = hist().filter(x => x[1] === 'T-C').map(x => x[4]).join('\n');
  assert.ok(/ผล KEX เดิม: ปฏิเสธ \(สินค้าไม่ได้สูญหาย · ไม่ได้สูญหาย\)/.test(h), h);
});

t('ใช้ไม่ได้: ยังไม่แจ้ง KEX / KEX อนุมัติรอเงิน / ได้เงินแล้ว / โอนลูกค้าแล้ว / เคสปิด', () => {
  const { api, get } = setup(); api('init');
  assert.ok(save(api, 'T-D', 'nim_paid', { cust_paid_date: '2026-12-10', cust_paid_amount: '1000' }).ok);
  ['T-A', 'T-E', 'T-F', 'T-D', 'T-H', 'T-G'].forEach(id => {
    const before = get(id, 'status');
    const r = save(api, id, 'cust_cancel', CANCEL);
    assert.strictEqual(r.ok, false, id + ' ต้องไม่ผ่าน');
    assert.strictEqual(get(id, 'status'), before, id + ' สถานะต้องไม่เปลี่ยน');
  });
});

t('ตัวเชื่อมรุ่นใหม่บน Sheet ที่ตาราง Lists ยังเป็นรุ่นก่อน: เพิ่มสถานะใหม่ · เก็บ SLA เดิม · ไม่แตะตัวเลือกคอลัมน์ K และเคสเดิม', () => {
  const { ss, ctx, api, get } = setup();
  const ls = ss.sheets.Lists.g;
  const old = ctx.STATUS_LIST.filter(s => ['X8', 'KC', 'NC'].indexOf(s[0]) < 0);
  for (let i = 0; i < ctx.LISTS_STATUS_ROWS; i++) {
    const s = old[i], row = ls[i + 1];
    while (row.length < 12) row.push('');
    [0, 1, 2, 3, 4].forEach(j => { row[j] = s ? [s[0] + ' ' + s[1], s[0], s[1], s[0] === 'K2' ? 10 : s[2], s[3]][j] : ''; });
  }
  ['ประสงค์เคลม', 'ไม่ประสงค์เคลม', 'ตัวเลือกที่ทีมเพิ่มเอง'].forEach((v, i) => { ls[i + 1][10] = v; });
  // เคสเดิม X4 ที่มีเหตุผลไม่เข้าเงื่อนไข (การแปลงข้อมูลรุ่นเก่ามากจะเปลี่ยนเป็น X6 · ต้องไม่เกิด)
  const cases = ss.sheets.Cases.g, keys = cases[2];
  const row = keys.map(() => '');
  const set = (k, v) => { row[keys.indexOf(k)] = v; };
  set('case_id', 'T-OLD'); set('status', ctx.ST.X4); set('tracking_no', 'TRK-TEST-OLD'); set('not_eligible_reason', 'ทดสอบ');
  set('source', ctx.SOURCES[0]); set('report_month', '2026-12');
  cases.push(row);
  const b = api('getBootstrap');
  ['X8', 'KC', 'NC'].forEach(cd => assert.ok(b.statuses.some(s => s.code === cd), 'ไม่มี ' + cd));
  assert.strictEqual(b.statuses.find(s => s.code === 'K2').sla, 10, 'SLA ที่ตั้งเองต้องไม่หาย');
  assert.strictEqual(ls[3][10], 'ตัวเลือกที่ทีมเพิ่มเอง', 'ตัวเลือกคอลัมน์ K ต้องไม่ถูกเขียนทับ');
  assert.strictEqual(get('T-OLD', 'status'), ctx.ST.X4, 'เคสเดิมต้องไม่ถูกเปลี่ยนสถานะ');
  assert.ok(ctx.listsCurrent_(ss.sheets.Lists), 'ตารางต้องเป็นรุ่นล่าสุดแล้ว');
});

console.log(out.join('\n'));
