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


## GoGoPay — direct pay-in integration (current)

The GoGoPay merchant PHP example supplied to the developer defines the pay-in
flow. **No merchant onboarding approval reference, special registration ticket,
or paid activation canary is required by this application.** An earlier
onboarding/canary requirement was imposed by VoltGrow and has been removed.

### Production request paths

- Pay-in checkout: browser `POST https://v202509.gogopay.live/payin/unifiedorder`
  with form fields `merchantid`, `out_trade_no`, `total_fee`,
  `notify_url`, `timestamp`, `customer_name`, `customer_mobile`,
  `customer_email` and `sign`. `reply_type` is omitted for the PHP
  example's default HTML form mode.
- Signed status inquiry: server `POST https://v202509.gogopay.live/payin/query`
  with `merchantid`, `out_trade_no`, `timestamp`, `sign`.
  In the supplied documentation, `payin_ing` is processing,
  `payin_success` successful and `payin_fail` unsuccessful.
  `code:0` alone does **not** prove the customer paid.
- Callback URL, supplied in `notify_url`:
  `https://www.voltgrow.pro/api/payment-gateways/gogopay/webhook`.
  Signed callbacks trigger an independent signed pay-in query; a callback
  by itself never adds money. The exact real-world provider callback
  payload still needs to be observed in production.
- The PHP `get_sign()` canonicalizer excludes `sign` and PHP-empty values
  including `"0"`, sorts ASCII parameter keys, concatenates exact
  `key=value&` pairs, appends `key=<merchant signing secret>`, then
  generates lowercase MD5. Keep HTTPS/TLS verification enabled.
- Do **not** use `/payout/unifiedorder`, `/payout/query` or
  `payout_success` for deposits.

### Direct activation

Admin → Payment Gateway → configure merchant settings and encrypted signing
key → run local signature test → run provider host connectivity check →
**Activate GoGoPay**. There is no approval reference or paid-customer
verification required before clicking Activate. The API independently
validates merchant format, approved provider origin, encryption storage,
signing-key availability, successful local signature self-test and provider
host reachability. Only authenticated administrators can change activation.
Saving or rotating a gateway credential deactivates future checkout; existing
payments remain eligible for signed reconciliation.

### Automatic wallet credit rules

- Create a unique local `GatewayPaymentOrder` and matching `Deposit`
  in a MongoDB transaction before returning a signed browser checkout form.
- Only an independent server-originated `/payin/query` success with a valid
  provider MD5 signature, matching merchant ID, matching local order,
  matching positive amount in INR paise and valid provider order reference
  can proceed to settlement.
- Atomic MongoDB wallet/deposit/ledger posting plus unique indexes prevents
  double credits from repeated provider callbacks or concurrent queries.
- Browser wallet refresh, the Express worker, and the optional
  `/api/internal/gogopay/run` authenticated scheduler can independently
  reconcile pending orders. Query errors keep orders pending.
- A later provider reversal or contradictory payment status is flagged for
  investigation and can suspend new checkouts; money is never silently
  deducted from a member wallet.

### Deployment and verification

`server/test/gogopay-settlement.db.test.js` exercises an isolated MongoDB
replica-set settlement, duplicates, concurrent credits and reversal flags.
Automated database tests are NOT evidence of a real GoGoPay bank settlement.
Confirm an actual deposit, merchant statement and wallet reconciliation
before describing the live payment flow as provider-verified.

The Render backend is currently on a Free plan. Its idle suspension and
in-process timer are not a dependable payment-operations deployment.
An always-on service and authenticated external reconciliation scheduler are
strongly recommended for public customer deposits.
