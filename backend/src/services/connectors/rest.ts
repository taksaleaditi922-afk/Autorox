// ---------------------------------------------------------------------------
// Generic REST connector: pull bookings from any app with a JSON REST API.
// Reference: integrations/rest-connector/README.md
//
// Admins describe the request (URL, fixed query, sign-in), where the list sits
// in the response, how pages work, how to ask for recent changes and which
// field is which. Progress is saved page by page.
// ---------------------------------------------------------------------------
import ApiError from '../../utils/ApiError.js';
import { basic, failForStatus, getJson, parseHttpsUrl, SyncError } from './http.js';
import { getPath, mapRecord, parsePath, validateMapping } from './mapping.js';
import { cleanQuery, displayUrl, hintOf, laterIso, notAList, oneSecondBefore, secretText, text, timezoneOf, withChecks } from './common.js';
import type { Connector, MappedRecord, PullContext } from './types.js';

const AUTH_TYPES = ['none', 'bearer', 'header', 'basic'] as const;
const PAGINATION_TYPES = ['none', 'page', 'offset', 'cursor', 'nextUrl'] as const;
const FORMATS = ['iso', 'unix', 'unix_ms'] as const;
const BLOCKED_HEADERS = new Set(['host', 'cookie', 'content-length', 'connection', 'transfer-encoding', 'user-agent', 'accept', 'te', 'upgrade']);
const PARAM = /^[A-Za-z0-9_.\-[\]]{1,60}$/;

function param(value: unknown, fallback: string, label: string) {
  const name = text(value, 61) || fallback;
  if (!PARAM.test(name)) throw new ApiError(400, `${label}: use letters, numbers, _ - . or []`);
  return name;
}

function optionalPath(value: unknown, label: string) {
  const path = text(value, 200);
  if (!path) return '';
  try { parsePath(path); } catch (err: any) { throw new ApiError(400, `${label}: ${err.message}`); }
  return path;
}

function oneOf<T extends readonly string[]>(value: unknown, list: T, fallback: T[number], label: string): T[number] {
  const v = text(value, 20) || fallback;
  if (!(list as readonly string[]).includes(v)) throw new ApiError(400, `${label} must be one of ${list.join(', ')}`);
  return v as T[number];
}

/** Check and clean a REST connection's settings. */
export function prepareRestConfig(input: any) {
  const url = parseHttpsUrl(input?.url, 'bookings URL');
  const authType = oneOf(input?.auth?.type, AUTH_TYPES, 'none', 'Sign-in type');
  const auth: any = { type: authType };
  if (authType === 'header') {
    const name = text(input?.auth?.headerName, 61);
    if (!/^[A-Za-z0-9-]{1,60}$/.test(name)) throw new ApiError(400, 'Enter the header name, like X-API-Key');
    if (BLOCKED_HEADERS.has(name.toLowerCase())) throw new ApiError(400, `The ${name} header cannot be used for signing in`);
    auth.headerName = name;
  }

  const p = input?.pagination || {};
  const type = oneOf(p.type, PAGINATION_TYPES, 'none', 'Pages');
  const size = p.size === undefined || p.size === '' ? 100 : Number(p.size);
  if (!Number.isInteger(size) || size < 1 || size > 500) throw new ApiError(400, 'Page size must be 1 to 500');
  const pagination: any = { type };
  if (type === 'page') {
    Object.assign(pagination, {
      pageParam: param(p.pageParam, 'page', 'Page parameter'),
      sizeParam: p.sizeParam === '' ? '' : param(p.sizeParam, 'per_page', 'Page size parameter'),
      size,
      startPage: Number(p.startPage) === 0 ? 0 : 1,
      totalPagesPath: optionalPath(p.totalPagesPath, 'Total pages path'),
      totalPagesHeader: text(p.totalPagesHeader, 60).replace(/[^A-Za-z0-9-]/g, ''),
    });
  } else if (type === 'offset') {
    Object.assign(pagination, { offsetParam: param(p.offsetParam, 'offset', 'Offset parameter'), limitParam: param(p.limitParam, 'limit', 'Limit parameter'), size });
  } else if (type === 'cursor') {
    const cursorPath = optionalPath(p.cursorPath, 'Next cursor path');
    if (!cursorPath) throw new ApiError(400, 'Say where the next-page cursor is in the response, e.g. meta.next_cursor');
    Object.assign(pagination, { cursorParam: param(p.cursorParam, 'cursor', 'Cursor parameter'), cursorPath, sizeParam: p.sizeParam ? param(p.sizeParam, '', 'Page size parameter') : '', size });
  } else if (type === 'nextUrl') {
    Object.assign(pagination, { nextUrlPath: optionalPath(p.nextUrlPath, 'Next page link path'), sizeParam: p.sizeParam ? param(p.sizeParam, '', 'Page size parameter') : '', size });
  }

  const inc = input?.incremental || {};
  const incremental: any = { param: inc.param ? param(inc.param, '', 'Changed-since parameter') : '' };
  if (incremental.param) {
    incremental.format = oneOf(inc.format, FORMATS, 'iso', 'Time format');
    incremental.cursorFrom = oneOf(inc.cursorFrom, ['field', 'response'] as const, 'field', 'Next start time');
    if (incremental.cursorFrom === 'response') {
      incremental.responsePath = optionalPath(inc.responsePath, 'Response cursor path');
      if (!incremental.responsePath) throw new ApiError(400, 'Say where the app returns its next "changed since" value');
    }
  }

  const reserved = [pagination.pageParam, pagination.sizeParam, pagination.offsetParam, pagination.limitParam, pagination.cursorParam, incremental.param].filter(Boolean);
  const query = cleanQuery(input?.query, reserved);
  // A query string typed into the URL counts as fixed parameters too.
  for (const [k, v] of url.searchParams) if (!(k in query)) query[k] = v;
  if (Object.keys(query).length > 20) throw new ApiError(400, 'At most 20 fixed query parameters');
  for (const k of Object.keys(query)) {
    if (reserved.includes(k)) throw new ApiError(400, `"${k}" is set by GarageBabu; remove it from the URL`);
    if (/key|secret|token|pass/i.test(k)) throw new ApiError(400, `Put "${k}" in the sign-in settings, not in the URL, so it is stored encrypted`);
  }
  url.search = '';

  const statusMap: Record<string, string> = {};
  if (input?.statusMap && typeof input.statusMap === 'object' && !Array.isArray(input.statusMap)) {
    const entries = Object.entries(input.statusMap).slice(0, 51);
    if (entries.length > 50) throw new ApiError(400, 'At most 50 status translations');
    for (const [theirs, ours] of entries) {
      const key = text(theirs, 60);
      const value = text(ours, 40).toLowerCase();
      if (key && value) statusMap[key] = value;
    }
  }

  const config = {
    url: url.toString(),
    auth,
    query,
    records: { path: optionalPath(input?.records?.path, 'Records path') },
    pagination,
    incremental,
    timezone: timezoneOf(input?.timezone),
    mapping: validateMapping(input?.mapping),
    statusMap,
  };
  return { config, url: config.url };
}

function headersFor(config: any, secret: Record<string, string>) {
  switch (config.auth?.type) {
    case 'bearer': return { Authorization: `Bearer ${secret.token}` };
    case 'header': return { [config.auth.headerName]: secret.token };
    case 'basic': return { Authorization: basic(secret.username, secret.password) };
    default: return {};
  }
}

function formatSince(iso: string, format: string) {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  if (format === 'unix') return String(Math.floor(t / 1000));
  if (format === 'unix_ms') return String(t);
  return new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function sameOrigin(link: string, config: any) {
  const base = new URL(config.url);
  const next = new URL(link, base);
  if (next.origin !== base.origin) throw new SyncError("The next-page link points to a different site, so it wasn't followed.", 'config');
  return next;
}

function buildUrl(config: any, sinceParam: string, state: any) {
  const p = config.pagination;
  if (p.type === 'nextUrl' && state) return sameOrigin(String(state), config);
  const url = new URL(config.url);
  for (const [k, v] of Object.entries(config.query || {})) url.searchParams.set(k, String(v));
  if (config.incremental?.param && sinceParam) url.searchParams.set(config.incremental.param, sinceParam);
  if (p.type === 'page') {
    url.searchParams.set(p.pageParam, String(state));
    if (p.sizeParam) url.searchParams.set(p.sizeParam, String(p.size));
  } else if (p.type === 'offset') {
    url.searchParams.set(p.offsetParam, String(state));
    url.searchParams.set(p.limitParam, String(p.size));
  } else if (p.type === 'cursor') {
    if (state) url.searchParams.set(p.cursorParam, String(state));
    if (p.sizeParam) url.searchParams.set(p.sizeParam, String(p.size));
  } else if (p.type === 'nextUrl' && p.sizeParam) {
    url.searchParams.set(p.sizeParam, String(p.size));
  }
  return url;
}

const firstState = (config: any) => {
  const p = config.pagination;
  if (p.type === 'page') return p.startPage;
  if (p.type === 'offset') return 0;
  return '';
};

function linkHeaderNext(header: string | null) {
  if (!header) return '';
  for (const part of header.split(',').slice(0, 10)) {
    const m = part.match(/<([^>]{1,2000})>\s*;(?:[^,]*?)rel="?([^";]+)"?/i);
    if (m && m[2].split(/\s+/).includes('next')) return m[1];
  }
  return '';
}

/** The next paging state, or null when this was the last page. */
function nextState(config: any, state: any, body: any, headers: Headers, count: number) {
  const p = config.pagination;
  if (p.type === 'none' || count === 0) return null;
  if (p.type === 'page') {
    let total = NaN;
    if (p.totalPagesPath) total = parseInt(String(getPath(body, p.totalPagesPath) ?? ''), 10);
    if (Number.isNaN(total) && p.totalPagesHeader) total = parseInt(headers.get(p.totalPagesHeader) || '', 10);
    if (Number.isFinite(total)) return state >= p.startPage + total - 1 ? null : state + 1;
    return count < p.size ? null : state + 1;
  }
  if (p.type === 'offset') return count < p.size ? null : state + count;
  if (p.type === 'cursor') {
    const token = getPath(body, p.cursorPath);
    if (token === undefined || token === null || token === '' || token === false) return null;
    const next = String(token).slice(0, 2000);
    return next === state ? null : next;
  }
  if (p.type === 'nextUrl') {
    const link = p.nextUrlPath ? getPath(body, p.nextUrlPath) : linkHeaderNext(headers.get('link'));
    if (!link || typeof link !== 'string') return null;
    return sameOrigin(link, config).toString();
  }
  return null;
}

function extract(config: any, body: any) {
  const path = config.records?.path || '';
  const list = path ? getPath(body, path) : body;
  if (!Array.isArray(list)) throw notAList(path);
  return list;
}

function mapOne(config: any, raw: unknown, importFrom: string): MappedRecord {
  const order = mapRecord(raw, config.mapping, { timezone: config.timezone, statusMap: config.statusMap });
  const record: MappedRecord = withChecks(raw, order, Boolean(config.incremental?.param && config.incremental.cursorFrom === 'field'));
  // Without a "changed since" parameter the app sends everything; honour the import start date here.
  if (importFrom && !config.incremental?.param) {
    const when = order.createdAt || order.modifiedAt;
    if (when && new Date(when).getTime() < new Date(importFrom).getTime()) record.skip = 'Before the import start date';
  }
  return record;
}

export const restConnector: Connector = {
  type: 'rest',

  prepareConfig: (input: any) => prepareRestConfig(input),

  prepareSecret(input: any, config: any, previous) {
    const type = config.auth?.type;
    if (type === 'none') return { secret: {}, hint: '' };
    if (type === 'basic') {
      const username = input?.username !== undefined && String(input.username).trim() !== '' ? secretText(input.username, 'user name', { max: 200 }) : previous?.username;
      const password = input?.password !== undefined && String(input.password) !== '' ? secretText(input.password, 'password') : previous?.password;
      if (!username || !password) return null;
      return { secret: { username, password }, hint: `${username.slice(0, 40)} · ${hintOf(password)}` };
    }
    const given = input?.token !== undefined && String(input.token).trim() !== '';
    const token = given ? secretText(input.token, type === 'header' ? 'header value' : 'token') : previous?.token;
    if (!token) return null;
    return { secret: { token }, hint: hintOf(token) };
  },

  needsSecret: (config: any) => config.auth?.type !== 'none',

  async pull(ctx: PullContext) {
    const config = ctx.config;
    const inc = config.incremental || {};
    const resume = ctx.resume && typeof ctx.resume === 'object' ? ctx.resume : null;
    let sinceParam: string;
    if (resume) sinceParam = text(resume.sinceParam, 2000);
    else if (!inc.param) sinceParam = '';
    else if (ctx.cursor) sinceParam = inc.cursorFrom === 'response' ? ctx.cursor : formatSince(oneSecondBefore(ctx.cursor), inc.format);
    else sinceParam = ctx.importFrom ? formatSince(ctx.importFrom, inc.format) : '';

    let state: any = resume ? resume.next : firstState(config);
    let maxSeen = resume ? text(resume.maxSeen, 40) : '';
    let respCursor = resume ? text(resume.respCursor, 2000) : '';
    let pages = 0;
    const headers = headersFor(config, ctx.secret);

    for (;;) {
      if (pages >= ctx.maxPages) {
        await ctx.checkpoint({ resume: { sinceParam, next: state, maxSeen, respCursor } });
        return { pages, complete: false };
      }
      const url = buildUrl(config, sinceParam, state);
      const res = await getJson(url, headers);
      failForStatus(res, 'app');
      const list = extract(config, res.body);
      const records = list.map((raw: unknown) => mapOne(config, raw, ctx.importFrom));
      await ctx.ingest(records);
      pages += 1;
      for (const r of records) if (r.order.modifiedAt) maxSeen = laterIso(maxSeen, r.order.modifiedAt);
      if (inc.cursorFrom === 'response' && inc.responsePath) {
        const value = getPath(res.body, inc.responsePath);
        if (value !== undefined && value !== null && value !== '') respCursor = String(value).slice(0, 2000);
      }
      const next = nextState(config, state, res.body, res.headers, list.length);
      if (next === null) break;
      state = next;
      await ctx.checkpoint({ resume: { sinceParam, next: state, maxSeen, respCursor } });
    }
    const cursor = inc.cursorFrom === 'response' ? respCursor || ctx.cursor : laterIso(ctx.cursor, maxSeen);
    await ctx.checkpoint({ cursor, resume: null });
    return { pages, complete: true };
  },

  async sample(ctx, limit) {
    const config = ctx.config;
    const url = buildUrl(config, '', firstState(config));
    const res = await getJson(url, headersFor(config, ctx.secret));
    failForStatus(res, 'app');
    const list = extract(config, res.body);
    return { total: null, records: list.slice(0, limit).map((raw: unknown) => mapOne(config, raw, '')), requestUrl: displayUrl(url) };
  },
};
