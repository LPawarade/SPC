// oven/types.ts — Types & Constants for Oven page
import type { TempStatus } from "@/app/lib/offlineTypes";

export interface InsertDraft {
  date: string;
  time: string;
  temp: string;
  lotMO: string;
}

export const EMPTY_DRAFT: InsertDraft = { date: "", time: "", temp: "", lotMO: "" };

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

export type OvenDotPayload = {
  status: TempStatus;
  rawDate: string;
  rawTime: string;
  temp: number;
  label: string;
  id: number;
  lotMO?: string | null;  
};

export type DailyDotPayload = {
  judge: string;
  shift: string;
  time: string;
  date: string;
  temp: number;
  label: string;
  id: number;
  status: TempStatus;
  lotMO?: string | null;  
};

export type TabMode = "trend" | "daily";
