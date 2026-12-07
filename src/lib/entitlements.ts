// Subscriptions / entitlements. One source of truth for what Pro is, the trial, and whether a
// given account currently has Pro access.
//
// Launch model (decided with Craig): 7-day free trial with FULL features → then Free (basic only)
// or Daybook Pro at $4.99/month for everything (AI + all integrations + higher limits).
//
// SUBSCRIPTIONS_ENFORCED stays false until the app is on the stores and billing (Google Play
// Billing / StoreKit) is wired. While false, isPro() is always true — nothing locks, current users
// and the trial keep full access, and the Pro screen is informational / a soft unlock. Flip to true
// at launch, in the same change that connects real purchases.

import { AppState, daysSince } from './model'

export const PRO_PRICE_MONTHLY = '$4.99'
export const TRIAL_DAYS = 7
export const SUBSCRIPTIONS_ENFORCED = false

export type Plan = 'trial' | 'free' | 'pro'

export interface PlanStatus {
  plan: Plan
  trialDaysLeft: number
  active: boolean // true = has full (Pro) access right now
}

export function planStatus(state: AppState): PlanStatus {
  const s = state.settings
  const plan = s.plan ?? 'pro' // accounts from before subscriptions are grandfathered to full access
  if (plan === 'pro') return { plan: 'pro', trialDaysLeft: 0, active: true }
  if (plan === 'trial') {
    const used = s.trialStarted ? daysSince(s.trialStarted) : 0
    const left = Math.max(0, TRIAL_DAYS - used)
    return { plan: 'trial', trialDaysLeft: left, active: left > 0 }
  }
  return { plan: 'free', trialDaysLeft: 0, active: false }
}

// The one check feature code uses. While enforcement is off, everything is unlocked.
export function isPro(state: AppState): boolean {
  if (!SUBSCRIPTIONS_ENFORCED) return true
  return planStatus(state).active
}

export const FREE_FEATURES = [
  'Tasks, projects, people & collections',
  'Calendar & inbox, manual capture',
  'Excel & PDF export',
]

export const PRO_FEATURES = [
  'AI Brainstorm for project ideas',
  'Fill-from-web & Suggest for your AI Tools list',
  'Email → subscription detection',
  'Calendar sync (Google / Outlook / Apple)',
  'Telegram, Slack & SMS integrations',
  'Unlimited projects & trackers',
]
