// ---------------------------------------------------------------------------
// Roles & permissions, audit log, password recovery, platform staff and
// online bookings, end to end against a real MongoDB replica set.
//
//   TEST_MONGODB_URI="mongodb://127.0.0.1:27099/?replicaSet=rs0" npx vitest run src/routes/governance
// ---------------------------------------------------------------------------

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import crypto from 'node:crypto';
import mongoose from 'mongoose';

const uri = process.env.TEST_MONGODB_URI;

describe.skipIf(!uri)('governance, permissions and bookings', () => {
  let server: Server;
  let base: string;
  let context: typeof import('../tenancy/context.js');
  let models: Record<string, mongoose.Model<any>>;
  const dbName = `governance_test_${Date.now()}`;

  const call = async (method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: response.status, body: json, headers: response.headers };
  };
  const login = async (email: string, password: string) => {
    const res = await call('POST', '/api/auth/login', undefined, { email, password });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body;
  };
  const signup = async (workshopName: string, email: string) => {
    const res = await call('POST', '/api/auth/signup', undefined, { workshopName, name: `${workshopName} Owner`, email, phone: '9000000001', password: 'password123' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return { token: res.body.accessToken as string, user: res.body.user, tenant: res.body.tenant };
  };
  const addUser = async (token: string, email: string, role: string) => {
    const res = await call('POST', '/api/users', token, { name: role, email, password: 'password123', role });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.data;
  };

  let a: Awaited<ReturnType<typeof signup>>;
  let b: Awaited<ReturnType<typeof signup>>;
  let viewer: any;
  let advisor: any;

  beforeAll(async () => {
    const target = new URL(uri!);
    target.pathname = `/${dbName}`;
    process.env.MONGODB_URI = target.toString();
    await mongoose.connect(target.toString());
    const app = (await import('../app.js')).default;
    context = await import('../tenancy/context.js');
    models = {
      Tenant: (await import('../models/Tenant.js')).default as any,
      User: (await import('../models/User.js')).default as any,
      AuditLog: (await import('../models/AuditLog.js')).default as any,
      JobCard: (await import('../models/JobCard.js')).default as any,
    };
    await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).createIndexes()));
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    const address = server.address();
    base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;

    a = await signup('Alpha Motors', 'owner@alpha.test');
    b = await signup('Beta Garage', 'owner@beta.test');
    // Room for a bigger team than the trial allows.
    await context.runUnscoped(() => models.Tenant.updateMany({}, { $set: { status: 'active', plan: 'pro' } }));
    viewer = await addUser(a.token, 'viewer@alpha.test', 'Viewer');
    advisor = await addUser(a.token, 'advisor@alpha.test', 'Service Advisor');
  }, 60000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  // -------------------------------------------------------------------------
  describe('roles & permissions', () => {
    it('returns the permissions of the signed-in user', async () => {
      const owner = await login('owner@alpha.test', 'password123');
      expect(owner.user.permissions).toContain('audit.view');
      const view = await login('viewer@alpha.test', 'password123');
      expect(view.user.permissions).toContain('jobcards.view');
      expect(view.user.permissions).not.toContain('jobcards.edit');
      expect(view.user.platformPermissions).toEqual([]);
    });

    it('lets a viewer read but not change anything', async () => {
      const { accessToken } = await login('viewer@alpha.test', 'password123');
      expect((await call('GET', '/api/jobcards', accessToken)).status).toBe(200);
      expect((await call('GET', '/api/customers', accessToken)).status).toBe(200);
      const write = await call('POST', '/api/customers', accessToken, { name: 'Nope', phone: '9811111111' });
      expect(write.status).toBe(403);
      expect(write.body.code).toBe('PERMISSION_DENIED');
      expect(write.body.error).toMatch(/Viewer/);
      expect((await call('GET', '/api/users', accessToken)).status).toBe(403);
      expect((await call('GET', '/api/audit', accessToken)).status).toBe(403);
    });

    it('stops a service advisor from deleting records but allows edits', async () => {
      const { accessToken } = await login('advisor@alpha.test', 'password123');
      const created = await call('POST', '/api/customers', accessToken, { name: 'Kiran', phone: '9811111112' });
      expect(created.status).toBe(201);
      const id = created.body.data._id || created.body.data.id;
      expect((await call('DELETE', `/api/customers/${id}`, accessToken)).status).toBe(403);
      expect((await call('PUT', '/api/settings', accessToken, { company: { name: 'X' } })).status).toBe(403);
      expect((await call('DELETE', `/api/customers/${id}`, a.token)).status).toBe(200);
    });

    it('lets the workshop admin change what a role may do, but never Admin', async () => {
      const matrix = await call('GET', '/api/users/permissions', a.token);
      expect(matrix.status).toBe(200);
      expect(matrix.body.data.roles.find((r: any) => r.role === 'Admin').locked).toBe(true);

      const save = await call('PUT', '/api/users/permissions', a.token, { role: 'Viewer', permissions: ['customers.edit'] });
      expect(save.status, JSON.stringify(save.body)).toBe(200);
      // edit implies view
      expect(save.body.data.matrix.Viewer).toEqual(expect.arrayContaining(['customers.edit', 'customers.view']));
      expect(save.body.data.matrix.Viewer).not.toContain('jobcards.view');

      const { accessToken } = await login('viewer@alpha.test', 'password123');
      expect((await call('POST', '/api/customers', accessToken, { name: 'Now allowed', phone: '9811111113' })).status).toBe(201);
      expect((await call('GET', '/api/jobcards', accessToken)).status).toBe(403);

      expect((await call('PUT', '/api/users/permissions', a.token, { role: 'Admin', permissions: [] })).status).toBe(400);
      const reset = await call('PUT', '/api/users/permissions', a.token, { role: 'Viewer', reset: true });
      expect(reset.body.data.matrix.Viewer).toContain('jobcards.view');
      expect(reset.body.data.matrix.Viewer).not.toContain('customers.edit');
      // Other workshops keep their defaults.
      const other = await call('GET', '/api/users/permissions', b.token);
      expect(other.body.data.matrix.Viewer).toContain('jobcards.view');
    });
  });

  // -------------------------------------------------------------------------
  describe('audit log', () => {
    it('records changes, refusals and sign-ins for the workshop only, without secrets', async () => {
      const log = await call('GET', '/api/audit?limit=200', a.token);
      expect(log.status).toBe(200);
      const entries = log.body.data;
      expect(entries.some((e: any) => e.action === 'customers.created' && e.outcome === 'success')).toBe(true);
      expect(entries.some((e: any) => e.outcome === 'denied' && e.actor.email === 'viewer@alpha.test')).toBe(true);
      expect(entries.some((e: any) => e.action === 'auth.login')).toBe(true);
      const userCreate = entries.find((e: any) => e.module === 'users' && e.method === 'POST');
      expect(userCreate.details.password).toBe('[hidden]');
      expect(entries.every((e: any) => String(e.tenantId) === String(a.tenant.id))).toBe(true);

      const other = await call('GET', '/api/audit?limit=200', b.token);
      expect(other.body.data.some((e: any) => e.actor?.email?.endsWith('@alpha.test'))).toBe(false);
    });

    it('filters and exports CSV', async () => {
      const denied = await call('GET', '/api/audit?outcome=denied', a.token);
      expect(denied.body.data.length).toBeGreaterThan(0);
      expect(denied.body.data.every((e: any) => e.outcome === 'denied')).toBe(true);
      const csv = await fetch(`${base}/api/audit/export`, { headers: { Authorization: `Bearer ${a.token}` } });
      expect(csv.status).toBe(200);
      expect(csv.headers.get('content-type')).toMatch(/text\/csv/);
      const text = await csv.text();
      expect(text).toMatch(/Time.*Outcome.*Who/);
    });
  });

  // -------------------------------------------------------------------------
  describe('password recovery', () => {
    it('answers the same for unknown emails and flags the request for admins', async () => {
      const unknown = await call('POST', '/api/auth/forgot-password', undefined, { email: 'nobody@nowhere.test' });
      const known = await call('POST', '/api/auth/forgot-password', undefined, { email: 'advisor@alpha.test' });
      expect(unknown.status).toBe(200);
      expect(known.status).toBe(200);
      expect(known.body.message).toBe(unknown.body.message);
      const team = await call('GET', '/api/users', a.token);
      expect(team.body.data.find((u: any) => u.email === 'advisor@alpha.test').passwordResetRequestedAt).toBeTruthy();
    });

    it('resets with a valid link once, then the link is spent', async () => {
      const token = 'test-reset-token-value';
      const hash = crypto.createHash('sha256').update(token).digest('hex');
      await context.runUnscoped(() =>
        models.User.updateOne({ email: 'advisor@alpha.test' }, { $set: { passwordResetTokenHash: hash, passwordResetExpires: new Date(Date.now() + 60000) } })
      );
      const before = await login('advisor@alpha.test', 'password123');
      const reset = await call('POST', '/api/auth/reset-password', undefined, { token, password: 'brandnew123' });
      expect(reset.status, JSON.stringify(reset.body)).toBe(200);
      expect((await call('GET', '/api/auth/me', before.accessToken)).status).toBe(401);
      await login('advisor@alpha.test', 'brandnew123');
      expect((await call('POST', '/api/auth/reset-password', undefined, { token, password: 'again12345' })).status).toBe(400);
      const team = await call('GET', '/api/users', a.token);
      expect(team.body.data.find((u: any) => u.email === 'advisor@alpha.test').passwordResetRequestedAt).toBeNull();
    });

    it('makes a user replace a temporary password before doing anything', async () => {
      const reset = await call('POST', `/api/users/${advisor.id}/reset-password`, a.token, { password: 'temporary123' });
      expect(reset.status).toBe(200);
      const session = await login('advisor@alpha.test', 'temporary123');
      expect(session.user.mustChangePassword).toBe(true);
      const blocked = await call('GET', '/api/customers', session.accessToken);
      expect(blocked.status).toBe(403);
      expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
      expect((await call('GET', '/api/auth/me', session.accessToken)).status).toBe(200);
      const changed = await call('POST', '/api/auth/change-password', undefined, { email: 'advisor@alpha.test', currentPassword: 'temporary123', newPassword: 'mychoice123' });
      expect(changed.status, JSON.stringify(changed.body)).toBe(200);
      const fresh = await login('advisor@alpha.test', 'mychoice123');
      expect(fresh.user.mustChangePassword).toBe(false);
      expect((await call('GET', '/api/customers', fresh.accessToken)).status).toBe(200);
    });
  });

  // -------------------------------------------------------------------------
  describe('online bookings', () => {
    let key: string;
    let bookingId: string;
    const order = (overrides: any = {}) => ({
      version: 1,
      source: 'gocarclinic',
      event: 'created',
      order: {
        id: 5001,
        number: '5001',
        status: 'processing',
        createdAt: '2026-12-29T10:00:00+05:30',
        url: 'https://example.test/wp-admin/post.php?post=5001',
        booking: { dateTime: '', raw: '2026-12-31T11:30', mode: 'pickup' },
        customer: { name: 'Asha Rao', phone: '9822222222', email: '', address: '', city: 'Bengaluru', state: 'KA', pincode: '560001' },
        location: { address: 'MG Road', details: 'Flat 3B', lat: 12.97, lng: 77.59 },
        vehicle: { registrationNumber: '', make: 'Ford', model: 'Fiesta Classic', fuelType: 'Diesel', label: 'Ford Fiesta Classic Diesel' },
        items: [
          { name: 'AC GAS TOPUP', fullName: 'AC GAS TOPUP – Ford – Diesel – Fiesta Classic', sku: 'AC1', category: 'AC Service', kind: 'service', qty: 1, total: 1499 },
          { name: 'Silver Membership', fullName: 'Silver Membership', category: 'Membership', kind: 'membership', qty: 1, total: 999 },
        ],
        totals: { subtotal: 2498, discount: 0, shipping: 0, tax: 0, total: 2498, currency: 'INR' },
        payment: { method: 'cod', title: 'Cash on delivery', paid: false, transactionId: '' },
        note: 'Call before coming',
        ...overrides,
      },
    });

    it('issues an integration key once and rejects bad keys', async () => {
      const { accessToken } = await login('advisor@alpha.test', 'mychoice123');
      expect((await call('POST', '/api/integrations/keys', accessToken, { name: 'GoCarClinic' })).status).toBe(403);
      const created = await call('POST', '/api/integrations/keys', a.token, { name: 'GoCarClinic website', source: 'gocarclinic' });
      expect(created.status).toBe(201);
      key = created.body.data.key;
      expect(key).toMatch(/^gbk_/);
      const list = await call('GET', '/api/integrations/keys', a.token);
      expect(list.body.data[0].key).toBeUndefined();
      expect(JSON.stringify(list.body)).not.toContain(key);

      expect((await call('POST', '/api/integrations/bookings', undefined, order())).status).toBe(401);
      expect((await call('POST', '/api/integrations/bookings', 'gbk_wrong', order())).status).toBe(401);
    });

    it('creates a booking from a website order and updates it on resend', async () => {
      const first = await call('POST', '/api/integrations/bookings', key, order());
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      bookingId = first.body.data.id;
      const again = await call('POST', '/api/integrations/bookings', undefined, order({ note: 'Updated note' }), { 'X-Api-Key': key });
      expect(again.status).toBe(200);
      expect(again.body.data.id).toBe(bookingId);

      const list = await call('GET', '/api/bookings', a.token);
      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(1);
      const booking = list.body.data[0];
      expect(booking.status).toBe('new');
      expect(booking.sourceLabel).toBe('GoCarClinic');
      expect(booking.customerNote).toBe('Updated note');
      // 11:30 IST
      expect(new Date(booking.scheduledAt).toISOString()).toBe('2026-12-31T06:00:00.000Z');
      expect(list.body.counts.new).toBe(1);

      expect((await call('GET', '/api/bookings', b.token)).body.data).toHaveLength(0);
      expect((await call('GET', `/api/bookings/${bookingId}`, b.token)).status).toBe(404);
      const { accessToken } = await login('viewer@alpha.test', 'password123');
      expect((await call('GET', '/api/bookings', accessToken)).status).toBe(200);
      expect((await call('PATCH', `/api/bookings/${bookingId}`, accessToken, { status: 'confirmed' })).status).toBe(403);
    });

    it('keeps staff edits when the website resends the order', async () => {
      const edit = await call('PATCH', `/api/bookings/${bookingId}`, a.token, { status: 'confirmed', vehicle: { registrationNumber: 'ka 01 ab 1234', year: 2016 } });
      expect(edit.status, JSON.stringify(edit.body)).toBe(200);
      expect(edit.body.data.vehicle.registrationNumber).toBe('KA01AB1234');
      expect(edit.body.data.status).toBe('confirmed');
      await call('POST', '/api/integrations/bookings', key, order({ vehicle: { registrationNumber: '', make: 'Ford', model: 'Fiesta', fuelType: 'Diesel' } }));
      const after = await call('GET', `/api/bookings/${bookingId}`, a.token);
      expect(after.body.data.vehicle.registrationNumber).toBe('KA01AB1234');
      expect(after.body.data.vehicle.model).toBe('Fiesta Classic');
      expect(after.body.data.status).toBe('confirmed');
    });

    it('turns a booking into a job card once', async () => {
      const missing = await call('POST', `/api/bookings/${bookingId}/job-card`, a.token, {});
      expect(missing.status).toBe(400);
      expect(missing.body.error).toMatch(/odometer/i);

      const converted = await call('POST', `/api/bookings/${bookingId}/job-card`, a.token, { odometerReading: 45210 });
      expect(converted.status, JSON.stringify(converted.body)).toBe(201);
      expect(converted.body.data.booking.status).toBe('converted');
      const jobCardId = converted.body.data.jobCardId;

      const jobCard = await call('GET', `/api/jobcards/${jobCardId}`, a.token);
      expect(jobCard.status).toBe(200);
      const card = jobCard.body.data;
      expect(card.vehicle.registrationNumber).toBe('KA01AB1234');
      expect(card.booking.source).toBe('gocarclinic');
      expect(card.booking.externalNumber).toBe('5001');
      // The membership is not workshop work.
      expect((card.services || []).map((s: any) => s.name)).toEqual(['AC GAS TOPUP']);

      expect((await call('POST', `/api/bookings/${bookingId}/job-card`, a.token, { odometerReading: 1 })).status).toBe(409);
      const customers = await call('GET', '/api/customers?search=9822222222', a.token);
      expect(JSON.stringify(customers.body)).toContain('Asha Rao');
    });

    it('notes a website cancellation on a converted booking but keeps the job card', async () => {
      await call('POST', '/api/integrations/bookings', key, order({ status: 'cancelled' }));
      const after = await call('GET', `/api/bookings/${bookingId}`, a.token);
      expect(after.body.data.status).toBe('converted');
      expect(after.body.data.history.some((h: any) => /Cancelled on GoCarClinic/.test(h.action))).toBe(true);

      const second = await call('POST', '/api/integrations/bookings', key, order({ id: 5002, number: '5002', status: 'cancelled' }));
      expect(second.status).toBe(201);
      const cancelled = await call('GET', `/api/bookings/${second.body.data.id}`, a.token);
      expect(cancelled.body.data.status).toBe('cancelled');
      expect(cancelled.body.data.cancelledBy).toBe('website');
    });

    it('stops accepting bookings once the key is revoked', async () => {
      const list = await call('GET', '/api/integrations/keys', a.token);
      const revoke = await call('DELETE', `/api/integrations/keys/${list.body.data[0].id}`, a.token);
      expect(revoke.status).toBe(200);
      expect((await call('POST', '/api/integrations/bookings', key, order({ id: 5003, number: '5003' }))).status).toBe(401);
      const audit = await call('GET', '/api/audit?q=GoCarClinic', a.token);
      expect(audit.body.data.some((e: any) => e.action === 'integration.booking_received')).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  describe('platform staff', () => {
    let ownerToken: string;
    let support: any;

    it('keeps the platform console to platform staff, by role', async () => {
      expect((await call('GET', '/api/platform/staff', a.token)).status).toBe(403);
      await context.runUnscoped(() => models.User.updateOne({ email: 'owner@alpha.test' }, { $set: { isPlatformAdmin: true } }));
      const owner = await login('owner@alpha.test', 'password123');
      ownerToken = owner.accessToken;
      expect(owner.user.platformRole).toBe('owner');
      expect(owner.user.platformPermissions).toContain('platform.staff.edit');

      const added = await call('POST', '/api/platform/staff', ownerToken, { name: 'Sam Support', email: 'support@platform.test', platformRole: 'support' });
      expect(added.status, JSON.stringify(added.body)).toBe(201);
      support = added.body.data.user;
      const temp = added.body.data.temporaryPassword;
      expect(temp.length).toBeGreaterThanOrEqual(12);

      const first = await login('support@platform.test', temp);
      expect(first.user.mustChangePassword).toBe(true);
      expect((await call('GET', '/api/platform/tenants', first.accessToken)).status).toBe(403);
      await call('POST', '/api/auth/change-password', undefined, { email: 'support@platform.test', currentPassword: temp, newPassword: 'support12345' });
      const session = await login('support@platform.test', 'support12345');

      const tenants = await call('GET', '/api/platform/tenants', session.accessToken);
      expect(tenants.status).toBe(200);
      expect(tenants.body.data.find((t: any) => t.name === 'Alpha Motors').isPlatform).toBe(true);
      expect(tenants.body.data.find((t: any) => t.name === 'Beta Garage').isPlatform).toBe(false);
      expect((await call('PATCH', `/api/platform/tenants/${b.tenant.id}`, session.accessToken, { plan: 'starter' })).status).toBe(403);
      expect((await call('POST', '/api/platform/staff', session.accessToken, { name: 'X', email: 'x@platform.test' })).status).toBe(403);

      // Support can help workshop users, but cannot take over a platform owner.
      const betaUsers = await call('GET', `/api/platform/tenants/${b.tenant.id}/users`, session.accessToken);
      const betaOwner = betaUsers.body.data[0];
      const reset = await call('POST', `/api/platform/tenants/${b.tenant.id}/users/${betaOwner.id}/reset-password`, session.accessToken, {});
      expect(reset.status).toBe(200);
      const betaLogin = await login('owner@beta.test', reset.body.data.temporaryPassword);
      expect(betaLogin.user.mustChangePassword).toBe(true);
      const ownerReset = await call('POST', `/api/platform/tenants/${a.tenant.id}/users/${a.user.id}/reset-password`, session.accessToken, {});
      expect(ownerReset.status).toBe(403);
    });

    it('makes the owner of a workshop created by the platform choose a password', async () => {
      const created = await call('POST', '/api/platform/tenants', ownerToken, { workshopName: 'Gamma Cars', name: 'Gamma Owner', email: 'owner@gamma.test', phone: '9000000077', password: 'handed-out-123' });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      expect(created.body.data.owner.mustChangePassword).toBe(true);
      const first = await login('owner@gamma.test', 'handed-out-123');
      expect(first.user.mustChangePassword).toBe(true);
      expect((await call('GET', '/api/customers', first.accessToken)).body.code).toBe('PASSWORD_CHANGE_REQUIRED');
    });

    it('always keeps one active owner', async () => {
      expect((await call('PATCH', `/api/platform/staff/${a.user.id}`, ownerToken, { platformRole: 'viewer' })).status).toBe(400);
      const promote = await call('PATCH', `/api/platform/staff/${support.id}`, ownerToken, { platformRole: 'owner' });
      expect(promote.status).toBe(200);
      const demote = await call('PATCH', `/api/platform/staff/${support.id}`, ownerToken, { isActive: false });
      expect(demote.status).toBe(200);
      expect((await call('POST', '/api/auth/login', undefined, { email: 'support@platform.test', password: 'support12345' })).status).not.toBe(200);
    });

    it('shows the audit log across workshops and the password requests', async () => {
      await call('POST', '/api/auth/forgot-password', undefined, { email: 'owner@beta.test' });
      const requests = await call('GET', '/api/platform/password-requests', ownerToken);
      expect(requests.status).toBe(200);
      expect(requests.body.data.some((u: any) => u.email === 'owner@beta.test' && u.workshop?.name === 'Beta Garage')).toBe(true);

      const audit = await call('GET', '/api/platform/audit?limit=200', ownerToken);
      expect(audit.status).toBe(200);
      const tenants = new Set(audit.body.data.map((e: any) => String(e.tenantId)));
      expect(tenants.has(String(a.tenant.id))).toBe(true);
      expect(tenants.has(String(b.tenant.id))).toBe(true);
      expect(audit.body.data.some((e: any) => e.scope === 'platform' && e.action === 'platform.staff')).toBe(true);
      const scoped = await call('GET', `/api/platform/audit?tenantId=${b.tenant.id}`, ownerToken);
      expect(scoped.body.data.every((e: any) => String(e.tenantId) === String(b.tenant.id))).toBe(true);
    });
  });
});
