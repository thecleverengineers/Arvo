import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export const GOGOPAY_METHOD_KEY = 'gogopay'
export const GOGOPAY_API_ORIGIN = 'https://v202509.gogopay.live'
export const GOGOPAY_CALLBACK_URL = 'https://www.voltgrow.pro/api/payment-gateways/gogopay/webhook'
export const GOGOPAY_RETURN_URL = 'https://www.voltgrow.pro/?page=wallet'

// This constant must only become true after audited provider order signing,
// authenticated callback verification, status reconciliation and settlement.
// Do not make it switchable via a database field or environment variable.
export const PROVIDER_PROTOCOL_VERIFIED = false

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
      prerequisites,
      documentation: 'https://www.showdoc.com.cn/jltech',
    } : {}),
  }
}
