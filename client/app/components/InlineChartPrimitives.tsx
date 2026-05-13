// components/InlineChartPrimitives.tsx
// WHY: แยก DotRenderer, XBarTooltip, RTooltip, LegendGroup ออกมา
// เพราะทั้งหมดเป็น pure presentational — ไม่ใช้ state ของ InlinePage เลย
// การอยู่ใน InlinePage.tsx ทำให้ไฟล์ยาวโดยไม่จำเป็น
// และทำให้ยากที่จะ reuse ถ้าต้องการใช้ใน page อื่น (เช่น OfflinePage)

import type { ChartDataPoint, InlineSpec, SPCStatus } from '../lib/inlineTypes'
import { getXBarStatus, getRStatus } from '@/app/lib/inlineHelpers'

// ── DateTime formatter ────────────────────────────────────────────────────
// WHY: ย้าย formatThaiDateTime มาอยู่ที่นี่เพราะใช้เฉพาะใน chart components
// ถ้าอยู่ใน InlinePage จะถูก recreate ทุก render (ไม่ได้ใส่ useCallback)
// ย้ายมาเป็น module-level function → create ครั้งเดียวตอน module load
export function formatThaiDateTime(raw: string | undefined): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (isNaN(d.getTime())) return String(raw)
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(d)
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '00'
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}:${get('second')}`
}

// ── DotRenderer ───────────────────────────────────────────────────────────
// WHY: แยกเป็น component แทน inline function ใน dot prop ของ Recharts
// Recharts เรียก dot renderer ทุก data point ต่อ render
// ถ้าเป็น inline arrow function → new function reference ทุกครั้ง
// → Recharts ถือว่า prop เปลี่ยน → re-render dot ทุกตัวแม้ data ไม่เปลี่ยน

export interface DotRendererProps {
  cx?: number
  cy?: number
  payload?: ChartDataPoint
  spec?: InlineSpec
  valueKey?: 'avg' | 'r'
  isAdmin?: boolean
  onClick?: (point: ChartDataPoint) => void
  active?: boolean // ← เพิ่ม
}
export function DotRenderer({
  cx, cy, payload, spec, valueKey, isAdmin, onClick, active,
}: DotRendererProps) {
  if (!cx || !cy || !payload || !spec) return null

  // ← เพิ่ม: ซ่อน dot ถ้าเป็น fallback point (ID === 0 และ label ว่าง)
  if (payload.ID === 0 && !payload.label) return null

  const status: SPCStatus = valueKey === 'avg'
    ? getXBarStatus(payload.Avg, spec)
    : getRStatus(payload.r, spec)

  // WHY: config object แทน if-else chain
  // อ่านง่ายกว่า ไม่มี fallthrough risk และ TypeScript จะ warn ถ้า status ขาด case
  const cfg = { ...{
    ooc: { fill: '#dc2626', r: 6, pulse: true },
    warn: { fill: '#d97706', r: 4.5, pulse: false },
    ok: { fill: '#059669', r: 4, pulse: false },
  }[status] }

  if (active) {
    cfg.r += 2 // Increase radius when active
  }

  return (
    <g
      tabIndex={-1}
      style={{ outline: 'none', cursor: isAdmin ? 'pointer' : undefined }}
      onClick={() => { if (isAdmin) onClick?.(payload) }}
    >
      {cfg.pulse && (
        <circle
          cx={cx} cy={cy} r={cfg.r + 5}
          fill="none" stroke={cfg.fill}
          strokeWidth={1} strokeOpacity={0.35}
        />
      )}
      <circle
        cx={cx} cy={cy} r={cfg.r + 3}
        fill={cfg.fill}
        fillOpacity={status === 'ooc' ? 0.18 : 0.10}
      />
      <circle
        cx={cx} cy={cy} r={cfg.r}
        fill={cfg.fill} stroke="#fff" strokeWidth={1.5}
      />
    </g>
  )
}

// ── Tooltip internals ─────────────────────────────────────────────────────
// WHY: แยก X values list เป็น sub-component เล็กๆ
// เพราะถูกใช้ทั้งใน XBarTooltip และ RTooltip
// DRY และถ้าต้องการเพิ่ม X6 ในอนาคต แก้ที่เดียว
function XValueRows({
  payload,
  spec,
  highlightOutSpec,
}: {
  payload: ChartDataPoint
  spec?: InlineSpec
  highlightOutSpec: boolean
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 8 }}>
      {([1, 2, 3, 4, 5] as const).map(i => {
        const xVal = payload[`X${i}` as keyof ChartDataPoint] as number
        const outSpec = highlightOutSpec && spec && (xVal > spec.MaxVal || xVal < spec.MinVal)
        return (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--text-400)', fontWeight: 600 }}>X{i}</span>
            <span style={{
              fontSize: 13, fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
              color: outSpec ? '#dc2626' : 'var(--text-600)',
            }}>
              {xVal != null ? xVal.toFixed(2) : '—'}
            </span>
          </div>
        )
      })}
    </div>
  )
}

// ── Tooltip shared styles ─────────────────────────────────────────────────
// WHY: inline style object สร้างใหม่ทุก render
// ย้ายส่วนที่ static มาเป็น constant → React ไม่ต้องเปรียบเทียบ object ใหม่
const tooltipBaseStyle: React.CSSProperties = {
  background: 'var(--surface-0)',
  borderRadius: 8,
  padding: '12px 16px',
  fontSize: 14,
  boxShadow: '0 8px 24px rgba(0,0,0,.14), 0 2px 6px rgba(0,0,0,.07)',
  fontFamily: 'var(--font-mono)',
  minWidth: 220,
}

const statusBadgeBase: React.CSSProperties = {
  color: '#fff',
  fontSize: 11,
  fontWeight: 800,
  letterSpacing: '.12em',
  padding: '2px 8px',
  borderRadius: 4,
  display: 'inline-block',
  marginBottom: 8,
  textTransform: 'uppercase',
}

// ── XBarTooltip ───────────────────────────────────────────────────────────
interface TooltipEntry { payload: ChartDataPoint }
interface TooltipProps {
  active?: boolean
  payload?: TooltipEntry[]
  spec?: InlineSpec
}

export function XBarTooltip({ active, payload, spec }: TooltipProps) {
  if (!active || !payload?.length || !spec) return null
  const d = payload[0].payload
  const status = getXBarStatus(d.Avg, spec)
  const isOOC = status === 'ooc'
  const isWarn = status === 'warn'

  const warningMsg =
    d.Avg > (spec.MaxVal ?? Infinity) ? `▲ Exceeds MAX ${spec.MaxVal?.toFixed(2) ?? '—'}`
      : d.Avg < (spec.MinVal ?? -Infinity) ? `▼ Below MIN ${spec.MinVal?.toFixed(2) ?? '—'}`
        : d.Avg > (spec.UCL ?? Infinity) ? `▲ Above UCL ${spec.UCL?.toFixed(2) ?? '—'}`
          : d.Avg < (spec.LCL ?? -Infinity) ? `▼ Below LCL ${spec.LCL?.toFixed(2) ?? '—'}`
            : null

  return (
    <div style={{
      ...tooltipBaseStyle,
      border: `1px solid ${isOOC ? '#fca5a5' : 'var(--border-default)'}`,
    }}>
      {(isOOC || isWarn) && (
        <div style={{ ...statusBadgeBase, background: isOOC ? '#dc2626' : '#d97706' }}>
          {isOOC ? 'OOC' : 'WARN'}
        </div>
      )}
      <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-700)', marginBottom: 4 }}>
        {formatThaiDateTime(d.label)}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-400)', marginBottom: 10 }}>
        Lot: {d.LotMO || '—'}
      </div>

      <XValueRows payload={d} spec={spec} highlightOutSpec />

      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
        borderTop: '1px solid var(--border-default)',
        paddingTop: 6, marginBottom: warningMsg ? 6 : 0,
      }}>
        <span style={{ fontSize: 13, color: 'var(--text-500)', fontWeight: 600 }}>X̄ Avg</span>
        <span style={{
          fontSize: 26, fontWeight: 800, fontVariantNumeric: 'tabular-nums',
          color: isOOC ? '#dc2626' : isWarn ? '#d97706' : '#059669',
          letterSpacing: '-.01em',
        }}>
          {d.Avg.toFixed(2)}
        </span>
      </div>
      {warningMsg && (
        <div style={{ fontSize: 12, color: isOOC ? '#dc2626' : '#d97706', fontWeight: 700 }}>
          {warningMsg}
        </div>
      )}
    </div>
  )
}

// ── RTooltip ──────────────────────────────────────────────────────────────
export function RTooltip({ active, payload, spec }: TooltipProps) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  const status = spec ? getRStatus(d.r, spec) : 'ok'
  const isOOC = status === 'ooc'
  const isWarn = status === 'warn'
  const valueColor = isOOC ? '#dc2626' : isWarn ? '#d97706' : '#059669'

  return (
    <div style={{
      ...tooltipBaseStyle,
      border: `1px solid ${isOOC ? '#fca5a5' : 'var(--border-default)'}`,
      padding: '12px 16px',
      minWidth: 160,
    }}>
      {(isOOC || isWarn) && (
        <div style={{ ...statusBadgeBase, background: isOOC ? '#dc2626' : '#d97706' }}>
          {isOOC ? 'OOC' : 'WARN'}
        </div>
      )}
      <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-700)', marginBottom: 10 }}>
        {formatThaiDateTime(d.label)}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-400)', marginBottom: 10 }}>
        Lot {d.LotMO || '—'}
      </div>

      {/* WHY: RTooltip ไม่ highlight out-spec เพราะ R chart วัด variability ไม่ใช่ absolute value */}
      <XValueRows payload={d} spec={spec} highlightOutSpec={false} />

      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        borderTop: '1px solid var(--border-default)', paddingTop: 6,
      }}>
        <span style={{ fontSize: 11, color: 'var(--text-400)' }}>R Range</span>
        <span style={{ color: valueColor, fontWeight: 800, fontVariantNumeric: 'tabular-nums', fontSize: 14 }}>
          {d.r.toFixed(2)}
        </span>
      </div>
      <div style={{ color: 'var(--text-300)', fontSize: 10, marginTop: 6 }}>
        max − min of X1–X5
      </div>
    </div>
  )
}

// ── LegendGroup ───────────────────────────────────────────────────────────
interface LegendItem {
  color: string
  label: string
  dashed?: boolean
  solid?: boolean
}

interface LegendGroupProps { items: LegendItem[] }

export function LegendGroup({ items }: LegendGroupProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
      {items.map((item, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <span style={{
            display: 'inline-block', width: 24, height: 0,
            borderTop: item.solid
              ? `2.5px solid ${item.color}`
              : `2px dashed ${item.color}`,
            flexShrink: 0, opacity: 0.9,
          }} />
          <span style={{
            fontSize: 13, color: item.color,
            fontFamily: 'var(--font-mono)', letterSpacing: '.04em',
            whiteSpace: 'nowrap', fontWeight: 700,
          }}>
            {item.label}
          </span>
        </div>
      ))}
    </div>
  )
}