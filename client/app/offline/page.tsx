'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import ThemeToggle from '@/app/components/ThemeToggle'
import styles from './offline.module.css'
import config from '@/config'

type OfflineMenu = 'temperature' | 'refrigerator' | 'oven' | 'weight'

interface MenuItem {
  id: OfflineMenu
  title: string
  subtitle: string
  accent: string
  icon: React.ReactNode
}

const MENU_ITEMS_2: MenuItem[] = [
  {
    id: 'temperature',
    title: 'Refrigerator / Oven',
    subtitle: 'Temperature monitoring trend chart',
    accent: '#0ea5e9',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z" />
      </svg>
    ),
  },
  {
    id: 'weight',
    title: 'Weight Amount',
    subtitle: 'I-MR control chart with CPK',
    accent: '#10b981',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
      </svg>
    ),
  },
]

const MENU_ITEMS_3: MenuItem[] = [
  {
    id: 'refrigerator',
    title: 'Refrigerator',
    subtitle: 'Trend chart & daily 5-min monitoring',
    accent: '#0ea5e9',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="2" width="16" height="20" rx="2" />
        <line x1="4" y1="10" x2="20" y2="10" />
        <line x1="9" y1="6" x2="9" y2="8" />
        <line x1="9" y1="14" x2="9" y2="18" />
      </svg>
    ),
  },
  {
    id: 'oven',
    title: 'Oven',
    subtitle: 'Trend chart — Epoxy-tek / Head',
    accent: '#f97316',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <circle cx="8" cy="10" r="2" />
        <circle cx="16" cy="10" r="2" />
        <line x1="5" y1="16" x2="19" y2="16" />
      </svg>
    ),
  },
  {
    id: 'weight',
    title: 'Weight Amount',
    subtitle: 'I-MR control chart with CPK',
    accent: '#10b981',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
      </svg>
    ),
  },
]

function clearCookie(name: string) {
  document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Strict`
}

function OfflineContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [role, setRole] = useState('')
  const [user, setUser] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function verifyAuth() {
      try {
        const res = await fetch(`${config.apiServer}/api/auth/me`, {
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${decodeURIComponent(
              document.cookie.match(/(?:^|; )spc_token=([^;]*)/)?.[1] ?? ''
            )}`,
          },
        })
        if (!res.ok || cancelled) {
          if (!cancelled) { clearCookie('spc_token'); sessionStorage.clear(); router.replace('/login') }
          return
        }
        const data = await res.json()
        if (!data.success || !data.user) {
          if (!cancelled) { clearCookie('spc_token'); sessionStorage.clear(); router.replace('/login') }
          return
        }
        if (!cancelled) {
          setRole(data.user.role ?? '')
          setUser(data.user.username ?? '')
          sessionStorage.setItem('spc_role', data.user.role ?? '')
          sessionStorage.setItem('spc_user', data.user.username ?? '')
          setReady(true)
        }
      } catch {
        if (!cancelled) { clearCookie('spc_token'); sessionStorage.clear(); router.replace('/login') }
      }
    }
    verifyAuth()
    return () => { cancelled = true }
  }, [router])

  if (!ready) return null

  const initials = user ? user.slice(0, 2).toUpperCase() : '??'

  // ── เลือกแบบเมนู ──────────────────────────────────────────────────────────
  // ค่าเริ่มต้น = 2 เมนู, เพิ่ม ?v=3 ใน URL เพื่อได้ 3 เมนู
  //const items = searchParams.get('v') === '3' ? MENU_ITEMS_3 : MENU_ITEMS_2
  // หรือถ้าอยากล็อคตายตัว ให้ comment บรรทัดบน แล้ว uncomment บรรทัดที่ต้องการ:
  // const items = MENU_ITEMS_2   // ล็อค 2 เมนูเสมอ
  const items = MENU_ITEMS_3   // ล็อค 3 เมนูเสมอ

  const handleLogout = async () => {
    try {
      await fetch(`${config.apiServer}/api/auth/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${decodeURIComponent(
            document.cookie.split('; ').find(c => c.startsWith('spc_token='))?.split('=')[1] ?? ''
          )}`,
        },
      })
    } catch { /* continue */ } finally {
      clearCookie('spc_token'); sessionStorage.clear(); router.replace('/login')
    }
  }

  return (
    <div className={styles.root}>
      <div className={styles.bgGrid} />
      <header className={styles.topBar}>
        <div className={styles.brand}>
          <button className={styles.backBtn} onClick={() => router.push('/menu')} type="button">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <span className={styles.brandName}>SPC System</span>
          <span className={styles.breadcrumb}>/ Offline</span>
        </div>
        <div className={styles.topRight}>
          <div className={styles.userBadge}>
            <div className={styles.avatar}>{initials}</div>
            <span className={styles.userName}>{user}</span>
            <span className={`${styles.rolePill} ${role === 'admin' ? styles.pillAdmin : styles.pillProd}`}>{role}</span>
          </div>
          <ThemeToggle />
          <button className={styles.logoutBtn} onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.pageHeader}>
          <h1 className={styles.pageTitle}>Offline Data</h1>
          <p className={styles.pageSubtitle}>Select a monitoring type to view trend and control charts</p>
        </div>

        <div className={styles.cardGrid} data-count={items.length}>
          {items.map((item, i) => (
            <button
              key={item.id}
              className={`${styles.card} ${styles[`card_${item.id}`]}`}
              style={{ animationDelay: `${i * 0.08}s`, '--card-accent': item.accent } as React.CSSProperties}
              onClick={() => router.push(`/offline/${item.id}`)}
              aria-label={`Select ${item.title}`}
            >
              <div
                className={`${styles.iconWrap} ${styles[`icon_${item.id}`]}`}
                style={{ background: `${item.accent}18`, border: `1px solid ${item.accent}33`, color: item.accent }}
              >
                {item.icon}
              </div>
              <div className={styles.cardBody}>
                <h2 className={styles.cardTitle}>{item.title}</h2>
                <p className={styles.cardSubtitle}>{item.subtitle}</p>
              </div>
              <div className={styles.arrowWrap}>
                <span className={styles.arrow}>→</span>
              </div>
            </button>
          ))}
        </div>
      </main>
    </div>
  )
}

export default function OfflinePage() {
  return (
    <Suspense>
      <OfflineContent />
    </Suspense>
  )
}