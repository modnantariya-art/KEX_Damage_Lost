// ทดสอบหน้าเว็บ: ปุ่มลูกค้ายกเลิกเคลม (ต้องมี Playwright + Chromium) · ข้อมูลสมมติทั้งหมด
// ใช้: node tests/web-cancel.test.js
const assert = require('assert');
const path = require('path');
const { chromium } = require('playwright');
const setup = require('./connector-pending.test.js');

(async () => {
  const html = path.join(__dirname, '..', 'index.html');
  const { api, get } = setup();
  let oldConnector = false; // จำลองตัวเชื่อมรุ่นเก่าที่ยังไม่มีสถานะ X8
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', d => d.accept());
  await page.route('https://script.google.com/**', async r => {
    const req = JSON.parse(r.request().postData() || '{}');
    let body;
    try {
      let result = JSON.parse(JSON.stringify(api(req.action, req.args)));
      if (oldConnector && result.boot) result.boot.statuses = result.boot.statuses.filter(s => ['X8', 'KC', 'NC'].indexOf(s.code) < 0);
      body = { ok: true, result };
    } catch (e) { body = { ok: false, error: e.message }; }
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.addInitScript(() => localStorage.setItem('kexClaimSession', JSON.stringify({ password: 'test', user: 'ทดสอบ' })));
  await page.goto('file://' + html);
  await page.waitForSelector('.dsec');
  const out = [];
  const t = async (name, fn) => { try { await fn(); out.push('ผ่าน  ' + name); } catch (e) { out.push('ไม่ผ่าน ' + name + '\n      ' + e.message); process.exitCode = 1; } };
  const open = async id => { await page.evaluate(i => go('form', i), id); await page.waitForTimeout(400); };

  await t('เคสรอผล KEX: มีกล่องลูกค้ายกเลิกเคลม', async () => {
    await open('T-B');
    assert.strictEqual(await page.locator('button[data-act="cust_cancel"]').count(), 1);
  });

  await t('กดโดยยังไม่กรอก → ช่องขึ้นสีแดง เคสยังไม่ปิด', async () => {
    await page.click('button[data-act="cust_cancel"]');
    await page.waitForSelector('#f-cancel_date.err');
    assert.ok(await page.locator('#f-cancel_reason.err').count());
    assert.ok(/^C2 /.test(get('T-B', 'status')));
  });

  await t('กรอกครบแล้วกด → ปิดเคส "ลูกค้ายกเลิกเคลม" แสดงวันที่และเหตุผล', async () => {
    await page.fill('#f-cancel_date', '2026-12-17');
    await page.fill('#f-cancel_reason', 'ลูกค้าได้รับสินค้าครบแล้ว (ทดสอบ)');
    await page.click('button[data-act="cust_cancel"]');
    await page.waitForFunction(() => /ปิด · ลูกค้ายกเลิกเคลม/.test(document.querySelector('#main').innerText));
    assert.ok(/^X8 /.test(get('T-B', 'status')));
    const txt = await page.locator('#main').innerText();
    assert.ok(/ลูกค้าได้รับสินค้าครบแล้ว \(ทดสอบ\)/.test(txt) && /17\/12\/2026/.test(txt));
  });

  await t('KEX อนุมัติรอเงิน / ยังไม่แจ้ง KEX: ไม่มีปุ่มลูกค้ายกเลิกเคลม', async () => {
    await open('T-E');
    assert.strictEqual(await page.locator('button[data-act="cust_cancel"]').count(), 0, 'T-E (K3)');
    await open('T-A');
    assert.strictEqual(await page.locator('button[data-act="cust_cancel"]').count(), 0, 'T-A (K1)');
    assert.strictEqual(await page.locator('button[data-act="cancel_nodamage"]').count(), 1, 'ปุ่มยกเลิกเคลมแบบเดิมยังอยู่');
  });

  await t('Dashboard: ส่วนเคลมกับ KEX มีแถว "ลูกค้ายกเลิกเคลม"', async () => {
    await page.evaluate(() => go('dashboard'));
    await page.selectOption('#d-month', '2026-12');
    await page.waitForTimeout(300);
    const row = await page.locator('table.mini tr', { hasText: 'ลูกค้ายกเลิกเคลม' }).innerText();
    assert.ok(/ลูกค้ายกเลิกเคลม\s+1\b/.test(row), row);
  });

  await t('กระทบยอดเงิน: แยกแถว "ลูกค้ายกเลิก ไม่ต้องโอน" และไม่อยู่ในค้างโอนลูกค้า', async () => {
    await page.evaluate(() => go('reconcile'));
    await page.waitForTimeout(300);
    const nc = await page.locator('.rc-sr', { hasText: 'ลูกค้ายกเลิก ไม่ต้องโอน' }).innerText();
    assert.ok(/1 เคส/.test(nc), nc);
    await page.evaluate(() => { S.rec.tab = 'pay'; render(); });
    const ids = await page.locator('#main table').last().innerText();
    assert.ok(!/T-B/.test(ids), 'T-B ต้องไม่อยู่ในแท็บค้างโอน');
  });

  await t('ตัวเชื่อมยังเป็นรุ่นเก่า → ไม่แสดงปุ่ม (กันกดแล้ว error)', async () => {
    oldConnector = true;
    await page.reload(); await page.waitForSelector('.dsec');
    await page.evaluate(() => refreshAll()); await page.waitForTimeout(500);
    await open('T-C');
    assert.strictEqual(await page.locator('button[data-act="cust_cancel"]').count(), 0);
  });

  await t('ไม่มี error ในหน้าเว็บ', async () => assert.deepStrictEqual(errs, []));
  console.log(out.join('\n'));
  await browser.close();
})();
