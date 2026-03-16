'use client'

// ============================================================
// SPCDataTable.tsx — SPC System / Inline Dashboard
// Virtualized data table with keyboard nav, inline insert,
// row delete — shared by X-Bar and R-Chart views
// ============================================================

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Plus } from 'lucide-react'
import type { ChartDataPoint, InlineSpec, SPCStatus } from '../lib/spcTypes'
import { deleteInlineRow, insertInlineRow } from '../lib/api'
import styles from './styles/SPCDataTable.module.css'
import DateInput from './DateInput'

export type TableMode = 'xbar' | 'r'

interface SPCDataTableProps {
  data:        ChartDataPoint[]
  spec:        InlineSpec
  specId:      number
  mode:        TableMode
  isAdmin?:    boolean
  onEdit?:     (point: ChartDataPoint) => void
  onDeleted?:  () => void
  onInserted?: () => Promise<void> | void   // ← รองรับทั้ง async และ sync
}

interface InsertDraft {
  date:  string   // yyyy-mm-dd
  lotMO: string
  shift: string
  x1: string; x2: string; x3: string; x4: string; x5: string
}

const EMPTY_DRAFT: InsertDraft = {
  date: '', lotMO: '', shift: 'A',
  x1: '', x2: '', x3: '', x4: '', x5: '',
}

// Combine selected date + current time → ISO string
function buildDateTime(dateValue: string): string {
  if (!dateValue) return ''
  const now = new Date()
  return `${dateValue}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`
}

const ROW_HEIGHT   = 38
const OVERSCAN     = 5
const DEFAULT_PAGE = 10

// ── Default column widths (px) ────────────────────────────────────────────
const DEFAULT_COL_WIDTHS: Record<string, number> = {
  idx:      40,
  dateTime: 160,
  lotMO:    140,
  shift:     60,
  x1: 72, x2: 72, x3: 72, x4: 72, x5: 72,
  val:       80,
  status:   130,
  actions:  130,
}
const MIN_COL_WIDTH = 40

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

const STATUS_META = {
  ok:   { label: 'In Control',     dotColor: '#059669' },
  warn: { label: 'Near Limit',     dotColor: '#d97706' },
  ooc:  { label: 'Out of Control', dotColor: '#dc2626' },
}

// ── Format date only (dd/mm/yyyy) ─────────────────────────────────────────
function formatThaiDate(raw: string | undefined): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (isNaN(d.getTime())) return raw ?? ''
  const dd   = String(d.getDate()).padStart(2, '0')
  const mm   = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${dd}/${mm}/${yyyy}`
}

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

// ── Column resize hook ────────────────────────────────────────────────────
function useColResize(initial: Record<string, number>) {
  const [widths, setWidths] = useState<Record<string, number>>(initial)
  const dragState = useRef<{ colKey: string; startX: number; startW: number } | null>(null)

  const onResizeStart = useCallback((colKey: string, e: React.MouseEvent) => {
    e.preventDefault()
    dragState.current = { colKey, startX: e.clientX, startW: widths[colKey] ?? MIN_COL_WIDTH }

    const onMove = (ev: MouseEvent) => {
      if (!dragState.current) return
      const delta = ev.clientX - dragState.current.startX
      const next  = Math.max(MIN_COL_WIDTH, dragState.current.startW + delta)
      setWidths(prev => ({ ...prev, [dragState.current!.colKey]: next }))
    }
    const onUp = () => {
      dragState.current = null
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup',   onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup',   onUp)
  }, [widths])

  return { widths, onResizeStart }
}

// ─────────────────────────────────────────────────────────────────────────────
export default function SPCDataTable({
  data, spec, specId, mode, isAdmin, onEdit, onDeleted, onInserted,
}: SPCDataTableProps) {
  const isXBar  = mode === 'xbar'
  const tableId = useId()

  const [focusedIdx,   setFocusedIdx]   = useState<number | null>(null)
  const [deletingId,   setDeletingId]   = useState<number | null>(null)
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null)
  const [showInsert,   setShowInsert]   = useState(false)
  const [draft,        setDraft]        = useState<InsertDraft>(EMPTY_DRAFT)
  const [inserting,    setInserting]    = useState(false)
  const [insertError,  setInsertError]  = useState<string | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const tbodyRef  = useRef<HTMLTableSectionElement>(null)
  const pageSize  = useDynamicPageSize(scrollRef)

  const { widths, onResizeStart } = useColResize(DEFAULT_COL_WIDTHS)

  const virtualizer = useVirtualizer({
    count:            data.length,
    getScrollElement: () => scrollRef.current,
    estimateSize:     () => ROW_HEIGHT,
    overscan:         OVERSCAN,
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

  // ── Derived insert values ─────────────────────────────────────────────────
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
      Boolean((draft.lotMO ?? '').trim()) &&
      Boolean(draft.shift) &&
      draftParsed.length === 5 &&
      draftParsed.every(v => Number.isFinite(v)),
    [draft.date, draft.lotMO, draft.shift, draftParsed],
  )

  // ── Keyboard nav ──────────────────────────────────────────────────────────
  const navigateTo = useCallback((idx: number) => {
    const clamped = Math.max(0, Math.min(idx, data.length - 1))
    virtualizer.scrollToIndex(clamped, { align: 'auto' })
    setFocusedIdx(clamped)
    if (document.activeElement !== tbodyRef.current) tbodyRef.current?.focus()
  }, [data.length, virtualizer])

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTableSectionElement>) => {
    const cur = focusedIdx ?? 0
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); navigateTo(cur + 1);         break
      case 'ArrowUp':   e.preventDefault(); navigateTo(cur - 1);         break
      case 'Home':      e.preventDefault(); navigateTo(0);               break
      case 'End':       e.preventDefault(); navigateTo(data.length - 1); break
      case 'PageDown':  e.preventDefault(); navigateTo(cur + pageSize);  break
      case 'PageUp':    e.preventDefault(); navigateTo(cur - pageSize);  break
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

  // ── Delete ────────────────────────────────────────────────────────────────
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

  // ── Insert ────────────────────────────────────────────────────────────────
  const handleInsert = useCallback(async () => {
    if (!draftValid) {
      console.warn('handleInsert: draftValid is false', {
        date: draft.date,
        lotMO: draft.lotMO,
        shift: draft.shift,
        draftParsed,
      })
      return
    }

    const dateTime = buildDateTime(draft.date)
    if (!dateTime) {
      setInsertError('Invalid date — please select a date')
      return
    }

    setInserting(true)
    setInsertError(null)

    try {
      await insertInlineRow({
        specId,
        dateTime,
        lotMO: (draft.lotMO ?? '').trim(),
        shift: draft.shift,
        x1: draftParsed[0],
        x2: draftParsed[1],
        x3: draftParsed[2],
        x4: draftParsed[3],
        x5: draftParsed[4],
      })

      // ── รอ refetch เสร็จก่อน แล้วค่อยปิด panel ──────────────────────────
      // await ที่นี่ทำให้ "Saving…" แสดงจนกว่าตารางจะอัปเดตแล้ว
      // จึงไม่ดูเหมือน "ไม่มีอะไรเกิดขึ้น"
      await onInserted?.()

      setDraft(EMPTY_DRAFT)
      setShowInsert(false)
    } catch (e) {
      console.error('insertInlineRow error:', e)
      setInsertError(e instanceof Error ? e.message : 'Insert failed')
    } finally {
      setInserting(false)
    }
  }, [draftValid, draft, draftParsed, specId, onInserted])

  const activeRowId = focusedIdx !== null ? `${tableId}-row-${focusedIdx}` : undefined

  // ── Resize handle ─────────────────────────────────────────────────────────
  const ResizeHandle = ({ colKey }: { colKey: string }) => (
    <span
      className={styles.resizeHandle}
      onMouseDown={e => onResizeStart(colKey, e)}
      onClick={e => e.stopPropagation()}
      aria-hidden="true"
    />
  )

  // ─────────────────────────────────────────────────────────────────────────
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

        {isAdmin && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className={styles.hintCount}>{data.length.toLocaleString()} rows</span>
            <button
              className={`${styles.insertBtn} ${showInsert ? styles.insertBtnActive : ''}`}
              onClick={() => { setShowInsert(p => !p); setInsertError(null) }}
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
            <col style={{ width: widths.idx }} />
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
              <th className={`${styles.th} ${styles.thIdx}`}>
                # <ResizeHandle colKey="idx" />
              </th>
              <th className={styles.th}>
                Date / Time <ResizeHandle colKey="dateTime" />
              </th>
              <th className={styles.th}>
                Lot / MO <ResizeHandle colKey="lotMO" />
              </th>
              <th className={styles.th}>
                Shift <ResizeHandle colKey="shift" />
              </th>
              {[1, 2, 3, 4, 5].map(n => (
                <th key={n} className={`${styles.th} ${styles.thNum}`}>
                  X{n} <ResizeHandle colKey={`x${n}`} />
                </th>
              ))}
              <th className={`${styles.th} ${styles.thNum}`}>
                {isXBar ? 'X̄ Avg' : 'R Range'} <ResizeHandle colKey="val" />
              </th>
              <th className={styles.th}>
                Status <ResizeHandle colKey="status" />
              </th>
              {isAdmin && (
                <th className={styles.th}>
                  Actions <ResizeHandle colKey="actions" />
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
              const d          = data[vRow.index]
              const status     = statuses[vRow.index]
              const meta       = STATUS_META[status]
              const focused    = focusedIdx === vRow.index
              const val        = isXBar ? d.Avg : d.r
              const isDeleting = deletingId === d.ID
              const isConfirm  = confirmDelId === d.ID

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
                    status === 'ooc'  ? styles.rowOoc     : '',
                    status === 'warn' ? styles.rowWarn    : '',
                    focused           ? styles.rowFocused : '',
                  ].filter(Boolean).join(' ')}
                  onClick={() => { navigateTo(vRow.index); setConfirmDelId(null) }}
                  onDoubleClick={() => { if (isAdmin && onEdit) onEdit(d) }}
                >
                  <td className={`${styles.td} ${styles.tdIdx}`}>{vRow.index + 1}</td>
                  <td className={`${styles.td} ${styles.tdMono}`}>
                    {formatThaiDate(d.label)}
                  </td>
                  <td className={`${styles.td} ${styles.tdMono}`}>{d.LotMO}</td>
                  <td className={styles.td}>
                    <span className={styles.shiftBadge}>{d.Shift}</span>
                  </td>

                  {([1, 2, 3, 4, 5] as const).map(i => {
                    const xVal    = d[`X${i}` as keyof ChartDataPoint] as number
                    const outSpec = xVal > spec.MaxVal || xVal < spec.MinVal
                    return (
                      <td
                        key={i}
                        role="gridcell"
                        className={[
                          styles.td, styles.tdNum, styles.tdMono,
                          outSpec ? styles.tdViolation : '',
                        ].filter(Boolean).join(' ')}
                        title={outSpec ? (xVal > spec.MaxVal ? '▲ Above USL' : '▼ Below LSL') : undefined}
                      >
                        {xVal.toFixed(2)}
                      </td>
                    )
                  })}

                  <td className={`${styles.td} ${styles.tdNum} ${styles.tdMono} ${styles.tdPrimary}`}>
                    {val.toFixed(2)}
                  </td>

                  <td className={styles.td} role="gridcell">
                    <span className={`${styles.statusBadge} ${styles[`status_${status}`]}`}>
                      <span className={styles.statusDot} style={{ background: meta.dotColor }} />
                      {meta.label}
                    </span>
                  </td>

                  {isAdmin && (
                    <td className={`${styles.td} ${styles.tdActions}`} onClick={e => e.stopPropagation()}>
                      {onEdit && (
                        <button
                          className={styles.editBtn}
                          onClick={() => onEdit(d)}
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
                        {isDeleting ? '…' : isConfirm ? '⚠ Confirm' : 'Delete'}
                      </button>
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

      {/* ── Insert panel ── */}
      {isAdmin && showInsert && (
        <div className={styles.insertPanel}>
          <div className={styles.insertPanelHeader}>
            <span className={styles.insertPanelTitle}>+ New Row</span>
            {insertError && (
              <span className={styles.insertPanelError}>{insertError}</span>
            )}
          </div>

          <div className={styles.insertPanelFields}>

            {/* Date */}
            <div className={styles.insertField} style={{ maxWidth: 150 }}>
              <label className={styles.insertLabel}>Date</label>
              <DateInput
                value={draft.date}
                onChange={v => setDraft(p => ({ ...p, date: v }))}
              />
            </div>

            {/* Lot / MO */}
            <div className={styles.insertField}>
              <label className={styles.insertLabel}>Lot / MO</label>
              <input
                type="text"
                className={styles.insertInput}
                value={draft.lotMO}
                onChange={e => setDraft(p => ({ ...p, lotMO: e.target.value }))}
              />
            </div>

            {/* Shift */}
            <div className={styles.insertField} style={{ maxWidth: 80 }}>
              <label className={styles.insertLabel}>Shift</label>
              <select
                className={styles.insertInputBorderless}
                value={draft.shift}
                onChange={e => setDraft(p => ({ ...p, shift: e.target.value }))}
              >
                <option value="A">A</option>
                <option value="B">B</option>
                <option value="C">C</option>
              </select>
            </div>

            {/* X1–X5 */}
            {(['x1', 'x2', 'x3', 'x4', 'x5'] as const).map((k, i) => (
              <div key={k} className={styles.insertField} style={{ maxWidth: 90 }}>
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

            {/* Live preview */}
            <div className={styles.insertField} style={{ maxWidth: 90 }}>
              <label className={styles.insertLabel}>{isXBar ? 'X̄ Avg' : 'R'}</label>
              <div className={styles.insertPreview}>
                {isXBar ? (draftAvgLive ?? '—') : (draftRangeLive ?? '—')}
              </div>
            </div>

            {/* Actions */}
            <div className={styles.insertField} style={{ justifyContent: 'flex-end' }}>
              <label className={styles.insertLabel}>&nbsp;</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className={styles.clearInsertBtn}
                  onClick={() => { setDraft(EMPTY_DRAFT); setInsertError(null) }}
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
        </div>
      )}
    </div>
  )
}