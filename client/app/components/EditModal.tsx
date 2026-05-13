'use client'

// ============================================================
// EditModal.tsx — SPC System / Inline Dashboard
// ============================================================

import { useEffect, useState } from 'react'
import { updateInlineRow, deleteInlineRow } from '@/app/lib/api'
import type { ChartDataPoint, InlineSpec } from '@/app/lib/inlineTypes'
import { getXBarStatus, getRStatus, deriveShift } from '@/app/lib/inlineHelpers'
import topbarStyles from '@/app/inline/styles/topbar.module.css'
import styles from './styles/EditModal.module.css'
import { preventScrollChange } from '../utils/inputHelpers'

export interface EditModalProps {
  point: ChartDataPoint
  spec: InlineSpec
  processId?: number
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
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${dd}/${mm}/${yyyy} ${hh}:${min}:${ss}`
}

export default function EditModal({ point, spec, processId, onClose, onSaved, onDelete }: EditModalProps) {
  const [vals, setVals] = useState(
    [point.X1, point.X2, point.X3, point.X4, point.X5].map(String)
  )
  const [lot, setLot] = useState(point.LotMO || '')
  const [dt, setDt] = useState(point.label ? point.label.substring(0, 16) : '')
  const [saving, setSaving] = useState(false)
  const shift = deriveShift(dt)

  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)

  const parsed = vals.map(v => parseFloat(v))
  const isNP = lot.trim().toUpperCase() === 'NP'
  const allValid = isNP || (parsed.every(v => !isNaN(v)) && lot.trim().length > 0)
  const avg = allValid && !isNP ? parsed.reduce((a, b) => a + b, 0) / 5 : null
  const r = allValid && !isNP ? Math.max(...parsed) - Math.min(...parsed) : null

  const avgStatus = avg !== null ? getXBarStatus(avg, spec) : null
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
    setSaving(true)
    setError(null)
    console.log('[DEBUG] handleSave | point:', point)
    console.log('[DEBUG] handleSave | props processId:', processId)
    const payload = {
        x1: parsed[0], x2: parsed[1], x3: parsed[2], x4: parsed[3], x5: parsed[4],
        lotMO: lot.trim().toUpperCase(),
        dateTime: dt.replace('T', ' ') + ':00',
        processId: point.ProcessID || (point as any).processId || processId,
        shift: shift,
    }
    console.log('[DEBUG] handleSave | payload to send:', payload)
    try {
      await updateInlineRow(point.ID, payload)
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
              <span>Shift {shift}</span>
            </div>
          </div>
          <button
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Close modal"
          >✕</button>
        </div>

        <div className={styles.modalBody}>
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

          <div style={{ marginBottom: 20, display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <label className={styles.valLabel}>Date & Time</label>
              <input
                type="datetime-local"
                className={styles.valInput}
                style={{ width: 280, textAlign: 'center', marginTop: 4 }}
                value={dt}
                onChange={e => { setDt(e.target.value); setError(null) }}
                disabled={saving}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <label className={styles.valLabel}>Lot / MO</label>
              <input
                type="text"
                className={styles.valInput}
                style={{ width: 280, textAlign: 'center', marginTop: 4, textTransform: 'toUpperCase' }}
                value={lot}
                onChange={e => { setLot(e.target.value); setError(null) }}
                disabled={saving}
                placeholder="Lot..."
              />
            </div>
          </div>

          <div className={styles.sectionLabel}>Measurements X1 – X5</div>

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
                  {invalid && (
                    <span className={styles.valErrorText}>Invalid</span>
                  )}
                </div>
              )
            })}
          </div>

          <div className={styles.sectionLabel}>Live Preview</div>

          <div className={styles.previewStats}>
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
                  color: avgStatus === 'ooc' ? '#dc2626'
                    : avgStatus === 'warn' ? '#d97706'
                    : avg !== null ? '#059669'
                    : 'var(--text-300)',
                }}
              >
                {avg !== null ? avg.toFixed(2) : '—'}
              </span>
              <span className={styles.previewSub}>
                {avgStatus === 'ooc' ? '⚠ Out of spec'
                  : avgStatus === 'warn' ? '⚠ Near limit'
                    : avg !== null ? 'In range'
                      : 'Enter values'}
              </span>
            </div>

            <div
              className={styles.previewStat}
              style={{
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
                  color: rStatus === 'ooc' ? '#dc2626'
                    : rStatus === 'warn' ? '#d97706'
                    : r !== null ? '#059669'
                    : 'var(--text-300)',
                }}
              >
                {r !== null ? r.toFixed(2) : '—'}
              </span>
              <span className={styles.previewSub}>
                {rStatus === 'ooc' ? '⚠ Exceeds R-UCL'
                  : rStatus === 'warn' ? '⚠ Near R-UCL'
                    : r !== null ? 'max − min'
                      : 'Enter values'}
              </span>
            </div>
          </div>

          {error && <p className={styles.modalError}>{error}</p>}
        </div>

        <div className={styles.modalFooter}>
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