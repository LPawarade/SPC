'use client'

// ============================================================
// EditModal.tsx — SPC System / Inline Dashboard
// ============================================================

import { useEffect, useState } from 'react'
import { updateInlineRow, deleteInlineRow } from '@/app/lib/api'
import type { ChartDataPoint, InlineSpec } from '@/app/lib/inlineTypes'
import { getXBarStatus, getRStatus } from '@/app/lib/inlineHelpers'  // ← เพิ่ม import
import topbarStyles from '@/app/inline/styles/topbar.module.css'
import styles from './styles/EditModal.module.css'
import { preventScrollChange } from '../utils/inputHelpers'

export interface EditModalProps {
  point: ChartDataPoint
  spec: InlineSpec
  onClose: () => void
  onSaved: () => void
  onDelete: () => void
}

function formatThaiDateTime(raw: string | undefined): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (isNaN(d.getTime())) return raw ?? ''
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  const hh = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${dd}/${mm}/${yyyy} ${hh}.${min} น.`
}

export default function EditModal({ point, spec, onClose, onSaved, onDelete }: EditModalProps) {
  const [vals, setVals] = useState(
    [point.X1, point.X2, point.X3, point.X4, point.X5].map(String)
  )
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)

  const parsed = vals.map(v => parseFloat(v))
  const allValid = parsed.every(v => !isNaN(v))
  const avg = allValid ? parsed.reduce((a, b) => a + b, 0) / 5 : null
  const r = allValid ? Math.max(...parsed) - Math.min(...parsed) : null

  // ← แก้: ใช้ getXBarStatus จาก helpers แทน inline logic
  const avgStatus = avg !== null ? getXBarStatus(avg, spec) : null

  // ← เพิ่ม: rStatus
  const rStatus = r !== null ? getRStatus(r, spec) : null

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
    if (!allValid) return
    setSaving(true); setError(null)
    try {
      await updateInlineRow(point.ID, {
        x1: parsed[0], x2: parsed[1], x3: parsed[2], x4: parsed[3], x5: parsed[4],
      })
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally { setSaving(false) }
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
      <div
        className={styles.modal}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-modal-title"
      >
        {/* ── Header ── */}
        <div className={styles.modalHeader}>
          <div className={styles.modalTitleGroup}>
            <h3 id="edit-modal-title" className={styles.modalTitle}>
              Edit Subgroup
            </h3>
            <div className={styles.modalMeta}>
              <span>{formatThaiDateTime(point.label)}</span>
              <span className={styles.modalMetaDot} />
              <span>{point.LotMO}</span>
              <span className={styles.modalMetaDot} />
              <span>Shift {point.Shift}</span>
            </div>
          </div>
          <button
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Close modal"
          >✕</button>
        </div>

        {/* ── Body ── */}
        <div className={styles.modalBody}>

          {/* Spec reference strip */}
          <div className={styles.specStrip}>
            {[
              { label: 'MAX', value: spec.MaxVal, cls: styles.specStripUsl },
              { label: 'UCL', value: spec.UCL, cls: styles.specStripUcl },
              { label: 'NOM', value: spec.AvgVal, cls: styles.specStripNom },
              { label: 'LCL', value: spec.LCL, cls: styles.specStripLcl },
              { label: 'MIN', value: spec.MinVal, cls: styles.specStripLsl },
            ].map(cell => (
              <div key={cell.label} className={styles.specStripCell}>
                <span className={styles.specStripLabel}>{cell.label}</span>
                <span className={`${styles.specStripValue} ${cell.cls}`}>
                {cell.value != null ? cell.value.toFixed(2) : '—'}
                </span>
              </div>
            ))}
          </div>

          <div className={styles.sectionLabel}>Measurements X1 – X5</div>

          {/* Value inputs */}
          <div className={styles.valInputs}>
            {vals.map((v, i) => {
              const num = parseFloat(v)
              const outSpec = !isNaN(num) && (num > spec.MaxVal || num < spec.MinVal)
              const invalid = isNaN(num) && v !== '' && v !== '-'
              return (
                <div key={i} className={styles.valField}>
                  <label className={styles.valLabel}>X{i + 1}</label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    className={[
                      styles.valInput,
                      invalid ? styles.valInputError : '',
                      outSpec ? styles.valInputWarn : '',
                    ].join(' ')}
                    value={v}
                    onChange={e =>
                      setVals(p => { const n = [...p]; n[i] = e.target.value; return n })
                    }
                    onWheel={preventScrollChange}
                    disabled={saving}
                    aria-label={`X${i + 1} measurement`}
                  />
                  {outSpec && !invalid && (
                    <span className={styles.valWarnText}>
                      {/* {num > spec.MaxVal
                        ? `▲ +${(num - spec.MaxVal).toFixed(2)}`
                        : `▼ -${Math.abs(num - spec.MinVal).toFixed(2)}`} */}
                    </span>
                  )}
                  {/* {outSpec && !invalid && (
                    <span className={styles.valWarnText}>
                      {num > spec.MaxVal ? '▲ USL' : '▼ LSL'}
                    </span>
                  )} */}
                  {invalid && (
                    <span className={styles.valErrorText}>Invalid</span>
                  )}
                </div>
              )
            })}
          </div>

          <div className={styles.sectionLabel}>Live Preview</div>

          {/* Preview stats */}
          <div className={styles.previewStats}>

            {/* ── X̄ Mean ── */}
            <div
              className={styles.previewStat}
              style={{
                '--stat-color': avgStatus === 'ooc' ? '#dc2626'
                  : avgStatus === 'warn' ? '#d97706'
                    : avg !== null ? '#059669'
                      : 'var(--border-default)',
              } as React.CSSProperties}
            >
              <span className={styles.previewLabel}>X̄ Mean</span>
              <span
                className={styles.previewValue}
                style={{
                  // ← แก้: สีตาม status ทั้ง 3 ระดับ
                  color: avgStatus === 'ooc' ? '#dc2626'
                    : avgStatus === 'warn' ? '#d97706'
                      : avg !== null ? '#059669'
                        : 'var(--text-300)',
                }}
              >
                {avg !== null ? avg.toFixed(2) : '—'}
              </span>
              <span className={styles.previewSub}>
                {/* ← แก้: text ตาม status */}
                {avgStatus === 'ooc' ? '⚠ Out of spec'
                  : avgStatus === 'warn' ? '⚠ Near limit'
                    : avg !== null ? 'In range'
                      : 'Enter values'}
              </span>
            </div>

            {/* ── R Range ── */}
            <div
              className={styles.previewStat}
              style={{
                // ← แก้: สีตาม rStatus
                '--stat-color': rStatus === 'ooc' ? '#dc2626'
                  : rStatus === 'warn' ? '#d97706'
                    : r !== null ? '#059669'
                      : 'var(--border-default)',
              } as React.CSSProperties}
            >
              <span className={styles.previewLabel}>R Range</span>
              <span
                className={styles.previewValue}
                style={{
                  // ← แก้: สีตาม rStatus
                  color: rStatus === 'ooc' ? '#dc2626'
                    : rStatus === 'warn' ? '#d97706'
                      : r !== null ? '#059669'
                        : 'var(--text-300)',
                }}
              >
                {r !== null ? r.toFixed(2) : '—'}
              </span>
              <span className={styles.previewSub}>
                {/* ← แก้: text ตาม rStatus */}
                {rStatus === 'ooc' ? '⚠ Exceeds R-UCL'
                  : rStatus === 'warn' ? '⚠ Near R-UCL'
                    : r !== null ? 'max − min'
                      : 'Enter values'}
              </span>
            </div>

          </div>

          {error && <p className={styles.modalError}>{error}</p>}
        </div>

        {/* ── Footer ── */}
        <div className={styles.modalFooter}>
          {/*<button
            className={`${topbarStyles.btnDanger} ${confirmDel ? topbarStyles.btnDangerConfirm : ''}`}
            onClick={handleDelete}
            disabled={saving || deleting}
          >
            {deleting ? 'Deleting…' : confirmDel ? '⚠ Confirm Delete' : 'Delete'}
          </button>*/}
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
                disabled={saving || !allValid}
              >
                {saving ? 'Saving…' : 'Save Changes'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}