'use client'

// ============================================================
// ExportButton.tsx — SPC System / Inline Dashboard
// World-class Excel Export Trigger (drop-in for chart header)
//
// Usage:
//   <ExportButton data={chartData} spec={spec} filters={filters} isReal={isReal} />
//
// Place inside .chartLegend div in InlinePage.tsx, e.g.:
//   <div className={chartStyles.chartLegend}>
//     <LegendGroup items={[...]} />
//     <ExportButton ... />
//     <button className={chartStyles.tableToggleBtn}>...</button>
//   </div>
// ============================================================

import { useState, useCallback } from 'react'
import { ChartDataPoint, InlineSpec, InlineFilters } from '@/app/lib/spcTypes'
import { exportSPCReport } from '@/app/lib/exportSPCReport'

interface ExportButtonProps {
  data:     ChartDataPoint[]
  spec:     InlineSpec | null
  filters:  InlineFilters
  isReal?:  boolean
  disabled?: boolean
}

type ExportState = 'idle' | 'loading' | 'done' | 'error'

// ── Inline styles — no CSS module required ────────────────────────────────
// Uses the same CSS variable system as the rest of the dashboard

const BASE: React.CSSProperties = {
  position:      'relative',
  display:       'inline-flex',
  alignItems:    'center',
  gap:           6,
  height:        28,
  padding:       '0 12px',
  border:        '1px solid',
  borderRadius:  6,
  fontFamily:    'var(--font-mono)',
  fontSize:      10,
  fontWeight:    700,
  letterSpacing: '.08em',
  textTransform: 'uppercase' as const,
  cursor:        'pointer',
  whiteSpace:    'nowrap' as const,
  transition:    'all 120ms ease-out',
  outline:       'none',
  userSelect:    'none' as const,
  overflow:      'hidden',
}

// ── Micro spinner SVG ─────────────────────────────────────────────────────
function Spinner() {
  return (
    <svg
      width="11" height="11" viewBox="0 0 11 11" fill="none"
      style={{ animation: 'spc-spin .7s linear infinite', flexShrink: 0 }}
    >
      <circle cx="5.5" cy="5.5" r="4.5" stroke="currentColor" strokeWidth="1.5" strokeOpacity=".25" />
      <path d="M5.5 1A4.5 4.5 0 0 1 10 5.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

// ── Excel icon SVG ────────────────────────────────────────────────────────
function ExcelIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect x="1" y="1" width="14" height="14" rx="2" fill="currentColor" fillOpacity=".12" />
      <rect x="1" y="1" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4 5h8M4 8h8M4 11h8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeOpacity=".7" />
      <path d="M7 1v14" stroke="currentColor" strokeWidth="1.1" strokeOpacity=".4" />
    </svg>
  )
}

// ── Check icon ────────────────────────────────────────────────────────────
function CheckIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden>
      <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// ── Warning icon ──────────────────────────────────────────────────────────
function WarnIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden>
      <path d="M6 1L11 10H1L6 1z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M6 5v2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="6" cy="9" r=".6" fill="currentColor" />
    </svg>
  )
}

// ── Keyframe injection (once) ────────────────────────────────────────────
let _keyframesInjected = false
function ensureKeyframes() {
  if (_keyframesInjected || typeof document === 'undefined') return
  _keyframesInjected = true
  const style = document.createElement('style')
  style.textContent = `
    @keyframes spc-spin { to { transform: rotate(360deg); } }
    @keyframes spc-flash { 0%,100% { opacity: 1; } 50% { opacity: .6; } }
  `
  document.head.appendChild(style)
}

// ── Theme-aware colors ────────────────────────────────────────────────────
function getStateStyle(state: ExportState, hover: boolean): React.CSSProperties {
  switch (state) {
    case 'loading':
      return {
        ...BASE,
        borderColor:     'var(--accent-400)',
        background:      'var(--accent-50)',
        color:           'var(--accent-700)',
        cursor:          'wait',
        animation:       'spc-flash 1.4s ease-in-out infinite',
      }
    case 'done':
      return {
        ...BASE,
        borderColor:     '#059669',
        background:      '#ECFDF5',
        color:           '#065F46',
      }
    case 'error':
      return {
        ...BASE,
        borderColor:     '#DC2626',
        background:      '#FFF1F2',
        color:           '#991B1B',
      }
    default:
      return {
        ...BASE,
        borderColor:     hover ? 'var(--accent-400)' : 'var(--border-default)',
        background:      hover ? 'var(--accent-50)'  : 'var(--surface-0)',
        color:           hover ? 'var(--accent-800)' : 'var(--text-500)',
        transform:       hover ? 'translateY(-1px)'  : 'none',
        boxShadow:       hover ? '0 2px 6px rgba(26,86,219,.12)' : 'none',
      }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
export default function ExportButton({
  data, spec, filters, isReal = false, disabled = false,
}: ExportButtonProps) {
  const [state,   setState]   = useState<ExportState>('idle')
  const [hover,   setHover]   = useState(false)
  const [tooltip, setTooltip] = useState('')

  ensureKeyframes()

  const handleExport = useCallback(async () => {
    if (state === 'loading' || disabled || !spec || data.length === 0) return
    setState('loading')
    setTooltip('')

    try {
      await exportSPCReport({ data, spec, filters, isReal })
      setState('done')
      setTooltip(`${data.length} rows exported`)
      setTimeout(() => { setState('idle'); setTooltip('') }, 2800)
    } catch (err) {
      console.error('[ExportButton] Export failed:', err)
      setState('error')
      setTooltip('Export failed — try again')
      setTimeout(() => { setState('idle'); setTooltip('') }, 3500)
    }
  }, [state, disabled, spec, data, filters, isReal])

  const isDisabled = disabled || !spec || data.length === 0 || state === 'loading'

  const label: Record<ExportState, string> = {
    idle:    'Export to Excel',
    loading: 'Exporting…',
    done:    'Downloaded',
    error:   'Error',
  }

  const icon: Record<ExportState, React.ReactNode> = {
    idle:    <ExcelIcon />,
    loading: <Spinner />,
    done:    <CheckIcon />,
    error:   <WarnIcon />,
  }

  return (
    <div style={{ position: 'relative', display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
      <button
        type="button"
        aria-label={`Export SPC Report to Excel — ${data.length} subgroups`}
        aria-disabled={isDisabled}
        style={{
          ...getStateStyle(state, hover && !isDisabled),
          opacity: isDisabled && state === 'idle' ? .38 : 1,
          cursor:  isDisabled && state !== 'loading' ? 'not-allowed' : undefined,
          pointerEvents: state === 'loading' ? 'none' : 'auto',
        }}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        onClick={handleExport}
      >
        {icon[state]}
        <span>{label[state]}</span>

        {/* Hover tooltip — data count chip */}
        {hover && state === 'idle' && !isDisabled && (
          <span style={{
            position:      'absolute',
            top:           -26,
            right:         0,
            background:    'var(--surface-0)',
            border:        '1px solid var(--border-default)',
            borderRadius:  5,
            padding:       '2px 7px',
            fontSize:      9,
            fontWeight:    700,
            color:         'var(--text-500)',
            letterSpacing: '.06em',
            whiteSpace:    'nowrap',
            boxShadow:     '0 2px 6px rgba(0,0,0,.08)',
            zIndex:        10,
            pointerEvents: 'none',
            textTransform: 'none',
          }}>
            4 sheets · {data.length} rows
          </span>
        )}
      </button>

      {/* Result tooltip */}
      {tooltip && (
        <span style={{
          fontSize:      9,
          fontWeight:    700,
          letterSpacing: '.05em',
          color:         state === 'error' ? '#DC2626' : '#059669',
          textTransform: 'none',
        }}>
          {tooltip}
        </span>
      )}
    </div>
  )
}