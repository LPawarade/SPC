// ============================================================
// SkeletonDashboard.tsx — SPC System / Inline Dashboard
// Skeleton UI แสดงโครงสร้าง dashboard ก่อนข้อมูลโหลดเสร็จ
// ============================================================

import specStyles     from './styles/spec.module.css'
import chartStyles    from './styles/chart.module.css'
import skeletonStyles from './styles/skeleton.module.css'

// ── Spec + KPI skeleton ───────────────────────────────────────────────────
export function SkeletonSpecSection() {
  const s = skeletonStyles
  const c = specStyles
  return (
    <section className={c.specSection}>
      {/* Main spec card */}
      <div className={`${c.specCard} ${s.specCardSkeleton}`}>
        <div className={s.skeletonHeader}>
          <div className={`${s.skeletonBlock} ${s.skeletonTitle}`} />
          <div className={`${s.skeletonBlock} ${s.skeletonMeta}`} />
        </div>
        <div className={s.skeletonProcessGroup}>
          <div className={`${s.skeletonBlock} ${s.skeletonProcessName}`} />
          <div className={`${s.skeletonBlock} ${s.skeletonMachineName}`} />
        </div>
        <div className={s.skeletonLimitsTable}>
          {[0, 1, 2].map(i => (
            <div key={i} className={s.skeletonLimitsRow}>
              <div className={s.skeletonCell}>
                <div className={`${s.skeletonBlock} ${s.skeletonCellLabel}`} />
                <div className={`${s.skeletonBlock} ${s.skeletonCellValue}`} />
              </div>
              <div className={s.skeletonDivider} />
              <div className={s.skeletonCell}>
                <div className={`${s.skeletonBlock} ${s.skeletonCellLabel}`} />
                <div className={`${s.skeletonBlock} ${s.skeletonCellValue}`} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* KPI cards */}
      <div className={c.specCardSide}>
        {[0, 1].map(i => (
          <div key={i} className={`${c.specCard} ${c.specCardKpi} ${s.specCardSkeleton}`}>
            <div className={`${s.skeletonBlock} ${s.skeletonKpiLabel}`} />
            <div className={`${s.skeletonBlock} ${s.skeletonKpiValue}`} />
            <div className={`${s.skeletonBlock} ${s.skeletonKpiSub}`} />
          </div>
        ))}
      </div>
    </section>
  )
}

// ── Chart cards skeleton ──────────────────────────────────────────────────
export function SkeletonChartSection() {
  const s = skeletonStyles
  const c = chartStyles
  return (
    <section className={c.chartSection}>
      {[0, 1].map(i => (
        <div key={i} className={`${c.chartCard} ${s.specCardSkeleton}`}>
          {/* Header */}
          <div className={c.chartHeader}>
            <div className={`${s.skeletonBlock} ${s.skeletonChartTitle}`} />
            <div className={s.skeletonLegendGroup}>
              {[0, 1, 2, 3].map(j => (
                <div key={j} className={s.skeletonLegendItem}>
                  <div className={`${s.skeletonBlock} ${s.skeletonLegendLine}`} />
                  <div className={`${s.skeletonBlock} ${s.skeletonLegendText}`} />
                </div>
              ))}
            </div>
          </div>

          {/* Chart area — fake reference lines + flat line */}
          <div className={`${c.chartWrap} ${s.skeletonChartArea}`}>
            <svg width="100%" height="100%" preserveAspectRatio="none">
              <line x1="0" y1="30%" x2="100%" y2="30%"
                stroke="var(--border)" strokeDasharray="5 3" strokeWidth="1" />
              <line x1="0" y1="50%" x2="100%" y2="50%"
                stroke="var(--border)" strokeWidth="1.5" />
              <line x1="0" y1="70%" x2="100%" y2="70%"
                stroke="var(--border)" strokeDasharray="5 3" strokeWidth="1" />
              <polyline
                points="0,65 10%,55 20%,50 30%,58 40%,45 50%,52 60%,48 70%,55 80%,47 90%,53 100%,50"
                fill="none"
                stroke="var(--border-strong)"
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          </div>
        </div>
      ))}
    </section>
  )
}