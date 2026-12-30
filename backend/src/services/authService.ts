import User from '../models/User.js';
import Tenant from '../models/Tenant.js';
import ApiError from '../utils/ApiError.js';
import { signTokens, verifyRefreshToken, loadAccount } from '../middleware/auth.js';
import { runUnscoped } from '../tenancy/context.js';
import { tenantIdOf } from '../tenancy/plugin.js';
import * as tenantService from './tenantService.js';
import crypto from 'node:crypto';
import env from '../config/env.js';
import { permissionsFor, platformPermissionsFor } from '../config/permissions.js';
import { auditEvent } from './auditService.js';
import { sendMail, mailEnabled } from './mailer.js';

/** The signed-in user as the web app sees it, with what they are allowed to do. */
export function sessionUser(user: any, tenant: any) {
  const safe = user?.toSafeJSON ? user.toSafeJSON() : user;
  return { ...safe, permissions: permissionsFor(safe, tenant), platformPermissions: platformPermissionsFor(safe) };
}

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

// Users log in by email, which is unique across the platform, so these lookups
// run unscoped; the token they receive then pins every request to one workshop.

// POST /api/auth/login
export const login = async (payload: any, req?: any): Promise<any> => {
  const { email, password } = payload;
  if (!email || !password) {
    throw new ApiError(400, 'Email and password are required');
  }
  const typedEmail = String(email).toLowerCase().trim();
  const failed = (user: any, reason: string) =>
    auditEvent(req, {
      action: 'auth.login_failed',
      summary: `Sign-in failed for ${typedEmail.slice(0, 120)} (${reason})`,
      outcome: 'denied',
      tenantId: user ? tenantIdOf(user) : null,
      actor: { kind: user ? 'user' : 'anonymous', userId: user?._id || null, name: user?.name || '', email: typedEmail.slice(0, 120), role: user?.role || '' },
    });
  return runUnscoped(async () => {
    const user = await User.findOne({ email: typedEmail }).select('+password');
    if (!user) {
      await failed(null, 'unknown email');
      throw new ApiError(401, 'Invalid email or password');
    }
    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      await failed(user, 'wrong password');
      throw new ApiError(401, 'Invalid email or password');
    }
    if (!user.isActive) {
      await failed(user, 'account deactivated');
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
    await auditEvent(req, { action: 'auth.login', summary: `Signed in`, tenantId: tenant._id, user });

    const { accessToken, refreshToken } = signTokens(user);

    return {
      success: true,
      accessToken,
      refreshToken,
      user: sessionUser(user, tenant),
      tenant: tenant.toSafeJSON(),
    };
  });
};

// POST /api/auth/signup
export const signup = async (payload: any): Promise<any> => tenantService.signup(payload);

// POST /api/auth/change-password
export const changePassword = async (payload: any, req?: any): Promise<any> => {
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

    if (String(newPassword) === String(currentPassword)) {
      throw new ApiError(400, 'Choose a new password that is different from the current one');
    }
    user.password = newPassword;
    user.mustChangePassword = false;
    user.passwordResetRequestedAt = null;
    // Sign out every other session that still holds an old token.
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    await user.save();
    await auditEvent(req, { action: 'auth.password_changed', summary: 'Changed own password', tenantId: tenantIdOf(user), user });
    return { success: true, message: 'Password changed successfully' };
  });
};

// POST /api/auth/forgot-password
// Always answers the same way, so it cannot be used to find out who has an account.
export const forgotPassword = async (payload: any, req?: any): Promise<any> => {
  const email = String(payload?.email || '').toLowerCase().trim();
  const answer = {
    success: true,
    message: 'If that email has an account, we have sent a reset link to it and told your workshop admin. The link works for 30 minutes.',
  };
  if (!email || email.length > 200) throw new ApiError(400, 'Enter the email you sign in with');

  await runUnscoped(async () => {
    const user: any = await User.findOne({ email });
    if (!user || !user.isActive) {
      await auditEvent(req, {
        action: 'auth.password_reset_requested',
        summary: `Password reset asked for ${email.slice(0, 120)} (no active account)`,
        outcome: 'failed',
        actor: { kind: 'anonymous', email: email.slice(0, 120) },
      });
      return;
    }
    const token = crypto.randomBytes(32).toString('base64url');
    user.passwordResetTokenHash = hashToken(token);
    user.passwordResetExpires = new Date(Date.now() + 30 * 60 * 1000);
    user.passwordResetRequestedAt = new Date();
    await user.save({ validateBeforeSave: false });

    let emailed = false;
    if (mailEnabled()) {
      const link = `${env.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
      const result = await sendMail({
        to: user.email,
        subject: `Reset your ${env.saas.productName} password`,
        text: [
          `Hello ${user.name || ''},`.trim(),
          '',
          `Someone (hopefully you) asked to reset the password for ${user.email} on ${env.saas.productName}.`,
          '',
          `Open this link within 30 minutes to choose a new password:`,
          link,
          '',
          `If you did not ask for this, ignore this email; your password stays the same.`,
        ].join('\n'),
      });
      emailed = result.sent;
      if (!result.sent) console.error('[auth] reset email not sent:', result.reason);
    }
    await auditEvent(req, {
      action: 'auth.password_reset_requested',
      summary: emailed ? 'Asked for a password reset (link emailed)' : 'Asked for a password reset (waiting for an admin)',
      tenantId: tenantIdOf(user),
      user,
    });
  });
  return answer;
};

// POST /api/auth/reset-password  { token, password }
export const resetPasswordWithToken = async (payload: any, req?: any): Promise<any> => {
  const token = String(payload?.token || '');
  const password = String(payload?.password || '');
  if (!token) throw new ApiError(400, 'This reset link is incomplete. Ask for a new one.');
  if (password.length < 8) throw new ApiError(400, 'Password must be at least 8 characters');
  return runUnscoped(async () => {
    const user: any = await User.findOne({ passwordResetTokenHash: hashToken(token) }).select('+passwordResetTokenHash +passwordResetExpires');
    if (!user || !user.passwordResetExpires || user.passwordResetExpires.getTime() < Date.now() || !user.isActive) {
      throw new ApiError(400, 'This reset link has expired or was already used. Ask for a new one.');
    }
    user.password = password;
    user.passwordResetTokenHash = null;
    user.passwordResetExpires = null;
    user.passwordResetRequestedAt = null;
    user.mustChangePassword = false;
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    await user.save();
    await auditEvent(req, { action: 'auth.password_reset', summary: 'Reset password with an emailed link', tenantId: tenantIdOf(user), user });
    return { success: true, message: 'Password updated. Sign in with your new password.' };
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
    user: sessionUser(user, tenant),
    tenant: tenant.toSafeJSON(),
  };
};

// POST /api/auth/logout
export const logout = async (actor?: any, req?: any): Promise<any> => {
  if (actor) await auditEvent(req, { action: 'auth.logout', summary: 'Signed out', tenantId: tenantIdOf(actor), user: actor });

  return { success: true, message: 'Logged out successfully' };
};

// GET /api/auth/me
export const me = async (actor: any, tenant?: any): Promise<any> => {
  return { success: true, user: sessionUser(actor, tenant), tenant: tenant?.toSafeJSON ? tenant.toSafeJSON() : null };
};
