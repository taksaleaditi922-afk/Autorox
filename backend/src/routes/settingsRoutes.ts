import express from 'express';
import expressValidator from 'express-validator';
import {
  getSettings,
  updateSettings,
  getServiceTypes,
  createServiceType,
  deleteServiceType,
} from '../controllers/settingsController.js';
import { protect } from '../middleware/auth.js';
import { requirePermission } from '../middleware/permissions.js';
import validate from '../middleware/validate.js';

const router = express.Router();
const { body, param } = expressValidator;

router.use(protect);

router.get('/', getSettings);
router.put(
  '/',
  requirePermission('settings.edit'),
  updateSettings
);

router.get('/service-types', getServiceTypes);
router.post(
  '/service-types',
  requirePermission('settings.serviceTypes', 'settings.edit'),
  [body('name').notEmpty().withMessage('Service type name is required')],
  validate,
  createServiceType
);
router.delete('/service-types/:id', requirePermission('settings.edit'), param('id').isMongoId(), validate, deleteServiceType);

export default router;