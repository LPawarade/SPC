'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import ThemeToggle from '../components/ThemeToggle'
import styles from './menu.module.css'

type MenuType = 'inline' | 'offline'

// ── Cookie helper ──────────────────────────────────────────────
// expire ย้อนหลัง = ลบ cookie ทันที
function clearCookie(name: string) {
  document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Strict`
}
// ──────────────────────────────────────────────────────────────

const MENU_ITEMS = [
  {
    id: 'inline' as MenuType,
    type: 'In-line',
    title: 'In-line Process',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
      </svg>
    ),
    desc: 'Real-time monitoring and control of production processes as they happen on the line.',
    features: ['Live data streaming', 'Instant out-of-control alerts', 'X̄-R & X̄-S control charts'],
    variant: 'inline' as const,
  },
  {
    id: 'offline' as MenuType,
    type: 'Offline',
    title: 'Offline Analysis',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
      </svg>
    ),
    desc: 'Historical data analysis and process capability studies from imported production records.',
    features: ['Batch data import', 'Process capability (Cpk, Cp)', 'Nelson Rules violation report'],
    variant: 'offline' as const,
  },
]

export default function MenuPage() {
  const router = useRouter()

  const [role, setRole] = useState<string>('')
  const [user, setUser] = useState<string>('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const storedRole = sessionStorage.getItem('spc_role') ?? ''
    const storedUser = sessionStorage.getItem('spc_user') ?? ''

    // ✅ ตรวจ sessionStorage สำหรับ display data
    //    ตรวจ cookie จริงๆ ทำที่ middleware แล้ว — ถ้าถึงหน้านี้ได้ = ผ่าน auth แล้ว
    //    แต่ยัง guard กรณี user เปิด tab ใหม่ (sessionStorage หาย แต่ cookie ยังอยู่)
    if (!storedRole) {
      // sessionStorage หาย → ดึง role จาก cookie token แทนไม่ได้ (httpOnly ในอนาคต)
      // ทำได้แค่ส่งกลับ login เพื่อ re-authenticate
      router.replace('/login')
      return
    }

    setRole(storedRole)
    setUser(storedUser)
    setReady(true)
  }, [router])

  if (!ready) return null

  const initials = user ? user.slice(0, 2).toUpperCase() : '??'

  const handleSelect = (type: MenuType) => {
    sessionStorage.setItem('spc_menu_type', type)
    router.push(`/${type}`)
  }

  const handleLogout = async () => {
    try {
      // ✅ แจ้ง backend ให้ invalidate token (รองรับ JWT blacklist ในอนาคต)
      await fetch(
        `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'}/api/auth/logout`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${decodeURIComponent(
              document.cookie
                .split('; ')
                .find((c) => c.startsWith('spc_token='))
                ?.split('=')[1] ?? ''
            )}`,
          },
        }
      )
    } catch {
      // logout ฝั่ง client ต่อได้แม้ server error
    } finally {
      // ✅ ล้าง cookie ที่ middleware ใช้ + sessionStorage ที่ UI ใช้
      clearCookie('spc_token')
      sessionStorage.clear()
      router.replace('/login')
    }
  }

  return (
    <div className={styles.root}>
      <div className={styles.bgGrid} />

      {/* Top Bar */}
      <header className={styles.topBar}>
        <div className={styles.brand}>
          <div className={styles.logoMark} />
          <span className={styles.brandName}>SPC System</span>
        </div>

        <div className={styles.topRight}>
          <div className={styles.userBadge}>
            <div className={styles.avatar}>{initials}</div>
            <span className={styles.userName}>{user}</span>
            <span className={`${styles.rolePill} ${role === 'admin' ? styles.pillAdmin : styles.pillProd}`}>
              {role}
            </span>
          </div>
          <ThemeToggle />
          <button className={styles.logoutBtn} onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </header>

      {/* Main */}
      <main className={styles.main}>
        <div className={styles.pageHeader}>
          <span className={styles.eyebrow}>Control Type</span>
          <h1 className={styles.pageTitle}>
            Select <strong>Process Mode</strong>
          </h1>
          <p className={styles.pageSubtitle}>
            Choose how you want to monitor and analyze your production data
          </p>
        </div>

        <div className={styles.cardGrid}>
          {MENU_ITEMS.map((item, i) => (
            <button
              key={item.id}
              className={`${styles.card} ${styles[`card_${item.variant}`]}`}
              style={{ animationDelay: `${i * 0.08}s` }}
              onClick={() => handleSelect(item.id)}
              aria-label={`Select ${item.title}`}
            >
              <div className={`${styles.iconWrap} ${styles[`icon_${item.variant}`]}`}>
                {item.icon}
              </div>

              <span className={`${styles.cardType} ${styles[`type_${item.variant}`]}`}>
                {item.type}
              </span>
              <h2 className={styles.cardTitle}>{item.title}</h2>
              <p className={styles.cardDesc}>{item.desc}</p>

              <div className={styles.features}>
                {item.features.map((f) => (
                  <div key={f} className={styles.featureItem}>
                    <span className={`${styles.dot} ${styles[`dot_${item.variant}`]}`} />
                    {f}
                  </div>
                ))}
              </div>

              <span className={styles.arrow}>→</span>
            </button>
          ))}
        </div>
      </main>

      <footer className={styles.footer}>
        <span className={styles.footerText}>
          SPC System v1.0.0 · Statistical Process Control Platform
        </span>
      </footer>
    </div>
  )
}