import express from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { protect } from '../middleware/auth.js';
import { requirePermission } from '../middleware/permissions.js';
import * as service from '../services/userService.js';

const router = express.Router();

// Team management for the caller's own workshop.
router.use(protect);

router.get('/', requirePermission('team.view'), asyncHandler(async (_req, res) => {
  res.json(await service.listUsers());
}));

// Role permission matrix (RBAC): what each role may do in this workshop.
router.get('/permissions', requirePermission('team.view'), asyncHandler(async (req, res) => {
  res.json(await service.getRolePermissions(req.tenantId));
}));

router.put('/permissions', requirePermission('team.edit'), asyncHandler(async (req, res) => {
  res.json(await service.updateRolePermissions(req.tenantId, req.body));
}));

router.post('/', requirePermission('team.edit'), asyncHandler(async (req, res) => {
  res.status(201).json(await service.createUser(req.body));
}));

router.put('/:id', requirePermission('team.edit'), asyncHandler(async (req, res) => {
  res.json(await service.updateUser(req.params, req.body, req.user));
}));

router.post('/:id/reset-password', requirePermission('team.edit'), asyncHandler(async (req, res) => {
  res.json(await service.resetPassword(req.params, req.body));
}));

router.post('/:id/sign-out', requirePermission('team.edit'), asyncHandler(async (req, res) => {
  res.json(await service.signOutEverywhere(req.params));
}));

export default router;
