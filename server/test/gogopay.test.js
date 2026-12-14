import test from 'node:test'
import assert from 'node:assert/strict'
import {
  gogopayConfiguration, isReservedGatewayMethod, GOGOPAY_METHOD_KEY,
  validateGatewayOrigin, encryptGatewaySecret, decryptGatewaySecret,
  PROVIDER_PROTOCOL_VERIFIED, assertVerifiedDepositEndpoint,
  canonicalGoGoPayFields, signGoGoPayFields, verifyGoGoPayFields, GOGOPAY_PAYIN_CREATE_PATH,
} from '../src/gogopay.js'

test('GoGoPay is the only reserved deposit method', () => {
  assert.equal(isReservedGatewayMethod(GOGOPAY_METHOD_KEY), true)
  assert.equal(isReservedGatewayMethod('  GOGOPAY  '), true)
  assert.equal(isReservedGatewayMethod('upi'), false)
  assert.equal(PROVIDER_PROTOCOL_VERIFIED, false)
})

test('gateway never activates based on merchant settings or credentials alone', () => {
  process.env.GOGOPAY_MERCHANT_ID = 'T814321724353187'
  process.env.GOGOPAY_API_BASE = 'https://v202509.gogopay.live'
  process.env.GOGOPAY_SIGNING_KEY = 'test-not-a-production-key'
  const publicStatus = gogopayConfiguration()
  const adminStatus = gogopayConfiguration({ forAdmin: true })
  assert.equal(publicStatus.enabled, false)
  assert.equal(adminStatus.enabled, false)
  assert.equal(adminStatus.prerequisites.merchantConfigured, true)
  assert.equal(adminStatus.prerequisites.apiConfigured, true)
  assert.equal(adminStatus.prerequisites.signingKeyConfigured, true)
  assert.equal(adminStatus.prerequisites.protocolVerified, false)
  assert.equal(adminStatus.prerequisites.callbacksVerified, false)
  assert.equal(adminStatus.prerequisites.sandboxTestPassed, false)
  assert.equal(JSON.stringify(publicStatus).includes('T814321724353187'), false)
  assert.equal(JSON.stringify(publicStatus).includes('test-not-a-production-key'), false)
})

test('merchant credentials encrypt with authenticated AES-GCM and do not leak', () => {
  const key = '39'.repeat(32)
  process.env.GOGOPAY_CONFIG_ENCRYPTION_KEY = key
  const original = 'merchant-confidential-signing-secret'
  const encrypted = encryptGatewaySecret(original)
  assert.notEqual(encrypted, original)
  assert.ok(encrypted.startsWith('v1:'))
  assert.equal(decryptGatewaySecret(encrypted), original)
  assert.notEqual(encryptGatewaySecret(original), encrypted, 'encryption needs a fresh nonce')
  const tampered = encrypted.slice(0, -1) + (encrypted.at(-1) === '0' ? '1' : '0')
  assert.throws(() => decryptGatewaySecret(tampered))
})

test('disallow foreign API hosts, HTTP and arbitrary URLs to prevent SSRF', () => {
  assert.equal(validateGatewayOrigin('https://v202509.gogopay.live'), 'https://v202509.gogopay.live')
  assert.throws(() => validateGatewayOrigin('http://v202509.gogopay.live'))
  assert.throws(() => validateGatewayOrigin('https://evil.example'))
  assert.throws(() => validateGatewayOrigin('https://v202509.gogopay.live.evil.example'))
})

test('a documented payout API cannot be selected as a customer deposit endpoint', () => {
  assert.throws(() => assertVerifiedDepositEndpoint(
    'https://v202509.gogopay.live/payout/unifiedorder',
    ['/payout/unifiedorder'],
  ), /Payout API endpoints cannot/)
  assert.throws(() => assertVerifiedDepositEndpoint(
    'https://v202509.gogopay.live/payout/balance',
    ['/payout/balance'],
  ), /Payout API endpoints cannot/)
  assert.throws(() => assertVerifiedDepositEndpoint(
    'https://v202509.gogopay.live/some-unverified-path',
  ), /must be verified/)
  // An endpoint is permitted only after its path is verified and explicitly
  // allowlisted by the production provider adapter.
  assert.equal(assertVerifiedDepositEndpoint(
    'https://v202509.gogopay.live/provider-verified-example',
    ['/provider-verified-example'],
  ), 'https://v202509.gogopay.live/provider-verified-example')
})

test('MD5 signature uses ascending ASCII field names, trims spaces and excludes sign/empty', () => {
  assert.equal(canonicalGoGoPayFields({ b:' 2 ', sign:'ignored', a:'1', unused:' ', nil:null }), 'a=1&b=2')
  assert.equal(signGoGoPayFields({ b:'2', a:'1', sign:'anything' }, 'secret'), '9f565ccd686cfa5dc3b06b3a89e4e3ad')
  assert.equal(signGoGoPayFields({ merchantid:'T814321724353187', timestamp:'1765690000', amount:'100.00' }, 'merchant-secret'),
    '5c9bf0363568d5e0863cbd703dec670a')
})

test('callback signature validation rejects tampering and invalid lengths', () => {
  const data = { merchantid:'T814321724353187', out_trade_no:'order-123', status:'success', total_fee:'125.00' }
  const sign = signGoGoPayFields(data, 'private-secret')
  assert.equal(verifyGoGoPayFields({ ...data, sign }, 'private-secret'), true)
  assert.equal(verifyGoGoPayFields({ ...data, total_fee:'999.00', sign }, 'private-secret'), false)
  assert.equal(verifyGoGoPayFields({ ...data, sign:'not-a-signature' }, 'private-secret'), false)
  assert.equal(verifyGoGoPayFields({ ...data, sign }, 'wrong-secret'), false)
  assert.throws(() => canonicalGoGoPayFields({ extra: ['array'] }), /type/)
  assert.throws(() => canonicalGoGoPayFields({ 'bad&key': '1' }), /name/)
})

test('the documented pay-in creation path is never classified as a payout', () => {
  assert.equal(GOGOPAY_PAYIN_CREATE_PATH, '/payin/unifiedorder')
  assert.equal(assertVerifiedDepositEndpoint(
    'https://v202509.gogopay.live' + GOGOPAY_PAYIN_CREATE_PATH,
    [GOGOPAY_PAYIN_CREATE_PATH],
  ), 'https://v202509.gogopay.live/payin/unifiedorder')
})
