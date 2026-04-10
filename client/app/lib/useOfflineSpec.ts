// app/lib/useOfflineSpec.ts (Refactored)
'use client'

import { useState, useEffect, useCallback } from 'react'
// WHY: Import API function จาก api.ts — รวมศูนย์การจัดการ API ไว้ที่เดียว
import type { OfflineProcess, OfflineSpec } from './offlineTypes'
import { fetchOfflineSpecs } from './api'

export function useOfflineSpec(process: OfflineProcess) {
  const [specs, setSpecs] = useState<OfflineSpec[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)

  useEffect(() => {
    const ctrl = new AbortController()

    setLoading(true)
    setError(null)

    // WHY: เรียก fetchOfflineSpecs จาก api.ts — 
    // ไม่ต้องเขียน fetch, credentials, error parsing ซ้ำในนี้
    fetchOfflineSpecs(process, ctrl.signal)
  .then(data => {
    console.log('fetchOfflineSpecs success:', data)  // ← เพิ่ม
    setSpecs(data)
  })
  .catch(e => {
    console.error('fetchOfflineSpecs error:', e)  // ← เพิ่ม
    if (e.name !== 'AbortError') {
      setError(e.message)
    }
  })
      .finally(() => setLoading(false))

    return () => ctrl.abort() // WHY: Cleanup — ยกเลิก Request เมื่อ Component หลุดหรือ process เปลี่ยน
  }, [process, refreshToken])

  const refetchSpec = useCallback(() => {
    setRefreshToken(t => t + 1) // WHY: ใช้เลข counter — รับประกันว่า useEffect จะทำงานแม้ค่าเดิม
  }, [])

  // ─── WHY: เปลี่ยนจาก useMemo เป็น useCallback ───────────────────────────
  // เหตุผล:
  // 1. useCallback ออกแบบมาสำหรับ "ฟังก์ชัน" โดยตรง — semantically ถูกต้องกว่า
  // 2. React สามารถ optimize การเปรียบเทียบ dependency ได้ดีกว่าในบางกรณี
  // 3. ทำให้ Developer คนอื่นอ่านแล้วเข้าใจทันทีว่า "นี่คือฟังก์ชันที่ memoized"
  // 4. ป้องกันความสับสนว่า "ทำไม useMemo ถึงคืนฟังก์ชัน?"
  // ───────────────────────────────────────────────────────────────────────
  const findSpec = useCallback((machine?: string): OfflineSpec | null => {
    if (!specs.length || !machine) return null
    return specs.find(s => s.Machine === machine) ?? null
  }, [specs]) // WHY: dependency แค่ specs — เพราะฟังก์ชันนี้ขึ้นกับข้อมูล specs เท่านั้น

  return { specs, loading, error, findSpec, refetchSpec }
}