import express from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { protect } from '../middleware/auth.js';
import { requirePermission } from '../middleware/permissions.js';
import { listAudit, exportAuditCsv } from '../services/auditService.js';

const router = express.Router();

// The workshop's own audit trail. Always limited to the caller's workshop.
router.use(protect, requirePermission('audit.view'));

router.get('/', asyncHandler(async (req, res) => {
  res.json(await listAudit(req.query, { tenantId: req.tenantId }));
}));

router.get('/export', asyncHandler(async (req, res) => {
  const csv = await exportAuditCsv(req.query, { tenantId: req.tenantId });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="audit-log-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(`\uFEFF${csv}`);
}));

export default router;
