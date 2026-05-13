"use client";

import { Database, Settings } from "lucide-react";
import Link from "next/link";
import ThemeToggle from "@/app/components/ThemeToggle";
import WeightEditModal from "./WeightEditModal";
import SettingOfflinePage from "@/app/components/SettingOfflinePage";
import layoutStyles from "../styles/layout.module.css";
import topbarStyles from "../styles/topbar.module.css";
import { useWeightPage } from "./useWeightPage";
import WeightContent from "./WeightContent";

export default function WeightPage() {
  const s = useWeightPage();

  if (!s.ready) return null;

  return (
    <div className={layoutStyles.root}>
      <div className={layoutStyles.bgGrid} />

      <header className={topbarStyles.topBar}>
        <div className={topbarStyles.brand}>
          <button
            type="button"
            onClick={() => s.router.push("/offline")}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 30,
              height: 30,
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              background: "transparent",
              color: "var(--text-400)",
              cursor: "pointer",
              flexShrink: 0,
            }}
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
          <Link href="/menu" className={topbarStyles.brandName} style={{ textDecoration: 'none' }}>
            SPC System
          </Link>
          <span className={topbarStyles.pageBreadcrumb}>
            / <Link href="/offline" className={topbarStyles.breadcrumbLink}>Offline</Link> / <span className={topbarStyles.breadcrumbCurrent}>Weight Amount</span>
          </span>
        </div>
        <div className={topbarStyles.topRight}>
          <ThemeToggle />
          {s.role === "admin" && (
            <button
              className={`${topbarStyles.dbToggle} ${s.isReal ? topbarStyles.dbToggleReal : ""}`}
              // WHY: ใช้ handleToggleReal แทน setIsReal ตรงๆ
              // เพื่อให้ refetch อัตโนมัติเมื่อสลับ real/fake หลัง apply แล้ว
              // เหมือนกับ pattern ใน InlinePage
              onClick={s.handleToggleReal}
              disabled={s.loading}
            >
              <Database size={13} />
            </button>
          )}
          {s.role === "admin" && (
            <button
              type="button"
              className={topbarStyles.iconBtn}
              aria-label="Settings"
              onClick={() => s.setShowSettings(true)}
            >
              <Settings size={15} />
            </button>
          )}
          <div className={topbarStyles.userBadge}>
            <div className={topbarStyles.avatar}>{s.initials}</div>
            <span className={topbarStyles.userName}>{s.user}</span>
            <span
              className={`${topbarStyles.rolePill} ${s.role === "admin" ? topbarStyles.pillAdmin : topbarStyles.pillProd
                }`}
            >
              {s.role}
            </span>
          </div>
          <button className={topbarStyles.logoutBtn} onClick={s.handleLogout}>
            Sign out
          </button>
        </div>
      </header>

      <main className={layoutStyles.main}>
        <WeightContent s={s} />
      </main>

      {s.editRecord && (
        <WeightEditModal
          record={s.editRecord}
          spec={s.spec}
          process={s.isOil ? "Oil" : "Adh"}
          processId={s.spec.processId}
          isX2867={s.is3Points}
          onClose={() => s.setEditRecord(null)}
          onSaved={s.handleSaved}
          onDelete={(id) => {
            s.handleDeleteRow(id);
            s.setEditRecord(null);
          }}
        />
      )}

      {s.showSettings && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "var(--surface-0)",
          }}
        >
          <SettingOfflinePage process={s.isOil ? "Oil" : ("Adh" as any)} onBack={s.handleSettingsBack} />
        </div>
      )}
    </div>
  );
}