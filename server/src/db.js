// server/src/db.js
const sql = require('mssql')

// ============================================================
// ENVIRONMENT VARIABLES VALIDATION
// ============================================================
// ทำไมต้อง Validate และ Throw Error ตั้งแต่ตรงนี้?
// เหตุผล: หลักการ "Fail-Fast" ครับ ถ้าลืมใส่รหัสผ่าน DB แล้วปล่อยให้เซิร์ฟเวอร์รันขึ้นไปได้
// มันจะไปพังตอนที่มี User เข้ามาใช้งาน ซึ่งตามหาสาเหตุยากมาก
// การเช็คตรงนี้ ทำให้เซิร์ฟเวอร์แครชทันทีตอนสตาร์ท พร้อมบอกชัดเจนว่าลืมใส่ค่าอะไรใน .env
const required = ['DB_SERVER', 'DB_USER', 'DB_PASSWORD']
for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing required env variable: ${key} — check your server/.env file`)
  }
}

// ============================================================
// ✅ NEW: DATABASE NAMES FROM ENV (ไม่ Hardcode)
// ============================================================
// ทำไมต้องอ่านจาก Env?
// เหตุผล:
// 1. รองรับ Multiple Environments (Dev, UAT, Prod) ที่ชื่อ DB อาจต่างกัน
// 2. ไม่ต้องแก้โค้ดเมื่อเปลี่ยนชื่อ Database
// 3. Security — ไม่ expose ชื่อ DB จริงใน source code
const DB_MASTER_NAME = process.env.DB_MASTER_NAME || 'FDB_Master'
const DB_QC_NAME = process.env.DB_QC_NAME || 'FDB_QC'

// ============================================================
// ✅ NEW: POOL CONFIGURATION FROM ENV
// ============================================================
// ทำไมต้องให้ปรับ Pool Size ผ่าน Env?
// เหตุผล:
// 1. แต่ละ Environment มี Load ต่างกัน (Dev น้อย, Prod มาก)
// 2. ไม่ต้อง redeploy เมื่อต้องการปรับ tuning
// 3. สามารถปรับตามทรัพยากร Server ได้ง่าย
const POOL_CONFIG = {
  max: parseInt(process.env.DB_POOL_MAX || '10'),           // Default 10 connections
  min: parseInt(process.env.DB_POOL_MIN || '0'),
  idleTimeoutMillis: parseInt(process.env.DB_POOL_IDLE_TIMEOUT || '30000'),
  acquireTimeoutMillis: parseInt(process.env.DB_POOL_ACQUIRE_TIMEOUT || '15000'),
}

const REQUEST_TIMEOUT = parseInt(process.env.DB_REQUEST_TIMEOUT || '15000')

// ============================================================
// BASE CONFIGURATION
// ============================================================
const BASE_CONFIG = {
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  server: process.env.DB_SERVER,
  port: parseInt(process.env.DB_PORT ?? '1433'),
  database: '',  // จะเติมตอนสร้าง Pool
  options: {
    encrypt: process.env.DB_ENCRYPT === 'true',
    trustServerCertificate: process.env.DB_TRUST_CERT === 'true',
    enableArithAbort: true,  // ✅ NEW: ป้องกัน warning จาก SQL Server
  },
  pool: POOL_CONFIG,
  requestTimeout: REQUEST_TIMEOUT,
}

// ============================================================
// ✅ NEW: CONNECTION POOLS (สร้างแบบ Lazy)
// ============================================================
// ทำไมไม่ connect ทันที?
// เหตุผล:
// 1. ให้ control การ connect ได้ดีขึ้น (retry logic)
// 2. ป้องกันการ connect ซ้ำถ้า module ถูก require หลายที่
// 3. ง่ายต่อการ test (mock pool ได้)
const masterPool = new sql.ConnectionPool({ ...BASE_CONFIG, database: DB_MASTER_NAME })
const qcPool = new sql.ConnectionPool({ ...BASE_CONFIG, database: DB_QC_NAME })

// Track connection state
let isConnected = false
let isConnecting = false

// ============================================================
// ✅ NEW: SANITIZE ERROR FOR LOGGING
// ============================================================
// ทำไมต้อง sanitize error message?
// เหตุผล:
// 1. ป้องกัน sensitive data หลุดออก log (password, connection string)
// 2. Compliance กับ security policy
// 3. ลดความเสี่ยงถ้า log ถูก access โดยไม่ได้รับอนุญาต
function sanitizeError(err) {
  if (!err || !err.message) return 'Unknown error'
  
  let message = err.message
  
  // ซ่อน sensitive patterns
  message = message.replace(/password=[^;&\s]+/gi, 'password=***')
  message = message.replace(/Password=[^;&\s]+/gi, 'Password=***')
  message = message.replace(/server=[^;&\s]+/gi, 'server=***')
  message = message.replace(/Server=[^;&\s]+/gi, 'Server=***')
  message = message.replace(/user=[^;&\s]+/gi, 'user=***')
  message = message.replace(/User=[^;&\s]+/gi, 'User=***')
  
  return message
}

// ============================================================
// ✅ NEW: CONNECTION RETRY LOGIC
// ============================================================
// ทำไมต้องมี Retry Logic?
// เหตุผล:
// 1. Network อาจมีปัญหาชั่วคราว (transient failure)
// 2. DB Server อาจกำลัง restart อยู่
// 3. ป้องกัน server crash จากปัญหาชั่วคราวที่แก้ไขเองได้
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
        throw err  // โยน error ออกไปให้ handler จัดการ
      }
      
      console.warn(`⚠️ ${name} connection failed (attempt ${attempt}/${maxRetries}). Retrying in ${delayMs / 1000}s...`)
      await new Promise(resolve => setTimeout(resolve, delayMs))
    }
  }
}

// ============================================================
// ✅ NEW: HEALTH CHECK FUNCTION
// ============================================================
// ทำไมต้องมี Health Check?
// เหตุผล:
// 1. ตรวจสอบว่า connection ยัง alive อยู่หรือไม่
// 2. ใช้สำหรับ Kubernetes/Docker health probe
// 3. Detect connection drop ก่อนที่ user จะเจอ error
async function checkDatabaseHealth() {
  const health = {
    master: { status: 'unknown', latency: null },
    qc: { status: 'unknown', latency: null },
    overall: 'unknown',
  }
  
  try {
    // Check Master DB
    const masterStart = Date.now()
    await masterPool.request().query('SELECT 1 AS ping')
    health.master.latency = Date.now() - masterStart
    health.master.status = 'ok'
  } catch (err) {
    health.master.status = 'error'
    health.master.error = sanitizeError(err)
  }
  
  try {
    // Check QC DB
    const qcStart = Date.now()
    await qcPool.request().query('SELECT 1 AS ping')
    health.qc.latency = Date.now() - qcStart
    health.qc.status = 'ok'
  } catch (err) {
    health.qc.status = 'error'
    health.qc.error = sanitizeError(err)
  }
  
  // Determine overall status
  if (health.master.status === 'ok' && health.qc.status === 'ok') {
    health.overall = 'ok'
  } else if (health.master.status === 'error' || health.qc.status === 'error') {
    health.overall = 'degraded'
  }
  
  return health
}

// ============================================================
// ✅ NEW: POOL METRICS FUNCTION
// ============================================================
// ทำไมต้องมี Pool Metrics?
// เหตุผล:
// 1. Monitor connection usage (ป้องกัน connection leak)
// 2. Tuning pool size ให้เหมาะสมกับ load
// 3. Debug performance issues
function getPoolMetrics() {
  const getPoolStats = (pool) => {
    if (!pool.pool) {
      return {
        size: 0,
        available: 0,
        borrowed: 0,
        pending: 0,
      }
    }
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
    isConnected,
    isConnecting,
  }
}

// ============================================================
// CONNECT & DISCONNECT FUNCTIONS
// ============================================================

async function connectAll() {
  // ป้องกันการ connect ซ้ำ
  if (isConnected || isConnecting) {
    console.log('[DB] Connection already in progress or established')
    return
  }
  
  isConnecting = true
  
  try {
    // ✅ ใช้ retry logic สำหรับทั้ง 2 pools
    await Promise.all([
      connectWithRetry(masterPool, DB_MASTER_NAME),
      connectWithRetry(qcPool, DB_QC_NAME),
    ])
    
    isConnected = true
    console.log('✅ All database connections established successfully')
  } catch (err) {
    isConnected = false
    const sanitizedMsg = sanitizeError(err)
    console.error('❌ Failed to establish database connections:', sanitizedMsg)
    throw err  // โยน error ให้ index.js จัดการ
  } finally {
    isConnecting = false
  }
}

async function closeAll() {
  try {
    await Promise.all([
      masterPool.close(),
      qcPool.close()
    ])
    isConnected = false
    console.log('🛑 Closed all database connections')
  } catch (err) {
    console.error('Error closing database connections:', sanitizeError(err))
  }
}

// ============================================================
// ✅ NEW: RECONNECT FUNCTION
// ============================================================
// ทำไมต้องมี Reconnect?
// เหตุผล:
// 1. ใช้เมื่อ connection หลุดระหว่าง runtime
// 2. ไม่ต้อง restart server เพื่อ reconnect
// 3. เพิ่ม resilience ให้ระบบ
async function reconnectAll() {
  console.log('[DB] Attempting to reconnect...')
  
  try {
    // ปิด connection เก่าก่อน
    await closeAll()
    
    // เชื่อมต่อใหม่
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
// ทำไมต้องดักจับ Event 'error' ที่ Pool?
// เหตุผล: Connection ที่อยู่ใน Pool อาจจะหลุดไปเองได้ (เช่น Network กระตุก, DB Server รีสตาร์ท)
// ถ้าเราไม่ดักจับ Event นี้ไว้ Node.js จะเกิด Unhandled Exception แล้วทำให้เซิร์ฟเวอร์แครช (ดับไปเลย) ทันที!

// ✅ NEW: เพิ่ม event logging สำหรับ monitoring
masterPool.on('error', (err) => {
  console.error('[FDB_Master pool error]', sanitizeError(err))
  // ✅ NEW: พยายาม reconnect อัตโนมัติเมื่อเกิด error
  if (isConnected) {
    console.warn('[FDB_Master] Connection lost, attempting auto-reconnect...')
    reconnectAll().catch(console.error)
  }
})

qcPool.on('error', (err) => {
  console.error('[FDB_QC pool error]', sanitizeError(err))
  if (isConnected) {
    console.warn('[FDB_QC] Connection lost, attempting auto-reconnect...')
    reconnectAll().catch(console.error)
  }
})

// ✅ NEW: Event logging สำหรับ debug
masterPool.on('connect', () => console.log('[FDB_Master] New connection established'))
masterPool.on('close', () => console.log('[FDB_Master] Connection closed'))
qcPool.on('connect', () => console.log('[FDB_QC] New connection established'))
qcPool.on('close', () => console.log('[FDB_QC] Connection closed'))

// ============================================================
// ✅ NEW: TRANSACTION HELPER
// ============================================================
// ทำไมต้องมี Transaction Helper?
// เหตุผล:
// 1. ใช้เมื่อต้องทำหลาย operations ให้เป็น atomic (สำเร็จพร้อมกันหรือล้มเหลวพร้อมกัน)
// 2. ป้องกัน data inconsistency
// 3. ลด boilerplate code เมื่อใช้ transaction
async function withTransaction(pool, callback) {
  const transaction = new sql.Transaction(pool)
  
  try {
    await transaction.begin()
    const request = new sql.Request(transaction)
    
    const result = await callback(request)
    
    await transaction.commit()
    return result
  } catch (err) {
    await transaction.rollback()
    console.error('[Transaction] Rolled back:', sanitizeError(err))
    throw err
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
  reconnectAll,           // ✅ NEW
  checkDatabaseHealth,    // ✅ NEW
  getPoolMetrics,         // ✅ NEW
  withTransaction,        // ✅ NEW
  sanitizeError,          // ✅ NEW
  isConnected,            // ✅ NEW: export state
  isConnecting,           // ✅ NEW: export state
}