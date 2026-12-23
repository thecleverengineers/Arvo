import { timingSafeEqual } from 'node:crypto'
import { Router } from 'express'
import { reconcilePendingGoGoPayOrders, reconcileRecentCreditedGoGoPayOrders } from '../gogopay-settlement.js'
import { PAYIN_IMPLEMENTATION_READY } from '../gogopay.js'
import { reconcilePendingGoGoPayPayouts } from '../gogopay-payout.js'
import { asyncRoute } from '../middleware.js'

const router = Router()
let running = false

// Separate from the web process interval so an always-on scheduler (e.g.
// Render Cron) can trigger recovery after service restarts and missed webhooks.
// Never expose the scheduler credential or signed gateway payloads to clients.
export function validReconciliationCredential(presented, configured) {
  if (typeof configured !== 'string' || configured.length < 40 ||
      typeof presented !== 'string') return false
  const candidate = Buffer.from(presented, 'utf8')
  const expected = Buffer.from(configured, 'utf8')
  return candidate.length === expected.length && timingSafeEqual(candidate, expected)
}

router.post('/run', asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store')
  const configured = process.env.GOGOPAY_RECONCILE_SECRET || ''
  const provided = /^Bearer (\S+)$/.exec(req.get('authorization') || '')?.[1] || ''
  if (!validReconciliationCredential(provided, configured)) {
    return res.status(404).json({ error: 'Not found.' })
  }
  if (!PAYIN_IMPLEMENTATION_READY) {
    return res.status(503).json({ error: 'Payment reconciliation is unavailable.' })
  }
  if (running) return res.status(409).json({ error: 'Reconciliation already in progress.' })
  running = true
  try {
    const pending = await reconcilePendingGoGoPayOrders({ limit: 15 })
    const settledReviewed = await reconcileRecentCreditedGoGoPayOrders({ limit: 4 })
    const pendingPayoutsReviewed = await reconcilePendingGoGoPayPayouts({ limit: 10 })
    return res.json({ ok: true, pendingChecked: pending, settledReviewed, pendingPayoutsReviewed })
  } finally {
    running = false
  }
}))

export default router
