// server/src/routes/auth.js
const express = require('express')
const router = express.Router()
const jwt = require('jsonwebtoken')
const { z } = require('zod')
const { masterPool, sql } = require('../db')
const { jwt: jwtConfig } = require('../../../config')

// ─── JWT CONFIG ───────────────────────────────────────────────────────────────
const JWT_CONFIG = {
  secret: jwtConfig.secret,
  expiresIn: jwtConfig.expiresIn || '8h',
  issuer: 'spc-system',
  audience: 'spc-client',
}

// ─── HELPERS ──────────────────────────────────────────────────────────────────

// WHY: แปลง JWT expiresIn string → milliseconds เพื่อใช้กับ cookie maxAge
// ของเดิม cookie maxAge hardcode เป็น 8 * 60 * 60 * 1000 (8h) เสมอ
// แต่ JWT expiresIn ดึงจาก config — ถ้าแก้ config เป็น '12h' หรือ '2d'
// cookie จะหมดอายุก่อน JWT ทำให้ user ถูก logout ทั้งที่ token ยังใช้งานได้
// การ sync ทั้งสองจาก config เดียวกันป้องกัน mismatch นี้
//
// รองรับ format: '30m', '8h', '2d' (ตาม jsonwebtoken convention)
// ถ้า parse ไม่ได้ fallback เป็น 8h เพื่อไม่ให้ระบบพัง
function parseExpirationToMs(expiresIn) {
  if (typeof expiresIn === 'number') return expiresIn * 1000

  const match = String(expiresIn).match(/^(\d+)([smhd])$/)
  if (!match) {
    console.warn(`[AUTH] Cannot parse expiresIn: "${expiresIn}", falling back to 8h`)
    return 8 * 60 * 60 * 1000
  }

  const value = parseInt(match[1], 10)
  const unit = match[2]

  // WHY: map แต่ละ unit ออกมาชัดเจนแทนการใช้ object lookup
  // เพื่อให้อ่านเข้าใจได้ทันทีว่าแต่ละ case คิดยังไง
  switch (unit) {
    case 's': return value * 1000
    case 'm': return value * 60 * 1000
    case 'h': return value * 60 * 60 * 1000
    case 'd': return value * 24 * 60 * 60 * 1000
    default:
      console.warn(`[AUTH] Unknown time unit: "${unit}", falling back to 8h`)
      return 8 * 60 * 60 * 1000
  }
}

const COOKIE_MAX_AGE_MS = parseExpirationToMs(JWT_CONFIG.expiresIn)

// ─── VALIDATION SCHEMA ────────────────────────────────────────────────────────
const loginSchema = z.object({
  username: z.string().min(3).max(50).regex(/^[a-zA-Z0-9_]+$/),
  password: z.string().min(1).max(128),
})

// ─── ROLE MAPPING ─────────────────────────────────────────────────────────────
function mapRightsToRole(rights, section, subsection) {
  const r = (rights || '').toLowerCase()
  const s = (section || '').toLowerCase()
  const sub = (subsection || '').toLowerCase()

  if (r === 'admin') {
    return 'admin'
  } else if (r === 'supervisor') {
    if (s === 'qc' && sub === 'c100' || sub === 'qc') {
      return 'supervisor'
    } else {
      return 'viewer'
    }
  } else {
    return 'viewer'
  }
}

// ─── CREDENTIAL VALIDATION ────────────────────────────────────────────────────
async function validateCredentials(username, password) {
  const result = await masterPool.request()
    .input('Username', sql.NVarChar, username)
    .input('Password', sql.NVarChar, password)
    .execute('dbo.sp_User_Login_Check')


  const row = result.recordset?.[0]
  console.log('[AUTH DEBUG] row:', row)   // ← เพิ่มชั่วคราว
  if (!row || row.LoginStatus !== 1) return null

  return {
    id: row.ID,
    username: row.Username,
    fullname: row.Fullname,
    rights: row.Rights,
    section: row.Section,
    role: mapRightsToRole(row.Rights, row.Section, row.Subsection),
    subsection: row.Subsection,
  }
}

// ─── TOKEN GENERATION ─────────────────────────────────────────────────────────
function generateToken(user) {
  return jwt.sign(
    {
      userId: user.id,
      username: user.username,
      role: user.role,
      section: user.section,
      subsection: user.subsection
    },
    JWT_CONFIG.secret,
    { expiresIn: JWT_CONFIG.expiresIn, issuer: JWT_CONFIG.issuer, audience: JWT_CONFIG.audience }
  )
}

// ─── ROUTES ───────────────────────────────────────────────────────────────────

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const validation = loginSchema.safeParse(req.body)
  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: validation.error.errors.map(e => e.message).join(', '),
    })
  }

  const { username, password } = validation.data

  try {
    const user = await validateCredentials(username, password)
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid username or password.' })
    }

    const token = generateToken(user)

    // WHY: ใช้ COOKIE_MAX_AGE_MS ที่คำนวณจาก JWT_CONFIG.expiresIn แทน hardcode
    // ทำให้ cookie และ JWT หมดอายุพร้อมกันเสมอเมื่อแก้ config
    res.cookie('spc_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: COOKIE_MAX_AGE_MS,
      path: '/',
    })

    return res.json({
      success: true,
      message: 'Login successful.',
      user: {
        id: user.id,
        username: user.username,
        fullname: user.fullname,
        role: user.role,
        rights: user.rights,
        section: user.section,
        subsection: user.subsection,
      },
      // WHY: ไม่ส่ง token กลับใน response body บน production
      // เพื่อบังคับให้ client ใช้ httpOnly cookie เท่านั้น
      // ป้องกันไม่ให้เผลอเอา token ไปเก็บใน localStorage ซึ่งเสี่ยงต่อ XSS
      // บน development ยังส่งไว้เพื่อความสะดวกในการ debug ด้วย tools เช่น Postman
      token: process.env.NODE_ENV !== 'production' ? token : undefined,
    })
  } catch (err) {
    console.error('[AUTH LOGIN ERROR]', err.message)
    return res.status(500).json({ success: false, message: 'Internal server error.' })
  }
})

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  res.clearCookie('spc_token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
  })
  return res.json({ success: true, message: 'Logged out successfully.' })
})

// GET /api/auth/me
router.get('/me', async (req, res) => {
  try {
    // WHY: ใช้ optional chaining (?.) และ nullish coalescing (??) ทุกจุด
    // ถ้า request ไม่มี cookie หรือ authorization header เลย
    // การเรียก .replace() บน undefined จะ throw TypeError ทำให้ server error (500)
    // แทนที่จะ return 401 ที่ถูกต้อง
    // ?? '' ทำให้ fallback เป็น empty string แล้ว jwt.verify() จะ throw JsonWebTokenError
    // ซึ่ง catch ด้านล่างจัดการได้อยู่แล้ว
    const token = req.cookies?.spc_token
      ?? (req.headers?.authorization ?? '').replace('Bearer ', '')

    if (!token) return res.status(401).json({ success: false, message: 'Authentication required.' })

    const decoded = jwt.verify(token, JWT_CONFIG.secret, {
      issuer: JWT_CONFIG.issuer,
      audience: JWT_CONFIG.audience,
    })

    return res.json({
      success: true,
      user: {
        id: decoded.userId,
        username: decoded.username,
        role: decoded.role,
        section: decoded.section,
        subsection: decoded.subsection
      },
    })
  } catch (err) {
    if (err.name === 'TokenExpiredError')
      return res.status(401).json({ success: false, message: 'Token expired.' })
    return res.status(401).json({ success: false, message: 'Invalid token.' })
  }
})

module.exports = router