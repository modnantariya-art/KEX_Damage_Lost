// ทดสอบหน้าเว็บ: สาเหตุที่ KEX ปฏิเสธ (ต้องมี Playwright + Chromium) · ข้อมูลสมมติทั้งหมด
// ใช้: node tests/web-reject.test.js
const assert = require('assert');
const path = require('path');
const { chromium } = require('playwright');
const setup = require('./connector-pending.test.js');

(async () => {
  const html = path.join(__dirname, '..', 'index.html');
  const { ss, ctx, api, get } = setup();
  // T-C = เคสเก่าที่ KEX ปฏิเสธแล้ว แต่ยังไม่มีสาเหตุ · T-D = KEX ปฏิเสธ สาเหตุเอกสารไม่สมบูรณ์
  const cases = ss.sheets.Cases.g, keys = cases[2];
  const set = (id, k, v) => { cases[cases.findIndex(r => r[0] === id)][keys.indexOf(k)] = v; };
  set('T-C', 'kex_track', ctx.ST.KX); set('T-C', 'kex_decision', 'ปฏิเสธ'); set('T-C', 'reject_reason', 'เหตุผลเดิม (ทดสอบ)');
  api('init');
  assert.ok(api('saveCase', [{ case_id: 'T-D', action: 'kex_close_reject', fields: { kex_decision: 'ปฏิเสธ', kex_decision_date: '2026-12-14', reject_category: 'เอกสารไม่สมบูรณ์', reject_reason: 'ทดสอบ' } }]).ok);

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
  await page.goto('file://' + html);
  await page.waitForSelector('.dsec');
  const out = [];
  const t = async (name, fn) => { try { await fn(); out.push('ผ่าน  ' + name); } catch (e) { out.push('ไม่ผ่าน ' + name + '\n      ' + e.message); process.exitCode = 1; } };
  const open = async id => { await page.evaluate(i => go('form', i), id); await page.waitForTimeout(400); };

  await t('เลือกผล = ปฏิเสธ → มีช่องเลือกสาเหตุ (บังคับ) 8 รายการ + ช่องรายละเอียดเหตุผลเหมือนเดิม', async () => {
    await open('T-B');
    assert.strictEqual(await page.locator('#f-reject_category').count(), 0, 'ยังไม่เลือกผล ต้องยังไม่มีช่องสาเหตุ');
    await page.selectOption('#f-kex_decision', 'ปฏิเสธ');
    await page.waitForSelector('#f-reject_category');
    const opts = await page.locator('#f-reject_category option').allInnerTexts();
    assert.strictEqual(opts.length, 9, opts.join(','));
    assert.ok(opts.indexOf('รูปภาพไม่สมบูรณ์') >= 0);
    const lab = await page.locator('label[for="f-reject_category"] .lab').innerText();
    assert.ok(/สาเหตุที่ KEX ปฏิเสธ \*/.test(lab), lab);
    assert.ok(/รายละเอียดเหตุผล/.test(await page.locator('label[for="f-reject_reason"] .lab').innerText()));
  });

  await t('กดปิดฝั่ง KEX โดยยังไม่เลือกสาเหตุ → ช่องขึ้นสีแดง ยังไม่ปิด', async () => {
    await page.fill('#f-kex_decision_date', '2026-12-15');
    await page.fill('#f-reject_reason', 'ขาดใบแจ้งหนี้ (ทดสอบ)');
    await page.click('button[data-act="kex_close_reject"]');
    await page.waitForSelector('#f-reject_category.err');
    assert.ok(/^K2 /.test(get('T-B', 'kex_track')));
  });

  await t('เลือกสาเหตุแล้วกด → KEX ปฏิเสธ · หน้าเคสแสดงสาเหตุและรายละเอียด', async () => {
    await page.selectOption('#f-reject_category', 'เอกสารไม่สมบูรณ์');
    await page.click('button[data-act="kex_close_reject"]');
    await page.waitForFunction(() => !document.querySelector('button[data-act="kex_close_reject"]'));
    assert.ok(/^KX /.test(get('T-B', 'kex_track')));
    assert.strictEqual(get('T-B', 'reject_category'), 'เอกสารไม่สมบูรณ์');
    const txt = await page.locator('#main').innerText();
    assert.ok(/สาเหตุที่ KEX ปฏิเสธ\s+เอกสารไม่สมบูรณ์/.test(txt), 'ต้องแสดงสาเหตุ');
    assert.ok(/ขาดใบแจ้งหนี้ \(ทดสอบ\)/.test(txt));
  });

  await t('รายการเคส: ใต้ป้าย "KEX ปฏิเสธ" แสดงสาเหตุ · เคสเก่าขึ้น "ยังไม่ระบุสาเหตุ"', async () => {
    await page.evaluate(() => go('list'));
    await page.waitForTimeout(300);
    const rowB = await page.locator('tbody tr', { hasText: 'T-B' }).locator('td').nth(4).innerText();
    const rowC = await page.locator('tbody tr', { hasText: 'T-C' }).locator('td').nth(4).innerText();
    assert.ok(/KEX ปฏิเสธ\s+เอกสารไม่สมบูรณ์/.test(rowB), rowB);
    assert.ok(/KEX ปฏิเสธ\s+ยังไม่ระบุสาเหตุ/.test(rowC), rowC);
    const rowA = await page.locator('tbody tr', { hasText: 'T-A' }).locator('td').nth(4).innerText();
    assert.ok(!/สาเหตุ/.test(rowA), 'เคสที่ไม่ได้ถูกปฏิเสธต้องไม่มีบรรทัดสาเหตุ');
  });

  await t('Dashboard: ใต้แถว KEX ปฏิเสธ มีบรรทัดย่อยแยกสาเหตุ (ยังไม่ระบุไว้ท้าย) กดดูรายการเคสได้', async () => {
    await page.evaluate(() => go('dashboard'));
    await page.selectOption('#d-month', '2026-12');
    await page.waitForTimeout(300);
    const subs = await page.locator('table.mini tr.subr').allInnerTexts();
    assert.strictEqual(subs.length, 2, subs.join(' | '));
    assert.ok(/เอกสารไม่สมบูรณ์\s+2\s+66\.7%/.test(subs[0]), subs[0]);
    assert.ok(/ยังไม่ระบุสาเหตุ\s+1\s+33\.3%/.test(subs[1]), subs[1]);
    assert.strictEqual(await page.locator('table.mini tr.subr[data-drill]').count(), 2);
    const a4 = await page.evaluate(() => DASHX());
    assert.ok(/· เอกสารไม่สมบูรณ์/.test(a4) && /· ยังไม่ระบุสาเหตุ/.test(a4), 'รูป A4 ของ Dashboard ต้องมีบรรทัดย่อยด้วย');
  });

  await t('กระทบยอดเงิน: ใต้ KEX ปฏิเสธ แยกสาเหตุ จำนวนเคสและยอด', async () => {
    await page.evaluate(() => go('reconcile'));
    await page.waitForTimeout(300);
    const subs = await page.locator('.rc-sr.sub').allInnerTexts();
    assert.strictEqual(subs.length, 2, subs.join(' | '));
    assert.ok(/เอกสารไม่สมบูรณ์\s+2 เคส\s+2,000/.test(subs[0]), subs[0]);
  });

  await t('ข้อความสรุป LINE: มีบรรทัดย่อยสาเหตุใต้ KEX ปฏิเสธ', async () => {
    const txt = await page.evaluate(() => summaryText('2026-12'));
    assert.ok(/• KEX ปฏิเสธ 3 เคส[^\n]*\n   - เอกสารไม่สมบูรณ์ 2 เคส: [\d,]+ บาท\n   - ยังไม่ระบุสาเหตุ 1 เคส/.test(txt), txt);
  });

  await t('สรุปรายเดือน: มีตารางสาเหตุที่ KEX ปฏิเสธ ทั้งบนหน้าจอและรูป A4', async () => {
    await page.evaluate(() => go('summary'));
    await page.waitForTimeout(300);
    const sec = await page.locator('section', { hasText: 'สาเหตุที่ KEX ปฏิเสธ' }).innerText();
    assert.ok(/เอกสารไม่สมบูรณ์\s+2/.test(sec), sec);
    const a4 = await page.evaluate(() => a4Summary());
    assert.ok(/สาเหตุที่ KEX ปฏิเสธ/.test(a4) && /ยังไม่ระบุสาเหตุ/.test(a4));
  });

  await t('เคสเก่าที่ยังไม่มีสาเหตุ: เลือกสาเหตุในหน้าเคสแล้วบันทึกได้', async () => {
    await open('T-C');
    await page.waitForSelector('#f-reject_category');
    await page.selectOption('#f-reject_category', 'สินค้าไม่ได้สูญหาย');
    await page.click('button[data-act="save"]');
    await page.waitForFunction(() => !document.querySelector('#f-reject_category') || document.querySelector('#f-reject_category').value === 'สินค้าไม่ได้สูญหาย');
    await page.waitForTimeout(400);
    assert.strictEqual(get('T-C', 'reject_category'), 'สินค้าไม่ได้สูญหาย');
    assert.ok(/^KX /.test(get('T-C', 'kex_track')));
  });

  await t('ไม่มี error ในหน้าเว็บ', async () => assert.deepStrictEqual(errs, []));
  console.log(out.join('\n'));
  await browser.close();
})();
