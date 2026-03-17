// server/src/index.js

// ทำไมต้องเรียก dotenv.config() เป็นบรรทัดแรกสุด?
// เหตุผล: เพื่อโหลดค่าจากไฟล์ .env เข้า process.env ทันที
// ถ้าเราไป require('./db') ก่อนเรียก dotenv ตัว db.js จะมองไม่เห็นค่ารหัสผ่าน DB 
// แล้วมันจะแจ้งเตือนว่า Missing required env variable ทันที ลำดับการ Import สำคัญมาก!
require('dotenv').config()
const express = require('express')
const cors = require('cors')

// Import ฟังก์ชัน closeAll ที่เราเพิ่งเพิ่มไปเพื่อใช้ตอนปิดเซิร์ฟเวอร์
const { connectAll, closeAll } = require('./db')
const authRoutes = require('./routes/auth')
const inlineRoutes = require('./routes/inline')

const app  = express()
const PORT = process.env.PORT || 3001

// ทำไมต้องดึง Origin จาก Environment Variable ในโหมด Production?
// เหตุผล: ป้องกันการ Hardcode โดเมนในซอร์สโค้ด ทำให้เวลาย้ายเซิร์ฟเวอร์ (เช่น จาก UAT ไป PROD)
// เราแค่แก้ค่าในไฟล์ .env ของเครื่องนั้นๆ ก็พอ ไม่ต้องมารื้อแก้โค้ดแล้ว Build ใหม่
const ALLOWED_ORIGINS =
  process.env.NODE_ENV === 'production'
    ? [process.env.CLIENT_URL].filter(Boolean)
    : ['http://localhost:3002', 'http://localhost:3000']

// ============================================================
// MIDDLEWARE CONFIGURATION
// ============================================================

// ทำไมต้องตั้งค่า CORS แบบนี้?
// เหตุผล: CORS (Cross-Origin Resource Sharing) เป็นกลไกความปลอดภัยของ Browser
// การเช็ค ALLOWED_ORIGINS จะป้องกันไม่ให้เว็บแปลกปลอมแอบยิง API ของเราจากหน้าเว็บอื่น 
// ส่วนในโหมด Dev เราอนุญาตให้ออริจินเป็น !origin (null/undefined) ได้ 
// เพื่อให้เราสามารถใช้เครื่องมืออย่าง Postman หรือ cURL ยิงมาเทสต์ API ได้สะดวกนั่นเอง
app.use(cors({
  origin: (origin, callback) => {
    if (!origin && process.env.NODE_ENV !== 'production') return callback(null, true)
    if (ALLOWED_ORIGINS.includes(origin)) return callback(null, true)
    callback(new Error(`CORS: origin "${origin}" not allowed`))
  },
  credentials:    true, // อนุญาตให้ส่ง Cookie หรือ Authorization Header ข้ามโดเมนได้
  methods:        ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}))

// ทำไมต้องจำกัด limit: '1mb'?
// เหตุผล: ป้องกันการโจมตีแบบ DoS (Denial of Service) 
// ถ้าไม่จำกัดไว้ Hacker อาจจะส่ง JSON ขนาด 10GB เข้ามา ทำให้ Server RAM เต็มแล้วพังทันที
// การจำกัดขนาดไว้ 1MB ถือว่าเหลือเฟือสำหรับข้อมูล SPC และเป็น Basic Security ที่ต้องมีเสมอ
app.use(express.json({ limit: '1mb' }))

// ============================================================
// ROUTES
// ============================================================
app.use('/api/auth',   authRoutes)
app.use('/api/inline', inlineRoutes)

// ทำไมต้องมี Endpoint /api/health?
// เหตุผล: เวลาเราเอาโค้ดขึ้น Production เครื่องมืออย่าง Docker, Kubernetes, หรือ Load Balancer 
// จะคอยยิงมาเช็คที่เส้นนี้ (Health Check) เพื่อดูว่า Server ยังรันอยู่ไหม 
// ถ้ามันยิงแล้วไม่ตอบกลับ มันจะได้ Restart ตัวเซิร์ฟเวอร์ให้เราอัตโนมัติ
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// ============================================================
// GLOBAL ERROR HANDLER
// ============================================================

// ทำไมต้องเอา Global Error Handler ไว้ล่างสุด?
// เหตุผล: ใน Express ลำดับของ Middleware สำคัญมาก มันทำงานจากบนลงล่าง
// การเอาไว้ล่างสุดแปลว่า "ถ้า Request ทะลุมาจนถึงตรงนี้โดยไม่มีใครตอบกลับ หรือเกิด Error ขึ้นแล้วมีการโยนผ่าน next(err)"
// ให้มารวมกันที่นี่ที่เดียว เราจะได้จัดการ Error format ให้หน้าตาเหมือนกันทั้งระบบ
app.use((err, _req, res, _next) => {
  console.error('[Global Error]', err)
  const status  = err.status ?? 500
  // ซ่อน Error Message ของระบบตอนขึ้น Production เพื่อความปลอดภัย
  const message = process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message
  res.status(status).json({ success: false, message })
})

// ============================================================
// START SERVER & GRACEFUL SHUTDOWN
// ============================================================

let server; // เก็บ instance ของเซิร์ฟเวอร์ไว้

// Connect DB ก่อน แล้วค่อย listen
// ทำไมต้องทำแบบนี้? เหตุผล: ถ้าเราเปิดรับ Request ก่อนที่ DB จะต่อเสร็จ User คนแรกๆ ที่เข้ามาจะเจอ Error DB รัวๆ 
connectAll()
  .then(() => {
    server = app.listen(PORT, () => {
      console.log(`✅ Server running on http://localhost:${PORT}`)
    })
  })
  .catch((err) => {
    console.error('❌ Failed to connect to database:', err.message)
    console.warn('⚠️  Starting server without DB (mock mode)...')
    server = app.listen(PORT, () => {
      console.log(`✅ Server running on http://localhost:${PORT} (no DB)`)
    })
  })

// ============================================================
// GRACEFUL SHUTDOWN (The Senior Touch)
// ============================================================
// ทำไมต้องทำ Graceful Shutdown?
// เหตุผล: เวลากด Ctrl+C หรือตอนที่ Docker สั่งหยุดคอนเทนเนอร์ (SIGTERM)
// ถ้าเราให้มันดับไปดื้อๆ Request ที่กำลังทำงานอยู่จะพัง (ค้างเติ่ง) และ Connection ของ DB จะกลายเป็นผี (Orphan) ค้างในระบบ
// การดักจับ Event พวกนี้จะช่วยให้เรา "เคลียร์ของ" ปิด DB และรอให้ Request ปัจจุบันทำงานเสร็จก่อนตายอย่างสงบ
const gracefulShutdown = async (signal) => {
  console.log(`\n🛑 Received ${signal}. Starting graceful shutdown...`)
  if (server) {
    server.close(async () => {
      console.log('✅ Express HTTP server closed.')
      await closeAll() // เรียกใช้ฟังก์ชันปิด Connection DB จาก db.js
      console.log('👋 Process terminated.')
      process.exit(0)
    })
  } else {
    process.exit(0)
  }
}

// ดักจับสัญญาณหยุดการทำงาน (Ctrl+C ในเครื่องตัวเอง หรือคำสั่งหยุดจาก Server)
process.on('SIGINT',  () => gracefulShutdown('SIGINT'))
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))