// components/OfflineDot.tsx
// WHY: แยก dot renderer ออกมาเพราะ OvenPage, RefrigeratorPage (TrendDot),
// และ WeightPage มี OvenDot/TrendDot/DotRenderer ที่ logic เหมือนกัน ~95%
// ต่างกันแค่ field ที่ใช้ดู status ('status' vs 'mrStatus')
//
// การมี 3 copies หมายความว่า:
//   - ถ้าจะเพิ่ม pulse animation ให้ warn (ปัจจุบันมีแค่ ooc) → แก้ 3 ที่
//   - ถ้าจะเปลี่ยนสี ok จาก #059669 → แก้ 3 ที่
//   - เสี่ยงที่ copy จะเริ่ม diverge ตามเวลา
//
// WHY ไม่รวมกับ InlineChartPrimitives.tsx (DotRenderer ของ InlinePage):
//   - Inline dot มี spec prop เพื่อ call getXBarStatus/getRStatus
//   - Offline dot รับ status ที่ compute แล้วมาตรงๆ (เพราะ status field อยู่ใน chartData)
//   - Interface ต่างกันพอที่จะแยกไฟล์ได้ชัดเจนกว่าการ merge

// ── Types ─────────────────────────────────────────────────────────────────

// WHY: ใช้ 'ok' | 'warn' | 'ooc' แทน enum
// เพราะ string literal type ทำงานได้ดีกับ JSON และ comparison ทั่วไป
// และ consistent กับ TempStatus ที่นิยามใน offlineTypes.ts
type DotStatus = 'ok' | 'warn' | 'ooc'

// WHY: ทำให้ status เป็น required แต่ onClick เป็น optional
// เพราะ non-admin user ไม่มี click handler → ไม่ต้องส่ง prop ว่าง
export interface OfflineDotProps {
  cx?: number
  cy?: number
  // WHY: status คำนวณมาแล้วจาก chartData → ไม่ต้อง pass spec มาคำนวณใหม่ใน dot
  // ต่างจาก InlinePage ที่ dot ต้อง call getXBarStatus(payload.Avg, spec) เพราะ
  // chartData ของ inline ไม่เก็บ status field ไว้
  status: DotStatus
  isAdmin?: boolean
  onClick?: () => void
  active?: boolean // ← เพิ่ม
}

// ── Style config ──────────────────────────────────────────────────────────

// WHY: config object แทน if-else chain หรือ ternary ซ้อนกัน
// อ่านง่ายกว่า และถ้าต้องการเพิ่ม status ใหม่ แก้ที่ config เดียว
// TypeScript จะ warn ถ้า status ที่เป็นไปได้ยังไม่มีใน config
const DOT_STYLE: Record<DotStatus, { fill: string; r: number; pulse: boolean }> = {
  ooc:  { fill: '#dc2626', r: 6,   pulse: true  },
  warn: { fill: '#d97706', r: 4.5, pulse: false },
  ok:   { fill: '#059669', r: 4,   pulse: false },
}

// ── Component ─────────────────────────────────────────────────────────────

/**
 * OfflineDot — shared dot renderer สำหรับ offline page charts
 *
 * ใช้แทน OvenDot, TrendDot (Refrigerator), และ DotRenderer (Weight)
 * ที่มี logic เหมือนกันทั้งหมด
 *
 * WHY แยกเป็น named export ไม่ใช่ default:
 * ทำให้ import ชัดเจนและ tree-shaking ทำงานได้ดีกว่า
 */
export function OfflineDot({ cx, cy, status, isAdmin, onClick, active }: OfflineDotProps) {
  if (cx == null || cy == null) return null

  const cfg = { ...DOT_STYLE[status] }
  if (active) {
    cfg.r += 2 // Increase radius when active
  }

  return (
    <g
      tabIndex={-1}
      // WHY: ไม่ใส่ cursor: pointer ถ้าไม่มี onClick
      // เพราะ pointer cursor บอก user ว่า clickable แต่ถ้า click ไม่ทำอะไร → confusing
      style={{ cursor: isAdmin && onClick ? 'pointer' : 'default', outline: 'none' }}
      onClick={() => { if (isAdmin && onClick) onClick() }}
    >
      {/* WHY: pulse ring แสดงเฉพาะ OOC เพื่อดึงความสนใจ
          warn ไม่มี pulse เพราะถ้าทุก warn pulse จะ noisy เกินเมื่อมีหลาย warn points */}
      {cfg.pulse && (
        <circle
          cx={cx} cy={cy}
          r={cfg.r + 5}
          fill="none"
          stroke={cfg.fill}
          strokeWidth={1}
          strokeOpacity={0.35}
        />
      )}
      {/* WHY: outer glow circle ทำให้ dot ดูมี depth และชัดขึ้นบน dark theme */}
      <circle
        cx={cx} cy={cy}
        r={cfg.r + 3}
        fill={cfg.fill}
        fillOpacity={0.12}
      />
      {/* WHY: white stroke รอบ dot ทำให้อ่านออกแม้ line chart ผ่านกลาง dot */}
      <circle
        cx={cx} cy={cy}
        r={cfg.r}
        fill={cfg.fill}
        stroke="#fff"
        strokeWidth={1.5}
      />
    </g>
  )
}

// ── Daily dot variant ─────────────────────────────────────────────────────
// WHY: Refrigerator Daily chart ใช้ dot ที่มี visual ต่างออกไป
// - สีขึ้นกับ shift (A=blue, B=purple, C=cyan) ไม่ใช่ status
// - OOC แสดงเป็น red ทับ shift color
// - ขนาดต่างกัน (OOC r=5, normal r=3)
//
// แยกเป็น component ย่อยในไฟล์เดียวกัน ไม่ใช่ไฟล์แยก
// เพราะ DailyDot เกี่ยวข้องกับ offline chart เหมือนกัน
// และ import จากไฟล์เดียวทำให้ caller ไม่ต้อง import 2 ที่

const SHIFT_FILL: Record<string, string> = {
  A: '#2563eb',
    B: '#ea580c',
    C: '#7c3aed',
}

export interface DailyDotProps {
  cx?: number
  cy?: number
  judge: 'OK' | 'NG'
  shift: string
  isAdmin?: boolean
  onClick?: () => void
  active?: boolean // ← เพิ่ม
}

export function DailyDot({ cx, cy, judge, shift, isAdmin, onClick, active }: DailyDotProps) {
  if (cx == null || cy == null) return null

  const isNG = judge === 'NG'
  // WHY: NG override shift color เป็น red เพื่อให้เห็นปัญหาชัดเจน
  // ถ้าใช้ shift color ตลอด NG dot จะถูก shift color บัง ดูยาก
  const fill = isNG ? '#dc2626' : (SHIFT_FILL[shift] ?? '#059669')
  let r = isNG ? 6.5 : 5
  if (active) r += 2 // Increase radius when active

  return (
    <g
      tabIndex={-1}
      style={{ cursor: isAdmin && onClick ? 'pointer' : 'default', outline: 'none' }}
      onClick={() => { if (isAdmin && onClick) onClick() }}
    >
      {isNG && (
        <circle
          cx={cx} cy={cy}
          r={r + 5}
          fill="none"
          stroke={fill}
          strokeWidth={1}
          strokeOpacity={0.35}
        />
      )}
      {/* WHY: outer glow circle ทำให้ dot ของ Daily โดดเด่นทัดเทียมกับกราฟ Trend */}
      <circle
        cx={cx} cy={cy}
        r={r + 3}
        fill={fill}
        fillOpacity={isNG ? 0.2 : 0.15}
      />
      <circle
        cx={cx} cy={cy}
        r={r}
        fill={fill}
        stroke="#fff"
        strokeWidth={1.5}
      />
    </g>
  )
}