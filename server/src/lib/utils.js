// server/src/lib/utils.js
'use strict'

// ─── TIMEZONE ─────────────────────────────────────────────────────────────────
// WHY: set TZ ที่นี่ที่เดียว แทนที่จะ copy if (!process.env.TZ) { ... } ไว้ทุกไฟล์
// mssql driver แปลง DateTime จาก DB โดยอิง local time ของเครื่อง Server
// ถ้ารันบน Docker ที่เป็น UTC เวลาที่ดึงออกมาจะเพี้ยน 7 ชั่วโมงทันที
// import utils.js ครั้งแรกจะ set TZ ให้ทั้ง process — ไม่ต้องทำซ้ำในแต่ละ route
const config = require('../../../config')
if (!process.env.TZ) {
  process.env.TZ = config.timezone || 'Asia/Bangkok'
}

const TZ_OFFSET = '+07:00'

// ─── CONSTANTS ────────────────────────────────────────────────────────────────
const CACHE_TTL_MS = 5 * 60 * 1000
const DEFAULT_PAGE_SIZE = 100
const MAX_PAGE_SIZE = 500

// ─── ERROR HANDLING ───────────────────────────────────────────────────────────
// WHY: แยกออกมา shared เพราะ inline.js และ offline.js copy ฟังก์ชันนี้ไปไว้ทุกไฟล์
// ข้อแตกต่างเดียวคือ prefix log ([inline] vs [offline]) → รับเป็น parameter แทน
function handleServerError(res, err, context) {
  console.error(`[server] ${context}:`, err?.message || err, err?.stack || '')
  const message = err?.message || String(err)
  return res.status(500).json({ success: false, message })
}

// ─── AUDIT LOGGING ────────────────────────────────────────────────────────────
// WHY: import decodeToken จาก auth.js เพื่อใช้ req.auth ถ้ามีแล้ว
// ไม่ทำ jwt.verify() ซ้ำ ถ้า attachAuth middleware ทำงานก่อนแล้ว
const { decodeToken } = require('./session')

function logAudit(req, action, detail) {
  // WHY: decodeToken อ่านจาก req.auth ก่อน (ถ้า attachAuth ทำแล้ว) — ไม่ verify ซ้ำ
  const decoded = decodeToken(req)
  const timestamp = new Date().toISOString()
  console.log(
    `[AUDIT] ${timestamp} | User: ${decoded?.userId} | Role: ${decoded?.role} | Action: ${action} | ${detail}`
  )
}

// ─── TIMEZONE SERIALIZER ──────────────────────────────────────────────────────
// WHY: Node.js จะ serialize Date object เป็น ISO string ใน UTC โดยอัตโนมัติ
// ถ้า DB เก็บเวลาไทย (UTC+7) แล้ว mssql driver อ่านออกมาเป็น Date object
// JSON.stringify จะแปลงเป็น UTC → client เห็นเวลาเพี้ยนไป 7 ชั่วโมง
// ใช้ getUTC* เพื่อดึง bit ดิบออกมาแล้วติด +07:00 เอง → ถูกต้องเสมอ
function serializeRow(row) {
  const out = {}
  for (const [key, val] of Object.entries(row)) {
    if (val instanceof Date) {
      // WHY: ใช้ local time ของ server (ซึ่งเซ็ตเป็น Asia/Bangkok ไว้ที่บรรทัด 11)
      // แทนการใช้ getUTC* เพื่อป้องกันเวลาเพี้ยน 7 ชั่วโมงเมื่อส่งไป client
      const YYYY = val.getFullYear()
      const MM = String(val.getMonth() + 1).padStart(2, '0')
      const DD = String(val.getDate()).padStart(2, '0')
      const hh = String(val.getHours()).padStart(2, '0')
      const mm = String(val.getMinutes()).padStart(2, '0')
      const ss = String(val.getSeconds()).padStart(2, '0')
      out[key] = `${YYYY}-${MM}-${DD}T${hh}:${mm}:${ss}` // ส่งแบบ Naive ISO (ไม่มี timezone suffix)
    } else {
      out[key] = val
    }
  }
  return out
}

// ─── DATE VALIDATION ──────────────────────────────────────────────────────────
// WHY: มีแค่ใน inline.js เดิม offline.js ไม่มี → ส่ง startDate=hahahaha ผ่านได้
// รวมไว้ที่นี่เพื่อให้ทั้งสองไฟล์ใช้ตัวเดียวกัน
function isValidDate(dateString) {
  if (!dateString || typeof dateString !== 'string') return false
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) return false
  const date = new Date(dateString)
  return !isNaN(date.getTime())
}

// ─── INPUT SANITIZATION ───────────────────────────────────────────────────────
function sanitizeString(str, maxLength = 100) {
  if (!str || typeof str !== 'string') return ''
  return str.trim().substring(0, maxLength)
}

function sanitizeNumber(num, min = null, max = null) {
  const parsed = parseInt(num, 10)
  if (isNaN(parsed)) return null
  if (min !== null && parsed < min) return null
  if (max !== null && parsed > max) return null
  return parsed
}

// ─── DEDUPLICATION ────────────────────────────────────────────────────────────
// WHY: มีแค่ใน inline.js เดิม offline.js ใช้ inline Set ซ้ำๆ ในแต่ละ handler
// รวมไว้ที่นี่ให้ทั้งสองไฟล์ใช้ pattern เดียวกัน
function deduplicateByKey(rows, keyField, outputMapper) {
  if (!Array.isArray(rows)) return []
  const seen = new Set()
  return rows
    .filter(r => r && r[keyField] !== undefined)
    .filter(r => seen.has(r[keyField]) ? false : seen.add(r[keyField]))
    .map(outputMapper)
}

// ─── IN-MEMORY CACHE FACTORY ──────────────────────────────────────────────────
// WHY: inline.js และ offline.js ต่างมี specCache object เหมือนกันทุกอย่าง
// ยกเว้น log prefix — ใช้ factory function สร้างแทนเพื่อไม่ duplicate logic
// แต่ยังคง cache แยกกันระหว่าง inline และ offline (ข้อมูลคนละชุด)

function createCache(label = 'cache') {
  return {
    _store: new Map(),
    get(key) {
      const entry = this._store.get(key)
      if (!entry) return null
      // WHY: lazy expiry — ลบ entry เมื่ออ่านแล้วหมดอายุ แทนการ sweep ทั้ง map
      // ประหยัด CPU เพราะไม่ต้องวิ่ง loop ทุก interval
      if (Date.now() > entry.expiresAt) {
        this._store.delete(key)
        return null
      }
      return entry.data
    },
    set(key, data) {
      this._store.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS })
    },
    clear() {
      this._store.clear()
      console.log(`[CACHE] ${label} cleared`)
    },
    delete(key) {
      this._store.delete(key)
      console.log(`[CACHE] ${label} key "${key}" deleted`)
    },
  }
}

module.exports = {
  CACHE_TTL_MS,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  handleServerError,
  logAudit,
  serializeRow,
  isValidDate,
  sanitizeString,
  sanitizeNumber,
  deduplicateByKey,
  createCache,
}