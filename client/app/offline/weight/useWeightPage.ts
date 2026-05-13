// weight/useWeightPage.ts — Business logic for WeightPage
import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "@/app/context/ThemeContext";
import {
  computeWeightCpk,
  deriveShift,
  type WeightRecord,
  type WeightSpec,
  type WeightJudgement,
  type WeightShift,
} from "@/app/lib/offlineTypes";
import { useChartColors } from "@/app/lib/inlineHelpers";
import { readParam, syncUrl, getLast12Months, formatChartLabel, parseThaiDateTime } from "@/app/lib/offlineUtils";
import { useOfflineSpec } from "@/app/lib/useOfflineSpec";
import { useOfflineData } from "@/app/lib/useOfflineData";
import { insertOfflineRow, deleteOfflineRow } from "@/app/lib/api";
import config from "@/config";
import { exportWeightExcel } from "./exportExcel";
import { getIStatus, getMRStatus, EMPTY_DRAFT, type InsertDraft, type ParameterKey, type IChartPoint } from "./types";

export function useWeightPage() {
  const router = useRouter();
  const { theme } = useTheme();
  const colors = useChartColors(theme);

  const [role, setRole] = useState("");
  const [user, setUser] = useState("");
  const [ready, setReady] = useState(false);
  const [isReal, setIsReal] = useState(false);
  const [realError, setRealError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const [editRecord, setEditRecord] = useState<WeightRecord | null>(null);
  const [exporting, setExporting] = useState(false);
  const [showInsert, setShowInsert] = useState(false);
  const [draft, setDraft] = useState<InsertDraft>(EMPTY_DRAFT);
  const [inserting, setInserting] = useState(false);
  const [insertError, setInsertError] = useState<string | null>(null);
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [applied, setApplied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [records, setRecords] = useState<WeightRecord[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const isRealRef = useRef(isReal);
  useEffect(() => { isRealRef.current = isReal; }, [isReal]);
  const appliedRef = useRef(false);
  const toggleLockRef = useRef(false);
  const hasMountedRef = useRef(false);
  const initialUrlHadAppliedRef = useRef<boolean>(false);

  if (typeof window !== "undefined" && !hasMountedRef.current) {
    initialUrlHadAppliedRef.current = readParam("applied") === "true";
  }

  useEffect(() => { hasMountedRef.current = true; }, []);

  const [tYear, setTYear] = useState<string>(() => readParam("tYear", ""));
  const [tMonth, setTMonth] = useState<string>(() => readParam("tMonth"));
  const [parameter, setParameter] = useState<ParameterKey>(() => readParam("parameter", "") as ParameterKey);
  const [machineNo, setMachineNo] = useState<string>(() => readParam("machineNo"));
  const [head, setHead] = useState<"ALL" | "A" | "B">(() => readParam("head", "ALL") as "ALL" | "A" | "B");

  const isOil = parameter === "oil";
  const isAdmin = role === "admin" || role === "supervisor";
  const specProcess = isOil ? "Oil" : "Adh";

  const {
    findSpec, loading: specLoading, refetchSpec, specs, filteredSpecs,
    typeOptions, modelOptions, selectedTypeId, setSelectedTypeId,
    selectedModel, setSelectedModel,
    fullModelId,  // ← รับจาก hook
  } = useOfflineSpec(specProcess);

  const { fetchData } = useOfflineData();

  const spec = useMemo((): WeightSpec => {
    const found = findSpec(machineNo);
    const isOilProcess = specProcess === 'Oil';
    const isAdhProcess = specProcess === 'Adh';
    // WHY: Adh now returns I-Max/I-CL/I-Min from SP (same pattern as I-MR chart)
    // Oil still returns UCL/CL/LCL for X-Bar chart
    const ucl = isAdhProcess ? (found?.I_Max ?? null) : (found?.UCL ?? null);
    const cl = isAdhProcess ? (found?.I_CL ?? null) : (found?.CL ?? null);
    const lcl = isAdhProcess ? (found?.I_Min ?? null) : (found?.LCL ?? null);
    const computedCl = cl ?? (
      (ucl != null && lcl != null) ? (ucl + lcl) / 2 : null
    );
    return {
      product: found?.ProcessName ?? (isOil ? "Oil Amount" : "Adhesive Amount"),
      parameter: found?.ProcessName ?? "",
      model: found?.ModelCoreName ?? "",
      processId: found?.ProcessID ?? 0,
      mcNo: machineNo ?? "",
      drawingMax: found?.MaxVal ?? 0,
      drawingAvg: computedCl ?? 0,
      drawingMin: found?.MinVal ?? 0,
      ucl: ucl,
      cl: computedCl,
      lcl: lcl,
      mrUcl: isOilProcess ? (found?.R_UCL ?? found?.MR_Max ?? null) : (found?.MR_Max ?? null),
      mrCl: isOilProcess ? (found?.R_CL ?? null) : (found?.MR_CL ?? null),
      mrLcl: isOilProcess ? (found?.R_LCL ?? found?.MR_Min ?? null) : (found?.MR_Min ?? null),
      unit: found?.Unit ?? "mg",
      frequency: found?.Frequency ?? "",
    };
  }, [findSpec, machineNo, isOil, specProcess]);

  const availableYears = useMemo(() => {
    const cur = new Date().getFullYear();
    return [cur, cur - 1, cur - 2].map((y) => ({ value: String(y), label: String(y) }));
  }, []);

  const trendMonths = useMemo(() => getLast12Months().filter((m) => m.startsWith(tYear)), [tYear]);
  const machineOptions = useMemo(() => filteredSpecs.map((s) => ({ value: s.Machine, label: s.Machine })), [filteredSpecs]);

  const isX2867 = selectedModel.includes("X2867");
  const is3Points = isOil && (isX2867 || head !== "ALL");

  const draftValueParsed = useMemo(() => {
    if (isOil) {
      let sum = 0, count = 0;
      const v1 = parseFloat(draft.x1); if (!isNaN(v1)) { sum += v1; count++; }
      const v2 = parseFloat(draft.x2); if (!isNaN(v2)) { sum += v2; count++; }
      const v3 = parseFloat(draft.x3); if (!isNaN(v3)) { sum += v3; count++; }
      if (!is3Points) {
        const v4 = parseFloat(draft.x4); if (!isNaN(v4)) { sum += v4; count++; }
        const v5 = parseFloat(draft.x5); if (!isNaN(v5)) { sum += v5; count++; }
      }
      return count > 0 ? sum / count : NaN;
    }
    return parseFloat(draft.value);
  }, [isOil, is3Points, draft]);

  const derivedShift = useMemo(() => deriveShift(draft.time), [draft.time]);

  const draftValid = useMemo(() => {
    // WHY: NP (No Process) ไม่ต้องมีค่า value — แค่ date/time/shift/lot ก็พอ
    const isNPLot = draft.lot.trim().toUpperCase() === 'NP';
    if (!draft.date || !draft.time || !derivedShift || !draft.lot.trim()) return false;
    if (isNPLot) return true;
    if (!Number.isFinite(draftValueParsed)) return false;
    if (isOil) {
      const v1 = parseFloat(draft.x1), v2 = parseFloat(draft.x2), v3 = parseFloat(draft.x3);
      if (isNaN(v1) || isNaN(v2) || isNaN(v3)) return false;
      if (is3Points) {
        if (isX2867 && (!draft.head || draft.head === "ALL")) return false;
      } else {
        const v4 = parseFloat(draft.x4), v5 = parseFloat(draft.x5);
        if (isNaN(v4) || isNaN(v5)) return false;
      }
    }
    return true;
  }, [draft, derivedShift, draftValueParsed, isOil, isX2867, is3Points]);

  useEffect(() => {
    const storedRole = sessionStorage.getItem("spc_role") ?? "";
    const storedUser = sessionStorage.getItem("spc_user") ?? "";
    if (!storedRole) { router.replace("/login"); return; }
    setRole(storedRole); setUser(storedUser);
    setReady(true);
  }, [router, trendMonths]);

  useEffect(() => {
    if (!ready) return;
    syncUrl({
      tYear, tMonth, typeId: selectedTypeId ?? undefined,
      model: selectedModel !== "ALL" ? selectedModel : undefined,
      parameter, machineNo, head: head !== "ALL" ? head : undefined,
      applied: applied ? "true" : undefined,
    });
  }, [tYear, tMonth, selectedTypeId, selectedModel, parameter, machineNo, head, applied, ready]);

  const recalcMR = (recs: WeightRecord[]) => recs.map((r, i) => ({
    ...r,
    mr: i === 0 ? 0 : Math.abs(r.value - recs[i - 1].value),
  }));

  const handleApply = useCallback(async () => {
    if (!tMonth) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true); setRealError(null);
    try {
      const [y, m] = tMonth.split("-");
      const found = findSpec(machineNo);

      if (!found) throw new Error("ไม่พบ Spec สำหรับเครื่องนี้ — กรุณาเลือก Machine No. ใหม่");
      if (!found.SpecOfflineID) throw new Error("ไม่พบ SpecOfflineID สำหรับเครื่องนี้");

      // WHY: Adh now returns I-Max/I-CL/I-Min from SP
      const isAdhProcess = !isOil;
      const ucl = isAdhProcess ? (found.I_Max ?? null) : (found.UCL ?? null);
      const cl = isAdhProcess ? (found.I_CL ?? null) : (found.CL ?? null);
      const lcl = isAdhProcess ? (found.I_Min ?? null) : (found.LCL ?? null);
      const computedCl = cl ?? (
        (ucl != null && lcl != null) ? (ucl + lcl) / 2 : null
      );
      const specSnapshot: WeightSpec = {
        product: found.ProcessName ?? (isOil ? "Oil Amount" : "Adhesive Amount"),
        parameter: found.ProcessName ?? "",
        model: found.ModelCoreName ?? "",
        processId: found.ProcessID ?? 0,
        mcNo: machineNo ?? "",
        drawingMax: found.MaxVal ?? 0,
        drawingAvg: computedCl ?? 0,
        drawingMin: found.MinVal ?? 0,
        ucl: ucl,
        cl: computedCl,
        lcl: lcl,
        mrUcl: isOil ? (found.R_UCL ?? found.MR_Max ?? null) : (found.MR_Max ?? null),
        mrCl: isOil ? (found.R_CL ?? null) : (found.MR_CL ?? null),
        mrLcl: isOil ? (found.R_LCL ?? found.MR_Min ?? null) : (found.MR_Min ?? null),
        unit: found.Unit ?? "mg",
        frequency: found.Frequency ?? "",
      };

      const rows = await fetchData({
        process: isOil ? "Oil" : "Adh",
        specId: found.SpecOfflineID,
        month: Number(m), year: Number(y),
        head: head !== "ALL" ? head : undefined,
        model: selectedModel !== "ALL" ? selectedModel : found.ModelCoreName,
        useReal: isRealRef.current,
        fullModelId: found.FullModelID ?? fullModelId ?? undefined,
      }, ctrl.signal);

      const mapped: WeightRecord[] = rows
        .filter((row) => row.avg !== null || (row.lotMO ?? '').trim().toUpperCase() === 'NP')
        .map((row, index) => {
          const raw = String(row.dateTime)
          const { date, time } = parseThaiDateTime(raw)
          const val = row.avg as number
          return {
            id: row.id ?? -(index + 1),
            date, time,
            shift: (row.shift ?? 'A') as WeightShift,
            value: val,
            head: row.head ?? null,
            x1: row.x1 ?? null, x2: row.x2 ?? null, x3: row.x3 ?? null,
            x4: row.x4 ?? null, x5: row.x5 ?? null,
            mr: 0,
            lot: row.lotMO ?? row.lotMOID?.toString() ?? '',
            smpl: 'Avg',
            judgement: (val != null && getIStatus(val, specSnapshot) === 'ooc' ? 'NG' : 'OK') as WeightJudgement,
          }
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))

      setRecords(recalcMR(mapped));
      setApplied(true);
      appliedRef.current = true;
    } catch (e) {
      setRealError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }, [tMonth, head, machineNo, isOil, findSpec, fetchData, selectedModel, isX2867]);

  const handleToggleReal = useCallback(() => {
    if (toggleLockRef.current) return;
    const next = !isRealRef.current;
    isRealRef.current = next;
    setIsReal(next);
    if (appliedRef.current) {
      toggleLockRef.current = true;
      handleApply().finally(() => { toggleLockRef.current = false; });
    }
  }, [handleApply]);

  const hasAutoApplied = useRef(false);
  useEffect(() => {
    if (!ready || specs.length === 0 || !machineNo) return;
    if (!hasAutoApplied.current && initialUrlHadAppliedRef.current) {
      hasAutoApplied.current = true; handleApply();
    }
  }, [ready, specs, machineNo, handleApply]);

  const handleSettingsBack = useCallback(() => { setShowSettings(false); refetchSpec(); }, [refetchSpec]);

  const handleLogout = useCallback(async () => {
    try { await fetch(`${config.apiServer}/api/auth/logout`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" } }); }
    catch { /* ignore */ }
    finally { sessionStorage.clear(); router.replace("/login"); }
  }, [router]);

  const handleSaved = useCallback((updated: WeightRecord) => {
    setRecords((prev) =>
      recalcMR(
        prev
          .map((r) => (r.id === updated.id ? updated : r))
          .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
      )
    );
    setEditRecord(null);
  }, []);

  const handleDeleteRow = useCallback(async (id: number) => {
    if (isReal) return;
    if (confirmDelId !== id) { setConfirmDelId(id); return; }
    setDeletingId(id); setConfirmDelId(null);
    try {
      await deleteOfflineRow(id);
      setRecords((prev) => recalcMR(prev.filter((r) => r.id !== id)));
    } catch (e) { console.error("Delete failed:", e); }
    finally { setDeletingId(null); }
  }, [confirmDelId, isReal]);

  const handleInsert = useCallback(async () => {
    if (!draftValid || isRealRef.current) return;
    setInserting(true); setInsertError(null);
    try {
      const found = findSpec(machineNo);
      if (!found?.SpecOfflineID) throw new Error("ไม่พบ SpecOfflineID สำหรับเครื่องนี้");

      const resolvedFullModelId = found.FullModelID ?? fullModelId ?? null;
      // WHY: NP lot ไม่ส่งค่า avg/x1-x5 ไป server
      const isNPLot = draft.lot.trim().toUpperCase() === 'NP';

      await insertOfflineRow({
        process: isOil ? "Oil" : "Adh",
        specId: found.SpecOfflineID,
        processId: found.ProcessID,
        dateTime: `${draft.date}T${draft.time}:00`,
        shift: derivedShift || "A",
        lotMO: draft.lot.trim().toUpperCase(),
        avg: isNPLot ? undefined : draftValueParsed,
        fullModelId: resolvedFullModelId ?? undefined,
        head: isOil && isX2867 ? draft.head : undefined,
        x1: isOil && !isNPLot ? parseFloat(draft.x1) : undefined,
        x2: isOil && !isNPLot ? parseFloat(draft.x2) : undefined,
        x3: isOil && !isNPLot ? parseFloat(draft.x3) : undefined,
        x4: isOil && !is3Points && !isNPLot ? parseFloat(draft.x4) : undefined,
        x5: isOil && !is3Points && !isNPLot ? parseFloat(draft.x5) : undefined,
      });
      setDraft(EMPTY_DRAFT); setShowInsert(false); await handleApply();
    } catch (e) { setInsertError(e instanceof Error ? e.message : "Insert failed"); }
    finally { setInserting(false); }
  }, [draftValid, draft, draftValueParsed, isOil, is3Points, derivedShift, findSpec, machineNo, handleApply, fullModelId, isX2867]);

  const handleDotClick = useCallback((id: number) => {
    if (!isAdmin || isReal) return;
    const rec = records.find((r) => r.id === id);
    if (rec) setEditRecord(rec);
  }, [isAdmin, isReal, records]);

  const chartPoints = useMemo((): IChartPoint[] =>
    records.map((rec) => ({
      label: formatChartLabel(rec.date, rec.time),
      value: rec.value,
      mr: rec.mr,
      status: getIStatus(rec.value, spec),
      mrStatus: getMRStatus(rec.mr, spec),
      rawDate: rec.date,
      rawTime: rec.time,
      shift: rec.shift,
      lot: rec.lot,
      smpl: rec.smpl,
      id: rec.id,
      head: rec.head,
      x1: rec.x1, x2: rec.x2, x3: rec.x3,
      x4: rec.x4, x5: rec.x5,
    })),
    [records, spec])

  const chartData = useMemo(() => {
    const filtered = chartPoints.filter(r => (r.lot ?? '').trim().toUpperCase() !== 'NP');
    if (filtered.length === 0 && chartPoints.length > 0) {
      const cl = spec.cl ?? (spec.drawingMax + spec.drawingMin) / 2;
      return [{ ...chartPoints[0], label: '', value: cl, mr: 0, id: 0, lot: '' }];
    }
    return filtered;
  }, [chartPoints, spec])

  const cpk = useMemo(() => computeWeightCpk(records, spec), [records, spec]);
  const avgI = useMemo(() => records.length > 0 ? records.reduce((s, r) => s + r.value, 0) / records.length : 0, [records]);
  const avgMR = useMemo(() => records.length > 1 ? records.slice(1).reduce((s, r) => s + r.mr, 0) / (records.length - 1) : 0, [records]);

  const iDomain = useMemo((): [number, number] => {
    const allVals = [spec.ucl, spec.lcl, spec.cl, ...chartData.map((d) => d.value)]
      .filter((v): v is number => v !== null && v !== undefined)
    if (allVals.length === 0) return [spec.drawingMin, spec.drawingMax]
    const mn = Math.min(...allVals)
    const mx = Math.max(...allVals)
    const dynPad = (Math.abs(mx - mn) || 0.01) * 0.15
    return [Math.floor((mn - dynPad) * 10000) / 10000, Math.ceil((mx + dynPad) * 10000) / 10000]
  }, [chartData, spec])

  const iTicks = useMemo(() => {
    const specVals = [spec.ucl, spec.cl, spec.lcl]
      .filter((v): v is number => v !== null && v !== undefined)
    const dataMax = chartData.length > 0 ? Math.max(...chartData.map((d) => d.value)) : null
    const dataMin = chartData.length > 0 ? Math.min(...chartData.map((d) => d.value)) : null
    const range = Math.abs(iDomain[1] - iDomain[0]) || 0.01
    const minGap = range * 0.10
    const extraTicks: number[] = []
    if (dataMax !== null && dataMax > spec.drawingMax && Math.abs(dataMax - spec.drawingMax) >= minGap) extraTicks.push(dataMax)
    if (dataMin !== null && dataMin < spec.drawingMin && Math.abs(dataMin - spec.drawingMin) >= minGap) extraTicks.push(dataMin)
    return [...new Set([...specVals, ...extraTicks].map(v => Math.round(v * 100000) / 100000))]
      .filter(v => !isNaN(v))
      .sort((a, b) => a - b)
  }, [spec, chartData, iDomain])

  const mrDomain = useMemo((): [number, number] => {
    const mrUcl = spec.mrUcl ?? 0;
    if (chartData.length === 0) return [0, mrUcl * 1.2 || 0.01];
    return [0, Math.max(mrUcl, ...chartData.map((d) => d.mr)) * 1.2 || 0.01];
  }, [spec, chartData]);

  const tickInterval = chartData.length > 20 ? Math.ceil(chartData.length / 20) - 1 : 0;

  const mrTicks = useMemo(() => {
    const vals = [spec.mrUcl, spec.mrCl, 0]
      .filter((v): v is number => v !== null && v !== undefined)
      .map(v => Math.round(v * 100000) / 100000);
    return [...new Set(vals)].filter(v => !isNaN(v)).sort((a, b) => a - b);
  }, [spec]);

  const countOk = chartData.filter((d) => d.status === "ok").length;
  const countWarn = chartData.filter((d) => d.status === "warn").length;
  const countOoc = chartData.filter((d) => d.status === "ooc").length;
  const showSkeleton = loading || !applied;
  const initials = user ? user.slice(0, 2).toUpperCase() : "??";

  const handleExport = useCallback(async () => {
    if (records.length === 0) return;
    setExporting(true);
    try { await exportWeightExcel(records, spec, cpk, avgI, avgMR, tMonth, ""); }
    catch (e) { console.error("Export failed:", e); }
    finally { setExporting(false); }
  }, [records, spec, cpk, avgI, avgMR, tMonth]);

  return {
    ready, role, isAdmin, user, router, theme, colors, initials, handleLogout,
    isReal, setIsReal, handleToggleReal,
    realError, setRealError,
    showSettings, setShowSettings, handleSettingsBack,
    tYear, setTYear, tMonth, setTMonth,
    parameter, setParameter, isOil,
    machineNo, setMachineNo, head, setHead,
    selectedTypeId, setSelectedTypeId, selectedModel, setSelectedModel,
    fullModelId,   // ← expose ออกไปถ้า UI ต้องการ
    typeOptions, modelOptions, machineOptions, availableYears, trendMonths,
    specLoading, applied, setApplied, loading,
    handleApply, spec,
    inserting, insertError, setInsertError, draftValid, draftValueParsed, derivedShift,
    draft, setDraft, showInsert, setShowInsert, handleInsert, isX2867, is3Points,
    chartData, tableData: records, records, setRecords, iDomain, iTicks, mrDomain, mrTicks, tickInterval,
    countOk, countWarn, countOoc,
    editRecord, setEditRecord, handleSaved,
    deletingId, confirmDelId, setConfirmDelId, handleDeleteRow,
    handleDotClick, exporting, handleExport,
    showSkeleton, showTable, setShowTable,
    cpk, avgI, avgMR,
  };
}