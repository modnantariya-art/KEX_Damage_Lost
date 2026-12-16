// สร้างข้อมูลสมมติ (ไม่ใช่ข้อมูลจริง) สำหรับเปิดหน้าเว็บ KEX Claim แบบออฟไลน์
// ค่าตั้งต้น (สถานะ, ตัวเลือก) ดึงจาก Code.gs ตัวจริง
const fs = require('fs'), vm = require('vm');
module.exports = function build(codePath) {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(codePath, 'utf8') +
    '\n;this.__x={STATUS_LIST,SOURCES,PRESCREEN,SIZES,OVERPAY_ACTIONS,PRODUCT_GROUPS,AUTO_CLOSE_DAYS,VERSION,ST};', ctx);
  const X = ctx.__x;
  const today = '2026-12-16';
  const statuses = X.STATUS_LIST.map(s => ({ label: s[0] + ' ' + s[1], code: s[0], sla: s[2] === '' ? null : Number(s[2]), group: s[3] }));
  const lists = {
    incident_type: ['เสียหาย', 'สูญหาย', 'สูญหายบางส่วน'],
    damage_type: ['แตก', 'บุบ', 'เปียก', 'รั่วซึม'],
    cause: ['แพ็กไม่แน่น', 'ขนส่ง', 'ไม่ทราบ'],
    cc_action: ['นำส่ง', 'ส่งคืน', 'ทำลาย'],
    claim_intent: ['ประสงค์เคลม', 'ไม่ประสงค์เคลม'],
    kex_decision: ['อนุมัติเต็มจำนวน', 'อนุมัติบางส่วน', 'ปฏิเสธ'],
    service_type: ['ส่งด่วน', 'ส่งธรรมดา'],
    customer_type: ['เงินสด', 'เครดิต'],
    owner: ['ทดสอบ ก', 'ทดสอบ ข', 'ทดสอบ ค'],
    origin_dc: ['DC ตัวอย่าง 1', 'DC ตัวอย่าง 2', 'DC ตัวอย่าง 3', 'DC ตัวอย่าง 4'],
    dest_province: ['กรุงเทพฯ', 'เชียงใหม่', 'ขอนแก่น', 'ชลบุรี', 'สงขลา'],
    unit: ['ชิ้น', 'กล่อง'],
    incident_location: ['Hub ตัวอย่าง A', 'Hub ตัวอย่าง B'],
    channel: ['Email'],
    product_group: X.PRODUCT_GROUPS.slice(),
    source: X.SOURCES.slice(), prescreen: X.PRESCREEN.slice(), size: X.SIZES.slice(), overpay_action: X.OVERPAY_ACTIONS.slice()
  };
  // สุ่มแบบกำหนดผล (ได้ผลเดิมทุกครั้ง)
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const addD = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const months = [['2026-07', 6], ['2026-08', 9], ['2026-09', 11], ['2026-10', 14], ['2026-11', 16], ['2026-12', 10]];
  const volumes = [['2026-07', 1850], ['2026-08', 2400], ['2026-09', 2950], ['2026-10', 3300], ['2026-11', 3720], ['2026-12', null]]
    .map(v => ({ month: v[0], volume: v[1] }));
  const senders = ['ร้านสมมติ A', 'ร้านสมมติ B', 'ร้านสมมติ C', 'ร้านสมมติ D', 'ร้านสมมติ E', 'ร้านสมมติ F'];
  const cases = []; let n = 0;
  months.forEach(([m, count]) => {
    for (let i = 0; i < count; i++) {
      n++;
      const day = String(1 + Math.floor(rnd() * (m === '2026-12' ? 14 : 27))).padStart(2, '0');
      const notice = m + '-' + day;
      const age = Math.round((new Date(today) - new Date(notice)) / 86400000);
      const type = rnd() < 0.62 ? 'เสียหาย' : rnd() < 0.7 ? 'สูญหาย' : 'สูญหายบางส่วน';
      const value = Math.round((300 + rnd() * 4500) / 10) * 10;
      const src = rnd() < 0.72 ? X.SOURCES[0] : X.SOURCES[1];
      const c = {
        case_id: 'CLM-' + m.slice(2, 4) + m.slice(5) + '-' + String(n).padStart(3, '0'),
        tracking_no: 'KEXTEST' + String(100000 + n), nim_tracking_no: 'NIMTEST' + String(200000 + n),
        source: src, kex_notice_date: src === X.SOURCES[0] ? notice : '', opened_at: notice, status_changed_at: notice,
        incident_type: type, damage_type: type === 'เสียหาย' ? pick(lists.damage_type) : '',
        customer_type: rnd() < 0.6 ? 'เงินสด' : 'เครดิต', owner: pick(lists.owner), origin_dc: pick(lists.origin_dc),
        sender: pick(senders), product_group: pick(X.PRODUCT_GROUPS.slice(0, 8)), size: pick(['N03', 'N05', 'N08', 'N12', 'N20']),
        goods_value: value, qty: 1, report_month: m, followup_count: 0, claim_round: 1,
        status: '', kex_track: '', nim_track: '', prescreen: ''
      };
      const r = rnd();
      const filed = r > 0.22 || age > 20 && r > 0.15;
      if (!filed) {
        if (age > 5) { c.status = X.ST.X5; c.closed_at = addD(notice, 5); c.close_result = 'ลูกค้าไม่ยื่นเคลม'; }
        else { c.status = X.ST.A1; }
      } else {
        c.cust_claim_date = addD(notice, 1); c.nim_claim_no = 'NC-TEST-' + n; c.goods_received_date = notice;
        if (rnd() < 0.1) { c.prescreen = 'ไม่เข้าเงื่อนไข'; c.status = X.ST.X6; c.not_eligible_reason = 'แจ้งเกินกำหนด'; c.closed_at = addD(notice, 2); c.close_result = 'ไม่เข้าเงื่อนไข'; }
        else if (age < 3 && rnd() < 0.5) { c.prescreen = 'รอตรวจสอบ'; c.status = X.ST.C1; c.status_changed_at = c.cust_claim_date; }
        else {
          c.prescreen = 'เข้าเงื่อนไข';
          const claim = value; c.claim_amount = claim;
          // ฝั่ง KEX
          let k;
          if (rnd() < 0.08) { k = 'KN'; c.reject_reason = 'มูลค่าต่ำ NIM รับภาระ'; }
          else if (age < 6) k = pick(['K1', 'K2']);
          else if (age < 25) k = pick(['K2', 'K2', 'K3', 'KD']);
          else k = rnd() < 0.8 ? 'KD' : rnd() < 0.5 ? 'KX' : 'K3';
          c.kex_track = X.ST[k];
          if (k !== 'K1' && k !== 'KN') { c.claim_submit_date = addD(notice, 2); c.kex_claim_no = 'KC-TEST-' + n; }
          c.kex_track_at = k === 'K1' ? c.cust_claim_date : k === 'K2' ? c.claim_submit_date : addD(notice, 12);
          if (k === 'K3' || k === 'KD') { c.kex_decision = rnd() < 0.75 ? 'อนุมัติเต็มจำนวน' : 'อนุมัติบางส่วน'; c.kex_decision_date = addD(notice, 12); c.approved_amount = c.kex_decision === 'อนุมัติเต็มจำนวน' ? claim : Math.round(claim * 0.6); }
          if (k === 'KD') { c.kex_paid_date = addD(notice, 20); c.kex_paid_amount = c.approved_amount; c.kex_track_at = c.kex_paid_date; }
          if (k === 'KX') { c.kex_decision = 'ปฏิเสธ'; c.kex_decision_date = addD(notice, 14); c.reject_reason = 'หลักฐานไม่เพียงพอ'; }
          // ฝั่งลูกค้า
          const nd = age > 8 && rnd() < 0.85;
          c.nim_track = nd ? X.ST.ND : X.ST.N2; c.nim_track_at = nd ? addD(notice, 7) : c.cust_claim_date;
          if (nd) { c.cust_paid_date = addD(notice, 7); c.cust_paid_amount = value; }
          if (nd && (k === 'KD' || k === 'KN' || k === 'KX')) {
            const x = k === 'KD' ? 'X1' : k === 'KN' ? 'X7' : 'X2';
            c.status = X.ST[x]; c.closed_at = c.kex_track_at > c.nim_track_at ? c.kex_track_at : c.nim_track_at;
          } else c.status = X.ST.C2;
          c.status_changed_at = c.cust_claim_date;
        }
      }
      cases.push(c);
    }
  });
  return { boot: { statuses, autoCloseDays: X.AUTO_CLOSE_DAYS, lists, volumes, user: 'ทดสอบ ก', sheetUrl: 'about:blank', version: X.VERSION, today }, cases };
};
