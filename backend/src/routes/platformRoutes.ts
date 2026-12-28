import express from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { protect, requirePlatformAdmin } from '../middleware/auth.js';
import * as service from '../services/platformService.js';

// Operator console across all workshops. Platform administrators only.
const router = express.Router();

router.use(protect, requirePlatformAdmin);

router.get('/stats', asyncHandler(async (_req, res) => {
  res.json(await service.getStats());
}));

router.get('/tenants', asyncHandler(async (req, res) => {
  res.json(await service.listTenants(req.query));
}));

router.post('/tenants', asyncHandler(async (req, res) => {
  res.status(201).json(await service.createTenant(req.body));
}));

router.patch('/tenants/:id', asyncHandler(async (req, res) => {
  res.json(await service.updateTenant(req.params, req.body, req.user));
}));

export default router;
