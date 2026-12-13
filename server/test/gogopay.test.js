import test from 'node:test'
import assert from 'node:assert/strict'
import { gogopayConfiguration, isReservedGatewayMethod, GOGOPAY_METHOD_KEY } from '../src/gogopay.js'

test('GoGoPay reserves its payment method key, case-insensitively', () => {
  assert.equal(isReservedGatewayMethod(GOGOPAY_METHOD_KEY), true)
  assert.equal(isReservedGatewayMethod('  GOGOPAY  '), true)
  assert.equal(isReservedGatewayMethod('upi'), false)
})

test('GoGoPay remains disabled even when a merchant number and a signing key exist', () => {
  process.env.GOGOPAY_MERCHANT_ID = 'T814321724353187'
  process.env.GOGOPAY_API_BASE = 'https://v202509.gogopay.live'
  process.env.GOGOPAY_SIGNING_KEY = 'test-not-a-production-key'
  const publicStatus = gogopayConfiguration()
  const adminStatus = gogopayConfiguration({ forAdmin: true })
  assert.equal(publicStatus.enabled, false)
  assert.equal(adminStatus.enabled, false)
  assert.equal(adminStatus.merchantConfigured, true)
  assert.equal(adminStatus.apiConfigured, true)
  assert.equal(adminStatus.signingKeyConfigured, true)
  assert.equal(adminStatus.callbackVerificationVerified, false)
  assert.equal(adminStatus.sandboxTested, false)
  assert.equal(JSON.stringify(publicStatus).includes('T814321724353187'), false)
  assert.equal(JSON.stringify(publicStatus).includes('test-not-a-production-key'), false)
})
