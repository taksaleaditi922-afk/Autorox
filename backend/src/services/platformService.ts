// ---------------------------------------------------------------------------
// Platform console: the operator's view across every workshop.
// Everything here runs unscoped and is mounted behind requirePlatformAdmin.
// ---------------------------------------------------------------------------

import crypto from 'node:crypto';
import mongoose from 'mongoose';
import Tenant from '../models/Tenant.js';
import User from '../models/User.js';
import JobCard from '../models/JobCard.js';
import ApiError from '../utils/ApiError.js';
import { runUnscoped, runWithTenant } from '../tenancy/context.js';
import { PLAN_IDS, TENANT_STATUSES } from '../tenancy/plans.js';
import { createWorkshop } from './tenantService.js';
import { PLATFORM_ROLES, PLATFORM_ROLE_IDS, PLATFORM_PERMISSION_LIST, platformRoleOf, platformPermissionsFor } from '../config/permissions.js';

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function countsByTenant(model: mongoose.Model<any>, tenantIds: mongoose.Types.ObjectId[], match: any = {}) {
  const rows = await model.aggregate([
    { $match: { ...match, tenantId: { $in: tenantIds } } },
    { $group: { _id: '$tenantId', count: { $sum: 1 }, last: { $max: '$createdAt' } } },
  ]);
  return new Map(rows.map((row: any) => [String(row._id), row]));
}

// GET /api/platform/stats
export const getStats = async (): Promise<any> => runUnscoped(async () => {
  const since = new Date(Date.now() - 30 * 86400000);
  const [byStatus, tenants, users, jobCards30d, newTenants30d, passwordRequests] = await Promise.all([
    Tenant.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Tenant.countDocuments(),
    User.countDocuments({ isActive: true }),
    JobCard.countDocuments({ createdAt: { $gte: since } }),
    Tenant.countDocuments({ createdAt: { $gte: since } }),
    User.countDocuments({ isActive: true, passwordResetRequestedAt: { $ne: null } }),
  ]);
  return {
    success: true,
    data: {
      tenants,
      users,
      jobCards30d,
      newTenants30d,
      passwordRequests,
      byStatus: Object.fromEntries(byStatus.map((row: any) => [row._id, row.count])),
    },
  };
});

// GET /api/platform/tenants
export const listTenants = async (query: any): Promise<any> => runUnscoped(async () => {
  const page = Math.max(1, parseInt(query?.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query?.limit, 10) || 25));
  const filter: any = {};
  if (query?.status && TENANT_STATUSES.includes(query.status)) filter.status = query.status;
  if (query?.search) {
    const re = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    filter.$or = [{ name: re }, { slug: re }, { 'contact.email': re }, { 'contact.phone': re }, { city: re }];
  }

  const [rows, total] = await Promise.all([
    Tenant.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Tenant.countDocuments(filter),
  ]);
  const ids = rows.map((t) => t._id);
  const [users, jobs, resets, platformTenantIds] = await Promise.all([
    countsByTenant(User, ids, { isActive: true }),
    countsByTenant(JobCard, ids),
    countsByTenant(User, ids, { isActive: true, passwordResetRequestedAt: { $ne: null } }),
    User.distinct('tenantId', { isPlatformAdmin: true }),
  ]);
  const platformIds = new Set(platformTenantIds.map(String));

  return {
    success: true,
    data: rows.map((t) => ({
      ...t.toSafeJSON(),
      contact: t.contact,
      city: t.city,
      notes: t.notes,
      suspendedReason: t.suspendedReason,
      // The workspace the platform staff accounts live in, not a customer.
      isPlatform: platformIds.has(String(t._id)),
      usage: {
        passwordRequests: resets.get(String(t._id))?.count || 0,
        users: users.get(String(t._id))?.count || 0,
        jobCards: jobs.get(String(t._id))?.count || 0,
        lastJobCardAt: jobs.get(String(t._id))?.last || null,
      },
    })),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
});

// POST /api/platform/tenants  — open an account on a customer's behalf
export const createTenant = async (payload: any): Promise<any> => {
  const { tenant, user } = await createWorkshop({
    workshopName: payload?.workshopName,
    name: payload?.name,
    email: payload?.email,
    phone: payload?.phone,
    city: payload?.city,
    password: payload?.password,
    plan: PLAN_IDS.includes(payload?.plan) ? payload.plan : undefined,
    status: TENANT_STATUSES.includes(payload?.status) ? payload.status : undefined,
    trialDays: payload?.trialDays ? Number(payload.trialDays) : undefined,
  });
  // The platform hands out the first password; the owner picks their own at first sign-in.
  await runUnscoped(() => User.updateOne({ _id: user._id }, { $set: { mustChangePassword: true } }));
  user.mustChangePassword = true;
  return { success: true, data: { tenant: tenant.toSafeJSON(), owner: user.toSafeJSON() } };
};

// PATCH /api/platform/tenants/:id
export const updateTenant = async (routeParams: any, payload: any, actor: any): Promise<any> => runUnscoped(async () => {
  if (!mongoose.isValidObjectId(routeParams.id)) throw new ApiError(400, 'Invalid workshop id');
  const tenant = await Tenant.findById(routeParams.id);
  if (!tenant) throw new ApiError(404, 'Workshop not found');

  if (payload?.status !== undefined) {
    if (!TENANT_STATUSES.includes(payload.status)) throw new ApiError(400, `Status must be one of: ${TENANT_STATUSES.join(', ')}`);
    if (payload.status === 'suspended' && String(tenant._id) === String(actor?.tenantId)) {
      throw new ApiError(400, 'You cannot suspend the workshop your platform account belongs to.');
    }
    tenant.status = payload.status;
  }
  if (payload?.plan !== undefined) {
    if (!PLAN_IDS.includes(payload.plan)) throw new ApiError(400, `Plan must be one of: ${PLAN_IDS.join(', ')}`);
    tenant.plan = payload.plan;
  }
  for (const field of ['trialEndsAt', 'currentPeriodEnd'] as const) {
    if (payload?.[field] !== undefined) {
      const value = payload[field] ? new Date(payload[field]) : null;
      if (value && Number.isNaN(value.getTime())) throw new ApiError(400, `Invalid ${field}`);
      tenant[field] = value;
    }
  }
  if (payload?.name !== undefined && String(payload.name).trim()) tenant.name = String(payload.name).trim();
  if (payload?.notes !== undefined) tenant.notes = String(payload.notes);
  if (payload?.suspendedReason !== undefined) tenant.suspendedReason = String(payload.suspendedReason);

  await tenant.save();
  return { success: true, data: tenant.toSafeJSON() };
});

// ---------------------------------------------------------------------------
// People in a workshop (support work)
// ---------------------------------------------------------------------------

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const temporaryPassword = () => `Gb-${crypto.randomBytes(9).toString('base64url')}`;

async function findTenant(id: unknown) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid workshop id');
  const tenant = await Tenant.findById(id);
  if (!tenant) throw new ApiError(404, 'Workshop not found');
  return tenant;
}

// GET /api/platform/tenants/:id/users
export const listTenantUsers = async (routeParams: any): Promise<any> => runUnscoped(async () => {
  const tenant = await findTenant(routeParams.id);
  const users = await User.find({ tenantId: tenant._id }).sort({ createdAt: 1 });
  return { success: true, data: users.map((u) => u.toSafeJSON()) };
});

// POST /api/platform/tenants/:id/users/:userId/reset-password  { password? }
// Gives the user a temporary password (generated when none is sent) that they
// must replace at their next sign-in. Returned once so staff can pass it on.
export const resetTenantUserPassword = async (routeParams: any, payload: any, actor: any): Promise<any> => runUnscoped(async () => {
  const tenant = await findTenant(routeParams.id);
  if (!mongoose.isValidObjectId(routeParams.userId)) throw new ApiError(400, 'Invalid user id');
  const user = await User.findOne({ _id: routeParams.userId, tenantId: tenant._id });
  if (!user) throw new ApiError(404, 'User not found in this workshop');
  if (user.isPlatformAdmin && !platformPermissionsFor(actor).includes('platform.staff.edit')) {
    throw Object.assign(new ApiError(403, 'Only platform owners can reset the password of platform staff.'), { code: 'PERMISSION_DENIED' });
  }
  if (String(user._id) === String(actor?._id)) throw new ApiError(400, 'Change your own password from your profile instead.');
  const password = payload?.password ? String(payload.password) : temporaryPassword();
  if (password.length < 8) throw new ApiError(400, 'Password must be at least 8 characters');
  user.password = password;
  user.mustChangePassword = true;
  user.passwordResetRequestedAt = null;
  user.tokenVersion = Number(user.tokenVersion || 0) + 1;
  await user.save();
  return {
    success: true,
    data: { user: user.toSafeJSON(), temporaryPassword: password },
    message: `Temporary password set for ${user.email}. They will choose their own when they sign in.`,
  };
});

// POST /api/platform/tenants/:id/sign-out — end every session in a workshop (platform staff excepted)
export const signOutTenant = async (routeParams: any): Promise<any> => runUnscoped(async () => {
  const tenant = await findTenant(routeParams.id);
  const result = await User.updateMany({ tenantId: tenant._id, isPlatformAdmin: { $ne: true } }, { $inc: { tokenVersion: 1 } });
  return { success: true, data: { users: result.modifiedCount }, message: `Signed out ${result.modifiedCount} user(s) of ${tenant.name}.` };
});

// GET /api/platform/password-requests — people who used "Forgot password"
export const listPasswordRequests = async (): Promise<any> => runUnscoped(async () => {
  const users = await User.find({ isActive: true, passwordResetRequestedAt: { $ne: null } }).sort({ passwordResetRequestedAt: -1 }).limit(200);
  const tenants = await Tenant.find({ _id: { $in: users.map((u: any) => u.tenantId) } }).select('name slug');
  const names = new Map(tenants.map((t: any) => [String(t._id), { id: t._id, name: t.name, slug: t.slug }]));
  return {
    success: true,
    data: users.map((u: any) => ({ ...u.toSafeJSON(), workshop: names.get(String(u.tenantId)) || null })),
  };
});

// ---------------------------------------------------------------------------
// Platform staff (people who run the platform)
// ---------------------------------------------------------------------------

async function activeOwnersExcept(excludeId: unknown) {
  const staff = await User.find({ isPlatformAdmin: true, isActive: true, _id: { $ne: excludeId } }).select('isPlatformAdmin platformRole');
  return staff.filter((u) => platformRoleOf(u) === 'owner').length;
}

// GET /api/platform/staff
export const listStaff = async (): Promise<any> => runUnscoped(async () => {
  const staff = await User.find({ isPlatformAdmin: true }).sort({ createdAt: 1 });
  return {
    success: true,
    data: staff.map((u) => u.toSafeJSON()),
    roles: PLATFORM_ROLE_IDS.map((id) => ({ id, label: PLATFORM_ROLES[id].label, permissions: PLATFORM_ROLES[id].permissions })),
    permissions: PLATFORM_PERMISSION_LIST,
  };
});

// POST /api/platform/staff  { name, email, platformRole, password? }
// Staff accounts live in the platform's own workspace and must change the
// temporary password at first sign-in.
export const createStaff = async (payload: any, actor: any): Promise<any> => {
  const name = String(payload?.name || '').trim();
  const email = String(payload?.email || '').trim().toLowerCase();
  const platformRole = payload?.platformRole || 'support';
  if (!name) throw new ApiError(400, 'Name is required');
  if (!EMAIL_REGEX.test(email)) throw new ApiError(400, 'A valid email is required');
  if (!PLATFORM_ROLE_IDS.includes(platformRole)) throw new ApiError(400, `Role must be one of: ${PLATFORM_ROLE_IDS.join(', ')}`);
  const password = payload?.password ? String(payload.password) : temporaryPassword();
  if (password.length < 8) throw new ApiError(400, 'Password must be at least 8 characters');
  if (await runUnscoped(() => User.exists({ email }))) throw new ApiError(409, 'This email is already registered. Use a different email.');
  if (!actor?.tenantId) throw new ApiError(400, 'Your account has no workspace');

  const user = await runWithTenant(String(actor.tenantId), () =>
    User.create({ name, email, password, role: 'Viewer', isActive: true, isPlatformAdmin: true, platformRole, mustChangePassword: true })
  );
  return {
    success: true,
    data: { user: user.toSafeJSON(), temporaryPassword: password },
    message: `${name} added as platform ${PLATFORM_ROLES[platformRole].label}. Give them the temporary password; they choose their own at first sign-in.`,
  };
};

// PATCH /api/platform/staff/:id  { name?, platformRole?, isActive? }
export const updateStaff = async (routeParams: any, payload: any, actor: any): Promise<any> => runUnscoped(async () => {
  if (!mongoose.isValidObjectId(routeParams.id)) throw new ApiError(400, 'Invalid user id');
  const user = await User.findOne({ _id: routeParams.id, isPlatformAdmin: true });
  if (!user) throw new ApiError(404, 'Staff member not found');
  const isSelf = String(user._id) === String(actor?._id);
  const wasOwner = platformRoleOf(user) === 'owner' && user.isActive;

  if (payload?.name !== undefined && String(payload.name).trim()) user.name = String(payload.name).trim();
  if (payload?.platformRole !== undefined && payload.platformRole !== platformRoleOf(user)) {
    if (!PLATFORM_ROLE_IDS.includes(payload.platformRole)) throw new ApiError(400, `Role must be one of: ${PLATFORM_ROLE_IDS.join(', ')}`);
    if (isSelf) throw new ApiError(400, 'You cannot change your own role.');
    user.platformRole = payload.platformRole;
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
  }
  if (payload?.isActive !== undefined && Boolean(payload.isActive) !== user.isActive) {
    if (isSelf) throw new ApiError(400, 'You cannot deactivate your own account.');
    user.isActive = Boolean(payload.isActive);
    if (!user.isActive) user.tokenVersion = Number(user.tokenVersion || 0) + 1;
  }
  const isOwner = platformRoleOf(user) === 'owner' && user.isActive;
  if (wasOwner && !isOwner && (await activeOwnersExcept(user._id)) === 0) {
    throw new ApiError(400, 'The platform needs at least one active owner.');
  }
  await user.save();
  return { success: true, data: user.toSafeJSON() };
});

export default {
  getStats, listTenants, createTenant, updateTenant,
  listTenantUsers, resetTenantUserPassword, signOutTenant, listPasswordRequests,
  listStaff, createStaff, updateStaff,
};
