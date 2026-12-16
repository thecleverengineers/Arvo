import test from 'node:test'
import assert from 'node:assert/strict'
import {
  gogopayConfiguration, isReservedGatewayMethod, GOGOPAY_METHOD_KEY,
  validateGatewayOrigin, encryptGatewaySecret, decryptGatewaySecret,
  PROVIDER_PROTOCOL_VERIFIED, assertVerifiedDepositEndpoint,
  canonicalGoGoPayFields, signGoGoPayFields, verifyGoGoPayFields, GOGOPAY_PAYIN_CREATE_PATH,
  prepareGoGoPayPayinOrder, parseGoGoPayPayinOrderResponse, renderGoGoPayPayinPostForm,
  requestGoGoPayCheckout, isTrustedGoGoPayCheckoutHost,
  GOGOPAY_PAYIN_QUERY_PATH, GOGOPAY_PAYIN_STATUSES, prepareGoGoPayPayinQuery,
  interpretGoGoPayPayinQueryResponse, queryGoGoPayPayinOrder,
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
  assert.equal(adminStatus.prerequisites.protocolVerified, true, 'code is implemented; the live provider has not yet been verified')
  assert.equal(Object.hasOwn(adminStatus.prerequisites, 'providerApproved'), false)
  assert.equal(Object.hasOwn(adminStatus.prerequisites, 'sandboxTestPassed'), false)
  assert.equal(JSON.stringify(publicStatus).includes('T814321724353187'), false)
  assert.equal(JSON.stringify(publicStatus).includes('test-not-a-production-key'), false)
})

test('direct GoGoPay activation requires merchant readiness and admin switch, NOT provider approval or a canary', () => {
  process.env.GOGOPAY_CONFIG_ENCRYPTION_KEY = '39'.repeat(32)
  const configured = {
    merchantId: 'T814321724353187',
    apiBase: 'https://v202509.gogopay.live',
    requestedEnabled: true,
    lastSignatureTestOk: true,
    lastConnectionTestOk: true,
    // Intentionally no provider approval and no live callback/settlement evidence.
  }
  const ready = gogopayConfiguration({ record: configured, hasSigningKey: true, forAdmin: true })
  assert.equal(ready.enabled, true)
  assert.equal(ready.readyToActivate, true)
  assert.equal(ready.status, 'active')
  assert.equal(Object.hasOwn(ready.prerequisites,'providerApproved'), false)
  assert.equal(gogopayConfiguration({record:{...configured,requestedEnabled:false},hasSigningKey:true}).enabled,false)
  for (const code of ['NO_AVAILABLE_ROUTE', 'CHECKOUT_HOST_NOT_ALLOWED']) {
    const blocked = gogopayConfiguration({ record:{...configured,lastPayinErrorCode:code},hasSigningKey:true,forAdmin:true })
    assert.equal(blocked.enabled,false,'provider rejection must disable checkout even if requestedEnabled=true')
  }
  assert.equal(gogopayConfiguration({record:{...configured,lastSignatureTestOk:false},hasSigningKey:true}).enabled,false)
  assert.equal(gogopayConfiguration({record:{...configured,lastConnectionTestOk:false},hasSigningKey:true}).enabled,false)
  assert.equal(gogopayConfiguration({record:{...configured,merchantId:'T123'},hasSigningKey:true}).enabled,false)
  assert.equal(gogopayConfiguration({record:{...configured,apiBase:'https://example.com'},hasSigningKey:true}).enabled,false)
})

test('a provider No available route incident pauses public pay-in but retains configured credentials', () => {
  process.env.GOGOPAY_CONFIG_ENCRYPTION_KEY = '39'.repeat(32)
  const record = {
    merchantId: 'T814321724353187', apiBase: 'https://v202509.gogopay.live',
    requestedEnabled:false, lastSignatureTestOk:true, lastConnectionTestOk:true,
    lastPayinErrorCode:'NO_AVAILABLE_ROUTE',
    lastPayinErrorAt:new Date('2026-12-16T12:45:00.000Z'),
  }
  const state = gogopayConfiguration({ record, hasSigningKey:true, forAdmin:true })
  assert.equal(state.enabled, false)
  assert.equal(state.status,'provider_route_unavailable')
  assert.match(state.reason,/No available route/)
  assert.equal(state.readyToActivate,true)
  assert.equal(state.lastPayinErrorCode,'NO_AVAILABLE_ROUTE')
  const publicState = gogopayConfiguration({ record, hasSigningKey:true })
  assert.equal(publicState.enabled,false)
  assert.match(publicState.reason,/errno 13/)
  assert.equal(Object.hasOwn(publicState,'merchantId'),false)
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

test('MD5 signature exactly matches the supplied PHP ksort/empty() behavior', () => {
  assert.equal(canonicalGoGoPayFields({ b:' 2 ', sign:'ignored', a:'1', unused:' ', nil:null }), 'a=1&b= 2 &unused= ')
  // Reference vector computed with the merchant's original PHP get_sign() function.
  assert.equal(canonicalGoGoPayFields({ b:' 2 ', a:'0', c:'3', sign:'ignored', blank:'' }), 'b= 2 &c=3')
  assert.equal(signGoGoPayFields({ b:' 2 ', a:'0', c:'3', sign:'ignored', blank:'' }, 'secret'), '1d73e3877d64eaca179ada9b48ae24b8')
  assert.equal(signGoGoPayFields({ b:'2', a:'1', sign:'anything' }, 'secret'), '9f565ccd686cfa5dc3b06b3a89e4e3ad')
  assert.equal(signGoGoPayFields({ merchantid:'T814321724353187', timestamp:'1765690000', amount:'100.00' }, 'merchant-secret'),
    '5c9bf0363568d5e0863cbd703dec670a')
})

test('callback signature validation rejects tampering and invalid lengths', () => {
  const data = { merchantid:'T814321724353187', out_trade_no:'order-123', status:'success', total_fee:'125.00' }
  const sign = signGoGoPayFields(data, 'private-secret')
  assert.equal(verifyGoGoPayFields({ ...data, sign }, 'private-secret'), true)
  assert.equal(verifyGoGoPayFields({ ...data, total_fee:'999.00', sign }, 'private-secret'), false)
  assert.equal(verifyGoGoPayFields({ ...data, sign:'not-a-signature' }, 'private-secret'), false)
  assert.equal(verifyGoGoPayFields({ ...data, sign }, 'wrong-secret'), false)
  assert.throws(() => canonicalGoGoPayFields({ extra: ['array'] }), /type/)
  assert.throws(() => canonicalGoGoPayFields({ 'bad&key': '1' }), /name/)
})

test('the documented pay-in creation path is never classified as a payout', () => {
  assert.equal(GOGOPAY_PAYIN_CREATE_PATH, '/payin/unifiedorder')
  assert.equal(assertVerifiedDepositEndpoint(
    'https://v202509.gogopay.live' + GOGOPAY_PAYIN_CREATE_PATH,
    [GOGOPAY_PAYIN_CREATE_PATH],
  ), 'https://v202509.gogopay.live/payin/unifiedorder')
})

test('builds properly signed pay-in order payload with two-decimal INR total', () => {
  const order = prepareGoGoPayPayinOrder({
    merchantId: 'T814321724353187', merchantOrderNumber: 'VOLTTEST123',
    amountPaise: 12995, customerName:' Alice Smith ',
    customerMobile:'9999999999', customerEmail:'alice@example.test',
    timestamp:'1765690000', signingSecret:'unit-test-key',
  })
  assert.equal(order.total_fee, '129.95')
  assert.equal(order.customer_name, 'AliceSmith')
  assert.equal(Object.hasOwn(order, 'reply_type'), false, 'PHP default FORM checkout omits reply_type')
  assert.equal(order.notify_url, 'https://www.voltgrow.pro/api/payment-gateways/gogopay/webhook')
  assert.equal(order.sign.length, 32)
  assert.equal(verifyGoGoPayFields(order, 'unit-test-key'), true)
  assert.equal(verifyGoGoPayFields({ ...order, total_fee:'999.95' }, 'unit-test-key'), false)
  assert.equal(Object.hasOwn(order,'signingSecret'),false)
  const explicitUrlMode = prepareGoGoPayPayinOrder({
    merchantId:'T814321724353187', merchantOrderNumber:'VOLTTEST123',
    amountPaise:12995, customerName:'Alice Smith',
    customerMobile:'9999999999', customerEmail:'alice@example.test',
    timestamp:'1765690000', signingSecret:'unit-test-key', replyType:'URL',
  })
  assert.equal(explicitUrlMode.reply_type, 'URL')
  assert.equal(verifyGoGoPayFields(explicitUrlMode, 'unit-test-key'), true)
})

test('pay-in order builder rejects invalid amount, forged callback URL, and non-English names', () => {
  const base = {
    merchantId:'T814321724353187', merchantOrderNumber:'VOLTTEST123',
    amountPaise:1000, customerName:'Alice',customerMobile:'9999999999',
    customerEmail:'alice@example.test', timestamp:'1765690000',signingSecret:'test-secret',
  }
  assert.throws(()=> prepareGoGoPayPayinOrder({...base, amountPaise:10.5}), /amount/)
  assert.throws(()=> prepareGoGoPayPayinOrder({...base, notifyUrl:'https://evil.example'}), /Callback URL/)
  assert.throws(()=> prepareGoGoPayPayinOrder({...base, customerName:'山田太郎'}), /Invalid customer name/)
})

test('GoGoPay PHP sample supports blank optional name/email without requiring extra customer inputs', () => {
  const fields = prepareGoGoPayPayinOrder({
    merchantId:'T814321724353187', merchantOrderNumber:'VOLTPHONE123',
    amountPaise:10000, customerMobile:'9999999999',
    timestamp:'1765690000', signingSecret:'test-secret',
  })
  assert.equal(fields.customer_name, '')
  assert.equal(fields.customer_email, '')
  assert.equal(fields.customer_mobile, '9999999999')
  assert.equal(fields.total_fee, '100.00')
  assert.equal(verifyGoGoPayFields(fields,'test-secret'), true)
  assert.equal(canonicalGoGoPayFields(fields).includes('customer_name='), false)
  assert.equal(canonicalGoGoPayFields(fields).includes('customer_email='), false)
  const form = renderGoGoPayPayinPostForm(fields)
  assert.match(form, /name="customer_name" value=""/)
  assert.match(form, /name="customer_email" value=""/)
  assert.match(form, /name="customer_mobile" value="9999999999"/)
  assert.throws(() => prepareGoGoPayPayinOrder({
    merchantId:'T814321724353187', merchantOrderNumber:'VOLTPHONE123',
    amountPaise:10000, customerMobile:'',
    timestamp:'1765690000', signingSecret:'test-secret',
  }), /Invalid customer mobile/)
})

test('server creates a GoGoPay hosted checkout and avoids sending browser to raw order API', async () => {
  const fields = prepareGoGoPayPayinOrder({
    merchantId:'T814321724353187', merchantOrderNumber:'VGTESTCHECKOUT1',
    amountPaise:10000, customerName:'', customerEmail:'',
    customerMobile:'9999999999', timestamp:'1765690000',
    signingSecret:'unit-test-key', replyType:'URL',
  })
  let requests = 0
  const checkout = await requestGoGoPayCheckout({
    fields, expectedAmountPaise:10000,
    fetchImpl:async (endpoint, options) => {
      requests++
      assert.equal(endpoint, 'https://v202509.gogopay.live/payin/unifiedorder')
      assert.equal(options.method, 'POST')
      assert.equal(options.redirect, 'manual')
      assert.equal(new URLSearchParams(options.body).get('reply_type'), 'URL')
      assert.equal(new URLSearchParams(options.body).get('customer_email'), '')
      return {ok:true, text:async () => JSON.stringify({
        code:0, data:{
          url:'https://v202509.gogopay.live/checkout/abc123',
          order_number:'S12345', real_fee:'100.00',
        },
      })}
    },
  })
  assert.equal(requests,1)
  assert.equal(checkout.checkoutUrl,'https://v202509.gogopay.live/checkout/abc123')
  assert.equal(checkout.providerOrderNumber,'S12345')
  assert.equal(Object.hasOwn(checkout,'paid'), false)
  assert.equal(Object.hasOwn(checkout,'canCreditWallet'), false)
})

test('GoGoPay No available route errno 13 is a classified error, never a payment success', async () => {
  const fields=prepareGoGoPayPayinOrder({
    merchantId:'T814321724353187', merchantOrderNumber:'VGTESTROUTE123',
    amountPaise:10000, customerName:'', customerEmail:'',
    customerMobile:'9999999999', timestamp:'1765690000',
    signingSecret:'unit-test-key', replyType:'URL',
  })
  await assert.rejects(() => requestGoGoPayCheckout({
    fields, expectedAmountPaise:10000,
    fetchImpl:async () => ({ok:true,text:async()=>JSON.stringify({
      code:1,message:'No available route',data:[],errno:13,
    })}),
  }), error => error.status === 503 && error.providerCode === 'NO_AVAILABLE_ROUTE' &&
    /no available collection route/i.test(error.message))
  await assert.rejects(() => requestGoGoPayCheckout({
    fields, expectedAmountPaise:10000,
    fetchImpl:async () => ({ok:true,text:async()=>JSON.stringify({
      code:0,data:{url:'https://untrusted.cashier.example/pay',order_number:'S100',real_fee:'100.00'},
    })}),
  }), error => error.status === 503 && error.providerCode === 'CHECKOUT_HOST_NOT_ALLOWED' &&
    error.checkoutHostname === 'untrusted.cashier.example' && !/https:/i.test(error.message))
  await assert.rejects(() => requestGoGoPayCheckout({
    fields, expectedAmountPaise:10000,
    fetchImpl:async () => ({ok:true,text:async()=>JSON.stringify({
      code:0,data:{url:'https://v202509.gogopay.live/pay',order_number:'S100',real_fee:'101.00'},
    })}),
  }), /different checkout amount/)
  await assert.rejects(() => requestGoGoPayCheckout({
    fields, expectedAmountPaise:10000,
    fetchImpl:async () => ({ok:true,text:async()=>'<html>Not a JSON response</html>'}),
  }),/did not return a checkout URL/)
})

test('an unverified external GoGoPay cashier domain blocks activation until explicitly trusted', () => {
  process.env.GOGOPAY_CONFIG_ENCRYPTION_KEY = '39'.repeat(32)
  const original = process.env.GOGOPAY_CHECKOUT_HOSTS
  delete process.env.GOGOPAY_CHECKOUT_HOSTS
  try {
    const record = {
      merchantId:'T814321724353187', apiBase:'https://v202509.gogopay.live',
      requestedEnabled:true, lastConnectionTestOk:true,lastSignatureTestOk:true,
      lastPayinErrorCode:'CHECKOUT_HOST_NOT_ALLOWED',lastCheckoutHost:'cashier.provider-example.test',
    }
    const unverified = gogopayConfiguration({record,hasSigningKey:true,forAdmin:true})
    assert.equal(unverified.enabled,false)
    assert.equal(unverified.readyToActivate,false)
    assert.equal(unverified.status,'checkout_domain_unverified')
    assert.equal(unverified.prerequisites.cashierHostTrusted,false)
    assert.equal(unverified.lastCheckoutHost,'cashier.provider-example.test')
    assert.equal(gogopayConfiguration({record,hasSigningKey:true}).lastCheckoutHost,undefined,
      'unverified gateway host is admin-only diagnostic')
    process.env.GOGOPAY_CHECKOUT_HOSTS='cashier.provider-example.test'
    const trusted = gogopayConfiguration({record,hasSigningKey:true,forAdmin:true})
    assert.equal(trusted.prerequisites.cashierHostTrusted,true)
    assert.equal(trusted.readyToActivate,true)
    assert.equal(trusted.enabled,false,'a prior checkout incident must still be cleared by the admin')
  } finally {
    if(original === undefined) delete process.env.GOGOPAY_CHECKOUT_HOSTS
    else process.env.GOGOPAY_CHECKOUT_HOSTS=original
  }
})

test('GoGoPay-controlled cashier subdomains are valid but lookalike domains are never trusted', async () => {
  assert.equal(isTrustedGoGoPayCheckoutHost('gogopay.live'), true)
  assert.equal(isTrustedGoGoPayCheckoutHost('checkout.gogopay.live'), true)
  assert.equal(isTrustedGoGoPayCheckoutHost('v202509.gogopay.live'), true)
  assert.equal(isTrustedGoGoPayCheckoutHost('cashier.goGoPay.Live'), true)
  for (const host of ['gogopay.live.evil.example','fakegogopay.live','gogopay-live.example','evil.example','', 'gogopay.live.attacker.net']) {
    assert.equal(isTrustedGoGoPayCheckoutHost(host),false,host)
  }
  assert.equal(isTrustedGoGoPayCheckoutHost('cashier.example',['cashier.example']), true)
  assert.equal(isTrustedGoGoPayCheckoutHost('cashier.example.evil',['cashier.example']), false)
  const parsed = parseGoGoPayPayinOrderResponse({
    code:0,data:{url:'https://cashier.gogopay.live/pay?token=private-123',real_fee:'200.00',order_number:'S123'},
  })
  assert.equal(parsed.checkoutUrl,'https://cashier.gogopay.live/pay?token=private-123')
  assert.equal(parsed.providerOrderNumber,'S123')
  assert.throws(() => parseGoGoPayPayinOrderResponse({
    code:0,data:{url:'https://gogopay.live.evil.example/pay?token=private-123'},
  }), error => error.providerCode === 'CHECKOUT_HOST_NOT_ALLOWED' &&
    error.checkoutHostname === 'gogopay.live.evil.example' &&
    !error.message.includes('private-123'))
})

test('provider order response parser accepts HTTPS checkout but does not conflate an order with payment success', () => {
  const reply = parseGoGoPayPayinOrderResponse({
    code:0, message:'success', data:{url:'https://cashier.example/payment/1',real_fee:'100.00',order_number:'provider1'},
  }, {allowedCheckoutHosts:['cashier.example']})
  assert.equal(reply.checkoutUrl,'https://cashier.example/payment/1')
  assert.throws(()=>parseGoGoPayPayinOrderResponse({code:0,data:{url:'https://evil.example'}}),/not yet trusted/)
  assert.equal(reply.providerAmount,'100.00')
  assert.equal(Object.hasOwn(reply,'paid'), false)
  assert.throws(()=>parseGoGoPayPayinOrderResponse({code:1}),/did not succeed/)
  assert.throws(()=>parseGoGoPayPayinOrderResponse({code:0,data:{url:'javascript:alert(1)'}}),/HTTPS/)
})

test('signed collection query uses the documented form parameters and never payout APIs', () => {
  const args={ merchantId:'T814321724353187', merchantOrderNumber:'VOLTPAY1234', timestamp:'1765690000', signingSecret:'example-key' }
  const query=prepareGoGoPayPayinQuery(args)
  assert.equal(GOGOPAY_PAYIN_QUERY_PATH, '/payin/query')
  assert.deepEqual(Object.keys(query), ['merchantid','out_trade_no','timestamp','sign'])
  assert.equal(verifyGoGoPayFields(query,args.signingSecret),true)
  assert.deepEqual(GOGOPAY_PAYIN_STATUSES, {payin_ing:'pending',payin_success:'successful',payin_fail:'failed'})
})

test('all three signed pay-in statuses classify correctly without crediting wallets', () => {
  const args={merchantId:'T814321724353187',merchantOrderNumber:'VOLTPAY1234',signingSecret:'example-key',expectedAmountPaise:1000}
  for(const [status,expected] of Object.entries(GOGOPAY_PAYIN_STATUSES)){
    const payload={merchantid:args.merchantId,out_trade_no:args.merchantOrderNumber,
      order_number:'S160820402422',total_fee:'10.00',poundage:'2.20',
      account_fee:'7.80',utr:'test-utr',status}
    const response={code:0,data:{...payload,sign:signGoGoPayFields(payload,args.signingSecret)}}
    const result=interpretGoGoPayPayinQueryResponse(response,args)
    assert.equal(result.classification,expected)
    assert.equal(result.canCreditWallet,false)
    assert.equal(result.signatureVerified,true)
    assert.equal(result.amountPaise,1000)
  }
})

test('collection query refuses invalid signatures, merchant IDs, order numbers, and amount mismatches', () => {
  const args={merchantId:'T814321724353187',merchantOrderNumber:'VOLTPAY1234',signingSecret:'example-key',expectedAmountPaise:1000}
  const payload={merchantid:args.merchantId,out_trade_no:args.merchantOrderNumber,
    order_number:'S160820402422',total_fee:'10.00',status:'payin_success'}
  const sign=signGoGoPayFields(payload,args.signingSecret)
  const verify=(data)=>interpretGoGoPayPayinQueryResponse({code:0,data},args)
  assert.throws(()=>verify({...payload,sign:'00000000000000000000000000000000'}),/signature/)
  assert.throws(()=>verify({...payload,sign,total_fee:'20.00'}),/signature/)
  assert.throws(()=>verify({...payload,sign,merchantid:'T999999999999999'}),/signature/)
  assert.throws(()=>verify({...payload,sign,status:'payout_success'}),/signature/)
  assert.throws(()=>verify({...payload,sign:signGoGoPayFields({...payload,total_fee:'20.00'},args.signingSecret),total_fee:'20.00'}),/amount/)
  assert.throws(()=>verify({...payload,sign:signGoGoPayFields({...payload,status:'payout_success'},args.signingSecret),status:'payout_success'}),/Unrecognized/)
  assert.throws(()=>interpretGoGoPayPayinQueryResponse({code:1,data:{...payload,sign}},args),/unsuccessful/)
})

test('provider query is read-only, form encoded and validates signed response without settling money', async () => {
  const args={merchantId:'T814321724353187',merchantOrderNumber:'VOLTPAY1234',signingSecret:'example-key',expectedAmountPaise:1000}
  const payload={merchantid:args.merchantId,out_trade_no:args.merchantOrderNumber,
    order_number:'S160820402422',total_fee:'10.00',status:'payin_success'}
  let requests=0
  const fetchImpl=async (endpoint, options)=>{
    requests+=1
    assert.equal(endpoint,'https://v202509.gogopay.live/payin/query')
    assert.equal(options.method,'POST')
    assert.equal(options.redirect,'error')
    assert.equal(options.headers['Content-Type'],'application/x-www-form-urlencoded')
    const form=new URLSearchParams(options.body)
    assert.equal(form.get('merchantid'),args.merchantId)
    assert.equal(form.get('out_trade_no'),args.merchantOrderNumber)
    assert.equal(verifyGoGoPayFields(Object.fromEntries(form),args.signingSecret),true)
    return {ok:true,text:async()=>JSON.stringify({code:0,data:{...payload,sign:signGoGoPayFields(payload,args.signingSecret)}})}
  }
  const result=await queryGoGoPayPayinOrder({...args,fetchImpl})
  assert.equal(requests,1)
  assert.equal(result.classification,'successful')
  assert.equal(result.canCreditWallet,false)
})

test('PHP hosted pay-in flow is a signed, escaped HTML form POST, not an API JSON redirect', () => {
  const order=prepareGoGoPayPayinOrder({
    merchantId:'T814321724353187', merchantOrderNumber:'VOLTFORM123',
    amountPaise:10000, customerName:'Alice Smith',
    customerMobile:'9999999999', customerEmail:'alice@example.test',
    timestamp:'1765690000', signingSecret:'unit-test-key',
  })
  const html=renderGoGoPayPayinPostForm(order)
  assert.match(html, /action="https:\/\/v202509\.gogopay\.live\/payin\/unifiedorder" method="post"/)
  assert.match(html, /name="merchantid" value="T814321724353187"/)
  assert.match(html, /name="total_fee" value="100\.00"/)
  assert.match(html, /name="sign" value="[a-f0-9]{32}"/)
  assert.match(html, /gogopay-order'\)\.submit\(\)/)
  assert.equal(html.includes('unit-test-key'), false)
  assert.equal(html.includes('reply_type'), false)
  assert.throws(() => renderGoGoPayPayinPostForm({ ...order, notify_url:'https://bad.example' }), /callback URL/)
  assert.throws(() => renderGoGoPayPayinPostForm({ ...order, malicious:'bad' }), /Unexpected field/)
})

test('PHP signature whitespace is preserved while checkout HTML escapes attributes', () => {
  const base=prepareGoGoPayPayinOrder({
    merchantId:'T814321724353187', merchantOrderNumber:'VOLTFORM123',
    amountPaise:10000, customerName:'Alice Smith',
    customerMobile:'9999999999', customerEmail:'alice@example.test',
    timestamp:'1765690000', signingSecret:'unit-test-key',
  })
  const fields={...base, customer_email:'a"@example.test'}
  const html=renderGoGoPayPayinPostForm(fields)
  assert.match(html, /a&quot;@example\.test/)
  assert.equal(html.includes('value="a"@example.test"'), false)
})
