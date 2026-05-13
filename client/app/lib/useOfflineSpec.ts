'use client'

// app/lib/useOfflineSpec.ts
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import type { OfflineProcess, OfflineSpec } from './offlineTypes'
import {
  fetchOfflineSpecs,
  type OfflineTypeOption,
  type OfflineModelOption,
} from './api'
import { readParam } from './offlineUtils'

export function useOfflineSpec(process: OfflineProcess) {
  const [specs, setSpecs] = useState<OfflineSpec[]>([])
  const [machines, setMachines] = useState<any[]>([]) // ← เพิ่ม
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)

  const [types, setTypes] = useState<OfflineTypeOption[]>([])
  const [allModels, setAllModels] = useState<OfflineModelOption[]>([])

  const [selectedTypeId, setSelectedTypeId] = useState<number | null>(() => {
    const p = readParam('typeId')
    return p ? Number(p) : null
  })
  // WHY: selectedModel เก็บ modelCoreId (string) เพื่อ filter specs
  // แต่เราต้องการ fullModelId แยกต่างหากสำหรับส่งไป API insert/update
  const [selectedModel, setSelectedModel] = useState<string>(() => readParam('model', 'ALL'))

  // WHY: fullModelId เก็บ FullModelID ของ model ที่เลือก
  // ใช้สำหรับส่งไป backend ตอน insert/update เหมือนกับ InlinePage
  // derive จาก selectedModel + allModels โดยไม่ต้อง setState แยก
 // useOfflineSpec.ts — แก้เฉพาะ fullModelId useMemo

  const fullModelId = useMemo((): number | null => {
    if (!selectedModel || selectedModel === 'ALL') return null
    const val = Number(selectedModel)
    if (!isNaN(val)) {
      const found = allModels.find(m => m.FullModelID === val)
      if (found) return found.FullModelID
    }
    const foundByName = allModels.find(m => m.fullModelName === selectedModel)
    return foundByName?.FullModelID ?? null
  }, [selectedModel, allModels])

  useEffect(() => {
    const ctrl = new AbortController()
    setLoading(true)
    setError(null)
    // WHY: เคลียร์ข้อมูลเก่าทันทีเมื่อ process เปลี่ยน
    // ป้องกัน findSpec ค้นหา spec จาก process เดิม (เช่น Adh → Oil)
    setSpecs([])
    setTypes([])
    setAllModels([])
    setMachines([])

    fetchOfflineSpecs(process, ctrl.signal)
      .then(result => {
        setTypes(result.types)
        setAllModels(result.models)
        setMachines(result.machines ?? []) // ← ป้องกัน undefined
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

  const mountedRef = useRef(false)
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true
      return
    }
    setSelectedModel('ALL')
  }, [selectedTypeId])

  const refetchSpec = useCallback(() => {
    setRefreshToken(t => t + 1)
  }, [])

  const findSpec = useCallback(
    (machine?: string): OfflineSpec | null => {
      if (!specs.length || !machine) return null
      const spec = specs.find(s => s.Machine === machine) ?? null
      if (!spec) return null

      // WHY: บางครั้ง ProcessID ใน Specs (recordsets[4]) อาจจะไม่มี 
      // แต่ใน Machines (recordsets[2]) มีแน่นอน ให้ดึงมาทับถ้าจำเป็น
      const machineInfo = machines.find(m => m.Machine === machine)
      if (machineInfo && machineInfo.ProcessID) {
        return { ...spec, ProcessID: machineInfo.ProcessID }
      }
      return spec
    },
    [specs, machines],
  )

  const typeOptions = useMemo(
    () => [
      ...types.map(t => ({ value: String(t.id), label: t.type })),
    ],
    [types],
  )

  const modelOptions = useMemo(() => {
    const filtered = selectedTypeId
      ? allModels.filter(m => m.modelTypeId === selectedTypeId)
      : allModels
    const unique = [...new Map(filtered.map(m => [m.FullModelID ?? m.fullModelName, m])).values()]
    return unique.map(m => ({
      value: m.FullModelID ? String(m.FullModelID) : m.fullModelName,
      label: m.fullModelName,
    }))
  }, [allModels, selectedTypeId])

  const filteredSpecs = useMemo(() => {
    const hasModelOptions = allModels.length > 0
    let selectedCoreId: number | null = null;
    if (selectedModel && selectedModel !== 'ALL') {
      const val = Number(selectedModel)
      let selectedModelObj;
      if (!isNaN(val)) {
        selectedModelObj = allModels.find(m => m.FullModelID === val)
      } else {
        selectedModelObj = allModels.find(m => m.fullModelName === selectedModel)
      }
      if (selectedModelObj) {
        selectedCoreId = selectedModelObj.modelCoreId;
      }
    }

    const coreIdByName = new Map<string, number>()
    for (const m of allModels) {
      if (!coreIdByName.has(m.fullModelName)) {
        coreIdByName.set(m.fullModelName, m.modelCoreId)
      }
    }

    function getCoreIdForSpec(modelCoreName: string): number | null {
      if (!modelCoreName) return null
      if (coreIdByName.has(modelCoreName)) return coreIdByName.get(modelCoreName)!
      const sortedEntries = [...coreIdByName.entries()]
        .sort((a, b) => b[0].length - a[0].length)
      for (const [name, id] of sortedEntries) {
        if (name.startsWith(modelCoreName)) return id
      }
      if (!modelCoreName.includes('_')) {
        for (const [name, id] of sortedEntries) {
          if (modelCoreName.startsWith(name)) return id
        }
      }
      return null
    }

    return specs.filter(s => {
      const isUniversalSpec = s.ModelCoreName === 'ALL' || !s.ModelCoreName
      if (isUniversalSpec) return true
      if (!hasModelOptions) return true

      const typeOk = !selectedTypeId
        || (() => {
            const coreId = getCoreIdForSpec(s.ModelCoreName)
            return coreId != null && allModels.some(
              m => m.modelCoreId === coreId && m.modelTypeId === selectedTypeId
            )
          })()

      const modelOk = !selectedCoreId
        || getCoreIdForSpec(s.ModelCoreName) === selectedCoreId

      return typeOk && modelOk
    })
  }, [specs, selectedTypeId, selectedModel, allModels])

  const machineOptions = useMemo(
    () => filteredSpecs.map(s => ({ value: s.Machine, label: s.Machine })),
    [filteredSpecs],
  )

  return {
    specs,
    filteredSpecs,
    types,
    allModels,
    loading,
    error,
    typeOptions,
    modelOptions,
    machineOptions,
    selectedTypeId,
    setSelectedTypeId,
    selectedModel,
    setSelectedModel,
    fullModelId,        // ← expose ออกมา
    findSpec,
    refetchSpec,
  }
}