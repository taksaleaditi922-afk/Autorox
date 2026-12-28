// ---------------------------------------------------------------------------
// End-to-end workshop isolation tests against a real MongoDB replica set.
//
//   TEST_MONGODB_URI="mongodb://127.0.0.1:27099/?replicaSet=rs0" npx vitest run src/tenancy
//
// Skipped when TEST_MONGODB_URI is not set. Each run uses its own throwaway
// database and drops it afterwards.
// ---------------------------------------------------------------------------

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import mongoose from 'mongoose';

const uri = process.env.TEST_MONGODB_URI;

describe.skipIf(!uri)('multi-workshop isolation', () => {
  let server: Server;
  let base: string;
  let app: any;
  let models: Record<string, mongoose.Model<any>>;
  let context: typeof import('./context.js');

  const dbName = `tenancy_test_${Date.now()}`;

  const call = async (method: string, path: string, token?: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: response.status, body: json };
  };

  const signup = async (workshopName: string, email: string) => {
    const res = await call('POST', '/api/auth/signup', undefined, { workshopName, name: `${workshopName} Owner`, email, phone: '9000000001', password: 'password123' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return { token: res.body.accessToken as string, user: res.body.user, tenant: res.body.tenant };
  };

  let a: Awaited<ReturnType<typeof signup>>;
  let b: Awaited<ReturnType<typeof signup>>;

  beforeAll(async () => {
    const target = new URL(uri!);
    target.pathname = `/${dbName}`;
    process.env.MONGODB_URI = target.toString();
    await mongoose.connect(target.toString());
    app = (await import('../app.js')).default;
    context = await import('./context.js');
    models = {
      Customer: (await import('../models/Customer.js')).default as any,
      JobCard: (await import('../models/JobCard.js')).default as any,
      Tenant: (await import('../models/Tenant.js')).default as any,
      User: (await import('../models/User.js')).default as any,
    };
    await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).createIndexes()));
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    const address = server.address();
    base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;

    a = await signup('Alpha Motors', 'owner@alpha.test');
    b = await signup('Beta Garage', 'owner@beta.test');
  }, 60000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it('signup creates separate workshops with a trial and their own settings', async () => {
    expect(a.tenant.id).not.toBe(b.tenant.id);
    expect(a.tenant.status).toBe('trialing');
    expect(a.user.role).toBe('Admin');
    const settingsA = await call('GET', '/api/settings', a.token);
    const settingsB = await call('GET', '/api/settings', b.token);
    expect(settingsA.body.data.company.name).toBe('Alpha Motors');
    expect(settingsB.body.data.company.name).toBe('Beta Garage');
    expect(settingsA.body.data.serviceTypes.length).toBeGreaterThan(0);
  });

  it('rejects a second signup with the same email', async () => {
    const res = await call('POST', '/api/auth/signup', undefined, { workshopName: 'Copy', name: 'X', email: 'owner@alpha.test', password: 'password123' });
    expect(res.status).toBe(409);
  });

  it('keeps customers, vehicles and job cards apart, with per-workshop unique numbers', async () => {
    const customerA = await call('POST', '/api/customers', a.token, { name: 'Ravi A', phone: '9876500001' });
    expect(customerA.status, JSON.stringify(customerA.body)).toBe(201);
    const customerB = await call('POST', '/api/customers', b.token, { name: 'Ravi B', phone: '9876500001' });
    expect(customerB.status).toBe(201);

    // The same car can be serviced by two workshops.
    const vehicle = { registrationNumber: 'MH01AB1234', make: 'Maruti', model: 'Swift', year: 2020 };
    expect((await call('POST', '/api/vehicles', a.token, vehicle)).status).toBe(201);
    expect((await call('POST', '/api/vehicles', b.token, vehicle)).status).toBe(201);

    const listA = await call('GET', '/api/customers', a.token);
    const namesA = (listA.body.data || []).map((c: any) => c.name);
    expect(namesA).toContain('Ravi A');
    expect(namesA).not.toContain('Ravi B');

    const idB = customerB.body.data._id || customerB.body.data.id;
    expect((await call('GET', `/api/customers/${idB}`, a.token)).status).toBe(404);
    expect((await call('PUT', `/api/customers/${idB}`, a.token, { name: 'Hijacked', phone: '9876500001' })).status).toBe(404);
    expect((await call('DELETE', `/api/customers/${idB}`, a.token)).status).toBe(404);
    const stillB = await call('GET', `/api/customers/${idB}`, b.token);
    expect(stillB.status).toBe(200);
    expect(stillB.body.data.name).toBe('Ravi B');
  });

  it('ignores a tenantId smuggled into a request body', async () => {
    const res = await call('POST', '/api/customers', a.token, { name: 'Sneaky', phone: '9876500002', tenantId: b.tenant.id });
    expect(res.status).toBe(201);
    const id = res.body.data._id || res.body.data.id;
    const stored = await context.runUnscoped(() => models.Customer.findById(id).lean());
    expect(String((stored as any).tenantId)).toBe(a.tenant.id);
  });

  it('scopes job cards, aggregates and the public approval link', async () => {
    const payload = (name: string) => ({
      vehicle: { registrationNumber: 'MH12XY0001', odometerReading: 1000, make: 'Hyundai', model: 'i20', year: 2021 },
      customer: { name, phone: '9876500003' },
      service: { type: 'Maintenance', description: 'General service', priority: 'Medium' },
      services: [{ name: 'Oil change', type: 'Service', qty: 1, price: 500 }],
    });
    const jobA = await call('POST', '/api/jobcards', a.token, payload('Cust A'));
    expect(jobA.status, JSON.stringify(jobA.body)).toBe(201);
    // Same registration in another workshop is not a duplicate.
    const jobB = await call('POST', '/api/jobcards', b.token, payload('Cust B'));
    expect(jobB.status, JSON.stringify(jobB.body)).toBe(201);

    const statsA = await call('GET', '/api/jobcards/stats', a.token);
    expect(statsA.body.data.total).toBe(1);
    const dashboard = await call('GET', '/api/analytics/dashboard', a.token);
    expect(dashboard.status).toBe(200);

    const idB = jobB.body.data._id;
    expect((await call('GET', `/api/jobcards/${idB}`, a.token)).status).toBe(404);

    const share = await call('POST', `/api/jobcards/${idB}/approval/share`, b.token, { channels: ['WhatsApp'] });
    expect(share.status, JSON.stringify(share.body)).toBe(200);
    const pub = await call('GET', `/api/public/approvals/${share.body.data.token}`);
    expect(pub.status).toBe(200);
    expect(pub.body.data.business.name).toBe('Beta Garage');
    expect(pub.body.data.customerName).toBe('Cust B');
  });

  it('keeps inventory and transactional stock movements per workshop', async () => {
    const part = { productCode: 'OIL-5W30', productName: 'Engine oil 5W30', pricing: { sellingPrice: 900, costPrice: 700 } };
    const partA = await call('POST', '/api/products', a.token, part);
    expect(partA.status, JSON.stringify(partA.body)).toBe(201);
    // Same product code in another workshop is allowed.
    const partB = await call('POST', '/api/products', b.token, part);
    expect(partB.status, JSON.stringify(partB.body)).toBe(201);
    const idA = partA.body.data._id || partA.body.data.id;
    const idB = partB.body.data._id || partB.body.data.id;

    const added = await call('POST', `/api/stock-transactions/${idA}/add`, a.token, { quantity: 10, unitPrice: 700 });
    expect(added.status, JSON.stringify(added.body)).toBeLessThan(300);
    expect((await call('POST', `/api/stock-transactions/${idB}/add`, a.token, { quantity: 10, unitPrice: 700 })).status).toBe(404);

    const historyA = await call('GET', `/api/stock-transactions/${idA}`, a.token);
    expect(historyA.status).toBe(200);
    const historyB = await call('GET', `/api/stock-transactions/${idB}`, b.token);
    expect(JSON.stringify(historyB.body)).not.toContain(String(idA));

    const stats = await call('GET', '/api/inventory/stats', b.token);
    expect(stats.status).toBe(200);
  });

  it('saves counter sales on the server, numbered and kept per workshop', async () => {
    const lines = [
      { name: 'Engine oil', type: 'part', qty: 2, price: 450, taxType: 'GST', taxRate: 18 },
      { name: 'Labour', type: 'labour', qty: 1, price: 300, taxType: 'GST', taxRate: 18 },
    ];
    const body = (name: string, extra: Record<string, unknown> = {}) => ({
      customer: { name, phone: '9876501111' }, vehicle: { registrationNumber: 'ka01ab1234' }, lineItems: lines, ...extra,
    });

    const paid = await call('POST', '/api/sales/counter-sale', a.token, body('Walk-in One', { payment: { paidInFull: true, method: 'UPI' } }));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    expect(paid.body.data.billNumber).toMatch(/^CS-\d{4}-00001$/);
    expect(paid.body.data.payment).toMatchObject({ status: 'Paid', method: 'UPI', balance: 0 });
    expect(paid.body.data.billing.grandTotal).toBe(1416); // (900 + 300) + 18% GST
    expect(paid.body.data.vehicle.registrationNumber).toBe('KA01AB1234');

    const unpaid = await call('POST', '/api/sales/counter-sale', a.token, body('Walk-in Two', { payment: { paidInFull: false } }));
    expect(unpaid.status).toBe(201);
    expect(unpaid.body.data.billNumber).toMatch(/-00002$/);
    expect(unpaid.body.data.payment.status).toBe('Invoice');
    const idA = unpaid.body.data._id;

    // The other workshop numbers its own bills and cannot see or touch these.
    const other = await call('POST', '/api/sales/counter-sale', b.token, body('Beta Walk-in', { payment: { paidInFull: true, method: 'Cash' } }));
    expect(other.body.data.billNumber).toMatch(/-00001$/);
    const listA = await call('GET', '/api/sales', a.token);
    expect(listA.body.data.map((s: any) => s.customer.name).sort()).toEqual(['Walk-in One', 'Walk-in Two']);
    expect(listA.body.pagination.total).toBe(2);
    expect((await call('GET', `/api/sales/${idA}`, b.token)).status).toBe(404);
    expect((await call('PUT', `/api/sales/${idA}/counter-sale`, b.token, body('Hijack'))).status).toBe(404);
    expect((await call('POST', `/api/sales/${idA}/payment`, b.token, { amount: 1, method: 'Cash' })).status).toBe(404);

    // Search and payment-status filter.
    expect((await call('GET', '/api/sales?q=Two', a.token)).body.data).toHaveLength(1);
    expect((await call('GET', '/api/sales?status=Invoice', a.token)).body.data.map((s: any) => s.billNumber)).toEqual([unpaid.body.data.billNumber]);

    // An unpaid bill can be edited and keeps its number.
    const edited = await call('PUT', `/api/sales/${idA}/counter-sale`, a.token, body('Walk-in Two', { lineItems: [lines[0]], payment: { paidInFull: false } }));
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(edited.body.data.billNumber).toBe(unpaid.body.data.billNumber);
    expect(edited.body.data.billing.grandTotal).toBe(1062);

    // Part payment, then the rest.
    const part = await call('POST', `/api/sales/${idA}/payment`, a.token, { amount: 62, method: 'Cash' });
    expect(part.body.data.payment).toMatchObject({ status: 'Pending', balance: 1000 });
    const rest = await call('POST', `/api/sales/${idA}/payment`, a.token, { amount: 1000, method: 'UPI' });
    expect(rest.body.data.payment).toMatchObject({ status: 'Paid', balance: 0 });

    // Paid and cancelled bills are locked; the old product-bill editor refuses counter sales.
    expect((await call('PUT', `/api/sales/${idA}/counter-sale`, a.token, body('Late change'))).status).toBe(400);
    const third = await call('POST', '/api/sales/counter-sale', a.token, body('Walk-in Three'));
    expect((await call('PUT', `/api/sales/${third.body.data._id}`, a.token, { notes: 'x' })).status).toBe(400);
    const cancelled = await call('PATCH', `/api/sales/${third.body.data._id}/status`, a.token, { status: 'Cancelled' });
    expect(cancelled.body.data.payment.status).toBe('Cancelled');
    expect((await call('PUT', `/api/sales/${third.body.data._id}/counter-sale`, a.token, body('Walk-in Three'))).status).toBe(400);

    // A bill with nothing on it is refused.
    expect((await call('POST', '/api/sales/counter-sale', a.token, { customer: { name: 'Empty', phone: '9876501111' }, lineItems: [] })).status).toBe(400);
  });

  it("lists each workshop's own inventory as parts and takes counter sale parts out of stock", async () => {
    const partsA = await call('GET', '/api/estimates/catalog/parts', a.token);
    expect(partsA.status, JSON.stringify(partsA.body)).toBe(200);
    const oilA = partsA.body.data.find((p: any) => p.partNumber === 'OIL-5W30');
    expect(oilA).toMatchObject({ name: 'Engine oil 5W30', rate: 900, stock: 10, source: 'inventory' });
    expect(partsA.body.facets).toEqual(expect.objectContaining({ categories: expect.any(Array), brands: expect.any(Array) }));
    const partsB = await call('GET', '/api/estimates/catalog/parts', b.token);
    const oilB = partsB.body.data.find((p: any) => p.partNumber === 'OIL-5W30');
    expect(oilB.id).not.toBe(oilA.id);
    expect(oilB.stock).toBe(0);
    expect((await call('GET', '/api/estimates/catalog/parts?q=nothing-like-this', a.token)).body.data).toHaveLength(0);

    const stockOf = async (token: string, id: string) =>
      (await call('GET', '/api/estimates/catalog/parts?q=OIL-5W30', token)).body.data.find((p: any) => p.id === id).stock;
    const partLine = (qty: number) => ({ catalogId: oilA.id, name: 'Engine oil 5W30', type: 'part', qty, price: 900, taxType: 'GST', taxRate: 18 });
    const sale = (lineItems: any[]) => ({ customer: { name: 'Stock Buyer', phone: '9876503333' }, lineItems });

    const sold = await call('POST', '/api/sales/counter-sale', a.token, sale([partLine(3), { name: 'Labour', type: 'labour', qty: 1, price: 200 }]));
    expect(sold.status, JSON.stringify(sold.body)).toBe(201);
    expect(await stockOf(a.token, oilA.id)).toBe(7);

    // More than is in stock: refused, and nothing changes.
    const billsBefore = (await call('GET', '/api/sales', a.token)).body.pagination.total;
    const tooMany = await call('POST', '/api/sales/counter-sale', a.token, sale([partLine(8)]));
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error).toContain('Not enough stock');
    expect(await stockOf(a.token, oilA.id)).toBe(7);
    expect((await call('GET', '/api/sales', a.token)).body.pagination.total).toBe(billsBefore);

    // Editing the unpaid bill moves only the difference.
    const id = sold.body.data._id;
    expect((await call('PUT', `/api/sales/${id}/counter-sale`, a.token, sale([partLine(5)]))).status).toBe(200);
    expect(await stockOf(a.token, oilA.id)).toBe(5);
    expect((await call('PUT', `/api/sales/${id}/counter-sale`, a.token, sale([partLine(1)]))).status).toBe(200);
    expect(await stockOf(a.token, oilA.id)).toBe(9);
    // An edit that would oversell is refused and leaves the bill and stock as they were.
    expect((await call('PUT', `/api/sales/${id}/counter-sale`, a.token, sale([partLine(11)]))).status).toBe(400);
    expect(await stockOf(a.token, oilA.id)).toBe(9);
    expect((await call('GET', `/api/sales/${id}`, a.token)).body.data.lineItems[0].qty).toBe(1);

    // Cancelling puts the part back, once; payment status can't be set by hand.
    expect((await call('PATCH', `/api/sales/${id}/status`, a.token, { status: 'Cancelled' })).status).toBe(200);
    expect(await stockOf(a.token, oilA.id)).toBe(10);
    expect((await call('PATCH', `/api/sales/${id}/status`, a.token, { status: 'Cancelled' })).status).toBe(200);
    expect(await stockOf(a.token, oilA.id)).toBe(10);
    expect((await call('PATCH', `/api/sales/${id}/status`, a.token, { status: 'Paid' })).status).toBe(400);

    // Every movement is in the stock history against the bill.
    const history = await call('GET', `/api/stock-transactions/${oilA.id}`, a.token);
    expect(JSON.stringify(history.body)).toContain(sold.body.data.billNumber);

    // Another workshop cannot take this workshop's stock, even with the product id.
    expect((await call('POST', '/api/sales/counter-sale', b.token, sale([partLine(2)]))).status).toBe(201);
    expect(await stockOf(a.token, oilA.id)).toBe(10);
  });

  it('takes job card parts out of stock on delivery and puts them back if the job is reopened', async () => {
    const oil = (await call('GET', '/api/estimates/catalog/parts?q=OIL-5W30', a.token)).body.data.find((p: any) => p.partNumber === 'OIL-5W30');
    const stock = async () => (await call('GET', '/api/estimates/catalog/parts?q=OIL-5W30', a.token)).body.data.find((p: any) => p.id === oil.id).stock;
    const start = await stock();
    const lines = (qty: number) => [
      { name: 'Oil change labour', type: 'service', qty: 1, price: 300 },
      { catalogId: oil.id, name: oil.name, type: 'part', qty, price: 900, taxType: 'GST', taxRate: 18 },
    ];

    const created = await call('POST', '/api/jobcards', a.token, {
      vehicle: { registrationNumber: 'MH12ST0001', odometerReading: 2000, make: 'Honda', model: 'City' },
      customer: { name: 'Stock Job', phone: '9876504444' },
      service: { type: 'Maintenance', description: 'Oil service', priority: 'Medium' },
      services: lines(4),
      // A client cannot pretend stock was already issued.
      stockIssued: [{ productId: oil.id, qty: 50 }],
      stockIssuedAt: new Date().toISOString(),
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.data.stockIssuedAt).toBeNull();
    expect(created.body.data.stockIssued).toEqual([]);
    const id = created.body.data._id;
    const setStatus = (status: string) => call('PATCH', `/api/jobcards/${id}/status`, a.token, { status });
    const edit = (qty: number) => call('PUT', `/api/jobcards/${id}`, a.token, { services: lines(qty) });

    // Work in progress does not touch stock; delivery does, once.
    expect((await setStatus('In Progress')).status).toBe(200);
    expect(await stock()).toBe(start);
    expect((await setStatus('Delivered')).status).toBe(200);
    expect(await stock()).toBe(start - 4);
    expect((await setStatus('Delivered')).status).toBe(200);
    expect(await stock()).toBe(start - 4);

    // Editing a delivered job moves only the difference, and cannot oversell.
    expect((await edit(6)).status).toBe(200);
    expect(await stock()).toBe(start - 6);
    const tooMany = await edit(start + 5);
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error).toContain('Not enough stock');
    expect(await stock()).toBe(start - 6);
    expect((await call('GET', `/api/jobcards/${id}`, a.token)).body.data.services.find((l: any) => l.type === 'part').qty).toBe(6);

    // Reopening puts everything back; a job that needs more than is in stock cannot be delivered.
    expect((await setStatus('In Progress')).status).toBe(200);
    expect(await stock()).toBe(start);
    expect((await edit(start + 1)).status).toBe(200);
    expect(await stock()).toBe(start);
    const blocked = await setStatus('Delivered');
    expect(blocked.status).toBe(400);
    expect(blocked.body.error).toContain('this job card needs');
    expect((await call('GET', `/api/jobcards/${id}`, a.token)).body.data.status).toBe('In Progress');
    expect(await stock()).toBe(start);

    expect((await edit(2)).status).toBe(200);
    const delivered = await setStatus('Delivered');
    expect(delivered.status).toBe(200);
    expect(delivered.body.data.stockIssued).toEqual([{ productId: oil.id, qty: 2 }]);
    expect(await stock()).toBe(start - 2);

    // The movements are listed against the job card in the stock history.
    const history = await call('GET', `/api/stock-transactions/${oil.id}`, a.token);
    const jobMoves = JSON.stringify(history.body);
    expect(jobMoves).toContain(created.body.data.jobCardNumber);
    expect(jobMoves).toContain('"Issued"');

    // Another workshop's job card with this product id moves nothing here.
    const other = await call('POST', '/api/jobcards', b.token, {
      vehicle: { registrationNumber: 'MH12ST0002', odometerReading: 500 }, customer: { name: 'Other', phone: '9876505555' },
      service: { type: 'Maintenance', description: 'x', priority: 'Medium' }, services: lines(3),
    });
    expect(other.status, JSON.stringify(other.body)).toBe(201);
    const otherId = other.body.data._id;
    expect((await call('PATCH', `/api/jobcards/${otherId}/status`, b.token, { status: 'Delivered' })).status).toBe(200);
    expect(await stock()).toBe(start - 2);
    expect((await call('PATCH', `/api/jobcards/${otherId}/status`, b.token, { status: 'Cancelled' })).status).toBe(200);
    expect((await call('DELETE', `/api/jobcards/${otherId}`, b.token)).status).toBe(200);
    expect(await stock()).toBe(start - 2);

    // Force-deleting a delivered job card returns its parts.
    expect((await call('DELETE', `/api/jobcards/${id}?force=true`, a.token)).status).toBe(200);
    expect(await stock()).toBe(start);
  });

  it('keeps uploads in the right workshop even though multer drops the async context', async () => {
    const jobs = await call('GET', '/api/jobcards', a.token);
    const jobId = (jobs.body.data || [])[0]._id;
    const form = new FormData();
    form.append('type', 'Other');
    form.append('file', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'test.pdf');
    const res = await fetch(`${base}/api/jobcards/${jobId}/documents`, { method: 'POST', headers: { Authorization: `Bearer ${a.token}` }, body: form });
    expect(res.status, await res.clone().text()).toBeLessThan(300);
    const docs = await call('GET', `/api/jobcards/${jobId}/documents`, a.token);
    expect(docs.body.data.length).toBe(1);
  });

  it('throws instead of reading every workshop when no context is set', async () => {
    await expect(models.Customer.find()).rejects.toThrow(/without a workshop context/);
    await expect(models.Customer.aggregate([{ $match: {} }])).rejects.toThrow(/without a workshop context/);
  });

  it('lets workshop admins manage their own team only, within plan limits', async () => {
    const created = await call('POST', '/api/users', a.token, { name: 'Advisor One', email: 'adv1@alpha.test', password: 'password123', role: 'Service Advisor' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const teamB = await call('GET', '/api/users', b.token);
    expect(teamB.body.data.map((u: any) => u.email)).toEqual(['owner@beta.test']);
    expect((await call('PUT', `/api/users/${created.body.data.id}`, b.token, { isActive: false })).status).toBe(404);

    // Trial plan allows 3 active users: owner + adv1 + one more.
    expect((await call('POST', '/api/users', a.token, { name: 'Two', email: 'adv2@alpha.test', password: 'password123' })).status).toBe(201);
    const over = await call('POST', '/api/users', a.token, { name: 'Three', email: 'adv3@alpha.test', password: 'password123' });
    expect(over.status).toBe(402);
    expect(over.body.code).toBe('PLAN_LIMIT');

    const login = await call('POST', '/api/auth/login', undefined, { email: 'adv1@alpha.test', password: 'password123' });
    expect(login.status).toBe(200);
    expect(login.body.tenant.name).toBe('Alpha Motors');
    expect((await call('POST', '/api/users', login.body.accessToken, { name: 'X', email: 'x@alpha.test', password: 'password123' })).status).toBe(403);
  });

  it('makes an expired trial read-only and blocks a suspended workshop', async () => {
    await context.runUnscoped(() => models.Tenant.updateOne({ _id: b.tenant.id }, { $set: { trialEndsAt: new Date(Date.now() - 1000) } }));
    expect((await call('GET', '/api/customers', b.token)).status).toBe(200);
    const write = await call('POST', '/api/customers', b.token, { name: 'Late', phone: '9876500009' });
    expect(write.status).toBe(402);
    expect(write.body.code).toBe('SUBSCRIPTION_INACTIVE');

    await context.runUnscoped(() => models.Tenant.updateOne({ _id: b.tenant.id }, { $set: { status: 'suspended' } }));
    const blocked = await call('GET', '/api/customers', b.token);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('TENANT_SUSPENDED');
    expect((await call('POST', '/api/auth/login', undefined, { email: 'owner@beta.test', password: 'password123' })).status).toBe(403);
  });

  it('restricts the platform console to platform administrators', async () => {
    expect((await call('GET', '/api/platform/tenants', a.token)).status).toBe(403);
    await context.runUnscoped(() => models.User.updateOne({ email: 'owner@alpha.test' }, { $set: { isPlatformAdmin: true } }));
    const list = await call('GET', '/api/platform/tenants', a.token);
    expect(list.status).toBe(200);
    expect(list.body.data.map((t: any) => t.name).sort()).toEqual(['Alpha Motors', 'Beta Garage']);
    const beta = list.body.data.find((t: any) => t.name === 'Beta Garage');
    expect(beta.usage.jobCards).toBe(1);

    const reactivate = await call('PATCH', `/api/platform/tenants/${b.tenant.id}`, a.token, { status: 'active', plan: 'growth' });
    expect(reactivate.status).toBe(200);
    expect((await call('POST', '/api/customers', b.token, { name: 'Back', phone: '9876500010' })).status).toBe(201);
  });

  it('ends other sessions when the password changes', async () => {
    const before = await call('POST', '/api/auth/login', undefined, { email: 'adv2@alpha.test', password: 'password123' });
    expect((await call('GET', '/api/auth/me', before.body.accessToken)).status).toBe(200);
    const changed = await call('POST', '/api/auth/change-password', undefined, { email: 'adv2@alpha.test', currentPassword: 'password123', newPassword: 'newpassword123' });
    expect(changed.status).toBe(200);
    expect((await call('GET', '/api/auth/me', before.body.accessToken)).status).toBe(401);
  });
});
