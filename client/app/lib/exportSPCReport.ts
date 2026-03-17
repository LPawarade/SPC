// ============================================================
// exportSPCReport.ts — SPC System / Inline Dashboard
// World-class SPC Excel Report Generator (Client-side, ExcelJS)
//
// Layout:
//   Sheet 1 — "SPC Report"     : Cover header + Spec Block + KPI + Data Table
//   Sheet 2 — "X-Bar Analysis" : X-Bar subgroup statistics + control violations
//   Sheet 3 — "R Analysis"     : R-Range analysis + control violations
//   Sheet 4 — "Summary"        : OOC/Warn log + Cpk interpretation guide
// ============================================================

import ExcelJS from 'exceljs'
import type { ChartDataPoint, InlineSpec, InlineFilters } from './spcTypes'

// ── AIAG / ISO SPC Color Palette ─────────────────────────────────────────
const C = {
  // Brand / Corporate
  headerBg:    '0F172A',   // Slate-900
  headerFg:    'FFFFFF',
  accentBlue:  '1A56DB',   // Primary accent
  accentFg:    'FFFFFF',

  // Section headers
  sectionBg:   '1E3A5F',   // Deep navy
  sectionFg:   'FFFFFF',

  // Sub-headers
  subBg:       'EFF6FF',   // Blue-50
  subFg:       '1E40AF',   // Blue-800

  // Control limits — AIAG color standard
  uslLsl:      'FEE2E2',   // Red-100 bg   (spec limits)
  uslLslBdr:   'DC2626',   // Red-600
  uslLslTxt:   '991B1B',   // Red-800

  uclLcl:      'FEF3C7',   // Amber-100 bg (control limits)
  uclLclBdr:   'D97706',   // Amber-600
  uclLclTxt:   '92400E',   // Amber-800

  cl:          'EEF2FF',   // Indigo-50 bg (center line)
  clBdr:       '6366F1',   // Indigo-500
  clTxt:       '3730A3',   // Indigo-800

  // Data rows
  rowOdd:      'F8FAFC',   // Slate-50
  rowEven:     'FFFFFF',
  rowOoc:      'FFF1F2',   // Rose-50   — Out of Control
  rowOocBdr:   'FCA5A5',
  rowOocTxt:   'DC2626',
  rowWarn:     'FFFBEB',   // Amber-50  — Warning
  rowWarnTxt:  'D97706',

  // KPI
  kpiGreen:    'ECFDF5',   // Emerald-50
  kpiGreenBdr: '059669',
  kpiAmber:    'FFFBEB',
  kpiAmberBdr: 'D97706',
  kpiRed:      'FFF1F2',
  kpiRedBdr:   'DC2626',

  // Borders / Misc
  border:      'CBD5E1',   // Slate-300
  borderDark:  '64748B',   // Slate-500
  text:        '0F172A',
  textMuted:   '64748B',
  textLight:   '94A3B8',
  white:       'FFFFFF',
  tableBg:     'F1F5F9',   // Slate-100

  // Status chips (text color)
  ok:          '059669',
  warn:        'D97706',
  ooc:         'DC2626',
}

// ── Helpers ───────────────────────────────────────────────────────────────

function rgb(hex: string): Partial<ExcelJS.Color> {
  return { argb: `FF${hex.toUpperCase()}` }
}

function fill(hex: string): ExcelJS.Fill {
  return { type: 'pattern', pattern: 'solid', fgColor: rgb(hex) }
}

function border(color: string, style: ExcelJS.BorderStyle = 'thin'): Partial<ExcelJS.Borders> {
  const b = { style, color: rgb(color) }
  return { top: b, bottom: b, left: b, right: b }
}

function sideBorder(left: string, other: string): Partial<ExcelJS.Borders> {
  const o = { style: 'thin' as ExcelJS.BorderStyle, color: rgb(other) }
  return { top: o, bottom: o, left: { style: 'medium', color: rgb(left) }, right: o }
}

function formatDateTime(raw: string | undefined): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (isNaN(d.getTime())) return raw ?? ''
  const dd   = String(d.getDate()).padStart(2, '0')
  const mm   = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  const hh   = String(d.getHours()).padStart(2, '0')
  const min  = String(d.getMinutes()).padStart(2, '0')
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`
}

function computeR(d: ChartDataPoint): number {
  return Math.max(d.X1, d.X2, d.X3, d.X4, d.X5) - Math.min(d.X1, d.X2, d.X3, d.X4, d.X5)
}

function getXBarStatus(avg: number, spec: InlineSpec): 'ok' | 'warn' | 'ooc' {
  if (avg > spec.MaxVal || avg < spec.MinVal) return 'ooc'
  if (avg > spec.UCL    || avg < spec.LCL)   return 'ooc'
  const warn = (spec.UCL - spec.LCL) / 6
  if (avg > spec.UCL - warn || avg < spec.LCL + warn) return 'warn'
  return 'ok'
}

function getRStatus(r: number, spec: InlineSpec): 'ok' | 'warn' | 'ooc' {
  if (r > spec.R_UCL)        return 'ooc'
  if (r > spec.R_UCL * 0.8) return 'warn'
  return 'ok'
}

function computeCpk(data: ChartDataPoint[], spec: InlineSpec): number {
  if (data.length === 0) return 0
  const xBarBar = data.reduce((s, d) => s + d.Avg, 0) / data.length
  const sValues = data.map(d => {
    const vals     = [d.X1, d.X2, d.X3, d.X4, d.X5]
    const mean     = vals.reduce((a, b) => a + b, 0) / 5
    const variance = vals.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / 4
    return Math.sqrt(variance)
  })
  const sBar  = sValues.reduce((a, b) => a + b, 0) / sValues.length
  const sigma = sBar / 0.9400
  if (sigma === 0) return 0
  return Math.min(
    (spec.MaxVal - xBarBar) / (3 * sigma),
    (xBarBar    - spec.MinVal) / (3 * sigma),
  )
}

function cpkVerdict(cpk: number): string {
  if (cpk >= 1.67) return 'Six Sigma — Excellent'
  if (cpk >= 1.33) return 'Capable — Meets standard'
  if (cpk >= 1.00) return 'Marginal — Monitor closely'
  return 'Not Capable — Immediate action required'
}

function cpkColor(cpk: number): [string, string] {
  if (cpk >= 1.33) return [C.kpiGreen, C.kpiGreenBdr]
  if (cpk >= 1.00) return [C.kpiAmber, C.kpiAmberBdr]
  return [C.kpiRed, C.kpiRedBdr]
}

// ── Styled cell helpers ───────────────────────────────────────────────────

function styleCell(
  cell: ExcelJS.Cell,
  opts: {
    bold?:         boolean
    italic?:       boolean
    size?:         number
    fg?:           string   // font color
    bg?:           string   // fill color
    align?:        ExcelJS.Alignment['horizontal']
    valign?:       ExcelJS.Alignment['vertical']
    wrap?:         boolean
    borders?:      Partial<ExcelJS.Borders>
    numFmt?:       string
    fontName?:     string
  },
) {
  cell.font = {
    name:   opts.fontName ?? 'Arial',
    bold:   opts.bold   ?? false,
    italic: opts.italic ?? false,
    size:   opts.size   ?? 10,
    color:  opts.fg ? rgb(opts.fg) : rgb(C.text),
  }
  if (opts.bg) cell.fill = fill(opts.bg)
  cell.alignment = {
    horizontal: opts.align  ?? 'left',
    vertical:   opts.valign ?? 'middle',
    wrapText:   opts.wrap   ?? false,
  }
  if (opts.borders) cell.border = opts.borders
  if (opts.numFmt)  cell.numFmt = opts.numFmt
}

// ── Main export function ──────────────────────────────────────────────────

export interface SPCReportOptions {
  data:      ChartDataPoint[]
  spec:      InlineSpec
  filters:   InlineFilters
  isReal?:   boolean
}

export async function exportSPCReport(opts: SPCReportOptions): Promise<void> {
  const { data, spec, filters, isReal = false } = opts
  const wb = new ExcelJS.Workbook()

  wb.creator  = 'SPC System — Inline Dashboard'
  wb.created  = new Date()
  wb.modified = new Date()
  wb.properties.date1904 = false

  const cpk     = computeCpk(data, spec)
  const avgVal  = data.length > 0 ? data.reduce((s, d) => s + d.Avg, 0) / data.length : 0
  const [cpkBg, cpkBdr] = cpkColor(cpk)
  const reportDate = new Date().toLocaleDateString('th-TH', {
    year: 'numeric', month: 'long', day: 'numeric',
  })
  const dataType = isReal ? 'PRODUCTION DATA' : 'SAMPLE DATA (F)'

  // ══════════════════════════════════════════════════════════════════════════
  // SHEET 1: SPC Report (Main)
  // ══════════════════════════════════════════════════════════════════════════
  const ws = wb.addWorksheet('SPC Report', {
    pageSetup: {
      paperSize:   9,   // A4
      orientation: 'landscape',
      fitToPage:   true,
      fitToWidth:  1,
      fitToHeight: 0,
      margins:     { left: 0.5, right: 0.5, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 },
    },
    headerFooter: {
      oddHeader: `&L&"Arial,Bold"&10SPC INLINE MONITORING REPORT&R&"Arial,Regular"&8${dataType} · Generated: ${reportDate}`,
      oddFooter:  '&L&"Arial,Regular"&8© SPC System — Inline Dashboard&R&"Arial,Regular"&8Page &P of &N',
    },
    views: [{ state: 'normal', showGridLines: false }],
  })

  // ── Column widths ─────────────────────────────────────────────────────────
  ws.columns = [
    { key: 'A', width: 4  },   // A  row index
    { key: 'B', width: 18 },   // B  date/time
    { key: 'C', width: 14 },   // C  lot/mo
    { key: 'D', width: 7  },   // D  shift
    { key: 'E', width: 9  },   // E  x1
    { key: 'F', width: 9  },   // F  x2
    { key: 'G', width: 9  },   // G  x3
    { key: 'H', width: 9  },   // H  x4
    { key: 'I', width: 9  },   // I  x5
    { key: 'J', width: 10 },   // J  x-bar avg
    { key: 'K', width: 10 },   // K  R range
    { key: 'L', width: 14 },   // L  xbar status
    { key: 'M', width: 14 },   // M  r status
    { key: 'N', width: 4  },   // N  spacer
    { key: 'O', width: 14 },   // O  spec key
    { key: 'P', width: 12 },   // P  spec value
    { key: 'Q', width: 3  },   // Q  spacer
    { key: 'R', width: 14 },   // R  kpi key
    { key: 'S', width: 12 },   // S  kpi value
  ]

  let row = 1

  // ── BLOCK 1: Corporate Header Banner ─────────────────────────────────────
  ws.mergeCells(`A${row}:S${row}`)
  const titleCell = ws.getCell(`A${row}`)
  titleCell.value = '  SPC INLINE MONITORING REPORT'
  styleCell(titleCell, {
    bold: true, size: 14, fg: C.headerFg, bg: C.headerBg,
    align: 'left', valign: 'middle', fontName: 'Arial',
  })
  titleCell.border = border(C.headerBg)
  ws.getRow(row).height = 32
  row++

  // Subtitle bar
  ws.mergeCells(`A${row}:M${row}`)
  const subtitleCell = ws.getCell(`A${row}`)
  subtitleCell.value = `  ${filters.typeName ?? ''} · ${filters.modelName ?? ''} · ${filters.processName ?? ''} · ${filters.parameter ?? ''} · ${filters.machine ?? ''}`
  styleCell(subtitleCell, {
    bold: false, size: 9, fg: 'BFDBFE', bg: C.headerBg,
    align: 'left', valign: 'middle',
  })
  ws.mergeCells(`N${row}:S${row}`)
  const dateCell = ws.getCell(`N${row}`)
  dateCell.value = `${dataType}  ·  ${reportDate}`
  styleCell(dateCell, {
    size: 9, fg: '94A3B8', bg: C.headerBg,
    align: 'right', valign: 'middle',
  })
  ws.getRow(row).height = 18
  row++

  // Thin accent stripe
  ws.mergeCells(`A${row}:S${row}`)
  const stripe = ws.getCell(`A${row}`)
  stripe.value = ''
  stripe.fill  = fill(C.accentBlue)
  ws.getRow(row).height = 3
  row++

  row++ // spacer

  // ── BLOCK 2: Spec Card + KPI Side-by-side ────────────────────────────────
  const specStart = row

  // Spec header
  ws.mergeCells(`A${row}:M${row}`)
  const specHeader = ws.getCell(`A${row}`)
  specHeader.value = '  DRAWING SPECIFICATION & CONTROL LIMITS'
  styleCell(specHeader, {
    bold: true, size: 9, fg: C.sectionFg, bg: C.sectionBg,
    align: 'left', valign: 'middle',
  })
  ws.getRow(row).height = 20

  // KPI header
  ws.mergeCells(`O${row}:S${row}`)
  const kpiHeader = ws.getCell(`O${row}`)
  kpiHeader.value = '  PROCESS KPI'
  styleCell(kpiHeader, {
    bold: true, size: 9, fg: C.sectionFg, bg: C.sectionBg,
    align: 'left', valign: 'middle',
  })
  row++

  // Process info row
  ws.mergeCells(`A${row}:D${row}`)
  const procLbl = ws.getCell(`A${row}`)
  procLbl.value = 'Process / Parameter'
  styleCell(procLbl, { bold: true, size: 9, fg: C.textMuted, bg: C.subBg, borders: border(C.border) })

  ws.mergeCells(`E${row}:M${row}`)
  const procVal = ws.getCell(`E${row}`)
  procVal.value = `${filters.processName ?? ''} — ${filters.parameter ?? ''}`
  styleCell(procVal, { bold: true, size: 10, fg: '1E40AF', bg: C.subBg, borders: border(C.border) })

  // KPI: Cpk
  ws.getCell(`O${row}`).value = 'Cpk Index'
  styleCell(ws.getCell(`O${row}`), { bold: true, size: 9, fg: C.textMuted, bg: cpkBg, borders: sideBorder(cpkBdr, C.border) })
  ws.mergeCells(`P${row}:S${row}`)
  const cpkCell = ws.getCell(`P${row}`)
  cpkCell.value = cpk.toFixed(2)
  styleCell(cpkCell, { bold: true, size: 16, fg: cpkBdr, bg: cpkBg, align: 'center', borders: sideBorder(cpkBdr, C.border) })
  ws.getRow(row).height = 22
  row++

  // Machine row
  ws.mergeCells(`A${row}:D${row}`)
  ws.getCell(`A${row}`).value = 'Machine'
  styleCell(ws.getCell(`A${row}`), { bold: true, size: 9, fg: C.textMuted, bg: C.rowOdd, borders: border(C.border) })
  ws.mergeCells(`E${row}:M${row}`)
  ws.getCell(`E${row}`).value = filters.machine ?? ''
  styleCell(ws.getCell(`E${row}`), { size: 10, fg: C.text, bg: C.rowOdd, borders: border(C.border) })

  // KPI: Verdict
  ws.getCell(`O${row}`).value = 'Capability'
  styleCell(ws.getCell(`O${row}`), { bold: true, size: 9, fg: C.textMuted, bg: cpkBg, borders: sideBorder(cpkBdr, C.border) })
  ws.mergeCells(`P${row}:S${row}`)
  ws.getCell(`P${row}`).value = cpkVerdict(cpk)
  styleCell(ws.getCell(`P${row}`), { bold: true, size: 9, fg: cpkBdr, bg: cpkBg, wrap: true, borders: sideBorder(cpkBdr, C.border) })
  ws.getRow(row).height = 18
  row++

  // Date range row
  ws.mergeCells(`A${row}:D${row}`)
  ws.getCell(`A${row}`).value = 'Date Range'
  styleCell(ws.getCell(`A${row}`), { bold: true, size: 9, fg: C.textMuted, bg: C.subBg, borders: border(C.border) })
  ws.mergeCells(`E${row}:M${row}`)
  ws.getCell(`E${row}`).value = `${filters.startDate ?? ''} → ${filters.endDate ?? ''}  |  Shift: ${filters.shift || 'All'}`
  styleCell(ws.getCell(`E${row}`), { size: 9, fg: C.text, bg: C.subBg, borders: border(C.border) })

  // KPI: X-bar avg
  ws.getCell(`O${row}`).value = 'X̄ Average'
  styleCell(ws.getCell(`O${row}`), { bold: true, size: 9, fg: C.textMuted, bg: C.cl, borders: border(C.border) })
  ws.mergeCells(`P${row}:S${row}`)
  ws.getCell(`P${row}`).value = avgVal.toFixed(2)
  styleCell(ws.getCell(`P${row}`), { bold: true, size: 14, fg: C.clTxt, bg: C.cl, align: 'center', borders: border(C.border) })
  ws.getRow(row).height = 20
  row++

  // Sample count row
  ws.mergeCells(`A${row}:D${row}`)
  ws.getCell(`A${row}`).value = 'Subgroups'
  styleCell(ws.getCell(`A${row}`), { bold: true, size: 9, fg: C.textMuted, bg: C.rowOdd, borders: border(C.border) })
  ws.mergeCells(`E${row}:M${row}`)
  ws.getCell(`E${row}`).value = `${data.length} subgroups (n=5 per subgroup)`
  styleCell(ws.getCell(`E${row}`), { size: 9, fg: C.text, bg: C.rowOdd, borders: border(C.border) })

  // KPI: Unit
  ws.getCell(`O${row}`).value = 'Unit'
  styleCell(ws.getCell(`O${row}`), { bold: true, size: 9, fg: C.textMuted, bg: C.rowOdd, borders: border(C.border) })
  ws.mergeCells(`P${row}:S${row}`)
  ws.getCell(`P${row}`).value = spec.Unit ?? '—'
  styleCell(ws.getCell(`P${row}`), { size: 11, fg: C.text, bg: C.rowOdd, align: 'center', borders: border(C.border) })
  ws.getRow(row).height = 18
  row++

  row++ // spacer

  // ── CONTROL LIMITS TABLE ──────────────────────────────────────────────────
  const limitsMerge = [['A', 'A'], ['B', 'C'], ['D', 'E'], ['F', 'G'], ['H', 'I'], ['J', 'K'], ['L', 'M']] as const
  const limitsLabels = ['', 'USL / LSL (Spec)', 'UCL / LCL (Control)', 'CL (Center)', 'R-UCL', 'R-CL', 'Unit']

  // Sub-header
  ws.mergeCells(`A${row}:M${row}`)
  const limHdr = ws.getCell(`A${row}`)
  limHdr.value = '  AIAG / ISO SPC CONTROL LIMITS'
  styleCell(limHdr, { bold: true, size: 9, fg: C.sectionFg, bg: '374151', align: 'left' })
  ws.getRow(row).height = 18
  row++

  // Column labels
  const lblRow = ws.getRow(row)
  lblRow.height = 16
  for (let i = 0; i < limitsMerge.length; i++) {
    const [start, end] = limitsMerge[i]
    ws.mergeCells(`${start}${row}:${end}${row}`)
    const c = ws.getCell(`${start}${row}`)
    c.value = limitsLabels[i]
    styleCell(c, { bold: true, size: 8, fg: C.textMuted, bg: C.tableBg, align: 'center', borders: border(C.border) })
  }
  row++

  // Values row
  const limValues = [
    '',
    `${spec.MaxVal.toFixed(2)} / ${spec.MinVal.toFixed(2)}`,
    `${spec.UCL.toFixed(2)} / ${spec.LCL.toFixed(2)}`,
    spec.CL.toFixed(2),
    spec.R_UCL.toFixed(2),
    spec.R_CL.toFixed(2),
    spec.Unit ?? '—',
  ]
  const limBgs  = ['', C.uslLsl, C.uclLcl, C.cl, C.uclLcl, C.cl, C.rowOdd]
  const limBdrs = ['', C.uslLslBdr, C.uclLclBdr, C.clBdr, C.uclLclBdr, C.clBdr, C.border]
  const limTxts = ['', C.uslLslTxt, C.uclLclTxt, C.clTxt, C.uclLclTxt, C.clTxt, C.text]

  ws.getRow(row).height = 22
  for (let i = 1; i < limitsMerge.length; i++) {
    const [start, end] = limitsMerge[i]
    ws.mergeCells(`${start}${row}:${end}${row}`)
    const c = ws.getCell(`${start}${row}`)
    c.value = limValues[i]
    styleCell(c, {
      bold: true, size: 11, fg: limTxts[i], bg: limBgs[i],
      align: 'center', fontName: 'Courier New',
      borders: sideBorder(limBdrs[i], limBdrs[i]),
    })
  }
  row++

  row++ // spacer

  // ── DATA TABLE ────────────────────────────────────────────────────────────
  // Header banner
  ws.mergeCells(`A${row}:M${row}`)
  const dataHdr = ws.getCell(`A${row}`)
  dataHdr.value = `  RAW DATA — ${data.length} SUBGROUPS (n=5)  ·  OOC highlighted in red  ·  WARNING in amber`
  styleCell(dataHdr, { bold: true, size: 9, fg: C.sectionFg, bg: C.sectionBg })
  ws.getRow(row).height = 18
  row++

  // Column headers
  const colHeaders = ['#', 'Date / Time', 'Lot / MO', 'Sh', 'X1', 'X2', 'X3', 'X4', 'X5', 'X̄ Avg', 'R Range', 'X̄ Status', 'R Status']
  const headerRow = ws.getRow(row)
  headerRow.height = 18
  colHeaders.forEach((h, i) => {
    const col  = String.fromCharCode(65 + i)
    const cell = ws.getCell(`${col}${row}`)
    cell.value = h
    styleCell(cell, {
      bold: true, size: 9, fg: C.sectionFg, bg: '1E3A5F',
      align: i >= 4 ? 'center' : 'left',
      borders: border(C.border),
    })
  })
  row++

  // Data rows
  data.forEach((d, idx) => {
    const xbarStatus = getXBarStatus(d.Avg, spec)
    const rStatus    = getRStatus(d.r ?? computeR(d), spec)
    const rVal       = d.r ?? computeR(d)
    const isOoc      = xbarStatus === 'ooc' || rStatus === 'ooc'
    const isWarn     = !isOoc && (xbarStatus === 'warn' || rStatus === 'warn')

    const rowBg = isOoc ? C.rowOoc : isWarn ? C.rowWarn : idx % 2 === 0 ? C.rowOdd : C.rowEven

    const values = [
      idx + 1,
      formatDateTime(d.label),
      d.LotMO,
      d.Shift,
      d.X1, d.X2, d.X3, d.X4, d.X5,
      d.Avg,
      rVal,
      xbarStatus === 'ooc' ? '⚠ OOC' : xbarStatus === 'warn' ? '△ Warn' : '✓ OK',
      rStatus    === 'ooc' ? '⚠ OOC' : rStatus    === 'warn' ? '△ Warn' : '✓ OK',
    ]

    const dataRowObj = ws.getRow(row)
    dataRowObj.height = 16

    values.forEach((v, i) => {
      const col  = String.fromCharCode(65 + i)
      const cell = ws.getCell(`${col}${row}`)
      cell.value = v

      // Base style
      let fg = C.text
      if (i === 11) fg = xbarStatus === 'ooc' ? C.ooc : xbarStatus === 'warn' ? C.warn : C.ok
      if (i === 12) fg = rStatus    === 'ooc' ? C.ooc : rStatus    === 'warn' ? C.warn : C.ok

      // Out-of-spec individual X values
      if (i >= 4 && i <= 8) {
        const xVal = v as number
        if (xVal > spec.MaxVal || xVal < spec.MinVal) fg = C.ooc
      }

      styleCell(cell, {
        size:    i === 0 ? 8 : 9,
        fg,
        bg:      rowBg,
        bold:    i === 9 || i === 10 || isOoc,
        align:   i >= 4 ? 'center' : 'left',
        borders: border(C.border, 'hair'),
        numFmt:  i >= 4 && i <= 10 ? '0.00' : undefined,
        fontName: i >= 4 && i <= 10 ? 'Courier New' : 'Arial',
      })
    })
    row++
  })

  // Totals / summary row
  ws.getRow(row).height = 18
  ws.mergeCells(`A${row}:C${row}`)
  const totLbl = ws.getCell(`A${row}`)
  totLbl.value = `TOTAL: ${data.length} subgroups`
  styleCell(totLbl, { bold: true, size: 9, fg: C.white, bg: C.headerBg, borders: border(C.borderDark) })

  const oocCount  = data.filter(d => getXBarStatus(d.Avg, spec) === 'ooc').length
  const warnCount = data.filter(d => getXBarStatus(d.Avg, spec) === 'warn').length
  const okCount   = data.length - oocCount - warnCount

  ws.mergeCells(`D${row}:F${row}`)
  ws.getCell(`D${row}`).value = `✓ OK: ${okCount}`
  styleCell(ws.getCell(`D${row}`), { bold: true, size: 9, fg: C.ok, bg: C.headerBg, align: 'center', borders: border(C.borderDark) })

  ws.mergeCells(`G${row}:I${row}`)
  ws.getCell(`G${row}`).value = `△ Warn: ${warnCount}`
  styleCell(ws.getCell(`G${row}`), { bold: true, size: 9, fg: C.warn, bg: C.headerBg, align: 'center', borders: border(C.borderDark) })

  ws.mergeCells(`J${row}:M${row}`)
  ws.getCell(`J${row}`).value = `⚠ OOC: ${oocCount}`
  styleCell(ws.getCell(`J${row}`), { bold: true, size: 9, fg: oocCount > 0 ? '#F87171' : C.ok, bg: C.headerBg, align: 'center', borders: border(C.borderDark) })

  // ══════════════════════════════════════════════════════════════════════════
  // SHEET 2: X-Bar Analysis
  // ══════════════════════════════════════════════════════════════════════════
  const wsX = wb.addWorksheet('X-Bar Analysis', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1 },
    views: [{ state: 'normal', showGridLines: false }],
  })

  wsX.columns = [
    { width: 5  }, { width: 18 }, { width: 13 }, { width: 7 },
    { width: 9  }, { width: 9  }, { width: 9  }, { width: 9 }, { width: 9 },
    { width: 11 }, { width: 11 }, { width: 10 }, { width: 16 }, { width: 30 },
  ]

  let rx = 1
  wsX.mergeCells(`A${rx}:N${rx}`)
  const xHdr = wsX.getCell(`A${rx}`)
  xHdr.value = '  X-BAR (X̄) CONTROL CHART ANALYSIS'
  styleCell(xHdr, { bold: true, size: 13, fg: C.white, bg: C.headerBg })
  wsX.getRow(rx).height = 28; rx++

  wsX.mergeCells(`A${rx}:N${rx}`)
  wsX.getCell(`A${rx}`).value = `  Process: ${filters.processName} · Parameter: ${filters.parameter} · UCL: ${spec.UCL.toFixed(2)} · CL: ${spec.CL.toFixed(2)} · LCL: ${spec.LCL.toFixed(2)} · USL: ${spec.MaxVal.toFixed(2)} · LSL: ${spec.MinVal.toFixed(2)}`
  styleCell(wsX.getCell(`A${rx}`), { size: 9, fg: '93C5FD', bg: C.headerBg })
  wsX.getRow(rx).height = 16; rx++

  wsX.mergeCells(`A${rx}:N${rx}`)
  wsX.getCell(`A${rx}`).value = ''
  wsX.getCell(`A${rx}`).fill  = fill(C.accentBlue)
  wsX.getRow(rx).height = 3; rx++

  rx++ // spacer

  const xHeaders = ['#', 'Date / Time', 'Lot / MO', 'Shift', 'X1', 'X2', 'X3', 'X4', 'X5', 'X̄ Mean', 'Std Dev', 'UCL–LCL σ', 'Status', 'Violation Note']
  wsX.getRow(rx).height = 18
  xHeaders.forEach((h, i) => {
    const cell = wsX.getCell(rx, i + 1)
    cell.value = h
    styleCell(cell, { bold: true, size: 9, fg: C.white, bg: C.sectionBg, align: i >= 4 ? 'center' : 'left', borders: border(C.border) })
  })
  rx++

  data.forEach((d, idx) => {
    const vals       = [d.X1, d.X2, d.X3, d.X4, d.X5]
    const mean       = vals.reduce((a, b) => a + b, 0) / 5
    const variance   = vals.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / 4
    const stdDev     = Math.sqrt(variance)
    const sigmaPos   = (spec.UCL - mean) / ((spec.UCL - spec.LCL) / 6)
    const status     = getXBarStatus(d.Avg, spec)
    const isOoc      = status === 'ooc'
    const isWarn     = status === 'warn'
    const rowBg      = isOoc ? C.rowOoc : isWarn ? C.rowWarn : idx % 2 === 0 ? C.rowOdd : C.rowEven

    let violation = ''
    if (d.Avg > spec.MaxVal) violation = `ABOVE USL (${spec.MaxVal.toFixed(2)}) by ${(d.Avg - spec.MaxVal).toFixed(2)}`
    else if (d.Avg < spec.MinVal) violation = `BELOW LSL (${spec.MinVal.toFixed(2)}) by ${(spec.MinVal - d.Avg).toFixed(2)}`
    else if (d.Avg > spec.UCL)   violation = `Above UCL (${spec.UCL.toFixed(2)}) by ${(d.Avg - spec.UCL).toFixed(2)}`
    else if (d.Avg < spec.LCL)   violation = `Below LCL (${spec.LCL.toFixed(2)}) by ${(spec.LCL - d.Avg).toFixed(2)}`

    const rowValues = [
      idx + 1, formatDateTime(d.label), d.LotMO, d.Shift,
      d.X1, d.X2, d.X3, d.X4, d.X5,
      d.Avg, stdDev, sigmaPos,
      status === 'ooc' ? '⚠ OOC' : status === 'warn' ? '△ WARN' : '✓ OK',
      violation,
    ]

    wsX.getRow(rx).height = 15
    rowValues.forEach((v, i) => {
      const cell = wsX.getCell(rx, i + 1)
      cell.value = v
      let fg = C.text
      if (i === 12) fg = status === 'ooc' ? C.ooc : status === 'warn' ? C.warn : C.ok
      if (i === 13 && violation) fg = isOoc ? C.ooc : C.warn
      styleCell(cell, {
        size: 9, fg, bg: rowBg,
        bold: i === 9 && isOoc,
        align: i >= 4 && i <= 11 ? 'center' : 'left',
        borders: border(C.border, 'hair'),
        numFmt: i >= 4 && i <= 11 ? '0.00' : undefined,
        fontName: i >= 4 && i <= 11 ? 'Courier New' : 'Arial',
      })
    })
    rx++
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SHEET 3: R Analysis
  // ══════════════════════════════════════════════════════════════════════════
  const wsR = wb.addWorksheet('R Analysis', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1 },
    views: [{ state: 'normal', showGridLines: false }],
  })

  wsR.columns = [
    { width: 5 }, { width: 18 }, { width: 13 }, { width: 7 },
    { width: 9 }, { width: 9  }, { width: 9  }, { width: 9 }, { width: 9 },
    { width: 11 }, { width: 11 }, { width: 16 }, { width: 28 },
  ]

  let rr = 1
  wsR.mergeCells(`A${rr}:M${rr}`)
  const rHdr = wsR.getCell(`A${rr}`)
  rHdr.value = '  R-CHART (RANGE) ANALYSIS'
  styleCell(rHdr, { bold: true, size: 13, fg: C.white, bg: '065F46' })
  wsR.getRow(rr).height = 28; rr++

  wsR.mergeCells(`A${rr}:M${rr}`)
  wsR.getCell(`A${rr}`).value = `  Process: ${filters.processName} · Parameter: ${filters.parameter} · R-UCL: ${spec.R_UCL.toFixed(2)} · R-CL: ${spec.R_CL.toFixed(2)}`
  styleCell(wsR.getCell(`A${rr}`), { size: 9, fg: '6EE7B7', bg: '065F46' })
  wsR.getRow(rr).height = 16; rr++

  wsR.mergeCells(`A${rr}:M${rr}`)
  wsR.getCell(`A${rr}`).fill = fill('059669')
  wsR.getRow(rr).height = 3; rr++

  rr++

  const rHeaders = ['#', 'Date / Time', 'Lot / MO', 'Shift', 'X1', 'X2', 'X3', 'X4', 'X5', 'R Range', 'R/R-UCL %', 'Status', 'Violation Note']
  wsR.getRow(rr).height = 18
  rHeaders.forEach((h, i) => {
    const cell = wsR.getCell(rr, i + 1)
    cell.value = h
    styleCell(cell, { bold: true, size: 9, fg: C.white, bg: '065F46', align: i >= 4 ? 'center' : 'left', borders: border(C.border) })
  })
  rr++

  data.forEach((d, idx) => {
    const rVal   = d.r ?? computeR(d)
    const rPct   = spec.R_UCL > 0 ? (rVal / spec.R_UCL) * 100 : 0
    const status = getRStatus(rVal, spec)
    const isOoc  = status === 'ooc'
    const isWarn = status === 'warn'
    const rowBg  = isOoc ? C.rowOoc : isWarn ? C.rowWarn : idx % 2 === 0 ? C.rowOdd : C.rowEven

    let violation = ''
    if (rVal > spec.R_UCL) violation = `ABOVE R-UCL (${spec.R_UCL.toFixed(2)}) by ${(rVal - spec.R_UCL).toFixed(2)}`
    else if (rVal > spec.R_UCL * 0.8) violation = `Near R-UCL — ${rPct.toFixed(2)}% of limit`

    const rowValues = [
      idx + 1, formatDateTime(d.label), d.LotMO, d.Shift,
      d.X1, d.X2, d.X3, d.X4, d.X5,
      rVal, rPct,
      status === 'ooc' ? '⚠ OOC' : status === 'warn' ? '△ WARN' : '✓ OK',
      violation,
    ]

    wsR.getRow(rr).height = 15
    rowValues.forEach((v, i) => {
      const cell = wsR.getCell(rr, i + 1)
      cell.value = v
      let fg = C.text
      if (i === 11) fg = status === 'ooc' ? C.ooc : status === 'warn' ? C.warn : C.ok
      if (i === 12 && violation) fg = isOoc ? C.ooc : C.warn
      styleCell(cell, {
        size: 9, fg, bg: rowBg,
        bold: i === 9 && isOoc,
        align: i >= 4 && i <= 10 ? 'center' : 'left',
        borders: border(C.border, 'hair'),
        numFmt: i === 10 ? '0.00"%"' : i >= 4 && i <= 9 ? '0.00' : undefined,
        fontName: i >= 4 && i <= 10 ? 'Courier New' : 'Arial',
      })
    })
    rr++
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SHEET 4: Summary
  // ══════════════════════════════════════════════════════════════════════════
  const wsS = wb.addWorksheet('Summary', {
    views: [{ state: 'normal', showGridLines: false }],
  })

  wsS.columns = [
    { width: 5 }, { width: 20 }, { width: 14 }, { width: 8 },
    { width: 10 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 10 },
    { width: 11 }, { width: 11 }, { width: 16 }, { width: 14 }, { width: 30 },
  ]

  let rs = 1

  wsS.mergeCells(`A${rs}:N${rs}`)
  wsS.getCell(`A${rs}`).value = '  SPC SUMMARY — VIOLATIONS & INTERPRETATION GUIDE'
  styleCell(wsS.getCell(`A${rs}`), { bold: true, size: 13, fg: C.white, bg: C.headerBg })
  wsS.getRow(rs).height = 28; rs++
  rs++

  // ── Violation log ─────────────────────────────────────────────────────────
  wsS.mergeCells(`A${rs}:N${rs}`)
  wsS.getCell(`A${rs}`).value = '  OUT-OF-CONTROL EVENTS'
  styleCell(wsS.getCell(`A${rs}`), { bold: true, size: 9, fg: C.white, bg: C.uslLslBdr })
  wsS.getRow(rs).height = 18; rs++

  const oocRows = data.filter(d => getXBarStatus(d.Avg, spec) === 'ooc' || getRStatus(d.r ?? computeR(d), spec) === 'ooc')

  if (oocRows.length === 0) {
    wsS.mergeCells(`A${rs}:N${rs}`)
    wsS.getCell(`A${rs}`).value = '  ✓ No out-of-control events detected in this period.'
    styleCell(wsS.getCell(`A${rs}`), { size: 10, fg: C.ok, bg: C.kpiGreen, borders: border(C.border) })
    wsS.getRow(rs).height = 20; rs++
  } else {
    const vHeaders = ['#', 'Date / Time', 'Lot / MO', 'Shift', 'X̄ Avg', 'R Range', 'X̄ Status', 'R Status', 'X̄ vs UCL', 'X̄ vs LCL', 'X̄ vs USL', 'X̄ vs LSL', 'R vs R-UCL', 'Action Required']
    wsS.getRow(rs).height = 16
    vHeaders.forEach((h, i) => {
      const cell = wsS.getCell(rs, i + 1)
      cell.value = h
      styleCell(cell, { bold: true, size: 9, fg: C.white, bg: C.uslLslBdr, align: 'center', borders: border(C.border) })
    })
    rs++

    oocRows.forEach((d, idx) => {
      const rVal   = d.r ?? computeR(d)
      const xs     = getXBarStatus(d.Avg, spec)
      const rs2    = getRStatus(rVal, spec)
      wsS.getRow(rs).height = 15

      let action = ''
      if (d.Avg > spec.MaxVal) action = 'STOP — Exceeds USL. Quarantine product. Notify supervisor.'
      else if (d.Avg < spec.MinVal) action = 'STOP — Below LSL. Quarantine product. Notify supervisor.'
      else if (rVal > spec.R_UCL) action = 'Check machine variation. Review fixture & tooling.'
      else if (d.Avg > spec.UCL)  action = 'Process drifting high. Adjust process parameter.'
      else if (d.Avg < spec.LCL)  action = 'Process drifting low. Adjust process parameter.'

      const rowData = [
        idx + 1,
        formatDateTime(d.label),
        d.LotMO,
        d.Shift,
        d.Avg,
        rVal,
        xs === 'ooc' ? '⚠ OOC' : xs === 'warn' ? '△ Warn' : '✓ OK',
        rs2 === 'ooc' ? '⚠ OOC' : rs2 === 'warn' ? '△ Warn' : '✓ OK',
        (d.Avg - spec.UCL).toFixed(2),
        (spec.LCL - d.Avg).toFixed(2),
        (d.Avg - spec.MaxVal).toFixed(2),
        (spec.MinVal - d.Avg).toFixed(2),
        (rVal - spec.R_UCL).toFixed(2),
        action,
      ]

      rowData.forEach((v, i) => {
        const cell = wsS.getCell(rs, i + 1)
        cell.value = v
        let fg = C.text
        if (i === 6) fg = xs  === 'ooc' ? C.ooc : C.ok
        if (i === 7) fg = rs2 === 'ooc' ? C.ooc : C.ok
        if (i >= 8 && i <= 12) {
          const num = parseFloat(String(v))
          fg = num > 0 ? C.ooc : C.ok
        }
        if (i === 13) fg = C.ooc
        styleCell(cell, {
          size: 8, fg, bg: C.rowOoc,
          align: i >= 4 && i <= 12 ? 'center' : 'left',
          borders: border(C.border, 'hair'),
          numFmt: i >= 4 && i <= 12 ? '0.00' : undefined,
          fontName: i >= 4 && i <= 12 ? 'Courier New' : 'Arial',
          bold: i === 13,
        })
      })
      rs++
    })
  }

  rs += 2

  // ── Cpk Interpretation Guide ──────────────────────────────────────────────
  wsS.mergeCells(`A${rs}:N${rs}`)
  wsS.getCell(`A${rs}`).value = '  CPK INTERPRETATION GUIDE (AIAG 4TH EDITION)'
  styleCell(wsS.getCell(`A${rs}`), { bold: true, size: 9, fg: C.white, bg: C.sectionBg })
  wsS.getRow(rs).height = 18; rs++

  const cpkGuide = [
    ['Cpk ≥ 1.67', '≥ 5σ',  'Six Sigma Capable',  'World-class. Reduce inspection frequency.',    C.kpiGreen,  C.kpiGreenBdr],
    ['Cpk ≥ 1.33', '≥ 4σ',  'Capable',             'Meets AIAG Tier-1 standard. Monitor routinely.', C.kpiGreen,  C.kpiGreenBdr],
    ['Cpk ≥ 1.00', '≥ 3σ',  'Marginally Capable',  'Meets minimum. Tighten control. Audit required.', C.kpiAmber,  C.kpiAmberBdr],
    ['Cpk < 1.00', '< 3σ',  'Not Capable',          'STOP. 100% inspection. Corrective action NOW.',   C.kpiRed,    C.kpiRedBdr],
  ]

  const guideHeaders = ['Cpk Range', 'Sigma', 'Classification', 'Action Required', '', '', '', '', '', '', '', '', '', '']
  wsS.getRow(rs).height = 16
  guideHeaders.slice(0, 4).forEach((h, i) => {
    const cell = wsS.getCell(rs, i + 1)
    cell.value = h
    styleCell(cell, { bold: true, size: 9, fg: C.white, bg: '374151', align: 'center', borders: border(C.border) })
  })
  rs++

  cpkGuide.forEach(([range, sigma, cls, action, bg, bdr]) => {
    wsS.getRow(rs).height = 18
    const bStyle = sideBorder(bdr as string, C.border)
    const guideCells = [range, sigma, cls, action]
    guideCells.forEach((v, i) => {
      const cell = wsS.getCell(rs, i + 1)
      cell.value = v
      styleCell(cell, {
        bold: i < 2, size: i < 2 ? 10 : 9,
        fg: bdr as string, bg: bg as string,
        align: i < 3 ? 'center' : 'left',
        borders: bStyle,
        fontName: i < 2 ? 'Courier New' : 'Arial',
      })
    })
    rs++
  })

  // ── Freeze panes on main sheet ────────────────────────────────────────────
  ws.views = [{ state: 'normal', showGridLines: false }]

  // ── Generate and trigger download ─────────────────────────────────────────
  const buffer  = await wb.xlsx.writeBuffer()
  const blob    = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url     = URL.createObjectURL(blob)
  const a       = document.createElement('a')
  const process = filters.processName?.replace(/[^a-zA-Z0-9]/g, '_') ?? 'SPC'
  const param   = filters.parameter?.replace(/[^a-zA-Z0-9]/g, '_') ?? 'Report'
  const date    = new Date().toISOString().slice(0, 10)
  a.href     = url
  a.download = `SPC_Report_${process}_${param}_${date}.xlsx`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}