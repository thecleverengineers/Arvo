// GoGoPay pay-in integration boundary.
// Merchant-supplied data: merchant number, documentation URL and API origin.
// The password-protected ShowDoc project lists signing, pay-in order creation,
// callbacks and order status queries, but its individual page bodies could not
// be read reliably. Never invent cryptographic signing or success semantics.
//
// IMPORTANT: No checkout, webhook acceptance or wallet credit is permitted here
// until the complete provider specification and signing credentials are verified.
export const GOGOPAY_METHOD_KEY = 'gogopay'
const DOCS_URL = 'https://www.showdoc.com.cn/jltech'
const EXPECTED_API_ORIGIN = 'https://v202509.gogopay.live'

export function isReservedGatewayMethod(methodKey) {
  return String(methodKey || '').trim().toLowerCase() === GOGOPAY_METHOD_KEY
}

export function gogopayConfiguration({ forAdmin = false } = {}) {
  const merchantId = String(process.env.GOGOPAY_MERCHANT_ID || '').trim()
  const apiOrigin = String(process.env.GOGOPAY_API_BASE || '').trim().replace(/\/+$/, '')
  const merchantConfigured = /^T\d{12,25}$/.test(merchantId)
  const apiConfigured = apiOrigin === EXPECTED_API_ORIGIN
  const signingKeyConfigured = Boolean(process.env.GOGOPAY_SIGNING_KEY)
  return {
    id: GOGOPAY_METHOD_KEY,
    label: 'GoGoPay (online deposit)',
    enabled: false,
    status: 'awaiting_provider_verification',
    reason: 'Provider signing, create-order and callback specifications have not yet been fully verified. Online payment is disabled.',
    ...(forAdmin ? {
      merchantId: merchantConfigured ? merchantId : '',
      apiOrigin: apiConfigured ? apiOrigin : '',
      documentation: DOCS_URL,
      merchantConfigured,
      apiConfigured,
      signingKeyConfigured,
      createOrderVerified: false,
      signatureVerificationVerified: false,
      callbackVerificationVerified: false,
      sandboxTested: false,
    } : {}),
  }
}
