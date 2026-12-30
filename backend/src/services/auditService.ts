// ---------------------------------------------------------------------------
// Audit trail: records every change made through the API (automatically, from
// the request) plus explicit events such as sign-ins, password resets and
// bookings received from connected systems. Writing an entry never fails the
// request it describes.
// ---------------------------------------------------------------------------
import mongoose from 'mongoose';
import AuditLog from '../models/AuditLog.js';
import { runUnscoped } from '../tenancy/context.js';
import { platformRoleOf } from '../config/permissions.js';

const SECRET_KEY = /pass(word)?|token|secret|api[-_]?key|^key$|otp|authorization|cookie|hash|consumer|credential/i;
const MAX_STRING = 200;
const MAX_KEYS = 30;

/** A small, safe copy of request data for the log: no secrets, no big lists. */
export function sanitise(value: unknown, depth = 0): unknown {
  if (value == null) return value;
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    if (depth >= 2) return `[${value.length} item(s)]`;
    return value.length > 5 ? `[${value.length} item(s)]` : value.map((v) => sanitise(v, depth + 1));
  }
  if (typeof value === 'object') {
    if (depth >= 2) return '{…}';
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>).slice(0, MAX_KEYS)) {
      out[key] = SECRET_KEY.test(key) ? '[hidden]' : sanitise(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

const ENTITY: Record<string, string> = {
  jobcards: 'job card',
  estimates: 'estimate',
  sales: 'counter sale',
  customers: 'customer',
  vehicles: 'vehicle',
  advisors: 'advisor',
  products: 'inventory item',
  inventory: 'inventory',
  'stock-transactions': 'stock',
  'part-orders': 'part order',
  settings: 'settings',
  users: 'team member',
  platform: 'platform',
  bookings: 'online booking',
  integrations: 'integration',
  account: 'account',
  auth: 'account',
  audit: 'audit log',
};
const VERB: Record<string, string> = { POST: 'Created', PUT: 'Updated', PATCH: 'Updated', DELETE: 'Deleted' };
const OBJECT_ID = /^[a-f\d]{24}$/i;

/** Work out module, action, summary and target from an API request. */
export function describeRequest(method: string, originalUrl: string, refLabel = '') {
  const path = String(originalUrl || '').split('?')[0];
  const parts = path.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const module = parts[0] || '';
  const entity = ENTITY[module] || module;
  const id = parts.find((p) => OBJECT_ID.test(p)) || '';
  const rest = parts.slice(1).filter((p) => !OBJECT_ID.test(p));
  const sub = rest.join(' ').replace(/-/g, ' ');
  const verb = VERB[method] || method;
  const action = `${module}.${rest.length ? rest.join('.').replace(/-/g, '_') : verb.toLowerCase()}`;
  const ref = refLabel ? ` ${refLabel}` : '';
  const summary = sub ? `${entity}${ref}: ${sub}` : `${verb} ${entity}${ref}`;
  return { module, action, summary: summary.charAt(0).toUpperCase() + summary.slice(1), target: { type: entity, id, label: refLabel } };
}

function actorOf(user: any) {
  if (!user) return { kind: 'anonymous', userId: null, name: '', email: '', role: '' };
  return {
    kind: 'user',
    userId: user._id || null,
    name: user.name || user.username || '',
    email: user.email || '',
    role: user.isPlatformAdmin ? `platform ${platformRoleOf(user)}` : user.role || '',
  };
}

const clientIp = (req: any) => String(req?.ip || req?.socket?.remoteAddress || '').replace(/^::ffff:/, '');

/** Insert an entry without ever throwing. */
export async function recordAudit(entry: Record<string, any>) {
  try {
    await runUnscoped(() => AuditLog.create({ ...entry, at: entry.at || new Date() }));
  } catch (err: any) {
    console.error('[audit] could not record entry:', err?.message || err);
  }
}

/** Explicit event, e.g. a sign-in. */
export function auditEvent(req: any, event: {
  action: string;
  summary: string;
  scope?: 'workshop' | 'platform' | 'auth' | 'integration';
  tenantId?: unknown;
  user?: any;
  actor?: Record<string, any>;
  outcome?: 'success' | 'denied' | 'failed';
  target?: { type?: string; id?: string; label?: string };
  details?: unknown;
}) {
  return recordAudit({
    tenantId: event.tenantId && mongoose.isValidObjectId(event.tenantId) ? event.tenantId : null,
    scope: event.scope || 'auth',
    actor: event.actor || actorOf(event.user),
    action: event.action,
    module: event.action.split('.')[0],
    summary: event.summary,
    outcome: event.outcome || 'success',
    method: req?.method || '',
    path: String(req?.originalUrl || '').split('?')[0],
    target: event.target || {},
    details: event.details === undefined ? null : sanitise(event.details),
    ip: clientIp(req),
    userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 200),
  });
}

// Requests that are logged explicitly elsewhere, or are too noisy to keep.
const SKIP = [/^\/api\/auth\//, /^\/api\/public\//, /^\/api\/integrations\/bookings/, /^\/api\/integrations\/sync/, /^\/api\/integrations\/woocommerce\//, /^\/api\/health/];
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const refOf = (body: any) => {
  const data = body?.data && typeof body.data === 'object' ? body.data : null;
  if (!data) return '';
  return String(
    data.jobCardNumber || data.billNumber || data.estimateNumber || data.productName || data.number || data.name || data.email || ''
  ).slice(0, 120);
};

/**
 * Express middleware: after a change request finishes, record who did it.
 * Successful changes and refused ones (401/403) are kept; validation errors are not.
 * A route that records its own entry sets res.locals.auditHandled.
 */
export function auditTrail(req: any, res: any, next: any) {
  if (!MUTATING.has(req.method) || !String(req.originalUrl || '').startsWith('/api/') || SKIP.some((re) => re.test(req.originalUrl))) {
    return next();
  }
  const json = res.json.bind(res);
  res.json = (body: any) => {
    res.locals.auditRef = refOf(body);
    return json(body);
  };
  res.on('finish', () => {
    const status = res.statusCode;
    const outcome = status < 400 ? 'success' : status === 401 || status === 403 ? 'denied' : null;
    if (!outcome) return;
    if (!req.user && outcome === 'success') return;
    // The route recorded its own, clearer entry (or the call changes nothing worth keeping).
    if (outcome === 'success' && res.locals.auditHandled) return;
    const described = describeRequest(req.method, req.originalUrl, res.locals.auditRef || '');
    const isPlatform = described.module === 'platform';
    recordAudit({
      tenantId: isPlatform ? (described.target.id && /tenants/.test(req.originalUrl) ? described.target.id : null) : req.tenantId || null,
      scope: isPlatform ? 'platform' : 'workshop',
      actor: actorOf(req.user),
      action: described.action,
      module: described.module,
      summary: described.summary,
      outcome,
      method: req.method,
      path: String(req.originalUrl).split('?')[0],
      statusCode: status,
      target: described.target,
      details: req.body && Object.keys(req.body).length ? sanitise(req.body) : null,
      ip: clientIp(req),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
    });
  });
  return next();
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Search the log. `tenantId` limits it to one workshop (always set for workshop users). */
export async function listAudit(filters: any = {}, options: { tenantId?: unknown; scope?: string } = {}) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(filters.limit, 10) || 50));
  const query: any = {};
  if (options.tenantId !== undefined) query.tenantId = options.tenantId;
  else if (filters.tenantId && mongoose.isValidObjectId(filters.tenantId)) query.tenantId = filters.tenantId;
  if (options.scope) query.scope = options.scope;
  else if (filters.scope && ['workshop', 'platform', 'auth', 'integration'].includes(filters.scope)) query.scope = filters.scope;
  if (filters.module) query.module = String(filters.module);
  if (filters.outcome && ['success', 'denied', 'failed'].includes(filters.outcome)) query.outcome = filters.outcome;
  if (filters.userId && mongoose.isValidObjectId(filters.userId)) query['actor.userId'] = filters.userId;
  const from = filters.from ? new Date(filters.from) : null;
  const to = filters.to ? new Date(filters.to) : null;
  if ((from && !Number.isNaN(from.getTime())) || (to && !Number.isNaN(to.getTime()))) {
    query.at = {};
    if (from && !Number.isNaN(from.getTime())) query.at.$gte = from;
    if (to && !Number.isNaN(to.getTime())) query.at.$lte = to;
  }
  if (filters.q) {
    const re = new RegExp(escapeRegex(String(filters.q).trim().slice(0, 80)), 'i');
    query.$or = [{ summary: re }, { 'actor.email': re }, { 'actor.name': re }, { 'target.label': re }, { action: re }, { ip: re }];
  }
  const [rows, total] = await runUnscoped(() =>
    Promise.all([
      AuditLog.find(query).sort({ at: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      AuditLog.countDocuments(query),
    ])
  );
  return { success: true, data: rows, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

const csvCell = (value: unknown) => {
  const text = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  // Prefix formula-like values so spreadsheets do not execute them.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** CSV of up to 5000 matching entries, newest first. */
export async function exportAuditCsv(filters: any = {}, options: { tenantId?: unknown; scope?: string } = {}) {
  const result = await listAudit({ ...filters, page: 1, limit: 200 }, options);
  const rows = [...result.data];
  for (let page = 2; rows.length < Math.min(result.pagination.total, 5000); page += 1) {
    const next = await listAudit({ ...filters, page, limit: 200 }, options);
    if (!next.data.length) break;
    rows.push(...next.data);
  }
  const header = ['Time', 'Outcome', 'Who', 'Role', 'Action', 'Summary', 'Target', 'IP', 'Details'];
  const lines = rows.map((r: any) =>
    [new Date(r.at).toISOString(), r.outcome, r.actor?.email || r.actor?.name || r.actor?.kind, r.actor?.role, r.action, r.summary, r.target?.label || r.target?.id, r.ip, r.details]
      .map(csvCell)
      .join(',')
  );
  return [header.map(csvCell).join(','), ...lines].join('\r\n');
}
