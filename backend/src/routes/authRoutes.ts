import express from 'express';
import { login, signup, options, changePassword, refreshToken, logout, me, forgotPassword, resetPassword } from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';
import rateLimit from '../middleware/rateLimit.js';

const router = express.Router();

// Brute-force protection on the endpoints that accept passwords.
const loginLimit = rateLimit({ name: 'login', windowMs: 15 * 60 * 1000, max: 20 });
const signupLimit = rateLimit({ name: 'signup', windowMs: 60 * 60 * 1000, max: 10 });

router.get('/options', options);
router.post('/login', loginLimit, login);
router.post('/signup', signupLimit, signup);
router.post('/change-password', loginLimit, changePassword);
const resetLimit = rateLimit({ name: 'password-reset', windowMs: 60 * 60 * 1000, max: 10 });
router.post('/forgot-password', resetLimit, forgotPassword);
router.post('/reset-password', resetLimit, resetPassword);
router.post('/refresh-token', refreshToken);
router.post('/logout', protect, logout);
router.get('/me', protect, me);

export default router;
