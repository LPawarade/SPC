// ============================================================
// api.ts — API Client สำหรับ SPC System
// ============================================================
import type {
  TypeOption, ModelOption, ProcessOption, ParameterOption, MachineOption,
  InlineSpec, RawDataPoint,
} from './spcTypes'

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

// ทำไมต้องเช็ค typeof document === 'undefined'?
// เหตุผล: ใน Framework อย่าง Next.js โค้ดนี้อาจถูกรันฝั่ง Server (SSR) ซึ่งไม่มี object `document` (มีเฉพาะใน Browser)
// ถ้าไม่เช็คก่อน ระบบจะแครชทันทีที่พยายามอ่าน document.cookie
function getToken(): string {
  if (typeof document === 'undefined') return ''
  
  // ใช้ Regex จับค่า Cookie ปลอดภัยและแม่นยำกว่าการ split string
  // ป้องกันกรณีที่ cookie อื่นบังเอิญมีชื่อลงท้ายด้วย spc_token=
  const match = document.cookie.match(/(?:^|; )spc_token=([^;]*)/)
  return match ? decodeURIComponent(match[1]) : ''
}

function authHeaders(): Record<string, string> {
  return {
    'Content-Type':  'application/json',
    'Authorization': `Bearer ${getToken()}`,
  }
}

// ทำไมถึงต้องรับ signal?: AbortSignal?
// เหตุผล: เวลา User กดเปลี่ยนเงื่อนไข (เช่น เปลี่ยน Dropdown รัวๆ) Request เก่าที่ยังโหลดไม่เสร็จควรถูกยกเลิก (Cancel)
// เพื่อไม่ให้มันเอาข้อมูลเก่ามาแสดงทับข้อมูลใหม่ signal นี้จะทำงานคู่กับ AbortController ในฝั่ง React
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
  // ทำไมต้องใช้ URLSearchParams?
  // เหตุผล: ปลอดภัยกว่าการต่อ String ตรงๆ จัดการเรื่องอักขระพิเศษ (Encode) ให้อัตโนมัติ 
  // และทำให้โค้ดเป็นระเบียบ อ่านง่ายขึ้นมากๆ
  const qs = typeId ? `?${new URLSearchParams({ typeId: String(typeId) })}` : ''
  const res = await apiFetch<{ data: ModelOption[] }>(`/api/inline/filters/models${qs}`, {}, signal)
  return res.data
}

export async function fetchProcesses(modelId: number, signal?: AbortSignal): Promise<ProcessOption[]> {
  const qs = new URLSearchParams({ modelId: String(modelId) })
  const res = await apiFetch<{ data: ProcessOption[] }>(`/api/inline/filters/processes?${qs}`, {}, signal)
  return res.data
}

export async function fetchParameters(
  modelId: number,
  process: string,
  signal?: AbortSignal,
): Promise<ParameterOption[]> {
  const qs = new URLSearchParams({ modelId: String(modelId), process })
  const res = await apiFetch<{ data: ParameterOption[] }>(`/api/inline/filters/parameters?${qs}`, {}, signal)
  return res.data
}

export async function fetchMachines(
  modelId:   number,
  process:   string,
  parameter: string,
  signal?:   AbortSignal,
): Promise<MachineOption[]> {
  const qs = new URLSearchParams({ modelId: String(modelId), process, parameter })
  const res = await apiFetch<{ data: MachineOption[] }>(`/api/inline/filters/machines?${qs}`, {}, signal)
  return res.data
}

export async function fetchShifts(
  specId:    number,
  startDate: string,
  endDate:   string,
  signal?:   AbortSignal,
): Promise<string[]> {
  const qs = new URLSearchParams({ specId: String(specId), startDate, endDate })
  const res = await apiFetch<{ data: string[] }>(`/api/inline/filters/shifts?${qs}`, {}, signal)
  return res.data
}

// ============================================================
// SPEC
// ============================================================

export async function fetchSpec(specId: number, signal?: AbortSignal): Promise<InlineSpec> {
  const qs = new URLSearchParams({ specId: String(specId) })
  const res = await apiFetch<{ data: InlineSpec }>(`/api/inline/spec?${qs}`, {}, signal)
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
  })
  
  // append ค่าที่มีโอกาสเป็น undefined อย่างปลอดภัย
  if (params.shift) qs.append('shift', params.shift)
  if (params.useReal !== undefined) qs.append('useReal', String(params.useReal))

  const res = await apiFetch<FetchDataResult>(`/api/inline/data?${qs.toString()}`, {}, signal)
  return res
}

// ============================================================
// CRUD (Admin Only)
// ============================================================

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