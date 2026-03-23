'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import ThemeToggle from '@/app/components/ThemeToggle'
import styles from './offline.module.css'
import config from '@/config'

type OfflineMenu = 'temperature' | 'weight'

const MENU_ITEMS = [
  {
    id: 'temperature' as OfflineMenu,
    title: 'Refrigerator / Oven',
    subtitle: 'Temperature monitoring trend chart',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/>
      </svg>
    ),
  },
  {
    id: 'weight' as OfflineMenu,
    title: 'Weight Amount',
    subtitle: 'I-MR control chart with CPK',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
      </svg>
    ),
  },
]

function clearCookie(name: string) {
  document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Strict`
}

export default function OfflinePage() {
  const router = useRouter()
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
              <polyline points="15 18 9 12 15 6"/>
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
        <div className={styles.cardGrid}>
          {MENU_ITEMS.map((item, i) => (
            <button
              key={item.id}
              className={`${styles.card} ${styles[`card_${item.id}`]}`}
              style={{ animationDelay: `${i * 0.08}s` }}
              onClick={() => router.push(`/offline/${item.id}`)}
              aria-label={`Select ${item.title}`}
            >
              <div className={`${styles.iconWrap} ${styles[`icon_${item.id}`]}`}>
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
