import test from 'node:test'
import assert from 'node:assert/strict'
import { GatewayPaymentOrder, LedgerEntry } from '../src/models.js'
import { signGoGoPayFields, gogopayConfiguration } from '../src/gogopay.js'
import {
  parseProviderAmount, verifyGoGoPayPayinCallback,
  settlementDecision,
} from '../src/gogopay-settlement.js'

const merchantId = 'T814321724353187'
const signingSecret = 'only-a-test-secret'
const order = {
  merchantId, merchantOrderNumber: 'VGTESTABC123',
  amountPaise: 12345, status: 'awaiting_confirmation',
  providerOrderNumber: '',
}
const signed = (change = {}) => {
  const data = {
    merchantid: merchantId, out_trade_no: order.merchantOrderNumber,
    status: 'payin_success', total_fee: '123.45',
    order_number: 'S1234567890', utr: 'test',
    ...change,
  }
  return { ...data, sign: signGoGoPayFields(data, signingSecret) }
}
const options = { merchantId, signingSecret, order }

test('provider amount is parsed exactly in paise and cannot be rounded', () => {
  assert.equal(parseProviderAmount('123.45'), 12345)
  assert.equal(parseProviderAmount('0.01'), 1)
  assert.throws(() => parseProviderAmount('123.456'))
  assert.throws(() => parseProviderAmount('1e3'))
  assert.throws(() => parseProviderAmount('-1.00'))
  assert.throws(() => parseProviderAmount(10))
})

test('verified callback is only a signed trigger, not automatic permission to credit', () => {
  const validated = verifyGoGoPayPayinCallback(signed(), options)
  assert.deepEqual(validated, { status: 'payin_success', merchantOrderNumber: order.merchantOrderNumber })
  assert.equal(Object.hasOwn(validated, 'credit'), false)
  assert.throws(() => verifyGoGoPayPayinCallback({ ...signed(), total_fee: '999.45' }, options), /signature/)
  assert.throws(() => verifyGoGoPayPayinCallback(signed({ total_fee: '999.45' }), options), /amount/)
  assert.throws(() => verifyGoGoPayPayinCallback(signed({ merchantid: 'T99999999999999' }), options), /order does not match/)
  assert.throws(() => verifyGoGoPayPayinCallback(signed({ status: 'payout_success' }), options), /status/)
  assert.throws(() => verifyGoGoPayPayinCallback({ ...signed(), extra: ['array'] }, options), /Invalid provider/)
})

test('provider pay-in query must be signature verified and match merchant order and amount before any credit', () => {
  const report = { signatureVerified: true, merchantOrderNumber: order.merchantOrderNumber,
    providerOrderNumber:'S1234567890', amountPaise: order.amountPaise, status:'payin_success' }
  assert.equal(settlementDecision(order, report), 'credit')
  assert.equal(settlementDecision(order, { ...report, status:'payin_ing' }), 'pending')
  assert.equal(settlementDecision(order, { ...report, status:'payin_fail' }), 'failed')
  assert.equal(settlementDecision({ ...order, status:'credited' }, report), 'already_credited')
  assert.equal(settlementDecision({ ...order, status:'credited' }, { ...report, status:'payin_fail' }), 'review')
  assert.equal(settlementDecision({ ...order, status:'failed' }, report), 'review')
  assert.throws(() => settlementDecision(order, { ...report, signatureVerified: false }))
  assert.throws(() => settlementDecision(order, { ...report, amountPaise: 99999 }))
  assert.throws(() => settlementDecision(order, { ...report, merchantOrderNumber: 'different' }))
  assert.throws(() => settlementDecision(order, { ...report, providerOrderNumber:'' }))
})

test('database schema enforces one order per request, one provider reference, and one deposit ledger credit', () => {
  const oi = GatewayPaymentOrder.schema.indexes()
  assert.equal(oi.some(([fields,opts]) => fields.userId === 1 && fields.requestKey === 1 && opts.unique), true)
  assert.equal(oi.some(([fields,opts]) => fields.merchantOrderNumber === 1 && opts.unique), true)
  assert.equal(oi.some(([fields,opts]) => fields.providerOrderNumber === 1 && fields.merchantId === 1 && opts.unique), true)
  assert.equal(LedgerEntry.schema.indexes().some(([fields,opts]) =>
    fields.referenceId === 1 && fields.referenceType === 1 && opts.unique && opts.partialFilterExpression?.kind === 'deposit'), true)
})

test('gateway cannot be used for real checkout before protocol testing and activation', () => {
  const config = gogopayConfiguration({ record: { merchantId, apiBase: 'https://v202509.gogopay.live', requestedEnabled: true } })
  assert.equal(config.enabled, false)
})
