'use client'

// DailyEditModal.tsx — Edit/Delete a single RefrigDailyRecord (5-min interval)
// Pattern mirrors TempEditModal but adapted for RefrigDailyRecord fields

import { useEffect, useState } from 'react'
import type { RefrigDailyRecord, RefrigDailySpec } from '@/app/lib/offlineTypes'
import topbarStyles from '@/app/inline/styles/topbar.module.css'
import styles from '@/app/components/styles/EditModal.module.css'
import { deleteOfflineRow, updateOfflineRow } from '@/app/lib/api'
import { preventPageUpDown, preventScrollChange } from '@/app/utils/inputHelpers'

export interface DailyEditModalProps {
  record: RefrigDailyRecord
  spec: RefrigDailySpec
  onClose: () => void
  onSaved: (updated: RefrigDailyRecord) => void
  onDelete: (id: number) => void
}

// ── Helpers ───────────────────────────────────────────────────────────────
function fmtDate(d: string): string {
  const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}`
}
function fmtTime(t: string): string { return t.slice(0, 5) }

function getDailyStatus(temp: number, spec: RefrigDailySpec): 'ok' | 'warn' | 'ooc' {
  if (temp > spec.specMax || temp < spec.specMin) return 'ooc'
  if (temp > spec.upperControl || temp < spec.lowerControl) return 'warn'
  return 'ok'
}

function getJudge(temp: number, spec: RefrigDailySpec): 'OK' | 'NG' {
  return temp >= spec.specMin && temp <= spec.specMax ? 'OK' : 'NG'
}

const STATUS_COLOR = { ok: '#059669', warn: '#d97706', ooc: '#dc2626' }
const SHIFT_COLOR: Record<string, string> = { A: '#2563eb',
    B: '#ea580c',
    C: '#7c3aed', }

// ══════════════════════════════════════════════════════════════════════════
export default function DailyEditModal({
  record, spec, onClose, onSaved, onDelete,
}: DailyEditModalProps) {
  const [tempVal, setTempVal] = useState(String(record.temp))
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)

  const parsed = parseFloat(tempVal)
  const isValid = !isNaN(parsed)
  const status = isValid ? getDailyStatus(parsed, spec) : null
  const outSpec = isValid && (parsed > spec.specMax || parsed < spec.specMin)
  const invalid = tempVal !== '' && tempVal !== '-' && isNaN(parsed)

  // ESC + scroll lock
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', handler)
      document.body.style.overflow = prev
    }
  }, [onClose])

  const handleSave = async () => {
    if (!isValid) return
    setSaving(true); setError(null)
    try {
      await updateOfflineRow(record.id, {
        process: 'Frige',
        avg: parsed,
      })
      onSaved({ ...record, temp: parsed, judge: getJudge(parsed, spec) })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally { setSaving(false) }
  }

  const handleDelete = async () => {
    if (!confirmDel) { setConfirmDel(true); return }
    setDeleting(true); setError(null)
    try {
      await deleteOfflineRow(record.id)
      onDelete(record.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed')
      setDeleting(false)
    }
  }

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div
        className={styles.modal}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="daily-edit-title"
      >
        {/* ── Header ───────────────────────────────────────────────────── */}
        <div className={styles.modalHeader}>
          <div className={styles.modalTitleGroup}>
            <h3 id="daily-edit-title" className={styles.modalTitle}>
              Edit Daily Record
            </h3>
            <div className={styles.modalMeta}>
              <span>{fmtDate(record.date)}</span>
              <span className={styles.modalMetaDot} />
              <span>{fmtTime(record.time)}</span>
              <span className={styles.modalMetaDot} />
              <span style={{ color: SHIFT_COLOR[record.shift], fontWeight: 700 }}>
                Shift {record.shift}
              </span>
              <span className={styles.modalMetaDot} />
              <span>{record.mcNo}</span>
            </div>
          </div>
          <button className={styles.closeBtn} onClick={onClose} aria-label="Close">✕</button>
        </div>

        {/* ── Body ─────────────────────────────────────────────────────── */}
        <div className={styles.modalBody}>

          {/* Spec reference strip */}
          <div className={styles.specStrip}>
            {[
              { label: 'USL', value: spec.specMax, cls: styles.specStripUsl },
              { label: 'UCL', value: spec.upperControl, cls: styles.specStripUcl },
              { label: 'CL', value: spec.control, cls: styles.specStripNom },
              { label: 'LCL', value: spec.lowerControl, cls: styles.specStripLcl },
              { label: 'LSL', value: spec.specMin, cls: styles.specStripLsl },
            ].map(cell => (
              <div key={cell.label} className={styles.specStripCell}>
                <span className={styles.specStripLabel}>{cell.label}</span>
                <span className={`${styles.specStripValue} ${cell.cls}`}>
                  {Number(cell.value).toFixed(1)}
                </span>
              </div>
            ))}
          </div>

          {/* Section label */}
          <div className={styles.sectionLabel}>Temperature ({spec.unit})</div>

          {/* Single value input */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
            <input
              type="number"
              step="0.01"
              placeholder="0.00"
              className={[
                styles.valInput,
                invalid ? styles.valInputError : '',
                outSpec ? styles.valInputWarn : '',
              ].filter(Boolean).join(' ')}
              style={{ width: 180, textAlign: 'center', fontSize: '1.25rem', height: 52 }}
              value={tempVal}
              onChange={e => { setTempVal(e.target.value); setError(null) }}
              onWheel={preventScrollChange}
              onKeyDown={preventPageUpDown}
              disabled={saving}
              autoFocus
            />
            {outSpec && !invalid && (
              <span className={styles.valWarnText}>
                {/* {parsed > spec.specMax
                  ? `▲ +${(parsed - spec.specMax).toFixed(2)}`
                  : `▼ -${Math.abs(parsed - spec.specMin).toFixed(2)}`} */}
              </span>
            )}
            {/* {outSpec && !invalid && (
              <span className={styles.valWarnText}>
                {parsed > spec.specMax
                  ? `Above USL (${spec.specMax})`
                  : `Below LSL (${spec.specMin})`}
              </span>
            )} */}
            {invalid && <span className={styles.valErrorText}>Invalid number</span>}
          </div>

          {/* Live preview */}
          <div className={styles.sectionLabel}>Live Preview</div>
          <div className={styles.previewStats} style={{ gridTemplateColumns: '1fr 1fr' }}>

            {/* Temperature status */}
            <div
              className={styles.previewStat}
              style={{
                '--stat-color': status ? STATUS_COLOR[status] : 'var(--border-default)',
              } as React.CSSProperties}
            >
              <span className={styles.previewLabel}>Temperature</span>
              <span
                className={styles.previewValue}
                style={{ color: status ? STATUS_COLOR[status] : 'var(--text-300)' }}
              >
                {isValid ? `${parsed.toFixed(2)} ${spec.unit}` : '—'}
              </span>
              <span className={styles.previewSub}>
                {status === 'ooc' ? 'Out of control'
                  : status === 'warn' ? 'Near limit'
                    : isValid ? 'In range'
                      : 'Enter value'}
              </span>
            </div>

            {/* Judgement */}
            <div
              className={styles.previewStat}
              style={{
                '--stat-color': isValid ? '#185FA5' : 'var(--border-default)',
              } as React.CSSProperties}
            >
              <span className={styles.previewLabel}>Judgement</span>
              <span
                className={styles.previewValue}
                style={{ color: isValid ? (outSpec ? '#dc2626' : '#059669') : 'var(--text-300)' }}
              >
                {isValid ? (outSpec ? 'NG' : 'OK') : '—'}
              </span>
              <span className={styles.previewSub}>
                {isValid
                  ? `Range: ${spec.specMin} ~ ${spec.specMax}`
                  : 'Enter value'}
              </span>
            </div>
          </div>

          {error && <p className={styles.modalError}>{error}</p>}
        </div>

        {/* ── Footer ───────────────────────────────────────────────────── */}
        <div className={styles.modalFooter}>
          {/* <button
            className={`${topbarStyles.btnDanger} ${confirmDel ? topbarStyles.btnDangerConfirm : ''}`}
            onClick={handleDelete}
            disabled={saving || deleting}
          >
            {deleting ? 'Deleting...' : confirmDel ? 'Confirm Delete' : 'Delete'}
          </button> */}
          {confirmDel && (
            <button
              className={topbarStyles.btnSecondary}
              onClick={() => setConfirmDel(false)}
              disabled={deleting}
            >
              Cancel
            </button>
          )}
          <span style={{ flex: 1 }} />
          {!confirmDel && (
            <>
              <button
                className={topbarStyles.btnSecondary}
                onClick={onClose}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                className={topbarStyles.btnPrimary}
                onClick={handleSave}
                disabled={saving || !isValid}
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}