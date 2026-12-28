import express from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { protect } from '../middleware/auth.js';
import { getAccount } from '../services/tenantService.js';

// The signed-in workshop's own subscription: plan, limits, trial and usage.
const router = express.Router();

router.get('/', protect, asyncHandler(async (req, res) => {
  res.json(await getAccount(req.tenant));
}));

export default router;
