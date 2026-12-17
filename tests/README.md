# ชุดทดสอบ (ข้อมูลสมมติทั้งหมด)

ชุดทดสอบนี้ไม่เชื่อม Google Sheet จริง และไม่ต้องใช้รหัสทีม
ใช้ Google Sheet จำลองที่สร้างขึ้นในเครื่อง แล้วรัน `sheet-connector/Code.gs` ตัวจริงบนนั้น
**ห้ามใส่ข้อมูลลูกค้าจริงในโฟลเดอร์นี้** เพราะ repo เป็น public

ต้องมี Node.js ส่วนการทดสอบหน้าเว็บและการถ่ายรูปต้องมี Playwright + Chromium ด้วย

| ไฟล์ | ใช้ทำอะไร |
|---|---|
| `gas-mock.js` | ตัวจำลอง Google Apps Script ได้แก่ SpreadsheetApp, Utilities, LockService ฯลฯ |
| `connector-pending.test.js` | ทดสอบตัวเชื่อม: ผลพิจารณา KEX = รอพิจารณา ระหว่างรอผล (11 ข้อ) |
| `web-pending.test.js` | เปิด `index.html` ใน Chromium แล้วกดปุ่มจริง โดยส่งคำสั่งไปที่ตัวเชื่อมจำลอง (6 ข้อ) |
| `connector-reject.test.js` | ทดสอบตัวเชื่อม: สาเหตุที่ KEX ปฏิเสธ + คอลัมน์รายการในชีต Lists (8 ข้อ) |
| `web-reject.test.js` | ทดสอบหน้าเว็บ: ช่องเลือกสาเหตุ, รายการเคส, Dashboard, กระทบยอดเงิน, ข้อความสรุป, สรุปรายเดือน (10 ข้อ) |
| `connector-cancel.test.js` | ทดสอบตัวเชื่อม: ลูกค้ายกเลิกเคลมหลังแจ้ง KEX + การอัปเดตตารางสถานะในชีต Lists (6 ข้อ) |
| `web-cancel.test.js` | ทดสอบปุ่มลูกค้ายกเลิกเคลมบนหน้าเว็บ Dashboard และกระทบยอดเงิน (8 ข้อ) |
| `mockdata.js` | สร้างเคสสมมติประมาณ 66 เคส สำหรับดูหน้าตา Dashboard |
| `web-meeting.test.js` | ทดสอบหน้าเว็บ: รูปสรุปประชุม KEX 3 หน้า (ตัวเลขทุกตาราง/การ์ด, ชื่อไฟล์, ขนาด 16:9 ไม่ล้นกรอบ) (10 ข้อ) |
| `screenshot-dashboard.js` | ถ่ายรูปหน้า Dashboard ด้วยข้อมูลสมมติ |

## วิธีรัน (สั่งจากโฟลเดอร์บนสุดของ repo)

ทดสอบตัวเชื่อม

```bash
node tests/connector-pending.test.js
```

```bash
node tests/connector-cancel.test.js
```

```bash
node tests/connector-reject.test.js
```

ทดสอบหน้าเว็บ

```bash
node tests/web-pending.test.js
```

```bash
node tests/web-cancel.test.js
```

```bash
node tests/web-reject.test.js
```

```bash
node tests/web-meeting.test.js
```

ถ่ายรูป Dashboard เดือน พ.ย. 2569 ขนาดกว้าง 1366 px คมชัด 2 เท่า

```bash
node tests/screenshot-dashboard.js dashboard.png 1366 2 2026-11
```

ทุกข้อต้องขึ้น `ผ่าน` ถ้ามีข้อที่ขึ้น `ไม่ผ่าน` คำสั่งจะจบด้วย exit code 1
