import ApiError from './ApiError.js';
import { runInStore } from '../tenancy/context.js';

/**
 * Wraps async route handlers so rejected promises are forwarded
 * to the central error handler instead of crashing the process.
 *
 * When `protect` has run, the handler executes inside that request's workshop
 * context even if middleware in between (for example multer's stream
 * callbacks) lost Node's async context.
 */
const asyncHandler = (fn) => (req, res, next) => {
  runInStore(req.tenantStore, () => {
    Promise.resolve(fn(req, res, next)).catch(next);
  });
};

export const notFound = (req, res, next) => {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
};

export default asyncHandler;
