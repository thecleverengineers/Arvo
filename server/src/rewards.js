import { Deposit, PlanApplication, PlatformSettings, RewardClaim, User } from './models.js'

export function referralCommissionLevels(policy = {}) {
  if (Array.isArray(policy.referralLevels)) {
    return policy.referralLevels
      .slice(0, 20)
      .map((item, index) => ({ level: index + 1, commissionPct: Number(item?.commissionPct || 0) }))
  }
  return [policy.referralLevel1Pct, policy.referralLevel2Pct, policy.referralLevel3Pct]
    .map((commissionPct, index) => ({ level: index + 1, commissionPct: Number(commissionPct || 0) }))
}

export async function queueJoiningBonus(joinedUserId) {
  const settings = await PlatformSettings.findOne({ key: 'main' }).lean()
  const amountPaise = Number(settings?.rewards?.referralJoinBonusPaise || 0)
  if (!settings?.rewards?.enabled || amountPaise <= 0) return
  const joinedUser = await User.findById(joinedUserId).select('referredBy').lean()
  if (!joinedUser?.referredBy) return
  const sponsor = await User.findOne({ referralCode: joinedUser.referredBy }).select('_id').lean()
  if (!sponsor || sponsor._id.equals(joinedUserId)) return
  const claimKey = `referral-join:${joinedUserId}`
  if (await RewardClaim.exists({ claimKey })) return
  try {
    await RewardClaim.create({ claimKey, userId: sponsor._id, sourceUserId: joinedUserId, level: 1, amountPaise, kind: 'referral_join' })
  } catch (error) {
    if (error.code !== 11000) throw error
  }
}

export async function queueFirstDepositReferralReward(session, deposit) {
  const settings = await PlatformSettings.findOne({ key: 'main' }).session(session).lean()
  const policy = settings?.rewards
  const commissionPct = Number(policy?.firstDepositLevel1Pct || 0)
  if (!policy?.enabled || commissionPct <= 0) return
  const acceptedDeposits = await Deposit.countDocuments({ userId: deposit.userId, status: 'accepted' }).session(session)
  if (acceptedDeposits !== 1) return
  const member = await User.findById(deposit.userId).select('referredBy').session(session).lean()
  if (!member?.referredBy) return
  const sponsor = await User.findOne({ referralCode: member.referredBy }).select('_id').session(session).lean()
  if (!sponsor || sponsor._id.equals(deposit.userId)) return
  const amountPaise = Math.floor(Number(deposit.amountPaise || 0) * commissionPct / 100)
  if (amountPaise <= 0) return
  const claimKey = `first-deposit-referral:${deposit._id}`
  if (await RewardClaim.exists({ claimKey }).session(session)) return
  await RewardClaim.create([{
    claimKey,
    userId: sponsor._id,
    sourceUserId: deposit.userId,
    sourceDepositId: deposit._id,
    kind: 'referral_deposit',
    level: 1,
    amountPaise,
  }], { session })
}

export async function queueWelcomeReward(session, userId) {
  const settings = await PlatformSettings.findOne({ key: 'main' }).session(session).lean()
  const amountPaise = Number(settings?.rewards?.welcomeBonusPaise || 0)
  if (!settings?.rewards?.enabled || amountPaise <= 0) return
  const [hasAcceptedDeposit, hasAcceptedApplication] = await Promise.all([
    Deposit.exists({ userId, status: 'accepted' }).session(session),
    PlanApplication.exists({ userId, status: 'accepted' }).session(session),
  ])
  if (!hasAcceptedDeposit || !hasAcceptedApplication) return
  const claimKey = `welcome:${userId}`
  if (await RewardClaim.exists({ claimKey }).session(session)) return
  await RewardClaim.create([{ claimKey, userId, amountPaise, kind: 'welcome_bonus' }], { session })
}

export async function queueReferralRewards(session, application) {
  const settings = await PlatformSettings.findOne({ key: 'main' }).session(session).lean()
  const policy = settings?.rewards
  if (!policy?.enabled) return
  const member = await User.findById(application.userId).select('referredBy').session(session).lean()
  let referralCode = member?.referredBy || ''
  const rates = referralCommissionLevels(policy)
  const seenSponsors = new Set()
  for (const { level, commissionPct } of rates) {
    if (!referralCode) break
    const sponsor = await User.findOne({ referralCode }).select('_id referredBy').session(session).lean()
    if (!sponsor || sponsor._id.equals(application.userId) || seenSponsors.has(String(sponsor._id))) break
    seenSponsors.add(String(sponsor._id))
    const amountPaise = Math.floor(application.amountPaise * Number(commissionPct || 0) / 100)
    const claimKey = `purchase:${application._id}:${level}`
    if (amountPaise > 0 && !await RewardClaim.exists({ claimKey }).session(session)) {
      await RewardClaim.create([{
        claimKey,
        userId: sponsor._id,
        sourceUserId: application.userId,
        sourceApplicationId: application._id,
        kind: 'referral_purchase',
        level,
        amountPaise,
      }], { session })
    }
    referralCode = sponsor.referredBy || ''
  }
}
