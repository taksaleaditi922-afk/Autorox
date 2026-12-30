// GarageBabu booking feed v1: Express example.
//
// Run:  npm install && GARAGEBABU_FEED_KEY=<long random key> node server.js
// Then: GET http://localhost:4100/garagebabu/bookings   (header: Authorization: Bearer <key>)
//
// Replace findBookings() and toFeedBooking() with your own database and fields.
import crypto from 'node:crypto';
import express from 'express';

const FEED_KEY = process.env.GARAGEBABU_FEED_KEY || '';
if (FEED_KEY.length < 32) {
  console.error('Set GARAGEBABU_FEED_KEY to a random key of at least 32 characters, e.g. `openssl rand -hex 24`.');
  process.exit(1);
}
const MAX_PER_PAGE = 100;

// ---------------------------------------------------------------------------
// Your data. This sample keeps bookings in memory; use your database instead.
// ---------------------------------------------------------------------------
const SAMPLE = [
  { id: 'BK-1001', status: 'confirmed', created_at: '2026-12-20T09:10:00+05:30', updated_at: '2026-12-20T09:12:00+05:30', slot: '2026-12-31T10:30:00+05:30', mode: 'pickup',
    customer_name: 'Ravi Kumar', mobile: '9800000001', email: '', address: 'Andheri East, Mumbai', reg_no: 'MH02AB1234', make: 'Maruti Suzuki', model: 'Swift', fuel: 'Petrol',
    services: [{ title: 'General service', price: 3499 }], total: 3499, payment: 'cod', paid: false },
  { id: 'BK-1002', status: 'new', created_at: '2026-12-21T11:00:00+05:30', updated_at: '2026-12-21T11:00:00+05:30', slot: '2027-01-02T16:00:00+05:30', mode: 'walk-in',
    customer_name: 'Anita Shah', mobile: '9800000002', email: 'anita@example.com', address: '', reg_no: 'MH04CD5678', make: 'Hyundai', model: 'i20', fuel: 'Diesel',
    services: [{ title: 'AC gas top-up', price: 1299 }, { title: 'Car wash', price: 399 }], total: 1698, payment: 'upi', paid: true },
  { id: 'BK-1003', status: 'cancelled', created_at: '2026-12-21T12:30:00+05:30', updated_at: '2026-12-22T08:00:00+05:30', slot: '2026-12-23T09:00:00+05:30', mode: 'pickup',
    customer_name: 'Imran Shaikh', mobile: '9800000003', email: '', address: 'Thane West', reg_no: '', make: 'Tata', model: 'Nexon', fuel: 'Electric',
    services: [{ title: 'Brake pad replacement', price: 2499 }], total: 2499, payment: 'cod', paid: false },
  { id: 'BK-1004', status: 'completed', created_at: '2026-12-22T10:00:00+05:30', updated_at: '2026-12-24T18:45:00+05:30', slot: '2026-12-24T11:00:00+05:30', mode: 'doorstep',
    customer_name: 'Priya Nair', mobile: '9800000004', email: '', address: 'Powai, Mumbai', reg_no: 'MH01EF9012', make: 'Honda', model: 'City', fuel: 'Petrol',
    services: [{ title: 'Battery replacement', price: 5200 }], total: 5200, payment: 'card', paid: true },
  { id: 'BK-1005', status: 'confirmed', created_at: '2026-12-28T15:20:00+05:30', updated_at: '2026-12-29T10:05:00+05:30', slot: '2027-01-03T12:00:00+05:30', mode: 'pickup',
    customer_name: 'Suresh Patil', mobile: '9800000005', email: '', address: 'Vashi, Navi Mumbai', reg_no: 'MH43GH3456', make: 'Mahindra', model: 'XUV700', fuel: 'Diesel',
    services: [{ title: 'Wheel alignment', price: 899 }], total: 899, payment: 'cod', paid: false },
];

/**
 * Bookings with updated_at >= since, oldest change first (ties broken by id), one page.
 *
 *   SQL:      SELECT * FROM bookings WHERE updated_at >= $1 ORDER BY updated_at, id LIMIT $2 OFFSET $3
 *             (and SELECT count(*) ... for total)
 *   Mongoose: Booking.find({ updatedAt: { $gte: since } }).sort({ updatedAt: 1, _id: 1 }).skip(offset).limit(limit)
 *
 * Index (updated_at, id) so this stays fast. Keep cancelled bookings in the
 * results: that is how GarageBabu learns about cancellations.
 */
async function findBookings({ since, offset, limit }) {
  const rows = SAMPLE
    .filter((r) => !since || Date.parse(r.updated_at) >= since.getTime())
    .sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at) || a.id.localeCompare(b.id));
  return { rows: rows.slice(offset, offset + limit), total: rows.length };
}

/** One of your rows → one feed booking. Leave out what you don't have. */
function toFeedBooking(row) {
  return {
    id: row.id,
    number: row.id,
    status: row.status, // new | confirmed | completed | cancelled
    createdAt: row.created_at,
    modifiedAt: row.updated_at,
    url: `https://your-app.example.com/admin/bookings/${encodeURIComponent(row.id)}`,
    booking: { dateTime: row.slot, mode: row.mode },
    customer: { name: row.customer_name, phone: row.mobile, email: row.email, address: row.address },
    vehicle: { registrationNumber: row.reg_no, make: row.make, model: row.model, fuelType: row.fuel },
    items: row.services.map((s) => ({ name: s.title, kind: 'service', qty: 1, total: s.price })),
    totals: { total: row.total, currency: 'INR' },
    payment: { method: row.payment, paid: row.paid },
    note: '',
  };
}

// ---------------------------------------------------------------------------
// The endpoint. Usually no changes needed below.
// ---------------------------------------------------------------------------
const sha256 = (value) => crypto.createHash('sha256').update(value).digest();

function requireFeedKey(req, res, next) {
  const header = req.get('authorization') || '';
  const key = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  // Compare hashes so the comparison takes the same time whatever the key.
  if (!key || !crypto.timingSafeEqual(sha256(key), sha256(FEED_KEY))) {
    return res.status(401).json({ error: 'bad_key', message: 'Missing or wrong key.' });
  }
  next();
}

/** ISO 8601 (an offset is expected; none means UTC) or Unix seconds. */
function parseSince(raw) {
  if (raw === undefined || raw === '') return null;
  const date = /^\d+$/.test(raw) ? new Date(Number(raw) * 1000) : new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

const app = express();
app.disable('x-powered-by');

app.get('/garagebabu/bookings', requireFeedKey, async (req, res, next) => {
  try {
    const since = parseSince(req.query.since);
    if (since === undefined) return res.status(400).json({ error: 'bad_since', message: 'since must be ISO 8601 or Unix seconds.' });
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const perPage = Math.min(MAX_PER_PAGE, Math.max(1, parseInt(req.query.per_page, 10) || 50));

    const { rows, total } = await findBookings({ since, offset: (page - 1) * perPage, limit: perPage });
    const bookings = rows.map(toFeedBooking);

    res.set('Cache-Control', 'no-store');
    res.json({
      version: 1,
      page,
      perPage,
      total,
      totalPages: Math.ceil(total / perPage),
      nextSince: bookings.length ? bookings[bookings.length - 1].modifiedAt : since ? since.toISOString() : null,
      bookings,
    });
  } catch (err) {
    next(err);
  }
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'server_error' });
});

const port = Number(process.env.PORT) || 4100;
app.listen(port, () => console.log(`Booking feed on http://localhost:${port}/garagebabu/bookings`));
