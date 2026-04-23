// weight/types.ts — Types for Weight/I-MR chart module
import type { WeightShift, WeightSpec } from "@/app/lib/offlineTypes";

export type SPCStatus = "ok" | "warn" | "ooc";
export type ParameterKey = "adhesive" | "oil";

export interface IChartPoint {
  label: string;
  value: number;
  mr: number;
  status: SPCStatus;
  mrStatus: SPCStatus;
  rawDate: string;
  rawTime: string;
  shift: WeightShift;
  lot: string;
  smpl: string;
  id: number;
  head?: string | null;
  x1?: number | null;
  x2?: number | null;
  x3?: number | null;
  x4?: number | null;
  x5?: number | null;
}

export interface InsertDraft {
  date: string;
  time: string;
  shift: WeightShift | "";
  value: string;
  lot: string;
  head: string;
  x1: string;
  x2: string;
  x3: string;
  x4: string;
  x5: string;
}

export const EMPTY_DRAFT: InsertDraft = {
  date: "", time: "", shift: "", value: "",
  lot: "", head: "A", x1: "", x2: "", x3: "", x4: "", x5: ""
};

export const SHIFT_COLOR: Record<WeightShift, string> = {
  A: "#2563eb",
    B: "#ea580c",
    C: "#7c3aed",
};

export const STATUS_COLOR: Record<SPCStatus, string> = {
  ok: "#059669", warn: "#d97706", ooc: "#dc2626"
};

export function getIStatus(val: number, s: WeightSpec): SPCStatus {
  // ✅ >= และ <= เพื่อรวม boundary
  if (val >= s.drawingMax || val <= s.drawingMin) return "ooc";
  if (s.ucl != null && s.lcl != null) {
    if (val >= s.ucl || val <= s.lcl) return "warn";
  }
  return "ok";
}

export function getMRStatus(mr: number, s: WeightSpec): SPCStatus {
  if (s.mrUcl == null) return "ok";
  const mrRounded = Math.round(mr * 10000) / 10000;
  const uclRounded = Math.round(s.mrUcl * 10000) / 10000;
  if (mrRounded >= uclRounded) return "ooc";
  return "ok";
}