// server/src/routes/inline.js
const express                     = require('express')
const router                      = express.Router()
const { masterPool, qcPool, sql } = require('../db')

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
// SECTION 1: FILTER DROPDOWNS
// ============================================================

// ── GET /api/inline/filters/models ─────────────────────────
router.get('/filters/models', async (_req, res) => {
  try {
    const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')
    const data = result.recordsets[0].map(r => ({
      FullModelID:   r.FullModelID,
      FullModelName: r.FullModelName,
    }))
    res.json({ success: true, data })
  } catch (err) {
    console.error('[inline] /filters/models:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ── GET /api/inline/filters/processes?modelId= ─────────────
router.get('/filters/processes', async (req, res) => {
  const { modelId } = req.query
  if (!modelId)
    return res.status(400).json({ success: false, message: 'modelId required' })
  try {
    const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')

    const fullModel = result.recordsets[0].find(r => r.FullModelID === parseInt(modelId))
    if (!fullModel)
      return res.status(404).json({ success: false, message: 'Model not found' })

    const seen = new Set()
    const data = result.recordsets[1]
      .filter(r => r.ModelCoreID === fullModel.ModelCoreID)
      .filter(r => seen.has(r.ProcessName) ? false : seen.add(r.ProcessName))
      .map(r => ({ ProcessName: r.ProcessName }))

    res.json({ success: true, data })
  } catch (err) {
    console.error('[inline] /filters/processes:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ── GET /api/inline/filters/parameters?modelId=&process= ───
router.get('/filters/parameters', async (req, res) => {
  const { modelId, process } = req.query
  if (!modelId || !process)
    return res.status(400).json({ success: false, message: 'modelId and process required' })
  try {
    const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')

    const fullModel = result.recordsets[0].find(r => r.FullModelID === parseInt(modelId))
    if (!fullModel)
      return res.status(404).json({ success: false, message: 'Model not found' })

    const seen = new Set()
    const data = result.recordsets[1]
      .filter(r => r.ModelCoreID === fullModel.ModelCoreID && r.ProcessName === process)
      .filter(r => seen.has(r.Parameter) ? false : seen.add(r.Parameter))
      .map(r => ({ Parameter: r.Parameter }))

    res.json({ success: true, data })
  } catch (err) {
    console.error('[inline] /filters/parameters:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ── GET /api/inline/filters/machines?modelId=&process=&parameter= ─────────
router.get('/filters/machines', async (req, res) => {
  const { modelId, process, parameter } = req.query
  if (!modelId || !process || !parameter)
    return res.status(400).json({ success: false, message: 'modelId, process and parameter required' })
  try {
    const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')

    const fullModel = result.recordsets[0].find(r => r.FullModelID === parseInt(modelId))
    if (!fullModel)
      return res.status(404).json({ success: false, message: 'Model not found' })

    // map recordsets[1] กับ recordsets[2] ตาม index (ID ตรงกัน)
    const data = result.recordsets[1]
      .map((p, i) => ({ ...p, SpecInlineID: result.recordsets[2][i]?.ID ?? null }))
      .filter(r =>
        r.ModelCoreID === fullModel.ModelCoreID &&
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

// ── GET /api/inline/filters/shifts?specId=&startDate=&endDate= ────────────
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
router.get('/spec', async (req, res) => {
  const { specId } = req.query
  if (!specId)
    return res.status(400).json({ success: false, message: 'specId required' })
  try {
    const result = await masterPool.request().execute('dbo.sp_Spec_SPC_Inline')

    const raw = result.recordsets[2].find(r => r.ID === parseInt(specId))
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