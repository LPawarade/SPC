// refrigerator/TrendTab.tsx — Trend tab UI
import React from "react";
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
import { RefreshCw, Plus } from "lucide-react";
import FilterSelect from "@/app/components/FilterSelect";
import DateInput from "@/app/components/DateInput";
import TimeInput from "@/app/components/TimeInput";
import {
  SkeletonSpecSection,
  SkeletonChartSection,
} from "@/app/components/SkeletonDashboard";
import { OfflineDot } from "@/app/components/OfflineDot";
import { getTempStatus } from "@/app/lib/offlineTypes";
import { formatMonthDisplay, fmtDate, fmtTime } from "@/app/lib/offlineUtils";
import filterStyles from "../styles/filter.module.css";
import topbarStyles from "../styles/topbar.module.css";
import specStyles from "@/app/components/styles/spec.module.css";
import chartStyles from "../styles/chart.module.css";
import tableStyles from "../styles/table.module.css";
import layoutStyles from "../styles/layout.module.css";
import { useColResize, ResizeHandle } from "../TableResize";
import {
  STATUS_COLOR,
  EMPTY_DRAFT,
  type TrendChartPoint,
  SHIFT_COLOR,
} from "./types";
import { TrendTooltip } from "./tooltips";
import type { useRefrigeratorPage } from "./useRefrigeratorPage";

type S = ReturnType<typeof useRefrigeratorPage>;

export default function TrendTab({ s }: { s: S }) {
  return (
    <>
      <section className={filterStyles.filterSection}>
        <div
          className={`${filterStyles.filterGrid} ${filterStyles.filterGrid3col}`}
        >
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Type</label>
            <FilterSelect
              value={s.selectedTypeId ? String(s.selectedTypeId) : "— Select —"}
              options={[...s.typeOptions]}
              onChange={(v) => {
                s.setSelectedTypeId(v ? Number(v) : null);
                s.setSelectedModel("— Select —");
                s.setTMachineNo("");
                s.setTApplied(false);
                s.setTRecords([]);
              }}
            />
          </div>
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Model</label>
            <FilterSelect
              value={s.selectedModel}
              options={s.modelOptions}
              disabled={!s.selectedTypeId}
              onChange={(v) => {
                s.setSelectedModel(v);
                s.setTMachineNo("");
                s.setTApplied(false);
                s.setTRecords([]);
              }}
            />
          </div>
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Machine No.</label>
            <FilterSelect
              value={s.tMachineNo}
              options={s.trendMachineOptions}
              disabled={!s.selectedModel || s.selectedModel === "— Select —"}
              onChange={(v) => {
                s.setTMachineNo(v);
                s.setTApplied(false);
                s.setTRecords([]);
              }}
            />
          </div>
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Year</label>
            <FilterSelect
              value={s.tYear}
              options={s.availableYears}
              disabled={!s.tMachineNo}
              onChange={(v) => {
                s.setTYear(v);
                s.setTMonth("");
                s.setTApplied(false);
                s.setTRecords([]);
              }}
            />
          </div>
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Month</label>
            <FilterSelect
              value={s.tMonth}
              options={s.trendMonths.map((m) => ({
                value: m,
                label: new Date(m + "-01").toLocaleString("en", {
                  month: "long",
                }),
              }))}
              disabled={!s.tYear}
              onChange={(v) => {
                s.setTMonth(v);
                s.setTApplied(false);
                s.setTRecords([]);
              }}
            />
          </div>
          <div /> {/* placeholder */}
        </div>
        <div className={filterStyles.filterActions}>
          <button
            className={topbarStyles.btnSecondary}
            onClick={() => {
              s.setTApplied(false);
              s.setTRecords([]);
              s.setSelectedTypeId(null);
              s.setSelectedModel("— Select —");
              s.setTMachineNo("");
              s.setTYear("");
              s.setTMonth("");
              s.setRealError(null);
            }}
          >
            Clear
          </button>
          <button
            className={topbarStyles.btnPrimary}
            onClick={s.handleTrendApply}
            disabled={s.tLoading || !s.tMonth}
          >
            {s.tLoading ? (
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
        {s.realError && <p className={filterStyles.errorMsg}>{s.realError}</p>}
      </section>

      {s.showTrendSkeleton ? (
        <>
          <SkeletonSpecSection
            labels={["Spec Max", "UCL", "CL", "LCL", "Spec Min", "Avg"]}
            kpiLabels={["OK", "Warn"]}
          />
          <SkeletonChartSection variant="trend" />
        </>
      ) : (
        s.tApplied && (
          <>
            <section className={specStyles.specSection}>
              <div className={specStyles.specCard}>
                <div className={specStyles.specCardHeader}>
                  <span className={specStyles.specCardTitle}>
                    Refrigerator Temp Spec
                  </span>
                </div>
                <div className={specStyles.specCardProcess}>
                  <span className={specStyles.specProcessName}>
                    {s.trendSpec.process}
                  </span>
                  <span className={specStyles.specMachine}>
                    {s.trendSpec.machineNo} · {s.trendSpec.model}
                  </span>
                </div>
                <div className={specStyles.specLimitsTable}>
                  {s
                    .getTempSpecCells(
                      s.trendSpec,
                      s.tRecords.length > 0
                        ? s.tRecords.reduce((a, r) => a + r.temp, 0) /
                            s.tRecords.length
                        : null,
                    )
                    .map((c) => (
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
                      {s.tRecords.length} pts
                    </span>
                  </div>
                  <div className={specStyles.specUnitBadge}>
                    <span className={specStyles.specUnitLabel}>Unit:</span>
                    <span className={specStyles.specUnitValue}>
                      {s.trendSpec.unit}
                    </span>
                  </div>
                </div>
              </div>
              <div className={specStyles.specCardSide}>
                {/* KPI 1: OOC or Status */}
                <div
                  className={`${specStyles.specCard} ${specStyles.specCardKpi} ${
                    s.tCountOoc > 0
                      ? specStyles.kpiNotCap
                      : specStyles.kpiCapable
                  }`}
                  style={
                    {
                      "--kpi-bg":
                        s.tCountOoc > 0
                          ? "rgba(220,38,38,.06)"
                          : "rgba(5,150,105,.06)",
                    } as React.CSSProperties
                  }
                >
                  <span className={specStyles.kpiLabel}>
                    {s.tCountOoc > 0 ? "OOC" : "Status"}
                  </span>
                  <span
                    className={specStyles.kpiValue}
                    style={{ color: s.tCountOoc > 0 ? "#dc2626" : "#059669" }}
                  >
                    {s.tRecords.length > 0
                      ? s.tCountOoc > 0
                        ? s.tCountOoc
                        : s.tCountOk
                      : "---"}
                  </span>
                  <span
                    className={specStyles.kpiSub}
                    style={{ color: s.tCountOoc > 0 ? "#dc2626" : "#059669" }}
                  >
                    {s.tRecords.length === 0
                      ? "No data"
                      : s.tCountOoc > 0
                        ? "Points OOC"
                        : `${s.tCountOk} in spec`}
                  </span>
                </div>

                {/* KPI 2: Warn */}
                <div
                  className={`${specStyles.specCard} ${specStyles.specCardKpi} ${
                    s.tCountWarn > 0
                      ? specStyles.kpiMarginal
                      : specStyles.kpiDefault
                  }`}
                  style={
                    {
                      "--kpi-bg":
                        s.tCountWarn > 0
                          ? "rgba(217,119,6,.06)"
                          : "transparent",
                    } as React.CSSProperties
                  }
                >
                  <span className={specStyles.kpiLabel}>Warn</span>
                  <span
                    className={specStyles.kpiValue}
                    style={{
                      color: s.tCountWarn > 0 ? "#d97706" : "var(--text-300)",
                    }}
                  >
                    {s.tRecords.length > 0 ? s.tCountWarn : "---"}
                  </span>
                  <span
                    className={specStyles.kpiSub}
                    style={{
                      color: s.tCountWarn > 0 ? "#d97706" : "var(--text-300)",
                    }}
                  >
                    {s.tRecords.length === 0
                      ? "No data"
                      : s.tCountWarn > 0
                        ? "Near limit"
                        : "All clear"}
                  </span>
                </div>
              </div>
            </section>

            {s.tChartData.length > 0 && (
              <>
                <div className={chartStyles.chartSectionToolbar}>
                  <div className={chartStyles.chartSectionMeta}>
                    <span className={chartStyles.chartSectionTitle}>
                      Temperature Trend Chart
                    </span>
                    <span className={chartStyles.chartSectionSub}>
                      {s.tChartData.length} points ·{" "}
                      {formatMonthDisplay(s.tMonth)}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      onClick={s.handleExport}
                      disabled={s.exporting || s.tRecords.length === 0}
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
                        textTransform: "uppercase" as const,
                        cursor: s.exporting ? "wait" : "pointer",
                        background: s.exporting
                          ? "var(--accent-50)"
                          : "var(--surface-0)",
                        color: s.exporting
                          ? "var(--accent-700)"
                          : "var(--text-500)",
                        opacity: s.tRecords.length === 0 ? 0.38 : 1,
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
                        {s.exporting ? "Exporting..." : "Export to Excel"}
                      </span>
                    </button>
                  </div>
                </div>
                <div className={chartStyles.chartCard}>
                  <div className={chartStyles.chartHeader}>
                    <h3 className={chartStyles.chartTitle}>
                      Temperature Monitoring
                    </h3>
                    <div className={chartStyles.chartLegend}>
                      {[
                        {
                          color: s.colors.accent,
                          label: "Temp",
                          dash: false,
                        },
                        {
                          color: s.colors.error,
                          label: `Spec ${s.trendSpec.max}/${s.trendSpec.min} ${s.trendSpec.unit}`,
                          dash: true,
                        },
                        ...(s.trendSpec.ucl != null
                          ? [
                              {
                                color: s.colors.warning,
                                label: `UCL ${s.trendSpec.ucl}/LCL ${s.trendSpec.lcl} ${s.trendSpec.unit}`,
                                dash: true,
                              },
                            ]
                          : []),
                        ...(s.trendSpec.cl != null
                          ? [
                              {
                                color: s.colors.cl,
                                label: `CL ${s.trendSpec.cl} ${s.trendSpec.unit}`,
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
                        onClick={() => s.setShowTTable((p) => !p)}
                        aria-pressed={s.showTTable}
                      >
                        {s.showTTable ? "Chart" : "Table"}
                      </button>
                    </div>
                  </div>

                  {!s.showTTable ? (
                    <_TrendChart s={s} />
                  ) : (
                    <_TrendTable s={s} />
                  )}
                </div>
              </>
            )}
            {s.tApplied && s.tChartData.length === 0 && !s.tLoading && (
              <div className={layoutStyles.emptyState}>
                <p>No records found for {formatMonthDisplay(s.tMonth)}.</p>
              </div>
            )}
          </>
        )
      )}
    </>
  );
}

/* ── Trend Chart (=showTTable false) ────────────────────────────────── */
function _TrendChart({ s }: { s: S }) {
  return (
    <div className={chartStyles.chartWrap}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={s.tChartData}
          margin={{ top: 16, right: 24, left: 0, bottom: 40 }}
        >
          <defs>
            <linearGradient id="tGradRefrig" x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={s.colors.accent}
                stopOpacity={0.12}
              />
              <stop offset="100%" stopColor={s.colors.accent} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={s.colors.grid} vertical={false} />
          <XAxis
            dataKey="label"
            stroke={s.colors.axis}
            tick={{ fontSize: 9, dy: 8, fill: s.colors.axis }}
            tickLine={false}
            axisLine={{ stroke: s.colors.axis, strokeOpacity: 0.4 }}
            angle={40}
            textAnchor="start"
            interval={s.tTickInterval}
            height={80}
          />
          <YAxis
            domain={s.tDomain}
            ticks={s.tTicks}
            interval={0}
            tick={{ fontSize: 11, fill: s.colors.axis }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => v.toFixed(1)}
            width={52}
          />
          <Tooltip
            content={<TrendTooltip spec={s.trendSpec} />}
            cursor={{
              stroke: s.colors.axis,
              strokeWidth: 1,
              strokeDasharray: "4 2",
              opacity: 0.5,
            }}
          />
          <ReferenceLine
            y={s.trendSpec.max}
            stroke={s.colors.error}
            strokeDasharray="7 4"
            strokeWidth={1.5}
            strokeOpacity={0.85}
          />
          <ReferenceLine
            y={s.trendSpec.min}
            stroke={s.colors.error}
            strokeDasharray="7 4"
            strokeWidth={1.5}
            strokeOpacity={0.85}
          />
          {s.trendSpec.ucl != null && (
            <ReferenceLine
              y={s.trendSpec.ucl}
              stroke={s.colors.warning}
              strokeDasharray="5 3"
              strokeWidth={1.2}
              strokeOpacity={0.85}
            />
          )}
          {s.trendSpec.lcl != null && (
            <ReferenceLine
              y={s.trendSpec.lcl}
              stroke={s.colors.warning}
              strokeDasharray="5 3"
              strokeWidth={1.2}
              strokeOpacity={0.85}
            />
          )}
          {s.trendSpec.cl != null && (
            <ReferenceLine
              y={s.trendSpec.cl}
              stroke={s.colors.cl}
              strokeWidth={1.5}
              strokeOpacity={0.6}
            />
          )}
          <Area
            type="monotone"
            dataKey="temp"
            stroke="none"
            fill="url(#tGradRefrig)"
            dot={false}
            activeDot={false}
            legendType="none"
            isAnimationActive={s.tChartData.length < 200}
          />
          <Line
            type="monotone"
            dataKey="temp"
            stroke={s.colors.accent}
            strokeWidth={2.5}
            strokeOpacity={0.95}
            dot={(p: {
              cx?: number;
              cy?: number;
              payload?: TrendChartPoint;
            }) => (
              <OfflineDot
                key={`tr-${p.payload?.id}`}
                cx={p.cx}
                cy={p.cy}
                status={p.payload?.status ?? "ok"}
                isAdmin={s.isAdmin && !s.isReal}
                onClick={() => p.payload && s.handleDotClick(p.payload.id)}
              />
            )}
            activeDot={false}
            isAnimationActive={s.tChartData.length < 200}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ── Trend Table (=showTTable true) ─────────────────────────────────── */
function _TrendTable({ s }: { s: S }) {
  const { widths, onResizeStart } = useColResize({
    date: 220,
    shift: 100,
    temp: 180,
    status: 160,
    actions: 250,
  });

  return (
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
            {s.tRecords.length} records
          </span>
          <span className={tableStyles.summarySep} />
          {s.tCountOk > 0 && (
            <span
              className={`${tableStyles.summaryItem} ${tableStyles.summaryOk}`}
            >
              <span
                className={tableStyles.summaryDot}
                style={{ background: "#059669" }}
              />
              {s.tCountOk} OK
            </span>
          )}
          {s.tCountWarn > 0 && (
            <span
              className={`${tableStyles.summaryItem} ${tableStyles.summaryWarn}`}
            >
              <span
                className={tableStyles.summaryDot}
                style={{ background: "#d97706" }}
              />
              {s.tCountWarn} Warn
            </span>
          )}
          {s.tCountOoc > 0 && (
            <span
              className={`${tableStyles.summaryItem} ${tableStyles.summaryOoc}`}
            >
              <span
                className={tableStyles.summaryDot}
                style={{ background: "#dc2626" }}
              />
              {s.tCountOoc} OOC
            </span>
          )}
        </div>
        {s.isAdmin && (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className={tableStyles.hintCount}>
              {s.tRecords.length} rows
            </span>
            <button
              className={`${tableStyles.insertBtn} ${s.showDailyInsert ? tableStyles.insertBtnActive : ""}`}
              onClick={() => {
                s.setShowDailyInsert((p) => !p);
                s.setDailyInsertError(null);
              }}
              type="button"
            >
              <Plus size={11} />
              {s.showDailyInsert ? "Cancel" : "Insert Row"}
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
            <col style={{ width: widths.date }} />
            <col style={{ width: widths.shift }} />
            <col style={{ width: widths.temp }} />
            <col style={{ width: widths.status }} />
            {s.isAdmin && <col style={{ width: widths.actions }} />}
          </colgroup>
          <thead>
            <tr>
              <th className={tableStyles.th}>
                Date / Time
                <ResizeHandle
                  colKey="date"
                  onResizeStart={onResizeStart}
                  className={tableStyles.resizeHandle}
                />
              </th>
              <th className={tableStyles.th}>
                Shift
                <ResizeHandle
                  colKey="shift"
                  onResizeStart={onResizeStart}
                  className={tableStyles.resizeHandle}
                />
              </th>
              <th className={`${tableStyles.th} ${tableStyles.thNum}`}>
                Temp ({s.trendSpec.unit})
                <ResizeHandle
                  colKey="temp"
                  onResizeStart={onResizeStart}
                  className={tableStyles.resizeHandle}
                />
              </th>
              <th className={tableStyles.th}>
                Status
                <ResizeHandle
                  colKey="status"
                  onResizeStart={onResizeStart}
                  className={tableStyles.resizeHandle}
                />
              </th>
              {s.isAdmin && (
                <th className={tableStyles.th}>
                  Actions
                  <ResizeHandle
                    colKey="actions"
                    onResizeStart={onResizeStart}
                    className={tableStyles.resizeHandle}
                  />
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {s.tRecords.map((rec, i) => {
              const st = getTempStatus(rec.temp, s.trendSpec);
              const isDeleting = s.deletingId === rec.id;
              const isConfirm = s.confirmDelId === rec.id;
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
                  onClick={() => s.setConfirmDelId(null)}
                  onDoubleClick={() =>
                    s.isAdmin && !s.isReal && s.setEditRecord(rec)
                  }
                >
                  <td className={`${tableStyles.td} ${tableStyles.tdMono}`}>
                    {fmtDate(rec.date)} {fmtTime(rec.time)}
                  </td>
                  <td className={tableStyles.td}>
                    <span className={tableStyles.shiftBadge}>
                      {rec.shift || "—"}
                    </span>
                  </td>
                  <td
                    className={`${tableStyles.td} ${tableStyles.tdNum} ${tableStyles.tdMono} ${tableStyles.tdPrimary}`}
                  >
                    {rec.temp.toFixed(2)}
                  </td>
                  <td className={tableStyles.td}>
                    <span
                      className={`${tableStyles.statusBadge} ${st === "ok" ? tableStyles.status_ok : st === "warn" ? tableStyles.status_warn : tableStyles.status_ooc}`}
                    >
                      <span
                        className={tableStyles.statusDot}
                        style={{ background: STATUS_COLOR[st] }}
                      />
                      {st === "ok" ? "OK" : st === "warn" ? "Warn" : "OOC"}
                    </span>
                  </td>
                  {s.isAdmin && (
                    <td
                      className={`${tableStyles.td} ${tableStyles.tdActions}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className={tableStyles.tdActionsInner}>
                        <button
                          className={tableStyles.editBtn}
                          onClick={() => s.setEditRecord(rec)}
                          type="button"
                        >
                          Edit
                        </button>
                        <button
                          className={`${tableStyles.deleteBtn} ${isConfirm ? tableStyles.deleteBtnConfirm : ""}`}
                          onClick={() => s.handleDeleteRow(rec.id)}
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
                            onClick={() => s.setConfirmDelId(null)}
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
      {s.isAdmin && s.showInsert && (
        <div className={tableStyles.insertPanel}>
          <div className={tableStyles.insertPanelHeader}>
            <span className={tableStyles.insertPanelTitle}>+ New Record</span>
            {s.insertError && (
              <span className={tableStyles.insertPanelError}>
                {s.insertError}
              </span>
            )}
          </div>
          <div className={tableStyles.insertPanelFields}>
            <div
              className={tableStyles.insertField}
              style={{ width: 148, flex: "none" }}
            >
              <label className={tableStyles.insertLabel}>Date</label>
              <DateInput
                value={s.draft.date}
                onChange={(v) => s.setDraft((p) => ({ ...p, date: v }))}
              />
            </div>
            <div
              className={tableStyles.insertField}
              style={{ width: 112, flex: "none" }}
            >
              <label className={tableStyles.insertLabel}>Time</label>
              <TimeInput
                value={s.draft.time}
                onChange={(v) => s.setDraft((p) => ({ ...p, time: v }))}
              />
            </div>
            <div
              className={tableStyles.insertField}
              style={{ width: 56, flex: "none" }}
            >
              <label className={tableStyles.insertLabel}>Shift</label>
              <div
                className={tableStyles.insertShiftDerived}
                title="Auto-derived from time"
                style={{
                  color:
                    s.derivedShift != null && s.derivedShift !== "—"
                      ? s.derivedShift === "A"
                        ? SHIFT_COLOR.A
                        : s.derivedShift === "B"
                          ? SHIFT_COLOR.B
                          : SHIFT_COLOR.C
                      : "var(--text-300)",
                }}
              >
                {s.derivedShift ?? "—"}
              </div>
            </div>
            <div
              className={tableStyles.insertField}
              style={{ width: 120, flex: "none" }}
            >
              <label className={tableStyles.insertLabel}>
                Temp ({s.trendSpec.unit})
              </label>
              <input
                type="number"
                step="0.01"
                placeholder="0.00"
                className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`}
                value={s.draft.temp}
                onChange={(e) =>
                  s.setDraft((p) => ({ ...p, temp: e.target.value }))
                }
              />
            </div>
            <div
              className={tableStyles.insertField}
              style={{ width: 90, flex: "none" }}
            >
              <label className={tableStyles.insertLabel}>Status</label>
              <div
                className={tableStyles.insertPreview}
                style={{
                  color: s.draftStatus
                    ? STATUS_COLOR[s.draftStatus]
                    : "var(--text-300)",
                }}
              >
                {s.draftStatus ? s.draftStatus.toUpperCase() : "—"}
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
              <label className={tableStyles.insertLabel}>&nbsp;</label>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  className={tableStyles.clearInsertBtn}
                  onClick={() => {
                    s.setDraft(EMPTY_DRAFT);
                    s.setInsertError(null);
                  }}
                  disabled={s.inserting}
                  type="button"
                >
                  Clear
                </button>
                <button
                  className={tableStyles.saveInsertBtn}
                  onClick={s.handleInsert}
                  disabled={s.inserting || !s.draftValid}
                  type="button"
                >
                  {s.inserting ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          </div>
          <div className={tableStyles.shiftLegend}>
            <span style={{ color: SHIFT_COLOR.A }}>● A 07:00-15:09</span>
            <span style={{ color: SHIFT_COLOR.B }}>● B 15:10-22:59</span>
            <span style={{ color: SHIFT_COLOR.C }}>● C 23:00-06:59</span>
          </div>
        </div>
      )}
    </div>
  );
}
