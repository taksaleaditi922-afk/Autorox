// ---------------------------------------------------------------------------
// Pull bookings from every connection (GoCarClinic, other stores and apps) once.
//
//   node dist/ops/syncBookings.js       (production: hPanel cron every 30 min, via bin/run)
//   npx tsx src/ops/syncBookings.ts     (development)
//
// Prints one line per connection with counts only (no customer details).
// Exits 0 even when a website is down: the error is saved on the connection
// and shown in Settings → Integrations.
// ---------------------------------------------------------------------------
import { connectDB, disconnectDB } from '../config/db.js';
import { syncAllConnections } from '../services/bookingSyncService.js';

async function main() {
  await connectDB();
  try {
    const results = await syncAllConnections({ trigger: 'cron', minIntervalMs: 60 * 1000 });
    if (!results.length) console.log('[booking-sync] no connections');
    for (const r of results as any[]) {
      const where = r.label ? `${r.label}` : 'connection';
      if (r.status === 'ok' || r.status === 'failed') {
        console.log(`[booking-sync] ${where}: ${r.status} fetched=${r.fetched} new=${r.created} updated=${r.updated} failed=${r.failed} skipped=${r.skipped} pages=${r.pages}${r.complete === false ? " (more next run)" : ""} ${r.ms}ms${r.error ? ` error="${r.error}"` : ''}`);
      } else {
        console.log(`[booking-sync] ${where}: ${r.status}`);
      }
    }
  } finally {
    await disconnectDB();
  }
}

main().catch((err) => {
  console.error('[booking-sync] failed:', err?.message || err);
  process.exitCode = 1;
});
