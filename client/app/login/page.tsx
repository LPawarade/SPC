'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Eye, EyeOff } from 'lucide-react'
import ThemeToggle from '../components/ThemeToggle'
import styles from './login.module.css'
import config from '@/config'

// ── Cookie helper ──────────────────────────────────────────────
function setCookie(name: string, value: string, hours = 8) {
  const expires = new Date(Date.now() + hours * 60 * 60 * 1000).toUTCString()
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; expires=${expires}; SameSite=Strict`
}
// ──────────────────────────────────────────────────────────────

export default function LoginPage() {
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [checking, setChecking] = useState(true)

  // ── ตรวจสอบว่า login อยู่แล้วหรือไม่ (ป้องกันกด back กลับมา) ──
  useEffect(() => {
    async function checkExistingAuth() {
      try {
        const tokenMatch = document.cookie.match(/(?:^|; )spc_token=([^;]*)/)
        if (!tokenMatch) { setChecking(false); return }

        const res = await fetch(
          `${config.apiServer}/api/auth/me`,
          {
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${decodeURIComponent(tokenMatch[1])}`,
            },
          }
        )
        const data = await res.json()
        if (res.ok && data.success) {
          // ยังมี token ที่ valid → ส่งไป menu เลย ไม่ให้อยู่หน้า login
          router.replace('/menu')
          return
        }
      } catch { /* token ไม่ valid, แสดง login ตามปกติ */ }
      setChecking(false)
    }
    checkExistingAuth()
  }, [router])

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const res = await fetch(
        `${config.apiServer}/api/auth/login`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        }
      )

      const data = await res.json()

      if (!res.ok || !data.success) {
        setError(data.message ?? 'Invalid username or password.')
        return
      }

      setCookie('spc_token', data.token, 8)
      sessionStorage.setItem('spc_role', data.user.role)
      sessionStorage.setItem('spc_user', data.user.username)
      sessionStorage.setItem('spc_fullname', data.user.fullname ?? '')
      sessionStorage.setItem('spc_rights', data.user.rights ?? '')

      router.replace('/menu')
    } catch {
      setError('Cannot connect to server. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  // ขณะเช็ค auth อยู่ ไม่แสดงหน้า login (ป้องกัน flash)
  if (checking) return null

  return (
    <div className={styles.root}>
      <div className={styles.bgGrid} />
      <div className={styles.bgGlow} />

      <div className={styles.toggleWrap}>
        <ThemeToggle />
      </div>

      <div className={styles.card}>
        {/* Brand */}
        <div className={styles.brand}>
          <span className={styles.brandName}>SPC System</span>
        </div>

        {/* Header */}
        <div className={styles.formHeader}>
          <span className={styles.eyebrow}>Welcome back</span>
          <h1 className={styles.title}>Sign in</h1>
          <p className={styles.subtitle}>Enter your credentials to access SPC System</p>
        </div>

        {/* Form */}
        <form onSubmit={handleLogin} noValidate>
          <div className={styles.fieldGroup}>

            {/* Username */}
            <div className={styles.field}>
              <label className={styles.label} htmlFor="username">Username</label>
              <div className={styles.inputWrap}>
                <span className={styles.inputIcon}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
                  </svg>
                </span>
                <input
                  id="username"
                  type="text"
                  className={`${styles.input} ${styles.upper}`}
                  placeholder="Enter username"
                  value={username}
                  onChange={(e) => { setUsername(e.target.value.toUpperCase()); setError('') }}
                  autoComplete="username"
                  required
                />
              </div>
            </div>

            {/* Password */}
            <div className={styles.field}>
              <label className={styles.label} htmlFor="password">Password</label>
              <div className={styles.inputWrap}>
                <span className={styles.inputIcon}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                </span>
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  className={styles.input}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError('') }}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className={styles.eyeBtn}
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword
                    ? <EyeOff size={15} strokeWidth={1.75} />
                    : <Eye size={15} strokeWidth={1.75} />
                  }
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div className={styles.error}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              {error}
            </div>
          )}

          <button
            type="submit"
            className={styles.submitBtn}
            disabled={loading || !username || !password}
          >
            {loading
              ? <span className={styles.spinner} />
              : <> Sign In <span className={styles.arrow}>→</span> </>
            }
          </button>
        </form>

        {/* Footer */}
        <div className={styles.footer}>
          <span className={styles.footerText}>© {new Date().getFullYear()} SPC System</span>
          <span className={styles.badge}>v1.0.0</span>
        </div>
      </div>
    </div>
  )
}