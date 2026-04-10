// lib/excelBuilder.ts
// WHY: แยก Excel export infrastructure ออกมาจาก page components
//
// ปัญหาเดิม: OvenPage, RefrigeratorPage, WeightPage ต่างมี exportXxxExcel()
// ที่ copy โครงสร้างกัน ~80% ต่างกันแค่ header text, columns, และ data mapping
// ถ้าต้องการเปลี่ยน style (สี font, ขนาด header) ต้องแก้ 3 ไฟล์พร้อมกัน
//
// วิธีที่เลือก: แยก "infrastructure" (fill, font, header row, blob download)
// ออกมาเป็น shared functions แต่ให้แต่ละ page ยังเขียน data mapping ของตัวเอง
// เพราะ data structure ต่างกันมากพอที่การ merge เป็น function เดียวจะซับซ้อนเกิน
//
// WHY ไม่ merge เป็น function เดียวที่รับ config object:
//   - Oven: 5 columns, TempRecord[]
//   - Weight: 9 columns, WeightRecord[] + cpk/avgI/avgMR metadata
//   - Refrigerator Trend: 5 columns, TempRecord[]
//   → config object จะใหญ่มากและ type ซับซ้อน อ่านยากกว่าการ share แค่ helpers

// ── Type ──────────────────────────────────────────────────────────────────
// WHY: import ExcelJS แบบ lazy (dynamic import ใน caller)
// เพราะ exceljs เป็น heavy library (~500KB)
// ไม่ต้องการใน initial bundle → ลด Time to Interactive

export type ExcelWorksheet = import('exceljs').Worksheet
export type ExcelWorkbook   = import('exceljs').Workbook

// ── Style helpers ─────────────────────────────────────────────────────────

/**
 * WHY: ExcelJS ต้องการ fill object ที่มี type/pattern/fgColor ทุกครั้ง
 * การ inline object นี้ทุกที่ทำให้โค้ดซ้ำและอ่านยาก
 * helper นี้ทำให้เขียนแค่ fill('FF0F172A') แทนที่จะเขียน 5 บรรทัด
 */
export function excelFill(argbHex: string) {
  return {
    type: 'pattern' as const,
    pattern: 'solid' as const,
    fgColor: { argb: argbHex },
  }
}

/**
 * WHY: รูปแบบ font ใน report ใช้แค่ 3 parameter (color, bold, size)
 * การ inline object ซ้ำหลายสิบครั้งใน export function ทำให้อ่านยาก
 * ถ้าต้องการเปลี่ยน base font family ของ report แก้ที่เดียว
 */
export function excelFont(argbHex: string, bold = false, size = 9) {
  return { color: { argb: argbHex }, bold, size }
}

// ── Report header ─────────────────────────────────────────────────────────

/**
 * WHY: ทุก offline report มี header row เหมือนกัน
 * (merged cells A1:ExN, dark background, white bold text, height 28)
 * แยกเป็น function เพื่อ enforce consistency ของ report style
 *
 * @param ws        - ExcelJS Worksheet
 * @param title     - ข้อความ header เช่น "OVEN TEMPERATURE TREND REPORT"
 * @param lastCol   - column สุดท้ายที่ merge เช่น 'E' หรือ 'I'
 */
export function writeReportHeader(
  ws: ExcelWorksheet,
  title: string,
  lastCol: string,
): void {
  ws.mergeCells(`A1:${lastCol}1`)
  const cell = ws.getCell('A1')
  cell.value = title
  cell.font = excelFont('FFFFFFFF', true, 14)
  cell.fill = excelFill('FF0F172A')
  cell.alignment = { horizontal: 'center', vertical: 'middle' }
  ws.getRow(1).height = 28
}

/**
 * WHY: metadata rows (Process, M/C No, Period, UCL, CL ฯลฯ) มีรูปแบบเดียวกันทุก report
 * label อยู่ column A (สีเทา bold), value อยู่ column B (สีดำ)
 * แยกเป็น function เพื่อไม่ต้อง repeat forEach pattern ใน ทุก export function
 *
 * @param ws    - ExcelJS Worksheet
 * @param rows  - array ของ [label, value] โดยจะเริ่มเขียนที่ row 2
 */
export function writeMetaRows(
  ws: ExcelWorksheet,
  rows: [string, string | number][],
): void {
  rows.forEach(([label, value], i) => {
    const row = ws.getRow(i + 2)
    row.getCell(1).value = label
    row.getCell(1).font = excelFont('FF64748B', true)
    row.getCell(2).value = value
    row.getCell(2).font = excelFont('FF0F172A')
    row.height = 16
  })
}

/**
 * WHY: column header row (row 11) มีรูปแบบเดียวกันทุก report
 * (dark blue background, white bold text, centered)
 * รับ array ของ header names และ column letters เพื่อ flexibility
 *
 * @param ws      - ExcelJS Worksheet
 * @param headers - array ของ header label เช่น ['Date', 'Time', 'Temp']
 * @param rowNum  - row number ที่จะเขียน (default 11 ตาม convention ของ report นี้)
 */
export function writeColumnHeaders(
  ws: ExcelWorksheet,
  headers: string[],
  rowNum = 11,
): void {
  const cols = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
  const hRow = ws.getRow(rowNum)
  hRow.height = 18
  headers.forEach((h, i) => {
    const cell = ws.getCell(`${cols[i]}${rowNum}`)
    cell.value = h
    cell.font = excelFont('FFFFFFFF', true)
    cell.fill = excelFill('FF1E3A5F')
    cell.alignment = { horizontal: 'center', vertical: 'middle' }
  })
}

// ── Row background helpers ────────────────────────────────────────────────

/**
 * WHY: สีพื้นหลัง row ขึ้นอยู่กับ status และ row parity (zebra striping)
 * pattern นี้ใช้เหมือนกันใน Oven, Refrigerator (Trend), Weight
 * รวมไว้ที่เดียวเพื่อให้ visual consistency เหมือนกันทุก report
 */
export function getRowBgArgb(
  status: 'ooc' | 'warn' | 'ok',
  rowIndex: number,
): string {
  if (status === 'ooc')  return 'FFFFF1F2'  // red tint
  if (status === 'warn') return 'FFFFFBEB'  // amber tint
  // WHY: zebra striping ช่วยให้อ่านง่ายเมื่อ print
  return rowIndex % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF'
}

/**
 * WHY: สีของ status text ใน column "Status"
 * ใช้เหมือนกันใน Oven, Refrigerator (Trend), Weight
 */
export function getStatusArgb(status: 'ooc' | 'warn' | 'ok'): string {
  return status === 'ooc'  ? 'FFDC2626'
       : status === 'warn' ? 'FFD97706'
       :                     'FF059669'
}

// ── Blob download ─────────────────────────────────────────────────────────

/**
 * WHY: ทุก export function ใช้ pattern เดียวกันในการ trigger download
 * (writeBuffer → Blob → createObjectURL → click → revokeObjectURL)
 * แยกเป็น function เพื่อ:
 *   1. ไม่ต้อง repeat 6 บรรทัดนี้ทุก export function
 *   2. revokeObjectURL ถูกเรียกเสมอ ไม่มีโอกาสลืม → ป้องกัน memory leak
 *
 * @param workbook - ExcelJS Workbook ที่พร้อม download
 * @param filename - ชื่อไฟล์ที่จะ save เช่น "Oven_Trend_OV-01_2025-01.xlsx"
 */
export async function downloadWorkbook(
  workbook: ExcelWorkbook,
  filename: string,
): Promise<void> {
  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob(
    [buffer],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  )
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  // WHY: revokeObjectURL ต้องเรียกหลัง click ไม่ใช่ก่อน
  // ถ้าเรียกก่อน browser อาจยังไม่ได้เริ่ม download → URL ถูก revoke ก่อนใช้
  URL.revokeObjectURL(url)
}