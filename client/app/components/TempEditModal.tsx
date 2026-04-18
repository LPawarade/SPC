'use client'

// TempEditModal.tsx — Edit/Delete a single temperature record
// Unlike inline EditModal (X1-X5), this edits only one temperature value
// WHY: ย้ายจาก offline/temperature/ มาที่ components/ เพราะถูกใช้โดยทั้ง OvenPage และ RefrigeratorPage

import { useEffect, useState } from 'react'
import type { OfflineProcess, TempRecord, TempSpec, TempStatus } from '@/app/lib/offlineTypes'
import { getTempStatus } from '@/app/lib/offlineTypes'
import topbarStyles from '@/app/inline/styles/topbar.module.css'
import styles from '@/app/components/styles/EditModal.module.css'
import { deleteOfflineRow, updateOfflineRow } from '../lib/api'
import { preventPageUpDown, preventScrollChange } from '../utils/inputHelpers'

export interface TempEditModalProps {
  record: TempRecord
  spec: TempSpec
  process: OfflineProcess   // ← เพิ่ม
  onClose: () => void
  onSaved: (updated: TempRecord) => void
  onDelete: (id: number) => void
}

const STATUS_COLOR: Record<TempStatus, string> = {
  ok: '#059669',
  warn: '#d97706',
  ooc: '#dc2626',
}

export default function TempEditModal({
  record, spec, process: offlineProcess, onClose, onSaved, onDelete,
}: TempEditModalProps) {
  const [tempVal, setTempVal] = useState(String(record.temp))
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)

  const parsed = parseFloat(tempVal)
  const isValid = !isNaN(parsed)
  const status = isValid ? getTempStatus(parsed, spec) : null
  const outSpec = isValid && (parsed > spec.max || parsed < spec.min)
  const invalid = !isNaN(Number(tempVal)) ? false : tempVal !== '' && tempVal !== '-'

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
        process: offlineProcess,
        avg: parsed,
      })
      onSaved({ ...record, temp: parsed, judgement: parsed >= spec.min && parsed <= spec.max ? 'OK' : 'NG' })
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
        aria-labelledby="temp-edit-title"
      >
        {/* Header */}
        <div className={styles.modalHeader}>
          <div className={styles.modalTitleGroup}>
            <h3 id="temp-edit-title" className={styles.modalTitle}>Edit Temperature Record</h3>
            <div className={styles.modalMeta}>
              <span>{record.date}</span>
              <span className={styles.modalMetaDot} />
              <span>{record.time}</span>
              {record.shift && (
                <>
                  <span className={styles.modalMetaDot} />
                  <span>Shift {record.shift}</span>
                </>
              )}
            </div>
          </div>
          <button className={styles.closeBtn} onClick={onClose} aria-label="Close">X</button>
        </div>

        {/* Body */}
        <div className={styles.modalBody}>

          {/* Spec reference strip */}
          <div className={styles.specStrip} style={{ display: 'flex', width: '100%' }}>
            {[
              { label: 'USL', value: spec.max, cls: styles.specStripUsl },
              { label: 'UCL', value: spec.ucl, cls: styles.specStripUcl },
              { label: 'CL', value: spec.cl, cls: styles.specStripNom },
              { label: 'LCL', value: spec.lcl, cls: styles.specStripLcl },
              { label: 'LSL', value: spec.min, cls: styles.specStripLsl },
              ...(spec.ucl == null ? [
                { label: 'I-Max', value: spec.iMax, cls: styles.specStripUcl },
                { label: 'I-Min', value: spec.iMin, cls: styles.specStripLcl },
              ] : []),
            ]
              .filter(cell => cell.value !== null && cell.value !== undefined)
              .map(cell => (
                <div key={cell.label} className={styles.specStripCell} style={{ flex: 1 }}>
                  <span className={styles.specStripLabel}>{cell.label}</span>
                  <span
                    className={`${styles.specStripValue} ${cell.cls}`}
                    style={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}
                  >
                    {cell.value!.toFixed(1)}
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
                {parsed > spec.max
                  ? `▲ +${(parsed - spec.max).toFixed(2)}`
                  : `▼ -${Math.abs(parsed - spec.min).toFixed(2)}`}
              </span>
            )}
            {/* {outSpec && !invalid && (
              <span className={styles.valWarnText}>
                {parsed > spec.max ? `Above USL (${spec.max})` : `Below LSL (${spec.min})`}
              </span>
            )} */}
            {invalid && <span className={styles.valErrorText}>Invalid number</span>}
          </div>

          {/* Live preview */}
          <div className={styles.sectionLabel}>Live Preview</div>
          <div className={styles.previewStats} style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div
              className={styles.previewStat}
              style={{ '--stat-color': status ? STATUS_COLOR[status] : 'var(--border-default)' } as React.CSSProperties}
            >
              <span className={styles.previewLabel}>Temperature</span>
              <span className={styles.previewValue} style={{ color: status ? STATUS_COLOR[status] : 'var(--text-300)' }}>
                {isValid ? `${parsed.toFixed(2)} ${spec.unit}` : '—'}
              </span>
              <span className={styles.previewSub}>
                {status === 'ooc' ? 'Out of control' : status === 'warn' ? 'Near limit' : isValid ? 'In range' : 'Enter value'}
              </span>
            </div>
            <div
              className={styles.previewStat}
              style={{ '--stat-color': isValid ? '#185FA5' : 'var(--border-default)' } as React.CSSProperties}
            >
              <span className={styles.previewLabel}>Judgement</span>
              <span className={styles.previewValue} style={{ color: isValid ? (outSpec ? '#dc2626' : '#059669') : 'var(--text-300)' }}>
                {isValid ? (outSpec ? 'NG' : 'OK') : '—'}
              </span>
              <span className={styles.previewSub}>
                {isValid ? `Range: ${spec.min} ~ ${spec.max}` : 'Enter value'}
              </span>
            </div>
          </div>

          {error && <p className={styles.modalError}>{error}</p>}
        </div>

        {/* Footer */}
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
              <button className={topbarStyles.btnSecondary} onClick={onClose} disabled={saving}>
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
