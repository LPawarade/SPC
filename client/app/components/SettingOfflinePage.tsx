'use client'

// ============================================================
// SettingOfflinePage.tsx — SPC System / Offline Spec Management
// Fetches from /api/offline/* (real API)
// process: Oven | Frige | Weight
// ============================================================

import {
  ArrowLeft, Settings, RefreshCw, AlertCircle,
  ChevronDown, Save, X, AlertTriangle, XCircle,
} from 'lucide-react'
import {
  useState, useEffect, useCallback, useRef,
  useMemo, useId,
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import config from '@/config'
import FilterSelect from './FilterSelect'
import type { SelectOption } from './FilterSelect'
import React from 'react'
import ThemeToggle from './ThemeToggle'
import layoutStyles from '@/app/inline/styles/layout.module.css'

// ============================================================
//  TYPES
// ============================================================

type OfflineProcess = 'Oven' | 'Frige' | 'Adh' | 'Oil'

interface OfflineSpecRow {
  Type: string
  ModelCoreName: string
  ProcessName: string
  Machine: string
  MaxVal: number
  UCL: number | null
  CL: number | null
  LCL: number | null
  MinVal: number
  I_Max: number
  I_CL: number | null   // ← เพิ่ม
  I_Min: number
  MR_Max: number
  MR_CL: number | null  // ← เพิ่ม
  MR_Min: number
  R_UCL: number | null
  R_CL: number | null
  R_LCL: number | null
  Unit: string
  Frequency: string
  SpecOfflineID: number
}

// Row that has been resolved with an ID (for editing)
interface ResolvedSpecRow extends OfflineSpecRow {
  SpecOfflineID: number
}

interface EditForm {
  MaxVal: string
  MinVal: string
  UCL: string
  CL: string
  LCL: string
  I_Max: string
  I_CL: string          // ← เพิ่ม
  I_Min: string
  MR_Max: string
  MR_CL: string         // ← เพิ่ม
  MR_Min: string
  R_UCL: string
  R_CL: string
  R_LCL: string
  Unit: string
  Frequency: string
  Reason: string
}

interface ValidationResult {
  rule: string
  status: 'ok' | 'warn' | 'error'
  detail: string
}

// ============================================================
//  AUTH / API HELPERS
// ============================================================

function getToken(): string {
  if (typeof document === 'undefined') return ''
  const match = document.cookie.match(/(?:^|; )spc_token=([^;]*)/)
  return match ? decodeURIComponent(match[1]) : ''
}

function authHeaders() {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${getToken()}`,
  }
}

function toNum(v: string): number | null {
  const n = parseFloat(v)
  return isNaN(n) ? null : n
}

async function apiFetch<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { headers: authHeaders(), signal })
  const data = await res.json()
  if (!res.ok || !data.success) throw new Error(data.message ?? `Request failed: ${res.status}`)
  return data.data as T
}

async function fetchOfflineSpecs(process: OfflineProcess, signal?: AbortSignal) {
  const qs = new URLSearchParams({ process })
  const res = await fetch(`${config.apiServer}/api/offline/specs?${qs}`, { 
    headers: authHeaders(), signal 
  })
  const data = await res.json()
  console.log('RAW response:', JSON.stringify(data, null, 2))  // ← เพิ่มตรงนี้
  if (!res.ok || !data.success) throw new Error(data.message ?? `Request failed: ${res.status}`)
  return data.data as OfflineSpecRow[]
}

interface TypeItem {
  TypeID: number;
  Type: string;
}

async function fetchOfflineTypes(process: OfflineProcess, signal?: AbortSignal): Promise<TypeItem[]> {
  const qs = new URLSearchParams({ process })
  const res = await fetch(`${config.apiServer}/api/offline/filters/types?${qs}`, { headers: authHeaders(), signal })
  const data = await res.json()
  return data.data || []
}

async function updateOfflineSpec(specId: number, form: EditForm, process: OfflineProcess): Promise<void> {
  const res = await fetch(`${config.apiServer}/api/offline/spec/${specId}`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify({
      MaxVal: toNum(form.MaxVal),
      MinVal: toNum(form.MinVal),
      UCL: toNum(form.UCL),
      CL: toNum(form.CL),
      LCL: toNum(form.LCL),
      I_Max: toNum(form.I_Max),
      I_CL: toNum(form.I_CL),   // ← เพิ่ม
      I_Min: toNum(form.I_Min),
      MR_Max: toNum(form.MR_Max),
      MR_CL: toNum(form.MR_CL), // ← เพิ่ม
      MR_Min: toNum(form.MR_Min),
      R_UCL: toNum(form.R_UCL),
      R_CL: toNum(form.R_CL),
      R_LCL: toNum(form.R_LCL),
      Unit: form.Unit,
      Frequency: form.Frequency,
      Reason: form.Reason.trim(),
      process,
    }),
  })
  const data = await res.json()
  if (!res.ok || !data.success) throw new Error(data.message ?? `Request failed: ${res.status}`)
}

// ============================================================
//  HELPERS — กำหนด process ที่ไม่มี UCL/CL/LCL
// ============================================================

/** Process ที่มี UCL / CL / LCL (Frige, Adh, Oil) */
function hasControlLimits(process: OfflineProcess): boolean {
  return process === 'Frige' || process === 'Oven'
}
/** Oil ใช้ R-chart, Adh ใช้ MR-chart — ทั้งคู่มี I-Max/I-Min/MR limits */
function hasRChart(process: OfflineProcess): boolean {
  return process === 'Oil'
}
// ============================================================
//  VALIDATION
// ============================================================


function validateForm(form: Omit<EditForm, 'Reason'>, process: OfflineProcess): ValidationResult[] {
  const n = (k: keyof Omit<EditForm, 'Reason'>) => {
    const val = parseFloat(form[k])
    return isNaN(val) ? null : val
  }

  const min = n('MinVal')
  const max = n('MaxVal')
  const ucl = n('UCL')
  const cl = n('CL')
  const lcl = n('LCL')
  const r_ucl = n('R_UCL')
  const r_lcl = n('R_LCL')

  const results: ValidationResult[] = []

  // 1. Min < Max (Drawing Specs)
  if (min === null || max === null) {
    results.push({ rule: 'Spec Limits', status: 'error', detail: 'Max and Min are required' })
  } else if (min >= max) {
    results.push({ rule: 'Spec Limits', status: 'error', detail: 'Min must be less than Max' })
  } else {
    results.push({ rule: 'Spec Limits', status: 'ok', detail: `${min} < ${max}` })
  }

  // 2. Control Limits (UCL / CL / LCL)
  if (hasControlLimits(process)) {
    if (lcl !== null && cl !== null && ucl !== null) {
      if (lcl < cl && cl < ucl) {
        results.push({ rule: 'Control Limits', status: 'ok', detail: `${lcl} < ${cl} < ${ucl}` })
      } else {
        results.push({ rule: 'Control Limits', status: 'error', detail: 'Order error: LCL < CL < UCL' })
      }
    }
  }

  // 3. Range Limits (R-UCL / R-LCL)
  const isWeight = process === 'Adh' || process === 'Oil'
  if (isWeight) {
    if (r_ucl !== null && r_lcl !== null) {
      if (r_lcl <= r_ucl) {
        results.push({ rule: 'Range Limits', status: 'ok', detail: `${r_lcl} <= ${r_ucl}` })
      } else {
        results.push({ rule: 'Range Limits', status: 'error', detail: 'Max must be >= Min' })
      }
    }
  }

  return results
}

// ============================================================
//  SMALL SHARED COMPONENTS
// ============================================================

function MachineBadge({ name }: { name: string }) {
  return (
    <span style={{
      fontFamily: 'var(--font-mono)', fontSize: '0.75rem', fontWeight: 700,
      color: 'var(--accent-700)', background: 'rgba(26,86,219,.07)',
      padding: '2px 7px', borderRadius: 5, border: '1px solid rgba(26,86,219,.18)',
      letterSpacing: '.04em',
    }}>
      {name}
    </span>
  )
}

function NumCell({ value, color }: { value: number | null; color?: string }) {
  return (
    <span style={{
      fontFamily: 'var(--font-mono)', fontSize: '0.8rem', fontWeight: 600,
      fontVariantNumeric: 'tabular-nums', letterSpacing: '-.01em',
      color: color ?? 'var(--text-700)',
    }}>
      {typeof value === 'number' ? value.toFixed(3) : '—'}
    </span>
  )
}

// Process pill selector
const PROCESS_OPTIONS: { value: OfflineProcess; label: string; color: string }[] = [
  { value: 'Oven', label: 'Oven', color: '#b45309' },
  { value: 'Frige', label: 'Refrigerator', color: '#0891b2' },
  { value: 'Oil', label: 'Oil Amount', color: '#c2410c' },
  { value: 'Adh', label: 'Adhesive Amount', color: '#0f766e' },
]

const PROCESS_SELECT_OPTIONS: SelectOption[] = PROCESS_OPTIONS.map(p => ({
  value: p.value,
  label: p.label,
}))



// ============================================================
//  COLUMN RESIZE
// ============================================================

const DEFAULT_COL_WIDTHS: Record<string, number> = {
  type: 100, model: 130, process: 120, machine: 80,
  max: 75, min: 75,   // ← เพิ่ม min
  ucl: 75, cl: 75, lcl: 75,
  imax: 75, icl: 75, imin: 75,
  mrmax: 75, mrcl: 75, mrmin: 75,
  rucl: 75, rcl: 75, rlcl: 75,
  unit: 55, frequency: 130,
  action: 72,
}

const MIN_COL = 40

function useColResize(initial: Record<string, number>) {
  const [widths, setWidths] = useState(initial)
  const onResizeStart = useCallback((colKey: string, e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation()
    const th = (e.currentTarget as HTMLElement).closest('th') as HTMLTableCellElement | null
    const startX = e.clientX
    const startW = th ? th.getBoundingClientRect().width : (initial[colKey] ?? MIN_COL)
    const onMove = (ev: MouseEvent) =>
      setWidths(p => ({ ...p, [colKey]: Math.max(MIN_COL, startW + ev.clientX - startX) }))
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [initial])
  return { widths, onResizeStart }
}

const RESIZE_HANDLE_STYLE: React.CSSProperties = {
  position: 'absolute', right: 0, top: 0, bottom: 0, width: 5,
  cursor: 'col-resize', userSelect: 'none', zIndex: 1,
}
function ResizeHandle({ colKey, onResizeStart }: {
  colKey: string; onResizeStart: (k: string, e: React.MouseEvent) => void
}) {
  return (
    <span
      style={RESIZE_HANDLE_STYLE}
      onMouseDown={e => onResizeStart(colKey, e)}
      onClick={e => e.stopPropagation()}
      aria-hidden="true"
    />
  )
}

// ============================================================
//  MODAL INPUT COMPONENTS
// ============================================================

const labelStyle: React.CSSProperties = {
  fontSize: '0.68rem', fontWeight: 700, letterSpacing: '.10em',
  textTransform: 'uppercase', color: 'var(--text-400)',
  fontFamily: 'var(--font-sans)', marginBottom: 4, display: 'block',
}

function ModalNumInput({ label, value, onChange, accent = '#1a56db', disabled }: {
  label: string; value: string; onChange: (v: string) => void; accent?: string; disabled?: boolean
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <span style={labelStyle}>{label}</span>
      <input
        type="text" inputMode="decimal" value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
        style={{
          height: 32, width: '100%', padding: '0 8px', boxSizing: 'border-box',
          background: 'var(--surface-0)', border: `1px solid ${accent}66`,
          borderRadius: 6, color: 'var(--text-700)', fontSize: '0.82rem',
          fontFamily: 'var(--font-mono)', outline: 'none',
        }}
        onFocus={e => { e.currentTarget.style.borderColor = accent; e.currentTarget.style.boxShadow = `0 0 0 2px ${accent}22` }}
        onBlur={e => { e.currentTarget.style.borderColor = `${accent}66`; e.currentTarget.style.boxShadow = 'none' }}
      />
    </div>
  )
}

function ModalTextInput({ label, value, onChange, accent = '#6366f1', disabled }: {
  label: string; value: string; onChange: (v: string) => void; accent?: string; disabled?: boolean
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <span style={labelStyle}>{label}</span>
      <input
        type="text" value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
        style={{
          height: 32, width: '100%', padding: '0 8px', boxSizing: 'border-box',
          background: 'var(--surface-0)', border: `1px solid ${accent}66`,
          borderRadius: 6, color: 'var(--text-700)', fontSize: '0.82rem',
          fontFamily: 'var(--font-sans)', outline: 'none',
        }}
        onFocus={e => { e.currentTarget.style.borderColor = accent; e.currentTarget.style.boxShadow = `0 0 0 2px ${accent}22` }}
        onBlur={e => { e.currentTarget.style.borderColor = `${accent}66`; e.currentTarget.style.boxShadow = 'none' }}
      />
    </div>
  )
}

// ============================================================
//  SAVE RESULT MODAL
// ============================================================

function SaveResultModal({
  type, message, onClose,
}: { type: 'success' | 'error'; message?: string; onClose: () => void }) {
  const isSuccess = type === 'success'
  const backdropRef = React.useRef<HTMLDivElement>(null)
  const cardRef = React.useRef<HTMLDivElement>(null)

  const handleClose = () => {
    if (cardRef.current) cardRef.current.style.animation = 'cardOut .2s ease forwards'
    if (backdropRef.current) backdropRef.current.style.animation = 'backdropOut .2s ease forwards'
    setTimeout(onClose, 200)
  }

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') handleClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  const iconClr = isSuccess ? '#16a34a' : '#dc2626'
  const circleFill = isSuccess ? '#bbf7d0' : '#fecaca'

  return (
    <div ref={backdropRef}
      style={{ position: 'fixed', inset: 0, zIndex: 700, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', animation: 'backdropIn .2s ease forwards' }}
      onClick={handleClose} role="presentation"
    >
      <div ref={cardRef}
        style={{ background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', borderRadius: 20, width: 320, padding: '36px 28px 28px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', position: 'relative', animation: 'cardIn .32s cubic-bezier(.34,1.42,.64,1) forwards' }}
        onClick={e => e.stopPropagation()} role="dialog" aria-modal="true"
      >
        <button onClick={handleClose} aria-label="Close"
          style={{ position: 'absolute', top: 14, right: 14, width: 28, height: 28, borderRadius: 8, border: '1px solid var(--border-default)', background: 'var(--surface-1)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-400)' }}>
          <X size={13} />
        </button>

        <div style={{ width: 80, height: 80, borderRadius: '50%', background: isSuccess ? '#dcfce7' : '#fee2e2', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', marginBottom: 20 }}>
          <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: iconClr, animation: 'pulseRing 1.4s ease-out .15s infinite' }} />
          <svg width="44" height="44" viewBox="0 0 44 44" fill="none" style={{ position: 'relative', zIndex: 1 }}>
            <circle cx="22" cy="22" r="20" fill={circleFill} stroke={iconClr} strokeWidth="1.5"
              style={{ transformOrigin: 'center', animation: 'iconPop .4s cubic-bezier(.34,1.5,.64,1) .05s both' }} />
            {isSuccess
              ? <path d="M13 22.5L19.5 29L31 15" stroke={iconClr} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
                style={{ strokeDasharray: 56, strokeDashoffset: 56, animation: 'checkDraw .4s ease .3s both' }} />
              : <path d="M14 14L30 30M30 14L14 30" stroke={iconClr} strokeWidth="3" strokeLinecap="round"
                style={{ strokeDasharray: 40, strokeDashoffset: 40, animation: 'xDraw .35s ease .3s both' }} />
            }
          </svg>
        </div>

        <p style={{ fontFamily: 'var(--font-sans)', fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-700)', margin: '0 0 8px', animation: 'slideUp .3s ease .25s both' }}>
          {isSuccess ? 'Saved successfully' : 'Save failed'}
        </p>
        <p style={{ fontFamily: 'var(--font-sans)', fontSize: '0.82rem', color: 'var(--text-400)', margin: '0 0 28px', lineHeight: 1.55, animation: 'slideUp .3s ease .32s both' }}>
          {isSuccess
            ? 'Spec configuration has been updated.\nChanges will take effect immediately.'
            : (message ?? 'Could not update spec configuration.\nPlease try again.')}
        </p>
        <button onClick={handleClose}
          style={{ width: '100%', height: 40, border: 'none', borderRadius: 10, background: iconClr, color: '#fff', fontSize: '0.875rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'var(--font-sans)', animation: 'slideUp .3s ease .4s both' }}>
          {isSuccess ? 'Done' : 'Try again'}
        </button>
      </div>
    </div>
  )
}

// ============================================================
//  SPEC EDIT MODAL
// ============================================================

interface SpecEditModalProps {
  row: ResolvedSpecRow
  process: OfflineProcess
  onClose: () => void
  onSaved: (updated: ResolvedSpecRow) => void
}

function SpecEditModal({ row, process, onClose, onSaved }: SpecEditModalProps) {
  // ── ใช้ helper แทน inline condition ──
  const showCL = hasControlLimits(process)

  const [form, setForm] = useState<EditForm>({
    MaxVal: String(row.MaxVal ?? ''),
    MinVal: String(row.MinVal ?? ''),
    UCL: row.UCL !== null ? String(row.UCL) : '',
    CL: row.CL !== null ? String(row.CL) : '',
    LCL: row.LCL !== null ? String(row.LCL) : '',
    I_Max: String(row.I_Max ?? ''),
    I_CL: row.I_CL != null ? String(row.I_CL) : '',   // ← เพิ่ม
    I_Min: String(row.I_Min ?? ''),
    MR_Max: String(row.MR_Max ?? ''),
    MR_CL: row.MR_CL != null ? String(row.MR_CL) : '', // ← เพิ่ม
    MR_Min: String(row.MR_Min ?? ''),
    R_UCL: row.R_UCL != null ? String(row.R_UCL) : '',
    R_CL: row.R_CL != null ? String(row.R_CL) : '',
    R_LCL: row.R_LCL != null ? String(row.R_LCL) : '',
    Unit: row.Unit ?? '',
    Frequency: row.Frequency ?? '',
    Reason: '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saveResult, setSaveResult] = useState<{ type: 'success' | 'error'; message?: string } | null>(null)
  const optimisticRef = useRef<ResolvedSpecRow | null>(null)

  // Lock scroll + ESC to close
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', handler); document.body.style.overflow = prev }
  }, [onClose])

  // Stable setters
  const set = useCallback(<K extends keyof EditForm>(key: K) =>
    (v: string) => setForm(p => ({ ...p, [key]: v })), [])

  const formWithoutReason = useMemo(() => {
    const { Reason: _, ...rest } = form; return rest
  }, [form])

  const validation = useMemo(() => validateForm(formWithoutReason, process), [formWithoutReason, process])
  const hasError = validation.some(r => r.status === 'error') || !form.Reason.trim()

  const handleSave = async () => {
    if (hasError) return
    setSaving(true); setError(null)

    optimisticRef.current = {
      ...row,
      MaxVal: parseFloat(form.MaxVal),
      MinVal: parseFloat(form.MinVal),
      UCL: toNum(form.UCL),
      CL: toNum(form.CL),
      LCL: toNum(form.LCL),
      I_Max: toNum(form.I_Max) ?? 0,
      I_CL: toNum(form.I_CL),          // ← เพิ่ม
      I_Min: toNum(form.I_Min) ?? 0,
      MR_Max: toNum(form.MR_Max) ?? 0,
      MR_CL: toNum(form.MR_CL),        // ← เพิ่ม
      MR_Min: toNum(form.MR_Min) ?? 0,
      R_UCL: toNum(form.R_UCL),
      R_CL: toNum(form.R_CL),
      R_LCL: toNum(form.R_LCL),
      Unit: form.Unit,
      Frequency: form.Frequency,
    }

    try {
      await updateOfflineSpec(row.SpecOfflineID, form, process)
      setSaveResult({ type: 'success' })
    } catch (e) {
      setSaveResult({ type: 'error', message: e instanceof Error ? e.message : 'Save failed' })
    } finally {
      setSaving(false)
    }
  }

  const processColor = PROCESS_OPTIONS.find(p => p.value === process)?.color ?? '#1a56db'

  // ── จำนวนคอลัมน์ใน Current Values grid ──
  // showCL=true → 11 cols (+ UCL, CL, LCL), false → 8 cols
  // แก้เป็น
  const isRChart = hasRChart(process)

  const currentValsCols = showCL
    ? 'repeat(11, 1fr)'
    : isRChart
      ? 'repeat(10, 1fr)'
      : 'repeat(9, 1fr)'

  const currentValCells = [
    { label: 'MAX', value: row.MaxVal, color: '#be123c' },
    { label: 'MIN', value: row.MinVal, color: '#be123c' },
    ...(showCL ? [
      { label: 'UCL', value: row.UCL, color: '#b45309' },
      { label: 'CL', value: row.CL, color: 'var(--accent-700)' },
      { label: 'LCL', value: row.LCL, color: '#b45309' },
    ] : []),
    { label: 'I-Max', value: row.I_Max, color: '#7c3aed' },
    { label: 'I-CL', value: row.I_CL, color: '#7c3aed' },  // ← เพิ่ม
    { label: 'I-Min', value: row.I_Min, color: '#7c3aed' },
    ...(isRChart ? [
      { label: 'R-UCL', value: row.R_UCL, color: '#059669' },
      { label: 'R-CL', value: row.R_CL, color: '#059669' },
      { label: 'R-LCL', value: row.R_LCL, color: '#059669' },
    ] : [
      { label: 'MR-Max', value: row.MR_Max, color: '#059669' },
      { label: 'MR-CL', value: row.MR_CL, color: '#059669' }, // ← เพิ่ม
      { label: 'MR-Min', value: row.MR_Min, color: '#059669' },
    ]),
    { label: 'Unit', value: null as unknown as number, color: 'var(--text-500)', isText: true, text: row.Unit },
    { label: 'Freq', value: null as unknown as number, color: 'var(--text-400)', isText: true, text: row.Frequency },
  ]

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 500, background: 'rgba(0,0,0,.45)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
      onClick={onClose} role="presentation"
    >
      <div
        style={{ background: 'var(--surface-0)', borderRadius: 14, boxShadow: '0 24px 60px rgba(0,0,0,.25)', width: '100%', maxWidth: 820, display: 'flex', flexDirection: 'column', maxHeight: '90vh', overflow: 'hidden' }}
        onClick={e => e.stopPropagation()} role="dialog" aria-modal="true"
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid var(--border-subtle)' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ fontFamily: 'var(--font-sans)', fontSize: '1rem', fontWeight: 700, color: 'var(--text-700)' }}>Edit Offline Spec</div>
              <span style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: processColor, background: `${processColor}12`, padding: '2px 8px', borderRadius: 5, border: `1px solid ${processColor}30` }}>
                {process}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap', alignItems: 'center' }}>
              {[row.Type, row.ModelCoreName, row.ProcessName].map((v, i) => (
                <span key={i} style={{ fontSize: '0.78rem', color: 'var(--text-400)', fontFamily: 'var(--font-sans)' }}>
                  {i > 0 && <span style={{ marginRight: 6, color: 'var(--text-200)' }}>·</span>}
                  {v}
                </span>
              ))}
              <span style={{ marginLeft: 4 }}><MachineBadge name={row.Machine} /></span>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close"
            style={{ width: 32, height: 32, borderRadius: 8, border: '1px solid var(--border-default)', background: 'var(--surface-1)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-400)', flexShrink: 0 }}>
            <X size={15} />
          </button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 20px 0' }}>

          {/* ── Current Values ── */}
          <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--text-300)', marginBottom: 8 }}>
            Current Values
          </div>
          <div style={{
            display: 'grid',
            gridTemplateColumns: currentValsCols,
            gap: 1, borderRadius: 10, overflow: 'hidden',
            border: '1px solid var(--border-subtle)', marginBottom: 20,
          }}>
            {currentValCells.map((c, i) => (
              <div key={c.label} style={{
                padding: '10px 6px',
                background: 'var(--surface-1)',
                display: 'flex', justifyContent: 'center',
                borderLeft: i > 0 ? '1px solid var(--border-subtle)' : 'none',
              }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                  <span style={{ fontSize: '0.6rem', fontWeight: 700, color: 'var(--text-300)', letterSpacing: '.08em', textTransform: 'uppercase' }}>{c.label}</span>
                  {(c as { isText?: boolean }).isText
                    ? <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.78rem', fontWeight: 600, color: c.color }}>{(c as { text?: string }).text}</span>
                    : <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.9rem', fontWeight: 700, color: c.color }}>{c.value?.toFixed(3)}</span>
                  }
                </div>
              </div>
            ))}
          </div>

          {/* ── Spec Limits ── */}
          <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: '#be123c', marginBottom: 8 }}>Spec Limits (Drawing)</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
            <ModalNumInput label="USL" value={form.MaxVal} onChange={set('MaxVal')} accent="#be123c" disabled={saving} />
            <ModalNumInput label="LSL" value={form.MinVal} onChange={set('MinVal')} accent="#be123c" disabled={saving} />
          </div>

          {/* ── Control Limits ── */}
          {showCL && (
            <>
              <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: '#d97706', marginBottom: 8 }}>
                Control Limits (I-Chart)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 14 }}>
                <ModalNumInput label="UCL" value={form.UCL} onChange={set('UCL')} accent="#b45309" disabled={saving} />
                <ModalNumInput label="CL" value={form.CL} onChange={set('CL')} accent="#1a56db" disabled={saving} />
                <ModalNumInput label="LCL" value={form.LCL} onChange={set('LCL')} accent="#b45309" disabled={saving} />
              </div>
            </>
          )}

          {/* ── I-Chart & MR Limits ── */}
          <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: '#7c3aed', marginBottom: 8 }}>I-Chart &amp; MR Limits</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 4px 1fr 1fr', gap: 10, alignItems: 'end', marginBottom: 14 }}>
            <ModalNumInput label="I-Max" value={form.I_Max} onChange={set('I_Max')} accent="#7c3aed" disabled={saving} />
            <ModalNumInput label="I-CL" value={form.I_CL} onChange={set('I_CL')} accent="#7c3aed" disabled={saving} />
            <ModalNumInput label="I-Min" value={form.I_Min} onChange={set('I_Min')} accent="#7c3aed" disabled={saving} />
            <div style={{ height: 32, alignSelf: 'flex-end', background: 'var(--border-subtle)', borderRadius: 1 }} />
            <ModalNumInput label="MR-Max" value={form.MR_Max} onChange={set('MR_Max')} accent="#059669" disabled={saving} />
            <ModalNumInput label="MR-CL" value={form.MR_CL} onChange={set('MR_CL')} accent="#059669" disabled={saving} />
            <ModalNumInput label="MR-Min" value={form.MR_Min} onChange={set('MR_Min')} accent="#059669" disabled={saving} />
          </div>

          {/* ── R-Chart Limits — แสดงเฉพาะ Oil ── */}
          {hasRChart(process) && (
            <>
              <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: '#059669', marginBottom: 8 }}>
                R-Chart Limits
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 14 }}>
                <ModalNumInput label="R-UCL" value={form.R_UCL} onChange={set('R_UCL')} accent="#059669" disabled={saving} />
                <ModalNumInput label="R-CL" value={form.R_CL} onChange={set('R_CL')} accent="#059669" disabled={saving} />
                <ModalNumInput label="R-LCL" value={form.R_LCL} onChange={set('R_LCL')} accent="#059669" disabled={saving} />
              </div>
            </>
          )}

          {/* ── Meta ── */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10, marginBottom: 14 }}>
            <ModalTextInput label="Unit" value={form.Unit} onChange={set('Unit')} disabled={saving} />
            <ModalTextInput label="Frequency" value={form.Frequency} onChange={set('Frequency')} disabled={saving} />
          </div>

          {/* ── Reason ── */}
          <div style={{ marginBottom: 16 }}>
            <span style={labelStyle}>
              Reason for change{' '}
              <span style={{ color: '#b91c1c', textTransform: 'none', letterSpacing: 0 }}>*</span>
            </span>
            <textarea
              rows={2}
              placeholder="e.g. Calibration update, process improvement..."
              value={form.Reason}
              onChange={e => setForm(p => ({ ...p, Reason: e.target.value }))}
              disabled={saving}
              style={{
                width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 8,
                border: `1px solid ${!form.Reason.trim() ? 'rgba(185,28,28,.35)' : 'var(--border-default)'}`,
                background: 'var(--surface-0)', color: 'var(--text-700)',
                fontSize: '0.83rem', fontFamily: 'var(--font-sans)',
                resize: 'vertical', outline: 'none',
              }}
              onFocus={e => { e.currentTarget.style.borderColor = !form.Reason.trim() ? '#b91c1c' : 'var(--accent-400)' }}
              onBlur={e => { e.currentTarget.style.borderColor = !form.Reason.trim() ? 'rgba(185,28,28,.35)' : 'var(--border-default)' }}
            />
            {!form.Reason.trim() && (
              <span style={{ fontSize: '0.72rem', color: '#b91c1c', marginTop: 4, display: 'block' }}>
                Please provide a reason for this change
              </span>
            )}
          </div>

          {/* ── Validation panel ── */}
          {validation.some(r => r.status !== 'ok') && (
            <div style={{ marginBottom: 14, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border-subtle)' }}>
              {validation.filter(r => r.status !== 'ok').map((r, i) => (
                <div key={i} style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '7px 12px',
                  background: r.status === 'warn' ? 'rgba(217,119,6,.07)' : 'rgba(220,38,38,.07)',
                  borderTop: i > 0 ? '1px solid var(--border-subtle)' : 'none',
                  fontSize: '0.78rem',
                }}>
                  {r.status === 'warn'
                    ? <AlertTriangle size={12} color="#b45309" />
                    : <XCircle size={12} color="#b91c1c" />}
                  <span style={{ fontWeight: 600, color: r.status === 'warn' ? '#b45309' : '#b91c1c', minWidth: 140 }}>{r.rule}</span>
                  <span style={{ color: 'var(--text-500)' }}>{r.detail}</span>
                </div>
              ))}
            </div>
          )}

          {error && (
            <div style={{ marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 6, background: 'rgba(220,38,38,.08)', border: '1px solid rgba(220,38,38,.2)', fontSize: '0.82rem', color: '#b91c1c' }}>
              <AlertCircle size={13} />{error}
            </div>
          )}
        </div>

        {/* Save result overlay */}
        {saveResult && (
          <SaveResultModal
            type={saveResult.type}
            message={saveResult.message}
            onClose={() => {
              if (saveResult.type === 'success' && optimisticRef.current) {
                onSaved(optimisticRef.current)
              }
              setSaveResult(null)
            }}
          />
        )}

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '14px 20px', borderTop: '1px solid var(--border-subtle)', background: 'var(--surface-1)' }}>
          <button onClick={onClose}
            style={{ height: 36, padding: '0 16px', border: '1px solid var(--border-default)', borderRadius: 8, background: 'var(--surface-0)', color: 'var(--text-500)', fontSize: '0.84rem', fontWeight: 600, cursor: 'pointer' }}>
            Cancel
          </button>
          <button onClick={handleSave} disabled={saving || hasError}
            style={{ height: 36, padding: '0 18px', border: 'none', borderRadius: 8, background: saving || hasError ? 'var(--accent-200)' : 'var(--accent-600)', color: '#fff', fontSize: '0.84rem', fontWeight: 700, cursor: saving || hasError ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Save size={13} />{saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ============================================================
//  VIRTUAL TABLE CONSTANTS
// ============================================================

const ROW_H = 40
const OVERSCAN = 5

// ============================================================
//  SETTING OFFLINE PAGE (main)
// ============================================================

// ============================================================
//  SETTING OFFLINE PAGE (main)
// ============================================================

interface SettingOfflinePageProps {
  process: OfflineProcess
  onBack?: () => void
}

export default function SettingOfflinePage({ process, onBack }: SettingOfflinePageProps) {
  const tableId = useId()

  const isWeight = process === 'Adh' || process === 'Oil'
  const [selectedProcess, setSelectedProcess] = useState<OfflineProcess>(process)
  // Ensure it resets if the top-level process changes
  useEffect(() => { setSelectedProcess(process) }, [process])

  const [specs, setSpecs] = useState<OfflineSpecRow[]>([])
  const [loading, setLoading] = useState(false)
  const [specError, setSpecError] = useState<string | null>(null)
  const [editingRow, setEditingRow] = useState<ResolvedSpecRow | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const { widths, onResizeStart } = useColResize(DEFAULT_COL_WIDTHS)

  const showCL = hasControlLimits(selectedProcess)

  const [types, setTypes] = useState<TypeItem[]>([])
  const [selectedType, setSelectedType] = useState<string>('')

  // ── Fetch Types เมื่อ process เปลี่ยน ─────────────────────────────────────
  useEffect(() => {
    const ctrl = new AbortController()
    fetchOfflineTypes(selectedProcess, ctrl.signal)
      .then(d => {
        setTypes(d)
        setSelectedType('') // reset type เมื่อเปลี่ยน process
      })
      .catch(() => setTypes([]))
    return () => ctrl.abort()
  }, [selectedProcess])

  // ── Fetch Specs เมื่อเลือก process ─────────────────────────────────────────
  useEffect(() => {
    if (!selectedProcess) { setSpecs([]); return }

    const ctrl = new AbortController()
    setLoading(true); setSpecError(null); setSpecs([])

    fetchOfflineSpecs(selectedProcess, ctrl.signal)
    .then(specRows => {
      console.log('specs sample:', specRows[0]) // ← เพิ่มตรงนี้
      setSpecs(specRows)
    })
      .finally(() => setLoading(false))

    return () => ctrl.abort()
  }, [selectedProcess])

  const handleProcessChange = useCallback((val: string) => {
    setSelectedProcess(val as OfflineProcess)
    setSpecs([])
    setSpecError(null)
  }, [])

  const handleSaved = useCallback((updated: ResolvedSpecRow) => {
    setSpecs(prev => prev.map(s =>
      s.SpecOfflineID === updated.SpecOfflineID ? updated : s
    ))
    setEditingRow(null)
  }, [])

  // ── Filter by Type ───────────────────────────────────────────────────
  const filteredSpecs = useMemo(() => {
    // Process ที่ไม่ใช่ Weight → ไม่ต้อง filter ด้วย type
    if (!isWeight) return specs
  
    // Weight: ต้องเลือก type ก่อน
    if (types.length > 0 && !selectedType) return []
    if (types.length === 0) return specs
  
    const typeObj = types.find(t => String(t.TypeID) === selectedType)
    if (!typeObj) return []
    return specs.filter(s => s.Type === typeObj.Type)
  }, [specs, selectedType, types, isWeight])

  // ── Virtualizer ───────────────────────────────────────────────────────
  const virtualizer = useVirtualizer({
    count: filteredSpecs.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_H,
    overscan: OVERSCAN,
  })
  const virtualRows = virtualizer.getVirtualItems()
  const totalHeight = virtualizer.getTotalSize()

  // ── TH helper ─────────────────────────────────────────────────────────
  const TH = ({ children, colKey, align = 'right' }: { children: React.ReactNode; colKey: string; align?: string }) => (
    <th style={{
      position: 'relative', padding: '8px 10px', width: widths[colKey],
      textAlign: align as React.CSSProperties['textAlign'],
      fontFamily: 'var(--font-sans)', fontSize: '0.7rem', fontWeight: 700,
      letterSpacing: '.12em', textTransform: 'uppercase',
      color: 'var(--text-400)', background: 'var(--surface-1)',
      whiteSpace: 'nowrap', borderBottom: '1px solid var(--border-subtle)',
      userSelect: 'none',
    }}>
      {children}
      <ResizeHandle colKey={colKey} onResizeStart={onResizeStart} />
    </th>
  )

  const processColor = selectedProcess
    ? (PROCESS_OPTIONS.find(p => p.value === selectedProcess)?.color ?? 'var(--accent-600)')
    : 'var(--accent-600)'

  const processLabel = selectedProcess
    ? (PROCESS_OPTIONS.find(p => p.value === selectedProcess)?.label ?? selectedProcess)
    : ''

  const isRChartProcess = hasRChart(selectedProcess)

  const colKeys = [
    'type', 'model', 'process', 'machine',
    'max', 'min',   // ← เพิ่ม min
    ...(showCL ? ['ucl', 'cl', 'lcl'] : []),
    ...((selectedProcess === 'Adh' || selectedProcess === 'Oil') ? [
      'imax', 'icl', 'imin',
      ...(isRChartProcess ? ['rucl', 'rcl', 'rlcl'] : ['mrmax', 'mrcl', 'mrmin']),
    ] : []),
    'unit', 'frequency', 'action',
  ]

  return (
    <div className={layoutStyles.root} style={{ display: 'flex', flexDirection: 'column' }}>

      {/* Header */}
      <header style={{
        display: 'flex', alignItems: 'center', gap: 12,
        padding: '0 24px', height: 56,
        background: 'var(--surface-0)', borderBottom: '1px solid var(--border-subtle)',
        flexShrink: 0, position: 'sticky', top: 0, zIndex: 200,
        boxShadow: '0 1px 4px rgba(0,0,0,.05)',
      }}>
        <button type="button" onClick={onBack}
          style={{ display: 'flex', alignItems: 'center', gap: 6, height: 32, padding: '0 12px', background: 'var(--surface-1)', border: '1px solid var(--border-default)', borderRadius: 8, fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-500)', cursor: 'pointer', fontFamily: 'var(--font-sans)' }}>
          <ArrowLeft size={14} /> Back
        </button>
        <span style={{ width: 1, height: 20, background: 'var(--border-subtle)', flexShrink: 0 }} />
        <Settings size={16} color={processColor} strokeWidth={2} />
        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '1rem', fontWeight: 700, letterSpacing: '.16em', color: 'var(--text-600)', textTransform: 'uppercase' }}>Settings</span>
        <span style={{ color: 'var(--text-300)' }}>/</span>
        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.875rem', fontWeight: 600, color: processColor }}>
          Offline Spec Management
        </span>
        <div style={{ marginLeft: 'auto' }}><ThemeToggle /></div>
      </header>

      {/* Body */}
      <main style={{ flex: 1, padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1800, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>

        {/* ── Filter bar — เหมือน inline ── */}
        <section style={{ background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', borderRadius: 10, boxShadow: '0 1px 4px rgba(0,0,0,.06)', overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 20px', background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--accent-600)' }}>Filter Parameters</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20, padding: '14px 20px', flexWrap: 'wrap' }}>

            {/* Process Type — เฉพาะ Weight */}
            {isWeight && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label style={{ fontFamily: 'var(--font-sans)', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-500)' }}>
                  Process Type
                </label>
                <div style={{ minWidth: 220 }}>
                  <FilterSelect
                    value={selectedProcess}
                    options={PROCESS_SELECT_OPTIONS.filter(p => p.value === 'Adh' || p.value === 'Oil')}
                    onChange={handleProcessChange}
                    placeholder="-- Select process --"
                  />
                </div>
              </div>
            )}

            {/* Product Type — แสดงทุก process ถ้ามี types */}
            {isWeight && types.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label style={{ fontFamily: 'var(--font-sans)', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-500)' }}>
                  Product Type
                </label>
                <div style={{ minWidth: 220 }}>
                  <FilterSelect
                    value={selectedType}
                    options={types.map((t): SelectOption => ({
                      value: String(t.TypeID),
                      label: t.Type,
                    }))}
                    onChange={setSelectedType}
                    placeholder="-- Select product type --"
                  />
                </div>
              </div>
            )}

            {loading && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 20, color: 'var(--text-400)' }}>
                <RefreshCw size={13} style={{ animation: 'spin .8s linear infinite' }} />
                <span style={{ fontSize: '0.8125rem' }}>Loading...</span>
              </div>
            )}
            {!loading && filteredSpecs.length > 0 && selectedProcess && (
              <div style={{ marginTop: 20 }}>
                <span style={{ padding: '3px 10px', background: 'var(--accent-50)', border: '1px solid var(--accent-200)', borderRadius: 20, fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-700)' }}>
                  {filteredSpecs.length} specs
                </span>
              </div>
            )}
          </div>
          {specError && (
            <div style={{ margin: '0 20px 14px', padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem', color: '#b91c1c', background: 'rgba(220,38,38,.07)', border: '1px solid rgba(220,38,38,.2)', borderRadius: 6 }}>
              <AlertCircle size={14} />{specError}
            </div>
          )}
        </section>

        {/* ── Empty states — เหมือน inline ── */}
        {!selectedProcess && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, minHeight: 280, background: 'var(--surface-0)', border: '1px dashed var(--border-subtle)', borderRadius: 10, color: 'var(--text-300)' }}>
            <Settings size={32} strokeWidth={1} />
            <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>Select a process type to view specs</span>
          </div>
        )}

{selectedProcess && isWeight && types.length > 0 && !selectedType && !loading && !specError && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, minHeight: 280, background: 'var(--surface-0)', border: '1px dashed var(--border-subtle)', borderRadius: 10, color: 'var(--text-300)' }}>
            <Settings size={32} strokeWidth={1} />
            <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>Select a product type to view specs</span>
          </div>
        )}

{selectedProcess && !loading && filteredSpecs.length === 0 && !specError && 
 (!isWeight ? true : (types.length === 0 || !!selectedType)) && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 200, background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', borderRadius: 10, fontSize: '0.875rem', color: 'var(--text-400)' }}>
            No specs found for {processLabel}.
          </div>
        )}

        {/* Virtualized spec table */}
        {filteredSpecs.length > 0 && (
          <section style={{ background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', borderRadius: 10, boxShadow: '0 1px 4px rgba(0,0,0,.06)', overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)', flexShrink: 0 }}>
              <span style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', color: processColor }}>
                Spec List <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-300)', textTransform: 'none', letterSpacing: 0 }}>{processLabel}</span>
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-400)', padding: '2px 8px', border: '1px solid var(--border-subtle)', borderRadius: 6, background: 'var(--surface-0)' }}>
                {filteredSpecs.length} rows
              </span>
            </div>

            <div ref={scrollRef} style={{ overflowX: 'auto', overflowY: 'auto', flex: 1, maxHeight: 'calc(100vh - 340px)' }}>
              <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', width: 'max-content', minWidth: '100%' }} role="grid" aria-rowcount={filteredSpecs.length}>
                <colgroup>
                  {colKeys.map(k => (
                    <col key={k} style={{ width: widths[k] }} />
                  ))}
                </colgroup>
                <thead style={{ position: 'sticky', top: 0, zIndex: 10 }}>
                  <tr>
                    <TH colKey="type" align="left">Type</TH>
                    <TH colKey="model" align="left">Model</TH>
                    <TH colKey="process" align="left">Process</TH>
                    <TH colKey="machine" align="left">Machine</TH>
                    <TH colKey="max">MAX</TH>
                    <TH colKey="min">MIN</TH>
                    {showCL && <TH colKey="ucl">UCL</TH>}
                    {showCL && <TH colKey="cl">CL</TH>}
                    {showCL && <TH colKey="lcl">LCL</TH>}
                    {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && <TH colKey="imax">I-Max</TH>}
                    {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && <TH colKey="icl">I-CL</TH>}
                    {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && <TH colKey="imin">I-Min</TH>}
                    {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && isRChartProcess && <TH colKey="rucl">R-UCL</TH>}
                    {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && isRChartProcess && <TH colKey="rcl">R-CL</TH>}
                    {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && isRChartProcess && <TH colKey="rlcl">R-LCL</TH>}
                    {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && !isRChartProcess && <TH colKey="mrmax">MR-Max</TH>}
                    {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && !isRChartProcess && <TH colKey="mrcl">MR-CL</TH>}
                    {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && !isRChartProcess && <TH colKey="mrmin">MR-Min</TH>}
                    <TH colKey="unit" align="center">Unit</TH>
                    <TH colKey="frequency" align="left">Frequency</TH>
                    <TH colKey="action" align="center">Action</TH>
                  </tr>
                </thead>

                <tbody role="rowgroup">
                  {virtualRows.length > 0 && (
                    <tr aria-hidden="true" style={{ height: virtualRows[0].start, padding: 0, border: 'none' }} />
                  )}

                  {virtualRows.map(vRow => {
                    const row = filteredSpecs[vRow.index]
                    const isEven = vRow.index % 2 === 1
                    const hasId = row.SpecOfflineID !== undefined

                    const td: React.CSSProperties = {
                      padding: '0 10px', height: ROW_H,
                      borderBottom: '1px solid var(--border-subtle)',
                      background: isEven ? 'var(--surface-1)' : 'var(--surface-0)',
                      whiteSpace: 'nowrap', verticalAlign: 'middle',
                    }

                    return (
                      <tr
                        key={vRow.key}
                        id={`${tableId}-row-${vRow.index}`}
                        role="row"
                        aria-rowindex={vRow.index + 1}
                        style={{ height: ROW_H, cursor: 'default' }}
                        onDoubleClick={() => { if (hasId) setEditingRow(row as ResolvedSpecRow) }}
                      >
                        <td style={{ ...td, textAlign: 'left' }}>
                          <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.8rem', color: 'var(--text-500)' }}>{row.Type}</span>
                        </td>
                        <td style={{ ...td, textAlign: 'left' }}>
                          <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-700)' }}>{row.ModelCoreName}</span>
                        </td>
                        <td style={{ ...td, textAlign: 'left' }}>
                          <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--text-600)' }}>{row.ProcessName}</span>
                        </td>
                        <td style={{ ...td, textAlign: 'left' }}>
                          <MachineBadge name={row.Machine} />
                        </td>
                        <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.MaxVal} color="#be123c" /></td>
                        <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.MinVal} color="#be123c" /></td>
                        {showCL && <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.UCL} color="#b45309" /></td>}
                        {showCL && <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.CL} color="var(--accent-700)" /></td>}
                        {showCL && <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.LCL} color="#b45309" /></td>}
                        {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.I_Max} color="#7c3aed" /></td>}
                        {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.I_CL} color="#7c3aed" /></td>}
                        {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.I_Min} color="#7c3aed" /></td>}
                        {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && isRChartProcess && <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.R_UCL} color="#059669" /></td>}
                        {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && isRChartProcess && <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.R_CL} color="#059669" /></td>}
                        {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && isRChartProcess && <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.R_LCL} color="#059669" /></td>}
                        {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && !isRChartProcess && <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.MR_Max} color="#059669" /></td>}
                        {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && !isRChartProcess && <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.MR_CL} color="#059669" /></td>}
                        {(selectedProcess === 'Adh' || selectedProcess === 'Oil') && !isRChartProcess && <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.MR_Min} color="#059669" /></td>}
                        <td style={{ ...td, textAlign: 'center' }}>
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-700)', background: 'rgba(26,86,219,.06)', padding: '1px 6px', borderRadius: 4 }}>{row.Unit}</span>
                        </td>
                        <td style={{ ...td, textAlign: 'left' }}>
                          <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--text-400)' }}>{row.Frequency}</span>
                        </td>
                        <td style={{ ...td, textAlign: 'center' }} onClick={e => e.stopPropagation()}>
                          {hasId ? (
                            <button
                              type="button"
                              onClick={() => setEditingRow(row as ResolvedSpecRow)}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 26, padding: '0 10px', border: '1px solid var(--accent-300)', borderRadius: 6, background: 'var(--accent-50)', color: 'var(--accent-700)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'var(--font-sans)', whiteSpace: 'nowrap' }}
                            >
                              Edit
                            </button>
                          ) : (
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-300)', fontFamily: 'var(--font-mono)' }}>—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}

                  {virtualRows.length > 0 && (
                    <tr aria-hidden="true" style={{ height: totalHeight - virtualRows[virtualRows.length - 1].end, padding: 0, border: 'none' }} />
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      {editingRow && selectedProcess && (
        <SpecEditModal
          row={editingRow}
          process={selectedProcess}
          onClose={() => setEditingRow(null)}
          onSaved={handleSaved}
        />
      )}

      <style>{`
        @keyframes spin        { to { transform: rotate(360deg) } }
        @keyframes backdropIn  { from{opacity:0} to{opacity:1} }
        @keyframes backdropOut { from{opacity:1} to{opacity:0} }
        @keyframes cardIn      { from{opacity:0;transform:scale(.82) translateY(24px)} to{opacity:1;transform:scale(1) translateY(0)} }
        @keyframes cardOut     { from{opacity:1;transform:scale(1) translateY(0)} to{opacity:0;transform:scale(.88) translateY(16px)} }
        @keyframes iconPop     { 0%{transform:scale(0);opacity:0} 55%{transform:scale(1.18)} 80%{transform:scale(.95)} 100%{transform:scale(1);opacity:1} }
        @keyframes checkDraw   { from{stroke-dashoffset:56} to{stroke-dashoffset:0} }
        @keyframes xDraw       { from{stroke-dashoffset:40} to{stroke-dashoffset:0} }
        @keyframes pulseRing   { 0%{transform:scale(1);opacity:.35} 70%{transform:scale(1.6);opacity:0} 100%{transform:scale(1.6);opacity:0} }
        @keyframes slideUp     { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
      `}</style>
    </div>
  )
}