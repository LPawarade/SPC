'use client'

// WeightEditModal.tsx -- Edit/Delete a single Weight Amount record
// Edits only Value (mg)

import { useEffect, useState } from 'react'
import type { WeightRecord, WeightSpec } from '@/app/lib/offlineTypes'
import topbarStyles from '@/app/inline/styles/topbar.module.css'
import styles from '@/app/components/styles/EditModal.module.css'
import { deleteOfflineRow, updateOfflineRow } from '@/app/lib/api'

export interface WeightEditModalProps {
  record: WeightRecord
  spec: WeightSpec
  process: 'Adh' | 'Oil'   
  onClose: () => void
  onSaved: (updated: WeightRecord) => void
  onDelete: (id: number) => void
}

type ValueStatus = 'ok' | 'warn' | 'ooc'

function getValueStatus(val: number, spec: WeightSpec): ValueStatus {
  if (val > spec.drawingMax || val < spec.drawingMin) return 'ooc'
  if (spec.ucl != null && spec.lcl != null) {
    if (val > spec.ucl || val < spec.lcl) return 'ooc'
    const warn = (spec.ucl - spec.lcl) / 6
    if (val > spec.ucl - warn || val < spec.lcl + warn) return 'warn'
  }
  return 'ok'
}

const STATUS_COLOR: Record<ValueStatus, string> = {
  ok: '#059669',
  warn: '#d97706',
  ooc: '#dc2626',
}

export default function WeightEditModal({ record, spec, process: offlineProcess, onClose, onSaved, onDelete }: WeightEditModalProps) {
  const [valStr, setValStr] = useState(String(record.value))
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)

  const parsed = parseFloat(valStr)
  const isValid = Number.isFinite(parsed)
  const status = isValid ? getValueStatus(parsed, spec) : null
  const outSpec = isValid && (parsed > spec.drawingMax || parsed < spec.drawingMin)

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
        avg: parsed,    // SP รับ @Avg สำหรับ Weight
      })
      onSaved({ ...record, value: parsed, judgement: parsed >= spec.drawingMin && parsed <= spec.drawingMax ? 'OK' : 'NG' })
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
      <div className={styles.modal} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="weight-edit-title">

        <div className={styles.modalHeader}>
          <div className={styles.modalTitleGroup}>
            <h3 id="weight-edit-title" className={styles.modalTitle}>Edit Weight Record</h3>
            <div className={styles.modalMeta}>
              <span>{record.date}</span>
              <span className={styles.modalMetaDot} />
              <span>{record.time}</span>
              <span className={styles.modalMetaDot} />
              <span style={{ color: record.shift === 'A' ? '#0284c7' : record.shift === 'B' ? '#7c3aed' : '#0f766e', fontWeight: 700 }}>
                Shift {record.shift}
              </span>
              <span className={styles.modalMetaDot} />
              <span style={{ textTransform: 'uppercase' }}>{record.lot}</span>
              <span className={styles.modalMetaDot} />
              <span style={{ color: 'var(--text-400)' }}>{record.smpl}</span>
            </div>
          </div>
          <button className={styles.closeBtn} onClick={onClose} aria-label="Close">X</button>
        </div>

        <div className={styles.modalBody}>
          <div className={styles.specStrip}>
            {[
              { label: 'USL', value: spec.drawingMax, cls: styles.specStripUsl },
              { label: 'I-Max', value: spec.ucl, cls: styles.specStripUcl },
              { label: 'CL', value: spec.cl, cls: styles.specStripNom },
              { label: 'I-Min', value: spec.lcl, cls: styles.specStripLcl },
              { label: 'LSL', value: spec.drawingMin, cls: styles.specStripLsl },
            ].map(cell => (
              <div key={cell.label} className={styles.specStripCell}>
                <span className={styles.specStripLabel}>{cell.label}</span>
                <span className={`${styles.specStripValue} ${cell.cls}`}>{cell.value != null ? cell.value.toFixed(3) : '---'}</span>
              </div>
            ))}
          </div>

          <div className={styles.sectionLabel}>Value ({spec.unit})</div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
            <input
              type="number" step="0.001" placeholder="0.000"
              className={[styles.valInput, outSpec ? styles.valInputWarn : ''].filter(Boolean).join(' ')}
              style={{ width: 180, textAlign: 'center', fontSize: '1.25rem', height: 52 }}
              value={valStr}
              onChange={e => { setValStr(e.target.value); setError(null) }}
              disabled={saving}
              autoFocus
            />
            {outSpec && (
              <span className={styles.valWarnText}>
                {parsed > spec.drawingMax ? `Above USL (${spec.drawingMax})` : `Below LSL (${spec.drawingMin})`}
              </span>
            )}
          </div>

          <div className={styles.sectionLabel}>Live Preview</div>
          <div className={styles.previewStats}>
            <div className={styles.previewStat} style={{ '--stat-color': status ? STATUS_COLOR[status] : 'var(--border-default)' } as React.CSSProperties}>
              <span className={styles.previewLabel}>Value</span>
              <span className={styles.previewValue} style={{ color: status ? STATUS_COLOR[status] : 'var(--text-300)' }}>
                {isValid ? `${parsed.toFixed(3)} ${spec.unit}` : '---'}
              </span>
              <span className={styles.previewSub}>
                {status === 'ooc' ? 'Out of control' : status === 'warn' ? 'Near limit' : isValid ? 'In range' : 'Enter value'}
              </span>
            </div>
            <div className={styles.previewStat} style={{ '--stat-color': 'var(--border-default)' } as React.CSSProperties}>
              <span className={styles.previewLabel}>Judgement</span>
              <span className={styles.previewValue} style={{ color: isValid ? (outSpec ? '#dc2626' : '#059669') : 'var(--text-300)' }}>
                {isValid ? (outSpec ? 'NG' : 'OK') : '---'}
              </span>
              <span className={styles.previewSub}>
                {isValid ? `${spec.drawingMin} ~ ${spec.drawingMax} ${spec.unit}` : 'Enter value'}
              </span>
            </div>
          </div>

          {error && <p className={styles.modalError}>{error}</p>}
        </div>

        <div className={styles.modalFooter}>
          <button className={`${topbarStyles.btnDanger} ${confirmDel ? topbarStyles.btnDangerConfirm : ''}`} onClick={handleDelete} disabled={saving || deleting}>
            {deleting ? 'Deleting...' : confirmDel ? 'Confirm Delete' : 'Delete'}
          </button>
          {confirmDel && (
            <button className={topbarStyles.btnSecondary} onClick={() => setConfirmDel(false)} disabled={deleting}>Cancel</button>
          )}
          <span style={{ flex: 1 }} />
          {!confirmDel && (
            <>
              <button className={topbarStyles.btnSecondary} onClick={onClose} disabled={saving}>Cancel</button>
              <button className={topbarStyles.btnPrimary} onClick={handleSave} disabled={saving || !isValid}>
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}