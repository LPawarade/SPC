"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ThemeToggle from "../components/ThemeToggle";
import styles from "./menu.module.css";
import config from "@/config";
import topbarStyles from "../inline/styles/topbar.module.css";

type MenuType = "inline" | "offline";

function clearCookie(name: string) {
  document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Strict`;
}

const MENU_ITEMS = [
  {
    id: "inline" as MenuType,
    title: "SPC In-line data",
    icon: (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
      </svg>
    ),
    variant: "inline" as const,
    disabled: false, // เพิ่ม field disabled
  },
  {
    id: "offline" as MenuType,
    title: "SPC Offline data",
    icon: (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
      </svg>
    ),
    variant: "offline" as const,
    // disabled: false, // เดิม
    disabled: false,
  },
];

export default function MenuPage() {
  const router = useRouter();
  const [role, setRole] = useState<string>("");
  const [user, setUser] = useState<string>("");
  const [rights, setRights] = useState<string>(""); // เพิ่ม
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function verifyAuth() {
      try {
        const res = await fetch(`${config.apiServer}/api/auth/me`, {
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${decodeURIComponent(
              document.cookie.match(/(?:^|; )spc_token=([^;]*)/)?.[1] ?? "",
            )}`,
          },
        });

        if (!res.ok || cancelled) {
          if (!cancelled) {
            clearCookie("spc_token");
            sessionStorage.clear();
            router.replace("/login");
          }
          return;
        }

        const data = await res.json();
        if (!data.success || !data.user) {
          if (!cancelled) {
            clearCookie("spc_token");
            sessionStorage.clear();
            router.replace("/login");
          }
          return;
        }

        if (!cancelled) {
          setRole(data.user.role ?? "");
          setUser(data.user.username ?? "");
          setRights(
            sessionStorage.getItem("spc_rights") ?? data.user.role ?? "",
          ); // เพิ่ม
          sessionStorage.setItem("spc_role", data.user.role ?? "");
          sessionStorage.setItem("spc_user", data.user.username ?? "");
          setReady(true);
        }
      } catch {
        if (!cancelled) {
          clearCookie("spc_token");
          sessionStorage.clear();
          router.replace("/login");
        }
      }
    }

    verifyAuth();
    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    if (!ready) return;

    for (let i = 0; i < 10; i++) {
      window.history.pushState({ spcGuard: true }, "", window.location.href);
    }

    function handlePopState() {
      window.history.pushState({ spcGuard: true }, "", window.location.href);
    }

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [ready]);

  if (!ready) return null;

  const initials = user ? user.slice(0, 2).toUpperCase() : "??";

  // ── handleSelect: เพิ่ม guard ป้องกัน disabled item ──
  const handleSelect = (type: MenuType) => {
    // เดิม:
    // sessionStorage.setItem('spc_menu_type', type)
    // router.push(`/${type}`)

    const item = MENU_ITEMS.find((m) => m.id === type);
    if (item?.disabled) return; // double protection กัน disabled item
    sessionStorage.setItem("spc_menu_type", type);
    router.push(`/${type}`);
  };

  const handleLogout = async () => {
    try {
      await fetch(`${config.apiServer}/api/auth/logout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${decodeURIComponent(
            document.cookie
              .split("; ")
              .find((c) => c.startsWith("spc_token="))
              ?.split("=")[1] ?? "",
          )}`,
        },
      });
    } catch {
      /* continue */
    } finally {
      clearCookie("spc_token");
      sessionStorage.clear();
      router.replace("/login");
    }
  };

  return (
    <div className={styles.root}>
      <div className={styles.bgGrid} />

      <header className={topbarStyles.topBar}>
        <div className={topbarStyles.brand}>
          <span className={topbarStyles.brandName}>SPC System</span>
        </div>
        <div className={topbarStyles.topRight}>
          <ThemeToggle />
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

      <main className={styles.main}>
        <div className={styles.cardGrid}>
          {MENU_ITEMS.map((item, i) => (
            <button
              key={item.id}
              className={`${styles.card} ${styles[`card_${item.variant}`]} ${item.disabled ? styles.cardDisabled : ""}`}
              style={{ animationDelay: `${i * 0.08}s` }}
              onClick={() => handleSelect(item.id)}
              aria-disabled={item.disabled}
              aria-label={`Select ${item.title}`}
            >
              <div
                className={`${styles.iconWrap} ${styles[`icon_${item.variant}`]}`}
              >
                {item.icon}
              </div>

              <h2 className={styles.cardTitle}>{item.title}</h2>

              <div className={styles.arrowWrap}>
                {/* เดิม: <span className={styles.arrow}>→</span> */}
                {item.disabled ? (
                  <span className={styles.comingSoon}>Coming Soon</span>
                ) : (
                  <span className={styles.arrow}>→</span>
                )}
              </div>
            </button>
          ))}
        </div>
      </main>
    </div>
  );
}
