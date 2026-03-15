// ============================================================
// page.tsx — Next.js route entry point — THIN FILE
// ไฟล์นี้บางมากโดยตั้งใจ: Next.js App Router ต้องการ
// Suspense boundary รอบ useSearchParams()
// ============================================================

import { Suspense } from 'react'
import InlinePage   from './InlinePage'

export default function Page() {
  return (
    <Suspense>
      <InlinePage />
    </Suspense>
  )
}