// server/src/lib/session.js
'use strict'

const jwt = require('jsonwebtoken')
const config = require('../../../config')

const JWT_SECRET = config.jwt.secret

// ─── TOKEN DECODING ───────────────────────────────────────────────────────────

// WHY: แยกออกมาเป็น shared library เพราะ inline.js และ offline.js copy โค้ดนี้
// ไว้ทุกไฟล์ 100% เหมือนกัน — ถ้าแก้ bug ต้องตามแก้ทุกไฟล์ซึ่งเสี่ยง miss
//
// WHY อ่าน cookie ก่อน header:
//   Browser ส่ง token ผ่าน httpOnly cookie ด้วย credentials: 'include'
//   ไม่ได้ส่ง Authorization header มาด้วย → ถ้าอ่านแค่ header token จะเป็น ''
//   ทุก request → jwt.verify('') throw → role = null เสมอ → requireAdmin block ทุก request
//
// WHY fallback ไป Authorization header:
//   Postman / server-to-server / script ที่ไม่มี cookie mechanism ยังใช้ได้
function decodeToken(req) {
  if (req.auth !== undefined) return req.auth

  try {
    const cookieToken = req.cookies?.spc_token ?? ''
    const headerToken = (req.headers?.authorization ?? '').replace('Bearer ', '')
    const token = cookieToken || headerToken

    if (!token) {
      console.log('[AUTH DEBUG] No token found in cookies or headers')
      return null
    }

    if (!JWT_SECRET) {
      console.error('[AUTH ERROR] JWT_SECRET is not configured!')
      return null
    }

    console.log('[AUTH DEBUG] Verifying token...')
    const decoded = jwt.verify(token, JWT_SECRET, {
      issuer: 'spc-system',
      audience: 'spc-client',
    })

    console.log('[AUTH DEBUG] Token verified successfully. Role:', decoded.role)
    return {
      role: (decoded.role ?? null),
      userId: decoded.userId ?? null,
    }
  } catch (err) {
    console.error('[AUTH DEBUG] JWT verification failed:', err.message)
    return null
  }
}
// WHY: getRole / getUserId ไว้ใช้ใน route ที่ต้องการค่าเดียว
// ถ้าต้องการทั้ง role + userId ในครั้งเดียวให้ใช้ decodeToken() แทน
function getRole(req) { return decodeToken(req)?.role ?? null }
function getUserId(req) { return decodeToken(req)?.userId ?? null }

// ─── MIDDLEWARE ───────────────────────────────────────────────────────────────

// WHY: attachAuth ทำ jwt.verify() ครั้งเดียวแล้ว attach ผลไว้ที่ req.auth
// ก่อนหน้านี้ requireAdmin เรียก getRole → decodeToken (verify ครั้งที่ 1)
// แล้ว logAudit ก็เรียก decodeToken อีก (verify ครั้งที่ 2) ใน request เดียวกัน
// ด้วย pattern นี้ทุก consumer ในลำดับถัดไปอ่านจาก req.auth แทน — verify แค่ครั้งเดียว
function attachAuth(req, _res, next) {
  req.auth = decodeToken(req)
  next()
}

// WHY: requireAdmin ต้องวางหลัง attachAuth เสมอ (หรือเรียก decodeToken ตรงๆ)
// เพราะถ้าไม่มี req.auth จะ decode ซ้ำ — แต่ยังถูกต้องอยู่ ไม่ break
function requireAdmin(req, res, next) {
  const auth = req.auth !== undefined ? req.auth : decodeToken(req)
  const role = (auth?.role ?? '').toLowerCase()

  console.log(`[AUTH DEBUG] requireAdmin | role: ${role} | userId: ${auth?.userId}`)

  if (role !== 'admin' && role !== 'supervisor') {
    console.warn(`[AUTH WARN] Permission denied for role: ${role}`)
    return res.status(403).json({ success: false, message: 'Permission denied.' })
  }

  if (req.auth === undefined) req.auth = auth
  next()
}

module.exports = { decodeToken, getRole, getUserId, attachAuth, requireAdmin }