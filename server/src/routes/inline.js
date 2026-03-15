// server/src/routes/inline.js
// ── In-line SPC Routes ──────────────────────────────────────────────────────
const express                    = require('express')
const router                     = express.Router()
const { masterPool, qcPool, sql } = require('../db')

// ── Auth helper ─────────────────────────────────────────────────────────────
// อ่าน role จาก mock token (base64)
// TODO: แทนที่ด้วย jwt.verify() เมื่อเปลี่ยนมาใช้ JWT จริง
function getRole(req) {
  try {
    const token = (req.headers.authorization ?? '').replace('Bearer ', '')
    if (!token) return null
    const decoded = JSON.parse(Buffer.from(token, 'base64').toString('utf8'))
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
// SECTION 1: FILTER DROPDOWNS (Cascade)
// ============================================================

// ── GET /api/inline/filters/models ─────────────────────────────────────────
// ดึง ModelName ทั้งหมด (ไม่มี dependency)
router.get('/filters/models', async (_req, res) => {
  try {
    const result = await masterPool.request().execute('dbo.sp_Get_ModelName')
    res.json({ success: true, data: result.recordset })
  } catch (err) {
    console.error('[inline] /filters/models:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ── GET /api/inline/filters/processes?modelId= ────────────────────────────
// ดึง Process โดย filter ตาม FullModelID
router.get('/filters/processes', async (req, res) => {
  const { modelId } = req.query
  if (!modelId)
    return res.status(400).json({ success: false, message: 'modelId required' })
  try {
    const result = await masterPool.request()
      .input('FullModelID', sql.Int, parseInt(modelId))
      .execute('dbo.sp_Get_Process')
    res.json({ success: true, data: result.recordset })
  } catch (err) {
    console.error('[inline] /filters/processes:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ── GET /api/inline/filters/parameters?modelId=&process= ─────────────────
// ดึง Parameter โดย filter ตาม Model + Process
router.get('/filters/parameters', async (req, res) => {
  const { modelId, process } = req.query
  if (!modelId || !process)
    return res.status(400).json({ success: false, message: 'modelId and process required' })
  try {
    const result = await masterPool.request()
      .input('FullModelID', sql.Int,           parseInt(modelId))
      .input('ProcessName', sql.NVarChar(100), process)
      .execute('dbo.sp_Get_Parameter')
    res.json({ success: true, data: result.recordset })
  } catch (err) {
    console.error('[inline] /filters/parameters:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ── GET /api/inline/filters/machines?modelId=&process=&parameter= ────────
// ดึง Machine + ProcessID + SpecInlineID โดย filter ตาม Model + Process + Parameter
// JOIN กับ tbl_Spec_Inline เพื่อให้ frontend รู้ SpecInlineID ทันทีที่เลือก Machine
router.get('/filters/machines', async (req, res) => {
  const { modelId, process, parameter } = req.query
  if (!modelId || !process || !parameter)
    return res.status(400).json({ success: false, message: 'modelId, process and parameter required' })
  try {
    // ใช้ query ตรงแทน SP เพราะต้องการ JOIN กับ tbl_Spec_Inline ด้วย
    const result = await masterPool.request()
      .input('FullModelID', sql.Int,           parseInt(modelId))
      .input('ProcessName', sql.NVarChar(100), process)
      .input('Parameter',   sql.NVarChar(100), parameter)
      .query(`
        SELECT p.ProcessID, p.Machine, s.SpecInlineID
        FROM dbo.tbl_Process p
        JOIN dbo.tbl_FullModel fm ON fm.ModelCoreID = p.ModelCoreID
        JOIN dbo.tbl_Spec_Inline s ON s.ProcessID = p.ProcessID
        WHERE fm.FullModelID = @FullModelID
          AND p.ProcessName  = @ProcessName
          AND p.Parameter    = @Parameter
        ORDER BY p.Machine
      `)
    res.json({ success: true, data: result.recordset })
  } catch (err) {
    console.error('[inline] /filters/machines:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ── GET /api/inline/filters/shifts?specId=&startDate=&endDate= ────────────
// ดึง Shift ที่มีข้อมูลจริงใน FDB_QC (Fake table)
router.get('/filters/shifts', async (req, res) => {
  const { specId, startDate, endDate } = req.query
  if (!specId || !startDate || !endDate)
    return res.status(400).json({ success: false, message: 'specId, startDate and endDate required' })
  try {
    const result = await qcPool.request()
      .input('SpecInlineID', sql.Int,  parseInt(specId))
      .input('StartDate',    sql.Date, new Date(startDate))
      .input('EndDate',      sql.Date, new Date(endDate))
      .execute('dbo.sp_Get_Shift')
    // trim whitespace จาก NCHAR(1)
    res.json({ success: true, data: result.recordset.map(r => r.Shift?.trim?.() ?? r.Shift) })
  } catch (err) {
    console.error('[inline] /filters/shifts:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ============================================================
// SECTION 2: SPEC
// ============================================================

// ── GET /api/inline/spec?specId= ──────────────────────────────────────────
// ดึง Control Limits + Unit + Frequency จาก FDB_Master
router.get('/spec', async (req, res) => {
  const { specId } = req.query
  if (!specId)
    return res.status(400).json({ success: false, message: 'specId required' })
  try {
    const result = await masterPool.request()
      .input('SpecInlineID', sql.Int, parseInt(specId))
      .execute('dbo.sp_Get_Spec_Inline')
    if (result.recordset.length === 0)
      return res.status(404).json({ success: false, message: 'Spec not found' })
    res.json({ success: true, data: result.recordset[0] })
  } catch (err) {
    console.error('[inline] /spec:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ============================================================
// SECTION 3: DATA
// ============================================================

// ── GET /api/inline/data?specId=&startDate=&endDate=&shift=&useReal= ──────
// ดึงข้อมูล measurement จาก FDB_QC
// useReal=true → sp_Get_SPC_Inline_Data_R (admin only)
// useReal=false → sp_Get_SPC_Inline_Data_F (default ทุกคน)
router.get('/data', async (req, res) => {
  const { specId, startDate, endDate, shift, useReal } = req.query

  if (!specId || !startDate || !endDate)
    return res.status(400).json({ success: false, message: 'specId, startDate and endDate required' })

  // ป้องกัน prod user เข้าถึง real data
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

    // Shift เป็น optional — ถ้าไม่ส่งมา SP จะดึงทุก shift
    if (shift) request.input('Shift', sql.NChar(1), shift)

    const result = await request.execute(spName)
    res.json({
      success: true,
      data:    result.recordset,
      isReal:  useReal === 'true',
      count:   result.recordset.length,
    })
  } catch (err) {
    console.error('[inline] GET /data:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ── POST /api/inline/data (admin only) ───────────────────────────────────
// เพิ่ม row ใหม่ใน Fake table
router.post('/data', requireAdmin, async (req, res) => {
  const { specId, dateTime, lotMO, shift, x1, x2, x3, x4, x5 } = req.body

  if (!specId || !dateTime || !lotMO || !shift ||
      x1 == null || x2 == null || x3 == null || x4 == null || x5 == null)
    return res.status(400).json({ success: false, message: 'All fields are required' })

  try {
    const result = await qcPool.request()
      .input('SpecInlineID', sql.Int,           parseInt(specId))
      .input('DateTime',     sql.DateTime,      new Date(dateTime))
      .input('LotMO',        sql.NVarChar(100), lotMO)
      .input('Shift',        sql.NChar(1),      shift)
      .input('X1',           sql.Decimal(10,4), parseFloat(x1))
      .input('X2',           sql.Decimal(10,4), parseFloat(x2))
      .input('X3',           sql.Decimal(10,4), parseFloat(x3))
      .input('X4',           sql.Decimal(10,4), parseFloat(x4))
      .input('X5',           sql.Decimal(10,4), parseFloat(x5))
      .execute('dbo.sp_Insert_SPC_Inline_F')
    res.status(201).json({ success: true, data: result.recordset[0] })
  } catch (err) {
    console.error('[inline] POST /data:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ── PUT /api/inline/data/:id (admin only) ────────────────────────────────
// แก้ไข X1–X5 ใน Fake table
router.put('/data/:id', requireAdmin, async (req, res) => {
  const { id }              = req.params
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
      .execute('dbo.sp_Update_SPC_Inline_F')

    if (result.recordset.length === 0)
      return res.status(404).json({ success: false, message: 'Record not found' })

    res.json({ success: true, data: result.recordset[0] })
  } catch (err) {
    console.error('[inline] PUT /data/:id:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ── DELETE /api/inline/data/:id (admin only) ─────────────────────────────
// ลบ row ใน Fake table
router.delete('/data/:id', requireAdmin, async (req, res) => {
  const { id } = req.params
  try {
    await qcPool.request()
      .input('ID', sql.Int, parseInt(id))
      .execute('dbo.sp_Delete_SPC_Inline_F')
    res.json({ success: true, message: 'Deleted successfully' })
  } catch (err) {
    console.error('[inline] DELETE /data/:id:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

module.exports = router