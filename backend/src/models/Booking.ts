import mongoose from 'mongoose';
import tenantScoped from '../tenancy/plugin.js';

/**
 * A booking that arrived from a connected website (e.g. a GoCarClinic order).
 * Staff work it like a ticket: confirm it, fix the vehicle details, then turn
 * it into a job card.
 */
export const BOOKING_STATUSES = ['new', 'confirmed', 'converted', 'cancelled'] as const;

const bookingItemSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    fullName: { type: String, trim: true, default: '' },
    sku: { type: String, trim: true, default: '' },
    category: { type: String, trim: true, default: '' },
    kind: { type: String, enum: ['service', 'membership', 'other'], default: 'service' },
    qty: { type: Number, default: 1, min: 0 },
    total: { type: Number, default: 0 },
  },
  { _id: false }
);

const historySchema = new mongoose.Schema(
  {
    action: { type: String, trim: true },
    by: { type: String, trim: true, default: '' },
    at: { type: Date, default: Date.now },
    details: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const bookingSchema = new mongoose.Schema(
  {
    source: { type: String, required: true, trim: true, lowercase: true },
    /** Name of the connection it came from, e.g. "GoCarClinic". */
    sourceName: { type: String, trim: true, default: '' },
    /** The order id on the source website; with source, unique per workshop. */
    externalId: { type: String, required: true, trim: true },
    externalNumber: { type: String, trim: true, default: '' },
    externalStatus: { type: String, trim: true, default: '' },
    externalUrl: { type: String, trim: true, default: '' },
    externalCreatedAt: { type: Date, default: null },

    status: { type: String, enum: BOOKING_STATUSES, default: 'new' },
    /** website or staff, so a booking cancelled on the website can come back if the order is restored. */
    cancelledBy: { type: String, enum: ['', 'website', 'staff'], default: '' },
    mode: { type: String, trim: true, default: '' },
    scheduledAt: { type: Date, default: null },
    scheduledRaw: { type: String, trim: true, default: '' },

    customer: {
      name: { type: String, trim: true, default: '' },
      phone: { type: String, trim: true, default: '' },
      email: { type: String, trim: true, lowercase: true, default: '' },
      address: { type: String, trim: true, default: '' },
      city: { type: String, trim: true, default: '' },
      state: { type: String, trim: true, default: '' },
      pincode: { type: String, trim: true, default: '' },
    },
    location: {
      address: { type: String, trim: true, default: '' },
      details: { type: String, trim: true, default: '' },
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
    },
    vehicle: {
      registrationNumber: { type: String, trim: true, uppercase: true, default: '' },
      make: { type: String, trim: true, default: '' },
      model: { type: String, trim: true, default: '' },
      fuelType: { type: String, trim: true, default: '' },
      year: { type: Number, default: null },
      label: { type: String, trim: true, default: '' },
    },
    items: { type: [bookingItemSchema], default: [] },
    totals: {
      subtotal: { type: Number, default: 0 },
      discount: { type: Number, default: 0 },
      shipping: { type: Number, default: 0 },
      tax: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
      currency: { type: String, default: 'INR' },
    },
    payment: {
      method: { type: String, trim: true, default: '' },
      title: { type: String, trim: true, default: '' },
      paid: { type: Boolean, default: false },
      transactionId: { type: String, trim: true, default: '' },
    },
    customerNote: { type: String, trim: true, default: '' },
    /** Staff notes; never sent back to the website. */
    notes: { type: String, trim: true, default: '' },

    jobCardId: { type: mongoose.Schema.Types.ObjectId, ref: 'JobCard', default: null },
    jobCardNumber: { type: String, trim: true, default: '' },

    /** Fields staff corrected: later updates from the website do not overwrite them. */
    staffEdited: {
      customer: { type: Boolean, default: false },
      vehicle: { type: Boolean, default: false },
      scheduledAt: { type: Boolean, default: false },
    },
    history: { type: [historySchema], default: [] },
    lastSyncedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

bookingSchema.index({ status: 1, scheduledAt: 1 });
bookingSchema.index({ createdAt: -1 });

bookingSchema.plugin(tenantScoped);
bookingSchema.index({ tenantId: 1, source: 1, externalId: 1 }, { unique: true });

const Booking = mongoose.model('Booking', bookingSchema);
export default Booking;
