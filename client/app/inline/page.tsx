'use client'

import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { Settings, Database, RefreshCw } from 'lucide-react'
import {
  LineChart, Line, YAxis, XAxis, CartesianGrid,
  Tooltip, ReferenceLine, ResponsiveContainer,
} from 'recharts'
import ThemeToggle from '../components/ThemeToggle'
import { useTheme } from '../context/ThemeContext'
import {
  fetchModels, fetchProcesses, fetchParameters, fetchMachines,
  fetchShifts, fetchSpec, fetchInlineData,
  updateInlineRow, deleteInlineRow, insertInlineRow,
} from '../lib/api'
import type {
  ModelOption, ProcessOption, ParameterOption, MachineOption,
  InlineFilters, InlineSpec, RawDataPoint, ChartDataPoint, SPCStatus,
} from '../lib/spcTypes'
import SPCDataTable from './SPCDataTable'
import styles from './inline.module.css'

// ── Cookie helpers ────────────────────────────────────────────────────────
function clearCookie(name: string) {
  document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Strict`
}
function getToken(): string {
  return decodeURIComponent(
    document.cookie.split('; ').find(c => c.startsWith('spc_token='))?.split('=')[1] ?? ''
  )
}

// ── SPC Helpers ───────────────────────────────────────────────────────────
function computeR(d: RawDataPoint): number {
  return Math.max(d.X1, d.X2, d.X3, d.X4, d.X5) - Math.min(d.X1, d.X2, d.X3, d.X4, d.X5)
}

function toChartPoint(d: RawDataPoint): ChartDataPoint {
  const dt = new Date(d.DateTime)
  return {
    ...d,
    r:     computeR(d),
    label: dt.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
  }
}

function computeCpk(data: ChartDataPoint[], spec: InlineSpec): number {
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

function getXBarStatus(avg: number, spec: InlineSpec): SPCStatus {
  if (avg > spec.MaxVal || avg < spec.MinVal) return 'ooc'
  if (avg > spec.UCL    || avg < spec.LCL)   return 'ooc'
  const warn = (spec.UCL - spec.LCL) / 6
  if (avg > spec.UCL - warn || avg < spec.LCL + warn) return 'warn'
  return 'ok'
}

function getRStatus(r: number, spec: InlineSpec): SPCStatus {
  if (r > spec.R_UCL)        return 'ooc'
  if (r > spec.R_UCL * 0.8) return 'warn'
  return 'ok'
}

// ── Chart colors ──────────────────────────────────────────────────────────
function useChartColors(theme: string) {
  return useMemo(() => ({
    grid:    theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
    axis:    theme === 'dark' ? '#8892a4' : '#6b7280',
    accent:  theme === 'dark' ? '#3d9bff' : '#007aff',
    success: theme === 'dark' ? '#34d680' : '#00a855',
    warning: theme === 'dark' ? '#ffb444' : '#f59e0b',
    error:   theme === 'dark' ? '#ff6b72' : '#cf1322',
    cl:      theme === 'dark' ? '#60a5fa' : '#3b82f6',
  }), [theme])
}

// ── URL helpers ───────────────────────────────────────────────────────────
function filtersToParams(f: InlineFilters): URLSearchParams {
  const p = new URLSearchParams()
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

function paramsToFilters(p: URLSearchParams): InlineFilters {
  return {
    modelId:     p.get('modelId')     ? +p.get('modelId')!    : undefined,
    modelName:   p.get('modelName')   ?? undefined,
    processName: p.get('processName') ?? undefined,
    parameter:   p.get('parameter')  ?? undefined,
    machine:     p.get('machine')     ?? undefined,
    specId:      p.get('specId')      ? +p.get('specId')!     : undefined,
    startDate:   p.get('startDate')   ?? undefined,
    endDate:     p.get('endDate')     ?? undefined,
    shift:       p.get('shift')       ?? undefined,
  }
}

// ── Custom dot ────────────────────────────────────────────────────────────
interface DotRendererProps {
  cx?:       number
  cy?:       number
  payload?:  ChartDataPoint
  spec?:     InlineSpec
  valueKey?: 'avg' | 'r'
  isAdmin?:  boolean
  onClick?:  (point: ChartDataPoint) => void
}

function DotRenderer({ cx, cy, payload, spec, valueKey, isAdmin, onClick }: DotRendererProps) {
  if (!cx || !cy || !payload || !spec) return null
  const status = valueKey === 'avg'
    ? getXBarStatus(payload.Avg, spec)
    : getRStatus(payload.r, spec)
  const color = status === 'ooc' ? '#cf1322' : status === 'warn' ? '#f59e0b' : '#34d680'
  return (
    <circle
      cx={cx} cy={cy} r={status === 'ooc' ? 6 : 4}
      fill={color} stroke="#fff" strokeWidth={1.5}
      style={isAdmin ? { cursor: 'pointer' } : undefined}
      onClick={() => { if (isAdmin) onClick?.(payload) }}
    />
  )
}

// ── Tooltip types ─────────────────────────────────────────────────────────
interface TooltipEntry { payload: ChartDataPoint }
interface TooltipProps {
  active?:  boolean
  payload?: TooltipEntry[]
  spec?:    InlineSpec
}

// ── Edit Modal ────────────────────────────────────────────────────────────
interface EditModalProps {
  point:    ChartDataPoint
  spec:     InlineSpec
  onClose:  () => void
  onSaved:  () => void
  onDelete: () => void
}

function EditModal({ point, spec, onClose, onSaved, onDelete }: EditModalProps) {
  const [vals, setVals]         = useState([point.X1, point.X2, point.X3, point.X4, point.X5].map(String))
  const [saving, setSaving]     = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError]       = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)

  const parsed   = vals.map(v => parseFloat(v))
  const allValid = parsed.every(v => !isNaN(v))
  const avg      = allValid ? parsed.reduce((a, b) => a + b, 0) / 5 : null
  const r        = allValid ? Math.max(...parsed) - Math.min(...parsed) : null

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', handler); document.body.style.overflow = prev }
  }, [onClose])

  const handleSave = async () => {
    if (!allValid) return
    setSaving(true); setError(null)
    try {
      await updateInlineRow(point.ID, {
        x1: parsed[0], x2: parsed[1], x3: parsed[2], x4: parsed[3], x5: parsed[4],
      })
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!confirmDel) { setConfirmDel(true); return }
    setDeleting(true); setError(null)
    try {
      await deleteInlineRow(point.ID)
      onDelete()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed')
      setDeleting(false)
    }
  }

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modal} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className={styles.modalHeader}>
          <div>
            <h3 className={styles.modalTitle}>Edit Subgroup</h3>
            <p className={styles.modalMeta}>{point.label} · {point.LotMO} · Shift {point.Shift}</p>
          </div>
          <button className={styles.iconBtn} onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className={styles.modalBody}>
          <div className={styles.specPills}>
            <span className={`${styles.pill} ${styles.pillSpec}`}>USL {spec.MaxVal.toFixed(3)}</span>
            <span className={`${styles.pill} ${styles.pillSpec}`}>LSL {spec.MinVal.toFixed(3)}</span>
            <span className={`${styles.pill} ${styles.pillNom}`}>NOM {spec.AvgVal.toFixed(3)}</span>
            <span className={`${styles.pill} ${styles.pillCl}`}>UCL {spec.UCL.toFixed(3)}</span>
            <span className={`${styles.pill} ${styles.pillCl}`}>LCL {spec.LCL.toFixed(3)}</span>
          </div>
          <div className={styles.valInputs}>
            {vals.map((v, i) => {
              const num     = parseFloat(v)
              const outSpec = !isNaN(num) && (num > spec.MaxVal || num < spec.MinVal)
              const invalid = isNaN(num)
              return (
                <div key={i} className={styles.valField}>
                  <label className={styles.valLabel}>X{i + 1}</label>
                  <input
                    type="number" step="any"
                    className={[
                      styles.valInput,
                      invalid ? styles.valInputError : '',
                      outSpec ? styles.valInputWarn  : '',
                    ].join(' ')}
                    value={v}
                    onChange={e => setVals(p => { const n = [...p]; n[i] = e.target.value; return n })}
                    disabled={saving}
                  />
                  {outSpec && (
                    <span className={styles.valWarnText}>{num > spec.MaxVal ? '▲ USL' : '▼ LSL'}</span>
                  )}
                </div>
              )
            })}
          </div>
          <div className={styles.previewStats}>
            <div className={styles.previewStat}>
              <span className={styles.previewLabel}>X̄ Mean</span>
              <span className={styles.previewValue} style={{ color: 'var(--accent)' }}>
                {allValid ? avg!.toFixed(4) : '—'}
              </span>
            </div>
            <div className={styles.previewStat}>
              <span className={styles.previewLabel}>R Range</span>
              <span className={styles.previewValue} style={{ color: 'var(--success)' }}>
                {allValid ? r!.toFixed(4) : '—'}
              </span>
            </div>
          </div>
          {error && <p className={styles.modalError}>{error}</p>}
        </div>
        <div className={styles.modalFooter}>
          <button
            className={`${styles.btnDanger} ${confirmDel ? styles.btnDangerConfirm : ''}`}
            onClick={handleDelete}
            disabled={saving || deleting}
          >
            {deleting ? 'Deleting…' : confirmDel ? '⚠ Confirm Delete' : 'Delete'}
          </button>
          {confirmDel && (
            <button className={styles.btnSecondary} onClick={() => setConfirmDel(false)} disabled={deleting}>
              Cancel
            </button>
          )}
          <span style={{ flex: 1 }} />
          {!confirmDel && (
            <>
              <button className={styles.btnSecondary} onClick={onClose} disabled={saving}>Cancel</button>
              <button className={styles.btnPrimary} onClick={handleSave} disabled={saving || !allValid}>
                {saving ? 'Saving…' : 'Save Changes'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Skeleton components ───────────────────────────────────────────────────
function SkeletonSpecSection() {
  return (
    <section className={styles.specSection}>
      <div className={`${styles.specCard} ${styles.specCardSkeleton}`}>
        <div className={styles.skeletonHeader}>
          <div className={`${styles.skeletonBlock} ${styles.skeletonTitle}`} />
          <div className={`${styles.skeletonBlock} ${styles.skeletonMeta}`} />
        </div>
        <div className={styles.skeletonProcessGroup}>
          <div className={`${styles.skeletonBlock} ${styles.skeletonProcessName}`} />
          <div className={`${styles.skeletonBlock} ${styles.skeletonMachineName}`} />
        </div>
        <div className={styles.skeletonLimitsTable}>
          {[0, 1, 2].map(i => (
            <div key={i} className={styles.skeletonLimitsRow}>
              <div className={styles.skeletonCell}>
                <div className={`${styles.skeletonBlock} ${styles.skeletonCellLabel}`} />
                <div className={`${styles.skeletonBlock} ${styles.skeletonCellValue}`} />
              </div>
              <div className={styles.skeletonDivider} />
              <div className={styles.skeletonCell}>
                <div className={`${styles.skeletonBlock} ${styles.skeletonCellLabel}`} />
                <div className={`${styles.skeletonBlock} ${styles.skeletonCellValue}`} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className={styles.specCardSide}>
        <div className={`${styles.specCard} ${styles.specCardKpi} ${styles.specCardSkeleton}`}>
          <div className={`${styles.skeletonBlock} ${styles.skeletonKpiLabel}`} />
          <div className={`${styles.skeletonBlock} ${styles.skeletonKpiValue}`} />
          <div className={`${styles.skeletonBlock} ${styles.skeletonKpiSub}`} />
        </div>
        <div className={`${styles.specCard} ${styles.specCardKpi} ${styles.specCardSkeleton}`}>
          <div className={`${styles.skeletonBlock} ${styles.skeletonKpiLabel}`} />
          <div className={`${styles.skeletonBlock} ${styles.skeletonKpiValue}`} />
          <div className={`${styles.skeletonBlock} ${styles.skeletonKpiSub}`} />
        </div>
      </div>
    </section>
  )
}

function SkeletonChartSection() {
  return (
    <section className={styles.chartSection}>
      {[0, 1].map(i => (
        <div key={i} className={`${styles.chartCard} ${styles.specCardSkeleton}`}>
          <div className={styles.chartHeader}>
            <div className={`${styles.skeletonBlock} ${styles.skeletonChartTitle}`} />
            <div className={styles.skeletonLegendGroup}>
              {[0, 1, 2, 3].map(j => (
                <div key={j} className={styles.skeletonLegendItem}>
                  <div className={`${styles.skeletonBlock} ${styles.skeletonLegendLine}`} />
                  <div className={`${styles.skeletonBlock} ${styles.skeletonLegendText}`} />
                </div>
              ))}
            </div>
          </div>
          <div className={`${styles.chartWrap} ${styles.skeletonChartArea}`}>
            {/* Fake chart lines for visual structure */}
            <svg width="100%" height="100%" preserveAspectRatio="none">
              <line x1="0" y1="30%" x2="100%" y2="30%" stroke="var(--border)" strokeDasharray="5 3" strokeWidth="1" />
              <line x1="0" y1="50%" x2="100%" y2="50%" stroke="var(--border)" strokeWidth="1.5" />
              <line x1="0" y1="70%" x2="100%" y2="70%" stroke="var(--border)" strokeDasharray="5 3" strokeWidth="1" />
              <polyline
                points="0,65% 10%,55% 20%,50% 30%,58% 40%,45% 50%,52% 60%,48% 70%,55% 80%,47% 90%,53% 100%,50%"
                fill="none"
                stroke="var(--border-strong)"
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          </div>
        </div>
      ))}
    </section>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────────────────────────────────────
export default function InlinePage() {
  const router      = useRouter()
  const pathname    = usePathname()
  const searchParams = useSearchParams()
  const { theme }   = useTheme()
  const colors      = useChartColors(theme)

  const [role,  setRole]  = useState('')
  const [user,  setUser]  = useState('')
  const [ready, setReady] = useState(false)

  const [models,     setModels]     = useState<ModelOption[]>([])
  const [processes,  setProcesses]  = useState<ProcessOption[]>([])
  const [parameters, setParameters] = useState<ParameterOption[]>([])
  const [machines,   setMachines]   = useState<MachineOption[]>([])
  const [shifts,     setShifts]     = useState<string[]>([])

  // ── filters เริ่มจาก URL โดยตรง ──────────────────────────────────────────
  const [filters, setFilters] = useState<InlineFilters>(() => paramsToFilters(searchParams))

  const [spec,    setSpec]    = useState<InlineSpec | null>(null)
  const [rawData, setRawData] = useState<RawDataPoint[]>([])
  const [isReal,  setIsReal]  = useState(false)
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [applied, setApplied] = useState(false)

  const [editPoint,     setEditPoint]     = useState<ChartDataPoint | null>(null)
  const [showXBarTable, setShowXBarTable] = useState(false)
  const [showRTable,    setShowRTable]    = useState(false)
  const abortRef      = useRef<AbortController | null>(null)
  const didAutoApply  = useRef(false)  // กันไม่ให้ auto-apply ซ้ำ

  // ── Auth check ───────────────────────────────────────────────────────────
  useEffect(() => {
    const storedRole = sessionStorage.getItem('spc_role') ?? ''
    const storedUser = sessionStorage.getItem('spc_user') ?? ''
    if (!storedRole) { router.replace('/login'); return }
    setRole(storedRole); setUser(storedUser); setReady(true)
  }, [router])

  // ── Sync filters → URL (ไม่ scroll, ไม่ push history) ────────────────────
  useEffect(() => {
    if (!ready) return
    const params = filtersToParams(filters)
    const newUrl = params.toString() ? `${pathname}?${params.toString()}` : pathname
    router.replace(newUrl, { scroll: false })
  }, [filters, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Load models ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (!ready) return
    fetchModels().then(setModels).catch(console.error)
  }, [ready])

  // ── Rehydrate dropdowns จาก URL หลัง refresh ──────────────────────────────
  // เรียกหลัง models โหลดเสร็จ เพื่อให้ dropdown มี options ก่อน render
  useEffect(() => {
    if (!ready || !filters.modelId || models.length === 0) return

    async function rehydrate() {
      try {
        // processes
        const procs = await fetchProcesses(filters.modelId!).catch(() => [] as ProcessOption[])
        setProcesses(procs)

        if (!filters.processName) return

        // parameters
        const params = await fetchParameters(filters.modelId!, filters.processName).catch(() => [] as ParameterOption[])
        setParameters(params)

        if (!filters.parameter) return

        // machines
        const machs = await fetchMachines(filters.modelId!, filters.processName, filters.parameter).catch(() => [] as MachineOption[])
        setMachines(machs)

        // shifts (ถ้ามี specId + dates)
        if (filters.specId && filters.startDate && filters.endDate) {
          const sh = await fetchShifts(filters.specId, filters.startDate, filters.endDate).catch(() => [] as string[])
          setShifts(sh)
        }

        // ── Auto-apply ครั้งแรกถ้า URL มีข้อมูลครบ ───────────────────────────
        if (!didAutoApply.current && filters.specId && filters.startDate && filters.endDate) {
          didAutoApply.current = true
          // ใช้ timeout เล็กน้อยเพื่อให้ state flush ก่อน
          setTimeout(() => applyFilters(filters), 0)
        }
      } catch (e) {
        console.error('rehydrate failed:', e)
      }
    }

    rehydrate()
  }, [ready, models]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── applyFilters — รับ filters ตรงๆ ป้องกัน stale closure ────────────────
  const applyFilters = useCallback(async (f: InlineFilters) => {
    const { specId, startDate, endDate } = f
    if (!specId || !startDate || !endDate) {
      setError('Please fill in all required filters (Model → Machine + Date range)')
      return
    }
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setLoading(true); setError(null); setApplied(false); setRawData([]); setSpec(null)
    try {
      const [specData, dataResult] = await Promise.all([
        fetchSpec(specId, ctrl.signal),
        fetchInlineData({ specId, startDate, endDate, shift: f.shift || undefined, useReal: isReal }, ctrl.signal),
      ])
      setSpec(specData); setRawData(dataResult.data); setApplied(true)
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      setError(e instanceof Error ? e.message : 'Failed to load data')
    } finally {
      setLoading(false)
    }
  }, [isReal])

  const handleApply = useCallback(() => applyFilters(filters), [applyFilters, filters])

  // ── refetchData — หลัง mutation ─────────────────────────────────────────
  const refetchData = useCallback(async () => {
    const { specId, startDate, endDate } = filters
    if (!specId || !startDate || !endDate) return
    try {
      const dataResult = await fetchInlineData({
        specId, startDate, endDate,
        shift: filters.shift || undefined,
        useReal: isReal,
      })
      setRawData(dataResult.data)
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      console.error('refetchData failed:', e)
    }
  }, [filters, isReal])

  // ── Filter change handlers ────────────────────────────────────────────────
  const handleModelChange = useCallback(async (modelId: number, modelName: string) => {
    setFilters({ modelId, modelName })
    setProcesses([]); setParameters([]); setMachines([]); setShifts([])
    if (!modelId) return
    const data = await fetchProcesses(modelId).catch(() => [] as ProcessOption[])
    setProcesses(data)
  }, [])

  const handleProcessChange = useCallback(async (processName: string) => {
    setFilters(p => ({ ...p, processName, parameter: undefined, machine: undefined, specId: undefined }))
    setParameters([]); setMachines([]); setShifts([])
    if (!processName || !filters.modelId) return
    const data = await fetchParameters(filters.modelId, processName).catch(() => [] as ParameterOption[])
    setParameters(data)
  }, [filters.modelId])

  const handleParameterChange = useCallback(async (parameter: string) => {
    setFilters(p => ({ ...p, parameter, machine: undefined, specId: undefined }))
    setMachines([]); setShifts([])
    if (!parameter || !filters.modelId || !filters.processName) return
    const data = await fetchMachines(filters.modelId, filters.processName, parameter).catch(() => [] as MachineOption[])
    setMachines(data)
  }, [filters.modelId, filters.processName])

  const handleMachineChange = useCallback((machine: string) => {
    const m = machines.find(x => x.Machine === machine)
    setFilters(p => ({ ...p, machine, specId: m?.SpecInlineID }))
  }, [machines])

  const loadShifts = useCallback(async (specId: number, startDate: string, endDate: string) => {
    if (!specId || !startDate || !endDate) return
    const data = await fetchShifts(specId, startDate, endDate).catch(() => [] as string[])
    setShifts(data)
  }, [])

  const handleClear = useCallback(() => {
    abortRef.current?.abort()
    setFilters({})
    setSpec(null); setRawData([])
    setProcesses([]); setParameters([]); setMachines([]); setShifts([])
    setApplied(false); setError(null); setIsReal(false)
    didAutoApply.current = false
  }, [])

  const handleToggleReal = useCallback(() => { setIsReal(p => !p) }, [])

  // ── Re-fetch เมื่อ toggle real/fake ──────────────────────────────────────
  useEffect(() => {
    if (applied) handleApply()
  }, [isReal]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogout = useCallback(async () => {
    try {
      await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'}/api/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      })
    } catch { /* continue */ } finally {
      clearCookie('spc_token'); sessionStorage.clear(); router.replace('/login')
    }
  }, [router])

  // ── Derived chart data ────────────────────────────────────────────────────
  const chartData  = useMemo(() => rawData.map(toChartPoint), [rawData])
  const cpk        = useMemo(() => spec ? computeCpk(chartData, spec) : null, [chartData, spec])
  const avgValue   = useMemo(
    () => chartData.length > 0 ? chartData.reduce((s, d) => s + d.Avg, 0) / chartData.length : null,
    [chartData],
  )
  const xBarDomain = useMemo((): [number, number] => {
    if (!spec || chartData.length === 0) return [0, 1]
    const allY = chartData.map(d => d.Avg)
    const minY = Math.min(spec.MinVal, spec.LCL, ...allY)
    const maxY = Math.max(spec.MaxVal, spec.UCL, ...allY)
    const pad  = (maxY - minY) * 0.1 || 1
    return [minY - pad, maxY + pad]
  }, [spec, chartData])
  const rDomain = useMemo((): [number, number] => {
    if (!spec || chartData.length === 0) return [0, 1]
    const maxR = Math.max(spec.R_UCL, ...chartData.map(d => d.r))
    return [0, maxR * 1.25 || 1]
  }, [spec, chartData])
  const tickInterval = chartData.length > 20 ? Math.ceil(chartData.length / 20) - 1 : 0

  const handleDotClick = useCallback((point: ChartDataPoint) => {
    if (role !== 'admin' || isReal) return
    setEditPoint(point)
  }, [role, isReal])

  const handleEditSaved  = useCallback(() => { setEditPoint(null); refetchData() }, [refetchData])
  const handleDeleteRow  = useCallback(() => { setEditPoint(null); refetchData() }, [refetchData])
  const handleInsertedRow = useCallback(() => { refetchData() }, [refetchData])

  const initials = user ? user.slice(0, 2).toUpperCase() : '??'

  // ── ยังไม่ ready (auth check) ─────────────────────────────────────────────
  if (!ready) return null

  // ── Helper: มีตัวเลือกครบพอจะแสดง skeleton ไหม ───────────────────────────
  // แสดง skeleton ทันทีที่ยังไม่ apply (หรือ loading อยู่)
  const showSkeleton = !applied || loading

  return (
    <div className={styles.root}>
      <div className={styles.bgGrid} />

      {/* ── Top Bar ── */}
      <header className={styles.topBar}>
        <div className={styles.brand}>
          <div className={styles.logoMark} />
          <span className={styles.brandName}>SPC System</span>
          <span className={styles.pageBreadcrumb}>/ In-line</span>
        </div>
        <div className={styles.topRight}>
          {role === 'admin' && (
            <button
              className={`${styles.dbToggle} ${isReal ? styles.dbToggleReal : ''}`}
              onClick={handleToggleReal}
              title={isReal ? 'Real Data — click to switch to Fake' : 'Fake Data — click to switch to Real'}
            >
              <Database size={13} />
              <span>{isReal ? 'Real Data' : 'Fake Data'}</span>
            </button>
          )}
          {role === 'admin' && (
            <button className={styles.iconBtn} aria-label="Settings"><Settings size={15} /></button>
          )}
          <div className={styles.userBadge}>
            <div className={styles.avatar}>{initials}</div>
            <span className={styles.userName}>{user}</span>
            <span className={`${styles.rolePill} ${role === 'admin' ? styles.pillAdmin : styles.pillProd}`}>
              {role}
            </span>
          </div>
          <ThemeToggle />
          <button className={styles.logoutBtn} onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      <main className={styles.main}>

        {/* ── Filter ── */}
        <section className={styles.filterSection}>
          <div className={styles.filterGrid}>
            {/* Model */}
            <div className={styles.filterField}>
              <label className={styles.filterLabel}>Model Name</label>
              <select
                className={styles.filterSelect}
                value={filters.modelId ?? ''}
                onChange={e => {
                  const id = parseInt(e.target.value)
                  handleModelChange(id, models.find(m => m.FullModelID === id)?.FullModelName ?? '')
                }}
              >
                <option value="">— Select —</option>
                {models.map(m => <option key={m.FullModelID} value={m.FullModelID}>{m.FullModelName}</option>)}
              </select>
            </div>
            {/* Process */}
            <div className={styles.filterField}>
              <label className={styles.filterLabel}>Process</label>
              <select
                className={styles.filterSelect}
                value={filters.processName ?? ''}
                disabled={!filters.modelId}
                onChange={e => handleProcessChange(e.target.value)}
              >
                <option value="">— Select —</option>
                {processes.map(p => <option key={p.ProcessID} value={p.ProcessName}>{p.ProcessName}</option>)}
              </select>
            </div>
            {/* Parameter */}
            <div className={styles.filterField}>
              <label className={styles.filterLabel}>Parameter</label>
              <select
                className={styles.filterSelect}
                value={filters.parameter ?? ''}
                disabled={!filters.processName}
                onChange={e => handleParameterChange(e.target.value)}
              >
                <option value="">— Select —</option>
                {parameters.map(p => <option key={`${p.ProcessID}-${p.Parameter}`} value={p.Parameter}>{p.Parameter}</option>)}
              </select>
            </div>
            {/* Machine */}
            <div className={styles.filterField}>
              <label className={styles.filterLabel}>Machine</label>
              <select
                className={styles.filterSelect}
                value={filters.machine ?? ''}
                disabled={!filters.parameter}
                onChange={e => handleMachineChange(e.target.value)}
              >
                <option value="">— Select —</option>
                {machines.map(m => <option key={m.ProcessID} value={m.Machine}>{m.Machine}</option>)}
              </select>
            </div>
            {/* Start Date */}
            <div className={styles.filterField}>
              <label className={styles.filterLabel}>Start Date</label>
              <input
                type="date"
                className={styles.filterInput}
                value={filters.startDate ?? ''}
                onChange={e => {
                  setFilters(p => ({ ...p, startDate: e.target.value }))
                  if (filters.specId && e.target.value && filters.endDate)
                    loadShifts(filters.specId, e.target.value, filters.endDate)
                }}
              />
            </div>
            {/* End Date */}
            <div className={styles.filterField}>
              <label className={styles.filterLabel}>End Date</label>
              <input
                type="date"
                className={styles.filterInput}
                value={filters.endDate ?? ''}
                onChange={e => {
                  setFilters(p => ({ ...p, endDate: e.target.value }))
                  if (filters.specId && filters.startDate && e.target.value)
                    loadShifts(filters.specId, filters.startDate, e.target.value)
                }}
              />
            </div>
            {/* Shift */}
            <div className={styles.filterField}>
              <label className={styles.filterLabel}>Shift</label>
              <select
                className={styles.filterSelect}
                value={filters.shift ?? ''}
                onChange={e => setFilters(p => ({ ...p, shift: e.target.value }))}
              >
                <option value="">All Shifts</option>
                {shifts.map(s => <option key={s} value={s}>Shift {s}</option>)}
              </select>
            </div>
          </div>
          <div className={styles.filterActions}>
            <button className={styles.btnSecondary} onClick={handleClear}>Clear</button>
            <button
              className={styles.btnPrimary}
              onClick={handleApply}
              disabled={loading || !filters.specId || !filters.startDate || !filters.endDate}
            >
              {loading
                ? <><RefreshCw size={13} className={styles.spinIcon} /> Loading…</>
                : 'Apply Filter'
              }
            </button>
          </div>
          {error && <p className={styles.errorMsg}>{error}</p>}
        </section>

        {/* ── Spec + KPI ──────────────────────────────────────────────────────
            แสดง skeleton เมื่อยังไม่มีข้อมูล / loading
            แสดงข้อมูลจริงเมื่อ applied && spec
        ── */}
        {showSkeleton && !error
          ? <SkeletonSpecSection />
          : applied && spec && (
            <section className={styles.specSection}>
              <div className={styles.specCard}>
                <div className={styles.specCardHeader}>
                  <span className={styles.specCardTitle}>Drawing Space</span>
                  <span className={styles.specCardMeta}>{spec.Frequency}</span>
                </div>
                <div className={styles.specCardProcess}>
                  <span className={styles.specProcessName}>{filters.processName} — {filters.parameter}</span>
                  <span className={styles.specMachine}>{filters.machine}</span>
                </div>
                <div className={styles.specLimitsTable}>
                  {[
                    { l: 'UCL', lv: spec.UCL,    lc: 'var(--warning, #f59e0b)', r: 'MAX (USL)', rv: spec.MaxVal, rc: 'var(--error-text)' },
                    { l: 'CL',  lv: spec.CL,     lc: 'var(--accent)',            r: 'AVG (NOM)', rv: spec.AvgVal, rc: 'var(--accent)' },
                    { l: 'LCL', lv: spec.LCL,    lc: 'var(--warning, #f59e0b)', r: 'MIN (LSL)', rv: spec.MinVal, rc: 'var(--error-text)' },
                  ].map(row => (
                    <div key={row.l} className={styles.specLimitsRow}>
                      <div className={styles.specCell}>
                        <span className={styles.specCellLabel}>{row.l}</span>
                        <span className={styles.specCellValue} style={{ color: row.lc }}>{row.lv.toFixed(3)}</span>
                      </div>
                      <div className={styles.specDivider} />
                      <div className={styles.specCell}>
                        <span className={styles.specCellLabel}>{row.r}</span>
                        <span className={styles.specCellValue} style={{ color: row.rc }}>{row.rv.toFixed(3)}</span>
                      </div>
                    </div>
                  ))}
                  <div className={styles.specUnit}>{spec.Unit}</div>
                </div>
                <div className={styles.specSampling}>
                  <span className={styles.specSamplingLabel}>Sampling</span>
                  <span className={styles.specSamplingValue}>{spec.Frequency}</span>
                </div>
              </div>
              <div className={styles.specCardSide}>
                <div className={`${styles.specCard} ${styles.specCardKpi}`}>
                  <span className={styles.kpiLabel}>Cpk</span>
                  <span className={styles.kpiValue} style={{
                    color: cpk == null         ? 'var(--text-muted)'
                         : cpk >= 1.33         ? 'var(--success)'
                         : cpk >= 1.00         ? 'var(--warning, #f59e0b)'
                         : 'var(--error-text)',
                  }}>
                    {cpk != null ? cpk.toFixed(3) : '—'}
                  </span>
                  <span className={styles.kpiSub}>
                    {cpk == null ? '' : cpk >= 1.33 ? '✓ Capable' : cpk >= 1.00 ? '△ Marginal' : '✕ Not Capable'}
                  </span>
                </div>
                <div className={`${styles.specCard} ${styles.specCardKpi}`}>
                  <span className={styles.kpiLabel}>X̄̄ Average</span>
                  <span className={styles.kpiValue} style={{ color: 'var(--accent)' }}>
                    {avgValue != null ? avgValue.toFixed(4) : '—'}
                  </span>
                  <span className={styles.kpiSub}>{spec.Unit} · {chartData.length} subgroups</span>
                </div>
              </div>
            </section>
          )
        }

        {/* ── Charts ──────────────────────────────────────────────────────────
            แสดง skeleton เมื่อยังไม่มีข้อมูล / loading
            แสดงข้อมูลจริงเมื่อ applied && spec && data
        ── */}
        {showSkeleton && !error
          ? <SkeletonChartSection />
          : applied && spec && chartData.length > 0 && (
            <section className={styles.chartSection}>
              {role === 'admin' && !isReal && (
                <p className={styles.adminHint}>Click on any data point to edit X1–X5 values</p>
              )}
              {/* X-Bar */}
              <div className={styles.chartCard}>
                <div className={styles.chartHeader}>
                  <h3 className={styles.chartTitle}>X-Bar Chart</h3>
                  <div className={styles.chartLegend}>
                    <LegendDot color={colors.error}   label={`USL ${spec.MaxVal.toFixed(2)}`} />
                    <LegendDot color={colors.error}   label={`LSL ${spec.MinVal.toFixed(2)}`} />
                    <LegendDot color={colors.warning} label={`UCL ${spec.UCL.toFixed(2)}`} />
                    <LegendDot color={colors.warning} label={`LCL ${spec.LCL.toFixed(2)}`} />
                    <LegendDot color={colors.cl}      label={`CL ${spec.CL.toFixed(2)}`} solid />
                    <button
                      className={styles.tableToggleBtn}
                      onClick={() => setShowXBarTable(p => !p)}
                      aria-pressed={showXBarTable}
                    >
                      {showXBarTable ? '📈 Chart' : '📋 Table'}
                    </button>
                  </div>
                </div>
                {showXBarTable ? (
                  <SPCDataTable
                    data={chartData} spec={spec} specId={filters.specId!} mode="xbar"
                    isAdmin={role === 'admin' && !isReal}
                    onEdit={role === 'admin' && !isReal ? handleDotClick : undefined}
                    onDeleted={handleDeleteRow}
                    onInserted={handleInsertedRow}
                  />
                ) : (
                  <div className={styles.chartWrap}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData} margin={{ top: 16, right: 32, left: 8, bottom: 80 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={colors.grid} vertical={false} />
                        <XAxis dataKey="label" stroke={colors.axis} tick={{ fontSize: 10, dy: 12, dx: 16 }}
                          tickLine={false} axisLine={{ stroke: colors.axis }} angle={40}
                          textAnchor="start" interval={tickInterval} height={80} />
                        <YAxis domain={xBarDomain} stroke={colors.axis} tick={{ fontSize: 11 }}
                          tickLine={false} axisLine={false} tickFormatter={(v: number) => v.toFixed(2)} />
                        <Tooltip content={<XBarTooltip spec={spec} />} />
                        <ReferenceLine y={spec.MaxVal} stroke={colors.error}   strokeDasharray="5 3" strokeWidth={1.5} />
                        <ReferenceLine y={spec.MinVal} stroke={colors.error}   strokeDasharray="5 3" strokeWidth={1.5} />
                        <ReferenceLine y={spec.UCL}    stroke={colors.warning} strokeDasharray="4 3" strokeWidth={1.5} />
                        <ReferenceLine y={spec.LCL}    stroke={colors.warning} strokeDasharray="4 3" strokeWidth={1.5} />
                        <ReferenceLine y={spec.CL}     stroke={colors.cl}                            strokeWidth={1.5} />
                        <Line type="monotone" dataKey="Avg" stroke={colors.accent} strokeWidth={2}
                          dot={(p: DotRendererProps) => (
                            <DotRenderer key={`xb-${p.payload?.ID}`} {...p}
                              spec={spec} valueKey="avg"
                              isAdmin={role === 'admin' && !isReal} onClick={handleDotClick} />
                          )}
                          activeDot={false} isAnimationActive={chartData.length < 200} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
              {/* R-Chart */}
              <div className={styles.chartCard}>
                <div className={styles.chartHeader}>
                  <h3 className={styles.chartTitle}>R-Chart</h3>
                  <div className={styles.chartLegend}>
                    <LegendDot color={colors.warning} label={`R-UCL ${spec.R_UCL.toFixed(2)}`} />
                    <LegendDot color={colors.cl}      label={`R-CL ${spec.R_CL.toFixed(2)}`} solid />
                    <button
                      className={styles.tableToggleBtn}
                      onClick={() => setShowRTable(p => !p)}
                      aria-pressed={showRTable}
                    >
                      {showRTable ? '📈 Chart' : '📋 Table'}
                    </button>
                  </div>
                </div>
                {showRTable ? (
                  <SPCDataTable
                    data={chartData} spec={spec} specId={filters.specId!} mode="r"
                    isAdmin={role === 'admin' && !isReal}
                    onEdit={role === 'admin' && !isReal ? handleDotClick : undefined}
                    onDeleted={handleDeleteRow}
                    onInserted={handleInsertedRow}
                  />
                ) : (
                  <div className={styles.chartWrap}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData} margin={{ top: 16, right: 32, left: 8, bottom: 80 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={colors.grid} vertical={false} />
                        <XAxis dataKey="label" stroke={colors.axis} tick={{ fontSize: 10, dy: 12, dx: 16 }}
                          tickLine={false} axisLine={{ stroke: colors.axis }} angle={40}
                          textAnchor="start" interval={tickInterval} height={80} />
                        <YAxis domain={rDomain} stroke={colors.axis} tick={{ fontSize: 11 }}
                          tickLine={false} axisLine={false} tickFormatter={(v: number) => v.toFixed(3)} />
                        <Tooltip content={<RTooltip />} />
                        <ReferenceLine y={spec.R_UCL} stroke={colors.warning} strokeDasharray="4 3" strokeWidth={1.5} />
                        <ReferenceLine y={spec.R_CL}  stroke={colors.cl}                            strokeWidth={1.5} />
                        <ReferenceLine y={0}          stroke={colors.axis}    strokeDasharray="2 2" strokeWidth={1} />
                        <Line type="monotone" dataKey="r" stroke={colors.success} strokeWidth={2}
                          dot={(p: DotRendererProps) => (
                            <DotRenderer key={`r-${p.payload?.ID}`} {...p}
                              spec={spec} valueKey="r"
                              isAdmin={role === 'admin' && !isReal} onClick={handleDotClick} />
                          )}
                          activeDot={false} isAnimationActive={chartData.length < 200} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </section>
          )
        }

        {/* No data after apply */}
        {applied && spec && chartData.length === 0 && !loading && (
          <div className={styles.emptyState}><p>No data found for the selected filters.</p></div>
        )}

      </main>

      {editPoint && spec && (
        <EditModal
          point={editPoint} spec={spec}
          onClose={() => setEditPoint(null)}
          onSaved={handleEditSaved}
          onDelete={handleDeleteRow}
        />
      )}
    </div>
  )
}

// ── Helpers ────────────────────────────────────────────────────────────────
function LegendDot({ color, label, solid }: { color: string; label: string; solid?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{
        display: 'inline-block', width: 20, height: 0,
        borderTop: solid ? `3px solid ${color}` : `2px dashed ${color}`,
        opacity: 0.9,
      }} />
      <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono,monospace)' }}>
        {label}
      </span>
    </div>
  )
}

function XBarTooltip({ active, payload, spec }: TooltipProps) {
  if (!active || !payload?.length || !spec) return null
  const d = payload[0].payload
  return (
    <div style={{
      background: 'var(--bg-elevated)', border: '1px solid var(--border)',
      borderRadius: 8, padding: '10px 14px', fontSize: 12,
      boxShadow: 'var(--shadow-card)', fontFamily: 'var(--font-mono,monospace)',
    }}>
      <div style={{ color: 'var(--text-secondary)', marginBottom: 6 }}>{d.label}</div>
      <div style={{ color: 'var(--text-muted)', marginBottom: 4 }}>LotMO: {d.LotMO} · Shift {d.Shift}</div>
      {([1,2,3,4,5] as const).map(i => (
        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
          <span style={{ color: 'var(--text-secondary)' }}>X{i}</span>
          <span style={{ color: 'var(--text-primary)' }}>
            {(d[`X${i}` as keyof ChartDataPoint] as number).toFixed(4)}
          </span>
        </div>
      ))}
      <div style={{ borderTop: '1px solid var(--divider)', marginTop: 6, paddingTop: 6, display: 'flex', justifyContent: 'space-between', gap: 16 }}>
        <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>X̄ Avg</span>
        <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{d.Avg.toFixed(4)}</span>
      </div>
    </div>
  )
}

function RTooltip({ active, payload }: TooltipProps) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div style={{
      background: 'var(--bg-elevated)', border: '1px solid var(--border)',
      borderRadius: 8, padding: '10px 14px', fontSize: 12,
      boxShadow: 'var(--shadow-card)', fontFamily: 'var(--font-mono,monospace)',
    }}>
      <div style={{ color: 'var(--text-secondary)', marginBottom: 6 }}>{d.label}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
        <span style={{ color: 'var(--text-secondary)' }}>R (Range)</span>
        <span style={{ color: 'var(--success)', fontWeight: 700 }}>{d.r.toFixed(4)}</span>
      </div>
      <div style={{ color: 'var(--text-muted)', fontSize: 11, marginTop: 4 }}>max − min of X1–X5</div>
    </div>
  )
}