import type { TempSpec } from "@/app/lib/offlineTypes";
import { fmtDate } from "@/app/lib/offlineUtils";
import type { OvenDotPayload, DailyDotPayload } from "./types";

// ── Tooltip — Oven (Trend) ────────────────────────────────────────────────
export function OvenTooltip({ active, payload, spec }: {
  active?: boolean;
  payload?: Array<{ payload: OvenDotPayload }>;
  spec?: TempSpec;
}) {
  if (!active || !payload?.length || !spec) return null;
  const d = payload[0].payload;
  const isOoc = d.status === "ooc";
  const isWarn = d.status === "warn";
  return (
    <div style={{
      background: "var(--surface-0)",
      border: `1px solid ${isOoc ? "#fca5a5" : "var(--border-default)"}`,
      borderRadius: 8, padding: "12px 16px", fontSize: 14,
      fontFamily: "var(--font-mono)", boxShadow: "0 8px 24px rgba(0,0,0,.14)", minWidth: 190,
    }}>
      {(isOoc || isWarn) && (
        <div style={{
          background: isOoc ? "#dc2626" : "#d97706", color: "#fff",
          fontSize: 11, fontWeight: 800, letterSpacing: ".12em",
          padding: "2px 8px", borderRadius: 4, display: "inline-block", marginBottom: 8,
        }}>
          {isOoc ? "OUT OF CONTROL" : "WARNING"}
        </div>
      )}
      <div style={{ fontWeight: 700, fontSize: 14, color: "var(--text-700)", marginBottom: 6 }}>
        {fmtDate(d.rawDate)} {d.rawTime}
      </div>
      {d.lotMO && (
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
          LOT: {d.lotMO}
        </div>
      )}
      <div style={{
        display: "flex", justifyContent: "space-between", alignItems: "baseline",
        borderTop: "1px solid var(--border-default)", paddingTop: 8,
      }}>
        <span style={{ fontSize: 13, color: "var(--text-500)", fontWeight: 600 }}>Temp</span>
        <span style={{
          fontSize: 26, fontWeight: 800, fontVariantNumeric: "tabular-nums",
          color: isOoc ? "#dc2626" : isWarn ? "#d97706" : "#059669",
        }}>{d.temp != null ? Number(d.temp).toFixed(2) : '—'}</span>
      </div>
    </div>
  );
}

// ── Tooltip — Daily ───────────────────────────────────────────────────────
export function DailyTooltip({ active, payload }: {
  active?: boolean;
  payload?: Array<{ payload: DailyDotPayload }>;
}) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const isNG = d.status === "ooc";
  const isWarn = d.status === "warn";
  return (
    <div style={{
      background: "var(--surface-0)",
      border: `1px solid ${isNG ? "#fca5a5" : isWarn ? "#fcd34d" : "var(--border-default)"}`,
      borderRadius: 8, padding: "12px 16px", fontSize: 14,
      fontFamily: "var(--font-mono)", boxShadow: "0 8px 24px rgba(0,0,0,.14)", minWidth: 180,
    }}>
      {(isNG || isWarn) && (
        <div style={{
          background: isNG ? "#dc2626" : "#d97706", color: "#fff",
          fontSize: 11, fontWeight: 800, letterSpacing: ".12em",
          padding: "2px 8px", borderRadius: 4, display: "inline-block", marginBottom: 8,
        }}>
          {isNG ? "OUT OF CONTROL" : "WARNING"}
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-700)" }}>
          {fmtDate(d.date)} {d.time}
        </div>
        {d.lotMO && (
          <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4 }}>
            LOT: {d.lotMO}
          </div>
        )}
      </div>
      <div style={{
        display: "flex", justifyContent: "space-between", alignItems: "baseline",
        borderTop: "1px solid var(--border-subtle)", paddingTop: 8,
      }}>
        <span style={{ fontSize: 13, color: "var(--text-500)", fontWeight: 600 }}>Temp</span>
        <span style={{
          fontSize: 26, fontWeight: 800,
          // ✅ สีตรงกับโซน
          fontVariantNumeric: "tabular-nums",
        }}>{d.temp != null ? Number(d.temp).toFixed(2) : '—'}</span>
      </div>
    </div>
  );
}