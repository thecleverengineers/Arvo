import { useEffect, useRef, useState } from 'react'
import { api, formatINR } from './lib/api.js'

const themes = [
  { id: 'emerald', name: 'Emerald Luxe', colors: ['#123c31', '#d4b873'] },
  { id: 'obsidian', name: 'Obsidian Gold', colors: ['#20201e', '#d1b36a'] },
  { id: 'ivory', name: 'Ivory Champagne', colors: ['#f5f0e6', '#ae8b4d'] },
  { id: 'sapphire', name: 'Midnight Sapphire', colors: ['#18273e', '#9db4d6'] },
  { id: 'burgundy', name: 'Burgundy Rose', colors: ['#552c3a', '#d8a39e'] },
]

// User inactivity, not background network traffic, controls session renewal.
const INACTIVITY_LIMIT_MS = 30 * 60 * 1000
const SESSION_LOGOUT_KEY = 'voltgrow:session-logout'
const sessionActivityKey = (userId) => `voltgrow:session-activity:${userId}`

const iconPaths = {
  home: <><path d="m3 10 9-7 9 7"/><path d="M5 9v11h14V9M9 20v-6h6v6"/></>,
  layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/></>,
  wallet: <><rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 9h18M16 15h2"/><path d="M6 5V3h12"/></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
  user: <><circle cx="12" cy="8" r="4"/><path d="M5 21a7 7 0 0 1 14 0"/></>,
  camera: <><path d="M14.5 4h-5L8 6H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3l-1.5-2Z"/><circle cx="12" cy="13" r="3"/></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></>,
  chevron: <path d="m9 18 6-6-6-6"/>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></>,
  spark: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/></>,
  shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/></>,
  arrowDown: <><path d="M12 4v12m-5-5 5 5 5-5"/><path d="M5 20h14"/></>,
  arrowUp: <><path d="M12 20V8m-5 5 5-5 5 5"/><path d="M5 4h14"/></>,
  chart: <><path d="M4 19V5m0 14h17"/><path d="m7 15 4-4 3 2 5-6"/></>,
  gift: <><rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18M12 8H8.5a2.5 2.5 0 1 1 2.45-3h1.05m0 3h3.5a2.5 2.5 0 1 0-2.45-3H12"/></>,
  copy: <><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2"/></>,
  check: <path d="m5 12 4 4L19 6"/>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
  swap: <><path d="m16 3 4 4-4 4M4 7h16M8 21l-4-4 4-4m12 4H4"/></>,
  close: <><path d="m18 6-12 12M6 6l12 12"/></>,
  logout: <><path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>,
  help: <><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4.4 1.6c-.9 1-1.9 1.2-1.9 2.9M12 17h.01"/></>,
  list: <><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/></>,
}

function Icon({ name, size = 20, strokeWidth = 1.7 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[name] || iconPaths.spark}</svg>
}

const adminSectionNames = {
  overview: 'Overview',
  deposits: 'Deposits',
  withdrawals: 'Withdrawals',
  applications: 'Applications',
  positions: 'Positions',
  rewards: 'Rewards',
  ledger: 'Ledger',
  plans: 'Plans',
  content: 'Content',
  themes: 'Themes',
  'payment-gateway': 'Payment Gateway',
  settings: 'Settings',
  users: 'Users',
  support: 'Support',
}
const adminSectionSlugs = Object.fromEntries(Object.entries(adminSectionNames).map(([slug, name]) => [name, slug]))

function adminPlanRouteFromLocation() {
  const params = new URLSearchParams(window.location.search)
  if (params.get('section') !== 'plans') return { view: 'list', planId: '' }
  const view = params.get('planView')
  const planId = params.get('planId') || ''
  if (view === 'add') return { view, planId: '' }
  if ((view === 'detail' || view === 'edit') && planId) return { view, planId }
  return { view: 'list', planId: '' }
}

function adminTabFromLocation() {
  return adminSectionNames[new URLSearchParams(window.location.search).get('section')] || 'Overview'
}

function pageFromLocation() {
  const route = new URLSearchParams(window.location.search).get('page')
  if (route === 'admin') return 'Admin'
  return ({ login: 'Login', register: 'Register', wallet: 'Wallet', 'password-reset': 'PasswordReset' }[route] || 'Home')
}

function App() {
  const [user, setUser] = useState(null)
  const [page, setPage] = useState(pageFromLocation)
  // The administrator publishes one theme for everyone; clients only read it.
  const [theme, setTheme] = useState('emerald')
  const [plans, setPlans] = useState([])
  const [settings, setSettings] = useState({ paymentMethods: [], languages: ['en'], themes: themes.map((item) => item.id), activeTheme: 'emerald' })
  const [wallet, setWallet] = useState(null)
  const [referrals, setReferrals] = useState(null)
  const [team, setTeam] = useState(null)
  const [income, setIncome] = useState(null)
  const [rewards, setRewards] = useState(null)
  const [about, setAbout] = useState([])
  const [installPrompt, setInstallPrompt] = useState(null)
  const [language, setLanguage] = useState(() => localStorage.getItem('voltgrow-language') || 'en')
  const [news, setNews] = useState([])
  const [banners, setBanners] = useState([])
  const [homePopup, setHomePopup] = useState(null)
  const [brandLogo, setBrandLogo] = useState('/voltgrow-logo.svg')
  const [brandIcon, setBrandIcon] = useState('/voltgrow-icon.svg')
  const [activePlan, setActivePlan] = useState(null)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [action, setAction] = useState(null)
  const [toast, setToast] = useState('')
  const [loading, setLoading] = useState(true)
  const signedOutRef = useRef(false)
  const activityRequestRef = useRef(null)

  const notify = (message) => {
    setToast(message)
    window.clearTimeout(window.voltgrowToastTimer)
    window.voltgrowToastTimer = window.setTimeout(() => setToast(''), 3000)
  }

  async function loadPublicData(languageCode = language) {
    const contentLanguage = encodeURIComponent(languageCode || 'en')
    const [planData, settingData, newsData, bannerData, popupData, logoData, iconData, aboutData] = await Promise.allSettled([api('/plans'), api('/settings'), api(`/content/news?language=${contentLanguage}`), api(`/content/banner?language=${contentLanguage}`), api(`/content/announcement_popup?language=${contentLanguage}`), api('/content/logo'), api('/content/icon'), api(`/content/about?language=${contentLanguage}`)])
    if (planData.status === 'fulfilled') setPlans(planData.value.plans || [])
    if (settingData.status === 'fulfilled') {
      setSettings(settingData.value)
      setTheme(settingData.value.activeTheme || 'emerald')
    }
    if (newsData.status === 'fulfilled') setNews(newsData.value.items || [])
    if (bannerData.status === 'fulfilled') setBanners((bannerData.value.items || []).filter((item) => item.imageUrl).slice(0, 10))
    if (popupData.status === 'fulfilled') setHomePopup(popupData.value.items?.[0] || null)
    // The official VoltGrow artwork is bundled with the app and never replaced by stale CMS records.
    // Preserve the official VoltGrow icon for browser tabs and installation.
    if (aboutData.status === 'fulfilled') setAbout(aboutData.value.items || [])
  }

  async function loadAccountData() {
    const [walletData, referralData, teamData, incomeData, rewardData] = await Promise.allSettled([api('/wallet'), api('/referrals'), api('/team'), api('/income'), api('/rewards')])
    if (walletData.status === 'fulfilled') setWallet(walletData.value)
    if (referralData.status === 'fulfilled') setReferrals(referralData.value)
    if (teamData.status === 'fulfilled') setTeam(teamData.value)
    if (incomeData.status === 'fulfilled') setIncome(incomeData.value)
    if (rewardData.status === 'fulfilled') setRewards(rewardData.value)
  }

  useEffect(() => {
    let active = true
    Promise.all([loadPublicData(), api('/auth/me').then((result) => result.user).catch(() => null)])
      .then(([, currentUser]) => { if (active && currentUser) setUser(currentUser) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => { if (user) loadAccountData(); else { setWallet(null); setReferrals(null) } }, [user?.id])

  // Wallet balances/ledger reflect verified provider deposits automatically
  // when customers return from the hosted payment form.
  useEffect(() => {
    if (!user?.id || page !== 'Wallet') return undefined
    let active = true
    let lastProviderCheckAt = 0
    let lastPayoutCheckAt = 0
    const poll = async () => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (now - lastProviderCheckAt >= 55_000) {
        lastProviderCheckAt = now
        // Secure server-side /payin/query can recover a settled payment
        // after a missed webhook. The browser never determines success.
        try {
          await api('/payment-gateways/gogopay/refresh-pending', { method: 'POST', body: {} })
        } catch { /* Keep wallet available; reconciliation retries safely. */ }
      }
      try {
        const response = await api('/wallet')
        if (active) setWallet(response)
        if (Date.now()-lastPayoutCheckAt >= 55_000) {
          const pending = (response.withdrawals || []).find(item=>
            item.status==='pending' && String(item.payoutDetails||'').startsWith('IMPS bank'))
          if (pending) {
            lastPayoutCheckAt=Date.now()
            try {
              await api('/withdrawals/'+encodeURIComponent(pending._id)+'/refresh',{method:'POST',body:{}})
              const updated=await api('/wallet')
              if (active) setWallet(updated)
            } catch { /* Only server-side signed provider results settle funds. */ }
          }
        }
      } catch { /* Keep last known wallet while network is unavailable. */ }
    }
    const timer = window.setInterval(poll, 12_000)
    const onFocus = () => { void poll() }
    window.addEventListener('focus', onFocus)
    void poll()
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [user?.id, page])

  // Listen for real activity for both members and admins, including other open tabs.
  useEffect(() => {
    if (!user?.id) return undefined
    signedOutRef.current = false
    const activityKey = sessionActivityKey(user.id)
    if (!Number(localStorage.getItem(activityKey))) {
      // Server /auth/me has already established that this restored JWT is valid.
      localStorage.setItem(activityKey, String(Date.now()))
    }

    let lastRenewal = 0
    function checkInactivity() {
      if (signedOutRef.current) return true
      const lastActivity = Number(localStorage.getItem(activityKey))
      if (!lastActivity || lastActivity > Date.now() + 60_000 || Date.now() - lastActivity >= INACTIVITY_LIMIT_MS) {
        void logout('inactivity')
        return true
      }
      return false
    }

    function onUserActivity(event) {
      if (document.visibilityState === 'hidden' || (event.type === 'keydown' && event.repeat)) return
      if (checkInactivity()) return
      const now = Date.now()
      localStorage.setItem(activityKey, String(now))
      // Polling and background tab updates never renew the authenticated session.
      if (now - lastRenewal < 10_000 || activityRequestRef.current) return
      lastRenewal = now
      const controller = new AbortController()
      activityRequestRef.current = controller
      api('/auth/activity', { method: 'POST', signal: controller.signal })
        .catch((error) => { if (error.status === 401) void logout('expired') })
        .finally(() => { if (activityRequestRef.current === controller) activityRequestRef.current = null })
    }

    function onStorage(event) {
      if (event.key !== SESSION_LOGOUT_KEY || !event.newValue) return
      try {
        const { userId } = JSON.parse(event.newValue)
        if (userId === user.id) finishSignOut('other', false)
      } catch { /* Ignore unrelated or malformed storage events. */ }
    }

    function onVisibility() {
      if (document.visibilityState === 'visible') checkInactivity()
    }

    function onSessionExpired() { void logout('expired') }
    const timer = window.setInterval(checkInactivity, 2000)
    window.addEventListener('pointerdown', onUserActivity, { passive: true })
    window.addEventListener('keydown', onUserActivity)
    window.addEventListener('touchstart', onUserActivity, { passive: true })
    window.addEventListener('wheel', onUserActivity, { passive: true })
    window.addEventListener('storage', onStorage)
    window.addEventListener('voltgrow:session-expired', onSessionExpired)
    window.addEventListener('focus', checkInactivity)
    document.addEventListener('visibilitychange', onVisibility)
    checkInactivity()
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('pointerdown', onUserActivity)
      window.removeEventListener('keydown', onUserActivity)
      window.removeEventListener('touchstart', onUserActivity)
      window.removeEventListener('wheel', onUserActivity)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('voltgrow:session-expired', onSessionExpired)
      window.removeEventListener('focus', checkInactivity)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [user?.id])
  useEffect(() => { api('/content/about?language=' + encodeURIComponent(language)).then((result) => setAbout(result.items || [])).catch(() => {}) }, [language])
  useEffect(() => {
    const captureInstallPrompt = (event) => { event.preventDefault(); setInstallPrompt(event) }
    window.addEventListener('beforeinstallprompt', captureInstallPrompt)
    return () => window.removeEventListener('beforeinstallprompt', captureInstallPrompt)
  }, [])

  useEffect(() => {
    const onPopState = () => {
      setPage(pageFromLocation())
      setActivePlan(null)
      setAccountMenuOpen(false)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])
  // Keep an already-open app in sync when the administrator publishes a theme.
  useEffect(() => {
    let alive = true
    const refreshTheme = () => {
      if (document.visibilityState === 'hidden') return
      api('/settings').then((result) => {
        if (!alive) return
        setSettings(result)
        setTheme(result.activeTheme || 'emerald')
      }).catch(() => {}) // Keep the last known live theme if temporarily offline.
    }
    const timer = window.setInterval(refreshTheme, 60000)
    document.addEventListener('visibilitychange', refreshTheme)
    return () => {
      alive = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshTheme)
    }
  }, [])
  useEffect(() => {
    if (!accountMenuOpen) return undefined
    const closeOnOutside = (event) => { if (event.target instanceof Element && !event.target.closest('.account-menu-wrap')) setAccountMenuOpen(false) }
    const closeOnEscape = (event) => { if (event.key === 'Escape') setAccountMenuOpen(false) }
    document.addEventListener('pointerdown', closeOnOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => { document.removeEventListener('pointerdown', closeOnOutside); document.removeEventListener('keydown', closeOnEscape) }
  }, [accountMenuOpen])
  useEffect(() => {
    if (!brandIcon) return
    let link = document.querySelector('link[rel="icon"]')
    if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link) }
    link.href = brandIcon
  }, [brandIcon])
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const token = params.get('verifyEmail')
    if (token) {
      api('/auth/email/verify', { method: 'POST', body: { token } })
        .then(async () => { const account = await api('/auth/me').then((result) => result.user).catch(() => null); if (account) setUser(account); notify('Email verified') })
        .catch((error) => notify(error.message))
        .finally(() => { window.history.replaceState({}, '', window.location.pathname) })
    }
  }, [])

  const openPlan = (plan) => { setActivePlan(plan); setPage('Plans'); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const navigate = (nextPage) => {
    const routeKeys = { Login: 'login', Register: 'register', PasswordReset: 'password-reset', Admin: 'admin' }
    const params = new URLSearchParams(window.location.search)
    if (routeKeys[nextPage]) {
      params.set('page', routeKeys[nextPage])
      if (nextPage === 'Admin') params.set('section', 'overview')
      else params.delete('section')
    } else if (params.has('page')) {
      params.delete('page')
      params.delete('ref')
      params.delete('section')
    }
    const query = params.toString()
    const nextUrl = window.location.pathname + (query ? '?' + query : '')
    if (window.location.pathname + window.location.search !== nextUrl) window.history.pushState({}, '', nextUrl)
    setPage(nextPage); setActivePlan(null); setAccountMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const openAccountItem = (item) => {
    setAccountMenuOpen(false)
    const destinations = { profile: 'Profile', settings: 'Settings', income: 'Income', team: 'Team', share: 'Referrals', bonuses: 'Bonuses', messages: 'Messages', about: 'About', install: 'Install' }
    navigate(destinations[item] || 'Profile')
  }
  function finishSignOut(reason = 'manual', broadcast = true) {
    if (signedOutRef.current) return
    signedOutRef.current = true
    activityRequestRef.current?.abort()
    activityRequestRef.current = null
    if (broadcast && user?.id) {
      localStorage.setItem(SESSION_LOGOUT_KEY, JSON.stringify({ userId: user.id, at: Date.now() }))
    }
    setAccountMenuOpen(false)
    setUser(null)
    setWallet(null)
    setReferrals(null)
    setTeam(null)
    setIncome(null)
    setRewards(null)
    setAction(null)
    setActivePlan(null)
    navigate(reason === 'manual' ? 'Home' : 'Login')
    notify(reason === 'inactivity'
      ? 'You were signed out after 30 minutes of inactivity. Please sign in again.'
      : reason === 'expired'
        ? 'Your session expired. Please sign in again.'
        : reason === 'other'
          ? 'You have signed out in another tab.'
          : 'Signed out')
  }

  async function logout(reason = 'manual') {
    // Event handlers can pass a click event; only explicit string reasons are accepted.
    const cause = typeof reason === 'string' ? reason : 'manual'
    // Hide sensitive account screens immediately, even when the network is offline.
    finishSignOut(cause)
    try { await api('/auth/logout', { method: 'POST' }) } catch { /* Local sign-out already completed. */ }
  }

  function handleSignedIn(nextUser) {
    signedOutRef.current = false
    localStorage.setItem(sessionActivityKey(nextUser.id), String(Date.now()))
    setUser(nextUser)
    navigate('Home')
  }

  async function claimReward(kind) {
    try {
      await api('/rewards/claim', { method: 'POST', body: { kind } })
      await loadAccountData()
      notify('Reward claim sent for administrator review')
    } catch (error) { notify(error.message) }
  }

  async function installVoltGrow() {
    if (!installPrompt) { navigate('Install'); return }
    await installPrompt.prompt()
    const result = await installPrompt.userChoice
    if (result?.outcome === 'accepted') notify('VoltGrow is being installed')
    setInstallPrompt(null)
  }

  function changeLanguage(nextLanguage) {
    const available = (settings.languages || ['en']).includes(nextLanguage) ? nextLanguage : 'en'
    setLanguage(available)
    localStorage.setItem('voltgrow-language', available)
    loadPublicData(available)
  }

  async function submitPlan(plan, amount, requestKey) {
    const result = await api(`/plans/${plan.id}/apply`, { method: 'POST', body: { amount }, headers: { 'Idempotency-Key': requestKey } })
    notify(result.application?.status === 'accepted'
      ? 'Plan activated and amount deducted from your wallet.'
      : 'This earlier plan request is still pending review and has not been charged.')
    await loadAccountData()
    return result
  }

  async function submitWalletAction(type, form, requestKey) {
    const routes = { deposit: ['/deposits', form], withdrawal: ['/withdrawals', form], transfer: ['/transfers', form] }
    const [path, body] = routes[type]
    await api(path, { method: 'POST', body, headers: { 'Idempotency-Key': requestKey } })
    setAction(null)
    await loadAccountData()
    notify(type === 'deposit' ? 'Deposit request sent for review' : type === 'withdrawal' ? 'IMPS withdrawal submitted; awaiting signed provider confirmation' : 'Transfer completed')
  }

  async function saveProfile(form) {
    const result = await api('/profile', { method: 'PATCH', body: form })
    setUser(result.user)
    notify('Profile updated')
  }

  async function saveProfilePhoto(avatarUrl) {
    const result = await api('/profile/avatar', { method: 'PATCH', body: { avatarUrl } })
    setUser(result.user)
    notify(avatarUrl ? 'Profile photo updated' : 'Profile photo removed')
  }

  async function sendEmailVerification() {
    await api('/auth/email/send-verification', { method: 'POST', body: { email: user.email } })
    notify('Verification email sent')
  }

  async function sendMpinOtp() {
    return api('/profile/mpin/otp', { method: 'POST', body: {} })
  }

  async function saveMpin(form) {
    const result = await api('/profile/mpin', { method: 'POST', body: form })
    setUser(result.user)
    notify(result.message || 'Withdrawal MPIN saved securely')
  }

  const navItems = [['Home','home','Home'],['Referral','share','Referrals'],['Wallet','wallet','Wallet'],['Team','users','Team'],['My','user','My']]
  const activeNavPage = ({ Plans: 'Home', Profile: 'My', Settings: 'My', Messages: 'My', About: 'My', Install: 'My', Bonuses: 'My', Support: 'My', Admin: 'My', RechargeDetails: 'My', WithdrawalDetails: 'My', Referrals: 'Referral' })[page] || page
  const currentTheme = themes.find((item) => item.id === theme) || themes[0]

  return <div className="app-shell" data-theme={theme} data-view={page === 'Admin' ? 'admin' : 'mobile'}>
    <header className="topbar">
      <button className="brand" onClick={() => navigate('Home')} aria-label="VoltGrow home">{brandLogo ? <img className="brand-image" src={brandLogo} alt="VoltGrow"/> : <><span className="brand-mark">A</span><span className="brand-word">voltgrow<span>.</span></span></>}</button>
      <div className="topbar-right">
        <div className="live-theme-chip" title={`Live visual identity: ${currentTheme.name}`}><span className="live-theme-gem" style={{ background: currentTheme.colors[0] }}/><span className="live-theme-label">{currentTheme.name}</span></div>
        {user ? <><button className="icon-button notification-button" aria-label="Support chat" onClick={() => navigate('Support')}><Icon name="bell"/><i/></button><div className="account-menu-wrap">
          <button className="avatar-button" onClick={() => setAccountMenuOpen((open) => !open)} aria-label="Open account menu" aria-haspopup="menu" aria-expanded={accountMenuOpen}>{user.avatarUrl ? <img className="topbar-avatar-image" src={user.avatarUrl} alt=""/> : initials(user.name)}</button>
          {accountMenuOpen && <div className="account-menu" role="menu" aria-label="Account menu">
            <div className="account-menu-heading">{user.avatarUrl ? <img className="account-menu-avatar account-menu-avatar-image" src={user.avatarUrl} alt=""/> : <span className="account-menu-avatar">{initials(user.name)}</span>}<span><strong>{user.name || 'VoltGrow member'}</strong><small>+91 {user.mobile}</small></span></div>
            <button className="account-menu-item" role="menuitem" onClick={() => openAccountItem('profile')}><Icon name="user" size={18}/>Profile</button>
            <button className="account-menu-item" role="menuitem" onClick={() => openAccountItem('income')}><Icon name="chart" size={18}/>Income history</button>
            <button className="account-menu-item" role="menuitem" onClick={() => openAccountItem('team')}><Icon name="users" size={18}/>Team</button>
            <button className="account-menu-item" role="menuitem" onClick={() => openAccountItem('share')}><Icon name="share" size={18}/>Share &amp; invite</button>
            <button className="account-menu-item" role="menuitem" onClick={() => openAccountItem('bonuses')}><Icon name="spark" size={18}/>Bonuses</button>
            <button className="account-menu-item" role="menuitem" onClick={() => openAccountItem('messages')}><Icon name="bell" size={18}/>Messages &amp; support</button>
            <button className="account-menu-item" role="menuitem" onClick={() => openAccountItem('about')}><Icon name="help" size={18}/>About VoltGrow</button>
            <button className="account-menu-item" role="menuitem" onClick={() => openAccountItem('install')}><Icon name="arrowDown" size={18}/>Install VoltGrow</button>
            <button className="account-menu-item" role="menuitem" onClick={() => openAccountItem('settings')}><Icon name="sun" size={18}/>Settings</button>
            <div className="account-menu-separator"/>
            <button className="account-menu-item account-menu-logout" role="menuitem" onClick={() => { setAccountMenuOpen(false); logout() }}><Icon name="logout" size={18}/>Log out</button>
          </div>}
        </div></> : <button className="secondary-button top-signin" onClick={() => navigate('Login')}>Sign in</button>}
      </div>
    </header>

    <main className="main-content">
      {loading ? <div className="loading-state" role="status" aria-label="Loading VoltGrow"><div className="loading-spinner" aria-hidden="true"><img className="loading-logo" src={brandIcon || '/voltgrow-icon.svg'} alt="" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = '/voltgrow-icon.svg' }}/></div><span>Preparing your VoltGrow experience…</span></div> : !user ? <>
        {['Login', 'Register', 'PasswordReset'].includes(page) ? <AuthPage mode={page} onNavigate={navigate} onSignedIn={handleSignedIn} notify={notify}/> : <>
          {page === 'Plans' && !activePlan && <PlansPage plans={plans} wallet={wallet} onOpenPlan={openPlan}/>}
          {page !== 'Plans' && <SignedOutPage plans={plans} onSignIn={() => navigate('Login')} onSignUp={() => navigate('Register')} onBrowse={() => navigate('Plans')} onOpenPlan={openPlan}/>}
          {activePlan && <PlanDetail plan={activePlan} wallet={wallet} onBack={() => setActivePlan(null)} signedOut onSignIn={() => navigate('Login')}/>}
        </>}
      </> : <>
        {page === 'Home' && !activePlan && <HomePage wallet={wallet} plans={plans} news={news} banners={banners} onOpenPlan={openPlan} setPage={navigate}/>}
        {page === 'Plans' && !activePlan && <PlansPage plans={plans} wallet={wallet} onOpenPlan={openPlan}/>} 
        {page === 'Plans' && activePlan && <PlanDetail plan={activePlan} wallet={wallet} onBack={() => setActivePlan(null)} onApply={submitPlan}/>}
        {page === 'Wallet' && <WalletPage wallet={wallet} onAction={setAction} onIncome={() => navigate('Income')} notify={notify}/>}
        {page === 'Referrals' && <ReferralPage referrals={referrals} rewards={rewards} notify={notify}/>}
        {page === 'Team' && <TeamPage team={team} referrals={referrals} onShare={() => navigate('Referrals')} onOpenIncome={() => navigate('Income')}/>}
        {page === 'Income' && <IncomePage income={income} onWallet={() => navigate('Wallet')}/>}
        {page === 'RechargeDetails' && <WalletRequestHistory type="deposit" wallet={wallet} onAction={setAction}/>}
        {page === 'WithdrawalDetails' && <WalletRequestHistory type="withdrawal" wallet={wallet} onAction={setAction}/>}
        {page === 'My' && <MyPage user={user} wallet={wallet} income={income} onNavigate={navigate} onLogout={logout} onAdmin={() => navigate('Admin')} onSavePhoto={saveProfilePhoto}/>}
        {page === 'Bonuses' && <BonusPage rewards={rewards} onClaim={claimReward}/>}
        {page === 'About' && <AboutPage items={about}/>}
        {page === 'Install' && <InstallPage installPrompt={installPrompt} onInstall={installVoltGrow}/>}
        {page === 'Messages' && <MessagesPage onOpenSupport={() => navigate('Support')}/>}
        {page === 'Profile' && <ProfilePage user={user} theme={theme} onSave={saveProfile} onSendEmail={sendEmailVerification} onSendMpinOtp={sendMpinOtp} onSaveMpin={saveMpin} onSupport={() => navigate('Support')} onAdmin={() => navigate('Admin')} onLogout={logout} notify={notify}/>}
        {page === 'Settings' && <SettingsPage theme={theme} languages={settings.languages || ['en']} language={language} onLanguageChange={changeLanguage}/>}
        {page === 'Support' && <SupportChat notify={notify}/>}
        {page === 'Admin' && user.role === 'admin' && <AdminPage notify={notify} onRefresh={async () => { await loadPublicData(); await loadAccountData() }} onExit={() => navigate('Home')}/>}
      </>}
    </main>

    {homePopup && <HomeAnnouncementPopup key={homePopup._id + ':' + (homePopup.updatedAt || '')} item={homePopup} visible={page === 'Home'}/>}

    {user && <nav className="bottom-nav" aria-label="Main navigation">{navItems.map(([label, icon, destination]) => <button key={label} className={`nav-item ${activeNavPage === label ? 'active' : ''}`} onClick={() => navigate(destination)}><Icon name={icon} size={20}/><span>{label}</span></button>)}</nav>}

    {action && <WalletActionModal type={action} user={user} methods={settings.paymentMethods || []} gateway={settings.onlineGateway} onClose={() => setAction(null)} onSubmit={submitWalletAction} notify={notify}/>} 
    {toast && <div className="toast"><span className="toast-check"><Icon name="check" size={14}/></span>{toast}</div>}
  </div>
}

function initials(name = '') { return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'A' }
function cycleLabel(value = 'monthly') { return value === 'one_time' ? 'One time' : value.charAt(0).toUpperCase() + value.slice(1) }
function durationLabel(days = 30) { const value = Number(days) || 30; return value % 365 === 0 ? `${value / 365} year${value === 365 ? '' : 's'}` : value % 30 === 0 ? `${value / 30} month${value === 30 ? '' : 's'}` : `${value} day${value === 1 ? '' : 's'}` }
function newRequestKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}
function PageHeading({ eyebrow, title, subtitle, action }) { return <div className="page-heading"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{action}</div> }
function EmptyState({ title, description, action }) { return <div className="empty-state"><span className="empty-icon"><Icon name="layers" size={22}/></span><h3>{title}</h3><p>{description}</p>{action}</div> }
function StatusPill({ status }) { const label = status?.replaceAll('_', ' ') || 'pending'; return <span className={`status-pill state-${label.replaceAll(' ', '-')}`}>{label}</span> }

function SignedOutPage({ plans, onSignIn, onSignUp, onBrowse, onOpenPlan }) {
  return <div className="signed-out-page"><section className="signed-out-copy"><span className="eyebrow">WEALTH, THOUGHTFULLY</span><h1>A clearer view of your financial journey<span className="greeting-dot">.</span></h1><p>Explore available plans, manage requests and keep your account details in one considered place.</p><div className="signed-out-actions"><button className="primary-button" onClick={onSignUp}>Create your VoltGrow account <Icon name="chevron" size={17}/></button><button className="text-button" onClick={onBrowse}>Explore plans</button><button className="text-button" onClick={onSignIn}>Already a member? Sign in</button></div><div className="trust-note"><Icon name="lock" size={16}/> Secure access with mobile verification</div></section><aside className="signed-out-panel"><div className="signed-panel-top"><img className="signed-hero-logo" src="/voltgrow-logo.svg" alt="VoltGrow"/><span className="eyebrow">MY ACCOUNT</span></div><div className="signed-panel-orbit"><span/><span/><strong>A</strong></div><div className="signed-panel-foot"><span>Personal dashboard</span><span>Plans · Wallet · Referrals</span></div></aside><section className="public-plans-preview"><div className="section-heading"><div><span className="eyebrow">EXPLORE VOLTGROW</span><h2>Available investment plans</h2></div><button className="inline-link" onClick={onBrowse}>View plans <Icon name="chevron" size={15}/></button></div>{plans.length ? <PlanCatalog plans={plans} onOpenPlan={onOpenPlan}/> : <p className="muted-line">Plans will appear here when published by the administrator.</p>}</section></div>
}

async function compressPlanImage(file, maxLength = 600000) {
  const supportedTypes = ['image/jpeg', 'image/png', 'image/webp']
  if (!supportedTypes.includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP image.')
  if (file.size > 12 * 1024 * 1024) throw new Error('Choose an image smaller than 12 MB.')
  const image = new Image()
  const objectUrl = URL.createObjectURL(file)
  try {
    const dimensions = await new Promise((resolve, reject) => {
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
      image.onerror = () => reject(new Error('This image could not be opened. Try another file.'))
      image.src = objectUrl
    })
    const scale = Math.min(1, 1200 / Math.max(dimensions.width, dimensions.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(dimensions.width * scale))
    canvas.height = Math.max(1, Math.round(dimensions.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Your browser could not prepare this image.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    for (let quality = 0.86; quality >= 0.5; quality -= 0.06) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality)
      if (dataUrl.length <= maxLength) return dataUrl
    }
    throw new Error(`This image is still too large after compression. Try a smaller image under ${Math.round(maxLength / 1000)} KB.`)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

const powerBankColorways = [
  ['#e8d7a9','#547f73'], ['#d7e0e9','#294958'], ['#ded6c8','#98704c'],
  ['#d4d7cf','#303b3b'], ['#e4dcbd','#66855b'], ['#c7d8df','#28566c'],
  ['#f0d1ad','#76513b'], ['#d9c6de','#59496a'], ['#cbd9ca','#3f604b'],
  ['#e4c8c0','#704b52'], ['#cbd2e1','#414c74'], ['#e5d9bd','#6c5d35'],
  ['#d0dfdc','#3b6662'], ['#e1c4a6','#755037'], ['#d2d8c1','#59633f'],
  ['#d4c8ed','#51466c'], ['#f0d6cf','#79524c'], ['#c5dbe6','#354f68'],
]

function planArtworkVariant(plan, fallback = 0) {
  const ordinal = Number(plan?.slug?.match(/-(\d{2})$/)?.[1])
  const index = Number.isFinite(ordinal) && ordinal > 0 ? ordinal - 1 : fallback % 9
  return (plan?.category === 'VIP' ? 9 : 0) + index
}

function orderPlanCatalog(plans) {
  return [...plans].sort((a, b) => {
    const rank = (plan) => plan.comingSoon ? 2 : plan.termsReady ? 0 : 1
    return rank(a) - rank(b) || planArtworkVariant(a) - planArtworkVariant(b)
  })
}

function PlanCatalog({ plans, onOpenPlan, wallet }) {
  const [selectedCategory, setSelectedCategory] = useState('Daily')
  const [currentPage, setCurrentPage] = useState(1)
  const perPage = 4
  const categories = ['Daily', 'VIP']
  const categoryPlans = orderPlanCatalog(plans.filter((plan) => plan.category === selectedCategory))
  const pageCount = Math.max(1, Math.ceil(categoryPlans.length / perPage))
  const page = Math.min(currentPage, pageCount)
  const startIndex = (page - 1) * perPage
  const visiblePlans = categoryPlans.slice(startIndex, startIndex + perPage)

  function selectCategory(category) {
    setSelectedCategory(category)
    setCurrentPage(1)
  }

  return <>
    <div className="plan-category-tabs" role="tablist" aria-label="Plan categories">
      {categories.map((category) => <button type="button" role="tab" aria-selected={selectedCategory === category} className={selectedCategory === category ? 'selected' : ''} key={category} onClick={() => selectCategory(category)}>{category}<span className="plan-category-count">{plans.filter((plan) => plan.category === category).length}</span></button>)}
    </div>
    {visiblePlans.length ? <div className="plan-grid home-plans" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>{visiblePlans.map((plan, index) => <PlanCard key={plan.id} plan={plan} index={index} wallet={wallet} onOpen={onOpenPlan}/>)}</div> : <EmptyState title={`No ${selectedCategory} plans yet`} description="Published plans in this category will appear here."/>}
    {categoryPlans.length > perPage && <div className="plan-pagination" aria-label={`${selectedCategory} plan pages`}>
      <div className="plan-pagination-controls">
        <button type="button" className="plan-page-arrow previous" onClick={() => setCurrentPage((value) => Math.max(1, value - 1))} disabled={page === 1} aria-label="Previous plan page"><Icon name="chevron" size={15}/></button>
        {Array.from({ length: pageCount }, (_, index) => index + 1).map((pageNumber) => <button type="button" key={pageNumber} className={`plan-page-number ${page === pageNumber ? 'selected' : ''}`} onClick={() => setCurrentPage(pageNumber)} aria-label={`Page ${pageNumber}`} aria-current={page === pageNumber ? 'page' : undefined}>{String(pageNumber).padStart(2, '0')}</button>)}
        <button type="button" className="plan-page-arrow" onClick={() => setCurrentPage((value) => Math.min(pageCount, value + 1))} disabled={page === pageCount} aria-label="Next plan page"><Icon name="chevron" size={15}/></button>
      </div>
      <div className="plan-pagination-summary"><strong>{startIndex + 1}–{Math.min(startIndex + perPage, categoryPlans.length)}</strong><span> OF {categoryPlans.length} PLANS</span></div>
    </div>}
  </>
}

function PowerBankArt({ variant = 0 }) {
  const normalizedVariant = ((Number(variant) % powerBankColorways.length) + powerBankColorways.length) % powerBankColorways.length
  const palette = powerBankColorways[normalizedVariant]
  const shape = normalizedVariant % 6
  const radius = [18, 10, 27, 15, 22, 8][shape]
  const model = String(normalizedVariant + 1).padStart(2, '0')
  return <svg className="powerbank-art" viewBox="0 0 260 180" role="img" aria-label={'VoltGrow power bank model ' + model}>
    <ellipse cx="132" cy="157" rx="72" ry="11" fill="rgba(0,0,0,.22)"/>
    <rect x="54" y="25" width="148" height="128" rx={radius} fill={palette[1]}/>
    <rect x="64" y="35" width="128" height="108" rx={Math.max(6,radius-7)} fill={palette[0]}/>
    <rect x="83" y="53" width="90" height="29" rx="7" fill={palette[1]} opacity=".88"/>
    <text x="128" y="72" textAnchor="middle" fill="#fff" fontSize="11" fontFamily="Arial" fontWeight="700">VOLTGROW POWER</text>
    <circle cx="95" cy="111" r="5" fill={palette[1]}/><circle cx="111" cy="111" r="5" fill={palette[1]}/><circle cx="127" cy="111" r="5" fill={palette[1]}/>
    <rect x="145" y="104" width="26" height="14" rx="4" fill={palette[1]}/>
    <path d="M80 91h96" stroke={palette[1]} strokeWidth="2" opacity=".4"/>
    <text x="128" y="135" textAnchor="middle" fill={palette[1]} fontSize="9" fontFamily="Arial" fontWeight="700">MODEL {model}</text>
    <rect x="111" y="19" width="34" height="7" rx="3.5" fill={palette[1]}/>
  </svg>
}

function isPowerBankPlan(plan) { return /power.?bank/i.test((plan.category || '') + ' ' + (plan.name || '')) }

function PlanCard({ plan, onOpen, compact = false, index = 0, wallet }) {
  const artworkVariant = planArtworkVariant(plan, index)
  const tint = ['gold', 'green', 'blue'][artworkVariant % 3]
  const limit = Math.max(1, Number(plan.purchaseLimit) || 2)
  const used = Math.max(0, Number(wallet?.planUsage?.[plan.id] || 0))
  const reachedLimit = used >= limit
  const availability = plan.comingSoon ? 'Coming soon' : !plan.termsReady ? 'Unavailable' : reachedLimit ? 'Limit reached' : 'Available'
  const canBuy = !plan.comingSoon && plan.termsReady && !reachedLimit
  const ctaLabel = plan.comingSoon ? 'Coming soon' : !plan.termsReady ? 'Unavailable' : reachedLimit ? 'Limit reached' : 'Buy Now'
  return <article className={`plan-card ${compact ? 'plan-card-compact' : ''} ${plan.comingSoon ? 'is-locked' : ''}`}>
    <div className={`plan-art ${tint} ${plan.imageUrl ? 'has-image' : ''}`}>{plan.imageUrl ? <img className="plan-art-image" src={plan.imageUrl} alt="" loading="lazy"/> : isPowerBankPlan(plan) ? <PowerBankArt variant={artworkVariant}/> : <span className="plan-symbol"><Icon name={['sun','spark','shield'][artworkVariant % 3]} size={26}/></span>}<span className="plan-art-label">VOLTGROW · {plan.category || 'PLAN'} · {String(artworkVariant + 1).padStart(2, '0')}</span><span className="plan-orbit orbit-one"/><span className="plan-orbit orbit-two"/>{plan.comingSoon && <span className="plan-lock-overlay" aria-hidden="true"><Icon name="lock" size={20}/></span>}</div>
    <div className="plan-card-body">
      <div className="plan-card-topline"><span className="eyebrow">{plan.category || 'INVESTMENT PLAN'}</span><span className="plan-limit"><span>Limit</span><b>{used}/{limit}</b></span></div>
      <div className="plan-title-row"><h3>{plan.name}</h3><span className={`plan-availability ${plan.comingSoon || reachedLimit ? 'is-muted' : ''}`}>{availability}</span></div>
      <p>{plan.summary || 'Review the fixed investment amount, daily profit and duration.'}</p>
      <div className="plan-card-metrics">
        <div className="plan-metric plan-metric-price"><span>Investment amount</span><strong>{formatINR(plan.pricePaise, true)}</strong></div>
        <div className="plan-metric"><span>Daily profit</span><strong>{plan.termsReady ? formatINR(plan.dailyProfitPaise || 0, true) : '—'}</strong></div>
        <div className="plan-metric"><span>Duration</span><strong>{plan.termsReady ? durationLabel(plan.durationDays) : '—'}</strong></div>
        <div className="plan-metric"><span>Total profit</span><strong>{plan.termsReady ? formatINR(plan.profitReturnPaise || 0, true) : '—'}</strong></div>
      </div>
    </div>
    <div className="plan-card-actions">
      <button type="button" className="plan-buy-button" disabled={!canBuy} onClick={() => onOpen(plan)} aria-label={canBuy ? `Buy Now: ${plan.name}` : `${plan.name}: ${ctaLabel}`}>
        <span>{ctaLabel}</span>{canBuy && <Icon name="chevron" size={17}/>}
      </button>
    </div>
  </article>
}

function HomeAnnouncementPopup({ item, visible }) {
  const [dismissed, setDismissed] = useState(false)
  const open = visible && !dismissed
  const actionUrl = item.metadata?.url || ''
  const buttonLabel = item.metadata?.buttonLabel?.trim() || 'Join Telegram Channel'

  function close() { setDismissed(true) }

  useEffect(() => {
    if (!open) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event) => { if (event.key === 'Escape') close() }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  if (!open) return null
  return <div className="home-announcement-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}>
    <section className="home-announcement-card" role="dialog" aria-modal="true" aria-labelledby="home-announcement-title">
      {item.imageUrl && <div className="home-announcement-visual"><img src={item.imageUrl} alt="" /></div>}
      <button type="button" className="home-announcement-close" onClick={close} aria-label="Close announcement"><Icon name="close" size={21}/></button>
      <div className="home-announcement-content">
        <span className="home-announcement-eyebrow"><Icon name="spark" size={15}/>{item.metadata?.eyebrow || 'VOLTGROW · LATEST NEWS'}</span>
        <h2 id="home-announcement-title">{item.title}</h2>
        {item.body && <p>{item.body}</p>}
      </div>
      <footer className="home-announcement-footer">
        {actionUrl
          ? <a className="home-announcement-cta" href={actionUrl} target={actionUrl.startsWith('https://') ? '_blank' : undefined} rel={actionUrl.startsWith('https://') ? 'noreferrer' : undefined} onClick={close}>{buttonLabel}<Icon name="chevron" size={17}/></a>
          : <button type="button" className="home-announcement-cta" disabled title="Telegram channel URL not configured">{buttonLabel}<Icon name="chevron" size={17}/></button>}
        {!actionUrl && <p style={{ margin: '8px 0 0', color: 'var(--muted)', fontSize: 10, textAlign: 'center' }}>Telegram channel link is not set yet.</p>}
      </footer>
    </section>
  </div>
}

function HomePage({ wallet, plans, news, banners, onOpenPlan, setPage }) {
  const reserved = wallet?.wallet?.reservedPaise || 0
  const transactions = wallet?.transactions || []
  return <>
    {banners.length > 0 && <JewelryCarousel items={banners}/>}
    <section className="home-summary-grid"><div className="side-cards"><div className="small-stat-card"><div className="stat-card-top"><span className="stat-icon"><Icon name="wallet" size={18}/></span><span className="eyebrow">RESERVED</span></div><strong>{formatINR(reserved, true)}</strong><span className="stat-caption">Withdrawal requests under review</span></div><div className="small-stat-card second-stat"><div className="stat-card-top"><span className="stat-icon lavender"><Icon name="layers" size={18}/></span><span className="eyebrow">ACTIVE PLANS</span></div><strong>{wallet?.positions?.length || 0}</strong><button className="inline-link" onClick={() => setPage('Plans')}>View plans <Icon name="chevron" size={14}/></button></div></div></section>
    <section className="quick-actions" aria-label="Quick actions">
      <button className="quick-action" onClick={() => setPage('Wallet')}><span className="quick-action-icon"><Icon name="wallet" size={19}/></span><span>Wallet</span></button>
      <button className="quick-action" onClick={() => setPage('Plans')}><span className="quick-action-icon"><Icon name="layers" size={19}/></span><span>Explore plans</span></button>
      <button className="quick-action" onClick={() => setPage('Referrals')}><span className="quick-action-icon"><Icon name="users" size={19}/></span><span>Referrals</span></button>
      <button className="quick-action" onClick={() => setPage('Support')}><span className="quick-action-icon"><Icon name="help" size={19}/></span><span>Support</span></button>
    </section>
    <section className="section-block"><div className="section-heading"><div><span className="eyebrow">INVESTMENT PLANS</span><h2>Available plans</h2></div><button className="inline-link" onClick={() => setPage('Plans')}>View all <Icon name="chevron" size={15}/></button></div>{plans.length ? <PlanCatalog plans={plans} wallet={wallet} onOpenPlan={onOpenPlan}/> : <EmptyState title="No plans are published yet" description="Published plans will appear here with their own profile and terms."/>}</section>
    <section className="section-block activity-block"><div className="section-heading"><div><span className="eyebrow">ACCOUNT LEDGER</span><h2>Recent activity</h2></div><button className="inline-link" onClick={() => setPage('Wallet')}>Open wallet <Icon name="chevron" size={15}/></button></div>{transactions.length ? <TransactionList items={transactions.slice(0, 4)}/> : <EmptyState title="No activity yet" description="Your wallet transactions will appear here."/>}</section>
    {news.length > 0 && <section className="section-block"><div className="section-heading"><div><span className="eyebrow">VOLTGROW JOURNAL</span><h2>News & updates</h2></div></div><div className="news-grid">{news.slice(0, 3).map((item) => <article className="news-card" key={item._id}>{item.imageUrl && <img src={item.imageUrl} alt="" loading="lazy"/>}<div><span className="eyebrow">{new Date(item.createdAt).toLocaleDateString()}</span><h3>{item.title}</h3><p>{item.body}</p></div></article>)}</div></section>}
    <div className="demo-note"><span className="demo-mark">i</span><span>Wallet figures reflect approved account records. Plan terms are shown as published by the administrator.</span></div>
  </>
}

function JewelryCarousel({ items }) {
  const slides = items.filter((item) => item.imageUrl).slice(0, 10)
  const [activeIndex, setActiveIndex] = useState(0)
  const touchStartX = useRef(null)
  const currentIndex = slides.length ? activeIndex % slides.length : 0
  const active = slides[currentIndex]

  useEffect(() => {
    if (slides.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
    const timer = window.setInterval(() => setActiveIndex((index) => (index + 1) % slides.length), 5200)
    return () => window.clearInterval(timer)
  }, [slides.length])

  if (!active) return null
  const move = (direction) => setActiveIndex((index) => (index + direction + slides.length) % slides.length)
  const content = <>
    <img className="jewelry-carousel-image" src={active.imageUrl} alt={active.title || 'Jewellery collection'} />
    <div className="jewelry-carousel-shade"/>
    <div className="jewelry-carousel-copy"><span className="eyebrow">VOLTGROW · JEWELLERY</span><h2>{active.title || 'Discover the collection'}</h2>{active.body && <p>{active.body}</p>}{active.metadata?.url && <a className="jewelry-carousel-link" href={active.metadata.url} target="_blank" rel="noreferrer">Explore collection <Icon name="chevron" size={14}/></a>}{active.metadata?.photoCredit && active.metadata?.sourceUrl && <a className="jewelry-carousel-credit" href={active.metadata.sourceUrl} target="_blank" rel="noreferrer">Photo by {active.metadata.photoCredit} on Unsplash</a>}</div>
    {slides.length > 1 && <><span className="jewelry-carousel-count">{currentIndex + 1} / {slides.length}</span><div className="jewelry-carousel-controls"><button type="button" onClick={() => move(-1)} aria-label="Previous jewelry image"><Icon name="chevron" size={17}/></button><button type="button" onClick={() => move(1)} aria-label="Next jewelry image"><Icon name="chevron" size={17}/></button></div><div className="jewelry-carousel-dots" aria-label="Choose jewelry image">{slides.map((slide, index) => <button key={slide._id || slide.slug} type="button" className={index === currentIndex ? 'active' : ''} onClick={() => setActiveIndex(index)} aria-label={`Show image ${index + 1}`}/>)}</div></>}
  </>
  return <section className="jewelry-carousel" aria-label="Jewellery image carousel" aria-roledescription="carousel"><div className="jewelry-carousel-slide" onTouchStart={(event) => { touchStartX.current = event.touches[0]?.clientX ?? null }} onTouchEnd={(event) => { if (touchStartX.current == null) return; const delta = event.changedTouches[0]?.clientX - touchStartX.current; touchStartX.current = null; if (Math.abs(delta) > 45) move(delta < 0 ? 1 : -1) }}>{content}</div></section>
}

function PlansPage({ plans, onOpenPlan, wallet }) {
  return <>
    <PageHeading eyebrow="VOLTGROW INVESTMENT PLANS" title="Investment plans" subtitle="Compare investment amounts, daily profit, durations and plan limits."/>
    <div className="plan-intro"><div className="intro-seal"><Icon name="spark" size={24}/></div><div><strong>One clear card per plan.</strong><p>Total profit is calculated as daily profit × duration in days.</p></div></div>
    <PlanCatalog plans={plans} wallet={wallet} onOpenPlan={onOpenPlan}/>
    <div className="demo-note"><span className="demo-mark">i</span><span>Purchases activate immediately and are deducted from the available wallet balance.</span></div>
  </>
}

function PlanDetail({ plan, onBack, onApply, signedOut, onSignIn, wallet }) {
  const [requestKey, setRequestKey] = useState(newRequestKey)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const limit = Math.max(1, Number(plan.purchaseLimit) || 2)
  const used = Math.max(0, Number(wallet?.planUsage?.[plan.id] || 0))
  const reachedLimit = !signedOut && used >= limit
  const walletAvailablePaise = Number(wallet?.wallet?.availablePaise || 0)
  const hasWallet = Boolean(wallet?.wallet)
  const insufficientBalance = !signedOut && hasWallet && walletAvailablePaise < Number(plan.pricePaise || 0)
  const payoutLabel = 'Daily profit'
  async function submit(event) {
    event.preventDefault()
    if (signedOut) return onSignIn()
    setBusy(true); setError('')
    try { await onApply(plan, plan.price, requestKey); setRequestKey(newRequestKey()) } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return <>
    <button className="back-link" onClick={onBack}>← <span>All investment plans</span></button>
    <div className="detail-grid">
      <div>
        <div className={`detail-art plan-art ${['gold','green','blue'][planArtworkVariant(plan) % 3]} ${plan.imageUrl ? 'has-image' : ''}`}>{plan.imageUrl ? <img className="plan-art-image" src={plan.imageUrl} alt="" fetchPriority="high"/> : isPowerBankPlan(plan) ? <PowerBankArt variant={planArtworkVariant(plan)}/> : <span className="plan-symbol"><Icon name="spark" size={34}/></span>}<span className="plan-art-label">VOLTGROW · {plan.category || 'PLAN'} · {String(planArtworkVariant(plan) + 1).padStart(2, '0')}</span><span className="plan-orbit orbit-one"/><span className="plan-orbit orbit-two"/></div>
        <div className="detail-overview"><span className="eyebrow">{plan.category || 'INVESTMENT PLAN'}</span>{plan.comingSoon && <span className="plan-availability is-muted">Coming soon</span>}<h1>{plan.name}</h1><p>{plan.summary}</p></div>
        <div className="detail-panel">
          <span className="eyebrow">PLAN OVERVIEW</span><h2>Published information</h2><p>{plan.details || 'The administrator has not added further plan information.'}</p>
          <div className="detail-facts">
            <div><span>Investment amount</span><strong>{formatINR(plan.pricePaise, true)}</strong></div>
            <div><span>{payoutLabel}</span><strong>{plan.termsReady ? formatINR(plan.profitPerCyclePaise || 0, true) : '—'}</strong></div>
            <div><span>Duration</span><strong>{plan.termsReady ? durationLabel(plan.durationDays) : '—'}</strong></div>
            <div><span>Total profit</span><strong>{plan.termsReady ? formatINR(plan.profitReturnPaise || 0, true) : '—'}</strong></div>
            <div><span>Investment cycle</span><strong>{plan.termsReady ? cycleLabel(plan.cycle) : '—'}</strong></div>
            <div><span>Purchase limit</span><strong>{used}/{limit}</strong></div>
          </div>
        </div>
      </div>
      <aside className="detail-aside">
        <span className="eyebrow">PLAN ACCESS</span><h3>{plan.comingSoon ? 'Coming soon.' : !plan.termsReady ? 'Plan unavailable.' : reachedLimit ? 'Limit reached.' : 'Buy this plan.'}</h3>
        <p>{plan.comingSoon ? 'This plan is not accepting applications yet.' : !plan.termsReady ? 'This plan can’t accept applications yet.' : reachedLimit ? 'You have reached the administrator-set purchase limit for this plan.' : 'This sends a purchase request for review. Your wallet is charged only after administrator approval.'}</p>
        <div className="aside-divider"/>
        <div className="aside-row"><span>Investment amount</span><strong>{formatINR(plan.pricePaise, true)}</strong></div>
        <div className="aside-row"><span>{payoutLabel}</span><strong>{plan.termsReady ? formatINR(plan.profitPerCyclePaise || 0, true) : '—'}</strong></div>
        <div className="aside-row"><span>Total profit · duration</span><strong>{plan.termsReady ? `${formatINR(plan.profitReturnPaise || 0, true)} · ${durationLabel(plan.durationDays)}` : '—'}</strong></div>
        <div className="aside-row"><span>Limit used</span><strong>{used}/{limit}</strong></div>
        {plan.comingSoon ? <button type="button" className="outline-button full-button" disabled>Coming soon</button> : !plan.termsReady ? <button type="button" className="outline-button full-button" disabled>Unavailable</button> : reachedLimit ? <button type="button" className="outline-button full-button" disabled>Limit reached</button> : <form onSubmit={submit}><label className="field-label" htmlFor="apply-amount">Investment amount (INR)</label><input className="form-input" id="apply-amount" value={plan.price} readOnly inputMode="decimal" required/><button className="primary-button full-button apply-button" disabled={busy || reachedLimit || plan.comingSoon || !plan.termsReady || insufficientBalance}>{busy ? 'Purchasing…' : signedOut ? 'Sign in to continue' : reachedLimit ? 'Purchase limit reached' : plan.comingSoon ? 'Coming soon' : insufficientBalance ? 'Insufficient wallet balance' : 'Buy now'} <Icon name="chevron" size={16}/></button></form>}
        {error && <p className="form-error">{error}</p>}
        <span className="small-legal">{signedOut ? 'Sign in to purchase this plan.' : 'Charged immediately from your available wallet balance (' + formatINR(walletAvailablePaise, true) + ' available). No administrator approval is required.'}</span>
      </aside>
    </div>
  </>
}

function WalletPage({ wallet, onAction, onIncome, notify }) {
  const account = wallet?.wallet || { availablePaise: 0, investedPaise: 0, reservedPaise: 0 }
  const deposits = wallet?.deposits || []
  const withdrawals = wallet?.withdrawals || []
  return <><PageHeading eyebrow="YOUR MONEY, IN ONE PLACE" title="Wallet" subtitle="Track approved credits, transfer requests and wallet activity." action={<button className="secondary-button" onClick={() => onAction('deposit')}>+ Deposit with GoGoPay</button>}/><section className="wallet-overview"><div className="wallet-main-balance"><span className="eyebrow">AVAILABLE BALANCE</span><strong>{formatINR(account.availablePaise, true)}</strong><p>Only approved credits appear as available balance.</p><div className="wallet-actions"><button className="primary-button" onClick={() => onAction('deposit')}><Icon name="arrowDown" size={17}/> GoGoPay deposit</button><button className="outline-button" onClick={() => onAction('transfer')}><Icon name="swap" size={17}/> Transfer</button><button className="outline-button" onClick={() => onAction('withdrawal')}><Icon name="arrowUp" size={17}/> Withdraw</button></div></div><div className="wallet-mini"><div><span className="eyebrow">INVESTED</span><strong>{formatINR(account.investedPaise, true)}</strong></div><div><span className="eyebrow">RESERVED FOR WITHDRAWALS</span><strong className="accent-text">{formatINR(account.reservedPaise, true)}</strong></div></div></section><section className="section-block"><div className="section-heading"><div><span className="eyebrow">ACCOUNT HISTORY</span><h2>Transactions</h2></div><button className="inline-link" onClick={onIncome}>Income details <Icon name="chevron" size={14}/></button></div>{wallet?.transactions?.length ? <TransactionList items={wallet.transactions}/> : <EmptyState title="No transactions yet" description="Approved deposits, transfers and plan applications will be listed here."/>}</section><section className="section-block"><div className="section-heading"><div><span className="eyebrow">REQUEST TRACKING</span><h2>Deposits and withdrawals</h2></div></div><div className="request-list">{[...deposits.map((item) => ({ ...item, type: 'Deposit' })), ...withdrawals.map((item) => ({ ...item, type: 'Withdrawal' }))].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map((item) => <div className="request-row" key={`${item.type}-${item._id}`}><div><strong>{item.type} · {formatINR(item.amountPaise, true)}</strong><span>{new Date(item.createdAt).toLocaleString()}</span>{item.type === 'Withdrawal' && (item.payoutDetails || item.payoutAddress) && <span className="payout-destination">{item.payoutMethod || 'Payout details'} · {item.payoutDetails || item.payoutAddress}</span>}{item.type === 'Withdrawal' && item.payoutNote && <span>{item.payoutNote}</span>}{item.type === 'Withdrawal' && item.payoutUtr && <span>IMPS UTR · {item.payoutUtr}</span>}</div><StatusPill status={item.status}/></div>)}</div></section><section className="section-block"><div className="section-heading"><div><span className="eyebrow">INVESTMENT TRACKING</span><h2>Plan applications</h2></div></div>{wallet?.planApplications?.length ? <div className="request-list">{wallet.planApplications.map((item) => <div className="request-row" key={item._id}><div><strong>{item.planName} · {formatINR(item.amountPaise, true)}</strong><span>Submitted {new Date(item.createdAt).toLocaleString()}</span></div><StatusPill status={item.status}/></div>)}</div> : <EmptyState title="No plan applications yet" description="Requests and administrator decisions will be shown here."/>}</section><div className="demo-note"><span className="demo-mark">i</span><span>GoGoPay deposits are credited automatically only after the provider's signed payment status is verified and the transaction is securely recorded. Pending payments do not increase your balance. GoGoPay IMPS withdrawals are settled automatically after signed payout verification; pending funds remain reserved.</span></div></>
}

function TransactionList({ items }) {
  return <div className="transaction-list">{items.map((item, index) => {
    const credit = item.direction === 'credit'
    const title = item.description || item.kind?.replaceAll('_', ' ') || 'Wallet transaction'
    return <div className="transaction-row" key={item._id || index}><span className={`transaction-icon ${credit ? 'positive' : 'neutral'}`}><Icon name={credit ? 'arrowDown' : 'chart'} size={18}/></span><div className="transaction-description"><strong>{title}</strong><span>{new Date(item.createdAt).toLocaleString()} · {item.status || 'posted'}</span></div><strong className={`transaction-amount ${credit ? 'positive' : 'neutral'}`}>{credit ? '+' : '−'} {formatINR(item.amountPaise, true)}</strong></div>
  })}</div>
}

function ReferralPage({ referrals, rewards, notify }) {
  const rates = rewards?.policy?.referralRates || [0,0,0]
  const levels = referrals?.levels || rates.map((_, index) => ({ level: index + 1, count: 0 }))
  const extendedCount = levels.slice(1).reduce((sum, level) => sum + (level.count || 0), 0)
  const inviteLink = referrals?.referralCode ? (() => { const url = new URL('https://www.voltgrow.pro/'); url.searchParams.set('page','register'); url.searchParams.set('ref', referrals.referralCode); return url.toString() })() : ''
  async function copy(value, success) {
    if (!value) return notify('Your invite link will appear after you sign in.')
    try { await navigator.clipboard.writeText(value); notify(success) }
    catch { const field = document.createElement('textarea'); field.value = value; field.style.position='fixed'; document.body.appendChild(field); field.select(); const ok=document.execCommand('copy'); field.remove(); notify(ok ? success : value) }
  }
  async function share() { if (!inviteLink) return notify('Your invite link will appear after you sign in.'); if (!navigator.share) return copy(inviteLink,'Invite link copied'); try { await navigator.share({title:'Join VoltGrow', text:'Create your VoltGrow account with my invite link.', url:inviteLink}) } catch (err) { if (err?.name !== 'AbortError') copy(inviteLink,'Invite link copied') } }
  return <><PageHeading eyebrow="GROW TOGETHER" title="Share VoltGrow" subtitle="Invite someone with your personal code and follow your configured referral network."/><section className="referral-hero"><div className="referral-copy"><span className="eyebrow">YOUR INVITE CODE</span><h2>Good things are<br/>better shared.</h2><p>Your invite opens the separate registration page with your code filled in.</p><div className="invite-code"><span>{referrals?.referralCode || '—'}</span><button onClick={() => copy(referrals?.referralCode,'Referral code copied')} aria-label="Copy code"><Icon name="copy" size={17}/></button></div><div className="invite-link"><span title={inviteLink}>{inviteLink || 'Sign in to create an invite link'}</span><button onClick={() => copy(inviteLink,'Invite link copied')} aria-label="Copy link"><Icon name="copy" size={16}/></button></div><div className="invite-actions"><button className="invite-share-button" onClick={share}><Icon name="users" size={16}/> Share invite</button><button className="invite-copy-button" onClick={() => copy(inviteLink,'Invite link copied')}>Copy link</button></div></div></section>{Number(rewards?.policy?.referralJoinBonusPaise||0)>0&&<div className="bonus-rate-strip"><span>Direct referral joining bonus<b>{formatINR(rewards.policy.referralJoinBonusPaise,true)}</b></span></div>}{Number(rewards?.policy?.firstDepositLevel1Pct||0)>0&&<div className="bonus-rate-strip"><span>Level 1 first deposit commission<b>{rewards.policy.firstDepositLevel1Pct}%</b></span></div>}<section className="referral-stats"><div><span className="eyebrow">TOTAL NETWORK</span><strong>{referrals?.totalMembers || 0}</strong><span>across {levels.length} configured levels</span></div><div><span className="eyebrow">LEVEL 1</span><strong>{levels[0]?.count || 0}</strong><span>direct referrals</span></div><div><span className="eyebrow">LEVEL 2+</span><strong>{extendedCount}</strong><span>extended network</span></div></section><section className="section-block"><div className="section-heading"><div><span className="eyebrow">LEVELS {levels.length}</span><h2>Referral breakdown</h2></div></div><div className="level-list">{levels.map((level) => <div className="level-card" key={level.level}><span className="level-icon level-green"><Icon name="users" size={19}/></span><div className="level-content"><strong>Level {level.level}</strong><span>{level.level===1?'Direct referrals':'Referrals through level '+(level.level-1)}</span></div><div className="level-people"><strong>{level.count} members</strong><span>{Number(rates[level.level-1]||0)}% configured</span></div><span className="level-rate"><Icon name="chevron" size={17}/></span></div>)}</div></section><div className="demo-note"><span className="demo-mark">i</span><span>{rewards?.policy?.enabled?'Rewards follow the rates set by VoltGrow and are credited only after administrator review.':'Referral tracking is available. Reward rules appear when the administrator enables them.'}</span></div></>
}

function TeamPage({ team, onShare, onOpenIncome }) {
  const levels = team?.levels || [1, 2, 3].map((level) => ({ level, count: 0, investors: 0, investedPaise: 0, rechargePaise: 0, rewardPaidPaise: 0 }))
  const [selectedLevel, setSelectedLevel] = useState(null)
  const [memberPage, setMemberPage] = useState(1)
  const [memberData, setMemberData] = useState({ members: [], totalMembers: 0, pageSize: 20 })
  const [membersLoading, setMembersLoading] = useState(false)
  const [membersError, setMembersError] = useState('')

  useEffect(() => {
    if (!selectedLevel) return undefined
    let active = true
    setMembersLoading(true)
    setMembersError('')
    api(`/team/levels/${selectedLevel}/members?page=${memberPage}`)
      .then((result) => { if (active) setMemberData(result) })
      .catch((error) => { if (active) setMembersError(error.message || 'Could not load this team level.') })
      .finally(() => { if (active) setMembersLoading(false) })
    return () => { active = false }
  }, [selectedLevel, memberPage])

  function openLevel(level) {
    setMemberPage(1)
    setSelectedLevel(level)
  }

  if (selectedLevel) {
    const members = memberData.members || []
    const pageCount = Math.max(1, Math.ceil((memberData.totalMembers || 0) / (memberData.pageSize || 20)))
    const firstMember = memberData.totalMembers ? (memberPage - 1) * memberData.pageSize + 1 : 0
    const lastMember = Math.min(memberPage * memberData.pageSize, memberData.totalMembers || 0)
    const activityLabels = {
      deposit: 'Wallet recharge',
      investment: 'Plan purchase',
      referral_reward: 'Referral reward',
      plan_return: 'Plan profit return',
      investment_return: 'Investment principal returned',
      welcome_bonus: 'Welcome bonus',
      team_bonus: 'Team milestone reward',
      daily_bonus: 'Daily invite reward',
      withdrawal_hold: 'Withdrawal request',
      withdrawal_refund: 'Withdrawal refund',
      transfer_in: 'Wallet transfer received',
      transfer_out: 'Wallet transfer sent',
    }
    return <>
      <PageHeading eyebrow={`LEVEL ${selectedLevel} MEMBERS`} title="Team members" subtitle="Member contact details and recent account activity for this referral level." action={<button type="button" className="outline-button" onClick={() => setSelectedLevel(null)}>← Back to levels</button>}/>
      <section className="team-members-summary">
        <div><span className="eyebrow">LEVEL ${selectedLevel}</span><strong>{memberData.totalMembers || 0} members</strong></div>
        <span>{memberData.totalMembers ? `Showing ${firstMember}–${lastMember}` : 'No members in this level yet'}</span>
      </section>
      {membersError && <div className="form-error team-members-error" role="alert">{membersError}</div>}
      {membersLoading ? <div className="loading-state team-members-loading" role="status"><div className="loading-spinner"><span/></div><span>Loading level members…</span></div> : members.length ? <div className="team-member-list">
        {members.map((member) => <article className="team-member-card" key={member.id}>
          <div className="team-member-heading">
            <span className="team-member-avatar">{(member.name || 'A').trim().slice(0, 1).toUpperCase()}</span>
            <div className="team-member-identity">
              <strong>{member.name || 'VoltGrow member'}</strong>
              <a href={`tel:+91${member.phone}`}>+91 {member.phone}</a>
            </div>
            <span className="team-member-joined">Joined {member.joinedAt ? new Date(member.joinedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</span>
          </div>
          <div className="team-member-metrics">
            <div><span>Plan purchases</span><strong>{member.planPurchaseCount || 0}</strong></div>
            <div><span>Plan value</span><strong>{formatINR(member.investedPaise || 0, true)}</strong></div>
            <div><span>Approved recharges</span><strong>{member.rechargeCount || 0} · {formatINR(member.rechargePaise || 0, true)}</strong></div>
            <div><span>Rewards paid</span><strong>{formatINR(member.rewardsPaidPaise || 0, true)}</strong></div>
            <div><span>Active plans</span><strong>{member.activePlanCount || 0} · {formatINR(member.activePlanValuePaise || 0, true)}</strong></div>
            <div><span>Investor status</span><strong>{member.investor ? 'Invested' : 'Not yet invested'}</strong></div>
          </div>
          <div className="team-member-activity">
            <div className="team-member-activity-heading"><strong>Recent activity</strong><span>Latest {member.activities?.length || 0} wallet entries</span></div>
            {member.activities?.length ? <div className="team-activity-list">{member.activities.map((activity, index) => <div className="team-activity-row" key={activity.id || `${activity.kind}-${activity.createdAt}-${index}`}>
              <span className="team-activity-dot"/>
              <div><strong>{activityLabels[activity.kind] || activity.kind?.replaceAll('_', ' ') || 'Account activity'}</strong><span>{activity.description || 'Wallet activity'} · {activity.createdAt ? new Date(activity.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}</span></div>
              <b className={activity.direction === 'credit' ? 'team-activity-credit' : ''}>{activity.direction === 'credit' ? '+' : '−'}{formatINR(activity.amountPaise || 0, true)}</b>
            </div>)}</div> : <p className="team-no-activity">No wallet activity recorded yet.</p>}
          </div>
        </article>)}
      </div> : !membersError && <EmptyState title="No members at this level" description="Members who join through this referral level will appear here."/>}
      {!membersLoading && memberData.totalMembers > (memberData.pageSize || 20) && <div className="team-member-pagination">
        <button type="button" className="outline-button compact-button" onClick={() => setMemberPage((page) => Math.max(1, page - 1))} disabled={memberPage <= 1}>Previous</button>
        <span>Page {memberPage} of {pageCount}</span>
        <button type="button" className="outline-button compact-button" onClick={() => setMemberPage((page) => Math.min(pageCount, page + 1))} disabled={memberPage >= pageCount}>Next</button>
      </div>}
    </>
  }

  return <>
    <PageHeading eyebrow="YOUR NETWORK" title="Team overview" subtitle={`See active members, approved recharges and plan activity across ${levels.length} configured referral levels.`}/>
    <section className="team-summary-grid">
      <div><span className="eyebrow">TEAM MEMBERS</span><strong>{team?.totalMembers || 0}</strong></div>
      <div><span className="eyebrow">TEAM INVESTED</span><strong>{formatINR(team?.totalInvestedPaise || 0, true)}</strong></div>
      <div><span className="eyebrow">APPROVED RECHARGES</span><strong>{formatINR(team?.totalRechargePaise || 0, true)}</strong></div>
      <div><span className="eyebrow">REWARDS PAID</span><strong>{formatINR(team?.totalRewardPaidPaise || 0, true)}</strong></div>
    </section>
    <section className="section-block">
      <div className="section-heading"><div><span className="eyebrow">LEVEL DETAILS</span><h2>Team activity</h2></div></div>
      <div className="team-level-list">{levels.map((item) => <article className="team-level-card" key={item.level}>
        <div className="team-level-heading"><span className="level-icon level-green"><Icon name="users" size={19}/></span><div><span className="eyebrow">LEVEL {item.level}</span><strong>{item.count} members</strong></div></div>
        <div className="team-level-stats">
          <div><span>Investors</span><strong>{item.investors || 0}</strong></div>
          <div><span>Plan value</span><strong>{formatINR(item.investedPaise || 0, true)}</strong></div>
          <div><span>Recharges</span><strong>{formatINR(item.rechargePaise || 0, true)}</strong></div>
          <div><span>Rewards paid</span><strong>{formatINR(item.rewardPaidPaise || 0, true)}</strong></div>
        </div>
        <button type="button" className="team-level-view-button" onClick={() => openLevel(item.level)}><span>View team</span><span>{item.count || 0} members</span><Icon name="chevron" size={17}/></button>
      </article>)}</div>
    </section>
    <div className="team-actions"><button className="primary-button" onClick={onShare}><Icon name="share" size={17}/> Share invite link</button><button className="outline-button" onClick={onOpenIncome}>View income history</button></div>
    <div className="demo-note"><span className="demo-mark">i</span><span>Team totals use approved account records. Open a level to view member details and recent wallet activity.</span></div>
  </>
}
function IncomePage({ income, onWallet }) {
  const entries=income?.entries||[], claims=income?.claims||[]
  const labels={plan_return:'Plan profit return',investment_return:'Investment principal returned',referral_reward:'Referral reward',welcome_bonus:'Welcome bonus',team_bonus:'Team milestone bonus',daily_bonus:'Daily invite bonus'}
  return <><PageHeading eyebrow="YOUR ACCOUNT ACTIVITY" title="Income details" subtitle="Review posted plan returns, rewards and pending claims." action={<button className="secondary-button" onClick={onWallet}>Open wallet</button>}/><section className="income-summary-card"><div><span className="eyebrow">TOTAL POSTED INCOME</span><strong>{formatINR(income?.paidPaise||0,true)}</strong></div><p>Only posted entries have been credited to your wallet.</p></section><section className="section-block"><div className="section-heading"><div><span className="eyebrow">INCOME LEDGER</span><h2>Posted activity</h2></div></div>{entries.length?<div className="income-list">{entries.map((entry)=><div className="income-row" key={entry._id}><span className="income-row-icon"><Icon name="chart" size={17}/></span><div><strong>{labels[entry.kind]||entry.kind}</strong><span>{entry.description||'Wallet credit'} · {new Date(entry.createdAt).toLocaleString()}</span></div><div className="income-row-value"><strong>+{formatINR(entry.amountPaise,true)}</strong><StatusPill status={entry.status}/></div></div>)}</div>:<EmptyState title="No income entries yet" description="Approved returns and rewards will appear here."/>}</section><section className="section-block"><div className="section-heading"><div><span className="eyebrow">BONUS REQUESTS</span><h2>Claim status</h2></div></div>{claims.length?<div className="request-list">{claims.map((claim)=><div className="request-row" key={claim._id}><div><strong>{labels[claim.kind]||claim.kind} · {formatINR(claim.amountPaise,true)}</strong><span>Submitted {new Date(claim.createdAt).toLocaleString()}{claim.reviewNote?' · '+claim.reviewNote:''}</span></div><StatusPill status={claim.status}/></div>)}</div>:<EmptyState title="No bonus claims" description="Eligible rewards can be requested from Bonuses."/>}</section></>
}

function MyPage({ user, wallet, income, onNavigate, onLogout, onAdmin, onSavePhoto }) {
  const balance = wallet?.wallet?.availablePaise || 0
  const photoInput = useRef(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const links = [
    ['Messages', 'bell', 'Messages', 'Read replies and contact VoltGrow support.'],
    ['Personal information', 'user', 'Profile', 'Edit your name and contact details.'],
    ['Income details', 'chart', 'Income', 'View posted plan returns and rewards.'],
    ['Recharge details', 'arrowDown', 'RechargeDetails', 'Track INR deposit requests.'],
    ['Withdrawal details', 'arrowUp', 'WithdrawalDetails', 'Track INR withdrawal requests.'],
    ['Bonuses', 'spark', 'Bonuses', 'Review eligibility and reward claim status.'],
    ['About us', 'help', 'About', 'Read information published by VoltGrow.'],
    ['Download', 'arrowDown', 'Install', 'Install VoltGrow or add it to your home screen.'],
    ['Language', 'list', 'Settings', 'Choose an enabled content language.'],
    ['Settings', 'sun', 'Settings', 'Review your VoltGrow preferences.'],
  ]
  function open(destination) {
    onNavigate(destination)
  }
  async function changePhoto(event) {
    const file = event.target.files?.[0]
    if (!file) return
    setPhotoError('')
    setPhotoBusy(true)
    try {
      const avatarUrl = await compressPlanImage(file, 160_000)
      await onSavePhoto(avatarUrl)
    } catch (error) {
      setPhotoError(error.message || 'Could not update your profile photo.')
    } finally {
      setPhotoBusy(false)
      event.target.value = ''
    }
  }
  async function removePhoto() {
    setPhotoError('')
    setPhotoBusy(true)
    try { await onSavePhoto('') }
    catch (error) { setPhotoError(error.message || 'Could not remove your profile photo.') }
    finally { setPhotoBusy(false) }
  }
  return <>
    <section className="my-profile-summary" aria-label="Your profile">
      <button type="button" className="my-profile-photo-button" onClick={() => photoInput.current?.click()} disabled={photoBusy} aria-label={photoBusy ? 'Updating profile photo' : 'Change profile photo'}>
        {user.avatarUrl ? <img className="my-profile-photo" src={user.avatarUrl} alt="Your profile"/> : <span className="my-profile-photo-fallback">{initials(user.name)}</span>}
        <span className="my-profile-photo-edit"><Icon name="camera" size={15}/></span>
      </button>
      <input ref={photoInput} className="my-profile-photo-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={changePhoto}/>
      <h2 className="my-profile-name">{user.name || 'VoltGrow member'}</h2>
      <div className="my-profile-contacts"><span>+91 {user.mobile}</span><i aria-hidden="true"/><span>{user.email || 'Email not added'}</span></div>
      <div className="my-profile-photo-actions"><span>{photoBusy ? 'Updating photo…' : 'Tap photo to change'}</span>{user.avatarUrl && <><b aria-hidden="true">·</b><button type="button" onClick={removePhoto} disabled={photoBusy}>Remove photo</button></>}</div>
      {photoError && <p className="my-profile-photo-error" role="alert">{photoError}</p>}
    </section>
    <section className="my-overview" aria-label="Account summary">
      <button onClick={() => onNavigate('Wallet')}><span>Balance</span><strong>{formatINR(balance, true)}</strong></button>
      <span className="my-overview-divider"/>
      <button onClick={() => onNavigate('Income')}><span>Total income</span><strong>{formatINR(income?.paidPaise || 0, true)}</strong></button>
    </section>
    <section className="my-account-menu" aria-label="My account options">
      {links.map(([label, icon, destination, detail]) => <button className="my-account-link" key={label} onClick={() => open(destination)}><span className="my-account-link-icon"><Icon name={icon} size={19}/></span><span className="my-account-link-text"><strong>{label}</strong><small>{detail}</small></span><Icon name="chevron" size={19}/></button>)}
      {user?.role === 'admin' && <button className="my-account-link" onClick={onAdmin}><span className="my-account-link-icon"><Icon name="shield" size={19}/></span><span className="my-account-link-text"><strong>Admin console</strong><small>Manage plans, users and account reviews.</small></span><Icon name="chevron" size={19}/></button>}
      <button className="my-account-link my-account-logout" onClick={onLogout}><span className="my-account-link-icon"><Icon name="logout" size={19}/></span><span className="my-account-link-text"><strong>Log out</strong><small>Sign out from this device.</small></span><Icon name="chevron" size={19}/></button>
    </section>
  </>
}

function WalletRequestHistory({ type, wallet, onAction }) {
  const isDeposit = type === 'deposit'
  const items = isDeposit ? (wallet?.deposits || []) : (wallet?.withdrawals || [])
  const title = isDeposit ? 'Recharge details' : 'Withdrawal details'
  return <><PageHeading eyebrow={isDeposit ? 'INR DEPOSIT HISTORY' : 'INR WITHDRAWAL HISTORY'} title={title} subtitle={isDeposit ? 'Track deposit references and administrator review.' : 'Track withdrawal requests and payout status.'} action={<button className="secondary-button" onClick={() => onAction(isDeposit ? 'deposit' : 'withdrawal')}>{isDeposit ? '+ Recharge' : '+ Withdraw'}</button>}/>
    {items.length ? <section className="my-history-list">{items.map((item) => <article className="my-history-row" key={item._id}><span className="my-history-icon"><Icon name={isDeposit ? 'arrowDown' : 'arrowUp'} size={18}/></span><div className="my-history-copy"><strong>{isDeposit ? 'INR recharge' : 'INR withdrawal'} · {formatINR(item.amountPaise, true)}</strong><span>{new Date(item.createdAt).toLocaleString()}</span>{item.paymentReference && <small>Reference · {item.paymentReference}</small>}{(item.payoutDetails || item.payoutAddress) && <small>{item.payoutMethod || 'Payout details'} · {item.payoutDetails || item.payoutAddress}</small>}{item.reviewNote && <small>Review · {item.reviewNote}</small>}{item.payoutUtr && <small>IMPS UTR · {item.payoutUtr}</small>}</div><StatusPill status={item.status}/></article>)}</section> : <EmptyState title={isDeposit ? 'No recharge requests yet' : 'No withdrawal requests yet'} description={isDeposit ? 'Your submitted deposit requests will appear here.' : 'Your submitted withdrawal requests will appear here.'} action={<button className="primary-button" onClick={() => onAction(isDeposit ? 'deposit' : 'withdrawal')}>{isDeposit ? 'Submit recharge' : 'Request withdrawal'}</button>}/>}
  </>
}

function BonusPage({ rewards, onClaim }) {
  const policy=rewards?.policy||{}, eligible=rewards?.eligibility||{}, claims=rewards?.claims||[]
  const items=[{kind:'referral_join',title:'Referral joining bonus',help:'Earned by the direct referrer when an invited member creates an account.',amount:policy.referralJoinBonusPaise||0,ready:false,auto:true},{kind:'welcome_bonus',title:'Welcome bonus',help:'Available after an approved deposit and accepted plan application.',amount:policy.welcomeBonusPaise||0,ready:eligible.welcome},{kind:'team_milestone',title:'Team milestone',help:'Your network must reach '+formatINR(policy.teamMilestonePaise||0,true)+' in active plan value.',amount:policy.teamMilestoneRewardPaise||0,ready:eligible.teamMilestone},{kind:'daily_invite',title:'Daily invite bonus',help:'A direct invite must have an accepted application today.',amount:policy.dailyInvitePaise||0,ready:eligible.dailyInvite}]
  return <><PageHeading eyebrow="REWARDS & BONUSES" title="Your bonuses" subtitle="Check eligibility and follow each claim."/><section className="bonus-policy-card"><span className="eyebrow">VOLTGROW REWARD POLICY</span><strong>{policy.enabled?'Rewards are enabled':'Rewards are paused'}</strong><p>VoltGrow sets the amounts and conditions. Claims are reviewed before wallet credits are posted.</p>{(policy.referralRates||[]).some((rate)=>rate>0)&&<div className="bonus-rate-strip">{policy.referralRates.map((rate,i)=><span key={i}>Level {i+1}<b>{rate}%</b></span>)}</div>}</section><div className="bonus-card-grid">{items.map((item)=>{const existing=claims.find((claim)=>claim.kind===item.kind&&(item.kind!=='daily_invite'||new Date(claim.createdAt).toDateString()===new Date().toDateString()));const can=Boolean(policy.enabled&&item.ready&&item.amount>0&&!existing);return <article className="bonus-card" key={item.kind}><span className="bonus-icon"><Icon name="spark" size={19}/></span><span className="eyebrow">VOLTGROW BONUS</span><h2>{item.title}</h2><strong className="bonus-value">{formatINR(item.amount,true)}</strong><p>{item.help}</p>{existing?<div className="bonus-claim-state"><span>{existing.status==='approved'?'Credited':existing.status==='rejected'?'Declined':'Under review'}</span><StatusPill status={existing.status}/></div>:item.auto?<button className="outline-button" disabled>{policy.enabled?(item.amount>0?'Earned on direct referrals':'Not configured'):'Rewards paused'}</button>:<button className={can?'primary-button':'outline-button'} disabled={!can} onClick={()=>onClaim(item.kind)}>{can?'Claim reward':policy.enabled?'Not available yet':'Rewards paused'}</button>}</article>})}</div><div className="demo-note"><span className="demo-mark">i</span><span>Rewards are credited only when the eligibility conditions are met and an administrator approves the claim.</span></div></>
}

function AboutPage({ items }) {
  return <><PageHeading eyebrow="ABOUT VOLTGROW" title="A considered way forward." subtitle="Account information and platform details."/><div className="about-content-grid">{items?.length?items.map((item)=><article className="about-card" key={item._id}>{item.imageUrl&&<img src={item.imageUrl} alt="" loading="lazy"/>}<span className="eyebrow">VOLTGROW</span><h2>{item.title}</h2><p>{item.body}</p>{item.metadata?.url&&<a href={item.metadata.url} target="_blank" rel="noreferrer">Learn more <Icon name="chevron" size={14}/></a>}</article>):<article className="about-card"><span className="eyebrow">VOLTGROW</span><h2>Account information</h2><p>For help with your account, deposits, plan applications or withdrawals, message VoltGrow support from the account menu.</p></article>}</div></>
}

function InstallPage({ installPrompt, onInstall }) {
  const standalone=window.matchMedia?.('(display-mode: standalone)').matches||window.navigator.standalone
  return <><PageHeading eyebrow="VOLTGROW ON YOUR DEVICE" title="Install VoltGrow" subtitle="Open your account from a home screen shortcut on your phone."/><section className="install-card"><span className="install-icon"><img className="install-brand-symbol" src="/voltgrow-icon.svg" alt="VoltGrow"/></span><div><span className="eyebrow">VOLTGROW WEB APP</span><h2>{standalone?'VoltGrow is installed':'A faster way back to VoltGrow'}</h2><p>{standalone?'You are using the installed VoltGrow app.':'Keep the live VoltGrow experience one tap away.'}</p></div>{installPrompt&&<button className="primary-button" onClick={onInstall}><Icon name="arrowDown" size={17}/> Install VoltGrow</button>}</section>{!installPrompt&&!standalone&&<section className="install-help"><h2>Add VoltGrow to your home screen</h2><ol><li>Open the browser menu on this page.</li><li>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li><li>Confirm the shortcut when your browser asks.</li></ol><p>Some browsers show installation after the site has loaded securely.</p></section>}</>
}

function MessagesPage({ onOpenSupport }) {
  return <><PageHeading eyebrow="VOLTGROW MESSAGES" title="Messages & support" subtitle="Read replies from VoltGrow and send a new message."/><section className="messages-card"><span className="messages-icon"><Icon name="bell" size={21}/></span><div><span className="eyebrow">ACCOUNT SUPPORT</span><h2>Your conversation</h2><p>Support messages stay attached to your account so you can review replies later.</p></div><button className="primary-button" onClick={onOpenSupport}>Open messages <Icon name="chevron" size={15}/></button></section></>
}

function SettingsPage({ theme, languages = ['en'], language = 'en', onLanguageChange }) {
  const current = themes.find((item) => item.id === theme) || themes[0]
  return <>
    <PageHeading eyebrow="YOUR VOLTGROW EXPERIENCE" title="Settings" subtitle="Choose your content language and review the live platform appearance."/>
    <section className="settings-panel live-appearance-panel">
      <div className="settings-panel-heading"><span className="eyebrow">CURRENT LIVE THEME</span><h2>{current.name}</h2><p>The same premium theme is published to all VoltGrow users.</p></div>
      <div className="live-appearance-swatches">{current.colors.map((color) => <span key={color} style={{ background: color }}/>)}</div>
      <p className="live-appearance-help"><Icon name="shield" size={17}/> Appearance changes are managed by the administrator.</p>
    </section>
    <section className="settings-panel language-settings-panel">
      <span className="eyebrow">CONTENT LANGUAGE</span><h2>Your language</h2>
      <p>Choose from languages enabled by VoltGrow. Content without a translation stays in English.</p>
      <label className="field-label" htmlFor="voltgrow-language">Language</label>
      <select id="voltgrow-language" className="form-input" value={languages.includes(language) ? language : 'en'} onChange={(event) => onLanguageChange(event.target.value)}>
        {languages.map((code) => <option value={code} key={code}>{code.toUpperCase()}</option>)}
      </select>
    </section>
  </>
}

function ThemeStudio({ activeTheme, draftTheme, onSelect, onPublish, busy }) {
  const selected = themes.find((item) => item.id === draftTheme) || themes[0]
  const live = themes.find((item) => item.id === activeTheme) || themes[0]
  const selectedIsFree = ['emerald', 'ivory'].includes(selected.id)
  const telegramUrl = 'https://t.me/cleverengineers'
  return <section className="theme-studio">
    <div className="studio-intro">
      <div><span className="eyebrow">GLOBAL VISUAL IDENTITY</span><h2>Choose the experience everyone sees.</h2><p>Emerald Luxe and Ivory Champagne are free to activate. Every other theme costs ₹30; contact the developer on Telegram to activate it.</p></div>
      <span className="studio-live-status"><i/> Live now: {live.name}</span>
    </div>
    <div className="studio-grid">
      {themes.map((item) => {
        const isFree = ['emerald', 'ivory'].includes(item.id)
        const isSelected = draftTheme === item.id
        return <div className={'studio-theme-option ' + (!isFree ? 'is-premium' : '')} key={item.id}>
          <button type="button" disabled={!isFree} onClick={() => isFree && onSelect(item.id)} aria-pressed={isFree ? isSelected : undefined} aria-label={isFree ? 'Preview ' + item.name : item.name + ' requires developer activation'} className={'studio-theme-card ' + (isSelected ? 'is-selected' : '') + (!isFree ? ' is-locked' : '')}>
            <span className="studio-mini-phone" data-preview-theme={item.id}>
              <span className="studio-phone-top"><span>9:41</span><span>●●●</span></span>
              <span className="studio-phone-brand"><img className="studio-phone-official-logo" src="/voltgrow-logo.svg" alt="VoltGrow"/></span>
              <span className="studio-phone-greeting">Welcome back</span>
              <span className="studio-phone-balance"><small>Your portfolio</small><strong>₹1,25,430.00</strong><em>PORTFOLIO OVERVIEW</em><span className="studio-phone-chart"/></span>
              <span className="studio-phone-tiles"><i/><i/><i/></span>
              <span className="studio-phone-bottom"><i/><i/><i/><i/></span>
            </span>
            <span className="studio-theme-details">
              <span className="studio-theme-title-row"><strong>{item.name}</strong><span className={'studio-access-badge ' + (isFree ? 'is-free' : 'is-paid')}>{isFree ? <><Icon name="check" size={12}/> Free activation</> : <>₹30 <i>each</i></>}</span></span>
              <small>{{
                emerald:'Deep emerald with luminous gold and refined contrast',
                obsidian:'Statement charcoal surfaces with rich gold',
                ivory:'Warm ivory, champagne accents and elegant spacing',
                sapphire:'Midnight navy with electric blue details',
                burgundy:'Burgundy and rose-gold with soft sophistication',
              }[item.id]}</small>
              <span className="studio-palette">{item.colors.map((color) => <i key={color} style={{ background: color }}/>)}</span>
              <span className="studio-theme-state">{item.id === activeTheme ? 'Live theme' : !isFree ? 'Developer activation required' : isSelected ? 'Selected to preview' : 'Preview this theme'}{isSelected && isFree && <Icon name="check" size={15}/>}</span>
            </span>
          </button>
          {!isFree && <a className="studio-contact-link" href={telegramUrl} target="_blank" rel="noreferrer"><span><strong>Contact developer</strong><small>@cleverengineers on Telegram</small></span><span aria-hidden="true">↗</span></a>}
        </div>
      })}
    </div>
    <div className="studio-publish-bar"><div><span className="eyebrow">READY TO PUBLISH</span><strong>{selected.name}</strong><small>{activeTheme === draftTheme ? 'This is currently live for all users.' : selectedIsFree ? 'This theme is free to activate. Publishing updates it for all users.' : 'This theme needs ₹30 developer activation. Contact @cleverengineers on Telegram.'}</small></div><button type="button" className="primary-button studio-publish-button" onClick={onPublish} disabled={busy || draftTheme === activeTheme || !selectedIsFree}><Icon name="check" size={17}/>{busy ? 'Publishing…' : draftTheme === activeTheme ? 'Already live' : selectedIsFree ? 'Publish live theme' : 'Activation required'}</button></div>
  </section>
}

function ProfilePage({ user, theme, onSave, onSendEmail, onSendMpinOtp, onSaveMpin, onSupport, onAdmin, onLogout, notify }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(user.name || '')
  const [email, setEmail] = useState(user.email || '')
  const [busy, setBusy] = useState(false)
  async function save(event) { event.preventDefault(); setBusy(true); try { await onSave({ name, email }); setEditing(false) } catch (error) { notify(error.message) } finally { setBusy(false) } }
  async function run(action) { setBusy(true); try { await action() } catch (error) { notify(error.message) } finally { setBusy(false) } }
  return <><PageHeading eyebrow="YOUR VOLTGROW ACCOUNT" title="Profile" subtitle="Manage your account details and withdrawal security."/><section className="profile-card" id="profile-details"><div className="profile-avatar">{initials(user.name)}</div><div className="profile-details"><span className="eyebrow">{user.role === 'admin' ? 'ADMINISTRATOR' : 'VOLTGROW MEMBER'}</span><h2>{user.name || 'VoltGrow member'}</h2><p>+91 {user.mobile} {user.email ? `· ${user.email}` : ''}</p></div><button className="outline-button profile-edit" onClick={() => setEditing(!editing)}>{editing ? 'Close' : 'Edit profile'}</button></section>{editing && <form className="profile-edit-form" onSubmit={save}><label>Name<input className="form-input" value={name} onChange={(e) => setName(e.target.value)} required minLength="2"/></label><label>Email<input className="form-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)}/></label><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></form>}<section className="verification-section"><div className="section-heading"><div><span className="eyebrow">ACCOUNT SECURITY</span><h2>Contact verification</h2></div></div><div className="verification-list"><div className="verification-row"><span className={`verification-icon ${user.emailVerified ? 'verified' : 'pending'}`}><Icon name={user.emailVerified ? 'check' : 'user'} size={18}/></span><div><strong>Email address</strong><span>{user.email || 'No email address added'}</span></div>{user.emailVerified ? <StatusPill status="verified"/> : <button className="inline-link" disabled={busy || !user.email} onClick={() => run(onSendEmail)}>Verify email <Icon name="chevron" size={14}/></button>}</div><div className="verification-row"><span className="verification-icon verified"><Icon name="check" size={18}/></span><div><strong>Mobile number</strong><span>+91 {user.mobile}</span></div><StatusPill status="verified"/></div></div></section><MpinManager user={user} onSendOtp={onSendMpinOtp} onSave={onSaveMpin} notify={notify}/><section className="profile-bottom-grid"><div className="preferences-card"><span className="eyebrow">PREFERENCES</span><h3>Your experience</h3><div className="preference-row"><span>Language</span><strong>English</strong></div><div className="preference-row"><span>Appearance</span><strong>{themes.find((item) => item.id === theme)?.name || 'Emerald Luxe'}</strong></div></div><div className="support-card"><span className="support-icon"><Icon name="help" size={19}/></span><div><span className="eyebrow">ACCOUNT SUPPORT</span><h3>Live chat</h3><p>Message the VoltGrow administrator from your account.</p><button className="inline-link" onClick={onSupport}>Open conversation <Icon name="chevron" size={14}/></button></div></div></section><div className="profile-actions">{user.role === 'admin' && <button className="outline-button" onClick={onAdmin}><Icon name="shield" size={16}/> Open admin panel</button>}<button className="text-button" onClick={onLogout}>Sign out</button></div></>
}

function MpinManager({ user, onSendOtp, onSave, notify }) {
  const [sent, setSent] = useState(false)
  const [otp, setOtp] = useState('')
  const [mpin, setMpin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [demoOtp, setDemoOtp] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function sendCode() {
    setBusy(true); setError('')
    try {
      const result = await onSendOtp()
      setSent(true); setOtp(''); setDemoOtp(result.demoOtp || '')
      notify(result.demoOtp ? 'Local preview OTP: ' + result.demoOtp : 'MPIN verification OTP sent')
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  async function saveMpin(event) {
    event.preventDefault()
    if (mpin !== confirm) return setError('The MPIN entries do not match.')
    setBusy(true); setError('')
    try {
      await onSave({ otp, mpin })
      setSent(false); setOtp(''); setMpin(''); setConfirm(''); setDemoOtp('')
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return <section className="mpin-card" id="withdrawal-mpin"><div className="mpin-card-heading"><div><span className="eyebrow">WITHDRAWAL SECURITY</span><h2>6-digit MPIN</h2><p>Use this PIN to confirm every withdrawal request.</p></div>{user.mpinSet && <StatusPill status="verified"/>}</div><div className="mpin-content"><div className="mpin-status-line"><span>{user.mpinSet ? 'A withdrawal MPIN is active for this account.' : 'Create an MPIN to protect withdrawal requests.'}</span>{!sent && <button className="outline-button compact-button" onClick={sendCode} disabled={busy}>{busy ? 'Sending…' : user.mpinSet ? 'Reset with OTP' : 'Create with OTP'}</button>}</div>{sent && <form className="mpin-form" onSubmit={saveMpin}><label>Verification code<input className="form-input" value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit OTP" inputMode="numeric" autoComplete="one-time-code" required/></label><label>New MPIN<input className="form-input" type="password" value={mpin} onChange={(event) => setMpin(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6 digits" inputMode="numeric" autoComplete="new-password" required/></label><label>Confirm MPIN<input className="form-input" type="password" value={confirm} onChange={(event) => setConfirm(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Repeat your MPIN" inputMode="numeric" autoComplete="new-password" required/></label><button className="primary-button" disabled={busy || otp.length < 4 || mpin.length !== 6 || confirm.length !== 6}>{busy ? 'Saving…' : user.mpinSet ? 'Reset MPIN' : 'Save MPIN'}</button><button type="button" className="text-button" onClick={() => { setSent(false); setError(''); setOtp('') }}>Cancel</button>{demoOtp && <p className="demo-otp-note">Local demo mode code: <strong>{demoOtp}</strong></p>}</form>}{error && <p className="form-error" role="alert">{error}</p>}</div></section>
}

function AuthPage({ mode = 'Login', onNavigate, onSignedIn, notify }) {
  const isRegister = mode === 'Register'
  const isReset = mode === 'PasswordReset'
  const [mobile, setMobile] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [referralCode, setReferralCode] = useState(new URLSearchParams(window.location.search).get('ref') || '')
  const [captcha, setCaptcha] = useState(null)
  const [captchaAnswer, setCaptchaAnswer] = useState('')
  const [otp, setOtp] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [demoOtp, setDemoOtp] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function refreshCaptcha() {
    setCaptchaAnswer('')
    try {
      const challenge = await api('/auth/captcha')
      setCaptcha(challenge)
    } catch (err) {
      setCaptcha(null)
      setError(err.message || 'Could not load the numeric CAPTCHA. Refresh and try again.')
    }
  }

  useEffect(() => { refreshCaptcha() }, [])

  async function submitAuth(event) {
    event.preventDefault()
    setError('')
    if (isRegister && password !== confirmPassword) {
      setError('Your passwords do not match.')
      return
    }
    if (!captcha?.challengeId) {
      setError('Refresh the numeric CAPTCHA before continuing.')
      return
    }
    setBusy(true)
    try {
      const result = await api(isRegister ? '/auth/register' : '/auth/login', {
        method: 'POST',
        body: {
          mobile,
          password,
          ...(isRegister ? { confirmPassword, referralCode } : {}),
          captchaChallengeId: captcha.challengeId,
          captchaAnswer,
        },
      })
      onSignedIn(result.user)
      notify(isRegister ? 'Your VoltGrow account is ready.' : 'Welcome back to VoltGrow.')
    } catch (err) {
      setError(err.message)
      await refreshCaptcha()
    } finally { setBusy(false) }
  }

  async function sendResetCode(event) {
    event.preventDefault()
    setError('')
    if (!captcha?.challengeId) {
      setError('Refresh the numeric CAPTCHA before continuing.')
      return
    }
    setBusy(true)
    try {
      const result = await api('/auth/password/reset/send', {
        method: 'POST',
        body: { mobile, captchaChallengeId: captcha.challengeId, captchaAnswer },
      })
      setOtpSent(true)
      setDemoOtp(result.demoOtp || '')
      notify(result.demoOtp ? 'Preview code: ' + result.demoOtp : 'If an account exists, a recovery code has been sent.')
      await refreshCaptcha()
    } catch (err) {
      setError(err.message)
      await refreshCaptcha()
    } finally { setBusy(false) }
  }

  async function resetPassword(event) {
    event.preventDefault()
    setError('')
    if (password !== confirmPassword) {
      setError('Your passwords do not match.')
      return
    }
    setBusy(true)
    try {
      const result = await api('/auth/password/reset', { method: 'POST', body: { mobile, otp, password } })
      onSignedIn(result.user)
      notify('Your password has been updated.')
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  const heading = isRegister ? 'Create your VoltGrow account' : isReset ? otpSent ? 'Choose a new password' : 'Recover your account' : 'Sign in to VoltGrow'
  const description = isRegister
    ? 'Set up your account with a password and a quick numeric verification.'
    : isReset
      ? otpSent ? 'Enter the SMS code and choose a new password.' : 'Verify your mobile number to set or reset your password.'
      : 'Use your mobile number and password to continue.'

  return <section className="auth-page" aria-labelledby="auth-title">
    <div className="auth-card">
      <div className="auth-card-brand"><img className="auth-brand-logo" src="/voltgrow-logo.svg" alt="VoltGrow"/></div>
      <span className="eyebrow">{isRegister ? 'WELCOME TO VOLTGROW' : isReset ? 'ACCOUNT RECOVERY' : 'WELCOME BACK'}</span>
      <h1 id="auth-title">{heading}</h1>
      <p className="auth-intro">{description}</p>

      {isReset ? !otpSent ? <form onSubmit={sendResetCode} className="auth-form">
        <label className="field-label" htmlFor="auth-phone">Mobile number</label>
        <div className="phone-field"><span>+91</span><input id="auth-phone" value={mobile} onChange={(event) => setMobile(event.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="98765 43210" inputMode="numeric" autoComplete="tel-national" required pattern="[0-9]{10}"/></div>
        <CaptchaField captcha={captcha} answer={captchaAnswer} onAnswer={setCaptchaAnswer} onRefresh={refreshCaptcha} disabled={busy}/>
        <button className="primary-button full-button" disabled={busy || mobile.length !== 10 || captchaAnswer.length !== 6}>{busy ? 'Sending code…' : 'Send recovery code'} <Icon name="chevron" size={17}/></button>
      </form> : <form onSubmit={resetPassword} className="auth-form">
        <div className="auth-mobile-note">Recovery code sent to <strong>+91 {mobile}</strong></div>
        <label className="field-label" htmlFor="auth-reset-otp">SMS verification code</label>
        <input className="form-input" id="auth-reset-otp" value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="Enter code" inputMode="numeric" autoComplete="one-time-code" required/>
        <label className="field-label" htmlFor="auth-password">New password</label>
        <input className="form-input" id="auth-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" autoComplete="new-password" minLength="8" maxLength="128" required/>
        <label className="field-label" htmlFor="auth-confirm-password">Confirm new password</label>
        <input className="form-input" id="auth-confirm-password" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter the password again" autoComplete="new-password" minLength="8" maxLength="128" required/>
        {demoOtp && <p className="demo-otp-note">Preview mode code: <strong>{demoOtp}</strong></p>}
        <button className="primary-button full-button" disabled={busy || otp.length < 4 || password.length < 8}>{busy ? 'Updating…' : 'Reset password and sign in'} <Icon name="chevron" size={17}/></button>
        <button className="text-button centered" type="button" onClick={() => { setOtpSent(false); setOtp(''); setDemoOtp(''); setError('') }}>Change mobile number</button>
      </form> : <form onSubmit={submitAuth} className="auth-form">
        <label className="field-label" htmlFor="auth-phone">Mobile number</label>
        <div className="phone-field"><span>+91</span><input id="auth-phone" value={mobile} onChange={(event) => setMobile(event.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="98765 43210" inputMode="numeric" autoComplete="tel-national" required pattern="[0-9]{10}"/></div>
        <label className="field-label" htmlFor="auth-password">Password</label>
        <input className="form-input" id="auth-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={isRegister ? 'Create a password' : 'Your password'} autoComplete={isRegister ? 'new-password' : 'current-password'} minLength={isRegister ? 8 : 1} maxLength="128" required/>
        {isRegister && <>
          <label className="field-label" htmlFor="auth-confirm-password">Confirm password</label>
          <input className="form-input" id="auth-confirm-password" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter your password again" autoComplete="new-password" minLength="8" maxLength="128" required/>
          <label className="field-label" htmlFor="auth-referral">Referral code <span className="optional-label">Optional</span></label>
          <input className="form-input" id="auth-referral" value={referralCode} onChange={(event) => setReferralCode(event.target.value.toUpperCase())} placeholder="Enter referral code" autoCapitalize="characters"/>
        </>}
        <CaptchaField captcha={captcha} answer={captchaAnswer} onAnswer={setCaptchaAnswer} onRefresh={refreshCaptcha} disabled={busy}/>
        <button className="primary-button full-button" disabled={busy || mobile.length !== 10 || password.length < (isRegister ? 8 : 1) || (isRegister && confirmPassword.length < 8) || captchaAnswer.length !== 6}>{busy ? isRegister ? 'Creating account…' : 'Signing in…' : isRegister ? 'Create account' : 'Sign in'} <Icon name="chevron" size={17}/></button>
      </form>}

      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="auth-mode-switch">
        {isReset ? <>Remembered your password? <button type="button" onClick={() => onNavigate('Login')}>Sign in</button></> :
          isRegister ? <>Already have an account? <button type="button" onClick={() => onNavigate('Login')}>Sign in</button></> :
            <>New to VoltGrow? <button type="button" onClick={() => onNavigate('Register')}>Create an account</button></>}
      </div>
      {!isReset && !isRegister && <button className="text-button centered auth-forgot-link" type="button" onClick={() => onNavigate('PasswordReset')}>Forgot or set password</button>}
      <div className="auth-security"><Icon name="lock" size={14}/> Your account details are protected.</div>
    </div>
  </section>
}

function CaptchaField({ captcha, answer, onAnswer, onRefresh, disabled }) {
  return <div className="captcha-field">
    <span className="field-label">Numeric CAPTCHA</span>
    <div className="captcha-image-row">
      {captcha?.image ? <img src={captcha.image} alt="Six digit numeric CAPTCHA"/> : <div className="captcha-placeholder">Loading verification…</div>}
      <button className="captcha-refresh" type="button" onClick={onRefresh} disabled={disabled} aria-label="Refresh numeric CAPTCHA">↻ <span>Refresh</span></button>
    </div>
    <label className="field-label" htmlFor="auth-captcha-answer">Enter the 6 digits shown</label>
    <input className="form-input captcha-answer" id="auth-captcha-answer" value={answer} onChange={(event) => onAnswer(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Six-digit code" inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" required/>
  </div>
}

function WalletActionModal({ type, user, methods, gateway, onClose, onSubmit, notify }) {
  const [amount, setAmount] = useState('')
  const [requestKey, setRequestKey] = useState(newRequestKey)
  const [methodKey, setMethodKey] = useState(methods[0]?.key || '')
  const [paymentReference, setPaymentReference] = useState('')
  const [bankAccountNumber, setBankAccountNumber] = useState('')
  const [ifsc, setIfsc] = useState('')
  const [customerName, setCustomerName] = useState(user?.name || '')
  const [customerEmail, setCustomerEmail] = useState(user?.email || '')
  const [payoutState, setPayoutState] = useState(null)
  const [recipientMobile, setRecipientMobile] = useState('')
  const [note, setNote] = useState('')
  const [mpin, setMpin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Public settings can be stale while a GoGoPay route is suspended by the
  // backend. A live authenticated check is required before advertising
  // "Available", and again immediately before initiating a real checkout.
  const [activeGateway, setActiveGateway] = useState(null)
  const [gatewayChecking, setGatewayChecking] = useState(type === 'deposit')
  const gatewayCheckBusy = useRef(false)
  useEffect(() => {
    if (type !== 'deposit') return undefined
    let mounted = true
    const refresh = async () => {
      if (gatewayCheckBusy.current) return
      gatewayCheckBusy.current = true
      if (mounted) setGatewayChecking(true)
      try {
        const result = await api('/payment-gateways/gogopay')
        if (mounted) setActiveGateway(result.gateway)
      } catch {
        // Failed availability checks must never reuse "Available" from a
        // previous settings response.
        if (mounted) setActiveGateway({
          enabled: false,
          reason: 'Could not verify GoGoPay availability. Please try again.',
        })
      } finally {
        gatewayCheckBusy.current = false
        if (mounted) setGatewayChecking(false)
      }
    }
    void refresh()
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, 20_000)
    const onFocus = () => { void refresh() }
    window.addEventListener('focus', onFocus)
    return () => {
      mounted = false
      window.clearInterval(id)
      window.removeEventListener('focus', onFocus)
    }
  }, [type])
  const depositReady = !gatewayChecking && activeGateway?.enabled === true
  useEffect(() => {
    if (type !== 'withdrawal') return undefined
    let live = true
    api('/payment-gateways/gogopay/payout').then(data => {
      if (live) setPayoutState(data.payout)
    }).catch(() => {
      if (live) setPayoutState({ enabled:false, message:'Unable to verify IMPS payouts. Try again later.' })
    })
    return () => { live = false }
  }, [type])
  const automaticWithdrawalReady = payoutState?.enabled === true

  if (type === 'deposit') {
    return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="action-modal gogopay-deposit-modal">
        <button className="modal-close" type="button" onClick={onClose} aria-label="Close"><Icon name="close"/></button>
        <span className="eyebrow">EXCLUSIVE PAYMENT GATEWAY</span>
        <h2>Deposit with GoGoPay</h2>
        <p>GoGoPay is the only deposit option available in VoltGrow. Manual UPI and payment reference deposits have been removed.</p>
        <div className="gogopay-single-method"><span className="gogopay-single-icon"><Icon name="wallet" size={21}/></span><div><strong>GoGoPay online payment</strong><small>{gatewayChecking ? 'Checking live provider availability…' : depositReady ? 'Secure hosted checkout' : activeGateway?.status === 'provider_route_unavailable' ? 'Provider collection route unavailable' : 'Deposits temporarily unavailable'}</small></div><span className={'gogopay-status-pill ' + (depositReady ? 'is-live' : '')}>{gatewayChecking ? 'Checking' : depositReady ? 'Available' : 'Unavailable'}</span></div>
        <label className="field-label" htmlFor="gogopay-deposit-amount">Deposit amount (INR)</label>
        <input className="form-input" id="gogopay-deposit-amount" type="number" min="1" step="0.01" placeholder="Enter deposit amount" value={amount} onChange={event => setAmount(event.target.value)} disabled={!depositReady}/>
        <button className="primary-button full-button" type="button" disabled={!depositReady || busy || !Number(amount) || Number(amount) <= 0} onClick={async () => {
          setBusy(true); setError('')
          try {
            // Verify the current provider state, not the initial screen
            // snapshot: the server might have paused deposits just now.
            const live = await api('/payment-gateways/gogopay')
            setActiveGateway(live.gateway)
            if (!live.gateway?.enabled) {
              throw new Error(live.gateway?.reason || 'GoGoPay deposits are currently unavailable.')
            }
            const response = await api('/payment-gateways/gogopay/checkout', {
              method: 'POST',
              body: { amount },
              headers: { 'Idempotency-Key': requestKey },
            })
            // Match the merchant-provided PHP get_form_post(): submit the
            // signed fields directly to the fixed GoGoPay API via a native
            // browser HTML form. Never accept an arbitrary redirect URL.
            if (response?.actionUrl !== 'https://v202509.gogopay.live/payin/unifiedorder' ||
                !response?.fields || typeof response.fields !== 'object' ||
                Array.isArray(response.fields)) {
              throw new Error('GoGoPay did not return the expected signed payment form.')
            }
            const required = ['merchantid','out_trade_no','total_fee','notify_url',
              'timestamp','customer_name','customer_mobile','customer_email','sign']
            const fields = response.fields
            const keys = Object.keys(fields)
            if (required.some(key => !keys.includes(key) || typeof fields[key] !== 'string') ||
                keys.some(key => !required.includes(key)) ||
                !/^[a-f0-9]{32}$/i.test(fields.sign) ||
                fields.notify_url !== 'https://www.voltgrow.pro/api/payment-gateways/gogopay/webhook' ||
                fields.out_trade_no !== response.merchantOrderNumber ||
                fields.total_fee !== Number(amount).toFixed(2)) {
              throw new Error('GoGoPay payment form validation failed. No payment was started.')
            }
            const form = document.createElement('form')
            form.method = 'POST'
            form.action = response.actionUrl
            form.acceptCharset = 'UTF-8'
            form.style.display = 'none'
            for (const [key, value] of Object.entries(fields)) {
              const input = document.createElement('input')
              input.type = 'hidden'
              input.name = key
              input.value = value
              form.appendChild(input)
            }
            document.body.appendChild(form)
            form.submit()
          } catch (err) {
            setError(err.message || 'Payment could not be started. No payment has been confirmed.')
            // Read the updated state after a provider checkout error, so the
            // widget never continues to advertise a blocked payment route.
            try {
              const updated = await api('/payment-gateways/gogopay')
              setActiveGateway(updated.gateway)
            } catch {
              setActiveGateway({
                enabled: false,
                reason: 'GoGoPay availability could not be verified. Contact support.',
              })
            }
          } finally { setBusy(false) }
        }}>{busy ? 'Connecting…' : gatewayChecking ? 'Checking GoGoPay…' : depositReady ? 'Continue to GoGoPay' : 'GoGoPay unavailable'}</button>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!depositReady && !gatewayChecking && <p className="gogopay-activation-warning" role="status">{activeGateway?.reason || 'GoGoPay deposits are temporarily unavailable. Existing payment requests will still be checked.'}</p>}
      </div>
    </div>
  }
  const method = methods.find((item) => item.key === methodKey)
  const title = type === 'deposit' ? 'Request a deposit' : type === 'withdrawal' ? 'Request a withdrawal' : 'Transfer to an VoltGrow member'
  const update = (setter, value) => { setter(value); setRequestKey(newRequestKey()) }
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('')
    const payload = type === 'deposit' ? { amount, methodKey, paymentReference } : type === 'withdrawal' ? { amount, payoutMethod:'Bank transfer', bankAccountNumber, ifsc, customerName, customerEmail, mpin } : { amount, recipientMobile, note }
    try { await onSubmit(type, payload, requestKey); setRequestKey(newRequestKey()) } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><div className="action-modal"><button className="modal-close" onClick={onClose}><Icon name="close"/></button><span className="eyebrow">WALLET</span><h2>{title}</h2><p>{type === 'deposit' ? 'Submit a payment reference after paying through one of the enabled methods.' : type === 'withdrawal' ? 'GoGoPay sends eligible INR withdrawals automatically by IMPS after MPIN verification. Funds stay reserved until a signed provider inquiry confirms the bank transfer.' : 'Transfers move funds immediately between active VoltGrow wallets.'}</p><form className="action-form" onSubmit={submit}><label className="field-label" htmlFor="wallet-amount">Amount (INR)</label><input className="form-input" id="wallet-amount" value={amount} onChange={(e) => update(setAmount, e.target.value)} inputMode="decimal" placeholder="0.00" required/>{type === 'deposit' && <><label className="field-label" htmlFor="deposit-method">Payment method</label><select className="form-input" id="deposit-method" value={methodKey} onChange={(e) => update(setMethodKey, e.target.value)} required><option value="">Choose a method</option>{methods.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select>{method && <div className="payment-instructions"><strong>{method.label}</strong><p>{method.instructions}</p></div>}<div className="gateway-availability" role="status"><div className="gateway-availability-title"><strong>GoGoPay · Online payment gateway</strong><span>Setup pending</span></div><p>{gateway?.reason || 'GoGoPay is being configured. No online payment is available yet.'}</p></div><label className="field-label" htmlFor="payment-reference">Payment reference / UTR</label><input className="form-input" id="payment-reference" value={paymentReference} onChange={(e) => update(setPaymentReference, e.target.value)} placeholder="Reference from your payment" required minLength="6"/></>}{type === 'transfer' && <><label className="field-label" htmlFor="recipient-mobile">Recipient mobile</label><div className="phone-field"><span>+91</span><input id="recipient-mobile" value={recipientMobile} onChange={(e) => update(setRecipientMobile, e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="98765 43210" inputMode="numeric" required/></div><label className="field-label" htmlFor="transfer-note">Note <span className="optional-label">Optional</span></label><input className="form-input" id="transfer-note" value={note} onChange={(e) => update(setNote, e.target.value)} maxLength="160" placeholder="Add a note"/></>}{type === 'withdrawal' && <>
  <div className="payment-instructions withdrawal-instructions" role="status">
    <strong>GoGoPay automatic bank transfer (IMPS)</strong>
    <p>{payoutState ? payoutState.message : 'Checking automatic withdrawal availability…'}</p>
    {payoutState?.enabled && <small>Allowed amount: ₹{payoutState.minAmount}–₹{payoutState.maxAmount} per withdrawal.</small>}
    <small>UPI payouts are not supported by the supplied GoGoPay IMPS API. Do not send funds to an unverified bank account.</small>
  </div>
  <label className="field-label" htmlFor="withdrawal-account">Bank account number</label>
  <input className="form-input" id="withdrawal-account" value={bankAccountNumber}
    onChange={event=>update(setBankAccountNumber,event.target.value.replace(/\D/g,'').slice(0,18))}
    inputMode="numeric" autoComplete="off" placeholder="9–18 digit account number" required minLength={9} maxLength={18}/>
  <label className="field-label" htmlFor="withdrawal-ifsc">Bank IFSC</label>
  <input className="form-input" id="withdrawal-ifsc" value={ifsc}
    onChange={event=>update(setIfsc,event.target.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,11))}
    maxLength={11} required placeholder="ABCD0123456" autoComplete="off"/>
  <label className="field-label" htmlFor="withdrawal-holder">Bank account holder (English)</label>
  <input className="form-input" id="withdrawal-holder" value={customerName}
    onChange={event=>update(setCustomerName,event.target.value)} required maxLength={80}
    placeholder="Full bank account holder name"/>
  <label className="field-label" htmlFor="withdrawal-email">Beneficiary email</label>
  <input className="form-input" id="withdrawal-email" type="email" value={customerEmail}
    onChange={event=>update(setCustomerEmail,event.target.value)} required maxLength={254}
    placeholder="name@example.com"/>
  <label className="field-label" htmlFor="withdrawal-mpin">6-digit withdrawal MPIN</label>
  <input className="form-input otp-entry" id="withdrawal-mpin" type="password" value={mpin}
    onChange={event=>update(setMpin,event.target.value.replace(/\D/g,'').slice(0,6))}
    placeholder="Enter your MPIN" inputMode="numeric" autoComplete="current-password" required/>
  <div className="payment-instructions">
    <strong>Before confirming</strong>
    <p>The IMPS bank details cannot be changed after submission. Unknown provider results remain reserved for signed verification; unsuccessful payouts are refunded only after signed confirmation.</p>
  </div>
  {!user?.mpinSet ? <p className="form-error">Create your MPIN from Profile before requesting a withdrawal.</p> : null}</>}<button className="primary-button full-button" disabled={busy || (type === 'deposit' && methods.length === 0) || (type === 'withdrawal' && (!automaticWithdrawalReady || mpin.length !== 6 || !/^\d{9,18}$/.test(bankAccountNumber) || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc) || !customerName.trim() || !customerEmail.trim() || !user?.mpinSet))}>{busy ? 'Submitting…' : type === 'transfer' ? 'Transfer funds' : 'Submit request'} <Icon name="chevron" size={16}/></button></form>{error && <p className="form-error">{error}</p>}{type === 'deposit' && !methods.length && <p className="form-error">No deposit methods are enabled. Contact the administrator.</p>}</div></div>
}

function SupportChat({ notify, adminMode = false, userId }) {
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const bottomRef = useRef(null)
  const base = adminMode ? `/admin/support/${userId}/messages` : '/support/messages'
  async function refresh() {
    if (adminMode && !userId) return
    try {
      const result = await api(base)
      setMessages(result.messages || [])
      setError('')
    } catch (err) { setError(err.message) }
  }
  useEffect(() => {
    refresh()
    const timer = window.setInterval(refresh, 8000)
    return () => window.clearInterval(timer)
  }, [base])
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages.length])
  async function send(event) {
    event.preventDefault()
    if (!draft.trim() || busy) return
    setBusy(true); setError('')
    try {
      await api(base, { method: 'POST', body: { body: draft } })
      setDraft('')
      await refresh()
      if (!adminMode) notify('Message sent to VoltGrow support')
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  if (adminMode && !userId) return <EmptyState title="Choose a conversation" description="Select a member to view and reply to their support messages."/>
  return <>{!adminMode && <PageHeading eyebrow="VOLTGROW SUPPORT" title="Live chat" subtitle="Send a message to the VoltGrow team and follow the conversation here."/>}<section className="chat-card"><div className="chat-header"><span className="support-icon"><Icon name="help" size={19}/></span><div><strong>{adminMode ? 'Member conversation' : 'VoltGrow live chat'}</strong><span>{adminMode ? 'Reply as administrator' : 'Messages refresh automatically while this screen is open.'}</span></div><span className="chat-live"><i/> Live</span></div><div className="chat-messages">{messages.length ? messages.map((message) => <div className={`chat-message ${message.senderRole === (adminMode ? 'admin' : 'user') ? 'message-self' : ''}`} key={message._id}><p>{message.body}</p><time>{new Date(message.createdAt).toLocaleString()}</time></div>) : <div className="chat-empty"><Icon name="help" size={22}/><strong>Start a conversation</strong><span>Send a message and an VoltGrow administrator will reply here.</span></div>}<div ref={bottomRef}/></div><form className="chat-compose" onSubmit={send}><textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength="2000" placeholder="Write a message…" required/><button className="primary-button" disabled={busy || !draft.trim()}>{busy ? 'Sending…' : 'Send'}</button></form>{error && <p className="form-error">{error}</p>}</section></>
}

function AdminSupportPanel() {
  const [conversations, setConversations] = useState([])
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  async function refresh() {
    try {
      const result = await api('/admin/support/conversations')
      setConversations(result.conversations || [])
      setSelected((current) => current || result.conversations?.[0]?.userId || '')
      setError('')
    } catch (err) { setError(err.message) }
  }
  useEffect(() => { refresh(); const timer = window.setInterval(refresh, 12000); return () => window.clearInterval(timer) }, [])
  return <div className="admin-chat-layout"><aside className="conversation-list"><span className="eyebrow">MEMBER MESSAGES</span>{conversations.length ? conversations.map((item) => <button key={item.userId} className={`conversation-item ${selected === item.userId ? 'selected' : ''}`} onClick={() => setSelected(item.userId)}><strong>{item.user?.name || 'VoltGrow member'}</strong><span>+91 {item.user?.mobile || '—'}</span><small>{item.latest?.body}</small>{item.unread > 0 && <i>{item.unread}</i>}</button>) : <p className="muted-line">No support messages yet.</p>}{error && <p className="form-error">{error}</p>}</aside><SupportChat key={selected || 'empty'} adminMode userId={selected}/></div>
}

const contentKinds = [
  ['news', 'News'], ['announcement_popup', 'Home popup'], ['banner', 'Jewellery carousel'], ['work_area', 'Work area'], ['about', 'About'], ['service', 'Services'], ['investor', 'Investors'], ['partner', 'Partners'], ['social', 'Socials'], ['menu', 'Menu'], ['logo', 'Logo'], ['icon', 'Icon'],
]

function ContentManager({ onChanged }) {
  const [type, setType] = useState('news')
  const [items, setItems] = useState([])
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const bannerImageCount = items.length
  const otherBannerImageCount = items.filter((item) => item._id !== form?._id).length
  const bannerLimitReached = type === 'banner' && otherBannerImageCount >= 10
  async function load() {
    try { const result = await api(`/admin/content?type=${type}`); setItems(result.items || []); setError('') } catch (err) { setError(err.message) }
  }
  useEffect(() => { load(); setForm(null) }, [type])
  function blank() { return { type, title: '', slug: '', body: '', imageUrl: '', language: 'en', sortOrder: 0, isPublished: false, metadata: { url: '', eyebrow: type === 'announcement_popup' ? 'Latest news' : '', buttonLabel: type === 'announcement_popup' ? 'Join Telegram Channel' : '' } } }
  async function save(event) {
    event.preventDefault(); setBusy(true); setError('')
    const payload = { ...form, type, slug: form.slug || form.title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') }
    try {
      await api(form._id ? `/admin/content/${form._id}` : '/admin/content', { method: form._id ? 'PATCH' : 'POST', body: payload })
      setForm(null); await load(); await onChanged()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  async function remove(item) {
    setBusy(true); setError('')
    try { await api(`/admin/content/${item._id}`, { method: 'DELETE' }); await load(); await onChanged() } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return <div className="content-manager"><div className="content-manager-head"><div><span className="eyebrow">WEBSITE & NEWS CONTENT</span><h2>Content management</h2><p>{type === 'banner' ? 'Add up to 10 jewelry images to the Home screen carousel. Set display order to choose the slide sequence.' : type === 'announcement_popup' ? 'Manage the premium Home announcement. Only one popup can be published per language.' : 'Manage announcements, website sections, social links, navigation, logo and icon records.'}</p></div><button className="primary-button" disabled={type === 'banner' && bannerImageCount >= 10} onClick={() => setForm(blank())}><Icon name="plus" size={16}/>{type === 'banner' ? bannerImageCount >= 10 ? '10 images reached' : 'Add slide' : type === 'announcement_popup' ? 'Add popup' : 'Add content'}</button></div><div className="content-type-tabs">{contentKinds.map(([key, label]) => <button key={key} className={type === key ? 'selected' : ''} onClick={() => setType(key)}>{label}</button>)}</div>{type === 'banner' && <p className="carousel-limit-note">{Math.min(bannerImageCount, 10)} of 10 carousel images</p>}{error && <p className="form-error admin-error">{error}</p>}{form && <form className="admin-form-card content-edit-form" onSubmit={save}><div className="content-form-heading"><div><span className="eyebrow">{form._id ? 'EDIT ITEM' : 'NEW ITEM'}</span><h3>{contentKinds.find(([key]) => key === type)?.[1]}</h3></div><button type="button" className="text-button" onClick={() => setForm(null)}>Cancel</button></div><label>Title<input className="form-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required maxLength="160"/></label><label>Slug<input className="form-input" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} placeholder="Auto-generated from title"/></label><label>Text / details<textarea className="form-input" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} maxLength="12000" rows="5"/></label>{type === 'announcement_popup' && <div className="popup-content-fields"><label>Eyebrow<input className="form-input" value={form.metadata?.eyebrow || ''} onChange={(e) => setForm({ ...form, metadata: { ...(form.metadata || {}), eyebrow: e.target.value } })} placeholder="Latest news" maxLength="48"/></label><label>Button label<input className="form-input" value={form.metadata?.buttonLabel || ''} onChange={(e) => setForm({ ...form, metadata: { ...(form.metadata || {}), buttonLabel: e.target.value } })} placeholder="Continue" maxLength="48"/></label></div>}<label>Image URL<input className="form-input" type="url" value={form.imageUrl.startsWith('data:') ? '' : form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} placeholder={type === 'banner' ? 'https://.../jewellery-image.jpg' : 'https://'} required={type === 'banner' && form.isPublished && !form.imageUrl}/></label>{(type === 'banner' || type === 'announcement_popup') && <label>Or upload an image<input className="form-input" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={async (event) => { const file = event.target.files?.[0]; if (!file) return; setBusy(true); setError(''); try { const imageUrl = await compressPlanImage(file, 230000); setForm((current) => current ? { ...current, imageUrl } : current) } catch (uploadError) { setError(uploadError.message) } finally { setBusy(false); event.target.value = '' } }}/><small>{type === 'announcement_popup' ? 'Optional image shown above the announcement.' : 'JPEG, PNG or WebP · compressed for mobile · up to 10 slides'}</small></label>}{(type === 'banner' || type === 'announcement_popup') && form.imageUrl && <img className="carousel-image-preview" src={form.imageUrl} alt="Carousel preview"/>}<label>{type === 'announcement_popup' ? 'Telegram channel URL' : 'Link URL'}<input className="form-input" type="url" value={form.metadata?.url || ''} onChange={(e) => setForm({ ...form, metadata: { ...(form.metadata || {}), url: e.target.value } })} placeholder={type === 'announcement_popup' ? 'https://t.me/yourchannel' : 'https://'}/></label><div className="form-pair"><label>Language code<input className="form-input" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value.toLowerCase() })} maxLength="12"/></label><label>Display order<input className="form-input" type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}/></label></div><label className="checkbox-row"><input type="checkbox" checked={form.isPublished} disabled={!form.isPublished && bannerLimitReached} onChange={(e) => setForm({ ...form, isPublished: e.target.checked })}/> Published {type === 'banner' && bannerLimitReached && !form.isPublished && <span className="optional-label">10-slide limit reached</span>}</label><button className="primary-button" disabled={busy || (type === 'banner' && bannerLimitReached)}>{busy ? 'Saving…' : 'Save content'}</button></form>}{type === 'banner' && bannerLimitReached && !form?._id && <p className="form-error">Delete an image before adding another.</p>}<div className="admin-table-card content-list">{items.length ? items.map((item) => <div className="admin-list-row" key={item._id}><div><strong>{item.title}</strong><span>{item.language} · /{item.slug} · {item.isPublished ? 'Published' : 'Draft'}</span></div><button className="outline-button compact-button" onClick={() => setForm({ ...item, metadata: item.metadata || { url: '' } })}>Edit</button><button className="text-button" disabled={busy} onClick={() => remove(item)}>Delete</button></div>) : <EmptyState title={`No ${contentKinds.find(([key]) => key === type)?.[1].toLowerCase()} items`} description="Add a content item to publish it here."/>}</div></div>
}

function AdminPlanTerms({ plan, busy, onSave }) {
  const [cycle, setCycle] = useState(plan.cycle || 'daily')
  const [durationDays, setDurationDays] = useState(String(plan.durationDays || 30))
  const [investmentRoiPct, setInvestmentRoiPct] = useState(String(plan.investmentRoiPct ?? 0))
  const [dailyProfit, setDailyProfit] = useState(String(plan.dailyProfit ?? 0))
  const [purchaseLimit, setPurchaseLimit] = useState(String(plan.purchaseLimit || 2))
  const totalProfit = (Number(dailyProfit) || 0) * (Number(durationDays) || 0)
  const totalProfitLabel = formatINR(totalProfit * 100, true)
  return <div className="admin-plan-terms">
    <label>Cycle<select className="form-input" value={cycle} onChange={(event) => setCycle(event.target.value)}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option><option value="one_time">One time</option></select></label>
    <label>Duration (days)<input className="form-input" type="number" min="1" max="36500" step="1" value={durationDays} onChange={(event) => setDurationDays(event.target.value)}/></label>
    <label>ROI (%)<input className="form-input" type="number" min="0" max="10000" step="0.01" value={investmentRoiPct} onChange={(event) => setInvestmentRoiPct(event.target.value)}/></label>
    <label>Daily profit (INR)<input className="form-input" type="number" min="0" step="0.01" value={dailyProfit} onChange={(event) => setDailyProfit(event.target.value)}/></label>
    <label>Purchase limit / user<input className="form-input" type="number" min="1" max="1000" step="1" value={purchaseLimit} onChange={(event) => setPurchaseLimit(event.target.value)}/></label>
    <div className="admin-plan-profit-preview"><span>Total profit · daily profit × days</span><strong>{totalProfitLabel}</strong></div>
    <button className="outline-button compact-button" disabled={busy || !durationDays || !investmentRoiPct || !purchaseLimit} onClick={() => onSave(plan, { cycle, durationDays, investmentRoiPct, dailyProfit, purchaseLimit })}>Save terms</button>
  </div>
}

function GoGoPayAdminPanel({ initial, notify }) {
  const [gateway, setGateway] = useState(initial || null)
  const [form, setForm] = useState({
    merchantId: initial?.merchantId || 'T814321724353187',
    apiBase: initial?.apiBase || 'https://v202509.gogopay.live',
    channel: initial?.channel || '',
    minAmount: String(initial?.minAmount ?? 100),
    maxAmount: String(initial?.maxAmount ?? 100000),
  })
  const [signingSecret, setSigningSecret] = useState('')
  const [queryOrderNumber, setQueryOrderNumber] = useState('')
  const [queryExpectedAmount, setQueryExpectedAmount] = useState('')
  const [queryResult, setQueryResult] = useState(null)
  const [queryBusy, setQueryBusy] = useState(false)
  const [queryError, setQueryError] = useState('')
  const [recentOrders, setRecentOrders] = useState([])
  const [payoutOrders, setPayoutOrders] = useState([])
  const [payoutLimits, setPayoutLimits] = useState({
    minAmount:String(initial?.payoutMinAmount ?? 100),
    maxAmount:String(initial?.payoutMaxAmount ?? 10000),
  })
  const [busy, setBusy] = useState(false)
  const [resultMessage, setResultMessage] = useState('')
  const [resultError, setResultError] = useState('')

  useEffect(() => {
    if (!initial) return
    setGateway(initial)
    setForm({
      merchantId: initial.merchantId || 'T814321724353187',
      apiBase: initial.apiBase || 'https://v202509.gogopay.live',
      channel: initial.channel || '',
      minAmount: String(initial.minAmount ?? 100),
      maxAmount: String(initial.maxAmount ?? 100000),
    })
    setPayoutLimits({
      minAmount:String(initial.payoutMinAmount ?? 100),
      maxAmount:String(initial.payoutMaxAmount ?? 10000),
    })
  }, [initial])

  async function loadRealOrders() {
    try {
      const response = await api('/admin/gogopay/recent-orders')
      setRecentOrders(response.orders || [])
    } catch { /* Read-only diagnostics may be temporarily unavailable. */ }
  }
  async function refreshPayoutOrders() {
    try {
      const response = await api('/admin/gogopay/payout-orders')
      setPayoutOrders(response.orders || [])
    } catch { /* Administrative report may be unavailable temporarily. */ }
  }
  useEffect(() => { void loadRealOrders(); void refreshPayoutOrders() }, [])

  async function send(path, method, body, successMessage) {
    setBusy(true); setResultError(''); setResultMessage('')
    try {
      const response = await api(path, { method, ...(body ? { body } : {}) })
      if (response.gateway) setGateway(response.gateway)
      const message = response.message || successMessage
      if (message) { setResultMessage(message); notify(message) }
      return response
    } catch (error) { setResultError(error.message); return null }
    finally { setBusy(false) }
  }

  async function save(event) {
    event.preventDefault()
    const saved = await send('/admin/gogopay/config', 'PUT', {
      ...form, minAmount: Number(form.minAmount), maxAmount: Number(form.maxAmount),
      ...(signingSecret ? { signingSecret } : {}),
    }, 'GoGoPay configuration saved.')
    if (saved) setSigningSecret('')
  }

  async function updatePayoutActivation(enabled) {
    if (enabled && !window.confirm('Enable REAL automatic IMPS bank transfers for customers? Each request can send merchant funds.')) return
    const result=await send('/admin/gogopay/payout-activation','PATCH',{
      enabled,minAmount:Number(payoutLimits.minAmount),maxAmount:Number(payoutLimits.maxAmount),
    },enabled?'Automatic IMPS payouts enabled':'Automatic IMPS payouts disabled')
    if(result) await refreshPayoutOrders()
  }
  async function refreshOnePayout(id) {
    const result=await send('/admin/gogopay/payout-orders/'+id+'/reconcile','POST',{},
      'Signed IMPS payout status rechecked')
    if(result)await refreshPayoutOrders()
  }

  async function reconcileRealOrder(merchantOrderNumber) {
    const result = await send('/admin/gogopay/reconcile-order', 'POST', {
      merchantOrderNumber,
    }, 'Provider signed status reconciled.')
    if (result) await loadRealOrders()
  }

  async function verifyExistingOrder(event) {
    event.preventDefault()
    setQueryBusy(true); setQueryResult(null); setQueryError('')
    try {
      const response = await api('/admin/gogopay/query', {
        method: 'POST',
        body: { merchantOrderNumber: queryOrderNumber.trim(), expectedAmount: queryExpectedAmount.trim() },
      })
      setQueryResult(response.result)
      notify('GoGoPay returned a verified order status; no wallet credit was made.')
    } catch (error) { setQueryError(error.message) }
    finally { setQueryBusy(false) }
  }

  const checks = [
    ['Merchant ID', gateway?.prerequisites?.merchantConfigured],
    ['Provider API URL', gateway?.prerequisites?.apiConfigured],
    ['Encrypted secret storage', gateway?.prerequisites?.encryptionReady],
    ['Merchant signing secret', gateway?.prerequisites?.signingKeyConfigured],
    ['Local MD5 signing test', gateway?.prerequisites?.localSignatureTestPassed],
    ['Provider connection', gateway?.prerequisites?.connectionTestPassed],
    ['Signed pay-in integration', gateway?.prerequisites?.protocolVerified],
  ]
  const readyToActivate = checks.every(([, ok]) => ok)
  return <div className="gogopay-console">
    <div className="gogopay-console-heading">
      <div><span className="eyebrow">EXCLUSIVE DEPOSIT PROVIDER</span><h2>GoGoPay Gateway</h2><p>Configure the merchant, securely store credentials and test connectivity. GoGoPay is the only deposit method shown to members.</p></div>
      <span className={'gogopay-status-pill ' + (gateway?.enabled ? 'is-live' : '')}>{gateway?.enabled ? 'Active' : 'Not active'}</span>
    </div>
    {resultError && <p className="form-error" role="alert">{resultError}</p>}
    {resultMessage && <p className="gogopay-result" role="status">{resultMessage}</p>}
    <div className="gogopay-console-columns">
      <section className="admin-form-card">
        <span className="eyebrow">MERCHANT INTEGRATION</span><h3>Account & API configuration</h3>
        <p>Changes are available only to administrators. The signing secret is encrypted on the server, and its saved value is never displayed.</p>
        <form className="gogopay-config-form" onSubmit={save} autoComplete="off">
          <label>Merchant ID<input className="form-input" value={form.merchantId} onChange={e => setForm({ ...form, merchantId: e.target.value })} required placeholder="T814321724353187"/></label>
          <label>API base URL<input className="form-input" type="url" value={form.apiBase} onChange={e => setForm({ ...form, apiBase: e.target.value })} required/></label>
          <label>Payment channel (provider-issued)<input className="form-input" value={form.channel} onChange={e => setForm({ ...form, channel: e.target.value })} maxLength={80} placeholder="Enter channel from GoGoPay documentation"/></label>
          <div className="gogopay-amounts">
            <label>Minimum deposit (INR)<input className="form-input" type="number" min="1" step="1" value={form.minAmount} onChange={e => setForm({ ...form, minAmount: e.target.value })} required/></label>
            <label>Maximum deposit (INR)<input className="form-input" type="number" min="1" step="1" value={form.maxAmount} onChange={e => setForm({ ...form, maxAmount: e.target.value })} required/></label>
          </div>
          <label>Merchant API signing secret<input className="form-input" type="password" value={signingSecret} onChange={e => setSigningSecret(e.target.value)} autoComplete="new-password" placeholder={gateway?.prerequisites?.signingKeyConfigured ? 'Saved — enter only to replace' : 'Enter the signing key from GoGoPay'} maxLength={2048}/><small>Leave empty to retain your existing secret. Never add your secret to frontend code.</small></label>
          <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save GoGoPay configuration'}</button>
        </form>
        <div className="gogopay-provider-links">
          <span>Callback / notify URL <button type="button" className="text-button" onClick={() => { navigator.clipboard?.writeText(gateway?.callbackUrl || 'https://www.voltgrow.pro/api/payment-gateways/gogopay/webhook'); notify('Callback URL copied') }}>Copy</button></span>
          <code>{gateway?.callbackUrl || 'https://www.voltgrow.pro/api/payment-gateways/gogopay/webhook'}</code>
          <span>Customer return URL</span>
          <code>{gateway?.returnUrl || 'https://www.voltgrow.pro/?page=wallet'}</code>
          <a href="https://www.showdoc.com.cn/jltech" target="_blank" rel="noopener noreferrer">Open GoGoPay API documentation</a>
        </div>
      </section>
      <section className="admin-form-card">
        <span className="eyebrow">READINESS & ACTIVATION</span><h3>Gateway checklist</h3>
        <p>GoGoPay activation uses merchant credentials, local signing checks and HTTPS connectivity. It does not require a separate approval reference. Wallet balances change only after a verified successful payment query.</p>
        <div className="gogopay-checklist">{checks.map(([title, ok]) => <div key={title}><span className={ok ? 'gogopay-check-yes' : 'gogopay-check-no'}>{ok ? '✓' : '○'}</span><span>{title}</span><strong>{ok ? 'Ready' : 'Pending'}</strong></div>)}</div>
        <div className="gogopay-activation-actions">
          <button type="button" className="outline-button" disabled={busy} onClick={() => send('/admin/gogopay/check', 'POST', {}, 'Connectivity test completed')}>Test provider host reachability</button>
          <button type="button" className="outline-button" disabled={busy} onClick={() => send('/admin/gogopay/signature-check', 'POST', {}, 'Local MD5 signature self-test completed')}>Test saved signing secret (offline)</button>
          {recentOrders.length > 0 && <div className="gogopay-query-diagnostic">
            <span className="eyebrow">PAYMENT RECONCILIATION</span>
            <h3>Recent GoGoPay orders</h3>
            <p>Only a signed, matching successful pay-in query can credit a wallet. You can verify a saved order again without posting another credit.</p>
            <div className="gogopay-live-orders">
              {recentOrders.map(order => <div className="gogopay-live-order" key={order.merchantOrderNumber}>
                <span><b>{order.merchantOrderNumber}</b> · ₹{(order.amountPaise / 100).toFixed(2)} · {order.status}</span>
                <small>{order.callbackVerifiedAt ? 'Signed callback received' : 'Awaiting callback / inquiry'}</small>
                <button className="text-button" type="button" disabled={busy} onClick={() => reconcileRealOrder(order.merchantOrderNumber)}>Reconcile signed status</button>
              </div>)}
            </div>
          </div>}
          <button type="button" className="primary-button" disabled={busy || !readyToActivate || gateway?.enabled} onClick={() => send('/admin/gogopay/activation', 'PATCH', { enabled: true }, 'Gateway activated')}>Activate GoGoPay</button>
          <button type="button" className="outline-button" disabled={busy || !(gateway?.enabled || gateway?.requestedEnabled)} onClick={() => send('/admin/gogopay/activation', 'PATCH', { enabled: false }, 'Gateway deactivated')}>Deactivate</button>
        </div>
        <p className="gogopay-activation-warning">GoGoPay does not require an approval reference in its supplied PHP protocol. Activating checkout allows actual deposits; funds are credited <strong>only</strong> after independent signed <strong>/payin/query</strong> verification of the exact local order and amount. Duplicate credits are blocked. <strong>/payout/*</strong> is never used for deposits. An always-on backend and scheduler are recommended for reliable payment notification processing.</p>
        {gateway?.lastConnectionTestAt && <p className="gogopay-last-test">Provider host check: {new Date(gateway.lastConnectionTestAt).toLocaleString('en-IN')} · {gateway.lastConnectionTestMessage}</p>}
        {gateway?.lastSignatureTestAt && <p className="gogopay-last-test">Offline signing self-test: {new Date(gateway.lastSignatureTestAt).toLocaleString('en-IN')} · {gateway.lastSignatureTestMessage}</p>}
        {gateway?.lastLiveSettlementAt && <p className="gogopay-last-test">Real settlement verified: {new Date(gateway.lastLiveSettlementAt).toLocaleString('en-IN')} · signed collection callback {gateway?.lastLivePayinCallbackAt ? 'received' : 'still pending'}.</p>}
        <div className="gogopay-query-diagnostic">
          <span className="eyebrow">SIGNED PAY-IN STATUS CHECK</span>
          <h3>Verify an existing GoGoPay order</h3>
          <p>Enter the merchant order number and original expected amount from an authorized provider test. This reads the <code>/payin/query</code> status and verifies the provider's MD5 signature, merchant, order and amount. <strong>It does not credit any wallet.</strong></p>
          <form onSubmit={verifyExistingOrder} className="gogopay-config-form">
            <label>Merchant order number<input className="form-input" value={queryOrderNumber} onChange={e => setQueryOrderNumber(e.target.value)} placeholder="Merchant order ID" required minLength={6} maxLength={64} autoComplete="off"/></label>
            <label>Expected amount (INR)<input className="form-input" value={queryExpectedAmount} onChange={e => setQueryExpectedAmount(e.target.value)} placeholder="100.00" inputMode="decimal" required autoComplete="off"/></label>
            <button className="outline-button" type="submit" disabled={queryBusy || busy}>{queryBusy ? 'Verifying…' : 'Query signed payment status'}</button>
          </form>
          {queryError && <p role="alert" className="form-error">{queryError}</p>}
          {queryResult && <div className="gogopay-query-result" role="status">
            <strong>Signed response verified: {queryResult.classification}</strong>
            <span>Status: {queryResult.status}</span>
            <span>Merchant order: {queryResult.merchantOrderNumber}</span>
            <span>Provider order: {queryResult.providerOrderNumber}</span>
            <span>Amount: ₹{(queryResult.amountPaise / 100).toFixed(2)}</span>
            <small>This is diagnostic information only. No funds have been added to any wallet.</small>
          </div>}
        </div>
      </section>
    </div>
    <section className="admin-form-card gogopay-payout-admin">
      <span className="eyebrow">AUTOMATIC WITHDRAWALS · IMPS</span>
      <h3>GoGoPay bank payouts</h3>
      <p>Separate from deposits. GoGoPay <code>/payout/unifiedorder</code> sends real bank transfers. Customer money is reserved first; only an independently signed <code>/payout/query</code> response can finalize the wallet debit or refund a failed transfer.</p>
      <div className="gogopay-amounts">
        <label>Minimum withdrawal (INR)
          <input className="form-input" type="number" min="100" max="100000" step="1" value={payoutLimits.minAmount}
            onChange={e=>setPayoutLimits({...payoutLimits,minAmount:e.target.value})}/>
        </label>
        <label>Maximum withdrawal (INR)
          <input className="form-input" type="number" min="100" max="100000" step="1" value={payoutLimits.maxAmount}
            onChange={e=>setPayoutLimits({...payoutLimits,maxAmount:e.target.value})}/>
        </label>
      </div>
      <p>Daily automatic limit: ₹25,000 per member. One unsettled payout per member. MPIN is required for every request. UPI is not supported by this IMPS integration.</p>
      <div className="gogopay-activation-actions">
        <button className="primary-button" type="button" disabled={busy || gateway?.payoutEnabled}
          onClick={()=>updatePayoutActivation(true)}>Enable automatic IMPS withdrawals</button>
        <button className="outline-button" type="button" disabled={busy || !gateway?.payoutEnabled}
          onClick={()=>updatePayoutActivation(false)}>Disable new IMPS withdrawals</button>
      </div>
      <div className="gogopay-provider-links">
        <span>GoGoPay payout notification endpoint</span>
        <code>{gateway?.payoutCallbackUrl || 'https://www.voltgrow.pro/api/payment-gateways/gogopay/payout-webhook'}</code>
      </div>
      <strong>Recent withdrawal payouts</strong>
      {payoutOrders.length ? <div className="gogopay-live-orders">
        {payoutOrders.map(order=><div className="gogopay-live-order" key={order.merchantOrderNumber}>
          <div><strong>{order.merchantOrderNumber}</strong>
            <small>₹{(order.amountPaise/100).toFixed(2)} · Bank ••••{order.accountLast4} · {order.status}</small>
            {order.utr && <small>UTR: {order.utr}</small>}
          </div>
          <button type="button" className="outline-button compact-button" disabled={busy || order.status==='queued'}
            onClick={()=>refreshOnePayout(order._id)}>Verify signed status</button>
        </div>)}
      </div> : <p>No IMPS payout orders yet.</p>}
      <p className="gogopay-activation-warning">This toggle does not confirm that GoGoPay supports your merchant's payout channel or available settlement balance. Do not activate until bank disbursement permissions, limits, beneficiary requirements and compliant use of customer funds have been verified with the provider.</p>
    </section>
  </div>
}

function AdminPage({ notify, onRefresh, onExit }) {
  const [tab, setTab] = useState(() => adminTabFromLocation())
  const [planRoute, setPlanRoute] = useState(() => adminPlanRouteFromLocation())
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [planForm, setPlanForm] = useState({ name: '', slug: '', category: 'Daily', summary: '', details: '', price: '', cycle: 'daily', durationDays: '180', investmentRoiPct: '0', dailyProfit: '0', purchaseLimit: '2', riskLabel: 'See plan documents', termsUrl: '', isActive: true, comingSoon: false, imageUrl: '' })
  const [planPrices, setPlanPrices] = useState({})
  const [methodForm, setMethodForm] = useState({ key: '', label: '', instructions: '', active: true })
  const [settings, setSettings] = useState(null)
  const [themeDraft, setThemeDraft] = useState('emerald')
  const [integrations, setIntegrations] = useState(null)
  const [languagesText, setLanguagesText] = useState('en')
  const [rewardDraft, setRewardDraft] = useState({ enabled: false, welcomeBonus: '0', joiningBonus: '0', referralLevels: [{ commissionPct: '0' }, { commissionPct: '0' }, { commissionPct: '0' }], firstDepositLevel1Pct: '0', teamMilestone: '0', teamMilestoneReward: '0', dailyInviteReward: '0' })
  const [search, setSearch] = useState('')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  function openTab(nextTab) {
    const section = adminSectionSlugs[nextTab] || 'overview'
    const params = new URLSearchParams(window.location.search)
    params.set('page', 'admin')
    params.set('section', section)
    params.delete('planView')
    params.delete('planId')
    const query = params.toString()
    const nextUrl = window.location.pathname + (query ? '?' + query : '')
    if (window.location.pathname + window.location.search !== nextUrl) window.history.pushState({}, '', nextUrl)
    setTab(nextTab)
    setPlanRoute({ view: 'list', planId: '' })
    setMobileNavOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function openPlanRoute(view, planId = '') {
    const params = new URLSearchParams(window.location.search)
    params.set('page', 'admin')
    params.set('section', 'plans')
    if (view === 'list') {
      params.delete('planView')
      params.delete('planId')
    } else {
      params.set('planView', view)
      if (planId) params.set('planId', String(planId))
      else params.delete('planId')
    }
    const query = params.toString()
    const nextUrl = window.location.pathname + (query ? '?' + query : '')
    if (window.location.pathname + window.location.search !== nextUrl) window.history.pushState({}, '', nextUrl)
    setTab('Plans')
    setPlanRoute({ view, planId: planId ? String(planId) : '' })
    setMobileNavOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function load(nextTab = tab) {
    setBusy(true); setError('')
    try {
      const routes = { 'Payment Gateway': '/admin/gogopay', Overview: '/admin/overview', Deposits: '/admin/deposits', Withdrawals: '/admin/withdrawals', Applications: '/admin/applications', Positions: '/admin/positions', Rewards: '/admin/rewards', Plans: '/admin/plans', Users: `/admin/users${search ? `?search=${encodeURIComponent(search)}` : ''}`, Settings: '/admin/settings', Themes: '/admin/settings', Ledger: '/admin/ledger' }
      const result = await api(routes[nextTab])
      setData(result)
      if (nextTab === 'Settings' || nextTab === 'Themes') {
        const storedRewards = result.settings.rewards || {}
        const referralLevels = Array.isArray(storedRewards.referralLevels)
          ? storedRewards.referralLevels.map((item) => ({ commissionPct: String(item.commissionPct || 0) }))
          : [storedRewards.referralLevel1Pct || 0, storedRewards.referralLevel2Pct || 0, storedRewards.referralLevel3Pct || 0].map((commissionPct) => ({ commissionPct: String(commissionPct) }))
        setSettings(result.settings); setThemeDraft(result.settings.activeTheme || 'emerald'); setIntegrations(result.integrations || {}); setLanguagesText((result.settings.languages || ['en']).join(', '))
        setRewardDraft({
          enabled: Boolean(storedRewards.enabled),
          welcomeBonus: String((storedRewards.welcomeBonusPaise || 0) / 100),
          joiningBonus: String((storedRewards.joiningBonusPaise || 0) / 100),
          referralLevels,
          firstDepositLevel1Pct: String(storedRewards.firstDepositLevel1Pct || 0),
          teamMilestone: String((storedRewards.teamMilestonePaise || 0) / 100),
          teamMilestoneReward: String((storedRewards.teamMilestoneRewardPaise || 0) / 100),
          dailyInviteReward: String((storedRewards.dailyInvitePaise || 0) / 100),
        })
      }
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  useEffect(() => {
    const syncAdminSection = () => {
      if (new URLSearchParams(window.location.search).get('page') === 'admin') {
        setTab(adminTabFromLocation())
        setPlanRoute(adminPlanRouteFromLocation())
      }
    }
    window.addEventListener('popstate', syncAdminSection)
    return () => window.removeEventListener('popstate', syncAdminSection)
  }, [])
  const selectedPlan = (data?.plans || []).find((item) => String(item._id) === String(planRoute.planId)) || null
  useEffect(() => {
    if (planRoute.view === 'edit' && selectedPlan) {
      setPlanForm({
        name: selectedPlan.name || '',
        slug: selectedPlan.slug || '',
        category: selectedPlan.category || 'Daily',
        summary: selectedPlan.summary || '',
        details: selectedPlan.details || '',
        price: String(selectedPlan.price ?? (selectedPlan.pricePaise ? selectedPlan.pricePaise / 100 : '')),
        cycle: selectedPlan.cycle || 'daily',
        durationDays: String(selectedPlan.durationDays || 180),
        investmentRoiPct: String(selectedPlan.investmentRoiPct ?? 0),
        dailyProfit: String(selectedPlan.dailyProfit ?? ((selectedPlan.dailyProfitPaise || 0) / 100)),
        purchaseLimit: String(selectedPlan.purchaseLimit || 2),
        riskLabel: selectedPlan.riskLabel || 'See plan documents',
        termsUrl: selectedPlan.termsUrl || '',
        isActive: Boolean(selectedPlan.isActive),
        comingSoon: Boolean(selectedPlan.comingSoon),
        imageUrl: selectedPlan.imageUrl || '',
      })
    }
  }, [planRoute.view, planRoute.planId, selectedPlan?._id])
  useEffect(() => { if (!['Content', 'Support'].includes(tab)) load(tab) }, [tab])
  async function mutate(path, method, body, success) {
    setBusy(true); setError('')
    try {
      await api(path, { method, body })
      notify(success)
      await load(tab)
      await onRefresh()
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally { setBusy(false) }
  }
  async function addPlan(event) {
    event.preventDefault()
    const slug = planForm.slug || planForm.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
    const created = await mutate('/admin/plans', 'POST', { ...planForm, slug, price: planForm.price }, 'Plan published')
    if (!created) return
    setPlanForm({ name: '', slug: '', category: 'Daily', summary: '', details: '', price: '', cycle: 'daily', durationDays: '180', investmentRoiPct: '0', dailyProfit: '0', purchaseLimit: '2', riskLabel: 'See plan documents', termsUrl: '', isActive: true, comingSoon: false, imageUrl: '' })
    openPlanRoute('list')
  }
  async function saveEditedPlan(event) {
    event.preventDefault()
    const slug = planForm.slug || planForm.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
    const saved = await mutate('/admin/plans/' + planRoute.planId, 'PATCH', { ...planForm, slug, price: planForm.price }, 'Plan updated')
    if (saved) openPlanRoute('detail', planRoute.planId)
  }
  function editPlan(plan) {
    setPlanForm({
      name: plan.name || '',
      slug: plan.slug || '',
      category: plan.category || 'Daily',
      summary: plan.summary || '',
      details: plan.details || '',
      price: String(plan.price ?? (plan.pricePaise ? plan.pricePaise / 100 : '')),
      cycle: plan.cycle || 'daily',
      durationDays: String(plan.durationDays || 180),
      investmentRoiPct: String(plan.investmentRoiPct ?? 0),
      dailyProfit: String(plan.dailyProfit ?? ((plan.dailyProfitPaise || 0) / 100)),
      purchaseLimit: String(plan.purchaseLimit || 2),
      riskLabel: plan.riskLabel || 'See plan documents',
      termsUrl: plan.termsUrl || '',
      isActive: Boolean(plan.isActive),
      comingSoon: Boolean(plan.comingSoon),
      imageUrl: plan.imageUrl || '',
    })
    openPlanRoute('edit', plan._id)
  }
  async function deletePlan(plan) {
    if (!window.confirm('Delete this plan permanently? Plans with investment history cannot be deleted.')) return
    const deleted = await mutate('/admin/plans/' + plan._id, 'DELETE', {}, 'Plan deleted')
    if (deleted) openPlanRoute('list')
  }
  async function savePlanPrice(plan) {
    const price = planPrices[plan._id] ?? plan.price ?? ''
    if (!String(price).trim()) return setError('Enter a fixed price for this plan.')
    await mutate(`/admin/plans/${plan._id}`, 'PATCH', { ...plan, price }, 'Investment amount saved')
  }

  async function savePlanTerms(plan, terms) {
    await mutate(`/admin/plans/${plan._id}`, 'PATCH', { ...plan, price: planPrices[plan._id] ?? plan.price, ...terms }, 'Investment terms saved')
  }

  async function handlePlanImage(event) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setError('')
    try {
      const imageUrl = await compressPlanImage(file)
      setPlanForm((current) => ({ ...current, imageUrl }))
    } catch (err) {
      setError(err.message)
    } finally {
      input.value = ''
    }
  }

  async function updatePlanImage(plan, event) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setError('')
    try {
      const imageUrl = await compressPlanImage(file)
      await mutate(`/admin/plans/${plan._id}`, 'PATCH', { ...plan, price: plan.price, imageUrl }, 'Plan image updated')
    } catch (err) {
      setError(err.message)
    } finally {
      input.value = ''
    }
  }

  function addPaymentMethod() {
    if (!methodForm.key || !methodForm.label || !methodForm.instructions) return setError('Complete all payment method fields.')
    if (methodForm.key.trim().toLowerCase() === 'gogopay') return setError('GoGoPay is reserved for verified online payments; do not add it as a manual method.')
    setSettings((current) => ({ ...current, paymentMethods: [...(current.paymentMethods || []), methodForm] }))
    setMethodForm({ key: '', label: '', instructions: '', active: true }); setError('')
  }
  async function publishTheme() {
    if (!settings || themeDraft === (settings.activeTheme || 'emerald')) return
    await mutate('/admin/theme', 'PATCH', { activeTheme: themeDraft }, 'Live theme updated for all VoltGrow users')
  }

  async function saveSettings() {
    if (!settings) return
    const languages = [...new Set(languagesText.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean))]
    await mutate('/admin/settings', 'PUT', { paymentMethods: [], languages, themeIds: settings.themeIds || themes.map((item) => item.id), rewards: rewardDraft }, 'Platform settings saved')
  }

  const titleForTab = { 'Payment Gateway': 'Payment Gateway', Overview: 'Overview', Deposits: 'Deposits', Withdrawals: 'Withdrawals', Applications: 'Plan applications', Positions: 'Investment positions', Rewards: 'Rewards', Plans: 'Investment plans', Users: 'User management', Content: 'Content management', Support: 'Support inbox', Themes: 'Theme studio', Settings: 'Platform settings', Ledger: 'Transaction ledger' }
  const descriptionForTab = { 'Payment Gateway': 'Manage your GoGoPay merchant account, credentials, connection test and activation.', Overview: 'A live view of users, balances and platform activity.', Deposits: 'Review and process incoming deposit requests.', Withdrawals: 'Review payout requests and mark completed transfers.', Applications: 'Approve or decline investment plan applications.', Positions: 'Track active plans and release scheduled returns.', Rewards: 'Review referral and bonus reward claims.', Plans: 'Publish plans, edit terms, set prices and manage plan images.', Users: 'Manage member access and administrator roles.', Content: 'Publish home announcements, updates and website content.', Support: 'Respond to member questions and support conversations.', Themes: 'Preview and publish the visual theme for VoltGrow.', Settings: 'Configure payment methods, languages and reward rules.', Ledger: 'Browse posted wallet activity across VoltGrow.' }
  const navGroups = [
    { label: 'Workspace', items: [['Overview', 'home']] },
    { label: 'Operations', items: [['Deposits', 'arrowDown'], ['Withdrawals', 'arrowUp'], ['Applications', 'check'], ['Positions', 'layers'], ['Rewards', 'gift'], ['Ledger', 'chart']] },
    { label: 'Platform', items: [['Plans', 'layers'], ['Content', 'list'], ['Themes', 'spark'], ['Payment Gateway', 'wallet'], ['Settings', 'sun']] },
    { label: 'People', items: [['Users', 'users'], ['Support', 'help']] },
  ]
  return <div className="admin-workspace">
    <button type="button" className={'admin-sidebar-scrim ' + (mobileNavOpen ? 'is-visible' : '')} aria-label="Close admin navigation" tabIndex={mobileNavOpen ? 0 : -1} onClick={() => setMobileNavOpen(false)}/>
    <aside className={'admin-sidebar ' + (mobileNavOpen ? 'is-open' : '')} aria-label="Admin navigation">
      <div className="admin-sidebar-brand"><img className="admin-sidebar-mark voltgrow-admin-symbol" src="/voltgrow-icon.svg" alt=""/><span><strong>VOLTGROW</strong><small>ADMIN CONSOLE</small></span></div>
      <div className="admin-sidebar-workspace"><span>WORKSPACE</span><strong>Platform control</strong><i><b/> Connected workspace</i></div>
      <nav className="admin-sidebar-nav">{navGroups.map((group) => <div className="admin-nav-group" key={group.label}><span className="admin-nav-label">{group.label}</span>{group.items.map(([item, icon]) => <button type="button" key={item} className={'admin-nav-item ' + (tab === item ? 'selected' : '')} aria-current={tab === item ? 'page' : undefined} onClick={() => openTab(item)}><Icon name={icon} size={17}/><span>{item}</span>{tab === item && <i/>}</button>)}</div>)}</nav>
      <div className="admin-sidebar-footer"><span><i/> Admin session active</span><button type="button" onClick={onExit}><Icon name="arrowUp" size={16}/>Return to VoltGrow</button></div>
    </aside>
    <section className="admin-workspace-main">
      <header className="admin-header"><div className="admin-header-title"><button type="button" className="admin-menu-trigger" aria-label="Open admin navigation" aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen(true)}><Icon name="list" size={20}/></button><div><span className="admin-header-kicker">VOLTGROW CONTROL CENTRE <i>/</i> {tab === 'Plans' && planRoute.view !== 'list' ? 'PLANS / ' + planRoute.view.toUpperCase() : tab.toUpperCase()}</span><h1>{tab === 'Plans' ? (planRoute.view === 'detail' ? (selectedPlan?.name || 'Plan details') : planRoute.view === 'edit' ? 'Edit investment plan' : planRoute.view === 'add' ? 'Add investment plan' : titleForTab[tab]) : titleForTab[tab]}</h1><p>{tab === 'Plans' && planRoute.view !== 'list' ? (planRoute.view === 'detail' ? 'Review this plan’s terms, return and publishing status.' : planRoute.view === 'edit' ? 'Update the plan information, pricing and availability.' : 'Create a plan with its own fixed amount, returns and duration.') : descriptionForTab[tab]}</p></div></div><div className="admin-header-actions"><span className="admin-live-pill"><i/>Admin workspace</span><button type="button" className="admin-view-site" onClick={onExit}><Icon name="home" size={16}/><span>View site</span></button></div></header>
      <div className="admin-view-body">{busy && <div className="inline-loading">Loading…</div>}{error && <p className="form-error admin-error">{error}</p>}
    {tab === 'Overview' && data?.overview && <><div className="admin-stat-grid">{[['Users',data.overview.users],['Active users',data.overview.activeUsers],['Published plans',data.overview.plans],['Pending deposits',data.overview.pendingDeposits],['Pending withdrawals',data.overview.pendingWithdrawals],['Plan applications',data.overview.pendingApplications]].map(([label,value]) => <div className="admin-stat" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div><section className="section-block"><div className="section-heading"><div><span className="eyebrow">LATEST LEDGER ENTRIES</span><h2>Recent account activity</h2></div><button className="inline-link" onClick={() => openTab('Ledger')}>Open log <Icon name="chevron" size={15}/></button></div><LedgerTable entries={data.overview.recentEntries || []}/></section></>}
    {tab === 'Payment Gateway' && <GoGoPayAdminPanel initial={data?.gateway} notify={notify}/>} 
    {tab === 'Deposits' && <RequestTable items={data?.deposits || []} type="deposit" onDecision={(item, decision) => mutate(`/admin/deposits/${item._id}/review`, 'PATCH', { decision }, `Deposit ${decision}ed`)}/>}
    {tab === 'Withdrawals' && <RequestTable items={data?.withdrawals || []} type="withdrawal" onDecision={(item, decision) => mutate(`/admin/withdrawals/${item._id}/review`, 'PATCH', { decision }, `Withdrawal ${decision}`)}/>}
    {tab === 'Applications' && <RequestTable items={data?.applications || []} type="application" onDecision={(item, decision) => mutate(`/admin/applications/${item._id}/review`, 'PATCH', { decision }, `Application ${decision}ed`)}/>}
    {tab === 'Positions' && <AdminPositions positions={data?.positions || []} busy={busy} onRelease={(position) => mutate(`/admin/positions/${position._id}/release-due`, 'POST', {}, 'Due plan return released')}/>}
    {tab === 'Rewards' && <AdminRewards claims={data?.claims || []} busy={busy} onReview={(claim, decision, note) => mutate(`/admin/rewards/${claim._id}/review`, 'PATCH', { decision, note }, `Reward ${decision}ed`)}/>}
    {tab === 'Plans' && <>
      {planRoute.view === 'list' && <section className="admin-plan-page">
        <div className="admin-plan-page-toolbar"><div><span className="eyebrow">PLAN CATALOGUE</span><h2>Current plans</h2><p>Select a plan to view its full details, edit it or delete it.</p></div><button type="button" className="primary-button" onClick={() => { setPlanForm({ name: '', slug: '', category: 'Daily', summary: '', details: '', price: '', cycle: 'daily', durationDays: '180', investmentRoiPct: '0', dailyProfit: '0', purchaseLimit: '2', riskLabel: 'See plan documents', termsUrl: '', isActive: true, comingSoon: false, imageUrl: '' }); openPlanRoute('add') }}><Icon name="plus" size={17}/>Add plan</button></div>
        <div className="admin-plan-record-list">{(data?.plans || []).map((plan) => <button type="button" className="admin-plan-record" key={plan._id} onClick={() => openPlanRoute('detail', plan._id)}>
          {plan.imageUrl ? <img className="admin-plan-thumb" src={plan.imageUrl} alt=""/> : <span className="admin-plan-thumb admin-plan-thumb-empty"><Icon name="layers" size={20}/></span>}
          <span className="admin-plan-record-main"><span className="admin-plan-record-title"><strong>{plan.name}</strong><span className="admin-plan-category">{plan.category || 'Plan'}</span></span><span className="admin-plan-record-meta">{plan.pricePaise ? formatINR(plan.pricePaise, true) : 'Investment not set'} · {formatINR(plan.dailyProfitPaise || 0, true)} / day × {plan.durationDays || 0} days = {formatINR(plan.profitReturnPaise || 0, true)} · Limit {plan.purchaseLimit || 2} / user</span></span>
          <span className={'admin-plan-status ' + (plan.comingSoon ? 'coming' : plan.isActive ? 'active' : 'hidden')}>{plan.comingSoon ? 'Coming soon' : plan.isActive ? 'Active' : 'Hidden'}</span><Icon name="chevron" size={19}/>
        </button>)}{!busy && !(data?.plans || []).length && <div className="admin-plan-empty">No plans yet. Add your first investment plan.</div>}</div>
      </section>}
      {planRoute.view === 'detail' && <section className="admin-plan-detail-page">
        <button type="button" className="admin-plan-back" onClick={() => openPlanRoute('list')}><Icon name="chevron" size={17}/>All plans</button>
        {selectedPlan ? <>
          <div className="admin-plan-detail-card">
            {selectedPlan.imageUrl ? <img className="admin-plan-detail-image" src={selectedPlan.imageUrl} alt={selectedPlan.name}/> : <div className="admin-plan-detail-placeholder"><Icon name="layers" size={34}/><span>Plan image not added</span></div>}
            <div className="admin-plan-detail-content">
              <div className="admin-plan-detail-heading"><div><span className="eyebrow">{selectedPlan.category || 'INVESTMENT PLAN'} · {selectedPlan.slug}</span><h2>{selectedPlan.name}</h2><p>{selectedPlan.summary || 'No short summary has been added.'}</p></div><span className={'admin-plan-status ' + (selectedPlan.comingSoon ? 'coming' : selectedPlan.isActive ? 'active' : 'hidden')}>{selectedPlan.comingSoon ? 'Coming soon' : selectedPlan.isActive ? 'Active' : 'Hidden'}</span></div>
              <div className="admin-plan-facts-grid"><div><span>Investment amount</span><strong>{selectedPlan.pricePaise ? formatINR(selectedPlan.pricePaise, true) : 'Not set'}</strong></div><div><span>Daily profit</span><strong>{formatINR(selectedPlan.dailyProfitPaise || 0, true)}</strong></div><div><span>Duration</span><strong>{selectedPlan.durationDays || 0} days</strong></div><div><span>Total profit</span><strong>{formatINR(selectedPlan.profitReturnPaise || 0, true)}</strong></div><div><span>Investment cycle</span><strong>{String(selectedPlan.cycle || 'daily').replace('_', ' ')}</strong></div><div><span>Investment ROI</span><strong>{selectedPlan.investmentRoiPct || 0}%</strong></div><div><span>Purchase limit</span><strong>{selectedPlan.purchaseLimit || 2} per user</strong></div><div><span>Risk label</span><strong>{selectedPlan.riskLabel || '—'}</strong></div></div>
              {selectedPlan.details && <div className="admin-plan-detail-description"><span className="eyebrow">PLAN DETAILS</span><p>{selectedPlan.details}</p></div>}
              {selectedPlan.termsUrl && <a className="inline-link admin-plan-terms-link" href={selectedPlan.termsUrl} target="_blank" rel="noreferrer">Open plan terms <Icon name="chevron" size={15}/></a>}
              <div className="admin-plan-detail-actions"><button type="button" className="primary-button" onClick={() => editPlan(selectedPlan)}>Edit plan</button><button type="button" className="admin-plan-delete" disabled={busy} onClick={() => deletePlan(selectedPlan)}>Delete plan</button><button type="button" className="outline-button" onClick={() => openPlanRoute('list')}>Back to plans</button></div>
            </div>
          </div>
        </> : busy ? <div className="admin-plan-empty">Loading plan details…</div> : <div className="admin-plan-empty">Plan not found. It may have been removed.<button type="button" className="outline-button compact-button" onClick={() => openPlanRoute('list')}>Return to plans</button></div>}
      </section>}
      {(planRoute.view === 'add' || planRoute.view === 'edit') && <form className="admin-form-card admin-plan-editor" onSubmit={planRoute.view === 'edit' ? saveEditedPlan : addPlan}>
        <div className="admin-plan-editor-heading"><div><span className="eyebrow">{planRoute.view === 'edit' ? 'EDIT PLAN' : 'PUBLISH A PLAN'}</span><h2>{planRoute.view === 'edit' ? 'Edit investment plan' : 'New investment plan'}</h2><p>{planRoute.view === 'edit' ? 'Update the plan terms, visibility or image.' : 'Set the amount, cycle, returns and image for this plan.'}</p></div><button type="button" className="outline-button" onClick={() => openPlanRoute(planRoute.view === 'edit' ? 'detail' : 'list', planRoute.view === 'edit' ? planRoute.planId : '')}>Cancel</button></div>
        <div className="admin-plan-editor-grid"><label>Plan name<input className="form-input" value={planForm.name} onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })} required/></label><label>Slug<input className="form-input" value={planForm.slug} onChange={(e) => setPlanForm({ ...planForm, slug: e.target.value })} placeholder="Auto-generated from name"/></label><label>Category<select className="form-input" value={planForm.category} onChange={(e) => setPlanForm({ ...planForm, category: e.target.value })}><option value="Daily">Daily</option><option value="VIP">VIP</option></select></label><label>Investment amount (INR)<input className="form-input" type="number" min="0.01" step="0.01" value={planForm.price} onChange={(e) => setPlanForm({ ...planForm, price: e.target.value })} required inputMode="decimal"/></label><label className="admin-plan-editor-wide">Short summary<textarea className="form-input" value={planForm.summary} onChange={(e) => setPlanForm({ ...planForm, summary: e.target.value })} maxLength="500"/></label><label className="admin-plan-editor-wide">Plan details<textarea className="form-input" value={planForm.details} onChange={(e) => setPlanForm({ ...planForm, details: e.target.value })}/></label><label>Purchase limit per user<input className="form-input" type="number" min="1" max="1000" step="1" value={planForm.purchaseLimit} onChange={(e) => setPlanForm({ ...planForm, purchaseLimit: e.target.value })} required inputMode="numeric"/></label><label>Investment cycle<select className="form-input" value={planForm.cycle} onChange={(e) => setPlanForm({ ...planForm, cycle: e.target.value })}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option><option value="one_time">One time</option></select></label><label>Duration (days)<input className="form-input" type="number" min="1" max="36500" step="1" value={planForm.durationDays} onChange={(e) => setPlanForm({ ...planForm, durationDays: e.target.value })} required inputMode="numeric"/></label><label>Investment ROI (%)<input className="form-input" type="number" min="0" max="10000" step="0.01" value={planForm.investmentRoiPct} onChange={(e) => setPlanForm({ ...planForm, investmentRoiPct: e.target.value })} required inputMode="decimal"/></label><label>Daily profit (INR)<input className="form-input" type="number" min="0" step="0.01" value={planForm.dailyProfit} onChange={(e) => setPlanForm({ ...planForm, dailyProfit: e.target.value })} required inputMode="decimal"/></label><label>Risk label<input className="form-input" value={planForm.riskLabel} onChange={(e) => setPlanForm({ ...planForm, riskLabel: e.target.value })}/></label><label>Terms URL<input className="form-input" type="url" value={planForm.termsUrl} onChange={(e) => setPlanForm({ ...planForm, termsUrl: e.target.value })} placeholder="https://"/></label><div className="admin-plan-profit-preview admin-plan-editor-wide"><span>Total profit · daily profit × days</span><strong>{formatINR((Number(planForm.dailyProfit || 0) * Number(planForm.durationDays || 0)) * 100, true)}</strong></div><label className="checkbox-row plan-coming-soon"><input type="checkbox" checked={Boolean(planForm.comingSoon)} onChange={(e) => setPlanForm({ ...planForm, comingSoon: e.target.checked })}/> Mark as coming soon</label>{planRoute.view === 'edit' && <label className="checkbox-row plan-coming-soon"><input type="checkbox" checked={Boolean(planForm.isActive)} onChange={(e) => setPlanForm({ ...planForm, isActive: e.target.checked })}/> Plan visible to members</label>}
        <div className="plan-image-field admin-plan-editor-wide"><span className="plan-image-title">Plan image <span>(optional)</span></span><label className="plan-image-picker"><span>{planForm.imageUrl ? 'Replace plan image' : 'Choose plan image'}</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePlanImage}/></label><span className="plan-image-help">JPEG, PNG or WebP. Optimized for faster mobile loading.</span>{planForm.imageUrl && <div className="plan-image-preview"><img src={planForm.imageUrl} alt="Plan preview"/><button type="button" className="outline-button compact-button" onClick={() => setPlanForm((current) => ({ ...current, imageUrl: '' }))}>Remove image</button></div>}</div>
        <div className="admin-plan-editor-actions admin-plan-editor-wide"><button className="primary-button" disabled={busy}>{planRoute.view === 'edit' ? 'Save changes' : 'Publish plan'}</button><button type="button" className="outline-button" onClick={() => openPlanRoute(planRoute.view === 'edit' ? 'detail' : 'list', planRoute.view === 'edit' ? planRoute.planId : '')}>Cancel</button></div>
        </div>
      </form>}
    </>}{tab === 'Users' && <><form className="admin-search" onSubmit={(e) => { e.preventDefault(); load('Users') }}><input className="form-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search mobile or name"/><button className="outline-button">Search</button></form><div className="admin-table-card">{(data?.users || []).map((item) => <div className="admin-user-row" key={item.id}><div><strong>{item.name || 'New member'}</strong><span>+91 {item.mobile} · {item.email || 'No email'}</span></div><span className="admin-role-pill">{item.role === 'admin' ? 'Administrator' : 'Member'}</span><button className="outline-button compact-button" onClick={() => mutate(`/admin/users/${item.id}`, 'PATCH', { role: item.role === 'admin' ? 'user' : 'admin' }, item.role === 'admin' ? 'Administrator access removed' : 'Administrator access granted')}>{item.role === 'admin' ? 'Remove admin' : 'Make admin'}</button><button className="outline-button compact-button" onClick={() => mutate(`/admin/users/${item.id}`, 'PATCH', { status: item.status === 'active' ? 'blocked' : 'active' }, item.status === 'active' ? 'User blocked' : 'User activated')}>{item.status === 'active' ? 'Block' : 'Activate'}</button></div>)}</div></>}
    {tab === 'Themes' && settings && <ThemeStudio activeTheme={settings.activeTheme || 'emerald'} draftTheme={themeDraft} onSelect={setThemeDraft} onPublish={publishTheme} busy={busy}/>}
    {tab === 'Settings' && settings && <div className="admin-settings-grid"><section className="admin-form-card admin-reward-settings"><span className="eyebrow">REWARD RULES</span><h3>Referral and bonus policy</h3><p>Rates use approved plan activity. Claims and scheduled returns require administrator review before wallet credit.</p><label className="checkbox-row"><input type="checkbox" checked={rewardDraft.enabled} onChange={(e) => setRewardDraft({ ...rewardDraft, enabled: e.target.checked })}/> Enable rewards</label><label>Welcome bonus (INR)<input className="form-input" type="number" min="0" step="0.01" value={rewardDraft.welcomeBonus} onChange={(e) => setRewardDraft({ ...rewardDraft, welcomeBonus: e.target.value })}/><small>Requires an accepted deposit and an accepted plan application.</small></label><label>Direct referral joining bonus (INR)<input className="form-input" type="number" min="0" step="0.01" value={rewardDraft.joiningBonus} onChange={(e) => setRewardDraft({ ...rewardDraft, joiningBonus: e.target.value })}/><small>Queued for review when a referred member registers.</small></label><div className="referral-level-editor"><div className="referral-level-heading"><strong>Plan referral commission</strong><span>Percentage of an accepted plan investment paid to each configured sponsor level.</span></div>{(rewardDraft.referralLevels || []).map((item, index) => <div className="referral-level-row" key={index}><label>Level {index + 1} commission (%)<input className="form-input" type="number" min="0" max="100" step="0.01" value={item.commissionPct} onChange={(e) => setRewardDraft((current) => ({ ...current, referralLevels: current.referralLevels.map((level, row) => row === index ? { ...level, commissionPct: e.target.value } : level) }))}/></label><button type="button" className="outline-button compact-button" onClick={() => setRewardDraft((current) => ({ ...current, referralLevels: current.referralLevels.filter((_, row) => row !== index) }))}>Remove level</button></div>)}{!(rewardDraft.referralLevels || []).length && <p className="referral-level-empty">No plan referral commission levels are active.</p>}<button type="button" className="outline-button compact-button" disabled={(rewardDraft.referralLevels || []).length >= 20} onClick={() => setRewardDraft((current) => ({ ...current, referralLevels: [...(current.referralLevels || []), { commissionPct: '0' }] }))}>Add referral level</button></div><label>Level 1 first deposit bonus (%)<input className="form-input" type="number" min="0" max="100" step="0.01" value={rewardDraft.firstDepositLevel1Pct} onChange={(e) => setRewardDraft({ ...rewardDraft, firstDepositLevel1Pct: e.target.value })}/><small>Paid to the direct referrer after the referred member’s first deposit is approved.</small></label><label>Team milestone threshold (INR)<input className="form-input" type="number" min="0" step="0.01" value={rewardDraft.teamMilestone} onChange={(e) => setRewardDraft({ ...rewardDraft, teamMilestone: e.target.value })}/></label><label>Team milestone reward (INR)<input className="form-input" type="number" min="0" step="0.01" value={rewardDraft.teamMilestoneReward} onChange={(e) => setRewardDraft({ ...rewardDraft, teamMilestoneReward: e.target.value })}/></label><label>Daily invite reward (INR)<input className="form-input" type="number" min="0" step="0.01" value={rewardDraft.dailyInviteReward} onChange={(e) => setRewardDraft({ ...rewardDraft, dailyInviteReward: e.target.value })}/><small>Requires a direct referral’s accepted plan application that day.</small></label><button className="primary-button" onClick={saveSettings} disabled={busy}>Save reward policy</button></section><section className="admin-form-card"><span className="eyebrow">APP THEMES</span><h3>Available themes</h3><p>All users see the one theme published in the Themes tab.</p><div className="theme-admin-list">{themes.map((item) => <span key={item.id}><i style={{ background: item.colors[0] }}/>{item.name}{settings.activeTheme === item.id ? ' · Live' : ''}</span>)}</div><span className="eyebrow settings-note">EMAIL SETTINGS</span><p className={integrations?.emailConfigured ? 'integration-state integration-ready' : 'integration-state'}>{integrations?.emailConfigured ? 'SMTP is configured. Email verification messages can be sent.' : 'SMTP is not configured. Add SMTP_HOST, SMTP_USER and SMTP_PASSWORD to the API environment to enable verification email.'}</p><span className="eyebrow settings-note">LANGUAGE CODES</span><label>Enabled content languages<input className="form-input" value={languagesText} onChange={(e) => setLanguagesText(e.target.value)} placeholder="en, hi"/></label><p>Use ISO language codes for content records. Add translated content for each code before publishing it.</p><button className="primary-button" onClick={saveSettings} disabled={busy}>Save platform settings</button></section></div>}
    {tab === 'Content' && <ContentManager onChanged={onRefresh}/>}
    {tab === 'Support' && <AdminSupportPanel/>}
    {tab === 'Ledger' && <LedgerTable entries={data?.entries || []}/>}
      </div>
    </section>
  </div>
}

function AdminPositions({ positions, busy, onRelease }) {
  if (!positions.length) return <EmptyState title="No active investment positions" description="Accepted plan applications will appear here for cycle tracking and scheduled returns."/>
  return <div className="admin-table-card admin-positions-list">{positions.map((position) => <article className="admin-position-row" key={position._id}><div className="admin-position-main"><strong>{position.planId?.name || 'Investment plan'}</strong><span>{position.userId?.name || 'VoltGrow member'} · +91 {position.userId?.mobile || '—'}</span><span>Started {new Date(position.startedAt).toLocaleDateString()} · {position.cycle || position.planId?.cycle || 'monthly'} cycle · {position.durationDays || position.planId?.durationDays || 30} days</span></div><div className="admin-position-values"><div><span>Principal</span><strong>{formatINR(position.amountPaise, true)}</strong></div><div><span>Profit scheduled</span><strong>{formatINR(position.profitReturnPaise ?? position.planId?.profitReturnPaise ?? 0, true)}</strong></div><div><span>Profit released</span><strong>{formatINR(position.releasedPaise || 0, true)}</strong></div><div><span>Cycle progress</span><strong>{position.releasedCycles || 0} released</strong></div></div><button className="primary-button compact-button" disabled={busy} onClick={() => onRelease(position)}>Release due return</button></article>)}</div>
}

function AdminRewards({ claims, busy, onReview }) {
  if (!claims.length) return <EmptyState title="No reward claims" description="Member claims and referral rewards will appear here when reward rules are enabled."/>
  const labels={referral_purchase:'Plan referral commission',referral_deposit:'First deposit referral bonus',referral_join:'Referral joining bonus',welcome_bonus:'Welcome bonus',team_milestone:'Team milestone',daily_invite:'Daily invite'}
  return <div className="admin-table-card admin-rewards-list">{claims.map((claim)=><RewardReviewRow key={claim._id} claim={claim} label={labels[claim.kind]||claim.kind} busy={busy} onReview={onReview}/>)}</div>
}

function RewardReviewRow({ claim, label, busy, onReview }) {
  const [note,setNote]=useState('')
  return <article className="admin-reward-row"><div><strong>{label} · {formatINR(claim.amountPaise,true)}</strong><span>{claim.userId?.name||'VoltGrow member'} · +91 {claim.userId?.mobile||'—'}</span>{claim.sourceUserId&&<span>Referral source: {claim.sourceUserId.name||'Member'} · +91 {claim.sourceUserId.mobile}</span>}<span>{new Date(claim.createdAt).toLocaleString()}{claim.level?' · Level '+claim.level:''}</span></div><StatusPill status={claim.status}/>{claim.status==='pending'&&<><input className="form-input" value={note} onChange={(event)=>setNote(event.target.value)} placeholder="Review note (optional)"/><button className="primary-button compact-button" disabled={busy} onClick={()=>onReview(claim,'approve',note)}>Approve</button><button className="outline-button compact-button" disabled={busy} onClick={()=>onReview(claim,'reject',note)}>Reject</button></>}</article>
}

function RequestTable({ items, type, onDecision }) {
  if (!items.length) return <EmptyState title={`No ${type} requests`} description="New requests will appear here for administrator review."/>
  return <div className="admin-table-card">{items.map((item) => <div className="admin-request-row" key={item._id}><div className="request-user"><strong>{item.userId?.name || 'VoltGrow member'}</strong><span>+91 {item.userId?.mobile || '—'} · {new Date(item.createdAt).toLocaleString()}</span>{type === 'deposit' && <span>Method: {item.methodKey} · Ref: {item.paymentReference}</span>}{type === 'withdrawal' && (item.payoutDetails || item.payoutAddress) && <span className="payout-destination">{item.payoutMethod || 'Payout details'} · {item.payoutDetails || item.payoutAddress}</span>}{type === 'withdrawal' && item.payoutNote && <span>Note: {item.payoutNote}</span>}{type === 'application' && <span>Plan: {item.planId?.name || 'Plan'}</span>}</div><strong>{formatINR(item.amountPaise, true)}</strong><StatusPill status={item.status}/><div className="request-actions">{type === 'withdrawal' && item.status === 'approved' && <button className="primary-button compact-button" onClick={() => onDecision(item, 'paid')}>Mark paid</button>}{item.status === 'pending' && <><button className="primary-button compact-button" onClick={() => onDecision(item, type === 'withdrawal' ? 'approve' : 'accept')}>{type === 'withdrawal' ? 'Approve' : 'Accept'}</button><button className="outline-button compact-button" onClick={() => onDecision(item, 'reject')}>Reject</button></>}</div></div>)}</div>
}

function LedgerTable({ entries }) {
  if (!entries.length) return <EmptyState title="No ledger entries yet" description="Posted wallet activity will be listed here."/>
  return <div className="admin-table-card ledger-table">{entries.map((entry) => <div className="admin-list-row" key={entry._id}><div><strong>{entry.description || entry.kind}</strong><span>{entry.userId?.name || 'Member'} · {entry.userId?.mobile || ''} · {new Date(entry.createdAt).toLocaleString()}</span></div><strong className={entry.direction === 'credit' ? 'ledger-credit' : ''}>{entry.direction === 'credit' ? '+' : '−'} {formatINR(entry.amountPaise, true)}</strong><StatusPill status={entry.status}/></div>)}</div>
}

export default App
