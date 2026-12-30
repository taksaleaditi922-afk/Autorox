import ApiError from '../utils/ApiError.js';
import { PERMISSION_MODULES, permissionsFor, platformPermissionsFor } from '../config/permissions.js';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const label = (key: string) => {
  const [moduleKey, actionKey] = key.split('.');
  const module = PERMISSION_MODULES.find((m) => m.key === moduleKey);
  const action = module?.actions.find((a) => a.key === actionKey);
  return module && action ? `${module.label}: ${action.label.toLowerCase()}` : key;
};

/** Permissions of the signed-in user, cached on the request. Use after `protect`. */
export function requestPermissions(req): Set<string> {
  if (!req._permissions) req._permissions = new Set(permissionsFor(req.user, req.tenant));
  return req._permissions;
}

export const can = (req, key: string) => requestPermissions(req).has(key);

const denied = (req, key: string) =>
  Object.assign(new ApiError(403, `Your role (${req.user?.role || 'none'}) does not allow ${label(key)}. Ask your workshop admin.`), {
    code: 'PERMISSION_DENIED',
    permission: key,
  });

/** Require any one of the given permissions. Use after `protect`. */
export const requirePermission = (...keys: string[]) => (req, res, next) => {
  if (!req.user) return next(new ApiError(401, 'Not authorized'));
  if (keys.some((key) => can(req, key))) return next();
  return next(denied(req, keys[0]));
};

interface GuardOptions {
  /** Paths (relative to the router) any signed-in user may read, e.g. shared lookups. */
  openReads?: RegExp[];
  /** When the module has no delete permission, deletes need edit. */
  deleteAction?: string;
}

/**
 * Module-wide guard for a router, after `protect`: reads need `<module>.view`,
 * writes need `<module>.edit`, and deleting a whole record (DELETE /:id) needs
 * `<module>.delete`. Deleting a sub-item (a payment, a document) is an edit.
 */
export const guardModule = (module: string, options: GuardOptions = {}) => {
  const hasDelete = PERMISSION_MODULES.find((m) => m.key === module)?.actions.some((a) => a.key === 'delete');
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, 'Not authorized'));
    const path = req.path || '/';
    let key: string;
    if (READ_METHODS.has(req.method)) {
      if (options.openReads?.some((re) => re.test(path))) return next();
      key = `${module}.view`;
    } else if (req.method === 'DELETE' && /^\/[^/]+\/?$/.test(path)) {
      key = hasDelete ? `${module}.delete` : `${module}.${options.deleteAction || 'edit'}`;
    } else {
      key = `${module}.edit`;
    }
    return can(req, key) ? next() : next(denied(req, key));
  };
};

/** Platform console permission (owner, admin, support, viewer). Use after `protect`. */
export const requirePlatformPermission = (key: string) => (req, res, next) => {
  if (!req.user?.isPlatformAdmin) return next(new ApiError(403, 'Platform administrators only'));
  if (platformPermissionsFor(req.user).includes(key)) return next();
  return next(Object.assign(new ApiError(403, 'Your platform role does not allow this.'), { code: 'PERMISSION_DENIED', permission: key }));
};
