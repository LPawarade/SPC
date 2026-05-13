import type { TempSpec } from "@/app/lib/offlineTypes";
import { fmtDate } from "@/app/lib/offlineUtils";
import type { TrendChartPoint, DailyDotPayload } from "./types";

// ── Tooltip — Trend ───────────────────────────────────────────────────────
export function TrendTooltip({ active, payload, spec }: {
  active?: boolean;
  payload?: Array<{ payload: TrendChartPoint }>;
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
      borderRadius: 8,
      padding: "12px 16px",
      fontSize: 14,
      fontFamily: "var(--font-mono)",
      boxShadow: "0 8px 24px rgba(0,0,0,.14)",
      minWidth: 190,
    }}>
      {(isOoc || isWarn) && (
        <div style={{
          background: isOoc ? "#dc2626" : "#d97706",
          color: "#fff",
          fontSize: 11,
          fontWeight: 800,
          letterSpacing: ".12em",
          padding: "2px 8px",
          borderRadius: 4,
          display: "inline-block",
          marginBottom: 8,
        }}>
          {isOoc ? "OUT OF CONTROL" : "WARNING"}
        </div>
      )}
      <div style={{ fontWeight: 700, fontSize: 14, color: "var(--text-700)", marginBottom: 8 }}>
        {fmtDate(d.rawDate)} {d.rawTime}
      </div>
      <div style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        borderTop: "1px solid var(--border-default)",
        paddingTop: 8,
      }}>
        <span style={{ fontSize: 13, color: "var(--text-500)", fontWeight: 600 }}>Temp</span>
        <span style={{
          fontSize: 26,
          fontWeight: 800,
          fontVariantNumeric: "tabular-nums",
          color: isOoc ? "#dc2626" : isWarn ? "#d97706" : "#059669",
        }}>
          {Number(d.temp).toFixed(2)}
        </span>
      </div>
      {/* ลบ spec limits section ออกทั้งหมด */}
    </div>
  );
}
// ── Tooltip — Daily ───────────────────────────────────────────────────────
export function DailyTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: DailyDotPayload }>;
}) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const isNG = d.status === "ooc";   // ✅ ใช้ status แทน judge
  const isWarn = d.status === "warn"; // ✅ เพิ่ม warn check
  const shiftColor: Record<string, string> = {
    A: "#2563eb",
    B: "#ea580c",
    C: "#7c3aed",
  };
  return (
    <div style={{
      background: "var(--surface-0)",
      border: `1px solid ${isNG ? "#fca5a5" : isWarn ? "#fcd34d" : "var(--border-default)"}`,
      borderRadius: 8,
      padding: "12px 16px",
      fontSize: 14,
      fontFamily: "var(--font-mono)",
      boxShadow: "0 8px 24px rgba(0,0,0,.14)",
      minWidth: 180,
    }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-700)" }}>
          {fmtDate(d.date)} {d.time}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{
          fontSize: 12,
          fontWeight: 800,
          color: shiftColor[d.shift] ?? "var(--text-400)",
          padding: "2px 8px",
          background: `${shiftColor[d.shift] ?? "#94a3b8"}18`,
          borderRadius: 4,
        }}>
          Shift {d.shift}
        </span>
      </div>
    </div>
      <div style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        borderTop: "1px solid var(--border-subtle)",
        paddingTop: 8,
      }}>
        <span style={{ fontSize: 13, color: "var(--text-500)", fontWeight: 600 }}>Temp</span>
        <span style={{
          fontSize: 26,
          fontWeight: 800,
          // ✅ สีตรงกับ zone: ooc=แดง, warn=เหลือง, ok=เขียว
          color: isNG ? "#dc2626" : isWarn ? "#d97706" : "#059669",
          fontVariantNumeric: "tabular-nums",
        }}>
          {Number(d.temp).toFixed(2)}
        </span>
      </div>
    </div>
  );
}
