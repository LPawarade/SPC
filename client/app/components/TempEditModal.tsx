'use client'

// TempEditModal.tsx — Edit/Delete a single temperature record
// Unlike inline EditModal (X1-X5), this edits only one temperature value
// WHY: ย้ายจาก offline/temperature/ มาที่ components/ เพราะถูกใช้โดยทั้ง OvenPage และ RefrigeratorPage

import { useEffect, useState } from 'react'
import type { OfflineProcess, TempRecord, TempSpec, TempStatus } from '@/app/lib/offlineTypes'
import { getTempStatus } from '@/app/lib/offlineTypes'
import { getXBarStatus, getRStatus, deriveShift } from '@/app/lib/inlineHelpers'
import topbarStyles from '@/app/inline/styles/topbar.module.css'
import styles from '@/app/components/styles/EditModal.module.css'
import { deleteOfflineRow, updateOfflineRow } from '../lib/api'
import { preventPageUpDown, preventScrollChange } from '../utils/inputHelpers'
import { fmtDate } from '../lib/offlineUtils'

export interface TempEditModalProps {
  record: TempRecord
  spec: TempSpec
  process: OfflineProcess
  processId?: number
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
  record, spec, process: offlineProcess, onClose, onSaved, onDelete, processId
}: TempEditModalProps) {
  const [tempVal, setTempVal] = useState(String(record.temp))
  const [lotMO, setLotMO] = useState(record.lotMO || '')
  const [dt, setDt] = useState(`${record.date}T${record.time.substring(0, 5)}`) // ← เพิ่ม

  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const shift = deriveShift(dt) // ← คำนวณ shift อัตโนมัติ

  const parsed = parseFloat(tempVal)
  const isNP = lotMO.trim().toUpperCase() === 'NP'
  const isOven = offlineProcess === 'Oven'
  const isValid = isNP || (!isNaN(parsed) && (!isOven || lotMO.trim().length > 0))
  const status = isValid && !isNP ? getTempStatus(parsed, spec) : null

  // FIX: ใช้ >= และ <= เพื่อให้ boundary (เท่ากับ USL/LSL) นับเป็น ooc เหมือน getTempStatus
  const outSpec = isValid && (parsed >= spec.max || parsed <= spec.min)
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
        lotMO: lotMO.trim().toUpperCase() || null,
        dateTime: dt.replace('T', ' ') + ':00',
        shift: shift,
        processId: processId,
      })
      // FIX: ใช้ > และ < เพื่อให้ judgement ตรงกับ boundary condition เดียวกับ outSpec
      onSaved({
        ...record,
        temp: parsed,
        lotMO: lotMO.trim().toUpperCase() || null,
        date: dt.split('T')[0],
        time: dt.split('T')[1] + ':00',
        shift: shift as any, // ← อัพเดท shift ใน UI
        judgement: parsed > spec.min && parsed < spec.max ? 'OK' : 'NG',
      })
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
              <span>{fmtDate(record.date)}</span>
              {/* <span className={styles.modalMetaDot} /> */}
              <span>{record.time}</span>
              {record.lotMO && (
                <>
                  <span className={styles.modalMetaDot} />
                  <span>{record.lotMO}</span>
                </>
              )}
              {shift && (
                <>
                  <span className={styles.modalMetaDot} />
                  <span>Shift {shift}</span>
                </>
              )}
            </div>
          </div>
          <button className={styles.closeBtn} onClick={onClose} aria-label="Close">X</button>
        </div>

        {/* Body */}
        <div className={styles.modalBody}>

          {/* 1. Spec Header (High) */}
          <div className={styles.specStrip} style={{ display: 'flex', width: '100%', marginBottom: 24 }}>
            {[
              { label: 'MAX', value: spec.max, cls: styles.specStripUsl },
              { label: 'UCL', value: spec.ucl, cls: styles.specStripUcl },
              { label: 'CL', value: spec.cl, cls: styles.specStripNom },
              { label: 'LCL', value: spec.lcl, cls: styles.specStripLcl },
              { label: 'MIN', value: spec.min, cls: styles.specStripLsl },
            ]
              .filter(cell => cell.value !== null && cell.value !== undefined)
              .map(cell => (
                <div key={cell.label} className={styles.specStripCell} style={{ flex: 1 }}>
                  <span className={styles.specStripLabel}>{cell.label}</span>
                  <span
                    className={`${styles.specStripValue} ${cell.cls}`}
                    style={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}
                  >
                    {cell.value!.toFixed(2)}
                  </span>
                </div>
              ))}
          </div>

          {/* 2. Middle Section (Date & Time and Lot / MO) */}
          <div style={{ marginBottom: 20, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <label className={styles.valLabel} style={{ fontSize: 13, fontWeight: 700, color: '#64748b', textTransform: 'none', marginBottom: 8 }}>Date & Time</label>
            <input
              type="datetime-local"
              className={styles.valInput}
              style={{ width: '100%', maxWidth: 320, textAlign: 'center', height: 48, borderRadius: 12, border: '1px solid #e2e8f0' }}
              value={dt}
              onChange={e => { setDt(e.target.value); setError(null) }}
              disabled={saving}
            />
          </div>

          {offlineProcess !== 'Frige' && (
            <div style={{ marginBottom: 32, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <label className={styles.valLabel} style={{ fontSize: 13, fontWeight: 700, color: '#64748b', textTransform: 'none', marginBottom: 8 }}>Lot / MO</label>
              <input
                type="text"
                className={styles.valInput}
                style={{ width: '100%', maxWidth: 320, textAlign: 'center', height: 48, borderRadius: 12, border: '1px solid #e2e8f0', textTransform: 'uppercase', fontWeight: 600 }}
                value={lotMO}
                onChange={e => { setLotMO(e.target.value); setError(null) }}
                disabled={saving}
                placeholder="Lot Number..."
              />
            </div>
          )}

          {/* 3. Lower Section (Temperature Input) */}
          <div className={styles.sectionLabel} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, marginBottom: 20 }}>
            <div style={{ flex: 1, height: 1, background: '#e2e8f0' }} />
            <span style={{ fontSize: 12, fontWeight: 800, color: '#94a3b8', letterSpacing: '0.05em', whiteSpace: 'nowrap' }}>TEMPERATURE ({spec.unit})</span>
            <div style={{ flex: 1, height: 1, background: '#e2e8f0' }} />
          </div>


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
                {/* {parsed >= spec.max
                  ? `▲ +${(parsed - spec.max).toFixed(2)}`
                  : `▼ -${Math.abs(parsed - spec.min).toFixed(2)}`} */}
              </span>
            )}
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
              {/* FIX: ใช้ outSpec เป็น source of truth เดียว แทนการคำนวณซ้ำ */}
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