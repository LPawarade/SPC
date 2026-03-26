import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { jwtVerify } from 'jose'

const PROTECTED_PATHS = ['/menu', '/inline', '/offline']
const PUBLIC_PATHS = ['/login']

if (!process.env.JWT_SECRET) {
  throw new Error(' FATAL ERROR: JWT_SECRET is missing in .env file!');
}

const SECRET_KEY = new TextEncoder().encode(process.env.JWT_SECRET);

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  const isProtected = PROTECTED_PATHS.some((p) => pathname.startsWith(p))
  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p))
  const isRoot = pathname === '/'

  //  อ่าน Token จาก cookie
  const token = request.cookies.get('spc_token')?.value

  //  กรณีที่ 1: จะเข้าหน้า Protected หรือ root แต่ไม่มี Token
  if ((isProtected || isRoot) && !token) {
    const loginUrl = new URL('/login', request.url)
    if (isProtected) loginUrl.searchParams.set('redirect', pathname)
    return NextResponse.redirect(loginUrl)
  }

  //  กรณีที่ 2: มี Token ส่งมา (ต้องเอาไฟฉายส่องตรวจบัตร!)
  if (token) {
    try {
      //  Verify Token ว่าของแท้และยังไม่หมดอายุใช่ไหม?
      const { payload } = await jwtVerify(token, SECRET_KEY)
      if (isPublic || isRoot) {
        return NextResponse.redirect(new URL('/menu', request.url))
      }
      const response = NextResponse.next()
      response.headers.set('x-user-role', String(payload.role ?? ''))
      response.headers.set('x-user-id', String(payload.userId ?? ''))
      response.headers.set('x-username', String(payload.username ?? ''))
      response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate')
      response.headers.set('Pragma', 'no-cache')
      response.headers.set('Expires', '0')
      return response


    } catch (error) {
      //  บัตรปลอม, ถูกดัดแปลง หรือ หมดอายุ!
      console.error('[Middleware] Invalid or expired token')

      // ลบคุกกี้ทิ้ง แล้วเตะกลับไป Login
      if (isProtected || isRoot) {
        const loginUrl = new URL('/login', request.url)
        const response = NextResponse.redirect(loginUrl)
        response.cookies.delete('spc_token') // ทำลายคุกกี้ทิ้ง
        return response
      }
    }
  }

  // ผ่านด่านฉลุย ให้เดินทางต่อได้
  return NextResponse.next()
}

export const config = {
  matcher: ['/', '/menu/:path*', '/inline/:path*', '/offline/:path*', '/login'],
}