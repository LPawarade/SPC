const express = require('express');
const app = express();

const port = process.env.PORT || 5002;

// Middleware สำหรับอนุญาตให้ระบบอ่านข้อมูลแบบ JSON ได้ (จำเป็นมากเวลาทำ API)
app.use(express.json());

// ----------------------------------------
// Routes (ตั้งค่า API ของคุณตรงนี้)
// ----------------------------------------

// หน้าแรกสำหรับทดสอบว่า Server รันติดไหม
app.get('/', (req, res) => {
  res.send('Hello! Express Backend is running.');
});

// ตัวอย่าง API Route สำหรับดึงข้อมูล
app.get('/api/users', (req, res) => {
  const users = [
    { id: 1, name: 'John Doe' },
    { id: 2, name: 'Jane Smith' }
  ];
  res.json({ success: true, data: users });
});

// ----------------------------------------
// เริ่มต้นรัน Server
// ----------------------------------------
app.listen(port, () => {
  console.log(`> Express API is ready on http://localhost:${port}`);
});