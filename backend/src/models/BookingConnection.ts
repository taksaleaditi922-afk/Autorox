import mongoose from 'mongoose';

export const CONNECTION_TYPES = ['feed', 'rest', 'woocommerce'] as const;

/**
 * Another app a workshop pulls bookings from: a GarageBabu booking feed, any
 * REST API, or a WooCommerce store (e.g. GoCarClinic).
 *
 * Secrets (keys, tokens, passwords) are stored encrypted in secretCipher (see
 * services/secretBox.ts) and never sent back to the browser; secretHint shows
 * enough to recognise them ("…a1b2").
 *
 * Not workshop-scoped by the tenant plugin: the cron sync walks every
 * workshop's connections. Workshop-facing queries always filter by tenantId.
 */
const bookingConnectionSchema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    type: { type: String, enum: CONNECTION_TYPES, required: true },
    /** Bookings from this connection are filed under this source; it never changes. */
    source: { type: String, required: true, trim: true, lowercase: true, maxlength: 60 },
    label: { type: String, required: true, trim: true, maxlength: 80 },
    enabled: { type: Boolean, default: true },
    /** Where it pulls from (feed link, bookings URL or store link), for display. */
    url: { type: String, default: '', trim: true, maxlength: 500 },
    /** Type-specific settings, without secrets. */
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
    secretCipher: { type: String, default: '', select: false },
    secretHint: { type: String, default: '' },
    /** How the secret arrived: manual (pasted) or wc-auth (approved in WooCommerce). */
    connectedVia: { type: String, default: '' },
    /** First pull starts here; null brings in every booking the app has. */
    importFrom: { type: Date, default: null },
    /** "Changed since" value for the next pull. */
    cursor: { type: String, default: '' },
    /** Paging position when a run stopped at the page limit. */
    resume: { type: mongoose.Schema.Types.Mixed, default: null },
    lastSyncAt: { type: Date, default: null },
    lastSuccessAt: { type: Date, default: null },
    lastError: { type: String, default: '' },
    lastErrorCode: { type: String, default: '' },
    lastResult: {
      trigger: { type: String, default: '' },
      fetched: { type: Number, default: 0 },
      created: { type: Number, default: 0 },
      updated: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 },
      pages: { type: Number, default: 0 },
      complete: { type: Boolean, default: true },
      ms: { type: Number, default: 0 },
    },
    /** A few records the last sync could not import, and why. */
    lastFailures: {
      type: [{ _id: false, id: { type: String, default: '' }, reason: { type: String, default: '' } }],
      default: [],
    },
    totalImported: { type: Number, default: 0 },
    /** Lease so the cron job and the web app never sync the same connection at once. */
    lockUntil: { type: Date, default: null },
    /** One-time state for the WooCommerce approval flow (hashed). */
    authStateHash: { type: String, default: '', select: false },
    authStateExpires: { type: Date, default: null, select: false },
    createdBy: { type: String, default: '' },
    updatedBy: { type: String, default: '' },
  },
  { timestamps: true, minimize: false }
);

bookingConnectionSchema.index({ tenantId: 1, source: 1 }, { unique: true });
bookingConnectionSchema.index({ authStateHash: 1 }, { sparse: true });

const BookingConnection = mongoose.model('BookingConnection', bookingConnectionSchema);
export default BookingConnection;
