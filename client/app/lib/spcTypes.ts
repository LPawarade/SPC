'use client'

// ============================================================
// spcTypes.ts — Types สำหรับระบบ In-line SPC
// ============================================================

// ── Filter dropdown options ──────────────────────────────────────────────
export interface TypeOption {
  TypeID: number
  Type:   string
}

export interface ModelOption {
  FullModelID:   number
  FullModelName: string
}

export interface ProcessOption {
  ProcessName: string
}

export interface ParameterOption {
  Parameter: string
}

export interface MachineOption {
  ProcessID:    number
  Machine:      string
  SpecInlineID: number
}

// ── Selected filter state ─────────────────────────────────────────────────
export interface InlineFilters {
  typeId?:      number
  typeName?:    string
  modelId?:     number
  modelName?:   string
  processName?: string
  parameter?:   string
  machine?:     string
  specId?:      number
  startDate?:   string   // 'YYYY-MM-DD'
  endDate?:     string   // 'YYYY-MM-DD'
  shift?:       string   // 'A' | 'B' | 'C' | '' (ทุก shift)
}

// ── Spec / Control Limits จาก FDB_Master ─────────────────────────────────
export interface InlineSpec {
  SpecInlineID: number
  MaxVal:       number   // USL
  AvgVal:       number   // Nominal
  MinVal:       number   // LSL
  UCL:          number
  CL:           number
  LCL:          number
  R_UCL:        number
  R_CL:         number
  R_LCL:        number
  Unit:         string
  Frequency:    string
}

// ── Raw data point จาก FDB_QC SP ─────────────────────────────────────────
export interface RawDataPoint {
  ID:       number
  DateTime: string
  LotMO:    string
  Shift:    string
  X1:       number
  X2:       number
  X3:       number
  X4:       number
  X5:       number
  Avg:      number
}

// ── Processed chart data point ────────────────────────────────────────────
export interface ChartDataPoint extends RawDataPoint {
  r:     number
  label: string
}

// ── SPC Status ────────────────────────────────────────────────────────────
export type SPCStatus = 'ok' | 'warn' | 'ooc'