// บรรทัดที่ 1-6 — แก้ import
const express = require('express')
const router = express.Router()
const jwt = require('jsonwebtoken')
const { z } = require('zod')
const { masterPool, sql } = require('../db')           // เพิ่ม
const { jwt: jwtConfig } = require('../../../config')  // เอา db ออก

const loginSchema = z.object({
  username: z.string().min(3).max(50).regex(/^[a-zA-Z0-9_]+$/),
  password: z.string().min(1).max(128),
})

const JWT_CONFIG = {
  secret:   jwtConfig.secret,
  expiresIn: jwtConfig.expiresIn || '8h',
  issuer:   'spc-system',
  audience: 'spc-client',
}

function mapRightsToRole(rights) {
  const r = (rights || '').toLowerCase()
  if (r === 'admin')      return 'admin'
  if (r === 'supervisor') return 'supervisor'
  return 'viewer'   // ใช้แค่ภายใน สำหรับเช็ค permission
}

async function validateCredentials(username, password) {
  const result = await masterPool.request()
    .input('Username', sql.NVarChar, username)
    .input('Password', sql.NVarChar, password)
    .execute('dbo.sp_User_Login_Check')

  const row = result.recordset?.[0]
  if (!row || row.LoginStatus !== 1) return null

  return {
    id:         row.ID,
    username:   row.Username,
    fullname:   row.Fullname,
    rights:     row.Rights,              // "Member" / "Supervisor" / "Admin" — แสดงตาม SQL
    role:       mapRightsToRole(row.Rights), // "viewer" / "supervisor" / "admin" — เช็ค permission
    section:    row.Section,
    subsection: row.Subsection,
  }
}

function generateToken(user) {
  return jwt.sign(
    { userId: user.id, username: user.username, role: user.role },
    JWT_CONFIG.secret,
    { expiresIn: JWT_CONFIG.expiresIn, issuer: JWT_CONFIG.issuer, audience: JWT_CONFIG.audience }
  )
}

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const validation = loginSchema.safeParse(req.body)
  if (!validation.success) {
    return res.status(400).json({ success: false, message: validation.error.errors.map(e => e.message).join(', ') })
  }

  const { username, password } = validation.data

  try {
    const user = await validateCredentials(username, password)
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid username or password.' })
    }

    const token = generateToken(user)

    res.cookie('spc_token', token, {
      httpOnly: true,
      secure:   process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge:   8 * 60 * 60 * 1000,
      path:     '/',
    })

    return res.json({
      success: true,
      message: 'Login successful.',
      user: {
        id:         user.id,
        username:   user.username,
        fullname:   user.fullname,
        role:       user.role,
        rights:     user.rights,
        section:    user.section,
        subsection: user.subsection,
      },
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
    secure:   process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path:     '/',
  })
  return res.json({ success: true, message: 'Logged out successfully.' })
})

// GET /api/auth/me
router.get('/me', async (req, res) => {
  try {
    const token = req.cookies?.spc_token || req.headers.authorization?.replace('Bearer ', '')
    if (!token) return res.status(401).json({ success: false, message: 'Authentication required.' })

    const decoded = jwt.verify(token, JWT_CONFIG.secret, {
      issuer:   JWT_CONFIG.issuer,
      audience: JWT_CONFIG.audience,
    })

    return res.json({
      success: true,
      user: { id: decoded.userId, username: decoded.username, role: decoded.role },
    })
  } catch (err) {
    if (err.name === 'TokenExpiredError')
      return res.status(401).json({ success: false, message: 'Token expired.' })
    return res.status(401).json({ success: false, message: 'Invalid token.' })
  }
})

module.exports = router