// server/src/index.js
const express    = require('express')
const cors       = require('cors')
require('dotenv').config()

const { connectAll } = require('./db')
const authRoutes     = require('./routes/auth')
const inlineRoutes   = require('./routes/inline')

const app  = express()
const PORT = process.env.PORT || 3001

const ALLOWED_ORIGINS =
  process.env.NODE_ENV === 'production'
    ? [process.env.CLIENT_URL].filter(Boolean)
    : ['http://localhost:3002', 'http://localhost:3000']

app.use(cors({
  origin: (origin, callback) => {
    if (!origin && process.env.NODE_ENV !== 'production') return callback(null, true)
    if (ALLOWED_ORIGINS.includes(origin)) return callback(null, true)
    callback(new Error(`CORS: origin "${origin}" not allowed`))
  },
  credentials:    true,
  methods:        ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}))

app.use(express.json({ limit: '1mb' }))

// ── Routes ────────────────────────────────────────────────────────────────
app.use('/api/auth',   authRoutes)
app.use('/api/inline', inlineRoutes)

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// ── Global error handler ──────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error(err)
  const status  = err.status ?? 500
  const message = process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message
  res.status(status).json({ success: false, message })
})

// ── Start ─────────────────────────────────────────────────────────────────
// Connect DB ก่อน แล้วค่อย listen
connectAll()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`✅ Server running on http://localhost:${PORT}`)
    })
  })
  .catch((err) => {
    console.error('❌ Failed to connect to database:', err.message)
    console.warn('⚠️  Starting server without DB (mock mode)...')
    // ลบ process.exit(1) ออก แล้วให้ server start ต่อ
    app.listen(PORT, () => {
      console.log(`✅ Server running on http://localhost:${PORT} (no DB)`)
    })
  })