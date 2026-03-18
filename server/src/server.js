//node src\server.js
// server/src/index.js
require('dotenv').config()

const express = require('express')
const cors = require('cors')
const helmet = require('helmet')
const rateLimit = require('express-rate-limit')
const cookieParser = require('cookie-parser')
const { connectAll, closeAll, checkDatabaseHealth } = require('./db')
const authRoutes = require('./routes/auth')
const inlineRoutes = require('./routes/inline')

const startupStart = Date.now()
const app = express()
const PORT = process.env.PORT || 3001

const ALLOWED_ORIGINS =
  process.env.NODE_ENV === 'production'
    ? [process.env.CLIENT_URL].filter(Boolean)
    : ['http://localhost:3002', 'http://localhost:3000']

// Helmet
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", '', 'https:'],
      connectSrc: ["'self'", "http://localhost:5002", "http://localhost:3001"], // ← เพิ่มตรงนี้
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      frameSrc: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: false,
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
}))
// Rate Limit
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { success: false, message: 'Too many requests, please try again after 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/api/health',
  validate: false,
})
app.use('/api', apiLimiter)

// Request Logging
app.use((req, res, next) => {
  const start = Date.now()
  const requestId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
  req.requestId = requestId
  res.on('finish', () => {
    const duration = Date.now() - start
    const logLevel = res.statusCode >= 500 ? 'error' : 'info'
    console.log(`[${logLevel.toUpperCase()}] ${requestId} | ${req.method} ${req.path} | ${res.statusCode} | ${duration}ms`)
  })
  next()
})

//  Response Time Header (Fixed - intercept res.end instead of res.on('finish'))
app.use((req, res, next) => {
  const start = Date.now()
  const originalEnd = res.end.bind(res)

  res.end = function (...args) {
    res.setHeader('X-Response-Time', `${Date.now() - start}ms`)
    return originalEnd(...args)
  }

  next()
})

// CORS
/*app.use(cors({
  origin: (origin, callback) => {
    if (!origin && process.env.NODE_ENV !== 'production') return callback(null, true)
    if (ALLOWED_ORIGINS.includes(origin)) return callback(null, true)
    callback(new Error(`CORS: origin "${origin}" not allowed`))
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}))*/

// CORS
 app.use(cors({
   origin: '*',
   methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
   allowedHeaders: ['Content-Type', 'Authorization'],
 }))

// Body Parser
app.use(express.json({ limit: '1mb' }))
app.use(express.urlencoded({ extended: true, limit: '1mb' }))
app.use(cookieParser())

// Routes
app.use('/api/auth', authRoutes)
app.use('/api/inline', inlineRoutes)

// Health Check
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

// 404 Handler (ข้าม OPTIONS)
app.use((req, res, next) => {
  if (req.method === 'OPTIONS') {
    return next()
  }

  if (!res.headersSent) {
    res.status(404).json({ success: false, message: `Route ${req.method} ${req.path} not found.`, requestId: req.requestId })
  }
})

// Global Error Handler
app.use((err, req, res, next) => {
  const requestId = req.requestId || 'unknown'
  console.error(`[Global Error] ${requestId}:`, err.message)

  if (res.headersSent) {
    return next(err)
  }

  const status = err.status || err.statusCode || 500
  const message = process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message
  res.status(status).json({ success: false, message, requestId, stack: process.env.NODE_ENV !== 'production' ? err.stack : undefined })
})

// Start Server
let server
connectAll()
  .then(() => {
    server = app.listen(PORT, () => {
      const startupTime = Date.now() - startupStart
      console.log(`✅ Server running on http://localhost:${PORT}`)
      console.log(`⏱️  Startup time: ${startupTime}ms`)
      console.log(`📦 Environment: ${process.env.NODE_ENV || 'development'}`)
    })
  })
  .catch((err) => {
    console.error('❌ Failed to connect to database:', err.message)
    server = app.listen(PORT, () => {
      console.log(`⚠️  Server running on http://localhost:${PORT} (no DB)`)
    })
  })

// Graceful Shutdown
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
process.on('uncaughtException', (err) => {
  console.error('💥 Uncaught Exception:', err.message)
  gracefulShutdown('uncaughtException')
})
process.on('unhandledRejection', (reason, promise) => {
  console.error('💥 Unhandled Rejection at:', promise, 'reason:', reason)
  gracefulShutdown('unhandledRejection')
})