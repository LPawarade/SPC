// hooks/useInlineData.ts
// WHY: แยก data-fetching layer ออกจาก InlinePage
// เพราะ applyFilters + refetchData + specCache + abortRef
// เป็น cohesive unit เดียว — ถ้าทิ้งไว้ใน page จะเกิด
// "scroll หา state ที่เกี่ยวกัน" ทุกครั้งที่แก้ logic

import { useState, useCallback, useRef } from 'react'
import { fetchSpec, fetchInlineData } from '../lib/api'
import type { InlineFilters, InlineSpec, RawDataPoint } from '../lib/inlineTypes'

export interface UseInlineDataReturn {
  spec: InlineSpec | null
  rawData: RawDataPoint[]
  loading: boolean
  refetching: boolean
  error: string | null
  applied: boolean
  appliedRef: React.MutableRefObject<boolean>
  applyFilters: (f: InlineFilters, useRealOverride?: boolean) => Promise<void>
  refetchData: () => Promise<void>
  clearData: () => void
}

export function useInlineData(
  // WHY: รับ ref แทน value โดยตรง
  // เพราะ isReal เปลี่ยนบ่อยและถูกใช้ใน async callback
  // ถ้ารับเป็น value จะต้องใส่ใน dependency → recreate applyFilters ทุกครั้ง
  // → useCallback ไม่มีประโยชน์ → render loop กลับมาอีก
  isRealRef: React.MutableRefObject<boolean>,
  filtersRef: React.MutableRefObject<InlineFilters>,
): UseInlineDataReturn {
  const [spec, setSpec] = useState<InlineSpec | null>(null)
  const [rawData, setRawData] = useState<RawDataPoint[]>([])
  const [loading, setLoading] = useState(false)
  const [refetching, setRefetching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [applied, setApplied] = useState(false)

  // WHY: appliedRef sync กับ applied state
  // ใช้ใน handleToggleReal และ handleSettingsBack ที่ต้องการอ่าน
  // ค่าปัจจุบันโดยไม่ trigger re-render และไม่ต้องอยู่ใน dependency array
  const appliedRef = useRef(false)

  // WHY: specCacheRef เก็บ spec ตาม specId
  // เมื่อ user toggle useReal → data เปลี่ยน แต่ spec ไม่เปลี่ยน
  // cache ช่วยลด round-trip ไป backend โดยไม่ต้องเพิ่ม state
  // ใช้ ref ได้เพราะ cache reset ตาม remount ก็ถูก
  // (rehydrate ใหม่จะ fetch spec ใหม่อยู่แล้ว)
  const specCacheRef = useRef<{ id: number; data: InlineSpec } | null>(null)

  // WHY: abortRef เก็บ AbortController ตัวปัจจุบัน
  // ทุก applyFilters call จะ abort ตัวก่อนหน้าก่อน → ไม่มี race condition
  // ถ้าใช้ state แทน → setAbortCtrl trigger re-render ระหว่าง fetch
  const abortRef = useRef<AbortController | null>(null)

  const applyFilters = useCallback(async (
    f: InlineFilters,
    useRealOverride?: boolean,
  ) => {
    const { specId, startDate, endDate } = f
    if (!specId || !startDate || !endDate) {
      setError('Please fill in all required filters (Type → Machine + Date range)')
      return
    }

    // WHY: abort request เก่าก่อนเริ่มใหม่เสมอ
    // ป้องกัน race condition กรณี user กด Apply ถี่ๆ
    // request ที่ช้ากว่าอาจ resolve ทีหลังและ overwrite ผลที่ถูกต้อง
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl

    const effectiveIsReal = useRealOverride ?? isRealRef.current

    // WHY: ตรวจ cache ก่อน fetch spec
    // spec ไม่เปลี่ยนตาม useReal หรือ date range
    // → ถ้า specId เดิม ใช้ cache ได้เลย ลด latency และ flicker ของ spec card
    const cachedSpec = specCacheRef.current?.id === specId
      ? specCacheRef.current.data
      : null

    setLoading(true)
    setError(null)
    setApplied(false)
    appliedRef.current = false
    setRawData([])

    // WHY: clear spec เฉพาะตอนที่ไม่มี cache
    // ถ้ามี cache → spec card ยังแสดงค่าเดิมระหว่าง fetch data
    // ทำให้ UX ดูเนียนขึ้น ไม่มี flicker ของ spec ทุกครั้งที่ toggle useReal
    if (!cachedSpec) setSpec(null)

    try {
      let specData: InlineSpec

      if (cachedSpec) {
        // spec ไม่ขึ้นกับ useReal → ใช้ cache, fetch แค่ data
        specData = cachedSpec
        const dataResult = await fetchInlineData(
          { specId, startDate, endDate, shift: f.shift || undefined, useReal: effectiveIsReal },
          ctrl.signal,
        )
        setSpec(specData)
        setRawData(dataResult.data)
      } else {
        // WHY: Promise.all fetch spec + data พร้อมกัน
        // แทนที่จะ await ทีละตัว → ลด total latency ลงครึ่งนึง
        // ทำได้เพราะทั้งสองไม่มี dependency ต่อกัน
        const [freshSpec, dataResult] = await Promise.all([
          fetchSpec(specId, ctrl.signal),
          fetchInlineData(
            { specId, startDate, endDate, shift: f.shift || undefined, useReal: effectiveIsReal },
            ctrl.signal,
          ),
        ])
        specData = freshSpec
        specCacheRef.current = { id: specId, data: specData }
        setSpec(specData)
        setRawData(dataResult.data)
      }

      setApplied(true)
      appliedRef.current = true
    } catch (e) {
      // WHY: AbortError ไม่ใช่ error จริง — เป็นผลจากเราเอง abort
      // ไม่ควรแสดง error message หรือ set state ใดๆ
      // เพราะ request ใหม่กำลังรันอยู่แล้ว
      if ((e as Error).name === 'AbortError') return
      setError(e instanceof Error ? e.message : 'Failed to load data')
    } finally {
      setLoading(false)
    }
  }, [isRealRef]) // WHY: dependency แค่ isRealRef (stable ref object)
  // filtersRef ก็ stable แต่ไม่ได้อยู่ใน signature ตรงๆ จึงไม่ต้องใส่

  // WHY: refetchData อ่านจาก filtersRef และ isRealRef โดยตรง
  // ไม่ผ่าน closure → dependency array ว่าง → stable reference ตลอด
  // ใช้หลัง edit/delete/insert ที่ต้องการ silent refresh โดยไม่ reset spec หรือ applied
  const refetchData = useCallback(async () => {
    const f = filtersRef.current
    if (!f.specId || !f.startDate || !f.endDate) return

    try {
      setRefetching(true)
      const dataResult = await fetchInlineData({
        specId: f.specId,
        startDate: f.startDate,
        endDate: f.endDate,
        shift: f.shift || undefined,
        useReal: isRealRef.current,
      })
      setRawData(dataResult.data)
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      console.error('refetchData failed:', e)
    } finally {
      setRefetching(false)
    }
  }, [filtersRef, isRealRef])

  const clearData = useCallback(() => {
    // WHY: abort request ที่กำลังรันก่อน clear state
    // ป้องกัน race: request เก่า resolve หลัง clear → state กลับมามีค่าอีกครั้ง
    abortRef.current?.abort()
    setSpec(null)
    setRawData([])
    setApplied(false)
    appliedRef.current = false
    setError(null)
    specCacheRef.current = null
    // WHY: ไม่ reset specCacheRef เฉพาะ specId
    // reset null ทั้งหมดเพราะ clear = user เริ่มใหม่ตั้งแต่ต้น
    // filter ยังไม่ถูก set → specId อาจเปลี่ยนไปแล้ว → cache เก่าใช้ไม่ได้
  }, [])

  return {
    spec,
    rawData,
    loading,
    refetching,
    error,
    applied,
    appliedRef,
    applyFilters,
    refetchData,
    clearData,
  }
}