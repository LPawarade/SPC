// server/src/db.js
const sql = require('mssql')

// ── Validate required env vars ─────────────────────────────────────────────
// ถ้า DB_SERVER ไม่ถูก set จะ crash ทันทีพร้อม error ที่อ่านได้
// แทนที่จะ crash ด้วย "config.server must be string" ที่งงกว่า
const required = ['DB_SERVER', 'DB_USER', 'DB_PASSWORD']
for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing required env variable: ${key} — check your server/.env file`)
  }
}

const BASE_CONFIG = {
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  server:   process.env.DB_SERVER,
  port:     parseInt(process.env.DB_PORT ?? '1433'),
  options: {
    // อ่านจาก .env — รองรับทั้ง 'true'/'false' string และ boolean
    encrypt:                process.env.DB_ENCRYPT     === 'true',
    trustServerCertificate: process.env.DB_TRUST_CERT  === 'true',
  },
  pool: {
    max:             10,
    min:              0,
    idleTimeoutMillis: 30000,
  },
  requestTimeout: 15000,
}

const masterPool = new sql.ConnectionPool({ ...BASE_CONFIG, database: 'FDB_Master' })
const qcPool     = new sql.ConnectionPool({ ...BASE_CONFIG, database: 'FDB_QC'     })

async function connectAll() {
  await Promise.all([
    masterPool.connect(),
    qcPool.connect(),
  ])
  console.log('✅ Connected to FDB_Master')
  console.log('✅ Connected to FDB_QC')
}

masterPool.on('error', (err) => console.error('[FDB_Master pool error]', err))
qcPool.on('error',     (err) => console.error('[FDB_QC pool error]', err))

module.exports = { masterPool, qcPool, sql, connectAll }