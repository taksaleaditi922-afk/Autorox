import express from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { protect } from '../middleware/auth.js';
import { requirePermission } from '../middleware/permissions.js';
import rateLimit from '../middleware/rateLimit.js';
import * as service from '../services/bookingService.js';
import * as sync from '../services/bookingSyncService.js';
import { connectionRouter } from './connectionRoutes.js';

const router = express.Router();

// --- Connected systems sending data in, authenticated by a workshop API key ---
const integrationLimit = rateLimit({ name: 'integration', windowMs: 60 * 1000, max: 300 });

router.post('/bookings', integrationLimit, asyncHandler(async (req, res) => {
  const header = String(req.headers.authorization || '');
  const raw = header.startsWith('Bearer ') ? header.slice(7) : String(req.headers['x-api-key'] || '');
  const auth = await service.authenticateApiKey(raw);
  const result = await service.ingestBooking(req.body, auth, req);
  res.status(result.data.created ? 201 : 200).json(result);
}));

// --- Workshop admins managing the keys ---
router.get('/keys', protect, requirePermission('settings.edit'), asyncHandler(async (req, res) => {
  res.json(await service.listApiKeys(req.tenantId));
}));

router.post('/keys', protect, requirePermission('settings.edit'), asyncHandler(async (req, res) => {
  res.status(201).json(await service.createApiKey(req.tenantId, req.user, req.body));
}));

router.delete('/keys/:id', protect, requirePermission('settings.edit'), asyncHandler(async (req, res) => {
  res.json(await service.revokeApiKey(req.tenantId, req.params.id));
}));

// --- Other apps GarageBabu pulls bookings from (WooCommerce / GoCarClinic, booking feed, REST) ---
router.use('/connections', protect, connectionRouter({
  canView: requirePermission('settings.view'),
  canEdit: requirePermission('settings.edit'),
  tenantOf: (req) => String(req.tenantId),
  returnPath: () => '/settings?tab=integrations',
}));

// WooCommerce sends the read-only key it approved here, server to server.
const callbackLimit = rateLimit({ name: 'woo-callback', windowMs: 60 * 1000, max: 30 });
router.post('/woocommerce/callback', callbackLimit, asyncHandler(async (req, res) => {
  res.json(await sync.completeAuthorize(req.body, req));
}));

// Pull now. The Bookings page calls this when it opens (skipped if a sync ran
// in the last 5 minutes); "Sync now" passes force (at most every 30 seconds).
const syncLimit = rateLimit({ name: 'booking-sync', windowMs: 60 * 1000, max: 20 });
router.post('/sync', protect, requirePermission('bookings.view'), syncLimit, asyncHandler(async (req, res) => {
  const force = req.body?.force === true;
  res.json(await sync.syncWorkshop(req.tenantId, { trigger: force ? 'manual' : 'page', minIntervalMs: force ? 30 * 1000 : 5 * 60 * 1000, req }));
}));

export default router;
