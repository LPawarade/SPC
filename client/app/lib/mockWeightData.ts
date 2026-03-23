// mockWeightData.ts -- SPC System / Offline / Weight Amount
// Matches actual I-MR Control Chart screenshot exactly

export type WeightShift     = 'A' | 'B' | 'C'
export type WeightJudgement = 'OK' | 'NG'

export interface WeightSpec {
  product:    string
  parameter:  string
  model:      string
  mcNo:       string
  unit:       string
  // Drawing spec
  drawingMax: number   // Max (USL)
  drawingAvg: number   // Avg (Nominal)
  drawingMin: number   // Min (LSL)
  // Chart limits
  ucl:        number   // I-Chart UCL
  cl:         number   // I-Chart CL
  lcl:        number   // I-Chart LCL
  mrUcl:      number   // MR-Chart UCL
  mrCl:       number   // MR-Chart CL
  frequency:  string   // Sampling frequency
}

export interface WeightRecord {
  id:         number
  date:       string        // 'YYYY-MM-DD'
  shift:      WeightShift
  time:       string        // 'HH:mm:ss'
  value:      number        // Individual measurement (mg)
  mr:         number        // Moving Range
  lot:        string
  smpl:       string        // Sample ID e.g. 'TJ293'
  judgement:  WeightJudgement
}

export interface WeightDataset {
  spec:    WeightSpec
  records: WeightRecord[]
}

// Spec -- from actual screenshot
export const WEIGHT_SPEC: WeightSpec = {
  product:    'FDB Unit',
  parameter:  'Adhesive amount',
  model:      'Oil Amount after Oil fill',
  mcNo:       'Adhesive amount',
  unit:       'mg',
  drawingMax: 0.050,
  drawingAvg: 0.030,
  drawingMin: 0.010,
  ucl:        0.022,
  cl:         0.017,
  lcl:        0.012,
  mrUcl:      0.007,
  mrCl:       0.004,
  frequency:  '1 time / every 2 hrs',
}

function isOK(v: number): WeightJudgement {
  return v >= WEIGHT_SPEC.drawingMin && v <= WEIGHT_SPEC.drawingMax ? 'OK' : 'NG'
}

// Raw data -- matches screenshot exactly
// [date, shift, time, value, lot, smpl]
const RAW: Array<[string, WeightShift, string, number, string, string]> = [
  ['2026-03-04', 'A', '10:10:20', 0.020, 'F2963TB001', 'TJ293'],
  ['2026-03-04', 'B', '07:55:14', 0.020, 'F2963TB001', 'TJ293'],
  ['2026-03-05', 'A', '09:17:54', 0.019, 'F2963TB002', 'TJ293'],
  ['2026-03-06', 'A', '06:16:21', 0.017, 'F2963TB003', 'TJ293'],
  ['2026-03-06', 'A', '07:26:34', 0.017, 'F2963TB003', 'TJ293'],
  ['2026-03-06', 'B', '09:09:07', 0.019, 'F2963TC001', 'TJ293'],
  ['2026-03-06', 'C', '12:20:04', 0.016, 'F2963TC002', 'TJ293'],
  ['2026-03-06', 'C', '16:56:55', 0.018, 'F2963TC002', 'TJ293'],
  ['2026-03-07', 'A', '12:03:47', 0.017, 'F2963TD001', 'TJ293'],
  ['2026-03-07', 'A', '14:10:42', 0.017, 'F2963TD002', 'TJ293'],
  ['2026-03-07', 'B', '16:18:38', 0.017, 'F2963TE001', 'TJ293'],
  ['2026-03-07', 'B', '07:30:20', 0.020, 'F2963TE002', 'TJ293'],
  ['2026-03-08', 'A', '07:30:25', 0.020, 'F2963TE002', 'TJ293'],
  ['2026-03-09', 'A', '07:27:43', 0.019, 'F2963TE002', 'TJ293'],
  ['2026-03-09', 'B', '09:23:11', 0.020, 'F2963TE002', 'TJ293'],
  ['2026-03-09', 'C', '14:47:47', 0.018, 'F2963TE003', 'TJ293'],
  ['2026-03-09', 'C', '15:18:44', 0.018, 'F2963TE003', 'TJ293'],
  ['2026-03-09', 'C', '17:39:18', 0.019, 'F2963TE003', 'TJ293'],
  ['2026-03-10', 'A', '07:46:46', 0.019, 'F2963TF001', 'TJ293'],
  ['2026-03-10', 'A', '09:06:43', 0.018, 'F2963TF001', 'TJ293'],
  ['2026-03-11', 'A', '07:00:00', 0.017, 'F2963TF002', 'TJ293'],
  ['2026-03-11', 'B', '15:00:00', 0.019, 'F2963TF002', 'TJ293'],
  ['2026-03-12', 'A', '07:00:00', 0.018, 'F2963TG001', 'TJ293'],
  ['2026-03-12', 'B', '15:30:00', 0.017, 'F2963TG001', 'TJ293'],
  ['2026-03-12', 'C', '23:00:00', 0.020, 'F2963TG002', 'TJ293'],
  ['2026-03-13', 'A', '07:00:00', 0.016, 'F2963TG002', 'TJ293'],
  ['2026-03-13', 'B', '15:00:00', 0.018, 'F2963TH001', 'TJ293'],
  ['2026-03-14', 'A', '07:00:00', 0.019, 'F2963TH001', 'TJ293'],
  ['2026-03-14', 'B', '15:00:00', 0.017, 'F2963TH002', 'TJ293'],
  ['2026-03-14', 'C', '23:00:00', 0.018, 'F2963TH002', 'TJ293'],
  ['2026-03-15', 'A', '07:00:00', 0.020, 'F2963TI001', 'TJ293'],
  ['2026-03-15', 'B', '15:00:00', 0.017, 'F2963TI001', 'TJ293'],
  ['2026-03-16', 'A', '07:00:00', 0.019, 'F2963TI002', 'TJ293'],
  ['2026-03-16', 'C', '23:00:00', 0.018, 'F2963TI002', 'TJ293'],
  ['2026-03-17', 'A', '07:00:00', 0.016, 'F2963TJ001', 'TJ293'],
  ['2026-03-17', 'B', '15:00:00', 0.020, 'F2963TJ001', 'TJ293'],
  ['2026-03-18', 'A', '07:00:00', 0.018, 'F2963TJ002', 'TJ293'],
  ['2026-03-18', 'B', '15:00:00', 0.017, 'F2963TJ002', 'TJ293'],
  ['2026-03-19', 'A', '07:30:00', 0.019, 'F2963TK001', 'TJ293'],
  ['2026-03-19', 'C', '23:00:00', 0.018, 'F2963TK001', 'TJ293'],
]

export const WEIGHT_RECORDS: WeightRecord[] = RAW.map(
  ([date, shift, time, value, lot, smpl], i) => ({
    id:        i + 1,
    date,
    shift:     shift as WeightShift,
    time,
    value,
    mr:        i === 0 ? 0 : Math.abs(value - RAW[i - 1][3]),
    lot,
    smpl,
    judgement: isOK(value),
  })
)

export const MOCK_WEIGHT: WeightDataset = {
  spec:    WEIGHT_SPEC,
  records: WEIGHT_RECORDS,
}

// CPK calculation (I-MR method, d2=1.128 for n=2)
export function computeWeightCpk(records: WeightRecord[]): number {
  if (records.length < 2) return 0
  const values = records.map(r => r.value)
  const xBar   = values.reduce((a, b) => a + b, 0) / values.length
  const mrBar  = records.slice(1).reduce((a, r) => a + r.mr, 0) / (records.length - 1)
  const sigma  = mrBar / 1.128
  if (sigma === 0) return 0
  return Math.min(
    (WEIGHT_SPEC.drawingMax - xBar) / (3 * sigma),
    (xBar - WEIGHT_SPEC.drawingMin) / (3 * sigma),
  )
}

export function getWeightAvailableMonths(): string[] {
  return [...new Set(WEIGHT_RECORDS.map(r => r.date.slice(0, 7)))].sort()
}

export function filterWeightByMonth(yearMonth: string): WeightRecord[] {
  return WEIGHT_RECORDS.filter(r => r.date.startsWith(yearMonth))
}

export function filterWeightByShift(records: WeightRecord[], shift: WeightShift | 'ALL'): WeightRecord[] {
  if (shift === 'ALL') return records
  return records.filter(r => r.shift === shift)
}