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

  // ── modelOptions ───────────────────────────────────────────────────────
  // WHY: filter models ตาม selectedTypeId ก่อน
  // ถ้าไม่ได้เลือก type → แสดง models ทั้งหมด (unique โดย fullModelName)
  // dedup ด้วย Map เพื่อป้องกัน model ซ้ำในกรณีที่มีหลาย machine ต่อ model
  const modelOptions = useMemo(() => {
    const filtered = selectedTypeId
      ? allModels.filter(m => m.modelTypeId === selectedTypeId)
      : allModels
    const unique = [...new Map(filtered.map(m => [m.fullModelName, m])).values()]
    return [
      // { value: 'ALL', label: 'All Models' },
      ...unique.map(m => ({ value: m.fullModelName, label: m.fullModelName })),
    ]
  }, [allModels, selectedTypeId])

  // ── filteredSpecs ──────────────────────────────────────────────────────
  // WHY: กรอง specs ตาม selectedTypeId และ selectedModel
  // ใช้สำหรับ machineOptions ใน page — แสดงเฉพาะ machines ที่ตรงกับ filter
  //
  // Type matching: เปรียบเทียบ spec.Type กับ label ของ type ที่เลือก
  //   เพราะ spec.Type เป็น string (เช่น "ALL", "POM") ไม่ใช่ ID
  //   และ recordsets[4] (specs list) ไม่มี TypeID column
  //
  // Model matching: เปรียบเทียบ spec.ModelCoreName กับ selectedModel
  const filteredSpecs = useMemo(() => {
    return specs.filter(s => {
      // ถ้า ModelCoreName === 'ALL' หมายถึง spec นี้ใช้ได้กับทุก model/type
      // ให้ผ่านเสมอ ไม่ต้อง filter ตาม type
      const isUniversalSpec = s.ModelCoreName === 'ALL' || !s.ModelCoreName
  
      const typeOk = !selectedTypeId 
        || isUniversalSpec  // ← spec ที่เป็น ALL ให้แสดงเสมอ
        || allModels.some(
            m => m.modelTypeId === selectedTypeId 
              && m.fullModelName === s.ModelCoreName
          )
  
      const modelOk = !selectedModel 
        || selectedModel === 'ALL' 
        || isUniversalSpec  // ← spec ที่เป็น ALL ให้แสดงเสมอ
        || s.ModelCoreName === selectedModel
  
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