// ---------------------------------------------------------------------------
// Connections end to end: a fake WooCommerce store (GoCarClinic preset), a
// fake GarageBabu booking feed and a fake REST API, against a real MongoDB
// replica set.
//
//   TEST_MONGODB_URI="mongodb://127.0.0.1:27099/?replicaSet=rs0" npx vitest run src/services/bookingSync
// ---------------------------------------------------------------------------
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http, { type Server } from 'node:http';
import mongoose from 'mongoose';

const uri = process.env.TEST_MONGODB_URI;
const FEED_KEY = 'feed_0123456789abcdef0123456789abcdef';
const CK = `ck_${'a1'.repeat(20)}`;
const CS = `cs_${'b2'.repeat(20)}`;
const REST_TOKEN = 'rest-token-9f8e7d6c5b4a';

// --- Fake data ---------------------------------------------------------------

const feedBooking = (id: number, modifiedAt: string, extra: any = {}) => ({
  id: String(id),
  number: String(id),
  status: 'confirmed',
  createdAt: modifiedAt,
  modifiedAt,
  booking: { dateTime: '2027-01-05T10:00:00+05:30', mode: 'walk-in' },
  customer: { name: `Feed Customer ${id}`, phone: `97000000${String(id).slice(-2)}` },
  vehicle: { registrationNumber: `MH01AA${String(id).padStart(4, '0')}`, make: 'Hyundai', model: 'i20' },
  items: [{ name: 'AC service', qty: 1, total: 1499 }],
  totals: { total: 1499, currency: 'INR' },
  ...extra,
});

const pad = (n: number) => String(n).padStart(2, '0');
/** WooCommerce orders; several share a modified second to exercise page stepping. */
function wooOrder(id: number, minute: number, second = 0, extra: any = {}) {
  const modified = `2026-12-20T10:${pad(minute)}:${pad(second)}`;
  return {
    id,
    number: String(id),
    status: 'processing',
    date_created_gmt: modified,
    date_modified_gmt: modified,
    date_paid_gmt: null,
    currency: 'INR',
    total: '2499.00',
    discount_total: '0.00',
    shipping_total: '0.00',
    total_tax: '0.00',
    payment_method: 'cod',
    payment_method_title: 'Cash on delivery',
    transaction_id: '',
    customer_note: '',
    billing: { first_name: 'Woo', last_name: `Customer ${id}`, phone: `98${String(id).padStart(8, '0')}`, email: `c${id}@example.com`, address_1: 'MG Road', address_2: '', city: 'Pune', state: 'MH', postcode: '411001' },
    shipping: {},
    meta_data: [
      { id: 1, key: '_billing_date_time', value: '2027-01-10 13:15:00' },
      { id: 2, key: '_billing_mode', value: 'Doorstep' },
      { id: 3, key: '_gcc_vehicle_reg', value: `MH12AB${String(id).slice(-4)}` },
    ],
    line_items: [{ id: 1, name: 'General Service – Maruti – Petrol – Swift', product_id: 101, variation_id: 0, quantity: 1, total: '2499.00', sku: 'gs' }],
    _links: { self: [{ href: 'x' }] },
    ...extra,
  };
}

describe.skipIf(!uri)('connections: pulling bookings from other apps', () => {
  let server: Server;
  let fake: Server;
  let base: string;
  let fakeBase: string;
  let owner: { token: string; tenant: any };
  const dbName = `booking_sync_test_${Date.now()}`;
  const seen: Array<{ path: string; query: Record<string, string>; auth: string }> = [];
  let down = false;
  let feedPages: any[][] = [];
  let wooOrders: any[] = [];
  let restRecords: any[] = [];

  const rewind = async () => {
    const { runUnscoped } = await import('../tenancy/context.js');
    const BookingConnection = (await import('../models/BookingConnection.js')).default;
    await runUnscoped(() => BookingConnection.updateMany({}, { $set: { lastSyncAt: new Date(Date.now() - 10 * 60 * 1000) } }));
  };

  const call = async (method: string, path: string, token?: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: response.status, body: json, text };
  };

  const login = async (email: string, password: string) => (await call('POST', '/api/auth/login', undefined, { email, password })).body;

  beforeAll(async () => {
    process.env.BOOKING_SYNC_ALLOW_INSECURE = 'true';
    fake = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://x');
      const query = Object.fromEntries(url.searchParams);
      seen.push({ path: url.pathname, query, auth: String(req.headers.authorization || req.headers['x-api-key'] || '') });
      res.setHeader('Content-Type', 'application/json');
      if (down) { res.statusCode = 502; return res.end('{"code":"bad_gateway"}'); }

      if (url.pathname === '/feed') {
        if (req.headers.authorization !== `Bearer ${FEED_KEY}`) { res.statusCode = 401; return res.end('{"error":"unauthorized"}'); }
        const page = Math.max(1, parseInt(query.page || '1', 10));
        const perPage = parseInt(query.per_page || '100', 10);
        const all = feedPages.flat();
        const list = perPage < 100 ? all.slice(0, perPage) : feedPages[page - 1] || [];
        return res.end(JSON.stringify({ version: 1, page, perPage, total: all.length, totalPages: feedPages.length || 1, bookings: list }));
      }

      if (url.pathname === '/shop/wp-json/wc/v3/orders') {
        const expected = `Basic ${Buffer.from(`${CK}:${CS}`).toString('base64')}`;
        if (req.headers.authorization !== expected) { res.statusCode = 401; return res.end('{"code":"woocommerce_rest_cannot_view"}'); }
        const statuses = (query.status || '').split(',');
        let list = wooOrders.filter((o) => statuses.includes(o.status));
        if (query.modified_after) list = list.filter((o) => new Date(`${o.date_modified_gmt}Z`).getTime() > new Date(`${query.modified_after}Z`).getTime());
        if (query.orderby === 'modified') list.sort((a, b) => a.date_modified_gmt.localeCompare(b.date_modified_gmt) || a.id - b.id);
        else list.sort((a, b) => b.id - a.id);
        const perPage = parseInt(query.per_page || '10', 10);
        const page = parseInt(query.page || '1', 10);
        res.setHeader('X-WP-Total', String(list.length));
        res.setHeader('X-WP-TotalPages', String(Math.ceil(list.length / perPage)));
        return res.end(JSON.stringify(list.slice((page - 1) * perPage, page * perPage)));
      }

      if (url.pathname === '/api/v2/bookings') {
        if (req.headers['x-api-key'] !== REST_TOKEN) { res.statusCode = 403; return res.end('{"detail":"forbidden"}'); }
        let list = restRecords;
        if (query.updatedSince) list = list.filter((r) => r.updatedAt >= Number(query.updatedSince));
        const start = query.cursor ? Number(Buffer.from(query.cursor, 'base64url').toString()) : 0;
        const slice = list.slice(start, start + 2);
        const next = start + 2 < list.length ? Buffer.from(String(start + 2)).toString('base64url') : null;
        return res.end(JSON.stringify({ data: slice, meta: { nextCursor: next } }));
      }
      res.statusCode = 404;
      return res.end('{"code":"rest_no_route"}');
    });
    await new Promise<void>((resolve) => { fake.listen(0, '127.0.0.1', resolve); });
    const fakeAddress = fake.address();
    fakeBase = `http://127.0.0.1:${typeof fakeAddress === 'object' && fakeAddress ? fakeAddress.port : 0}`;

    const target = new URL(uri!);
    target.pathname = `/${dbName}`;
    process.env.MONGODB_URI = target.toString();
    await mongoose.connect(target.toString());
    const app = (await import('../app.js')).default;
    await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).createIndexes()));
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    const address = server.address();
    base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;

    const signup = await call('POST', '/api/auth/signup', undefined, { workshopName: 'GoCarClinic', name: 'GCC Owner', email: 'owner@gcc.test', phone: '9000000001', password: 'password123' });
    expect(signup.status).toBe(201);
    owner = { token: signup.body.accessToken, tenant: signup.body.tenant };
  }, 60000);

  afterAll(async () => {
    delete process.env.BOOKING_SYNC_ALLOW_INSECURE;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (fake) await new Promise<void>((resolve) => fake.close(() => resolve()));
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  // --- WooCommerce / GoCarClinic --------------------------------------------------

  let wooId = '';

  it('adds GoCarClinic from the preset and waits for approval in the store', async () => {
    const added = await call('POST', '/api/integrations/connections', owner.token, { type: 'woocommerce', config: { preset: 'gocarclinic', storeUrl: `${fakeBase}/shop/` } });
    expect(added.status, added.text).toBe(201);
    wooId = added.body.data.id;
    expect(added.body.data).toMatchObject({ label: 'GoCarClinic', source: 'gocarclinic', status: 'awaiting_approval', preset: 'gocarclinic', hasSecret: false });
    expect(added.body.data.config.storeUrl).toBe(`${fakeBase}/shop`);
    expect(added.body.data.config.fields['vehicle.registrationNumber']).toBe('meta:_gcc_vehicle_reg');
    // Only one GoCarClinic per workshop.
    expect((await call('POST', '/api/integrations/connections', owner.token, { type: 'woocommerce', config: { preset: 'gocarclinic', storeUrl: `${fakeBase}/shop` } })).status).toBe(409);
    // Syncing without a key does nothing harmful.
    const sync = await call('POST', `/api/integrations/connections/${wooId}/sync`, owner.token);
    expect(sync.body.data.status).toBe('not_configured');
  });

  it('takes a read-only key through the WooCommerce approval flow', async () => {
    const start = await call('POST', `/api/integrations/connections/${wooId}/authorize`, owner.token);
    expect(start.status, start.text).toBe(200);
    const link = new URL(start.body.data.url);
    expect(link.pathname).toBe('/shop/wc-auth/v1/authorize');
    expect(link.searchParams.get('scope')).toBe('read');
    expect(link.searchParams.get('callback_url')).toMatch(/\/api\/integrations\/woocommerce\/callback$/);
    expect(link.searchParams.get('return_url')).toContain(`/settings?tab=integrations&wc_connection=${wooId}`);
    const state = link.searchParams.get('user_id')!;

    expect((await call('POST', '/api/integrations/woocommerce/callback', undefined, { user_id: 'wrong-state', consumer_key: CK, consumer_secret: CS, key_permissions: 'read' })).status).toBe(400);
    expect((await call('POST', '/api/integrations/woocommerce/callback', undefined, { user_id: state, consumer_key: CK, consumer_secret: CS, key_permissions: 'read_write' })).status).toBe(400);
    const ok = await call('POST', '/api/integrations/woocommerce/callback', undefined, { key_id: 1, user_id: state, consumer_key: CK, consumer_secret: CS, key_permissions: 'read' });
    expect(ok.status, ok.text).toBe(200);
    // The state works once.
    expect((await call('POST', '/api/integrations/woocommerce/callback', undefined, { user_id: state, consumer_key: CK, consumer_secret: CS, key_permissions: 'read' })).status).toBe(400);

    const read = await call('GET', `/api/integrations/connections/${wooId}`, owner.token);
    expect(read.body.data).toMatchObject({ hasSecret: true, connectedVia: 'wc-auth', secretHint: `…${CK.slice(-4)}`, status: 'pending' });
    expect(read.text).not.toContain(CS);
    expect(read.text).not.toContain(CK.slice(3, 30));
  });

  it('tests the store and previews mapped orders without importing', async () => {
    wooOrders = [wooOrder(9001, 0), wooOrder(9002, 1, 0, { status: 'pending' })];
    const test = await call('POST', `/api/integrations/connections/${wooId}/test`, owner.token);
    expect(test.status, test.text).toBe(200);
    expect(test.body.data.ok).toBe(true);
    expect(test.body.data.total).toBe(1); // pending is not in the default statuses
    expect(test.body.data.records[0].order).toMatchObject({ id: '9001', customer: { name: 'Woo Customer 9001' }, vehicle: { make: 'Maruti', model: 'Swift' } });
    expect(test.body.data.records[0].raw._links).toBeUndefined();
    const list = await call('GET', '/api/bookings', owner.token);
    expect(list.body.data).toHaveLength(0);
  });

  it('pulls the full history with keyset paging, then only changes', async () => {
    // 230 orders: 120 share one modified second, so a page has to be stepped through.
    wooOrders = [];
    let id = 10000;
    for (let i = 0; i < 120; i += 1) wooOrders.push(wooOrder((id += 1), 5, 0));
    for (let i = 0; i < 110; i += 1) wooOrders.push(wooOrder((id += 1), 6 + Math.floor(i / 30), i % 30));
    // A membership purchase without a slot is left out.
    wooOrders.push(wooOrder((id += 1), 30, 0, { meta_data: [], line_items: [{ id: 9, name: 'Gold Membership', product_id: 332600, quantity: 1, total: '999.00' }] }));
    seen.length = 0;
    await rewind();
    const sync = await call('POST', `/api/integrations/connections/${wooId}/sync`, owner.token);
    expect(sync.status, sync.text).toBe(200);
    expect(sync.body.data).toMatchObject({ status: 'ok', created: 230, skipped: 1, failed: 0, complete: true });
    const wooCalls = seen.filter((s) => s.path.endsWith('/orders'));
    expect(wooCalls[0].query).toMatchObject({ orderby: 'modified', order: 'asc', per_page: '100', dates_are_gmt: 'true' });
    expect(wooCalls[0].query.modified_after).toBeUndefined();
    expect(wooCalls.some((c) => c.query.page === '2')).toBe(true);

    const list = await call('GET', '/api/bookings?status=new&limit=5', owner.token);
    expect(list.body.pagination.total).toBe(230);
    const one = list.body.data[0];
    expect(one.sourceLabel).toBe('GoCarClinic');
    expect(one.externalUrl).toContain('/shop/wp-admin/admin.php?page=wc-orders&action=edit&id=');
    expect(new Date(one.scheduledAt).toISOString()).toBe('2027-01-10T07:45:00.000Z');

    // Next run asks only for changes, from one second before the newest seen.
    const changed = wooOrders.find((o) => o.id === 10001);
    changed.status = 'cancelled';
    changed.date_modified_gmt = '2026-12-21T08:00:00';
    seen.length = 0;
    await rewind();
    const again = await call('POST', `/api/integrations/connections/${wooId}/sync`, owner.token);
    expect(again.body.data).toMatchObject({ status: 'ok', created: 0 });
    expect(seen[0].query.modified_after).toBe('2026-12-20T10:29:59');
    const cancelled = await call('GET', '/api/bookings?status=cancelled', owner.token);
    expect(cancelled.body.data.map((b: any) => b.externalId)).toContain('10001');
  });

  it('reports a refused key in words an admin can act on', async () => {
    const put = await call('PUT', `/api/integrations/connections/${wooId}`, owner.token, { secret: { consumerKey: `ck_${'c3'.repeat(20)}`, consumerSecret: `cs_${'d4'.repeat(20)}` } });
    expect(put.status, put.text).toBe(200);
    expect(put.body.data.connectedVia).toBe('manual');
    await rewind();
    const sync = await call('POST', `/api/integrations/connections/${wooId}/sync`, owner.token);
    expect(sync.body.data).toMatchObject({ status: 'failed', errorCode: 'auth' });
    expect(sync.body.data.error).toMatch(/^Check the login/);
    // Back to the right key.
    await call('PUT', `/api/integrations/connections/${wooId}`, owner.token, { secret: { consumerKey: CK, consumerSecret: CS } });
  });

  // --- Booking feed -----------------------------------------------------------------

  let feedId = '';

  it('adds a booking feed and pulls every page, then from the cursor', async () => {
    expect((await call('POST', '/api/integrations/connections', owner.token, { type: 'feed', label: 'My app', config: { url: `${fakeBase}/feed` } })).status).toBe(400);
    const added = await call('POST', '/api/integrations/connections', owner.token, { type: 'feed', label: 'My app', config: { url: `${fakeBase}/feed` }, secret: { token: FEED_KEY } });
    expect(added.status, added.text).toBe(201);
    feedId = added.body.data.id;
    expect(added.body.data.source).toBe('feed-my-app');
    feedPages = [
      [feedBooking(1, '2026-12-28T10:00:00Z'), feedBooking(2, '2026-12-28T10:05:00Z')],
      [feedBooking(3, '2026-12-28T11:00:00Z'), feedBooking(4, '2026-12-28T11:30:00Z', { modifiedAt: undefined })],
    ];
    seen.length = 0;
    const sync = await call('POST', `/api/integrations/connections/${feedId}/sync`, owner.token);
    expect(sync.body.data).toMatchObject({ status: 'ok', created: 3, failed: 1, pages: 2 });
    const conn = await call('GET', `/api/integrations/connections/${feedId}`, owner.token);
    expect(conn.body.data.lastFailures[0]).toEqual({ id: '4', reason: 'Missing modifiedAt' });

    feedPages = [[feedBooking(2, '2026-12-29T09:00:00Z', { status: 'rejected' })]];
    seen.length = 0;
    await rewind();
    await call('POST', `/api/integrations/connections/${feedId}/sync`, owner.token);
    // No nextSince in the feed: the newest modifiedAt read is used, as "at or after".
    expect(seen.find((s) => s.path === '/feed')?.query.since).toBe('2026-12-28T11:00:00.000Z');
    const cancelled = await call('GET', '/api/bookings?status=cancelled&source=feed-my-app', owner.token);
    expect(cancelled.body.data.map((b: any) => b.externalId)).toEqual(['2']);
    expect(cancelled.body.data[0].sourceLabel).toBe('My app');
  });

  it('keeps the error when the other side is down and clears it later', async () => {
    down = true;
    await rewind();
    const failed = await call('POST', `/api/integrations/connections/${feedId}/sync`, owner.token);
    expect(failed.body.data).toMatchObject({ status: 'failed', errorCode: 'http' });
    down = false;
    await rewind();
    const ok = await call('POST', `/api/integrations/connections/${feedId}/sync`, owner.token);
    expect(ok.body.data.status).toBe('ok');
  });

  // --- Generic REST (beta) ------------------------------------------------------------

  it('previews a REST draft, flags missing fields, then imports with cursor paging', async () => {
    restRecords = [
      { _id: 'r1', state: 'BOOKED', updatedAt: 1798873200000, client: { firstName: 'Anita', lastName: 'Shah', phone: '+919800000002' }, car: { plate: 'MH04CD5678' }, services: [{ label: 'AC gas', amount: 1299 }] },
      { _id: 'r2', state: 'DONE', updatedAt: 1798873300000, client: { firstName: 'Sam', lastName: '', phone: '9800000003' }, services: [] },
      { _id: 'r3', state: 'BOOKED', updatedAt: 1798873400000, client: {} },
    ];
    const config = {
      url: `${fakeBase}/api/v2/bookings`,
      auth: { type: 'header', headerName: 'X-API-Key' },
      records: { path: 'data' },
      pagination: { type: 'cursor', cursorParam: 'cursor', cursorPath: 'meta.nextCursor' },
      incremental: { param: 'updatedSince', format: 'unix_ms', cursorFrom: 'field' },
      mapping: {
        id: '_id', status: 'state', modifiedAt: 'updatedAt',
        'customer.name': { join: ['client.firstName', 'client.lastName'], sep: ' ' },
        'customer.phone': 'client.phone',
        'vehicle.registrationNumber': 'car.plate',
        items: { path: 'services', fields: { name: 'label', total: 'amount' } },
      },
      statusMap: { BOOKED: 'new', DONE: 'completed' },
    };
    const wrongKey = await call('POST', '/api/integrations/connections/preview', owner.token, { type: 'rest', config, secret: { token: 'nope' } });
    expect(wrongKey.body.data.ok).toBe(false);
    expect(wrongKey.body.message).toMatch(/^Check the login/);
    const preview = await call('POST', '/api/integrations/connections/preview', owner.token, { type: 'rest', config, secret: { token: REST_TOKEN } });
    expect(preview.status, preview.text).toBe(200);
    expect(preview.body.data.records).toHaveLength(2);
    expect(preview.body.data.records[0].order).toMatchObject({ id: 'r1', status: 'new', customer: { name: 'Anita Shah' } });

    const added = await call('POST', '/api/integrations/connections', owner.token, { type: 'rest', label: 'Partner app', config, secret: { token: REST_TOKEN } });
    expect(added.status, added.text).toBe(201);
    const sync = await call('POST', `/api/integrations/connections/${added.body.data.id}/sync`, owner.token);
    expect(sync.body.data).toMatchObject({ status: 'ok', created: 2, failed: 1, pages: 2 });

    seen.length = 0;
    await rewind();
    await call('POST', `/api/integrations/connections/${added.body.data.id}/sync`, owner.token);
    expect(seen[0].query.updatedSince).toBe(String(1798873400000 - 1000));
  });

  // --- Who may do what, and what the audit log keeps ------------------------------------

  it('lets only people with settings rights manage connections', async () => {
    const add = await call('POST', '/api/users', owner.token, { name: 'Advisor', email: 'advisor@gcc.test', password: 'password123', role: 'Service Advisor' });
    expect(add.status, add.text).toBe(201);
    const advisor = await login('advisor@gcc.test', 'password123');
    expect((await call('POST', '/api/integrations/connections', advisor.accessToken, { type: 'feed', config: { url: `${fakeBase}/feed` }, secret: { token: FEED_KEY } })).status).toBe(403);
    expect((await call('DELETE', `/api/integrations/connections/${feedId}`, advisor.accessToken)).status).toBe(403);
    expect((await call('POST', `/api/integrations/connections/${wooId}/authorize`, advisor.accessToken)).status).toBe(403);
  });

  it('lets platform staff manage a workshop’s connections, and keeps other workshops out', async () => {
    const other = await call('POST', '/api/auth/signup', undefined, { workshopName: 'Other Garage', name: 'Other', email: 'owner@other.test', phone: '9000000009', password: 'password123' });
    expect((await call('GET', `/api/integrations/connections/${wooId}`, other.body.accessToken)).status).toBe(404);
    expect((await call('GET', `/api/platform/tenants/${owner.tenant.id || owner.tenant._id}/connections`, other.body.accessToken)).status).toBe(403);

    const { runUnscoped } = await import('../tenancy/context.js');
    const User = (await import('../models/User.js')).default;
    await runUnscoped(() => User.updateOne({ email: 'owner@other.test' }, { $set: { isPlatformAdmin: true } }));
    const staff = await login('owner@other.test', 'password123');
    const tenantId = owner.tenant.id || owner.tenant._id;
    const list = await call('GET', `/api/platform/tenants/${tenantId}/connections`, staff.accessToken);
    expect(list.status, list.text).toBe(200);
    expect(list.body.data.map((c: any) => c.label)).toEqual(['GoCarClinic', 'My app', 'Partner app']);
    expect(list.body.kinds.find((k: any) => k.type === 'rest').beta).toBe(true);
    const paused = await call('PUT', `/api/platform/tenants/${tenantId}/connections/${feedId}`, staff.accessToken, { enabled: false });
    expect(paused.body.data.status).toBe('paused');
    const start = await call('POST', `/api/platform/tenants/${tenantId}/connections/${wooId}/authorize`, staff.accessToken);
    expect(new URL(start.body.data.url).searchParams.get('return_url')).toContain(`/platform?connections=${tenantId}&wc_connection=${wooId}`);
    expect((await call('GET', '/api/platform/tenants/000000000000000000000000/connections', staff.accessToken)).status).toBe(404);
  });

  it('audits every connection change without secrets', async () => {
    const AuditLog = (await import('../models/AuditLog.js')).default;
    const { runUnscoped } = await import('../tenancy/context.js');
    const entries: any[] = await runUnscoped(() => AuditLog.find({ action: /^integration\./ }).lean());
    const actions = entries.map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['integration.connection_added', 'integration.connection_approved', 'integration.connection_changed', 'integration.sync', 'integration.sync_failed']));
    const platformChange = entries.find((e) => e.action === 'integration.connection_changed' && e.scope === 'platform');
    expect(platformChange?.summary).toMatch(/My app \(paused\)/);
    const everything = JSON.stringify(await runUnscoped(() => AuditLog.find({}).lean()));
    for (const secret of [CS, CK.slice(3, 30), FEED_KEY, REST_TOKEN]) expect(everything).not.toContain(secret);
    // One entry per change: the generic request entry is not added on top.
    expect(entries.filter((e) => e.action === 'integration.connection_added').length).toBe(3);
    const generic = await runUnscoped(() => AuditLog.countDocuments({ path: /\/connections/, action: /^integrations\./, outcome: 'success' }));
    expect(generic).toBe(0);
  });

  it('removes a connection but keeps the bookings it brought in', async () => {
    const before = await call('GET', '/api/bookings?source=feed-my-app', owner.token);
    const removed = await call('DELETE', `/api/integrations/connections/${feedId}`, owner.token);
    expect(removed.status).toBe(200);
    const after = await call('GET', '/api/bookings?source=feed-my-app', owner.token);
    expect(after.body.pagination.total).toBe(before.body.pagination.total);
  });
});
