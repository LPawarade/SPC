"use client";

// OvenPage.tsx — SPC System / Offline / Oven
// WHY: เพิ่ม Daily tab เหมือน RefrigeratorPage
//   - Tab Trend (Monthly) → เหมือนเดิม
//   - Tab Daily → filter ด้วย Date + Machine + Shift

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { Database, RefreshCw, Settings, Plus } from "lucide-react";
import {
  LineChart,
  Line,
  YAxis,
  XAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
  Area,
} from "recharts";
import ThemeToggle from "@/app/components/ThemeToggle";
import { useTheme } from "@/app/context/ThemeContext";
import FilterSelect from "@/app/components/FilterSelect";
import DateInput from "@/app/components/DateInput";
import TimeInput from "@/app/components/TimeInput";
import {
  SkeletonSpecSection,
  SkeletonChartSection,
} from "@/app/components/SkeletonDashboard";
import {
  getTempStatus,
  type TempRecord,
  type TempSpec,
  type TempStatus,
  type TempJudgement,
  type DailyShift,
  type RefrigDailyRecord,
  getAvgTemp,
  OfflineProcess,
  getTempSpecCells,
  deriveShift,
} from "@/app/lib/offlineTypes";
import { useChartColors } from "@/app/lib/inlineHelpers";
import {
  fmtDate,
  fmtTime,
  formatMonthDisplay,
  getLast12Months,
  formatChartLabel,
  readParam,
  syncUrl,
} from "@/app/lib/offlineUtils";
import {
  excelFill,
  excelFont,
  writeReportHeader,
  writeMetaRows,
  writeColumnHeaders,
  getRowBgArgb,
  getStatusArgb,
  downloadWorkbook,
} from "@/app/lib/excelBuilder";
import { OfflineDot, DailyDot } from "@/app/components/OfflineDot";
import layoutStyles from "../styles/layout.module.css";
import topbarStyles from "../styles/topbar.module.css";
import filterStyles from "../styles/filter.module.css";
import specStyles from "@/app/components/styles/spec.module.css";
import chartStyles from "../styles/chart.module.css";
import tableStyles from "../styles/table.module.css";
import config from "@/config";
import TempEditModal from "@/app/components/TempEditModal";
import SettingOfflinePage from "@/app/components/SettingOfflinePage";
import { useOfflineSpec } from "@/app/lib/useOfflineSpec";
import { useOfflineData } from "@/app/lib/useOfflineData";
import { insertOfflineRow } from "@/app/lib/api";

// ── Types ─────────────────────────────────────────────────────────────────
interface InsertDraft {
  date: string;
  time: string;
  temp: string;
  lotMO: string;
}
const EMPTY_DRAFT: InsertDraft = { date: "", time: "", temp: "", lotMO: "" };
const STATUS_COLOR: Record<TempStatus, string> = {
  ok: "#059669",
  warn: "#d97706",
  ooc: "#dc2626",
};
type OvenDotPayload = {
  status: TempStatus;
  rawDate: string;
  rawTime: string;
  temp: number;
  label: string;
  id: number;
};
type DailyDotPayload = {
  judge: string;
  shift: string;
  time: string;
  temp: number;
  label: string;
  id: number;
};
type TabMode = "trend" | "daily";

// ── Excel Export ──────────────────────────────────────────────────────────
async function exportOvenExcel(
  records: TempRecord[],
  spec: TempSpec,
  month: string,
) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "SPC System";
  wb.created = new Date();
  const ws = wb.addWorksheet("Oven Trend", {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true },
    views: [{ state: "normal", showGridLines: false }],
  });
  ws.columns = [
    { width: 14 },
    { width: 10 },
    { width: 12 },
    { width: 12 },
    { width: 16 },
  ];
  writeReportHeader(ws, "OVEN TEMPERATURE TREND REPORT", "E");
  writeMetaRows(ws, [
    ["Process", spec.process],
    ["M/C No", spec.machineNo],
    ["Period", formatMonthDisplay(month)],
    ["USL", `${spec.max} ${spec.unit}`],
    ["UCL", `${spec.ucl} ${spec.unit}`],
    ["CL", `${spec.cl} ${spec.unit}`],
    ["LCL", `${spec.lcl} ${spec.unit}`],
    ["LSL", `${spec.min} ${spec.unit}`],
  ]);
  writeColumnHeaders(ws, [
    "Date",
    "Time",
    `Temp (${spec.unit})`,
    "Judgement",
    "Status",
  ]);
  records.forEach((rec, idx) => {
    const st = getTempStatus(rec.temp, spec);
    const rNum = idx + 12;
    const row = ws.getRow(rNum);
    row.height = 15;
    const bg = getRowBgArgb(st, idx);
    const cols = ["A", "B", "C", "D", "E"] as const;
    const vals = [
      rec.date,
      rec.time,
      rec.temp,
      rec.judgement,
      st.toUpperCase(),
    ];
    cols.forEach((col, i) => {
      const cell = ws.getCell(`${col}${rNum}`);
      cell.value = vals[i];
      cell.fill = excelFill(bg);
      cell.font = excelFont(i === 4 ? getStatusArgb(st) : "FF0F172A", i === 4);
      cell.alignment = {
        horizontal: i >= 2 ? "center" : "left",
        vertical: "middle",
      };
    });
  });
  await downloadWorkbook(wb, `Oven_Trend_${spec.machineNo}_${month}.xlsx`);
}

// ── Tooltips ──────────────────────────────────────────────────────────────
function OvenTooltip({
  active,
  payload,
  spec,
}: {
  active?: boolean;
  payload?: Array<{ payload: OvenDotPayload }>;
  spec?: TempSpec;
}) {
  if (!active || !payload?.length || !spec) return null;
  const d = payload[0].payload;
  const isOoc = d.status === "ooc";
  const isWarn = d.status === "warn";
  return (
    <div
      style={{
        background: "var(--surface-0)",
        border: `1px solid ${isOoc ? "#fca5a5" : "var(--border-default)"}`,
        borderRadius: 8,
        padding: "10px 14px",
        fontSize: 12,
        fontFamily: "var(--font-mono)",
        boxShadow: "0 8px 24px rgba(0,0,0,.14)",
        minWidth: 170,
      }}
    >
      {(isOoc || isWarn) && (
        <div
          style={{
            background: isOoc ? "#dc2626" : "#d97706",
            color: "#fff",
            fontSize: 9,
            fontWeight: 800,
            letterSpacing: ".12em",
            padding: "2px 7px",
            borderRadius: 4,
            display: "inline-block",
            marginBottom: 7,
          }}
        >
          {isOoc ? "OUT OF CONTROL" : "WARNING"}
        </div>
      )}
      <div
        style={{
          fontWeight: 700,
          fontSize: 11,
          color: "var(--text-700)",
          marginBottom: 6,
        }}
      >
        {d.rawDate} {d.rawTime}
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          borderTop: "1px solid var(--border-default)",
          paddingTop: 6,
        }}
      >
        <span
          style={{ fontSize: 11, color: "var(--text-500)", fontWeight: 600 }}
        >
          Temp
        </span>
        <span
          style={{
            fontSize: 20,
            fontWeight: 800,
            fontVariantNumeric: "tabular-nums",
            color: isOoc ? "#dc2626" : isWarn ? "#d97706" : "#059669",
          }}
        >
          {d.temp.toFixed(2)}
        </span>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 2,
          marginTop: 8,
          fontSize: 10,
        }}
      >
        {(
          [
            { label: "USL", val: spec.max, color: "#be123c" },
            { label: "UCL", val: spec.ucl, color: "#b45309" },
            { label: "CL", val: spec.cl, color: "#16a34a" },
            { label: "LCL", val: spec.lcl, color: "#b45309" },
            { label: "LSL", val: spec.min, color: "#be123c" },
          ] as const
        ).map((row) => (
          <div
            key={row.label}
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 16,
            }}
          >
            <span style={{ color: row.color, fontWeight: 700 }}>
              {row.label}
            </span>
            <span
              style={{
                color: "var(--text-400)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {row.val !== null ? row.val.toFixed(1) : "---"}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function DailyTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: DailyDotPayload }>;
}) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const isNG = d.judge === "NG";
  const shiftColor: Record<string, string> = {
    A: "#2563eb",
    B: "#7c3aed",
    C: "#0891b2",
  };
  return (
    <div
      style={{
        background: "var(--surface-0)",
        border: `1px solid ${isNG ? "#fca5a5" : "var(--border-default)"}`,
        borderRadius: 8,
        padding: "10px 14px",
        fontSize: 12,
        fontFamily: "var(--font-mono)",
        boxShadow: "0 8px 24px rgba(0,0,0,.14)",
        minWidth: 160,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          marginBottom: 4,
        }}
      >
        <span
          style={{ fontSize: 11, fontWeight: 700, color: "var(--text-700)" }}
        >
          {d.time}
        </span>
        <span
          style={{
            fontSize: 10,
            fontWeight: 800,
            color: shiftColor[d.shift] ?? "var(--text-400)",
            padding: "1px 6px",
            background: `${shiftColor[d.shift] ?? "#94a3b8"}18`,
            borderRadius: 3,
          }}
        >
          Shift {d.shift}
        </span>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          borderTop: "1px solid var(--border-subtle)",
          paddingTop: 6,
        }}
      >
        <span
          style={{ fontSize: 11, color: "var(--text-500)", fontWeight: 600 }}
        >
          Temp
        </span>
        <span
          style={{
            fontSize: 22,
            fontWeight: 800,
            color: isNG ? "#dc2626" : "#059669",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {d.temp.toFixed(2)}
        </span>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════
export default function OvenPage() {
  const router = useRouter();
  const { theme } = useTheme();
  const colors = useChartColors(theme);

  const [role, setRole] = useState("");
  const [user, setUser] = useState("");
  const [ready, setReady] = useState(false);
  const [isReal, setIsReal] = useState(false);
  const [realError, setRealError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Trend state
  const [editRecord, setEditRecord] = useState<TempRecord | null>(null);
  const [showInsert, setShowInsert] = useState(false);
  const [draft, setDraft] = useState<InsertDraft>(EMPTY_DRAFT);
  const [inserting, setInserting] = useState(false);
  const [insertError, setInsertError] = useState<string | null>(null);
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null);
  const [confirmDelDailyId, setConfirmDelDailyId] = useState<number | null>(
    null,
  );
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [showTTable, setShowTTable] = useState(false);
  const [tApplied, setTApplied] = useState(false);
  const [tLoading, setTLoading] = useState(false);
  const [tRecords, setTRecords] = useState<TempRecord[]>([]);

  // Daily state
  const [showDailyTable, setShowDailyTable] = useState(false);
  const [dApplied, setDApplied] = useState(false);
  const [dLoading, setDLoading] = useState(false);
  const [dRecords, setDRecords] = useState<RefrigDailyRecord[]>([]);

  const [showDailyInsert, setShowDailyInsert] = useState(false);
  const [dailyDraft, setDailyDraft] = useState({ date: "", time: "", temp: "" });
  const [dailyInserting, setDailyInserting] = useState(false);
  const [dailyInsertError, setDailyInsertError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const hasAutoApplied = useRef(false);

  // WHY: Capture initial URL state before syncUrl writes defaults.
  // Using explicit tApplied/dApplied flags instead of just looking for tMonth because
  // the page might get initialized with default month/year just from being opened,
  // but we shouldn't *auto-fetch* unless the user explicitly hit apply.
  const hasMountedRef = useRef(false);
  const initialUrlHadTAppliedRef = useRef<boolean>(false);
  const initialUrlHadDAppliedRef = useRef<boolean>(false);

  if (typeof window !== "undefined" && !hasMountedRef.current) {
    initialUrlHadTAppliedRef.current = readParam("tApplied") === "true";
    initialUrlHadDAppliedRef.current = readParam("dApplied") === "true";
  }

  const [tab, setTab] = useState<TabMode>(
    () => readParam("tab", "trend") as TabMode,
  );
  const [tYear, setTYear] = useState<string>(() =>
    readParam("tYear", String(new Date().getFullYear())),
  );
  const [tMonth, setTMonth] = useState<string>(() => readParam("tMonth"));
  const [tMachineNo, setTMachineNo] = useState<string>(() =>
    readParam("tMachineNo"),
  );
  const [dDate, setDDate] = useState<string>(() => readParam("dDate"));
  const [dShift, setDShift] = useState<DailyShift | "ALL">(
    () => readParam("dShift", "ALL") as DailyShift | "ALL",
  );
  const [dMachineNo, setDMachineNo] = useState<string>(() =>
    readParam("dMachineNo"),
  );

  const isAdmin = role === "admin";
  const {
    findSpec,
    loading: specLoading,
    refetchSpec,
    specs,
    filteredSpecs, // ← เพิ่ม
    typeOptions, // ← เพิ่ม
    modelOptions, // ← เพิ่ม
    selectedTypeId, // ← เพิ่ม
    setSelectedTypeId, // ← เพิ่ม
    selectedModel, // ← เพิ่ม
    setSelectedModel, // ← เพิ่ม
  } = useOfflineSpec("Oven");

  const { fetchData } = useOfflineData();
  const availMonths = useMemo(
    () => getLast12Months().filter((m) => m.startsWith(tYear)),
    [tYear],
  );

  const availableYears = useMemo(() => {
    const cur = new Date().getFullYear();
    return [cur, cur - 1, cur - 2].map((y) => ({
      value: String(y),
      label: String(y),
    }));
  }, []);

  const [editDailyRecord, setEditDailyRecord] =
    useState<RefrigDailyRecord | null>(null);

  const trendSpec = useMemo((): TempSpec => {
    const found = findSpec(tMachineNo);
    return {
      process: (found?.ProcessName ?? "Oven") as OfflineProcess,
      machineNo: tMachineNo ?? "",
      model: found?.ModelCoreName ?? "",
      max: found?.MaxVal ?? 0,
      ucl: found?.UCL ?? null,
      cl: found?.CL ?? null,
      lcl: found?.LCL ?? null,
      min: found?.MinVal ?? 0,
      unit: found?.Unit ?? "°C",
      iMax: found?.I_Max ?? null,
      iMin: found?.I_Min ?? null,
      mrMax: found?.MR_Max ?? null,
      mrMin: found?.MR_Min ?? null,
    };
  }, [findSpec, tMachineNo]);

  const dailySpec = useMemo((): TempSpec => {
    const found = findSpec(dMachineNo);
    return {
      process: (found?.ProcessName ?? "Oven") as OfflineProcess,
      machineNo: dMachineNo ?? "",
      model: found?.ModelCoreName ?? "",
      max: found?.MaxVal ?? 0,
      ucl: found?.UCL ?? null,
      cl: found?.CL ?? null,
      lcl: found?.LCL ?? null,
      min: found?.MinVal ?? 0,
      unit: found?.Unit ?? "°C",
      iMax: found?.I_Max ?? null,
      iMin: found?.I_Min ?? null,
      mrMax: found?.MR_Max ?? null,
      mrMin: found?.MR_Min ?? null,
    };
  }, [findSpec, dMachineNo]);

  const machineOptions = useMemo(
    () => filteredSpecs.map((s) => ({ value: s.Machine, label: s.Machine })),
    [filteredSpecs],
  );

  const showTrendSkeleton = tLoading || !tApplied;
  const showDailySkeleton = dLoading || !dApplied;
  const draftTempParsed = parseFloat(draft.temp);
  const draftValid =
    Boolean(draft.date) &&
    Boolean(draft.time) &&
    Number.isFinite(draftTempParsed) &&
    Boolean(draft.lotMO.trim());
  const draftStatus = Number.isFinite(draftTempParsed)
    ? getTempStatus(draftTempParsed, trendSpec)
    : null;
  const derivedShift = useMemo(() => deriveShift(draft.time), [draft.time]);

  const dailyDraftTempParsed = parseFloat(dailyDraft.temp);
  const dailyDraftValid =
    Boolean(dailyDraft.date) &&
    Boolean(dailyDraft.time) &&
    Number.isFinite(dailyDraftTempParsed);
  const derivedDailyShift = useMemo(() => deriveShift(dailyDraft.time), [dailyDraft.time]);

  // ── Auth ──────────────────────────────────────────────────────────────
  useEffect(() => {
    const storedRole = sessionStorage.getItem("spc_role") ?? "";
    const storedUser = sessionStorage.getItem("spc_user") ?? "";
    if (!storedRole) {
      router.replace("/login");
      return;
    }
    setRole(storedRole);
    setUser(storedUser);
    if (!readParam("tMonth")) {
      const months = getLast12Months().filter((m) =>
        m.startsWith(String(new Date().getFullYear())),
      );
      if (months.length > 0) setTMonth(months[0]);
    }
    setReady(true);
  }, [router]);

  useEffect(() => {
    if (!tMachineNo && specs.length > 0) setTMachineNo(specs[0].Machine);
    if (!dMachineNo && specs.length > 0) setDMachineNo(specs[0].Machine);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specs]);

  // ── URL sync ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!ready) return;
    syncUrl({
      tab,
      tYear,
      tMonth,
      typeId: selectedTypeId ?? undefined,
      model: selectedModel !== 'ALL' ? selectedModel : undefined,
      tMachineNo,
      dDate,
      dShift: dShift !== "ALL" ? dShift : undefined,
      dMachineNo,
      tApplied: tApplied ? "true" : undefined,
      dApplied: dApplied ? "true" : undefined,
    });
  }, [tab, tYear, tMonth, selectedTypeId, selectedModel, tMachineNo, dDate, dShift, dMachineNo, tApplied, dApplied, ready]);

  // WHY: Reset trend data when tMonth changes (user interaction only, not mount)
  useEffect(() => {
    if (!hasMountedRef.current) return;
    setTApplied(false);
    setTRecords([]);
  }, [tMonth]);

  // WHY: Removed standalone useEffect(() => { setTMonth("") }, [tYear])
  // This was firing on mount and clearing tMonth restored from URL → trend chart lost on refresh.
  // The Year dropdown onChange already calls setTMonth("") for user interactions.

  // WHY: Reset daily data when dDate/dShift changes (user interaction only, not mount)
  useEffect(() => {
    if (!hasMountedRef.current) return;
    setDApplied(false);
    setDRecords([]);
  }, [dDate, dShift]);

  // Mark as mounted after first render cycle
  useEffect(() => {
    hasMountedRef.current = true;
  }, []);

  useEffect(() => {
    if (!ready || !specs.length || !tMachineNo) return;
    if (tab === "trend" && tApplied) handleTrendApply();
    if (tab === "daily" && dApplied) handleDailyApply();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReal]);

  // ── Apply Trend ───────────────────────────────────────────────────────
  const handleTrendApply = useCallback(async () => {
    if (!tMonth) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setTLoading(true);
    setRealError(null);
    try {
      const found = findSpec(tMachineNo);
      if (!found?.SpecOfflineID)
        throw new Error("ไม่พบ SpecOfflineID สำหรับเครื่องนี้");
      const [y, m] = tMonth.split("-");
      const rows = await fetchData(
        {
          process: "Oven",
          specId: found.SpecOfflineID,
          monthlyOrDaily: "Monthly",
          month: Number(m),
          year: Number(y),
          useReal: isReal,
        },
        ctrl.signal,
      );
      const mapped: TempRecord[] = rows
        .filter((row) => row.avg !== null)
        .map((row) => {
          const raw = String(row.dateTime);
          const [datePart, timePart] = raw.includes("T")
            ? raw.split("T")
            : raw.split(" ");
          const temp = row.avg as number;
          return {
            id: row.id,
            date: datePart.slice(0, 10),
            time: (timePart ?? "00:00:00").slice(0, 8),
            temp,
            judgement: (temp >= trendSpec.min && temp <= trendSpec.max
              ? "OK"
              : "NG") as TempJudgement,
            lotMO: row.lotMO ?? null,
          };
        })
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) || a.time.localeCompare(b.time),
        );
      setTRecords(mapped);
      setTApplied(true);
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        setRealError(e instanceof Error ? e.message : "Failed");
    } finally {
      setTLoading(false);
    }
  }, [tMonth, tMachineNo, isReal, findSpec, fetchData, trendSpec]);

  // ── Apply Daily ───────────────────────────────────────────────────────
  const handleDailyApply = useCallback(async () => {
    if (!dDate || !dMachineNo) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setDLoading(true);
    setRealError(null);
    try {
      const found = findSpec(dMachineNo);
      if (!found?.SpecOfflineID)
        throw new Error("ไม่พบ SpecOfflineID สำหรับเครื่องนี้");
      const rows = await fetchData(
        {
          process: "Oven",
          specId: found.SpecOfflineID,
          monthlyOrDaily: "Daily",
          startDate: dDate,
          endDate: dDate,
          shift: dShift !== "ALL" ? dShift : undefined,
          useReal: isReal,
        },
        ctrl.signal,
      );
      const mapped: RefrigDailyRecord[] = rows
        .filter((row) => row.avg !== null)
        .map((row, index) => {
          const raw = String(row.dateTime);
          const [datePart, timePart] = raw.includes("T")
            ? raw.split("T")
            : raw.split(" ");
          const temp = Number(row.avg);
          return {
            id: row.id ?? index + 1,
            date: datePart.slice(0, 10),
            time: (timePart ?? "00:00:00").slice(0, 8),
            shift: (row.shift ?? "A") as DailyShift,
            temp,
            judge: (temp >= (found.MinVal ?? 0) && temp <= (found.MaxVal ?? 0)
              ? "OK"
              : "NG") as "OK" | "NG",
            mcNo: dMachineNo,
          };
        })
        .sort((a, b) => a.time.localeCompare(b.time));
      setDRecords(mapped);
      setDApplied(true);
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        setRealError(e instanceof Error ? e.message : "Failed");
    } finally {
      setDLoading(false);
    }
  }, [dDate, dShift, dMachineNo, isReal, findSpec, fetchData]);

  // Auto-apply on mount if URL explicitly had tApplied or dApplied flags to true before
  useEffect(() => {
    if (!ready || specs.length === 0 || !tMachineNo || !dMachineNo) return;
    if (!hasAutoApplied.current) {
      if (initialUrlHadTAppliedRef.current && tab === "trend") {
        hasAutoApplied.current = true;
        handleTrendApply();
      } else if (initialUrlHadDAppliedRef.current && tab === "daily") {
        hasAutoApplied.current = true;
        handleDailyApply();
      }
    }
  }, [ready, specs, tMachineNo, dMachineNo, handleTrendApply, handleDailyApply, tab]);

  // ── Settings back ─────────────────────────────────────────────────────
  const handleSettingsBack = useCallback(() => {
    setShowSettings(false);
    refetchSpec();
  }, [refetchSpec]);

  // ── Logout ────────────────────────────────────────────────────────────
  const handleLogout = useCallback(async () => {
    try {
      await fetch(`${config.apiServer}/api/auth/logout`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
    } catch {
      /* ignore */
    } finally {
      sessionStorage.clear();
      router.replace("/login");
    }
  }, [router]);

  // ── Trend CRUD ────────────────────────────────────────────────────────
  const handleSaved = useCallback((updated: TempRecord) => {
    setTRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setEditRecord(null);
  }, []);

  const handleDeleteRow = useCallback(
    async (id: number) => {
      if (confirmDelId !== id) {
        setConfirmDelId(id);
        return;
      }
      setDeletingId(id);
      setConfirmDelId(null);
      try {
        await new Promise((r) => setTimeout(r, 300));
        setTRecords((prev) => prev.filter((r) => r.id !== id));
      } catch (e) {
        console.error("Delete failed:", e);
      } finally {
        setDeletingId(null);
      }
    },
    [confirmDelId],
  );

  // แทน handleInsert เดิมทั้งหมด
  const handleInsert = useCallback(async () => {
    if (!draftValid) return;
    setInserting(true);
    setInsertError(null);
    try {
      const found = findSpec(tMachineNo);
      if (!found?.SpecOfflineID)
        throw new Error("ไม่พบ SpecOfflineID สำหรับเครื่องนี้");

      await insertOfflineRow({
        process: "Oven",
        specId: found.SpecOfflineID,
        dateTime: `${draft.date}T${draft.time}:00`,
        lotMO: draft.lotMO.trim().toUpperCase(),
        avg: draftTempParsed,
        shift: derivedShift || 'A',
      });

      setDraft(EMPTY_DRAFT);
      setShowInsert(false);
      await handleTrendApply();
    } catch (e) {
      setInsertError(e instanceof Error ? e.message : "Insert failed");
    } finally {
      setInserting(false);
    }
  }, [
    draftValid,
    draft,
    draftTempParsed,
    findSpec,
    tMachineNo,
    handleTrendApply,
  ]);

  const handleDotClick = useCallback(
    (id: number) => {
      if (!isAdmin || isReal) return;
      const rec = tRecords.find((r) => r.id === id);
      if (rec) setEditRecord(rec);
    },
    [isAdmin, isReal, tRecords],
  );

  const handleDailyInsert = useCallback(async () => {
    if (!dailyDraftValid) return;
    setDailyInserting(true);
    setDailyInsertError(null);
    try {
      const found = findSpec(dMachineNo);
      if (!found?.SpecOfflineID)
        throw new Error("ไม่พบ SpecOfflineID สำหรับเครื่องนี้");

      await insertOfflineRow({
        process: "Oven",
        specId: found.SpecOfflineID,
        dateTime: `${dailyDraft.date}T${dailyDraft.time}:00`,
        shift: derivedDailyShift || "A",
        avg: dailyDraftTempParsed,
      });

      setDailyDraft({ date: "", time: "", temp: "" });
      setShowDailyInsert(false);
      await handleDailyApply();
    } catch (e) {
      setDailyInsertError(e instanceof Error ? e.message : "Insert failed");
    } finally {
      setDailyInserting(false);
    }
  }, [
    dailyDraftValid,
    dailyDraft,
    dailyDraftTempParsed,
    derivedDailyShift,
    findSpec,
    dMachineNo,
    handleDailyApply,
  ]);

  const handleExport = useCallback(async () => {
    if (!tRecords.length) return;
    setExporting(true);
    try {
      await exportOvenExcel(tRecords, trendSpec, tMonth);
    } catch (e) {
      console.error("Export failed:", e);
    } finally {
      setExporting(false);
    }
  }, [tRecords, trendSpec, tMonth]);

  // ── Derived ───────────────────────────────────────────────────────────
  const tChartData = useMemo(
    () =>
      tRecords.map((r) => ({
        label: formatChartLabel(r.date, r.time),
        temp: r.temp,
        status: getTempStatus(r.temp, trendSpec),
        rawDate: r.date,
        rawTime: r.time,
        id: r.id,
      })),
    [tRecords, trendSpec],
  );

  // แทนของเดิม
  const tDomain = useMemo((): [number, number] => {
    const specMin = trendSpec.min;
    const specMax = trendSpec.max;
    const range = Math.abs(specMax - specMin) || 10;
    const pad = range * 0.15;

    const allVals = [
      specMin,
      specMax,
      trendSpec.ucl,
      trendSpec.lcl,
      trendSpec.cl,
      ...tChartData.map((d) => d.temp),
    ].filter((v): v is number => v !== null && v !== undefined);

    const mn = Math.min(...allVals);
    const mx = Math.max(...allVals);

    return [Math.floor((mn - pad) * 10) / 10, Math.ceil((mx + pad) * 10) / 10];
  }, [tChartData, trendSpec]);

  // เพิ่มใหม่
  // แทน tTicks เดิม
  const tTicks = useMemo(() => {
    const vals = [
      trendSpec.max,
      trendSpec.min,
      trendSpec.ucl,
      trendSpec.lcl,
      trendSpec.cl,
      // เพิ่ม iMax/iMin เมื่อไม่มี UCL/LCL
      trendSpec.ucl == null ? trendSpec.iMax : null,
      trendSpec.ucl == null ? trendSpec.iMin : null,
    ].filter((v): v is number => v !== null && v !== undefined);
    return [...new Set(vals)].sort((a, b) => a - b);
  }, [trendSpec]);

  const dChartData = useMemo(
    () =>
      dRecords.map((r) => ({
        label: fmtTime(r.time),
        temp: r.temp,
        time: r.time,
        shift: r.shift,
        judge: r.judge,
        id: r.id,
      })),
    [dRecords],
  );

  // แทน dDomain เดิมใน OvenPage.tsx
  const dDomain = useMemo((): [number, number] => {
    const specMin = dailySpec.min;
    const specMax = dailySpec.max;
    const range = Math.abs(specMax - specMin) || 10;
    const pad = range * 0.15;

    const allVals = [
      specMin,
      specMax,
      dailySpec.ucl,
      dailySpec.lcl,
      dailySpec.cl,
      dailySpec.iMax,
      dailySpec.iMin,
      ...dChartData.map((d) => d.temp),
    ].filter((v): v is number => v !== null && v !== undefined);

    if (allVals.length === 0) return [0, 1];
    const mn = Math.min(...allVals);
    const mx = Math.max(...allVals);
    return [Math.floor((mn - pad) * 10) / 10, Math.ceil((mx + pad) * 10) / 10];
  }, [dChartData, dailySpec]);

  const dTicks = useMemo(() => {
    const vals = [
      dailySpec.max,
      dailySpec.min,
      dailySpec.ucl,
      dailySpec.lcl,
      dailySpec.cl,
      dailySpec.ucl == null ? dailySpec.iMax : null,
      dailySpec.ucl == null ? dailySpec.iMin : null,
    ].filter((v): v is number => v !== null && v !== undefined);
    return [...new Set(vals)].sort((a, b) => a - b);
  }, [dailySpec]);

  const tTickInterval =
    tChartData.length > 20 ? Math.ceil(tChartData.length / 20) - 1 : 0;
  const dTickInterval =
    dChartData.length > 30 ? Math.ceil(dChartData.length / 24) - 1 : 0;
  const tCountOk = tRecords.filter(
    (r) => getTempStatus(r.temp, trendSpec) === "ok",
  ).length;
  const tCountWarn = tRecords.filter(
    (r) => getTempStatus(r.temp, trendSpec) === "warn",
  ).length;
  const tCountOoc = tRecords.filter(
    (r) => getTempStatus(r.temp, trendSpec) === "ooc",
  ).length;

  const dAvg = useMemo(() => getAvgTemp(dRecords), [dRecords]);
  const dOkCnt = dRecords.filter((r) => r.judge === "OK").length;
  const dNgCnt = dRecords.filter((r) => r.judge === "NG").length;
  const initials = user ? user.slice(0, 2).toUpperCase() : "??";

  if (!ready) return null;

  const tabBtn = (active: boolean) => ({
    height: 32,
    padding: "0 16px",
    border: active
      ? "1px solid var(--accent-600)"
      : "1px solid var(--border-subtle)",
    borderRadius: "var(--r-sm)",
    background: active ? "var(--accent-600)" : "var(--surface-0)",
    color: active ? "#fff" : "var(--text-500)",
    fontFamily: "var(--font-sans)",
    fontSize: "0.8125rem",
    fontWeight: 700,
    cursor: "pointer",
    transition: "all 120ms ease-out",
    whiteSpace: "nowrap" as const,
  });

  return (
    <div className={layoutStyles.root}>
      <div className={layoutStyles.bgGrid} />

      <header className={topbarStyles.topBar}>
        <div className={topbarStyles.brand}>
          <button
            type="button"
            onClick={() => router.push("/offline")}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 30,
              height: 30,
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              background: "transparent",
              color: "var(--text-400)",
              cursor: "pointer",
            }}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <span className={topbarStyles.brandName}>SPC System</span>
          <span className={topbarStyles.pageBreadcrumb}>/ Offline / Oven</span>
        </div>
        <div className={topbarStyles.topRight}>
          <ThemeToggle />
          {isAdmin && (
            <button
              className={`${topbarStyles.dbToggle} ${isReal ? topbarStyles.dbToggleReal : ""}`}
              onClick={() => setIsReal((p) => !p)}
            >
              <Database size={13} />
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              className={topbarStyles.iconBtn}
              aria-label="Settings"
              onClick={() => setShowSettings(true)}
            >
              <Settings size={15} />
            </button>
          )}
          <div className={topbarStyles.userBadge}>
            <div className={topbarStyles.avatar}>{initials}</div>
            <span className={topbarStyles.userName}>{user}</span>
            <span
              className={`${topbarStyles.rolePill} ${isAdmin ? topbarStyles.pillAdmin : topbarStyles.pillProd}`}
            >
              {role}
            </span>
          </div>
          <button className={topbarStyles.logoutBtn} onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </header>

      <main className={layoutStyles.main}>
        {/* Tab switcher */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            borderBottom: "1px solid var(--border-subtle)",
            paddingBottom: 16,
          }}
        >
          <button
            style={tabBtn(tab === "trend")}
            onClick={() => setTab("trend")}
          >
            Trend Chart
          </button>
          <button
            style={tabBtn(tab === "daily")}
            onClick={() => setTab("daily")}
          >
            Daily Monitor
          </button>
          <span
            style={{
              marginLeft: "auto",
              fontFamily: "var(--font-sans)",
              fontSize: "0.75rem",
              color: "var(--text-300)",
              letterSpacing: ".04em",
            }}
          >
            {tMachineNo || dMachineNo || ""}
          </span>
        </div>

        {/* ════ TAB: TREND ════ */}
        {tab === "trend" && (
          <>
            <section className={filterStyles.filterSection}>
            <div className={`${filterStyles.filterGrid} ${filterStyles.filterGrid3col}`}>
                <div className={filterStyles.filterField}>
                  <label className={filterStyles.filterLabel}>Type</label>
                  <FilterSelect
                    value={selectedTypeId ? String(selectedTypeId) : "— Select —"}
                    options={typeOptions}
                    onChange={(v) => {
                      setSelectedTypeId(v ? Number(v) : null);
                      setSelectedModel("ALL");
                      setTMachineNo("");
                    }}
                  />
                </div>
                <div className={filterStyles.filterField}>
                  <label className={filterStyles.filterLabel}>Model</label>
                  <FilterSelect
                    value={selectedModel}
                    options={modelOptions}
                    disabled={!selectedTypeId}
                    onChange={(v) => {
                      setSelectedModel(v);
                      setTMachineNo("");
                    }}
                  />
                </div>
                <div className={filterStyles.filterField}>
                  <label className={filterStyles.filterLabel}>Year</label>
                  <FilterSelect
                    value={tYear}
                    options={availableYears}
                    onChange={(v) => {
                      setTYear(v);
                      setTMonth("");
                    }}
                  />
                </div>
                <div className={filterStyles.filterField}>
                  <label className={filterStyles.filterLabel}>Month</label>
                  <FilterSelect
                    value={tMonth}
                    options={availMonths.map((m) => ({
                      value: m,
                      label: new Date(m + "-01").toLocaleString("en", {
                        month: "long",
                      }),
                    }))}
                    onChange={(v) => setTMonth(v)}
                  />
                </div>
                <div className={filterStyles.filterField}>
                  <label className={filterStyles.filterLabel}>
                    Machine No.
                  </label>
                  <FilterSelect
                    value={tMachineNo}
                    options={machineOptions}
                    onChange={(v) => setTMachineNo(v)}
                  />
                </div>
                <div /> {/* ← placeholder เพื่อให้ grid row สมดุล */}
              </div>
              <div className={filterStyles.filterActions}>
                <button
                  className={topbarStyles.btnSecondary}
                  onClick={() => {
                    setTApplied(false);
                    setTRecords([]);
                    setRealError(null);
                  }}
                >
                  Clear
                </button>
                <button
                  className={topbarStyles.btnPrimary}
                  onClick={handleTrendApply}
                  disabled={tLoading || !tMonth}
                >
                  {tLoading ? (
                    <>
                      <RefreshCw
                        size={13}
                        style={{ animation: "spin .8s linear infinite" }}
                      />{" "}
                      Loading…
                    </>
                  ) : (
                    "Apply Filter"
                  )}
                </button>
              </div>
              {realError && (
                <p className={filterStyles.errorMsg}>{realError}</p>
              )}
            </section>

            {showTrendSkeleton ? (
              <SkeletonSpecSection
                labels={["USL", "UCL", "CL", "LCL", "LSL", "Avg"]}
                kpiLabels={["OOC / Status", "Warn"]}
              />
            ) : (
              tApplied && (
                <section className={specStyles.specSection}>
                  <div className={specStyles.specCard}>
                    <div className={specStyles.specCardHeader}>
                      <span className={specStyles.specCardTitle}>
                        Oven Trend Chart
                      </span>
                      {/* <span className={specStyles.specCardMeta}>
                        {specLoading ? "Loading…" : isReal ? "Real" : "Fake"}
                      </span> */}
                    </div>
                    <div className={specStyles.specCardProcess}>
                      <span className={specStyles.specProcessName}>
                        {trendSpec.process}
                      </span>
                      <span className={specStyles.specMachine}>
                        {trendSpec.machineNo}
                      </span>
                    </div>
                    <div className={specStyles.specLimitsTable}>
                      {getTempSpecCells(
                        trendSpec,
                        tRecords.length > 0
                          ? tRecords.reduce((s, r) => s + r.temp, 0) /
                              tRecords.length
                          : null,
                      ).map((c) => (
                        <div key={c.label} className={specStyles.specCell}>
                          <span className={specStyles.specCellLabel}>
                            {c.label}
                          </span>
                          <span
                            className={specStyles.specCellValue}
                            style={{ color: c.color }}
                          >
                            {c.value !== null
                              ? Number(c.value).toFixed(1)
                              : "---"}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className={specStyles.specCardFooter}>
                      <div className={specStyles.specSampling}>
                        <span className={specStyles.specSamplingLabel}>
                          Period:
                        </span>
                        <span className={specStyles.specSamplingValue}>
                          {formatMonthDisplay(tMonth)}
                        </span>
                      </div>
                      <div className={specStyles.specUnitBadge}>
                        <span className={specStyles.specUnitLabel}>Unit:</span>
                        <span className={specStyles.specUnitValue}>
                          {trendSpec.unit}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className={specStyles.specCardSide}>
                    <div
                      className={`${specStyles.specCard} ${specStyles.specCardKpi} ${tCountOoc > 0 ? specStyles.kpiNotCap : specStyles.kpiCapable}`}
                      style={
                        {
                          "--kpi-bg":
                            tCountOoc > 0
                              ? "rgba(220,38,38,.06)"
                              : "rgba(5,150,105,.06)",
                        } as React.CSSProperties
                      }
                    >
                      <span className={specStyles.kpiLabel}>
                        {tCountOoc > 0 ? "OOC" : "Status"}
                      </span>
                      <span
                        className={specStyles.kpiValue}
                        style={{ color: tCountOoc > 0 ? "#dc2626" : "#059669" }}
                      >
                        {tRecords.length > 0
                          ? tCountOoc > 0
                            ? tCountOoc
                            : tCountOk
                          : "---"}
                      </span>
                      <span
                        className={specStyles.kpiSub}
                        style={{ color: tCountOoc > 0 ? "#dc2626" : "#059669" }}
                      >
                        {tRecords.length === 0
                          ? "No data"
                          : tCountOoc > 0
                            ? "Points OOC"
                            : `${tCountOk} in spec`}
                      </span>
                    </div>
                    <div
                      className={`${specStyles.specCard} ${specStyles.specCardKpi} ${tCountWarn > 0 ? specStyles.kpiMarginal : specStyles.kpiDefault}`}
                      style={
                        {
                          "--kpi-bg":
                            tCountWarn > 0
                              ? "rgba(217,119,6,.06)"
                              : "transparent",
                        } as React.CSSProperties
                      }
                    >
                      <span className={specStyles.kpiLabel}>Warn</span>
                      <span
                        className={specStyles.kpiValue}
                        style={{
                          color: tCountWarn > 0 ? "#d97706" : "var(--text-300)",
                        }}
                      >
                        {tRecords.length > 0 ? tCountWarn : "---"}
                      </span>
                      <span
                        className={specStyles.kpiSub}
                        style={{
                          color: tCountWarn > 0 ? "#d97706" : "var(--text-300)",
                        }}
                      >
                        {tRecords.length === 0
                          ? "No data"
                          : tCountWarn > 0
                            ? "Near limit"
                            : "All clear"}
                      </span>
                    </div>
                  </div>
                </section>
              )
            )}

            {showTrendSkeleton ? (
              <SkeletonChartSection variant="trend" />
            ) : (
              tApplied &&
              tChartData.length > 0 && (
                <>
                  <div className={chartStyles.chartSectionToolbar}>
                    <div className={chartStyles.chartSectionMeta}>
                      <span className={chartStyles.chartSectionTitle}>
                        Control Charts
                      </span>
                      <span className={chartStyles.chartSectionSub}>
                        {tChartData.length} records · {trendSpec.process} ·{" "}
                        {trendSpec.machineNo}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleExport}
                      disabled={exporting || tRecords.length === 0}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        height: 28,
                        padding: "0 12px",
                        border: "1px solid var(--border-default)",
                        borderRadius: 6,
                        fontFamily: "var(--font-mono)",
                        fontSize: 10,
                        fontWeight: 700,
                        letterSpacing: ".08em",
                        textTransform: "uppercase",
                        cursor: exporting ? "wait" : "pointer",
                        background: exporting
                          ? "var(--accent-50)"
                          : "var(--surface-0)",
                        color: exporting
                          ? "var(--accent-700)"
                          : "var(--text-500)",
                        opacity: tRecords.length === 0 ? 0.38 : 1,
                      }}
                    >
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 16 16"
                        fill="none"
                        aria-hidden
                      >
                        <rect
                          x="1"
                          y="1"
                          width="14"
                          height="14"
                          rx="2"
                          fill="currentColor"
                          fillOpacity=".12"
                        />
                        <rect
                          x="1"
                          y="1"
                          width="14"
                          height="14"
                          rx="2"
                          stroke="currentColor"
                          strokeWidth="1.2"
                        />
                        <path
                          d="M4 5h8M4 8h8M4 11h8"
                          stroke="currentColor"
                          strokeWidth="1.1"
                          strokeLinecap="round"
                          strokeOpacity=".7"
                        />
                        <path
                          d="M7 1v14"
                          stroke="currentColor"
                          strokeWidth="1.1"
                          strokeOpacity=".4"
                        />
                      </svg>
                      <span>
                        {exporting ? "Exporting..." : "Export to Excel"}
                      </span>
                    </button>
                  </div>
                  <div className={chartStyles.chartCard}>
                    <div className={chartStyles.chartHeader}>
                      <h3 className={chartStyles.chartTitle}>
                        Trend Chart : {formatMonthDisplay(tMonth)}
                      </h3>
                      <div className={chartStyles.chartLegend}>
                        {!showTTable &&
                          [
                            {
                              color: colors.error,
                              label: `USL ${trendSpec.max} / LSL ${trendSpec.min} ${trendSpec.unit}`,
                              dashed: true,
                            },
                            ...(trendSpec.ucl != null
                              ? [
                                  {
                                    color: colors.warning,
                                    label: `UCL ${trendSpec.ucl} / LCL ${trendSpec.lcl} ${trendSpec.unit}`,
                                    dashed: true,
                                  },
                                ]
                              : trendSpec.iMax != null
                                ? [
                                    {
                                      color: colors.warning,
                                      label: `I-Max ${trendSpec.iMax} / I-Min ${trendSpec.iMin} ${trendSpec.unit}`,
                                      dashed: true,
                                    },
                                  ]
                                : []),
                            ...(trendSpec.cl != null
                              ? [
                                  {
                                    color: colors.cl,
                                    label: `CL ${trendSpec.cl} ${trendSpec.unit}`,
                                    dashed: false,
                                  },
                                ]
                              : []),
                          ].map((item, i) => (
                            <div
                              key={i}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 6,
                                flexShrink: 0,
                              }}
                            >
                              <span
                                style={{
                                  display: "inline-block",
                                  width: 22,
                                  height: 0,
                                  borderTop: `${item.dashed ? "2px dashed" : "2px solid"} ${item.color}`,
                                  opacity: 0.9,
                                }}
                              />
                              <span
                                style={{
                                  fontSize: 10,
                                  color: "var(--text-500)",
                                  fontFamily: "var(--font-mono)",
                                  fontWeight: 600,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {item.label}
                              </span>
                            </div>
                          ))}
                        <button
                          className={chartStyles.tableToggleBtn}
                          onClick={() => {
                            setShowTTable((p) => !p);
                            setConfirmDelId(null);
                          }}
                          aria-pressed={showTTable}
                        >
                          {showTTable ? "Chart" : "Table"}
                        </button>
                      </div>
                    </div>
                    {!showTTable ? (
                      <div className={chartStyles.chartWrap}>
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart
                            data={tChartData}
                            margin={{ top: 16, right: 56, left: 0, bottom: 80 }}
                          >
                            <defs>
                              <linearGradient
                                id="ovenGrad"
                                x1="0"
                                y1="0"
                                x2="0"
                                y2="1"
                              >
                                <stop
                                  offset="0%"
                                  stopColor={colors.accent}
                                  stopOpacity={0.15}
                                />
                                <stop
                                  offset="100%"
                                  stopColor={colors.accent}
                                  stopOpacity={0}
                                />
                              </linearGradient>
                            </defs>
                            <CartesianGrid
                              stroke={colors.grid}
                              vertical={false}
                            />
                            <XAxis
                              dataKey="label"
                              stroke={colors.axis}
                              tick={{
                                fontSize: 10,
                                dy: 10,
                                dx: 14,
                                fill: colors.axis,
                              }}
                              tickLine={false}
                              axisLine={{
                                stroke: colors.axis,
                                strokeOpacity: 0.4,
                              }}
                              angle={40}
                              textAnchor="start"
                              interval={tTickInterval}
                              height={80}
                            />
                            <YAxis
                              domain={tDomain}
                              ticks={tTicks}
                              interval={0}
                              tick={{ fontSize: 11, fill: colors.axis }}
                              tickLine={false}
                              axisLine={false}
                              tickFormatter={(v: number) => v.toFixed(1)}
                              width={52}
                            />
                            <Tooltip
                              content={<OvenTooltip spec={trendSpec} />}
                              cursor={{
                                stroke: colors.axis,
                                strokeWidth: 1,
                                strokeDasharray: "4 2",
                                opacity: 0.5,
                              }}
                            />
                            <ReferenceLine
                              y={trendSpec.max}
                              stroke={colors.error}
                              strokeDasharray="7 4"
                              strokeWidth={1.5}
                              strokeOpacity={0.85}
                            />
                            <ReferenceLine
                              y={trendSpec.min}
                              stroke={colors.error}
                              strokeDasharray="7 4"
                              strokeWidth={1.5}
                              strokeOpacity={0.85}
                            />
                            {trendSpec.ucl != null && (
                              <ReferenceLine
                                y={trendSpec.ucl}
                                stroke={colors.warning}
                                strokeDasharray="5 3"
                                strokeWidth={1.2}
                                strokeOpacity={0.85}
                              />
                            )}
                            {trendSpec.lcl != null && (
                              <ReferenceLine
                                y={trendSpec.lcl}
                                stroke={colors.warning}
                                strokeDasharray="5 3"
                                strokeWidth={1.2}
                                strokeOpacity={0.85}
                              />
                            )}
                            {trendSpec.ucl == null &&
                              trendSpec.iMax != null && (
                                <ReferenceLine
                                  y={trendSpec.iMax}
                                  stroke={colors.warning}
                                  strokeDasharray="5 3"
                                  strokeWidth={1.2}
                                  strokeOpacity={0.85}
                                />
                              )}
                            {trendSpec.ucl == null &&
                              trendSpec.iMin != null && (
                                <ReferenceLine
                                  y={trendSpec.iMin}
                                  stroke={colors.warning}
                                  strokeDasharray="5 3"
                                  strokeWidth={1.2}
                                  strokeOpacity={0.85}
                                />
                              )}
                            {trendSpec.cl != null && (
                              <ReferenceLine
                                y={trendSpec.cl}
                                stroke={colors.cl}
                                strokeWidth={1.5}
                                strokeOpacity={0.6}
                              />
                            )}
                            <Area
                              type="monotone"
                              dataKey="temp"
                              stroke="none"
                              fill="url(#ovenGrad)"
                              dot={false}
                              activeDot={false}
                              legendType="none"
                              isAnimationActive={tChartData.length < 200}
                            />
                            <Line
                              type="monotone"
                              dataKey="temp"
                              stroke={colors.accent}
                              strokeWidth={2.5}
                              strokeOpacity={0.95}
                              dot={(p: {
                                cx?: number;
                                cy?: number;
                                payload?: OvenDotPayload;
                              }) => (
                                <OfflineDot
                                  key={`o-${p.payload?.id}`}
                                  cx={p.cx}
                                  cy={p.cy}
                                  status={p.payload?.status ?? "ok"}
                                  isAdmin={isAdmin && !isReal}
                                  onClick={() =>
                                    p.payload && handleDotClick(p.payload.id)
                                  }
                                />
                              )}
                              activeDot={false}
                              isAnimationActive={tChartData.length < 200}
                            />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className={tableStyles.wrap}>
                        <div className={tableStyles.summary}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              flex: 1,
                              flexWrap: "wrap",
                            }}
                          >
                            <span className={tableStyles.summaryTotal}>
                              {tRecords.length} records
                            </span>
                            <span className={tableStyles.summarySep} />
                            {tCountOk > 0 && (
                              <span
                                className={`${tableStyles.summaryItem} ${tableStyles.summaryOk}`}
                              >
                                <span
                                  className={tableStyles.summaryDot}
                                  style={{ background: "#059669" }}
                                />
                                {tCountOk} OK
                              </span>
                            )}
                            {tCountWarn > 0 && (
                              <span
                                className={`${tableStyles.summaryItem} ${tableStyles.summaryWarn}`}
                              >
                                <span
                                  className={tableStyles.summaryDot}
                                  style={{ background: "#d97706" }}
                                />
                                {tCountWarn} Warn
                              </span>
                            )}
                            {tCountOoc > 0 && (
                              <span
                                className={`${tableStyles.summaryItem} ${tableStyles.summaryOoc}`}
                              >
                                <span
                                  className={tableStyles.summaryDot}
                                  style={{ background: "#dc2626" }}
                                />
                                {tCountOoc} OOC
                              </span>
                            )}
                          </div>
                          {isAdmin && (
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                              }}
                            >
                              <span className={tableStyles.hintCount}>
                                {tRecords.length} rows
                              </span>
                              <button
                                className={`${tableStyles.insertBtn} ${showInsert ? tableStyles.insertBtnActive : ""}`}
                                onClick={() => {
                                  setShowInsert((p) => !p);
                                  setInsertError(null);
                                }}
                                type="button"
                              >
                                <Plus size={11} />
                                {showInsert ? "Cancel" : "Insert Row"}
                              </button>
                            </div>
                          )}
                        </div>
                        <div className={tableStyles.scroll}>
                          <table
                            className={tableStyles.table}
                            style={{
                              tableLayout: "fixed",
                              width: "max-content",
                              minWidth: "100%",
                            }}
                          >
                            <colgroup>
                              <col style={{ width: 120 }} />
                              <col style={{ width: 100 }} />
                              <col style={{ width: 110 }} />
                              <col style={{ width: 130 }} />
                              <col style={{ width: 110 }} />
                              {isAdmin && <col style={{ width: 190 }} />}
                            </colgroup>
                            <thead>
                              <tr>
                                <th className={tableStyles.th}>Date</th>
                                <th className={tableStyles.th}>Time</th>
                                <th
                                  className={`${tableStyles.th} ${tableStyles.thNum}`}
                                >
                                  Temp ({trendSpec.unit})
                                </th>
                                <th className={tableStyles.th}>Lot</th>
                                <th className={tableStyles.th}>Status</th>
                                {isAdmin && (
                                  <th className={tableStyles.th}>Actions</th>
                                )}
                              </tr>
                            </thead>
                            <tbody>
                              {tRecords.map((rec, i) => {
                                const st = getTempStatus(rec.temp, trendSpec);
                                const isDeleting = deletingId === rec.id;
                                const isConfirm = confirmDelId === rec.id;
                                return (
                                  <tr
                                    key={rec.id}
                                    className={[
                                      tableStyles.row,
                                      i % 2 === 1 ? tableStyles.rowEven : "",
                                      st === "ooc" ? tableStyles.rowOoc : "",
                                      st === "warn" ? tableStyles.rowWarn : "",
                                    ]
                                      .filter(Boolean)
                                      .join(" ")}
                                    onClick={() => setConfirmDelId(null)}
                                    onDoubleClick={() =>
                                      isAdmin && !isReal && setEditRecord(rec)
                                    }
                                  >
                                    <td
                                      className={`${tableStyles.td} ${tableStyles.tdMono}`}
                                    >
                                      {fmtDate(rec.date)}
                                    </td>
                                    <td
                                      className={`${tableStyles.td} ${tableStyles.tdMono}`}
                                    >
                                      {fmtTime(rec.time)}
                                    </td>
                                    <td
                                      className={`${tableStyles.td} ${tableStyles.tdNum} ${tableStyles.tdMono} ${tableStyles.tdPrimary}`}
                                    >
                                      {rec.temp.toFixed(2)}
                                    </td>
                                    <td
                                      className={`${tableStyles.td} ${tableStyles.tdMono}`}
                                      style={{ fontSize: "0.8rem" }}
                                    >
                                      {rec.lotMO ?? "—"}
                                    </td>
                                    <td className={tableStyles.td}>
                                      <span
                                        className={`${tableStyles.statusBadge} ${st === "ok" ? tableStyles.status_ok : st === "warn" ? tableStyles.status_warn : tableStyles.status_ooc}`}
                                      >
                                        <span
                                          className={tableStyles.statusDot}
                                          style={{
                                            background: STATUS_COLOR[st],
                                          }}
                                        />
                                        {st === "ok"
                                          ? "OK"
                                          : st === "warn"
                                            ? "Warn"
                                            : "OOC"}
                                      </span>
                                    </td>
                                    {isAdmin && (
                                      <td
                                        className={`${tableStyles.td} ${tableStyles.tdActions}`}
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <span
                                          className={tableStyles.tdActionsInner}
                                        >
                                          <button
                                            className={tableStyles.editBtn}
                                            onClick={() => setEditRecord(rec)}
                                            type="button"
                                          >
                                            Edit
                                          </button>
                                          <button
                                            className={`${tableStyles.deleteBtn} ${isConfirm ? tableStyles.deleteBtnConfirm : ""}`}
                                            onClick={() =>
                                              handleDeleteRow(rec.id)
                                            }
                                            disabled={isDeleting}
                                            type="button"
                                          >
                                            {isDeleting
                                              ? "..."
                                              : isConfirm
                                                ? "Confirm"
                                                : "Delete"}
                                          </button>
                                          {isConfirm && (
                                            <button
                                              className={tableStyles.cancelBtn}
                                              onClick={() =>
                                                setConfirmDelId(null)
                                              }
                                              type="button"
                                            >
                                              Cancel
                                            </button>
                                          )}
                                        </span>
                                      </td>
                                    )}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        {isAdmin && showInsert && (
                          <div className={tableStyles.insertPanel}>
                            <div className={tableStyles.insertPanelHeader}>
                              <span className={tableStyles.insertPanelTitle}>
                                + New Record
                              </span>
                              {insertError && (
                                <span className={tableStyles.insertPanelError}>
                                  {insertError}
                                </span>
                              )}
                            </div>
                            <div className={tableStyles.insertPanelFields}>
                              <div
                                className={tableStyles.insertField}
                                style={{ width: 148, flex: "none" }}
                              >
                                <label className={tableStyles.insertLabel}>
                                  Date
                                </label>
                                <DateInput
                                  value={draft.date}
                                  onChange={(v) =>
                                    setDraft((p) => ({ ...p, date: v }))
                                  }
                                />
                              </div>
                              <div
                                className={tableStyles.insertField}
                                style={{ width: 112, flex: "none" }}
                              >
                                <label className={tableStyles.insertLabel}>
                                  Time
                                </label>
                                <TimeInput
                                  value={draft.time}
                                  onChange={(v) =>
                                    setDraft((p) => ({ ...p, time: v }))
                                  }
                                />
                              </div>
                              <div
                                className={tableStyles.insertField}
                                style={{ width: 56, flex: "none" }}
                              >
                                <label className={tableStyles.insertLabel}>
                                  Shift
                                </label>
                                <div
                                  className={tableStyles.insertShiftDerived}
                                  title="Auto-derived from time"
                                  style={{
                                    color: derivedShift
                                      ? derivedShift === "A"
                                        ? "#2563eb"
                                        : derivedShift === "B"
                                          ? "#7c3aed"
                                          : "#0891b2"
                                      : "var(--text-300)",
                                  }}
                                >
                                  {derivedShift || "—"}
                                </div>
                              </div>
                              <div
                                className={tableStyles.insertField}
                                style={{ width: 140, flex: "none" }}
                              >
                                <label className={tableStyles.insertLabel}>
                                  Lot
                                </label>
                                <input
                                  type="text"
                                  className={`${tableStyles.insertInput} ${tableStyles.insertInputUpper}`}
                                  value={draft.lotMO}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      lotMO: e.target.value.toUpperCase(),
                                    }))
                                  }
                                  placeholder="LOTXXXXXX"
                                />
                              </div>
                              <div
                                className={tableStyles.insertField}
                                style={{ width: 120, flex: "none" }}
                              >
                                <label className={tableStyles.insertLabel}>
                                  Temp ({trendSpec.unit})
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  placeholder="0.00"
                                  className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`}
                                  value={draft.temp}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      temp: e.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div
                                className={tableStyles.insertField}
                                style={{ width: 90, flex: "none" }}
                              >
                                <label className={tableStyles.insertLabel}>
                                  Status
                                </label>
                                <div
                                  className={tableStyles.insertPreview}
                                  style={{
                                    color: draftStatus
                                      ? STATUS_COLOR[draftStatus]
                                      : "var(--text-300)",
                                  }}
                                >
                                  {draftStatus
                                    ? draftStatus.toUpperCase()
                                    : "—"}
                                </div>
                              </div>
                              <div
                                className={tableStyles.insertField}
                                style={{
                                  flex: "1 1 auto",
                                  minWidth: 120,
                                  justifyContent: "flex-end",
                                }}
                              >
                                <label className={tableStyles.insertLabel}>
                                  &nbsp;
                                </label>
                                <div style={{ display: "flex", gap: 6 }}>
                                  <button
                                    className={tableStyles.clearInsertBtn}
                                    onClick={() => {
                                      setDraft(EMPTY_DRAFT);
                                      setInsertError(null);
                                    }}
                                    disabled={inserting}
                                    type="button"
                                  >
                                    Clear
                                  </button>
                                  <button
                                    className={tableStyles.saveInsertBtn}
                                    onClick={handleInsert}
                                    disabled={inserting || !draftValid}
                                    type="button"
                                  >
                                    {inserting ? "Saving..." : "Save"}
                                  </button>
                                </div>
                              </div>
                            </div>
                            <div className={tableStyles.shiftLegend}>
                              <span style={{ color: "#2563eb" }}>
                                ● A 07:00-15:09
                              </span>
                              <span style={{ color: "#7c3aed" }}>
                                ● B 15:10-22:59
                              </span>
                              <span style={{ color: "#0891b2" }}>
                                ● C 23:00-06:59
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )
            )}
            {tApplied && tChartData.length === 0 && !tLoading && (
              <div className={layoutStyles.emptyState}>
                <p>No records found for {formatMonthDisplay(tMonth)}.</p>
              </div>
            )}
          </>
        )}

        {/* ════ TAB: DAILY ════ */}
        {tab === "daily" && (
          <>
            <section className={filterStyles.filterSection}>
              <div
                className={filterStyles.filterGrid}
                style={{ gridTemplateColumns: "repeat(3, minmax(0,1fr))" }}
              >
                <div className={filterStyles.filterField}>
                  <label className={filterStyles.filterLabel}>Date</label>
                  <DateInput value={dDate} onChange={(v) => setDDate(v)} />
                </div>
                <div className={filterStyles.filterField}>
                  <label className={filterStyles.filterLabel}>
                    Machine No.
                  </label>
                  <FilterSelect
                    value={dMachineNo}
                    options={machineOptions}
                    onChange={(v) => setDMachineNo(v)}
                  />
                </div>
                <div className={filterStyles.filterField}>
                  <label className={filterStyles.filterLabel}>Shift</label>
                  <FilterSelect
                    value={dShift}
                    options={[
                      { value: "ALL", label: "All Shifts" },
                      { value: "A", label: "Shift A  (07:00 – 14:59)" },
                      { value: "B", label: "Shift B  (15:00 – 22:59)" },
                      { value: "C", label: "Shift C  (23:00 – 06:59)" },
                    ]}
                    onChange={(v) => setDShift(v as DailyShift | "ALL")}
                  />
                </div>
              </div>
              <div className={filterStyles.filterActions}>
                <button
                  className={topbarStyles.btnSecondary}
                  onClick={() => {
                    setDApplied(false);
                    setDRecords([]);
                  }}
                >
                  Clear
                </button>
                <button
                  className={topbarStyles.btnPrimary}
                  onClick={handleDailyApply}
                  disabled={dLoading || !dDate}
                >
                  {dLoading ? (
                    <>
                      <RefreshCw
                        size={13}
                        style={{ animation: "spin .8s linear infinite" }}
                      />{" "}
                      Loading…
                    </>
                  ) : (
                    "Apply Filter"
                  )}
                </button>
              </div>
              {realError && (
                <p className={filterStyles.errorMsg}>{realError}</p>
              )}
            </section>

            {showDailySkeleton ? (
              <>
                <SkeletonSpecSection
                  labels={["USL", "UCL", "CL", "LCL", "LSL", "Avg"]}
                  kpiLabels={["Avg Temp", "NG / OK"]}
                />
                <SkeletonChartSection variant="trend" />
              </>
            ) : (
              dApplied && (
                <>
                  <section className={specStyles.specSection}>
                    <div className={specStyles.specCard}>
                      <div className={specStyles.specCardHeader}>
                        <span className={specStyles.specCardTitle}>
                          Daily Temperature Monitor
                        </span>
                        <span className={specStyles.specCardMeta}>
                          {specLoading ? "Loading…" : isReal ? "Real" : "Fake"}{" "}
                          · {fmtDate(dDate)}
                        </span>
                      </div>
                      <div className={specStyles.specCardProcess}>
                        <span className={specStyles.specProcessName}>
                          {dailySpec.process}
                        </span>
                        <span className={specStyles.specMachine}>
                          {dailySpec.machineNo} ·{" "}
                          {dShift === "ALL" ? "All Shifts" : `Shift ${dShift}`}
                        </span>
                      </div>
                      <div className={specStyles.specLimitsTable}>
                        {getTempSpecCells(
                          dailySpec,
                          dRecords.length > 0 ? dAvg : null,
                        ).map((c) => (
                          <div key={c.label} className={specStyles.specCell}>
                            <span className={specStyles.specCellLabel}>
                              {c.label}
                            </span>
                            <span
                              className={specStyles.specCellValue}
                              style={{ color: c.color }}
                            >
                              {c.value !== null
                                ? Number(c.value).toFixed(1)
                                : "---"}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className={specStyles.specCardFooter}>
                        <div className={specStyles.specSampling}>
                          <span className={specStyles.specSamplingLabel}>
                            Records:
                          </span>
                          <span className={specStyles.specSamplingValue}>
                            {dRecords.length} pts
                          </span>
                        </div>
                        <div className={specStyles.specUnitBadge}>
                          <span className={specStyles.specUnitLabel}>
                            Unit:
                          </span>
                          <span className={specStyles.specUnitValue}>
                            {dailySpec.unit}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className={specStyles.specCardSide}>
                      <div
                        className={`${specStyles.specCard} ${specStyles.specCardKpi} ${dNgCnt > 0 ? specStyles.kpiNotCap : specStyles.kpiCapable}`}
                        style={
                          {
                            "--kpi-bg":
                              dNgCnt > 0
                                ? "rgba(220,38,38,.06)"
                                : "rgba(5,150,105,.06)",
                          } as React.CSSProperties
                        }
                      >
                        <span className={specStyles.kpiLabel}>Avg Temp</span>
                        <span
                          className={specStyles.kpiValue}
                          style={{
                            fontSize: "1.5rem",
                            color: dNgCnt > 0 ? "#dc2626" : "#059669",
                          }}
                        >
                          {dRecords.length > 0 ? dAvg.toFixed(2) : "---"}
                        </span>
                        <span
                          className={specStyles.kpiSub}
                          style={{ color: dNgCnt > 0 ? "#dc2626" : "#059669" }}
                        >
                          {dailySpec.unit}
                        </span>
                      </div>
                      <div
                        className={`${specStyles.specCard} ${specStyles.specCardKpi} ${dNgCnt > 0 ? specStyles.kpiNotCap : specStyles.kpiCapable}`}
                        style={
                          {
                            "--kpi-bg":
                              dNgCnt > 0
                                ? "rgba(220,38,38,.06)"
                                : "rgba(5,150,105,.06)",
                          } as React.CSSProperties
                        }
                      >
                        <span className={specStyles.kpiLabel}>
                          {dNgCnt > 0 ? "NG" : "OK"}
                        </span>
                        <span
                          className={specStyles.kpiValue}
                          style={{ color: dNgCnt > 0 ? "#dc2626" : "#059669" }}
                        >
                          {dNgCnt > 0 ? dNgCnt : dOkCnt}
                        </span>
                        <span
                          className={specStyles.kpiSub}
                          style={{ color: dNgCnt > 0 ? "#dc2626" : "#059669" }}
                        >
                          {dNgCnt > 0 ? "Out of spec" : "All in spec"}
                        </span>
                      </div>
                    </div>
                  </section>

                  {dChartData.length > 0 && (
                    <section className={chartStyles.chartSection}>
                      <div className={chartStyles.chartSectionToolbar}>
                        <div className={chartStyles.chartSectionMeta}>
                          <span className={chartStyles.chartSectionTitle}>
                            Daily Temperature Chart
                          </span>
                          <span className={chartStyles.chartSectionSub}>
                            {dChartData.length} points · {fmtDate(dDate)} ·{" "}
                            {dShift === "ALL"
                              ? "All Shifts"
                              : `Shift ${dShift}`}
                          </span>
                        </div>
                      </div>
                      <div className={chartStyles.chartCard}>
                        <div className={chartStyles.chartHeader}>
                          <h3 className={chartStyles.chartTitle}>
                            Temperature Monitoring
                          </h3>
                          <div className={chartStyles.chartLegend}>
                            {[
                              { color: "#2563eb", label: "Shift A" },
                              { color: "#7c3aed", label: "Shift B" },
                              { color: "#0891b2", label: "Shift C" },
                            ].map((s, i) => (
                              <div
                                key={i}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 5,
                                }}
                              >
                                <span
                                  style={{
                                    width: 8,
                                    height: 8,
                                    borderRadius: "50%",
                                    background: s.color,
                                    flexShrink: 0,
                                  }}
                                />
                                <span
                                  style={{
                                    fontSize: 10,
                                    color: "var(--text-400)",
                                    fontFamily: "var(--font-sans)",
                                    fontWeight: 600,
                                  }}
                                >
                                  {s.label}
                                </span>
                              </div>
                            ))}
                            <div
                              style={{
                                width: 1,
                                height: 12,
                                background: "var(--border-subtle)",
                                margin: "0 4px",
                              }}
                            />
                            {[
                              {
                                color: colors.error,
                                label: `USL ${dailySpec.max} / LSL ${dailySpec.min} ${dailySpec.unit}`,
                                dash: true,
                              },
                              ...(dailySpec.ucl != null
                                ? [
                                    {
                                      color: colors.warning,
                                      label: `UCL ${dailySpec.ucl} / LCL ${dailySpec.lcl} ${dailySpec.unit}`,
                                      dash: true,
                                    },
                                  ]
                                : dailySpec.iMax != null
                                  ? [
                                      {
                                        color: colors.warning,
                                        label: `I-Max ${dailySpec.iMax} / I-Min ${dailySpec.iMin} ${dailySpec.unit}`,
                                        dash: true,
                                      },
                                    ]
                                  : []),
                              ...(dailySpec.cl != null
                                ? [
                                    {
                                      color: colors.cl,
                                      label: `CL ${dailySpec.cl} ${dailySpec.unit}`,
                                      dash: false,
                                    },
                                  ]
                                : []),
                            ].map((item, i) => (
                              <div
                                key={i}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 5,
                                }}
                              >
                                <span
                                  style={{
                                    display: "inline-block",
                                    width: 18,
                                    height: 0,
                                    borderTop: `2px ${item.dash ? "dashed" : "solid"} ${item.color}`,
                                    opacity: 0.9,
                                  }}
                                />
                                <span
                                  style={{
                                    fontSize: 10,
                                    color: "var(--text-400)",
                                    fontFamily: "var(--font-mono)",
                                    fontWeight: 600,
                                  }}
                                >
                                  {item.label}
                                </span>
                              </div>
                            ))}
                            <button
                              className={chartStyles.tableToggleBtn}
                              onClick={() => setShowDailyTable((p) => !p)}
                              aria-pressed={showDailyTable}
                            >
                              {showDailyTable ? "Chart" : "Table"}
                            </button>
                          </div>
                        </div>

                        {showDailyTable ? (
                          <div className={tableStyles.wrap}>
                            <div className={tableStyles.summary}>
                              <span className={tableStyles.summaryTotal}>
                                {dRecords.length} records
                              </span>
                              <span className={tableStyles.summarySep} />
                              {dOkCnt > 0 && (
                                <span
                                  className={`${tableStyles.summaryItem} ${tableStyles.summaryOk}`}
                                >
                                  <span
                                    className={tableStyles.summaryDot}
                                    style={{ background: "#059669" }}
                                  />
                                  {dOkCnt} OK
                                </span>
                              )}
                              {dNgCnt > 0 && (
                                <span
                                  className={`${tableStyles.summaryItem} ${tableStyles.summaryOoc}`}
                                >
                                  <span
                                    className={tableStyles.summaryDot}
                                    style={{ background: "#dc2626" }}
                                  />
                                  {dNgCnt} NG
                                </span>
                              )}
                              {isAdmin && (
                                <div style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: "auto" }}>
                                  <span className={tableStyles.hintCount}>
                                    {dRecords.length} rows
                                  </span>
                                  <button
                                    className={`${tableStyles.insertBtn} ${showDailyInsert ? tableStyles.insertBtnActive : ""}`}
                                    onClick={() => {
                                      setShowDailyInsert((p) => !p);
                                      setDailyInsertError(null);
                                    }}
                                    type="button"
                                  >
                                    {showDailyInsert ? "Cancel" : "Insert Row"}
                                  </button>
                                </div>
                              )}
                            </div>
                            <div className={tableStyles.scroll}>
                              <table
                                className={tableStyles.table}
                                style={{ tableLayout: "fixed", width: "100%" }}
                              >
                                <thead>
                                  <tr>
                                    <th
                                      className={tableStyles.th}
                                      style={{ width: 110 }}
                                    >
                                      Date
                                    </th>
                                    <th
                                      className={tableStyles.th}
                                      style={{ width: 80 }}
                                    >
                                      Time
                                    </th>
                                    <th
                                      className={tableStyles.th}
                                      style={{ width: 80 }}
                                    >
                                      Shift
                                    </th>
                                    <th
                                      className={`${tableStyles.th} ${tableStyles.thNum}`}
                                      style={{ width: 120 }}
                                    >
                                      Temp (°C)
                                    </th>
                                    <th
                                      className={tableStyles.th}
                                      style={{ width: 90 }}
                                    >
                                      Judge
                                    </th>
                                    <th
                                      className={tableStyles.th}
                                      style={{ width: 110 }}
                                    >
                                      MC No
                                    </th>
                                    {isAdmin && (
                                      <th
                                        className={tableStyles.th}
                                        style={{ width: 190 }}
                                      >
                                        Actions
                                      </th>
                                    )}
                                  </tr>
                                </thead>
                                <tbody>
                                  {dRecords.map((r, i) => {
                                    const shiftColor: Record<string, string> = {
                                      A: "#2563eb",
                                      B: "#7c3aed",
                                      C: "#0891b2",
                                    };
                                    return (
                                      <tr
                                        key={r.id}
                                        className={`${tableStyles.row} ${i % 2 === 1 ? tableStyles.rowEven : ""} ${r.judge === "NG" ? tableStyles.rowOoc : ""}`}
                                        onClick={() =>
                                          setConfirmDelDailyId(null)
                                        }
                                        onDoubleClick={() =>
                                          isAdmin && setEditDailyRecord(r)
                                        }
                                      >
                                        <td
                                          className={`${tableStyles.td} ${tableStyles.tdMono}`}
                                        >
                                          {fmtDate(r.date)}
                                        </td>
                                        <td
                                          className={`${tableStyles.td} ${tableStyles.tdMono}`}
                                        >
                                          {fmtTime(r.time)}
                                        </td>
                                        <td className={tableStyles.td}>
                                          <span
                                            style={{
                                              fontFamily: "var(--font-sans)",
                                              fontSize: "0.8125rem",
                                              fontWeight: 700,
                                              color: shiftColor[r.shift],
                                            }}
                                          >
                                            {r.shift}
                                          </span>
                                        </td>
                                        <td
                                          className={`${tableStyles.td} ${tableStyles.tdNum} ${tableStyles.tdMono} ${tableStyles.tdPrimary}`}
                                        >
                                          {r.temp.toFixed(2)}
                                        </td>
                                        <td className={tableStyles.td}>
                                          <span
                                            className={`${tableStyles.statusBadge} ${r.judge === "OK" ? tableStyles.status_ok : tableStyles.status_ooc}`}
                                          >
                                            <span
                                              className={tableStyles.statusDot}
                                              style={{
                                                background:
                                                  r.judge === "OK"
                                                    ? "#059669"
                                                    : "#dc2626",
                                              }}
                                            />
                                            {r.judge}
                                          </span>
                                        </td>
                                        <td
                                          className={`${tableStyles.td} ${tableStyles.tdMono}`}
                                        >
                                          {r.mcNo}
                                        </td>
                                        {isAdmin && (
                                          <td
                                            className={`${tableStyles.td} ${tableStyles.tdActions}`}
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                            <span
                                              className={
                                                tableStyles.tdActionsInner
                                              }
                                            >
                                              <button
                                                className={tableStyles.editBtn}
                                                onClick={() =>
                                                  setEditDailyRecord(r)
                                                }
                                                type="button"
                                              >
                                                Edit
                                              </button>
                                              <button
                                                className={`${tableStyles.deleteBtn} ${confirmDelDailyId === r.id ? tableStyles.deleteBtnConfirm : ""}`}
                                                onClick={() => {
                                                  if (
                                                    confirmDelDailyId !== r.id
                                                  ) {
                                                    setConfirmDelDailyId(r.id);
                                                    return;
                                                  }
                                                  setDRecords((prev) =>
                                                    prev.filter(
                                                      (x) => x.id !== r.id,
                                                    ),
                                                  );
                                                  setConfirmDelDailyId(null);
                                                }}
                                                type="button"
                                              >
                                                {confirmDelDailyId === r.id
                                                  ? "Confirm"
                                                  : "Delete"}
                                              </button>
                                              {confirmDelDailyId === r.id && (
                                                <button
                                                  className={
                                                    tableStyles.cancelBtn
                                                  }
                                                  onClick={() =>
                                                    setConfirmDelDailyId(null)
                                                  }
                                                  type="button"
                                                >
                                                  Cancel
                                                </button>
                                              )}
                                            </span>
                                          </td>
                                        )}
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                            {isAdmin && showDailyInsert && (
                              <div className={tableStyles.insertPanel}>
                                <div className={tableStyles.insertPanelHeader}>
                                  <span className={tableStyles.insertPanelTitle}>
                                    + New Daily Record
                                  </span>
                                  {dailyInsertError && (
                                    <span className={tableStyles.insertPanelError}>
                                      {dailyInsertError}
                                    </span>
                                  )}
                                </div>
                                <div className={tableStyles.insertPanelFields}>
                                  <div className={tableStyles.insertField} style={{ width: 148, flex: "none" }}>
                                    <label className={tableStyles.insertLabel}>Date</label>
                                    <DateInput value={dailyDraft.date} onChange={(v) => setDailyDraft((p) => ({ ...p, date: v }))} />
                                  </div>
                                  <div className={tableStyles.insertField} style={{ width: 112, flex: "none" }}>
                                    <label className={tableStyles.insertLabel}>Time</label>
                                    <TimeInput value={dailyDraft.time} onChange={(v) => setDailyDraft((p) => ({ ...p, time: v }))} />
                                  </div>
                                  <div className={tableStyles.insertField} style={{ width: 56, flex: "none" }}>
                                    <label className={tableStyles.insertLabel}>Shift</label>
                                    <div className={tableStyles.insertShiftDerived} title="Auto-derived from time" style={{ color: derivedDailyShift ? (derivedDailyShift === "A" ? "#2563eb" : derivedDailyShift === "B" ? "#7c3aed" : "#0891b2") : "var(--text-300)" }}>{derivedDailyShift || "—"}</div>
                                  </div>
                                  <div className={tableStyles.insertField} style={{ width: 120, flex: "none" }}>
                                    <label className={tableStyles.insertLabel}>Temp ({dailySpec.unit})</label>
                                    <input type="number" step="0.01" placeholder="0.00" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={dailyDraft.temp} onChange={(e) => setDailyDraft((p) => ({ ...p, temp: e.target.value }))} />
                                  </div>
                                  <div className={tableStyles.insertField} style={{ flex: "1 1 auto", minWidth: 120, justifyContent: "flex-end" }}>
                                    <label className={tableStyles.insertLabel}>&nbsp;</label>
                                    <div style={{ display: "flex", gap: 6 }}>
                                      <button className={tableStyles.clearInsertBtn} onClick={() => { setDailyDraft({ date: "", time: "", temp: "" }); setDailyInsertError(null); }} disabled={dailyInserting} type="button">Clear</button>
                                      <button className={tableStyles.saveInsertBtn} onClick={handleDailyInsert} disabled={dailyInserting || !dailyDraftValid} type="button">{dailyInserting ? "Saving..." : "Save"}</button>
                                    </div>
                                  </div>
                                </div>
                                <div className={tableStyles.shiftLegend}>
                                  <span style={{ color: "#2563eb" }}>● A 07:00-15:09</span>
                                  <span style={{ color: "#7c3aed" }}>● B 15:10-22:59</span>
                                  <span style={{ color: "#0891b2" }}>● C 23:00-06:59</span>
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className={chartStyles.chartWrap}>
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart
                                data={dChartData}
                                margin={{
                                  top: 16,
                                  right: 24,
                                  left: 0,
                                  bottom: 40,
                                }}
                              >
                                <defs>
                                  <linearGradient
                                    id="ovenDailyGrad"
                                    x1="0"
                                    y1="0"
                                    x2="0"
                                    y2="1"
                                  >
                                    <stop
                                      offset="0%"
                                      stopColor={colors.accent}
                                      stopOpacity={0.12}
                                    />
                                    <stop
                                      offset="100%"
                                      stopColor={colors.accent}
                                      stopOpacity={0}
                                    />
                                  </linearGradient>
                                </defs>
                                <CartesianGrid
                                  stroke={colors.grid}
                                  vertical={false}
                                />
                                <XAxis
                                  dataKey="label"
                                  stroke={colors.axis}
                                  tick={{
                                    fontSize: 9,
                                    dy: 8,
                                    fill: colors.axis,
                                  }}
                                  tickLine={false}
                                  axisLine={{
                                    stroke: colors.axis,
                                    strokeOpacity: 0.4,
                                  }}
                                  interval={dTickInterval}
                                  height={40}
                                />
                                <YAxis
                                  domain={dDomain}
                                  ticks={dTicks}
                                  interval={0}
                                  tick={{ fontSize: 11, fill: colors.axis }}
                                  tickLine={false}
                                  axisLine={false}
                                  tickFormatter={(v: number) => v.toFixed(1)}
                                  width={56}
                                />
                                <ReferenceLine
                                  y={dailySpec.max}
                                  stroke={colors.error}
                                  strokeDasharray="7 4"
                                  strokeWidth={1.5}
                                  strokeOpacity={0.85}
                                />
                                <ReferenceLine
                                  y={dailySpec.min}
                                  stroke={colors.error}
                                  strokeDasharray="7 4"
                                  strokeWidth={1.5}
                                  strokeOpacity={0.85}
                                />
                                {dailySpec.ucl != null && (
                                  <ReferenceLine
                                    y={dailySpec.ucl}
                                    stroke={colors.warning}
                                    strokeDasharray="5 3"
                                    strokeWidth={1.2}
                                    strokeOpacity={0.85}
                                  />
                                )}
                                {dailySpec.lcl != null && (
                                  <ReferenceLine
                                    y={dailySpec.lcl}
                                    stroke={colors.warning}
                                    strokeDasharray="5 3"
                                    strokeWidth={1.2}
                                    strokeOpacity={0.85}
                                  />
                                )}
                                {/* เพิ่มหลัง ReferenceLine ucl/lcl ใน Daily chart */}
                                {dailySpec.ucl == null &&
                                  dailySpec.iMax != null && (
                                    <ReferenceLine
                                      y={dailySpec.iMax}
                                      stroke={colors.warning}
                                      strokeDasharray="5 3"
                                      strokeWidth={1.2}
                                      strokeOpacity={0.85}
                                    />
                                  )}
                                {dailySpec.ucl == null &&
                                  dailySpec.iMin != null && (
                                    <ReferenceLine
                                      y={dailySpec.iMin}
                                      stroke={colors.warning}
                                      strokeDasharray="5 3"
                                      strokeWidth={1.2}
                                      strokeOpacity={0.85}
                                    />
                                  )}
                                {dailySpec.cl != null && (
                                  <ReferenceLine
                                    y={dailySpec.cl}
                                    stroke={colors.cl}
                                    strokeWidth={1.5}
                                    strokeOpacity={0.6}
                                  />
                                )}
                                <Tooltip
                                  content={<DailyTooltip />}
                                  cursor={{
                                    stroke: colors.axis,
                                    strokeWidth: 1,
                                    strokeDasharray: "4 2",
                                    opacity: 0.5,
                                  }}
                                />
                                <Area
                                  type="monotone"
                                  dataKey="temp"
                                  stroke="none"
                                  fill="url(#ovenDailyGrad)"
                                  dot={false}
                                  activeDot={false}
                                  legendType="none"
                                  isAnimationActive={false}
                                />
                                <Line
                                  type="monotone"
                                  dataKey="temp"
                                  stroke={colors.accent}
                                  strokeWidth={1.5}
                                  strokeOpacity={0.9}
                                  dot={(p: {
                                    cx?: number;
                                    cy?: number;
                                    payload?: DailyDotPayload;
                                  }) => (
                                    <DailyDot
                                      key={`d-${p.payload?.time}`}
                                      cx={p.cx}
                                      cy={p.cy}
                                      judge={
                                        (p.payload?.judge ?? "OK") as
                                          | "OK"
                                          | "NG"
                                      }
                                      shift={p.payload?.shift ?? "A"}
                                      isAdmin={isAdmin}
                                      onClick={() => {
                                        const rec = dRecords.find(
                                          (r) => r.id === p.payload?.id,
                                        );
                                        if (rec) setEditDailyRecord(rec);
                                      }}
                                    />
                                  )}
                                  activeDot={false}
                                  isAnimationActive={false}
                                />
                              </LineChart>
                            </ResponsiveContainer>
                          </div>
                        )}
                      </div>
                    </section>
                  )}
                  {dApplied && dChartData.length === 0 && !dLoading && (
                    <div className={layoutStyles.emptyState}>
                      <p>
                        No records found for {fmtDate(dDate)}
                        {dShift !== "ALL" ? ` Shift ${dShift}` : ""}
                      </p>
                    </div>
                  )}
                </>
              )
            )}
          </>
        )}
      </main>
      {editDailyRecord && (
        <TempEditModal
          record={{
            id: editDailyRecord.id,
            date: editDailyRecord.date,
            time: editDailyRecord.time,
            temp: editDailyRecord.temp,
            judgement: editDailyRecord.judge, // map judge → judgement
            shift: editDailyRecord.shift, // shift มีอยู่แล้วใน TempRecord
          }}
          spec={dailySpec}
          process="Oven"
          onClose={() => setEditDailyRecord(null)}
          onSaved={(updated) => {
            setDRecords((prev) =>
              prev.map((r) =>
                r.id === updated.id
                  ? { ...r, temp: updated.temp, judge: updated.judgement } // map judgement → judge
                  : r,
              ),
            );
            setEditDailyRecord(null);
          }}
          onDelete={(id) => {
            setDRecords((prev) => prev.filter((r) => r.id !== id));
            setEditDailyRecord(null);
          }}
        />
      )}

      {showSettings && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "var(--surface-0)",
          }}
        >
          <SettingOfflinePage process="Oven" onBack={handleSettingsBack} />
        </div>
      )}

      {editRecord && (
        <TempEditModal
          record={editRecord}
          spec={trendSpec}
          process="Oven" // ← เพิ่ม
          onClose={() => setEditRecord(null)}
          onSaved={handleSaved}
          onDelete={(id) => {
            setTRecords((prev) => prev.filter((r) => r.id !== id));
            setEditRecord(null);
          }}
        />
      )}
    </div>
  );
}
