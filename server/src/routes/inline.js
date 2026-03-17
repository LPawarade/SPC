// server/src/routes/inline.js
const express                     = require('express')
const router                      = express.Router()
const { masterPool, qcPool, sql } = require('../db')

// ── Timezone: ต้อง set TZ=Asia/Bangkok ก่อน start server ──────────────────
// DB เก็บ DateTime เป็น ICT ตรงๆ, mssql อ่านกลับมาตาม local timezone ของ process
// ถ้า process timezone ≠ ICT → เวลาจะคลาดเคลื่อน
// วิธีแก้ที่ถาวร: ใน package.json หรือ .env ให้มี TZ=Asia/Bangkok
// หรือ start server ด้วย: TZ=Asia/Bangkok node src/index.js
if (!process.env.TZ) {
  process.env.TZ = 'Asia/Bangkok'
}

function getRole(req) {
  try {
    const token = (req.headers.authorization ?? '').replace('Bearer ', '')
    if (!token) return null
    const decoded = JSON.parse(Buffer.from(token, 'base64').toString('utf8'))
    return decoded.role ?? null
  } catch { return null }
}

function requireAdmin(req, res, next) {
  if (getRole(req) !== 'admin')
    return res.status(403).json({ success: false, message: 'Admin access required.' })
  next()
}

// ============================================================
// TIMEZONE FIX
// ============================================================
//
// ปัญหา: SQL Server เก็บ DateTime เป็น UTC ไม่มี timezone info
// เมื่อ mssql driver อ่านค่ากลับมา มันสร้าง JS Date object
// แล้ว JSON.stringify() แปลงเป็น "...Z" (UTC ISO)
//
// ตัวอย่าง:
//   DB เก็บ: 2026-03-14 03:00:00   (คือ 10:00 ICT)
//   mssql อ่าน → JS Date (UTC 03:00)
//   JSON.stringify → "2026-03-14T03:00:00.000Z"   ← ถูกต้อง ✅
//   หน้าบ้าน new Date("...Z") → แสดง 10:00 ICT    ← ถูกต้อง ✅
//
// ปัญหาจริงคือ: บางครั้ง mssql อ่าน DateTime แล้วตีว่าเป็น local time
// (ขึ้นอยู่กับ OS timezone ของ server และ version ของ mssql package)
// ทำให้ส่งกลับมาเป็น "2026-03-14T03:00:00" (ไม่มี Z) หรือ offset ผิด
//
// แก้: serialize DateTime ด้วย formatUTC() ก่อนส่ง response
// → ส่งเป็น string "2026-03-14T03:00:00.000Z" เสมอ
// → หน้าบ้าน append 'Z' แล้ว new Date() → แสดงเวลาถูกต้อง
//
// ทำไมไม่แก้หน้าบ้านอย่างเดียว?
// เพราะถ้า mssql ส่ง offset ผิด (เช่น +07:00 แทน Z)
// หน้าบ้านไม่มีทางรู้ว่า offset นั้นถูกหรือผิด
// ต้องจัดการที่แหล่งข้อมูล (server) เป็นจุดเดียว

/**
 * TIMEZONE STRATEGY — อ่านให้เข้าใจก่อนแก้
 *
 * DB (SQL Server) เก็บ DateTime เป็น ICT ตรงๆ ไม่มี timezone info
 * เช่น กะ A เริ่ม 07:00 → บันทึกเป็น "07:00:00" ใน DB
 *
 * mssql driver อ่าน DateTime → สร้าง JS Date โดยตีว่าเป็น LOCAL time ของ server
 * ถ้า server timezone = UTC:   07:00 local = 07:00 UTC → d.getUTCHours() = 7  ✅
 * ถ้า server timezone = ICT:   07:00 local = 00:00 UTC → d.getUTCHours() = 0  ❌
 *
 * ดังนั้นต้องใช้ getLocal (getHours/getDate/etc.) ไม่ใช่ getUTC
 * แล้วส่งเป็น string พร้อม +07:00 suffix เพื่อบอก browser ว่าเป็น ICT
 *
 * Flow:
 *   DB: "2026-03-17 12:00:00" (ICT)
 *   mssql → JS Date (local 12:00 on server)
 *   formatAsStored() → "2026-03-17T12:00:00.000+07:00"
 *   browser new Date("...+07:00") → รู้ว่าเป็น ICT
 *   Intl timezone:'Asia/Bangkok' → แสดง 12:00  ✅
 *   DB ก็เก็บ 12:00  ✅
 */
function formatAsStored(val) {
  if (!val) return null
  const d = val instanceof Date ? val : new Date(val)
  if (isNaN(d.getTime())) return String(val)
  // ใช้ local time components (ตาม timezone ของ server process)
  const YYYY = d.getFullYear()
  const MM   = String(d.getMonth() + 1).padStart(2, '0')
  const DD   = String(d.getDate()).padStart(2, '0')
  const hh   = String(d.getHours()).padStart(2, '0')
  const mm   = String(d.getMinutes()).padStart(2, '0')
  const ss   = String(d.getSeconds()).padStart(2, '0')
  const ms   = String(d.getMilliseconds()).padStart(3, '0')
  return `${YYYY}-${MM}-${DD}T${hh}:${mm}:${ss}.${ms}+07:00`
}

/**
 * Serialize row จาก mssql recordset
 *
 * datetime2(0) ใน SQL Server เก็บค่าตรงๆ ไม่มี timezone
 * mssql driver อ่านกลับมาเป็น JS Date โดย interpret เป็น UTC
 * (กล่าวคือ d.getUTCHours() === ค่าที่เก็บใน DB)
 *
 * ดังนั้น: serialize ด้วย getUTC* แล้วส่งพร้อม +07:00
 * → browser รู้ว่าเป็น ICT → Intl แสดงถูกต้อง
 * → ค่าที่เห็นใน UI ตรงกับ DB ✅
 */
function serializeRow(row) {
  const out = {}
  for (const [key, val] of Object.entries(row)) {
    if (val instanceof Date) {
      // getUTC* = ค่าที่เก็บใน datetime2 ตรงๆ
      const YYYY = val.getUTCFullYear()
      const MM   = String(val.getUTCMonth() + 1).padStart(2, '0')
      const DD   = String(val.getUTCDate()).padStart(2, '0')
      const hh   = String(val.getUTCHours()).padStart(2, '0')
      const mm   = String(val.getUTCMinutes()).padStart(2, '0')
      const ss   = String(val.getUTCSeconds()).padStart(2, '0')
      // ส่งพร้อม +07:00 → browser/Intl แสดงเป็น ICT ตรงกับ DB
      out[key] = `${YYYY}-${MM}-${DD}T${hh}:${mm}:${ss}+07:00`
    } else {
      out[key] = val
    }
  }
  return out
}

// ============================================================
// SECTION 1: FILTER DROPDOWNS
// ============================================================

router.get('/filters/types', async (_req, res) => {
  try {
    const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')
    const data = result.recordsets[0].map(r => ({
      TypeID: r.ID,
      Type:   r.Type,
    }))
    res.json({ success: true, data })
  } catch (err) {
    console.error('[inline] /filters/types:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

router.get('/filters/models', async (req, res) => {
  const { typeId } = req.query
  try {
    const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')

    let rows = result.recordsets[1]
    if (typeId) rows = rows.filter(r => r.ModelTypeID === parseInt(typeId))

    const seen = new Set()
    const data = rows
      .filter(r => seen.has(r.FullModelName) ? false : seen.add(r.FullModelName))
      .map(r => ({
        FullModelID:   r.ModelCoreID,
        FullModelName: r.FullModelName,
      }))

    res.json({ success: true, data })
  } catch (err) {
    console.error('[inline] /filters/models:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

router.get('/filters/processes', async (req, res) => {
  const { modelId } = req.query
  if (!modelId)
    return res.status(400).json({ success: false, message: 'modelId required' })
  try {
    const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')

    const seen = new Set()
    const data = result.recordsets[2]
      .filter(r => r.ModelCoreID === parseInt(modelId))
      .filter(r => seen.has(r.ProcessName) ? false : seen.add(r.ProcessName))
      .map(r => ({ ProcessName: r.ProcessName }))

    res.json({ success: true, data })
  } catch (err) {
    console.error('[mssql] /filters/processes:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

router.get('/filters/parameters', async (req, res) => {
  const { modelId, process } = req.query
  if (!modelId || !process)
    return res.status(400).json({ success: false, message: 'modelId and process required' })
  try {
    const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')

    const seen = new Set()
    const data = result.recordsets[2]
      .filter(r => r.ModelCoreID === parseInt(modelId) && r.ProcessName === process)
      .filter(r => seen.has(r.Parameter) ? false : seen.add(r.Parameter))
      .map(r => ({ Parameter: r.Parameter }))

    res.json({ success: true, data })
  } catch (err) {
    console.error('[inline] /filters/parameters:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

router.get('/filters/machines', async (req, res) => {
  const { modelId, process, parameter } = req.query
  if (!modelId || !process || !parameter)
    return res.status(400).json({ success: false, message: 'modelId, process and parameter required' })
  try {
    const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')

    const data = result.recordsets[2]
      .map((p, i) => ({ ...p, SpecInlineID: result.recordsets[3][i]?.ID ?? null }))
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
    console.error('[inline] /filters/machines:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

router.get('/filters/shifts', async (req, res) => {
  const { specId, startDate, endDate } = req.query
  if (!specId || !startDate || !endDate)
    return res.status(400).json({ success: false, message: 'specId, startDate and endDate required' })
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
    console.error('[inline] /filters/shifts:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ============================================================
// SECTION 2: SPEC
// ============================================================

router.get('/spec', async (req, res) => {
  const { specId } = req.query
  if (!specId)
    return res.status(400).json({ success: false, message: 'specId required' })
  try {
    const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')

    const raw = result.recordsets[3].find(r => r.ID === parseInt(specId))
    if (!raw)
      return res.status(404).json({ success: false, message: 'Spec not found' })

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
    console.error('[inline] /spec:', err.message)
    res.status(500).json({ success: false, message: err.message })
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

    // FIX: serialize ทุก row ก่อนส่ง → DateTime กลายเป็น UTC ISO string เสมอ
    // ไม่ปล่อยให้ mssql/JSON.stringify ตัดสินใจ timezone เอง
    const data = result.recordset.map(serializeRow)

    res.json({
      success: true,
      data,
      isReal:  useReal === 'true',
      count:   data.length,
    })
  } catch (err) {
    console.error('[inline] GET /data:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

router.post('/data', requireAdmin, async (req, res) => {
  const { specId, dateTime, lotMO, shift, x1, x2, x3, x4, x5 } = req.body
  if (!specId || !dateTime || !lotMO || !shift ||
      x1 == null || x2 == null || x3 == null || x4 == null || x5 == null)
    return res.status(400).json({ success: false, message: 'All fields are required' })
  try {
    const result = await qcPool.request()
      .input('SpecInlineID', sql.Int,           parseInt(specId))
      // ส่งเป็น string ตรงๆ ไม่ผ่าน new Date()
      // เพราะ new Date() จะแปลง timezone ทำให้เวลาคลาดเคลื่อน
      // SQL Server รับ string แล้ว cast เป็น datetime2 เองได้ถูกต้อง
      .input('DateTime',     sql.NVarChar(30),   String(dateTime))
      .input('LotMO',        sql.NVarChar(100), lotMO)
      .input('Shift',        sql.NChar(1),      shift)
      .input('X1',           sql.Decimal(10,4), parseFloat(x1))
      .input('X2',           sql.Decimal(10,4), parseFloat(x2))
      .input('X3',           sql.Decimal(10,4), parseFloat(x3))
      .input('X4',           sql.Decimal(10,4), parseFloat(x4))
      .input('X5',           sql.Decimal(10,4), parseFloat(x5))
      .execute('dbo.sp_Insert_SPC_Inline_Data_F')

    // serialize row ที่ส่งกลับด้วย (มี DateTime field)
    const row = result.recordset[0] ? serializeRow(result.recordset[0]) : null
    res.status(201).json({ success: true, data: row })
  } catch (err) {
    console.error('[inline] POST /data:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

router.put('/data/:id', requireAdmin, async (req, res) => {
  const { id }                  = req.params
  const { x1, x2, x3, x4, x5 } = req.body
  if (x1 == null || x2 == null || x3 == null || x4 == null || x5 == null)
    return res.status(400).json({ success: false, message: 'x1–x5 are required' })
  try {
    const result = await qcPool.request()
      .input('ID', sql.Int,           parseInt(id))
      .input('X1', sql.Decimal(10,4), parseFloat(x1))
      .input('X2', sql.Decimal(10,4), parseFloat(x2))
      .input('X3', sql.Decimal(10,4), parseFloat(x3))
      .input('X4', sql.Decimal(10,4), parseFloat(x4))
      .input('X5', sql.Decimal(10,4), parseFloat(x5))
      .execute('dbo.sp_Update_SPC_Inline_Data_F')
    if (result.recordset.length === 0)
      return res.status(404).json({ success: false, message: 'Record not found' })

    const row = serializeRow(result.recordset[0])
    res.json({ success: true, data: row })
  } catch (err) {
    console.error('[inline] PUT /data/:id:', err.message)
    res.status(500).json({ success: false, message: err.message })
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
    console.error('[inline] DELETE /data/:id:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

module.exports = router