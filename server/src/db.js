// server/src/db.js
const sql = require('mssql')

// ============================================================
// ENVIRONMENT VARIABLES VALIDATION
// ============================================================
// ทำไมต้อง Validate และ Throw Error ตั้งแต่ตรงนี้?
// เหตุผล: หลักการ "Fail-Fast" ครับ ถ้าลืมใส่รหัสผ่าน DB แล้วปล่อยให้เซิร์ฟเวอร์รันขึ้นไปได้ 
// มันจะไปพังตอนที่มี User เข้ามาใช้งาน ซึ่งตามหาสาเหตุยากมาก ("config.server must be string" คืออะไร? งงไปหมด)
// การเช็คตรงนี้ ทำให้เซิร์ฟเวอร์แครชทันทีตอนสตาร์ท พร้อมบอกชัดเจนว่าลืมใส่ค่าอะไรใน .env 
const required = ['DB_SERVER', 'DB_USER', 'DB_PASSWORD']
for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing required env variable: ${key} — check your server/.env file`)
  }
}

// ============================================================
// BASE CONFIGURATION
// ============================================================
// ทำไมต้องแยก BASE_CONFIG ออกมา?
// เหตุผล: เพราะเราต้องต่อ Database 2 ก้อน (Master กับ QC) ที่อยู่บน Server เดียวกัน
// การสร้าง Base Object ไว้ จะช่วยลดการเขียนโค้ดซ้ำ (DRY - Don't Repeat Yourself)
// แค่เอา Base ไป Spread (...) แล้วเติมชื่อ Database ก็ใช้งานได้เลย
const BASE_CONFIG = {
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  server:   process.env.DB_SERVER,
  port:     parseInt(process.env.DB_PORT ?? '1433'),
  options: {
    // อ่านจาก .env — รองรับทั้ง 'true'/'false' string
    // ทำไมต้องแปลงเป็น boolean? เพราะ mssql driver รับค่า encrypt เป็น boolean เท่านั้น
    encrypt:                process.env.DB_ENCRYPT    === 'true',
    trustServerCertificate: process.env.DB_TRUST_CERT === 'true',
  },
  
  // ทำไมต้องมี Connection Pool?
  // เหตุผล: การสร้าง Connection ไปยัง Database (TCP Handshake, Authen) ใช้เวลาและทรัพยากรเยอะมาก
  // Pool จะสร้าง Connection เตรียมไว้ (สูงสุด 10 เส้น) พอใช้เสร็จก็เอากลับมาคืนใน Pool ไม่ต้องต่อใหม่ทุกครั้ง
  pool: {
    max:             10,    // สูงสุด 10 connections พร้อมกัน (ป้องกัน DB ทำงานหนักเกินไป)
    min:              0,    // ไม่บังคับว่าต้องมี connection ค้างไว้ตลอด
    idleTimeoutMillis: 30000, // ถ้า connection ไหนว่างเกิน 30 วินาที ให้ตัดทิ้งเพื่อคืน RAM
  },
  requestTimeout: 15000,    // ถ้า Query ไหนรันนานเกิน 15 วินาที ให้ตัดจบ (Timeout) ป้องกัน Query ค้าง
}

// ============================================================
// CONNECTION POOLS
// ============================================================
// ทำไมต้องสร้าง 2 Pool แยกกัน? ทำไมไม่ใช้ Pool เดียวแล้วสลับ USE Database เอา?
// เหตุผล: ใน Node.js ที่ทำงานแบบ Asynchronous (หลาย Request ทำงานพร้อมกัน) 
// การสลับ Database Context ไปมาใน Pool เดียวกัน อาจทำให้ Request A เผลอไป Query ผิด Database ของ Request B ได้
// การสร้าง Pool แยกขาดจากกัน ปลอดภัยและรับประกันว่าไม่มั่วแน่นอน!
const masterPool = new sql.ConnectionPool({ ...BASE_CONFIG, database: 'FDB_Master' })
const qcPool     = new sql.ConnectionPool({ ...BASE_CONFIG, database: 'FDB_QC'     })

// ============================================================
// CONNECT & DISCONNECT FUNCTIONS
// ============================================================

async function connectAll() {
  // ทำไมถึงใช้ Promise.all?
  // เหตุผล: เพื่อให้มันยิงคำสั่งเชื่อมต่อ DB ทั้ง 2 ก้อน "พร้อมกัน" (Concurrent)
  // ถ้าทำทีละบรรทัด (await masterPool... แล้วค่อย await qcPool...) จะเสียเวลาสตาร์ทเซิร์ฟเวอร์นานขึ้น 2 เท่า
  await Promise.all([
    masterPool.connect(),
    qcPool.connect(),
  ])
  console.log('✅ Connected to FDB_Master')
  console.log('✅ Connected to FDB_QC')
}

// ฟังก์ชันเสริมจากลุง: สำหรับปิด Connection ให้เรียบร้อย
// ทำไมต้องมี?
// เหตุผล: เวลาเรากด Ctrl+C เพื่อหยุดเซิร์ฟเวอร์ (Graceful Shutdown) เราควรปิด Pool ด้วย
// ป้องกันไม่ให้มี Connection ผี (Orphaned Connections) ไปค้างฝั่ง SQL Server
async function closeAll() {
  try {
    await Promise.all([
      masterPool.close(),
      qcPool.close()
    ])
    console.log('🛑 Closed all database connections')
  } catch (err) {
    console.error('Error closing database connections', err)
  }
}

// ============================================================
// ERROR HANDLING
// ============================================================
// ทำไมต้องดักจับ Event 'error' ที่ Pool?
// เหตุผล: Connection ที่อยู่ใน Pool อาจจะหลุดไปเองได้ (เช่น Network กระตุก, DB Server รีสตาร์ท)
// ถ้าเราไม่ดักจับ Event นี้ไว้ Node.js จะเกิด Unhandled Exception แล้วทำให้เซิร์ฟเวอร์แครช (ดับไปเลย) ทันที!
masterPool.on('error', (err) => console.error('[FDB_Master pool error]', err.message))
qcPool.on('error',     (err) => console.error('[FDB_QC pool error]', err.message))

module.exports = { masterPool, qcPool, sql, connectAll, closeAll }