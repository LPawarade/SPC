// server/src/routes/offline.js
const express = require('express')
const router = express.Router()
const { z } = require('zod')
const jwt = require('jsonwebtoken')
const { masterPool, qcPool, sql } = require('../db')

const config = require('../../../config')
const JWT_SECRET = config.jwt.secret

// ─── SERVER SETUP & TIMEZONE ──────────────────────────────────────────────────
// WHY: mssql driver แปลง DateTime จาก DB โดยอิง local time ของเครื่อง Server
// ถ้ารันบน Docker ที่เป็น UTC เวลาที่ดึงออกมาจะเพี้ยน 7 ชั่วโมงทันที
// (ปัญหาเดียวกับ inline.js — ต้องทำทุกไฟล์ที่แตะ DateTime จาก DB)
if (!process.env.TZ) {
  process.env.TZ = config.timezone || 'Asia/Bangkok'
}

const TZ_OFFSET = '+07:00'

// ─── CONSTANTS ────────────────────────────────────────────────────────────────
const CACHE_TTL_MS = 5 * 60 * 1000
const DEFAULT_PAGE_SIZE = 100
const MAX_PAGE_SIZE = 500

// ─── ERROR HANDLING ───────────────────────────────────────────────────────────
function handleServerError(res, err, context) {
  console.error(`[offline] ${context}:`, err?.message || err, err?.stack || '')
  const message = process.env.NODE_ENV === 'production'
    ? 'An internal server error occurred. Please contact support.'
    : err?.message || String(err)
  return res.status(500).json({ success: false, message })
}

// ─── AUTH HELPERS ─────────────────────────────────────────────────────────────

// WHY: อ่าน token จาก cookie ก่อน แล้วค่อย fallback ไป Authorization header
//
// ปัญหาของโค้ดเดิม (offline.js):
//   const token = (req.headers.authorization ?? '').replace('Bearer ', '')
//   อ่านได้แค่ Authorization header เท่านั้น แต่ api.ts ส่ง token ผ่าน httpOnly cookie
//   ด้วย credentials: 'include' ซึ่งไม่ได้ส่ง Authorization header มาด้วย
//   ผลคือ token เป็น '' ทุก request → jwt.verify('') throw → role = null เสมอ
//   → requireAdmin ปฏิเสธทุก request แม้แต่ admin จริงๆ
//
// WHY: fallback ไป Authorization header ไว้เผื่อ:
//   - เรียกผ่าน Postman หรือ server-to-server ที่ไม่มี cookie
//   - script หรือ integration ที่ใช้ Bearer token โดยตรง
function decodeToken(req) {
  try {
    // WHY: ลำดับ priority: cookie ก่อน, header ทีหลัง
    // cookie มาจาก browser ที่ผ่าน CORS + credentials: 'include' → น่าเชื่อถือกว่า
    const cookieToken = req.cookies?.spc_token ?? ''
    const headerToken = (req.headers?.authorization ?? '').replace('Bearer ', '')
    const token = cookieToken || headerToken

    if (!token) return null
    if (!JWT_SECRET) {
      console.error('[AUTH ERROR] JWT_SECRET is not configured!')
      return null
    }

    const decoded = jwt.verify(token, JWT_SECRET)
    return {
      role: decoded.role ?? null,
      userId: decoded.userId ?? null,
    }
  } catch {
    return null
  }
}

// WHY: getRole / getUserId ยังมีไว้ให้ route handler ที่ต้องการค่าเดียว
// ถ้าต้องการทั้ง role + userId ในครั้งเดียวให้ใช้ decodeToken() แทน
// เพื่อลด jwt.verify() (cryptographic operation) จาก 2 ครั้งเป็น 1 ครั้ง
function getRole(req) { return decodeToken(req)?.role ?? null }
function getUserId(req) { return decodeToken(req)?.userId ?? null }

function requireAdmin(req, res, next) {
  const role = getRole(req)
  if (role !== 'admin' && role !== 'supervisor')
    return res.status(403).json({ success: false, message: 'Permission denied.' })
  next()
}

// ─── AUDIT LOGGING ────────────────────────────────────────────────────────────
// WHY: เรียก decodeToken() ครั้งเดียวแล้วดึงทั้ง userId และ role ออกมาพร้อมกัน
// โค้ดเดิมเรียก getUserId() + getRole() แยกกัน = jwt.verify() 2 ครั้งต่อ 1 log
// jwt.verify() ทำ cryptographic signature check ทุกครั้ง → เปลืองแม้ไฟล์นี้จะไม่ใช่ hotspot
// pattern เดียวกับที่ inline.js ใช้ → อ่านโค้ดข้ามไฟล์ได้ง่ายขึ้น
function logAudit(req, action, detail) {
  const decoded = decodeToken(req)
  const timestamp = new Date().toISOString()
  console.log(`[AUDIT] ${timestamp} | User: ${decoded?.userId} | Role: ${decoded?.role} | Action: ${action} | ${detail}`)
}

// ─── TIMEZONE HELPERS ─────────────────────────────────────────────────────────
// WHY: ไฟล์เดิมไม่มี serializeRow เลย → GET /data คืน r.DateTime ดิบๆ
// Node.js จะ serialize Date object เป็น ISO string ใน UTC โดยอัตโนมัติ
// ถ้า DB เก็บเวลาไทย (UTC+7) แล้ว Driver อ่านออกมาเป็น Date object
// JSON.stringify จะแปลงเป็น UTC → client เห็นเวลาเพี้ยนไป 7 ชั่วโมง
// ใช้ getUTC* เพื่อดึง bit ดิบออกมาแล้วติด +07:00 เอง → ถูกต้องเสมอ
function serializeRow(row) {
  const out = {}
  for (const [key, val] of Object.entries(row)) {
    if (val instanceof Date) {
      const YYYY = val.getUTCFullYear()
      const MM = String(val.getUTCMonth() + 1).padStart(2, '0')
      const DD = String(val.getUTCDate()).padStart(2, '0')
      const hh = String(val.getUTCHours()).padStart(2, '0')
      const mm = String(val.getUTCMinutes()).padStart(2, '0')
      const ss = String(val.getUTCSeconds()).padStart(2, '0')
      out[key] = `${YYYY}-${MM}-${DD}T${hh}:${mm}:${ss}${TZ_OFFSET}`
    } else {
      out[key] = val
    }
  }
  return out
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

// ─── CACHE ────────────────────────────────────────────────────────────────────
// key = 'sp_Spec_SPC_Offline_Oven' | 'Frige' | 'Weight'
const specCache = {
  _store: new Map(),
  get(key) {
    const entry = this._store.get(key)
    if (!entry) return null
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
    console.log('[CACHE] Offline cache cleared')
  },
  delete(key) {
    this._store.delete(key)
    console.log(`[CACHE] Offline cache key "${key}" deleted`)
  },
}

// ─── VALID PROCESS KEYWORDS ───────────────────────────────────────────────────
const VALID_PROCESSES = ['Oven', 'Frige', 'Weight']

async function getOfflineRecordsets(process) {
  const CACHE_KEY = `sp_Spec_SPC_Offline_${process}`
  const cached = specCache.get(CACHE_KEY)
  if (cached) return cached

  const result = await masterPool.request()
    .input('Process', sql.NVarChar(100), process)
    .execute('dbo.sp_Spec_SPC_Offline')

  const recordsets = result.recordsets
  specCache.set(CACHE_KEY, recordsets)
  return recordsets
}

// ─── VALIDATION SCHEMAS (Zod) ─────────────────────────────────────────────────

// WHY: hoist specUpdateSchema ออกมา define ระดับ module แทนที่จะสร้างใหม่ทุก request
// โค้ดเดิมวาง z.object({...}) ไว้ข้างใน router.put('/spec/:id', ...) handler
// ทำให้ Node.js allocate object ใหม่ทุกครั้งที่มี request เข้ามา
// Zod schema เป็น immutable ไม่มี state → ไม่มีเหตุผลต้องสร้างซ้ำเลย
const specUpdateSchema = z.object({
  MaxVal: z.number({ invalid_type_error: 'MaxVal must be a number' }).optional(),
  MinVal: z.number({ invalid_type_error: 'MinVal must be a number' }).optional(),
  UCL: z.number({ invalid_type_error: 'UCL must be a number' }).nullable().optional(),
  CL: z.number({ invalid_type_error: 'CL must be a number' }).nullable().optional(),
  LCL: z.number({ invalid_type_error: 'LCL must be a number' }).nullable().optional(),
  I_Max: z.number({ invalid_type_error: 'I_Max must be a number' }).optional(),
  I_Min: z.number({ invalid_type_error: 'I_Min must be a number' }).optional(),
  MR_Max: z.number({ invalid_type_error: 'MR_Max must be a number' }).optional(),
  MR_Min: z.number({ invalid_type_error: 'MR_Min must be a number' }).optional(),
  Unit: z.string().max(10).optional(),
  Frequency: z.string().max(50).optional(),
  Reason: z.string().min(1, 'Reason for change is required').max(2000),
  process: z.enum(['Oven', 'Frige', 'Weight'], {
    errorMap: () => ({ message: `process must be one of: ${VALID_PROCESSES.join(', ')}` }),
  }),
})

// ─── SECTION 1: FILTER DROPDOWNS ─────────────────────────────────────────────

// GET /api/offline/filters/types?process=Oven
router.get('/filters/types', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  if (!VALID_PROCESSES.includes(process))
    return res.status(400).json({ success: false, message: `process must be one of: ${VALID_PROCESSES.join(', ')}` })

  try {
    logAudit(req, 'GET_OFFLINE_FILTERS_TYPES', `process: ${process}`)
    const recordsets = await getOfflineRecordsets(process)
    const data = (recordsets[0] ?? []).map(r => ({
      TypeID: r.ID,
      Type: r.Type,
    }))
    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /offline/filters/types')
  }
})

// GET /api/offline/filters/models?process=Oven&typeId=5
router.get('/filters/models', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  const typeId = sanitizeNumber(req.query.typeId, 1, 99999)

  if (!VALID_PROCESSES.includes(process))
    return res.status(400).json({ success: false, message: `process must be one of: ${VALID_PROCESSES.join(', ')}` })

  try {
    logAudit(req, 'GET_OFFLINE_FILTERS_MODELS', `process: ${process}, typeId: ${typeId ?? 'all'}`)
    const recordsets = await getOfflineRecordsets(process)
    let rows = recordsets[1] ?? []
    if (typeId) rows = rows.filter(r => r.ModelTypeID === typeId)

    const seen = new Set()
    const data = rows
      .filter(r => seen.has(r.FullModelName) ? false : seen.add(r.FullModelName))
      .map(r => ({
        ModelCoreID: r.ModelCoreID,
        FullModelName: r.FullModelName,
      }))

    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /offline/filters/models')
  }
})

// GET /api/offline/filters/machines?process=Oven
router.get('/filters/machines', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  if (!VALID_PROCESSES.includes(process))
    return res.status(400).json({ success: false, message: `process must be one of: ${VALID_PROCESSES.join(', ')}` })

  try {
    logAudit(req, 'GET_OFFLINE_FILTERS_MACHINES', `process: ${process}`)
    const recordsets = await getOfflineRecordsets(process)
    const data = (recordsets[2] ?? []).map(r => ({
      SpecOfflineID: r.ID,
      ProcessName: r.ProcessName,
      Machine: r.Machine,
    }))
    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /offline/filters/machines')
  }
})

// ─── SECTION 2: SPEC ──────────────────────────────────────────────────────────

// GET /api/offline/spec?process=Oven&specId=4
router.get('/spec', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  const specId = sanitizeNumber(req.query.specId, 1, 99999)

  if (!VALID_PROCESSES.includes(process))
    return res.status(400).json({ success: false, message: `process must be one of: ${VALID_PROCESSES.join(', ')}` })
  if (!specId)
    return res.status(400).json({ success: false, message: 'specId required (must be a valid number)' })

  try {
    logAudit(req, 'GET_OFFLINE_SPEC', `process: ${process}, specId: ${specId}`)
    const recordsets = await getOfflineRecordsets(process)
    const raw = (recordsets[3] ?? []).find(r => r.ID === specId)
    if (!raw)
      return res.status(404).json({ success: false, message: 'Spec not found' })

    res.json({
      success: true,
      data: {
        SpecOfflineID: raw.ID,
        ProcessName: raw.ProcessName,
        MaxVal: raw.Max,
        UCL: raw.UCL,
        CL: raw.CL,
        LCL: raw.LCL,
        MinVal: raw.Min,
        I_Max: raw['I-Max'],
        I_Min: raw['I-Min'],
        MR_Max: raw['MR-Max'],
        MR_Min: raw['MR-Min'],
        Unit: raw.Unit,
        Frequency: raw.Frequency,
      },
    })
  } catch (err) {
    handleServerError(res, err, 'GET /offline/spec')
  }
})

// GET /api/offline/specs?process=Oven
router.get('/specs', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  if (!VALID_PROCESSES.includes(process))
    return res.status(400).json({ success: false, message: `process must be one of: ${VALID_PROCESSES.join(', ')}` })

  try {
    logAudit(req, 'GET_OFFLINE_SPECS', `process: ${process}`)
    const recordsets = await getOfflineRecordsets(process)
    const data = (recordsets[4] ?? []).map(r => ({
      SpecOfflineID: r.ID,
      Type: r.Type,
      ModelCoreName: r.ModelCoreName,
      ProcessName: r.ProcessName,
      Machine: r.Machine,
      MaxVal: r.Max,
      UCL: r.UCL,
      CL: r.CL,
      LCL: r.LCL,
      MinVal: r.Min,
      I_Max: r['I-Max'],
      I_Min: r['I-Min'],
      MR_Max: r['MR-Max'],
      MR_Min: r['MR-Min'],
      Unit: r.Unit,
      Frequency: r.Frequency,
    }))
    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /offline/specs')
  }
})

// ─── SECTION 2b: SPEC UPDATE ──────────────────────────────────────────────────

// PUT /api/offline/spec/:id
router.put('/spec/:id', requireAdmin, async (req, res) => {
  const specId = sanitizeNumber(req.params.id, 1, 99999)
  if (!specId)
    return res.status(400).json({ success: false, message: 'Invalid spec ID' })

  // WHY: ใช้ specUpdateSchema ที่ hoist ออกไปแล้ว ไม่สร้างใหม่ใน handler
  const parsed = specUpdateSchema.safeParse(req.body)
  if (!parsed.success) {
    const message = parsed.error.errors.map(e => e.message).join(', ')
    return res.status(400).json({ success: false, message })
  }

  const body = parsed.data
  const userId = getUserId(req)

  if (body.MaxVal !== undefined && body.MinVal !== undefined && body.MinVal >= body.MaxVal)
    return res.status(422).json({ success: false, message: 'MinVal must be less than MaxVal' })

  if (body.UCL != null && body.CL != null && body.LCL != null) {
    if (!(body.LCL < body.CL && body.CL < body.UCL))
      return res.status(422).json({ success: false, message: 'Control limits must be ordered: LCL < CL < UCL' })
  }

  try {
    logAudit(req, 'PUT_OFFLINE_SPEC_CONFIG', `specId: ${specId}, process: ${body.process}, reason: ${body.Reason}`)

    const result = await masterPool.request()
      .input('SpecOfflineID', sql.Int, specId)
      .input('NewMax', sql.Decimal(6, 3), body.MaxVal ?? null)
      .input('NewMin', sql.Decimal(6, 3), body.MinVal ?? null)
      .input('NewUCL', sql.Decimal(6, 3), body.UCL ?? null)
      .input('NewCL', sql.Decimal(6, 3), body.CL ?? null)
      .input('NewLCL', sql.Decimal(6, 3), body.LCL ?? null)
      .input('NewI_Max', sql.Decimal(6, 3), body.I_Max ?? null)
      .input('NewI_Min', sql.Decimal(6, 3), body.I_Min ?? null)
      .input('NewMR_Max', sql.Decimal(6, 3), body.MR_Max ?? null)
      .input('NewMR_Min', sql.Decimal(6, 3), body.MR_Min ?? null)
      .input('NewUnit', sql.NVarChar(10), body.Unit ?? null)
      .input('NewFrequency', sql.NVarChar(50), body.Frequency ?? null)
      .input('Reason', sql.NVarChar(sql.MAX), body.Reason ?? null)
      .input('UpdateDate', sql.DateTime2(0), new Date())
      .input('UpdateBy', sql.Int, userId)
      .execute('dbo.sp_Spec_SPC_Offline_Config_Update')

    // WHY: clear เฉพาะ cache ของ process ที่เพิ่งแก้ ไม่ clear ทั้งหมด
    // เช่น แก้ Oven ไม่ควรทำให้ cache ของ Frige และ Weight หาย
    // เพราะ cache แต่ละ process ถูก key แยกกัน: sp_Spec_SPC_Offline_Oven ฯลฯ
    specCache.delete(`sp_Spec_SPC_Offline_${body.process}`)

    // WHY: SP บาง process (Oven/Weight) ไม่ return recordset → ถือว่า success ถ้าไม่ throw
    const row = result.recordset?.[0] ?? null
    return res.json({ success: true, data: row })

  } catch (err) {
    if (err?.number === 50000 || err?.message?.includes('not found'))
      return res.status(404).json({ success: false, message: err.message })
    handleServerError(res, err, `PUT /offline/spec/${specId}`)
  }
})

// ─── SECTION 3: DATA ──────────────────────────────────────────────────────────

// GET /api/offline/data?process=Weight&specId=1&startDate=2026-03-01&endDate=2026-03-31&head=A
// GET /api/offline/data
router.get('/data', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  const specId = sanitizeNumber(req.query.specId, 1, 99999)
  const monthlyOrDaily = req.query.monthlyOrDaily
    ? sanitizeString(req.query.monthlyOrDaily, 50)
    : null
  // Daily / Oven mode
  const startDate = req.query.startDate
    ? sanitizeString(req.query.startDate, 10)
    : null
  const endDate = req.query.endDate
    ? sanitizeString(req.query.endDate, 10)
    : null
  // Monthly mode
  const month = req.query.month
    ? sanitizeNumber(req.query.month, 1, 12)
    : null
  const year = req.query.year
    ? sanitizeNumber(req.query.year, 2000, 2100)
    : null
  // Optional
  const shift = req.query.shift
    ? sanitizeString(req.query.shift, 10)
    : null
  const head = req.query.head
    ? sanitizeString(req.query.head, 50)
    : null

  // ─── VALIDATION ───────────────────────────────────────────────────────────

  const VALID_PROCESSES_DATA = ['Frige', 'Adh', 'Oil', 'Oven']

  if (!VALID_PROCESSES_DATA.includes(process))
    return res.status(400).json({
      success: false,
      message: `process must be one of: ${VALID_PROCESSES_DATA.join(', ')}`,
    })

  if (!specId)
    return res.status(400).json({ success: false, message: 'specId required' })

  // Frige → ต้องมี monthlyOrDaily
  if (process === 'Frige') {
    if (!monthlyOrDaily || !['Daily', 'Monthly'].includes(monthlyOrDaily))
      return res.status(400).json({
        success: false,
        message: 'monthlyOrDaily required for Frige: "Daily" or "Monthly"',
      })
    if (monthlyOrDaily === 'Daily' && (!startDate || !endDate))
      return res.status(400).json({
        success: false,
        message: 'startDate and endDate required for Frige Daily',
      })
    if (monthlyOrDaily === 'Monthly' && (!month || !year))
      return res.status(400).json({
        success: false,
        message: 'month and year required for Frige Monthly',
      })
  }

  // Weight (Adh / Oil) → ต้องมี month + year
  if (process === 'Adh' || process === 'Oil') {
    if (!month || !year)
      return res.status(400).json({
        success: false,
        message: 'month and year required for Weight process',
      })
  }

  // Oven → ต้องมี startDate + endDate
  if (process === 'Oven') {
    if (!startDate || !endDate)
      return res.status(400).json({
        success: false,
        message: 'startDate and endDate required for Oven',
      })
  }

  const page = sanitizeNumber(req.query.page, 1, 99999) || 1
  const limit = Math.min(
    sanitizeNumber(req.query.limit, 1, MAX_PAGE_SIZE) || DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
  )

  try {
    logAudit(
      req, 'GET_OFFLINE_DATA',
      `process: ${process}, specId: ${specId}, ` +
      `mode: ${monthlyOrDaily ?? 'n/a'}, ` +
      `date: ${startDate ?? month + '/' + year}~${endDate ?? ''}, ` +
      `shift: ${shift ?? 'all'}, head: ${head ?? 'all'}, ` +
      `page: ${page}, limit: ${limit}`,
    )

    const result = await qcPool.request()
      .input('StartDate', sql.DateTime, startDate ? new Date(startDate) : null)
      .input('EndDate', sql.DateTime, endDate ? new Date(endDate) : null)
      .input('SpecOfflineID', sql.Int, specId)
      .input('Process', sql.NVarChar(50), process)
      .input('MonthlyOrDaily', sql.NVarChar(50), monthlyOrDaily ?? null)
      .input('Month', sql.Int, month ?? null)
      .input('Year', sql.Int, year ?? null)
      .input('Shift', sql.NVarChar(10), shift ?? null)
      .input('Head', sql.NVarChar(50), head ?? null)
      .execute('dbo.sp_SPC_Offline_Data_F_Get')

    const total = result.recordset.length
    const offset = (page - 1) * limit
    const pageData = result.recordset
      .slice(offset, offset + limit)
      .map(r => {
        const s = serializeRow(r)
        // offline.js — ใน pageData map
        return {
          id: s.ID ?? s.id ?? null,
          dateTime: s.DateTime ?? s.dateTime ?? null,
          lotMOID: s.LotMOID ?? s.lotMOID ?? null,
          lotMO: s.LotMO ?? s.lotMO ?? null,
          shift: s.Shift ?? s.shift ?? null,
          specOfflineID: s.SpecOfflineID ?? s.specOfflineID ?? null,
          head: s.Head ?? s.head ?? null,
          x1: s.X1 ?? s.x1 ?? null,
          x2: s.X2 ?? s.x2 ?? null,
          x3: s.X3 ?? s.x3 ?? null,
          x4: s.X4 ?? s.x4 ?? null,
          x5: s.X5 ?? s.x5 ?? null,
          avg: s.Avg ?? s.avg ?? s.Value ?? s.value ?? null,  // ✅ เพิ่ม Value
        }
      })

    res.json({
      success: true,
      data: pageData,
      count: pageData.length,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    })
  } catch (err) {
    handleServerError(res, err, 'GET /offline/data')
  }
})

// ─── CACHE MANAGEMENT ─────────────────────────────────────────────────────────

router.post('/cache/clear', requireAdmin, (req, res) => {
  logAudit(req, 'CLEAR_OFFLINE_CACHE', 'Manual cache clear triggered')
  specCache.clear()
  res.json({ success: true, message: 'Offline cache cleared successfully' })
})

router.get('/cache/status', requireAdmin, (req, res) => {
  const status = {
    size: specCache._store.size,
    keys: Array.from(specCache._store.keys()),
    ttl: CACHE_TTL_MS,
  }
  res.json({ success: true, data: status })
})

module.exports = router