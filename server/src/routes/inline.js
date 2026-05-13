// server/src/routes/inline.js
'use strict'

const express = require('express')
const router = express.Router()
const { z } = require('zod')
const { masterPool, qcPool, sql } = require('../db')

// WHY: import จาก shared lib แทน copy-paste
// ก่อนหน้านี้ decodeToken / handleServerError / serializeRow ฯลฯ
// ถูก copy ไว้ใน inline.js และ offline.js ซ้ำกัน 100%
// ถ้าแก้ bug ใน logic ต้องตามแก้ทุกไฟล์ — ตอนนี้แก้ที่เดียวกระจายทั้งระบบ
const { attachAuth, requireAdmin, getUserId } = require('../lib/session')
const {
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
} = require('../lib/utils')

// WHY: utils.js จัดการ TZ แล้วตอน import ครั้งแรก ไม่ต้องทำซ้ำที่นี่อีก

// ─── MIDDLEWARE ───────────────────────────────────────────────────────────────

// WHY: attachAuth วางระดับ router ทำให้ทุก route ใน inline.js
// มี req.auth พร้อมใช้โดยไม่ต้องเรียก jwt.verify() ซ้ำใน logAudit หรือ requireAdmin
// ก่อนหน้านี้ request เดียวอาจ verify token ถึง 2 ครั้ง:
//   1. requireAdmin → getRole → decodeToken → jwt.verify()
//   2. logAudit → decodeToken → jwt.verify()
// ตอนนี้ verify ครั้งเดียวที่ attachAuth แล้วทุกคนอ่านจาก req.auth
router.use(attachAuth)

// ─── CACHE ────────────────────────────────────────────────────────────────────
// WHY: ใช้ createCache factory แทน copy object literal เหมือนเดิม
// logic เหมือนกัน แต่ label ต่างกันให้ log อ่านออกว่า cache ไหน clear
const specCache = createCache('inline-spec')

async function getSpecRecordsets() {
  const CACHE_KEY = 'sp_Spec_SPC_Inline'
  const cached = specCache.get(CACHE_KEY)
  if (cached) return cached


  const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')
  specCache.set(CACHE_KEY, result.recordsets)
  return result.recordsets
}

// ─── VALIDATION SCHEMAS ───────────────────────────────────────────────────────
// WHY: define ระดับ module ไม่ใช่ข้างใน handler
// Zod schema เป็น immutable object ไม่มี state — ไม่มีเหตุผลต้อง allocate ใหม่ทุก request

const measurementFields = {
  x1: z.number({ invalid_type_error: 'x1 must be a number' }).nullable().optional(),
  x2: z.number({ invalid_type_error: 'x2 must be a number' }).nullable().optional(),
  x3: z.number({ invalid_type_error: 'x3 must be a number' }).nullable().optional(),
  x4: z.number({ invalid_type_error: 'x4 must be a number' }).nullable().optional(),
  x5: z.number({ invalid_type_error: 'x5 must be a number' }).nullable().optional(),
}

const postDataSchema = z.object({
  specId: z.number({ invalid_type_error: 'specId must be a number' }).int().positive(),
  processId: z.number({ invalid_type_error: 'processId must be a number' }).int().positive().nullable().optional(), // ← เปลี่ยนเป็น optional
  fullModelId: z.number({ invalid_type_error: 'fullModelId must be a number' }).int().positive().nullable().optional(),
  dateTime: z.string().min(1, 'dateTime is required'),
  lotMO: z.string().min(1, 'lotMO is required'),
  shift: z.string().length(1, 'shift must be a single character'),
  ...measurementFields,
})

const putDataSchema = z.object({
  ...measurementFields,
  lotMO: z.string().max(100).optional(),
  dateTime: z.string().min(1, 'dateTime is required'),
  processId: z.number().int().positive().nullable().optional(),
  shift: z.string().length(1, 'shift must be A, B, or C'),
})

const dateRangeSchema = z.object({
  startDate: z.string().min(1, 'startDate is required'),
  endDate: z.string().min(1, 'endDate is required'),
})

const specUpdateSchema = z.object({
  MaxVal: z.number({ invalid_type_error: 'MaxVal must be a number' }),
  MinVal: z.number({ invalid_type_error: 'MinVal must be a number' }),
  UCL: z.number({ invalid_type_error: 'UCL must be a number' }),
  CL: z.number({ invalid_type_error: 'CL must be a number' }),
  LCL: z.number({ invalid_type_error: 'LCL must be a number' }),
  R_UCL: z.number({ invalid_type_error: 'R_UCL must be a number' }),
  R_CL: z.number({ invalid_type_error: 'R_CL must be a number' }),
  R_LCL: z.number({ invalid_type_error: 'R_LCL must be a number' }),
  Unit: z.string().max(3).optional(),
  Frequency: z.string().max(50).optional(),
  Reason: z.string().min(1, 'Reason for change is required').max(2000),
})

function validate(schema, body) {
  const result = schema.safeParse(body)
  if (!result.success) {
    const issues = result.error.issues || result.error.errors || []
    return { error: issues.map(e => e.message).join(', ') }
  }
  return { data: result.data }
}

// ─── SECTION 1: FILTER DROPDOWNS ─────────────────────────────────────────────

router.get('/filters/types', async (req, res) => {
  try {
    logAudit(req, 'GET_FILTERS_TYPES', 'Fetching type filters')
    const recordsets = await getSpecRecordsets()
    const data = deduplicateByKey(recordsets[0], 'ID', r => ({
      TypeID: r.ID,
      Type: r.Type,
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

    const data = deduplicateByKey(rows, 'FullModelID', r => ({
      FullModelID: r.FullModelID,
      ModelCoreID: r.ModelCoreID,
      FullModelName: r.FullModelName,
    }))

    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /filters/models')
  }
})

router.get('/filters/processes', async (req, res) => {
  const modelId = sanitizeNumber(req.query.modelId, 1, 99999)
  if (!modelId)
    return res.status(400).json({ success: false, message: 'modelId required (must be a valid number)' })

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
  const modelId = sanitizeNumber(req.query.modelId, 1, 99999)
  const process = sanitizeString(req.query.process, 100)
  const parameter = sanitizeString(req.query.parameter, 100)

  if (!modelId || !process || !parameter)
    return res.status(400).json({ success: false, message: 'modelId, process and parameter required' })

  try {
    logAudit(req, 'GET_FILTERS_MACHINES', `modelId: ${modelId}, process: ${process}, parameter: ${parameter}`)
    const recordsets = await getSpecRecordsets()

    // ⚠️ FRAGILE JOIN — TODO: แก้ SP ให้คืน shared key (เช่น ProcessID) ใน recordset[3]
    // แล้ว join ด้วย key แทน array index
    //
    // WHY ยังไม่แก้ตอนนี้: SP อยู่นอก scope ของการ refactor นี้
    // การแก้ SP ต้องทดสอบ regression กับทุก consumer — ทำแยก ticket
    // ความเสี่ยง: ถ้ามีใครแก้ SP และลำดับ row เปลี่ยน ข้อมูล Machine จะสลับมั่ว
    // ไม่มี error ที่จับได้ — ต้องรู้จากข้อมูลผิดเพี้ยนเท่านั้น
    const specMap = new Map(recordsets[3].map(s => [s.ID, s]))

    const data = recordsets[2]
      .filter(r =>
        r.ModelCoreID === modelId &&
        r.ProcessName === process &&
        r.Parameter === parameter
      )
      .map(r => {
        const spec = specMap.get(r.ID)
        if (!spec) return null
        return {
          ProcessID: r.ProcessID,
          Machine: r.Machine,
          SpecInlineID: spec.ID,
        }
      })
      .filter(Boolean)

    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /filters/machines')
  }
})

router.get('/filters/shifts', async (req, res) => {
  const validation = dateRangeSchema.safeParse(req.query)
  if (!validation.success)
    return res.status(400).json({ success: false, message: 'specId, startDate and endDate required' })

  const { startDate, endDate } = validation.data
  const specId = sanitizeNumber(req.query.specId, 1, 99999)
  const fullModelId = sanitizeNumber(req.query.fullModelId, 1, 99999)

  if (!specId || !isValidDate(startDate) || !isValidDate(endDate))
    return res.status(400).json({ success: false, message: 'Invalid date format. Use YYYY-MM-DD' })

  try {
    logAudit(req, 'GET_FILTERS_SHIFTS', `specId: ${specId}, fullModelId: ${fullModelId}, startDate: ${startDate}, endDate: ${endDate}`)
    const result = await qcPool.request()
      .input('SpecInlineID', sql.Int, specId)
      .input('FullModelID', sql.Int, fullModelId ?? null)
      .input('StartDate', sql.Date, new Date(startDate))
      .input('EndDate', sql.Date, new Date(endDate))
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
  if (!specId)
    return res.status(400).json({ success: false, message: 'specId required (must be a valid number)' })

  try {
    logAudit(req, 'GET_SPEC', `specId: ${specId}`)
    const recordsets = await getSpecRecordsets()
    const raw = recordsets[3].find(r => r.ID === specId)
    if (!raw) return res.status(404).json({ success: false, message: 'Spec not found' })

    res.json({
      success: true,
      data: {
        SpecInlineID: raw.ID,
        MaxVal: raw.Max ?? 0,
        AvgVal: raw.Avg ?? 0,
        MinVal: raw.Min ?? 0,
        UCL: raw.UCL ?? 0,
        CL: raw.CL ?? 0,
        LCL: raw.LCL ?? 0,
        R_UCL: raw['R-UCL'] ?? 0,
        R_CL: raw['R-CL'] ?? 0,
        R_LCL: raw['R-LCL'] ?? 0,
        Unit: raw.Unit ?? '',
        Frequency: raw.Frequency ?? '',
      },
    })
  } catch (err) {
    handleServerError(res, err, 'GET /spec')
  }
})

router.get('/specs', async (req, res) => {
  const typeId = sanitizeNumber(req.query.typeId, 1, 99999)
  if (!typeId)
    return res.status(400).json({ success: false, message: 'typeId required' })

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

    // ⚠️ FRAGILE JOIN — ดู comment ใน /filters/machines
    // ✅ แก้ /specs
    const specMap = new Map(recordsets[3].map(s => [s.ID, s]))

    const data = recordsets[2]
      .filter(proc => modelIds.has(proc.ModelCoreID))
      .map(proc => {
        const spec = specMap.get(proc.ID)
        if (!spec) return null
        const model = recordsets[1].find(m => m.ModelCoreID === proc.ModelCoreID)
        return {
          SpecInlineID: spec.ID,
          TypeName: type.Type,
          ModelName: model?.FullModelName ?? '',
          ProcessName: proc.ProcessName,
          Parameter: proc.Parameter,
          Machine: proc.Machine,
          MaxVal: spec.Max,
          AvgVal: spec.Avg,
          MinVal: spec.Min,
          UCL: spec.UCL,
          CL: spec.CL,
          LCL: spec.LCL,
          R_UCL: spec['R-UCL'],
          R_CL: spec['R-CL'],
          R_LCL: spec['R-LCL'],
          Unit: spec.Unit,
          Frequency: spec.Frequency,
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

  const body = parsed.data

  // WHY: getUserId อ่านจาก req.auth ที่ attachAuth ทำไว้แล้ว — ไม่ verify ซ้ำ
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
      .input('SpecInlineID', sql.Int, specId)
      .input('NewMax', sql.Decimal(10, 4), body.MaxVal)
      .input('NewMin', sql.Decimal(10, 4), body.MinVal)
      .input('NewUCL', sql.Decimal(10, 4), body.UCL)
      .input('NewCL', sql.Decimal(10, 4), body.CL)
      .input('NewLCL', sql.Decimal(10, 4), body.LCL)
      .input('NewR_UCL', sql.Decimal(10, 4), body.R_UCL)
      .input('NewR_CL', sql.Decimal(10, 4), body.R_CL)
      .input('NewR_LCL', sql.Decimal(10, 4), body.R_LCL)
      .input('NewUnit', sql.NVarChar(3), body.Unit ?? null)
      .input('NewFrequency', sql.NVarChar(50), body.Frequency ?? null)
      .input('Reason', sql.NVarChar(4000), body.Reason ?? null)
      .input('UpdateDate', sql.DateTime2(0), new Date())
      .input('UpdateBy', sql.Int, userId)
      .execute('dbo.sp_Spec_SPC_Inline_Config_Update')

    // WHY: clear เฉพาะ key ที่เปลี่ยน ไม่ clear ทั้ง cache
    // cache เก็บ Types/Models/Processes/Spec Limits ซึ่งเพิ่งถูกแก้ไข
    // การ clear ทั้ง cache ทำให้ request ถัดไปต้อง hit DB ทุก key แม้ไม่เกี่ยวข้อง
    specCache.delete('sp_Spec_SPC_Inline')

    const row = result.recordset?.[0]
    if (!row)
      return res.status(404).json({ success: false, message: 'Spec not found or update failed' })

    return res.json({ success: true, data: row })
  } catch (err) {
    if (err?.number === 50000 || err?.message?.includes('not found'))
      return res.status(404).json({ success: false, message: err.message })
    handleServerError(res, err, `PUT /spec/${specId}`)
  }
})

// ─── SECTION 3: DATA ──────────────────────────────────────────────────────────

router.get('/data', async (req, res) => {
  const validation = dateRangeSchema.safeParse(req.query)
  if (!validation.success)
    return res.status(400).json({ success: false, message: 'specId, startDate and endDate required' })

  const { startDate, endDate } = validation.data
  const specId = sanitizeNumber(req.query.specId, 1, 99999)
  const fullModelId = sanitizeNumber(req.query.fullModelId, 1, 99999)  // ← เพิ่ม
  const shift = sanitizeString(req.query.shift, 1)
  const useReal = req.query.useReal === 'true'

  if (!specId || !isValidDate(startDate) || !isValidDate(endDate))
    return res.status(400).json({ success: false, message: 'Invalid date format. Use YYYY-MM-DD' })

  if (useReal && !['admin', 'supervisor'].includes(req.auth?.role))
    return res.status(403).json({ success: false, message: 'Permission denied for real data.' })

  const page = sanitizeNumber(req.query.page, 1, 99999) || 1
  const limit = Math.min(
    sanitizeNumber(req.query.limit, 1, MAX_PAGE_SIZE) || DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE
  )

  const spName = useReal
    ? 'dbo.sp_SPC_Inline_Data_R_Get'
    : 'dbo.sp_SPC_Inline_Data_F_Get'

  try {
    logAudit(req, 'GET_DATA',
      `specId: ${specId}, fullModelId: ${fullModelId ?? 'null'}, startDate: ${startDate}, endDate: ${endDate}, ` +  // ← เพิ่ม
      `page: ${page}, limit: ${limit}, useReal: ${useReal}`
    )

    const request = qcPool.request()
      .input('SpecInlineID', sql.Int, specId)
      .input('FullModelID', sql.Int, fullModelId ?? null)  // ← เพิ่ม
      .input('StartDate', sql.Date, new Date(startDate))
      .input('EndDate', sql.Date, new Date(endDate))

    if (shift) request.input('Shift', sql.NChar(1), shift)

    const result = await request.execute(spName)

    // ⚠️ NODE-SIDE PAGINATION — TODO: เพิ่ม @Offset และ @Limit ใน SP
    //
    // WHY ยังไม่แก้ตอนนี้: SP อยู่นอก scope ของการ refactor นี้
    // ความเสี่ยง: ถ้า date range กว้างและมีข้อมูลหลายแสน row
    // result.recordset ทั้งหมดจะอยู่ใน RAM ก่อน .slice()
    // ระบบ inline ที่รับข้อมูลต่อเนื่องมีโอกาส OOM สูง
    // แก้ถูกต้อง: SP รับ @Offset, @Limit แล้วทำ pagination ฝั่ง DB
    const total = result.recordset.length
    const offset = (page - 1) * limit
    const pageData = result.recordset
      .slice(offset, offset + limit)
      .map(serializeRow)

    res.json({
      success: true,
      data: pageData,
      isReal: useReal,
      count: pageData.length,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    })
  } catch (err) {
    handleServerError(res, err, 'GET /data')
  }
})

router.post('/data', requireAdmin, async (req, res) => {
  const { error, data: body } = validate(postDataSchema, req.body)
  if (error) return res.status(400).json({ success: false, message: error })

  if (!isValidDate(body.dateTime.split('T')[0]))
    return res.status(400).json({ success: false, message: 'Invalid dateTime format. Use YYYY-MM-DDTHH:mm:ss' })

  try {
    logAudit(req, 'POST_DATA', `specId: ${body.specId}, lotMO: ${body.lotMO}`)

    const result = await qcPool.request()
      .input('SpecInlineID', sql.Int, body.specId)
      .input('ProcessID', sql.Int, body.processId) // ← เพิ่ม
      .input('FullModelID', sql.Int, body.fullModelId ?? null)
      .input('DateTime', sql.NVarChar(30), body.dateTime)
      .input('LotMO', sql.NVarChar(100), body.lotMO)
      .input('Shift', sql.NChar(1), body.shift)
      .input('X1', sql.Decimal(10, 4), body.x1 ?? null)
      .input('X2', sql.Decimal(10, 4), body.x2 ?? null)
      .input('X3', sql.Decimal(10, 4), body.x3 ?? null)
      .input('X4', sql.Decimal(10, 4), body.x4 ?? null)
      .input('X5', sql.Decimal(10, 4), body.x5 ?? null)
      .execute('dbo.sp_SPC_Inline_Data_F_Insert')

    // WHY: ไม่ clear specCache เพราะ cache เก็บ Spec Config (limits, unit, frequency)
    // การ insert measurement data ไม่เปลี่ยน config — clear จะทำให้ cache ไม่มีประโยชน์
    // เพราะ sensor อาจยิงข้อมูลทุกไม่กี่วินาที
    const row = result.recordset[0] ? serializeRow(result.recordset[0]) : null
    res.status(201).json({ success: true, data: row })
  } catch (err) {
    handleServerError(res, err, 'POST /data')
  }
})

router.put('/data/:id', requireAdmin, async (req, res) => {
  console.log('[DEBUG] Entering PUT /data/:id | ID:', req.params.id)
  console.log('[DEBUG] RAW BODY:', JSON.stringify(req.body))
  
  const { error, data: body } = validate(putDataSchema, req.body)
  console.log('[DEBUG] Validation result:', { hasError: !!error, error, hasBody: !!body })
  
  if (error) return res.status(400).json({ success: false, message: error })

  const recordId = sanitizeNumber(req.params.id, 1, 99999999)
  if (!recordId)
    return res.status(400).json({ success: false, message: 'Invalid record ID' })

  try {
    logAudit(req, 'PUT_DATA', `id: ${recordId}`)

    console.log('[DEBUG] SQL PARAMS:', {
      ID: recordId,
      DateTime: body.dateTime,
      ProcessID: body.processId,
      Shift: body.shift,
      LotMO: body.lotMO,
      X1: body.x1,
      X2: body.x2,
      X3: body.x3,
      X4: body.x4,
      X5: body.x5
    })

    const result = await qcPool.request()
      .input('ID', sql.Int, recordId)
      .input('DateTime', sql.NVarChar(30), body.dateTime)
      .input('ProcessID', sql.Int, body.processId)
      .input('Shift', sql.NVarChar(100), body.shift)
      .input('LotMO', sql.NVarChar(100), body.lotMO ?? null)
      .input('X1', sql.Decimal(5, 2), body.x1 ?? null)
      .input('X2', sql.Decimal(5, 2), body.x2 ?? null)
      .input('X3', sql.Decimal(5, 2), body.x3 ?? null)
      .input('X4', sql.Decimal(5, 2), body.x4 ?? null)
      .input('X5', sql.Decimal(5, 2), body.x5 ?? null)
      .execute('dbo.sp_SPC_Inline_Data_F_Update')
    
    console.log('[DEBUG] SQL SUCCESS. recordset length:', result.recordset?.length)

    if (!result.recordset || result.recordset.length === 0) {
      // If SP doesn't return the row, we just return success without the row data
      return res.json({ success: true, message: 'Record updated successfully' })
    }

    const row = serializeRow(result.recordset[0])
    res.json({ success: true, data: row })
  } catch (err) {
    console.error('[SQL ERROR]', err)
    res.status(500).json({ 
      success: false, 
      message: 'Internal server error', 
      details: err.message, // ← เพิ่มตรงนี้เพื่อให้เราเห็น Error จริงๆ
      sqlError: err.originalError?.message || err.message 
    })
  }
})

router.delete('/data/:id', requireAdmin, async (req, res) => {
  const recordId = sanitizeNumber(req.params.id, 1, 99999999)
  if (!recordId)
    return res.status(400).json({ success: false, message: 'Invalid record ID' })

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
  res.json({
    success: true,
    data: {
      size: specCache._store.size,
      keys: Array.from(specCache._store.keys()),
      ttlMs: specCache._store.size > 0
        // WHY: คำนวณ remaining TTL แทนการ return CACHE_TTL_MS ซึ่งไม่บอกว่าเหลืออีกเท่าไหร่
        ? Math.max(0, [...specCache._store.values()][0].expiresAt - Date.now())
        : 0,
    },
  })
})

module.exports = router