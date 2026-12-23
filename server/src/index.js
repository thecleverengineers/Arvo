import 'dotenv/config'
import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import mongoose from 'mongoose'
import authRoutes from './routes/auth.js'
import userRoutes from './routes/user.js'
import adminRoutes from './routes/admin.js'
import payinOperationsRoutes from './routes/gogopay-ops.js'
import { ContentItem, PlatformSettings, Wallet } from './models.js'
import { PAYIN_IMPLEMENTATION_READY } from './gogopay.js'
import { reconcilePendingGoGoPayOrders, reconcileRecentCreditedGoGoPayOrders } from './gogopay-settlement.js'
import { reconcilePendingGoGoPayPayouts } from './gogopay-payout.js'
import { originGuard } from './middleware.js'

const app = express()
const port = Number(process.env.PORT || 4000)
const clientOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173'

app.disable('x-powered-by')
app.set('trust proxy', process.env.NODE_ENV === 'production' ? 1 : false)
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }))
app.use(cors({ origin: clientOrigin, credentials: true, methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] }))
app.use(express.json({ limit: '700kb' }))
// GoGoPay signs form fields. Apply a narrow parser only to its callback,
// preserve each value as submitted, and reject oversized notification bodies.
app.use('/api/payment-gateways/gogopay/webhook',
  express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 30 }))
app.use('/api/payment-gateways/gogopay/payout-webhook',
  express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 30 }))
app.use(cookieParser())
app.use(originGuard)

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'arvo-api' }))
app.use('/api/auth', authRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api/internal/gogopay', payinOperationsRoutes)
app.use('/api', userRoutes)
app.use((_req, res) => res.status(404).json({ error: 'Route not found.' }))

app.use((error, _req, res, _next) => {
  if (error?.code === 'OTP_PROVIDER_NOT_CONFIGURED') {
    console.error('[arvo-api]', error.message)
    return res.status(503).json({ error: 'SMS verification is unavailable right now. Please contact VoltGrow support.' })
  }
  if (error?.code === 11000) return res.status(409).json({ error: 'That value is already in use.' })
  if (error?.name === 'ValidationError') return res.status(400).json({ error: 'Please check the submitted information.' })
  if (error?.name === 'CastError') return res.status(400).json({ error: 'Invalid record identifier.' })
  const status = Number(error?.status) || 500
  if (status >= 500) console.error('[arvo-api]', error?.message || 'Internal server error')
  // Display only deliberately classified, sanitized provider errors. Never
  // surface raw GoGoPay responses, signed parameters or credentials.
  if (error?.providerCode && /^[A-Z_]{5,48}$/.test(error.providerCode)) {
    return res.status(status).json({ error: error.message, providerCode: error.providerCode })
  }
  res.status(status).json({ error: status >= 500 ? 'Something went wrong. Please try again.' : error.message })
})

async function start() {
  if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) throw new Error('Set a JWT_SECRET with at least 32 characters before production startup.')
  if (!process.env.MONGODB_URI) throw new Error('Set MONGODB_URI before starting the API.')
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 })
  await Wallet.updateMany({ currency: { $ne: 'INR' } }, { $set: { currency: 'INR' } })
  await PlatformSettings.updateOne({ key: 'main' }, { $setOnInsert: { languages: ['en'], themeIds: ['emerald', 'obsidian', 'ivory', 'sapphire', 'burgundy'], activeTheme: 'emerald', paymentMethods: [] } }, { upsert: true })
  // Retire old manual UPI methods without deleting historical payment records.
  await PlatformSettings.updateOne({ key: 'main' }, { $set: { paymentMethods: [] } })
  const welcomePopup = await ContentItem.exists({ type: 'announcement_popup', language: 'en' })
  if (!welcomePopup) await ContentItem.create({ type: 'announcement_popup', title: 'Welcome to VoltGrow', slug: 'arvo-welcome', body: 'Explore your VoltGrow account, discover available plans and check back here for the latest updates.', imageUrl: '', language: 'en', sortOrder: 0, isPublished: true, metadata: { eyebrow: 'VOLTGROW · LATEST NEWS', buttonLabel: 'Join Telegram Channel', url: '' } })
  // Rebrand the original system-generated welcome message without overwriting custom CMS content.
  await ContentItem.updateOne(
    { type: 'announcement_popup', slug: 'arvo-welcome', title: 'Welcome to Arvo' },
    { $set: { title: 'Welcome to VoltGrow', body: 'Explore your VoltGrow account, plans and latest updates.', 'metadata.eyebrow': 'VOLTGROW · LATEST NEWS' } },
  )
  app.listen(port, () => console.log(`VoltGrow API listening on port ${port}`))
  // A missed callback can be recovered by re-querying only locally created
  // pending orders. No background task can credit unless verification and
  // activation gates are both satisfied.
  let reconcileBusy = false
  const reconcileTimer = setInterval(async () => {
    if (reconcileBusy) return
    reconcileBusy = true
    try {
      // Settling an existing paid order must continue even if new checkout is disabled.
      if (PAYIN_IMPLEMENTATION_READY) {
        await reconcilePendingGoGoPayOrders()
        await reconcileRecentCreditedGoGoPayOrders()
      }
    } catch (error) {
      console.warn('[gogopay] pay-in reconciliation unavailable:', error.message)
    }
    try {
      // Payout verification must continue even during pay-in outages.
      await reconcilePendingGoGoPayPayouts()
    } catch (error) {
      console.warn('[gogopay] payout reconciliation unavailable:', error.message)
    } finally { reconcileBusy = false }
  }, 60_000)
  reconcileTimer.unref()
}

start().catch((error) => {
  console.error(`[arvo-api] ${error.message}`)
  process.exit(1)
})
