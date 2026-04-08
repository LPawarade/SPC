// app/lib/useOfflineData.ts
'use client'

import { useState, useCallback } from 'react'
import config from '@/config'
import type { OfflineProcess, OfflineDataRow } from './offlineTypes'

export type { OfflineDataRow }

interface FetchParams {
  process: OfflineProcess
  specId: number
  // Daily / Oven mode
  startDate?: string        // YYYY-MM-DD
  endDate?: string        // YYYY-MM-DD
  // Monthly mode
  monthlyOrDaily?: 'Daily' | 'Monthly'
  month?: number        // 1-12
  year?: number        // 2000-2100
  // Optional
  shift?: string
  head?: string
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
      // ─── Build query string ─────────────────────────────────────────────
      const raw: Record<string, string> = {
        process: params.process,
        specId: String(params.specId),
      }

      if (params.monthlyOrDaily) raw.monthlyOrDaily = params.monthlyOrDaily
      if (params.startDate) raw.startDate = params.startDate
      if (params.endDate) raw.endDate = params.endDate
      if (params.month != null) raw.month = String(params.month)
      if (params.year != null) raw.year = String(params.year)
      if (params.shift) raw.shift = params.shift
      if (params.head) raw.head = params.head

      const qs = new URLSearchParams(raw)

      const res = await fetch(
        `${config.apiServer}/api/offline/data?${qs}`,
        {
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          signal,
        }
      )

      const contentType = res.headers.get('Content-Type') ?? ''
      if (!res.ok || !contentType.includes('application/json')) {
        let errorMsg = `Request failed: ${res.status}`
        try {
          const errData = await res.json()
          if (errData?.message) errorMsg = errData.message
        } catch { /* ใช้ errorMsg เดิม */ }
        throw new Error(errorMsg)
      }

      const json = await res.json()
      if (!json.success) throw new Error(json.message ?? 'Operation failed')

      setData(json.data)
      return json.data as OfflineDataRow[]

    } catch (e) {
      if (e instanceof Error && e.name !== 'AbortError') {
        setError(e.message)
      }
      return []
    } finally {
      setLoading(false)
    }
  }, [])

  const clearData = useCallback(() => setData([]), [])

  return { data, loading, error, fetchData, clearData }
}