# VoltGrow

VoltGrow is a mobile-first wealth platform starter. It includes a React/Vite client and an Express/MongoDB API for account, plan, wallet, referral and administrator workflows.

## Run locally

Install the client and API dependencies:

```bash
npm install
npm --prefix server install
```

Copy `server/.env.example` to `server/.env`, configure a MongoDB replica-set URI, and start the API and client in separate terminals:

```bash
npm run dev:api
npm run dev
```

## Included in this starter

- A responsive dashboard with a persistent top header and icon bottom app bar
- Five selectable themes: Emerald Luxe, Obsidian Gold, Ivory Champagne, Midnight Sapphire and Burgundy Rose
- Dedicated investment plan profiles, wallet, referral and profile screens
- A three-level referral overview
- Mobile OTP sign-in using the Fast2SMS API adapter or a development-only demo mode
- MongoDB-backed user profiles, plan applications, deposits, withdrawals, transfers, wallet ledger and audit trail
- Retry-safe wallet requests using idempotency keys
- Three-level referral tree with counts across the full network
- Member-to-admin support chat with automatic message refresh
- Admin screens for users, plans, deposits, withdrawals, applications, payment instructions, ledger and audit review
- Admin content manager for news, banners, work area, about, services, investors, partners, socials, menu items, logo and icon records
- Published news on the dashboard and the bundled official VoltGrow logo/icon in the app shell
- Email verification through configured SMTP

## Integration status

### Configure authentication

For local UI development, `AUTH_MODE=demo` uses the `DEMO_OTP` value in `server/.env`. Demo mode is disabled automatically in production. For real OTP delivery, set `AUTH_MODE=fast2sms`, `FAST2SMS_API_KEY`, and `FAST2SMS_OTP_ID` on the server. Fast2SMS requires a 10-digit Indian number, an OTP template ID and the authorization header; see its [Send OTP](https://docs.fast2sms.com/reference/send-otp) and [Verify OTP](https://docs.fast2sms.com/reference/verify-otp) API references.

Set `ADMIN_MOBILE` to the administrator's 10-digit number. That account receives the admin role after OTP verification. Set SMTP variables to enable email verification. Never put provider keys in browser code or `VITE_*` variables.

### Money movement and plans

Deposit requests wait for admin confirmation of the external payment reference. Withdrawals reserve the user's available balance and require admin review; payout is recorded after an administrator confirms it. Internal wallet transfers and plan application acceptance use MongoDB transactions. Use MongoDB Atlas or another replica-set deployment for those transactions. Deposit methods currently show administrator-managed payment instructions; no payment gateway or payout provider is connected.

Plans are managed in the admin panel. They have no default return figures or referral commissions. The three-level referral tree records referred accounts; reward rules are not enabled. Publish only products and terms your organisation is authorised to offer, and connect a payment provider only after its merchant account and required regulatory arrangements are in place.

The content manager supports separate language codes per item, but the application interface currently ships in English. Add reviewed translations before offering other interface languages. Support chat persists messages in MongoDB and polls for replies while the chat screen is open.

The app has a basic operational MVP; live SMS, SMTP, MongoDB and payment accounts still require their own credentials and provider-side setup. App data are stored in MongoDB after it is configured.


## Premium themes and administrator publication

VoltGrow includes five fully separated mobile visual themes:
**Emerald Luxe**, **Obsidian Gold**, **Ivory Champagne**,
**Midnight Sapphire**, and **Burgundy Rose**.

The entire app uses one **globally active** theme stored in
`PlatformSettings.activeTheme` in MongoDB (default: `emerald`).
Members cannot override the live theme. Authenticated administrators
can visit **Admin → Themes**, select one of five mobile phone previews,
then click **Publish live theme**. The selection is applied immediately
to the API, saved to the audit log, and picked up on subsequent client
reloads, tab focus, or an automatic 60-second poll.

- `GET /api/settings` returns `activeTheme` and public settings.
- `PATCH /api/admin/theme` accepts
  `{ "activeTheme": "emerald" | "obsidian" | "ivory" | "sapphire" | "burgundy" }`.
- Publication requires a valid admin session and records a
  `theme.published` audit event.
- Theme palette and mock screen previews are in `src/premium.css`;
  components and the publisher UI are in `src/App.jsx`.
- The previews use **illustrative, not account, balance figures**.
  Actual application balances are always loaded from the API.

## Connect Vercel frontend and Render API

**Frontend (Vercel)**: deploy this repository's root as a **Vite** app.
Use `npm ci` and `npm run build`, output directory `dist`.

Set this Vercel environment variable in **Production** (and appropriate Preview):

```env
VITE_API_URL=https://YOUR-RENDER-SERVICE.onrender.com
```

The frontend automatically appends `/api`; an existing `/api` suffix
is also accepted. As Vite bakes this value into the static build,
redeploy after changing it.

**API (Render)**: deploy the `server` directory with
`npm ci` (build command) and `npm start` (start command).
Set the following in the Render environment, using your real values:

```env
NODE_ENV=production
MONGODB_URI=<Atlas replica-set SRV connection string>
JWT_SECRET=<secret string with at least 32 characters>
CLIENT_ORIGIN=https://YOUR-VERCEL-FRONTEND.vercel.app
AUTH_MODE=fast2sms
FAST2SMS_API_KEY=<Render secret>
FAST2SMS_OTP_ID=<your OTP template ID>
ADMIN_MOBILE=<your designated administrator's 10-digit mobile>
```

Do **not** put database credentials, JWT keys, or Fast2SMS credentials
in the Vercel frontend. The `CLIENT_ORIGIN` value must match the
frontend's exact browser origin (protocol and host, without a path).
The API uses cross-origin credentialed requests for session cookies.
Configure HTTPS for both services; cross-site browser policies may
require a same-origin proxy for reliably persistent sessions.

Verify `GET https://YOUR-RENDER-SERVICE.onrender.com/api/health`
returns `{ "ok": true, "service": "arvo-api" }`, then test mobile OTP
login, profile, published theme, and user wallet requests from the
actual frontend domain. The health endpoint verifies that the Express
app started, **not** every Fast2SMS or downstream database operation.

A GitHub Actions verification workflow at
`.github/workflows/verify.yml` checks the Vite production build and
syntax of API source files on pushes to `main`.


## Automatic inactivity sign-out

Members and administrators are automatically signed out after **30 minutes of no user interaction**. Keyboard, pointer, touch and wheel activity renew a rolling 30-minute session via `POST /api/auth/activity` (throttled in the browser). The server issues cookies/JWTs that expire after 30 minutes; background data refresh and polling never renew them. Inactive or backgrounded tabs are checked when resumed, while a shared browser-storage timestamp lets activity in another open tab count. Signing out in one tab signs out other tabs. After idle expiry, the user is returned to sign-in with an explanatory message.

Existing 30-day JWTs older than 30 minutes are rejected after this change. This is intentional to enforce the new security policy.

## Domain and brand

VoltGrow's public website uses `https://www.voltgrow.pro` (with `voltgrow.pro` redirecting to www). The official supplied logo is embedded in `public/voltgrow-logo.svg`, while the cropped VG emblem is in `public/voltgrow-icon.svg`. The URL used for new referral links and email verification is the canonical domain. Vercel forwards `/api/*` to the legacy Render service through `vercel.json`, preserving backend service and cookie identifiers while presenting the VoltGrow brand. Set the Vercel frontend build variable `VITE_API_URL=/api` to use the same-domain reverse proxy. Do not modify existing JWT issuer/audience or cookie names without a deliberate session migration.

## GoGoPay — preparation and current status

Merchant information provided:
- Merchant ID: `T814321724353187`
- Provider API origin: `https://v202509.gogopay.live`
- Private ShowDoc API specification: `https://www.showdoc.com.cn/jltech`

The password-protected documentation project index is accessible. It lists
signing, pay-in order creation, payment callback and payment status query.
However, the full contents of those pages could not be reliably retrieved.
The merchant signing key and exact endpoint requirements are also missing.

**GoGoPay is intentionally NOT yet active for payments.** This prevents
unverified checkout creation, unauthenticated callback credit, false success
after browser redirects, or accepting unverified transaction references.

The backend integration boundary lives in `server/src/gogopay.js`.
Its account-independent provider readiness is exposed through
`GET /api/payment-gateways/gogopay` (requires login), while attempts to
create a checkout via `POST /api/payment-gateways/gogopay/checkout`
return HTTP 503 until the complete verified adapter is implemented.
The `gogopay` method key cannot be used for manual deposit submissions
or created through administrator payment-method settings.

Render server-only configuration:

```env
GOGOPAY_MERCHANT_ID=T814321724353187
GOGOPAY_API_BASE=https://v202509.gogopay.live
```

The administrator can see provider configuration readiness in
**Admin → Settings**. Users can see the gateway's unavailability
within the deposit modal; existing manual deposit options are unchanged.

To enable verified online payments, obtain complete copies of the provider's
signing, pay-in creation, callback and query documentation and provide the
merchant signing secret through a secure server-side secret store, not chat
or frontend code. Confirm INR support, order amount units, callback
acknowledgement, and test account details. Then implement signature checking,
order idempotency, amount/currency matching, atomic one-time wallet credits,
independent reconciliation and negative/security testing before activation.
Automatic withdrawal/payout integration is not included.


### GoGoPay pay-in adapter progress (14 December 2026)

The merchant-provided ShowDoc screenshots establish:

- **Collection order creation:** `/payin/unifiedorder`. The documented fields
  include `merchantid`, `out_trade_no`, `total_fee`, `notify_url`,
  `reply_type`, `timestamp`, `customer_name`, `customer_mobile`,
  `customer_email`, and `sign`. The illustrated success response has
  `code: 0` and `data.url`, `data.real_fee`, `data.order_number`.
- **Signature algorithm:** skip blank parameters and `sign`, trim outer spaces,
  sort ASCII parameter names in ascending order, join `key=value` with `&`,
  append `&key=<merchant-signing-secret>`, then compute lowercase MD5.
- **Separate operations:** the ShowDoc `/payout/unifiedorder`,
  `/payout/balance` and `payout_ing/payout_success/payout_fail` examples
  refer to **payouts** and must not be reused for deposit crediting.

`server/src/gogopay.js` now contains independently testable pure functions for
signature canonicalization, signing, constant-time validation, signed **pay-in
request preparation**, HTTPS response URL parsing, and explicit pay-in endpoint
allowlisting. These functions do **not** contact the provider or credit money.

An admin-only `POST /api/admin/gogopay/signature-check` runs a local
round-trip and tamper-detection test using the encrypted merchant secret; it
returns only pass/fail, never the raw key or signature. Admin → Payment Gateway
shows this separately from the provider host connectivity check.

**Still required before collecting payments:** full pay-in callback page
(including success/failure status field values, POST encoding and signed
parameter list), the pay-in order-query request/response specification,
merchant-supplied live test or sandbox access, provider signature acceptance
verification, safe one-time wallet settlement and dispute/reversal handling.
No payout API is used for recharge. `PROVIDER_PROTOCOL_VERIFIED=false` and
the checkout/activation endpoints intentionally remain closed.


### Verified collection-query documentation (user screenshots)

The provided **Collection and Inquiry** pages show:

- POST form `https://v202509.gogopay.live/payin/query`.
- Required signed request fields `merchantid`, `out_trade_no`, `timestamp`, `sign`.
- Query result `code: 0` means the **query request succeeded**, not that a payment settled.
- Signed `data.status` values are `payin_ing` (pending),
  `payin_success` (successful), and `payin_fail` (failed).
- Signed response identifiers include `merchantid`, `out_trade_no`,
  `order_number`, `total_fee` and `sign`. `total_fee` is the amount
  actually paid by the customer and must match the local expected order.

An admin-only, **read-only** `POST /api/admin/gogopay/query` diagnostic
accepts `{ "merchantOrderNumber": "...", "expectedAmount": "100.00" }`
and sends a signed form request to the fixed provider endpoint. It rejects
unsigned/tampered response data, mismatching merchant/order IDs, unknown
statuses, invalid amounts, and amount mismatch. It returns a sanitized
diagnostic, records a safe audit event and **never credits wallets**.
Admin → Payment Gateway includes a form for querying an authorized existing
provider order.

The screenshots above are **not** the pay-in callback specification.
Real checkout remains disabled until authenticated callback processing,
idempotent atomic wallet settlement, reversal handling, and provider-approved
test payments are fully implemented and validated.


### Compatibility corrections from GoGoPay PHP sample

The merchant-provided PHP integration source is the reference for the following
behavior, which is now covered by automated test vectors:

1. `get_sign()` removes the `sign` property, calls `ksort()`, skips
   `empty()` values (including `"0"`), and signs the remaining
   exact `key=value&` pairs plus `key=<secret>` using **lowercase MD5**.
   The PHP code does not trim values inside the signer, so the Node signer
   preserves supplied bytes; form preparation sanitizes outgoing data
   separately. The secret stays on the backend.
2. `get_form_post()` submits a browser **POST HTML form** to
   `/payin/unifiedorder`. `reply_type` is omitted for the default
   FORM submission, matching the PHP example. Explicit URL mode remains
   available as a separate documented option, not the default. The
   `renderGoGoPayPayinPostForm()` helper escapes HTML attributes and uses
   a fixed provider endpoint; it is **not yet exposed to customers**.
3. `get_curl_post()` submits application/x-www-form-urlencoded form data
   server-to-server to `/payin/query`. The provided PHP source also
   demonstrates `/payout/*` endpoints, but these must **not** be used for
   customer deposits.
4. The sample disables SSL certificate and host verification in cURL.
   VoltGrow **does not** reproduce that unsafe behavior; Node fetch
   retains HTTPS certificate validation.

This clarifies request construction but does not describe the provider's
authenticated **pay-in webhook** or prove real settlement. Live
activation and automatic wallet credit remain disabled until provider
callback format, atomic idempotent settlement, dispute handling and approved
test payments are verified.


## Automatic GoGoPay wallet settlement — implementation and activation boundary

The GoGoPay pay-in accounting path is implemented but **production money
collection is still disabled** until the provider approves and passes a real
test order. Neither the UI nor a configuration write can bypass that gate.

### Financial flow (when provider-verified and activated)

1. A signed-in customer with an English-letter profile name and verified email
   requests an INR amount; the server validates merchant limits and an
   `Idempotency-Key`.
2. One transaction stores the local `Deposit` and
   `GatewayPaymentOrder` before returning a PHP-compatible signed
   `POST /payin/unifiedorder` HTML form payload.
3. GoGoPay can notify `POST /api/payment-gateways/gogopay/webhook`
   using `application/x-www-form-urlencoded`; callbacks are checked
   against the server-side merchant signing secret, expected amount and
   locally stored order.
4. The webhook is only a trigger, never proof of settlement. The backend
   independently signs `POST /payin/query` and validates the response's
   signature, merchant, order number, amount and `payin_success` status.
5. One MongoDB ACID transaction changes the payment order to `credited`,
   accepts the matching deposit, increments `Wallet.availablePaise`, and
   posts exactly one `LedgerEntry`. The ledger has a unique per-deposit
   credit index; merchant orders, idempotency keys, deposit IDs and
   nonblank provider order references also have database uniqueness
   constraints. Repeated requests cannot add another credit.
6. If the callback is delayed, an enabled service periodically rechecks
   pending locally created orders via the signed query. Pending/failed
   responses never credit funds. A changed status after crediting is
   flagged for manual investigation, not silently debited.
7. The customer's Wallet screen polls while visible so verified credits
   appear without manual refresh.

The `server/test/gogopay-settlement.db.test.js` suite runs against
a temporary replica-set MongoDB in GitHub Actions; it verifies a real
atomic wallet+deposit+ledger credit, replay resistance, negative amount
checks and reversal flagging. It never contacts production or the
payment gateway.

### Remaining live acceptance checks

- Confirm the precise GoGoPay **pay-in callback** fields, format, retry
  policy and `success` acknowledgment with the provider.
- Verify merchant production IP/channel restrictions, accepted customer
  fields and any return navigation for the original FORM checkout.
- Perform a provider-approved test deposit end-to-end and confirm the
  signed order query, transaction amount, callback delivery, one-time wallet
  credit, duplicate callback, delayed callback, and reversal procedures.
- Audit the refund/chargeback operations and complete any applicable
  legal/compliance reviews before collecting customer deposits.
- Only after successful external verification should the explicit
  production protocol gate be lifted and the administrator activation
  enabled.

The environment-stored merchant key is not exposed in source, in browser
JavaScript, or in logs. TLS verification must remain enabled.


## Production GoGoPay rollout — current procedure (supersedes historical progress notes)

**Code readiness is not merchant activation.** The live customer-payment API,
signing, signed callback, signed provider status query, MongoDB transactional
wallet credit, duplicate/replay protection, and reversal-alert handling are
implemented. Public collection is **off until a real paid onboarding payment
has been verified**.

### Administrator-controlled production onboarding

1. Go to **www.voltgrow.pro → Admin → Payment Gateway**.
2. Save the merchant ID `T814321724353187`, the fixed HTTPS GoGoPay
   origin and the encrypted signing key; do not paste secrets into a chat.
   Run both connectivity and local MD5 signing checks.
3. Obtain GoGoPay's explicit approval of this merchant for live INR
   collection and enter the **actual approval reference** in the new
   Provider Onboarding section. The admin attestation is logged and is
   not proof of provider settlement.
4. Use **Open real payment checkout** in the admin. This is a REAL,
   paid `POST /payin/unifiedorder` transaction (not a simulation).
   Only an administrator can do this before public activation; its
   amount is limited to INR 1,000 and the provider's configured minimum.
5. Verify actual provider callback delivery and signed
   `POST /payin/query` success. The backend stores one credited
   activation order, a verified callback timestamp, the provider order
   reference, and an ACID wallet-and-ledger posting. **Do not manually
   set these flags**. The merchant should cross-check the settlement
   with their GoGoPay dashboard.
6. The admin can now click **Activate GoGoPay**, provided the two
   network/signature checks and onboarding reference are also valid.
   The activation API independently checks that the canary order really
   exists, was credited and received a signed callback. Customer
   checkout is otherwise disabled.

### Fault tolerance and idempotency

- Callback: `POST /api/payment-gateways/gogopay/webhook`
  (form-urlencoded), verifies signature, merchant, order, amount and
  pay-in status, then runs an independent provider query.
- Customer recovery:
  `POST /api/payment-gateways/gogopay/refresh-pending`
  queries only the authenticated member's local pending orders at a
  limited rate. The Wallet screen invokes it while visible.
- Backend timer: checks pending payments and a bounded window of recent
  credited payments. A delayed failed/reversed payment creates an
  exception and **suspends new collections**. Existing wallet credits
  are never silently deleted; finance must investigate.
- Optional external scheduler:
  `POST /api/internal/gogopay/run` with
  `Authorization: Bearer <GOGOPAY_RECONCILE_SECRET>`. Configure
  `GOGOPAY_RECONCILE_SECRET` securely on the backend and use a separate
  always-on scheduler. A secret shorter than 40 characters is rejected.
- MongoDB ACID transactions and unique indexes ensure a repeated
  callback or query cannot credit a deposit twice. Query failure never
  counts as payment success.

### Critical hosting requirement

The current Render `arvo-api` service is on the **Free** instance
tier. It may sleep and is not adequate for a reliably always-on payment
webhook and reconciliation worker. Move the API to an approved always-on
plan and configure the independent scheduler **before accepting public
deposits**. No hosting upgrade is performed automatically.

### Provider documentation still to confirm

The merchant-supplied PHP sample proves the pay-in POST form, signature
canonicalization and `/payin/query` request contract. It does not
prove the live provider callback's exact pay-in payload, supported INR
channel, reconciliation SLAs, refund policy or settlement confirmation.
An actual provider-approved onboarding payment and matching merchant
statement are required; never rely on local tests alone.

This application processes actual financial balances. Review applicable
payment-provider terms, financial compliance requirements and settlement
controls before public activation.
