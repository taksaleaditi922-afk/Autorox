// ---------------------------------------------------------------------------
// "GarageBabu booking feed v1": the contract for apps a workshop builds or
// controls. Reference: integrations/booking-feed/README.md and openapi.yaml
//
//   GET <url>?since=<cursor>&page=N&per_page=100     Authorization: Bearer <key>
//   -> { version, page, perPage, total, totalPages, nextSince, bookings: [order] }
//
// `since` means changed at or after. Orders are already in GarageBabu's shape.
// The cursor moves only after a whole run; the page reached is saved, so a run
// stopped by the page limit carries on next time.
// ---------------------------------------------------------------------------
import ApiError from '../../utils/ApiError.js';
import { getJson, failForStatus, parseHttpsUrl, SyncError } from './http.js';
import { toUtcIso } from './mapping.js';
import { displayUrl, hintOf, laterIso, notAList, secretText, text, withChecks } from './common.js';
import type { Connector, MappedRecord, PullContext } from './types.js';

const PER_PAGE = 100;

function pageUrl(base: string, since: string, page: number, perPage = PER_PAGE) {
  const url = new URL(base);
  if (since) url.searchParams.set('since', since);
  else url.searchParams.delete('since');
  url.searchParams.set('page', String(page));
  url.searchParams.set('per_page', String(perPage));
  return url;
}

async function fetchPage(config: any, secret: Record<string, string>, since: string, page: number, perPage = PER_PAGE) {
  const url = pageUrl(config.url, since, page, perPage);
  const res = await getJson(url, { Authorization: `Bearer ${secret.token}` });
  failForStatus(res, 'booking feed');
  if (!res.body || !Array.isArray(res.body.bookings)) throw notAList('bookings');
  return { url, body: res.body };
}

/** Feed orders come in GarageBabu's shape; tidy the times and check the required fields. */
export function feedRecord(raw: any): MappedRecord {
  const order = raw && typeof raw === 'object' ? { ...raw } : {};
  if (order.id !== undefined && order.id !== null) order.id = String(order.id);
  if (order.status) order.status = String(order.status).toLowerCase();
  const modified = toUtcIso(order.modifiedAt);
  if (modified) order.modifiedAt = modified;
  else delete order.modifiedAt;
  return withChecks(raw, order, true);
}

export const feedConnector: Connector = {
  type: 'feed',

  prepareConfig(input: any) {
    const url = parseHttpsUrl(input?.url, 'feed link').toString();
    return { config: { url }, url };
  },

  prepareSecret(input: any, _config: any, previous) {
    const token = input?.token;
    if (token === undefined || token === null || String(token).trim() === '') {
      return previous?.token ? { secret: { token: previous.token }, hint: hintOf(previous.token) } : null;
    }
    const value = secretText(token, 'feed key', { min: 16, max: 300 });
    if (/\s/.test(value)) throw new ApiError(400, 'The feed key cannot contain spaces. Copy it again.');
    return { secret: { token: value }, hint: hintOf(value) };
  },

  needsSecret: () => true,

  async pull(ctx: PullContext) {
    const resume = ctx.resume && typeof ctx.resume === 'object' ? ctx.resume : null;
    const since = resume ? text(resume.since, 60) : ctx.cursor || ctx.importFrom || '';
    let page = resume ? Math.max(1, parseInt(resume.next, 10) || 1) : 1;
    let nextSince = resume ? text(resume.nextSince, 60) : '';
    let maxSeen = resume ? text(resume.maxSeen, 40) : '';
    let pages = 0;
    let totalPages = page;

    while (page <= totalPages) {
      if (pages >= ctx.maxPages) {
        await ctx.checkpoint({ resume: { since, next: page, nextSince, maxSeen } });
        return { pages, complete: false };
      }
      const { body } = await fetchPage(ctx.config, ctx.secret, since, page);
      pages += 1;
      totalPages = Math.max(1, parseInt(body.totalPages, 10) || 1);
      const records = body.bookings.map(feedRecord);
      await ctx.ingest(records);
      for (const r of records) if (r.order.modifiedAt) maxSeen = laterIso(maxSeen, r.order.modifiedAt);
      if (typeof body.nextSince === 'string' && body.nextSince.trim()) nextSince = body.nextSince.trim().slice(0, 60);
      if (!body.bookings.length) break;
      page += 1;
      if (page <= totalPages) await ctx.checkpoint({ resume: { since, next: page, nextSince, maxSeen } });
    }
    // The whole result set was read: move the cursor (the feed's own value, else the newest change seen).
    await ctx.checkpoint({ cursor: nextSince || maxSeen || since, resume: null });
    return { pages, complete: true };
  },

  async sample(ctx, limit) {
    const { url, body } = await fetchPage(ctx.config, ctx.secret, '', 1, Math.max(1, Math.min(limit, 20)));
    const total = Number.isFinite(Number(body.total)) ? Number(body.total) : null;
    return { total, records: body.bookings.slice(0, limit).map(feedRecord), requestUrl: displayUrl(url) };
  },
};

export { SyncError };
