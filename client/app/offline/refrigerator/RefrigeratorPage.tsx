'use client'

// RefrigeratorPage.tsx — SPC System / Offline / Refrigerator
// เพิ่ม: URL sync (รีเฟรชแล้วไม่หาย) + handleSettingsBack (spec update ทันที)

import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Database, RefreshCw, Plus, Settings } from 'lucide-react'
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
  type DailyShift, type RefrigDailyRecord, type RefrigDailySpec,
  getAvgTemp,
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
import DailyEditModal from '../refrigerator/DailyEditModal'
import SettingOfflinePage from '@/app/components/SettingOfflinePage'
import { useOfflineSpec } from '@/app/lib/useOfflineSpec'
import { useOfflineData } from '@/app/lib/useOfflineData'

// ── Daily Spec (placeholder รอ SP จากทีม) ─────────────────────────────────
const REFRIG_DAILY_SPEC: RefrigDailySpec = {
  machineNo: '',
  specMax: 0,
  specMin: 0,
  upperControl: 0,
  control: 0,
  lowerControl: 0,
  unit: '°C',
}

// ── Types ─────────────────────────────────────────────────────────────────
interface TrendChartPoint {
  label: string; temp: number; status: TempStatus
  rawDate: string; rawTime: string; id: number
}
interface InsertDraft { date: string; time: string; temp: string }
const EMPTY_DRAFT: InsertDraft = { date: '', time: '', temp: '' }
const STATUS_COLOR: Record<TempStatus, string> = { ok: '#059669', warn: '#d97706', ooc: '#dc2626' }
type DailyDotPayload = { judge: string; shift: string; time: string; temp: number; label: string; id: number }
type TabMode = 'trend' | 'daily'

// ── Helpers ───────────────────────────────────────────────────────────────
function fmtDate(d: string): string { const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}` }
function fmtTime(t: string): string { return t.slice(0, 5) }
function formatMonthDisplay(ym: string): string {
  if (!ym) return ''
  const [y, m] = ym.split('-')
  const names = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${names[parseInt(m)]} ${y}`
}
function formatTrendLabel(date: string, time: string): string {
  const [, mo, d] = date.split('-'); const [h, min] = time.split(':')
  return `${d}/${mo} ${h}:${min}`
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
function readUrlFilters() {
  if (typeof window === 'undefined') return {
    tab: 'trend' as TabMode, tMonth: '', tMachineNo: '',
    dDate: '', dShift: 'ALL' as DailyShift | 'ALL',
    dMachineNo: '',
  }
  const p = new URLSearchParams(window.location.search)
  return {
    tab: (p.get('tab') ?? 'trend') as TabMode,
    tMonth: p.get('tMonth') ?? '',
    tMachineNo: p.get('tMachineNo') ?? '',
    dDate: p.get('dDate') ?? '',
    dShift: (p.get('dShift') ?? 'ALL') as DailyShift | 'ALL',
    dMachineNo: p.get('dMachineNo') ?? '',
  }
}
// ── Excel Export (Trend) ──────────────────────────────────────────────────
async function exportTrendExcel(records: TempRecord[], spec: TempSpec, month: string) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'SPC System'; wb.created = new Date()
  const ws = wb.addWorksheet('Refrigerator Trend', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true },
    views: [{ state: 'normal', showGridLines: false }],
  })
  ws.columns = [{ width: 14 }, { width: 10 }, { width: 12 }, { width: 12 }, { width: 16 }]
  const fill = (hex: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: hex } })
  const fnt = (hex: string, bold = false, size = 9) => ({ color: { argb: hex }, bold, size })
  ws.mergeCells('A1:E1')
  Object.assign(ws.getCell('A1'), { value: 'REFRIGERATOR TEMPERATURE TREND REPORT', font: fnt('FFFFFFFF', true, 14), fill: fill('FF0F172A'), alignment: { horizontal: 'center', vertical: 'middle' } })
  ws.getRow(1).height = 28
    ;[['Process', spec.process], ['M/C No', spec.machineNo], ['Period', formatMonthDisplay(month)], ['USL', `${spec.max} ${spec.unit}`], ['UCL', `${spec.ucl} ${spec.unit}`], ['CL', `${spec.cl} ${spec.unit}`], ['LCL', `${spec.lcl} ${spec.unit}`], ['LSL', `${spec.min} ${spec.unit}`]].forEach(([k, v], i) => {
      const row = ws.getRow(i + 2); row.getCell(1).value = k; row.getCell(1).font = fnt('FF64748B', true); row.getCell(2).value = v; row.getCell(2).font = fnt('FF0F172A'); row.height = 16
    })
  const hRow = ws.getRow(11); hRow.height = 18
    ;['Date', 'Time', `Temp (${spec.unit})`, 'Judgement', 'Status'].forEach((h, i) => {
      const c = ws.getCell(`${['A', 'B', 'C', 'D', 'E'][i]}11`)
      c.value = h; c.font = fnt('FFFFFFFF', true); c.fill = fill('FF1E3A5F'); c.alignment = { horizontal: 'center', vertical: 'middle' }
    })
  records.forEach((rec, idx) => {
    const st = getTempStatus(rec.temp, spec); const rNum = idx + 12; const row = ws.getRow(rNum); row.height = 15
    const bg = st === 'ooc' ? 'FFFFF1F2' : st === 'warn' ? 'FFFFFBEB' : idx % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF'
    const vals = [rec.date, rec.time, rec.temp, rec.judgement, st.toUpperCase()]
      ;['A', 'B', 'C', 'D', 'E'].forEach((col, i) => {
        const c = ws.getCell(`${col}${rNum}`); c.value = vals[i]; c.fill = fill(bg)
        c.font = fnt(i === 4 ? (st === 'ooc' ? 'FFDC2626' : st === 'warn' ? 'FFD97706' : 'FF059669') : 'FF0F172A', i === 4)
        c.alignment = { horizontal: i >= 2 ? 'center' : 'left', vertical: 'middle' }
      })
  })
  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob); const a = document.createElement('a')
  a.href = url; a.download = `Refrigerator_Trend_${spec.machineNo}_${month}.xlsx`
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url)
}

// ── Tooltip — Trend ───────────────────────────────────────────────────────
function TrendTooltip({ active, payload, spec }: { active?: boolean; payload?: Array<{ payload: TrendChartPoint }>; spec?: TempSpec }) {
  if (!active || !payload?.length || !spec) return null
  const d = payload[0].payload; const isOoc = d.status === 'ooc'; const isWarn = d.status === 'warn'
  return (
    <div style={{ background: 'var(--surface-0)', border: `1px solid ${isOoc ? '#fca5a5' : 'var(--border-default)'}`, borderRadius: 8, padding: '10px 14px', fontSize: 12, fontFamily: 'var(--font-mono)', boxShadow: '0 8px 24px rgba(0,0,0,.14)', minWidth: 170 }}>
      {(isOoc || isWarn) && <div style={{ background: isOoc ? '#dc2626' : '#d97706', color: '#fff', fontSize: 9, fontWeight: 800, letterSpacing: '.12em', padding: '2px 7px', borderRadius: 4, display: 'inline-block', marginBottom: 7 }}>{isOoc ? 'OUT OF CONTROL' : 'WARNING'}</div>}
      <div style={{ fontWeight: 700, fontSize: 11, color: 'var(--text-700)', marginBottom: 6 }}>{d.rawDate} {d.rawTime}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: '1px solid var(--border-default)', paddingTop: 6 }}>
        <span style={{ fontSize: 11, color: 'var(--text-500)', fontWeight: 600 }}>Temp</span>
        <span style={{ fontSize: 20, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: isOoc ? '#dc2626' : isWarn ? '#d97706' : 'var(--accent-600)' }}>{d.temp.toFixed(2)}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 8, fontSize: 10 }}>
        {([{ label: 'USL', val: spec.max, color: '#be123c' }, { label: 'UCL', val: spec.ucl, color: '#b45309' }, { label: 'CL', val: spec.cl, color: '#16a34a' }, { label: 'LCL', val: spec.lcl, color: '#b45309' }, { label: 'LSL', val: spec.min, color: '#be123c' }] as const).map(row => (
          <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
            <span style={{ color: row.color, fontWeight: 700 }}>{row.label}</span>
            <span style={{ color: 'var(--text-400)', fontVariantNumeric: 'tabular-nums' }}>{row.val.toFixed(1)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Tooltip — Daily ───────────────────────────────────────────────────────
function DailyTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: DailyDotPayload }> }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload; const isNG = d.judge === 'NG'
  const shiftColor: Record<string, string> = { A: '#2563eb', B: '#7c3aed', C: '#0891b2' }
  return (
    <div style={{ background: 'var(--surface-0)', border: `1px solid ${isNG ? '#fca5a5' : 'var(--border-default)'}`, borderRadius: 8, padding: '10px 14px', fontSize: 12, fontFamily: 'var(--font-mono)', boxShadow: '0 8px 24px rgba(0,0,0,.14)', minWidth: 160 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-700)' }}>{d.time}</span>
        <span style={{ fontSize: 10, fontWeight: 800, color: shiftColor[d.shift] ?? 'var(--text-400)', padding: '1px 6px', background: `${shiftColor[d.shift] ?? '#94a3b8'}18`, borderRadius: 3 }}>Shift {d.shift}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: '1px solid var(--border-subtle)', paddingTop: 6 }}>
        <span style={{ fontSize: 11, color: 'var(--text-500)', fontWeight: 600 }}>Temp</span>
        <span style={{ fontSize: 22, fontWeight: 800, color: isNG ? '#dc2626' : 'var(--accent-600)', fontVariantNumeric: 'tabular-nums' }}>{d.temp.toFixed(2)}</span>
      </div>
    </div>
  )
}

// ── Dots ──────────────────────────────────────────────────────────────────
function TrendDot({ cx, cy, payload, isAdmin, onDotClick }: { cx?: number; cy?: number; payload?: TrendChartPoint; isAdmin?: boolean; onDotClick?: (id: number) => void }) {
  if (!cx || !cy || !payload) return null
  const fill = STATUS_COLOR[payload.status]; const r = payload.status === 'ooc' ? 6 : payload.status === 'warn' ? 4.5 : 4
  return (
    <g style={{ cursor: isAdmin ? 'pointer' : 'default', outline: 'none' }} onClick={() => isAdmin && onDotClick?.(payload.id)} tabIndex={-1}>
      {payload.status === 'ooc' && <circle cx={cx} cy={cy} r={r + 5} fill="none" stroke={fill} strokeWidth={1} strokeOpacity={0.35} />}
      <circle cx={cx} cy={cy} r={r + 3} fill={fill} fillOpacity={0.12} />
      <circle cx={cx} cy={cy} r={r} fill={fill} stroke="#fff" strokeWidth={1.5} />
    </g>
  )
}

function DailyDot({ cx, cy, payload, isAdmin, onDotClick }: { cx?: number; cy?: number; payload?: DailyDotPayload; isAdmin?: boolean; onDotClick?: (id: number) => void }) {
  if (!cx || !cy || !payload) return null
  const isNG = payload.judge === 'NG'
  const shiftFill: Record<string, string> = { A: '#2563eb', B: '#7c3aed', C: '#0891b2' }
  const fill = isNG ? '#dc2626' : (shiftFill[payload.shift] ?? '#059669'); const r = isNG ? 5 : 3
  return (
    <g style={{ cursor: isAdmin ? 'pointer' : 'default', outline: 'none' }} onClick={() => isAdmin && onDotClick?.(payload.id)} tabIndex={-1}>
      {isNG && <circle cx={cx} cy={cy} r={r + 5} fill="none" stroke={fill} strokeWidth={1} strokeOpacity={0.35} />}
      <circle cx={cx} cy={cy} r={r} fill={fill} stroke="#fff" strokeWidth={1.5} />
    </g>
  )
}

// ══════════════════════════════════════════════════════════════════════════
export default function RefrigeratorPage() {
  const router = useRouter()
  const { theme } = useTheme()
  const colors = useChartColors(theme)

  // ── useState ──────────────────────────────────────────────────────────
  const [role, setRole] = useState('')
  const [user, setUser] = useState('')
  const [ready, setReady] = useState(false)
  const [isReal, setIsReal] = useState(false)
  const [realError, setRealError] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [editRecord, setEditRecord] = useState<TempRecord | null>(null)
  const [showInsert, setShowInsert] = useState(false)
  const [draft, setDraft] = useState<InsertDraft>(EMPTY_DRAFT)
  const [inserting, setInserting] = useState(false)
  const [insertError, setInsertError] = useState<string | null>(null)
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [showDailyTable, setShowDailyTable] = useState(false)
  const [editDailyRecord, setEditDailyRecord] = useState<RefrigDailyRecord | null>(null)
  const [tApplied, setTApplied] = useState(false)
  const [tLoading, setTLoading] = useState(false)
  const [tRecords, setTRecords] = useState<TempRecord[]>([])
  const abortRef = useRef<AbortController | null>(null)
  const [showTTable, setShowTTable] = useState(false)
  const [dApplied, setDApplied] = useState(false)
  const [dLoading, setDLoading] = useState(false)
  const [dRecords, setDRecords] = useState<RefrigDailyRecord[]>([])

  // WHY: อ่าน tab/month/date จาก URL ตอน init — รีเฟรชแล้วได้ค่าเดิม
  const [tab, setTab] = useState<TabMode>(() => readUrlFilters().tab)
  const [tMonth, setTMonth] = useState<string>(() => readUrlFilters().tMonth)
  const [tMachineNo, setTMachineNo] = useState<string>(() => readUrlFilters().tMachineNo)
  const [dDate, setDDate] = useState<string>(() => readUrlFilters().dDate)
  const [dShift, setDShift] = useState<DailyShift | 'ALL'>(() => readUrlFilters().dShift)
  const [dMachineNo, setDMachineNo] = useState<string>(() => readUrlFilters().dMachineNo ?? '')

  // ── custom hooks ──────────────────────────────────────────────────────
  const isAdmin = role === 'admin'
  const { findSpec, loading: specLoading, refetchSpec, specs } = useOfflineSpec('Frige')

  const { fetchData } = useOfflineData()

  // ── useMemo ───────────────────────────────────────────────────────────
  const trendMonths = useMemo(() => getLast12Months(), [])

  // RefrigeratorPage.tsx
  const trendSpec = useMemo((): TempSpec => {
    const found = findSpec(tMachineNo)
    return {
      process: found?.ProcessName ?? 'Frige',
      machineNo: tMachineNo ?? '',
      model: found?.ModelCoreName ?? '',
      // WHY: ตู้เย็นเก็บค่าติดลบ MaxVal = -38 (น้อยกว่าในแง่ absolute แต่ "อุ่นกว่า")
      // getTempStatus ใช้ temp > spec.max → OOC ดังนั้น max ต้องเป็นค่าที่มากกว่า (น้อยติดลบน้อยกว่า)
      // MaxVal = -38, MinVal = -48 → max=-38, min=-48 → temp > -38 = OOC ✓, temp < -48 = OOC ✓
      max: found?.MaxVal ?? 0,   // -38  ← USL (ถูกแล้ว อย่าสลับ)
      ucl: found?.UCL ?? 0,   // -41
      cl: found?.CL ?? 0,   // -43
      lcl: found?.LCL ?? 0,   // -45
      min: found?.MinVal ?? 0,  // -48  ← LSL (ถูกแล้ว อย่าสลับ)
      unit: found?.Unit ?? '°C',
    }
  }, [findSpec, tMachineNo])


  const trendMachineOptions = useMemo(() =>
    specs.map(s => ({ value: s.Machine, label: s.Machine })),
    [specs])

  const showTrendSkeleton = tLoading || !tApplied
  const showDailySkeleton = dLoading || !dApplied

  const draftTempParsed = parseFloat(draft.temp)
  const draftValid = Boolean(draft.date) && Boolean(draft.time) && Number.isFinite(draftTempParsed)
  const draftStatus = Number.isFinite(draftTempParsed) ? getTempStatus(draftTempParsed, trendSpec) : null

  // ── Auto-apply ref ────────────────────────────────────────────────────
  const hasAutoApplied = useRef(false)

  // ── Auth ──────────────────────────────────────────────────────────────
  useEffect(() => {
    const storedRole = sessionStorage.getItem('spc_role') ?? ''
    const storedUser = sessionStorage.getItem('spc_user') ?? ''
    if (!storedRole) { router.replace('/login'); return }
    setRole(storedRole); setUser(storedUser)
    const url = readUrlFilters()
    if (!url.tMonth && trendMonths.length > 0) setTMonth(trendMonths[0])
    setReady(true)
  }, [router, trendMonths])

  // ── Set machineNo เมื่อ specs โหลดเสร็จ ──────────────────────────────
  useEffect(() => {
    if (!tMachineNo && specs.length > 0) setTMachineNo(specs[0].Machine)
    if (!dMachineNo && specs.length > 0) setDMachineNo(specs[0].Machine)
  }, [specs])

  // ── URL sync ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (!ready) return
    const params = new URLSearchParams()
    params.set('tab', tab)
    if (tMonth) params.set('tMonth', tMonth)
    if (tMachineNo) params.set('tMachineNo', tMachineNo)
    if (dDate) params.set('dDate', dDate)
    if (dMachineNo) params.set('dMachineNo', dMachineNo)
    if (dShift && dShift !== 'ALL') params.set('dShift', dShift)
    const newUrl = `${window.location.pathname}?${params.toString()}`
    const currUrl = `${window.location.pathname}${window.location.search}`
    if (newUrl !== currUrl) window.history.replaceState(null, '', newUrl)
  }, [tab, tMonth, tMachineNo, dDate, dShift, ready])

  // ── Reset เมื่อ filter เปลี่ยน ─────────────────────────────────────────
  useEffect(() => { setTApplied(false); setTRecords([]) }, [tMonth])
  useEffect(() => { setDApplied(false); setDRecords([]) }, [dDate, dShift])

  // ── Apply ─────────────────────────────────────────────────────────────
  const handleTrendApply = useCallback(async () => {
    if (!tMonth) return

    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl

    setTLoading(true)
    setRealError(null)
    try {
      const [y, m] = tMonth.split('-')
      const found = findSpec(tMachineNo)
      if (!found?.SpecOfflineID) throw new Error('Not Found SpecOfflineID For This Machine')

      const rows = await fetchData(

        {
          process: 'Frige',
          specId: found.SpecOfflineID,
          monthlyOrDaily: 'Monthly',   // ← เพิ่ม
          month: Number(m),   // ← เพิ่ม
          year: Number(y),   // ← เพิ่ม
          // ลบ startDate / endDate ออก (Frige Monthly ไม่ใช้)
        },
        ctrl.signal
      )
      // console.log('RAW rows:', rows)
      // console.log('rows[0] keys:', rows[0] ? Object.keys(rows[0]) : 'empty')
      // console.log('avg values:', rows.map(r => r.avg))
      // console.log('x1 values:', rows.map(r => r.x1))
      // console.log('rows[0] raw object:', JSON.stringify(rows[0]))
      // console.log('rows[1] raw object:', JSON.stringify(rows[1]))

      const mapped: TempRecord[] = rows
        .filter(row => row.avg !== null && row.avg !== undefined)
        .map((row, index) => {                    // ✅ เพิ่ม index
          const raw = String(row.dateTime)
          const [datePart, timePart] = raw.includes('T') ? raw.split('T') : raw.split(' ')
          const temp = Number(row.avg)
          return {
            id: row.id ?? index + 1,        // ✅ fallback ถ้า id เป็น null
            date: datePart.slice(0, 10),
            time: (timePart ?? '00:00:00').slice(0, 8),
            temp,
            judgement: (
              temp >= trendSpec.min && temp <= trendSpec.max ? 'OK' : 'NG'
            ) as TempJudgement,
          }
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))

      setTRecords(mapped)
      setTApplied(true)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setRealError(e instanceof Error ? e.message : 'Failed')
      }
    } finally {
      setTLoading(false)
    }
  }, [tMonth, tMachineNo, findSpec, fetchData, trendSpec])

  const handleDailyApply = useCallback(async () => {
    if (!dDate) return

    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl

    setDLoading(true)
    setRealError(null)
    try {
      const found = findSpec(dMachineNo)
      if (!found?.SpecOfflineID) throw new Error('ไม่พบ SpecOfflineID สำหรับเครื่องนี้')

      const rows = await fetchData(
        {
          process: 'Frige',
          specId: found.SpecOfflineID,
          monthlyOrDaily: 'Daily',
          startDate: dDate,          // YYYY-MM-DD
          endDate: dDate,            // วันเดียวกัน = Daily
          shift: dShift !== 'ALL' ? dShift : undefined,
        },
        ctrl.signal
      )

      // แทนที่ตรง mapped ใน handleDailyApply
      const dailySpec = found  // ใช้ found จาก findSpec(dMachineNo) ที่ดึงมาแล้ว

      const mapped: RefrigDailyRecord[] = rows
        .filter(row => row.avg !== null)
        .map((row, index) => {
          const raw = String(row.dateTime)
          const [datePart, timePart] = raw.includes('T') ? raw.split('T') : raw.split(' ')
          const temp = Number(row.avg)
          return {
            id: row.id ?? index + 1,
            date: datePart.slice(0, 10),
            time: (timePart ?? '00:00:00').slice(0, 8),
            shift: (row.shift ?? 'A') as DailyShift,
            temp,
            judge: (temp >= (dailySpec.MinVal ?? 0) && temp <= (dailySpec.MaxVal ?? 0)
              ? 'OK' : 'NG') as 'OK' | 'NG',
            mcNo: dMachineNo,
          }
        })
        .sort((a, b) => a.time.localeCompare(b.time))

      setDRecords(mapped)
      setDApplied(true)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setRealError(e instanceof Error ? e.message : 'Failed')
      }
    } finally {
      setDLoading(false)
    }
  }, [dDate, dShift, dMachineNo, findSpec, fetchData])



  // ── Auto-apply on rehydrate ────────────────────────────────────────────
  // WHY: รีเฟรชหน้า → URL มีข้อมูล → auto-apply ทันที
  useEffect(() => {
    if (!ready) return
    if (!specs.length) return
    if (!tMachineNo) return
    if (hasAutoApplied.current) return

    hasAutoApplied.current = true

    if (tMonth) handleTrendApply()
    if (dDate) handleDailyApply()

    return () => { abortRef.current?.abort() }
  }, [ready, specs.length, tMachineNo, handleTrendApply, handleDailyApply])

  // ── handleSettingsBack ─────────────────────────────────────────────────
  const handleSettingsBack = useCallback(() => {
    setShowSettings(false)
    refetchSpec()
  }, [refetchSpec])

  // ── Logout ────────────────────────────────────────────────────────────
  const handleLogout = useCallback(async () => {
    try {
      await fetch(`${config.apiServer}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include', // ✅ Browser จะแนบ httpOnly cookie ให้เอง
        headers: { 'Content-Type': 'application/json' }, // ✅ ลบ Authorization ออก
      })
    } catch { /* ignore */ }
    finally {
      sessionStorage.clear()
      router.replace('/login')
    }
  }, [router])

  // ── Trend CRUD ────────────────────────────────────────────────────────
  const handleSaved = useCallback((updated: TempRecord) => {
    setTRecords(prev => prev.map(r => r.id === updated.id ? updated : r))
    setEditRecord(null)
  }, [])

  const handleDeleteRow = useCallback(async (id: number) => {
    if (confirmDelId !== id) { setConfirmDelId(id); return }
    setDeletingId(id); setConfirmDelId(null)
    try {
      await new Promise(r => setTimeout(r, 300))
      setTRecords(prev => prev.filter(r => r.id !== id))
    } catch (e) { console.error('Delete failed:', e) }
    finally { setDeletingId(null) }
  }, [confirmDelId])

  const handleInsert = useCallback(async () => {
    if (!draftValid) return
    setInserting(true); setInsertError(null)
    try {
      await new Promise(r => setTimeout(r, 300))
      const newId = Math.max(0, ...tRecords.map(r => r.id)) + 1
      const newRec: TempRecord = {
        id: newId, date: draft.date, time: draft.time + ':00', temp: draftTempParsed,
        judgement: draftTempParsed >= trendSpec.min && draftTempParsed <= trendSpec.max ? 'OK' : 'NG',
      }
      setTRecords(prev => [...prev, newRec].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)))
      setDraft(EMPTY_DRAFT); setShowInsert(false)
    } catch (e) {
      setInsertError(e instanceof Error ? e.message : 'Insert failed')
    } finally { setInserting(false) }
  }, [draftValid, draft, draftTempParsed, tRecords, trendSpec])

  const handleDotClick = useCallback((id: number) => {
    if (!isAdmin || isReal) return
    const rec = tRecords.find(r => r.id === id)
    if (rec) setEditRecord(rec)
  }, [isAdmin, isReal, tRecords])

  const handleExport = useCallback(async () => {
    if (!tRecords.length) return
    setExporting(true)
    try { await exportTrendExcel(tRecords, trendSpec, tMonth) }
    catch (e) { console.error('Export failed:', e) }
    finally { setExporting(false) }
  }, [tRecords, trendSpec, tMonth])

  // ── Derived ───────────────────────────────────────────────────────────
  const tChartData = useMemo((): TrendChartPoint[] => tRecords.map(r => ({
    label: formatTrendLabel(r.date, r.time), temp: r.temp,
    status: getTempStatus(r.temp, trendSpec), rawDate: r.date, rawTime: r.time, id: r.id,
  })), [tRecords, trendSpec])

  const tDomain = useMemo((): [number, number] => {
    if (!tChartData.length) {
      // แก้: ใช้ trendSpec จริงแทน hard code
      const pad = (trendSpec.max - trendSpec.min) * 0.08 || 2
      return [trendSpec.min - pad, trendSpec.max + pad]
    }
    const temps = tChartData.map(d => d.temp)
    const mn = Math.min(trendSpec.min, ...temps)
    const mx = Math.max(trendSpec.max, ...temps)
    const pad = (mx - mn) * 0.08 || 2
    return [mn - pad, mx + pad]
  }, [tChartData, trendSpec])

  const tTickInterval = tChartData.length > 15 ? Math.ceil(tChartData.length / 15) - 1 : 0
  const tCountOk = tRecords.filter(r => getTempStatus(r.temp, trendSpec) === 'ok').length
  const tCountWarn = tRecords.filter(r => getTempStatus(r.temp, trendSpec) === 'warn').length
  const tCountOoc = tRecords.filter(r => getTempStatus(r.temp, trendSpec) === 'ooc').length

  const dChartData = useMemo(() => dRecords.map(r => ({
    label: fmtTime(r.time), temp: r.temp, time: r.time, shift: r.shift, judge: r.judge, id: r.id,
  })), [dRecords])

  const dDomain = useMemo((): [number, number] => {
    if (!dChartData.length) return [0, 1]
    const vals = dChartData.map(d => d.temp)
    const mn = Math.min(...vals)
    const mx = Math.max(...vals)
    const pad = Math.max((mx - mn) * 0.08, 1)
    return [Math.floor(mn - pad), Math.ceil(mx + pad)]
  }, [dChartData])

  const dAvg = useMemo(() => getAvgTemp(dRecords), [dRecords])
  const dOkCnt = dRecords.filter(r => r.judge === 'OK').length
  const dNgCnt = dRecords.filter(r => r.judge === 'NG').length
  const dTickInterval = dChartData.length > 30 ? Math.ceil(dChartData.length / 24) - 1 : 0
  const initials = user ? user.slice(0, 2).toUpperCase() : '??'

  if (!ready) return null

  const tabBtn = (active: boolean) => ({
    height: 32, padding: '0 16px',
    border: active ? '1px solid var(--accent-600)' : '1px solid var(--border-subtle)',
    borderRadius: 'var(--r-sm)',
    background: active ? 'var(--accent-600)' : 'var(--surface-0)',
    color: active ? '#fff' : 'var(--text-500)',
    fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', fontWeight: 700,
    cursor: 'pointer', transition: 'all 120ms ease-out', whiteSpace: 'nowrap' as const,
  })

  return (
    <div className={layoutStyles.root}>
      <div className={layoutStyles.bgGrid} />

      {/* TopBar */}
      <header className={topbarStyles.topBar}>
        <div className={topbarStyles.brand}>
          <button type="button" onClick={() => router.push('/offline')}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 30, height: 30, border: '1px solid var(--border-subtle)', borderRadius: 8, background: 'transparent', color: 'var(--text-400)', cursor: 'pointer' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
          </button>
          <span className={topbarStyles.brandName}>SPC System</span>
          <span className={topbarStyles.pageBreadcrumb}>/ Offline / Refrigerator</span>
        </div>
        <div className={topbarStyles.topRight}>
          <ThemeToggle />
          {isAdmin && (
            <button className={`${topbarStyles.dbToggle} ${isReal ? topbarStyles.dbToggleReal : ''}`} onClick={() => setIsReal(p => !p)}>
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

        {/* Tab switcher */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--border-subtle)', paddingBottom: 16 }}>
          <button style={tabBtn(tab === 'trend')} onClick={() => setTab('trend')}>Trend Chart</button>
          <button style={tabBtn(tab === 'daily')} onClick={() => setTab('daily')}>Daily Monitor</button>
          <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--text-300)', letterSpacing: '.04em' }}>
            {tMachineNo || dMachineNo || ''}
          </span>
        </div>

        {/* ════ TAB: TREND ════ */}
        {tab === 'trend' && (<>
          <section className={filterStyles.filterSection}>
            <div className={filterStyles.filterGrid} style={{ gridTemplateColumns: 'repeat(3, minmax(0,1fr))' }}>
              <div className={filterStyles.filterField}>
                <label className={filterStyles.filterLabel}>Month</label>
                <FilterSelect value={tMonth} options={trendMonths.map(m => ({ value: m, label: formatMonthDisplay(m) }))} onChange={v => setTMonth(v)} />
              </div>
              <div className={filterStyles.filterField}>
                <label className={filterStyles.filterLabel}>Machine No.</label>
                <FilterSelect
                  value={tMachineNo}
                  options={trendMachineOptions}
                  onChange={v => setTMachineNo(v)}
                />
              </div>
            </div>
            <div className={filterStyles.filterActions}>
              <button className={topbarStyles.btnSecondary} onClick={() => { setTApplied(false); setTRecords([]); setRealError(null) }}>Clear</button>
              <button className={topbarStyles.btnPrimary} onClick={handleTrendApply} disabled={tLoading || !tMonth}>
                {tLoading ? <><RefreshCw size={13} style={{ animation: 'spin .8s linear infinite' }} /> Loading…</> : 'Apply Filter'}
              </button>
            </div>
            {realError && <p className={filterStyles.errorMsg}>{realError}</p>}
          </section>

          {showTrendSkeleton
            ? <SkeletonSpecSection labels={['USL', 'UCL', 'CL', 'LCL', 'LSL', 'Avg']} kpiLabels={['OOC / Status', 'Warn']} />
            : tApplied && (
              <section className={specStyles.specSection}>
                <div className={specStyles.specCard}>
                  <div className={specStyles.specCardHeader}>
                    <span className={specStyles.specCardTitle}>Refrigerator Trend Chart</span>
                    <span className={specStyles.specCardMeta}>{specLoading ? 'Loading…' : isReal ? 'Real' : 'Fake'}</span>
                  </div>
                  <div className={specStyles.specCardProcess}>
                    <span className={specStyles.specProcessName}>{trendSpec.process}</span>
                    <span className={specStyles.specMachine}>{trendSpec.machineNo} · {trendSpec.model}</span>
                  </div>
                  <div className={specStyles.specLimitsTable}>
                    {[
                      { label: 'USL', value: trendSpec.max, color: '#be123c' },
                      { label: 'UCL', value: trendSpec.ucl, color: '#b45309' },
                      { label: 'CL', value: trendSpec.cl, color: '#059669' },
                      { label: 'LCL', value: trendSpec.lcl, color: '#b45309' },
                      { label: 'LSL', value: trendSpec.min, color: '#be123c' },
                      { label: 'Avg', value: tRecords.length > 0 ? tRecords.reduce((s, r) => s + r.temp, 0) / tRecords.length : null, color: 'var(--accent-600)' },
                    ].map(c => (
                      <div key={c.label} className={specStyles.specCell}>
                        <span className={specStyles.specCellLabel}>{c.label}</span>
                        <span className={specStyles.specCellValue} style={{ color: c.color }}>{c.value !== null ? Number(c.value).toFixed(1) : '---'}</span>
                      </div>
                    ))}
                  </div>
                  <div className={specStyles.specCardFooter}>
                    <div className={specStyles.specSampling}><span className={specStyles.specSamplingLabel}>Period:</span><span className={specStyles.specSamplingValue}>{formatMonthDisplay(tMonth)}</span></div>
                    <div className={specStyles.specUnitBadge}><span className={specStyles.specUnitLabel}>Unit:</span><span className={specStyles.specUnitValue}>{trendSpec.unit}</span></div>
                  </div>
                </div>
                <div className={specStyles.specCardSide}>
                  <div className={`${specStyles.specCard} ${specStyles.specCardKpi} ${tCountOoc > 0 ? specStyles.kpiNotCap : specStyles.kpiCapable}`} style={{ '--kpi-bg': tCountOoc > 0 ? 'rgba(220,38,38,.06)' : 'rgba(5,150,105,.06)' } as React.CSSProperties}>
                    <span className={specStyles.kpiLabel}>{tCountOoc > 0 ? 'OOC' : 'Status'}</span>
                    <span className={specStyles.kpiValue} style={{ color: tCountOoc > 0 ? '#dc2626' : '#059669' }}>{tRecords.length > 0 ? (tCountOoc > 0 ? tCountOoc : tCountOk) : '---'}</span>
                    <span className={specStyles.kpiSub} style={{ color: tCountOoc > 0 ? '#dc2626' : '#059669' }}>{tRecords.length === 0 ? 'No data' : tCountOoc > 0 ? 'Points OOC' : `${tCountOk} in spec`}</span>
                  </div>
                  <div className={`${specStyles.specCard} ${specStyles.specCardKpi} ${tCountWarn > 0 ? specStyles.kpiMarginal : specStyles.kpiDefault}`} style={{ '--kpi-bg': tCountWarn > 0 ? 'rgba(217,119,6,.06)' : 'transparent' } as React.CSSProperties}>
                    <span className={specStyles.kpiLabel}>Warn</span>
                    <span className={specStyles.kpiValue} style={{ color: tCountWarn > 0 ? '#d97706' : 'var(--text-300)' }}>{tRecords.length > 0 ? tCountWarn : '---'}</span>
                    <span className={specStyles.kpiSub} style={{ color: tCountWarn > 0 ? '#d97706' : 'var(--text-300)' }}>{tRecords.length === 0 ? 'No data' : tCountWarn > 0 ? 'Near limit' : 'All clear'}</span>
                  </div>
                </div>
              </section>
            )}

          {/* Chart + Table — ส่วนนี้ตัดออกให้กระชับ เนื้อหาเหมือนของเดิมทุกอย่าง เพิ่มแค่ handleSettingsBack */}
          {showTrendSkeleton ? <SkeletonChartSection variant="trend" /> : tApplied && tChartData.length > 0 && (
            <>
              <div className={chartStyles.chartSectionToolbar}>
                <div className={chartStyles.chartSectionMeta}>
                  <span className={chartStyles.chartSectionTitle}>Control Charts</span>
                  <span className={chartStyles.chartSectionSub}>{tChartData.length} records · {trendSpec.process} · {trendSpec.machineNo}</span>
                </div>
                <button type="button" onClick={handleExport} disabled={exporting || tRecords.length === 0}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 28, padding: '0 12px', border: '1px solid var(--border-default)', borderRadius: 6, fontFamily: 'var(--font-mono)', fontSize: 10, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', cursor: exporting ? 'wait' : 'pointer', background: exporting ? 'var(--accent-50)' : 'var(--surface-0)', color: exporting ? 'var(--accent-700)' : 'var(--text-500)', opacity: tRecords.length === 0 ? 0.38 : 1 }}>
                  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden><rect x="1" y="1" width="14" height="14" rx="2" fill="currentColor" fillOpacity=".12" /><rect x="1" y="1" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.2" /><path d="M4 5h8M4 8h8M4 11h8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeOpacity=".7" /><path d="M7 1v14" stroke="currentColor" strokeWidth="1.1" strokeOpacity=".4" /></svg>
                  <span>{exporting ? 'Exporting...' : 'Export to Excel'}</span>
                </button>
              </div>
              <div className={chartStyles.chartCard}>
                <div className={chartStyles.chartHeader}>
                  <h3 className={chartStyles.chartTitle}>Trend Chart : {formatMonthDisplay(tMonth)}</h3>
                  <div className={chartStyles.chartLegend}>
                    {!showTTable && ([
                      { color: colors.error, label: `USL ${trendSpec.max} / LSL ${trendSpec.min} ${trendSpec.unit}`, dashed: true },
                      { color: colors.warning, label: `UCL ${trendSpec.ucl} / LCL ${trendSpec.lcl} ${trendSpec.unit}`, dashed: true },
                      { color: colors.cl, label: `CL ${trendSpec.cl} ${trendSpec.unit}`, dashed: false },
                    ].map((item, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <span style={{ display: 'inline-block', width: 22, height: 0, borderTop: `${item.dashed ? '2px dashed' : '2px solid'} ${item.color}`, opacity: 0.9 }} />
                        <span style={{ fontSize: 10, color: 'var(--text-500)', fontFamily: 'var(--font-mono)', fontWeight: 600, whiteSpace: 'nowrap' }}>{item.label}</span>
                      </div>
                    )))}
                    <button className={chartStyles.tableToggleBtn} onClick={() => { setShowTTable(p => !p); setConfirmDelId(null) }} aria-pressed={showTTable}>
                      {showTTable ? 'Chart' : 'Table'}
                    </button>
                  </div>
                </div>
                {!showTTable ? (
                  <div className={chartStyles.chartWrap}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={tChartData} margin={{ top: 16, right: 56, left: 0, bottom: 80 }}>
                        <defs>
                          <linearGradient id="tGradRefrig" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={colors.accent} stopOpacity={0.15} />
                            <stop offset="100%" stopColor={colors.accent} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke={colors.grid} vertical={false} />
                        <XAxis dataKey="label" stroke={colors.axis} tick={{ fontSize: 10, dy: 10, dx: 14, fill: colors.axis }} tickLine={false} axisLine={{ stroke: colors.axis, strokeOpacity: 0.4 }} angle={40} textAnchor="start" interval={tTickInterval} height={80} />
                        <YAxis domain={tDomain} tick={{ fontSize: 11, fill: colors.axis }} tickLine={false} axisLine={false} tickFormatter={(v: number) => v.toFixed(1)} width={52} />
                        <Tooltip content={<TrendTooltip spec={trendSpec} />} cursor={{ stroke: colors.axis, strokeWidth: 1, strokeDasharray: '4 2', opacity: 0.5 }} />
                        <ReferenceLine y={trendSpec.max} stroke={colors.error} strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85} />
                        <ReferenceLine y={trendSpec.min} stroke={colors.error} strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85} />
                        <ReferenceLine y={trendSpec.ucl} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85} />
                        <ReferenceLine y={trendSpec.lcl} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85} />
                        <ReferenceLine y={trendSpec.cl} stroke={colors.cl} strokeWidth={1.5} strokeOpacity={0.6} />
                        <Area type="monotone" dataKey="temp" stroke="none" fill="url(#tGradRefrig)" dot={false} activeDot={false} legendType="none" isAnimationActive={tChartData.length < 200} />
                        <Line type="monotone" dataKey="temp" stroke={colors.accent} strokeWidth={2.5} strokeOpacity={0.95}
                          dot={(p: { cx?: number; cy?: number; payload?: TrendChartPoint }) => (
                            <TrendDot key={`tr-${p.payload?.id}`} {...p} isAdmin={isAdmin && !isReal} onDotClick={handleDotClick} />
                          )}
                          activeDot={false} isAnimationActive={tChartData.length < 200}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  // Table view — เหมือนของเดิมทุกอย่าง (ตัดให้กระชับ)
                  <div className={tableStyles.wrap}>
                    <div className={tableStyles.summary}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, flexWrap: 'wrap' }}>
                        <span className={tableStyles.summaryTotal}>{tRecords.length} records</span>
                        <span className={tableStyles.summarySep} />
                        {tCountOk > 0 && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryOk}`}><span className={tableStyles.summaryDot} style={{ background: '#059669' }} />{tCountOk} OK</span>}
                        {tCountWarn > 0 && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryWarn}`}><span className={tableStyles.summaryDot} style={{ background: '#d97706' }} />{tCountWarn} Warn</span>}
                        {tCountOoc > 0 && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryOoc}`}><span className={tableStyles.summaryDot} style={{ background: '#dc2626' }} />{tCountOoc} OOC</span>}
                      </div>
                      {isAdmin && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span className={tableStyles.hintCount}>{tRecords.length} rows</span>
                          <button className={`${tableStyles.insertBtn} ${showInsert ? tableStyles.insertBtnActive : ''}`} onClick={() => { setShowInsert(p => !p); setInsertError(null) }} type="button">
                            <Plus size={11} />{showInsert ? 'Cancel' : 'Insert Row'}
                          </button>
                        </div>
                      )}
                    </div>
                    <div className={tableStyles.scroll}>
                      <table className={tableStyles.table} style={{ tableLayout: 'fixed', width: 'max-content', minWidth: '100%' }}>
                        <colgroup>
                          <col style={{ width: 120 }} /><col style={{ width: 100 }} />
                          <col style={{ width: 110 }} /><col style={{ width: 110 }} />
                          {isAdmin && <col style={{ width: 190 }} />}
                        </colgroup>
                        <thead>
                          <tr>
                            <th className={tableStyles.th}>Date</th><th className={tableStyles.th}>Time</th>
                            <th className={`${tableStyles.th} ${tableStyles.thNum}`}>Temp ({trendSpec.unit})</th>
                            <th className={tableStyles.th}>Status</th>
                            {isAdmin && <th className={tableStyles.th}>Actions</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {tRecords.map((rec, i) => {
                            const st = getTempStatus(rec.temp, trendSpec)
                            const isDeleting = deletingId === rec.id; const isConfirm = confirmDelId === rec.id
                            return (
                              <tr key={rec.id} className={[tableStyles.row, i % 2 === 1 ? tableStyles.rowEven : '', st === 'ooc' ? tableStyles.rowOoc : '', st === 'warn' ? tableStyles.rowWarn : ''].filter(Boolean).join(' ')} onClick={() => setConfirmDelId(null)} onDoubleClick={() => isAdmin && !isReal && setEditRecord(rec)}>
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
                                      <button className={`${tableStyles.deleteBtn} ${isConfirm ? tableStyles.deleteBtnConfirm : ''}`} onClick={() => handleDeleteRow(rec.id)} disabled={isDeleting} type="button">
                                        {isDeleting ? '...' : isConfirm ? 'Confirm' : 'Delete'}
                                      </button>
                                      {isConfirm && <button className={tableStyles.cancelBtn} onClick={() => setConfirmDelId(null)} type="button">Cancel</button>}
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
                          <div className={tableStyles.insertField} style={{ width: 148, flex: 'none' }}><label className={tableStyles.insertLabel}>Date</label><DateInput value={draft.date} onChange={v => setDraft(p => ({ ...p, date: v }))} /></div>
                          <div className={tableStyles.insertField} style={{ width: 112, flex: 'none' }}><label className={tableStyles.insertLabel}>Time</label><TimeInput value={draft.time} onChange={v => setDraft(p => ({ ...p, time: v }))} /></div>
                          <div className={tableStyles.insertField} style={{ width: 120, flex: 'none' }}>
                            <label className={tableStyles.insertLabel}>Temp ({trendSpec.unit})</label>
                            <input type="number" step="0.01" placeholder="0.00" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={draft.temp} onChange={e => setDraft(p => ({ ...p, temp: e.target.value }))} />
                          </div>
                          <div className={tableStyles.insertField} style={{ width: 90, flex: 'none' }}>
                            <label className={tableStyles.insertLabel}>Status</label>
                            <div className={tableStyles.insertPreview} style={{ color: draftStatus ? STATUS_COLOR[draftStatus] : 'var(--text-300)' }}>{draftStatus ? draftStatus.toUpperCase() : '—'}</div>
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
          {tApplied && tChartData.length === 0 && !tLoading && (
            <div className={layoutStyles.emptyState}><p>No records found for {formatMonthDisplay(tMonth)}.</p></div>
          )}
        </>)}

        {/* ════ TAB: DAILY ════ */}
        {tab === 'daily' && (<>
          <section className={filterStyles.filterSection}>
            <div className={filterStyles.filterGrid} style={{ gridTemplateColumns: 'repeat(3, minmax(0,1fr))' }}>
              <div className={filterStyles.filterField}>
                <label className={filterStyles.filterLabel}>Date</label>
                <DateInput value={dDate} onChange={v => setDDate(v)} />
              </div>
              <div className={filterStyles.filterField}>
                <label className={filterStyles.filterLabel}>Machine No.</label>
                <FilterSelect
                  value={dMachineNo}
                  options={specs.map(s => ({ value: s.Machine, label: s.Machine }))}
                  onChange={v => setDMachineNo(v)}
                />
              </div>
              <div className={filterStyles.filterField}>
                <label className={filterStyles.filterLabel}>Shift</label>
                <FilterSelect value={dShift} options={[{ value: 'ALL', label: 'All Shifts' }, { value: 'A', label: 'Shift A  (07:00 – 14:59)' }, { value: 'B', label: 'Shift B  (15:00 – 22:59)' }, { value: 'C', label: 'Shift C  (23:00 – 06:59)' }]} onChange={v => setDShift(v as DailyShift | 'ALL')} />
              </div>
            </div>
            <div className={filterStyles.filterActions}>
              <button className={topbarStyles.btnSecondary} onClick={() => { setDApplied(false); setDRecords([]) }}>Clear</button>
              <button className={topbarStyles.btnPrimary} onClick={handleDailyApply} disabled={dLoading || !dDate}>
                {dLoading ? <><RefreshCw size={13} style={{ animation: 'spin .8s linear infinite' }} /> Loading…</> : 'Apply Filter'}
              </button>
            </div>
          </section>

          {/* Daily Spec+Chart — เหมือนของเดิมทุกอย่าง ไม่มีการเปลี่ยนแปลง */}
          {showDailySkeleton ? (
            <><SkeletonSpecSection labels={['Spec Max', 'UCL', 'CL', 'LCL', 'Spec Min', 'Avg']} kpiLabels={['Avg Temp', 'NG / OK']} /><SkeletonChartSection variant="trend" /></>
          ) : dApplied && (<>
            <section className={specStyles.specSection}>
              <div className={specStyles.specCard}>
                <div className={specStyles.specCardHeader}>
                  <span className={specStyles.specCardTitle}>Daily Temperature Monitor</span>
                  <span className={specStyles.specCardMeta}>{fmtDate(dDate)}</span>
                </div>
                <div className={specStyles.specCardProcess}>
                  <span className={specStyles.specProcessName}>Refrigerator — {REFRIG_DAILY_SPEC.machineNo}</span>
                  <span className={specStyles.specMachine}>5-min interval · {dShift === 'ALL' ? 'All Shifts' : `Shift ${dShift}`}</span>
                </div>
                <div className={specStyles.specLimitsTable}>
                  {[
                    { label: 'Spec-Max', value: REFRIG_DAILY_SPEC.specMax, color: '#be123c' },
                    { label: 'UCL', value: REFRIG_DAILY_SPEC.upperControl, color: '#b45309' },
                    { label: 'CL', value: REFRIG_DAILY_SPEC.control, color: '#059669' },
                    { label: 'LCL', value: REFRIG_DAILY_SPEC.lowerControl, color: '#b45309' },
                    { label: 'Spec-Min', value: REFRIG_DAILY_SPEC.specMin, color: '#be123c' },
                    { label: 'Avg', value: dRecords.length > 0 ? dAvg : null, color: 'var(--accent-600)' },
                  ].map(c => (
                    <div key={c.label} className={specStyles.specCell}>
                      <span className={specStyles.specCellLabel}>{c.label}</span>
                      <span className={specStyles.specCellValue} style={{ color: c.color }}>{c.value !== null ? Number(c.value).toFixed(2) : '---'}</span>
                    </div>
                  ))}
                </div>
                <div className={specStyles.specCardFooter}>
                  <div className={specStyles.specSampling}><span className={specStyles.specSamplingLabel}>Records:</span><span className={specStyles.specSamplingValue}>{dRecords.length} pts</span></div>
                  <div className={specStyles.specUnitBadge}><span className={specStyles.specUnitLabel}>Unit:</span><span className={specStyles.specUnitValue}>{REFRIG_DAILY_SPEC.unit}</span></div>
                </div>
              </div>
              <div className={specStyles.specCardSide}>
                <div className={`${specStyles.specCard} ${specStyles.specCardKpi} ${dNgCnt > 0 ? specStyles.kpiNotCap : specStyles.kpiCapable}`} style={{ '--kpi-bg': dNgCnt > 0 ? 'rgba(220,38,38,.06)' : 'rgba(5,150,105,.06)' } as React.CSSProperties}>
                  <span className={specStyles.kpiLabel}>Avg Temp</span>
                  <span className={specStyles.kpiValue} style={{ fontSize: '1.5rem', color: dNgCnt > 0 ? '#dc2626' : '#059669' }}>{dRecords.length > 0 ? dAvg.toFixed(2) : '---'}</span>
                  <span className={specStyles.kpiSub} style={{ color: dNgCnt > 0 ? '#dc2626' : '#059669' }}>{REFRIG_DAILY_SPEC.unit}</span>
                </div>
                <div className={`${specStyles.specCard} ${specStyles.specCardKpi} ${dNgCnt > 0 ? specStyles.kpiNotCap : specStyles.kpiCapable}`} style={{ '--kpi-bg': dNgCnt > 0 ? 'rgba(220,38,38,.06)' : 'rgba(5,150,105,.06)' } as React.CSSProperties}>
                  <span className={specStyles.kpiLabel}>{dNgCnt > 0 ? 'NG' : 'OK'}</span>
                  <span className={specStyles.kpiValue} style={{ color: dNgCnt > 0 ? '#dc2626' : '#059669' }}>{dNgCnt > 0 ? dNgCnt : dOkCnt}</span>
                  <span className={specStyles.kpiSub} style={{ color: dNgCnt > 0 ? '#dc2626' : '#059669' }}>{dNgCnt > 0 ? 'Out of spec' : 'All in spec'}</span>
                </div>
              </div>
            </section>

            {dChartData.length > 0 && (
              <section className={chartStyles.chartSection}>
                <div className={chartStyles.chartSectionToolbar}>
                  <div className={chartStyles.chartSectionMeta}>
                    <span className={chartStyles.chartSectionTitle}>Daily Temperature Chart</span>
                    <span className={chartStyles.chartSectionSub}>{dChartData.length} points · {fmtDate(dDate)} · {dShift === 'ALL' ? 'All Shifts' : `Shift ${dShift}`}</span>
                  </div>
                </div>
                <div className={chartStyles.chartCard}>
                  <div className={chartStyles.chartHeader}>
                    <h3 className={chartStyles.chartTitle}>Temperature Monitoring</h3>
                    <div className={chartStyles.chartLegend}>
                      {[{ color: '#2563eb', label: 'Shift A' }, { color: '#7c3aed', label: 'Shift B' }, { color: '#0891b2', label: 'Shift C' }].map((s, i) => (
                        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          <span style={{ width: 8, height: 8, borderRadius: '50%', background: s.color, flexShrink: 0 }} />
                          <span style={{ fontSize: 10, color: 'var(--text-400)', fontFamily: 'var(--font-sans)', fontWeight: 600 }}>{s.label}</span>
                        </div>
                      ))}
                      <div style={{ width: 1, height: 12, background: 'var(--border-subtle)', margin: '0 4px' }} />
                      {[
                        { color: colors.error, label: `Spec ${REFRIG_DAILY_SPEC.specMax} / ${REFRIG_DAILY_SPEC.specMin} ${REFRIG_DAILY_SPEC.unit}`, dash: true },
                        { color: colors.warning, label: `UCL ${REFRIG_DAILY_SPEC.upperControl} / LCL ${REFRIG_DAILY_SPEC.lowerControl} ${REFRIG_DAILY_SPEC.unit}`, dash: true },
                        { color: '#16a34a', label: `CL ${REFRIG_DAILY_SPEC.control} ${REFRIG_DAILY_SPEC.unit}`, dash: false },
                      ].map((item, i) => (
                        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          <span style={{ display: 'inline-block', width: 18, height: 0, borderTop: `2px ${item.dash ? 'dashed' : 'solid'} ${item.color}`, opacity: 0.9 }} />
                          <span style={{ fontSize: 10, color: 'var(--text-400)', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>{item.label}</span>
                        </div>
                      ))}
                      <button className={chartStyles.tableToggleBtn} onClick={() => setShowDailyTable(p => !p)} aria-pressed={showDailyTable}>
                        {showDailyTable ? 'Chart' : 'Table'}
                      </button>
                    </div>
                  </div>

                  {showDailyTable ? (
                    <div className={tableStyles.wrap}>
                      <div className={tableStyles.summary}>
                        <span className={tableStyles.summaryTotal}>{dRecords.length} records</span>
                        <span className={tableStyles.summarySep} />
                        {dOkCnt > 0 && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryOk}`}><span className={tableStyles.summaryDot} style={{ background: '#059669' }} />{dOkCnt} OK</span>}
                        {dNgCnt > 0 && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryOoc}`}><span className={tableStyles.summaryDot} style={{ background: '#dc2626' }} />{dNgCnt} NG</span>}
                      </div>
                      <div className={tableStyles.scroll}>
                        <table className={tableStyles.table} style={{ tableLayout: 'fixed', width: '100%' }}>
                          <thead>
                            <tr>
                              <th className={tableStyles.th} style={{ width: 110 }}>Date</th>
                              <th className={tableStyles.th} style={{ width: 80 }}>Time</th>
                              <th className={tableStyles.th} style={{ width: 80 }}>Shift</th>
                              <th className={`${tableStyles.th} ${tableStyles.thNum}`} style={{ width: 120 }}>Temp (°C)</th>
                              <th className={tableStyles.th} style={{ width: 90 }}>Judge</th>
                              <th className={tableStyles.th} style={{ width: 110 }}>MC No</th>
                            </tr>
                          </thead>
                          <tbody>
                            {dRecords.map((r, i) => {
                              const shiftColor: Record<string, string> = { A: '#2563eb', B: '#7c3aed', C: '#0891b2' }
                              return (
                                <tr key={r.id} className={`${tableStyles.row} ${i % 2 === 1 ? tableStyles.rowEven : ''} ${r.judge === 'NG' ? tableStyles.rowOoc : ''}`}>
                                  <td className={`${tableStyles.td} ${tableStyles.tdMono}`}>{fmtDate(r.date)}</td>
                                  <td className={`${tableStyles.td} ${tableStyles.tdMono}`}>{fmtTime(r.time)}</td>
                                  <td className={tableStyles.td}><span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', fontWeight: 700, color: shiftColor[r.shift] }}>{r.shift}</span></td>
                                  <td className={`${tableStyles.td} ${tableStyles.tdNum} ${tableStyles.tdMono} ${tableStyles.tdPrimary}`}>{r.temp.toFixed(2)}</td>
                                  <td className={tableStyles.td}>
                                    <span className={`${tableStyles.statusBadge} ${r.judge === 'OK' ? tableStyles.status_ok : tableStyles.status_ooc}`}>
                                      <span className={tableStyles.statusDot} style={{ background: r.judge === 'OK' ? '#059669' : '#dc2626' }} />{r.judge}
                                    </span>
                                  </td>
                                  <td className={`${tableStyles.td} ${tableStyles.tdMono}`}>{r.mcNo}</td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className={chartStyles.chartWrap}>
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={dChartData} margin={{ top: 16, right: 24, left: 0, bottom: 40 }}>
                          <defs>
                            <linearGradient id="dGradRefrig" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={colors.accent} stopOpacity={0.12} />
                              <stop offset="100%" stopColor={colors.accent} stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid stroke={colors.grid} vertical={false} />
                          <XAxis dataKey="label" stroke={colors.axis} tick={{ fontSize: 9, dy: 8, fill: colors.axis }} tickLine={false} axisLine={{ stroke: colors.axis, strokeOpacity: 0.4 }} interval={dTickInterval} height={40} />
                          <YAxis domain={dDomain} tick={{ fontSize: 11, fill: colors.axis }} tickLine={false} axisLine={false} tickFormatter={(v: number) => v.toFixed(1)} width={56} />
                          <Tooltip content={<DailyTooltip />} cursor={{ stroke: colors.axis, strokeWidth: 1, strokeDasharray: '4 2', opacity: 0.5 }} />
                          <ReferenceLine y={REFRIG_DAILY_SPEC.specMax} stroke={colors.error} strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85} />
                          <ReferenceLine y={REFRIG_DAILY_SPEC.specMin} stroke={colors.error} strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85} />
                          <ReferenceLine y={REFRIG_DAILY_SPEC.upperControl} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85} />
                          <ReferenceLine y={REFRIG_DAILY_SPEC.lowerControl} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85} />
                          <ReferenceLine y={REFRIG_DAILY_SPEC.control} stroke="#16a34a" strokeWidth={1.5} strokeOpacity={0.6} />
                          <Area type="monotone" dataKey="temp" stroke="none" fill="url(#dGradRefrig)" dot={false} activeDot={false} legendType="none" isAnimationActive={false} />
                          <Line type="monotone" dataKey="temp" stroke={colors.accent} strokeWidth={1.5} strokeOpacity={0.9}
                            dot={(p: { cx?: number; cy?: number; payload?: DailyDotPayload }) => (
                              <DailyDot key={`d-${p.payload?.time}`} {...p} isAdmin={isAdmin}
                                onDotClick={id => { const rec = dRecords.find(r => r.id === id); if (rec) setEditDailyRecord(rec) }}
                              />
                            )}
                            activeDot={false} isAnimationActive={false}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </section>
            )}
            {dApplied && dChartData.length === 0 && !dLoading && (
              <div className={layoutStyles.emptyState}><p>No records found for {fmtDate(dDate)}{dShift !== 'ALL' ? ` Shift ${dShift}` : ''}</p></div>
            )}
          </>)}
        </>)}

      </main>

      {editRecord && (
        <TempEditModal record={editRecord} spec={trendSpec} onClose={() => setEditRecord(null)} onSaved={handleSaved}
          onDelete={(id: number) => { setTRecords(prev => prev.filter(r => r.id !== id)); setEditRecord(null) }} />
      )}

      {showSettings && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'var(--surface-0)' }}>
          {/* WHY: ส่ง onBack={handleSettingsBack} แทน () => setShowSettings(false) */}
          <SettingOfflinePage process="Frige" onBack={handleSettingsBack} />
        </div>
      )}

      {editDailyRecord && (
        <DailyEditModal record={editDailyRecord} spec={REFRIG_DAILY_SPEC} onClose={() => setEditDailyRecord(null)}
          onSaved={updated => { setDRecords(prev => prev.map(r => r.id === updated.id ? updated : r)); setEditDailyRecord(null) }}
          onDelete={id => { setDRecords(prev => prev.filter(r => r.id !== id)); setEditDailyRecord(null) }}
        />
      )}
    </div>
  )
}