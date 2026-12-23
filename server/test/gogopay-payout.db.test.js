import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import {
  User, Wallet, Withdrawal, GatewayPayoutOrder, GatewayConfiguration,
  LedgerEntry, AuditLog,
} from '../src/models.js'
import { encryptGatewaySecret } from '../src/gogopay.js'
import { createAutomaticPayout, applyVerifiedPayoutSettlement } from '../src/gogopay-payout.js'

const uri=process.env.TEST_MONGO_URI

if(!uri){
  test.skip('MongoDB replica-set IMPS financial tests require TEST_MONGO_URI',()=>{})
}else{
  test('IMPS wallet reservation, one-time verified settlement, reversal hold and signed-failure refund', async()=>{
    process.env.GOGOPAY_CONFIG_ENCRYPTION_KEY='ab'.repeat(32)
    await mongoose.connect(uri,{dbName:'voltgrow_imps_ci',serverSelectionTimeoutMS:10000})
    try{
      await mongoose.connection.dropDatabase()
      await Promise.all([
        User.init(), Wallet.init(), Withdrawal.init(), GatewayPayoutOrder.init(),
        GatewayConfiguration.init(), LedgerEntry.init(), AuditLog.init(),
      ])
      const signingSecret='gogopay-merchant-ci-only'
      await GatewayConfiguration.create({
        key:'gogopay',merchantId:'T814321724353187',
        signingKeyEncrypted:encryptGatewaySecret(signingSecret),
        lastSignatureTestOk:true,lastConnectionTestOk:true,
        payoutEnabled:true,payoutMinAmount:100,payoutMaxAmount:10000,
      })
      const u=await User.create({mobile:'9000000111',referralCode:'CIPAYOUT123',name:'Test Payout'})
      await Wallet.create({userId:u._id,availablePaise:100000})
      const beneficiary={
        accountNumber:'123456789012',ifsc:'HDFC0001234',customerName:'Test Account',
        customerEmail:'test@example.com',
      }
      let outbound=0
      const result=await createAutomaticPayout({
        user:u,requestKey:'imps-ci-request-001',amountPaise:15000,beneficiary,
        submitFn:async()=>{outbound++},
      })
      assert.equal(outbound,1)
      const w=await Withdrawal.findById(result.withdrawal._id)
      // The injected submit function performs no HTTP request. Emulate the
      // durable pre-send transition that production submitGoGoPayPayout applies.
      await GatewayPayoutOrder.updateOne({withdrawalId:w._id},{$set:{status:'submitting',submittedAt:new Date()}})
      const order=await GatewayPayoutOrder.findOne({withdrawalId:w._id}).select('+beneficiaryEncrypted')
      assert.ok(order.beneficiaryEncrypted.startsWith('v1:'))
      assert.ok(!JSON.stringify(w.toObject()).includes(beneficiary.accountNumber),
        'raw bank number must not be stored in the withdrawal document')
      assert.equal(w.payoutDetails.includes('9012'),true)
      assert.equal((await Wallet.findOne({userId:u._id})).availablePaise,85000)
      assert.equal((await Wallet.findOne({userId:u._id})).reservedPaise,15000)
      const duplicate=await createAutomaticPayout({
        user:u,requestKey:'imps-ci-request-001',amountPaise:15000,beneficiary,
        submitFn:async()=>{throw Error('replay must not send')},
      })
      assert.equal(duplicate.replayed,true)
      assert.equal(outbound,1)
      await assert.rejects(()=>createAutomaticPayout({
        user:u,requestKey:'imps-ci-request-001',amountPaise:20000,beneficiary,
        submitFn:async()=>{throw Error('must not send')},
      }),/key/)
      const paid={
        merchantId:'T814321724353187',merchantOrderNumber:order.merchantOrderNumber,
        amountPaise:15000,providerOrderNumber:'SOUT-001',
        status:'payout_success',utr:'UTR-001',signatureVerified:true,
      }
      const attempts=await Promise.allSettled([
        applyVerifiedPayoutSettlement(order._id,paid),
        applyVerifiedPayoutSettlement(order._id,paid),
      ])
      assert.equal(attempts.filter(x=>x.status==='fulfilled'&&x.value.changed).length,1,
        'simultaneous callback and poll must settle once')
      assert.equal((await Wallet.findOne({userId:u._id})).reservedPaise,0)
      assert.equal((await Wallet.findOne({userId:u._id})).availablePaise,85000)
      assert.equal((await Withdrawal.findById(w._id)).status,'paid')
      assert.equal(await LedgerEntry.countDocuments({referenceId:w._id,kind:'withdrawal_hold',status:'posted'}),1)
      assert.equal((await GatewayPayoutOrder.findById(order._id)).utr,'UTR-001')
      assert.deepEqual(await applyVerifiedPayoutSettlement(order._id,paid),
        {state:'paid',changed:false})

      const second=await createAutomaticPayout({
        user:u,requestKey:'imps-ci-request-002',amountPaise:15000,beneficiary,
        submitFn:async()=>{},
      })
      await GatewayPayoutOrder.updateOne({withdrawalId:second.withdrawal._id},{$set:{status:'submitting',submittedAt:new Date()}})
      const secondOrder=await GatewayPayoutOrder.findOne({withdrawalId:second.withdrawal._id})
      const failedReport={
        ...paid,merchantOrderNumber:secondOrder.merchantOrderNumber,
        providerOrderNumber:'SOUT-002',status:'payout_fail',utr:'',
      }
      assert.deepEqual(await applyVerifiedPayoutSettlement(secondOrder._id,failedReport),
        {state:'failed',changed:true})
      assert.deepEqual(await applyVerifiedPayoutSettlement(secondOrder._id,failedReport),
        {state:'failed',changed:false})
      assert.equal((await Withdrawal.findById(second.withdrawal._id)).status,'rejected')
      assert.equal((await Wallet.findOne({userId:u._id})).availablePaise,85000,
        'failure restores the second withdrawal reservation exactly once')
      assert.equal((await Wallet.findOne({userId:u._id})).reservedPaise,0)
      assert.equal(await LedgerEntry.countDocuments({
        referenceId:second.withdrawal._id,kind:'withdrawal_refund',
      }),1)
      assert.deepEqual(await applyVerifiedPayoutSettlement(order._id,{
        ...paid,status:'payout_fail',
      }),{state:'review_required',changed:true})
      assert.equal((await GatewayConfiguration.findOne({key:'gogopay'})).payoutEnabled,false,
        'provider reversal stops new transfers')
      assert.equal((await Wallet.findOne({userId:u._id})).availablePaise,85000,
        'ambiguous late reversal must not automatically refund')
    }finally{
      await mongoose.disconnect()
    }
  })
}
