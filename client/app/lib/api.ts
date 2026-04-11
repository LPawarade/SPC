// ============================================================
// api.ts — API Client สำหรับ SPC System (Refactored)
// ============================================================

import config from '@/config'
import { TypeOption, ModelOption, ProcessOption, ParameterOption, MachineOption, InlineSpec, RawDataPoint } from './inlineTypes'
import { OfflineDataRow, OfflineProcess } from './offlineTypes'

const BASE_URL = config.apiServer

// ─── WHY: สร้าง ENDPOINTS Object เพื่อรวมศูนย์เส้นทาง API ─────────────────
// เหตุผล: 
// 1. ถ้า Backend เปลี่ยน Prefix (เช่น /api/inline → /api/v1/inline) แก้จุดเดียวจบ
// 2. ทำให้ค้นหาว่า "ฟังก์ชันนี้เรียก API ไหน" ได้ง่ายด้วย IDE (Go to Definition)
// 3. ลดโอกาสพิมพ์ผิด (Typos) เพราะใช้ Auto-complete ได้
// 4. เป็นเอกสารในตัว (Self-documenting) ว่าระบบมี Endpoint อะไรบ้าง
// ─────────────────────────────────────────────────────────────────────────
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
      shifts: (specId: number, startDate: string, endDate: string) =>
        `/api/inline/filters/shifts?${new URLSearchParams({ specId: String(specId), startDate, endDate })}`,
    },
    spec: (specId: number) => `/api/inline/spec?${new URLSearchParams({ specId: String(specId) })}`,
    data: (params: Record<string, string | undefined>) => {
      const qs = new URLSearchParams()
      Object.entries(params).forEach(([key, value]) => {
        // WHY: เช็ค undefined ก่อน append — ป้องกันการส่งค่า "undefined" เป็น String ไปให้ Backend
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
  },
} as const

// ─── WHY: apiFetch ยังคงเป็น Core Function เดิม แต่ปรับปรุงเล็กน้อย ───────
async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    credentials: 'include', // WHY: ส่ง Cookie (รวม httpOnly) ข้าม Origin อัตโนมัติ
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
    signal,
  })

  // WHY: เช็ค Content-Type ก่อน res.json() — ป้องกันการพังจาก HTML Error Page
  const contentType = res.headers.get('Content-Type') ?? ''
  if (!contentType.includes('application/json')) {
    throw new Error(`Unexpected response format (HTTP ${res.status}): expected JSON but got ${contentType || 'unknown'}`)
  }

  const data = await res.json()
  if (!res.ok || !data.success) {
    // WHY: ใช้ data.message ถ้ามี — ทำให้ Error Message มีความหมายต่อ User
    throw new Error(data.message ?? `Request failed: ${res.status}`)
  }
  return data
}

// ============================================================
// FILTER DROPDOWNS — Export Functions สำหรับ Hooks ใช้
// ============================================================

export async function fetchTypes(signal?: AbortSignal): Promise<TypeOption[]> {
  const res = await apiFetch<{ data: TypeOption[] }>(ENDPOINTS.inline.filters.types, {}, signal)
  return res.data
}

export async function fetchModels(typeId?: number, signal?: AbortSignal): Promise<ModelOption[]> {
  const res = await apiFetch<{ data: ModelOption[] }>(ENDPOINTS.inline.filters.models(typeId), {}, signal)
  return res.data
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
  signal?: AbortSignal,
): Promise<string[]> {
  const res = await apiFetch<{ data: string[] }>(
    ENDPOINTS.inline.filters.shifts(specId, startDate, endDate),
    {},
    signal
  )
  return res.data
}

// ============================================================
// SPEC
// ============================================================

export async function fetchSpec(specId: number, signal?: AbortSignal): Promise<InlineSpec> {
  const res = await apiFetch<{ data: InlineSpec }>(ENDPOINTS.inline.spec(specId), {}, signal)
  return res.data
}

// ============================================================
// DATA
// ============================================================

export interface FetchDataParams {
  specId: number
  startDate: string
  endDate: string
  shift?: string
  useReal?: boolean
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
  // WHY: ใช้ buildQueryString Helper — สม่ำเสมอ, ทดสอบง่าย, อ่านง่าย
  const path = ENDPOINTS.inline.data({
    specId: String(params.specId),
    startDate: params.startDate,
    endDate: params.endDate,
    shift: params.shift,
    useReal: params.useReal !== undefined ? String(params.useReal) : undefined,
  })

  const res = await apiFetch<FetchDataResult>(path, {}, signal)
  return res
}

// ============================================================
// CRUD (Admin Only)
// ============================================================

export interface UpsertPayload {
  x1: number; x2: number; x3: number; x4: number; x5: number
}

export async function updateInlineRow(id: number, values: UpsertPayload): Promise<RawDataPoint> {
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
// OFFLINE API — เพิ่มฟังก์ชันสำหรับ useOfflineData / useOfflineSpec ใช้
// ============================================================

export interface FetchOfflineDataParams {
  process: string
  specId: number
  monthlyOrDaily?: 'Daily' | 'Monthly'
  startDate?: string
  endDate?: string
  month?: number
  year?: number
  shift?: string
  head?: string
  useReal?: boolean
  model?: string
}

export async function fetchOfflineData(
  params: FetchOfflineDataParams,
  signal?: AbortSignal,
): Promise<OfflineDataRow[]> {  // ← แก้ Return Type เป็น OfflineDataRow[]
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

  // WHY: ระบุ Generic Type ให้ตรงกับ Return Type ที่ต้องการ
  // apiFetch จะคืน { data: OfflineDataRow[] } แล้วเราคืนแค่ .data
  const res = await apiFetch<{ data: OfflineDataRow[] }>(
    ENDPOINTS.offline.data(queryParams),
    { credentials: 'include' },
    signal
  )
  return res.data  // ← Type ตรงกันแล้ว: OfflineDataRow[]
}

export async function fetchOfflineSpecs(
  process: string,
  signal?: AbortSignal,
): Promise<any[]> { // TODO: Replace `any` with proper OfflineSpec type when available
  const res = await apiFetch<{ data: any[] }>(
    ENDPOINTS.offline.specs(process),
    { credentials: 'include' },
    signal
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

// INSERT เผื่อไว้ในอนาคต (เหมือน insertInlineRow)
export interface OfflineInsertPayload extends OfflineUpsertPayload {
  specId: number
  dateTime: string
  shift?: string
  lotMO?: string
}

export async function insertOfflineRow(payload: OfflineInsertPayload): Promise<OfflineDataRow> {
  const res = await apiFetch<{ data: OfflineDataRow }>(ENDPOINTS.offline.dataRoot, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return res.data
}