'use client'

import { useSyncExternalStore } from 'react'
import { useTheme } from '../context/ThemeContext'
import { Sun, Moon } from 'lucide-react'
import styles from './styles/ThemeToggle.module.css'

// useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
// - subscribe: ไม่มี external store → ส่ง noop function
// - getSnapshot: client → คืน true
// - getServerSnapshot: server → คืน false
// ผลลัพธ์: false บน SSR, true หลัง hydrate — ไม่มี setState เลย
function useIsMounted() {
  return useSyncExternalStore(
    () => () => { },   // subscribe noop
    () => true,       // client snapshot
    () => false,      // server snapshot
  )
}

export default function ThemeToggle() {
  const { theme, toggle } = useTheme()
  const isMounted = useIsMounted()

  return (
    <button
      className={styles.toggle}
      onClick={toggle}
      aria-label="Toggle theme"
      type="button"
    >
      <span className={styles.track}>
        <span className={styles.thumb}>
          {isMounted && (theme === 'light'
            ? <Moon size={12} strokeWidth={2} />
            : <Sun size={12} strokeWidth={2} />
          )}
        </span>
      </span>
    </button>
  )
}