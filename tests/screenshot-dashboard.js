// เปิด index.html ด้วยข้อมูลสมมติ แล้วถ่ายรูปหน้า Dashboard
// ใช้: node tests/screenshot-dashboard.js <out.png> [กว้าง] [ความคมชัด] [เดือน yyyy-mm]
// ข้อมูลสมมติจาก mockdata.js · ไม่เชื่อม Google Sheet จริง
const { chromium } = require('playwright');
const path = require('path');
const build = require('./mockdata');
(async () => {
  const [out, w, scale, month] = process.argv.slice(2);
  const html = path.join(__dirname, '..', 'index.html'), code = path.join(__dirname, '..', 'sheet-connector', 'Code.gs');
  const data = build(code);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: Number(w || 1366), height: 900 }, deviceScaleFactor: Number(scale || 1) });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.route('https://script.google.com/**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, result: data }) }));
  await page.addInitScript(() => localStorage.setItem('kexClaimSession', JSON.stringify({ password: 'mock', user: 'ทดสอบ ก' })));
  await page.goto('file://' + path.resolve(html));
  await page.waitForSelector('.dsec', { timeout: 20000 });
  if (month) { await page.selectOption('#d-month', month); await page.waitForTimeout(300); }
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  await page.screenshot({ path: out, fullPage: true });
  console.log('cases', data.cases.length, 'errors', JSON.stringify(errs));
  await browser.close();
})();
