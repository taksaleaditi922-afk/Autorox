import mongoose from 'mongoose';
import { PLAN_IDS, TENANT_STATUSES, planFor, accessLevel } from '../tenancy/plans.js';

/**
 * A workshop (customer account) on the platform. Not workshop-scoped itself:
 * every other business model points here through `tenantId`.
 */
const tenantSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, trim: true, lowercase: true, unique: true },
    status: { type: String, enum: TENANT_STATUSES, default: 'trialing' },
    plan: { type: String, enum: PLAN_IDS, default: 'trial' },
    trialEndsAt: { type: Date, default: null },
    currentPeriodEnd: { type: Date, default: null },
    contact: {
      name: { type: String, trim: true, default: '' },
      email: { type: String, trim: true, lowercase: true, default: '' },
      phone: { type: String, trim: true, default: '' },
    },
    city: { type: String, trim: true, default: '' },
    /** Internal notes from the platform operator; never shown to the workshop. */
    notes: { type: String, trim: true, default: '' },
    suspendedReason: { type: String, trim: true, default: '' },
    /** Per-role permission overrides set by the workshop Admin (role -> permission keys). */
    rolePermissions: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true }
);

tenantSchema.index({ status: 1, createdAt: -1 });

tenantSchema.methods.toSafeJSON = function () {
  const plan = planFor(this.plan);
  return {
    id: this._id,
    name: this.name,
    slug: this.slug,
    status: this.status,
    plan: plan.id,
    planName: plan.name,
    limits: plan.limits,
    trialEndsAt: this.trialEndsAt,
    currentPeriodEnd: this.currentPeriodEnd,
    access: accessLevel(this),
    createdAt: this.createdAt,
  };
};

const Tenant = mongoose.model('Tenant', tenantSchema) as mongoose.Model<
  mongoose.InferSchemaType<typeof tenantSchema>,
  {},
  { toSafeJSON(): any }
>;
export default Tenant;
