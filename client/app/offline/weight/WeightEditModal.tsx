'use client'

// WeightEditModal.tsx -- Edit/Delete a single Weight Amount record
// Edits only Value (mg)

import { useEffect, useState } from 'react'
import type { WeightRecord, WeightSpec } from '@/app/lib/offlineTypes'
import topbarStyles from '@/app/inline/styles/topbar.module.css'
import styles from '@/app/components/styles/EditModal.module.css'
import { deleteOfflineRow, updateOfflineRow } from '@/app/lib/api'
import { deriveShift } from '@/app/lib/inlineHelpers'
import { preventPageUpDown, preventScrollChange } from '@/app/utils/inputHelpers'
import { fmtDate } from '@/app/lib/offlineUtils'

export interface WeightEditModalProps {
  record: WeightRecord
  spec: WeightSpec
  process: 'Adh' | 'Oil'
  isX2867: boolean
  processId?: number
  onClose: () => void
  onSaved: (updated: WeightRecord) => void
  onDelete: (id: number) => void
}


type ValueStatus = 'ok' | 'warn' | 'ooc'

function getValueStatus(val: number, spec: WeightSpec): ValueStatus {
  // ✅ >= และ <= เหมือนกัน
  if (val >= spec.drawingMax || val <= spec.drawingMin) return 'ooc'
  if (spec.ucl != null && spec.lcl != null) {
    if (val >= spec.ucl || val <= spec.lcl) return 'warn'
  }
  return 'ok'
}

const STATUS_COLOR: Record<ValueStatus, string> = {
  ok: '#059669',
  warn: '#d97706',
  ooc: '#dc2626',
}

export default function WeightEditModal({
  record, spec, process: offlineProcess,
  isX2867: isX2867Prop,
  onClose, onSaved, onDelete, processId
}: WeightEditModalProps) {
  const isOil = offlineProcess === 'Oil'

  // ✅ derive ก่อนทุกอย่าง — ใช้ record เป็น source of truth
  const isX2867 = isOil && (
    isX2867Prop ||
    (record.x4 === null && record.x5 === null)
  )

  const [valStr, setValStr] = useState(String(record.value))
  const [x1Str, setX1Str] = useState(record.x1 != null ? String(record.x1) : '')
  const [x2Str, setX2Str] = useState(record.x2 != null ? String(record.x2) : '')
  const [x3Str, setX3Str] = useState(record.x3 != null ? String(record.x3) : '')
  const [x4Str, setX4Str] = useState(record.x4 != null ? String(record.x4) : '')
  const [x5Str, setX5Str] = useState(record.x5 != null ? String(record.x5) : '')
  const [headStr, setHeadStr] = useState(record.head || 'A')
  const [lotStr, setLotStr] = useState(record.lot || '')
  const [dt, setDt] = useState(`${record.date}T${record.time.substring(0, 5)}`) // ← เพิ่ม


  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const shift = deriveShift(dt) // ← คำนวณ shift อัตโนมัติ

  // Calculate parsed value based on process
  const parsed = (() => {
    if (isOil) {
      let sum = 0, count = 0
      const v1 = parseFloat(x1Str); if (!isNaN(v1)) { sum += v1; count++ }
      const v2 = parseFloat(x2Str); if (!isNaN(v2)) { sum += v2; count++ }
      const v3 = parseFloat(x3Str); if (!isNaN(v3)) { sum += v3; count++ }
      if (!isX2867) {
        const v4 = parseFloat(x4Str); if (!isNaN(v4)) { sum += v4; count++ }
        const v5 = parseFloat(x5Str); if (!isNaN(v5)) { sum += v5; count++ }
      }
      return count > 0 ? sum / count : NaN
    }
    return parseFloat(valStr)
  })()
  const isNP = lotStr.trim().toUpperCase() === 'NP'
  const isValid = (() => {
    if (isNP) return lotStr.trim().length > 0
    if (!Number.isFinite(parsed) || lotStr.trim().length === 0) return false
    if (isOil) {
      const v1 = parseFloat(x1Str), v2 = parseFloat(x2Str), v3 = parseFloat(x3Str)
      if (isNaN(v1) || isNaN(v2) || isNaN(v3)) return false
      if (!isX2867) {
        const v4 = parseFloat(x4Str), v5 = parseFloat(x5Str)
        if (isNaN(v4) || isNaN(v5)) return false
      }
    }
    return true
  })()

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
        avg: parsed,
        head: isOil && isX2867 ? headStr : undefined,
        x1: isOil ? parseFloat(x1Str) : undefined,
        x2: isOil ? parseFloat(x2Str) : undefined,
        x3: isOil ? parseFloat(x3Str) : undefined,
        x4: isOil && !isX2867 ? parseFloat(x4Str) : undefined,
        x5: isOil && !isX2867 ? parseFloat(x5Str) : undefined,
        lotMO: lotStr.trim().toUpperCase() || null,
        dateTime: dt.replace('T', ' ') + ':00',
        shift: shift,
        processId: processId,
      })
      onSaved({
        ...record,
        value: parsed,
        date: dt.split('T')[0], // ← อัพเดทวันที่ใน UI
        time: dt.split('T')[1] + ':00', // ← อัพเดทเวลาใน UI
        head: isOil && isX2867 ? headStr : null,
        x1: isOil ? parseFloat(x1Str) : null,
        x2: isOil ? parseFloat(x2Str) : null,
        x3: isOil ? parseFloat(x3Str) : null,
        x4: isOil && !isX2867 ? parseFloat(x4Str) : null,
        x5: isOil && !isX2867 ? parseFloat(x5Str) : null,
        lot: lotStr.trim().toUpperCase() || '',
        shift: shift as any, // ← อัพเดท shift ใน UI
        judgement: parsed >= spec.drawingMin && parsed <= spec.drawingMax ? 'OK' : 'NG'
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
      <div className={styles.modal} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="weight-edit-title">

        <div className={styles.modalHeader}>
          <div className={styles.modalTitleGroup}>
            <h3 id="weight-edit-title" className={styles.modalTitle}>Edit Weight Record</h3>
            <div className={styles.modalMeta}>
              <span>{fmtDate(record.date)}</span>
              <span className={styles.modalMetaDot} />
              <span>{record.time}</span>
              <span className={styles.modalMetaDot} />
              <span style={{ textTransform: 'uppercase' }}>{record.lot}</span>
              <span className={styles.modalMetaDot} />
              <span style={{ color: 'var(--text-400)' }}>Shift {shift}</span>
              <span className={styles.modalMetaDot} />
              <span style={{ color: 'var(--text-400)' }}>{record.smpl}</span>
            </div>
          </div>
          <button className={styles.closeBtn} onClick={onClose} aria-label="Close">X</button>
        </div>

        <div className={styles.modalBody}>
          <div className={styles.specStrip}>
            {[
              { label: 'MAX', value: spec.drawingMax, cls: styles.specStripUsl },
              { label: 'UCL', value: spec.ucl, cls: styles.specStripUcl },
              { label: 'CL', value: spec.cl, cls: styles.specStripNom },
              { label: 'LCL', value: spec.lcl, cls: styles.specStripLcl },
              { label: 'MIN', value: spec.drawingMin, cls: styles.specStripLsl },
            ].map(cell => (
              <div key={cell.label} className={styles.specStripCell}>
                <span className={styles.specStripLabel}>{cell.label}</span>
                <span className={`${styles.specStripValue} ${cell.cls}`}>{cell.value != null ? Number(cell.value).toFixed(3) : '---'}</span>
              </div>
            ))}
          </div>

          <div style={{ marginBottom: 20, display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <label className={styles.valLabel}>Date & Time</label>
              <input
                type="datetime-local"
                className={styles.valInput}
                style={{ width: 220, textAlign: 'center', marginTop: 4 }}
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
                style={{ width: 220, textAlign: 'center', marginTop: 4, textTransform: 'uppercase' }}
                value={lotStr}
                onChange={e => { setLotStr(e.target.value); setError(null) }}
                disabled={saving}
                placeholder="Lot..."
              />
            </div>
          </div>

          <div className={styles.sectionLabel}>Value ({spec.unit})</div>

          {isOil ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-400)', textAlign: 'center' }}>X1</label>
                  <input type="number" step="0.001" className={styles.valInput} style={{ width: 80, textAlign: 'center', height: 40 }} value={x1Str} onChange={e => { setX1Str(e.target.value); setError(null) }} onWheel={preventScrollChange} onKeyDown={preventPageUpDown} disabled={saving} autoFocus />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-400)', textAlign: 'center' }}>X2</label>
                  <input type="number" step="0.001" className={styles.valInput} style={{ width: 80, textAlign: 'center', height: 40 }} value={x2Str} onChange={e => { setX2Str(e.target.value); setError(null) }} disabled={saving} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-400)', textAlign: 'center' }}>X3</label>
                  <input type="number" step="0.001" className={styles.valInput} style={{ width: 80, textAlign: 'center', height: 40 }} value={x3Str} onChange={e => { setX3Str(e.target.value); setError(null) }} disabled={saving} />
                </div>
                {!isX2867 && (
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-400)', textAlign: 'center' }}>X4</label>
                      <input type="number" step="0.001" className={styles.valInput} style={{ width: 80, textAlign: 'center', height: 40 }} value={x4Str} onChange={e => { setX4Str(e.target.value); setError(null) }} disabled={saving} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-400)', textAlign: 'center' }}>X5</label>
                      <input type="number" step="0.001" className={styles.valInput} style={{ width: 80, textAlign: 'center', height: 40 }} value={x5Str} onChange={e => { setX5Str(e.target.value); setError(null) }} disabled={saving} />
                    </div>
                  </>
                )}
                {/* ✅ ลบ Head select ออก */}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--text-400)', fontWeight: 600, marginBottom: 4 }}>Average Preview</span>
                <span style={{ fontSize: 24, fontWeight: 700, color: Number.isFinite(parsed) ? 'var(--text-700)' : 'var(--text-300)' }}>
                  {Number.isFinite(parsed) ? parsed.toFixed(3) : '---'}
                </span>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
              <input
                type="number" step="0.001" placeholder="0.000"
                className={[styles.valInput, outSpec ? styles.valInputWarn : ''].filter(Boolean).join(' ')}
                style={{ width: 180, textAlign: 'center', fontSize: '1.25rem', height: 52 }}
                value={valStr}
                onChange={e => { setValStr(e.target.value); setError(null) }}
                onWheel={preventScrollChange}
                onKeyDown={preventPageUpDown}
                disabled={saving}
                autoFocus
              />
              {outSpec && (
                <span className={styles.valWarnText}>
                  {/* {parsed > spec.drawingMax
                    ? `▲ +${(parsed - spec.drawingMax).toFixed(3)}`
                    : `▼ -${Math.abs(parsed - spec.drawingMin).toFixed(3)}`} */}
                </span>
              )}
              {/* {outSpec && (
                <span className={styles.valWarnText}>
                  {parsed > spec.drawingMax ? `Above USL (${spec.drawingMax})` : `Below LSL (${spec.drawingMin})`}
                </span>
              )} */}
            </div>
          )}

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
              <span className={styles.previewLabel}>Judge</span>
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
          {/*<button className={`${topbarStyles.btnDanger} ${confirmDel ? topbarStyles.btnDangerConfirm : ''}`} onClick={handleDelete} disabled={saving || deleting}>
            {deleting ? 'Deleting...' : confirmDel ? 'Confirm Delete' : 'Delete'}
          </button>*/}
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