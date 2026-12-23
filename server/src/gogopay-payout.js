import { randomBytes } from 'node:crypto'
import { Deposit, GatewayConfiguration, GatewayPayoutOrder, Withdrawal, LedgerEntry } from './models.js'
import { audit, ledger, walletFor, withTransaction } from './transactions.js'
import {
  GOGOPAY_API_ORIGIN, signGoGoPayFields, verifyGoGoPayFields,
  encryptGatewaySecret, decryptGatewaySecret, gatewayEncryptionReady,
} from './gogopay.js'
import { getGatewayMerchant, parseProviderAmount } from './gogopay-settlement.js'

export const GOGOPAY_PAYOUT_CREATE_PATH = '/payout/unifiedorder'
export const GOGOPAY_PAYOUT_QUERY_PATH = '/payout/query'
export const GOGOPAY_PAYOUT_CALLBACK_URL = 'https://www.voltgrow.pro/api/payment-gateways/gogopay/payout-webhook'
const PAYOUT_STATUSES = ['payout_ing', 'payout_success', 'payout_fail']

function payoutError(message, status = 409) {
  return Object.assign(new Error(message), { status })
}

export function validateImpsBeneficiary(input, mobile) {
  const accountNumber = String(input?.accountNumber || '').trim()
  const ifsc = String(input?.ifsc || '').trim().toUpperCase()
  const customerName = String(input?.customerName || '').replace(/\s+/g, '')
  const customerEmail = String(input?.customerEmail || '').trim().toLowerCase()
  if (!/^\d{9,18}$/.test(accountNumber)) throw payoutError('Enter a valid 9–18 digit bank account number.', 400)
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) throw payoutError('Enter a valid bank IFSC code.', 400)
  if (!/^[A-Za-z]{2,80}$/.test(customerName)) throw payoutError('The account holder name must contain English letters.', 400)
  if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(customerEmail) || customerEmail.length > 254) {
    throw payoutError('Enter a valid beneficiary email address.', 400)
  }
  if (!/^\d{10}$/.test(mobile || '')) throw payoutError('Your profile needs a valid Indian mobile number.', 400)
  return { accountNumber, ifsc, customerName, customerMobile: mobile, customerEmail }
}

export function payoutAvailable(config, { signingSecret = '' } = {}) {
  return Boolean(config?.payoutEnabled && config?.lastSignatureTestOk &&
    config?.lastConnectionTestOk && gatewayEncryptionReady() &&
    /^T\d{12,25}$/.test(config?.merchantId || '') && signingSecret)
}

function orderError(error) {
  // No transport or provider response can be interpreted as a definitive
  // failed payout. All ambiguous submissions stay reserved for signed query.
  return (error && typeof error.message === 'string' ? error.message : 'Payout verification pending.')
    .slice(0, 150)
}

export function prepareGoGoPayPayout({ merchantId, merchantOrderNumber, amountPaise, beneficiary, signingSecret, timestamp }) {
  if (!/^T\d{12,25}$/.test(merchantId) || !/^[A-Za-z0-9_-]{6,64}$/.test(merchantOrderNumber)) {
    throw new TypeError('Invalid payout merchant or order.')
  }
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 100) throw new TypeError('Invalid payout amount.')
  const fields = {
    merchantid: merchantId, out_trade_no: merchantOrderNumber,
    total_fee: (amountPaise / 100).toFixed(2),
    notify_url: GOGOPAY_PAYOUT_CALLBACK_URL,
    timestamp: String(timestamp),
    payment_mode: 'IMPS',
    account_number: beneficiary.accountNumber,
    ifsc: beneficiary.ifsc,
    customer_name: beneficiary.customerName,
    customer_mobile: beneficiary.customerMobile,
    customer_email: beneficiary.customerEmail,
  }
  return { ...fields, sign: signGoGoPayFields(fields, signingSecret) }
}

export function interpretSignedPayoutQuery(response, { merchantId, merchantOrderNumber, amountPaise, signingSecret }) {
  if (!response || typeof response !== 'object' || Array.isArray(response) || Number(response.code) !== 0 ||
      !response.data || typeof response.data !== 'object' || Array.isArray(response.data)) {
    throw new TypeError('GoGoPay payout inquiry was not successful.')
  }
  const data = response.data
  if (!verifyGoGoPayFields(data, signingSecret)) throw new TypeError('Invalid GoGoPay payout query signature.')
  if (data.merchantid !== merchantId || data.out_trade_no !== merchantOrderNumber) throw new TypeError('Payout merchant/order mismatch.')
  if (!PAYOUT_STATUSES.includes(data.status)) throw new TypeError('Unrecognized payout status.')
  if (parseProviderAmount(data.total_fee) !== amountPaise) throw new TypeError('Payout amount mismatch.')
  if (typeof data.order_number !== 'string' || !/^[A-Za-z0-9_-]{1,90}$/.test(data.order_number)) {
    throw new TypeError('Missing provider payout order reference.')
  }
  if (data.utr && (typeof data.utr !== 'string' || data.utr.length > 100)) throw new TypeError('Invalid payout UTR.')
  return Object.freeze({
    merchantOrderNumber, merchantId,
    providerOrderNumber: data.order_number,
    amountPaise, status: data.status, utr: data.utr || '',
    signatureVerified: true,
  })
}

export function validateSignedPayoutCallback(fields, { order, signingSecret }) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) ||
      Object.keys(fields).length > 30 || Object.values(fields).some(v => typeof v !== 'string')) {
    throw payoutError('Invalid payout notification.', 400)
  }
  if (!verifyGoGoPayFields(fields, signingSecret)) throw payoutError('Unverified payout notification.', 401)
  if (fields.merchantid !== order.merchantId || fields.out_trade_no !== order.merchantOrderNumber ||
      !PAYOUT_STATUSES.includes(fields.status) || parseProviderAmount(fields.total_fee) !== order.amountPaise) {
    throw payoutError('Payout notification does not match the stored payout.', 409)
  }
  if (order.providerOrderNumber && fields.order_number && fields.order_number !== order.providerOrderNumber) {
    throw payoutError('Provider payout order mismatch.', 409)
  }
  return true
}

export async function queryGoGoPayPayout(order, signingSecret, { fetchImpl = fetch } = {}) {
  const fields = {
    merchantid: order.merchantId, out_trade_no: order.merchantOrderNumber,
    timestamp: String(Math.floor(Date.now() / 1000)),
  }
  fields.sign = signGoGoPayFields(fields, signingSecret)
  const response = await fetchImpl(GOGOPAY_API_ORIGIN + GOGOPAY_PAYOUT_QUERY_PATH, {
    method: 'POST', redirect: 'error', headers: {
      'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json',
    }, body: new URLSearchParams(fields).toString(), signal: AbortSignal.timeout(9000),
  })
  if (!response.ok) throw payoutError('GoGoPay payout inquiry temporarily unavailable.', 503)
  const raw = await response.text()
  if (raw.length > 24000) throw payoutError('Unexpected provider response size.', 502)
  let result
  try { result = JSON.parse(raw) } catch { throw payoutError('Provider payout response is not JSON.', 502) }
  return interpretSignedPayoutQuery(result, {
    merchantId: order.merchantId, merchantOrderNumber: order.merchantOrderNumber,
    amountPaise: order.amountPaise, signingSecret,
  })
}

export async function createAutomaticPayout({ user, requestKey, amountPaise, beneficiary, submitFn = submitGoGoPayPayout }) {
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(requestKey)) throw payoutError('Invalid withdrawal request key.', 400)
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 100) throw payoutError('Invalid withdrawal amount.', 400)
  const { record, signingSecret } = await getGatewayMerchant({ requireEnabled: false })
  if (!payoutAvailable(record, { signingSecret })) throw payoutError('Automatic IMPS withdrawals are not enabled. Please contact support.', 503)
  if (amountPaise < record.payoutMinAmount * 100 || amountPaise > record.payoutMaxAmount * 100) {
    throw payoutError('Withdrawal amount is outside the configured IMPS payout limits.', 400)
  }
  const details = validateImpsBeneficiary(beneficiary, user.mobile)
  const encrypted = encryptGatewaySecret(JSON.stringify(details))
  const result = await withTransaction(async session => {
    const prior = await Withdrawal.findOne({ userId:user._id, requestKey }).session(session)
    if (prior) {
      if (prior.amountPaise !== amountPaise) throw payoutError('This request key has already been used for another withdrawal.')
      return { withdrawal:prior, replayed:true }
    }
    // Daily per-user cap and a single unsettled external payout reduce
    // unintended bursts even after compromised user credentials.
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
    const recent = await GatewayPayoutOrder.find({ userId:user._id, createdAt: { $gte:since } }).session(session).lean()
    const recentTotal = recent.reduce((sum, order) => sum + order.amountPaise, 0)
    if (recentTotal + amountPaise > 2500000) throw payoutError('Daily automatic withdrawal limit is ₹25,000.')
    if (await GatewayPayoutOrder.exists({ userId:user._id, status:{$in:['queued','submitting','processing','review_required']} }).session(session)) {
      throw payoutError('An earlier withdrawal is awaiting provider confirmation.')
    }
    const wallet = await walletFor(user._id, session)
    if (wallet.availablePaise < amountPaise) throw payoutError('Insufficient available wallet balance.')
    wallet.availablePaise -= amountPaise
    wallet.reservedPaise += amountPaise
    await wallet.save({ session })
    const [withdrawal] = await Withdrawal.create([{
      userId:user._id, requestKey, amountPaise,
      payoutMethod:'Bank transfer', payoutDetails:'IMPS bank ••••' + details.accountNumber.slice(-4),
      status:'pending',
    }], { session })
    await ledger(session, {
      userId:user._id, kind:'withdrawal_hold', direction:'debit', status:'reserved',
      amountPaise, referenceType:'withdrawal', referenceId:withdrawal._id,
      description:'GoGoPay IMPS withdrawal reserved',
    })
    const merchantOrderNumber = 'VGPO' + randomBytes(12).toString('hex').toUpperCase()
    const [order] = await GatewayPayoutOrder.create([{
      userId:user._id, withdrawalId:withdrawal._id, merchantId:record.merchantId,
      merchantOrderNumber, amountPaise, beneficiaryEncrypted:encrypted,
      accountLast4:details.accountNumber.slice(-4),
    }], { session })
    await audit(session, user._id, 'gateway.payout.queued', 'gatewayPayoutOrder', order._id,
      { amountPaise, merchantOrderNumber })
    return { withdrawal, order, replayed:false }
  })
  if (result.replayed) return { withdrawal: result.withdrawal, replayed: true }
  // External call is OUTSIDE the DB transaction. An unknown outcome stays
  // reserved and is queried; it is never submitted again automatically.
  await submitFn(result.order._id)
  return { withdrawal: await Withdrawal.findById(result.withdrawal._id), replayed:false }
}

export async function submitGoGoPayPayout(orderId, { fetchImpl = fetch } = {}) {
  const { record, signingSecret } = await getGatewayMerchant({ requireEnabled:false })
  if (!payoutAvailable(record, { signingSecret })) return { state:'disabled' }
  // Claim once BEFORE sending any bank transfer. Timeouts must NOT resend.
  const order = await GatewayPayoutOrder.findOneAndUpdate({
    _id:orderId, merchantId:record.merchantId, status:'queued',
  }, { $set:{status:'submitting',submittedAt:new Date()} },
  { new:true }).select('+beneficiaryEncrypted')
  if (!order) return { state:'already_submitted' }
  try {
    const beneficiary = JSON.parse(decryptGatewaySecret(order.beneficiaryEncrypted))
    const fields = prepareGoGoPayPayout({
      merchantId:order.merchantId, merchantOrderNumber:order.merchantOrderNumber,
      amountPaise:order.amountPaise, beneficiary, signingSecret,
      timestamp:String(Math.floor(Date.now()/1000)),
    })
    const response = await fetchImpl(GOGOPAY_API_ORIGIN + GOGOPAY_PAYOUT_CREATE_PATH, {
      method:'POST',redirect:'error',headers:{
        'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json',
      },body:new URLSearchParams(fields).toString(), signal:AbortSignal.timeout(15000),
    })
    const raw = await response.text()
    if (raw.length > 24000 || !response.ok) throw payoutError('GoGoPay payout response unavailable.',503)
    let data
    try { data=JSON.parse(raw) } catch { throw payoutError('GoGoPay payout response was invalid.',503) }
    if (Number(data.code) !== 0 || !data.data || !['payout_ing','payout_success'].includes(data.data.result)) {
      // A provider error can still mean an order was created, especially
      // duplicate merchant order / timeout. Query it; do not auto refund.
      throw payoutError('GoGoPay did not confirm payout creation. Verify the merchant order.',503)
    }
    await GatewayPayoutOrder.updateOne({ _id:order._id,status:'submitting' }, {
      $set:{ status:'processing', providerStatus:data.data.result,
        // The unsigned creation response cannot establish the provider order identity.
        // Only a signed query may bind providerOrderNumber.
      },
    })
    // Success of order placement is NOT success of the bank transfer.
    return { state:'processing', merchantOrderNumber:order.merchantOrderNumber }
  } catch (error) {
    await GatewayPayoutOrder.updateOne({ _id:order._id, status:'submitting' }, {
      $set:{ failureCode:'SUBMISSION_UNCERTAIN' },
    })
    // Never leak account numbers or signing material to logs.
    console.warn('[gogopay] IMPS payout requires signed query:',order.merchantOrderNumber,orderError(error))
    return { state:'verification_required',merchantOrderNumber:order.merchantOrderNumber }
  }
}

export async function applyVerifiedPayoutSettlement(orderId, report) {
  return withTransaction(async session => {
    const current = await GatewayPayoutOrder.findById(orderId).session(session)
    if (!current || report.signatureVerified !== true ||
        current.merchantId !== report.merchantId ||
        current.merchantOrderNumber !== report.merchantOrderNumber ||
        current.amountPaise !== report.amountPaise ||
        (current.providerOrderNumber && current.providerOrderNumber !== report.providerOrderNumber) ||
        !report.providerOrderNumber) throw payoutError('Signed payout inquiry does not match the stored order.')
    if (current.status === 'queued') throw payoutError('Payout was never submitted to GoGoPay; settlement cannot proceed.')
    if (current.status === 'review_required') return { state:'review_required',changed:false }
    if (['paid','failed'].includes(current.status)) {
      if ((current.status === 'paid' && report.status !== 'payout_fail') ||
          (current.status === 'failed' && report.status === 'payout_fail')) {
        return { state:current.status,changed:false }
      }
      // Conflicting late reversals are explicitly held for human review;
      // never silently refund a payout already marked paid.
      current.status='review_required'
      current.providerStatus=report.status
      await current.save({session})
      await GatewayConfiguration.updateOne({key:'gogopay',merchantId:current.merchantId},{$set:{payoutEnabled:false}},{session})
      await audit(session,current.userId,'gateway.payout.conflict','gatewayPayoutOrder',current._id,{providerStatus:report.status})
      return {state:'review_required',changed:true}
    }
    if (report.status === 'payout_ing') {
      await GatewayPayoutOrder.updateOne({_id:current._id},{$set:{
        status:'processing',queriedAt:new Date(),providerStatus:report.status,
        providerOrderNumber:report.providerOrderNumber,
      }},{session})
      return {state:'processing',changed:false}
    }
    const withdrawal = await Withdrawal.findById(current.withdrawalId).session(session)
    if (!withdrawal || withdrawal.userId.toString() !== current.userId.toString() ||
        withdrawal.amountPaise !== current.amountPaise || withdrawal.status !== 'pending') {
      throw payoutError('Withdrawal record mismatch; settlement stopped.')
    }
    const wallet=await walletFor(current.userId,session)
    if (wallet.reservedPaise < current.amountPaise) throw payoutError('Reserved funds mismatch; payout settlement stopped.')
    wallet.reservedPaise -= current.amountPaise
    const success=report.status==='payout_success'
    if (!success) wallet.availablePaise += current.amountPaise
    await wallet.save({session})
    withdrawal.status=success?'paid':'rejected'
    withdrawal.reviewedAt=new Date()
    withdrawal.reviewNote=success?'GoGoPay signed IMPS payout confirmed':'GoGoPay signed IMPS payout failure confirmed'
    withdrawal.payoutReference=report.providerOrderNumber
    withdrawal.payoutUtr=report.utr || ''
    await withdrawal.save({session})
    // Close the original debit on either terminal outcome. A verified failure
    // posts an equal compensating credit, preserving the ledger's net balance.
    const hold = await LedgerEntry.updateOne({
      referenceType:'withdrawal',referenceId:withdrawal._id,kind:'withdrawal_hold',status:'reserved',
      amountPaise:current.amountPaise,userId:current.userId,
    },{$set:{status:'posted'}},{session})
    if (hold.modifiedCount !== 1) throw payoutError('Withdrawal ledger hold mismatch; settlement stopped.')
    if (!success) {
      await ledger(session,{
        userId:current.userId,kind:'withdrawal_refund',direction:'credit',amountPaise:current.amountPaise,
        referenceType:'withdrawal',referenceId:withdrawal._id,description:'Verified failed IMPS payout refunded',
      })
    }
    current.status=success?'paid':'failed'
    current.providerStatus=report.status
    current.providerOrderNumber=report.providerOrderNumber
    current.utr=report.utr || ''
    current.settledAt=new Date()
    current.queriedAt=new Date()
    await current.save({session})
    await audit(session,current.userId,success?'gateway.payout.paid':'gateway.payout.failed',
      'gatewayPayoutOrder',current._id,{
        merchantOrderNumber:current.merchantOrderNumber,amountPaise:current.amountPaise,utr:current.utr,
      })
    return { state:current.status,changed:true }
  })
}

export async function reconcileGoGoPayPayout(order,{ signedQuery=queryGoGoPayPayout }={}) {
  const { record,signingSecret }=await getGatewayMerchant({requireEnabled:false})
  if (order.merchantId!==record.merchantId) throw payoutError('Payout belongs to another merchant.')
  const report=await signedQuery(order,signingSecret)
  return applyVerifiedPayoutSettlement(order._id,report)
}

export async function handleGoGoPayPayoutCallback(fields) {
  if (!fields || typeof fields.out_trade_no!=='string') throw payoutError('Payout order reference missing.',400)
  const order=await GatewayPayoutOrder.findOne({merchantOrderNumber:fields.out_trade_no})
  if (!order) throw payoutError('Unknown payout order.',404)
  const {record,signingSecret}=await getGatewayMerchant({requireEnabled:false})
  if (order.merchantId!==record.merchantId) throw payoutError('Merchant mismatch.',409)
  validateSignedPayoutCallback(fields,{order,signingSecret})
  await GatewayPayoutOrder.updateOne({_id:order._id},{$set:{callbackVerifiedAt:new Date()}})
  // Never settle on callback alone; signed /payout/query is authoritative.
  return reconcileGoGoPayPayout(order)
}

export async function reconcilePendingGoGoPayPayouts({limit=10}={}) {
  const {record,signingSecret}=await getGatewayMerchant({requireEnabled:false})
  const earlier=new Date(Date.now()-60_000)
  const stale=new Date(Date.now()-15*60_000)
  // Queued orders have never been claimed or sent. Resume only those when
  // payout automation is still explicitly active. Submitted orders are
  // NEVER resent after crashes/timeouts; those only receive signed queries.
  if (payoutAvailable(record,{signingSecret})) {
    const notSent=await GatewayPayoutOrder.find({
      merchantId:record.merchantId,status:'queued',createdAt:{$lte:earlier},
    }).sort({createdAt:1}).limit(3).select('_id').lean()
    for(const unsent of notSent) await submitGoGoPayPayout(unsent._id)
  }
  const due=await GatewayPayoutOrder.find({
    merchantId:record.merchantId,status:{$in:['submitting','processing']},
    submittedAt:{$lte:earlier},
    $or:[{queriedAt:null},{queriedAt:{$lte:stale}}],
  }).sort({queriedAt:1}).limit(Math.min(25,limit)).lean()
  let completed=0
  for(const order of due){
    try {
      await reconcileGoGoPayPayout(order)
      completed++
    } catch (error) {
      await GatewayPayoutOrder.updateOne({_id:order._id,status:{$in:['submitting','processing']}},
        {$set:{queriedAt:new Date()}})
      console.warn('[gogopay] IMPS payout query pending:',order.merchantOrderNumber,orderError(error))
    }
  }
  return completed
}
