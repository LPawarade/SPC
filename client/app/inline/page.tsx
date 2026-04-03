// ============================================================
// page.tsx — Next.js route entry point — THIN FILE
// ไม่ต้องใช้ Suspense แล้วเพราะ InlinePage ไม่ได้ใช้ useSearchParams()
// อ่าน URL params จาก window.location.search โดยตรงแทน
// ============================================================

import InlinePage from './InlinePage'

export default function Page() {
  return <InlinePage />
}