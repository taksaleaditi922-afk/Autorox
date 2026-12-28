// ---------------------------------------------------------------------------
// Workshop (tenant) lifecycle: self-serve signup, usage and plan limits.
// ---------------------------------------------------------------------------

import mongoose from 'mongoose';
import Tenant from '../models/Tenant.js';
import User from '../models/User.js';
import Settings from '../models/Settings.js';
import JobCard from '../models/JobCard.js';
import ApiError from '../utils/ApiError.js';
import env from '../config/env.js';
import { runUnscoped, runWithTenant, currentTenantId } from '../tenancy/context.js';
import { planFor, PlanLimits } from '../tenancy/plans.js';
import { codedError, signTokens } from '../middleware/auth.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const DEFAULT_SERVICE_TYPES = [
  { name: 'General Service', category: 'Maintenance' },
  { name: 'Oil Change', category: 'Maintenance' },
  { name: 'Brake Service', category: 'Repair' },
  { name: 'Engine Repair', category: 'Repair' },
  { name: 'AC Service', category: 'Repair' },
  { name: 'Wheel Alignment & Balancing', category: 'Maintenance' },
  { name: 'Denting & Painting', category: 'Body Work' },
  { name: 'Electrical', category: 'Repair' },
  { name: 'Inspection', category: 'Inspection' },
];

export function slugify(name: string): string {
  return String(name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'workshop';
}

async function uniqueSlug(name: string): Promise<string> {
  const base = slugify(name);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`;
    if (!(await Tenant.exists({ slug: candidate }))) return candidate;
  }
  return `${base}-${new mongoose.Types.ObjectId().toString().slice(-8)}`;
}

/**
 * Create a workshop with its owner account. Used by public signup and by the
 * platform console. Returns the created tenant and user documents.
 */
export async function createWorkshop(input: {
  workshopName: string;
  name: string;
  email: string;
  phone?: string;
  city?: string;
  password: string;
  plan?: string;
  status?: string;
  trialDays?: number;
}) {
  const workshopName = String(input.workshopName || '').trim();
  const name = String(input.name || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const phone = String(input.phone || '').trim();
  const city = String(input.city || '').trim();
  const password = String(input.password || '');

  if (workshopName.length < 2) throw new ApiError(400, 'Workshop name is required');
  if (!name) throw new ApiError(400, 'Your name is required');
  if (!EMAIL_REGEX.test(email)) throw new ApiError(400, 'A valid email is required');
  if (password.length < 8) throw new ApiError(400, 'Password must be at least 8 characters');

  const trialDays = input.trialDays ?? env.saas.trialDays;

  return runUnscoped(async () => {
    if (await User.exists({ email })) {
      throw new ApiError(409, 'An account with this email already exists. Sign in instead.');
    }

    const tenant = await Tenant.create({
      name: workshopName,
      slug: await uniqueSlug(workshopName),
      status: input.status || 'trialing',
      plan: input.plan || 'trial',
      trialEndsAt: (input.status || 'trialing') === 'trialing' ? new Date(Date.now() + trialDays * 86400000) : null,
      contact: { name, email, phone },
      city,
    });

    try {
      const user = await runWithTenant(tenant._id, async () => {
        await Settings.create({
          company: { name: workshopName, email, phone, address: city },
          serviceTypes: DEFAULT_SERVICE_TYPES.map((s) => ({ ...s, isActive: true })),
        });
        return User.create({ name, email, password, role: 'Admin', isActive: true });
      });
      return { tenant, user };
    } catch (err: any) {
      // Leave nothing half-created behind.
      await runUnscoped(async () => {
        await Settings.deleteMany({ tenantId: tenant._id });
        await User.deleteMany({ tenantId: tenant._id });
        await Tenant.deleteOne({ _id: tenant._id });
      });
      if (err?.code === 11000) throw new ApiError(409, 'An account with this email already exists. Sign in instead.');
      throw err;
    }
  });
}

// POST /api/auth/signup
export async function signup(payload: any) {
  if (!env.saas.signupEnabled) throw new ApiError(403, 'New signups are closed right now.');
  const { tenant, user } = await createWorkshop({
    workshopName: payload?.workshopName,
    name: payload?.name,
    email: payload?.email,
    phone: payload?.phone,
    city: payload?.city,
    password: payload?.password,
  });
  user.lastLogin = new Date();
  await runWithTenant(tenant._id, () => user.save({ validateBeforeSave: false }));
  const { accessToken, refreshToken } = signTokens(user);
  return { success: true, accessToken, refreshToken, user: user.toSafeJSON(), tenant: tenant.toSafeJSON() };
}

function monthStart(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

/** Usage counters for the current workshop. */
export async function currentUsage() {
  const [users, jobCardsThisMonth] = await Promise.all([
    User.countDocuments({ isActive: true }),
    JobCard.countDocuments({ createdAt: { $gte: monthStart() } }),
  ]);
  return { users, jobCardsThisMonth };
}

const LIMIT_LABEL: Record<keyof PlanLimits, string> = {
  users: 'active users',
  jobCardsPerMonth: 'job cards this month',
};

/**
 * Throw 402 PLAN_LIMIT when adding `adding` more of `limit` would exceed the
 * current workshop's plan.
 */
export async function assertWithinLimit(limit: keyof PlanLimits, adding = 1) {
  const tenantId = currentTenantId();
  if (!tenantId) return;
  const tenant = await runUnscoped(() => Tenant.findById(tenantId).select('plan').lean());
  const max = planFor(tenant?.plan).limits[limit];
  if (max == null) return;
  const usage = await currentUsage();
  const used = limit === 'users' ? usage.users : usage.jobCardsThisMonth;
  if (used + adding > max) {
    throw codedError(
      402,
      `Your ${planFor(tenant?.plan).name} plan allows ${max} ${LIMIT_LABEL[limit]}. Upgrade to add more.`,
      'PLAN_LIMIT'
    );
  }
}

// GET /api/account
export async function getAccount(tenant: any) {
  const usage = await currentUsage();
  return { success: true, data: { tenant: tenant.toSafeJSON(), usage, support: env.saas.supportEmail } };
}
