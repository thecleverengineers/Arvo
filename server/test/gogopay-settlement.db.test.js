import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import {
  User, Deposit, GatewayPaymentOrder, GatewayConfiguration, Wallet, LedgerEntry,
  AuditLog, PlatformSettings,
} from '../src/models.js'
import { applyVerifiedGoGoPaySettlement, createGoGoPayOrder, getGatewayMerchant, reconcileGoGoPayOrder } from '../src/gogopay-settlement.js'
import { encryptGatewaySecret, verifyGoGoPayFields, signGoGoPayFields, interpretGoGoPayPayinQueryResponse } from '../src/gogopay.js'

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

      // Mirror the original GoGoPay PHP get_form_post without contacting a
      // real gateway: the API must return a signed form for a fixed origin.
      const assertSignedCheckout = (checkout, expectedAmount, expectedMobile) => {
        assert.equal(checkout.actionUrl, 'https://v202509.gogopay.live/payin/unifiedorder')
        assert.equal(checkout.fields.out_trade_no, checkout.merchantOrderNumber)
        assert.equal(checkout.fields.total_fee, expectedAmount)
        assert.equal(checkout.fields.customer_mobile, expectedMobile)
        assert.equal(checkout.fields.notify_url,
          'https://www.voltgrow.pro/api/payment-gateways/gogopay/webhook')
        assert.equal(Object.hasOwn(checkout.fields, 'reply_type'), false)
        assert.equal(Object.hasOwn(checkout, 'checkoutUrl'), false)
        assert.equal(verifyGoGoPayFields(checkout.fields, signingKey), true)
      }

      // Regression: public config intentionally hides prerequisites. The
      // production merchant loader must request the internal view, not crash
      // before issuing a signed checkout or reconciling an existing order.
      const { record: selectedMerchant, signingSecret } = await getGatewayMerchant({ requireEnabled:true })
      assert.equal(selectedMerchant.merchantId, 'T814321724353187')
      assert.equal(signingSecret, signingKey)
      const checkout = await createGoGoPayOrder({
        user:u, requestKey:'ci-checkout-original100', amountPaise:10000,
      })
      assertSignedCheckout(checkout,'100.00','9000000042')
      assert.equal(await GatewayPaymentOrder.countDocuments({
        merchantOrderNumber:checkout.merchantOrderNumber
      }),1)
      const repeat = await createGoGoPayOrder({
        user:u, requestKey:'ci-checkout-original100', amountPaise:10000,
      })
      assert.equal(repeat.merchantOrderNumber,checkout.merchantOrderNumber)
      assertSignedCheckout(repeat,'100.00','9000000042')
      assert.equal(repeat.fields.out_trade_no, checkout.fields.out_trade_no)
      assert.equal(verifyGoGoPayFields(repeat.fields,signingKey), true,
        'retries can use a fresh timestamp but must retain the same merchant order')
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
      assertSignedCheckout(phoneOnlyCheckout,'100.00','9000000043')
      assert.equal(await Wallet.countDocuments({userId:phoneOnlyMember._id}),0)
      const phoneOnlyRepeat = await createGoGoPayOrder({
        user:phoneOnlyMember, requestKey:'ci-phone-only-payer', amountPaise:10000,
      })
      assert.equal(phoneOnlyRepeat.merchantOrderNumber,phoneOnlyCheckout.merchantOrderNumber)
      assertSignedCheckout(phoneOnlyRepeat,'100.00','9000000043')
      // Real payment lifecycle regression: provider-issued checkout order,
      // independently MD5-signed payin_success query, atomic wallet credit,
      // and a repeated success that cannot add another credit.
      const signedQuery = async ({ merchantId, merchantOrderNumber, expectedAmountPaise, signingSecret }) => {
        const fields = {
          status: 'payin_success',
          merchantid: merchantId,
          out_trade_no: merchantOrderNumber,
          order_number: 'S' + merchantOrderNumber,
          total_fee: (expectedAmountPaise / 100).toFixed(2),
          poundage: '0.00', account_fee: (expectedAmountPaise / 100).toFixed(2),
          utr: 'CI-SIGNED-SUCCESS',
        }
        const response = {code:0, message:'success', data:{
          ...fields, sign: signGoGoPayFields(fields, signingSecret),
        }}
        return interpretGoGoPayPayinQueryResponse(response, {
          merchantId, merchantOrderNumber, signingSecret, expectedAmountPaise,
        })
      }
      const phonePayin = await GatewayPaymentOrder.findOne({
        merchantOrderNumber: phoneOnlyCheckout.merchantOrderNumber,
      })
      assert.deepEqual(await reconcileGoGoPayOrder(phonePayin, {signedQuery}),
        {state:'credited', credited:true})
      assert.deepEqual(await reconcileGoGoPayOrder(phonePayin, {signedQuery}),
        {state:'credited', credited:false})
      const phoneWallet = await Wallet.findOne({userId:phoneOnlyMember._id})
      assert.equal(phoneWallet.availablePaise, 10000)
      const phoneDeposit = await Deposit.findById(phonePayin.depositId)
      assert.equal(phoneDeposit.status, 'accepted')
      assert.equal(await LedgerEntry.countDocuments({
        userId:phoneOnlyMember._id, kind:'deposit', referenceId:phoneDeposit._id,
      }),1)
      assert.equal((await GatewayPaymentOrder.findById(phonePayin._id)).status,'credited')
      const corruptedQuery = async (args) => {
        const report = await signedQuery(args)
        return {...report, signatureVerified:false}
      }
      await assert.rejects(()=>reconcileGoGoPayOrder(phonePayin,{signedQuery:corruptedQuery}),/does not match/)
      assert.equal((await Wallet.findOne({userId:phoneOnlyMember._id})).availablePaise,10000)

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
      assert.equal(await LedgerEntry.countDocuments({ referenceType: 'deposit', userId: u._id }), 1)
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

      // Real provider routing rejection must pause new checkout while leaving
      // already-credited balances and the disputed local order untouched.
      await GatewayConfiguration.updateOne({ _id:gateway._id },
        { $set: { requestedEnabled:true, lastPayinErrorCode:'' } })
      await assert.rejects(() => createGoGoPayOrder({
        user:phoneOnlyMember, requestKey:'ci-no-route-refusal-42',
        amountPaise:10000,
        fetchImpl:async () => ({
          ok:true, status:200, text:async () =>
            JSON.stringify({code:1,message:'No available route',data:[],errno:13}),
        }),
      }), error => error.providerCode === 'NO_AVAILABLE_ROUTE' && error.status === 503)
      const paused = await GatewayConfiguration.findById(gateway._id)
      assert.equal(paused.requestedEnabled,false)
      assert.equal(paused.lastPayinErrorCode,'NO_AVAILABLE_ROUTE')
      assert.ok(paused.lastPayinErrorAt)
      const declined = await GatewayPaymentOrder.findOne({
        userId:phoneOnlyMember._id, requestKey:'ci-no-route-refusal-42',
      })
      assert.equal(declined.status,'prepared')
      assert.equal(declined.exceptionReason,'NO_AVAILABLE_ROUTE')
      assert.equal((await Wallet.findOne({ userId: phoneOnlyMember._id })).availablePaise,10000)
      assert.equal(await LedgerEntry.countDocuments({
        userId:phoneOnlyMember._id, kind:'deposit',
      }),1)
    } finally {
      await mongoose.disconnect()
    }
  })
}
