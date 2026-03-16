// ============================================================
// helpers.ts — SPC System / Inline Dashboard
// Pure functions + hooks ที่ไม่ผูกกับ UI component ใดๆ
// ============================================================

import { useMemo } from 'react'
import type {
  InlineFilters, InlineSpec, RawDataPoint, ChartDataPoint, SPCStatus,
} from '../lib/spcTypes'

// ── Cookie helpers ────────────────────────────────────────────────────────
export function clearCookie(name: string): void {
  document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Strict`
}

export function getToken(): string {
  return decodeURIComponent(
    document.cookie.split('; ').find(c => c.startsWith('spc_token='))?.split('=')[1] ?? ''
  )
}

// ── SPC Math ──────────────────────────────────────────────────────────────
export function computeR(d: RawDataPoint): number {
  return Math.max(d.X1, d.X2, d.X3, d.X4, d.X5) - Math.min(d.X1, d.X2, d.X3, d.X4, d.X5)
}

// เก็บ DateTime ดิบไว้ใน label เพื่อให้ formatThaiDateTime parse ได้ถูกต้อง
export function toChartPoint(d: RawDataPoint): ChartDataPoint {
  return {
    ...d,
    r:     computeR(d),
    label: d.DateTime,   // ← เก็บ ISO string ดิบ เช่น "2026-03-14T22:00:00"
  }
}

export function computeCpk(data: ChartDataPoint[], spec: InlineSpec): number {
  if (data.length === 0) return 0
  const xBarBar = data.reduce((s, d) => s + d.Avg, 0) / data.length
  const sValues = data.map(d => {
    const vals     = [d.X1, d.X2, d.X3, d.X4, d.X5]
    const mean     = vals.reduce((a, b) => a + b, 0) / 5
    const variance = vals.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / 4
    return Math.sqrt(variance)
  })
  const sBar  = sValues.reduce((a, b) => a + b, 0) / sValues.length
  const sigma = sBar / 0.9400
  if (sigma === 0) return 0
  return Math.min(
    (spec.MaxVal - xBarBar) / (3 * sigma),
    (xBarBar    - spec.MinVal) / (3 * sigma),
  )
}

export function getXBarStatus(avg: number, spec: InlineSpec): SPCStatus {
  if (avg > spec.MaxVal || avg < spec.MinVal) return 'ooc'
  if (avg > spec.UCL    || avg < spec.LCL)   return 'ooc'
  const warn = (spec.UCL - spec.LCL) / 6
  if (avg > spec.UCL - warn || avg < spec.LCL + warn) return 'warn'
  return 'ok'
}

export function getRStatus(r: number, spec: InlineSpec): SPCStatus {
  if (r > spec.R_UCL)        return 'ooc'
  if (r > spec.R_UCL * 0.8) return 'warn'
  return 'ok'
}

// ── Chart colors hook ─────────────────────────────────────────────────────
export interface ChartColors {
  grid:    string
  axis:    string
  accent:  string
  success: string
  warning: string
  error:   string
  cl:      string
}

export function useChartColors(theme: string): ChartColors {
  return useMemo(() => {
    const dark = theme === 'dark'
    return {
      grid:    dark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.05)',
      axis:    dark ? '#52525b' : '#cbd5e1',
      accent:  dark ? '#60a5fa' : '#1a56db',
      success: dark ? '#34d399' : '#059669',
      warning: dark ? '#fbbf24' : '#d97706',
      error:   dark ? '#f87171' : '#dc2626',
      cl:      dark ? '#818cf8' : '#6366f1',
    }
  }, [theme])
}

// ── URL ↔ Filters helpers ─────────────────────────────────────────────────
export function filtersToParams(f: InlineFilters): URLSearchParams {
  const p = new URLSearchParams()
  if (f.typeId)      p.set('typeId',      String(f.typeId))   // ← จำเป็นสำหรับ rehydrate หลัง refresh
  if (f.typeName)    p.set('typeName',    f.typeName)         // ← จำเป็นสำหรับ rehydrate หลัง refresh
  if (f.modelId)     p.set('modelId',     String(f.modelId))
  if (f.modelName)   p.set('modelName',   f.modelName)
  if (f.processName) p.set('processName', f.processName)
  if (f.parameter)   p.set('parameter',   f.parameter)
  if (f.machine)     p.set('machine',     f.machine)
  if (f.specId)      p.set('specId',      String(f.specId))
  if (f.startDate)   p.set('startDate',   f.startDate)
  if (f.endDate)     p.set('endDate',     f.endDate)
  if (f.shift)       p.set('shift',       f.shift)
  return p
}

export function paramsToFilters(p: URLSearchParams): InlineFilters {
  return {
    typeId:      p.get('typeId')      ? +p.get('typeId')!     : undefined,  // ← จำเป็นสำหรับ rehydrate
    typeName:    p.get('typeName')    ?? undefined,                          // ← จำเป็นสำหรับ rehydrate
    modelId:     p.get('modelId')     ? +p.get('modelId')!    : undefined,
    modelName:   p.get('modelName')   ?? undefined,
    processName: p.get('processName') ?? undefined,
    parameter:   p.get('parameter')   ?? undefined,
    machine:     p.get('machine')     ?? undefined,
    specId:      p.get('specId')      ? +p.get('specId')!     : undefined,
    startDate:   p.get('startDate')   ?? undefined,
    endDate:     p.get('endDate')     ?? undefined,
    shift:       p.get('shift')       ?? undefined,
  }
}