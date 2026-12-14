import test from 'node:test'
import assert from 'node:assert/strict'
import { validReconciliationCredential } from '../src/routes/gogopay-ops.js'

test('production reconciliation scheduler requires a long, exact bearer secret', () => {
  const secret = '0123456789abcdef0123456789abcdef0123456789abcdef'
  assert.equal(validReconciliationCredential(secret, secret), true)
  assert.equal(validReconciliationCredential(secret.toUpperCase(), secret), false)
  assert.equal(validReconciliationCredential(secret.slice(0,-1), secret), false)
  assert.equal(validReconciliationCredential('x'.repeat(48),secret),false)
  assert.equal(validReconciliationCredential(secret, ''),false)
  assert.equal(validReconciliationCredential(secret, 'too-short'),false)
  assert.equal(validReconciliationCredential('A'.repeat(47)+'é', secret),false)
})
