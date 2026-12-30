import express from 'express';
import expressValidator from 'express-validator';
import {
  getStockTransactions,
  getProductTransactions,
  createStockTransaction,
  addProductStock,
  reduceProductStock,
} from '../controllers/stockTransactionController.js';
import { protect } from '../middleware/auth.js';
import { requirePermission } from '../middleware/permissions.js';
import validate from '../middleware/validate.js';

const router = express.Router();
const { body, param } = expressValidator;

router.use(protect);
router.use(requirePermission('inventory.view'));

router.get('/', getStockTransactions);
router.post('/:productId/add', requirePermission('inventory.stock', 'inventory.edit'), param('productId').isMongoId(), body('quantity').isFloat({ gt: 0 }), validate, addProductStock);
router.post('/:productId/reduce', requirePermission('inventory.stock', 'inventory.edit'), param('productId').isMongoId(), body('quantity').isFloat({ gt: 0 }), body('reason').isIn(['sale', 'damage', 'return', 'correction']), validate, reduceProductStock);
router.get('/:productId', param('productId').isMongoId(), validate, getProductTransactions);
router.post(
  '/',
  requirePermission('inventory.stock', 'inventory.edit'),
  [
    body('productId').isMongoId().withMessage('Invalid product id'),
    body('transactionType').notEmpty().withMessage('Transaction type is required'),
    body('quantity').isNumeric().withMessage('Quantity must be a number'),
  ],
  validate,
  createStockTransaction
);

export default router;
