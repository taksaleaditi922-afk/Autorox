// ---------------------------------------------------------------------------
// Online bookings from a booking website (GoCarClinic): pulled from its API by
// bookingSyncService, or pushed in with a workshop API key. Staff work them
// like tickets and turn them into job cards.
// ---------------------------------------------------------------------------
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import ApiKey from '../models/ApiKey.js';
import Tenant from '../models/Tenant.js';
import Booking, { BOOKING_STATUSES } from '../models/Booking.js';
import JobCard from '../models/JobCard.js';
import Customer from '../models/Customer.js';
import Vehicle, { FUEL_TYPES } from '../models/Vehicle.js';
import ApiError from '../utils/ApiError.js';
import { runUnscoped, runWithTenant } from '../tenancy/context.js';
import { accessLevel } from '../tenancy/plans.js';
import { createJobCard } from './jobCardService.js';
import { auditEvent } from './auditService.js';

const SOURCE_LABELS: Record<string, string> = { gocarclinic: 'GoCarClinic' };
export const sourceLabel = (source: string) => SOURCE_LABELS[source] || source;

const str = (value: unknown, max = 200) => (value == null ? '' : String(value).replace(/\s+/g, ' ').trim().slice(0, max));
const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const coord = (value: unknown, limit: number) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
};
const normaliseReg = (value: unknown) => str(value, 20).toUpperCase().replace(/[\s-]+/g, '');
const hashKey = (key: string) => crypto.createHash('sha256').update(key).digest('hex');
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CANCELLED_EXTERNAL = ['cancelled', 'canceled', 'refunded', 'failed', 'trash', 'rejected'];

/** Website dates: ISO with offset, or "YYYY-MM-DDTHH:MM" local India time. */
export function parseBookingTime(iso: unknown, raw: unknown): Date | null {
  for (const candidate of [iso, raw]) {
    const text = str(candidate, 40);
    if (!text) continue;
    const local = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(text) ? `${text.length === 16 ? `${text}:00` : text}+05:30` : text;
    const date = new Date(local);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return null;
}

// ---------------------------------------------------------------------------
// API keys
// ---------------------------------------------------------------------------

export async function createApiKey(tenantId: string, actor: any, payload: any) {
  const name = str(payload?.name, 80) || 'Website';
  const source = str(payload?.source, 40).toLowerCase().replace(/[^a-z0-9-]/g, '') || 'website';
  const key = `gbk_${crypto.randomBytes(24).toString('base64url')}`;
  const doc = await runUnscoped(() =>
    ApiKey.create({ tenantId, name, source, prefix: key.slice(0, 10), hash: hashKey(key), createdBy: { userId: actor?._id || null, email: actor?.email || '' } })
  );
  return { success: true, data: { ...doc.toSafeJSON(), key }, message: 'Copy this key now. It will not be shown again.' };
}

export async function listApiKeys(tenantId: string) {
  const keys = await runUnscoped(() => ApiKey.find({ tenantId }).sort({ createdAt: -1 }));
  return { success: true, data: keys.map((k) => k.toSafeJSON()) };
}

export async function revokeApiKey(tenantId: string, id: string) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid key id');
  const key = await runUnscoped(() => ApiKey.findOne({ _id: id, tenantId }));
  if (!key) throw new ApiError(404, 'Key not found');
  if (!key.revokedAt) {
    key.revokedAt = new Date();
    await runUnscoped(() => key.save());
  }
  return { success: true, data: key.toSafeJSON(), message: 'Key revoked. The website can no longer send bookings with it.' };
}

/** Find the workshop a key belongs to. Throws 401/403 for bad or blocked keys. */
export async function authenticateApiKey(raw: string) {
  const key = String(raw || '').trim();
  if (!key.startsWith('gbk_') || key.length > 100) throw new ApiError(401, 'Missing or invalid API key');
  return runUnscoped(async () => {
    const doc: any = await ApiKey.findOne({ hash: hashKey(key) });
    if (!doc || doc.revokedAt) throw new ApiError(401, 'Missing or invalid API key');
    const tenant = await Tenant.findById(doc.tenantId);
    if (!tenant) throw new ApiError(401, 'Missing or invalid API key');
    // Bookings still arrive when a plan lapses (read-only), so none are lost; a suspended workshop refuses them.
    if (accessLevel(tenant) === 'blocked') throw new ApiError(403, 'This workshop account is suspended.');
    ApiKey.updateOne({ _id: doc._id }, { $set: { lastUsedAt: new Date() } }).catch(() => {});
    return { key: doc, tenant };
  });
}

// ---------------------------------------------------------------------------
// Receiving bookings
// ---------------------------------------------------------------------------

/** Turn the website's order payload into booking fields. */
export function normaliseOrder(order: any) {
  const items = (Array.isArray(order?.items) ? order.items : []).slice(0, 50).map((item: any) => {
    const fullName = str(item?.fullName || item?.name, 200);
    return {
      name: str(item?.name, 160) || fullName.split(' – ')[0],
      fullName,
      sku: str(item?.sku, 120),
      category: str(item?.category, 80),
      kind: ['service', 'membership', 'other'].includes(item?.kind) ? item.kind : /membership/i.test(`${item?.category} ${fullName}`) ? 'membership' : 'service',
      qty: Math.max(0, num(item?.qty) || 1),
      total: num(item?.total),
    };
  });
  const url = str(order?.url, 300);
  return {
    externalNumber: str(order?.number || order?.id, 40),
    externalStatus: str(order?.status, 40).toLowerCase(),
    externalUrl: /^https?:\/\//i.test(url) ? url : '',
    externalCreatedAt: parseBookingTime(order?.createdAt, null),
    mode: str(order?.booking?.mode, 40),
    scheduledAt: parseBookingTime(order?.booking?.dateTime, order?.booking?.raw),
    scheduledRaw: str(order?.booking?.raw, 40),
    customer: {
      name: str(order?.customer?.name, 120),
      phone: str(order?.customer?.phone, 20),
      email: str(order?.customer?.email, 120).toLowerCase(),
      address: str(order?.customer?.address, 300),
      city: str(order?.customer?.city, 80),
      state: str(order?.customer?.state, 80),
      pincode: str(order?.customer?.pincode, 12),
    },
    location: {
      address: str(order?.location?.address, 300),
      details: str(order?.location?.details, 300),
      lat: coord(order?.location?.lat, 90),
      lng: coord(order?.location?.lng, 180),
    },
    vehicle: {
      registrationNumber: normaliseReg(order?.vehicle?.registrationNumber),
      make: str(order?.vehicle?.make, 60),
      model: str(order?.vehicle?.model, 80),
      fuelType: str(order?.vehicle?.fuelType, 30),
      label: str(order?.vehicle?.label, 120),
    },
    items,
    totals: {
      subtotal: num(order?.totals?.subtotal),
      discount: num(order?.totals?.discount),
      shipping: num(order?.totals?.shipping),
      tax: num(order?.totals?.tax),
      total: num(order?.totals?.total),
      currency: str(order?.totals?.currency, 3).toUpperCase() || 'INR',
    },
    payment: {
      method: str(order?.payment?.method, 40),
      title: str(order?.payment?.title, 80),
      paid: order?.payment?.paid === true,
      transactionId: str(order?.payment?.transactionId, 120),
    },
    customerNote: str(order?.note, 1000),
  };
}

const fillBlanks = (current: any, incoming: any) => {
  const out = { ...current };
  for (const [key, value] of Object.entries(incoming)) {
    if ((out[key] === '' || out[key] == null) && value !== '' && value != null) out[key] = value;
  }
  return out;
};
const overwriteWithValues = (current: any, incoming: any) => {
  const out = { ...current };
  for (const [key, value] of Object.entries(incoming)) if (value !== '' && value != null) out[key] = value;
  return out;
};
const plain = (sub: any) => (sub?.toObject ? sub.toObject() : { ...(sub || {}) });

/** POST /api/integrations/bookings — create or update the booking for a website order. */
export async function ingestBooking(payload: any, auth: { key: any; tenant: any }, req?: any, options: { audit?: boolean } = {}) {
  const order = payload?.order;
  const externalId = str(order?.id, 60);
  if (!externalId) throw new ApiError(400, 'order.id is required');
  const source = auth.key.source;
  const label = str(auth.key.label, 80) || sourceLabel(source);
  const data = normaliseOrder(order);
  const cancelledOutside = CANCELLED_EXTERNAL.includes(data.externalStatus);

  const apply = async () => {
    const booking: any = await Booking.findOne({ source, externalId });
    const now = new Date();
    if (!booking) {
      const created: any = await Booking.create({
        source,
        sourceName: label,
        externalId,
        ...data,
        status: cancelledOutside ? 'cancelled' : 'new',
        cancelledBy: cancelledOutside ? 'website' : '',
        history: [{ action: `Received from ${label}`, by: auth.key.name, at: now, details: `Order #${data.externalNumber} · ${data.externalStatus || 'new'}` }],
        lastSyncedAt: now,
      });
      return { booking: created, created: true };
    }

    const previousStatus = booking.externalStatus;
    booking.sourceName = label;
    for (const field of ['externalNumber', 'externalStatus', 'externalUrl', 'mode', 'scheduledRaw', 'customerNote'] as const) booking[field] = data[field];
    if (data.externalCreatedAt) booking.externalCreatedAt = data.externalCreatedAt;
    booking.items = data.items;
    booking.totals = data.totals;
    booking.payment = data.payment;
    booking.location = data.location;
    booking.customer = booking.staffEdited?.customer ? fillBlanks(plain(booking.customer), data.customer) : overwriteWithValues(plain(booking.customer), data.customer);
    booking.vehicle = booking.staffEdited?.vehicle ? fillBlanks(plain(booking.vehicle), data.vehicle) : overwriteWithValues(plain(booking.vehicle), data.vehicle);
    if (!booking.staffEdited?.scheduledAt && data.scheduledAt) booking.scheduledAt = data.scheduledAt;

    if (previousStatus !== data.externalStatus) {
      booking.history.push({ action: `${label} status changed`, by: auth.key.name, at: now, details: `${previousStatus || '—'} → ${data.externalStatus || '—'}` });
    }
    if (cancelledOutside && ['new', 'confirmed'].includes(booking.status)) {
      booking.status = 'cancelled';
      booking.cancelledBy = 'website';
      booking.history.push({ action: `Cancelled on ${label}`, by: auth.key.name, at: now });
    } else if (cancelledOutside && booking.status === 'converted' && previousStatus !== data.externalStatus) {
      booking.history.push({ action: `Cancelled on ${label}`, by: auth.key.name, at: now, details: `Job card ${booking.jobCardNumber} is still open. Check with the customer.` });
    } else if (!cancelledOutside && booking.status === 'cancelled' && booking.cancelledBy === 'website') {
      booking.status = 'new';
      booking.cancelledBy = '';
      booking.history.push({ action: `Restored on ${label}`, by: auth.key.name, at: now });
    }
    booking.lastSyncedAt = now;
    await booking.save();
    return { booking, created: false };
  };

  const result = await runWithTenant(String(auth.tenant._id), async () => {
    try {
      return await apply();
    } catch (err: any) {
      // Two pushes of a new order at once: the second becomes an update.
      if (err?.code === 11000) return apply();
      throw err;
    }
  });

  if (result.created && options.audit !== false) {
    await auditEvent(req, {
      action: 'integration.booking_received',
      summary: `New ${label} booking #${result.booking.externalNumber} from ${result.booking.customer?.name || 'a customer'}`,
      scope: 'integration',
      tenantId: auth.tenant._id,
      actor: { kind: 'integration', name: auth.key.name, email: '', role: 'integration' },
      target: { type: 'online booking', id: String(result.booking._id), label: `#${result.booking.externalNumber}` },
    });
  }
  return { success: true, data: { id: String(result.booking._id), status: result.booking.status, created: result.created } };
}

// ---------------------------------------------------------------------------
// Working bookings (staff)
// ---------------------------------------------------------------------------

const view = (booking: any) => {
  const json = booking?.toJSON ? booking.toJSON() : booking;
  return { ...json, sourceLabel: json.sourceName || sourceLabel(json.source) };
};

/** Midnight today in India time. */
function startOfTodayIST() {
  const offset = 5.5 * 3600000;
  const now = Date.now() + offset;
  return new Date(now - (now % 86400000) - offset);
}

export async function listBookings(filters: any = {}) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(filters.limit, 10) || 25));
  const query: any = {};
  const statuses = String(filters.status || '').split(',').map((s) => s.trim()).filter((s) => (BOOKING_STATUSES as readonly string[]).includes(s));
  if (statuses.length) query.status = statuses.length === 1 ? statuses[0] : { $in: statuses };
  if (filters.source) query.source = str(filters.source, 40).toLowerCase();
  const today = startOfTodayIST();
  // upcoming: appointments from today on; past: before today.
  if (filters.when === 'upcoming') query.scheduledAt = { $gte: today };
  else if (filters.when === 'past') query.scheduledAt = { $lt: today };
  if (filters.q) {
    const re = new RegExp(escapeRegex(str(filters.q, 80)), 'i');
    query.$or = [{ 'customer.name': re }, { 'customer.phone': re }, { 'vehicle.registrationNumber': re }, { 'vehicle.model': re }, { externalNumber: re }, { 'items.name': re }, { jobCardNumber: re }];
  }
  const sort: any = filters.sort === 'scheduled'
    ? { scheduledAt: 1, createdAt: -1 }
    : filters.sort === 'recent'
      ? { scheduledAt: -1, createdAt: -1 }
      : { createdAt: -1 };
  const [rows, total, counts, upcoming] = await Promise.all([
    Booking.find(query).sort(sort).skip((page - 1) * limit).limit(limit),
    Booking.countDocuments(query),
    Booking.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Booking.countDocuments({ status: { $in: ['new', 'confirmed'] }, scheduledAt: { $gte: today } }),
  ]);
  return {
    success: true,
    data: rows.map(view),
    counts: { ...Object.fromEntries(BOOKING_STATUSES.map((s) => [s, counts.find((c: any) => c._id === s)?.count || 0])), upcoming },
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

export async function bookingSummary() {
  const start = startOfTodayIST();
  const end = new Date(start.getTime() + 86400000);
  const [counts, today, upcoming, upcomingNew] = await Promise.all([
    Booking.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Booking.countDocuments({ status: { $in: ['new', 'confirmed'] }, scheduledAt: { $gte: start, $lt: end } }),
    Booking.countDocuments({ status: { $in: ['new', 'confirmed'] }, scheduledAt: { $gte: start } }),
    Booking.countDocuments({ status: 'new', scheduledAt: { $gte: start } }),
  ]);
  return {
    success: true,
    data: { ...Object.fromEntries(BOOKING_STATUSES.map((s) => [s, counts.find((c: any) => c._id === s)?.count || 0])), today, upcoming, upcomingNew },
  };
}

async function loadBooking(id: string) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid booking id');
  const booking: any = await Booking.findById(id);
  if (!booking) throw new ApiError(404, 'Booking not found');
  return booking;
}

export async function getBooking(id: string) {
  const booking = await loadBooking(id);
  const jobCard = booking.jobCardId ? await JobCard.findById(booking.jobCardId).select('jobCardNumber status grandTotal') : null;
  return { success: true, data: { ...view(booking), jobCard: jobCard ? { id: jobCard._id, number: jobCard.jobCardNumber, status: jobCard.status, grandTotal: jobCard.grandTotal } : null } };
}

// PATCH /api/bookings/:id
export async function updateBooking(id: string, payload: any, actor: any) {
  const booking = await loadBooking(id);
  const who = actor?.email || 'Staff';
  const now = new Date();

  if (payload?.status !== undefined && payload.status !== booking.status) {
    if (!['new', 'confirmed', 'cancelled'].includes(payload.status)) throw new ApiError(400, 'Status must be new, confirmed or cancelled');
    if (booking.status === 'converted') throw new ApiError(400, 'This booking is already a job card. Update the job card instead.');
    booking.history.push({ action: `Marked ${payload.status}`, by: who, at: now, details: str(payload.reason, 300) });
    booking.status = payload.status;
    booking.cancelledBy = payload.status === 'cancelled' ? 'staff' : '';
  }
  if (payload?.customer && typeof payload.customer === 'object') {
    const next = { ...plain(booking.customer) };
    for (const field of ['name', 'phone', 'email', 'address', 'city', 'state', 'pincode']) {
      if (payload.customer[field] !== undefined) next[field] = field === 'email' ? str(payload.customer[field], 120).toLowerCase() : str(payload.customer[field], field === 'address' ? 300 : 120);
    }
    booking.customer = next;
    booking.staffEdited.customer = true;
    booking.history.push({ action: 'Customer details updated', by: who, at: now });
  }
  if (payload?.vehicle && typeof payload.vehicle === 'object') {
    const next = { ...plain(booking.vehicle) };
    if (payload.vehicle.registrationNumber !== undefined) next.registrationNumber = normaliseReg(payload.vehicle.registrationNumber);
    for (const field of ['make', 'model', 'fuelType']) if (payload.vehicle[field] !== undefined) next[field] = str(payload.vehicle[field], 80);
    if (payload.vehicle.year !== undefined) {
      const year = parseInt(payload.vehicle.year, 10);
      next.year = Number.isFinite(year) && year > 1950 && year <= new Date().getFullYear() + 1 ? year : null;
    }
    booking.vehicle = next;
    booking.staffEdited.vehicle = true;
    booking.history.push({ action: 'Vehicle details updated', by: who, at: now, details: [next.registrationNumber, next.make, next.model].filter(Boolean).join(' · ') });
  }
  if (payload?.scheduledAt !== undefined) {
    const when = payload.scheduledAt ? new Date(payload.scheduledAt) : null;
    if (when && Number.isNaN(when.getTime())) throw new ApiError(400, 'Invalid date and time');
    booking.scheduledAt = when;
    booking.staffEdited.scheduledAt = true;
    booking.history.push({ action: 'Appointment time changed', by: who, at: now, details: when ? when.toISOString() : 'cleared' });
  }
  if (payload?.notes !== undefined) booking.notes = str(payload.notes, 2000);
  await booking.save();
  return getBooking(String(booking._id));
}

// POST /api/bookings/:id/job-card — make a job card from the booking.
export async function convertBooking(id: string, payload: any, actor: any) {
  const booking = await loadBooking(id);
  if (booking.jobCardId) throw new ApiError(409, `This booking is already job card ${booking.jobCardNumber}.`);
  if (booking.status === 'cancelled') throw new ApiError(400, 'This booking is cancelled. Mark it new or confirmed first.');

  const registrationNumber = normaliseReg(payload?.registrationNumber ?? booking.vehicle?.registrationNumber);
  if (!registrationNumber || registrationNumber.length < 4) throw new ApiError(400, 'Enter the vehicle registration number');
  const odometer = Number(payload?.odometerReading);
  if (payload?.odometerReading === undefined || payload?.odometerReading === '' || !Number.isFinite(odometer) || odometer < 0) {
    throw new ApiError(400, 'Enter the odometer reading');
  }
  const name = str(payload?.customerName ?? booking.customer?.name, 120);
  const phone = str(payload?.customerPhone ?? booking.customer?.phone, 20);
  if (!name || !phone) throw new ApiError(400, "Add the customer's name and phone first");
  const make = str(payload?.make ?? booking.vehicle?.make, 60);
  const model = str(payload?.model ?? booking.vehicle?.model, 80);
  const fuel = str(payload?.fuelType ?? booking.vehicle?.fuelType, 30);
  const yearInput = parseInt(payload?.year ?? booking.vehicle?.year, 10);
  const year = Number.isFinite(yearInput) && yearInput > 1950 && yearInput <= new Date().getFullYear() + 1 ? yearInput : null;
  const label = booking.sourceName || sourceLabel(booking.source);
  const address = [booking.location?.details, booking.location?.address || booking.customer?.address].filter(Boolean).join(', ');

  // Customer and vehicle records, so the next visit finds them.
  let customer: any = await Customer.findOne({ phone });
  if (!customer) {
    customer = await Customer.create({ name, phone, email: booking.customer?.email || undefined, address: address || undefined, city: booking.customer?.city || undefined, state: booking.customer?.state || undefined, pincode: booking.customer?.pincode || undefined, preferredContactMethod: 'Call' });
  }
  let vehicle: any = await Vehicle.findOne({ registrationNumber });
  if (!vehicle && make && model && year) {
    vehicle = await Vehicle.create({ registrationNumber, make, model, year, fuelType: FUEL_TYPES.includes(fuel) ? fuel : undefined, odometerReading: odometer, owner: customer._id });
  }
  if (vehicle && !vehicle.owner) {
    vehicle.owner = customer._id;
    await vehicle.save();
  }
  if (vehicle && !(customer.vehicles || []).some((v: any) => String(v) === String(vehicle._id))) {
    customer.vehicles = [...(customer.vehicles || []), vehicle._id];
    await customer.save();
  }

  const services = (booking.items || [])
    .filter((item: any) => item.kind !== 'membership' && item.qty > 0)
    .map((item: any) => ({ name: item.name || item.fullName, type: 'service', qty: item.qty, price: Math.round((item.total / item.qty) * 100) / 100, taxType: 'None', taxRate: 0 }));
  const description = services.map((s: any) => s.name).join(', ').slice(0, 480);
  const when = booking.scheduledAt ? new Date(booking.scheduledAt) : new Date();
  const note = [
    `From ${label} order #${booking.externalNumber}`,
    booking.mode ? `(${booking.mode})` : '',
    booking.payment?.title ? `· Payment: ${booking.payment.title}${booking.payment.paid ? ' (paid)' : ''}` : '',
  ].filter(Boolean).join(' ');

  const result = await createJobCard(
    {
      vehicle: { type: '4W', registrationNumber, make, model, fuelType: fuel || undefined, year: year || undefined, odometerReading: odometer },
      vehicleRef: vehicle?._id || null,
      customer: { customerId: customer._id, name, phone, email: booking.customer?.email || undefined, address: address || undefined },
      service: {
        type: 'Maintenance',
        description: description || `${label} booking`,
        priority: 'Medium',
        estimatedDelivery: when,
        specialInstructions: str([booking.customerNote, booking.mode ? `Mode: ${booking.mode}` : ''].filter(Boolean).join(' · '), 500),
      },
      services,
      source: 'Online',
      notes: [note, booking.notes].filter(Boolean).join('\n'),
    },
    actor,
    { booking: { bookingId: booking._id, source: booking.source, sourceName: label, externalNumber: booking.externalNumber } }
  );
  const jobCard: any = result.data;

  const linked = await Booking.findOneAndUpdate(
    { _id: booking._id, jobCardId: null },
    {
      $set: {
        status: 'converted',
        cancelledBy: '',
        jobCardId: jobCard._id,
        jobCardNumber: jobCard.jobCardNumber,
        vehicle: { ...plain(booking.vehicle), registrationNumber, make, model, fuelType: fuel, year },
      },
      $push: { history: { action: 'Job card created', by: actor?.email || 'Staff', at: new Date(), details: jobCard.jobCardNumber } },
    },
    { new: true }
  );
  if (!linked) {
    // Someone else converted it at the same moment: keep theirs.
    await JobCard.deleteOne({ _id: jobCard._id });
    throw new ApiError(409, 'This booking was just turned into a job card by someone else. Refresh to see it.');
  }
  return { success: true, data: { jobCardId: jobCard._id, jobCardNumber: jobCard.jobCardNumber, booking: view(linked) }, message: `Job card ${jobCard.jobCardNumber} created` };
}
