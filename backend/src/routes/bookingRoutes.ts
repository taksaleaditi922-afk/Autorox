import express from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { protect } from '../middleware/auth.js';
import { guardModule, requirePermission } from '../middleware/permissions.js';
import * as service from '../services/bookingService.js';

const router = express.Router();

// Online bookings (e.g. GoCarClinic orders), worked like tickets.
router.use(protect);
router.use(guardModule('bookings'));

router.get('/', asyncHandler(async (req, res) => {
  res.json(await service.listBookings(req.query));
}));

router.get('/summary', asyncHandler(async (_req, res) => {
  res.json(await service.bookingSummary());
}));

router.get('/:id', asyncHandler(async (req, res) => {
  res.json(await service.getBooking(req.params.id));
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  res.json(await service.updateBooking(req.params.id, req.body, req.user));
}));

// Turning a booking into a job card also needs permission to create job cards.
router.post('/:id/job-card', requirePermission('jobcards.edit'), asyncHandler(async (req, res) => {
  res.status(201).json(await service.convertBooking(req.params.id, req.body, req.user));
}));

export default router;
