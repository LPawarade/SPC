// server/src/routes/offline.js
const express = require('express')
const router = express.Router()
const { z } = require('zod')
const jwt = require('jsonwebtoken')
const { masterPool, sql } = require('../db')

const config = require('../../../config')
const JWT_SECRET = config.jwt.secret

// ============================================================
//  ERROR HANDLING
// ============================================================
function handleServerError(res, err, context) {
  console.error(`[offline] ${context}:`, err?.message || err, err?.stack || '')
  const message = process.env.NODE_ENV === 'production'
    ? 'An internal server error occurred. Please contact support.'
    : err?.message || String(err)
  return res.status(500).json({ success: false, message })
}

// ============================================================
//  AUTH HELPERS
// ============================================================
function getRole(req) {
  try {
    const token = (req.headers.authorization ?? '').replace('Bearer ', '')
    if (!token) return null
    if (!JWT_SECRET) return null
    const decoded = jwt.verify(token, JWT_SECRET)
    return decoded.role ?? null
  } catch {
    return null
  }
}

function getUserId(req) {
  try {
    const token = (req.headers.authorization ?? '').replace('Bearer ', '')
    if (!token) return null
    if (!JWT_SECRET) return null
    const decoded = jwt.verify(token, JWT_SECRET)
    return decoded.userId ?? null
  } catch {
    return null
  }
}

function requireAdmin(req, res, next) {
  const role = getRole(req)
  if (role !== 'admin' && role !== 'supervisor')
    return res.status(403).json({ success: false, message: 'Permission denied.' })
  next()
}

// ============================================================
//  AUDIT LOGGING
// ============================================================
function logAudit(req, action, detail) {
  const userId = getUserId(req)
  const role = getRole(req)
  const timestamp = new Date().toISOString()
  console.log(`[AUDIT] ${timestamp} | User: ${userId} | Role: ${role} | Action: ${action} | ${detail}`)
}

// ============================================================
//  INPUT SANITIZATION
// ============================================================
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

// ============================================================
//  CACHE
//  key = 'sp_Spec_SPC_Offline_Oven' | 'Frige' | 'Weight'
// ============================================================
const CACHE_TTL_MS = 5 * 60 * 1000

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

// VALID PROCESS KEYWORDS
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


// ============================================================
//  SECTION 1 : FILTER DROPDOWNS
// ============================================================

// GET /api/offline/filters/types?process=Oven
// → recordsets[0] : ID, Type
router.get('/filters/types', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  if (!VALID_PROCESSES.includes(process))
    return res.status(400).json({ success: false, message: `process must be one of: ${VALID_PROCESSES.join(', ')}` })

  try {
    logAudit(req, 'GET_OFFLINE_FILTERS_TYPES', `process: ${process}`)
    const recordsets = await getOfflineRecordsets(process)
    const data = (recordsets[0] ?? []).map(r => ({
      TypeID: r.ID,
      Type:   r.Type,
    }))
    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /offline/filters/types')
  }
})

// GET /api/offline/filters/models?process=Oven&typeId=5
// → recordsets[1] : ModelTypeID, ModelCoreID, FullModelName
router.get('/filters/models', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  const typeId  = sanitizeNumber(req.query.typeId, 1, 99999)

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
        ModelCoreID:   r.ModelCoreID,
        FullModelName: r.FullModelName,
      }))

    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /offline/filters/models')
  }
})

// GET /api/offline/filters/machines?process=Oven
// → recordsets[2] : ID, ModelCoreID, ProcessName, Machine
router.get('/filters/machines', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  if (!VALID_PROCESSES.includes(process))
    return res.status(400).json({ success: false, message: `process must be one of: ${VALID_PROCESSES.join(', ')}` })

  try {
    logAudit(req, 'GET_OFFLINE_FILTERS_MACHINES', `process: ${process}`)
    const recordsets = await getOfflineRecordsets(process)
    const data = (recordsets[2] ?? []).map(r => ({
      SpecOfflineID: r.ID,
      ProcessName:   r.ProcessName,
      Machine:       r.Machine,
    }))
    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /offline/filters/machines')
  }
})


// ============================================================
//  SECTION 2 : SPEC
// ============================================================

// GET /api/offline/spec?process=Oven&specId=4
// → หา spec จาก recordsets[3] ที่ ID ตรงกับ specId
router.get('/spec', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  const specId  = sanitizeNumber(req.query.specId, 1, 99999)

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

    const data = {
      SpecOfflineID: raw.ID,
      ProcessName:   raw.ProcessName,
      MaxVal:        raw.Max,
      UCL:           raw.UCL,
      CL:            raw.CL,
      LCL:           raw.LCL,
      MinVal:        raw.Min,
      I_Max:         raw['I-Max'],
      I_Min:         raw['I-Min'],
      MR_Max:        raw['MR-Max'],
      MR_Min:        raw['MR-Min'],
      Unit:          raw.Unit,
      Frequency:     raw.Frequency,
    }

    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /offline/spec')
  }
})

// GET /api/offline/specs?process=Oven
// → return recordsets[4] (ALL: Type + ModelCoreName + Spec)
router.get('/specs', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  if (!VALID_PROCESSES.includes(process))
    return res.status(400).json({ success: false, message: `process must be one of: ${VALID_PROCESSES.join(', ')}` })

  try {
    logAudit(req, 'GET_OFFLINE_SPECS', `process: ${process}`)
    const recordsets = await getOfflineRecordsets(process)

    // recordsets[4] = ALL: Type, ModelCoreName, ProcessName, Machine, Max...
    const data = (recordsets[4] ?? []).map(r => ({
      Type:          r.Type,
      ModelCoreName: r.ModelCoreName,
      ProcessName:   r.ProcessName,
      Machine:       r.Machine,
      MaxVal:        r.Max,
      UCL:           r.UCL,
      CL:            r.CL,
      LCL:           r.LCL,
      MinVal:        r.Min,
      I_Max:         r['I-Max'],
      I_Min:         r['I-Min'],
      MR_Max:        r['MR-Max'],
      MR_Min:        r['MR-Min'],
      Unit:          r.Unit,
      Frequency:     r.Frequency,
    }))

    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /offline/specs')
  }
})

// PUT /api/offline/spec/:id
// → เรียก sp_Spec_SPC_Offline_Config_Update
router.put('/spec/:id', requireAdmin, async (req, res) => {
  const specId = sanitizeNumber(req.params.id, 1, 99999)
  if (!specId)
    return res.status(400).json({ success: false, message: 'Invalid spec ID' })

  const specUpdateSchema = z.object({
    MaxVal:    z.number({ invalid_type_error: 'MaxVal must be a number' }).optional(),
    MinVal:    z.number({ invalid_type_error: 'MinVal must be a number' }).optional(),
    UCL:       z.number({ invalid_type_error: 'UCL must be a number' }).optional(),
    CL:        z.number({ invalid_type_error: 'CL must be a number' }).optional(),
    LCL:       z.number({ invalid_type_error: 'LCL must be a number' }).optional(),
    I_Max:     z.number({ invalid_type_error: 'I_Max must be a number' }).optional(),
    I_Min:     z.number({ invalid_type_error: 'I_Min must be a number' }).optional(),
    MR_Max:    z.number({ invalid_type_error: 'MR_Max must be a number' }).optional(),
    MR_Min:    z.number({ invalid_type_error: 'MR_Min must be a number' }).optional(),
    Unit:      z.string().max(3).optional(),
    Frequency: z.string().max(50).optional(),
    Reason:    z.string().min(1, 'Reason for change is required').max(2000),
    process:   z.enum(['Oven', 'Frige', 'Weight'], { errorMap: () => ({ message: `process must be one of: ${VALID_PROCESSES.join(', ')}` }) }),
  })

  const parsed = specUpdateSchema.safeParse(req.body)
  if (!parsed.success) {
    const message = parsed.error.errors.map(e => e.message).join(', ')
    return res.status(400).json({ success: false, message })
  }

  const body   = parsed.data
  const userId = getUserId(req)

  // Business rule: ถ้าส่ง Max/Min มาด้วยต้องตรวจ
  if (body.MaxVal !== undefined && body.MinVal !== undefined && body.MinVal >= body.MaxVal)
    return res.status(422).json({ success: false, message: 'MinVal must be less than MaxVal' })

  if (body.UCL !== undefined && body.CL !== undefined && body.LCL !== undefined) {
    if (!(body.LCL < body.CL && body.CL < body.UCL))
      return res.status(422).json({ success: false, message: 'Control limits must be ordered: LCL < CL < UCL' })
  }

  try {
    logAudit(req, 'PUT_OFFLINE_SPEC_CONFIG', `specId: ${specId}, process: ${body.process}, reason: ${body.Reason}`)

    const result = await masterPool.request()
      .input('SpecInlineID',  sql.Int,            specId)
      .input('NewMax',        sql.Decimal(6, 3),  body.MaxVal  ?? null)
      .input('NewMin',        sql.Decimal(6, 3),  body.MinVal  ?? null)
      .input('NewUCL',        sql.Decimal(6, 3),  body.UCL     ?? null)
      .input('NewCL',         sql.Decimal(6, 3),  body.CL      ?? null)
      .input('NewLCL',        sql.Decimal(6, 3),  body.LCL     ?? null)
      .input('NewI_Max',      sql.Decimal(6, 3),  body.I_Max   ?? null)
      .input('NewI_Min',      sql.Decimal(6, 3),  body.I_Min   ?? null)
      .input('NewMR_Max',     sql.Decimal(6, 3),  body.MR_Max  ?? null)
      .input('NewMR_Min',     sql.Decimal(6, 3),  body.MR_Min  ?? null)
      .input('NewUnit',       sql.NVarChar(3),    body.Unit    ?? null)
      .input('NewFrequency',  sql.NVarChar(50),   body.Frequency ?? null)
      .input('Reason',        sql.NVarChar(sql.MAX), body.Reason ?? null)
      .input('UpdateDate',    sql.DateTime2(0),   new Date())
      .input('UpdateBy',      sql.Int,            userId)
      .execute('dbo.sp_Spec_SPC_Offline_Config_Update')

    // Clear cache ของ process นั้น
    specCache.delete(`sp_Spec_SPC_Offline_${body.process}`)

    const row = result.recordset?.[0]
    if (!row)
      return res.status(404).json({ success: false, message: 'Spec not found or update failed' })

    return res.json({ success: true, data: row })

  } catch (err) {
    if (err?.number === 50000 || err?.message?.includes('not found'))
      return res.status(404).json({ success: false, message: err.message })
    handleServerError(res, err, `PUT /offline/spec/${specId}`)
  }
})


// ============================================================
//  CACHE MANAGEMENT
// ============================================================
router.post('/cache/clear', requireAdmin, (req, res) => {
  logAudit(req, 'CLEAR_OFFLINE_CACHE', 'Manual cache clear triggered')
  specCache.clear()
  res.json({ success: true, message: 'Offline cache cleared successfully' })
})

router.get('/cache/status', requireAdmin, (req, res) => {
  const status = {
    size: specCache._store.size,
    keys: Array.from(specCache._store.keys()),
    ttl:  CACHE_TTL_MS,
  }
  res.json({ success: true, data: status })
})

module.exports = router