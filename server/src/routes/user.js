import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { z } from 'zod'
import { ContentItem, Deposit, EmailVerification, InvestmentPlan, LedgerEntry, OtpChallenge, PlanApplication, PlanPosition, PlanRelease, PlatformSettings, GatewayConfiguration, GatewayPaymentOrder, GatewayPayoutOrder, RewardClaim, SupportMessage, Transfer, User, Wallet, Withdrawal } from '../models.js'
import { asyncRoute, requireAuth } from '../middleware.js'
import { asRupees, audit, ledger, toPaise, walletFor, withTransaction } from '../transactions.js'
import { hashMpin, safeUser, verifyMpin } from '../security.js'
import { isDemoAuth, sendOtp, verifyOtp } from '../fast2sms.js'
import { queueReferralRewards, queueWelcomeReward, referralCommissionLevels } from '../rewards.js'
import { gogopayConfiguration, isReservedGatewayMethod } from '../gogopay.js'
import { createGoGoPayOrder, handleGoGoPayCallback, reconcileGoGoPayOrder } from '../gogopay-settlement.js'
import {
  payoutAvailable, createAutomaticPayout, handleGoGoPayPayoutCallback,
  reconcileGoGoPayPayout,
} from '../gogopay-payout.js'
import { decryptGatewaySecret } from '../gogopay.js'

const router = Router()
const mobileSchema = z.string().regex(/^\d{10}$/)
const idempotencySchema = z.string().trim().regex(/^[A-Za-z0-9._:-]{8,128}$/)
const amountError = { error: 'Enter an amount in INR with up to two decimal places.' }
const mpinLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 6, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many MPIN verification attempts. Try again later.' } })

function getRequestKey(req, res) {
  const parsed = idempotencySchema.safeParse(req.get('Idempotency-Key') || '')
  if (!parsed.success) {
    res.status(400).json({ error: 'A valid Idempotency-Key is required. Retry with the same key if the request times out.' })
    return null
  }
  return parsed.data
}

function planCycleDays(cycle) {
  return ({ daily: 1, weekly: 7, monthly: 30, quarterly: 90, yearly: 365, one_time: 36500 })[cycle] || 30
}

function publicPlan(plan) {
  const cycle = plan.cycle || 'monthly'
  const durationDays = Number(plan.durationDays || 30)
  const profitReturnPaise = Number(plan.profitReturnPaise || 0)
  const dailyProfitPaise = Number(plan.dailyProfitPaise ?? Math.floor(profitReturnPaise / Math.max(1, durationDays)))
  const termsReady = Boolean(plan.pricePaise > 0 && plan.cycle && durationDays > 0 && dailyProfitPaise > 0 && profitReturnPaise > 0)
  const periods = cycle === 'one_time' ? 1 : Math.max(1, Math.ceil(durationDays / planCycleDays(cycle)))
  return {
    id: plan._id.toString(),
    name: plan.name,
    slug: plan.slug,
    category: plan.category,
    summary: plan.summary,
    details: plan.details,
    pricePaise: plan.pricePaise || null,
    price: plan.pricePaise ? asRupees(plan.pricePaise) : null,
    cycle,
    durationDays,
    purchaseLimit: Math.max(1, Number(plan.purchaseLimit) || 2),
    termsReady,
    investmentRoiPct: plan.investmentRoiPct ?? 0,
    dailyProfitPaise,
    profitReturnPaise,
    profitPerCyclePaise: Math.floor(profitReturnPaise / periods),
    dailyProfit: asRupees(dailyProfitPaise),
    profitReturn: asRupees(profitReturnPaise),
    riskLabel: plan.riskLabel,
    termsUrl: plan.termsUrl,
    imageUrl: plan.imageUrl || '',
    comingSoon: Boolean(plan.comingSoon),
  }
}

router.get('/settings', asyncRoute(async (_req, res) => {
  const settings = await PlatformSettings.findOne({ key: 'main' }).lean()
  res.set('Cache-Control', 'no-store')
  res.json({
    paymentMethods: [], // GoGoPay is the sole deposit option; legacy UPI methods are retired.
    onlineGateway: gogopayConfiguration({ record: await GatewayConfiguration.findOne({ key: 'gogopay' }).select('+signingKeyEncrypted').lean() }),
    languages: settings?.languages?.length ? settings.languages : ['en'],
    themes: settings?.themeIds?.length ? settings.themeIds : ['emerald', 'obsidian', 'ivory', 'sapphire', 'burgundy'],
    activeTheme: ['emerald', 'obsidian', 'ivory', 'sapphire', 'burgundy'].includes(settings?.activeTheme) ? settings.activeTheme : 'emerald',
  })
}))

// Display only non-sensitive gateway availability; never expose provider credentials.
router.get('/payment-gateways/gogopay', requireAuth, asyncRoute(async (_req, res) => {
  res.set('Cache-Control', 'no-store')
  const record = await GatewayConfiguration.findOne({ key: 'gogopay' }).select('+signingKeyEncrypted').lean()
  res.json({ gateway: gogopayConfiguration({ record }) })
}))

// The client may only create a local payment when the provider protocol is
// independently verified and activated. Payment creation never credits funds.
const checkoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7',
  legacyHeaders: false, message: { error: 'Too many payment attempts. Try again later.' },
})
router.post('/payment-gateways/gogopay/checkout', requireAuth, checkoutLimiter, asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store')
  const requestKey = getRequestKey(req, res)
  if (!requestKey) return
  const amountPaise = toPaise(req.body?.amount)
  if (!amountPaise) return res.status(400).json(amountError)
  const result = await createGoGoPayOrder({ user: req.user, requestKey, amountPaise })
  return res.status(201).json(result)
}))

// Read-only order history; status checks here never credit a wallet.
router.get('/payment-gateways/gogopay/orders', requireAuth, asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store')
  const orders = await GatewayPaymentOrder.find({ userId: req.user._id })
    .sort({ createdAt: -1 }).limit(40).select('merchantOrderNumber amountPaise currency status creditedAt createdAt').lean()
  res.json({ orders })
}))

// A signed-in member may ask the backend to reconcile their OWN pending order.
// This is a bounded server-side signed provider query, not an arbitrary wallet
// credit. It helps recover deposits after a missed callback or sleeping host.
const reconcileLimiter = rateLimit({
  windowMs: 60 * 1000, limit: 6,
  standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Payment status is being checked. Try again shortly.' },
})
router.post('/payment-gateways/gogopay/refresh-pending', requireAuth, reconcileLimiter, asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store')
  const oldestAllowed = new Date(Date.now() - 30_000)
  const orders = await GatewayPaymentOrder.find({
    userId: req.user._id, status: { $in: ['prepared', 'awaiting_confirmation'] },
    $or: [{ queriedAt: { $lte: oldestAllowed } }, { queriedAt: null }],
  }).sort({ createdAt: 1 }).limit(2).lean()
  let checked = 0
  for (const order of orders) {
    try {
      await reconcileGoGoPayOrder(order)
      checked++
    } catch {
      // Network failures or unsigned provider responses are never interpreted
      // as success. Preserve the pending payment and try again later.
      await GatewayPaymentOrder.updateOne({
        _id: order._id, status: { $in: ['prepared', 'awaiting_confirmation'] },
      }, { $set: { queriedAt: new Date() } })
    }
  }
  res.json({ checked, message: 'Only independently verified provider payments can credit your wallet.' })
}))

// Only signed provider form notifications are accepted. A notification
// triggers a fresh signed query; no caller can directly request wallet credit.
router.post('/payment-gateways/gogopay/webhook', asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store')
  try {
    await handleGoGoPayCallback(req.body)
  } catch (error) {
    // Retry on temporary provider/network failure; do not acknowledge
    // unsigned or unknown notifications as settled payments.
    return res.status([400,401,404,409].includes(error.status) ? error.status : 503).type('text/plain').send('error')
  }
  return res.status(200).type('text/plain').send('success')
}))

router.get('/plans', asyncRoute(async (_req, res) => {
  const plans = await InvestmentPlan.find({ isActive: true }).sort({ createdAt: 1 }).lean()
  res.json({ plans: plans.map(publicPlan) })
}))

router.get('/plans/:slug', asyncRoute(async (req, res) => {
  const plan = await InvestmentPlan.findOne({ slug: req.params.slug, isActive: true, pricePaise: { $gt: 0 } }).lean()
  if (!plan) return res.status(404).json({ error: 'Plan not found.' })
  res.json({ plan: publicPlan(plan) })
}))

router.get('/content/:type', asyncRoute(async (req, res) => {
  const allowed = ['news', 'banner', 'announcement_popup', 'work_area', 'about', 'service', 'investor', 'partner', 'social', 'menu', 'logo', 'icon']
  if (!allowed.includes(req.params.type)) return res.status(404).json({ error: 'Content type not found.' })
  const language = String(req.query.language || 'en').trim().toLowerCase().slice(0, 12)
  const limit = req.params.type === 'banner' ? 10 : 500
  let items = await ContentItem.find({ type: req.params.type, isPublished: true, language }).sort({ sortOrder: 1, createdAt: -1 }).limit(limit).lean()
  if (!items.length && language !== 'en') items = await ContentItem.find({ type: req.params.type, isPublished: true, language: 'en' }).sort({ sortOrder: 1, createdAt: -1 }).limit(limit).lean()
  res.json({ items })
}))

router.get('/profile', requireAuth, asyncRoute(async (req, res) => res.json({ user: safeUser(req.user, { includeAvatar: true }) })))

router.patch('/profile/avatar', requireAuth, asyncRoute(async (req, res) => {
  const parsed = z.object({
    avatarUrl: z.string().max(180_000).refine((value) => value === '' || /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value), 'Upload a compressed JPEG profile photo.'),
  }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message })
  req.user.avatarUrl = parsed.data.avatarUrl
  await req.user.save()
  res.json({ user: safeUser(req.user, { includeAvatar: true }) })
}))

router.post('/profile/mpin/otp', requireAuth, mpinLimiter, asyncRoute(async (req, res) => {
  const intent = req.user.mpinHash ? 'mpin_reset' : 'mpin_setup'
  const mobile = req.user.mobile
  const now = new Date()
  const lastMinute = new Date(now.getTime() - 60_000)
  const hourAgo = new Date(now.getTime() - 60 * 60_000)
  const latest = await OtpChallenge.findOne({ mobile, intent: { $in: ['mpin_setup', 'mpin_reset'] }, createdAt: { $gte: hourAgo } }).sort({ createdAt: -1 })
  if (latest?.createdAt > lastMinute) return res.status(429).json({ error: 'Wait a minute before requesting another code.' })
  const recentCount = await OtpChallenge.countDocuments({ mobile, createdAt: { $gte: hourAgo } })
  if (recentCount >= 5) return res.status(429).json({ error: 'OTP request limit reached for this number. Try again later.' })
  const mode = isDemoAuth() ? 'demo' : 'fast2sms'
  await sendOtp(mobile)
  const expiresAt = new Date(now.getTime() + Number(process.env.FAST2SMS_OTP_EXPIRY_MINUTES || 10) * 60_000)
  await OtpChallenge.updateMany({ mobile, intent: { $in: ['mpin_setup', 'mpin_reset'] }, status: 'pending' }, { $set: { status: 'expired' } })
  await OtpChallenge.create({ mobile, intent, mode, sentAt: now, expiresAt })
  res.json({ ok: true, expiresInSeconds: Number(process.env.FAST2SMS_OTP_EXPIRY_MINUTES || 10) * 60, demoOtp: mode === 'demo' ? (process.env.DEMO_OTP || '246810') : undefined })
}))

router.post('/profile/mpin', requireAuth, mpinLimiter, asyncRoute(async (req, res) => {
  const parsed = z.object({ otp: z.string().trim().regex(/^\d{4,10}$/), mpin: z.string().regex(/^\d{6}$/) }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Enter the OTP and a six-digit MPIN.' })
  const intent = req.user.mpinHash ? 'mpin_reset' : 'mpin_setup'
  const challenge = await OtpChallenge.findOne({ mobile: req.user.mobile, intent, status: 'pending' }).sort({ createdAt: -1 })
  if (!challenge || challenge.expiresAt < new Date()) return res.status(400).json({ error: 'This OTP has expired. Request a new code.' })
  if (challenge.attempts >= 5) return res.status(429).json({ error: 'Too many incorrect attempts. Request a new code.' })
  challenge.attempts += 1
  await challenge.save()
  let verified = false
  try { verified = await verifyOtp(req.user.mobile, parsed.data.otp) }
  catch (error) { return res.status(error.status || 502).json({ error: error.message || 'OTP verification failed.' }) }
  if (!verified) return res.status(400).json({ error: 'The OTP is incorrect or expired.' })
  const claimed = await OtpChallenge.findOneAndUpdate({ _id: challenge._id, status: 'pending' }, { $set: { status: 'verified' } }, { new: true })
  if (!claimed) return res.status(409).json({ error: 'This OTP was already used. Request a new code.' })
  req.user.mpinHash = await hashMpin(parsed.data.mpin)
  await req.user.save()
  res.json({ ok: true, user: safeUser(req.user, { includeAvatar: true }), message: 'Withdrawal MPIN saved securely.' })
}))

router.patch('/profile', requireAuth, asyncRoute(async (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(2).max(100), email: z.string().trim().email().max(254).optional().or(z.literal('')) }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message })
  const emailChanged = parsed.data.email && parsed.data.email !== req.user.email
  if (emailChanged) await EmailVerification.deleteMany({ userId: req.user._id })
  req.user.name = parsed.data.name
  req.user.email = parsed.data.email || ''
  if (emailChanged) req.user.emailVerifiedAt = null
  await req.user.save()
  res.json({ user: safeUser(req.user, { includeAvatar: true }) })
}))

router.get('/wallet', requireAuth, asyncRoute(async (req, res) => {
  const wallet = await Wallet.findOne({ userId: req.user._id })
  if (!wallet) return res.status(404).json({ error: 'Wallet was not initialized.' })
  const [transactions, deposits, withdrawals, positions, planApplications] = await Promise.all([
    LedgerEntry.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(30).lean(),
    Deposit.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(20).lean(),
    Withdrawal.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(20).lean(),
    PlanPosition.find({ userId: req.user._id, status: 'active' }).populate('planId', 'name').lean(),
    PlanApplication.find({ userId: req.user._id }).populate('planId', 'name').sort({ createdAt: -1 }).limit(20).lean(),
  ])
  const planUsage = await PlanApplication.aggregate([
    { $match: { userId: req.user._id, status: { $in: ['pending', 'accepted'] } } },
    { $group: { _id: '$planId', count: { $sum: 1 } } },
  ])
  res.json({
    wallet: { currency: 'INR', availablePaise: wallet.availablePaise, investedPaise: wallet.investedPaise, reservedPaise: wallet.reservedPaise, available: asRupees(wallet.availablePaise), invested: asRupees(wallet.investedPaise), reserved: asRupees(wallet.reservedPaise) },
    transactions,
    deposits,
    withdrawals,
    planApplications: planApplications.map((application) => ({ ...application, planName: application.planId?.name || 'Investment plan' })),
    planUsage: Object.fromEntries(planUsage.map((item) => [item._id.toString(), item.count])),
    positions: positions.map((position) => ({ id: position._id, plan: position.planId?.name || 'Investment plan', amountPaise: position.amountPaise, amount: asRupees(position.amountPaise), startedAt: position.startedAt, cycle: position.cycle || position.planId?.cycle || 'monthly', durationDays: position.durationDays || position.planId?.durationDays || 30, profitReturnPaise: position.profitReturnPaise ?? position.planId?.profitReturnPaise ?? 0, investmentRoiPct: position.investmentRoiPct ?? position.planId?.investmentRoiPct ?? 0, releasedPaise: position.releasedPaise || 0, releasedCycles: position.releasedCycles || 0 })),
  })
}))

router.post('/deposits', requireAuth, asyncRoute(async (req, res) => {
  return res.status(410).json({ error: 'Manual deposits have been discontinued. GoGoPay is the only supported payment method and is not yet active.' })
  const requestKey = getRequestKey(req, res)
  if (!requestKey) return
  const prior = await Deposit.findOne({ userId: req.user._id, requestKey })
  if (prior) return res.json({ deposit: prior, replayed: true })
  const amountPaise = toPaise(req.body?.amount)
  if (!amountPaise) return res.status(400).json(amountError)
  const methodKey = String(req.body?.methodKey || '').trim().slice(0, 60)
  if (isReservedGatewayMethod(methodKey)) return res.status(409).json({ error: 'GoGoPay must be processed by verified online checkout; manual payment references are not accepted.' })
  const paymentReference = String(req.body?.paymentReference || '').trim().slice(0, 120)
  if (!methodKey || paymentReference.length < 6) return res.status(400).json({ error: 'Choose a deposit method and enter its payment reference.' })
  const settings = await PlatformSettings.findOne({ key: 'main' }).lean()
  const method = settings?.paymentMethods?.find((item) => item.key === methodKey && item.active)
  if (!method) return res.status(400).json({ error: 'That deposit method is currently unavailable.' })
  if (amountPaise > 1000000000) return res.status(400).json({ error: 'Deposit request exceeds the current request limit.' })
  const deposit = await Deposit.create({ userId: req.user._id, requestKey, amountPaise, methodKey, paymentReference })
  res.status(201).json({ deposit })
}))

// GoGoPay's supplied automatic payout protocol is bank/IMPS only. Legacy UPI
// requests remain historical; new withdrawals never invent a UPI payout API.
const withdrawalLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 4,
  standardHeaders:'draft-7',legacyHeaders:false,
  message:{error:'Too many withdrawal attempts. Try again later.'},
})
router.get('/payment-gateways/gogopay/payout', requireAuth, asyncRoute(async (_req, res) => {
  res.set('Cache-Control','no-store')
  const record=await GatewayConfiguration.findOne({key:'gogopay'}).select('+signingKeyEncrypted').lean()
  const configured=Boolean(record?.signingKeyEncrypted || process.env.GOGOPAY_SIGNING_KEY)
  const enabled=payoutAvailable(record,{signingSecret:configured ? 'configured': ''})
  res.json({payout:{enabled,method:'IMPS',minAmount:record?.payoutMinAmount || 100,
    maxAmount:record?.payoutMaxAmount || 10000,
    message:enabled?'Automatic IMPS withdrawals are available.':
      'Automatic IMPS withdrawals are currently disabled by the administrator.'}})
}))

router.post('/withdrawals', requireAuth, withdrawalLimiter, asyncRoute(async (req, res) => {
  res.set('Cache-Control','no-store')
  const requestKey=getRequestKey(req,res)
  if(!requestKey)return
  if(!req.user.mpinHash)return res.status(409).json({error:'Create your withdrawal MPIN in Profile first.'})
  const mpin=String(req.body?.mpin || '')
  if(!/^\d{6}$/.test(mpin))return res.status(400).json({error:'Enter your six-digit withdrawal MPIN.'})
  if(!await verifyMpin(req.user.mpinHash,mpin))return res.status(401).json({error:'Incorrect withdrawal MPIN.'})
  const amountPaise=toPaise(req.body?.amount)
  if(!amountPaise)return res.status(400).json(amountError)
  if(req.body?.payoutMethod!=='Bank transfer') {
    return res.status(400).json({error:'GoGoPay automatic withdrawals support bank transfer (IMPS) only, not UPI.'})
  }
  const beneficiary={
    accountNumber:req.body?.bankAccountNumber,
    ifsc:req.body?.ifsc,
    customerName:req.body?.customerName || req.user.name,
    customerEmail:req.body?.customerEmail || req.user.email,
  }
  const result=await createAutomaticPayout({
    user:req.user,requestKey,amountPaise,beneficiary,
  })
  return res.status(result.replayed?200:201).json({
    withdrawal:result.withdrawal,
    replayed:result.replayed,
    message:result.replayed?'Existing withdrawal returned. No second payout was created.':
      'Withdrawal reserved and submitted for signed GoGoPay IMPS confirmation.',
  })
}))

const payoutRefreshLimiter=rateLimit({
  windowMs:60_000,limit:4,standardHeaders:'draft-7',legacyHeaders:false,
  message:{error:'Payout confirmation is being checked. Try again later.'},
})
router.post('/withdrawals/:id/refresh',requireAuth,payoutRefreshLimiter,asyncRoute(async(req,res)=>{
  res.set('Cache-Control','no-store')
  const order=await GatewayPayoutOrder.findOne({
    withdrawalId:req.params.id,userId:req.user._id,
  }).lean()
  if(!order)return res.status(404).json({error:'Automatic IMPS withdrawal not found.'})
  if(['submitting','processing'].includes(order.status)){
    try{await reconcileGoGoPayPayout(order)}catch{ /* never mark failed on transport errors */ }
  }
  const withdrawal=await Withdrawal.findById(order.withdrawalId).lean()
  res.json({withdrawal,payoutStatus:(await GatewayPayoutOrder.findById(order._id).lean())?.status})
}))

router.post('/payment-gateways/gogopay/payout-webhook',asyncRoute(async(req,res)=>{
  res.set('Cache-Control','no-store')
  try{await handleGoGoPayPayoutCallback(req.body)}catch(error){
    return res.status([400,401,404,409].includes(error.status)?error.status:503).type('text/plain').send('error')
  }
  return res.status(200).type('text/plain').send('success')
}))

router.post('/transfers', requireAuth, asyncRoute(async (req, res) => {
  const requestKey = getRequestKey(req, res)
  if (!requestKey) return
  const prior = await Transfer.findOne({ fromUserId: req.user._id, requestKey })
  if (prior) return res.json({ transfer: prior, replayed: true })
  const recipientMobile = String(req.body?.recipientMobile || '').replace(/\D/g, '')
  if (!mobileSchema.safeParse(recipientMobile).success) return res.status(400).json({ error: 'Enter the recipient’s 10-digit mobile number.' })
  const amountPaise = toPaise(req.body?.amount)
  if (!amountPaise) return res.status(400).json(amountError)
  const note = String(req.body?.note || '').trim().slice(0, 160)
  const recipient = await User.findOne({ mobile: recipientMobile, status: 'active' })
  if (!recipient) return res.status(404).json({ error: 'No active VoltGrow account was found for that mobile number.' })
  if (recipient._id.equals(req.user._id)) return res.status(400).json({ error: 'You cannot transfer funds to your own account.' })
  const transfer = await withTransaction(async (session) => {
    const priorInTransaction = await Transfer.findOne({ fromUserId: req.user._id, requestKey }).session(session)
    if (priorInTransaction) return priorInTransaction
    const senderWallet = await walletFor(req.user._id, session)
    const recipientWallet = await walletFor(recipient._id, session)
    if (senderWallet.availablePaise < amountPaise) {
      const error = new Error('Your available wallet balance is too low for this transfer.')
      error.status = 400
      throw error
    }
    senderWallet.availablePaise -= amountPaise
    recipientWallet.availablePaise += amountPaise
    await senderWallet.save({ session })
    await recipientWallet.save({ session })
    const [created] = await Transfer.create([{ fromUserId: req.user._id, toUserId: recipient._id, requestKey, amountPaise, note }], { session })
    await ledger(session, { userId: req.user._id, kind: 'transfer_out', direction: 'debit', amountPaise, referenceType: 'transfer', referenceId: created._id, description: `Transfer to ${recipient.mobile}` })
    await ledger(session, { userId: recipient._id, kind: 'transfer_in', direction: 'credit', amountPaise, referenceType: 'transfer', referenceId: created._id, description: `Transfer from ${req.user.mobile}` })
    return created
  })
  res.status(201).json({ transfer })
}))

router.post('/plans/:id/apply', requireAuth, asyncRoute(async (req, res) => {
  const requestKey = getRequestKey(req, res)
  if (!requestKey) return
  try {
    const purchase = await withTransaction(async (session) => {
      const prior = await PlanApplication.findOne({ userId: req.user._id, requestKey }).session(session)
      if (prior) {
        const position = await PlanPosition.findOne({ applicationId: prior._id }).session(session).lean()
        return { application: prior, position, replayed: true }
      }
      const fail = (status, message) => {
        const error = new Error(message)
        error.status = status
        throw error
      }
      const plan = await InvestmentPlan.findOne({ _id: req.params.id, isActive: true }).session(session)
      if (!plan) fail(404, 'Plan not found or inactive.')
      if (plan.comingSoon) fail(409, 'This plan is coming soon and is not accepting purchases yet.')
      if (!plan.pricePaise || !plan.cycle || !plan.durationDays || !plan.profitReturnPaise) {
        fail(409, 'This plan is not available until its investment terms are complete.')
      }
      const amountPaise = toPaise(req.body?.amount)
      if (!amountPaise) fail(400, amountError.error)
      if (amountPaise !== plan.pricePaise) {
        const fixedAmount = asRupees(plan.pricePaise).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        fail(400, 'This plan has a fixed price of INR ' + fixedAmount + '.')
      }
      const purchaseLimit = Math.max(1, Number(plan.purchaseLimit) || 2)
      const priorPurchases = await PlanApplication.countDocuments({
        userId: req.user._id,
        planId: plan._id,
        status: { $in: ['pending', 'accepted'] },
      }).session(session)
      if (priorPurchases >= purchaseLimit) fail(409, 'You have reached the purchase limit for this plan.')
      const wallet = await walletFor(req.user._id, session)
      if (wallet.availablePaise < amountPaise) fail(409, 'Your available wallet balance is too low for this plan.')
      wallet.availablePaise -= amountPaise
      wallet.investedPaise += amountPaise
      await wallet.save({ session })
      const purchasedAt = new Date()
      const [application] = await PlanApplication.create([{
        userId: req.user._id,
        planId: plan._id,
        requestKey,
        amountPaise,
        status: 'accepted',
        reviewedAt: purchasedAt,
        reviewNote: 'Purchased directly from the available wallet balance.',
      }], { session })
      const [position] = await PlanPosition.create([{
        userId: req.user._id,
        planId: plan._id,
        applicationId: application._id,
        amountPaise,
        cycle: plan.cycle,
        durationDays: plan.durationDays,
        profitReturnPaise: plan.profitReturnPaise,
        investmentRoiPct: plan.investmentRoiPct,
      }], { session })
      await ledger(session, {
        userId: req.user._id,
        kind: 'investment',
        direction: 'debit',
        amountPaise,
        referenceType: 'planApplication',
        referenceId: application._id,
        description: 'Investment purchased from wallet',
      })
      await queueReferralRewards(session, application)
      await queueWelcomeReward(session, req.user._id)
      await audit(session, req.user._id, 'plan.purchased', 'planApplication', application._id, {
        planId: plan._id,
        amountPaise,
      })
      return { application, position, replayed: false }
    })
    return res.status(purchase.replayed ? 200 : 201).json(purchase)
  } catch (error) {
    if (error?.code === 11000) {
      const prior = await PlanApplication.findOne({ userId: req.user._id, requestKey }).lean()
      if (prior) {
        const position = await PlanPosition.findOne({ applicationId: prior._id }).lean()
        return res.json({ application: prior, position, replayed: true })
      }
    }
    throw error
  }
}))

async function teamLevelsFor(user) {
  const settings = await PlatformSettings.findOne({ key: 'main' }).select('rewards').lean()
  const configuredLevels = referralCommissionLevels(settings?.rewards)
  const levels = []
  let codes = [user.referralCode]
  for (let level = 1; level <= configuredLevels.length; level += 1) {
    const members = codes.length ? await User.find({ referredBy: { $in: codes }, status: 'active' }).select('_id referralCode').lean() : []
    const ids = members.map((member) => member._id)
    const [walletTotals, rechargeTotals, rewards] = ids.length ? await Promise.all([
      Wallet.aggregate([
        { $match: { userId: { $in: ids } } },
        { $group: {
          _id: null,
          investedPaise: { $sum: '$investedPaise' },
          investors: { $sum: { $cond: [{ $gt: ['$investedPaise', 0] }, 1, 0] } },
        } },
      ]),
      Deposit.aggregate([{ $match: { userId: { $in: ids }, status: 'accepted' } }, { $group: { _id: null, amountPaise: { $sum: '$amountPaise' } } }]),
      LedgerEntry.aggregate([{ $match: { userId: { $in: ids }, kind: 'referral_reward', status: 'posted' } }, { $group: { _id: null, amountPaise: { $sum: '$amountPaise' } } }]),
    ]) : [[], [], []]
    levels.push({
      level,
      count: members.length,
      investors: walletTotals[0]?.investors || 0,
      investedPaise: walletTotals[0]?.investedPaise || 0,
      rechargePaise: rechargeTotals[0]?.amountPaise || 0,
      rewardPaidPaise: rewards[0]?.amountPaise || 0,
    })
    codes = members.map((member) => member.referralCode).filter(Boolean)
  }
  return levels
}

async function teamMembersQueryFor(user, targetLevel) {
  let codes = user.referralCode ? [user.referralCode] : []
  for (let level = 1; level < targetLevel && codes.length; level += 1) {
    const parents = await User.find({ referredBy: { $in: codes }, status: 'active' }).select('referralCode').lean()
    codes = parents.map((member) => member.referralCode).filter(Boolean)
  }
  return codes.length ? { referredBy: { $in: codes }, status: 'active' } : null
}


router.get('/referrals', requireAuth, asyncRoute(async (req, res) => {
  const levels = await teamLevelsFor(req.user)
  res.json({
    referralCode: req.user.referralCode,
    levels: levels.map((level) => ({ ...level, members: [] })),
    totalMembers: levels.reduce((sum, item) => sum + item.count, 0),
    rewardsEnabled: Boolean((await PlatformSettings.findOne({ key: 'main' }).select('rewards.enabled').lean())?.rewards?.enabled),
  })
}))

router.get('/team/levels/:level/members', requireAuth, asyncRoute(async (req, res) => {
  const level = Number(req.params.level)
  const configuredRewards = (await PlatformSettings.findOne({ key: 'main' }).select('rewards').lean())?.rewards
  const maxLevel = referralCommissionLevels(configuredRewards).length
  if (!Number.isInteger(level) || level < 1 || level > maxLevel) return res.status(400).json({ error: `Choose a team level from 1 to ${maxLevel}.` })
  const requestedPage = Number(req.query.page)
  const page = Number.isInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 10000) : 1
  const pageSize = 20
  const query = await teamMembersQueryFor(req.user, level)
  if (!query) return res.json({ level, page, pageSize, totalMembers: 0, members: [] })
  const [totalMembers, memberDocs] = await Promise.all([
    User.countDocuments(query),
    User.find(query).select('_id name mobile createdAt').sort({ createdAt: -1, _id: 1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
  ])
  const ids = memberDocs.map((member) => member._id)
  if (!ids.length) return res.json({ level, page, pageSize, totalMembers, members: [] })
  const [walletStats, rechargeStats, rewardStats, planStats, purchaseStats, activityRows] = await Promise.all([
    Wallet.aggregate([
      { $match: { userId: { $in: ids } } },
      { $group: { _id: '$userId', investedPaise: { $sum: '$investedPaise' } } },
    ]),
    Deposit.aggregate([
      { $match: { userId: { $in: ids }, status: 'accepted' } },
      { $group: { _id: '$userId', count: { $sum: 1 }, amountPaise: { $sum: '$amountPaise' } } },
    ]),
    LedgerEntry.aggregate([
      { $match: { userId: { $in: ids }, kind: 'referral_reward', status: 'posted' } },
      { $group: { _id: '$userId', amountPaise: { $sum: '$amountPaise' } } },
    ]),
    PlanPosition.aggregate([
      { $match: { userId: { $in: ids }, status: 'active' } },
      { $group: { _id: '$userId', count: { $sum: 1 }, amountPaise: { $sum: '$amountPaise' } } },
    ]),
    PlanApplication.aggregate([
      { $match: { userId: { $in: ids }, status: 'accepted' } },
      { $group: { _id: '$userId', count: { $sum: 1 }, amountPaise: { $sum: '$amountPaise' } } },
    ]),
    LedgerEntry.aggregate([
      { $match: { userId: { $in: ids }, status: { $ne: 'reversed' } } },
      { $sort: { createdAt: -1 } },
      { $setWindowFields: { partitionBy: '$userId', sortBy: { createdAt: -1 }, output: { rowNumber: { $documentNumber: {} } } } },
      { $match: { rowNumber: { $lte: 6 } } },
      { $project: { userId: 1, kind: 1, direction: 1, amountPaise: 1, status: 1, description: 1, createdAt: 1 } },
      { $sort: { createdAt: -1 } },
    ]),
  ])
  const byUser = (rows) => new Map(rows.map((row) => [String(row._id), row]))
  const walletByUser = byUser(walletStats)
  const rechargeByUser = byUser(rechargeStats)
  const rewardByUser = byUser(rewardStats)
  const plansByUser = byUser(planStats)
  const purchasesByUser = byUser(purchaseStats)
  const activityByUser = new Map()
  for (const activity of activityRows) {
    const id = String(activity.userId)
    if (!activityByUser.has(id)) activityByUser.set(id, [])
    activityByUser.get(id).push({
      kind: activity.kind,
      direction: activity.direction,
      amountPaise: activity.amountPaise,
      status: activity.status,
      description: activity.description,
      createdAt: activity.createdAt,
    })
  }
  res.json({
    level,
    page,
    pageSize,
    totalMembers,
    members: memberDocs.map((member) => {
      const id = String(member._id)
      const wallet = walletByUser.get(id)
      const recharges = rechargeByUser.get(id)
      const rewards = rewardByUser.get(id)
      const plans = plansByUser.get(id)
      const purchases = purchasesByUser.get(id)
      return {
        id,
        name: member.name || 'VoltGrow member',
        phone: member.mobile,
        joinedAt: member.createdAt,
        investor: Number(wallet?.investedPaise || 0) > 0,
        investedPaise: Number(wallet?.investedPaise || 0),
        rechargeCount: Number(recharges?.count || 0),
        rechargePaise: Number(recharges?.amountPaise || 0),
        rewardsPaidPaise: Number(rewards?.amountPaise || 0),
        activePlanCount: Number(plans?.count || 0),
        activePlanValuePaise: Number(plans?.amountPaise || 0),
        planPurchaseCount: Number(purchases?.count || 0),
        activities: activityByUser.get(id) || [],
      }
    }),
  })
}))

router.get('/team', requireAuth, asyncRoute(async (req, res) => {
  const levels = await teamLevelsFor(req.user)
  res.json({
    levels,
    totalMembers: levels.reduce((sum, item) => sum + item.count, 0),
    totalInvestedPaise: levels.reduce((sum, item) => sum + item.investedPaise, 0),
    totalRechargePaise: levels.reduce((sum, item) => sum + item.rechargePaise, 0),
    totalRewardPaidPaise: levels.reduce((sum, item) => sum + item.rewardPaidPaise, 0),
  })
}))

router.get('/income', requireAuth, asyncRoute(async (req, res) => {
  const entries = await LedgerEntry.find({ userId: req.user._id, kind: { $in: ['plan_return', 'referral_reward', 'welcome_bonus', 'team_bonus', 'daily_bonus', 'investment_return'] } }).sort({ createdAt: -1 }).limit(200).lean()
  const claims = await RewardClaim.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(100).lean()
  const totals = entries.reduce((result, entry) => {
    if (entry.status === 'posted') result.paidPaise += entry.amountPaise
    return result
  }, { paidPaise: 0 })
  res.json({ entries, claims, paidPaise: totals.paidPaise })
}))

router.get('/rewards', requireAuth, asyncRoute(async (req, res) => {
  const settings = await PlatformSettings.findOne({ key: 'main' }).lean()
  const team = await teamLevelsFor(req.user)
  const acceptedDeposit = await Deposit.exists({ userId: req.user._id, status: 'accepted' })
  const acceptedApplication = await PlanApplication.exists({ userId: req.user._id, status: 'accepted' })
  const directMembers = await User.find({ referredBy: req.user.referralCode, status: 'active' }).select('_id').lean()
  const dayStart = new Date()
  dayStart.setUTCHours(0, 0, 0, 0)
  const dailyPurchase = directMembers.length ? await PlanApplication.exists({ userId: { $in: directMembers.map((member) => member._id) }, status: 'accepted', reviewedAt: { $gte: dayStart } }) : false
  const policy = settings?.rewards || {}
  const claims = await RewardClaim.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(100).lean()
  res.json({
    policy: {
      enabled: Boolean(policy.enabled),
      welcomeBonusPaise: Number(policy.welcomeBonusPaise || 0),
      referralRates: referralCommissionLevels(policy).map((item) => Number(item.commissionPct || 0)),
      referralJoinBonusPaise: Number(policy.referralJoinBonusPaise || 0),
      firstDepositLevel1Pct: Number(policy.firstDepositLevel1Pct || 0),
      teamMilestonePaise: Number(policy.teamMilestonePaise || 0),
      teamMilestoneRewardPaise: Number(policy.teamMilestoneRewardPaise || 0),
      dailyInvitePaise: Number(policy.dailyInvitePaise || 0),
    },
    eligibility: {
      welcome: Boolean(acceptedDeposit && acceptedApplication),
      teamMilestone: team.reduce((sum, level) => sum + level.investedPaise, 0) >= Number(policy.teamMilestonePaise || 0) && Number(policy.teamMilestonePaise || 0) > 0,
      dailyInvite: Boolean(dailyPurchase),
    },
    claims,
  })
}))

router.post('/rewards/claim', requireAuth, asyncRoute(async (req, res) => {
  const parsed = z.object({ kind: z.enum(['welcome_bonus', 'team_milestone', 'daily_invite']) }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Choose an available reward.' })
  const settings = await PlatformSettings.findOne({ key: 'main' }).lean()
  const policy = settings?.rewards || {}
  if (!policy.enabled) return res.status(409).json({ error: 'Reward claims are not enabled by the administrator.' })
  let amountPaise = 0
  let claimKey = ''
  let eligible = false
  if (parsed.data.kind === 'welcome_bonus') {
    amountPaise = Number(policy.welcomeBonusPaise || 0)
    const [deposit, application] = await Promise.all([
      Deposit.exists({ userId: req.user._id, status: 'accepted' }),
      PlanApplication.exists({ userId: req.user._id, status: 'accepted' }),
    ])
    eligible = Boolean(deposit && application)
    claimKey = 'welcome:' + req.user._id
  } else if (parsed.data.kind === 'team_milestone') {
    amountPaise = Number(policy.teamMilestoneRewardPaise || 0)
    const levels = await teamLevelsFor(req.user)
    const invested = levels.reduce((sum, level) => sum + level.investedPaise, 0)
    eligible = Number(policy.teamMilestonePaise || 0) > 0 && invested >= Number(policy.teamMilestonePaise || 0)
    claimKey = 'team:' + req.user._id + ':' + String(policy.teamMilestonePaise || 0)
  } else {
    amountPaise = Number(policy.dailyInvitePaise || 0)
    const directMembers = await User.find({ referredBy: req.user.referralCode, status: 'active' }).select('_id').lean()
    const dayStart = new Date()
    dayStart.setUTCHours(0, 0, 0, 0)
    const qualifyingPurchase = directMembers.length ? await PlanApplication.exists({ userId: { $in: directMembers.map((member) => member._id) }, status: 'accepted', reviewedAt: { $gte: dayStart } }) : false
    eligible = Boolean(qualifyingPurchase)
    claimKey = 'daily:' + req.user._id + ':' + dayStart.toISOString().slice(0, 10)
  }
  if (!amountPaise || !eligible) return res.status(409).json({ error: 'This reward is not available for your account yet.' })
  const existing = await RewardClaim.findOne({ claimKey })
  if (existing) return res.status(409).json({ error: 'A claim for this reward already exists.' })
  const claim = await RewardClaim.create({ claimKey, userId: req.user._id, amountPaise, kind: parsed.data.kind })
  res.status(201).json({ claim, message: 'Reward claim submitted for administrator review.' })
}))

router.get('/support/unread-count', requireAuth, asyncRoute(async (req, res) => {
  const count = await SupportMessage.countDocuments({ userId: req.user._id, senderRole: 'admin', readAt: null })
  res.json({ count })
}))

router.get('/support/messages', requireAuth, asyncRoute(async (req, res) => {
  const messages = await SupportMessage.find({ userId: req.user._id }).sort({ createdAt: 1 }).limit(200).lean()
  await SupportMessage.updateMany({ userId: req.user._id, senderRole: 'admin', readAt: null }, { $set: { readAt: new Date() } })
  res.json({ messages })
}))

router.post('/support/messages', requireAuth, asyncRoute(async (req, res) => {
  const parsed = z.object({ body: z.string().trim().min(1).max(2000) }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message })
  const message = await SupportMessage.create({ userId: req.user._id, senderRole: 'user', body: parsed.data.body })
  res.status(201).json({ message })
}))

export default router
