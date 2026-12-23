import test from 'node:test'
import assert from 'node:assert/strict'
import {
  validateImpsBeneficiary, prepareGoGoPayPayout,
  interpretSignedPayoutQuery, validateSignedPayoutCallback,
  payoutAvailable,
} from '../src/gogopay-payout.js'
import { signGoGoPayFields, verifyGoGoPayFields } from '../src/gogopay.js'

const merchantId='T814321724353187'
const secret='test-only-merchant-signature-key'
const merchantOrderNumber='VGPOABC123456'
const beneficiary={
  accountNumber:'123456789012',ifsc:'HDFC0001234',customerName:'TestMerchant',
  customerMobile:'9000000001',customerEmail:'test@example.com',
}
function signedPayload(status='payout_ing', overrides={}){
  const data={
    merchantid:merchantId,out_trade_no:merchantOrderNumber,order_number:'SOUT123456',
    total_fee:'150.00',status,utr:'UTR001',poundage:'0.00',account_fee:'150.00',
    ...overrides,
  }
  return {...data,sign:signGoGoPayFields(data,secret)}
}

test('validate strict IMPS beneficiary, never accept UPI or unsafe bank destination',()=>{
  assert.deepEqual(validateImpsBeneficiary(beneficiary,'9000000001'),beneficiary)
  assert.throws(()=>validateImpsBeneficiary({...beneficiary,accountNumber:'customer@upi'},'9000000001'),/bank account/)
  assert.throws(()=>validateImpsBeneficiary({...beneficiary,ifsc:'BADIFSC'},'9000000001'),/IFSC/)
  assert.throws(()=>validateImpsBeneficiary({...beneficiary,customerName:'Test!'},'9000000001'),/English/)
  assert.throws(()=>validateImpsBeneficiary({...beneficiary,customerEmail:'test@invalid'},'9000000001'),/email/)
})

test('GoGoPay payout POST uses fixed IMPS endpoint fields and PHP-compatible signed payload',()=>{
  const fields=prepareGoGoPayPayout({
    merchantId,merchantOrderNumber,amountPaise:15000,beneficiary,signingSecret:secret,
    timestamp:'1766400000',
  })
  assert.equal(fields.payment_mode,'IMPS')
  assert.equal(fields.notify_url,'https://www.voltgrow.pro/api/payment-gateways/gogopay/payout-webhook')
  assert.equal(fields.total_fee,'150.00')
  assert.equal(fields.account_number,'123456789012')
  assert.equal(verifyGoGoPayFields(fields,secret),true)
  assert.equal(Object.hasOwn(fields,'status'),false)
})

test('signed payout query verifies provider, order, amount and terminal state',()=>{
  for(const status of ['payout_ing','payout_success','payout_fail']){
    const report=interpretSignedPayoutQuery({code:0,data:signedPayload(status)},{
      merchantId,merchantOrderNumber,amountPaise:15000,signingSecret:secret,
    })
    assert.equal(report.signatureVerified,true)
    assert.equal(report.status,status)
  }
  assert.throws(()=>interpretSignedPayoutQuery({code:0,data:{...signedPayload(),total_fee:'999.00'}},{
    merchantId,merchantOrderNumber,amountPaise:15000,signingSecret:secret,
  }),/signature/)
  assert.throws(()=>interpretSignedPayoutQuery({code:0,data:signedPayload('payout_success',{total_fee:'999.00'})},{
    merchantId,merchantOrderNumber,amountPaise:15000,signingSecret:secret,
  }),/amount/)
  assert.throws(()=>interpretSignedPayoutQuery({code:0,data:signedPayload('payin_success')},{
    merchantId,merchantOrderNumber,amountPaise:15000,signingSecret:secret,
  }),/Unrecognized/)
})

test('signed payout callbacks must match local payout and cannot credit on their own',()=>{
  const order={merchantId,merchantOrderNumber,amountPaise:15000,providerOrderNumber:''}
  assert.equal(validateSignedPayoutCallback(signedPayload('payout_success'),{order,signingSecret:secret}),true)
  assert.throws(()=>validateSignedPayoutCallback({...signedPayload(),utr:'forged'},{
    order,signingSecret:secret,
  }),/Unverified/)
  assert.throws(()=>validateSignedPayoutCallback(signedPayload('payout_success',{out_trade_no:'wrong'}),{
    order,signingSecret:secret,
  }),/match/)
})

test('automatic payout is disabled by default and independent of deposit activation',()=>{
  const active={
    merchantId,lastSignatureTestOk:true,lastConnectionTestOk:true,payoutEnabled:true,
  }
  assert.equal(payoutAvailable(active,{signingSecret:secret}),false,
    'encryption key and explicit activation must be configured')
  assert.equal(payoutAvailable({...active,payoutEnabled:false},{signingSecret:secret}),false)
})
