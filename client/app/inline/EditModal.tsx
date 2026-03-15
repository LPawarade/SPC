'use client'

// ============================================================
// EditModal.tsx — SPC System / Inline Dashboard
// ============================================================

import { useEffect, useState } from 'react'
import { updateInlineRow, deleteInlineRow } from '../lib/api'
import type { ChartDataPoint, InlineSpec } from '../lib/spcTypes'
import topbarStyles from './styles/topbar.module.css'
import styles       from './styles/EditModal.module.css'

export interface EditModalProps {
  point:    ChartDataPoint
  spec:     InlineSpec
  onClose:  () => void
  onSaved:  () => void
  onDelete: () => void
}

export default function EditModal({ point, spec, onClose, onSaved, onDelete }: EditModalProps) {
  const [vals, setVals] = useState(
    [point.X1, point.X2, point.X3, point.X4, point.X5].map(String)
  )
  const [saving,     setSaving]     = useState(false)
  const [deleting,   setDeleting]   = useState(false)
  const [error,      setError]      = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)

  const parsed   = vals.map(v => parseFloat(v))
  const allValid = parsed.every(v => !isNaN(v))
  const avg      = allValid ? parsed.reduce((a, b) => a + b, 0) / 5 : null
  const r        = allValid ? Math.max(...parsed) - Math.min(...parsed) : null

  // Spec status for avg preview
  const avgStatus = avg !== null
    ? avg > spec.MaxVal || avg < spec.MinVal ? 'ooc'
    : avg > spec.UCL    || avg < spec.LCL   ? 'ooc'
    : 'ok'
    : null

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
              <span>{point.label}</span>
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

          {/* Spec reference strip — all 5 limits in a row */}
          <div className={styles.specStrip}>
            <div className={styles.specStripCell}>
              <span className={styles.specStripLabel}>USL</span>
              <span className={`${styles.specStripValue} ${styles.specStripUsl}`}>
                {spec.MaxVal.toFixed(3)}
              </span>
            </div>
            <div className={styles.specStripCell}>
              <span className={styles.specStripLabel}>UCL</span>
              <span className={`${styles.specStripValue} ${styles.specStripUcl}`}>
                {spec.UCL.toFixed(3)}
              </span>
            </div>
            <div className={styles.specStripCell}>
              <span className={styles.specStripLabel}>NOM</span>
              <span className={`${styles.specStripValue} ${styles.specStripNom}`}>
                {spec.AvgVal.toFixed(3)}
              </span>
            </div>
            <div className={styles.specStripCell}>
              <span className={styles.specStripLabel}>LCL</span>
              <span className={`${styles.specStripValue} ${styles.specStripLcl}`}>
                {spec.LCL.toFixed(3)}
              </span>
            </div>
            <div className={styles.specStripCell}>
              <span className={styles.specStripLabel}>LSL</span>
              <span className={`${styles.specStripValue} ${styles.specStripLsl}`}>
                {spec.MinVal.toFixed(3)}
              </span>
            </div>
          </div>

          {/* Section label */}
          <div className={styles.sectionLabel}>Measurements X1 – X5</div>

          {/* Value inputs */}
          <div className={styles.valInputs}>
            {vals.map((v, i) => {
              const num     = parseFloat(v)
              const outSpec = !isNaN(num) && (num > spec.MaxVal || num < spec.MinVal)
              const invalid = isNaN(num) && v !== '' && v !== '-'
              return (
                <div key={i} className={styles.valField}>
                  <label className={styles.valLabel}>X{i + 1}</label>
                  <input
                    type="number"
                    step="0.0001"
                    placeholder="0.0000"
                    className={[
                      styles.valInput,
                      invalid  ? styles.valInputError : '',
                      outSpec  ? styles.valInputWarn  : '',
                    ].join(' ')}
                    value={v}
                    onChange={e =>
                      setVals(p => { const n = [...p]; n[i] = e.target.value; return n })
                    }
                    disabled={saving}
                    aria-label={`X${i + 1} measurement`}
                  />
                  {outSpec && !invalid && (
                    <span className={styles.valWarnText}>
                      {num > spec.MaxVal ? '▲ USL' : '▼ LSL'}
                    </span>
                  )}
                  {invalid && (
                    <span className={styles.valErrorText}>Invalid</span>
                  )}
                </div>
              )
            })}
          </div>

          {/* Section label */}
          <div className={styles.sectionLabel}>Live Preview</div>

          {/* Preview stats */}
          <div className={styles.previewStats}>
            <div
              className={styles.previewStat}
              style={{
                '--stat-color': avgStatus === 'ooc' ? '#dc2626'
                  : avg !== null ? '#1a56db' : 'var(--border-default)',
              } as React.CSSProperties}
            >
              <span className={styles.previewLabel}>X̄ Mean</span>
              <span
                className={styles.previewValue}
                style={{
                  color: avgStatus === 'ooc' ? '#be123c'
                    : avg !== null ? 'var(--accent-700)' : 'var(--text-300)',
                }}
              >
                {avg !== null ? avg.toFixed(4) : '—'}
              </span>
              <span className={styles.previewSub}>
                {avgStatus === 'ooc' ? '⚠ Out of spec' : avg !== null ? 'In range' : 'Enter values'}
              </span>
            </div>

            <div
              className={styles.previewStat}
              style={{
                '--stat-color': r !== null ? '#059669' : 'var(--border-default)',
              } as React.CSSProperties}
            >
              <span className={styles.previewLabel}>R Range</span>
              <span
                className={styles.previewValue}
                style={{ color: r !== null ? '#059669' : 'var(--text-300)' }}
              >
                {r !== null ? r.toFixed(4) : '—'}
              </span>
              <span className={styles.previewSub}>
                {r !== null ? `max − min` : 'Enter values'}
              </span>
            </div>
          </div>

          {error && <p className={styles.modalError}>{error}</p>}
        </div>

        {/* ── Footer ── */}
        <div className={styles.modalFooter}>
          <button
            className={`${topbarStyles.btnDanger} ${confirmDel ? topbarStyles.btnDangerConfirm : ''}`}
            onClick={handleDelete}
            disabled={saving || deleting}
          >
            {deleting ? 'Deleting…' : confirmDel ? '⚠ Confirm Delete' : 'Delete'}
          </button>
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