// refrigerator/DailyTab.tsx — Daily tab UI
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
import { Plus, RefreshCw } from "lucide-react";
import FilterSelect from "@/app/components/FilterSelect";
import DateInput from "@/app/components/DateInput";
import TimeInput from "@/app/components/TimeInput";
import {
  SkeletonSpecSection,
  SkeletonChartSection,
} from "@/app/components/SkeletonDashboard";
import { DailyDot } from "@/app/components/OfflineDot";
import type { DailyShift, RefrigDailyRecord } from "@/app/lib/offlineTypes";
import { fmtDate, fmtTime } from "@/app/lib/offlineUtils";
import filterStyles from "../styles/filter.module.css";
import topbarStyles from "../styles/topbar.module.css";
import specStyles from "@/app/components/styles/spec.module.css";
import chartStyles from "../styles/chart.module.css";
import tableStyles from "../styles/table.module.css";
import layoutStyles from "../styles/layout.module.css";
import { useColResize, ResizeHandle } from "../TableResize";
import type { DailyDotPayload } from "./types";
import { SHIFT_COLOR, STATUS_COLOR } from "./types";
import { DailyTooltip } from "./tooltips";
import type { useRefrigeratorPage } from "./useRefrigeratorPage";

type S = ReturnType<typeof useRefrigeratorPage>;

export default function DailyTab({ s }: { s: S }) {
  return (
    <>
      <section className={filterStyles.filterSection}>
        <div
          className={filterStyles.filterGrid}
          style={{ gridTemplateColumns: "repeat(3, minmax(0,1fr))" }}
        >
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Date</label>
            <DateInput 
              value={s.dDate} 
              onChange={(v) => {
                s.setDDate(v);
                s.setDApplied(false);
                s.setDRecords([]);
              }} 
            />
          </div>
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Machine No.</label>
            <FilterSelect
              value={s.dMachineNo}
              options={s.specs.map((sp) => ({
                value: sp.Machine,
                label: sp.Machine,
              }))}
              disabled={!s.dDate}
              onChange={(v) => {
                s.setDMachineNo(v);
                s.setDApplied(false);
                s.setDRecords([]);
              }}
            />
          </div>
          <div className={filterStyles.filterField}>
            <label className={filterStyles.filterLabel}>Shift</label>
            <FilterSelect
              value={s.dShift}
              options={[
                { value: "ALL", label: "All Shifts" },
                { value: "A", label: "A" },
                { value: "B", label: "B" },
                { value: "C", label: "C" },
              ]}
              disabled={!s.dMachineNo}
              onChange={(v) => {
                s.setDShift(v as DailyShift | "ALL");
                s.setDApplied(false);
                s.setDRecords([]);
              }}
            />
          </div>
        </div>
        <div className={filterStyles.filterActions}>
          <button
            className={topbarStyles.btnSecondary}
            onClick={() => {
              s.setDApplied(false);
              s.setDRecords([]);
              s.setDDate("");
              s.setDMachineNo("");
              s.setDShift("ALL");
              s.setRealError(null);
            }}
          >
            Clear
          </button>
          <button
            className={topbarStyles.btnPrimary}
            onClick={s.handleDailyApply}
            disabled={s.dLoading || !s.dDate}
          >
            {s.dLoading ? (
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
      </section>

      {s.showDailySkeleton ? (
        <>
          <SkeletonSpecSection
            labels={["Spec Max", "UCL", "CL", "LCL", "Spec Min", "Avg"]}
            kpiLabels={["Avg Temp", "NG / OK"]}
          />
          <SkeletonChartSection variant="trend" />
        </>
      ) : (
        s.dApplied && (
          <>
            <section className={specStyles.specSection}>
              <div className={specStyles.specCard}>
                <div className={specStyles.specCardHeader}>
                  <span className={specStyles.specCardTitle}>
                    Daily Temperature Monitor
                  </span>
                </div>
                <div className={specStyles.specCardProcess}>
                  <span className={specStyles.specProcessName}>
                    {s.dailySpec.process}
                  </span>
                  <span className={specStyles.specMachine}>
                    {s.dailySpec.machineNo} · {s.dailySpec.model} ·{" "}
                    {!s.dShift || s.dShift === "ALL"
                      ? "All Shifts"
                      : `Shift ${s.dShift}`}
                  </span>
                </div>
                <div className={specStyles.specLimitsTable}>
                  {s
                    .getTempSpecCells(
                      s.dailySpec,
                      s.dRecords.length > 0 ? s.dAvg : null,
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
                      {s.dRecords.length} pts
                    </span>
                  </div>
                  <div className={specStyles.specUnitBadge}>
                    <span className={specStyles.specUnitLabel}>Unit:</span>
                    <span className={specStyles.specUnitValue}>
                      {s.dailySpec.unit}
                    </span>
                  </div>
                </div>
              </div>
              <div className={specStyles.specCardSide}>
                <div
                  className={`${specStyles.specCard} ${specStyles.specCardKpi} ${s.dNgCnt > 0 ? specStyles.kpiNotCap : specStyles.kpiCapable}`}
                  style={
                    {
                      "--kpi-bg":
                        s.dNgCnt > 0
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
                      color: s.dNgCnt > 0 ? "#dc2626" : "#059669",
                    }}
                  >
                    {s.dRecords.length > 0 ? s.dAvg.toFixed(2) : "---"}
                  </span>
                  <span
                    className={specStyles.kpiSub}
                    style={{ color: s.dNgCnt > 0 ? "#dc2626" : "#059669" }}
                  >
                    {s.dailySpec.unit}
                  </span>
                </div>
                <div
                  className={`${specStyles.specCard} ${specStyles.specCardKpi} ${s.dNgCnt > 0 ? specStyles.kpiNotCap : specStyles.kpiCapable}`}
                  style={
                    {
                      "--kpi-bg":
                        s.dNgCnt > 0
                          ? "rgba(220,38,38,.06)"
                          : "rgba(5,150,105,.06)",
                    } as React.CSSProperties
                  }
                >
                  <span className={specStyles.kpiLabel}>
                    {s.dNgCnt > 0 ? "NG" : "OK"}
                  </span>
                  <span
                    className={specStyles.kpiValue}
                    style={{ color: s.dNgCnt > 0 ? "#dc2626" : "#059669" }}
                  >
                    {s.dNgCnt > 0 ? s.dNgCnt : s.dOkCnt}
                  </span>
                  <span
                    className={specStyles.kpiSub}
                    style={{ color: s.dNgCnt > 0 ? "#dc2626" : "#059669" }}
                  >
                    {s.dNgCnt > 0 ? "Out of spec" : "All in spec"}
                  </span>
                </div>
              </div>
            </section>

            {s.dChartData.length > 0 && (
              <section className={chartStyles.chartSection}>
                <div className={chartStyles.chartSectionToolbar}>
                  <div className={chartStyles.chartSectionMeta}>
                    <span className={chartStyles.chartSectionTitle}>
                      Daily Temperature Chart
                    </span>
                    <span className={chartStyles.chartSectionSub}>
                      {s.dChartData.length} points · {fmtDate(s.dDate)} ·{" "}
                      {s.dShift === "ALL" ? "All Shifts" : `Shift ${s.dShift}`}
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
                        { color: "#ea580c", label: "Shift B" },
                        { color: "#7c3aed", label: "Shift C" },
                      ].map((sh, i) => (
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
                              background: sh.color,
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
                            {sh.label}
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
                          color: s.colors.error,
                          label: `Spec ${s.dailySpec.max} / ${s.dailySpec.min} ${s.dailySpec.unit}`,
                          dash: true,
                        },
                        {
                          color: s.colors.warning,
                          label: `UCL ${s.dailySpec.ucl} / LCL ${s.dailySpec.lcl} ${s.dailySpec.unit}`,
                          dash: true,
                        },
                        {
                          color: "#16a34a",
                          label: `CL ${s.dailySpec.cl} ${s.dailySpec.unit}`,
                          dash: false,
                        },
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
                        onClick={() => s.setShowDailyTable((p) => !p)}
                        aria-pressed={s.showDailyTable}
                      >
                        {s.showDailyTable ? "Chart" : "Table"}
                      </button>
                    </div>
                  </div>

                  {s.showDailyTable ? (
                    <_DailyTable s={s} />
                  ) : (
                    <_DailyChart s={s} />
                  )}
                </div>
              </section>
            )}
            {s.dApplied && s.dChartData.length === 0 && !s.dLoading && (
              <div className={layoutStyles.emptyState}>
                <p>
                  No records found for {fmtDate(s.dDate)}
                  {s.dShift !== "ALL" ? ` Shift ${s.dShift}` : ""}
                </p>
              </div>
            )}
          </>
        )
      )}
    </>
  );
}

/* ── Daily Chart ─────────────────────────────────────────────────────── */
function _DailyChart({ s }: { s: S }) {
  return (
    <div className={chartStyles.chartWrap}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={s.dChartData}
          margin={{ top: 16, right: 24, left: 0, bottom: 40 }}
        >
          <defs>
            <linearGradient id="dGradRefrig" x1="0" y1="0" x2="0" y2="1">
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
            interval={s.dTickInterval}
            height={40}
          />
          <YAxis
            domain={s.dDomain}
            ticks={s.dTicks}
            interval={0}
            tick={{ fontSize: 11, fill: s.colors.axis }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => v.toFixed(1)}
            width={56}
          />
          <Tooltip
            content={<DailyTooltip />}
            cursor={{
              stroke: s.colors.axis,
              strokeWidth: 1,
              strokeDasharray: "4 2",
              opacity: 0.5,
            }}
          />
          <ReferenceLine
            y={s.dailySpec.max}
            stroke={s.colors.error}
            strokeDasharray="7 4"
            strokeWidth={1.5}
            strokeOpacity={0.85}
          />
          <ReferenceLine
            y={s.dailySpec.min}
            stroke={s.colors.error}
            strokeDasharray="7 4"
            strokeWidth={1.5}
            strokeOpacity={0.85}
          />
          {s.dailySpec.ucl != null && (
            <ReferenceLine
              y={s.dailySpec.ucl}
              stroke={s.colors.warning}
              strokeDasharray="5 3"
              strokeWidth={1.2}
              strokeOpacity={0.85}
            />
          )}
          {s.dailySpec.lcl != null && (
            <ReferenceLine
              y={s.dailySpec.lcl}
              stroke={s.colors.warning}
              strokeDasharray="5 3"
              strokeWidth={1.2}
              strokeOpacity={0.85}
            />
          )}
          {s.dailySpec.cl != null && (
            <ReferenceLine
              y={s.dailySpec.cl}
              stroke="#16a34a"
              strokeWidth={1.5}
              strokeOpacity={0.6}
            />
          )}
          <Area
            type="monotone"
            dataKey="temp"
            stroke="none"
            fill="url(#dGradRefrig)"
            dot={false}
            activeDot={false}
            legendType="none"
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="temp"
            stroke={s.colors.accent}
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
                judge={(p.payload?.judge ?? "OK") as "OK" | "NG"}
                shift={p.payload?.shift ?? "A"}
                isAdmin={s.isAdmin}
                onClick={() => {
                  const rec = s.dRecords.find((r) => r.id === p.payload?.id);
                  if (rec) s.setEditDailyRecord(rec);
                }}
              />
            )}
            activeDot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ── Daily Table ─────────────────────────────────────────────────────── */
function _DailyTable({ s }: { s: S }) {
  const { widths, onResizeStart } = useColResize({
    date: 170,
    shift: 90,
    temp: 140,
    judge: 130,
    mc: 160,
    actions: 210,
  });

  return (
    <div className={tableStyles.wrap}>
      <div className={tableStyles.summary}>
        <span className={tableStyles.summaryTotal}>
          {s.dRecords.length} records
        </span>
        <span className={tableStyles.summarySep} />
        {s.dOkCnt > 0 && (
          <span
            className={`${tableStyles.summaryItem} ${tableStyles.summaryOk}`}
          >
            <span
              className={tableStyles.summaryDot}
              style={{ background: "#059669" }}
            />
            {s.dOkCnt} OK
          </span>
        )}
        {s.dNgCnt > 0 && (
          <span
            className={`${tableStyles.summaryItem} ${tableStyles.summaryOoc}`}
          >
            <span
              className={tableStyles.summaryDot}
              style={{ background: "#dc2626" }}
            />
            {s.dNgCnt} NG
          </span>
        )}
        {s.isAdmin && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginLeft: "auto",
            }}
          >
            <span className={tableStyles.hintCount}>
              {s.dRecords.length} rows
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
            <col style={{ width: widths.judge }} />
            <col style={{ width: widths.mc }} />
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
                Temp (°C)
                <ResizeHandle
                  colKey="temp"
                  onResizeStart={onResizeStart}
                  className={tableStyles.resizeHandle}
                />
              </th>
              <th className={tableStyles.th}>
                Judge
                <ResizeHandle
                  colKey="judge"
                  onResizeStart={onResizeStart}
                  className={tableStyles.resizeHandle}
                />
              </th>
              <th className={tableStyles.th}>
                MC No
                <ResizeHandle
                  colKey="mc"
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
            {s.dRecords.map((r: RefrigDailyRecord, i: number) => (
              <tr
                key={r.id}
                className={`${tableStyles.row} ${i % 2 === 1 ? tableStyles.rowEven : ""} ${r.judge === "NG" ? tableStyles.rowOoc : ""}`}
                onClick={() => s.setConfirmDelDailyId(null)}
                onDoubleClick={() => s.isAdmin && s.setEditDailyRecord(r)}
              >
                <td className={`${tableStyles.td} ${tableStyles.tdMono}`}>
                  {fmtDate(r.date)} {fmtTime(r.time)}
                </td>
                <td className={tableStyles.td}>
                  <span className={tableStyles.shiftBadge}>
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
                        background: r.judge === "OK" ? "#059669" : "#dc2626",
                      }}
                    />
                    {r.judge}
                  </span>
                </td>
                <td className={`${tableStyles.td} ${tableStyles.tdMono}`}>
                  {r.mcNo}
                </td>
                {s.isAdmin && (
                  <td
                    className={`${tableStyles.td} ${tableStyles.tdActions}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className={tableStyles.tdActionsInner}>
                      <button
                        className={tableStyles.editBtn}
                        onClick={() => s.setEditDailyRecord(r)}
                        type="button"
                      >
                        Edit
                      </button>
                      <button
                        className={`${tableStyles.deleteBtn} ${s.confirmDelDailyId === r.id ? tableStyles.deleteBtnConfirm : ""}`}
                        onClick={() => {
                          s.handleDailyDeleteRow(r.id);
                        }}
                        type="button"
                      >
                        {s.confirmDelDailyId === r.id ? "Confirm" : "Delete"}
                      </button>
                      {s.confirmDelDailyId === r.id && (
                        <button
                          className={tableStyles.cancelBtn}
                          onClick={() => s.setConfirmDelDailyId(null)}
                          type="button"
                        >
                          Cancel
                        </button>
                      )}
                    </span>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {s.isAdmin && s.showDailyInsert && (
        <div className={tableStyles.insertPanel}>
          <div className={tableStyles.insertPanelHeader}>
            <span className={tableStyles.insertPanelTitle}>
              + New Daily Record
            </span>
            {s.dailyInsertError && (
              <span className={tableStyles.insertPanelError}>
                {s.dailyInsertError}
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
                value={s.dailyDraft.date}
                onChange={(v) => s.setDailyDraft((p) => ({ ...p, date: v }))}
              />
            </div>
            <div
              className={tableStyles.insertField}
              style={{ width: 112, flex: "none" }}
            >
              <label className={tableStyles.insertLabel}>Time</label>
              <TimeInput
                value={s.dailyDraft.time}
                onChange={(v) => s.setDailyDraft((p) => ({ ...p, time: v }))}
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
                  color: s.derivedDailyShift && s.derivedDailyShift !== "—"
                    ? s.derivedDailyShift === "A"
                      ? SHIFT_COLOR.A
                      : s.derivedDailyShift === "B"
                        ? SHIFT_COLOR.B
                        : SHIFT_COLOR.C
                    : "var(--text-300)",
                }}
              >
                {s.derivedDailyShift || "—"}
              </div>
            </div>
            <div
              className={tableStyles.insertField}
              style={{ width: 120, flex: "none" }}
            >
              <label className={tableStyles.insertLabel}>
                Temp ({s.dailySpec.unit})
              </label>
              <input
                type="number"
                step="0.01"
                placeholder="0.00"
                className={`${tableStyles.insertInput} ${tableStyles.insertInputNum}`}
                value={s.dailyDraft.temp}
                onChange={(e) =>
                  s.setDailyDraft((p) => ({ ...p, temp: e.target.value }))
                }
              />
            </div>
            <div
              className={tableStyles.insertField}
              style={{ width: 90, flex: "none" }}
            >
              <label className={tableStyles.insertLabel}>Judge</label>
              <div
                className={tableStyles.insertPreview}
                style={{
                  color: s.dailyDraftJudge
                    ? STATUS_COLOR[s.dailyDraftJudge === "OK" ? "ok" : "ooc"]
                    : "var(--text-300)",
                }}
              >
                {s.dailyDraftJudge || "—"}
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
                    s.setDailyDraft({ date: "", time: "", temp: "" });
                    s.setDailyInsertError(null);
                  }}
                  disabled={s.dailyInserting}
                  type="button"
                >
                  Clear
                </button>
                <button
                  className={tableStyles.saveInsertBtn}
                  onClick={s.handleDailyInsert}
                  disabled={s.dailyInserting || !s.dailyDraftValid}
                  type="button"
                >
                  {s.dailyInserting ? "Saving..." : "Save"}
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
