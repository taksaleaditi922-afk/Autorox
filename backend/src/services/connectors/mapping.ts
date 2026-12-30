// ---------------------------------------------------------------------------
// The field-mapping language connections use to turn another app's records
// into GarageBabu booking orders. Reference: integrations/rest-connector/README.md
//
//   "customer.mobile"                 follow the dots
//   "services.0.title"                list index
//   "meta[key=car_reg].value"         list element whose `key` is `car_reg`
//   "meta:car_reg"                    WooCommerce shorthand for meta_data[key=car_reg].value
//   { first: [a, b] }                 first non-empty
//   { join: [a, b], sep: " " }        join non-empty values
//   { split: a, sep: " - ", index }   split by literal text (or a list of them)
//   { const: "INR" }                  fixed value
//   { template: "…/{id}" }            text built from fields of the record
//
// Separators are literal text, never regular expressions, so a connection can
// not make the server spin on a crafted pattern. Spaces in a separator match
// any run of spaces.
// ---------------------------------------------------------------------------
import ApiError from '../../utils/ApiError.js';

export type MapExpr = string | { first: MapExpr[] } | { join: MapExpr[]; sep?: string } | { split: MapExpr; sep: string | string[]; index?: number } | { const: unknown } | { template: string };

const MAX_PATH = 200;
const MAX_DEPTH = 6;

/** Order fields a mapping may set. */
export const ORDER_FIELDS = [
  'id', 'number', 'status', 'createdAt', 'modifiedAt', 'url', 'note',
  'booking.dateTime', 'booking.mode', 'booking.raw',
  'customer.name', 'customer.phone', 'customer.email', 'customer.address', 'customer.city', 'customer.state', 'customer.pincode',
  'location.address', 'location.details', 'location.lat', 'location.lng',
  'vehicle.registrationNumber', 'vehicle.make', 'vehicle.model', 'vehicle.fuelType', 'vehicle.year', 'vehicle.label',
  'totals.subtotal', 'totals.discount', 'totals.shipping', 'totals.tax', 'totals.total', 'totals.currency',
  'payment.method', 'payment.title', 'payment.paid', 'payment.transactionId',
] as const;
export const ITEM_FIELDS = ['name', 'fullName', 'qty', 'total', 'category', 'sku', 'kind'] as const;
/** Fields holding times: read in the connection's time zone when they carry no offset. */
const TIME_FIELDS = new Set(['createdAt', 'modifiedAt', 'booking.dateTime']);

const isEmpty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

// --- Paths -------------------------------------------------------------------

type Step = { key: string } | { index: number } | { match: [string, string] };

const pathCache = new Map<string, Step[]>();

/** Parse "a.b.0[key=x].c" into steps. Throws on bad syntax. */
export function parsePath(path: string): Step[] {
  const cached = pathCache.get(path);
  if (cached) return cached;
  if (path.length > MAX_PATH) throw new Error('Path is too long');
  const steps: Step[] = [];
  if (path.startsWith('meta:')) {
    const key = path.slice(5).trim();
    if (!key) throw new Error('meta: needs a key');
    steps.push({ key: 'meta_data' }, { match: ['key', key] }, { key: 'value' });
  } else if (path !== '') {
    for (const part of path.split('.')) {
      const m = part.match(/^([^[\]]*)((?:\[[^\]=]+=[^\]]*\])*)$/);
      if (!m) throw new Error(`Cannot read "${part}"`);
      if (m[1] !== '') steps.push(/^\d+$/.test(m[1]) ? { index: Number(m[1]) } : { key: m[1] });
      for (const sel of m[2].matchAll(/\[([^\]=]+)=([^\]]*)\]/g)) steps.push({ match: [sel[1].trim(), sel[2].trim()] });
      if (m[1] === '' && !m[2]) throw new Error('Empty part in path');
    }
  }
  if (pathCache.size > 2000) pathCache.clear();
  pathCache.set(path, steps);
  return steps;
}

/** Read a value by path. A missing step gives undefined. */
export function getPath(source: unknown, path: string): unknown {
  let value: any = source;
  for (const step of parsePath(path)) {
    if (value === null || value === undefined) return undefined;
    if ('key' in step) {
      if (typeof value !== 'object' || step.key === '__proto__' || step.key === 'constructor' || step.key === 'prototype') return undefined;
      value = Object.prototype.hasOwnProperty.call(value, step.key) ? value[step.key] : undefined;
    } else if ('index' in step) {
      value = Array.isArray(value) ? value[step.index] : typeof value === 'object' ? value[String(step.index)] : undefined;
    } else {
      if (!Array.isArray(value)) return undefined;
      const [k, want] = step.match;
      value = value.find((el) => el && typeof el === 'object' && String(el[k]) === want);
    }
  }
  return value;
}

// --- Expressions -------------------------------------------------------------

/** Flatten arrays and simple objects into readable text (e.g. an address stored as a list). */
export function flattenText(value: unknown): string {
  if (isEmpty(value)) return '';
  if (Array.isArray(value)) return value.map(flattenText).filter(Boolean).join(', ');
  if (typeof value === 'object') return Object.values(value as object).map(flattenText).filter(Boolean).join(', ');
  return String(value).replace(/\s+/g, ' ').trim();
}

function splitLiteral(text: string, sep: string | string[]) {
  const seps = (Array.isArray(sep) ? sep : [sep]).map((s) => String(s).replace(/\s+/g, ' ')).filter((s) => s.length);
  const flat = text.replace(/\s+/g, ' ');
  if (!seps.length) return [flat];
  const parts: string[] = [];
  let rest = flat;
  for (let guard = 0; guard < 50; guard += 1) {
    let at = -1;
    let len = 0;
    for (const s of seps) {
      const i = rest.indexOf(s);
      if (i !== -1 && (at === -1 || i < at)) { at = i; len = s.length; }
    }
    if (at === -1) break;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at + len);
  }
  parts.push(rest);
  return parts.map((p) => p.trim());
}

export const splitBySeparator = splitLiteral;

/** Evaluate one mapping expression against a record. */
export function evaluate(expr: unknown, record: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return undefined;
  if (typeof expr === 'string') return getPath(record, expr);
  if (!expr || typeof expr !== 'object' || Array.isArray(expr)) return undefined;
  const e: any = expr;
  if ('const' in e) return e.const;
  if ('first' in e) {
    for (const option of (Array.isArray(e.first) ? e.first : []).slice(0, 10)) {
      const value = evaluate(option, record, depth + 1);
      if (!isEmpty(value)) return value;
    }
    return undefined;
  }
  if ('join' in e) {
    const parts = (Array.isArray(e.join) ? e.join : []).slice(0, 10).map((p: unknown) => flattenText(evaluate(p, record, depth + 1))).filter(Boolean);
    return parts.length ? parts.join(typeof e.sep === 'string' ? e.sep : ' ') : undefined;
  }
  if ('split' in e) {
    const text = flattenText(evaluate(e.split, record, depth + 1)).slice(0, 1000);
    if (!text) return undefined;
    const parts = splitLiteral(text, e.sep ?? ' ');
    const index = Number.isInteger(e.index) ? e.index : 0;
    const value = index < 0 ? parts[parts.length + index] : parts[index];
    return value || undefined;
  }
  if ('template' in e) {
    let missing = false;
    const out = String(e.template).slice(0, 500).replace(/\{([^{}]{1,100})\}/g, (_, path) => {
      const value = flattenText(getPath(record, path.trim()));
      if (!value) missing = true;
      return encodeURIComponent(value).replace(/%2F/gi, '/').replace(/%3A/gi, ':');
    });
    return missing ? undefined : out;
  }
  return undefined;
}

// --- Validation (when an admin saves a mapping) -------------------------------

function checkExpr(expr: unknown, where: string, depth = 0): void {
  if (depth > MAX_DEPTH) throw new ApiError(400, `${where}: nested too deeply`);
  if (typeof expr === 'string') {
    try { parsePath(expr); } catch (err: any) { throw new ApiError(400, `${where}: ${err.message}`); }
    return;
  }
  if (!expr || typeof expr !== 'object' || Array.isArray(expr)) throw new ApiError(400, `${where}: give a path like "customer.phone" or a rule such as { "first": [...] }`);
  const e: any = expr;
  const kinds = ['const', 'first', 'join', 'split', 'template'].filter((k) => k in e);
  if (kinds.length !== 1) throw new ApiError(400, `${where}: use exactly one of const, first, join, split or template`);
  const kind = kinds[0];
  if (kind === 'const') {
    if (e.const !== null && typeof e.const === 'object') throw new ApiError(400, `${where}: const must be text, a number or true/false`);
  } else if (kind === 'first' || kind === 'join') {
    if (!Array.isArray(e[kind]) || !e[kind].length || e[kind].length > 10) throw new ApiError(400, `${where}: ${kind} needs a list of 1 to 10 values`);
    e[kind].forEach((p: unknown, i: number) => checkExpr(p, `${where} ${kind}[${i}]`, depth + 1));
    if (kind === 'join' && e.sep !== undefined && (typeof e.sep !== 'string' || e.sep.length > 10)) throw new ApiError(400, `${where}: sep must be short text`);
  } else if (kind === 'split') {
    checkExpr(e.split, `${where} split`, depth + 1);
    const seps = Array.isArray(e.sep) ? e.sep : [e.sep];
    if (!seps.length || seps.length > 5 || seps.some((s: unknown) => typeof s !== 'string' || !s.length || s.length > 10)) {
      throw new ApiError(400, `${where}: sep must be the text between parts, like " - " (or a list of up to 5)`);
    }
    if (e.index !== undefined && (!Number.isInteger(e.index) || Math.abs(e.index) > 20)) throw new ApiError(400, `${where}: index must be a whole number`);
  } else if (typeof e.template !== 'string' || e.template.length > 500) {
    throw new ApiError(400, `${where}: template must be text`);
  } else {
    for (const m of e.template.matchAll(/\{([^{}]{1,100})\}/g)) checkExpr(m[1].trim(), `${where} template`, depth + 1);
  }
}

/** Check a mapping from an admin; returns a clean copy. */
export function validateMapping(raw: unknown, { allowEmpty = false } = {}) {
  if (raw === undefined || raw === null) raw = {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new ApiError(400, 'Fields must be a list of GarageBabu field → value rules');
  const out: Record<string, any> = {};
  for (const [field, expr] of Object.entries(raw as Record<string, unknown>)) {
    if (expr === '' || expr === null || expr === undefined) continue;
    if (field === 'items') {
      const items: any = expr;
      if (!items || typeof items !== 'object' || typeof (items.path ?? '') !== 'string' || !items.fields || typeof items.fields !== 'object') {
        throw new ApiError(400, 'items: give { "path": "…", "fields": { "name": "…" } }');
      }
      if (items.path) checkExpr(items.path, 'items path');
      const fields: Record<string, any> = {};
      for (const [f, e] of Object.entries(items.fields)) {
        if (e === '' || e === null || e === undefined) continue;
        if (!(ITEM_FIELDS as readonly string[]).includes(f)) throw new ApiError(400, `items: unknown field "${f}". Use ${ITEM_FIELDS.join(', ')}`);
        checkExpr(e, `items.${f}`);
        fields[f] = e;
      }
      out.items = { path: items.path || '', fields };
      continue;
    }
    if (!(ORDER_FIELDS as readonly string[]).includes(field)) throw new ApiError(400, `Unknown GarageBabu field "${field}"`);
    checkExpr(expr, field);
    out[field] = expr;
  }
  if (!allowEmpty && !out.id) throw new ApiError(400, 'Map the booking id (field "id")');
  return out;
}

// --- Times ------------------------------------------------------------------

const offsetCache = new Map<string, Intl.DateTimeFormat>();

/** Minutes the zone is ahead of UTC at that moment. */
function zoneOffsetMinutes(timeZone: string, at: Date) {
  let fmt = offsetCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    offsetCache.set(timeZone, fmt);
  }
  const p = Object.fromEntries(fmt.formatToParts(at).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
  return Math.round((asUtc - at.getTime()) / 60000);
}

export function isValidTimeZone(zone: unknown) {
  if (typeof zone !== 'string' || !zone || zone.length > 60) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * A moment as UTC ISO text, or '' when it cannot be read.
 * Numbers are Unix seconds (or milliseconds when that large). Text without an
 * offset ("2026-12-10 13:15:00") is read in the given time zone.
 */
export function toUtcIso(value: unknown, timeZone = 'Asia/Kolkata'): string {
  if (isEmpty(value)) return '';
  if (typeof value === 'number' || (typeof value === 'string' && /^\d{9,13}$/.test(value.trim()))) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '';
    const date = new Date(n > 1e11 ? n : n * 1000);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString();
  }
  const text = String(value).trim().slice(0, 40);
  const local = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/);
  if (local) {
    const [, y, mo, d, h = '0', mi = '0', s = '0'] = local;
    const guess = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
    if (Number.isNaN(guess)) return '';
    const zone = isValidTimeZone(timeZone) ? timeZone : 'Asia/Kolkata';
    // Two passes settle the offset around daylight-saving changes.
    let at = guess - zoneOffsetMinutes(zone, new Date(guess)) * 60000;
    at = guess - zoneOffsetMinutes(zone, new Date(at)) * 60000;
    return new Date(at).toISOString();
  }
  // Anything else with an explicit zone ("…Z", "+05:30", RFC 2822).
  if (!/[zZ]|[+-]\d{2}:?\d{2}$|GMT|UTC/.test(text)) return '';
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

// --- Records → orders ----------------------------------------------------------

function setPath(target: any, path: string, value: unknown) {
  const keys = path.split('.');
  let node = target;
  for (const key of keys.slice(0, -1)) {
    if (!node[key] || typeof node[key] !== 'object') node[key] = {};
    node = node[key];
  }
  node[keys[keys.length - 1]] = value;
}

const scalar = (value: unknown) => {
  if (isEmpty(value)) return undefined;
  if (typeof value === 'object') return flattenText(value) || undefined;
  return value;
};

export interface MapOptions {
  timezone?: string;
  statusMap?: Record<string, string>;
}

/** Turn one record into an order (the shape bookingService.normaliseOrder reads). */
export function mapRecord(record: unknown, mapping: Record<string, any>, options: MapOptions = {}) {
  const zone = options.timezone || 'Asia/Kolkata';
  const order: any = {};
  for (const [field, expr] of Object.entries(mapping)) {
    if (field === 'items') continue;
    let value = scalar(evaluate(expr, record));
    if (value === undefined) continue;
    if (TIME_FIELDS.has(field)) {
      const iso = toUtcIso(value, zone);
      if (field === 'booking.dateTime') setPath(order, 'booking.raw', String(value).slice(0, 40));
      value = iso || undefined;
      if (value === undefined) continue;
    }
    if (field === 'status') {
      const text = String(value).trim();
      const mapped = options.statusMap && (options.statusMap[text] ?? options.statusMap[text.toLowerCase()]);
      value = (mapped || text).toLowerCase();
    }
    if (field === 'payment.paid') value = value === true || /^(1|true|yes|paid)$/i.test(String(value));
    if (['id', 'number'].includes(field)) value = String(value);
    setPath(order, field, value);
  }
  const items = mapping.items;
  if (items && items.fields) {
    const list = items.path ? evaluate(items.path, record) : [record];
    order.items = (Array.isArray(list) ? list : list && typeof list === 'object' ? [list] : []).slice(0, 50).map((item: unknown) => {
      const out: any = {};
      for (const [f, e] of Object.entries(items.fields as Record<string, unknown>)) {
        const v = scalar(evaluate(e, item));
        if (v !== undefined) out[f] = v;
      }
      return out;
    }).filter((item: any) => item.name || item.fullName);
  }
  return order;
}

/** What a record is missing for GarageBabu to accept it. */
export function missingRequired(order: any, { needModified = false } = {}) {
  const missing: string[] = [];
  if (!order?.id) missing.push('id');
  if (!order?.status) missing.push('status');
  if (needModified && !order?.modifiedAt) missing.push('modifiedAt');
  if (!order?.customer?.name && !order?.customer?.phone) missing.push('customer.name or customer.phone');
  return missing;
}
