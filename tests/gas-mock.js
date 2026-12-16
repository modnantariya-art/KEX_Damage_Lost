// ตัวจำลอง Google Apps Script (SpreadsheetApp ฯลฯ) สำหรับรัน Code.gs ด้วย Node — ใช้ข้อมูลสมมติเท่านั้น
const fs = require('fs'), vm = require('vm');

const OFFSET = { 'Asia/Bangkok': 7, 'UTC': 0, 'GMT': 0 };
const pad = (n, w = 2) => String(n).padStart(w, '0');
function formatDate(d, tz, fmt) {
  const t = new Date(d.getTime() + (OFFSET[tz] || 0) * 3600e3);
  const Y = t.getUTCFullYear(), M = t.getUTCMonth() + 1, D = t.getUTCDate(), h = t.getUTCHours(), m = t.getUTCMinutes(), s = t.getUTCSeconds();
  return fmt.replace('yyyy', Y).replace('yy', String(Y).slice(2)).replace('MM', pad(M)).replace('dd', pad(D))
    .replace('HH', pad(h)).replace('mm', pad(m)).replace('ss', pad(s));
}
function parseDate(str, tz, fmt) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2}))?$/.exec(str);
  if (!m) throw new Error('parseDate: ' + str);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) - (OFFSET[tz] || 0) * 3600e3);
}
/** 'yyyy-mm-dd' → Date เที่ยงคืนเวลาไทย (เหมือนเซลล์วันที่ใน Sheet) */
const bkk = s => parseDate(s, 'Asia/Bangkok');

class Sheet {
  constructor(name, rows) { this.name = name; this.g = rows || []; }
  cell(r, c) { return (this.g[r - 1] && this.g[r - 1][c - 1] !== undefined) ? this.g[r - 1][c - 1] : ''; }
  put(r, c, v) { while (this.g.length < r) this.g.push([]); const row = this.g[r - 1]; while (row.length < c) row.push(''); row[c - 1] = v; }
  getLastRow() { for (let r = this.g.length; r >= 1; r--) if ((this.g[r - 1] || []).some(v => v !== '' && v != null)) return r; return 0; }
  getLastColumn() { let m = 0; this.g.forEach(row => { for (let c = row.length; c >= 1; c--) if (row[c - 1] !== '' && row[c - 1] != null) { m = Math.max(m, c); break; } }); return m; }
  getMaxRows() { return Math.max(this.g.length, 1000); }
  getRange(r, c, nr, nc) { return new Range(this, r, c, nr || 1, nc || 1); }
  getDataRange() { return new Range(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  appendRow(vals) { const r = this.getLastRow() + 1; vals.forEach((v, i) => this.put(r, i + 1, v)); return this; }
  setFrozenRows() { return this; }
  getName() { return this.name; }
}
class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sh.cell(this.r + i, this.c + j)); out.push(row); } return out; }
  getValue() { return this.sh.cell(this.r, this.c); }
  setValues(v) {
    if (v.length !== this.nr || v.some(row => row.length !== this.nc)) throw new Error('setValues: ขนาดไม่ตรงกับช่วง');
    v.forEach((row, i) => row.forEach((x, j) => this.sh.put(this.r + i, this.c + j, x))); return this;
  }
  setValue(v) { this.sh.put(this.r, this.c, v); return this; }
  setNumberFormat() { return this; }
  setFontWeight() { return this; }
  copyTo(dest) { this.getValues().forEach((row, i) => row.forEach((x, j) => dest.sh.put(dest.r + i, dest.c + j, x))); }
}
class Spreadsheet {
  constructor() { this.sheets = {}; }
  add(name, rows) { return (this.sheets[name] = new Sheet(name, rows)); }
  getSheetByName(n) { return this.sheets[n] || null; }
  insertSheet(n) { return this.add(n, []); }
  getUrl() { return 'about:blank'; }
  getSpreadsheetTimeZone() { return 'Asia/Bangkok'; }
}

/** โหลด Code.gs ลงใน context ใหม่ (ใช้ Date ตัวเดียวกับ Node เพื่อให้ instanceof Date ใน Code.gs ใช้ได้) */
function load(codePath, ss) {
  const ctx = {
    Date, console, JSON, Math, Number, String, Object, Array, RegExp, Error,
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {}, getUi() { throw new Error('ไม่มี UI ในตัวจำลอง'); } },
    Utilities: { formatDate, parseDate },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Session: { getActiveUser: () => ({ getEmail: () => 'tester@example.invalid' }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
    ScriptApp: { getProjectTriggers: () => [] }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(codePath, 'utf8'), ctx, { filename: 'Code.gs' });
  return ctx;
}

module.exports = { Spreadsheet, load, bkk, formatDate };
