// ทดสอบหน้าเว็บ: รูปสรุปประชุม KEX 3 หน้า (16:9) (ต้องมี Playwright + Chromium) · ข้อมูลสมมติทั้งหมด
// ใช้: node tests/web-meeting.test.js
const assert = require('assert');
const path = require('path');
const { chromium } = require('playwright');
const setup = require('./connector-pending.test.js');

// เคสสมมติรอบ 2026-11: [status, kex_track, incident_type, claim_amount, approved_amount, kex_paid_amount, extra]
const M = '2026-11';
const ROWS = [
  ['X4 ไม่เคลม', '', 'เสียหาย', 100],
  ['X5 ลูกค้าไม่ยื่นเคลม', '', 'เสียหาย', 100],
  ['X6 ไม่เข้าเงื่อนไข', '', 'สูญหาย', 100],
  ['X7 NIM จ่ายเอง', 'KN ไม่เคลม KEX', 'เสียหาย', 500],
  ['C2 กำลังเคลม', 'K1 รอแจ้งเคลมเข้า KEX', 'สูญหายบางส่วน', 300],
  ['A1 รอลูกค้ายื่นเคลม', '', 'เสียหาย', 0],
  ['C1 รอพิจารณาเงื่อนไข', '', 'สูญหาย', 0],
  ['X1 เคลมสำเร็จ', 'KD ได้เงินแล้ว', 'เสียหาย', 1000, 900, 800, { claim_submit_date: '2026-11-01', kex_paid_date: '2026-11-11' }],
  ['X1 เคลมสำเร็จ', 'KD ได้เงินแล้ว', 'เสียหาย', 2000, 2000, 2000, { claim_submit_date: '2026-11-01', kex_paid_date: '2026-11-21' }],
  ['C2 กำลังเคลม', 'K3 รอรับเงิน', 'สูญหาย', 700, 600, ''],
  ['X3 KEX ปฏิเสธ ไม่จ่าย', 'KX KEX ปฏิเสธ', 'เสียหาย', 400, '', '', { reject_category: 'เอกสารไม่สมบูรณ์' }],
  ['X3 KEX ปฏิเสธ ไม่จ่าย', 'KX KEX ปฏิเสธ', 'เสียหาย', 250, '', '', { reject_category: 'เอกสารไม่สมบูรณ์' }],
  ['X3 KEX ปฏิเสธ ไม่จ่าย', 'KX KEX ปฏิเสธ', 'สูญหาย', 150, '', '', {}],
  ['C2 กำลังเคลม', 'K2 รอผล KEX', 'เสียหาย', 300, '', '', { claim_round: 2 }],
  ['X8 ลูกค้ายกเลิกเคลม', 'KC ยกเลิกเคลมกับ KEX', 'เสียหาย', 200],
];
const CASES = ROWS.map((r, i) => Object.assign({
  case_id: 'M-' + (i + 1), report_month: M, status: r[0], kex_track: r[1], incident_type: r[2],
  claim_amount: r[3], approved_amount: r[4] === undefined ? '' : r[4], kex_paid_amount: r[5] === undefined ? '' : r[5],
}, r[6] || {}));
// เดือนอื่น (ต้องไม่ถูกนับ)
CASES.push({ case_id: 'M-OTHER', report_month: '2026-10', status: 'X4 ไม่เคลม', kex_track: '', incident_type: 'เสียหาย', claim_amount: 999 });

(async () => {
  const html = path.join(__dirname, '..', 'index.html');
  const { api } = setup();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.route('https://script.google.com/**', async r => {
    const req = JSON.parse(r.request().postData() || '{}');
    let body;
    try { body = { ok: true, result: api(req.action, req.args) }; } catch (e) { body = { ok: false, error: e.message }; }
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.addInitScript(() => localStorage.setItem('kexClaimSession', JSON.stringify({ password: 'test', user: 'ทดสอบ' })));
  await page.goto('file://' + html);
  await page.waitForSelector('.dsec');
  await page.evaluate(c => { S.cases = c; }, CASES);

  // แปลงสไลด์เป็นข้อมูลอ่านง่าย: ข้อความทั้งหน้า + แถวของทุกตาราง
  const slides = await page.evaluate(m => meetSlides(m).map(h => {
    const d = document.createElement('div'); d.innerHTML = h; document.body.appendChild(d);
    const r = { text: d.innerText.replace(/\s+/g, ' '), rows: [...d.querySelectorAll('tbody tr')].map(tr => [...tr.cells].map(td => td.innerText.replace(/\s+/g, ' ').trim())) };
    d.remove(); return r;
  }), M);
  const row = (s, label) => slides[s].rows.find(r => r[0].indexOf(label) === 0);

  const out = [];
  const t = async (name, fn) => { try { await fn(); out.push('ผ่าน  ' + name); } catch (e) { out.push('ไม่ผ่าน ' + name + '\n      ' + e.message); process.exitCode = 1; } };

  await t('มีปุ่ม "บันทึกรูปสรุปประชุม KEX" ใน Dashboard และได้ 3 หน้า', async () => {
    assert.ok(/บันทึกรูปสรุปประชุม KEX/.test(await page.locator('#d-meet').innerText()));
    assert.strictEqual(slides.length, 3);
  });

  await t('หน้า 1: นับเฉพาะรอบเดือนที่เลือก · ประเภทความเสียหาย', async () => {
    const s = slides[0].text;
    assert.ok(/ภาพรวมความเสียหายจากการจัดส่ง KEX/.test(s));
    assert.ok(/รอบข้อมูล พฤศจิกายน 2569/.test(s), s.slice(0, 200));
    assert.ok(/แจ้งเคลมทั้งหมด 15 Con/.test(s), 'ต้องไม่นับเคสเดือนอื่น');
    assert.ok(/สินค้าเสียหาย 10 Con 66\.7%/.test(s), s);
    assert.ok(/สูญหายทั้งหมด 4 Con 26\.7%/.test(s));
    assert.ok(/สูญหายบางส่วน 1 Con 6\.7%/.test(s));
  });

  await t('หน้า 1: ตารางสถานะ (X4+X5+X6 / KN / ยื่นเคลม KEX / K1 / A1+C1) ไม่นับซ้ำ', async () => {
    assert.deepStrictEqual(row(0, 'NIM ปิดจบลูกค้า').slice(1), ['3 Con', '20.0%']);
    assert.deepStrictEqual(row(0, 'NIM รับภาระ').slice(1), ['1 Con', '6.7%']);
    assert.deepStrictEqual(row(0, 'ยื่นเคลม KEX').slice(1), ['8 Con', '53.3%']);
    assert.deepStrictEqual(row(0, 'รอยื่นเคลม KEX').slice(1), ['1 Con', '6.7%']);
    assert.deepStrictEqual(row(0, 'รอพิจารณาเงื่อนไข').slice(1), ['2 Con', '13.3%']);
    assert.ok(!row(0, 'อื่น ๆ'), 'ไม่มีเคสตกหล่น');
    assert.deepStrictEqual(row(0, 'รวม').slice(1), ['15 Con', '100.0%']);
    assert.ok(/4 Con \(26\.7%\) NIM ดำเนินการกับลูกค้าโดยไม่ยื่นเคลม KEX/.test(slides[0].text), 'แถบล่าง = ปิดจบลูกค้า + NIM รับภาระ');
  });

  await t('หน้า 2: การ์ด จำนวน / ยอดยื่นเคลม / ได้รับเงินจาก KEX / อัตราอนุมัติ', async () => {
    const s = slides[1].text;
    assert.ok(/จำนวนที่ยื่นเคลม 8 Con/.test(s), s);
    assert.ok(/ยอดยื่นเคลมทั้งหมด 5,000\.00 ?บาท/.test(s), 'ยอดยื่นเคลมไม่รวม KN');
    assert.ok(/ได้รับเงินจาก KEX 2,800\.00 ?บาท 2 Con · รอโอน 600\.00/.test(s), s);
    assert.ok(/อัตราการอนุมัติเคลม 50\.0% \(อนุมัติ 3 \/ อนุมัติ\+ปฏิเสธ 6\)/.test(s), s);
  });

  await t('หน้า 2: ตารางผลพิจารณา 5 แถว + มูลค่ายื่นเคลม + มูลค่าอนุมัติ', async () => {
    assert.deepStrictEqual(row(1, 'อนุมัติ – ได้รับเงินแล้ว').slice(1), ['2', '25.0%', '3,000.00', '2,900.00']);
    assert.deepStrictEqual(row(1, 'อนุมัติ – รอโอนเงิน').slice(1), ['1', '12.5%', '700.00', '600.00']);
    assert.deepStrictEqual(row(1, 'ปฏิเสธเคลม').slice(1), ['3', '37.5%', '800.00', '–']);
    assert.deepStrictEqual(row(1, 'รอผลพิจารณา (อุทธรณ์ 1)').slice(1), ['1', '12.5%', '300.00', '–']);
    assert.deepStrictEqual(row(1, 'ลูกค้ายกเลิกเคลม').slice(1), ['1', '12.5%', '200.00', '–']);
    assert.deepStrictEqual(row(1, 'รวม').slice(1), ['8', '100.0%', '5,000.00', '3,500.00']);
  });

  await t('หน้า 2: ระยะเวลายื่นเคลมจนได้เงิน เร็วสุด / เฉลี่ย / นานสุด', async () => {
    assert.ok(/เร็วที่สุด 10 วัน เฉลี่ย 15 วัน นานที่สุด 20 วัน/.test(slides[1].text), slides[1].text);
  });

  await t('หน้า 3: สาเหตุที่ KEX ปฏิเสธ (ไม่มีกราฟ) · ยังไม่ระบุสาเหตุอยู่ท้าย', async () => {
    const s = slides[2].text;
    assert.ok(/KEX ปฏิเสธเคลม 3 Con 50\.0% ของเคสที่ได้ผล/.test(s), s);
    assert.ok(/มูลค่าที่ถูกปฏิเสธ 800\.00 ?บาท/.test(s));
    assert.ok(/สาเหตุอันดับ 1 เอกสารไม่สมบูรณ์ 2 Con · 66\.7%/.test(s), s);
    assert.deepStrictEqual(slides[2].rows.map(r => r[0]), ['เอกสารไม่สมบูรณ์', 'ยังไม่ระบุสาเหตุ', 'รวม']);
    assert.deepStrictEqual(slides[2].rows[0].slice(1), ['2', '66.7%', '650.00']);
    assert.ok(slides[2].rows.every(r => r.length === 4), 'ไม่มีคอลัมน์กราฟ');
    assert.ok(/ยังไม่ระบุสาเหตุ = /.test(s), 'มีหมายเหตุ');
  });

  await t('เดือนที่ไม่มีเคส KEX ปฏิเสธ → หน้า 3 แสดงข้อความแทนตาราง', async () => {
    const s = await page.evaluate(() => { const d = document.createElement('div'); d.innerHTML = meetSlides('2026-10')[2]; const x = d.innerText; return x; });
    assert.ok(/รอบนี้ยังไม่มีเคสที่ KEX ปฏิเสธ/.test(s), s);
  });

  await t('กดปุ่ม → บันทึกรูป 3 ไฟล์ ขนาด 1600×900 ตามชื่อรอบเดือน', async () => {
    const got = await page.evaluate(() => new Promise(res => {
      const names = [];
      window.saveImage = function (id, fname, after) {
        const el = document.getElementById(id).firstElementChild;
        names.push([fname, el.offsetWidth, el.offsetHeight, el.scrollHeight]);
        if (names.length === 3) setTimeout(() => res(names), 400);
        after && after();
      };
      S.dash.month = '2026-11';
      saveMeetImages();
    }));
    assert.deepStrictEqual(got.map(g => g[0]), ['ประชุม_KEX_2026-11_1_ภาพรวม.png', 'ประชุม_KEX_2026-11_2_ผลการยื่นเคลม.png', 'ประชุม_KEX_2026-11_3_สาเหตุที่ปฏิเสธ.png']);
    got.forEach(g => { assert.strictEqual(g[1], 1600); assert.strictEqual(g[2], 900); assert.ok(g[3] <= 900, g[0] + ' เนื้อหาล้นกรอบ ' + g[3]); });
    assert.strictEqual(await page.evaluate(() => document.getElementById('a4wrap').innerHTML), '', 'ล้างพื้นที่วาดรูปหลังเสร็จ');
  });

  await t('ไม่มี error ในหน้าเว็บ', async () => { assert.deepStrictEqual(errs, []); });

  await browser.close();
  console.log(out.join('\n'));
  console.log(process.exitCode ? '\nมีข้อที่ไม่ผ่าน' : '\nผ่านทั้งหมด ' + out.length + ' ข้อ');
})();
