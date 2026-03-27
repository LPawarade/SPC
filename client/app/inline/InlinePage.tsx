'use client'
// InlinePage.tsx — SPC System / Inline Dashboard
import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { Settings, Database, RefreshCw } from 'lucide-react'
import {
  LineChart, Line, Area, YAxis, XAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer,
} from 'recharts'
import ThemeToggle from '../components/ThemeToggle'
import { useTheme } from '../context/ThemeContext'
import {
  fetchTypes, fetchModels, fetchProcesses, fetchParameters, fetchMachines, fetchShifts, fetchSpec, fetchInlineData,
} from '../lib/api'
import type {
  TypeOption, ModelOption, ProcessOption, ParameterOption, MachineOption, InlineFilters, InlineSpec, RawDataPoint, ChartDataPoint, SPCStatus,
} from '../lib/spcTypes'

import EditModal from '@/app/components/EditModal'
import FilterSelect from '@/app/components/FilterSelect'
import DateInput from '@/app/components/DateInput'
import { SkeletonSpecSection, SkeletonChartSection } from '@/app/components/SkeletonDashboard'
import {
  clearCookie, getToken, toChartPoint, computeCpk,
  getXBarStatus, getRStatus, useChartColors,
  paramsToFilters, parseIsReal, isPrivileged,   // ← เพิ่มตรงนี้
} from '@/app/lib/helpers'
import layoutStyles from './styles/layout.module.css'
import topbarStyles from './styles/topbar.module.css'
import filterStyles from './styles/filter.module.css'
import specStyles from './styles/spec.module.css'
import chartStyles from './styles/chart.module.css'
import SPCDataTable from '@/app/components/SPCDataTable'
import ExportButton from '@/app/components/ExportButton'
import SettingPage from '@/app/components/Setting'
import config from '@/config'

function formatThaiDateTime(raw: string | undefined): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (isNaN(d.getTime())) return String(raw)
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d)
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '00'
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`
}

interface DotRendererProps {
  cx?: number; cy?: number; payload?: ChartDataPoint
  spec?: InlineSpec; valueKey?: 'avg' | 'r'
  isAdmin?: boolean; onClick?: (point: ChartDataPoint) => void
}
function DotRenderer({ cx, cy, payload, spec, valueKey, isAdmin, onClick }: DotRendererProps) {
  if (!cx || !cy || !payload || !spec) return null
  const status: SPCStatus = valueKey === 'avg' ? getXBarStatus(payload.Avg, spec) : getRStatus(payload.r, spec)
  const cfg = {
    ooc: { fill: '#dc2626', r: 6, pulse: true },
    warn: { fill: '#d97706', r: 4.5, pulse: false },
    ok: { fill: '#059669', r: 4, pulse: false },
  }[status]
  return (
    <g tabIndex={-1} style={{ outline: 'none', cursor: isAdmin ? 'pointer' : undefined }}
      onClick={() => { if (isAdmin) onClick?.(payload) }}>
      {cfg.pulse && <circle cx={cx} cy={cy} r={cfg.r + 5} fill="none" stroke={cfg.fill} strokeWidth={1} strokeOpacity={0.35} />}
      <circle cx={cx} cy={cy} r={cfg.r + 3} fill={cfg.fill} fillOpacity={status === 'ooc' ? 0.18 : 0.10} />
      <circle cx={cx} cy={cy} r={cfg.r} fill={cfg.fill} stroke="#fff" strokeWidth={1.5} />
    </g>
  )
}

interface TooltipEntry { payload: ChartDataPoint }
interface TooltipProps { active?: boolean; payload?: TooltipEntry[]; spec?: InlineSpec }

function XBarTooltip({ active, payload, spec }: TooltipProps) {
  if (!active || !payload?.length || !spec) return null
  const d = payload[0].payload
  const status = getXBarStatus(d.Avg, spec)
  const isOOC = status === 'ooc', isWarn = status === 'warn'
  const warningMsg =
    d.Avg > spec.MaxVal ? `▲ Exceeds USL ${spec.MaxVal.toFixed(2)}`
      : d.Avg < spec.MinVal ? `▼ Below LSL ${spec.MinVal.toFixed(2)}`
        : d.Avg > spec.UCL ? `▲ Above UCL ${spec.UCL.toFixed(2)}`
          : d.Avg < spec.LCL ? `▼ Below LCL ${spec.LCL.toFixed(2)}` : null
  return (
    <div style={{ background: 'var(--surface-0)', border: `1px solid ${isOOC ? '#fca5a5' : 'var(--border-default)'}`, borderRadius: 8, padding: '10px 14px', fontSize: 12, boxShadow: '0 8px 24px rgba(0,0,0,.14), 0 2px 6px rgba(0,0,0,.07)', fontFamily: 'var(--font-mono)', minWidth: 200 }}>
      {(isOOC || isWarn) && <div style={{ background: isOOC ? '#dc2626' : '#d97706', color: '#fff', fontSize: 9, fontWeight: 800, letterSpacing: '.12em', padding: '2px 7px', borderRadius: 4, display: 'inline-block', marginBottom: 7, textTransform: 'uppercase' as const }}>{isOOC ? 'OOC' : 'WARN'}</div>}
      <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--text-700)', marginBottom: 2 }}>{formatThaiDateTime(d.label)}</div>
      <div style={{ fontSize: 10, color: 'var(--text-400)', marginBottom: 8 }}>Shift {d.Shift}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 8 }}>
        {([1, 2, 3, 4, 5] as const).map(i => {
          const xVal = d[`X${i}` as keyof ChartDataPoint] as number
          const outSpec = spec && (xVal > spec.MaxVal || xVal < spec.MinVal)
          return <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span style={{ fontSize: 10, color: 'var(--text-400)', fontWeight: 600 }}>X{i}</span><span style={{ fontSize: 11, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: outSpec ? '#dc2626' : 'var(--text-600)' }}>{xVal.toFixed(2)}</span></div>
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: '1px solid var(--border-default)', paddingTop: 6, marginBottom: warningMsg ? 6 : 0 }}>
        <span style={{ fontSize: 11, color: 'var(--text-500)', fontWeight: 600 }}>X̄ Avg</span>
        <span style={{
          fontSize: 22,
          fontWeight: 800,
          fontVariantNumeric: 'tabular-nums',
          color: isOOC ? '#dc2626' : isWarn ? '#d97706' : '#059669', // ← เปลี่ยนจาก accent-600 เป็น #059669
          letterSpacing: '-.01em',
        }}>
          {d.Avg.toFixed(2)}
        </span>
      </div>
      {warningMsg && <div style={{ fontSize: 10, color: isOOC ? '#dc2626' : '#d97706', fontWeight: 700 }}>{warningMsg}</div>}
    </div>
  )
}

function RTooltip({ active, payload, spec }: TooltipProps) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  const status = spec ? getRStatus(d.r, spec) : 'ok'
  const isOOC = status === 'ooc', isWarn = status === 'warn'
  const valueColor = isOOC ? '#dc2626' : isWarn ? '#d97706' : '#059669'
  return (
    <div style={{ background: 'var(--surface-0)', border: `1px solid ${isOOC ? '#fca5a5' : 'var(--border-default)'}`, borderRadius: 8, padding: '12px 16px', fontSize: 12, boxShadow: '0 8px 24px rgba(0,0,0,.12)', fontFamily: 'var(--font-mono)', minWidth: 160 }}>
      {(isOOC || isWarn) && <div style={{ background: isOOC ? '#dc2626' : '#d97706', color: '#fff', fontSize: 9, fontWeight: 800, letterSpacing: '.12em', padding: '2px 7px', borderRadius: 4, display: 'inline-block', marginBottom: 7, textTransform: 'uppercase' as const }}>{isOOC ? 'OOC' : 'WARN'}</div>}
      <div style={{ fontWeight: 700, fontSize: 11, color: 'var(--text-700)', marginBottom: 8 }}>{formatThaiDateTime(d.label)}</div>
      <div style={{ fontSize: 10, color: 'var(--text-400)', marginBottom: 8 }}>Shift {d.Shift}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 8 }}>
        {([1, 2, 3, 4, 5] as const).map(i => {
          const xVal = d[`X${i}` as keyof ChartDataPoint] as number
          return <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span style={{ fontSize: 10, color: 'var(--text-400)', fontWeight: 600 }}>X{i}</span><span style={{ fontSize: 11, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--text-600)' }}>{xVal.toFixed(2)}</span></div>
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border-default)', paddingTop: 6 }}>
        <span style={{ fontSize: 11, color: 'var(--text-400)' }}>R Range</span>
        <span style={{ color: valueColor, fontWeight: 800, fontVariantNumeric: 'tabular-nums', fontSize: 14 }}>{d.r.toFixed(2)}</span>
      </div>
      <div style={{ color: 'var(--text-300)', fontSize: 10, marginTop: 6 }}>max − min of X1–X5</div>
    </div>
  )
}

interface LegendGroupProps { items: { color: string; label: string; dashed?: boolean; solid?: boolean }[] }
function LegendGroup({ items }: LegendGroupProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
      {items.map((item, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <span style={{ display: 'inline-block', width: 24, height: 0, borderTop: item.solid ? `2.5px solid ${item.color}` : `2px dashed ${item.color}`, flexShrink: 0, opacity: 0.9 }} />
          <span style={{ fontSize: 10, color: 'var(--text-500)', fontFamily: 'var(--font-mono)', letterSpacing: '.04em', whiteSpace: 'nowrap', fontWeight: 600 }}>{item.label}</span>
        </div>
      ))}
    </div>
  )
}

export default function InlinePage() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { theme } = useTheme()
  const colors = useChartColors(theme)

  const [role, setRole] = useState('')
  const [user, setUser] = useState('')
  const [rights, setRights] = useState('')
  const [ready, setReady] = useState(false)
  const [showSettings, setShowSettings] = useState(false)


  const [types, setTypes] = useState<TypeOption[]>([])
  const [models, setModels] = useState<ModelOption[]>([])
  const [processes, setProcesses] = useState<ProcessOption[]>([])
  const [parameters, setParameters] = useState<ParameterOption[]>([])
  const [machines, setMachines] = useState<MachineOption[]>([])
  const [shifts, setShifts] = useState<string[]>([])

  const [filters, setFilters] = useState<InlineFilters>(() => paramsToFilters(searchParams))
  const [isReal, setIsReal] = useState<boolean>(() => parseIsReal(searchParams))

  const [spec, setSpec] = useState<InlineSpec | null>(null)
  const [rawData, setRawData] = useState<RawDataPoint[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [applied, setApplied] = useState(false)
  const [editPoint, setEditPoint] = useState<ChartDataPoint | null>(null)
  const [showXBarTable, setShowXBarTable] = useState(false)
  const [showRTable, setShowRTable] = useState(false)
  const [refetching, setRefetching] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const didAutoApply = useRef(false)
  const didRehydrate = useRef(false)
  const applyFiltersRef = useRef<((f: InlineFilters) => Promise<void>) | null>(null)
  // Track whether the URL sync should be skipped (avoids loop on initial load)
  const skipUrlSync = useRef(true)

  const typeOptions = useMemo(() => types.map(t => ({ value: String(t.TypeID), label: t.Type })), [types])
  const modelOptions = useMemo(() => models.map(m => ({ value: String(m.FullModelID), label: m.FullModelName })), [models])
  const processOptions = useMemo(() => processes.map(p => ({ value: p.ProcessName, label: p.ProcessName })), [processes])
  const paramOptions = useMemo(() => parameters.map(p => ({ value: p.Parameter, label: p.Parameter })), [parameters])
  const machineOptions = useMemo(() => machines.map(m => ({ value: m.Machine, label: m.Machine })), [machines])
  const shiftOptions = useMemo(() => [{ value: '', label: 'All Shifts' }, ...shifts.map(s => ({ value: s, label: s }))], [shifts])

  // ── Auth guard ────────────────────────────────────────────────────────────
  useEffect(() => {
    const storedRole = sessionStorage.getItem('spc_role') ?? ''
    const storedUser = sessionStorage.getItem('spc_user') ?? ''
    const storedRights = sessionStorage.getItem('spc_rights') ?? ''
    if (!storedRole) { router.replace('/login'); return }
    setRole(storedRole); setUser(storedUser); setRights(storedRights); setReady(true)
    // Allow URL sync after first render so the initial read doesn't
    // immediately overwrite itself.
    setTimeout(() => { skipUrlSync.current = false }, 0)
  }, [router])

  // ── URL ↔ State sync (standard pattern: filters → URL) ───────────────────
  // This is what makes the page survive a refresh / back-forward navigation.
  useEffect(() => {
    if (!ready || skipUrlSync.current) return

    const params = new URLSearchParams()
    const add = (key: string, val: string | number | undefined) => {
      if (val !== undefined && val !== null && val !== '') params.set(key, String(val))
    }

    add('typeId', filters.typeId)
    add('modelId', filters.modelId)
    add('processName', filters.processName)
    add('parameter', filters.parameter)
    add('machine', filters.machine)
    add('specId', filters.specId)
    add('startDate', filters.startDate)
    add('endDate', filters.endDate)
    add('shift', filters.shift)
    if (isReal) params.set('isReal', 'true')

    const newUrl = params.toString() ? `${pathname}?${params.toString()}` : pathname

    // ✅ เช็คก่อนว่า URL เปลี่ยนจริงไหม ถ้าเหมือนเดิมไม่ต้อง replace
    const currentUrl = `${pathname}${window.location.search}`
    if (newUrl !== currentUrl) {
      window.history.replaceState(null, '', newUrl)
    }
  }, [filters, isReal, ready]) // eslint-disable-line react-hooks/exhaustive-deps
  // ── Load type list once ready ─────────────────────────────────────────────
  useEffect(() => {
    if (!ready) return
    fetchTypes().then(setTypes).catch(console.error)
  }, [ready])

  // ── Core data fetch ───────────────────────────────────────────────────────
  const applyFilters = useCallback(async (f: InlineFilters) => {
    const { specId, startDate, endDate } = f
    if (!specId || !startDate || !endDate) {
      setError('Please fill in all required filters (Type → Machine + Date range)')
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
    } finally { setLoading(false) }
  }, [isReal])

  useEffect(() => { applyFiltersRef.current = applyFilters }, [applyFilters])
  const handleApply = useCallback(() => applyFilters(filters), [applyFilters, filters])

  // ── Silent refetch (after edit/delete/insert) ─────────────────────────────
  const refetchData = useCallback(async () => {
    const { specId, startDate, endDate } = filters
    if (!specId || !startDate || !endDate) return
    try {
      setRefetching(true)
      const dataResult = await fetchInlineData({
        specId, startDate, endDate,
        shift: filters.shift || undefined,
        useReal: isReal,
      })
      setRawData(dataResult.data)
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      console.error('refetchData failed:', e)
    } finally {
      setRefetching(false)
    }
  }, [filters, isReal])

  // ── Rehydrate dropdowns + auto-apply on page load (or refresh) ───────────
  // Runs once when types are loaded. Walks down the cascade using whatever
  // filter values were read from the URL on mount.
  useEffect(() => {
    if (!ready || !filters.typeId || types.length === 0) return
    if (didRehydrate.current) return
    didRehydrate.current = true

    async function rehydrate() {
      try {
        const mdls = await fetchModels(filters.typeId).catch(() => [] as ModelOption[])
        setModels(mdls)
        if (!filters.modelId) return

        const procs = await fetchProcesses(filters.modelId).catch(() => [] as ProcessOption[])
        setProcesses(procs)
        if (!filters.processName) return

        const params = await fetchParameters(filters.modelId, filters.processName).catch(() => [] as ParameterOption[])
        setParameters(params)
        if (!filters.parameter) return

        const machs = await fetchMachines(filters.modelId, filters.processName, filters.parameter).catch(() => [] as MachineOption[])
        setMachines(machs)

        if (filters.specId && filters.startDate && filters.endDate) {
          const sh = await fetchShifts(filters.specId, filters.startDate, filters.endDate).catch(() => [] as string[])
          setShifts(sh)
        }

        // Auto-apply the data fetch — this is what re-populates charts on refresh
        if (!didAutoApply.current && filters.specId && filters.startDate && filters.endDate) {
          didAutoApply.current = true
          applyFiltersRef.current?.(filters)
        }
      } catch (e) {
        console.error('rehydrate failed:', e)
      }
    }

    rehydrate()
  }, [ready, types]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Dropdown cascade handlers ─────────────────────────────────────────────
  const handleTypeChange = useCallback(async (val: string) => {
    const typeId = parseInt(val)
    const typeName = types.find(t => t.TypeID === typeId)?.Type ?? ''
    setFilters({ typeId, typeName })
    setModels([]); setProcesses([]); setParameters([]); setMachines([]); setShifts([])
    if (!typeId) return
    const data = await fetchModels(typeId).catch(() => [] as ModelOption[])
    setModels(data)
  }, [types])

  const handleModelChange = useCallback(async (val: string) => {
    const modelId = parseInt(val)
    const modelName = models.find(m => m.FullModelID === modelId)?.FullModelName ?? ''
    setFilters(p => ({ typeId: p.typeId, typeName: p.typeName, modelId, modelName }))
    setProcesses([]); setParameters([]); setMachines([]); setShifts([])
    if (!modelId) return
    const data = await fetchProcesses(modelId).catch(() => [] as ProcessOption[])
    setProcesses(data)
  }, [models])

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
    didRehydrate.current = false  // ← เพิ่มบรรทัดนี้
    didAutoApply.current = false
    setFilters({})
    setSpec(null); setRawData([])
    setModels([]); setProcesses([]); setParameters([]); setMachines([]); setShifts([])
    setApplied(false); setError(null); setIsReal(false)
    didAutoApply.current = false
  }, [])

  const handleToggleReal = useCallback(() => setIsReal(p => !p), [])

  // Re-fetch when isReal toggles (only if already applied)
  const isRealRef = useRef(isReal)
  useEffect(() => {
    if (isRealRef.current === isReal) return
    isRealRef.current = isReal
    if (applied) applyFiltersRef.current?.(filters)
  }, [isReal]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogout = useCallback(async () => {
    try {
      await fetch(`${config.apiServer}/api/auth/logout`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      })
    } catch { /* continue */ } finally {
      clearCookie('spc_token'); sessionStorage.clear(); router.replace('/login')
    }
  }, [router])

  const handleEditSaved = useCallback(() => { setEditPoint(null); refetchData() }, [refetchData])
  const handleDeleteRow = useCallback(() => { setEditPoint(null); refetchData() }, [refetchData])
  const handleInsertedRow = useCallback(() => refetchData(), [refetchData])
  const handleDotClick = useCallback((point: ChartDataPoint) => {
    if (!isPrivileged(role) || isReal) return
    setEditPoint(point)
  }, [role, isReal])

  const handleSettingsBack = useCallback(async () => {
    setShowSettings(false)
    // refetch spec ใหม่ถ้ามี specId อยู่
    if (filters.specId) {
      try {
        const specData = await fetchSpec(filters.specId)
        setSpec(specData)
      } catch (e) {
        console.error('refetch spec failed:', e)
      }
    }
    // refetch chart data ใหม่ด้วย
    if (applied) {
      refetchData()
    }
  }, [filters.specId, applied, refetchData])

  const chartData = useMemo(() => rawData.map(toChartPoint), [rawData])
  const cpk = useMemo(() => spec ? computeCpk(chartData, spec) : null, [chartData, spec])
  const avgValue = useMemo(() => chartData.length > 0 ? chartData.reduce((s, d) => s + d.Avg, 0) / chartData.length : null, [chartData])

  const xBarTicks = useMemo(() => {
    if (!spec) return undefined
    return [spec.MinVal, spec.LCL, spec.CL, spec.UCL, spec.MaxVal].sort((a, b) => a - b)
  }, [spec])

  const rTicks = useMemo(() => {
    if (!spec) return undefined
    return [0, spec.R_CL, spec.R_UCL].sort((a, b) => a - b)
  }, [spec])

  const xBarDomain = useMemo((): [number, number] => {
    if (!spec || chartData.length === 0) return [0, 1]
    const allY = chartData.map(d => d.Avg)
    const minY = Math.min(spec.MinVal, spec.LCL, ...allY)
    const maxY = Math.max(spec.MaxVal, spec.UCL, ...allY)
    const range = maxY - minY || 1
    const pad = range * 0.15  // เพิ่มจาก 0.10 → 0.15 เพื่อให้ tick บนสุดไม่ชิดขอบ
    return [
      Math.floor((minY - pad) * 100) / 100,
      Math.ceil((maxY + pad) * 100) / 100,
    ]
  }, [spec, chartData])

  const rDomain = useMemo((): [number, number] => {
    if (!spec || chartData.length === 0) return [0, 1]
    const maxR = Math.max(spec.R_UCL, ...chartData.map(d => d.r))
    const pad = maxR * 0.10
    return [
      0,
      Math.ceil((maxR + pad) * 100) / 100,
    ]
  }, [spec, chartData])

  const tickInterval = chartData.length > 20 ? Math.ceil(chartData.length / 20) - 1 : 0
  const initials = user ? user.slice(0, 2).toUpperCase() : '??'
  const showSkeleton = !applied || loading || refetching

  if (!ready) return null

  return (
    <div className={layoutStyles.root}>
      <div className={layoutStyles.bgGrid} />

      <header className={topbarStyles.topBar}>
        <div className={topbarStyles.brand}>
          <span className={topbarStyles.brandName}>SPC System</span>
          <span className={topbarStyles.pageBreadcrumb}>/ In-line</span>
        </div>
        <div className={topbarStyles.topRight}>
          <ThemeToggle />
          {isPrivileged(role) && (
            <button className={`${topbarStyles.dbToggle} ${isReal ? topbarStyles.dbToggleReal : ''}`} onClick={handleToggleReal}>
              <Database size={13} />
            </button>
          )}
          {/*{ role === 'admin' && <button className={topbarStyles.iconBtn} aria-label="Settings"><Settings size={15} /></button>} */}
          {isPrivileged(role) && (
            <button
              type="button"
              className={topbarStyles.iconBtn}
              aria-label="Settings"
              onClick={() => setShowSettings(true)}
            >
              <Settings size={15} />
            </button>
          )}
          <div className={topbarStyles.userBadge}>
            <div className={topbarStyles.avatar}>{initials}</div>
            <span className={topbarStyles.userName}>{user}</span>
            <span className={`${topbarStyles.rolePill} ${role === 'admin' ? topbarStyles.pillAdmin : topbarStyles.pillProd}`}>
              {rights || role}
            </span>
          </div>
          <button className={topbarStyles.logoutBtn} onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      <main className={layoutStyles.main}>

        <section className={filterStyles.filterSection}>
          <div className={filterStyles.filterGrid}>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Product Type</label>
              <FilterSelect value={String(filters.typeId ?? '')} options={typeOptions} onChange={handleTypeChange} />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Model Name</label>
              <FilterSelect value={String(filters.modelId ?? '')} options={modelOptions} placeholder="— Select —" disabled={!filters.typeId} onChange={handleModelChange} />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Process</label>
              <FilterSelect value={filters.processName ?? ''} options={processOptions} placeholder="— Select —" disabled={!filters.modelId} onChange={handleProcessChange} />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Parameter</label>
              <FilterSelect value={filters.parameter ?? ''} options={paramOptions} placeholder="— Select —" disabled={!filters.processName} onChange={handleParameterChange} />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Machine</label>
              <FilterSelect value={filters.machine ?? ''} options={machineOptions} placeholder="— Select —" disabled={!filters.parameter} onChange={handleMachineChange} />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Start Date</label>
              <DateInput value={filters.startDate ?? ''} onChange={val => {
                setFilters(p => ({ ...p, startDate: val }))
                if (filters.specId && val && filters.endDate) loadShifts(filters.specId, val, filters.endDate)
              }} />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>End Date</label>
              <DateInput value={filters.endDate ?? ''} onChange={val => {
                setFilters(p => ({ ...p, endDate: val }))
                if (filters.specId && filters.startDate && val) loadShifts(filters.specId, filters.startDate, val)
              }} />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Shift</label>
              <FilterSelect value={filters.shift ?? ''} options={shiftOptions} onChange={val => setFilters(p => ({ ...p, shift: val }))} />
            </div>
          </div>
          <div className={filterStyles.filterActions}>
            <button className={topbarStyles.btnSecondary} onClick={handleClear}>Clear</button>
            <button className={topbarStyles.btnPrimary} onClick={handleApply} disabled={loading || !filters.specId || !filters.startDate || !filters.endDate}>
              {loading ? <><RefreshCw size={13} className={topbarStyles.spinIcon} /> Loading…</> : 'Apply Filter'}
            </button>
          </div>
          {error && <p className={filterStyles.errorMsg}>{error}</p>}
        </section>

        {/* ── Spec + KPI ── */}
        {showSkeleton && !error ? <SkeletonSpecSection /> : applied && spec && (
          <section className={specStyles.specSection}>
            <div className={specStyles.specCard}>
              <div className={specStyles.specCardHeader}>
                <span className={specStyles.specCardTitle}>Drawing Spec</span>
              </div>
              <div className={specStyles.specCardProcess}>
                <span className={specStyles.specProcessName}>{filters.processName} — {filters.parameter}</span>
                <span className={specStyles.specMachine}>{filters.machine}</span>
              </div>
              <div className={specStyles.specLimitsTable}>
                {[
                  { label: 'UCL', value: spec.UCL, color: '#b45309' },
                  { label: 'CL', value: spec.CL, color: 'var(--accent-700)' },
                  { label: 'LCL', value: spec.LCL, color: '#b45309' },
                  { label: 'MAX', value: spec.MaxVal, color: '#be123c' },
                  { label: 'AVG', value: spec.AvgVal, color: 'var(--accent-700)' },
                  { label: 'MIN', value: spec.MinVal, color: '#be123c' },
                ].map(cell => (
                  <div key={cell.label} className={specStyles.specCell}>
                    <span className={specStyles.specCellLabel}>{cell.label}</span>
                    <span className={specStyles.specCellValue} style={{ color: cell.color }}>{cell.value.toFixed(2)}</span>
                  </div>
                ))}
              </div>

              <div className={specStyles.specCardFooter}>
                <div className={specStyles.specSampling}>
                  <span className={specStyles.specSamplingLabel}>Sampling:</span>
                  <span className={specStyles.specSamplingValue}>{spec.Frequency}</span>
                </div>
                <div className={specStyles.specUnitBadge}>
                  <span className={specStyles.specUnitLabel}>Unit:</span>
                  <span className={specStyles.specUnitValue}>μm</span>
                </div>
              </div>
            </div>

            <div className={specStyles.specCardSide}>
              <div className={[
                specStyles.specCard, specStyles.specCardKpi,
                cpk == null ? specStyles.kpiDefault : cpk >= 1.33 ? specStyles.kpiCapable : cpk >= 1.00 ? specStyles.kpiMarginal : specStyles.kpiNotCap,
              ].join(' ')}
                style={{ '--kpi-bg': cpk == null ? 'transparent' : cpk >= 1.33 ? 'rgba(5,150,105,.06)' : cpk >= 1.00 ? 'rgba(217,119,6,.06)' : 'rgba(220,38,38,.06)' } as React.CSSProperties}
              >
                <span className={specStyles.kpiLabel}>Cpk Index</span>
                <span className={specStyles.kpiValue} style={{ color: cpk == null ? 'var(--text-400)' : cpk >= 1.33 ? '#059669' : cpk >= 1.00 ? '#d97706' : '#dc2626' }}>
                  {cpk != null ? cpk.toFixed(2) : '—'}
                </span>
                <span className={specStyles.kpiSub} style={{ color: cpk == null ? 'var(--text-300)' : cpk >= 1.33 ? '#059669' : cpk >= 1.00 ? '#d97706' : '#dc2626' }}>
                  {cpk == null ? 'No data' : cpk >= 1.33 ? '✓ Capable' : cpk >= 1.00 ? '△ Marginal' : '✕ Not Capable'}
                </span>
              </div>
              <div className={`${specStyles.specCard} ${specStyles.specCardKpi} ${specStyles.kpiDefault}`}
                style={{ '--kpi-bg': 'rgba(26,86,219,.05)' } as React.CSSProperties}
              >
                <span className={specStyles.kpiLabel}>X̄ Average</span>
                <span className={specStyles.kpiValue} style={{ color: 'var(--accent-700)' }}>
                  {avgValue != null ? avgValue.toFixed(2) : '—'}
                </span>
                <span className={specStyles.kpiSub} style={{ color: 'var(--text-400)' }}>
                  {spec.Unit} · {chartData.length} pts
                </span>
              </div>
            </div>
          </section>
        )}

        {/* ── Charts ── */}
        {showSkeleton && !error ? <SkeletonChartSection /> : applied && spec && chartData.length > 0 && (
          <section className={chartStyles.chartSection}>
            <div className={chartStyles.chartSectionToolbar}>
              <div className={chartStyles.chartSectionMeta}>
                <span className={chartStyles.chartSectionTitle}>Control Charts</span>
                <span className={chartStyles.chartSectionSub}>{chartData.length} subgroups · {filters.processName} — {filters.parameter}</span>
              </div>
              <ExportButton data={chartData} spec={spec} filters={filters} isReal={isReal} />
            </div>

            <div className={chartStyles.chartCard}>
              <div className={chartStyles.chartHeader}>
                <h3 className={chartStyles.chartTitle}>X-Bar Chart</h3>
                <div className={chartStyles.chartLegend}>
                  <LegendGroup items={[
                    { color: colors.error, label: `USL ${spec.MaxVal.toFixed(2)} / LSL ${spec.MinVal.toFixed(2)}`, dashed: true },
                    { color: colors.warning, label: `UCL ${spec.UCL.toFixed(2)} / LCL ${spec.LCL.toFixed(2)}`, dashed: true },
                    { color: colors.cl, label: `CL ${spec.CL.toFixed(2)}`, solid: true },
                  ]} />
                  <button className={chartStyles.tableToggleBtn} onClick={() => setShowXBarTable(p => !p)} aria-pressed={showXBarTable}>
                    {showXBarTable ? 'Chart' : 'Table'}
                  </button>
                </div>
              </div>
              {showXBarTable ? (
                <SPCDataTable data={chartData} spec={spec} specId={filters.specId!} mode="xbar"
                  isAdmin={isPrivileged(role) && !isReal}
                  onEdit={isPrivileged(role) && !isReal ? handleDotClick : undefined}
                  onDeleted={handleDeleteRow} onInserted={handleInsertedRow} />
              ) : (
                <div className={chartStyles.chartWrap}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 16, right: 56, left: 0, bottom: 80 }}>
                      <defs>
                        <linearGradient id="xbarGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={colors.accent} stopOpacity={0.15} />
                          <stop offset="100%" stopColor={colors.accent} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={colors.grid} vertical={false} strokeDasharray="0" />
                      <XAxis dataKey="label" stroke={colors.axis} tick={{ fontSize: 10, dy: 10, dx: 14, fill: colors.axis }} tickLine={false} axisLine={{ stroke: colors.axis, strokeOpacity: 0.4 }} angle={40} textAnchor="start" interval={tickInterval} height={80} tickFormatter={(val: string) => formatThaiDateTime(val)} />
                      <YAxis
                        domain={xBarDomain}
                        ticks={xBarTicks}
                        interval={0}          // ← บังคับแสดงทุก tick ไม่ให้ Recharts ตัดเอง
                        tick={{ fontSize: 10, fill: colors.axis }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v: number) => v.toFixed(2)}
                        width={52}
                      />
                      <Tooltip content={<XBarTooltip spec={spec} />} cursor={{ stroke: colors.axis, strokeWidth: 1, strokeDasharray: '4 2', opacity: 0.5 }} />
                      <ReferenceLine y={spec.MaxVal} stroke={colors.error} strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85} />
                      <ReferenceLine y={spec.MinVal} stroke={colors.error} strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85} />
                      <ReferenceLine y={spec.UCL} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85} />
                      <ReferenceLine y={spec.LCL} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85} />
                      <ReferenceLine y={spec.CL} stroke={colors.cl} strokeWidth={1.5} strokeOpacity={0.55} />
                      <Area type="monotone" dataKey="Avg" stroke="none" fill="url(#xbarGrad)" dot={false} activeDot={false} legendType="none" isAnimationActive={chartData.length < 200} />
                      <Line type="monotone" dataKey="Avg" stroke={colors.accent} strokeWidth={2.5} strokeOpacity={0.95}
                        dot={(p: DotRendererProps) => (
                          <DotRenderer
                            key={`xb-${p.payload?.ID}-${p.payload?.Avg}`}
                            {...p} spec={spec} valueKey="avg"
                            isAdmin={isPrivileged(role) && !isReal}
                            onClick={handleDotClick}
                          />
                        )}
                        activeDot={false} isAnimationActive={chartData.length < 200} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className={chartStyles.chartCard}>
              <div className={chartStyles.chartHeader}>
                <h3 className={chartStyles.chartTitle}>R-Chart</h3>
                <div className={chartStyles.chartLegend}>
                  <LegendGroup items={[
                    { color: colors.warning, label: `R-UCL ${spec.R_UCL.toFixed(2)}`, dashed: true },
                    { color: colors.rCl, label: `R-CL ${spec.R_CL.toFixed(2)}`, solid: true },
                  ]} />
                  <button className={chartStyles.tableToggleBtn} onClick={() => setShowRTable(p => !p)} aria-pressed={showRTable}>
                    {showRTable ? 'Chart' : 'Table'}
                  </button>
                </div>
              </div>
              {showRTable ? (
                <SPCDataTable data={chartData} spec={spec} specId={filters.specId!} mode="r"
                  isAdmin={isPrivileged(role) && !isReal}
                  onEdit={isPrivileged(role) && !isReal ? handleDotClick : undefined}
                  onDeleted={handleDeleteRow} onInserted={handleInsertedRow} />
              ) : (
                <div className={chartStyles.chartWrap}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 16, right: 56, left: 0, bottom: 80 }}>
                      <defs>
                        <linearGradient id="rGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={colors.success} stopOpacity={0.12} />
                          <stop offset="100%" stopColor={colors.success} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={colors.grid} vertical={false} strokeDasharray="0" />
                      <XAxis dataKey="label" stroke={colors.axis} tick={{ fontSize: 10, dy: 10, dx: 14, fill: colors.axis }} tickLine={false} axisLine={{ stroke: colors.axis, strokeOpacity: 0.4 }} angle={40} textAnchor="start" interval={tickInterval} height={80} tickFormatter={(val: string) => formatThaiDateTime(val)} />
                      <YAxis
                        domain={rDomain}
                        ticks={rTicks}
                        tick={{ fontSize: 11, fill: colors.axis }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v: number) => v.toFixed(2)}
                        width={62}
                      />
                      <Tooltip content={<RTooltip spec={spec} />} cursor={{ stroke: colors.axis, strokeWidth: 1, strokeDasharray: '4 2', opacity: 0.5 }} />
                      <ReferenceLine y={spec.R_UCL} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.5} strokeOpacity={0.85} />
                      <ReferenceLine y={spec.R_CL} stroke={colors.rCl} strokeWidth={1.5} strokeOpacity={0.55} />
                      <ReferenceLine y={0} stroke={colors.axis} strokeDasharray="2 2" strokeWidth={1} strokeOpacity={0.3} />
                      <Area type="monotone" dataKey="r" stroke="none" fill="url(#rGrad)" dot={false} activeDot={false} legendType="none" isAnimationActive={chartData.length < 200} />
                      <Line type="monotone" dataKey="r" stroke={colors.success} strokeWidth={2.5} strokeOpacity={0.95}
                        dot={(p: DotRendererProps) => (
                          <DotRenderer
                            key={`r-${p.payload?.ID}-${p.payload?.r}`}
                            {...p} spec={spec} valueKey="r"
                            isAdmin={isPrivileged(role) && !isReal}
                            onClick={handleDotClick}
                          />
                        )}
                        activeDot={false} isAnimationActive={chartData.length < 200} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </section>
        )}

        {applied && spec && chartData.length === 0 && !loading && (
          <div className={layoutStyles.emptyState}><p>No data found for the selected filters.</p></div>
        )}
      </main>

      {editPoint && spec && (
        <EditModal point={editPoint} spec={spec} onClose={() => setEditPoint(null)} onSaved={handleEditSaved} onDelete={handleDeleteRow} />
      )}
      {/* Settings overlay */}
      {showSettings && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'var(--surface-0)', overflowY: 'auto' }}>
          <SettingPage onBack={handleSettingsBack} />
        </div>
      )}
    </div>
  )
}
