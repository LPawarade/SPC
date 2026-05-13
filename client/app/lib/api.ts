// ============================================================
// api.ts — API Client สำหรับ SPC System (Refactored)
// ============================================================

import config from '@/config'
import { TypeOption, ModelOption, ProcessOption, ParameterOption, MachineOption, InlineSpec, RawDataPoint } from './inlineTypes'
import { OfflineDataRow, OfflineProcess } from './offlineTypes'

const BASE_URL = config.apiServer

// ─── WHY: สร้าง ENDPOINTS Object เพื่อรวมศูนย์เส้นทาง API ─────────────────
export const ENDPOINTS = {
  inline: {
    filters: {
      types: '/api/inline/filters/types',
      models: (typeId?: number) => `/api/inline/filters/models${typeId ? `?${new URLSearchParams({ typeId: String(typeId) })}` : ''}`,
      processes: (modelId: number) => `/api/inline/filters/processes?${new URLSearchParams({ modelId: String(modelId) })}`,
      parameters: (modelId: number, process: string) =>
        `/api/inline/filters/parameters?${new URLSearchParams({ modelId: String(modelId), process })}`,
      machines: (modelId: number, process: string, parameter: string) =>
        `/api/inline/filters/machines?${new URLSearchParams({ modelId: String(modelId), process, parameter })}`,
      // ENDPOINTS
      shifts: (specId: number, startDate: string, endDate: string, fullModelId?: number) =>
        `/api/inline/filters/shifts?${new URLSearchParams({
          specId: String(specId),
          startDate,
          endDate,
          ...(fullModelId ? { fullModelId: String(fullModelId) } : {}),
        })}`,
    },
    spec: (specId: number) => `/api/inline/spec?${new URLSearchParams({ specId: String(specId) })}`,
    data: (params: Record<string, string | undefined>) => {
      const qs = new URLSearchParams()
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== '') qs.append(key, String(value))
      })
      return `/api/inline/data?${qs.toString()}`
    },
    dataById: (id: number) => `/api/inline/data/${id}`,
    dataRoot: '/api/inline/data',
  },
  offline: {
    data: (params: Record<string, string>) => `/api/offline/data?${new URLSearchParams(params).toString()}`,
    dataById: (id: number) => `/api/offline/data/${id}`,
    dataRoot: '/api/offline/data',
    specs: (process: string) => `/api/offline/specs?process=${encodeURIComponent(process)}`,
    // WHY: เพิ่ม filtersTypes / filtersModels สำหรับ offline
    // route เหล่านี้มีอยู่ใน server/offline.js แล้ว (GET /filters/types, /filters/models)
    // แต่ยังไม่มีใน ENDPOINTS → frontend ไม่สามารถใช้งานได้
    filtersTypes: (process: string) =>
      `/api/offline/filters/types?process=${encodeURIComponent(process)}`,
    filtersModels: (process: string) =>
      `/api/offline/filters/models?process=${encodeURIComponent(process)}`,
  },
} as const

// ─── WHY: apiFetch เป็น Core Function ─────────────────────────────────────
async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
    signal,
    cache: 'no-store', // WHY: ป้องกัน Next.js/Browser cached ข้อมูลเดิมหลังจากทำการ insert
  })

  const contentType = res.headers.get('Content-Type') ?? ''
  if (!contentType.includes('application/json')) {
    throw new Error(`Unexpected response format (HTTP ${res.status}): expected JSON but got ${contentType || 'unknown'}`)
  }

  const data = await res.json()
  if (!res.ok || !data.success) {
    const errMsg = data.sqlError || data.details || data.message || `Request failed: ${res.status}`
    throw new Error(errMsg)
  }
  return data
}

// ============================================================
// FILTER DROPDOWNS — Inline
// ============================================================

export async function fetchTypes(signal?: AbortSignal): Promise<TypeOption[]> {
  const res = await apiFetch<{ data: TypeOption[] }>(ENDPOINTS.inline.filters.types, {}, signal)
  return res.data
}

export async function fetchModels(
  typeId?: number,
  signal?: AbortSignal,
): Promise<ModelOption[]> {
  const res = await apiFetch<{
    data: Array<{
      FullModelID: number
      ModelCoreID: number  // ← เพิ่ม
      FullModelName: string
    }>
  }>(ENDPOINTS.inline.filters.models(typeId), {}, signal)

  return res.data.map(r => ({
    FullModelID: r.FullModelID,
    ModelCoreID: r.ModelCoreID,  // ← เพิ่ม
    FullModelName: r.FullModelName,
  }))
}
export async function fetchProcesses(modelId: number, signal?: AbortSignal): Promise<ProcessOption[]> {
  const res = await apiFetch<{ data: ProcessOption[] }>(ENDPOINTS.inline.filters.processes(modelId), {}, signal)
  return res.data
}

export async function fetchParameters(
  modelId: number,
  process: string,
  signal?: AbortSignal,
): Promise<ParameterOption[]> {
  const res = await apiFetch<{ data: ParameterOption[] }>(
    ENDPOINTS.inline.filters.parameters(modelId, process),
    {},
    signal
  )
  return res.data
}

export async function fetchMachines(
  modelId: number,
  process: string,
  parameter: string,
  signal?: AbortSignal,
): Promise<MachineOption[]> {
  const res = await apiFetch<{ data: MachineOption[] }>(
    ENDPOINTS.inline.filters.machines(modelId, process, parameter),
    {},
    signal
  )
  return res.data
}

export async function fetchShifts(
  specId: number,
  startDate: string,
  endDate: string,
  fullModelId?: number,
  signal?: AbortSignal,
): Promise<string[]> {
  const res = await apiFetch<{ data: string[] }>(
    ENDPOINTS.inline.filters.shifts(specId, startDate, endDate, fullModelId),
    {},
    signal,
  )
  return res.data
}

// ============================================================
// SPEC — Inline
// ============================================================

export async function fetchSpec(specId: number, signal?: AbortSignal): Promise<InlineSpec> {
  const res = await apiFetch<{ data: InlineSpec }>(ENDPOINTS.inline.spec(specId), {}, signal)
  return res.data
}

// ============================================================
// DATA — Inline
// ============================================================

export interface FetchDataParams {
  specId: number
  startDate: string
  endDate: string
  shift?: string
  useReal?: boolean
  fullModelId?: number
}

export interface FetchDataResult {
  data: RawDataPoint[]
  isReal: boolean
  count: number
}

export async function fetchInlineData(
  params: FetchDataParams,
  signal?: AbortSignal,
): Promise<FetchDataResult> {
  const path = ENDPOINTS.inline.data({
    specId: String(params.specId),
    startDate: params.startDate,
    endDate: params.endDate,
    shift: params.shift,
    useReal: params.useReal !== undefined ? String(params.useReal) : undefined,
    fullModelId: params.fullModelId ? String(params.fullModelId) : undefined,  // ← เพิ่ม
  })
  const res = await apiFetch<FetchDataResult>(path, {}, signal)
  return res
}

// ============================================================
// CRUD (Admin Only) — Inline
// ============================================================

export interface UpsertPayload {
  x1: number | null; x2: number | null; x3: number | null
  x4: number | null; x5: number | null
  lotMO?: string
  dateTime?: string // ← เพิ่ม
}

export interface UpdatePayload extends UpsertPayload {
  processId: number
  dateTime: string
  shift: string // ← เพิ่ม
}

export async function updateInlineRow(id: number, values: UpdatePayload): Promise<RawDataPoint> {
  const res = await apiFetch<{ data: RawDataPoint }>(ENDPOINTS.inline.dataById(id), {
    method: 'PUT',
    body: JSON.stringify(values),
  })
  return res.data
}

export async function deleteInlineRow(id: number): Promise<void> {
  await apiFetch<unknown>(ENDPOINTS.inline.dataById(id), { method: 'DELETE' })
}

export interface InsertPayload extends UpsertPayload {
  specId: number
  processId: number  // ← เพิ่ม
  fullModelId: number  // ← เพิ่ม
  dateTime: string
  lotMO: string
  shift: string
}

export async function insertInlineRow(payload: InsertPayload): Promise<RawDataPoint> {
  const res = await apiFetch<{ data: RawDataPoint }>(ENDPOINTS.inline.dataRoot, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return res.data
}

// ============================================================
// OFFLINE — Types / Models (สำหรับ filter dropdowns)
// ============================================================

export interface OfflineTypeOption {
  id: number
  type: string
}

export interface OfflineModelOption {
  FullModelID: number | null   // ← เพิ่ม
  modelTypeId: number
  modelCoreId: number
  fullModelName: string
}
// WHY: แยก fetchOfflineTypes / fetchOfflineModels ออกเป็นฟังก์ชันอิสระ
// เพื่อให้ useOfflineSpec เรียกพร้อมกัน (Promise.all) ได้
// และเพื่อให้ caller สามารถ cancel ด้วย AbortSignal แยกกัน
export async function fetchOfflineTypes(
  process: string,
  signal?: AbortSignal,
): Promise<OfflineTypeOption[]> {
  const res = await apiFetch<{ data: Array<{ TypeID: number; Type: string }> }>(
    ENDPOINTS.offline.filtersTypes(process),
    { credentials: 'include' },
    signal,
  )
  return res.data.map(r => ({ id: r.TypeID, type: r.Type }))
}

export async function fetchOfflineModels(
  process: string,
  signal?: AbortSignal,
): Promise<OfflineModelOption[]> {
  const res = await apiFetch<{
    data: Array<{
      FullModelID: number | null  // ← เพิ่ม
      ModelTypeID: number
      ModelCoreID: number
      FullModelName: string
    }>
  }>(
    ENDPOINTS.offline.filtersModels(process),
    { credentials: 'include' },
    signal,
  )
  return res.data.map(r => ({
    FullModelID: r.FullModelID ?? null,  // ← เพิ่ม
    modelTypeId: r.ModelTypeID,
    modelCoreId: r.ModelCoreID,
    fullModelName: r.FullModelName,
  }))
}
// ============================================================
// OFFLINE — Specs + Types + Models (bundled)
// ============================================================

export interface OfflineSpecsResult {
  types: OfflineTypeOption[]
  models: OfflineModelOption[]
  specs: any[]
  machines: any[]
}

// WHY: fetchOfflineSpecs ดึง 3 datasets พร้อมกัน (Promise.all)
// แทนที่จะดึงแค่ specs อย่างเดิม
// เพราะ SP sp_Spec_SPC_Offline คืน Types และ Models มาด้วยเสมอ
// การดึงแยก 3 ครั้งไม่ได้ทำให้ backend ทำงานหนักขึ้น เพราะ server cache SP result ไว้แล้ว
export async function fetchOfflineSpecs(
  process: string,
  signal?: AbortSignal,
): Promise<OfflineSpecsResult> {
  const [specsRes, types, models, machinesRes] = await Promise.all([
    apiFetch<{ data: any[] }>(
      ENDPOINTS.offline.specs(process),
      { credentials: 'include' },
      signal,
    ),
    fetchOfflineTypes(process, signal),
    fetchOfflineModels(process, signal),
    apiFetch<{ data: any[] }>(
      '/api/offline/filters/machines?process=' + encodeURIComponent(process),
      { credentials: 'include' },
      signal
    )
  ])

  return {
    types,
    models,
    specs: specsRes.data,
    machines: machinesRes.data,
  }
}

// ============================================================
// OFFLINE — Data
// ============================================================

export interface FetchOfflineDataParams {
  process: string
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

export async function fetchOfflineData(
  params: FetchOfflineDataParams,
  signal?: AbortSignal,
): Promise<OfflineDataRow[]> {
  const queryParams: Record<string, string> = {
    process: params.process,
    specId: String(params.specId),
  }
  if (params.monthlyOrDaily) queryParams.monthlyOrDaily = params.monthlyOrDaily
  if (params.startDate) queryParams.startDate = params.startDate
  if (params.endDate) queryParams.endDate = params.endDate
  if (params.month != null) queryParams.month = String(params.month)
  if (params.year != null) queryParams.year = String(params.year)
  if (params.shift) queryParams.shift = params.shift
  if (params.head) queryParams.head = params.head
  if (params.useReal !== undefined) queryParams.useReal = String(params.useReal)
  if (params.model) queryParams.model = params.model
  if (params.fullModelId != null) queryParams.fullModelId = String(params.fullModelId)

  const res = await apiFetch<{ data: OfflineDataRow[] }>(
    ENDPOINTS.offline.data(queryParams),
    { credentials: 'include' },
    signal,
  )
  return res.data
}

// ============================================================
// OFFLINE CRUD (Admin Only)
// ============================================================

export interface OfflineUpsertPayload {
  process: OfflineProcess
  head?: string
  x1?: number; x2?: number; x3?: number; x4?: number; x5?: number
  avg?: number
  value?: number
  lotMO?: string | null
  dateTime?: string
  shift?: string
  processId?: number
}

export async function updateOfflineRow(id: number, values: OfflineUpsertPayload): Promise<OfflineDataRow> {
  const res = await apiFetch<{ data: OfflineDataRow }>(ENDPOINTS.offline.dataById(id), {
    method: 'PUT',
    body: JSON.stringify(values),
  })
  return res.data
}

export async function deleteOfflineRow(id: number): Promise<void> {
  await apiFetch<unknown>(ENDPOINTS.offline.dataById(id), { method: 'DELETE' })
}



export interface OfflineInsertPayload extends OfflineUpsertPayload {
  specId: number
  dateTime: string
  shift?: string
  lotMO?: string
  fullModelId?: number
  processId?: number
}

export async function insertOfflineRow(payload: OfflineInsertPayload): Promise<OfflineDataRow> {
  const res = await apiFetch<{ data: OfflineDataRow }>(ENDPOINTS.offline.dataRoot, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return res.data
}