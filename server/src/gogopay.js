import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const GOGOPAY_METHOD_KEY = 'gogopay'
export const GOGOPAY_API_ORIGIN = 'https://v202509.gogopay.live'
export const GOGOPAY_CALLBACK_URL = 'https://www.voltgrow.pro/api/payment-gateways/gogopay/webhook'
export const GOGOPAY_RETURN_URL = 'https://www.voltgrow.pro/?page=wallet'

// This constant must only become true after audited provider order signing,
// authenticated callback verification, status reconciliation and settlement.
// Do not make it switchable via a database field or environment variable.
export const PROVIDER_PROTOCOL_VERIFIED = false

// Documented GoGoPay MD5 signature format (Signature Algorithm screenshot):
// 1. Trim each key/value and drop empty values and the 'sign' field.
// 2. Sort parameter names by ascending ASCII (JS lexical order for ASCII keys).
// 3. Join as key1=value1&key2=value2, append &key=<merchant secret>.
// 4. Compute UTF-8 MD5, return lowercase hexadecimal.
// No real payment is initiated by any of these pure functions.
export function canonicalGoGoPayFields(fields) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) || Object.getPrototypeOf(fields) !== Object.prototype) {
    throw new TypeError('Signature fields must be a plain object.')
  }
  const pairs = []
  for (const [rawKey, rawValue] of Object.entries(fields)) {
    const key = rawKey.trim()
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) throw new TypeError('Invalid gateway signature parameter name.')
    if (key === 'sign') continue
    if (rawValue === undefined || rawValue === null) continue
    if (!['string','number','boolean'].includes(typeof rawValue)) throw new TypeError('Invalid gateway signature parameter type.')
    const value = String(rawValue).trim()
    if (!value) continue
    if (key.includes('&') || value.includes('&')) throw new TypeError('Ambiguous gateway signature parameter.')
    pairs.push([key, value])
  }
  pairs.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)
  return pairs.map(([key, value]) => `${key}=${value}`).join('&')
}

export function signGoGoPayFields(fields, secret) {
  if (typeof secret !== 'string' || !secret.trim()) throw new TypeError('A merchant signing secret is required.')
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
  notifyUrl = GOGOPAY_CALLBACK_URL, replyType = 'URL',
}) {
  const value = (input) => String(input || '').trim()
  if (!/^T\d{12,25}$/.test(value(merchantId))) throw new TypeError('Invalid merchant ID.')
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(value(merchantOrderNumber))) throw new TypeError('Invalid merchant order ID.')
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 100 || amountPaise > 1_000_000_000) {
    throw new TypeError('Payment amount must be an integer number of paise within the accepted range.')
  }
  const name = value(customerName).replace(/\s+/g, '')
  if (!/^[A-Za-z]{2,100}$/.test(name)) throw new TypeError('Provider requires an English-letter customer name.')
  if (!/^\d{10,15}$/.test(value(customerMobile))) throw new TypeError('Invalid customer mobile number.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value(customerEmail))) throw new TypeError('Invalid customer email.')
  if (!/^\d{10,13}$/.test(value(timestamp))) throw new TypeError('Provider timestamp must be supplied explicitly for this verified request.')
  if (notifyUrl !== GOGOPAY_CALLBACK_URL) throw new TypeError('Callback URL must be the canonical VoltGrow gateway endpoint.')
  if (replyType !== 'URL') throw new TypeError('The hosted URL response mode is required.')
  const request = {
    merchantid: value(merchantId),
    out_trade_no: value(merchantOrderNumber),
    total_fee: (amountPaise / 100).toFixed(2),
    notify_url: notifyUrl,
    reply_type: replyType,
    timestamp: value(timestamp),
    customer_name: name,
    customer_mobile: value(customerMobile),
    customer_email: value(customerEmail),
  }
  return { ...request, sign: signGoGoPayFields(request, signingSecret) }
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
  if (!Array.isArray(allowedCheckoutHosts) || !allowedCheckoutHosts.includes(parsed.hostname.toLowerCase())) {
    throw new TypeError('Checkout host is not on the provider-approved allowlist.')
  }
  return {
    checkoutUrl: parsed.toString(),
    providerOrderNumber: typeof providerOrderNumber === 'string' ? providerOrderNumber : '',
    // This is an amount reported by the API, not verified settlement.
    providerAmount: typeof providerAmount === 'string' ? providerAmount : '',
  }
}

// Known from user's pay-in order creation screenshot. This is reference data,
// not authorization to create real orders; the complete success and query
// response schemas and pay-in callback statuses still require verification.
export const GOGOPAY_PAYIN_CREATE_PATH = '/payin/unifiedorder'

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

export function gogopayConfiguration({ forAdmin = false, record = null, hasSigningKey = false } = {}) {
  const merchantId = record?.merchantId || String(process.env.GOGOPAY_MERCHANT_ID || '').trim()
  const apiBase = record?.apiBase || String(process.env.GOGOPAY_API_BASE || GOGOPAY_API_ORIGIN).trim()
  const merchantConfigured = /^T\d{12,25}$/.test(merchantId)
  const apiConfigured = apiBase === GOGOPAY_API_ORIGIN
  const signingKeyConfigured = hasSigningKey || Boolean(process.env.GOGOPAY_SIGNING_KEY)
  const prerequisites = {
    merchantConfigured,
    apiConfigured,
    encryptionReady: gatewayEncryptionReady(),
    signingKeyConfigured,
    localSignatureTestPassed: Boolean(record?.lastSignatureTestOk),
    connectionTestPassed: Boolean(record?.lastConnectionTestOk),
    protocolVerified: PROVIDER_PROTOCOL_VERIFIED,
    callbacksVerified: false,
    sandboxTestPassed: false,
  }
  const enabled = false // Fail closed while the provider payment protocol is incomplete.
  return {
    id: GOGOPAY_METHOD_KEY,
    label: 'GoGoPay',
    enabled,
    status: 'awaiting_provider_verification',
    reason: 'GoGoPay is the only payment method. Checkout cannot be activated until signed order creation, webhook verification and payment settlement are implemented and tested.',
    ...(forAdmin ? {
      merchantId,
      apiBase,
      channel: record?.channel || '',
      minAmount: record?.minAmount ?? 100,
      maxAmount: record?.maxAmount ?? 100000,
      requestedEnabled: Boolean(record?.requestedEnabled),
      callbackUrl: GOGOPAY_CALLBACK_URL,
      returnUrl: GOGOPAY_RETURN_URL,
      lastConnectionTestAt: record?.lastConnectionTestAt || null,
      lastConnectionTestMessage: record?.lastConnectionTestMessage || '',
      lastSignatureTestAt: record?.lastSignatureTestAt || null,
      lastSignatureTestMessage: record?.lastSignatureTestMessage || '',
      prerequisites,
      documentation: 'https://www.showdoc.com.cn/jltech',
    } : {}),
  }
}
