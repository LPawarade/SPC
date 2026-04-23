// server/src/routes/offline.js
'use strict'

const express = require('express')
const router = express.Router()
const { z } = require('zod')
const { masterPool, qcPool, sql } = require('../db')

const { attachAuth, requireAdmin, getUserId } = require('../lib/session')
const {
  handleServerError,
  logAudit,
  serializeRow,
  isValidDate,
  sanitizeString,
  sanitizeNumber,
  deduplicateByKey,
  createCache,
} = require('../lib/utils')

// ─── MIDDLEWARE ───────────────────────────────────────────────────────────────
router.use(attachAuth)

// ─── VALID PROCESS KEYWORDS ───────────────────────────────────────────────────

// WHY: SPEC_PROCESSES ใช้กับ sp_Spec_SPC_Offline โดยตรง
// DATA_PROCESSES ใช้กับ sp_SPC_Offline_Data_F_Get
// ALL_SPEC_PROCESSES ใช้กับ route validation ที่รองรับ Adh/Oil ด้วย
//
// Adh/Oil เป็น sub-process ของ Weight:
//   - sp_Spec_SPC_Offline รับแค่ Weight (ไม่รู้จัก Adh/Oil)
//   - ต้องแปลง Adh/Oil → Weight ก่อนเรียก SP
//   - แต่ sp_SPC_Offline_Data_F_Get รับ Adh/Oil โดยตรง
const SPEC_PROCESSES = ['Oven', 'Frige', 'Weight']
const DATA_PROCESSES = ['Frige', 'Adh', 'Oil', 'Oven']
const ALL_SPEC_PROCESSES = ['Oven', 'Frige', 'Weight', 'Adh', 'Oil']

// ─── CACHE ────────────────────────────────────────────────────────────────────
const specCache = createCache('offline-spec')

// ─── NORMALIZE RECORDSETS ─────────────────────────────────────────────────────
// WHY: sp_Spec_SPC_Offline คืน recordsets ต่างกันตาม process
//
// Frige/Oven  → 5 recordsets: [Types, Models, Machines, Spec, Specs]
// Weight(Adh/Oil) → 3 recordsets: [Machines, Spec, Specs]
//   → ไม่มี Types/Models เพราะ Weight ไม่มี Type filter ใน UI
//
// WHY pad เป็น 5 sets: ให้ทุก handler ใช้ index [0..4] เหมือนกันได้เลย
// ไม่ต้อง if/else ใน handler แต่ละตัว
// function normalizeRecordsets(process, recordsets) {
//   if (process === 'Adh' || process === 'Oil') {
//     return [
//       [],                  // [0] Types   — ไม่มีใน Weight SP
//       [],                  // [1] Models  — ไม่มีใน Weight SP
//       recordsets[0] ?? [], // [2] Machines
//       recordsets[1] ?? [], // [3] Spec (single row by ID)
//       recordsets[2] ?? [], // [4] Specs (full list)
//     ]
//   }
//   return recordsets
// }

async function getOfflineRecordsets(process) {
  const CACHE_KEY = `sp_Spec_SPC_Offline_${process}`
  const cached = specCache.get(CACHE_KEY)
  if (cached) return cached

  const result = await masterPool.request()
    .input('Process', sql.NVarChar(100), process)
    .execute('dbo.sp_Spec_SPC_Offline')

  const raw = result.recordsets
  let normalized

  if (raw.length === 5) {
    // Frige / Oven → [Types, Models, Machines, Spec, Specs]
    normalized = raw
  } else if (raw.length === 3) {
    // Weight → [Machines, Spec, Specs]
    normalized = [
      [],          // [0] Types
      [],          // [1] Models
      raw[0] ?? [], // [2] Machines
      raw[1] ?? [], // [3] Spec
      raw[2] ?? [], // [4] Specs
    ]
  } else if (raw.length === 2) {
    // Adh / Oil → [Spec, Specs]  (SP รู้จัก Adh/Oil โดยตรง ไม่มี Machines)
    normalized = [
      [],          // [0] Types
      [],          // [1] Models
      [],          // [2] Machines
      raw[0] ?? [], // [3] Spec
      raw[1] ?? [], // [4] Specs
    ]
  } else {
    normalized = raw
  }

  specCache.set(CACHE_KEY, normalized)
  return normalized
}

// ─── VALIDATION SCHEMAS ───────────────────────────────────────────────────────
const specUpdateSchema = z.object({
  MaxVal: z.number({ invalid_type_error: 'MaxVal must be a number' }).optional(),
  MinVal: z.number({ invalid_type_error: 'MinVal must be a number' }).optional(),
  // WHY: UCL/CL/LCL nullable เพราะ Oven ไม่มีใน DB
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
  // WHY: เพิ่ม Adh/Oil เพราะ WeightPage ส่ง process=Adh หรือ Oil ตอน PUT
  process: z.enum(['Oven', 'Frige', 'Weight', 'Adh', 'Oil'], {
    errorMap: () => ({ message: `process must be one of: ${ALL_SPEC_PROCESSES.join(', ')}` }),
  }),
})

// ─── SECTION 1: FILTER DROPDOWNS ─────────────────────────────────────────────

// GET /api/offline/filters/types?process=Oven
router.get('/filters/types', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)

  // WHY: เปลี่ยนเป็น ALL_SPEC_PROCESSES
  // Adh/Oil จะได้ [] กลับไปเพราะ recordsets[0] = [] จาก normalize
  // ไม่ return 400 เพราะ frontend อาจถามได้และรับ empty array ได้
  if (!ALL_SPEC_PROCESSES.includes(process))
    return res.status(400).json({
      success: false,
      message: `process must be one of: ${ALL_SPEC_PROCESSES.join(', ')}`,
    })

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

  // WHY: เปลี่ยนเป็น ALL_SPEC_PROCESSES
  // Adh/Oil จะได้ [] กลับไปเพราะ recordsets[1] = [] จาก normalize
  if (!ALL_SPEC_PROCESSES.includes(process))
    return res.status(400).json({
      success: false,
      message: `process must be one of: ${ALL_SPEC_PROCESSES.join(', ')}`,
    })

  try {
    logAudit(req, 'GET_OFFLINE_FILTERS_MODELS', `process: ${process}, typeId: ${typeId ?? 'all'}`)
    const recordsets = await getOfflineRecordsets(process)
    let rows = recordsets[1] ?? []
    if (typeId) rows = rows.filter(r => r.ModelTypeID === typeId)

    const data = deduplicateByKey(rows, 'ModelCoreID', r => ({
      ModelTypeID: r.ModelTypeID,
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

  // WHY: เปลี่ยนเป็น ALL_SPEC_PROCESSES
  // Adh/Oil มี Machines recordset (index 2 หลัง normalize) → ต้องดึงได้
  if (!ALL_SPEC_PROCESSES.includes(process))
    return res.status(400).json({
      success: false,
      message: `process must be one of: ${ALL_SPEC_PROCESSES.join(', ')}`,
    })

  try {
    logAudit(req, 'GET_OFFLINE_FILTERS_MACHINES', `process: ${process}`)
    const recordsets = await getOfflineRecordsets(process)
    const data = (recordsets[2] ?? []).map(r => ({
      SpecOfflineID: r.ID,
      ModelCoreID: r.ModelCoreID,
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

  if (!ALL_SPEC_PROCESSES.includes(process))
    return res.status(400).json({
      success: false,
      message: `process must be one of: ${ALL_SPEC_PROCESSES.join(', ')}`,
    })
  if (!specId)
    return res.status(400).json({ success: false, message: 'specId required (must be a valid number)' })

  try {
    logAudit(req, 'GET_OFFLINE_SPEC', `process: ${process}, specId: ${specId}`)
    // WHY: ส่ง process ตรงๆ — ไม่ต้องแปลง Adh/Oil → Weight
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
        UCL: raw.UCL ?? null,
        CL: raw.CL ?? raw['I-CL'] ?? null,
        LCL: raw.LCL ?? null,
        MinVal: raw.Min,
        I_Max: raw['I-Max'] ?? null,
        I_Min: raw['I-Min'] ?? null,
        MR_Max: raw['MR-Max'] ?? null,
        MR_CL: raw['MR-CL'] ?? null,
        MR_Min: raw['MR-Min'] ?? null,
        R_UCL: raw['R-UCL'] ?? null,
        R_CL: raw['R-CL'] ?? null,
        R_LCL: raw['R-LCL'] ?? null,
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

  if (!ALL_SPEC_PROCESSES.includes(process))
    return res.status(400).json({
      success: false,
      message: `process must be one of: ${ALL_SPEC_PROCESSES.join(', ')}`,
    })

  try {
    logAudit(req, 'GET_OFFLINE_SPECS', `process: ${process}`)
    // WHY: ส่ง process ตรงๆ — SP รู้จัก Adh/Oil/Weight/Oven/Frige ทั้งหมด
    const recordsets = await getOfflineRecordsets(process)

    // console.log(`[specs] process=${process} recordsets.length=${recordsets.length}`)
    // console.log(`[specs] recordsets[4] length=${recordsets[4]?.length ?? 'undefined'}`)
    // console.log(`[specs] first row keys:`, recordsets[4]?.[0] ? Object.keys(recordsets[4][0]) : 'empty')

    const data = (recordsets[4] ?? []).map(r => ({
      SpecOfflineID: r.ID,
      Type: r.Type,
      ModelCoreName: r.ModelCoreName ?? r.ModelName ?? r.Model ?? null,
      ProcessName: r.ProcessName,
      Machine: r.Machine,
      MaxVal: r.Max,
      UCL: r.UCL ?? null,
      CL: r.CL ?? r['I-CL'] ?? null,
      LCL: r.LCL ?? null,
      MinVal: r.Min,
      I_Max: r['I-Max'] ?? null,
      I_Min: r['I-Min'] ?? null,
      MR_Max: r['MR-Max'] ?? null,
      MR_CL: r['MR-CL'] ?? null,   // ← เพิ่ม
      MR_Min: r['MR-Min'] ?? null,
      R_UCL: r['R-UCL'] ?? null,
      R_CL: r['R-CL'] ?? null,
      R_LCL: r['R-LCL'] ?? null,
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

  const parsed = specUpdateSchema.safeParse(req.body)
  if (!parsed.success) {
    const message = parsed.error.errors.map(e => e.message).join(', ')
    return res.status(400).json({ success: false, message })
  }

  const body = parsed.data
  const userId = getUserId(req)

  if (body.MaxVal !== undefined && body.MinVal !== undefined && body.MinVal >= body.MaxVal)
    return res.status(422).json({ success: false, message: 'MinVal must be less than MaxVal' })

  // WHY: skip UCL/CL/LCL order check ถ้า null (Oven ไม่มี control limits)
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
      .input('NewLCL', sql.Decimal(6, 3), body.LCL ?? null)
      .input('NewR_UCL', sql.Decimal(6, 3), body.R_UCL ?? null)
      .input('NewR_LCL', sql.NVarChar(3), body.R_LCL != null ? String(body.R_LCL) : null)
      .input('NewUnit', sql.NVarChar(5), body.Unit ?? null)
      .input('NewFrequency', sql.NVarChar(50), body.Frequency ?? null)
      .input('Reason', sql.NVarChar(sql.MAX), body.Reason ?? null)
      .input('UpdateDate', sql.DateTime2(0), new Date())
      .input('UpdateBy', sql.Int, userId)
      .execute('dbo.sp_Spec_SPC_Offline_Config_Update')

    // WHY: clear cache ตาม process ที่แก้
    // Adh/Oil share SP เดียวกับ Weight → ต้อง clear ทั้งคู่
    specCache.delete(`sp_Spec_SPC_Offline_${body.process}`)

    if (body.process === 'Adh' || body.process === 'Oil') {
      // WHY: Adh/Oil ใช้ SP เดียวกับ Weight
      // แก้ Adh → Weight SP data เปลี่ยน → clear Weight cache ด้วย
      specCache.delete('sp_Spec_SPC_Offline_Weight')
    } else if (body.process === 'Weight') {
      // WHY: แก้ Weight → Adh และ Oil ที่ใช้ SP เดียวกันก็เปลี่ยนด้วย
      specCache.delete('sp_Spec_SPC_Offline_Adh')
      specCache.delete('sp_Spec_SPC_Offline_Oil')
    }

    const row = result.recordset?.[0] ?? null
    return res.json({ success: true, data: row })
  } catch (err) {
    if (err?.number === 50000 || err?.message?.includes('not found'))
      return res.status(404).json({ success: false, message: err.message })
    handleServerError(res, err, `PUT /offline/spec/${specId}`)
  }
})

// ─── SECTION 3b: DATA CRUD (Fake only) ───────────────────────────────────────

// POST /api/offline/data
router.post('/data', requireAdmin, async (req, res) => {
  const { process, specId, dateTime, shift, lotMO, head, x1, x2, x3, x4, x5, avg, value } = req.body

  const avgOrValue = avg ?? value

  // อย่างน้อยต้องมีค่าใดค่าหนึ่ง
  if (!process || !specId || !dateTime || (avg == null && value == null && x1 == null))
    return res.status(400).json({ success: false, message: 'process, specId, dateTime, and at least one value/avg/x1 required' })

  if (!DATA_PROCESSES.includes(process))
    return res.status(400).json({
      success: false,
      message: `process must be one of: ${DATA_PROCESSES.join(', ')}`,
    })

  try {
    logAudit(req, 'POST_OFFLINE_DATA', `process: ${process}, specId: ${specId}`)

    const result = await qcPool.request()
      .input('Process', sql.NVarChar(50), process)
      .input('DateTime', sql.NVarChar(30), dateTime)
      .input('LotMO', sql.NVarChar(100), lotMO ?? null)
      .input('Shift', sql.NVarChar(3), shift ?? null)
      .input('SpecOfflineID', sql.Int, specId)
      .input('Head', sql.NVarChar(3), head ?? null)
      .input('X1', sql.Decimal(7, 4), x1 != null ? Number(x1) : null)
      .input('X2', sql.Decimal(7, 4), x2 != null ? Number(x2) : null)
      .input('X3', sql.Decimal(7, 4), x3 != null ? Number(x3) : null)
      .input('X4', sql.Decimal(7, 4), x4 != null ? Number(x4) : null)
      .input('X5', sql.Decimal(7, 4), x5 != null ? Number(x5) : null)
      .input('AvgOrValue', sql.Decimal(7, 4), Number(avgOrValue))
      .execute('dbo.sp_SPC_Offline_Data_F_Insert')

    const row = result.recordset?.[0] ?? null
    res.status(201).json({ success: true, data: row })
  } catch (err) {
    if (err?.message?.includes('Could not find stored procedure') && err?.message?.includes('sp_SPC_Offline_Data_F_Insert')) {
      return res.status(501).json({
        success: false,
        message: 'sp_SPC_Offline_Data_F_Insert not found — SP ยังไม่ได้สร้าง',
      })
    }
    handleServerError(res, err, 'POST /offline/data')
  }
})

// PUT /api/offline/data/:id
router.put('/data/:id', requireAdmin, async (req, res) => {
  const recordId = sanitizeNumber(req.params.id, 1, 99999999)
  if (!recordId)
    return res.status(400).json({ success: false, message: 'Invalid record ID' })

  const { process, head, x1, x2, x3, x4, x5, avg, value } = req.body

  if (!process || !DATA_PROCESSES.includes(process))
    return res.status(400).json({
      success: false,
      message: `process required and must be one of: ${DATA_PROCESSES.join(', ')}`,
    })

  // อย่างน้อยต้องมีค่าใดค่าหนึ่ง
  if (avg === undefined && value === undefined && x1 === undefined)
    return res.status(400).json({ success: false, message: 'At least one of avg, value, x1-x5 required' })

  try {
    logAudit(req, 'PUT_OFFLINE_DATA', `id: ${recordId}, process: ${process}`)

    const result = await qcPool.request()
      .input('ID', sql.Int, recordId)
      .input('Process', sql.NVarChar(50), process)
      .input('Head', sql.NVarChar(50), head ?? null)
      .input('X1', sql.Decimal(7, 4), x1 != null ? Number(x1) : null)
      .input('X2', sql.Decimal(7, 4), x2 != null ? Number(x2) : null)
      .input('X3', sql.Decimal(7, 4), x3 != null ? Number(x3) : null)
      .input('X4', sql.Decimal(7, 4), x4 != null ? Number(x4) : null)
      .input('X5', sql.Decimal(7, 4), x5 != null ? Number(x5) : null)
      .input('Avg', sql.Decimal(7, 4), avg != null ? Number(avg) : null)
      .input('Value', sql.Decimal(7, 4), value != null ? Number(value) : null)
      .execute('dbo.sp_SPC_Offline_Data_F_Update')

    if (!result.recordset?.length)
      return res.status(404).json({ success: false, message: 'Record not found' })

    res.json({ success: true, data: result.recordset[0] })
  } catch (err) {
    handleServerError(res, err, `PUT /offline/data/${recordId}`)
  }
})

// DELETE /api/offline/data/:id
router.delete('/data/:id', requireAdmin, async (req, res) => {
  const recordId = sanitizeNumber(req.params.id, 1, 99999999)
  if (!recordId)
    return res.status(400).json({ success: false, message: 'Invalid record ID' })

  try {
    logAudit(req, 'DELETE_OFFLINE_DATA', `id: ${recordId}`)

    await qcPool.request()
      .input('ID', sql.Int, recordId)
      .execute('dbo.sp_SPC_Offline_Data_F_Delete')

    res.json({ success: true, message: 'Deleted successfully' })
  } catch (err) {
    handleServerError(res, err, `DELETE /offline/data/${recordId}`)
  }
})

// ─── SECTION 3: DATA ──────────────────────────────────────────────────────────

// WHY: แยก adapter function ออกมาจาก .map() ใน handler
// SP แต่ละ process คืน column ชื่อต่างกัน (Avg vs Value)
// TODO: แก้ SP ให้คืน column ชื่อเดียวกันทุก process แล้วลบ adapter นี้
function normalizeDataRow(s) {
  return {
    id: s.ID ?? s.id ?? null,
    dateTime: s.DateTime ?? s.dateTime ?? null,
    lotMOID: s.LotMOID ?? s.lotMOID ?? null,
    lotMO: s.LotMO ?? s.lotMO ?? s.Lot ?? s.lot ?? null,
    shift: s.Shift ?? s.shift ?? null,
    specOfflineID: s.SpecOfflineID ?? s.specOfflineID ?? null,
    head: s.Head ?? s.head ?? null,
    x1: s.X1 ?? s.x1 ?? null,
    x2: s.X2 ?? s.x2 ?? null,
    x3: s.X3 ?? s.x3 ?? null,
    x4: s.X4 ?? s.x4 ?? null,
    x5: s.X5 ?? s.x5 ?? null,
    avg: s.Avg ?? s.avg ?? s.Value ?? s.value ?? s.Temp ?? s.temp ?? s.Temperature ?? s.temperature ?? null,
  }
}

// GET /api/offline/data?process=Weight&specId=1&startDate=2026-03-01&endDate=2026-03-31
router.get('/data', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  const specId = sanitizeNumber(req.query.specId, 1, 99999)
  const monthlyOrDaily = req.query.monthlyOrDaily
    ? sanitizeString(req.query.monthlyOrDaily, 50)
    : null
  const startDate = req.query.startDate ? sanitizeString(req.query.startDate, 10) : null
  const endDate = req.query.endDate ? sanitizeString(req.query.endDate, 10) : null
  const month = req.query.month ? sanitizeNumber(req.query.month, 1, 12) : null
  const year = req.query.year ? sanitizeNumber(req.query.year, 2000, 2100) : null
  const shift = req.query.shift ? sanitizeString(req.query.shift, 10) : null
  const head = req.query.head ? sanitizeString(req.query.head, 50) : null
  const useReal = req.query.useReal === 'true'
  const model = req.query.model ? sanitizeString(req.query.model, 100) : null

  // ─── VALIDATION ─────────────────────────────────────────────────────────────

  if (!DATA_PROCESSES.includes(process))
    return res.status(400).json({
      success: false,
      message: `process must be one of: ${DATA_PROCESSES.join(', ')}`,
    })

  if (!specId)
    return res.status(400).json({ success: false, message: 'specId required' })

  if (startDate && !isValidDate(startDate))
    return res.status(400).json({ success: false, message: 'Invalid startDate format. Use YYYY-MM-DD' })
  if (endDate && !isValidDate(endDate))
    return res.status(400).json({ success: false, message: 'Invalid endDate format. Use YYYY-MM-DD' })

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

  // Adh / Oil (Weight sub-process) → ต้องมี month + year
  if (process === 'Adh' || process === 'Oil') {
    if (!month || !year)
      return res.status(400).json({
        success: false,
        message: 'month and year required for Adh/Oil process',
      })
  }

  // Oven → แยก validation ตาม useReal และ monthlyOrDaily
  if (process === 'Oven') {
    if (!monthlyOrDaily || !['Daily', 'Monthly'].includes(monthlyOrDaily))
      return res.status(400).json({
        success: false,
        message: 'monthlyOrDaily required for Oven: "Daily" or "Monthly"',
      })

    if (useReal) {
      if (monthlyOrDaily === 'Monthly' && (!month || !year))
        return res.status(400).json({
          success: false,
          message: 'month and year required for Oven Monthly real data',
        })
      if (monthlyOrDaily === 'Daily' && (!startDate || !endDate))
        return res.status(400).json({
          success: false,
          message: 'startDate and endDate required for Oven Daily real data',
        })
    } else {
      if (monthlyOrDaily === 'Monthly' && (!month || !year))
        return res.status(400).json({
          success: false,
          message: 'month and year required for Oven Monthly fake data',
        })
      if (monthlyOrDaily === 'Daily' && (!startDate || !endDate))
        return res.status(400).json({
          success: false,
          message: 'startDate and endDate required for Oven Daily fake data',
        })
    }
  }

  // Permission check สำหรับ real data
  if (useReal && !['admin', 'supervisor'].includes(req.auth?.role))
    return res.status(403).json({ success: false, message: 'Permission denied for real data.' })

  try {
    logAudit(
      req, 'GET_OFFLINE_DATA',
      `process: ${process}, specId: ${specId}, ` +
      `mode: ${monthlyOrDaily ?? 'n/a'}, ` +
      `date: ${startDate ?? `${month}/${year}`}~${endDate ?? ''}, ` +
      `shift: ${shift ?? 'all'}, head: ${head ?? 'all'}, ` +
      `useReal: ${useReal}`
    )

    let result
    if (useReal) {
      if (process === 'Oven') {
        result = await qcPool.request()
          .input('MonthlyOrDaily', sql.NVarChar(50), monthlyOrDaily)
          .input('Month', sql.Int, month ?? null)
          .input('Year', sql.Int, year ?? null)
          .input('StartDate', sql.DateTime, startDate ? new Date(startDate) : null)
          .input('EndDate', sql.DateTime, endDate ? new Date(endDate) : null)
          .input('SpecOfflineID', sql.Int, specId)
          .execute('dbo.sp_SPC_Offline_Data_R_Oven_Get')

      } else if (process === 'Oil') {
        result = await qcPool.request()
          .input('SpecOfflineID', sql.Int, specId)
          .input('Month', sql.Int, month)
          .input('Year', sql.Int, year)
          .input('Head', sql.NVarChar(50), head ?? null)
          .execute('dbo.sp_SPC_Offline_Data_R_Oil_Get')

        // console.log('[R_Oil_Get] rowCount:', result.recordset?.length)
        // console.log('[R_Oil_Get] first row keys:', result.recordset?.[0] ? Object.keys(result.recordset[0]) : 'empty')
        // console.log('[R_Oil_Get] first row:', result.recordset?.[0])

      } else if (process === 'Frige') {
        result = await qcPool.request()
          .input('MonthlyOrDaily', sql.NVarChar(50), monthlyOrDaily ?? null)
          .input('Month', sql.Int, month ?? null)
          .input('Year', sql.Int, year ?? null)
          .input('StartDate', sql.DateTime, startDate ? new Date(startDate) : null)
          .input('EndDate', sql.DateTime, endDate ? new Date(endDate) : null)
          .execute('dbo.sp_SPC_Offline_Data_R_Freezer_Get')

      } else if (process === 'Adh') {
        if (!model) return res.status(400).json({ success: false, message: 'model required for Adh real data' })

        result = await qcPool.request()
          .input('Model', sql.NVarChar(100), model)
          .input('Month', sql.Int, month)
          .input('Year', sql.Int, year)
          .execute('dbo.sp_SPC_Offline_Data_R_ADH_Get')

        result.recordset = result.recordset.filter(r =>
          new RegExp(`^${model}[LR]?$`).test(r.Model ?? '') &&
          r.Value != null &&
          r.Value !== 0 &&
          r.Lot !== 'NP'
        )
      }

    } else {
      // Fake Data
      result = await qcPool.request()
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
    }

    // WHY: ไม่ใช้ pagination — ข้อมูล offline ถูก scope โดย month/date/shift อยู่แล้ว
    // volume ต่อ query ไม่มากพอที่จะต้อง paginate (ไม่เกิน ~500 records/เดือน)
    // การ paginate ทำให้ record ใหม่ที่เพิ่ง insert ถูกตัดออกจาก result → Chart ไม่อัพเดท
    const data = result.recordset.map(r => normalizeDataRow(serializeRow(r)))

    res.json({
      success: true,
      data,
      isReal: useReal,
      count: data.length,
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
  res.json({
    success: true,
    data: {
      size: specCache._store.size,
      keys: Array.from(specCache._store.keys()),
      ttlMs: specCache._store.size > 0
        ? Math.max(0, [...specCache._store.values()][0].expiresAt - Date.now())
        : 0,
    },
  })
})

module.exports = router