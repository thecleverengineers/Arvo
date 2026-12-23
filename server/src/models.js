import mongoose from 'mongoose'

const { Schema, model } = mongoose

const userSchema = new Schema({
  mobile: { type: String, required: true, unique: true, index: true },
  name: { type: String, trim: true, maxlength: 100, default: '' },
  email: { type: String, trim: true, lowercase: true, maxlength: 254, default: '' },
  avatarUrl: { type: String, maxlength: 180_000, default: '' },
  emailVerifiedAt: { type: Date, default: null },
  role: { type: String, enum: ['user', 'admin'], default: 'user', index: true },
  status: { type: String, enum: ['active', 'blocked'], default: 'active', index: true },
  referralCode: { type: String, unique: true, index: true },
  referredBy: { type: String, default: '', index: true },
  passwordHash: { type: String, default: '', select: false },
  mpinHash: { type: String, default: '' },
}, { timestamps: true })

const walletSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  currency: { type: String, enum: ['INR'], default: 'INR' },
  availablePaise: { type: Number, default: 0, min: 0 },
  investedPaise: { type: Number, default: 0, min: 0 },
  reservedPaise: { type: Number, default: 0, min: 0 },
}, { timestamps: true })

const planSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 90 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  category: { type: String, trim: true, maxlength: 50, default: 'Investment plan' },
  summary: { type: String, trim: true, maxlength: 500, default: '' },
  details: { type: String, trim: true, maxlength: 10000, default: '' },
  pricePaise: { type: Number, min: 0, default: 0 },
  cycle: { type: String, enum: ['daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'one_time'], default: 'monthly' },
  durationDays: { type: Number, min: 1, max: 36500, default: 30 },
  purchaseLimit: { type: Number, min: 1, max: 1000, default: 2 },
  investmentRoiPct: { type: Number, min: 0, max: 10000, default: 0 },
  dailyProfitPaise: { type: Number, min: 0, max: 1_000_000_000_000, default: 0 },
  profitReturnPaise: { type: Number, min: 0, max: 1_000_000_000_000, default: 0 },
  riskLabel: { type: String, trim: true, maxlength: 80, default: 'See plan documents' },
  termsUrl: { type: String, trim: true, maxlength: 1000, default: '' },
  imageUrl: { type: String, maxlength: 600_000, default: '' },
  comingSoon: { type: Boolean, default: false, index: true },
  isActive: { type: Boolean, default: true, index: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true })

const otpChallengeSchema = new Schema({
  mobile: { type: String, required: true, index: true },
  intent: { type: String, enum: ['signup', 'login', 'mpin_setup', 'mpin_reset', 'password_reset'], default: 'signup', index: true },
  mode: { type: String, enum: ['demo', 'fast2sms'], required: true },
  status: { type: String, enum: ['pending', 'verified', 'expired'], default: 'pending', index: true },
  sentAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  attempts: { type: Number, default: 0 },
}, { timestamps: true })

const captchaChallengeSchema = new Schema({
  tokenHash: { type: String, required: true, unique: true, index: true },
  answerHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  consumedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, { timestamps: true })

const emailVerificationSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, { timestamps: true })

const depositSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  requestKey: { type: String, required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  methodKey: { type: String, required: true, maxlength: 60 },
  paymentReference: { type: String, required: true, trim: true, maxlength: 120 },
  status: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending', index: true },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
  reviewNote: { type: String, trim: true, maxlength: 500, default: '' },
}, { timestamps: true })
depositSchema.index({ userId: 1, requestKey: 1 }, { unique: true })

// A provider-facing payment order is distinct from a manually reviewed deposit.
// Local orders must exist before a signed pay-in can ever credit wallet funds.
const gatewayPaymentOrderSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  depositId: { type: Schema.Types.ObjectId, ref: 'Deposit', required: true, unique: true },
  requestKey: { type: String, required: true, minlength: 8, maxlength: 128 },
  activationCheck: { type: Boolean, default: false, index: true },
  merchantOrderNumber: { type: String, required: true, unique: true, index: true },
  merchantId: { type: String, required: true },
  amountPaise: { type: Number, required: true, min: 100, max: 1_000_000_000 },
  currency: { type: String, enum: ['INR'], default: 'INR' },
  status: { type: String, enum: ['prepared', 'awaiting_confirmation', 'credited', 'failed', 'review_required'], default: 'prepared', index: true },
  providerOrderNumber: { type: String, maxlength: 90, default: '' },
  // Only provider-returned, allowlisted HTTPS cashier URLs are persisted.
  checkoutUrl: { type: String, maxlength: 2048, select: false, default: '' },
  lastProviderStatus: { type: String, maxlength: 35, default: '' },
  callbackVerifiedAt: { type: Date, default: null },
  queriedAt: { type: Date, default: null },
  creditedAt: { type: Date, default: null },
  exceptionReason: { type: String, maxlength: 150, default: '' },
}, { timestamps: true })
gatewayPaymentOrderSchema.index({ userId: 1, requestKey: 1 }, { unique: true })
gatewayPaymentOrderSchema.index({ status: 1, updatedAt: 1 })
gatewayPaymentOrderSchema.index({ merchantId: 1, providerOrderNumber: 1 }, {
  unique: true, partialFilterExpression: { providerOrderNumber: { $type: 'string', $gt: '' } },
})

const withdrawalSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  requestKey: { type: String, required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  payoutMethod: { type: String, enum: ['UPI', 'Bank transfer'] },
  payoutDetails: { type: String, trim: true, maxlength: 300, default: '' },
  payoutNetwork: { type: String, enum: ['TRC20', 'ERC20', 'BEP20', 'Polygon'] },
  payoutAddress: { type: String, trim: true, maxlength: 180, default: '' },
  payoutNote: { type: String, trim: true, maxlength: 300, default: '' },
  status: { type: String, enum: ['pending', 'approved', 'paid', 'rejected'], default: 'pending', index: true },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
  reviewNote: { type: String, trim: true, maxlength: 500, default: '' },
  payoutReference: { type: String, trim: true, maxlength: 90, default: '' },
  payoutUtr: { type: String, trim: true, maxlength: 100, default: '' },
}, { timestamps: true })
withdrawalSchema.index({ userId: 1, requestKey: 1 }, { unique: true })

// Separate immutable bank-instruction snapshot and provider order lifecycle.
// Never expose encryptedBeneficiary or actual account numbers via wallet APIs.
// A payout request is created atomically with the wallet reservation.
const gatewayPayoutOrderSchema = new Schema({
  withdrawalId: { type: Schema.Types.ObjectId, ref: 'Withdrawal', required: true, unique: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  merchantId: { type: String, required: true },
  merchantOrderNumber: { type: String, required: true, unique: true },
  amountPaise: { type: Number, required: true, min: 100 },
  method: { type: String, enum: ['IMPS'], default: 'IMPS' },
  beneficiaryEncrypted: { type: String, required: true, select: false },
  accountLast4: { type: String, required: true, maxlength: 4 },
  status: { type: String, enum: ['queued','submitting','processing','paid','failed','review_required'], default: 'queued', index: true },
  providerOrderNumber: { type: String, maxlength: 90, default: '' },
  providerStatus: { type: String, maxlength: 40, default: '' },
  utr: { type: String, maxlength: 100, default: '' },
  callbackVerifiedAt: { type: Date, default: null },
  submittedAt: { type: Date, default: null },
  queriedAt: { type: Date, default: null },
  settledAt: { type: Date, default: null },
  failureCode: { type: String, maxlength: 50, default: '' },
}, { timestamps: true })
gatewayPayoutOrderSchema.index({ merchantId: 1, providerOrderNumber: 1 }, {
  unique: true, partialFilterExpression: { providerOrderNumber: { $type: 'string', $gt: '' } },
})
gatewayPayoutOrderSchema.index({ status: 1, queriedAt: 1 })


const transferSchema = new Schema({
  fromUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  toUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  requestKey: { type: String, required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  note: { type: String, trim: true, maxlength: 160, default: '' },
}, { timestamps: true })
transferSchema.index({ fromUserId: 1, requestKey: 1 }, { unique: true })

const applicationSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  planId: { type: Schema.Types.ObjectId, ref: 'InvestmentPlan', required: true, index: true },
  requestKey: { type: String, required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending', index: true },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
  reviewNote: { type: String, trim: true, maxlength: 500, default: '' },
}, { timestamps: true })
applicationSchema.index({ userId: 1, requestKey: 1 }, { unique: true })

const ledgerSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ['deposit', 'withdrawal_hold', 'withdrawal_refund', 'transfer_in', 'transfer_out', 'investment', 'plan_return', 'referral_reward', 'welcome_bonus', 'team_bonus', 'daily_bonus', 'investment_return'], required: true },
  direction: { type: String, enum: ['credit', 'debit'], required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['posted', 'reserved', 'reversed'], default: 'posted' },
  referenceType: { type: String, required: true, maxlength: 40 },
  referenceId: { type: Schema.Types.ObjectId, required: true },
  description: { type: String, trim: true, maxlength: 200, default: '' },
}, { timestamps: true })

// Prevent double refunds if a failed payout callback is replayed.
ledgerSchema.index({ referenceType: 1, referenceId: 1, kind: 1 }, {
  unique: true,
  name: 'unique_withdrawal_refund_per_request',
  partialFilterExpression: { referenceType: 'withdrawal', kind: 'withdrawal_refund' },
})

// The ledger also independently enforces exactly one posted credit per deposit.
ledgerSchema.index({ referenceType: 1, referenceId: 1, kind: 1 }, {
  unique: true,
  partialFilterExpression: { referenceType: 'deposit', kind: 'deposit' },
})

const planPositionSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  planId: { type: Schema.Types.ObjectId, ref: 'InvestmentPlan', required: true },
  applicationId: { type: Schema.Types.ObjectId, ref: 'PlanApplication', required: true, unique: true },
  amountPaise: { type: Number, required: true, min: 1 },
  cycle: { type: String, enum: ['daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'one_time'], default: 'monthly' },
  durationDays: { type: Number, min: 1, max: 36500, default: 30 },
  profitReturnPaise: { type: Number, min: 0, default: 0 },
  investmentRoiPct: { type: Number, min: 0, default: 0 },
  releasedCycles: { type: Number, min: 0, default: 0 },
  releasedPaise: { type: Number, min: 0, default: 0 },
  status: { type: String, enum: ['active', 'closed'], default: 'active', index: true },
  startedAt: { type: Date, default: Date.now },
}, { timestamps: true })

const planReleaseSchema = new Schema({
  positionId: { type: Schema.Types.ObjectId, ref: 'PlanPosition', required: true, index: true },
  sequence: { type: Number, required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  releasedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true })
planReleaseSchema.index({ positionId: 1, sequence: 1 }, { unique: true })

const rewardClaimSchema = new Schema({
  claimKey: { type: String, required: true, unique: true, maxlength: 180 },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  sourceUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  sourceApplicationId: { type: Schema.Types.ObjectId, ref: 'PlanApplication', default: null },
  sourceDepositId: { type: Schema.Types.ObjectId, ref: 'Deposit', default: null },
  kind: { type: String, enum: ['referral_purchase', 'referral_deposit', 'referral_join', 'welcome_bonus', 'team_milestone', 'daily_invite'], required: true, index: true },
  level: { type: Number, min: 1, max: 20, default: null },
  amountPaise: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
  reviewNote: { type: String, trim: true, maxlength: 500, default: '' },
}, { timestamps: true })

// Separate collection prevents encrypted merchant credentials from leaking in
// legacy platform-settings endpoints or ordinary admin settings payloads.
const gatewayConfigurationSchema = new Schema({
  key: { type: String, required: true, default: 'gogopay', unique: true },
  merchantId: { type: String, trim: true, default: '' },
  apiBase: { type: String, trim: true, default: 'https://v202509.gogopay.live' },
  channel: { type: String, trim: true, maxlength: 80, default: '' },
  minAmount: { type: Number, min: 1, max: 10000000, default: 100 },
  maxAmount: { type: Number, min: 1, max: 10000000, default: 100000 },
  signingKeyEncrypted: { type: String, select: false, default: '' },
  requestedEnabled: { type: Boolean, default: false },
  payoutEnabled: { type: Boolean, default: false },
  payoutMinAmount: { type: Number, min: 1, max: 100000, default: 100 },
  payoutMaxAmount: { type: Number, min: 1, max: 100000, default: 10000 },
  // An observed provider routing outage can pause new collections while
  // preserving reconciliation for orders that were already initiated.
  lastPayinErrorCode: { type: String, maxlength: 40, default: '' },
  lastPayinErrorAt: { type: Date, default: null },
  // Untrusted payment URL hostname only (never the full URL/checkout token).
  // Shown solely to administrators so the provider can confirm its cashier.
  lastCheckoutHost: { type: String, maxlength: 253, default: '' },
  lastCheckoutHostAt: { type: Date, default: null },
  // These are operational evidence markers, not arbitrary admin toggles.
  providerApprovalReference: { type: String, maxlength: 120, default: '' },
  providerApprovedAt: { type: Date, default: null },
  lastLivePayinCallbackAt: { type: Date, default: null },
  lastLiveSettlementAt: { type: Date, default: null },
  lastLiveSettlementOrderId: { type: Schema.Types.ObjectId, ref: 'GatewayPaymentOrder', default: null },
  lastLiveSettlementAmountPaise: { type: Number, min: 0, default: 0 },
  lastConnectionTestAt: { type: Date, default: null },
  lastConnectionTestOk: { type: Boolean, default: false },
  lastConnectionTestMessage: { type: String, maxlength: 200, default: '' },
  lastSignatureTestAt: { type: Date, default: null },
  lastSignatureTestOk: { type: Boolean, default: false },
  lastSignatureTestMessage: { type: String, maxlength: 200, default: '' },
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true })

const platformSettingsSchema = new Schema({
  key: { type: String, unique: true, default: 'main' },
  paymentMethods: [{ key: String, label: String, instructions: String, active: { type: Boolean, default: false } }],
  languages: [{ type: String }],
  themeIds: [{ type: String }],
  activeTheme: { type: String, enum: ['emerald', 'obsidian', 'ivory', 'sapphire', 'burgundy'], default: 'emerald' },
  rewards: {
    enabled: { type: Boolean, default: false },
    welcomeBonusPaise: { type: Number, min: 0, default: 0 },
    referralJoinBonusPaise: { type: Number, min: 0, default: 0 },
    referralLevels: { type: [{ level: { type: Number, min: 1, max: 20 }, commissionPct: { type: Number, min: 0, max: 100, default: 0 } }], default: undefined },
    firstDepositLevel1Pct: { type: Number, min: 0, max: 100, default: 0 },
    referralLevel1Pct: { type: Number, min: 0, max: 100, default: 0 },
    referralLevel2Pct: { type: Number, min: 0, max: 100, default: 0 },
    referralLevel3Pct: { type: Number, min: 0, max: 100, default: 0 },
    teamMilestonePaise: { type: Number, min: 0, default: 0 },
    teamMilestoneRewardPaise: { type: Number, min: 0, default: 0 },
    dailyInvitePaise: { type: Number, min: 0, default: 0 },
  },
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true })

const auditSchema = new Schema({
  actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  action: { type: String, required: true, maxlength: 80 },
  targetType: { type: String, required: true, maxlength: 60 },
  targetId: { type: Schema.Types.ObjectId, default: null },
  details: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true })

const contentItemSchema = new Schema({
  type: { type: String, enum: ['news', 'banner', 'announcement_popup', 'work_area', 'about', 'service', 'investor', 'partner', 'social', 'menu', 'logo', 'icon'], required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 180 },
  body: { type: String, trim: true, maxlength: 12000, default: '' },
  imageUrl: { type: String, trim: true, maxlength: 600000, default: '' },
  language: { type: String, trim: true, lowercase: true, maxlength: 12, default: 'en' },
  sortOrder: { type: Number, default: 0 },
  isPublished: { type: Boolean, default: false, index: true },
  metadata: { type: Schema.Types.Mixed, default: {} },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true })
contentItemSchema.index({ type: 1, slug: 1, language: 1 }, { unique: true })

const supportMessageSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  senderRole: { type: String, enum: ['user', 'admin'], required: true },
  body: { type: String, required: true, trim: true, maxlength: 2000 },
  readAt: { type: Date, default: null },
}, { timestamps: true })

export const User = model('User', userSchema)
export const Wallet = model('Wallet', walletSchema)
export const InvestmentPlan = model('InvestmentPlan', planSchema)
export const OtpChallenge = model('OtpChallenge', otpChallengeSchema)
export const CaptchaChallenge = model('CaptchaChallenge', captchaChallengeSchema)
export const EmailVerification = model('EmailVerification', emailVerificationSchema)
export const Deposit = model('Deposit', depositSchema)
export const GatewayPaymentOrder = model('GatewayPaymentOrder', gatewayPaymentOrderSchema)
export const GatewayConfiguration = model('GatewayConfiguration', gatewayConfigurationSchema)
export const Withdrawal = model('Withdrawal', withdrawalSchema)
export const GatewayPayoutOrder = model('GatewayPayoutOrder', gatewayPayoutOrderSchema)
export const Transfer = model('Transfer', transferSchema)
export const PlanApplication = model('PlanApplication', applicationSchema)
export const LedgerEntry = model('LedgerEntry', ledgerSchema)
export const PlanPosition = model('PlanPosition', planPositionSchema)
export const PlanRelease = model('PlanRelease', planReleaseSchema)
export const RewardClaim = model('RewardClaim', rewardClaimSchema)
export const PlatformSettings = model('PlatformSettings', platformSettingsSchema)
export const AuditLog = model('AuditLog', auditSchema)
export const ContentItem = model('ContentItem', contentItemSchema)
export const SupportMessage = model('SupportMessage', supportMessageSchema)
