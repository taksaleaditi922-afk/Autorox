// ---------------------------------------------------------------------------
// WooCommerce stores: read orders with a read-only REST key.
// Reference: integrations/woocommerce/README.md, gocarclinic.json
//
//   GET {store}/wp-json/wc/v3/orders?status=…&orderby=modified&order=asc
//       &per_page=100&page=N&dates_are_gmt=true&modified_after=<cursor − 1 s>
//   Authorization: Basic <consumer key:secret>
//
// Paging is by the last-modified time (keyset): after each page the cursor
// moves to the newest change seen and page 1 is asked again from there; pages
// are only stepped through when a whole page shares one modified time.
// ---------------------------------------------------------------------------
import ApiError from '../../utils/ApiError.js';
import { basic, failForStatus, getJson, parseHttpsUrl, SyncError } from './http.js';
import { flattenText, mapRecord, missingRequired, splitBySeparator, validateMapping } from './mapping.js';
import { displayUrl, hintOf, laterIso, notAList, oneSecondBefore, secretText, text, timezoneOf } from './common.js';
import type { Connector, MappedRecord, PullContext } from './types.js';

const PER_PAGE = 100;
export const WOO_DEFAULT_STATUSES = ['processing', 'on-hold', 'completed', 'cancelled', 'refunded', 'failed'];
const ITEM_PARTS = ['', 'service', 'vehicle.make', 'vehicle.model', 'vehicle.fuelType', 'vehicle.year', 'vehicle.label'];

/** How a WooCommerce order maps onto a booking before any store-specific fields. */
export const WOO_BASE_MAPPING: Record<string, any> = {
  id: 'id',
  number: 'number',
  status: 'status',
  createdAt: '_gb.created',
  modifiedAt: '_gb.modified',
  url: { template: '{_gb.base}/wp-admin/admin.php?page=wc-orders&action=edit&id={id}' },
  'customer.name': { join: ['billing.first_name', 'billing.last_name'], sep: ' ' },
  'customer.phone': { first: ['billing.phone', 'shipping.phone'] },
  'customer.email': 'billing.email',
  'customer.address': { join: ['billing.address_1', 'billing.address_2'], sep: ', ' },
  'customer.city': 'billing.city',
  'customer.state': 'billing.state',
  'customer.pincode': 'billing.postcode',
  'totals.discount': 'discount_total',
  'totals.shipping': 'shipping_total',
  'totals.tax': 'total_tax',
  'totals.total': 'total',
  'totals.currency': 'currency',
  'payment.method': 'payment_method',
  'payment.title': 'payment_method_title',
  'payment.paid': '_gb.paid',
  'payment.transactionId': 'transaction_id',
  note: 'customer_note',
};

/** Store presets: connection settings for stores GarageBabu already knows. */
export const WOO_PRESETS: Record<string, { label: string; source: string; storeUrl: string; config: any }> = {
  gocarclinic: {
    label: 'GoCarClinic',
    source: 'gocarclinic',
    storeUrl: 'https://gocarclinic.com',
    config: {
      statuses: WOO_DEFAULT_STATUSES,
      timezone: 'Asia/Kolkata',
      fields: {
        'booking.dateTime': { first: ['meta:billing_date_time', 'meta:_billing_date_time'] },
        'booking.mode': { first: ['meta:billing_mode', 'meta:_billing_mode'] },
        'vehicle.registrationNumber': 'meta:_gcc_vehicle_reg',
        'location.address': 'meta:_wcfmmp_user_location',
        'location.lat': 'meta:_wcfmmp_user_location_lat',
        'location.lng': 'meta:_wcfmmp_user_location_lng',
        'location.details': 'meta:_gcc_service_address_details',
      },
      itemName: { separator: [' – ', ' — '], parts: ['service', 'vehicle.make', 'vehicle.fuelType', 'vehicle.model'] },
      membership: { nameContains: 'Membership', productIds: [332600, 332605, 332607] },
      skip: { membershipOnlyWithoutDate: true },
    },
  },
};

/** "https://shop.example.com/wp-json/wc/v3" → "https://shop.example.com". */
export function storeBase(raw: unknown) {
  const url = parseHttpsUrl(raw, 'store link');
  url.search = '';
  let path = url.pathname.replace(/\/+$/, '');
  path = path.replace(/\/(wp-json|wp-admin|index\.php)(\/.*)?$/i, '').replace(/\/+$/, '');
  return `${url.origin}${path}`;
}

function separators(value: unknown) {
  const list = (Array.isArray(value) ? value : value === undefined || value === null || value === '' ? [] : [value]).map((s) => String(s));
  if (list.length > 5 || list.some((s) => !s.length || s.length > 10)) throw new ApiError(400, 'Item name separator: the text between parts, like " – " (up to 5)');
  return list;
}

export function prepareWooConfig(input: any, previous: any = {}) {
  const presetId = text(input?.preset ?? previous?.preset, 40);
  const preset = presetId ? WOO_PRESETS[presetId] : null;
  if (presetId && !preset) throw new ApiError(400, 'Unknown store preset');
  const base = { ...(preset?.config || {}), ...(previous || {}) };
  const pick = (key: string) => (input?.[key] !== undefined ? input[key] : base[key]);

  const storeUrl = storeBase(input?.storeUrl ?? previous?.storeUrl ?? preset?.storeUrl);
  const rawStatuses = pick('statuses');
  const statuses = (Array.isArray(rawStatuses) && rawStatuses.length ? rawStatuses : WOO_DEFAULT_STATUSES).map((s: unknown) => text(s, 41).toLowerCase());
  if (statuses.length > 15 || statuses.some((s: string) => !/^[a-z0-9_-]{1,40}$/.test(s))) throw new ApiError(400, 'Order statuses: use WooCommerce status names like processing, completed');

  const fieldsInput = pick('fields') || {};
  if (fieldsInput && typeof fieldsInput === 'object' && 'items' in fieldsInput) throw new ApiError(400, 'Order items come from WooCommerce directly; remove "items" from the fields');
  const fields = validateMapping(fieldsInput, { allowEmpty: true });

  const itemNameInput = pick('itemName') || {};
  const parts = (Array.isArray(itemNameInput.parts) ? itemNameInput.parts : []).map((p: unknown) => text(p, 30));
  if (parts.length > 6 || parts.some((p: string) => !ITEM_PARTS.includes(p))) throw new ApiError(400, `Item name parts: use ${ITEM_PARTS.filter(Boolean).join(', ')}`);
  const itemName = { separator: separators(itemNameInput.separator), parts };

  const m = pick('membership') || {};
  const productIds = (Array.isArray(m.productIds) ? m.productIds : []).map((id: unknown) => Number(id));
  if (productIds.length > 50 || productIds.some((id: number) => !Number.isInteger(id) || id <= 0)) throw new ApiError(400, 'Membership products: give WooCommerce product ids (numbers)');
  const membership = { nameContains: text(m.nameContains, 40), productIds };
  const skip = { membershipOnlyWithoutDate: Boolean((pick('skip') || {}).membershipOnlyWithoutDate) };

  const config = { storeUrl, preset: presetId, statuses, timezone: timezoneOf(pick('timezone')), fields, itemName, membership, skip };
  return { config, url: storeUrl };
}

const gmt = (value: unknown) => {
  const v = text(value, 40);
  if (!v) return '';
  return /[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : `${v}Z`;
};

/** Turn one WooCommerce order into a booking order. */
export function wooRecord(raw: any, config: any): MappedRecord {
  const augmented = {
    ...(raw && typeof raw === 'object' ? raw : {}),
    _gb: { created: gmt(raw?.date_created_gmt), modified: gmt(raw?.date_modified_gmt), paid: Boolean(raw?.date_paid_gmt || raw?.date_paid), base: config.storeUrl },
  };
  const order = mapRecord(augmented, { ...WOO_BASE_MAPPING, ...(config.fields || {}) }, { timezone: config.timezone });

  const lines = Array.isArray(raw?.line_items) ? raw.line_items.slice(0, 50) : [];
  const fromName: Record<string, string> = {};
  const nameNeedle = (config.membership?.nameContains || '').toLowerCase();
  const memberIds = new Set((config.membership?.productIds || []).map(Number));
  order.items = lines.map((li: any) => {
    const fullName = flattenText(li?.name).slice(0, 200);
    const isMembership = memberIds.has(Number(li?.product_id)) || memberIds.has(Number(li?.variation_id)) || Boolean(nameNeedle && fullName.toLowerCase().includes(nameNeedle));
    const item: any = { fullName, name: fullName, qty: Number(li?.quantity) || 1, total: Number(li?.total) || 0, sku: text(li?.sku, 120), kind: isMembership ? 'membership' : 'service' };
    const parts = config.itemName?.parts || [];
    if (parts.length && config.itemName.separator?.length) {
      const pieces = splitBySeparator(fullName, config.itemName.separator);
      if (pieces.length > 1) {
        parts.forEach((target: string, i: number) => {
          const value = pieces[i];
          if (!value || !target) return;
          if (target === 'service') item.name = value;
          else if (!isMembership && !fromName[target]) fromName[target] = value;
        });
      }
    }
    return item;
  }).filter((item: any) => item.fullName);

  // Vehicle details written into the service name ("Car Service – Maruti – Petrol – Swift").
  order.vehicle = order.vehicle || {};
  for (const [path, value] of Object.entries(fromName)) {
    const key = path.split('.')[1];
    if (!order.vehicle[key]) order.vehicle[key] = value;
  }
  if (!order.vehicle.label) {
    const label = [order.vehicle.make, order.vehicle.model, order.vehicle.fuelType].filter(Boolean).join(' ');
    if (label) order.vehicle.label = label;
  }

  const record: MappedRecord = { raw, order, missing: missingRequired(order, { needModified: true }) };
  if (config.skip?.membershipOnlyWithoutDate && order.items.length && order.items.every((i: any) => i.kind === 'membership') && !order.booking?.dateTime) {
    record.skip = 'Membership purchase with no booking date';
  }
  return record;
}

function ordersUrl(config: any, params: Record<string, string>) {
  const url = new URL(`${config.storeUrl}/wp-json/wc/v3/orders`);
  for (const [k, v] of Object.entries(params)) if (v !== '') url.searchParams.set(k, v);
  return url;
}

const wooTime = (iso: string) => new Date(iso).toISOString().replace(/\.\d{3}Z$/, '');

async function fetchOrders(config: any, secret: Record<string, string>, url: URL) {
  if (!secret?.consumerKey || !secret?.consumerSecret) throw new SyncError('Waiting for approval: connect this store in WooCommerce, or paste a read-only key.', 'auth');
  const res = await getJson(url, { Authorization: basic(secret.consumerKey, secret.consumerSecret) });
  if (res.status === 404 && /rest_no_route/.test(String(res.body?.code || ''))) {
    throw new SyncError("WooCommerce's REST API was not found at this store link. Check the link, and that WordPress permalinks are not set to Plain.", 'not_found', 404);
  }
  if (res.status === 404 && !res.body) throw new SyncError('Nothing was found at this store link. Check the link, and that WordPress permalinks are not set to Plain.', 'not_found', 404);
  if (res.status === 401 || res.status === 403) {
    throw new SyncError(`Check the login: WooCommerce refused the key (${res.status}). Connect again, or paste a new read-only key.`, 'auth', res.status);
  }
  failForStatus(res, 'WooCommerce store');
  if (!Array.isArray(res.body)) throw notAList('');
  return res;
}

export const wooConnector: Connector = {
  type: 'woocommerce',

  prepareConfig: (input: any, previous?: any) => prepareWooConfig(input, previous),

  prepareSecret(input: any, _config: any, previous) {
    const keyGiven = input?.consumerKey !== undefined && String(input.consumerKey).trim() !== '';
    const secretGiven = input?.consumerSecret !== undefined && String(input.consumerSecret).trim() !== '';
    if (!keyGiven && !secretGiven) {
      return previous?.consumerKey && previous?.consumerSecret ? { secret: { consumerKey: previous.consumerKey, consumerSecret: previous.consumerSecret }, hint: hintOf(previous.consumerKey) } : null;
    }
    if (!keyGiven || !secretGiven) throw new ApiError(400, 'Paste both the consumer key and the consumer secret');
    const consumerKey = secretText(input.consumerKey, 'consumer key', { max: 100 });
    const consumerSecret = secretText(input.consumerSecret, 'consumer secret', { max: 100 });
    if (!/^ck_[A-Za-z0-9]{20,80}$/.test(consumerKey)) throw new ApiError(400, 'The consumer key starts with ck_. Copy it again from WooCommerce → Settings → Advanced → REST API.');
    if (!/^cs_[A-Za-z0-9]{20,80}$/.test(consumerSecret)) throw new ApiError(400, 'The consumer secret starts with cs_. Copy it again from WooCommerce.');
    return { secret: { consumerKey, consumerSecret }, hint: hintOf(consumerKey) };
  },

  needsSecret: () => true,

  async pull(ctx: PullContext) {
    const config = ctx.config;
    let cursor = ctx.cursor || ctx.importFrom || '';
    let page = 1;
    let pages = 0;
    for (;;) {
      if (pages >= ctx.maxPages) return { pages, complete: false };
      const url = ordersUrl(config, {
        status: config.statuses.join(','),
        orderby: 'modified',
        order: 'asc',
        per_page: String(PER_PAGE),
        page: String(page),
        dates_are_gmt: 'true',
        modified_after: cursor ? wooTime(oneSecondBefore(cursor)) : '',
      });
      const res = await fetchOrders(config, ctx.secret, url);
      const records = res.body.map((raw: any) => wooRecord(raw, config));
      await ctx.ingest(records);
      pages += 1;
      let newest = cursor;
      for (const r of records) if (r.order.modifiedAt) newest = laterIso(newest, r.order.modifiedAt);
      if (res.body.length < PER_PAGE) {
        await ctx.checkpoint({ cursor: newest, resume: null });
        return { pages, complete: true };
      }
      if (newest !== cursor) {
        cursor = newest;
        page = 1;
        await ctx.checkpoint({ cursor });
      } else {
        page += 1;
      }
    }
  },

  async sample(ctx, limit) {
    const config = ctx.config;
    const url = ordersUrl(config, { status: config.statuses.join(','), orderby: 'date', order: 'desc', per_page: String(Math.max(1, Math.min(limit, 20))), page: '1' });
    const res = await fetchOrders(config, ctx.secret, url);
    const total = parseInt(res.headers.get('x-wp-total') || '', 10);
    return { total: Number.isFinite(total) ? total : null, records: res.body.slice(0, limit).map((raw: any) => wooRecord(raw, config)), requestUrl: displayUrl(url) };
  },
};
