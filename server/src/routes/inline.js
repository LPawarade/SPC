// server/src/routes/inline.js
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
if (!process.env.TZ) {
  process.env.TZ = config.timezone || 'Asia/Bangkok'
}

const TZ_OFFSET = '+07:00'

// ─── CONSTANTS ────────────────────────────────────────────────────────────────
const CACHE_TTL_MS      = 5 * 60 * 1000
const DEFAULT_PAGE_SIZE = 100
const MAX_PAGE_SIZE      = 500

// ─── ERROR HANDLING ───────────────────────────────────────────────────────────
function handleServerError(res, err, context) {
  console.error(`[inline] ${context}:`, err?.message || err, err?.stack || '')
  const message = process.env.NODE_ENV === 'production'
    ? 'An internal server error occurred. Please contact support.'
    : err?.message || String(err)
  return res.status(500).json({ success: false, message })
}

// ─── AUTH HELPERS ─────────────────────────────────────────────────────────────

// WHY: อ่าน token จาก cookie ก่อน แล้วค่อย fallback ไป Authorization header
//
// ปัญหาของโค้ดเดิม:
//   const token = (req.headers.authorization ?? '').replace('Bearer ', '')
//   อ่านได้แค่ Authorization header เท่านั้น แต่ api.ts ส่ง token ผ่าน httpOnly cookie
//   ด้วย credentials: 'include' ไม่ได้ส่ง Authorization header มาเลย
//   ผลคือ token เป็น '' ทุก request → jwt.verify('') throw → role = null เสมอ
//
// WHY: fallback ไป Authorization header ไว้เผื่อ:
//   - เรียกผ่าน Postman หรือ server-to-server ที่ไม่มี cookie
//   - script หรือ integration ที่ใช้ Bearer token โดยตรง
//   ทั้งสองกรณีนี้ไม่ได้เกิดจาก browser จึงไม่มี cookie
function decodeToken(req) {
  try {
    // WHY: ลำดับ priority: cookie ก่อน, header ทีหลัง
    // cookie มาจาก browser ที่ผ่าน CORS + credentials: 'include' → น่าเชื่อถือกว่า
    // header มาจาก non-browser client → fallback เท่านั้น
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
      role:   decoded.role   ?? null,
      userId: decoded.userId ?? null,
    }
  } catch {
    return null
  }
}

// WHY: getRole และ getUserId ยังมีไว้ใช้ใน route handler ที่ต้องการค่าเดียว
// แต่ถ้าต้องการทั้ง role และ userId ให้ใช้ decodeToken() ครั้งเดียวแทน
// เพื่อลด jwt.verify() ที่ทำ cryptographic check จาก 2 ครั้งเป็น 1 ครั้ง
function getRole(req)   { return decodeToken(req)?.role   ?? null }
function getUserId(req) { return decodeToken(req)?.userId ?? null }

function requireAdmin(req, res, next) {
  const role = getRole(req)
  if (role !== 'admin' && role !== 'supervisor')
    return res.status(403).json({ success: false, message: 'Permission denied.' })
  next()
}

// ─── AUDIT LOGGING ────────────────────────────────────────────────────────────
function logAudit(req, action, detail) {
  // WHY: decode token ครั้งเดียวตรงนี้แทนการเรียก getUserId + getRole แยก
  // ลด jwt.verify() จาก 2 ครั้งเป็น 1 ครั้งต่อการ log แต่ละครั้ง
  const decoded = decodeToken(req)
  const timestamp = new Date().toISOString()
  console.log(`[AUDIT] ${timestamp} | User: ${decoded?.userId} | Role: ${decoded?.role} | Action: ${action} | ${detail}`)
}

// ─── TIMEZONE HELPERS ─────────────────────────────────────────────────────────
function serializeRow(row) {
  const out = {}
  for (const [key, val] of Object.entries(row)) {
    if (val instanceof Date) {
      const YYYY = val.getUTCFullYear()
      const MM   = String(val.getUTCMonth() + 1).padStart(2, '0')
      const DD   = String(val.getUTCDate()).padStart(2, '0')
      const hh   = String(val.getUTCHours()).padStart(2, '0')
      const mm   = String(val.getUTCMinutes()).padStart(2, '0')
      const ss   = String(val.getUTCSeconds()).padStart(2, '0')
      out[key] = `${YYYY}-${MM}-${DD}T${hh}:${mm}:${ss}${TZ_OFFSET}`
    } else {
      out[key] = val
    }
  }
  return out
}

// ─── DATE VALIDATION ──────────────────────────────────────────────────────────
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

// ─── DEDUPLICATE HELPER ───────────────────────────────────────────────────────
function deduplicateByKey(rows, keyField, outputMapper) {
  if (!Array.isArray(rows)) return []
  const seen = new Set()
  return rows
    .filter(r => r && r[keyField] !== undefined)
    .filter(r => seen.has(r[keyField]) ? false : seen.add(r[keyField]))
    .map(outputMapper)
}

// ─── IN-MEMORY CACHE ──────────────────────────────────────────────────────────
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
    console.log('[CACHE] Cache cleared')
  },
  delete(key) {
    this._store.delete(key)
    console.log(`[CACHE] Cache key "${key}" deleted`)
  },
}

async function getSpecRecordsets() {
  const CACHE_KEY = 'sp_Spec_SPC_Inline'
  const cached = specCache.get(CACHE_KEY)
  if (cached) return cached

  const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')
  const recordsets = result.recordsets
  specCache.set(CACHE_KEY, recordsets)
  return recordsets
}

// ─── VALIDATION SCHEMAS (Zod) ─────────────────────────────────────────────────

const measurementFields = {
  x1: z.number({ invalid_type_error: 'x1 must be a number' }),
  x2: z.number({ invalid_type_error: 'x2 must be a number' }),
  x3: z.number({ invalid_type_error: 'x3 must be a number' }),
  x4: z.number({ invalid_type_error: 'x4 must be a number' }),
  x5: z.number({ invalid_type_error: 'x5 must be a number' }),
}

const postDataSchema = z.object({
  specId:   z.number({ invalid_type_error: 'specId must be a number' }).int().positive(),
  dateTime: z.string().min(1, 'dateTime is required'),
  lotMO:    z.string().min(1, 'lotMO is required'),
  shift:    z.string().length(1, 'shift must be a single character'),
  ...measurementFields,
})

const putDataSchema = z.object(measurementFields)

const dateRangeSchema = z.object({
  startDate: z.string().min(1, 'startDate is required'),
  endDate:   z.string().min(1, 'endDate is required'),
})

// WHY: hoist specUpdateSchema ออกมา define ระดับ module แทนที่จะสร้างใหม่ทุก request
// Zod schema เป็น immutable object ที่ไม่มีสถานะ ไม่มีเหตุผลต้องสร้างซ้ำทุก request
const specUpdateSchema = z.object({
  MaxVal:    z.number({ invalid_type_error: 'MaxVal must be a number' }),
  MinVal:    z.number({ invalid_type_error: 'MinVal must be a number' }),
  UCL:       z.number({ invalid_type_error: 'UCL must be a number' }),
  CL:        z.number({ invalid_type_error: 'CL must be a number' }),
  LCL:       z.number({ invalid_type_error: 'LCL must be a number' }),
  R_UCL:     z.number({ invalid_type_error: 'R_UCL must be a number' }),
  R_CL:      z.number({ invalid_type_error: 'R_CL must be a number' }),
  R_LCL:     z.number({ invalid_type_error: 'R_LCL must be a number' }),
  Unit:      z.string().max(3).optional(),
  Frequency: z.string().max(50).optional(),
  Reason:    z.string().min(1, 'Reason for change is required').max(2000),
})

function validate(schema, body) {
  const result = schema.safeParse(body)
  if (!result.success) {
    const message = result.error.errors.map(e => e.message).join(', ')
    return { error: message }
  }
  return { data: result.data }
}

// ─── SECTION 1: FILTER DROPDOWNS ─────────────────────────────────────────────

router.get('/filters/types', async (_req, res) => {
  try {
    logAudit(_req, 'GET_FILTERS_TYPES', 'Fetching type filters')
    const recordsets = await getSpecRecordsets()
    const data = deduplicateByKey(recordsets[0], 'ID', r => ({
      TypeID: r.ID,
      Type:   r.Type,
    }))
    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /filters/types')
  }
})

router.get('/filters/models', async (req, res) => {
  const typeId = sanitizeNumber(req.query.typeId, 1, 99999)
  try {
    logAudit(req, 'GET_FILTERS_MODELS', `typeId: ${typeId || 'all'}`)
    const recordsets = await getSpecRecordsets()
    let rows = recordsets[1]
    if (typeId) rows = rows.filter(r => r.ModelTypeID === typeId)
    const data = deduplicateByKey(rows, 'FullModelName', r => ({
      FullModelID:   r.ModelCoreID,
      FullModelName: r.FullModelName,
    }))
    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /filters/models')
  }
})

router.get('/filters/processes', async (req, res) => {
  const modelId = sanitizeNumber(req.query.modelId, 1, 99999)
  if (!modelId) return res.status(400).json({ success: false, message: 'modelId required (must be a valid number)' })

  try {
    logAudit(req, 'GET_FILTERS_PROCESSES', `modelId: ${modelId}`)
    const recordsets = await getSpecRecordsets()
    const data = deduplicateByKey(
      recordsets[2].filter(r => r.ModelCoreID === modelId),
      'ProcessName',
      r => ({ ProcessName: r.ProcessName })
    )
    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /filters/processes')
  }
})

router.get('/filters/parameters', async (req, res) => {
  const modelId = sanitizeNumber(req.query.modelId, 1, 99999)
  const process = sanitizeString(req.query.process, 100)

  if (!modelId || !process)
    return res.status(400).json({ success: false, message: 'modelId and process required' })

  try {
    logAudit(req, 'GET_FILTERS_PARAMETERS', `modelId: ${modelId}, process: ${process}`)
    const recordsets = await getSpecRecordsets()
    const data = deduplicateByKey(
      recordsets[2].filter(r => r.ModelCoreID === modelId && r.ProcessName === process),
      'Parameter',
      r => ({ Parameter: r.Parameter })
    )
    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /filters/parameters')
  }
})

router.get('/filters/machines', async (req, res) => {
  const modelId   = sanitizeNumber(req.query.modelId, 1, 99999)
  const process   = sanitizeString(req.query.process, 100)
  const parameter = sanitizeString(req.query.parameter, 100)

  if (!modelId || !process || !parameter)
    return res.status(400).json({ success: false, message: 'modelId, process and parameter required' })

  try {
    logAudit(req, 'GET_FILTERS_MACHINES', `modelId: ${modelId}, process: ${process}, parameter: ${parameter}`)
    const recordsets = await getSpecRecordsets()

    // ⚠️ FRAGILE JOIN WARNING:
    // การ join recordsets[2] กับ recordsets[3] ใช้ array index (proc[i] → spec[i])
    // สมมติว่า SP คืน row ในลำดับที่ตรงกันเสมอ ซึ่งไม่มีการรับประกันจาก SQL Server
    // การแก้ที่ถูกต้องคือให้ SP คืน shared key (เช่น ProcessID) ใน recordset[3]
    // แล้ว join ด้วย key แทน index
    const data = recordsets[2]
      .map((p, i) => ({ ...p, SpecInlineID: recordsets[3][i]?.ID ?? null }))
      .filter(r =>
        r.ModelCoreID === modelId &&
        r.ProcessName === process &&
        r.Parameter   === parameter
      )
      .map(r => ({
        ProcessID:    r.ID,
        Machine:      r.Machine,
        SpecInlineID: r.SpecInlineID,
      }))

    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /filters/machines')
  }
})

router.get('/filters/shifts', async (req, res) => {
  const validation = dateRangeSchema.safeParse(req.query)
  if (!validation.success) {
    return res.status(400).json({ success: false, message: 'specId, startDate and endDate required' })
  }

  const { startDate, endDate } = validation.data
  const specId = sanitizeNumber(req.query.specId, 1, 99999)

  if (!specId || !isValidDate(startDate) || !isValidDate(endDate)) {
    return res.status(400).json({ success: false, message: 'Invalid date format. Use YYYY-MM-DD' })
  }

  try {
    logAudit(req, 'GET_FILTERS_SHIFTS', `specId: ${specId}, startDate: ${startDate}, endDate: ${endDate}`)
    const result = await qcPool.request()
      .input('SpecInlineID', sql.Int,  specId)
      .input('StartDate',    sql.Date, new Date(startDate))
      .input('EndDate',      sql.Date, new Date(endDate))
      .execute('dbo.sp_SPC_Inline_Data_F_Get')

    const shifts = [...new Set(
      result.recordset
        .map(r => r.Shift?.trim?.() ?? r.Shift)
        .filter(Boolean)
    )].sort()

    res.json({ success: true, data: shifts })
  } catch (err) {
    handleServerError(res, err, 'GET /filters/shifts')
  }
})

// ─── SECTION 2: SPEC ──────────────────────────────────────────────────────────

router.get('/spec', async (req, res) => {
  const specId = sanitizeNumber(req.query.specId, 1, 99999)
  if (!specId) return res.status(400).json({ success: false, message: 'specId required (must be a valid number)' })

  try {
    logAudit(req, 'GET_SPEC', `specId: ${specId}`)
    const recordsets = await getSpecRecordsets()
    const raw = recordsets[3].find(r => r.ID === specId)
    if (!raw) return res.status(404).json({ success: false, message: 'Spec not found' })

    res.json({
      success: true,
      data: {
        SpecInlineID: raw.ID,
        MaxVal:       raw.Max,
        AvgVal:       raw.Avg,
        MinVal:       raw.Min,
        UCL:          raw.UCL,
        CL:           raw.CL,
        LCL:          raw.LCL,
        R_UCL:        raw['R-UCL'],
        R_CL:         raw['R-CL'],
        R_LCL:        raw['R-LCL'],
        Unit:         raw.Unit,
        Frequency:    raw.Frequency,
      },
    })
  } catch (err) {
    handleServerError(res, err, 'GET /spec')
  }
})

router.get('/specs', async (req, res) => {
  const typeId = sanitizeNumber(req.query.typeId, 1, 99999)
  if (!typeId) return res.status(400).json({ success: false, message: 'typeId required' })

  try {
    logAudit(req, 'GET_SPECS_BY_TYPE', `typeId: ${typeId}`)
    const recordsets = await getSpecRecordsets()

    const type = recordsets[0].find(r => r.ID === typeId)
    if (!type) return res.status(404).json({ success: false, message: 'Type not found' })

    const modelIds = new Set(
      recordsets[1]
        .filter(r => r.ModelTypeID === typeId)
        .map(r => r.ModelCoreID)
    )

    // ⚠️ FRAGILE JOIN WARNING: ดู comment ใน /filters/machines
    const data = recordsets[2]
      .map((proc, i) => {
        const spec = recordsets[3][i]
        if (!spec) return null
        if (!modelIds.has(proc.ModelCoreID)) return null

        const model = recordsets[1].find(m => m.ModelCoreID === proc.ModelCoreID)

        return {
          SpecInlineID: spec.ID,
          TypeName:     type.Type,
          ModelName:    model?.FullModelName ?? '',
          ProcessName:  proc.ProcessName,
          Parameter:    proc.Parameter,
          Machine:      proc.Machine,
          MaxVal:       spec.Max,
          AvgVal:       spec.Avg,
          MinVal:       spec.Min,
          UCL:          spec.UCL,
          CL:           spec.CL,
          LCL:          spec.LCL,
          R_UCL:        spec['R-UCL'],
          R_CL:         spec['R-CL'],
          R_LCL:        spec['R-LCL'],
          Unit:         spec.Unit,
          Frequency:    spec.Frequency,
        }
      })
      .filter(Boolean)

    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /specs')
  }
})

// ─── SECTION 2b: SPEC UPDATE ──────────────────────────────────────────────────

router.put('/spec/:id', requireAdmin, async (req, res) => {
  const specId = sanitizeNumber(req.params.id, 1, 99999)
  if (!specId)
    return res.status(400).json({ success: false, message: 'Invalid spec ID' })

  const parsed = specUpdateSchema.safeParse(req.body)
  if (!parsed.success) {
    const message = parsed.error.errors.map(e => e.message).join(', ')
    return res.status(400).json({ success: false, message })
  }

  const body   = parsed.data
  const userId = getUserId(req)

  if (body.MinVal >= body.MaxVal)
    return res.status(422).json({ success: false, message: 'MinVal must be less than MaxVal' })

  if (!(body.LCL < body.CL && body.CL < body.UCL))
    return res.status(422).json({ success: false, message: 'Control limits must be ordered: LCL < CL < UCL' })

  if (body.R_UCL <= 0)
    return res.status(422).json({ success: false, message: 'R_UCL must be greater than 0' })

  try {
    logAudit(req, 'PUT_SPEC_CONFIG', `specId: ${specId}, reason: ${body.Reason ?? '—'}`)

    const result = await masterPool.request()
      .input('SpecInlineID',  sql.Int,            specId)
      .input('NewMax',        sql.Decimal(10, 4), body.MaxVal)
      .input('NewMin',        sql.Decimal(10, 4), body.MinVal)
      .input('NewUCL',        sql.Decimal(10, 4), body.UCL)
      .input('NewCL',         sql.Decimal(10, 4), body.CL)
      .input('NewLCL',        sql.Decimal(10, 4), body.LCL)
      .input('NewR_UCL',      sql.Decimal(10, 4), body.R_UCL)
      .input('NewR_CL',       sql.Decimal(10, 4), body.R_CL)
      .input('NewR_LCL',      sql.Decimal(10, 4), body.R_LCL)
      .input('NewUnit',       sql.NVarChar(3),    body.Unit      ?? null)
      .input('NewFrequency',  sql.NVarChar(50),   body.Frequency ?? null)
      .input('Reason',        sql.NVarChar(4000), body.Reason    ?? null)
      .input('UpdateDate',    sql.DateTime2(0),   new Date())
      .input('UpdateBy',      sql.Int,            userId)
      .execute('dbo.sp_Spec_SPC_Inline_Config_Update')

    // WHY: clear cache หลังแก้ Spec Config เท่านั้น
    // cache นี้เก็บ Types/Models/Processes/Spec Limits ซึ่งเพิ่งถูกแก้ไข
    specCache.delete('sp_Spec_SPC_Inline')

    const row = result.recordset?.[0]
    if (!row)
      return res.status(404).json({ success: false, message: 'Spec not found or update failed' })

    return res.json({ success: true, data: row })

  } catch (err) {
    if (err?.number === 50000 || err?.message?.includes('not found')) {
      return res.status(404).json({ success: false, message: err.message })
    }
    handleServerError(res, err, `PUT /spec/${specId}`)
  }
})

// ─── SECTION 3: DATA ──────────────────────────────────────────────────────────

router.get('/data', async (req, res) => {
  const validation = dateRangeSchema.safeParse(req.query)
  if (!validation.success) {
    return res.status(400).json({ success: false, message: 'specId, startDate and endDate required' })
  }

  const { startDate, endDate } = validation.data
  const specId  = sanitizeNumber(req.query.specId, 1, 99999)
  const shift   = sanitizeString(req.query.shift, 1)
  const useReal = req.query.useReal === 'true'

  if (!specId || !isValidDate(startDate) || !isValidDate(endDate)) {
    return res.status(400).json({ success: false, message: 'Invalid date format. Use YYYY-MM-DD' })
  }

  if (useReal && !['admin', 'supervisor'].includes(getRole(req))) {
    return res.status(403).json({ success: false, message: 'Permission denied for real data.' })
  }

  const page  = sanitizeNumber(req.query.page, 1, 99999) || 1
  const limit = Math.min(sanitizeNumber(req.query.limit, 1, MAX_PAGE_SIZE) || DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE)

  const spName = useReal
    ? 'dbo.sp_SPC_Inline_Data_R_Get'
    : 'dbo.sp_SPC_Inline_Data_F_Get'

  try {
    logAudit(req, 'GET_DATA', `specId: ${specId}, startDate: ${startDate}, endDate: ${endDate}, page: ${page}, limit: ${limit}, useReal: ${useReal}`)

    const request = qcPool.request()
      .input('SpecInlineID', sql.Int,  specId)
      .input('StartDate',    sql.Date, new Date(startDate))
      .input('EndDate',      sql.Date, new Date(endDate))

    if (shift) request.input('Shift', sql.NChar(1), shift)

    const result = await request.execute(spName)

    // ⚠️ NODE-SIDE PAGINATION WARNING:
    // SP ไม่รองรับ @Offset/@Limit ทำให้ต้องดึงข้อมูลทั้งหมดจาก DB เข้า RAM ก่อน
    // ถ้า date range กว้างและมีข้อมูลหลาย 100,000 rows Server อาจ OOM ได้
    // การแก้ที่ถูกต้องคือเพิ่ม @Offset และ @Limit parameter ใน SP
    const total    = result.recordset.length
    const offset   = (page - 1) * limit
    const pageData = result.recordset
      .slice(offset, offset + limit)
      .map(serializeRow)

    res.json({
      success:    true,
      data:       pageData,
      isReal:     useReal,
      count:      pageData.length,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    })
  } catch (err) {
    handleServerError(res, err, 'GET /data')
  }
})

router.post('/data', requireAdmin, async (req, res) => {
  const { error, data: body } = validate(postDataSchema, req.body)
  if (error) return res.status(400).json({ success: false, message: error })

  if (!isValidDate(body.dateTime.split('T')[0])) {
    return res.status(400).json({ success: false, message: 'Invalid dateTime format. Use YYYY-MM-DDTHH:mm:ss' })
  }

  try {
    logAudit(req, 'POST_DATA', `specId: ${body.specId}, lotMO: ${body.lotMO}`)

    const result = await qcPool.request()
      .input('SpecInlineID', sql.Int,           body.specId)
      .input('DateTime',     sql.NVarChar(30),  body.dateTime)
      .input('LotMO',        sql.NVarChar(100), body.lotMO)
      .input('Shift',        sql.NChar(1),      body.shift)
      .input('X1',           sql.Decimal(10, 4), body.x1)
      .input('X2',           sql.Decimal(10, 4), body.x2)
      .input('X3',           sql.Decimal(10, 4), body.x3)
      .input('X4',           sql.Decimal(10, 4), body.x4)
      .input('X5',           sql.Decimal(10, 4), body.x5)
      .execute('dbo.sp_SPC_Inline_Data_F_Insert')

    // WHY: ไม่ clear specCache ตรงนี้
    // specCache เก็บ Spec Config ซึ่งไม่ได้เปลี่ยนเมื่อ insert measurement data
    // ถ้า clear ทุกครั้งที่ sensor ยิงข้อมูล cache จะไม่มีประโยชน์เลย
    const row = result.recordset[0] ? serializeRow(result.recordset[0]) : null
    res.status(201).json({ success: true, data: row })
  } catch (err) {
    handleServerError(res, err, 'POST /data')
  }
})

router.put('/data/:id', requireAdmin, async (req, res) => {
  const { error, data: body } = validate(putDataSchema, req.body)
  if (error) return res.status(400).json({ success: false, message: error })

  const recordId = sanitizeNumber(req.params.id, 1, 99999999)
  if (!recordId) return res.status(400).json({ success: false, message: 'Invalid record ID' })

  try {
    logAudit(req, 'PUT_DATA', `id: ${recordId}`)

    const result = await qcPool.request()
      .input('ID', sql.Int, recordId)
      .input('X1', sql.Decimal(10, 4), body.x1)
      .input('X2', sql.Decimal(10, 4), body.x2)
      .input('X3', sql.Decimal(10, 4), body.x3)
      .input('X4', sql.Decimal(10, 4), body.x4)
      .input('X5', sql.Decimal(10, 4), body.x5)
      .execute('dbo.sp_SPC_Inline_Data_F_Update')

    if (result.recordset.length === 0)
      return res.status(404).json({ success: false, message: 'Record not found' })

    // WHY: ไม่ clear specCache — การแก้ measurement value ไม่เปลี่ยน Spec Config
    const row = serializeRow(result.recordset[0])
    res.json({ success: true, data: row })
  } catch (err) {
    handleServerError(res, err, `PUT /data/${req.params.id}`)
  }
})

router.delete('/data/:id', requireAdmin, async (req, res) => {
  const recordId = sanitizeNumber(req.params.id, 1, 99999999)
  if (!recordId) return res.status(400).json({ success: false, message: 'Invalid record ID' })

  try {
    logAudit(req, 'DELETE_DATA', `id: ${recordId}`)

    await qcPool.request()
      .input('ID', sql.Int, recordId)
      .execute('dbo.sp_SPC_Inline_Data_F_Delete')

    // WHY: ไม่ clear specCache — การลบ measurement record ไม่ทำให้ Spec Config เปลี่ยน
    res.json({ success: true, message: 'Deleted successfully' })
  } catch (err) {
    handleServerError(res, err, `DELETE /data/${req.params.id}`)
  }
})

// ─── CACHE MANAGEMENT ─────────────────────────────────────────────────────────

router.post('/cache/clear', requireAdmin, (req, res) => {
  logAudit(req, 'CLEAR_CACHE', 'Manual cache clear triggered')
  specCache.clear()
  res.json({ success: true, message: 'Cache cleared successfully' })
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