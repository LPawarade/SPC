import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

// ✅ Route guard ระดับ middleware — ทำงานก่อน page render
//    อ่าน spc_token จาก cookie ซึ่ง login page set ไว้ผ่าน document.cookie
//    (Edge Runtime เข้าถึง sessionStorage ไม่ได้ — ต้องใช้ cookie เท่านั้น)

const PROTECTED_PATHS = ['/menu', '/inline', '/offline']
const PUBLIC_PATHS = ['/login']

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  const isProtected = PROTECTED_PATHS.some((p) => pathname.startsWith(p))
  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p))

  // ✅ อ่านจาก cookie — ตรงกับที่ login page set ผ่าน document.cookie
  const token = request.cookies.get('spc_token')?.value

  // ยังไม่ login แต่พยายามเข้า protected route → redirect ไป login
  if (isProtected && !token) {
    const loginUrl = new URL('/login', request.url)
    loginUrl.searchParams.set('redirect', pathname)
    return NextResponse.redirect(loginUrl)
  }

  // login แล้วแต่กลับมาที่ /login → redirect ไป menu
  if (isPublic && token) {
    return NextResponse.redirect(new URL('/menu', request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/menu/:path*', '/inline/:path*', '/offline/:path*', '/login'],
}