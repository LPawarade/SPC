'use client'
//CL = (I_Max + I_Min) / 2 = (0.022 + 0.012) / 2 = 0.017
// WeightPage.tsx — SPC System / Offline / Weight Amount
// เพิ่ม: URL sync (รีเฟรชแล้วไม่หาย) + handleSettingsBack (spec update ทันที)
// [MIGRATED] ใช้ shared utilities แทน duplicated code

import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Database, Settings, RefreshCw, Plus } from 'lucide-react'
import {
  LineChart, Line, YAxis, XAxis, CartesianGrid,
  Tooltip, ReferenceLine, ResponsiveContainer, Area,
} from 'recharts'
import ThemeToggle from '@/app/components/ThemeToggle'
import { useTheme } from '@/app/context/ThemeContext'
import FilterSelect from '@/app/components/FilterSelect'
import DateInput from '@/app/components/DateInput'
import TimeInput from '@/app/components/TimeInput'
import WeightEditModal from './WeightEditModal'
import { SkeletonSpecSection, SkeletonChartSection } from '@/app/components/SkeletonDashboard'
import {
  computeWeightCpk,
  deriveShift,
  type WeightRecord, type WeightShift, type WeightJudgement, type WeightSpec,
} from '@/app/lib/offlineTypes'
import { useChartColors } from '@/app/lib/inlineHelpers'
// ── [MIGRATED] shared utilities ───────────────────────────────────────────
import {
  fmtDate, fmtTime, formatMonthDisplay, getLast12Months,
  formatChartLabel, readParam, syncUrl,
} from '@/app/lib/offlineUtils'
import {
  excelFill, excelFont,
  writeReportHeader, writeMetaRows, writeColumnHeaders,
  getRowBgArgb, getStatusArgb, downloadWorkbook,
} from '@/app/lib/excelBuilder'
import { OfflineDot } from '@/app/components/OfflineDot'
// ─────────────────────────────────────────────────────────────────────────
import layoutStyles from '../styles/layout.module.css'
import topbarStyles from '../styles/topbar.module.css'
import filterStyles from '../styles/filter.module.css'
import specStyles from '@/app/components/styles/spec.module.css'
import chartStyles from '../styles/chart.module.css'
import tableStyles from '../styles/table.module.css'
import config from '@/config'
import SettingOfflinePage from '@/app/components/SettingOfflinePage'
import { useOfflineSpec } from '@/app/lib/useOfflineSpec'
import { useOfflineData } from '@/app/lib/useOfflineData'
import { insertOfflineRow } from '@/app/lib/api'

// ── Types ─────────────────────────────────────────────────────────────────
type SPCStatus = 'ok' | 'warn' | 'ooc'
type ParameterKey = 'adhesive' | 'oil'

interface IChartPoint {
  label: string; value: number; mr: number
  status: SPCStatus; mrStatus: SPCStatus
  rawDate: string; rawTime: string
  shift: WeightShift; lot: string; smpl: string; id: number
}

interface InsertDraft {
  date: string; time: string; shift: WeightShift | ''
  value: string; lot: string
  head: string
  x1: string; x2: string; x3: string; x4: string; x5: string
}
const EMPTY_DRAFT: InsertDraft = { date: '', time: '', shift: '', value: '', lot: '', head: 'A', x1: '', x2: '', x3: '', x4: '', x5: '' }

const SHIFT_COLOR: Record<WeightShift, string> = { A: '#0284c7', B: '#7c3aed', C: '#0f766e' }
const STATUS_COLOR: Record<SPCStatus, string> = { ok: '#059669', warn: '#d97706', ooc: '#dc2626' }

// ── Status helpers (process-specific — ยังอยู่ใน page) ───────────────────
// WHY: Logic ต้องตรงกับ Inline getXBarStatus:
//   ooc  = เกิน Spec limits (drawingMax / drawingMin)
//   warn = เกิน Control limits (UCL / LCL) แต่ยังอยู่ใน Spec
//   ok   = อยู่ภายใน Control limits
// ของเดิม: val > ucl return 'ooc' ซึ่งผิด → ทำให้จุดในโซนเหลืองกลับแสดงเป็นสีแดง
function getIStatus(val: number, s: WeightSpec): SPCStatus {
  if (val > s.drawingMax || val < s.drawingMin) return 'ooc'
  if (s.ucl != null && s.lcl != null) {
    if (val > s.ucl || val < s.lcl) return 'warn'
  }
  return 'ok'
}
function getMRStatus(mr: number, s: WeightSpec): SPCStatus {
  if (mr > s.mrUcl) return 'ooc'
  if (mr > s.mrUcl * 0.8) return 'warn'
  return 'ok'
}

// ── Excel export ──────────────────────────────────────────────────────────
async function exportWeightExcel(
  records: WeightRecord[], spec: WeightSpec,
  cpk: number, avgI: number, avgMR: number,
  month: string, shift: string,
) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'SPC System'; wb.created = new Date()
  const ws = wb.addWorksheet('I-MR Report', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true },
    views: [{ state: 'normal', showGridLines: false }],
  })
  ws.columns = [
    { width: 12 }, { width: 8 }, { width: 10 }, { width: 10 }, { width: 12 },
    { width: 10 }, { width: 10 }, { width: 12 }, { width: 10 },
  ]

  // [MIGRATED] writeReportHeader แทน manual merge+style
  writeReportHeader(ws, `I-MR CONTROL CHART -- ${spec.parameter.toUpperCase()}`, 'I')

  // [MIGRATED] writeMetaRows แทน manual forEach (col A/B rows 2-9)
  writeMetaRows(ws, [
    ['Product', spec.product],
    ['Parameter', spec.parameter],
    ['Model', spec.model],
    ['MC No', spec.mcNo],
    ['Period', formatMonthDisplay(month)],
    ['Shift', shift || 'All'],
    ['Sampling', spec.frequency],
    ['UCL', String(spec.ucl)],
  ])
  // WHY: WeightPage มี metadata มากกว่า 8 rows — กลุ่มที่ 2 เขียน col E/F
  const metaRight: [string, string | number][] = [
    ['CL', spec.cl ?? '—'],
    ['LCL', spec.lcl ?? '—'],
    ['MR-UCL', spec.mrUcl],
    ['MR-CL', spec.mrCl],
    ['CPK', cpk.toFixed(2)],
    ['Avg I', avgI.toFixed(3)],
    ['Avg MR', avgMR.toFixed(3)],
  ]
  metaRight.forEach(([label, value], i) => {
    const row = ws.getRow(i + 2)
    row.getCell(5).value = label
    row.getCell(5).font = excelFont('FF64748B', true)
    row.getCell(6).value = value
    row.getCell(6).font = excelFont('FF0F172A')
    row.height = 16
  })

  // [MIGRATED] writeColumnHeaders แทน manual forEach
  writeColumnHeaders(ws, ['Date', 'Shift', 'Time', 'MR', 'Lot', 'smpl', 'Value', 'Judge', 'Status'])

  records.forEach((rec, idx) => {
    const st = getIStatus(rec.value, spec)
    const rNum = idx + 12
    const row = ws.getRow(rNum)
    row.height = 15
    // [MIGRATED] getRowBgArgb / getStatusArgb / excelFill / excelFont
    const bg = getRowBgArgb(st, idx)
    const vals = [rec.date, rec.shift, rec.time, rec.mr, rec.lot, rec.smpl, rec.value, rec.judgement, st.toUpperCase()]
    vals.forEach((v, i) => {
      const cell = ws.getCell(rNum, i + 1)
      cell.value = v
      cell.fill = excelFill(bg)
      cell.font = excelFont(i === 8 ? getStatusArgb(st) : 'FF0F172A', i === 8)
      cell.alignment = { horizontal: i >= 3 ? 'center' : 'left', vertical: 'middle' }
      if (i === 3 || i === 6) cell.numFmt = '0.000'
    })
  })

  // [MIGRATED] downloadWorkbook แทน manual blob + anchor click
  const fileNamePrefix = spec.parameter.replace(/\s+/g, '')
  await downloadWorkbook(wb, `${fileNamePrefix}_${month}_${shift || 'ALL'}.xlsx`)
}

// ── Tooltips (process-specific — ยังอยู่ใน page) ─────────────────────────
function ITooltip({ active, payload, spec }: { active?: boolean; payload?: Array<{ payload: IChartPoint }>; spec?: WeightSpec }) {
  if (!active || !payload?.length || !spec) return null
  const d = payload[0].payload
  const isOoc = d.status === 'ooc'; const isWarn = d.status === 'warn'
  return (
    <div style={{ background: 'var(--surface-0)', border: `1px solid ${isOoc ? '#fca5a5' : 'var(--border-default)'}`, borderRadius: 8, padding: '10px 14px', fontSize: 12, fontFamily: 'var(--font-mono)', boxShadow: '0 8px 24px rgba(0,0,0,.14)', minWidth: 180 }}>
      {(isOoc || isWarn) && <div style={{ background: isOoc ? '#dc2626' : '#d97706', color: '#fff', fontSize: 9, fontWeight: 800, letterSpacing: '.12em', padding: '2px 7px', borderRadius: 4, display: 'inline-block', marginBottom: 7 }}>{isOoc ? 'OUT OF CONTROL' : 'WARNING'}</div>}
      <div style={{ fontWeight: 700, fontSize: 11, color: 'var(--text-700)', marginBottom: 2 }}>{d.rawDate} {d.rawTime}</div>
      <div style={{ fontSize: 10, color: 'var(--text-400)', marginBottom: 8 }}>Shift <span style={{ color: SHIFT_COLOR[d.shift], fontWeight: 700 }}>{d.shift}</span>&nbsp;·&nbsp;{d.lot}&nbsp;·&nbsp;{d.smpl}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: '1px solid var(--border-default)', paddingTop: 6, marginBottom: 6 }}>
        <span style={{ fontSize: 11, color: 'var(--text-500)', fontWeight: 600 }}>Value</span>
        <span style={{ fontSize: 22, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: isOoc ? '#dc2626' : isWarn ? '#d97706' : '#059669' }}>{d.value.toFixed(3)}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 10 }}>
        {([{ label: 'I-Max', val: spec.ucl, color: '#b45309' }, { label: 'CL', val: spec.cl, color: '#16a34a' }, { label: 'I-Min', val: spec.lcl, color: '#b45309' }] as const).map(r => (
          <div key={r.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
            <span style={{ color: r.color, fontWeight: 700 }}>{r.label}</span>
            <span style={{ color: 'var(--text-400)', fontVariantNumeric: 'tabular-nums' }}>{r.val != null ? r.val.toFixed(3) : '---'}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function MRTooltip({ active, payload, spec }: { active?: boolean; payload?: Array<{ payload: IChartPoint }>; spec?: WeightSpec }) {
  if (!active || !payload?.length || !spec) return null
  const d = payload[0].payload
  const isOoc = d.mrStatus === 'ooc'
  return (
    <div style={{ background: 'var(--surface-0)', border: `1px solid ${isOoc ? '#fca5a5' : 'var(--border-default)'}`, borderRadius: 8, padding: '10px 14px', fontSize: 12, fontFamily: 'var(--font-mono)', boxShadow: '0 8px 24px rgba(0,0,0,.12)', minWidth: 160 }}>
      {isOoc && <div style={{ background: '#dc2626', color: '#fff', fontSize: 9, fontWeight: 800, letterSpacing: '.12em', padding: '2px 7px', borderRadius: 4, display: 'inline-block', marginBottom: 7 }}>OOC</div>}
      <div style={{ fontWeight: 700, fontSize: 11, color: 'var(--text-700)', marginBottom: 8 }}>{d.rawDate} {d.rawTime}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border-default)', paddingTop: 6 }}>
        <span style={{ fontSize: 11, color: 'var(--text-400)' }}>MR</span>
        <span style={{ color: isOoc ? '#dc2626' : '#059669', fontWeight: 800, fontVariantNumeric: 'tabular-nums', fontSize: 14 }}>{d.mr.toFixed(3)}</span>
      </div>
      <div style={{ color: 'var(--text-300)', fontSize: 10, marginTop: 6 }}>MR-Max: {spec.mrUcl.toFixed(3)}&nbsp;&nbsp;MR-CL: {spec.mrCl.toFixed(3)}</div>
    </div>
  )
}

// ══════════════════════════════════════════════════════════════════════════
export default function WeightPage() {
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
  const [showTable, setShowTable] = useState(false)
  const [editRecord, setEditRecord] = useState<WeightRecord | null>(null)
  const [exporting, setExporting] = useState(false)
  const [showInsert, setShowInsert] = useState(false)
  const [draft, setDraft] = useState<InsertDraft>(EMPTY_DRAFT)
  const [inserting, setInserting] = useState(false)
  const [insertError, setInsertError] = useState<string | null>(null)
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [applied, setApplied] = useState(false)
  const [loading, setLoading] = useState(false)
  const [records, setRecords] = useState<WeightRecord[]>([])
  const abortRef = useRef<AbortController | null>(null)

  // WHY: Guard to prevent filteredSpecs effect from overwriting URL-restored machineNo on first mount.
  const hasMountedFiltersRef = useRef(false)
  const hasMountedRef = useRef(false)

  // WHY: We use an explicit 'applied' URL flag to track if the user ever clicked the apply button.
  // We MUST read this during the client-side render phase (not useState initializer) because
  // useState initializer runs on the server during SSR (where window is undefined) and React 
  // preserves that false value during client hydration.
  const initialUrlHadAppliedRef = useRef<boolean>(false)
  if (typeof window !== 'undefined' && !hasMountedRef.current) {
    // This runs exactly once on the client before any useEffects (including syncUrl) fire.
    initialUrlHadAppliedRef.current = readParam('applied') === 'true'
  }

  // Mark as mounted after first render cycle
  useEffect(() => {
    hasMountedRef.current = true
  }, [])

  // WHY: แยก year กับ month แทน single month string เหมือน Refrigerator
  // เพื่อให้ user เลือก year ก่อนแล้วค่อยเลือก month ในปีนั้น
  const [tYear, setTYear] = useState<string>(() => readParam('tYear', String(new Date().getFullYear())))
  const [tMonth, setTMonth] = useState<string>(() => readParam('tMonth'))
  const [parameter, setParameter] = useState<ParameterKey>(() => readParam('parameter', 'adhesive') as ParameterKey)
  const [machineNo, setMachineNo] = useState<string>(() => readParam('machineNo'))
  const [head, setHead] = useState<'ALL' | 'A' | 'B'>(() => readParam('head', 'ALL') as 'ALL' | 'A' | 'B')

  // ── derived ───────────────────────────────────────────────────────────
  const isOil = parameter === 'oil'
  const isAdmin = role === 'admin'

  // ── custom hooks ──────────────────────────────────────────────────────
  // WHY: specProcess ต้องตรงกับ DB — Oil หรือ Adh (ไม่ใช่ 'Weight' อีกต่อไป)
  const specProcess = isOil ? 'Oil' : 'Adh'
  const {
    findSpec,
    loading: specLoading,
    refetchSpec,
    specs,
    filteredSpecs,
    typeOptions,
    modelOptions,
    selectedTypeId,
    setSelectedTypeId,
    selectedModel,
    setSelectedModel,
  } = useOfflineSpec(specProcess)
  const { fetchData } = useOfflineData()

  // ── useMemo ───────────────────────────────────────────────────────────
  const spec = useMemo((): WeightSpec => {
    const found = findSpec(machineNo)

    // WHY: Weight/Adh DB ไม่มี CL column → คำนวณจาก I_Max + I_Min แทน
    const computedCl = (found?.I_Max != null && found?.I_Min != null)
      ? (found.I_Max + found.I_Min) / 2
      : null

    return {
      product: found?.ProcessName ?? (isOil ? 'Oil Amount' : 'Adhesive Amount'),
      parameter: found?.ProcessName ?? '',
      model: found?.ModelCoreName ?? '',
      mcNo: machineNo ?? '',
      drawingMax: found?.MaxVal ?? 0,
      drawingAvg: computedCl ?? 0,
      drawingMin: found?.MinVal ?? 0,
      ucl: found?.I_Max ?? null,
      cl: computedCl,          // ← แก้ตรงนี้
      lcl: found?.I_Min ?? null,
      mrUcl: found?.MR_Max ?? 0,
      mrCl: found?.MR_Min ?? 0,
      unit: found?.Unit ?? 'mg',
      frequency: found?.Frequency ?? '',
    }
  }, [findSpec, machineNo])

  // WHY: availableYears ให้เลือกปี — ใช้ pattern เดียวกับ Refrigerator
  const availableYears = useMemo(() => {
    const cur = new Date().getFullYear()
    return [cur, cur - 1, cur - 2].map(y => ({ value: String(y), label: String(y) }))
  }, [])

  // WHY: trendMonths กรองเดือนตาม year ที่เลือก
  const trendMonths = useMemo(() => {
    return getLast12Months().filter(m => m.startsWith(tYear))
  }, [tYear])

  // WHY: ใช้ filteredSpecs จาก hook แทนการ filter เอง
  // เพราะ filteredSpecs คำนึงถึง type + model filter แล้ว
  const machineOptions = useMemo(() =>
    filteredSpecs.map(s => ({ value: s.Machine, label: s.Machine })),
    [filteredSpecs])

  useEffect(() => {
    if (specs.length === 0) return

    // WHY: On first mount, skip overwriting machineNo if it was restored from URL.
    // Without this guard, filteredSpecs effect fires before auto-apply and resets machineNo,
    // causing handleApply to use a different machine and lose the URL-persisted data.
    if (!hasMountedFiltersRef.current) {
      hasMountedFiltersRef.current = true
      // Only set machineNo if it wasn't already set from URL
      if (!machineNo && filteredSpecs.length > 0) {
        setMachineNo(filteredSpecs[0].Machine)
      }
      return
    }

    // WHY: เมื่อ filteredSpecs เปลี่ยน (type/model เปลี่ยน) → reset machineNo
    if (filteredSpecs.length > 0) {
      setMachineNo(filteredSpecs[0].Machine)
    } else {
      setMachineNo('')
    }
  }, [filteredSpecs])

  const isX2867 = selectedModel.includes('X2867')

  const draftValueParsed = useMemo(() => {
    if (isOil) {
      let sum = 0, count = 0
      const v1 = parseFloat(draft.x1); if (!isNaN(v1)) { sum += v1; count++ }
      const v2 = parseFloat(draft.x2); if (!isNaN(v2)) { sum += v2; count++ }
      const v3 = parseFloat(draft.x3); if (!isNaN(v3)) { sum += v3; count++ }
      if (!isX2867) {
        const v4 = parseFloat(draft.x4); if (!isNaN(v4)) { sum += v4; count++ }
        const v5 = parseFloat(draft.x5); if (!isNaN(v5)) { sum += v5; count++ }
      }
      return count > 0 ? sum / count : NaN
    }
    return parseFloat(draft.value)
  }, [isOil, isX2867, draft])

  const derivedShift = useMemo(() => deriveShift(draft.time), [draft.time]);

  const draftValid = useMemo(() => {
    if (!draft.date || !draft.time || !derivedShift || !draft.lot.trim() || !Number.isFinite(draftValueParsed)) return false
    if (isOil) {
      const v1 = parseFloat(draft.x1), v2 = parseFloat(draft.x2), v3 = parseFloat(draft.x3)
      if (isNaN(v1) || isNaN(v2) || isNaN(v3)) return false
      if (isX2867) {
        if (!draft.head || draft.head === 'ALL') return false
      } else {
        const v4 = parseFloat(draft.x4), v5 = parseFloat(draft.x5)
        if (isNaN(v4) || isNaN(v5)) return false
      }
    }
    return true
  }, [draft, derivedShift, draftValueParsed, isOil, isX2867])

  // ── Auth ──────────────────────────────────────────────────────────────
  useEffect(() => {
    const storedRole = sessionStorage.getItem('spc_role') ?? ''
    const storedUser = sessionStorage.getItem('spc_user') ?? ''
    if (!storedRole) { router.replace('/login'); return }
    setRole(storedRole); setUser(storedUser)
    // WHY: ถ้า URL ไม่มี tMonth → default เป็นเดือนแรกของ trendMonths
    if (!readParam('tMonth') && trendMonths.length > 0) setTMonth(trendMonths[0])
    setReady(true)
  }, [router, trendMonths])

  useEffect(() => {
    if (!machineNo && specs.length > 0) {
      setMachineNo(specs[0].Machine)
    }
  }, [specs])

  // WHY: syncUrl เก็บ tYear + tMonth แยกกัน (ไม่ใช่ month รวม)
  useEffect(() => {
    if (!ready) return
    syncUrl({
      tYear,
      tMonth,
      typeId: selectedTypeId ?? undefined,
      model: selectedModel !== 'ALL' ? selectedModel : undefined,
      parameter,
      machineNo,
      head: head !== 'ALL' ? head : undefined,
      applied: applied ? 'true' : undefined,
    })
  }, [tYear, tMonth, selectedTypeId, selectedModel, parameter, machineNo, head, applied, ready])

  // ── Apply ─────────────────────────────────────────────────────────────
  const handleApply = useCallback(async () => {
    if (!tMonth) return

    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl

    setLoading(true); setRealError(null)
    try {
      const [y, m] = tMonth.split('-')
      const found = findSpec(machineNo)
      if (!found?.SpecOfflineID) throw new Error('ไม่พบ SpecOfflineID สำหรับเครื่องนี้')

      const rows = await fetchData(
        {
          process: isOil ? 'Oil' : 'Adh',
          specId: found.SpecOfflineID,
          month: Number(m),
          year: Number(y),
          head: head !== 'ALL' ? head : undefined,
          model: selectedModel !== 'ALL' ? selectedModel : found.ModelCoreName,
          useReal: isReal,
        },
        ctrl.signal
      )

      const mapped: WeightRecord[] = rows
        .filter(row => row.avg !== null)
        .map(row => {
          const raw = String(row.dateTime)
          const [datePart, timePart] = raw.includes('T') ? raw.split('T') : raw.split(' ')
          const date = datePart.slice(0, 10)
          const time = (timePart ?? '00:00:00').slice(0, 8)
          const val = row.avg as number
          return {
            id: row.id ?? 0,
            date,
            time,
            shift: (row.shift ?? 'A') as WeightShift,
            value: val,
            head: row.head ?? null,
            x1: row.x1 ?? null,
            x2: row.x2 ?? null,
            x3: row.x3 ?? null,
            x4: row.x4 ?? null,
            x5: row.x5 ?? null,
            mr: 0,
            lot: row.lotMO ?? String(row.lotMOID ?? ''),
            smpl: 'Avg',
            judgement: (val >= spec.drawingMin && val <= spec.drawingMax ? 'OK' : 'NG') as WeightJudgement,
          }
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))

      setRecords(recalcMR(mapped))
      setApplied(true)
    } catch (e) {
      setRealError(e instanceof Error ? e.message : 'Failed')
    } finally {
      setLoading(false)
    }
  }, [tMonth, head, machineNo, isOil, isReal, findSpec, fetchData, spec, selectedModel])

  // Auto-apply on mount if URL explicitly had applied=true before
  const hasAutoApplied = useRef(false)
  useEffect(() => {
    if (!ready || specs.length === 0 || !machineNo) return
    if (!hasAutoApplied.current && initialUrlHadAppliedRef.current) {
      hasAutoApplied.current = true
      handleApply()
    }
  }, [ready, specs, machineNo, handleApply])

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
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      })
    } catch { /* ignore */ }
    finally {
      sessionStorage.clear()
      router.replace('/login')
    }
  }, [router])

  // ── CRUD ──────────────────────────────────────────────────────────────
  const recalcMR = (recs: WeightRecord[]) =>
    recs.map((r, i) => ({ ...r, mr: i === 0 ? 0 : Math.abs(r.value - recs[i - 1].value) }))

  const handleSaved = useCallback((updated: WeightRecord) => {
    setRecords(prev => recalcMR(prev.map(r => r.id === updated.id ? updated : r)))
    setEditRecord(null)
  }, [])

  const handleDeleteRow = useCallback(async (id: number) => {
    if (confirmDelId !== id) { setConfirmDelId(id); return }
    setDeletingId(id); setConfirmDelId(null)
    try {
      await new Promise(res => setTimeout(res, 300))
      setRecords(prev => recalcMR(prev.filter(r => r.id !== id)))
    } catch (e) { console.error('Delete failed:', e) }
    finally { setDeletingId(null) }
  }, [confirmDelId])

  // แทน handleInsert เดิมทั้งหมด
  const handleInsert = useCallback(async () => {
    if (!draftValid) return
    setInserting(true)
    setInsertError(null)
    try {
      const found = findSpec(machineNo)
      if (!found?.SpecOfflineID) throw new Error('ไม่พบ SpecOfflineID สำหรับเครื่องนี้')

      await insertOfflineRow({
        process: isOil ? 'Oil' : 'Adh',
        specId: found.SpecOfflineID,
        dateTime: `${draft.date}T${draft.time}:00`,
        shift: derivedShift || 'A',
        lotMO: draft.lot.trim().toUpperCase(),
        avg: draftValueParsed,
        head: isOil && isX2867 ? draft.head : undefined,
        x1: isOil ? parseFloat(draft.x1) : undefined,
        x2: isOil ? parseFloat(draft.x2) : undefined,
        x3: isOil ? parseFloat(draft.x3) : undefined,
        x4: isOil && !isX2867 ? parseFloat(draft.x4) : undefined,
        x5: isOil && !isX2867 ? parseFloat(draft.x5) : undefined,
      })

      setDraft(EMPTY_DRAFT)
      setShowInsert(false)
      await handleApply()
    } catch (e) {
      setInsertError(e instanceof Error ? e.message : 'Insert failed')
    } finally {
      setInserting(false)
    }
  }, [draftValid, draft, draftValueParsed, isOil, isX2867, derivedShift, findSpec, machineNo, handleApply])

  const handleDotClick = useCallback((id: number) => {
    if (!isAdmin || isReal) return
    const rec = records.find(r => r.id === id)
    if (rec) setEditRecord(rec)
  }, [isAdmin, isReal, records])

  const handleExport = useCallback(async () => {
    if (records.length === 0) return
    setExporting(true)
    try { await exportWeightExcel(records, spec, cpk, avgI, avgMR, tMonth, '') }
    catch (e) { console.error('Export failed:', e) }
    finally { setExporting(false) }
  }, [records, spec, tMonth])

  // ── Derived ───────────────────────────────────────────────────────────
  // [MIGRATED] formatChartLabel แทน formatLabel
  const chartData = useMemo((): IChartPoint[] => records.map(rec => ({
    label: formatChartLabel(rec.date, rec.time),
    value: rec.value,
    mr: rec.mr,
    status: getIStatus(rec.value, spec),
    mrStatus: getMRStatus(rec.mr, spec),
    rawDate: rec.date,
    rawTime: rec.time,
    shift: rec.shift,
    lot: rec.lot,
    smpl: rec.smpl,
    id: rec.id,
  })), [records, spec])

  const cpk = useMemo(() => computeWeightCpk(records, spec), [records, spec])
  const avgI = useMemo(() => records.length > 0 ? records.reduce((s, r) => s + r.value, 0) / records.length : 0, [records])
  const avgMR = useMemo(() => records.length > 1 ? records.slice(1).reduce((s, r) => s + r.mr, 0) / (records.length - 1) : 0, [records])
  // แทนของเดิม
  const iDomain = useMemo((): [number, number] => {
    const specMin = spec.drawingMin
    const specMax = spec.drawingMax
    const range = Math.abs(specMax - specMin) || 0.01
    const pad = range * 0.15

    const allVals = [
      specMin, specMax,
      spec.ucl, spec.lcl, spec.cl,
      ...chartData.map(d => d.value),
    ].filter((v): v is number => v !== null && v !== undefined)

    if (allVals.length === 0) return [specMin - pad, specMax + pad]

    const mn = Math.min(...allVals)
    const mx = Math.max(...allVals)
    const totalRange = Math.abs(mx - mn) || 0.01
    const dynPad = totalRange * 0.1  // ← ใช้ dynamic pad จาก actual range

    return [
      Math.floor((mn - dynPad) * 10000) / 10000,
      Math.ceil((mx + dynPad) * 10000) / 10000,
    ]
  }, [chartData, spec])

  // แทน iTicks เดิมทั้งหมด
  const iTicks = useMemo(() => {
    // WHY: แบ่งเป็น 2 กลุ่ม — spec values ต้องแสดงเสมอ, data outliers กรองได้
    const specVals = [spec.drawingMax, spec.ucl, spec.cl, spec.lcl, spec.drawingMin]
      .filter((v): v is number => v !== null && v !== undefined)

    const dataMax = chartData.length > 0 ? Math.max(...chartData.map(d => d.value)) : null
    const dataMin = chartData.length > 0 ? Math.min(...chartData.map(d => d.value)) : null

    // data outliers — เพิ่มเฉพาะเมื่อเกิน spec และห่างจาก spec tick พอ
    const range = Math.abs(iDomain[1] - iDomain[0]) || 0.01
    const minGap = range * 0.10

    const extraTicks: number[] = []
    if (dataMax !== null && dataMax > spec.drawingMax) {
      if (Math.abs(dataMax - spec.drawingMax) >= minGap) extraTicks.push(dataMax)
    }
    if (dataMin !== null && dataMin < spec.drawingMin) {
      if (Math.abs(dataMin - spec.drawingMin) >= minGap) extraTicks.push(dataMin)
    }

    // spec ticks ไม่กรอง, extra ticks กรองเฉพาะที่ชนกับ spec
    const all = [...new Set([...specVals, ...extraTicks])].sort((a, b) => a - b)
    return all
  }, [spec, chartData, iDomain])

  const mrDomain = useMemo((): [number, number] => {
    if (chartData.length === 0) return [0, spec.mrUcl * 1.2 || 0.01]
    return [0, Math.max(spec.mrUcl, ...chartData.map(d => d.mr)) * 1.2 || 0.01]
  }, [spec, chartData])

  const tickInterval = chartData.length > 20 ? Math.ceil(chartData.length / 20) - 1 : 0
  const mrTicks = useMemo(() => {
    const vals = [spec.mrUcl, spec.mrCl, 0]
      .filter((v): v is number => v !== null && v !== undefined)
    return [...new Set(vals)].sort((a, b) => a - b)
  }, [spec])
  const countOk = chartData.filter(d => d.status === 'ok').length
  const countWarn = chartData.filter(d => d.status === 'warn').length
  const countOoc = chartData.filter(d => d.status === 'ooc').length
  const showSkeleton = loading || !applied
  const initials = user ? user.slice(0, 2).toUpperCase() : '??'

  if (!ready) return null

  return (
    <div className={layoutStyles.root}>
      <div className={layoutStyles.bgGrid} />

      {/* TopBar */}
      <header className={topbarStyles.topBar}>
        <div className={topbarStyles.brand}>
          <button type="button" onClick={() => router.push('/offline')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 30, height: 30, border: '1px solid var(--border-subtle)', borderRadius: 8, background: 'transparent', color: 'var(--text-400)', cursor: 'pointer', flexShrink: 0 }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
          </button>
          <span className={topbarStyles.brandName}>SPC System</span>
          <span className={topbarStyles.pageBreadcrumb}>/ Offline / Weight Amount</span>
        </div>
        <div className={topbarStyles.topRight}>
          <ThemeToggle />
          {isAdmin && <button className={`${topbarStyles.dbToggle} ${isReal ? topbarStyles.dbToggleReal : ''}`} onClick={() => setIsReal(p => !p)}><Database size={13} /></button>}
          {isAdmin && <button type="button" className={topbarStyles.iconBtn} aria-label="Settings" onClick={() => setShowSettings(true)}><Settings size={15} /></button>}
          <div className={topbarStyles.userBadge}>
            <div className={topbarStyles.avatar}>{initials}</div>
            <span className={topbarStyles.userName}>{user}</span>
            <span className={`${topbarStyles.rolePill} ${isAdmin ? topbarStyles.pillAdmin : topbarStyles.pillProd}`}>{role}</span>
          </div>
          <button className={topbarStyles.logoutBtn} onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      <main className={layoutStyles.main}>

        {/* Filter — แยก Type / Model / Year / Month / Machine เหมือน Refrigerator */}
        <section className={filterStyles.filterSection}>
          <div className={`${filterStyles.filterGrid} ${filterStyles.filterGrid3col}`}>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Parameter</label>
              <FilterSelect
                value={parameter}
                options={[
                  { value: 'adhesive', label: 'Adhesive amount' },
                  { value: 'oil', label: 'Oil Amount after Oil fill' },
                ]}
                onChange={v => setParameter(v as ParameterKey)}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Type</label>
              <FilterSelect
                value={selectedTypeId ? String(selectedTypeId) : '— Select —'}
                options={[...typeOptions]}
                onChange={v => {
                  setSelectedTypeId(v ? Number(v) : null)
                  setSelectedModel('ALL')
                  setMachineNo('')
                }}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Model</label>
              <FilterSelect
                value={selectedModel}
                options={modelOptions}
                disabled={!selectedTypeId}
                onChange={v => {
                  setSelectedModel(v)
                  setMachineNo('')
                }}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Year</label>
              <FilterSelect
                value={tYear}
                options={availableYears}
                onChange={v => {
                  setTYear(v)
                  setTMonth('')
                }}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Month</label>
              <FilterSelect
                value={tMonth}
                options={trendMonths.map(m => ({
                  value: m,
                  label: new Date(m + '-01').toLocaleString('en', { month: 'long' }),
                }))}
                onChange={v => setTMonth(v)}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Machine No.</label>
              <FilterSelect value={machineNo} options={machineOptions} onChange={v => setMachineNo(v)} />
            </div>
            {isOil ? (
              <div className={filterStyles.filterField}>
                <label className={filterStyles.filterLabel}>Head</label>
                <FilterSelect value={head} options={[{ value: 'ALL', label: 'All' }, { value: 'A', label: 'A' }, { value: 'B', label: 'B' }]} onChange={v => setHead(v as 'ALL' | 'A' | 'B')} />
              </div>
            ) : <div />}
            <div />
          </div>
          <div className={filterStyles.filterActions}>
            <button className={topbarStyles.btnSecondary} onClick={() => { setApplied(false); setRecords([]); setRealError(null) }}>Clear</button>
            <button className={topbarStyles.btnPrimary} onClick={handleApply} disabled={loading || !tMonth}>
              {loading ? <><RefreshCw size={13} style={{ animation: 'spin .8s linear infinite' }} /> Loading...</> : 'Apply Filter'}
            </button>
          </div>
          {realError && <p className={filterStyles.errorMsg}>{realError}</p>}
        </section>

        {/* Spec + KPI */}
        {showSkeleton ? <SkeletonSpecSection labels={['USL', 'UCL', 'CL', 'LCL', 'LSL', 'MR-UCL']} kpiLabels={['CPK', 'Status']} /> : applied && (
          <section className={specStyles.specSection}>
            <div className={specStyles.specCard} style={{ padding: '10px 14px' }}>
              <div className={specStyles.specCardHeader}>
                <span className={specStyles.specCardTitle}>I-MR Control Chart {isOil ? '(Oil)' : '(Adhesive)'}</span>
                {/* <span className={specStyles.specCardMeta}>{specLoading ? 'Loading…' : isReal ? 'Real' : 'Fake'}</span> */}
              </div>
              <div className={specStyles.specCardProcess}>
                <span className={specStyles.specProcessName}>{parameter === 'adhesive' ? 'Adhesive amount' : 'Oil Amount after Oil fill'}</span>
                <span className={specStyles.specMachine}>{spec.product} · {spec.mcNo}</span>
              </div>
              <div className={specStyles.specLimitsTable}>
                {([
                  { label: 'Max', value: spec.drawingMax, color: '#be123c' },
                  spec.ucl !== null && spec.ucl !== 0 ? { label: 'I-Max', value: spec.ucl, color: '#7c3aed' } : null,
                  spec.cl !== null && spec.cl !== 0 ? { label: 'CL', value: spec.cl, color: '#059669' } : null,
                  spec.lcl !== null && spec.lcl !== 0 ? { label: 'I-Min', value: spec.lcl, color: '#7c3aed' } : null,
                  { label: 'Min', value: spec.drawingMin, color: '#be123c' },
                  spec.mrUcl !== 0 ? { label: 'MR-Max', value: spec.mrUcl, color: '#0891b2' } : null,
                  spec.mrCl !== 0 ? { label: 'MR-Min', value: spec.mrCl, color: '#0891b2' } : null,
                ] as const).filter((c): c is { label: string; value: number; color: string } => c !== null)
                  .map(cell => (
                    <div key={cell.label} className={specStyles.specCell}>
                      <span className={specStyles.specCellLabel}>{cell.label}</span>
                      <span className={specStyles.specCellValue} style={{ color: cell.color }}>
                        {cell.value != null ? cell.value.toFixed(3) : '—'}
                      </span>
                    </div>
                  ))}
              </div>
              <div className={specStyles.specCardFooter}>
                <div className={specStyles.specSampling}><span className={specStyles.specSamplingLabel}>Sampling:</span><span className={specStyles.specSamplingValue}>{spec.frequency}</span></div>
                <div className={specStyles.specUnitBadge}><span className={specStyles.specUnitLabel}>Unit:</span><span className={specStyles.specUnitValue}>{spec.unit}</span></div>
              </div>
            </div>
            <div className={specStyles.specCardSide} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className={`${specStyles.specCard} ${specStyles.specCardKpi} ${records.length === 0 ? specStyles.kpiDefault : cpk >= 1.33 ? specStyles.kpiCapable : cpk >= 1.00 ? specStyles.kpiMarginal : specStyles.kpiNotCap}`}
                style={{ '--kpi-bg': records.length === 0 ? 'transparent' : cpk >= 1.33 ? 'rgba(5,150,105,.06)' : cpk >= 1.00 ? 'rgba(217,119,6,.06)' : 'rgba(220,38,38,.06)', padding: '6px 14px', minHeight: 'unset', height: 'fit-content', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 } as React.CSSProperties}>
                <span className={specStyles.kpiLabel}>CPK</span>
                <span className={specStyles.kpiValue} style={{ color: records.length === 0 ? 'var(--text-300)' : cpk >= 1.33 ? '#059669' : cpk >= 1.00 ? '#d97706' : '#dc2626' }}>{records.length > 0 ? cpk.toFixed(2) : '---'}</span>
                <span className={specStyles.kpiSub} style={{ color: cpk >= 1.33 ? '#059669' : cpk >= 1.00 ? '#d97706' : '#dc2626' }}>{records.length === 0 ? 'No data' : cpk >= 1.33 ? 'Capable' : cpk >= 1.00 ? 'Marginal' : 'Not capable'}</span>
              </div>
              <div className={specStyles.specCard} style={{ padding: '10px 14px', flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: '0.65rem', fontWeight: 700, color: 'var(--text-400)', letterSpacing: '.06em', textTransform: 'uppercase' }}>Average</span>
                <div style={{ display: 'flex', flex: 1 }}>
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderRight: '1px solid var(--border-subtle)', paddingRight: 8 }}>
                    <span style={{ fontSize: '0.6rem', fontWeight: 700, color: 'var(--text-400)', letterSpacing: '.05em', marginBottom: 2 }}>Avg I</span>
                    <span style={{ fontSize: '1.1rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: 'var(--accent-600)' }}>{records.length > 0 ? avgI.toFixed(3) : '---'}</span>
                    <span style={{ fontSize: '0.6rem', color: 'var(--text-300)' }}>{spec.unit}</span>
                  </div>
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', paddingLeft: 8 }}>
                    <span style={{ fontSize: '0.6rem', fontWeight: 700, color: 'var(--text-400)', letterSpacing: '.05em', marginBottom: 2 }}>Avg MR</span>
                    <span style={{ fontSize: '1.1rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: '#0891b2' }}>{records.length > 1 ? avgMR.toFixed(3) : '---'}</span>
                    <span style={{ fontSize: '0.6rem', color: 'var(--text-300)' }}>{spec.unit}</span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Charts */}
        {showSkeleton ? <SkeletonChartSection variant="i-mr" /> : applied && chartData.length > 0 && (
          <>
            <div className={chartStyles.chartSectionToolbar}>
              <div className={chartStyles.chartSectionMeta}>
                <span className={chartStyles.chartSectionTitle}>I-MR Control Chart</span>
                {/* [MIGRATED] formatMonthDisplay จาก offlineUtils */}
                <span className={chartStyles.chartSectionSub}>{chartData.length} records · {spec.parameter} · {formatMonthDisplay(tMonth)}</span>
              </div>
              <button type="button" onClick={handleExport} disabled={exporting || records.length === 0}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 28, padding: '0 12px', border: '1px solid var(--border-default)', borderRadius: 6, fontFamily: 'var(--font-mono)', fontSize: 10, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', cursor: exporting ? 'wait' : 'pointer', background: exporting ? 'var(--accent-50)' : 'var(--surface-0)', color: exporting ? 'var(--accent-700)' : 'var(--text-500)', opacity: records.length === 0 ? 0.38 : 1 }}>
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden><rect x="1" y="1" width="14" height="14" rx="2" fill="currentColor" fillOpacity=".12" /><rect x="1" y="1" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.2" /><path d="M4 5h8M4 8h8M4 11h8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeOpacity=".7" /><path d="M7 1v14" stroke="currentColor" strokeWidth="1.1" strokeOpacity=".4" /></svg>
                <span>{exporting ? 'Exporting...' : 'Export to Excel'}</span>
              </button>
            </div>

            {/* I-Chart */}
            <div className={chartStyles.chartCard}>
              <div className={chartStyles.chartHeader}>
                <h3 className={chartStyles.chartTitle}>I-Chart (Individual)</h3>
                <div className={chartStyles.chartLegend}>
                  {!showTable && ([
                    { color: colors.error, label: `USL ${spec.drawingMax} / LSL ${spec.drawingMin} ${spec.unit}`, dashed: true },
                    ...(spec.ucl != null ? [{ color: colors.warning, label: `I-Max ${spec.ucl} / I-Min ${spec.lcl} ${spec.unit}`, dashed: true }] : []),
                    { color: colors.cl, label: `CL ${spec.cl ?? '—'} ${spec.unit}`, dashed: false },
                  ].map((item, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <span style={{ display: 'inline-block', width: 22, height: 0, borderTop: `${item.dashed ? '2px dashed' : '2px solid'} ${item.color}`, opacity: 0.9 }} />
                      <span style={{ fontSize: 10, color: 'var(--text-500)', fontFamily: 'var(--font-mono)', fontWeight: 600, whiteSpace: 'nowrap' }}>{item.label}</span>
                    </div>
                  )))}
                  <button className={chartStyles.tableToggleBtn} onClick={() => { setShowTable(p => !p); setConfirmDelId(null) }} aria-pressed={showTable}>
                    {showTable ? 'Chart' : 'Table'}
                  </button>
                </div>
              </div>

              {!showTable ? (
                <div className={chartStyles.chartWrap}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 16, right: 56, left: 0, bottom: 80 }}>
                      <defs>
                        <linearGradient id="iGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={colors.accent} stopOpacity={0.15} />
                          <stop offset="100%" stopColor={colors.accent} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={colors.grid} vertical={false} />
                      <XAxis dataKey="label" stroke={colors.axis} tick={{ fontSize: 10, dy: 10, dx: 14, fill: colors.axis }} tickLine={false} axisLine={{ stroke: colors.axis, strokeOpacity: 0.4 }} angle={40} textAnchor="start" interval={tickInterval} height={80} />
                      <YAxis
                        domain={iDomain}
                        ticks={iTicks}
                        interval={0}
                        tick={{ fontSize: 11, fill: colors.axis }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v: number) => v.toFixed(3)}
                        width={58}
                      />
                      <Tooltip content={<ITooltip spec={spec} />} cursor={{ stroke: colors.axis, strokeWidth: 1, strokeDasharray: '4 2', opacity: 0.5 }} />
                      <ReferenceLine y={spec.drawingMax} stroke={colors.error} strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85} />
                      <ReferenceLine y={spec.drawingMin} stroke={colors.error} strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85} />
                      {spec.ucl != null && <ReferenceLine y={spec.ucl} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85} />}
                      {spec.lcl != null && <ReferenceLine y={spec.lcl} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85} />}
                      {spec.cl != null && <ReferenceLine y={spec.cl} stroke={colors.cl} strokeWidth={1.5} strokeOpacity={0.6} />}
                      <Area type="monotone" dataKey="value" stroke="none" fill="url(#iGrad)" dot={false} activeDot={false} legendType="none" isAnimationActive={chartData.length < 200} />
                      {/* [MIGRATED] OfflineDot — .status สำหรับ I-chart */}
                      <Line type="monotone" dataKey="value" stroke={colors.accent} strokeWidth={2.5} strokeOpacity={0.95}
                        dot={(p: { cx?: number; cy?: number; payload?: IChartPoint }) => (
                          <OfflineDot
                            key={`i-${p.payload?.id}`}
                            cx={p.cx} cy={p.cy}
                            status={p.payload?.status ?? 'ok'}
                            isAdmin={isAdmin && !isReal}
                            onClick={() => p.payload && handleDotClick(p.payload.id)}
                          />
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
                        <button className={`${tableStyles.insertBtn} ${showInsert ? tableStyles.insertBtnActive : ''}`} onClick={() => { setShowInsert(p => !p); setInsertError(null) }} type="button">
                          <Plus size={11} />{showInsert ? 'Cancel' : 'Insert Row'}
                        </button>
                      </div>
                    )}
                  </div>
                  <div className={tableStyles.scroll}>
                    <table className={tableStyles.table} style={{ tableLayout: 'fixed', width: 'max-content', minWidth: '100%' }}>
                      <colgroup>
                        <col style={{ width: 150 }} />
                        <col style={{ width: 52 }} />
                        <col style={{ width: 130 }} />
                        <col style={{ width: 100 }} />
                        <col style={{ width: 100 }} />
                        {isAdmin && <col style={{ width: 190 }} />}
                      </colgroup>
                      <thead>
                        <tr>
                          <th className={tableStyles.th}>DateTime</th>
                          <th className={tableStyles.th}>Shift</th>
                          <th className={tableStyles.th}>Lot</th>
                          <th className={`${tableStyles.th} ${tableStyles.thNum}`}>Value ({spec.unit})</th>
                          <th className={tableStyles.th}>Judge</th>
                          {isAdmin && <th className={tableStyles.th}>Actions</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {records.map((rec, i) => {
                          const st = getIStatus(rec.value, spec)
                          const isDeleting = deletingId === rec.id
                          const isConfirm = confirmDelId === rec.id
                          const rowBg = rec.judgement === 'NG' ? tableStyles.rowOoc : st === 'warn' ? tableStyles.rowWarn : ''
                          return (
                            <tr
                              key={rec.id}
                              className={[tableStyles.row, i % 2 === 1 ? tableStyles.rowEven : '', rowBg].filter(Boolean).join(' ')}
                              onClick={() => setConfirmDelId(null)}
                              onDoubleClick={() => isAdmin && !isReal && setEditRecord(rec)}
                            >
                              <td className={`${tableStyles.td} ${tableStyles.tdMono}`}>
                                {fmtDate(rec.date)} {fmtTime(rec.time)}
                              </td>
                              <td className={tableStyles.td} style={{ textAlign: 'center', fontWeight: 700, color: SHIFT_COLOR[rec.shift] }}>
                                {rec.shift}
                              </td>
                              <td className={`${tableStyles.td} ${tableStyles.tdUpper} ${tableStyles.tdMono}`} style={{ fontSize: '0.8rem' }}>
                                {rec.lot}
                              </td>
                              <td className={`${tableStyles.td} ${tableStyles.tdNum} ${tableStyles.tdMono} ${tableStyles.tdPrimary}`}>
                                {rec.value.toFixed(3)}
                              </td>
                              <td className={tableStyles.td}>
                                <span className={`${tableStyles.statusBadge} ${rec.judgement === 'OK' ? tableStyles.status_ok : tableStyles.status_ooc}`}>
                                  <span className={tableStyles.statusDot} style={{ background: rec.judgement === 'OK' ? '#059669' : '#dc2626' }} />
                                  {rec.judgement}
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
                                      type="button"
                                    >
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
                        <div className={tableStyles.insertField} style={{ width: 148, flex: 'none' }}>
                          <label className={tableStyles.insertLabel}>Date</label>
                          <DateInput value={draft.date} onChange={v => setDraft(p => ({ ...p, date: v }))} />
                        </div>
                        <div className={tableStyles.insertField} style={{ width: 112, flex: 'none' }}>
                          <label className={tableStyles.insertLabel}>Time</label>
                          <TimeInput value={draft.time} onChange={v => setDraft(p => ({ ...p, time: v }))} />
                        </div>
                        <div className={tableStyles.insertField} style={{ width: 64, flex: 'none' }}>
                          <label className={tableStyles.insertLabel}>Shift</label>
                          <div
                            className={tableStyles.insertShiftDerived}
                            title="Auto-derived from time"
                            style={{
                              color: derivedShift
                                ? derivedShift === "A"
                                  ? "#2563eb"
                                  : derivedShift === "B"
                                    ? "#7c3aed"
                                    : "#0891b2"
                                : "var(--text-300)",
                            }}
                          >
                            {derivedShift || "—"}
                          </div>
                        </div>
                        <div className={tableStyles.insertField} style={{ width: 130, flex: 'none' }}>
                          <label className={tableStyles.insertLabel}>Lot</label>
                          <input
                            type="text"
                            className={`${tableStyles.insertInput} ${tableStyles.insertInputUpper}`}
                            value={draft.lot}
                            onChange={e => setDraft(p => ({ ...p, lot: e.target.value.toUpperCase() }))}
                            placeholder="F2963TA001"
                          />
                        </div>

                        {isOil && isX2867 && (
                          <div className={tableStyles.insertField} style={{ width: 80, flex: 'none' }}>
                            <label className={tableStyles.insertLabel}>Head</label>
                            <select
                              className={tableStyles.insertInput}
                              value={draft.head}
                              onChange={e => setDraft(p => ({ ...p, head: e.target.value }))}
                            >
                              <option value="A">A</option>
                              <option value="B">B</option>
                            </select>
                          </div>
                        )}

                        {isOil ? (
                          <>
                            <div className={tableStyles.insertField} style={{ width: 70, flex: 'none' }}>
                              <label className={tableStyles.insertLabel}>X1</label>
                              <input type="number" step="0.001" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={draft.x1} onChange={e => setDraft(p => ({ ...p, x1: e.target.value }))} />
                            </div>
                            <div className={tableStyles.insertField} style={{ width: 70, flex: 'none' }}>
                              <label className={tableStyles.insertLabel}>X2</label>
                              <input type="number" step="0.001" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={draft.x2} onChange={e => setDraft(p => ({ ...p, x2: e.target.value }))} />
                            </div>
                            <div className={tableStyles.insertField} style={{ width: 70, flex: 'none' }}>
                              <label className={tableStyles.insertLabel}>X3</label>
                              <input type="number" step="0.001" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={draft.x3} onChange={e => setDraft(p => ({ ...p, x3: e.target.value }))} />
                            </div>
                            {!isX2867 && (
                              <>
                                <div className={tableStyles.insertField} style={{ width: 70, flex: 'none' }}>
                                  <label className={tableStyles.insertLabel}>X4</label>
                                  <input type="number" step="0.001" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={draft.x4} onChange={e => setDraft(p => ({ ...p, x4: e.target.value }))} />
                                </div>
                                <div className={tableStyles.insertField} style={{ width: 70, flex: 'none' }}>
                                  <label className={tableStyles.insertLabel}>X5</label>
                                  <input type="number" step="0.001" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={draft.x5} onChange={e => setDraft(p => ({ ...p, x5: e.target.value }))} />
                                </div>
                              </>
                            )}
                            <div className={tableStyles.insertField} style={{ width: 80, flex: 'none' }}>
                              <label className={tableStyles.insertLabel}>Avg</label>
                              <div className={tableStyles.insertPreview} style={{ color: Number.isFinite(draftValueParsed) ? 'var(--accent-600)' : 'var(--text-300)' }}>
                                {Number.isFinite(draftValueParsed) ? draftValueParsed.toFixed(3) : '---'}
                              </div>
                            </div>
                          </>
                        ) : (
                          <div className={tableStyles.insertField} style={{ width: 100, flex: 'none' }}>
                            <label className={tableStyles.insertLabel}>Value ({spec.unit})</label>
                            <input
                              type="number"
                              step="0.001"
                              placeholder="0.000"
                              className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`}
                              value={draft.value}
                              onChange={e => setDraft(p => ({ ...p, value: e.target.value }))}
                            />
                          </div>
                        )}

                        <div className={tableStyles.insertField} style={{ width: 80, flex: 'none' }}>
                          <label className={tableStyles.insertLabel}>Status</label>
                          <div
                            className={tableStyles.insertPreview}
                            style={{ color: Number.isFinite(draftValueParsed) ? STATUS_COLOR[getIStatus(draftValueParsed, spec)] : 'var(--text-300)' }}
                          >
                            {Number.isFinite(draftValueParsed) ? getIStatus(draftValueParsed, spec).toUpperCase() : '---'}
                          </div>
                        </div>
                        <div className={tableStyles.insertField} style={{ flex: '1 1 auto', minWidth: 120, justifyContent: 'flex-end' }}>
                          <label className={tableStyles.insertLabel}>&nbsp;</label>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              className={topbarStyles.btnSecondary}
                              onClick={() => {
                                setApplied(false)
                                setRecords([])
                                setRealError(null)
                                setTYear(String(new Date().getFullYear()))
                                setTMonth('')
                                setParameter('adhesive')
                                setHead('ALL')
                                setSelectedTypeId(null)   // ← reset hook state
                                setSelectedModel('ALL')   // ← reset hook state  
                                setMachineNo('')
                              }}
                            >
                              Clear
                            </button>
                          </div>
                        </div>
                      </div>
                      <div className={tableStyles.shiftLegend}>
                        <span style={{ color: SHIFT_COLOR.A }}>● A 07:00-15:09</span>
                        <span style={{ color: SHIFT_COLOR.B }}>● B 15:10-22:59</span>
                        <span style={{ color: SHIFT_COLOR.C }}>● C 23:00-06:59</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* MR-Chart */}
            {!showTable && (
              <div className={chartStyles.chartCard}>
                <div className={chartStyles.chartHeader}>
                  <h3 className={chartStyles.chartTitle}>MR-Chart (Moving Range)</h3>
                  <div className={chartStyles.chartLegend}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <span style={{ display: 'inline-block', width: 22, height: 0, borderTop: `2px dashed ${colors.warning}`, opacity: 0.9 }} />
                      <span style={{ fontSize: 10, color: 'var(--text-500)', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>MR-Max {spec.mrUcl}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <span style={{ display: 'inline-block', width: 22, height: 0, borderTop: '2px solid #16a34a', opacity: 0.9 }} />
                      <span style={{ fontSize: 10, color: 'var(--text-500)', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>CL {spec.mrCl}</span>
                    </div>
                  </div>
                </div>
                <div className={chartStyles.chartWrap}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 16, right: 56, left: 0, bottom: 80 }}>
                      <defs>
                        <linearGradient id="mrGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#0891b2" stopOpacity={0.12} />
                          <stop offset="100%" stopColor="#0891b2" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={colors.grid} vertical={false} />
                      <XAxis dataKey="label" stroke={colors.axis} tick={{ fontSize: 10, dy: 10, dx: 14, fill: colors.axis }} tickLine={false} axisLine={{ stroke: colors.axis, strokeOpacity: 0.4 }} angle={40} textAnchor="start" interval={tickInterval} height={80} />
                      <YAxis
                        domain={mrDomain}
                        ticks={mrTicks}
                        interval={0}
                        tick={{ fontSize: 11, fill: colors.axis }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v: number) => v.toFixed(3)}
                        width={58}
                      />
                      <Tooltip content={<MRTooltip spec={spec} />} cursor={{ stroke: colors.axis, strokeWidth: 1, strokeDasharray: '4 2', opacity: 0.5 }} />
                      <ReferenceLine y={spec.mrUcl} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.5} strokeOpacity={0.85} />
                      <ReferenceLine y={spec.mrCl} stroke="#16a34a" strokeWidth={1.5} strokeOpacity={0.55} />
                      <ReferenceLine y={0} stroke={colors.axis} strokeDasharray="2 2" strokeWidth={1} strokeOpacity={0.3} />
                      <Area type="monotone" dataKey="mr" stroke="none" fill="url(#mrGrad)" dot={false} activeDot={false} legendType="none" isAnimationActive={chartData.length < 200} />
                      {/* [MIGRATED] OfflineDot — .mrStatus สำหรับ MR-chart */}
                      <Line type="monotone" dataKey="mr" stroke="#0891b2" strokeWidth={2.5} strokeOpacity={0.95}
                        dot={(p: { cx?: number; cy?: number; payload?: IChartPoint }) => (
                          <OfflineDot
                            key={`mr-${p.payload?.id}`}
                            cx={p.cx} cy={p.cy}
                            status={p.payload?.mrStatus ?? 'ok'}
                            isAdmin={isAdmin && !isReal}
                            onClick={() => p.payload && handleDotClick(p.payload.id)}
                          />
                        )}
                        activeDot={false} isAnimationActive={chartData.length < 200}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </>
        )}

        {applied && chartData.length === 0 && !loading && (
          <div className={layoutStyles.emptyState}>
            <p>No records found for {formatMonthDisplay(tMonth)}</p>
          </div>
        )}

      </main>

      {editRecord && (
        <WeightEditModal record={editRecord} spec={spec} process={isOil ? 'Oil' : 'Adh'} onClose={() => setEditRecord(null)} onSaved={handleSaved}
          onDelete={(id) => { setRecords(prev => recalcMR(prev.filter(r => r.id !== id))); setEditRecord(null) }}
        />
      )}

      {showSettings && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'var(--surface-0)' }}>
          <SettingOfflinePage process={specProcess as any} onBack={handleSettingsBack} />
        </div>
      )}
    </div>
  )
}