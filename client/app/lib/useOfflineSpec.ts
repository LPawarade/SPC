'use client'

// app/lib/useOfflineSpec.ts
// WHY: เพิ่ม types / models / filter state
// เพื่อให้ offline pages มี Type และ Model filter แบบเดียวกับ inline page
// SP sp_Spec_SPC_Offline คืน recordsets[0]=Types, [1]=Models อยู่แล้ว
// เพียงแต่ useOfflineSpec เดิมไม่ได้ expose ออกมา

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import type { OfflineProcess, OfflineSpec } from './offlineTypes'
import {
  fetchOfflineSpecs,
  type OfflineTypeOption,
  type OfflineModelOption,
} from './api'
import { readParam } from './offlineUtils'

export function useOfflineSpec(process: OfflineProcess) {
  // ── Spec data ──────────────────────────────────────────────────────────
  const [specs, setSpecs] = useState<OfflineSpec[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)

  // ── Type / Model data ──────────────────────────────────────────────────
  // WHY: เก็บ types และ models แยกจาก specs เพราะใช้สำหรับ dropdown
  // ไม่ได้ใช้สำหรับ findSpec หรือ filteredSpecs โดยตรง
  const [types, setTypes] = useState<OfflineTypeOption[]>([])
  const [allModels, setAllModels] = useState<OfflineModelOption[]>([])

  // ── Selected filter state ──────────────────────────────────────────────
  // WHY: เก็บ filter state ใน hook แทนใน page
  // เพราะ filteredSpecs และ machineOptions ต้องการทั้ง selectedTypeId และ selectedModel
  // ถ้าเก็บใน page แล้วส่งลง hook → circular dependency
  const [selectedTypeId, setSelectedTypeId] = useState<number | null>(() => {
    const p = readParam('typeId')
    return p ? Number(p) : null
  })
  const [selectedModel, setSelectedModel] = useState<string>(() => readParam('model', 'ALL'))

  // ── Fetch ──────────────────────────────────────────────────────────────
  useEffect(() => {
    const ctrl = new AbortController()

    setLoading(true)
    setError(null)

    fetchOfflineSpecs(process, ctrl.signal)
      .then(result => {
        setTypes(result.types)
        setAllModels(result.models)
        setSpecs(result.specs)
      })
      .catch(e => {
        if (e.name !== 'AbortError') {
          console.error('fetchOfflineSpecs error:', e)
          setError(e.message)
        }
      })
      .finally(() => setLoading(false))

    return () => ctrl.abort()
  }, [process, refreshToken])

  // ── Reset model เมื่อ type เปลี่ยน ────────────────────────────────────
  // WHY: ถ้า type เปลี่ยน model options ก็เปลี่ยน
  // → reset selectedModel เป็น 'ALL' เพื่อไม่ให้ค่าเก่าค้างอยู่
  const mountedRef = useRef(false)
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true
      return
    }
    setSelectedModel('ALL')
  }, [selectedTypeId])

  // ── refetchSpec ────────────────────────────────────────────────────────
  const refetchSpec = useCallback(() => {
    setRefreshToken(t => t + 1)
  }, [])

  // ── findSpec ───────────────────────────────────────────────────────────
  // WHY: ค้นหาจาก specs ทั้งหมด (ไม่กรอง) เพราะ findSpec ใช้สำหรับดึง spec
  // ของ machine ที่เลือกแล้ว ไม่ใช่สำหรับ filter dropdown
  const findSpec = useCallback(
    (machine?: string): OfflineSpec | null => {
      if (!specs.length || !machine) return null
      return specs.find(s => s.Machine === machine) ?? null
    },
    [specs],
  )

  // ── typeOptions ────────────────────────────────────────────────────────
  // WHY: แปลง types → SelectOption[] สำหรับ FilterSelect component
  // รวม "All Types" ไว้ด้วยเพื่อให้ user ไม่ filter ตาม type ก็ได้
  const typeOptions = useMemo(
    () => [
      // { value: '', label: 'All Types' },
      ...types.map(t => ({ value: String(t.id), label: t.type })),
    ],
    [types],
  )

  // ── modelOptions ───────────────────────────────────────────────────────────
const modelOptions = useMemo(() => {
  const filtered = selectedTypeId
    ? allModels.filter(m => m.modelTypeId === selectedTypeId)
    : allModels
  // WHY: deduplicate ด้วย modelCoreId แทน fullModelName
  // X3439L และ X3439R มี modelCoreId เดียวกัน → แสดงแค่ 1 row
  const unique = [...new Map(filtered.map(m => [m.modelCoreId, m])).values()]
  return unique.map(m => ({
    value: String(m.modelCoreId),  // ← ส่ง coreId เป็น value ไม่ใช่ชื่อ
    label: m.fullModelName,
  }))
}, [allModels, selectedTypeId])

// ── filteredSpecs ──────────────────────────────────────────────────────────
const filteredSpecs = useMemo(() => {
  const selectedCoreId = selectedModel && selectedModel !== 'ALL'
    ? Number(selectedModel)
    : null

  const coreIdByName = new Map<string, number>()
  for (const m of allModels) {
    if (!coreIdByName.has(m.fullModelName)) {
      coreIdByName.set(m.fullModelName, m.modelCoreId)
    }
  }

  // ↓ เพิ่มตรงนี้ หลังสร้าง coreIdByName เสร็จ
  console.log('[coreIdByName]', [...coreIdByName.entries()])
  console.log('[specs ModelCoreNames]', specs.map(s => s.ModelCoreName))
  console.log('[selectedModel]', selectedModel, '→ selectedCoreId:', selectedCoreId)

  function getCoreIdForSpec(modelCoreName: string): number | null {
    if (!modelCoreName) return null
  
    // 1. exact match
    if (coreIdByName.has(modelCoreName)) return coreIdByName.get(modelCoreName)!
  
    // WHY: เรียง entries จากชื่อยาวสุดก่อน
    // ป้องกัน "X3296" match ก่อน "X3296_X3466L" เมื่อ spec = "X3296_X3466"
    const sortedEntries = [...coreIdByName.entries()]
      .sort((a, b) => b[0].length - a[0].length)
  
    // 2. หา model ที่ fullModelName เริ่มด้วย modelCoreName (strip L/R suffix)
    //    เช่น spec="X3439" → model="X3439L" ✅
    //    เช่น spec="X3296_X3466" → model="X3296_X3466L" ✅ (ยาวกว่า X3296 จึงเจอก่อน)
    for (const [name, id] of sortedEntries) {
      if (name.startsWith(modelCoreName)) return id
    }
  
    // 3. หา model ที่ modelCoreName เริ่มด้วย fullModelName
    //    เช่น model="X3296" แต่ spec="X3296_X3466" → ไม่ควร match
    //    ข้ามกรณีนี้เพราะ spec ที่มี underscore ไม่ใช่ L/R variant ของ model อื่น
    if (!modelCoreName.includes('_')) {
      for (const [name, id] of sortedEntries) {
        if (modelCoreName.startsWith(name)) return id
      }
    }
  
    return null
  }

  return specs.filter(s => {
    const isUniversalSpec = s.ModelCoreName === 'ALL' || !s.ModelCoreName

    const typeOk = !selectedTypeId
      || isUniversalSpec
      || (() => {
          const coreId = getCoreIdForSpec(s.ModelCoreName)
          return coreId != null && allModels.some(
            m => m.modelCoreId === coreId && m.modelTypeId === selectedTypeId
          )
        })()

    const modelOk = !selectedCoreId
      || isUniversalSpec
      || getCoreIdForSpec(s.ModelCoreName) === selectedCoreId

    return typeOk && modelOk
  })
}, [specs, selectedTypeId, selectedModel, allModels])

  // ── machineOptions ─────────────────────────────────────────────────────
  // WHY: expose machineOptions จาก hook โดยตรง
  // เพื่อให้ page ไม่ต้องคำนวณเอง และ always sync กับ filteredSpecs
  const machineOptions = useMemo(
    () => filteredSpecs.map(s => ({ value: s.Machine, label: s.Machine })),
    [filteredSpecs],
  )

  return {
    // ── raw data ───────────────────────────────────────────────────────
    specs,           // all specs (ใช้สำหรับ findSpec)
    filteredSpecs,   // specs หลังกรอง type + model (ใช้สำหรับ machineOptions)
    types,
    allModels,

    // ── loading / error ────────────────────────────────────────────────
    loading,
    error,

    // ── derived options ────────────────────────────────────────────────
    typeOptions,
    modelOptions,
    machineOptions,  // ← derived จาก filteredSpecs อัตโนมัติ

    // ── filter state ───────────────────────────────────────────────────
    selectedTypeId,
    setSelectedTypeId,
    selectedModel,
    setSelectedModel,

    // ── actions ────────────────────────────────────────────────────────
    findSpec,
    refetchSpec,
  }
}