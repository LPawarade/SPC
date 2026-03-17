// routes/auth.js — Auth Route (ENV-based Login)
const express = require('express')
const router = express.Router()
const jwt = require('jsonwebtoken')
const rateLimit = require('express-rate-limit')
const { z } = require('zod')

// ============================================================
// RATE LIMITING — ป้องกัน Brute Force Attack
// ============================================================
const loginLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 5,
  message: { 
    success: false, 
    message: 'Too many login attempts. Please try again after 5 minutes.' 
  },
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,  
})

// ============================================================
// INPUT VALIDATION SCHEMA (Zod)
// ============================================================
const loginSchema = z.object({
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(50, 'Username must not exceed 50 characters')
    .regex(/^[a-zA-Z0-9_]+$/, 'Username can only contain letters, numbers, and underscores'),
  password: z
    .string()
    .min(4, 'Password must be at least 4 characters')
    .max(128, 'Password must not exceed 128 characters'),
})

// ============================================================
// JWT CONFIGURATION
// ============================================================
const JWT_CONFIG = {
  secret: process.env.JWT_SECRET,
  expiresIn: '8h',
  issuer: 'spc-system',
  audience: 'spc-client',
}

// ============================================================
// ✅ ENV-BASED USER CREDENTIALS
// ============================================================
// ทำไมต้องเก็บ credentials ใน .env?
// เหตุผล:
// 1. ง่ายต่อการจัดการ — แก้ที่เดียว ไม่ต้องแก้ DB
// 2. เหมาะสำหรับระบบเล็ก หรือ development
// 3. แยกค่าตาม environment ได้ (dev, prod)
// ⚠️ หมายเหตุ: สำหรับ production จริง ควรใช้ Database + bcrypt
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin'
const ADMIN_ROLE = process.env.ADMIN_ROLE || 'admin'
const ADMIN_DISPLAY_NAME = process.env.ADMIN_DISPLAY_NAME || 'Administrator'

const PROD_USERNAME = process.env.PROD_USERNAME || 'prod'
const PROD_PASSWORD = process.env.PROD_PASSWORD || 'prod'
const PROD_ROLE = process.env.PROD_ROLE || 'prod'
const PROD_DISPLAY_NAME = process.env.PROD_DISPLAY_NAME || 'Production User 1'

// ============================================================
// HELPER FUNCTIONS
// ============================================================
function generateToken(user) {
  return jwt.sign(
    { 
      userId: user.id, 
      username: user.username,
      role: user.role 
    },
    JWT_CONFIG.secret,
    { 
      expiresIn: JWT_CONFIG.expiresIn,
      issuer: JWT_CONFIG.issuer,
      audience: JWT_CONFIG.audience,
    }
  )
}

// ✅ ตรวจสอบ credentials จาก ENV
function validateCredentials(username, password) {
  // เช็ค Admin
  if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
    return {
      id: 1,
      username: ADMIN_USERNAME,
      role: ADMIN_ROLE,
      displayName: ADMIN_DISPLAY_NAME,
    }
  }
  
  // เช็ค Production User
  if (username === PROD_USERNAME && password === PROD_PASSWORD) {
    return {
      id: 2,
      username: PROD_USERNAME,
      role: PROD_ROLE,
      displayName: PROD_DISPLAY_NAME,
    }
  }
  
  return null
}

// ============================================================
// ROUTES
// ============================================================

/**
 * POST /api/auth/login
 */
router.post('/login', loginLimiter, async (req, res) => {
  // ── Step 1: Validate Input ──
  const validation = loginSchema.safeParse(req.body)
  if (!validation.success) {
    const message = validation.error.errors.map(e => e.message).join(', ')
    return res.status(400).json({ success: false, message })
  }

  const { username, password } = validation.data

  try {
    // ── Step 2: Validate Credentials from ENV ──
    const user = validateCredentials(username, password)

    // ── Step 3: Check if user exists ──
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid username or password.',
      })
    }

    // ── Step 4: Generate JWT Token ──
    const token = generateToken(user)

    // ── Step 5: Set httpOnly Cookie ──
    res.cookie('spc_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 8 * 60 * 60 * 1000,
      path: '/api',
    })

    // ── Step 6: Return Response ──
    return res.json({
      success: true,
      message: 'Login successful.',
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        displayName: user.displayName,
      },
      token: process.env.NODE_ENV !== 'production' ? token : undefined,
    })

  } catch (err) {
    console.error('[AUTH LOGIN ERROR]', err.message)
    return res.status(500).json({
      success: false,
      message: 'An internal server error occurred. Please try again later.',
    })
  }
})

/**
 * POST /api/auth/logout
 */
router.post('/logout', (req, res) => {
  res.clearCookie('spc_token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api',
  })

  return res.json({ 
    success: true, 
    message: 'Logged out successfully.' 
  })
})

/**
 * GET /api/auth/me
 */
router.get('/me', async (req, res) => {
  try {
    const tokenFromCookie = req.cookies?.spc_token
    const tokenFromHeader = req.headers.authorization?.replace('Bearer ', '')
    const token = tokenFromCookie || tokenFromHeader

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      })
    }

    const decoded = jwt.verify(token, JWT_CONFIG.secret, {
      issuer: JWT_CONFIG.issuer,
      audience: JWT_CONFIG.audience,
    })

    // ✅ ไม่ต้อง query DB — ใช้ข้อมูลจาก token เลย
    return res.json({
      success: true,
      user: {
        id: decoded.userId,
        username: decoded.username,
        role: decoded.role,
        displayName: decoded.username,
      },
    })

  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Token has expired. Please login again.',
      })
    }
    if (err.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        message: 'Invalid token.',
      })
    }
    console.error('[AUTH ME ERROR]', err.message)
    return res.status(500).json({
      success: false,
      message: 'An internal server error occurred.',
    })
  }
})

module.exports = router