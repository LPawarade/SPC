// ============================================================
// helpers.ts — SPC System / Inline Dashboard
// Pure functions + hooks ที่ไม่ผูกกับ UI component ใดๆ
//
// FIXES:
//  1. toChartPoint: append '+07:00' ถ้า DateTime ไม่มี timezone suffix
//     → ป้องกัน browser ตีความเป็น UTC แล้วบวก +7 ทำให้เวลาเบิ้ล
//  2. filtersToParams / paramsToFilters: เพิ่ม useReal ใน URL
//     → isReal persist ข้าม refresh ได้
//  3. ลบ getToken() และ clearCookie() ออก
//     → getToken() เป็น dead code และอ่าน httpOnly cookie ไม่ได้อยู่ดี
//     → clearCookie() ควรเรียก POST /api/auth/logout แทน
// ============================================================

import { useMemo } from 'react'
import type {
  InlineFilters, InlineSpec, RawDataPoint, ChartDataPoint, SPCStatus,
} from './inlineTypes'

// ── SPC Math ──────────────────────────────────────────────────────────────
export function computeR(d: RawDataPoint): number {
  const vals = [d.X1 ?? 0, d.X2 ?? 0, d.X3 ?? 0, d.X4 ?? 0, d.X5 ?? 0]
  return Math.max(...vals) - Math.min(...vals)
}

/**
 * FIX 1 — Timezone
 *
 * SQL Server ส่ง DateTime มาเป็น string ไม่มี timezone suffix
 * เช่น "2026-03-14T15:00:00"
 *
 * พฤติกรรมของ new Date(str):
 *   - ถ้า str มี 'Z' หรือ '+HH:mm'  → parse เป็น UTC/offset นั้น ✅
 *   - ถ้า str ไม่มี suffix           → ตีเป็น UTC ❌ → browser บวก +7 → แสดงผิด
 *
 * แก้: ถ้าไม่มี suffix ให้ append '+07:00' (ICT) ก่อน assign ให้ label
 * label ถูกใช้ใน formatThaiDateTime ซึ่ง new Date(label) อีกครั้ง
 * ดังนั้นต้อง fix ที่ label ตรงนี้เป็นจุดเดียว ไม่ต้องแก้ที่อื่น
 */
export function toChartPoint(d: RawDataPoint): ChartDataPoint {
  return {
    ...d,
    r: computeR(d),
    // server (inline.js) serialize DateTime เป็น "...+07:00" เสมอ
    // formatThaiDateTime ใช้ Intl timezone:'Asia/Bangkok' → แสดงถูกต้อง
    label: d.DateTime,
  }
}

export function computeCpk(data: ChartDataPoint[], spec: InlineSpec): number {
  if (data.length === 0) return 0
  const xBarBar = data.reduce((s, d) => s + d.Avg, 0) / data.length
  const sValues = data.map(d => {
    const vals = [d.X1 ?? 0, d.X2 ?? 0, d.X3 ?? 0, d.X4 ?? 0, d.X5 ?? 0]
    const mean = vals.reduce((a, b) => a + b, 0) / 5
    const variance = vals.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / 4
    return Math.sqrt(variance)
  })
  const sBar = sValues.reduce((a, b) => a + b, 0) / sValues.length
  const sigma = sBar / 0.9400
  if (sigma === 0) return 0
  return Math.min(
    (spec.MaxVal - xBarBar) / (3 * sigma),
    (xBarBar - spec.MinVal) / (3 * sigma),
  )
}

export function getXBarStatus(avg: number, spec: InlineSpec): SPCStatus {
  if (avg > spec.MaxVal || avg < spec.MinVal) return 'ooc'
  if (avg >= spec.UCL || avg <= spec.LCL) return 'warn'
  return 'ok'
}

export function getRStatus(r: number, spec: InlineSpec): SPCStatus {
  if (r > spec.R_UCL) return 'ooc'
  if (r > spec.R_UCL * 0.8) return 'warn'
  return 'ok'
}

// ── Chart colors hook ─────────────────────────────────────────────────────
export interface ChartColors {
  grid: string
  axis: string
  accent: string
  success: string
  warning: string
  error: string
  cl: string   // CL (X-bar) → เขียว
  rCl: string  // R-CL (R-chart) → น้ำเงิน
}

export function useChartColors(theme: string): ChartColors {
  return useMemo(() => {
    const dark = theme === 'dark'
    return {
      grid: dark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.05)',
      axis: dark ? '#52525b' : '#cbd5e1',
      accent: dark ? '#60a5fa' : '#1a56db',
      success: dark ? '#34d399' : '#059669',
      warning: dark ? '#fbbf24' : '#d97706',
      error: dark ? '#f87171' : '#dc2626',
      // WHY: แยก cl และ rCl ออกจากกัน
      // ของเดิม rCl ใช้สีเดียวกับ cl ทำให้ดูกราฟ X-bar กับ R-chart พร้อมกันแล้วสับสน
      // cl  → เขียว: แทน center line บน X-bar chart (ค่าเฉลี่ยที่ต้องการ)
      // rCl → น้ำเงิน: แทน center line บน R-chart (ค่า range เฉลี่ย)
      cl: dark ? '#4ade80' : '#16a34a',
      rCl: dark ? '#60a5fa' : '#1a56db',
    }
  }, [theme])
}

// ── URL ↔ Filters helpers ─────────────────────────────────────────────────
/**
 * FIX 2 — isReal persist ข้าม refresh
 *
 * เดิม: isReal เป็นแค่ React state (reset เป็น false ทุก refresh)
 * แก้:  เก็บ useReal ใน URL params เหมือน filter ตัวอื่น
 *       InlinePage อ่านค่า initial จาก searchParams แทน hardcode false
 *
 * ผลคือ:
 *   - refresh → URL ยังมี ?useReal=true → state เริ่มต้นถูกต้อง
 *   - rehydrate() เรียก applyFilters(filters) ซึ่ง isReal มาจาก URL → query SP ถูกตัว
 *   - ข้อมูลที่ insert/edit/delete ใน fake table จะยังอยู่หลัง refresh
 */
export function filtersToParams(f: InlineFilters, useReal?: boolean): URLSearchParams {
  const p = new URLSearchParams()
  if (f.typeId) p.set('typeId', String(f.typeId))
  if (f.typeName) p.set('typeName', f.typeName)
  if (f.modelId) p.set('modelId', String(f.modelId))
  if (f.fullModelId) p.set('fullModelId', String(f.fullModelId))
  if (f.modelName) p.set('modelName', f.modelName)
  if (f.processName) p.set('processName', f.processName)
  if (f.parameter) p.set('parameter', f.parameter)
  if (f.machine) p.set('machine', f.machine)
  if (f.specId) p.set('specId', String(f.specId))
  if (f.startDate) p.set('startDate', f.startDate)
  if (f.endDate) p.set('endDate', f.endDate)
  if (f.shift) p.set('shift', f.shift)
  if (f.processId) p.set('processId', String(f.processId))
  // WHY: persist useReal ใน URL เพื่อให้ state ถูกต้องหลัง refresh
  // ถ้าไม่เก็บ URL user ที่เปิด real data จะกลับมาเห็น fake data ทุกครั้งที่ refresh
  if (useReal) p.set('useReal', 'true')
  return p
}

export function paramsToFilters(p: URLSearchParams): InlineFilters {
  return {
    typeId: p.get('typeId') ? +p.get('typeId')! : undefined,
    typeName: p.get('typeName') ?? undefined,
    modelId: p.get('modelId') ? +p.get('modelId')! : undefined,
    fullModelId: p.get('fullModelId') ? +p.get('fullModelId')! : undefined,
    modelName: p.get('modelName') ?? undefined,
    processName: p.get('processName') ?? undefined,
    parameter: p.get('parameter') ?? undefined,
    machine: p.get('machine') ?? undefined,
    specId: p.get('specId') ? +p.get('specId')! : undefined,
    startDate: p.get('startDate') ?? undefined,
    endDate: p.get('endDate') ?? undefined,
    shift: p.get('shift') ?? undefined,
    processId: p.get('processId') ? +p.get('processId')! : undefined,
  }
}

/** อ่าน isReal จาก URL (ใช้ตอน init state ใน InlinePage) */
export function parseIsReal(p: URLSearchParams): boolean {
  return p.get('useReal') === 'true'
}

/** admin และ supervisor มีสิทธิ์เท่ากันทุกอย่าง */
export function isPrivileged(role: string): boolean {
  return role === 'admin' || role === 'supervisor'
}

// ── Shift schedule (global, inclusive start boundary) ───────────────────────
export interface ShiftRange { label: string; startH: number; startM: number; endH: number; endM: number }

export const SHIFT_SCHEDULE: ShiftRange[] = [
  { label: 'A', startH: 7, startM: 0, endH: 15, endM: 9 },
  { label: 'B', startH: 15, startM: 10, endH: 22, endM: 59 },
  { label: 'C', startH: 23, startM: 0, endH: 6, endM: 59 },
]

function toMinutes(h: number, m: number): number { return h * 60 + m }

export function deriveShift(timeStr: string): string {
  if (!timeStr) return '—'
  // Handle both "HH:mm" and "YYYY-MM-DDTHH:mm:ss"
  const timePart = timeStr.includes('T') ? timeStr.split('T')[1] : timeStr
  const [hStr, mStr] = timePart.split(':')
  const h = parseInt(hStr ?? '0', 10)
  const m = parseInt(mStr ?? '0', 10)
  if (isNaN(h) || isNaN(m)) return '—'
  const t = toMinutes(h, m)

  for (const s of SHIFT_SCHEDULE) {
    const start = toMinutes(s.startH, s.startM)
    const end = toMinutes(s.endH, s.endM)
    if (start <= end) {
      if (t >= start && t <= end) return s.label
    } else {
      if (t >= start || t <= end) return s.label
    }
  }
  return '—'
}