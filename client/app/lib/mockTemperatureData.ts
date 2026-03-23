// ============================================================
// mockTemperatureData.ts — SPC System / Offline / Temperature
// Spec includes UCL/CL/LCL matching actual screenshots
// ============================================================

export type TempMode      = 'refrigerator' | 'oven'
export type TempJudgement = 'OK' | 'NG'

export interface TempSpec {
  process:   string
  model:     string
  machineNo: string
  // Drawing spec (hard limits)
  max:       number   // USL
  min:       number   // LSL
  // Control limits (statistical)
  ucl:       number
  cl:        number
  lcl:       number
  unit:      string
}

export interface TempRecord {
  id:        number
  date:      string
  shift?:    'A' | 'B' | 'C'
  time:      string
  temp:      number
  judgement: TempJudgement
}

export interface TempDataset {
  mode:    TempMode
  spec:    TempSpec
  records: TempRecord[]
}

// ── Specs (values read from actual screenshots) ────────────────────────────
const REFRIG_SPEC: TempSpec = {
  process:   'REFRIGERATOR',
  model:     'ALL',
  machineNo: 'FSFZ-002',
  max:       -40,    // USL — from screenshot SPEC MAX = -40
  min:       -50,    // LSL — from screenshot SPEC MIN = -50
  ucl:       -41,    // UCL — control limit upper
  cl:        -43,    // CL  — center line
  lcl:       -45,    // LCL — control limit lower
  unit:      '°C',
}

const OVEN_SPEC: TempSpec = {
  process:   'Oven (Epo-tek) (Head)',
  model:     'X3067, X3092',
  machineNo: 'OVN-011',
  max:       110,    // USL — from screenshot MAX = 110
  min:       100,    // LSL — from screenshot MIN = 100
  ucl:       108,    // UCL
  cl:        106,    // CL
  lcl:       104,    // LCL
  unit:      '°C',
}

// ── Helpers ────────────────────────────────────────────────────────────────
type S = 'A' | 'B' | 'C'

function mkR(id: number, date: string, time: string, temp: number): TempRecord {
  return { id, date, time, temp, judgement: temp <= -40 && temp >= -50 ? 'OK' : 'NG' }
}

function mkO(id: number, date: string, shift: S, time: string, temp: number): TempRecord {
  return { id, date, shift, time, temp, judgement: temp === 0 || (temp >= 100 && temp <= 110) ? 'OK' : 'NG' }
}

// ── Refrigerator Records (มี.ค. 2026) ─────────────────────────────────────
const REFRIG_RECORDS: TempRecord[] = [
  mkR(1,  '2026-03-01', '10:16:34', -41.77), mkR(2,  '2026-03-02', '10:13:26', -41.70),
  mkR(3,  '2026-03-04', '10:07:09', -40.97), mkR(4,  '2026-03-05', '10:14:02', -41.66),
  mkR(5,  '2026-03-06', '10:00:53', -41.44), mkR(6,  '2026-03-07', '10:02:45', -41.59),
  mkR(7,  '2026-03-08', '10:09:37', -41.40), mkR(8,  '2026-03-09', '10:01:28', -39.26),
  mkR(9,  '2026-03-10', '10:03:20', -41.27), mkR(10, '2026-03-11', '10:15:13', -41.23),
  mkR(11, '2026-03-12', '09:15:00', -41.55), mkR(12, '2026-03-13', '10:30:00', -42.10),
  mkR(13, '2026-03-14', '08:45:00', -41.88), mkR(14, '2026-03-15', '11:00:00', -41.33),
  mkR(15, '2026-03-16', '09:30:00', -41.77), mkR(16, '2026-03-17', '10:15:00', -42.01),
  mkR(17, '2026-03-18', '14:00:00', -41.45), mkR(18, '2026-03-19', '09:00:00', -41.88),
  mkR(19, '2026-03-20', '10:45:00', -41.66), mkR(20, '2026-03-21', '08:30:00', -43.11),
  mkR(21, '2026-03-22', '11:15:00', -41.44), mkR(22, '2026-03-23', '10:00:00', -41.23),
]

// ── Oven Records (ม.ค. 2026) ──────────────────────────────────────────────
const OVEN_RECORDS: TempRecord[] = [
  mkO(1,  '2026-01-03', 'A', '07:00:00', 0),      mkO(2,  '2026-01-03', 'B', '15:00:00', 0),
  mkO(3,  '2026-01-03', 'C', '23:00:00', 0),      mkO(4,  '2026-01-04', 'A', '07:00:00', 0),
  mkO(5,  '2026-01-04', 'B', '15:00:00', 0),      mkO(6,  '2026-01-04', 'C', '23:00:00', 0),
  mkO(7,  '2026-01-05', 'C', '02:45:28', 107.62), mkO(8,  '2026-01-05', 'A', '07:31:15', 107.37),
  mkO(9,  '2026-01-05', 'B', '21:48:53', 107.72), mkO(10, '2026-01-06', 'A', '08:39:59', 106.89),
  mkO(11, '2026-01-06', 'B', '15:00:00', 0),      mkO(12, '2026-01-06', 'C', '23:00:00', 0),
  mkO(13, '2026-01-07', 'A', '07:00:00', 0),      mkO(14, '2026-01-07', 'B', '15:00:00', 0),
  mkO(15, '2026-01-07', 'C', '23:00:00', 0),      mkO(16, '2026-01-08', 'A', '07:00:00', 0),
  mkO(17, '2026-01-08', 'B', '15:00:00', 0),      mkO(18, '2026-01-08', 'C', '23:00:00', 0),
  mkO(19, '2026-01-09', 'A', '07:00:00', 0),      mkO(20, '2026-01-09', 'B', '15:00:00', 0),
  mkO(21, '2026-01-09', 'C', '23:00:00', 0),      mkO(22, '2026-01-10', 'B', '15:00:00', 0),
  mkO(23, '2026-01-10', 'C', '23:00:00', 0),      mkO(24, '2026-01-11', 'A', '07:00:00', 0),
  mkO(25, '2026-01-11', 'B', '15:00:00', 0),      mkO(26, '2026-01-11', 'C', '23:00:00', 0),
  mkO(27, '2026-01-12', 'B', '15:00:00', 0),      mkO(28, '2026-01-12', 'C', '23:00:00', 0),
  mkO(29, '2026-01-13', 'A', '07:00:00', 0),      mkO(30, '2026-01-13', 'B', '15:00:00', 0),
]

// ── Exports ────────────────────────────────────────────────────────────────
export const MOCK_TEMPERATURE: Record<TempMode, TempDataset> = {
  refrigerator: { mode: 'refrigerator', spec: REFRIG_SPEC, records: REFRIG_RECORDS },
  oven:         { mode: 'oven',         spec: OVEN_SPEC,   records: OVEN_RECORDS   },
}

export function getAvailableMonths(mode: TempMode): string[] {
  return [...new Set(MOCK_TEMPERATURE[mode].records.map(r => r.date.slice(0, 7)))].sort()
}

export function filterByMonth(mode: TempMode, yearMonth: string): TempRecord[] {
  return MOCK_TEMPERATURE[mode].records.filter(r => r.date.startsWith(yearMonth))
}

// ── Status helper (used by page component) ────────────────────────────────
export type TempStatus = 'ok' | 'warn' | 'ooc'

export function getTempStatus(temp: number, spec: TempSpec): TempStatus {
  if (temp > spec.max || temp < spec.min) return 'ooc'
  if (temp > spec.ucl || temp < spec.lcl) return 'ooc'
  const warn = (spec.ucl - spec.lcl) / 6
  if (temp > spec.ucl - warn || temp < spec.lcl + warn) return 'warn'
  return 'ok'
}