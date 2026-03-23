// ============================================================
// SkeletonDashboard.tsx — SPC System
// ============================================================

import specStyles     from './styles/spec.module.css'
import chartStyles    from './styles/chart.module.css'
import skeletonStyles from './styles/skeleton.module.css'

interface SkeletonChartProps {
  mode?: 'xbar' | 'r'
}

function SkeletonChart({ mode = 'xbar' }: SkeletonChartProps) {
  const VW    = 1200
  const VH    = 360
  const mTop  = 16
  const mBot  = 80
  const mLeft = 48
  const mRight= 56
  const cW    = VW - mLeft - mRight
  const cH    = VH - mTop - mBot

  const yCount = 5
  const yYs    = Array.from({ length: yCount }, (_, i) =>
    mTop + (cH / (yCount - 1)) * i
  )
  const yWidths = [36, 42, 38, 44, 36]

  const xCount  = 16
  const xWidths = Array.from({ length: xCount }, (_, i) =>
    i % 3 === 0 ? 52 : i % 3 === 1 ? 44 : 48
  )

  type RefLine = { pct: number; color: string; dash?: string; w?: number }
  const refLines: RefLine[] = mode === 'xbar' ? [
    { pct: 0.08, color: 'rgba(220,38,38,0.55)',  dash: '7 4', w: 1.5 }, // USL
    { pct: 0.27, color: 'rgba(217,119,6,0.55)',  dash: '5 3', w: 1.2 }, // UCL
    // { pct: 0.50, color: 'rgba(26,86,219,0.45)',              w: 1.5 }, // CL — สีเดิม: น้ำเงิน
    { pct: 0.50, color: 'rgba(22,163,74,0.55)',              w: 1.5 }, // CL — เขียว (#16a34a)
    { pct: 0.73, color: 'rgba(217,119,6,0.55)',  dash: '5 3', w: 1.2 }, // LCL
    { pct: 0.92, color: 'rgba(220,38,38,0.55)',  dash: '7 4', w: 1.5 }, // LSL
  ] : [
    { pct: 0.22, color: 'rgba(217,119,6,0.55)',  dash: '5 3', w: 1.5 }, // R_UCL
    { pct: 0.58, color: 'rgba(26,86,219,0.45)',              w: 1.5 }, // R_CL — น้ำเงิน (ไม่เปลี่ยน)
  ]

  return (
    <svg
      viewBox={`0 0 ${VW} ${VH}`}
      width="100%"
      height="100%"
      preserveAspectRatio="none"
      style={{ display: 'block', position: 'absolute', inset: 0 }}
    >
      <defs>
        <linearGradient id="skShimmer" x1="0" y1="0" x2={VW} y2="0"
          gradientUnits="userSpaceOnUse">
          <stop offset="0%"  stopColor="rgba(0,0,0,0.08)" />
          <stop offset="45%" stopColor="rgba(0,0,0,0.03)" />
          <stop offset="90%" stopColor="rgba(0,0,0,0.08)" />
        </linearGradient>
      </defs>

      {yYs.map((y, i) => (
        <line key={`g${i}`}
          x1={mLeft} x2={mLeft + cW}
          y1={y} y2={y}
          stroke="rgba(0,0,0,0.055)"
          strokeWidth={1}
        />
      ))}

      {refLines.map((r, i) => {
        const y = mTop + cH * r.pct
        return (
          <line key={`ref${i}`}
            x1={mLeft} x2={mLeft + cW}
            y1={y} y2={y}
            stroke={r.color}
            strokeWidth={r.w ?? 1.2}
            strokeDasharray={r.dash}
          />
        )
      })}

      <line
        x1={mLeft} x2={mLeft}
        y1={mTop}  y2={mTop + cH}
        stroke="rgba(0,0,0,0.10)"
        strokeWidth={1}
        strokeOpacity={0.4}
      />

      <line
        x1={mLeft} x2={mLeft + cW}
        y1={mTop + cH} y2={mTop + cH}
        stroke="rgba(0,0,0,0.10)"
        strokeWidth={1}
        strokeOpacity={0.4}
      />

      {yYs.map((y, i) => (
        <rect key={`yt${i}`}
          x={2} y={y - 5}
          width={yWidths[i] ?? 36} height={9}
          rx={3}
          fill="url(#skShimmer)"
        />
      ))}

      {Array.from({ length: xCount }, (_, i) => {
        const cx = mLeft + (cW / (xCount - 1)) * i
        const cy = mTop + cH + 10
        return (
          <g key={`xt${i}`} transform={`translate(${cx + 4}, ${cy}) rotate(40)`}>
            <rect
              x={0} y={0}
              width={xWidths[i]} height={9}
              rx={3}
              fill="url(#skShimmer)"
            />
          </g>
        )
      })}
    </svg>
  )
}

// ── SkeletonSpecSection ───────────────────────────────────────
interface SkeletonSpecProps {
  labels?: string[]
  kpiLabels?: [string, string]
}

export function SkeletonSpecSection({
  labels = ['UCL', 'CL', 'LCL', 'MAX', 'AVG', 'MIN'],
  kpiLabels = ['Cpk Index', 'X̄ Average'],
}: SkeletonSpecProps) {
  const s = skeletonStyles
  const c = specStyles

  return (
    <section className={c.specSection}>
      <div className={`${c.specCard} ${s.specCardSkeleton}`}>
        <div className={c.specCardHeader}>
          <div className={`${s.skBlock} ${s.skTitle}`} />
        </div>
        <div className={c.specCardProcess}>
          <div className={`${s.skBlock} ${s.skProcessName}`} />
          <div className={`${s.skBlock} ${s.skMachine}`} />
        </div>
        <div className={c.specLimitsTable}>
          {labels.map(label => (
            <div key={label} className={c.specCell}>
              <span className={c.specCellLabel} style={{ opacity: 0.22 }}>{label}</span>
              <div className={`${s.skBlock} ${s.skCellValue}`} />
            </div>
          ))}
        </div>
        <div className={c.specCardFooter}>
          <div className={`${s.skBlock} ${s.skFooter}`} />
        </div>
      </div>

      <div className={c.specCardSide}>
        <div className={`${c.specCard} ${c.specCardKpi} ${s.specCardSkeleton}`}>
          <span className={c.kpiLabel} style={{ opacity: 0.22 }}>{kpiLabels[0]}</span>
          <div className={`${s.skBlock} ${s.skKpiValue}`} />
          <div className={`${s.skBlock} ${s.skKpiSub}`} />
        </div>
        <div className={`${c.specCard} ${c.specCardKpi} ${s.specCardSkeleton}`}>
          <span className={c.kpiLabel} style={{ opacity: 0.22 }}>{kpiLabels[1]}</span>
          <div className={`${s.skBlock} ${s.skKpiValue}`} />
          <div className={`${s.skBlock} ${s.skKpiSub}`} />
        </div>
      </div>
    </section>
  )
}

// ── SkeletonLegendItems (standalone — must not be created during render) ──
type SkeletonLegendItem = { label: string; color: string; dashed: boolean }

function SkeletonLegendItems({ items }: { items: SkeletonLegendItem[] }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
      {items.map((item, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{
            display: 'inline-block', width: 24, height: 0, flexShrink: 0,
            borderTop: `${item.dashed ? '1.5px dashed' : '2px solid'} ${item.color}`,
          }} />
          <span style={{
            fontSize: 10, fontFamily: 'var(--font-mono)', fontWeight: 600,
            color: 'var(--text-400)', opacity: 0.5, whiteSpace: 'nowrap',
          }}>{item.label}</span>
        </div>
      ))}
    </div>
  )
}

// ── SkeletonChartSection ──────────────────────────────────────
// variant:
//   'xbar-r' (default) — 2 charts: X-Bar + R-Chart   → Inline
//   'i-mr'             — 2 charts: I-Chart + MR-Chart → Weight
//   'trend'            — 1 chart:  Trend Chart        → Temperature / Refrigerator / Oven

type ChartVariant = 'xbar-r' | 'i-mr' | 'trend'

interface SkeletonChartSectionProps {
  variant?: ChartVariant
}

export function SkeletonChartSection({ variant = 'xbar-r' }: SkeletonChartSectionProps) {
  const s = skeletonStyles
  const c = chartStyles

  // legend definitions per variant
  const LEGENDS: Record<ChartVariant, { top: { label: string; color: string; dashed: boolean }[]; topTitle: string; bottom?: { label: string; color: string; dashed: boolean }[]; bottomTitle?: string }> = {
    'xbar-r': {
      topTitle: 'X-Bar Chart',
      top: [
        { label: 'USL / LSL', color: 'rgba(220,38,38,0.50)', dashed: true },
        { label: 'UCL / LCL', color: 'rgba(217,119,6,0.50)', dashed: true },
        { label: 'CL',        color: 'rgba(22,163,74,0.50)',  dashed: false },
      ],
      bottomTitle: 'R-Chart',
      bottom: [
        { label: 'R-UCL', color: 'rgba(217,119,6,0.50)', dashed: true },
        { label: 'R-CL',  color: 'rgba(26,86,219,0.45)', dashed: false },
      ],
    },
    'i-mr': {
      topTitle: 'I-Chart (Individual)',
      top: [
        { label: 'USL / LSL', color: 'rgba(220,38,38,0.50)', dashed: true },
        { label: 'UCL / LCL', color: 'rgba(217,119,6,0.50)', dashed: true },
        { label: 'CL',        color: 'rgba(22,163,74,0.50)',  dashed: false },
      ],
      bottomTitle: 'MR-Chart',
      bottom: [
        { label: 'MR-UCL', color: 'rgba(217,119,6,0.50)', dashed: true },
        { label: 'MR-CL',  color: 'rgba(26,86,219,0.45)', dashed: false },
      ],
    },
    'trend': {
      topTitle: 'Trend Chart',
      top: [
        { label: 'USL / LSL', color: 'rgba(220,38,38,0.50)', dashed: true },
        { label: 'UCL / LCL', color: 'rgba(217,119,6,0.50)', dashed: true },
        { label: 'CL',        color: 'rgba(22,163,74,0.50)',  dashed: false },
      ],
    },
  }

  const cfg = LEGENDS[variant]

  return (
    <section className={c.chartSection}>
      <div className={`${c.chartSectionToolbar} ${s.specCardSkeleton}`}>
        <div className={c.chartSectionMeta}>
          <div className={`${s.skBlock} ${s.skChartToolbarTitle}`} />
          <div className={`${s.skBlock} ${s.skChartToolbarSub}`} />
        </div>
        <div className={`${s.skBlock} ${s.skExportBtn}`} />
      </div>

      {/* Top chart */}
      <div className={`${c.chartCard} ${s.specCardSkeleton}`}>
        <div className={c.chartHeader}>
          <h3 className={c.chartTitle} style={{ opacity: 0.28 }}>{cfg.topTitle}</h3>
          <div className={c.chartLegend}>
            <SkeletonLegendItems items={cfg.top} />
          </div>
        </div>
        <div className={c.chartWrap} style={{ position: 'relative' }}>
          <SkeletonChart mode="xbar" />
        </div>
      </div>

      {/* Bottom chart — only for 2-chart variants */}
      {cfg.bottom && cfg.bottomTitle && (
        <div className={`${c.chartCard} ${s.specCardSkeleton}`}>
          <div className={c.chartHeader}>
            <h3 className={c.chartTitle} style={{ opacity: 0.28 }}>{cfg.bottomTitle}</h3>
            <div className={c.chartLegend}>
              <SkeletonLegendItems items={cfg.bottom} />
            </div>
          </div>
          <div className={c.chartWrap} style={{ position: 'relative' }}>
            <SkeletonChart mode="r" />
          </div>
        </div>
      )}
    </section>
  )
}