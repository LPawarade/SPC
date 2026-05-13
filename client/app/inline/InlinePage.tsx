"use client";
// InlinePage.tsx — SPC System / Inline Dashboard
//
// WHY: ไฟล์นี้ทำหน้าที่เป็น "orchestrator" เท่านั้น
// ไม่มี business logic, data fetching, หรือ chart primitive ของตัวเอง
// ทุก concern แยกออกไปแล้ว:
//   - useInlineData    → fetch spec + data + abort + cache
//   - useInlineFilters → cascade dropdowns + ref sync
//   - InlineChartPrimitives → DotRenderer, XBarTooltip, RTooltip, LegendGroup
//
// InlinePage รับผิดชอบแค่:
//   1. Auth guard (sessionStorage → ready state)
//   2. URL ↔ State sync
//   3. เชื่อม hook ทั้งสองเข้าหากัน (pass filtersRef/isRealRef)
//   4. Render layout + ส่ง props ลง child components

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Settings, Database, RefreshCw } from "lucide-react";
import {
  LineChart,
  Line,
  Area,
  YAxis,
  XAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
} from "recharts";

import ThemeToggle from "../components/ThemeToggle";
import { useTheme } from "../context/ThemeContext";
import { fetchTypes, fetchSpec } from "../lib/api";
import type { TypeOption, InlineFilters } from "../lib/inlineTypes";

// WHY: clearCookie และ getToken ถูกตัดออกโดยเจตนา
// clearCookie — Browser จะไม่ลบ cookie จริงถ้า attribute ไม่ตรงกัน (httpOnly, path, sameSite)
//              → ให้ Backend ทำ res.clearCookie() ผ่าน POST /api/auth/logout แทน
// getToken    — httpOnly cookie อ่านจาก JS ไม่ได้โดยออกแบบ → คืนค่าว่างเสมอ → dead code
//              → Browser แนบ cookie ผ่าน credentials: 'include' อัตโนมัติอยู่แล้ว
import {
  toChartPoint,
  computeCpk,
  useChartColors,
  paramsToFilters,
  parseIsReal,
  isPrivileged,
} from "@/app/lib/inlineHelpers";

import { useInlineData } from "@/app/hooks/useInlineData";
import { useInlineFilters } from "@/app/hooks/useInlineFilters";
import {
  DotRenderer,
  XBarTooltip,
  RTooltip,
  LegendGroup,
  formatThaiDateTime,
  type DotRendererProps,
} from "@/app/components/InlineChartPrimitives";

import EditModal from "@/app/components/EditModal";
import FilterSelect from "@/app/components/FilterSelect";
import DateInput from "@/app/components/DateInput";
import {
  SkeletonSpecSection,
  SkeletonChartSection,
} from "@/app/components/SkeletonDashboard";
import SPCDataTable from "@/app/components/SPCDataTable";
import ExportButton from "@/app/components/ExportButton";
import SettingPage from "@/app/components/SettingInline";

import layoutStyles from "./styles/layout.module.css";
import topbarStyles from "./styles/topbar.module.css";
import filterStyles from "./styles/filter.module.css";
import specStyles from "./styles/spec.module.css";
import chartStyles from "./styles/chart.module.css";
import config from "@/config";

// ─────────────────────────────────────────────────────────────────────────────
// WHY: ไม่ใช้ guard variable (useRef / module var) สำหรับ rehydrate
//
// ทุก guard ถูก reset เมื่อ remount:
//   - useRef     → reset ทุก remount (StrictMode / Suspense)
//   - module var → reset เมื่อ HMR reload module
//   - window var → survive แต่ block rehydrate หลัง HMR ที่ state หายไป
//
// แก้: ใช้ AbortController + effect cleanup
//   mount#1 → start → unmount → abort → mount#2 → start ใหม่ → สำเร็จ
// ─────────────────────────────────────────────────────────────────────────────

export default function InlinePage() {
  const router = useRouter();
  const { theme } = useTheme();
  const colors = useChartColors(theme);

  // ── Auth state ────────────────────────────────────────────────────────────
  const [role, setRole] = useState("");
  const [user, setUser] = useState("");
  const [rights, setRights] = useState("");
  const [ready, setReady] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [editPoint, setEditPoint] = useState<ReturnType<
    typeof toChartPoint
  > | null>(null);
  const [showXBarTable, setShowXBarTable] = useState(false);
  const [showRTable, setShowRTable] = useState(false);

  // WHY: urlSyncEnabled ป้องกัน URL sync ทำงานก่อน auth guard เสร็จ
  // ถ้า sync ก่อน ready → เขียน URL ด้วย state เริ่มต้น → overwrite params จาก URL เดิม
  const urlSyncEnabled = useRef(false);

  // ── Parse initial state from URL ──────────────────────────────────────────
  // WHY: อ่านจาก window.location.search โดยตรงแทน useSearchParams()
  // useSearchParams() ทำให้ Next.js re-suspend Suspense boundary
  // ทุกครั้งที่ replaceState → component remount → rehydrate loop
  // ตรวจ typeof window ก่อนเพื่อรองรับ SSR (Next.js อาจ render server-side)
  const initialFilters = useMemo<InlineFilters>(() => {
    if (typeof window === "undefined") return {};
    return paramsToFilters(new URLSearchParams(window.location.search));
  }, []); // WHY: [] คือ parse ครั้งเดียวตอน mount — URL ไม่เปลี่ยนระหว่าง mount

  const initialIsReal = useMemo(() => {
    if (typeof window === "undefined") return false;
    return parseIsReal(new URLSearchParams(window.location.search));
  }, []);

  // ── Hooks ─────────────────────────────────────────────────────────────────
  const {
    filters,
    isReal,
    filtersRef,
    isRealRef,
    types,
    setTypes,
    setModels,
    setProcesses,
    setParameters,
    setMachines,
    setShifts,
    typeOptions,
    modelOptions,
    processOptions,
    paramOptions,
    machineOptions,
    shiftOptions,
    setFilters,
    setIsReal,
    handleTypeChange,
    handleModelChange,
    handleProcessChange,
    handleParameterChange,
    handleMachineChange,
    loadShifts,
    clearFilters,
  } = useInlineFilters({ initialFilters, initialIsReal });

  // WHY: ส่ง filtersRef + isRealRef เข้า useInlineData
  // เพื่อให้ applyFilters/refetchData อ่านค่าล่าสุดผ่าน ref
  // แทนการรับเป็น value ซึ่งจะทำให้ต้องใส่ใน dependency → recreate ทุก render
  const {
    spec,
    rawData,
    loading,
    refetching,
    error,
    applied,
    appliedRef,
    applyFilters,
    refetchData,
    clearData,
  } = useInlineData(isRealRef, filtersRef);

  // WHY: applyFiltersRef ให้ rehydrate effect เรียก applyFilters
  // โดยไม่ต้องใส่ applyFilters ใน dependency ของ rehydrate effect
  // ป้องกัน rehydrate ทำงานซ้ำเมื่อ applyFilters instance เปลี่ยน
  const applyFiltersRef = useRef(applyFilters);
  useEffect(() => {
    applyFiltersRef.current = applyFilters;
  }, [applyFilters]);

  // ── Auth guard ────────────────────────────────────────────────────────────
  // WHY: เช็ค sessionStorage ใน useEffect (client-side only)
  // เพราะ sessionStorage ไม่มีใน SSR → ต้องรอ hydration
  // Ideal solution: ย้ายไป Next.js Middleware + อ่าน role จาก JWT payload
  // แต่ถ้า Middleware ทำงานอยู่แล้ว useEffect นี้จะถูก hit น้อยมาก
  // (unauthorized user ถูก redirect ก่อนถึง page นี้)
  useEffect(() => {
    const storedRole = sessionStorage.getItem("spc_role") ?? "";
    const storedUser = sessionStorage.getItem("spc_user") ?? "";
    const storedRights = sessionStorage.getItem("spc_rights") ?? "";
    if (!storedRole) {
      router.replace("/login");
      return;
    }
    setRole(storedRole);
    setUser(storedUser);
    setRights(storedRights);
    setReady(true);
    urlSyncEnabled.current = true;
  }, [router]);

  // ── URL ↔ State sync ──────────────────────────────────────────────────────
  // WHY: ใช้ window.history.replaceState แทน router.replace()
  // router.replace() ใน App Router trigger re-render + Suspense re-suspend
  // replaceState เปลี่ยน URL เงียบๆ โดยไม่ re-render
  // guard ด้วย urlSyncEnabled เพื่อไม่ sync ก่อน auth เสร็จ
  useEffect(() => {
    if (!ready || !urlSyncEnabled.current) return;

    const params = new URLSearchParams();
    const add = (key: string, val: string | number | undefined) => {
      if (val !== undefined && val !== null && val !== "")
        params.set(key, String(val));
    };

    add("typeId", filters.typeId);
    add("modelId", filters.modelId);
    add("fullModelId", filters.fullModelId);
    add("processName", filters.processName);
    add("parameter", filters.parameter);
    add("machine", filters.machine);
    add("specId", filters.specId);
    add("startDate", filters.startDate);
    add("endDate", filters.endDate);
    add("shift", filters.shift);
    add("processId", filters.processId);
    if (isReal) params.set("useReal", "true");

    // WHY: อ่าน pathname จาก window.location แทน usePathname()
    // usePathname ใน App Router ก็ trigger re-suspend เหมือน useSearchParams
    const currentPathname = window.location.pathname;
    const newUrl = params.toString()
      ? `${currentPathname}?${params.toString()}`
      : currentPathname;
    const currentUrl = `${currentPathname}${window.location.search}`;

    if (newUrl !== currentUrl) {
      window.history.replaceState(null, "", newUrl);
    }
  }, [filters, isReal, ready]);

  // ── Rehydrate dropdowns + auto-apply ─────────────────────────────────────
  // WHY: ใช้ AbortController + cleanup แทน guard variable
  // StrictMode: mount#1 → start → unmount → abort → mount#2 → start ใหม่ → สำเร็จ
  // HMR: old module unmount → abort → new module mount → start ใหม่ → สำเร็จ
  // ผลลัพธ์: rehydrate สำเร็จแค่ 1 ครั้งเสมอ ไม่ว่า remount กี่รอบ
  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();

    async function loadAndRehydrate() {
      try {
        const typeList = await fetchTypes().catch(() => [] as TypeOption[]);
        if (ctrl.signal.aborted) return;
        setTypes(typeList);

        const f = filtersRef.current;
        if (!f.typeId || typeList.length === 0) return;

        // WHY: fetch cascade ทีละชั้นแทน Promise.all
        // เพราะแต่ละชั้นต้องการ ID จากชั้นก่อนหน้า และต้อง abort check ระหว่างกัน
        // ถ้าใช้ Promise.all จะไม่สามารถ early-exit ได้ถ้า abort ระหว่าง chain
        const {
          fetchModels: fm,
          fetchProcesses: fp,
          fetchParameters: fpa,
          fetchMachines: fma,
          fetchShifts: fs,
        } = await import("../lib/api");

        const mdls = await fm(f.typeId).catch(() => []);
        if (ctrl.signal.aborted) return;
        setModels(mdls);
        if (!f.modelId) return;

        const procs = await fp(f.modelId).catch(() => []);
        if (ctrl.signal.aborted) return;
        setProcesses(procs);
        if (!f.processName) return;

        const params = await fpa(f.modelId, f.processName).catch(() => []);
        if (ctrl.signal.aborted) return;
        setParameters(params);
        if (!f.parameter) return;

        const machs = await fma(f.modelId, f.processName, f.parameter).catch(
          () => [],
        );
        if (ctrl.signal.aborted) return;
        setMachines(machs);

        if (f.specId && f.startDate && f.endDate) {
          const sh = await fs(f.specId, f.startDate, f.endDate, f.fullModelId).catch(() => [])
          if (ctrl.signal.aborted) return;
          setShifts(sh);
        }

        if (!ctrl.signal.aborted && f.specId && f.startDate && f.endDate) {
          applyFiltersRef.current?.(f);
        }
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        console.error("rehydrate failed:", e);
      }
    }

    loadAndRehydrate();
    return () => {
      ctrl.abort();
    };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleApply = useCallback(() => {
    applyFilters(filtersRef.current);
  }, [applyFilters, filtersRef]);

  const handleClear = useCallback(() => {
    clearFilters();
    clearData();
    // WHY: clearData abort in-flight request ก่อน clear state
    // ไม่ต้อง abort ที่นี่อีกครั้ง — useInlineData จัดการเอง
  }, [clearFilters, clearData]);

  // WHY: toggleLockRef ป้องกัน double-fire จาก rapid click / touch+click
  // lock ถูก set synchronously ก่อน async → รับประกันว่า click ที่ 2 จะถูก block
  // ถ้าไม่มี lock: click ซ้ำ negate isRealRef → ยิง request ด้วยค่าเดิม
  const toggleLockRef = useRef(false);
  const handleToggleReal = useCallback(() => {
    if (toggleLockRef.current) return;
    const next = !isRealRef.current;
    isRealRef.current = next;
    setIsReal(next);
    if (appliedRef.current) {
      const promise = applyFiltersRef.current?.(filtersRef.current, next);
      if (promise) {
        toggleLockRef.current = true;
        promise.finally(() => {
          toggleLockRef.current = false;
        });
      }
    }
  }, [isRealRef, setIsReal, appliedRef, filtersRef]);

  const handleLogout = useCallback(async () => {
    try {
      await fetch(`${config.apiServer}/api/auth/logout`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
    } catch {
      // WHY: ไม่ block logout ถ้า network request ล้มเหลว
      // user ต้องออกได้เสมอแม้ backend ไม่ตอบ
    } finally {
      sessionStorage.clear();
      router.replace("/login");
    }
  }, [router]);

  const handleEditSaved = useCallback(() => {
    setEditPoint(null)
    refetchData()
  }, [refetchData])

  const handleDeleteRow = useCallback(() => {
    setEditPoint(null);
    refetchData();
  }, [refetchData]);

  const handleInsertedRow = useCallback(() => refetchData(), [refetchData]);

  const handleDotClick = useCallback(
    (point: ReturnType<typeof toChartPoint>) => {
      // WHY: ตรวจสองเงื่อนไข — privilege + ไม่ใช่ real data
      // real data ไม่ควร edit เพราะเป็น production record
      if (!isPrivileged(role) || isReal) return;
      setEditPoint(point);
    },
    [role, isReal],
  );

  const handleSettingsBack = useCallback(async () => {
    setShowSettings(false);
    if (filtersRef.current.specId) {
      // WHY: useInlineData เลิกใช้ cache แล้ว → จะ fetch fresh spec จาก DB เสมอเมื่อเรียก applyFilters
      if (appliedRef.current) {
        applyFilters(filtersRef.current);
      }
    }
  }, [applyFilters, appliedRef, filtersRef]);

  // ── Derived data ──────────────────────────────────────────────────────────
  // WHY: แยก chartData และ tableData
  // NP = No Production — ไม่ plot กราฟ แต่ยังแสดงในตาราง
  const tableData = useMemo(() => rawData.map(toChartPoint), [rawData])

  const chartData = useMemo(() =>
    tableData.filter(r => {
      const lot = (r.LotMO ?? '').trim().toUpperCase()
      if (lot !== 'NP') return true
      // NP ที่มีข้อมูลจริง → plot กราฟด้วย
      return [r.X1, r.X2, r.X3, r.X4, r.X5]
        .some(v => v != null && Number.isFinite(v) && v !== 0)
    }),
    [tableData]
  )

  const cpk = useMemo(
    () => (spec ? computeCpk(chartData, spec) : null),
    [chartData, spec],
  );
  const avgValue = useMemo(
    () =>
      chartData.length > 0
        ? chartData.reduce((s, d) => s + d.Avg, 0) / chartData.length
        : null,
    [chartData],
  );

  const xBarTicks = useMemo(() => {
    if (!spec) return undefined;
    return [...new Set(
      [spec.MinVal, spec.LCL, spec.CL, spec.UCL, spec.MaxVal]
    )].sort((a, b) => a - b);
  }, [spec]);

  const rTicks = useMemo(() => {
    if (!spec) return undefined;
    return [0, spec.R_CL, spec.R_UCL].sort((a, b) => a - b);
  }, [spec]);

  const xBarDomain = useMemo((): [number, number] => {
    if (!spec) return [0, 1]
    const allY = chartData.map((d) => d.Avg)
    const minY = Math.min(spec.MinVal, spec.LCL, ...(allY.length ? allY : [spec.CL]))
    const maxY = Math.max(spec.MaxVal, spec.UCL, ...(allY.length ? allY : [spec.CL]))
    const range = maxY - minY || 1
    const pad = range * 0.15
    return [
      Math.floor((minY - pad) * 100) / 100,
      Math.ceil((maxY + pad) * 100) / 100,
    ]
  }, [spec, chartData])

  const rDomain = useMemo((): [number, number] => {
    if (!spec) return [0, 1]
    const maxR = Math.max(spec.R_UCL, ...(chartData.length ? chartData.map((d) => d.r) : [0]))
    const pad = maxR * 0.1
    return [0, Math.ceil((maxR + pad) * 100) / 100]
  }, [spec, chartData])


  const xBarChartData = useMemo(() => {
    if (chartData.length > 0) return chartData;
    if (!spec) return [];
    return [{
      label: '', Avg: spec.CL, r: spec.R_CL,
      X1: null, X2: null, X3: null, X4: null, X5: null,
      LotMO: '', ID: 0
    } as any];
  }, [chartData, spec]);

  const rChartData = useMemo(() => {
    if (chartData.length > 0) return chartData;
    if (!spec) return [];
    return [{
      label: '', Avg: spec.CL, r: spec.R_CL,
      X1: null, X2: null, X3: null, X4: null, X5: null,
      LotMO: '', ID: 0
    } as any];
  }, [chartData, spec]);

  const tickInterval =
    chartData.length > 20 ? Math.ceil(chartData.length / 20) - 1 : 0;
  const initials = user ? user.slice(0, 2).toUpperCase() : "??";
  const showSkeleton = !applied || loading || refetching;

  if (!ready) return null;

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className={layoutStyles.root}>
      <div className={layoutStyles.bgGrid} />

      <header className={topbarStyles.topBar}>
        <div className={topbarStyles.brand}>
          <button
            className={topbarStyles.backBtn}
            onClick={() => router.push("/menu")}
            type="button"
            aria-label="Back to menu"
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
          <Link
            href="/menu"
            className={topbarStyles.brandName}
            style={{ textDecoration: "none" }}
          >
            SPC System
          </Link>
          <span className={topbarStyles.pageBreadcrumb}>
            / <span className={topbarStyles.breadcrumbCurrent}>In-line</span>
          </span>
        </div>
        <div className={topbarStyles.topRight}>
          <ThemeToggle />
          {isPrivileged(role) && (
            <button
              className={`${topbarStyles.dbToggle} ${isReal ? topbarStyles.dbToggleReal : ""}`}
              onClick={handleToggleReal}
              disabled={loading}
            >
              <Database size={13} />
            </button>
          )}
          {isPrivileged(role) && (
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
              className={`${topbarStyles.rolePill} ${role === "admin" ? topbarStyles.pillAdmin : topbarStyles.pillProd}`}
            >
              {rights || role}
            </span>
          </div>
          <button className={topbarStyles.logoutBtn} onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </header>

      <main className={layoutStyles.main}>
        {/* ── Filters ── */}
        <section className={filterStyles.filterSection}>
          <div className={filterStyles.filterGrid}>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Product Type</label>
              <FilterSelect
                value={String(filters.typeId ?? "")}
                options={typeOptions}
                onChange={handleTypeChange}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Model Name</label>
              <FilterSelect
                value={String(filters.fullModelId ?? "")}
                options={modelOptions}
                placeholder="— Select —"
                disabled={!filters.typeId}
                onChange={handleModelChange}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Process</label>
              <FilterSelect
                value={filters.processName ?? ""}
                options={processOptions}
                placeholder="— Select —"
                disabled={!filters.modelId}
                onChange={handleProcessChange}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Parameter</label>
              <FilterSelect
                value={filters.parameter ?? ""}
                options={paramOptions}
                placeholder="— Select —"
                disabled={!filters.processName}
                onChange={handleParameterChange}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Machine</label>
              <FilterSelect
                value={filters.machine ?? ""}
                options={machineOptions}
                placeholder="— Select —"
                disabled={!filters.parameter}
                onChange={handleMachineChange}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Start Date</label>
              <DateInput
                value={filters.startDate ?? ""}
                onChange={(val) => {
                  setFilters((p) => ({ ...p, startDate: val }));
                  if (filters.specId && val && filters.endDate)
                    loadShifts(filters.specId, val, filters.endDate, filters.fullModelId)
                }}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>End Date</label>
              <DateInput
                value={filters.endDate ?? ""}
                onChange={(val) => {
                  setFilters((p) => ({ ...p, endDate: val }));
                  if (filters.specId && filters.startDate && val)
                    loadShifts(filters.specId, filters.startDate, val, filters.fullModelId)
                }}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Shift</label>
              <FilterSelect
                value={filters.shift ?? ""}
                options={shiftOptions}
                onChange={(val) => setFilters((p) => ({ ...p, shift: val }))}
              />
            </div>
          </div>
          <div className={filterStyles.filterActions}>
            <button className={topbarStyles.btnSecondary} onClick={handleClear}>
              Clear
            </button>
            <button
              className={topbarStyles.btnPrimary}
              onClick={handleApply}
              disabled={
                loading ||
                !filters.specId ||
                !filters.startDate ||
                !filters.endDate
              }
            >
              {loading ? (
                <>
                  <RefreshCw size={13} className={topbarStyles.spinIcon} />{" "}
                  Loading…
                </>
              ) : (
                "Apply Filter"
              )}
            </button>
          </div>
          {error && <p className={filterStyles.errorMsg}>{error}</p>}
        </section>

        {/* ── Spec + KPI ── */}
        {showSkeleton && !error ? (
          <SkeletonSpecSection />
        ) : (
          applied &&
          spec && (
            <section className={specStyles.specSection}>
              <div className={specStyles.specCard}>
                <div className={specStyles.specCardHeader}>
                  <span className={specStyles.specCardTitle}>Drawing Spec</span>
                </div>
                <div className={specStyles.specCardProcess}>
                  <span className={specStyles.specProcessName}>
                    {filters.processName} — {filters.parameter}
                  </span>
                  <span className={specStyles.specMachine}>
                    {filters.machine}
                  </span>
                </div>
                <div className={specStyles.specLimitsTable}>
                  {[
                    { label: "MAX", value: spec.MaxVal, color: "#be123c" },
                    { label: "AVG", value: spec.AvgVal, color: "#059669" },
                    { label: "MIN", value: spec.MinVal, color: "#be123c" },
                    { label: "UCL", value: spec.UCL, color: "#d97706" },
                    { label: "CL", value: spec.CL, color: "#059669" },
                    { label: "LCL", value: spec.LCL, color: "#d97706" },
                    { label: "R-UCL", value: spec.R_UCL, color: "#be123c" },
                    { label: "R-CL", value: spec.R_CL, color: "#1a56db" },
                    { label: "R-LCL", value: spec.R_LCL, color: "#be123c" },
                  ].map((cell) => (
                    <div key={cell.label} className={specStyles.specCell}>
                      <span className={specStyles.specCellLabel}>
                        {cell.label}
                      </span>
                      <span
                        className={specStyles.specCellValue}
                        style={{ color: cell.color }}
                      >
                        {cell.value != null ? Number(cell.value).toFixed(2) : "—"}
                      </span>
                    </div>
                  ))}
                </div>
                <div className={specStyles.specCardFooter}>
                  <div className={specStyles.specSampling}>
                    <span className={specStyles.specSamplingLabel}>
                      Sampling:
                    </span>
                    <span className={specStyles.specSamplingValue}>
                      {spec.Frequency}
                    </span>
                  </div>
                  <div className={specStyles.specUnitBadge}>
                    <span className={specStyles.specUnitLabel}>Unit:</span>
                    <span className={specStyles.specUnitValue}>{spec.Unit || "μm"}</span>
                  </div>
                </div>
              </div>

              <div className={specStyles.specCardSide}>
                <div
                  className={[
                    specStyles.specCard,
                    specStyles.specCardKpi,
                    cpk == null
                      ? specStyles.kpiDefault
                      : cpk >= 1.33
                        ? specStyles.kpiCapable
                        : cpk >= 1.0
                          ? specStyles.kpiMarginal
                          : specStyles.kpiNotCap,
                  ].join(" ")}
                  style={
                    {
                      "--kpi-bg":
                        cpk == null
                          ? "transparent"
                          : cpk >= 1.33
                            ? "rgba(5,150,105,.06)"
                            : cpk >= 1.0
                              ? "rgba(217,119,6,.06)"
                              : "rgba(220,38,38,.06)",
                    } as React.CSSProperties
                  }
                >
                  <span className={specStyles.kpiLabel}>Cpk Index</span>
                  <span
                    className={specStyles.kpiValue}
                    style={{
                      color:
                        cpk == null
                          ? "var(--text-400)"
                          : cpk >= 1.33
                            ? "#059669"
                            : cpk >= 1.0
                              ? "#d97706"
                              : "#dc2626",
                    }}
                  >
                    {cpk != null ? cpk.toFixed(2) : "—"}
                  </span>
                  <span
                    className={specStyles.kpiSub}
                    style={{
                      color:
                        cpk == null
                          ? "var(--text-300)"
                          : cpk >= 1.33
                            ? "#059669"
                            : cpk >= 1.0
                              ? "#d97706"
                              : "#dc2626",
                    }}
                  >
                    {cpk == null
                      ? "No data"
                      : cpk >= 1.33
                        ? "✓ Capable"
                        : cpk >= 1.0
                          ? "△ Marginal"
                          : "✕ Not Capable"}
                  </span>
                </div>
                <div
                  className={`${specStyles.specCard} ${specStyles.specCardKpi} ${specStyles.kpiDefault}`}
                  style={
                    { "--kpi-bg": "rgba(26,86,219,.05)" } as React.CSSProperties
                  }
                >
                  <span className={specStyles.kpiLabel}>X̄ Average</span>
                  <span
                    className={specStyles.kpiValue}
                    style={{ color: "var(--accent-700)" }}
                  >
                    {avgValue != null ? avgValue.toFixed(2) : "—"}
                  </span>
                  <span
                    className={specStyles.kpiSub}
                    style={{ color: "var(--text-400)" }}
                  >
                    {spec.Unit} · {chartData.length} pts
                  </span>
                </div>
              </div>
            </section>
          )
        )}

        {/* ── Charts ── */}
        {showSkeleton && !error ? (
          <SkeletonChartSection />
        ) : (
          applied && spec && tableData.length > 0 && xBarChartData.length > 0 && (
            <section className={chartStyles.chartSection}>
              <div className={chartStyles.chartSectionToolbar}>
                <div className={chartStyles.chartSectionMeta}>
                  <span className={chartStyles.chartSectionTitle}>
                    Control Charts
                  </span>
                  <span className={chartStyles.chartSectionSub}>
                    {chartData.length} subgroups · {filters.processName} —{" "}
                    {filters.parameter}
                  </span>
                </div>
                <ExportButton
                  data={chartData}
                  spec={spec}
                  filters={filters}
                  isReal={isReal}
                />
              </div>

              {/* X-Bar Chart */}
              <div className={chartStyles.chartCard}>
                <div className={chartStyles.chartHeader}>
                  <h3 className={chartStyles.chartTitle}>X-Bar Chart</h3>
                  <div className={chartStyles.chartLegend}>
                    <LegendGroup
                      items={[
                        {
                          color: colors.error,
                          label: `MAX ${spec.MaxVal?.toFixed(2) ?? "—"} / MIN ${spec.MinVal?.toFixed(2) ?? "—"} ${spec.Unit}`,
                          dashed: true,
                        },
                        {
                          color: colors.warning,
                          label: `UCL ${spec.UCL?.toFixed(2) ?? '—'} / LCL ${spec.LCL?.toFixed(2) ?? '—'} ${spec.Unit}`,
                          dashed: true,
                        },
                        {
                          color: colors.cl,
                          label: `CL ${spec.CL?.toFixed(2) ?? '—'} ${spec.Unit}`,
                          solid: true,
                        },
                      ]}
                    />
                    <button
                      className={chartStyles.tableToggleBtn}
                      onClick={() => setShowXBarTable((p) => !p)}
                      aria-pressed={showXBarTable}
                    >
                      {showXBarTable ? "Chart" : "Table"}
                    </button>
                  </div>
                </div>
                {showXBarTable ? (
                  // InlinePage.tsx — SPCDataTable ทั้ง 2 ตัว เพิ่ม fullModelId
                  <SPCDataTable
                    data={tableData}
                    spec={spec}
                    specId={filters.specId!}
                    processId={filters.processId}
                    fullModelId={filters.fullModelId}
                    mode="xbar"
                    isAdmin={isPrivileged(role) && !isReal}
                    isReal={isReal}
                    onEdit={isPrivileged(role) && !isReal ? handleDotClick : undefined}
                    onDeleted={handleDeleteRow}
                    onInserted={handleInsertedRow}
                  />
                ) : (
                  <div className={chartStyles.chartWrap}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={xBarChartData} margin={{ top: 16, right: 56, left: 0, bottom: 80 }}>
                        <defs>
                          <linearGradient
                            id="xbarGrad"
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
                          strokeDasharray="0"
                        />
                        <XAxis
                          dataKey="label"
                          stroke={colors.axis}
                          tick={{
                            fontSize: 14,
                            dy: 10,
                            dx: 14,
                            fill: colors.axis,
                          }}
                          tickLine={false}
                          axisLine={{ stroke: colors.axis, strokeOpacity: 0.4 }}
                          angle={40}
                          textAnchor="start"
                          interval={tickInterval}
                          height={90}
                          tickFormatter={(val: string) =>
                            formatThaiDateTime(val)
                          }
                        />
                        <YAxis
                          domain={xBarDomain}
                          ticks={xBarTicks}
                          interval={0}
                          tick={(props: any) => {
                            const { x, y, payload } = props;
                            const val = payload.value;
                            let fill = "#111827";
                            if (spec) {
                              if (Math.abs(val - spec.MaxVal) < 0.01 || Math.abs(val - spec.MinVal) < 0.01) fill = colors.error;
                              else if (spec.UCL != null && Math.abs(val - spec.UCL) < 0.01) fill = colors.warning;
                              else if (spec.LCL != null && Math.abs(val - spec.LCL) < 0.01) fill = colors.warning;
                              else if (spec.CL != null && Math.abs(val - spec.CL) < 0.01) fill = colors.cl;
                            }
                            return (
                              <text x={x - 8} y={y + 4} textAnchor="end" fill={fill} fontSize={16} fontWeight={700}>
                                {val.toFixed(2)}
                              </text>
                            );
                          }}
                          tickLine={false}
                          axisLine={false}
                          width={85}
                          allowDataOverflow={false}
                        />
                        <Tooltip
                          content={<XBarTooltip spec={spec} />}
                          cursor={{
                            stroke: colors.axis,
                            strokeWidth: 1,
                            strokeDasharray: "4 2",
                            opacity: 0.5,
                          }}
                        />
                        <ReferenceLine y={spec.MaxVal} stroke={colors.error} strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85} ifOverflow="extendDomain" />
                        <ReferenceLine y={spec.MinVal} stroke={colors.error} strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85} ifOverflow="extendDomain" />
                        <ReferenceLine y={spec.UCL} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85} ifOverflow="extendDomain" />
                        <ReferenceLine y={spec.LCL} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85} ifOverflow="extendDomain" />
                        <ReferenceLine y={spec.CL} stroke={colors.cl} strokeWidth={1.5} strokeOpacity={0.55} ifOverflow="extendDomain" />
                        <Area
                          type="linear"
                          dataKey="Avg"
                          stroke="none"
                          fill="url(#xbarGrad)"
                          dot={false}
                          activeDot={false}
                          legendType="none"
                          isAnimationActive={chartData.length < 200}
                        />
                        <Line
                          type="linear"
                          dataKey="Avg"
                          stroke={colors.accent}
                          strokeWidth={2.5}
                          strokeOpacity={0.95}
                          dot={(p: DotRendererProps) => (
                            <DotRenderer
                              key={`xb-${p.payload?.ID}-${p.payload?.Avg}`}
                              {...p}
                              spec={spec}
                              valueKey="avg"
                              isAdmin={isPrivileged(role) && !isReal}
                              onClick={handleDotClick}
                            />
                          )}
                          activeDot={(p: any) => (
                            <DotRenderer
                              {...p}
                              spec={spec}
                              valueKey="avg"
                              active
                              isAdmin={isPrivileged(role) && !isReal}
                              onClick={handleDotClick}
                            />
                          )}
                          isAnimationActive={chartData.length < 200}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* R Chart */}
              <div className={chartStyles.chartCard}>
                <div className={chartStyles.chartHeader}>
                  <h3 className={chartStyles.chartTitle}>R-Chart</h3>
                  <div className={chartStyles.chartLegend}>
                    <LegendGroup
                      items={[
                        {
                          color: colors.error,
                          label: `R-UCL ${spec.R_UCL?.toFixed(2) ?? '—'} / R-LCL ${spec.R_LCL?.toFixed(2) ?? '—'} ${spec.Unit}`,
                          dashed: true,
                        },
                        {
                          color: colors.rCl,
                          label: `R-CL ${spec.R_CL?.toFixed(2) ?? '—'} ${spec.Unit}`,
                          solid: true,
                        },
                      ]}
                    />
                    {/* <button
                      className={chartStyles.tableToggleBtn}
                      onClick={() => setShowRTable((p) => !p)}
                      aria-pressed={showRTable}
                    >
                      {showRTable ? "Chart" : "Table"}
                    </button> */}
                  </div>
                </div>
                {showRTable ? (
                  <SPCDataTable
                    data={tableData}
                    spec={spec}
                    specId={filters.specId!}
                    processId={filters.processId}
                    fullModelId={filters.fullModelId} 
                    mode="r"
                    isAdmin={isPrivileged(role) && !isReal}
                    isReal={isReal}   // FIX: เพิ่มบรรทัดนี้
                    onEdit={
                      isPrivileged(role) && !isReal ? handleDotClick : undefined
                    }
                    onDeleted={handleDeleteRow}
                    onInserted={handleInsertedRow}
                  />
                ) : (
                  <div className={chartStyles.chartWrap}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={rChartData} margin={{ top: 16, right: 56, left: 0, bottom: 80 }}>
                        <defs>
                          <linearGradient
                            id="rGrad"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="0%"
                              stopColor={colors.success}
                              stopOpacity={0.12}
                            />
                            <stop
                              offset="100%"
                              stopColor={colors.success}
                              stopOpacity={0}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          stroke={colors.grid}
                          vertical={false}
                          strokeDasharray="0"
                        />
                        <XAxis
                          dataKey="label"
                          stroke={colors.axis}
                          tick={{
                            fontSize: 14,
                            dy: 10,
                            dx: 14,
                            fill: colors.axis,
                          }}
                          tickLine={false}
                          axisLine={{ stroke: colors.axis, strokeOpacity: 0.4 }}
                          angle={40}
                          textAnchor="start"
                          interval={tickInterval}
                          height={90}
                          tickFormatter={(val: string) =>
                            formatThaiDateTime(val)
                          }
                        />
                        <YAxis
                          domain={rDomain}
                          ticks={rTicks}
                          tick={(props: any) => {
                            const { x, y, payload } = props;
                            const val = payload.value;
                            let fill = "#111827";
                            if (spec) {
                              if (spec.R_UCL != null && Math.abs(val - spec.R_UCL) < 0.01) fill = colors.error;
                              else if (spec.R_LCL != null && Math.abs(val - spec.R_LCL) < 0.01) fill = colors.error;
                              else if (spec.R_CL != null && Math.abs(val - spec.R_CL) < 0.01) fill = colors.cl;
                            }
                            return (
                              <text x={x - 8} y={y + 4} textAnchor="end" fill={fill} fontSize={16} fontWeight={700}>
                                {val.toFixed(2)}
                              </text>
                            );
                          }}
                          tickLine={false}
                          axisLine={false}
                          width={85}
                          allowDataOverflow={false}
                        />
                        <Tooltip
                          content={<RTooltip spec={spec} />}
                          cursor={{
                            stroke: colors.axis,
                            strokeWidth: 1,
                            strokeDasharray: "4 2",
                            opacity: 0.5,
                          }}
                        />
                        <ReferenceLine y={spec.R_UCL} stroke={colors.error} strokeDasharray="5 3" strokeWidth={1.5} strokeOpacity={0.85} ifOverflow="extendDomain" />
                        <ReferenceLine y={spec.R_CL} stroke={colors.rCl} strokeWidth={1.5} strokeOpacity={0.55} ifOverflow="extendDomain" />
                        <ReferenceLine y={spec.R_LCL} stroke={colors.error} strokeDasharray="5 3" strokeWidth={1.5} strokeOpacity={0.85} ifOverflow="extendDomain" />
                        <ReferenceLine y={0} stroke={colors.axis} strokeDasharray="2 2" strokeWidth={1} strokeOpacity={0.3} ifOverflow="extendDomain" />
                        <Area
                          type="linear"
                          dataKey="r"
                          stroke="none"
                          fill="url(#rGrad)"
                          dot={false}
                          activeDot={false}
                          legendType="none"
                          isAnimationActive={chartData.length < 200}
                        />
                        <Line
                          type="linear"
                          dataKey="r"
                          stroke={colors.success}
                          strokeWidth={2.5}
                          strokeOpacity={0.95}
                          dot={(p: DotRendererProps) => (
                            <DotRenderer
                              key={`r-${p.payload?.ID}-${p.payload?.r}`}
                              {...p}
                              spec={spec}
                              valueKey="r"
                              isAdmin={isPrivileged(role) && !isReal}
                              onClick={handleDotClick}
                            />
                          )}
                          activeDot={(p: any) => (
                            <DotRenderer
                              {...p}
                              spec={spec}
                              valueKey="r"
                              active
                              isAdmin={isPrivileged(role) && !isReal}
                              onClick={handleDotClick}
                            />
                          )}
                          isAnimationActive={chartData.length < 200}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </section>
          )
        )}

        {applied && spec && tableData.length === 0 && !loading && (
          <div className={layoutStyles.emptyState}>
            <p>No data found for the selected filters.</p>
          </div>
        )}
      </main>

      {editPoint && spec && (
        <EditModal
          point={editPoint}
          spec={spec}
          processId={filters.processId}
          onClose={() => setEditPoint(null)}
          onSaved={handleEditSaved}
          onDelete={handleDeleteRow}
        />
      )}
      {showSettings && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "var(--surface-0)",
            overflowY: "auto",
          }}
        >
          <SettingPage onBack={handleSettingsBack} />
        </div>
      )}
    </div>
  );
}