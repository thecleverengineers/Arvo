import test from 'node:test'
import assert from 'node:assert/strict'
import {
  gogopayConfiguration, isReservedGatewayMethod, GOGOPAY_METHOD_KEY,
  validateGatewayOrigin, encryptGatewaySecret, decryptGatewaySecret,
  PROVIDER_PROTOCOL_VERIFIED, assertVerifiedDepositEndpoint,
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
