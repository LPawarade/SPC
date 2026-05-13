// weight/WeightContent.tsx — Main UI content for WeightPage
import React from "react";
import {
  LineChart, Line, YAxis, XAxis, CartesianGrid,
  Tooltip, ReferenceLine, ResponsiveContainer, Area,
} from "recharts";
import { RefreshCw, Plus } from "lucide-react";
import FilterSelect from "@/app/components/FilterSelect";
import DateInput from "@/app/components/DateInput";
import TimeInput from "@/app/components/TimeInput";
import { SkeletonSpecSection, SkeletonChartSection } from "@/app/components/SkeletonDashboard";
import { OfflineDot } from "@/app/components/OfflineDot";
import { formatMonthDisplay, fmtDate, fmtTime } from "@/app/lib/offlineUtils";
import filterStyles from "../styles/filter.module.css";
import topbarStyles from "../styles/topbar.module.css";
import specStyles from "@/app/components/styles/spec.module.css";
import chartStyles from "../styles/chart.module.css";
import tableStyles from "../styles/table.module.css";
import layoutStyles from "../styles/layout.module.css";
import { useColResize, ResizeHandle } from "../TableResize";
import { STATUS_COLOR, SHIFT_COLOR, getIStatus, type IChartPoint } from "./types";
import { ITooltip, MRTooltip } from "./tooltips";
import { LegendGroup } from "@/app/components/InlineChartPrimitives";
import type { useWeightPage } from "./useWeightPage";

type S = ReturnType<typeof useWeightPage>;

export default function WeightContent({ s }: { s: S }) {
  return (
    <>
      <section className={filterStyles.filterSection}>
        <div className={filterStyles.filterGrid}>
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Parameter</label>
            <FilterSelect
              value={s.parameter}
              options={[
                { value: "adhesive", label: "Adhesive amount" },
                { value: "oil", label: "Oil Amount after Oil fill" },
              ]}
              onChange={(v) => {
                s.setParameter(v as any);
                s.setSelectedTypeId(null);
                s.setSelectedModel("ALL");
                s.setMachineNo("");
                s.setApplied(false);
                s.setRecords([]);
              }}
            />
          </div>
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Type</label>
            <FilterSelect
              value={s.selectedTypeId ? String(s.selectedTypeId) : "— Select —"}
              options={s.typeOptions}
              disabled={!s.parameter}
              onChange={(v) => {
                s.setSelectedTypeId(v ? Number(v) : null);
                s.setSelectedModel("ALL");
                s.setMachineNo("");
                s.setApplied(false);
                s.setRecords([]);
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
                s.setMachineNo("");
                s.setApplied(false);
                s.setRecords([]);
              }}
            />
          </div>
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Machine No.</label>
            <FilterSelect
              value={s.machineNo}
              options={s.machineOptions}
              disabled={!s.selectedModel || s.selectedModel === "— Select —"}
              onChange={(v) => {
                s.setMachineNo(v);
                s.setApplied(false);
                s.setRecords([]);
              }}
            />
          </div>
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Year</label>
            <FilterSelect
              value={s.tYear}
              options={s.availableYears}
              disabled={!s.machineNo}
              onChange={(v) => {
                s.setTYear(v);
                s.setTMonth("");
                s.setApplied(false);
                s.setRecords([]);
              }}
            />
          </div>
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Month</label>
            <FilterSelect
              value={s.tMonth}
              options={s.trendMonths.map((m) => ({
                value: m,
                label: new Date(m + "-01").toLocaleString("en", { month: "long" }),
              }))}
              disabled={!s.tYear}
              onChange={(v) => {
                s.setTMonth(v);
                s.setApplied(false);
                s.setRecords([]);
              }}
            />
          </div>
          {s.isOil ? (
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Head</label>
              <FilterSelect
                value={s.head}
                options={[
                  { value: "ALL", label: "All" },
                  { value: "A", label: "A" },
                  { value: "B", label: "B" },
                ]}
                disabled={!s.machineNo}
                onChange={(v) => {
                  s.setHead(v as any);
                  s.setApplied(false);
                  s.setRecords([]);
                }}
              />
            </div>
          ) : (
            <div />
          )}
          <div />
        </div>
        <div className={filterStyles.filterActions}>
          <button
            className={topbarStyles.btnSecondary}
            onClick={() => {
              s.setApplied(false);
              s.setRecords([]);
              s.setTYear("");
              s.setTMonth("");
              s.setParameter("" as any);
              s.setHead("ALL");
              s.setSelectedTypeId(null);
              s.setSelectedModel("ALL");
              s.setMachineNo("");
              s.setRealError(null);
            }}
          >
            Clear
          </button>
          <button
            className={topbarStyles.btnPrimary}
            onClick={s.handleApply}
            disabled={s.loading || s.specLoading || !s.tMonth}
          >
            {s.loading ? (
              <>
                <RefreshCw size={13} style={{ animation: "spin .8s linear infinite" }} /> Loading...
              </>
            ) : (
              "Apply Filter"
            )}
          </button>
        </div>
        {s.realError && <p className={filterStyles.errorMsg}>{s.realError}</p>}
      </section>

      {s.showSkeleton ? (
        <SkeletonSpecSection labels={s.isOil ? ["Max", "UCL", "CL", "LCL", "Min", "R-UCL"] : ["Max", "I-Max", "I-CL", "I-Min", "Min", "MR-Max"]} kpiLabels={["CPK", "Status"]} />
      ) : (
        s.applied && (
          <section className={specStyles.specSection}>
            <div className={specStyles.specCard} style={{ padding: "10px 14px" }}>
              <div className={specStyles.specCardHeader}>
                <span className={specStyles.specCardTitle}>
                  I-MR Control Chart {s.isOil ? "(Oil)" : "(Adhesive)"}
                </span>
              </div>
              <div className={specStyles.specCardProcess}>
                <span className={specStyles.specProcessName}>
                  {s.parameter === "adhesive" ? "Adhesive amount" : "Oil Amount after Oil fill"}
                </span>
                <span className={specStyles.specMachine}>
                  {s.spec.model} · {s.spec.mcNo}
                </span>
              </div>
              <div className={specStyles.specLimitsTable}>
                {(
                  [
                    { label: "Max", value: s.spec.drawingMax, color: "#be123c" },
                    s.spec.ucl != null
                      ? { label: s.isOil ? "UCL" : "I-Max", value: s.spec.ucl, color: "#b45309" } : null,
                    s.spec.cl != null
                      ? { label: s.isOil ? "CL" : "I-CL", value: s.spec.cl, color: "#059669" } : null,
                    s.spec.lcl != null
                      ? { label: s.isOil ? "LCL" : "I-Min", value: s.spec.lcl, color: "#b45309" } : null,
                    { label: "Min", value: s.spec.drawingMin, color: "#be123c" },
                    s.spec.mrUcl != null
                      ? { label: s.isOil ? "R-UCL" : "MR-Max", value: s.spec.mrUcl, color: "#0891b2" } : null,
                    s.spec.mrCl != null
                      ? { label: s.isOil ? "R-CL" : "MR-CL", value: s.spec.mrCl, color: "#0891b2" } : null,
                    s.spec.mrLcl != null
                      ? { label: s.isOil ? "R-LCL" : "MR-Min", value: s.spec.mrLcl, color: "#0891b2" } : null,
                  ] as { label: string; value: number; color: string }[]
                )
                  .filter((c): c is { label: string; value: number; color: string } => c !== null)
                  .map((cell) => (
                    <div key={cell.label} className={specStyles.specCell}>
                      <span className={specStyles.specCellLabel}>{cell.label}</span>
                      <span className={specStyles.specCellValue} style={{ color: cell.color }}>
                        {cell.value != null ? Number(cell.value).toFixed(3) : "—"}
                      </span>
                    </div>
                  ))}
              </div>
              <div className={specStyles.specCardFooter}>
                <div className={specStyles.specSampling}>
                  <span className={specStyles.specSamplingLabel}>Sampling:</span>
                  <span className={specStyles.specSamplingValue}>{s.spec.frequency}</span>
                </div>
                <div className={specStyles.specUnitBadge}>
                  <span className={specStyles.specUnitLabel}>Unit:</span>
                  <span className={specStyles.specUnitValue}>{s.spec.unit}</span>
                </div>
              </div>
            </div>
            <div className={specStyles.specCardSide} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div
                className={`${specStyles.specCard} ${specStyles.specCardKpi} ${s.records.length === 0
                  ? specStyles.kpiDefault
                  : s.cpk >= 1.33
                    ? specStyles.kpiCapable
                    : s.cpk >= 1.0
                      ? specStyles.kpiMarginal
                      : specStyles.kpiNotCap
                  }`}
                style={
                  {
                    "--kpi-bg":
                      s.records.length === 0
                        ? "transparent"
                        : s.cpk >= 1.33
                          ? "rgba(5,150,105,.06)"
                          : s.cpk >= 1.0
                            ? "rgba(217,119,6,.06)"
                            : "rgba(220,38,38,.06)",
                    padding: "6px 14px",
                    minHeight: "unset",
                    height: "fit-content",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  } as React.CSSProperties
                }
              >
                <span className={specStyles.kpiLabel}>CPK</span>
                <span
                  className={specStyles.kpiValue}
                  style={{
                    color:
                      s.records.length === 0
                        ? "var(--text-300)"
                        : s.cpk >= 1.33
                          ? "#059669"
                          : s.cpk >= 1.0
                            ? "#d97706"
                            : "#dc2626",
                  }}
                >
                  {s.records.length > 0 ? Number(s.cpk).toFixed(2) : "---"}
                </span>
                <span
                  className={specStyles.kpiSub}
                  style={{
                    color: s.cpk >= 1.33 ? "#059669" : s.cpk >= 1.0 ? "#d97706" : "#dc2626",
                  }}
                >
                  {s.records.length === 0
                    ? "No data"
                    : s.cpk >= 1.33
                      ? "Capable"
                      : s.cpk >= 1.0
                        ? "Marginal"
                        : "Not capable"}
                </span>
              </div>
              <div
                className={specStyles.specCard}
                style={{ padding: "10px 14px", flex: 1, display: "flex", flexDirection: "column", gap: 4 }}
              >
                <span
                  style={{
                    fontSize: "0.65rem",
                    fontWeight: 700,
                    color: "var(--text-400)",
                    letterSpacing: ".06em",
                    textTransform: "uppercase",
                  }}
                >
                  Average
                </span>
                <div style={{ display: "flex", flex: 1 }}>
                  <div
                    style={{
                      flex: 1,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      borderRight: "1px solid var(--border-subtle)",
                      paddingRight: 8,
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.6rem",
                        fontWeight: 700,
                        color: "var(--text-400)",
                        letterSpacing: ".05em",
                        marginBottom: 2,
                      }}
                    >
                      Avg I
                    </span>
                    <span
                      style={{
                        fontSize: "1.1rem",
                        fontWeight: 800,
                        fontVariantNumeric: "tabular-nums",
                        color: "var(--accent-600)",
                      }}
                    >
                      {s.records.length > 0 ? Number(s.avgI).toFixed(3) : "---"}
                    </span>
                    <span style={{ fontSize: "0.6rem", color: "var(--text-300)" }}>{s.spec.unit}</span>
                  </div>
                  <div
                    style={{
                      flex: 1,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      paddingLeft: 8,
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.6rem",
                        fontWeight: 700,
                        color: "var(--text-400)",
                        letterSpacing: ".05em",
                        marginBottom: 2,
                      }}
                    >
                      Avg MR
                    </span>
                    <span
                      style={{
                        fontSize: "1.1rem",
                        fontWeight: 800,
                        fontVariantNumeric: "tabular-nums",
                        color: "#0891b2",
                      }}
                    >
                      {s.records.length > 1 ? Number(s.avgMR).toFixed(3) : "---"}
                    </span>
                    <span style={{ fontSize: "0.6rem", color: "var(--text-300)" }}>{s.spec.unit}</span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )
      )}

      {s.showSkeleton ? (
        <SkeletonChartSection variant="i-mr" />
      ) : (
        s.applied && s.tableData.length > 0 && (
          <>
            <div className={chartStyles.chartSectionToolbar}>
              <div className={chartStyles.chartSectionMeta}>
                <span className={chartStyles.chartSectionTitle}>I-MR Control Chart</span>
                <span className={chartStyles.chartSectionSub}>
                  {s.chartData.length} records · {s.spec.parameter} · {formatMonthDisplay(s.tMonth)}
                </span>
              </div>
              <button
                type="button"
                onClick={s.handleExport}
                disabled={s.exporting || s.records.length === 0}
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
                  cursor: s.exporting ? "wait" : "pointer",
                  background: s.exporting ? "var(--accent-50)" : "var(--surface-0)",
                  color: s.exporting ? "var(--accent-700)" : "var(--text-500)",
                  opacity: s.records.length === 0 ? 0.38 : 1,
                }}
              >
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden>
                  <rect x="1" y="1" width="14" height="14" rx="2" fill="currentColor" fillOpacity=".12" />
                  <rect x="1" y="1" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.2" />
                  <path d="M4 5h8M4 8h8M4 11h8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeOpacity=".7" />
                  <path d="M7 1v14" stroke="currentColor" strokeWidth="1.1" strokeOpacity=".4" />
                </svg>
                <span>{s.exporting ? "Exporting..." : "Export to Excel"}</span>
              </button>
            </div>

            {/* I-Chart or Table */}
            <div className={chartStyles.chartCard}>
              <div className={chartStyles.chartHeader}>
                <h3 className={chartStyles.chartTitle}>{s.isOil ? "X-Bar Chart" : "I-Chart"}</h3>
                <div className={chartStyles.chartLegend}>
                  {!s.showTable && (
                    <LegendGroup
                      items={[
                        ...(s.spec.ucl != null
                          ? [
                              {
                                color: s.colors.warning,
                                label: `${s.isOil ? "UCL" : "I-Max"} ${s.spec.ucl} / ${s.isOil ? "LCL" : "I-Min"} ${s.spec.lcl} ${s.spec.unit}`,
                                dashed: true,
                              },
                            ]
                          : []),
                        {
                          color: s.colors.cl,
                          label: `${s.isOil ? "CL" : "I-CL"} ${s.spec.cl ?? "—"} ${s.spec.unit}`,
                          solid: true,
                        },
                      ]}
                    />
                  )}
                  <button
                    className={chartStyles.tableToggleBtn}
                    onClick={() => {
                      s.setShowTable((p) => !p);
                      s.setConfirmDelId(null);
                    }}
                    aria-pressed={s.showTable}
                  >
                    {s.showTable ? "Chart" : "Table"}
                  </button>
                </div>
              </div>

              {!s.showTable ? (
                <_IChart s={s} />
              ) : (
                <_TrendTable s={s} />
              )}
            </div>

            {/* MR-Chart */}
            {!s.showTable && <_MRChart s={s} />}
          </>
        )
      )}

      {s.applied && s.tableData.length === 0 && !s.loading && !s.realError && (
        <div className={layoutStyles.emptyState}>
          <p>No records found for {formatMonthDisplay(s.tMonth)}</p>
        </div>
      )}

      {s.realError && !s.loading && (
        <div className={layoutStyles.emptyState} style={{ color: "var(--error-600)" }}>
          <p>Error: {s.realError}</p>
        </div>
      )}
    </>
  );
}

function _IChart({ s }: { s: S }) {
  return (
    <div className={chartStyles.chartWrap}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={s.chartData} margin={{ top: 16, right: 56, left: 0, bottom: 80 }}>
          <defs>
            <linearGradient id="iGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.colors.accent} stopOpacity={0.15} />
              <stop offset="100%" stopColor={s.colors.accent} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={s.colors.grid} vertical={false} />
          <XAxis dataKey="label" stroke={s.colors.axis} tick={{ fontSize: 14, dy: 10, dx: 14, fill: "#4b5563", fontWeight: 700 }} tickLine={false} axisLine={{ stroke: s.colors.axis, strokeOpacity: 0.4 }} angle={40} textAnchor="start" interval={s.tickInterval} height={90} />
          <YAxis 
            domain={s.iDomain} 
            ticks={s.iTicks} 
            interval={0} 
            tick={(props: any) => {
              const { x, y, payload } = props;
              const val = payload.value;
              let fill = "#111827";
              if (s.spec) {
                if (s.spec.ucl != null && Math.abs(val - s.spec.ucl) < 0.0001) fill = s.colors.warning;
                else if (s.spec.lcl != null && Math.abs(val - s.spec.lcl) < 0.0001) fill = s.colors.warning;
                else if (s.spec.cl != null && Math.abs(val - s.spec.cl) < 0.0001) fill = s.colors.cl;
              }
              return (
                <text x={x - 8} y={y + 4} textAnchor="end" fill={fill} fontSize={16} fontWeight={700}>
                  {val.toFixed(3)}
                </text>
              );
            }}
            tickLine={false} 
            axisLine={false} 
            width={85} 
          />
          <Tooltip
            content={<ITooltip spec={s.spec} isX2867={s.isX2867} isOil={s.isOil} is3Points={s.is3Points} />}
            cursor={{ stroke: s.colors.axis, strokeWidth: 1, strokeDasharray: "4 2", opacity: 0.5 }}
          />
          {s.spec.ucl != null && <ReferenceLine y={s.spec.ucl} stroke={s.colors.warning} strokeDasharray="5 3" strokeWidth={1.5} strokeOpacity={0.85} />}
          {s.spec.lcl != null && <ReferenceLine y={s.spec.lcl} stroke={s.colors.warning} strokeDasharray="5 3" strokeWidth={1.5} strokeOpacity={0.85} />}
          {s.spec.cl != null && <ReferenceLine y={s.spec.cl} stroke={s.colors.cl} strokeWidth={2} strokeOpacity={0.6} />}
          <Area type="linear" dataKey="value" stroke="none" fill="url(#iGrad)" dot={false} activeDot={false} legendType="none" isAnimationActive={s.chartData.length < 200} />
          <Line type="linear" dataKey="value" stroke={s.colors.accent} strokeWidth={2.5} strokeOpacity={0.95}
            dot={(p: { cx?: number; cy?: number; payload?: IChartPoint }) => {
              if (!p.payload?.id && !p.payload?.label) return <g key="empty" />;
              if ((p.payload?.lot ?? '').trim().toUpperCase() === 'NP') return <g key="np" />;
              return <OfflineDot key={`i-${p.payload?.id}`} cx={p.cx} cy={p.cy} status={p.payload?.status ?? "ok"} isAdmin={s.isAdmin && !s.isReal} onClick={() => p.payload && s.handleDotClick(p.payload.id)} />;
            }}
            activeDot={(p: any) => {
              if (!p.payload?.id) return <g />;
              return (
                <OfflineDot
                  cx={p.cx}
                  cy={p.cy}
                  status={p.payload?.status ?? "ok"}
                  active
                  isAdmin={s.isAdmin && !s.isReal}
                  onClick={() => p.payload && s.handleDotClick(p.payload.id)}
                />
              );
            }} 
            isAnimationActive={s.chartData.length < 200}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function _MRChart({ s }: { s: S }) {
  return (
    <div className={chartStyles.chartCard}>
      <div className={chartStyles.chartHeader}>
        <h3 className={chartStyles.chartTitle}>{s.isOil ? "R-Chart" : "MR-Chart"}</h3>
        <div className={chartStyles.chartLegend}>
          <LegendGroup
            items={[
              {
                color: s.colors.error,
                label: s.spec.mrLcl != null
                  ? `${s.isOil ? "R-UCL" : "MR-Max"} ${s.spec.mrUcl} / ${s.isOil ? "R-LCL" : "MR-Min"} ${s.spec.mrLcl} ${s.spec.unit}`
                  : `${s.isOil ? "R-UCL" : "MR-Max"} ${s.spec.mrUcl} ${s.spec.unit}`,
                dashed: true,
              },
              {
                color: "#16a34a",
                label: `${s.isOil ? "R-CL" : "MR-CL"} ${s.spec.mrCl} ${s.spec.unit}`,
                solid: true,
              },
            ]}
          />
        </div>
      </div>
      <div className={chartStyles.chartWrap}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={s.chartData} margin={{ top: 16, right: 56, left: 0, bottom: 80 }}>
            <defs>
              <linearGradient id="mrGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0891b2" stopOpacity={0.12} />
                <stop offset="100%" stopColor="#0891b2" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={s.colors.grid} vertical={false} />
            <XAxis dataKey="label" stroke={s.colors.axis} tick={{ fontSize: 14, dy: 10, dx: 14, fill: "#4b5563", fontWeight: 700 }} tickLine={false} axisLine={{ stroke: s.colors.axis, strokeOpacity: 0.4 }} angle={40} textAnchor="start" interval={s.tickInterval} height={90} />
            <YAxis 
              domain={s.mrDomain} 
              ticks={s.mrTicks} 
              interval={0} 
              tick={(props: any) => {
                const { x, y, payload } = props;
                const val = payload.value;
                let fill = "#111827";
                if (s.spec) {
                  if (s.spec.mrUcl != null && Math.abs(val - s.spec.mrUcl) < 0.0001) fill = s.colors.error;
                  else if (s.spec.mrLcl != null && Math.abs(val - s.spec.mrLcl) < 0.0001) fill = s.colors.error;
                  else if (s.spec.mrCl != null && Math.abs(val - s.spec.mrCl) < 0.0001) fill = "#16a34a";
                }
                return (
                  <text x={x - 8} y={y + 4} textAnchor="end" fill={fill} fontSize={16} fontWeight={700}>
                    {val.toFixed(3)}
                  </text>
                );
              }}
              tickLine={false} 
              axisLine={false} 
              width={85} 
            />
            <Tooltip content={<MRTooltip spec={s.spec} />} cursor={{ stroke: s.colors.axis, strokeWidth: 1, strokeDasharray: "4 2", opacity: 0.5 }} />
            {s.spec.mrUcl != null && (
              <ReferenceLine
                y={s.spec.mrUcl}
                stroke={s.colors.error}
                strokeDasharray="5 3"
                strokeWidth={1.5}
                strokeOpacity={0.85}
              />
            )}
            {s.spec.mrCl != null && (
              <ReferenceLine y={s.spec.mrCl} stroke="#16a34a" strokeWidth={2} strokeOpacity={0.55} />
            )}
            {s.spec.mrLcl != null && (
              <ReferenceLine
                y={s.spec.mrLcl}
                stroke={s.colors.error}
                strokeDasharray="5 3"
                strokeWidth={1.5}
                strokeOpacity={0.85}
              />
            )}
            <ReferenceLine y={0} stroke={s.colors.axis} strokeDasharray="2 2" strokeWidth={1} strokeOpacity={0.3} />
            <Area type="linear" dataKey="mr" stroke="none" fill="url(#mrGrad)" dot={false} activeDot={false} legendType="none" isAnimationActive={s.chartData.length < 200} />
            <Line type="linear" dataKey="mr" stroke="#0891b2" strokeWidth={2.5} strokeOpacity={0.95}
              dot={(p: { cx?: number; cy?: number; payload?: IChartPoint }) => {
                if (!p.payload?.id && !p.payload?.label) return <g key="empty" />;
                if ((p.payload?.lot ?? '').trim().toUpperCase() === 'NP') return <g key="np" />;
                return <OfflineDot key={`mr-${p.payload?.id}`} cx={p.cx} cy={p.cy} status={p.payload?.mrStatus ?? "ok"} isAdmin={s.isAdmin && !s.isReal} onClick={() => p.payload && s.handleDotClick(p.payload.id)} />;
              }}
              activeDot={(p: any) => {
                if (!p.payload?.id) return <g />;
                return (
                  <OfflineDot
                    cx={p.cx}
                    cy={p.cy}
                    status={p.payload?.mrStatus ?? "ok"}
                    active
                    isAdmin={s.isAdmin && !s.isReal}
                    onClick={() => p.payload && s.handleDotClick(p.payload.id)}
                  />
                );
              }}
              isAnimationActive={s.chartData.length < 200}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function _TrendTable({ s }: { s: S }) {
  const { widths, onResizeStart } = useColResize({
    date: 180, lot: 190, shift: 100,
    head: 70, x1: 100, x2: 100, x3: 100, x4: 100, x5: 100,
    value: 120, judge: 130, actions: 210
  });

  return (
    <div className={tableStyles.wrap} style={{ width: "100%" }}>
      <div className={tableStyles.summary}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, flexWrap: "wrap" }}>
          <span className={tableStyles.summaryTotal}>{s.tableData.length} records</span>
          <span className={tableStyles.summarySep} />
          {s.countOk + s.countWarn > 0 && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryOk}`}><span className={tableStyles.summaryDot} style={{ background: "#059669" }} />{s.countOk + s.countWarn} OK</span>}
          {s.countOoc > 0 && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryOoc}`}><span className={tableStyles.summaryDot} style={{ background: "#dc2626" }} />{s.countOoc} NG</span>}
        </div>
        {s.isAdmin && !s.isReal && (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className={tableStyles.hintCount}>{s.records.length} rows</span>
            <button
              className={`${tableStyles.insertBtn} ${s.showInsert ? tableStyles.insertBtnActive : ""}`}
              onClick={() => { s.setShowInsert((p) => !p); s.setInsertError(null); }}
              type="button"
            >
              <Plus size={11} />{s.showInsert ? "Cancel" : "Insert Row"}
            </button>
          </div>
        )}
      </div>
      <div className={tableStyles.scroll} style={{ width: "100%" }}>
        <table className={tableStyles.table} style={{ tableLayout: "fixed", width: "100%", minWidth: "max-content" }}>
          <colgroup>
            <col style={{ width: widths.date }} />
            <col style={{ width: widths.lot }} />
            <col style={{ width: widths.shift }} />
            {s.isOil && s.isX2867 && <col style={{ width: widths.head }} />}
            {s.isOil && <col style={{ width: widths.x1 }} />}
            {s.isOil && <col style={{ width: widths.x2 }} />}
            {s.isOil && <col style={{ width: widths.x3 }} />}
            {s.isOil && !s.is3Points && (
              <>
                <col style={{ width: widths.x4 }} />
                <col style={{ width: widths.x5 }} />
              </>
            )}
            <col style={{ width: widths.value }} />
            <col style={{ width: widths.judge }} />
            {s.isAdmin && !s.isReal && <col style={{ width: widths.actions }} />}
          </colgroup>
          <thead>
            <tr>
              <th className={tableStyles.th}>
                Date / Time
                <ResizeHandle colKey="date" onResizeStart={onResizeStart} className={tableStyles.resizeHandle} />
              </th>
              <th className={tableStyles.th}>
                Lot / MO
                <ResizeHandle colKey="lot" onResizeStart={onResizeStart} className={tableStyles.resizeHandle} />
              </th>
              <th className={`${tableStyles.th} ${tableStyles.thIdx}`}>
                Shift
                <ResizeHandle colKey="shift" onResizeStart={onResizeStart} className={tableStyles.resizeHandle} />
              </th>
              {s.isOil && s.isX2867 && (
                <th className={tableStyles.th}>
                  Head
                  <ResizeHandle colKey="head" onResizeStart={onResizeStart} className={tableStyles.resizeHandle} />
                </th>
              )}
              {s.isOil && [1, 2, 3, ...(s.is3Points ? [] : [4, 5])].map(n => (
                <th key={n} className={`${tableStyles.th} ${tableStyles.thNum}`}>
                  X{n}
                  <ResizeHandle colKey={`x${n}`} onResizeStart={onResizeStart} className={tableStyles.resizeHandle} />
                </th>
              ))}
              <th className={`${tableStyles.th} ${tableStyles.thNum}`}>
                Avg ({s.spec.unit})
                <ResizeHandle colKey="value" onResizeStart={onResizeStart} className={tableStyles.resizeHandle} />
              </th>
              <th className={tableStyles.th}>
                Judge
                <ResizeHandle colKey="judge" onResizeStart={onResizeStart} className={tableStyles.resizeHandle} />
              </th>
              {s.isAdmin && !s.isReal && (
                <th className={tableStyles.th}>
                  Actions
                  <ResizeHandle colKey="actions" onResizeStart={onResizeStart} className={tableStyles.resizeHandle} />
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {s.tableData.map((rec, i) => {
              const isNP = (rec.lot ?? '').trim().toUpperCase() === 'NP' || rec.value == null
              const st = isNP ? 'ok' : getIStatus(rec.value, s.spec)
              const isDeleting = s.deletingId === rec.id
              const isConfirm = s.confirmDelId === rec.id
              const rowBg = isNP ? '' : rec.judgement === "NG" ? tableStyles.rowOoc : st === "warn" ? tableStyles.rowWarn : ""
              return (
                <tr
                  key={rec.id}
                  className={[tableStyles.row, i % 2 === 1 ? tableStyles.rowEven : "", rowBg].filter(Boolean).join(" ")}
                  onClick={() => s.setConfirmDelId(null)}
                  onDoubleClick={() => s.isAdmin && !s.isReal && s.setEditRecord(rec)}
                >
                  <td className={`${tableStyles.td} ${tableStyles.tdMono}`}>
                    {fmtDate(rec.date)} {fmtTime(rec.time)}
                  </td>
                  <td className={`${tableStyles.td} ${tableStyles.tdUpper} ${tableStyles.tdMono}`} style={{ fontSize: "0.8rem" }}>
                    {rec.lot}
                  </td>
                  <td className={`${tableStyles.td} ${tableStyles.tdCenter}`}>
                    <span className={tableStyles.shiftBadge}>
                      {rec.shift}
                    </span>
                  </td>
                  {s.isOil && s.isX2867 && (
                    <td className={`${tableStyles.td} ${tableStyles.tdMono}`} style={{ fontWeight: 600 }}>
                      {rec.head ?? "—"}
                    </td>
                  )}
                  {s.isOil && [1, 2, 3, ...(s.is3Points ? [] : [4, 5])].map(n => {
                    const xVal = rec[`x${n}` as keyof typeof rec] as number | null | undefined;
                    return (
                      <td key={n} className={`${tableStyles.td} ${tableStyles.tdNum} ${tableStyles.tdMono}`}>
                        {xVal == null ? '---' : Number(xVal).toFixed(3)}
                      </td>
                    );
                  })}
                  <td className={`${tableStyles.td} ${tableStyles.tdNum} ${tableStyles.tdMono} ${tableStyles.tdPrimary}`}>
                    {isNP ? <span style={{ color: 'var(--text-300)' }}>—</span> : rec.value.toFixed(3)}
                  </td>

                  {/* ← แก้ judge cell */}
                  <td className={tableStyles.td}>
                    {isNP ? (
                      <span className={tableStyles.statusBadge} style={{ color: '#6b7280' }}>
                        <span className={tableStyles.statusDot} style={{ background: '#6b7280' }} />
                        NP
                      </span>
                    ) : (
                      <span className={`${tableStyles.statusBadge} ${rec.judgement === "OK" ? tableStyles.status_ok : tableStyles.status_ooc}`}>
                        <span className={tableStyles.statusDot} style={{ background: rec.judgement === "OK" ? "#059669" : "#dc2626" }} />
                        {rec.judgement}
                      </span>
                    )}
                  </td>
                  {s.isAdmin && !s.isReal && (
                    <td className={`${tableStyles.td} ${tableStyles.tdActions}`} onClick={(e) => e.stopPropagation()}>
                      <span className={tableStyles.tdActionsInner}>
                        {!isNP && <button className={tableStyles.editBtn} onClick={() => s.setEditRecord(rec)} type="button">Edit</button>}
                        <button
                          className={`${tableStyles.deleteBtn} ${isConfirm ? tableStyles.deleteBtnConfirm : ""}`}
                          onClick={() => s.handleDeleteRow(rec.id)}
                          disabled={isDeleting}
                          type="button"
                        >
                          {isDeleting ? "..." : isConfirm ? "Confirm" : "Delete"}
                        </button>
                        {isConfirm && <button className={tableStyles.cancelBtn} onClick={() => s.setConfirmDelId(null)} type="button">Cancel</button>}
                      </span>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {s.isAdmin && !s.isReal && s.showInsert && (
        <div className={tableStyles.insertPanel}>
          <div className={tableStyles.insertPanelHeader}>
            <span className={tableStyles.insertPanelTitle}>+ New Record</span>
            {s.insertError && <span className={tableStyles.insertPanelError}>{s.insertError}</span>}
          </div>
          <div className={tableStyles.insertPanelFields}>
            <div className={tableStyles.insertField} style={{ width: 148, flex: "none" }}>
              <label className={tableStyles.insertLabel}>Date</label>
              <DateInput value={s.draft.date} onChange={(v) => s.setDraft((p) => ({ ...p, date: v }))} />
            </div>
            <div className={tableStyles.insertField} style={{ width: 112, flex: "none" }}>
              <label className={tableStyles.insertLabel}>Time</label>
              <TimeInput value={s.draft.time} onChange={(v) => s.setDraft((p) => ({ ...p, time: v }))} />
            </div>
            <div className={tableStyles.insertField} style={{ width: 64, flex: "none" }}>
              <label className={tableStyles.insertLabel}>Shift</label>
              <div className={tableStyles.insertShiftDerived} title="Auto-derived from time" style={{ color: s.derivedShift != null ? (s.derivedShift === "A" ? "#2563eb" : s.derivedShift === "B" ? "#ea580c" : "#7c3aed") : "var(--text-300)" }}>
                {s.derivedShift ?? "—"}
              </div>
            </div>
            <div className={tableStyles.insertField} style={{ width: 130, flex: "none" }}>
              <label className={tableStyles.insertLabel}>Lot</label>
              <input type="text" className={`${tableStyles.insertInput} ${tableStyles.insertInputUpper}`} value={s.draft.lot} onChange={(e) => s.setDraft((p) => ({ ...p, lot: e.target.value.toUpperCase() }))} placeholder="F2963TA001" />
            </div>

            {s.isOil && s.isX2867 && (
              <div className={tableStyles.insertField} style={{ width: 80, flex: "none" }}>
                <label className={tableStyles.insertLabel}>Head</label>
                <select className={tableStyles.insertInput} value={s.draft.head} onChange={(e) => s.setDraft((p) => ({ ...p, head: e.target.value }))}>
                  <option value="A">A</option>
                  <option value="B">B</option>
                </select>
              </div>
            )}

            {s.isOil ? (
              <>
                <div className={tableStyles.insertField} style={{ width: 100, flex: "none" }}><label className={tableStyles.insertLabel}>X1</label><input type="number" step="0.001" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={s.draft.x1} onChange={(e) => s.setDraft((p) => ({ ...p, x1: e.target.value }))} /></div>
                <div className={tableStyles.insertField} style={{ width: 100, flex: "none" }}><label className={tableStyles.insertLabel}>X2</label><input type="number" step="0.001" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={s.draft.x2} onChange={(e) => s.setDraft((p) => ({ ...p, x2: e.target.value }))} /></div>
                <div className={tableStyles.insertField} style={{ width: 100, flex: "none" }}><label className={tableStyles.insertLabel}>X3</label><input type="number" step="0.001" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={s.draft.x3} onChange={(e) => s.setDraft((p) => ({ ...p, x3: e.target.value }))} /></div>
                {!s.is3Points && (
                  <>
                    <div className={tableStyles.insertField} style={{ width: 100, flex: "none" }}><label className={tableStyles.insertLabel}>X4</label><input type="number" step="0.001" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={s.draft.x4} onChange={(e) => s.setDraft((p) => ({ ...p, x4: e.target.value }))} /></div>
                    <div className={tableStyles.insertField} style={{ width: 100, flex: "none" }}><label className={tableStyles.insertLabel}>X5</label><input type="number" step="0.001" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={s.draft.x5} onChange={(e) => s.setDraft((p) => ({ ...p, x5: e.target.value }))} /></div>
                  </>
                )}
                <div className={tableStyles.insertField} style={{ width: 80, flex: "none" }}><label className={tableStyles.insertLabel}>Avg</label><div className={tableStyles.insertPreview} style={{ color: Number.isFinite(s.draftValueParsed) ? "var(--accent-600)" : "var(--text-300)" }}>{Number.isFinite(s.draftValueParsed) ? s.draftValueParsed.toFixed(3) : "---"}</div></div>
              </>
            ) : (
              <div className={tableStyles.insertField} style={{ width: 100, flex: "none" }}><label className={tableStyles.insertLabel}>Value ({s.spec.unit})</label><input type="number" step="0.001" placeholder="0.000" className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`} value={s.draft.value} onChange={(e) => s.setDraft((p) => ({ ...p, value: e.target.value }))} /></div>
            )}

            <div className={tableStyles.insertField} style={{ width: 80, flex: "none" }}>
              <label className={tableStyles.insertLabel}>Judge</label>
              <div className={tableStyles.insertPreview} style={{ color: Number.isFinite(s.draftValueParsed) ? (getIStatus(s.draftValueParsed, s.spec) === "ooc" ? "#dc2626" : "#059669") : "var(--text-300)" }}>
                {Number.isFinite(s.draftValueParsed)
                  ? (getIStatus(s.draftValueParsed, s.spec) === "ooc" ? "NG" : "OK")
                  : "---"
                }
              </div>
            </div>
            <div className={tableStyles.insertField} style={{ flex: "1 1 auto", minWidth: 120, justifyContent: "flex-end" }}>
              <label className={tableStyles.insertLabel}>&nbsp;</label>
              <div style={{ display: "flex", gap: 6 }}>
                <button className={tableStyles.saveInsertBtn} onClick={s.handleInsert} disabled={s.inserting || !s.draftValid} type="button">{s.inserting ? "Saving..." : "Save"}</button>
                <button className={tableStyles.clearInsertBtn} onClick={() => { s.setDraft({ date: "", time: "", shift: "", value: "", lot: "", head: "A", x1: "", x2: "", x3: "", x4: "", x5: "" }); s.setInsertError(null); }} disabled={s.inserting} type="button">Clear</button>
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
