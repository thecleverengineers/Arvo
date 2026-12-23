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

Wallet deposits use GoGoPay pay-in collection exclusively when the merchant gateway is active. A new checkout is created server-side; only an independently signed and verified successful pay-in query can post the matching wallet credit, and the deposit and ledger are committed atomically. Rejected/unknown provider orders do not credit wallets. Withdrawals reserve the user's available balance and require administrator review; automated payouts are not integrated. Internal transfers and plan application acceptance use MongoDB transactions, which require a replica-set deployment.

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

## GoGoPay pay-in — production integration status

**As of 16 December 2026:** Merchant `T814321724353187` and the API origin
`https://v202509.gogopay.live` are configured. Live collection is
**paused**, because a real customer checkout returned:

```json
{"code":1,"message":"No available route","data":[],"errno":13}
```

This is an actual response from GoGoPay, not a software installation error.
The exact cause is not documented in the merchant-provided PHP example.
Confirm the active INR pay-in channel for this merchant, allowable amounts,
whether `reply_type=URL` is supported, and any merchant / source-IP routing
requirements with GoGoPay. The local label `Gpay` is only a configuration
label; it does not establish that a provider payment route is active.

### Checkout implementation

1. An authenticated user submits an INR amount and an idempotency key to
   `POST /api/payment-gateways/gogopay/checkout`.
2. The server validates the merchant and the amount. A `Deposit` and
   `GatewayPaymentOrder` are created atomically before any provider call.
3. The server signs the documented `POST /payin/unifiedorder` form using the
   merchant's encrypted server-side secret, matching the supplied PHP
   `get_sign()` semantics. Unlike the original PHP browser-form example,
   the backend requests `reply_type=URL`, parses the provider JSON and
   accepts only an allowlisted HTTPS hosted cashier URL.
4. The browser receives only `checkoutUrl` and `merchantOrderNumber`.
   It never posts directly to the raw order API or exposes the merchant
   signing key. The URL is stored securely for idempotent retries.
5. If GoGoPay reports `errno:13`, the backend stops new checkouts and
   displays a clear provider-route error. Existing orders remain eligible
   for signed reconciliation. Unknown provider errors never credit wallets.
6. GoGoPay may host its cashier on an origin other than its API domain;
   administrators must verify such a cashier domain with the provider
   and configure the server-only `GOGOPAY_CHECKOUT_HOSTS` environment
   variable as a comma-separated list of trusted hostnames. Do not add
   arbitrary domains based only on remote responses.

### Automatic wallet settlement

- `POST /payin/query` sends signed `merchantid`, `out_trade_no`,
  `timestamp` and `sign`. Only a signed, independently verified
  `payin_success` response with matching merchant, local order,
  amount in paise and provider order number authorizes settlement.
- `payin_ing` means pending and `payin_fail` means failed;
  `code:0` only means the provider **query** succeeded.
- The asynchronous callback endpoint is
  `https://www.voltgrow.pro/api/payment-gateways/gogopay/webhook`.
  The callback is authenticated and then independently verified by
  signed server-to-server order inquiry; a callback or browser redirect
  by itself cannot credit a wallet.
- A MongoDB transaction accepts the deposit, increases the correct
  wallet available balance, posts one ledger credit, enqueues applicable
  referral rewards and writes an audit entry. Unique indices and
  transaction retries prevent duplicate credit from polling, duplicate
  callbacks and concurrent requests.
- Signed background reconciliation and an authenticated customer's
  Wallet refresh can recover a successful payment when its callback is
  delayed or missing, even if the merchant later pauses new checkout.
- Provider reversals are flagged for review and suspend new collection;
  existing funds are not silently debited.

### Tests and remaining third-party dependency

The GitHub CI suite performs a real MongoDB replica-set transaction test:
a provider-created checkout, an independently signed simulated
`payin_success` query, exactly one wallet+ledger credit and an
idempotent repeat. It also tests `errno:13`, rejected/untrusted cashier
URLs and mismatched amounts. **These are engineering tests, not evidence
that GoGoPay has processed any successful real payment.**

The vendor's active collection route and the actual callback/checkout URL
format remain unverified. Public collection must remain suspended until the
provider confirms the route, and an authorized small transaction completes
with one credit in VoltGrow and an identifiable success in the merchant
dashboard. Do not issue test payments repeatedly while GoGoPay returns
`No available route`. Use an always-on payment backend and independent
reconciliation scheduler for reliable production collection.

GoGoPay payout APIs (`/payout/*`) are not used for customer wallet deposits.


## Checkout error handling and domain trust (16 December 2026)

This section supersedes earlier notes about generic checkout failures.

- A real GoGoPay `/payin/unifiedorder` response can return a hosted cashier URL
  on a different hostname from the API endpoint. At 19:54 IST on 16 December
  2026, a ₹200 checkout failed in VoltGrow because its returned hostname was
  not present in the merchant server's cashier-host allowlist.
- `parseGoGoPayPayinOrderResponse` now accepts HTTPS pages at
  `gogopay.live` and any subdomain of `gogopay.live`, **not** lookalike
  hostnames such as `gogopay.live.attacker.example`.
- Any hostname outside that provider-owned domain is rejected until its exact
  lowercase hostname is explicitly confirmed by GoGoPay and placed in the
  server-side `GOGOPAY_CHECKOUT_HOSTS` comma-separated environment variable.
  Never automatically trust all HTTPS URLs returned by an unsigned gateway
  order-creation response. Only the rejected HOSTNAME (not URL with tokens) is
  recorded in `GatewayConfiguration.lastCheckoutHost` and shown to the admin.
- A rejected hostname returns a classified `CHECKOUT_HOST_NOT_ALLOWED`
  response and suspends NEW customer collection. Signed queries continue to
  reconcile any already-created payment order.
- The customer deposit modal rechecks `/api/payment-gateways/gogopay` on
  open, focus, and at intervals, and before each new payment. It never shows
  Available based solely on a cached platform settings response.
- Provider `NO_AVAILABLE_ROUTE` incidents remain a **distinct** provider
  routing failure; their reason is shown clearly and checkout stays paused.
  The periodic reconciler also backs off unconfirmed pending orders for
  15 minutes and skips definitely rejected no-route orders. Only a
  server-side signed `payin_success` query can add a wallet credit.
- No merchant approval reference is required by the merchant-provided
  GoGoPay PHP protocol. Do not introduce an invented provider onboarding
  approval gate.

**Deployment policy:** Updating the cashier allowlist does not prove that
payment has been successfully settled. Confirm the provider's official
cashier domain and complete a real, authorized end-to-end test before claiming
live wallet crediting is verified.


## Automatic GoGoPay IMPS withdrawals

The backend implements the merchant-provided **GoGoPay payout (代付)** API:

- `POST https://v202509.gogopay.live/payout/unifiedorder`: submit a bank
  transfer after reserving a verified member wallet balance.
- `POST https://v202509.gogopay.live/payout/query`: independently verify
  `payout_ing`, `payout_success`, and `payout_fail`.
- `POST https://www.voltgrow.pro/api/payment-gateways/gogopay/payout-webhook`:
  receive a signed form-urlencoded notification and reconcile with a fresh
  server-side signed payout query. Respond with literal lowercase `success`
  after a verified and reconciled notification.
- `POST /api/withdrawals`: authenticated member, six-digit MPIN and an
  `Idempotency-Key`. Fields:
  `{ amount, payoutMethod: 'Bank transfer', bankAccountNumber, ifsc, customerName, customerEmail, mpin }`.
  IMPS bank transfers are supported; **there is no UPI payout API** in the
  supplied integration. Existing historical manual withdrawal rows remain
  available for reporting.
- `POST /api/withdrawals/:id/refresh`: member can request an independent
  signed status check for their own pending IMPS payout.
- `PATCH /api/admin/gogopay/payout-activation` with
  `{ enabled: true/false, minAmount, maxAmount }`: explicit admin-controlled
  payout switch, independent of the deposit switch. **Defaults OFF**.
- `GET /api/admin/gogopay/payout-orders` and
  `POST /api/admin/gogopay/payout-orders/:id/reconcile`: masked payout
  status and signed reconciliation. Admin cannot override an automated
  payout by manually marking it paid/rejected.

**Do not activate automatic transfers without verifying that the merchant
has an enabled IMPS payout channel, sufficient merchant payout balance,
beneficiary validation requirements, bank restrictions, transaction limits,
fees and regulatory permissions.** The software rollout does not execute
or certify any real bank transfer. The admin switch is OFF by default.

### Automatic settlement safeguards

1. The account holder, IFSC, bank number, member mobile and email are
   validated. Raw account numbers are stored only in an AES-GCM encrypted
   beneficiary snapshot; user wallet/admin history only shows the last
   four digits.
2. The member enters a verified MPIN. The full withdrawal and reserved
   wallet debit are created in a **single MongoDB transaction**, along with
   a unique merchant payout order number and one hold ledger entry.
3. The external `/payout/unifiedorder` request is sent **outside** the
   transaction. A conditional `queued → submitting` database transition
   guarantees the same local order is never submitted twice. Network timeouts
   leave money reserved; they are NEVER automatically retried as new payouts.
4. Both provider callbacks and background reconciliation query the
   `/payout/query` endpoint using the server-stored signing key. Only a
   valid signed result matching merchant ID, order number, amount and provider
   order ID can settle the money.
5. On `payout_success`, a single MongoDB transaction moves the reserved
   funds out of the wallet, marks the withdrawal paid, and posts the hold
   ledger entry. A UTR is saved for member/admin reference.
6. On confirmed `payout_fail`, the same ACID transaction releases the
   reserved funds, credits the available wallet and records a uniquely
   indexed refund ledger entry. Replays cannot double-refund.
7. Conflicting post-settlement statuses trigger `review_required`, suspend
   new automatic payouts and **never silently credit/refund customer funds**.
8. Automated reconciliation runs through the backend timer and existing
   secret-authenticated `POST /api/internal/gogopay/run` scheduler. Unsure
   submitted orders are queried, never sent again. Still-unsubmitted
   `queued` orders resume only while payout automation remains enabled.
9. Risk limits: max one unsettled payout per member; a fixed daily cap of
   ₹25,000 per member; configurable per-payment IMPS min/max limits.
10. Provider merchant key rotation is blocked while withdrawals are unsettled.
    Signatures and bank account details must never appear in logs.

### Production readiness

The code and MongoDB transaction tests can be complete while provider IMPS
disbursement is **not yet proven**. Confirm a controlled real payout against
the provider merchant statement and receiving bank account before allowing
customer withdrawals. Move the backend off an idling/free hosting tier and
configure a reliable external scheduler, monitoring and operational support.
