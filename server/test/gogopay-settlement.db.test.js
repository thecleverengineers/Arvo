import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import {
  User, Deposit, GatewayPaymentOrder, GatewayConfiguration, Wallet, LedgerEntry,
  AuditLog, PlatformSettings,
} from '../src/models.js'
import { applyVerifiedGoGoPaySettlement, createGoGoPayOrder, getGatewayMerchant } from '../src/gogopay-settlement.js'
import { encryptGatewaySecret, verifyGoGoPayFields } from '../src/gogopay.js'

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
        Wallet.init(), LedgerEntry.init(), AuditLog.init(), PlatformSettings.init(), GatewayConfiguration.init(),
      ])
      process.env.GOGOPAY_CONFIG_ENCRYPTION_KEY = 'ab'.repeat(32)
      const signingKey = 'ci-only-merchant-signature-key'
      const u = await User.create({
        mobile: '9000000042', referralCode: 'CIREF0042',
        name: 'Example Member', email: 'member@example.test',
      })
      const gateway = await GatewayConfiguration.create({
        key:'gogopay', merchantId:'T814321724353187',
        apiBase:'https://v202509.gogopay.live',
        requestedEnabled: true, lastSignatureTestOk: true,
        lastConnectionTestOk: true,
        signingKeyEncrypted:encryptGatewaySecret(signingKey),
      })

      // Regression: public config intentionally hides prerequisites. The
      // production merchant loader must request the internal view, not crash
      // before issuing a signed checkout or reconciling an existing order.
      const { record: selectedMerchant, signingSecret } = await getGatewayMerchant({ requireEnabled:true })
      assert.equal(selectedMerchant.merchantId, 'T814321724353187')
      assert.equal(signingSecret, signingKey)
      const checkout = await createGoGoPayOrder({
        user:u, requestKey:'ci-checkout-original100', amountPaise:10000,
      })
      assert.equal(checkout.actionUrl,'https://v202509.gogopay.live/payin/unifiedorder')
      assert.equal(checkout.fields.total_fee,'100.00')
      assert.equal(checkout.fields.out_trade_no,checkout.merchantOrderNumber)
      assert.equal(verifyGoGoPayFields(checkout.fields, signingKey),true)
      assert.equal(await GatewayPaymentOrder.countDocuments({
        merchantOrderNumber:checkout.merchantOrderNumber
      }),1)
      const repeat = await createGoGoPayOrder({
        user:u, requestKey:'ci-checkout-original100', amountPaise:10000,
      })
      assert.equal(repeat.merchantOrderNumber,checkout.merchantOrderNumber)
      await assert.rejects(() => createGoGoPayOrder({
        user:u, requestKey:'ci-checkout-original100', amountPaise:20000,
      }), /already been used/)
      assert.equal(await Wallet.countDocuments({userId:u._id}),0,
        'starting checkout must not credit or create a wallet')

      const phoneOnlyMember = await User.create({
        mobile: '9000000043', referralCode: 'CIREF0043',
      })
      // Phone-only users can initiate pay-in with amount alone. The PHP
      // sample submits blank optional fields, which MD5 canonicalization omits.
      const phoneOnlyCheckout = await createGoGoPayOrder({
        user:phoneOnlyMember, requestKey:'ci-phone-only-payer', amountPaise:10000,
      })
      assert.equal(phoneOnlyCheckout.fields.customer_name,'')
      assert.equal(phoneOnlyCheckout.fields.customer_email,'')
      assert.equal(phoneOnlyCheckout.fields.customer_mobile,'9000000043')
      assert.equal(verifyGoGoPayFields(phoneOnlyCheckout.fields,signingKey),true)
      assert.equal(await Wallet.countDocuments({userId:phoneOnlyMember._id}),0)
      const phoneOnlyRepeat = await createGoGoPayOrder({
        user:phoneOnlyMember, requestKey:'ci-phone-only-payer', amountPaise:10000,
      })
      assert.equal(phoneOnlyRepeat.merchantOrderNumber,phoneOnlyCheckout.merchantOrderNumber)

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
      assert.equal((await GatewayConfiguration.findById(gateway._id)).requestedEnabled, false,
        'a contradictory reversal freezes public payment collection')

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

      // A genuine signed collection settlement plus callback is evidence for
      // the admin activation checklist, never a manually set boolean.
      const canaryNo = 'VGCANARYREALSAMPLE42'
      const canaryDeposit = await Deposit.create({
        userId:u._id, requestKey:'ci-canary-real-order42', amountPaise:10000,
        methodKey:'gogopay', paymentReference:canaryNo,
      })
      const callbackAt = new Date()
      const canaryOrder = await GatewayPaymentOrder.create({
        userId:u._id, depositId:canaryDeposit._id,
        requestKey:'ci-canary-real-order42', merchantId:'T814321724353187',
        merchantOrderNumber:canaryNo, amountPaise:10000,
        activationCheck:true, callbackVerifiedAt:callbackAt,
      })
      const canaryReport = {
        signatureVerified:true, merchantOrderNumber:canaryNo,
        providerOrderNumber:'SPROD42', amountPaise:10000, status:'payin_success',
      }
      assert.deepEqual(await applyVerifiedGoGoPaySettlement(canaryOrder._id, canaryReport),
        { state:'credited', credited:true })
      const evidence = await GatewayConfiguration.findById(gateway._id)
      assert.equal(String(evidence.lastLiveSettlementOrderId), String(canaryOrder._id))
      assert.equal(evidence.lastLiveSettlementAmountPaise, 10000)
      assert.ok(evidence.lastLivePayinCallbackAt)
      assert.equal((await Wallet.findOne({userId:u._id})).availablePaise, 24800)
      assert.deepEqual(await applyVerifiedGoGoPaySettlement(canaryOrder._id, canaryReport),
        { state:'credited', credited:false })
      assert.equal(await LedgerEntry.countDocuments({referenceType:'deposit',referenceId:canaryDeposit._id}),1)
      assert.deepEqual(await applyVerifiedGoGoPaySettlement(canaryOrder._id,
        { ...canaryReport, status:'payin_fail' }), { state:'review_required', credited:false })
      const invalidated = await GatewayConfiguration.findById(gateway._id)
      assert.equal(invalidated.lastLiveSettlementOrderId, null)
      assert.equal(invalidated.lastLivePayinCallbackAt, null)
      assert.equal((await Wallet.findOne({userId:u._id})).availablePaise, 24800)
    } finally {
      await mongoose.disconnect()
    }
  })
}
