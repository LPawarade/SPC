'use client'

// ============================================================
// InlinePage.tsx — SPC System / Inline Dashboard
// Main component: state, data fetching, filter handlers, render
// ============================================================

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
} from '../lib/api'
import type {
  ModelOption, ProcessOption, ParameterOption, MachineOption,
  InlineFilters, InlineSpec, RawDataPoint, ChartDataPoint, SPCStatus,
} from '../lib/spcTypes'

import EditModal    from './EditModal'
import { SkeletonSpecSection, SkeletonChartSection } from './SkeletonDashboard'
import {
  clearCookie, getToken,
  toChartPoint, computeCpk, getXBarStatus, getRStatus,
  useChartColors, filtersToParams, paramsToFilters,
} from './helpers'
import layoutStyles from './styles/layout.module.css'
import topbarStyles from './styles/topbar.module.css'
import filterStyles from './styles/filter.module.css'
import specStyles   from './styles/spec.module.css'
import chartStyles  from './styles/chart.module.css'
import SPCDataTable from './SPCDataTable'

// ── Local sub-components (chart-only, no external deps needed) ────────────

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
  const status: SPCStatus = valueKey === 'avg'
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

interface TooltipEntry { payload: ChartDataPoint }
interface TooltipProps {
  active?:  boolean
  payload?: TooltipEntry[]
  spec?:    InlineSpec
}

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
      <div style={{ color: 'var(--text-muted)', marginBottom: 4 }}>
        LotMO: {d.LotMO} · Shift {d.Shift}
      </div>
      {([1, 2, 3, 4, 5] as const).map(i => (
        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
          <span style={{ color: 'var(--text-secondary)' }}>X{i}</span>
          <span style={{ color: 'var(--text-primary)' }}>
            {(d[`X${i}` as keyof ChartDataPoint] as number).toFixed(4)}
          </span>
        </div>
      ))}
      <div style={{
        borderTop: '1px solid var(--divider)', marginTop: 6, paddingTop: 6,
        display: 'flex', justifyContent: 'space-between', gap: 16,
      }}>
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
      <div style={{ color: 'var(--text-muted)', fontSize: 11, marginTop: 4 }}>
        max − min of X1–X5
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────────────────────────────────────
export default function InlinePage() {
  const router       = useRouter()
  const pathname     = usePathname()
  const searchParams = useSearchParams()
  const { theme }    = useTheme()
  const colors       = useChartColors(theme)

  // ── Auth ─────────────────────────────────────────────────────────────────
  const [role,  setRole]  = useState('')
  const [user,  setUser]  = useState('')
  const [ready, setReady] = useState(false)

  // ── Dropdown options ──────────────────────────────────────────────────────
  const [models,     setModels]     = useState<ModelOption[]>([])
  const [processes,  setProcesses]  = useState<ProcessOption[]>([])
  const [parameters, setParameters] = useState<ParameterOption[]>([])
  const [machines,   setMachines]   = useState<MachineOption[]>([])
  const [shifts,     setShifts]     = useState<string[]>([])

  // ── Filters — init จาก URL params ────────────────────────────────────────
  const [filters, setFilters] = useState<InlineFilters>(() => paramsToFilters(searchParams))

  // ── Data state ────────────────────────────────────────────────────────────
  const [spec,    setSpec]    = useState<InlineSpec | null>(null)
  const [rawData, setRawData] = useState<RawDataPoint[]>([])
  const [isReal,  setIsReal]  = useState(false)
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [applied, setApplied] = useState(false)

  // ── UI state ──────────────────────────────────────────────────────────────
  const [editPoint,     setEditPoint]     = useState<ChartDataPoint | null>(null)
  const [showXBarTable, setShowXBarTable] = useState(false)
  const [showRTable,    setShowRTable]    = useState(false)

  const abortRef     = useRef<AbortController | null>(null)
  const didAutoApply = useRef(false)   // กัน auto-apply ซ้ำ

  // ── Auth check ────────────────────────────────────────────────────────────
  useEffect(() => {
    const storedRole = sessionStorage.getItem('spc_role') ?? ''
    const storedUser = sessionStorage.getItem('spc_user') ?? ''
    if (!storedRole) { router.replace('/login'); return }
    setRole(storedRole); setUser(storedUser); setReady(true)
  }, [router])

  // ── Sync filters → URL ────────────────────────────────────────────────────
  // ใช้ replace (ไม่ push) เพื่อไม่สร้าง history entry ใหม่ทุกครั้งที่กรอก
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

  // ── Rehydrate dropdowns หลัง refresh ─────────────────────────────────────
  // ทำงานหลัง models โหลดเสร็จ เพื่อให้ dropdown มี options ก่อน render
  useEffect(() => {
    if (!ready || !filters.modelId || models.length === 0) return

    async function rehydrate() {
      try {
        const procs = await fetchProcesses(filters.modelId!).catch(() => [] as ProcessOption[])
        setProcesses(procs)
        if (!filters.processName) return

        const params = await fetchParameters(filters.modelId!, filters.processName).catch(() => [] as ParameterOption[])
        setParameters(params)
        if (!filters.parameter) return

        const machs = await fetchMachines(filters.modelId!, filters.processName, filters.parameter).catch(() => [] as MachineOption[])
        setMachines(machs)

        if (filters.specId && filters.startDate && filters.endDate) {
          const sh = await fetchShifts(filters.specId, filters.startDate, filters.endDate).catch(() => [] as string[])
          setShifts(sh)
        }

        // Auto-apply ครั้งแรกถ้า URL มีข้อมูลครบ
        if (!didAutoApply.current && filters.specId && filters.startDate && filters.endDate) {
          didAutoApply.current = true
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
        fetchInlineData(
          { specId, startDate, endDate, shift: f.shift || undefined, useReal: isReal },
          ctrl.signal,
        ),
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

  // ── refetchData — หลัง mutation (insert/edit/delete) ─────────────────────
  // ไม่ reset applied/spec ก่อน → UI ไม่ flash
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

  const handleToggleReal = useCallback(() => setIsReal(p => !p), [])

  // Re-fetch เมื่อ toggle real/fake
  useEffect(() => {
    if (applied) handleApply()
  }, [isReal]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogout = useCallback(async () => {
    try {
      await fetch(
        `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'}/api/auth/logout`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        },
      )
    } catch { /* continue */ } finally {
      clearCookie('spc_token'); sessionStorage.clear(); router.replace('/login')
    }
  }, [router])

  // ── Mutation callbacks ────────────────────────────────────────────────────
  const handleEditSaved   = useCallback(() => { setEditPoint(null); refetchData() }, [refetchData])
  const handleDeleteRow   = useCallback(() => { setEditPoint(null); refetchData() }, [refetchData])
  const handleInsertedRow = useCallback(() => { refetchData() }, [refetchData])

  const handleDotClick = useCallback((point: ChartDataPoint) => {
    if (role !== 'admin' || isReal) return
    setEditPoint(point)
  }, [role, isReal])

  // ── Derived chart data ────────────────────────────────────────────────────
  const chartData  = useMemo(() => rawData.map(toChartPoint), [rawData])
  const cpk        = useMemo(() => spec ? computeCpk(chartData, spec) : null, [chartData, spec])
  const avgValue   = useMemo(
    () => chartData.length > 0
      ? chartData.reduce((s, d) => s + d.Avg, 0) / chartData.length
      : null,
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

  const initials    = user ? user.slice(0, 2).toUpperCase() : '??'
  const showSkeleton = !applied || loading   // true = แสดง skeleton แทนเนื้อหา

  if (!ready) return null

  return (
    <div className={layoutStyles.root}>
      <div className={layoutStyles.bgGrid} />

      {/* ── Top Bar ── */}
      <header className={topbarStyles.topBar}>
        <div className={topbarStyles.brand}>
          <div className={topbarStyles.logoMark} />
          <span className={topbarStyles.brandName}>SPC System</span>
          <span className={topbarStyles.pageBreadcrumb}>/ In-line</span>
        </div>
        <div className={topbarStyles.topRight}>
          {role === 'admin' && (
            <button
              className={`${topbarStyles.dbToggle} ${isReal ? topbarStyles.dbToggleReal : ''}`}
              onClick={handleToggleReal}
              title={isReal ? 'Real Data — click to switch to Fake' : 'Fake Data — click to switch to Real'}
            >
              <Database size={13} />
              <span>{isReal ? 'Real Data' : 'Fake Data'}</span>
            </button>
          )}
          {role === 'admin' && (
            <button className={topbarStyles.iconBtn} aria-label="Settings">
              <Settings size={15} />
            </button>
          )}
          <div className={topbarStyles.userBadge}>
            <div className={topbarStyles.avatar}>{initials}</div>
            <span className={topbarStyles.userName}>{user}</span>
            <span className={`${topbarStyles.rolePill} ${role === 'admin' ? topbarStyles.pillAdmin : topbarStyles.pillProd}`}>
              {role}
            </span>
          </div>
          <ThemeToggle />
          <button className={topbarStyles.logoutBtn} onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      <main className={layoutStyles.main}>

        {/* ── Filter section ── */}
        <section className={filterStyles.filterSection}>
          <div className={filterStyles.filterGrid}>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Model Name</label>
              <select
                className={filterStyles.filterSelect}
                value={filters.modelId ?? ''}
                onChange={e => {
                  const id = parseInt(e.target.value)
                  handleModelChange(id, models.find(m => m.FullModelID === id)?.FullModelName ?? '')
                }}
              >
                <option value="">— Select —</option>
                {models.map(m => (
                  <option key={m.FullModelID} value={m.FullModelID}>{m.FullModelName}</option>
                ))}
              </select>
            </div>

            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Process</label>
              <select
                className={filterStyles.filterSelect}
                value={filters.processName ?? ''}
                disabled={!filters.modelId}
                onChange={e => handleProcessChange(e.target.value)}
              >
                <option value="">— Select —</option>
                {processes.map(p => (
                  <option key={p.ProcessID} value={p.ProcessName}>{p.ProcessName}</option>
                ))}
              </select>
            </div>

            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Parameter</label>
              <select
                className={filterStyles.filterSelect}
                value={filters.parameter ?? ''}
                disabled={!filters.processName}
                onChange={e => handleParameterChange(e.target.value)}
              >
                <option value="">— Select —</option>
                {parameters.map(p => (
                  <option key={`${p.ProcessID}-${p.Parameter}`} value={p.Parameter}>
                    {p.Parameter}
                  </option>
                ))}
              </select>
            </div>

            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Machine</label>
              <select
                className={filterStyles.filterSelect}
                value={filters.machine ?? ''}
                disabled={!filters.parameter}
                onChange={e => handleMachineChange(e.target.value)}
              >
                <option value="">— Select —</option>
                {machines.map(m => (
                  <option key={m.ProcessID} value={m.Machine}>{m.Machine}</option>
                ))}
              </select>
            </div>

            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Start Date</label>
              <input
                type="date"
                className={filterStyles.filterInput}
                value={filters.startDate ?? ''}
                onChange={e => {
                  setFilters(p => ({ ...p, startDate: e.target.value }))
                  if (filters.specId && e.target.value && filters.endDate)
                    loadShifts(filters.specId, e.target.value, filters.endDate)
                }}
              />
            </div>

            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>End Date</label>
              <input
                type="date"
                className={filterStyles.filterInput}
                value={filters.endDate ?? ''}
                onChange={e => {
                  setFilters(p => ({ ...p, endDate: e.target.value }))
                  if (filters.specId && filters.startDate && e.target.value)
                    loadShifts(filters.specId, filters.startDate, e.target.value)
                }}
              />
            </div>

            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Shift</label>
              <select
                className={filterStyles.filterSelect}
                value={filters.shift ?? ''}
                onChange={e => setFilters(p => ({ ...p, shift: e.target.value }))}
              >
                <option value="">All Shifts</option>
                {shifts.map(s => <option key={s} value={s}>Shift {s}</option>)}
              </select>
            </div>
          </div>

          <div className={filterStyles.filterActions}>
            <button className={topbarStyles.btnSecondary} onClick={handleClear}>Clear</button>
            <button
              className={topbarStyles.btnPrimary}
              onClick={handleApply}
              disabled={loading || !filters.specId || !filters.startDate || !filters.endDate}
            >
              {loading
                ? <><RefreshCw size={13} className={topbarStyles.spinIcon} /> Loading…</>
                : 'Apply Filter'
              }
            </button>
          </div>

          {error && <p className={filterStyles.errorMsg}>{error}</p>}
        </section>

        {/* ── Spec + KPI ────────────────────────────────────────────────────
            skeleton เมื่อยังไม่มีข้อมูล / loading
            ข้อมูลจริงเมื่อ applied && spec
        ── */}
        {showSkeleton && !error
          ? <SkeletonSpecSection />
          : applied && spec && (
            <section className={specStyles.specSection}>
              <div className={specStyles.specCard}>
                <div className={specStyles.specCardHeader}>
                  <span className={specStyles.specCardTitle}>Drawing Space</span>
                  <span className={specStyles.specCardMeta}>{spec.Frequency}</span>
                </div>
                <div className={specStyles.specCardProcess}>
                  <span className={specStyles.specProcessName}>
                    {filters.processName} — {filters.parameter}
                  </span>
                  <span className={specStyles.specMachine}>{filters.machine}</span>
                </div>
                <div className={specStyles.specLimitsTable}>
                  {[
                    { l: 'UCL', lv: spec.UCL,    lc: 'var(--warning, #f59e0b)', r: 'MAX (USL)', rv: spec.MaxVal, rc: 'var(--error-text)' },
                    { l: 'CL',  lv: spec.CL,     lc: 'var(--accent)',            r: 'AVG (NOM)', rv: spec.AvgVal, rc: 'var(--accent)' },
                    { l: 'LCL', lv: spec.LCL,    lc: 'var(--warning, #f59e0b)', r: 'MIN (LSL)', rv: spec.MinVal, rc: 'var(--error-text)' },
                  ].map(row => (
                    <div key={row.l} className={specStyles.specLimitsRow}>
                      <div className={specStyles.specCell}>
                        <span className={specStyles.specCellLabel}>{row.l}</span>
                        <span className={specStyles.specCellValue} style={{ color: row.lc }}>
                          {row.lv.toFixed(3)}
                        </span>
                      </div>
                      <div className={specStyles.specDivider} />
                      <div className={specStyles.specCell}>
                        <span className={specStyles.specCellLabel}>{row.r}</span>
                        <span className={specStyles.specCellValue} style={{ color: row.rc }}>
                          {row.rv.toFixed(3)}
                        </span>
                      </div>
                    </div>
                  ))}
                  <div className={specStyles.specUnit}>{spec.Unit}</div>
                </div>
                <div className={specStyles.specSampling}>
                  <span className={specStyles.specSamplingLabel}>Sampling</span>
                  <span className={specStyles.specSamplingValue}>{spec.Frequency}</span>
                </div>
              </div>

              <div className={specStyles.specCardSide}>
                <div className={`${specStyles.specCard} ${specStyles.specCardKpi}`}>
                  <span className={specStyles.kpiLabel}>Cpk</span>
                  <span className={specStyles.kpiValue} style={{
                    color: cpk == null   ? 'var(--text-muted)'
                         : cpk >= 1.33  ? 'var(--success)'
                         : cpk >= 1.00  ? 'var(--warning, #f59e0b)'
                         : 'var(--error-text)',
                  }}>
                    {cpk != null ? cpk.toFixed(3) : '—'}
                  </span>
                  <span className={specStyles.kpiSub}>
                    {cpk == null ? '' : cpk >= 1.33 ? '✓ Capable' : cpk >= 1.00 ? '△ Marginal' : '✕ Not Capable'}
                  </span>
                </div>
                <div className={`${specStyles.specCard} ${specStyles.specCardKpi}`}>
                  <span className={specStyles.kpiLabel}>X̄̄ Average</span>
                  <span className={specStyles.kpiValue} style={{ color: 'var(--accent)' }}>
                    {avgValue != null ? avgValue.toFixed(4) : '—'}
                  </span>
                  <span className={specStyles.kpiSub}>{spec.Unit} · {chartData.length} subgroups</span>
                </div>
              </div>
            </section>
          )
        }

        {/* ── Charts ────────────────────────────────────────────────────────
            skeleton เมื่อยังไม่มีข้อมูล / loading
            ข้อมูลจริงเมื่อ applied && spec && data
        ── */}
        {showSkeleton && !error
          ? <SkeletonChartSection />
          : applied && spec && chartData.length > 0 && (
            <section className={chartStyles.chartSection}>
              {role === 'admin' && !isReal && (
                <p className={chartStyles.adminHint}>Click on any data point to edit X1–X5 values</p>
              )}

              {/* X-Bar chart */}
              <div className={chartStyles.chartCard}>
                <div className={chartStyles.chartHeader}>
                  <h3 className={chartStyles.chartTitle}>X-Bar Chart</h3>
                  <div className={chartStyles.chartLegend}>
                    <LegendDot color={colors.error}   label={`USL ${spec.MaxVal.toFixed(2)}`} />
                    <LegendDot color={colors.error}   label={`LSL ${spec.MinVal.toFixed(2)}`} />
                    <LegendDot color={colors.warning} label={`UCL ${spec.UCL.toFixed(2)}`} />
                    <LegendDot color={colors.warning} label={`LCL ${spec.LCL.toFixed(2)}`} />
                    <LegendDot color={colors.cl}      label={`CL ${spec.CL.toFixed(2)}`} solid />
                    <button
                      className={chartStyles.tableToggleBtn}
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
                  <div className={chartStyles.chartWrap}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData} margin={{ top: 16, right: 32, left: 8, bottom: 80 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={colors.grid} vertical={false} />
                        <XAxis dataKey="label" stroke={colors.axis}
                          tick={{ fontSize: 10, dy: 12, dx: 16 }}
                          tickLine={false} axisLine={{ stroke: colors.axis }}
                          angle={40} textAnchor="start" interval={tickInterval} height={80} />
                        <YAxis domain={xBarDomain} stroke={colors.axis} tick={{ fontSize: 11 }}
                          tickLine={false} axisLine={false}
                          tickFormatter={(v: number) => v.toFixed(2)} />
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
                              isAdmin={role === 'admin' && !isReal}
                              onClick={handleDotClick} />
                          )}
                          activeDot={false} isAnimationActive={chartData.length < 200} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* R-Chart */}
              <div className={chartStyles.chartCard}>
                <div className={chartStyles.chartHeader}>
                  <h3 className={chartStyles.chartTitle}>R-Chart</h3>
                  <div className={chartStyles.chartLegend}>
                    <LegendDot color={colors.warning} label={`R-UCL ${spec.R_UCL.toFixed(2)}`} />
                    <LegendDot color={colors.cl}      label={`R-CL ${spec.R_CL.toFixed(2)}`} solid />
                    <button
                      className={chartStyles.tableToggleBtn}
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
                  <div className={chartStyles.chartWrap}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData} margin={{ top: 16, right: 32, left: 8, bottom: 80 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={colors.grid} vertical={false} />
                        <XAxis dataKey="label" stroke={colors.axis}
                          tick={{ fontSize: 10, dy: 12, dx: 16 }}
                          tickLine={false} axisLine={{ stroke: colors.axis }}
                          angle={40} textAnchor="start" interval={tickInterval} height={80} />
                        <YAxis domain={rDomain} stroke={colors.axis} tick={{ fontSize: 11 }}
                          tickLine={false} axisLine={false}
                          tickFormatter={(v: number) => v.toFixed(3)} />
                        <Tooltip content={<RTooltip />} />
                        <ReferenceLine y={spec.R_UCL} stroke={colors.warning} strokeDasharray="4 3" strokeWidth={1.5} />
                        <ReferenceLine y={spec.R_CL}  stroke={colors.cl}                            strokeWidth={1.5} />
                        <ReferenceLine y={0}          stroke={colors.axis}    strokeDasharray="2 2" strokeWidth={1} />
                        <Line type="monotone" dataKey="r" stroke={colors.success} strokeWidth={2}
                          dot={(p: DotRendererProps) => (
                            <DotRenderer key={`r-${p.payload?.ID}`} {...p}
                              spec={spec} valueKey="r"
                              isAdmin={role === 'admin' && !isReal}
                              onClick={handleDotClick} />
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
          <div className={layoutStyles.emptyState}>
            <p>No data found for the selected filters.</p>
          </div>
        )}

      </main>

      {/* Edit modal — render ใน portal-like position (fixed backdrop) */}
      {editPoint && spec && (
        <EditModal
          point={editPoint}
          spec={spec}
          onClose={() => setEditPoint(null)}
          onSaved={handleEditSaved}
          onDelete={handleDeleteRow}
        />
      )}
    </div>
  )
}