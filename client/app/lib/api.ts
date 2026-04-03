// ============================================================
// api.ts — API Client สำหรับ SPC System
// ============================================================
import type {
  TypeOption, ModelOption, ProcessOption, ParameterOption, MachineOption,
  InlineSpec, RawDataPoint,
} from './spcTypes'
import config from '@/config'

const BASE_URL = config.apiServer

// ─── WHY ลบ getToken() และ authHeaders() ออก ─────────────────────────────────
// ของเดิม: อ่าน spc_token จาก document.cookie แล้วยัดเป็น Authorization header
// ปัญหา: spc_token ถูก set ด้วย httpOnly: true จาก Backend
// httpOnly หมายความว่า JavaScript ฝั่ง Browser ไม่มีทางอ่าน cookie นั้นได้เลย
// ผลลัพธ์: getToken() คืน '' เสมอ → Header ที่ส่งไปคือ "Authorization: Bearer "
// (ไม่มี token) → Backend เตะกลับ 401 ทุก request
//
// วิธีแก้ที่ถูกต้อง: ให้ Browser ส่ง Cookie ไปอัตโนมัติผ่าน credentials: 'include'
// Browser จะแนบ httpOnly cookie ไปด้วย เพราะนั่นคือกลไกที่ถูกออกแบบมาสำหรับ httpOnly
// (httpOnly ป้องกัน JS อ่าน ไม่ได้ป้องกัน Browser ส่งไปกับ request)
//
// ข้อแม้ที่ต้องทำฝั่ง Backend คู่กัน:
//   1. ต้อง set CORS header: Access-Control-Allow-Credentials: true
//   2. Access-Control-Allow-Origin ต้องระบุ origin ชัดเจน ห้ามใช้ * (wildcard)
//      เพราะ Browser จะปฏิเสธ credentials กับ origin: * ทันที
// ─────────────────────────────────────────────────────────────────────────────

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
    // WHY credentials: 'include':
    // บังคับให้ Browser แนบ Cookie (รวมถึง httpOnly cookie) ไปกับทุก request
    // ถึงแม้ API Server จะอยู่คนละ Port หรือคนละ Subdomain (cross-origin)
    // Browser จะไม่ส่ง Cookie ข้าม origin โดย default ถ้าไม่ระบุ 'include'
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
    signal,
  })

  // WHY: ต้องเช็ค Content-Type ก่อน res.json()
  // ถ้า server คืน HTML error page (เช่น ตอน 502 Bad Gateway, 503, หรือ reverse proxy error)
  // res.json() จะ throw "SyntaxError: Unexpected token < in JSON" ซึ่งทำให้ debug ยากมาก
  // เพราะ error message ไม่บอกว่า HTTP status คืออะไรหรือ server ตอบว่าอะไร
  // การเช็ค Content-Type ก่อนทำให้ error message มีความหมายและ actionable กว่า
  const contentType = res.headers.get('Content-Type') ?? ''
  if (!contentType.includes('application/json')) {
    throw new Error(`Unexpected response format (HTTP ${res.status}): expected JSON but got ${contentType || 'unknown'}`)
  }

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