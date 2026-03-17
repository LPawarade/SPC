'use client'

// TimeInput.tsx — Grid-based time picker (no scroll columns, no offset bugs)
// UX: click hour grid → click minute grid → auto-commit on minute select
// Panel opens above trigger when near bottom of viewport (drop-up)

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import s from './styles/TimeInput.module.css'

function ClockIcon({ className }: { className?: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 5v3.5l2.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const SHIFTS = [
  { label: 'A', color: '#0284c7', range: '07:00–15:09' },
  { label: 'B', color: '#7c3aed', range: '15:10–22:59' },
  { label: 'C', color: '#0f766e', range: '23:00–06:59' },
]

function deriveShift(h: number, m: number): string {
  const t = h * 60 + m
  if (t >= 420  && t <= 909)  return 'A'
  if (t >= 910  && t <= 1379) return 'B'
  return 'C'
}

function pad(n: number) { return String(n).padStart(2, '0') }

function parseHHMM(v: string): { h: number; m: number } | null {
  if (!v) return null
  const [hs, ms] = v.split(':')
  const h = parseInt(hs ?? '', 10), m = parseInt(ms ?? '', 10)
  if (isNaN(h) || isNaN(m)) return null
  return { h, m }
}

interface TimeInputProps {
  value:      string
  onChange:   (v: string) => void
  disabled?:  boolean
  className?: string
}

const HOURS   = Array.from({ length: 24 }, (_, i) => i)
// Minutes in steps of 5 for fast picking; fine-tune with +/- buttons
const MIN5    = Array.from({ length: 12 }, (_, i) => i * 5)

export default function TimeInput({ value, onChange, disabled = false, className = '' }: TimeInputProps) {
  const parsed = parseHHMM(value)

  const [open,     setOpen]     = useState(false)
  const [dropUp,   setDropUp]   = useState(false)
  const [selH,     setSelH]     = useState<number | null>(parsed?.h ?? null)
  const [selM,     setSelM]     = useState<number | null>(parsed?.m ?? null)
  // step: 'hour' → pick hour first, then 'minute'
  const [step,     setStep]     = useState<'hour' | 'minute'>('hour')

  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef   = useRef<HTMLDivElement>(null)

  const committedShift = parsed
    ? SHIFTS.find(sh => sh.label === deriveShift(parsed.h, parsed.m))
    : null

  const previewShift = selH !== null && selM !== null
    ? SHIFTS.find(sh => sh.label === deriveShift(selH, selM ?? 0))
    : selH !== null
      ? SHIFTS.find(sh => sh.label === deriveShift(selH, 0))
      : null

  // ── Open ────────────────────────────────────────────────────────────
  const openPanel = useCallback(() => {
    if (disabled) return
    setSelH(parsed?.h ?? null)
    setSelM(parsed?.m ?? null)
    setStep('hour')
    setDropUp(false)
    setOpen(true)
    // measure drop-up after next paint
    requestAnimationFrame(() => {
      const panel   = panelRef.current
      const trigger = triggerRef.current
      if (!panel || !trigger) return
      const tr = trigger.getBoundingClientRect()
      const ph = panel.getBoundingClientRect().height || panel.scrollHeight
      setDropUp(window.innerHeight - tr.bottom < ph + 12)
    })
  }, [disabled, parsed])

  // ── Close ────────────────────────────────────────────────────────────
  const close = useCallback(() => setOpen(false), [])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (panelRef.current?.contains(e.target as Node))   return
      if (triggerRef.current?.contains(e.target as Node)) return
      close()
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('resize', close)
    }
  }, [open, close])

  // ── Commit ───────────────────────────────────────────────────────────
  const commit = useCallback((h: number, m: number) => {
    onChange(`${pad(h)}:${pad(m)}`)
    close()
    triggerRef.current?.focus()
  }, [onChange, close])

  // ── Hour picked → move to minute step ───────────────────────────────
  const pickHour = (h: number) => {
    setSelH(h)
    setStep('minute')
    // keep previous minute if exists
  }

  // ── Minute picked → commit immediately ──────────────────────────────
  const pickMinute = (m: number) => {
    const h = selH ?? 0
    setSelM(m)
    commit(h, m)
  }

  // ── Fine-tune minute ─────────────────────────────────────────────────
  const adjustMinute = (delta: number) => {
    const base = selM ?? 0
    const next = (base + delta + 60) % 60
    setSelM(next)
  }

  const triggerRect = open && triggerRef.current
    ? triggerRef.current.getBoundingClientRect()
    : null

  const displayH  = selH ?? (parsed?.h ?? null)
  const displayM  = selM ?? (parsed?.m ?? null)
  const previewStr = displayH !== null
    ? `${pad(displayH)}:${pad(displayM ?? 0)}`
    : '—'

  const panel = open && triggerRect && typeof document !== 'undefined'
    ? createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Time picker"
          aria-modal="true"
          className={s.panel}
          style={{
            position: 'fixed',
            left:   triggerRect.left,
            width:  Math.max(triggerRect.width, 240),
            zIndex: 9999,
            ...(dropUp
              ? { top: 'auto', bottom: window.innerHeight - triggerRect.top + 4 }
              : { top: triggerRect.bottom + 4 }),
          }}
        >
          {/* Header */}
          <div className={s.panelHeader}>
            <div className={s.panelSteps}>
              <button
                type="button"
                className={`${s.stepBtn} ${step === 'hour' ? s.stepBtnActive : ''}`}
                onMouseDown={e => { e.preventDefault(); setStep('hour') }}
              >
                {displayH !== null ? pad(displayH) : 'HH'}
              </button>
              <span className={s.stepColon}>:</span>
              <button
                type="button"
                className={`${s.stepBtn} ${step === 'minute' ? s.stepBtnActive : ''}`}
                onMouseDown={e => { e.preventDefault(); if (selH !== null) setStep('minute') }}
                disabled={selH === null}
              >
                {displayM !== null ? pad(displayM) : 'MM'}
              </button>
            </div>
            {previewShift && (
              <span className={s.panelShift} style={{ color: previewShift.color }}>
                {previewShift.label}
              </span>
            )}
          </div>

          {/* Hour grid */}
          {step === 'hour' && (
            <div className={s.grid}>
              {HOURS.map(h => (
                <button
                  key={h}
                  type="button"
                  className={`${s.cell} ${h === selH ? s.cellActive : ''}`}
                  onMouseDown={e => { e.preventDefault(); pickHour(h) }}
                >
                  {pad(h)}
                </button>
              ))}
            </div>
          )}

          {/* Minute grid */}
          {step === 'minute' && (
            <div className={s.minuteWrap}>
              <div className={s.grid}>
                {MIN5.map(m => (
                  <button
                    key={m}
                    type="button"
                    className={`${s.cell} ${m === selM ? s.cellActive : m === (selM !== null ? Math.round(selM / 5) * 5 : -1) ? s.cellActive : ''}`}
                    onMouseDown={e => { e.preventDefault(); pickMinute(m) }}
                  >
                    {pad(m)}
                  </button>
                ))}
              </div>
              {/* Fine-tune row */}
              <div className={s.fineTune}>
                <span className={s.fineTuneLabel}>Fine</span>
                <button type="button" className={s.fineTuneBtn}
                  onMouseDown={e => { e.preventDefault(); adjustMinute(-1) }}>−1</button>
                <span className={s.fineTuneVal}>{pad(selM ?? 0)}</span>
                <button type="button" className={s.fineTuneBtn}
                  onMouseDown={e => { e.preventDefault(); adjustMinute(1) }}>+1</button>
                <button type="button" className={`${s.fineTuneBtn} ${s.fineTuneBtnOk}`}
                  onMouseDown={e => { e.preventDefault(); pickMinute(selM ?? 0) }}>OK</button>
              </div>
            </div>
          )}

          {/* Shift legend + footer */}
          <div className={s.panelFooter}>
            <div className={s.shiftLegend}>
              {SHIFTS.map(sh => (
                <span key={sh.label} style={{ color: sh.color }}>● {sh.label} {sh.range}</span>
              ))}
            </div>
            <div className={s.footerBtns}>
              <button type="button" className={s.footerBtn}
                onMouseDown={e => { e.preventDefault(); onChange(''); close(); triggerRef.current?.focus() }}>
                Clear
              </button>
              <button type="button" className={`${s.footerBtn} ${s.footerBtnNow}`}
                onMouseDown={e => {
                  e.preventDefault()
                  const now = new Date()
                  commit(now.getHours(), now.getMinutes())
                }}>
                Now
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )
    : null

  return (
    <>
      <div className={`${s.wrap} ${disabled ? s.disabled : ''} ${className}`}>
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={disabled}
          className={`${s.trigger} ${open ? s.triggerOpen : ''}`}
          onClick={() => open ? close() : openPanel()}
          onKeyDown={e => {
            if (['Enter', ' ', 'ArrowDown'].includes(e.key)) { e.preventDefault(); if (!open) openPanel() }
            if (e.key === 'Escape') close()
          }}
        >
          <span className={value ? s.triggerValue : s.triggerPlaceholder}>
            {value && parsed ? `${pad(parsed.h)}:${pad(parsed.m)}` : 'HH:mm'}
          </span>

          <ClockIcon className={s.clockIcon} />
        </button>
      </div>
      {panel}
    </>
  )
}