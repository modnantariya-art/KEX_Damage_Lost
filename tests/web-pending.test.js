// ทดสอบหน้าเว็บ index.html กับ Code.gs ตัวจริงบน Sheet จำลอง (ข้อมูลสมมติ)
// ใช้: node tests/web-pending.test.js   (ต้องมี Playwright + Chromium) · ระบุ index.html อื่น / โฟลเดอร์เก็บรูปได้เป็น argument
const assert = require('assert');
const path = require('path');
const { chromium } = require('playwright');
const setup = require('./connector-pending.test.js');

(async () => {
  const html = process.argv[2] || path.join(__dirname, '..', 'index.html'), outDir = process.argv[3];
  const { api, get } = setup();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', d => d.accept());
  await page.route('https://script.google.com/**', async r => {
    const req = JSON.parse(r.request().postData() || '{}');
    let body;
    try { body = { ok: true, result: api(req.action, req.args) }; } catch (e) { body = { ok: false, error: e.message }; }
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.addInitScript(() => localStorage.setItem('kexClaimSession', JSON.stringify({ password: 'test', user: 'ทดสอบ' })));
  await page.goto('file://' + path.resolve(html));
  await page.waitForSelector('.dsec');
  const out = [];
  const t = async (name, fn) => { try { await fn(); out.push('ผ่าน  ' + name); } catch (e) { out.push('ไม่ผ่าน ' + name + '\n      ' + e.message); process.exitCode = 1; } };

  await t('Dashboard: อัตราอนุมัติไม่นับเคสรอพิจารณา', async () => {
    const txt = await page.locator('.tile', { hasText: 'อัตราอนุมัติ' }).first().innerText();
    // เคส ธ.ค. ที่ได้ผลจริง: T-D (อนุมัติบางส่วน), T-H (อนุมัติเต็ม) · T-B, T-C รอพิจารณา ไม่นับ
    assert.ok(/2 จาก 2 เคสที่ได้ผล/.test(txt), txt);
  });

  await page.evaluate(() => go('form', 'T-B'));
  await page.waitForSelector('#f-kex_decision');
  await page.waitForTimeout(300);
  await t('หน้าเคสรอผล KEX: ช่องผลพิจารณาเป็น "— เลือก —" และไม่มีตัวเลือกรอพิจารณา', async () => {
    assert.strictEqual(await page.inputValue('#f-kex_decision'), '');
    const optsTxt = await page.locator('#f-kex_decision option').allInnerTexts();
    assert.ok(!optsTxt.some(o => /รอพิจารณา/.test(o)), optsTxt.join(','));
  });
  if (outDir) await page.locator('.lanes').screenshot({ path: path.join(outDir, 'case-k2.png') });

  await t('กดบันทึกผล KEX โดยไม่เลือกผล → แจ้งให้กรอก ช่องผลขึ้นสีแดง เคสยังรอผล', async () => {
    await page.fill('#f-kex_decision_date', '2026-12-15');
    await page.fill('#f-approved_amount', '1000');
    await page.click('button[data-act="kex_result"]');
    await page.waitForSelector('#f-kex_decision.err');
    assert.ok(/^K2 /.test(get('T-B', 'kex_track')));
    assert.strictEqual(get('T-B', 'kex_decision'), 'รอพิจารณา');
  });

  await t('เลือกผลแล้วกดบันทึกผล KEX → รอเงิน KEX', async () => {
    await page.selectOption('#f-kex_decision', 'อนุมัติเต็มจำนวน');
    await page.waitForTimeout(200);
    if (!(await page.inputValue('#f-kex_decision_date'))) await page.fill('#f-kex_decision_date', '2026-12-15');
    if (!(await page.inputValue('#f-approved_amount'))) await page.fill('#f-approved_amount', '1000');
    await page.click('button[data-act="kex_result"]');
    await page.waitForFunction(() => !document.querySelector('button[data-act="kex_result"]'));
    assert.ok(/^K3 /.test(get('T-B', 'kex_track')), get('T-B', 'kex_track'));
    assert.strictEqual(get('T-B', 'kex_decision'), 'อนุมัติเต็มจำนวน');
  });

  await page.evaluate(() => go('form', 'T-A'));
  await page.waitForSelector('button[data-act="kex_submit"]');
  await t('กดแจ้งเคลม KEX แล้ว จากหน้าเว็บ → Sheet ได้รอพิจารณา', async () => {
    await page.fill('#f-claim_submit_date', '2026-12-15');
    await page.click('button[data-act="kex_submit"]');
    await page.waitForFunction(() => !document.querySelector('button[data-act="kex_submit"]'));
    assert.ok(/^K2 /.test(get('T-A', 'kex_track')));
    assert.strictEqual(get('T-A', 'kex_decision'), 'รอพิจารณา');
  });

  await t('ไม่มี error ในหน้าเว็บ', async () => assert.deepStrictEqual(errs, []));
  console.log(out.join('\n'));
  await browser.close();
})();
