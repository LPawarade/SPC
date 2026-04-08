'use client'

// OvenPage.tsx — SPC System / Offline / Oven
// เพิ่ม: URL sync (รีเฟรชแล้วไม่หาย) + handleSettingsBack (spec update ทันที)

import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Database, RefreshCw, Settings, Plus } from 'lucide-react'
import {
  LineChart, Line, YAxis, XAxis, CartesianGrid,
  Tooltip, ReferenceLine, ResponsiveContainer, Area,
} from 'recharts'
import ThemeToggle from '@/app/components/ThemeToggle'
import { useTheme } from '@/app/context/ThemeContext'
import FilterSelect from '@/app/components/FilterSelect'
import DateInput from '@/app/components/DateInput'
import TimeInput from '@/app/components/TimeInput'
import { SkeletonSpecSection, SkeletonChartSection } from '@/app/components/SkeletonDashboard'
import {
  getTempStatus,
  type TempRecord, type TempSpec, type TempStatus, type TempJudgement,
} from '@/app/lib/offlineTypes'
import { useChartColors } from '@/app/lib/helpers'
import layoutStyles from '../styles/layout.module.css'
import topbarStyles from '../styles/topbar.module.css'
import filterStyles from '../styles/filter.module.css'
import specStyles from '@/app/components/styles/spec.module.css'
import chartStyles from '../styles/chart.module.css'
import tableStyles from '../styles/table.module.css'
import config from '@/config'
import TempEditModal from '../temperature/TempEditModal'
import SettingOfflinePage from '@/app/components/SettingOfflinePage'
import { useOfflineSpec } from '@/app/lib/useOfflineSpec'
import { useOfflineData } from '@/app/lib/useOfflineData'

// ── Types ─────────────────────────────────────────────────────────────────
interface InsertDraft {
  date: string
  time: string
  temp: string
}
const EMPTY_DRAFT: InsertDraft = { date: '', time: '', temp: '' }

const STATUS_COLOR: Record<TempStatus, string> = {
  ok: '#059669',
  warn: '#d97706',
  ooc: '#dc2626',
}

type OvenDotPayload = {
  status: string
  rawDate: string
  rawTime: string
  temp: number
  label: string
  id: number
}

// ── Helpers ───────────────────────────────────────────────────────────────
function fmtDate(d: string): string {
  const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}`
}
function fmtTime(t: string): string { return t.slice(0, 5) }
function formatMonthDisplay(ym: string): string {
  if (!ym) return ''
  const [y, m] = ym.split('-')
  const names = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${names[parseInt(m)]} ${y}`
}
function formatLabel(date: string, time: string): string {
  const [, m, d] = date.split('-'); const [h, min] = time.split(':')
  return `${d}/${m} ${h}:${min}`
}

function getLast12Months(): string[] {
  const months: string[] = []
  const now = new Date()
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    months.push(`${y}-${m}`)
  }
  return months
}

// ── URL helpers ────────────────────────────────────────────────────────────
// WHY: อ่าน/เขียน URL โดยตรงเหมือน InlinePage
// ไม่ใช้ useSearchParams เพราะทำให้ Next.js re-suspend Suspense boundary
function readUrlFilters(): { month: string; machineNo: string } {
  if (typeof window === 'undefined') return { month: '', machineNo: '' }
  const p = new URLSearchParams(window.location.search)
  return {
    month: p.get('month') ?? '',
    machineNo: p.get('machineNo') ?? '',
  }
}

// ── Excel Export ──────────────────────────────────────────────────────────
async function exportOvenExcel(records: TempRecord[], spec: TempSpec, month: string) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'SPC System'; wb.created = new Date()
  const ws = wb.addWorksheet('Oven Trend', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true },
    views: [{ state: 'normal', showGridLines: false }],
  })
  ws.columns = [{ width: 14 }, { width: 10 }, { width: 12 }, { width: 12 }, { width: 16 }]
  const fill = (hex: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: hex } })
  const fnt = (hex: string, bold = false, size = 9) => ({ color: { argb: hex }, bold, size })

  ws.mergeCells('A1:E1')
  Object.assign(ws.getCell('A1'), {
    value: 'OVEN TEMPERATURE TREND REPORT',
    font: fnt('FFFFFFFF', true, 14),
    fill: fill('FF0F172A'),
    alignment: { horizontal: 'center', vertical: 'middle' },
  })
  ws.getRow(1).height = 28

    ;[
      ['Process', spec.process],
      ['M/C No', spec.machineNo],
      ['Period', formatMonthDisplay(month)],
      ['USL', `${spec.max} ${spec.unit}`],
      ['UCL', `${spec.ucl} ${spec.unit}`],
      ['CL', `${spec.cl} ${spec.unit}`],
      ['LCL', `${spec.lcl} ${spec.unit}`],
      ['LSL', `${spec.min} ${spec.unit}`],
    ].forEach(([k, v], i) => {
      const row = ws.getRow(i + 2)
      row.getCell(1).value = k; row.getCell(1).font = fnt('FF64748B', true)
      row.getCell(2).value = v; row.getCell(2).font = fnt('FF0F172A')
      row.height = 16
    })

  const hRow = ws.getRow(11); hRow.height = 18
    ;['Date', 'Time', `Temp (${spec.unit})`, 'Judgement', 'Status'].forEach((h, i) => {
      const c = ws.getCell(`${['A', 'B', 'C', 'D', 'E'][i]}11`)
      c.value = h
      c.font = fnt('FFFFFFFF', true)
      c.fill = fill('FF1E3A5F')
      c.alignment = { horizontal: 'center', vertical: 'middle' }
    })

  records.forEach((rec, idx) => {
    const st = getTempStatus(rec.temp, spec)
    const rNum = idx + 12
    const row = ws.getRow(rNum); row.height = 15
    const bg = st === 'ooc' ? 'FFFFF1F2' : st === 'warn' ? 'FFFFFBEB' : idx % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF'
    const vals = [rec.date, rec.time, rec.temp, rec.judgement, st.toUpperCase()]
      ;['A', 'B', 'C', 'D', 'E'].forEach((col, i) => {
        const c = ws.getCell(`${col}${rNum}`)
        c.value = vals[i]
        c.fill = fill(bg)
        c.font = fnt(
          i === 4 ? (st === 'ooc' ? 'FFDC2626' : st === 'warn' ? 'FFD97706' : 'FF059669') : 'FF0F172A',
          i === 4,
        )
        c.alignment = { horizontal: i >= 2 ? 'center' : 'left', vertical: 'middle' }
      })
  })

  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = `Oven_Trend_${spec.machineNo}_${month}.xlsx`
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url)
}

// ── Tooltip ───────────────────────────────────────────────────────────────
function OvenTooltip({ active, payload, spec }: {
  active?: boolean; payload?: Array<{ payload: OvenDotPayload }>; spec?: TempSpec
}) {
  if (!active || !payload?.length || !spec) return null
  const d = payload[0].payload
  const isOoc = d.status === 'ooc'; const isWarn = d.status === 'warn'
  return (
    <div style={{ background: 'var(--surface-0)', border: `1px solid ${isOoc ? '#fca5a5' : 'var(--border-default)'}`, borderRadius: 8, padding: '10px 14px', fontSize: 12, fontFamily: 'var(--font-mono)', boxShadow: '0 8px 24px rgba(0,0,0,.14)', minWidth: 170 }}>
      {(isOoc || isWarn) && (
        <div style={{ background: isOoc ? '#dc2626' : '#d97706', color: '#fff', fontSize: 9, fontWeight: 800, letterSpacing: '.12em', padding: '2px 7px', borderRadius: 4, display: 'inline-block', marginBottom: 7 }}>
          {isOoc ? 'OUT OF CONTROL' : 'WARNING'}
        </div>
      )}
      <div style={{ fontWeight: 700, fontSize: 11, color: 'var(--text-700)', marginBottom: 6 }}>{d.rawDate} {d.rawTime}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: '1px solid var(--border-default)', paddingTop: 6 }}>
        <span style={{ fontSize: 11, color: 'var(--text-500)', fontWeight: 600 }}>Temp</span>
        <span style={{ fontSize: 20, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: isOoc ? '#dc2626' : isWarn ? '#d97706' : 'var(--accent-600)' }}>{d.temp.toFixed(2)}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 8, fontSize: 10 }}>
        {([
          { label: 'USL', val: spec.max, color: '#be123c' },
          { label: 'UCL', val: spec.ucl, color: '#b45309' },
          { label: 'CL', val: spec.cl, color: '#16a34a' },
          { label: 'LCL', val: spec.lcl, color: '#b45309' },
          { label: 'LSL', val: spec.min, color: '#be123c' },
        ] as const).map(row => (
          <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
            <span style={{ color: row.color, fontWeight: 700 }}>{row.label}</span>
            <span style={{ color: 'var(--text-400)', fontVariantNumeric: 'tabular-nums' }}>{row.val.toFixed(1)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Dot ───────────────────────────────────────────────────────────────────
function OvenDot({
  cx, cy, payload, isAdmin, onDotClick,
}: {
  cx?: number; cy?: number; payload?: OvenDotPayload
  isAdmin?: boolean; onDotClick?: (id: number) => void
}) {
  if (!cx || !cy || !payload) return null
  const fill = payload.status === 'ooc' ? '#dc2626' : payload.status === 'warn' ? '#d97706' : '#059669'
  const r = payload.status === 'ooc' ? 6 : payload.status === 'warn' ? 4.5 : 4
  return (
    <g
      style={{ cursor: isAdmin ? 'pointer' : 'default', outline: 'none' }}
      onClick={() => isAdmin && onDotClick?.(payload.id)}
      tabIndex={-1}
    >
      {payload.status === 'ooc' && (
        <circle cx={cx} cy={cy} r={r + 5} fill="none" stroke={fill} strokeWidth={1} strokeOpacity={0.35} />
      )}
      <circle cx={cx} cy={cy} r={r + 3} fill={fill} fillOpacity={0.12} />
      <circle cx={cx} cy={cy} r={r} fill={fill} stroke="#fff" strokeWidth={1.5} />
    </g>
  )
}

// ══════════════════════════════════════════════════════════════════════════
export default function OvenPage() {
  const router = useRouter()
  const { theme } = useTheme()
  const colors = useChartColors(theme)

  // ── 1. useState ───────────────────────────────────────────────────────
  const [role, setRole] = useState('')
  const [user, setUser] = useState('')
  const [ready, setReady] = useState(false)
  const [isReal, setIsReal] = useState(false)
  const [realError, setRealError] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [editRecord, setEditRecord] = useState<TempRecord | null>(null)
  const [showTable, setShowTable] = useState(false)
  const [showInsert, setShowInsert] = useState(false)
  const [draft, setDraft] = useState<InsertDraft>(EMPTY_DRAFT)
  const [inserting, setInserting] = useState(false)
  const [insertError, setInsertError] = useState<string | null>(null)
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [exporting, setExporting] = useState(false)
  const [applied, setApplied] = useState(false)
  const [loading, setLoading] = useState(false)
  const [records, setRecords] = useState<TempRecord[]>([])

  // WHY: อ่านค่าเริ่มต้นจาก URL เหมือน InlinePage
  // รีเฟรชแล้วได้ month/machineNo เดิมทันที ไม่ต้องเลือกใหม่
  const [month, setMonth] = useState<string>(() => readUrlFilters().month)
  const [machineNo, setMachineNo] = useState<string>(() => readUrlFilters().machineNo)
  const abortRef = useRef<AbortController | null>(null)
  // ── 2. custom hooks ───────────────────────────────────────────────────
  const isAdmin = role === 'admin'
  const { findSpec, loading: specLoading, refetchSpec, specs } = useOfflineSpec('Oven')

  const { fetchData } = useOfflineData()

  // ── 3. useMemo ────────────────────────────────────────────────────────
  const availMonths = useMemo(() => getLast12Months(), [])

  const spec = useMemo((): TempSpec => {
    const found = findSpec(machineNo)
    return {
      process: found?.ProcessName ?? 'Oven',
      machineNo: machineNo ?? '',
      model: found?.ModelCoreName ?? '',   // ← เพิ่ม
      max: found?.MaxVal ?? 0,
      ucl: found?.UCL ?? 0,
      cl: found?.CL ?? 0,
      lcl: found?.LCL ?? 0,
      min: found?.MinVal ?? 0,
      unit: found?.Unit ?? '°C',
    }
  }, [findSpec, machineNo])

  const machineOptions = useMemo(() =>
    specs.map(s => ({ value: s.Machine, label: s.Machine })),
    [specs])

  const showSkeleton = loading || !applied

  const draftTempParsed = parseFloat(draft.temp)
  const draftValid = Boolean(draft.date) && Boolean(draft.time) && Number.isFinite(draftTempParsed)
  const draftStatus = Number.isFinite(draftTempParsed) ? getTempStatus(draftTempParsed, spec) : null

  // ── Auth ────────────────────────────────────────────────────────────────
  useEffect(() => {
    const storedRole = sessionStorage.getItem('spc_role') ?? ''
    const storedUser = sessionStorage.getItem('spc_user') ?? ''
    if (!storedRole) { router.replace('/login'); return }
    setRole(storedRole); setUser(storedUser)
    // WHY: ถ้า URL ไม่มี month → set เป็น availMonths[0] (พฤติกรรมเดิม)
    // ถ้า URL มี month → useState initializer จัดการแล้ว ไม่ต้อง override
    if (!readUrlFilters().month && availMonths.length > 0) setMonth(availMonths[0])
    setReady(true)
  }, [router, availMonths])

  useEffect(() => {
    if (!machineNo && specs.length > 0) {
      setMachineNo(specs[0].Machine)
    }
  }, [specs])

  // ── URL sync ────────────────────────────────────────────────────────────
  // WHY: sync filter กลับ URL ทุกครั้งที่ month/machineNo เปลี่ยน
  // ทำให้รีเฟรชหน้าแล้วได้ค่าเดิม เหมือน InlinePage
  useEffect(() => {
    if (!ready) return
    const params = new URLSearchParams()
    if (month) params.set('month', month)
    if (machineNo) params.set('machineNo', machineNo)
    const newUrl = params.toString()
      ? `${window.location.pathname}?${params.toString()}`
      : window.location.pathname
    const currUrl = `${window.location.pathname}${window.location.search}`
    if (newUrl !== currUrl) window.history.replaceState(null, '', newUrl)
  }, [month, machineNo, ready])

  // Reset data เมื่อ filter เปลี่ยน
  useEffect(() => { setApplied(false); setRecords([]) }, [month])

  // ── Apply ────────────────────────────────────────────────────────────────
  const handleApply = useCallback(async () => {
    if (!month) return

    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl

    setLoading(true); setRealError(null)
    try {
      const [y, m] = month.split('-')
      const found = findSpec(machineNo)
      if (!found?.SpecOfflineID) throw new Error('ไม่พบ SpecOfflineID สำหรับเครื่องนี้')

      const rows = await fetchData({
        process: 'Oven',
        specId: found.SpecOfflineID,
        startDate: `${month}-01`,                                          // Oven ใช้ startDate/endDate
        endDate: `${month}-${String(new Date(Number(y), Number(m), 0).getDate()).padStart(2, '0')}`,
      }, ctrl.signal)

      const mapped: TempRecord[] = rows
        .filter(row => row.avg !== null)
        .map(row => {
          const raw = String(row.dateTime)
          const [datePart, timePart] = raw.includes('T') ? raw.split('T') : raw.split(' ')
          return {
            id: row.id,
            date: datePart.slice(0, 10),
            time: (timePart ?? '00:00:00').slice(0, 8),
            temp: row.avg as number,
            judgement: (row.avg as number >= spec.min && row.avg as number <= spec.max ? 'OK' : 'NG') as TempJudgement,
          }
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))

      setRecords(mapped)
      setApplied(true)
    } catch (e) {
      // WHY: ละเว้น AbortError เพราะเป็นการยกเลิกโดยเจตนา ไม่ใช่ error จริง
      if ((e as Error).name !== 'AbortError') {
        setRealError(e instanceof Error ? e.message : 'Failed')
      }
    } finally {
      setLoading(false)
    }
  }, [month, machineNo, findSpec, fetchData, spec])

  // WHY: auto-apply เมื่อ ready + URL มีข้อมูลครบ (rehydrate เหมือน InlinePage)
  // ผู้ใช้รีเฟรชหน้า → filter อ่านจาก URL → auto-apply → ได้ chart ทันที
  useEffect(() => {
    if (!ready) return
    if (month) handleApply()

    // WHY: Cleanup function → เมื่อ component หลุดจากหน้าจอ หรือ ready เปลี่ยน
    // ให้สั่งยกเลิก Request ที่กำลังโหลดอยู่ทันที ป้องกัน memory leak / setState on unmounted
    return () => { abortRef.current?.abort() }
  }, [ready, handleApply])

  // ── handleSettingsBack ───────────────────────────────────────────────────
  // WHY: เหมือน InlinePage.handleSettingsBack
  // เรียก refetchSpec() เพื่อ invalidate cache ใน useOfflineSpec
  // findSpec จะคืนค่าใหม่ → spec useMemo re-compute → chart แสดง spec ล่าสุดทันที
  const handleSettingsBack = useCallback(() => {
    setShowSettings(false)
    refetchSpec()
    // ไม่ต้อง refetch records เพราะ records ไม่เปลี่ยนตาม spec
  }, [refetchSpec])

  // ── Logout ───────────────────────────────────────────────────────────────
  const handleLogout = useCallback(async () => {
    try {
      await fetch(`${config.apiServer}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include', // ✅ Browser จะแนบ httpOnly cookie อัตโนมัติ
        headers: { 'Content-Type': 'application/json' }, // ✅ ลบ Authorization header ออก
      })
    } catch { /* ignore network errors */ }
    finally {
      sessionStorage.clear()
      router.replace('/login')
    }
  }, [router])

  // ── CRUD ─────────────────────────────────────────────────────────────────
  const handleSaved = useCallback((updated: TempRecord) => {
    setRecords(prev => prev.map(r => r.id === updated.id ? updated : r))
    setEditRecord(null)
  }, [])

  const handleDeleteRow = useCallback(async (id: number) => {
    if (confirmDelId !== id) { setConfirmDelId(id); return }
    setDeletingId(id); setConfirmDelId(null)
    try {
      await new Promise(r => setTimeout(r, 300))
      setRecords(prev => prev.filter(r => r.id !== id))
    } catch (e) { console.error('Delete failed:', e) }
    finally { setDeletingId(null) }
  }, [confirmDelId])

  const handleInsert = useCallback(async () => {
    if (!draftValid) return
    setInserting(true); setInsertError(null)
    try {
      await new Promise(r => setTimeout(r, 300))
      const newId = Math.max(0, ...records.map(r => r.id)) + 1
      const newRec: TempRecord = {
        id: newId,
        date: draft.date,
        time: draft.time + ':00',
        temp: draftTempParsed,
        judgement: draftTempParsed >= spec.min && draftTempParsed <= spec.max ? 'OK' : 'NG',
      }
      setRecords(prev =>
        [...prev, newRec].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
      )
      setDraft(EMPTY_DRAFT); setShowInsert(false)
    } catch (e) {
      setInsertError(e instanceof Error ? e.message : 'Insert failed')
    } finally { setInserting(false) }
  }, [draftValid, draft, draftTempParsed, records, spec])

  const handleDotClick = useCallback((id: number) => {
    if (!isAdmin || isReal) return
    const rec = records.find(r => r.id === id)
    if (rec) setEditRecord(rec)
  }, [isAdmin, isReal, records])

  const handleExport = useCallback(async () => {
    if (!records.length) return
    setExporting(true)
    try { await exportOvenExcel(records, spec, month) }
    catch (e) { console.error('Export failed:', e) }
    finally { setExporting(false) }
  }, [records, spec, month])

  // ── Derived ──────────────────────────────────────────────────────────────
  const chartData = useMemo(() => records.map(r => ({
    label: formatLabel(r.date, r.time),
    temp: r.temp,
    status: getTempStatus(r.temp, spec),
    rawDate: r.date,
    rawTime: r.time,
    id: r.id,
  })), [records, spec])

  // ── Derived (domain) ──────────────────────────────────────────────────────
  const domain = useMemo((): [number, number] => {
    if (!chartData.length) {
      //ใช้ spec
      const pad = (spec.max - spec.min) * 0.08 || 2
      return [spec.min - pad, spec.max + pad]
    }
    const temps = chartData.map(d => d.temp)
    const mn = Math.min(spec.min, ...temps)
    const mx = Math.max(spec.max, ...temps)
    const pad = (mx - mn) * 0.08 || 2
    return [mn - pad, mx + pad]
  }, [chartData, spec])

  const tickInterval = chartData.length > 20 ? Math.ceil(chartData.length / 20) - 1 : 0
  const countOk = records.filter(r => getTempStatus(r.temp, spec) === 'ok').length
  const countWarn = records.filter(r => getTempStatus(r.temp, spec) === 'warn').length
  const countOoc = records.filter(r => getTempStatus(r.temp, spec) === 'ooc').length
  const avgTemp = records.length > 0 ? records.reduce((s, r) => s + r.temp, 0) / records.length : null
  const initials = user ? user.slice(0, 2).toUpperCase() : '??'

  if (!ready) return null

  return (
    <div className={layoutStyles.root}>
      <div className={layoutStyles.bgGrid} />

      {/* ── TopBar ──────────────────────────────────────────────────────── */}
      <header className={topbarStyles.topBar}>
        <div className={topbarStyles.brand}>
          <button
            type="button"
            onClick={() => router.push('/offline')}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 30, height: 30, border: '1px solid var(--border-subtle)', borderRadius: 8, background: 'transparent', color: 'var(--text-400)', cursor: 'pointer' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <span className={topbarStyles.brandName}>SPC System</span>
          <span className={topbarStyles.pageBreadcrumb}>/ Offline / Oven</span>
        </div>
        <div className={topbarStyles.topRight}>
          <ThemeToggle />
          {isAdmin && (
            <button
              className={`${topbarStyles.dbToggle} ${isReal ? topbarStyles.dbToggleReal : ''}`}
              onClick={() => setIsReal(p => !p)}
              title={isReal ? 'Real data' : 'Fake data'}
            >
              <Database size={13} />
            </button>
          )}
          {isAdmin && (
            <button type="button" className={topbarStyles.iconBtn} aria-label="Settings" onClick={() => setShowSettings(true)}>
              <Settings size={15} />
            </button>
          )}
          <div className={topbarStyles.userBadge}>
            <div className={topbarStyles.avatar}>{initials}</div>
            <span className={topbarStyles.userName}>{user}</span>
            <span className={`${topbarStyles.rolePill} ${isAdmin ? topbarStyles.pillAdmin : topbarStyles.pillProd}`}>{role}</span>
          </div>
          <button className={topbarStyles.logoutBtn} onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      <main className={layoutStyles.main}>

        {/* ── Filter ──────────────────────────────────────────────────────── */}
        <section className={filterStyles.filterSection}>
          <div className={filterStyles.filterGrid} style={{ gridTemplateColumns: 'repeat(3, minmax(0,1fr))' }}>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Month</label>
              <FilterSelect
                value={month}
                options={availMonths.map(m => ({ value: m, label: formatMonthDisplay(m) }))}
                onChange={v => setMonth(v)}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Machine No.</label>
              <FilterSelect
                value={machineNo}
                options={machineOptions}
                onChange={v => setMachineNo(v)}
              />
            </div>
          </div>
          <div className={filterStyles.filterActions}>
            <button
              className={topbarStyles.btnSecondary}
              onClick={() => { setApplied(false); setRecords([]); setRealError(null) }}
            >
              Clear
            </button>
            <button
              className={topbarStyles.btnPrimary}
              onClick={handleApply}
              disabled={loading || !month}
            >
              {loading
                ? <><RefreshCw size={13} style={{ animation: 'spin .8s linear infinite' }} /> Loading…</>
                : 'Apply Filter'}
            </button>
          </div>
          {realError && <p className={filterStyles.errorMsg}>{realError}</p>}
        </section>

        {/* ── Spec + KPI ──────────────────────────────────────────────────── */}
        {showSkeleton
          ? <SkeletonSpecSection labels={['USL', 'UCL', 'CL', 'LCL', 'LSL', 'Avg']} kpiLabels={['OOC / Status', 'Warn']} />
          : applied && (
            <section className={specStyles.specSection}>
              <div className={specStyles.specCard}>
                <div className={specStyles.specCardHeader}>
                  <span className={specStyles.specCardTitle}>Oven Trend Chart</span>
                  <span className={specStyles.specCardMeta}>
                    {specLoading ? 'Loading…' : isReal ? 'Real' : 'Fake'}
                  </span>
                </div>
                <div className={specStyles.specCardProcess}>
                  <span className={specStyles.specProcessName}>{spec.process}</span>
                  <span className={specStyles.specMachine}>{spec.machineNo}</span>
                </div>
                <div className={specStyles.specLimitsTable}>
                  {[
                    { label: 'USL', value: spec.max, color: '#be123c' },
                    { label: 'UCL', value: spec.ucl, color: '#b45309' },
                    { label: 'CL', value: spec.cl, color: '#059669' },
                    { label: 'LCL', value: spec.lcl, color: '#b45309' },
                    { label: 'LSL', value: spec.min, color: '#be123c' },
                    { label: 'Avg', value: avgTemp, color: 'var(--accent-600)' },
                  ].map(c => (
                    <div key={c.label} className={specStyles.specCell}>
                      <span className={specStyles.specCellLabel}>{c.label}</span>
                      <span className={specStyles.specCellValue} style={{ color: c.color }}>
                        {c.value !== null ? Number(c.value).toFixed(1) : '---'}
                      </span>
                    </div>
                  ))}
                </div>
                <div className={specStyles.specCardFooter}>
                  <div className={specStyles.specSampling}>
                    <span className={specStyles.specSamplingLabel}>Period:</span>
                    <span className={specStyles.specSamplingValue}>{formatMonthDisplay(month)}</span>
                  </div>
                  <div className={specStyles.specUnitBadge}>
                    <span className={specStyles.specUnitLabel}>Unit:</span>
                    <span className={specStyles.specUnitValue}>{spec.unit}</span>
                  </div>
                </div>
              </div>
              <div className={specStyles.specCardSide}>
                <div
                  className={`${specStyles.specCard} ${specStyles.specCardKpi} ${countOoc > 0 ? specStyles.kpiNotCap : specStyles.kpiCapable}`}
                  style={{ '--kpi-bg': countOoc > 0 ? 'rgba(220,38,38,.06)' : 'rgba(5,150,105,.06)' } as React.CSSProperties}
                >
                  <span className={specStyles.kpiLabel}>{countOoc > 0 ? 'OOC' : 'Status'}</span>
                  <span className={specStyles.kpiValue} style={{ color: countOoc > 0 ? '#dc2626' : '#059669' }}>
                    {records.length > 0 ? (countOoc > 0 ? countOoc : countOk) : '---'}
                  </span>
                  <span className={specStyles.kpiSub} style={{ color: countOoc > 0 ? '#dc2626' : '#059669' }}>
                    {records.length === 0 ? 'No data' : countOoc > 0 ? 'Points OOC' : `${countOk} in spec`}
                  </span>
                </div>
                <div
                  className={`${specStyles.specCard} ${specStyles.specCardKpi} ${countWarn > 0 ? specStyles.kpiMarginal : specStyles.kpiDefault}`}
                  style={{ '--kpi-bg': countWarn > 0 ? 'rgba(217,119,6,.06)' : 'transparent' } as React.CSSProperties}
                >
                  <span className={specStyles.kpiLabel}>Warn</span>
                  <span className={specStyles.kpiValue} style={{ color: countWarn > 0 ? '#d97706' : 'var(--text-300)' }}>
                    {records.length > 0 ? countWarn : '---'}
                  </span>
                  <span className={specStyles.kpiSub} style={{ color: countWarn > 0 ? '#d97706' : 'var(--text-300)' }}>
                    {records.length === 0 ? 'No data' : countWarn > 0 ? 'Near limit' : 'All clear'}
                  </span>
                </div>
              </div>
            </section>
          )}

        {/* ── Chart Section ────────────────────────────────────────────────── */}
        {showSkeleton
          ? <SkeletonChartSection variant="trend" />
          : applied && chartData.length > 0 && (
            <>
              <div className={chartStyles.chartSectionToolbar}>
                <div className={chartStyles.chartSectionMeta}>
                  <span className={chartStyles.chartSectionTitle}>Control Charts</span>
                  <span className={chartStyles.chartSectionSub}>
                    {chartData.length} records · {spec.process} · {spec.machineNo}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Export to Excel"
                  onClick={handleExport}
                  disabled={exporting || records.length === 0}
                  style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6, height: 28, padding: '0 12px', border: '1px solid var(--border-default)', borderRadius: 6, fontFamily: 'var(--font-mono)', fontSize: 10, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', cursor: exporting ? 'wait' : 'pointer', background: exporting ? 'var(--accent-50)' : 'var(--surface-0)', color: exporting ? 'var(--accent-700)' : 'var(--text-500)', opacity: records.length === 0 ? 0.38 : 1, transition: 'all 120ms ease-out' }}
                >
                  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden>
                    <rect x="1" y="1" width="14" height="14" rx="2" fill="currentColor" fillOpacity=".12" />
                    <rect x="1" y="1" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.2" />
                    <path d="M4 5h8M4 8h8M4 11h8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeOpacity=".7" />
                    <path d="M7 1v14" stroke="currentColor" strokeWidth="1.1" strokeOpacity=".4" />
                  </svg>
                  <span>{exporting ? 'Exporting...' : 'Export to Excel'}</span>
                </button>
              </div>

              <div className={chartStyles.chartCard}>
                <div className={chartStyles.chartHeader}>
                  <h3 className={chartStyles.chartTitle}>Trend Chart : {formatMonthDisplay(month)}</h3>
                  <div className={chartStyles.chartLegend}>
                    {!showTable && ([
                      { color: colors.error, label: `USL ${spec.max} / LSL ${spec.min} ${spec.unit}`, dashed: true },
                      { color: colors.warning, label: `UCL ${spec.ucl} / LCL ${spec.lcl} ${spec.unit}`, dashed: true },
                      { color: colors.cl, label: `CL ${spec.cl} ${spec.unit}`, dashed: false },
                    ].map((item, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <span style={{ display: 'inline-block', width: 22, height: 0, borderTop: `${item.dashed ? '2px dashed' : '2px solid'} ${item.color}`, opacity: 0.9 }} />
                        <span style={{ fontSize: 10, color: 'var(--text-500)', fontFamily: 'var(--font-mono)', fontWeight: 600, whiteSpace: 'nowrap' }}>{item.label}</span>
                      </div>
                    )))}
                    <button
                      className={chartStyles.tableToggleBtn}
                      onClick={() => { setShowTable(p => !p); setConfirmDelId(null) }}
                      aria-pressed={showTable}
                    >
                      {showTable ? 'Chart' : 'Table'}
                    </button>
                  </div>
                </div>

                {!showTable ? (
                  <div className={chartStyles.chartWrap}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData} margin={{ top: 16, right: 56, left: 0, bottom: 80 }}>
                        <defs>
                          <linearGradient id="ovenGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={colors.accent} stopOpacity={0.15} />
                            <stop offset="100%" stopColor={colors.accent} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke={colors.grid} vertical={false} />
                        <XAxis dataKey="label" stroke={colors.axis} tick={{ fontSize: 10, dy: 10, dx: 14, fill: colors.axis }} tickLine={false} axisLine={{ stroke: colors.axis, strokeOpacity: 0.4 }} angle={40} textAnchor="start" interval={tickInterval} height={80} />
                        <YAxis domain={domain} tick={{ fontSize: 11, fill: colors.axis }} tickLine={false} axisLine={false} tickFormatter={(v: number) => v.toFixed(1)} width={52} />
                        <Tooltip content={<OvenTooltip spec={spec} />} cursor={{ stroke: colors.axis, strokeWidth: 1, strokeDasharray: '4 2', opacity: 0.5 }} />
                        <ReferenceLine y={spec.max} stroke={colors.error} strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85} />
                        <ReferenceLine y={spec.min} stroke={colors.error} strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85} />
                        <ReferenceLine y={spec.ucl} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85} />
                        <ReferenceLine y={spec.lcl} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85} />
                        <ReferenceLine y={spec.cl} stroke={colors.cl} strokeWidth={1.5} strokeOpacity={0.6} />
                        <Area type="monotone" dataKey="temp" stroke="none" fill="url(#ovenGrad)" dot={false} activeDot={false} legendType="none" isAnimationActive={chartData.length < 200} />
                        <Line
                          type="monotone" dataKey="temp" stroke={colors.accent} strokeWidth={2.5} strokeOpacity={0.95}
                          dot={(p: { cx?: number; cy?: number; payload?: OvenDotPayload }) => (
                            <OvenDot key={`o-${p.payload?.id}`} {...p} isAdmin={isAdmin && !isReal} onDotClick={handleDotClick} />
                          )}
                          activeDot={false} isAnimationActive={chartData.length < 200}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className={tableStyles.wrap}>
                    <div className={tableStyles.summary}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, flexWrap: 'wrap' }}>
                        <span className={tableStyles.summaryTotal}>{records.length} records</span>
                        <span className={tableStyles.summarySep} />
                        {countOk > 0 && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryOk}`}><span className={tableStyles.summaryDot} style={{ background: '#059669' }} />{countOk} OK</span>}
                        {countWarn > 0 && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryWarn}`}><span className={tableStyles.summaryDot} style={{ background: '#d97706' }} />{countWarn} Warn</span>}
                        {countOoc > 0 && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryOoc}`}><span className={tableStyles.summaryDot} style={{ background: '#dc2626' }} />{countOoc} OOC</span>}
                      </div>
                      {isAdmin && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span className={tableStyles.hintCount}>{records.length} rows</span>
                          <button
                            className={`${tableStyles.insertBtn} ${showInsert ? tableStyles.insertBtnActive : ''}`}
                            onClick={() => { setShowInsert(p => !p); setInsertError(null) }}
                            type="button"
                          >
                            <Plus size={11} />
                            {showInsert ? 'Cancel' : 'Insert Row'}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className={tableStyles.scroll}>
                      <table className={tableStyles.table} style={{ tableLayout: 'fixed', width: 'max-content', minWidth: '100%' }}>
                        <colgroup>
                          <col style={{ width: 120 }} />
                          <col style={{ width: 100 }} />
                          <col style={{ width: 110 }} />
                          <col style={{ width: 110 }} />
                          {isAdmin && <col style={{ width: 190 }} />}
                        </colgroup>
                        <thead>
                          <tr>
                            <th className={tableStyles.th}>Date</th>
                            <th className={tableStyles.th}>Time</th>
                            <th className={`${tableStyles.th} ${tableStyles.thNum}`}>Temp ({spec.unit})</th>
                            <th className={tableStyles.th}>Status</th>
                            {isAdmin && <th className={tableStyles.th}>Actions</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {records.map((rec, i) => {
                            const st = getTempStatus(rec.temp, spec)
                            const isDeleting = deletingId === rec.id
                            const isConfirm = confirmDelId === rec.id
                            return (
                              <tr
                                key={rec.id}
                                className={[tableStyles.row, i % 2 === 1 ? tableStyles.rowEven : '', st === 'ooc' ? tableStyles.rowOoc : '', st === 'warn' ? tableStyles.rowWarn : ''].filter(Boolean).join(' ')}
                                onClick={() => setConfirmDelId(null)}
                                onDoubleClick={() => isAdmin && !isReal && setEditRecord(rec)}
                              >
                                <td className={`${tableStyles.td} ${tableStyles.tdMono}`}>{fmtDate(rec.date)}</td>
                                <td className={`${tableStyles.td} ${tableStyles.tdMono}`}>{fmtTime(rec.time)}</td>
                                <td className={`${tableStyles.td} ${tableStyles.tdNum} ${tableStyles.tdMono} ${tableStyles.tdPrimary}`}>{rec.temp.toFixed(2)}</td>
                                <td className={tableStyles.td}>
                                  <span className={`${tableStyles.statusBadge} ${st === 'ok' ? tableStyles.status_ok : st === 'warn' ? tableStyles.status_warn : tableStyles.status_ooc}`}>
                                    <span className={tableStyles.statusDot} style={{ background: STATUS_COLOR[st] }} />
                                    {st === 'ok' ? 'OK' : st === 'warn' ? 'Warn' : 'OOC'}
                                  </span>
                                </td>
                                {isAdmin && (
                                  <td className={`${tableStyles.td} ${tableStyles.tdActions}`} onClick={e => e.stopPropagation()}>
                                    <span className={tableStyles.tdActionsInner}>
                                      <button className={tableStyles.editBtn} onClick={() => setEditRecord(rec)} type="button">Edit</button>
                                      <button
                                        className={`${tableStyles.deleteBtn} ${isConfirm ? tableStyles.deleteBtnConfirm : ''}`}
                                        onClick={() => handleDeleteRow(rec.id)}
                                        disabled={isDeleting}
                                        title={isConfirm ? 'Click again to confirm' : 'Delete row'}
                                        type="button"
                                      >
                                        {isDeleting ? '...' : isConfirm ? 'Confirm' : 'Delete'}
                                      </button>
                                      {isConfirm && (
                                        <button className={tableStyles.cancelBtn} onClick={() => setConfirmDelId(null)} type="button">Cancel</button>
                                      )}
                                    </span>
                                  </td>
                                )}
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>

                    {isAdmin && showInsert && (
                      <div className={tableStyles.insertPanel}>
                        <div className={tableStyles.insertPanelHeader}>
                          <span className={tableStyles.insertPanelTitle}>+ New Record</span>
                          {insertError && <span className={tableStyles.insertPanelError}>{insertError}</span>}
                        </div>
                        <div className={tableStyles.insertPanelFields}>
                          <div className={tableStyles.insertField} style={{ width: 148, flex: 'none' }}>
                            <label className={tableStyles.insertLabel}>Date</label>
                            <DateInput value={draft.date} onChange={v => setDraft(p => ({ ...p, date: v }))} />
                          </div>
                          <div className={tableStyles.insertField} style={{ width: 112, flex: 'none' }}>
                            <label className={tableStyles.insertLabel}>Time</label>
                            <TimeInput value={draft.time} onChange={v => setDraft(p => ({ ...p, time: v }))} />
                          </div>
                          <div className={tableStyles.insertField} style={{ width: 120, flex: 'none' }}>
                            <label className={tableStyles.insertLabel}>Temp ({spec.unit})</label>
                            <input type="number" step="0.01" placeholder="0.00" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={draft.temp} onChange={e => setDraft(p => ({ ...p, temp: e.target.value }))} />
                          </div>
                          <div className={tableStyles.insertField} style={{ width: 90, flex: 'none' }}>
                            <label className={tableStyles.insertLabel}>Status</label>
                            <div className={tableStyles.insertPreview} style={{ color: draftStatus ? STATUS_COLOR[draftStatus] : 'var(--text-300)' }}>
                              {draftStatus ? draftStatus.toUpperCase() : '—'}
                            </div>
                          </div>
                          <div className={tableStyles.insertField} style={{ flex: '1 1 auto', minWidth: 120, justifyContent: 'flex-end' }}>
                            <label className={tableStyles.insertLabel}>&nbsp;</label>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button className={tableStyles.clearInsertBtn} onClick={() => { setDraft(EMPTY_DRAFT); setInsertError(null) }} disabled={inserting} type="button">Clear</button>
                              <button className={tableStyles.saveInsertBtn} onClick={handleInsert} disabled={inserting || !draftValid} type="button">{inserting ? 'Saving...' : 'Save'}</button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

        {applied && chartData.length === 0 && !loading && (
          <div className={layoutStyles.emptyState}>
            <p>No records found for {formatMonthDisplay(month)}.</p>
          </div>
        )}

      </main>

      {showSettings && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'var(--surface-0)' }}>
          {/* WHY: ส่ง onBack={handleSettingsBack} แทน () => setShowSettings(false) */}
          <SettingOfflinePage process="Oven" onBack={handleSettingsBack} />
        </div>
      )}

      {editRecord && (
        <TempEditModal
          record={editRecord}
          spec={spec}
          onClose={() => setEditRecord(null)}
          onSaved={handleSaved}
          onDelete={id => {
            setRecords(prev => prev.filter(r => r.id !== id))
            setEditRecord(null)
          }}
        />
      )}
    </div>
  )
}