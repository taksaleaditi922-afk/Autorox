import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Tenant from '../models/Tenant.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';
import env from '../config/env.js';
import { runUnscoped, runWithTenant, currentStore } from '../tenancy/context.js';
import { accessLevel } from '../tenancy/plans.js';
import { tenantIdOf } from '../tenancy/plugin.js';

export const signTokens = (user) => {
  const tid = tenantIdOf(user) || undefined;
  const tv = Number(user.tokenVersion || 0);
  const payload = { sub: user._id.toString(), role: user.role, tid, tv };
  const accessToken = jwt.sign(payload, env.jwtSecret, {
    expiresIn: env.jwtAccessExpires as jwt.SignOptions['expiresIn'],
  });
  const refreshToken = jwt.sign({ sub: user._id.toString(), tid, tv, type: 'refresh' }, env.jwtRefreshSecret, {
    expiresIn: env.jwtRefreshExpires as jwt.SignOptions['expiresIn'],
  });
  return { accessToken, refreshToken };
};

/** An ApiError carrying a machine-readable code the frontend can react to. */
export const codedError = (status: number, message: string, code: string) =>
  Object.assign(new ApiError(status, message), { code });

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Load a user and their workshop for a token, across workshops (the token
 * proves which workshop it belongs to). Throws 401/403 for unusable accounts.
 */
export const loadAccount = async (decoded: jwt.JwtPayload) => {
  const { user, tenant } = await runUnscoped(async () => {
    const found = await User.findById(decoded.sub);
    const workshopId = tenantIdOf(found);
    const workshop = workshopId ? await Tenant.findById(workshopId) : null;
    return { user: found, tenant: workshop };
  });
  if (!user || !user.isActive) {
    throw new ApiError(401, 'Not authorized, user not found or deactivated');
  }
  if (decoded.tid && tenantIdOf(user) !== String(decoded.tid)) {
    throw new ApiError(401, 'Not authorized, session belongs to another workshop');
  }
  if (Number(decoded.tv || 0) !== Number(user.tokenVersion || 0)) {
    throw new ApiError(401, 'Session ended because the password was changed. Sign in again.');
  }
  if (!tenant) {
    throw new ApiError(401, 'Not authorized, workshop not found');
  }
  return { user, tenant };
};

/** Verify access token; attach req.user / req.tenant and enter the workshop context. */
export const protect = asyncHandler(async (req, res, next) => {
  let token;
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7);
  }
  if (!token) {
    throw new ApiError(401, 'Not authorized, no token provided');
  }
  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtSecret);
  } catch (err) {
    throw new ApiError(401, 'Not authorized, invalid or expired token');
  }
  if (!decoded || typeof decoded === 'string') {
    throw new ApiError(401, 'Not authorized, invalid token');
  }

  const { user, tenant } = await loadAccount(decoded);

  // A temporary password from an admin must be replaced before anything else.
  if (user.mustChangePassword && !String(req.originalUrl || '').startsWith('/api/auth/')) {
    throw codedError(403, 'Set a new password to continue.', 'PASSWORD_CHANGE_REQUIRED');
  }

  // Subscription gate. Platform operators keep access so they can fix accounts.
  const access = accessLevel(tenant);
  req.access = access;
  if (!user.isPlatformAdmin) {
    if (access === 'blocked') {
      throw codedError(403, 'This workshop account is suspended. Contact support.', 'TENANT_SUSPENDED');
    }
    if (access === 'read_only' && !READ_METHODS.has(req.method)) {
      throw codedError(402, 'Your trial or subscription has ended. Your data is safe and readable; renew to make changes.', 'SUBSCRIPTION_INACTIVE');
    }
  }

  req.user = user;
  req.tenant = tenant;
  req.tenantId = String(tenant._id);
  runWithTenant(req.tenantId, () => {
    // Remember the store so handlers can re-enter it if a library (multer,
    // stream callbacks) drops the async context before they run.
    req.tenantStore = currentStore();
    next();
  });
});

/** Verify a refresh token string, returns payload */
export const verifyRefreshToken = (token) =>
  new Promise<jwt.JwtPayload>((resolve, reject) => {
    jwt.verify(token, env.jwtRefreshSecret, (err, decoded) => {
      if (err || !decoded || typeof decoded === 'string' || decoded.type !== 'refresh') {
        reject(new ApiError(401, 'Invalid refresh token'));
      } else {
        resolve(decoded);
      }
    });
  });

/** Role-based access control. Allow listed roles (or all when empty). */
export const authorize =
  (...allowedRoles) =>
  (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Not authorized'));
    }
    if (allowedRoles.length && !allowedRoles.includes(req.user.role)) {
      return next(
        new ApiError(403, `Role '${req.user.role}' is not permitted to perform this action`)
      );
    }
    return next();
  };

/** Platform console only. Use after `protect`. */
export const requirePlatformAdmin = (req, res, next) => {
  if (!req.user?.isPlatformAdmin) {
    return next(new ApiError(403, 'Platform administrators only'));
  }
  return next();
};
