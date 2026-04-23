'use client'

// app/lib/offlineTypes.ts

// ── Process ───────────────────────────────────────────────────────────────
export type OfflineProcess = 'Oven' | 'Frige' | 'Adh' | 'Oil'

// ── Filter dropdown options ───────────────────────────────────────────────
export interface OfflineTypeOption {
  TypeID: number
  Type: string
}

export interface OfflineModelOption {
  ModelCoreID: number
  FullModelName: string
}

export interface OfflineMachineOption {
  SpecOfflineID: number
  ProcessName: string
  Machine: string
}

// ── Spec / Control Limits จาก DB ─────────────────────────────────────────
// ── Spec / Control Limits จาก DB ─────────────────────────────────────────
export interface OfflineSpec {
  Type: string
  ModelCoreName: string
  ProcessName: string
  Machine: string
  MaxVal: number
  UCL: number | null
  CL: number | null
  LCL: number | null
  MinVal: number
  I_Max: number | null
  I_Min: number | null
  MR_Max: number | null
  MR_CL:  number | null   // ← เพิ่มบรรทัดนี้
  MR_Min: number | null
  // WHY: Oil ใช้ R-chart ต่างจาก Adh ที่ใช้ MR-chart
  R_UCL: number | null
  R_CL: number | null
  R_LCL: number | null
  Unit: string
  Frequency: string
  SpecOfflineID: number
}

// ── SPC Status ────────────────────────────────────────────────────────────
export type OfflineSPCStatus = 'ok' | 'warn' | 'ooc'

// ── Temperature (Oven / Frige) ────────────────────────────────────────────
export type TempStatus = 'ok' | 'warn' | 'ooc'
export type TempJudgement = 'OK' | 'NG'

export interface TempSpec {
  process: OfflineProcess
  machineNo: string
  model: string
  max: number
  ucl: number | null
  cl: number | null
  lcl: number | null
  min: number
  unit: string
  iMax: number | null   // ← เพิ่ม
  iMin: number | null   // ← เพิ่ม
  mrMax: number | null  // ← เพิ่ม
  mrMin: number | null  // ← เพิ่ม
}

export interface TempRecord {
  id: number
  date: string
  shift?: 'A' | 'B' | 'C'
  time: string
  temp: number
  judgement: TempJudgement
  lotMO?: string | null
}

// WHY: แก้ getTempStatus ให้รองรับ ucl/lcl เป็น null
// Oven ไม่มี UCL/CL/LCL ใน DB → ถ้า null ให้ข้าม warn zone check
// ไม่เช่นนั้น null จะถูก coerce เป็น 0 → ทุก temp จะเป็น ooc หมด
//
// Logic:
//   ooc  = เกิน max หรือต่ำกว่า min (Spec limit)
//   warn = อยู่ระหว่าง UCL-max หรือ min-LCL (ถ้ามี control limits)
//          หรือใกล้ขอบ UCL/LCL ±1/6 ของช่วง (ถ้ามี)
//   ok   = อยู่ใน control limits
export function getTempStatus(temp: number, spec: TempSpec): TempStatus {
  // OOC — เกินขอบ spec
  if (temp >= spec.max || temp <= spec.min) return 'ooc'

  // Warn — ใช้ UCL/LCL ถ้ามี, fallback ไป I-Max/I-Min ถ้าไม่มี (เช่น Oven)
  const warnUpper = spec.ucl !== null ? spec.ucl : spec.iMax
  const warnLower = spec.lcl !== null ? spec.lcl : spec.iMin

  if (warnUpper !== null && warnLower !== null) {
    if (temp >= warnUpper || temp <= warnLower) return 'warn'
  }

  return 'ok'
}
// ── Weight ────────────────────────────────────────────────────────────────
export type WeightShift = 'A' | 'B' | 'C'
export type WeightJudgement = 'OK' | 'NG'
export type WeightStatus = 'ok' | 'warn' | 'ooc'

export interface WeightSpec {
  product: string
  parameter: string
  model: string
  mcNo: string
  drawingMax: number
  drawingAvg: number
  drawingMin: number
  // WHY: UCL/CL/LCL อาจเป็น null ได้ถ้า process ยังไม่ได้ set control limits
  ucl: number | null
  cl: number | null
  lcl: number | null
  mrUcl: number | null
  mrCl: number | null
  unit: string
  frequency: string
}

export interface WeightRecord {
  id: number
  date: string
  time: string
  shift: WeightShift
  value: number // mapped to avg
  head: string | null
  x1: number | null
  x2: number | null
  x3: number | null
  x4: number | null
  x5: number | null
  mr: number
  lot: string
  smpl: string
  judgement: WeightJudgement
}

export function computeWeightCpk(records: WeightRecord[], spec: WeightSpec): number {
  // WHY: ถ้าไม่มี UCL/LCL → ไม่สามารถคำนวณ Cpk ได้
  if (records.length < 2) return 0
  if (spec.ucl === null || spec.lcl === null) return 0

  const vals = records.map(r => r.value)
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length
  const mrs = records.slice(1).map((r, i) => Math.abs(r.value - records[i].value))
  const mrBar = mrs.reduce((s, v) => s + v, 0) / mrs.length
  const sigma = mrBar / 1.128
  if (sigma === 0) return 0
  const cpu = (spec.ucl - mean) / (3 * sigma)
  const cpl = (mean - spec.lcl) / (3 * sigma)
  return Math.min(cpu, cpl)
}

// ── Data row จาก DB ───────────────────────────────────────────────────────
export interface OfflineDataRow {
  id: number
  dateTime: string
  lotMOID: number | null
  lotMO: string | null
  shift: string
  specOfflineID: number
  head: string | null
  x1: number | null; x2: number | null; x3: number | null
  x4: number | null; x5: number | null
  avg: number | null
}

// ── Refrigerator Daily / Shift ──────────────────────────────────────────────────
export type DailyShift = 'A' | 'B' | 'C'

interface ShiftRange { label: DailyShift; startH: number; startM: number; endH: number; endM: number }
const SHIFT_SCHEDULE: ShiftRange[] = [
  { label: 'A', startH: 7, startM: 0, endH: 15, endM: 9 },
  { label: 'B', startH: 15, startM: 10, endH: 22, endM: 59 },
  { label: 'C', startH: 23, startM: 0, endH: 6, endM: 59 },
]

export function deriveShift(timeStr: string): DailyShift | null {
  if (!timeStr) return null
  const [hStr, mStr] = timeStr.split(':')
  const h = parseInt(hStr, 10); const m = parseInt(mStr, 10)
  if (isNaN(h) || isNaN(m)) return null
  const t = h * 60 + m
  for (const s of SHIFT_SCHEDULE) {
    const start = s.startH * 60 + s.startM
    const end = s.endH * 60 + s.endM
    if (start <= end) { if (t >= start && t <= end) return s.label }
    else { if (t >= start || t <= end) return s.label }
  }
  return null
}

export interface RefrigDailyRecord {
  id: number
  date: string
  time: string
  shift: DailyShift
  temp: number
  judge: 'OK' | 'NG'
  mcNo: string
  lotMO?: string | null
}

export interface RefrigDailySpec {
  machineNo: string
  specMax: number
  specMin: number
  upperControl: number
  control: number
  lowerControl: number
  unit: string
}

export function getAvgTemp(records: RefrigDailyRecord[]): number {
  if (!records.length) return 0
  return records.reduce((s, r) => s + r.temp, 0) / records.length
}

// เพิ่มต่อท้ายไฟล์ offlineTypes.ts

/**
 * WHY: แต่ละ process มี spec limits ต่างกัน
 * - Frige: Max, UCL, CL, LCL, Min, Avg
 * - Oven:  Max, Min, Avg  (ไม่มี UCL/CL/LCL)
 * - Adh/Oil: DrawingMax, I-Max, CL, I-Min, DrawingMin, MR-Max, MR-Min
 * ฟังก์ชันนี้คืนเฉพาะ cells ที่มีค่า (ไม่ null) เพื่อให้ UI แสดงเฉพาะส่วนที่มีข้อมูล
 */
export interface SpecCell {
  label: string
  value: number | null
  color: string
}

export function getTempSpecCells(spec: TempSpec, avg: number | null): SpecCell[] {
  const cells: SpecCell[] = []

  cells.push({ label: 'USL', value: spec.max, color: '#be123c' })
  if (spec.ucl !== null) cells.push({ label: 'UCL', value: spec.ucl, color: '#b45309' })
  if (spec.cl !== null) cells.push({ label: 'CL', value: spec.cl, color: '#059669' })
  if (spec.lcl !== null) cells.push({ label: 'LCL', value: spec.lcl, color: '#b45309' })
  cells.push({ label: 'LSL', value: spec.min, color: '#be123c' })

  if (spec.iMax !== null && spec.iMax !== 0) cells.push({ label: 'I-Max', value: spec.iMax, color: '#7c3aed' })
  if (spec.iMin !== null && spec.iMin !== 0) cells.push({ label: 'I-Min', value: spec.iMin, color: '#7c3aed' })
  if (spec.mrMax !== null && spec.mrMax !== 0) cells.push({ label: 'MR-Max', value: spec.mrMax, color: '#0891b2' })
  if (spec.mrMin !== null && spec.mrMin !== 0) cells.push({ label: 'MR-Min', value: spec.mrMin, color: '#0891b2' })

  cells.push({ label: 'Avg', value: avg, color: 'var(--accent-600)' })
  return cells
}