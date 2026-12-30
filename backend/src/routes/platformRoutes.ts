import express from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { protect, requirePlatformAdmin } from '../middleware/auth.js';
import { requirePlatformPermission as allow } from '../middleware/permissions.js';
import { listAudit, exportAuditCsv } from '../services/auditService.js';
import * as service from '../services/platformService.js';
import Tenant from '../models/Tenant.js';
import ApiError from '../utils/ApiError.js';
import mongoose from 'mongoose';
import { runUnscoped } from '../tenancy/context.js';
import { connectionRouter } from './connectionRoutes.js';

// Operator console across all workshops. Platform staff only; each route
// also needs the matching permission of the staff member's platform role.
const router = express.Router();

router.use(protect, requirePlatformAdmin);

router.get('/stats', allow('platform.workshops.view'), asyncHandler(async (_req, res) => {
  res.json(await service.getStats());
}));

// --- Workshops ---
router.get('/tenants', allow('platform.workshops.view'), asyncHandler(async (req, res) => {
  res.json(await service.listTenants(req.query));
}));

router.post('/tenants', allow('platform.workshops.edit'), asyncHandler(async (req, res) => {
  res.status(201).json(await service.createTenant(req.body));
}));

router.patch('/tenants/:id', allow('platform.workshops.edit'), asyncHandler(async (req, res) => {
  res.json(await service.updateTenant(req.params, req.body, req.user));
}));

// --- People in a workshop ---
router.get('/tenants/:id/users', allow('platform.workshops.view'), asyncHandler(async (req, res) => {
  res.json(await service.listTenantUsers(req.params));
}));

router.post('/tenants/:id/users/:userId/reset-password', allow('platform.users.edit'), asyncHandler(async (req, res) => {
  res.json(await service.resetTenantUserPassword(req.params, req.body, req.user));
}));

router.post('/tenants/:id/sign-out', allow('platform.users.edit'), asyncHandler(async (req, res) => {
  res.json(await service.signOutTenant(req.params));
}));

router.get('/password-requests', allow('platform.users.edit'), asyncHandler(async (_req, res) => {
  res.json(await service.listPasswordRequests());
}));

// --- Platform staff ---
router.get('/staff', allow('platform.workshops.view'), asyncHandler(async (_req, res) => {
  res.json(await service.listStaff());
}));

router.post('/staff', allow('platform.staff.edit'), asyncHandler(async (req, res) => {
  res.status(201).json(await service.createStaff(req.body, req.user));
}));

router.patch('/staff/:id', allow('platform.staff.edit'), asyncHandler(async (req, res) => {
  res.json(await service.updateStaff(req.params, req.body, req.user));
}));

// --- A workshop's connections (bookings pulled from other apps) ---
router.use('/tenants/:tenantId/connections', connectionRouter({
  canView: allow('platform.workshops.view'),
  canEdit: allow('platform.workshops.edit'),
  tenantOf: async (req) => {
    const id = String(req.params.tenantId || '');
    if (!mongoose.isValidObjectId(id) || !(await runUnscoped(() => Tenant.exists({ _id: id })))) throw new ApiError(404, 'Workshop not found');
    return id;
  },
  returnPath: (_req, tenantId) => `/platform?connections=${tenantId}`,
}));

// --- Governance: audit log across every workshop ---
router.get('/audit', allow('platform.audit.view'), asyncHandler(async (req, res) => {
  res.json(await listAudit(req.query));
}));

router.get('/audit/export', allow('platform.audit.view'), asyncHandler(async (req, res) => {
  const csv = await exportAuditCsv(req.query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="platform-audit-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(`\uFEFF${csv}`);
}));

export default router;
