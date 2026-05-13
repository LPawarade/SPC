// server/src/db.js
const sql = require('mssql')

// ============================================================
// ENVIRONMENT VARIABLES VALIDATION
// ============================================================
// WHY: หลักการ Fail-Fast — ถ้าลืมใส่ค่า config แล้วปล่อยให้ server รันขึ้นไปได้
// มันจะไปพังตอนที่ user เข้ามาใช้งาน ซึ่งตามหาสาเหตุยากมาก
// การเช็คตรงนี้ทำให้ server crash ทันทีตอน startup พร้อมบอกชัดเจนว่าขาดค่าอะไร
const config = require('../../config')
const dbConfig = config.db

const required = ['server', 'user', 'password']
for (const key of required) {
  if (!dbConfig[key]) {
    throw new Error(`Missing required config variable: db.${key} — check your config.json file`)
  }
}

// ============================================================
// DATABASE NAMES FROM CONFIG
// ============================================================
const DB_MASTER_NAME = dbConfig.masterName || 'FDB_Master'
const DB_QC_NAME = dbConfig.qcName || 'FDB_QC'

// ============================================================
// POOL CONFIGURATION FROM CONFIG
// ============================================================
const POOL_CONFIG = {
  max: parseInt(dbConfig.pool?.max || '10'),
  // ⚠️ TUNING NOTE: สำหรับ In-line SPC ที่ sensor ยิงข้อมูลรัวๆ
  // max: 10 อาจไม่พอและเกิด connection queueing จน latency พุ่งตอน peak load
  // แนะนำให้ปรับเป็น 50-100 ใน config.json ตามความเหมาะสมของ RAM ฝั่ง DB Server
  min: parseInt(dbConfig.pool?.min || '0'),
  idleTimeoutMillis: parseInt(dbConfig.pool?.idleTimeoutMillis || '30000'),
  acquireTimeoutMillis: parseInt(dbConfig.pool?.acquireTimeoutMillis || '15000'),
}

const REQUEST_TIMEOUT = parseInt(dbConfig.requestTimeout || '15000')

// ============================================================
// BASE CONFIGURATION
// ============================================================
const BASE_CONFIG = {
  user: dbConfig.user,
  password: dbConfig.password,
  server: dbConfig.server,
  port: parseInt(dbConfig.port ?? '1433'),
  database: '', // จะเติมตอนสร้าง Pool
  options: {
    encrypt: dbConfig.encrypt === true,
    trustServerCertificate: dbConfig.trustCert === true,
    enableArithAbort: true,
    useUTC: false, // ⚠️ CRITICAL: ป้องกัน SQL Driver บวกลบเวลา 7 ชั่วโมงเอง (Thai Time <-> UTC)
  },
  pool: POOL_CONFIG,
  requestTimeout: REQUEST_TIMEOUT,
}

// ============================================================
// CONNECTION POOLS (สร้างแบบ Lazy)
// ============================================================
// WHY: กำหนด Pool ไว้ก่อนแล้วค่อย connect() แยกต่างหาก เพื่อให้
// 1. ควบคุมการ connect ได้ดีขึ้น (retry logic, error handling)
// 2. ป้องกันการ connect ซ้ำถ้า module ถูก require หลายที่
// 3. ง่ายต่อการ test (mock pool ได้)
const masterPool = new sql.ConnectionPool({ ...BASE_CONFIG, database: DB_MASTER_NAME })
const qcPool = new sql.ConnectionPool({ ...BASE_CONFIG, database: DB_QC_NAME })

// WHY: ใช้ object เดียวแทนตัวแปร primitive แยก 2 ตัว
// เพราะ CommonJS export primitive by value — ตอน require() จะได้ snapshot ณ เวลานั้น
// ถ้า export `isConnected` โดยตรง ไฟล์อื่นจะเห็น false ตลอดกาลแม้ค่าจะเปลี่ยนแล้ว
// การ export object ทำให้ผู้รับได้ reference เดียวกัน อ่านค่าล่าสุดได้เสมอ
const connectionState = {
  isConnected: false,
  isConnecting: false,
}

// ============================================================
// SANITIZE ERROR FOR LOGGING
// ============================================================
// WHY: ป้องกัน sensitive data (password, server, user) หลุดออก log
// ถ้า log ถูก access โดยไม่ได้รับอนุญาต หรือถูก ship ไปยัง log aggregator
// ข้อมูล credential จะไม่รั่วไหลออกไป
function sanitizeError(err) {
  if (!err || !err.message) return 'Unknown error'

  return err.message
    .replace(/password=[^;&\s]+/gi, 'password=***')
    .replace(/Password=[^;&\s]+/gi, 'Password=***')
    .replace(/server=[^;&\s]+/gi, 'server=***')
    .replace(/Server=[^;&\s]+/gi, 'Server=***')
    .replace(/user=[^;&\s]+/gi, 'user=***')
    .replace(/User=[^;&\s]+/gi, 'User=***')
}

// ============================================================
// CONNECTION RETRY LOGIC
// ============================================================
// WHY: Network อาจมีปัญหาชั่วคราว หรือ DB Server อาจกำลัง restart อยู่
// การ retry แบบ exponential หรือ fixed delay ให้โอกาสระบบฟื้นตัวเองได้
// ก่อนที่จะ throw ออกไปให้ caller จัดการ
async function connectWithRetry(pool, name, maxRetries = 3, delayMs = 5000) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await pool.connect()
      console.log(`✅ Connected to ${name} (attempt ${attempt}/${maxRetries})`)
      return true
    } catch (err) {
      const sanitizedMsg = sanitizeError(err)

      if (attempt === maxRetries) {
        console.error(`❌ Failed to connect to ${name} after ${maxRetries} attempts: ${sanitizedMsg}`)
        throw err
      }

      console.warn(`⚠️ ${name} connection failed (attempt ${attempt}/${maxRetries}). Retrying in ${delayMs / 1000}s...`)
      await new Promise(resolve => setTimeout(resolve, delayMs))
    }
  }
}

// ============================================================
// HEALTH CHECK FUNCTION
// ============================================================
// WHY: ตรวจสอบว่า connection ยัง alive อยู่หรือไม่
// ใช้สำหรับ Kubernetes/Docker health probe และ /api/health endpoint
// ทำให้ detect connection drop ได้ก่อนที่ user จะเจอ error จริง
async function checkDatabaseHealth() {
  const health = {
    master: { status: 'unknown', latency: null },
    qc: { status: 'unknown', latency: null },
    overall: 'unknown',
  }

  try {
    const masterStart = Date.now()
    await masterPool.request().query('SELECT 1 AS ping')
    health.master.latency = Date.now() - masterStart
    health.master.status = 'ok'
  } catch (err) {
    health.master.status = 'error'
    health.master.error = sanitizeError(err)
  }

  try {
    const qcStart = Date.now()
    await qcPool.request().query('SELECT 1 AS ping')
    health.qc.latency = Date.now() - qcStart
    health.qc.status = 'ok'
  } catch (err) {
    health.qc.status = 'error'
    health.qc.error = sanitizeError(err)
  }

  health.overall =
    health.master.status === 'ok' && health.qc.status === 'ok' ? 'ok' : 'degraded'

  return health
}

// ============================================================
// POOL METRICS FUNCTION
// ============================================================
// WHY: ใช้ monitor connection usage เพื่อ detect connection leak
// และ tune pool size ให้เหมาะสมกับ load จริงบน production
function getPoolMetrics() {
  const getPoolStats = (pool) => {
    if (!pool.pool) return { size: 0, available: 0, borrowed: 0, pending: 0 }
    return {
      size: pool.pool.size || 0,
      available: pool.pool.available?.length || 0,
      borrowed: pool.pool.borrowed?.length || 0,
      pending: pool.pool.pending?.length || 0,
    }
  }

  return {
    master: getPoolStats(masterPool),
    qc: getPoolStats(qcPool),
    ...connectionState,
  }
}

// ============================================================
// CONNECT & DISCONNECT FUNCTIONS
// ============================================================

async function connectAll() {
  if (connectionState.isConnected || connectionState.isConnecting) {
    console.log('[DB] Connection already in progress or established')
    return
  }

  connectionState.isConnecting = true

  try {
    await Promise.all([
      connectWithRetry(masterPool, DB_MASTER_NAME),
      connectWithRetry(qcPool, DB_QC_NAME),
    ])

    connectionState.isConnected = true
    console.log('✅ All database connections established successfully')
  } catch (err) {
    connectionState.isConnected = false
    console.error('❌ Failed to establish database connections:', sanitizeError(err))
    throw err
  } finally {
    connectionState.isConnecting = false
  }
}

async function closeAll() {
  try {
    await Promise.all([masterPool.close(), qcPool.close()])
    connectionState.isConnected = false
    console.log('🛑 Closed all database connections')
  } catch (err) {
    console.error('Error closing database connections:', sanitizeError(err))
  }
}

// ============================================================
// RECONNECT FUNCTION
// ============================================================
// WHY: ใช้เมื่อต้องการ reconnect แบบ manual (เช่น admin trigger)
// ไม่ได้ถูกเรียกอัตโนมัติจาก pool error อีกต่อไป (ดูหมายเหตุใน Pool Event Handlers)
async function reconnectAll() {
  console.log('[DB] Attempting to reconnect...')
  try {
    await closeAll()
    await connectAll()
    console.log('[DB] Reconnection successful')
    return true
  } catch (err) {
    console.error('[DB] Reconnection failed:', sanitizeError(err))
    return false
  }
}

// ============================================================
// POOL EVENT HANDLERS
// ============================================================
// WHY: ต้องดักจับ event 'error' เพื่อป้องกัน Node.js crash
// ถ้าไม่ดักจับ pool error จะกลายเป็น Unhandled Exception และ server จะตายทันที
//
// WHY ไม่เรียก reconnectAll() ใน handler นี้:
// library `mssql` จัดการ connection ที่หลุดใน pool ให้เองอยู่แล้ว —
// มันจะเตะ connection นั้นทิ้งและสร้างอันใหม่โดยอัตโนมัติ
// ถ้าเราไปเรียก reconnectAll() (ซึ่งเรียก closeAll()) ด้วย
// มันคือการ "ปิดโรงงานทั้งหมดและไล่คนงานออกทุกคน" เพราะคนงานคนเดียวล้ม
// in-flight queries และ data ที่กำลัง insert อยู่จะระเบิดทั้งหมดทันที
// นอกจากนี้ถ้าทั้ง masterPool และ qcPool error พร้อมกัน จะมี 2 reconnectAll()
// รันซ้อนกัน เกิด race condition บน connectionState flag ได้
masterPool.on('error', (err) => {
  console.error('[FDB_Master pool error]', sanitizeError(err))
})

qcPool.on('error', (err) => {
  console.error('[FDB_QC pool error]', sanitizeError(err))
})

masterPool.on('connect', () => console.log('[FDB_Master] New connection established'))
masterPool.on('close', () => console.log('[FDB_Master] Connection closed'))
qcPool.on('connect', () => console.log('[FDB_QC] New connection established'))
qcPool.on('close', () => console.log('[FDB_QC] Connection closed'))

// ============================================================
// TRANSACTION HELPER
// ============================================================
// WHY: ใช้เมื่อต้องทำหลาย operations ให้เป็น atomic
// (สำเร็จพร้อมกันหรือล้มเหลวพร้อมกัน) ลด boilerplate และป้องกัน data inconsistency
async function withTransaction(pool, callback) {
  const transaction = new sql.Transaction(pool)

  // WHY: ใช้ flag แทนการเดา state จาก transaction object
  // เพราะ mssql ไม่ expose สถานะ "has begun" โดยตรง
  // ถ้า begin() throw เราต้องรู้ว่า transaction ยังไม่เริ่ม เพื่อข้าม rollback ไป
  let hasBegun = false

  try {
    await transaction.begin()
    hasBegun = true

    const request = new sql.Request(transaction)
    const result = await callback(request)

    await transaction.commit()
    return result
  } catch (err) {
    // WHY: เช็ค hasBegun ก่อน rollback เสมอ
    // ถ้า begin() เองที่ throw (เช่น DB หลุดตั้งแต่แรก) transaction ยังไม่เริ่ม
    // การเรียก rollback() ในสถานะนั้นจะ throw "Transaction has not been started"
    // ทับ error ดั้งเดิม ทำให้หาสาเหตุที่แท้จริงไม่เจอ
    if (hasBegun) {
      try {
        await transaction.rollback()
      } catch (rollbackErr) {
        // WHY: ดัก rollback error แยกออกมา แล้ว log ทั้งคู่
        // ถ้า rollback throw (เช่น connection ขาดระหว่าง transaction)
        // เราต้อง throw original error ออกไป ไม่ใช่ rollback error
        // เพราะ caller ต้องการรู้ว่าเกิดอะไรขึ้น ไม่ใช่ว่า rollback พัง
        console.error('[Transaction] Rollback failed:', sanitizeError(rollbackErr))
      }
    }

    console.error('[Transaction] Rolled back:', sanitizeError(err))
    throw err // โยน original error ออกไปเสมอ
  }
}

// ============================================================
// EXPORTS
// ============================================================
module.exports = {
  masterPool,
  qcPool,
  sql,
  connectAll,
  closeAll,
  reconnectAll,
  checkDatabaseHealth,
  getPoolMetrics,
  withTransaction,
  sanitizeError,
  // WHY: export connectionState เป็น object ไม่ใช่ primitive แยกตัว
  // เพราะ CommonJS copy ค่า primitive ตอน require() — ผู้รับจะเห็น false ตลอดกาล
  // การ export object ทำให้ผู้รับได้ reference เดิม อ่านค่า .isConnected ล่าสุดได้เสมอ
  connectionState,
}