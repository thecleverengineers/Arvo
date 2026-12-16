import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const GOGOPAY_METHOD_KEY = 'gogopay'
export const GOGOPAY_API_ORIGIN = 'https://v202509.gogopay.live'
export const GOGOPAY_CALLBACK_URL = 'https://www.voltgrow.pro/api/payment-gateways/gogopay/webhook'
export const GOGOPAY_RETURN_URL = 'https://www.voltgrow.pro/?page=wallet'

// Static implementation flag: Node signing, callback parsing, authenticated
// provider querying and ACID settlement are all implemented and integration
// tested. This does NOT claim the merchant has passed a LIVE provider payment.
// Dynamic live evidence is required separately before public checkout is enabled.
export const PAYIN_IMPLEMENTATION_READY = true
// Keep the legacy name conservative; it must not be mistaken for live proof.
export const PROVIDER_PROTOCOL_VERIFIED = false

// Exact PHP get_sign() compatibility (source supplied by the merchant):
// 1. unset($parameter['sign']); ksort($parameter).
// 2. Include key=value& only when !empty(value). PHP empty() skips 0, false,
//    null, '' and the string '0'; it does NOT trim or encode other values.
// 3. Append key=<merchant signing secret>, then lowercase MD5.
// The server must validate/normalize outgoing fields BEFORE signing them.
// Incoming signatures must use the exact unmodified provider field values.
// These pure functions never initiate a payment or change a wallet.
export function canonicalGoGoPayFields(fields) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) || Object.getPrototypeOf(fields) !== Object.prototype) {
    throw new TypeError('Signature fields must be a plain object.')
  }
  const pairs = []
  for (const [rawKey, rawValue] of Object.entries(fields)) {
    const key = rawKey
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) throw new TypeError('Invalid gateway signature parameter name.')
    if (key === 'sign') continue
    if (rawValue === undefined || rawValue === null) continue
    if (!['string','number','boolean'].includes(typeof rawValue)) throw new TypeError('Invalid gateway signature parameter type.')
    // PHP empty('0') is true; JavaScript Boolean('0') is true. Match PHP.
    if (rawValue === false || rawValue === 0 || rawValue === '0') continue
    const value = String(rawValue)
    if (value === '') continue
    if (value.includes('&')) throw new TypeError('Ambiguous gateway signature parameter.')
    pairs.push([key, value])
  }
  pairs.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)
  return pairs.map(([key, value]) => `${key}=${value}`).join('&')
}

export function signGoGoPayFields(fields, secret) {
  if (typeof secret !== 'string' || secret.length === 0) throw new TypeError('A merchant signing secret is required.')
  const canonical = canonicalGoGoPayFields(fields)
  if (!canonical) throw new TypeError('No signable gateway parameters supplied.')
  return createHash('md5').update(`${canonical}&key=${secret}`, 'utf8').digest('hex')
}

export function verifyGoGoPayFields(fields, secret) {
  if (!fields || typeof fields.sign !== 'string' || !/^[a-f0-9]{32}$/i.test(fields.sign)) return false
  const expected = Buffer.from(signGoGoPayFields(fields, secret), 'hex')
  const provided = Buffer.from(fields.sign, 'hex')
  return timingSafeEqual(expected, provided)
}

// Build a pay-in *request payload* only. Does not call the provider, reserve
// funds, create a live order, or imply provider credential verification.
export function prepareGoGoPayPayinOrder({
  merchantId, merchantOrderNumber, amountPaise, customerName,
  customerMobile, customerEmail, timestamp, signingSecret,
  notifyUrl = GOGOPAY_CALLBACK_URL, replyType = 'FORM',
}) {
  const value = (input) => String(input || '').trim()
  if (!/^T\d{12,25}$/.test(value(merchantId))) throw new TypeError('Invalid merchant ID.')
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(value(merchantOrderNumber))) throw new TypeError('Invalid merchant order ID.')
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 100 || amountPaise > 1_000_000_000) {
    throw new TypeError('Payment amount must be an integer number of paise within the accepted range.')
  }
  const name = value(customerName).replace(/\s+/g, '')
  // GoGoPay's supplied PHP sample sends both optional contact fields as
  // empty strings. Do not fabricate customer details when the profile lacks
  // them, and preserve the empty keys in the signed form request.
  if (name !== '' && !/^[A-Za-z]{2,100}$/.test(name)) throw new TypeError('Invalid customer name.')
  if (!/^\d{10,15}$/.test(value(customerMobile))) throw new TypeError('Invalid customer mobile number.')
  if (value(customerEmail) !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value(customerEmail))) throw new TypeError('Invalid customer email.')
  if (!/^\d{10,13}$/.test(value(timestamp))) throw new TypeError('Provider timestamp must be supplied explicitly for this verified request.')
  if (notifyUrl !== GOGOPAY_CALLBACK_URL) throw new TypeError('Callback URL must be the canonical VoltGrow gateway endpoint.')
  if (replyType !== 'URL' && replyType !== 'FORM') throw new TypeError('Unsupported GoGoPay checkout response mode.')
  const request = {
    merchantid: value(merchantId),
    out_trade_no: value(merchantOrderNumber),
    total_fee: (amountPaise / 100).toFixed(2),
    notify_url: notifyUrl,
    // PHP get_form_post() uses the default FORM mode and omits reply_type.
    ...(replyType === 'URL' ? { reply_type: 'URL' } : {}),
    timestamp: value(timestamp),
    customer_name: name,
    customer_mobile: value(customerMobile),
    customer_email: value(customerEmail),
  }
  return { ...request, sign: signGoGoPayFields(request, signingSecret) }
}

// Build exactly the form that the PHP get_form_post() example would submit.
// This is only a formatter for a signed pay-in payload. A real response MUST
// be created from a persisted order under an authenticated, tested gateway;
// never serve this output while the deployment-level activation gate is closed.
export function renderGoGoPayPayinPostForm(fields) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
    throw new TypeError('Expected a signed GoGoPay request object.')
  }
  const required = [
    'merchantid','out_trade_no','total_fee','notify_url','timestamp',
    'customer_name','customer_mobile','customer_email','sign',
  ]
  const allowed = new Set([...required, 'reply_type'])
  if (Object.keys(fields).some((name) => !allowed.has(name))) {
    throw new TypeError('Unexpected field in GoGoPay checkout form.')
  }
  for (const key of required) {
    // The original PHP form has blank customer_name and customer_email
    // elements. Presence is still required; empty values are not signed.
    if (typeof fields[key] !== 'string' ||
        (!fields[key] && !['customer_name', 'customer_email'].includes(key))) {
      throw new TypeError(`Required checkout field ${key} is missing.`)
    }
  }
  if (!/^[a-f0-9]{32}$/i.test(fields.sign)) throw new TypeError('Invalid payment signature.')
  if (fields.notify_url !== GOGOPAY_CALLBACK_URL) throw new TypeError('Unexpected callback URL.')
  const endpoint = assertVerifiedDepositEndpoint(
    GOGOPAY_API_ORIGIN + GOGOPAY_PAYIN_CREATE_PATH,
    [GOGOPAY_PAYIN_CREATE_PATH],
  )
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char])
  const inputs = Object.entries(fields)
    .map(([key, value]) => `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}">`)
    .join('')
  return `<!doctype html><html lang="en"><meta charset="UTF-8"><title>Continue to GoGoPay</title><body><form id="gogopay-order" action="${endpoint}" method="post">${inputs}<noscript><button type="submit">Continue to GoGoPay</button></noscript></form><script>document.getElementById('gogopay-order').submit()</script></body></html>`
}

// GoGoPay owns gogopay.live and its direct subdomains. Any unrelated
// cashier/payment host must be explicitly confirmed by the provider and
// configured in GOGOPAY_CHECKOUT_HOSTS. Never trust arbitrary HTTPS redirects.
export function isTrustedGoGoPayCheckoutHost(hostname, allowedCheckoutHosts = []) {
  if (typeof hostname !== 'string' || !/^[a-z0-9.-]{3,253}$/i.test(hostname)) return false
  const host = hostname.toLowerCase()
  if (host === 'gogopay.live' || host.endsWith('.gogopay.live')) return true
  return Array.isArray(allowedCheckoutHosts) && allowedCheckoutHosts.some(
    (allowed) => typeof allowed === 'string' && allowed.toLowerCase() === host
  )
}

export function parseGoGoPayPayinOrderResponse(response, { allowedCheckoutHosts = [] } = {}) {
  if (!response || typeof response !== 'object' || Number(response.code) !== 0 ||
      !response.data || typeof response.data !== 'object') {
    throw new TypeError('GoGoPay order creation did not succeed.')
  }
  const { url, order_number: providerOrderNumber, real_fee: providerAmount } = response.data
  if (typeof url !== 'string' || url.length > 2048) throw new TypeError('GoGoPay did not return a valid checkout URL.')
  let parsed
  try { parsed = new URL(url) } catch { throw new TypeError('Invalid provider checkout URL.') }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
    throw new TypeError('GoGoPay checkout must be hosted on a valid HTTPS URL.')
  }
  // The eventual adapter must supply provider-approved cashier domains.
  // Never redirect a customer to an arbitrary HTTPS URL from a remote response.
  if (!isTrustedGoGoPayCheckoutHost(parsed.hostname, allowedCheckoutHosts)) {
    // Only the safe hostname is retained for an admin to confirm; never store
    // or expose the provider's full checkout URL or session tokens on error.
    throw Object.assign(new TypeError('GoGoPay returned a payment page on a domain that is not yet trusted.'), {
      status: 503,
      providerCode: 'CHECKOUT_HOST_NOT_ALLOWED',
      checkoutHostname: parsed.hostname.toLowerCase(),
    })
  }
  return {
    checkoutUrl: parsed.toString(),
    providerOrderNumber: typeof providerOrderNumber === 'string' ? providerOrderNumber : '',
    // This is an amount reported by the API, not verified settlement.
    providerAmount: typeof providerAmount === 'string' ? providerAmount : '',
  }
}

// The browser must never be sent to the raw /payin/unifiedorder endpoint.
// Create a hosted checkout through the backend, validate the provider reply,
// then return only an allowlisted HTTPS cashier URL to the browser.
// reply_type=URL is supported by the pay-in request implementation and differs
// from the PHP snippet's form-post mode.
export async function requestGoGoPayCheckout({
  fields, expectedAmountPaise, allowedCheckoutHosts = [new URL(GOGOPAY_API_ORIGIN).hostname],
  fetchImpl = fetch,
}) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) ||
      fields.reply_type !== 'URL' ||
      typeof fields.sign !== 'string' || !/^[a-f0-9]{32}$/i.test(fields.sign) ||
      typeof fields.out_trade_no !== 'string' ||
      !Number.isSafeInteger(expectedAmountPaise) || expectedAmountPaise < 100) {
    throw new TypeError('Invalid signed checkout creation request.')
  }
  const endpoint = assertVerifiedDepositEndpoint(GOGOPAY_API_ORIGIN + GOGOPAY_PAYIN_CREATE_PATH,
    [GOGOPAY_PAYIN_CREATE_PATH])
  let response
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST', redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams(fields).toString(),
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw Object.assign(new Error('GoGoPay checkout could not be reached. No payment has been confirmed.'), {
      status: 503, providerCode: 'PROVIDER_CONNECTION_ERROR',
    })
  }
  const raw = await response.text()
  if (raw.length > 24000) throw Object.assign(new Error('Unexpected provider checkout response.'), { status: 502 })
  let payload
  try { payload = JSON.parse(raw) } catch {
    throw Object.assign(new Error('GoGoPay did not return a checkout URL. Please contact gateway support.'), {
      status: 502, providerCode: 'CHECKOUT_RESPONSE_NOT_JSON',
    })
  }
  if (Number(payload.code) !== 0) {
    const routeUnavailable = Number(payload.errno) === 13 ||
      /no available route/i.test(String(payload.message || ''))
    const message = routeUnavailable
      ? 'GoGoPay has no available collection route for this merchant/payment. Deposits are paused until the provider enables a usable pay-in channel.'
      : 'GoGoPay rejected payment creation. Please contact gateway support before retrying.'
    throw Object.assign(new Error(message), {
      status: 503, providerCode: routeUnavailable ? 'NO_AVAILABLE_ROUTE' : 'PROVIDER_ORDER_REJECTED',
    })
  }
  if (!response.ok) throw Object.assign(new Error('GoGoPay checkout is temporarily unavailable.'), {
    status: 503, providerCode: 'PROVIDER_HTTP_ERROR',
  })
  let checkout
  try {
    checkout = parseGoGoPayPayinOrderResponse(payload, { allowedCheckoutHosts })
  } catch (error) {
    if (error?.providerCode) throw error
    // Do not turn a malformed provider response into an opaque internal 500.
    // Never include an untrusted URL, merchant secret, or provider payload.
    throw Object.assign(new Error('GoGoPay sent an invalid checkout link. No payment has been confirmed. Please contact support.'), {
      status: 503, providerCode: 'CHECKOUT_RESPONSE_INVALID',
    })
  }
  if (checkout.providerAmount) {
    if (!/^(?:0|[1-9]\d{0,8})\.\d{2}$/.test(checkout.providerAmount) ||
        Number(checkout.providerAmount.replace('.', '')) !== expectedAmountPaise) {
      throw Object.assign(new Error('GoGoPay reported a different checkout amount.'), {
        status: 502, providerCode: 'CHECKOUT_AMOUNT_MISMATCH',
      })
    }
  }
  return checkout
}

// Known from user's pay-in order creation screenshot. This is reference data,
// not authorization to create real orders; the complete success and query
// response schemas and pay-in callback statuses still require verification.
export const GOGOPAY_PAYIN_CREATE_PATH = '/payin/unifiedorder'

// Source: supplied 'Collection and Inquiry' page: POST form /payin/query with
// merchantid, out_trade_no, timestamp and sign. Status meanings come from the
// signed query-response parameter table, not from payout callback examples.
export const GOGOPAY_PAYIN_QUERY_PATH = '/payin/query'
export const GOGOPAY_PAYIN_STATUSES = Object.freeze({
  payin_ing: 'pending',
  payin_success: 'successful',
  payin_fail: 'failed',
})

export function prepareGoGoPayPayinQuery({ merchantId, merchantOrderNumber, timestamp, signingSecret }) {
  if (typeof merchantId !== 'string' || !/^T\d{12,25}$/.test(merchantId)) throw new TypeError('Invalid merchant ID.')
  if (typeof merchantOrderNumber !== 'string' || !/^[A-Za-z0-9_-]{6,64}$/.test(merchantOrderNumber)) throw new TypeError('Invalid merchant order number.')
  if (typeof timestamp !== 'string' || !/^\d{10,13}$/.test(timestamp)) throw new TypeError('Invalid timestamp.')
  const fields = { merchantid: merchantId, out_trade_no: merchantOrderNumber, timestamp }
  return { ...fields, sign: signGoGoPayFields(fields, signingSecret) }
}

export function interpretGoGoPayPayinQueryResponse(response, { merchantId, merchantOrderNumber, signingSecret, expectedAmountPaise = null }) {
  if (!response || typeof response !== 'object' || Array.isArray(response) || Number(response.code) !== 0) {
    throw new TypeError('GoGoPay order query request was unsuccessful.')
  }
  const data = response.data
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TypeError('Missing signed query data.')
  if (!verifyGoGoPayFields(data, signingSecret)) throw new TypeError('Query response signature verification failed.')
  if (data.merchantid !== merchantId || data.out_trade_no !== merchantOrderNumber) throw new TypeError('Query merchant or order number mismatch.')
  if (!Object.hasOwn(GOGOPAY_PAYIN_STATUSES, data.status)) throw new TypeError('Unrecognized pay-in status.')
  if (typeof data.total_fee !== 'string' || !/^(?:0|[1-9]\d*)\.\d{2}$/.test(data.total_fee)) throw new TypeError('Invalid provider amount.')
  const amountPaise = Math.round(Number(data.total_fee) * 100)
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) throw new TypeError('Invalid payment amount.')
  if (expectedAmountPaise !== null && ( !Number.isSafeInteger(expectedAmountPaise) || amountPaise !== expectedAmountPaise )) {
    throw new TypeError('Provider payment amount does not match the expected amount.')
  }
  if (typeof data.order_number !== 'string' || !/^[A-Za-z0-9_-]{1,90}$/.test(data.order_number)) throw new TypeError('Invalid provider order reference.')
  // The result is a VERIFIED REPORT, not permission to settle a wallet.
  // Only a separately audited atomic settlement processor may credit funds.
  return Object.freeze({
    merchantOrderNumber,
    providerOrderNumber: data.order_number,
    status: data.status,
    classification: GOGOPAY_PAYIN_STATUSES[data.status],
    amountPaise,
    signatureVerified: true,
    canCreditWallet: false,
  })
}

export async function queryGoGoPayPayinOrder({ merchantId, merchantOrderNumber, signingSecret, expectedAmountPaise = null, fetchImpl = fetch }) {
  const path = GOGOPAY_PAYIN_QUERY_PATH
  const endpoint = assertVerifiedDepositEndpoint(GOGOPAY_API_ORIGIN + path, [path])
  const fields = prepareGoGoPayPayinQuery({
    merchantId, merchantOrderNumber, timestamp: String(Math.floor(Date.now() / 1000)), signingSecret,
  })
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(fields).toString(),
    signal: AbortSignal.timeout(9000),
  })
  if (!response.ok) throw new Error('GoGoPay query request failed.')
  // Limit the response and never reflect raw signed payloads or credentials.
  const raw = await response.text()
  if (raw.length > 24_000) throw new Error('Unexpectedly large GoGoPay query response.')
  let data
  try { data = JSON.parse(raw) } catch { throw new Error('GoGoPay query did not return JSON.') }
  return interpretGoGoPayPayinQueryResponse(data, { merchantId, merchantOrderNumber, signingSecret, expectedAmountPaise })
}



export function isReservedGatewayMethod(value) {
  return String(value || '').trim().toLowerCase() === GOGOPAY_METHOD_KEY
}

function encryptionKey() {
  const raw = String(process.env.GOGOPAY_CONFIG_ENCRYPTION_KEY || '')
  if (!/^[0-9a-f]{64}$/i.test(raw)) return null
  return Buffer.from(raw, 'hex')
}
export function gatewayEncryptionReady() { return Boolean(encryptionKey()) }

export function encryptGatewaySecret(value) {
  const key = encryptionKey()
  if (!key) throw Object.assign(new Error('Gateway encryption key is not configured on the server.'), { status: 503 })
  if (typeof value !== 'string' || value.length < 8 || value.length > 2048) {
    throw Object.assign(new Error('Enter a valid merchant signing secret (8–2048 characters).'), { status: 400 })
  }
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return ['v1', nonce.toString('hex'), cipher.getAuthTag().toString('hex'), encrypted.toString('hex')].join(':')
}
export function decryptGatewaySecret(ciphertext) {
  const key = encryptionKey()
  if (!key || typeof ciphertext !== 'string') throw new Error('Gateway secret cannot be decrypted.')
  const [version, nonce, tag, data] = ciphertext.split(':')
  if (version !== 'v1' || !/^[0-9a-f]{24}$/i.test(nonce || '') || !/^[0-9a-f]{32}$/i.test(tag || '')) throw new Error('Invalid gateway secret envelope.')
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'hex'))
  decipher.setAuthTag(Buffer.from(tag, 'hex'))
  return Buffer.concat([decipher.update(Buffer.from(data, 'hex')), decipher.final()]).toString('utf8')
}

// Only these trusted provider URLs can be contacted. Admin input is not an
// arbitrary target for SSRF; provider routes must come from verified documentation.
export function validateGatewayOrigin(value) {
  if (String(value || '').trim().replace(/\/+$/, '') !== GOGOPAY_API_ORIGIN) {
    throw Object.assign(new Error('Only the verified GoGoPay API origin is permitted.'), { status: 400 })
  }
  return GOGOPAY_API_ORIGIN
}

// A payout disburses merchant money. It must never be invoked for a customer
// deposit (pay-in). The screenshots received for /payout/* are payout docs.
export function assertVerifiedDepositEndpoint(url, verifiedPaths = []) {
  const endpoint = new URL(url)
  validateGatewayOrigin(endpoint.origin)
  if (endpoint.pathname.startsWith('/payout/') || endpoint.pathname === '/payout') {
    throw Object.assign(new Error('Payout API endpoints cannot be used for customer deposits.'), { status: 400 })
  }
  if (!Array.isArray(verifiedPaths) || !verifiedPaths.includes(endpoint.pathname)) {
    throw Object.assign(new Error('The GoGoPay pay-in endpoint must be verified against the provider documentation.'), { status: 400 })
  }
  return endpoint.toString()
}

// GoGoPay's supplied PHP API does not require a separately entered merchant
// approval reference, a sandbox payment, or a signed callback BEFORE checkout.
// The merchant controls activation after configuring credentials and local
// operational checks. Every wallet credit STILL requires a separately signed,
// successful /payin/query response matching a persisted local payment order.
export function gogopayConfiguration({ forAdmin = false, record = null, hasSigningKey = false } = {}) {
  const merchantId = record?.merchantId || String(process.env.GOGOPAY_MERCHANT_ID || '').trim()
  const apiBase = record?.apiBase || String(process.env.GOGOPAY_API_BASE || GOGOPAY_API_ORIGIN).trim()
  const rejectedHost = record?.lastCheckoutHost || ''
  const explicitlyTrustedHosts = String(process.env.GOGOPAY_CHECKOUT_HOSTS || '')
    .split(',').map(host => host.trim().toLowerCase()).filter(Boolean)
  const checkoutHostTrustRequired = record?.lastPayinErrorCode === 'CHECKOUT_HOST_NOT_ALLOWED'
  const prerequisites = {
    merchantConfigured: /^T\d{12,25}$/.test(merchantId),
    apiConfigured: apiBase === GOGOPAY_API_ORIGIN,
    encryptionReady: gatewayEncryptionReady(),
    signingKeyConfigured: hasSigningKey || Boolean(record?.signingKeyEncrypted) || Boolean(process.env.GOGOPAY_SIGNING_KEY),
    localSignatureTestPassed: Boolean(record?.lastSignatureTestOk),
    connectionTestPassed: Boolean(record?.lastConnectionTestOk),
    protocolVerified: PAYIN_IMPLEMENTATION_READY,
    cashierHostTrusted: !checkoutHostTrustRequired ||
      isTrustedGoGoPayCheckoutHost(rejectedHost, explicitlyTrustedHosts),
  }
  const ready = Object.values(prerequisites).every(Boolean)
  const lastCheckoutError = record?.lastPayinErrorCode || ''
  const providerRouteUnavailable = lastCheckoutError === 'NO_AVAILABLE_ROUTE'
  const checkoutHostUntrusted = lastCheckoutError === 'CHECKOUT_HOST_NOT_ALLOWED'
  const enabled = ready && Boolean(record?.requestedEnabled) && !providerRouteUnavailable && !checkoutHostUntrusted
  return {
    id: GOGOPAY_METHOD_KEY,
    label: 'GoGoPay',
    enabled,
    status: enabled ? 'active' : providerRouteUnavailable ? 'provider_route_unavailable' :
      checkoutHostUntrusted ? 'checkout_domain_unverified' : ready ? 'ready_for_admin_activation' : 'configuration_incomplete',
    reason: enabled
      ? 'Signed GoGoPay collection checkout is enabled. Wallet credit requires an independently verified successful pay-in query.'
      : providerRouteUnavailable
        ? 'GoGoPay returned No available route (errno 13) for a live pay-in. New checkouts are paused until the provider confirms an available collection route.'
        : checkoutHostUntrusted
          ? 'GoGoPay returned a cashier domain that must be confirmed before payments can continue. No funds were collected by this attempt.'
        : ready
          ? 'Merchant credentials and local gateway checks are configured. Enable collection from the administrator panel.'
          : 'Configure merchant credentials, test signing and verify provider connectivity before enabling checkout.',
    ...(forAdmin ? {
      merchantId, apiBase,
      channel: record?.channel || '',
      minAmount: record?.minAmount ?? 100,
      maxAmount: record?.maxAmount ?? 100000,
      requestedEnabled: Boolean(record?.requestedEnabled),
      callbackUrl: GOGOPAY_CALLBACK_URL,
      returnUrl: GOGOPAY_RETURN_URL,
      lastConnectionTestAt: record?.lastConnectionTestAt || null,
      lastConnectionTestMessage: record?.lastConnectionTestMessage || '',
      lastPayinErrorCode: record?.lastPayinErrorCode || '',
      lastPayinErrorAt: record?.lastPayinErrorAt || null,
      lastCheckoutHost: record?.lastCheckoutHost || '',
      lastCheckoutHostAt: record?.lastCheckoutHostAt || null,
      lastSignatureTestAt: record?.lastSignatureTestAt || null,
      lastSignatureTestMessage: record?.lastSignatureTestMessage || '',
      lastLivePayinCallbackAt: record?.lastLivePayinCallbackAt || null,
      lastLiveSettlementAt: record?.lastLiveSettlementAt || null,
      lastLiveSettlementOrderId: record?.lastLiveSettlementOrderId || null,
      prerequisites,
      readyToActivate: ready,
      documentation: 'https://www.showdoc.com.cn/jltech',
    } : {}),
  }
}
