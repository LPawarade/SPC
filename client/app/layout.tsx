import type { Metadata } from 'next'
import { ThemeProvider } from './context/ThemeContext'
import './globals.css'

export const metadata: Metadata = {
  title: 'SPC System',
  description: 'Statistical Process Control Platform',
}

// ✅ Script นี้ inject เข้า <head> และรัน synchronously ก่อน browser paint
//    ทำให้ไม่มี flash of wrong theme (FOWT) เมื่อ user ใช้ dark mode
//    ต้องเป็น inline string — ห้ามใช้ module import เพราะต้องรันก่อน React hydrate
const themeScript = `
  (function() {
    try {
      var saved = localStorage.getItem('spc_theme');
      var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      var theme = (saved === 'light' || saved === 'dark') ? saved : (prefersDark ? 'dark' : 'light');
      document.documentElement.setAttribute('data-theme', theme);
    } catch(e) {}
  })();
`

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* ✅ dangerouslySetInnerHTML บน script ใน head — จงใจและ safe ในกรณีนี้ */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <ThemeProvider>
          {children}
        </ThemeProvider>
      </body>
    </html>
  )
}