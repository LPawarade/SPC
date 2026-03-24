'use client'

// ============================================================
// SettingPage.tsx — SPC System / Spec Management
// ============================================================

import {
  ArrowLeft, Settings, RefreshCw, AlertCircle,
  ChevronDown, Save, X,
  AlertTriangle, XCircle,
} from 'lucide-react'
import {
  useState, useEffect, useCallback, useRef,
  useMemo, useId,
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { TypeOption } from '@/app/lib/spcTypes'
import { fetchTypes } from '@/app/lib/api'
import config from '@/config'
import ThemeToggle from './ThemeToggle'
import layoutStyles from '@/app/inline/styles/layout.module.css'

// ─── Types ────────────────────────────────────────────────────────────────────
interface SpecTableRow {
  SpecInlineID: number
  TypeName:    string
  ModelName:   string
  ProcessName: string
  Parameter:   string
  Machine:     string
  MaxVal:  number; AvgVal: number; MinVal: number
  UCL:     number; CL:     number; LCL:    number
  R_UCL:   number; R_CL:   number; R_LCL:  number
  Unit:      string
  Frequency: string
}

interface EditForm {
  MaxVal: string; MinVal: string
  UCL: string; CL: string; LCL: string
  R_UCL: string; R_CL: string; R_LCL: string
  Unit: string; Frequency: string
  Reason: string
}

interface ValidationResult {
  rule:   string
  status: 'ok' | 'warn' | 'error'
  detail: string
}

// ─── API helpers ──────────────────────────────────────────────────────────────
function getToken(): string {
  if (typeof document === 'undefined') return ''
  const match = document.cookie.match(/(?:^|; )spc_token=([^;]*)/)
  return match ? decodeURIComponent(match[1]) : ''
}

async function fetchSpecsByType(typeId: number, signal?: AbortSignal): Promise<SpecTableRow[]> {
  const qs  = new URLSearchParams({ typeId: String(typeId) })
  const res = await fetch(`${config.apiServer}/api/inline/specs?${qs}`, {
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
    signal,
  })
  const data = await res.json()
  if (!res.ok || !data.success) throw new Error(data.message ?? `Request failed: ${res.status}`)
  return data.data as SpecTableRow[]
}

async function updateSpecConfig(specId: number, form: EditForm): Promise<SpecTableRow> {
  const res = await fetch(`${config.apiServer}/api/inline/spec/${specId}`, {
    method:  'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({
      MaxVal:    parseFloat(form.MaxVal),
      MinVal:    parseFloat(form.MinVal),
      UCL:       parseFloat(form.UCL),
      CL:        parseFloat(form.CL),
      LCL:       parseFloat(form.LCL),
      R_UCL:     parseFloat(form.R_UCL),
      R_CL:      parseFloat(form.R_CL),
      R_LCL:     parseFloat(form.R_LCL),
      Unit:      form.Unit,
      Frequency: form.Frequency,
      Reason:    form.Reason.trim() || null,
    }),
  })
  const data = await res.json()
  if (!res.ok || !data.success) throw new Error(data.message ?? `Request failed: ${res.status}`)
  return data.data as SpecTableRow
}

// ─── Validation (ลบ Cpk rule ออก) ────────────────────────────────────────────
function validateForm(form: Omit<EditForm, 'Reason'>): ValidationResult[] {
  const n = (k: keyof Omit<EditForm, 'Reason'>) => parseFloat(form[k])
  const [min, max]          = [n('MinVal'), n('MaxVal')]
  const [lcl, cl, ucl]     = [n('LCL'),   n('CL'),    n('UCL')]
  const [, , rUcl]          = [n('R_LCL'), n('R_CL'),  n('R_UCL')]

  const results: ValidationResult[] = []

  results.push(min < max
    ? { rule: 'Min < Max',        status: 'ok',    detail: `${min} < ${max}` }
    : { rule: 'Min < Max',        status: 'error', detail: 'Min must be less than Max' })

  results.push(lcl < cl && cl < ucl
    ? { rule: 'LCL < CL < UCL',  status: 'ok',    detail: `${lcl} < ${cl} < ${ucl}` }
    : { rule: 'LCL < CL < UCL',  status: 'error', detail: 'Control limits must be ordered correctly' })

  results.push(lcl >= min && ucl <= max
    ? { rule: 'Limits inside spec', status: 'ok',   detail: `${lcl} ≥ ${min} and ${ucl} ≤ ${max}` }
    : { rule: 'Limits inside spec', status: 'warn', detail: 'Control limits exceed drawing spec range' })

  results.push(rUcl > 0
    ? { rule: 'R-UCL > 0',       status: 'ok',    detail: `R-UCL = ${rUcl}` }
    : { rule: 'R-UCL > 0',       status: 'error', detail: 'R-UCL must be greater than 0' })

  return results
}

// ─── Sub-components ───────────────────────────────────────────────────────────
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

function NumCell({ value, color }: { value: number; color?: string }) {
  return (
    <span style={{
      fontFamily: 'var(--font-mono)', fontSize: '0.8rem', fontWeight: 600,
      fontVariantNumeric: 'tabular-nums', letterSpacing: '-.01em',
      color: color ?? 'var(--text-700)',
    }}>
      {value.toFixed(2)}
    </span>
  )
}

function TypeSelect({ value, options, onChange, disabled }: {
  value: string; options: TypeOption[]; onChange: (v: string) => void; disabled?: boolean
}) {
  return (
    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <select
        value={value} disabled={disabled} onChange={e => onChange(e.target.value)}
        style={{
          appearance: 'none', WebkitAppearance: 'none',
          height: 36, padding: '0 36px 0 12px',
          background: 'var(--surface-0)', border: '1px solid var(--border-default)',
          borderRadius: 8, color: value ? 'var(--text-700)' : 'var(--text-300)',
          fontSize: '0.875rem', fontFamily: 'var(--font-sans)', fontWeight: 500,
          cursor: disabled ? 'not-allowed' : 'pointer', outline: 'none',
          opacity: disabled ? 0.4 : 1, minWidth: 220,
          boxShadow: '0 1px 3px rgba(0,0,0,.06)',
        }}
        onFocus={e  => { e.currentTarget.style.borderColor = 'var(--accent-400)' }}
        onBlur={e   => { e.currentTarget.style.borderColor = 'var(--border-default)' }}
      >
        <option value="">— Select product type —</option>
        {options.map(opt => (
          <option key={opt.TypeID} value={String(opt.TypeID)}>{opt.Type}</option>
        ))}
      </select>
      <ChevronDown size={14} style={{ position: 'absolute', right: 10, pointerEvents: 'none', color: 'var(--text-400)' }} />
    </div>
  )
}

// ─── ResizeHandle ─────────────────────────────────────────────────────────────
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

// ─── Column resize hook ───────────────────────────────────────────────────────
const DEFAULT_COL_WIDTHS: Record<string, number> = {
  model: 150, process: 120, parameter: 110, machine: 80,
  max: 70, avg: 70, min: 70,
  ucl: 70, cl: 70, lcl: 70,
  rucl: 70, rcl: 70, rlcl: 70,
  unit: 60, frequency: 130,
  action: 80,
}
const MIN_COL = 40

function useColResize(initial: Record<string, number>) {
  const [widths, setWidths] = useState(initial)
  const onResizeStart = useCallback((colKey: string, e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation()
    const th     = (e.currentTarget as HTMLElement).closest('th') as HTMLTableCellElement | null
    const startX = e.clientX
    const startW = th ? th.getBoundingClientRect().width : (initial[colKey] ?? MIN_COL)
    const onMove = (ev: MouseEvent) =>
      setWidths(p => ({ ...p, [colKey]: Math.max(MIN_COL, startW + ev.clientX - startX) }))
    const onUp   = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup',   onUp)
  }, [initial])
  return { widths, onResizeStart }
}

// ─── Input field components ที่ stable (ไม่ re-render ทำให้ cursor หาย) ──────
// ต้องนิยาม outside ของ SpecEditModal เพื่อไม่ให้ React สร้าง component ใหม่ทุก render

const labelStyle: React.CSSProperties = {
  fontSize: '0.68rem', fontWeight: 700, letterSpacing: '.10em',
  textTransform: 'uppercase', color: 'var(--text-400)',
  fontFamily: 'var(--font-sans)', marginBottom: 4, display: 'block',
}

function ModalNumInput({ label, value, onChange, accent = '#1a56db', disabled }: {
  label: string
  value: string
  onChange: (val: string) => void
  accent?: string
  disabled?: boolean
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <span style={labelStyle}>{label}</span>
      <input
        type="number"
        step="any"
        value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
        style={{
          height: 32, width: '100%', padding: '0 8px', boxSizing: 'border-box',
          background: 'var(--surface-0)', border: `1px solid ${accent}66`,
          borderRadius: 6, color: 'var(--text-700)', fontSize: '0.82rem',
          fontFamily: 'var(--font-mono)', outline: 'none',
        }}
        onFocus={e => {
          e.currentTarget.style.borderColor = accent
          e.currentTarget.style.boxShadow = `0 0 0 2px ${accent}22`
        }}
        onBlur={e => {
          e.currentTarget.style.borderColor = `${accent}66`
          e.currentTarget.style.boxShadow = 'none'
        }}
      />
    </div>
  )
}

function ModalTextInput({ label, value, onChange, accent = '#6366f1', disabled }: {
  label: string
  value: string
  onChange: (val: string) => void
  accent?: string
  disabled?: boolean
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <span style={labelStyle}>{label}</span>
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
        style={{
          height: 32, width: '100%', padding: '0 8px', boxSizing: 'border-box',
          background: 'var(--surface-0)', border: `1px solid ${accent}66`,
          borderRadius: 6, color: 'var(--text-700)', fontSize: '0.82rem',
          fontFamily: 'var(--font-sans)', outline: 'none',
        }}
        onFocus={e => {
          e.currentTarget.style.borderColor = accent
          e.currentTarget.style.boxShadow = `0 0 0 2px ${accent}22`
        }}
        onBlur={e => {
          e.currentTarget.style.borderColor = `${accent}66`
          e.currentTarget.style.boxShadow = 'none'
        }}
      />
    </div>
  )
}

// ─── SpecEditModal ─────────────────────────────────────────────────────────────
interface SpecEditModalProps {
  row:     SpecTableRow
  onClose: () => void
  onSaved: (updated: SpecTableRow) => void
}

function SpecEditModal({ row, onClose, onSaved }: SpecEditModalProps) {
  const [form, setForm] = useState<EditForm>({
    MaxVal: String(row.MaxVal), MinVal: String(row.MinVal),
    UCL: String(row.UCL), CL: String(row.CL), LCL: String(row.LCL),
    R_UCL: String(row.R_UCL), R_CL: String(row.R_CL), R_LCL: String(row.R_LCL),
    Unit: row.Unit, Frequency: row.Frequency,
    Reason: '',
  })
  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState<string | null>(null)

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', handler); document.body.style.overflow = prev }
  }, [onClose])

  // Stable setters ด้วย useCallback แยกต่อ field เพื่อไม่ให้ reference เปลี่ยนทุก render
  const setMaxVal    = useCallback((v: string) => setForm(p => ({ ...p, MaxVal:    v })), [])
  const setMinVal    = useCallback((v: string) => setForm(p => ({ ...p, MinVal:    v })), [])
  const setUCL       = useCallback((v: string) => setForm(p => ({ ...p, UCL:       v })), [])
  const setCL        = useCallback((v: string) => setForm(p => ({ ...p, CL:        v })), [])
  const setLCL       = useCallback((v: string) => setForm(p => ({ ...p, LCL:       v })), [])
  const setR_UCL     = useCallback((v: string) => setForm(p => ({ ...p, R_UCL:     v })), [])
  const setR_CL      = useCallback((v: string) => setForm(p => ({ ...p, R_CL:      v })), [])
  const setR_LCL     = useCallback((v: string) => setForm(p => ({ ...p, R_LCL:     v })), [])
  const setUnit      = useCallback((v: string) => setForm(p => ({ ...p, Unit:      v })), [])
  const setFrequency = useCallback((v: string) => setForm(p => ({ ...p, Frequency: v })), [])
  const setReason    = useCallback((v: string) => setForm(p => ({ ...p, Reason:    v })), [])

  const formWithoutReason: Omit<EditForm, 'Reason'> = useMemo(() => {
    const { Reason: _, ...rest } = form; return rest
  }, [form])

  const validation = useMemo(() => validateForm(formWithoutReason), [formWithoutReason])
  const hasError   = validation.some(r => r.status === 'error')

  const handleSave = async () => {
    if (hasError) return
    setSaving(true); setError(null)
    try {
      const updated = await updateSpecConfig(row.SpecInlineID, form)
      onSaved({ ...row, ...updated })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  // ── Read-only value strip (ค่าเดิม) ──
  const OldCell = ({ label, value, color }: { label: string; value: number; color: string }) => (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
      <span style={{ fontSize: '0.65rem', fontWeight: 700, color: 'var(--text-300)', letterSpacing: '.1em', textTransform: 'uppercase' }}>{label}</span>
      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.95rem', fontWeight: 700, color }}>{value.toFixed(2)}</span>
    </div>
  )

  const backdrop: React.CSSProperties = {
    position: 'fixed', inset: 0, zIndex: 500,
    background: 'rgba(0,0,0,.45)', backdropFilter: 'blur(2px)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    padding: 24,
  }
  const modal: React.CSSProperties = {
    background: 'var(--surface-0)', borderRadius: 14,
    boxShadow: '0 24px 60px rgba(0,0,0,.25)',
    width: '100%', maxWidth: 780,
    display: 'flex', flexDirection: 'column',
    maxHeight: '90vh', overflow: 'hidden',
  }

  const sectionLabel = (color: string, text: string) => (
    <div style={{ marginBottom: 6, fontSize: '0.68rem', fontWeight: 700, color, letterSpacing: '.08em', textTransform: 'uppercase' }}>{text}</div>
  )

  return (
    <div style={backdrop} onClick={onClose} role="presentation">
      <div style={modal} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">

        {/* ── Header ── */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid var(--border-subtle)' }}>
          <div>
            <div style={{ fontFamily: 'var(--font-sans)', fontSize: '1rem', fontWeight: 700, color: 'var(--text-700)' }}>
              Edit Spec
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
              {[row.ModelName, row.ProcessName, row.Parameter].map((v, i) => (
                <span key={i} style={{ fontSize: '0.78rem', color: 'var(--text-400)', fontFamily: 'var(--font-sans)' }}>
                  {i > 0 && <span style={{ marginRight: 6, color: 'var(--text-200)' }}>·</span>}
                  {v}
                </span>
              ))}
              <span style={{ marginLeft: 4 }}>
                <MachineBadge name={row.Machine} />
              </span>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ width: 32, height: 32, borderRadius: 8, border: '1px solid var(--border-default)', background: 'var(--surface-1)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-400)', flexShrink: 0 }}>
            <X size={15} />
          </button>
        </div>

        {/* ── Body ── */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 20px 0' }}>

          {/* ── ค่าเดิม (read-only strip) ── */}
          <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--text-300)', marginBottom: 8, fontFamily: 'var(--font-sans)' }}>
            Current Values
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border-subtle)', marginBottom: 20 }}>
            <div style={{ gridColumn: '1 / -1', padding: '6px 14px', background: 'rgba(190,18,60,.05)', borderBottom: '1px solid var(--border-subtle)', fontSize: '0.65rem', fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', color: '#be123c' }}>Drawing Spec</div>
            {[
              { label: 'MAX',  value: row.MaxVal, color: '#be123c' },
              { label: 'AVG',  value: row.AvgVal, color: 'var(--accent-700)' },
              { label: 'MIN',  value: row.MinVal, color: '#be123c' },
            ].map(c => (
              <div key={c.label} style={{ padding: '10px 14px', background: 'var(--surface-1)', display: 'flex', justifyContent: 'center' }}>
                <OldCell {...c} />
              </div>
            ))}
            <div style={{ gridColumn: '1 / -1', padding: '6px 14px', background: 'rgba(29,78,216,.05)', borderTop: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)', fontSize: '0.65rem', fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', color: '#1d4ed8' }}>X-Bar Control Limits</div>
            {[
              { label: 'UCL', value: row.UCL, color: '#b45309' },
              { label: 'CL',  value: row.CL,  color: 'var(--accent-700)' },
              { label: 'LCL', value: row.LCL, color: '#b45309' },
            ].map(c => (
              <div key={c.label} style={{ padding: '10px 14px', background: 'var(--surface-1)', display: 'flex', justifyContent: 'center' }}>
                <OldCell {...c} />
              </div>
            ))}
            <div style={{ gridColumn: '1 / -1', padding: '6px 14px', background: 'rgba(5,150,105,.05)', borderTop: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)', fontSize: '0.65rem', fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', color: '#059669' }}>R-Chart Control Limits</div>
            {[
              { label: 'R-UCL', value: row.R_UCL, color: '#059669' },
              { label: 'R-CL',  value: row.R_CL,  color: '#059669' },
              { label: 'R-LCL', value: row.R_LCL, color: '#059669' },
            ].map(c => (
              <div key={c.label} style={{ padding: '10px 14px', background: 'var(--surface-1)', display: 'flex', justifyContent: 'center' }}>
                <OldCell {...c} />
              </div>
            ))}
          </div>

          {/* ── ค่าใหม่ (inputs) ── */}
          <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--text-300)', marginBottom: 12, fontFamily: 'var(--font-sans)' }}>
            New Values
          </div>

          {/* Drawing Spec */}
          {sectionLabel('#be123c', 'Drawing Spec')}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 14 }}>
            <ModalNumInput label="MAX" value={form.MaxVal} onChange={setMaxVal} accent="#be123c" disabled={saving} />
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={labelStyle}>AVG (read-only)</span>
              <div style={{ height: 32, padding: '0 8px', display: 'flex', alignItems: 'center', background: 'var(--surface-1)', borderRadius: 6, border: '1px solid var(--border-subtle)', fontFamily: 'var(--font-mono)', fontSize: '0.82rem', color: 'var(--text-400)' }}>
                {row.AvgVal.toFixed(2)}
              </div>
            </div>
            <ModalNumInput label="MIN" value={form.MinVal} onChange={setMinVal} accent="#be123c" disabled={saving} />
          </div>

          {/* X-Bar */}
          {sectionLabel('#1d4ed8', 'X-Bar Control Limits')}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 14 }}>
            <ModalNumInput label="UCL" value={form.UCL}   onChange={setUCL}   accent="#b45309" disabled={saving} />
            <ModalNumInput label="CL"  value={form.CL}    onChange={setCL}    accent="#1a56db" disabled={saving} />
            <ModalNumInput label="LCL" value={form.LCL}   onChange={setLCL}   accent="#b45309" disabled={saving} />
          </div>

          {/* R-Chart */}
          {sectionLabel('#059669', 'R-Chart Control Limits')}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 14 }}>
            <ModalNumInput label="R-UCL" value={form.R_UCL} onChange={setR_UCL} accent="#059669" disabled={saving} />
            <ModalNumInput label="R-CL"  value={form.R_CL}  onChange={setR_CL}  accent="#059669" disabled={saving} />
            <ModalNumInput label="R-LCL" value={form.R_LCL} onChange={setR_LCL} accent="#059669" disabled={saving} />
          </div>

          {/* Unit & Frequency */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10, marginBottom: 14 }}>
            <ModalTextInput label="Unit"      value={form.Unit}      onChange={setUnit}      disabled={saving} />
            <ModalTextInput label="Frequency" value={form.Frequency} onChange={setFrequency} disabled={saving} />
          </div>

          {/* Reason */}
          <div style={{ marginBottom: 16 }}>
            <span style={labelStyle}>Reason for change <span style={{ color: 'var(--text-300)', textTransform: 'none', letterSpacing: 0 }}>(optional)</span></span>
            <textarea
              rows={2}
              placeholder="e.g. Process improvement, new calibration data…"
              value={form.Reason}
              onChange={e => setReason(e.target.value)}
              disabled={saving}
              style={{
                width: '100%', boxSizing: 'border-box',
                padding: '8px 10px', borderRadius: 8,
                border: '1px solid var(--border-default)',
                background: 'var(--surface-0)', color: 'var(--text-700)',
                fontSize: '0.83rem', fontFamily: 'var(--font-sans)',
                resize: 'vertical', outline: 'none',
                transition: 'border-color 120ms ease',
              }}
              onFocus={e => { e.currentTarget.style.borderColor = 'var(--accent-400)' }}
              onBlur={e  => { e.currentTarget.style.borderColor = 'var(--border-default)' }}
            />
          </div>

          {/* Validation panel — แสดงเฉพาะ warn/error, ไม่มี Cpk */}
          {validation.some(r => r.status !== 'ok') && (
            <div style={{ marginBottom: 14, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border-subtle)' }}>
              {validation.filter(r => r.status !== 'ok').map((r, i) => (
                <div key={i} style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '7px 12px',
                  background: r.status === 'warn' ? 'rgba(217,119,6,.07)' : 'rgba(220,38,38,.07)',
                  borderTop: i > 0 ? '1px solid var(--border-subtle)' : 'none',
                  fontSize: '0.78rem', fontFamily: 'var(--font-sans)',
                }}>
                  {r.status === 'warn'
                    ? <AlertTriangle size={12} color="#b45309" />
                    : <XCircle      size={12} color="#b91c1c" />}
                  <span style={{ fontWeight: 600, color: r.status === 'warn' ? '#b45309' : '#b91c1c', minWidth: 160 }}>{r.rule}</span>
                  <span style={{ color: 'var(--text-500)' }}>{r.detail}</span>
                </div>
              ))}
            </div>
          )}

          {error && (
            <div style={{ marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 6, background: 'rgba(220,38,38,.08)', border: '1px solid rgba(220,38,38,.2)', fontSize: '0.82rem', color: '#b91c1c', fontFamily: 'var(--font-sans)' }}>
              <AlertCircle size={13} />{error}
            </div>
          )}
        </div>

        {/* ── Footer ── */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '14px 20px', borderTop: '1px solid var(--border-subtle)', background: 'var(--surface-1)' }}>
          <button
            onClick={onClose} disabled={saving}
            style={{ height: 36, padding: '0 16px', border: '1px solid var(--border-default)', borderRadius: 8, background: 'var(--surface-0)', color: 'var(--text-500)', fontSize: '0.84rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'var(--font-sans)' }}
          >
            Cancel
          </button>
          <button
            onClick={handleSave} disabled={saving || hasError}
            style={{
              height: 36, padding: '0 18px', border: 'none', borderRadius: 8,
              background: saving || hasError ? 'var(--accent-200)' : 'var(--accent-600)',
              color: '#fff', fontSize: '0.84rem', fontWeight: 700,
              cursor: saving || hasError ? 'not-allowed' : 'pointer',
              display: 'inline-flex', alignItems: 'center', gap: 6,
              fontFamily: 'var(--font-sans)',
            }}
          >
            <Save size={13} />{saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>

      </div>
    </div>
  )
}

// ─── Virtual table constants ───────────────────────────────────────────────────
const ROW_H   = 40
const OVERSCAN = 5

// ─── SettingPage ──────────────────────────────────────────────────────────────
interface SettingPageProps { onBack?: () => void }

export default function SettingPage({ onBack }: SettingPageProps) {
  const tableId = useId()

  const [types,        setTypes]        = useState<TypeOption[]>([])
  const [typeId,       setTypeId]       = useState('')
  const [specs,        setSpecs]        = useState<SpecTableRow[]>([])
  const [loadingTypes, setLoadingTypes] = useState(false)
  const [loadingSpecs, setLoadingSpecs] = useState(false)
  const [specError,    setSpecError]    = useState<string | null>(null)
  const [editingRow,   setEditingRow]   = useState<SpecTableRow | null>(null)

  const abortRef  = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const { widths, onResizeStart } = useColResize(DEFAULT_COL_WIDTHS)

  useEffect(() => {
    setLoadingTypes(true)
    fetchTypes()
      .then(setTypes)
      .catch(e => setSpecError(e.message))
      .finally(() => setLoadingTypes(false))
  }, [])

  const loadSpecs = useCallback(async (id: string) => {
    if (!id) { setSpecs([]); return }
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setLoadingSpecs(true); setSpecError(null)
    try {
      setSpecs(await fetchSpecsByType(Number(id), ctrl.signal))
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      setSpecError((e as Error).message); setSpecs([])
    } finally { setLoadingSpecs(false) }
  }, [])

  const handleTypeChange = useCallback((val: string) => {
    setTypeId(val); loadSpecs(val)
  }, [loadSpecs])

  const handleSaved = useCallback((updated: SpecTableRow) => {
    setSpecs(prev => prev.map(s => s.SpecInlineID === updated.SpecInlineID ? { ...s, ...updated } : s))
    setEditingRow(null)
  }, [])

  // ── Virtualizer ──
  const virtualizer = useVirtualizer({
    count:            specs.length,
    getScrollElement: () => scrollRef.current,
    estimateSize:     () => ROW_H,
    overscan:         OVERSCAN,
  })
  const virtualRows = virtualizer.getVirtualItems()
  const totalHeight = virtualizer.getTotalSize()

  const selectedTypeName = types.find(t => String(t.TypeID) === typeId)?.Type ?? ''

  // ── TH helper ──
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

  return (
    <div className={layoutStyles.root} style={{ display: 'flex', flexDirection: 'column' }}>

      {/* ── Header ── */}
      <header style={{
        display: 'flex', alignItems: 'center', gap: 12,
        padding: '0 24px', height: 56,
        background: 'var(--surface-0)', borderBottom: '1px solid var(--border-subtle)',
        flexShrink: 0, position: 'sticky', top: 0, zIndex: 200,
        boxShadow: '0 1px 4px rgba(0,0,0,.05)',
      }}>
        <button type="button" onClick={onBack} style={{ display: 'flex', alignItems: 'center', gap: 6, height: 32, padding: '0 12px', background: 'var(--surface-1)', border: '1px solid var(--border-default)', borderRadius: 8, fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-500)', cursor: 'pointer', fontFamily: 'var(--font-sans)' }}>
          <ArrowLeft size={14} /> Back
        </button>
        <span style={{ width: 1, height: 20, background: 'var(--border-subtle)', flexShrink: 0 }} />
        <Settings size={16} color="var(--accent-600)" strokeWidth={2} />
        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '1rem', fontWeight: 700, letterSpacing: '.16em', color: 'var(--text-600)', textTransform: 'uppercase' }}>Settings</span>
        <span style={{ color: 'var(--text-300)' }}>/</span>
        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.875rem', fontWeight: 600, color: 'var(--accent-600)' }}>Spec Management</span>
        <div style={{ marginLeft: 'auto' }}><ThemeToggle /></div>
      </header>

      {/* ── Body ── */}
      <main style={{ flex: 1, padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1700, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>

        {/* Filter bar */}
        <section style={{ background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', borderRadius: 10, boxShadow: '0 1px 4px rgba(0,0,0,.06)', overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 20px', background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--accent-600)' }}>Filter Parameters</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20, padding: '14px 20px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label style={{ fontFamily: 'var(--font-sans)', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-500)' }}>Product Type</label>
              <TypeSelect value={typeId} options={types} onChange={handleTypeChange} disabled={loadingTypes} />
            </div>
            {loadingSpecs && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 20, color: 'var(--text-400)' }}>
                <RefreshCw size={13} style={{ animation: 'spin .8s linear infinite' }} />
                <span style={{ fontSize: '0.8125rem' }}>Loading…</span>
              </div>
            )}
            {!loadingSpecs && specs.length > 0 && (
              <div style={{ marginTop: 20 }}>
                <span style={{ padding: '3px 10px', background: 'var(--accent-50)', border: '1px solid var(--accent-200)', borderRadius: 20, fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-700)' }}>
                  {specs.length} specs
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

        {/* Empty states */}
        {!typeId && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, minHeight: 280, background: 'var(--surface-0)', border: '1px dashed var(--border-subtle)', borderRadius: 10, color: 'var(--text-300)' }}>
            <Settings size={32} strokeWidth={1} />
            <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>Select a product type to view specs</span>
          </div>
        )}
        {typeId && !loadingSpecs && specs.length === 0 && !specError && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 200, background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', borderRadius: 10, fontSize: '0.875rem', color: 'var(--text-400)' }}>
            No specs found for this type.
          </div>
        )}

        {/* ── Virtualized spec table ── */}
        {specs.length > 0 && (
          <section style={{ background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', borderRadius: 10, boxShadow: '0 1px 4px rgba(0,0,0,.06)', overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: 0 }}>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)', flexShrink: 0 }}>
              <span style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', color: 'var(--accent-600)' }}>
                Spec List <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-300)', textTransform: 'none', letterSpacing: 0 }}>{selectedTypeName}</span>
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-400)', padding: '2px 8px', border: '1px solid var(--border-subtle)', borderRadius: 6, background: 'var(--surface-0)' }}>
                {specs.length} rows
              </span>
            </div>

            <div ref={scrollRef} style={{ overflowX: 'auto', overflowY: 'auto', flex: 1, maxHeight: 'calc(100vh - 340px)' }}>
              <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', width: 'max-content', minWidth: '100%' }} role="grid" aria-rowcount={specs.length}>
                <colgroup>
                  {['model','process','parameter','machine','max','avg','min','ucl','cl','lcl','rucl','rcl','rlcl','unit','frequency','action'].map(k => (
                    <col key={k} style={{ width: widths[k] }} />
                  ))}
                </colgroup>
                <thead style={{ position: 'sticky', top: 0, zIndex: 10 }}>
                  <tr>
                    <TH colKey="model"     align="left">Model</TH>
                    <TH colKey="process"   align="left">Process</TH>
                    <TH colKey="parameter" align="left">Parameter</TH>
                    <TH colKey="machine"   align="left">Machine</TH>
                    <TH colKey="max">MAX</TH>
                    <TH colKey="avg">AVG</TH>
                    <TH colKey="min">MIN</TH>
                    <TH colKey="ucl">UCL</TH>
                    <TH colKey="cl">CL</TH>
                    <TH colKey="lcl">LCL</TH>
                    <TH colKey="rucl">R-UCL</TH>
                    <TH colKey="rcl">R-CL</TH>
                    <TH colKey="rlcl">R-LCL</TH>
                    <TH colKey="unit"      align="center">Unit</TH>
                    <TH colKey="frequency" align="left">Frequency</TH>
                    <TH colKey="action"    align="center">Action</TH>
                  </tr>
                </thead>

                <tbody role="rowgroup" style={{ outline: 'none' }}>
                  {/* top spacer */}
                  {virtualRows.length > 0 && (
                    <tr aria-hidden="true" style={{ height: virtualRows[0].start, padding: 0, border: 'none' }} />
                  )}

                  {virtualRows.map(vRow => {
                    const row    = specs[vRow.index]
                    const isEven = vRow.index % 2 === 1

                    const td: React.CSSProperties = {
                      padding: '0 10px', height: ROW_H,
                      borderBottom: '1px solid var(--border-subtle)',
                      background: isEven ? 'var(--surface-1)' : 'var(--surface-0)',
                      whiteSpace: 'nowrap',
                      verticalAlign: 'middle',
                    }

                    return (
                      <tr
                        key={vRow.key}
                        id={`${tableId}-row-${vRow.index}`}
                        role="row"
                        aria-rowindex={vRow.index + 1}
                        style={{ height: ROW_H, cursor: 'default' }}
                        onDoubleClick={() => setEditingRow(row)}
                      >
                        <td style={{ ...td, textAlign: 'left' }}>
                          <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-700)' }}>{row.ModelName}</span>
                        </td>
                        <td style={{ ...td, textAlign: 'left' }}>
                          <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--text-600)' }}>{row.ProcessName}</span>
                        </td>
                        <td style={{ ...td, textAlign: 'left' }}>
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'var(--text-500)' }}>{row.Parameter}</span>
                        </td>
                        <td style={{ ...td, textAlign: 'left' }}>
                          <MachineBadge name={row.Machine} />
                        </td>
                        <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.MaxVal} color="#be123c" /></td>
                        <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.AvgVal} color="var(--accent-700)" /></td>
                        <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.MinVal} color="#be123c" /></td>
                        <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.UCL} color="#b45309" /></td>
                        <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.CL}  color="var(--accent-700)" /></td>
                        <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.LCL} color="#b45309" /></td>
                        <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.R_UCL} color="#059669" /></td>
                        <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.R_CL}  color="#059669" /></td>
                        <td style={{ ...td, textAlign: 'right' }}><NumCell value={row.R_LCL} color="#059669" /></td>
                        <td style={{ ...td, textAlign: 'center' }}>
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-700)', background: 'rgba(26,86,219,.06)', padding: '1px 6px', borderRadius: 4 }}>{row.Unit}</span>
                        </td>
                        <td style={{ ...td, textAlign: 'left' }}>
                          <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--text-400)' }}>{row.Frequency}</span>
                        </td>
                        <td style={{ ...td, textAlign: 'center' }} onClick={e => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setEditingRow(row)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 26, padding: '0 10px', border: '1px solid var(--accent-300)', borderRadius: 6, background: 'var(--accent-50)', color: 'var(--accent-700)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'var(--font-sans)', whiteSpace: 'nowrap' }}
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    )
                  })}

                  {/* bottom spacer */}
                  {virtualRows.length > 0 && (
                    <tr aria-hidden="true" style={{ height: totalHeight - virtualRows[virtualRows.length - 1].end, padding: 0, border: 'none' }} />
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      {/* ── Popup Modal ── */}
      {editingRow && (
        <SpecEditModal
          row={editingRow}
          onClose={() => setEditingRow(null)}
          onSaved={handleSaved}
        />
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
    </div>
  )
}