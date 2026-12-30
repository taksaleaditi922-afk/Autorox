// ---------------------------------------------------------------------------
// Connections: other apps a workshop pulls bookings from, and the sync that
// files their bookings as online bookings.
//
// Types (services/connectors): a GarageBabu booking feed, any REST API (beta),
// or a WooCommerce store (with a GoCarClinic preset). Docs: integrations/.
//
// Sync runs from an hPanel cron job every 30 minutes (ops/syncBookings), when
// the Bookings page opens (throttled), from "Sync now", and on a timer while
// the app is awake. A database lease keeps two runs from overlapping.
// ---------------------------------------------------------------------------
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import BookingConnection, { CONNECTION_TYPES } from '../models/BookingConnection.js';
import Tenant from '../models/Tenant.js';
import ApiError from '../utils/ApiError.js';
import env from '../config/env.js';
import { runUnscoped } from '../tenancy/context.js';
import { accessLevel } from '../tenancy/plans.js';
import { seal, open } from './secretBox.js';
import { ingestBooking } from './bookingService.js';
import { auditEvent } from './auditService.js';
import { SyncError } from './connectors/http.js';
import { feedConnector } from './connectors/feed.js';
import { restConnector } from './connectors/rest.js';
import { wooConnector, WOO_PRESETS } from './connectors/woocommerce.js';
import { text } from './connectors/common.js';
import { MAX_PAGES, type Connector, type MappedRecord } from './connectors/types.js';

const CONNECTORS: Record<string, Connector> = { feed: feedConnector, rest: restConnector, woocommerce: wooConnector };
const LEASE_MS = 5 * 60 * 1000;
const AUTH_STATE_MS = 30 * 60 * 1000;
/** Interactive syncs stop sooner; the next run carries on where they stopped. */
const INTERACTIVE_PAGES = 20;

/** What can be added, for the "Add connection" menu. */
export const CONNECTION_KINDS = [
  { kind: 'woocommerce:gocarclinic', type: 'woocommerce', preset: 'gocarclinic', label: 'GoCarClinic', description: 'Orders from gocarclinic.com, with car, slot and address fields already matched.' },
  { kind: 'woocommerce', type: 'woocommerce', preset: '', label: 'WooCommerce', description: 'Orders from any WooCommerce store, read with a read-only key.' },
  { kind: 'feed', type: 'feed', preset: '', label: 'GarageBabu booking feed', description: 'For your own apps: they publish bookings in the GarageBabu feed format.' },
  { kind: 'rest', type: 'rest', preset: '', label: 'Any REST API', description: 'Match the fields of any JSON REST API yourself.', beta: true },
];

const connectorOf = (type: string) => {
  const connector = CONNECTORS[type];
  if (!connector) throw new ApiError(400, `Connection type must be one of ${CONNECTION_TYPES.join(', ')}`);
  return connector;
};

const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

// --- Views --------------------------------------------------------------------

function statusOf(conn: any) {
  const connector = CONNECTORS[conn.type];
  if (connector?.needsSecret(conn.config || {}) && !conn.secretHint) return conn.type === 'woocommerce' ? 'awaiting_approval' : 'needs_secret';
  if (!conn.enabled) return 'paused';
  if (conn.lastErrorCode) return 'error';
  if (!conn.lastSuccessAt) return 'pending';
  return 'ok';
}

function safe(conn: any) {
  const json = conn?.toObject ? conn.toObject() : conn;
  return {
    id: String(json._id),
    type: json.type,
    preset: json.config?.preset || '',
    source: json.source,
    label: json.label,
    enabled: json.enabled !== false,
    url: json.url || '',
    config: json.config || {},
    secretHint: json.secretHint || '',
    hasSecret: Boolean(json.secretHint),
    connectedVia: json.connectedVia || '',
    importFrom: json.importFrom || null,
    catchingUp: Boolean(json.resume),
    status: statusOf(json),
    lastSyncAt: json.lastSyncAt || null,
    lastSuccessAt: json.lastSuccessAt || null,
    lastError: json.lastError || '',
    lastErrorCode: json.lastErrorCode || '',
    lastResult: json.lastResult || null,
    lastFailures: json.lastFailures || [],
    totalImported: json.totalImported || 0,
    syncing: Boolean(json.lockUntil && new Date(json.lockUntil).getTime() > Date.now()),
    createdBy: json.createdBy || '',
    updatedBy: json.updatedBy || '',
    createdAt: json.createdAt || null,
    updatedAt: json.updatedAt || null,
  };
}

async function loadConnection(tenantId: unknown, id: string, withSecret = false) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid connection id');
  const query = BookingConnection.findOne({ _id: id, tenantId });
  if (withSecret) query.select('+secretCipher');
  const conn: any = await runUnscoped(() => query);
  if (!conn) throw new ApiError(404, 'Connection not found');
  return conn;
}

function readSecret(conn: any): Record<string, string> | null {
  if (!conn.secretCipher) return null;
  const plain = open(conn.secretCipher);
  if (!plain) return null;
  try {
    const parsed = JSON.parse(plain);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

// --- Audit ----------------------------------------------------------------------

function audit(req: any, tenantId: unknown, action: string, summary: string, conn: any, details?: unknown) {
  if (req?.res) req.res.locals.auditHandled = true;
  const isPlatform = String(req?.originalUrl || '').startsWith('/api/platform/');
  return auditEvent(req, {
    action,
    summary,
    scope: isPlatform ? 'platform' : 'workshop',
    tenantId,
    user: req?.user,
    target: { type: 'connection', id: conn ? String(conn._id) : '', label: conn?.label || '' },
    details,
  });
}

/** Config keys that differ (connections never keep secrets in config). */
function changedKeys(before: any, after: any) {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return [...keys].filter((k) => JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k]));
}

// --- Settings ---------------------------------------------------------------------

export async function listConnections(tenantId: unknown) {
  const rows = await runUnscoped(() => BookingConnection.find({ tenantId }).sort({ createdAt: 1 }));
  return { success: true, data: rows.map(safe), kinds: CONNECTION_KINDS };
}

export async function getConnection(tenantId: unknown, id: string) {
  return { success: true, data: safe(await loadConnection(tenantId, id)) };
}

function parseImportFrom(value: unknown) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const when = new Date(String(value));
  if (Number.isNaN(when.getTime())) throw new ApiError(400, 'Invalid import start date');
  return when;
}

async function uniqueSource(tenantId: unknown, wanted: string) {
  let source = wanted;
  for (let n = 2; n < 50; n += 1) {
    const taken = await runUnscoped(() => BookingConnection.exists({ tenantId, source }));
    if (!taken) return source;
    source = `${wanted}-${n}`;
  }
  throw new ApiError(409, 'Too many connections with this name');
}

const hintFor = (secret: { secret: Record<string, string>; hint: string }) => secret.hint || (Object.keys(secret.secret).length ? '…set' : '');

/** POST — { type, label?, config, secret?, importFrom?, enabled? } */
export async function createConnection(tenantId: unknown, payload: any, req: any) {
  const type = text(payload?.type, 20);
  const connector = connectorOf(type);
  const { config, url } = connector.prepareConfig(payload?.config || {});
  const preset = config.preset ? WOO_PRESETS[config.preset] : null;
  const host = new URL(url).hostname.replace(/^www\./, '');
  const label = text(payload?.label, 80) || preset?.label || host;

  let source: string;
  if (preset) {
    source = preset.source;
    if (await runUnscoped(() => BookingConnection.exists({ tenantId, source }))) throw new ApiError(409, `${preset.label} is already connected. Edit the existing connection instead.`);
  } else {
    source = await uniqueSource(tenantId, type === 'woocommerce' ? `woo-${slug(host)}` : `${type === 'feed' ? 'feed' : 'api'}-${slug(label) || slug(host)}`);
  }

  const secret = connector.prepareSecret(payload?.secret || {}, config, null);
  if (!secret && connector.needsSecret(config) && type !== 'woocommerce') throw new ApiError(400, type === 'feed' ? 'Paste the feed key' : 'Enter the sign-in details');

  const conn: any = new BookingConnection({
    tenantId,
    type,
    source,
    label,
    url,
    config,
    enabled: payload?.enabled !== false,
    importFrom: parseImportFrom(payload?.importFrom) ?? null,
    createdBy: req?.user?.email || '',
    updatedBy: req?.user?.email || '',
  });
  if (secret && Object.keys(secret.secret).length) {
    conn.secretCipher = seal(JSON.stringify(secret.secret));
    conn.secretHint = hintFor(secret);
    conn.connectedVia = 'manual';
  }
  try {
    await runUnscoped(() => conn.save());
  } catch (err: any) {
    if (err?.code === 11000) throw new ApiError(409, 'A connection with this name already exists');
    throw err;
  }
  await audit(req, tenantId, 'integration.connection_added', `Connection added: ${label} (${type})`, conn, { type, url, source, importFrom: conn.importFrom, signIn: conn.secretHint ? 'set' : 'not set' });
  return { success: true, data: safe(conn), message: `${label} added` };
}

/** PUT — any of { label, config, secret, importFrom, enabled }. Secrets are write-only; leave them out to keep them. */
export async function updateConnection(tenantId: unknown, id: string, payload: any, req: any) {
  const conn: any = await loadConnection(tenantId, id, true);
  const connector = connectorOf(conn.type);
  const changes: string[] = [];

  let config = conn.config || {};
  if (payload?.config !== undefined) {
    const prepared = connector.prepareConfig({ ...payload.config, preset: conn.config?.preset }, conn.type === 'woocommerce' ? conn.config : undefined);
    const keys = changedKeys(conn.config, prepared.config);
    if (keys.length) {
      changes.push(...keys.map((k) => `config.${k}`));
      config = prepared.config;
      conn.config = config;
      conn.url = prepared.url;
      // New settings: read everything again from the start, so records the old settings missed come in.
      conn.cursor = '';
      conn.resume = null;
    }
  }

  const authChanged = changes.includes('config.auth');
  const secretInput = payload?.secret || {};
  const hasNewSecret = Object.values(secretInput).some((v) => v !== undefined && v !== null && String(v).trim() !== '');
  if (hasNewSecret || authChanged) {
    const secret = connector.prepareSecret(secretInput, config, authChanged ? null : readSecret(conn));
    if (!secret && connector.needsSecret(config) && conn.type !== 'woocommerce') throw new ApiError(400, 'Enter the sign-in details');
    if (secret && Object.keys(secret.secret).length) {
      conn.secretCipher = seal(JSON.stringify(secret.secret));
      conn.secretHint = hintFor(secret);
      conn.connectedVia = 'manual';
      if (conn.lastErrorCode === 'auth') { conn.lastError = ''; conn.lastErrorCode = ''; }
      if (hasNewSecret) changes.push('sign-in');
    } else {
      conn.secretCipher = '';
      conn.secretHint = '';
    }
  }

  if (payload?.label !== undefined) {
    const label = text(payload.label, 80);
    if (!label) throw new ApiError(400, 'Enter a name for the connection');
    if (label !== conn.label) { conn.label = label; changes.push('label'); }
  }
  if (payload?.enabled !== undefined && Boolean(payload.enabled) !== conn.enabled) {
    conn.enabled = Boolean(payload.enabled);
    changes.push(conn.enabled ? 'resumed' : 'paused');
  }
  const importFrom = parseImportFrom(payload?.importFrom);
  const before = conn.importFrom ? new Date(conn.importFrom).getTime() : null;
  if (importFrom !== undefined && (importFrom ? importFrom.getTime() : null) !== before) {
    conn.importFrom = importFrom;
    changes.push('importFrom');
    if (!conn.lastSuccessAt) { conn.cursor = ''; conn.resume = null; }
  }

  conn.updatedBy = req?.user?.email || '';
  await runUnscoped(() => conn.save());
  if (changes.length) {
    await audit(req, tenantId, 'integration.connection_changed', `Connection changed: ${conn.label} (${changes.join(', ')})`, conn, { changes });
  } else if (req?.res) {
    req.res.locals.auditHandled = true;
  }
  return { success: true, data: safe(conn), message: changes.length ? `${conn.label} saved` : 'No changes' };
}

export async function removeConnection(tenantId: unknown, id: string, req: any) {
  const conn: any = await loadConnection(tenantId, id);
  await runUnscoped(() => BookingConnection.deleteOne({ _id: conn._id }));
  await audit(req, tenantId, 'integration.connection_removed', `Connection removed: ${conn.label}`, conn, { type: conn.type, source: conn.source, totalImported: conn.totalImported });
  return { success: true, message: `${conn.label} disconnected. Bookings already imported stay.` };
}

// --- Test / Preview -------------------------------------------------------------

/** A readable copy of a raw record: long text cut short, big lists trimmed. */
export function trimRaw(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value.length > 300 ? `${value.slice(0, 300)}…` : value;
  if (typeof value !== 'object') return value;
  if (depth >= 6) return Array.isArray(value) ? `[${value.length} item(s)]` : '{…}';
  if (Array.isArray(value)) {
    const out: unknown[] = value.slice(0, 30).map((v) => trimRaw(v, depth + 1));
    if (value.length > 30) out.push(`… ${value.length - 30} more`);
    return out;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 80)) {
    if (k === '_links') continue;
    out[k] = trimRaw(v, depth + 1);
  }
  return out;
}

async function runSample(connector: Connector, config: any, secret: Record<string, string> | null, label: string) {
  if (connector.needsSecret(config) && !secret) {
    return { success: true, data: { ok: false, code: 'auth', records: [] }, message: 'Add the sign-in details (or approve the connection) first.' };
  }
  try {
    const sample = await connector.sample({ config, secret: secret || {}, cursor: '', importFrom: '' }, 5);
    const records = sample.records.map((r: MappedRecord) => ({ raw: trimRaw(r.raw), order: r.order, missing: r.missing, skip: r.skip || '' }));
    const missing = records.filter((r) => r.missing.length && !r.skip).length;
    const fields = [...new Set(records.flatMap((r) => r.missing))];
    const totalText = sample.total !== null ? ` ${label} has ${sample.total} booking(s) available.` : '';
    let message = records.length ? `Connected. Read ${records.length} sample booking(s).${totalText}` : `Connected, but the first page had no bookings.${totalText}`;
    if (missing) message = `Bookings have no ${fields.join(' / ')}: ${missing} of ${records.length} sample record(s) can't be imported. Check the field matching.`;
    return { success: true, data: { ok: true, total: sample.total, requestUrl: sample.requestUrl, records, missingCount: missing }, message };
  } catch (err: any) {
    if (err instanceof SyncError) return { success: true, data: { ok: false, code: err.code, status: err.status, records: [] }, message: err.message };
    throw err;
  }
}

/** POST …/:id/test — read a few bookings with the saved settings. Changes nothing. */
export async function testConnection(tenantId: unknown, id: string, req?: any) {
  if (req?.res) req.res.locals.auditHandled = true;
  const conn: any = await loadConnection(tenantId, id, true);
  return runSample(connectorOf(conn.type), conn.config, readSecret(conn), conn.label);
}

/** POST …/preview — try unsaved settings (optionally on top of a saved connection). Changes nothing. */
export async function previewConnection(tenantId: unknown, payload: any, req?: any) {
  if (req?.res) req.res.locals.auditHandled = true;
  const saved: any = payload?.id ? await loadConnection(tenantId, String(payload.id), true) : null;
  const type = saved?.type || text(payload?.type, 20);
  const connector = connectorOf(type);
  const input = payload?.config !== undefined ? payload.config : saved?.config || {};
  const { config } = connector.prepareConfig(saved ? { ...input, preset: saved.config?.preset } : input, type === 'woocommerce' ? saved?.config : undefined);
  const authChanged = saved && JSON.stringify(saved.config?.auth) !== JSON.stringify(config.auth);
  const secret = connector.prepareSecret(payload?.secret || {}, config, saved && !authChanged ? readSecret(saved) : null);
  return runSample(connector, config, secret?.secret || null, text(payload?.label, 80) || saved?.label || 'The app');
}

// --- WooCommerce approval (wc-auth) -------------------------------------------------

/** POST …/:id/authorize — the link that asks the store owner to approve a read-only key. */
export async function startAuthorize(tenantId: unknown, id: string, returnPath: string, req?: any) {
  if (req?.res) req.res.locals.auditHandled = true;
  const conn: any = await loadConnection(tenantId, id);
  if (conn.type !== 'woocommerce') throw new ApiError(400, 'Only WooCommerce connections are approved in the store');
  const appUrl = env.appUrl;
  if (!/^https:\/\//.test(appUrl) && process.env.NODE_ENV !== 'test') throw new ApiError(400, 'GarageBabu needs an https address (APP_URL) before a store can approve it. Paste a key instead.');
  const state = crypto.randomBytes(24).toString('base64url');
  await runUnscoped(() => BookingConnection.updateOne({ _id: conn._id }, { $set: { authStateHash: sha256(state), authStateExpires: new Date(Date.now() + AUTH_STATE_MS) } }));
  const back = `${appUrl}${returnPath}${returnPath.includes('?') ? '&' : '?'}wc_connection=${conn._id}`;
  const url = new URL(`${conn.config.storeUrl}/wc-auth/v1/authorize`);
  url.searchParams.set('app_name', 'GarageBabu');
  url.searchParams.set('scope', 'read');
  url.searchParams.set('user_id', state);
  url.searchParams.set('return_url', back);
  url.searchParams.set('callback_url', `${appUrl}/api/integrations/woocommerce/callback`);
  return { success: true, data: { url: url.toString(), expiresInMinutes: AUTH_STATE_MS / 60000 } };
}

/** POST /api/integrations/woocommerce/callback — the store sends the approved key here (server to server). */
export async function completeAuthorize(body: any, req?: any) {
  const state = text(body?.user_id, 100);
  if (!state) throw new ApiError(400, 'Missing state');
  const conn: any = await runUnscoped(() =>
    BookingConnection.findOne({ authStateHash: sha256(state), authStateExpires: { $gt: new Date() } }).select('+authStateHash +authStateExpires')
  );
  if (!conn) throw new ApiError(400, 'This approval link has expired or was already used. Start again from GarageBabu.');
  if (String(body?.key_permissions || '') !== 'read') {
    throw new ApiError(400, 'GarageBabu only accepts read-only keys. Delete the key in WooCommerce and approve again with read access.');
  }
  const secret = wooConnector.prepareSecret({ consumerKey: body?.consumer_key, consumerSecret: body?.consumer_secret }, conn.config, null);
  if (!secret) throw new ApiError(400, 'The store did not send a key');
  const claimed = await runUnscoped(() =>
    BookingConnection.updateOne(
      { _id: conn._id, authStateHash: sha256(state) },
      {
        $set: {
          secretCipher: seal(JSON.stringify(secret.secret)),
          secretHint: secret.hint,
          connectedVia: 'wc-auth',
          authStateHash: '',
          authStateExpires: null,
          ...(conn.lastErrorCode === 'auth' ? { lastError: '', lastErrorCode: '' } : {}),
        },
      }
    )
  );
  if (!claimed.modifiedCount) throw new ApiError(400, 'This approval link was already used. Start again from GarageBabu.');
  await auditEvent(req, {
    action: 'integration.connection_approved',
    summary: `${conn.label}: the store approved a read-only key`,
    scope: 'integration',
    tenantId: conn.tenantId,
    actor: { kind: 'integration', name: 'WooCommerce', email: '', role: 'store' },
    target: { type: 'connection', id: String(conn._id), label: conn.label },
    details: { keyHint: secret.hint, permissions: 'read' },
  });
  // First pull in the background; the cron job would also pick it up.
  if (process.env.NODE_ENV !== 'test') setImmediate(() => { syncConnection(conn._id, { trigger: 'manual' }).catch(() => {}); });
  return { success: true };
}

// --- Sync -------------------------------------------------------------------------

interface SyncOptions {
  trigger?: 'cron' | 'page' | 'manual' | 'timer';
  /** Skip when the last sync finished less than this long ago. */
  minIntervalMs?: number;
  req?: any;
  maxPages?: number;
}

/** Pull new and changed bookings for one connection. Never throws for problems on the other side. */
export async function syncConnection(connId: unknown, options: SyncOptions = {}) {
  const trigger = options.trigger || 'manual';
  const now = new Date();
  const conn: any = await runUnscoped(() => BookingConnection.findById(connId).select('+secretCipher'));
  if (!conn) return { status: 'missing' };
  const connector = CONNECTORS[conn.type];
  const label = conn.label;
  const id = String(conn._id);
  if (!connector || !conn.enabled) return { status: 'not_configured', id, label };
  const secret = readSecret(conn);
  if (connector.needsSecret(conn.config || {}) && !secret) {
    if (conn.secretCipher && conn.lastErrorCode !== 'auth') {
      await runUnscoped(() => BookingConnection.updateOne({ _id: conn._id }, { $set: { lastError: 'Check the login: the saved key can no longer be read. Enter it again.', lastErrorCode: 'auth' } }));
    }
    return { status: 'not_configured', id, label };
  }
  if (options.minIntervalMs && conn.lastSyncAt && now.getTime() - new Date(conn.lastSyncAt).getTime() < options.minIntervalMs) {
    return { status: 'recent', id, label, lastSyncAt: conn.lastSyncAt };
  }
  const tenant: any = await runUnscoped(() => Tenant.findById(conn.tenantId));
  if (!tenant || accessLevel(tenant) === 'blocked') return { status: 'workshop_blocked', id, label };

  const leased = await runUnscoped(() =>
    BookingConnection.findOneAndUpdate(
      { _id: conn._id, $or: [{ lockUntil: null }, { lockUntil: { $lt: now } }] },
      { $set: { lockUntil: new Date(now.getTime() + LEASE_MS) } },
      { new: true }
    )
  );
  if (!leased) return { status: 'running', id, label };

  const started = Date.now();
  const result = { trigger, fetched: 0, created: 0, updated: 0, failed: 0, skipped: 0, pages: 0, complete: true, ms: 0 };
  const failures: { id: string; reason: string }[] = [];
  let missingFields = 0;
  let error: SyncError | null = null;
  const auth = { key: { source: conn.source, name: `${label} sync`, label }, tenant };
  const maxPages = options.maxPages || (trigger === 'page' || trigger === 'manual' ? INTERACTIVE_PAGES : MAX_PAGES);
  const renew = () => new Date(Date.now() + LEASE_MS);

  try {
    const outcome = await connector.pull({
      config: conn.config || {},
      secret: secret || {},
      cursor: conn.cursor || '',
      importFrom: conn.importFrom ? new Date(conn.importFrom).toISOString() : '',
      resume: conn.resume || null,
      maxPages,
      ingest: async (records) => {
        for (const record of records) {
          result.fetched += 1;
          if (record.skip) { result.skipped += 1; continue; }
          if (record.missing.length) {
            result.failed += 1;
            missingFields += 1;
            if (failures.length < 10) failures.push({ id: text(record.order?.id, 60) || '?', reason: `Missing ${record.missing.join(', ')}` });
            continue;
          }
          try {
            const saved = await ingestBooking({ order: record.order }, auth, options.req, { audit: false });
            if (saved.data.created) result.created += 1;
            else result.updated += 1;
          } catch (err: any) {
            result.failed += 1;
            if (failures.length < 10) failures.push({ id: text(record.order?.id, 60) || '?', reason: text(err?.message || err, 200) });
          }
        }
        await runUnscoped(() => BookingConnection.updateOne({ _id: conn._id }, { $set: { lockUntil: renew() } }));
      },
      checkpoint: async (cp) => {
        const set: any = { lockUntil: renew() };
        if (cp.cursor !== undefined) set.cursor = String(cp.cursor || '').slice(0, 2000);
        if (cp.resume !== undefined) set.resume = cp.resume;
        await runUnscoped(() => BookingConnection.updateOne({ _id: conn._id }, { $set: set }));
      },
    });
    result.pages = outcome.pages;
    result.complete = outcome.complete;
  } catch (err: any) {
    error = err instanceof SyncError ? err : new SyncError(err?.message || 'Sync failed', 'error');
    if (!(err instanceof SyncError)) console.error(`[booking-sync] ${label}: ${err?.message || err}`);
  }
  if (!error && missingFields && result.created + result.updated === 0) {
    error = new SyncError(`Bookings have no id / status / changed time: ${missingFields} record(s) are missing required fields. Open Preview to check the field matching.`, 'mapping');
  }
  result.ms = Date.now() - started;

  const update: any = { lockUntil: null, lastSyncAt: new Date(), lastResult: result, lastFailures: failures };
  if (error) {
    update.lastError = error.message;
    update.lastErrorCode = error.code;
  } else {
    update.lastError = '';
    update.lastErrorCode = '';
    update.lastSuccessAt = new Date();
  }
  await runUnscoped(() => BookingConnection.updateOne({ _id: conn._id }, { $set: update, $inc: { totalImported: result.created } }));

  if (result.created > 0 || (error && conn.lastErrorCode !== error.code)) {
    await auditEvent(options.req, {
      action: error ? 'integration.sync_failed' : 'integration.sync',
      summary: error ? `${label} sync failed: ${error.message}` : `${label} sync: ${result.created} new booking(s), ${result.updated} updated`,
      scope: 'integration',
      outcome: error ? 'failed' : 'success',
      tenantId: conn.tenantId,
      actor: { kind: 'integration', name: `${label} sync`, email: '', role: trigger },
      target: { type: 'connection', id, label },
      details: result,
    });
  }
  return { status: error ? 'failed' : 'ok', id, source: conn.source, label, ...result, error: error?.message || '', errorCode: error?.code || '' };
}

/** POST …/:id/sync — "Sync now" on one connection (at most every 30 seconds). */
export async function syncOne(tenantId: unknown, id: string, req?: any) {
  if (req?.res) req.res.locals.auditHandled = true;
  const conn: any = await loadConnection(tenantId, id);
  const result = await syncConnection(conn._id, { trigger: 'manual', minIntervalMs: 30 * 1000, req });
  return { success: true, data: result };
}

/** Sync every connection of one workshop (Bookings page, Sync now). */
export async function syncWorkshop(tenantId: unknown, options: SyncOptions = {}) {
  const rows = await runUnscoped(() => BookingConnection.find({ tenantId, enabled: true }).select('_id'));
  const results = [];
  for (const row of rows) results.push(await syncConnection(row._id, options));
  return { success: true, data: results };
}

/** Sync every enabled connection on the platform (cron, timer). */
export async function syncAllConnections(options: SyncOptions = {}) {
  const rows = await runUnscoped(() => BookingConnection.find({ enabled: true }).select('_id'));
  const results = [];
  for (const row of rows) results.push(await syncConnection(row._id, options));
  return results;
}
