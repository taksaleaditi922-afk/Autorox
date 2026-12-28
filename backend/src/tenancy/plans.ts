// ---------------------------------------------------------------------------
// Subscription plans and what each one allows.
//
// Limits are enforced by the API (see tenantService.assertWithinLimit). Prices
// are not stored here: set them in your billing provider and on the website.
// `null` means unlimited.
// ---------------------------------------------------------------------------

export type PlanId = 'trial' | 'starter' | 'growth' | 'pro';

export interface PlanLimits {
  users: number | null;
  jobCardsPerMonth: number | null;
}

export interface PlanDefinition {
  id: PlanId;
  name: string;
  limits: PlanLimits;
}

export const PLANS: Record<PlanId, PlanDefinition> = {
  trial: { id: 'trial', name: 'Free trial', limits: { users: 3, jobCardsPerMonth: 100 } },
  starter: { id: 'starter', name: 'Starter', limits: { users: 3, jobCardsPerMonth: 300 } },
  growth: { id: 'growth', name: 'Growth', limits: { users: 10, jobCardsPerMonth: 1500 } },
  pro: { id: 'pro', name: 'Pro', limits: { users: null, jobCardsPerMonth: null } },
};

export const PLAN_IDS = Object.keys(PLANS) as PlanId[];

export const TENANT_STATUSES = ['trialing', 'active', 'past_due', 'suspended', 'cancelled'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export function planFor(id: string | undefined | null): PlanDefinition {
  return PLANS[(id as PlanId) || 'trial'] || PLANS.trial;
}

export type AccessLevel = 'full' | 'read_only' | 'blocked';

/**
 * What a workshop may do right now.
 *  - full:      trialing (before trialEndsAt), active, past_due (grace period)
 *  - read_only: trial ended or cancelled; data stays visible and exportable
 *  - blocked:   suspended by the platform operator
 */
export function accessLevel(tenant: { status?: string; trialEndsAt?: Date | string | null } | null, now = new Date()): AccessLevel {
  if (!tenant) return 'blocked';
  switch (tenant.status) {
    case 'active':
    case 'past_due':
      return 'full';
    case 'trialing': {
      if (!tenant.trialEndsAt) return 'full';
      return new Date(tenant.trialEndsAt).getTime() > now.getTime() ? 'full' : 'read_only';
    }
    case 'cancelled':
      return 'read_only';
    case 'suspended':
    default:
      return 'blocked';
  }
}
