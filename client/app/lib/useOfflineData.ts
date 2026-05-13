'use client'

// app/lib/useOfflineData.ts (Refactored)
// WHY: Import API functions จาก api.ts — ทำให้การจัดการ Auth, Error, Retry อยู่จุดเดียว

import { useState, useCallback } from 'react'
import type { OfflineProcess, OfflineDataRow } from './offlineTypes'
import { fetchOfflineData } from './api'

export type { OfflineDataRow }

interface FetchParams {
  process: OfflineProcess
  specId: number
  startDate?: string
  endDate?: string
  monthlyOrDaily?: 'Daily' | 'Monthly'
  month?: number
  year?: number
  shift?: string
  head?: string
  useReal?: boolean
  model?: string
  fullModelId?: number
}

export function useOfflineData() {
  const [data, setData] = useState<OfflineDataRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async (
    params: FetchParams,
    signal?: AbortSignal
  ): Promise<OfflineDataRow[]> => {
    setLoading(true)
    setError(null)

    try {
      // WHY: เรียกใช้ fetchOfflineData จาก api.ts —
      // 1. ไม่ต้องจัดการ fetch, credentials, headers, error parsing ซ้ำ
      // 2. ถ้า Backend เปลี่ยนวิธี Auth หรือ Error Format แก้ที่ api.ts ที่เดียว
      // 3. ทำให้ Hook นี้โฟกัสแค่ "จัดการ State ของ UI" เท่านั้น (Single Responsibility)
      const result = await fetchOfflineData(params, signal)

      setData(result)
      return result

    } catch (e) {
      // WHY: เช็ค AbortError — ไม่แสดง Error ให้ผู้ใช้ถ้า Request ถูกยกเลิกจากการเปลี่ยนหน้า
      if (e instanceof Error && e.name !== 'AbortError') {
        setError(e.message)
      }
      return []
    } finally {
      setLoading(false)
    }
  }, []) // WHY: dependency ว่าง — เพราะฟังก์ชันที่เรียกจากภายนอก (fetchOfflineData) stable อยู่แล้ว

  const clearData = useCallback(() => setData([]), [])

  return { data, loading, error, fetchData, clearData }
}