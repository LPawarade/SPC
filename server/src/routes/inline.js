// server/src/routes/inline.js
const express = require('express')
const router = express.Router()
const { z } = require('zod')
const jwt = require('jsonwebtoken') 
const { masterPool, qcPool, sql } = require('../db')

// SERVER SETUP & FALLBACKS
// ทำไมต้องดักตั้งค่า TZ ที่นี่?
// เหตุผล: mssql driver จะแปลง DateTime จาก DB โดยอิงตาม local time ของเครื่อง Server 
// ถ้าระบบไม่ได้ตั้งค่า TZ ไว้ (เช่น รันบน Docker ที่เป็น UTC) เวลาที่ดึงออกมาจะเพี้ยนทันที 7 ชั่วโมง
// การดักตั้งค่าไว้ที่ระดับ Process ถือเป็นการตัดไฟแต่ต้นลม ไม่ต้องไปเขียนชดเชยเวลาในทุกๆ Endpoint
if (!process.env.TZ) {
  process.env.TZ = 'Asia/Bangkok'
}

// ทำไมต้องมีฟังก์ชันนี้แยกออกมา?
// เหตุผล: Error จาก SQL Server มักจะแนบชื่อ Table, Column หรือโครงสร้าง DB มาด้วย
// หากเราโยน err.message กลับไปให้ Client ตรงๆ ในโหมด Production เท่ากับเรากำลังแจกแผนผัง DB ให้ Hacker
// ฟังก์ชันนี้จึงมีหน้าที่ "ซ่อน" ความลับพวกนี้ไว้ และแสดงแค่ข้อความทั่วไปเมื่อรันบน Production
function handleServerError(res, err, context) {
  console.error(`[inline] ${context}:`, err.message);
  const message = process.env.NODE_ENV === 'production' 
    ? 'An internal server error occurred. Please contact support.' 
    : err.message;
  return res.status(500).json({ success: false, message });
}

// ============================================================
// AUTH HELPERS
// ============================================================
// ทำไมต้องอ่าน Role จาก Token เท่านั้น?
// เหตุผล: ป้องกันไม่ให้ Client แอบส่ง payload เช่น { role: 'admin' } แนบมากับ Body
function getRole(req) {
  try {
    const token = (req.headers.authorization ?? '').replace('Bearer ', '')
    if (!token) return null
    
    // ✅ ลุงแก้ให้ใช้ jwt.verify ตรวจสอบลายเซ็น (Signature) ด้วย Secret Key
    // ถ้า Token ถูกแก้ หรือหมดอายุ มันจะโยน error เข้า catch ทันที (ปลอดภัย 100%)
    const decoded = jwt.verify(token, process.env.JWT_SECRET)
    return decoded.role ?? null
  } catch { 
    return null 
  }
}

function requireAdmin(req, res, next) {
  if (getRole(req) !== 'admin')
    return res.status(403).json({ success: false, message: 'Admin access required.' })
  next()
}

// ============================================================
// TIMEZONE HELPERS
// ============================================================
// ทำไมต้องแยกส่วนประกอบเวลาแล้วประกอบร่างใหม่ด้วย +07:00?
// เหตุผล: SQL Server แบบ datetime2 จะเก็บเวลาเพียวๆ (เช่น 12:00:00) โดยไม่สน Timezone
// เมื่อ mssql โหลดค่าขึ้นมา มันจะสร้าง JS Date Object ตาม Timezone ของ Server 
// ถ้าเราให้ JSON.stringify() จัดการเอง มันอาจจะแปลงเป็น UTC (Z) ทำให้เวลาคลาดเคลื่อนบนหน้าเว็บ
// ท่านี้คือการบังคับบอก Browser ชัดๆ ว่า "นี่คือเวลาในโซน +07:00 นะ" เพื่อให้ UI แสดงผลตรงกับที่เก็บใน DB เสมอ
function serializeRow(row) {
  const out = {}
  for (const [key, val] of Object.entries(row)) {
    if (val instanceof Date) {
      const YYYY = val.getUTCFullYear()
      const MM = String(val.getUTCMonth() + 1).padStart(2, '0')
      const DD = String(val.getUTCDate()).padStart(2, '0')
      const hh = String(val.getUTCHours()).padStart(2, '0') // ✅ ลุงแก้บั๊กจากคำว่า hash เป็น hh ให้แล้ว!
      const mm = String(val.getUTCMinutes()).padStart(2, '0')
      const ss = String(val.getUTCSeconds()).padStart(2, '0')
      out[key] = `${YYYY}-${MM}-${DD}T${hh}:${mm}:${ss}+07:00`
    } else {
      out[key] = val
    }
  }
  return out
}

// ============================================================
// IN-MEMORY CACHE
// ============================================================
const SPEC_CACHE_TTL_MS = 5 * 60 * 1000 // 5 minutes

// ทำไมต้องทำ Cache ให้กับ Master Data?
// เหตุผล: Stored Procedure 'sp_Spec_SPC_Inline' คืนค่า Recordset ขนาดใหญ่มากถึง 4 ก้อน
// และหน้าเว็บเรียก API ดึง Dropdown บ่อยมาก (ทุกครั้งที่เปลี่ยนเงื่อนไข)
// เนื่องจากข้อมูล Master Data (Model, Process) แทบไม่ได้เปลี่ยนระหว่างวัน 
// การนำข้อมูลมาเก็บไว้ใน RAM ชั่วคราว (5 นาที) จะช่วยลดภาระ CPU และ RAM ของ Database Server ได้มหาศาล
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
    this._store.set(key, { data, expiresAt: Date.now() + SPEC_CACHE_TTL_MS })
  },
  clear() {
    this._store.clear()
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

// ============================================================
// VALIDATION SCHEMAS (Zod)
// ============================================================
// ทำไมต้องใช้ Zod แทนการเขียน if (x1 == null)?
// เหตุผล: if (x1 == null) เช็คได้แค่ว่ามีค่าส่งมาไหม แต่มันไม่รู้ว่าค่าที่ส่งมาเป็น "ตัวอักษร" หรือ "ตัวเลข"
// Zod ช่วยป้องกันไม่ให้ระบบพังจาก Type Mismatch ก่อนที่คำสั่งจะถูกส่งไปถึง Database 
// และยังให้ Error Message ที่ชัดเจน ช่วยให้ฝั่ง Client Debug โค้ดง่ายขึ้นด้วย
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
  ...measurementFields, // กระจาย field การวัดค่าเข้ามา ลดการเขียนโค้ดซ้ำซ้อน
})

const putDataSchema = z.object(measurementFields)

function validate(schema, body) {
  const result = schema.safeParse(body)
  if (!result.success) {
    const message = result.error.errors.map(e => e.message).join(', ')
    return { error: message }
  }
  return { data: result.data }
}

// ============================================================
// SECTION 1: FILTER DROPDOWNS
// ============================================================
// (เนื้อหาส่วนใหญ่ใน Endpoint เหล่านี้ เป็นการดึง Data ที่ผ่าน Cache มาใช้ 
// และกรองข้อมูล (Filter) ให้ตรงตาม Parameter ที่ส่งมา)

router.get('/filters/types', async (_req, res) => {
  try {
    const recordsets = await getSpecRecordsets()
    const data = recordsets[0].map(r => ({
      TypeID: r.ID,
      Type:   r.Type,
    }))
    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /filters/types')
  }
})

router.get('/filters/models', async (req, res) => {
  const { typeId } = req.query
  try {
    const recordsets = await getSpecRecordsets()
    let rows = recordsets[1]
    if (typeId) rows = rows.filter(r => r.ModelTypeID === parseInt(typeId))

    // ทำไมต้องใช้ Set?
    // เหตุผล: เป็นวิธีที่ลบข้อมูลที่ซ้ำกัน (Duplicate) ออกได้เร็วและใช้ทรัพยากรน้อยกว่าการวนลูปเช็ค array เปล่าๆ
    const seen = new Set()
    const data = rows
      .filter(r => seen.has(r.FullModelName) ? false : seen.add(r.FullModelName))
      .map(r => ({
        FullModelID:   r.ModelCoreID,
        FullModelName: r.FullModelName,
      }))

    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /filters/models')
  }
})

router.get('/filters/processes', async (req, res) => {
  const { modelId } = req.query
  if (!modelId) return res.status(400).json({ success: false, message: 'modelId required' })
  try {
    const recordsets = await getSpecRecordsets()
    const seen = new Set()
    const data = recordsets[2]
      .filter(r => r.ModelCoreID === parseInt(modelId))
      .filter(r => seen.has(r.ProcessName) ? false : seen.add(r.ProcessName))
      .map(r => ({ ProcessName: r.ProcessName }))

    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /filters/processes')
  }
})

router.get('/filters/parameters', async (req, res) => {
  const { modelId, process } = req.query
  if (!modelId || !process) return res.status(400).json({ success: false, message: 'modelId and process required' })
  try {
    const recordsets = await getSpecRecordsets()
    const seen = new Set()
    const data = recordsets[2]
      .filter(r => r.ModelCoreID === parseInt(modelId) && r.ProcessName === process)
      .filter(r => seen.has(r.Parameter) ? false : seen.add(r.Parameter))
      .map(r => ({ Parameter: r.Parameter }))

    res.json({ success: true, data })
  } catch (err) {
    handleServerError(res, err, 'GET /filters/parameters')
  }
})

router.get('/filters/machines', async (req, res) => {
  const { modelId, process, parameter } = req.query
  if (!modelId || !process || !parameter) return res.status(400).json({ success: false, message: 'modelId, process and parameter required' })
  try {
    const recordsets = await getSpecRecordsets()
    const data = recordsets[2]
      .map((p, i) => ({ ...p, SpecInlineID: recordsets[3][i]?.ID ?? null }))
      .filter(r =>
        r.ModelCoreID === parseInt(modelId) &&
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
  const { specId, startDate, endDate } = req.query
  if (!specId || !startDate || !endDate) return res.status(400).json({ success: false, message: 'specId, startDate and endDate required' })
  try {
    const result = await qcPool.request()
      .input('SpecInlineID', sql.Int,  parseInt(specId))
      .input('StartDate',    sql.Date, new Date(startDate))
      .input('EndDate',      sql.Date, new Date(endDate))
      .execute('dbo.sp_Get_SPC_Inline_Data_F')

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

// ============================================================
// SECTION 2: SPEC
// ============================================================

router.get('/spec', async (req, res) => {
  const { specId } = req.query
  if (!specId) return res.status(400).json({ success: false, message: 'specId required' })
  try {
    const recordsets = await getSpecRecordsets()
    const raw = recordsets[3].find(r => r.ID === parseInt(specId))
    if (!raw) return res.status(404).json({ success: false, message: 'Spec not found' })

    const spec = {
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
    }

    res.json({ success: true, data: spec })
  } catch (err) {
    handleServerError(res, err, 'GET /spec')
  }
})

// ============================================================
// SECTION 3: DATA
// ============================================================

router.get('/data', async (req, res) => {
  const { specId, startDate, endDate, shift, useReal } = req.query

  if (!specId || !startDate || !endDate)
    return res.status(400).json({ success: false, message: 'specId, startDate and endDate required' })

  if (useReal === 'true' && getRole(req) !== 'admin')
    return res.status(403).json({ success: false, message: 'Admin access required for real data.' })

  const spName = useReal === 'true'
    ? 'dbo.sp_Get_SPC_Inline_Data_R'
    : 'dbo.sp_Get_SPC_Inline_Data_F'

  try {
    const request = qcPool.request()
      .input('SpecInlineID', sql.Int,  parseInt(specId))
      .input('StartDate',    sql.Date, new Date(startDate))
      .input('EndDate',      sql.Date, new Date(endDate))

    if (shift) request.input('Shift', sql.NChar(1), shift)

    const result = await request.execute(spName)
    const data = result.recordset.map(serializeRow)

    res.json({
      success: true,
      data,
      isReal:  useReal === 'true',
      count:   data.length,
    })
  } catch (err) {
    handleServerError(res, err, 'GET /data')
  }
})

router.post('/data', requireAdmin, async (req, res) => {
  const { error, data: body } = validate(postDataSchema, req.body)
  if (error) return res.status(400).json({ success: false, message: error })

  try {
    const result = await qcPool.request()
      .input('SpecInlineID', sql.Int,           body.specId)
      
      // ทำไม DateTime ถึงรับเข้ามาเป็น String แล้วโยนให้ SQL เลย โดยไม่ผ่าน new Date()?
      // เหตุผล: ป้องกันไม่ให้ JavaScript แอบแปลง Timezone กลับไปกลับมา
      // ปล่อยให้ SQL Server รับ String สดๆ แล้วทำการ Cast เป็น datetime2 อย่างปลอดภัยเอง
      .input('DateTime',     sql.NVarChar(30),  body.dateTime)
      
      .input('LotMO',        sql.NVarChar(100), body.lotMO)
      .input('Shift',        sql.NChar(1),      body.shift)
      .input('X1',           sql.Decimal(10,4), body.x1)
      .input('X2',           sql.Decimal(10,4), body.x2)
      .input('X3',           sql.Decimal(10,4), body.x3)
      .input('X4',           sql.Decimal(10,4), body.x4)
      .input('X5',           sql.Decimal(10,4), body.x5)
      .execute('dbo.sp_Insert_SPC_Inline_Data_F')

    const row = result.recordset[0] ? serializeRow(result.recordset[0]) : null
    res.status(201).json({ success: true, data: row })
  } catch (err) {
    handleServerError(res, err, 'POST /data')
  }
})

router.put('/data/:id', requireAdmin, async (req, res) => {
  const { error, data: body } = validate(putDataSchema, req.body)
  if (error) return res.status(400).json({ success: false, message: error })

  try {
    const result = await qcPool.request()
      .input('ID', sql.Int,           parseInt(req.params.id))
      .input('X1', sql.Decimal(10,4), body.x1)
      .input('X2', sql.Decimal(10,4), body.x2)
      .input('X3', sql.Decimal(10,4), body.x3)
      .input('X4', sql.Decimal(10,4), body.x4)
      .input('X5', sql.Decimal(10,4), body.x5)
      .execute('dbo.sp_Update_SPC_Inline_Data_F')

    if (result.recordset.length === 0)
      return res.status(404).json({ success: false, message: 'Record not found' })

    const row = serializeRow(result.recordset[0])
    res.json({ success: true, data: row })
  } catch (err) {
    handleServerError(res, err, `PUT /data/${req.params.id}`)
  }
})

router.delete('/data/:id', requireAdmin, async (req, res) => {
  const { id } = req.params
  try {
    await qcPool.request()
      .input('ID', sql.Int, parseInt(id))
      .execute('dbo.sp_Delete_SPC_Inline_Data_F')
    res.json({ success: true, message: 'Deleted successfully' })
  } catch (err) {
    handleServerError(res, err, `DELETE /data/${req.params.id}`)
  }
})

module.exports = router