export const BILLING_PLANS = {
  starter: {
    name: 'Starter',
    amount: 49000,
    currency: 'IDR',
    interval: 'month'
  },
  pro: {
    name: 'Pro',
    amount: 149000,
    currency: 'IDR',
    interval: 'month'
  },
  business: {
    name: 'Business',
    amount: 399000,
    currency: 'IDR',
    interval: 'month'
  }
} as const

export type BillingPlanTier = keyof typeof BILLING_PLANS

export function isBillingPlanTier(value: unknown): value is BillingPlanTier {
  return typeof value === 'string' && Object.hasOwn(BILLING_PLANS, value)
}
