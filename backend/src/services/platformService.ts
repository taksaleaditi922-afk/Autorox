// ---------------------------------------------------------------------------
// Platform console: the operator's view across every workshop.
// Everything here runs unscoped and is mounted behind requirePlatformAdmin.
// ---------------------------------------------------------------------------

import mongoose from 'mongoose';
import Tenant from '../models/Tenant.js';
import User from '../models/User.js';
import JobCard from '../models/JobCard.js';
import ApiError from '../utils/ApiError.js';
import { runUnscoped } from '../tenancy/context.js';
import { PLAN_IDS, TENANT_STATUSES } from '../tenancy/plans.js';
import { createWorkshop } from './tenantService.js';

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
  const [byStatus, tenants, users, jobCards30d, newTenants30d] = await Promise.all([
    Tenant.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Tenant.countDocuments(),
    User.countDocuments({ isActive: true }),
    JobCard.countDocuments({ createdAt: { $gte: since } }),
    Tenant.countDocuments({ createdAt: { $gte: since } }),
  ]);
  return {
    success: true,
    data: {
      tenants,
      users,
      jobCards30d,
      newTenants30d,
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
  const [users, jobs] = await Promise.all([
    countsByTenant(User, ids, { isActive: true }),
    countsByTenant(JobCard, ids),
  ]);

  return {
    success: true,
    data: rows.map((t) => ({
      ...t.toSafeJSON(),
      contact: t.contact,
      city: t.city,
      notes: t.notes,
      suspendedReason: t.suspendedReason,
      usage: {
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

export default { getStats, listTenants, createTenant, updateTenant };
