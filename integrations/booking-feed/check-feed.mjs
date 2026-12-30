#!/usr/bin/env node
// Checks a booking feed the way GarageBabu will pull it. Needs Node 18+, no installs.
//
//   read -rs GARAGEBABU_FEED_KEY && export GARAGEBABU_FEED_KEY    # paste the key, press Enter
//   node check-feed.mjs https://your-app.example.com/garagebabu/bookings
//
// It only reads. Nothing is sent anywhere except to the URL you give it.

const url = process.argv[2];
const perPageArg = process.argv.indexOf('--per-page');
const PER_PAGE = perPageArg > 0 ? Number(process.argv[perPageArg + 1]) : 100;
const KEY = process.env.GARAGEBABU_FEED_KEY || '';
const TIMEOUT_MS = 15000;
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_PAGES = 200;

if (!url || !KEY) {
  console.log('Usage: GARAGEBABU_FEED_KEY=<key> node check-feed.mjs <feed url> [--per-page 100]');
  process.exit(2);
}

let failures = 0;
let warnings = 0;
const pass = (msg) => console.log(`  PASS  ${msg}`);
const warn = (msg) => { warnings++; console.log(`  WARN  ${msg}`); };
const fail = (msg) => { failures++; console.log(`  FAIL  ${msg}`); };

const target = new URL(url);
const local = ['localhost', '127.0.0.1', '::1'].includes(target.hostname);
if (target.protocol !== 'https:' && !local) {
  console.log('GarageBabu only connects over https. Use an https:// URL.');
  process.exit(2);
}

async function get(params, key = KEY) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
  const headers = { Accept: 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(u, { headers, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, headers: res.headers, bytes: Buffer.byteLength(text), body };
}

const hasOffset = (s) => /(Z|[+-]\d{2}:?\d{2})$/i.test(String(s));
const time = (s) => (s ? Date.parse(s) : NaN);

function checkBooking(b, where) {
  const problems = [];
  if (typeof b?.id !== 'string' || !b.id.trim()) problems.push('id must be a non-empty string');
  if (typeof b?.status !== 'string' || !b.status.trim()) problems.push('status is missing');
  if (!b?.modifiedAt || Number.isNaN(time(b.modifiedAt))) problems.push('modifiedAt is missing or not a date');
  else if (!hasOffset(b.modifiedAt)) problems.push('modifiedAt has no timezone offset (e.g. +05:30 or Z)');
  if (!b?.customer || !(String(b.customer.name || '').trim() || String(b.customer.phone || '').trim())) problems.push('customer.name or customer.phone is needed');
  const dt = b?.booking?.dateTime;
  if (dt && Number.isNaN(time(dt))) problems.push('booking.dateTime is not a date');
  else if (dt && !hasOffset(dt)) problems.push('booking.dateTime has no timezone offset');
  if (b?.items !== undefined && !Array.isArray(b.items)) problems.push('items must be a list');
  for (const item of Array.isArray(b?.items) ? b.items : []) if (!String(item?.name || '').trim()) { problems.push('every item needs a name'); break; }
  if (b?.totals?.total !== undefined && typeof b.totals.total !== 'number') problems.push('totals.total must be a number');
  return problems.map((p) => `${where} (id ${b?.id ?? '?'}): ${p}`);
}

/** Pull every page for `since`, as GarageBabu does. */
async function pullAll(since) {
  const bookings = [];
  let page = 1;
  let totalPages = 1;
  let last = null;
  do {
    const r = await get({ since, page, per_page: PER_PAGE });
    if (r.status !== 200) throw new Error(`page ${page}: HTTP ${r.status}`);
    if (!r.body || !Array.isArray(r.body.bookings)) throw new Error(`page ${page}: response is not JSON with a "bookings" list`);
    if (r.bytes > MAX_BYTES) warn(`page ${page} is ${(r.bytes / 1048576).toFixed(1)} MB; GarageBabu stops at 8 MB. Return fewer per page.`);
    totalPages = Number.isInteger(r.body.totalPages) ? r.body.totalPages : 0;
    bookings.push(...r.body.bookings.map((b) => ({ b, page })));
    last = r;
    page++;
  } while (page <= totalPages && page <= MAX_PAGES);
  return { bookings, last, pages: page - 1 };
}

console.log(`Checking ${target.origin}${target.pathname}\n`);

try {
  console.log('Security');
  const none = await get({ per_page: 1 }, '');
  none.status === 401 ? pass('no key → 401') : fail(`no key → HTTP ${none.status} (must be 401; anyone could read your bookings)`);
  const wrong = await get({ per_page: 1 }, `${KEY}x`);
  wrong.status === 401 ? pass('wrong key → 401') : fail(`wrong key → HTTP ${wrong.status} (must be 401)`);
  if (local) warn('http on localhost is fine for testing; the real feed must be https');

  console.log('\nFirst pull (everything)');
  const first = await get({ page: 1, per_page: PER_PAGE });
  if (first.status >= 300 && first.status < 400) throw new Error(`HTTP ${first.status}: the feed redirects, and GarageBabu does not follow redirects. Use the final URL.`);
  if (first.status !== 200) throw new Error(`HTTP ${first.status} with the right key`);
  pass('right key → 200');
  first.body?.version === 1 ? pass('version is 1') : warn('version should be 1');
  Number.isInteger(first.body?.totalPages) ? pass(`totalPages is ${first.body.totalPages}`) : fail('totalPages must be a whole number');
  /no-store/i.test(first.headers.get('cache-control') || '') ? pass('Cache-Control: no-store') : warn('send Cache-Control: no-store so no cache keeps customer details');

  const all = await pullAll(undefined);
  pass(`read ${all.bookings.length} booking(s) over ${all.pages} page(s)`);
  if (all.pages >= MAX_PAGES) warn(`stopped after ${MAX_PAGES} pages`);

  const problems = all.bookings.flatMap(({ b, page }) => checkBooking(b, `page ${page}`));
  problems.length ? problems.slice(0, 15).forEach(fail) : pass('every booking has id, status, modifiedAt (with offset) and a customer name or phone');
  if (problems.length > 15) console.log(`        … and ${problems.length - 15} more`);

  let outOfOrder = 0;
  for (let i = 1; i < all.bookings.length; i++) if (time(all.bookings[i].b.modifiedAt) < time(all.bookings[i - 1].b.modifiedAt)) outOfOrder++;
  outOfOrder ? fail(`${outOfOrder} booking(s) out of order; sort by modifiedAt (oldest first), then id`) : pass('sorted by modifiedAt, oldest first');

  const ids = all.bookings.map(({ b }) => b.id);
  const dupes = ids.length - new Set(ids).size;
  dupes ? warn(`${dupes} id(s) appear twice; fine if bookings changed during the check, otherwise check paging`) : pass('no id appears twice');

  const statuses = [...new Set(all.bookings.map(({ b }) => b.status))];
  if (statuses.length) console.log(`        statuses seen: ${statuses.join(', ')}`);
  const known = ['new', 'confirmed', 'completed', 'cancelled', 'refunded', 'failed', 'rejected'];
  const unknown = statuses.filter((s) => !known.includes(String(s).toLowerCase()));
  if (unknown.length) warn(`status values GarageBabu will store as-is: ${unknown.join(', ')}. Use new, confirmed, completed or cancelled where you can.`);

  if (all.bookings.length) {
    console.log('\nChanged-since pulls');
    const sorted = all.bookings.map(({ b }) => b).sort((a, b) => time(a.modifiedAt) - time(b.modifiedAt));
    const middle = sorted[Math.floor(sorted.length / 2)];
    const expected = sorted.filter((b) => time(b.modifiedAt) >= time(middle.modifiedAt)).length;
    const mid = await pullAll(middle.modifiedAt);
    const early = mid.bookings.filter(({ b }) => time(b.modifiedAt) < time(middle.modifiedAt)).length;
    early ? fail(`since=${middle.modifiedAt} returned ${early} booking(s) changed before that time`) : pass(`since=${middle.modifiedAt} returns only bookings changed at or after it`);
    mid.bookings.length === expected ? pass(`… and all ${expected} of them`) : fail(`… returned ${mid.bookings.length}, expected ${expected} ("at or after", not "after")`);

    const cursor = all.last.body.nextSince || sorted[sorted.length - 1].modifiedAt;
    if (!all.last.body.nextSince) warn('nextSince is missing; GarageBabu will use the largest modifiedAt it read');
    const next = await pullAll(cursor);
    pass(`next pull from ${cursor} returns ${next.bookings.length} booking(s) (the last one again is normal)`);

    const unix = Math.floor(time(middle.modifiedAt) / 1000);
    const asUnix = await get({ since: unix, per_page: 1 });
    asUnix.status === 200 ? pass('since also accepts Unix seconds') : warn(`since=${unix} (Unix seconds) → HTTP ${asUnix.status}`);
  }

  const bad = await get({ since: 'not-a-date', per_page: 1 });
  bad.status === 400 ? pass('unreadable since → 400') : warn(`since=not-a-date → HTTP ${bad.status} (400 is expected)`);
} catch (err) {
  fail(err?.name === 'TimeoutError' ? `no answer within ${TIMEOUT_MS / 1000} s` : String(err?.message || err));
}

console.log(`\n${failures ? 'NOT READY' : 'READY'}: ${failures} problem(s), ${warnings} warning(s).`);
process.exit(failures ? 1 : 0);
