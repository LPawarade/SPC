// server/src/server.js
const config = require('../../config')
const { backendPort } = config

const express = require('express')
const cors = require('cors')
const helmet = require('helmet')
const rateLimit = require('express-rate-limit')
const cookieParser = require('cookie-parser')
const { connectAll, closeAll, checkDatabaseHealth } = require('./db')
const authRoutes = require('./routes/auth')
const inlineRoutes = require('./routes/inline')
const offlineRoutes = require('./routes/offline')

const startupStart = Date.now()
const app = express()

// ─── Constants ────────────────────────────────────────────────────────────────

const SLOW_REQUEST_THRESHOLD_MS = 500

// ─── Middleware Order ─────────────────────────────────────────────────────────
//
// WHY: ลำดับ middleware สำคัญมาก — Express รัน middleware ตามลำดับที่ mount
//
//   1. CORS       → ต้องเป็นตัวแรก เพื่อให้ browser OPTIONS preflight ผ่านได้
//   2. Helmet     → set security headers ทันทีหลัง CORS
//   3. Body/Cookie parser → parse req.body และ req.cookies ก่อน route ใดๆ
//   4. Logging    → log หลัง parse เสร็จ เพื่อให้ requestId พร้อมใช้
//   5. Rate Limit → mount หลัง body/cookie parser เสมอ
//   6. Routes     → ทุกอย่างพร้อมแล้ว ค่อยส่งให้ route handler
//
// ─────────────────────────────────────────────────────────────────────────────

// ─── 1. CORS ──────────────────────────────────────────────────────────────────

// WHY: ต้องระบุ origin ชัดเจน ห้ามใช้ wildcard '*' เมื่อใช้ credentials: 'include'
//
// Browser มี security spec ที่ชัดเจน:
//   credentials: 'include' + Access-Control-Allow-Origin: * = block ทันที
//
// เหตุผลของ spec นี้คือ wildcard '*' หมายความว่า "ทุก origin ในโลก"
// การยอมให้ทุก origin ส่ง cookie (credentials) ไปได้จะเปิดช่องโหว่ CSRF
// เพราะ attacker จาก evil.com จะสามารถส่ง request พร้อม cookie ของ user ได้
//
// วิธีที่ถูกต้อง: ระบุ origin ที่อนุญาตชัดเจน และ set credentials: true
// เพื่อให้ Browser ส่ง Access-Control-Allow-Credentials: true header กลับไป
// ซึ่งเป็นสัญญาณว่า server ยืนยันว่า origin นี้ไว้ใจได้
//
// WHY: อ่าน allowedOrigins จาก config แทน hardcode
// ทำให้ปรับ origin ได้ตาม environment (dev/staging/prod) โดยไม่ต้องแก้โค้ด
const allowedOrigins = config.cors?.allowedOrigins ?? []

app.use(cors({
  origin(requestOrigin, callback) {
    return callback(null, true)  // อนุญาตทุก origin
  },
  // WHY: ใช้ function แทน string เพื่อ validate origin แต่ละ request
  // string เดียวรองรับได้แค่ origin เดียว — function รองรับได้หลาย origin
  // // และสามารถ log origin ที่ไม่รู้จักได้เพื่อ debug
  // origin(requestOrigin, callback) {
  //   if (!requestOrigin) return callback(null, true)

  //   // อนุญาต localhost ทุก port (dev)
  //   const isLocalhost = /^http:\/\/localhost:\d+$/.test(requestOrigin)

  //   // อนุญาต same-network IP (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
  //   const isPrivateIP = /^http:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01]))\d+\.\d+:\d+$/.test(requestOrigin)

  //   if (allowedOrigins.includes(requestOrigin) || isLocalhost || isPrivateIP) {
  //     return callback(null, true)
  //   }

  //   console.warn(`[CORS] Blocked origin: ${requestOrigin}`)
  //   callback(new Error(`Origin ${requestOrigin} not allowed by CORS`))
  // },
  // WHY: credentials: true จำเป็นสำหรับให้ Browser ส่ง httpOnly cookie มาด้วย
  // ถ้าไม่ set Browser จะไม่แนบ cookie ไปกับ cross-origin request
  // แม้ว่า client จะ set credentials: 'include' ก็ตาม
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}))

// ─── 2. Helmet ────────────────────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: false,  // ปิด CSP
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: false,
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
}))

// app.use(helmet({
//   contentSecurityPolicy: {
//     directives: {
//       defaultSrc: ["'self'"],
//       scriptSrc: ["'self'"],
//       styleSrc: ["'self'", "'unsafe-inline'"],
//       imgSrc: ["'self'", "data:", "https:"],
//       connectSrc: ["'self'", ...allowedOrigins],
//       fontSrc: ["'self'"],
//       objectSrc: ["'none'"],
//       mediaSrc: ["'self'"],
//       frameSrc: ["'none'"],
//     },
//   },
//   crossOriginEmbedderPolicy: false,
//   crossOriginOpenerPolicy: false,
//   hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
// }))

// ─── 3. Body + Cookie Parser ──────────────────────────────────────────────────

// WHY: Body parser และ Cookie parser ต้อง mount ก่อน rate limiter และ routes
// ถ้า mount หลัง rate limiter req.body จะเป็น undefined ตอนที่ login handler ทำงาน
// ถ้า mount หลัง routes req.cookies จะเป็น undefined ใน auth middleware
app.use(express.json({ limit: '1mb' }))
app.use(express.urlencoded({ extended: true, limit: '1mb' }))
app.use(cookieParser())

// ─── 4. Request Logging ───────────────────────────────────────────────────────

app.use((req, res, next) => {
  const start = Date.now()
  const requestId = `${start}-${Math.random().toString(36).substring(2, 11)}`
  req.requestId = requestId

  res.on('finish', () => {
    const duration = Date.now() - start

    // WHY: log เฉพาะ error (5xx) และ slow request เท่านั้น
    // ระบบ In-line SPC รับ request หลักร้อยถึงพันครั้ง/วินาที
    // console.log ทุก request = synchronous I/O blocking บน single-threaded Node.js
    if (res.statusCode >= 500) {
      console.error(`[ERROR] ${requestId} | ${req.method} ${req.path} | ${res.statusCode} | ${duration}ms`)
    } else if (duration > SLOW_REQUEST_THRESHOLD_MS) {
      console.warn(`[SLOW]  ${requestId} | ${req.method} ${req.path} | ${res.statusCode} | ${duration}ms`)
    }
  })

  next()
})

// ─── 5. Rate Limit ────────────────────────────────────────────────────────────

// WHY: จำกัด rate limit เฉพาะ /api/auth เท่านั้น ไม่ limit /api/inline
// ระบบ In-line SPC ที่ sensor ยิงข้อมูลเข้ามาต่อเนื่อง 100 req/15min หมดใน 2 นาที
// /api/inline อยู่ใน Intranet ที่ควบคุม client ได้อยู่แล้ว จึงไม่จำเป็น
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { success: false, message: 'Too many requests, please try again after 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
})
app.use('/api/auth', authLimiter)

// ─── 6. Routes ────────────────────────────────────────────────────────────────

app.use('/api/auth', authRoutes)
app.use('/api/inline', inlineRoutes)

app.use('/api/offline', offlineRoutes)

// ─── Health Check ─────────────────────────────────────────────────────────────

app.get('/api/health', async (req, res) => {
  try {
    const dbHealth = await checkDatabaseHealth()
    const status = dbHealth.overall === 'ok' ? 200 : 503
    return res.status(status).json({
      status: dbHealth.overall,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      database: dbHealth,
    })
  } catch (err) {
    if (!res.headersSent) {
      return res.status(503).json({ status: 'error', error: err.message })
    }
  }
})

// ─── 404 Handler ──────────────────────────────────────────────────────────────

app.use((req, res, next) => {
  // WHY: ปล่อย OPTIONS ผ่านไปให้ CORS middleware จัดการ
  // ถ้า 404 handler ดัก OPTIONS ทิ้งก่อน CORS จะตอบ preflight ไม่ได้
  if (req.method === 'OPTIONS') return next()

  if (!res.headersSent) {
    res.status(404).json({
      success: false,
      message: `Route ${req.method} ${req.path} not found.`,
      requestId: req.requestId,
    })
  }
})

// ─── Global Error Handler ────────────────────────────────────────────────────

app.use((err, req, res, next) => {
  const requestId = req.requestId || 'unknown'

  // WHY: handle CORS error แยกออกมาให้ชัดเจน
  // ถ้า CORS middleware ส่ง error มา (origin ไม่อนุญาต) ควร return 403
  // ไม่ใช่ 500 เพื่อให้ client รู้ว่าเป็นปัญหา permission ไม่ใช่ server crash
  if (err.message?.startsWith('Origin') && err.message?.includes('not allowed')) {
    return res.status(403).json({ success: false, message: err.message })
  }

  console.error(`[Global Error] ${requestId}:`, err.message)

  if (res.headersSent) return next(err)

  const status = err.status || err.statusCode || 500
  res.status(status).json({
    success: false,
    message: 'Internal server error',
    requestId,
    stack: process.env.NODE_ENV !== 'production' ? err.stack : undefined,
  })
})

// ─── Start Server ─────────────────────────────────────────────────────────────

let server
connectAll()
  .then(() => {
    server = app.listen(backendPort, '0.0.0.0', () => {
      const startupTime = Date.now() - startupStart
      console.log(`✅ Server running on http://0.0.0.0:${backendPort}`)
      console.log(`⏱️  Startup time: ${startupTime}ms`)
      console.log(`📦 Environment: ${process.env.NODE_ENV || 'development'}`)
      console.log(`🌐 Allowed origins: ${allowedOrigins.join(', ') || '(none)'}`)
    })
  })
  .catch((err) => {
    // WHY: Fail Fast — ถ้า DB ต่อไม่ติดตั้งแต่แรก ให้ crash ทันที
    // ระบบ SPC ที่รับ data แต่ save ลง DB ไม่ได้ = data หายเงียบ
    // Load Balancer จะยังคิดว่า service ปกติ → exit(1) ให้ PM2/Docker restart
    console.error('❌ Failed to connect to database:', err.message)
    console.error('🛑 Refusing to start — exiting for restart by process manager')
    //process.exit(1)
  })

// ─── Graceful Shutdown ────────────────────────────────────────────────────────

const gracefulShutdown = async (signal) => {
  console.log(`\n🛑 Received ${signal}. Starting graceful shutdown...`)
  if (server) {
    server.close(async () => {
      console.log('✅ Express HTTP server closed.')
      await closeAll()
      process.exit(0)
    })
    setTimeout(() => {
      console.error('❌ Forced shutdown after 30 seconds')
      process.exit(1)
    }, 30000)
  } else {
    process.exit(0)
  }
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'))
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))

// WHY: unhandledRejection — event loop ยังอยู่ใน known state
// graceful shutdown ยังปลอดภัยเพราะ memory และ connection ยังเชื่อถือได้
process.on('unhandledRejection', (reason, promise) => {
  console.error('💥 Unhandled Rejection at:', promise, 'reason:', reason)
  gracefulShutdown('unhandledRejection')
})

// WHY: uncaughtException — JS runtime state พังและเชื่อถือไม่ได้แล้ว
// การรัน graceful shutdown อาจทำให้ระบบค้างหรือ error ซ้ำซ้อน
// วิธีที่ถูกต้องคือ log แล้ว exit ทันที ให้ process manager จัดการต่อ
process.on('uncaughtException', (err) => {
  console.error('💥 Uncaught Exception:', err.message, err.stack)
  process.exit(1)
})