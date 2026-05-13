// oven/useOvenPage.ts — Business logic hook
import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "@/app/context/ThemeContext";
import {
  getTempStatus,
  type TempRecord,
  type TempSpec,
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
  fmtTime,
  formatChartLabel,
  readParam,
  syncUrl,
  getLast12Months,
  parseThaiDateTime
} from "@/app/lib/offlineUtils";
import { useOfflineSpec } from "@/app/lib/useOfflineSpec";
import { useOfflineData } from "@/app/lib/useOfflineData";
import { insertOfflineRow, deleteOfflineRow } from "@/app/lib/api";
import config from "@/config";
import { exportOvenExcel } from "./exportExcel";
import { EMPTY_DRAFT, type TabMode, type InsertDraft } from "./types";

export function useOvenPage() {
  const router = useRouter();
  const { theme } = useTheme();
  const colors = useChartColors(theme);

  // ── useState ──────────────────────────────────────────────────────────
  const [role, setRole] = useState("");
  const [user, setUser] = useState("");
  const [ready, setReady] = useState(false);
  const [isReal, setIsReal] = useState(false);
  const [realError, setRealError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [editRecord, setEditRecord] = useState<TempRecord | null>(null);
  const [showInsert, setShowInsert] = useState(false);
  const [draft, setDraft] = useState<InsertDraft>(EMPTY_DRAFT);
  const [inserting, setInserting] = useState(false);
  const [insertError, setInsertError] = useState<string | null>(null);
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null);
  const [confirmDelDailyId, setConfirmDelDailyId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [showTTable, setShowTTable] = useState(false);
  const [tApplied, setTApplied] = useState(false);
  const [tLoading, setTLoading] = useState(false);
  const [tRecords, setTRecords] = useState<TempRecord[]>([]);

  const [showDailyTable, setShowDailyTable] = useState(false);
  const [dApplied, setDApplied] = useState(false);
  const [dLoading, setDLoading] = useState(false);
  const [dRecords, setDRecords] = useState<RefrigDailyRecord[]>([]);

  const [showDailyInsert, setShowDailyInsert] = useState(false);
  const [dailyDraft, setDailyDraft] = useState({ date: "", time: "", temp: "", lotMO: "" });
  const [dailyInserting, setDailyInserting] = useState(false);
  const [dailyInsertError, setDailyInsertError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const hasAutoApplied = useRef(false);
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
  const [tYear, setTYear] = useState<string>(() => readParam("tYear", ""));
  const [tMonth, setTMonth] = useState<string>(() => readParam("tMonth"));
  const [tMachineNo, setTMachineNo] = useState<string>(() =>
    readParam("tMachineNo"),
  );
  const [dDate, setDDate] = useState<string>(() => readParam("dDate"));
  const [dShift, setDShift] = useState<DailyShift | "ALL">(
    () => readParam("dShift", "") as DailyShift | "ALL",
  );
  const [dMachineNo, setDMachineNo] = useState<string>(() =>
    readParam("dMachineNo"),
  );

  const [editDailyRecord, setEditDailyRecord] = useState<RefrigDailyRecord | null>(null);

  // ── custom hooks ──────────────────────────────────────────────────────
  const isAdmin = role === "admin" || role === "supervisor";
  const {
    findSpec,
    loading: specLoading,
    refetchSpec,
    specs,
    filteredSpecs,
    typeOptions,
    modelOptions,
    selectedTypeId,
    setSelectedTypeId,
    selectedModel,
    setSelectedModel,
    fullModelId,
  } = useOfflineSpec("Oven");
  const { fetchData } = useOfflineData();

  // ── useMemo ───────────────────────────────────────────────────────────
  const availableYears = useMemo(() => {
    const cur = new Date().getFullYear();
    return [cur, cur - 1, cur - 2].map((y) => ({
      value: String(y),
      label: String(y),
    }));
  }, []);

  const availMonths = useMemo(
    () => getLast12Months().filter((m) => m.startsWith(tYear)),
    [tYear],
  );

  const trendSpec = useMemo((): TempSpec => {
    const found = findSpec(tMachineNo);
    // ✅ เหมือนกัน
    const computedCl = found?.CL ?? (
      found?.I_Max != null && found?.I_Min != null
        ? (found.I_Max + found.I_Min) / 2
        : null
    );
    return {
      process: (found?.ProcessName ?? "Oven") as OfflineProcess,
      machineNo: tMachineNo ?? "",
      model: found?.ModelCoreName ?? "",
      max: found?.MaxVal ?? 0,
      ucl: found?.UCL ?? null,
      cl: computedCl, // ✅
      lcl: found?.LCL ?? null,
      min: found?.MinVal ?? 0,
      processId: found?.ProcessID ?? 0,
      unit: found?.Unit ?? "°C",
      iMax: found?.I_Max ?? null,
      iCl: found?.I_CL ?? null,   // ← เพิ่ม
      iMin: found?.I_Min ?? null,
      mrMax: found?.MR_Max ?? null,
      mrCl: found?.MR_CL ?? null,  // ← เพิ่ม
      mrMin: found?.MR_Min ?? null,
      rUcl: found?.R_UCL ?? null,
      rCl: found?.R_CL ?? null,
      rLcl: found?.R_LCL ?? null,
    };
  }, [findSpec, tMachineNo]);

  const dailySpec = useMemo((): TempSpec => {
    const found = findSpec(dMachineNo);
    // ✅ ถ้าไม่มี CL ใน DB ให้คำนวณจาก (I-Max + I-Min) / 2
    const computedCl = found?.CL ?? (
      found?.I_Max != null && found?.I_Min != null
        ? (found.I_Max + found.I_Min) / 2
        : null
    );
    return {
      process: (found?.ProcessName ?? "Oven") as OfflineProcess,
      machineNo: dMachineNo ?? "",
      model: found?.ModelCoreName ?? "",
      max: found?.MaxVal ?? 0,
      ucl: found?.UCL ?? null,
      cl: computedCl, // ✅
      lcl: found?.LCL ?? null,
      min: found?.MinVal ?? 0,
      processId: found?.ProcessID ?? 0,
      unit: found?.Unit ?? "°C",
      iMax: found?.I_Max ?? null,
      iCl: found?.I_CL ?? null,   // ← เพิ่ม
      iMin: found?.I_Min ?? null,
      mrMax: found?.MR_Max ?? null,
      mrCl: found?.MR_CL ?? null,  // ← เพิ่ม
      mrMin: found?.MR_Min ?? null,
      rUcl: found?.R_UCL ?? null,
      rCl: found?.R_CL ?? null,
      rLcl: found?.R_LCL ?? null,
    };
  }, [findSpec, dMachineNo]);

  // ── machineOptions จาก hook โดยตรง ไม่ต้อง filter ตาม model ──────────────
  const machineOptions = useMemo(
    () => specs.map((s) => ({ value: s.Machine, label: s.Machine })),
    [specs],
  )

  const showTrendSkeleton = tLoading || !tApplied;
  const showDailySkeleton = dLoading || !dApplied;

  const draftTempParsed = parseFloat(draft.temp);
  const isTrendNP = draft.lotMO.trim().toUpperCase() === "NP";
  const draftValid =
    Boolean(draft.date) &&
    Boolean(draft.time) &&
    (isTrendNP || (draft.lotMO.trim().length > 0 && Number.isFinite(draftTempParsed)));
  const draftStatus = Number.isFinite(draftTempParsed)
    ? getTempStatus(draftTempParsed, trendSpec)
    : null;
  const derivedShiftVal = useMemo(() => deriveShift(draft.time), [draft.time]);

  const dailyDraftTempParsed = parseFloat(dailyDraft.temp);
  const isDailyNP = dailyDraft.lotMO.trim().toUpperCase() === "NP";
  const dailyDraftValid =
    Boolean(dailyDraft.date) &&
    Boolean(dailyDraft.time) &&
    (isDailyNP || (dailyDraft.lotMO.trim().length > 0 && Number.isFinite(dailyDraftTempParsed)));
  const derivedDailyShift = useMemo(() => deriveShift(dailyDraft.time), [dailyDraft.time]);
  const dailyDraftStatus = Number.isFinite(dailyDraftTempParsed)
    ? getTempStatus(dailyDraftTempParsed, dailySpec)
    : null;
  const dailyDraftJudge = dailyDraftStatus ? (dailyDraftStatus === "ooc" ? "NG" : "OK") : null;

  // ── Auth ──────────────────────────────────────────────────────────────
  useEffect(() => {
    const storedRole = sessionStorage.getItem("spc_role") ?? "";
    const storedUser = sessionStorage.getItem("spc_user") ?? "";
    if (!storedRole) { router.replace("/login"); return; }
    setRole(storedRole);
    setUser(storedUser);
    setReady(true);
  }, [router]);

  // ── URL sync ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!ready) return;
    syncUrl({
      tab,
      tYear,
      tMonth,
      tMachineNo,
      dDate,
      dShift: dShift && dShift !== "ALL" ? dShift : undefined,
      dMachineNo,
      tApplied: tApplied ? "true" : undefined,
      dApplied: dApplied ? "true" : undefined,
    });
    // WHY: ลบ typeId และ model ออก เพราะ Oven ไม่มี Type/Model filter
  }, [tab, tYear, tMonth, tMachineNo, dDate, dShift, dMachineNo, tApplied, dApplied, ready]);

  useEffect(() => {
    if (!hasMountedRef.current) return;
    setTApplied(false); setTRecords([]);
  }, [tMonth]);

  useEffect(() => {
    if (!hasMountedRef.current) return;
    setDApplied(false); setDRecords([]);
  }, [dDate, dShift]);

  useEffect(() => { hasMountedRef.current = true; }, []);

  useEffect(() => {
    if (!ready || !specs.length || !tMachineNo) return;
    if (tab === "trend" && tApplied) handleTrendApply();
    if (tab === "daily" && dApplied) handleDailyApply();
  }, [isReal]);

  // ── Apply ─────────────────────────────────────────────────────────────
  const handleTrendApply = useCallback(async () => {
    if (!tMonth) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setTLoading(true);
    setRealError(null);
    try {
      const found = findSpec(tMachineNo);
      if (!found?.SpecOfflineID) throw new Error("ไม่พบ SpecOfflineID สำหรับเครื่องนี้");

      // ✅ build specSnapshot ตอนนี้เลย
      const specSnapshot: TempSpec = {
        process: (found.ProcessName ?? "Oven") as OfflineProcess,
        machineNo: tMachineNo ?? "",
        model: found.ModelCoreName ?? "",
        processId: found.ProcessID ?? 0,
        max: found.MaxVal ?? 0,
        ucl: found.UCL ?? null,
        cl: found.CL ?? null,
        lcl: found.LCL ?? null,
        min: found.MinVal ?? 0,
        unit: found.Unit ?? "°C",
        iMax: found.I_Max ?? null,
        iCl: found.I_CL ?? null,
        iMin: found.I_Min ?? null,
        mrMax: found.MR_Max ?? null,
        mrCl: found.MR_CL ?? null,
        mrMin: found.MR_Min ?? null,
        rUcl: found.R_UCL ?? null,
        rCl: found.R_CL ?? null,
        rLcl: found.R_LCL ?? null,
      };

      const [y, m] = tMonth.split("-");
      const rows = await fetchData(
        { process: "Oven", specId: found.SpecOfflineID, monthlyOrDaily: "Monthly", month: Number(m), year: Number(y), useReal: isReal, fullModelId: found.FullModelID ?? fullModelId ?? undefined },
        ctrl.signal,
      );
      const mapped: TempRecord[] = rows
      .filter((row) => row.avg !== null
        || (row.lotMO ?? '').trim().toUpperCase() === 'NP')  // ← เพิ่ม
      .map((row) => {
        const raw = String(row.dateTime);
        const { date, time } = parseThaiDateTime(raw);
        const temp = row.avg as number;
        const status = getTempStatus(temp, specSnapshot);
        return {
          id: row.id,
          date, time,
          shift: (row.shift ?? "A") as "A" | "B" | "C",
          temp,
          judgement: (status === "ooc" ? "NG" : "OK") as TempJudgement,
          lotMO: row.lotMO ?? null,
        };
      })
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
      setTRecords(mapped);
      setTApplied(true);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setRealError(e instanceof Error ? e.message : "Failed");
    } finally { setTLoading(false); }
  }, [tMonth, tMachineNo, isReal, findSpec, fetchData]); // ✅ ตัด trendSpec ออก


  const handleDailyApply = useCallback(async () => {
    if (!dDate || !dMachineNo) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setDLoading(true);
    setRealError(null);
    try {
      const found = findSpec(dMachineNo);
      if (!found?.SpecOfflineID) throw new Error("ไม่พบ SpecOfflineID สำหรับเครื่องนี้");

      // ✅ build specSnapshot
      const specSnapshot: TempSpec = {
        process: (found.ProcessName ?? "Oven") as OfflineProcess,
        machineNo: dMachineNo ?? "",
        model: found.ModelCoreName ?? "",
        processId: found.ProcessID ?? 0,
        max: found.MaxVal ?? 0,
        ucl: found.UCL ?? null,
        cl: found.CL ?? null,
        lcl: found.LCL ?? null,
        min: found.MinVal ?? 0,
        unit: found.Unit ?? "°C",
        iMax: found.I_Max ?? null,
        iCl: found.I_CL ?? null,
        iMin: found.I_Min ?? null,
        mrMax: found.MR_Max ?? null,
        mrCl: found.MR_CL ?? null,
        mrMin: found.MR_Min ?? null,
        rUcl: found.R_UCL ?? null,
        rCl: found.R_CL ?? null,
        rLcl: found.R_LCL ?? null,
      };

      const rows = await fetchData(
        { process: "Oven", specId: found.SpecOfflineID, monthlyOrDaily: "Daily", startDate: dDate, endDate: dDate, shift: dShift && dShift !== "ALL" ? dShift : undefined, useReal: isReal, fullModelId: found.FullModelID ?? fullModelId ?? undefined },
        ctrl.signal,
      );
      const mapped: RefrigDailyRecord[] = rows
      .filter((row) => row.avg !== null
        || (row.lotMO ?? '').trim().toUpperCase() === 'NP')  // ← เพิ่ม
      .map((row, index) => {
        const raw = String(row.dateTime);
        const { date, time } = parseThaiDateTime(raw);
        const temp = row.avg !== null ? Number(row.avg) : null;
        const status = temp !== null ? getTempStatus(temp, specSnapshot) : ((row.lotMO ?? '').trim().toUpperCase() === 'NP' ? 'ok' : 'ooc');
        return {
          id: row.id ?? index + 1,
          date, time,
          shift: (row.shift ?? "A") as DailyShift,
          temp: temp ?? 0,
          judge: (status === "ooc" ? "NG" : "OK") as "OK" | "NG",
          mcNo: dMachineNo,
          lotMO: row.lotMO ?? null,
        };
      })
        .sort((a, b) => a.time.localeCompare(b.time));
      setDRecords(mapped);
      setDApplied(true);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setRealError(e instanceof Error ? e.message : "Failed");
    } finally { setDLoading(false); }
  }, [dDate, dShift, dMachineNo, isReal, findSpec, fetchData]); // ✅ ไม่มี dailySpec

  // Auto-apply
  useEffect(() => {
    if (!ready || specs.length === 0) return;
    if (!hasAutoApplied.current) {
      if (tab === "trend" && tMachineNo && initialUrlHadTAppliedRef.current) {
        hasAutoApplied.current = true;
        handleTrendApply();
      } else if (tab === "daily" && dMachineNo && initialUrlHadDAppliedRef.current) {
        hasAutoApplied.current = true;
        handleDailyApply();
      }
    }
  }, [ready, specs, tMachineNo, dMachineNo, handleTrendApply, handleDailyApply, tab]);

  const handleSettingsBack = useCallback(() => { setShowSettings(false); refetchSpec(); }, [refetchSpec]);

  const handleLogout = useCallback(async () => {
    try { await fetch(`${config.apiServer}/api/auth/logout`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" } }); }
    catch { /* ignore */ }
    finally { sessionStorage.clear(); router.replace("/login"); }
  }, [router]);

  // ── CRUD ──────────────────────────────────────────────────────────────
  const handleSaved = useCallback((updated: TempRecord) => {
    setTRecords((prev) =>
      prev
        .map((r) => (r.id === updated.id ? updated : r))
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
    );
    setEditRecord(null);
  }, []);

  const handleDeleteRow = useCallback(async (id: number) => {
    if (isReal) return
    if (confirmDelId !== id) { setConfirmDelId(id); return; }
    setDeletingId(id); setConfirmDelId(null);
    try {
      await deleteOfflineRow(id);
      setTRecords((prev) => prev.filter((r) => r.id !== id));
    }
    catch (e) { console.error("Delete failed:", e); }
    finally { setDeletingId(null); }
  }, [confirmDelId, isReal]);


  const handleDailyDeleteRow = useCallback(async (id: number) => {
    if (isReal) return
    if (confirmDelDailyId !== id) { setConfirmDelDailyId(id); return; }
    setDeletingId(id); setConfirmDelDailyId(null);
    try {
      await deleteOfflineRow(id);
      setDRecords((prev) => prev.filter((r) => r.id !== id));
    }
    catch (e) { console.error("Delete failed:", e); }
    finally { setDeletingId(null); }
  }, [confirmDelDailyId, isReal]);

  const handleInsert = useCallback(async () => {
    if (!draftValid || isReal) return;
    setInserting(true); setInsertError(null);
    try {
      const found = findSpec(tMachineNo);
      if (!found?.SpecOfflineID) throw new Error("ไม่พบ SpecOfflineID สำหรับเครื่องนี้");

      const resolvedFullModelId = found.FullModelID ?? fullModelId ?? null;

      console.log('[DEBUG] Oven insert - Machine:', found.Machine, 'ProcessID:', found.ProcessID);
      await insertOfflineRow({
        process: "Oven",
        specId: found.SpecOfflineID,
        processId: found.ProcessID,
        dateTime: `${draft.date}T${draft.time}:00`,
        lotMO: draft.lotMO.trim().toUpperCase(),
        avg: Number.isFinite(draftTempParsed) ? draftTempParsed : undefined,
        shift: derivedShiftVal || 'A',
        fullModelId: resolvedFullModelId ?? undefined,  // ← เพิ่ม
      });
      setDraft(EMPTY_DRAFT); setShowInsert(false);
      await handleTrendApply();
    } catch (e) { setInsertError(e instanceof Error ? e.message : "Insert failed"); }
    finally { setInserting(false); }
  }, [draftValid, draft, draftTempParsed, derivedShiftVal, findSpec, tMachineNo, handleTrendApply, fullModelId]);

  const handleDotClick = useCallback((id: number) => {
    if (!isAdmin || isReal) return
    const rec = tRecords.find((r) => r.id === id);
    if (rec) setEditRecord(rec);
  }, [isAdmin, isReal, tRecords]);

  const handleDailyInsert = useCallback(async () => {
    if (!dailyDraftValid || isReal) return;
    setDailyInserting(true); setDailyInsertError(null);
    try {
      const found = findSpec(dMachineNo);
      if (!found?.SpecOfflineID) throw new Error("ไม่พบ SpecOfflineID สำหรับเครื่องนี้");

      const resolvedFullModelId = found.FullModelID ?? fullModelId ?? null;

      console.log('[DEBUG] Oven insert - Machine:', found.Machine, 'ProcessID:', found.ProcessID);
      await insertOfflineRow({
        process: "Oven",
        specId: found.SpecOfflineID,
        processId: found.ProcessID,
        dateTime: `${dailyDraft.date}T${dailyDraft.time}:00`,
        shift: derivedDailyShift || "A",
        avg: Number.isFinite(dailyDraftTempParsed) ? dailyDraftTempParsed : undefined,
        lotMO: dailyDraft.lotMO || undefined,
        fullModelId: resolvedFullModelId ?? undefined,  // ← เพิ่ม
      });
      setDailyDraft({ date: "", time: "", temp: "", lotMO: "" }); setShowDailyInsert(false);
      await handleDailyApply();
    } catch (e) { setDailyInsertError(e instanceof Error ? e.message : "Insert failed"); }
    finally { setDailyInserting(false); }
  }, [dailyDraftValid, dailyDraft, dailyDraftTempParsed, derivedDailyShift, findSpec, dMachineNo, handleDailyApply, fullModelId]);

  const handleExport = useCallback(async () => {
    if (!tRecords.length) return;
    setExporting(true);
    try { await exportOvenExcel(tRecords, trendSpec, tMonth); }
    catch (e) { console.error("Export failed:", e); }
    finally { setExporting(false); }
  }, [tRecords, trendSpec, tMonth]);

  // ── Derived ───────────────────────────────────────────────────────────
  const tTableData = useMemo(() =>
    tRecords.map((r) => ({
      label: formatChartLabel(r.date, r.time), temp: r.temp,
      status: trendSpec ? getTempStatus(r.temp, trendSpec) : "ok", rawDate: r.date, rawTime: r.time, id: r.id,
      lotMO: r.lotMO ?? null,
    })), [tRecords, trendSpec]);

  // WHY: filter NP ออกจากกราฟ แต่ยังแสดงในตาราง
  // ถ้าทุก record เป็น NP → inject phantom point ที่ CL เพื่อให้ ReferenceLine ยังแสดง
  const tChartData = useMemo(() => {
    const filtered = tTableData.filter(r => (r.lotMO ?? '').trim().toUpperCase() !== 'NP');
    if (filtered.length === 0 && tTableData.length > 0 && trendSpec) {
      const cl = trendSpec.cl ?? (
        (trendSpec.iMax != null && trendSpec.iMin != null)
          ? (trendSpec.iMax! + trendSpec.iMin!) / 2
          : (trendSpec.max + trendSpec.min) / 2
      );
      return [{ label: '', temp: cl, status: 'ok' as const, rawDate: '', rawTime: '', id: 0, lotMO: null }];
    }
    return filtered;
  }, [tTableData, trendSpec])

  const tDomain = useMemo((): [number, number] => {
    if (!trendSpec) return [0, 100];
    const specMin = trendSpec.min; const specMax = trendSpec.max;
    const range = Math.abs(specMax - specMin) || 10; const pad = range * 0.15;
    const allVals = [specMin, specMax, trendSpec.ucl, trendSpec.lcl, trendSpec.cl, ...tChartData.map((d) => d.temp)]
      .filter((v): v is number => v !== null && v !== undefined);
    const mn = Math.min(...allVals); const mx = Math.max(...allVals);
    return [Math.floor((mn - pad) * 10) / 10, Math.ceil((mx + pad) * 10) / 10];
  }, [tChartData, trendSpec]);

  const tTicks = useMemo(() => {
    if (!trendSpec) return [];
    const vals = [trendSpec.max, trendSpec.min, trendSpec.ucl, trendSpec.lcl, trendSpec.cl,
    trendSpec.ucl == null ? trendSpec.iMax : null,
    trendSpec.ucl == null ? trendSpec.iMin : null,
    ].filter((v): v is number => v !== null && v !== undefined);
    return [...new Set(vals)].sort((a, b) => a - b);
  }, [trendSpec]);

  const dTableData = useMemo(() =>
    dRecords.map((r) => ({
      label: fmtTime(r.time),
      temp: r.temp,
      time: r.time,
      date: r.date,
      shift: r.shift,
      judge: r.judge,
      id: r.id,
      status: dailySpec ? getTempStatus(r.temp, dailySpec) : "ok",
      lotMO: r.lotMO ?? null,  // ← เพิ่ม
    })), [dRecords, dailySpec]);

  // WHY: filter NP ออกจากกราฟ แต่ยังแสดงในตาราง
  // ถ้าทุก record เป็น NP → inject phantom point ที่ CL เพื่อให้ ReferenceLine ยังแสดง
  const dChartData = useMemo(() => {
    const filtered = dTableData.filter(r => (r.lotMO ?? '').trim().toUpperCase() !== 'NP');
    if (filtered.length === 0 && dTableData.length > 0 && dailySpec) {
      const cl = dailySpec.cl ?? (
        (dailySpec.iMax != null && dailySpec.iMin != null)
          ? (dailySpec.iMax! + dailySpec.iMin!) / 2
          : (dailySpec.max + dailySpec.min) / 2
      );
      return [{ label: '', temp: cl, status: 'ok' as const, time: '', shift: 'A' as const, judge: 'OK' as const, id: 0, lotMO: null }];
    }
    return filtered;
  }, [dTableData, dailySpec])

  const dDomain = useMemo((): [number, number] => {
    if (!dailySpec) return [0, 100];
    const specMin = dailySpec.min; const specMax = dailySpec.max;
    const range = Math.abs(specMax - specMin) || 10; const pad = range * 0.15;
    const allVals = [specMin, specMax, dailySpec.ucl, dailySpec.lcl, dailySpec.cl, dailySpec.iMax, dailySpec.iMin, ...dChartData.map((d) => d.temp)]
      .filter((v): v is number => v !== null && v !== undefined);
    if (allVals.length === 0) return [0, 1];
    const mn = Math.min(...allVals); const mx = Math.max(...allVals);
    return [Math.floor((mn - pad) * 10) / 10, Math.ceil((mx + pad) * 10) / 10];
  }, [dChartData, dailySpec]);

  const dTicks = useMemo(() => {
    if (!dailySpec) return [];
    const vals = [dailySpec.max, dailySpec.min, dailySpec.ucl, dailySpec.lcl, dailySpec.cl,
    dailySpec.ucl == null ? dailySpec.iMax : null,
    dailySpec.ucl == null ? dailySpec.iMin : null,
    ].filter((v): v is number => v !== null && v !== undefined);
    return [...new Set(vals)].sort((a, b) => a - b);
  }, [dailySpec]);

  const tTickInterval = tChartData.length > 20 ? Math.ceil(tChartData.length / 20) - 1 : 0;
  const dTickInterval = dChartData.length > 30 ? Math.ceil(dChartData.length / 24) - 1 : 0;
  const tCountOk = tRecords.filter((r) => trendSpec ? getTempStatus(r.temp, trendSpec) === "ok" : true).length;
  const tCountWarn = tRecords.filter((r) => trendSpec ? getTempStatus(r.temp, trendSpec) === "warn" : false).length;
  const tCountOoc = tRecords.filter((r) => trendSpec ? getTempStatus(r.temp, trendSpec) === "ooc" : false).length;
  const dAvg = useMemo(() => getAvgTemp(dRecords), [dRecords]);
  const dOkCnt = dRecords.filter((r) => r.judge === "OK").length;
  const dNgCnt = dRecords.filter((r) => r.judge === "NG").length;
  const dWarnCnt = dRecords.filter((r) => dailySpec ? getTempStatus(r.temp, dailySpec) === "warn" : false).length;
  const initials = user ? user.slice(0, 2).toUpperCase() : "??";

  return {
    ready, role, user, isAdmin, initials, router, handleLogout,
    theme, colors,
    showSettings, setShowSettings, handleSettingsBack,
    isReal, setIsReal,
    tab, setTab,
    specLoading, typeOptions, modelOptions,
    selectedTypeId, setSelectedTypeId,
    selectedModel, setSelectedModel,
    specs, filteredSpecs,
    tYear, setTYear, tMonth, setTMonth,
    tMachineNo, setTMachineNo,
    availableYears, availMonths, machineOptions,
    tApplied, setTApplied, tLoading, tRecords, setTRecords,
    handleTrendApply, trendSpec, showTrendSkeleton,
    tChartData, tTableData, tDomain, tTicks, tTickInterval,
    tCountOk, tCountWarn, tCountOoc,
    editRecord, setEditRecord, handleSaved,
    showInsert, setShowInsert,
    draft, setDraft, inserting, insertError, setInsertError,
    draftValid, draftStatus, draftTempParsed,
    derivedShift: derivedShiftVal,
    handleInsert, handleDotClick,
    confirmDelId, setConfirmDelId, deletingId, handleDeleteRow,
    showTTable, setShowTTable,
    exporting, handleExport,
    dDate, setDDate, dShift, setDShift, dMachineNo, setDMachineNo,
    dApplied, setDApplied, dLoading, dRecords, setDRecords,
    handleDailyApply, dailySpec, showDailySkeleton,
    dChartData, dTableData, dDomain, dTicks, dTickInterval,
    dAvg, dOkCnt, dNgCnt, dWarnCnt,
    showDailyTable, setShowDailyTable,
    confirmDelDailyId, setConfirmDelDailyId,
    editDailyRecord, setEditDailyRecord,
    showDailyInsert, setShowDailyInsert,
    dailyDraft, setDailyDraft,
    dailyInserting, dailyInsertError, setDailyInsertError,
    dailyDraftValid, derivedDailyShift, dailyDraftTempParsed, dailyDraftJudge,
    handleDailyInsert, handleDailyDeleteRow,
    realError, setRealError,
    getTempSpecCells,
  };
}
