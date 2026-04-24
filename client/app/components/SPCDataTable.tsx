'use client'

// SPCDataTable.tsx — SPC System / Inline Dashboard
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Plus } from 'lucide-react'
import type { ChartDataPoint, InlineSpec, SPCStatus } from '@/app/lib/inlineTypes'
import { deleteInlineRow, insertInlineRow, updateInlineRow } from '@/app/lib/api'
import { getXBarStatus, getRStatus } from '@/app/lib/inlineHelpers'
import styles from './styles/SPCDataTable.module.css'
import DateInput from './DateInput'
import TimeInput from './TimeInput'

export type TableMode = 'xbar' | 'r'

interface SPCDataTableProps {
  data: ChartDataPoint[]
  spec: InlineSpec
  specId: number
  fullModelId?: number  // ← เพิ่ม
  mode: TableMode
  isAdmin?: boolean
  isReal?: boolean
  onEdit?: (point: ChartDataPoint) => void
  onDeleted?: () => void
  onInserted?: () => Promise<void> | void
}
// ─── Shift schedule (global, inclusive start boundary) ───────────────────────
interface ShiftRange { label: string; startH: number; startM: number; endH: number; endM: number }

const SHIFT_SCHEDULE: ShiftRange[] = [
  { label: 'A', startH: 7, startM: 0, endH: 15, endM: 9 },
  { label: 'B', startH: 15, startM: 10, endH: 22, endM: 59 },
  { label: 'C', startH: 23, startM: 0, endH: 6, endM: 59 },
]

function toMinutes(h: number, m: number): number { return h * 60 + m }

function deriveShift(timeStr: string): string {
  const [hStr, mStr] = timeStr.split(':')
  const h = parseInt(hStr ?? '0', 10)
  const m = parseInt(mStr ?? '0', 10)
  if (isNaN(h) || isNaN(m)) return '—'
  const t = toMinutes(h, m)

  for (const s of SHIFT_SCHEDULE) {
    const start = toMinutes(s.startH, s.startM)
    const end = toMinutes(s.endH, s.endM)
    if (start <= end) {
      if (t >= start && t <= end) return s.label
    } else {
      if (t >= start || t <= end) return s.label
    }
  }
  return '—'
}

// ─── Insert draft ─────────────────────────────────────────────────────────────
interface InsertDraft {
  date: string
  time: string
  lotMO: string
  x1: string; x2: string; x3: string; x4: string; x5: string
}

const EMPTY_DRAFT: InsertDraft = {
  date: '', time: '', lotMO: '',
  x1: '', x2: '', x3: '', x4: '', x5: '',
}

function buildDateTime(dateValue: string, timeValue: string): string {
  if (!dateValue || !timeValue) return ''
  return `${dateValue}T${timeValue}:00`
}

// ─── Virtual table config ─────────────────────────────────────────────────────
const ROW_HEIGHT = 38
const OVERSCAN = 5
const DEFAULT_PAGE = 10

const DEFAULT_COL_WIDTHS: Record<string, number> = {
  idx: 36,
  dateTime: 140,
  lotMO: 120,
  shift: 48,
  x1: 58, x2: 58, x3: 58, x4: 58, x5: 58,
  val: 68,
  status: 110,
  actions: 100,
}
const MIN_COL_WIDTH = 36

// ─── ResizeHandle ─────────────────────────────────────────────────────────────
interface ResizeHandleProps {
  colKey: string
  onResizeStart: (colKey: string, e: React.MouseEvent) => void
  className: string
}
function ResizeHandle({ colKey, onResizeStart, className }: ResizeHandleProps) {
  return (
    <span
      className={className}
      onMouseDown={e => onResizeStart(colKey, e)}
      onClick={e => e.stopPropagation()}
      aria-hidden="true"
    />
  )
}

const STATUS_META = {
  ok: { label: 'In Control', dotColor: '#059669' },
  warn: { label: 'Near Limit', dotColor: '#d97706' },
  ooc: { label: 'Out of Control', dotColor: '#dc2626' },
}

function isNPRow(d: ChartDataPoint): boolean {
  const lot = (d.LotMO ?? '').trim().toUpperCase()
  if (lot !== 'NP') return false
  // ถ้า LotMO = NP แต่มีข้อมูลจริง → ไม่ใช่ NP จริงๆ
  const hasData = [d.X1, d.X2, d.X3, d.X4, d.X5]
    .some(v => v != null && Number.isFinite(v) && v !== 0)
  return !hasData
}

function formatThaiDateTime(raw: string | undefined): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (isNaN(d.getTime())) return String(raw)
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d)
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '00'
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`
}

// ─── Dynamic page-size hook ───────────────────────────────────────────────────
function useDynamicPageSize(ref: React.RefObject<HTMLDivElement | null>): number {
  const [size, setSize] = useState(DEFAULT_PAGE)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const calc = () => setSize(Math.max(1, Math.floor(el.clientHeight / ROW_HEIGHT)))
    calc()
    const obs = new ResizeObserver(calc)
    obs.observe(el)
    return () => obs.disconnect()
  }, [ref])
  return size
}

// ─── Column resize hook ───────────────────────────────────────────────────────
function useColResize(initial: Record<string, number>) {
  const [widths, setWidths] = useState<Record<string, number>>(initial)

  const onResizeStart = useCallback((colKey: string, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()

    const th = (e.currentTarget as HTMLElement).closest('th') as HTMLTableCellElement | null
    const startX = e.clientX
    const startW = th ? th.getBoundingClientRect().width : (initial[colKey] ?? MIN_COL_WIDTH)

    const onMove = (ev: MouseEvent) => {
      const next = Math.max(MIN_COL_WIDTH, startW + (ev.clientX - startX))
      setWidths(prev => ({ ...prev, [colKey]: next }))
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [initial])

  return { widths, onResizeStart }
}

// ─────────────────────────────────────────────────────────────────────────────
export default function SPCDataTable({
  data, spec, specId, fullModelId, mode, isAdmin, isReal, onEdit, onDeleted, onInserted,
}: SPCDataTableProps) {
  const isXBar = mode === 'xbar'
  const tableId = useId()

  // FIX: canInsert = admin เท่านั้น และต้องไม่ใช่ real data
  const canInsert = isAdmin && !isReal

  const [focusedIdx, setFocusedIdx] = useState<number | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null)
  const [showInsert, setShowInsert] = useState(false)
  const [draft, setDraft] = useState<InsertDraft>(EMPTY_DRAFT)
  const [inserting, setInserting] = useState(false)
  const [insertError, setInsertError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<number | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const tbodyRef = useRef<HTMLTableSectionElement>(null)
  const pageSize = useDynamicPageSize(scrollRef)

  const { widths, onResizeStart } = useColResize(DEFAULT_COL_WIDTHS)

  const derivedShift = useMemo(() => deriveShift(draft.time), [draft.time])

  const virtualizer = useVirtualizer({
    count: data.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN,
  })
  const virtualRows = virtualizer.getVirtualItems()
  const totalHeight = virtualizer.getTotalSize()

  const statuses = useMemo<SPCStatus[]>(
    () => data.map(d => isXBar ? getXBarStatus(d.Avg, spec) : getRStatus(d.r, spec)),
    [data, spec, isXBar],
  )

  const counts = useMemo(() => {
    let ok = 0, warn = 0, ooc = 0
    for (const s of statuses) {
      if (s === 'ok') ok++; else if (s === 'warn') warn++; else ooc++
    }
    return { ok, warn, ooc }
  }, [statuses])

  const draftParsed = useMemo(
    () => [draft.x1, draft.x2, draft.x3, draft.x4, draft.x5].map(v => parseFloat(v)),
    [draft.x1, draft.x2, draft.x3, draft.x4, draft.x5],
  )

  const draftFinite = useMemo(
    () => draftParsed.filter(v => Number.isFinite(v)),
    [draftParsed],
  )

  const draftAvgLive = useMemo(
    () => draftFinite.length > 0
      ? (draftFinite.reduce((a, b) => a + b, 0) / draftFinite.length).toFixed(2)
      : null,
    [draftFinite],
  )

  const draftRangeLive = useMemo(
    () => draftFinite.length > 0
      ? (Math.max(...draftFinite) - Math.min(...draftFinite)).toFixed(2)
      : null,
    [draftFinite],
  )

  const draftValid = useMemo(
    () =>
      Boolean(draft.date) &&
      Boolean(draft.time) &&
      derivedShift !== '—',
    [draft.date, draft.time, derivedShift],
  )

  const navigateTo = useCallback((idx: number) => {
    const clamped = Math.max(0, Math.min(idx, data.length - 1))
    virtualizer.scrollToIndex(clamped, { align: 'auto' })
    setFocusedIdx(clamped)
    if (document.activeElement !== tbodyRef.current) tbodyRef.current?.focus()
  }, [data.length, virtualizer])

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTableSectionElement>) => {
    const cur = focusedIdx ?? 0
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); navigateTo(cur + 1); break
      case 'ArrowUp': e.preventDefault(); navigateTo(cur - 1); break
      case 'Home': e.preventDefault(); navigateTo(0); break
      case 'End': e.preventDefault(); navigateTo(data.length - 1); break
      case 'PageDown': e.preventDefault(); navigateTo(cur + pageSize); break
      case 'PageUp': e.preventDefault(); navigateTo(cur - pageSize); break
      case 'Enter':
        if (isAdmin && onEdit && focusedIdx !== null) {
          e.preventDefault()
          onEdit(data[focusedIdx])
        }
        break
    }
  }, [focusedIdx, navigateTo, data, isAdmin, onEdit, pageSize])

  const handleTbodyFocus = useCallback((e: React.FocusEvent<HTMLTableSectionElement>) => {
    if (e.target !== e.currentTarget && focusedIdx !== null) return
    if (focusedIdx === null) navigateTo(0)
  }, [focusedIdx, navigateTo])

  const handleDeleteRow = useCallback(async (id: number) => {
    if (confirmDelId !== id) { setConfirmDelId(id); return }
    setDeletingId(id)
    setConfirmDelId(null)
    try {
      await deleteInlineRow(id)
      onDeleted?.()
    } catch (e) {
      console.error('deleteInlineRow error:', e)
    } finally {
      setDeletingId(null)
    }
  }, [confirmDelId, onDeleted])

  const handleInsert = useCallback(async () => {
    if (!draftValid || isReal) return

    const dateTime = buildDateTime(draft.date, draft.time)
    if (!dateTime) { setInsertError('Invalid date/time'); return }
    if (derivedShift === '—') { setInsertError('Cannot determine shift'); return }

    setInserting(true)
    setInsertError(null)

    try {
      if (editingId !== null) {
        // NP edit mode → PUT เพื่ออัพเดท row เดิม
        const toVal = (v: number) => Number.isFinite(v) ? v : null
        await updateInlineRow(editingId, {
          lotMO: (draft.lotMO ?? '').trim().toUpperCase(),
          x1: toVal(draftParsed[0]),
          x2: toVal(draftParsed[1]),
          x3: toVal(draftParsed[2]),
          x4: toVal(draftParsed[3]),
          x5: toVal(draftParsed[4]),
        })
      } else {
        // Insert mode → POST row ใหม่
        const toVal = (v: number) => Number.isFinite(v) ? v : null
        await insertInlineRow({
          specId,
          fullModelId: fullModelId ?? 0,  
          dateTime,
          lotMO: (draft.lotMO ?? '').trim().toUpperCase(),
          shift: derivedShift,
          x1: toVal(draftParsed[0]),
          x2: toVal(draftParsed[1]),
          x3: toVal(draftParsed[2]),
          x4: toVal(draftParsed[3]),
          x5: toVal(draftParsed[4]),
        })
      }
      await onInserted?.()
      setDraft(EMPTY_DRAFT)
      setShowInsert(false)
      setEditingId(null)
    } catch (e) {
      setInsertError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setInserting(false)
    }
  }, [draftValid, isReal, draft, draftParsed, derivedShift, specId, onInserted, editingId])

  const activeRowId = focusedIdx !== null ? `${tableId}-row-${focusedIdx}` : undefined

  const shiftColor: Record<string, string> = {
    A: '#2563eb',
    B: '#ea580c',
    C: '#7c3aed',
  }

  return (
    <div className={styles.wrap}>

      {/* ── Summary bar ── */}
      <div className={styles.summary}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, flexWrap: 'wrap' }}>
          <span className={styles.summaryTotal}>{data.length.toLocaleString()} subgroups</span>
          <span className={styles.summarySep} />
          <span className={`${styles.summaryItem} ${styles.summaryOk}`}>
            <span className={styles.summaryDot} style={{ background: '#059669' }} />
            {counts.ok.toLocaleString()} OK
          </span>
          {counts.warn > 0 && (
            <span className={`${styles.summaryItem} ${styles.summaryWarn}`}>
              <span className={styles.summaryDot} style={{ background: '#d97706' }} />
              {counts.warn.toLocaleString()} Warn
            </span>
          )}
          {counts.ooc > 0 && (
            <span className={`${styles.summaryItem} ${styles.summaryOoc}`}>
              <span className={styles.summaryDot} style={{ background: '#dc2626' }} />
              {counts.ooc.toLocaleString()} OOC
            </span>
          )}
        </div>

        {/* FIX: แสดงปุ่ม Insert เฉพาะ canInsert (admin && !isReal) */}
        {canInsert && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className={styles.hintCount}>{data.length.toLocaleString()} rows</span>
            <button
              className={`${styles.insertBtn} ${showInsert ? styles.insertBtnActive : ''}`}
              onClick={() => {
                setShowInsert(p => !p)
                setInsertError(null)
                setEditingId(null)  // ← เพิ่ม
                setDraft(EMPTY_DRAFT)
              }}
              type="button"
            >
              <Plus size={11} />
              {showInsert ? 'Cancel' : 'Insert Row'}
            </button>
          </div>
        )}
      </div>

      {/* ── Scroll area ── */}
      <div className={styles.scroll} ref={scrollRef}>
        <table
          className={styles.table}
          role="grid"
          aria-rowcount={data.length}
          style={{ tableLayout: 'fixed', width: 'max-content', minWidth: '100%' }}
        >
          <colgroup>
            <col style={{ width: widths.dateTime }} />
            <col style={{ width: widths.lotMO }} />
            <col style={{ width: widths.shift }} />
            <col style={{ width: widths.x1 }} />
            <col style={{ width: widths.x2 }} />
            <col style={{ width: widths.x3 }} />
            <col style={{ width: widths.x4 }} />
            <col style={{ width: widths.x5 }} />
            <col style={{ width: widths.val }} />
            <col style={{ width: widths.status }} />
            {isAdmin && <col style={{ width: widths.actions }} />}
          </colgroup>

          <thead>
            <tr>
              <th className={styles.th}>
                Date / Time
                <ResizeHandle colKey="dateTime" onResizeStart={onResizeStart} className={styles.resizeHandle} />
              </th>
              <th className={styles.th}>
                Lot / MO
                <ResizeHandle colKey="lotMO" onResizeStart={onResizeStart} className={styles.resizeHandle} />
              </th>
              <th className={styles.th}>
                Shift
                <ResizeHandle colKey="shift" onResizeStart={onResizeStart} className={styles.resizeHandle} />
              </th>
              {[1, 2, 3, 4, 5].map(n => (
                <th key={n} className={`${styles.th} ${styles.thNum}`}>
                  X{n}
                  <ResizeHandle colKey={`x${n}`} onResizeStart={onResizeStart} className={styles.resizeHandle} />
                </th>
              ))}
              <th className={`${styles.th} ${styles.thNum}`}>
                {isXBar ? 'X̄ Avg' : 'R Range'}
                <ResizeHandle colKey="val" onResizeStart={onResizeStart} className={styles.resizeHandle} />
              </th>
              <th className={styles.th}>
                Status
                <ResizeHandle colKey="status" onResizeStart={onResizeStart} className={styles.resizeHandle} />
              </th>
              {isAdmin && (
                <th className={styles.th}>
                  Actions
                  <ResizeHandle colKey="actions" onResizeStart={onResizeStart} className={styles.resizeHandle} />
                </th>
              )}
            </tr>
          </thead>

          <tbody
            ref={tbodyRef}
            tabIndex={0}
            role="rowgroup"
            aria-activedescendant={activeRowId}
            onKeyDown={handleKeyDown}
            onFocus={handleTbodyFocus}
            style={{ outline: 'none' }}
          >
            {virtualRows.length > 0 && (
              <tr aria-hidden="true" style={{ height: virtualRows[0].start, padding: 0, border: 'none' }} />
            )}

            {virtualRows.map(vRow => {
              const d = data[vRow.index]
              const status = statuses[vRow.index]
              const meta = STATUS_META[status]
              const focused = focusedIdx === vRow.index
              const val = isXBar ? d.Avg : d.r
              const isDeleting = deletingId === d.ID
              const isConfirm = confirmDelId === d.ID
              const isNP = isNPRow(d)

              return (
                <tr
                  key={vRow.key}
                  id={`${tableId}-row-${vRow.index}`}
                  role="row"
                  aria-rowindex={vRow.index + 1}
                  aria-selected={focused}
                  style={{ height: ROW_HEIGHT }}
                  className={[
                    styles.row,
                    vRow.index % 2 === 1 ? styles.rowEven : '',
                    // NP row ไม่แสดงสี ooc/warn
                    !isNP && status === 'ooc' ? styles.rowOoc : '',
                    !isNP && status === 'warn' ? styles.rowWarn : '',
                    focused ? styles.rowFocused : '',
                    isNP ? styles.rowNP : '',   // ← class สำหรับ NP (เพิ่มใน CSS)
                  ].filter(Boolean).join(' ')}
                  onClick={() => { navigateTo(vRow.index); setConfirmDelId(null) }}
                  onDoubleClick={() => { if (isAdmin && onEdit) onEdit(d) }}
                >
                  <td className={`${styles.td} ${styles.tdMono}`}>
                    {formatThaiDateTime(d.label)}
                  </td>
                  <td className={`${styles.td} ${styles.tdMono} ${styles.tdUpper}`}>{d.LotMO}</td>
                  <td className={styles.td}>
                    <span className={styles.shiftBadge}>{d.Shift}</span>
                  </td>

                  {([1, 2, 3, 4, 5] as const).map(i => {
                    const xVal = d[`X${i}` as keyof ChartDataPoint] as number | null
                    const hasVal = xVal != null && Number.isFinite(xVal)
                    const outSpec = hasVal && (xVal! > spec.MaxVal || xVal! < spec.MinVal)
                    return (
                      <td
                        key={i}
                        role="gridcell"
                        className={[
                          styles.td, styles.tdNum, styles.tdMono,
                          outSpec ? styles.tdViolation : '',
                        ].filter(Boolean).join(' ')}
                        title={outSpec ? (xVal! > spec.MaxVal ? '▲ Above USL' : '▼ Below LSL') : undefined}
                      >
                        {hasVal ? xVal!.toFixed(2) : (
                          <span style={{ color: 'var(--text-300)', fontWeight: 400 }}>—</span>
                        )}
                      </td>
                    )
                  })}
                  <td
                    className={`${styles.td} ${styles.tdNum} ${styles.tdMono} ${styles.tdPrimary}`}
                  >
                    {isNP ? (
                      <span style={{ color: 'var(--text-300)', fontWeight: 400 }}>—</span>
                    ) : (
                      val != null ? val.toFixed(2) : <span style={{ color: 'var(--text-300)', fontWeight: 400 }}>—</span>
                    )}
                  </td>

                  <td className={styles.td} role="gridcell">
                    {isNP ? (
                      <span className={styles.npBadge}>
                        <span className={styles.statusDot} style={{ background: '#6b7280' }} />
                        NP
                      </span>
                    ) : (
                      <span className={`${styles.statusBadge} ${styles[`status_${status}`]}`}>
                        <span className={styles.statusDot} style={{ background: meta.dotColor }} />
                        {meta.label}
                      </span>
                    )}
                  </td>

                  {isAdmin && (
                    <td className={`${styles.td} ${styles.tdActions}`} onClick={e => e.stopPropagation()}>
                      <span className={styles.tdActionsInner}>
                        {onEdit && (
                          <button
                            className={styles.editBtn}
                            onClick={() => {
                              if (isNP) {
                                // NP row → เปิด insert panel พร้อม pre-fill
                                const dt = d.label ?? ''
                                const datePart = dt.split('T')[0] ?? ''
                                const timePart = dt.split('T')[1]?.slice(0, 5) ?? ''
                                setDraft({
                                  date: datePart,
                                  time: timePart,
                                  lotMO: '',
                                  x1: '', x2: '', x3: '', x4: '', x5: '',
                                })
                                setEditingId(d.ID)
                                setShowInsert(true)
                                setInsertError(null)
                              } else {
                                onEdit(d)
                              }
                            }}
                            type="button"
                          >
                            Edit
                          </button>
                        )}
                        <button
                          className={`${styles.deleteBtn} ${isConfirm ? styles.deleteBtnConfirm : ''}`}
                          onClick={() => handleDeleteRow(d.ID)}
                          disabled={isDeleting}
                          title={isConfirm ? 'Click again to confirm' : 'Delete row'}
                          type="button"
                        >
                          {isDeleting ? '…' : isConfirm ? 'Confirm' : 'Delete'}
                        </button>
                        {isConfirm && (
                          <button
                            className={styles.cancelBtn}
                            onClick={() => setConfirmDelId(null)}
                            type="button"
                          >
                            Cancel
                          </button>
                        )}
                      </span>
                    </td>
                  )}
                </tr>
              )
            })}
            {virtualRows.length > 0 && (
              <tr aria-hidden="true" style={{
                height: totalHeight - virtualRows[virtualRows.length - 1].end,
                padding: 0, border: 'none',
              }} />
            )}
          </tbody>
        </table>
      </div>

      {/* FIX: แสดง insert panel เฉพาะ canInsert */}
      {canInsert && showInsert && (
        <div className={styles.insertPanel}>
          <div className={styles.insertPanelHeader}>
            <span className={styles.insertPanelTitle}>+ New Row</span>
            {insertError && (
              <span className={styles.insertPanelError}>{insertError}</span>
            )}
          </div>

          <div className={styles.insertPanelFields}>

            <div className={styles.insertField} style={{ width: 148, flex: 'none' }}>
              <label className={styles.insertLabel}>Date</label>
              <DateInput
                value={draft.date}
                onChange={v => setDraft(p => ({ ...p, date: v }))}
              />
            </div>

            <div className={styles.insertField} style={{ width: 112, flex: 'none' }}>
              <label className={styles.insertLabel}>Time</label>
              <TimeInput
                value={draft.time}
                onChange={v => setDraft(p => ({ ...p, time: v }))}
              />
            </div>

            <div className={styles.insertField} style={{ width: 56, flex: 'none' }}>
              <label className={styles.insertLabel}>Shift</label>
              <div
                className={styles.insertShiftDerived}
                title="Auto-derived from time — A 07:00–15:09 · B 15:10–22:59 · C 23:00–06:59"
                style={{
                  color: derivedShift !== '—'
                    ? (shiftColor[derivedShift] ?? 'var(--text-700)')
                    : 'var(--text-300)',
                }}
              >
                {derivedShift}
              </div>
            </div>

            <div className={styles.insertField} style={{ width: 140, flex: 'none' }}>
              <label className={styles.insertLabel}>Lot / MO</label>
              <input
                type="text"
                className={`${styles.insertInput} ${styles.insertInputUpper}`}
                value={draft.lotMO ?? ''}
                onChange={e => setDraft(p => ({ ...p, lotMO: e.target.value.toUpperCase() }))}
              />
            </div>

            {(['x1', 'x2', 'x3', 'x4', 'x5'] as const).map((k, i) => (
              <div key={k} className={styles.insertField} style={{ width: 72, flex: 'none' }}>
                <label className={styles.insertLabel}>X{i + 1}</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  className={`${styles.insertInput} ${styles.insertInputNum}`}
                  value={draft[k]}
                  onChange={e => setDraft(p => ({ ...p, [k]: e.target.value }))}
                />
              </div>
            ))}

            <div className={styles.insertField} style={{ width: 72, flex: 'none' }}>
              <label className={styles.insertLabel}>{isXBar ? 'X̄ Avg' : 'R'}</label>
              <div className={styles.insertPreview}>
                {isXBar ? (draftAvgLive ?? '—') : (draftRangeLive ?? '—')}
              </div>
            </div>

            <div className={styles.insertField} style={{ flex: '1 1 auto', minWidth: 120, justifyContent: 'flex-end' }}>
              <label className={styles.insertLabel}>&nbsp;</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className={styles.clearInsertBtn}
                  onClick={() => {
                    setDraft(EMPTY_DRAFT)
                    setInsertError(null)
                    setEditingId(null)  // ← เพิ่ม
                  }}
                  disabled={inserting}
                  type="button"
                >
                  Clear
                </button>
                <button
                  className={styles.saveInsertBtn}
                  onClick={handleInsert}
                  disabled={inserting || !draftValid}
                  type="button"
                >
                  {inserting ? 'Saving…' : 'Save'}
                </button>
              </div>
            </div>

          </div>

          <div className={styles.shiftLegend}>
            <span style={{ color: shiftColor.A }}>● A 07:00–15:09</span>
            <span style={{ color: shiftColor.B }}>● B 15:10–22:59</span>
            <span style={{ color: shiftColor.C }}>● C 23:00–06:59</span>
          </div>

        </div>
      )}
    </div>
  )
}