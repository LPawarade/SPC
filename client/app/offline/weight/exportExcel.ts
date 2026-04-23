import ExcelJS from 'exceljs'
import type { WeightRecord, WeightSpec } from "@/app/lib/offlineTypes";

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
  text: '0F172A',       textMuted: '64748B',  white: 'FFFFFF', tableBg: 'F1F5F9',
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

function styleCell(cell: ExcelJS.Cell, opts: any) {
  cell.font = { name: opts.fontName ?? 'Arial', bold: opts.bold ?? false, size: opts.size ?? 10, color: opts.fg ? rgb(opts.fg) : rgb(C.text) }
  if (opts.bg) cell.fill = fill(opts.bg)
  cell.alignment = { horizontal: opts.align ?? 'left', vertical: opts.valign ?? 'middle', wrapText: opts.wrap ?? false }
  if (opts.borders) cell.border = opts.borders
  if (opts.numFmt) cell.numFmt = opts.numFmt
}

export async function exportWeightExcel(
  records: WeightRecord[],
  spec: WeightSpec,
  cpk: number,
  avgI: number,
  avgMR: number,
  month: string,
  shift: string,
) {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'SPC System — Offline Dashboard'
  wb.created = new Date()

  const [cpkBg, cpkBdr] = cpkColor(cpk)
  const reportDate = new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })

  // ══════════════════════════════════════════════════════════════════════════
  // SHEET 1: I-MR Report
  // ══════════════════════════════════════════════════════════════════════════
  const ws = wb.addWorksheet('I-MR Report', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    headerFooter: { oddHeader: `&L&"Arial,Bold"&10I-MR SPC MONITORING REPORT&R&"Arial,Regular"&8OFFLINE DATA · Generated: ${reportDate}` },
    views: [{ state: 'normal', showGridLines: false }],
  })

  ws.columns = [
    { key: 'A', width: 4 }, { key: 'B', width: 14 }, { key: 'C', width: 8 }, { key: 'D', width: 8 },
    { key: 'E', width: 12 }, { key: 'F', width: 12 }, { key: 'G', width: 12 }, { key: 'H', width: 12 },
    { key: 'I', width: 12 }, { key: 'J', width: 14 }, { key: 'K', width: 14 }, { key: 'L', width: 4 },
    { key: 'M', width: 14 }, { key: 'N', width: 12 }
  ]

  let row = 1
  ws.mergeCells(`A${row}:N${row}`)
  const titleCell = ws.getCell(`A${row}`)
  titleCell.value = '  I-MR SPC MONITORING REPORT (WEIGHT/OIL)'
  styleCell(titleCell, { bold: true, size: 14, fg: C.headerFg, bg: C.headerBg, align: 'left', fontName: 'Arial' })
  ws.getRow(row).height = 32
  row++

  ws.mergeCells(`A${row}:I${row}`)
  const subCell = ws.getCell(`A${row}`)
  subCell.value = `  ${spec.product} · ${spec.model} · ${spec.parameter} · ${spec.mcNo}`
  styleCell(subCell, { size: 9, fg: 'BFDBFE', bg: C.headerBg })
  ws.mergeCells(`J${row}:N${row}`)
  ws.getCell(`J${row}`).value = `OFFLINE DATA  ·  ${reportDate}`
  styleCell(ws.getCell(`J${row}`), { size: 9, fg: '94A3B8', bg: C.headerBg, align: 'right' })
  ws.getRow(row).height = 18; row++

  ws.mergeCells(`A${row}:N${row}`); ws.getCell(`A${row}`).fill = fill(C.accentBlue); ws.getRow(row).height = 3; row++
  row++

  // Spec Info
  ws.mergeCells(`A${row}:I${row}`); ws.getCell(`A${row}`).value = '  DRAWING SPECIFICATION & CONTROL LIMITS'; styleCell(ws.getCell(`A${row}`), { bold: true, size: 9, fg: C.sectionFg, bg: C.sectionBg })
  ws.mergeCells(`K${row}:N${row}`); ws.getCell(`K${row}`).value = '  PROCESS KPI'; styleCell(ws.getCell(`K${row}`), { bold: true, size: 9, fg: C.sectionFg, bg: C.sectionBg })
  row++

  ws.mergeCells(`A${row}:C${row}`); ws.getCell(`A${row}`).value = 'Process / Parameter'; styleCell(ws.getCell(`A${row}`), { bold: true, size: 9, bg: C.subBg, borders: border(C.border) })
  ws.mergeCells(`D${row}:I${row}`); ws.getCell(`D${row}`).value = `${spec.product} — ${spec.parameter}`; styleCell(ws.getCell(`D${row}`), { bold: true, size: 10, bg: C.subBg, borders: border(C.border) })
  
  ws.getCell(`K${row}`).value = 'Cpk Index'; styleCell(ws.getCell(`K${row}`), { bold: true, size: 9, bg: cpkBg, borders: sideBorder(cpkBdr, C.border) })
  ws.mergeCells(`L${row}:N${row}`); ws.getCell(`L${row}`).value = cpk.toFixed(2); styleCell(ws.getCell(`L${row}`), { bold: true, size: 16, fg: cpkBdr, bg: cpkBg, align: 'center', borders: sideBorder(cpkBdr, C.border) })
  ws.getRow(row).height = 22; row++

  ws.mergeCells(`A${row}:C${row}`); ws.getCell(`A${row}`).value = 'Machine & Model'; styleCell(ws.getCell(`A${row}`), { bold: true, size: 9, bg: C.rowOdd, borders: border(C.border) })
  ws.mergeCells(`D${row}:I${row}`); ws.getCell(`D${row}`).value = `${spec.mcNo} · ${spec.model}`; styleCell(ws.getCell(`D${row}`), { size: 10, bg: C.rowOdd, borders: border(C.border) })

  ws.getCell(`K${row}`).value = 'Capability'; styleCell(ws.getCell(`K${row}`), { bold: true, size: 9, bg: cpkBg, borders: sideBorder(cpkBdr, C.border) })
  ws.mergeCells(`L${row}:N${row}`); ws.getCell(`L${row}`).value = cpkVerdict(cpk); styleCell(ws.getCell(`L${row}`), { bold: true, size: 9, fg: cpkBdr, bg: cpkBg, wrap: true, borders: sideBorder(cpkBdr, C.border) })
  ws.getRow(row).height = 18; row++

  ws.mergeCells(`A${row}:C${row}`); ws.getCell(`A${row}`).value = 'Target Avg I / MR'; styleCell(ws.getCell(`A${row}`), { bold: true, size: 9, bg: C.cl, borders: border(C.border) })
  ws.mergeCells(`D${row}:I${row}`); ws.getCell(`D${row}`).value = `${avgI.toFixed(3)} / ${avgMR.toFixed(3)}`; styleCell(ws.getCell(`D${row}`), { bold: true, size: 10, fg: C.clTxt, bg: C.cl, borders: border(C.border) })
  
  ws.getCell(`K${row}`).value = 'Unit'; styleCell(ws.getCell(`K${row}`), { bold: true, size: 9, bg: C.rowOdd, borders: border(C.border) })
  ws.mergeCells(`L${row}:N${row}`); ws.getCell(`L${row}`).value = spec.unit; styleCell(ws.getCell(`L${row}`), { size: 10, bg: C.rowOdd, align: 'center', borders: border(C.border) })
  ws.getRow(row).height = 18; row++
  row++

  // Limits Table
  const limHdr = ws.getCell(`A${row}`); ws.mergeCells(`A${row}:I${row}`); limHdr.value = '  AIAG / ISO SPC CONTROL LIMITS'; styleCell(limHdr, { bold: true, size: 9, fg: C.sectionFg, bg: '374151' }); row++
  ws.mergeCells(`B${row}:C${row}`); ws.mergeCells(`D${row}:E${row}`); ws.getCell(`A${row}`).value = ''; ws.getCell(`B${row}`).value = 'USL / LSL'; ws.getCell(`D${row}`).value = 'I-UCL / I-LCL'; ws.getCell(`F${row}`).value = 'CL'; ws.getCell(`G${row}`).value = 'MR-UCL'; ws.getCell(`H${row}`).value = 'MR-CL'; ws.getCell(`I${row}`).value = 'Unit'
  ;['A','B','D','F','G','H','I'].forEach(c => styleCell(ws.getCell(`${c}${row}`), { bold: true, size: 8, bg: C.tableBg, align: 'center', borders: border(C.border) })); row++
  
  ws.mergeCells(`B${row}:C${row}`); ws.mergeCells(`D${row}:E${row}`);
  ws.getCell(`B${row}`).value = `${spec.drawingMax.toFixed(2)} / ${spec.drawingMin.toFixed(2)}`; styleCell(ws.getCell(`B${row}`), { bold: true, size: 10, fg: C.uslLslTxt, bg: C.uslLsl, align: 'center', borders: sideBorder(C.uslLslBdr, C.border) })
  ws.getCell(`D${row}`).value = `${spec.ucl?.toFixed(2) ?? '-'} / ${spec.lcl?.toFixed(2) ?? '-'}`; styleCell(ws.getCell(`D${row}`), { bold: true, size: 10, fg: C.uclLclTxt, bg: C.uclLcl, align: 'center', borders: sideBorder(C.uclLclBdr, C.border) })
  ws.getCell(`F${row}`).value = spec.cl?.toFixed(3) ?? '-'; styleCell(ws.getCell(`F${row}`), { bold: true, size: 10, fg: C.clTxt, bg: C.cl, align: 'center', borders: sideBorder(C.clBdr, C.border) })
  // ✅ FIX: mrUcl และ mrCl อาจเป็น null → ใช้ optional chaining + fallback '-'
  ws.getCell(`G${row}`).value = spec.mrUcl?.toFixed(3) ?? '-'; styleCell(ws.getCell(`G${row}`), { bold: true, size: 10, fg: C.uclLclTxt, bg: C.uclLcl, align: 'center', borders: sideBorder(C.uclLclBdr, C.border) })
  ws.getCell(`H${row}`).value = spec.mrCl?.toFixed(3) ?? '-'; styleCell(ws.getCell(`H${row}`), { bold: true, size: 10, fg: C.clTxt, bg: C.cl, align: 'center', borders: sideBorder(C.clBdr, C.border) })
  row++; row++

  // Data Table
  ws.mergeCells(`A${row}:N${row}`); ws.getCell(`A${row}`).value = `  RAW DATA — ${records.length} RECORDS  ·  OOC highlighted in red`; styleCell(ws.getCell(`A${row}`), { bold: true, size: 9, fg: C.sectionFg, bg: C.sectionBg }); row++
  const headers = ['#', 'Date', 'Time', 'Shift', 'Lot / MO', 'Smpl', 'Value (I)', 'Moving R', 'I Status', 'MR Status', 'Violation Note']
  headers.forEach((h, i) => { const c = String.fromCharCode(65+i); ws.getCell(`${c}${row}`).value = h; styleCell(ws.getCell(`${c}${row}`), { bold: true, size: 9, fg: C.white, bg: '1E3A5F', align: i>3?'center':'left', borders: border(C.border) }) })
  ws.mergeCells(`K${row}:N${row}`)
  row++

  records.forEach((d, idx) => {
    let violation = ''
    let isOoc = false
    if (d.value > spec.drawingMax) { violation = `ABOVE USL (${spec.drawingMax})`; isOoc = true }
    else if (d.value < spec.drawingMin) { violation = `BELOW LSL (${spec.drawingMin})`; isOoc = true }
    else if (spec.ucl && d.value > spec.ucl) { violation = `Above I-UCL (${spec.ucl})`; isOoc = true }
    else if (spec.lcl && d.value < spec.lcl) { violation = `Below I-LCL (${spec.lcl})`; isOoc = true }
    // ✅ FIX: guard null ก่อนเปรียบเทียบ mrUcl
    else if (spec.mrUcl != null && d.mr > spec.mrUcl) { violation = `Above MR-UCL (${spec.mrUcl})`; isOoc = true }

    const isWarn = (!isOoc && spec.ucl && spec.lcl && (d.value > spec.ucl - (spec.ucl-spec.lcl)/6 || d.value < spec.lcl + (spec.ucl-spec.lcl)/6))
    const rowBg = isOoc ? C.rowOoc : isWarn ? C.rowWarn : idx % 2 === 0 ? C.rowOdd : C.rowEven

    const iStatus = isOoc && violation.includes('I-UCL') || violation.includes('I-LCL') || violation.includes('USL') || violation.includes('LSL') ? '⚠ OOC' : '✓ OK'
    const mrStatus = isOoc && violation.includes('MR-UCL') ? '⚠ OOC' : '✓ OK'

    const vals = [idx + 1, d.date, d.time, d.shift, d.lot, d.smpl, d.value, d.mr, iStatus, mrStatus, violation]
    vals.forEach((v, i) => {
      const c = String.fromCharCode(65+i)
      const cell = ws.getCell(`${c}${row}`)
      cell.value = v
      styleCell(cell, { size: 9, bg: rowBg, bold: i===6||i===7||(i===10 && isOoc), align: i>3?'center':'left', borders: border(C.border, 'hair'), numFmt: i===6||i===7?'0.000':undefined, fg: i===8||i===9||i===10 ? (isOoc && v.toString().includes('OOC') || v.toString().includes('ABOVE') || v.toString().includes('BELOW') ? C.ooc : C.ok) : C.text })
    })
    ws.mergeCells(`K${row}:N${row}`)
    row++
  })

  // ══════════════════════════════════════════════════════════════════════════
  // SHEET 2: Action Log
  // ══════════════════════════════════════════════════════════════════════════
  const wsS = wb.addWorksheet('Summary & Violations', { views: [{ state: 'normal', showGridLines: false }] })
  wsS.columns = [{ width: 5 }, { width: 14 }, { width: 10 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 30 }]
  let rs = 1
  wsS.mergeCells(`A${rs}:H${rs}`); wsS.getCell(`A${rs}`).value = '  SPC SUMMARY — VIOLATIONS & INTERPRETATION GUIDE'; styleCell(wsS.getCell(`A${rs}`), { bold: true, size: 13, fg: C.white, bg: C.headerBg }); wsS.getRow(rs).height = 28; rs++; rs++;
  
  wsS.mergeCells(`A${rs}:H${rs}`); wsS.getCell(`A${rs}`).value = '  OUT-OF-CONTROL EVENTS'; styleCell(wsS.getCell(`A${rs}`), { bold: true, size: 9, fg: C.white, bg: C.uslLslBdr }); wsS.getRow(rs).height = 18; rs++;
  
  const badRows = records.filter(d => {
    return (
      d.value > spec.drawingMax ||
      d.value < spec.drawingMin ||
      (spec.ucl != null && d.value > spec.ucl) ||
      (spec.lcl != null && d.value < spec.lcl) ||
      // ✅ FIX: guard null ก่อนเปรียบเทียบ mrUcl
      (spec.mrUcl != null && d.mr > spec.mrUcl)
    )
  })

  if (badRows.length === 0) {
    wsS.mergeCells(`A${rs}:H${rs}`); wsS.getCell(`A${rs}`).value = '  ✓ No out-of-control events detected.'; styleCell(wsS.getCell(`A${rs}`), { size: 10, fg: C.ok, bg: C.kpiGreen, borders: border(C.border) }); rs++;
  } else {
    const vH = ['#', 'Date', 'Time', 'Value (I)', 'MR', 'I Status', 'MR Status', 'Action Required']
    vH.forEach((h, i) => { const c = String.fromCharCode(65+i); wsS.getCell(`${c}${rs}`).value = h; styleCell(wsS.getCell(`${c}${rs}`), { bold: true, size: 9, fg: C.white, bg: C.uslLslBdr, align: 'center', borders: border(C.border) }) }); rs++
    badRows.forEach((d, idx) => {
      let act = ''
      if (d.value > spec.drawingMax) act = 'STOP — Exceeds USL. Quarantine product.'
      else if (d.value < spec.drawingMin) act = 'STOP — Below LSL. Quarantine product.'
      // ✅ FIX: guard null ก่อนเปรียบเทียบ mrUcl
      else if (spec.mrUcl != null && d.mr > spec.mrUcl) act = 'Check machine variation & mechanism.'
      else if (spec.ucl != null && d.value > spec.ucl) act = 'Process drifting high. Adjust parameter.'
      else if (spec.lcl != null && d.value < spec.lcl) act = 'Process drifting low. Adjust parameter.'

      const iStatus = act.includes('STOP') || act.includes('Process') ? '⚠ OOC' : '✓ OK'
      const mrStatus = act.includes('machine variation') ? '⚠ OOC' : '✓ OK'
      
      const vR = [idx + 1, d.date, d.time, d.value, d.mr, iStatus, mrStatus, act]
      vR.forEach((v, i) => { const c = String.fromCharCode(65+i); wsS.getCell(`${c}${rs}`).value = v; styleCell(wsS.getCell(`${c}${rs}`), { size: 9, bg: C.rowOoc, align: i>2?'center':'left', fg: i>=5 && String(v).includes('OOC') ? C.ooc : C.text, borders: border(C.border, 'hair') }) }); rs++
    })
  }

  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = `SPC_Weight_${spec.parameter.replace(/\s+/g, '')}_${month}.xlsx`
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url)
}