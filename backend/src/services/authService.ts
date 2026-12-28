import User from '../models/User.js';
import Tenant from '../models/Tenant.js';
import ApiError from '../utils/ApiError.js';
import { signTokens, verifyRefreshToken, loadAccount } from '../middleware/auth.js';
import { runUnscoped } from '../tenancy/context.js';
import { tenantIdOf } from '../tenancy/plugin.js';
import * as tenantService from './tenantService.js';

// Users log in by email, which is unique across the platform, so these lookups
// run unscoped; the token they receive then pins every request to one workshop.

// POST /api/auth/login
export const login = async (payload: any): Promise<any> => {
  const { email, password } = payload;
  if (!email || !password) {
    throw new ApiError(400, 'Email and password are required');
  }
  return runUnscoped(async () => {
    const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select('+password');
    if (!user) {
      throw new ApiError(401, 'Invalid email or password');
    }
    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      throw new ApiError(401, 'Invalid email or password');
    }
    if (!user.isActive) {
      throw new ApiError(403, 'Account is deactivated. Contact your workshop administrator.');
    }
    const tenant = await Tenant.findById(tenantIdOf(user));
    if (!tenant) {
      throw new ApiError(403, 'This account is not linked to a workshop. Contact support.');
    }
    if (tenant.status === 'suspended' && !user.isPlatformAdmin) {
      throw Object.assign(new ApiError(403, 'This workshop account is suspended. Contact support.'), { code: 'TENANT_SUSPENDED' });
    }
    user.lastLogin = new Date();
    await user.save({ validateBeforeSave: false });

    const { accessToken, refreshToken } = signTokens(user);

    return {
      success: true,
      accessToken,
      refreshToken,
      user: user.toSafeJSON(),
      tenant: tenant.toSafeJSON(),
    };
  });
};

// POST /api/auth/signup
export const signup = async (payload: any): Promise<any> => tenantService.signup(payload);

// POST /api/auth/change-password
export const changePassword = async (payload: any): Promise<any> => {
  const { email, currentPassword, newPassword } = payload;
  if (!email || !currentPassword || !newPassword) {
    throw new ApiError(400, 'Email, current password, and new password are required');
  }
  if (String(newPassword).length < 8) {
    throw new ApiError(400, 'New password must be at least 8 characters');
  }

  return runUnscoped(async () => {
    const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select('+password');
    if (!user || !user.isActive || !(await user.matchPassword(currentPassword))) {
      throw new ApiError(401, 'Invalid email or current password');
    }

    user.password = newPassword;
    // Sign out every other session that still holds an old token.
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    await user.save();
    return { success: true, message: 'Password changed successfully' };
  });
};

// POST /api/auth/refresh-token
export const refreshToken = async (payload: any): Promise<any> => {
  const token = payload.refreshToken;
  if (!token) {
    throw new ApiError(401, 'No refresh token provided');
  }
  const decoded = await verifyRefreshToken(token);
  const { user, tenant } = await loadAccount(decoded);
  if (tenant.status === 'suspended' && !user.isPlatformAdmin) {
    throw new ApiError(401, 'This workshop account is suspended.');
  }
  const tokens = signTokens(user);

  return {
    success: true,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    user: user.toSafeJSON(),
    tenant: tenant.toSafeJSON(),
  };
};

// POST /api/auth/logout
export const logout = async (): Promise<any> => {

  return { success: true, message: 'Logged out successfully' };
};

// GET /api/auth/me
export const me = async (actor: any, tenant?: any): Promise<any> => {
  return { success: true, user: actor.toSafeJSON(), tenant: tenant?.toSafeJSON ? tenant.toSafeJSON() : null };
};
