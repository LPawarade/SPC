import ExcelJS from 'exceljs'
import type { TempRecord, TempSpec } from "@/app/lib/offlineTypes"

const C = {
  headerBg: '0F172A',   headerFg: 'FFFFFF',
  accentBlue: '1A56DB', accentFg: 'FFFFFF',
  sectionBg: '1E3A5F',  sectionFg: 'FFFFFF',
  subBg: 'EFF6FF',      subFg: '1E40AF',
  uslLsl: 'FEE2E2',     uslLslBdr: 'DC2626', uslLslTxt: '991B1B',
  uclLcl: 'FEF3C7',     uclLclBdr: 'D97706', uclLclTxt: '92400E',
  cl: 'EEF2FF',         clBdr: '6366F1',     clTxt: '3730A3',
  rowOdd: 'F8FAFC',     rowEven: 'FFFFFF',
  rowOoc: 'FFF1F2',     rowOocBdr: 'FCA5A5', rowOocTxt: 'DC2626',
  rowWarn: 'FFFBEB',    rowWarnTxt: 'D97706',
  kpiGreen: 'ECFDF5',   kpiGreenBdr: '059669',
  kpiAmber: 'FFFBEB',   kpiAmberBdr: 'D97706',
  kpiRed: 'FFF1F2',     kpiRedBdr: 'DC2626',
  border: 'CBD5E1',     borderDark: '64748B',
  text: '0F172A',       white: 'FFFFFF', tableBg: 'F1F5F9',
  ok: '059669',         warn: 'D97706',       ooc: 'DC2626',
}

function rgb(hex: string) { return { argb: `FF${hex.toUpperCase()}` } }
function fill(hex: string): ExcelJS.Fill { return { type: 'pattern', pattern: 'solid', fgColor: rgb(hex) } }
function border(color: string, style: ExcelJS.BorderStyle = 'thin'): Partial<ExcelJS.Borders> {
  const b = { style, color: rgb(color) }; return { top: b, bottom: b, left: b, right: b }
}
function sideBorder(left: string, other: string): Partial<ExcelJS.Borders> {
  const o = { style: 'thin' as ExcelJS.BorderStyle, color: rgb(other) }
  return { top: o, bottom: o, left: { style: 'medium', color: rgb(left) }, right: o }
}

function getTempStatus(val: number, spec: TempSpec) {
  if (val > spec.max || val < spec.min) return 'ooc'
  if (spec.ucl !== null && val > spec.ucl) return 'warn'
  if (spec.lcl !== null && val < spec.lcl) return 'warn'
  return 'ok'
}

function getViolationNote(val: number, spec: TempSpec) {
  if (val > spec.max) return `ABOVE USL (${spec.max}) by ${(val - spec.max).toFixed(2)}`
  if (val < spec.min) return `BELOW LSL (${spec.min}) by ${(spec.min - val).toFixed(2)}`
  if (spec.ucl !== null && val > spec.ucl) return `Above UCL (${spec.ucl}) by ${(val - spec.ucl).toFixed(2)}`
  if (spec.lcl !== null && val < spec.lcl) return `Below LCL (${spec.lcl}) by ${(spec.lcl - val).toFixed(2)}`
  return ''
}

function styleCell(cell: ExcelJS.Cell, opts: any) {
  cell.font = { name: opts.fontName ?? 'Arial', bold: opts.bold ?? false, size: opts.size ?? 10, color: opts.fg ? rgb(opts.fg) : rgb(C.text) }
  if (opts.bg) cell.fill = fill(opts.bg)
  cell.alignment = { horizontal: opts.align ?? 'left', vertical: opts.valign ?? 'middle', wrapText: opts.wrap ?? false }
  if (opts.borders) cell.border = opts.borders
  if (opts.numFmt) cell.numFmt = opts.numFmt
}

export async function exportTrendExcel(records: TempRecord[], spec: TempSpec, month: string) {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'SPC System — Offline Dashboard'
  wb.created = new Date()

  const reportDate = new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })
  const avgTemp = records.length > 0 ? records.reduce((s, d) => s + d.temp, 0) / records.length : 0

  // ══════════════════════════════════════════════════════════════════════════
  // SHEET 1: Trend Report
  // ══════════════════════════════════════════════════════════════════════════
  const ws = wb.addWorksheet('Trend Report', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    headerFooter: { oddHeader: `&L&"Arial,Bold"&10TEMP TREND REPORT&R&"Arial,Regular"&8OFFLINE DATA · Generated: ${reportDate}` },
    views: [{ state: 'normal', showGridLines: false }],
  })

  ws.columns = [
    { key: 'A', width: 5 }, { key: 'B', width: 14 }, { key: 'C', width: 12 }, { key: 'D', width: 16 },
    { key: 'E', width: 12 }, { key: 'F', width: 16 }, { key: 'G', width: 16 }, { key: 'H', width: 14 }, { key: 'I', width: 20 }
  ]

  let row = 1
  ws.mergeCells(`A${row}:I${row}`)
  const titleCell = ws.getCell(`A${row}`)
  titleCell.value = '  REFRIGERATOR TEMPERATURE TREND REPORT'
  styleCell(titleCell, { bold: true, size: 14, fg: C.headerFg, bg: C.headerBg, align: 'left', fontName: 'Arial' })
  ws.getRow(row).height = 32
  row++

  ws.mergeCells(`A${row}:E${row}`)
  const subCell = ws.getCell(`A${row}`)
  subCell.value = `  ${spec.process} · ${spec.model} · ${spec.machineNo}`
  styleCell(subCell, { size: 9, fg: 'BFDBFE', bg: C.headerBg })
  ws.mergeCells(`F${row}:I${row}`)
  ws.getCell(`F${row}`).value = `OFFLINE DATA  ·  ${reportDate}`
  styleCell(ws.getCell(`F${row}`), { size: 9, fg: '94A3B8', bg: C.headerBg, align: 'right' })
  ws.getRow(row).height = 18; row++

  ws.mergeCells(`A${row}:I${row}`); ws.getCell(`A${row}`).fill = fill(C.accentBlue); ws.getRow(row).height = 3; row++
  row++

  // Spec Info
  ws.mergeCells(`A${row}:E${row}`); ws.getCell(`A${row}`).value = '  DRAWING SPECIFICATION & CONTROL LIMITS'; styleCell(ws.getCell(`A${row}`), { bold: true, size: 9, fg: C.sectionFg, bg: C.sectionBg })
  ws.mergeCells(`G${row}:I${row}`); ws.getCell(`G${row}`).value = '  PROCESS KPI'; styleCell(ws.getCell(`G${row}`), { bold: true, size: 9, fg: C.sectionFg, bg: C.sectionBg })
  row++

  ws.mergeCells(`A${row}:B${row}`); ws.getCell(`A${row}`).value = 'Process & M/C'; styleCell(ws.getCell(`A${row}`), { bold: true, size: 9, bg: C.subBg, borders: border(C.border) })
  ws.mergeCells(`C${row}:E${row}`); ws.getCell(`C${row}`).value = `${spec.process} — ${spec.machineNo}`; styleCell(ws.getCell(`C${row}`), { bold: true, size: 10, bg: C.subBg, borders: border(C.border) })
  
  ws.getCell(`G${row}`).value = 'Avg Temp'; styleCell(ws.getCell(`G${row}`), { bold: true, size: 9, bg: C.rowOdd, borders: sideBorder(C.borderDark, C.border) })
  ws.mergeCells(`H${row}:I${row}`); ws.getCell(`H${row}`).value = avgTemp.toFixed(2); styleCell(ws.getCell(`H${row}`), { bold: true, size: 16, fg: C.text, bg: C.rowOdd, align: 'center', borders: sideBorder(C.borderDark, C.border) })
  ws.getRow(row).height = 22; row++

  ws.mergeCells(`A${row}:B${row}`); ws.getCell(`A${row}`).value = 'Month / Period'; styleCell(ws.getCell(`A${row}`), { bold: true, size: 9, bg: C.rowOdd, borders: border(C.border) })
  ws.mergeCells(`C${row}:E${row}`); ws.getCell(`C${row}`).value = month; styleCell(ws.getCell(`C${row}`), { size: 10, bg: C.rowOdd, borders: border(C.border) })

  ws.getCell(`G${row}`).value = 'Records'; styleCell(ws.getCell(`G${row}`), { bold: true, size: 9, bg: C.rowOdd, borders: sideBorder(C.borderDark, C.border) })
  ws.mergeCells(`H${row}:I${row}`); ws.getCell(`H${row}`).value = `${records.length} pts`; styleCell(ws.getCell(`H${row}`), { bold: true, size: 9, bg: C.rowOdd, align: 'center', borders: sideBorder(C.borderDark, C.border) })
  ws.getRow(row).height = 18; row++

  row++

  // Limits Table
  const limHdr = ws.getCell(`A${row}`); ws.mergeCells(`A${row}:E${row}`); limHdr.value = '  AIAG / ISO CONTROL LIMITS'; styleCell(limHdr, { bold: true, size: 9, fg: C.sectionFg, bg: '374151' }); row++
  ws.getCell(`A${row}`).value = ''; ws.getCell(`B${row}`).value = 'USL / LSL'; ws.getCell(`C${row}`).value = 'UCL / LCL'; ws.getCell(`D${row}`).value = 'CL'; ws.getCell(`E${row}`).value = 'Unit'
  ;['A','B','C','D','E'].forEach(c => styleCell(ws.getCell(`${c}${row}`), { bold: true, size: 8, bg: C.tableBg, align: 'center', borders: border(C.border) })); row++
  
  ws.getCell(`B${row}`).value = `${spec.max.toFixed(2)} / ${spec.min.toFixed(2)}`; styleCell(ws.getCell(`B${row}`), { bold: true, size: 10, fg: C.uslLslTxt, bg: C.uslLsl, align: 'center', borders: sideBorder(C.uslLslBdr, C.border) })
  ws.getCell(`C${row}`).value = `${spec.ucl?.toFixed(2) ?? '-'} / ${spec.lcl?.toFixed(2) ?? '-'}`; styleCell(ws.getCell(`C${row}`), { bold: true, size: 10, fg: C.uclLclTxt, bg: C.uclLcl, align: 'center', borders: sideBorder(C.uclLclBdr, C.border) })
  ws.getCell(`D${row}`).value = spec.cl?.toFixed(2) ?? '-'; styleCell(ws.getCell(`D${row}`), { bold: true, size: 10, fg: C.clTxt, bg: C.cl, align: 'center', borders: sideBorder(C.clBdr, C.border) })
  ws.getCell(`E${row}`).value = spec.unit; styleCell(ws.getCell(`E${row}`), { bold: true, size: 10, fg: C.text, bg: C.rowOdd, align: 'center', borders: sideBorder(C.borderDark, C.border) })
  row++; row++

  // Data Table
  ws.mergeCells(`A${row}:I${row}`); ws.getCell(`A${row}`).value = `  RAW DATA — ${records.length} RECORDS  ·  OOC highlighted in red`; styleCell(ws.getCell(`A${row}`), { bold: true, size: 9, fg: C.sectionFg, bg: C.sectionBg }); row++
  const headers = ['#', 'Date', 'Time', `Temp (${spec.unit})`, 'Judgement', 'Status', 'Violation Note']
  headers.forEach((h, i) => { const c = String.fromCharCode(65+i); ws.getCell(`${c}${row}`).value = h; styleCell(ws.getCell(`${c}${row}`), { bold: true, size: 9, fg: C.white, bg: '1E3A5F', align: i>2?'center':'left', borders: border(C.border) }) })
  ws.mergeCells(`G${row}:I${row}`)
  row++

  records.forEach((d, idx) => {
    const st = getTempStatus(d.temp, spec)
    const isOoc = st === 'ooc'
    const isWarn = st === 'warn'
    const note = getViolationNote(d.temp, spec)
    const rowBg = isOoc ? C.rowOoc : isWarn ? C.rowWarn : idx % 2 === 0 ? C.rowOdd : C.rowEven

    const vals = [idx + 1, d.date, d.time, d.temp, d.judgement, st.toUpperCase(), note]
    vals.forEach((v, i) => {
      const c = String.fromCharCode(65+i)
      const cell = ws.getCell(`${c}${row}`)
      cell.value = v
      styleCell(cell, { size: 9, bg: rowBg, bold: i===3||(i===6 && isOoc), align: i>2?'center':'left', borders: border(C.border, 'hair'), numFmt: i===3?'0.00':undefined, fg: i===5||i===6 ? (isOoc ? C.ooc : isWarn ? C.warn : C.ok) : C.text })
    })
    ws.mergeCells(`G${row}:I${row}`)
    row++
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SHEET 2: Action Log
  // ══════════════════════════════════════════════════════════════════════════
  const wsS = wb.addWorksheet('Summary & Violations', { views: [{ state: 'normal', showGridLines: false }] })
  wsS.columns = [{ width: 5 }, { width: 14 }, { width: 10 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 30 }]
  let rs = 1
  wsS.mergeCells(`A${rs}:G${rs}`); wsS.getCell(`A${rs}`).value = '  SPC SUMMARY — VIOLATIONS & INTERPRETATION GUIDE'; styleCell(wsS.getCell(`A${rs}`), { bold: true, size: 13, fg: C.white, bg: C.headerBg }); wsS.getRow(rs).height = 28; rs++; rs++;
  
  wsS.mergeCells(`A${rs}:G${rs}`); wsS.getCell(`A${rs}`).value = '  OUT-OF-CONTROL EVENTS'; styleCell(wsS.getCell(`A${rs}`), { bold: true, size: 9, fg: C.white, bg: C.uslLslBdr }); wsS.getRow(rs).height = 18; rs++;
  
  const badRows = records.filter(d => getTempStatus(d.temp, spec) !== 'ok')

  if (badRows.length === 0) {
    wsS.mergeCells(`A${rs}:G${rs}`); wsS.getCell(`A${rs}`).value = '  ✓ No out-of-control events detected.'; styleCell(wsS.getCell(`A${rs}`), { size: 10, fg: C.ok, bg: C.kpiGreen, borders: border(C.border) }); rs++;
  } else {
    ['#', 'Date', 'Time', 'Temp', 'Status', 'Violation', 'Action Required'].forEach((h, i) => { const c = String.fromCharCode(65+i); wsS.getCell(`${c}${rs}`).value = h; styleCell(wsS.getCell(`${c}${rs}`), { bold: true, size: 9, fg: C.white, bg: C.uslLslBdr, align: 'center', borders: border(C.border) }) }); rs++
    badRows.forEach((d, idx) => {
      let act = ''
      if (d.temp > spec.max) act = 'STOP — Exceeds USL. Check cooling unit.'
      else if (d.temp < spec.min) act = 'STOP — Below LSL. Check sensor calibration.'
      else act = 'Monitor trend. Adjust control parameter.'
      
      const vR = [idx + 1, d.date, d.time, d.temp, getTempStatus(d.temp, spec).toUpperCase(), getViolationNote(d.temp, spec), act]
      vR.forEach((v, i) => { const c = String.fromCharCode(65+i); wsS.getCell(`${c}${rs}`).value = v; styleCell(wsS.getCell(`${c}${rs}`), { size: 9, bg: act.includes('STOP') ? C.rowOoc : C.rowWarn, align: i>2?'center':'left', fg: i>=4 && String(v).includes('OOC') ? C.ooc : C.text, borders: border(C.border, 'hair') }) }); rs++
    })
  }

  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = `SPC_Refri_${spec.machineNo}_${month}.xlsx`
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url)
}
