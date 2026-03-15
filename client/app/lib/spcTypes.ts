// client/app/lib/spcTypes.ts
// ── Types สำหรับระบบ In-line SPC ──────────────────────────────────────────

// ── Filter dropdown options ──────────────────────────────────────────────
export interface ModelOption {
  FullModelID:   number
  FullModelName: string
}

export interface ProcessOption {
  ProcessID:   number
  ProcessName: string
}

export interface ParameterOption {
  ProcessID: number
  Parameter: string
}

export interface MachineOption {
  ProcessID:    number
  Machine:      string
  SpecInlineID: number
}

// ── Selected filter state ─────────────────────────────────────────────────
export interface InlineFilters {
  modelId?:    number
  modelName?:  string
  processName?: string
  parameter?:  string
  machine?:    string
  specId?:     number   // resolved เมื่อ เลือก machine ครบ
  startDate?:  string   // 'YYYY-MM-DD'
  endDate?:    string   // 'YYYY-MM-DD'
  shift?:      string   // 'A' | 'B' | 'C' | '' (ทุก shift)
}

// ── Spec / Control Limits จาก FDB_Master ─────────────────────────────────
export interface InlineSpec {
  SpecInlineID: number
  MaxVal:       number   // USL (Upper Spec Limit)
  AvgVal:       number   // Nominal
  MinVal:       number   // LSL (Lower Spec Limit)
  UCL:          number   // X-bar Upper Control Limit
  CL:           number   // X-bar Center Line
  LCL:          number   // X-bar Lower Control Limit
  R_UCL:        number   // R-chart Upper Control Limit
  R_CL:         number   // R-chart Center Line (R-bar)
  R_LCL:        number   // R-chart Lower Control Limit (usually 0)
  Unit:         string   // e.g. 'μm'
  Frequency:    string   // e.g. '5 pcs / 2 times / shift'
}

// ── Raw data point จาก FDB_QC SP ─────────────────────────────────────────
export interface RawDataPoint {
  ID:       number
  DateTime: string   // ISO datetime string
  LotMO:    string
  Shift:    string
  X1:       number
  X2:       number
  X3:       number
  X4:       number
  X5:       number
  Avg:      number   // computed column จาก DB
}

// ── Processed chart data point (Avg + R คำนวณแล้ว) ────────────────────────
export interface ChartDataPoint extends RawDataPoint {
  r:      number    // R = max(X1-X5) - min(X1-X5)
  label:  string    // formatted datetime label สำหรับ X-axis
}

// ── SPC Status ──────────────────────────────────────────────────────────
export type SPCStatus = 'ok' | 'warn' | 'ooc'