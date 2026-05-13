// lib/offlineUtils.ts
// WHY: รวม pure utility functions ที่ถูก copy ไปทุก offline page
// (OvenPage, RefrigeratorPage, WeightPage) ไว้ที่เดียว
//
// เหตุผลที่แยกเป็นไฟล์นี้โดยเฉพาะ ไม่รวมใน inlineHelpers.ts:
//   - inlineHelpers.ts มี React hook (useChartColors) → import ได้แค่ใน client component
//   - offlineUtils.ts เป็น pure functions ทั้งหมด → ใช้ได้ทั้ง client, server, และ test
//   - separation of concern: inline = SPC/X-bar/R logic, offline = temperature/weight/oven

// ── Date / Time formatters ────────────────────────────────────────────────

/**
 * WHY: แปลง "YYYY-MM-DD" → "DD/MM/YYYY"
 * format นี้ใช้แสดงใน table ของทุก offline page
 * แยกเป็นฟังก์ชันเดียวเพราะถ้าต้องการเปลี่ยน locale หรือ separator
 * แก้ที่เดียวกระทบทุกหน้าพร้อมกัน
 */
export function fmtDate(d: string): string {
  if (!d) return ''
  const parts = d.split('-')
  if (parts.length !== 3) return d
  const [y, m, dd] = parts
  return `${dd}/${m}/${y}`
}

/**
 * WHY: แปลง UTC Date String เป็น Local Date/Time (Asia/Bangkok)
 * เพราะ API คืนค่าเป็น UTC (มี Z ต่อท้าย) ถ้าใช้ split('T') ตรงๆ จะได้เวลา UTC
 */
export function parseThaiDateTime(raw: string | undefined): { date: string, time: string } {
  if (!raw) return { date: '', time: '' }
  
  // WHY: ถ้าเป็น string ที่มาจากการ serialize แบบใหม่ (ไม่มี Z หรือ +07:00)
  // ให้ split ตรงๆ เพื่อรักษาเวลาเดิมไว้ ไม่ให้โดน Timezone shift
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}$/.test(raw)) {
    const [datePart, timePart] = raw.includes("T") ? raw.split("T") : raw.split(" ")
    return {
      date: datePart,
      time: timePart
    }
  }

  const d = new Date(raw)
  if (isNaN(d.getTime())) {
    const s = String(raw)
    const [datePart, timePart] = s.includes("T") ? s.split("T") : s.split(" ")
    return {
      date: datePart ? datePart.slice(0, 10) : '',
      time: timePart ? timePart.slice(0, 8) : '00:00:00'
    }
  }
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false
  }).formatToParts(d)
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '00'
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}:${get('second')}`
  }
}
  
  /**
   * WHY: แสดงแค่ HH:MM ตัด seconds ออก
   * ข้อมูลจาก API ส่งมาเป็น HH:MM:SS ซึ่งละเอียดเกินในบริบท production floor
   * slice(0,5) ปลอดภัยแม้ string สั้นกว่า 5 ตัว → คืน string เดิม ไม่ throw
   */
  export function fmtTime(t: string): string {
    return t.slice(0, 5)
  }
  
  /**
   * WHY: แปลง "YYYY-MM" → "Jan 2025" สำหรับแสดงใน filter label และ chart title
   * ใช้ hardcoded array แทน Intl.DateTimeFormat เพราะ:
   *   1. ต้องการ "Jan" ไม่ใช่ "January" → Intl ต้องการ short format ซึ่ง locale-dependent
   *   2. ทำงานเหมือนกันทุก environment โดยไม่ขึ้นกับ browser locale settings
   */
  export function formatMonthDisplay(ym: string): string {
    if (!ym) return ''
    const [y, m] = ym.split('-')
    const names = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                        'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    return `${names[parseInt(m)]} ${y}`
  }
  
  /**
   * WHY: สร้าง array ของ 12 เดือนย้อนหลังจากปัจจุบัน format "YYYY-MM"
   * ใช้เป็น options ของ month filter dropdown ทุก offline page
   * คำนวณ runtime ไม่ hardcode เพราะ options จะเก่าลงทุกเดือนถ้า hardcode
   *
   * WHY new Date(year, month - i, 1) แทนการลบ month ตรงๆ:
   * JavaScript Date จัดการ month underflow ให้อัตโนมัติ
   * เช่น month=0 - 1 → Date แปลงเป็น Dec ปีก่อนหน้าโดยไม่ต้องเขียน logic เพิ่ม
   */
  export function getLast12Months(): string[] {
    const months: string[] = []
    const now = new Date()
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const y = d.getFullYear()
      const m = String(d.getMonth() + 1).padStart(2, '0')
      months.push(`${y}-${m}`)
    }
    return months
  }
  
  /**
   * WHY: สร้าง label "DD/MM HH:MM" สำหรับ X-axis ของ chart
   * รูปแบบนี้กระชับและอ่านออกในพื้นที่แคบของ chart
   * แยกออกมาเพราะ offline page ทุกหน้าใช้รูปแบบเดียวกัน
   */
  export function formatChartLabel(date: string, time: string): string {
    const [, m, d] = date.split('-')
    const [h, min] = time.split(':')
    return `${d}/${m} ${h}:${min}`
  }
  
  // ── Month range helpers ───────────────────────────────────────────────────
  
  /**
   * WHY: คำนวณวันสุดท้ายของเดือนจาก "YYYY-MM"
   * trick: new Date(year, month, 0) = วันที่ 0 ของเดือนถัดไป = วันสุดท้ายของเดือนนี้
   * รองรับ leap year โดยอัตโนมัติ ไม่ต้อง hardcode 28/29/30/31
   */
  export function getMonthLastDay(ym: string): number {
    const [y, m] = ym.split('-').map(Number)
    return new Date(y, m, 0).getDate()
  }
  
  /**
   * WHY: แปลง "YYYY-MM" → { startDate: "YYYY-MM-01", endDate: "YYYY-MM-DD" }
   * หลาย API endpoint ของ offline ต้องการ startDate/endDate แทน month/year
   * (เช่น Oven ใช้ startDate/endDate, ส่วน Frige Monthly ใช้ month/year)
   * รวม logic ไว้ที่เดียวเพื่อไม่ต้อง recalculate ซ้ำในแต่ละ page
   */
  export function monthToDateRange(ym: string): { startDate: string; endDate: string } {
    const lastDay = getMonthLastDay(ym)
    return {
      startDate: `${ym}-01`,
      endDate: `${ym}-${String(lastDay).padStart(2, '0')}`,
    }
  }
  
  // ── URL sync helpers ──────────────────────────────────────────────────────
  
  /**
   * WHY: อ่าน URL search params โดยไม่ใช้ useSearchParams()
   *
   * useSearchParams() ใน Next.js App Router trigger re-suspend ทุกครั้งที่ URL เปลี่ยน
   * รวมถึง replaceState ที่เราเรียกเอง → component remount → rehydrate loop
   *
   * SSR guard จำเป็นเพราะ useState initializer รันทั้ง server และ client
   * ถ้าไม่มี guard → server throw ReferenceError: window is not defined
   * เมื่อ SSR ได้ fallback และ client hydrate ได้ค่าจาก URL → ไม่มี mismatch
   * เพราะ React 18 ยอมรับ client-only state ที่เกิดจาก useState initializer
   */
  export function readParam(key: string, fallback = ''): string {
    if (typeof window === 'undefined') return fallback
    return new URLSearchParams(window.location.search).get(key) ?? fallback
  }
  
  /**
   * WHY: เขียน URL โดยใช้ replaceState แทน router.replace()
   * router.replace() ใน App Router trigger re-render + Suspense re-suspend
   * replaceState เปลี่ยน URL เงียบๆ โดยไม่ทำให้ React re-render
   *
   * รับ Record<string, string | undefined> เพื่อให้ caller ส่ง object ได้สะดวก
   * key ที่มีค่าเป็น undefined, null, หรือ '' จะไม่ถูกใส่ใน URL
   * (ป้องกัน URL ยาวโดยไม่จำเป็น เช่น ?shift=&head=)
   */
  export function syncUrl(params: Record<string, string | number | undefined>): void {
    if (typeof window === 'undefined') return
    const sp = new URLSearchParams()
    for (const [key, val] of Object.entries(params)) {
      if (val !== undefined && val !== null && val !== '') {
        sp.set(key, String(val))
      }
    }
    const newUrl = sp.toString()
      ? `${window.location.pathname}?${sp.toString()}`
      : window.location.pathname
    const currUrl = `${window.location.pathname}${window.location.search}`
    if (newUrl !== currUrl) {
      window.history.replaceState(null, '', newUrl)
    }
  }