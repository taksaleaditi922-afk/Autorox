import express from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import rateLimit from '../middleware/rateLimit.js';
import * as sync from '../services/bookingSyncService.js';

type Middleware = (req: any, res: any, next: any) => void;

/**
 * Routes for managing a workshop's connections. Mounted twice:
 *   /api/integrations/connections                 workshop admins (their own workshop)
 *   /api/platform/tenants/:tenantId/connections   platform staff (any workshop)
 */
export function connectionRouter(options: {
  canView: Middleware;
  canEdit: Middleware;
  tenantOf: (req: any) => Promise<string> | string;
  /** Where WooCommerce sends the store owner back after approving. */
  returnPath: (req: any, tenantId: string) => string;
}) {
  const router = express.Router({ mergeParams: true });
  const tryLimit = rateLimit({ name: 'connection-try', windowMs: 60 * 1000, max: 30 });
  const tenant = (req: any) => Promise.resolve(options.tenantOf(req));

  router.get('/', options.canView, asyncHandler(async (req, res) => {
    res.json(await sync.listConnections(await tenant(req)));
  }));

  router.post('/', options.canEdit, asyncHandler(async (req, res) => {
    res.status(201).json(await sync.createConnection(await tenant(req), req.body, req));
  }));

  // Try settings before saving them.
  router.post('/preview', options.canEdit, tryLimit, asyncHandler(async (req, res) => {
    res.json(await sync.previewConnection(await tenant(req), req.body, req));
  }));

  router.get('/:id', options.canView, asyncHandler(async (req, res) => {
    res.json(await sync.getConnection(await tenant(req), req.params.id));
  }));

  router.put('/:id', options.canEdit, asyncHandler(async (req, res) => {
    res.json(await sync.updateConnection(await tenant(req), req.params.id, req.body, req));
  }));

  router.delete('/:id', options.canEdit, asyncHandler(async (req, res) => {
    res.json(await sync.removeConnection(await tenant(req), req.params.id, req));
  }));

  router.post('/:id/test', options.canEdit, tryLimit, asyncHandler(async (req, res) => {
    res.json(await sync.testConnection(await tenant(req), req.params.id, req));
  }));

  router.post('/:id/sync', options.canEdit, tryLimit, asyncHandler(async (req, res) => {
    res.json(await sync.syncOne(await tenant(req), req.params.id, req));
  }));

  router.post('/:id/authorize', options.canEdit, tryLimit, asyncHandler(async (req, res) => {
    const tenantId = await tenant(req);
    res.json(await sync.startAuthorize(tenantId, req.params.id, options.returnPath(req, tenantId), req));
  }));

  return router;
}
