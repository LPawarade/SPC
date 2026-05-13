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
} = require('../lib/utils')

// ─── MIDDLEWARE ───────────────────────────────────────────────────────────────
router.use(attachAuth)

// ─── VALID PROCESS KEYWORDS ───────────────────────────────────────────────────
const SPEC_PROCESSES = ['Oven', 'Frige', 'Weight']
const DATA_PROCESSES = ['Frige', 'Adh', 'Oil', 'Oven']
const ALL_SPEC_PROCESSES = ['Oven', 'Frige', 'Weight', 'Adh', 'Oil']

// ─── GET OFFLINE RECORDSETS ───────────────────────────────────────────────────
// WHY: ไม่ใช้ cache แล้ว — ต้องการให้ข้อมูลอัพเดททันทีเมื่อมีการแก้ไขจาก SP
async function getOfflineRecordsets(process) {
  const result = await masterPool.request()
    .input('Process', sql.NVarChar(100), process)  // ← ส่ง process ตรงๆ
    .execute('dbo.sp_Spec_SPC_Offline')

  const raw = result.recordsets
  //console.log(`[${process}] dbProcess="${dbProcess}" raw.length=${raw.length}`)
  raw.forEach((rs, i) => {
    console.log(`  rs[${i}] rows=${rs.length}`, rs[0] ?? '(empty)')
  })

  let normalized

  if (raw.length === 5) {
    // Frige / Oven / Adh / Oil → [Types, Models, Machines, Spec, Specs]
    normalized = raw
  } else if (raw.length === 4) {
    // (New SP) → [Models, Machines, Spec, Specs]
    normalized = [
      [],           // [0] Types
      raw[0] ?? [], // [1] Models
      raw[1] ?? [], // [2] Machines
      raw[2] ?? [], // [3] Spec
      raw[3] ?? [], // [4] Specs
    ]
  } else if (raw.length === 3) {
    // (Old SP) → [Machines, Spec, Specs]
    normalized = [
      [],           // [0] Types
      [],           // [1] Models
      raw[0] ?? [], // [2] Machines
      raw[1] ?? [], // [3] Spec
      raw[2] ?? [], // [4] Specs
    ]
  } else if (raw.length === 2) {
    // Frige/Oven SP version เก่า → [Types, Models] เท่านั้น
    // ยังไม่มี Machines, Spec, Specs
    normalized = [
      raw[0] ?? [], // [0] Types
      raw[1] ?? [], // [1] Models
      [],           // [2] Machines
      [],           // [3] Spec
      [],           // [4] Specs
    ]
  } else {
    normalized = raw
  }

  return normalized
}

// ─── SPEC ROW MAPPER ──────────────────────────────────────────────────────────
// WHY: แต่ละ process มี column ต่างกัน
//   Oven  → [I-Max], [I-Min], [MR-Max], [MR-Min]   (ไม่มี UCL/CL/LCL)
//   Frige → UCL, CL, LCL, [I-Max], [I-Min], [MR-Max], [MR-Min]
//   Adh   → [I-Max]=[UCL alias], [I-CL]=[CL alias], [I-Min]=[LCL alias], [MR-Max], [MR-CL], [MR-Min]
//   Oil   → UCL, CL, LCL, [R-UCL], [R-CL], [R-LCL]
function mapSpecRow(r, process) {
  if (!r) return {}
  return {
    SpecOfflineID: r.SpecOfflineID ?? r.ID ?? null,
    FullModelID: r.FullModelID ?? null,
    ProcessName: r.ProcessName ?? null,
    ProcessID: r.ProcessID ?? r.Process_ID ?? null,
    MaxVal: r.Max ?? r.MaxVal ?? null,
    MinVal: r.Min ?? r.MinVal ?? null,
    Unit: r.Unit ?? null,
    Frequency: r.Frequency ?? null,

    UCL: r.UCL ?? null,
    CL: r.CL ?? r['I-CL'] ?? null,
    LCL: r.LCL ?? null,

    I_Max: r['I-Max'] ?? r.I_Max ?? null,
    I_CL: r['I-CL'] ?? r.I_CL ?? null,
    I_Min: r['I-Min'] ?? r.I_Min ?? null,

    MR_Max: r['MR-Max'] ?? r.MR_Max ?? null,
    MR_CL: r['MR-CL'] ?? r.MR_CL ?? null,
    MR_Min: r['MR-Min'] ?? r.MR_Min ?? null,

    R_UCL: r['R-UCL'] ?? r.R_UCL ?? null,
    R_CL: r['R-CL'] ?? r.R_CL ?? null,
    R_LCL: r['R-LCL'] ?? r.R_LCL ?? null,
  }
}
// ─── VALIDATION SCHEMAS ───────────────────────────────────────────────────────
const specUpdateSchema = z.object({
  MaxVal: z.number({ invalid_type_error: 'MaxVal must be a number' }).optional(),
  MinVal: z.number({ invalid_type_error: 'MinVal must be a number' }).optional(),
  // WHY: UCL/CL/LCL nullable เพราะ Oven ไม่มีใน DB
  UCL: z.number({ invalid_type_error: 'UCL must be a number' }).nullable().optional(),
  CL: z.number({ invalid_type_error: 'CL must be a number' }).nullable().optional(),
  LCL: z.number({ invalid_type_error: 'LCL must be a number' }).nullable().optional(),
  // WHY: I_Max/I_CL/I_Min สำหรับ Adh (I-MR chart) และ Oven/Frige
  I_Max: z.number({ invalid_type_error: 'I_Max must be a number' }).nullable().optional(),
  I_CL: z.number({ invalid_type_error: 'I_CL must be a number' }).nullable().optional(),
  I_Min: z.number({ invalid_type_error: 'I_Min must be a number' }).nullable().optional(),
  // WHY: MR_Max/MR_CL/MR_Min สำหรับ Adh/Oven/Frige
  MR_Max: z.number({ invalid_type_error: 'MR_Max must be a number' }).nullable().optional(),
  MR_CL: z.number({ invalid_type_error: 'MR_CL must be a number' }).nullable().optional(),
  MR_Min: z.number({ invalid_type_error: 'MR_Min must be a number' }).nullable().optional(),
  R_UCL: z.number({ invalid_type_error: 'R_UCL must be a number' }).nullable().optional(),
  R_CL: z.number({ invalid_type_error: 'R_CL must be a number' }).nullable().optional(),
  R_LCL: z.number({ invalid_type_error: 'R_LCL must be a number' }).nullable().optional(),
  Unit: z.string().max(5).nullable().optional(),
  Frequency: z.string().max(50).nullable().optional(),
  Reason: z.string().min(1, 'Reason for change is required').max(2000),
  process: z.enum(['Oven', 'Frige', 'Weight', 'Adh', 'Oil'], {
    errorMap: () => ({ message: `process must be one of: ${ALL_SPEC_PROCESSES.join(', ')}` }),
  }),
})

// ─── SECTION 1: FILTER DROPDOWNS ─────────────────────────────────────────────

// GET /api/offline/filters/types?process=Oven
router.get('/filters/types', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)

  if (!ALL_SPEC_PROCESSES.includes(process))
    return res.status(400).json({
      success: false,
      message: `process must be one of: ${ALL_SPEC_PROCESSES.join(', ')}`,
    })

  try {
    logAudit(req, 'GET_OFFLINE_FILTERS_TYPES', `process: ${process}`)
    const recordsets = await getOfflineRecordsets(process)
    // ลบ console.log ที่ใช้ raw ออก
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

    // WHY: dedup ด้วย FullModelID แทน ModelCoreID
    // เพราะ ModelCoreID เหมือนกันระหว่าง L/R variant (เช่น X2689L และ X2689R)
    // ถ้า dedup ด้วย ModelCoreID จะเหลือแค่ตัวเดียว ทำให้ L หรือ R หายไป
    const mappedRows = rows.map(r => ({
      ...r,
      DedupKey: r.FullModelID ?? r.FullModelName ?? r.ModelCoreName ?? r.ModelName ?? r.Model ?? r.ModelCoreID
    }))

    const data = deduplicateByKey(mappedRows, 'DedupKey', r => ({
      FullModelID: r.FullModelID ?? null,
      ModelTypeID: r.ModelTypeID,
      ModelCoreID: r.ModelCoreID,
      FullModelName: r.FullModelName ?? r.ModelCoreName ?? r.ModelName ?? r.Model ?? null,
    }))

    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /offline/filters/models')
  }
})

// GET /api/offline/filters/machines?process=Oven
router.get('/filters/machines', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)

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
      ProcessID: r.ProcessID,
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
    const recordsets = await getOfflineRecordsets(process)
    const raw = (recordsets[3] ?? []).find(r => r.ID === specId)
    if (!raw)
      return res.status(404).json({ success: false, message: 'Spec not found' })

    res.json({
      success: true,
      data: mapSpecRow(raw, process),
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
    const recordsets = await getOfflineRecordsets(process)

    const data = (recordsets[4] ?? []).map(r => ({
      ...mapSpecRow(r, process),
      // WHY: Specs (rs[4]) มี column เพิ่มที่ Spec (rs[3]) ไม่มี
      Type: r.Type ?? null,
      ModelCoreName: r.FullModelName ?? r.ModelCoreName ?? r.ModelName ?? r.Model ?? null,
      Machine: r.Machine ?? null,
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

  // Convert empty strings to null before validation so optional/nullable number fields accept them
  const processedBody = { ...req.body }
  for (const key in processedBody) {
    if (processedBody[key] === '') processedBody[key] = null
  }

  // WHY: ถ้าค่าเป็น 0 หรือ '0' ให้แปลงเป็น null ไปเลย เพื่อแก้ปัญหาหน้าบ้านส่ง 0 มาแล้วติด validation
  if (processedBody.R_UCL === 0 || processedBody.R_UCL === '0') processedBody.R_UCL = null;
  if (processedBody.R_CL === 0 || processedBody.R_CL === '0') processedBody.R_CL = null;
  if (processedBody.R_LCL === 0 || processedBody.R_LCL === '0') processedBody.R_LCL = null;

  if (processedBody.I_Max === 0 || processedBody.I_Max === '0') processedBody.I_Max = null;
  if (processedBody.I_CL === 0 || processedBody.I_CL === '0') processedBody.I_CL = null;
  if (processedBody.I_Min === 0 || processedBody.I_Min === '0') processedBody.I_Min = null;

  if (processedBody.MR_Max === 0 || processedBody.MR_Max === '0') processedBody.MR_Max = null;
  if (processedBody.MR_CL === 0 || processedBody.MR_CL === '0') processedBody.MR_CL = null;
  if (processedBody.MR_Min === 0 || processedBody.MR_Min === '0') processedBody.MR_Min = null;

  const parsed = specUpdateSchema.safeParse(processedBody)
  if (!parsed.success) {
    const issues = parsed.error?.issues || parsed.error?.errors || []
    const message = issues.map(e => e.message).join(', ') || parsed.error?.message || 'Validation failed'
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

  // WHY: ไม่ต้องเช็ค R_UCL <= 0 แล้ว เพราะถ้าส่ง 0 มา มันจะโดนแปลงเป็น null ก่อนแล้ว

  try {
    logAudit(req, 'PUT_OFFLINE_SPEC_CONFIG', `specId: ${specId}, process: ${body.process}, reason: ${body.Reason}`)

    const result = await masterPool.request()
      .input('SpecOfflineID', sql.Int, specId)
      .input('NewMax', sql.Decimal(6, 3), body.MaxVal ?? null)
      .input('NewMin', sql.Decimal(6, 3), body.MinVal ?? null)
      .input('NewUCL', sql.Decimal(6, 3), body.UCL ?? body.I_Max ?? null)
      .input('NewLCL', sql.Decimal(6, 3), body.LCL ?? body.I_Min ?? null)
      .input('NewR_UCL', sql.Decimal(6, 3), body.R_UCL ?? body.MR_Max ?? null)
      .input('NewR_LCL', sql.Decimal(6, 3), body.R_LCL ?? body.MR_Min ?? null)
      .input('NewUnit', sql.NVarChar(sql.MAX), body.Unit ?? null)
      .input('NewFrequency', sql.NVarChar(sql.MAX), body.Frequency ?? null)
      .input('Reason', sql.NVarChar(sql.MAX), body.Reason ?? null)
      .input('UpdateDate', sql.DateTime2(0), new Date())
      .input('UpdateBy', sql.Int, userId)
      .execute('dbo.sp_Spec_SPC_Offline_Config_Update')

    // WHY: ไม่ต้อง clear cache แล้ว — ไม่ใช้ cache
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
  const { process, specId, processId, dateTime, shift, lotMO, fullModelId, head, x1, x2, x3, x4, x5, avg, value } = req.body

  console.log(`[DEBUG] POST /offline/data - process: ${process}, specId: ${specId}, processId: ${processId}`)

  const avgOrValue = avg ?? value
  // WHY: NP (No Process) ไม่ต้องมีค่า — แค่ date/time/lotMO=NP ก็ insert ได้
  const lot = (lotMO ?? '').trim()
  const isNP = lot.toUpperCase() === 'NP'
  const hasLot = lot.length > 0

  if (!process || !specId || !dateTime || (!hasLot && avg == null && value == null && x1 == null))
    return res.status(400).json({ success: false, message: 'process, specId, dateTime, and at least one value/avg/x1 required (or a Lot name)' })

  if (!DATA_PROCESSES.includes(process))
    return res.status(400).json({
      success: false,
      message: `process must be one of: ${DATA_PROCESSES.join(', ')}`,
    })

  try {
    logAudit(req, 'POST_OFFLINE_DATA', `process: ${process}, specId: ${specId}`)

    const result = await qcPool.request()
      .input('DateTime', sql.DateTime2, dateTime)
      .input('ProcessID', sql.Int, processId ?? null)
      .input('Process', sql.NVarChar(50), process)
      .input('LotMO', sql.NVarChar(100), lotMO ?? null)
      .input('Shift', sql.NVarChar(3), shift ?? null)
      .input('SpecOfflineID', sql.Int, specId)
      .input('FullModelID', sql.Int, fullModelId ?? null)
      .input('Head', sql.NVarChar(3), head ?? null)
      .input('X1', sql.Decimal(7, 4), x1 != null ? Number(x1) : null)
      .input('X2', sql.Decimal(7, 4), x2 != null ? Number(x2) : null)
      .input('X3', sql.Decimal(7, 4), x3 != null ? Number(x3) : null)
      .input('X4', sql.Decimal(7, 4), x4 != null ? Number(x4) : null)
      .input('X5', sql.Decimal(7, 4), x5 != null ? Number(x5) : null)
      // WHY: ถ้าไม่มีค่า Avg/Value (เช่น lotMO=NP หรือแค่ใส่ชื่อ Lot) → ส่ง null
      .input('AvgOrValue', sql.Decimal(7, 4), avgOrValue != null ? Number(avgOrValue) : null)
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

  const { process, processId, fullModelId, head, x1, x2, x3, x4, x5, avg, value, lotMO, dateTime, shift } = req.body
  console.log(`[DEBUG] PUT /offline/data/${recordId} - processId: ${processId}`)

  if (!process || !DATA_PROCESSES.includes(process))
    return res.status(400).json({
      success: false,
      message: `process required and must be one of: ${DATA_PROCESSES.join(', ')}`,
    })

  if (avg === undefined && value === undefined && x1 === undefined && lotMO === undefined)
    return res.status(400).json({ success: false, message: 'At least one of avg, value, x1-x5, or lotMO required' })

  try {
    logAudit(req, 'PUT_OFFLINE_DATA', `id: ${recordId}, process: ${process}`)

    const result = await qcPool.request()
      .input('ID', sql.Int, recordId)
      .input('Process', sql.NVarChar(50), process)
      .input('ProcessID', sql.Int, processId ?? null)
      .input('DateTime', sql.DateTime2, dateTime ?? null)
      .input('Shift', sql.NVarChar(3), shift ?? null)
      .input('Head', sql.NVarChar(50), head ?? null)
      .input('LotMO', sql.NVarChar(100), lotMO ?? null)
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

function normalizeDataRow(r) {
  return {
    id: r.ID ?? null,
    specOfflineID: r.SpecOfflineID ?? r.SpecID ?? null,
    fullModelID: r.FullModelID ?? null,
    dateTime: r.DateTime ?? null,
    shift: r.Shift ?? null,
    lotMO: r.LotMO ?? r.Lot ?? null,
    lotMOID: r.LotMOID ?? null,
    head: r.Head ?? null,
    x1: r.X1 ?? null,
    x2: r.X2 ?? null,
    x3: r.X3 ?? null,
    x4: r.X4 ?? null,
    x5: r.X5 ?? null,
    avg: r.Avg ?? r.Value ?? r.Temp ?? r.Temperature ?? null,
    value: r.Value ?? r.Avg ?? r.Temp ?? r.Temperature ?? null,
  }
}

// GET /api/offline/data?process=Weight&specId=1&startDate=2026-03-01&endDate=2026-03-31
router.get('/data', async (req, res) => {
  const process = sanitizeString(req.query.process, 20)
  const specId = sanitizeNumber(req.query.specId, 1, 99999)
  const fullModelId = req.query.fullModelId ? sanitizeNumber(req.query.fullModelId, 1, 999999) : null
  const monthlyOrDaily = req.query.monthlyOrDaily ? sanitizeString(req.query.monthlyOrDaily, 50) : null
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

  if (process === 'Frige') {
    if (!monthlyOrDaily || !['Daily', 'Monthly'].includes(monthlyOrDaily))
      return res.status(400).json({ success: false, message: 'monthlyOrDaily required for Frige: "Daily" or "Monthly"' })
    if (monthlyOrDaily === 'Daily' && (!startDate || !endDate))
      return res.status(400).json({ success: false, message: 'startDate and endDate required for Frige Daily' })
    if (monthlyOrDaily === 'Monthly' && (!month || !year))
      return res.status(400).json({ success: false, message: 'month and year required for Frige Monthly' })
  }

  if (process === 'Adh' || process === 'Oil') {
    if (!month || !year)
      return res.status(400).json({ success: false, message: 'month and year required for Adh/Oil process' })
  }

  if (process === 'Oven') {
    if (!monthlyOrDaily || !['Daily', 'Monthly'].includes(monthlyOrDaily))
      return res.status(400).json({ success: false, message: 'monthlyOrDaily required for Oven: "Daily" or "Monthly"' })
    if (monthlyOrDaily === 'Monthly' && (!month || !year))
      return res.status(400).json({ success: false, message: 'month and year required for Oven Monthly' })
    if (monthlyOrDaily === 'Daily' && (!startDate || !endDate))
      return res.status(400).json({ success: false, message: 'startDate and endDate required for Oven Daily' })
  }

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
          .input('FullModelID', sql.Int, fullModelId ?? null)
          .execute('dbo.sp_SPC_Offline_Data_R_Oven_Get')

      } else if (process === 'Oil') {
        result = await qcPool.request()
          .input('SpecOfflineID', sql.Int, specId)
          .input('FullModelID', sql.Int, fullModelId ?? null)
          .input('Month', sql.Int, month)
          .input('Year', sql.Int, year)
          .input('Head', sql.NVarChar(50), head ?? null)
          .execute('dbo.sp_SPC_Offline_Data_R_Oil_Get')

        result.recordset = result.recordset.map(r => ({
          ...r,
          avg: r.Value || r.Avg,
          lotMO: r.Lot || r.LotMO,
          dateTime: r.DateTime
        }))

      } else if (process === 'Frige') {
        result = await qcPool.request()
          .input('MonthlyOrDaily', sql.NVarChar(50), monthlyOrDaily ?? null)
          .input('Month', sql.Int, month ?? null)
          .input('Year', sql.Int, year ?? null)
          .input('StartDate', sql.DateTime, startDate ? new Date(startDate) : null)
          .input('EndDate', sql.DateTime, endDate ? new Date(endDate) : null)
          .execute('dbo.sp_SPC_Offline_Data_R_Freezer_Get')

      } else if (process === 'Adh') {
        if (!model)
          return res.status(400).json({ success: false, message: 'model required for Adh real data' })

        result = await qcPool.request()
          .input('FullModelID', sql.Int, fullModelId ?? null)
          .input('Model', sql.NVarChar(100), model)
          .input('Month', sql.Int, month)
          .input('Year', sql.Int, year)
          .execute('dbo.sp_SPC_Offline_Data_R_ADH_Get')

        result.recordset = result.recordset
          .filter(r => r.Value != null && r.Value !== 0 && r.Lot !== 'NP')
          .map(r => ({
            ...r,
            avg: r.Value,
            lotMO: r.Lot,
            dateTime: r.DateTime
          }))
      }

    } else {
      // Fake Data
      result = await qcPool.request()
        .input('StartDate', sql.DateTime, startDate ? new Date(startDate) : null)
        .input('EndDate', sql.DateTime, endDate ? new Date(endDate) : null)
        .input('SpecOfflineID', sql.Int, specId)
        .input('FullModelID', sql.Int, fullModelId ?? null)
        .input('Process', sql.NVarChar(50), process)
        .input('MonthlyOrDaily', sql.NVarChar(50), monthlyOrDaily ?? null)
        .input('Month', sql.Int, month ?? null)
        .input('Year', sql.Int, year ?? null)
        .input('Shift', sql.NVarChar(10), shift ?? null)
        .input('Head', sql.NVarChar(50), head ?? null)
        .execute('dbo.sp_SPC_Offline_Data_F_Get')

      result.recordset = result.recordset.map(r => ({
        ...r,
        avg: r.Avg !== undefined ? r.Avg : r.Value,
        lotMO: r.LotMO !== undefined ? r.LotMO : r.Lot,
        dateTime: r.DateTime
      }))
    }

    // WHY: In case the Stored Procedure contains debug SELECTs, result.recordset might be the debug output.
    // We check all recordsets to find the one that actually contains data.
    let actualRecordset = result.recordset ?? []
    if (result.recordsets && result.recordsets.length > 1) {
      const dataRs = result.recordsets.find(rs => rs.length > 0 && (rs[0].DateTime !== undefined || rs[0].Value !== undefined || rs[0].Avg !== undefined || rs[0].Temp !== undefined))
      if (dataRs) actualRecordset = dataRs
    }

    if (actualRecordset.length > 0) {
      console.log('--- RAW SQL ROW ---', actualRecordset[0])
    }

    const data = actualRecordset.map(r => normalizeDataRow(serializeRow(r)))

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

module.exports = router