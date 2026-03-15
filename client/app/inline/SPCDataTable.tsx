'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { AlertTriangle, CheckCircle2, Plus } from 'lucide-react'
import type { ChartDataPoint, InlineSpec, SPCStatus } from '../lib/spcTypes'
import { deleteInlineRow, insertInlineRow } from '../lib/api'
import styles from './SPCDataTable.module.css'

// ── Types ──────────────────────────────────────────────────────────────────
export type TableMode = 'xbar' | 'r'

interface SPCDataTableProps {
  data:        ChartDataPoint[]
  spec:        InlineSpec
  specId:      number
  mode:        TableMode
  isAdmin?:    boolean
  onEdit?:     (point: ChartDataPoint) => void
  onDeleted?:  () => void   // parent re-fetches
  onInserted?: () => void   // parent re-fetches
}

// ── Insert row state ───────────────────────────────────────────────────────
interface InsertDraft {
  dateTime: string
  lotMO:    string
  shift:    string
  x1: string; x2: string; x3: string; x4: string; x5: string
}

const EMPTY_DRAFT: InsertDraft = {
  dateTime: '', lotMO: '', shift: 'A',
  x1: '', x2: '', x3: '', x4: '', x5: '',
}

// ── Constants ──────────────────────────────────────────────────────────────
const ROW_HEIGHT   = 38
const OVERSCAN     = 5
const DEFAULT_PAGE = 10

// ── Status helpers ─────────────────────────────────────────────────────────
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
const STATUS_META: Record<SPCStatus, { label: string; icon: typeof CheckCircle2 }> = {
  ok:   { label: 'In Control',     icon: CheckCircle2  },
  warn: { label: 'Near Limit',     icon: AlertTriangle },
  ooc:  { label: 'Out of Control', icon: AlertTriangle },
}

// ── Dynamic page size ──────────────────────────────────────────────────────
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

// ─────────────────────────────────────────────────────────────────────────────
export default function SPCDataTable({
  data, spec, specId, mode, isAdmin, onEdit, onDeleted, onInserted,
}: SPCDataTableProps) {
  const isXBar  = mode === 'xbar'
  const tableId = useId()

  const [focusedIdx,  setFocusedIdx]  = useState<number | null>(null)
  const [deletingId,  setDeletingId]  = useState<number | null>(null)
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null)
  const [showInsert,  setShowInsert]  = useState(false)
  const [draft,       setDraft]       = useState<InsertDraft>(EMPTY_DRAFT)
  const [inserting,   setInserting]   = useState(false)
  const [insertError, setInsertError] = useState<string | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const tbodyRef  = useRef<HTMLTableSectionElement>(null)
  const pageSize  = useDynamicPageSize(scrollRef)

  // ── Virtualizer ──────────────────────────────────────────────────────────
  const virtualizer = useVirtualizer({
    count:            data.length,
    getScrollElement: () => scrollRef.current,
    estimateSize:     () => ROW_HEIGHT,
    overscan:         OVERSCAN,
  })
  const virtualRows = virtualizer.getVirtualItems()
  const totalHeight = virtualizer.getTotalSize()

  // ── Statuses ─────────────────────────────────────────────────────────────
  const statuses = useMemo<SPCStatus[]>(
    () => data.map(d => isXBar ? getXBarStatus(d.Avg, spec) : getRStatus(d.r, spec)),
    [data, spec, isXBar],
  )
  const counts = useMemo(() => {
    let ok = 0, warn = 0, ooc = 0
    for (const s of statuses) { if (s==='ok') ok++; else if (s==='warn') warn++; else ooc++ }
    return { ok, warn, ooc }
  }, [statuses])

  // ── Navigation ────────────────────────────────────────────────────────────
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
          e.preventDefault(); onEdit(data[focusedIdx])
        }
        break
    }
  }, [focusedIdx, navigateTo, data, isAdmin, onEdit, pageSize])

  const handleTbodyFocus = useCallback((e: React.FocusEvent<HTMLTableSectionElement>) => {
    if (e.target !== e.currentTarget && focusedIdx !== null) return
    if (focusedIdx === null) navigateTo(0)
  }, [focusedIdx, navigateTo])

  // ── Delete row ────────────────────────────────────────────────────────────
  const handleDeleteRow = useCallback(async (id: number) => {
    if (confirmDelId !== id) { setConfirmDelId(id); return }
    setDeletingId(id); setConfirmDelId(null)
    try {
      await deleteInlineRow(id)
      onDeleted?.()   // parent re-fetches
    } catch {
      // reset on error — row stays
    } finally {
      setDeletingId(null)
    }
  }, [confirmDelId, onDeleted])

  // ── Insert row ────────────────────────────────────────────────────────────
  // ── Insert validation — explicit Boolean() ป้องกัน string truthy ผิด ──────
  const draftParsed = [draft.x1, draft.x2, draft.x3, draft.x4, draft.x5].map(v => parseFloat(v))
  const draftValid  = Boolean(draft.dateTime)
                   && Boolean(draft.lotMO.trim())
                   && Boolean(draft.shift)
                   && draftParsed.every(v => Number.isFinite(v))

  const handleInsert = async () => {
    if (!draftValid) return
    setInserting(true); setInsertError(null)
    try {
      const row = await insertInlineRow({
        specId,
        dateTime: draft.dateTime,
        lotMO:    draft.lotMO,
        shift:    draft.shift,
        x1: draftParsed[0], x2: draftParsed[1], x3: draftParsed[2],
        x4: draftParsed[3], x5: draftParsed[4],
      })
      onInserted?.()   // parent re-fetches
      setDraft(EMPTY_DRAFT)
      setShowInsert(false)
    } catch (e) {
      setInsertError(e instanceof Error ? e.message : 'Insert failed')
    } finally {
      setInserting(false)
    }
  }

  const activeRowId = focusedIdx !== null ? `${tableId}-row-${focusedIdx}` : undefined

  return (
    <div className={styles.wrap}>

      {/* ── Toolbar: hint + Insert button ── */}
      <div className={styles.toolbar}>
        <div className={styles.hint} aria-hidden="true">
          <span className={styles.hintKey}>↑↓</span> Navigate
          <span className={styles.hintSep} />
          <span className={styles.hintKey}>Home</span>
          <span className={styles.hintKey}>End</span>
          <span className={styles.hintMuted}>First / Last</span>
          <span className={styles.hintSep} />
          <span className={styles.hintKey}>PgUp</span>
          <span className={styles.hintKey}>PgDn</span>
          <span className={styles.hintMuted}>±{pageSize} rows</span>
          {isAdmin && onEdit && (
            <>
              <span className={styles.hintSep} />
              <span className={styles.hintKey}>Enter</span>
              <span className={styles.hintMuted}>Edit row</span>
            </>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className={styles.hintCount}>{data.length.toLocaleString()} rows</span>
          {isAdmin && (
            <button
              className={`${styles.insertBtn} ${showInsert ? styles.insertBtnActive : ''}`}
              onClick={() => { setShowInsert(p => !p); setInsertError(null) }}
            >
              <Plus size={12} />
              {showInsert ? 'Cancel' : 'Insert'}
            </button>
          )}
        </div>
      </div>

      {/* ── Summary bar ── */}
      <div className={styles.summary}>
        <span className={styles.summaryTotal}>{data.length.toLocaleString()} subgroups</span>
        <span className={styles.summarySep} />
        <span className={`${styles.summaryItem} ${styles.summaryOk}`}>
          <CheckCircle2 size={11} />{counts.ok.toLocaleString()} In Control
        </span>
        {counts.warn > 0 && (
          <span className={`${styles.summaryItem} ${styles.summaryWarn}`}>
            <AlertTriangle size={11} />{counts.warn.toLocaleString()} Near Limit
          </span>
        )}
        {counts.ooc > 0 && (
          <span className={`${styles.summaryItem} ${styles.summaryOoc}`}>
            <AlertTriangle size={11} />{counts.ooc.toLocaleString()} Out of Control
          </span>
        )}
      </div>

      {/* ── Scroll container ── */}
      <div className={styles.scroll} ref={scrollRef}>
        <table className={styles.table} role="grid" aria-rowcount={data.length}>
          <thead>
            <tr>
              <th className={`${styles.th} ${styles.thIdx}`}>#</th>
              <th className={styles.th}>Timestamp</th>
              <th className={styles.th}>LotMO</th>
              <th className={styles.th}>Shift</th>
              {[1,2,3,4,5].map(n => (
                <th key={n} className={`${styles.th} ${styles.thNum}`}>X{n}</th>
              ))}
              <th className={`${styles.th} ${styles.thNum}`}>{isXBar ? 'X̄ Avg' : 'R Range'}</th>
              <th className={styles.th}>Status</th>
              {isAdmin && <th className={styles.th} style={{ width: 120 }}>Actions</th>}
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
            {/* Top spacer */}
            {virtualRows.length > 0 && (
              <tr aria-hidden="true" style={{ height: virtualRows[0].start, padding: 0, border: 'none' }} />
            )}

            {virtualRows.map(vRow => {
              const d         = data[vRow.index]
              const status    = statuses[vRow.index]
              const meta      = STATUS_META[status]
              const Icon      = meta.icon
              const focused   = focusedIdx === vRow.index
              const val       = isXBar ? d.Avg : d.r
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
                    isAdmin && onEdit ? styles.rowEditable: '',
                  ].filter(Boolean).join(' ')}
                  onClick={() => { navigateTo(vRow.index); setConfirmDelId(null) }}
                  onDoubleClick={() => { if (isAdmin && onEdit) onEdit(d) }}
                >
                  <td className={`${styles.td} ${styles.tdIdx}`}>{vRow.index + 1}</td>
                  <td className={`${styles.td} ${styles.tdMono}`}>{d.label}</td>
                  <td className={`${styles.td} ${styles.tdMono}`}>{d.LotMO}</td>
                  <td className={styles.td}>
                    <span className={styles.shiftBadge}>Shift {d.Shift}</span>
                  </td>
                  {([1,2,3,4,5] as const).map(i => {
                    const xVal    = d[`X${i}` as keyof ChartDataPoint] as number
                    const outSpec = xVal > spec.MaxVal || xVal < spec.MinVal
                    return (
                      <td key={i} role="gridcell"
                        className={[styles.td, styles.tdNum, styles.tdMono, outSpec ? styles.tdViolation : ''].filter(Boolean).join(' ')}
                        title={outSpec ? `${xVal > spec.MaxVal ? '▲ Above USL' : '▼ Below LSL'}` : undefined}
                      >
                        {xVal.toFixed(4)}
                      </td>
                    )
                  })}
                  <td className={`${styles.td} ${styles.tdNum} ${styles.tdMono} ${styles.tdPrimary}`}>
                    {val.toFixed(4)}
                  </td>
                  <td className={styles.td} role="gridcell">
                    <span className={`${styles.statusBadge} ${styles[`status_${status}`]}`}>
                      <Icon size={10} />{meta.label}
                    </span>
                  </td>
                  {isAdmin && (
                    <td className={`${styles.td} ${styles.tdActions}`} onClick={e => e.stopPropagation()}>
                      {onEdit && (
                        <button className={styles.editBtn} onClick={() => onEdit(d)}>Edit</button>
                      )}
                      <button
                        className={`${styles.deleteBtn} ${isConfirm ? styles.deleteBtnConfirm : ''}`}
                        onClick={() => handleDeleteRow(d.ID)}
                        disabled={isDeleting}
                        title={isConfirm ? 'Click again to confirm delete' : 'Delete row'}
                      >
                        {isDeleting ? '…' : isConfirm ? '⚠ Confirm' : 'Delete'}
                      </button>
                    </td>
                  )}
                </tr>
              )
            })}

            {/* Bottom spacer */}
            {virtualRows.length > 0 && (
              <tr aria-hidden="true" style={{
                height: totalHeight - virtualRows[virtualRows.length - 1].end,
                padding: 0, border: 'none',
              }} />
            )}
          </tbody>
        </table>
      </div>

      {/* ── Footer ── */}
      {focusedIdx !== null && (
        <div className={styles.footer} aria-live="polite" aria-atomic="true">
          <span className={styles.footerPos}>
            Row {(focusedIdx + 1).toLocaleString()} / {data.length.toLocaleString()}
          </span>
          {isAdmin && onEdit && (
            <span className={styles.footerHint}>
              <kbd>Enter</kbd> or double-click to edit
            </span>
          )}
        </div>
      )}

      {/* ── Insert panel — ใต้ตาราง มองเห็นเสมอ ── */}
      {isAdmin && showInsert && (
        <div className={styles.insertPanel}>
          <div className={styles.insertPanelHeader}>
            <span className={styles.insertPanelTitle}>+ New Row</span>
            {insertError && <span className={styles.insertPanelError}>{insertError}</span>}
          </div>
          <div className={styles.insertPanelFields}>

            <div className={styles.insertField}>
              <label className={styles.insertLabel}>DateTime</label>
              <input type="datetime-local" className={styles.insertInput}
                value={draft.dateTime}
                onChange={e => setDraft(p => ({ ...p, dateTime: e.target.value }))} />
            </div>

            <div className={styles.insertField}>
              <label className={styles.insertLabel}>LotMO</label>
              <input type="text" placeholder="LotMO" className={styles.insertInput}
                value={draft.lotMO}
                onChange={e => setDraft(p => ({ ...p, lotMO: e.target.value }))} />
            </div>

            <div className={styles.insertField} style={{ maxWidth: 80 }}>
              <label className={styles.insertLabel}>Shift</label>
              <select className={styles.insertInput}
                value={draft.shift}
                onChange={e => setDraft(p => ({ ...p, shift: e.target.value }))}>
                <option value="A">A</option>
                <option value="B">B</option>
                <option value="C">C</option>
              </select>
            </div>

            {(['x1','x2','x3','x4','x5'] as const).map((k, i) => (
              <div key={k} className={styles.insertField} style={{ maxWidth: 90 }}>
                <label className={styles.insertLabel}>X{i + 1}</label>
                <input type="number" step="any" placeholder="0.0000"
                  className={`${styles.insertInput} ${styles.insertInputNum}`}
                  value={draft[k]}
                  onChange={e => setDraft(p => ({ ...p, [k]: e.target.value }))} />
              </div>
            ))}

            {/* Preview */}
            <div className={styles.insertField} style={{ maxWidth: 90 }}>
              <label className={styles.insertLabel}>{isXBar ? 'X̄ Avg' : 'R Range'}</label>
              <div className={styles.insertPreview}>
                {draftParsed.every(v => Number.isFinite(v))
                  ? isXBar
                    ? (draftParsed.reduce((a,b) => a+b,0) / 5).toFixed(4)
                    : (Math.max(...draftParsed) - Math.min(...draftParsed)).toFixed(4)
                  : '—'
                }
              </div>
            </div>

            <div className={styles.insertField} style={{ justifyContent: 'flex-end' }}>
              <label className={styles.insertLabel}>&nbsp;</label>
              <button
                className={styles.saveInsertBtn}
                onClick={handleInsert}
                disabled={inserting || !draftValid}
                title={!draftValid ? 'Fill in all fields first' : 'Save new row'}
              >
                {inserting ? 'Saving…' : 'Save'}
              </button>
            </div>

          </div>
        </div>
      )}
    </div>
  )
}