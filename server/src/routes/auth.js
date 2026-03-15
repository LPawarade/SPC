// routes/auth.js — Auth Route (MSSQL integration pending)
const express = require('express')
const router = express.Router()

// ── Mock user store (replace with MSSQL query later) ──
// ⚠️  password ควร hash ด้วย bcrypt ก่อน store ใน DB จริง
const MOCK_USERS = [
  { id: 1, username: 'admin', password: 'admin1234', role: 'admin', displayName: 'Administrator' },
  { id: 2, username: 'prod01', password: 'prod1234', role: 'prod', displayName: 'Production User 1' },
]

/**
 * POST /api/auth/login
 * Body: { username, password }
 *
 * ✅ ไม่รับ role จาก client — server เป็นคนกำหนด role จาก DB เท่านั้น
 * ✅ ส่ง token กลับไปให้ client ใช้ใน Authorization header
 */
router.post('/login', (req, res) => {
  const { username, password } = req.body

  if (!username || !password) {
    return res.status(400).json({
      success: false,
      message: 'Username and password are required.',
    })
  }

  // TODO: แทนที่ด้วย MSSQL query + bcrypt.compare() เมื่อ connect DB จริง
  // const user = await db.query('SELECT * FROM users WHERE username = @username')
  // const valid = await bcrypt.compare(password, user.passwordHash)
  const user = MOCK_USERS.find(
    (u) => u.username === username && u.password === password
  )

  if (!user) {
    // ✅ ใช้ message เดียวกันทั้ง username/password ผิด — ไม่บอก attacker ว่าอะไรผิด
    return res.status(401).json({
      success: false,
      message: 'Invalid username or password.',
    })
  }

  // TODO: แทนที่ mock token ด้วย JWT จริงเมื่อ connect DB
  // const token = jwt.sign(
  //   { userId: user.id, role: user.role },
  //   process.env.JWT_SECRET,
  //   { expiresIn: '8h' }
  // )
  const mockToken = Buffer.from(
    JSON.stringify({ userId: user.id, role: user.role, ts: Date.now() })
  ).toString('base64')

  // TODO: เมื่อใช้ JWT จริง ให้ set httpOnly cookie แทน (ปลอดภัยกว่า)
  // res.cookie('spc_token', token, {
  //   httpOnly: true,
  //   secure: process.env.NODE_ENV === 'production',
  //   sameSite: 'strict',
  //   maxAge: 8 * 60 * 60 * 1000, // 8 hours
  // })

  return res.json({
    success: true,
    token: mockToken,         // ✅ client เก็บ token นี้สำหรับ request ถัดไป
    user: {
      id: user.id,
      username: user.username,
      role: user.role,         // ✅ role มาจาก server เท่านั้น ไม่ได้มาจาก client
      displayName: user.displayName,
    },
  })
})

/**
 * POST /api/auth/logout
 * Header: Authorization: Bearer <token>
 *
 * ✅ รองรับ JWT blacklist ในอนาคต
 */
router.post('/logout', (req, res) => {
  // TODO: เมื่อใช้ JWT จริง ให้ invalidate token ใน blacklist หรือ clear cookie
  // const token = req.headers.authorization?.split(' ')[1]
  // await tokenBlacklist.add(token)
  // res.clearCookie('spc_token')

  return res.json({ success: true, message: 'Logged out.' })
})

module.exports = router