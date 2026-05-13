// app/lib/offlineTypes.ts
'use client'

export type OfflineProcess = 'Oven' | 'Frige' | 'Adh' | 'Oil'

export interface OfflineTypeOption {
  TypeID: number
  Type: string
}

export interface OfflineModelOption {
  FullModelID:   number | null
  ModelCoreID:   number
  FullModelName: string
}

export interface OfflineMachineOption {
  SpecOfflineID: number
  ProcessName: string
  Machine: string
  ProcessID: number
}

export interface OfflineSpec {
  Type: string
  ModelCoreName: string
  FullModelID: number | null   // ← เพิ่ม
  ProcessName: string
  Machine: string
  ProcessID: number
  MaxVal: number
  UCL: number | null
  CL: number | null
  LCL: number | null
  MinVal: number
  I_Max: number | null
  I_CL:  number | null  // ← I-Chart center line
  I_Min: number | null
  MR_Max: number | null
  MR_CL:  number | null
  MR_Min: number | null
  R_UCL: number | null
  R_CL: number | null
  R_LCL: number | null
  Unit: string
  Frequency: string
  SpecOfflineID: number
}

export type OfflineSPCStatus = 'ok' | 'warn' | 'ooc'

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
  processId: number
  unit: string
  iMax: number | null
  iCl: number | null   // ← I-Chart center line
  iMin: number | null
  mrMax: number | null
  mrCl: number | null  // ← MR-Chart center line
  mrMin: number | null
  rUcl: number | null
  rCl: number | null
  rLcl: number | null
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

export function getTempStatus(temp: number, spec: TempSpec): TempStatus {
  if (temp >= spec.max || temp <= spec.min) return 'ooc'

  const warnUpper = spec.ucl !== null ? spec.ucl : spec.iMax
  const warnLower = spec.lcl !== null ? spec.lcl : spec.iMin

  if (warnUpper !== null && warnLower !== null) {
    if (temp >= warnUpper || temp <= warnLower) return 'warn'
  }

  return 'ok'
}

export type WeightShift = 'A' | 'B' | 'C'
export type WeightJudgement = 'OK' | 'NG'
export type WeightStatus = 'ok' | 'warn' | 'ooc'

export interface WeightSpec {
  product: string
  parameter: string
  model: string
  processId: number
  mcNo: string
  drawingMax: number
  drawingAvg: number
  drawingMin: number
  ucl: number | null
  cl: number | null
  lcl: number | null
  mrUcl: number | null
  mrCl: number | null
  mrLcl: number | null
  unit: string
  frequency: string
}

export interface WeightRecord {
  id: number
  date: string
  time: string
  shift: WeightShift
  value: number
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
  processId: number
  unit: string
}

export function getAvgTemp(records: RefrigDailyRecord[]): number {
  const valid = records.filter(r => {
    const isNP = (r.lotMO ?? '').trim().toUpperCase() === 'NP'
    return !isNP && r.temp != null && !isNaN(r.temp)
  })
  if (!valid.length) return 0
  return valid.reduce((s, r) => s + r.temp, 0) / valid.length
}

export interface SpecCell {
  label: string
  value: number | null
  color: string
}

export function getTempSpecCells(spec: TempSpec, avg: number | null): SpecCell[] {
  const cells: SpecCell[] = []

  cells.push({ label: 'Max', value: spec.max, color: '#be123c' })
  // WHY: UCL/CL/LCL แสดงเฉพาะเมื่อมีข้อมูล (Frige มี, Oven ไม่มี)
  if (spec.ucl !== null) cells.push({ label: 'UCL', value: spec.ucl, color: '#b45309' })
  if (spec.cl !== null) cells.push({ label: 'CL', value: spec.cl, color: '#059669' })
  if (spec.lcl !== null) cells.push({ label: 'LCL', value: spec.lcl, color: '#b45309' })
  cells.push({ label: 'Min', value: spec.min, color: '#be123c' })
  // WHY: R-UCL/R-CL/R-LCL แสดงถ้ามีข้อมูล (Oven, Frige, Oil)
  if (spec.rUcl !== null) cells.push({ label: 'R-UCL', value: spec.rUcl, color: '#059669' })
  if (spec.rCl !== null) cells.push({ label: 'R-CL', value: spec.rCl, color: '#059669' })
  if (spec.rLcl !== null) cells.push({ label: 'R-LCL', value: spec.rLcl, color: '#059669' })

  if (avg !== null) {
    cells.push({ label: 'Avg', value: avg, color: 'var(--text-600)' })
  }

  // WHY: I-Max/I-Min แสดงถ้ามีข้อมูล (Adh)
  if (spec.iMax !== null) cells.push({ label: 'I-Max', value: spec.iMax, color: '#7c3aed' })
  if (spec.iMin !== null) cells.push({ label: 'I-Min', value: spec.iMin, color: '#7c3aed' })
  // WHY: MR-Max/MR-Min แสดงถ้ามีข้อมูล
  if (spec.mrMax !== null) cells.push({ label: 'MR-Max', value: spec.mrMax, color: '#0891b2' })
  if (spec.mrMin !== null) cells.push({ label: 'MR-Min', value: spec.mrMin, color: '#0891b2' })

  return cells
}