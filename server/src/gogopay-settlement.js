import { randomBytes } from 'node:crypto'
import { Deposit, GatewayConfiguration, GatewayPaymentOrder, Wallet } from './models.js'
import { audit, ledger, walletFor, withTransaction } from './transactions.js'
import { queueFirstDepositReferralReward } from './rewards.js'
import {
  GOGOPAY_CALLBACK_URL, GOGOPAY_API_ORIGIN, GOGOPAY_PAYIN_CREATE_PATH,
  decryptGatewaySecret, gogopayConfiguration, prepareGoGoPayPayinOrder,
  requestGoGoPayCheckout, queryGoGoPayPayinOrder, verifyGoGoPayFields,
} from './gogopay.js'

export const GOGOPAY_RECONCILE_BATCH = 15

function paymentError(message, status = 409) {
  return Object.assign(new Error(message), { status })
}

export function parseProviderAmount(amount) {
  if (typeof amount !== 'string' || !/^(?:0|[1-9]\d{0,8})\.\d{2}$/.test(amount)) throw paymentError('Invalid provider amount.')
  const paise = Number(amount.replace('.', ''))
  if (!Number.isSafeInteger(paise) || paise <= 0) throw paymentError('Invalid provider amount.')
  return paise
}

// The notification itself is NOT a payment instruction. A signed callback
// only triggers an independent server-side signed /payin/query confirmation.
export function verifyGoGoPayPayinCallback(body, { merchantId, signingSecret, order }) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.values(body).some(v => typeof v !== 'string') ||
      Object.keys(body).length > 30 ||
      ['merchantid','out_trade_no','status','total_fee','sign'].some(k => typeof body[k] !== 'string')) {
    throw paymentError('Invalid provider notification.', 400)
  }
  if (!verifyGoGoPayFields(body, signingSecret)) throw paymentError('Invalid provider notification signature.', 401)
  if (body.merchantid !== merchantId || body.merchantid !== order.merchantId ||
      body.out_trade_no !== order.merchantOrderNumber) throw paymentError('Provider order does not match.')
  if (!['payin_ing','payin_success','payin_fail'].includes(body.status)) throw paymentError('Unrecognized collection notification status.')
  if (parseProviderAmount(body.total_fee) !== order.amountPaise) throw paymentError('Provider notification amount does not match.')
  if (body.order_number && (!/^[A-Za-z0-9_-]{1,90}$/.test(body.order_number) ||
      (order.providerOrderNumber && order.providerOrderNumber !== body.order_number))) {
    throw paymentError('Provider order reference mismatch.')
  }
  return { status: body.status, merchantOrderNumber: order.merchantOrderNumber }
}

export async function getGatewayMerchant({ requireEnabled = false } = {}) {
  const record = await GatewayConfiguration.findOne({ key: 'gogopay' }).select('+signingKeyEncrypted')
  if (!record) throw paymentError('GoGoPay merchant configuration is missing.', 503)
  // The public view intentionally omits prerequisites. Server-side payment
  // and reconciliation handlers MUST request the internal/admin readiness view.
  const readiness = gogopayConfiguration({ forAdmin: true, record, hasSigningKey: Boolean(record.signingKeyEncrypted) })
  if (requireEnabled && !readiness.enabled) {
    const code = record.lastPayinErrorCode === 'CHECKOUT_HOST_NOT_ALLOWED'
      ? 'CHECKOUT_HOST_NOT_ALLOWED'
      : record.lastPayinErrorCode === 'NO_AVAILABLE_ROUTE'
        ? 'NO_AVAILABLE_ROUTE' : 'GATEWAY_UNAVAILABLE'
    throw Object.assign(new Error(readiness.reason), { status: 503, providerCode: code })
  }
  const signingSecret = record.signingKeyEncrypted
    ? decryptGatewaySecret(record.signingKeyEncrypted)
    : String(process.env.GOGOPAY_SIGNING_KEY || '')
  if (!signingSecret || !readiness.prerequisites.merchantConfigured ||
      !readiness.prerequisites.apiConfigured) throw paymentError('Merchant credentials are incomplete.', 503)
  return { record, signingSecret }
}

// Persistent idempotency mapping is created in the SAME transaction as the
// visible Deposit. No browser response can make an orphaned payment order.
export async function createGoGoPayOrder({ user, requestKey, amountPaise, fetchImpl = fetch }) {
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(requestKey)) throw paymentError('A valid idempotency key is required.', 400)
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 100 || amountPaise > 1_000_000_000) throw paymentError('Invalid deposit amount.', 400)
  const { record, signingSecret } = await getGatewayMerchant({ requireEnabled: true })
  if (amountPaise < record.minAmount * 100 || amountPaise > record.maxAmount * 100) throw paymentError('Deposit amount exceeds the configured merchant limits.', 400)
  const mobile = String(user.mobile || '')
  // The supplied GoGoPay PHP form includes customer_name/customer_email as
  // empty strings and excludes empty fields from MD5 signing. Use existing
  // profile data when present; never require extra name/email entry at deposit.
  // The provider's actual live acceptance of blank values remains to verify.
  const storedName = String(user.name || '').trim().replace(/\s+/g, '')
  const storedEmail = String(user.email || '').trim().toLowerCase()
  const name = /^[A-Za-z]{2,100}$/.test(storedName) ? storedName : ''
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(storedEmail) ? storedEmail : ''
  if (!/^\d{10}$/.test(mobile)) {
    throw paymentError('A valid mobile number is required before depositing.', 400)
  }
  const payment = await withTransaction(async session => {
    const previous = await GatewayPaymentOrder.findOne({ userId: user._id, requestKey }).session(session)
    if (previous) {
      if (previous.amountPaise !== amountPaise) {
        throw paymentError('The idempotency key has already been used for a different amount.', 409)
      }
      return previous
    }
    // Deliberately generated inside the transaction; uniqueness is DB enforced.
    const merchantOrderNumber = 'VG' + randomBytes(12).toString('hex').toUpperCase()
    const [deposit] = await Deposit.create([{
      userId: user._id, requestKey, amountPaise,
      methodKey: 'gogopay', paymentReference: merchantOrderNumber, status: 'pending',
    }], { session })
    const [order] = await GatewayPaymentOrder.create([{
      userId: user._id, depositId: deposit._id, requestKey,
      merchantId: record.merchantId, merchantOrderNumber, amountPaise,
      status: 'prepared',
    }], { session })
    return order
  })
  if (!['prepared', 'awaiting_confirmation'].includes(payment.status)) {
    throw paymentError('That payment order cannot be submitted again. Check your wallet payment history.', 409)
  }
  // The server (not the customer's browser) calls the provider and inspects
  // its response. Never redirect users to a raw GoGoPay JSON error.
  const existing = await GatewayPaymentOrder.findById(payment._id)
    .select('+checkoutUrl').lean()
  if (existing?.checkoutUrl) {
    return { merchantOrderNumber: payment.merchantOrderNumber, checkoutUrl: existing.checkoutUrl }
  }
  // Atomic claim blocks concurrent requests with the same Idempotency-Key
  // from creating multiple remote orders. If the response is ambiguous, the
  // existing order stays available for signed reconciliation.
  const claimed = await GatewayPaymentOrder.findOneAndUpdate({
    _id: payment._id, status: 'prepared',
  }, { $set: { status: 'awaiting_confirmation', exceptionReason: '' } }, { new: true })
  if (!claimed) {
    throw paymentError('GoGoPay order creation is already processing. Check payment status before retrying.', 409)
  }
  const fields = prepareGoGoPayPayinOrder({
    merchantId: payment.merchantId,
    merchantOrderNumber: payment.merchantOrderNumber,
    amountPaise: payment.amountPaise, customerName: name,
    customerMobile: mobile, customerEmail: email,
    timestamp: String(Math.floor(Date.now() / 1000)),
    signingSecret, notifyUrl: GOGOPAY_CALLBACK_URL,
    // Force the provider's URL response mode: never send the API JSON
    // endpoint directly to a browser as a checkout screen.
    replyType: 'URL',
  })
  // Any non-GoGoPay cashier host must be explicitly vetted and allowlisted
  // in the server's trusted configuration before customer navigation.
  const configuredCashierHosts = String(process.env.GOGOPAY_CHECKOUT_HOSTS || '')
    .split(',').map(host => host.trim().toLowerCase())
    .filter(host => /^[a-z0-9.-]{3,253}$/.test(host))
  const trustedCashierHosts = [...new Set([
    new URL(GOGOPAY_API_ORIGIN).hostname,
    ...configuredCashierHosts,
  ])]
  try {
    const checkout = await requestGoGoPayCheckout({
      fields, expectedAmountPaise: payment.amountPaise,
      allowedCheckoutHosts: trustedCashierHosts, fetchImpl,
    })
    const saved = await GatewayPaymentOrder.findOneAndUpdate({
      _id: payment._id, status: 'awaiting_confirmation',
    }, { $set: {
      checkoutUrl: checkout.checkoutUrl,
      ...(checkout.providerOrderNumber ? { providerOrderNumber: checkout.providerOrderNumber } : {}),
      lastProviderStatus: 'payin_ing',
      exceptionReason: '',
    } }, { new: true })
    if (!saved) throw paymentError('The payment order status changed; check Wallet before trying again.', 409)
    return { merchantOrderNumber: payment.merchantOrderNumber, checkoutUrl: checkout.checkoutUrl }
  } catch (error) {
    // An HTTP error is not proof that no payment order exists. Keep the local
    // deposit for signed inquiry, and never infer success or credit from it.
    await GatewayPaymentOrder.updateOne({
      _id: payment._id, status: 'awaiting_confirmation', checkoutUrl: { $in: ['', null] },
    }, { $set: {
      status: 'prepared',
      exceptionReason: String(error.providerCode || 'PROVIDER_CHECKOUT_UNCONFIRMED').slice(0, 150),
    } })
    if (['NO_AVAILABLE_ROUTE', 'CHECKOUT_HOST_NOT_ALLOWED'].includes(error.providerCode)) {
      // Provider routing failures and unrecognized cashier domains suspend
      // NEW payments, but pending orders are still safely reconciled.
      const diagnostic = {
        requestedEnabled: false,
        lastPayinErrorCode: error.providerCode,
        lastPayinErrorAt: new Date(),
        ...(error.providerCode === 'CHECKOUT_HOST_NOT_ALLOWED' &&
            /^[a-z0-9.-]{3,253}$/i.test(error.checkoutHostname || '')
          ? { lastCheckoutHost: error.checkoutHostname, lastCheckoutHostAt: new Date() }
          : {}),
      }
      await GatewayConfiguration.updateOne({
        key: 'gogopay', merchantId: record.merchantId,
      }, { $set: diagnostic })
    }
    throw error
  }
}

export function settlementDecision(order, report) {
  if (!order || !report || report.signatureVerified !== true ||
      report.merchantOrderNumber !== order.merchantOrderNumber ||
      report.amountPaise !== order.amountPaise ||
      (order.providerOrderNumber && report.providerOrderNumber !== order.providerOrderNumber) ||
      !report.providerOrderNumber) throw paymentError('Signed payment report does not match this order.')
  if (order.status === 'credited') {
    return report.status === 'payin_fail' ? 'review' : 'already_credited'
  }
  if (order.status === 'review_required') return 'review'
  if (order.status === 'failed') return report.status === 'payin_success' ? 'review' : 'failed'
  if (report.status === 'payin_success') return 'credit'
  if (report.status === 'payin_fail') return 'failed'
  if (report.status === 'payin_ing') return 'pending'
  throw paymentError('Invalid verified provider status.')
}

// A conditional status transition + ledger + wallet increase are committed
// atomically in one MongoDB transaction. Duplicate notifications / polling
// will observe 'credited' and never add the amount again.
export async function applyVerifiedGoGoPaySettlement(orderId, report) {
  return withTransaction(async session => {
    const current = await GatewayPaymentOrder.findById(orderId).session(session)
    if (!current) throw paymentError('Local payment order not found.', 404)
    const decision = settlementDecision(current, report)
    if (decision === 'already_credited') {
      await GatewayPaymentOrder.updateOne({ _id: current._id },
        { $set: { queriedAt: new Date(), lastProviderStatus: report.status } }, { session })
      return { state: 'credited', credited: false }
    }
    if (decision === 'review') {
      await GatewayPaymentOrder.updateOne({ _id: current._id, status: { $ne: 'review_required' } },
        { $set: { status: 'review_required', exceptionReason: 'Provider order status conflict after settlement', lastProviderStatus: report.status } }, { session })
      // Freeze new collections if the provider reverses or contradicts an
      // already credited order. Existing funded balances are NOT silently
      // deducted: finance must investigate and issue any appropriate reversal.
      if (current.status === 'credited') {
        await GatewayConfiguration.updateOne({ key: 'gogopay', merchantId: current.merchantId },
          { $set: {
            requestedEnabled: false,
            ...(current.activationCheck ? {
              lastLiveSettlementAt: null, lastLiveSettlementOrderId: null,
              lastLiveSettlementAmountPaise: 0, lastLivePayinCallbackAt: null,
            } : {}),
          } }, { session })
      }
      await audit(session, current.userId, 'gateway.payment.review_required', 'gatewayPaymentOrder', current._id,
        { providerStatus: report.status, reason: 'status_conflict', publicCheckoutFrozen: current.status === 'credited' })
      return { state: 'review_required', credited: false }
    }
    if (decision === 'failed') {
      if (current.status !== 'failed') {
        await GatewayPaymentOrder.updateOne({ _id: current._id, status: { $in: ['prepared', 'awaiting_confirmation'] } },
          { $set: { status: 'failed', lastProviderStatus: report.status, queriedAt: new Date() } }, { session })
        await Deposit.updateOne({ _id: current.depositId, status: 'pending' }, { $set: { status: 'rejected', reviewNote: 'GoGoPay reported payment failure' } }, { session })
      }
      return { state: 'failed', credited: false }
    }
    if (decision === 'pending') {
      await GatewayPaymentOrder.updateOne({ _id: current._id, status: { $in: ['prepared', 'awaiting_confirmation'] } },
        { $set: { status: 'awaiting_confirmation', lastProviderStatus: report.status, queriedAt: new Date() } }, { session })
      return { state: 'pending', credited: false }
    }
    const updated = await GatewayPaymentOrder.findOneAndUpdate({
      _id: current._id, status: { $in: ['prepared', 'awaiting_confirmation'] },
    }, { $set: {
      status: 'credited', lastProviderStatus: report.status,
      providerOrderNumber: report.providerOrderNumber,
      queriedAt: new Date(), creditedAt: new Date(),
    } }, { new: true, session })
    if (!updated) return { state: 'credited', credited: false }
    const accepted = await Deposit.findOneAndUpdate({
      _id: current.depositId, userId: current.userId, status: 'pending',
      methodKey: 'gogopay', amountPaise: current.amountPaise,
    }, { $set: {
      status: 'accepted', reviewedAt: new Date(), reviewNote: 'Verified signed GoGoPay pay-in',
    } }, { new: true, session })
    if (!accepted) throw paymentError('Deposit record mismatch; settlement safely aborted.')
    const wallet = await walletFor(current.userId, session)
    wallet.availablePaise += current.amountPaise
    await wallet.save({ session })
    await ledger(session, {
      userId: current.userId, kind: 'deposit', direction: 'credit',
      amountPaise: current.amountPaise, referenceType: 'deposit',
      referenceId: accepted._id, description: 'GoGoPay verified deposit',
    })
    if (current.activationCheck) {
      // A real signed query has confirmed the credited canary payment. The
      // asynchronous callback is recorded independently when it arrives.
      await GatewayConfiguration.updateOne({ key:'gogopay', merchantId: current.merchantId }, {
        $set: {
          lastLiveSettlementAt: new Date(),
          lastLiveSettlementOrderId: current._id,
          lastLiveSettlementAmountPaise: current.amountPaise,
          ...(current.callbackVerifiedAt ? { lastLivePayinCallbackAt: current.callbackVerifiedAt } : {}),
        },
      }, { session })
    }
    await queueFirstDepositReferralReward(session, accepted)
    await audit(session, current.userId, 'gateway.payment.credited', 'deposit', accepted._id,
      { merchantOrderNumber: current.merchantOrderNumber, providerOrderNumber: report.providerOrderNumber, amountPaise: current.amountPaise })
    return { state: 'credited', credited: true }
  })
}

export async function reconcileGoGoPayOrder(order, { signedQuery = queryGoGoPayPayinOrder } = {}) {
  const { record, signingSecret } = await getGatewayMerchant({ requireEnabled: false })
  if (order.merchantId !== record.merchantId) throw paymentError('Order belongs to another gateway merchant.')
  const report = await signedQuery({
    merchantId: order.merchantId,
    merchantOrderNumber: order.merchantOrderNumber,
    expectedAmountPaise: order.amountPaise,
    signingSecret,
  })
  return applyVerifiedGoGoPaySettlement(order._id, report)
}

export async function reconcilePendingGoGoPayOrders({ limit = GOGOPAY_RECONCILE_BATCH } = {}) {
  const { record } = await getGatewayMerchant({ requireEnabled: false })
  const cutoff = new Date(Date.now() - 30 * 1000)
  const retryAfter = new Date(Date.now() - 15 * 60 * 1000)
  const due = await GatewayPaymentOrder.find({
    merchantId: record.merchantId,
    status: { $in: ['prepared', 'awaiting_confirmation'] },
    // The provider has explicitly refused to create a route for these
    // orders. Do not hammer the API every minute for nonexistent payments.
    exceptionReason: { $ne: 'NO_AVAILABLE_ROUTE' },
    updatedAt: { $lte: cutoff },
    $or: [{ queriedAt: null }, { queriedAt: { $lte: retryAfter } }],
  }).sort({ queriedAt: 1, updatedAt: 1 }).limit(Math.min(25, limit)).lean()
  let reconciled = 0
  for (const order of due) {
    try {
      await reconcileGoGoPayOrder(order)
      reconciled++
    } catch (error) {
      // Preserve pending order for safe retry; never infer payment failure from
      // transport errors. No raw signed payloads or secrets in logs.
      console.warn('[gogopay] signed reconciliation pending:', order.merchantOrderNumber, error.message)
      await GatewayPaymentOrder.updateOne(
        { _id: order._id, status: { $in: ['prepared', 'awaiting_confirmation'] } },
        { $set: { queriedAt: new Date() } },
      )
    }
  }
  return reconciled
}

// Periodically review a bounded window of already-credited payments. This is
// independent of callbacks so missed provider reversals are raised for review.
// Never auto-debit a user balance after a reversal; finance owns that process.
export async function reconcileRecentCreditedGoGoPayOrders({ limit = 4 } = {}) {
  const { record } = await getGatewayMerchant({ requireEnabled: false })
  const stale = new Date(Date.now() - 6 * 60 * 60 * 1000)
  const recent = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000)
  const orders = await GatewayPaymentOrder.find({
    merchantId: record.merchantId,
    status: 'credited',
    creditedAt: { $gte: recent },
    $or: [{ queriedAt: { $lte: stale } }, { queriedAt: null }],
  }).sort({ queriedAt: 1 }).limit(Math.min(10, limit)).lean()
  let reviewed = 0
  for (const order of orders) {
    try {
      await reconcileGoGoPayOrder(order)
      reviewed++
    } catch (error) {
      // Back off on provider failure without changing funds.
      await GatewayPaymentOrder.updateOne({ _id: order._id, status: 'credited' },
        { $set: { queriedAt: new Date() } })
      console.warn('[gogopay] credited payment review pending:', order.merchantOrderNumber, error.message)
    }
  }
  return reviewed
}

export async function handleGoGoPayCallback(fields) {
  if (!fields || typeof fields.out_trade_no !== 'string') throw paymentError('Missing merchant order reference.', 400)
  const order = await GatewayPaymentOrder.findOne({ merchantOrderNumber: fields.out_trade_no })
  if (!order) throw paymentError('Unknown payment order.', 404)
  const { record, signingSecret } = await getGatewayMerchant({ requireEnabled: false })
  verifyGoGoPayPayinCallback(fields, { merchantId: record.merchantId, signingSecret, order })
  const confirmedAt = new Date()
  await GatewayPaymentOrder.updateOne({ _id: order._id },
    { $set: { callbackVerifiedAt: confirmedAt } })
  // Do not trust a callback alone: signed independent query confirms settlement.
  const result = await reconcileGoGoPayOrder(order)
  if (order.activationCheck && result.state === 'credited') {
    // If the query settled the canary before its delayed callback, record
    // actual callback delivery only after a subsequent signed query succeeds.
    await GatewayConfiguration.updateOne({
      key:'gogopay', merchantId: order.merchantId,
      lastLiveSettlementOrderId: order._id,
    }, { $set: { lastLivePayinCallbackAt: confirmedAt } })
  }
  return result
}
