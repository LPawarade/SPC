// hooks/useInlineFilters.ts
// WHY: แยก cascade dropdown logic ออกมาเพราะ
// มี async call 5 ชั้น (type→model→process→param→machine)
// แต่ละชั้นมี state และ reset ของตัวเอง
// ถ้าอยู่ใน page จะยาวกว่า 150 บรรทัดแค่ส่วน filter อย่างเดียว

import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import {
  fetchModels, fetchProcesses, fetchParameters, fetchMachines, fetchShifts,
} from '../lib/api'
import type {
  TypeOption, ModelOption, ProcessOption, ParameterOption, MachineOption, InlineFilters,
} from '../lib/inlineTypes'

export interface UseInlineFiltersReturn {
  filters: InlineFilters
  isReal: boolean
  filtersRef: React.MutableRefObject<InlineFilters>
  isRealRef: React.MutableRefObject<boolean>
  types: TypeOption[]
  models: ModelOption[]
  processes: ProcessOption[]
  parameters: ParameterOption[]
  machines: MachineOption[]
  shifts: string[]
  typeOptions: { value: string; label: string }[]
  modelOptions: { value: string; label: string }[]
  processOptions: { value: string; label: string }[]
  paramOptions: { value: string; label: string }[]
  machineOptions: { value: string; label: string }[]
  shiftOptions: { value: string; label: string }[]
  setTypes: React.Dispatch<React.SetStateAction<TypeOption[]>>
  setModels: React.Dispatch<React.SetStateAction<ModelOption[]>>
  setProcesses: React.Dispatch<React.SetStateAction<ProcessOption[]>>
  setParameters: React.Dispatch<React.SetStateAction<ParameterOption[]>>
  setMachines: React.Dispatch<React.SetStateAction<MachineOption[]>>
  setShifts: React.Dispatch<React.SetStateAction<string[]>>
  setFilters: React.Dispatch<React.SetStateAction<InlineFilters>>
  setIsReal: React.Dispatch<React.SetStateAction<boolean>>
  handleTypeChange: (val: string) => Promise<void>
  handleModelChange: (val: string) => Promise<void>
  handleProcessChange: (processName: string) => Promise<void>
  handleParameterChange: (parameter: string) => Promise<void>
  handleMachineChange: (machine: string) => void
  // interface — เพิ่ม signature ใหม่
loadShifts: (specId: number, startDate: string, endDate: string, fullModelId?: number) => Promise<void>
  clearFilters: () => void
}

interface UseInlineFiltersProps {
  initialFilters: InlineFilters
  initialIsReal: boolean
}

export function useInlineFilters({
  initialFilters,
  initialIsReal,
}: UseInlineFiltersProps): UseInlineFiltersReturn {
  const [filters, setFilters] = useState<InlineFilters>(initialFilters)
  const [isReal, setIsReal] = useState(initialIsReal)

  const [types, setTypes] = useState<TypeOption[]>([])
  const [models, setModels] = useState<ModelOption[]>([])
  const [processes, setProcesses] = useState<ProcessOption[]>([])
  const [parameters, setParameters] = useState<ParameterOption[]>([])
  const [machines, setMachines] = useState<MachineOption[]>([])
  const [shifts, setShifts] = useState<string[]>([])

  // WHY: filtersRef และ isRealRef ให้ callback อื่นอ่านค่าล่าสุดได้
  // โดยไม่ต้องอยู่ใน dependency array
  // แก้ปัญหา: useCallback ที่ใช้ filters/isReal ใน closure จะ stale
  // ถ้า dependency array ไม่ครบ → ESLint warn
  // ถ้า dependency array ครบ → recreate ทุก render → render loop
  const filtersRef = useRef<InlineFilters>(filters)
  useEffect(() => { filtersRef.current = filters }, [filters])

  const isRealRef = useRef<boolean>(isReal)
  useEffect(() => { isRealRef.current = isReal }, [isReal])

  // ── Dropdown option lists ─────────────────────────────────────────────────
  // WHY: useMemo แปลง raw data → option format เฉพาะตอน dependency เปลี่ยน
  // ป้องกัน object ใหม่ทุก render → FilterSelect ไม่ re-render โดยไม่จำเป็น
  const typeOptions = useMemo(
    () => types.map(t => ({ value: String(t.TypeID), label: t.Type })),
    [types],
  )
  // modelOptions — กลับไปใช้ FullModelID เป็น value
const modelOptions = useMemo(
  () => models.map(m => ({ value: String(m.FullModelID), label: m.FullModelName })),
  [models],
)
  const processOptions = useMemo(
    () => processes.map(p => ({ value: p.ProcessName, label: p.ProcessName })),
    [processes],
  )
  const paramOptions = useMemo(
    () => parameters.map(p => ({ value: p.Parameter, label: p.Parameter })),
    [parameters],
  )
  const machineOptions = useMemo(
    () => machines.map(m => ({ value: m.Machine, label: m.Machine })),
    [machines],
  )
  const shiftOptions = useMemo(
    () => [
      { value: '', label: 'All Shifts' },
      ...shifts.map(s => ({ value: s, label: s })),
    ],
    [shifts],
  )

  // ── Cascade handlers ──────────────────────────────────────────────────────

  const handleTypeChange = useCallback(async (val: string) => {
    const typeId = parseInt(val)
    const typeName = types.find(t => t.TypeID === typeId)?.Type ?? ''

    // WHY: reset ทุก dropdown ที่อยู่ต่ำกว่า type ก่อน fetch
    // ป้องกัน UI แสดง option เก่าของ model/process ก่อนหน้า
    // ขณะที่ยัง fetch model ใหม่ไม่เสร็จ
    setFilters({ typeId, typeName })
    setModels([])
    setProcesses([])
    setParameters([])
    setMachines([])
    setShifts([])

    if (!typeId) return
    const data = await fetchModels(typeId).catch(() => [] as ModelOption[])
    setModels(data)
  }, [types])

 // handleModelChange — val คือ FullModelID, แต่ส่ง ModelCoreID ไปใน modelId
const handleModelChange = useCallback(async (val: string) => {
  const fullModelId = parseInt(val)  // FullModelID จาก dropdown
  const found = models.find(m => m.FullModelID === fullModelId)
  const modelId = found?.ModelCoreID ?? 0  // ModelCoreID สำหรับ fetch processes
  const modelName = found?.FullModelName ?? ''

  setFilters(p => ({ typeId: p.typeId, typeName: p.typeName, modelId, modelName, fullModelId }))
  setProcesses([])
  setParameters([])
  setMachines([])
  setShifts([])

  if (!modelId) return
  const data = await fetchProcesses(modelId).catch(() => [] as ProcessOption[])
  setProcesses(data)
}, [models])

  const handleProcessChange = useCallback(async (processName: string) => {
    setFilters(p => ({
      ...p,
      processName,
      // WHY: reset parameter, machine, specId เมื่อ process เปลี่ยน
      // เพราะ parameter ขึ้นกับ process — ค่าเดิมอาจไม่มีอยู่ใน process ใหม่
      parameter: undefined,
      machine: undefined,
      specId: undefined,
    }))
    setParameters([])
    setMachines([])
    setShifts([])

    // WHY: อ่าน modelId จาก filtersRef แทน closure
    // ป้องกัน stale closure กรณี filters เพิ่ง set ก่อน async
    if (!processName || !filtersRef.current.modelId) return
    const data = await fetchParameters(filtersRef.current.modelId, processName)
      .catch(() => [] as ParameterOption[])
    setParameters(data)
  }, [filtersRef])

  const handleParameterChange = useCallback(async (parameter: string) => {
    setFilters(p => ({
      ...p,
      parameter,
      machine: undefined,
      specId: undefined,
    }))
    setMachines([])
    setShifts([])

    if (!parameter || !filtersRef.current.modelId || !filtersRef.current.processName) return
    const data = await fetchMachines(
      filtersRef.current.modelId,
      filtersRef.current.processName,
      parameter,
    ).catch(() => [] as MachineOption[])
    setMachines(data)
  }, [filtersRef])
  const handleMachineChange = useCallback((machine: string) => {
    const m = machines.find(x => x.Machine === machine)
    setFilters(p => ({
      ...p,
      machine,
      // WHY: set specId พร้อม machine เพราะ specId ผูกกับ machine โดยตรง
      // ถ้าแยก setState จะมีหนึ่ง render ที่ machine set แล้ว แต่ specId ยังเป็น undefined
      // ทำให้ Apply button disabled กะพริบก่อน enable
      specId: m?.SpecInlineID,
      processId: m?.ProcessID,
    }))
  }, [machines])

  const loadShifts = useCallback(async (
    specId: number,
    startDate: string,
    endDate: string,
    fullModelId?: number,  // ← เพิ่ม
  ) => {
    if (!specId || !startDate || !endDate) return
    const data = await fetchShifts(specId, startDate, endDate, fullModelId)
      .catch(() => [] as string[])
    setShifts(data)
  }, [])

  const clearFilters = useCallback(() => {
    setFilters({})
    setModels([])
    setProcesses([])
    setParameters([])
    setMachines([])
    setShifts([])
    setIsReal(false)
    // WHY: ไม่ reset types เพราะ types โหลดครั้งเดียวตอน mount
    // และไม่ขึ้นกับ filter ที่เลือก — reset จะทำให้ต้อง fetch ซ้ำโดยไม่จำเป็น
  }, [])

  return {
    filters,
    isReal,
    filtersRef,
    isRealRef,
    types,
    models,
    processes,
    parameters,
    machines,
    shifts,
    typeOptions,
    modelOptions,
    processOptions,
    paramOptions,
    machineOptions,
    shiftOptions,
    setTypes,
    setModels,
    setProcesses,
    setParameters,
    setMachines,
    setShifts,
    setFilters,
    setIsReal,
    handleTypeChange,
    handleModelChange,
    handleProcessChange,
    handleParameterChange,
    handleMachineChange,
    loadShifts,
    clearFilters,
  }
}