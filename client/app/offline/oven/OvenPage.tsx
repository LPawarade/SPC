"use client";

import Link from "next/link";
import { Settings, Database } from "lucide-react";
import ThemeToggle from "@/app/components/ThemeToggle";
import TempEditModal from "@/app/components/TempEditModal";
import SettingOfflinePage from "@/app/components/SettingOfflinePage";
import layoutStyles from "../styles/layout.module.css";
import topbarStyles from "../styles/topbar.module.css";
import { useOvenPage } from "./useOvenPage";
import TrendTab from "./TrendTab";
import DailyTab from "./DailyTab";


export default function OvenPage() {
  const s = useOvenPage();

  if (!s.ready) return null;

  const tabBtn = (active: boolean) => ({
    height: 32,
    padding: "0 16px",
    border: active
      ? "1px solid var(--accent-600)"
      : "1px solid var(--border-subtle)",
    borderRadius: "var(--r-sm)",
    background: active ? "var(--accent-600)" : "var(--surface-0)",
    color: active ? "#fff" : "var(--text-500)",
    fontFamily: "var(--font-sans)",
    fontSize: "0.8125rem",
    fontWeight: 700,
    cursor: "pointer",
    transition: "all 120ms ease-out",
    whiteSpace: "nowrap" as const,
  });

  return (
    <div className={layoutStyles.root}>
      <div className={layoutStyles.bgGrid} />

      <header className={topbarStyles.topBar}>
        <div className={topbarStyles.brand}>
          <button
            type="button"
            onClick={() => s.router.push("/offline")}
            style={{
              display: "flex", alignItems: "center", justifyContent: "center",
              width: 30, height: 30,
              border: "1px solid var(--border-subtle)", borderRadius: 8,
              background: "transparent", color: "var(--text-400)", cursor: "pointer",
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <Link href="/menu" className={topbarStyles.brandName} style={{ textDecoration: 'none' }}>
            SPC System
          </Link>
          <span className={topbarStyles.pageBreadcrumb}>
            / <Link href="/offline" className={topbarStyles.breadcrumbLink}>Offline</Link> / <span className={topbarStyles.breadcrumbCurrent}>Oven</span>
          </span>
        </div>
        <div className={topbarStyles.topRight}>
          <ThemeToggle />
          {s.isAdmin && (
            <button className={`${topbarStyles.dbToggle} ${s.isReal ? topbarStyles.dbToggleReal : ""}`} onClick={() => s.setIsReal((p) => !p)}>
              <Database size={13} />
            </button>
          )}
          {s.isAdmin && (
            <button type="button" className={topbarStyles.iconBtn} aria-label="Settings" onClick={() => s.setShowSettings(true)}>
              <Settings size={15} />
            </button>
          )}
          <div className={topbarStyles.userBadge}>
            <div className={topbarStyles.avatar}>{s.initials}</div>
            <span className={topbarStyles.userName}>{s.user}</span>
            <span className={`${topbarStyles.rolePill} ${s.isAdmin ? topbarStyles.pillAdmin : topbarStyles.pillProd}`}>{s.role}</span>
          </div>
          <button className={topbarStyles.logoutBtn} onClick={s.handleLogout}>Sign out</button>
        </div>
      </header>

      <main className={layoutStyles.main}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, borderBottom: "1px solid var(--border-subtle)", paddingBottom: 16 }}>
          <button style={tabBtn(s.tab === "trend")} onClick={() => s.setTab("trend")}>Trend Chart</button>
          <button style={tabBtn(s.tab === "daily")} onClick={() => s.setTab("daily")}>Daily Monitor</button>
          <span style={{ marginLeft: "auto", fontFamily: "var(--font-sans)", fontSize: "0.75rem", color: "var(--text-300)", letterSpacing: ".04em" }}>
            {s.tMachineNo || s.dMachineNo || ""}
          </span>
        </div>

        {s.tab === "trend" && <TrendTab s={s} />}
        {s.tab === "daily" && <DailyTab s={s} />}
      </main>

      {/* Modals */}
      {s.editDailyRecord && (
        <TempEditModal
          record={{
            id: s.editDailyRecord.id,
            date: s.editDailyRecord.date,
            time: s.editDailyRecord.time,
            temp: s.editDailyRecord.temp,
            judgement: s.editDailyRecord.judge,
            shift: s.editDailyRecord.shift,
            lotMO: s.editDailyRecord.lotMO,
          }}
          spec={s.dailySpec}
          process="Oven"
          processId={s.dailySpec.processId}
          onClose={() => s.setEditDailyRecord(null)}
          onSaved={(updated: any) => {
            s.setDRecords((prev) =>
              prev
                .map((r) =>
                  r.id === updated.id
                    ? {
                        ...r,
                        date: updated.date,
                        time: updated.time,
                        temp: updated.temp,
                        shift: updated.shift,
                        lotMO: updated.lotMO,
                        judge: updated.judgement,
                      }
                    : r,
                )
                .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)),
            );
            s.setEditDailyRecord(null);
          }}
          onDelete={(id: number) => {
            s.setDRecords((prev) => prev.filter((r) => r.id !== id));
            s.setEditDailyRecord(null);
          }}
        />
      )}

      {s.showSettings && (
        <div style={{ position: "fixed", inset: 0, zIndex: 9999, background: "var(--surface-0)" }}>
          <SettingOfflinePage process="Oven" onBack={s.handleSettingsBack} />
        </div>
      )}

      {s.editRecord && (
        <TempEditModal
          record={s.editRecord}
          spec={s.trendSpec}
          process="Oven"
          processId={s.trendSpec.processId}
          onClose={() => s.setEditRecord(null)}
          onSaved={s.handleSaved}
          onDelete={(id: number) => {
            s.setTRecords((prev) => prev.filter((r) => r.id !== id));
            s.setEditRecord(null);
          }}
        />
      )}
    </div>
  );
}
