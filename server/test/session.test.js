import test from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'
import { cookieOptions } from '../src/middleware.js'
import { signSession, verifySession } from '../src/security.js'

// Fixed test secret avoids external services and never contacts the production database.
process.env.JWT_SECRET = 'voltgrow-idle-session-tests-only-strong-secret-1234567890'

const demoUser = { _id: { toString: () => '507f1f77bcf86cd799439011' }, role: 'user' }

test('new authenticated sessions have a 30-minute expiration', () => {
  const token = signSession(demoUser)
  const claims = jwt.decode(token)
  assert.equal(claims.exp - claims.iat, 30 * 60)
  assert.equal(verifySession(token).sub, demoUser._id.toString())
})

test('30-day legacy tokens are rejected after 30 minutes of inactivity', () => {
  const issuedAt = Math.floor(Date.now() / 1000) - 31 * 60
  const legacy = jwt.sign({ sub: demoUser._id.toString(), role: 'user', iat: issuedAt }, process.env.JWT_SECRET, {
    expiresIn: '30d', issuer: 'arvo-api', audience: 'arvo-app',
  })
  assert.throws(() => verifySession(legacy), /maxAge exceeded/)
})

test('fresh legacy token remains readable during the 30-minute migration window', () => {
  const issuedAt = Math.floor(Date.now() / 1000) - 60
  const legacy = jwt.sign({ sub: demoUser._id.toString(), role: 'user', iat: issuedAt }, process.env.JWT_SECRET, {
    expiresIn: '30d', issuer: 'arvo-api', audience: 'arvo-app',
  })
  assert.equal(verifySession(legacy).sub, demoUser._id.toString())
})

test('session cookie lifetime is restricted to 30 minutes', () => {
  assert.equal(cookieOptions().maxAge, 30 * 60 * 1000)
  assert.equal(cookieOptions().httpOnly, true)
})
