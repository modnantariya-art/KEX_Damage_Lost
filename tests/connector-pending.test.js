// ทดสอบ: ผลพิจารณา KEX = รอพิจารณา ระหว่างรอผล (ข้อมูลสมมติทั้งหมด)
// ใช้: node tests/connector-pending.test.js   (หรือระบุไฟล์ Code.gs อื่นเป็น argument)
const assert = require('assert');
const { Spreadsheet, load, bkk } = require('./gas-mock');
const path = require('path');
const codePath = process.env.CODE_GS || (require.main === module && process.argv[2]) || path.join(__dirname, '..', 'sheet-connector', 'Code.gs');

function setup() {
  const ss = new Spreadsheet();
  const ctx = load(codePath, ss);
  ctx.TEAM_PASSWORD = 'test';
  const base = ['case_id', 'status', 'status_changed_at', 'opened_at', 'closed_at', 'tracking_no', 'kex_notice_date', 'incident_date',
    'incident_type', 'damage_type', 'sender', 'customer_type', 'owner', 'origin_dc', 'product_desc', 'qty', 'goods_value', 'claim_intent',
    'claim_round', 'claim_submit_date', 'kex_claim_no', 'claim_amount', 'kex_decision', 'kex_decision_date', 'approved_amount',
    'reject_reason', 'appeal_date', 'appeal_reason', 'kex_paid_date', 'kex_paid_amount', 'kex_payment_ref', 'cust_paid_date',
    'cust_paid_amount', 'followup_date', 'cust_slip_link'];
  const keys = base.concat(ctx.EXTRA_COLS.map(c => c[0]));
  const ST = ctx.ST;
  const rows = [
    // id, status, kex_track, round, kex_decision, extra
    ['T-A', 'C2', 'K1', 1, ''],
    ['T-B', 'C2', 'K2', 1, ''],
    ['T-C', 'C2', 'K2', 2, ''],
    ['T-D', 'C2', 'K2', 1, 'อนุมัติบางส่วน'],
    ['T-E', 'C2', 'K3', 1, ''],
    ['T-F', 'C2', 'KD', 1, ''],
    ['T-G', 'C1', '', '', ''],
    ['T-H', 'X1', 'KD', 1, 'อนุมัติเต็มจำนวน'],
    ['T-I', 'C2', 'K1', 1, ''],
    ['T-J', 'C2', 'K1', 1, ''],
    ['T-K', 'C2', 'K1', 1, 'รอพิจารณา'] // พิมพ์ผิดขั้นในชีตตรง ๆ
  ];
  const grid = [['กลุ่ม'], ['ชื่อคอลัมน์'], keys, ['คำอธิบาย']];
  rows.forEach(([id, st, k, round, dec], i) => {
    const o = { case_id: id, status: ST[st], status_changed_at: bkk('2026-12-01'), opened_at: bkk('2026-12-01'),
      tracking_no: 'TRK-TEST-' + i, source: ctx.SOURCES[0], kex_notice_date: bkk('2026-12-01'), incident_type: 'เสียหาย',
      goods_value: 1000, claim_round: round, kex_track: k ? ST[k] : '', kex_track_at: k ? bkk('2026-12-02') : '',
      nim_track: st === 'C2' ? ST.N2 : st === 'X1' ? ST.ND : '', nim_track_at: st === 'C2' ? bkk('2026-12-02') : '',
      kex_decision: dec, report_month: '2026-12', cust_claim_date: bkk('2026-12-01'), nim_claim_no: 'NC-' + id };
    if (['K2', 'K3', 'KD'].includes(k)) { o.claim_submit_date = bkk('2026-12-02'); o.claim_amount = 1000; }
    if (st === 'X1') { o.closed_at = bkk('2026-12-10'); o.close_result = 'เคลมสำเร็จ'; }
    grid.push(keys.map(kk => (o[kk] === undefined ? '' : o[kk])));
  });
  ss.add('Cases', grid);
  const lists = [['สถานะ']];
  for (let i = 0; i < ctx.LISTS_STATUS_ROWS; i++) {
    const s = ctx.STATUS_LIST[i];
    lists.push(s ? [s[0] + ' ' + s[1], s[0], s[1], s[2], s[3]] : ['', '', '', '', '']);
  }
  ['อนุมัติเต็มจำนวน', 'อนุมัติบางส่วน', 'ปฏิเสธ', 'รอพิจารณา'].forEach((v, i) => { while (lists[i + 1].length < 12) lists[i + 1].push(''); lists[i + 1][11] = v; });
  lists[0][20] = 'กลุ่มสินค้า'; lists[1][20] = 'สินค้าอื่น ๆ';
  ss.add('Lists', lists);
  ss.add('Followups', [['การติดตาม'], ['case_id', 'followup_date', 'channel', 'by', 'detail', 'result']]);
  ss.add('History', [['เวลา', 'เลขเคส', 'ผู้ใช้', 'การทำงาน', 'รายละเอียด']]);
  ss.add('สรุปรายเดือน', [['สรุป'], [], [], ['เดือน', 'จำนวนส่ง']]);
  const api = (action, args) => {
    const out = ctx.doPost({ postData: { contents: JSON.stringify({ action, args: args || [], password: 'test', user: 'ทดสอบ' }) } });
    const j = JSON.parse(out.text);
    if (!j.ok) throw new Error(action + ': ' + j.error);
    return j.result;
  };
  const cases = ss.sheets.Cases;
  const get = (id, k) => {
    const ks = cases.g[2]; const r = cases.g.findIndex(row => row[0] === id);
    const v = cases.g[r][ks.indexOf(k)]; return v === undefined ? '' : v;
  };
  const hist = () => ss.sheets.History.g.slice(1).filter(r => r[1]);
  return { ss, ctx, api, get, hist };
}

module.exports = setup;
if (require.main !== module) return;

const results = [];
function t(name, fn) { try { fn(); results.push('ผ่าน  ' + name); } catch (e) { results.push('ไม่ผ่าน ' + name + '\n      ' + e.message); process.exitCode = 1; } }

const P = 'รอพิจารณา', PA = 'รอพิจารณา (อุทธรณ์)';

t('เปิดหน้าเว็บ (init): เติมเฉพาะเคสรอผล KEX ที่ช่องผลว่าง', () => {
  const { api, get, hist } = setup();
  const r = api('init');
  assert.strictEqual(get('T-A', 'kex_decision'), '', 'K1 ต้องว่าง');
  assert.strictEqual(get('T-B', 'kex_decision'), P);
  assert.strictEqual(get('T-C', 'kex_decision'), PA);
  assert.strictEqual(get('T-D', 'kex_decision'), 'อนุมัติบางส่วน', 'มีผลแล้วต้องไม่แตะ');
  assert.strictEqual(get('T-E', 'kex_decision'), '', 'K3 ต้องไม่แตะ');
  assert.strictEqual(get('T-F', 'kex_decision'), '', 'KD ต้องไม่แตะ');
  assert.strictEqual(get('T-G', 'kex_decision'), '', 'C1 ต้องว่าง');
  assert.strictEqual(get('T-H', 'kex_decision'), 'อนุมัติเต็มจำนวน');
  const h = hist();
  assert.deepStrictEqual(h.map(x => x[1]).sort(), ['T-B', 'T-C']);
  assert.ok(h.every(x => /^เติมผลพิจารณา KEX = รอพิจารณา/.test(x[3])), JSON.stringify(h.map(x => x[3])));
  assert.strictEqual(r.cases.filter(c => c.case_id === 'T-B')[0].kex_decision, P, 'หน้าเว็บได้ค่าใหม่ทันที');
  api('init');
  assert.strictEqual(hist().length, 2, 'เปิดครั้งที่ 2 ต้องไม่เติมซ้ำ');
});

t('ตัวเลือกผลพิจารณา KEX ในหน้าเว็บไม่มีคำว่ารอพิจารณา', () => {
  const { api } = setup();
  const b = api('getBootstrap');
  assert.deepStrictEqual(b.lists.kex_decision, ['อนุมัติเต็มจำนวน', 'อนุมัติบางส่วน', 'ปฏิเสธ']);
  assert.ok(b.version, 'ต้องมีชื่อรุ่นตัวเชื่อม');
});

t('กด "แจ้งเคลม KEX แล้ว" → รอผล KEX + รอพิจารณา', () => {
  const { api, get } = setup();
  const r = api('saveCase', [{ case_id: 'T-A', action: 'kex_submit', fields: { claim_submit_date: '2026-12-15', claim_amount: '900', kex_decision: '' } }]);
  assert.ok(r.ok, r.message);
  assert.ok(/^K2 /.test(get('T-A', 'kex_track')));
  assert.strictEqual(get('T-A', 'kex_decision'), P);
});

t('บันทึกผล KEX โดยยังไม่เลือกผล → ไม่ผ่าน ช่องผลยังเป็นรอพิจารณา', () => {
  const { api, get } = setup(); api('init');
  const r = api('saveCase', [{ case_id: 'T-B', action: 'kex_result', fields: { kex_decision: '', kex_decision_date: '2026-12-15', approved_amount: '800' } }]);
  assert.strictEqual(r.ok, false);
  assert.ok(r.missing.indexOf('kex_decision') >= 0, JSON.stringify(r));
  assert.ok(/^K2 /.test(get('T-B', 'kex_track')));
  assert.strictEqual(get('T-B', 'kex_decision'), P);
  assert.strictEqual(get('T-B', 'approved_amount'), 800, 'ข้อมูลอื่นที่กรอกยังถูกบันทึก');
});

t('หน้าเว็บรุ่นเก่าส่งคำว่ารอพิจารณามาเป็นผล → ไม่ผ่าน', () => {
  const { api, get } = setup(); api('init');
  const r = api('saveCase', [{ case_id: 'T-B', action: 'kex_result', fields: { kex_decision: P, kex_decision_date: '2026-12-15', approved_amount: '800' } }]);
  assert.strictEqual(r.ok, false);
  assert.ok(/^K2 /.test(get('T-B', 'kex_track')));
});

t('แก้ข้อมูลอื่น (บันทึก) ระหว่างรอผล → ยังเป็นรอพิจารณา', () => {
  const { api, get } = setup(); api('init');
  const r = api('saveCase', [{ case_id: 'T-B', action: 'save', fields: { kex_decision: '', kex_claim_no: 'KC-TEST-1' } }]);
  assert.ok(r.ok, r.message);
  assert.strictEqual(get('T-B', 'kex_decision'), P);
  assert.strictEqual(get('T-B', 'kex_claim_no'), 'KC-TEST-1');
});

t('เลือกผลจริงแล้วบันทึกผล KEX → รอเงิน KEX + ผลจริง', () => {
  const { api, get } = setup(); api('init');
  const r = api('saveCase', [{ case_id: 'T-B', action: 'kex_result', fields: { kex_decision: 'อนุมัติเต็มจำนวน', kex_decision_date: '2026-12-15', approved_amount: '1000' } }]);
  assert.ok(r.ok, r.message);
  assert.ok(/^K3 /.test(get('T-B', 'kex_track')));
  assert.strictEqual(get('T-B', 'kex_decision'), 'อนุมัติเต็มจำนวน');
});

t('ยื่นอุทธรณ์ → รอผล KEX รอบ 2 + รอพิจารณา (อุทธรณ์)', () => {
  const { api, get } = setup(); api('init');
  const r = api('saveCase', [{ case_id: 'T-D', action: 'kex_appeal', fields: { appeal_date: '2026-12-15', appeal_reason: 'ทดสอบ' } }]);
  assert.ok(r.ok, r.message);
  assert.ok(/^K2 /.test(get('T-D', 'kex_track')));
  assert.strictEqual(get('T-D', 'claim_round'), 2);
  assert.strictEqual(get('T-D', 'kex_decision'), PA);
});

t('KEX ปฏิเสธ → ปิดฝั่ง KEX ยังทำได้ตามเดิม', () => {
  const { api, get } = setup(); api('init');
  const r = api('saveCase', [{ case_id: 'T-C', action: 'kex_close_reject', fields: { kex_decision: 'ปฏิเสธ', kex_decision_date: '2026-12-15', reject_category: 'เอกสารไม่สมบูรณ์', reject_reason: 'ทดสอบ' } }]);
  assert.ok(r.ok, r.message);
  assert.ok(/^KX /.test(get('T-C', 'kex_track')));
  assert.strictEqual(get('T-C', 'kex_decision'), 'ปฏิเสธ');
});

t('เคสยังไม่แจ้ง KEX ที่มีคำว่ารอพิจารณาค้าง → บันทึกแล้วล้างออก', () => {
  const { api, get } = setup(); api('init');
  assert.strictEqual(get('T-K', 'kex_decision'), P, 'init ไม่แตะ');
  const r = api('saveCase', [{ case_id: 'T-K', action: 'save', fields: {} }]);
  assert.ok(r.ok, r.message);
  assert.strictEqual(get('T-K', 'kex_decision'), '');
});

t('เมนู UpdateStatus: แจ้ง KEX + บันทึกผล โดยไม่มีผล → หยุดที่รอพิจารณา · มีผล → รอเงิน KEX', () => {
  const { ss, ctx, get } = setup(); ctx.getBootstrap();
  ss.add('UpdateStatus', [['เลข', 'ขั้น', 'วันแจ้ง', 'ยอด', 'ผล', 'วันผล', 'ยอดอนุมัติ'],
    ['tracking_no', 'steps', 'claim_submit_date', 'claim_amount', 'kex_decision', 'kex_decision_date', 'approved_amount'],
    ['TRK-TEST-8', 'kex_submit,kex_result', '2026-12-15', 900, '', '', ''],
    ['TRK-TEST-9', 'kex_submit,kex_result', '2026-12-15', 900, 'อนุมัติเต็มจำนวน', '2026-12-16', 900]]);
  const r = ctx.updateStatus_();
  assert.ok(/^K2 /.test(get('T-I', 'kex_track')));
  assert.strictEqual(get('T-I', 'kex_decision'), P);
  assert.ok(r.waiting.some(w => /T-I/.test(w) && /kex_decision/.test(w)), JSON.stringify(r.waiting));
  assert.ok(/^K3 /.test(get('T-J', 'kex_track')));
  assert.strictEqual(get('T-J', 'kex_decision'), 'อนุมัติเต็มจำนวน');
});

console.log(results.join('\n'));
