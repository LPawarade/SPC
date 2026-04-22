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

  // ── useState ──────────────────────────────────────────────────────────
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

  // WHY: isRealRef ให้ handleApply อ่านค่าล่าสุดได้เสมอ แม้ state ยัง stale
  const isRealRef = useRef(isReal);
  useEffect(() => { isRealRef.current = isReal; }, [isReal]);

  // WHY: appliedRef ให้ handleToggleReal รู้ว่าเคย apply แล้วหรือยัง
  const appliedRef = useRef(false);

  // WHY: toggleLockRef ป้องกัน double-fire จาก rapid click
  const toggleLockRef = useRef(false);

  const hasMountedFiltersRef = useRef(false);
  const hasMountedRef = useRef(false);
  const initialUrlHadAppliedRef = useRef<boolean>(false);

  if (typeof window !== "undefined" && !hasMountedRef.current) {
    initialUrlHadAppliedRef.current = readParam("applied") === "true";
  }

  useEffect(() => {
    hasMountedRef.current = true;
  }, []);

  const [tYear, setTYear] = useState<string>(() => readParam("tYear", ""));
  const [tMonth, setTMonth] = useState<string>(() => readParam("tMonth"));
  const [parameter, setParameter] = useState<ParameterKey>(() => readParam("parameter", "") as ParameterKey);
  const [machineNo, setMachineNo] = useState<string>(() => readParam("machineNo"));
  const [head, setHead] = useState<"ALL" | "A" | "B">(() => readParam("head", "ALL") as "ALL" | "A" | "B");

  const isOil = parameter === "oil";
  const isAdmin = role === "admin";
  const specProcess = isOil ? "Oil" : "Adh";

  const {
    findSpec, loading: specLoading, refetchSpec, specs, filteredSpecs,
    typeOptions, modelOptions, selectedTypeId, setSelectedTypeId, selectedModel, setSelectedModel,
  } = useOfflineSpec(specProcess);

  const { fetchData } = useOfflineData();

  const spec = useMemo((): WeightSpec => {
    const found = findSpec(machineNo);
    // WHY: CL ของ I-chart ใช้ค่า CL จาก spec โดยตรง
    // ถ้าไม่มี CL ให้ fallback คำนวณจาก (R_UCL + R_LCL) / 2
    const computedCl = found?.CL ?? (
      (found?.R_UCL != null && found?.R_LCL != null)
        ? (found.R_UCL + found.R_LCL) / 2
        : null
    );
    return {
      product:    found?.ProcessName ?? (isOil ? "Oil Amount" : "Adhesive Amount"),
      parameter:  found?.ProcessName ?? "",
      model:      found?.ModelCoreName ?? "",
      mcNo:       machineNo ?? "",
      drawingMax: found?.MaxVal ?? 0,
      drawingAvg: computedCl ?? 0,
      drawingMin: found?.MinVal ?? 0,
      ucl:        found?.UCL   ?? null,
      cl:         found?.CL    ?? null,
      lcl:        found?.LCL   ?? null,
      // WHY: R_UCL / R_CL / R_LCL คือ R-chart limits
      // Oil  → R-UCL / R-CL / R-LCL จาก SP
      // Adh  → MR-Max / MR-CL / MR-Min จาก SP
      // Backend normalize ทั้งสองชุดเป็น R_UCL / R_CL / R_LCL ใน /api/offline/specs แล้ว
      rUcl:       found?.R_UCL ?? 0,
      rCl:        found?.R_CL  ?? 0,
      rLcl:       found?.R_LCL ?? 0,
      unit:       found?.Unit      ?? (isOil ? "g" : "kgf"),
      frequency:  found?.Frequency ?? "",
    };
  }, [findSpec, machineNo, isOil]);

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
    if (!draft.date || !draft.time || !derivedShift || !draft.lot.trim() || !Number.isFinite(draftValueParsed)) return false;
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
  }, [draft, derivedShift, draftValueParsed, isOil, isX2867, is3Points, isAdmin]);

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
      tYear, tMonth, typeId: selectedTypeId ?? undefined, model: selectedModel !== "ALL" ? selectedModel : undefined,
      parameter, machineNo, head: head !== "ALL" ? head : undefined, applied: applied ? "true" : undefined,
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

      console.log('[handleApply]', {
        tMonth,
        year: Number(y),
        month: Number(m),
        machineNo,
        specOfflineID: found?.SpecOfflineID,
        isReal: isRealRef.current,
        head: (isX2867 && head !== "ALL") ? head : undefined,
        selectedModel,
      });

      if (!found?.SpecOfflineID) throw new Error("ไม่พบ SpecOfflineID สำหรับเครื่องนี้");

      // WHY: snapshot spec ณ ตอน apply สำหรับ judgement calculation
      const computedCl = found.CL ?? (
        (found.R_UCL != null && found.R_LCL != null)
          ? (found.R_UCL + found.R_LCL) / 2
          : null
      );
      const specSnapshot: WeightSpec = {
        product:    found.ProcessName ?? (isOil ? "Oil Amount" : "Adhesive Amount"),
        parameter:  found.ProcessName ?? "",
        model:      found.ModelCoreName ?? "",
        mcNo:       machineNo ?? "",
        drawingMax: found.MaxVal ?? 0,
        drawingAvg: computedCl ?? 0,
        drawingMin: found.MinVal ?? 0,
        ucl:        found.UCL   ?? null,
        cl:         found.CL    ?? null,
        lcl:        found.LCL   ?? null,
        rUcl:       found.R_UCL ?? 0,
        rCl:        found.R_CL  ?? 0,
        rLcl:       found.R_LCL ?? 0,
        unit:       found.Unit      ?? (isOil ? "g" : "kgf"),
        frequency:  found.Frequency ?? "",
      };

      const rows = await fetchData({
        process: isOil ? "Oil" : "Adh",
        specId: found.SpecOfflineID,
        month: Number(m), year: Number(y),
        head: (isX2867 && head !== "ALL") ? head : undefined,
        model: selectedModel !== "ALL" ? selectedModel : found.ModelCoreName,
        // WHY: อ่านจาก isRealRef.current แทน isReal (state)
        // เพราะตอนที่ handleToggleReal call handleApply นั้น state ยัง stale
        useReal: isRealRef.current,
      }, ctrl.signal);

      const mapped: WeightRecord[] = rows
        .filter((row) => row.avg !== null)
        .map((row, index) => {
          const raw = String(row.dateTime);
          const { date, time } = parseThaiDateTime(raw);
          const val = row.avg as number;
          return {
            id:    row.id ?? -(index + 1),
            date,  time,
            shift: (row.shift ?? "A") as WeightShift,
            value: val,
            head:  row.head ?? null,
            x1: row.x1 ?? null, x2: row.x2 ?? null, x3: row.x3 ?? null,
            x4: row.x4 ?? null, x5: row.x5 ?? null,
            mr: 0,
            lot:       row.lotMO ?? row.lotMOID?.toString() ?? "",
            smpl:      "Avg",
            judgement: (getIStatus(val, specSnapshot) === "ooc" ? "NG" : "OK") as WeightJudgement,
          };
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));

      setRecords(recalcMR(mapped));
      setApplied(true);
      appliedRef.current = true;
    } catch (e) {
      setRealError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }, [tMonth, head, machineNo, isOil, findSpec, fetchData, selectedModel]);

  // WHY: handleToggleReal สลับ isReal แล้ว refetch อัตโนมัติถ้าเคย apply แล้ว
  const handleToggleReal = useCallback(() => {
    if (toggleLockRef.current) return;
    const next = !isRealRef.current;
    isRealRef.current = next;
    setIsReal(next);
    if (appliedRef.current) {
      toggleLockRef.current = true;
      handleApply().finally(() => {
        toggleLockRef.current = false;
      });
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
    setRecords((prev) => recalcMR(prev.map((r) => (r.id === updated.id ? updated : r))));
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
      await insertOfflineRow({
        process: isOil ? "Oil" : "Adh",
        specId:   found.SpecOfflineID,
        dateTime: `${draft.date}T${draft.time}:00`,
        shift:    derivedShift || "A",
        lotMO:    draft.lot.trim().toUpperCase(),
        avg:      draftValueParsed,
        head:  isOil && isX2867 ? draft.head : undefined,
        x1:    isOil ? parseFloat(draft.x1) : undefined,
        x2:    isOil ? parseFloat(draft.x2) : undefined,
        x3:    isOil ? parseFloat(draft.x3) : undefined,
        x4:    isOil && !is3Points ? parseFloat(draft.x4) : undefined,
        x5:    isOil && !is3Points ? parseFloat(draft.x5) : undefined,
      });
      setDraft(EMPTY_DRAFT); setShowInsert(false); await handleApply();
    } catch (e) { setInsertError(e instanceof Error ? e.message : "Insert failed"); }
    finally { setInserting(false); }
  }, [draftValid, draft, draftValueParsed, isOil, is3Points, derivedShift, findSpec, machineNo, handleApply]);

  const handleDotClick = useCallback((id: number) => {
    if (!isAdmin || isReal) return;
    const rec = records.find((r) => r.id === id);
    if (rec) setEditRecord(rec);
  }, [isAdmin, isReal, records]);

  const chartPoints = useMemo((): IChartPoint[] =>
    records.map((rec) => ({
      label:   formatChartLabel(rec.date, rec.time),
      value:   rec.value,
      mr:      rec.mr,
      status:  getIStatus(rec.value, spec),
      mrStatus: getMRStatus(rec.mr, spec),
      rawDate: rec.date,
      rawTime: rec.time,
      shift:   rec.shift,
      lot:     rec.lot,
      smpl:    rec.smpl,
      id:      rec.id,
      head:    rec.head,
      x1: rec.x1, x2: rec.x2, x3: rec.x3,
      x4: rec.x4, x5: rec.x5,
    })),
    [records, spec])

  // WHY: filter NP ออกจากกราฟ แต่ยังแสดงในตาราง
  const chartData = useMemo(() =>
    chartPoints.filter(r => (r.lot ?? '').trim().toUpperCase() !== 'NP'),
    [chartPoints])

  const cpk    = useMemo(() => computeWeightCpk(records, spec), [records, spec]);
  const avgI   = useMemo(() => records.length > 0 ? records.reduce((s, r) => s + r.value, 0) / records.length : 0, [records]);
  const avgMR  = useMemo(() => records.length > 1 ? records.slice(1).reduce((s, r) => s + r.mr, 0) / (records.length - 1) : 0, [records]);

  const iDomain = useMemo((): [number, number] => {
    const specMin = spec.drawingMin; const specMax = spec.drawingMax;
    const range = Math.abs(specMax - specMin) || 0.01; const pad = range * 0.15;
    const allVals = [specMin, specMax, spec.ucl, spec.lcl, spec.cl, ...chartData.map((d) => d.value)]
      .filter((v): v is number => v !== null && v !== undefined);
    if (allVals.length === 0) return [specMin - pad, specMax + pad];
    const mn = Math.min(...allVals); const mx = Math.max(...allVals);
    const dynPad = (Math.abs(mx - mn) || 0.01) * 0.1;
    return [Math.floor((mn - dynPad) * 10000) / 10000, Math.ceil((mx + dynPad) * 10000) / 10000];
  }, [chartData, spec]);

  const iTicks = useMemo(() => {
    const specVals = [spec.drawingMax, spec.ucl, spec.cl, spec.lcl, spec.drawingMin]
      .filter((v): v is number => v !== null && v !== undefined);
    const dataMax = chartData.length > 0 ? Math.max(...chartData.map((d) => d.value)) : null;
    const dataMin = chartData.length > 0 ? Math.min(...chartData.map((d) => d.value)) : null;
    const range = Math.abs(iDomain[1] - iDomain[0]) || 0.01; const minGap = range * 0.10;
    const extraTicks: number[] = [];
    if (dataMax !== null && dataMax > spec.drawingMax && Math.abs(dataMax - spec.drawingMax) >= minGap) extraTicks.push(dataMax);
    if (dataMin !== null && dataMin < spec.drawingMin && Math.abs(dataMin - spec.drawingMin) >= minGap) extraTicks.push(dataMin);
    return [...new Set([...specVals, ...extraTicks].map(v => Math.round(v * 100000) / 100000))]
      .filter(v => !isNaN(v))
      .sort((a, b) => a - b);
  }, [spec, chartData, iDomain]);

  const mrDomain = useMemo((): [number, number] => {
    if (chartData.length === 0) return [0, (spec.rUcl || 0.01) * 1.2];
    return [0, Math.max(spec.rUcl, ...chartData.map((d) => d.mr)) * 1.2 || 0.01];
  }, [spec, chartData]);

  const tickInterval = chartData.length > 20 ? Math.ceil(chartData.length / 20) - 1 : 0;

  const mrTicks = useMemo(() => {
    const vals = [spec.rUcl, spec.rCl, spec.rLcl, 0]
      .filter((v): v is number => v !== null && v !== undefined)
      .map(v => Math.round(v * 100000) / 100000);
    return [...new Set(vals)]
      .filter(v => !isNaN(v))
      .sort((a, b) => a - b);
  }, [spec]);

  const countOk   = chartData.filter((d) => d.status === "ok").length;
  const countWarn = chartData.filter((d) => d.status === "warn").length;
  const countOoc  = chartData.filter((d) => d.status === "ooc").length;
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