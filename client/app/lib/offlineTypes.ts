// ✅ แก้เป็น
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
  UCL: number
  CL: number
  LCL: number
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
  process: string
  machineNo: string
  model: string
  max: number
  ucl: number
  cl: number
  lcl: number
  min: number
  unit: string
}

export interface TempRecord {
  id: number
  date: string
  time: string
  temp: number
  judgement: TempJudgement
}

// offlineTypes.ts — แก้ getTempStatus
// offlineTypes.ts — แก้ getTempStatus
export function getTempStatus(temp: number, spec: TempSpec): TempStatus {
  // OOC: เกิน USL หรือต่ำกว่า LSL
  if (temp > spec.max || temp < spec.min) return 'ooc'

  // Warn: อยู่ระหว่าง USL–UCL หรือ LCL–LSL
  if (temp > spec.ucl || temp < spec.lcl) return 'warn'

  // Warn zone ภายใน UCL–LCL (ใกล้ขอบ)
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
  drawingAvg: number   // ← เพิ่ม
  drawingMin: number
  ucl: number
  cl: number
  lcl: number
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
  if (records.length < 2) return 0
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
  lotMO: string | null   // ← เพิ่ม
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