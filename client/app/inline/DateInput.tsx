'use client'

// ============================================================
// DateInput.tsx — Custom date picker
// Fixed: pointerdown → mousedown (fires before click, same as FilterSelect)
// ============================================================

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import s from './styles/DateInput.module.css'

function CalIcon({ className }: { className?: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none"
      aria-hidden="true" className={className}>
      <rect x="1" y="2" width="14" height="13" rx="2"
        stroke="currentColor" strokeWidth="1.5"/>
      <path d="M1 6h14" stroke="currentColor" strokeWidth="1.5"/>
      <path d="M5 1v3M11 1v3" stroke="currentColor"
        strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  )
}

const ChevronLeft = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M10 12L6 8l4-4" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
)

const ChevronRight = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M6 12l4-4-4-4" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
)

interface DateInputProps {
  value:      string   // YYYY-MM-DD
  onChange:   (value: string) => void
  disabled?:  boolean
  className?: string
}

const DAYS   = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const MONTHS = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
]

function parseYMD(str: string): Date | null {
  if (!str) return null
  const [y, m, d] = str.split('-').map(Number)
  if (!y || !m || !d) return null
  const dt = new Date(y, m - 1, d)
  return isNaN(dt.getTime()) ? null : dt
}

function toYMD(d: Date): string {
  const y  = d.getFullYear()
  const m  = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
}

function formatDisplay(ymd: string): string {
  const d = parseYMD(ymd)
  if (!d) return ''
  return d.toLocaleDateString('en-US', {
    month: '2-digit', day: '2-digit', year: 'numeric',
  })
}

function buildCalendar(year: number, month: number): (number | null)[][] {
  const first       = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells: (number | null)[] = [
    ...Array(first).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: (number | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

export default function DateInput({
  value,
  onChange,
  disabled = false,
  className = '',
}: DateInputProps) {
  const id = useId()

  const [open, setOpen] = useState(false)
  const [pos,  setPos]  = useState<{
    top: number; left: number; width: number; openUp: boolean
  } | null>(null)

  const selected    = parseYMD(value)
  const [viewYear,  setViewYear]  = useState(() => selected?.getFullYear()  ?? new Date().getFullYear())
  const [viewMonth, setViewMonth] = useState(() => selected?.getMonth()     ?? new Date().getMonth())

  const triggerRef = useRef<HTMLButtonElement>(null)
  const calRef     = useRef<HTMLDivElement>(null)

  const mounted = typeof window !== 'undefined'

  const calendar = useMemo(() => buildCalendar(viewYear, viewMonth), [viewYear, viewMonth])

  const today = useMemo(() => {
    const t = new Date()
    return { y: t.getFullYear(), m: t.getMonth(), d: t.getDate() }
  }, [])

  // ── Position ─────────────────────────────────────────────────────────────
  const calcPos = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect   = trigger.getBoundingClientRect()
    const viewH  = window.innerHeight
    const dropH  = 300
    const openUp = viewH - rect.bottom < dropH && rect.top > dropH
    setPos({
      top:   openUp ? rect.top - dropH - 4 : rect.bottom + 4,
      left:  rect.left,
      width: Math.max(rect.width, 260),
      openUp,
    })
  }, [])

  const openCal = useCallback(() => {
    if (disabled) return
    if (selected) {
      setViewYear(selected.getFullYear())
      setViewMonth(selected.getMonth())
    }
    calcPos()
    setOpen(true)
  }, [disabled, selected, calcPos])

  const closeCal = useCallback(() => {
    setOpen(false)
    setPos(null)
  }, [])

  // ── Outside click — mousedown + smart scroll handler ────────────────────
  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (calRef.current?.contains(t)) return
      if (triggerRef.current?.contains(t)) return
      closeCal()
    }
    // Only close on scroll that originates OUTSIDE the calendar
    const onScroll = (e: Event) => {
      if (calRef.current?.contains(e.target as Node)) return
      closeCal()
    }
    const onResize = () => closeCal()
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open, closeCal])

  // ── Navigation ────────────────────────────────────────────────────────────
  const prevMonth = () => {
    if (viewMonth === 0) { setViewMonth(11); setViewYear(y => y - 1) }
    else setViewMonth(m => m - 1)
  }
  const nextMonth = () => {
    if (viewMonth === 11) { setViewMonth(0); setViewYear(y => y + 1) }
    else setViewMonth(m => m + 1)
  }

  // Use mousedown on day buttons so selection fires before outside-click handler
  const handleDayMouseDown = (e: React.MouseEvent, day: number) => {
    e.preventDefault()
    onChange(toYMD(new Date(viewYear, viewMonth, day)))
    closeCal()
    triggerRef.current?.focus()
  }

  const clearValue = (e: React.MouseEvent) => {
    e.preventDefault()
    onChange('')
    closeCal()
    triggerRef.current?.focus()
  }

  const goToday = (e: React.MouseEvent) => {
    e.preventDefault()
    const t = new Date()
    onChange(toYMD(t))
    setViewYear(t.getFullYear())
    setViewMonth(t.getMonth())
    closeCal()
    triggerRef.current?.focus()
  }

  const handleTriggerKey = (e: React.KeyboardEvent) => {
    if (['Enter', ' ', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      if (!open) openCal()
    }
    if (e.key === 'Escape') closeCal()
  }

  // ── Calendar portal ───────────────────────────────────────────────────────
  const calendar_el = open && pos && mounted
    ? createPortal(
        <div
          ref={calRef}
          role="dialog"
          aria-label="Date picker"
          aria-modal="true"
          className={s.calendar}
          style={{
            position: 'fixed',
            top:      pos.top,
            left:     pos.left,
            width:    pos.width,
            zIndex:   9999,
          }}
        >
          {/* Header */}
          <div className={s.calHeader}>
            <button type="button" className={s.navBtn}
              onMouseDown={e => { e.preventDefault(); prevMonth() }}
              aria-label="Previous month">
              {ChevronLeft}
            </button>
            <span className={s.calTitle}>
              {MONTHS[viewMonth]} {viewYear}
            </span>
            <button type="button" className={s.navBtn}
              onMouseDown={e => { e.preventDefault(); nextMonth() }}
              aria-label="Next month">
              {ChevronRight}
            </button>
          </div>

          {/* Grid */}
          <div className={s.calGrid}>
            {DAYS.map(d => (
              <div key={d} className={s.dayLabel}>{d}</div>
            ))}

            {calendar.flat().map((day, idx) => {
              if (day === null) return <div key={`empty-${idx}`} />

              const isSelected = !!(
                selected &&
                selected.getFullYear() === viewYear &&
                selected.getMonth()    === viewMonth &&
                selected.getDate()     === day
              )
              const isToday = (
                today.y === viewYear &&
                today.m === viewMonth &&
                today.d === day
              )

              return (
                <button
                  key={`${viewYear}-${viewMonth}-${day}`}
                  type="button"
                  className={[
                    s.dayBtn,
                    isSelected             ? s.daySelected : '',
                    isToday && !isSelected ? s.dayToday    : '',
                  ].filter(Boolean).join(' ')}
                  onMouseDown={e => handleDayMouseDown(e, day)}
                  aria-label={`${day} ${MONTHS[viewMonth]} ${viewYear}`}
                  aria-pressed={isSelected}
                >
                  {day}
                </button>
              )
            })}
          </div>

          {/* Footer */}
          <div className={s.calFooter}>
            <button type="button" className={s.footerBtn}
              onMouseDown={clearValue}>
              Clear
            </button>
            <button type="button"
              className={`${s.footerBtn} ${s.footerBtnToday}`}
              onMouseDown={goToday}>
              Today
            </button>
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
          aria-label={value ? `Selected date: ${formatDisplay(value)}` : 'Select date'}
          disabled={disabled}
          className={`${s.trigger} ${open ? s.triggerOpen : ''}`}
          onClick={() => open ? closeCal() : openCal()}
          onKeyDown={handleTriggerKey}
        >
          <span className={value ? s.triggerValue : s.triggerPlaceholder}>
            {value ? formatDisplay(value) : 'Select date'}
          </span>
          <CalIcon className={s.calIcon} />
        </button>
      </div>

      {calendar_el}
    </>
  )
}