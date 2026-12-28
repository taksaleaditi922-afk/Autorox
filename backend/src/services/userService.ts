// ---------------------------------------------------------------------------
// Team management inside one workshop. Every query here is limited to the
// caller's workshop by the tenant plugin.
// ---------------------------------------------------------------------------

import mongoose from 'mongoose';
import User, { ROLES } from '../models/User.js';
import Advisor from '../models/Advisor.js';
import ApiError from '../utils/ApiError.js';
import { runUnscoped } from '../tenancy/context.js';
import { assertWithinLimit } from './tenantService.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function validAdvisor(advisorId: unknown) {
  if (advisorId == null || advisorId === '') return null;
  if (!mongoose.isValidObjectId(advisorId)) throw new ApiError(400, 'Invalid advisor');
  // Scoped lookup: an advisor from another workshop is simply not found.
  const advisor = await Advisor.findById(advisorId).select('_id');
  if (!advisor) throw new ApiError(400, 'Advisor not found in this workshop');
  return advisor._id;
}

async function otherActiveAdmins(excludeId: unknown) {
  return User.countDocuments({ _id: { $ne: excludeId }, role: 'Admin', isActive: true });
}

// GET /api/users
export const listUsers = async (): Promise<any> => {
  const users = await User.find().sort({ createdAt: 1 });
  return { success: true, data: users.map((u) => u.toSafeJSON()) };
};

// POST /api/users
export const createUser = async (payload: any): Promise<any> => {
  const name = String(payload?.name || '').trim();
  const email = String(payload?.email || '').trim().toLowerCase();
  const password = String(payload?.password || '');
  const role = payload?.role || 'Service Advisor';

  if (!name) throw new ApiError(400, 'Name is required');
  if (!EMAIL_REGEX.test(email)) throw new ApiError(400, 'A valid email is required');
  if (password.length < 8) throw new ApiError(400, 'Password must be at least 8 characters');
  if (!ROLES.includes(role)) throw new ApiError(400, `Role must be one of: ${ROLES.join(', ')}`);

  // Emails are the login, so they must be free across the whole platform.
  if (await runUnscoped(() => User.exists({ email }))) {
    throw new ApiError(409, 'This email is already registered. Use a different email.');
  }
  await assertWithinLimit('users');

  const user = await User.create({
    name,
    email,
    password,
    role,
    advisorId: await validAdvisor(payload?.advisorId),
    isActive: true,
  });
  return { success: true, data: user.toSafeJSON() };
};

// PUT /api/users/:id
export const updateUser = async (routeParams: any, payload: any, actor: any): Promise<any> => {
  if (!mongoose.isValidObjectId(routeParams.id)) throw new ApiError(400, 'Invalid user id');
  const user = await User.findById(routeParams.id);
  if (!user) throw new ApiError(404, 'User not found');
  const isSelf = String(user._id) === String(actor?._id);

  if (payload?.name !== undefined) user.name = String(payload.name).trim();
  if (payload?.advisorId !== undefined) user.advisorId = await validAdvisor(payload.advisorId);

  if (payload?.role !== undefined && payload.role !== user.role) {
    if (!ROLES.includes(payload.role)) throw new ApiError(400, `Role must be one of: ${ROLES.join(', ')}`);
    if (user.role === 'Admin' && (await otherActiveAdmins(user._id)) === 0) {
      throw new ApiError(400, 'The workshop needs at least one active Admin.');
    }
    if (isSelf) throw new ApiError(400, 'You cannot change your own role.');
    user.role = payload.role;
  }

  if (payload?.isActive !== undefined && Boolean(payload.isActive) !== user.isActive) {
    const activate = Boolean(payload.isActive);
    if (!activate) {
      if (isSelf) throw new ApiError(400, 'You cannot deactivate your own account.');
      if (user.role === 'Admin' && (await otherActiveAdmins(user._id)) === 0) {
        throw new ApiError(400, 'The workshop needs at least one active Admin.');
      }
      // End the deactivated user's sessions.
      user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    } else {
      await assertWithinLimit('users');
    }
    user.isActive = activate;
  }

  await user.save();
  return { success: true, data: user.toSafeJSON() };
};

// POST /api/users/:id/reset-password
export const resetPassword = async (routeParams: any, payload: any): Promise<any> => {
  if (!mongoose.isValidObjectId(routeParams.id)) throw new ApiError(400, 'Invalid user id');
  const password = String(payload?.password || '');
  if (password.length < 8) throw new ApiError(400, 'Password must be at least 8 characters');
  const user = await User.findById(routeParams.id);
  if (!user) throw new ApiError(404, 'User not found');
  user.password = password;
  user.tokenVersion = Number(user.tokenVersion || 0) + 1;
  await user.save();
  return { success: true, message: 'Password reset. The user must sign in again.' };
};

export default { listUsers, createUser, updateUser, resetPassword };
