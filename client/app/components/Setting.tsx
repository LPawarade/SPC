'use client'
import { ArrowLeft, Settings, Pencil, RefreshCw, AlertCircle, X, Save, CheckCircle2, AlertTriangle, XCircle, ChevronDown, BarChart2 } from 'lucide-react'
import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import type { TypeOption } from '@/app/lib/spcTypes'
import { fetchTypes } from '@/app/lib/api'
import config from '@/config'
import ThemeToggle from './ThemeToggle'
import layoutStyles from '@/app/inline/styles/layout.module.css'
import topbarStyles from '@/app/inline/styles/topbar.module.css'
// ─── Types ───────────────────────────────────────────────────
interface SpecTableRow {
    SpecInlineID: number
    TypeName: string
    ModelName: string
    ProcessName: string
    Parameter: string
    Machine: string
    MaxVal: number
    AvgVal: number
    MinVal: number
    UCL: number
    CL: number
    LCL: number
    R_UCL: number
    R_CL: number
    R_LCL: number
    Unit: string
    Frequency: string
}
interface EditForm {
    MaxVal: string; AvgVal: string; MinVal: string
    UCL: string; CL: string; LCL: string
    R_UCL: string; R_CL: string; R_LCL: string
    Unit: string; Frequency: string
}
interface ValidationResult {
    rule: string
    status: 'ok' | 'warn' | 'error'
    detail: string
}
// ─── Helpers ─────────────────────────────────────────────────
function getToken(): string {
    if (typeof document === 'undefined') return ''
    const match = document.cookie.match(/(?:^|; )spc_token=([^;]*)/)
    return match ? decodeURIComponent(match[1]) : ''
}
async function fetchSpecsByType(typeId: number, signal?: AbortSignal): Promise<SpecTableRow[]> {
    const qs = new URLSearchParams({ typeId: String(typeId) })
    const res = await fetch(`${config.apiServer}/api/inline/specs?${qs}`, {
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` }, signal,
    })
    const data = await res.json()
    if (!res.ok || !data.success) throw new Error(data.message ?? `Request failed: ${res.status}`)
    return data.data as SpecTableRow[]
}
async function updateSpec(specId: number, form: EditForm): Promise<void> {
    const res = await fetch(`${config.apiServer}/api/inline/spec/${specId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({
            MaxVal: parseFloat(form.MaxVal), AvgVal: parseFloat(form.AvgVal), MinVal: parseFloat(form.MinVal),
            UCL: parseFloat(form.UCL), CL: parseFloat(form.CL), LCL: parseFloat(form.LCL),
            R_UCL: parseFloat(form.R_UCL), R_CL: parseFloat(form.R_CL), R_LCL: parseFloat(form.R_LCL),
            Unit: form.Unit, Frequency: form.Frequency,
        }),
    })
    const data = await res.json()
    if (!res.ok || !data.success) throw new Error(data.message ?? `Request failed: ${res.status}`)
}
function rowToForm(row: SpecTableRow): EditForm {
    return {
        MaxVal: String(row.MaxVal), AvgVal: String(row.AvgVal), MinVal: String(row.MinVal),
        UCL: String(row.UCL), CL: String(row.CL), LCL: String(row.LCL),
        R_UCL: String(row.R_UCL), R_CL: String(row.R_CL), R_LCL: String(row.R_LCL),
        Unit: row.Unit, Frequency: row.Frequency,
    }
}
// ─── Validation ───────────────────────────────────────────────
function validateForm(form: EditForm): ValidationResult[] {
    const n = (k: keyof EditForm) => parseFloat(form[k] as string)
    const results: ValidationResult[] = []
    const [min, avg, max] = [n('MinVal'), n('AvgVal'), n('MaxVal')]
    const [lcl, cl, ucl] = [n('LCL'), n('CL'), n('UCL')]
    const [rLcl, rCl, rUcl] = [n('R_LCL'), n('R_CL'), n('R_UCL')]
    const range = max - min
    results.push(min < max
        ? { rule: 'Min < Max', status: 'ok', detail: `${min} < ${max}` }
        : { rule: 'Min < Max', status: 'error', detail: `Min must be less than Max` })
    results.push(lcl < cl && cl < ucl
        ? { rule: 'LCL < CL < UCL', status: 'ok', detail: `${lcl} < ${cl} < ${ucl}` }
        : { rule: 'LCL < CL < UCL', status: 'error', detail: 'Control limits must be ordered correctly' })
    results.push(lcl >= min && ucl <= max
        ? { rule: 'Control limits inside drawing spec', status: 'ok', detail: `${lcl} ≥ ${min} and ${ucl} ≤ ${max}` }
        : { rule: 'Control limits inside drawing spec', status: 'warn', detail: 'Control limits exceed drawing spec range' })
    results.push(rUcl > 0
        ? { rule: 'R-UCL > 0', status: 'ok', detail: `R-UCL = ${rUcl}` }
        : { rule: 'R-UCL > 0', status: 'error', detail: 'R-UCL must be greater than 0' })
    if (!isNaN(range) && range > 0) {
        const cpkEst = (ucl - lcl) / (range * 0.75)
        results.push(cpkEst >= 1.33
            ? { rule: 'Cpk estimate ≥ 1.33', status: 'ok', detail: `Cpk ≈ ${cpkEst.toFixed(2)}` }
            : cpkEst >= 1.0
                ? { rule: 'Cpk estimate ≥ 1.33', status: 'warn', detail: `Cpk ≈ ${cpkEst.toFixed(2)} — marginal capability` }
                : { rule: 'Cpk estimate ≥ 1.33', status: 'warn', detail: `Cpk ≈ ${cpkEst.toFixed(2)} — low capability` })
    }
    return results
}
function getRowStatus(row: SpecTableRow): 'ok' | 'warn' | 'error' {
    const form = rowToForm(row)
    const results = validateForm(form)
    if (results.some(r => r.status === 'error')) return 'error'
    if (results.some(r => r.status === 'warn')) return 'warn'
    return 'ok'
}
// ─── SpecBar ──────────────────────────────────────────────────
interface SpecBarProps {
    row: SpecTableRow
    compact?: boolean
}
function SpecBar({ row, compact }: SpecBarProps) {
    const { MinVal, MaxVal, AvgVal, LCL, UCL, CL } = row
    const range = MaxVal - MinVal
    if (range <= 0) return <span style={{ color: 'var(--text-300)', fontSize: '0.7rem' }}>—</span>
    const pct = (v: number) => Math.max(0, Math.min(100, ((v - MinVal) / range) * 100))
    const h = compact ? 10 : 12
    const w = compact ? 110 : 140
    return (
        <div style={{ position: 'relative', width: w, height: h + 4, flexShrink: 0 }}>
            {/* Track */}
            <div style={{ position: 'absolute', top: 2, left: 0, right: 0, height: h, borderRadius: 4, background: 'var(--surface-2, #f1f5f9)', border: '1px solid var(--border-subtle)' }} />
            {/* Drawing spec range: min–max (full width = faint) */}
            <div style={{ position: 'absolute', top: 2, left: `${pct(MinVal)}%`, width: `${pct(MaxVal) - pct(MinVal)}%`, height: h, borderRadius: 4, background: 'rgba(190,18,60,0.10)' }} />
            {/* Control limit band: LCL–UCL */}
            <div style={{ position: 'absolute', top: 2 + (h * 0.2), left: `${pct(LCL)}%`, width: `${pct(UCL) - pct(LCL)}%`, height: h * 0.6, borderRadius: 3, background: 'rgba(29,78,216,0.22)' }} />
            {/* CL tick */}
            <div style={{ position: 'absolute', top: 2, left: `${pct(CL)}%`, width: 2, height: h, background: '#1d4ed8', borderRadius: 1, transform: 'translateX(-1px)' }} />
            {/* Avg tick */}
            <div style={{ position: 'absolute', top: 2, left: `${pct(AvgVal)}%`, width: 2, height: h, background: '#be123c', borderRadius: 1, transform: 'translateX(-1px)' }} />
        </div>
    )
}
// ─── StatusBadge ──────────────────────────────────────────────
function StatusBadge({ status }: { status: 'ok' | 'warn' | 'error' }) {
    const cfg = {
        ok: { bg: 'rgba(22,163,74,.10)', border: 'rgba(22,163,74,.25)', color: '#15803d', icon: <CheckCircle2 size={10} />, label: 'OK' },
        warn: { bg: 'rgba(217,119,6,.10)', border: 'rgba(217,119,6,.25)', color: '#b45309', icon: <AlertTriangle size={10} />, label: 'WARN' },
        error: { bg: 'rgba(220,38,38,.10)', border: 'rgba(220,38,38,.25)', color: '#b91c1c', icon: <XCircle size={10} />, label: 'ERR' },
    }[status]
    return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '2px 7px', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700, letterSpacing: '.08em', background: cfg.bg, border: `1px solid ${cfg.border}`, color: cfg.color, whiteSpace: 'nowrap', fontFamily: 'var(--font-sans)' }}>
            {cfg.icon}{cfg.label}
        </span>
    )
}
// ─── ValidationPanel ──────────────────────────────────────────
function ValidationPanel({ results }: { results: ValidationResult[] }) {
    const hasIssue = results.some(r => r.status !== 'ok')
    if (!hasIssue) return null
    return (
        <div style={{ marginTop: 12, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border-subtle)', fontSize: '0.78rem', fontFamily: 'var(--font-sans)' }}>
            {results.filter(r => r.status !== 'ok').map((r, i) => {
                const isWarn = r.status === 'warn'
                return (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 12px', background: isWarn ? 'rgba(217,119,6,.07)' : 'rgba(220,38,38,.07)', borderTop: i > 0 ? '1px solid var(--border-subtle)' : 'none' }}>
                        {isWarn ? <AlertTriangle size={12} color="#b45309" /> : <XCircle size={12} color="#b91c1c" />}
                        <span style={{ fontWeight: 600, color: isWarn ? '#b45309' : '#b91c1c', minWidth: 180 }}>{r.rule}</span>
                        <span style={{ color: 'var(--text-500)' }}>{r.detail}</span>
                    </div>
                )
            })}
        </div>
    )
}
// ─── TypeSelect ───────────────────────────────────────────────
interface TypeSelectProps {
    value: string; options: TypeOption[]; onChange: (val: string) => void; disabled?: boolean
}
function TypeSelect({ value, options, onChange, disabled }: TypeSelectProps) {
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
                    transition: 'border-color 150ms ease, box-shadow 150ms ease',
                }}
                onFocus={e => { e.currentTarget.style.borderColor = 'var(--accent-400)'; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(26,86,219,.12)' }}
                onBlur={e => { e.currentTarget.style.borderColor = 'var(--border-default)'; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.06)' }}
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
// ─── EditInput (top-level — must NOT be defined inside another component) ────
const editInputBase: React.CSSProperties = {
    height: 28, width: 72, padding: '0 6px',
    background: 'var(--surface-0)', border: '1px solid var(--border-default)',
    borderRadius: 6, color: 'var(--text-700)', fontSize: '0.8rem',
    fontFamily: 'var(--font-mono)', outline: 'none', boxSizing: 'border-box',
    transition: 'border-color 120ms ease',
}
interface EditInputProps {
    value: string
    onChange: (val: string) => void
    accent?: string
    type?: 'number' | 'text'
    width?: number
    textAlign?: string
}
function EditInput({ value, onChange, accent, type = 'number', width, textAlign }: EditInputProps) {
    return (
        <input
            type={type}
            step={type === 'number' ? 'any' : undefined}
            value={value}
            onChange={e => onChange(e.target.value)}
            style={{ ...editInputBase, borderColor: accent ? `${accent}66` : undefined, width: width ?? 72, textAlign: (textAlign as any) ?? undefined }}
            onFocus={e => { e.currentTarget.style.borderColor = accent ?? 'var(--accent-400)'; e.currentTarget.style.boxShadow = `0 0 0 2px ${accent ?? 'var(--accent-200)'}44` }}
            onBlur={e => { e.currentTarget.style.borderColor = accent ? `${accent}66` : 'var(--border-default)'; e.currentTarget.style.boxShadow = 'none' }}
        />
    )
}
// ─── InlineEditRow ────────────────────────────────────────────
interface InlineEditRowProps {
    row: SpecTableRow
    onSaved: (updated: SpecTableRow) => void
    onCancel: () => void
}
function InlineEditRow({ row, onSaved, onCancel }: InlineEditRowProps) {
    const [form, setForm] = useState<EditForm>(rowToForm(row))
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const set = useCallback((key: keyof EditForm) => (val: string) =>
        setForm(p => ({ ...p, [key]: val })), [])
    const validation = useMemo(() => validateForm(form), [form])
    const hasErrors = validation.some(r => r.status === 'error')
    const handleSave = async () => {
        if (hasErrors) return
        setSaving(true); setError(null)
        try {
            await updateSpec(row.SpecInlineID, form)
            onSaved({
                ...row,
                MaxVal: parseFloat(form.MaxVal), AvgVal: parseFloat(form.AvgVal), MinVal: parseFloat(form.MinVal),
                UCL: parseFloat(form.UCL), CL: parseFloat(form.CL), LCL: parseFloat(form.LCL),
                R_UCL: parseFloat(form.R_UCL), R_CL: parseFloat(form.R_CL), R_LCL: parseFloat(form.R_LCL),
                Unit: form.Unit, Frequency: form.Frequency,
            })
        } catch (e) { setError((e as Error).message) }
        finally { setSaving(false) }
    }
    // Preview merged row for spec bar
    const previewRow: SpecTableRow = {
        ...row,
        MaxVal: parseFloat(form.MaxVal) || row.MaxVal, AvgVal: parseFloat(form.AvgVal) || row.AvgVal, MinVal: parseFloat(form.MinVal) || row.MinVal,
        UCL: parseFloat(form.UCL) || row.UCL, CL: parseFloat(form.CL) || row.CL, LCL: parseFloat(form.LCL) || row.LCL,
    }
    return (
        <>
            <tr style={{ background: 'rgba(239,246,255,.7)' }}>
                {/* Blue left accent stripe */}
                <td colSpan={100} style={{ padding: 0, height: 2, background: 'var(--accent-400)' }} />
            </tr>
            <tr style={{ background: 'rgba(239,246,255,.7)' }}>
                {/* Identity cells */}
                <td style={tdBase('left')}>
                    <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-700)' }}>{row.ModelName}</span>
                </td>
                <td style={tdBase('left')}>
                    <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--text-600)' }}>{row.ProcessName}</span>
                </td>
                <td style={tdBase('left')}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8125rem', color: 'var(--text-500)' }}>{row.Parameter}</span>
                </td>
                <td style={tdBase('left')}>
                    <MachineBadge name={row.Machine} />
                </td>
                {/* Spec bar preview */}
                {/* <td style={tdBase('center')} colSpan={1}>
<SpecBar row={previewRow}/>
</td> */}
                {/* Drawing spec inputs */}
                <td style={tdBase('center')}><EditInput value={form.MaxVal} onChange={set('MaxVal')} accent="#be123c" /></td>
                <td style={tdBase('center')}><EditInput value={form.AvgVal} onChange={set('AvgVal')} /></td>
                <td style={tdBase('center')}><EditInput value={form.MinVal} onChange={set('MinVal')} accent="#be123c" /></td>
                <td style={{ ...tdBase('center'), width: 8, padding: 0, borderLeft: '1px solid var(--border-subtle)', borderRight: '1px solid var(--border-subtle)' }} />
                {/* X-Bar inputs */}
                <td style={tdBase('center')}><EditInput value={form.UCL} onChange={set('UCL')} accent="#b45309" /></td>
                <td style={tdBase('center')}><EditInput value={form.CL} onChange={set('CL')} /></td>
                <td style={tdBase('center')}><EditInput value={form.LCL} onChange={set('LCL')} accent="#b45309" /></td>
                <td style={{ ...tdBase('center'), width: 8, padding: 0, borderLeft: '1px solid var(--border-subtle)', borderRight: '1px solid var(--border-subtle)' }} />
                {/* R-Chart inputs */}
                <td style={tdBase('center')}><EditInput value={form.R_UCL} onChange={set('R_UCL')} accent="#059669" /></td>
                <td style={tdBase('center')}><EditInput value={form.R_CL} onChange={set('R_CL')} accent="#059669" /></td>
                <td style={tdBase('center')}><EditInput value={form.R_LCL} onChange={set('R_LCL')} accent="#059669" /></td>
                {/* Unit & Freq */}
                <td style={tdBase('center')}>
                    <EditInput value={form.Unit} onChange={set('Unit')} type="text" width={52} textAlign="center" />
                </td>
                <td style={tdBase('left')}>
                    <EditInput value={form.Frequency} onChange={set('Frequency')} type="text" width={120} />
                </td>
                {/* Status + Actions */}
                <td style={tdBase('center')}><StatusBadge status={hasErrors ? 'error' : validation.some(r => r.status === 'warn') ? 'warn' : 'ok'} /></td>
                <td style={tdBase('center')}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'center' }}>
                        <button type="button" onClick={handleSave} disabled={saving || hasErrors}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 28, padding: '0 10px', border: 'none', borderRadius: 6, background: (saving || hasErrors) ? 'var(--accent-200)' : 'var(--accent-600)', color: '#fff', fontSize: '0.75rem', fontWeight: 700, cursor: (saving || hasErrors) ? 'not-allowed' : 'pointer', fontFamily: 'var(--font-sans)', whiteSpace: 'nowrap' }}>
                            <Save size={11} />{saving ? 'Saving…' : 'Save'}
                        </button>
                        <button type="button" onClick={onCancel}
                            style={{ height: 28, padding: '0 10px', border: '1px solid var(--border-default)', borderRadius: 6, background: 'var(--surface-0)', color: 'var(--text-500)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'var(--font-sans)' }}>
                            Cancel
                        </button>
                    </div>
                </td>
            </tr>
            {/* Validation feedback row */}
            {(validation.some(r => r.status !== 'ok') || error) && (
                <tr style={{ background: 'rgba(239,246,255,.5)' }}>
                    <td colSpan={100} style={{ padding: '0 16px 10px 16px' }}>
                        <ValidationPanel results={validation} />
                        {error && (
                            <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', borderRadius: 6, background: 'rgba(220,38,38,.08)', border: '1px solid rgba(220,38,38,.2)', fontSize: '0.8rem', color: '#b91c1c', fontFamily: 'var(--font-sans)' }}>
                                <AlertCircle size={13} />{error}
                            </div>
                        )}
                    </td>
                </tr>
            )}
            <tr style={{ background: 'rgba(239,246,255,.7)' }}>
                <td colSpan={100} style={{ padding: 0, height: 2, background: 'var(--accent-400)' }} />
            </tr>
        </>
    )
}
// ─── Shared TD style helper ───────────────────────────────────
function tdBase(align: string, extra?: React.CSSProperties): React.CSSProperties {
    return {
        padding: '10px 10px',
        textAlign: align as any,
        borderBottom: '1px solid var(--border-subtle)',
        verticalAlign: 'middle',
        whiteSpace: 'nowrap',
        ...extra,
    }
}
// ─── MachineBadge ─────────────────────────────────────────────
function MachineBadge({ name }: { name: string }) {
    return (
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-700)', background: 'rgba(26,86,219,.07)', padding: '2px 7px', borderRadius: 5, border: '1px solid rgba(26,86,219,.18)', letterSpacing: '.04em' }}>
            {name}
        </span>
    )
}
// ─── ViewRow ──────────────────────────────────────────────────
interface ViewRowProps {
    row: SpecTableRow
    isEven: boolean
    onEdit: () => void
}
function ViewRow({ row, isEven, onEdit }: ViewRowProps) {
    const [hovered, setHovered] = useState(false)
    const status = getRowStatus(row)
    const bg = hovered ? 'var(--accent-50)' : isEven ? 'var(--surface-1)' : 'var(--surface-0)'
    const sep: React.CSSProperties = { width: 8, padding: 0, background: bg, borderBottom: '1px solid var(--border-subtle)', borderLeft: '1px solid var(--border-subtle)', borderRight: '1px solid var(--border-subtle)', transition: 'background 80ms' }
    const TD = ({ children, align = 'right', style }: { children: React.ReactNode; align?: string; style?: React.CSSProperties }) => (
        <td style={{ ...tdBase(align), background: bg, transition: 'background 80ms', ...style }}>{children}</td>
    )
    return (
        <tr onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} style={{ cursor: 'default' }}>
            <TD align="left">
                <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-700)' }}>{row.ModelName}</span>
            </TD>
            <TD align="left"><span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', color: 'var(--text-600)' }}>{row.ProcessName}</span></TD>
            <TD align="left"><span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8125rem', color: 'var(--text-500)' }}>{row.Parameter}</span></TD>
            <TD align="left"><MachineBadge name={row.Machine} /></TD>
            {/* <TD align="center" style={{ padding: '10px 8px' }}><SpecBar row={row} compact/></TD> */}
            <TD><NumCell value={row.MaxVal} color="#be123c" /></TD>
            <TD><NumCell value={row.AvgVal} color="var(--accent-700)" /></TD>
            <TD><NumCell value={row.MinVal} color="#be123c" /></TD>
            <td style={sep} />
            <TD><NumCell value={row.UCL} color="#b45309" /></TD>
            <TD><NumCell value={row.CL} color="var(--accent-700)" /></TD>
            <TD><NumCell value={row.LCL} color="#b45309" /></TD>
            <td style={sep} />
            <TD><NumCell value={row.R_UCL} color="#059669" /></TD>
            <TD><NumCell value={row.R_CL} color="#059669" /></TD>
            <TD><NumCell value={row.R_LCL} color="#059669" /></TD>
            <TD align="center">
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-700)', background: 'rgba(26,86,219,.06)', padding: '1px 6px', borderRadius: 4 }}>{row.Unit}</span>
            </TD>
            <TD align="left"><span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--text-400)' }}>{row.Frequency}</span></TD>
            <TD align="center"><StatusBadge status={status} /></TD>
            <TD align="center">
                <button type="button" onClick={onEdit}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: 28, padding: '0 10px', border: '1px solid var(--accent-300)', borderRadius: 6, background: hovered ? 'var(--accent-100)' : 'var(--accent-50)', color: 'var(--accent-700)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', transition: 'all 120ms ease', whiteSpace: 'nowrap', fontFamily: 'var(--font-sans)' }}
                    onMouseEnter={e => { const el = e.currentTarget as HTMLElement; el.style.background = 'var(--accent-100)'; el.style.borderColor = 'var(--accent-400)' }}
                    onMouseLeave={e => { const el = e.currentTarget as HTMLElement; el.style.background = 'var(--accent-50)'; el.style.borderColor = 'var(--accent-300)' }}
                >
                    <Pencil size={11} /> Edit
                </button>
            </TD>
        </tr>
    )
}
// ─── NumCell ──────────────────────────────────────────────────
function NumCell({ value, color }: { value: number; color?: string }) {
    return (
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8125rem', fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: color ?? 'var(--text-700)', letterSpacing: '-.01em' }}>
            {value.toFixed(2)}
        </span>
    )
}
// ─── ColGroupHeader ───────────────────────────────────────────
function ColGroupHeader({ label, span, color }: { label: string; span: number; color: string }) {
    return (
        <th colSpan={span} style={{ padding: '6px 0', textAlign: 'center', fontFamily: 'var(--font-sans)', fontSize: '0.6875rem', fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase' as const, color, borderBottom: `2px solid ${color}`, background: 'var(--surface-1)', whiteSpace: 'nowrap' }}>
            {label}
        </th>
    )
}
// ─── Summary strip ────────────────────────────────────────────
function SummaryStrip({ specs }: { specs: SpecTableRow[] }) {
    if (!specs.length) return null
    const ok = specs.filter(s => getRowStatus(s) === 'ok').length
    const warn = specs.filter(s => getRowStatus(s) === 'warn').length
    const error = specs.filter(s => getRowStatus(s) === 'error').length
    { /*return (
<div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '8px 20px', background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem' }}>
<span style={{ color: 'var(--text-400)', fontWeight: 600, letterSpacing: '.08em' }}>SPEC HEALTH</span>
<div style={{ display: 'flex', gap: 4, flex: 1, height: 6, borderRadius: 3, overflow: 'hidden', background: 'var(--border-subtle)' }}>
{ok    > 0 && <div style={{ flex: ok,    background: 'rgba(22,163,74,.7)', transition: 'flex .4s ease' }}/>}
{warn  > 0 && <div style={{ flex: warn,  background: 'rgba(217,119,6,.7)', transition: 'flex .4s ease' }}/>}
{error > 0 && <div style={{ flex: error, background: 'rgba(220,38,38,.7)', transition: 'flex .4s ease' }}/>}
</div>
<div style={{ display: 'flex', gap: 12 }}>
{ok    > 0 && <span style={{ color: '#15803d', fontWeight: 700 }}>{ok} OK</span>}
{warn  > 0 && <span style={{ color: '#b45309', fontWeight: 700 }}>{warn} WARN</span>}
{error > 0 && <span style={{ color: '#b91c1c', fontWeight: 700 }}>{error} ERROR</span>}
</div>
</div>
)*/}
}
// ─── SettingPage ──────────────────────────────────────────────
interface SettingPageProps { onBack?: () => void }
export default function SettingPage({ onBack }: SettingPageProps) {
    const [types, setTypes] = useState<TypeOption[]>([])
    const [typeId, setTypeId] = useState<string>('')
    const [specs, setSpecs] = useState<SpecTableRow[]>([])
    const [loadingTypes, setLoadingTypes] = useState(false)
    const [loadingSpecs, setLoadingSpecs] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [editingId, setEditingId] = useState<number | null>(null)
    const abortRef = useRef<AbortController | null>(null)
    useEffect(() => {
        setLoadingTypes(true)
        fetchTypes().then(setTypes).catch(e => setError(e.message)).finally(() => setLoadingTypes(false))
    }, [])
    const loadSpecs = useCallback(async (id: string) => {
        if (!id) { setSpecs([]); return }
        abortRef.current?.abort()
        const ctrl = new AbortController()
        abortRef.current = ctrl
        setLoadingSpecs(true); setError(null); setEditingId(null)
        try {
            const data = await fetchSpecsByType(Number(id), ctrl.signal)
            setSpecs(data)
        } catch (e) {
            if ((e as Error).name === 'AbortError') return
            setError((e as Error).message); setSpecs([])
        } finally { setLoadingSpecs(false) }
    }, [])
    const handleTypeChange = useCallback((val: string) => {
        setTypeId(val); loadSpecs(val)
    }, [loadSpecs])
    const handleSaved = useCallback((updated: SpecTableRow) => {
        setSpecs(prev => prev.map(s => s.SpecInlineID === updated.SpecInlineID ? updated : s))
        setEditingId(null)
    }, [])
    const selectedTypeName = types.find(t => String(t.TypeID) === typeId)?.Type ?? ''
    const TH = ({ children, align = 'right', width }: { children: React.ReactNode; align?: string; width?: number }) => (
        <th style={{ padding: '8px 10px', textAlign: align as any, fontFamily: 'var(--font-sans)', fontSize: '0.7rem', fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase' as const, color: 'var(--text-400)', background: 'var(--surface-1)', whiteSpace: 'nowrap', width: width ?? undefined, borderBottom: '1px solid var(--border-subtle)' }}>
            {children}
        </th>
    )
    return (
        <div className={layoutStyles.root} style={{ display: 'flex', flexDirection: 'column' }}>
            {/* ── Header ── */}
            <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0 24px', height: 56, background: 'var(--surface-0)', borderBottom: '1px solid var(--border-subtle)', flexShrink: 0, position: 'sticky', top: 0, zIndex: 200, boxShadow: '0 1px 4px rgba(0,0,0,.05)' }}>
                <button type="button" onClick={onBack}
                    style={{ display: 'flex', alignItems: 'center', gap: 6, height: 32, padding: '0 12px', background: 'var(--surface-1)', border: '1px solid var(--border-default)', borderRadius: 8, fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-500)', cursor: 'pointer', fontFamily: 'var(--font-sans)', transition: 'all 120ms ease' }}
                    onMouseEnter={e => { const el = e.currentTarget as HTMLElement; el.style.borderColor = 'var(--border-strong)'; el.style.color = 'var(--text-700)' }}
                    onMouseLeave={e => { const el = e.currentTarget as HTMLElement; el.style.borderColor = 'var(--border-default)'; el.style.color = 'var(--text-500)' }}
                >
                    <ArrowLeft size={14} /> Back
                </button>
                <span style={{ width: 1, height: 20, background: 'var(--border-subtle)', flexShrink: 0 }} />
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Settings size={16} color="var(--accent-600)" strokeWidth={2} />
                    <span style={{ fontFamily: 'var(--font-sans)', fontSize: '1rem', fontWeight: 700, letterSpacing: '.16em', color: 'var(--text-600)', textTransform: 'uppercase' }}>Settings</span>
                </div>
                <span style={{ color: 'var(--text-300)' }}>/</span>
                <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.875rem', fontWeight: 600, color: 'var(--accent-600)', letterSpacing: '.04em' }}>Spec Management</span>
                <div style={{ marginLeft: 'auto' }}>
                    <ThemeToggle />
                </div>
            </header>
            {/* ── Body ── */}
            <main style={{ flex: 1, padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1700, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
                {/* Filter bar */}
                <section style={{ background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', borderRadius: 10, boxShadow: '0 1px 4px rgba(0,0,0,.06)', overflow: 'hidden' }}>
                    {/* ✅ แก้ไขตรงนี้ - Filter Parameters Header */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 20px', background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)' }}>
                        {/*<BarChart2 size={13} color="var(--accent-600)"/>*/}
                        <span style={{
                            fontSize: '0.85rem',           // ✅ เพิ่มจาก 0.7rem
                            fontWeight: 700,
                            letterSpacing: '.04em',        // ✅ ลดจาก .14em
                            color: 'var(--accent-600)'     // ✅ ลบ textTransform: 'uppercase'
                        }}>
                            Filter Parameters
                        </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 20, padding: '14px 20px', flexWrap: 'wrap' }}>
                        {/* ✅ แก้ไขตรงนี้ - Product Type Label */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                            <label style={{
                                fontFamily: 'var(--font-sans)',
                                fontSize: '0.85rem',           // ✅ เพิ่มจาก 0.7rem
                                fontWeight: 600,
                                letterSpacing: '.04em',        // ✅ ลดจาก .14em
                                color: 'var(--text-500)'       // ✅ ลบ textTransform: 'uppercase'
                            }}>
                                Product Type
                            </label>
                            <TypeSelect value={typeId} options={types} onChange={handleTypeChange} disabled={loadingTypes} />
                        </div>
                        {loadingSpecs && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 20, color: 'var(--text-400)' }}>
                                <RefreshCw size={13} style={{ animation: 'spin .8s linear infinite' }} />
                                <span style={{ fontSize: '0.8125rem' }}>Loading…</span>
                            </div>
                        )}
                        {!loadingSpecs && specs.length > 0 && (
                            <div style={{ marginTop: 20, display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span style={{ padding: '3px 10px', background: 'var(--accent-50)', border: '1px solid var(--accent-200)', borderRadius: 20, fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-700)' }}>
                                    {specs.length} specs
                                </span>
                                {selectedTypeName && (
                                    <span style={{ fontSize: '0.8125rem', color: 'var(--text-400)', fontWeight: 500 }}>{selectedTypeName}</span>
                                )}
                            </div>
                        )}
                    </div>
                    {error && (
                        <div style={{ margin: '0 20px 14px', padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem', fontWeight: 500, color: 'var(--crit-700)', background: 'var(--crit-50)', border: '1px solid var(--crit-border)', borderLeft: '3px solid var(--crit-600)', borderRadius: 6 }}>
                            <AlertCircle size={14} />{error}
                        </div>
                    )}
                </section>
                {/* Empty states */}
                {typeId && !loadingSpecs && specs.length === 0 && !error && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 200, background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', borderRadius: 10, boxShadow: '0 1px 4px rgba(0,0,0,.06)', fontSize: '0.875rem', color: 'var(--text-400)', letterSpacing: '.04em' }}>
                        No specs found for this type.
                    </div>
                )}
                {!typeId && (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, minHeight: 280, background: 'var(--surface-0)', border: '1px dashed var(--border-subtle)', borderRadius: 10, color: 'var(--text-300)', letterSpacing: '.04em' }}>
                        <Settings size={32} strokeWidth={1} />
                        <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>Select a product type to view specs</span>
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-200)' }}>Use the dropdown above to filter by type</span>
                    </div>
                )}
                {/* Spec Table */}
                {specs.length > 0 && (
                    <section style={{ background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', borderRadius: 10, boxShadow: '0 1px 4px rgba(0,0,0,.06)', overflow: 'hidden' }}>
                        {/* Table header bar */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px 10px 20px', background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)' }}>
                            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                                <span style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase' as const, color: 'var(--accent-600)' }}>Spec List</span>
                                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--text-300)' }}>{selectedTypeName}</span>
                            </div>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-400)', padding: '2px 8px', border: '1px solid var(--border-subtle)', borderRadius: 6, background: 'var(--surface-0)' }}>
                                {specs.length} rows
                            </span>
                        </div>
                        {/* Spec health bar */}
                        <SummaryStrip specs={specs} />
                        {/* Spec bar legend */}
                        {/* <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '7px 20px', background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)', fontSize: '0.7rem', color: 'var(--text-400)', fontFamily: 'var(--font-sans)' }}>
<span style={{ fontWeight: 700, color: 'var(--text-300)', letterSpacing: '.08em' }}>SPEC BAR LEGEND</span>
<span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
<span style={{ display: 'inline-block', width: 24, height: 8, borderRadius: 2, background: 'rgba(190,18,60,.18)', border: '1px solid rgba(190,18,60,.3)' }}/>
Drawing spec (Min–Max)
</span>
<span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
<span style={{ display: 'inline-block', width: 16, height: 5, borderRadius: 2, background: 'rgba(29,78,216,.25)' }}/>
Control limit (LCL–UCL)
</span>
<span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
<span style={{ display: 'inline-block', width: 2, height: 10, borderRadius: 1, background: '#1d4ed8' }}/>
CL
</span>
<span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
<span style={{ display: 'inline-block', width: 2, height: 10, borderRadius: 1, background: '#be123c' }}/>
Avg
</span>
</div> */}
                        <div style={{ overflowX: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'auto' }}>
                                <thead>
                                    {/* <tr>
<th colSpan={4} style={{ background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)' }}/>
<th style={{ background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)', padding: '6px 0', textAlign: 'center', fontSize: '0.6875rem', fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase' as const, color: 'var(--text-300)', whiteSpace: 'nowrap' }}>Spec Bar</th>
<ColGroupHeader label="Drawing Spec" span={3} color="#be123c"/>
<th style={{ background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)', width: 8, padding: 0 }}/>
<ColGroupHeader label="X-Bar" span={3} color="#1d4ed8"/>
<th style={{ background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)', width: 8, padding: 0 }}/>
<ColGroupHeader label="R-Chart" span={3} color="#059669"/>
<th colSpan={4} style={{ background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)'}}/>
</tr> */}
                                    <tr>
                                        <TH align="left">Model</TH>
                                        <TH align="left">Process</TH>
                                        <TH align="left">Parameter</TH>
                                        <TH align="left">Machine</TH>
                                        {/* <TH align="center">—</TH> */}
                                        <TH>MAX</TH><TH>AVG</TH><TH>MIN</TH>
                                        <th style={{ width: 8, background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)', padding: 0 }} />
                                        <TH>UCL</TH><TH>CL</TH><TH>LCL</TH>
                                        <th style={{ width: 8, background: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)', padding: 0 }} />
                                        <TH>R-UCL</TH><TH>R-CL</TH><TH>R-LCL</TH>
                                        <TH align="center">Unit</TH>
                                        <TH align="left">Frequency</TH>
                                        <TH align="center">Status</TH>
                                        <TH align="center">Action</TH>
                                    </tr>
                                </thead>
                                <tbody>
                                    {specs.map((row, idx) =>
                                        editingId === row.SpecInlineID
                                            ? <InlineEditRow key={row.SpecInlineID} row={row} onSaved={handleSaved} onCancel={() => setEditingId(null)} />
                                            : <ViewRow key={row.SpecInlineID} row={row} isEven={idx % 2 === 1} onEdit={() => setEditingId(row.SpecInlineID)} />
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </section>
                )}
            </main>
            <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>
    )
}