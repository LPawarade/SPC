// weight/tooltips.tsx — I-Chart & MR-Chart tooltips
import type { WeightSpec } from "@/app/lib/offlineTypes";
import { type IChartPoint, SHIFT_COLOR } from "./types";

export function ITooltip({
  active, payload, spec, isX2867, isOil, is3Points
}: {
  active?: boolean;
  payload?: Array<{ payload: IChartPoint }>;
  spec?: WeightSpec;
  isX2867?: boolean;
  isOil?: boolean;
  is3Points?: boolean;
}) {
  if (!active || !payload?.length || !spec) return null;
  const d = payload[0].payload;
  const isOoc = d.status === "ooc";
  const isWarn = d.status === "warn";

  const xFields = (isX2867 || is3Points)
    ? [
        { label: "X1", val: d.x1 },
        { label: "X2", val: d.x2 },
        { label: "X3", val: d.x3 },
      ]
    : [
        { label: "X1", val: d.x1 },
        { label: "X2", val: d.x2 },
        { label: "X3", val: d.x3 },
        { label: "X4", val: d.x4 },
        { label: "X5", val: d.x5 },
      ];

  const hasXData = Boolean(isOil) && xFields.some((f) => f.val != null);

  return (
    <div style={{
      background: "var(--surface-0)",
      border: `1px solid ${isOoc ? "#fca5a5" : "var(--border-default)"}`,
      borderRadius: 8,
      padding: "10px 14px",
      fontSize: 12,
      fontFamily: "var(--font-mono)",
      boxShadow: "0 8px 24px rgba(0,0,0,.14)",
      minWidth: 180,
    }}>
      {(isOoc || isWarn) && (
        <div style={{
          background: isOoc ? "#dc2626" : "#d97706",
          color: "#fff",
          fontSize: 9,
          fontWeight: 800,
          letterSpacing: ".12em",
          padding: "2px 7px",
          borderRadius: 4,
          display: "inline-block",
          marginBottom: 7,
        }}>
          {isOoc ? "OUT OF CONTROL" : "WARNING"}
        </div>
      )}

      <div style={{ fontWeight: 700, fontSize: 11, color: "var(--text-700)", marginBottom: 2 }}>
        {d.rawDate} {d.rawTime}
      </div>
      <div style={{ fontSize: 10, color: "var(--text-400)", marginBottom: 8 }}>
        Shift <span style={{ color: SHIFT_COLOR[d.shift], fontWeight: 700 }}>{d.shift}</span>
        &nbsp;·&nbsp;{d.lot}
        {isOil && d.head && <>&nbsp;·&nbsp;Head <span style={{ fontWeight: 700 }}>{d.head}</span></>}
      </div>

      {/* X1–X5 หรือ X1–X3 */}
      {hasXData && (
        <div style={{
          borderTop: "1px solid var(--border-default)",
          paddingTop: 6,
          display: "flex",
          flexDirection: "column",
          gap: 2,
          fontSize: 10,
          marginBottom: 6,
        }}>
          {xFields
            .filter((f) => f.val != null)
            .map((f) => (
              <div key={f.label} style={{ display: "flex", justifyContent: "space-between", gap: 16 }}>
                <span style={{ color: "var(--text-400)", fontWeight: 700 }}>{f.label}</span>
                <span style={{ color: "var(--text-600)", fontVariantNumeric: "tabular-nums" }}>
                {f.val != null ? Number(f.val).toFixed(3) : '—'}
                </span>
              </div>
            ))}
        </div>
      )}

      {/* Avg */}
      <div style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        borderTop: "1px solid var(--border-default)",
        paddingTop: 6,
      }}>
        <span style={{ fontSize: 11, color: "var(--text-500)", fontWeight: 600 }}>
          {hasXData ? "Avg" : "Value"}
        </span>
        <span style={{
          fontSize: 22,
          fontWeight: 800,
          fontVariantNumeric: "tabular-nums",
          color: isOoc ? "#dc2626" : isWarn ? "#d97706" : "#059669",
        }}>
         {d.value != null ? Number(d.value).toFixed(3) : '—'}
        </span>
      </div>
    </div>
  );
}

export function MRTooltip({
  active,
  payload,
  spec,
}: {
  active?: boolean;
  payload?: Array<{ payload: IChartPoint }>;
  spec?: WeightSpec;
}) {
  if (!active || !payload?.length || !spec) return null;
  const d = payload[0].payload;
  const isOoc = d.mrStatus === "ooc";
  return (
    <div
      style={{
        background: "var(--surface-0)",
        border: `1px solid ${isOoc ? "#fca5a5" : "var(--border-default)"}`,
        borderRadius: 8,
        padding: "10px 14px",
        fontSize: 12,
        fontFamily: "var(--font-mono)",
        boxShadow: "0 8px 24px rgba(0,0,0,.12)",
        minWidth: 160,
      }}
    >
      {isOoc && (
        <div
          style={{
            background: "#dc2626",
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
          OOC
        </div>
      )}
      <div
        style={{
          fontWeight: 700,
          fontSize: 11,
          color: "var(--text-700)",
          marginBottom: 8,
        }}
      >
        {d.rawDate} {d.rawTime}
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderTop: "1px solid var(--border-default)",
          paddingTop: 6,
        }}
      >
        <span style={{ fontSize: 11, color: "var(--text-400)" }}>MR</span>
        <span
          style={{
            color: isOoc ? "#dc2626" : "#059669",
            fontWeight: 800,
            fontVariantNumeric: "tabular-nums",
            fontSize: 14,
          }}
        >
         {d.mr != null ? Number(d.mr).toFixed(3) : '—'}
        </span>
      </div>
      {/* <div style={{ color: "var(--text-300)", fontSize: 10, marginTop: 6 }}>
        MR-Max: {spec.rUcl.toFixed(3)}&nbsp;&nbsp;MR-CL: {spec.rCl.toFixed(3)}
      </div> */}
    </div>
  );
}
