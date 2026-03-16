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
// FIX: SVG <polyline> points ต้องเป็นตัวเลข absolute เท่านั้น
// ไม่รองรับ % — ใช้ viewBox="0 0 1000 300" แล้วใช้ตัวเลขภายใน viewBox แทน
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

          {/* Chart area — fake reference lines + fake data line
              viewBox="0 0 1000 300" → ใช้ตัวเลขสัมบูรณ์ภายใน viewBox
              preserveAspectRatio="none" → ยืด/หดตาม container */}
          <div className={`${c.chartWrap} ${s.skeletonChartArea}`}>
            <svg
              viewBox="0 0 1000 300"
              preserveAspectRatio="none"
              width="100%"
              height="100%"
            >
              {/* UCL dashed line */}
              <line
                x1="0" y1="90" x2="1000" y2="90"
                stroke="var(--border)"
                strokeDasharray="8 5"
                strokeWidth="1.5"
              />
              {/* CL solid line */}
              <line
                x1="0" y1="150" x2="1000" y2="150"
                stroke="var(--border)"
                strokeWidth="2"
              />
              {/* LCL dashed line */}
              <line
                x1="0" y1="210" x2="1000" y2="210"
                stroke="var(--border)"
                strokeDasharray="8 5"
                strokeWidth="1.5"
              />
              {/* Fake data polyline — absolute coordinates inside viewBox */}
              <polyline
                points="0,195 100,165 200,150 300,174 400,135 500,156 600,144 700,165 800,141 900,159 1000,150"
                fill="none"
                stroke="var(--border-strong)"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          </div>
        </div>
      ))}
    </section>
  )
}