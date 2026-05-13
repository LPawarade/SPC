// refrigerator/types.ts — Types & Constants for Refrigerator page
import type { TempStatus } from "@/app/lib/offlineTypes";

export interface TrendChartPoint {
  label: string;
  temp: number;
  status: TempStatus;
  rawDate: string;
  rawTime: string;
  id: number;
  lotMO: string | null;  // ← add this
}

export interface InsertDraft {
  date: string;
  time: string;
  temp: string;
}

export const EMPTY_DRAFT: InsertDraft = { date: "", time: "", temp: "" };

export const STATUS_COLOR: Record<TempStatus, string> = {
  ok: "#059669",
  warn: "#d97706",
  ooc: "#dc2626",
};

export const SHIFT_COLOR: Record<string, string> = {
  A: "#2563eb",
  B: "#ea580c",
  C: "#7c3aed",
};

export type DailyDotPayload = {
  judge: string;
  shift: string;
  time: string;
  date: string;
  temp: number;
  label: string;
  id: number;
  status: "ok" | "warn" | "ooc";
  lotMO: string | null;  // ← add this
};

export type TabMode = "trend" | "daily";

const SHIFT_SCHEDULE = [
  { label: "A", startH: 7, startM: 0, endH: 15, endM: 9 },
  { label: "B", startH: 15, startM: 10, endH: 22, endM: 59 },
  { label: "C", startH: 23, startM: 0, endH: 6, endM: 59 },
];

export function deriveShift(timeStr: string): string {
  const [hStr, mStr] = timeStr.split(":");
  const h = parseInt(hStr ?? "0", 10);
  const m = parseInt(mStr ?? "0", 10);
  if (isNaN(h) || isNaN(m)) return "—";
  const t = h * 60 + m;
  for (const s of SHIFT_SCHEDULE) {
    const start = s.startH * 60 + s.startM;
    const end = s.endH * 60 + s.endM;
    if (start <= end) {
      if (t >= start && t <= end) return s.label;
    } else {
      if (t >= start || t <= end) return s.label;
    }
  }
  return "—";
}
