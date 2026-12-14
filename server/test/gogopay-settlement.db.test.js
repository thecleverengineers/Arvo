import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import {
  User, Deposit, GatewayPaymentOrder, Wallet, LedgerEntry,
  AuditLog, PlatformSettings,
} from '../src/models.js'
import { applyVerifiedGoGoPaySettlement } from '../src/gogopay-settlement.js'

const uri = process.env.TEST_MONGO_URI

if (!uri) {
  test.skip('MongoDB replica-set financial settlement tests (TEST_MONGO_URI not configured)', () => {})
} else {
  test('real MongoDB transaction credits exactly once on signed verified GoGoPay success', async () => {
    await mongoose.connect(uri, { dbName: 'voltgrow_settlement_ci', serverSelectionTimeoutMS: 10_000 })
    try {
      await mongoose.connection.dropDatabase()
      await Promise.all([
        User.init(), Deposit.init(), GatewayPaymentOrder.init(),
        Wallet.init(), LedgerEntry.init(), AuditLog.init(), PlatformSettings.init(),
      ])
      const u = await User.create({ mobile: '9000000042', referralCode: 'CIREF0042' })
      const orderNo = 'VGTESTSETTLE00042'
      const dep = await Deposit.create({
        userId: u._id, requestKey: 'ci-request-00042', amountPaise: 12500,
        methodKey: 'gogopay', paymentReference: orderNo, status: 'pending',
      })
      const order = await GatewayPaymentOrder.create({
        userId: u._id, depositId: dep._id, requestKey: 'ci-request-00042',
        merchantId: 'T814321724353187', merchantOrderNumber: orderNo,
        amountPaise: 12500,
      })
      const report = {
        signatureVerified: true, merchantOrderNumber: orderNo,
        providerOrderNumber: 'SGOGOPAYTEST42', amountPaise: 12500,
        status: 'payin_success',
      }
      const first = await applyVerifiedGoGoPaySettlement(order._id, report)
      assert.deepEqual(first, { state: 'credited', credited: true })
      const second = await applyVerifiedGoGoPaySettlement(order._id, report)
      assert.deepEqual(second, { state: 'credited', credited: false })
      const [balance, deposit, entries, updated] = await Promise.all([
        Wallet.findOne({ userId: u._id }),
        Deposit.findById(dep._id),
        LedgerEntry.find({ referenceType: 'deposit', referenceId: dep._id }),
        GatewayPaymentOrder.findById(order._id),
      ])
      assert.equal(balance.availablePaise, 12500)
      assert.equal(deposit.status, 'accepted')
      assert.equal(entries.length, 1)
      assert.equal(entries[0].amountPaise, 12500)
      assert.equal(updated.status, 'credited')
      assert.equal(updated.providerOrderNumber, 'SGOGOPAYTEST42')
      assert.ok(updated.creditedAt)

      const changed = await applyVerifiedGoGoPaySettlement(order._id,
        { ...report, status: 'payin_fail' })
      assert.deepEqual(changed, { state: 'review_required', credited: false })
      assert.equal((await Wallet.findOne({ userId: u._id })).availablePaise, 12500,
        'reversals must never silently delete money without a separate authorized process')
      assert.equal(await LedgerEntry.countDocuments({ referenceType: 'deposit', referenceId: dep._id }), 1)
      assert.equal((await GatewayPaymentOrder.findById(order._id)).status, 'review_required')

      const badNo = 'VGTESTSETTLEBAD42'
      const badDeposit = await Deposit.create({
        userId: u._id, requestKey: 'ci-request-bad-042', amountPaise: 13000,
        methodKey: 'gogopay', paymentReference: badNo,
      })
      const badOrder = await GatewayPaymentOrder.create({
        userId: u._id, depositId: badDeposit._id, requestKey: 'ci-request-bad-042',
        merchantId: 'T814321724353187', merchantOrderNumber: badNo,
        amountPaise: 13000,
      })
      await assert.rejects(() => applyVerifiedGoGoPaySettlement(badOrder._id,
        { ...report, merchantOrderNumber: badNo, amountPaise: 12500 }), /does not match/)
      assert.equal((await Wallet.findOne({ userId: u._id })).availablePaise, 12500)
      assert.equal(await LedgerEntry.countDocuments({ referenceType: 'deposit' }), 1)
      assert.equal((await Deposit.findById(badDeposit._id)).status, 'pending')

      // Emulate concurrent provider webhook and background reconciler calls.
      // Only one transaction can commit a credit, even with overlapping writers.
      const concurrentNo = 'VGTESTCONCURRENT42'
      const concurrentDeposit = await Deposit.create({
        userId: u._id, requestKey: 'ci-request-race-042', amountPaise: 2300,
        methodKey: 'gogopay', paymentReference: concurrentNo,
      })
      const concurrentOrder = await GatewayPaymentOrder.create({
        userId: u._id, depositId: concurrentDeposit._id,
        requestKey: 'ci-request-race-042', merchantId: 'T814321724353187',
        merchantOrderNumber: concurrentNo, amountPaise: 2300,
      })
      const concurrentReport = {
        signatureVerified:true, merchantOrderNumber:concurrentNo,
        providerOrderNumber:'SGOGOPAYRACE42', amountPaise:2300,
        status:'payin_success',
      }
      const results = await Promise.allSettled([
        applyVerifiedGoGoPaySettlement(concurrentOrder._id, concurrentReport),
        applyVerifiedGoGoPaySettlement(concurrentOrder._id, concurrentReport),
        applyVerifiedGoGoPaySettlement(concurrentOrder._id, concurrentReport),
      ])
      const credited = results.filter(x => x.status === 'fulfilled' && x.value.credited).length
      assert.equal(credited, 1, 'only one concurrent payment request can credit')
      assert.equal((await Wallet.findOne({ userId: u._id })).availablePaise, 14800)
      assert.equal((await Deposit.findById(concurrentDeposit._id)).status, 'accepted')
      assert.equal(await LedgerEntry.countDocuments({ referenceType:'deposit', referenceId:concurrentDeposit._id }), 1)
    } finally {
      await mongoose.disconnect()
    }
  })
}
