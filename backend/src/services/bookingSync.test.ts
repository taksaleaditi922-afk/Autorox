import { afterEach, describe, expect, it } from 'vitest';
import { parseHttpsUrl, isPrivateAddress } from './connectors/http.js';
import { evaluate, getPath, mapRecord, missingRequired, splitBySeparator, toUtcIso, validateMapping } from './connectors/mapping.js';
import { prepareRestConfig } from './connectors/rest.js';
import { prepareWooConfig, storeBase, wooRecord } from './connectors/woocommerce.js';
import { feedRecord } from './connectors/feed.js';
import { trimRaw } from './bookingSyncService.js';
import { seal, open } from './secretBox.js';

describe('link checks for connections', () => {
  afterEach(() => { delete process.env.BOOKING_SYNC_ALLOW_INSECURE; });

  it('accepts a normal https link', () => {
    expect(parseHttpsUrl(' https://gocarclinic.com/wp-json/wc/v3/orders ').toString()).toBe('https://gocarclinic.com/wp-json/wc/v3/orders');
  });

  it('refuses links that could reach the server itself or leak a password', () => {
    for (const bad of [
      'http://gocarclinic.com/x',
      'https://127.0.0.1/x',
      'https://[::1]/x',
      'https://localhost/x',
      'https://10.0.0.5/x',
      'https://user:pass@gocarclinic.com/x',
      'https://gocarclinic.com:8443/x',
      'ftp://gocarclinic.com/x',
      'gocarclinic.com/x',
    ]) {
      expect(() => parseHttpsUrl(bad), bad).toThrow();
    }
  });

  it('knows private and loopback addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.5.4', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1', '0.0.0.0']) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '151.101.1.1', '2606:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false);
  });
});

describe('secret box', () => {
  it('round-trips and detects tampering', () => {
    const sealed = seal('{"token":"abc"}');
    expect(sealed).not.toContain('abc');
    expect(open(sealed)).toBe('{"token":"abc"}');
    const parts = sealed.split(':');
    parts[3] = `${parts[3].slice(0, -2)}AA`;
    expect(open(parts.join(':'))).toBeNull();
    expect(open('nonsense')).toBeNull();
  });
});

describe('field mapping language', () => {
  const record = {
    id: 42,
    client: { firstName: 'Anita', lastName: 'Shah', phone: '' , mobile: '+919800000002' },
    services: [{ label: 'AC gas top-up', amount: '1299.00' }],
    meta_data: [{ key: '_gcc_vehicle_reg', value: 'MH04CD5678' }, { key: 'list', value: ['Flat 4', 'Tower B'] }],
    title: 'Oil change - Honda -  City',
  };

  it('follows paths, indexes and selectors', () => {
    expect(getPath(record, 'client.firstName')).toBe('Anita');
    expect(getPath(record, 'services.0.label')).toBe('AC gas top-up');
    expect(getPath(record, 'meta_data[key=_gcc_vehicle_reg].value')).toBe('MH04CD5678');
    expect(getPath(record, 'meta:_gcc_vehicle_reg')).toBe('MH04CD5678');
    expect(getPath(record, 'client.nothing.deeper')).toBeUndefined();
    expect(getPath(record, '__proto__.polluted')).toBeUndefined();
    expect(getPath(record, '')).toBe(record);
  });

  it('evaluates first, join, split, const and template', () => {
    expect(evaluate({ first: ['client.phone', 'client.mobile'] }, record)).toBe('+919800000002');
    expect(evaluate({ join: ['client.firstName', 'client.lastName'], sep: ' ' }, record)).toBe('Anita Shah');
    expect(evaluate({ split: 'title', sep: ' - ', index: 1 }, record)).toBe('Honda');
    expect(evaluate({ split: 'title', sep: ' - ', index: -1 }, record)).toBe('City');
    expect(evaluate({ const: 'INR' }, record)).toBe('INR');
    expect(evaluate({ template: 'https://app.example.com/b/{id}' }, record)).toBe('https://app.example.com/b/42');
    expect(evaluate({ template: 'https://x/{missing}' }, record)).toBeUndefined();
    expect(evaluate({ join: ['meta:list'] }, record)).toBe('Flat 4, Tower B');
  });

  it('splits at literal text only (no patterns)', () => {
    expect(splitBySeparator('A – B — C', [' – ', ' — '])).toEqual(['A', 'B', 'C']);
    expect(splitBySeparator('a.*b', '.*')).toEqual(['a', 'b']);
    expect(splitBySeparator('no separator', ' - ')).toEqual(['no separator']);
  });

  it('validates mappings from admins', () => {
    expect(() => validateMapping({})).toThrow(/booking id/);
    expect(() => validateMapping({ id: 'id', bogus: 'x' })).toThrow(/Unknown/);
    expect(() => validateMapping({ id: { first: [] } })).toThrow();
    expect(() => validateMapping({ id: { split: 'a', sep: 'x'.repeat(11) } })).toThrow(/sep/);
    expect(() => validateMapping({ id: 'id', items: { path: 'services', fields: { colour: 'x' } } })).toThrow(/unknown field/);
    expect(validateMapping({ id: 'id', 'customer.name': '' })).toEqual({ id: 'id' });
  });

  it('reads times in the right zone', () => {
    expect(toUtcIso('2026-12-10 13:15:00')).toBe('2026-12-10T07:45:00.000Z');
    expect(toUtcIso('2026-12-10T13:15')).toBe('2026-12-10T07:45:00.000Z');
    expect(toUtcIso('2026-12-10T13:15:00+05:30')).toBe('2026-12-10T07:45:00.000Z');
    expect(toUtcIso('2026-12-10T07:45:00Z')).toBe('2026-12-10T07:45:00.000Z');
    expect(toUtcIso(1798873200)).toBe(new Date(1798873200 * 1000).toISOString());
    expect(toUtcIso(1798873200000)).toBe(new Date(1798873200000).toISOString());
    expect(toUtcIso('2026-07-01 12:00:00', 'Europe/London')).toBe('2026-07-01T11:00:00.000Z');
    expect(toUtcIso('2026-01-01 12:00:00', 'Europe/London')).toBe('2026-01-01T12:00:00.000Z');
    expect(toUtcIso('next tuesday')).toBe('');
    expect(toUtcIso('')).toBe('');
  });

  it('maps a record into an order and reports what is missing', () => {
    const mapping = validateMapping({
      id: 'id',
      status: { const: 'BOOKED' },
      'customer.name': { join: ['client.firstName', 'client.lastName'], sep: ' ' },
      'customer.phone': { first: ['client.phone', 'client.mobile'] },
      'vehicle.registrationNumber': 'meta:_gcc_vehicle_reg',
      items: { path: 'services', fields: { name: 'label', total: 'amount' } },
    });
    const order = mapRecord(record, mapping, { statusMap: { BOOKED: 'new' } });
    expect(order).toMatchObject({ id: '42', status: 'new', customer: { name: 'Anita Shah', phone: '+919800000002' }, vehicle: { registrationNumber: 'MH04CD5678' } });
    expect(order.items).toEqual([{ name: 'AC gas top-up', total: '1299.00' }]);
    expect(missingRequired(order)).toEqual([]);
    expect(missingRequired(order, { needModified: true })).toEqual(['modifiedAt']);
    expect(missingRequired({ id: '1' })).toEqual(['status', 'customer.name or customer.phone']);
  });

  it('treats an empty items path as the record itself', () => {
    const order = mapRecord({ id: 7, service: 'Wheel alignment', amount: '899.00' }, { id: 'id', items: { path: '', fields: { name: 'service', total: 'amount' } } });
    expect(order.items).toEqual([{ name: 'Wheel alignment', total: '899.00' }]);
  });
});

describe('REST connector settings', () => {
  it('cleans a FastAPI-style config and moves URL query into fixed parameters', () => {
    const { config } = prepareRestConfig({
      url: 'https://garage-api.example.com/v1/appointments?branch=pune',
      auth: { type: 'header', headerName: 'X-API-Key' },
      pagination: { type: 'offset', size: 100 },
      incremental: { param: 'modified_after' },
      mapping: { id: 'appointment_id', status: 'status', modifiedAt: 'modified_on', 'customer.name': 'customer_name' },
    });
    expect(config.url).toBe('https://garage-api.example.com/v1/appointments');
    expect(config.query).toEqual({ branch: 'pune' });
    expect(config.pagination).toMatchObject({ type: 'offset', offsetParam: 'offset', limitParam: 'limit', size: 100 });
    expect(config.incremental).toEqual({ param: 'modified_after', format: 'iso', cursorFrom: 'field' });
  });

  it('refuses secrets in the URL and unsafe headers', () => {
    expect(() => prepareRestConfig({ url: 'https://a.example.com/x?api_key=123', mapping: { id: 'id' } })).toThrow(/sign-in/);
    expect(() => prepareRestConfig({ url: 'https://a.example.com/x', auth: { type: 'header', headerName: 'Host' }, mapping: { id: 'id' } })).toThrow();
    expect(() => prepareRestConfig({ url: 'https://a.example.com/x', pagination: { type: 'cursor' }, mapping: { id: 'id' } })).toThrow(/cursor/);
  });
});

describe('WooCommerce and the GoCarClinic preset', () => {
  const config = prepareWooConfig({ preset: 'gocarclinic' }).config;
  const order = {
    id: 5012,
    number: '5012',
    status: 'processing',
    date_created_gmt: '2026-12-09T09:00:00',
    date_modified_gmt: '2026-12-09T09:05:00',
    date_paid_gmt: null,
    currency: 'INR',
    total: '2499.00',
    discount_total: '0.00',
    shipping_total: '0.00',
    total_tax: '0.00',
    payment_method: 'cod',
    payment_method_title: 'Cash on delivery',
    transaction_id: '',
    customer_note: 'Please call before coming',
    billing: { first_name: 'Ravi', last_name: 'Kumar', phone: '9800000001', email: 'RAVI@example.com', address_1: '12 MG Road', address_2: '', city: 'Pune', state: 'MH', postcode: '411001' },
    shipping: {},
    meta_data: [
      { id: 1, key: '_billing_date_time', value: '2026-12-10 13:15:00' },
      { id: 2, key: '_billing_mode', value: 'Doorstep' },
      { id: 3, key: '_gcc_vehicle_reg', value: 'MH12AB1234' },
      { id: 4, key: '_wcfmmp_user_location', value: 'Baner, Pune' },
      { id: 5, key: '_wcfmmp_user_location_lat', value: '18.56' },
      { id: 6, key: '_wcfmmp_user_location_lng', value: '73.78' },
      { id: 7, key: '_gcc_service_address_details', value: ['Flat 4', 'Tower B'] },
    ],
    line_items: [{ id: 1, name: 'General Service – Maruti – Petrol – Swift', product_id: 101, variation_id: 0, quantity: 1, total: '2499.00', sku: 'gs' }],
  };

  it('normalises the store link', () => {
    expect(storeBase('https://gocarclinic.com/wp-json/wc/v3/orders')).toBe('https://gocarclinic.com');
    expect(storeBase('https://shop.example.com/store/wp-admin/')).toBe('https://shop.example.com/store');
    expect(config.storeUrl).toBe('https://gocarclinic.com');
    expect(config.itemName.separator).toEqual([' – ', ' — ']);
  });

  it('maps a GoCarClinic order into a booking', () => {
    const record = wooRecord(order, config);
    expect(record.missing).toEqual([]);
    expect(record.skip).toBeUndefined();
    expect(record.order).toMatchObject({
      id: '5012',
      status: 'processing',
      modifiedAt: '2026-12-09T09:05:00.000Z',
      url: 'https://gocarclinic.com/wp-admin/admin.php?page=wc-orders&action=edit&id=5012',
      booking: { dateTime: '2026-12-10T07:45:00.000Z', raw: '2026-12-10 13:15:00', mode: 'Doorstep' },
      customer: { name: 'Ravi Kumar', phone: '9800000001', city: 'Pune', pincode: '411001' },
      vehicle: { registrationNumber: 'MH12AB1234', make: 'Maruti', fuelType: 'Petrol', model: 'Swift', label: 'Maruti Swift Petrol' },
      location: { address: 'Baner, Pune', details: 'Flat 4, Tower B', lat: '18.56', lng: '73.78' },
      payment: { paid: false, title: 'Cash on delivery' },
      note: 'Please call before coming',
    });
    expect(record.order.items).toEqual([{ fullName: 'General Service – Maruti – Petrol – Swift', name: 'General Service', qty: 1, total: 2499, sku: 'gs', kind: 'service' }]);
  });

  it('skips membership-only orders without a slot, and marks memberships', () => {
    const membership = { ...order, meta_data: [], line_items: [{ id: 2, name: 'Gold Plan', product_id: 332600, quantity: 1, total: '999.00' }] };
    const record = wooRecord(membership, config);
    expect(record.order.items[0].kind).toBe('membership');
    expect(record.skip).toMatch(/Membership/);
    const withSlot = wooRecord({ ...membership, meta_data: [{ key: 'billing_date_time', value: '2026-12-11 10:00' }] }, config);
    expect(withSlot.skip).toBeUndefined();
  });
});

describe('booking feed records', () => {
  it('needs a changed time and tidies ids and status', () => {
    const ok = feedRecord({ id: 9, status: 'Confirmed', modifiedAt: '2026-12-29 10:05:00', customer: { phone: '98' } });
    expect(ok.order).toMatchObject({ id: '9', status: 'confirmed', modifiedAt: '2026-12-29T04:35:00.000Z' });
    expect(ok.missing).toEqual([]);
    expect(feedRecord({ id: 9, status: 'new', customer: { name: 'A' } }).missing).toEqual(['modifiedAt']);
  });
});

describe('preview trimming', () => {
  it('cuts long text and big lists and drops _links', () => {
    const trimmed: any = trimRaw({ a: 'x'.repeat(500), list: Array.from({ length: 40 }, (_, i) => i), _links: { self: [] } });
    expect(trimmed.a.length).toBe(301);
    expect(trimmed.list).toHaveLength(31);
    expect(trimmed._links).toBeUndefined();
  });
});
