'use client'

// app/lib/offlineTypes.ts

// ── Process ───────────────────────────────────────────────────────────────
export type OfflineProcess = 'Oven' | 'Frige' | 'Weight' | 'Adh' | 'Oil'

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
export interface OfflineSpec {
  Type: string
  ModelCoreName: string
  ProcessName: string
  Machine: string
  MaxVal: number
  // WHY: Oven ไม่มี UCL/CL/LCL ใน DB → nullable
  // ถ้า null แปลว่า process นี้ไม่ใช้ control limits
  UCL: number | null
  CL: number | null
  LCL: number | null
  MinVal: number
  I_Max: number
  I_Min: number
  MR_Max: number
  MR_Min: number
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
  // WHY: Oven ไม่มี UCL/CL/LCL → nullable
  // getTempStatus จะ skip warn zone check ถ้า null
  ucl: number | null
  cl: number | null
  lcl: number | null
  min: number
  unit: string
}

export interface TempRecord {
  id: number
  date: string
  shift?: 'A' | 'B' | 'C'
  time: string
  temp: number
  judgement: TempJudgement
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
  // OOC: เกิน Spec limit เสมอ ไม่ว่าจะมี UCL/LCL หรือไม่
  if (temp > spec.max || temp < spec.min) return 'ooc'

  // ถ้าไม่มี control limits (Oven) → ไม่มี warn zone
  // ทุก temp ที่อยู่ใน spec ถือว่า ok
  if (spec.ucl === null || spec.lcl === null) return 'ok'

  // Warn: อยู่ระหว่าง Spec limit กับ Control limit
  if (temp > spec.ucl || temp < spec.lcl) return 'warn'

  // Warn zone ภายใน UCL–LCL (ใกล้ขอบ ±1/6 ของช่วง control)
  const warn = (spec.ucl - spec.lcl) / 6
  if (temp > spec.ucl - warn || temp < spec.lcl + warn) return 'warn'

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
  mrUcl: number
  mrCl: number
  unit: string
  frequency: string
}

export interface WeightRecord {
  id: number
  date: string
  time: string
  shift: WeightShift
  value: number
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

// ── Refrigerator Daily ────────────────────────────────────────────────────
export type DailyShift = 'A' | 'B' | 'C'

export interface RefrigDailyRecord {
  id: number
  date: string
  time: string
  shift: DailyShift
  temp: number
  judge: 'OK' | 'NG'
  mcNo: string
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