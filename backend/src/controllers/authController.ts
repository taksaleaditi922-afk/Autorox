import asyncHandler from '../utils/asyncHandler.js';
import * as service from '../services/authService.js';
import env from '../config/env.js';

const cookieOptions = () => ({
  httpOnly: true,
  secure: env.nodeEnv === 'production',
  sameSite: 'lax' as const,
});

const setRefreshCookie = (res, refreshToken: string) =>
  res.cookie('refreshToken', refreshToken, { ...cookieOptions(), maxAge: 7 * 24 * 60 * 60 * 1000 });

export const login = asyncHandler(async (req, res) => {
  const result = await service.login(req.body, req);
  const { refreshToken, ...response } = result;
  setRefreshCookie(res, refreshToken);
  res.json(response);
});

// Public: lets the login and signup pages know whether self-serve signup is open.
export const options = (req, res) => {
  res.json({
    success: true,
    data: {
      signupEnabled: env.saas.signupEnabled,
      productName: env.saas.productName,
      supportEmail: env.saas.supportEmail || '',
    },
  });
};

export const signup = asyncHandler(async (req, res) => {
  const result = await service.signup(req.body);
  const { refreshToken, ...response } = result;
  if (response.user) response.user = service.sessionUser(response.user, null);
  setRefreshCookie(res, refreshToken);
  res.status(201).json(response);
});

export const changePassword = asyncHandler(async (req, res) => {
  const result = await service.changePassword(req.body, req);
  res.json(result);
});

export const refreshToken = asyncHandler(async (req, res) => {
  const result = await service.refreshToken({ refreshToken: req.cookies?.refreshToken || req.body?.refreshToken });
  const { refreshToken, ...response } = result;
  setRefreshCookie(res, refreshToken);
  res.json(response);
});

export const logout = asyncHandler(async (req, res) => {
  const result = await service.logout(req.user, req);
  res.clearCookie('refreshToken', cookieOptions());
  res.json(result);
});

export const me = asyncHandler(async (req, res) => {
  const result = await service.me(req.user, req.tenant);
  res.json(result);
});

export const forgotPassword = asyncHandler(async (req, res) => {
  res.json(await service.forgotPassword(req.body, req));
});

export const resetPassword = asyncHandler(async (req, res) => {
  res.json(await service.resetPasswordWithToken(req.body, req));
});
