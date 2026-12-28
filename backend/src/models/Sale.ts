import mongoose from 'mongoose';
import tenantScoped from '../tenancy/plugin.js';
import { serviceLineSchema } from './JobCard.js';

// Where the bill came from. 'counter-sale' bills are made in the Counter Sale
// wizard and use job-card style lines (lineItems, per-line GST and discounts).
// 'legacy' bills use the older product-only `items` list.
export const SALE_SOURCES = Object.freeze(['legacy', 'counter-sale']);

const itemSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    productCode: { type: String, required: true, trim: true },
    productName: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    totalPrice: { type: Number, required: true, min: 0 },
    tax: { type: Number, default: 18, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const customerSchema = new mongoose.Schema(
  {
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
    name: { type: String, required: true, trim: true },
    email: { type: String, lowercase: true, trim: true },
    phone: { type: String, required: true, trim: true },
    address: { type: String, trim: true },
    gstNumber: { type: String, uppercase: true, trim: true },
  },
  { _id: false }
);

const saleVehicleSchema = new mongoose.Schema(
  {
    type: { type: String, trim: true },
    registrationNumber: { type: String, uppercase: true, trim: true },
    make: { type: String, trim: true },
    model: { type: String, trim: true },
  },
  { _id: false }
);

// The discounts entered in the wizard's order summary, kept so the bill can be
// reopened in the wizard exactly as it was saved.
const counterSummarySchema = new mongoose.Schema(
  {
    discount: { type: Number, default: 0, min: 0 },
    couponDiscount: { type: Number, default: 0, min: 0 },
    loyaltyRedeemed: { type: Boolean, default: false },
    loyaltyDiscount: { type: Number, default: 0, min: 0 },
    remarks: { type: String, trim: true },
  },
  { _id: false }
);

const advisorSchema = new mongoose.Schema(
  {
    advisorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Advisor', default: null },
    name: { type: String, trim: true },
  },
  { _id: false }
);

const billingSchema = new mongoose.Schema(
  {
    subtotal: { type: Number, default: 0, min: 0 },
    // Counter sales: per-line discounts and the order-level discounts, kept apart.
    lineDiscount: { type: Number, default: 0, min: 0 },
    orderDiscount: { type: Number, default: 0, min: 0 },
    discountType: { type: String, enum: ['Percentage', 'Fixed'], default: 'Fixed' },
    discountValue: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    afterDiscount: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 18, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    grandTotal: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const paymentEntrySchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: 0 },
    method: { type: String, trim: true },
    paidBy: { type: String, trim: true },
    paidAt: { type: Date, default: Date.now },
    notes: { type: String, trim: true },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['Invoice', 'Pending', 'Paid', 'Cancelled'],
      default: 'Invoice',
    },
    amountPaid: { type: Number, default: 0, min: 0 },
    balance: { type: Number, default: 0, min: 0 },
    method: { type: String, trim: true },
    transactionId: { type: String, trim: true },
    paidDate: { type: Date, default: null },
    paymentHistory: { type: [paymentEntrySchema], default: [] },
  },
  { _id: false }
);

const saleSchema = new mongoose.Schema(
  {
    billNumber: { type: String, required: true, trim: true },
    billDate: { type: Date, default: Date.now },
    source: { type: String, enum: SALE_SOURCES, default: 'legacy' },
    customer: { type: customerSchema, required: true },
    vehicle: { type: saleVehicleSchema, default: null },
    advisor: { type: advisorSchema, default: () => ({}) },
    items: { type: [itemSchema], default: [] },
    lineItems: { type: [serviceLineSchema], default: [] },
    orderSummary: { type: counterSummarySchema, default: null },
    billing: { type: billingSchema, default: () => ({}) },
    payment: { type: paymentSchema, default: () => ({}) },
    jobCardLinked: { type: mongoose.Schema.Types.ObjectId, ref: 'JobCard', default: null },
    notes: { type: String, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);


saleSchema.index({ 'customer.name': 'text', 'customer.phone': 'text' });
saleSchema.index({ 'payment.status': 1 });
saleSchema.index({ billDate: -1 });
saleSchema.index({ 'advisor.advisorId': 1 });
saleSchema.index({ jobCardLinked: 1 });

saleSchema.methods.toSafeJSON = function () {
  return {
    id: this._id,
    billNumber: this.billNumber,
    billDate: this.billDate,
    source: this.source,
    customer: this.customer,
    vehicle: this.vehicle,
    advisor: this.advisor,
    items: this.items,
    lineItems: this.lineItems,
    orderSummary: this.orderSummary,
    billing: this.billing,
    payment: this.payment,
    jobCardLinked: this.jobCardLinked,
    notes: this.notes,
    createdBy: this.createdBy,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const SALE_STATUSES = Object.freeze(['Invoice', 'Pending', 'Paid', 'Cancelled']);

// Workshop-owned: every query is limited to the caller's workshop.
saleSchema.plugin(tenantScoped);
saleSchema.index({ tenantId: 1, billNumber: 1 }, { unique: true });

const Sale = mongoose.model('Sale', saleSchema);
export default Sale;
export { SALE_STATUSES };
