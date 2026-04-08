// app/lib/useOfflineSpec.ts
'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import config from '@/config'
import type { OfflineProcess, OfflineSpec } from './offlineTypes'

// ─── WHY: ลบ getToken() ออก ────────────────────────────────────────────────
// เหตุผลเดียวกันกับไฟล์ useOfflineData: 
// httpOnly Cookie ไม่สามารถอ่านผ่าน JS ได้
// การพยายามอ่านแล้วส่งเป็น Bearer Token จะทำให้ Authentication ล้มเหลวเสมอ
// ──────────────────────────────────────────────────────────────────────────

export function useOfflineSpec(process: OfflineProcess) {
  const [specs, setSpecs] = useState<OfflineSpec[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // WHY: ใช้เทคนิค "Refresh Token" (counter) แทนการใช้ boolean
  // เหตุผล: ถ้าใช้ boolean (true/false) การกด refresh ติดกัน (false->true->false) 
  // อาจไม่กระตุ้น useEffect ให้ทำงานถ้าค่ามันกลับไปเหมือนเดิม
  // แต่การใช้เลข counter (0->1->2) รับประกันว่า dependency เปลี่ยนแน่นอน
  const [refreshToken, setRefreshToken] = useState(0)

  useEffect(() => {
    // WHY: สร้าง AbortController ในทุกครั้งที่เริ่ม Effect
    // เพื่อใช้สำหรับ "ยกเลิกคำขอ" เมื่อจำเป็น (เช่น Component หลุดจากหน้าจอ)
    const ctrl = new AbortController()

    setLoading(true)
    setError(null)

    // WHY: ใช้ fetch พร้อม credentials: 'include'
    // เพื่อให้ Browser จัดการเรื่อง Cookie แทนเรา
    fetch(`${config.apiServer}/api/offline/specs?process=${process}`, {
      headers: {
        'Content-Type': 'application/json',
        // WHY: ลบ Authorization header ออก
        // ใช้ Cookie Auth ผ่าน credentials: 'include' แทน เพื่อความสอดคล้องกับ Backend
      },
      credentials: 'include', // <--- จุดสำคัญที่ขาดไป
      signal: ctrl.signal,    // WHY: ผูกสัญญาณยกเลิกเข้ากับคำขอนี้
    })
      .then(async (r) => {
        // WHY: เช็ค Content-Type ก่อน .json() ป้องกันการพังจาก HTML error page
        const contentType = r.headers.get('Content-Type') ?? ''
        if (!r.ok || !contentType.includes('application/json')) {
          throw new Error(`Unexpected response format (HTTP ${r.status})`)
        }
        return r.json()
      })
      .then(data => {
        if (!data.success) throw new Error(data.message ?? 'Failed')
        // console.log('[DEBUG] specs machines:', data.data.map((s: OfflineSpec) => s.Machine))    
        setSpecs(data.data)
      })
      .catch(e => {
        // WHY: เช็ค AbortError ก่อน set error
        // ถ้า User เปลี่ยน tab หรือ component unmount ระหว่างโหลด 
        // เราไม่ต้องการให้แสดงข้อความ "Error" สีแดงใส่ผู้ใช้ เพราะมันไม่ใช่ความผิดของผู้ใช้
        if (e.name !== 'AbortError') {
          setError(e.message)
        }
      })
      .finally(() => setLoading(false))

    // WHY: Cleanup function
    // เมื่อ Component หลุดจากหน้าจอ หรือ process เปลี่ยน, useEffect ตัวเก่าจะทำงานส่วนนี้
    // การเรียก ctrl.abort() จะสั่งยกเลิก Request ที่กำลังค้างอยู่ทันที
    // ช่วยประหยัดทรัพยากรเครื่องลูกข่ายและเซิร์ฟเวอร์ และป้องกัน Race condition
    return () => ctrl.abort()
  }, [process, refreshToken]) // Re-run effect เมื่อ process เปลี่ยน หรือมีการ trigger refresh

  // WHY: useCallback + dependency ว่าง — ทำให้ฟังก์ชัน refetchSpec เป็น "Stable Reference"
  // เหตุผล: ถ้าส่งฟังก์ชันนี้ลงไปใน props ของ Child Component โดยไม่หุ้มด้วย useCallback
  // Child Component จะถูกบังคับให้ Render ใหม่ทุกครั้งที่ Parent Render (เพราะฟังก์ชันเกิดใหม่)
  // การทำแบบนี้ช่วยให้ทำ Memoization ที่ฝั่งลูกได้ง่ายขึ้น
  const refetchSpec = useCallback(() => {
    setRefreshToken(t => t + 1) // เพิ่มค่าเพื่อกระตุ้น useEffect
  }, [])

  // WHY: useMemo สำหรับฟังก์ชัน findSpec
  // เหตุผล: ป้องกันการสร้างฟังก์ชัน instance ใหม่ทุกครั้งที่ Render
  // และมั่นใจได้ว่าถ้า `specs` ไม่เปลี่ยน ผลลัพธ์ของการค้นหาจะยังคงเดิม (Referential Equality)
  const findSpec = useMemo(() => (machine?: string): OfflineSpec | null => {
    if (!specs.length) return null
    if (!machine) return null
    return specs.find(s => s.Machine === machine) ?? null  // ← แก้ไข: คืน null ถ้าหาไม่เจอ แทนการส่งค่ามั่วๆ
  }, [specs])

  return { specs, loading, error, findSpec, refetchSpec }
}