'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import ThemeToggle from '../components/ThemeToggle'
import styles from './menu.module.css'

type MenuType = 'inline' | 'offline'

function clearCookie(name: string) {
  document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Strict`
}

const MENU_ITEMS = [
  {
    id: 'inline' as MenuType,
    title: 'SPC In-line data',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
      </svg>
    ),
    variant: 'inline' as const,
  },
  {
    id: 'offline' as MenuType,
    title: 'SPC Offline data',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
      </svg>
    ),
    variant: 'offline' as const,
  },
]

export default function MenuPage() {
  const router = useRouter()
  const [role, setRole] = useState<string>('')
  const [user, setUser] = useState<string>('')
  const [ready, setReady] = useState(false)

  // ── Auth verification: ตรวจสอบ token ผ่าน API แทน sessionStorage ──
  useEffect(() => {
    let cancelled = false

    async function verifyAuth() {
      try {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'}/api/auth/me`,
          {
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${decodeURIComponent(
                document.cookie.match(/(?:^|; )spc_token=([^;]*)/)?.[ 1] ?? ''
              )}`,
            },
          }
        )

        if (!res.ok || cancelled) {
          if (!cancelled) {
            clearCookie('spc_token')
            sessionStorage.clear()
            router.replace('/login')
          }
          return
        }

        const data = await res.json()
        if (!data.success || !data.user) {
          if (!cancelled) {
            clearCookie('spc_token')
            sessionStorage.clear()
            router.replace('/login')
          }
          return
        }

        if (!cancelled) {
          setRole(data.user.role ?? '')
          setUser(data.user.username ?? '')
          // sync sessionStorage สำหรับ sub-pages ที่ยังใช้อยู่
          sessionStorage.setItem('spc_role', data.user.role ?? '')
          sessionStorage.setItem('spc_user', data.user.username ?? '')
          setReady(true)
        }
      } catch {
        if (!cancelled) {
          clearCookie('spc_token')
          sessionStorage.clear()
          router.replace('/login')
        }
      }
    }

    verifyAuth()
    return () => { cancelled = true }
  }, [router])

  // ── Back button guard: ดัก browser back ไม่ให้กลับไป login ──
  useEffect(() => {
    if (!ready) return

    // Push หลาย entries เพื่อสร้าง buffer ป้องกัน back ออกจาก web
    for (let i = 0; i < 10; i++) {
      window.history.pushState({ spcGuard: true }, '', window.location.href)
    }

    function handlePopState() {
      // เมื่อ user กด back, push state กลับมาทันที → ทำให้ยังอยู่หน้าเดิม
      window.history.pushState({ spcGuard: true }, '', window.location.href)
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [ready])

  if (!ready) return null

  const initials = user ? user.slice(0, 2).toUpperCase() : '??'

  const handleSelect = (type: MenuType) => {
    sessionStorage.setItem('spc_menu_type', type)
    router.push(`/${type}`)
  }

  const handleLogout = async () => {
    try {
      await fetch(
        `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'}/api/auth/logout`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${decodeURIComponent(
              document.cookie.split('; ').find((c) => c.startsWith('spc_token='))?.split('=')[1] ?? ''
            )}`,
          },
        }
      )
    } catch { /* continue */ } finally {
      clearCookie('spc_token')
      sessionStorage.clear()
      router.replace('/login')
    }
  }

  return (
    <div className={styles.root}>
      <div className={styles.bgGrid} />

      <header className={styles.topBar}>
        <div className={styles.brand}>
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
          <button className={styles.logoutBtn} onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      <main className={styles.main}>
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

              <h2 className={styles.cardTitle}>{item.title}</h2>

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