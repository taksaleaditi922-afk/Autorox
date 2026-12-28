import express from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { protect, authorize } from '../middleware/auth.js';
import * as service from '../services/userService.js';

// Team management for the signed-in user's workshop.
const router = express.Router();

router.use(protect);

router.get('/', authorize('Admin', 'Service Manager'), asyncHandler(async (_req, res) => {
  res.json(await service.listUsers());
}));

router.post('/', authorize('Admin'), asyncHandler(async (req, res) => {
  res.status(201).json(await service.createUser(req.body));
}));

router.put('/:id', authorize('Admin'), asyncHandler(async (req, res) => {
  res.json(await service.updateUser(req.params, req.body, req.user));
}));

router.post('/:id/reset-password', authorize('Admin'), asyncHandler(async (req, res) => {
  res.json(await service.resetPassword(req.params, req.body));
}));

export default router;
