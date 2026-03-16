// ============================================================
// api.ts — API Client สำหรับ SPC System
// ============================================================
import type {
  TypeOption, ModelOption, ProcessOption, ParameterOption, MachineOption,
  InlineSpec, RawDataPoint,
} from './spcTypes'

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

function getToken(): string {
  if (typeof document === 'undefined') return ''
  return decodeURIComponent(
    document.cookie
      .split('; ')
      .find(c => c.startsWith('spc_token='))
      ?.split('=')[1] ?? ''
  )
}

function authHeaders(): Record<string, string> {
  return {
    'Content-Type':  'application/json',
    'Authorization': `Bearer ${getToken()}`,
  }
}

async function apiFetch<T>(
  path:    string,
  options: RequestInit = {},
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: { ...authHeaders(), ...(options.headers ?? {}) },
    signal,
  })
  const data = await res.json()
  if (!res.ok || !data.success) {
    throw new Error(data.message ?? `Request failed: ${res.status}`)
  }
  return data
}

// ============================================================
// FILTER DROPDOWNS
// ============================================================

export async function fetchTypes(signal?: AbortSignal): Promise<TypeOption[]> {
  const res = await apiFetch<{ data: TypeOption[] }>('/api/inline/filters/types', {}, signal)
  return res.data
}

export async function fetchModels(typeId?: number, signal?: AbortSignal): Promise<ModelOption[]> {
  const qs = typeId ? `?typeId=${typeId}` : ''
  const res = await apiFetch<{ data: ModelOption[] }>(`/api/inline/filters/models${qs}`, {}, signal)
  return res.data
}

export async function fetchProcesses(modelId: number, signal?: AbortSignal): Promise<ProcessOption[]> {
  const res = await apiFetch<{ data: ProcessOption[] }>(
    `/api/inline/filters/processes?modelId=${modelId}`, {}, signal,
  )
  return res.data
}

export async function fetchParameters(
  modelId: number,
  process: string,
  signal?: AbortSignal,
): Promise<ParameterOption[]> {
  const res = await apiFetch<{ data: ParameterOption[] }>(
    `/api/inline/filters/parameters?modelId=${modelId}&process=${encodeURIComponent(process)}`,
    {}, signal,
  )
  return res.data
}

export async function fetchMachines(
  modelId:   number,
  process:   string,
  parameter: string,
  signal?:   AbortSignal,
): Promise<MachineOption[]> {
  const res = await apiFetch<{ data: MachineOption[] }>(
    `/api/inline/filters/machines?modelId=${modelId}&process=${encodeURIComponent(process)}&parameter=${encodeURIComponent(parameter)}`,
    {}, signal,
  )
  return res.data
}

export async function fetchShifts(
  specId:    number,
  startDate: string,
  endDate:   string,
  signal?:   AbortSignal,
): Promise<string[]> {
  const res = await apiFetch<{ data: string[] }>(
    `/api/inline/filters/shifts?specId=${specId}&startDate=${startDate}&endDate=${endDate}`,
    {}, signal,
  )
  return res.data
}

// ============================================================
// SPEC
// ============================================================

export async function fetchSpec(specId: number, signal?: AbortSignal): Promise<InlineSpec> {
  const res = await apiFetch<{ data: InlineSpec }>(
    `/api/inline/spec?specId=${specId}`, {}, signal,
  )
  return res.data
}

// ============================================================
// DATA
// ============================================================

export interface FetchDataParams {
  specId:    number
  startDate: string
  endDate:   string
  shift?:    string
  useReal?:  boolean
}

export interface FetchDataResult {
  data:   RawDataPoint[]
  isReal: boolean
  count:  number
}

export async function fetchInlineData(
  params:  FetchDataParams,
  signal?: AbortSignal,
): Promise<FetchDataResult> {
  const qs = new URLSearchParams({
    specId:    String(params.specId),
    startDate: params.startDate,
    endDate:   params.endDate,
    ...(params.shift   ? { shift:   params.shift           } : {}),
    ...(params.useReal ? { useReal: String(params.useReal) } : {}),
  })
  const res = await apiFetch<FetchDataResult>(`/api/inline/data?${qs}`, {}, signal)
  return res
}

// ── CRUD (admin only) ─────────────────────────────────────────────────────

export interface UpsertPayload {
  x1: number; x2: number; x3: number; x4: number; x5: number
}

export async function updateInlineRow(id: number, values: UpsertPayload): Promise<RawDataPoint> {
  const res = await apiFetch<{ data: RawDataPoint }>(`/api/inline/data/${id}`, {
    method: 'PUT',
    body:   JSON.stringify(values),
  })
  return res.data
}

export async function deleteInlineRow(id: number): Promise<void> {
  await apiFetch<unknown>(`/api/inline/data/${id}`, { method: 'DELETE' })
}

export interface InsertPayload extends UpsertPayload {
  specId:   number
  dateTime: string
  lotMO:    string
  shift:    string
}

export async function insertInlineRow(payload: InsertPayload): Promise<RawDataPoint> {
  const res = await apiFetch<{ data: RawDataPoint }>('/api/inline/data', {
    method: 'POST',
    body:   JSON.stringify(payload),
  })
  return res.data
}