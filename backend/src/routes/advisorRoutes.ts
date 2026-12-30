import express from 'express';
import expressValidator from 'express-validator';
import {
  getAdvisors,
  getAdvisor,
  createAdvisor,
  updateAdvisor,
  toggleAdvisorStatus,
  getAdvisorWorkload,
  getAdvisorCustomers,
} from '../controllers/advisorController.js';
import { protect } from '../middleware/auth.js';
import { guardModule } from '../middleware/permissions.js';
import validate from '../middleware/validate.js';

const router = express.Router();
const { body, param } = expressValidator;

router.use(protect);
// Any signed-in user may read advisors (job cards pick one); changes need advisors.edit.
router.use(guardModule('advisors', { openReads: [/.*/] }));

router.get('/', getAdvisors);
router.post(
  '/',
    [body('name').notEmpty().withMessage('Advisor name is required')],
  validate,
  createAdvisor
);

router.get('/load', (req, res) => res.status(404).json({ success: false, error: 'Use /:id/workload' }));

router
  .route('/:id')
  .get(param('id').isMongoId(), validate, getAdvisor)
  .put(param('id').isMongoId(), validate, updateAdvisor);

router.patch(
  '/:id/status',
    param('id').isMongoId(),
  validate,
  toggleAdvisorStatus
);

router.get('/:id/workload', param('id').isMongoId(), validate, getAdvisorWorkload);
router.get('/:id/customers', param('id').isMongoId(), validate, getAdvisorCustomers);

export default router;