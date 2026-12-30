import express from 'express';
import { jobCardReport } from '../controllers/reportController.js';
import { protect } from '../middleware/auth.js';
import { guardModule } from '../middleware/permissions.js';

const router = express.Router();

router.use(protect);
router.use(guardModule('reports'));

router.get('/jobcards', jobCardReport);

export default router;